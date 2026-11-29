# 03 · Cài đặt MySQL local (Windows + MySQL Workbench)

Môi trường đã kiểm tra ngày 29/11/2026: dịch vụ Windows `MySQL80` đang chạy, cổng 3306 mở, MySQL Server **8.0.46**, MySQL Workbench 8.0, Node.js 24.19.

Nguyên tắc:
- Ứng dụng **không dùng tài khoản root**.
- Mật khẩu **không nằm trong code hay GitHub**, chỉ nằm trong file `.env` trên máy bạn (đã có trong `.gitignore`).
- Mọi lệnh SQL dưới đây do **bạn** chạy trong Workbench. Claude không chạy và không biết mật khẩu.

## Bước 1 · Kiểm tra server đang chạy

1. Mở MySQL Workbench, bấm vào ô **Local instance MySQL80**, đăng nhập bằng root.
2. Ở menu trái, mục **Administration → Server Status**: dòng "Running" phải màu xanh.
3. Mở tab truy vấn mới (biểu tượng **SQL+**), dán rồi bấm tia sét để chạy:

```sql
SELECT VERSION(), @@character_set_server, @@collation_server, @@time_zone, @@system_time_zone;
```

Kết quả mong đợi: phiên bản bắt đầu bằng `8.0`.

## Bước 2 · Tạo 2 database

`otin_sheet` là database chính. `otin_sheet_shadow` là database nháp mà Prisma dùng để kiểm tra migration. Prisma tự xoá và tạo lại bảng trong DB nháp, không bao giờ đụng vào DB chính.

```sql
CREATE DATABASE IF NOT EXISTS otin_sheet
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE DATABASE IF NOT EXISTS otin_sheet_shadow
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

## Bước 3 · Tạo user riêng cho ứng dụng

Thay `DAT_MAT_KHAU_MANH_O_DAY` bằng một mật khẩu mạnh bạn tự đặt: ít nhất 16 ký tự, có chữ hoa, chữ thường, số. **Không dùng ký tự `@ : / ? # %`**, vì các ký tự này phải mã hoá khi đưa vào chuỗi kết nối, dễ gây lỗi.

```sql
CREATE USER 'otin_app'@'127.0.0.1' IDENTIFIED BY 'DAT_MAT_KHAU_MANH_O_DAY';
```

## Bước 4 · Cấp quyền vừa đủ

User `otin_app` chỉ có quyền trên đúng 2 database của OTiN Sheet, không có quyền trên database khác hay quyền quản trị server.

```sql
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES
  ON otin_sheet.* TO 'otin_app'@'127.0.0.1';

GRANT ALL PRIVILEGES ON otin_sheet_shadow.* TO 'otin_app'@'127.0.0.1';

FLUSH PRIVILEGES;

SHOW GRANTS FOR 'otin_app'@'127.0.0.1';
```

Ghi chú:
- Quyền `CREATE, ALTER, DROP` trên DB chính chỉ cần cho migration ở máy local.
- Ở production, ứng dụng web sẽ dùng một user khác **chỉ có** `SELECT, INSERT, UPDATE, DELETE`. Migration chạy bằng user riêng. Phần này nằm trong tài liệu production.

## Bước 5 · Tạo file `.env` trên máy

Trong thư mục `E:\NexFlow\OT_TemplateSheet`, chép file `.env.example` thành `.env`, rồi điền mật khẩu vừa đặt vào 2 dòng:

```
DATABASE_URL="mysql://otin_app:MAT_KHAU@localhost:3306/otin_sheet"
SHADOW_DATABASE_URL="mysql://otin_app:MAT_KHAU@localhost:3306/otin_sheet_shadow"
```

File `.env` không được commit (đã chặn trong `.gitignore`). Đừng gửi nội dung file này cho ai, kể cả Claude.

## Bước 6 · Kiểm tra kết nối từ Node.js

```bash
npm run db:check
```

Kết quả mong đợi: in ra phiên bản MySQL, user `otin_app@localhost` và database `otin_sheet`. Script chỉ chạy truy vấn đọc, không tạo hay sửa gì.

## Bước 7 · Tạo bảng (migration) và seed

Chỉ làm sau khi bước 6 thành công:

```bash
npm run db:migrate
```

Lệnh này tạo 18 bảng trong database **rỗng** `otin_sheet`.

**Lưu ý quan trọng:** `prisma migrate dev` có thể đề nghị **xoá sạch database** nếu phát hiện database lệch so với lịch sử migration. Nếu thấy câu hỏi dạng *"We need to reset the database… All data will be lost"*, hãy **trả lời `N`** và báo lại.

Sau đó seed sản phẩm:

```bash
npm run db:seed
```

Mặc định chỉ chạy thử và in bảng so sánh. Ghi thật:

```bash
npm run db:seed:apply
```

Seed cần biến `SEED_PRODUCTS_CSV` trỏ tới file CSV "Kho sản phẩm" nằm **ngoài repo**, ví dụ `E:/NexFlow/products_redacted.csv`.

## Kết quả lần chạy đầu (29/11/2026)

| Bước | Kết quả |
|---|---|
| `db:check` | MySQL 8.0.46, user `otin_app@127.0.0.1`, DB `otin_sheet` (utf8mb4_0900_ai_ci) |
| Migration `20261129000000_init` | Áp dụng bằng `prisma migrate deploy` (môi trường của Claude không trả lời được câu hỏi tương tác của `migrate dev`). File SQL sinh từ schema bằng `prisma migrate diff`. |
| Số bảng | 18 + `_prisma_migrations` |
| Khớp schema | DB thật và migration (dựng lại trên DB nháp) đều khớp 100% với `schema.prisma` |
| Khoá ngoại | 26, tất cả `ON DELETE RESTRICT`. Đã thử xoá OT01: MySQL chặn (P2003). |
| Collation bảng | `utf8mb4_unicode_ci` (mặc định Prisma đặt cho từng bảng). DB mặc định `utf8mb4_0900_ai_ci`. Tất cả bảng dùng cùng một collation nên không gây lỗi so sánh chuỗi. |
| Seed | 6 sản phẩm (4 mẫu lẻ, 2 combo), 4 dòng `bundle_items`, 8 cấu hình, 1 dòng `audit_logs`. Chạy lại lần 2: không đổi gì. |
| Đơn hàng, khách hàng | 0 (cả 7 đơn cũ là đơn thử, không nhập) |

## Xử lý sự cố

| Thông báo | Nguyên nhân thường gặp |
|---|---|
| `Access denied for user 'otin_app'` | Sai mật khẩu trong `.env`, hoặc chưa chạy bước 3–4 |
| `connect ECONNREFUSED 127.0.0.1:3306` | Dịch vụ MySQL80 đang tắt. Mở Services của Windows, khởi động `MySQL80`. |
| `Unknown database 'otin_sheet'` | Chưa chạy bước 2 |
| `DATABASE_URL chưa được đặt` | Chưa tạo `.env` hoặc sai tên biến |

## Ghi chú sau kiểm tra bàn giao (29/11/2026)

- Máy này tạo user ở host `127.0.0.1`. Tài liệu đã đổi theo. `DATABASE_URL` cũng dùng `127.0.0.1` để khớp.
- Lúc kiểm tra, `otin_app` đang có `ALL PRIVILEGES … WITH GRANT OPTION`, rộng hơn thiết kế. Sửa bằng tài khoản root:

```sql
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'otin_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES
  ON otin_sheet.* TO 'otin_app'@'127.0.0.1';
GRANT ALL PRIVILEGES ON otin_sheet_shadow.* TO 'otin_app'@'127.0.0.1';
SHOW GRANTS FOR 'otin_app'@'127.0.0.1';
```

- `.gitattributes` ép `prisma/migrations/**` dùng xuống dòng LF, để checksum migration không đổi khi clone repo trên Windows.
