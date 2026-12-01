# 03 · Kiểm toán Google Apps Script

Nguồn: code chủ shop dán ngày 29/11/2026 (gọi là **"bản trình soạn thảo"**), đối chiếu với `apps-script/Code.gs` (repo) và `apps-script/Code.moi.gs` (chưa commit).

## 1. Phiên bản

| Bản | Nơi | Khác biệt |
|---|---|---|
| `Code.gs` | Repo, đã commit | **Cũ.** Email chữ thuần. `registerWebhookNow` ghi cứng URL. |
| `Code.moi.gs` | Máy chủ shop, **chưa commit** | Email HTML. `registerWebhookNow` ghi cứng URL mới đuôi `…u1bMVlXeQ/exec`. |
| Bản trình soạn thảo (đã dán) | Apps Script | Giống `Code.moi.gs`, **chỉ khác `registerWebhookNow`**: dùng `ScriptApp.getService().getUrl()` thay URL ghi cứng (so sánh thủ công từng hàm). |
| **Bản đang triển khai** | Deployment của Web App | **[CHƯA XÁC MINH].** Apps Script chạy theo phiên bản đã triển khai, không phải bản đang mở trong trình soạn thảo. |

**Cập nhật 29/11 theo ảnh chụp "Quản lý các tuỳ chọn triển khai":**
- Đang hoạt động **3 bản triển khai**: "Payment Template" và 2 bản "Chưa có tên". Đã lưu trữ: 2 bản "Thanh toán Template…".
- "Payment Template" đang chạy **Phiên bản 5 (14:59, 11/11/2026)**. Dự án có 5 phiên bản, tất cả tạo ngày 11/11/2026 trong khoảng 11:11–14:59.
- `Code.moi.gs` trên máy được lưu lúc 11:41 ngày 11/11, **trước** phiên bản 5. Như vậy phiên bản 5 có thể chứa thay đổi sau đó (ví dụ `registerWebhookNow` dùng `getUrl()`).
- [XÁC MINH] "Payment Template" có ID triển khai `AKfycbz2tCJo…u1bMVlXeQ`, đúng URL website đang gọi. Bản này đang chạy **Phiên bản 5**.
- [XÁC MINH theo code chủ shop cung cấp] Code của phiên bản 5 giống hệt bản trình soạn thảo đã dán (so sánh thủ công từng hàm). Như vậy code đang chạy = `Code.moi.gs` + thay đổi ở `registerWebhookNow` (dùng `getUrl()`).
- Ghi chú: ảnh chụp có dòng "Đã cập nhật thành công hoạt động triển khai", nghĩa là bản triển khai vừa được lưu lại. Phiên bản vẫn là 5 nên hành vi không đổi.
- [CHƯA XÁC MINH] Hai bản "Chưa có tên" chạy phiên bản nào và có ai đang gọi không.
- **Đã xử lý 29/11:** `apps-script/Code.gs` trong repo được thay bằng code phiên bản 5 (commit `b30cce2`). File `Code.moi.gs` đã xoá vì trùng. Từ nay repo khớp với bản đang chạy.
- Rủi ro: mỗi bản triển khai đang hoạt động là một URL `/exec` công khai, ghi được vào cùng spreadsheet. Bản cũ chạy code cũ vẫn tạo được đơn nếu có người gọi.

**Vấn đề:**
- Repo không chứa code backend đang chạy. Nếu mất tài khoản Google, không khôi phục được bản đúng từ GitHub.
- Bản cũ có ghi chú rằng `getUrl()` chạy trong trình soạn thảo có thể trả về địa chỉ `/dev` (cần đăng nhập, payOS sẽ nhận lỗi 401). Bản hiện tại lại dùng `getUrl()`. [CHƯA XÁC MINH] hành vi thực tế. Nếu chạy lại `registerWebhookNow`, cần đọc log xem URL in ra có đuôi `/exec` hay không.

## 2. Danh sách hàm

| Hàm | Vai trò | Ai gọi |
|---|---|---|
| `doGet` | Trả `{ok:true}` để kiểm tra sống | Bất kỳ ai (GET) |
| `doPost` | Điểm vào chung: có `data`+`signature` thì xử lý webhook, ngược lại tạo đơn | Website, payOS |
| `handleCreateOrder` | Kiểm tra input, tra giá, ghi đơn, gọi payOS tạo link | `doPost`, `testCreateOrder` |
| `handleWebhook` | Xác thực chữ ký, đánh dấu đã thanh toán, gửi mail | `doPost` |
| `sendDelivery` | Dựng và gửi email (HTML + chữ thuần), combo gửi nhiều nút | webhook, `resendSelected` |
| `toCopyUrl` | Đổi mọi link Drive về dạng `/copy` | `sendDelivery` |
| `onOpen` | Tạo menu "Ô Tính" trong sheet | Google Sheets |
| `resendSelected` | Gửi lại email cho dòng đang chọn (chỉ đơn "Đã thanh toán", có hỏi xác nhận) | Chủ shop qua menu |
| `registerWebhook` | Đăng ký webhook payOS bằng `getUrl()` | Chủ shop qua menu |
| `registerWebhookNow` | Như trên, chạy từ trình soạn thảo | Chủ shop |
| `testCreateOrder` | Tạo 1 đơn thử OT01 (ghi sheet + tạo link payOS thật) | Chủ shop |
| `checkConfig` | Báo thiếu Script Properties | Chủ shop qua menu |
| `ordersSheet`, `getProduct`, `findOrderRow`, `rowToOrder` | Đọc ghi sheet | nội bộ |
| `hmac`, `verifySignature` | HMAC-SHA256 theo chuẩn payOS | nội bộ |
| `need`, `money`, `json`, `userError`, `esc` | Tiện ích | nội bộ |

## 3. Endpoint

Chỉ có **1 URL**: `https://script.google.com/macros/s/AKfycbz2tCJo…u1bMVlXeQ/exec`.

| Phương thức | Nội dung | Kết quả | Ai gọi |
|---|---|---|---|
| GET | — | `{"ok":true,"service":"Ô Tính"}` [XÁC MINH] | Kiểm tra sống |
| POST | `{code,name,email,phone,promo}` | `{checkoutUrl}` hoặc `{error}` | Website `/mua/*` (`app.js`) [XÁC MINH] |
| POST | `{code,desc,success,data,signature}` | `{success:true}` hoặc `{success:false,error}` | payOS [GIẢ ĐỊNH theo code] |

Lưu ý kỹ thuật: Web App trả **302 chuyển hướng** cho POST. Website và payOS đều đi theo được [XÁC MINH trước đây: payOS confirm-webhook đã trả mã 00].

## 4. Xác thực và phân quyền

| Đối tượng | Cơ chế | Đánh giá |
|---|---|---|
| Webhook payOS | HMAC-SHA256 trên `data` (khoá xếp A–Z), khoá `PAYOS_CHECKSUM_KEY` | Đúng chuẩn payOS. Có một điểm nhỏ: so sánh chữ ký bằng `===`, không phải so sánh thời gian hằng số. Rủi ro thấp với Apps Script. |
| Tạo đơn từ website | **Không xác thực.** Ai cũng gọi được. | Chấp nhận được vì giá lấy từ server. Rủi ro: spam tạo đơn rác và link payOS. |
| Menu trong sheet | Chỉ người có quyền sửa sheet | Phụ thuộc quyền chia sẻ spreadsheet |
| Chống tấn công dồn dập | Không có giới hạn tần suất | Rủi ro thấp ở quy mô hiện tại |

## 5. Xử lý lỗi

| Tình huống | Xử lý hiện tại | Đánh giá |
|---|---|---|
| JSON hỏng | Trả `{error:'Dữ liệu không hợp lệ.'}` | Tốt |
| Thiếu tên, email sai | Lỗi thân thiện | Tốt |
| Mã SP sai hoặc chưa `selling` | Lỗi thân thiện, **không ghi dòng** | Tốt |
| Thiếu Script Properties | Ném lỗi trước khi ghi sheet | Tốt |
| payOS từ chối tạo link | Dòng đổi "Lỗi tạo link" + ghi chú mã lỗi payOS | Tốt |
| Webhook sai chữ ký | Trả `success:false`, không ghi gì | Tốt, nhưng không ghi log để điều tra |
| Webhook cho đơn không có | Trả `success:true`, bỏ qua | Tốt cho webhook thử, nhưng **không ghi log** |
| Lệch số tiền | Ghi chú, **giữ "Chờ thanh toán"**, không gửi mail, không báo ai | Thiếu cảnh báo |
| Gửi mail lỗi | Trạng thái vẫn "Đã thanh toán", ghi chú hướng dẫn gửi lại | Tốt. **Nhưng** cột J trống nên webhook gửi lại từ payOS sẽ thử gửi lại mail. Đây là hành vi mong muốn. |
| Lỗi bất ngờ | `console.error` + "Hệ thống đang bận" | Log chỉ xem được trong Apps Script |
| Khoá đồng thời | `LockService` toàn script: tạo đơn chờ 20 giây, webhook chờ 30 giây | Đủ ở quy mô hiện tại. Nếu chờ quá hạn, `waitLock` ném lỗi và khách thấy "Hệ thống đang bận". |

## 6. Điểm cần sửa hoặc lưu ý (không sửa ở giai đoạn này)

1. `ORDER_COLS = 11` nhưng có 12 cột. Webhook và resend không đọc cột L. Không gây lỗi hiện tại, nhưng dễ nhầm khi sửa.
2. Ghi đơn bằng `appendRow` rồi lấy `getLastRow()` trong cùng khoá: an toàn. Nếu ai đó gõ tay vào cuối sheet trong lúc đó, khoá không bảo vệ được.
3. `findOrderRow` duyệt toàn bộ cột B mỗi webhook. Đủ nhanh dưới vài nghìn đơn.
4. Webhook gọi `getProduct` lúc gửi mail, tức là lấy **link và tên hiện tại**, không phải lúc mua. Đổi link giao hàng sẽ ảnh hưởng cả đơn cũ khi gửi lại. Đây là hành vi mong muốn khi thay file, nhưng cần biết.
5. Mô tả payOS = `SKU + ' ' + orderCode` (tối đa 25 ký tự). Với mã 4 ký tự + mã đơn 14 số = 19 ký tự, không bị cắt.
6. `MailApp` gửi bằng tài khoản Google sở hữu script. Hạn mức khoảng 100 người nhận mỗi ngày với Gmail thường. [CHƯA XÁC MINH] loại tài khoản.
