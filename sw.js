/* VVM Enterprise LMS — Offline-Resilient Service Worker (PWA) */
const CACHE_NAME = 'vvm-lms-shell-v4';
const SHELL_ASSETS = [
  './',
  './index.html',
  './warning.html',
  './manifest.json',
  './styles.css',
  './js/config.js',
  './js/email-links.js',
  './js/extras.js',
  './js/firebase-config.js',
  './js/google-auth.js',
  './js/warning-page.js',
  './js/views/google-gate.js',
  './js/views/admin/portal-controls.js',
  './assets/svg/icon-192.svg',
  './assets/svg/icon-512.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache Apps Script backend calls, live question/answer fetches, or cross-origin requests.
  if (
    url.origin !== self.location.origin ||
    url.pathname.endsWith('questions.txt') ||
    url.pathname.endsWith('answers.txt')
  ) {
    return;
  }

  // Network-first so deployments update immediately, falling back to cache offline.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy).catch(() => {}));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html'))),
  );
});
