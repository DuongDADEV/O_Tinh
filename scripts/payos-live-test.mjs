// Thử đơn THẬT qua backend mới ở máy, KHÔNG đăng ký hay đổi webhook của kênh payOS.
//
//   node scripts/payos-live-test.mjs create [MÃ]        tạo đơn + link thanh toán (mặc định OT01)
//   node scripts/payos-live-test.mjs check <orderCode>  hỏi payOS trạng thái (chỉ đọc); nếu đã trả tiền
//                                                       thì xử lý trong MySQL local bằng logic webhook
//
// Mail luôn ở chế độ log (không gửi thật). Đơn được đánh dấu is_test. Không in khoá hay link giao file.
import { loadLocalEnv, getPrisma, isLocalDatabase } from '../lib/db.mjs';
import { createOrder } from '../lib/orders.mjs';
import { PAYOS_HOST, payosConfig, signWebhookData } from '../lib/payos.mjs';
import { handlePayosWebhook } from '../lib/webhook.mjs';
import { createMailer } from '../lib/mailer.mjs';

loadLocalEnv();
if (!isLocalDatabase()) throw new Error('Chỉ chạy với database local.');
// Không chuyển tiếp sang Apps Script và không gửi mail thật trong lúc thử
const env = { ...process.env, LEGACY_WEBHOOK_FORWARD_URL: '', MAIL_DRIVER: 'log' };
const cfg = payosConfig(env);
const prisma = getPrisma();
const [cmd, arg] = process.argv.slice(2);

try {
  if (cmd === 'create') {
    const code = (arg || 'OT01').toUpperCase();
    const out = await createOrder(
      { code, name: 'Chu shop thu', email: 'chu-shop-thu@example.test' },
      { prisma, env, isTest: true }
    );
    const o = await prisma.order.findUnique({ where: { orderCode: BigInt(out.orderCode) } });
    console.log(`Đã tạo đơn #${out.orderCode} · ${code} · ${o.totalAmount}đ`);
    console.log('Link thanh toán:', out.checkoutUrl);
  } else if (cmd === 'check' && /^\d+$/.test(arg || '')) {
    const res = await fetch(`${PAYOS_HOST}/v2/payment-requests/${arg}`, {
      headers: { 'x-client-id': cfg.clientId, 'x-api-key': cfg.apiKey },
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => ({}));
    if (body.code !== '00' || !body.data) throw new Error(`payOS: ${body.code || res.status} ${body.desc || ''}`);
    const d = body.data;
    console.log(`payOS: trạng thái ${d.status} · cần ${d.amount}đ · đã nhận ${d.amountPaid}đ · ${d.transactions?.length ?? 0} giao dịch`);
    if (d.status !== 'PAID') {
      console.log('Chưa thanh toán xong, database không đổi.');
    } else {
      const t = d.transactions?.[0] ?? {};
      const data = {
        orderCode: Number(arg), amount: d.amountPaid, reference: t.reference ?? null, paymentLinkId: d.id,
        counterAccountNumber: t.counterAccountNumber ?? '', code: '00', desc: 'success',
      };
      const hook = { code: '00', desc: 'success', success: true, data, signature: signWebhookData(data, cfg.checksumKey) };
      const r = await handlePayosWebhook(hook, { prisma, mailer: createMailer(env), env });
      const o = await prisma.order.findUnique({ where: { orderCode: BigInt(arg) }, include: { payments: true } });
      console.log('Xử lý:', r.result);
      console.log('Đơn:', o.paymentStatus, '/', o.orderStatus, '· trả lúc', o.paidAt?.toISOString(), '· lỗi:', o.lastError ?? 'không');
      console.log('Thanh toán:', o.payments[0].status, '· có mã giao dịch:', Boolean(o.payments[0].transactionReference));
    }
  } else {
    console.log('Dùng: node scripts/payos-live-test.mjs create [MÃ] | check <orderCode>');
    process.exitCode = 1;
  }
} catch (err) {
  console.error('Lỗi:', err.userMessage || err.message);
  const last = await prisma.order.findFirst({ where: { buyerEmail: 'chu-shop-thu@example.test' }, orderBy: { id: 'desc' } });
  if (last?.lastError) console.error('Chi tiết đơn gần nhất:', last.lastError);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
