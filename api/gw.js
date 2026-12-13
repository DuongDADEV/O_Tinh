// POST /api/gw · Cổng trung gian cùng domain giữa trình duyệt và Google Apps Script.
// KHÔNG chứa nghiệp vụ bán hàng hay affiliate. Chỉ:
//   - kiểm tra Origin, kích thước, danh sách action được phép (không phải proxy tuỳ ý)
//   - tính ip_hash (HMAC, IP lấy từ header Vercel, không nhận IP do trình duyệt gửi)
//   - băm mật khẩu bằng scrypt (Apps Script không bao giờ thấy mật khẩu)
//   - giữ phiên trong cookie HttpOnly; Secure; SameSite=Strict (JavaScript không đọc được)
//   - ký HMAC (action, body, ip_hash, ts, nonce...) rồi chuyển tới Apps Script
// Biến môi trường (Vercel → Settings → Environment Variables, tách Preview/Production):
//   GAS_URL, GATEWAY_SECRET, IP_HASH_SALT, SITE_URL, ALLOWED_ORIGINS (tuỳ chọn, phân cách bằng dấu phẩy)
import { createHmac, randomBytes, randomUUID, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
export const KDF = { N: 32768, r: 8, p: 1 };
const MAX_BODY = 32 * 1024;
const SESSION_DAYS = 7;

// Action trình duyệt được gọi. auth.salt chỉ Gateway dùng nội bộ, không nằm trong danh sách này.
const ACTIONS = new Set([
  'order.create', 'aff.click', 'aff.register', 'lead.custom',
  'auth.login', 'auth.logout', 'auth.requestReset', 'auth.reset', 'auth.me', 'auth.changePassword',
  'ctv.dashboard', 'ctv.orders', 'ctv.commissions', 'ctv.payouts', 'ctv.clicks', 'ctv.updateBank',
  'admin.dashboard', 'admin.affiliates.list', 'admin.affiliates.get', 'admin.affiliates.approve', 'admin.affiliates.reject',
  'admin.affiliates.lock', 'admin.affiliates.unlock', 'admin.affiliates.setRates', 'admin.products.list', 'admin.products.update',
  'admin.products.syncPrices', 'admin.combos.update', 'admin.orders.list', 'admin.orders.get', 'admin.orders.resendMail',
  'admin.orders.refund', 'admin.commissions.list', 'admin.commissions.reverse', 'admin.payouts.preview', 'admin.payouts.list',
  'admin.payouts.create', 'admin.payouts.approve', 'admin.payouts.markPaid', 'admin.payouts.cancel', 'admin.reports.summary',
  'admin.risk.list', 'admin.risk.review', 'admin.settings.get', 'admin.settings.update', 'admin.audit.list',
]);
const SENSITIVE = new Set(['auth.login', 'aff.register', 'auth.requestReset', 'auth.reset', 'auth.changePassword']);

// Giới hạn tần suất theo instance (lớp ngoài). Giới hạn chính theo email/ip_hash nằm ở Apps Script (CacheService).
const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key) || { n: 0, reset: now + windowMs };
  if (now > b.reset) { b.n = 0; b.reset = now + windowMs; }
  b.n++;
  buckets.set(key, b);
  if (buckets.size > 5000) buckets.clear();
  return b.n > max;
}

const json = (body, status = 200, cookies = []) => {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  cookies.forEach((c) => headers.append('Set-Cookie', c));
  return new Response(JSON.stringify(body), { status, headers });
};
const fail = (error, status, code, cookies) => json({ ok: false, error, code }, status, cookies);

function cfg(env = process.env) {
  const missing = ['GAS_URL', 'GATEWAY_SECRET', 'IP_HASH_SALT'].filter((k) => !env[k]);
  if (missing.length) throw new Error('Gateway thiếu biến môi trường: ' + missing.join(', '));
  return env;
}

function allowedOrigins(env) {
  const list = new Set();
  const add = (u) => { try { if (u) list.add(new URL(u.startsWith('http') ? u : 'https://' + u).origin); } catch {} };
  add(env.SITE_URL);
  (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).forEach(add);
  add(env.VERCEL_URL);
  add(env.VERCEL_BRANCH_URL);
  return list;
}

function cookieNames(secure) {
  return secure ? { sess: '__Host-ot_sess', ref: '__Host-ot_ref' } : { sess: 'ot_sess', ref: 'ot_ref' };
}
function readCookies(request) {
  const out = {};
  (request.headers.get('cookie') || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function cookie(name, value, maxAge, { secure, httpOnly = true, sameSite = 'Strict' }) {
  return [`${name}=${encodeURIComponent(value)}`, 'Path=/', `Max-Age=${maxAge}`, `SameSite=${sameSite}`, secure ? 'Secure' : '', httpOnly ? 'HttpOnly' : '']
    .filter(Boolean).join('; ');
}

/** IP chỉ lấy từ header do Vercel đặt. */
export function clientIp(request) {
  return (request.headers.get('x-real-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0] || '').trim();
}

export async function kdf(password, saltB64, params = KDF) {
  const N = Number(params.N), r = Number(params.r), p = Number(params.p);
  const key = await scrypt(String(password).normalize('NFKC'), Buffer.from(saltB64, 'base64'), 32, { N, r, p, maxmem: 256 * N * r });
  return key.toString('base64');
}

function checkPassword(pw, confirm) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Mật khẩu cần ít nhất 10 ký tự.';
  if (pw.length > 128) return 'Mật khẩu tối đa 128 ký tự.';
  if (!pw.trim()) return 'Mật khẩu không hợp lệ.';
  if (confirm !== undefined && confirm !== pw) return 'Hai mật khẩu không khớp.';
  return null;
}

/** Gửi một action tới Apps Script, ký HMAC. */
export async function callGas(env, action, data, { token = '', ip_hash = '', ua_hash = '', click_id = '' } = {}, fetchImpl = fetch) {
  const body = JSON.stringify(data || {});
  const ts = Date.now();
  const nonce = randomUUID().replace(/-/g, '');
  const base = [1, action, ts, nonce, ip_hash, ua_hash, click_id, token, body].join('\n');
  const sig = createHmac('sha256', env.GATEWAY_SECRET).update(base, 'utf8').digest('hex');
  const res = await fetchImpl(env.GAS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ gw: 1, v: 1, action, ts, nonce, ip_hash, ua_hash, click_id, token, body, sig }),
    redirect: 'follow', // Apps Script trả 302 → googleusercontent (GET), fetch tự theo
    signal: AbortSignal.timeout(25000),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: 'Máy chủ đang bận, vui lòng thử lại.', code: 'UPSTREAM', status: 502 };
  }
}

/** Xử lý chính, tách ra để kiểm thử (fetchImpl giả lập Apps Script). */
export async function handle(request, env = process.env, fetchImpl = fetch) {
  try { cfg(env); } catch (e) { console.error('[gw]', e.message); return fail('Cổng kết nối chưa được cấu hình.', 503, 'NOT_READY'); }
  const secure = new URL(request.url).protocol === 'https:';
  const names = cookieNames(secure);

  // 1) Chặn gọi chéo site
  const origin = request.headers.get('origin');
  if (origin ? !allowedOrigins(env).has(origin) : request.headers.get('sec-fetch-site') !== 'same-origin') {
    return fail('Yêu cầu không hợp lệ.', 403, 'BAD_ORIGIN');
  }
  // 2) Kích thước và định dạng
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_BODY) return fail('Dữ liệu quá lớn.', 413, 'TOO_LARGE');
  let msg;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return fail('Dữ liệu quá lớn.', 413, 'TOO_LARGE');
    msg = JSON.parse(text);
  } catch {
    return fail('Dữ liệu không hợp lệ.', 400, 'BAD_JSON');
  }
  const action = String(msg && msg.action || '');
  let data = msg && typeof msg.data === 'object' && msg.data ? msg.data : {};
  if (!ACTIONS.has(action)) return fail('Không có chức năng này.', 404, 'NOT_FOUND');

  // 3) Dấu vết ẩn danh (không lưu IP gốc)
  const ip = clientIp(request);
  const ip_hash = ip ? createHmac('sha256', env.IP_HASH_SALT).update('ip|' + ip).digest('hex') : '';
  const ua_hash = createHmac('sha256', env.IP_HASH_SALT).update('ua|' + (request.headers.get('user-agent') || '')).digest('hex').slice(0, 32);
  if (limited('all:' + ip_hash, 120, 60000) || (SENSITIVE.has(action) && limited('auth:' + ip_hash, 20, 60000))) {
    return fail('Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.', 429, 'RATE_LIMIT');
  }

  const cookies = readCookies(request);
  const token = /^[a-f0-9]{40,80}$/.test(cookies[names.sess] || '') ? cookies[names.sess] : '';
  const click_id = action === 'order.create' && /^[a-f0-9]{20,40}$/.test(cookies[names.ref] || '') ? cookies[names.ref] : '';
  const meta = { token, ip_hash, ua_hash, click_id };
  const gas = (a, d, m = meta) => callGas(env, a, d, m, fetchImpl);

  // 4) Băm mật khẩu tại Gateway
  try {
    if (action === 'aff.register') {
      const err = checkPassword(data.password, data.password_confirm);
      if (err) return fail(err, 400, 'BAD_PASSWORD');
      const salt = randomBytes(16).toString('base64');
      const { password, password_confirm, ...rest } = data;
      data = { ...rest, password_salt: salt, password_key: await kdf(password, salt), kdf: KDF };
    } else if (action === 'auth.login') {
      const s = await gas('auth.salt', { email: data.email }, { ...meta, token: '' });
      if (!s.ok) return fail(s.error, s.status || 400, s.code);
      const pw = String(data.password || '');
      data = s.data.alg === 'hmac'
        ? { email: data.email, password_proof: createHmac('sha256', s.data.salt).update(pw, 'utf8').digest('hex') }
        : { email: data.email, password_key: await kdf(pw, s.data.salt, s.data) };
    } else if (action === 'auth.changePassword') {
      const err = checkPassword(data.new_password, data.new_password_confirm);
      if (err) return fail(err, 400, 'BAD_PASSWORD');
      const me = await gas('auth.me', {});
      if (!me.ok) return fail(me.error, me.status || 401, me.code, me.code === 'UNAUTHORIZED' ? clearSession(names, secure) : []);
      const s = await gas('auth.salt', { email: me.data.email });
      const cur = String(data.current_password || '');
      const curProof = s.data.alg === 'hmac'
        ? { password_proof: createHmac('sha256', s.data.salt).update(cur, 'utf8').digest('hex') }
        : { password_key: await kdf(cur, s.data.salt, s.data) };
      const salt = randomBytes(16).toString('base64');
      data = { ...curProof, new_password_salt: salt, new_password_key: await kdf(data.new_password, salt), kdf: KDF };
    } else if (action === 'auth.reset') {
      const err = checkPassword(data.new_password, data.new_password_confirm);
      if (err) return fail(err, 400, 'BAD_PASSWORD');
      const salt = randomBytes(16).toString('base64');
      data = { token: data.token, new_password_salt: salt, new_password_key: await kdf(data.new_password, salt), kdf: KDF };
    }
  } catch (e) {
    console.error('[gw kdf]', e.message);
    return fail('Hệ thống đang bận, vui lòng thử lại.', 502, 'UPSTREAM');
  }

  // 5) Chuyển tới Apps Script
  let out;
  try {
    out = await gas(action, data);
  } catch (e) {
    console.error('[gw upstream]', action, e.name, e.message);
    return fail('Máy chủ đang bận, vui lòng thử lại.', 502, 'UPSTREAM');
  }

  // 6) Cookie và làm sạch phản hồi
  const set = [];
  if (action === 'auth.logout') set.push(...clearSession(names, secure));
  if (!out.ok) {
    if (out.code === 'UNAUTHORIZED') set.push(...clearSession(names, secure));
    return fail(out.error || 'Có lỗi xảy ra.', out.status || 400, out.code, set);
  }
  let result = out.data;
  if ((action === 'auth.login' || action === 'auth.changePassword') && result && result.session_token) {
    set.push(cookie(names.sess, result.session_token, SESSION_DAYS * 86400, { secure }));
    set.push(cookie('ot_role', result.role, SESSION_DAYS * 86400, { secure, httpOnly: false, sameSite: 'Lax' })); // chỉ để đổi nút menu
    const { session_token, ...rest } = result;
    result = rest;
  }
  if (action === 'aff.click' && result && result.tracked && result.click_id) {
    set.push(cookie(names.ref, result.click_id, Math.min(365, Number(result.cookie_days) || 30) * 86400, { secure }));
    result = { tracked: true };
  }
  return json({ ok: true, data: result }, 200, set);
}

function clearSession(names, secure) {
  return [cookie(names.sess, '', 0, { secure }), cookie('ot_role', '', 0, { secure, httpOnly: false, sameSite: 'Lax' })];
}

export async function POST(request) {
  return handle(request);
}

export function GET() {
  return json({ ok: false, error: 'Dùng phương thức POST.', code: 'METHOD' }, 405);
}
