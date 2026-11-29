// payOS v2: ký yêu cầu tạo link, xác thực chữ ký webhook, gọi API tạo link.
// Cùng thuật toán với Apps Script đang chạy (apps-script/Code.gs: hmac, verifySignature).
import { createHmac, timingSafeEqual } from 'node:crypto';

export const PAYOS_HOST = 'https://api-merchant.payos.vn';

export function hmacHex(text, key) {
  return createHmac('sha256', key).update(text, 'utf8').digest('hex');
}

/** Chữ ký khi tạo link: 5 trường theo thứ tự A–Z cố định. */
export function signPaymentRequest({ amount, cancelUrl, description, orderCode, returnUrl }, key) {
  return hmacHex(
    `amount=${amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`,
    key
  );
}

/** Chữ ký phần data của webhook: khoá xếp A–Z, null/undefined → rỗng, object → JSON. */
export function signWebhookData(data, key) {
  const text = Object.keys(data)
    .sort()
    .map((k) => {
      let v = data[k];
      if (v === null || v === undefined || v === 'null' || v === 'undefined') v = '';
      else if (typeof v === 'object') v = JSON.stringify(v);
      return `${k}=${v}`;
    })
    .join('&');
  return hmacHex(text, key);
}

/** So sánh thời gian hằng số, tránh dò chữ ký theo thời gian phản hồi. */
export function verifyWebhookSignature(data, signature, key) {
  if (!data || typeof data !== 'object' || typeof signature !== 'string') return false;
  const expected = Buffer.from(signWebhookData(data, key), 'utf8');
  const given = Buffer.from(signature.toLowerCase(), 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function payosConfig(env = process.env) {
  const missing = ['PAYOS_CLIENT_ID', 'PAYOS_API_KEY', 'PAYOS_CHECKSUM_KEY'].filter((k) => !env[k]);
  if (missing.length) {
    const e = new Error('Thiếu cấu hình payOS: ' + missing.join(', '));
    e.code = 'CONFIG';
    throw e;
  }
  return { clientId: env.PAYOS_CLIENT_ID, apiKey: env.PAYOS_API_KEY, checksumKey: env.PAYOS_CHECKSUM_KEY };
}

/**
 * Gọi payOS tạo link thanh toán. Trả { ok, data, code, desc, httpStatus }.
 * fetchImpl cho phép kiểm thử không cần gọi payOS thật.
 */
export async function createPaymentLink(payload, cfg, fetchImpl = fetch) {
  let res, body = {};
  try {
    res = await fetchImpl(`${PAYOS_HOST}/v2/payment-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': cfg.clientId, 'x-api-key': cfg.apiKey },
      body: JSON.stringify({ ...payload, signature: signPaymentRequest(payload, cfg.checksumKey) }),
      signal: AbortSignal.timeout(15000),
    });
    body = await res.json().catch(() => ({}));
  } catch (err) {
    return { ok: false, code: 'NETWORK', desc: err.name === 'TimeoutError' ? 'payOS không phản hồi' : err.message, httpStatus: 0 };
  }
  const ok = body.code === '00' && body.data && body.data.checkoutUrl;
  return { ok: Boolean(ok), data: body.data, code: body.code, desc: body.desc, httpStatus: res.status };
}

/** Che số tài khoản người chuyển: chỉ giữ 4 số cuối. */
export function maskAccount(acc) {
  const s = String(acc || '').replace(/\s+/g, '');
  return s ? '****' + s.slice(-4) : null;
}
