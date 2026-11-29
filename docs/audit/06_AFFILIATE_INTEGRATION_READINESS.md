# 06 · Mức sẵn sàng tích hợp Affiliate

## 1. Kết luận ngắn

Hệ thống hiện tại **chưa sẵn sàng** cho Affiliate. Có 4 lý do, đều đã kiểm tra:

1. Không có backend trên cùng domain với website, nên không đặt được cookie HttpOnly ghi nhận người giới thiệu. Apps Script chạy ở `script.google.com`.
2. Không có nơi lưu dữ liệu quan hệ: CTV, lượt click, hoa hồng, chi trả.
3. Webhook chống trùng theo "đã gửi mail", không theo giao dịch.
4. Không có đăng nhập cho CTV và Admin.

Có thể gắn tạm Affiliate vào Apps Script bằng cách thêm tab sheet, nhưng **không khuyến nghị**: dữ liệu tiền bạc của CTV cần ràng buộc và transaction mà Sheets không có. Nên tích hợp Affiliate **sau** khi luồng đơn hàng đã chạy trên MySQL.

## 2. Điểm gắn vào luồng tạo đơn

| Câu hỏi | Trả lời |
|---|---|
| Gắn vào đâu? | API tạo đơn mới (`POST /api/orders`), thay vai trò `handleCreateOrder`. Đọc cookie `ot_ref` ngay trước khi ghi đơn. |
| Website cần đổi gì? | `app.js`: đọc `?ref=` trên URL, gọi `POST /api/aff/click`. Form `/mua/*` gửi tới `/api/orders` cùng domain, để cookie tự đi kèm. Không đổi giao diện. |
| Lưu attribution lúc nào? | **Lúc tạo đơn**, trong cùng transaction ghi `orders`: `affiliate_id`, `affiliate_click_id`, `attribution_type` (`none` / `external_referral` / `self_purchase`), `commission_rate_snapshot`, `ip_hash`. |
| Tạo hoa hồng lúc nào? | **Lúc webhook xác nhận `paid`** (đúng chữ ký, đúng số tiền), trong cùng transaction đổi trạng thái đơn. Không tạo lúc tạo đơn. |
| Self-purchase | Vẫn tính hoa hồng (theo chính sách 29/11). Phân loại ở bước tạo đơn: email hoặc SĐT người mua trùng CTV. |

## 3. Trường cần bổ sung (so với sheet hiện tại)

`orders`: `affiliate_id`, `affiliate_click_id`, `attribution_type`, `self_purchase_match`, `commission_rate_snapshot`, `ip_hash`, `paid_at`, `is_test`.
`payments`: `payment_link_id`, `transaction_reference`, `counter_account` (che bớt), `raw` (lưu trong `payment_events`).

## 4. Webhook payOS cần thay đổi gì

| Hiện tại | Cần có |
|---|---|
| Chống trùng bằng cột "đã gửi mail" | Chống trùng bằng `payment_events.event_key` UNIQUE và trạng thái `paid` của đơn |
| Không lưu `reference`, `paymentLinkId` | Lưu vào `payments` |
| Lệch tiền chỉ ghi chú | Ghi `payment_events` + tạo cảnh báo cho Admin |
| Gửi mail trong khoá | Commit transaction trước, gửi mail sau. Lỗi mail không làm hỏng việc ghi nhận thanh toán. |
| Không có hoa hồng | Tạo `commissions` (pending) trong cùng transaction |
| Một URL `/exec` | URL mới `/api/payos/webhook`. Trong thời gian chuyển giao, chuyển tiếp đơn không tìm thấy về Apps Script. |

## 5. Bảo toàn giao dịch cũ

- Nhập 7 đơn cũ với `source = legacy_sheet`, `attribution_type = none`, `affiliate_id = NULL`. **Không có hoa hồng hồi tố.**
- Giữ spreadsheet gốc ở chế độ chỉ đọc ít nhất 30 ngày sau khi chuyển.
- Giữ Apps Script chạy song song để xử lý webhook của đơn tạo trước giờ chuyển.

## 6. Kiểm tra lại thiết kế database đã đề xuất

| # | Câu hỏi | Đánh giá | Quyết định đề xuất |
|---|---|---|---|
| 1 | Kiểu `SET` có hợp với Prisma không? | **Không.** Prisma không hỗ trợ kiểu `SET` của MySQL. Khi đọc ngược schema, cột `SET` thành `Unsupported`, không dùng được trong client. | Thay `self_purchase_match SET('email','phone')` bằng **hai cột BOOL** `match_email`, `match_phone`. Đơn giản hơn JSON, truy vấn và đánh index được. |
| 2 | `UNIQUE(order_id, type)` cho hoa hồng và clawback | Đủ cho mô hình **một lần hoàn toàn phần**. **Không đủ** khi hoàn tiền nhiều lần (hoàn một phần hai lần sẽ cần hai dòng clawback). | Giữ `UNIQUE(order_id)` trên bảng `commissions` (mỗi đơn đúng một hoa hồng). Tách điều chỉnh sang bảng **`commission_adjustments`** (`commission_id`, `refund_id` UNIQUE, `amount` âm, `payout_id`). Mỗi lần hoàn tiền tạo đúng một điều chỉnh, chặn trùng bằng `refund_id`. |
| 3 | `commission_rate_snapshot` có bất biến không? | Lưu trên `orders` lúc tạo đơn là đúng, nhưng database không ngăn được việc sửa về sau. | Ứng dụng không bao giờ cập nhật cột này (không có API sửa). Thêm trigger MySQL chặn UPDATE cột này khi `payment_status = 'paid'`, hoặc ít nhất ghi `audit_logs`. `commissions.commission_rate` chép lại từ snapshot để đối chiếu. |
| 4 | `ip_hash` và `risk_alerts` có tránh cảnh báo trùng không? | `UNIQUE(affiliate_id, rule_code, ip_hash, window_start)` **không đủ**: nếu `window_start` tính theo thời điểm đơn đầu tiên thì mỗi đơn mới sinh một cửa sổ khác nhau, tạo cảnh báo chồng chéo. | Dùng cửa sổ **cố định theo ngày** (`window_date` DATE, giờ VN). Khoá `UNIQUE(affiliate_id, rule_code, ip_hash, window_date)`. Có đơn mới trong cùng ngày thì **cập nhật** cảnh báo đang mở (tăng `order_count`), không tạo mới. Muối của `ip_hash` cố định trong biến môi trường. Đổi muối sẽ làm mất khả năng so khớp. |
| 5 | Cần `audit_logs` và bảng phiên đăng nhập không? | `audit_logs`: **cần**, để ghi lại thao tác tiền bạc và phân quyền. Phiên đăng nhập: nên có, để khoá CTV là đăng xuất ngay và để thu hồi phiên. | Thêm **`user_sessions`** (`id`, `user_id`, `token_hash` UNIQUE, `expires_at`, `revoked_at`, `ip_hash`, `created_at`). Cookie chứa token ngẫu nhiên. DB chỉ lưu mã băm của token. |
| 6 | Cần bảng hoàn tiền không? | **Cần.** payOS không hoàn tiền qua API, chủ shop chuyển trả tay. Cần lưu số tiền, lý do, mã giao dịch hoàn để đối soát và điều chỉnh hoa hồng. | Giữ bảng `refunds`. Thêm `refunds.amount` ≤ số tiền còn lại của đơn (kiểm tra trong transaction). |
| 7 | Tách bảng combo không? | Một bảng `products` (có `product_type`) + `bundle_items` là đủ. Không cần bảng combo riêng. | Giữ nguyên. Thêm ràng buộc ở tầng ứng dụng: `bundle_items` chỉ chứa sản phẩm `single`. |
| 8 | Tách trạng thái đơn và trạng thái thanh toán không? | **Cần**, vì "đã thanh toán nhưng chưa giao được" là trường hợp có thật (lỗi gửi mail). | Giữ `payment_status` và `order_status` (giao hàng) riêng. Bổ sung `pending → expired` cho đơn bỏ dở. |

## 7. Lỗi thiết kế khác phát hiện thêm

| # | Vấn đề | Đề xuất |
|---|---|---|
| a | `affiliates.commission_rate` NULL nghĩa là "dùng mặc định". Không phân biệt được tỷ lệ riêng cho combo. | Đổi thành hai cột `rate_single_override`, `rate_combo_override` (NULL = dùng mặc định). |
| b | Thứ tự ưu tiên tỷ lệ chưa chốt (CTV, sản phẩm, mặc định) | Chốt bằng văn bản trong tài liệu nghiệp vụ trước khi code |
| c | Cookie `ot_ref` cần backend cùng domain. Đổi tên miền sau này sẽ mất toàn bộ cookie. | Nếu định mua tên miền riêng, mua **trước** khi mở Affiliate |
| d | `customers.email` UNIQUE, nhưng dữ liệu thật có 1 email đi với nhiều tên | Tên chỉ lưu theo đơn. `customers.full_name` chỉ để hiển thị. |
| e | `orders.ip_hash` lưu IP lúc tạo đơn, không phải lúc thanh toán | Đủ cho mục đích cảnh báo. Ghi rõ trong tài liệu. |
| f | Đơn thử của chủ shop sẽ bị coi là doanh thu | Thêm `orders.is_test` |
| g | Chính sách bảo mật hiện ghi "không dùng cookie" | Sửa chính sách trước khi bật Affiliate |
