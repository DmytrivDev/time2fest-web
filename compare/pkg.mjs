// Локальний сервер пакета: node pkg.mjs <тека> <порт> <prefest|festive>
import http from 'node:http'; import { createReadStream, existsSync, statSync } from 'node:fs'; import { join, extname } from 'node:path';
const [root, port, state] = process.argv.slice(2);
const T = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.webm':'video/webm','.mp4':'video/mp4','.ico':'image/x-icon' };
const file = (p) => { for (const f of [p, join(p,'index.html')]) if (existsSync(f) && statSync(f).isFile()) return f; return null; };
http.createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p.includes('..')) return r.writeHead(400).end();
  const f = (state === 'festive' && file(join(root, '__fest', p))) || file(join(root, p));
  if (!f) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream' }); createReadStream(f).pipe(r);
}).listen(+port, '127.0.0.1');
