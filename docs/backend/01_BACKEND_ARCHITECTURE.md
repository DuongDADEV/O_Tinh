# Backend 01 · Kiến trúc Apps Script (Affiliate MVP)

```
Trình duyệt ──► Vercel (site tĩnh dist/ + hàm api/gw.js) ──HMAC──► Apps Script Web App ──► Google Sheets (16 tab + 2 tab cũ)
                                                                     │            └──► Gmail (MailApp)
payOS ──webhook (URL cũ, không đổi)───────────────────────────────►─┘◄── job đối soát 15' ──► payOS API
```

## Mã nguồn

`apps-script/src/*.js` → `npm run gas:build` → `apps-script/dist/Code.gs` (+ `appsscript.json`). Build ghép file theo thứ tự tên, chèn `CATALOG_META_BUILD` từ `data/products.json`, kiểm tra cú pháp. **Dán `dist/Code.gs` vào Apps Script**, không sửa tay trong trình soạn thảo (sẽ bị ghi đè lần sau).

| File | Nội dung |
|---|---|
| `00_config.js` | `APP`, `SCHEMA` 16 tab, `DEFAULT_SETTINGS`, `SETTING_RULES`, `STATUS` |
| `01_util.js` | lỗi (`AppError`, `userError`), chuẩn hoá email/SĐT, tiền, che dữ liệu, thời gian (ISO UTC, ngày VN), phân trang |
| `10_sheets_table.js` | `SheetsTable`: đọc/ghi theo **tên cột**, TextFinder, chống công thức (`'` trước `= + - @`) |
| `11_repositories.js` | Repository cho từng tab, sinh ID (Script Properties `SEQ_*`), cache danh mục/settings |
| `12_adapters.js` | Crypto, Script Properties, `withLock`, Mailer (`MAIL_MODE`), Http, `buildCtx` |
| `20_auth` … `29_reports` | Dịch vụ: xác thực, danh mục, đơn, payOS, affiliate, hoa hồng, chi trả, rủi ro, quản trị, báo cáo |
| `30_router.js` | `doGet`/`doPost`, bảng `ROUTES` với quyền `public / gateway / session / affiliate / admin` |
| `40_triggers.js` | Job định kỳ + `installTriggers()` |
| `50_setup_menu.js` | Hàm cài đặt, menu Google Sheet |
| `60_legacy.js` | Luồng cũ nguyên vẹn: `legacyCreateOrder`, webhook cũ, `handleSendMail`, email giao hàng y hệt |

Dịch vụ không gọi trực tiếp `SpreadsheetApp/UrlFetchApp/Utilities`; mọi thứ đi qua `ctx` (repos, crypto, http, mail, clock) nên chạy được trong sandbox kiểm thử.

## Chế độ

| Script Property | Giá trị | Tác dụng |
|---|---|---|
| `DATA_MODE` | `legacy` (mặc định) / `v2` | `legacy` = hành vi production hiện tại; `v2` = dùng 16 tab, bật API Affiliate |
| `MAIL_MODE` | `live` / `log` / `redirect` | `log` chỉ ghi log; `redirect` gửi mọi mail về `MAIL_REDIRECT_TO` |
| `ENV_NAME` | `production` / `staging` / … | Hiện băng cảnh báo trên Admin khi khác production |

## Script Properties (chỉ tên, không bao giờ ghi giá trị vào repo/tài liệu)

Bắt buộc: `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `SITE_URL`, `GATEWAY_SECRET`, `PASSWORD_PEPPER`.
Khi cài admin: `ADMIN_EMAIL`, `ADMIN_INITIAL_PASSWORD` (xoá sau khi đổi mật khẩu).
Tuỳ chọn: `DATA_MODE`, `MAIL_MODE`, `MAIL_REDIRECT_TO`, `ENV_NAME`, `MAIL_SHARED_SECRET` (luồng `handleSendMail` cũ), `SUPPORT_ZALO`, `ARCHIVE_SPREADSHEET_ID`.
Tự sinh: `SEQ_*` (bộ đếm ID).

## Job định kỳ (`installTriggers()`; chạy lại sẽ thay thế, không tạo trùng)

| Hàm | Lịch |
|---|---|
| `reconcilePendingOrders` | 15 phút |
| `approveDueCommissions` | hằng ngày 2h |
| `expirePendingOrders` | hằng ngày 3h |
| `riskScan` | hằng ngày 4h |
| `purgeSessions` | hằng ngày 5h |
| `archiveClicks` | ngày 1 hằng tháng 6h |

## Mật khẩu (QĐ7)

Apps Script không chạy được KDF mạnh trong thời gian cho phép (`benchmarkKdf()` để chủ shop tự đo: PBKDF/HMAC lặp trên GAS chậm hàng chục lần so với Node). Vì vậy **scrypt (N=32768, r=8, p=1, ~75 ms trên Node) chạy ở Gateway**; Apps Script chỉ nhận `password_key`, bọc thêm `HMAC(PASSWORD_PEPPER, key)` rồi lưu. Mật khẩu gốc không bao giờ tới Apps Script hay Sheets. Không có đường hạ cấp ngầm: nếu Gateway không chạy, đăng nhập thất bại chứ không chuyển sang băm yếu.
