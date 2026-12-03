// Pit Stop service worker: keeps the app and its stop list available with a poor signal.
// Map tiles are not cached here (they come from OpenFreeMap).
const VERSION = 'pitstop-v16';
const SHELL = ['./', 'index.html', 'app.js?v=16', 'config.js?v=16', 'airports.js?v=16', 'hours.js?v=16', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'data/stops.json', 'data/demo-routes.json', 'data/reports.json', 'data/ev.json', 'nosleep.mp4'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Network first so updates arrive quickly; fall back to the cached copy offline.
  // 'no-cache' makes the browser check GitHub for a newer file instead of reusing a stored copy
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
