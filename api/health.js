// GET /api/health · kiểm tra Function chạy được và kết nối database (không lộ cấu hình).
import { getPrisma } from '../lib/db.mjs';
import { json } from '../lib/http.mjs';

export async function GET() {
  let db = 'not_configured';
  if (process.env.DATABASE_URL) {
    try {
      await getPrisma().$queryRaw`SELECT 1`;
      db = 'ok';
    } catch {
      db = 'error';
    }
  }
  return json({
    ok: true,
    service: 'Ô Tính API',
    db,
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || 'local').slice(0, 7),
    env: process.env.VERCEL_ENV || 'local',
  });
}
