/* 離線外殼快取：頁面與圖片先用快取，資料同步一律走網路 */
const V = 'duck-ledger-v10';
const SHELL = ['/', '/style.css?v=10', '/parser.js?v=10', '/recur.js?v=10', '/fx.js?v=10', '/logic.js?v=10', '/feat.js?v=10', '/account.js?v=10', '/app.js?v=10', '/qrcode.js', '/icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request; const u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname === '/ws' || u.pathname.startsWith('/m/')) return;
  const isDoc = r.mode === 'navigate' || u.pathname === '/' || /\.(js|css)$/.test(u.pathname);
  if (isDoc) { // 網路優先，離線才用快取
    e.respondWith(fetch(r).then((res) => { const cp = res.clone(); caches.open(V).then((c) => c.put(r.mode === 'navigate' && u.pathname === '/' ? '/' : r, cp)); return res; }).catch(() => caches.match(r.mode === 'navigate' && u.pathname === '/' ? '/' : r).then((m) => m || caches.match('/'))));
  } else { // 圖片：快取優先
    e.respondWith(caches.match(r).then((m) => m || fetch(r).then((res) => { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); return res; })));
  }
});

self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => { for (const c of cs) { if ('focus' in c) return c.focus(); } return self.clients.openWindow('/'); })); });
