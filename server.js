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
const DEFAULT_ABS_URL = (process.env.ABS_URL || '').replace(/\/+$/, '');
const DEFAULT_ABS_TOKEN = process.env.ABS_TOKEN || '';
const DEFAULT_AUDD_TOKEN = process.env.AUDD_API_TOKEN || '';
const ALLOW_PRIVATE_PROXY = String(process.env.ALLOW_PRIVATE_PROXY || '').toLowerCase() === 'true';
const artworkCache = new Map();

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

  req.on('close', () => upstreamReq.destroy());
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

    req.setTimeout(6000, () => {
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
    req.setTimeout(6000, () => {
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
    req.setTimeout(6000, () => {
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
  if (!DEFAULT_SLSKD_URL || !DEFAULT_ABS_URL || !DEFAULT_ABS_TOKEN) return;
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
            const fn = String(f.filename || '');
            const isBook = /\.(m4b|opus|mp3|m4a)$/i.test(fn) && (/audiobook|book|\.m4b$/i.test(fn) || Number(f.size || 0) > 25 * 1024 * 1024);
            if (isBook) newBookCompleted = true;
          }
        }
      }
    }
    slskdWatcherInitialized = true;
    if (newBookCompleted) {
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

function loadPodcastStore() {
  try {
    if (fs.existsSync(PODCASTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PODCASTS_FILE, 'utf8'));
      return {
        subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
        progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {}
      };
    }
  } catch {
    // ignore corrupt/missing file
  }
  return { subscriptions: [], progress: {} };
}

function savePodcastStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${PODCASTS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, PODCASTS_FILE);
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

async function getPodcastFeed(feedUrl) {
  const key = String(feedUrl || '').trim();
  const cached = podcastFeedCache.get(key);
  if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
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
      hasDefaultAuddToken: Boolean(DEFAULT_AUDD_TOKEN)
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
    try {
      const body = await readJsonBody(req);
      const result = await enqueueSlskdDownload(body.slskdUrl, body.username, body.filename, body.size);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, { queued: false, error: err.message });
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
    if (!feedUrl) return sendJson(res, 400, { error: 'Missing url parameter' });
    const check = validateExternalUrl(feedUrl);
    if (!check.ok) return sendJson(res, 403, { error: check.error });
    try {
      const feed = await getPodcastFeed(feedUrl);
      return sendJson(res, 200, feed);
    } catch (err) {
      return sendJson(res, 502, { error: 'Could not load podcast feed', detail: err.message });
    }
  }

  if (pathname === '/api/podcasts/state' && req.method === 'GET') {
    return sendJson(res, 200, loadPodcastStore());
  }

  if (pathname === '/api/podcasts/subscriptions' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const items = Array.isArray(body.items) ? body.items : [body];
      const store = loadPodcastStore();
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
      savePodcastStore(store);
      return sendJson(res, 200, { added, subscriptions: store.subscriptions });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/podcasts/subscriptions' && req.method === 'DELETE') {
    const id = urlObj.searchParams.get('id') || '';
    const store = loadPodcastStore();
    store.subscriptions = store.subscriptions.filter((s) => String(s.id) !== String(id));
    savePodcastStore(store);
    return sendJson(res, 200, { subscriptions: store.subscriptions });
  }

  if (pathname === '/api/podcasts/progress' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const guid = String(body.guid || '').trim();
      if (!guid) return sendJson(res, 400, { error: 'guid is required' });
      const store = loadPodcastStore();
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
      savePodcastStore(store);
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

  // Static PWA assets
  serveStatic(pathname, res);
});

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
