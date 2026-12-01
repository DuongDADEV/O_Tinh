# Triển khai 02 · Chuyển Production (chỉ làm sau khi Staging đạt và chủ shop duyệt)

Nguyên tắc: mỗi bước có thể quay lại độc lập; Affiliate **tắt** cho tới bước cuối.

## 0 · Điều kiện

- [ ] `npm test` xanh trên nhánh.
- [ ] Toàn bộ kịch bản `06_TESTING_AND_ACCEPTANCE.md` đạt trên Staging.
- [ ] Chủ shop đã duyệt: Điều khoản CTV, Chính sách bảo mật mới, tỷ lệ hoa hồng.
- [ ] Quyết định gói Vercel (Hobby là phi thương mại — xem `docs/backend/03_API_GATEWAY.md`).
- [ ] Sao lưu: **Tệp → Tạo bản sao** file Production, đặt tên `BACKUP_<ngày>`; ghi lại số phiên bản deployment Apps Script đang chạy.

## 1 · Apps Script Production (giữ nguyên hành vi)

1. Trong file Production → Apps Script: dán `apps-script/dist/Code.gs` + `appsscript.json` mới.
2. Script Properties: thêm `GATEWAY_SECRET`, `PASSWORD_PEPPER` (mới, khác Staging), `ENV_NAME=production`. **Chưa** đặt `DATA_MODE` (mặc định `legacy` = như hiện tại).
3. **Triển khai → Quản lý triển khai → (deployment hiện tại) → Chỉnh sửa → Phiên bản mới**. Giữ **cùng URL** `/exec` nên form cũ và webhook payOS không đổi.
4. Thử: mua 1 đơn 2.000đ qua website hiện tại → nhận mail như cũ.

## 2 · Dữ liệu v2

1. Chạy `setupSchema`, `migrateCatalog`, `checkCatalog` (giá khớp website), `migrateLegacyOrders`, `setupAdmin`, `checkConfig`, `installTriggers`.
2. Đặt `DATA_MODE=v2`. Từ đây đơn mới ghi tab `orders`; webhook vẫn xử lý được đơn cũ còn trong tab `Đơn hàng`.
3. Thử lại 1 đơn 2.000đ; kiểm tra Admin → Đơn hàng.

## 3 · Vercel Production

1. Thêm biến môi trường **Production**: `GAS_URL` (URL `/exec` Production, không đổi), `GATEWAY_SECRET`, `IP_HASH_SALT`, `SITE_URL=https://otinhsheet.vercel.app`.
2. Mở Pull Request `affiliate/sheets-mvp` → `main`, chờ chủ shop duyệt, merge. Vercel build Production.
3. Kiểm tra: trang chủ, giá, banner; `/admin/dang-nhap/` → đổi mật khẩu → xoá `ADMIN_INITIAL_PASSWORD`; mua 1 đơn qua Gateway.

## 4 · Bật Affiliate

1. Admin → Cấu hình → `AFFILIATE_ENABLED = Bật`.
2. Duyệt CTV đầu tiên, thử link `?ref=` trên điện thoại khác.
3. Theo dõi 48 giờ: Admin → Tổng quan (giao file lỗi = 0, cảnh báo), Nhật ký thực thi Apps Script.

## 5 · Sau nghiệm thu (QĐ5)

Đặt tab `Đơn hàng`, `Kho sản phẩm` ở chế độ chỉ đọc (bảo vệ trang tính). **Không xoá** tab cũ.
