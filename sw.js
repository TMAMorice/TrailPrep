/* TrailPrep service worker - offline cache of the app shell.
 * Bump VERSION whenever you deploy a change so phones pick it up. */
const VERSION = 'trailprep-v10';
const SHELL = [
  './', 'index.html', 'css/app.css?v=10', 'js/i18n.js?v=10', 'js/plan.js?v=10', 'js/fff.js?v=10', 'js/strava.js?v=10', 'js/calendar.js?v=10', 'js/app.js?v=10',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first (so updates arrive), cache as fallback when offline.
// cache: 'no-cache' makes the phone re-check every file with GitHub instead of reusing a stale copy.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache' })
      .then(res => { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});
