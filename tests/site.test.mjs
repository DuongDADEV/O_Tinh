// Kiểm thử hồi quy website tĩnh (build → dist/). Chạy: npm run test:site
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const read = (rel) => readFile(path.join(DIST, rel), 'utf8');
const data = JSON.parse(await readFile(path.join(ROOT, 'data/products.json'), 'utf8'));
const config = JSON.parse(await readFile(path.join(ROOT, 'site.config.json'), 'utf8'));
const money = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';

execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], { cwd: ROOT, stdio: 'pipe' });

test('S1 trang chủ: giá, thẻ sản phẩm, menu cũ + nút Affiliate', async () => {
  const html = await read('index.html');
  for (const p of data.products.filter((x) => x.status === 'selling')) {
    assert.ok(html.includes(money(p.price)), 'thiếu giá ' + p.id);
    assert.ok(html.includes(`/san-pham/${p.slug}/`), 'thiếu link ' + p.id);
  }
  for (const b of data.bundles.filter((x) => x.status === 'selling')) assert.ok(html.includes(money(b.price)), 'thiếu giá combo ' + b.id);
  for (const a of ['/#san-pham', '/#combo', '/#cach-mua', '/#faq']) assert.ok(html.includes(`href="${a}"`), 'menu mất ' + a);
  assert.match(html, /<a class="nav-cta" href="\/ctv\/dang-ky\/" data-aff-cta>Đăng ký Affiliate<\/a>/);
  assert.ok(html.includes('href="/dieu-khoan-ctv/"'), 'footer thiếu Điều khoản CTV');
  assert.ok(!html.includes('noindex'), 'trang chủ không được noindex');
});

test('S2 trang mua: form giữ nguyên trường, cấu hình có orderEndpoint (dự phòng) và gatewayEndpoint', async () => {
  const p = data.products.find((x) => x.status === 'selling');
  const html = await read(`mua/${p.slug}/index.html`);
  for (const n of ['code', 'name', 'email', 'phone', 'promo']) assert.ok(html.includes(`name="${n}"`), 'thiếu trường ' + n);
  const m = html.match(/window\.OT_CONFIG=(\{[^<]*\});/);
  assert.ok(m, 'thiếu OT_CONFIG');
  const cfg = JSON.parse(m[1]);
  assert.equal(cfg.orderEndpoint, config.orderEndpoint);
  assert.equal(cfg.gatewayEndpoint, config.gatewayEndpoint);
  assert.ok(html.includes(money(p.price)));
});

test('S3 trang CTV/Admin: tồn tại, noindex, không có script nội tuyến, nạp đúng JS', async () => {
  const pages = {
    'ctv/dang-ky/index.html': 'account', 'ctv/dang-nhap/index.html': 'account', 'ctv/quen-mat-khau/index.html': 'account',
    'ctv/index.html': 'ctv', 'admin/dang-nhap/index.html': 'account', 'admin/index.html': 'admin',
  };
  for (const [rel, js] of Object.entries(pages)) {
    const html = await read(rel);
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'), rel + ' thiếu noindex');
    assert.ok(html.includes(`src="/assets/${js}.js"`), rel + ' thiếu ' + js + '.js');
    assert.ok(html.includes('src="/assets/otgw.js"'), rel + ' thiếu otgw.js');
    assert.ok(html.includes('/assets/dashboard.css'), rel + ' thiếu dashboard.css');
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].filter((s) => !/application\/ld\+json/.test(s[0]));
    assert.equal(inline.length, 0, rel + ' có script nội tuyến (bị CSP chặn)');
  }
  const reg = await read('ctv/dang-ky/index.html');
  for (const n of ['full_name', 'email', 'phone', 'password', 'password_confirm', 'agree_terms']) assert.ok(reg.includes(`name="${n}"`), 'đăng ký thiếu ' + n);
  const forgot = await read('ctv/quen-mat-khau/index.html');
  assert.match(forgot, /data-show-on="reset" hidden/);
  assert.match(forgot, /name="new_password" type="password" required minlength="10" maxlength="128" autocomplete="new-password" disabled/);
});

test('S4 Điều khoản CTV công khai, có trong sitemap; robots chặn /ctv /admin /api', async () => {
  const terms = await read('dieu-khoan-ctv/index.html');
  assert.ok(!terms.includes('noindex'));
  assert.ok(terms.includes('35%') && terms.includes('40%') && terms.includes('30 ngày'));
  const sm = await read('sitemap.xml');
  assert.ok(sm.includes('/dieu-khoan-ctv/'));
  assert.ok(!/\/ctv\/|\/admin\//.test(sm), 'sitemap không được chứa /ctv/ hay /admin/');
  const robots = await read('robots.txt');
  for (const d of ['/ctv/', '/admin/', '/api/']) assert.ok(robots.includes('Disallow: ' + d));
});

test('S5 catalog.json: đủ mã/giá, KHÔNG có link giao file', async () => {
  const raw = await read('catalog.json');
  assert.ok(!/docs\.google\.com|deliveryUrl|delivery_url|\/copy/.test(raw), 'catalog.json lộ link giao file');
  const cat = JSON.parse(raw);
  const by = Object.fromEntries(cat.items.map((i) => [i.code, i]));
  for (const p of data.products.filter((x) => x.status === 'selling')) assert.equal(by[p.id].price, p.price);
  for (const b of data.bundles.filter((x) => x.status === 'selling')) {
    assert.equal(by[b.id].price, b.price);
    assert.deepEqual(by[b.id].items, b.items);
    assert.equal(by[b.id].type, 'combo');
  }
});

test('S6 chính sách bảo mật nhắc cookie giới thiệu và dữ liệu CTV', async () => {
  const html = await read('chinh-sach-bao-mat/index.html');
  assert.ok(html.includes('Cookie giới thiệu'));
  assert.ok(html.includes('Dữ liệu của Cộng tác viên'));
});

test('S7 không có khoá bí mật trong dist', async () => {
  const walk = async (dir) => (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => {
    const f = path.join(dir, e.name);
    return e.isDirectory() ? walk(f) : [f];
  }))).flat();
  const files = (await walk(DIST)).filter((f) => /\.(html|js|json|xml|txt|css)$/.test(f));
  for (const f of files) {
    const s = await readFile(f, 'utf8');
    assert.ok(!/PAYOS_(API|CHECKSUM)_KEY\s*[:=]\s*['"][^'"]{8,}|GATEWAY_SECRET\s*[:=]\s*['"][^'"]{8,}|PASSWORD_PEPPER\s*[:=]\s*['"]/.test(s), 'nghi lộ bí mật: ' + f);
  }
});
