// Kiểm thử backend Giai đoạn 2 với MySQL LOCAL thật (npm run test:backend).
// - Không gọi payOS thật (fetch giả), không gửi mail thật (mailer giả trong bộ nhớ).
// - Dữ liệu tạo ra được đánh dấu is_test = 1, email đuôi @example.test. Script không xoá dữ liệu.
// - Không in link giao file ra màn hình; chỉ kiểm tra số lượng và định dạng.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadLocalEnv, getPrisma, isLocalDatabase } from '../lib/db.mjs';
import { createOrder, deliverOrder } from '../lib/orders.mjs';
import { handlePayosWebhook } from '../lib/webhook.mjs';
import { signWebhookData, signPaymentRequest, verifyWebhookSignature } from '../lib/payos.mjs';
import { UserError } from '../lib/util.mjs';

loadLocalEnv();
if (!process.env.DATABASE_URL || !isLocalDatabase()) {
  console.error('Cần DATABASE_URL trỏ tới MySQL local.');
  process.exit(1);
}

const ENV = {
  ...process.env,
  SITE_URL: 'https://otinhsheet.example.test',
  PAYOS_CLIENT_ID: 'test-client', PAYOS_API_KEY: 'test-api', PAYOS_CHECKSUM_KEY: 'test-checksum-key',
  IP_HASH_SALT: 'test-salt', SUPPORT_ZALO: '0900000000',
};
const prisma = getPrisma();
const COPY_RE = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+\/copy$/;

// payOS giả: ghi lại yêu cầu, trả link giả
function fakePayos({ fail = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers });
    if (fail) return new Response(JSON.stringify({ code: '20', desc: 'Lỗi giả lập' }), { status: 200 });
    return new Response(JSON.stringify({
      code: '00', desc: 'success',
      data: { checkoutUrl: `https://pay.payos.vn/web/test-${body.orderCode}`, paymentLinkId: `plink-${body.orderCode}` },
    }), { status: 200 });
  };
  return { fetchImpl, calls };
}

// Mailer giả: đếm thư, có thể cho lỗi
function fakeMailer() {
  const sent = [];
  return { sent, failNext: 0, async send(m) { if (this.failNext > 0) { this.failNext--; throw new Error('SMTP giả lỗi'); } sent.push(m); return { ok: true }; } };
}

const email = () => `test+${randomUUID().slice(0, 8)}@example.test`;
async function newOrder(code = 'OT01', extra = {}) {
  const pay = fakePayos();
  const out = await createOrder({ code, name: 'Khách Thử', email: email(), phone: '+84 912 345 678', promo: true, ...extra },
    { prisma, env: ENV, fetchImpl: pay.fetchImpl, ip: '203.0.113.7', isTest: true });
  const order = await prisma.order.findUnique({ where: { orderCode: BigInt(out.orderCode) }, include: { items: true, payments: true, customer: true } });
  return { out, order, pay };
}
function webhookBody(order, over = {}, key = ENV.PAYOS_CHECKSUM_KEY) {
  const data = {
    orderCode: Number(order.orderCode), amount: Number(order.totalAmount), description: `X ${order.orderCode}`,
    accountNumber: '0000000000', reference: 'FT' + randomUUID().slice(0, 10), transactionDateTime: '2026-11-29 10:00:00',
    currency: 'VND', paymentLinkId: `plink-${order.orderCode}`, code: '00', desc: 'success',
    counterBankId: '', counterBankName: '', counterAccountName: 'KHACH THU', counterAccountNumber: '9704001234567890',
    virtualAccountName: '', virtualAccountNumber: '', ...over,
  };
  return { code: '00', desc: 'success', success: true, data, signature: signWebhookData(data, key) };
}
const reload = (id) => prisma.order.findUnique({ where: { id }, include: { payments: true } });

before(async () => {
  const n = await prisma.product.count({ where: { status: 'selling' } });
  assert.ok(n >= 6, 'Cần seed sản phẩm trước (npm run db:seed:apply)');
});
after(async () => { await prisma.$disconnect(); });

// ---------------- payOS ----------------
test('Chữ ký: ký rồi xác thực được, sửa 1 trường là hỏng', () => {
  const data = { orderCode: 1, amount: 2000, description: 'OT01 1', reference: 'a', extra: null };
  const sig = signWebhookData(data, 'k');
  assert.ok(verifyWebhookSignature(data, sig, 'k'));
  assert.ok(verifyWebhookSignature(data, sig.toUpperCase(), 'k'), 'payOS có thể gửi chữ hoa');
  assert.ok(!verifyWebhookSignature({ ...data, amount: 2001 }, sig, 'k'));
  assert.ok(!verifyWebhookSignature(data, sig, 'khac'));
  assert.ok(!verifyWebhookSignature(data, 'abc', 'k'));
});

// ---------------- tạo đơn ----------------
test('Tạo đơn: thiếu tên, email sai, mã sai → lỗi thân thiện, không ghi DB', async () => {
  const before = await prisma.order.count();
  const deps = { prisma, env: ENV, fetchImpl: fakePayos().fetchImpl, isTest: true };
  await assert.rejects(createOrder({ code: 'OT01', name: '', email: email() }, deps), (e) => e instanceof UserError && /họ tên/.test(e.message));
  await assert.rejects(createOrder({ code: 'OT01', name: 'A', email: 'sai' }, deps), (e) => e instanceof UserError && /Email/.test(e.message));
  await assert.rejects(createOrder({ code: 'XX99', name: 'A', email: email() }, deps), (e) => e instanceof UserError && /không tồn tại/.test(e.message));
  await assert.rejects(createOrder({ code: 'OT01', name: 'A', email: email() }, { ...deps, env: { ...ENV, PAYOS_API_KEY: '' } }), /Thiếu cấu hình payOS/);
  assert.equal(await prisma.order.count(), before);
});

test('Tạo đơn: giá lấy từ DB, lưu đúng đơn/khách/sản phẩm/thanh toán, gửi payOS đúng chuẩn', async () => {
  const product = await prisma.product.findUnique({ where: { productCode: 'OT01' } });
  const { out, order, pay } = await newOrder('OT01', { price: 1 }); // giá từ trình duyệt bị bỏ qua
  assert.match(out.checkoutUrl, /^https:\/\/pay\.payos\.vn\//);
  assert.match(out.orderCode, /^\d{14}$/);
  assert.equal(order.paymentStatus, 'pending');
  assert.equal(order.orderStatus, 'new');
  assert.equal(Number(order.totalAmount), Number(product.price));
  assert.equal(order.isTest, true);
  assert.equal(order.buyerPhone, '0912345678', 'SĐT chuẩn hoá về 0xxxxxxxxx');
  assert.equal(order.ipHash.length, 64);
  assert.equal(order.customer.marketingOptIn, true);
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].productName, product.name);
  assert.equal(order.payments[0].paymentLinkId, `plink-${out.orderCode}`);
  const sent = pay.calls[0].body;
  assert.equal(sent.amount, Number(product.price));
  assert.equal(sent.description, `OT01 ${out.orderCode}`);
  assert.equal(sent.returnUrl, 'https://otinhsheet.example.test/cam-on/');
  assert.equal(sent.cancelUrl, 'https://otinhsheet.example.test/thanh-toan-huy/');
  assert.equal(sent.signature, signPaymentRequest(sent, ENV.PAYOS_CHECKSUM_KEY));
});

test('Tạo đơn: payOS từ chối → đơn failed/cancelled, thanh toán failed, khách thấy lỗi thân thiện', async () => {
  const pay = fakePayos({ fail: true });
  const mail = email();
  await assert.rejects(
    createOrder({ code: 'OT02', name: 'A', email: mail }, { prisma, env: ENV, fetchImpl: pay.fetchImpl, isTest: true }),
    (e) => e instanceof UserError && /link thanh toán/.test(e.message)
  );
  const order = await prisma.order.findFirst({ where: { buyerEmail: mail }, include: { payments: true } });
  assert.equal(order.paymentStatus, 'failed');
  assert.equal(order.orderStatus, 'cancelled');
  assert.equal(order.payments[0].status, 'failed');
  assert.match(order.lastError, /payOS: 20/);
});

test('Hai khách mua cùng lúc → 2 đơn, 2 mã khác nhau', async () => {
  const [a, b] = await Promise.all([newOrder('OT03'), newOrder('OT03')]);
  assert.notEqual(a.out.orderCode, b.out.orderCode);
});

// ---------------- webhook ----------------
test('Webhook sai chữ ký → 401, ghi nhật ký, đơn không đổi', async () => {
  const { order } = await newOrder('OT01');
  const mailer = fakeMailer();
  const body = webhookBody(order, {}, 'khoa-sai');
  const r = await handlePayosWebhook(body, { prisma, mailer, env: ENV });
  assert.equal(r.status, 401);
  assert.equal((await reload(order.id)).paymentStatus, 'pending');
  assert.equal(mailer.sent.length, 0);
  const ev = await prisma.paymentEvent.findFirst({ where: { orderCode: order.orderCode } });
  assert.equal(ev.signatureValid, false);
});

test('Webhook hợp lệ (mẫu lẻ) → paid, lưu mã giao dịch, giao 1 link /copy', async () => {
  const { order } = await newOrder('OT01');
  const mailer = fakeMailer();
  const body = webhookBody(order);
  const r = await handlePayosWebhook(body, { prisma, mailer, env: ENV });
  assert.equal(r.status, 200);
  assert.equal(r.result, 'paid');
  const o = await reload(order.id);
  assert.equal(o.paymentStatus, 'paid');
  assert.equal(o.orderStatus, 'delivered');
  assert.ok(o.paidAt && o.deliveredAt);
  assert.equal(o.payments[0].status, 'paid');
  assert.equal(o.payments[0].transactionReference, body.data.reference);
  assert.equal(o.payments[0].counterAccountMasked, '****7890');
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].links.length, 1);
  assert.match(mailer.sent[0].links[0].url, COPY_RE);
  assert.match(mailer.sent[0].subject, new RegExp(String(order.orderCode)));
});

test('Webhook combo CB02 → giao 2 link (OT01, OT04)', async () => {
  const { order } = await newOrder('CB02');
  const mailer = fakeMailer();
  await handlePayosWebhook(webhookBody(order), { prisma, mailer, env: ENV });
  assert.deepEqual(mailer.sent[0].links.map((l) => l.code), ['OT01', 'OT04']);
  assert.ok(mailer.sent[0].links.every((l) => COPY_RE.test(l.url)));
});

test('Một đơn nhận webhook nhiều lần (lần lượt) → chỉ 1 thư', async () => {
  const { order } = await newOrder('OT02');
  const mailer = fakeMailer();
  const body = webhookBody(order);
  const r1 = await handlePayosWebhook(body, { prisma, mailer, env: ENV });
  const r2 = await handlePayosWebhook(body, { prisma, mailer, env: ENV });
  const r3 = await handlePayosWebhook(webhookBody(order, { reference: 'FTkhac' }), { prisma, mailer, env: ENV });
  assert.deepEqual([r1.result, r2.result, r3.result], ['paid', 'duplicate', 'already_paid']);
  assert.equal(mailer.sent.length, 1);
});

test('Webhook giống nhau đến CÙNG LÚC (5 bản) → chỉ 1 thư, đơn paid 1 lần', async () => {
  const { order } = await newOrder('OT04');
  const mailer = fakeMailer();
  const body = webhookBody(order);
  const rs = await Promise.all(Array.from({ length: 5 }, () => handlePayosWebhook(body, { prisma, mailer, env: ENV })));
  assert.equal(rs.filter((r) => r.result === 'paid').length, 1);
  assert.ok(rs.every((r) => r.status === 200));
  assert.equal(mailer.sent.length, 1);
  assert.equal((await reload(order.id)).paymentStatus, 'paid');
});

test('Khách chuyển thiếu tiền → không paid, không giao, ghi lý do', async () => {
  const { order } = await newOrder('OT01');
  const mailer = fakeMailer();
  const r = await handlePayosWebhook(webhookBody(order, { amount: Number(order.totalAmount) - 1000 }), { prisma, mailer, env: ENV });
  assert.equal(r.result, 'amount_mismatch');
  const o = await reload(order.id);
  assert.equal(o.paymentStatus, 'pending');
  assert.match(o.lastError, /Số tiền không khớp/);
  assert.equal(mailer.sent.length, 0);
});

test('Webhook giao dịch không thành công (code khác 00) → bỏ qua', async () => {
  const { order } = await newOrder('OT01');
  const mailer = fakeMailer();
  const body = webhookBody(order, { code: '01', desc: 'fail' });
  const r = await handlePayosWebhook({ ...body, code: '01', success: false }, { prisma, mailer, env: ENV });
  assert.equal(r.result, 'ignored_non_success');
  assert.equal((await reload(order.id)).paymentStatus, 'pending');
});

test('Webhook đơn lạ (ví dụ payOS gửi thử) → 200, không lỗi', async () => {
  const fake = { orderCode: 123n, totalAmount: 3000 };
  const r = await handlePayosWebhook(webhookBody(fake, { reference: 'FT' + randomUUID() }), { prisma, mailer: fakeMailer(), env: ENV });
  assert.equal(r.status, 200);
  assert.equal(r.result, 'unknown_order');
});

test('Đã thanh toán nhưng gửi mail lỗi → delivery_failed; webhook gửi lại → giao được', async () => {
  const { order } = await newOrder('OT03');
  const mailer = fakeMailer();
  mailer.failNext = 1;
  const body = webhookBody(order);
  const r1 = await handlePayosWebhook(body, { prisma, mailer, env: ENV });
  let o = await reload(order.id);
  assert.equal(r1.result, 'paid');
  assert.equal(o.paymentStatus, 'paid', 'tiền vẫn được ghi nhận dù mail lỗi');
  assert.equal(o.orderStatus, 'delivery_failed');
  assert.match(o.lastError, /Lỗi gửi mail/);
  const r2 = await handlePayosWebhook(body, { prisma, mailer, env: ENV });
  o = await reload(order.id);
  assert.equal(r2.result, 'duplicate');
  assert.equal(o.orderStatus, 'delivered');
  assert.equal(o.deliveryAttempts, 2);
  assert.equal(mailer.sent.length, 1);
});

test('Gửi lại bằng tay cho đơn đã giao → bỏ qua, không gửi trùng', async () => {
  const { order } = await newOrder('OT02');
  const mailer = fakeMailer();
  await handlePayosWebhook(webhookBody(order), { prisma, mailer, env: ENV });
  const again = await deliverOrder(order.id, { prisma, mailer, env: ENV });
  assert.equal(again.skipped, 'already_delivered');
  assert.equal(mailer.sent.length, 1);
});
