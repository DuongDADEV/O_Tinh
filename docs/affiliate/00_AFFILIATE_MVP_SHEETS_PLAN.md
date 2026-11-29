# Kế hoạch Affiliate MVP · Google Sheets + Apps Script

Ngày: 29/11/2026 · Trạng thái: **BẢN KẾ HOẠCH, CHỜ DUYỆT**. Chưa có thay đổi nào về code, sheet, Apps Script, payOS hay website.

Ký hiệu: **[QĐ]** = quyết định cần chủ shop duyệt · **[GH]** = giới hạn kỹ thuật đã kiểm tra.

---

## 1. Kiến trúc hiện tại (đã khảo sát)

```
Trình duyệt ── trang tĩnh ──► Vercel (otinhsheet.vercel.app, nhánh main, chỉ dist/)
     │
     └─ POST JSON (text/plain) ─► Apps Script Web App "Payment Template" (/exec …u1bMVlXeQ, chạy bằng tài khoản chủ shop)
                                     ├─ handleCreateOrder → sheet "Đơn hàng" → payOS tạo link
                                     ├─ handleWebhook     ← payOS (webhook trỏ cùng /exec)
                                     ├─ handleSendMail    ← backend MySQL thử nghiệm (ký HMAC)
                                     └─ sendDelivery → MailApp (Gmail)
Spreadsheet "Dsach KH mua Template final": 2 tab "Đơn hàng", "Kho sản phẩm". Không có vùng bảo vệ.
```

| Thành phần | Trạng thái |
|---|---|
| Website | HTML/JS thuần, `scripts/build.mjs` sinh trang từ `data/products.json`. `app.js` gửi form `/mua/*` tới `orderEndpoint`. |
| Apps Script đang chạy | = `apps-script/Code.gs` trên nhánh `phase1/mysql-prisma` (có `handleSendMail`). **`main` còn bản cũ thiếu 30 dòng này.** |
| Giá và trạng thái | Nằm ở 2 nơi: `products.json` (hiển thị) và "Kho sản phẩm" (thu tiền). Chưa có kiểm tra tự động. |
| MySQL + Prisma (18 bảng) | Nhánh `phase1/mysql-prisma`, có `api/` Vercel đã kiểm thử. **Giữ nguyên, không gộp vào main** trong MVP này. |
| Dữ liệu thật | 7 đơn cũ (đều là đơn thử). 1 đơn thật 69.000đ chỉ nằm trong MySQL local. |

---

## 2. Các giới hạn quyết định kiến trúc

| # | Giới hạn | Hệ quả |
|---|---|---|
| GH1 | Apps Script **không cho biết IP** người gọi và không đọc được header | Không tự tính được `ip_hash`, nên yêu cầu "cảnh báo nhiều đơn cùng IP" **không làm được nếu chỉ dùng Apps Script** |
| GH2 | Apps Script **không đặt được cookie** trên domain website (khác domain, không trả header) | Token đăng nhập phải lưu trong trình duyệt (sessionStorage). Bị lộ nếu website dính lỗi XSS. |
| GH3 | Apps Script **luôn trả HTTP 200**, không trả được 5xx | Khi xử lý webhook lỗi, payOS tưởng thành công và không gửi lại. Cần job đối soát định kỳ (mục 9). |
| GH4 | Không có transaction, không có khoá ngoại | Thứ tự ghi phải được thiết kế để chạy lại an toàn (idempotent). Cần đối soát. |
| GH5 | Không có thư viện băm mật khẩu chậm (bcrypt/argon2), không có AES | Băm mật khẩu bằng PBKDF2 tự cài trên HMAC. Số tài khoản ngân hàng không mã hoá được bằng hàm có sẵn. |
| GH6 | Gmail cá nhân: khoảng 100 người nhận/ngày, dùng chung cho thư giao file | Hạn chế thư tự động cho CTV |
| GH7 | Mỗi lần gọi Apps Script mất khoảng 1–3 giây, tối đa 30 lượt chạy đồng thời | Dashboard phải gộp dữ liệu vào ít lần gọi |

### [QĐ1] Cổng trung gian mỏng trên Vercel (khuyến nghị)

Thêm **một** Vercel Function `api/gw.js` (khoảng 80 dòng, **không chứa nghiệp vụ**) đứng giữa trình duyệt và Apps Script:

```
Trình duyệt ──(cùng domain, cookie HttpOnly)──► /api/gw ──(ký HMAC: action, body, ip_hash, ts)──► Apps Script /exec
```

- Giải quyết GH1: tính `ip_hash` = SHA-256(muối, IP) trên Vercel, ký kèm gói tin. Apps Script chỉ tin `ip_hash` khi chữ ký đúng.
- Giải quyết GH2: token đăng nhập nằm trong cookie `HttpOnly; Secure; SameSite=Strict` của domain website. JavaScript không đọc được.
- Thêm giới hạn tần suất sớm (đăng nhập, click, tạo đơn) và kiểm tra `Origin` để chống CSRF.
- Webhook payOS và luồng tạo đơn hiện tại **không đi qua cổng**, nên giữ nguyên.

Nếu **không** dùng cổng: bỏ cảnh báo IP (chỉ còn cảnh báo theo email/SĐT), token lưu `sessionStorage`, chấp nhận rủi ro GH2.

---

## 3. Phương án tích hợp với backend hiện tại

1. **Nhánh làm việc:** `affiliate/sheets-mvp` tách từ `main`. Bước đầu đồng bộ `apps-script/Code.gs` của `main` với bản đang chạy (thêm `handleSendMail`), để repo khớp production. Nhánh `phase1/mysql-prisma` để riêng, không gộp.
2. **Cùng spreadsheet, cùng project Apps Script** [QĐ2]: thêm tab mới vào "Dsach KH mua Template final", dùng `getActive()` như hiện nay, không phải cấp lại quyền. Tab cũ "Đơn hàng", "Kho sản phẩm" được **đóng băng (chỉ đọc)** sau khi chuyển.
3. **Giữ tương thích ngược** trong `doPost`:
   - có `action` → API mới
   - có `payload` + `sig` → gửi mail (như hiện tại)
   - có `data` + `signature` → webhook payOS (giữ nguyên chữ ký)
   - còn lại → tạo đơn kiểu cũ (`code, name, email, phone, promo`) + `ref` mới
4. **Repository Pattern trong Apps Script:**
   ```
   api (router, xác thực, phân quyền)
     → services (orders, payos, affiliate, commissions, payouts, risk, auth, admin, reports)
       → repositories (giao diện chung: findById, findOne, list, insert, update)
         → SheetsTable (đọc/ghi tab theo tên cột, không theo số dòng)
   ```
   Services viết bằng JavaScript thuần, không gọi trực tiếp `SpreadsheetApp`. Như vậy chạy được cả trong Apps Script lẫn Node (kiểm thử), và sau này dùng lại với repository Prisma.
5. **Mã nguồn nhiều file, triển khai một file** [QĐ3]: viết trong `apps-script/src/*.js`, script `npm run gas:build` ghép thành `apps-script/dist/Code.gs` để chủ shop dán và triển khai như hiện nay. (Phương án khác: `clasp`, cần chủ shop tự đăng nhập Google.)

---

## 4. Thiết kế 16 tab Google Sheets

Quy ước chung:
- **Hàng 1 là tiêu đề.** Tên cột snake_case **trùng tên cột MySQL**. Code đọc theo **tên cột**, không theo vị trí.
- **ID:** số nguyên tăng dần cho từng tab, cấp trong `LockService` từ bộ đếm ở Script Properties (`SEQ_<tab>`). Tương thích `INT AUTO_INCREMENT` của Prisma. **`products` và `combos` dùng chung một bộ đếm**, vì ở MySQL chúng là cùng bảng `products`. **Không dùng số dòng làm ID.**
- **Thời gian:** chuỗi ISO 8601 UTC (`2026-11-29T04:16:55.696Z`), cột định dạng văn bản, tránh Sheets tự đổi múi giờ.
- **Tiền:** số nguyên VNĐ. **Tỷ lệ:** số thập phân (`0.35`). **Boolean:** `TRUE`/`FALSE`. **JSON:** chuỗi (tối đa 50.000 ký tự/ô).
- **Chống chèn công thức:** cột chữ do người dùng nhập định dạng `@`. Giá trị bắt đầu bằng `= + - @` được thêm `'` phía trước.
- **Tra cứu:** `createTextFinder(giá trị).matchEntireCell(true)` trên đúng cột khoá, rồi **kiểm tra lại ID trong dòng tìm được** (phòng trường hợp ai đó sắp xếp lại sheet). Bảng nhỏ đọc ít ghi (`products`, `combos`, `combo_items`, `settings`) được cache toàn bảng trong `CacheService` 10 phút, xoá cache khi admin sửa.
- **Không xoá dòng** ở các bảng giao dịch, chỉ đổi trạng thái. Mọi thao tác ghi đều nằm trong `LockService.getScriptLock()`.

| # | Tab | Cột (kiểu) | Khoá chính / duy nhất | Quan hệ | Quy tắc ghi | Tương ứng Prisma |
|---|---|---|---|---|---|---|
| 1 | `users` | id (int), email (text), password_hash (text `pbkdf2_sha256$iter$salt$hash`), role (`admin`/`affiliate`), status (`active`/`locked`), last_login_at, created_at, updated_at | id; **email duy nhất** (chữ thường) | 1–1 `affiliate_profiles`; 1–n `user_sessions` | Tạo khi đăng ký CTV hoặc chạy `setupAdmin()`. Khoá thì thu hồi mọi phiên. | `users` (giống hệt) |
| 2 | `affiliate_profiles` | id, user_id, affiliate_code (6–10 ký tự A–Z2–9), full_name, email, phone (`0xxxxxxxxx`), bank_name, bank_account, bank_account_last4, bank_owner, rate_single_override, rate_combo_override, status (`pending`/`approved`/`locked`/`rejected`), approved_at, approved_by_id, created_at, updated_at | id; **user_id**, **affiliate_code** duy nhất | → users; 1–n clicks, orders, commissions, payouts, risk_alerts | Tạo cùng `users` trong một lần khoá. CTV chỉ sửa được thông tin ngân hàng. Mọi thay đổi trạng thái/tỷ lệ ghi `audit_logs`. | `affiliates` (`bank_account` ↔ `bank_account_enc`, xem QĐ6) |
| 3 | `products` | id, product_code, slug, name, product_type=`single`, price, original_price, status (`draft`/`selling`/`coming_soon`/`hidden`), delivery_url, commission_rate_override, created_at, updated_at | id; **product_code**, **slug** | 1–n `combo_items`, `orders` | Khởi tạo từ "Kho sản phẩm" + `products.json`. Admin sửa được status, giá gạch, tỷ lệ riêng. **Giá bán chỉ đổi qua quy trình đồng bộ** (mục 7). | `products` (single) |
| 4 | `combos` | như `products`, product_type=`combo`, không có delivery_url | như trên, chung bộ đếm ID | 1–n `combo_items` | Như trên | `products` (combo) |
| 5 | `combo_items` | combo_id, product_id, position (int, thứ tự nút trong email) | (combo_id, product_id) | → combos, products | Chỉ chứa mẫu lẻ. Sửa thì làm lại cả nhóm trong một lần khoá. | `bundle_items` (bỏ `position`) |
| 6 | `orders` | id, order_code (14 số, lưu dạng văn bản), product_id, product_code, product_name, product_type, unit_price, subtotal, discount_amount, total_amount, buyer_name, buyer_email, buyer_phone, marketing_opt_in, payment_status, order_status, affiliate_id, affiliate_click_id, attribution_type (`none`/`external_referral`/`self_purchase`), match_email, match_phone, commission_rate_snapshot, ip_hash, is_test, source (`web`/`legacy_sheet`), payment_link_id, transaction_reference, counter_account_masked, paid_at, delivered_at, delivery_attempts, delivery_locked_at, last_error, created_at, updated_at | id; **order_code** duy nhất | → products/combos, affiliate_profiles, affiliate_clicks; 1–1 commission | Tạo ở `order.create`. Chỉ webhook, đối soát và admin (hoàn tiền) được đổi trạng thái. **`commission_rate_snapshot` ghi một lần, không có API sửa.** | `orders` + `order_items` + `customers` + một phần `payments` |
| 7 | `affiliate_clicks` | id, click_id (26 ký tự ngẫu nhiên), affiliate_id, landing_page, product_code, referrer, ip_hash, ua_hash, clicked_at | id; **click_id** | → affiliate_profiles | Chỉ thêm, không sửa. Gộp click trùng: cùng CTV + cùng `ip_hash` + cùng trang trong 30 phút thì không ghi thêm. | `affiliate_clicks` |
| 8 | `commissions` | id, affiliate_id, order_id, attribution_type, order_amount, commission_rate, commission_amount, status (`pending`/`approved`/`paid`/`reversed`), available_at, payout_id, created_at, approved_at, paid_at, reversed_at, reversal_reason | id; **order_id duy nhất** (mỗi đơn đúng 1 hoa hồng) | → affiliate_profiles, orders, payouts | Chỉ webhook/đối soát tạo. Chỉ cron (duyệt) và admin (đảo, chi trả) đổi trạng thái. | `commissions` |
| 9 | `commission_adjustments` | id, commission_id, refund_id, amount (âm), reason, payout_id, created_at | id; **refund_id duy nhất** | → commissions, refunds, payouts | Tạo khi hoàn tiền một đơn mà hoa hồng đã chi | `commission_adjustments` |
| 10 | `payouts` | id, payout_code (`PO-YYYYMM-0001`), affiliate_id, amount, tax_withheld, bank_name, bank_account, bank_owner (ảnh chụp lúc chi), status (`draft`/`approved`/`paid`/`cancelled`), transaction_reference, note, created_by_id, created_at, paid_at | id; **payout_code** | → affiliate_profiles, users | Chỉ admin tạo/duyệt/đánh dấu đã chi. **Không tự động chuyển tiền.** | `payouts` |
| 11 | `risk_alerts` | id, dedupe_key (`affiliate_id|rule|ip_hash|ngày`), affiliate_id, rule_code, ip_hash, window_date (ngày giờ VN), order_count, order_ids (JSON), status (`open`/`reviewed_ok`/`reviewed_suspicious`/`dismissed`), reviewed_by_id, reviewed_at, review_note, created_at, updated_at | id; **dedupe_key** | → affiliate_profiles, users | Cùng khoá thì cập nhật `order_count` thay vì tạo mới. Chỉ cảnh báo, không tự xử lý. | `risk_alerts` (`dedupe_key` là cột phụ) |
| 12 | `settings` | setting_key, setting_value, value_type, description, updated_by_id, updated_at | **setting_key** | → users | Chỉ admin sửa, có kiểm tra kiểu và ghi audit | `settings` |
| 13 | `audit_logs` | id, actor_user_id, action, entity, entity_id, before (JSON), after (JSON), ip_hash, created_at | id | → users | Chỉ thêm. Admin không có quyền sửa/xoá qua API. | `audit_logs` |
| 14 | `user_sessions` | id, user_id, token_hash (SHA-256), expires_at, revoked_at, ip_hash, created_at | id; **token_hash** | → users | Tạo khi đăng nhập, thu hồi khi đăng xuất/khoá/đổi mật khẩu. Cron xoá dòng hết hạn hơn 30 ngày (dữ liệu không quan trọng). | `user_sessions` |
| 15 | `payment_events` **[QĐ4: thêm]** | id, event_key (SHA-256 của paymentLinkId, reference, code), order_code, signature_valid, payload (JSON), result, received_at, processed_at | id; **event_key** | (order_code) | Chỉ thêm. Là khoá chống trùng webhook thay cho cột "đã gửi mail". | `payment_events` |
| 16 | `refunds` **[QĐ4: thêm]** | id, order_id, amount, reason, status (`requested`/`done`/`rejected`), bank_reference, created_by_id, created_at, done_at | id | → orders, users | Chỉ admin tạo. Là căn cứ để clawback. | `refunds` |

**Vì sao thêm 2 tab:** không có `payment_events` thì không chống trùng webhook theo giao dịch được (lỗi đã nêu ở docs/audit/06). Không có `refunds` thì `commission_adjustments.refund_id` không trỏ vào đâu.

**Khối lượng:** giới hạn 10 triệu ô/spreadsheet. `affiliate_clicks` tăng nhanh nhất, nên cron hằng tháng chuyển click quá 90 ngày sang spreadsheet lưu trữ riêng. Báo cáo dài hạn tính theo số liệu đã tổng hợp.

---

## 5. API (một URL `/exec`, phân biệt bằng `action`)

Gửi `POST` (text/plain) dạng `{ action, ...data }`, nhận `{ ok, data }` hoặc `{ ok:false, error, code }`. Nếu dùng cổng (QĐ1), trình duyệt gọi `/api/gw` cùng domain, cổng ký và chuyển tiếp.

| Nhóm | action | Quyền | Ghi chú |
|---|---|---|---|
| Công khai | `order.create` (và dạng cũ không có `action`) | ai cũng gọi | Thêm `ref: { click_id, code }` |
| | `aff.click` | ai cũng gọi | Trả `click_id`. Giới hạn tần suất. |
| | `aff.register` | ai cũng gọi | Tạo user + hồ sơ `pending` |
| | `auth.login`, `auth.logout` | | Giới hạn sai mật khẩu |
| | `auth.requestReset`, `auth.reset` | | Đặt lại mật khẩu qua email (tốn hạn mức Gmail) |
| CTV | `ctv.dashboard` | affiliate (đã duyệt) | **Một lần gọi** trả: tổng quan, link, 20 đơn và hoa hồng gần nhất |
| | `ctv.orders`, `ctv.commissions`, `ctv.payouts`, `ctv.clicks` | | Phân trang. Luôn lọc theo `affiliate_id` **lấy từ phiên**, không từ tham số. |
| | `ctv.updateBank`, `auth.changePassword` | | Ghi audit |
| Admin | `admin.dashboard` | admin | Một lần gọi cho trang tổng quan |
| | `admin.affiliates.list/get/approve/reject/lock/unlock/setRates` | | Ghi audit |
| | `admin.products.list/update`, `admin.combos.update` | | Sửa status, giá gạch, tỷ lệ riêng |
| | `admin.orders.list/get/resendMail/refund` | | `refund` tạo `refunds` + đảo/clawback hoa hồng |
| | `admin.commissions.list/reverse` | | |
| | `admin.payouts.preview/create/approve/markPaid/cancel` | | |
| | `admin.reports.summary` | | Tách `external_referral` / `self_purchase` |
| | `admin.risk.list/review` | | |
| | `admin.settings.get/update`, `admin.audit.list` | | |
| Hệ thống | webhook payOS, `sendMail` (giữ nguyên nhận dạng) | chữ ký | |
| Cron (trigger thời gian) | `reconcilePendingOrders` (15 phút), `approveDueCommissions`, `expirePendingOrders`, `riskScan`, `purgeSessions` (hằng ngày), `archiveClicks` (hằng tháng) | chạy nội bộ | |

---

## 6. Đăng ký và đăng nhập

**Đăng ký CTV** (`/ctv/dang-ky/`):
1. Form gồm họ tên, email, SĐT, mật khẩu (≥ 10 ký tự) và ô đồng ý Điều khoản CTV.
2. `aff.register` kiểm tra dữ liệu, giới hạn tần suất (theo email và theo IP nếu có cổng). Trong một lần khoá: tạo `users` (affiliate, active) + `affiliate_profiles` (`pending`, sinh `affiliate_code` không trùng), ghi `audit_logs`.
3. Trả "Đã nhận đăng ký, chờ duyệt". **Không gửi mail tự động** khi đăng ký (tiết kiệm hạn mức Gmail). Chỉ gửi **1 thư** khi admin duyệt.

**Đăng nhập:**
1. `auth.login(email, password)`: nếu email sai mật khẩu 5 lần trong 15 phút thì khoá 15 phút (đếm trong `CacheService`). Có cổng thì thêm giới hạn theo IP. Thông báo lỗi chung "Email hoặc mật khẩu không đúng".
2. Kiểm tra mật khẩu: `PBKDF2-HMAC-SHA256(mật khẩu + PASSWORD_PEPPER, muối 16 byte, N vòng)`. **N chốt bằng đo thực tế** (dự kiến 2.000–5.000 vòng, mục tiêu dưới 1 giây trên Apps Script). `PASSWORD_PEPPER` nằm trong Script Properties.
3. Tạo token ngẫu nhiên (ghép 2 UUID v4 của `Utilities.getUuid`, khoảng 244 bit). Lưu `SHA-256(token)` vào `user_sessions`, hạn 7 ngày.
4. Trả token. Có cổng thì cổng đặt cookie HttpOnly. Không có cổng thì lưu `sessionStorage`.

**Mỗi yêu cầu:** băm token → tra `user_sessions` → kiểm tra hạn, thu hồi, `users.status=active`, đúng vai trò. Thêm `affiliate_profiles.status=approved` cho thao tác CTV (`pending` chỉ xem được trang "đang chờ duyệt").

**Admin đầu tiên:** chủ shop đặt `ADMIN_EMAIL` và `ADMIN_INITIAL_PASSWORD` trong Script Properties, chạy `setupAdmin()` trong trình soạn thảo, đăng nhập rồi đổi mật khẩu. Sau đó xoá `ADMIN_INITIAL_PASSWORD`.

---

## 7. Admin Dashboard (`/admin/`, noindex, `robots.txt` chặn)

| Trang | Nội dung | Thao tác |
|---|---|---|
| Tổng quan | Doanh thu, số đơn, hoa hồng chờ/được duyệt/đã chi, cảnh báo mở, CTV chờ duyệt. **Tách** đơn giới thiệu và đơn tự mua. | — |
| CTV | Danh sách, lọc theo trạng thái, chi tiết (đơn, hoa hồng, chi trả, cảnh báo) | Duyệt / từ chối (kèm lý do) / khoá / mở / đặt tỷ lệ riêng |
| Sản phẩm & combo | Mã, giá, giá gạch, trạng thái, tỷ lệ riêng, thành phần combo | Đổi trạng thái, giá gạch, tỷ lệ. **Giá bán:** hiển thị cảnh báo lệch với `products.json`. Đổi giá cần chạy đồng bộ + build lại website (tránh lặp lại sự cố OT04). |
| Đơn hàng | Lọc theo trạng thái, CTV, loại attribution, đơn thử | Gửi lại mail, ghi nhận hoàn tiền |
| Hoa hồng | Lọc theo trạng thái, CTV | Đảo hoa hồng (kèm lý do) |
| Chi trả | Xem trước kỳ chi (ngày `PAYOUT_DAY`, số dư ≥ `MIN_PAYOUT`) | Tạo nháp → duyệt → nhập mã giao dịch ngân hàng → đã chi / huỷ |
| Báo cáo | Theo tháng, CTV, sản phẩm: đơn, doanh thu, hoa hồng, chia 2 nguồn, khách bên ngoài mới | Xuất CSV |
| Cảnh báo | Danh sách `risk_alerts` kèm đơn liên quan | Đánh dấu kết quả kiểm tra + ghi chú |
| Cấu hình | 8 mục `settings` (bật/tắt Affiliate, tỷ lệ, cookie, thời gian giữ, ngưỡng chi, ngày chi, ngưỡng cảnh báo) | Sửa, có kiểm tra kiểu |
| Nhật ký | `audit_logs`, lọc theo người, đối tượng | Chỉ xem |

---

## 8. Affiliate Dashboard (`/ctv/`, noindex)

| Trang | Nội dung |
|---|---|
| Tổng quan | Click, đơn **giới thiệu**, đơn **tự mua** (tách riêng), doanh thu giới thiệu, hoa hồng chờ/được duyệt/đã chi, số dư dự kiến kỳ tới |
| Link giới thiệu | Mã CTV, link trang chủ và từng sản phẩm (`?ref=MA`), nút sao chép |
| Lượt click | Theo ngày, theo trang |
| Đơn hàng | Mã đơn (che một phần), sản phẩm, số tiền, ngày, trạng thái, loại. **Không có** tên, email, SĐT khách. |
| Hoa hồng | Số tiền, tỷ lệ đã chốt, trạng thái, ngày được duyệt dự kiến |
| Chi trả | Kỳ chi, số tiền, trạng thái, mã giao dịch |
| Tài khoản | Thông tin nhận tiền (chỉ hiện 4 số cuối), đổi mật khẩu |

Giao diện dùng cùng hệ màu, phông, viền và bóng của website. Bảng chuyển thành thẻ trên điện thoại.

---

## 9. Luồng payOS và hoa hồng

```
Khách bấm link ?ref=MA
 → app.js gọi aff.click → nhận click_id → lưu trình duyệt (localStorage, hạn COOKIE_DAYS)
 → form /mua gửi order.create kèm ref { click_id, code }
     Apps Script (khoá):
       giá từ tab products/combos (không tin trình duyệt)
       xác định CTV: click_id hợp lệ, còn hạn COOKIE_DAYS, CTV approved và AFFILIATE_ENABLED=true
       attribution: email/SĐT trùng CTV → self_purchase, ngược lại → external_referral; không có CTV → none
       tỷ lệ chốt: override CTV (lẻ/combo) → override sản phẩm → mặc định (PRODUCT/COMBO_COMMISSION)
       ghi orders (pending) → gọi payOS tạo link (giữ nguyên chữ ký hiện tại)
 → khách trả tiền
 → payOS webhook → Apps Script (khoá):
       sai chữ ký → ghi payment_events (signature_valid=FALSE), bỏ qua
       event_key đã có → trùng, bỏ qua (nếu đơn paid mà chưa giao thì thử giao lại)
       tìm đơn theo order_code (tab orders, không có thì tìm "Đơn hàng" cũ)
       số tiền lệch → ghi lý do, không paid, không hoa hồng
       đúng → orders: paid, transaction_reference, paid_at
            → có CTV và chưa có hoa hồng cho đơn → commissions (pending, available_at = paid_at + COMMISSION_HOLD_DAYS)
            → kiểm tra rủi ro (nếu có ip_hash) → risk_alerts
     (nhả khoá) → giao file: khoá giao (delivery_locked_at), gửi MailApp, ghi delivered_at
 → cron 15 phút: đơn pending trong 24 giờ → hỏi payOS GET payment-requests → PAID thì xử lý như webhook (bù GH3)
 → cron hằng ngày: hoa hồng pending quá available_at và đơn chưa hoàn → approved
 → admin chi trả theo kỳ (thủ công) → paid
 → hoàn tiền: refunds → hoa hồng chưa chi → reversed; đã chi → commission_adjustments (âm), trừ kỳ sau
```

Các thứ **không bao giờ** tạo hoa hồng: đơn chưa paid, đơn lệch tiền, đơn `is_test`, đơn tạo khi `AFFILIATE_ENABLED=false`.

---

## 10. Bảo mật

| Yêu cầu | Cách làm |
|---|---|
| Sheets không công khai | Kiểm tra chia sẻ: chỉ chủ shop. Bảo vệ toàn bộ tab mới (Data → Protect, chỉ chủ shop sửa). Bật xác minh 2 bước cho tài khoản Google. |
| Frontend không chạm database | Mọi dữ liệu qua Apps Script, chỉ trả trường được phép |
| Không có bí mật ở frontend | Bí mật nằm trong Script Properties (payOS, `MAIL_SHARED_SECRET`, `PASSWORD_PEPPER`, `GATEWAY_SECRET`) và Vercel Env (`GATEWAY_SECRET`, `IP_HASH_SALT`) |
| Phân quyền ở backend | Router kiểm tra vai trò trước khi gọi service. CTV chỉ thấy `affiliate_id` của phiên. |
| Phiên | Token ngẫu nhiên, chỉ lưu bản băm, hạn 7 ngày, thu hồi khi khoá/đổi mật khẩu. Cookie HttpOnly (nếu có cổng). |
| Chống brute force | Đếm sai theo email (và IP nếu có cổng) trong CacheService, khoá tạm, thông báo lỗi chung |
| payOS | Giữ cách xác thực chữ ký hiện tại, so số tiền, chống trùng theo `payment_events` + kiểm tra `commissions.order_id` |
| Ghi đồng thời | Mọi thao tác ghi trong `LockService`. Thứ tự ghi cho phép chạy lại an toàn. |
| Audit | Mọi thao tác admin liên quan tiền, trạng thái CTV, tỷ lệ, cấu hình |
| Dữ liệu khách | API CTV không trả tên, email, SĐT. Mã đơn che một phần. |
| Chèn công thức, XSS | Làm sạch ô Sheets. Dashboard chỉ dùng `textContent`, không `innerHTML` với dữ liệu người dùng. Thêm CSP cho `/ctv`, `/admin`. |
| Thông tin ngân hàng **[QĐ6]** | MVP: lưu chữ thường trong tab đã bảo vệ, giao diện chỉ hiện 4 số cuối. Nâng cao: mã hoá AES bằng thư viện JS thuần (thêm khoảng 300 dòng). |
| Pháp lý | Sửa Chính sách bảo mật (lưu trình duyệt/cookie, dữ liệu CTV). Viết Điều khoản CTV (tự mua được hoa hồng, thời gian giữ, chi trả, thuế). |

---

## 11. Kiểm thử

1. **Node + Apps Script giả** (mở rộng cách đã làm ở `tests/apps-script-mail.test.mjs`): chạy đúng file `dist/Code.gs` trong `vm` với `SpreadsheetApp`, `LockService`, `CacheService`, `Utilities`, `MailApp`, `UrlFetchApp` giả, sheet lưu trong bộ nhớ. Không cần mạng.
2. **Danh sách tình huống bắt buộc** (mỗi tình huống là một test):
   - Đơn không ref; ref hợp lệ; ref hết hạn; CTV bị khoá; `AFFILIATE_ENABLED=false`.
   - Đơn tự mua (email trùng, SĐT trùng) vẫn có hoa hồng, tách đúng loại.
   - Webhook trùng lần lượt và đồng thời → 1 hoa hồng, 1 thư. Sai chữ ký. Lệch tiền. Đơn lạ.
   - Đổi tỷ lệ sau khi tạo đơn → hoa hồng dùng tỷ lệ đã chốt.
   - Hết thời gian giữ → approved. Hoàn tiền trước và sau khi chi → reversed / clawback.
   - Kỳ chi: dưới ngưỡng thì không tạo, số âm chuyển kỳ sau.
   - CTV A không đọc được dữ liệu CTV B. CTV không gọi được API admin. Token hết hạn hoặc bị thu hồi.
   - Sai mật khẩu 5 lần → khoá tạm.
   - Cảnh báo IP: 3 đơn cùng ngày → 1 cảnh báo, đơn thứ 4 cập nhật chứ không tạo mới.
   - Luồng tạo đơn cũ (không `action`) và `sendMail` vẫn chạy như trước.
3. **Staging:** File → Tạo bản sao spreadsheet (bản sao có cả script), triển khai Web App riêng, Script Properties riêng (mail chế độ thử). Chạy kịch bản thử bằng webhook giả có chữ ký. Không đụng webhook production.
4. **Bản Preview Vercel** trỏ dashboard vào URL staging để chủ shop duyệt giao diện (desktop + điện thoại).
5. **Thử thật** trước khi mở: 1 CTV thử, 1 đơn qua link CTV trên kênh thật. Sau đó chủ shop hoàn tiền thủ công để thử clawback.

---

## 12. Chuyển sang MySQL sau này

| Tab | Bảng Prisma | Cách chuyển |
|---|---|---|
| users, user_sessions | users, user_sessions | Giữ ID. Không chuyển phiên, người dùng đăng nhập lại. |
| affiliate_profiles | affiliates | Giữ ID. `bank_account` được mã hoá khi nhập. |
| products + combos | products | Giữ ID (chung bộ đếm nên không trùng) |
| combo_items | bundle_items | Bỏ `position` (hoặc thêm cột nếu cần) |
| orders | customers + orders + order_items + payments | Gộp khách theo email. Mỗi đơn tạo 1 `order_items` và 1 `payments`. |
| affiliate_clicks, commissions, commission_adjustments, payouts, risk_alerts, payment_events, refunds, settings, audit_logs | cùng tên | Chép thẳng (đổi chuỗi ISO sang DATETIME, `TRUE/FALSE` sang 0/1) |

Quy trình: đóng băng ghi (`AFFILIATE_ENABLED=false` + bảo trì ngắn) → xuất (script đọc Sheets) → nhập Prisma trong transaction, chạy thử trước → đối soát số dòng, tổng tiền, tổng hoa hồng theo CTV → đặt `AUTO_INCREMENT` lớn hơn ID lớn nhất → chuyển API sang Node dùng lại **cùng services** với repository Prisma → giữ Sheets chỉ đọc 30 ngày.

Thay đổi schema MySQL cần làm lúc đó (không làm bây giờ): `risk_alerts.dedupe_key` (tuỳ chọn), `bundle_items.position` (tuỳ chọn).

---

## 13. Rủi ro và giới hạn khi dùng Google Sheets

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Không có transaction, ghi dở khi lỗi | Cao | Thứ tự ghi idempotent, `payment_events`, đối soát 15 phút, kiểm tra `commissions.order_id` trước khi tạo |
| Webhook lỗi nhưng payOS tưởng thành công (GH3) | Cao | Cron đối soát với payOS |
| Không có IP (GH1) | Trung bình | Cổng Vercel (QĐ1) |
| Token lưu trình duyệt (GH2) | Trung bình | Cổng Vercel. Nếu không có: CSP chặt, token ngắn hạn. |
| Sửa tay trên Sheets bỏ qua kiểm tra và audit | Cao | Bảo vệ tab, chỉ sửa qua dashboard, lịch sử phiên bản của Google |
| Chậm khi dữ liệu lớn (vài chục nghìn dòng) | Trung bình | Cache, TextFinder, lưu trữ click cũ, gộp lời gọi dashboard |
| LockService nghẽn khi nhiều người cùng lúc | Thấp ở quy mô hiện tại | Giữ đoạn khoá ngắn, không gọi mạng trong khoá |
| Hạn mức Gmail 100/ngày | Trung bình | Ít thư tự động. Nâng Google Workspace khi cần. |
| Mật khẩu: PBKDF2 ít vòng hơn chuẩn | Trung bình | Pepper + giới hạn đăng nhập + mật khẩu ≥ 10 ký tự |
| Thông tin ngân hàng không mã hoá (QĐ6) | Trung bình | Tab được bảo vệ, xác minh 2 bước, che số |
| Giá lệch giữa `products.json` và Sheets | Cao | Kiểm tra đồng bộ khi build và trên dashboard |
| Mất tài khoản Google = mất toàn bộ hệ thống | Cao | Xác minh 2 bước. Sao lưu spreadsheet hằng tuần (trigger tạo bản sao). Code luôn có trên GitHub. |
| Gói Hobby của Vercel không cho mục đích thương mại | Trung bình | Chủ shop cân nhắc gói Pro |

---

## 14. Các giai đoạn và tiêu chí nghiệm thu

| GĐ | Nội dung | Nghiệm thu |
|---|---|---|
| **A0** Chuẩn bị | Duyệt các QĐ. Đồng bộ `Code.gs` của `main` với bản đang chạy. Tạo nhánh `affiliate/sheets-mvp`. Chủ shop tạo spreadsheet staging (bản sao). Bật xác minh 2 bước, kiểm tra quyền chia sẻ. | Repo khớp production. Có staging chạy được luồng cũ. |
| **A1** Nền Apps Script | `apps-script/src/*` (router, repository, SheetsTable, bộ đếm ID), `gas:build`, bộ giả lập Apps Script cho Node, `setupSchema()` tạo 16 tab (chạy trên staging) | Test Node đạt. Staging có đủ 16 tab, đúng tiêu đề và định dạng. Luồng tạo đơn, webhook, sendMail cũ chạy y nguyên (test hồi quy). |
| **A2** Đơn hàng trên tab mới | Chuyển "Kho sản phẩm" sang `products/combos/combo_items` (kiểm tra khớp `products.json`). `order.create` và webhook dùng `orders` + `payment_events`. Cron đối soát. Admin vẫn thấy đơn. | Staging: tạo đơn → webhook giả → paid → giao 1 thư. Webhook trùng/đồng thời → 1 thư. Chuyển production có phương án lùi về phiên bản cũ. |
| **A3** Tài khoản & cổng | (QĐ1) `api/gw.js`. Đăng ký CTV, đăng nhập/đăng xuất, đặt lại mật khẩu, `setupAdmin()`, duyệt/từ chối CTV, audit | Đăng ký → pending → admin duyệt → đăng nhập được. Sai 5 lần thì khoá. Khoá CTV thì phiên bị thu hồi ngay. Cookie HttpOnly (nếu có cổng). |
| **A4** Giới thiệu & hoa hồng | `aff.click`, `?ref` trong `app.js`, attribution, chốt tỷ lệ, tạo hoa hồng, thời gian giữ, cron duyệt, cảnh báo IP | Toàn bộ tình huống mục 11.2 về affiliate đạt trên Node và staging |
| **A5** Dashboard CTV | Trang `/ctv/*` | Tách đơn giới thiệu/tự mua. Không lộ thông tin khách. Dùng tốt trên điện thoại. |
| **A6** Dashboard Admin | Trang `/admin/*`: CTV, sản phẩm, đơn, hoàn tiền/clawback, hoa hồng, chi trả, báo cáo, cảnh báo, cấu hình, nhật ký | Một kỳ chi thử trên staging đối soát khớp. Mọi thao tác tiền có audit. |
| **A7** Pháp lý & mở thử | Chính sách bảo mật, Điều khoản CTV, `AFFILIATE_ENABLED=true`, 3–5 CTV đầu tiên | Chủ shop duyệt văn bản. Đơn thật đầu tiên qua CTV có hoa hồng đúng. |
| **A8** (sau này) | Chuyển sang MySQL theo mục 12 | Đối soát khớp 100% |

## 15. Danh sách file dự kiến

**Tạo mới:**
- `apps-script/src/` gồm `00_config.js`, `01_util.js` (ID, thời gian, làm sạch, băm), `10_sheets_table.js`, `11_repositories.js`, `20_auth.js`, `21_catalog.js`, `22_orders.js`, `23_payos.js`, `24_affiliate.js`, `25_commissions.js`, `26_payouts.js`, `27_risk.js`, `28_admin.js`, `29_reports.js`, `30_router.js` (`doGet`/`doPost`), `40_triggers.js`, `50_setup_menu.js`
- `apps-script/appsscript.json` (V8, múi giờ Asia/Ho_Chi_Minh, quyền tối thiểu)
- `apps-script/build.mjs` → `apps-script/dist/Code.gs`
- `tests/gas/fake-google.mjs`, `tests/gas/*.test.mjs`
- `static/assets/ctv.js`, `static/assets/admin.js`, `static/assets/dashboard.css`
- `api/gw.js` (nếu duyệt QĐ1)
- `docs/affiliate/01…05` (nghiệp vụ, dữ liệu Sheets, API, luồng thanh toán, bảo mật)

**Sửa:**
- `scripts/build.mjs`: sinh trang `/ctv/*`, `/admin/*`, link "Cộng tác viên" ở chân trang, `robots.txt` chặn `/ctv` và `/admin`, nội dung Chính sách bảo mật, trang Điều khoản CTV
- `static/assets/app.js`: bắt `?ref`, gọi `aff.click`, gửi `ref` khi tạo đơn
- `site.config.json`: thêm `apiEndpoint`
- `apps-script/Code.gs` cũ được thay bằng `dist/Code.gs`
- `CLAUDE.md`: nguồn dữ liệu mới, quy trình thêm sản phẩm

**Không đụng tới:** `prisma/*`, `lib/*` và `api/orders.js`, `api/payos/*`, `api/health.js` (nhánh MySQL), webhook payOS, sheet "Đơn hàng" (chỉ đóng băng sau khi chuyển).

## 16. Quyết định cần chủ shop duyệt

| QĐ | Nội dung | Khuyến nghị |
|---|---|---|
| QĐ1 | Thêm cổng mỏng `api/gw.js` trên Vercel | **Có**: cần cho cảnh báo IP và cookie an toàn |
| QĐ2 | Dùng chung spreadsheet và project Apps Script hiện tại | **Có** |
| QĐ3 | Viết nhiều file, ghép thành 1 `Code.gs` để dán | **Có** (thay cho clasp) |
| QĐ4 | Thêm 2 tab `payment_events`, `refunds` (tổng 16) | **Có** |
| QĐ5 | Tab cũ "Đơn hàng", "Kho sản phẩm" đóng băng sau khi chuyển sang tab mới | **Có** |
| QĐ6 | Số tài khoản ngân hàng: MVP lưu thường + che, hay mã hoá AES ngay | MVP lưu thường, mã hoá khi chuyển MySQL |
| QĐ7 | Đăng nhập bằng mật khẩu (PBKDF2), không dùng link đăng nhập qua email | **Mật khẩu** (tiết kiệm hạn mức Gmail) |
| QĐ8 | Có tạo staging bằng bản sao spreadsheet | **Có**, bắt buộc trước A2 |

---

## Trạng thái thực hiện (cập nhật 29/11/2026)

| Giai đoạn | Trạng thái | Commit |
|---|---|---|
| A0 Đồng bộ Code.gs đang chạy, chặn `.env`/CSV | Xong | 87e9dd1 |
| A1–A4 Backend Apps Script v2 (16 tab, đơn, payOS, hoa hồng, chi trả, rủi ro, quản trị) | Xong, 28 kiểm thử | 0cfcec1 |
| A3 Vercel Gateway | Xong, 6 kiểm thử | 935a152 |
| A5–A6 Trang CTV/Admin, menu, `?ref`, đặt hàng qua Gateway có dự phòng | Xong, 7 kiểm thử site + chạy thử trình duyệt với Apps Script giả | 19839b5 |
| A7 Tài liệu, CLAUDE.md, hướng dẫn Staging/Production/quay lui | Xong | (commit này) |
| Staging thật (bản sao sheet, deployment riêng, Preview env) | **Chờ chủ shop** làm theo `docs/deployment/01_STAGING_SETUP.md` | — |
| Production | **Chưa**, cần nghiệm thu Staging + duyệt | — |

**Quyết định KDF (QĐ7) đã chốt khi làm:** scrypt chạy ở Gateway (Node), Apps Script chỉ lưu `HMAC(PASSWORD_PEPPER, key)`. Lý do và chi tiết: `docs/backend/01_BACKEND_ARCHITECTURE.md`, mục "Mật khẩu".
