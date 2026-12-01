// Kiểm thử Vercel Gateway (api/gw.js) nối với Apps Script giả: trình duyệt → Gateway → Code.gs. Chạy: npm run test:gateway
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../api/gw.js';
import { createGas, seedLegacy, BASE_PROPS, payosHandler, signWebhook } from './gas/fake-google.mjs';

const SITE = 'https://otinh.example.test';
const ENV = { GAS_URL: 'https://script.google.com/macros/s/TEST/exec', GATEWAY_SECRET: BASE_PROPS.GATEWAY_SECRET, IP_HASH_SALT: 'salt-ip', SITE_URL: SITE };

function setup() {
  const gas = createGas({ props: { ...BASE_PROPS, DATA_MODE: 'v2', ADMIN_EMAIL: 'admin@otinh.test', ADMIN_INITIAL_PASSWORD: 'Initial-Pass-123' } });
  gas.state.fetchHandler = payosHandler(gas);
  seedLegacy(gas);
  gas.g.setupSchema();
  gas.g.migrateCatalog();
  const ctx = gas.g.buildCtx({});
  ctx.withLock(() => { ctx.repos.settings.update('AFFILIATE_ENABLED', { setting_value: 'true' }); ctx.repos.clearSettings(); });
  const seen = [];
  const fetchImpl = async (url, opt) => {
    assert.equal(url, ENV.GAS_URL);
    seen.push(opt.body);
    return new Response(JSON.stringify(gas.post(JSON.parse(opt.body))), { status: 200 });
  };
  const jar = {};
  const call = async (action, data = {}, { origin = SITE, ip = '203.0.113.9', headers = {}, keepJar = true } = {}) => {
    const h = new Headers({ 'content-type': 'text/plain;charset=utf-8', 'x-real-ip': ip, 'user-agent': 'test', ...headers });
    if (origin) h.set('origin', origin);
    const ck = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (ck && keepJar) h.set('cookie', ck);
    const res = await handle(new Request(SITE + '/api/gw', { method: 'POST', headers: h, body: JSON.stringify({ action, data }) }), ENV, fetchImpl);
    const setCookies = res.headers.getSetCookie();
    setCookies.forEach((c) => {
      const [kv] = c.split(';');
      const [k, v] = kv.split('=');
      if (/Max-Age=0/.test(c)) delete jar[k]; else jar[k] = v;
    });
    return { status: res.status, body: await res.json(), setCookies };
  };
  return { gas, call, jar, seen };
}

test('G1 Chặn Origin lạ, thiếu Origin khi không cùng site, action ngoài danh sách (kể cả auth.salt nội bộ)', async () => {
  const { call } = setup();
  assert.equal((await call('auth.me', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('auth.me', {}, { origin: null, headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await call('auth.me', {}, { origin: null, headers: { 'sec-fetch-site': 'same-origin' } })).body.code, 'UNAUTHORIZED');
  assert.equal((await call('auth.salt', { email: 'a@b.c' })).status, 404);
  assert.equal((await call('http.fetch', { url: 'https://x' })).status, 404);
});

test('G2 Đăng ký: kiểm tra mật khẩu tại Gateway; Apps Script KHÔNG bao giờ nhận mật khẩu; lưu scrypt', async () => {
  const { call, gas, seen } = setup();
  assert.equal((await call('aff.register', { full_name: 'A', email: 'a@example.test', phone: '0912345678', password: 'ngan', password_confirm: 'ngan', agree_terms: true })).body.code, 'BAD_PASSWORD');
  assert.equal((await call('aff.register', { full_name: 'A', email: 'a@example.test', phone: '0912345678', password: 'mat-khau-dai-1', password_confirm: 'khac-nhau-123', agree_terms: true })).body.code, 'BAD_PASSWORD');
  const r = await call('aff.register', { full_name: 'A', email: 'a@example.test', phone: '0912345678', password: 'mat-khau-dai-1', password_confirm: 'mat-khau-dai-1', agree_terms: true });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.ok(seen.every((b) => !b.includes('mat-khau-dai-1')), 'mật khẩu không rời Gateway');
  assert.match(gas.rows('users')[0].password_hash, /^scrypt1\$32768\$8\$1\$/);
});

test('G3 Đăng nhập: cookie __Host- HttpOnly Secure SameSite=Strict, không trả token cho JavaScript; sai mật khẩu 401', async () => {
  const { call, jar } = setup();
  await call('aff.register', { full_name: 'A', email: 'a@example.test', phone: '0912345678', password: 'mat-khau-dai-1', password_confirm: 'mat-khau-dai-1', agree_terms: true });
  const bad = await call('auth.login', { email: 'a@example.test', password: 'sai-mat-khau-1' });
  assert.equal(bad.status, 401);
  const ok = await call('auth.login', { email: 'A@example.test', password: 'mat-khau-dai-1' });
  assert.equal(ok.body.ok, true);
  assert.equal(ok.body.data.session_token, undefined);
  const sess = ok.setCookies.find((c) => c.startsWith('__Host-ot_sess='));
  assert.match(sess, /HttpOnly/);
  assert.match(sess, /Secure/);
  assert.match(sess, /SameSite=Strict/);
  assert.match(sess, /Path=\//);
  assert.ok(!/Domain=/i.test(sess));
  assert.ok(jar['__Host-ot_sess']);
  assert.equal(jar.ot_role, 'affiliate');
  const me = await call('auth.me');
  assert.equal(me.body.data.email, 'a@example.test');
  await call('auth.logout');
  assert.equal(jar['__Host-ot_sess'], undefined);
  assert.equal((await call('auth.me')).body.code, 'UNAUTHORIZED');
});

test('G4 Trọn luồng: admin bootstrap → đổi mật khẩu → duyệt CTV → click đặt cookie ref → mua → webhook → hoa hồng', async () => {
  const admin = setup();
  admin.gas.g.setupAdmin();
  let r = await admin.call('auth.login', { email: 'admin@otinh.test', password: 'Initial-Pass-123' });
  assert.equal(r.body.data.must_change_password, true);
  assert.equal((await admin.call('admin.dashboard')).body.code, 'MUST_CHANGE_PASSWORD');
  r = await admin.call('auth.changePassword', { current_password: 'Initial-Pass-123', new_password: 'Admin-Moi-Rat-Dai-1', new_password_confirm: 'Admin-Moi-Rat-Dai-1' });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal((await admin.call('admin.dashboard')).body.ok, true);
  assert.match(admin.gas.rows('users')[0].password_hash, /^scrypt1\$/);

  // CTV dùng cùng Apps Script, trình duyệt khác (jar riêng)
  const ctvJar = {};
  const as = (jar) => async (action, data, o = {}) => {
    const saved = { ...admin.jar };
    Object.keys(admin.jar).forEach((k) => delete admin.jar[k]);
    Object.assign(admin.jar, jar);
    const res = await admin.call(action, data, o);
    Object.keys(jar).forEach((k) => delete jar[k]);
    Object.assign(jar, admin.jar);
    Object.keys(admin.jar).forEach((k) => delete admin.jar[k]);
    Object.assign(admin.jar, saved);
    return res;
  };
  const ctv = as(ctvJar);
  await ctv('aff.register', { full_name: 'CTV', email: 'ctv@example.test', phone: '0900000001', password: 'mat-khau-ctv-1', password_confirm: 'mat-khau-ctv-1', agree_terms: true });
  const prof = admin.gas.rows('affiliate_profiles')[0];
  assert.equal((await admin.call('admin.affiliates.approve', { id: prof.id })).body.ok, true);
  await ctv('auth.login', { email: 'ctv@example.test', password: 'mat-khau-ctv-1' });
  assert.equal((await ctv('ctv.dashboard')).body.data.profile.status, 'approved');

  // Khách: trình duyệt thứ ba
  const buyerJar = {};
  const buyer = as(buyerJar);
  const click = await buyer('aff.click', { code: prof.affiliate_code, landing_page: '/' }, { ip: '198.51.100.1' });
  assert.deepEqual(click.body.data, { tracked: true });
  assert.ok(buyerJar['__Host-ot_ref']);
  assert.match(click.setCookies.find((c) => c.startsWith('__Host-ot_ref=')), /Max-Age=2592000.*HttpOnly/);
  const order = await buyer('order.create', { code: 'OT01', name: 'Khách', email: 'khach@example.test' }, { ip: '198.51.100.1' });
  assert.match(order.body.data.checkoutUrl, /pay\.payos\.vn/);
  const row = admin.gas.rows('orders')[0];
  assert.equal(row.attribution_type, 'external_referral');
  assert.equal(row.affiliate_id, prof.id);
  assert.equal(row.ip_hash.length, 64);
  admin.gas.post(signWebhook({ orderCode: Number(row.order_code), amount: 69000, reference: 'FT1', paymentLinkId: 'p', code: '00' }));
  assert.equal(admin.gas.rows('commissions')[0].commission_amount, 24150);
  const dash = (await ctv('ctv.dashboard')).body.data;
  assert.equal(dash.summary.external_orders, 1);
  assert.equal(dash.summary.commission_pending, 24150);
});

test('G5 ip_hash chỉ lấy từ header Vercel; trình duyệt không giả được click_id hay ip_hash qua body', async () => {
  const { call, gas, seen } = setup();
  await call('order.create', { code: 'OT02', name: 'K', email: 'k@example.test', ip_hash: 'gia-mao', click_id: 'abc' }, { ip: '192.0.2.7' });
  const env = JSON.parse(seen.at(-1));
  assert.notEqual(env.ip_hash, 'gia-mao');
  assert.equal(env.click_id, '');
  assert.equal(gas.rows('orders')[0].attribution_type, 'none');
});

test('G6 Giới hạn tần suất đăng nhập theo IP', async () => {
  const { call } = setup();
  let last;
  for (let i = 0; i < 21; i++) last = await call('auth.login', { email: 'x@example.test', password: 'abcdefghijk' }, { ip: '192.0.2.99' });
  assert.equal(last.status, 429);
});
