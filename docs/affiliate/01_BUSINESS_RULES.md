# 01 · Quy tắc nghiệp vụ Affiliate (MVP trên Google Sheets)

Nguồn sự thật của các tham số là tab `settings` (sửa ở **Admin → Cấu hình**, mọi lần sửa ghi `audit_logs`). Giá trị mặc định khi khởi tạo:

| Khoá | Mặc định | Ý nghĩa |
|---|---|---|
| `AFFILIATE_ENABLED` | `false` | Tắt thì không ghi click, đơn mới không gắn CTV. Đăng ký/đăng nhập CTV vẫn chạy. |
| `PRODUCT_COMMISSION` | `0.35` | Hoa hồng mẫu lẻ (35%). |
| `COMBO_COMMISSION` | `0.40` | Hoa hồng combo (40%). |
| `COOKIE_DAYS` | `30` | Thời hạn cookie giới thiệu. |
| `COMMISSION_HOLD_DAYS` | `7` | Số ngày giữ trước khi duyệt. |
| `MIN_PAYOUT` | `100000` | Số dư tối thiểu để chi. |
| `PAYOUT_DAY` | `5` | Ngày chi hằng tháng (hiển thị, chi tay). |
| `RISK_SAME_IP_MAX_ORDERS` | `3` | Ngưỡng cảnh báo cùng IP. |
| `RISK_WINDOW_HOURS` | `24` | Cửa sổ thời gian của luật trên. |

## Vòng đời CTV

`pending` (vừa đăng ký) → `approved` (admin duyệt) ↔ `locked` (admin khoá, thu hồi mọi phiên) · `pending` → `rejected` (có lý do).
Chỉ CTV `approved` mới ghi được click và nhận đơn. Khoá CTV **không** tự huỷ hoa hồng đã có; admin đảo tay nếu cần.

## Gắn đơn cho CTV (attribution)

- Last click: cookie `__Host-ot_ref` giữ `click_id` của lần bấm link gần nhất, hết hạn sau `COOKIE_DAYS`.
- Tại `order.create`: không có cookie / quá hạn / CTV không còn `approved` → `none`.
- Email **hoặc** SĐT (đã chuẩn hoá) của khách trùng hồ sơ CTV → `self_purchase`; ngược lại → `external_referral`.
- **Đơn tự mua vẫn có hoa hồng** (đã chốt với chủ shop), nhưng luôn tách riêng trong báo cáo và Dashboard.
- Tỷ lệ được **chốt vào đơn** (`commission_rate_snapshot`) lúc tạo đơn. Ưu tiên: tỷ lệ riêng của CTV (lẻ/combo) → tỷ lệ riêng của sản phẩm → mặc định trong `settings`. Đổi cấu hình sau đó không ảnh hưởng đơn đã tạo.

## Hoa hồng

- Chỉ tạo khi đơn chuyển `paid` (webhook hoặc job đối soát), **tối đa 1 hoa hồng / đơn**.
- `commission_amount = round(total_amount × rate)`; `available_at = paid_at + COMMISSION_HOLD_DAYS`.
- Job hằng ngày chuyển `pending` → `approved` khi tới `available_at`.
- Admin có thể đảo (`reversed`) hoa hồng `pending`, hoặc `approved` chưa nằm trong kỳ chi, bắt buộc ghi lý do.

## Hoàn tiền và thu hồi (clawback)

- Admin ghi nhận ở **Đơn hàng → Ghi nhận hoàn tiền**: `requested` → `done` / `rejected`. Chỉ `done` mới ảnh hưởng hoa hồng.
- Hoàn toàn phần khi hoa hồng còn `pending` hoặc `approved` chưa chi → hoa hồng `reversed`.
- Các trường hợp khác (hoàn một phần, hoặc hoa hồng đã chi/đã vào kỳ chi) → tạo `commission_adjustments` âm, tỷ lệ theo số tiền hoàn, không vượt phần hoa hồng còn lại, **duy nhất theo `refund_id`** (bấm lại không trừ hai lần). Khoản âm được trừ ở kỳ chi kế tiếp.

## Chi trả

Xem trước → tạo **nháp** (khoá các hoa hồng `approved` + điều chỉnh vào `payout_id`) → **duyệt** → chủ shop chuyển khoản tay → **Đã chuyển khoản** (bắt buộc mã giao dịch) → hoa hồng `paid`. Huỷ kỳ chi ở bước nháp/duyệt sẽ nhả hoa hồng ra. CTV đủ điều kiện khi: `approved`, có đủ thông tin ngân hàng, số thực chi ≥ `MIN_PAYOUT`.

## Rủi ro

Luật `SAME_IP_MULTI_ORDER`: một CTV có ≥ `RISK_SAME_IP_MAX_ORDERS` đơn đã trả từ cùng `ip_hash` trong `RISK_WINDOW_HOURS` → một cảnh báo (`dedupe_key` theo CTV + luật + IP + ngày VN; lặp lại thì cập nhật số đơn, không tạo trùng). **Chỉ cảnh báo**: không tự khoá, không tự huỷ hoa hồng. IP dùng chung không phải bằng chứng gian lận.

## Quyền riêng tư

- CTV không bao giờ thấy họ tên/email/SĐT khách; mã đơn được che giữa (`1795…6645`).
- IP và User-Agent chỉ lưu dạng HMAC (`ip_hash`, `ua_hash`) do Gateway tính; Apps Script không thấy IP gốc.
- Số tài khoản ngân hàng CTV hiện chỉ 4 số cuối trên mọi màn hình, kể cả Admin trong danh sách (chỉ màn hình chi trả hiện đủ để chuyển khoản). Lưu ở tab được bảo vệ (QĐ6 – giải pháp tạm).
