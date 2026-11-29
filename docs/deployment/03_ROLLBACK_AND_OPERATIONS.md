# Triển khai 03 · Quay lui và vận hành

## Quay lui (theo mức độ, làm từ nhẹ tới nặng)

| Sự cố | Cách quay lui | Mất dữ liệu? |
|---|---|---|
| Affiliate tính sai / nghi gian lận | Admin → Cấu hình → `AFFILIATE_ENABLED = Tắt`. Đơn vẫn bán bình thường. | Không |
| Dashboard/Gateway lỗi, khách không mua được | Vercel → Settings → Environment Variables (Production): xoá `GAS_URL` → Redeploy. Gateway trả `NOT_READY`, form mua tự quay về Apps Script cũ. | Không |
| Giao diện mới lỗi | Vercel → Deployments → bản Production trước → **Promote to Production** (Instant Rollback). | Không |
| Luồng đơn v2 lỗi | Script Properties: `DATA_MODE=legacy`. Đơn mới quay về tab `Đơn hàng`. Webhook vẫn tìm đơn trong tab `orders` trước (khi tab tồn tại) nên đơn v2 đang chờ vẫn được xác nhận và giao file. | Không (dữ liệu còn nguyên) |
| Mã Apps Script mới lỗi nặng | Apps Script → Quản lý triển khai → Chỉnh sửa → chọn **phiên bản cũ** đã ghi ở bước 0. Cùng URL. | Không |
| Dữ liệu sheet hỏng | Tệp → Lịch sử phiên bản, hoặc bản `BACKUP_<ngày>`. | Có thể, tới thời điểm sao lưu |

Webhook payOS **không bao giờ** cần đổi khi quay lui vì URL `/exec` giữ nguyên.

## Vận hành hằng ngày

- **Khách báo chưa nhận mail**: Admin → Đơn hàng → tìm email → Gửi lại email (hoặc menu `Ô Tính → Gửi lại email` trên sheet cũ).
- **Chi trả ngày `PAYOUT_DAY`**: Chi trả → Xem trước → Tạo nháp → Duyệt → chuyển khoản tay → nhập mã GD.
- **Hoàn tiền**: chuyển trả khách trước, rồi Đơn hàng → Ghi nhận hoàn tiền (trạng thái Đã chuyển trả).
- **Đổi giá**: sửa `data/products.json` → push → Vercel build → Admin → Sản phẩm → Đồng bộ giá từ website.
- **Hạn mức Gmail**: tài khoản thường 100 người nhận/ngày; Tổng quan hiện số còn lại.
- **Mật khẩu admin quên**: đặt lại `ADMIN_INITIAL_PASSWORD` trong Script Properties → chạy `setupAdmin` → đăng nhập và đổi.
- **Xoay khoá**: đổi `GATEWAY_SECRET` ở **cả** Script Properties và Vercel cùng lúc (trong vài phút giữa hai bước, yêu cầu Gateway bị từ chối). Đổi `PASSWORD_PEPPER` làm mọi mật khẩu cũ mất hiệu lực — chỉ làm khi bị lộ, sau đó yêu cầu mọi người dùng "Quên mật khẩu".
