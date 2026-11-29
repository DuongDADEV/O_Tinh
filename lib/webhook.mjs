// Webhook payOS (thay vai trò handleWebhook của Apps Script).
// Khác biệt so với bản cũ:
//   - Chống trùng theo SỰ KIỆN (payment_events.event_key UNIQUE), không theo "đã gửi mail"
//   - Ghi nhận thanh toán và gửi mail tách rời: commit thanh toán trước, gửi mail sau;
//     lỗi mail không làm mất việc ghi nhận tiền, webhook lặp lại sẽ thử gửi lại
//   - Lưu mã giao dịch ngân hàng (reference), paymentLinkId, tài khoản người chuyển (đã che)
//   - Đơn không tìm thấy có thể chuyển tiếp sang Apps Script (LEGACY_WEBHOOK_FORWARD_URL) trong thời gian chuyển giao
import { maskAccount, payosConfig, verifyWebhookSignature } from './payos.mjs';
import { deliverOrder } from './orders.mjs';
import { sha256 } from './util.mjs';

const isDuplicate = (err, field) => err?.code === 'P2002' && new RegExp(field).test(JSON.stringify(err.meta ?? '') + err.message);

/**
 * @param {any} body JSON payOS gửi tới
 * @param {{prisma:any, mailer:any, env?:object, fetchImpl?:Function}} deps
 * @returns {Promise<{status:number, json:object, result:string}>}
 */
export async function handlePayosWebhook(body, { prisma, mailer, env = process.env, fetchImpl = fetch }) {
  if (!body || typeof body !== 'object' || !body.data || typeof body.data !== 'object' || typeof body.signature !== 'string') {
    return { status: 400, json: { success: false, error: 'Dữ liệu không hợp lệ' }, result: 'bad_payload' };
  }
  const { checksumKey } = payosConfig(env);
  const d = body.data;
  const valid = verifyWebhookSignature(d, body.signature, checksumKey);
  const orderCode = /^\d{1,19}$/.test(String(d.orderCode ?? '')) ? BigInt(d.orderCode) : null;
  const eventKey = sha256(
    [valid ? 'v' : 'x', d.paymentLinkId ?? '', d.reference ?? '', body.code ?? '', d.code ?? '', d.orderCode ?? '', d.amount ?? ''].join('|')
  );

  if (!valid) {
    try {
      await prisma.paymentEvent.create({
        data: { eventKey, orderCode, signatureValid: false, payload: body, result: 'bad_signature', processedAt: new Date() },
      });
    } catch (err) {
      if (!isDuplicate(err, 'event_key')) throw err;
    }
    return { status: 401, json: { success: false, error: 'Sai chữ ký' }, result: 'bad_signature' };
  }

  let outcome;
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const ev = await tx.paymentEvent.create({ data: { eventKey, orderCode, signatureValid: true, payload: body } });
      const done = async (result, orderId = null, deliver = false) => {
        await tx.paymentEvent.update({ where: { id: ev.id }, data: { result, processedAt: new Date() } });
        return { result, orderId, deliver };
      };

      if (String(body.code) !== '00' || body.success === false || (d.code !== undefined && String(d.code) !== '00')) {
        return done('ignored_non_success');
      }
      if (orderCode === null) return done('bad_order_code');

      // Khoá dòng đơn: hai webhook đến cùng lúc sẽ xử lý lần lượt
      const rows = await tx.$queryRaw`SELECT id FROM orders WHERE order_code = ${orderCode} FOR UPDATE`;
      if (!rows.length) return done('unknown_order');
      const order = await tx.order.findUnique({ where: { id: Number(rows[0].id) } });

      if (order.paymentStatus === 'paid') return done('already_paid', order.id, !order.deliveredAt);
      if (Number(order.totalAmount) !== Number(d.amount)) {
        await tx.order.update({
          where: { id: order.id },
          data: { lastError: `Số tiền không khớp: nhận ${d.amount}, cần ${order.totalAmount}`.slice(0, 500) },
        });
        return done('amount_mismatch', order.id);
      }

      const paidAt = new Date();
      await tx.order.update({ where: { id: order.id }, data: { paymentStatus: 'paid', paidAt } });
      const payData = {
        status: 'paid', paidAt,
        transactionReference: d.reference ? String(d.reference).slice(0, 100) : null,
        counterAccountMasked: maskAccount(d.counterAccountNumber),
      };
      const byLink = d.paymentLinkId ? await tx.payment.findUnique({ where: { paymentLinkId: String(d.paymentLinkId) } }) : null;
      const target = byLink?.orderId === order.id ? byLink : await tx.payment.findFirst({ where: { orderId: order.id }, orderBy: { id: 'desc' } });
      if (target) await tx.payment.update({ where: { id: target.id }, data: payData });
      else await tx.payment.create({ data: { orderId: order.id, amount: order.totalAmount, paymentLinkId: d.paymentLinkId ? String(d.paymentLinkId) : null, ...payData } });

      return done('paid', order.id, true);
    });
  } catch (err) {
    if (!isDuplicate(err, 'event_key')) throw err;
    // Webhook lặp lại: không xử lý lại tiền; nếu đơn đã trả mà chưa giao được thì thử gửi mail lần nữa
    const order = orderCode !== null ? await prisma.order.findUnique({ where: { orderCode } }) : null;
    outcome = { result: 'duplicate', orderId: order?.id ?? null, deliver: Boolean(order && order.paymentStatus === 'paid' && !order.deliveredAt) };
  }

  if (outcome.result === 'unknown_order' && env.LEGACY_WEBHOOK_FORWARD_URL) {
    let status = 0;
    try {
      const r = await fetchImpl(env.LEGACY_WEBHOOK_FORWARD_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        redirect: 'follow', signal: AbortSignal.timeout(20000),
      });
      status = r.status;
    } catch {}
    await prisma.paymentEvent.update({ where: { eventKey }, data: { result: `forwarded_legacy:${status}` } });
    outcome.result = 'forwarded_legacy';
  }

  if (outcome.deliver && outcome.orderId) await deliverOrder(outcome.orderId, { prisma, mailer, env });
  return { status: 200, json: { success: true }, result: outcome.result };
}
