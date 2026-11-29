# Triển khai 01 · Dựng môi trường Staging

Mục tiêu: chạy toàn bộ Affiliate trên **bản sao** dữ liệu, deployment Apps Script **riêng**, Vercel **Preview** của nhánh `affiliate/sheets-mvp` — không đụng Production.

> Không bao giờ dán khoá bí mật vào chat, issue hay tài liệu. Nhập trực tiếp vào Script Properties / Vercel Environment Variables.

## Bước 1 · Bản sao bảng tính

1. Mở "Dsach KH mua Template final" → **Tệp → Tạo bản sao** → tên `OTIN_AFFILIATE_STAGING`, **bỏ chọn** chia sẻ với cùng người.
2. Bản sao có kèm dự án Apps Script (script gắn với file). Mở **Tiện ích mở rộng → Apps Script** trong bản sao.
3. Trong tab `Kho sản phẩm` của bản sao, có thể giữ link giao file thật (để thử nhận mail) hoặc thay bằng bản thử.

## Bước 2 · Mã Apps Script

1. Trên máy: `npm run gas:build`.
2. Trong dự án Apps Script của bản sao: xoá nội dung `Code.gs`, dán toàn bộ `apps-script/dist/Code.gs`. Bật hiển thị `appsscript.json` (Cài đặt dự án) và dán `apps-script/dist/appsscript.json`. Lưu.

## Bước 3 · Script Properties (Cài đặt dự án → Thuộc tính tập lệnh)

| Khoá | Giá trị Staging |
|---|---|
| `ENV_NAME` | `staging` |
| `DATA_MODE` | `v2` |
| `MAIL_MODE` | `redirect` (mọi mail về hộp thư của bạn) hoặc `log` |
| `MAIL_REDIRECT_TO` | email của chủ shop |
| `SITE_URL` | URL Preview của nhánh (Bước 5), ví dụ `https://<dự-án>-git-affiliate-sheets-mvp-<team>.vercel.app` |
| `GATEWAY_SECRET` | chuỗi ngẫu nhiên mới, **khác Production** |
| `PASSWORD_PEPPER` | chuỗi ngẫu nhiên mới, **khác Production** |
| `ADMIN_EMAIL` | email quản trị |
| `ADMIN_INITIAL_PASSWORD` | mật khẩu tạm ≥ 10 ký tự (xoá sau khi đổi) |
| `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` | bản sao đã có sẵn nếu file gốc lưu ở đây; nếu không, nhập lại |

Tạo chuỗi ngẫu nhiên trên máy (PowerShell), chạy riêng từng lần cho mỗi khoá:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Bước 4 · Khởi tạo (chạy từng hàm trong trình soạn thảo Apps Script, cấp quyền khi được hỏi)

1. `setupSchema` — tạo 16 tab, bảo vệ tab.
2. `migrateCatalog` — chép giá + link giao từ `Kho sản phẩm`.
3. `migrateLegacyOrders` — (tuỳ chọn) chép đơn cũ để thử báo cáo.
4. `setupAdmin` — tạo tài khoản admin (bắt đổi mật khẩu lần đầu).
5. `checkConfig` — đọc kết quả trong Nhật ký thực thi; sửa đến khi không còn lỗi.
6. `installTriggers` — cài 6 job định kỳ.
7. **Triển khai → Triển khai mới → Ứng dụng web**: Thực thi với *Tôi*, Ai có quyền truy cập *Bất kỳ ai*. Chép URL `/exec` (đây là `GAS_URL` Staging). **Không** đổi deployment của file Production.
8. **Không** chạy `registerWebhook` trên Staging (sẽ trỏ webhook payOS Production sang Staging). Đơn Staging được xác nhận bởi job đối soát 15 phút.

## Bước 5 · Vercel Preview

1. Vercel → dự án → **Settings → Environment Variables** → thêm cho môi trường **Preview**, phạm vi **nhánh `affiliate/sheets-mvp`**:
   `GAS_URL` (URL Staging bước 4.7), `GATEWAY_SECRET` (trùng Script Property Staging), `IP_HASH_SALT` (ngẫu nhiên mới), `SITE_URL` (URL Preview nhánh).
2. Không thêm các biến này cho môi trường **Production** cho tới ngày chuyển (tài liệu 02).
3. Redeploy bản Preview mới nhất của nhánh. Mở `https://<url-preview>/admin/dang-nhap/`.
4. Nếu Preview bật Vercel Authentication (Deployment Protection), bạn phải đăng nhập Vercel để xem; khách thử trên điện thoại khác cũng cần quyền hoặc tạm dùng "Shareable link".

## Bước 6 · Giá thử

Để thử thanh toán thật với số tiền nhỏ, đặt giá tạm trong tab `products` của **bản sao** (chỉ Staging) bằng tay, hoặc tạo nhánh phụ đổi `data/products.json` rồi dùng "Đồng bộ giá từ website". Không đổi giá trên `main`.

## Bước 7 · Nghiệm thu

Làm theo `docs/affiliate/06_TESTING_AND_ACCEPTANCE.md`. Ghi kết quả từng dòng, gửi lại để chốt chuyển Production.
