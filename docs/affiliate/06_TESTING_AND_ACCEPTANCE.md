# 06 · Kiểm thử và nghiệm thu

## Tự động (chạy trên máy, không gọi dịch vụ thật)

```
npm test            # = test:site + test:gas + test:gateway
```

| Bộ | Số bài | Phạm vi |
|---|---|---|
| `tests/site.test.mjs` | 7 | Trang chủ giữ giá/menu/banner, form mua giữ trường, OT_CONFIG còn `orderEndpoint` dự phòng, trang CTV/Admin noindex + không script nội tuyến, Điều khoản CTV + sitemap + robots, `catalog.json` không lộ link giao file, chính sách bảo mật, không lộ khoá. |
| `tests/gas/backend.test.mjs` | 28 | Apps Script chạy trong sandbox với Google API giả: hồi quy luồng cũ (tạo đơn, chữ ký payOS, webhook, email y hệt, handleSendMail), v2 (attribution, tự mua, tỷ lệ chốt, hoa hồng, giữ 7 ngày, hoàn tiền/clawback, chi trả, rủi ro, quyền, audit, đối soát, cấu hình). |
| `tests/gateway.test.mjs` | 6 | Gateway thật nối Apps Script giả: Origin, allowlist, mật khẩu không rời Gateway, cookie `__Host-`, ip_hash chỉ từ header Vercel, trọn luồng admin → CTV → click → mua → webhook → hoa hồng. |

**Không mô phỏng được**: tranh chấp đồng thời (LockService), hạn mức thật của Apps Script/Gmail, độ trễ thật. Phải thử trên Staging.

## Xem thử cục bộ

```
npm run dev:affiliate     # http://localhost:4174, Apps Script GIẢ + Gateway thật, dữ liệu mẫu
```
Tài khoản thử nằm trong `scripts/dev-affiliate.mjs` (chỉ tồn tại trong bộ nhớ máy chủ thử).

## Kịch bản nghiệm thu trên Staging (chủ shop làm, đánh dấu từng dòng)

1. [ ] Trang chủ, trang sản phẩm, giá, banner Noel, nút Zalo giống production.
2. [ ] Đăng nhập admin bằng mật khẩu khởi tạo → bị bắt đổi mật khẩu → đổi xong vào được Tổng quan; xoá `ADMIN_INITIAL_PASSWORD`.
3. [ ] Bật `AFFILIATE_ENABLED=true` **trên Staging**.
4. [ ] Đăng ký 1 CTV bằng email thật của bạn → admin duyệt → CTV đăng nhập thấy Dashboard.
5. [ ] Mở link `?ref=` trên **điện thoại khác** → mua OT01 với giá tạm 2.000đ (đặt giá thử qua products.json của nhánh Staging) → payOS thật → nhận email (MAIL_MODE=redirect gửi về hộp thư của bạn).
6. [ ] Đơn hiện `Giới thiệu`, hoa hồng `Đang chờ` đúng 35%; CTV không thấy thông tin khách.
7. [ ] Mua lần nữa bằng chính email CTV → `Tự mua`, vẫn có hoa hồng, tách riêng.
8. [ ] Ghi nhận hoàn tiền toàn phần đơn 5 → hoa hồng `Bị thu hồi`.
9. [ ] Chạy tay `approveDueCommissions` sau khi sửa `COMMISSION_HOLD_DAYS=0` → hoa hồng `Được duyệt`; tạo nháp chi trả (đặt `MIN_PAYOUT` thấp) → duyệt → xác nhận mã GD → CTV thấy `Đã thanh toán`.
10. [ ] Staging **không** đăng ký webhook (kênh payOS chỉ có một URL webhook, đang trỏ Production). Đơn Staging chuyển `paid` nhờ job đối soát trong ≤ 15 phút → xác nhận mail được gửi. Nếu muốn thử webhook, dùng một **kênh payOS thứ hai** riêng cho Staging.
11. [ ] Xuất CSV báo cáo, mở bằng Excel thấy đúng tiếng Việt.
12. [ ] 3 người cùng bấm mua trong 1 phút → không trùng `order_code`, không mất dòng.
13. [ ] Kiểm tra trên iPhone + Android: đăng ký, Dashboard, bảng dạng thẻ.
