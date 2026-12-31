// Lets the app open without a connection. Always tries the network first, so updates show up right away.
const CACHE = 'booktracker-1';
const SHELL = ['./', 'css/style.css', 'js/app.js', 'js/model.js', 'js/store.js', 'js/config.js', 'js/hardcover.js', 'js/covers.js', 'manifest.webmanifest', 'icons/icon-192.png'];
const EXTRA = ['fonts.googleapis.com', 'fonts.gstatic.com', 'www.gstatic.com', 'covers.openlibrary.org'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  // Other projects share this domain, so only this app's old caches are cleared.
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('booktracker-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const own = url.origin === location.origin;
  if (e.request.method !== 'GET' || !(own || EXTRA.includes(url.hostname))) return;
  if (own && url.search) return; // sign-in returns carry one-time codes: never store them
  const fromNet = () => fetch(e.request).then((res) => {
    if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  });
  e.respondWith(own ? fromNet().catch(() => caches.match(e.request).then((r) => r || Response.error())) : caches.match(e.request).then((r) => r || fromNet()));
});
