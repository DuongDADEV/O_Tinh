// Nghiệp vụ tạo đơn và giao file (thay vai trò handleCreateOrder/sendDelivery của Apps Script).
// Giữ nguyên hành vi hiện tại: giá lấy từ DB (không tin trình duyệt), kiểm tra cấu hình TRƯỚC khi ghi,
// orderCode cùng định dạng, mô tả "MÃ orderCode", returnUrl /cam-on/, cancelUrl /thanh-toan-huy/.
import { createPaymentLink, payosConfig } from './payos.mjs';
import { deliveryEmail } from './email-template.mjs';
import {
  UserError, hashIp, isEmail, newOrderCode, normalizeEmail, normalizePhone, siteUrl, toCopyUrl,
} from './util.mjs';

/**
 * Tạo đơn + link payOS.
 * @param {{code?:string,name?:string,email?:string,phone?:string,promo?:any}} input dữ liệu từ form
 * @param {{prisma:any, env?:object, fetchImpl?:Function, ip?:string|null, isTest?:boolean}} deps
 * @returns {Promise<{checkoutUrl:string, orderCode:string}>}
 */
export async function createOrder(input, { prisma, env = process.env, fetchImpl = fetch, ip = null, isTest = false }) {
  const code = String(input.code || '').trim().toUpperCase().slice(0, 10);
  const name = String(input.name || '').trim().slice(0, 100);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const promo = Boolean(input.promo);

  if (!name) throw new UserError('Vui lòng nhập họ tên.');
  if (!isEmail(email)) throw new UserError('Email chưa đúng, bạn kiểm tra lại nhé.');

  const product = await prisma.product.findUnique({
    where: { productCode: code },
    select: { id: true, productCode: true, name: true, productType: true, price: true, status: true },
  });
  if (!product || product.status !== 'selling') throw new UserError('Sản phẩm không tồn tại hoặc chưa mở bán.');

  // Kiểm tra cấu hình trước khi ghi DB, để lỗi cấu hình không để lại đơn thừa
  const site = siteUrl(env);
  if (!site) throw Object.assign(new Error('Thiếu SITE_URL'), { code: 'CONFIG' });
  const payos = payosConfig(env);
  const ipHash = hashIp(ip, env.IP_HASH_SALT);
  const now = new Date();

  let order, payment;
  for (let attempt = 0; ; attempt++) {
    const orderCode = newOrderCode();
    try {
      ({ order, payment } = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.upsert({
          where: { email },
          create: { email, fullName: name, phone, marketingOptIn: promo, optInAt: promo ? now : null },
          update: {
            fullName: name,
            ...(phone ? { phone } : {}),
            // Bỏ tích ở lần mua sau không tự rút lại đồng ý cũ; rút lại phải qua yêu cầu riêng
            ...(promo ? { marketingOptIn: true, optInAt: now } : {}),
          },
        });
        const order = await tx.order.create({
          data: {
            orderCode, customerId: customer.id, buyerName: name, buyerEmail: email, buyerPhone: phone,
            subtotal: product.price, totalAmount: product.price, ipHash, isTest,
            items: {
              create: [{
                productId: product.id, productCode: product.productCode, productName: product.name,
                productType: product.productType, unitPrice: product.price, quantity: 1, subtotal: product.price,
              }],
            },
          },
        });
        const payment = await tx.payment.create({ data: { orderId: order.id, amount: product.price } });
        return { order, payment };
      }));
      break;
    } catch (err) {
      const dupCode = err?.code === 'P2002' && /order_code/.test(JSON.stringify(err.meta ?? '') + err.message);
      if (dupCode && attempt < 2) continue; // trùng orderCode (cực hiếm): sinh mã mới
      throw err;
    }
  }

  const amount = Number(product.price);
  const res = await createPaymentLink(
    {
      orderCode: Number(order.orderCode), // < 2^53, an toàn
      amount,
      description: `${product.productCode} ${order.orderCode}`.slice(0, 25),
      buyerName: name,
      buyerEmail: email,
      ...(phone ? { buyerPhone: phone } : {}),
      items: [{ name: product.name, quantity: 1, price: amount }],
      cancelUrl: `${site}/thanh-toan-huy/`,
      returnUrl: `${site}/cam-on/`,
    },
    payos,
    fetchImpl
  );

  if (!res.ok) {
    await prisma.$transaction([
      prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed' } }),
      prisma.order.update({
        where: { id: order.id },
        data: { paymentStatus: 'failed', orderStatus: 'cancelled', lastError: `payOS: ${res.code || res.httpStatus} ${res.desc || ''}`.slice(0, 500) },
      }),
    ]);
    throw new UserError('Không tạo được link thanh toán. Vui lòng thử lại sau ít phút.', 502);
  }

  await prisma.payment.update({
    where: { id: payment.id },
    data: { paymentLinkId: res.data.paymentLinkId ? String(res.data.paymentLinkId) : null, checkoutUrl: res.data.checkoutUrl },
  });
  return { checkoutUrl: res.data.checkoutUrl, orderCode: String(order.orderCode) };
}

/** Danh sách link /copy cho một đơn: mẫu lẻ 1 link, combo mỗi mẫu thành phần 1 link. */
export async function deliveryLinks(prisma, orderId) {
  const items = await prisma.orderItem.findMany({
    where: { orderId },
    include: { product: { include: { bundleItems: { include: { product: true } } } } },
  });
  const links = [];
  for (const it of items) {
    const parts = it.product.productType === 'combo'
      ? it.product.bundleItems.map((b) => b.product).sort((a, b) => a.productCode.localeCompare(b.productCode))
      : [it.product];
    for (const p of parts) {
      const url = toCopyUrl(p.deliveryUrl);
      if (!url) throw new Error('Thiếu deliveryUrl cho ' + p.productCode);
      links.push({ code: p.productCode, name: p.name, url });
    }
  }
  return { items, links };
}

/**
 * Gửi email giao file cho đơn đã thanh toán. Ghi kết quả vào đơn (không ném lỗi ra ngoài).
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
export async function deliverOrder(orderId, { prisma, mailer, env = process.env }) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.paymentStatus !== 'paid') return { ok: false, error: 'Đơn chưa thanh toán' };
  if (order.deliveredAt) return { ok: true, skipped: 'already_delivered' };

  // Giành quyền gửi: chỉ một tiến trình được gửi mail cho một đơn tại một thời điểm.
  // Khoá tự hết hạn sau 2 phút (phòng trường hợp tiến trình chết giữa chừng).
  const now = new Date();
  const claim = await prisma.order.updateMany({
    where: {
      id: orderId, deliveredAt: null, paymentStatus: 'paid',
      OR: [{ deliveryLockedAt: null }, { deliveryLockedAt: { lt: new Date(now.getTime() - 120000) } }],
    },
    data: { deliveryLockedAt: now, deliveryAttempts: { increment: 1 } },
  });
  if (claim.count !== 1) return { ok: false, skipped: 'locked' };

  try {
    const { items, links } = await deliveryLinks(prisma, orderId);
    const mail = deliveryEmail({
      customer: order.buyerName,
      productName: items[0]?.productName ?? '',
      orderCode: order.orderCode,
      amount: Number(order.totalAmount),
      links,
      siteUrl: siteUrl(env),
      zalo: env.SUPPORT_ZALO,
    });
    await mailer.send({ to: order.buyerEmail, ...mail, links, orderCode: order.orderCode });
    await prisma.order.update({
      where: { id: orderId },
      data: { orderStatus: 'delivered', deliveredAt: new Date(), deliveryLockedAt: null, lastError: null },
    });
    return { ok: true };
  } catch (err) {
    await prisma.order.update({
      where: { id: orderId },
      data: { orderStatus: 'delivery_failed', deliveryLockedAt: null, lastError: ('Lỗi gửi mail: ' + err.message).slice(0, 500) },
    });
    return { ok: false, error: err.message };
  }
}
