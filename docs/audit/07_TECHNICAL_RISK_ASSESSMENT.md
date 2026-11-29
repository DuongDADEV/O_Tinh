# 07 · Đánh giá rủi ro kỹ thuật

Mức: **Cao** = có thể mất tiền, mất đơn hoặc mất dữ liệu · **Trung bình** = gây lỗi vận hành · **Thấp** = nên xử lý khi tiện.

## 1. Rủi ro của hệ thống hiện tại

| # | Rủi ro | Mức | Căn cứ |
|---|---|---|---|
| R1 | Repo không chứa code Apps Script đang chạy (`Code.moi.gs` chưa commit, bản trình soạn thảo lại khác thêm) | **Cao** | File 03 mục 1 |
| R2 | Không biết bản đang triển khai có khớp bản trình soạn thảo | **Cao** | Không xác minh được từ bên ngoài |
| R3 | Giá và trạng thái nằm ở hai nơi (`products.json` và sheet), không có kiểm tra tự động | **Cao** | Sự cố OT04 ngày 19/11 |
| R4 | Không lưu mã giao dịch payOS, không đối soát được với sao kê | Trung bình | File 02 mục 3 |
| R5 | Lệch số tiền chỉ ghi chú, không cảnh báo | Trung bình | File 03 mục 5 |
| R6 | `registerWebhookNow` dùng `getUrl()`, có thể đăng ký nhầm URL `/dev` | Trung bình | File 03 mục 1 |
| R7 | Đơn thử lẫn với đơn thật | Trung bình | File 02 mục 3 |
| R8 | Spreadsheet cũ không còn quyền truy cập, chưa rõ có dữ liệu sót | Trung bình | File 02 mục 1 |
| R9 | API tạo đơn không có xác thực hay giới hạn tần suất (spam đơn rác) | Thấp | File 03 mục 4 |
| R10 | Gmail giới hạn khoảng 100 người nhận mỗi ngày | Thấp ở quy mô hiện tại | File 03 mục 6 |
| R11 | Gói Hobby của Vercel không cho mục đích thương mại | Trung bình (điều khoản) | Điều khoản Vercel, chủ shop cần tự kiểm tra |
| R12 | Quyền chia sẻ spreadsheet và thư mục file gốc chưa kiểm tra | **Cao** nếu đang để "ai có link cũng sửa được" | CLAUDE.md mục 8 có cảnh báo về thư mục "Kho template" |

## 2. Rủi ro khi chuyển sang MySQL

| # | Rủi ro | Mức | Cách giảm |
|---|---|---|---|
| M1 | Mất webhook trong lúc chuyển URL | **Cao** | Webhook mới chuyển tiếp đơn không tìm thấy về Apps Script trong 14 ngày |
| M2 | Gửi mail hai lần (cả Apps Script lẫn backend mới) | **Cao** | Mỗi đơn chỉ thuộc một hệ thống (theo nơi tạo đơn). Không ghi song song. |
| M3 | Kết nối MySQL từ serverless bị cạn | Trung bình | Giới hạn số kết nối, dùng nhà cung cấp có pooling |
| M4 | Function đặt khác khu vực với database, phản hồi chậm | Trung bình | Đặt region Function = Singapore |
| M5 | Prisma không hỗ trợ một số kiểu MySQL (`SET`) | Thấp | Đã thay bằng cột BOOL (file 06) |
| M6 | Chuyển múi giờ sai khi nhập (sheet giờ VN, MySQL UTC) | Trung bình | Nhập kèm kiểm tra chéo 7 đơn |
| M7 | Lộ `DATABASE_URL` | **Cao** | Chỉ đặt trong Vercel Env, không commit, không đưa ra frontend |

## 3. Rủi ro Affiliate

| # | Rủi ro | Mức | Cách giảm |
|---|---|---|---|
| A1 | Tạo hoa hồng trùng | **Cao** | `commissions.order_id` UNIQUE + `payment_events.event_key` UNIQUE |
| A2 | Hoa hồng cho đơn bị hoàn tiền | Trung bình | Giữ hoa hồng 7 ngày + `commission_adjustments` |
| A3 | Self-purchase biến chương trình thành mã giảm giá công khai | Trung bình (kinh doanh) | Khâu duyệt CTV, cài đặt tỷ lệ riêng cho đơn tự mua nếu cần |
| A4 | Cảnh báo IP sai (nhiều người dùng chung mạng) | Thấp | Chỉ cảnh báo, Admin quyết |
| A5 | Lộ thông tin ngân hàng của CTV | **Cao** | Mã hoá ở tầng ứng dụng, chỉ hiện 4 số cuối |
| A6 | CTV xem dữ liệu CTV khác | **Cao** | `affiliate_id` lấy từ phiên đăng nhập, có kiểm thử riêng |
| A7 | Chính sách bảo mật không khớp thực tế (cookie) | Trung bình (pháp lý) | Sửa trước khi bật |
| A8 | Thuế khi chi hoa hồng cho cá nhân | Trung bình (pháp lý) | Kế toán xác nhận trước kỳ chi đầu |

## 4. Những gì đã xác minh, chưa xác minh, giả định

**Đã xác minh:**
- Cấu trúc 2 tab và 7 đơn.
- Giá khớp giữa hai nguồn tại thời điểm kiểm toán.
- Endpoint production đúng địa chỉ mới, `doGet` hoạt động.
- Website không có backend trên Vercel.
- Không có bí mật trong repo.

**Chưa xác minh:**
- Phiên bản Apps Script đang triển khai.
- URL webhook trong payOS.
- Giá trị Script Properties.
- Quyền chia sẻ spreadsheet, script và thư mục file gốc.
- Dữ liệu trong spreadsheet cũ.
- Gói Vercel.
- Hạn mức Gmail của tài khoản.

**Giả định:**
- Các đơn dùng SĐT của shop là đơn thử.
- `SITE_URL` trong Apps Script = `https://otinhsheet.vercel.app`.
- Gói tin webhook payOS có các trường như tài liệu payOS mô tả.

## 4b. Cập nhật 29/11 theo xác nhận của chủ shop

| Mục | Kết quả |
|---|---|
| URL webhook payOS | `…u1bMVlXeQ/exec`, là bản triển khai "Payment Template" phiên bản 5. **Webhook và website dùng cùng một bản.** R2 và R6 đã được giải quyết cho hiện tại. |
| Hai bản triển khai "Chưa có tên" | Không dùng. Chủ shop quyết định không xử lý. |
| 7 đơn trong "Đơn hàng" | **Tất cả là đơn thử.** Chủ shop sẽ tự xoá sau. R7 đã giải quyết: doanh thu thật tính đến 29/11 = 0đ. |
| Spreadsheet cũ `1BUxIjJu…` | Không còn dữ liệu sót. R8 đã giải quyết. |
| Repo và code đang chạy | Đã đồng bộ (commit `b30cce2`). R1 đã giải quyết. |

Lưu ý khi xoá 7 đơn thử: nên tạo bản sao spreadsheet trước khi xoá (việc 7). Khi chuyển sang MySQL, có thể không cần nhập đơn cũ nào. Nếu còn đơn thật phát sinh trước ngày chuyển, chỉ nhập các đơn đó.

## 5. Việc phải hoàn thành trước Giai đoạn 1

| # | Việc | Ai làm | Tiêu chí xong |
|---|---|---|---|
| 1 | ~~Xác nhận phiên bản đang triển khai~~ | Chủ shop | **Xong 29/11:** phiên bản 5 |
| 2 | ~~Đưa đúng code đang chạy vào repo~~ | Claude | **Xong 29/11:** commit `b30cce2` |
| 3 | ~~Xem URL webhook trong kênh payOS~~ | Chủ shop | **Xong 29/11:** `…u1bMVlXeQ/exec` |
| 4 | ~~Đánh dấu đơn thật và đơn thử~~ | Chủ shop | **Xong 29/11:** cả 7 là đơn thử |
| 5 | ~~Kiểm tra spreadsheet cũ~~ | Chủ shop | **Xong 29/11:** không sót dữ liệu |
| 6 | Kiểm tra quyền chia sẻ: spreadsheet, project Apps Script, thư mục file gốc | Chủ shop | Không có quyền "ai có link cũng sửa được" |
| 7 | Sao lưu spreadsheet (tạo bản sao có ngày) | Chủ shop | Có bản sao trong Drive |
| 8 | Chốt nhà cung cấp MySQL production và ngân sách | Chủ shop | Đã chọn |
| 9 | Chốt gói Vercel (Hobby hay Pro) | Chủ shop | Đã chọn |
| 10 | Chốt có mua tên miền riêng trước khi mở Affiliate không | Chủ shop | Đã chọn |
| 11 | Duyệt các điều chỉnh thiết kế ở file 06 mục 6 và 7 | Chủ shop | Đồng ý hoặc yêu cầu sửa |
| 12 | Cho phép bắt đầu Giai đoạn 1 (MySQL local, Prisma, chưa nối website) | Chủ shop | Lời đồng ý rõ ràng |
