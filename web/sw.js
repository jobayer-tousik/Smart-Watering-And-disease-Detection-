/* PlantRail service worker: makes the site installable and lets the page open without the server.
   - the page itself (HTML, CSS, JS, icons): network first, so updates show at once; the cached copy when offline
   - Google fonts: cached after the first visit
   - /api/...: never cached, always live (moisture, camera and AI answers must be real)
   - a click on a notification opens (or focuses) the site and shows the alerts */
const VERSION = 'plantrail-v1';
const SHELL = ['./', './index.html', './style.css', './app.js', './i18n.js', './manifest.webmanifest',
  './assets/favicon.svg', './assets/icon-192.png', './assets/icon-512.png', './assets/mock-leaf.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return;   // live data only

  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {   // fonts: cache first
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(req, copy));
      return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;

  e.respondWith(fetch(req).then((res) => {   // the site: network first
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true })
    .then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => new URL(c.url).origin === location.origin);
    if (open) { open.postMessage('open-alerts'); return open.focus(); }
    return self.clients.openWindow('./#home');
  }));
});
