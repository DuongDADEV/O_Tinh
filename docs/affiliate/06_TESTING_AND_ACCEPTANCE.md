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

## Kết quả chạy trên Staging (29/11/2026)

Môi trường: bản sao `OTIN_AFFILIATE_STAGING`, Web App Staging riêng (phiên bản 4, commit 8170ddc), Vercel Preview nhánh `affiliate/sheets-mvp`. Production không bị đụng tới.

| Bước | Kết quả |
|---|---|
| 1. Website Preview | Đạt |
| 2. Admin khởi tạo → bắt đổi mật khẩu | Đạt |
| 3. Bật Affiliate (chỉ Staging) | Đạt |
| 4. Đăng ký CTV → duyệt → mail "đã được duyệt" (chuyển hướng về hộp thư shop) | Đạt |
| 5–6. Link `?ref=` → mua (payOS thật) → đối soát 15' → "Đã trả" → mail giao file → "Giới thiệu", hoa hồng 35% "Đang chờ" | Đạt (đơn 69.000đ do quên đặt giá thử) |
| 7. Tự mua bằng email CTV (2.000đ) → "Tự mua", hoa hồng 700đ | Đạt |
| 8. Hoàn tiền toàn phần → hoa hồng "Bị thu hồi", doanh thu ròng 0, chặn ghi trùng | Đạt |
| 9. Duyệt hoa hồng (menu) → xem trước → nháp → duyệt → "Đã chuyển khoản" (bắt buộc mã GD, chặn lặp) → hoa hồng "Đã chi" | Đạt |
| 10. Đối soát khi không có webhook | Đạt (2 đơn) |
| 12. 3 người mua trong ~5 giây (30/11, 2 người qua link `?ref=`, 1 người không) | Đạt: 3 dòng, `order_code` khác nhau, SĐT giữ số 0, đúng `external_referral`/`none` |
| 11. Xuất CSV báo cáo, mở bằng Excel (30/11) | Đạt: tiếng Việt đúng, số liệu khớp (doanh thu ròng 2.000đ, hoa hồng 700đ, đơn hoàn và đơn chưa trả không tính) |
| 13. Giao diện điện thoại (giả lập 375px và 320px trong trình duyệt, 30/11) | Đạt: Admin 10 mục không tràn ngang, bảng thành thẻ; form đăng ký CTV chữ 16px; Dashboard CTV (bản cục bộ, dữ liệu giả) thẻ đúng, mã đơn che. Sửa: nút CTA trên menu đưa lên hàng logo, thanh đầu trang từ 149px còn 110px. **Vẫn nên mở thử trên iPhone/Android thật trước khi mở bán.** |

Lỗi tìm thấy và đã sửa trong lúc nghiệm thu:
- Sheets tự đổi chuỗi toàn số thành số khi `appendRow` → SĐT mất số 0 đầu, sai nhận diện tự mua theo SĐT (4aff24a).
- Chi tiết CTV trong Admin trả đủ số tài khoản; nay chỉ 4 số cuối (387b796).
- `withLock` nhả khoá trước khi Sheets ghi xong; menu dừng ở hộp thoại làm mất lần ghi → thêm `SpreadsheetApp.flush()` (8170ddc).
- "Đồng bộ giá từ website" lỗi trên Staging vì Preview của Vercel có bảo vệ đăng nhập; thông báo lỗi nay nói rõ nguyên nhân và cách sửa giá tay (chỉ ảnh hưởng Staging).

Quan sát: mỗi thao tác Dashboard mất 2–8 giây (độ trễ Apps Script). Chấp nhận được cho MVP; có thể tối ưu sau (đệm phiên, gộp lần đọc).

Menu **Ô Tính** có thêm "Đối soát đơn chờ thanh toán ngay" và "Duyệt hoa hồng đến hạn ngay" để chạy job sớm hơn lịch.
