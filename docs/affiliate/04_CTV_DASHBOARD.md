# 04 · Trang Cộng tác viên

| Trang | Nội dung |
|---|---|
| `/ctv/dang-ky/` | Họ tên, email, SĐT, mật khẩu (≥ 10 ký tự, nhập lại), đồng ý Điều khoản CTV. Kết quả: mã CTV, trạng thái chờ duyệt. |
| `/ctv/dang-nhap/` | Email + mật khẩu. Sai nhiều lần bị giới hạn tần suất tại Gateway (20 lần/phút/IP cho nhóm xác thực). |
| `/ctv/quen-mat-khau/` | Gửi link đặt lại (60 phút, dùng một lần). Không tiết lộ email có tồn tại hay không. Link có `?token=` → form mật khẩu mới; token bị gỡ khỏi thanh địa chỉ ngay. |
| `/ctv/` | Dashboard (một trang, chuyển mục bằng `#`). |
| `/dieu-khoan-ctv/` | Điều khoản (công khai, có trong sitemap). Số liệu lấy mặc định 35%/40%/30 ngày/7 ngày/100.000đ/ngày 5 — **nếu đổi settings, sửa lại `data/products.json → affiliate` hoặc mặc định trong `scripts/pages-affiliate.mjs` rồi build**. |

## Các mục Dashboard

- **Tổng quan**: lượt click, đơn giới thiệu, đơn tự mua (tách riêng), khách mới, hoa hồng đang chờ/được duyệt/đã thanh toán, dự kiến kỳ tới, biểu đồ click 30 ngày. Tài khoản chưa duyệt/bị từ chối/bị khoá chỉ thấy màn hình trạng thái.
- **Link giới thiệu**: link trang chủ + từng sản phẩm/combo, nút Sao chép, giải thích cookie.
- **Lượt click**: tổng, theo trang đích, lọc thời gian.
- **Đơn hàng**: mã đơn che giữa, sản phẩm, giá trị, loại (Giới thiệu/Tự mua), trạng thái, hoa hồng. **Không có** thông tin khách.
- **Hoa hồng**: tỷ lệ, số tiền, điều chỉnh, thực nhận, ngày duyệt dự kiến.
- **Chi trả**: kỳ chi, số tiền, mã giao dịch.
- **Tài khoản**: hồ sơ (chỉ đọc), thông tin ngân hàng (số TK hiện 4 số cuối), đổi mật khẩu, đăng xuất.

Trên điện thoại, bảng chuyển thành thẻ (mỗi dòng một thẻ, nhãn bên trái). Menu mục trượt ngang.

## Bảo mật phía trình duyệt

- Phiên nằm trong cookie `__Host-ot_sess` HttpOnly; JavaScript không đọc được. Cookie `ot_role` chỉ để đổi nút menu ("Dashboard CTV"), không cấp quyền gì.
- Mọi dữ liệu hiển thị qua `textContent` (`static/assets/otgw.js → OT.h`). Không dùng `innerHTML` với dữ liệu.
- `/ctv/*`, `/admin/*`: CSP `script-src 'self'`, `frame-ancestors 'none'`, `noindex`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer` (vercel.json).
