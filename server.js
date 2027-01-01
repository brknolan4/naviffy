const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PODCASTS_FILE = path.join(DATA_DIR, 'podcasts.json');
const DEFAULT_NAVIDROME_URL = (process.env.NAVIDROME_URL || '').replace(/\/+$/, '');
const DEFAULT_SLSKD_URL = (process.env.SLSKD_URL || '').replace(/\/+$/, '');
const SLSKD_USERNAME = process.env.SLSKD_USERNAME || '';
const SLSKD_PASSWORD = process.env.SLSKD_PASSWORD || '';
const SLSKD_API_KEY = process.env.SLSKD_API_KEY || '';
const MUSIC_DIR = (process.env.MUSIC_DIR || '/music').replace(/\/+$/, '');
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const SEATGEEK_CLIENT_ID = (process.env.SEATGEEK_CLIENT_ID || '').trim();
const SLSKD_ALLOWED_USERS = (process.env.SLSKD_ALLOWED_USERS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const DEFAULT_ABS_URL = (process.env.ABS_URL || '').replace(/\/+$/, '');
const DEFAULT_ABS_TOKEN = process.env.ABS_TOKEN || '';
const DEFAULT_AUDD_TOKEN = process.env.AUDD_API_TOKEN || '';
const ALLOW_PRIVATE_PROXY = String(process.env.ALLOW_PRIVATE_PROXY || '').toLowerCase() === 'true';
const artworkCache = new Map();
const remoteDevices = new Map(); // key: `${username}::${deviceId}` -> snapshot
const remoteCommands = new Map(); // key: `${username}::${deviceId}` -> [{ id, command, payload, from, ts }]

function pruneRemoteDevices() {
  const cutoff = Date.now() - 45000;
  for (const [k, dev] of remoteDevices.entries()) {
    if (!dev || dev.lastSeen < cutoff) {
      remoteDevices.delete(k);
      remoteCommands.delete(k);
    }
  }
}

function listRemoteDevicesForUser(username) {
  pruneRemoteDevices();
  const prefix = `${sanitizeUsername(username)}::`;
  const list = [];
  for (const [k, dev] of remoteDevices.entries()) {
    if (k.startsWith(prefix)) list.push(dev);
  }
  list.sort((a, b) => (b.isPlaying ? 1 : 0) - (a.isPlaying ? 1 : 0) || b.lastSeen - a.lastSeen);
  return list;
}

function isBlockedExternalHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '::' ||
    h.endsWith('.localhost') ||
    h === 'metadata.google.internal'
  ) {
    return true;
  }
  // Link-local / cloud metadata (always blocked)
  if (/^169\.254\./.test(h) || /^127\./.test(h) || /^fe80:/i.test(h)) {
    return true;
  }
  if (!ALLOW_PRIVATE_PROXY) {
    if (
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
      /^(fc|fd)[0-9a-f]{2}:/i.test(h)
    ) {
      return true;
    }
  }
  return false;
}

function validateExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'Invalid URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http and https URLs are allowed' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials in proxy URLs are not allowed' };
  }
  if (isBlockedExternalHost(parsed.hostname)) {
    return { ok: false, error: 'Blocked private or loopback proxy target' };
  }
  return { ok: true, parsed };
}
const lyricsCache = new Map();
const podcastFeedCache = new Map();
const concertShowCache = new Map();
let curatedRadioCache = { ts: 0, data: null };

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 64 * 1024) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function extractStreamUrlFromPlaylist(text) {
  const lines = String(text || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const plsMatch = line.match(/^File\d+\s*=\s*(https?:\/\/\S+)/i);
    if (plsMatch) return plsMatch[1].trim();
    if (/^https?:\/\/\S+/i.test(line)) return line;
  }
  return null;
}

function rewriteHlsPlaylist(body, baseUrl) {
  const base = new URL(baseUrl);
  const proxyWrap = (rawRef) => {
    try {
      const abs = new URL(rawRef.trim(), base).toString();
      return `/api/radio-proxy?url=${encodeURIComponent(abs)}`;
    } catch {
      return rawRef;
    }
  };

  return String(body || '')
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." attributes inside HLS tags (e.g. #EXT-X-KEY, #EXT-X-MAP)
        return line.replace(/URI="([^"]+)"/gi, (_, uri) => `URI="${proxyWrap(uri)}"`);
      }
      return proxyWrap(trimmed);
    })
    .join('\n');
}

function proxyRequest(targetUrl, req, res, redirectsLeft = 10, isRadio = false) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return sendJson(res, 400, { error: 'Invalid target URL' });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return sendJson(res, 400, { error: 'Only http and https URLs are allowed' });
  }
  if (isRadio) {
    const check = validateExternalUrl(targetUrl);
    if (!check.ok) {
      return sendJson(res, 403, { error: check.error });
    }
  }

  const client = parsed.protocol === 'https:' ? https : http;
  const headers = {
    'User-Agent': isRadio
      ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
      : 'Naviffy/1.0',
    Accept: '*/*'
  };
  if (req.headers.range) headers['Range'] = req.headers.range;

  const upstreamReq = client.request(
    parsed,
    { method: req.method, headers },
    (upstreamRes) => {
      if (
        [301, 302, 303, 307, 308].includes(upstreamRes.statusCode) &&
        upstreamRes.headers.location &&
        redirectsLeft > 0
      ) {
        const nextUrl = new URL(upstreamRes.headers.location, parsed).toString();
        upstreamRes.resume();
        return proxyRequest(nextUrl, req, res, redirectsLeft - 1, isRadio);
      }

      const contentType = String(upstreamRes.headers['content-type'] || '').toLowerCase();
      const isHlsManifest =
        isRadio &&
        (/\.m3u8(\?|$)/i.test(targetUrl) ||
          contentType.includes('vnd.apple.mpegurl') ||
          contentType.includes('x-mpegurl') ||
          contentType.includes('audio/mpegurl'));

      const looksLikePlaylist =
        isRadio &&
        redirectsLeft > 0 &&
        (/\.(pls|m3u)(\?|$)/i.test(targetUrl) ||
          contentType.includes('scpls') ||
          contentType.includes('application/pls'));

      if (isHlsManifest || looksLikePlaylist) {
        let body = '';
        upstreamRes.on('data', (chunk) => {
          body += chunk.toString('utf8');
          if (body.length > 256 * 1024) upstreamReq.destroy();
        });
        upstreamRes.on('end', () => {
          // If it's an HLS playlist (#EXT-X- or #EXTM3U with .m3u8), rewrite URLs through our proxy so CORS never blocks playback
          if (/#EXT-X-/i.test(body) || (/\.m3u8(\?|$)/i.test(targetUrl) && /#EXTM3U/i.test(body))) {
            const rewritten = rewriteHlsPlaylist(body, targetUrl);
            res.writeHead(upstreamRes.statusCode || 200, {
              'Content-Type': 'application/vnd.apple.mpegurl',
              'Cache-Control': 'no-cache, no-store',
              'Access-Control-Allow-Origin': '*'
            });
            return res.end(rewritten);
          }
          // Otherwise, unwrap simple .pls / .m3u wrappers
          const innerUrl = extractStreamUrlFromPlaylist(body);
          if (innerUrl && innerUrl !== targetUrl && redirectsLeft > 0) {
            return proxyRequest(innerUrl, req, res, redirectsLeft - 1, true);
          }
          res.writeHead(upstreamRes.statusCode || 200, {
            'Content-Type': upstreamRes.headers['content-type'] || 'application/octet-stream',
            'Access-Control-Allow-Origin': '*'
          });
          res.end(body);
        });
        return;
      }

      const outHeaders = isRadio ? { 'Access-Control-Allow-Origin': '*' } : {};
      const passthrough = [
        'content-type',
        'content-length',
        'content-range',
        'accept-ranges',
        'cache-control',
        'etag',
        'last-modified'
      ];
      for (const h of passthrough) {
        if (upstreamRes.headers[h]) outHeaders[h] = upstreamRes.headers[h];
      }

      res.writeHead(upstreamRes.statusCode || 200, outHeaders);
      upstreamRes.pipe(res);
    }
  );

  upstreamReq.on('error', (err) => {
    if (!res.headersSent) {
      sendJson(res, 502, { error: 'Failed to reach upstream server', detail: err.message });
    } else {
      res.end();
    }
  });

  upstreamReq.setTimeout(0);
  res.on('close', () => {
    if (!res.writableEnded) upstreamReq.destroy();
  });
  upstreamReq.end();
}

function parseStreamTitle(rawTitle) {
  const cleaned = String(rawTitle || '').trim();
  if (!cleaned) return { title: null, artist: null, raw: null };
  const sepIdx = cleaned.indexOf(' - ');
  if (sepIdx > 0 && sepIdx < cleaned.length - 3) {
    return {
      artist: cleaned.slice(0, sepIdx).trim(),
      title: cleaned.slice(sepIdx + 3).trim(),
      raw: cleaned
    };
  }
  return { artist: null, title: cleaned, raw: cleaned };
}

function fetchRadioMetadata(targetUrl, redirectsLeft = 5) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return resolve({ title: null, artist: null, raw: null, supported: false });
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return resolve({ title: null, artist: null, raw: null, supported: false });
    }

    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'Naviffy/1.0',
          'Icy-MetaData': '1'
        }
      },
      (res) => {
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          const nextUrl = new URL(res.headers.location, parsed).toString();
          res.resume();
          return resolve(fetchRadioMetadata(nextUrl, redirectsLeft - 1));
        }

        const stationName = res.headers['icy-name'] || null;
        const contentType = String(res.headers['content-type'] || '').toLowerCase();
        const metaint = parseInt(res.headers['icy-metaint'], 10);

        // HLS playlist fallback (.m3u8)
        if (/\.m3u8(\?|$)/i.test(targetUrl) || contentType.includes('mpegurl')) {
          let body = '';
          res.on('data', (chunk) => {
            body += chunk.toString('utf8');
            if (body.length > 64 * 1024) {
              req.destroy();
            }
          });
          res.on('end', () => {
            const titleMatch = body.match(/(?:X-TITLE|TITLE)="([^"]+)"/i);
            const artistMatch = body.match(/(?:X-ARTIST|ARTIST)="([^"]+)"/i);
            if (titleMatch) {
              const title = titleMatch[1].trim();
              const artist = artistMatch ? artistMatch[1].trim() : null;
              return finish({ title, artist, raw: artist ? `${artist} - ${title}` : title, stationName, supported: true });
            }
            finish({ title: null, artist: null, raw: null, stationName, supported: false });
          });
          res.on('error', () => finish({ title: null, artist: null, raw: null, stationName, supported: false }));
          return;
        }

        if (!Number.isFinite(metaint) || metaint <= 0) {
          req.destroy();
          return finish({ title: null, artist: null, raw: null, stationName, supported: false });
        }

        let chunks = [];
        let totalBytes = 0;

        res.on('data', (chunk) => {
          chunks.push(chunk);
          totalBytes += chunk.length;

          if (totalBytes > metaint) {
            const buf = Buffer.concat(chunks, totalBytes);
            const metaLen = buf[metaint] * 16;
            const needed = metaint + 1 + metaLen;
            if (totalBytes >= needed) {
              req.destroy();
              if (metaLen === 0) {
                return finish({ title: null, artist: null, raw: null, stationName, supported: true });
              }
              const metaStr = buf
                .slice(metaint + 1, needed)
                .toString('utf8')
                .replace(/\0+$/, '');
              const match = metaStr.match(/StreamTitle='(.*?)';/i) || metaStr.match(/StreamTitle='([^']*)'/i);
              const parsedTitle = parseStreamTitle(match ? match[1] : '');
              return finish({ ...parsedTitle, stationName, supported: true });
            }
          }

          // Safety cap (512 KB)
          if (totalBytes > 512 * 1024) {
            req.destroy();
            finish({ title: null, artist: null, raw: null, stationName, supported: true });
          }
        });

        res.on('end', () => finish({ title: null, artist: null, raw: null, stationName, supported: true }));
        res.on('error', () => finish({ title: null, artist: null, raw: null, stationName, supported: false }));
      }
    );

    req.setTimeout(10000, () => {
      req.destroy();
      finish({ title: null, artist: null, raw: null, supported: false });
    });

    req.on('error', () => finish({ title: null, artist: null, raw: null, supported: false }));
    req.end();
  });
}

function fetchJson(targetUrl, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'Naviffy/1.0 (+https://github.com/brknolan4/naviffy)',
          Accept: 'application/json'
        }
      },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        let body = '';
        res.on('data', (chunk) => {
          body += chunk.toString('utf8');
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function searchRadioBrowser({ q = '', tag = '', state = '', countrycode = '' } = {}) {
  const query = String(q || '').trim();
  const genre = String(tag || '').trim().toLowerCase();
  const stateVal = String(state || '').trim();
  const cc = String(countrycode || '').trim().toUpperCase();

  if (!query && !genre && !stateVal && !cc) return [];

  const hosts = [
    'https://de1.api.radio-browser.info',
    'https://fi1.api.radio-browser.info',
    'https://nl1.api.radio-browser.info'
  ];

  const params = new URLSearchParams({
    limit: '40',
    hidebroken: 'true',
    order: 'clickcount',
    reverse: 'true'
  });
  if (query) params.set('name', query);
  if (genre) params.set('tag', genre);
  if (stateVal) params.set('state', stateVal);
  if (cc) params.set('countrycode', cc);

  let lastErr = null;
  for (const host of hosts) {
    try {
      const byName = await fetchJson(`${host}/json/stations/search?${params.toString()}`);
      let combined = Array.isArray(byName) ? byName : [];

      // If user typed a city or genre into the main box without picking a genre filter, also try tag search
      if (query && !genre && combined.length < 10) {
        const tagParams = new URLSearchParams({
          tag: query.toLowerCase(),
          limit: '25',
          hidebroken: 'true',
          order: 'clickcount',
          reverse: 'true'
        });
        if (stateVal) tagParams.set('state', stateVal);
        if (cc) tagParams.set('countrycode', cc);
        const byTag = await fetchJson(`${host}/json/stations/search?${tagParams.toString()}`).catch(() => []);
        if (Array.isArray(byTag)) {
          const seen = new Set(combined.map((s) => s.stationuuid));
          for (const st of byTag) {
            if (!seen.has(st.stationuuid)) {
              seen.add(st.stationuuid);
              combined.push(st);
            }
          }
        }
      }

      const ALLOWED_CODECS = new Set(['MP3', 'AAC', 'AAC+']);
      return combined
        .filter((s) => {
          const url = String(s?.url_resolved || s?.url || '').trim();
          if (!url || !/^https?:\/\//i.test(url)) return false;
          if (s.lastcheckok !== 1) return false;
          if (/\.(asx|ram|wma|wvx)(\?|$)/i.test(url)) return false;

          const codec = String(s.codec || '').toUpperCase().trim();
          const isHlsFlag = Boolean(s.hls);
          const isM3u8Url = /\.m3u8(\?|$)/i.test(url);

          if (isHlsFlag && !isM3u8Url) return false;
          if (!isM3u8Url && !ALLOWED_CODECS.has(codec)) return false;
          if (!isM3u8Url && Number(s.bitrate || 0) < 32) return false;
          return true;
        })
        .sort((a, b) => {
          const score = (x) => {
            const u = String(x.url_resolved || x.url || '');
            let pts = 0;
            if (/^https:\/\//i.test(u)) pts += 2;
            if (!x.hls) pts += 2;
            const c = String(x.codec || '').toUpperCase();
            if (c === 'MP3') pts += 1;
            return pts;
          };
          return score(b) - score(a);
        })
        .slice(0, 30)
        .map((s) => ({
          id: s.stationuuid,
          name: (s.name || '').trim(),
          streamUrl: (s.url_resolved || s.url || '').trim(),
          homepageUrl: (s.homepage || '').trim(),
          state: (s.state || '').trim(),
          country: s.countrycode || s.country || '',
          tags: (s.tags || '').split(',').filter(Boolean).slice(0, 3).join(', '),
          codec: s.codec || (s.hls ? 'HLS' : ''),
          bitrate: s.bitrate || 0,
          hls: Boolean(s.hls) || /\.m3u8(\?|$)/i.test(s.url_resolved || s.url || ''),
          favicon: s.favicon || ''
        }));
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Radio directory unavailable');
}

function probeRadioStream(targetUrl, redirectsLeft = 5) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return resolve({ ok: false, playable: false, error: 'Invalid URL' });
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return resolve({ ok: false, playable: false, error: 'Only http/https URLs are supported' });
    }

    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (data) => {
      if (settled) return;
      settled = true;
      resolve(data);
    };

    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Icy-MetaData': '1',
          Accept: '*/*'
        }
      },
      (res) => {
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          const nextUrl = new URL(res.headers.location, parsed).toString();
          res.resume();
          return resolve(probeRadioStream(nextUrl, redirectsLeft - 1));
        }

        const ct = String(res.headers['content-type'] || '').toLowerCase();
        const isPlaylist =
          redirectsLeft > 0 &&
          (/\.(pls|m3u)(\?|$)/i.test(targetUrl) ||
            ct.includes('scpls') ||
            ct.includes('application/pls'));

        if (isPlaylist && !/\.m3u8(\?|$)/i.test(targetUrl)) {
          let body = '';
          res.on('data', (chunk) => {
            body += chunk.toString('utf8');
            if (body.length > 32 * 1024) req.destroy();
          });
          res.on('end', () => {
            if (!/#EXT-X-/i.test(body)) {
              const inner = extractStreamUrlFromPlaylist(body);
              if (inner && inner !== targetUrl) {
                return resolve(probeRadioStream(inner, redirectsLeft - 1));
              }
            }
            finish({
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode,
              contentType: ct,
              finalUrl: targetUrl,
              isHls: /#EXT-X-/i.test(body) || /\.m3u8(\?|$)/i.test(targetUrl),
              icyName: res.headers['icy-name'] || null,
              bitrate: parseInt(res.headers['icy-br'], 10) || null,
              icyMetadata: Boolean(parseInt(res.headers['icy-metaint'], 10)),
              playable: res.statusCode >= 200 && res.statusCode < 300
            });
          });
          return;
        }

        req.destroy();
        const isHls =
          /\.m3u8(\?|$)/i.test(targetUrl) ||
          ct.includes('mpegurl') ||
          ct.includes('vnd.apple.mpegurl');
        const isAudio =
          ct.includes('audio/mpeg') ||
          ct.includes('audio/aac') ||
          ct.includes('audio/aacp') ||
          ct.includes('audio/mp4') ||
          ct.includes('audio/ogg') ||
          ct.includes('application/octet-stream');
        const ok = res.statusCode >= 200 && res.statusCode < 300;
        finish({
          ok,
          status: res.statusCode,
          contentType: ct || 'unknown',
          finalUrl: targetUrl,
          isHls,
          icyName: res.headers['icy-name'] || null,
          bitrate: parseInt(res.headers['icy-br'], 10) || null,
          icyMetadata: Boolean(parseInt(res.headers['icy-metaint'], 10)),
          playable: ok && (isHls || isAudio)
        });
      }
    );

    req.setTimeout(5000, () => {
      req.destroy();
      finish({ ok: false, playable: false, error: 'Connection timed out' });
    });
    req.on('error', (err) => finish({ ok: false, playable: false, error: err.message }));
    req.end();
  });
}

function sampleRadioAudioClip(targetUrl, redirectsLeft = 6, maxBytes = 160 * 1024, maxDurationMs = 5500) {
  return new Promise((resolve, reject) => {
    const check = validateExternalUrl(targetUrl);
    if (!check.ok) return reject(new Error(check.error));
    const parsed = check.parsed;
    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (val, isErr = false) => {
      if (settled) return;
      settled = true;
      if (isErr) reject(val);
      else resolve(val);
    };

    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: '*/*'
        }
      },
      (res) => {
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          const nextUrl = new URL(res.headers.location, parsed).toString();
          res.resume();
          return resolve(sampleRadioAudioClip(nextUrl, redirectsLeft - 1, maxBytes, maxDurationMs));
        }

        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return finish(new Error(`Stream returned HTTP ${res.statusCode}`), true);
        }

        const ct = String(res.headers['content-type'] || '').toLowerCase();
        const isHls = /\.m3u8(\?|$)/i.test(targetUrl) || ct.includes('mpegurl') || ct.includes('vnd.apple.mpegurl');
        const isPlaylist =
          redirectsLeft > 0 &&
          (/\.(pls|m3u)(\?|$)/i.test(targetUrl) || ct.includes('scpls') || ct.includes('application/pls'));

        if (isHls || isPlaylist) {
          let body = '';
          res.on('data', (c) => {
            body += c.toString('utf8');
            if (body.length > 256 * 1024) req.destroy();
          });
          res.on('end', () => {
            if (/#EXT-X-/i.test(body) || isHls) {
              const lines = body
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter((l) => l && !l.startsWith('#'));
              const pick = lines[lines.length - 1];
              if (!pick) return finish(new Error('Empty HLS playlist'), true);
              const nextUrl = new URL(pick, parsed).toString();
              return resolve(sampleRadioAudioClip(nextUrl, redirectsLeft - 1, maxBytes, maxDurationMs));
            }
            const inner = extractStreamUrlFromPlaylist(body);
            if (inner && inner !== targetUrl && redirectsLeft > 0) {
              return resolve(sampleRadioAudioClip(inner, redirectsLeft - 1, maxBytes, maxDurationMs));
            }
            finish(new Error('Could not unwrap playlist stream'), true);
          });
          res.on('error', (err) => finish(err, true));
          return;
        }

        const chunks = [];
        let total = 0;
        const stopTimer = setTimeout(() => {
          req.destroy();
          if (total >= 8192) finish({ buffer: Buffer.concat(chunks, total), contentType: ct || 'audio/mpeg' });
          else finish(new Error('Not enough audio received to identify'), true);
        }, maxDurationMs);

        res.on('data', (chunk) => {
          chunks.push(chunk);
          total += chunk.length;
          if (total >= maxBytes) {
            clearTimeout(stopTimer);
            req.destroy();
            finish({ buffer: Buffer.concat(chunks, total), contentType: ct || 'audio/mpeg' });
          }
        });
        res.on('end', () => {
          clearTimeout(stopTimer);
          if (total >= 8192) finish({ buffer: Buffer.concat(chunks, total), contentType: ct || 'audio/mpeg' });
          else finish(new Error('Stream ended before sample completed'), true);
        });
        res.on('error', (err) => {
          clearTimeout(stopTimer);
          if (total >= 8192) finish({ buffer: Buffer.concat(chunks, total), contentType: ct || 'audio/mpeg' });
          else finish(err, true);
        });
      }
    );

    req.setTimeout(maxDurationMs + 3000, () => {
      req.destroy();
      finish(new Error('Timed out sampling radio stream'), true);
    });
    req.on('error', (err) => finish(err, true));
    req.end();
  });
}

function postMultipartAudD(buffer, filename, contentType, apiToken) {
  return new Promise((resolve, reject) => {
    const boundary = `----NaviffyBoundary${crypto.randomBytes(8).toString('hex')}`;
    const parts = [];
    const addField = (name, value) => {
      parts.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
          'utf8'
        )
      );
    };
    addField('api_token', apiToken);
    addField('return', 'apple_music,spotify');
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
        'utf8'
      )
    );
    parts.push(buffer);
    parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
    const body = Buffer.concat(parts);

    const req = https.request(
      'https://api.audd.io/',
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': body.length,
          Accept: 'application/json',
          'User-Agent': 'Naviffy/1.0'
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c.toString('utf8')));
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch {
            reject(new Error(`Invalid AudD response (HTTP ${res.statusCode})`));
          }
        });
      }
    );
    req.setTimeout(12000, () => {
      req.destroy();
      reject(new Error('Song ID service timed out'));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function identifyRadioTrack(streamUrl, apiToken) {
  const sample = await sampleRadioAudioClip(streamUrl);
  const ext = sample.contentType.includes('aac') ? 'aac' : sample.contentType.includes('mp4') ? 'm4a' : 'mp3';
  const resp = await postMultipartAudD(sample.buffer, `clip.${ext}`, sample.contentType, apiToken);
  if (resp?.status === 'error') {
    const errMsg = resp.error?.error_message || 'AudD recognition error';
    return { matched: false, error: errMsg, needsToken: /limit|token|authorization/i.test(errMsg) };
  }
  const r = resp?.result;
  if (!r || !r.title) {
    return { matched: false, error: 'No song recognized (could be talking, ads, or quiet intro)' };
  }
  const artworkUrl =
    r.apple_music?.artwork?.url?.replace('{w}', '600').replace('{h}', '600') ||
    r.spotify?.album?.images?.[0]?.url ||
    null;
  return {
    matched: true,
    title: String(r.title).trim(),
    artist: String(r.artist || '').trim() || null,
    album: String(r.album || '').trim() || null,
    releaseDate: r.release_date || null,
    raw: r.artist ? `${r.artist} - ${r.title}` : r.title,
    artworkUrl
  };
}

function cleanMetaPiece(str) {
  return String(str || '')
    .replace(/\s*[\(\[\{][^)\]\}]*[\)\]\}]\s*/g, ' ') // strip (Remastered), [Live], etc.
    .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/i, '')
    .replace(/\s*[-–—|\/]\s*(live|remaster(ed)?|radio edit|mono|stereo|single version).*$/i, '')
    .replace(/[^\p{L}\p{N}\s'&]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchTrackArtwork(artist, title) {
  const rawA = String(artist || '').trim();
  const rawT = String(title || '').trim();
  const cleanA = cleanMetaPiece(rawA);
  const cleanT = cleanMetaPiece(rawT);
  const term = [cleanA || rawA, cleanT || rawT].filter(Boolean).join(' ');
  if (!term) return { artworkUrl: null, album: null };

  const cacheKey = term.toLowerCase();
  if (artworkCache.has(cacheKey)) {
    return artworkCache.get(cacheKey);
  }

  try {
    const queryItunes = async (qStr) => {
      const params = new URLSearchParams({
        term: qStr,
        media: 'music',
        entity: 'song',
        limit: '5'
      });
      const data = await fetchJson(`https://itunes.apple.com/search?${params.toString()}`, 5000);
      return Array.isArray(data?.results) ? data.results : [];
    };

    let results = await queryItunes(term);
    if (!results.length && cleanT && cleanT !== term) {
      results = await queryItunes(cleanT);
    }
    const hit = results.find((r) => r.artworkUrl100) || results[0];
    const result = hit?.artworkUrl100
      ? {
          artworkUrl: hit.artworkUrl100.replace(/100x100bb/i, '600x600bb'),
          album: hit.collectionName || null,
          artist: hit.artistName || cleanA || rawA || null,
          title: hit.trackName || cleanT || rawT || null
        }
      : { artworkUrl: null, album: null };

    if (artworkCache.size >= 200) {
      const firstKey = artworkCache.keys().next().value;
      artworkCache.delete(firstKey);
    }
    artworkCache.set(cacheKey, result);
    return result;
  } catch {
    return { artworkUrl: null, album: null };
  }
}

function postJson(targetUrl, payload, extraHeaders = {}, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const body = JSON.stringify(payload || {});
    const req = client.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          Accept: 'application/json',
          ...extraHeaders
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk.toString('utf8');
        });
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`HTTP ${res.statusCode}: ${raw.slice(0, 120)}`));
          }
          try {
            resolve(raw ? JSON.parse(raw) : {});
          } catch {
            resolve({});
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function getSlskdAuthHeaders(base) {
  if (SLSKD_API_KEY) {
    return { 'X-API-Key': SLSKD_API_KEY };
  }
  if (SLSKD_USERNAME && SLSKD_PASSWORD) {
    const session = await postJson(`${base}/api/v0/session`, {
      username: SLSKD_USERNAME,
      password: SLSKD_PASSWORD
    });
    if (!session?.token) throw new Error('No token returned by slskd');
    return { Authorization: `Bearer ${session.token}` };
  }
  return null;
}

async function triggerSlskdSearch(baseUrl, query) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base) return { started: false, url: '' };

  const headers = await getSlskdAuthHeaders(base);
  if (!headers) {
    return { started: false, url: `${base}/searches` };
  }

  const search = await postJson(`${base}/api/v0/searches`, { searchText: query }, headers);
  const id = search?.id || '';
  return {
    started: true,
    id,
    url: id ? `${base}/searches/${encodeURIComponent(id)}` : `${base}/searches`
  };
}

async function fetchSlskdSearchResponses(baseUrl, searchId) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base || !searchId) return { results: [] };
  const headers = await getSlskdAuthHeaders(base);
  if (!headers) return { results: [], error: 'slskd credentials not configured' };

  const parsed = new URL(`${base}/api/v0/searches/${encodeURIComponent(searchId)}/responses`);
  const client = parsed.protocol === 'https:' ? https : http;
  const responses = await new Promise((resolve, reject) => {
    const req = client.request(
      parsed,
      { method: 'GET', headers: { Accept: 'application/json', ...headers } },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c.toString('utf8')));
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`HTTP ${res.statusCode}`));
          try {
            resolve(raw ? JSON.parse(raw) : []);
          } catch {
            resolve([]);
          }
        });
      }
    );
    req.setTimeout(10000, () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
    req.on('error', reject);
    req.end();
  });

  const AUDIO_RE = /\.(flac|mp3|m4a|aac)$/i;
  const flat = [];
  for (const resp of Array.isArray(responses) ? responses : []) {
    const freeSlot = Boolean(resp.hasFreeUploadSlot);
    const qLen = Number(resp.queueLength || 0);
    const speed = Number(resp.uploadSpeed || 0);
    for (const file of resp.files || []) {
      const fn = String(file.filename || '');
      if (!AUDIO_RE.test(fn)) continue;
      const ext = (fn.match(/\.([^.]+)$/)?.[1] || '').toUpperCase();
      const shortName = fn.split(/[\\/]/).pop() || fn;
      flat.push({
        username: resp.username,
        filename: fn,
        shortName,
        size: Number(file.size || 0),
        bitRate: Number(file.bitRate || 0),
        ext,
        hasFreeUploadSlot: freeSlot,
        queueLength: qLen,
        uploadSpeed: speed
      });
    }
  }

  const openQueueOnly = flat.filter((x) => x.hasFreeUploadSlot && x.queueLength === 0);
  const sortFn = (a, b) => {
    const fmtScore = (x) => (x.ext === 'FLAC' ? 3 : x.bitRate >= 256 ? 2 : 1);
    if (fmtScore(a) !== fmtScore(b)) return fmtScore(b) - fmtScore(a);
    return b.uploadSpeed - a.uploadSpeed;
  };
  openQueueOnly.sort(sortFn);

  return {
    results: openQueueOnly.slice(0, 25),
    totalFound: flat.length,
    openQueueCount: openQueueOnly.length
  };
}

async function enqueueSlskdDownload(baseUrl, username, filename, size) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('No slskd URL configured');
  const headers = await getSlskdAuthHeaders(base);
  if (!headers) throw new Error('slskd credentials not configured');
  await postJson(
    `${base}/api/v0/transfers/downloads/${encodeURIComponent(username)}`,
    [{ filename, size: Number(size || 0) }],
    headers
  );
  return { queued: true };
}

function cleanSlskdAutoQuery(artist, title) {
  const clean = (s) =>
    String(s || '')
      .replace(/\([^)]*(remaster|live|radio edit|feat\.?|ft\.?|version|mix|edit|mono|stereo|deluxe|bonus)[^)]*\)/gi, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\b(feat\.?|ft\.?)\s+.*$/i, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return [clean(artist), clean(title)].filter(Boolean).join(' ').trim();
}

function tokenizeSlskdText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['the', 'and', 'for', 'with', 'from', 'feat', 'mp3', 'flac', 'm4a', 'aac'].includes(w));
}

function scoreSlskdCandidate(item, artist, title) {
  const size = Number(item.size || 0);
  if (size > 0 && (size < 1000000 || size > 130000000)) return -999;

  const fullLower = String(item.filename || '').toLowerCase();
  const shortLower = String(item.shortName || '').toLowerCase();
  const reqLower = `${artist || ''} ${title || ''}`.toLowerCase();
  const titleTokens = tokenizeSlskdText(title);
  const artistTokens = tokenizeSlskdText(artist);

  let score = 0;
  if (titleTokens.length) {
    const matchedTitle = titleTokens.filter((t) => shortLower.includes(t) || fullLower.includes(t)).length;
    const ratio = matchedTitle / titleTokens.length;
    if (ratio < 0.5) return -500;
    score += ratio * 60;
    const shortMatched = titleTokens.filter((t) => shortLower.includes(t)).length;
    score += (shortMatched / titleTokens.length) * 20;
  }
  if (artistTokens.length) {
    const matchedArtist = artistTokens.filter((t) => fullLower.includes(t)).length;
    score += (matchedArtist / artistTokens.length) * 30;
  }

  for (const bad of ['karaoke', 'instrumental', 'acapella', 'a capella', 'tribute', 'cover', 'remix', 'live', 'demo', 'sped up', 'slowed']) {
    if (fullLower.includes(bad) && !reqLower.includes(bad)) {
      score -= 45;
    }
  }

  if (item.ext === 'FLAC') score += 28;
  else if (item.bitRate >= 320) score += 22;
  else if (item.bitRate >= 256) score += 18;
  else if (item.ext === 'M4A' || item.ext === 'AAC') score += 16;
  else if (item.bitRate >= 192) score += 12;
  else score += 5;

  if (item.hasFreeUploadSlot && item.queueLength === 0) score += 35;
  else if (item.hasFreeUploadSlot) score += 15;
  else if (item.queueLength <= 2) score += 5;
  else score -= Math.min(30, item.queueLength * 5);

  score += Math.min(15, Math.log10(Math.max(1, item.uploadSpeed || 1)) * 2);
  return score;
}

async function fetchSlskdRawCandidates(baseUrl, searchId) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base || !searchId) return [];
  const headers = await getSlskdAuthHeaders(base);
  if (!headers) throw new Error('slskd credentials not configured');

  const parsed = new URL(`${base}/api/v0/searches/${encodeURIComponent(searchId)}/responses`);
  const client = parsed.protocol === 'https:' ? https : http;
  const responses = await new Promise((resolve, reject) => {
    const req = client.request(
      parsed,
      { method: 'GET', headers: { Accept: 'application/json', ...headers } },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c.toString('utf8')));
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`HTTP ${res.statusCode}`));
          try {
            resolve(raw ? JSON.parse(raw) : []);
          } catch {
            resolve([]);
          }
        });
      }
    );
    req.setTimeout(10000, () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
    req.on('error', reject);
    req.end();
  });

  const AUDIO_RE = /\.(flac|mp3|m4a|aac)$/i;
  const flat = [];
  for (const resp of Array.isArray(responses) ? responses : []) {
    const freeSlot = Boolean(resp.hasFreeUploadSlot);
    const qLen = Number(resp.queueLength || 0);
    const speed = Number(resp.uploadSpeed || 0);
    for (const file of resp.files || []) {
      const fn = String(file.filename || '');
      if (!AUDIO_RE.test(fn)) continue;
      const ext = (fn.match(/\.([^.]+)$/)?.[1] || '').toUpperCase();
      const shortName = fn.split(/[\\/]/).pop() || fn;
      flat.push({
        username: resp.username,
        filename: fn,
        shortName,
        size: Number(file.size || 0),
        bitRate: Number(file.bitRate || 0),
        ext,
        hasFreeUploadSlot: freeSlot,
        queueLength: qLen,
        uploadSpeed: speed
      });
    }
  }
  return flat;
}

async function autoDownloadSlskdTrack({ baseUrl, artist = '', title = '', query = '', excludeUsernames = [] }) {
  const excluded = new Set((excludeUsernames || []).map((u) => String(u || '').toLowerCase()));
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('No slskd URL configured');
  const cleanQuery = String(query || '').trim() || cleanSlskdAutoQuery(artist, title) || [artist, title].filter(Boolean).join(' ').trim();
  if (!cleanQuery) throw new Error('Track query is required');

  const existing = findExistingLibraryTrack(artist, title);
  if (existing) {
    return {
      queued: false,
      alreadyInLibrary: true,
      existingFile: existing.rel,
      reason: `Already in your library (${existing.ext})`,
      query: cleanQuery
    };
  }

  const started = await triggerSlskdSearch(base, cleanQuery);
  if (!started.started || !started.id) {
    return { queued: false, reason: 'Could not start Soulseek search (check slskd credentials)', query: cleanQuery, slskdUrl: started.url || `${base}/searches` };
  }

  let bestOpen = null;
  let bestFallback = null;
  let totalFound = 0;

  for (let attempt = 0; attempt < 12; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 2200 : 1500));
    let candidates = [];
    try {
      candidates = await fetchSlskdRawCandidates(base, started.id);
    } catch {
      continue;
    }
    totalFound = candidates.length;
    if (!candidates.length) continue;

    const scored = candidates
      .map((c) => ({ ...c, _score: scoreSlskdCandidate(c, artist, title) }))
      .filter((c) => c._score > 20 && !excluded.has(String(c.username || '').toLowerCase()))
      .sort((a, b) => b._score - a._score);

    const openTop = scored.find((c) => c.hasFreeUploadSlot && c.queueLength === 0);
    if (openTop) {
      bestOpen = openTop;
      if (attempt >= 1 && (openTop.ext === 'FLAC' || openTop.bitRate >= 256 || openTop._score >= 120)) {
        break;
      }
    }
    if (!bestFallback && scored.length) {
      const shortQ = scored.find((c) => c.queueLength <= 5);
      if (shortQ) bestFallback = shortQ;
    }
  }

  const chosen = bestOpen || bestFallback;
  if (!chosen) {
    return {
      queued: false,
      reason: totalFound > 0 ? `Found ${totalFound} files, but none matched cleanly with a short queue` : 'No Soulseek peers returned results for this track',
      searchId: started.id,
      query: cleanQuery,
      totalFound,
      slskdUrl: started.url
    };
  }

  slskdDownloadHints.set(chosen.filename, { artist, title });
  await enqueueSlskdDownload(base, chosen.username, chosen.filename, chosen.size);
  const { _score, ...cleanFile } = chosen;
  return {
    queued: true,
    file: cleanFile,
    searchId: started.id,
    query: cleanQuery,
    totalFound,
    slskdUrl: started.url
  };
}

async function getSlskdDownloadStatus(baseUrl, username, filename) {
  const users = await fetchSlskdDownloads(baseUrl);
  for (const user of Array.isArray(users) ? users : []) {
    if (username && user.username !== username) continue;
    for (const dir of user.directories || []) {
      for (const file of dir.files || []) {
        if (file.filename === filename) {
          const stateStr = String(file.state || '');
          const low = stateStr.toLowerCase();
          const completed = low.includes('succeeded') || (low.includes('completed') && !low.includes('errored') && !low.includes('cancelled') && !low.includes('rejected') && !low.includes('timedout'));
          const failed = low.includes('errored') || low.includes('rejected') || low.includes('cancelled') || low.includes('timedout');
          let organizedPath = null;
          if (completed) {
            organizedPath = organizeSlskdMusicFile(file.filename);
          }
          return {
            found: true,
            state: stateStr,
            percentComplete: Math.round(Number(file.percentComplete || 0)),
            averageSpeed: Number(file.averageSpeed || 0),
            bytesTransferred: Number(file.bytesTransferred || 0),
            size: Number(file.size || 0),
            completed,
            failed,
            organized: Boolean(organizedPath)
          };
        }
      }
    }
  }
  return { found: false, state: 'Unknown', percentComplete: 0, completed: false, failed: false };
}

async function fetchSlskdDownloads(baseUrl) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base) return [];
  const headers = await getSlskdAuthHeaders(base);
  if (!headers) return [];
  const parsed = new URL(`${base}/api/v0/transfers/downloads`);
  const client = parsed.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(
      parsed,
      { method: 'GET', headers: { Accept: 'application/json', ...headers } },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c.toString('utf8')));
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`HTTP ${res.statusCode}`));
          try {
            resolve(raw ? JSON.parse(raw) : []);
          } catch {
            resolve([]);
          }
        });
      }
    );
    req.setTimeout(10000, () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function triggerAbsLibraryScan(absUrl, absToken) {
  if (!absUrl || !absToken) throw new Error('Audiobookshelf not configured');
  const libsRes = await absRequestJson('GET', `${absUrl}/api/libraries`, absToken);
  const bookLibs = (libsRes.libraries || []).filter((l) => l.mediaType === 'book');
  let scanned = 0;
  for (const lib of bookLibs) {
    await absRequestJson('POST', `${absUrl}/api/libraries/${encodeURIComponent(lib.id)}/scan`, absToken, {});
    scanned += 1;
  }
  return { ok: true, scanned };
}

// Background slskd watcher: automatically triggers Audiobookshelf scan when new audiobook downloads finish
const seenCompletedSlskdIds = new Set();
let slskdWatcherInitialized = false;
async function pollSlskdCompletedDownloads() {
  if (!DEFAULT_SLSKD_URL) return;
  try {
    const users = await fetchSlskdDownloads(DEFAULT_SLSKD_URL);
    let newBookCompleted = false;
    for (const u of Array.isArray(users) ? users : []) {
      for (const dir of u.directories || []) {
        for (const f of dir.files || []) {
          const stateStr = String(f.state || '');
          if (!/Completed/i.test(stateStr) || /Errored|Cancelled|Rejected/i.test(stateStr)) continue;
          const id = `${u.username}:${f.filename}`;
          if (seenCompletedSlskdIds.has(id)) continue;
          seenCompletedSlskdIds.add(id);
          if (slskdWatcherInitialized) {
            if (/\.(flac|mp3|m4a|aac|ogg|opus|wav)$/i.test(String(f.filename || ''))) {
              organizeSlskdMusicFile(f.filename);
            }
            const fn = String(f.filename || '');
            const isBook = /\.(m4b|opus|mp3|m4a)$/i.test(fn) && (/audiobook|book|\.m4b$/i.test(fn) || Number(f.size || 0) > 25 * 1024 * 1024);
            if (isBook) newBookCompleted = true;
          }
        }
      }
    }
    slskdWatcherInitialized = true;
    if (newBookCompleted && DEFAULT_ABS_URL && DEFAULT_ABS_TOKEN) {
      await triggerAbsLibraryScan(DEFAULT_ABS_URL, DEFAULT_ABS_TOKEN);
      console.log('[Naviffy] Auto-triggered Audiobookshelf scan after Soulseek download completed');
    }
  } catch {
    // ignore transient poll errors
  }
}

async function fetchLyrics(artist, title, album = '', duration = 0) {
  const rawA = String(artist || '').trim();
  const rawT = String(title || '').trim();
  const a = cleanMetaPiece(rawA) || rawA;
  const t = cleanMetaPiece(rawT) || rawT;
  if (!t) return { syncedLyrics: null, plainLyrics: null };

  const cacheKey = `${a}::${t}`.toLowerCase();
  if (lyricsCache.has(cacheKey)) return lyricsCache.get(cacheKey);

  let result = { syncedLyrics: null, plainLyrics: null };
  try {
    if (a) {
      const p = new URLSearchParams({ artist_name: a, track_name: t });
      if (album) p.set('album_name', cleanMetaPiece(album) || album);
      if (duration > 0) p.set('duration', String(Math.round(duration)));
      const exact = await fetchJson(`https://lrclib.net/api/get?${p.toString()}`, 5000).catch(() => null);
      if (exact && (exact.syncedLyrics || exact.plainLyrics)) {
        result = { syncedLyrics: exact.syncedLyrics || null, plainLyrics: exact.plainLyrics || null };
      }
    }
    if (!result.syncedLyrics && !result.plainLyrics) {
      const q = new URLSearchParams({ q: [a, t].filter(Boolean).join(' ') });
      const list = await fetchJson(`https://lrclib.net/api/search?${q.toString()}`, 5000).catch(() => []);
      const hit = Array.isArray(list) ? list.find((x) => x.syncedLyrics || x.plainLyrics) : null;
      if (hit) {
        result = { syncedLyrics: hit.syncedLyrics || null, plainLyrics: hit.plainLyrics || null };
      }
    }
    // Last fallback: search by cleaned title only if artist had extra radio text
    if (!result.syncedLyrics && !result.plainLyrics && a && t.length >= 4) {
      const q2 = new URLSearchParams({ track_name: t });
      const list2 = await fetchJson(`https://lrclib.net/api/search?${q2.toString()}`, 5000).catch(() => []);
      const hit2 = Array.isArray(list2) ? list2.find((x) => x.syncedLyrics || x.plainLyrics) : null;
      if (hit2) {
        result = { syncedLyrics: hit2.syncedLyrics || null, plainLyrics: hit2.plainLyrics || null };
      }
    }
  } catch {
    // ignore
  }

  // Only cache positive hits so transient failures can retry
  if (result.syncedLyrics || result.plainLyrics) {
    if (lyricsCache.size >= 150) {
      lyricsCache.delete(lyricsCache.keys().next().value);
    }
    lyricsCache.set(cacheKey, result);
  }
  return result;
}

const USERS_DATA_DIR = path.join(DATA_DIR, 'users');

function sanitizeUsername(raw) {
  const clean = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_').slice(0, 64);
  return clean || 'default';
}

function getReqUser(req, urlObj) {
  return sanitizeUsername(req.headers['x-naviffy-user'] || urlObj.searchParams.get('user') || 'default');
}

function userDataPath(username, filename) {
  const u = sanitizeUsername(username);
  const dir = path.join(USERS_DATA_DIR, u);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, filename);
}

function loadPodcastStore(username = 'default', allowLegacyMigrate = false) {
  const userFile = userDataPath(username, 'podcasts.json');
  try {
    if (fs.existsSync(userFile)) {
      const parsed = JSON.parse(fs.readFileSync(userFile, 'utf8'));
      return {
        subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
        progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {}
      };
    }
    // Migrate legacy single-user podcasts.json seamlessly for the owner/admin or default user
    if ((allowLegacyMigrate || sanitizeUsername(username) === 'default') && fs.existsSync(PODCASTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PODCASTS_FILE, 'utf8'));
      const store = {
        subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
        progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {}
      };
      savePodcastStore(username, store);
      return store;
    }
  } catch {
    // ignore corrupt/missing file
  }
  return { subscriptions: [], progress: {} };
}

function savePodcastStore(username, store) {
  if (typeof username === 'object' && store === undefined) {
    store = username;
    username = 'default';
  }
  const userFile = userDataPath(username, 'podcasts.json');
  const tmp = `${userFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, userFile);
}

function loadBookmarksStore(username = 'default') {
  const userFile = userDataPath(username, 'audiobook_bookmarks.json');
  try {
    if (fs.existsSync(userFile)) {
      const parsed = JSON.parse(fs.readFileSync(userFile, 'utf8'));
      if (Array.isArray(parsed.bookmarks)) return { bookmarks: parsed.bookmarks };
    }
  } catch {
    // ignore corrupt/missing file
  }
  return { bookmarks: [] };
}

function saveBookmarksStore(username, store) {
  if (typeof username === 'object' && store === undefined) {
    store = username;
    username = 'default';
  }
  const userFile = userDataPath(username, 'audiobook_bookmarks.json');
  const tmp = `${userFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, userFile);
}

// --- 1-Click Full Album Lookup & Batch Soulseek Download ---
async function lookupAlbumNameViaItunes(artist, title) {
  const term = [artist, title].filter(Boolean).join(' ').trim();
  if (!term) return '';
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=8`;
    const parsed = new URL(url);
    const data = await new Promise((resolve, reject) => {
      const req = https.request(parsed, { method: 'GET', headers: { Accept: 'application/json' } }, (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c.toString('utf8')));
        res.on('end', () => {
          try { resolve(JSON.parse(raw)); } catch { resolve({}); }
        });
      });
      req.setTimeout(4000, () => { req.destroy(); reject(new Error('timeout')); });
      req.on('error', reject);
      req.end();
    });
    const results = Array.isArray(data?.results) ? data.results : [];
    const artistLow = String(artist || '').toLowerCase();
    const titleLow = String(title || '').toLowerCase();
    const filtered = results.filter((r) => {
      const col = String(r.collectionName || '');
      if (!col || /\b(single|ep)\b/i.test(col) && Number(r.trackCount || 0) <= 3) return false;
      if (/greatest hits|best of|essential|anthology|collection|now that/i.test(col)) return false;
      const aMatch = !artistLow || String(r.artistName || '').toLowerCase().includes(artistLow.split(' ')[0]);
      const tMatch = !titleLow || String(r.trackName || '').toLowerCase().includes(titleLow.split(' ')[0]);
      return aMatch && tMatch;
    });
    const pick = filtered[0] || results.find((r) => Number(r.trackCount || 0) >= 5) || results[0];
    if (!pick?.collectionName) return '';
    return String(pick.collectionName)
      .replace(/\s*\((deluxe|expanded|remaster|anniversary|bonus|special|collector)[^)]*\)/gi, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .trim();
  } catch {
    return '';
  }
}

async function enqueueSlskdBatchDownload(baseUrl, username, files) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('No slskd URL configured');
  const headers = await getSlskdAuthHeaders(base);
  if (!headers) throw new Error('slskd credentials not configured');
  const payload = files.map((f) => ({ filename: f.filename, size: Number(f.size || 0) }));
  await postJson(
    `${base}/api/v0/transfers/downloads/${encodeURIComponent(username)}`,
    payload,
    headers
  );
  return { queued: true, count: payload.length };
}

async function autoDownloadSlskdAlbum({ baseUrl, artist = '', title = '', album = '', dryRun = false }) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('No slskd URL configured');

  let resolvedAlbum = String(album || '').trim();
  if (!resolvedAlbum && artist && title) {
    resolvedAlbum = await lookupAlbumNameViaItunes(artist, title);
  }
  const cleanArtist = cleanSlskdAutoQuery(artist, '');
  const cleanAlbum = cleanSlskdAutoQuery('', resolvedAlbum);
  const query = [cleanArtist, cleanAlbum || cleanSlskdAutoQuery('', title)].filter(Boolean).join(' ').trim();
  if (!query) throw new Error('Artist or album query is required');

  const started = await triggerSlskdSearch(base, query);
  if (!started.started || !started.id) {
    return { queued: false, reason: 'Could not start Soulseek search', query, album: resolvedAlbum };
  }

  let bestOpenGroup = null;
  let bestFallbackGroup = null;
  let totalFiles = 0;

  const albumTokens = tokenizeSlskdText(resolvedAlbum);
  const artistTokens = tokenizeSlskdText(artist);
  const titleTokens = tokenizeSlskdText(title);
  const reqLow = `${artist} ${resolvedAlbum} ${title}`.toLowerCase();

  for (let attempt = 0; attempt < 12; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 2500 : 1500));
    let candidates = [];
    try {
      candidates = await fetchSlskdRawCandidates(base, started.id);
    } catch {
      continue;
    }
    totalFiles = candidates.length;
    if (!candidates.length) continue;

    // Group by (username, directory)
    const groups = new Map();
    for (const c of candidates) {
      const sz = Number(c.size || 0);
      if (sz > 0 && (sz < 800000 || sz > 200000000)) continue;
      const lastSep = Math.max(c.filename.lastIndexOf('\\'), c.filename.lastIndexOf('/'));
      const dir = lastSep > 0 ? c.filename.slice(0, lastSep) : '';
      const gkey = `${c.username}::${dir}`;
      if (!groups.has(gkey)) {
        groups.set(gkey, {
          username: c.username,
          dir,
          dirName: dir.split(/[\\/]/).filter(Boolean).pop() || dir,
          hasFreeUploadSlot: c.hasFreeUploadSlot,
          queueLength: c.queueLength,
          uploadSpeed: c.uploadSpeed,
          files: []
        });
      }
      groups.get(gkey).files.push(c);
    }

    const scoredGroups = [];
    for (const g of groups.values()) {
      const count = g.files.length;
      if (count < 4 || count > 35) continue;
      const dirLow = g.dir.toLowerCase();
      let score = 0;

      if (artistTokens.length) {
        const aHits = artistTokens.filter((t) => dirLow.includes(t)).length;
        if (aHits === 0) continue;
        score += (aHits / artistTokens.length) * 35;
      }
      if (albumTokens.length) {
        const alHits = albumTokens.filter((t) => dirLow.includes(t)).length;
        if (alHits / albumTokens.length < 0.5) continue;
        score += (alHits / albumTokens.length) * 50;
      }
      if (titleTokens.length) {
        const hasRequestedSong = g.files.some((f) => {
          const sn = f.shortName.toLowerCase();
          return titleTokens.filter((t) => sn.includes(t)).length / titleTokens.length >= 0.6;
        });
        if (hasRequestedSong) score += 25;
      }

      for (const bad of ['karaoke', 'instrumental', 'tribute', 'cover', 'live', 'bootleg', 'greatest hits', 'best of']) {
        if (dirLow.includes(bad) && !reqLow.includes(bad)) score -= 35;
      }

      const flacRatio = g.files.filter((f) => f.ext === 'FLAC').length / count;
      const hiMp3Ratio = g.files.filter((f) => f.bitRate >= 256).length / count;
      if (flacRatio >= 0.8) score += 30;
      else if (hiMp3Ratio >= 0.8) score += 22;
      else score += 10;

      if (g.hasFreeUploadSlot && g.queueLength === 0) score += 35;
      else if (g.hasFreeUploadSlot) score += 15;
      else if (g.queueLength <= 3) score += 5;
      else score -= Math.min(30, g.queueLength * 5);

      score += Math.min(12, count);
      score += Math.min(12, Math.log10(Math.max(1, g.uploadSpeed || 1)) * 2);

      if (score > 45) {
        scoredGroups.push({ ...g, _score: score, format: flacRatio >= 0.8 ? 'FLAC' : hiMp3Ratio >= 0.8 ? 'MP3 320k' : g.files[0].ext });
      }
    }

    scoredGroups.sort((a, b) => b._score - a._score);
    const openTop = scoredGroups.find((g) => g.hasFreeUploadSlot && g.queueLength === 0);
    if (openTop) {
      bestOpenGroup = openTop;
      if (attempt >= 1 && (openTop.format === 'FLAC' || openTop._score >= 130)) break;
    }
    if (!bestFallbackGroup && scoredGroups.length) {
      const shortQ = scoredGroups.find((g) => g.queueLength <= 5);
      if (shortQ) bestFallbackGroup = shortQ;
    }
  }

  const chosen = bestOpenGroup || bestFallbackGroup;
  if (!chosen) {
    return {
      queued: false,
      album: resolvedAlbum,
      query,
      totalFiles,
      reason: resolvedAlbum
        ? `No complete album folder found on Soulseek for "${resolvedAlbum}"`
        : 'Could not find a complete album folder on Soulseek'
    };
  }

  // Deduplicate by shortName and sort naturally
  const uniqueFiles = [];
  const seenNames = new Set();
  for (const f of chosen.files.sort((a, b) => a.shortName.localeCompare(b.shortName))) {
    if (seenNames.has(f.shortName)) continue;
    seenNames.add(f.shortName);
    uniqueFiles.push(f);
  }

  const tracksToQueue = uniqueFiles.filter((f) => {
    const stem = f.shortName.replace(/\.[^.]+$/, '').replace(/^\d+[\s._-]+/, '');
    return !findExistingLibraryTrack(artist, stem);
  });
  const skippedExisting = uniqueFiles.length - tracksToQueue.length;
  if (!dryRun && tracksToQueue.length === 0) {
    return {
      queued: false,
      alreadyInLibrary: true,
      album: resolvedAlbum || chosen.dirName,
      trackCount: 0,
      skippedExisting,
      reason: `All ${uniqueFiles.length} tracks from "${resolvedAlbum || chosen.dirName}" are already in your library`
    };
  }

  if (!dryRun) {
    for (const f of tracksToQueue) {
      slskdDownloadHints.set(f.filename, { artist, title: f.shortName });
    }
    await enqueueSlskdBatchDownload(base, chosen.username, tracksToQueue);
  }

  return {
    queued: !dryRun,
    dryRun,
    album: resolvedAlbum || chosen.dirName,
    dirName: chosen.dirName,
    username: chosen.username,
    format: chosen.format,
    trackCount: uniqueFiles.length,
    query,
    slskdUrl: started.url
  };
}

// --- Soulseek Downloads Drawer Helpers ---
function slskdDeleteRequest(urlStr, headers = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      parsed,
      { method: 'DELETE', headers: { Accept: 'application/json', ...headers } },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c.toString('utf8')));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) return resolve({ ok: true, status: res.statusCode });
          return reject(new Error(`HTTP ${res.statusCode}: ${raw.slice(0, 120)}`));
        });
      }
    );
    req.setTimeout(8000, () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function listSlskdTransfers(baseUrl) {
  const users = await fetchSlskdDownloads(baseUrl);
  const items = [];
  for (const user of Array.isArray(users) ? users : []) {
    for (const dir of user.directories || []) {
      for (const file of dir.files || []) {
        const stateStr = String(file.state || '');
        const low = stateStr.toLowerCase();
        const failed = low.includes('errored') || low.includes('rejected') || low.includes('cancelled') || low.includes('timedout');
        const completed = !failed && (low.includes('succeeded') || low.includes('completed'));
        const active = !completed && !failed && (low.includes('inprogress') || low.includes('initializing'));
        const queued = !completed && !failed && !active;
        const fn = String(file.filename || '');
        const shortName = fn.split(/[\\/]/).pop() || fn;
        items.push({
          id: file.id || '',
          username: user.username || '',
          filename: fn,
          shortName,
          size: Number(file.size || 0),
          bytesTransferred: Number(file.bytesTransferred || 0),
          percentComplete: Math.round(Number(file.percentComplete || 0)),
          averageSpeed: Number(file.averageSpeed || 0),
          state: stateStr,
          active,
          queued,
          completed,
          failed,
          requestedAt: file.requestedAt || file.enqueuedAt || ''
        });
      }
    }
  }
  const rank = (x) => (x.active ? 0 : x.queued ? 1 : x.failed ? 2 : 3);
  items.sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return String(b.requestedAt || '').localeCompare(String(a.requestedAt || ''));
  });
  return {
    transfers: items.slice(0, 50),
    activeCount: items.filter((x) => x.active || x.queued).length
  };
}

async function cancelSlskdTransfer(baseUrl, username, id) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('No slskd URL configured');
  const headers = await getSlskdAuthHeaders(base);
  if (!headers) throw new Error('slskd credentials not configured');
  await slskdDeleteRequest(
    `${base}/api/v0/transfers/downloads/${encodeURIComponent(username)}/${encodeURIComponent(id)}?remove=true`,
    headers
  );
  return { ok: true };
}

async function clearCompletedSlskdTransfers(baseUrl) {
  const base = String(baseUrl || DEFAULT_SLSKD_URL || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('No slskd URL configured');
  const headers = await getSlskdAuthHeaders(base);
  if (!headers) throw new Error('slskd credentials not configured');
  await slskdDeleteRequest(`${base}/api/v0/transfers/downloads/all/completed`, headers);
  return { ok: true };
}

// --- SeatGeek Live Artist Tour Dates Lookup ---
const tourDatesCache = new Map();

function httpsGetJson(urlStr, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      parsed,
      { method: 'GET', headers: { Accept: 'application/json', 'User-Agent': 'Naviffy/1.0' } },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c.toString('utf8')));
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`HTTP ${res.statusCode}`));
          }
          try {
            resolve(raw ? JSON.parse(raw) : {});
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function fetchArtistTourDates(rawArtist) {
  const artist = String(rawArtist || '')
    .replace(/\b(feat\.?|ft\.?|featuring|with)\s+.*$/i, '')
    .replace(/\s*[,;/]\s*.*$/, '')
    .trim();
  if (!artist) throw new Error('Artist name is required');
  if (!SEATGEEK_CLIENT_ID) {
    return { configured: false, artist, events: [], totalUpcoming: 0, nearBostonCount: 0 };
  }

  const cacheKey = artist.toLowerCase();
  const cached = tourDatesCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    return cached.data;
  }

  const perfUrl = `https://api.seatgeek.com/2/performers?q=${encodeURIComponent(artist)}&client_id=${encodeURIComponent(SEATGEEK_CLIENT_ID)}&per_page=8`;
  const perfData = await httpsGetJson(perfUrl);
  const performers = Array.isArray(perfData?.performers) ? perfData.performers : [];

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const targetNorm = norm(artist);
  let performer =
    performers.find((p) => norm(p.name) === targetNorm) ||
    performers.find((p) => p.type === 'band' && norm(p.name).includes(targetNorm)) ||
    performers.find((p) => p.type === 'band') ||
    performers[0] ||
    null;

  if (!performer) {
    const empty = { configured: true, artist, matchedName: artist, image: '', performerUrl: '', totalUpcoming: 0, nearBostonCount: 0, events: [] };
    tourDatesCache.set(cacheKey, { ts: Date.now(), data: empty });
    return empty;
  }

  const evUrl = `https://api.seatgeek.com/2/events?performers.id=${encodeURIComponent(performer.id)}&client_id=${encodeURIComponent(SEATGEEK_CLIENT_ID)}&per_page=50&sort=datetime_utc.asc`;
  const evData = await httpsGetJson(evUrl);
  const rawEvents = Array.isArray(evData?.events) ? evData.events : [];
  const NEW_ENGLAND = new Set(['MA', 'NH', 'RI', 'CT', 'ME', 'VT']);

  const events = rawEvents.map((e) => {
    const v = e.venue || {};
    const state = String(v.state || '').toUpperCase();
    const isNearBoston = NEW_ENGLAND.has(state);
    return {
      id: e.id,
      title: String(e.short_title || e.title || performer.name),
      dateLocal: String(e.datetime_local || ''),
      date: String(e.datetime_local || '').slice(0, 10),
      timeTbd: Boolean(e.time_tbd),
      venue: String(v.name || ''),
      city: String(v.city || ''),
      state,
      country: String(v.country || ''),
      displayLocation: String(v.display_location || [v.city, state].filter(Boolean).join(', ')),
      lat: v.location?.lat != null ? Number(v.location.lat) : null,
      lon: v.location?.lon != null ? Number(v.location.lon) : null,
      url: String(e.url || performer.url || ''),
      lowestPrice: e.stats?.lowest_price ? Number(e.stats.lowest_price) : null,
      isNearBoston
    };
  });

  const result = {
    configured: true,
    artist,
    matchedName: String(performer.name || artist),
    image: String(performer.image || performer.images?.huge || ''),
    performerUrl: String(performer.url || ''),
    totalUpcoming: Number(performer.num_upcoming_events || events.length),
    nearBostonCount: events.filter((e) => e.isNearBoston).length,
    events
  };

  if (tourDatesCache.size >= 80) {
    tourDatesCache.delete(tourDatesCache.keys().next().value);
  }
  tourDatesCache.set(cacheKey, { ts: Date.now(), data: result });
  return result;
}

// --- Greater Boston Live Shows (BostonShows.org + SeatGeek Boston) ---
let bostonShowsCache = { ts: 0, data: null };

function decodeHtmlEntitiesBasic(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function fetchBostonShowsOrg(maxDays = 10) {
  return new Promise((resolve) => {
    const today = new Date();
    const todayIso = today.toISOString().slice(0, 10);
    const cutoff = new Date(today.getTime() + maxDays * 86400000).toISOString().slice(0, 10);
    let raw = '';
    const req = https.request(
      'https://bostonshows.org/',
      { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return resolve([]);
        }
        res.setEncoding('utf8');
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          try { req.destroy(); } catch {}
          const events = [];
          const dayRegex = /data-date="(\d{4}-\d{2}-\d{2})"([\s\S]*?)(?=<div[^>]+data-date="\d{4}-\d{2}-\d{2}"|$)/g;
          let dm;
          while ((dm = dayRegex.exec(raw)) !== null) {
            const date = dm[1];
            if (date < todayIso) continue;
            if (date > cutoff) break;
            const block = dm[2];
            const rowRe = /<tr class="event"([\s\S]*?)<\/tr>/g;
            let rm;
            while ((rm = rowRe.exec(block)) !== null) {
              const rowHtml = rm[1];
              const attr = (name) => {
                const m = rowHtml.match(new RegExp(`data-${name}="([^"]*)"`));
                return m ? decodeHtmlEntitiesBasic(m[1]) : '';
              };
              const timeM = rowHtml.match(/<td class="event-start">([\s\S]*?)<\/td>/);
              const titleM = rowHtml.match(/<div class="event-title">[\s\S]*?<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/);
              const titleFallbackM = !titleM ? rowHtml.match(/<div class="event-title">([\s\S]*?)<\/div>/) : null;
              const title = decodeHtmlEntitiesBasic(
                titleM ? titleM[2].replace(/<[^>]+>/g, '') : titleFallbackM ? titleFallbackM[1].replace(/<[^>]+>/g, '') : ''
              );
              if (!title) continue;
              const url = titleM ? decodeHtmlEntitiesBasic(titleM[1]) : 'https://bostonshows.org/';
              events.push({
                source: 'bostonshows',
                date,
                time: timeM ? decodeHtmlEntitiesBasic(timeM[1].replace(/<[^>]+>/g, '')) : '',
                title,
                venue: attr('venue'),
                city: attr('city') || 'Boston',
                genre: attr('genre'),
                ages: attr('ages'),
                url,
                lowestPrice: null
              });
              if (events.length >= 250) break;
            }
            if (events.length >= 250) break;
          }
          resolve(events);
        };
        res.on('data', (chunk) => {
          raw += chunk;
          // Stop streaming once we have passed our cutoff date or ~1.4MB
          if (raw.length > 1400000 || raw.includes(`data-date="${cutoff}"`)) {
            finish();
          }
        });
        res.on('end', finish);
      }
    );
    req.setTimeout(10000, () => {
      try { req.destroy(); } catch {}
      resolve([]);
    });
    req.on('error', () => resolve([]));
    req.end();
  });
}

async function fetchSeatGeekBostonShows(maxDays = 10) {
  if (!SEATGEEK_CLIENT_ID) return [];
  const now = new Date();
  const cutoff = new Date(now.getTime() + maxDays * 86400000).toISOString().slice(0, 10);
  try {
    const url = `https://api.seatgeek.com/2/events?taxonomies.name=concert&lat=42.4793&lon=-71.1523&range=25mi&per_page=60&sort=datetime_utc.asc&client_id=${encodeURIComponent(SEATGEEK_CLIENT_ID)}`;
    const data = await httpsGetJson(url, 8000);
    return (Array.isArray(data?.events) ? data.events : [])
      .map((e) => {
        const v = e.venue || {};
        const date = String(e.datetime_local || '').slice(0, 10);
        const hhmm = String(e.datetime_local || '').slice(11, 16);
        return {
          source: 'seatgeek',
          date,
          time: e.time_tbd ? '' : hhmm,
          title: String(e.short_title || e.title || ''),
          venue: String(v.name || ''),
          city: String(v.city || 'Boston'),
          genre: '',
          ages: '',
          url: String(e.url || ''),
          lowestPrice: e.stats?.lowest_price ? Number(e.stats.lowest_price) : null
        };
      })
      .filter((e) => e.title && e.date && e.date <= cutoff);
  } catch {
    return [];
  }
}

async function getBostonAreaShows(force = false) {
  if (!force && bostonShowsCache.data && Date.now() - bostonShowsCache.ts < 60 * 60 * 1000) {
    return bostonShowsCache.data;
  }
  const [localClub, seatgeek] = await Promise.all([
    fetchBostonShowsOrg(10),
    fetchSeatGeekBostonShows(10)
  ]);
  const combined = [...localClub, ...seatgeek].sort((a, b) => a.date.localeCompare(b.date));
  const result = {
    updatedAt: new Date().toISOString(),
    counts: {
      total: combined.length,
      bostonshows: localClub.length,
      seatgeek: seatgeek.length
    },
    events: combined
  };
  bostonShowsCache = { ts: Date.now(), data: result };
  return result;
}

// --- Library Artist Tour Radar (My Artists Coming Near Your City) ---
function haversineMiles(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((v) => v == null || Number.isNaN(Number(v)))) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

async function scanTourRadarForArtists({ artists = [], city = 'Boston, MA', rangeMi = 100 }) {
  if (!SEATGEEK_CLIENT_ID) {
    return { configured: false, city, rangeMi, scannedCount: 0, nearby: [], anywhere: [] };
  }
  const geo = await geocodeCity(city);
  const cleanArtists = [];
  const seen = new Set();
  for (const raw of Array.isArray(artists) ? artists : []) {
    const a = String(raw || '').trim();
    const low = a.toLowerCase();
    if (!a || low === 'various artists' || low === 'various' || low === 'unknown artist' || seen.has(low)) continue;
    seen.add(low);
    cleanArtists.push(a);
    if (cleanArtists.length >= 45) break;
  }

  const nearby = [];
  const anywhere = [];
  const batchSize = 5;
  for (let i = 0; i < cleanArtists.length; i += batchSize) {
    const batch = cleanArtists.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((artist) => fetchArtistTourDates(artist).catch(() => null))
    );
    for (const data of results) {
      if (!data || !Array.isArray(data.events) || !data.events.length) continue;
      // Pick up to 2 earliest anywhere shows per artist so the "Anywhere" tab stays balanced
      let addedAny = 0;
      for (const ev of data.events) {
        const dist = haversineMiles(geo.lat, geo.lon, ev.lat, ev.lon);
        const enriched = {
          ...ev,
          artist: data.matchedName || data.artist,
          artistImage: data.image || '',
          distanceMi: dist
        };
        if (dist != null && dist <= Number(rangeMi || 100)) {
          nearby.push(enriched);
        }
        if (addedAny < 2) {
          anywhere.push(enriched);
          addedAny += 1;
        }
      }
    }
  }

  nearby.sort((a, b) => a.date.localeCompare(b.date) || (a.distanceMi ?? 9999) - (b.distanceMi ?? 9999));
  anywhere.sort((a, b) => a.date.localeCompare(b.date));

  return {
    configured: true,
    city: geo.label,
    rangeMi: Number(rangeMi || 100),
    scannedCount: cleanArtists.length,
    nearby: nearby.slice(0, 80),
    anywhere: anywhere.slice(0, 80)
  };
}

// --- Multi-City Local Shows (Geocoding + SeatGeek + BostonShows.org for Greater Boston) ---
const localShowsByCityCache = new Map();
const cityGeoCache = new Map();

const PRESET_CITY_COORDS = {
  'boston, ma': { lat: 42.3601, lon: -71.0589, label: 'Boston, MA', isBoston: true },
  'boston': { lat: 42.3601, lon: -71.0589, label: 'Boston, MA', isBoston: true },
  'woburn, ma': { lat: 42.4793, lon: -71.1523, label: 'Woburn / Boston, MA', isBoston: true },
  'cambridge, ma': { lat: 42.3736, lon: -71.1097, label: 'Cambridge / Boston, MA', isBoston: true },
  'somerville, ma': { lat: 42.3876, lon: -71.0995, label: 'Somerville / Boston, MA', isBoston: true },
  'new york, ny': { lat: 40.7128, lon: -74.006, label: 'New York, NY', isBoston: false },
  'nyc': { lat: 40.7128, lon: -74.006, label: 'New York, NY', isBoston: false },
  'providence, ri': { lat: 41.824, lon: -71.4128, label: 'Providence, RI', isBoston: false },
  'portland, me': { lat: 43.6591, lon: -70.2568, label: 'Portland, ME', isBoston: false },
  'nashville, tn': { lat: 36.1627, lon: -86.7816, label: 'Nashville, TN', isBoston: false },
  'austin, tx': { lat: 30.2672, lon: -97.7431, label: 'Austin, TX', isBoston: false },
  'chicago, il': { lat: 41.8781, lon: -87.6298, label: 'Chicago, IL', isBoston: false },
  'los angeles, ca': { lat: 34.0522, lon: -118.2437, label: 'Los Angeles, CA', isBoston: false },
  'san francisco, ca': { lat: 37.7749, lon: -122.4194, label: 'San Francisco, CA', isBoston: false },
  'seattle, wa': { lat: 47.6062, lon: -122.3321, label: 'Seattle, WA', isBoston: false },
  'denver, co': { lat: 39.7392, lon: -104.9903, label: 'Denver, CO', isBoston: false },
  'miami, fl': { lat: 25.7617, lon: -80.1918, label: 'Miami, FL', isBoston: false },
  'philadelphia, pa': { lat: 39.9526, lon: -75.1652, label: 'Philadelphia, PA', isBoston: false },
  'washington, dc': { lat: 38.9072, lon: -77.0369, label: 'Washington, DC', isBoston: false }
};

function isGreaterBostonCoords(lat, lon) {
  const dLat = lat - 42.3601;
  const dLon = lon - (-71.0589);
  return Math.sqrt(dLat * dLat + dLon * dLon) < 0.35;
}

async function geocodeCity(rawCity) {
  const q = String(rawCity || 'Boston, MA').trim() || 'Boston, MA';
  const key = q.toLowerCase();
  if (PRESET_CITY_COORDS[key]) return PRESET_CITY_COORDS[key];
  if (cityGeoCache.has(key)) return cityGeoCache.get(key);

  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&addressdetails=1`;
  const list = await httpsGetJson(url, 8000);
  const first = Array.isArray(list) ? list[0] : null;
  if (!first || !first.lat || !first.lon) {
    throw new Error(`Could not find city "${q}"`);
  }
  const lat = Number(first.lat);
  const lon = Number(first.lon);
  const addr = first.address || {};
  const cityName = addr.city || addr.town || addr.village || addr.municipality || first.name || q;
  const st = addr.state_code || addr.state || addr.country_code?.toUpperCase() || '';
  const label = st && !String(cityName).toLowerCase().includes(String(st).toLowerCase()) ? `${cityName}, ${st}` : String(cityName);
  const res = { lat, lon, label, isBoston: isGreaterBostonCoords(lat, lon) };
  cityGeoCache.set(key, res);
  return res;
}

async function fetchSeatGeekCityShows(lat, lon, maxDays = 14) {
  if (!SEATGEEK_CLIENT_ID) return [];
  const now = new Date();
  const cutoff = new Date(now.getTime() + maxDays * 86400000).toISOString().slice(0, 10);
  try {
    const url = `https://api.seatgeek.com/2/events?taxonomies.name=concert&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&range=25mi&per_page=80&sort=datetime_utc.asc&client_id=${encodeURIComponent(SEATGEEK_CLIENT_ID)}`;
    const data = await httpsGetJson(url, 8000);
    return (Array.isArray(data?.events) ? data.events : [])
      .map((e) => {
        const v = e.venue || {};
        const date = String(e.datetime_local || '').slice(0, 10);
        const hhmm = String(e.datetime_local || '').slice(11, 16);
        return {
          source: 'seatgeek',
          date,
          time: e.time_tbd ? '' : hhmm,
          title: String(e.short_title || e.title || ''),
          venue: String(v.name || ''),
          city: String(v.city || ''),
          genre: '',
          ages: '',
          url: String(e.url || ''),
          lowestPrice: e.stats?.lowest_price ? Number(e.stats.lowest_price) : null
        };
      })
      .filter((e) => e.title && e.date && e.date <= cutoff);
  } catch {
    return [];
  }
}

async function getLocalShowsForCity(rawCity = 'Boston, MA', force = false) {
  const geo = await geocodeCity(rawCity);
  const ckey = `${geo.lat.toFixed(2)},${geo.lon.toFixed(2)}`;
  const cached = localShowsByCityCache.get(ckey);
  if (!force && cached && Date.now() - cached.ts < 30 * 60 * 1000) {
    return cached.data;
  }

  const [localClub, seatgeek] = await Promise.all([
    geo.isBoston ? fetchBostonShowsOrg(10) : Promise.resolve([]),
    fetchSeatGeekCityShows(geo.lat, geo.lon, geo.isBoston ? 10 : 14)
  ]);

  const combined = [...localClub, ...seatgeek].sort((a, b) => a.date.localeCompare(b.date));
  const result = {
    city: geo.label,
    isBoston: geo.isBoston,
    updatedAt: new Date().toISOString(),
    counts: {
      total: combined.length,
      bostonshows: localClub.length,
      seatgeek: seatgeek.length
    },
    events: combined
  };
  if (localShowsByCityCache.size >= 30) {
    localShowsByCityCache.delete(localShowsByCityCache.keys().next().value);
  }
  localShowsByCityCache.set(ckey, { ts: Date.now(), data: result });
  return result;
}

// --- Band Bio (Wikipedia) + Top Songs Ranking (iTunes) ---
const artistInfoCache = new Map();

async function fetchWikipediaArtistSummary(artist) {
  const clean = String(artist || '').trim();
  if (!clean) return null;
  const trySummary = async (title) => {
    try {
      const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
      const d = await httpsGetJson(url, 6000);
      if (d && d.extract && d.type !== 'disambiguation') {
        return {
          title: d.title || clean,
          description: d.description || '',
          extract: d.extract || '',
          image: d.thumbnail?.source || d.originalimage?.source || '',
          wikiUrl: d.content_urls?.desktop?.page || ''
        };
      }
    } catch {}
    return null;
  };

  // 1. Direct lookup first, verify it's music-related if description exists
  const direct = await trySummary(clean);
  const musicRe = /band|musician|singer|songwriter|rapper|composer|duo|trio|group|artist|rock|pop|jazz|folk|blues|country|metal|hip hop|electronic|dj|orchestra|vocalist|guitarist|pianist/i;
  if (direct && (!direct.description || musicRe.test(direct.description) || musicRe.test(direct.extract.slice(0, 260)))) {
    return direct;
  }

  // 2. Fallback: Wikipedia search scoped to band/musician
  try {
    const sUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(clean + ' band OR musician OR singer')}&srlimit=3&format=json`;
    const sData = await httpsGetJson(sUrl, 6000);
    const hits = sData?.query?.search || [];
    for (const h of hits) {
      if (!h?.title) continue;
      const sum = await trySummary(h.title);
      if (sum && (musicRe.test(sum.description) || musicRe.test(sum.extract.slice(0, 280)))) {
        return sum;
      }
    }
  } catch {}
  return direct;
}

async function fetchArtistInfoAndRanking(rawArtist, rawTitle = '') {
  const artist = String(rawArtist || '')
    .replace(/\b(feat\.?|ft\.?|featuring|with)\s+.*$/i, '')
    .replace(/\s*[,;/]\s*.*$/, '')
    .trim();
  if (!artist) throw new Error('Artist name is required');

  const cacheKey = artist.toLowerCase();
  let baseData = null;
  const cached = artistInfoCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 60 * 60 * 1000) {
    baseData = cached.data;
  } else {
    const [wiki, itunesRaw] = await Promise.all([
      fetchWikipediaArtistSummary(artist),
      httpsGetJson(`https://itunes.apple.com/search?term=${encodeURIComponent(artist)}&entity=song&limit=40`, 7000).catch(() => ({ results: [] }))
    ]);

    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const aNorm = norm(artist);
    const results = Array.isArray(itunesRaw?.results) ? itunesRaw.results : [];
    const matching = results.filter((r) => {
      const rn = norm(r.artistName);
      return rn === aNorm || rn.includes(aNorm) || aNorm.includes(rn);
    });
    const pool = matching.length >= 3 ? matching : results;

    const seenTitles = new Set();
    const topSongs = [];
    for (const r of pool) {
      const tRaw = String(r.trackName || '').trim();
      const tKey = norm(tRaw.replace(/\([^)]*\)|\[[^\]]*\]/g, ''));
      if (!tKey || seenTitles.has(tKey)) continue;
      seenTitles.add(tKey);
      topSongs.push({
        rank: topSongs.length + 1,
        title: tRaw,
        artist: String(r.artistName || artist).trim(),
        album: String(r.collectionName || '').trim(),
        year: String(r.releaseDate || '').slice(0, 4),
        artwork: String(r.artworkUrl100 || ''),
        previewUrl: String(r.previewUrl || '')
      });
      if (topSongs.length >= 25) break;
    }

    baseData = {
      artist: topSongs[0]?.artist || wiki?.title || artist,
      description: wiki?.description || '',
      bio: wiki?.extract || '',
      image: wiki?.image || topSongs[0]?.artwork?.replace('100x100', '300x300') || '',
      wikiUrl: wiki?.wikiUrl || '',
      topSongs
    };

    if (artistInfoCache.size >= 100) {
      artistInfoCache.delete(artistInfoCache.keys().next().value);
    }
    artistInfoCache.set(cacheKey, { ts: Date.now(), data: baseData });
  }

  // Compute rank of the currently playing song (if provided)
  let songRank = null;
  if (rawTitle && baseData.topSongs.length) {
    const cleanT = (s) =>
      String(s || '')
        .toLowerCase()
        .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const target = cleanT(rawTitle);
    const hit = baseData.topSongs.find((s) => {
      const st = cleanT(s.title);
      return st === target || (target.length >= 4 && (st.includes(target) || target.includes(st)));
    });
    if (hit) songRank = hit.rank;
  }

  return {
    ...baseData,
    queryTitle: String(rawTitle || '').trim(),
    songRank,
    totalRanked: baseData.topSongs.length
  };
}

// --- Artist 30s Audio Preview Lookup (iTunes Search API) ---
const artistPreviewCache = new Map();

async function fetchArtistPreviewTracks(rawArtist) {
  const artist = String(rawArtist || '')
    .replace(/\b(with|w\/|feat\.?|ft\.?|featuring|plus|special guest|presents?:?)\b.*$/i, '')
    .replace(/\s*[-–—|:]\s*(tour|live|tribute|album release|record release|birthday|anniversary|night|session|early show|late show).*$/i, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!artist) return { artist: '', tracks: [] };

  const key = artist.toLowerCase();
  const cached = artistPreviewCache.get(key);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) return cached.data;

  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(artist)}&entity=song&limit=10`;
  const data = await httpsGetJson(url, 6000);
  const results = Array.isArray(data?.results) ? data.results : [];
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const target = norm(artist);

  const exact = results.filter((r) => r.previewUrl && norm(r.artistName).includes(target));
  const pool = exact.length ? exact : results.filter((r) => r.previewUrl);
  const seen = new Set();
  const tracks = [];
  for (const r of pool) {
    const tname = String(r.trackName || '').trim();
    if (!tname || seen.has(tname.toLowerCase())) continue;
    seen.add(tname.toLowerCase());
    tracks.push({
      artist: String(r.artistName || artist).trim(),
      title: tname,
      album: String(r.collectionName || '').trim(),
      artwork: String(r.artworkUrl100 || ''),
      previewUrl: String(r.previewUrl || '')
    });
    if (tracks.length >= 3) break;
  }

  const out = { artist, tracks };
  if (artistPreviewCache.size >= 100) {
    artistPreviewCache.delete(artistPreviewCache.keys().next().value);
  }
  artistPreviewCache.set(key, { ts: Date.now(), data: out });
  return out;
}

// --- Gemini AI Mood / Vibe Playlist Generator ---
async function generateAiPlaylist({ prompt, count = 15, libraryArtists = [] }) {
  if (!GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server');
  }
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new Error('Mood or vibe prompt is required');
  const targetCount = Math.max(5, Math.min(25, Number(count) || 15));

  const libHint = Array.isArray(libraryArtists) && libraryArtists.length
    ? `\nThe user's personal music library includes artists such as: ${libraryArtists.slice(0, 45).join(', ')}. Include ~40-50% fitting songs from these artists when they match the vibe, and ~50-60% great complementary discovery tracks.`
    : '';

  const systemPrompt = `You are a master music curator building a cohesive, real-world playlist.
Given the user's mood/vibe prompt, return STRICT JSON matching this schema:
{
  "name": "Short evocative playlist name (3-5 words)",
  "description": "One-sentence mood summary",
  "tracks": [
    { "artist": "Exact Artist Name", "title": "Exact Song Title", "reason": "Short 5-8 word vibe note" }
  ]
}
Rules:
- Return exactly ${targetCount} real, well-known or critically acclaimed songs that genuinely exist.
- Avoid repeating the same artist more than twice.
- Use clean standard artist and song titles (no "(Remastered)" suffixes).${libHint}

User prompt: "${cleanPrompt}"`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const body = {
    contents: [{ parts: [{ text: systemPrompt }] }],
    generationConfig: {
      temperature: 0.85,
      responseMimeType: 'application/json'
    }
  };

  const res = await postJson(url, body);
  const rawText = res?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!rawText) throw new Error('Empty response from Gemini');

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
  const tracks = Array.isArray(parsed.tracks)
    ? parsed.tracks
        .filter((t) => t && t.artist && t.title)
        .map((t) => ({
          artist: String(t.artist).trim(),
          title: String(t.title).trim(),
          reason: String(t.reason || '').trim()
        }))
    : [];
  if (!tracks.length) throw new Error('Gemini did not return any tracks');
  return {
    name: String(parsed.name || cleanPrompt).trim(),
    description: String(parsed.description || '').trim(),
    tracks
  };
}

// --- Per-User Radio History Store (Cross-Device Sync) ---
function loadRadioHistoryStore(username) {
  const userFile = userDataPath(username, 'radio-history.json');
  try {
    if (fs.existsSync(userFile)) {
      const parsed = JSON.parse(fs.readFileSync(userFile, 'utf8'));
      return Array.isArray(parsed.history) ? parsed.history : [];
    }
  } catch {
    // ignore corrupt file
  }
  return [];
}

function saveRadioHistoryStore(username, history) {
  const userFile = userDataPath(username, 'radio-history.json');
  const tmp = `${userFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ history: history.slice(0, 50) }, null, 2), 'utf8');
  fs.renameSync(tmp, userFile);
}

function mergeRadioHistoryEntries(existing, incoming) {
  const combined = [...(Array.isArray(incoming) ? incoming : []), ...(Array.isArray(existing) ? existing : [])];
  combined.sort((a, b) => Number(b?.ts || 0) - Number(a?.ts || 0));
  const out = [];
  const seen = new Set();
  for (const item of combined) {
    if (!item || !item.title) continue;
    const key = `${String(item.artist || '').trim().toLowerCase()}::${String(item.title || '').trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      title: String(item.title).trim(),
      artist: String(item.artist || '').trim(),
      raw: String(item.raw || (item.artist ? `${item.artist} - ${item.title}` : item.title)).trim(),
      station: String(item.station || 'Live Radio').trim(),
      ts: Number(item.ts || Date.now())
    });
    if (out.length >= 50) break;
  }
  return out;
}

// --- Zero-Dependency Audio Tag Reader (FLAC Vorbis Comments + MP3 ID3v2/v1) & Music Auto-Organizer ---
const organizedSlskdPaths = new Set();
const slskdDownloadHints = new Map(); // filename -> { artist, title }

function sanitizeFsSegment(str, fallback = 'Unknown') {
  const cleaned = String(str || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim();
  return cleaned ? cleaned.slice(0, 120) : fallback;
}

function decodeId3Text(buf) {
  if (!buf || !buf.length) return '';
  const enc = buf[0];
  const payload = buf.subarray(1);
  let text = '';
  if (enc === 0) {
    text = payload.toString('latin1');
  } else if (enc === 3) {
    text = payload.toString('utf8');
  } else if (enc === 1 || enc === 2) {
    let data = payload;
    let isBE = enc === 2;
    if (data.length >= 2) {
      if (data[0] === 0xff && data[1] === 0xfe) {
        isBE = false;
        data = data.subarray(2);
      } else if (data[0] === 0xfe && data[1] === 0xff) {
        isBE = true;
        data = data.subarray(2);
      }
    }
    if (isBE) {
      const swapped = Buffer.allocUnsafe(data.length - (data.length % 2));
      for (let i = 0; i + 1 < data.length; i += 2) {
        swapped[i] = data[i + 1];
        swapped[i + 1] = data[i];
      }
      text = swapped.toString('utf16le');
    } else {
      text = data.subarray(0, data.length - (data.length % 2)).toString('utf16le');
    }
  } else {
    text = buf.toString('utf8');
  }
  return text.replace(/\u0000/g, '').trim();
}

function readAudioTags(filePath) {
  const tags = { artist: '', albumArtist: '', album: '', title: '' };
  let fd;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 128) return tags;
    fd = fs.openSync(filePath, 'r');
    const headLen = Math.min(stat.size, 262144);
    const buf = Buffer.alloc(headLen);
    fs.readSync(fd, buf, 0, headLen, 0);

    // FLAC Vorbis Comments
    if (buf.subarray(0, 4).toString('ascii') === 'fLaC') {
      let pos = 4;
      while (pos + 4 <= buf.length) {
        const header = buf[pos];
        const isLast = (header & 0x80) !== 0;
        const blockType = header & 0x7f;
        const blockLen = (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3];
        pos += 4;
        if (blockType === 4 && pos + blockLen <= buf.length) {
          let p = pos;
          const vendorLen = buf.readUInt32LE(p);
          p += 4 + vendorLen;
          if (p + 4 <= pos + blockLen) {
            const count = buf.readUInt32LE(p);
            p += 4;
            for (let i = 0; i < count && p + 4 <= pos + blockLen; i++) {
              const len = buf.readUInt32LE(p);
              p += 4;
              if (p + len > pos + blockLen) break;
              const entry = buf.subarray(p, p + len).toString('utf8');
              p += len;
              const eq = entry.indexOf('=');
              if (eq > 0) {
                const k = entry.slice(0, eq).toUpperCase();
                const v = entry.slice(eq + 1).trim();
                if (k === 'ARTIST' && !tags.artist) tags.artist = v;
                else if ((k === 'ALBUMARTIST' || k === 'ALBUM_ARTIST') && !tags.albumArtist) tags.albumArtist = v;
                else if (k === 'ALBUM' && !tags.album) tags.album = v;
                else if (k === 'TITLE' && !tags.title) tags.title = v;
              }
            }
          }
          break;
        }
        pos += blockLen;
        if (isLast) break;
      }
      return tags;
    }

    // MP3 ID3v2
    if (buf.subarray(0, 3).toString('ascii') === 'ID3' && buf.length >= 10) {
      const ver = buf[3];
      const tagSize = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
      const end = Math.min(buf.length, 10 + tagSize);
      let pos = 10;
      if ((buf[5] & 0x40) !== 0 && pos + 4 <= end) {
        const extSize = ver === 4
          ? ((buf[pos] & 0x7f) << 21) | ((buf[pos + 1] & 0x7f) << 14) | ((buf[pos + 2] & 0x7f) << 7) | (buf[pos + 3] & 0x7f)
          : buf.readUInt32BE(pos);
        pos += extSize;
      }
      while (pos + 10 <= end) {
        const frameId = buf.subarray(pos, pos + 4).toString('ascii');
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
        const fSize = ver === 4
          ? ((buf[pos + 4] & 0x7f) << 21) | ((buf[pos + 5] & 0x7f) << 14) | ((buf[pos + 6] & 0x7f) << 7) | (buf[pos + 7] & 0x7f)
          : buf.readUInt32BE(pos + 4);
        pos += 10;
        if (fSize <= 0 || pos + fSize > end) break;
        if (['TPE1', 'TPE2', 'TALB', 'TIT2'].includes(frameId)) {
          const val = decodeId3Text(buf.subarray(pos, pos + fSize));
          if (frameId === 'TPE1' && !tags.artist) tags.artist = val;
          else if (frameId === 'TPE2' && !tags.albumArtist) tags.albumArtist = val;
          else if (frameId === 'TALB' && !tags.album) tags.album = val;
          else if (frameId === 'TIT2' && !tags.title) tags.title = val;
        }
        pos += fSize;
      }
    }

    // ID3v1 fallback if artist/album still empty
    if (!tags.artist || !tags.album) {
      const tail = Buffer.alloc(128);
      fs.readSync(fd, tail, 0, 128, stat.size - 128);
      if (tail.subarray(0, 3).toString('ascii') === 'TAG') {
        if (!tags.title) tags.title = tail.subarray(3, 33).toString('latin1').replace(/\u0000/g, '').trim();
        if (!tags.artist) tags.artist = tail.subarray(33, 63).toString('latin1').replace(/\u0000/g, '').trim();
        if (!tags.album) tags.album = tail.subarray(63, 93).toString('latin1').replace(/\u0000/g, '').trim();
      }
    }
  } catch {
    // ignore tag parse failures
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
  return tags;
}

// --- Optional Per-User Soulseek Allowlist, SSD Free Space Meter & Recent Downloads ---
function isSlskdAllowedForReq(req, urlObj) {
  if (!SLSKD_ALLOWED_USERS.length) return true;
  const u = String(getReqUser(req, urlObj) || '').trim().toLowerCase();
  return Boolean(u && SLSKD_ALLOWED_USERS.includes(u));
}

function getMusicStorageStats() {
  if (!MUSIC_DIR || !fs.existsSync(MUSIC_DIR)) return null;
  try {
    const st = fs.statfsSync(MUSIC_DIR);
    const bsize = Number(st.bsize || 4096);
    const totalBytes = Number(st.blocks || 0) * bsize;
    const freeBytes = Number(st.bavail || st.bfree || 0) * bsize;
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const usedPct = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;
    return { totalBytes, freeBytes, usedBytes, usedPct };
  } catch {
    return null;
  }
}

let recentDownloadsCache = { ts: 0, items: [] };

function getRecentMusicDownloads(limit = 10) {
  if (Date.now() - recentDownloadsCache.ts < 30000 && recentDownloadsCache.items.length) {
    return recentDownloadsCache.items.slice(0, limit);
  }
  if (!MUSIC_DIR || !fs.existsSync(MUSIC_DIR)) return [];
  const AUDIO_RE = /\.(flac|mp3|m4a|aac|ogg|opus|wav)$/i;
  const found = [];
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && AUDIO_RE.test(ent.name)) {
        try {
          const st = fs.statSync(full);
          found.push({ full, mtimeMs: st.mtimeMs, size: st.size });
        } catch {}
      }
    }
  };
  walk(MUSIC_DIR);
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const items = found.slice(0, 15).map((f) => {
    const tags = readAudioTags(f.full);
    const ext = path.extname(f.full).slice(1).toUpperCase();
    const stem = path.basename(f.full, path.extname(f.full)).replace(/^\d+[\s._-]+/, '');
    const parent = path.basename(path.dirname(f.full));
    const grandParent = path.basename(path.dirname(path.dirname(f.full)));
    return {
      title: tags.title || stem,
      artist: tags.artist || tags.albumArtist || (grandParent !== path.basename(MUSIC_DIR) ? grandParent : parent),
      album: tags.album || (parent !== path.basename(MUSIC_DIR) ? parent : ''),
      ext,
      size: f.size,
      mtimeMs: Math.round(f.mtimeMs)
    };
  });
  recentDownloadsCache = { ts: Date.now(), items };
  return items.slice(0, limit);
}

// --- Library Duplicate Index & Prevention ---
let musicIndexCache = { ts: 0, byArtistTitle: new Map() };

function normDedupKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\([^)]*(remaster|radio edit|deluxe|bonus|version|mix|mono|stereo)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function invalidateMusicIndex() {
  musicIndexCache.ts = 0;
  recentDownloadsCache.ts = 0;
}

function getMusicLibraryIndex() {
  if (Date.now() - musicIndexCache.ts < 60000 && musicIndexCache.byArtistTitle.size > 0) {
    return musicIndexCache.byArtistTitle;
  }
  const map = new Map();
  if (!MUSIC_DIR || !fs.existsSync(MUSIC_DIR)) return map;
  const AUDIO_RE = /\.(flac|mp3|m4a|aac|ogg|opus|wav)$/i;
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && AUDIO_RE.test(ent.name)) {
        const tags = readAudioTags(full);
        const baseNoExt = path.basename(full, path.extname(full)).replace(/^\d+[\s._-]+/, '').replace(/_\d{14,}$/, '');
        const artist = normDedupKey(tags.artist || tags.albumArtist || path.basename(path.dirname(path.dirname(full))));
        const title = normDedupKey(tags.title || baseNoExt);
        if (!title) continue;
        const key = `${artist}||${title}`;
        const ext = path.extname(full).slice(1).toUpperCase();
        const size = (() => { try { return fs.statSync(full).size; } catch { return 0; } })();
        if (!map.has(key)) {
          map.set(key, { path: full, rel: path.relative(MUSIC_DIR, full), ext, size });
        }
      }
    }
  };
  walk(MUSIC_DIR);
  musicIndexCache = { ts: Date.now(), byArtistTitle: map };
  return map;
}

function findExistingLibraryTrack(artist, title) {
  const tKey = normDedupKey(title);
  if (!tKey) return null;
  const aKey = normDedupKey(artist);
  const idx = getMusicLibraryIndex();
  if (aKey && idx.has(`${aKey}||${tKey}`)) {
    return idx.get(`${aKey}||${tKey}`);
  }
  // Partial artist match (e.g. "Steely Dan" vs "Steely Dan feat...")
  if (aKey) {
    for (const [k, val] of idx.entries()) {
      const [ka, kt] = k.split('||');
      if (kt === tKey && ka && (ka.includes(aKey) || aKey.includes(ka))) {
        return val;
      }
    }
  }
  return null;
}

function locateSlskdMusicFile(slskdFilename) {
  if (!MUSIC_DIR || !fs.existsSync(MUSIC_DIR)) return null;
  const parts = String(slskdFilename || '').split(/[\\/]/).filter(Boolean);
  if (!parts.length) return null;
  const base = parts[parts.length - 1];
  const parent = parts.length >= 2 ? parts[parts.length - 2] : '';

  const candidates = [];
  if (parent) candidates.push(path.join(MUSIC_DIR, parent, base));
  candidates.push(path.join(MUSIC_DIR, base));
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function organizeSlskdMusicFile(slskdFilename, hint = {}) {
  const key = String(slskdFilename || '');
  if (!key || organizedSlskdPaths.has(key)) return null;
  if (!/\.(flac|mp3|m4a|aac|ogg|opus|wav)$/i.test(key)) return null;

  const srcPath = locateSlskdMusicFile(key);
  if (!srcPath) return null;

  const savedHint = slskdDownloadHints.get(key) || {};
  const tags = readAudioTags(srcPath);
  const artist = sanitizeFsSegment(tags.albumArtist || tags.artist || hint.artist || savedHint.artist, 'Unknown Artist');
  const album = sanitizeFsSegment(tags.album, 'Singles');
  const rawBase = path.basename(srcPath);
  const ext = path.extname(rawBase);
  const cleanStem = path.basename(rawBase, ext).replace(/_\d{14,}$/, '');
  const baseName = cleanStem + ext;
  const targetDir = path.join(MUSIC_DIR, artist, album);
  const destPath = path.join(targetDir, baseName);

  organizedSlskdPaths.add(key);

  if (path.resolve(srcPath) === path.resolve(destPath)) {
    return destPath;
  }

  try {
    fs.mkdirSync(targetDir, { recursive: true });
    if (fs.existsSync(destPath)) {
      // Keep higher-quality copy (FLAC > MP3 or larger file), remove redundant duplicate
      const srcStat = fs.statSync(srcPath);
      const dstStat = fs.statSync(destPath);
      const srcIsFlac = ext.toLowerCase() === '.flac';
      const dstIsFlac = path.extname(destPath).toLowerCase() === '.flac';
      if ((srcIsFlac && !dstIsFlac) || (srcIsFlac === dstIsFlac && srcStat.size > dstStat.size)) {
        fs.unlinkSync(destPath);
        fs.renameSync(srcPath, destPath);
      } else {
        fs.unlinkSync(srcPath);
      }
      invalidateMusicIndex();
      return destPath;
    }
    fs.renameSync(srcPath, destPath);
    invalidateMusicIndex();
    const oldDir = path.dirname(srcPath);
    if (path.resolve(oldDir) !== path.resolve(MUSIC_DIR)) {
      try {
        if (fs.readdirSync(oldDir).length === 0) {
          fs.rmdirSync(oldDir);
        }
      } catch {
        // ignore non-empty or permission error
      }
    }
    console.log(`[Naviffy] Organized Soulseek track -> ${artist}/${album}/${baseName}`);
    return destPath;
  } catch (err) {
    console.warn('[Naviffy] Failed to organize Soulseek track:', err.message);
    return null;
  }
}

function loadStationsStore(username) {
  const userFile = userDataPath(username, 'stations.json');
  try {
    if (fs.existsSync(userFile)) {
      const parsed = JSON.parse(fs.readFileSync(userFile, 'utf8'));
      return {
        initialized: true,
        stations: Array.isArray(parsed.stations) ? parsed.stations : []
      };
    }
  } catch {
    // ignore corrupt file
  }
  return { initialized: false, stations: [] };
}

function saveStationsStore(username, stations) {
  const userFile = userDataPath(username, 'stations.json');
  const tmp = `${userFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ stations }, null, 2), 'utf8');
  fs.renameSync(tmp, userFile);
}

function fetchText(targetUrl, redirectsLeft = 8, timeoutMs = 10000, maxItems = 80) {
  return new Promise((resolve, reject) => {
    const check = validateExternalUrl(targetUrl);
    if (!check.ok) {
      return reject(new Error(check.error));
    }
    const parsed = check.parsed;
    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    const done = (val, isErr = false) => {
      if (settled) return;
      settled = true;
      if (isErr) reject(val);
      else resolve(val);
    };

    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'Naviffy/1.0 (+https://github.com/brknolan4/naviffy)',
          Accept: 'application/rss+xml, application/xml, text/xml, */*'
        }
      },
      (res) => {
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          const next = new URL(res.headers.location, parsed).toString();
          res.resume();
          return resolve(fetchText(next, redirectsLeft - 1, timeoutMs, maxItems));
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return done(new Error(`HTTP ${res.statusCode}`), true);
        }
        const chunks = [];
        let size = 0;
        let itemCount = 0;
        res.on('data', (c) => {
          chunks.push(c);
          size += c.length;
          const str = c.toString('utf8');
          const matches = str.match(/<\/item>/gi);
          if (matches) itemCount += matches.length;
          // Stop early once we have the newest episodes (fast on massive daily feeds like The Daily!)
          if ((maxItems > 0 && itemCount >= maxItems) || size > 4 * 1024 * 1024) {
            req.destroy();
            done(Buffer.concat(chunks, size).toString('utf8'));
          }
        });
        res.on('end', () => done(Buffer.concat(chunks, size).toString('utf8')));
        res.on('error', (err) => {
          if (size > 0 && itemCount > 0) done(Buffer.concat(chunks, size).toString('utf8'));
          else done(err, true);
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      done(new Error('Feed request timed out'), true);
    });
    req.on('error', (err) => done(err, true));
    req.end();
  });
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .trim();
}

function stripHtmlTags(str) {
  return decodeXmlEntities(str)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractXmlTag(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function parseDurationToSec(raw) {
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s);
  const parts = s.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

function parsePodcastRss(xml, feedUrl) {
  const channelMatch = xml.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
  const channel = channelMatch ? channelMatch[1] : xml;
  const firstItemIdx = channel.search(/<item\b/i);
  const header = firstItemIdx >= 0 ? channel.slice(0, firstItemIdx) : channel;

  const title = extractXmlTag(header, 'title') || 'Untitled Podcast';
  const author = extractXmlTag(header, 'itunes:author') || extractXmlTag(header, 'author') || '';
  const description = stripHtmlTags(extractXmlTag(header, 'description') || extractXmlTag(header, 'itunes:summary'));
  const imgHref =
    header.match(/<itunes:image[^>]+href=["']([^"']+)["']/i)?.[1] ||
    extractXmlTag(header.match(/<image\b[^>]*>[\s\S]*?<\/image>/i)?.[0] || '', 'url') ||
    '';

  const episodes = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRe.exec(channel)) !== null && episodes.length < 100) {
    const item = m[1];
    const encMatch = item.match(/<enclosure\b[^>]*>/i);
    if (!encMatch) continue;
    const encTag = encMatch[0];
    const audioUrl = encTag.match(/url=["']([^"']+)["']/i)?.[1];
    if (!audioUrl) continue;

    const epTitle = extractXmlTag(item, 'title') || 'Untitled Episode';
    const guid = extractXmlTag(item, 'guid') || audioUrl;
    const pubDate = extractXmlTag(item, 'pubDate') || '';
    const duration = parseDurationToSec(extractXmlTag(item, 'itunes:duration'));
    const epDesc = stripHtmlTags(
      extractXmlTag(item, 'itunes:summary') || extractXmlTag(item, 'description') || extractXmlTag(item, 'content:encoded')
    ).slice(0, 3000);
    const epArt = item.match(/<itunes:image[^>]+href=["']([^"']+)["']/i)?.[1] || imgHref;

    episodes.push({
      guid,
      title: epTitle,
      audioUrl: decodeXmlEntities(audioUrl),
      pubDate,
      duration,
      description: epDesc,
      artworkUrl: decodeXmlEntities(epArt)
    });
  }

  return {
    title,
    author,
    description: description.slice(0, 1200),
    artworkUrl: decodeXmlEntities(imgHref),
    feedUrl,
    episodes
  };
}

async function searchPodcasts(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const params = new URLSearchParams({
    term: q,
    media: 'podcast',
    entity: 'podcast',
    limit: '20'
  });
  const data = await fetchJson(`https://itunes.apple.com/search?${params.toString()}`, 6000);
  const results = Array.isArray(data?.results) ? data.results : [];
  return results
    .filter((p) => p && p.feedUrl)
    .map((p) => ({
      id: String(p.collectionId || crypto.createHash('md5').update(p.feedUrl).digest('hex').slice(0, 12)),
      title: p.collectionName || p.trackName || 'Untitled Podcast',
      author: p.artistName || '',
      feedUrl: p.feedUrl,
      artworkUrl: (p.artworkUrl600 || p.artworkUrl100 || '').replace(/100x100bb/i, '600x600bb'),
      genre: p.primaryGenreName || ''
    }));
}

async function getPodcastFeed(feedUrl, forceRefresh = false) {
  const key = String(feedUrl || '').trim();
  const cached = podcastFeedCache.get(key);
  if (!forceRefresh && cached && Date.now() - cached.ts < 10 * 60 * 1000) {
    return cached.data;
  }
  const xml = await fetchText(key);
  const data = parsePodcastRss(xml, key);
  if (podcastFeedCache.size >= 40) {
    podcastFeedCache.delete(podcastFeedCache.keys().next().value);
  }
  podcastFeedCache.set(key, { ts: Date.now(), data });
  return data;
}

async function getLatestPodcastEpisodes(username = 'default', isAdmin = false, limit = 50, forceRefresh = false) {
  const store = loadPodcastStore(username, isAdmin);
  const subs = store.subscriptions || [];
  if (!subs.length) return { episodes: [], refreshedAt: Date.now(), failedFeeds: 0 };

  const all = [];
  let failedFeeds = 0;
  const concurrency = 5;
  let idx = 0;

  async function worker() {
    while (idx < subs.length) {
      const show = subs[idx++];
      try {
        if (!validateExternalUrl(show.feedUrl).ok) {
          failedFeeds += 1;
          continue;
        }
        const feed = await getPodcastFeed(show.feedUrl, forceRefresh);
        const art = feed.artworkUrl || show.artworkUrl || '';
        const eps = (feed.episodes || []).slice(0, 12);
        for (const ep of eps) {
          const ts = ep.pubDate ? Date.parse(ep.pubDate) : 0;
          all.push({
            ...ep,
            pubTs: Number.isFinite(ts) ? ts : 0,
            showId: show.id,
            showTitle: show.title || feed.title || 'Podcast',
            feedUrl: show.feedUrl,
            artworkUrl: ep.artworkUrl || art
          });
        }
      } catch {
        failedFeeds += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, subs.length) }, () => worker()));
  all.sort((a, b) => (b.pubTs || 0) - (a.pubTs || 0));
  return {
    episodes: all.slice(0, Math.max(1, Math.min(120, Number(limit) || 50))),
    refreshedAt: Date.now(),
    failedFeeds
  };
}

// --- Audiobookshelf & LibriVox Helpers ---
function getAbsConfig(req, urlObj) {
  const rawUrl = (req.headers['x-abs-url'] || urlObj.searchParams.get('absUrl') || DEFAULT_ABS_URL || '')
    .toString()
    .trim()
    .replace(/\/+$/, '');
  const token = (req.headers['x-abs-token'] || urlObj.searchParams.get('absToken') || DEFAULT_ABS_TOKEN || '')
    .toString()
    .trim();
  return { absUrl: rawUrl, absToken: token };
}

function absRequestJson(method, fullUrl, token, payload = null, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(fullUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const body = payload ? JSON.stringify(payload) : null;
    const headers = {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`
    };
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = client.request(parsed, { method, headers }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c.toString('utf8')));
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`Audiobookshelf HTTP ${res.statusCode}`));
        }
        try {
          resolve(raw ? JSON.parse(raw) : {});
        } catch {
          resolve({});
        }
      });
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error('Audiobookshelf request timed out'));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function searchLibriVox(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const fetchLv = async (qs) => {
    const data = await fetchJson(`https://librivox.org/api/feed/audiobooks/?${qs}&format=json&limit=20`, 7000).catch(() => null);
    return Array.isArray(data?.books) ? data.books : [];
  };
  const calls = [fetchLv(`title=^${encodeURIComponent(q)}`)];
  if (!/^the\s+/i.test(q)) {
    calls.push(fetchLv(`title=^${encodeURIComponent(`The ${q}`)}`));
  }
  const lastWord = q.split(/\s+/).filter(Boolean).pop() || '';
  if (lastWord.length >= 3) {
    calls.push(fetchLv(`author=${encodeURIComponent(lastWord)}`));
  }
  const results = await Promise.all(calls);
  const seen = new Set();
  const books = [];
  for (const list of results) {
    for (const b of list) {
      if (b && b.url_rss && !seen.has(b.id)) {
        seen.add(b.id);
        books.push(b);
      }
    }
  }
  return books
    .slice(0, 20)
    .map((b) => ({
      id: `lv-${b.id}`,
      title: String(b.title || 'Untitled Audiobook').trim(),
      author: (b.authors || []).map((a) => `${a.first_name || ''} ${a.last_name || ''}`.trim()).filter(Boolean).join(', '),
      totalTime: b.totaltime || '',
      description: stripHtmlTags(b.description || '').slice(0, 600),
      feedUrl: b.url_rss,
      source: 'librivox'
    }));
}

// --- Curated Commercial-Free Radio (Radio Paradise & SomaFM) ---
const RADIO_PARADISE_CHANNELS = [
  {
    id: 'rp-main',
    network: 'radioparadise',
    name: 'Radio Paradise — Main Mix',
    description: 'Eclectic blend of modern & classic rock, world music, electronica & jazz. 100% listener-supported, commercial-free.',
    genre: 'Eclectic • Rock • Indie • World',
    streamUrl: 'https://stream.radioparadise.com/aac-320',
    flacUrl: 'https://stream.radioparadise.com/flac',
    homepageUrl: 'https://radioparadise.com',
    quality: '320k AAC / FLAC',
    gradient: 'linear-gradient(135deg, #0f766e, #1d4ed8)'
  },
  {
    id: 'rp-mellow',
    network: 'radioparadise',
    name: 'Radio Paradise — Mellow Mix',
    description: 'Laid-back, soulful acoustic, folk, ambient & chill tracks curated by Bill & Rebecca Goldsmith.',
    genre: 'Mellow • Acoustic • Chill',
    streamUrl: 'https://stream.radioparadise.com/mellow-320',
    flacUrl: 'https://stream.radioparadise.com/mellow-flac',
    homepageUrl: 'https://radioparadise.com',
    quality: '320k AAC / FLAC',
    gradient: 'linear-gradient(135deg, #312e81, #0d9488)'
  },
  {
    id: 'rp-rock',
    network: 'radioparadise',
    name: 'Radio Paradise — Rock Mix',
    description: 'Heavier, guitar-driven classic, indie, alt & progressive rock without a single commercial.',
    genre: 'Classic Rock • Alt • Indie',
    streamUrl: 'https://stream.radioparadise.com/rock-320',
    flacUrl: 'https://stream.radioparadise.com/rock-flac',
    homepageUrl: 'https://radioparadise.com',
    quality: '320k AAC / FLAC',
    gradient: 'linear-gradient(135deg, #991b1b, #ea580c)'
  },
  {
    id: 'rp-global',
    network: 'radioparadise',
    name: 'Radio Paradise — Global Mix',
    description: 'Music from around the planet—Afrobeat, Latin, reggae, European & global grooves.',
    genre: 'World • Global • Grooves',
    streamUrl: 'https://stream.radioparadise.com/global-320',
    flacUrl: 'https://stream.radioparadise.com/global-flac',
    homepageUrl: 'https://radioparadise.com',
    quality: '320k AAC / FLAC',
    gradient: 'linear-gradient(135deg, #7c2d12, #047857)'
  }
];

async function getCuratedRadioChannels() {
  if (curatedRadioCache.data && Date.now() - curatedRadioCache.ts < 20 * 60 * 1000) {
    return curatedRadioCache.data;
  }
  let somafm = [];
  try {
    const raw = await fetchJson('https://api.somafm.com/channels.json', 7000);
    const list = Array.isArray(raw?.channels) ? raw.channels : [];
    somafm = list
      .map((ch) => ({
        id: `soma-${ch.id}`,
        network: 'somafm',
        name: `SomaFM — ${ch.title || ch.id}`,
        shortName: ch.title || ch.id,
        description: String(ch.description || '').trim(),
        genre: String(ch.genre || '').replace(/\|/g, ' • ').trim(),
        listeners: Number(ch.listeners || 0),
        lastPlaying: String(ch.lastPlaying || '').trim(),
        artworkUrl: ch.xlimage || ch.largeimage || ch.image || '',
        streamUrl: `https://ice1.somafm.com/${encodeURIComponent(ch.id)}-128-mp3`,
        homepageUrl: `https://somafm.com/${encodeURIComponent(ch.id)}/`,
        quality: '128k MP3'
      }))
      .sort((a, b) => b.listeners - a.listeners);
  } catch {
    somafm = [];
  }

  const data = {
    radioParadise: RADIO_PARADISE_CHANNELS,
    somafm
  };
  curatedRadioCache = { ts: Date.now(), data };
  return data;
}

// --- Internet Archive Live Music Archive (Concerts) ---
async function searchArchiveConcerts({ q = '', year = '', sort = 'downloads' } = {}) {
  const cleanQ = String(q || '').replace(/["\\]/g, ' ').trim();
  const cleanYear = String(year || '').replace(/[^0-9]/g, '').slice(0, 4);
  const terms = ['collection:(etree)', 'mediatype:(etree)'];
  if (cleanQ) {
    terms.push(`(creator:("${cleanQ}") OR title:("${cleanQ}") OR venue:("${cleanQ}") OR subject:("${cleanQ}"))`);
  }
  if (cleanYear.length === 4) {
    terms.push(`year:${cleanYear}`);
  }
  const sortField = sort === 'date' ? 'date desc' : 'downloads desc';
  const params = new URLSearchParams({
    q: terms.join(' AND '),
    output: 'json',
    rows: '30',
    page: '1'
  });
  ['identifier', 'title', 'creator', 'date', 'venue', 'coverage', 'downloads', 'avg_rating'].forEach((f) => {
    params.append('fl[]', f);
  });
  params.append('sort[]', sortField);

  const data = await fetchJson(`https://archive.org/advancedsearch.php?${params.toString()}`, 9000);
  const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
  return docs.map((d) => ({
    id: d.identifier,
    title: String(d.title || d.identifier).trim(),
    artist: Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || 'Live Recording').trim(),
    date: String(d.date || '').slice(0, 10),
    venue: String(d.venue || '').trim(),
    city: String(d.coverage || '').trim(),
    downloads: Number(d.downloads || 0),
    rating: d.avg_rating ? Number(d.avg_rating) : null,
    artworkUrl: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`
  }));
}

async function getArchiveConcertShow(showId) {
  const cached = concertShowCache.get(showId);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) {
    return cached.data;
  }
  const data = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(showId)}`, 9000);
  const meta = data?.metadata || {};
  const files = Array.isArray(data?.files) ? data.files : [];

  const pickByFormat = (formats) =>
    files.filter((f) => f && f.name && formats.includes(String(f.format || '').toLowerCase()));

  let audioFiles = pickByFormat(['vbr mp3', 'mp3', '128kbps mp3', '64kbps mp3']);
  let formatLabel = 'MP3';
  if (!audioFiles.length) {
    audioFiles = pickByFormat(['ogg vorbis']);
    formatLabel = 'OGG';
  }
  if (!audioFiles.length) {
    audioFiles = pickByFormat(['flac', '24bit flac']);
    formatLabel = 'FLAC';
  }
  if (!audioFiles.length) {
    audioFiles = files.filter((f) => f && /\.(mp3|m4a|ogg|flac)$/i.test(String(f.name || '')));
  }

  const hasFlac = files.some((f) => /flac/i.test(String(f?.format || '')));
  audioFiles.sort((a, b) => {
    const ta = parseInt(a.track, 10);
    const tb = parseInt(b.track, 10);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  const artist = Array.isArray(meta.creator) ? meta.creator.join(', ') : String(meta.creator || 'Live Recording').trim();
  const dateStr = String(meta.date || '').slice(0, 10);
  const albumTitle = [meta.venue || meta.title || showId, dateStr].filter(Boolean).join(' • ');
  const artworkUrl = `https://archive.org/services/img/${encodeURIComponent(showId)}`;

  const tracks = audioFiles.map((f, idx) => {
    const rawName = String(f.name || '');
    const cleanTitle = String(f.title || rawName.replace(/\.[^.]+$/, '').replace(/^.*?[-_]\s*/, '')).trim();
    const dur = parseDurationToSec(f.length);
    const encodedPath = rawName
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return {
      id: `ia-${showId}-${idx}`,
      track: parseInt(f.track, 10) || idx + 1,
      title: cleanTitle || `Track ${idx + 1}`,
      artist,
      album: albumTitle,
      duration: dur,
      artworkUrl,
      directUrl: `https://archive.org/download/${encodeURIComponent(showId)}/${encodedPath}`
    };
  });

  const result = {
    id: showId,
    title: String(meta.title || showId).trim(),
    artist,
    date: dateStr,
    venue: String(meta.venue || '').trim(),
    city: String(meta.coverage || '').trim(),
    source: stripHtmlTags(meta.source || meta.lineage || '').slice(0, 400),
    taper: String(meta.taper || '').trim(),
    description: stripHtmlTags(meta.description || '').slice(0, 800),
    artworkUrl,
    formatLabel,
    hasFlac,
    tracks
  };

  if (concertShowCache.size >= 40) {
    concertShowCache.delete(concertShowCache.keys().next().value);
  }
  concertShowCache.set(showId, { ts: Date.now(), data: result });
  return result;
}

function serveStatic(reqPath, res) {
  const safePath = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const isAppShell = ['.html', '.js', '.css', '.json'].includes(ext);
  const headers = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
  if (isAppShell) {
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
    headers['Pragma'] = 'no-cache';
    headers['Expires'] = '0';
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  // Server config endpoint
  if (pathname === '/api/config' && req.method === 'GET') {
    return sendJson(res, 200, {
      hasDefaultServer: Boolean(DEFAULT_NAVIDROME_URL),
      defaultServerLabel: DEFAULT_NAVIDROME_URL ? 'Server Configured' : '',
      defaultSlskdUrl: DEFAULT_SLSKD_URL || '',
      defaultAbsUrl: DEFAULT_ABS_URL || '',
      hasDefaultAbsToken: Boolean(DEFAULT_ABS_TOKEN),
      hasDefaultAuddToken: Boolean(DEFAULT_AUDD_TOKEN),
        hasGemini: Boolean(GEMINI_API_KEY)
    });
  }

  // Subsonic salted MD5 auth token helper
  if (pathname === '/api/auth-token' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const password = typeof body.password === 'string' ? body.password : '';
      if (!password) return sendJson(res, 400, { error: 'Password is required' });
      const salt = crypto.randomBytes(8).toString('hex');
      const token = crypto.createHash('md5').update(password + salt).digest('hex');
      return sendJson(res, 200, { salt, token });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Proxy Subsonic API requests to Navidrome
  if (pathname.startsWith('/api/subsonic/')) {
    const endpoint = pathname.slice('/api/subsonic/'.length);
    const rawServer = (
      req.headers['x-navidrome-url'] ||
      urlObj.searchParams.get('_server') ||
      DEFAULT_NAVIDROME_URL ||
      ''
    )
      .toString()
      .replace(/\/+$/, '');

    if (!rawServer) {
      return sendJson(res, 400, { error: 'No Navidrome server URL configured' });
    }

    const params = new URLSearchParams(urlObj.searchParams);
    params.delete('_server');
    const targetUrl = `${rawServer}/rest/${encodeURIComponent(endpoint)}?${params.toString()}`;
    return proxyRequest(targetUrl, req, res);
  }

  // Proxy external radio streams to avoid CORS / mixed-content blocks
  if (pathname === '/api/radio-proxy' && req.method === 'GET') {
    const streamUrl = urlObj.searchParams.get('url');
    if (!streamUrl) return sendJson(res, 400, { error: 'Missing url parameter' });
    const check = validateExternalUrl(streamUrl);
    if (!check.ok) return sendJson(res, 403, { error: check.error });
    return proxyRequest(streamUrl, req, res, 10, true);
  }

  // Fetch live ICY/HLS now-playing metadata for a radio stream
  if (pathname === '/api/radio-metadata' && req.method === 'GET') {
    const streamUrl = urlObj.searchParams.get('url');
    if (!streamUrl) return sendJson(res, 400, { error: 'Missing url parameter' });
    const check = validateExternalUrl(streamUrl);
    if (!check.ok) return sendJson(res, 403, { error: check.error });
    const meta = await fetchRadioMetadata(streamUrl);
    return sendJson(res, 200, meta);
  }

  // Search Radio Browser directory (supports q/call sign/city, tag/genre, state, countrycode)
  if (pathname === '/api/radio-search' && req.method === 'GET') {
    const q = urlObj.searchParams.get('q') || '';
    const tag = urlObj.searchParams.get('tag') || '';
    const state = urlObj.searchParams.get('state') || '';
    const countrycode = urlObj.searchParams.get('countrycode') || '';
    try {
      const stations = await searchRadioBrowser({ q, tag, state, countrycode });
      return sendJson(res, 200, { stations });
    } catch (err) {
      return sendJson(res, 502, { error: 'Could not reach Radio Browser directory', detail: err.message });
    }
  }

  // Curated commercial-free radio (Radio Paradise + SomaFM)
  if (pathname === '/api/radio-curated' && req.method === 'GET') {
    try {
      const data = await getCuratedRadioChannels();
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { error: 'Could not load curated radio', detail: err.message });
    }
  }

  // Internet Archive Live Music Archive (Concerts) search & show detail
  if (pathname === '/api/concerts/search' && req.method === 'GET') {
    const q = urlObj.searchParams.get('q') || '';
    const year = urlObj.searchParams.get('year') || '';
    const sort = urlObj.searchParams.get('sort') || 'downloads';
    try {
      const shows = await searchArchiveConcerts({ q, year, sort });
      return sendJson(res, 200, { shows });
    } catch (err) {
      return sendJson(res, 502, { error: 'Could not search Internet Archive concerts', detail: err.message });
    }
  }

  if (pathname.startsWith('/api/concerts/show/') && req.method === 'GET') {
    const showId = decodeURIComponent(pathname.slice('/api/concerts/show/'.length));
    if (!showId || /[^a-zA-Z0-9._-]/.test(showId)) {
      return sendJson(res, 400, { error: 'Invalid concert identifier' });
    }
    try {
      const show = await getArchiveConcertShow(showId);
      return sendJson(res, 200, show);
    } catch (err) {
      return sendJson(res, 502, { error: 'Could not load concert tracks', detail: err.message });
    }
  }

  // Probe a radio stream for playability, codec, HLS, bitrate, and ICY metadata
  if (pathname === '/api/radio-probe' && req.method === 'GET') {
    const streamUrl = urlObj.searchParams.get('url');
    if (!streamUrl) return sendJson(res, 400, { error: 'Missing url parameter' });
    const check = validateExternalUrl(streamUrl);
    if (!check.ok) return sendJson(res, 403, { error: check.error });
    const info = await probeRadioStream(streamUrl);
    return sendJson(res, 200, info);
  }

  // Identify currently playing song on a live radio stream via AudD audio fingerprinting
  if (pathname === '/api/radio-identify' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const streamUrl = String(body.streamUrl || '').trim();
      const apiToken = String(body.apiToken || DEFAULT_AUDD_TOKEN || 'test').trim();
      if (!streamUrl) return sendJson(res, 400, { error: 'Missing streamUrl' });
      const check = validateExternalUrl(streamUrl);
      if (!check.ok) return sendJson(res, 403, { error: check.error });
      const result = await identifyRadioTrack(streamUrl, apiToken);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { matched: false, error: err.message });
    }
  }

  // Lookup album artwork for live radio tracks (via iTunes Search API)
  if (pathname === '/api/track-artwork' && req.method === 'GET') {
    const artist = urlObj.searchParams.get('artist') || '';
    const title = urlObj.searchParams.get('title') || '';
    const art = await fetchTrackArtwork(artist, title);
    return sendJson(res, 200, art);
  }

  // Trigger a live search directly in slskd
  if (pathname === '/api/slskd-search' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const query = String(body.query || '').trim();
      const slskdUrl = String(body.slskdUrl || '').trim();
      if (!query) return sendJson(res, 400, { error: 'Query is required' });
      const result = await triggerSlskdSearch(slskdUrl, query);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { started: false, error: err.message });
    }
  }

  // Fetch responses for an active slskd search
  if (pathname.startsWith('/api/slskd-search/') && pathname.endsWith('/responses') && req.method === 'GET') {
    const searchId = decodeURIComponent(pathname.slice('/api/slskd-search/'.length, -'/responses'.length));
    const slskdUrl = urlObj.searchParams.get('slskdUrl') || '';
    try {
      const data = await fetchSlskdSearchResponses(slskdUrl, searchId);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { results: [], error: err.message });
    }
  }

  // Enqueue a download directly in slskd
  if (pathname === '/api/slskd-download' && req.method === 'POST') {
    if (!isSlskdAllowedForReq(req, urlObj)) return sendJson(res, 403, { queued: false, ok: false, error: 'Soulseek downloads are restricted to allowed users on this server' });
    try {
      const body = await readJsonBody(req);
      const result = await enqueueSlskdDownload(body.slskdUrl, body.username, body.filename, body.size);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { queued: false, error: err.message });
    }
  }

  // Auto-search Soulseek, pick best match, and immediately enqueue download
  if (pathname === '/api/slskd-auto-download' && req.method === 'POST') {
    if (!isSlskdAllowedForReq(req, urlObj)) return sendJson(res, 403, { queued: false, ok: false, error: 'Soulseek downloads are restricted to allowed users on this server' });
    try {
      const body = await readJsonBody(req);
      const result = await autoDownloadSlskdTrack({
        baseUrl: String(body.slskdUrl || '').trim(),
        artist: String(body.artist || '').trim(),
        title: String(body.title || '').trim(),
        query: String(body.query || '').trim()
      });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { queued: false, error: err.message });
    }
  }

  // Check live slskd transfer status for a queued download
  if (pathname === '/api/slskd-download-status' && req.method === 'GET') {
    try {
      const slskdUrl = urlObj.searchParams.get('slskdUrl') || '';
      const username = urlObj.searchParams.get('username') || '';
      const filename = urlObj.searchParams.get('filename') || '';
      if (!filename) return sendJson(res, 400, { error: 'filename is required' });
      const data = await getSlskdDownloadStatus(slskdUrl, username, filename);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { found: false, error: err.message });
    }
  }

  // Cross-device per-user Recently Heard on Radio history
  if (pathname === '/api/radio-history' && req.method === 'GET') {
    const username = getReqUser(req, urlObj);
    return sendJson(res, 200, { history: loadRadioHistoryStore(username) });
  }
  if (pathname === '/api/radio-history' && req.method === 'POST') {
    try {
      const username = getReqUser(req, urlObj);
      const body = await readJsonBody(req);
      const existing = loadRadioHistoryStore(username);
      const incoming = Array.isArray(body.history) ? body.history : body.entry ? [body.entry] : [];
      const merged = mergeRadioHistoryEntries(existing, incoming);
      saveRadioHistoryStore(username, merged);
      return sendJson(res, 200, { history: merged });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }
  if (pathname === '/api/radio-history' && req.method === 'DELETE') {
    const username = getReqUser(req, urlObj);
    saveRadioHistoryStore(username, []);
    return sendJson(res, 200, { history: [] });
  }

  // Live Soulseek Downloads Drawer endpoints
  if (pathname === '/api/slskd-downloads' && req.method === 'GET') {
    try {
      const slskdUrl = urlObj.searchParams.get('slskdUrl') || '';
      const data = await listSlskdTransfers(slskdUrl);
      return sendJson(res, 200, {
        ...data,
        storage: getMusicStorageStats(),
        slskdAllowed: isSlskdAllowedForReq(req, urlObj)
      });
    } catch (err) {
      return sendJson(res, 502, {
        transfers: [],
        activeCount: 0,
        storage: getMusicStorageStats(),
        slskdAllowed: isSlskdAllowedForReq(req, urlObj),
        error: err.message
      });
    }
  }

  if (pathname === '/api/slskd-cancel' && req.method === 'POST') {
    if (!isSlskdAllowedForReq(req, urlObj)) return sendJson(res, 403, { queued: false, ok: false, error: 'Soulseek downloads are restricted to allowed users on this server' });
    try {
      const body = await readJsonBody(req);
      const resData = await cancelSlskdTransfer(body.slskdUrl, body.username, body.id);
      return sendJson(res, 200, resData);
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: err.message });
    }
  }

  if (pathname === '/api/slskd-retry' && req.method === 'POST') {
    if (!isSlskdAllowedForReq(req, urlObj)) return sendJson(res, 403, { queued: false, ok: false, error: 'Soulseek downloads are restricted to allowed users on this server' });
    try {
      const body = await readJsonBody(req);
      if (body.username && body.id) {
        try {
          await cancelSlskdTransfer(body.slskdUrl, body.username, body.id);
        } catch {
          // ignore if already removed
        }
      }
      const rawName = String(body.shortName || body.filename || '').split(/[\\/]/).pop() || '';
      const stem = rawName.replace(/\.[^.]+$/, '').replace(/^\d+[\s._-]+/, '').trim();
      const result = await autoDownloadSlskdTrack({
        baseUrl: String(body.slskdUrl || '').trim(),
        artist: String(body.artist || '').trim(),
        title: String(body.title || stem).trim(),
        query: String(body.query || stem).trim(),
        excludeUsernames: body.username ? [body.username] : []
      });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { queued: false, error: err.message });
    }
  }

  if (pathname === '/api/slskd-clear-completed' && req.method === 'POST') {
    if (!isSlskdAllowedForReq(req, urlObj)) return sendJson(res, 403, { queued: false, ok: false, error: 'Soulseek downloads are restricted to allowed users on this server' });
    try {
      const body = await readJsonBody(req);
      const resData = await clearCompletedSlskdTransfers(body.slskdUrl);
      return sendJson(res, 200, resData);
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: err.message });
    }
  }

  // 1-Click Full Album auto-search & batch download via Soulseek
  if (pathname === '/api/slskd-auto-album' && req.method === 'POST') {
    if (!isSlskdAllowedForReq(req, urlObj)) return sendJson(res, 403, { queued: false, ok: false, error: 'Soulseek downloads are restricted to allowed users on this server' });
    try {
      const body = await readJsonBody(req);
      const result = await autoDownloadSlskdAlbum({
        baseUrl: String(body.slskdUrl || '').trim(),
        artist: String(body.artist || '').trim(),
        title: String(body.title || '').trim(),
        album: String(body.album || '').trim(),
        dryRun: Boolean(body.dryRun)
      });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { queued: false, error: err.message });
    }
  }

  // Recently downloaded audio files on the mounted music SSD (for Home "Just Downloaded" strip)
  if (pathname === '/api/recent-downloads' && req.method === 'GET') {
    try {
      const limit = Math.max(1, Math.min(15, Number(urlObj.searchParams.get('limit') || 10)));
      return sendJson(res, 200, { items: getRecentMusicDownloads(limit), storage: getMusicStorageStats() });
    } catch (err) {
      return sendJson(res, 500, { items: [], error: err.message });
    }
  }

  // Band Bio (Wikipedia) + Top Songs Ranking (iTunes)
  if (pathname === '/api/artist-info' && req.method === 'GET') {
    try {
      const artist = urlObj.searchParams.get('artist') || '';
      const title = urlObj.searchParams.get('title') || '';
      const data = await fetchArtistInfoAndRanking(artist, title);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { topSongs: [], error: err.message });
    }
  }

  // Instant 30-second audio preview lookup for "Check Out This Band"
  if (pathname === '/api/artist-preview' && req.method === 'GET') {
    try {
      const artist = urlObj.searchParams.get('artist') || '';
      const data = await fetchArtistPreviewTracks(artist);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { artist: '', tracks: [], error: err.message });
    }
  }

  // Multi-city local & touring live shows
  if (pathname === '/api/local-shows' && req.method === 'GET') {
    try {
      const city = urlObj.searchParams.get('city') || 'Boston, MA';
      const force = urlObj.searchParams.get('refresh') === '1';
      const data = await getLocalShowsForCity(city, force);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { events: [], error: err.message });
    }
  }

  // Greater Boston local & touring live shows (BostonShows.org + SeatGeek)
  if (pathname === '/api/boston-shows' && req.method === 'GET') {
    try {
      const force = urlObj.searchParams.get('refresh') === '1';
      const data = await getBostonAreaShows(force);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { events: [], error: err.message });
    }
  }

  // Tour Radar: scan user's Navidrome artists for upcoming shows near selected city
  if (pathname === '/api/tour-radar' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const data = await scanTourRadarForArtists({
        artists: body.artists,
        city: body.city || 'Boston, MA',
        rangeMi: body.rangeMi || 100
      });
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { configured: Boolean(SEATGEEK_CLIENT_ID), nearby: [], anywhere: [], error: err.message });
    }
  }

  // Live artist tour dates & cities via SeatGeek
  if (pathname === '/api/tour-dates' && req.method === 'GET') {
    try {
      const artist = urlObj.searchParams.get('artist') || '';
      const data = await fetchArtistTourDates(artist);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { configured: Boolean(SEATGEEK_CLIENT_ID), events: [], error: err.message });
    }
  }

  // AI Mood / Vibe Playlist Generator (Gemini)
  if (pathname === '/api/ai-playlist' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const data = await generateAiPlaylist({
        prompt: body.prompt,
        count: body.count,
        libraryArtists: body.libraryArtists
      });
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }

  // Fetch synced/plain lyrics via lrclib.net
  if (pathname === '/api/lyrics' && req.method === 'GET') {
    const artist = urlObj.searchParams.get('artist') || '';
    const title = urlObj.searchParams.get('title') || '';
    const album = urlObj.searchParams.get('album') || '';
    const duration = Number(urlObj.searchParams.get('duration') || 0);
    const data = await fetchLyrics(artist, title, album, duration);
    return sendJson(res, 200, data);
  }

  // --- Podcasts API ---
  if (pathname === '/api/podcasts/search' && req.method === 'GET') {
    const q = urlObj.searchParams.get('q') || '';
    try {
      const podcasts = await searchPodcasts(q);
      return sendJson(res, 200, { podcasts });
    } catch (err) {
      return sendJson(res, 502, { error: 'Podcast search failed', detail: err.message });
    }
  }

  if (pathname === '/api/podcasts/feed' && req.method === 'GET') {
    const feedUrl = urlObj.searchParams.get('url') || '';
    const force = urlObj.searchParams.get('force') === '1';
    if (!feedUrl) return sendJson(res, 400, { error: 'Missing url parameter' });
    const check = validateExternalUrl(feedUrl);
    if (!check.ok) return sendJson(res, 403, { error: check.error });
    try {
      const feed = await getPodcastFeed(feedUrl, force);
      return sendJson(res, 200, feed);
    } catch (err) {
      return sendJson(res, 502, { error: 'Could not load podcast feed', detail: err.message });
    }
  }

  if (pathname === '/api/podcasts/latest' && req.method === 'GET') {
    const u = getReqUser(req, urlObj);
    const isAdmin = req.headers['x-naviffy-admin'] === 'true';
    const limit = Number(urlObj.searchParams.get('limit') || 50);
    const force = urlObj.searchParams.get('force') === '1';
    try {
      const data = await getLatestPodcastEpisodes(u, isAdmin, limit, force);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { episodes: [], error: err.message });
    }
  }

  // --- Per-User Radio Stations API ---
  if (pathname === '/api/stations' && req.method === 'GET') {
    const u = getReqUser(req, urlObj);
    return sendJson(res, 200, loadStationsStore(u));
  }

  if (pathname === '/api/stations/seed' && req.method === 'POST') {
    try {
      const u = getReqUser(req, urlObj);
      const cur = loadStationsStore(u);
      if (cur.initialized) {
        return sendJson(res, 200, cur);
      }
      const body = await readJsonBody(req);
      const incoming = Array.isArray(body.stations) ? body.stations : [];
      const cleaned = incoming
        .filter((s) => s && s.streamUrl)
        .map((s) => ({
          id: String(s.id || crypto.randomUUID()),
          name: String(s.name || 'Untitled Station').trim(),
          streamUrl: String(s.streamUrl || '').trim(),
          homePageUrl: String(s.homePageUrl || s.homepageUrl || '').trim()
        }));
      saveStationsStore(u, cleaned);
      return sendJson(res, 200, { initialized: true, stations: cleaned });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/stations' && req.method === 'POST') {
    try {
      const u = getReqUser(req, urlObj);
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const streamUrl = String(body.streamUrl || '').trim();
      const homePageUrl = String(body.homePageUrl || body.homepageUrl || '').trim();
      if (!name || !streamUrl) return sendJson(res, 400, { error: 'name and streamUrl are required' });
      const cur = loadStationsStore(u);
      const station = { id: crypto.randomUUID(), name, streamUrl, homePageUrl };
      cur.stations.push(station);
      saveStationsStore(u, cur.stations);
      return sendJson(res, 200, { station, stations: cur.stations });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/stations/update' && req.method === 'POST') {
    try {
      const u = getReqUser(req, urlObj);
      const body = await readJsonBody(req);
      const id = String(body.id || '').trim();
      const name = String(body.name || '').trim();
      const streamUrl = String(body.streamUrl || '').trim();
      const homePageUrl = String(body.homePageUrl || body.homepageUrl || '').trim();
      if (!id || !name || !streamUrl) return sendJson(res, 400, { error: 'id, name, and streamUrl are required' });
      const cur = loadStationsStore(u);
      const idx = cur.stations.findIndex((s) => String(s.id) === id);
      if (idx === -1) return sendJson(res, 404, { error: 'Station not found' });
      cur.stations[idx] = { id, name, streamUrl, homePageUrl };
      saveStationsStore(u, cur.stations);
      return sendJson(res, 200, { station: cur.stations[idx], stations: cur.stations });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/stations' && req.method === 'DELETE') {
    const u = getReqUser(req, urlObj);
    const id = urlObj.searchParams.get('id') || '';
    const cur = loadStationsStore(u);
    cur.stations = cur.stations.filter((s) => String(s.id) !== String(id));
    saveStationsStore(u, cur.stations);
    return sendJson(res, 200, { stations: cur.stations });
  }

  if (pathname === '/api/podcasts/state' && req.method === 'GET') {
    const u = getReqUser(req, urlObj);
    const isAdmin = req.headers['x-naviffy-admin'] === 'true';
    return sendJson(res, 200, loadPodcastStore(u, isAdmin));
  }

  if (pathname === '/api/podcasts/subscriptions' && req.method === 'POST') {
    try {
      const u = getReqUser(req, urlObj);
      const isAdmin = req.headers['x-naviffy-admin'] === 'true';
      const body = await readJsonBody(req);
      const items = Array.isArray(body.items) ? body.items : [body];
      const store = loadPodcastStore(u, isAdmin);
      let added = 0;
      for (const item of items) {
        const feedUrl = String(item?.feedUrl || '').trim();
        if (!feedUrl) continue;
        if (store.subscriptions.some((s) => s.feedUrl === feedUrl)) continue;
        const id =
          String(item.id || '').trim() ||
          crypto.createHash('md5').update(feedUrl).digest('hex').slice(0, 12);
        store.subscriptions.push({
          id,
          title: String(item.title || 'Untitled Podcast').trim(),
          author: String(item.author || '').trim(),
          feedUrl,
          artworkUrl: String(item.artworkUrl || '').trim(),
          genre: String(item.genre || '').trim(),
          addedAt: Date.now()
        });
        added += 1;
      }
      savePodcastStore(u, store);
      return sendJson(res, 200, { added, subscriptions: store.subscriptions });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/podcasts/subscriptions' && req.method === 'DELETE') {
    const u = getReqUser(req, urlObj);
    const isAdmin = req.headers['x-naviffy-admin'] === 'true';
    const id = urlObj.searchParams.get('id') || '';
    const store = loadPodcastStore(u, isAdmin);
    store.subscriptions = store.subscriptions.filter((s) => String(s.id) !== String(id));
    savePodcastStore(u, store);
    return sendJson(res, 200, { subscriptions: store.subscriptions });
  }

  if (pathname === '/api/podcasts/progress' && req.method === 'POST') {
    try {
      const u = getReqUser(req, urlObj);
      const isAdmin = req.headers['x-naviffy-admin'] === 'true';
      const body = await readJsonBody(req);
      const guid = String(body.guid || '').trim();
      if (!guid) return sendJson(res, 400, { error: 'guid is required' });
      const store = loadPodcastStore(u, isAdmin);
      store.progress[guid] = {
        guid,
        showId: String(body.showId || ''),
        showTitle: String(body.showTitle || ''),
        feedUrl: String(body.feedUrl || ''),
        episodeTitle: String(body.episodeTitle || ''),
        audioUrl: String(body.audioUrl || ''),
        artworkUrl: String(body.artworkUrl || ''),
        position: Math.max(0, Number(body.position || 0)),
        duration: Math.max(0, Number(body.duration || 0)),
        completed: Boolean(body.completed),
        updatedAt: Date.now()
      };
      savePodcastStore(u, store);
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // --- Audiobooks API (Audiobookshelf + LibriVox Free Classics) ---
  if (pathname === '/api/audiobooks/librivox/search' && req.method === 'GET') {
    const q = urlObj.searchParams.get('q') || '';
    try {
      const books = await searchLibriVox(q);
      return sendJson(res, 200, { books });
    } catch (err) {
      return sendJson(res, 502, { error: 'LibriVox search failed', detail: err.message });
    }
  }

  if (pathname === '/api/audiobooks/scan' && req.method === 'POST') {
    const { absUrl, absToken } = getAbsConfig(req, urlObj);
    if (!absUrl || !absToken) return sendJson(res, 400, { error: 'Audiobookshelf not configured' });
    try {
      const result = await triggerAbsLibraryScan(absUrl, absToken);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }

  if (pathname === '/api/audiobooks/library' && req.method === 'GET') {
    const { absUrl, absToken } = getAbsConfig(req, urlObj);
    if (!absUrl || !absToken) {
      return sendJson(res, 200, { configured: false, books: [] });
    }
    try {
      const libsRes = await absRequestJson('GET', `${absUrl}/api/libraries`, absToken);
      const bookLibs = (libsRes.libraries || []).filter((l) => l.mediaType === 'book');
      const allBooks = [];
      for (const lib of bookLibs) {
        const itemsRes = await absRequestJson('GET', `${absUrl}/api/libraries/${encodeURIComponent(lib.id)}/items?limit=100`, absToken);
        for (const it of itemsRes.results || []) {
          const meta = it.media?.metadata || {};
          allBooks.push({
            id: it.id,
            title: meta.title || 'Untitled Book',
            author: meta.authorName || '',
            narrator: meta.narratorName || '',
            duration: Number(it.media?.duration || 0),
            numChapters: Number(it.media?.numChapters || 0),
            hasCover: Boolean(it.media?.coverPath)
          });
        }
      }
      // Attach user's progress map
      const me = await absRequestJson('GET', `${absUrl}/api/me`, absToken).catch(() => ({}));
      const progMap = {};
      for (const mp of me.mediaProgress || []) {
        progMap[mp.libraryItemId] = {
          currentTime: Number(mp.currentTime || 0),
          duration: Number(mp.duration || 0),
          progress: Number(mp.progress || 0),
          isFinished: Boolean(mp.isFinished),
          lastUpdate: Number(mp.lastUpdate || 0)
        };
      }
      return sendJson(res, 200, { configured: true, books: allBooks, progress: progMap });
    } catch (err) {
      return sendJson(res, 502, { configured: true, books: [], error: err.message });
    }
  }

  if (pathname.startsWith('/api/audiobooks/item/') && req.method === 'GET') {
    const itemId = decodeURIComponent(pathname.slice('/api/audiobooks/item/'.length));
    const { absUrl, absToken } = getAbsConfig(req, urlObj);
    if (!absUrl || !absToken) return sendJson(res, 400, { error: 'Audiobookshelf not configured' });
    try {
      const data = await absRequestJson('GET', `${absUrl}/api/items/${encodeURIComponent(itemId)}?expanded=1`, absToken);
      const meta = data.media?.metadata || {};
      const tracks = (data.media?.tracks || []).map((t) => ({
        index: t.index,
        title: t.title || `Track ${t.index}`,
        duration: Number(t.duration || 0),
        startOffset: Number(t.startOffset || 0),
        contentUrl: t.contentUrl || ''
      }));
      const chapters = (data.media?.chapters || []).map((c) => ({
        id: c.id,
        title: c.title || `Chapter ${c.id + 1}`,
        start: Number(c.start || 0),
        end: Number(c.end || 0)
      }));
      const prog = await absRequestJson('GET', `${absUrl}/api/me/progress/${encodeURIComponent(itemId)}`, absToken).catch(() => null);
      return sendJson(res, 200, {
        id: data.id,
        title: meta.title || 'Untitled Book',
        author: meta.authorName || '',
        narrator: meta.narratorName || '',
        description: stripHtmlTags(meta.description || ''),
        duration: Number(data.media?.duration || 0),
        tracks,
        chapters,
        progress: prog
          ? { currentTime: Number(prog.currentTime || 0), duration: Number(prog.duration || 0), isFinished: Boolean(prog.isFinished) }
          : null
      });
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }

  if (pathname.startsWith('/api/audiobooks/cover/') && req.method === 'GET') {
    const itemId = decodeURIComponent(pathname.slice('/api/audiobooks/cover/'.length));
    const { absUrl, absToken } = getAbsConfig(req, urlObj);
    if (!absUrl || !absToken) return sendJson(res, 400, { error: 'Audiobookshelf not configured' });
    return proxyRequest(`${absUrl}/api/items/${encodeURIComponent(itemId)}/cover?token=${encodeURIComponent(absToken)}`, req, res, 5, false);
  }

  if (pathname === '/api/audiobooks/stream' && req.method === 'GET') {
    const contentUrl = urlObj.searchParams.get('path') || '';
    const { absUrl, absToken } = getAbsConfig(req, urlObj);
    if (!absUrl || !absToken || !contentUrl) return sendJson(res, 400, { error: 'Missing stream parameters' });
    const sep = contentUrl.includes('?') ? '&' : '?';
    const target = `${absUrl}${contentUrl.startsWith('/') ? '' : '/'}${contentUrl}${sep}token=${encodeURIComponent(absToken)}`;
    return proxyRequest(target, req, res, 5, false);
  }

  if (pathname.startsWith('/api/audiobooks/progress/') && req.method === 'POST') {
    const itemId = decodeURIComponent(pathname.slice('/api/audiobooks/progress/'.length));
    const { absUrl, absToken } = getAbsConfig(req, urlObj);
    if (!absUrl || !absToken) return sendJson(res, 400, { error: 'Audiobookshelf not configured' });
    try {
      const body = await readJsonBody(req);
      await absRequestJson(
        'PATCH',
        `${absUrl}/api/me/progress/${encodeURIComponent(itemId)}`,
        absToken,
        {
          currentTime: Number(body.currentTime || 0),
          duration: Number(body.duration || 0),
          progress: body.duration > 0 ? Math.min(1, Number(body.currentTime || 0) / Number(body.duration)) : 0,
          isFinished: Boolean(body.isFinished)
        }
      );
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }

  // --- Audiobook Bookmarks API (works for both Audiobookshelf & LibriVox) ---
  if (pathname === '/api/audiobooks/bookmarks' && req.method === 'GET') {
    const u = getReqUser(req, urlObj);
    const bookId = urlObj.searchParams.get('bookId') || '';
    const store = loadBookmarksStore(u);
    const list = bookId
      ? store.bookmarks.filter((b) => String(b.bookId) === String(bookId))
      : store.bookmarks;
    return sendJson(res, 200, { bookmarks: list });
  }

  if (pathname === '/api/audiobooks/bookmarks' && req.method === 'POST') {
    try {
      const u = getReqUser(req, urlObj);
      const body = await readJsonBody(req);
      const bookId = String(body.bookId || '').trim();
      if (!bookId) return sendJson(res, 400, { error: 'bookId is required' });
      const store = loadBookmarksStore(u);
      const bm = {
        id: crypto.randomBytes(6).toString('hex'),
        bookId,
        bookTitle: String(body.bookTitle || '').trim(),
        time: Math.max(0, Number(body.time || 0)),
        chapterTitle: String(body.chapterTitle || '').trim(),
        note: String(body.note || '').trim().slice(0, 300),
        guid: String(body.guid || '').trim(),
        audioUrl: String(body.audioUrl || '').trim(),
        feedUrl: String(body.feedUrl || '').trim(),
        artworkUrl: String(body.artworkUrl || '').trim(),
        source: String(body.source || 'abs'),
        createdAt: Date.now()
      };
      store.bookmarks.unshift(bm);
      saveBookmarksStore(u, store);
      const bookMarks = store.bookmarks.filter((b) => String(b.bookId) === bookId);
      return sendJson(res, 200, { bookmark: bm, bookmarks: bookMarks });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname.startsWith('/api/audiobooks/bookmarks/') && req.method === 'DELETE') {
    const u = getReqUser(req, urlObj);
    const id = decodeURIComponent(pathname.slice('/api/audiobooks/bookmarks/'.length));
    const store = loadBookmarksStore(u);
    store.bookmarks = store.bookmarks.filter((b) => String(b.id) !== String(id));
    saveBookmarksStore(u, store);
    return sendJson(res, 200, { ok: true });
  }

  // --- Cross-Device Remote Control & Playback Handoff API ---
  if (pathname === '/api/remote/heartbeat' && req.method === 'POST') {
    try {
      const u = sanitizeUsername(getReqUser(req, urlObj));
      const body = await readJsonBody(req);
      const deviceId = String(body.deviceId || '').trim().slice(0, 64);
      if (!deviceId) return sendJson(res, 400, { error: 'deviceId is required' });
      const key = `${u}::${deviceId}`;
      const snapshot = {
        deviceId,
        deviceName: String(body.deviceName || 'Naviffy Device').trim().slice(0, 60),
        isPlaying: Boolean(body.isPlaying),
        volume: Number.isFinite(Number(body.volume)) ? Math.min(1, Math.max(0, Number(body.volume))) : 0.9,
        currentTime: Math.max(0, Number(body.currentTime || 0)),
        duration: Math.max(0, Number(body.duration || 0)),
        podcastSpeed: Number(body.podcastSpeed || 1),
        currentItem: body.currentItem && typeof body.currentItem === 'object' ? body.currentItem : null,
        queue: Array.isArray(body.queue) ? body.queue.slice(0, 150) : [],
        queueIndex: Number.isFinite(Number(body.queueIndex)) ? Number(body.queueIndex) : -1,
        lastSeen: Date.now()
      };
      remoteDevices.set(key, snapshot);
      const pending = remoteCommands.get(key) || [];
      if (pending.length) remoteCommands.set(key, []);
      return sendJson(res, 200, {
        devices: listRemoteDevicesForUser(u),
        commands: pending
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/remote/devices' && req.method === 'GET') {
    const u = sanitizeUsername(getReqUser(req, urlObj));
    return sendJson(res, 200, { devices: listRemoteDevicesForUser(u) });
  }

  if (pathname === '/api/remote/command' && req.method === 'POST') {
    try {
      const u = sanitizeUsername(getReqUser(req, urlObj));
      const body = await readJsonBody(req);
      const targetDeviceId = String(body.targetDeviceId || '').trim().slice(0, 64);
      const command = String(body.command || '').trim();
      if (!targetDeviceId || !command) {
        return sendJson(res, 400, { error: 'targetDeviceId and command are required' });
      }
      const key = `${u}::${targetDeviceId}`;
      if (!remoteDevices.has(key)) {
        return sendJson(res, 404, { error: 'Target device is no longer online' });
      }
      const list = remoteCommands.get(key) || [];
      list.push({
        id: crypto.randomBytes(4).toString('hex'),
        command,
        payload: body.payload && typeof body.payload === 'object' ? body.payload : {},
        from: String(body.fromDeviceName || 'Remote').slice(0, 60),
        ts: Date.now()
      });
      if (list.length > 25) list.splice(0, list.length - 25);
      remoteCommands.set(key, list);
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Static PWA assets
  serveStatic(pathname, res);
});

server.requestTimeout = 0;
server.timeout = 0;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Naviffy listening on http://0.0.0.0:${PORT}`);
  if (DEFAULT_NAVIDROME_URL) {
    console.log(`Default Navidrome upstream: ${DEFAULT_NAVIDROME_URL}`);
  }
  if (DEFAULT_SLSKD_URL && DEFAULT_ABS_URL && DEFAULT_ABS_TOKEN) {
    pollSlskdCompletedDownloads();
    setInterval(pollSlskdCompletedDownloads, 30 * 1000);
    console.log('Soulseek -> Audiobookshelf auto-scan watcher enabled (30s interval)');
  }
});
