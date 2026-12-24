/* Lets the memory box open without a connection once it has been opened before.
   The network is always tried first, so changes show up straight away; the saved copy is only used when there is no connection. */
const BOX = 'memory-box-1';
const SHELL = ['./', './box.js', './gallery.js', './frames.js', './keep.js', './memories.js', './manifest.webmanifest',
  './vendor/three.module.min.js', './vendor/three.core.min.js', './assets/icon-192.png',
  ...['front', 'front-normal', 'side', 'side-normal', 'top', 'top-normal', 'top-lines', 'wood', 'wood-normal', 'metal-normal'].map(n => `./assets/${n}.webp`)];
// every photo that came with the box, small and large (videos are left to the network)
const pictures = () => fetch('./memories.js').then(r => r.text()).then(t => [...t.matchAll(/"id": "([^"]+)"/g)].flatMap(m => [`./media/${m[1]}-s.webp`, `./media/${m[1]}.webp`]));

self.addEventListener('install', e => {
  e.waitUntil(caches.open(BOX).then(c => c.addAll(SHELL).then(pictures).then(list => c.addAll(list))).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== BOX).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const q = e.request, url = new URL(q.url);
  if (q.method !== 'GET' || url.origin !== location.origin || q.headers.has('range')) return;   // videos ask for byte ranges
  const page = q.mode === 'navigate';
  e.respondWith(fetch(q).then(r => { if (r.status === 200) { const copy = r.clone(); caches.open(BOX).then(c => c.put(page ? './' : q, copy)); } return r; })
    .catch(() => caches.match(page ? './' : q).then(r => r ?? Response.error())));
});
