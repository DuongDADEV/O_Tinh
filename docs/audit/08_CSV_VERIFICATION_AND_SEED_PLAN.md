# 08 · Kiểm tra CSV xuất từ spreadsheet và kế hoạch seed sản phẩm

Ngày: 29/11/2026. Nguồn: `E:\NexFlow\orders_redacted.csv` (7 dòng) và `E:\NexFlow\products_redacted.csv` (6 dòng), do chủ shop xuất từ "Dsach KH mua Template final". Chỉ đọc bằng script, không sửa file nguồn. File này không chép lại thông tin cá nhân hay link giao file nào.

## 0. CẢNH BÁO: hai file "redacted" chưa được che

Tên file ghi `_redacted` nhưng nội dung **vẫn còn nguyên**:

| File | Dữ liệu nhạy cảm còn trong file |
|---|---|
| `orders_redacted.csv` | Họ tên, email, SĐT đầy đủ của cả 7 đơn |
| `products_redacted.csv` | 4 link giao file dạng `…/d/<ID>/copy` đầy đủ |

Hai file đang nằm ngoài repo (`E:\NexFlow\`), nên không có nguy cơ bị commit nhầm. Đề xuất:
1. Không gửi, không tải hai file này lên dịch vụ nào, không chép vào repo.
2. Đổi tên thành tên phản ánh đúng nội dung (ví dụ bỏ chữ `_redacted`), để sau này không ai tưởng là an toàn.
3. Nếu cần bản đã che thật để chia sẻ, mình có thể tạo bản che bằng script trong thư mục riêng khi bạn cho phép.

## 1. Đối chiếu với báo cáo kiểm toán (01–07)

| Điểm kiểm tra | Báo cáo trước | CSV | Kết luận |
|---|---|---|---|
| Số cột "Đơn hàng" | 12 (A–L) | 12, mọi dòng đủ 12 ô | Khớp |
| Số đơn | 7 | 7 | Khớp |
| Trạng thái | 5 đã thanh toán, 2 chờ | 5 / 2 | Khớp |
| Doanh thu đã thanh toán | 338.000đ | 338.000đ | Khớp |
| orderCode trùng | 0 | 0 | Khớp |
| Email / SĐT khác nhau | 3 / 2 | 3 / 2 | Khớp |
| Email có nhiều họ tên | 2 | 2 | Khớp |
| Cột L trống ở đơn cũ | 4 đơn đầu | 4 trống, 2 "Có", 1 "Không" | Khớp |
| Số cột "Kho sản phẩm" | 7 (A–G) | 7 | Khớp |
| Giá, tên, trạng thái, thành phần combo so với `products.json` | Khớp | Khớp cả 6 mã | Khớp |
| deliveryUrl | Mẫu lẻ có, combo trống | Đúng vậy, cả 4 link đều dạng `/copy` | Khớp |
| **Cột J "Thời điểm gửi mail"** | Kiểu ngày giờ | **Chỉ có ngày** (`dd/mm/yyyy`), 0/5 dòng có giờ | **KHÁC, cần xác nhận** |
| Múi giờ | Spreadsheet `Etc/GMT-7` | CSV không ghi múi giờ | Bổ sung: phải giả định giờ VN khi nhập |

**Giải thích khác biệt cột J:** code ghi `new Date()` (đủ ngày giờ). Nhưng khi xuất CSV, Google Sheets ghi theo **định dạng hiển thị** của ô, mà cột J đang hiển thị dạng chỉ ngày. [GIẢ ĐỊNH] Giờ vẫn còn trong spreadsheet, chỉ mất khi xuất.

Hệ quả: nếu nhập từ CSV thì `paid_at` và `delivered_at` chỉ chính xác đến ngày. Vì cả 7 đơn là đơn thử, ảnh hưởng hiện tại bằng 0. Với đơn thật sau này, trước khi xuất hãy đổi định dạng cột J sang "Ngày giờ" (Định dạng → Số → Ngày giờ), hoặc đọc bằng API ở chế độ giá trị gốc.

## 2. Kiểu dữ liệu thực tế và kiểu MySQL đề xuất

### 2.1. Tab "Đơn hàng"

| Cột | Dạng trong CSV | Độ dài tối đa thấy được | Giới hạn trong code | MySQL đề xuất | Ghi chú chuyển đổi |
|---|---|---|---|---|---|
| A Thời gian tạo | `dd/mm/yyyy HH:MM:SS` | 19 | — | `orders.created_at DATETIME(3)` (UTC) | Đọc theo giờ VN (UTC+7) rồi trừ 7 giờ |
| B Mã đơn | Số nguyên 14 chữ số | 14 | `Date.now()` + 1 số | `orders.order_code BIGINT UNSIGNED UNIQUE` | Giá trị lớn nhất 17.950.588.178.384, nhỏ hơn giới hạn payOS và giới hạn số nguyên an toàn của JS (9.007.199.254.740.991). Prisma trả kiểu `BigInt`, phải đổi sang chuỗi khi trả JSON. |
| C Mã SP | Chuỗi 4 ký tự | 4 | — | `order_items.product_code VARCHAR(10)` + `product_id` FK | Tra `products` theo mã |
| D Tên SP | Chuỗi | 19 | — | `order_items.product_name VARCHAR(150)` | Lưu nguyên trạng lúc mua |
| E Số tiền | Số nguyên, không dấu phân cách | 6 | — | `DECIMAL(12,0)` | Chép thẳng |
| F Họ tên | Chuỗi Unicode | 16 | 100 | `orders.buyer_name VARCHAR(100)` | Cắt khoảng trắng |
| G Email | Email | 30 | 120 | `orders.buyer_email VARCHAR(254)`, `customers.email VARCHAR(254) UNIQUE` | Chữ thường. Ghi nhận theo email: dữ liệu thật có 2 email ứng với nhiều họ tên. |
| H SĐT / Zalo | `+84` + 9 số (100%) | 12 | 20 | `VARCHAR(20)` | Đề xuất chuẩn hoá về `0xxxxxxxxx` khi lưu, để so khớp self-purchase. Giữ nguyên bản gốc trong `buyer_phone_raw` nếu cần. |
| I Trạng thái | 2 giá trị | 14 | 3 giá trị trong code | `payment_status`, `order_status` (ENUM) | Bảng ánh xạ ở file 05 mục 2 |
| J Thời điểm gửi mail | Chỉ ngày | 10 | — | `delivered_at DATETIME(3) NULL` | Xem mục 1. Ghi `paid_at` = `delivered_at` kèm cờ ước lượng. |
| K Ghi chú | Trống 100% | 0 | — | `last_error VARCHAR(500) NULL` | — |
| L Đồng ý khuyến mãi | `Có` / `Không` / trống | 5 | — | `customers.marketing_opt_in BOOL` + `opt_in_at` | Trống coi là `false` (đơn tạo trước khi có ô tích) |

### 2.2. Tab "Kho sản phẩm"

| Cột | Dạng | MySQL đề xuất | Ghi chú |
|---|---|---|---|
| A Mã SP | `OTnn` / `CBnn` | `products.product_code VARCHAR(10) UNIQUE` | — |
| B Tên | Chuỗi | `products.name VARCHAR(150)` | Khớp `products.json` |
| C Giá | Số nguyên | `products.price DECIMAL(12,0)` | Khớp `products.json` |
| D Trạng thái | `selling` | `products.status ENUM` | Xem mục 3.3 |
| E deliveryUrl | Link `/copy` hoặc trống | `products.delivery_url VARCHAR(500) NULL` | **Dữ liệu bí mật.** Xem mục 3.4. |
| F Ghi chú | Chuỗi | Không nhập | OT04, CB02 còn ghi "Đang để draft", đã lỗi thời |
| G Gồm mã | `"OT01,OT02"` (có ngoặc kép trong CSV) | Bảng `bundle_items` | Tách theo dấu phẩy |

## 3. Cấu trúc mẫu lẻ và combo

### 3.1. Kết quả kiểm tra

| Combo | Gồm | Mỗi thành phần tồn tại? | Thành phần là mẫu lẻ? | Khớp `products.json`? |
|---|---|---|---|---|
| CB01 | OT01, OT02 | Có | Có | Có |
| CB02 | OT01, OT04 | Có | Có | Có |

Không có combo lồng combo. Không có combo nào có `deliveryUrl` riêng, đúng vì email giao link của từng mẫu thành phần.

### 3.2. Quy tắc suy ra loại sản phẩm

- Cột G có giá trị thì là `product_type = 'combo'`, ngược lại là `single`.
- Ở `products.json`, combo nằm trong mảng `bundles`, mẫu lẻ nằm trong `products`.
- Seed sẽ kiểm tra **hai cách suy ra phải cho cùng kết quả**, sai thì dừng.

### 3.3. Ánh xạ trạng thái

| `products.json` | Sheet | MySQL `products.status` | Ý nghĩa |
|---|---|---|---|
| `selling` | `selling` | `selling` | Hiện trên web và mua được |
| `coming-soon` | (không `selling`) | `coming_soon` | Hiện nhãn "Sắp có", không mua được |
| `hidden` | (bất kỳ) | `hidden` | Không hiện, không mua |
| (không có) | `draft` | `draft` | Chưa mở bán |

Khi hai nguồn lệch nhau (ví dụ JSON `selling` mà sheet `draft`, như sự cố OT04), seed **dừng và báo lỗi**, không tự chọn bên nào.

### 3.4. Giá gạch

Sheet không có giá gạch. `original_price` lấy từ `compareAtPrice` trong `products.json`:
- OT01 99.000, OT02 119.000, OT03 109.000, OT04 99.000.
- CB01 218.000, CB02 128.000.

## 4. Quy trình seed sản phẩm (chưa chạy)

### 4.1. Nguyên tắc

1. **Không đưa dữ liệu bí mật vào repo.** File seed trong repo chỉ chứa dữ liệu đã công khai trong `products.json`. `delivery_url` nạp từ một file nằm ngoài repo, đường dẫn truyền qua biến môi trường. Script không bao giờ in link ra màn hình.
2. **Chạy lại được nhiều lần mà không sinh trùng.** Dùng upsert theo `product_code`. `bundle_items` xoá và tạo lại trong cùng transaction cho từng combo.
3. **Chạy thử trước.** Mặc định chỉ in bảng so sánh, không ghi gì. Muốn ghi phải truyền cờ rõ ràng `--apply`.
4. **Chỉ chạy trên database local** ở Giai đoạn 1. Script từ chối chạy nếu `DATABASE_URL` không trỏ tới `localhost` hoặc `127.0.0.1`, trừ khi có cờ riêng cho production (dùng ở giai đoạn sau, cần bạn duyệt).
5. **Không nhập đơn hàng.** Cả 7 đơn là đơn thử (xác nhận 29/11).

### 4.2. Nguồn dữ liệu

| Trường | Nguồn | Bắt buộc khớp với |
|---|---|---|
| `product_code`, `slug`, `name`, `description`, `product_type`, `original_price`, thành phần combo | `data/products.json` | Tên, loại và thành phần combo trong CSV sheet |
| `price`, `status` | CSV "Kho sản phẩm" | `products.json` (giá phải bằng nhau) |
| `delivery_url` | CSV "Kho sản phẩm", đọc từ đường dẫn ngoài repo | Phải có với mẫu lẻ đang `selling`. Phải trống với combo. Phải là dạng `/d/<ID>/copy`. |

### 4.3. Các bước

```
1. Đọc products.json và CSV (đường dẫn từ biến môi trường SEED_PRODUCTS_CSV)
2. Kiểm tra:
   - mã trùng, mã có trong nguồn này mà thiếu trong nguồn kia
   - giá, tên, trạng thái, loại, thành phần combo khớp giữa 2 nguồn
   - thành phần combo tồn tại và là mẫu lẻ
   - deliveryUrl đúng quy tắc ở mục 4.2
   Lỗi bất kỳ → dừng, in danh sách lỗi (không in link)
3. In bảng dự kiến: mã | thêm mới / cập nhật / không đổi | các trường thay đổi
4. Nếu có --apply: mở transaction
   upsert 4 mẫu lẻ → upsert 2 combo → làm lại bundle_items → ghi audit_logs (action = 'seed_products')
   commit
5. Kiểm tra sau seed: 6 sản phẩm, 4 single, 2 combo, 4 dòng bundle_items, tổng giá khớp nguồn
```

### 4.4. Kết quả dự kiến khi seed dữ liệu hiện tại

| Mã | Loại | Giá | Giá gạch | Trạng thái | Có delivery_url | Gồm |
|---|---|---|---|---|---|---|
| OT01 | single | 69.000 | 99.000 | selling | Có | — |
| OT02 | single | 79.000 | 119.000 | selling | Có | — |
| OT03 | single | 75.000 | 109.000 | selling | Có | — |
| OT04 | single | 59.000 | 99.000 | selling | Có | — |
| CB01 | combo | 129.000 | 218.000 | selling | Không | OT01, OT02 |
| CB02 | combo | 109.000 | 128.000 | selling | Không | OT01, OT04 |

Kiểm tra chạy thử trên CSV hiện tại: **0 lỗi, 0 lệch** (script kiểm tra chạy ngày 29/11, không ghi gì).

### 4.5. Tệp cần thêm khi được phép bắt đầu Giai đoạn 1 (chưa tạo)

- `prisma/schema.prisma`, `prisma/seed.mjs` (JavaScript ESM, theo dự án)
- `.env.example` (chỉ tên biến, không có giá trị thật)
- Bổ sung `.gitignore`: `.env`, `*.csv`, `private/`

## 5. Cần bạn xác nhận

1. Khác biệt cột J: bạn đồng ý cách xử lý ở mục 1 không? Hiện không ảnh hưởng vì toàn bộ là đơn thử.
2. Chuẩn hoá SĐT về dạng `0xxxxxxxxx` khi lưu vào MySQL: đồng ý không?
3. Bảng ánh xạ trạng thái ở mục 3.3, đặc biệt quy tắc "hai nguồn lệch thì dừng": đồng ý không?
4. Xử lý hai file CSV chưa che như mục 0.
