// Chạy thử website + API ở máy: http://localhost:4174   (npm run dev:api)
// - Phục vụ dist/ như Vercel, gọi các Function trong api/ theo đường dẫn (/api/orders → api/orders.js)
// - CHỈ Ở MÁY: trang /mua/* được trỏ orderEndpoint sang /api/orders để thử luồng mới.
//   Bản build và production không bị đổi.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadLocalEnv } from '../lib/db.mjs';

loadLocalEnv();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 4174);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.xml': 'application/xml',
  '.txt': 'text/plain', '.mp4': 'video/mp4', '.json': 'application/json',
};

async function callApi(req, res, pathname) {
  const file = path.join(ROOT, 'api', pathname.replace(/^\/api\//, '') + '.js');
  if (!file.startsWith(path.join(ROOT, 'api'))) return send(res, 404, 'Not found');
  let mod;
  try {
    mod = await import(pathToFileURL(file).href);
  } catch {
    return send(res, 404, JSON.stringify({ error: 'Không có API này' }));
  }
  const handler = mod[req.method];
  if (!handler) return send(res, 405, JSON.stringify({ error: 'Method not allowed' }));
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  headers.set('x-forwarded-for', req.socket.remoteAddress || '');
  const request = new Request(`http://localhost:${PORT}${req.url}`, {
    method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
  });
  const response = await handler(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(body);
}

createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try {
    if (pathname.startsWith('/api/')) return await callApi(req, res, pathname);
    let file = path.join(DIST, pathname);
    if (!file.startsWith(DIST)) return send(res, 404, 'Not found', 'text/plain');
    if ((await stat(file).catch(() => null))?.isDirectory()) file = path.join(file, 'index.html');
    let body = await readFile(file);
    if (pathname.startsWith('/mua/') && file.endsWith('.html')) {
      body = Buffer.from(body.toString('utf8').replace(/("orderEndpoint":)"[^"]*"/, '$1"/api/orders"'));
    }
    send(res, 200, body, TYPES[path.extname(file)] || 'application/octet-stream');
  } catch (err) {
    if (err?.code === 'ENOENT') {
      const nf = await readFile(path.join(DIST, '404.html')).catch(() => 'Not found');
      return send(res, 404, nf, 'text/html; charset=utf-8');
    }
    console.error(err);
    send(res, 500, JSON.stringify({ error: 'Lỗi máy chủ thử' }));
  }
}).listen(PORT, () => console.log(`Website + API chạy thử: http://localhost:${PORT}  (mail: ${process.env.MAIL_DRIVER || 'log'})`));
