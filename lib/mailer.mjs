// Gửi email giao file. Chọn cách gửi bằng MAIL_DRIVER:
//   log          (mặc định) không gửi thật; chỉ ghi "đã gửi tới …, n link" (không in link)
//   apps_script  gọi Web App Apps Script (Gmail của chủ shop) qua endpoint có chữ ký bí mật.
//                Endpoint phía Apps Script CHƯA được triển khai: xem docs/backend/02_PHASE2_BACKEND.md.
import { createHmac } from 'node:crypto';

export function createMailer(env = process.env) {
  const driver = env.MAIL_DRIVER || 'log';

  if (driver === 'log') {
    return {
      driver,
      async send({ to, subject, links }) {
        console.log(`[mail:log] tới ${to} · "${subject}" · ${links?.length ?? 0} link (không gửi thật)`);
        return { ok: true, id: 'log' };
      },
    };
  }

  if (driver === 'apps_script') {
    const url = env.APPS_SCRIPT_MAIL_URL;
    const secret = env.MAIL_SHARED_SECRET;
    if (!url || !secret) throw new Error('MAIL_DRIVER=apps_script cần APPS_SCRIPT_MAIL_URL và MAIL_SHARED_SECRET');
    return {
      driver,
      async send({ to, subject, text, html, orderCode }) {
        const ts = Date.now();
        const body = JSON.stringify({ action: 'sendMail', to, subject, text, html, orderCode: String(orderCode), ts });
        const sig = createHmac('sha256', secret).update(body).digest('hex');
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ payload: body, sig }),
          redirect: 'follow',
          signal: AbortSignal.timeout(20000),
        });
        const out = await res.json().catch(() => ({}));
        if (!out.ok) throw new Error('Apps Script không gửi được mail: ' + (out.error || res.status));
        return { ok: true, id: out.id || 'apps_script' };
      },
    };
  }

  throw new Error('MAIL_DRIVER không hợp lệ: ' + driver);
}
