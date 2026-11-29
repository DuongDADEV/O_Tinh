# 02 · Kiểm kê dữ liệu Google Sheets

Đọc lúc 29/11/2026, chỉ đọc. Thông tin cá nhân trong file này đã được che.

## 1. Spreadsheet

| Thuộc tính | Giá trị | Mức xác minh |
|---|---|---|
| Số spreadsheet backend dùng | **1** (`getActive()`, script gắn vào file) | [XÁC MINH] qua code |
| ID | `1zpgTYdEg1xnprOIN2603_oB_dWiw-clzEe9NnXaaR7c` | [XÁC MINH] |
| Tên | `Dsach KH mua Template final` | [XÁC MINH] |
| Múi giờ | `Etc/GMT-7` (tương đương UTC+7, giờ Việt Nam) | [XÁC MINH] |
| Locale | `vi_VN` (ngày hiển thị dạng dd/mm/yyyy) | [XÁC MINH] |
| Số tab | **2**: "Đơn hàng" (997 dòng × 26 cột lưới), "Kho sản phẩm" (1000 × 26) | [XÁC MINH] |

**Spreadsheet cũ** `1BUxIjJu…vYlg0` (tên "Dsach KH mua Template"): trước đây là nơi chứa dữ liệu. Từ 29/11 thì báo "Permission denied" khi đọc. [GIẢ ĐỊNH] Đây là bản cũ trước khi chuyển sang tài khoản Google mới. Cần xác nhận bản này còn dữ liệu đơn nào không nằm trong file mới hay không.

## 2. Tab "Kho sản phẩm"

| Cột | Tiêu đề | Kiểu thực tế | Backend dùng? |
|---|---|---|---|
| A | Mã SP | Chuỗi (OT01…, CB01…) | Có: khoá tra cứu (`getProduct`) |
| B | Tên | Chuỗi | Có: tên trong email, đơn, payOS `items` |
| C | Giá | Số (69000…) | Có: **giá thu tiền** |
| D | Trạng thái | `selling` | Có: phải bằng `selling` mới tạo đơn |
| E | deliveryUrl | Link `…/d/<ID>/copy` | Có: link trong email |
| F | Ghi chú | Chuỗi | Không |
| G | Gồm mã (chỉ dùng cho combo) | `OT01,OT02` | Có: combo gửi link của từng mã |

**6 dòng dữ liệu:**

| Mã | Giá | Trạng thái | deliveryUrl | Gồm mã |
|---|---|---|---|---|
| OT01 | 69000 | selling | có | — |
| OT02 | 79000 | selling | có | — |
| OT03 | 75000 | selling | có | — |
| CB01 | 129000 | selling | trống (đúng) | OT01,OT02 |
| OT04 | 59000 | selling | có | — |
| CB02 | 109000 | selling | trống (đúng) | OT01,OT04 |

**Vấn đề:**
- Ghi chú (cột F) của OT04 và CB02 vẫn ghi "Đang để draft…" dù đã chuyển sang `selling`. Không ảnh hưởng chạy, chỉ gây nhầm khi đọc.
- Không có cột "giá gạch", "loại" (mẫu lẻ/combo) hay "ngày cập nhật". Loại sản phẩm chỉ suy ra được từ việc cột G có giá trị hay không.
- Giá lưu dạng số không định dạng, đơn vị ngầm hiểu là VNĐ.
- Không có kiểm tra dữ liệu (data validation) cho cột D. Gõ sai `Selling` hay thừa khoảng trắng: code có `trim()` nhưng phân biệt hoa thường, nên `Selling` sẽ bị coi là chưa mở bán.

## 3. Tab "Đơn hàng"

| Cột | Tiêu đề | Ghi bởi | Ghi chú |
|---|---|---|---|
| A | Thời gian tạo | `handleCreateOrder` | Kiểu ngày giờ |
| B | Mã đơn (orderCode) | `handleCreateOrder` | Số 14 chữ số = `Date.now()` + 1 chữ số ngẫu nhiên. **Khoá tra cứu webhook.** |
| C | Mã SP | `handleCreateOrder` | Chỉ 1 mã mỗi đơn (đơn có đúng 1 sản phẩm hoặc 1 combo) |
| D | Tên SP | `handleCreateOrder` | Lưu lại tên lúc mua |
| E | Số tiền | `handleCreateOrder` | Giá lúc mua. **Dùng để so với số tiền webhook.** |
| F | Họ tên | `handleCreateOrder` | Định dạng văn bản (`@`) |
| G | Email | `handleCreateOrder` | Chữ thường |
| H | SĐT / Zalo | `handleCreateOrder` | Văn bản. Thực tế có dạng `+84…` |
| I | Trạng thái | create + webhook | `Chờ thanh toán` / `Đã thanh toán` / `Lỗi tạo link` |
| J | Thời điểm gửi mail | webhook, resend | **Khoá chống trùng.** Có giá trị nghĩa là đã giao. |
| K | Ghi chú | create, webhook, resend | Lỗi payOS, lệch tiền, lỗi gửi mail |
| L | Đồng ý nhận khuyến mãi | `handleCreateOrder` | `Có`/`Không`. Cột thêm sau, đơn cũ để trống. |

**Số liệu (29/11/2026):**

| Chỉ số | Giá trị |
|---|---|
| Tổng số dòng đơn | **7** |
| Đã thanh toán | 5 |
| Chờ thanh toán | 2 (cùng 10/11, giá 2.000đ, OT01) |
| Lỗi tạo link | 0 |
| Doanh thu các đơn "Đã thanh toán" | **338.000đ** (2.000 + 79.000 + 129.000 + 69.000 + 59.000) |
| Email khác nhau | 3 |
| SĐT khác nhau | 2 |
| Khoảng thời gian | 10/11/2026 – 19/11/2026 |

**Vấn đề:**
1. **Đơn thử lẫn với đơn thật.**
   - 3 đơn ngày 10/11 giá 2.000đ là đơn thử khi tạm hạ giá (1 đã thanh toán, 2 bỏ dở).
   - 4/5 đơn đã thanh toán dùng **cùng một SĐT** là số Zalo của shop, nhưng tên khác nhau.
   - [GIẢ ĐỊNH] Chỉ 1 đơn (OT01, 69.000đ, ngày 11/11) chắc chắn là khách bên ngoài. Các đơn còn lại có thể là chủ shop tự thử. **Cần chủ shop xác nhận từng đơn.**
2. **Một email gắn với nhiều tên khác nhau**: một email xuất hiện với 2 họ tên, một email khác với 2 họ tên. Nếu gộp khách theo email thì phải chọn tên nào là "tên khách". Đề xuất: lưu tên theo từng đơn (snapshot), bảng khách lấy tên mới nhất.
3. **Đơn "Chờ thanh toán" không bao giờ tự hết hạn.** Không có cột hay quy trình nào đóng đơn bỏ dở.
4. **Không lưu mã giao dịch payOS** (`reference`, `paymentLinkId`, số tài khoản người chuyển). Không đối soát được với sao kê ngân hàng ở cấp giao dịch.
5. **Không lưu thời điểm thanh toán.** Chỉ có thời điểm gửi mail (cột J), gần đúng bằng thời điểm thanh toán khi mail gửi ngay.
6. Cột L trống ở 4 đơn đầu (tạo trước khi có tính năng). Khi chuyển dữ liệu, coi là "không đồng ý".
7. Không có dòng trùng `orderCode` [XÁC MINH].

## 4. Quan hệ giữa hai tab

```
Đơn hàng.C (Mã SP) ──tra cứu──► Kho sản phẩm.A (Mã SP)
Kho sản phẩm.G (Gồm mã) ──tra cứu──► Kho sản phẩm.A   (combo → mẫu lẻ)
```

Không có ràng buộc nào: đổi hoặc xoá mã trong "Kho sản phẩm" sẽ làm đơn cũ không gửi lại email được (`resendSelected` tra giá và link theo mã hiện tại).

## 5. Dữ liệu backend đang dùng

| Dữ liệu | Dùng ở hàm |
|---|---|
| Kho sản phẩm A–E, G | `getProduct` (tạo đơn, gửi mail, gửi lại) |
| Đơn hàng A–L | `handleCreateOrder` (ghi) |
| Đơn hàng B | `findOrderRow` (webhook) |
| Đơn hàng A–K (11 cột) | `handleWebhook`, `resendSelected` qua `rowToOrder` |
