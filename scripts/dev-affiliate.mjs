// CHỈ DÙNG CỤC BỘ: xem thử website + Affiliate với Apps Script GIẢ (tests/gas/fake-google.mjs) và Gateway thật (api/gw.js).
// Không gọi Google, payOS hay gửi mail thật. Dữ liệu nằm trong bộ nhớ, mất khi tắt.
// Chạy: npm run dev:affiliate  →  http://localhost:4174
// Tài khoản thử (chỉ tồn tại trong bộ nhớ của máy chủ này): xem hằng DEV_ACCOUNTS bên dưới.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from '../api/gw.js';
import { createGas, seedLegacy, BASE_PROPS, payosHandler, signWebhook } from '../tests/gas/fake-google.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 4174);
const SITE = `http://localhost:${PORT}`;
const DEV_ACCOUNTS = {
  admin: { email: 'admin@otinh.test', initial: 'Dev-Initial-Pass-1', password: 'Dev-Admin-Pass-123' },
  ctv: { email: 'ctv@otinh.test', password: 'Dev-Ctv-Pass-123', name: 'Nguyễn Thị Thử', phone: '0900000001' },
  ctvPending: { email: 'cho-duyet@otinh.test', password: 'Dev-Ctv-Pass-456', name: 'Trần Văn Chờ', phone: '0900000002' },
};
const ENV = { GAS_URL: 'https://script.google.com/macros/s/DEV/exec', GATEWAY_SECRET: BASE_PROPS.GATEWAY_SECRET, IP_HASH_SALT: 'dev-ip-salt', SITE_URL: SITE };

const gas = createGas({ props: { ...BASE_PROPS, SITE_URL: SITE, DATA_MODE: 'v2', ENV_NAME: 'dev', MAIL_MODE: 'log', ADMIN_EMAIL: DEV_ACCOUNTS.admin.email, ADMIN_INITIAL_PASSWORD: DEV_ACCOUNTS.admin.initial } });
gas.state.fetchHandler = payosHandler(gas);
gas.state.siteCatalog = JSON.parse(await readFile(path.join(DIST, 'catalog.json'), 'utf8'));
seedLegacy(gas);
gas.g.setupSchema();
gas.g.migrateCatalog();
gas.g.setupAdmin();
const ctx = gas.g.buildCtx({});
ctx.withLock(() => { ctx.repos.settings.update('AFFILIATE_ENABLED', { setting_value: 'true' }); ctx.repos.clearSettings(); });
const fetchImpl = async (url, opt) => new Response(JSON.stringify(gas.post(JSON.parse(opt.body))), { status: 200 });

// ---- dữ liệu mẫu qua đúng đường Gateway ----
async function call(jar, action, data = {}, ip = '203.0.113.10') {
  const h = new Headers({ 'content-type': 'text/plain;charset=utf-8', origin: SITE, 'x-real-ip': ip, 'user-agent': 'seed' });
  const ck = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  if (ck) h.set('cookie', ck);
  const res = await handle(new Request(SITE + '/api/gw', { method: 'POST', headers: h, body: JSON.stringify({ action, data }) }), ENV, fetchImpl);
  for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (/Max-Age=0/.test(c)) delete jar[k]; else jar[k] = v; }
  const body = await res.json();
  if (!body.ok) throw new Error(action + ': ' + body.error);
  return body.data;
}
async function seed() {
  const A = DEV_ACCOUNTS;
  const admin = {};
  await call(admin, 'auth.login', { email: A.admin.email, password: A.admin.initial });
  await call(admin, 'auth.changePassword', { current_password: A.admin.initial, new_password: A.admin.password, new_password_confirm: A.admin.password });
  await call({}, 'aff.register', { full_name: A.ctv.name, email: A.ctv.email, phone: A.ctv.phone, password: A.ctv.password, password_confirm: A.ctv.password, agree_terms: true });
  await call({}, 'aff.register', { full_name: A.ctvPending.name, email: A.ctvPending.email, phone: A.ctvPending.phone, password: A.ctvPending.password, password_confirm: A.ctvPending.password, agree_terms: true });
  const prof = gas.rows('affiliate_profiles').find((p) => p.email === A.ctv.email);
  await call(admin, 'admin.affiliates.approve', { id: prof.id });
  const buys = [['OT01', 'Khách A', 'khach-a@example.test', '198.51.100.1'], ['CB01', 'Khách B', 'khach-b@example.test', '198.51.100.2'],
    ['OT03', 'Khách C', 'khach-c@example.test', '198.51.100.3'], ['OT04', A.ctv.name, A.ctv.email, '198.51.100.4']];
  for (const [code, name, email, ip] of buys) {
    const b = {};
    await call(b, 'aff.click', { code: prof.affiliate_code, landing_page: '/' }, ip);
    const o = await call(b, 'order.create', { code, name, email }, ip);
    const row = gas.rows('orders').find((r) => String(r.order_code) === String(o.orderCode));
    if (code !== 'OT03') gas.post(signWebhook({ orderCode: Number(row.order_code), amount: Number(row.total_amount), description: 'x', reference: 'FT' + row.order_code, paymentLinkId: 'plink-' + row.order_code, counterAccountNumber: '9704001234567890', code: '00', desc: 'success' }));
  }
  for (let i = 0; i < 3; i++) await call({}, 'aff.click', { code: prof.affiliate_code, landing_page: '/san-pham/' }, '198.51.100.' + (20 + i));
  const plain = {};
  const o = await call(plain, 'order.create', { code: 'OT02', name: 'Khách lẻ', email: 'khach-le@example.test' });
  const row = gas.rows('orders').find((r) => String(r.order_code) === String(o.orderCode));
  gas.post(signWebhook({ orderCode: Number(row.order_code), amount: Number(row.total_amount), description: 'x', reference: 'FT' + row.order_code, paymentLinkId: 'plink-' + row.order_code, code: '00', desc: 'success' }));
  return prof.affiliate_code;
}
const refCode = await seed();

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.xml': 'application/xml', '.txt': 'text/plain' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'";

createServer(async (req, res) => {
  const url = new URL(req.url, SITE);
  if (url.pathname === '/api/gw') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    headers.set('x-real-ip', '127.0.0.1');
    const r = await handle(new Request(SITE + url.pathname, { method: req.method, headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }), ENV, fetchImpl);
    const out = { 'Content-Type': r.headers.get('content-type') || 'application/json' };
    const sc = r.headers.getSetCookie();
    if (sc.length) out['Set-Cookie'] = sc;
    res.writeHead(r.status, out);
    res.end(await r.text());
    return;
  }
  let file = path.join(DIST, decodeURIComponent(url.pathname));
  if (!file.startsWith(DIST)) { res.writeHead(400); res.end(); return; }
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const body = await readFile(file);
    const h = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' };
    if (/^\/(ctv|admin)(\/|$)/.test(url.pathname)) h['Content-Security-Policy'] = CSP;
    res.writeHead(200, h);
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(await readFile(path.join(DIST, '404.html')).catch(() => 'Not found'));
  }
}).listen(PORT, () => {
  console.log(`Ô Tính (DEV, Apps Script giả): ${SITE}`);
  console.log(`  Admin: ${SITE}/admin/dang-nhap/   ·   CTV: ${SITE}/ctv/dang-nhap/   ·   Link giới thiệu: ${SITE}/?ref=${refCode}`);
  console.log('  Tài khoản thử: xem DEV_ACCOUNTS trong scripts/dev-affiliate.mjs');
});
