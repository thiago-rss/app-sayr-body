const CACHE_PREFIX = 'sayr-body-';
const CACHE_NAME = 'sayr-body-v24';
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/samples/dry-oud-riff.wav',
  './assets/samples/dry-percussion.wav',
  './assets/samples/dry-transient-clicks.wav',
  './src/main.js',
  './src/styles.css',
  './src/ui/sayr-shell.js',
  './src/core/wav-encoder.js',
  './src/dsp/body-ir-engine.js',
  './src/dsp/body-demo-presets.js',
  './src/dsp/sayr-body-processor.js',
  './src/ui/body-canvas.js',
  './src/core/sayr-studio-bridge.js',
  './src/dsp/master-recorder-worklet.js',
  './src/core/sayr-wave4-engine.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
