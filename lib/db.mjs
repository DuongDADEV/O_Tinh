// Kết nối MySQL dùng chung cho script và (sau này) Vercel Functions.
// Prisma 7 kết nối qua driver adapter mariadb (tương thích MySQL 8).
// Chuỗi kết nối chỉ lấy từ biến môi trường DATABASE_URL; không bao giờ in mật khẩu ra log.
import { PrismaClient } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';

export function loadLocalEnv() {
  try {
    process.loadEnvFile('.env');
  } catch {}
}

/** Tách DATABASE_URL thành cấu hình pool; mật khẩu được giải mã %xx nếu có. */
export function parseDatabaseUrl(raw = process.env.DATABASE_URL) {
  if (!raw) throw new Error('DATABASE_URL chưa được đặt (xem .env.example).');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('DATABASE_URL không đúng định dạng mysql://user:password@host:port/database');
  }
  if (!['mysql:', 'mariadb:'].includes(u.protocol)) throw new Error('DATABASE_URL phải bắt đầu bằng mysql://');
  const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!database) throw new Error('DATABASE_URL thiếu tên database.');
  return {
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database,
    connectionLimit: Number(u.searchParams.get('connection_limit') || 5),
    ...(u.searchParams.get('ssl') === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
  };
}

/** Mô tả an toàn để in ra màn hình (không có mật khẩu). */
export function describeDatabaseUrl(raw = process.env.DATABASE_URL) {
  const c = parseDatabaseUrl(raw);
  return `${c.user}@${c.host}:${c.port}/${c.database}`;
}

export function isLocalDatabase(raw = process.env.DATABASE_URL) {
  const { host } = parseDatabaseUrl(raw);
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
}

let client;
/** Một PrismaClient cho mỗi tiến trình (tránh mở quá nhiều kết nối). */
export function getPrisma() {
  if (!client) {
    const adapter = new PrismaMariaDb(parseDatabaseUrl());
    client = new PrismaClient({ adapter });
  }
  return client;
}
