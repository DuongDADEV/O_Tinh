// Kiểm thử trọn bộ: gọi ĐỦ mọi action trong ACTIONS của api/gw.js qua Gateway thật → Apps Script giả,
// và ma trận quyền (khách / CTV / admin). Chạy: npm run test:e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle } from '../api/gw.js';
import { createGas, seedLegacy, BASE_PROPS, payosHandler, signWebhook } from './gas/fake-google.mjs';

const SITE = 'https://otinh.example.test';
const ENV = { GAS_URL: 'https://script.google.com/macros/s/TEST/exec', GATEWAY_SECRET: BASE_PROPS.GATEWAY_SECRET, IP_HASH_SALT: 'salt-ip', SITE_URL: SITE };
const ACTIONS = [...readFileSync(new URL('../api/gw.js', import.meta.url), 'utf8')
  .match(/const ACTIONS = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const PUBLIC = ['order.create', 'lead.custom', 'aff.click', 'aff.register', 'auth.login', 'auth.logout', 'auth.requestReset', 'auth.reset'];

function world() {
  const gas = createGas({ props: { ...BASE_PROPS, DATA_MODE: 'v2', ADMIN_EMAIL: 'admin@otinh.test', ADMIN_INITIAL_PASSWORD: 'Initial-Pass-123' } });
  gas.state.fetchHandler = payosHandler(gas);
  seedLegacy(gas);
  gas.g.setupSchema();
  gas.g.migrateCatalog();
  gas.g.setupAdmin();
  const ctx = gas.g.buildCtx({});
  ctx.withLock(() => { ctx.repos.settings.update('AFFILIATE_ENABLED', { setting_value: 'true' }); ctx.repos.clearSettings(); });
  const fetchImpl = async (url, opt) => new Response(JSON.stringify(gas.post(JSON.parse(opt.body))), { status: 200 });
  const used = new Set();
  const browser = (ip) => {
    const jar = {};
    return async (action, data = {}) => {
      used.add(action);
      const h = new Headers({ origin: SITE, 'content-type': 'text/plain;charset=utf-8', 'x-real-ip': ip, 'user-agent': 'e2e' });
      const ck = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      if (ck) h.set('cookie', ck);
      const res = await handle(new Request(SITE + '/api/gw', { method: 'POST', headers: h, body: JSON.stringify({ action, data }) }), ENV, fetchImpl);
      res.headers.getSetCookie().forEach((c) => { const [k, v] = c.split(';')[0].split('='); if (/Max-Age=0/.test(c)) delete jar[k]; else jar[k] = v; });
      return { status: res.status, ...(await res.json()) };
    };
  };
  const ok = async (p) => { const r = await p; assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
  const pay = (row) => gas.post(signWebhook({ orderCode: Number(row.order_code), amount: Number(row.total_amount), reference: 'FT' + row.order_code, paymentLinkId: 'p' + row.order_code, code: '00' }));
  return { gas, browser, ok, pay, used };
}

test('E1 Gọi đủ mọi action qua Gateway: admin → CTV → khách → hoa hồng → chi trả → hoàn tiền → đặt lại mật khẩu', async () => {
  const { gas, browser, ok, pay, used } = world();
  const admin = browser('203.0.113.1');
  const ctv = browser('203.0.113.2');
  const ctv2 = browser('203.0.113.3');

  // Admin khởi tạo
  await ok(admin('auth.login', { email: 'admin@otinh.test', password: 'Initial-Pass-123' }));
  await ok(admin('auth.changePassword', { current_password: 'Initial-Pass-123', new_password: 'Admin-Moi-Rat-Dai-1', new_password_confirm: 'Admin-Moi-Rat-Dai-1' }));
  assert.equal((await ok(admin('auth.me'))).role, 'admin');
  await ok(admin('admin.settings.update', { values: { COMMISSION_HOLD_DAYS: 0, MIN_PAYOUT: 1000 } }));
  const settings = await ok(admin('admin.settings.get'));
  assert.equal(settings.find((s) => s.key === 'MIN_PAYOUT').value, '1000');

  // Hai CTV đăng ký; duyệt 1, từ chối 1
  await ok(ctv('aff.register', { full_name: 'CTV Một', email: 'ctv1@example.test', phone: '0900000011', password: 'mat-khau-ctv-1', password_confirm: 'mat-khau-ctv-1', agree_terms: true }));
  await ok(ctv2('aff.register', { full_name: 'CTV Hai', email: 'ctv2@example.test', phone: '0900000022', password: 'mat-khau-ctv-2', password_confirm: 'mat-khau-ctv-2', agree_terms: true }));
  const list = await ok(admin('admin.affiliates.list', { status: 'pending' }));
  assert.equal(list.total, 2);
  const [p1, p2] = ['ctv1@example.test', 'ctv2@example.test'].map((e) => gas.rows('affiliate_profiles').find((p) => p.email === e));
  await ok(admin('admin.affiliates.approve', { id: p1.id }));
  await ok(admin('admin.affiliates.reject', { id: p2.id, reason: 'Thiếu thông tin' }));
  await ok(admin('admin.affiliates.lock', { id: p1.id, reason: 'Thử khoá' }));
  await ok(admin('admin.affiliates.unlock', { id: p1.id }));
  await ok(admin('admin.affiliates.setRates', { id: p1.id, rate_single_override: 0.3, rate_combo_override: '' }));
  const det = await ok(admin('admin.affiliates.get', { id: p1.id }));
  assert.equal(det.profile.status, 'approved');

  // CTV đăng nhập, cập nhật ngân hàng, xem các mục
  await ok(ctv('auth.login', { email: 'ctv1@example.test', password: 'mat-khau-ctv-1' }));
  const bank = await ok(ctv('ctv.updateBank', { bank_name: 'Vietcombank', bank_account: '0123456789', bank_owner: 'ctv mot' }));
  assert.equal(bank.bank_account_last4, '6789');
  const dash = await ok(ctv('ctv.dashboard'));
  assert.match(dash.links.home, /\?ref=/);

  // Khách: bấm link, mua lẻ + combo, trả tiền
  for (const [code, ip] of [['OT01', '198.51.100.1'], ['CB01', '198.51.100.2']]) {
    const buyer = browser(ip);
    assert.deepEqual(await ok(buyer('aff.click', { code: p1.affiliate_code, landing_page: '/' })), { tracked: true });
    assert.deepEqual(await ok(buyer('lead.custom', { name: 'Khách Lẻ', phone: '0900000099', need: 'Cần mẫu riêng cho tiệm' })), { ok: true });
    assert.ok(gas.sheet('Khách thiết kế riêng').getLastRow() >= 2, 'lead được lưu vào tab riêng');
    assert.equal(gas.sheet('Khách thiết kế riêng').rows[1][2], '0900000099', 'giữ số 0 đầu SĐT');
    await ok(buyer('order.create', { code, name: 'Khách ' + code, email: code.toLowerCase() + '@example.test' }));
  }
  gas.rows('orders').forEach(pay);
  const orders = await ok(admin('admin.orders.list', {}));
  assert.equal(orders.total, 2);
  const o1 = gas.rows('orders').find((o) => o.product_code === 'OT01');
  assert.equal((await ok(admin('admin.orders.get', { id: o1.id }))).order.payment_status, 'paid');
  await ok(admin('admin.orders.resendMail', { id: o1.id }));

  // Hoa hồng: 30% riêng cho lẻ, 40% combo mặc định
  const coms = await ok(admin('admin.commissions.list', {}));
  assert.equal(coms.total, 2);
  const single = gas.rows('commissions').find((c) => c.order_id === o1.id);
  assert.equal(single.commission_amount, Math.round(Number(o1.total_amount) * 0.3));
  for (const a of ['ctv.orders', 'ctv.commissions', 'ctv.payouts']) assert.ok((await ok(ctv(a, {}))).items, a);
  assert.equal((await ok(ctv('ctv.clicks', {}))).total, 2);
  // CTV không thấy thông tin khách
  const myOrders = JSON.stringify(await ok(ctv('ctv.orders', {})));
  assert.ok(!/@example\.test|Khách OT01/.test(myOrders), 'lộ thông tin khách cho CTV');

  // Hoàn tiền đơn combo → thu hồi hoa hồng; huỷ tay hoa hồng còn lại rồi kiểm tra
  const oc = gas.rows('orders').find((o) => o.product_code === 'CB01');
  await ok(admin('admin.orders.refund', { order_id: oc.id, amount: oc.total_amount, reason: 'Khách đổi ý', status: 'done' }));
  assert.equal(gas.rows('commissions').find((c) => c.order_id === oc.id).status, 'reversed');

  // Chi trả: duyệt hoa hồng đến hạn → xem trước → tạo → duyệt → đã chuyển khoản
  gas.g.approveDueCommissions();
  const prev = await ok(admin('admin.payouts.preview'));
  assert.equal(prev.rows.length, 1);
  const created = await ok(admin('admin.payouts.create', { affiliate_ids: [p1.id] }));
  const po = (created.created || created)[0] || gas.rows('payouts')[0];
  await ok(admin('admin.payouts.approve', { id: po.id }));
  await ok(admin('admin.payouts.markPaid', { id: po.id, transaction_reference: 'FT999' }));
  assert.equal((await ok(admin('admin.payouts.list', {}))).items[0].status, 'paid');
  assert.equal((await ok(ctv('ctv.payouts', {}))).items[0].status, 'paid');

  // Hoa hồng đã chi không được huỷ tay; payout đã chi không huỷ được
  assert.equal((await admin('admin.commissions.reverse', { id: single.id, reason: 'x' })).ok, false);
  assert.equal((await admin('admin.payouts.cancel', { id: po.id, note: 'x' })).ok, false);

  // Danh mục, báo cáo, rủi ro, nhật ký
  const prods = await ok(admin('admin.products.list'));
  assert.ok(prods.every((p) => p.delivery_url === undefined), 'không lộ link giao file cho trình duyệt');
  const p01 = prods.find((p) => p.product_code === 'OT01');
  await ok(admin('admin.products.update', { product_code: 'OT01', status: p01.status }));
  const cb = prods.find((p) => p.product_type === 'combo');
  await ok(admin('admin.combos.update', { product_code: cb.product_code, status: cb.status }));
  assert.equal((await admin('admin.products.update', { product_code: 'OT01', price: 1000 })).ok, false, 'không cho sửa giá qua Admin');
  const sync = await admin('admin.products.syncPrices', { apply: false });
  assert.ok(sync.ok || sync.code, 'syncPrices trả về có kiểm soát');
  assert.ok((await ok(admin('admin.reports.summary', {}))));
  assert.ok((await ok(admin('admin.dashboard', {}))));
  const risks = await ok(admin('admin.risk.list', {}));
  if (risks.items.length) await ok(admin('admin.risk.review', { id: risks.items[0].id, status: 'dismissed', note: 'Đã xem' }));
  else await admin('admin.risk.review', { id: 999, status: 'dismissed' });
  assert.ok((await ok(admin('admin.audit.list', {}))).total > 5);

  // Quên mật khẩu → đặt lại → mật khẩu cũ hết hiệu lực
  gas.mails.length = 0;
  assert.deepEqual(await ok(browser('203.0.113.9')('auth.requestReset', { email: 'ctv1@example.test' })), { sent: true });
  assert.deepEqual(await ok(browser('203.0.113.9')('auth.requestReset', { email: 'khong-ton-tai@example.test' })), { sent: true });
  assert.equal(gas.mails.length, 1, 'chỉ email có tài khoản mới nhận mail');
  const token = gas.mails[0].body.match(/token=([a-f0-9]+)/)[1];
  await ok(browser('203.0.113.9')('auth.reset', { token, new_password: 'mat-khau-moi-123', new_password_confirm: 'mat-khau-moi-123' }));
  assert.equal((await ctv('auth.me')).code, 'UNAUTHORIZED', 'phiên cũ bị thu hồi sau khi đặt lại');
  assert.equal((await ctv('auth.login', { email: 'ctv1@example.test', password: 'mat-khau-ctv-1' })).status, 401);
  await ok(ctv('auth.login', { email: 'ctv1@example.test', password: 'mat-khau-moi-123' }));
  await ok(ctv('auth.logout'));
  assert.equal((await ctv('auth.me')).code, 'UNAUTHORIZED');

  const missing = ACTIONS.filter((a) => !used.has(a));
  assert.deepEqual(missing, [], 'action chưa được gọi: ' + missing.join(', '));
});

test('E2 Ma trận quyền: khách không vào được gì cần đăng nhập; CTV không gọi được admin.*; admin không gọi được ctv.*', async () => {
  const { gas, browser, ok } = world();
  const guest = browser('192.0.2.1');
  for (const a of ACTIONS.filter((x) => !PUBLIC.includes(x))) {
    const r = await guest(a, a === 'auth.changePassword' ? { current_password: 'x', new_password: 'mat-khau-hop-le-1', new_password_confirm: 'mat-khau-hop-le-1' } : { id: 1 });
    assert.equal(r.code, 'UNAUTHORIZED', a);
  }
  const ctv = browser('192.0.2.2');
  await ok(ctv('aff.register', { full_name: 'C', email: 'c@example.test', phone: '0900000033', password: 'mat-khau-ctv-3', password_confirm: 'mat-khau-ctv-3', agree_terms: true }));
  await ok(ctv('auth.login', { email: 'c@example.test', password: 'mat-khau-ctv-3' }));
  for (const a of ACTIONS.filter((x) => x.startsWith('admin.'))) assert.equal((await ctv(a, { id: 1 })).code, 'FORBIDDEN', a);
  const admin = browser('192.0.2.3');
  await ok(admin('auth.login', { email: 'admin@otinh.test', password: 'Initial-Pass-123' }));
  for (const a of ACTIONS.filter((x) => x.startsWith('admin.') || x.startsWith('ctv.'))) {
    assert.equal((await admin(a, {})).code, 'MUST_CHANGE_PASSWORD', 'admin chưa đổi mật khẩu: ' + a);
  }
  await ok(admin('auth.changePassword', { current_password: 'Initial-Pass-123', new_password: 'Admin-Moi-Rat-Dai-1', new_password_confirm: 'Admin-Moi-Rat-Dai-1' }));
  for (const a of ACTIONS.filter((x) => x.startsWith('ctv.'))) assert.equal((await admin(a, {})).code, 'FORBIDDEN', a);
  // CTV chưa duyệt không xem được dữ liệu CTV khác, cũng không có link chia sẻ
  const d = await ctv('ctv.dashboard');
  assert.ok(!d.ok || d.data.profile.status === 'pending');
  assert.equal(gas.rows('affiliate_profiles')[0].status, 'pending');
});
