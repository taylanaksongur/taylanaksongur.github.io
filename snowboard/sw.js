/* Aksi Kayak service worker: offline harita + bildirim. */
const SURUM = 'kayak-v19';
const SUNUCU = (self.location.search.match(/sunucu=([^&]+)/) || [])[1] ? decodeURIComponent(self.location.search.match(/sunucu=([^&]+)/)[1]) : 'https://aksi.aksisystems.workers.dev';
const KABUK = ['./', 'uygulama.js', 'manifest.webmanifest', 'icon-192.png', 'apple-touch-icon.png',
  'kutuphane/maplibre-gl.mjs', 'kutuphane/maplibre-gl-worker.mjs', 'kutuphane/maplibre-gl.css', 'kutuphane/pmtiles.js', 'kutuphane/basemaps.js',
  'harita/sprites/dark.json', 'harita/sprites/dark.png', 'harita/sprites/dark@2x.json', 'harita/sprites/dark@2x.png',
  ...['Noto Sans Regular', 'Noto Sans Medium'].flatMap((f) => ['0-255', '256-511'].map((r) => `harita/fonts/${f}/${r}.pbf`))];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SURUM).then((c) => Promise.all(KABUK.map((u) => c.add(u).catch(() => { })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SURUM && k !== 'kayak-ayar').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || !u.pathname.startsWith('/snowboard/')) return;
  // Kayak merkezi haritaları uygulama içinde (IndexedDB) saklanır; burada önbelleğe alınmaz.
  if (u.pathname.startsWith('/snowboard/harita/merkezler')) return;
  const sayfa = e.request.mode === 'navigate' || /\/snowboard\/(uygulama\.js)?$/.test(u.pathname);
  if (sayfa) {
    // Sayfa ve uygulama kodu: önce ağ (güncel sürüm), yoksa önbellek.
    e.respondWith(fetch(e.request).then((c) => { if (c.ok) { const k = c.clone(); caches.open(SURUM).then((ca) => ca.put(e.request.mode === 'navigate' ? './' : e.request, k)); } return c; })
      .catch(() => caches.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })));
    return;
  }
  // Harita, kütüphane, simge: önce önbellek.
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((h) => h || fetch(e.request).then((c) => {
    if (c.ok && c.status === 200) { const k = c.clone(); caches.open(SURUM).then((ca) => ca.put(e.request, k)); }
    return c;
  })));
});

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let m = { baslik: 'Aksi Kayak', metin: 'Yeni bildirim', url: '/snowboard/' };
    try {
      const sub = await self.registration.pushManager.getSubscription();
      const tr = await caches.open('kayak-ayar').then((ca) => ca.match('/snowboard/__taban')).catch(() => null);
      const taban = tr ? await tr.text() : SUNUCU;
      const c = await fetch(taban + '/bildirim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ e: sub && sub.endpoint }) });
      if (c.ok) m = Object.assign(m, await c.json());
    } catch { }
    await self.registration.showNotification(m.baslik, { body: m.metin, tag: m.etiket, icon: 'icon-192.png', badge: 'icon-192.png', data: { url: m.url || '/snowboard/' }, requireInteraction: !!m.acil, vibrate: m.acil ? [300, 100, 300, 100, 300] : [150] });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/snowboard/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.includes('/snowboard/')) { w.navigate(url).catch(() => { }); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
