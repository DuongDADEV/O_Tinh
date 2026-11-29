// Kiểm tra kết nối MySQL (chỉ đọc). Chạy: npm run db:check
import { loadLocalEnv, getPrisma, describeDatabaseUrl } from '../../lib/db.mjs';

loadLocalEnv();

try {
  console.log('Kết nối tới:', describeDatabaseUrl());
  const prisma = getPrisma();
  const [info] = await prisma.$queryRaw`
    SELECT VERSION() AS version, CURRENT_USER() AS currentUser, DATABASE() AS db,
           @@character_set_database AS charset, @@collation_database AS collation`;
  console.log('MySQL      :', info.version);
  console.log('User       :', info.currentUser);
  console.log('Database   :', info.db, `(${info.charset} / ${info.collation})`);
  if (String(info.currentUser).startsWith('root@')) {
    console.warn('CẢNH BÁO: đang dùng tài khoản root. Hãy dùng user otin_app (docs/database/03_MYSQL_LOCAL_SETUP.md).');
  }
  const tables = await prisma.$queryRaw`
    SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE()`;
  console.log('Số bảng    :', Number(tables[0].n));
  console.log('Kết nối OK.');
  await prisma.$disconnect();
} catch (err) {
  console.error('Kết nối thất bại:', err.message);
  process.exitCode = 1;
}
