# Backend 03 · Vercel Gateway `api/gw.js`

Một hàm Vercel duy nhất (`POST /api/gw`) đứng giữa trình duyệt và Apps Script. Lý do (QĐ1): Apps Script không thấy IP khách, không đặt được cookie HttpOnly cho domain website, không chạy được KDF mạnh, và URL Web App không nên lộ cho mọi chức năng.

## Biến môi trường Vercel (nhập trong Vercel → Settings → Environment Variables, KHÔNG ghi vào repo)

| Biến | Bắt buộc | Ghi chú |
|---|---|---|
| `GAS_URL` | ✓ | URL `/exec` của deployment Apps Script tương ứng môi trường |
| `GATEWAY_SECRET` | ✓ | Chuỗi ngẫu nhiên ≥ 32 byte; **trùng** Script Property `GATEWAY_SECRET` của cùng môi trường |
| `IP_HASH_SALT` | ✓ | Chuỗi ngẫu nhiên riêng của Vercel (Apps Script không cần biết) |
| `SITE_URL` | ✓ | Origin hợp lệ, ví dụ `https://otinhsheet.vercel.app` |
| `ALLOWED_ORIGINS` | | Thêm origin, phân cách dấu phẩy (domain riêng sau này) |

`VERCEL_URL`, `VERCEL_BRANCH_URL` (biến hệ thống) tự được chấp nhận để Preview chạy được. Thiếu biến bắt buộc → Gateway trả `503 NOT_READY` và form mua tự quay về luồng cũ.

## Xử lý một yêu cầu

1. Chỉ `POST`, thân ≤ 32 KB, JSON `{action, data}`.
2. Kiểm tra `Origin` (hoặc `Sec-Fetch-Site: same-origin`) thuộc danh sách cho phép → không thì 403.
3. `action` phải nằm trong allowlist (`ACTIONS`); `auth.salt` là nội bộ, trình duyệt không gọi được.
4. `ip_hash = HMAC(IP_HASH_SALT, "ip|" + IP)` lấy IP **chỉ từ header của Vercel** (`x-real-ip` / `x-vercel-forwarded-for`), không tin `body`; `ua_hash` tương tự.
5. Giới hạn tần suất theo `ip_hash`: 120 yêu cầu/phút; nhóm xác thực (`auth.login`, `aff.register`, `auth.requestReset`, `auth.reset`, `auth.changePassword`) 20/phút. Bộ đếm nằm trong bộ nhớ của từng instance (giảm thiểu, không phải chặn tuyệt đối); có thể bật thêm Vercel Firewall khi cần.
6. Mật khẩu: kiểm tra độ dài/khớp, chạy scrypt, chỉ gửi `password_key` + `salt` cho Apps Script.
7. Ký gói tin: `sig = HMAC_SHA256(GATEWAY_SECRET, [v, action, ts, nonce, ip_hash, ua_hash, click_id, token, body].join("\n"))`. Apps Script kiểm chữ ký, `|now − ts| ≤ 5 phút`, nonce chưa dùng trong 10 phút.
8. `token` lấy từ cookie phiên; `click_id` chỉ gắn khi `order.create`.
9. Phản hồi: bỏ `session_token` khỏi JSON, đặt cookie.

## Cookie

| Tên | Thuộc tính | Dùng cho |
|---|---|---|
| `__Host-ot_sess` | HttpOnly, Secure, SameSite=Strict, Path=/, 7 ngày | Phiên đăng nhập (Apps Script lưu `sha256(token)`) |
| `__Host-ot_ref` | HttpOnly, Secure, SameSite=Strict, `COOKIE_DAYS` | `click_id` giới thiệu |
| `ot_role` | không HttpOnly, SameSite=Lax | Gợi ý giao diện (đổi nút menu); không cấp quyền |

Trên `http://localhost` (dev) tên cookie bỏ tiền tố `__Host-` và không có `Secure`.

## Gói Vercel

Dự án đang ở gói **Hobby**. Điều khoản Vercel quy định Hobby chỉ dành cho mục đích **phi thương mại**; một cửa hàng bán hàng thu tiền thuộc diện thương mại nên cần gói **Pro** (khoảng 20 USD/người/tháng, giá có thể thay đổi — kiểm tra trang giá Vercel). Việc nâng cấp là quyết định của chủ shop; mã nguồn không phụ thuộc tính năng Pro. Không dùng VPS Windows Server 2012 R2 làm Gateway Production.
