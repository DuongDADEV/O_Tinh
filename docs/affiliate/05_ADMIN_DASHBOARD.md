# 05 · Trang quản trị `/admin/`

Đăng nhập tại `/admin/dang-nhap/`. Lần đầu dùng mật khẩu khởi tạo (`ADMIN_INITIAL_PASSWORD` trong Script Properties) → bắt buộc đổi mật khẩu trước khi làm gì khác → **xoá `ADMIN_INITIAL_PASSWORD`** khỏi Script Properties.

| Mục | Làm được gì |
|---|---|
| Tổng quan | Doanh thu (đã trừ hoàn), đơn đã trả/chờ, giao file lỗi, CTV hoạt động/chờ duyệt, click, hoa hồng phát sinh/chờ/đã chi, số cần thanh toán, cảnh báo mở, hạn mức mail còn lại; doanh thu theo nguồn (giới thiệu / tự mua / không CTV); biểu đồ đơn theo ngày. Lọc: hôm nay, 7 ngày, 30 ngày, tháng này, toàn bộ, tuỳ chọn. Hiện rõ môi trường nếu không phải production. |
| Cộng tác viên | Danh sách + lọc + tìm; chi tiết; duyệt / từ chối (lý do) / khoá (lý do, thu hồi phiên) / mở khoá; tỷ lệ riêng lẻ/combo. |
| Sản phẩm & combo | Xem giá thu tiền, so với `catalog.json` của website và **cảnh báo lệch giá**; đổi trạng thái, giá gạch, hoa hồng riêng, thành phần combo; "Đồng bộ giá từ website" (xem trước rồi áp dụng). Không có ô sửa giá trực tiếp: giá đổi qua `data/products.json` + build. |
| Đơn hàng | Lọc thời gian/thanh toán/nguồn/tìm, ẩn đơn thử; chi tiết đơn, lịch sử webhook; **gửi lại email**; **ghi nhận hoàn tiền**. |
| Hoa hồng | Danh sách, điều chỉnh, đảo hoa hồng (lý do). |
| Chi trả | Xem trước số dư từng CTV, tạo nháp, duyệt, xác nhận đã chuyển (mã GD), huỷ. Hệ thống **không** tự chuyển tiền. |
| Báo cáo | Theo CTV / sản phẩm / nguồn: click, chuyển đổi, đơn & doanh thu giới thiệu vs tự mua, hoa hồng, lợi nhuận trước chi phí khác. Xuất CSV (UTF-8 BOM, chặn công thức). |
| Cảnh báo | Danh sách, kết luận (bình thường / đáng ngờ / bỏ qua) kèm ghi chú. |
| Cấu hình | Sửa các khoá ở mục 01, có kiểm tra min/max, hộp xác nhận hiện thay đổi trước/sau. |
| Nhật ký | Xem `audit_logs` (trước/sau), lọc theo đối tượng. Không xoá được. |

Menu trong Google Sheet (`Ô Tính`) vẫn còn cho chủ shop: gửi lại email dòng đang chọn, kiểm tra cấu hình, kiểm tra giá khớp website, đăng ký webhook.
