const SHELL_CACHE = 'naviffy-shell-v1';
const AUDIO_CACHE = 'naviffy-offline-audio-v1';
const SHELL_FILES = ['/', '/index.html', '/styles.css', '/app.js', '/icon.svg', '/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_FILES)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;

  // Serve cached offline music tracks directly when available
  if (url.pathname === '/api/subsonic/stream') {
    const songId = url.searchParams.get('id');
    if (songId) {
      event.respondWith(
        caches.open(AUDIO_CACHE).then(async (cache) => {
          const cached =
            (await cache.match(`/offline-audio/song-${encodeURIComponent(songId)}`)) ||
            (await cache.match(`/offline-audio/${encodeURIComponent(songId)}`));
          if (cached) return cached;
          return fetch(event.request);
        })
      );
      return;
    }
  }

  // Serve cached offline podcast episodes directly when available
  if (url.pathname === '/api/radio-proxy') {
    const rawUrl = url.searchParams.get('url');
    if (rawUrl) {
      event.respondWith(
        caches.open(AUDIO_CACHE).then(async (cache) => {
          const cached = await cache.match(`/offline-audio/pod-${encodeURIComponent(rawUrl)}`);
          if (cached) return cached;
          return fetch(event.request);
        })
      );
      return;
    }
  }

  // Network-first for app shell assets with offline cache fallback
  if (SHELL_FILES.includes(url.pathname)) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const clone = res.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(event.request, clone));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
  }
});
