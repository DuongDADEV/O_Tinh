// Kiểm thử Apps Script (apps-script/dist/Code.gs) với dịch vụ Google giả. Chạy: npm run test:gas
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createGas, seedLegacy, BASE_PROPS, payosHandler, gwEnvelope, signWebhook } from './fake-google.mjs';

const KDF = { N: 32768, r: 8, p: 1 };
const SALT = Buffer.from('salt-salt-salt-1').toString('base64');
const keyOf = (pw) => createHmac('sha256', 'fake-scrypt').update(pw).digest('base64'); // Gateway thật dùng scrypt

function legacyEnv(extra = {}) {
  const env = createGas({ props: { ...BASE_PROPS, ...extra } });
  env.state.fetchHandler = payosHandler(env);
  seedLegacy(env);
  return env;
}

function v2env(extra = {}) {
  const env = legacyEnv({ DATA_MODE: 'v2', ADMIN_EMAIL: 'admin@otinh.test', ADMIN_INITIAL_PASSWORD: 'Initial-Pass-123', ...extra });
  env.g.setupSchema();
  env.g.migrateCatalog();
  setSetting(env, 'AFFILIATE_ENABLED', 'true');
  return env;
}

function setSetting(env, k, v) {
  const ctx = env.g.buildCtx({});
  ctx.withLock(() => { ctx.repos.settings.update(k, { setting_value: String(v) }); ctx.repos.clearSettings(); });
}

const api = (env, action, data, o) => env.post(gwEnvelope(action, data, { ts: env.g.Clock.now(), ...o }));
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };

function adminLogin(env) {
  env.g.setupAdmin();
  const salt = ok(api(env, 'auth.salt', { email: 'admin@otinh.test' }));
  assert.equal(salt.alg, 'hmac');
  const proof = createHmac('sha256', salt.salt).update('Initial-Pass-123').digest('hex');
  const s = ok(api(env, 'auth.login', { email: 'admin@otinh.test', password_proof: proof }));
  assert.equal(s.must_change_password, true);
  const blocked = api(env, 'admin.dashboard', {}, { token: s.session_token });
  assert.equal(blocked.code, 'MUST_CHANGE_PASSWORD');
  const s2 = ok(api(env, 'auth.changePassword', { password_proof: proof, new_password_salt: SALT, new_password_key: keyOf('Admin-New-Pass-1'), kdf: KDF }, { token: s.session_token }));
  return s2.session_token;
}

function registerCtv(env, { email = 'ctv@example.test', phone = '0912345678', name = 'CTV Một', ip = 'ip-reg' } = {}) {
  return api(env, 'aff.register', { full_name: name, email, phone, password_salt: SALT, password_key: keyOf('ctv-password-1'), kdf: KDF, agree_terms: true }, { ip_hash: ip });
}
const adminRelogin = (env) => ok(api(env, 'auth.login', { email: 'admin@otinh.test', password_key: keyOf('Admin-New-Pass-1') })).session_token;
const ctvLogin = (env, email = 'ctv@example.test') => ok(api(env, 'auth.login', { email, password_key: keyOf('ctv-password-1') })).session_token;

function approvedCtv(env, admin, opts = {}) {
  const reg = ok(registerCtv(env, opts));
  const prof = env.rows('affiliate_profiles').find((p) => p.affiliate_code === reg.affiliate_code);
  ok(api(env, 'admin.affiliates.approve', { id: prof.id }, { token: admin }));
  return { code: reg.affiliate_code, id: prof.id, token: ctvLogin(env, opts.email || 'ctv@example.test') };
}

function buy(env, { code = 'OT01', email = 'khach@example.test', phone = '', click_id = '', ip = 'ip-buyer' } = {}) {
  return ok(api(env, 'order.create', { code, name: 'Khách Hàng', email, phone }, { ip_hash: ip, click_id }));
}

function pay(env, orderCode, amount, over = {}) {
  return env.post(signWebhook({ orderCode: Number(orderCode), amount, description: 'x', reference: 'FT' + orderCode, paymentLinkId: 'plink-' + orderCode,
    counterAccountNumber: '9704001234567890', code: '00', desc: 'success', ...over }));
}
const orderRow = (env, code) => env.rows('orders').find((o) => String(o.order_code) === String(code));

// =================== A. Hồi quy luồng cũ (DATA_MODE=legacy, như production hiện tại) ===================

test('A1 Luồng cũ: tạo đơn → "Đơn hàng", payOS đúng chữ ký, webhook → giao mail, lặp không gửi lại', () => {
  const env = legacyEnv();
  assert.deepEqual(env.post({}).error !== undefined, true);
  assert.equal(JSON.parse(env.g.doGet().body).ok, true);
  const out = env.post({ code: 'OT01', name: 'Khách', email: 'Khach@Example.test', phone: '0912', promo: true });
  assert.match(out.checkoutUrl, /^https:\/\/pay\.payos\.vn\//);
  const row = env.sheet('Đơn hàng').rows[1];
  assert.equal(row[2], 'OT01');
  assert.equal(row[4], 69000);
  assert.equal(row[6], 'khach@example.test');
  assert.equal(row[8], 'Chờ thanh toán');
  assert.equal(row[11], 'Có');
  const req = env.fetches.find((f) => f.url.endsWith('/v2/payment-requests')).body;
  const sig = createHmac('sha256', BASE_PROPS.PAYOS_CHECKSUM_KEY)
    .update(`amount=${req.amount}&cancelUrl=${req.cancelUrl}&description=${req.description}&orderCode=${req.orderCode}&returnUrl=${req.returnUrl}`).digest('hex');
  assert.equal(req.signature, sig);
  assert.equal(req.returnUrl, 'https://otinh.example.test/cam-on/');
  const code = row[1];
  assert.deepEqual(pay(env, code, 69000), { success: true });
  assert.equal(env.sheet('Đơn hàng').rows[1][8], 'Đã thanh toán');
  assert.equal(env.mails.length, 1);
  assert.match(env.mails[0].htmlBody, /FAKE_OT01\/copy/);
  assert.match(env.mails[0].subject, /Weekly Planner/);
  pay(env, code, 69000);
  assert.equal(env.mails.length, 1, 'webhook lặp không gửi thêm');
});

test('A2 Luồng cũ: combo giao 2 link đúng thứ tự, lệch tiền không giao, sai chữ ký bị từ chối', () => {
  const env = legacyEnv();
  env.post({ code: 'CB02', name: 'K', email: 'k@example.test' });
  const code = env.sheet('Đơn hàng').rows[1][1];
  assert.equal(pay(env, code, 1000).success, true);
  assert.match(env.sheet('Đơn hàng').rows[1][10], /không khớp/);
  assert.equal(env.mails.length, 0);
  pay(env, code, 109000);
  assert.equal(env.mails.length, 1);
  const html = env.mails[0].htmlBody;
  assert.ok(html.indexOf('FAKE_OT01') < html.indexOf('FAKE_OT04'));
  const bad = signWebhook({ orderCode: Number(code), amount: 109000, code: '00' }, 'khoa-sai');
  assert.equal(env.post(bad).success, false);
});

test('A3 Luồng cũ: lỗi tạo link payOS ghi "Lỗi tạo link", mã sai báo lỗi thân thiện', () => {
  const env = legacyEnv();
  env.state.fetchHandler = payosHandler(env, { failCreate: true });
  assert.match(env.post({ code: 'OT02', name: 'K', email: 'k@example.test' }).error, /link thanh toán/);
  assert.equal(env.sheet('Đơn hàng').rows[1][8], 'Lỗi tạo link');
  assert.match(env.post({ code: 'XX99', name: 'K', email: 'k@example.test' }).error, /không tồn tại/);
});

test('A4 handleSendMail giữ nguyên: chữ ký đúng gửi 1 lần, sai chữ ký / gói cũ bị từ chối', () => {
  const env = legacyEnv({ MAIL_SHARED_SECRET: 'mail-secret' });
  const payload = JSON.stringify({ action: 'sendMail', to: 'a@example.test', subject: 'Tiếng Việt', text: 't', html: 'h', orderCode: '1', ts: Date.now() });
  const sig = createHmac('sha256', 'mail-secret').update(payload, 'utf8').digest('hex');
  assert.equal(env.post({ payload, sig }).ok, true);
  assert.equal(env.post({ payload, sig }).duplicate, true);
  assert.equal(env.mails.length, 1);
  assert.equal(env.post({ payload, sig: '0'.repeat(64) }).ok, false);
});

test('A5 API mới bị khoá khi chưa bật v2; gói tin không qua Gateway bị từ chối', () => {
  const env = legacyEnv();
  assert.equal(api(env, 'admin.dashboard', {}).code, 'NOT_READY');
  const forged = gwEnvelope('auth.me', {}, { secret: 'sai' });
  assert.equal(env.post(forged).code, 'BAD_GATEWAY_SIG');
  const old = gwEnvelope('order.create', { code: 'OT01' }, { ts: Date.now() - 10 * 60000 });
  assert.equal(env.post(old).code, 'STALE');
  const e = gwEnvelope('aff.click', { code: 'OTINXXXX' });
  env.post(e);
  assert.equal(env.post(e).code, 'REPLAY');
});

// =================== Khởi tạo & danh mục ===================

test('S1 setupSchema tạo đủ 16 tab, chạy lại an toàn; migrateCatalog đúng 7 mã, combo đúng thành phần và thứ tự', () => {
  const env = v2env();
  const tabs = ['users', 'affiliate_profiles', 'products', 'combos', 'combo_items', 'orders', 'affiliate_clicks', 'commissions',
    'commission_adjustments', 'payouts', 'risk_alerts', 'settings', 'audit_logs', 'user_sessions', 'payment_events', 'refunds'];
  tabs.forEach((t) => assert.ok(env.sheet(t), 'thiếu tab ' + t));
  assert.ok(env.sheet('Đơn hàng') && env.sheet('Kho sản phẩm'), 'tab cũ vẫn còn');
  assert.equal(JSON.stringify(env.g.setupSchema().created), '[]');
  assert.deepEqual(env.rows('products').map((p) => p.product_code), ['OT01', 'OT02', 'OT03', 'OT04']);
  assert.deepEqual(env.rows('combos').map((p) => p.product_code), ['CB01', 'CB02', 'CB03']);
  const ids = [...env.rows('products'), ...env.rows('combos')].map((p) => p.id);
  assert.equal(new Set(ids).size, 7, 'products và combos dùng chung dãy ID');
  const cb02 = env.rows('combos').find((c) => c.product_code === 'CB02');
  const items = env.rows('combo_items').filter((i) => i.combo_id === cb02.id).sort((a, b) => a.position - b.position);
  const byId = Object.fromEntries(env.rows('products').map((p) => [p.id, p.product_code]));
  assert.deepEqual(items.map((i) => byId[i.product_id]), ['OT01', 'OT04']);
  assert.equal(env.rows('settings').length, 9);
  assert.equal(env.g.migrateCatalog().added.length, 0, 'chạy lại không thêm trùng');
  assert.equal(env.g.checkCatalog().length, 0, 'giá khớp website');
});

test('S2 migrateCatalog dừng khi giá sheet lệch website', () => {
  const env = legacyEnv({ DATA_MODE: 'v2' });
  env.sheet('Kho sản phẩm').rows[1][2] = 2000;
  env.g.setupSchema();
  assert.throws(() => env.g.migrateCatalog(), /giá lệch/);
});

// =================== B. Affiliate ===================

test('B1 Đăng ký CTV: pending, mã duy nhất, email trùng bị chặn, không gửi mail, có audit', () => {
  const env = v2env();
  const r1 = ok(registerCtv(env));
  assert.equal(r1.status, 'pending');
  assert.match(r1.affiliate_code, /^OTIN[A-Z2-9]{4}$/);
  const r2 = ok(registerCtv(env, { email: 'b@example.test' }));
  assert.notEqual(r1.affiliate_code, r2.affiliate_code);
  assert.equal(registerCtv(env, { email: 'CTV@example.test' }).code, 'EMAIL_TAKEN');
  assert.equal(registerCtv(env, { email: 'c@example.test', phone: '123' }).ok, false);
  assert.equal(env.mails.length, 0);
  const u = env.rows('users').find((x) => x.email === 'ctv@example.test');
  assert.match(u.password_hash, /^scrypt1\$32768\$8\$1\$/);
  assert.ok(!u.password_hash.includes(keyOf('ctv-password-1')), 'không lưu khoá gốc');
  assert.ok(env.rows('audit_logs').some((a) => a.action === 'affiliate.register'));
  assert.equal(env.rows('affiliate_profiles')[0].phone, '0912345678');
});

test('B2 CTV pending không gọi được API dữ liệu; admin duyệt → gửi 1 thư; CTV không tự duyệt được', () => {
  const env = v2env();
  const admin = adminLogin(env);
  ok(registerCtv(env));
  const t = ctvLogin(env);
  const dash = ok(api(env, 'ctv.dashboard', {}, { token: t }));
  assert.equal(dash.profile.status, 'pending');
  assert.equal(dash.summary, undefined);
  assert.equal(api(env, 'ctv.orders', {}, { token: t }).code, 'FORBIDDEN');
  assert.equal(api(env, 'admin.affiliates.approve', { id: 1 }, { token: t }).code, 'FORBIDDEN');
  const prof = env.rows('affiliate_profiles')[0];
  const r = ok(api(env, 'admin.affiliates.approve', { id: prof.id }, { token: admin }));
  assert.equal(r.status, 'approved');
  assert.equal(r.mail, 'sent');
  assert.equal(env.mails.length, 1);
  assert.match(env.mails[0].subject, /được duyệt/);
});

test('B3 Click: CTV hợp lệ tạo click, trùng trong 30 phút dùng lại, CTV khoá/sai mã/tắt affiliate không ghi', () => {
  const env = v2env();
  const admin = adminLogin(env);
  const a = approvedCtv(env, admin);
  const c1 = ok(api(env, 'aff.click', { code: a.code, landing_page: '/san-pham/weekly-planner/' }, { ip_hash: 'ipX' }));
  assert.equal(c1.tracked, true);
  assert.equal(c1.cookie_days, 30);
  const c2 = ok(api(env, 'aff.click', { code: a.code, landing_page: '/san-pham/weekly-planner/?x=1' }, { ip_hash: 'ipX' }));
  assert.equal(c2.click_id, c1.click_id);
  assert.equal(env.rows('affiliate_clicks').length, 1);
  ok(api(env, 'aff.click', { code: a.code, landing_page: '/' }, { ip_hash: 'ipX' }));
  assert.equal(env.rows('affiliate_clicks').length, 2, 'trang khác là click mới');
  assert.equal(ok(api(env, 'aff.click', { code: 'OTINZZZZ', landing_page: '/' })).tracked, false);
  setSetting(env, 'AFFILIATE_ENABLED', 'false');
  assert.equal(ok(api(env, 'aff.click', { code: a.code, landing_page: '/' }, { ip_hash: 'ipY' })).tracked, false);
  setSetting(env, 'AFFILIATE_ENABLED', 'true');
  ok(api(env, 'admin.affiliates.lock', { id: a.id, reason: 'Kiểm tra' }, { token: admin }));
  assert.equal(ok(api(env, 'aff.click', { code: a.code, landing_page: '/' }, { ip_hash: 'ipZ' })).tracked, false);
  assert.equal(api(env, 'ctv.dashboard', {}, { token: a.token }).code, 'UNAUTHORIZED', 'khoá CTV thu hồi phiên');
});

test('B4 Attribution: external, self (email), self (phone), không ref, click hết hạn, click CTV khác (last-click), tắt affiliate', () => {
  const env = v2env();
  const admin = adminLogin(env);
  const a = approvedCtv(env, admin, { email: 'ctv@example.test', phone: '0912345678' });
  const b = approvedCtv(env, admin, { email: 'ctv2@example.test', phone: '0987654321', name: 'CTV Hai' });
  const click = (code, ip = 'ip1') => ok(api(env, 'aff.click', { code, landing_page: '/' }, { ip_hash: ip })).click_id;
  const ca = click(a.code);
  const ext = buy(env, { click_id: ca, email: 'khach@example.test' });
  const selfE = buy(env, { click_id: ca, email: 'CTV@example.test' });
  const selfP = buy(env, { click_id: ca, email: 'khac@example.test', phone: '+84 912 345 678' });
  const noref = buy(env, {});
  const cb = click(b.code, 'ip2');
  const last = buy(env, { click_id: cb });
  const r = (o) => orderRow(env, o.orderCode);
  assert.equal(r(ext).attribution_type, 'external_referral');
  assert.equal(r(ext).affiliate_id, a.id);
  assert.equal(r(ext).commission_rate_snapshot, 0.35);
  assert.equal(r(selfE).attribution_type, 'self_purchase');
  assert.equal(r(selfE).match_email, true);
  assert.equal(r(selfP).attribution_type, 'self_purchase');
  assert.equal(r(selfP).match_phone, true);
  assert.equal(r(noref).attribution_type, 'none');
  assert.equal(r(noref).affiliate_id, '');
  assert.equal(r(last).affiliate_id, b.id);
  env.setNow(Date.now() + 31 * 86400000);
  const expired = buy(env, { click_id: ca });
  assert.equal(r(expired).attribution_type, 'none', 'click quá COOKIE_DAYS');
  env.setNow(Date.now());
  setSetting(env, 'AFFILIATE_ENABLED', 'false');
  const off = buy(env, { click_id: ca });
  assert.equal(r(off).attribution_type, 'none');
  assert.equal(r(off).commission_rate_snapshot, '');
});

// =================== C. Thanh toán ===================

test('C1 Webhook v2: paid, lưu mã giao dịch, giao đúng 1 link; lặp lần lượt không tạo trùng; sai chữ ký ghi nhật ký', () => {
  const env = v2env();
  const o = buy(env, { code: 'OT03' });
  assert.match(o.checkoutUrl, /pay\.payos\.vn/);
  const row0 = orderRow(env, o.orderCode);
  assert.equal(row0.payment_link_id, 'plink-' + o.orderCode);
  assert.equal(row0.total_amount, 75000);
  assert.equal(pay(env, o.orderCode, 75000).success, true);
  const row = orderRow(env, o.orderCode);
  assert.equal(row.payment_status, 'paid');
  assert.equal(row.order_status, 'delivered');
  assert.equal(row.transaction_reference, 'FT' + o.orderCode);
  assert.equal(row.counter_account_masked, '****7890');
  assert.equal(env.mails.length, 1);
  assert.match(env.mails[0].htmlBody, /FAKE_OT03\/copy/);
  pay(env, o.orderCode, 75000);
  pay(env, o.orderCode, 75000, { reference: 'FT-khac' });
  assert.equal(env.mails.length, 1);
  assert.deepEqual(env.rows('payment_events').map((e) => e.result), ['paid', 'already_paid']);
  const bad = signWebhook({ orderCode: Number(o.orderCode), amount: 75000, code: '00' }, 'khoa-sai');
  assert.equal(env.post(bad).success, false);
  assert.equal(env.rows('payment_events').filter((e) => e.signature_valid === false).length, 1);
});

test('C2 Lệch tiền không paid/không hoa hồng; giao dịch không thành công bị bỏ qua; đơn tab cũ vẫn xử lý được', () => {
  const env = v2env();
  const o = buy(env);
  pay(env, o.orderCode, 1000);
  assert.equal(orderRow(env, o.orderCode).payment_status, 'pending');
  assert.match(orderRow(env, o.orderCode).last_error, /không khớp/);
  env.post({ ...signWebhook({ orderCode: Number(o.orderCode), amount: 69000, code: '01' }), code: '01', success: false });
  assert.equal(orderRow(env, o.orderCode).payment_status, 'pending');
  // đơn tạo trước khi chuyển (nằm ở tab cũ)
  env.sheet('Đơn hàng').appendRow([new Date(), 17000000000001, 'OT02', 'Việc của team', 79000, 'Cũ', 'cu@example.test', '', 'Chờ thanh toán', '', '', 'Không']);
  pay(env, 17000000000001, 79000);
  assert.equal(env.sheet('Đơn hàng').rows[1][8], 'Đã thanh toán');
  assert.equal(env.mails.length, 1);
});

test('C3 Gửi mail lỗi: tiền vẫn ghi nhận, delivery_failed; webhook lặp/đối soát giao lại; hết hạn mức không gửi', () => {
  const env = v2env();
  const o = buy(env, { code: 'CB01' });
  env.state.failMail = 1;
  pay(env, o.orderCode, 129000);
  let row = orderRow(env, o.orderCode);
  assert.equal(row.payment_status, 'paid');
  assert.equal(row.order_status, 'delivery_failed');
  pay(env, o.orderCode, 129000);
  row = orderRow(env, o.orderCode);
  assert.equal(row.order_status, 'delivered');
  assert.equal(row.delivery_attempts, 2);
  assert.equal(env.mails.length, 1);
  assert.equal((env.mails[0].htmlBody.match(/Tạo bản sao:/g) || []).length, 2, 'combo 2 nút');
  const o2 = buy(env);
  env.state.mailQuota = 0;
  pay(env, o2.orderCode, 69000);
  assert.match(orderRow(env, o2.orderCode).last_error, /hạn mức/);
});

test('C4 Đối soát: đơn pending đã trả ở payOS được ghi nhận khi webhook bị mất; đơn huỷ đánh dấu cancelled', () => {
  const env = v2env();
  const o = buy(env);
  const o2 = buy(env, { code: 'OT02' });
  env.state.payos = {
    [o.orderCode]: { id: 'plink-' + o.orderCode, status: 'PAID', amountPaid: 69000, transactions: [{ reference: 'FTREC', counterAccountNumber: '111122223333' }] },
    [o2.orderCode]: { id: 'plink-' + o2.orderCode, status: 'CANCELLED', amountPaid: 0, transactions: [] },
  };
  env.setNow(Date.now() + 5 * 60000);
  const r = env.g.reconcilePendingOrders();
  assert.equal(r.paid, 1);
  assert.equal(r.cancelled, 1);
  assert.equal(orderRow(env, o.orderCode).payment_status, 'paid');
  assert.equal(orderRow(env, o.orderCode).transaction_reference, 'FTREC');
  assert.equal(orderRow(env, o2.orderCode).payment_status, 'cancelled');
  assert.equal(env.mails.length, 1);
  pay(env, o.orderCode, 69000); // webhook đến muộn
  assert.equal(env.mails.length, 1, 'không gửi trùng');
  env.setNow(Date.now() + 2 * 86400000);
  const o3 = buy(env);
  env.setNow(Date.now() + 4 * 86400000);
  assert.equal(env.g.expirePendingOrders().expired, 1);
  assert.equal(orderRow(env, o3.orderCode).payment_status, 'expired');
});

test('C5 Đơn cũ (không action) khi DATA_MODE=v2 đi vào tab orders; payOS lỗi → failed/cancelled', () => {
  const env = v2env();
  const out = env.post({ code: 'OT04', name: 'K', email: 'k@example.test', promo: true });
  assert.match(out.checkoutUrl, /pay\.payos/);
  assert.equal(env.rows('orders')[0].product_code, 'OT04');
  assert.equal(env.rows('orders')[0].marketing_opt_in, true);
  env.state.fetchHandler = payosHandler(env, { failCreate: true });
  assert.equal(api(env, 'order.create', { code: 'OT01', name: 'K', email: 'k@example.test' }).ok, false);
  const last = env.rows('orders').at(-1);
  assert.equal(last.payment_status, 'failed');
  assert.equal(last.order_status, 'cancelled');
});

// =================== D. Hoa hồng ===================

function paidReferral(env, admin, a, { code = 'OT01', amount = 69000, email = 'khach@example.test', ip = 'ipB' } = {}) {
  const cid = ok(api(env, 'aff.click', { code: a.code, landing_page: '/' }, { ip_hash: ip })).click_id;
  const o = buy(env, { code, click_id: cid, email, ip });
  pay(env, o.orderCode, amount);
  return orderRow(env, o.orderCode);
}

test('D1 Hoa hồng: chốt tỷ lệ, combo 40%, tự mua vẫn có, đổi tỷ lệ sau không ảnh hưởng đơn cũ, mỗi đơn một hoa hồng', () => {
  const env = v2env();
  const admin = adminLogin(env);
  const a = approvedCtv(env, admin);
  const o1 = paidReferral(env, admin, a);
  const c1 = env.rows('commissions').find((c) => c.order_id === o1.id);
  assert.equal(c1.commission_amount, 24150);
  assert.equal(c1.status, 'pending');
  assert.equal(c1.attribution_type, 'external_referral');
  ok(api(env, 'admin.settings.update', { values: { PRODUCT_COMMISSION: 0.5 } }, { token: admin }));
  pay(env, o1.order_code, 69000);
  assert.equal(env.rows('commissions').filter((c) => c.order_id === o1.id).length, 1);
  assert.equal(env.rows('commissions').find((c) => c.order_id === o1.id).commission_rate, 0.35, 'tỷ lệ cũ giữ nguyên');
  const o2 = paidReferral(env, admin, a, { code: 'CB02', amount: 109000 });
  assert.equal(env.rows('commissions').find((c) => c.order_id === o2.id).commission_amount, 43600);
  const o3 = paidReferral(env, admin, a, { email: 'ctv@example.test' });
  const c3 = env.rows('commissions').find((c) => c.order_id === o3.id);
  assert.equal(c3.attribution_type, 'self_purchase');
  assert.equal(c3.commission_amount, 34500, 'tự mua vẫn có hoa hồng (tỷ lệ mới 50%)');
  ok(api(env, 'admin.affiliates.setRates', { id: a.id, rate_single_override: 0.2, rate_combo_override: '' }, { token: admin }));
  const o4 = paidReferral(env, admin, a);
  assert.equal(env.rows('commissions').find((c) => c.order_id === o4.id).commission_rate, 0.2, 'override CTV ưu tiên');
});

test('D2 Không có hoa hồng cho: đơn chưa trả, đơn không CTV, đơn lệch tiền', () => {
  const env = v2env();
  const admin = adminLogin(env);
  const a = approvedCtv(env, admin);
  const cid = ok(api(env, 'aff.click', { code: a.code, landing_page: '/' }, { ip_hash: 'i' })).click_id;
  const pending = buy(env, { click_id: cid });
  const wrong = buy(env, { click_id: cid });
  pay(env, wrong.orderCode, 5000);
  const none = buy(env);
  pay(env, none.orderCode, 69000);
  assert.equal(env.rows('commissions').length, 0);
  assert.ok(pending);
});

test('D3 Giữ 7 ngày rồi approved; hoàn tiền trước khi chi → reversed; tổng hoàn không vượt số đã thu', () => {
  const env = v2env();
  let admin = adminLogin(env);
  const a = approvedCtv(env, admin);
  const o1 = paidReferral(env, admin, a);
  const o2 = paidReferral(env, admin, a, { email: 'k2@example.test' });
  assert.equal(env.g.approveDueCommissions().approved, 0);
  ok(api(env, 'admin.orders.refund', { order_id: o2.id, amount: 69000, reason: 'Khách đổi ý', status: 'done', bank_reference: 'HT1' }, { token: admin }));
  assert.equal(env.rows('commissions').find((c) => c.order_id === o2.id).status, 'reversed');
  assert.equal(orderRow(env, o2.order_code).payment_status, 'refunded');
  assert.match(api(env, 'admin.orders.refund', { order_id: o2.id, amount: 1, reason: 'x' }, { token: admin }).error, /đơn đã thanh toán|vượt quá/);
  env.setNow(Date.now() + 8 * 86400000);
  admin = adminRelogin(env);
  a.token = ctvLogin(env);
  assert.equal(env.g.approveDueCommissions().approved, 1);
  assert.equal(env.rows('commissions').find((c) => c.order_id === o1.id).status, 'approved');
  assert.match(api(env, 'admin.orders.refund', { order_id: o1.id, amount: 70000, reason: 'x' }, { token: admin }).error, /vượt quá/);
});

test('D4 Hoàn một phần nhiều lần sau khi chi → clawback âm từng lần, không trùng, không vượt hoa hồng; trừ vào kỳ sau', () => {
  const env = v2env();
  let admin = adminLogin(env);
  setSetting(env, 'MIN_PAYOUT', '10000');
  const a = approvedCtv(env, admin);
  ok(api(env, 'ctv.updateBank', { bank_name: 'MB', bank_account: '0123 456 789', bank_owner: 'Ctv Mot' }, { token: a.token }));
  const o = paidReferral(env, admin, a, { code: 'CB02', amount: 109000 }); // hoa hồng 43.600
  env.setNow(Date.now() + 8 * 86400000);
  admin = adminRelogin(env);
  a.token = ctvLogin(env);
  env.g.approveDueCommissions();
  const pre = ok(api(env, 'admin.payouts.preview', {}, { token: admin }));
  assert.equal(pre.rows[0].net, 43600);
  const po = ok(api(env, 'admin.payouts.create', {}, { token: admin })).created[0];
  assert.equal(ok(api(env, 'admin.payouts.create', {}, { token: admin })).created.length, 0, 'không chi trùng');
  assert.match(api(env, 'admin.payouts.markPaid', { id: po.id, transaction_reference: 'CK1' }, { token: admin }).error, /không thể chuyển/);
  ok(api(env, 'admin.payouts.approve', { id: po.id }, { token: admin }));
  ok(api(env, 'admin.payouts.markPaid', { id: po.id, transaction_reference: 'CK1' }, { token: admin }));
  assert.equal(env.rows('commissions')[0].status, 'paid');
  const r1 = ok(api(env, 'admin.orders.refund', { order_id: o.id, amount: 50000, reason: 'Hoàn 1 phần', status: 'done' }, { token: admin }));
  assert.equal(r1.commission.amount, -20000);
  const r2 = ok(api(env, 'admin.orders.refund', { order_id: o.id, amount: 59000, reason: 'Hoàn nốt', status: 'requested' }, { token: admin }));
  assert.equal(r2.commission, null, 'chưa done thì chưa điều chỉnh');
  const r3 = ok(api(env, 'admin.orders.refund', { refund_id: r2.refund.id, status: 'done', bank_reference: 'HT2' }, { token: admin }));
  assert.equal(r3.commission.amount, -23600, 'không vượt phần hoa hồng còn lại');
  assert.equal(api(env, 'admin.orders.refund', { refund_id: r2.refund.id, status: 'done' }, { token: admin }).ok, false);
  assert.equal(env.rows('commission_adjustments').length, 2);
  assert.equal(orderRow(env, o.order_code).payment_status, 'refunded');
  const pre2 = ok(api(env, 'admin.payouts.preview', {}, { token: admin }));
  assert.equal(pre2.rows[0].net, -43600, 'khoản âm chờ trừ kỳ sau');
  assert.equal(pre2.rows[0].eligible, false);
  const dash = ok(api(env, 'ctv.dashboard', {}, { token: a.token }));
  assert.equal(dash.summary.next_payout_estimate, 0);
  assert.ok(env.rows('audit_logs').filter((x) => x.action.startsWith('order.refund')).length >= 3);
});

test('D5 Huỷ kỳ chi nhả hoa hồng để chi kỳ sau; CTV chưa có ngân hàng không đủ điều kiện', () => {
  const env = v2env();
  let admin = adminLogin(env);
  setSetting(env, 'MIN_PAYOUT', '10000');
  const a = approvedCtv(env, admin);
  paidReferral(env, admin, a);
  env.setNow(Date.now() + 8 * 86400000);
  admin = adminRelogin(env);
  a.token = ctvLogin(env);
  env.g.approveDueCommissions();
  assert.equal(ok(api(env, 'admin.payouts.preview', {}, { token: admin })).rows[0].eligible, false);
  ok(api(env, 'ctv.updateBank', { bank_name: 'VCB', bank_account: '9999888877', bank_owner: 'A' }, { token: a.token }));
  const po = ok(api(env, 'admin.payouts.create', {}, { token: admin })).created[0];
  ok(api(env, 'admin.payouts.cancel', { id: po.id, note: 'Sai kỳ' }, { token: admin }));
  assert.equal(env.rows('commissions')[0].payout_id, '');
  assert.equal(ok(api(env, 'admin.payouts.create', {}, { token: admin })).created.length, 1);
});

// =================== E. Phân quyền, phiên, bảo mật ===================

test('E1 CTV A không thấy dữ liệu CTV B; dashboard CTV không có tên/email/SĐT khách; CTV không gọi API admin', () => {
  const env = v2env();
  const admin = adminLogin(env);
  const a = approvedCtv(env, admin, { email: 'a@example.test', phone: '0911111111' });
  const b = approvedCtv(env, admin, { email: 'b@example.test', phone: '0922222222', name: 'B' });
  paidReferral(env, admin, a, { email: 'khach.bimat@example.test' });
  paidReferral(env, admin, b);
  const da = ok(api(env, 'ctv.dashboard', {}, { token: a.token }));
  const db = ok(api(env, 'ctv.dashboard', {}, { token: b.token }));
  assert.equal(da.summary.external_orders, 1);
  assert.equal(db.summary.external_orders, 1);
  const raw = JSON.stringify(ok(api(env, 'ctv.orders', {}, { token: a.token }))) + JSON.stringify(da);
  assert.ok(!raw.includes('khach.bimat'), 'không lộ email khách');
  assert.ok(!raw.includes('Khách Hàng'), 'không lộ tên khách');
  assert.ok(!/\d{14}/.test(JSON.stringify(da.recent_orders)), 'mã đơn đã che');
  assert.equal(api(env, 'admin.orders.list', {}, { token: a.token }).code, 'FORBIDDEN');
  assert.equal(api(env, 'ctv.dashboard', {}, { token: admin }).code, 'FORBIDDEN');
  const full = ok(api(env, 'admin.dashboard', { range: 'all' }, { token: admin }));
  assert.equal(full.orders_paid, 2);
  assert.equal(full.revenue_external, 138000);
});

test('E2 Sai mật khẩu 5 lần → khoá 15 phút; phiên hết hạn; đăng xuất thu hồi; đổi mật khẩu thu hồi phiên cũ', () => {
  const env = v2env();
  ok(registerCtv(env));
  for (let i = 0; i < 5; i++) assert.equal(api(env, 'auth.login', { email: 'ctv@example.test', password_key: keyOf('sai-' + i) }).code, 'BAD_LOGIN');
  assert.equal(api(env, 'auth.login', { email: 'ctv@example.test', password_key: keyOf('ctv-password-1') }).code, 'LOGIN_LOCKED');
  env.cache.clear();
  const t = ctvLogin(env);
  assert.equal(ok(api(env, 'auth.me', {}, { token: t })).role, 'affiliate');
  ok(api(env, 'auth.logout', {}, { token: t }));
  assert.equal(api(env, 'auth.me', {}, { token: t }).code, 'UNAUTHORIZED');
  const t2 = ctvLogin(env);
  const t3 = ctvLogin(env);
  const s = ok(api(env, 'auth.changePassword', { password_key: keyOf('ctv-password-1'), new_password_salt: SALT, new_password_key: keyOf('new-password-22'), kdf: KDF }, { token: t2 }));
  assert.equal(api(env, 'auth.me', {}, { token: t3 }).code, 'UNAUTHORIZED');
  assert.equal(ok(api(env, 'auth.me', {}, { token: s.session_token })).role, 'affiliate');
  env.setNow(Date.now() + 8 * 86400000);
  assert.equal(api(env, 'auth.me', {}, { token: s.session_token }).code, 'UNAUTHORIZED', 'hết hạn 7 ngày');
});

test('E3 Muối giả cho email lạ (không lộ email đã đăng ký); đặt lại mật khẩu qua link 1 lần', () => {
  const env = v2env();
  ok(registerCtv(env));
  const fake = ok(api(env, 'auth.salt', { email: 'khongco@example.test' }));
  assert.equal(fake.alg, 'scrypt');
  assert.equal(ok(api(env, 'auth.salt', { email: 'khongco@example.test' })).salt, fake.salt, 'muối giả ổn định');
  assert.deepEqual(ok(api(env, 'auth.requestReset', { email: 'khongco@example.test' })), { sent: true });
  assert.equal(env.mails.length, 0);
  ok(api(env, 'auth.requestReset', { email: 'ctv@example.test' }));
  assert.equal(env.mails.length, 1);
  const token = env.mails[0].body.match(/token=([a-f0-9]+)/)[1];
  ok(api(env, 'auth.reset', { token, new_password_salt: SALT, new_password_key: keyOf('reset-pass-123'), kdf: KDF }));
  assert.equal(api(env, 'auth.reset', { token, new_password_salt: SALT, new_password_key: keyOf('x-pass-12345'), kdf: KDF }).ok, false, 'link dùng 1 lần');
  assert.ok(ok(api(env, 'auth.login', { email: 'ctv@example.test', password_key: keyOf('reset-pass-123') })).session_token);
});

test('E4 Cảnh báo IP: 3 đơn đã trả cùng CTV + ip_hash trong 24h → 1 cảnh báo, đơn thứ 4 cập nhật; không tự khoá/huỷ', () => {
  const env = v2env();
  const admin = adminLogin(env);
  const a = approvedCtv(env, admin);
  for (let i = 0; i < 2; i++) paidReferral(env, admin, a, { email: `k${i}@example.test`, ip: 'ipSAME' });
  assert.equal(env.rows('risk_alerts').length, 0);
  paidReferral(env, admin, a, { email: 'k3@example.test', ip: 'ipSAME' });
  assert.equal(env.rows('risk_alerts').length, 1);
  paidReferral(env, admin, a, { email: 'k4@example.test', ip: 'ipSAME' });
  const alerts = env.rows('risk_alerts');
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].order_count, 4);
  assert.equal(env.rows('affiliate_profiles').find((p) => p.id === a.id).status, 'approved');
  assert.equal(env.rows('commissions').filter((c) => c.status === 'pending').length, 4);
  const list = ok(api(env, 'admin.risk.list', {}, { token: admin }));
  assert.equal(list.items[0].order_codes.length, 4);
  ok(api(env, 'admin.risk.review', { id: alerts[0].id, status: 'reviewed_ok', note: 'Văn phòng dùng chung wifi' }, { token: admin }));
  assert.equal(env.rows('risk_alerts')[0].status, 'reviewed_ok');
});

test('E5 Cấu hình có kiểm tra giá trị + audit; sản phẩm không sửa giá trực tiếp; nhật ký không chứa số tài khoản đầy đủ', () => {
  const env = v2env();
  const admin = adminLogin(env);
  assert.equal(api(env, 'admin.settings.update', { values: { PRODUCT_COMMISSION: 1.5 } }, { token: admin }).ok, false);
  assert.equal(api(env, 'admin.settings.update', { values: { PAYOUT_DAY: 31 } }, { token: admin }).ok, false);
  assert.equal(api(env, 'admin.settings.update', { values: { HACK: 1 } }, { token: admin }).ok, false);
  ok(api(env, 'admin.settings.update', { values: { COOKIE_DAYS: 45, AFFILIATE_ENABLED: true } }, { token: admin }));
  assert.ok(env.rows('audit_logs').some((x) => x.action === 'settings.update' && x.entity_id === 'COOKIE_DAYS'));
  assert.match(api(env, 'admin.products.update', { product_code: 'OT01', price: 1000 }, { token: admin }).error, /Không sửa giá/);
  const upd = ok(api(env, 'admin.products.update', { product_code: 'OT01', original_price: 120000, commission_rate_override: 0.3 }, { token: admin }));
  assert.equal(upd.original_price, 120000);
  ok(api(env, 'admin.combos.update', { product_code: 'CB01', items: ['OT02', 'OT01'] }, { token: admin }));
  const cb01 = ok(api(env, 'admin.products.list', {}, { token: admin })).find((p) => p.product_code === 'CB01');
  assert.deepEqual(cb01.items, ['OT02', 'OT01']);
  const a = approvedCtv(env, admin);
  ok(api(env, 'ctv.updateBank', { bank_name: 'MB', bank_account: '000111222333', bank_owner: 'x' }, { token: a.token }));
  assert.ok(!JSON.stringify(env.rows('audit_logs')).includes('000111222333'));
  assert.equal(ok(api(env, 'ctv.dashboard', {}, { token: a.token })).profile.bank_account_last4, '2333');
  assert.ok(!JSON.stringify(ok(api(env, 'ctv.dashboard', {}, { token: a.token }))).includes('000111222333'));
  // QĐ6: chi tiết CTV trong Admin chỉ hiện 4 số cuối; số đầy đủ chỉ ở màn hình Chi trả
  const detail = ok(api(env, 'admin.affiliates.get', { id: a.id }, { token: admin }));
  assert.equal(detail.bank_account, '****2333');
  assert.ok(!JSON.stringify(detail).includes('000111222333'));
  assert.equal(String(env.rows('affiliate_profiles').find((p) => p.id === a.id).bank_account), '000111222333', 'giữ số 0 đầu');
  assert.ok(!JSON.stringify(ok(api(env, 'admin.products.list', {}, { token: admin }))).includes('FAKE_OT'), 'không lộ link giao file');
});

test('E6 Đồng bộ giá từ catalog.json của website: xem trước rồi áp dụng, có audit', () => {
  const env = v2env();
  const admin = adminLogin(env);
  env.state.siteCatalog = { built_at: 'x', items: [
    { code: 'OT01', price: 79000 }, { code: 'OT02', price: 79000 }, { code: 'OT03', price: 75000 },
    { code: 'OT04', price: 59000 }, { code: 'CB01', price: 129000 }, { code: 'CB02', price: 109000 }, { code: 'CB03', price: 115000 }] };
  const dry = ok(api(env, 'admin.products.syncPrices', { apply: false }, { token: admin }));
  assert.deepEqual(dry.diffs.map((d) => d.code), ['OT01']);
  assert.equal(env.rows('products')[0].price, 69000);
  const done = ok(api(env, 'admin.products.syncPrices', { apply: true }, { token: admin }));
  assert.deepEqual(done.changed, ['OT01']);
  assert.equal(env.rows('products')[0].price, 79000);
  assert.equal(buy(env).checkoutUrl.length > 0, true);
  assert.equal(env.rows('orders').at(-1).total_amount, 79000);
});

test('E7 Báo cáo tách external/self/none, xuất được; nhật ký chỉ đọc; trigger cài đủ 6', () => {
  const env = v2env();
  const admin = adminLogin(env);
  const a = approvedCtv(env, admin);
  paidReferral(env, admin, a);
  paidReferral(env, admin, a, { email: 'ctv@example.test', ip: 'ipC' });
  pay(env, buy(env).orderCode, 69000);
  const rep = ok(api(env, 'admin.reports.summary', { range: 'all', group_by: 'attribution' }, { token: admin }));
  const by = Object.fromEntries(rep.rows.map((r) => [r.key, r]));
  assert.equal(by.external_referral.orders, 1);
  assert.equal(by.self_purchase.orders, 1);
  assert.equal(by.none.orders, 1);
  const repA = ok(api(env, 'admin.reports.summary', { range: 'all', group_by: 'affiliate' }, { token: admin }));
  const rowA = repA.rows.find((r) => r.key === a.code);
  assert.equal(rowA.clicks, 2);
  assert.equal(rowA.conversion_rate, 50);
  assert.equal(rowA.gross_profit, 138000 - 48300);
  assert.ok(ok(api(env, 'admin.audit.list', {}, { token: admin })).total > 0);
  assert.equal(api(env, 'admin.audit.delete', {}, { token: admin }).code, 'NOT_FOUND');
  assert.equal(env.g.installTriggers().length, 6);
});

test('F1 setupStaging: từ chối khi chưa đặt ENV_NAME/production; staging tự sinh khoá, cài đủ, không gọi payOS', () => {
  const prod = legacyEnv();
  assert.equal(prod.g.setupStaging().ok, false);
  assert.equal(prod.rows ? prod.ss.getSheetByName('orders') : null, null);
  const env = legacyEnv({ ENV_NAME: 'staging', GATEWAY_SECRET: '', PASSWORD_PEPPER: '', ADMIN_EMAIL: 'admin@otinh.test', ADMIN_INITIAL_PASSWORD: 'Initial-Pass-123' });
  delete env.props.GATEWAY_SECRET; delete env.props.PASSWORD_PEPPER; delete env.props.MAIL_MODE;
  const r = env.g.setupStaging();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(JSON.parse(JSON.stringify(r.generated)), ['GATEWAY_SECRET', 'PASSWORD_PEPPER']);
  assert.match(env.props.GATEWAY_SECRET, /^[a-f0-9]{64}$/);
  assert.notEqual(env.props.GATEWAY_SECRET, env.props.PASSWORD_PEPPER);
  assert.equal(env.props.DATA_MODE, 'v2');
  assert.equal(env.props.MAIL_MODE, 'log');
  assert.equal(r.admin, true);
  assert.equal(r.triggers, 6);
  assert.ok(env.rows('products').length >= 4);
  assert.ok(!env.state.alerts.join('\n').includes(env.props.GATEWAY_SECRET), 'không được hiện khoá');
  assert.equal(env.fetches.filter((f) => /payos/.test(f.url)).length, 0);
  // Chạy lại: không đổi khoá đã có
  const keep = env.props.GATEWAY_SECRET;
  assert.equal(env.g.setupStaging().generated.length, 0);
  assert.equal(env.props.GATEWAY_SECRET, keep);
});

test('F2 registerWebhook bị chặn ngoài Production (không gọi payOS)', () => {
  const env = legacyEnv({ ENV_NAME: 'staging' });
  assert.equal(env.g.registerWebhook().reason, 'not_production');
  assert.equal(env.fetches.length, 0);
});

test('F3 Văn bản dạng số giữ nguyên khi ghi sheet (SĐT 0…, mã đơn); tự mua nhận ra theo SĐT', () => {
  const env = v2env();
  const admin = adminLogin(env);
  const a = approvedCtv(env, admin, { phone: '0943338398' });
  const prof = env.rows('affiliate_profiles').find((p) => p.id === a.id);
  assert.equal(prof.phone, '0943338398');
  assert.equal(typeof prof.phone, 'string');
  const cid = ok(api(env, 'aff.click', { code: a.code, landing_page: '/' }, { ip_hash: 'ipP' })).click_id;
  const o = buy(env, { email: 'nguoi-khac@example.test', phone: '+84 943 338 398', click_id: cid, ip: 'ipP' });
  const row = orderRow(env, o.orderCode);
  assert.equal(row.attribution_type, 'self_purchase');
  assert.equal(row.match_phone, true);
  assert.equal(typeof row.order_code, 'string');
});

test('F4 Menu chạy ngay: duyệt hoa hồng đến hạn và đối soát dùng đúng job, có báo kết quả', () => {
  const env = v2env();
  const admin = adminLogin(env);
  ok(api(env, 'admin.settings.update', { values: { COMMISSION_HOLD_DAYS: '0' } }, { token: admin }));
  const a = approvedCtv(env, admin);
  paidReferral(env, admin, a);
  assert.equal(env.rows('commissions')[0].status, 'pending');
  env.g.menuApproveDueNow();
  assert.equal(env.rows('commissions')[0].status, 'approved');
  assert.match(env.state.alerts.at(-1), /Duyệt hoa hồng đến hạn/);
  env.g.menuReconcileNow();
  assert.match(env.state.alerts.at(-1), /Đối soát đơn chờ/);
});

test('F5 withLock đẩy dữ liệu xuống sheet (flush) TRƯỚC khi nhả khoá; menu flush trước khi hiện hộp thoại', () => {
  const env = v2env();
  env.state.lockLog.length = 0;
  buy(env);
  const log = env.state.lockLog.join(',');
  assert.ok(log.length > 0);
  // mọi lần nhả khoá đều ngay sau một lần flush
  env.state.lockLog.forEach((x, i) => { if (x === 'release') assert.equal(env.state.lockLog[i - 1], 'flush', log); });
  env.state.lockLog.length = 0;
  env.g.menuApproveDueNow();
  assert.equal(env.state.lockLog.at(-1), 'flush', 'flush trước alert');
});
