// Kiểm thử Cloudflare Worker (cf/worker.js): header giống vercel.json, IP chỉ lấy từ CF-Connecting-IP, tệp tĩnh đi qua ASSETS.
// Chạy: npm run test:cf
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { makeWorker, headersFor } from '../cf/worker.js';
import { createGas, seedLegacy, BASE_PROPS, payosHandler } from './gas/fake-google.mjs';

const SITE = 'https://o-tinh-staging.example.workers.dev';
const ENV_BASE = { GAS_URL: 'https://script.google.com/macros/s/TEST/exec', GATEWAY_SECRET: BASE_PROPS.GATEWAY_SECRET, IP_HASH_SALT: 'salt-ip', SITE_URL: SITE };

function setup() {
  const gas = createGas({ props: { ...BASE_PROPS, DATA_MODE: 'v2' } });
  gas.state.fetchHandler = payosHandler(gas);
  seedLegacy(gas);
  gas.g.setupSchema();
  gas.g.migrateCatalog();
  const seen = [];
  const worker = makeWorker(async (url, opt) => {
    seen.push(JSON.parse(opt.body));
    return new Response(JSON.stringify(gas.post(JSON.parse(opt.body))), { status: 200 });
  });
  const assets = [];
  const env = { ...ENV_BASE, ASSETS: { fetch: async (req) => { assets.push(new URL(req.url).pathname); return new Response('<html>tệp tĩnh</html>', { headers: { 'content-type': 'text/html' } }); } } };
  return { worker, env, seen, assets };
}

test('CF1 Header của /ctv, /admin, /api, /catalog.json giống vercel.json', async () => {
  const { worker, env, assets } = setup();
  const ctv = await worker.fetch(new Request(SITE + '/ctv/'), env);
  assert.equal(await ctv.text(), '<html>tệp tĩnh</html>');
  assert.deepEqual(assets, ['/ctv/']);
  assert.match(ctv.headers.get('content-security-policy'), /script-src 'self';/);
  assert.equal(ctv.headers.get('x-frame-options'), 'DENY');
  assert.equal(ctv.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(ctv.headers.get('cache-control'), 'no-store');
  const adm = await worker.fetch(new Request(SITE + '/admin/dang-nhap/'), env);
  assert.equal(adm.headers.get('referrer-policy'), 'no-referrer');
  const cat = await worker.fetch(new Request(SITE + '/catalog.json'), env);
  assert.equal(cat.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.equal(headersFor('/').length, 0);
  assert.equal(headersFor('/san-pham/ot01/').length, 0);
});

test('CF2 /api/gw: GET bị từ chối, đường /api khác trả 404, không chạm tệp tĩnh', async () => {
  const { worker, env, assets } = setup();
  const get = await worker.fetch(new Request(SITE + '/api/gw'), env);
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal((await worker.fetch(new Request(SITE + '/api/khac', { method: 'POST' }), env)).status, 404);
  assert.deepEqual(assets, []);
});

test('CF3 ip_hash chỉ tính từ CF-Connecting-IP; x-real-ip / x-forwarded-for do trình duyệt gửi bị bỏ', async () => {
  const { worker, env, seen } = setup();
  const res = await worker.fetch(new Request(SITE + '/api/gw', {
    method: 'POST',
    headers: { origin: SITE, 'content-type': 'text/plain;charset=utf-8', 'cf-connecting-ip': '203.0.113.50', 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' },
    body: JSON.stringify({ action: 'order.create', data: { code: 'OT01', name: 'Khách', email: 'k@example.test' } }),
  }), env);
  const body = await res.json();
  assert.equal(body.ok, true, JSON.stringify(body));
  assert.match(body.data.checkoutUrl, /pay\.payos\.vn/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const expected = createHmac('sha256', ENV_BASE.IP_HASH_SALT).update('ip|203.0.113.50').digest('hex');
  assert.equal(seen.at(-1).ip_hash, expected);
});

test('CF4 Origin lạ bị chặn như trên Vercel', async () => {
  const { worker, env } = setup();
  const res = await worker.fetch(new Request(SITE + '/api/gw', {
    method: 'POST', headers: { origin: 'https://evil.example', 'cf-connecting-ip': '203.0.113.5' }, body: JSON.stringify({ action: 'auth.me', data: {} }),
  }), env);
  assert.equal(res.status, 403);
});
