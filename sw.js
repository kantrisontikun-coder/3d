const CACHE_VERSION = 'anatomy3d-v3.0';
const APP_CACHE = `${CACHE_VERSION}-app`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL_URLS = [
  './',
  './index.html',
  './Index.html',
  './manifest.json',
  './css/style.css',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './js/main.js',
  './js/state.js',
  './js/data/anatomyZones.js',
  './js/data/clinicalOverlays.js',
  './js/data/clinicalVignettes.js',
  './js/data/materialNameTranslator.js',
  './js/data/themes.js',
  './js/engine/anatomyClassifier.js',
  './js/engine/backgroundStudio.js',
  './js/engine/calibrationManager.js',
  './js/engine/clinicalOverlays.js',
  './js/engine/landmarksOverlay.js',
  './js/engine/modelLoader.js',
  './js/engine/raycastEngine.js',
  './js/engine/rigTopology.js',
  './js/engine/sceneManager.js',
  './js/engine/silhouetteProfiler.js',
  './js/engine/skeletonEngine.js',
  './js/storage/ankiExport.js',
  './js/storage/modelStore.js',
  './js/ui/atlasPanel.js',
  './js/ui/infoCard.js',
  './js/ui/layerInspector.js',
  './js/ui/quizController.js',
  './js/ui/uiController.js',
  './js/features/anatomicalPlanes.js',
  './js/features/ankiExport.js',
  './js/features/bellRingerExam.js',
  './js/features/clinicalOverlay.js',
  './js/features/landmarkWizard.js',
  './js/features/matteClayMode.js',
  './js/features/pinOverrides.js',
  './js/features/precisionAnchors.js',
  './js/features/profileSync.js',
  './js/features/pwaUpdater.js',
  './js/features/quizEnhanced.js',
  './js/features/referredPain.js',
  './js/features/sketchOverlay.js',
  './js/features/studyHelpers.js',
  './js/features/studySnapshot.js',
  './js/features/tocNavigator.js',
  './js/features/workspaceLayout.js',
  './js/features/zoneNotes.js',
];

// Core Three.js 0.170.0 ES Modules & Draco decoders warmed opportunistically for airplane-mode readiness
const THREE_CDN_WARM_URLS = [
  'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/environments/RoomEnvironment.js',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/DRACOLoader.js',
  'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/meshopt_decoder.module.js',
  'https://www.gstatic.com/draco/versioned/decoders/1.5.7/draco_wasm_wrapper.js',
  'https://www.gstatic.com/draco/versioned/decoders/1.5.7/draco_decoder.wasm',
];

const RUNTIME_CACHE_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'www.gstatic.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);

async function precacheResilient(cacheName, urls) {
  const cache = await caches.open(cacheName);
  try {
    await cache.addAll(urls);
  } catch {
    await Promise.allSettled(
      urls.map(async (u) => {
        try {
          const res = await fetch(u, { cache: 'no-cache' });
          if (res && (res.ok || res.type === 'opaque')) {
            await cache.put(u, res);
          }
        } catch {
          // ignore individual asset failures so SW install still completes
        }
      })
    );
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      await precacheResilient(APP_CACHE, APP_SHELL_URLS);
      await precacheResilient(RUNTIME_CACHE, THREE_CDN_WARM_URLS);
    })()
  );
});

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([APP_CACHE, RUNTIME_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !activeCaches.has(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function cacheFirstWithRevalidate(event, request, cacheName, { fallbackUrl = null } = {}) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreVary: true });

  const networkPromise = fetch(request)
    .then((res) => {
      if (res && (res.ok || res.type === 'opaque')) {
        return cache.put(request, res.clone()).then(() => res).catch(() => res);
      }
      return res;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(networkPromise);
    return cached;
  }

  const networkRes = await networkPromise;
  if (networkRes) {
    return networkRes;
  }

  if (fallbackUrl) {
    const fallback = await cache.match(fallbackUrl);
    if (fallback) return fallback;
  }

  return Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 1. Same-origin app assets & navigations: Cache-First + background revalidate for 100% instant airplane-mode launch
  if (url.origin === self.location.origin) {
    const isNav = request.mode === 'navigate';
    event.respondWith(
      cacheFirstWithRevalidate(event, request, APP_CACHE, {
        fallbackUrl: isNav ? './index.html' : null,
      })
    );
    return;
  }

  // 2. Three.js 0.170.0 CDN modules, Draco WASM decoders & Google Fonts: Cache-First + background update
  if (RUNTIME_CACHE_HOSTS.has(url.hostname)) {
    event.respondWith(cacheFirstWithRevalidate(event, request, RUNTIME_CACHE));
  }
});
