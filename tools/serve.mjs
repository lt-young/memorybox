// Serves the memory box on this computer only. Handles byte ranges so videos can loop and seek.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), port = +process.env.PORT || 4178;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp', '.mp4': 'video/mp4', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404); return r.end(); }
  const size = fs.statSync(f).size, h = { 'Content-Type': types[path.extname(f)] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }, m = /bytes=(\d*)-(\d*)/.exec(q.headers.range ?? '');
  if (!m) { r.writeHead(200, { ...h, 'Content-Length': size }); return fs.createReadStream(f).pipe(r); }
  const a = m[1] ? +m[1] : Math.max(0, size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (a > b) { r.writeHead(416, { 'Content-Range': `bytes */${size}` }); return r.end(); }
  r.writeHead(206, { ...h, 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${size}` }); fs.createReadStream(f, { start: a, end: b }).pipe(r);
}).listen(port, '127.0.0.1', () => console.log('Memory box on http://localhost:' + port));
