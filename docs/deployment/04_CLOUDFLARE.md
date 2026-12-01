# Triển khai 04 · Chạy trên Cloudflare Workers (thay cho Vercel)

Trạng thái: **thử nghiệm**. Production vẫn ở Vercel. Chưa chuyển cho tới khi qua Staging và chủ shop duyệt.

## Kiến trúc

| Thành phần | Vercel | Cloudflare |
|---|---|---|
| Website tĩnh (`dist/`) | Static | Workers Static Assets (không tính lượt Worker) |
| Gateway `/api/gw` | `api/gw.js` (Node function) | `cf/worker.js` gọi lại đúng `handle()` của `api/gw.js` |
| IP khách để tính `ip_hash` | `x-real-ip` / `x-forwarded-for` do Vercel đặt | `CF-Connecting-IP`, Worker ghi đè `x-real-ip` và xoá `x-forwarded-for` do trình duyệt gửi |
| Header bảo mật `/ctv`, `/admin`, `/api`, `/catalog.json` | `vercel.json` | Worker đọc lại chính `vercel.json` |
| Apps Script, Google Sheets, payOS | giữ nguyên | giữ nguyên |

Cấu hình nằm ở `wrangler.toml`. Kiểm thử: `npm run test:cf` (đã nằm trong `npm test`).

## Giới hạn quan trọng: gói Free không đủ cho đăng nhập

Gateway băm mật khẩu bằng scrypt (N=32768), tốn khoảng **75 ms CPU** mỗi lần (đo trên máy dev). Đăng ký, đăng nhập, đặt lại mật khẩu cần 1 lần; đổi mật khẩu cần 2 lần.

- **Workers Free:** 10 ms CPU mỗi yêu cầu và 100.000 yêu cầu/ngày. Đăng nhập CTV/Admin sẽ lỗi 1102 (vượt CPU). Trang bán hàng và mua hàng vẫn chạy.
- **Workers Paid (5 USD/tháng):** 30 giây CPU mỗi yêu cầu, gồm 10 triệu yêu cầu/tháng. Chạy đủ tính năng, code không đổi.

Nguồn: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/).

## Chạy thử trên máy

```powershell
npm run cf:dev
```

Cần tệp `.dev.vars` (đã nằm trong `.gitignore`) với `GAS_URL`, `GATEWAY_SECRET`, `IP_HASH_SALT`, `SITE_URL=http://localhost:8787`. Dùng giá trị giả nếu chỉ xem giao diện.

## Triển khai Staging (chủ shop làm các bước cần đăng nhập)

1. Tạo tài khoản Cloudflare (miễn phí) nếu chưa có. Chọn gói Workers (Free hoặc Paid) theo mục trên.
2. Đăng nhập wrangler (mở trình duyệt để bạn tự đăng nhập):
   ```powershell
   npx --yes wrangler@4.163.0 login
   ```
3. Lần deploy đầu để biết địa chỉ `*.workers.dev`:
   ```powershell
   npm run build; npm run cf:deploy
   ```
4. Nhập khoá **trực tiếp trong terminal**, không gửi qua chat. Mỗi lệnh sẽ hỏi giá trị:
   ```powershell
   npx --yes wrangler@4.163.0 secret put GAS_URL
   ```
   ```powershell
   npx --yes wrangler@4.163.0 secret put GATEWAY_SECRET
   ```
   ```powershell
   npx --yes wrangler@4.163.0 secret put IP_HASH_SALT
   ```
   - `GAS_URL`, `GATEWAY_SECRET`: lấy từ Apps Script **Staging** (giống biến Preview trên Vercel).
   - `IP_HASH_SALT`: chuỗi mới, tạo bằng `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
5. Dựng lại với địa chỉ thật rồi deploy, kèm `SITE_URL` là biến thường:
   ```powershell
   $env:SITE_URL = "https://o-tinh-staging.<tên-tài-khoản>.workers.dev"; npm run build; npx --yes wrangler@4.163.0 deploy --var SITE_URL:$env:SITE_URL
   ```
6. **Khoá địa chỉ thử:** Cloudflare → Workers → `o-tinh-staging` → Settings → Domains & Routes → `workers.dev` → bật **Cloudflare Access**. Không như Preview của Vercel, `workers.dev` mặc định ai cũng mở được, mà bản này nối payOS thật.
7. Nghiệm thu theo `docs/affiliate/06_TESTING_AND_ACCEPTANCE.md`, tối thiểu bước 1, 2, 4, 5 và 13.

Lưu ý: Script Property `SITE_URL` của Apps Script Staging vẫn trỏ Preview Vercel, nên trang quay về sau payOS và link trong mail đặt lại mật khẩu sẽ mở bản Vercel. Muốn thử trọn trên Cloudflare thì đổi Script Property đó sang địa chỉ `workers.dev`.

## Chuyển Production (chưa làm)

- Tên miền `otinhsheet.store`: chuyển DNS sang Cloudflare (đổi nameserver ở Long Vân), gắn vào Worker qua Custom Domain, gỡ khỏi Vercel.
- Đổi `name` trong `wrangler.toml` (hoặc thêm `[env.production]`), nhập khoá Production mới.
- Cập nhật `SITE_URL` (Vercel/Cloudflare, Apps Script, `site.config.json`) và trang quay về payOS cùng lúc, thử 1 đơn nhỏ. Không đổi URL webhook payOS.
