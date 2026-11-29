# 02 · Theo dõi link giới thiệu và luồng đặt hàng

## Link giới thiệu

`https://<site>/?ref=MÃCTV` hoặc `https://<site>/san-pham/<slug>/?ref=MÃCTV` (Dashboard CTV → Link giới thiệu tạo sẵn và có nút Sao chép).

```
Trình duyệt mở ?ref=MÃ
  → app.js: gỡ ?ref khỏi thanh địa chỉ (giữ utm_*), POST /api/gw {action:"aff.click", code, landing_page, product_code}
  → Gateway: tính ip_hash/ua_hash (HMAC, IP_HASH_SALT), ký gói tin, gọi Apps Script
  → Apps Script Affiliate.click: AFFILIATE_ENABLED? CTV approved? chống lặp cùng IP trong thời gian ngắn
      → ghi affiliate_clicks (click_id ngẫu nhiên), trả click_id + cookie_days
  → Gateway đặt cookie __Host-ot_ref=<click_id>; HttpOnly; Secure; SameSite=Strict; Max-Age=COOKIE_DAYS (đặt bởi lời gọi cùng trang nên Strict vẫn hoạt động)
```

JavaScript của trang **không đọc được** cookie giới thiệu; trình duyệt chỉ gửi kèm khi gọi `/api/gw` cùng domain.

## Đặt hàng

```
Form /mua/<slug>/ (giữ nguyên trường: code, name, email, phone, promo)
  → app.js: POST /api/gw {action:"order.create"}   (gatewayEndpoint trong site.config.json)
      ├─ 404/405 hoặc code NOT_READY (Gateway chưa cấu hình / GAS chưa bật) → gọi thẳng orderEndpoint cũ (luồng hiện tại)
      └─ OK → Gateway gắn click_id từ cookie → Apps Script
            DATA_MODE=legacy → legacyCreateOrder (y hệt Code.gs đang chạy, ghi tab "Đơn hàng")
            DATA_MODE=v2     → Orders.create: giá lấy từ tab products/combos (không tin trình duyệt),
                                attribution + chốt tỷ lệ, ghi orders, tạo link payOS
  → chuyển khách sang checkoutUrl của payOS
```

Chỉ quay về đường cũ khi **chắc chắn chưa có đơn nào được tạo** (Gateway không tồn tại hoặc báo NOT_READY). Lỗi 5xx khác hiển thị lỗi, không gửi lại, tránh tạo hai đơn.

## Thanh toán

- Webhook payOS (URL hiện tại, **không đổi**) → `doPost` nhận `data + signature` → kiểm chữ ký checksum, khớp số tiền, idempotent theo `payment_events.event_key`.
- Đơn `paid` → giao mail (khoá `delivery_locked_at` 2 phút chống gửi trùng) → tạo hoa hồng nếu có CTV.
- Job `reconcilePendingOrders` mỗi 15 phút hỏi payOS `GET /v2/payment-requests/{orderCode}` cho đơn còn chờ, phòng khi webhook bị mất (Apps Script luôn trả 200 nên payOS không tự gửi lại).

## Tương thích ngược `doPost`

| Gói tin | Xử lý |
|---|---|
| `{gw:1,…,sig}` | Gateway (HMAC `GATEWAY_SECRET`, lệch giờ ≤ 5 phút, chống phát lại nonce 10 phút) |
| `{payload, sig}` | `handleSendMail` cũ (MAIL_SHARED_SECRET) |
| `{data, signature}` | Webhook payOS |
| còn lại | Form cũ gọi thẳng (`legacyCreateOrder` / `Orders.create` theo DATA_MODE) |
