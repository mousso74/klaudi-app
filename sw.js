// Offline-Cache für die App-Hülle. Version hochzählen, wenn sich Dateien ändern.
const VERSION = 'klaudi-v34-1';
const DATEIEN = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/ki.js', 'js/hilfen.js', 'js/demo.js', 'js/sync.js', 'js/config.js', 'js/rechnen.js', 'js/stand.js', 'js/kosten.js', 'js/anbieter.js', 'js/vorlesen.js', 'js/uebersicht.js', 'js/nachricht.js', 'js/ordnen.js',
  'vendor/anthropic.mjs',
  'assets/wortmarke.svg', 'assets/fonts/inter-var-opsz.woff2',
  'assets/icons/logo.svg', 'assets/icons/icon-192.png', 'assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // API-Aufrufe nie cachen
  // Netz zuerst, damit Updates sofort ankommen; offline aus dem Cache.
  e.respondWith(
    fetch(e.request).then(r => {
      const kopie = r.clone();
      caches.open(VERSION).then(c => c.put(e.request, kopie));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
