// Ghép apps-script/src/*.js → apps-script/dist/Code.gs (một file để dán vào trình soạn thảo Apps Script).
// Chạy: npm run gas:build
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'apps-script', 'src');
const OUT = path.join(ROOT, 'apps-script', 'dist');

// Thông tin danh mục CÔNG KHAI từ data/products.json (không có link giao file)
const data = JSON.parse(readFileSync(path.join(ROOT, 'data', 'products.json'), 'utf8'));
const meta = {
  products: data.products.filter((p) => p.status !== 'hidden').map((p) => ({
    code: p.id, slug: p.slug, name: p.name, kind: 'single', price: p.price, original_price: p.compareAtPrice || null,
  })),
  bundles: data.bundles.filter((b) => b.status !== 'hidden').map((b) => ({
    code: b.id, slug: b.slug, name: b.name, kind: 'combo', price: b.price, original_price: b.compareAtPrice || null, items: b.items,
  })),
};

const files = readdirSync(SRC).filter((f) => f.endsWith('.js')).sort();
const parts = [
  '// ===== FILE SINH TỰ ĐỘNG bởi apps-script/build.mjs — KHÔNG SỬA TRỰC TIẾP. Sửa apps-script/src/ rồi chạy npm run gas:build =====',
  `// Sinh lúc ${new Date().toISOString()} từ ${files.length} file nguồn`,
  `var CATALOG_META_BUILD = ${JSON.stringify(meta)};`,
  ...files.map((f) => `\n// ===== ${f} =====\n` + readFileSync(path.join(SRC, f), 'utf8')),
];
const code = parts.join('\n');
new vm.Script(code, { filename: 'Code.gs' }); // báo lỗi cú pháp ngay khi build
mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, 'Code.gs'), code);
writeFileSync(path.join(OUT, 'appsscript.json'), JSON.stringify({
  timeZone: 'Asia/Ho_Chi_Minh',
  dependencies: {},
  exceptionLogging: 'STACKDRIVER',
  runtimeVersion: 'V8',
  webapp: { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' },
}, null, 2) + '\n');
console.log(`Đã ghép ${files.length} file → apps-script/dist/Code.gs (${code.split('\n').length} dòng)`);
