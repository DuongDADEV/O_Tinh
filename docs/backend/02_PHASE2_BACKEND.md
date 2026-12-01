# Giai đoạn 2 · Backend song song trên Vercel (chưa nối với website)

Cập nhật: 29/11/2026 · Nhánh: `phase1/mysql-prisma`

**Trạng thái:** đã viết xong và kiểm thử trên MySQL local. **Chưa thay thế gì trên production.**
- Website vẫn gửi đơn tới Apps Script.
- Webhook payOS vẫn trỏ về Apps Script.
- Không có database cloud nào.

## 1. Thành phần

| File | Vai trò | Thay cho (Apps Script) |
|---|---|---|
| `api/orders.js` | `POST /api/orders`: tạo đơn + link payOS. Nhận `{code,name,email,phone,promo}`, trả `{checkoutUrl}` hoặc `{error}`, đúng định dạng `app.js` đang dùng. | `handleCreateOrder` |
| `api/payos/webhook.js` | `POST /api/payos/webhook`: nhận webhook payOS | `handleWebhook` |
| `api/health.js` | `GET /api/health`: Function có chạy không, DB có kết nối không | `doGet` |
| `lib/orders.mjs` | Nghiệp vụ tạo đơn, lấy link giao, gửi mail giao file | `handleCreateOrder`, `sendDelivery` |
| `lib/webhook.mjs` | Xác thực, chống trùng, ghi nhận thanh toán | `handleWebhook` |
| `lib/payos.mjs` | Ký, xác thực chữ ký, gọi API payOS | `hmac`, `verifySignature` |
| `lib/email-template.mjs` | Nội dung email, chép nguyên từ phiên bản 5 | `sendDelivery` (phần HTML) |
| `lib/mailer.mjs` | Gửi mail: `log` (không gửi thật) hoặc `apps_script` | `MailApp.sendEmail` |
| `scripts/dev-server.mjs` | Chạy website + API ở máy (`npm run dev:api`, cổng 4174) | — |
| `tests/backend.test.mjs` | 15 kiểm thử với MySQL local (`npm run test:backend`) | — |

Vercel Functions dạng Web chuẩn (`export function POST(request)` trả `Response`), viết bằng JavaScript ESM. `vercel.json` đặt `regions: ["sin1"]` (Singapore), để gần database production dự kiến.

## 2. Giữ nguyên so với Apps Script

- Giá luôn lấy từ database, bỏ qua mọi giá trình duyệt gửi lên.
- Kiểm tra cấu hình (SITE_URL, khoá payOS) **trước** khi ghi đơn.
- `orderCode` cùng định dạng: `Date.now()` + 1 chữ số, 14 chữ số.
- Mô tả chuyển khoản `MÃ orderCode`. `returnUrl` = `/cam-on/`, `cancelUrl` = `/thanh-toan-huy/`.
- Email: cùng tiêu đề, nội dung, giao diện, nút "Tạo bản sao". Combo gửi một nút cho mỗi mẫu thành phần.
- Thông báo lỗi cho khách giữ nguyên câu chữ.

## 3. Cải tiến

| Vấn đề cũ (docs/audit) | Cách mới |
|---|---|
| Chống trùng dựa vào "đã gửi mail" | `payment_events.event_key` UNIQUE + khoá dòng đơn `SELECT … FOR UPDATE` |
| Không lưu mã giao dịch | Lưu `reference` (UNIQUE), `paymentLinkId`, tài khoản người chuyển (chỉ 4 số cuối) |
| Lệch tiền chỉ ghi chú | Ghi `last_error` + nhật ký `amount_mismatch` (cảnh báo admin làm ở giai đoạn dashboard) |
| Gửi mail trong cùng khoá | Commit thanh toán trước, gửi mail sau. Mail lỗi thì tiền vẫn được ghi nhận, đơn chuyển `delivery_failed`, webhook lặp lại sẽ gửi lại. |
| Có thể gửi 2 thư khi 2 webhook đến sát nhau | Cột `delivery_locked_at`: chỉ một tiến trình được gửi, khoá tự hết hạn sau 2 phút (migration `20261129100000_order_delivery_lock`) |
| So sánh chữ ký bằng `===` | So sánh thời gian hằng số (`timingSafeEqual`), chấp nhận chữ hoa |
| SĐT lưu `+84…` | Chuẩn hoá `0xxxxxxxxx` |
| Không lưu dấu vết IP | `ip_hash` (SHA-256 có muối `IP_HASH_SALT`), không lưu IP gốc |
| Webhook sai chữ ký không để lại dấu vết | Ghi `payment_events` với `signature_valid = 0`, trả 401 |

## 4. Kết quả kiểm thử (29/11/2026, MySQL 8.0.46 local)

`npm run test:backend`: **15/15 đạt**. payOS và mail đều là bản giả, không gọi dịch vụ thật.

| Tình huống | Kết quả |
|---|---|
| Chữ ký đúng/sai, sửa 1 trường, sai khoá | Đạt |
| Thiếu tên, email sai, mã sai, thiếu khoá payOS → không ghi DB | Đạt |
| Tạo đơn: giá từ DB (bỏ giá trình duyệt), dữ liệu đơn/khách/sản phẩm/thanh toán, chữ ký gửi payOS | Đạt |
| payOS từ chối → đơn `failed/cancelled`, lỗi thân thiện | Đạt |
| Hai khách mua cùng lúc → 2 mã khác nhau | Đạt |
| Webhook sai chữ ký → 401, đơn không đổi | Đạt |
| Webhook hợp lệ → paid, lưu mã giao dịch, 1 link `/copy` | Đạt |
| Combo CB02 → 2 link (OT01, OT04) | Đạt |
| Webhook lặp lại lần lượt → 1 thư | Đạt |
| 5 webhook giống nhau **cùng lúc** → paid 1 lần, 1 thư | Đạt |
| Chuyển thiếu tiền → không paid, không giao | Đạt |
| Giao dịch không thành công → bỏ qua | Đạt |
| Đơn lạ (payOS gửi thử) → 200 | Đạt |
| Đã trả nhưng mail lỗi → `delivery_failed`, webhook lặp → giao được | Đạt |
| Gửi lại cho đơn đã giao → không gửi trùng | Đạt |

Kiểm tra qua HTTP (`npm run dev:api`):
- `/api/health` trả `db: ok`.
- JSON hỏng trả 400. Email sai trả lỗi thân thiện. GET `/api/orders` trả 405. Webhook thiếu dữ liệu trả 400.
- Thiếu `SITE_URL` hoặc khoá payOS: khách thấy "Hệ thống đang bận", **không có đơn nào được ghi**.

Dữ liệu thử: 13 đơn, đều `is_test = 1`, email `@example.test`, nằm trong DB local. Script kiểm thử không xoá dữ liệu.

## 5. Chưa làm (cần quyết định hoặc thông tin của chủ shop)

| Việc | Cần gì |
|---|---|
| Thử với payOS thật | Một **kênh payOS thử** riêng, khoá điền vào `.env` (máy) và Vercel Preview. Chủ shop quét QR một đơn 2.000đ. |
| Database cloud cho Preview/Production | Chọn nhà cung cấp (docs/audit/07, việc 8) |
| Hoa hồng affiliate trong webhook | Làm ở giai đoạn Affiliate. Schema đã sẵn. |
| Giới hạn tần suất gọi `/api/orders` | Làm trước khi chuyển hệ thống |
| Đơn `pending` tự hết hạn | Cron hằng ngày, làm cùng giai đoạn chuyển hệ thống |

## 6. Gửi mail thật qua Apps Script (ĐÃ TRIỂN KHAI 29/11/2026)

**Kết quả:** chủ shop triển khai phiên bản mới của "Payment Template" (URL giữ nguyên). Kiểm tra không gửi thư: `/exec` trả ok, chữ ký sai và gói tin cũ đều bị từ chối, bí mật hai bên khớp. Thư thử `npm run mail:test` đã đến hộp thư (chủ shop xác nhận).

`apps-script/Code.gs` trên nhánh này = phiên bản 5 đang chạy **+ hàm `handleSendMail` và 1 dòng điều hướng trong `doPost`**. Luồng tạo đơn và webhook không đổi.

Cơ chế: backend ký gói tin bằng HMAC-SHA256 (UTF-8) với `MAIL_SHARED_SECRET`. Apps Script chỉ gửi khi chữ ký đúng, gói tin không quá 5 phút tuổi, đúng 1 người nhận; nhận lại cùng gói tin trong 10 phút thì không gửi lần hai. Không đặt `MAIL_SHARED_SECRET` thì tính năng tắt.

Kiểm thử mô phỏng: `npm run test:mail` (6/6 đạt, chạy chính file Code.gs với dịch vụ Google giả). Bản nháp cũ trong tài liệu này thiếu chỉ định UTF-8 nên thư tiếng Việt sẽ bị từ chối; đã sửa.

### Các bước triển khai (chủ shop làm)

1. Tạo bí mật ngẫu nhiên:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. Apps Script → Cài đặt dự án → Thuộc tính tập lệnh: thêm `MAIL_SHARED_SECRET` = chuỗi vừa tạo.
3. Dán toàn bộ `apps-script/Code.gs` của nhánh này vào trình soạn thảo, lưu.
4. Triển khai → Quản lý bản triển khai → chọn **Payment Template** → biểu tượng bút → Phiên bản: **Phiên bản mới** → Triển khai. URL giữ nguyên.
5. Mở URL `/exec` trên trình duyệt: phải thấy `{"ok":true,"service":"Ô Tính"}`.
6. File `.env` trên máy: thêm `APPS_SCRIPT_MAIL_URL` = URL `/exec`, `MAIL_SHARED_SECRET` = cùng chuỗi, `SUPPORT_ZALO` nếu muốn hiện trong thư. Giữ `MAIL_DRIVER="log"`.
7. Thử: `npm run mail:test -- email-cua-ban` (gửi 1 thư [THỬ] với link giả).

**Lùi lại:** ở bước 4 chọn lại **Phiên bản 5** rồi Triển khai.

Sau khi thử xong, gộp nhánh vào `main` để repo khớp bản đang chạy. Hạn mức Gmail (khoảng 100 người nhận/ngày) dùng chung cho cả hai luồng.

## 7. Bản Preview trên Vercel (29/11/2026)

- Nhánh `phase1/mysql-prisma`, commit `b96b802`. Build đạt: `prisma generate` chạy được dù npm của Vercel chặn script cài đặt của Prisma.
- `GET /api/health` trả `{"ok":true,"db":"not_configured","env":"preview"}`. Function chạy ở `sin1` (Singapore). Chưa có database cloud nên `db` là `not_configured`, đúng dự kiến.
- `GET /api/payos/webhook` trả `{"ok":true}`.
- Bản Preview đang được **Vercel Authentication** bảo vệ (truy cập không đăng nhập nhận 302). Muốn payOS (kênh thử) gọi webhook vào bản Preview, cần dùng "Protection Bypass for Automation" hoặc thử trên một domain riêng. Sẽ quyết định khi có kênh payOS thử.
- Production (`main`) không đổi.

## 8. Thử đơn thật trên kênh payOS đang dùng (29/11/2026)

Công cụ: `node scripts/payos-live-test.mjs create [MÃ]` rồi `... check <orderCode>`. Script **không đăng ký hay đổi webhook**, mail luôn ở chế độ `log`, chỉ chạy với database local, đơn đánh dấu `is_test`.

| Kiểm tra | Kết quả |
|---|---|
| Tạo link OT01 69.000đ qua backend mới | Đạt, 3 khoá payOS dùng được |
| Chủ shop chuyển khoản | payOS trả `PAID`, đã nhận 69.000đ, 1 giao dịch |
| Xử lý trong MySQL local | `paid` / `delivered`, lưu mã giao dịch, tài khoản người chuyển chỉ giữ 4 số cuối |
| Giao file (chế độ `log`) | 1 link, không gửi email thật |
| Chạy lại | `duplicate`, không gửi thêm |
| Sheet "Đơn hàng" | Không có dòng mới |

Giới hạn: webhook thật của payOS **chưa** được thử (vẫn về Apps Script). Dữ liệu đưa vào logic webhook lấy từ `GET /v2/payment-requests/{orderCode}` và được ký bằng checksum key. Email thật và database cloud cũng chưa thử.

Việc cần làm: tạo lại Checksum Key (đã lộ trong chat), cập nhật đồng thời `.env` và Script Properties của Apps Script.
