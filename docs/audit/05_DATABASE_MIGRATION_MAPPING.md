# 05 · Đối chiếu chuyển dữ liệu sang MySQL

Phân loại: **Trực tiếp** (chép nguyên) · **Chuẩn hoá** (đổi định dạng) · **Thiết kế lại** (đổi cấu trúc) · **Không có** (bị thiếu ở nguồn).

## 1. Bảng đối chiếu

| Dữ liệu hiện tại | Nguồn | Bảng MySQL | Phương án | Loại |
|---|---|---|---|---|
| Mã SP | Kho sản phẩm A | `products.product_code` | Chép nguyên | Trực tiếp |
| Tên | Kho sản phẩm B | `products.name` | Chép nguyên | Trực tiếp |
| Giá | Kho sản phẩm C | `products.price` DECIMAL(12,0) | Đối chiếu với `products.json` trước khi nhập | Trực tiếp + kiểm tra |
| Trạng thái | Kho sản phẩm D | `products.status` | `selling` giữ nguyên, các giá trị khác ánh xạ thủ công | Chuẩn hoá |
| deliveryUrl | Kho sản phẩm E | `products.delivery_url` | Chép, chuẩn về dạng `/copy` | Chuẩn hoá |
| Ghi chú | Kho sản phẩm F | (bỏ hoặc `products.internal_note`) | Ghi chú đã cũ, không nhập | — |
| Gồm mã | Kho sản phẩm G | `bundle_items` (nhiều dòng) | Tách chuỗi `OT01,OT02` | Thiết kế lại |
| Loại SP | Suy từ cột G | `products.product_type` | G có giá trị là `combo`, ngược lại `single` | Thiết kế lại |
| slug, mô tả, giá gạch | `data/products.json` | `products.slug`, `description`, `original_price` | Lấy từ JSON theo mã | Trực tiếp |
| Thời gian tạo | Đơn hàng A | `orders.created_at` | Giờ VN (UTC+7) đổi sang UTC | Chuẩn hoá |
| Mã đơn | Đơn hàng B | `orders.order_code` BIGINT UNSIGNED UNIQUE | Giữ nguyên số | Trực tiếp |
| Mã SP, Tên SP, Số tiền | Đơn hàng C, D, E | `order_items` (1 dòng) + `orders.subtotal/total_amount` | Lưu lại nguyên trạng tên và giá lúc mua | Thiết kế lại |
| Họ tên, Email, SĐT | Đơn hàng F, G, H | `customers` (gộp theo email) + `orders.buyer_*` | Email chữ thường. SĐT chuẩn hoá `+84…` thành `0…`. Tên trên đơn giữ nguyên. | Chuẩn hoá + Thiết kế lại |
| Trạng thái | Đơn hàng I | `orders.payment_status` + `orders.order_status` | Xem bảng 2 | Thiết kế lại |
| Thời điểm gửi mail | Đơn hàng J | `orders.delivered_at` | Chép. Dùng tạm làm `paid_at` (ghi rõ là ước lượng). | Chuẩn hoá |
| Ghi chú | Đơn hàng K | `orders.last_error` | Chép nếu có | Trực tiếp |
| Đồng ý khuyến mãi | Đơn hàng L | `customers.marketing_opt_in` | `Có` là true. Trống hoặc `Không` là false. Lấy theo đơn mới nhất. | Chuẩn hoá |
| Mã giao dịch ngân hàng | — | `payments.transaction_reference` | **Không có ở nguồn.** Để NULL. | Không có |
| paymentLinkId | — | `payments.payment_link_id` | **Không có.** Để NULL, tạo `payments` dạng `legacy`. | Không có |
| Thời điểm thanh toán chính xác | — | `orders.paid_at` | **Không có.** Lấy từ J. | Không có |
| Nguồn đơn | — | `orders.source` = `legacy_sheet` | Gán khi nhập | Thiết kế lại |
| Affiliate | — | `orders.affiliate_id` = NULL, `attribution_type` = `none` | Đơn cũ không có CTV | Thiết kế lại |

## 2. Ánh xạ trạng thái

| Sheet (I) | J | `payment_status` | `order_status` |
|---|---|---|---|
| Chờ thanh toán | trống | `pending`. Nếu quá 24 giờ thì `cancelled` (đề xuất). | `new` / `cancelled` |
| Đã thanh toán | có | `paid` | `delivered` |
| Đã thanh toán | trống | `paid` | `delivery_failed` (cần gửi lại) |
| Lỗi tạo link | — | `failed` | `cancelled` |

## 3. Kết quả chạy thử trên dữ liệu thật (29/11/2026)

| Kiểm tra | Kết quả |
|---|---|
| Số đơn nguồn | 7 |
| Trùng `orderCode` | 0 |
| Đơn `paid` sau ánh xạ | 5, tổng 338.000đ |
| Đơn `pending` quá 24 giờ | 2 (đề xuất `cancelled`) |
| Khách sau gộp email | 3 |
| Email có nhiều tên khác nhau | 2 email |
| Đơn nghi là đơn thử của chủ shop | Tối đa 6 đơn. **Cần chủ shop đánh dấu.** |

**Cập nhật 29/11:** chủ shop xác nhận **cả 7 đơn là đơn thử** và sẽ tự xoá. Như vậy hiện chưa có đơn thật nào cần chuyển. Quy trình nhập vẫn giữ để dùng cho đơn thật phát sinh trước ngày chuyển hệ thống.

## 4. Đề xuất xử lý đơn thử

Không xoá. Thêm cột `orders.is_test` (BOOL). Nhập toàn bộ 7 đơn để giữ lịch sử, gắn `is_test = true` theo danh sách chủ shop xác nhận. Báo cáo doanh thu loại các đơn `is_test`.

## 5. Kiểm tra sau khi nhập (bắt buộc khớp 100%)

1. Số đơn theo từng trạng thái.
2. Tổng tiền các đơn `paid` (trước và sau khi loại đơn thử).
3. Số khách duy nhất.
4. Từng `orderCode` có mặt ở cả hai nơi.
5. Giá 6 sản phẩm khớp giữa sheet, `products.json` và MySQL.
