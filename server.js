const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_NAVIDROME_URL = (process.env.NAVIDROME_URL || '').replace(/\/+$/, '');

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

function proxyRequest(targetUrl, req, res, redirectsLeft = 5, isRadio = false) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return sendJson(res, 400, { error: 'Invalid target URL' });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return sendJson(res, 400, { error: 'Only http and https URLs are allowed' });
  }

  const client = parsed.protocol === 'https:' ? https : http;
  const headers = {
    'User-Agent': isRadio
      ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
      : 'Navify/1.0',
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
      const looksLikePlaylist =
        isRadio &&
        redirectsLeft > 0 &&
        (/\.(pls|m3u)(\?|$)/i.test(targetUrl) ||
          contentType.includes('scpls') ||
          contentType.includes('audio/x-mpegurl') ||
          contentType.includes('audio/mpegurl') ||
          contentType.includes('application/pls'));

      if (looksLikePlaylist && !/\.m3u8(\?|$)/i.test(targetUrl)) {
        let body = '';
        upstreamRes.on('data', (chunk) => {
          body += chunk.toString('utf8');
          if (body.length > 64 * 1024) upstreamReq.destroy();
        });
        upstreamRes.on('end', () => {
          // Only unwrap if it's NOT an HLS manifest (#EXT-X-)
          if (!/#EXT-X-/i.test(body)) {
            const innerUrl = extractStreamUrlFromPlaylist(body);
            if (innerUrl && innerUrl !== targetUrl) {
              return proxyRequest(innerUrl, req, res, redirectsLeft - 1, true);
            }
          }
          res.writeHead(upstreamRes.statusCode || 200, {
            'Content-Type': upstreamRes.headers['content-type'] || 'application/octet-stream'
          });
          res.end(body);
        });
        return;
      }

      const outHeaders = {};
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
          'User-Agent': 'Navify/1.0',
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
          'User-Agent': 'Navify/1.0 (+https://github.com/brknolan4/navify)',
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

async function searchRadioBrowser(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const hosts = [
    'https://de1.api.radio-browser.info',
    'https://fi1.api.radio-browser.info',
    'https://nl1.api.radio-browser.info'
  ];
  const params = new URLSearchParams({
    name: q,
    limit: '25',
    hidebroken: 'true',
    order: 'clickcount',
    reverse: 'true'
  });

  // Also allow searching by tag or country if name returns few results
  let lastErr = null;
  for (const host of hosts) {
    try {
      const byName = await fetchJson(`${host}/json/stations/search?${params.toString()}`);
      let combined = Array.isArray(byName) ? byName : [];
      if (combined.length < 8) {
        const tagParams = new URLSearchParams({
          tag: q.toLowerCase(),
          limit: '15',
          hidebroken: 'true',
          order: 'clickcount',
          reverse: 'true'
        });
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
      return combined
        .filter((s) => {
          if (!s || !(s.url_resolved || s.url)) return false;
          if (s.lastcheckok === 0) return false;
          const codec = String(s.codec || '').toUpperCase();
          // Exclude formats browsers cannot play natively
          if (codec.includes('WMA') || codec.includes('ASF')) return false;
          return true;
        })
        .sort((a, b) => {
          // Prefer MP3/AAC streams over exotic codecs for best browser compatibility
          const score = (x) => {
            const c = String(x.codec || '').toUpperCase();
            if (c === 'MP3' || c === 'AAC' || c === 'AAC+') return 2;
            return 1;
          };
          return score(b) - score(a);
        })
        .slice(0, 25)
        .map((s) => ({
          id: s.stationuuid,
          name: (s.name || '').trim(),
          streamUrl: (s.url_resolved || s.url || '').trim(),
          homepageUrl: (s.homepage || '').trim(),
          country: s.country || s.countrycode || '',
          tags: (s.tags || '').split(',').filter(Boolean).slice(0, 3).join(', '),
          codec: s.codec || '',
          bitrate: s.bitrate || 0,
          hls: Boolean(s.hls),
          favicon: s.favicon || ''
        }));
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Radio directory unavailable');
}

function serveStatic(reqPath, res) {
  const safePath = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  // Server config endpoint
  if (pathname === '/api/config' && req.method === 'GET') {
    return sendJson(res, 200, {
      hasDefaultServer: Boolean(DEFAULT_NAVIDROME_URL),
      defaultServerLabel: DEFAULT_NAVIDROME_URL ? 'Server Configured' : ''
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
    return proxyRequest(streamUrl, req, res, 5, true);
  }

  // Fetch live ICY/HLS now-playing metadata for a radio stream
  if (pathname === '/api/radio-metadata' && req.method === 'GET') {
    const streamUrl = urlObj.searchParams.get('url');
    if (!streamUrl) return sendJson(res, 400, { error: 'Missing url parameter' });
    const meta = await fetchRadioMetadata(streamUrl);
    return sendJson(res, 200, meta);
  }

  // Search Radio Browser directory
  if (pathname === '/api/radio-search' && req.method === 'GET') {
    const q = urlObj.searchParams.get('q') || '';
    try {
      const stations = await searchRadioBrowser(q);
      return sendJson(res, 200, { stations });
    } catch (err) {
      return sendJson(res, 502, { error: 'Could not reach Radio Browser directory', detail: err.message });
    }
  }

  // Static PWA assets
  serveStatic(pathname, res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Navify listening on http://0.0.0.0:${PORT}`);
  if (DEFAULT_NAVIDROME_URL) {
    console.log(`Default Navidrome upstream: ${DEFAULT_NAVIDROME_URL}`);
  }
});
