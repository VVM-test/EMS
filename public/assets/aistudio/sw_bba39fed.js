/**
 * Service Worker for Velammal Vidyalaya Mangadu (VVMG) Enterprise Exam Portal
 * Engineered by Indian Software Development Association.
 *
 * Pre-caches all 57 runtime assets for offline resilience and relays queued
 * Discord webhook payloads when connectivity recovers.
 */

const CACHE_NAME = 'vvmg-exam-portal-v12';
const QUEUE_CACHE_NAME = 'vvmg-discord-queue-v1';

const STATIC_ASSETS = [
  './',
  './assets/svg/icon-192.svg',
  './assets/svg/icon-512.svg',
  './auth.html',
  './css/animations.css',
  './css/auth.css',
  './css/base.css',
  './css/exam.css',
  './css/layout.css',
  './css/mobile.css',
  './css/results.css',
  './css/tokens.css',
  './css/warning.css',
  './data.csv',
  './index.html',
  './js/core/attempt-lock.js',
  './js/core/config.js',
  './js/core/firebase-config.js',
  './js/core/google-auth.js',
  './js/core/constants.js',
  './js/core/fileup.js',
  './js/core/progress-store.js',
  './js/core/session-store.js',
  './js/core/sound-fx.js',
  './js/core/storage-adapter.js',
  './js/core/theme.js',
  './js/crypto/cipher.js',
  './js/crypto/csv-parser.js',
  './js/crypto/encoding.js',
  './js/crypto/hashing.js',
  './js/discord/alert-queue.js',
  './js/discord/embed-utils.js',
  './js/discord/security-embed.js',
  './js/discord/submission-embed.js',
  './js/discord/transport.js',
  './js/exam/grader.js',
  './js/exam/palette.js',
  './js/exam/results-renderer.js',
  './js/exam/timer.js',
  './js/pages/auth-page.js',
  './js/pages/main-page.js',
  './js/pages/teacher-page.js',
  './js/pages/warning-page.js',
  './js/parser/answers-parser.js',
  './js/parser/duration.js',
  './js/parser/payload-builder.js',
  './js/parser/questions-parser.js',
  './js/parser/stem-cleaner.js',
  './js/parser/test-id.js',
  './js/security/device-telemetry.js',
  './js/security/exam-monitor.js',
  './js/security/network-telemetry.js',
  './js/security/os-gate.js',
  './js/security/shortcut-blocker.js',
  './js/security/sneak-out-tracker.js',
  './manifest.json',
  './warning.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== QUEUE_CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function saveQueuedWebhook(webhookUrl, payload) {
  const cache = await caches.open(QUEUE_CACHE_NAME);
  const id = `https://queue.local/${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const body = JSON.stringify({ webhookUrl, payload, createdAt: Date.now() });
  await cache.put(id, new Response(body, { headers: { 'Content-Type': 'application/json' } }));
}

async function flushQueuedWebhooks() {
  const cache = await caches.open(QUEUE_CACHE_NAME);
  const requests = await cache.keys();
  for (const req of requests) {
    try {
      const res = await cache.match(req);
      if (!res) continue;
      const { webhookUrl, payload } = await res.json();
      const postRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (postRes.ok) await cache.delete(req);
    } catch {
      // Retry later
    }
  }
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'QUEUE_DISCORD_WEBHOOK') return;
  event.waitUntil(
    saveQueuedWebhook(data.webhookUrl, data.payload).then(() => flushQueuedWebhooks())
  );
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'flush-discord-queue') {
    event.waitUntil(flushQueuedWebhooks());
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.endsWith('/data.csv') || url.pathname.endsWith('data.csv')) {
    event.respondWith(
      fetch(event.request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkRes;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkRes;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
