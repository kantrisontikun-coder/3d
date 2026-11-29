const CACHE_NAME = 'anatomy-probe-v7-2026-11-29';

const APP_SHELL_URLS = [
  './',
  './index.html',
  './Index.html',
  './manifest.json',
  './css/style.css',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_URLS)).catch(() => null)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((k) => k !== CACHE_NAME)
        .map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

function isAppShellRequest(url) {
  if (url.origin !== self.location.origin) return false;
  const p = url.pathname.toLowerCase();
  return (
    p.endsWith('/') ||
    p.endsWith('.html') ||
    p.endsWith('.js') ||
    p.endsWith('.css') ||
    p.endsWith('.json')
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never intercept remote model binaries, textures, or GitHub API calls in Service Worker
  if (
    url.hostname === 'raw.githubusercontent.com' ||
    url.hostname === 'api.github.com' ||
    url.hostname === 'objects.githubusercontent.com'
  ) {
    return;
  }

  // Network-First for App Shell (HTML, JS modules, CSS, manifest) so GitHub Pages updates immediately
  if (request.mode === 'navigate' || isAppShellRequest(url)) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => null);
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        })
    );
    return;
  }

  // Cache-First for immutable CDN assets, icons, and fonts
  const isStaticExternalOrIcon =
    url.origin === self.location.origin ||
    url.hostname === 'cdn.jsdelivr.net' ||
    url.hostname === 'fonts.gstatic.com';

  if (isStaticExternalOrIcon) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => null);
          }
          return res;
        });
      })
    );
  }
});
