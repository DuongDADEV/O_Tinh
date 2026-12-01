// Cloudflare Worker · chạy cùng Gateway (api/gw.js) và website tĩnh (dist/) trên Cloudflare thay cho Vercel.
// - Tệp tĩnh do Cloudflare phục vụ trực tiếp (không tính lượt Worker). Worker chỉ chạy cho các đường dẫn
//   trong `run_worker_first` của wrangler.toml: /api/*, /ctv/*, /admin/*, /catalog.json.
// - Header bảo mật lấy nguyên từ vercel.json để hai nơi luôn giống nhau.
// - IP khách lấy từ CF-Connecting-IP (Cloudflare đặt, trình duyệt không giả được) rồi ghi đè x-real-ip,
//   xoá x-forwarded-for, để api/gw.js tính ip_hash y như trên Vercel.
// Biến môi trường (Cloudflare → Worker → Settings → Variables and Secrets, hoặc `wrangler secret put`):
//   GAS_URL, GATEWAY_SECRET, IP_HASH_SALT (secret) · SITE_URL, ALLOWED_ORIGINS (biến thường, tuỳ chọn)
import { handle } from '../api/gw.js';
import vercel from '../vercel.json' with { type: 'json' };

const RULES = (vercel.headers || []).map((r) => ({ re: new RegExp('^' + r.source + '$'), headers: r.headers }));

/** Header cần thêm cho một đường dẫn, theo đúng thứ tự trong vercel.json. */
export function headersFor(pathname) {
  const out = [];
  RULES.forEach((r) => { if (r.re.test(pathname)) out.push(...r.headers); });
  return out;
}

function withHeaders(res, pathname) {
  const list = headersFor(pathname);
  if (!list.length) return res;
  const out = new Response(res.body, res);
  list.forEach(({ key, value }) => out.headers.set(key, value));
  return out;
}

/** Ghi đè IP bằng giá trị Cloudflare đặt; bỏ mọi header IP do trình duyệt tự gửi. */
export function trustCloudflareIp(request) {
  const h = new Headers(request.headers);
  h.delete('x-forwarded-for');
  h.delete('x-real-ip');
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) h.set('x-real-ip', ip);
  return new Request(request, { headers: h });
}

export function makeWorker(fetchImpl = (...a) => fetch(...a)) {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if (pathname === '/api/gw') {
        const res = request.method === 'POST'
          ? await handle(trustCloudflareIp(request), env, fetchImpl)
          : new Response(JSON.stringify({ ok: false, error: 'Dùng phương thức POST.', code: 'METHOD' }), {
            status: 405, headers: { 'Content-Type': 'application/json; charset=utf-8' },
          });
        return withHeaders(res, pathname);
      }
      if (pathname.startsWith('/api/')) {
        return withHeaders(new Response('Not found', { status: 404 }), pathname);
      }
      return withHeaders(await env.ASSETS.fetch(request), pathname);
    },
  };
}

export default makeWorker();
