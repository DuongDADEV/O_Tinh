// Cấu hình Prisma 7 (JavaScript). Chuỗi kết nối chỉ đọc từ biến môi trường, không ghi trong repo.
// Máy local: đặt trong file .env (đã chặn commit). Vercel: đặt trong Environment Variables.
import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile('.env'); // Node 20.12+; bỏ qua nếu không có file (ví dụ trên Vercel)
} catch {}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.mjs',
  },
  datasource: {
    url: process.env.DATABASE_URL,
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
