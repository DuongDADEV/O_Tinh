# Triển khai 01 · Dựng môi trường Staging

Mục tiêu: chạy toàn bộ Affiliate trên **bản sao** dữ liệu, deployment Apps Script **riêng**, Vercel **Preview** của nhánh `affiliate/sheets-mvp` — không đụng Production.

> Không bao giờ dán khoá bí mật vào chat, issue hay tài liệu. Nhập trực tiếp vào Script Properties / Vercel Environment Variables.

## Bước 1 · Bản sao bảng tính

1. Đăng nhập **đúng tài khoản chủ file** (tài khoản Google của shop), mở "Dsach KH mua Template final" → **Tệp → Tạo bản sao** → tên `OTIN_AFFILIATE_STAGING`, **bỏ chọn** chia sẻ với cùng người.
2. Bản sao có kèm dự án Apps Script (script gắn với file). Mở **Tiện ích mở rộng → Apps Script** trong bản sao.
3. Trong tab `Kho sản phẩm` của bản sao, có thể giữ link giao file thật (để thử nhận mail) hoặc thay bằng bản thử.

## Bước 2 · Mã Apps Script

1. Trên máy: `npm run gas:build`.
2. Trong dự án Apps Script của bản sao: xoá nội dung `Code.gs`, dán toàn bộ `apps-script/dist/Code.gs`. Bật hiển thị `appsscript.json` (Cài đặt dự án) và dán `apps-script/dist/appsscript.json`. Lưu.

## Bước 3 · Script Properties tối thiểu (Cài đặt dự án → Thuộc tính tập lệnh)

| Khoá | Giá trị Staging |
|---|---|
| `ENV_NAME` | `staging` (**bắt buộc** — thiếu thì hàm cài đặt từ chối chạy) |
| `SITE_URL` | `https://o-tinh-git-affiliate-sheets-mvp-thanh-duongs-projects-bede8d70.vercel.app` (URL Preview cố định của nhánh) |
| `ADMIN_EMAIL` | email quản trị |
| `ADMIN_INITIAL_PASSWORD` | mật khẩu tạm ≥ 10 ký tự (xoá sau khi đổi) |
| `MAIL_MODE` | (tuỳ chọn) `redirect` để mọi mail về `MAIL_REDIRECT_TO`; để trống thì hàm cài đặt đặt `log` (không gửi mail) |
| `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` | bản sao thường đã có sẵn; nếu không, nhập lại |

`GATEWAY_SECRET`, `PASSWORD_PEPPER`, `DATA_MODE=v2` **không cần nhập** — bước 4 tự tạo (khoá ngẫu nhiên, không hiện ra log).

## Bước 4 · Cài đặt một lần bấm

1. Tải lại bảng tính bản sao → menu **Ô Tính → Cài Staging (chỉ dùng trên bản sao)** (hoặc chọn hàm `setupStaging` trong trình soạn thảo rồi bấm Chạy). Cấp quyền khi được hỏi.
   Hàm sẽ: tự sinh `GATEWAY_SECRET` + `PASSWORD_PEPPER`, đặt `DATA_MODE=v2`, tạo 16 tab, chép danh mục + link giao, tạo admin, cài 6 job định kỳ, rồi báo những gì còn thiếu.
2. (Tuỳ chọn) chạy `migrateLegacyOrders` để có đơn cũ thử báo cáo.
3. **Triển khai → Triển khai mới → Ứng dụng web**: Thực thi với *Tôi*, Ai có quyền truy cập *Bất kỳ ai*. Chép URL `/exec` (đây là `GAS_URL` Staging). **Không** đụng deployment của file Production.
4. **Không** đăng ký webhook trên Staging (mỗi kênh payOS chỉ có một URL webhook, đang trỏ Production). Mã đã chặn `registerWebhook` khi `ENV_NAME` khác production. Đơn Staging được xác nhận bởi job đối soát 15 phút.

## Bước 5 · Vercel Preview

1. Vercel → dự án → **Settings → Environment Variables** → thêm cho môi trường **Preview**, phạm vi **nhánh `affiliate/sheets-mvp`**:
   `GAS_URL` (URL bước 4.3), `GATEWAY_SECRET` (chép từ Script Properties của bản sao — dán thẳng, không gửi qua chat), `IP_HASH_SALT` (chuỗi ngẫu nhiên mới, tạo bằng lệnh dưới), `SITE_URL` (giống Script Property `SITE_URL`).

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
2. Không thêm các biến này cho môi trường **Production** cho tới ngày chuyển (tài liệu 02).
3. Redeploy bản Preview mới nhất của nhánh. Mở `https://<url-preview>/admin/dang-nhap/`.
4. Nếu Preview bật Vercel Authentication (Deployment Protection), bạn phải đăng nhập Vercel để xem; khách thử trên điện thoại khác cũng cần quyền hoặc tạm dùng "Shareable link".

## Bước 6 · Giá thử

Để thử thanh toán thật với số tiền nhỏ, đặt giá tạm trong tab `products` của **bản sao** (chỉ Staging) bằng tay, hoặc tạo nhánh phụ đổi `data/products.json` rồi dùng "Đồng bộ giá từ website". Không đổi giá trên `main`.

> Bản Preview của Vercel có **Deployment Protection** (trả 302 sang trang đăng nhập Vercel), nên Apps Script Staging không đọc được `catalog.json` và nút "Đồng bộ giá từ website" báo lỗi. Trên Staging, đặt và **trả giá về** bằng cách sửa trực tiếp cột `price` trong tab `products` (tab bị khoá, chỉ tài khoản chủ file sửa được; giá mới có hiệu lực sau tối đa 10 phút do bộ đệm; muốn áp dụng ngay thì vào Admin → Sản phẩm → **Sửa** mẫu đó → **Lưu** không đổi gì để xoá bộ đệm). Sửa tab cũ `Kho sản phẩm` **không** đổi giá thu tiền khi `DATA_MODE=v2`.

## Bước 7 · Nghiệm thu

Làm theo `docs/affiliate/06_TESTING_AND_ACCEPTANCE.md`. Ghi kết quả từng dòng, gửi lại để chốt chuyển Production.
