// Seed sản phẩm + combo + cấu hình mặc định (docs/audit/08 mục 4).
//
//   npm run db:seed          chạy thử: kiểm tra 2 nguồn, in bảng dự kiến, KHÔNG ghi gì
//   npm run db:seed:apply    ghi vào database (chỉ cho phép database local)
//
// Nguồn:
//   - data/products.json             thông tin công khai (slug, mô tả, giá gạch, loại, thành phần combo)
//   - CSV tab "Kho sản phẩm"        giá thu tiền, trạng thái, deliveryUrl. Đường dẫn lấy từ SEED_PRODUCTS_CSV,
//                                    file phải nằm NGOÀI repo. Script không bao giờ in deliveryUrl.
// Lệch giá / tên / trạng thái / thành phần combo giữa 2 nguồn → dừng, không tự chọn bên nào.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLocalEnv, getPrisma, describeDatabaseUrl, isLocalDatabase } from '../lib/db.mjs';

loadLocalEnv();
const APPLY = process.argv.includes('--apply');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Cấu hình mặc định. Chỉ thêm nếu chưa có, KHÔNG ghi đè giá trị admin đã sửa.
const DEFAULT_SETTINGS = [
  ['AFFILIATE_ENABLED', 'false', 'boolean', 'Bật/tắt toàn bộ hệ thống Affiliate'],
  ['PRODUCT_COMMISSION', '0.35', 'decimal', 'Tỷ lệ hoa hồng mặc định cho mẫu lẻ'],
  ['COMBO_COMMISSION', '0.40', 'decimal', 'Tỷ lệ hoa hồng mặc định cho combo'],
  ['COOKIE_DAYS', '30', 'integer', 'Số ngày giữ cookie giới thiệu'],
  ['COMMISSION_HOLD_DAYS', '7', 'integer', 'Số ngày giữ hoa hồng trước khi duyệt (khớp chính sách hoàn tiền 7 ngày)'],
  ['MIN_PAYOUT', '100000', 'integer', 'Số dư tối thiểu để chi hoa hồng (VNĐ)'],
  ['PAYOUT_DAY', '5', 'integer', 'Ngày chi hoa hồng hằng tháng'],
  ['RISK_SAME_IP_MAX_ORDERS_PER_DAY', '3', 'integer', 'Số đơn đã thanh toán cùng ip_hash của một CTV trong một ngày để tạo cảnh báo'],
];

const fail = (msgs) => {
  console.error('\nDỪNG: phát hiện ' + msgs.length + ' lỗi, không ghi gì vào database.');
  for (const m of msgs) console.error('  - ' + m);
  process.exit(1);
};

// ---------- đọc nguồn ----------
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const csvPath = process.env.SEED_PRODUCTS_CSV;
if (!csvPath) fail(['Chưa đặt SEED_PRODUCTS_CSV (đường dẫn tới CSV tab "Kho sản phẩm", nằm ngoài repo).']);
const csvAbs = path.resolve(csvPath);
if (csvAbs.toLowerCase().startsWith(ROOT.toLowerCase() + path.sep)) {
  fail(['File CSV đang nằm trong repo. Hãy để nó ngoài thư mục dự án để tránh commit nhầm link giao file.']);
}
const json = JSON.parse(readFileSync(path.join(ROOT, 'data/products.json'), 'utf8'));
const [header, ...csvRows] = parseCsv(readFileSync(csvAbs, 'utf8'));
const EXPECTED = ['Mã SP', 'Tên', 'Giá', 'Trạng thái', 'deliveryUrl', 'Ghi chú', 'Gồm mã (chỉ dùng cho combo)'];
if (EXPECTED.some((h, i) => (header[i] || '').trim() !== h)) {
  fail([`Tiêu đề CSV không đúng. Cần: ${EXPECTED.join(' | ')}`]);
}

// ---------- kiểm tra & dựng dữ liệu ----------
const errors = [];
const sheet = new Map();
for (const [i, r] of csvRows.entries()) {
  const [code, name, price, status, deliveryUrl, , items] = r.map((x) => (x ?? '').trim());
  if (!code) { errors.push(`CSV dòng ${i + 2}: thiếu Mã SP`); continue; }
  if (sheet.has(code)) errors.push(`CSV: mã ${code} bị trùng`);
  if (!/^\d+$/.test(price)) errors.push(`CSV ${code}: giá "${price}" không phải số nguyên`);
  sheet.set(code, {
    name, price: Number(price), status, deliveryUrl,
    items: items ? items.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean) : [],
  });
}

const jsonItems = [
  ...json.products.map((p) => ({ type: 'single', code: p.id, slug: p.slug, name: p.name, description: p.description ?? null,
    price: p.price, compareAtPrice: p.compareAtPrice ?? null, status: p.status, items: [] })),
  ...json.bundles.map((b) => ({ type: 'combo', code: b.id, slug: b.slug, name: b.name, description: b.note ?? null,
    price: b.price, compareAtPrice: b.compareAtPrice ?? null, status: b.status, items: b.items.map((x) => x.toUpperCase()) })),
];
const jsonCodes = new Set(jsonItems.map((p) => p.code));
for (const code of sheet.keys()) if (!jsonCodes.has(code)) errors.push(`${code} có trong CSV nhưng không có trong products.json`);

const COPY_RE = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+\/copy$/;
function finalStatus(p, s) {
  const js = p.status, ss = s.status;
  if (js === 'hidden') return 'hidden';
  if (js === 'selling' && ss === 'selling') return 'selling';
  if (js === 'coming-soon' && ss !== 'selling') return 'coming_soon';
  errors.push(`${p.code}: trạng thái lệch (products.json "${js}", sheet "${ss}")`);
  return null;
}

const planned = [];
for (const p of jsonItems) {
  const s = sheet.get(p.code);
  if (!s) { errors.push(`${p.code} có trong products.json nhưng không có trong CSV`); continue; }
  if (s.price !== p.price) errors.push(`${p.code}: giá lệch (products.json ${p.price}, sheet ${s.price})`);
  if (s.name !== p.name) errors.push(`${p.code}: tên lệch giữa 2 nguồn`);
  const sheetType = s.items.length ? 'combo' : 'single';
  if (sheetType !== p.type) errors.push(`${p.code}: loại lệch (products.json ${p.type}, sheet ${sheetType})`);
  if (p.items.join(',') !== s.items.join(',')) errors.push(`${p.code}: thành phần combo lệch`);
  const status = finalStatus(p, s);
  if (p.type === 'single' && status === 'selling' && !COPY_RE.test(s.deliveryUrl)) {
    errors.push(`${p.code}: deliveryUrl thiếu hoặc không đúng dạng .../d/<ID>/copy`);
  }
  if (p.type === 'combo' && s.deliveryUrl) errors.push(`${p.code}: combo không được có deliveryUrl riêng`);
  planned.push({
    productCode: p.code, slug: p.slug, name: p.name, description: p.description,
    productType: p.type, price: String(s.price),
    originalPrice: p.compareAtPrice && p.compareAtPrice > s.price ? String(p.compareAtPrice) : null,
    status, deliveryUrl: s.deliveryUrl || null, items: p.items,
  });
}
const byCode = new Map(planned.map((p) => [p.productCode, p]));
for (const p of planned.filter((x) => x.productType === 'combo')) {
  for (const it of p.items) {
    const c = byCode.get(it);
    if (!c) errors.push(`${p.productCode}: thành phần ${it} không tồn tại`);
    else if (c.productType !== 'single') errors.push(`${p.productCode}: thành phần ${it} không phải mẫu lẻ`);
  }
}
if (errors.length) fail(errors);

// ---------- so với database (nếu có kết nối) ----------
const FIELDS = ['slug', 'name', 'description', 'productType', 'price', 'originalPrice', 'status', 'deliveryUrl'];
const norm = (v) => (v === null || v === undefined ? null : String(v));
let prisma = null, existing = new Map(), existingBundles = new Map();
if (process.env.DATABASE_URL) {
  if (!isLocalDatabase()) fail([`DATABASE_URL không phải database local (${describeDatabaseUrl()}). Giai đoạn 1 chỉ seed local.`]);
  prisma = getPrisma();
  try {
    for (const r of await prisma.product.findMany({ include: { bundleItems: { include: { product: true } } } })) {
      existing.set(r.productCode, r);
      existingBundles.set(r.productCode, r.bundleItems.map((b) => b.product.productCode).sort().join(','));
    }
  } catch (err) {
    fail([`Không đọc được bảng products (${err.message.split('\n')[0]}). Đã chạy npm run db:migrate chưa?`]);
  }
} else if (APPLY) {
  fail(['Thiếu DATABASE_URL, không thể ghi.']);
}

console.log(`Nguồn: products.json + ${path.basename(csvAbs)} · Database: ${prisma ? describeDatabaseUrl() : '(không kết nối, chỉ kiểm tra nguồn)'}`);
console.log('Kiểm tra 2 nguồn: 0 lỗi.\n');
console.log('Mã    Loại    Giá      Giá gạch  Trạng thái   Link giao  Gồm         Dự kiến');
for (const p of planned) {
  const ex = existing.get(p.productCode);
  let action = 'thêm mới';
  if (ex) {
    const changed = FIELDS.filter((f) => norm(ex[f]) !== norm(p[f]));
    if (p.productType === 'combo' && existingBundles.get(p.productCode) !== [...p.items].sort().join(',')) changed.push('thành phần');
    action = changed.length ? 'cập nhật: ' + changed.map((f) => (f === 'deliveryUrl' ? 'link giao (ẩn)' : f)).join(', ') : 'không đổi';
  }
  console.log(
    `${p.productCode.padEnd(6)}${p.productType.padEnd(8)}${p.price.padEnd(9)}${String(p.originalPrice ?? '-').padEnd(10)}` +
    `${String(p.status).padEnd(13)}${(p.deliveryUrl ? 'có' : '-').padEnd(11)}${(p.items.join(',') || '-').padEnd(12)}${action}`
  );
}
const have = prisma ? new Set((await prisma.setting.findMany({ select: { key: true } })).map((s) => s.key)) : new Set();
const toAdd = DEFAULT_SETTINGS.filter(([k]) => !have.has(k)).map(([k]) => k);
console.log(`\nCấu hình: ${toAdd.length ? 'sẽ thêm ' + toAdd.join(', ') : 'đã đủ, không đổi'} (không ghi đè giá trị đã có)`);

if (!APPLY) {
  console.log('\nCHẠY THỬ: chưa ghi gì. Ghi thật: npm run db:seed:apply');
  if (prisma) await prisma.$disconnect();
  process.exit(0);
}

// ---------- ghi (1 transaction) ----------
await prisma.$transaction(async (tx) => {
  const ids = new Map();
  for (const p of [...planned].sort((a, b) => (a.productType === 'single' ? -1 : 1) - (b.productType === 'single' ? -1 : 1))) {
    const data = {
      slug: p.slug, name: p.name, description: p.description, productType: p.productType,
      price: p.price, originalPrice: p.originalPrice, status: p.status, deliveryUrl: p.deliveryUrl,
    };
    const row = await tx.product.upsert({ where: { productCode: p.productCode }, create: { productCode: p.productCode, ...data }, update: data });
    ids.set(p.productCode, row.id);
  }
  for (const p of planned.filter((x) => x.productType === 'combo')) {
    const bundleId = ids.get(p.productCode);
    await tx.bundleItem.deleteMany({ where: { bundleId } });
    await tx.bundleItem.createMany({ data: p.items.map((code) => ({ bundleId, productId: ids.get(code) })) });
  }
  await tx.setting.createMany({
    data: DEFAULT_SETTINGS.map(([key, value, valueType, description]) => ({ key, value, valueType, description })),
    skipDuplicates: true,
  });
  await tx.auditLog.create({
    data: {
      action: 'seed_products', entity: 'products', entityId: 'all',
      after: planned.map((p) => ({ code: p.productCode, type: p.productType, price: p.price, status: p.status, items: p.items })),
    },
  });
});

const [nProducts, nSingle, nCombo, nItems, nSettings] = await Promise.all([
  prisma.product.count(), prisma.product.count({ where: { productType: 'single' } }),
  prisma.product.count({ where: { productType: 'combo' } }), prisma.bundleItem.count(), prisma.setting.count(),
]);
console.log(`\nĐÃ GHI. Kiểm tra sau seed: ${nProducts} sản phẩm (${nSingle} mẫu lẻ, ${nCombo} combo), ${nItems} dòng thành phần combo, ${nSettings} cấu hình.`);
await prisma.$disconnect();
