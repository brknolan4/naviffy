const SHELL_CACHE = 'naviffy-shell-v25';
const AUDIO_CACHE = 'naviffy-offline-audio-v1';
const SHELL_FILES = ['/', '/index.html', '/styles.css', '/app.js', '/icon.svg', '/manifest.json'];
const HLS_CDN_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(async (cache) => {
        await cache.addAll(SHELL_FILES).catch(() => {});
        await cache.add(HLS_CDN_URL).catch(() => {});
      })
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('naviffy-shell-') && k !== SHELL_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function respondWithRange(cached, request) {
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader) return cached;
  const buf = await cached.arrayBuffer();
  const total = buf.byteLength;
  const match = /bytes=(\d+)-(\d*)/i.exec(rangeHeader);
  if (!match) return new Response(buf, { status: 200, headers: cached.headers });
  const start = Math.min(Number(match[1]) || 0, Math.max(0, total - 1));
  const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  const slice = buf.slice(start, end + 1);
  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'audio/mp4',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(slice.byteLength),
      'Accept-Ranges': 'bytes'
    }
  });
}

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
          if (cached) return respondWithRange(cached, event.request);
          return fetch(event.request);
        })
      );
      return;
    }
  }

  // Serve cached offline podcast / LibriVox episodes directly when available
  if (url.pathname === '/api/radio-proxy') {
    const rawUrl = url.searchParams.get('url');
    if (rawUrl) {
      event.respondWith(
        caches.open(AUDIO_CACHE).then(async (cache) => {
          const cached = await cache.match(`/offline-audio/pod-${encodeURIComponent(rawUrl)}`);
          if (cached) return respondWithRange(cached, event.request);
          return fetch(event.request);
        })
      );
      return;
    }
  }

  // Serve cached offline Audiobookshelf tracks directly when available
  if (url.pathname === '/api/audiobooks/stream') {
    const rawPath = url.searchParams.get('path');
    if (rawPath) {
      event.respondWith(
        caches.open(AUDIO_CACHE).then(async (cache) => {
          const cached = await cache.match(`/offline-audio/abs-${encodeURIComponent(rawPath)}`);
          if (cached) return respondWithRange(cached, event.request);
          return fetch(event.request);
        })
      );
      return;
    }
  }

  // Cache hls.js CDN script for offline playback
  if (event.request.url === HLS_CDN_URL) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const res = await fetch(event.request);
        if (res && res.ok) cache.put(event.request, res.clone());
        return res;
      })
    );
    return;
  }

  // Network-first with offline fallback for /api/config so offline boot works cleanly
  if (url.pathname === '/api/config') {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then((res) => {
          const clone = res.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(event.request, clone));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Network-first (bypassing HTTP cache) for app shell assets with offline cache fallback
  if (SHELL_FILES.includes(url.pathname)) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then((res) => {
          const clone = res.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(event.request, clone));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
  }
});
