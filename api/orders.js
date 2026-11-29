// POST /api/orders · tạo đơn + link payOS (thay POST tới Apps Script /exec).
// Nhận cùng dữ liệu như form hiện tại: { code, name, email, phone, promo }.
// Trả { checkoutUrl } hoặc { error } giống Apps Script, nên static/assets/app.js dùng lại được.
import { getPrisma } from '../lib/db.mjs';
import { clientIp, json, readJson } from '../lib/http.mjs';
import { createOrder } from '../lib/orders.mjs';
import { UserError } from '../lib/util.mjs';

export async function POST(request) {
  let input;
  try {
    input = await readJson(request);
  } catch {
    return json({ error: 'Dữ liệu không hợp lệ.' }, 400);
  }
  try {
    const out = await createOrder(input || {}, { prisma: getPrisma(), ip: clientIp(request) });
    return json(out);
  } catch (err) {
    if (err instanceof UserError) return json({ error: err.userMessage }, err.status);
    console.error('[api/orders]', err?.code || '', err?.message);
    return json({ error: 'Hệ thống đang bận, vui lòng thử lại.' }, 500);
  }
}

export function GET() {
  return json({ error: 'Dùng phương thức POST.' }, 405, { Allow: 'POST' });
}
