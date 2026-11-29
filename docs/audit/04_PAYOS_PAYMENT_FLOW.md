# 04 · Luồng thanh toán payOS

Xác minh qua code (`app.js`, `build.mjs`, Apps Script bản trình soạn thảo) và dữ liệu sheet. Mình không gọi payOS lần nào trong đợt kiểm toán này.

## 1. Từng bước

| # | Bước | Nơi xử lý | Dữ liệu ghi ở đâu | Trạng thái |
|---|---|---|---|---|
| 1 | Khách chọn mẫu, bấm "Mua ngay" | Trang tĩnh `/san-pham/*` | — | — |
| 2 | Điền họ tên, email, SĐT, ô đồng ý khuyến mãi | `/mua/{slug}/` | — | — |
| 3 | `app.js` gửi `POST orderEndpoint` với `{code,name,email,phone,promo}`. Không gửi giá. | Trình duyệt | — | — |
| 4 | Kiểm tra input, tra giá và `selling` từ "Kho sản phẩm" | `handleCreateOrder` | — | — |
| 5 | Sinh `orderCode`, ghi dòng mới | `handleCreateOrder` | "Đơn hàng" A–I, L | `Chờ thanh toán` |
| 6 | Ký HMAC, gọi `POST /v2/payment-requests` | `handleCreateOrder` | Lỗi thì ghi I, K | Lỗi: `Lỗi tạo link` |
| 7 | Trả `checkoutUrl`, trình duyệt chuyển sang payOS | `app.js` | — | — |
| 8 | Khách quét QR, chuyển khoản | payOS + ngân hàng | — | — |
| 9 | payOS chuyển về `returnUrl` = `SITE_URL/cam-on/` | Trình duyệt | — | Trang tĩnh, **không kiểm tra gì** |
| 10 | payOS gửi webhook về `/exec` | `handleWebhook` | — | — |
| 11 | Xác thực chữ ký, bỏ qua nếu `code !== '00'` | `handleWebhook` | — | — |
| 12 | Tìm dòng theo `orderCode`. Bỏ qua nếu cột J đã có. So số tiền. | `handleWebhook` | Lệch tiền: ghi K | Lệch: vẫn `Chờ thanh toán` |
| 13 | Đổi trạng thái | `handleWebhook` | I | `Đã thanh toán` |
| 14 | Gửi email với link `/copy` | `sendDelivery` | Thành công: J (thời điểm), K xoá. Lỗi: K. | — |
| 15 | Chủ shop gửi lại khi cần | `resendSelected` | J, K = "Đã gửi lại bằng tay" | — |

Huỷ thanh toán: payOS chuyển về `SITE_URL/thanh-toan-huy/` (trang tĩnh). Dòng đơn **giữ nguyên "Chờ thanh toán"**, không có webhook huỷ được xử lý.

## 2. Chống webhook trùng

| Cơ chế | Nơi | Hiệu lực |
|---|---|---|
| `LockService.getScriptLock()` | `handleWebhook` | Hai webhook đến cùng lúc chạy lần lượt |
| Cột J "Thời điểm gửi mail" có giá trị thì bỏ qua | `handleWebhook` | Webhook lặp sau khi đã gửi mail không gửi lần hai |
| Không có bảng nhật ký sự kiện | — | Không biết webhook đến mấy lần, không điều tra được webhook sai chữ ký |

**Khoảng hở:** khoá chống trùng là "đã gửi mail", không phải "đã thanh toán". Khi gửi mail lỗi, cột J trống, nên webhook lặp lại sẽ thử gửi lần nữa. Hành vi này hợp lý. Nhưng khi thêm hoa hồng, **không được** dùng cột J làm khoá chống tạo hoa hồng trùng. Cần một khoá riêng gắn với giao dịch thanh toán.

## 3. Thông tin payOS gửi về nhưng không được lưu

Theo tài liệu payOS, `data` của webhook có các trường như `orderCode`, `amount`, `description`, `accountNumber`, `reference`, `transactionDateTime`, `paymentLinkId`, `counterAccount*`. [GIẢ ĐỊNH theo tài liệu payOS, chưa đối chiếu gói tin thật.] Code hiện chỉ dùng `orderCode` và `amount`. Các trường còn lại bị bỏ.

## 4. Những gì chưa xác minh

- ~~URL webhook đang đăng ký trong kênh payOS.~~ **Đã xác minh 29/11** (chủ shop cung cấp): `…u1bMVlXeQ/exec`. Webhook và website dùng cùng bản triển khai "Payment Template", phiên bản 5.
- payOS có gửi lại webhook khi nhận phản hồi lỗi không, và gửi lại bao nhiêu lần.
- Kênh payOS có bật chế độ nhận cả giao dịch không qua link (chuyển khoản tay vào tài khoản) hay không.
- `returnUrl` của các đơn cũ trỏ về đâu. Nếu `SITE_URL` trong Script Properties từng là `example.com`, các đơn cũ có thể đã chuyển khách về sai trang.
