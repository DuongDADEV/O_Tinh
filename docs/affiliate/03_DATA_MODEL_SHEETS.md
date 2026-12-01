# 03 · Mô hình dữ liệu: 16 tab Google Sheets

Định nghĩa cột chính xác nằm ở `apps-script/src/00_config.js` (`SCHEMA`). `setupSchema()` tạo tab còn thiếu, thêm cột còn thiếu (không xoá cột), định dạng cột thời gian/mã là văn bản (`@`) và bật bảo vệ (chỉ chủ sheet sửa tay được).

| Tab | Vai trò | Khoá / ràng buộc |
|---|---|---|
| `users` | Tài khoản đăng nhập (affiliate/admin) | email duy nhất; `password_hash` dạng `scrypt1$N$r$p$salt$HMAC(PEPPER,key)` |
| `affiliate_profiles` | Hồ sơ CTV, mã CTV, ngân hàng, tỷ lệ riêng | `affiliate_code` duy nhất, 1–1 `users` |
| `products` | Mẫu lẻ: giá thu tiền, link giao file (riêng tư) | `product_code` duy nhất |
| `combos`, `combo_items` | Combo và thành phần (thứ tự giao) | |
| `orders` | Đơn v2 | `order_code` duy nhất (lưu văn bản); `commission_rate_snapshot` ghi một lần |
| `affiliate_clicks` | Lượt bấm link | `click_id` duy nhất; lưu `ip_hash`, `ua_hash` |
| `commissions` | Hoa hồng | 1 đơn ↔ tối đa 1 hoa hồng |
| `commission_adjustments` | Điều chỉnh âm (clawback) | duy nhất theo `refund_id` |
| `payouts` | Kỳ chi | lưu ảnh chụp thông tin ngân hàng lúc tạo |
| `risk_alerts` | Cảnh báo | `dedupe_key` duy nhất |
| `settings` | Tham số (mục 01) | có luật min/max |
| `audit_logs` | Nhật ký mọi thao tác admin | chỉ thêm, không sửa/xoá qua API |
| `user_sessions` | Phiên đăng nhập | chỉ lưu `sha256(token)` |
| `payment_events` | Mọi webhook/đối soát | `event_key` duy nhất (idempotent) |
| `refunds` | Hoàn tiền | |

**Tab cũ** `Đơn hàng`, `Kho sản phẩm` giữ nguyên. `migrateCatalog()` chép giá + link giao file sang `products/combos`; `migrateLegacyOrders()` chép đơn cũ sang `orders` (đánh `source=legacy_sheet`). Chỉ khoá tab cũ ở chế độ chỉ đọc **sau khi nghiệm thu** (QĐ5).

## Giới hạn đã biết (Sheets làm CSDL)

- Ghi được bao quanh bởi `LockService` (khoá script, ngắn, không gọi mạng bên trong). Kiểm thử Node chạy tuần tự nên **không mô phỏng được tranh chấp đồng thời**; cần thử tải nhẹ trên Staging (mục 06).
- Đọc dùng `TextFinder` + kiểm tra lại khoá; danh mục và settings được cache 10 phút (xoá cache khi sửa).
- Khối lượng hợp lý: vài chục nghìn dòng mỗi tab. `archiveClicks` (ngày 1 hằng tháng) chuyển click > 12 tháng sang file lưu trữ (`ARCHIVE_SPREADSHEET_ID`). Khi vượt mức này, chuyển sang MySQL (nhánh `phase1/mysql-prisma`, chưa gộp).
