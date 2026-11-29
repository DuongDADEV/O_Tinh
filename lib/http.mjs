// Tiện ích HTTP cho Vercel Functions dạng Web chuẩn (Request → Response).
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

/** Đọc JSON từ body. Website gửi Content-Type text/plain (tránh CORS preflight), payOS gửi application/json. */
export async function readJson(request, maxBytes = 64 * 1024) {
  const text = await request.text();
  if (text.length > maxBytes) throw new Error('too_large');
  return JSON.parse(text);
}

/** IP người gọi theo header của Vercel (chỉ dùng để băm, không lưu IP gốc). */
export function clientIp(request) {
  const fwd = request.headers.get('x-forwarded-for');
  return (fwd ? fwd.split(',')[0] : request.headers.get('x-real-ip') || '').trim() || null;
}
