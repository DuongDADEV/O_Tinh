// POST /api/payos/webhook · nhận webhook payOS.
// Chưa đăng ký với payOS: webhook thật vẫn trỏ về Apps Script cho tới giai đoạn chuyển hệ thống.
import { getPrisma } from '../../lib/db.mjs';
import { json, readJson } from '../../lib/http.mjs';
import { createMailer } from '../../lib/mailer.mjs';
import { handlePayosWebhook } from '../../lib/webhook.mjs';

export async function POST(request) {
  let body;
  try {
    body = await readJson(request);
  } catch {
    return json({ success: false, error: 'Dữ liệu không hợp lệ' }, 400);
  }
  try {
    const out = await handlePayosWebhook(body, { prisma: getPrisma(), mailer: createMailer() });
    return json(out.json, out.status);
  } catch (err) {
    // Trả 5xx để payOS gửi lại sau; tiền chưa bị ghi nhận dở dang vì mọi thứ nằm trong transaction
    console.error('[api/payos/webhook]', err?.code || '', err?.message);
    return json({ success: false, error: 'Lỗi tạm thời' }, 500);
  }
}

export function GET() {
  return json({ ok: true, endpoint: 'payos-webhook' });
}
