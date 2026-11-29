# 01 · Kiến trúc hệ thống hiện tại

Ngày kiểm toán: 29/11/2026 · Phạm vi: chỉ đọc. Không sửa code, sheet, Apps Script, payOS hay Vercel.

Ký hiệu: **[XÁC MINH]** đã kiểm tra trực tiếp · **[CHƯA XÁC MINH]** không kiểm tra được · **[GIẢ ĐỊNH]** suy luận có căn cứ, cần xác nhận.

## 1. Tổng quan

```
Trình duyệt khách
   │  GET trang tĩnh                       POST JSON (Content-Type: text/plain)
   ▼                                        │
Vercel: otinhsheet.vercel.app ─────────────┘
   (chỉ phục vụ file tĩnh trong dist/)       ▼
                                Google Apps Script Web App (/exec, đuôi …u1bMVlXeQ)
                                   │  SpreadsheetApp.getActive()
                                   ▼
                                Spreadsheet "Dsach KH mua Template final"
                                   ├─ tab "Đơn hàng"
                                   └─ tab "Kho sản phẩm"
                                   │
                                   ├─ UrlFetchApp → payOS API (tạo link, đăng ký webhook)
                                   └─ MailApp (Gmail) → email giao file cho khách
payOS ── webhook POST ──► cùng URL /exec
```

## 2. Thành phần

| Thành phần | Hiện trạng | Mức xác minh |
|---|---|---|
| Frontend | HTML/CSS/JS thuần. `scripts/build.mjs` (Node, không thư viện) sinh trang từ `data/products.json` ra `dist/` | [XÁC MINH] |
| Framework | Không dùng framework. `package.json` không có dependency | [XÁC MINH] |
| Backend trên Vercel | **Không có.** Không có thư mục `api/`. `GET /api/` trả 404 | [XÁC MINH] |
| Backend thật | Google Apps Script Web App, gắn với spreadsheet `1zpgTYdE…aR7c` | [XÁC MINH]: endpoint `doGet` trả `{"ok":true,"service":"Ô Tính"}`. Đơn OT04 ngày 19/11 nằm trong sheet này. |
| Database | Google Sheets, 1 spreadsheet, 2 tab | [XÁC MINH] |
| Thanh toán | payOS v2 (`api-merchant.payos.vn`) | [XÁC MINH] qua code |
| Email | `MailApp.sendEmail` (Gmail của tài khoản chạy script) | [XÁC MINH] qua code |
| Hosting | Vercel project `o-tinh`, framework "Other", build `npm run build`, output `dist`, region build `iad1`. Domain `otinhsheet.vercel.app` (và `o-tinh.vercel.app`) | [XÁC MINH] |
| Mã nguồn | GitHub `DuongDADEV/O_Tinh`, nhánh `main` (commit `2cc9ac7` lúc kiểm toán) | [XÁC MINH] |

## 3. Trang và đường dẫn hiện có (không được đổi)

`/`, `/san-pham/{slug}/` (4 trang), `/mua/{slug}/` (6 trang: 4 mẫu lẻ + 2 combo), `/cam-on/`, `/thanh-toan-huy/`, `/chinh-sach-hoan-tien/`, `/chinh-sach-bao-mat/`, `/404.html`, `/sitemap.xml`, `/robots.txt`, `/videos/*.mp4`, `/images/*`.

## 4. Biến cấu hình và bí mật

| Biến | Nơi lưu | Công khai? | Mức xác minh |
|---|---|---|---|
| `SITE_URL` | Vercel Env (Production + Preview) = `https://otinhsheet.vercel.app` | Có | [XÁC MINH] |
| `siteUrl`, `orderEndpoint` | `site.config.json` (trong repo) | Có, vì `orderEndpoint` được nhúng vào HTML `/mua/*` | [XÁC MINH] |
| `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` | Script Properties của Apps Script | Không | [CHƯA XÁC MINH] giá trị, chỉ biết tên qua code |
| `SITE_URL` (Apps Script) | Script Properties | Không | [CHƯA XÁC MINH] giá trị. [GIẢ ĐỊNH] = `https://otinhsheet.vercel.app` |
| `SUPPORT_ZALO` | Script Properties (tuỳ chọn) | Không | [CHƯA XÁC MINH] có được đặt hay không |

Không tìm thấy bí mật nào trong repo hay trong HTML đã build.

## 5. Hai nguồn dữ liệu sản phẩm

| Dữ liệu | `data/products.json` (công khai) | Sheet "Kho sản phẩm" (riêng tư) |
|---|---|---|
| Tên, mô tả, ảnh, video, lợi ích, giới hạn | Có | Chỉ có tên |
| Giá hiển thị | Có | — |
| **Giá thu tiền thật** | — | Có |
| Giá gạch (`compareAtPrice`) | Có | — |
| **Trạng thái cho phép mua** | `status` chỉ quyết định hiện hay ẩn | `selling` mới tạo được đơn |
| Link giao file | Không có (đúng quy định) | `deliveryUrl` |
| Thành phần combo | `bundles[].items` | Cột G "Gồm mã" |

Lúc kiểm toán, giá và trạng thái ở hai nguồn **khớp nhau** cho cả 6 mã [XÁC MINH]. Nhưng không có cơ chế nào bảo đảm điều này. Sự cố OT04 ngày 19/11 cho thấy hai nguồn từng lệch nhau.

## 6. Những gì chưa xác minh được

- Phiên bản code Apps Script **đang được triển khai** (deployment) có giống code trong trình soạn thảo hay không. Xem file 03.
- URL webhook đang đăng ký trong payOS.
- Tài khoản Google nào sở hữu spreadsheet và script.
- Gói Vercel đang dùng (Hobby hay Pro).
