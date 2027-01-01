(() => {
  const STORAGE_KEY = 'naviffy_auth_v1';
  const SETTINGS_KEY = 'naviffy_settings_v1';
  const PINNED_RADIOS_KEY = 'naviffy_pinned_radios_v1';
  const RECENT_RADIOS_KEY = 'naviffy_recent_radios_v1';
  const RADIO_HISTORY_KEY = 'naviffy_radio_history_v1';
  const STATION_PREFS_KEY = 'naviffy_station_prefs_v1';
  const EQ_KEY = 'naviffy_eq_v1';
  const OFFLINE_SONGS_KEY = 'naviffy_offline_songs_v1';
  const OFFLINE_AUDIO_CACHE = 'naviffy-offline-audio-v1';
  const STATS_KEY = 'naviffy_stats_v1';
  const PODCAST_QUEUE_KEY = 'naviffy_podcast_queue_v1';
  const DEVICE_ID_KEY = 'naviffy_device_id_v1';
  const DEVICE_NAME_KEY = 'naviffy_device_name_v1';

  function getOrCreateDeviceId() {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  }

  function detectDefaultDeviceName() {
    const ua = navigator.userAgent || '';
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
    let os = 'Device';
    if (/iPhone/i.test(ua)) os = 'iPhone';
    else if (/iPad/i.test(ua)) os = 'iPad';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Linux/i.test(ua)) os = 'Linux';
    const app = isStandalone ? 'App' : /Chrome|CriOS/i.test(ua) ? 'Chrome' : /Firefox/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Browser';
    return `${os} ${app}`;
  }

  function getDeviceName() {
    return localStorage.getItem(DEVICE_NAME_KEY) || detectDefaultDeviceName();
  }

  function setDeviceName(name) {
    const clean = String(name || '').trim().slice(0, 50) || detectDefaultDeviceName();
    localStorage.setItem(DEVICE_NAME_KEY, clean);
    return clean;
  }

  function loadStats() {
    try {
      const s = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
      return {
        musicSec: Number(s.musicSec || 0),
        radioSec: Number(s.radioSec || 0),
        podcastSec: Number(s.podcastSec || 0),
        audiobookSec: Number(s.audiobookSec || 0),
        soulseekDownloads: Number(s.soulseekDownloads || 0),
        radioByStation: s.radioByStation && typeof s.radioByStation === 'object' ? s.radioByStation : {}
      };
    } catch {
      return { musicSec: 0, radioSec: 0, podcastSec: 0, audiobookSec: 0, soulseekDownloads: 0, radioByStation: {} };
    }
  }

  function loadPodcastQueue() {
    try {
      const arr = JSON.parse(localStorage.getItem(PODCAST_QUEUE_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function savePodcastQueue() {
    localStorage.setItem(PODCAST_QUEUE_KEY, JSON.stringify(state.podcastQueue));
  }

  function saveStats() {
    localStorage.setItem(STATS_KEY, JSON.stringify(state.stats));
  }

  function formatHoursMins(sec) {
    const totalMin = Math.floor((Number(sec) || 0) / 60);
    if (totalMin < 60) return `${totalMin}m`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  // One-time seamless migration from legacy single-f localStorage keys
  ['auth_v1', 'settings_v1', 'pinned_radios_v1', 'recent_radios_v1', 'radio_history_v1', 'station_prefs_v1', 'eq_v1', 'offline_songs_v1'].forEach((suffix) => {
    const oldVal = localStorage.getItem(`navify_${suffix}`);
    if (oldVal !== null && localStorage.getItem(`naviffy_${suffix}`) === null) {
      localStorage.setItem(`naviffy_${suffix}`, oldVal);
    }
  });

  const EQ_FREQS = [60, 230, 910, 3600, 14000];
  const EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0],
    rock: [5, 3, -1, 3, 5],
    bass: [7, 4, 0, -1, 0],
    acoustic: [3, 2, 1, 3, 2],
    vocal: [-2, 1, 5, 4, 1],
    night: [-4, 1, 2, 0, -3]
  };

  function loadEqState() {
    try {
      const saved = JSON.parse(localStorage.getItem(EQ_KEY) || '{}');
      if (Array.isArray(saved.bands) && saved.bands.length === 5) {
        return {
          preset: saved.preset || 'custom',
          bands: saved.bands.map(Number),
          voiceBoost: Boolean(saved.voiceBoost),
          voiceBoostAuto: Boolean(saved.voiceBoostAuto)
        };
      }
    } catch {
      // ignore
    }
    return { preset: 'flat', bands: [0, 0, 0, 0, 0], voiceBoost: false, voiceBoostAuto: false };
  }

  function loadOfflineSongs() {
    try {
      const obj = JSON.parse(localStorage.getItem(OFFLINE_SONGS_KEY) || '{}');
      return obj && typeof obj === 'object' ? obj : {};
    } catch {
      return {};
    }
  }

  const DEFAULT_STATION_PREF = {
    mode: 'auto',
    volumeTrim: 100,
    metadataMode: 'global',
    autoReconnect: true
  };

  function loadStationPrefs() {
    try {
      const obj = JSON.parse(localStorage.getItem(STATION_PREFS_KEY) || '{}');
      return obj && typeof obj === 'object' ? obj : {};
    } catch {
      return {};
    }
  }

  function getStationPref(stationId) {
    const raw = state.stationPrefs[String(stationId)] || {};
    return { ...DEFAULT_STATION_PREF, ...raw };
  }

  function saveStationPref(stationId, pref) {
    state.stationPrefs[String(stationId)] = { ...DEFAULT_STATION_PREF, ...pref };
    localStorage.setItem(STATION_PREFS_KEY, JSON.stringify(state.stationPrefs));
  }

  const DEFAULT_SETTINGS = {
    maxBitRate: '0', // '0' = Original / Lossless
    crossfadeSec: 0,
    autoDj: false,
    syncIntervalSec: 10,
    radioMetaIntervalSec: 12,
    showQuickPicks: true,
    slskdUrl: '',
    auddToken: '',
    podcastSpeed: 1,
    podcastSkipBack: 15,
    podcastSkipFwd: 30,
    showPodcastsOnHome: true,
    offlineCapMB: 500, // 0 = Unlimited
    offlineBooksCapMB: 2048, // 0 = Unlimited (per-device audiobook space cap)
    offlineBitRate: '192', // '0' = Original, '192', '128'
    autoDeletePlayedPods: true,
    autoDeletePlayedBooks: true,
    uiScale: 1,
    visualizerEnabled: true,
    absUrl: '',
    absToken: ''
  };

  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      return { ...DEFAULT_SETTINGS, ...raw };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function applyUiScale() {
    const scale = Number(state.settings?.uiScale || 1);
    document.documentElement.style.setProperty('--ui-scale', String(scale));
  }

  function saveSettings(next) {
    state.settings = { ...state.settings, ...next };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    applyUiScale();
  }

  function loadPinnedRadios() {
    try {
      const arr = JSON.parse(localStorage.getItem(PINNED_RADIOS_KEY) || '[]');
      return Array.isArray(arr) ? arr.map(String) : [];
    } catch {
      return [];
    }
  }

  function loadRecentRadios() {
    try {
      const arr = JSON.parse(localStorage.getItem(RECENT_RADIOS_KEY) || '[]');
      return Array.isArray(arr) ? arr.map(String) : [];
    } catch {
      return [];
    }
  }

  function recordRecentRadio(stationId) {
    const id = String(stationId);
    const next = [id, ...state.recentRadioIds.filter((x) => x !== id)].slice(0, 10);
    state.recentRadioIds = next;
    localStorage.setItem(RECENT_RADIOS_KEY, JSON.stringify(next));
  }

  function savePinnedRadios(ids) {
    state.pinnedRadioIds = ids;
    localStorage.setItem(PINNED_RADIOS_KEY, JSON.stringify(ids));
  }

  function togglePinRadio(stationId) {
    const id = String(stationId);
    const exists = state.pinnedRadioIds.includes(id);
    const next = exists
      ? state.pinnedRadioIds.filter((x) => x !== id)
      : [id, ...state.pinnedRadioIds];
    savePinnedRadios(next);
    showToast(exists ? 'Station unpinned' : 'Station pinned to top');
    if (state.view === 'radio') renderRadio();
  }

  function loadRadioHistory() {
    try {
      const arr = JSON.parse(localStorage.getItem(RADIO_HISTORY_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  async function syncRadioHistoryFromServer() {
    try {
      const local = state.radioHistory.slice();
      const res = local.length
        ? await fetch('/api/radio-history', {
            method: 'POST',
            headers: userApiHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ history: local })
          })
        : await fetch('/api/radio-history', { headers: userApiHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.history)) {
        state.radioHistory = data.history.slice(0, 50);
        localStorage.setItem(RADIO_HISTORY_KEY, JSON.stringify(state.radioHistory));
        if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
      }
    } catch {
      // keep local history if offline
    }
  }

  function recordRadioTrack(meta, stationName) {
    if (!meta || !meta.title) return;
    const key = `${meta.artist || ''}::${meta.title}`.toLowerCase();
    const list = state.radioHistory.slice();
    if (list.length && `${list[0].artist || ''}::${list[0].title}`.toLowerCase() === key) {
      checkLiveRadioLibraryMatch(meta);
      return;
    }
    const entry = {
      title: meta.title,
      artist: meta.artist || '',
      raw: meta.artist ? `${meta.artist} - ${meta.title}` : meta.title,
      station: stationName || 'Live Radio',
      ts: Date.now()
    };
    list.unshift(entry);
    state.radioHistory = list.slice(0, 50);
    localStorage.setItem(RADIO_HISTORY_KEY, JSON.stringify(state.radioHistory));
    if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
    checkLiveRadioLibraryMatch(meta);
    fetch('/api/radio-history', {
      method: 'POST',
      headers: userApiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ entry })
    }).catch(() => {});
  }

  function clearRadioHistory() {
    state.radioHistory = [];
    localStorage.removeItem(RADIO_HISTORY_KEY);
    if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
    fetch('/api/radio-history', {
      method: 'DELETE',
      headers: userApiHeaders()
    }).catch(() => {});
    showToast('Radio track history cleared');
  }

  function formatRelativeTime(ts) {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'just now';
    const m = Math.floor(diffSec / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  }

  const RADIO_GRADIENTS = [
    'linear-gradient(135deg, #1db954 0%, #0f5f2c 100%)',
    'linear-gradient(135deg, #e13300 0%, #7a1c00 100%)',
    'linear-gradient(135deg, #2d46b9 0%, #162361 100%)',
    'linear-gradient(135deg, #8d67ab 0%, #463159 100%)',
    'linear-gradient(135deg, #d84000 0%, #6b2000 100%)',
    'linear-gradient(135deg, #0d73ec 0%, #073873 100%)',
    'linear-gradient(135deg, #bc5900 0%, #5c2b00 100%)',
    'linear-gradient(135deg, #e8115b 0%, #75082e 100%)'
  ];

  const state = {
    auth: null, // { serverUrl, username, salt, token }
    hasDefaultServer: false,
    defaultSlskdUrl: '',
    defaultAbsUrl: '',
    hasDefaultAbsToken: false,
    hasDefaultAuddToken: false,
    pendingPlaylistSongIds: [],
    view: 'home',
    history: [],
    libraryTab: 'albums',
    radios: [],
    playlists: [],
    queue: [],
    queueIndex: -1,
    currentItem: null, // { type: 'song' | 'radio', ... }
    isPlaying: false,
    shuffle: false,
    repeat: false,
    hls: null,
    libraryCount: null,
    lastScan: null,
    wasScanning: false,
    syncTimer: null,
    radioNowPlaying: null,
    radioMetaTimer: null,
    settings: loadSettings(),
    pinnedRadioIds: loadPinnedRadios(),
    recentRadioIds: loadRecentRadios(),
    radioHistory: loadRadioHistory(),
    radioDownloadJobs: {},
    radioAlbumJobs: {},
    radioLibraryMatches: {},
    slskDrawerTimer: null,
    slskBadgeTimer: null,
    aiPlaylist: null,
    stationPrefs: loadStationPrefs(),
    reconnectTimer: null,
    eq: loadEqState(),
    audioCtx: null,
    eqFilters: [],
    eqHighpass: null,
    eqCompressor: null,
    eqMakeupGain: null,
    lyricsOpen: false,
    lyricsKey: '',
    syncedLines: [],
    offlineSongs: loadOfflineSongs(),
    slskPollTimer: null,
    podcasts: [],
    podcastProgress: {},
    podcastTab: 'latest',
    podcastInboxFilter: 'unplayed',
    podcastLatestCache: null,
    podcastQueue: loadPodcastQueue(),
    absLibrary: [],
    absProgress: {},
    audiobookBookmarks: [],
    podcastSpeed: Number(loadSettings().podcastSpeed || 1),
    lastPodSyncAt: 0,
    stats: loadStats(),
    wakeLock: null,
    radioHealth: {},
    radioIdentifying: false,
    radioBehindLiveSec: 0,
    curatedRadio: null,
    curatedRadioTab: 'radioparadise',
    concertQuery: '',
    concertYear: '',
    concertSort: 'downloads',
    offlineMode: !navigator.onLine,
    offlineFilter: 'all',
    deviceId: getOrCreateDeviceId(),
    deviceName: getDeviceName(),
    remoteDevices: [],
    remotePollTimer: null,
    remoteModalTimer: null,
    wrappedData: null
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const audio = $('audio-el');

  // --- Utilities ---
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function getGreeting() {
    const hr = new Date().getHours();
    if (hr < 12) return 'Good morning';
    if (hr < 18) return 'Good afternoon';
    return 'Good evening';
  }

  // --- Subsonic API Client ---
  function buildSubsonicUrl(endpoint, params = {}) {
    const q = new URLSearchParams({
      u: state.auth.username,
      t: state.auth.token,
      s: state.auth.salt,
      v: '1.16.1',
      c: 'Naviffy',
      f: 'json'
    });
    if (state.auth.serverUrl) {
      q.set('_server', state.auth.serverUrl);
    }
    for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) {
        v.forEach((item) => {
          if (item !== undefined && item !== null && item !== '') q.append(k, String(item));
        });
      } else if (v !== undefined && v !== null && v !== '') {
        q.set(k, String(v));
      }
    }
    return `/api/subsonic/${encodeURIComponent(endpoint)}?${q.toString()}`;
  }

  async function api(endpoint, params = {}) {
    const url = buildSubsonicUrl(endpoint, params);
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Server returned HTTP ${res.status}`);
    }
    const data = await res.json();
    const sub = data['subsonic-response'];
    if (!sub || sub.status !== 'ok') {
      throw new Error(sub?.error?.message || 'Subsonic API error');
    }
    return sub;
  }

  function coverUrl(id, size = 300) {
    if (!id) return '';
    return buildSubsonicUrl('getCoverArt', { id, size });
  }

  function songStreamUrl(id) {
    const params = { id };
    const br = Number(state.settings?.maxBitRate || 0);
    if (br > 0) {
      params.maxBitRate = br;
      params.format = 'mp3';
    }
    return buildSubsonicUrl('stream', params);
  }

  // --- Authentication ---
  async function init() {
    try {
      const cfg = await fetch('/api/config').then((r) => r.json());
      state.hasDefaultServer = Boolean(cfg.hasDefaultServer);
      state.defaultSlskdUrl = (cfg.defaultSlskdUrl || '').replace(/\/+$/, '');
      state.defaultAbsUrl = (cfg.defaultAbsUrl || '').replace(/\/+$/, '');
      state.hasDefaultAbsToken = Boolean(cfg.hasDefaultAbsToken);
      state.hasDefaultAuddToken = Boolean(cfg.hasDefaultAuddToken);
      if (state.hasDefaultServer) {
        $('server-url').placeholder = 'Using Docker default (optional override)';
      }
    } catch {
      // ignore
    }

    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        state.auth = JSON.parse(saved);
        await api('ping');
        state.offlineMode = false;
        enterApp();
        return;
      } catch (err) {
        const msg = String(err?.message || '').toLowerCase();
        const isAuthError = msg.includes('wrong username') || msg.includes('password') || msg.includes('authentication');
        if (!isAuthError) {
          // Server unreachable (flight / subway / offline): keep auth and boot into Offline Mode
          state.offlineMode = true;
          enterApp(true);
          return;
        }
        state.auth = null;
        state.isAdmin = undefined;
        localStorage.removeItem(STORAGE_KEY);
      }
    }

    showLogin();
  }

  function showLogin() {
    $('app-shell').classList.add('hidden');
    $('login-screen').classList.remove('hidden');
  }

  async function enterApp(startOffline = false) {
    $('login-screen').classList.add('hidden');
    $('app-shell').classList.remove('hidden');
    audio.volume = parseFloat($('volume-bar').value) || 0.9;
    updateOfflineModeBanner();
    if (startOffline) {
      navigate('offline', null, false);
      showToast('Offline Mode — showing your downloaded audio');
      return;
    }
    await Promise.allSettled([loadPlaylistsSidebar(), loadRadios(), loadPodcastState()]);
    navigate('home', null, false);
    startLibrarySync();
    startSlskdBadgePoller();
    startRemoteHeartbeat();
  }

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('login-error');
    errEl.classList.add('hidden');

    const rawUrl = $('server-url').value.trim().replace(/\/+$/, '');
    const username = $('username').value.trim();
    const password = $('password').value;

    if (!rawUrl && !state.hasDefaultServer) {
      errEl.textContent = 'Please enter your Navidrome server URL (e.g., http://192.168.1.50:4533).';
      errEl.classList.remove('hidden');
      return;
    }

    const btn = $('login-btn');
    btn.disabled = true;
    btn.textContent = 'Connecting...';

    try {
      const tokenRes = await fetch('/api/auth-token', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ password })
      });
      if (!tokenRes.ok) throw new Error('Could not generate auth token');
      const { salt, token } = await tokenRes.json();

      // Strip accidental /app suffix if user pasted the full browser URL
      const cleanUrl = rawUrl.replace(/\/app(\/.*)?$/, '');
      state.auth = { serverUrl: cleanUrl, username, salt, token };
      await api('ping');
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.auth));
      await enterApp();
    } catch (err) {
      state.auth = null;
    state.isAdmin = undefined;
      errEl.textContent = `Connection failed: ${err.message}`;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Connect';
    }
  });

  function signOut() {
    stopLibrarySync();
    stopPlayback();
    localStorage.removeItem(STORAGE_KEY);
    state.auth = null;
    state.isAdmin = undefined;
    state.history = [];
    showLogin();
  }

  // --- Live Library Sync (auto-detects new Navidrome scans) ---
  async function checkLibraryUpdates() {
    if (!state.auth || document.visibilityState !== 'visible') return;
    try {
      const res = await api('getScanStatus');
      const status = res.scanStatus || {};
      const count = typeof status.count === 'number' ? status.count : null;
      const lastScan = status.lastScan || null;
      const scanning = Boolean(status.scanning);

      if (state.libraryCount === null && state.lastScan === null) {
        state.libraryCount = count;
        state.lastScan = lastScan;
        state.wasScanning = scanning;
        return;
      }

      const countChanged = count !== null && state.libraryCount !== null && count !== state.libraryCount;
      const scanUpdated = Boolean(lastScan && state.lastScan && lastScan !== state.lastScan);
      const scanJustFinished = state.wasScanning && !scanning;

      state.libraryCount = count;
      state.lastScan = lastScan;
      state.wasScanning = scanning;

      if (!scanning && (countChanged || scanUpdated || scanJustFinished)) {
        const scrollTop = $('main-content').scrollTop;
        if (state.view === 'home') {
          await renderHome();
          $('main-content').scrollTop = scrollTop;
        } else if (state.view === 'library') {
          await renderLibrary();
          $('main-content').scrollTop = scrollTop;
        }
        loadPlaylistsSidebar();
        if (countChanged || scanUpdated) {
          showToast('New music detected — library updated');
        }
      }
    } catch {
      // ignore transient network errors
    }
  }

  function startLibrarySync() {
    stopLibrarySync();
    const sec = Number(state.settings?.syncIntervalSec ?? 10);
    if (!sec || sec <= 0) return;
    state.libraryCount = null;
    state.lastScan = null;
    state.wasScanning = false;
    checkLibraryUpdates();
    state.syncTimer = setInterval(checkLibraryUpdates, sec * 1000);
  }

  function stopLibrarySync() {
    if (state.syncTimer) {
      clearInterval(state.syncTimer);
      state.syncTimer = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkLibraryUpdates();
    }
  });

  $('logout-btn').addEventListener('click', signOut);
  $('mobile-logout-btn').addEventListener('click', signOut);

  // --- Per-User Naviffy API Helpers ---
  function userApiHeaders(extra = {}) {
    const h = { ...extra };
    if (state.auth?.username) h['X-Naviffy-User'] = state.auth.username;
    if (state.isAdmin === true) h['X-Naviffy-Admin'] = 'true';
    return h;
  }

  async function detectAdminRole() {
    if (state.isAdmin !== undefined) return state.isAdmin;
    try {
      const res = await api('getUser', { username: state.auth?.username });
      state.isAdmin = Boolean(res?.user?.adminRole);
    } catch {
      state.isAdmin = false;
    }
    return state.isAdmin;
  }

  async function createUserStation({ name, streamUrl, homepageUrl = '' }) {
    const r = await fetch('/api/stations', {
      method: 'POST',
      headers: userApiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name, streamUrl, homepageUrl })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Failed to save station');
    return data;
  }

  async function updateUserStation({ id, name, streamUrl, homepageUrl = '' }) {
    const r = await fetch('/api/stations/update', {
      method: 'POST',
      headers: userApiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id, name, streamUrl, homepageUrl })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Failed to update station');
    return data;
  }

  async function deleteUserStation(id) {
    const r = await fetch(`/api/stations?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: userApiHeaders()
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Failed to delete station');
    return data;
  }

  // --- Data Loaders ---
  async function loadRadios() {
    try {
      const isAdmin = await detectAdminRole();
      const res = await fetch('/api/stations', { headers: userApiHeaders() }).then((r) => r.json());
      if (res && res.initialized) {
        state.radios = res.stations || [];
        return;
      }
      // First-time init for this user: admins inherit existing Navidrome stations; new users start fresh
      let seedStations = [];
      if (isAdmin) {
        try {
          const nd = await api('getInternetRadioStations');
          seedStations = nd.internetRadioStations?.internetRadioStation || [];
        } catch {
          seedStations = [];
        }
      }
      const seeded = await fetch('/api/stations/seed', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ stations: seedStations })
      }).then((r) => r.json());
      state.radios = seeded.stations || [];
    } catch {
      state.radios = [];
    }
  }

  async function loadPlaylistsSidebar() {
    try {
      const res = await api('getPlaylists');
      state.playlists = res.playlists?.playlist || [];
      const container = $('sidebar-playlists');
      container.innerHTML = '';
      if (!state.playlists.length) {
        container.innerHTML = '<div style="padding:8px 12px;font-size:13px;color:var(--text-muted)">No playlists yet</div>';
        return;
      }
      state.playlists.forEach((pl) => {
        const btn = document.createElement('button');
        btn.className = 'sidebar-playlist-item';
        btn.textContent = pl.name;
        btn.addEventListener('click', () => navigate('playlist', { id: pl.id, name: pl.name }));
        container.appendChild(btn);
      });
    } catch {
      // ignore
    }
  }

  // --- Navigation ---
  function navigate(view, params = null, pushHistory = true) {
    if (pushHistory && state.view) {
      state.history.push({ view: state.view, params: state.viewParams });
    }
    state.view = view;
    state.viewParams = params;

    // Update active nav highlight
    document.querySelectorAll('.nav-item, .mobile-nav-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.view === view);
    });

    $('back-btn').classList.toggle('hidden', state.history.length === 0);
    $('topbar-home-btn').classList.toggle('hidden', view === 'home');
    $('main-content').scrollTop = 0;

    if (view === 'home') renderHome();
    else if (view === 'search') renderSearch(params);
    else if (view === 'radio') renderRadio();
    else if (view === 'library') renderLibrary();
    else if (view === 'offline') renderOfflineHub();
    else if (view === 'album') renderAlbum(params.id);
    else if (view === 'artist') renderArtist(params.id);
    else if (view === 'playlist') renderPlaylist(params.id);
    else if (view === 'queue') renderQueue();
    else if (view === 'settings') renderSettings();
    else if (view === 'guide') renderGuide();
    else if (view === 'stats') renderStats();
    else if (view === 'podcasts') renderPodcasts();
    else if (view === 'podcast') renderPodcastShow(params.id);
    else if (view === 'audiobooks') renderAudiobooks();
    else if (view === 'audiobook') renderAudiobookDetail(params.id);
    else if (view === 'librivox') renderLibriVoxBook(params);
    else if (view === 'concerts') renderConcerts();
    else if (view === 'concert') renderConcertDetail(params);
  }

  $('mobile-books-btn').addEventListener('click', () => {
    state.history = [];
    navigate('audiobooks', null, false);
  });

  $('mobile-concerts-btn')?.addEventListener('click', () => {
    state.history = [];
    navigate('concerts', null, false);
  });

  $('mobile-stats-btn').addEventListener('click', () => {
    state.history = [];
    navigate('stats', null, false);
  });

  $('mobile-settings-btn').addEventListener('click', () => {
    state.history = [];
    navigate('settings', null, false);
  });

  $('back-btn').addEventListener('click', () => {
    const prev = state.history.pop();
    if (prev) navigate(prev.view, prev.params, false);
    else navigate('home', null, false);
  });

  $('topbar-home-btn').addEventListener('click', () => {
    state.history = [];
    navigate('home', null, false);
  });

  $('sidebar-home-brand').addEventListener('click', () => {
    state.history = [];
    navigate('home', null, false);
  });

  document.querySelectorAll('.nav-item, .mobile-nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.history = [];
      navigate(btn.dataset.view, null, false);
    });
  });

  // --- Audio Engine (Music + Live Radio + HLS + Media Session) ---
  function destroyHls() {
    if (state.hls) {
      state.hls.destroy();
      state.hls = null;
    }
  }

  function stopRadioMetadataPolling() {
    if (state.radioMetaTimer) {
      clearInterval(state.radioMetaTimer);
      state.radioMetaTimer = null;
    }
  }

  function getEffectiveSlskdUrl() {
    return (state.settings?.slskdUrl || state.defaultSlskdUrl || '').trim().replace(/\/+$/, '');
  }

  function cleanSoulseekQuery(artist, title) {
    const strip = (s) =>
      String(s || '')
        .replace(/\s*[\(\[\{][^)\]\}]*[\)\]\}]\s*/g, ' ')
        .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/i, '')
        .replace(/[^\p{L}\p{N}\s']/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const a = strip(artist);
    const t = strip(title);
    return [a, t].filter(Boolean).join(' ').trim();
  }

  function runSlskModalSearch(rawQuery) {
    const query = String(rawQuery || '').trim();
    if (!query) return;
    navigator.clipboard?.writeText(query).catch(() => {});

    const base = getEffectiveSlskdUrl();
    if (!base) {
      showToast(`Copied "${query}" — set your Soulseek URL in Settings`);
      return;
    }

    clearInterval(state.slskPollTimer);
    $('slsk-search-input').value = query;
    $('slsk-modal-title').textContent = 'Soulseek Quick Download';
    $('slsk-modal-sub').textContent = `Searching open-queue peers for "${query}"...`;
    $('slsk-open-external').classList.add('hidden');
    $('slsk-results').innerHTML = '<div class="radio-dir-empty">Querying Soulseek peers (open queues only)...</div>';
    $('slsk-modal').classList.remove('hidden');

    (async () => {
      try {
        const res = await fetch('/api/slskd-search', {
          method: 'POST',
          headers: userApiHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ query, slskdUrl: base })
        });
        const data = await res.json();
        if (data?.url) {
          $('slsk-open-external').href = data.url;
          $('slsk-open-external').classList.remove('hidden');
        }
        if (!data?.started || !data?.id) {
          $('slsk-modal-sub').textContent = 'Could not auto-search via API — click Open slskd ↗';
          $('slsk-results').innerHTML = `<div class="radio-dir-empty">Copied "${escapeHtml(query)}" to clipboard. Open slskd to paste &amp; search.</div>`;
          return;
        }

        const searchId = data.id;
        let polls = 0;
        const pollResponses = async () => {
          polls += 1;
          try {
            const r = await fetch(`/api/slskd-search/${encodeURIComponent(searchId)}/responses?slskdUrl=${encodeURIComponent(base)}`);
            const payload = await r.json();
            const items = payload.results || [];
            if (items.length) {
              $('slsk-modal-sub').textContent = `${items.length} open-queue matches ready to download`;
              renderSlskResults(items, base);
            } else if (polls >= 6) {
              const total = Number(payload.totalFound || 0);
              $('slsk-modal-sub').textContent = total
                ? `${total} matches found, but all queues are currently busy`
                : 'No open-queue matches found — try simplifying the search above';
              $('slsk-results').innerHTML = `<div class="radio-dir-empty">${
                total
                  ? `${total} files matched, but none have an open queue right now. Try Open slskd ↗ or simplify the search.`
                  : 'No matches found. Try shortening the query above to just the song or artist name.'
              }</div>`;
            }
          } catch {
            // ignore transient poll errors
          }
          if (polls >= 6) {
            clearInterval(state.slskPollTimer);
            state.slskPollTimer = null;
          }
        };

        setTimeout(pollResponses, 1400);
        state.slskPollTimer = setInterval(pollResponses, 1600);
      } catch (err) {
        $('slsk-modal-sub').textContent = 'Search error';
        $('slsk-results').innerHTML = `<div class="radio-dir-empty">Error: ${escapeHtml(err.message)}</div>`;
      }
    })();
  }

  function openInSoulseek(artist, title) {
    const cleanQ = cleanSoulseekQuery(artist, title) || [artist, title].filter(Boolean).join(' ');
    runSlskModalSearch(cleanQ);
  }

  $('slsk-search-btn').addEventListener('click', () => {
    runSlskModalSearch($('slsk-search-input').value);
  });
  $('slsk-search-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSlskModalSearch($('slsk-search-input').value);
    }
  });

  function renderSlskResults(items, base) {
    const out = $('slsk-results');
    out.innerHTML = '';
    items.forEach((item) => {
      const mb = item.size ? `${(item.size / (1024 * 1024)).toFixed(1)} MB` : '';
      const br = item.bitRate ? `${item.bitRate}k` : '';
      const slotLabel = item.hasFreeUploadSlot ? 'Free slot' : `Queue: ${item.queueLength}`;
      const row = document.createElement('div');
      row.className = 'radio-dir-item';
      row.innerHTML = `
        <div class="radio-dir-info">
          <div class="radio-dir-name">${escapeHtml(item.shortName)}</div>
          <div class="radio-dir-meta">${escapeHtml([item.ext, br, mb, slotLabel, item.username].filter(Boolean).join(' • '))}</div>
        </div>
        <button type="button" class="radio-dir-add">Download</button>
      `;
      const btn = row.querySelector('.radio-dir-add');
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Queuing...';
        try {
          const r = await fetch('/api/slskd-download', {
            method: 'POST',
            headers: userApiHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              slskdUrl: base,
              username: item.username,
              filename: item.filename,
              size: item.size
            })
          });
          const res = await r.json();
          if (!r.ok || !res.queued) throw new Error(res.error || 'Download failed');
          state.stats.soulseekDownloads += 1;
          saveStats();
          btn.textContent = 'Downloading ✓';
          showToast(`Downloading ${item.shortName} — Naviffy will auto-sync!`);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Download';
          showToast(`Download error: ${err.message}`);
        }
      });
      out.appendChild(row);
    });
  }

  $('slsk-modal-close').addEventListener('click', () => {
    clearInterval(state.slskPollTimer);
    $('slsk-modal').classList.add('hidden');
  });
  $('slsk-modal').addEventListener('click', (e) => {
    if (e.target.id === 'slsk-modal') {
      clearInterval(state.slskPollTimer);
      $('slsk-modal').classList.add('hidden');
    }
  });

  // --- Live Soulseek Downloads Drawer ---
  function formatBytesShort(bytes) {
    const b = Number(bytes || 0);
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  }

  function formatSpeedShort(bps) {
    const s = Number(bps || 0);
    if (s >= 1024 * 1024) return `${(s / (1024 * 1024)).toFixed(1)} MB/s`;
    if (s >= 1024) return `${Math.round(s / 1024)} KB/s`;
    return '';
  }

  async function refreshSlskdBadge() {
    const badge = $('topbar-dl-badge');
    if (!badge) return;
    try {
      const base = getEffectiveSlskdUrl();
      const r = await fetch(`/api/slskd-downloads?slskdUrl=${encodeURIComponent(base)}`, { headers: userApiHeaders() });
      if (!r.ok) return;
      const data = await r.json();
      const n = Number(data.activeCount || 0);
      badge.textContent = String(n);
      badge.classList.toggle('hidden', n <= 0);
      $('topbar-downloads-btn')?.classList.toggle('has-active', n > 0);
    } catch {
      // ignore transient errors
    }
  }

  function startSlskdBadgePoller() {
    if (state.slskBadgeTimer) clearInterval(state.slskBadgeTimer);
    refreshSlskdBadge();
    state.slskBadgeTimer = setInterval(refreshSlskdBadge, 15000);
  }

  async function refreshSlskdDrawer() {
    const listEl = $('slsk-drawer-list');
    const subEl = $('slsk-drawer-sub');
    if (!listEl) return;
    const base = getEffectiveSlskdUrl();
    try {
      const r = await fetch(`/api/slskd-downloads?slskdUrl=${encodeURIComponent(base)}`, { headers: userApiHeaders() });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Could not load transfers');
      const ssdEl = $('slsk-ssd-meter');
      if (ssdEl && data.storage && data.storage.totalBytes > 0) {
        const gb = (b) => `${(Number(b || 0) / (1024 * 1024 * 1024)).toFixed(0)} GB`;
        const pct = Number(data.storage.usedPct || 0);
        const barColor = pct >= 90 ? '#ef4444' : pct >= 75 ? '#f59e0b' : '#1db954';
        ssdEl.classList.remove('hidden');
        ssdEl.innerHTML = `
          <div class="ssd-meter-top">
            <span>💾 Music SSD Free Space</span>
            <strong>${gb(data.storage.freeBytes)} free</strong> of ${gb(data.storage.totalBytes)} (${pct}% used)
          </div>
          <div class="ssd-meter-track"><div class="ssd-meter-fill" style="width:${pct}%;background:${barColor}"></div></div>
          ${data.slskdAllowed === false ? '<div class="ssd-lock-note">🔒 Soulseek downloads are restricted to allowed users on this server.</div>' : ''}
        `;
      } else if (ssdEl) {
        ssdEl.classList.add('hidden');
      }
      const transfers = data.transfers || [];
      const active = Number(data.activeCount || 0);
      const badge = $('topbar-dl-badge');
      if (badge) {
        badge.textContent = String(active);
        badge.classList.toggle('hidden', active <= 0);
      }
      if (subEl) {
        subEl.textContent = active > 0
          ? `${active} active · ${transfers.length} total in slskd`
          : `${transfers.length} recent transfer${transfers.length === 1 ? '' : 's'} in slskd`;
      }
      if (!transfers.length) {
        listEl.innerHTML = '<div class="radio-dir-empty">No Soulseek downloads yet. Click any song in Recently Heard on Radio or AI Mix to download!</div>';
        return;
      }
      listEl.innerHTML = '';
      transfers.forEach((t) => {
        const row = document.createElement('div');
        row.className = 'slsk-dl-item' + (t.active ? ' is-active' : t.completed ? ' is-completed' : t.failed ? ' is-failed' : '');
        const spd = t.active ? formatSpeedShort(t.averageSpeed) : '';
        const statusText = t.completed
          ? 'Completed ✓'
          : t.failed
            ? 'Failed'
            : t.active
              ? `Downloading ${t.percentComplete}%${spd ? ` · ${spd}` : ''}`
              : t.state || 'Queued';
        row.innerHTML = `
          <div class="slsk-dl-main">
            <div class="slsk-dl-name" title="${escapeHtml(t.filename)}">${escapeHtml(t.shortName)}</div>
            <div class="slsk-dl-meta">${escapeHtml([statusText, formatBytesShort(t.size), t.username].filter(Boolean).join(' • '))}</div>
            ${(t.active || t.queued) ? `<div class="slsk-dl-bar"><div class="slsk-dl-fill" style="width:${Math.max(3, t.percentComplete)}%"></div></div>` : ''}
          </div>
          <div class="slsk-dl-actions">
            ${(t.failed || t.queued) ? '<button type="button" class="slsk-dl-retry-btn" title="Cancel &amp; auto-retry from next best peer">Retry</button>' : ''}
            ${!t.completed ? '<button type="button" class="slsk-dl-cancel-btn" title="Cancel &amp; remove transfer">Cancel</button>' : ''}
          </div>
        `;
        const retryBtn = row.querySelector('.slsk-dl-retry-btn');
        if (retryBtn) {
          retryBtn.addEventListener('click', async () => {
            retryBtn.disabled = true;
            retryBtn.textContent = 'Searching…';
            try {
              const rr = await fetch('/api/slskd-retry', {
                method: 'POST',
                headers: userApiHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ slskdUrl: base, username: t.username, id: t.id, filename: t.filename, shortName: t.shortName })
              });
              const rdata = await rr.json();
              if (rdata.queued) {
                showToast(`Retrying from ${rdata.file?.username || 'next peer'}!`);
              } else {
                showToast(rdata.reason || rdata.error || 'No alternate peer found');
              }
              refreshSlskdDrawer();
            } catch (err) {
              showToast(`Retry failed: ${err.message}`);
              retryBtn.disabled = false;
              retryBtn.textContent = 'Retry';
            }
          });
        }
        const cancelBtn = row.querySelector('.slsk-dl-cancel-btn');
        if (cancelBtn) {
          cancelBtn.addEventListener('click', async () => {
            cancelBtn.disabled = true;
            cancelBtn.textContent = '…';
            try {
              await fetch('/api/slskd-cancel', {
                method: 'POST',
                headers: userApiHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ slskdUrl: base, username: t.username, id: t.id })
              });
              showToast(`Cancelled ${t.shortName}`);
              refreshSlskdDrawer();
            } catch (err) {
              showToast(`Cancel error: ${err.message}`);
              cancelBtn.disabled = false;
              cancelBtn.textContent = 'Cancel';
            }
          });
        }
        listEl.appendChild(row);
      });
    } catch (err) {
      listEl.innerHTML = `<div class="radio-dir-empty">Could not reach slskd: ${escapeHtml(err.message)}</div>`;
    }
  }

  function openSlskdDrawer() {
    $('slsk-drawer-modal')?.classList.remove('hidden');
    refreshSlskdDrawer();
    if (state.slskDrawerTimer) clearInterval(state.slskDrawerTimer);
    state.slskDrawerTimer = setInterval(refreshSlskdDrawer, 2500);
  }

  function closeSlskdDrawer() {
    $('slsk-drawer-modal')?.classList.add('hidden');
    if (state.slskDrawerTimer) {
      clearInterval(state.slskDrawerTimer);
      state.slskDrawerTimer = null;
    }
  }

  $('topbar-downloads-btn')?.addEventListener('click', openSlskdDrawer);
  $('slsk-drawer-close')?.addEventListener('click', closeSlskdDrawer);
  $('slsk-drawer-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'slsk-drawer-modal') closeSlskdDrawer();
  });
  $('slsk-drawer-refresh-btn')?.addEventListener('click', refreshSlskdDrawer);
  $('slsk-drawer-clear-btn')?.addEventListener('click', async () => {
    try {
      await fetch('/api/slskd-clear-completed', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ slskdUrl: getEffectiveSlskdUrl() })
      });
      showToast('Cleared completed downloads');
      refreshSlskdDrawer();
    } catch (err) {
      showToast(`Clear error: ${err.message}`);
    }
  });

  // --- AI Mood / Vibe Playlist Generator ---
  function openAiPlaylistModal() {
    $('ai-playlist-modal')?.classList.remove('hidden');
    setTimeout(() => $('ai-pl-input')?.focus(), 50);
  }

  function closeAiPlaylistModal() {
    $('ai-playlist-modal')?.classList.add('hidden');
  }

  async function getLibraryArtistSample() {
    try {
      const sub = await api('getArtists');
      const indexes = sub?.artists?.index || [];
      const names = [];
      for (const idx of indexes) {
        for (const a of idx.artist || []) {
          if (a?.name) names.push(a.name);
        }
      }
      // Shuffle lightly so Gemini gets variety across the whole library
      for (let i = names.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [names[i], names[j]] = [names[j], names[i]];
      }
      return names.slice(0, 45);
    } catch {
      return [];
    }
  }

  function renderAiPlaylistResults() {
    const out = $('ai-pl-results');
    const pl = state.aiPlaylist;
    if (!out || !pl) return;

    const availableSongs = [];
    const missingTracks = [];
    pl.tracks.forEach((t) => {
      const key = radioHistoryJobKey(t);
      const lib = state.radioLibraryMatches[key];
      if (lib && typeof lib === 'object') availableSongs.push(lib);
      else missingTracks.push(t);
    });

    out.innerHTML = `
      <div class="ai-pl-summary">
        <div>
          <div class="ai-pl-name">${escapeHtml(pl.name)}</div>
          <div class="ai-pl-desc">${escapeHtml(pl.description)}</div>
        </div>
        <div class="ai-pl-bulk-actions">
          <button type="button" id="ai-play-all-btn" class="btn-primary" ${availableSongs.length ? '' : 'disabled'}>▶ Play Available (${availableSongs.length})</button>
          <button type="button" id="ai-save-pl-btn" class="btn-secondary" ${availableSongs.length ? '' : 'disabled'}>+ Save Playlist</button>
          ${missingTracks.length ? `<button type="button" id="ai-dl-missing-btn" class="slsk-auto-btn">⬇ Download Missing (${missingTracks.length})</button>` : ''}
        </div>
      </div>
      <div class="ai-pl-list"></div>
    `;

    out.querySelector('#ai-play-all-btn')?.addEventListener('click', () => {
      if (!availableSongs.length) return;
      playSongList(availableSongs, 0);
      showToast(`Playing "${pl.name}" (${availableSongs.length} tracks)`);
      closeAiPlaylistModal();
    });

    out.querySelector('#ai-save-pl-btn')?.addEventListener('click', async (e) => {
      if (!availableSongs.length) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Saving…';
      try {
        await api('createPlaylist', { name: pl.name, songId: availableSongs.map((s) => s.id) });
        showToast(`Saved "${pl.name}" to Navidrome!`);
        btn.textContent = 'Saved ✓';
        loadPlaylistsSidebar();
      } catch (err) {
        showToast(`Save failed: ${err.message}`);
        btn.disabled = false;
        btn.textContent = '+ Save Playlist';
      }
    });

    out.querySelector('#ai-dl-missing-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = `Queuing ${missingTracks.length}…`;
      for (const t of missingTracks) {
        await autoDownloadRadioTrack({ artist: t.artist, title: t.title, station: pl.name });
        renderAiPlaylistResults();
      }
      refreshSlskdBadge();
      btn.textContent = 'Queued ✓';
    });

    const list = out.querySelector('.ai-pl-list');
    pl.tracks.forEach((t) => {
      const key = radioHistoryJobKey(t);
      const libVal = state.radioLibraryMatches[key];
      const libSong = libVal && typeof libVal === 'object' ? libVal : null;
      const job = state.radioDownloadJobs[key];

      let btnLabel = '⬇ Download';
      let btnClass = 'slsk-auto-btn';
      let btnDisabled = false;
      if (libSong) {
        btnLabel = '▶ Play';
        btnClass += ' is-library';
      } else if (job?.status === 'searching') {
        btnLabel = 'Searching…';
        btnClass += ' is-busy';
        btnDisabled = true;
      } else if (job?.status === 'downloading') {
        btnLabel = `Downloading${job.percent > 0 ? ` ${job.percent}%` : ''}`;
        btnClass += ' is-downloading';
        btnDisabled = true;
      } else if (job?.status === 'scanning') {
        btnLabel = 'Syncing…';
        btnClass += ' is-busy';
        btnDisabled = true;
      } else if (job?.status === 'completed') {
        btnLabel = 'Downloaded ✓';
        btnClass += ' is-done';
        btnDisabled = true;
      } else if (job?.status === 'not_found' || job?.status === 'error') {
        btnLabel = 'Browse';
        btnClass += ' is-warn';
      }

      const row = document.createElement('div');
      row.className = 'ai-pl-row';
      const albJob = state.radioAlbumJobs[key];
      const albLabel = albJob?.status === 'searching' ? 'Finding…' : albJob?.status === 'queued' ? `Album (${albJob.trackCount}) ✓` : '💿 Album';
      const albDisabled = albJob?.status === 'searching' || albJob?.status === 'queued';
      row.innerHTML = `
        <div class="history-meta">
          <div class="history-title">${escapeHtml(t.title)}${libSong ? ' <span class="lib-owned-badge">In Library</span>' : ''}</div>
          <div class="history-sub">${escapeHtml(t.artist)}${t.reason ? ` • ${escapeHtml(t.reason)}` : ''}</div>
        </div>
        <div class="history-actions">
          <button type="button" class="${btnClass} ai-track-btn" ${btnDisabled ? 'disabled' : ''}>${escapeHtml(btnLabel)}</button>
          <button type="button" class="slsk-album-btn ${albJob?.status === 'searching' ? 'is-busy' : albJob?.status === 'queued' ? 'is-done' : ''}" ${albDisabled ? 'disabled' : ''} title="Download full album via Soulseek">${escapeHtml(albLabel)}</button>
          <button type="button" class="tour-pill-btn ai-tour-btn" title="See upcoming tour dates &amp; cities">🎫 Tour</button>
        </div>
      `;
      row.querySelector('.slsk-album-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        autoDownloadFullAlbum({ artist: t.artist, title: t.title });
      });
      row.querySelector('.ai-tour-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openArtistTourDates(t.artist);
      });
      row.querySelector('.ai-track-btn').addEventListener('click', async () => {
        if (libSong) {
          playSongList([libSong], 0);
          showToast(`Playing "${libSong.title}"`);
        } else {
          await autoDownloadRadioTrack({ artist: t.artist, title: t.title, station: pl.name });
          renderAiPlaylistResults();
          refreshSlskdBadge();
        }
      });
      list.appendChild(row);
    });
  }

  async function runAiPlaylistGenerator(promptText) {
    const prompt = String(promptText || '').trim();
    if (!prompt) return;
    const out = $('ai-pl-results');
    const btn = $('ai-pl-submit');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Building…';
    }
    if (out) {
      out.innerHTML = '<div class="radio-dir-empty">Asking Gemini to curate your mix and checking your Navidrome library…</div>';
    }
    try {
      const libraryArtists = await getLibraryArtistSample();
      const r = await fetch('/api/ai-playlist', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prompt, count: 15, libraryArtists })
      });
      const data = await r.json();
      if (!r.ok || !data.tracks) throw new Error(data.error || 'Could not generate playlist');
      state.aiPlaylist = data;
      renderAiPlaylistResults();
      await Promise.all(data.tracks.map((t) => findSongInNavidrome(t.artist, t.title)));
      renderAiPlaylistResults();
    } catch (err) {
      if (out) out.innerHTML = `<div class="radio-dir-empty">AI Mix error: ${escapeHtml(err.message)}</div>`;
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Generate';
      }
    }
  }

  $('topbar-ai-btn')?.addEventListener('click', openAiPlaylistModal);
  $('ai-pl-close')?.addEventListener('click', closeAiPlaylistModal);
  $('ai-playlist-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'ai-playlist-modal') closeAiPlaylistModal();
  });
  $('ai-pl-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    runAiPlaylistGenerator($('ai-pl-input')?.value);
  });
  document.querySelectorAll('.ai-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const p = chip.getAttribute('data-prompt') || '';
      if ($('ai-pl-input')) $('ai-pl-input').value = p;
      runAiPlaylistGenerator(p);
    });
  });


  async function fetchRadioTrackArtwork(stationId, artist, title) {
    if (!title) return;
    try {
      const params = new URLSearchParams();
      if (artist) params.set('artist', artist);
      params.set('title', title);
      const data = await fetch(`/api/track-artwork?${params.toString()}`).then((r) => r.json());
      if (
        state.currentItem?.type === 'radio' &&
        String(state.currentItem.id) === String(stationId) &&
        state.radioNowPlaying?.title === title
      ) {
        state.radioNowPlaying.artworkUrl = data.artworkUrl || null;
        if (data.album) state.radioNowPlaying.album = data.album;
        updatePlayerUI();
        updateMediaSession();
      }
    } catch {
      // ignore artwork lookup errors
    }
  }

  async function fetchRadioNowPlaying(station) {
    if (!station || state.currentItem?.type !== 'radio' || state.currentItem.id !== station.id) return;
    try {
      const res = await fetch(`/api/radio-metadata?url=${encodeURIComponent(station.streamUrl)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (state.currentItem?.type !== 'radio' || state.currentItem.id !== station.id) return;

      const prevRaw = state.radioNowPlaying?.raw || '';
      const nextRaw = data.raw || data.title || '';
      if (nextRaw && nextRaw !== prevRaw) {
        state.radioNowPlaying = {
          title: data.title || nextRaw,
          artist: data.artist || null,
          raw: nextRaw,
          artworkUrl: null,
          album: null
        };
        recordRadioTrack(state.radioNowPlaying, station.name);
        updatePlayerUI();
        updateMediaSession();
        fetchRadioTrackArtwork(station.id, state.radioNowPlaying.artist, state.radioNowPlaying.title);
      }
    } catch {
      // ignore transient metadata errors
    }
  }

  function startRadioMetadataPolling(station) {
    stopRadioMetadataPolling();
    state.radioNowPlaying = null;
    const sec = Number(state.settings?.radioMetaIntervalSec ?? 12);
    if (!sec || sec <= 0) return;
    fetchRadioNowPlaying(station);
    state.radioMetaTimer = setInterval(() => {
      if (!audio.paused && state.currentItem?.type === 'radio' && state.currentItem.id === station.id) {
        fetchRadioNowPlaying(station);
      }
    }, sec * 1000);
  }

  function stopPlayback() {
    stopRadioMetadataPolling();
    state.radioNowPlaying = null;
    destroyHls();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    state.isPlaying = false;
    state.currentItem = null;
    updatePlayerUI();
  }

  function playSongList(songs, startIndex = 0) {
    if (!songs || !songs.length) return;
    state.queue = songs.slice();
    state.queueIndex = startIndex;
    playSongAt(startIndex);
  }

  function playSongAt(index) {
    if (index < 0 || index >= state.queue.length) return;
    stopRadioMetadataPolling();
    state.radioNowPlaying = null;
    state.queueIndex = index;
    const song = state.queue[index];
    state.currentItem = { type: 'song', ...song };

    destroyHls();
    audio.playbackRate = 1;
    audio.src = song.directUrl ? song.directUrl : songStreamUrl(song.id);
    audio.play().catch((err) => showToast(`Playback error: ${err.message}`));
    updatePlayerUI();
    updateMediaSession();
  }

  function applyEffectiveVolume() {
    const master = parseFloat($('volume-bar').value) || 0.9;
    if (state.currentItem?.type === 'radio') {
      const pref = getStationPref(state.currentItem.id);
      const trim = Math.max(0.3, Math.min(1, Number(pref.volumeTrim || 100) / 100));
      audio.volume = Math.max(0, Math.min(1, master * trim));
    } else {
      audio.volume = master;
    }
  }

  function startHlsPlayback(rawUrl, station) {
    // Route HLS manifests & segments through Pi proxy so CORS-restricted stations (e.g. Amperwave, iHeart) play cleanly
    const proxiedUrl = `/api/radio-proxy?url=${encodeURIComponent(rawUrl)}`;
    if (audio.canPlayType('application/vnd.apple.mpegurl')) {
      audio.src = proxiedUrl;
      audio.play().catch((err) => showToast(`Stream error: ${err.message}`));
    } else if (window.Hls && window.Hls.isSupported()) {
      state.hls = new window.Hls({ backBufferLength: 90, liveSyncDurationCount: 3 });
      state.hls.loadSource(proxiedUrl);
      state.hls.attachMedia(audio);
      state.hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        audio.play().catch((err) => showToast(`Stream error: ${err.message}`));
      });
      state.hls.on(window.Hls.Events.FRAG_PARSING_METADATA, (_, data) => {
        try {
          let title = null;
          let artist = null;
          for (const sample of data.samples || []) {
            const str = new TextDecoder('utf-8', { fatal: false }).decode(sample.data || new Uint8Array());
            const tMatch = str.match(/TIT2.{0,8}?([A-Za-z0-9][^\x00]{1,120})/);
            const aMatch = str.match(/TPE1.{0,8}?([A-Za-z0-9][^\x00]{1,120})/);
            if (tMatch) title = tMatch[1].trim();
            if (aMatch) artist = aMatch[1].trim();
          }
          if (title) {
            const raw = artist ? `${artist} - ${title}` : title;
            if (state.radioNowPlaying?.raw !== raw) {
              state.radioNowPlaying = { title, artist, raw, artworkUrl: null, album: null };
              recordRadioTrack(state.radioNowPlaying, station.name);
              updatePlayerUI();
              updateMediaSession();
              fetchRadioTrackArtwork(station.id, artist, title);
            }
          }
        } catch {
          // ignore ID3 parse errors
        }
      });
      state.hls.on(window.Hls.Events.ERROR, (_, data) => {
        if (data.fatal) showToast('Could not load HLS radio stream');
      });
    } else {
      showToast('HLS streams are not supported in this browser');
    }
  }

  function playRadioStation(station, overridePref = null) {
    clearTimeout(state.reconnectTimer);
    state.currentItem = { type: 'radio', ...station };
    state.radioNowPlaying = null;
    if (station.id && !String(station.id).startsWith('preview-')) {
      recordRecentRadio(station.id);
    }
    destroyHls();
    audio.playbackRate = 1;
    applyEffectiveVolume();

    const pref = overridePref || getStationPref(station.id);
    const rawUrl = station.streamUrl;
    const isM3u8 = /\.m3u8(\?|$)/i.test(rawUrl);
    const mode = pref.mode || 'auto';

    if (mode === 'hls' || (mode === 'auto' && isM3u8)) {
      startHlsPlayback(rawUrl, station);
    } else if (mode === 'direct') {
      audio.src = rawUrl;
      audio.play().catch((err) => showToast(`Direct stream error: ${err.message}`));
    } else {
      // Proxy through Pi server (auto-unwraps .pls/.m3u & avoids CORS/mixed-content blocks)
      audio.src = `/api/radio-proxy?url=${encodeURIComponent(rawUrl)}`;
      audio.play().catch(async (err) => {
        if (mode === 'auto' && state.currentItem?.id === station.id) {
          // Auto-probe fallback: if upstream is actually HLS or prefers direct, retry seamlessly
          try {
            const probe = await fetch(`/api/radio-probe?url=${encodeURIComponent(rawUrl)}`).then((r) => r.json());
            if (state.currentItem?.id !== station.id) return;
            if (probe.isHls) {
              startHlsPlayback(probe.finalUrl || rawUrl, station);
              return;
            }
          } catch {
            // fall through
          }
        }
        showToast(`Stream error: ${err.message}`);
      });
    }

    updatePlayerUI();
    updateMediaSession();

    const metaMode = pref.metadataMode || 'global';
    if (metaMode === 'off') {
      stopRadioMetadataPolling();
    } else if (metaMode === 'on') {
      stopRadioMetadataPolling();
      fetchRadioNowPlaying(station);
      state.radioMetaTimer = setInterval(() => {
        if (!audio.paused && state.currentItem?.type === 'radio' && state.currentItem.id === station.id) {
          fetchRadioNowPlaying(station);
        }
      }, Math.max(10, Number(state.settings?.radioMetaIntervalSec || 12)) * 1000);
    } else {
      startRadioMetadataPolling(station);
    }
  }

  function togglePlayPause() {
    if (!state.currentItem) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }

  function playNext() {
    if (state.currentItem?.type === 'podcast') {
      const fwd = Number(state.settings?.podcastSkipFwd || 30);
      if (Number.isFinite(audio.currentTime)) {
        audio.currentTime = Math.min(audio.duration || audio.currentTime + fwd, audio.currentTime + fwd);
        showToast(`+${fwd}s`);
      }
      return;
    }
    if (!state.queue.length || state.currentItem?.type === 'radio') return;
    if (state.repeat) {
      playSongAt(state.queueIndex);
      return;
    }
    if (state.shuffle && state.queue.length > 1) {
      let nextIdx = state.queueIndex;
      while (nextIdx === state.queueIndex) {
        nextIdx = Math.floor(Math.random() * state.queue.length);
      }
      playSongAt(nextIdx);
      return;
    }
    if (state.queueIndex + 1 < state.queue.length) {
      playSongAt(state.queueIndex + 1);
    } else if (state.settings?.autoDj) {
      extendQueueWithAutoDj();
    }
  }

  let autoDjFetching = false;
  async function extendQueueWithAutoDj() {
    if (autoDjFetching) return;
    const cur = state.currentItem?.type === 'song' ? state.currentItem : state.queue[state.queueIndex];
    if (!cur?.id) return;
    autoDjFetching = true;
    try {
      let candidates = [];
      try {
        const sim = await api('getSimilarSongs2', { id: cur.id, count: 14 });
        candidates = sim?.similarSongs2?.song || [];
      } catch {}
      if (candidates.length < 4 && cur.genre) {
        try {
          const rndG = await api('getRandomSongs', { size: 12, genre: cur.genre });
          candidates = candidates.concat(rndG?.randomSongs?.song || []);
        } catch {}
      }
      if (candidates.length < 4) {
        try {
          const rnd = await api('getRandomSongs', { size: 12 });
          candidates = candidates.concat(rnd?.randomSongs?.song || []);
        } catch {}
      }
      const existingIds = new Set(state.queue.map((s) => s.id));
      const fresh = [];
      for (const s of candidates) {
        if (!s?.id || existingIds.has(s.id)) continue;
        existingIds.add(s.id);
        fresh.push(s);
        if (fresh.length >= 10) break;
      }
      if (fresh.length) {
        const nextIdx = state.queue.length;
        state.queue = state.queue.concat(fresh);
        playSongAt(nextIdx);
        showToast(`∞ Auto-DJ added ${fresh.length} matching tracks`);
        if (state.view === 'queue') renderQueue();
      }
    } catch {
      // ignore
    } finally {
      autoDjFetching = false;
    }
  }

  function playPrev() {
    if (state.currentItem?.type === 'podcast') {
      const back = Number(state.settings?.podcastSkipBack || 15);
      if (Number.isFinite(audio.currentTime)) {
        audio.currentTime = Math.max(0, audio.currentTime - back);
        showToast(`-${back}s`);
      }
      return;
    }
    if (!state.queue.length || state.currentItem?.type === 'radio') return;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    if (state.queueIndex > 0) {
      playSongAt(state.queueIndex - 1);
    }
  }

  async function toggleStarCurrent() {
    if (!state.currentItem || state.currentItem.type !== 'song') return;
    const isStarred = Boolean(state.currentItem.starred);
    try {
      await api(isStarred ? 'unstar' : 'star', { id: state.currentItem.id });
      state.currentItem.starred = isStarred ? null : new Date().toISOString();
      if (state.queue[state.queueIndex]) {
        state.queue[state.queueIndex].starred = state.currentItem.starred;
      }
      updatePlayerUI();
      showToast(isStarred ? 'Removed from Favorites' : 'Saved to Favorites');
    } catch {
      showToast('Could not update favorite');
    }
  }

  function isCurrentItemAudiobook(item = state.currentItem) {
    return Boolean(item && (item.absItemId || String(item.showId || '').startsWith('lv-')));
  }

  function updatePlayerUI() {
    const item = state.currentItem;
    const isRadio = item?.type === 'radio';
    const isPodcast = item?.type === 'podcast';
    const isBook = isCurrentItemAudiobook(item);
    const playing = !audio.paused && Boolean(item);
    state.isPlaying = playing;

    // Icons
    $('icon-play').classList.toggle('hidden', playing);
    $('icon-pause').classList.toggle('hidden', !playing);
    $('np-icon-play').classList.toggle('hidden', playing);
    $('np-icon-pause').classList.toggle('hidden', !playing);

    if (!item) {
      $('player-bar').classList.remove('is-live');
      $('player-live-pill').classList.add('hidden');
      $('player-rewind-btn')?.classList.add('hidden');
      $('player-golive-btn')?.classList.add('hidden');
      $('player-id-btn')?.classList.add('hidden');
      $('player-slsk-btn').classList.add('hidden');
      $('player-album-btn')?.classList.add('hidden');
      $('np-album-btn')?.classList.add('hidden');
      $('player-tour-btn')?.classList.add('hidden');
      $('np-tour-btn')?.classList.add('hidden');
      $('player-song-radio-btn')?.classList.add('hidden');
      $('np-song-radio-btn')?.classList.add('hidden');
      $('player-video-btn')?.classList.add('hidden');
      $('np-video-btn')?.classList.add('hidden');
      $('player-bio-btn')?.classList.add('hidden');
      $('np-bio-btn')?.classList.add('hidden');
      $('np-radio-bar')?.classList.add('hidden');
      $('player-speed-btn').classList.add('hidden');
      $('np-speed-btn').classList.add('hidden');
      $('np-bookmark-btn')?.classList.add('hidden');
      $('player-title').textContent = 'Not Playing';
      $('player-subtitle').textContent = 'Select a song, podcast, or radio station';
      $('player-art').classList.add('hidden');
      $('player-art-placeholder').classList.remove('hidden');
      $('player-star-btn').classList.add('hidden');
      $('np-star-btn').classList.add('hidden');
      syncActiveRadioCards();
      return;
    }

    const radioMeta = isRadio ? state.radioNowPlaying : null;
    const title = isRadio ? (radioMeta?.title || item.name) : item.title;
    const subtitle = isRadio
      ? radioMeta?.artist
        ? `${radioMeta.artist} • ${item.name}`
        : radioMeta?.title
          ? item.name
          : playing
            ? 'PLAYING LIVE'
            : 'LIVE RADIO (PAUSED)'
      : isPodcast
        ? `${item.showTitle || (isBook ? 'Audiobook' : 'Podcast')}`
        : `${item.artist || 'Unknown Artist'}${item.album ? ' • ' + item.album : ''}`;

    $('player-bar').classList.toggle('is-live', isRadio && playing);
    $('player-live-pill').classList.toggle('hidden', !(isRadio && playing));
    $('player-rewind-btn')?.classList.toggle('hidden', !isRadio);
    $('player-id-btn')?.classList.toggle('hidden', !isRadio);
    $('player-slsk-btn').classList.toggle('hidden', !(isRadio && radioMeta?.title));
    $('np-radio-bar')?.classList.toggle('hidden', !isRadio);
    $('np-slsk-btn')?.classList.toggle('hidden', !(isRadio && radioMeta?.title));
    updateNowPlayingAlbumBtns(isRadio, radioMeta);
    updateNowPlayingTourBtns(isRadio, radioMeta);
    updateNowPlayingOfflineBtn();
    updateRadioTimeshiftUI();
    $('player-speed-btn').classList.toggle('hidden', !isPodcast);
    $('np-speed-btn').classList.toggle('hidden', !isPodcast);
    $('np-bookmark-btn')?.classList.toggle('hidden', !isBook);
    if (isPodcast) {
      const spd = `${Number(state.podcastSpeed || 1)}x`;
      $('player-speed-btn').textContent = spd;
      $('np-speed-btn').textContent = spd;
    }
    $('player-title').textContent = title;
    $('player-subtitle').textContent = subtitle;
    $('np-title').textContent = title;
    $('np-subtitle').textContent = isRadio && radioMeta?.artist ? radioMeta.artist : subtitle;
    $('np-context').textContent = isRadio
      ? `${playing ? '● LIVE' : 'LIVE RADIO'} • ${item.name.toUpperCase()}`
      : isBook
        ? `AUDIOBOOK • ${(item.showTitle || '').toUpperCase()}`
        : isPodcast
          ? `PODCAST • ${(item.showTitle || '').toUpperCase()}`
          : (item.album || 'NOW PLAYING').toUpperCase();

    syncVoiceBoostForPlayback();

    const art = isRadio
      ? (radioMeta?.artworkUrl || item.artworkUrl || '')
      : isPodcast
        ? (item.artworkUrl || '')
        : (item.artworkUrl || (item.coverArt ? coverUrl(item.coverArt, 500) : ''));
    if (art) {
      $('player-art').src = art;
      $('player-art').classList.remove('hidden');
      $('player-art-placeholder').classList.add('hidden');
      $('np-art').src = art;
      $('np-art').classList.remove('hidden');
      $('np-art-placeholder').classList.add('hidden');
      updateAmbientColorFromArt(art, title);
    } else {
      $('player-art').classList.add('hidden');
      $('player-art-placeholder').classList.remove('hidden');
      $('np-art').classList.add('hidden');
      $('np-art-placeholder').classList.remove('hidden');
      applyFallbackAmbientColor(title || item.name || '');
    }

    syncVisualizerState();

    const showStar = !isRadio && !isPodcast && !item.directUrl;
    $('player-star-btn').classList.toggle('hidden', !showStar);
    $('np-star-btn').classList.toggle('hidden', !showStar);
    $('player-star-btn').classList.toggle('starred', Boolean(item.starred));
    $('np-star-btn').classList.toggle('starred', Boolean(item.starred));

    // Hide seek bar for live radio
    $('desktop-progress-row').style.visibility = isRadio ? 'hidden' : 'visible';
    $('np-progress-wrap').style.visibility = isRadio ? 'hidden' : 'visible';

    syncActiveRadioCards();
    updateDrivingUI();
    if (state.lyricsOpen) loadCurrentLyrics();
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator) || !state.currentItem) return;
    const item = state.currentItem;
    const isRadio = item.type === 'radio';
    const isPodcast = item.type === 'podcast';
    const radioMeta = isRadio ? state.radioNowPlaying : null;
    const art = isRadio
      ? (radioMeta?.artworkUrl || item.artworkUrl || '/icon.svg')
      : isPodcast
        ? (item.artworkUrl || '/icon.svg')
        : (item.artworkUrl || (item.coverArt ? coverUrl(item.coverArt, 512) : '/icon.svg'));

    navigator.mediaSession.metadata = new MediaMetadata({
      title: isRadio ? (radioMeta?.title || item.name) : item.title,
      artist: isRadio ? (radioMeta?.artist || 'Live Radio') : isPodcast ? (item.showTitle || 'Podcast') : item.artist || 'Unknown Artist',
      album: isRadio ? (radioMeta?.album || item.name) : isPodcast ? 'Naviffy Podcasts' : item.album || '',
      artwork: [{ src: art, sizes: '512x512', type: 'image/png' }]
    });

    navigator.mediaSession.setActionHandler('play', () => audio.play());
    navigator.mediaSession.setActionHandler('pause', () => audio.pause());
    navigator.mediaSession.setActionHandler('previoustrack', playPrev);
    navigator.mediaSession.setActionHandler('nexttrack', playNext);
    try {
      navigator.mediaSession.setActionHandler('seekbackward', isPodcast ? playPrev : null);
      navigator.mediaSession.setActionHandler('seekforward', isPodcast ? playNext : null);
    } catch {
      // ignore unsupported handlers
    }
  }

  // Audio events
  audio.addEventListener('play', updatePlayerUI);
  audio.addEventListener('pause', () => {
    updatePlayerUI();
    if (state.currentItem?.type === 'podcast') syncCurrentPodcastProgress(false);
  });
  // --- Smooth Track Crossfade (Library Songs Only) ---
  let crossfadeFadeInTimer = null;
  let crossfadeActiveOut = false;

  function getUserTargetVolume() {
    return Math.max(0.05, Math.min(1, parseFloat($('volume-bar')?.value) || 0.9));
  }

  audio.addEventListener('timeupdate', () => {
    const cf = Number(state.settings?.crossfadeSec || 0);
    if (!cf || cf <= 0) return;
    if (state.currentItem?.type !== 'song') return;
    if (sleepTimerState?.mode === 'timed' && (sleepTimerState.endTs - Date.now()) <= 11000) return;
    if (!audio.duration || !Number.isFinite(audio.duration) || audio.duration < cf * 2 + 4) return;
    const rem = audio.duration - audio.currentTime;
    if (rem > 0.15 && rem <= cf) {
      crossfadeActiveOut = true;
      const baseVol = getUserTargetVolume();
      audio.volume = Math.max(0.02, baseVol * (rem / cf));
    } else if (crossfadeActiveOut && rem > cf) {
      crossfadeActiveOut = false;
      audio.volume = getUserTargetVolume();
    }
  });

  audio.addEventListener('play', () => {
    const cf = Number(state.settings?.crossfadeSec || 0);
    if (!cf || cf <= 0 || state.currentItem?.type !== 'song') {
      if (crossfadeActiveOut) {
        crossfadeActiveOut = false;
        audio.volume = getUserTargetVolume();
      }
      return;
    }
    if (audio.currentTime > 1.5) return;
    crossfadeActiveOut = false;
    if (crossfadeFadeInTimer) clearInterval(crossfadeFadeInTimer);
    const targetVol = getUserTargetVolume();
    const fadeMs = Math.min(cf, 3) * 1000;
    const startTs = Date.now();
    audio.volume = Math.min(targetVol, 0.04);
    crossfadeFadeInTimer = setInterval(() => {
      const elapsed = Date.now() - startTs;
      if (elapsed >= fadeMs || audio.paused) {
        clearInterval(crossfadeFadeInTimer);
        crossfadeFadeInTimer = null;
        if (!audio.paused) audio.volume = targetVol;
        return;
      }
      audio.volume = Math.max(0.04, targetVol * (elapsed / fadeMs));
    }, 60);
  });

  audio.addEventListener('ended', () => {
    if (state.currentItem?.type === 'podcast') {
      if (state.currentItem.absItemId) {
        const dur = audio.duration || state.currentItem.duration || 0;
        syncAbsBookProgress(state.currentItem, dur, dur, true);
        showToast('Audiobook track finished');
        return;
      }
      syncCurrentPodcastProgress(true);
      if (state.podcastQueue.length > 0) {
        playNextPodcastFromQueue();
        return;
      }
      showToast('Episode finished');
      return;
    }
    playNext();
  });
  audio.addEventListener('timeupdate', () => {
    if (state.currentItem?.type === 'radio') {
      updateRadioTimeshiftUI();
      return;
    }
    const dur = audio.duration || state.currentItem?.duration || 0;
    const cur = audio.currentTime || 0;
    const pct = dur ? (cur / dur) * 100 : 0;
    $('seek-bar').value = pct;
    $('np-seek-bar').value = pct;
    $('time-current').textContent = formatTime(cur);
    $('time-total').textContent = formatTime(dur);
    $('np-time-current').textContent = formatTime(cur);
    $('np-time-total').textContent = formatTime(dur);
    highlightSyncedLyric(cur);
    if (state.currentItem?.type === 'podcast' && Date.now() - state.lastPodSyncAt > 10000) {
      const done = dur > 0 && cur / dur >= 0.95;
      if (state.currentItem.absItemId) {
        syncAbsBookProgress(state.currentItem, cur, dur, done);
      } else {
        syncCurrentPodcastProgress(done);
      }
    }
  });

  // Player controls
  $('btn-play').addEventListener('click', (e) => { e.stopPropagation(); togglePlayPause(); });
  $('np-play').addEventListener('click', togglePlayPause);
  $('btn-next').addEventListener('click', playNext);
  $('np-next').addEventListener('click', playNext);
  $('btn-prev').addEventListener('click', playPrev);
  $('np-prev').addEventListener('click', playPrev);
  $('player-star-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleStarCurrent(); });
  $('np-star-btn').addEventListener('click', toggleStarCurrent);
  function handleLiveRadioTrackAction() {
    const meta = state.radioNowPlaying;
    if (!meta?.title) return;
    const key = radioHistoryJobKey(meta);
    const libSong = state.radioLibraryMatches[key];
    if (libSong && typeof libSong === 'object') {
      playSongList([libSong], 0);
      showToast(`Playing "${libSong.title}" from your library`);
      return;
    }
    openInSoulseek(meta.artist, meta.title);
  }
  $('player-slsk-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    handleLiveRadioTrackAction();
  });
  $('np-slsk-btn')?.addEventListener('click', () => {
    handleLiveRadioTrackAction();
  });
  function updateNowPlayingAlbumBtns(isRadio, radioMeta) {
    const show = Boolean(isRadio && radioMeta?.title);
    const key = show ? radioHistoryJobKey(radioMeta) : '';
    const job = key ? state.radioAlbumJobs[key] : null;
    const label = job?.status === 'searching' ? 'Finding…' : job?.status === 'queued' ? `Album (${job.trackCount}) ✓` : '💿 Album';
    const disabled = job?.status === 'searching' || job?.status === 'queued';
    [$('player-album-btn'), $('np-album-btn')].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle('hidden', !show);
      btn.textContent = label;
      btn.disabled = disabled;
      btn.classList.toggle('is-busy', job?.status === 'searching');
      btn.classList.toggle('is-done', job?.status === 'queued');
    });
  }

  $('player-album-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.radioNowPlaying?.title) {
      autoDownloadFullAlbum(state.radioNowPlaying);
    }
  });
  $('np-album-btn')?.addEventListener('click', () => {
    if (state.radioNowPlaying?.title) {
      autoDownloadFullAlbum(state.radioNowPlaying);
    }
  });

  // --- Live Artist Tour Dates & Cities Modal (SeatGeek) ---
  function getCurrentPlayingArtist() {
    if (state.currentItem?.type === 'radio') {
      return String(state.radioNowPlaying?.artist || '').trim();
    }
    if (state.currentItem?.type === 'song') {
      return String(state.currentItem.artist || '').trim();
    }
    return '';
  }

  // --- Start Song Radio (AI Mix seeded from any track) ---
  function startSongRadio(song) {
    if (!song || !song.title) return;
    const label = song.artist ? `${song.title} by ${song.artist}` : song.title;
    const prompt = `Song Radio based on "${label}" — matching mood, era, and energy`;
    openAiPlaylistModal();
    if ($('ai-pl-input')) $('ai-pl-input').value = prompt;
    runAiPlaylistGenerator(prompt);
  }

  $('player-song-radio-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.currentItem?.type === 'song') startSongRadio(state.currentItem);
  });
  $('np-song-radio-btn')?.addEventListener('click', () => {
    if (state.currentItem?.type === 'song') startSongRadio(state.currentItem);
  });

  // --- 1-Click Watch Live / Music Video on YouTube ---
  function openCurrentTrackVideo() {
    let artist = '';
    let title = '';
    if (state.currentItem?.type === 'radio' && state.radioNowPlaying?.title) {
      artist = state.radioNowPlaying.artist || '';
      title = state.radioNowPlaying.title || '';
    } else if (state.currentItem?.type === 'song' && state.currentItem?.title) {
      artist = state.currentItem.artist || '';
      title = state.currentItem.title || '';
    }
    if (!title) return;
    if (!audio.paused) audio.pause();
    const q = [artist, title].filter(Boolean).join(' ').trim();
    window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, '_blank', 'noopener');
  }
  $('player-video-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openCurrentTrackVideo();
  });
  $('np-video-btn')?.addEventListener('click', () => {
    openCurrentTrackVideo();
  });

  // --- Live Top-Song Ranking Pill & Band Bio Modal ---
  let lastRankLookupKey = '';
  const clientArtistInfoCache = new Map();

  function getCurrentArtistAndTitle() {
    if (state.currentItem?.type === 'radio' && state.radioNowPlaying?.title) {
      return { artist: String(state.radioNowPlaying.artist || '').trim(), title: String(state.radioNowPlaying.title || '').trim() };
    }
    if (state.currentItem?.type === 'song' && state.currentItem?.title) {
      return { artist: String(state.currentItem.artist || '').trim(), title: String(state.currentItem.title || '').trim() };
    }
    return { artist: '', title: '' };
  }

  function setBioRankPillLabel(show, text, isRanked = false) {
    [$('player-bio-btn'), $('np-bio-btn')].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle('hidden', !show);
      if (show) {
        btn.textContent = text;
        btn.classList.toggle('is-ranked', Boolean(isRanked));
      }
    });
  }

  async function updateNowPlayingRankBadge(isRadio, radioMeta) {
    const artist = isRadio ? String(radioMeta?.artist || '').trim() : (state.currentItem?.type === 'song' ? String(state.currentItem.artist || '').trim() : '');
    const title = isRadio ? String(radioMeta?.title || '').trim() : (state.currentItem?.type === 'song' ? String(state.currentItem.title || '').trim() : '');
    if (!artist || artist.toLowerCase() === 'unknown artist') {
      lastRankLookupKey = '';
      setBioRankPillLabel(false, '🧠 Bio', false);
      return;
    }
    const key = `${artist.toLowerCase()}||${title.toLowerCase()}`;
    if (clientArtistInfoCache.has(key)) {
      const cached = clientArtistInfoCache.get(key);
      const label = cached.songRank ? `🏆 #${cached.songRank} Top Song` : '🧠 Band Bio';
      setBioRankPillLabel(true, label, Boolean(cached.songRank));
      return;
    }
    if (lastRankLookupKey === key) return;
    lastRankLookupKey = key;
    setBioRankPillLabel(true, '🧠 Band Bio', false);
    try {
      const r = await fetch(`/api/artist-info?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`, { headers: userApiHeaders() });
      if (!r.ok) return;
      const data = await r.json();
      clientArtistInfoCache.set(key, data);
      const cur = getCurrentArtistAndTitle();
      if (`${cur.artist.toLowerCase()}||${cur.title.toLowerCase()}` !== key) return;
      const label = data.songRank ? `🏆 #${data.songRank} Top Song` : '🧠 Band Bio';
      setBioRankPillLabel(true, label, Boolean(data.songRank));
    } catch {
      // keep default Band Bio pill
    }
  }

  async function openBandBioModal(artistName, currentTitle = '') {
    const cleanArtist = String(artistName || '').trim();
    if (!cleanArtist) return;
    const modal = $('artist-bio-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    if ($('bio-modal-title')) $('bio-modal-title').textContent = cleanArtist;
    if ($('bio-modal-sub')) $('bio-modal-sub').textContent = 'Loading biography & top songs…';
    if ($('bio-modal-body')) $('bio-modal-body').innerHTML = `<div class="radio-dir-empty">Fetching biography and top songs for ${escapeHtml(cleanArtist)}…</div>`;

    try {
      const cacheKey = `${cleanArtist.toLowerCase()}||${String(currentTitle || '').toLowerCase()}`;
      let data = clientArtistInfoCache.get(cacheKey);
      if (!data) {
        const r = await fetch(`/api/artist-info?artist=${encodeURIComponent(cleanArtist)}&title=${encodeURIComponent(currentTitle || '')}`, { headers: userApiHeaders() });
        data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Could not load band info');
        clientArtistInfoCache.set(cacheKey, data);
      }

      const displayName = data.artist || cleanArtist;
      if ($('bio-modal-title')) $('bio-modal-title').textContent = displayName;
      if ($('bio-modal-sub')) {
        $('bio-modal-sub').textContent = data.description || 'Artist biography & most popular tracks';
      }

      const rankBanner = data.queryTitle
        ? data.songRank
          ? `<div class="bio-rank-banner">🏆 <strong>"${escapeHtml(data.queryTitle)}"</strong> is ranked <strong>#${data.songRank}</strong> in ${escapeHtml(displayName)}'s Top ${data.totalRanked} songs!</div>`
          : `<div class="bio-rank-banner is-deep">💎 <strong>"${escapeHtml(data.queryTitle)}"</strong> is a deep cut (outside ${escapeHtml(displayName)}'s Top ${data.totalRanked || 25} hits).</div>`
        : '';

      const heroHtml = `
        <div class="bio-hero">
          ${data.image ? `<img class="bio-hero-img" src="${escapeHtml(data.image)}" alt="" />` : ''}
          <div style="min-width:0;flex:1">
            <div class="bio-text">${escapeHtml(data.bio || 'No biography available on Wikipedia for this artist.')}</div>
            <div class="bio-quick-links">
              <button type="button" id="bio-open-tour" class="tour-pill-btn">🎫 Tour Dates</button>
              <button type="button" id="bio-open-concerts" class="btn-secondary" style="padding:5px 10px;font-size:12px">🎸 Archive Concerts</button>
              <button type="button" id="bio-open-aimix" class="song-radio-pill" style="padding:5px 10px;font-size:12px">✨ Artist AI Mix</button>
              ${data.wikiUrl ? `<a class="btn-ghost-sm" href="${escapeHtml(data.wikiUrl)}" target="_blank" rel="noopener">Wikipedia ↗</a>` : ''}
            </div>
          </div>
        </div>
      `;

      const topSongs = Array.isArray(data.topSongs) ? data.topSongs.slice(0, 15) : [];
      const songsHtml = topSongs.length
        ? `<div class="bio-songs-hdr">Top Songs by ${escapeHtml(displayName)}</div>
           <div class="bio-songs-list">
             ${topSongs.map((s) => {
               const isCur = data.songRank && s.rank === data.songRank;
               return `
                 <div class="bio-song-row${isCur ? ' is-current' : ''}">
                   <div class="bio-song-rank">#${s.rank}</div>
                   <div class="history-meta">
                     <div class="history-title">${escapeHtml(s.title)}${isCur ? ' <span class="bio-now-tag">Now Playing</span>' : ''}</div>
                     <div class="history-sub">${escapeHtml([s.album, s.year].filter(Boolean).join(' • '))}</div>
                   </div>
                   <div class="history-actions">
                     ${s.previewUrl ? `<button type="button" class="band-listen-btn bio-prev-btn" data-prev="${escapeHtml(s.previewUrl)}" data-title="${escapeHtml(s.title)}" data-artist="${escapeHtml(s.artist)}">▶ 30s</button>` : ''}
                     <button type="button" class="slsk-auto-btn bio-dl-btn" data-title="${escapeHtml(s.title)}" data-artist="${escapeHtml(s.artist)}">⬇ Get</button>
                   </div>
                 </div>
               `;
             }).join('')}
           </div>`
        : '<div class="radio-dir-empty">No top tracks found for this artist.</div>';

      const body = $('bio-modal-body');
      body.innerHTML = rankBanner + heroHtml + songsHtml;

      $('bio-open-tour')?.addEventListener('click', () => {
        modal.classList.add('hidden');
        openArtistTourDates(displayName);
      });
      $('bio-open-concerts')?.addEventListener('click', () => {
        modal.classList.add('hidden');
        state.concertQuery = displayName;
        navigate('concerts');
      });
      $('bio-open-aimix')?.addEventListener('click', () => {
        modal.classList.add('hidden');
        openAiPlaylistModal();
        const p = `Best of ${displayName} and similar artists`;
        if ($('ai-pl-input')) $('ai-pl-input').value = p;
        runAiPlaylistGenerator(p);
      });

      body.querySelectorAll('.bio-prev-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const url = btn.getAttribute('data-prev');
          const t = btn.getAttribute('data-title');
          const a = btn.getAttribute('data-artist');
          if (!url) return;
          if (!audio.paused) audio.pause();
          bandPreviewAudio.src = url;
          bandPreviewAudio.play().catch(() => {});
          showToast(`🎧 30s Preview: "${t}" by ${a}`);
        });
      });

      body.querySelectorAll('.bio-dl-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const t = btn.getAttribute('data-title');
          const a = btn.getAttribute('data-artist');
          btn.disabled = true;
          btn.textContent = 'Searching…';
          await autoDownloadRadioTrack({ artist: a, title: t, station: `${displayName} Top Songs` });
          btn.textContent = 'Queued ✓';
          btn.classList.add('is-done');
          refreshSlskdBadge();
        });
      });
    } catch (err) {
      if ($('bio-modal-body')) $('bio-modal-body').innerHTML = `<div class="radio-dir-empty">Could not load band bio: ${escapeHtml(err.message)}</div>`;
    }
  }

  $('player-bio-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const { artist, title } = getCurrentArtistAndTitle();
    if (artist) openBandBioModal(artist, title);
  });
  $('np-bio-btn')?.addEventListener('click', () => {
    const { artist, title } = getCurrentArtistAndTitle();
    if (artist) openBandBioModal(artist, title);
  });
  $('bio-modal-close')?.addEventListener('click', () => {
    stopBandPreview();
    $('artist-bio-modal')?.classList.add('hidden');
  });
  $('artist-bio-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'artist-bio-modal') {
      stopBandPreview();
      $('artist-bio-modal').classList.add('hidden');
    }
  });

  function updateNowPlayingTourBtns(isRadio, radioMeta) {
    const artist = isRadio ? String(radioMeta?.artist || '').trim() : (state.currentItem?.type === 'song' ? String(state.currentItem.artist || '').trim() : '');
    const show = Boolean(artist && artist.toLowerCase() !== 'unknown artist');
    [$('player-tour-btn'), $('np-tour-btn')].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle('hidden', !show);
      if (show) btn.title = `See upcoming tour dates for ${artist}`;
    });
    const showSongRadio = Boolean(!isRadio && state.currentItem?.type === 'song' && state.currentItem?.title);
    $('player-song-radio-btn')?.classList.toggle('hidden', !showSongRadio);
    $('np-song-radio-btn')?.classList.toggle('hidden', !showSongRadio);
    const showVideo = Boolean((isRadio && radioMeta?.title) || (!isRadio && state.currentItem?.type === 'song' && state.currentItem?.title));
    $('player-video-btn')?.classList.toggle('hidden', !showVideo);
    $('np-video-btn')?.classList.toggle('hidden', !showVideo);
    updateNowPlayingRankBadge(isRadio, radioMeta);
  }

  function formatTourDateBadge(isoDate) {
    if (!isoDate || isoDate.length < 10) return { mon: 'TBD', day: '--', yr: '' };
    const [y, m, d] = isoDate.split('-').map(Number);
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return { mon: months[(m || 1) - 1] || 'TBD', day: String(d || '').padStart(2, '0'), yr: String(y || '') };
  }

  function renderTourModalContent(data, filterNearOnly = false) {
    const body = $('tour-modal-body');
    if (!body) return;
    const artistName = data.matchedName || data.artist || 'Artist';
    const allEvents = Array.isArray(data.events) ? data.events : [];
    const shown = filterNearOnly ? allEvents.filter((e) => e.isNearBoston) : allEvents;

    const qEnc = encodeURIComponent(artistName);
    const extLinks = `
      <div class="tour-ext-links">
        ${data.performerUrl ? `<a href="${escapeHtml(data.performerUrl)}" target="_blank" rel="noopener">SeatGeek ↗</a>` : `<a href="https://seatgeek.com/search?search=${qEnc}" target="_blank" rel="noopener">SeatGeek ↗</a>`}
        <a href="https://www.bandsintown.com/search?q=${qEnc}" target="_blank" rel="noopener">Bandsintown ↗</a>
        <a href="https://www.songkick.com/search?query=${qEnc}&type=artists" target="_blank" rel="noopener">Songkick ↗</a>
        <a href="https://www.ticketmaster.com/search?q=${qEnc}" target="_blank" rel="noopener">Ticketmaster ↗</a>
      </div>
    `;

    const headerHtml = `
      <div class="tour-artist-banner">
        ${data.image ? `<img class="tour-artist-img" src="${escapeHtml(data.image)}" alt="" />` : ''}
        <div style="min-width:0;flex:1">
          <div class="tour-artist-name">${escapeHtml(artistName)}</div>
          <div class="tour-artist-meta">${allEvents.length ? `${data.totalUpcoming || allEvents.length} upcoming show${(data.totalUpcoming || allEvents.length) === 1 ? '' : 's'}${data.nearBostonCount ? ` • 📍 ${data.nearBostonCount} in New England` : ''}` : 'No upcoming dates currently listed on SeatGeek'}</div>
        </div>
        ${data.nearBostonCount ? `
          <div class="tour-filter-pills">
            <button type="button" class="tour-filter-btn ${!filterNearOnly ? 'active' : ''}" data-near="0">All (${allEvents.length})</button>
            <button type="button" class="tour-filter-btn ${filterNearOnly ? 'active' : ''}" data-near="1">📍 Near You (${data.nearBostonCount})</button>
          </div>
        ` : ''}
      </div>
    `;

    if (!shown.length) {
      body.innerHTML = headerHtml + `<div class="radio-dir-empty">No upcoming shows found${filterNearOnly ? ' in New England' : ''}. Check the links below for announcements:</div>` + extLinks;
    } else {
      const rowsHtml = shown.map((ev) => {
        const dt = formatTourDateBadge(ev.date);
        const price = ev.lowestPrice ? `<span class="tour-price-pill">From $${ev.lowestPrice}</span>` : '';
        const near = ev.isNearBoston ? '<span class="tour-near-badge">📍 Near You</span>' : '';
        return `
          <div class="tour-event-row${ev.isNearBoston ? ' is-near' : ''}">
            <div class="tour-date-box">
              <div class="tour-date-mon">${dt.mon}</div>
              <div class="tour-date-day">${dt.day}</div>
              <div class="tour-date-yr">${dt.yr}</div>
            </div>
            <div class="tour-event-info">
              <div class="tour-event-city">${escapeHtml(ev.displayLocation || ev.city || 'TBA')} ${near}</div>
              <div class="tour-event-venue">${escapeHtml(ev.venue)}${ev.title && ev.title.toLowerCase() !== artistName.toLowerCase() ? ` • ${escapeHtml(ev.title)}` : ''}</div>
            </div>
            <div class="tour-event-cta">
              ${price}
              ${ev.url ? `<a class="tour-tickets-btn" href="${escapeHtml(ev.url)}" target="_blank" rel="noopener">Tickets ↗</a>` : ''}
            </div>
          </div>
        `;
      }).join('');
      body.innerHTML = headerHtml + `<div class="tour-events-list">${rowsHtml}</div>` + extLinks;
    }

    body.querySelectorAll('.tour-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        renderTourModalContent(data, btn.getAttribute('data-near') === '1');
      });
    });
  }

  async function openArtistTourDates(artistName) {
    const clean = String(artistName || '').trim();
    if (!clean) return;
    const modal = $('tour-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    setTourModalMode('artist');
    if ($('tour-modal-title')) $('tour-modal-title').textContent = `${clean} — Tour Dates`;
    if ($('tour-search-input')) $('tour-search-input').value = clean;
    if ($('tour-modal-body')) $('tour-modal-body').innerHTML = `<div class="radio-dir-empty">Looking up upcoming shows for ${escapeHtml(clean)}…</div>`;
    try {
      const r = await fetch(`/api/tour-dates?artist=${encodeURIComponent(clean)}`, { headers: userApiHeaders() });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Could not load tour dates');
      renderTourModalContent(data, false);
    } catch (err) {
      if ($('tour-modal-body')) $('tour-modal-body').innerHTML = `<div class="radio-dir-empty">Could not load tour dates: ${escapeHtml(err.message)}</div>`;
    }
  }

  $('player-tour-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const a = getCurrentPlayingArtist();
    if (a) openArtistTourDates(a);
  });
  $('np-tour-btn')?.addEventListener('click', () => {
    const a = getCurrentPlayingArtist();
    if (a) openArtistTourDates(a);
  });
  $('tour-modal-close')?.addEventListener('click', () => { stopBandPreview(); $('tour-modal')?.classList.add('hidden'); });
  $('tour-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'tour-modal') { stopBandPreview(); $('tour-modal').classList.add('hidden'); }
  });
  const LOCAL_CITY_KEY = 'naviffy_local_shows_city_v1';
  let localShowsCity = localStorage.getItem(LOCAL_CITY_KEY) || 'Boston, MA';
  let tourModalMode = 'artist';
  let bostonShowsData = null;
  let bostonSourceFilter = 'all';
  let bostonDayFilter = 'all';
  let bostonTextFilter = '';

  function shortCityLabel(full) {
    return String(full || 'Boston').split(',')[0].split('/')[0].trim() || 'Boston';
  }

  function syncLocalCityLabels() {
    const short = shortCityLabel(localShowsCity);
    const sb = $('sidebar-local-shows-label');
    if (sb) sb.textContent = `${short} This Week`;
    const tab = $('tour-tab-boston');
    if (tab) tab.textContent = `📍 ${short} This Week`;
  }
  syncLocalCityLabels();

  function setTourModalMode(mode) {
    tourModalMode = mode;
    $('tour-tab-artist')?.classList.toggle('active', mode === 'artist');
    $('tour-tab-boston')?.classList.toggle('active', mode === 'boston');
    $('tour-tab-radar')?.classList.toggle('active', mode === 'radar');
    $('local-city-bar')?.classList.toggle('hidden', mode !== 'boston' && mode !== 'radar');
    $('tour-search-form')?.classList.toggle('hidden', mode === 'radar');
    const inp = $('tour-search-input');
    const submitBtn = $('tour-search-form')?.querySelector('button[type="submit"]');
    if (mode === 'boston') {
      const cityLabel = bostonShowsData?.city || localShowsCity;
      if ($('tour-modal-title')) $('tour-modal-title').textContent = `${shortCityLabel(cityLabel)} Live Music`;
      if ($('tour-modal-sub')) {
        $('tour-modal-sub').textContent = bostonShowsData?.isBoston !== false
          ? 'Local clubs (BostonShows.org) + touring venues (SeatGeek) • Next 10 days'
          : `Upcoming concerts within 25 mi of ${cityLabel} (SeatGeek) • Next 14 days`;
      }
      if ($('local-city-input')) $('local-city-input').value = cityLabel;
      if (inp) {
        inp.value = bostonTextFilter;
        inp.placeholder = 'Filter by band, venue, city, or genre...';
      }
      if (submitBtn) submitBtn.textContent = 'Filter';
    } else {
      if ($('tour-modal-sub')) $('tour-modal-sub').textContent = 'Live dates, cities & venues via SeatGeek';
      if (inp) inp.placeholder = 'Search any band or artist...';
      if (submitBtn) submitBtn.textContent = 'Search';
    }
  }

  function renderBostonShowsContent() {
    const body = $('tour-modal-body');
    if (!body || !bostonShowsData) return;
    const allRaw = Array.isArray(bostonShowsData.events) ? bostonShowsData.events : [];
    // Keep up to a full 7 days from today (inclusive = 8 calendar dates: today + next 7 days)
    const uniqueDates = [...new Set(allRaw.map((e) => e.date).filter(Boolean))].sort().slice(0, 8);
    const weekSet = new Set(uniqueDates);
    const all = allRaw.filter((e) => weekSet.has(e.date));
    const q = bostonTextFilter.trim().toLowerCase();
    const filtered = all.filter((e) => {
      if (bostonSourceFilter !== 'all' && e.source !== bostonSourceFilter) return false;
      if (bostonDayFilter !== 'all' && e.date !== bostonDayFilter) return false;
      if (q) {
        const hay = `${e.title} ${e.venue} ${e.city} ${e.genre}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const formatDayChip = (iso) => {
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(y, (m || 1) - 1, d || 1);
      const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()] || '';
      const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(m || 1) - 1] || '';
      return `${wd} ${mon} ${d}`;
    };
    const dayBar = uniqueDates.length > 1
      ? `<div class="tour-day-pills">
          <button type="button" class="tour-filter-btn ${bostonDayFilter === 'all' ? 'active' : ''}" data-bday="all">All 7 Days (${all.length})</button>
          ${uniqueDates.map((dt) => {
            const cnt = all.filter((e) => e.date === dt).length;
            return `<button type="button" class="tour-filter-btn ${bostonDayFilter === dt ? 'active' : ''}" data-bday="${dt}">${formatDayChip(dt)} (${cnt})</button>`;
          }).join('')}
        </div>`
      : '';

    const c = bostonShowsData.counts || {};
    const filterBar = bostonShowsData.isBoston
      ? `
        <div class="tour-filter-pills" style="flex-wrap:wrap">
          <button type="button" class="tour-filter-btn ${bostonSourceFilter === 'all' ? 'active' : ''}" data-bsrc="all">All (${c.total || all.length})</button>
          <button type="button" class="tour-filter-btn ${bostonSourceFilter === 'bostonshows' ? 'active' : ''}" data-bsrc="bostonshows">🎸 Local Clubs (${c.bostonshows || 0})</button>
          <button type="button" class="tour-filter-btn ${bostonSourceFilter === 'seatgeek' ? 'active' : ''}" data-bsrc="seatgeek">🎫 Touring / Venues (${c.seatgeek || 0})</button>
        </div>
      `
      : `<div style="font-size:12px;color:var(--text-secondary)">${filtered.length} upcoming concert${filtered.length === 1 ? '' : 's'} near <strong>${escapeHtml(bostonShowsData.city || localShowsCity)}</strong></div>`;

    const cityEnc = encodeURIComponent(shortCityLabel(bostonShowsData.city || localShowsCity));
    const extLinks = bostonShowsData.isBoston
      ? `
        <div class="tour-ext-links">
          <a href="https://bostonshows.org/" target="_blank" rel="noopener">BostonShows.org ↗</a>
          <a href="https://do617.com/events/live-music/today" target="_blank" rel="noopener">Do617 ↗</a>
          <a href="https://dice.fm/" target="_blank" rel="noopener">DICE Boston ↗</a>
          <a href="https://www.thebostoncalendar.com/events?category=Music" target="_blank" rel="noopener">Boston Calendar ↗</a>
        </div>
      `
      : `
        <div class="tour-ext-links">
          <a href="https://seatgeek.com/cities/${cityEnc.toLowerCase()}/concerts" target="_blank" rel="noopener">SeatGeek ${escapeHtml(shortCityLabel(bostonShowsData.city))} ↗</a>
          <a href="https://www.bandsintown.com/?came_from=257" target="_blank" rel="noopener">Bandsintown ↗</a>
          <a href="https://www.songkick.com/search?query=${cityEnc}&type=locations" target="_blank" rel="noopener">Songkick ↗</a>
          <a href="https://dice.fm/" target="_blank" rel="noopener">DICE ↗</a>
        </div>
      `;

    if (!filtered.length) {
      body.innerHTML = filterBar + dayBar + '<div class="radio-dir-empty">No matching shows found for that filter.</div>' + extLinks;
    } else {
      const rows = filtered.map((ev) => {
        const dt = formatTourDateBadge(ev.date);
        const srcBadge = ev.source === 'bostonshows'
          ? '<span class="boston-src-badge local">Local Club</span>'
          : '<span class="boston-src-badge sg">SeatGeek</span>';
        const extras = [ev.time, ev.genre && ev.genre !== 'other' ? ev.genre : '', ev.ages].filter(Boolean).join(' • ');
        const price = ev.lowestPrice ? `<span class="tour-price-pill">From $${ev.lowestPrice}</span>` : '';
        return `
          <div class="tour-event-row">
            <div class="tour-date-box">
              <div class="tour-date-mon">${dt.mon}</div>
              <div class="tour-date-day">${dt.day}</div>
              <div class="tour-date-yr">${dt.yr}</div>
            </div>
            <div class="tour-event-info">
              <div class="tour-event-city">${escapeHtml(ev.title)} ${srcBadge}</div>
              <div class="tour-event-venue">${escapeHtml([ev.venue, ev.city].filter(Boolean).join(' • '))}${extras ? ` • ${escapeHtml(extras)}` : ''}</div>
            </div>
            <div class="tour-event-cta">
              ${price}
              <button type="button" class="band-listen-btn" data-band="${escapeHtml(ev.title)}" title="Preview band or play from your library">🎧 Listen</button>
              ${ev.url ? `<a class="tour-tickets-btn" href="${escapeHtml(ev.url)}" target="_blank" rel="noopener">Info ↗</a>` : ''}
            </div>
          </div>
        `;
      }).join('');
      body.innerHTML = filterBar + dayBar + `<div class="tour-events-list">${rows}</div>` + extLinks;
    }

    body.querySelectorAll('[data-bsrc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        bostonSourceFilter = btn.getAttribute('data-bsrc') || 'all';
        renderBostonShowsContent();
      });
    });
    body.querySelectorAll('[data-bday]').forEach((btn) => {
      btn.addEventListener('click', () => {
        bostonDayFilter = btn.getAttribute('data-bday') || 'all';
        renderBostonShowsContent();
      });
    });
    body.querySelectorAll('.band-listen-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        checkOutLocalBand(btn.getAttribute('data-band') || '', btn);
      });
    });
  }

  async function loadLocalShowsForCity(cityName) {
    const clean = String(cityName || localShowsCity || 'Boston, MA').trim() || 'Boston, MA';
    localShowsCity = clean;
    localStorage.setItem(LOCAL_CITY_KEY, clean);
    bostonSourceFilter = 'all';
    bostonDayFilter = 'all';
    syncLocalCityLabels();
    setTourModalMode('boston');
    if ($('tour-modal-body')) {
      $('tour-modal-body').innerHTML = `<div class="radio-dir-empty">Loading live shows near ${escapeHtml(clean)}…</div>`;
    }
    try {
      const r = await fetch(`/api/local-shows?city=${encodeURIComponent(clean)}`, { headers: userApiHeaders() });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Could not load shows for that city');
      bostonShowsData = data;
      if (data.city) {
        localShowsCity = data.city;
        localStorage.setItem(LOCAL_CITY_KEY, data.city);
        syncLocalCityLabels();
      }
      setTourModalMode('boston');
      renderBostonShowsContent();
    } catch (err) {
      if ($('tour-modal-body')) {
        $('tour-modal-body').innerHTML = `<div class="radio-dir-empty">Could not load shows: ${escapeHtml(err.message)}</div>`;
      }
    }
  }

  async function openBostonShowsModal() {
    const modal = $('tour-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    setTourModalMode('boston');
    if (bostonShowsData && bostonShowsData.city?.toLowerCase() === localShowsCity.toLowerCase()) {
      renderBostonShowsContent();
      return;
    }
    await loadLocalShowsForCity(localShowsCity);
  }

  $('sidebar-local-shows-btn')?.addEventListener('click', openBostonShowsModal);
  $('mobile-local-shows-btn')?.addEventListener('click', openBostonShowsModal);

  // --- "Check Out This Band" Instant Preview / Library Play / Soulseek ---
  const bandPreviewAudio = new Audio();
  let bandPreviewCurrent = null;

  function stopBandPreview() {
    bandPreviewAudio.pause();
    bandPreviewAudio.src = '';
    bandPreviewCurrent = null;
    const bar = $('band-preview-bar');
    if (bar) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
    }
  }

  bandPreviewAudio.addEventListener('ended', () => {
    const btn = $('band-preview-toggle');
    if (btn) btn.textContent = '▶ Replay';
  });

  function extractBandNameFromShow(showTitle) {
    return String(showTitle || '')
      .replace(/\b(with|w\/|feat\.?|ft\.?|featuring|plus|special guest|presents?:?)\b.*$/i, '')
      .replace(/\s*[-–—|:]\s*(tour|live|tribute|album release|record release|birthday|anniversary|night|session|early show|late show).*$/i, '')
      .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function checkOutLocalBand(showTitle, triggerBtn) {
    const band = extractBandNameFromShow(showTitle);
    if (!band) return;
    const origLabel = triggerBtn ? triggerBtn.textContent : '🎧 Listen';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = '…';
    }
    try {
      // 1. Check Navidrome library first
      try {
        const sub = await api('search3', { query: band, songCount: 6, artistCount: 0, albumCount: 0 });
        const songs = (sub?.searchResult3?.song || []).filter((s) =>
          String(s.artist || '').toLowerCase().includes(band.toLowerCase().split(' ')[0])
        );
        if (songs.length) {
          stopBandPreview();
          playSongList(songs, 0);
          showToast(`Playing "${songs[0].title}" by ${songs[0].artist} from your library!`);
          return;
        }
      } catch {
        // fall through to iTunes preview
      }

      // 2. Instant 30-second preview via /api/artist-preview
      const r = await fetch(`/api/artist-preview?artist=${encodeURIComponent(band)}`, { headers: userApiHeaders() });
      const data = await r.json();
      const track = data?.tracks?.[0];
      if (track && track.previewUrl) {
        if (!audio.paused) audio.pause();
        bandPreviewCurrent = track;
        bandPreviewAudio.src = track.previewUrl;
        bandPreviewAudio.play().catch(() => {});
        const bar = $('band-preview-bar');
        if (bar) {
          bar.classList.remove('hidden');
          bar.innerHTML = `
            ${track.artwork ? `<img class="band-preview-art" src="${escapeHtml(track.artwork)}" alt="" />` : ''}
            <div style="min-width:0;flex:1">
              <div class="band-preview-title">🎧 30s Preview: ${escapeHtml(track.title)}</div>
              <div class="band-preview-sub">${escapeHtml(track.artist)}${track.album ? ` • ${escapeHtml(track.album)}` : ''}</div>
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0;align-items:center">
              <button type="button" id="band-preview-toggle" class="btn-secondary" style="padding:5px 10px;font-size:11px">⏸ Pause</button>
              <button type="button" id="band-preview-dl" class="slsk-auto-btn" style="padding:5px 10px;font-size:11px">⬇ Get Track</button>
              <button type="button" id="band-preview-stop" class="icon-btn" title="Close preview" aria-label="Close">✕</button>
            </div>
          `;
          $('band-preview-toggle')?.addEventListener('click', () => {
            if (bandPreviewAudio.paused) {
              bandPreviewAudio.play().catch(() => {});
              $('band-preview-toggle').textContent = '⏸ Pause';
            } else {
              bandPreviewAudio.pause();
              $('band-preview-toggle').textContent = '▶ Play';
            }
          });
          $('band-preview-dl')?.addEventListener('click', async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            b.textContent = 'Searching…';
            await autoDownloadRadioTrack({ artist: track.artist, title: track.title, station: 'Local Shows' });
            b.textContent = 'Queued ✓';
            refreshSlskdBadge();
          });
          $('band-preview-stop')?.addEventListener('click', stopBandPreview);
        }
        return;
      }

      // 3. Fallback: try Soulseek search directly
      showToast(`No 30s preview for "${band}" — opening Soulseek search`);
      openInSoulseek(band, '');
    } catch (err) {
      showToast(`Preview error: ${err.message}`);
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origLabel;
      }
    }
  }

  $('local-city-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = ($('local-city-input')?.value || '').trim();
    if (!val) return;
    if (tourModalMode === 'radar') { tourRadarData = null; openTourRadarModal(val); }
    else loadLocalShowsForCity(val);
  });
  document.querySelectorAll('.city-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const c = chip.getAttribute('data-city');
      if (!c) return;
      if (tourModalMode === 'radar') { tourRadarData = null; openTourRadarModal(c); }
      else loadLocalShowsForCity(c);
    });
  });

  $('tour-tab-artist')?.addEventListener('click', () => {
    setTourModalMode('artist');
    const a = getCurrentPlayingArtist() || ($('tour-search-input')?.value || '').trim();
    if (a) openArtistTourDates(a);
    else if ($('tour-modal-body')) $('tour-modal-body').innerHTML = '<div class="radio-dir-empty">Search any artist above to see their upcoming tour dates.</div>';
  });
  $('tour-tab-boston')?.addEventListener('click', openBostonShowsModal);
  let tourRadarData = null;
  let tourRadarScope = 'nearby';

  function renderTourRadarContent() {
    const body = $('tour-modal-body');
    if (!body || !tourRadarData) return;
    const nearby = Array.isArray(tourRadarData.nearby) ? tourRadarData.nearby : [];
    const anywhere = Array.isArray(tourRadarData.anywhere) ? tourRadarData.anywhere : [];
    const list = tourRadarScope === 'nearby' ? nearby : anywhere;

    const bar = `
      <div class="tour-filter-pills" style="flex-wrap:wrap;align-items:center;justify-content:space-between">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="tour-filter-btn ${tourRadarScope === 'nearby' ? 'active' : ''}" data-rscope="nearby">📍 Within ${tourRadarData.rangeMi || 100} mi (${nearby.length})</button>
          <button type="button" class="tour-filter-btn ${tourRadarScope === 'anywhere' ? 'active' : ''}" data-rscope="anywhere">🌎 Anywhere on Tour (${anywhere.length})</button>
        </div>
        <span style="font-size:11px;color:var(--text-secondary)">Scanned ${tourRadarData.scannedCount || 0} library artists</span>
      </div>
    `;

    if (!list.length) {
      body.innerHTML = bar + `<div class="radio-dir-empty">${tourRadarScope === 'nearby' ? `None of your scanned library artists have shows within ${tourRadarData.rangeMi || 100} mi of ${escapeHtml(tourRadarData.city || localShowsCity)} right now. Try "Anywhere on Tour" or change city above!` : 'No upcoming tour dates found for your library artists.'}</div>`;
    } else {
      const rows = list.map((ev) => {
        const dt = formatTourDateBadge(ev.date);
        const distBadge = ev.distanceMi != null ? `<span class="tour-near-badge">📍 ${ev.distanceMi} mi</span>` : '';
        const price = ev.lowestPrice ? `<span class="tour-price-pill">From $${ev.lowestPrice}</span>` : '';
        return `
          <div class="tour-event-row${ev.distanceMi != null && ev.distanceMi <= 100 ? ' is-near' : ''}">
            <div class="tour-date-box">
              <div class="tour-date-mon">${dt.mon}</div>
              <div class="tour-date-day">${dt.day}</div>
              <div class="tour-date-yr">${dt.yr}</div>
            </div>
            <div class="tour-event-info">
              <div class="tour-event-city">${escapeHtml(ev.artist)} ${distBadge}</div>
              <div class="tour-event-venue">${escapeHtml([ev.venue, ev.displayLocation || ev.city].filter(Boolean).join(' • '))}</div>
            </div>
            <div class="tour-event-cta">
              ${price}
              ${ev.url ? `<a class="tour-tickets-btn" href="${escapeHtml(ev.url)}" target="_blank" rel="noopener">Tickets ↗</a>` : ''}
            </div>
          </div>
        `;
      }).join('');
      body.innerHTML = bar + `<div class="tour-events-list">${rows}</div>`;
    }

    body.querySelectorAll('[data-rscope]').forEach((b) => {
      b.addEventListener('click', () => {
        tourRadarScope = b.getAttribute('data-rscope') || 'nearby';
        renderTourRadarContent();
      });
    });
  }

  async function openTourRadarModal(forceCity = '') {
    const modal = $('tour-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    if (forceCity) {
      localShowsCity = forceCity;
      localStorage.setItem(LOCAL_CITY_KEY, forceCity);
      syncLocalCityLabels();
    }
    setTourModalMode('radar');
    if ($('tour-modal-title')) $('tour-modal-title').textContent = `My Artists Near ${shortCityLabel(localShowsCity)}`;
    if ($('tour-modal-sub')) $('tour-modal-sub').textContent = `Scanning your Navidrome library artists on SeatGeek within 100 mi of ${localShowsCity}`;
    if ($('local-city-input')) $('local-city-input').value = localShowsCity;

    if (tourRadarData && tourRadarData.city?.toLowerCase() === localShowsCity.toLowerCase()) {
      renderTourRadarContent();
      return;
    }

    if ($('tour-modal-body')) {
      $('tour-modal-body').innerHTML = `<div class="radio-dir-empty">Scanning your Navidrome library artists for upcoming shows near ${escapeHtml(localShowsCity)}…</div>`;
    }
    try {
      const artists = await getLibraryArtistSample();
      if (!artists.length) throw new Error('No artists found in your Navidrome library');
      const r = await fetch('/api/tour-radar', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ artists, city: localShowsCity, rangeMi: 100 })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Could not scan tour radar');
      tourRadarData = data;
      tourRadarScope = (data.nearby && data.nearby.length) ? 'nearby' : 'anywhere';
      renderTourRadarContent();
    } catch (err) {
      if ($('tour-modal-body')) {
        $('tour-modal-body').innerHTML = `<div class="radio-dir-empty">Tour Radar error: ${escapeHtml(err.message)}</div>`;
      }
    }
  }

  $('tour-tab-radar')?.addEventListener('click', () => openTourRadarModal());

  // --- Sleep Timer with Gentle 10-Second Fade-Out ---
  const sleepTimerState = {
    mode: null, // 'timed' | 'eot' | null
    endTs: 0,
    tickId: null,
    savedVolume: null
  };

  function formatSleepCountdown(ms) {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function updateSleepTimerUI() {
    const active = Boolean(sleepTimerState.mode);
    const label = sleepTimerState.mode === 'eot'
      ? 'End'
      : sleepTimerState.mode === 'timed'
        ? formatSleepCountdown(sleepTimerState.endTs - Date.now())
        : '';
    [$('player-sleep-btn'), $('np-sleep-btn')].forEach((b) => b?.classList.toggle('is-active', active));
    [$('player-sleep-badge'), $('np-sleep-badge')].forEach((el) => {
      if (!el) return;
      el.textContent = label;
      el.classList.toggle('hidden', !active);
    });
    const banner = $('sleep-active-banner');
    const cancelBtn = $('sleep-cancel-btn');
    if (banner) {
      banner.classList.toggle('hidden', !active);
      if (active) {
        banner.textContent = sleepTimerState.mode === 'eot'
          ? '🌙 Pausing automatically at the end of the current track'
          : `🌙 Pausing in ${label} (with gentle 10s fade-out)`;
      }
    }
    if (cancelBtn) cancelBtn.classList.toggle('hidden', !active);
  }

  function clearSleepTimer(silent = false) {
    if (sleepTimerState.tickId) {
      clearInterval(sleepTimerState.tickId);
      sleepTimerState.tickId = null;
    }
    if (sleepTimerState.savedVolume != null) {
      audio.volume = sleepTimerState.savedVolume;
      sleepTimerState.savedVolume = null;
    }
    sleepTimerState.mode = null;
    sleepTimerState.endTs = 0;
    updateSleepTimerUI();
    if (!silent) showToast('Sleep timer cancelled');
  }

  function finishSleepTimer() {
    const restoreVol = sleepTimerState.savedVolume != null ? sleepTimerState.savedVolume : (parseFloat($('volume-bar')?.value) || 0.9);
    if (sleepTimerState.tickId) {
      clearInterval(sleepTimerState.tickId);
      sleepTimerState.tickId = null;
    }
    audio.pause();
    audio.volume = restoreVol;
    sleepTimerState.savedVolume = null;
    sleepTimerState.mode = null;
    sleepTimerState.endTs = 0;
    updateSleepTimerUI();
    showToast('🌙 Sleep timer paused playback — goodnight!');
  }

  function startSleepTimer(option) {
    clearSleepTimer(true);
    if (option === 'eot') {
      sleepTimerState.mode = 'eot';
      updateSleepTimerUI();
      showToast('🌙 Sleep timer set: End of current track');
      $('sleep-timer-modal')?.classList.add('hidden');
      return;
    }
    const mins = Number(option || 0);
    if (!mins || mins <= 0) return;
    sleepTimerState.mode = 'timed';
    sleepTimerState.endTs = Date.now() + mins * 60 * 1000;
    sleepTimerState.savedVolume = audio.volume;
    updateSleepTimerUI();
    showToast(`🌙 Sleep timer set for ${mins} minutes`);
    $('sleep-timer-modal')?.classList.add('hidden');

    sleepTimerState.tickId = setInterval(() => {
      if (sleepTimerState.mode !== 'timed') return;
      const rem = sleepTimerState.endTs - Date.now();
      if (rem <= 0) {
        finishSleepTimer();
        return;
      }
      if (rem <= 10000 && sleepTimerState.savedVolume != null) {
        audio.volume = Math.max(0.01, sleepTimerState.savedVolume * (rem / 10000));
      }
      updateSleepTimerUI();
    }, 500);
  }

  audio.addEventListener('ended', () => {
    if (sleepTimerState.mode === 'eot') {
      setTimeout(() => {
        finishSleepTimer();
      }, 60);
    }
  });

  function openSleepTimerModal() {
    updateSleepTimerUI();
    $('sleep-timer-modal')?.classList.remove('hidden');
  }

  $('player-sleep-btn')?.addEventListener('click', (e) => { e.stopPropagation(); openSleepTimerModal(); });
  $('np-sleep-btn')?.addEventListener('click', (e) => { e.stopPropagation(); openSleepTimerModal(); });
  $('sleep-modal-close')?.addEventListener('click', () => $('sleep-timer-modal')?.classList.add('hidden'));
  $('sleep-timer-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'sleep-timer-modal') $('sleep-timer-modal').classList.add('hidden');
  });
  $('sleep-cancel-btn')?.addEventListener('click', () => {
    clearSleepTimer(false);
    $('sleep-timer-modal')?.classList.add('hidden');
  });
  document.querySelectorAll('[data-sleep-min]').forEach((btn) => {
    btn.addEventListener('click', () => startSleepTimer(btn.getAttribute('data-sleep-min')));
  });

  $('tour-search-input')?.addEventListener('input', (e) => {
    if (tourModalMode === 'boston') {
      bostonTextFilter = e.target.value || '';
      renderBostonShowsContent();
    }
  });
  $('tour-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (tourModalMode === 'boston') {
      bostonTextFilter = $('tour-search-input')?.value || '';
      renderBostonShowsContent();
    } else {
      openArtistTourDates($('tour-search-input')?.value);
    }
  });

  // --- 1-Tap Save Currently Playing Offline (Song, Podcast, or Audiobook) ---
  function getCurrentOfflineCacheKey() {
    const item = state.currentItem;
    if (!item || item.type === 'radio' || item.directUrl) return null;
    if (item.type === 'song') return `song:${item.id}`;
    if (item.type === 'podcast') {
      if (item.absItemId) return `abs:${item.absItemId}`;
      if (item.audioUrl) return `pod:${item.audioUrl}`;
    }
    return null;
  }

  function updateNowPlayingOfflineBtn() {
    const btn = $('np-offline-btn');
    if (!btn) return;
    const key = getCurrentOfflineCacheKey();
    if (!key) {
      btn.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');
    const cached = Boolean(state.offlineSongs?.[key] || (key.startsWith('song:') && state.offlineSongs?.[key.slice(5)]));
    btn.classList.toggle('is-cached', cached);
    btn.title = cached ? 'Saved Offline (Tap to view/remove)' : 'Save Currently Playing Offline';
    btn.innerHTML = cached
      ? '<svg viewBox="0 0 24 24"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>';
  }

  $('np-offline-btn')?.addEventListener('click', async () => {
    const item = state.currentItem;
    const key = getCurrentOfflineCacheKey();
    if (!item || !key) return;
    if (state.offlineSongs?.[key] || (key.startsWith('song:') && state.offlineSongs?.[key.slice(5)])) {
      showToast('Already saved offline — manage in Settings → Storage');
      return;
    }
    if (item.type === 'song') {
      await cacheSongsOffline([item]);
    } else if (item.type === 'podcast' && item.absItemId) {
      try {
        showToast('Loading audiobook details to save offline...');
        const book = await fetch(`/api/audiobooks/item/${encodeURIComponent(item.absItemId)}`, { headers: getAbsHeaders() }).then((r) => r.json());
        if (book && !book.error) await cacheAudiobookOffline(book);
        else showToast('Could not load audiobook for offline save');
      } catch (err) {
        showToast(`Offline save failed: ${err.message}`);
      }
    } else if (item.type === 'podcast' && item.audioUrl) {
      const ep = {
        guid: item.guid,
        title: item.title,
        audioUrl: item.audioUrl,
        duration: item.duration || audio.duration || 0,
        artworkUrl: item.artworkUrl || ''
      };
      const show = {
        id: item.showId || '',
        title: item.showTitle || 'Podcast',
        feedUrl: item.feedUrl || '',
        artworkUrl: item.artworkUrl || ''
      };
      await cachePodcastEpisodeOffline(ep, show);
    }
    updateNowPlayingOfflineBtn();
  });

  // --- Live Radio Superpowers: Time-Shift Rewind & 1-Tap Song ID ---
  function getRadioSeekableRange() {
    try {
      if (audio.seekable && audio.seekable.length > 0) {
        const start = audio.seekable.start(0);
        const end = audio.seekable.end(audio.seekable.length - 1);
        if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
          return { start, end };
        }
      }
    } catch {
      // ignore
    }
    return null;
  }

  function updateRadioTimeshiftUI() {
    const isRadio = state.currentItem?.type === 'radio';
    if (!isRadio) {
      state.radioBehindLiveSec = 0;
      $('player-golive-btn')?.classList.add('hidden');
      $('np-golive-btn')?.classList.add('hidden');
      return;
    }
    const range = getRadioSeekableRange();
    const behind = range ? Math.max(0, Math.round(range.end - (audio.currentTime || 0))) : 0;
    state.radioBehindLiveSec = behind;
    const isDelayed = behind >= 5;
    $('player-golive-btn')?.classList.toggle('hidden', !isDelayed);
    $('np-golive-btn')?.classList.toggle('hidden', !isDelayed);
    const livePill = $('player-live-pill');
    if (livePill && !livePill.classList.contains('hidden')) {
      livePill.innerHTML = isDelayed
        ? `<span class="live-dot"></span>-${behind}s`
        : `<span class="live-dot"></span>LIVE`;
    }
  }

  function rewindLiveRadio(seconds = 15) {
    if (state.currentItem?.type !== 'radio') return;
    const range = getRadioSeekableRange();
    if (!range || range.end - range.start < 3) {
      showToast('Buffering live rewind — listen a few seconds first');
      return;
    }
    const target = Math.max(range.start, (audio.currentTime || range.end) - seconds);
    try {
      audio.currentTime = target;
      const behind = Math.max(1, Math.round(range.end - target));
      updateRadioTimeshiftUI();
      showToast(`Rewound live radio (-${behind}s behind live)`);
    } catch {
      showToast('This stream does not allow seeking');
    }
  }

  function jumpLiveRadioToEdge() {
    if (state.currentItem?.type !== 'radio') return;
    const range = getRadioSeekableRange();
    if (range) {
      try {
        audio.currentTime = Math.max(range.start, range.end - 1.2);
        updateRadioTimeshiftUI();
        showToast('Back to live broadcast');
        return;
      } catch {
        // fallback to reloading live stream
      }
    }
    playRadioStation(state.currentItem);
    showToast('Reconnecting to live edge...');
  }

  async function identifyCurrentRadioTrack() {
    if (state.currentItem?.type !== 'radio' || state.radioIdentifying) return;
    const station = state.currentItem;
    state.radioIdentifying = true;
    const btns = [$('player-id-btn'), $('np-id-btn')].filter(Boolean);
    btns.forEach((b) => {
      b.classList.add('identifying');
      b.textContent = 'Listening...';
    });
    showToast('Sampling 5s of audio to identify track...');

    try {
      const res = await fetch('/api/radio-identify', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          streamUrl: station.streamUrl,
          apiToken: state.settings.auddToken || ''
        })
      });
      const data = await res.json();
      if (!data.matched) {
        if (data.needsToken) {
          showToast('Add a free AudD API token in Settings → Live Sync & Radio');
        } else {
          showToast(data.error || 'Could not identify song');
        }
        return;
      }

      if (state.currentItem?.type !== 'radio' || state.currentItem.id !== station.id) return;
      state.radioNowPlaying = {
        title: data.title,
        artist: data.artist || null,
        album: data.album || null,
        raw: data.raw || data.title,
        artworkUrl: data.artworkUrl || null
      };
      recordRadioTrack(state.radioNowPlaying, station.name);
      updatePlayerUI();
      updateMediaSession();
      if (!data.artworkUrl) {
        fetchRadioTrackArtwork(station.id, data.artist, data.title);
      }
      showToast(`Identified: ${data.raw || data.title}`);
    } catch (err) {
      showToast(`Song ID failed: ${err.message}`);
    } finally {
      state.radioIdentifying = false;
      if ($('player-id-btn')) {
        $('player-id-btn').classList.remove('identifying');
        $('player-id-btn').textContent = 'ID Song';
      }
      if ($('np-id-btn')) {
        $('np-id-btn').classList.remove('identifying');
        $('np-id-btn').textContent = '♫ ID Song';
      }
    }
  }

  $('player-rewind-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    rewindLiveRadio(15);
  });
  $('np-rewind-btn')?.addEventListener('click', () => rewindLiveRadio(15));
  $('player-golive-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    jumpLiveRadioToEdge();
  });
  $('np-golive-btn')?.addEventListener('click', jumpLiveRadioToEdge);
  $('player-id-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    identifyCurrentRadioTrack();
  });
  $('np-id-btn')?.addEventListener('click', identifyCurrentRadioTrack);

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    $('btn-shuffle').classList.toggle('active', state.shuffle);
    $('np-shuffle').classList.toggle('active', state.shuffle);
  }
  function toggleRepeat() {
    state.repeat = !state.repeat;
    $('btn-repeat').classList.toggle('active', state.repeat);
    $('np-repeat').classList.toggle('active', state.repeat);
  }
  $('btn-shuffle').addEventListener('click', toggleShuffle);
  $('np-shuffle').addEventListener('click', toggleShuffle);
  $('btn-repeat').addEventListener('click', toggleRepeat);
  $('np-repeat').addEventListener('click', toggleRepeat);

  $('seek-bar').addEventListener('input', (e) => {
    if (audio.duration) audio.currentTime = (e.target.value / 100) * audio.duration;
  });
  $('np-seek-bar').addEventListener('input', (e) => {
    if (audio.duration) audio.currentTime = (e.target.value / 100) * audio.duration;
  });
  $('volume-bar').addEventListener('input', () => {
    applyEffectiveVolume();
  });

  // Auto-reconnect dropped live radio streams when enabled
  audio.addEventListener('error', () => {
    if (state.currentItem?.type !== 'radio') return;
    const pref = getStationPref(state.currentItem.id);
    if (!pref.autoReconnect) return;
    clearTimeout(state.reconnectTimer);
    const target = state.currentItem;
    state.reconnectTimer = setTimeout(() => {
      if (state.currentItem?.type === 'radio' && state.currentItem.id === target.id && audio.paused) {
        playRadioStation(target);
      }
    }, 3500);
  });

  $('btn-queue').addEventListener('click', () => navigate('queue'));
  $('np-queue-btn').addEventListener('click', () => {
    $('now-playing-sheet').classList.add('hidden');
    navigate('queue');
  });

  // Open full-screen Now Playing sheet (Desktop & Mobile!)
  $('player-now-trigger').addEventListener('click', () => {
    if (state.currentItem) {
      $('now-playing-sheet').classList.remove('hidden');
      if (state.lyricsOpen) loadCurrentLyrics();
      syncVisualizerState();
    }
  });
  $('np-close-btn').addEventListener('click', () => {
    $('now-playing-sheet').classList.add('hidden');
    stopVisualizerLoop();
  });

  // --- Live Synced / Plain Lyrics ---
  function parseSyncedLrc(lrc) {
    const lines = [];
    for (const raw of String(lrc || '').split(/\r?\n/)) {
      const m = raw.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
      if (m) {
        const sec = Number(m[1]) * 60 + Number(m[2]);
        lines.push({ time: sec, text: m[3] || '♪' });
      }
    }
    return lines;
  }

  async function loadCurrentLyrics() {
    const box = $('np-lyrics-content');
    if (!box || !state.currentItem) return;
    if (state.currentItem.type === 'podcast') {
      state.lyricsKey = `pod::${state.currentItem.guid}`;
      state.syncedLines = [];
      const notes = state.currentItem.description || 'No show notes available for this episode.';
      box.textContent = notes;
      return;
    }
    const isRadio = state.currentItem.type === 'radio';
    const artist = isRadio ? (state.radioNowPlaying?.artist || '') : (state.currentItem.artist || '');
    const title = isRadio ? (state.radioNowPlaying?.title || '') : (state.currentItem.title || '');
    const album = isRadio ? (state.radioNowPlaying?.album || '') : (state.currentItem.album || '');
    const duration = isRadio ? 0 : (state.currentItem.duration || 0);

    if (!title) {
      state.lyricsKey = '';
      state.syncedLines = [];
      box.innerHTML = '<div style="opacity:0.65">Waiting for track title...</div>';
      return;
    }

    const key = `${artist}::${title}`.toLowerCase();
    if (key === state.lyricsKey) return;
    state.lyricsKey = key;
    state.syncedLines = [];
    box.innerHTML = '<div style="opacity:0.65">Searching lyrics...</div>';

    try {
      const p = new URLSearchParams({ artist, title, album, duration: String(duration) });
      const data = await fetch(`/api/lyrics?${p.toString()}`).then((r) => r.json());
      if (state.lyricsKey !== key) return;

      if (!isRadio && data.syncedLyrics) {
        const parsed = parseSyncedLrc(data.syncedLyrics);
        if (parsed.length) {
          state.syncedLines = parsed;
          box.innerHTML = '';
          parsed.forEach((line, i) => {
            const div = document.createElement('div');
            div.className = 'lyric-line';
            div.dataset.idx = String(i);
            div.textContent = line.text;
            box.appendChild(div);
          });
          highlightSyncedLyric(audio.currentTime || 0);
          return;
        }
      }
      if (data.plainLyrics || data.syncedLyrics) {
        const clean = (data.plainLyrics || data.syncedLyrics).replace(/\[\d+:\d+(?:\.\d+)?\]\s*/g, '');
        box.textContent = clean;
      } else {
        box.innerHTML = `<div style="opacity:0.65">No lyrics found for "${escapeHtml(title)}".</div>`;
      }
    } catch {
      box.innerHTML = '<div style="opacity:0.65">Could not load lyrics right now.</div>';
    }
  }

  function highlightSyncedLyric(currentSec) {
    if (!state.lyricsOpen || !state.syncedLines.length) return;
    let activeIdx = -1;
    for (let i = 0; i < state.syncedLines.length; i++) {
      if (currentSec >= state.syncedLines[i].time) activeIdx = i;
      else break;
    }
    const container = $('np-lyrics-content');
    if (!container) return;
    const prev = container.querySelector('.lyric-line.active');
    if (prev && Number(prev.dataset.idx) === activeIdx) return;
    if (prev) prev.classList.remove('active');
    if (activeIdx >= 0) {
      const nextEl = container.querySelector(`.lyric-line[data-idx="${activeIdx}"]`);
      if (nextEl) {
        nextEl.classList.add('active');
        nextEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  $('np-lyrics-btn').addEventListener('click', () => {
    state.lyricsOpen = !state.lyricsOpen;
    $('np-lyrics-btn').classList.toggle('active', state.lyricsOpen);
    $('np-lyrics-panel').classList.toggle('hidden', !state.lyricsOpen);
    $('np-body').classList.toggle('show-lyrics', state.lyricsOpen);
    if (state.lyricsOpen) {
      state.lyricsKey = '';
      loadCurrentLyrics();
    }
  });

  // --- 5-Band Web Audio Equalizer + Voice Boost / Dynamic Compressor ---
  function isVoiceBoostEffective() {
    if (state.eq.voiceBoost) return true;
    if (state.eq.voiceBoostAuto && state.currentItem?.type === 'podcast') return true;
    return false;
  }

  function applyVoiceBoostNodes() {
    if (!state.audioCtx || !state.eqHighpass || !state.eqCompressor || !state.eqMakeupGain) return;
    const on = isVoiceBoostEffective();
    const now = state.audioCtx.currentTime;
    state.eqHighpass.frequency.setTargetAtTime(on ? 95 : 20, now, 0.04);
    state.eqCompressor.threshold.setTargetAtTime(on ? -24 : 0, now, 0.04);
    state.eqCompressor.knee.setTargetAtTime(on ? 18 : 0, now, 0.04);
    state.eqCompressor.ratio.setTargetAtTime(on ? 4.5 : 1, now, 0.04);
    state.eqCompressor.attack.setTargetAtTime(0.005, now, 0.04);
    state.eqCompressor.release.setTargetAtTime(0.18, now, 0.04);
    state.eqMakeupGain.gain.setTargetAtTime(on ? 1.38 : 1.0, now, 0.04);
  }

  function syncVoiceBoostForPlayback() {
    const active = isVoiceBoostEffective();
    if (active || state.audioCtx) {
      ensureAudioEqGraph();
      applyVoiceBoostNodes();
    }
    renderEqModalState();
  }

  function ensureAudioEqGraph() {
    if (state.audioCtx) {
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(() => {});
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      const ctx = new Ctx();
      const source = ctx.createMediaElementSource(audio);
      const filters = EQ_FREQS.map((freq, i) => {
        const f = ctx.createBiquadFilter();
        f.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.0;
        f.gain.value = state.eq.bands[i] || 0;
        return f;
      });
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 20;
      highpass.Q.value = 0.7;

      const compressor = ctx.createDynamicsCompressor();
      const makeupGain = ctx.createGain();
      makeupGain.gain.value = 1.0;

      source.connect(filters[0]);
      for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i + 1]);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      filters[filters.length - 1].connect(highpass);
      highpass.connect(compressor);
      compressor.connect(makeupGain);
      makeupGain.connect(analyser);
      analyser.connect(ctx.destination);
      state.audioCtx = ctx;
      state.eqFilters = filters;
      state.eqHighpass = highpass;
      state.eqCompressor = compressor;
      state.eqMakeupGain = makeupGain;
      state.analyser = analyser;
      applyVoiceBoostNodes();
    } catch {
      // ignore if browser restricts Web Audio on this stream
    }
  }

  // --- Dynamic Ambient Artwork Colors & Subtle Web Audio Visualizer ---
  const ambientColorCache = new Map();
  let ambientRgb = [37, 61, 46];
  let vizRafId = null;

  function setAmbientColor(r, g, b) {
    ambientRgb = [r, g, b];
    const root = document.documentElement;
    root.style.setProperty('--ambient-r', String(Math.round(r)));
    root.style.setProperty('--ambient-g', String(Math.round(g)));
    root.style.setProperty('--ambient-b', String(Math.round(b)));
  }

  function applyFallbackAmbientColor(seed) {
    const str = String(seed || '');
    if (!str) {
      setAmbientColor(37, 61, 46);
      return;
    }
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) | 0;
    const palette = [
      [37, 61, 46],
      [36, 56, 92],
      [82, 42, 74],
      [92, 54, 34],
      [32, 74, 78],
      [68, 46, 96]
    ];
    const pick = palette[Math.abs(hash) % palette.length];
    setAmbientColor(pick[0], pick[1], pick[2]);
  }

  function updateAmbientColorFromArt(artUrl, fallbackSeed = '') {
    if (!artUrl) {
      applyFallbackAmbientColor(fallbackSeed);
      return;
    }
    if (ambientColorCache.has(artUrl)) {
      const [r, g, b] = ambientColorCache.get(artUrl);
      setAmbientColor(r, g, b);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 24;
        c.height = 24;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let rSum = 0, gSum = 0, bSum = 0, weight = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a < 180) continue;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 2;
          if (lum < 22 || lum > 235) continue;
          const sat = max === min ? 0 : (max - min) / (255 - Math.abs(2 * lum - 255));
          const w = 0.25 + sat * 2.2;
          rSum += r * w;
          gSum += g * w;
          bSum += b * w;
          weight += w;
        }
        if (weight > 0) {
          // Keep tint rich yet dark-mode friendly
          let r = rSum / weight;
          let g = gSum / weight;
          let b = bSum / weight;
          const scale = Math.min(1, 130 / Math.max(r, g, b, 1));
          r = Math.max(24, r * scale);
          g = Math.max(24, g * scale);
          b = Math.max(24, b * scale);
          if (ambientColorCache.size > 80) ambientColorCache.delete(ambientColorCache.keys().next().value);
          ambientColorCache.set(artUrl, [r, g, b]);
          setAmbientColor(r, g, b);
        } else {
          applyFallbackAmbientColor(fallbackSeed);
        }
      } catch {
        applyFallbackAmbientColor(fallbackSeed);
      }
    };
    img.onerror = () => applyFallbackAmbientColor(fallbackSeed);
    img.src = artUrl;
  }

  function stopVisualizerLoop() {
    if (vizRafId) {
      cancelAnimationFrame(vizRafId);
      vizRafId = null;
    }
  }

  function startVisualizerLoop() {
    stopVisualizerLoop();
    const canvas = $('np-visualizer');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bars = 28;
    const dataArr = state.analyser ? new Uint8Array(state.analyser.frequencyBinCount) : null;

    const draw = (ts) => {
      const sheetOpen = !$('now-playing-sheet')?.classList.contains('hidden');
      if (!state.settings.visualizerEnabled || !sheetOpen) {
        vizRafId = null;
        return;
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      let hasLiveFft = false;
      if (state.analyser && dataArr && !audio.paused) {
        state.analyser.getByteFrequencyData(dataArr);
        for (let i = 0; i < Math.min(bars, dataArr.length); i++) {
          if (dataArr[i] > 2) {
            hasLiveFft = true;
            break;
          }
        }
      }

      const gap = 4;
      const barW = (w - gap * (bars + 1)) / bars;
      const [ar, ag, ab] = ambientRgb;
      const brightR = Math.min(255, Math.round(ar * 1.9 + 30));
      const brightG = Math.min(255, Math.round(ag * 1.9 + 70));
      const brightB = Math.min(255, Math.round(ab * 1.9 + 40));

      for (let i = 0; i < bars; i++) {
        let norm = 0.08;
        if (!audio.paused) {
          if (hasLiveFft) {
            const bin = Math.min(dataArr.length - 1, Math.floor((i / bars) * (dataArr.length * 0.72)));
            norm = Math.max(0.08, dataArr[bin] / 255);
          } else {
            // Smooth ambient wave fallback when native HLS/non-EQ stream bypasses Web Audio
            const t = (ts || 0) * 0.004;
            const centerBoost = 1 - Math.abs(i - bars / 2) / (bars * 0.65);
            norm = Math.max(0.1, (0.28 + 0.32 * Math.sin(t + i * 0.55) + 0.18 * Math.cos(t * 1.6 - i * 0.35)) * centerBoost);
          }
        }
        const barH = Math.max(4, Math.round(norm * (h - 10)));
        const x = gap + i * (barW + gap);
        const y = h - barH - 4;
        ctx.fillStyle = `rgba(${brightR}, ${brightG}, ${brightB}, ${audio.paused ? 0.32 : 0.85})`;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, barW, barH, 3);
        else ctx.rect(x, y, barW, barH);
        ctx.fill();
      }

      if (!audio.paused) {
        vizRafId = requestAnimationFrame(draw);
      } else {
        vizRafId = null;
      }
    };

    vizRafId = requestAnimationFrame(draw);
  }

  function syncVisualizerState() {
    const enabled = state.settings.visualizerEnabled !== false;
    $('np-viz-btn')?.classList.toggle('active', enabled);
    const canvas = $('np-visualizer');
    if (canvas) canvas.classList.toggle('hidden', !enabled);
    const sheetOpen = !$('now-playing-sheet')?.classList.contains('hidden');
    if (enabled && sheetOpen) {
      startVisualizerLoop();
    } else {
      stopVisualizerLoop();
    }
  }

  $('np-viz-btn')?.addEventListener('click', () => {
    const next = !(state.settings.visualizerEnabled !== false);
    state.settings.visualizerEnabled = next;
    saveSettings();
    if (next && !state.audioCtx && state.currentItem?.type === 'song') {
      ensureAudioEqGraph();
    }
    syncVisualizerState();
    showToast(next ? 'Visualizer On' : 'Visualizer Off');
  });

  function saveEqState() {
    localStorage.setItem(EQ_KEY, JSON.stringify(state.eq));
  }

  function applyEqBands(bands, preset = 'custom') {
    state.eq = {
      ...state.eq,
      preset,
      bands: bands.slice()
    };
    saveEqState();
    const isNonFlat = bands.some((b) => b !== 0);
    if (isNonFlat || isVoiceBoostEffective() || state.audioCtx) {
      ensureAudioEqGraph();
      state.eqFilters.forEach((f, i) => {
        f.gain.value = bands[i] || 0;
      });
      applyVoiceBoostNodes();
    }
    renderEqModalState();
  }

  function renderEqModalState() {
    const isNonFlat = state.eq.bands.some((b) => b !== 0);
    const voiceEffective = isVoiceBoostEffective();
    const anyActive = isNonFlat || voiceEffective;
    $('btn-eq')?.classList.toggle('active', anyActive);
    $('np-eq-btn')?.classList.toggle('active', anyActive);
    document.querySelectorAll('#eq-presets .genre-chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.preset === state.eq.preset);
    });
    document.querySelectorAll('#eq-sliders .eq-range').forEach((inp) => {
      const idx = Number(inp.dataset.band);
      const v = state.eq.bands[idx] || 0;
      inp.value = String(v);
      const lbl = $(`eq-val-${idx}`);
      if (lbl) lbl.textContent = `${v > 0 ? '+' : ''}${v} dB`;
    });
    const vBtn = $('eq-voice-toggle');
    if (vBtn) {
      vBtn.classList.toggle('active', voiceEffective);
      vBtn.setAttribute('aria-pressed', String(voiceEffective));
      vBtn.textContent = state.eq.voiceBoost ? 'On' : voiceEffective ? 'Auto On' : 'Off';
    }
    const vAuto = $('eq-voice-auto');
    if (vAuto) vAuto.checked = Boolean(state.eq.voiceBoostAuto);
    const vStatus = $('eq-voice-status');
    if (vStatus) {
      vStatus.textContent = voiceEffective
        ? 'Active — evening out quiet voices & taming loud peaks (+2.8 dB makeup)'
        : 'Dynamic compressor + rumble filter for quiet audiobooks & uneven podcasts';
    }
  }

  $('eq-voice-toggle')?.addEventListener('click', () => {
    state.eq.voiceBoost = !state.eq.voiceBoost;
    saveEqState();
    syncVoiceBoostForPlayback();
    showToast(state.eq.voiceBoost ? 'Voice Boost enabled' : 'Voice Boost disabled');
  });

  $('eq-voice-auto')?.addEventListener('change', (e) => {
    state.eq.voiceBoostAuto = Boolean(e.target.checked);
    saveEqState();
    syncVoiceBoostForPlayback();
    showToast(
      state.eq.voiceBoostAuto
        ? 'Voice Boost will auto-enable for Podcasts & Audiobooks'
        : 'Voice Boost auto-mode off'
    );
  });

  function openEqModal() {
    renderEqModalState();
    $('eq-modal').classList.remove('hidden');
  }

  $('btn-eq').addEventListener('click', openEqModal);
  $('np-eq-btn').addEventListener('click', openEqModal);
  $('eq-modal-close').addEventListener('click', () => $('eq-modal').classList.add('hidden'));
  $('eq-modal').addEventListener('click', (e) => {
    if (e.target.id === 'eq-modal') $('eq-modal').classList.add('hidden');
  });

  document.querySelectorAll('#eq-presets .genre-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset;
      if (EQ_PRESETS[preset]) {
        applyEqBands(EQ_PRESETS[preset], preset);
        showToast(`EQ: ${btn.textContent}`);
      }
    });
  });

  document.querySelectorAll('#eq-sliders .eq-range').forEach((inp) => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.band);
      const next = state.eq.bands.slice();
      next[idx] = Number(inp.value);
      applyEqBands(next, 'custom');
    });
  });

  // --- Offline / Flight Mode Track & Podcast Caching ---
  function formatMB(bytes) {
    const mb = (Number(bytes) || 0) / (1024 * 1024);
    return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
  }

  function getOfflineBreakdown() {
    let songCount = 0;
    let songBytes = 0;
    let podCount = 0;
    let podBytes = 0;
    let bookCount = 0;
    let bookBytes = 0;
    for (const item of Object.values(state.offlineSongs || {})) {
      if (!item) continue;
      const sz = Number(item.sizeBytes || 0);
      if (item.kind === 'audiobook' || (item.kind === 'podcast' && String(item.showId || '').startsWith('lv-'))) {
        bookCount += 1;
        bookBytes += sz;
      } else if (item.kind === 'podcast') {
        podCount += 1;
        podBytes += sz;
      } else {
        songCount += 1;
        songBytes += sz;
      }
    }
    return {
      songCount,
      songBytes,
      podCount,
      podBytes,
      bookCount,
      bookBytes,
      totalBytes: songBytes + podBytes + bookBytes
    };
  }

  function offlineSongStreamUrl(id) {
    const params = { id };
    const br = Number(state.settings?.offlineBitRate ?? 192);
    if (br > 0) {
      params.maxBitRate = br;
      params.format = 'mp3';
    }
    return buildSubsonicUrl('stream', params);
  }

  function isCapExceeded(currentBytes, addBytes = 0) {
    const capMB = Number(state.settings?.offlineCapMB ?? 500);
    if (!capMB || capMB <= 0) return false;
    return currentBytes + addBytes > capMB * 1024 * 1024;
  }

  function isBookCapExceeded(currentBookBytes, addBytes = 0) {
    const capMB = Number(state.settings?.offlineBooksCapMB ?? 2048);
    if (!capMB || capMB <= 0) return false;
    return currentBookBytes + addBytes > capMB * 1024 * 1024;
  }

  async function cacheSongsOffline(songs, btnEl = null) {
    if (!('caches' in window)) {
      showToast('Offline caching requires HTTPS (use your Tailscale HTTPS link)');
      return;
    }
    if (!songs || !songs.length) return;
    navigator.storage?.persist?.().catch(() => {});

    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = `Caching 0/${songs.length}...`;
    }
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE);
      let done = 0;
      let hitCap = false;
      for (const song of songs) {
        const mapKey = String(song.id);
        const cacheUrl = `/offline-audio/song-${encodeURIComponent(song.id)}`;
        const stats = getOfflineBreakdown();
        if (!state.offlineSongs[mapKey] && isCapExceeded(stats.totalBytes)) {
          hitCap = true;
          break;
        }
        let sizeBytes = state.offlineSongs[mapKey]?.sizeBytes || 0;
        const existing = await cache.match(cacheUrl);
        if (!existing) {
          const res = await fetch(offlineSongStreamUrl(song.id));
          if (res.ok) {
            const blob = await res.blob();
            sizeBytes = blob.size;
            if (isCapExceeded(stats.totalBytes, sizeBytes)) {
              hitCap = true;
              break;
            }
            await cache.put(
              cacheUrl,
              new Response(blob, {
                status: 200,
                headers: { 'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg' }
              })
            );
          }
        }
        state.offlineSongs[mapKey] = {
          kind: 'song',
          cacheUrl,
          id: song.id,
          title: song.title,
          artist: song.artist || '',
          album: song.album || '',
          duration: song.duration || 0,
          coverArt: song.coverArt || '',
          sizeBytes
        };
        done += 1;
        if (btnEl) btnEl.textContent = `Caching ${done}/${songs.length}...`;
      }
      localStorage.setItem(OFFLINE_SONGS_KEY, JSON.stringify(state.offlineSongs));
      if (hitCap) {
        showToast(`Saved ${done} track(s) — reached your ${state.settings.offlineCapMB} MB storage cap`);
      } else {
        showToast(`Saved ${done} tracks for offline listening!`);
      }
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = hitCap ? 'Cap Reached' : '✓ Saved Offline';
      }
    } catch (err) {
      showToast(`Offline cache failed: ${err.message}`);
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = '↓ Save Offline';
      }
    }
  }

  async function cachePodcastEpisodeOffline(ep, show, btnEl = null) {
    if (!('caches' in window)) {
      showToast('Offline caching requires HTTPS');
      return;
    }
    const mapKey = `pod:${ep.guid}`;
    const cacheUrl = `/offline-audio/pod-${encodeURIComponent(ep.audioUrl)}`;
    const stats = getOfflineBreakdown();
    if (!state.offlineSongs[mapKey] && isCapExceeded(stats.totalBytes)) {
      showToast(`Storage cap (${state.settings.offlineCapMB} MB) reached — adjust in Settings`);
      return;
    }
    navigator.storage?.persist?.().catch(() => {});
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = '...';
    }
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE);
      const res = await fetch(`/api/radio-proxy?url=${encodeURIComponent(ep.audioUrl)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (isCapExceeded(stats.totalBytes, blob.size)) {
        showToast(`Episode (${formatMB(blob.size)}) exceeds your ${state.settings.offlineCapMB} MB cap`);
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = '↓';
        }
        return;
      }
      await cache.put(
        cacheUrl,
        new Response(blob, {
          status: 200,
          headers: { 'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg' }
        })
      );
      state.offlineSongs[mapKey] = {
        kind: 'podcast',
        cacheUrl,
        guid: ep.guid,
        title: ep.title,
        showId: show?.id || '',
        showTitle: show?.title || 'Podcast',
        feedUrl: show?.feedUrl || '',
        audioUrl: ep.audioUrl,
        artworkUrl: ep.artworkUrl || show?.artworkUrl || '',
        duration: ep.duration || 0,
        sizeBytes: blob.size
      };
      localStorage.setItem(OFFLINE_SONGS_KEY, JSON.stringify(state.offlineSongs));
      showToast(`Saved "${ep.title}" (${formatMB(blob.size)}) offline`);
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = '✓ Off';
      }
    } catch (err) {
      showToast(`Offline download failed: ${err.message}`);
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = '↓';
      }
    }
  }

  async function cacheAudiobookOffline(book, btnEl = null) {
    if (!('caches' in window)) {
      showToast('Offline caching requires HTTPS (use your Tailscale HTTPS link)');
      return;
    }
    const tracks = book?.tracks || [];
    if (!tracks.length) {
      showToast('No audio tracks to cache');
      return;
    }
    const mapKey = `abs:${book.id}`;
    const stats = getOfflineBreakdown();
    if (!state.offlineSongs[mapKey] && (isBookCapExceeded(stats.bookBytes) || isCapExceeded(stats.totalBytes))) {
      showToast('Audiobook or total storage cap reached — adjust in Settings');
      return;
    }
    navigator.storage?.persist?.().catch(() => {});
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = `Downloading 0/${tracks.length}...`;
    }
    const cacheUrls = [];
    let totalBookBytes = 0;
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE);
      for (let i = 0; i < tracks.length; i += 1) {
        const tr = tracks[i];
        const cacheUrl = `/offline-audio/abs-${encodeURIComponent(tr.contentUrl)}`;
        if (btnEl) btnEl.textContent = tracks.length > 1 ? `Downloading ${i + 1}/${tracks.length}...` : 'Downloading...';
        const res = await fetch(absStreamUrl(tr.contentUrl));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const curStats = getOfflineBreakdown();
        if (isBookCapExceeded(curStats.bookBytes + totalBookBytes, blob.size)) {
          for (const u of cacheUrls) await cache.delete(u);
          showToast(`Book (${formatMB(totalBookBytes + blob.size)}) exceeds your Audiobooks cap — increase in Settings`);
          if (btnEl) {
            btnEl.disabled = false;
            btnEl.textContent = '↓ Save Offline';
          }
          return;
        }
        if (isCapExceeded(curStats.totalBytes + totalBookBytes, blob.size)) {
          for (const u of cacheUrls) await cache.delete(u);
          showToast(`Book (${formatMB(totalBookBytes + blob.size)}) exceeds your total storage cap — increase in Settings`);
          if (btnEl) {
            btnEl.disabled = false;
            btnEl.textContent = '↓ Save Offline';
          }
          return;
        }
        await cache.put(
          cacheUrl,
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': res.headers.get('Content-Type') || 'audio/mp4',
              'Accept-Ranges': 'bytes'
            }
          })
        );
        cacheUrls.push(cacheUrl);
        totalBookBytes += blob.size;
      }
      state.offlineSongs[mapKey] = {
        kind: 'audiobook',
        bookId: book.id,
        id: book.id,
        title: book.title || 'Audiobook',
        author: book.author || 'Audiobook',
        narrator: book.narrator || '',
        description: book.description || '',
        duration: book.duration || 0,
        tracks: tracks.map((t) => ({
          index: t.index,
          title: t.title,
          duration: t.duration,
          startOffset: t.startOffset,
          contentUrl: t.contentUrl
        })),
        chapters: (book.chapters || []).map((c) => ({
          id: c.id,
          title: c.title,
          start: c.start,
          end: c.end
        })),
        cacheUrls,
        sizeBytes: totalBookBytes
      };
      localStorage.setItem(OFFLINE_SONGS_KEY, JSON.stringify(state.offlineSongs));
      showToast(`Saved "${book.title}" (${formatMB(totalBookBytes)}) offline`);
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = `✓ Saved Offline (${formatMB(totalBookBytes)})`;
      }
    } catch (err) {
      if ('caches' in window && cacheUrls.length) {
        const cache = await caches.open(OFFLINE_AUDIO_CACHE);
        for (const u of cacheUrls) await cache.delete(u);
      }
      showToast(`Audiobook download failed: ${err.message}`);
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = '↓ Save Offline';
      }
    }
  }

  async function removeOfflineItem(mapKey, silent = false) {
    const item = state.offlineSongs[mapKey];
    if (!item) return;
    if ('caches' in window) {
      try {
        const cache = await caches.open(OFFLINE_AUDIO_CACHE);
        if (item.cacheUrl) await cache.delete(item.cacheUrl);
        if (Array.isArray(item.cacheUrls)) {
          for (const u of item.cacheUrls) await cache.delete(u);
        }
        if (item.id && item.kind !== 'audiobook') await cache.delete(`/offline-audio/${encodeURIComponent(item.id)}`);
      } catch {
        // ignore
      }
    }
    delete state.offlineSongs[mapKey];
    localStorage.setItem(OFFLINE_SONGS_KEY, JSON.stringify(state.offlineSongs));
    if (!silent) showToast(`Removed "${item.title}" from offline cache`);
  }

  async function clearOfflineAudioCache(kind = 'all') {
    if (kind === 'all') {
      if ('caches' in window) await caches.delete(OFFLINE_AUDIO_CACHE);
      state.offlineSongs = {};
      localStorage.removeItem(OFFLINE_SONGS_KEY);
      showToast('All offline audio cleared');
      return;
    }
    const keys = Object.keys(state.offlineSongs).filter((k) => {
      const item = state.offlineSongs[k];
      if (!item) return false;
      const isBook = item.kind === 'audiobook' || (item.kind === 'podcast' && String(item.showId || '').startsWith('lv-'));
      if (kind === 'audiobook') return isBook;
      if (kind === 'podcast') return item.kind === 'podcast' && !isBook;
      return item.kind !== 'podcast' && !isBook;
    });
    for (const k of keys) {
      await removeOfflineItem(k, true);
    }
    const label = kind === 'audiobook' ? 'audiobook(s)' : kind === 'podcast' ? 'podcast episode(s)' : 'music track(s)';
    showToast(`Cleared ${keys.length} cached ${label}`);
  }

  // --- Shared UI Builders ---
  function createAlbumCard(album) {
    const card = document.createElement('div');
    card.className = 'media-card';
    const art = coverUrl(album.coverArt || album.id, 300);
    card.innerHTML = `
      <div class="media-card-art-wrap">
        <img class="media-card-art" src="${art}" loading="lazy" alt="" />
        <button class="media-card-play" aria-label="Play album">
          <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
        </button>
      </div>
      <div class="media-card-title">${escapeHtml(album.name || album.title)}</div>
      <div class="media-card-sub">${escapeHtml(album.artist || '')}</div>
    `;
    card.addEventListener('click', () => navigate('album', { id: album.id }));
    card.querySelector('.media-card-play').addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const res = await api('getAlbum', { id: album.id });
        playSongList(res.album?.song || [], 0);
      } catch {
        showToast('Could not load album');
      }
    });
    return card;
  }

  function getHomeRadioStations() {
    if (!state.radios.length) return [];
    const byId = new Map(state.radios.map((r) => [String(r.id), r]));
    const picked = [];
    const seen = new Set();

    const addIfValid = (station) => {
      if (!station || seen.has(String(station.id))) return;
      seen.add(String(station.id));
      picked.push(station);
    };

    // 1. Currently playing radio station first
    if (state.currentItem?.type === 'radio') {
      addIfValid(byId.get(String(state.currentItem.id)) || state.currentItem);
    }
    // 2. Most recently played stations
    for (const id of state.recentRadioIds) {
      if (picked.length >= 4) break;
      addIfValid(byId.get(id));
    }
    // 3. Fill up to 4 with pinned / remaining stations
    for (const id of state.pinnedRadioIds) {
      if (picked.length >= 4) break;
      addIfValid(byId.get(id));
    }
    for (const r of state.radios) {
      if (picked.length >= 4) break;
      addIfValid(r);
    }
    return picked.slice(0, 4);
  }

  function updateHomeLiveRadioSlot() {
    const slot = $('home-live-radio-slot');
    if (!slot) return;
    const stations = getHomeRadioStations();
    if (!stations.length) {
      slot.innerHTML = '';
      slot.classList.add('hidden');
      return;
    }

    const desiredKey = stations.map((s) => String(s.id)).join(',');
    if (slot.dataset.stationKey !== desiredKey) {
      slot.dataset.stationKey = desiredKey;
      slot.innerHTML = `
        <div class="section-header">
          <h2>Live Radio</h2>
          <button class="btn-ghost-sm" id="home-see-radio">See all</button>
        </div>
        <div class="radio-grid"></div>
      `;
      const grid = slot.querySelector('.radio-grid');
      stations.forEach((st) => {
        const colorIdx = Math.max(0, state.radios.findIndex((r) => String(r.id) === String(st.id)));
        grid.appendChild(createRadioCard(st, colorIdx));
      });
      slot.querySelector('#home-see-radio').addEventListener('click', () => navigate('radio'));
    }
    slot.classList.remove('hidden');
  }

  function syncActiveRadioCards() {
    if (state.view === 'home') {
      updateHomeLiveRadioSlot();
    }

    const activeRadioId =
      state.currentItem?.type === 'radio' && !audio.paused ? String(state.currentItem.id) : null;
    const meta = state.radioNowPlaying;
    const nowText = meta?.artist && meta?.title
      ? `♪ ${meta.artist} — ${meta.title}`
      : meta?.title
        ? `♪ ${meta.title}`
        : '';

    document.querySelectorAll('.radio-card[data-radio-id]').forEach((card) => {
      const isPlaying = activeRadioId !== null && card.dataset.radioId === activeRadioId;
      const inHome = Boolean(card.closest('#home-live-radio-slot'));
      card.classList.toggle('is-playing', isPlaying);
      card.classList.toggle('is-dimmed', inHome && activeRadioId !== null && !isPlaying);

      const badge = card.querySelector('.live-badge');
      if (badge) {
        badge.classList.toggle('active', isPlaying);
        badge.innerHTML = isPlaying
          ? `<span class="live-dot"></span>PLAYING LIVE<span class="eq-bars"><span></span><span></span><span></span></span>`
          : inHome
            ? `RECENT`
            : `RADIO`;
      }
      const nowEl = card.querySelector('.radio-card-now');
      const urlEl = card.querySelector('.radio-card-url');
      if (nowEl && urlEl) {
        if (isPlaying && nowText) {
          nowEl.textContent = nowText;
          nowEl.classList.remove('hidden');
          urlEl.classList.add('hidden');
        } else {
          nowEl.textContent = '';
          nowEl.classList.add('hidden');
          urlEl.classList.remove('hidden');
        }
      }
    });
  }

  function createRadioCard(station, idx) {
    const card = document.createElement('div');
    const isPinned = state.pinnedRadioIds.includes(String(station.id));
    card.className = 'radio-card';
    card.dataset.radioId = String(station.id);
    card.style.background = RADIO_GRADIENTS[idx % RADIO_GRADIENTS.length];
    card.innerHTML = `
      <div class="radio-card-top">
        <span class="live-badge">RADIO</span>
        <div class="radio-card-actions">
          <button class="radio-pin-btn${isPinned ? ' pinned' : ''}" title="${isPinned ? 'Unpin station' : 'Pin station to top'}" aria-label="Pin station">
            <svg viewBox="0 0 24 24"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
          </button>
          <button class="radio-edit-btn" title="Edit station & technical settings" aria-label="Edit station">
            <svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
          </button>
          <button class="radio-delete-btn" title="Remove station" aria-label="Remove station">
            <svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>
        </div>
      </div>
      <div>
        <div class="radio-card-name">${escapeHtml(station.name)}</div>
        <div class="radio-card-now hidden"></div>
        <div class="radio-card-url">${escapeHtml(station.streamUrl)}</div>
        ${renderRadioHealthBadgeHtml(station.id)}
      </div>
    `;
    card.addEventListener('click', () => playRadioStation(station));
    card.querySelector('.radio-pin-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      togglePinRadio(station.id);
    });
    card.querySelector('.radio-edit-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      openEditRadioModal(station);
    });
    card.querySelector('.radio-delete-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm(`Delete "${station.name}" from your stations?`)) return;
      try {
        await deleteUserStation(station.id);
        showToast('Station deleted');
        await loadRadios();
        if (state.view === 'radio') renderRadio();
        else if (state.view === 'home') renderHome();
      } catch (err) {
        showToast(`Delete failed: ${err.message}`);
      }
    });
    return card;
  }

  function createTrackRow(song, idx, allSongs, playlistCtx = null) {
    const row = document.createElement('div');
    const isActive = state.currentItem?.type === 'song' && state.currentItem.id === song.id;
    row.className = `track-row${isActive ? ' active' : ''}`;
    row.innerHTML = `
      <div class="track-num">${song.track || idx + 1}</div>
      <div class="track-info">
        <div class="track-title">${escapeHtml(song.title)}</div>
        <div class="track-artist">${escapeHtml(song.artist || '')}</div>
      </div>
      <div class="track-duration">${formatTime(song.duration)}</div>
      <div class="track-actions">
        <button class="icon-btn song-radio-row-btn" title="Start AI Song Radio from this track" aria-label="Song Radio">
          <svg viewBox="0 0 24 24"><path d="M12 2l2.1 6.2L20 10l-5.9 1.8L12 18l-2.1-6.2L4 10l5.9-1.8L12 2z"/></svg>
        </button>
        <button class="icon-btn add-pl-btn" title="Add to playlist" aria-label="Add to playlist">
          <svg viewBox="0 0 24 24"><path d="M14 10H2v2h12v-2zm0-4H2v2h12V6zm4 8v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zM2 16h8v-2H2v2z"/></svg>
        </button>
        ${playlistCtx ? `<button class="icon-btn remove-pl-btn" title="Remove from playlist" aria-label="Remove from playlist"><svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button>` : ''}
        <button class="icon-btn star-btn${song.starred ? ' starred' : ''}" aria-label="Favorite">
          <svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
        </button>
      </div>
    `;
    row.addEventListener('click', () => playSongList(allSongs, idx));
    row.querySelector('.song-radio-row-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      startSongRadio(song);
    });
    row.querySelector('.add-pl-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      openAddToPlaylistModal([song.id], song.title);
    });
    if (playlistCtx) {
      row.querySelector('.remove-pl-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await api('updatePlaylist', { playlistId: playlistCtx.playlistId, songIndexToRemove: idx });
          showToast('Removed from playlist');
          loadPlaylistsSidebar();
          renderPlaylist(playlistCtx.playlistId);
        } catch (err) {
          showToast(`Remove failed: ${err.message}`);
        }
      });
    }
    row.querySelector('.star-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      const starred = Boolean(song.starred);
      try {
        await api(starred ? 'unstar' : 'star', { id: song.id });
        song.starred = starred ? null : new Date().toISOString();
        e.currentTarget.classList.toggle('starred', !starred);
        showToast(starred ? 'Removed from Favorites' : 'Saved to Favorites');
      } catch {
        showToast('Could not update favorite');
      }
    });
    return row;
  }

  // --- Views ---
  async function renderHome() {
    $('topbar-title').textContent = 'Home';
    const vc = $('view-container');
    vc.innerHTML = `<div class="greeting">${getGreeting()}</div><p style="color:var(--text-secondary)">Loading your library...</p>`;

    try {
      const [recentRes, newestRes, frequentRes] = await Promise.all([
        api('getAlbumList2', { type: 'recent', size: 6 }),
        api('getAlbumList2', { type: 'newest', size: 12 }),
        api('getAlbumList2', { type: 'frequent', size: 12 }),
        loadRadios(),
        loadPodcastState(),
        loadAbsLibrary()
      ]);

      const recent = recentRes.albumList2?.album || [];
      const newest = newestRes.albumList2?.album || [];
      const frequent = frequentRes.albumList2?.album || [];

      vc.innerHTML = `
        <div class="greeting">${getGreeting()}</div>
        <div class="mobile-quick-hubs" id="mobile-quick-hubs">
          <button type="button" class="mobile-hub-pill" data-mhub="local-shows">📍 ${escapeHtml(shortCityLabel(localShowsCity))} This Week</button>
          <button type="button" class="mobile-hub-pill" data-mhub="concerts">🎸 Live Concerts</button>
          <button type="button" class="mobile-hub-pill" data-mhub="audiobooks">📚 Audiobooks</button>
          <button type="button" class="mobile-hub-pill" data-mhub="driving">🚗 Driving Mode</button>
          <button type="button" class="mobile-hub-pill" data-mhub="queue">☰ Queue</button>
          <button type="button" class="mobile-hub-pill" data-mhub="stats">📊 Stats</button>
          <button type="button" class="mobile-hub-pill" data-mhub="guide">📖 Quick Start</button>
        </div>
      `;

      vc.querySelectorAll('[data-mhub]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = btn.dataset.mhub;
          if (target === 'local-shows') openBostonShowsModal();
          else if (target === 'driving') openDrivingMode();
          else navigate(target);
        });
      });

      // Quick Picks (recent albums only)
      if (state.settings.showQuickPicks && recent.length) {
        const qGrid = document.createElement('div');
        qGrid.className = 'quick-grid';
        recent.slice(0, 6).forEach((album) => {
          const btn = document.createElement('button');
          btn.className = 'quick-card';
          btn.innerHTML = `
            <img class="quick-card-art" src="${coverUrl(album.coverArt || album.id, 150)}" alt="" />
            <div class="quick-card-title">${escapeHtml(album.name)}</div>
          `;
          btn.addEventListener('click', () => navigate('album', { id: album.id }));
          qGrid.appendChild(btn);
        });
        vc.appendChild(qGrid);
      }

      // Live Radio slot (shows last 4 played, active highlighted)
      const liveSlot = document.createElement('section');
      liveSlot.id = 'home-live-radio-slot';
      liveSlot.className = 'section home-live-wrap hidden';
      vc.appendChild(liveSlot);

      // Just Downloaded strip (newest Soulseek / SSD tracks, 1-click play)
      const justDlSlot = document.createElement('section');
      justDlSlot.id = 'home-just-downloaded-slot';
      justDlSlot.className = 'section hidden';
      vc.appendChild(justDlSlot);
      fetch('/api/recent-downloads?limit=8', { headers: userApiHeaders() })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const items = data?.items || [];
          if (!items.length || state.view !== 'home') return;
          justDlSlot.classList.remove('hidden');
          justDlSlot.innerHTML = `
            <div class="section-header">
              <h2>⬇️ Just Downloaded</h2>
              <button type="button" class="btn-ghost-sm" id="home-open-dl-drawer">Downloads</button>
            </div>
            <div class="just-dl-strip"></div>
          `;
          justDlSlot.querySelector('#home-open-dl-drawer')?.addEventListener('click', openSlskdDrawer);
          const strip = justDlSlot.querySelector('.just-dl-strip');
          items.forEach((it) => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'just-dl-card';
            card.innerHTML = `
              <div class="just-dl-top">
                <span class="just-dl-ext">${escapeHtml(it.ext || 'AUDIO')}</span>
                <span class="just-dl-time">${formatRelativeTime(it.mtimeMs)}</span>
              </div>
              <div class="just-dl-title">${escapeHtml(it.title)}</div>
              <div class="just-dl-artist">${escapeHtml(it.artist || 'Unknown Artist')}</div>
            `;
            card.addEventListener('click', async () => {
              const song = await findSongInNavidrome(it.artist, it.title, true);
              if (song) {
                playSongList([song], 0);
                showToast(`Playing "${song.title}"`);
              } else {
                showToast(`"${it.title}" is indexing in Navidrome — scanning now…`);
                api('startScan').catch(() => {});
              }
            });
            strip.appendChild(card);
          });
        })
        .catch(() => {});

      // Continue Listening (Audiobooks + Podcasts, merged by most recently played)
      if (state.settings.showPodcastsOnHome !== false) {
        const continueItems = getContinueListeningItems().slice(0, 6);
        if (continueItems.length) {
          const pSec = document.createElement('section');
          pSec.className = 'section';
          pSec.innerHTML = `
            <div class="section-header">
              <h2>Continue Listening</h2>
              <div style="display:flex;gap:8px">
                <button class="btn-ghost-sm" id="home-see-audiobooks">Audiobooks</button>
                <button class="btn-ghost-sm" id="home-see-podcasts">Podcasts</button>
              </div>
            </div>
            <div class="pod-continue-grid"></div>
          `;
          const pGrid = pSec.querySelector('.pod-continue-grid');
          continueItems.forEach((entry) => {
            if (entry.kind === 'abs') {
              pGrid.appendChild(createContinueAudiobookCard(entry.book, entry.prog, true));
            } else {
              pGrid.appendChild(createContinuePodcastCard(entry.prog, true));
            }
          });
          pSec.querySelector('#home-see-audiobooks').addEventListener('click', () => navigate('audiobooks'));
          pSec.querySelector('#home-see-podcasts').addEventListener('click', () => navigate('podcasts'));
          vc.appendChild(pSec);
        }
      }

      // Recently Added Albums
      if (newest.length) {
        const sec = document.createElement('section');
        sec.className = 'section';
        sec.innerHTML = `<div class="section-header"><h2>Recently Added</h2></div><div class="card-grid"></div>`;
        const grid = sec.querySelector('.card-grid');
        newest.forEach((a) => grid.appendChild(createAlbumCard(a)));
        vc.appendChild(sec);
      }

      // Most Played
      if (frequent.length) {
        const sec = document.createElement('section');
        sec.className = 'section';
        sec.innerHTML = `<div class="section-header"><h2>Jump Back In</h2></div><div class="card-grid"></div>`;
        const grid = sec.querySelector('.card-grid');
        frequent.forEach((a) => grid.appendChild(createAlbumCard(a)));
        vc.appendChild(sec);
      }

      syncActiveRadioCards();
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Couldn't load Home</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  function radioHistoryJobKey(entry) {
    return `${String(entry?.artist || '').trim().toLowerCase()}|${String(entry?.title || '').trim().toLowerCase()}`;
  }

  function normTrackTokens(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !['the', 'and', 'feat', 'ft', 'remaster', 'remastered', 'live'].includes(w));
  }

  async function findSongInNavidrome(artist, title, forceRefresh = false) {
    const key = radioHistoryJobKey({ artist, title });
    if (!title) return null;
    if (!forceRefresh && key in state.radioLibraryMatches && state.radioLibraryMatches[key] !== 'checking') {
      return state.radioLibraryMatches[key] || null;
    }
    if (!forceRefresh && state.radioLibraryMatches[key] === 'checking') {
      return null;
    }
    state.radioLibraryMatches[key] = 'checking';
    try {
      const cleanTitle = cleanSoulseekQuery('', title) || title;
      const sub = await api('search3', { query: cleanTitle, songCount: 15, artistCount: 0, albumCount: 0 });
      const songs = sub?.searchResult3?.song || [];
      const titleToks = normTrackTokens(title);
      const artistToks = normTrackTokens(artist);

      let best = null;
      let bestScore = 0;
      for (const s of songs) {
        const sTitle = String(s.title || '').toLowerCase();
        const sArtist = String(s.artist || '').toLowerCase();
        if (!titleToks.length) continue;
        const tHits = titleToks.filter((t) => sTitle.includes(t)).length;
        const tRatio = tHits / titleToks.length;
        if (tRatio < 0.75) continue;
        let score = tRatio * 60;
        if (artistToks.length) {
          const aHits = artistToks.filter((a) => sArtist.includes(a)).length;
          const aRatio = aHits / artistToks.length;
          if (aRatio < 0.5) continue;
          score += aRatio * 40;
        }
        if (score > bestScore) {
          bestScore = score;
          best = s;
        }
      }
      state.radioLibraryMatches[key] = best || false;
      return best;
    } catch {
      delete state.radioLibraryMatches[key];
      return null;
    }
  }

  async function checkLiveRadioLibraryMatch(meta) {
    if (!meta?.title) return;
    const song = await findSongInNavidrome(meta.artist, meta.title);
    const cur = state.radioNowPlaying;
    if (!cur || radioHistoryJobKey(cur) !== radioHistoryJobKey(meta)) return;
    const label = song ? '▶ In Library' : 'Soulseek ↗';
    const pBtn = $('player-slsk-btn');
    const npBtn = $('np-slsk-btn');
    if (pBtn) {
      pBtn.textContent = label;
      pBtn.classList.toggle('is-in-library', Boolean(song));
    }
    if (npBtn) {
      npBtn.textContent = label;
      npBtn.classList.toggle('is-in-library', Boolean(song));
    }
  }

  function checkRadioHistoryLibraryMatches() {
    const unchecked = state.radioHistory.filter((e) => {
      const k = radioHistoryJobKey(e);
      return !(k in state.radioLibraryMatches);
    });
    if (!unchecked.length) return;
    let changed = false;
    Promise.all(
      unchecked.slice(0, 15).map(async (entry) => {
        const match = await findSongInNavidrome(entry.artist, entry.title);
        if (match) changed = true;
      })
    ).then(() => {
      if (changed && state.view === 'radio') renderRadioHistoryList();
    });
  }

  async function triggerNavidromeScanAndAwaitTrack(key, artist, title) {
    try {
      await api('startScan');
    } catch {
      // ignore if user lacks scan permission; scheduled scan will still pick it up
    }
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, i === 0 ? 2500 : 3000));
      const song = await findSongInNavidrome(artist, title, true);
      if (song) {
        const cur = state.radioDownloadJobs[key];
        if (cur) {
          cur.status = 'ready';
          cur.percent = 100;
        }
        showToast(`"${title}" is ready in your library — click to play!`);
        if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
        return;
      }
    }
    const cur = state.radioDownloadJobs[key];
    if (cur && cur.status === 'scanning') {
      cur.status = 'completed';
      if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
    }
  }

  function pollRadioDownloadStatus(key, slskdUrl, username, filename) {
    const job = state.radioDownloadJobs[key];
    if (!job) return;
    if (job.timer) clearInterval(job.timer);
    let ticks = 0;
    job.timer = setInterval(async () => {
      ticks += 1;
      const cur = state.radioDownloadJobs[key];
      if (!cur || cur.status === 'completed' || cur.status === 'scanning' || cur.status === 'ready' || cur.status === 'error' || ticks > 60) {
        clearInterval(job.timer);
        return;
      }
      try {
        const qs = new URLSearchParams({ slskdUrl: slskdUrl || '', username: username || '', filename: filename || '' });
        const r = await fetch(`/api/slskd-download-status?${qs.toString()}`, { headers: userApiHeaders() });
        const data = await r.json();
        if (data.completed) {
          cur.status = 'scanning';
          cur.percent = 100;
          clearInterval(job.timer);
          showToast(`Downloaded "${cur.title}" — syncing Navidrome library…`);
          if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
          triggerNavidromeScanAndAwaitTrack(key, cur.artist, cur.title);
        } else if (data.failed) {
          cur.status = 'error';
          cur.reason = data.state || 'Transfer failed';
          clearInterval(job.timer);
          if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
        } else if (data.found) {
          cur.status = 'downloading';
          cur.percent = Number(data.percentComplete || 0);
          if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 2500);
  }

  async function autoDownloadRadioTrack(entry) {
    const key = radioHistoryJobKey(entry);
    const libSong = state.radioLibraryMatches[key];
    if (libSong && typeof libSong === 'object') {
      playSongList([libSong], 0);
      showToast(`Playing "${libSong.title}" from your library`);
      return;
    }

    const existing = state.radioDownloadJobs[key];
    if (existing && (existing.status === 'searching' || existing.status === 'downloading' || existing.status === 'scanning')) {
      return;
    }
    if (existing && (existing.status === 'not_found' || existing.status === 'error')) {
      openInSoulseek(entry.artist, entry.title);
      return;
    }

    const base = getEffectiveSlskdUrl();
    const query = cleanSoulseekQuery(entry.artist, entry.title) || [entry.artist, entry.title].filter(Boolean).join(' ');
    state.radioDownloadJobs[key] = {
      status: 'searching',
      title: entry.title,
      artist: entry.artist,
      percent: 0,
      format: ''
    };
    if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
    showToast(`Searching Soulseek for "${entry.title}"...`);

    try {
      const r = await fetch('/api/slskd-auto-download', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          artist: entry.artist || '',
          title: entry.title || '',
          query,
          slskdUrl: base
        })
      });
      const res = await r.json();
      if (!r.ok) throw new Error(res.error || 'Auto-download failed');

      if (res.queued && res.file) {
        const fmt = res.file.ext === 'FLAC'
          ? 'FLAC'
          : res.file.bitRate
            ? `${res.file.bitRate}k ${res.file.ext}`
            : res.file.ext || '';
        state.radioDownloadJobs[key] = {
          status: 'downloading',
          title: entry.title,
          artist: entry.artist,
          percent: 0,
          format: fmt,
          username: res.file.username,
          filename: res.file.filename,
          shortName: res.file.shortName
        };
        state.stats.soulseekDownloads += 1;
        saveStats();
        showToast(`Downloading ${res.file.shortName}${fmt ? ` (${fmt})` : ''}…`);
        if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
        pollRadioDownloadStatus(key, base, res.file.username, res.file.filename);
      } else {
        state.radioDownloadJobs[key] = {
          status: 'not_found',
          title: entry.title,
          artist: entry.artist,
          reason: res.reason || 'No auto-match found'
        };
        showToast(`No auto-match for "${entry.title}" — click Browse to pick manually`);
        if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
      }
    } catch (err) {
      state.radioDownloadJobs[key] = {
        status: 'error',
        title: entry.title,
        artist: entry.artist,
        reason: err.message
      };
      showToast(`Soulseek error: ${err.message}`);
      if (state.view === 'radio') renderRadioHistoryList(); if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
    }
  }

  async function autoDownloadFullAlbum(entry) {
    const key = radioHistoryJobKey(entry);
    const cur = state.radioAlbumJobs[key];
    if (cur && (cur.status === 'searching' || cur.status === 'queued')) return;

    state.radioAlbumJobs[key] = { status: 'searching' };
    if (state.view === 'radio') renderRadioHistoryList();
    if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
    showToast(`Finding full album for "${entry.title}" on Soulseek…`);

    try {
      const r = await fetch('/api/slskd-auto-album', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          artist: entry.artist || '',
          title: entry.title || '',
          album: entry.album || '',
          slskdUrl: getEffectiveSlskdUrl()
        })
      });
      const res = await r.json();
      if (!r.ok) throw new Error(res.error || 'Album lookup failed');

      if (res.queued) {
        state.radioAlbumJobs[key] = {
          status: 'queued',
          album: res.album,
          trackCount: res.trackCount,
          format: res.format
        };
        state.stats.soulseekDownloads += Number(res.trackCount || 1);
        saveStats();
        showToast(`Queued full album "${res.album}" (${res.trackCount} ${res.format || ''} tracks) — check Downloads drawer!`);
        refreshSlskdBadge();
        setTimeout(() => { api('startScan').catch(() => {}); }, 25000);
      } else {
        state.radioAlbumJobs[key] = { status: 'not_found', reason: res.reason };
        showToast(res.reason || 'No complete album folder found — try Browse');
      }
    } catch (err) {
      state.radioAlbumJobs[key] = { status: 'error', reason: err.message };
      showToast(`Album download error: ${err.message}`);
    }

    if (state.view === 'radio') renderRadioHistoryList();
    if (state.aiPlaylist && !$('ai-playlist-modal')?.classList.contains('hidden')) renderAiPlaylistResults(); updateNowPlayingAlbumBtns(state.currentItem?.type === 'radio', state.radioNowPlaying);
  }

  function renderRadioHistoryList() {
    const wrap = $('radio-history-container');
    if (!wrap) return;
    if (!state.radioHistory.length) {
      wrap.innerHTML = '';
      return;
    }
    wrap.innerHTML = `
      <section class="section history-section">
        <div class="section-header">
          <div>
            <h2>Recently Heard on Radio</h2>
            <div class="history-hint">Synced across devices · Click any song to play from your library or auto-download via Soulseek</div>
          </div>
          <button id="clear-radio-history-btn" class="btn-ghost-sm">Clear</button>
        </div>
        <div class="history-list"></div>
      </section>
    `;
    wrap.querySelector('#clear-radio-history-btn').addEventListener('click', clearRadioHistory);
    const list = wrap.querySelector('.history-list');
    state.radioHistory.forEach((entry) => {
      const key = radioHistoryJobKey(entry);
      const job = state.radioDownloadJobs[key];
      const libVal = state.radioLibraryMatches[key];
      const libSong = libVal && typeof libVal === 'object' ? libVal : null;
      const row = document.createElement('div');
      row.className = 'history-row history-clickable' + (libSong ? ' hist-in-library' : job ? ` hist-state-${job.status}` : '');
      row.title = libSong ? 'Click to play from your Navidrome library' : 'Click to automatically search & download via Soulseek';
      const copyText = entry.artist ? `${entry.artist} - ${entry.title}` : entry.title;

      let dlLabel = '⬇ Download';
      let dlClass = 'slsk-auto-btn';
      let dlDisabled = false;
      if (libSong) {
        dlLabel = '▶ Play in Library';
        dlClass += ' is-library';
      } else if (job?.status === 'searching') {
        dlLabel = 'Searching…';
        dlClass += ' is-busy';
        dlDisabled = true;
      } else if (job?.status === 'downloading') {
        const pct = job.percent > 0 ? ` ${job.percent}%` : '';
        const fmt = job.format ? ` · ${job.format}` : '';
        dlLabel = `Downloading${pct}${fmt}`;
        dlClass += ' is-downloading';
        dlDisabled = true;
      } else if (job?.status === 'scanning') {
        dlLabel = 'Syncing Library…';
        dlClass += ' is-busy';
        dlDisabled = true;
      } else if (job?.status === 'completed') {
        dlLabel = `Downloaded ✓${job.format ? ` · ${job.format}` : ''}`;
        dlClass += ' is-done';
        dlDisabled = true;
      } else if (job?.status === 'not_found') {
        dlLabel = 'No Match · Browse';
        dlClass += ' is-warn';
      } else if (job?.status === 'error') {
        dlLabel = 'Retry · Browse';
        dlClass += ' is-warn';
      }

      row.innerHTML = `
        <div class="history-meta">
          <div class="history-title">${escapeHtml(entry.title)}${libSong ? ' <span class="lib-owned-badge">In Library</span>' : ''}</div>
          <div class="history-sub">${escapeHtml(entry.artist || 'Unknown Artist')} • ${escapeHtml(entry.station)} • ${formatRelativeTime(entry.ts)}</div>
        </div>
        <div class="history-actions">
          <button type="button" class="${dlClass}" ${dlDisabled ? 'disabled' : ''} title="${libSong ? 'Play this track from your Navidrome library' : 'Automatically find &amp; download best Soulseek match'}">${escapeHtml(dlLabel)}</button>
          <button type="button" class="slsk-album-btn ${state.radioAlbumJobs[key]?.status === 'searching' ? 'is-busy' : state.radioAlbumJobs[key]?.status === 'queued' ? 'is-done' : ''}" ${state.radioAlbumJobs[key]?.status === 'searching' || state.radioAlbumJobs[key]?.status === 'queued' ? 'disabled' : ''} title="Find &amp; download full album via Soulseek">${escapeHtml(state.radioAlbumJobs[key]?.status === 'searching' ? 'Finding…' : state.radioAlbumJobs[key]?.status === 'queued' ? `Album (${state.radioAlbumJobs[key].trackCount}) ✓` : '💿 Album')}</button>
          ${entry.artist ? '<button type="button" class="tour-pill-btn hist-tour-btn" title="See upcoming tour dates &amp; cities">🎫 Tour</button>' : ''}
          <button type="button" class="slsk-pill-btn hist-slsk-btn" title="Browse Soulseek results manually">Browse</button>
          <button type="button" class="copy-btn" title="Copy Artist - Title">Copy</button>
        </div>
      `;

      row.addEventListener('click', () => {
        autoDownloadRadioTrack(entry);
      });
      row.querySelector('.slsk-auto-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        autoDownloadRadioTrack(entry);
      });
      row.querySelector('.slsk-album-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        autoDownloadFullAlbum(entry);
      });
      row.querySelector('.hist-tour-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openArtistTourDates(entry.artist);
      });
      row.querySelector('.hist-slsk-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openInSoulseek(entry.artist, entry.title);
      });
      row.querySelector('.copy-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(copyText);
          showToast(`Copied "${copyText}"`);
        } catch {
          showToast(copyText);
        }
      });
      list.appendChild(row);
    });
    checkRadioHistoryLibraryMatches();
  }

  function renderRadioHealthBadgeHtml(stationId) {
    const h = state.radioHealth?.[String(stationId)];
    if (!h) return '';
    if (h.checking) {
      return `<div class="radio-health-badge">Checking...</div>`;
    }
    if (h.playable) {
      const detail = h.isHls ? 'HLS' : h.bitrate ? `${h.bitrate}k` : 'OK';
      return `<div class="radio-health-badge online">● Online • ${escapeHtml(detail)}</div>`;
    }
    const reason = h.error || (h.status ? `HTTP ${h.status}` : 'Unreachable');
    return `<div class="radio-health-badge offline" title="${escapeHtml(reason)}">● Offline (${escapeHtml(reason)})</div>`;
  }

  async function checkAllRadioStationsHealth() {
    if (!state.radios.length) return;
    const btn = $('check-radio-health-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Checking...';
    }
    state.radios.forEach((s) => {
      state.radioHealth[String(s.id)] = { checking: true };
    });
    if (state.view === 'radio') renderRadioCardsOnly();

    let online = 0;
    let offline = 0;
    const queue = state.radios.slice();
    const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (queue.length) {
        const st = queue.shift();
        try {
          const info = await fetch(`/api/radio-probe?url=${encodeURIComponent(st.streamUrl)}`).then((r) => r.json());
          state.radioHealth[String(st.id)] = info;
          if (info.playable) online += 1;
          else offline += 1;
        } catch (err) {
          state.radioHealth[String(st.id)] = { playable: false, error: err.message };
          offline += 1;
        }
        if (state.view === 'radio') renderRadioCardsOnly();
      }
    });

    await Promise.all(workers);
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Check Stations';
    }
    showToast(`Station check done: ${online} online, ${offline} offline`);
  }

  function renderRadioCardsOnly() {
    const container = $('radio-list-container');
    if (!container) return;
    if (!state.radios.length) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No radio stations yet</h3>
          <p>Tap <strong>+ Add Station</strong> to search the Radio Browser directory or paste a stream URL.</p>
        </div>
      `;
      return;
    }
    const sorted = state.radios.slice().sort((a, b) => {
      const aPin = state.pinnedRadioIds.indexOf(String(a.id));
      const bPin = state.pinnedRadioIds.indexOf(String(b.id));
      if (aPin !== -1 && bPin === -1) return -1;
      if (aPin === -1 && bPin !== -1) return 1;
      if (aPin !== -1 && bPin !== -1) return aPin - bPin;
      return a.name.localeCompare(b.name);
    });
    container.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'radio-grid';
    sorted.forEach((s, i) => grid.appendChild(createRadioCard(s, i)));
    container.appendChild(grid);
    syncActiveRadioCards();
  }

  async function renderRadio() {
    $('topbar-title').textContent = 'Live Radio';
    const vc = $('view-container');
    await loadRadios();

    vc.innerHTML = `
      <div class="section-header">
        <h2>Your Radio Stations</h2>
        <div style="display:flex;gap:8px;align-items:center">
          ${state.radios.length ? '<button id="check-radio-health-btn" class="btn-secondary" style="padding:9px 14px;font-size:13px">Check Stations</button>' : ''}
          <button id="open-add-radio" class="btn-primary" style="padding:9px 16px;font-size:13px">+ Add Station</button>
        </div>
      </div>
      <div id="radio-list-container"></div>
      <div id="curated-radio-container" class="curated-section"></div>
      <div id="radio-history-container"></div>
    `;

    $('check-radio-health-btn')?.addEventListener('click', checkAllRadioStationsHealth);
    $('open-add-radio').addEventListener('click', () => {
      $('radio-form-error').classList.add('hidden');
      setRadioModalTab('search');
      $('radio-modal').classList.remove('hidden');
      setTimeout(() => $('radio-dir-input')?.focus(), 50);
    });

    renderRadioCardsOnly();
    renderCuratedRadioSection();
    renderRadioHistoryList();
  }

  async function renderCuratedRadioSection() {
    const host = $('curated-radio-container');
    if (!host) return;
    host.innerHTML = `
      <div class="section-header" style="margin-bottom:10px">
        <h2>Ad-Free Curated Radio</h2>
        <span style="font-size:12px;color:var(--text-secondary)">Commercial-free • 1-tap play or save</span>
      </div>
      <div class="curated-tabs">
        <button type="button" class="genre-chip${state.curatedRadioTab === 'radioparadise' ? ' active' : ''}" data-ctab="radioparadise">Radio Paradise (Lossless / 320k)</button>
        <button type="button" class="genre-chip${state.curatedRadioTab === 'somafm' ? ' active' : ''}" data-ctab="somafm">SomaFM (30+ Channels)</button>
      </div>
      <div id="curated-radio-grid" class="curated-grid">
        <div class="radio-dir-empty">Loading commercial-free channels...</div>
      </div>
    `;

    host.querySelectorAll('[data-ctab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.curatedRadioTab = btn.dataset.ctab;
        renderCuratedRadioSection();
      });
    });

    if (!state.curatedRadio) {
      try {
        state.curatedRadio = await fetch('/api/radio-curated').then((r) => r.json());
      } catch {
        const g = $('curated-radio-grid');
        if (g) g.innerHTML = '<div class="radio-dir-empty">Could not load curated channels right now.</div>';
        return;
      }
    }

    const grid = $('curated-radio-grid');
    if (!grid) return;
    const list =
      state.curatedRadioTab === 'somafm'
        ? (state.curatedRadio?.somafm || [])
        : (state.curatedRadio?.radioParadise || []);

    if (!list.length) {
      grid.innerHTML = '<div class="radio-dir-empty">No channels available right now.</div>';
      return;
    }

    const savedUrls = new Set((state.radios || []).map((r) => String(r.streamUrl || '').trim().toLowerCase()));
    grid.innerHTML = '';

    list.forEach((ch) => {
      const card = document.createElement('div');
      card.className = 'curated-card';
      const alreadySaved = savedUrls.has(String(ch.streamUrl || '').toLowerCase());
      const artHtml = ch.artworkUrl
        ? `<img class="curated-art" src="${escapeHtml(ch.artworkUrl)}" alt="" loading="lazy" />`
        : `<div class="curated-art" style="background:${ch.gradient || 'linear-gradient(135deg,#0f766e,#1d4ed8)'}">RP</div>`;

      card.innerHTML = `
        <div>
          <div class="curated-card-head">
            ${artHtml}
            <div class="curated-meta">
              <div class="curated-name">${escapeHtml(ch.shortName || ch.name)}</div>
              <div class="curated-genre">${escapeHtml(ch.genre || 'Commercial-Free')}${ch.listeners ? ` • ${ch.listeners.toLocaleString()} listening` : ''}</div>
            </div>
          </div>
          ${ch.description ? `<div class="curated-desc" style="margin-top:8px">${escapeHtml(ch.description)}</div>` : ''}
          ${ch.lastPlaying ? `<div class="curated-now" style="margin-top:8px">♫ ${escapeHtml(ch.lastPlaying)}</div>` : ''}
        </div>
        <div class="curated-actions">
          <span class="curated-quality">${escapeHtml(ch.quality || '')}</span>
          <div style="display:flex;gap:6px">
            ${ch.flacUrl ? '<button type="button" class="copy-btn curated-flac-btn" title="Stream Lossless FLAC">FLAC</button>' : ''}
            <button type="button" class="btn-primary curated-play-btn" style="padding:6px 12px;font-size:12px">▶ Play</button>
            <button type="button" class="copy-btn curated-save-btn" ${alreadySaved ? 'disabled' : ''}>${alreadySaved ? 'Saved ✓' : '+ Save'}</button>
          </div>
        </div>
      `;

      const launchStation = (url, labelSuffix = '') => {
        playRadioStation({
          id: `${ch.id}${labelSuffix}`,
          name: labelSuffix ? `${ch.name} (${labelSuffix})` : ch.name,
          streamUrl: url,
          homepageUrl: ch.homepageUrl || '',
          artworkUrl: ch.artworkUrl || ''
        });
        showToast(`Playing ${ch.shortName || ch.name}`);
      };

      card.addEventListener('click', () => launchStation(ch.streamUrl));
      card.querySelector('.curated-play-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        launchStation(ch.streamUrl);
      });
      card.querySelector('.curated-flac-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        launchStation(ch.flacUrl, 'FLAC');
      });
      const saveBtn = card.querySelector('.curated-save-btn');
      saveBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
        try {
          await createUserStation({
            name: ch.name,
            streamUrl: ch.streamUrl,
            homepageUrl: ch.homepageUrl || ''
          });
          showToast(`Saved "${ch.name}" to your stations`);
          await loadRadios();
          renderRadioCardsOnly();
          saveBtn.textContent = 'Saved ✓';
        } catch (err) {
          saveBtn.disabled = false;
          saveBtn.textContent = '+ Save';
          showToast(`Save failed: ${err.message}`);
        }
      });

      grid.appendChild(card);
    });
  }

  // --- Internet Archive Live Concerts (etree) ---
  async function renderConcerts() {
    $('topbar-title').textContent = 'Live Concerts';
    const vc = $('view-container');
    const presets = ['Grateful Dead', 'Billy Strings', 'Phish', 'Smashing Pumpkins', 'Goose', 'King Gizzard', 'Pearl Jam', 'Ween'];

    vc.innerHTML = `
      <div class="section-header" style="margin-bottom:10px">
        <h2>Live Music Archive <span style="font-size:13px;font-weight:500;color:var(--text-secondary)">• 250,000+ free shows on archive.org</span></h2>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;flex-wrap:wrap"><span style="font-size:12px;color:var(--text-secondary)">Archive.org live recordings • or browse upcoming local shows:</span><button type="button" id="open-boston-shows-btn" class="tour-pill-btn">📍 Boston Shows This Week</button></div>
      <form id="concert-search-form" class="concert-search-bar">
        <input type="search" id="concert-q-input" class="radio-filter-input" placeholder="Search artist, band, or venue (e.g. Grateful Dead, Red Rocks)..." value="${escapeHtml(state.concertQuery || '')}" />
        <input type="text" id="concert-year-input" class="radio-filter-input" style="width:92px" placeholder="Year" maxlength="4" value="${escapeHtml(state.concertYear || '')}" />
        <select id="concert-sort-select" class="settings-select">
          <option value="downloads"${state.concertSort === 'downloads' ? ' selected' : ''}>Most Popular</option>
          <option value="date"${state.concertSort === 'date' ? ' selected' : ''}>Newest Shows</option>
        </select>
        <button type="submit" class="btn-primary" style="padding:9px 16px;font-size:13px">Search</button>
      </form>
      <div class="radio-genre-chips" id="concert-artist-chips">
        ${presets.map((p) => `<button type="button" class="genre-chip${state.concertQuery.toLowerCase() === p.toLowerCase() ? ' active' : ''}" data-artist="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}
      </div>
      <div id="concert-results-wrap"><p style="color:var(--text-secondary);margin-top:14px">Loading live concerts...</p></div>
    `;

    const runSearch = async () => {
      const q = $('concert-q-input').value.trim();
      const year = $('concert-year-input').value.trim();
      const sort = $('concert-sort-select').value;
      state.concertQuery = q;
      state.concertYear = year;
      state.concertSort = sort;
      document.querySelectorAll('#concert-artist-chips .genre-chip').forEach((c) => {
        c.classList.toggle('active', Boolean(q) && c.dataset.artist.toLowerCase() === q.toLowerCase());
      });
      const wrap = $('concert-results-wrap');
      if (!wrap) return;
      wrap.innerHTML = '<p style="color:var(--text-secondary);margin-top:14px">Searching Internet Archive Live Music Archive...</p>';
      try {
        const params = new URLSearchParams({ sort });
        if (q) params.set('q', q);
        if (year) params.set('year', year);
        const data = await fetch(`/api/concerts/search?${params.toString()}`).then((r) => r.json());
        if (data.error) throw new Error(data.detail || data.error);
        const shows = data.shows || [];
        if (!shows.length) {
          wrap.innerHTML = '<div class="empty-state"><h3>No shows matched</h3><p>Try another artist name or clear the year filter.</p></div>';
          return;
        }
        const grid = document.createElement('div');
        grid.className = 'concert-grid';
        shows.forEach((show) => {
          const card = document.createElement('div');
          card.className = 'concert-card';
          const loc = [show.venue, show.city].filter(Boolean).join(' • ');
          card.innerHTML = `
            <div class="concert-card-top">
              <span class="concert-date-badge">${escapeHtml(show.date || 'LIVE')}</span>
              <span class="concert-dl-badge">${show.downloads ? `${show.downloads.toLocaleString()} plays` : ''}</span>
            </div>
            <div class="concert-artist">${escapeHtml(show.artist)}</div>
            <div class="concert-venue">${escapeHtml(loc || 'Live Concert Recording')}</div>
            <div class="concert-title">${escapeHtml(show.title)}</div>
          `;
          card.addEventListener('click', () => navigate('concert', { id: show.id, preview: show }));
          grid.appendChild(card);
        });
        wrap.innerHTML = '';
        wrap.appendChild(grid);
      } catch (err) {
        wrap.innerHTML = `<div class="empty-state"><h3>Could not load concerts</h3><p>${escapeHtml(err.message)}</p></div>`;
      }
    };

    $('open-boston-shows-btn')?.addEventListener('click', openBostonShowsModal);
    $('concert-search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      runSearch();
    });
    $('concert-sort-select').addEventListener('change', runSearch);
    document.querySelectorAll('#concert-artist-chips .genre-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $('concert-q-input').value = chip.dataset.artist;
        runSearch();
      });
    });

    runSearch();
  }

  async function renderConcertDetail(params) {
    const showId = typeof params === 'string' ? params : params?.id;
    const vc = $('view-container');
    $('topbar-title').textContent = params?.preview?.artist || 'Live Concert';
    vc.innerHTML = '<p style="color:var(--text-secondary)">Loading concert setlist from archive.org...</p>';
    try {
      const show = await fetch(`/api/concerts/show/${encodeURIComponent(showId)}`).then((r) => r.json());
      if (show.error) throw new Error(show.detail || show.error);
      const tracks = show.tracks || [];
      const subParts = [show.artist, show.date, show.venue, show.city, `${tracks.length} tracks`, show.formatLabel].filter(Boolean);

      vc.innerHTML = `
        <div class="detail-hero">
          <img class="detail-art" src="${escapeHtml(show.artworkUrl || '/icon.svg')}" onerror="this.src='/icon.svg'" alt="" />
          <div class="detail-meta">
            <div class="detail-type">Live Concert • Internet Archive${show.hasFlac ? ' • FLAC Archive' : ''}</div>
            <h1 class="detail-title">${escapeHtml(show.artist)}${show.date ? ` (${escapeHtml(show.date)})` : ''}</h1>
            <div class="detail-sub">${escapeHtml(subParts.join(' • '))}</div>
            ${show.source ? `<div style="font-size:12px;color:var(--text-muted);margin-top:6px">Source: ${escapeHtml(show.source.slice(0, 160))}</div>` : ''}
            <div class="detail-actions">
              ${tracks.length ? '<button id="concert-play-all" class="btn-primary">▶ Play Full Concert</button>' : ''}
              <a class="btn-secondary" style="padding:10px 16px;text-decoration:none;font-size:13px" href="https://archive.org/details/${encodeURIComponent(show.id)}" target="_blank" rel="noopener">Open on Archive.org ↗</a>
            </div>
          </div>
        </div>
        <div class="track-list" id="concert-track-list"></div>
      `;

      if (tracks.length) {
        $('concert-play-all').addEventListener('click', () => playSongList(tracks, 0));
      }
      const list = $('concert-track-list');
      if (!tracks.length) {
        list.innerHTML = '<div class="empty-state"><h3>No streamable audio tracks found</h3><p>Try opening another recording of this show.</p></div>';
        return;
      }
      tracks.forEach((tr, i) => {
        const row = document.createElement('div');
        const isActive = state.currentItem?.type === 'song' && state.currentItem.id === tr.id;
        row.className = `track-row${isActive ? ' active' : ''}`;
        row.innerHTML = `
          <div class="track-num">${tr.track || i + 1}</div>
          <div class="track-info">
            <div class="track-title">${escapeHtml(tr.title)}</div>
            <div class="track-artist">${escapeHtml(tr.artist)}</div>
          </div>
          <div class="track-duration">${formatTime(tr.duration)}</div>
          <div class="track-actions"></div>
        `;
        row.addEventListener('click', () => playSongList(tracks, i));
        list.appendChild(row);
      });
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Could not load concert</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  // Add Radio Modal handlers (Directory Search + Manual URL)
  function setRadioModalTab(tab) {
    const isSearch = tab === 'search';
    $('radio-tab-search').classList.toggle('active', isSearch);
    $('radio-tab-manual').classList.toggle('active', !isSearch);
    $('radio-search-pane').classList.toggle('hidden', !isSearch);
    $('radio-form').classList.toggle('hidden', isSearch);
  }

  $('radio-tab-search').addEventListener('click', () => setRadioModalTab('search'));
  $('radio-tab-manual').addEventListener('click', () => setRadioModalTab('manual'));

  async function runRadioDirectorySearch() {
    const q = $('radio-dir-input').value.trim();
    const tag = $('radio-dir-genre').value.trim();
    const stateVal = $('radio-dir-state').value.trim();
    const countrycode = $('radio-dir-country').value.trim();
    const out = $('radio-dir-results');

    // Sync active genre chip highlight
    document.querySelectorAll('#radio-genre-chips .genre-chip').forEach((chip) => {
      chip.classList.toggle('active', Boolean(tag) && chip.dataset.genre === tag);
    });

    if (!q && !tag && !stateVal) {
      out.innerHTML = '<div class="radio-dir-empty">Enter a call sign, city, or state—or pick a genre above.</div>';
      return;
    }
    out.innerHTML = '<div class="radio-dir-empty">Searching Radio Browser...</div>';
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (tag) params.set('tag', tag);
      if (stateVal) params.set('state', stateVal);
      if (countrycode) params.set('countrycode', countrycode);

      const res = await fetch(`/api/radio-search?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const stations = data.stations || [];
      if (!stations.length) {
        out.innerHTML = '<div class="radio-dir-empty">No playable stations matched. Try clearing State/Country, another keyword, or Manual URL.</div>';
        return;
      }
      out.innerHTML = '';
      stations.forEach((st) => {
        const item = document.createElement('div');
        item.className = 'radio-dir-item';
        const loc = [st.state, st.country].filter(Boolean).join(', ');
        const metaParts = [loc, st.tags, st.codec && st.bitrate ? `${st.codec} ${st.bitrate}k` : st.codec].filter(Boolean);
        item.innerHTML = `
          <div class="radio-dir-info">
            <div class="radio-dir-name">${escapeHtml(st.name)}</div>
            <div class="radio-dir-meta">${escapeHtml(metaParts.join(' • ') || st.streamUrl)}</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0">
            <button type="button" class="copy-btn radio-dir-test" title="Preview stream">▶</button>
            <button type="button" class="radio-dir-add">+ Add</button>
          </div>
        `;
        item.querySelector('.radio-dir-test').addEventListener('click', () => {
          playRadioStation({ id: `preview-${st.id}`, name: st.name, streamUrl: st.streamUrl });
          showToast(`Previewing ${st.name}`);
        });
        const addBtn = item.querySelector('.radio-dir-add');
        addBtn.addEventListener('click', async () => {
          addBtn.disabled = true;
          addBtn.textContent = 'Verifying...';
          try {
            const probe = await fetch(`/api/radio-probe?url=${encodeURIComponent(st.streamUrl)}`).then((r) => r.json());
            if (!probe.playable) {
              addBtn.disabled = false;
              addBtn.textContent = '+ Add';
              showToast(`Stream unavailable (${probe.error || probe.contentType || 'unsupported'})`);
              return;
            }
            addBtn.textContent = 'Adding...';
            await createUserStation({
              name: st.name,
              streamUrl: probe.finalUrl || st.streamUrl,
              homepageUrl: st.homepageUrl || ''
            });
            addBtn.textContent = 'Added ✓';
            showToast(`Added ${st.name}`);
            await loadRadios();
            if (state.view === 'radio') renderRadio();
          } catch (err) {
            addBtn.disabled = false;
            addBtn.textContent = '+ Add';
            showToast(`Add failed: ${err.message}`);
          }
        });
        out.appendChild(item);
      });
    } catch (err) {
      out.innerHTML = `<div class="radio-dir-empty">Directory search failed: ${escapeHtml(err.message)}</div>`;
    }
  }

  $('radio-dir-btn').addEventListener('click', runRadioDirectorySearch);
  $('radio-dir-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runRadioDirectorySearch();
    }
  });
  $('radio-dir-state').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runRadioDirectorySearch();
    }
  });
  $('radio-dir-genre').addEventListener('change', runRadioDirectorySearch);
  $('radio-dir-country').addEventListener('change', () => {
    if ($('radio-dir-input').value.trim() || $('radio-dir-genre').value || $('radio-dir-state').value.trim()) {
      runRadioDirectorySearch();
    }
  });
  document.querySelectorAll('#radio-genre-chips .genre-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const nextGenre = $('radio-dir-genre').value === chip.dataset.genre ? '' : chip.dataset.genre;
      $('radio-dir-genre').value = nextGenre;
      runRadioDirectorySearch();
    });
  });

  $('radio-modal-close').addEventListener('click', () => $('radio-modal').classList.add('hidden'));
  $('radio-modal').addEventListener('click', (e) => {
    if (e.target.id === 'radio-modal') $('radio-modal').classList.add('hidden');
  });
  $('radio-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('radio-form-error');
    errEl.classList.add('hidden');
    const name = $('radio-name').value.trim();
    const streamUrl = $('radio-url').value.trim();
    const homepageUrl = $('radio-home').value.trim();
    try {
      await createUserStation({ name, streamUrl, homepageUrl });
      $('radio-form').reset();
      $('radio-modal').classList.add('hidden');
      showToast(`Added ${name}`);
      await loadRadios();
      renderRadio();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Edit Radio Station Modal handlers
  function openEditRadioModal(station) {
    const pref = getStationPref(station.id);
    $('edit-radio-id').value = station.id;
    $('edit-radio-name').value = station.name || '';
    $('edit-radio-url').value = station.streamUrl || '';
    $('edit-radio-home').value = station.homePageUrl || station.homepageUrl || '';
    $('edit-radio-mode').value = pref.mode || 'auto';
    $('edit-radio-vol').value = String(pref.volumeTrim ?? 100);
    $('edit-radio-vol-val').textContent = `${pref.volumeTrim ?? 100}%`;
    $('edit-radio-meta').value = pref.metadataMode || 'global';
    $('edit-radio-reconnect').value = pref.autoReconnect === false ? 'false' : 'true';
    $('edit-radio-probe-result').classList.add('hidden');
    $('radio-edit-error').classList.add('hidden');
    $('radio-edit-modal').classList.remove('hidden');
  }

  $('edit-radio-vol').addEventListener('input', (e) => {
    $('edit-radio-vol-val').textContent = `${e.target.value}%`;
  });

  $('radio-edit-close').addEventListener('click', () => $('radio-edit-modal').classList.add('hidden'));
  $('radio-edit-modal').addEventListener('click', (e) => {
    if (e.target.id === 'radio-edit-modal') $('radio-edit-modal').classList.add('hidden');
  });

  $('edit-radio-probe-btn').addEventListener('click', async () => {
    const url = $('edit-radio-url').value.trim();
    const box = $('edit-radio-probe-result');
    if (!url) return;
    box.classList.remove('hidden', 'error');
    box.textContent = 'Inspecting stream...';
    try {
      const info = await fetch(`/api/radio-probe?url=${encodeURIComponent(url)}`).then((r) => r.json());
      if (info.playable) {
        const parts = [
          `Playable (HTTP ${info.status})`,
          info.isHls ? 'HLS (.m3u8)' : info.contentType,
          info.bitrate ? `${info.bitrate} kbps` : null,
          `ICY Song Tags: ${info.icyMetadata ? 'Yes' : 'No'}`
        ].filter(Boolean);
        box.classList.remove('error');
        box.innerHTML = escapeHtml(parts.join(' • '));
        if (info.finalUrl && info.finalUrl !== url) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-ghost-sm';
          btn.style.marginLeft = '8px';
          btn.textContent = 'Use resolved URL';
          btn.addEventListener('click', () => {
            $('edit-radio-url').value = info.finalUrl;
            showToast('Updated to resolved stream URL');
          });
          box.appendChild(btn);
        }
      } else {
        box.classList.add('error');
        box.textContent = `Not playable: ${info.error || `HTTP ${info.status || '?'} (${info.contentType || 'unknown'})`}`;
      }
    } catch (err) {
      box.classList.add('error');
      box.textContent = `Inspect failed: ${err.message}`;
    }
  });

  $('edit-radio-play-btn').addEventListener('click', () => {
    const testStation = {
      id: $('edit-radio-id').value,
      name: $('edit-radio-name').value.trim() || 'Test Station',
      streamUrl: $('edit-radio-url').value.trim()
    };
    const testPref = {
      mode: $('edit-radio-mode').value,
      volumeTrim: Number($('edit-radio-vol').value),
      metadataMode: $('edit-radio-meta').value,
      autoReconnect: $('edit-radio-reconnect').value === 'true'
    };
    playRadioStation(testStation, testPref);
    showToast(`Testing ${testStation.name}...`);
  });

  $('radio-edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('radio-edit-error');
    errEl.classList.add('hidden');
    const id = $('edit-radio-id').value;
    const name = $('edit-radio-name').value.trim();
    const streamUrl = $('edit-radio-url').value.trim();
    const homepageUrl = $('edit-radio-home').value.trim();
    const pref = {
      mode: $('edit-radio-mode').value,
      volumeTrim: Number($('edit-radio-vol').value),
      metadataMode: $('edit-radio-meta').value,
      autoReconnect: $('edit-radio-reconnect').value === 'true'
    };
    try {
      await updateUserStation({ id, name, streamUrl, homepageUrl });
      saveStationPref(id, pref);
      $('radio-edit-modal').classList.add('hidden');
      showToast(`Saved ${name}`);
      await loadRadios();
      if (state.currentItem?.type === 'radio' && String(state.currentItem.id) === String(id)) {
        state.currentItem = { ...state.currentItem, name, streamUrl, homePageUrl: homepageUrl };
        applyEffectiveVolume();
        updatePlayerUI();
      }
      if (state.view === 'radio') renderRadio();
      else if (state.view === 'home') renderHome();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  async function renderSettings() {
    $('topbar-title').textContent = 'Settings';
    const vc = $('view-container');
    const s = state.settings;
    const serverLabel = state.auth?.serverUrl || 'Docker Default (NAVIDROME_URL)';

    vc.innerHTML = `
      <div class="settings-jump-bar" id="settings-jump-bar">
        <button type="button" class="settings-jump-pill active" data-sjump="set-sec-storage">💾 Storage</button>
        <button type="button" class="settings-jump-pill" data-sjump="set-sec-server">🔌 Server</button>
        <button type="button" class="settings-jump-pill" data-sjump="set-sec-audio">🎵 Audio</button>
        <button type="button" class="settings-jump-pill" data-sjump="set-sec-radio">📻 Radio &amp; Apps</button>
        <button type="button" class="settings-jump-pill" data-sjump="set-sec-podcasts">🎙️ Podcasts</button>
        <button type="button" class="settings-jump-pill" data-sjump="set-sec-ui">🎨 Interface</button>
      </div>
      <div class="settings-grid">
        <div class="settings-card" id="set-sec-storage">
          <h3>💾 Offline &amp; Storage (This Device)</h3>
          <div class="storage-meter-wrap">
            <div class="storage-hero-head">
              <span id="storage-used-big" class="storage-hero-used">0 MB Used</span>
              <span id="storage-avail-big" class="storage-hero-avail">Calculating...</span>
            </div>
            <div class="storage-bar-track">
              <div id="storage-bar-music" class="storage-bar-music" style="width:0%"></div>
              <div id="storage-bar-pod" class="storage-bar-pod" style="width:0%"></div>
              <div id="storage-bar-book" class="storage-bar-book" style="width:0%"></div>
            </div>
            <div class="storage-legend-grid" id="storage-legend-grid"></div>
            <div class="storage-sub-bar-wrap" id="storage-book-subbar">
              <div class="storage-sub-bar-head">
                <span>📖 Audiobooks Budget</span>
                <span id="storage-book-quota-text">0 MB</span>
              </div>
              <div class="storage-sub-track">
                <div id="storage-sub-book-fill" class="storage-bar-book" style="height:100%;width:0%"></div>
              </div>
            </div>
            <div class="storage-stats-row" style="margin-top:8px">
              <span id="storage-summary-text" style="display:none"></span>
              <span id="storage-quota-text"></span>
            </div>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Total Storage Cap (Per Device)</div>
              <div class="settings-desc">Combined limit for music, podcasts, and audiobooks</div>
            </div>
            <select id="setting-offline-cap" class="settings-select">
              <option value="250"${Number(s.offlineCapMB) === 250 ? ' selected' : ''}>250 MB</option>
              <option value="500"${Number(s.offlineCapMB ?? 500) === 500 ? ' selected' : ''}>500 MB</option>
              <option value="1024"${Number(s.offlineCapMB) === 1024 ? ' selected' : ''}>1 GB</option>
              <option value="2048"${Number(s.offlineCapMB) === 2048 ? ' selected' : ''}>2 GB</option>
              <option value="5120"${Number(s.offlineCapMB) === 5120 ? ' selected' : ''}>5 GB</option>
              <option value="10240"${Number(s.offlineCapMB) === 10240 ? ' selected' : ''}>10 GB</option>
              <option value="0"${Number(s.offlineCapMB) === 0 ? ' selected' : ''}>Unlimited</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Audiobooks Space Cap (Per Device)</div>
              <div class="settings-desc">Dedicated space budget for offline audiobooks (typical book: 200–500 MB)</div>
            </div>
            <select id="setting-offline-books-cap" class="settings-select">
              <option value="500"${Number(s.offlineBooksCapMB) === 500 ? ' selected' : ''}>500 MB</option>
              <option value="1024"${Number(s.offlineBooksCapMB) === 1024 ? ' selected' : ''}>1 GB</option>
              <option value="2048"${Number(s.offlineBooksCapMB ?? 2048) === 2048 ? ' selected' : ''}>2 GB</option>
              <option value="5120"${Number(s.offlineBooksCapMB) === 5120 ? ' selected' : ''}>5 GB</option>
              <option value="10240"${Number(s.offlineBooksCapMB) === 10240 ? ' selected' : ''}>10 GB</option>
              <option value="0"${Number(s.offlineBooksCapMB) === 0 ? ' selected' : ''}>Unlimited</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Offline Music Quality</div>
              <div class="settings-desc">Save space offline while streaming FLAC on Wi-Fi</div>
            </div>
            <select id="setting-offline-br" class="settings-select">
              <option value="128"${String(s.offlineBitRate) === '128' ? ' selected' : ''}>128 kbps MP3 (Compact)</option>
              <option value="192"${String(s.offlineBitRate ?? '192') === '192' ? ' selected' : ''}>192 kbps MP3 (Balanced)</option>
              <option value="0"${String(s.offlineBitRate) === '0' ? ' selected' : ''}>Original (Lossless)</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Auto-Delete Played Podcasts</div>
              <div class="settings-desc">Free space automatically when a cached episode finishes</div>
            </div>
            <select id="setting-autodel-pod" class="settings-select">
              <option value="true"${s.autoDeletePlayedPods !== false ? ' selected' : ''}>On</option>
              <option value="false"${s.autoDeletePlayedPods === false ? ' selected' : ''}>Off</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Auto-Delete Finished Audiobooks</div>
              <div class="settings-desc">Reclaim space automatically when a cached audiobook finishes</div>
            </div>
            <select id="setting-autodel-book" class="settings-select">
              <option value="true"${s.autoDeletePlayedBooks !== false ? ' selected' : ''}>On</option>
              <option value="false"${s.autoDeletePlayedBooks === false ? ' selected' : ''}>Off</option>
            </select>
          </div>
          <div class="settings-actions">
            <button id="settings-play-offline" class="btn-primary" style="padding:8px 14px;font-size:12px">Play Offline Music</button>
            <button id="settings-clear-books" class="btn-ghost-sm">Clear Books</button>
            <button id="settings-clear-pods" class="btn-ghost-sm">Clear Podcasts</button>
            <button id="settings-clear-music" class="btn-ghost-sm">Clear Music</button>
            <button id="settings-clear-offline" class="btn-ghost-sm">Clear All</button>
          </div>
          <div id="cached-items-wrap"></div>
        </div>

        <div class="settings-card" id="set-sec-server">
          <h3>🔌 Server &amp; Connection</h3>
          <div class="settings-row">
            <div>
              <div class="settings-label">Navidrome Server</div>
              <div class="settings-desc">${escapeHtml(serverLabel)}</div>
            </div>
            <span id="settings-conn-pill" class="status-pill">Checking...</span>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Signed-in User</div>
              <div class="settings-desc">${escapeHtml(state.auth?.username || 'Unknown')}</div>
            </div>
          </div>
          <div class="settings-actions">
            <button id="settings-scan-btn" class="btn-primary" style="padding:9px 16px;font-size:13px">Scan Library Now</button>
            <button id="settings-signout-btn" class="btn-secondary" style="padding:9px 16px;font-size:13px">Sign Out</button>
          </div>
        </div>

        <div class="settings-card" id="set-sec-audio">
          <h3>🎵 Audio &amp; Streaming</h3>
          <div class="settings-row">
            <div>
              <div class="settings-label">Streaming Quality</div>
              <div class="settings-desc">Lower bitrates save bandwidth on cellular or travel Wi-Fi</div>
            </div>
            <select id="setting-bitrate" class="settings-select">
              <option value="0"${String(s.maxBitRate) === '0' ? ' selected' : ''}>Original (Lossless)</option>
              <option value="320"${String(s.maxBitRate) === '320' ? ' selected' : ''}>320 kbps MP3</option>
              <option value="192"${String(s.maxBitRate) === '192' ? ' selected' : ''}>192 kbps MP3</option>
              <option value="128"${String(s.maxBitRate) === '128' ? ' selected' : ''}>128 kbps MP3</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Track Crossfade</div>
              <div class="settings-desc">Smoothly fade between consecutive library songs (off for radio &amp; podcasts)</div>
            </div>
            <select id="setting-crossfade" class="settings-select">
              <option value="0"${Number(s.crossfadeSec || 0) === 0 ? ' selected' : ''}>Off</option>
              <option value="2"${Number(s.crossfadeSec) === 2 ? ' selected' : ''}>2 seconds</option>
              <option value="4"${Number(s.crossfadeSec) === 4 ? ' selected' : ''}>4 seconds</option>
              <option value="6"${Number(s.crossfadeSec) === 6 ? ' selected' : ''}>6 seconds</option>
            </select>
          </div>
        </div>

        <div class="settings-card" id="set-sec-radio">
          <h3>📻 Live Sync, Radio &amp; Integrations</h3>
          <div class="settings-row">
            <div>
              <div class="settings-label">Auto Library Sync</div>
              <div class="settings-desc">Automatically detect new Soulseek / Navidrome downloads</div>
            </div>
            <select id="setting-sync" class="settings-select">
              <option value="10"${Number(s.syncIntervalSec) === 10 ? ' selected' : ''}>Every 10s</option>
              <option value="30"${Number(s.syncIntervalSec) === 30 ? ' selected' : ''}>Every 30s</option>
              <option value="0"${Number(s.syncIntervalSec) === 0 ? ' selected' : ''}>Off</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Live Radio Track Metadata</div>
              <div class="settings-desc">Check live stations for current song &amp; artist</div>
            </div>
            <select id="setting-radiometa" class="settings-select">
              <option value="12"${Number(s.radioMetaIntervalSec) === 12 ? ' selected' : ''}>Every 12s</option>
              <option value="30"${Number(s.radioMetaIntervalSec) === 30 ? ' selected' : ''}>Every 30s</option>
              <option value="0"${Number(s.radioMetaIntervalSec) === 0 ? ' selected' : ''}>Off</option>
            </select>
          </div>
          <div class="settings-row" style="flex-direction:column;align-items:stretch;gap:8px">
            <div>
              <div class="settings-label">Audiobookshelf URL &amp; API Token</div>
              <div class="settings-desc">Connect your Pi's Audiobookshelf (find token in ABS → Settings → Users → your user)</div>
            </div>
            <input type="url" id="setting-abs-url" class="radio-filter-input" placeholder="${escapeHtml(state.defaultAbsUrl || 'http://192.168.1.50:13378')}" value="${escapeHtml(s.absUrl || '')}" />
            <div class="radio-dir-search-row" style="margin-bottom:0">
              <input type="password" id="setting-abs-token" class="radio-filter-input" style="flex:1" placeholder="${state.hasDefaultAbsToken ? 'Configured in Docker (optional override)' : 'Paste Audiobookshelf API Token'}" value="${escapeHtml(s.absToken || '')}" />
              <button type="button" id="setting-abs-save" class="btn-secondary" style="padding:7px 12px;font-size:12px">Save</button>
            </div>
          </div>
          <div class="settings-row" style="flex-direction:column;align-items:stretch;gap:8px">
            <div>
              <div class="settings-label">Soulseek (slskd) URL</div>
              <div class="settings-desc">Enables 1-click "Soulseek ↗" lookup from live radio tracks</div>
            </div>
            <div class="radio-dir-search-row" style="margin-bottom:0">
              <input type="url" id="setting-slskd-url" class="radio-filter-input" style="flex:1" placeholder="${escapeHtml(state.defaultSlskdUrl || 'http://192.168.1.50:5030')}" value="${escapeHtml(s.slskdUrl || '')}" />
              <button type="button" id="setting-slskd-save" class="btn-secondary" style="padding:7px 12px;font-size:12px">Save</button>
            </div>
          </div>
          <div class="settings-row" style="flex-direction:column;align-items:stretch;gap:8px">
            <div>
              <div class="settings-label">Song ID — AudD API Token (Optional)</div>
              <div class="settings-desc">Enables 1-tap "ID Song" audio fingerprinting on radio stations without ICY tags (free token at dashboard.audd.io)</div>
            </div>
            <div class="radio-dir-search-row" style="margin-bottom:0">
              <input type="password" id="setting-audd-token" class="radio-filter-input" style="flex:1" placeholder="${state.hasDefaultAuddToken ? 'Configured in Docker (optional override)' : 'Paste AudD API Token (optional)'}" value="${escapeHtml(s.auddToken || '')}" />
              <button type="button" id="setting-audd-save" class="btn-secondary" style="padding:7px 12px;font-size:12px">Save</button>
            </div>
          </div>
        </div>

        <div class="settings-card" id="set-sec-podcasts">
          <h3>🎙️ Podcasts</h3>
          <div class="settings-row">
            <div>
              <div class="settings-label">Default Playback Speed</div>
              <div class="settings-desc">Applied when starting any podcast episode</div>
            </div>
            <select id="setting-pod-speed" class="settings-select">
              <option value="1"${Number(s.podcastSpeed || 1) === 1 ? ' selected' : ''}>1.0x</option>
              <option value="1.25"${Number(s.podcastSpeed) === 1.25 ? ' selected' : ''}>1.25x</option>
              <option value="1.5"${Number(s.podcastSpeed) === 1.5 ? ' selected' : ''}>1.5x</option>
              <option value="1.75"${Number(s.podcastSpeed) === 1.75 ? ' selected' : ''}>1.75x</option>
              <option value="2"${Number(s.podcastSpeed) === 2 ? ' selected' : ''}>2.0x</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Skip Back / Forward</div>
              <div class="settings-desc">Seconds jumped by Prev / Next &amp; CarPlay controls</div>
            </div>
            <div style="display:flex;gap:6px">
              <select id="setting-pod-back" class="settings-select" title="Skip Back">
                <option value="10"${Number(s.podcastSkipBack) === 10 ? ' selected' : ''}>-10s</option>
                <option value="15"${Number(s.podcastSkipBack || 15) === 15 ? ' selected' : ''}>-15s</option>
                <option value="30"${Number(s.podcastSkipBack) === 30 ? ' selected' : ''}>-30s</option>
              </select>
              <select id="setting-pod-fwd" class="settings-select" title="Skip Forward">
                <option value="15"${Number(s.podcastSkipFwd) === 15 ? ' selected' : ''}>+15s</option>
                <option value="30"${Number(s.podcastSkipFwd || 30) === 30 ? ' selected' : ''}>+30s</option>
                <option value="45"${Number(s.podcastSkipFwd) === 45 ? ' selected' : ''}>+45s</option>
              </select>
            </div>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Show Continue Listening on Home</div>
              <div class="settings-desc">Display unfinished podcast episodes on Home</div>
            </div>
            <select id="setting-pod-home" class="settings-select">
              <option value="true"${s.showPodcastsOnHome !== false ? ' selected' : ''}>Shown</option>
              <option value="false"${s.showPodcastsOnHome === false ? ' selected' : ''}>Hidden</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">OPML Subscriptions</div>
              <div class="settings-desc">Import from or export to Apple Podcasts, Overcast, Pocket Casts</div>
            </div>
            <div style="display:flex;gap:6px">
              <input type="file" id="opml-file-input" accept=".opml,.xml" class="hidden" />
              <button id="setting-opml-import" class="btn-ghost-sm">Import</button>
              <button id="setting-opml-export" class="btn-ghost-sm">Export</button>
            </div>
          </div>
        </div>

        <div class="settings-card" id="set-sec-ui">
          <h3>🎨 Interface &amp; Data</h3>
          <div class="settings-row">
            <div>
              <div class="settings-label">Text &amp; UI Size (This Device)</div>
              <div class="settings-desc">Zoom text and cards on iPhone or Mac independently</div>
            </div>
            <select id="setting-ui-scale" class="settings-select">
              <option value="0.9"${Number(s.uiScale) === 0.9 ? ' selected' : ''}>Small (90%)</option>
              <option value="1"${Number(s.uiScale || 1) === 1 ? ' selected' : ''}>Normal (100%)</option>
              <option value="1.15"${Number(s.uiScale) === 1.15 ? ' selected' : ''}>Large (115%)</option>
              <option value="1.3"${Number(s.uiScale) === 1.3 ? ' selected' : ''}>Extra Large (130%)</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Show Quick Picks on Home</div>
              <div class="settings-desc">Recent album tiles below the greeting</div>
            </div>
            <select id="setting-quickpicks" class="settings-select">
              <option value="true"${s.showQuickPicks ? ' selected' : ''}>Shown</option>
              <option value="false"${!s.showQuickPicks ? ' selected' : ''}>Hidden</option>
            </select>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Heard on Radio History</div>
              <div class="settings-desc">${state.radioHistory.length} tracks saved locally</div>
            </div>
            <button id="settings-clear-hist" class="btn-ghost-sm">Clear</button>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Backup &amp; Restore (JSON)</div>
              <div class="settings-desc">Export or restore settings, EQ, stats, bookmarks, and radio pins</div>
            </div>
            <div style="display:flex;gap:6px">
              <input type="file" id="backup-file-input" accept=".json,application/json" class="hidden" />
              <button id="setting-backup-import" class="btn-ghost-sm">Import</button>
              <button id="setting-backup-export" class="btn-ghost-sm">Export</button>
            </div>
          </div>
          <div class="settings-row">
            <div>
              <div class="settings-label">Naviffy</div>
              <div class="settings-desc">Open-source PWA for Navidrome</div>
            </div>
            <a href="https://github.com/brknolan4/naviffy" target="_blank" rel="noopener" class="btn-ghost-sm">GitHub ↗</a>
          </div>
        </div>
      </div>
    `;

    // Live ping check
    api('ping')
      .then((res) => {
        const pill = $('settings-conn-pill');
        if (pill) {
          const ver = res.serverVersion ? ` • v${res.serverVersion}` : '';
          pill.textContent = `Connected${ver}`;
          pill.classList.remove('error');
        }
      })
      .catch(() => {
        const pill = $('settings-conn-pill');
        if (pill) {
          pill.textContent = 'Offline';
          pill.classList.add('error');
        }
      });

    $('settings-scan-btn').addEventListener('click', async () => {
      try {
        await api('startScan');
        showToast('Navidrome library scan started');
        setTimeout(checkLibraryUpdates, 3000);
      } catch (err) {
        showToast(`Scan failed: ${err.message}`);
      }
    });

    $('settings-signout-btn').addEventListener('click', signOut);

    $('setting-bitrate').addEventListener('change', (e) => {
      saveSettings({ maxBitRate: e.target.value });
      showToast('Streaming quality updated (applies to next track)');
    });

    $('setting-crossfade')?.addEventListener('change', (e) => {
      const sec = Number(e.target.value || 0);
      saveSettings({ crossfadeSec: sec });
      showToast(sec > 0 ? `Track crossfade set to ${sec}s` : 'Track crossfade turned off');
    });

    $('setting-sync').addEventListener('change', (e) => {
      saveSettings({ syncIntervalSec: Number(e.target.value) });
      startLibrarySync();
      showToast('Auto library sync updated');
    });

    $('setting-radiometa').addEventListener('change', (e) => {
      saveSettings({ radioMetaIntervalSec: Number(e.target.value) });
      if (state.currentItem?.type === 'radio') {
        startRadioMetadataPolling(state.currentItem);
      }
      showToast('Radio metadata polling updated');
    });

    $('setting-abs-save').addEventListener('click', () => {
      const u = $('setting-abs-url').value.trim().replace(/\/+$/, '');
      const t = $('setting-abs-token').value.trim();
      saveSettings({ absUrl: u, absToken: t });
      showToast('Audiobookshelf settings saved');
    });

    $('setting-slskd-save').addEventListener('click', () => {
      const val = $('setting-slskd-url').value.trim().replace(/\/+$/, '');
      saveSettings({ slskdUrl: val });
      showToast(val ? 'Soulseek URL saved' : 'Using default Soulseek URL');
    });

    $('setting-audd-save').addEventListener('click', () => {
      const val = $('setting-audd-token').value.trim();
      saveSettings({ auddToken: val });
      showToast(val ? 'AudD Song ID token saved' : 'Cleared custom AudD token');
    });

    $('setting-pod-speed').addEventListener('change', (e) => {
      const spd = Number(e.target.value);
      state.podcastSpeed = spd;
      saveSettings({ podcastSpeed: spd });
      if (state.currentItem?.type === 'podcast') {
        audio.playbackRate = spd;
        updatePlayerUI();
      }
      showToast(`Default podcast speed: ${spd}x`);
    });

    $('setting-pod-back').addEventListener('change', (e) => {
      saveSettings({ podcastSkipBack: Number(e.target.value) });
      showToast(`Skip back set to -${e.target.value}s`);
    });

    $('setting-pod-fwd').addEventListener('change', (e) => {
      saveSettings({ podcastSkipFwd: Number(e.target.value) });
      showToast(`Skip forward set to +${e.target.value}s`);
    });

    $('setting-pod-home').addEventListener('change', (e) => {
      saveSettings({ showPodcastsOnHome: e.target.value === 'true' });
      showToast('Home podcast setting updated');
    });

    $('setting-opml-import').addEventListener('click', () => $('opml-file-input').click());
    $('opml-file-input').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const items = [];
        const re = /<outline\b[^>]*xmlUrl=["']([^"']+)["'][^>]*>/gi;
        let m;
        while ((m = re.exec(text)) !== null) {
          const tag = m[0];
          const feedUrl = m[1].trim();
          const title = (tag.match(/(?:text|title)=["']([^"']+)["']/i)?.[1] || 'Imported Podcast').trim();
          items.push({ title, feedUrl });
        }
        if (!items.length) {
          showToast('No podcast RSS feeds found in OPML file');
          return;
        }
        const res = await fetch('/api/podcasts/subscriptions', {
          method: 'POST',
          headers: userApiHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ items })
        }).then((r) => r.json());
        state.podcasts = res.subscriptions || state.podcasts;
        showToast(`Imported ${res.added || 0} podcast(s)!`);
      } catch (err) {
        showToast(`OPML import failed: ${err.message}`);
      }
    });

    $('setting-opml-export').addEventListener('click', () => {
      const outlines = state.podcasts
        .map(
          (p) =>
            `      <outline type="rss" text="${escapeHtml(p.title)}" title="${escapeHtml(p.title)}" xmlUrl="${escapeHtml(p.feedUrl)}" />`
        )
        .join('\n');
      const opml = `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>Naviffy Podcasts</title></head>\n  <body>\n    <outline text="Podcasts">\n${outlines}\n    </outline>\n  </body>\n</opml>\n`;
      const blob = new Blob([opml], { type: 'text/xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'naviffy-podcasts.opml';
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Exported ${state.podcasts.length} podcast(s)`);
    });

    $('setting-ui-scale').addEventListener('change', (e) => {
      saveSettings({ uiScale: Number(e.target.value) });
      showToast(`UI Size set to ${Math.round(Number(e.target.value) * 100)}%`);
    });

    $('setting-quickpicks').addEventListener('change', (e) => {
      saveSettings({ showQuickPicks: e.target.value === 'true' });
      showToast('Home layout updated');
    });

    $('setting-backup-export')?.addEventListener('click', async () => {
      try {
        const bookmarks = await fetchAudiobookBookmarks('').catch(() => []);
        const backup = {
          app: 'naviffy',
          version: 1,
          exportedAt: new Date().toISOString(),
          settings: state.settings,
          eq: state.eq,
          stats: state.stats,
          pinnedRadios: state.pinnedRadios,
          recentRadios: state.recentRadios,
          radioHistory: state.radioHistory,
          stationPrefs: state.stationPrefs,
          podcastQueue: state.podcastQueue,
          deviceName: state.deviceName,
          audiobookBookmarks: bookmarks
        };
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `naviffy-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Backup exported!');
      } catch (err) {
        showToast(`Backup export failed: ${err.message}`);
      }
    });

    $('setting-backup-import')?.addEventListener('click', () => $('backup-file-input')?.click());
    $('backup-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || typeof data !== 'object' || data.app !== 'naviffy') {
          throw new Error('Not a valid Naviffy backup file');
        }
        if (data.settings && typeof data.settings === 'object') {
          saveSettings(data.settings);
        }
        if (data.eq && Array.isArray(data.eq.bands) && data.eq.bands.length === 5) {
          state.eq = {
            preset: data.eq.preset || 'custom',
            bands: data.eq.bands.map(Number),
            voiceBoost: Boolean(data.eq.voiceBoost),
            voiceBoostAuto: Boolean(data.eq.voiceBoostAuto)
          };
          saveEqState();
          applyEqBands(state.eq.bands, state.eq.preset);
        }
        if (data.stats && typeof data.stats === 'object') {
          state.stats = { ...loadStats(), ...data.stats };
          saveStats();
        }
        if (Array.isArray(data.pinnedRadios)) {
          state.pinnedRadios = data.pinnedRadios;
          localStorage.setItem(PINNED_RADIOS_KEY, JSON.stringify(state.pinnedRadios));
        }
        if (Array.isArray(data.recentRadios)) {
          state.recentRadios = data.recentRadios;
          localStorage.setItem(RECENT_RADIOS_KEY, JSON.stringify(state.recentRadios));
        }
        if (Array.isArray(data.radioHistory)) {
          state.radioHistory = data.radioHistory;
          localStorage.setItem(RADIO_HISTORY_KEY, JSON.stringify(state.radioHistory));
        }
        if (data.stationPrefs && typeof data.stationPrefs === 'object') {
          state.stationPrefs = data.stationPrefs;
          localStorage.setItem(STATION_PREFS_KEY, JSON.stringify(state.stationPrefs));
        }
        if (Array.isArray(data.podcastQueue)) {
          state.podcastQueue = data.podcastQueue;
          savePodcastQueue();
        }
        if (data.deviceName) {
          state.deviceName = setDeviceName(data.deviceName);
        }
        if (Array.isArray(data.audiobookBookmarks) && data.audiobookBookmarks.length) {
          const existing = await fetchAudiobookBookmarks('').catch(() => []);
          const existingKeys = new Set(existing.map((b) => `${b.bookId}:${b.time}:${b.note}`));
          for (const bm of data.audiobookBookmarks) {
            const k = `${bm.bookId}:${bm.time}:${bm.note || ''}`;
            if (bm.bookId && !existingKeys.has(k)) {
              await saveAudiobookBookmark(bm).catch(() => {});
            }
          }
        }
        showToast('Backup restored!');
        renderSettings();
      } catch (err) {
        showToast(`Import failed: ${err.message}`);
      }
    });

    // Quick-jump section pills for effortless mobile navigation
    document.querySelectorAll('#settings-jump-bar .settings-jump-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#settings-jump-bar .settings-jump-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const target = $(btn.dataset.sjump);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    // Populate Offline Storage meter + color-coded Used vs Available breakdown
    const stats = getOfflineBreakdown();
    const capMB = Number(state.settings?.offlineCapMB ?? 500);
    const capBytes = capMB > 0 ? capMB * 1024 * 1024 : 0;
    const booksCapMB = Number(state.settings?.offlineBooksCapMB ?? 2048);
    const booksCapBytes = booksCapMB > 0 ? booksCapMB * 1024 * 1024 : 0;
    const quotaEl = $('storage-quota-text');
    const usedBigEl = $('storage-used-big');
    const availBigEl = $('storage-avail-big');
    const legendEl = $('storage-legend-grid');

    if (usedBigEl) usedBigEl.textContent = `${formatMB(stats.totalBytes)} Used`;
    if (capBytes > 0) {
      const mPct = Math.min(100, (stats.songBytes / capBytes) * 100);
      const pPct = Math.min(100 - mPct, (stats.podBytes / capBytes) * 100);
      const bPct = Math.min(100 - mPct - pPct, (stats.bookBytes / capBytes) * 100);
      const nearCap = stats.totalBytes / capBytes >= 0.85;
      const availBytes = Math.max(0, capBytes - stats.totalBytes);
      const capLabel = capMB >= 1024 ? `${(capMB / 1024).toFixed(0)} GB` : `${capMB} MB`;
      $('storage-bar-music').style.width = `${mPct.toFixed(1)}%`;
      $('storage-bar-pod').style.width = `${pPct.toFixed(1)}%`;
      if ($('storage-bar-book')) $('storage-bar-book').style.width = `${bPct.toFixed(1)}%`;
      $('storage-bar-music').classList.toggle('storage-bar-warn', nearCap);
      if (availBigEl) availBigEl.textContent = `${formatMB(availBytes)} Available (of ${capLabel})`;
      if (legendEl) {
        legendEl.innerHTML = `
          <div class="storage-legend-pill"><span class="storage-legend-left"><span class="storage-dot music"></span>Music (${stats.songCount})</span><span class="storage-legend-val">${formatMB(stats.songBytes)}</span></div>
          <div class="storage-legend-pill"><span class="storage-legend-left"><span class="storage-dot pod"></span>Podcasts (${stats.podCount})</span><span class="storage-legend-val">${formatMB(stats.podBytes)}</span></div>
          <div class="storage-legend-pill"><span class="storage-legend-left"><span class="storage-dot book"></span>Books (${stats.bookCount})</span><span class="storage-legend-val">${formatMB(stats.bookBytes)}</span></div>
          <div class="storage-legend-pill"><span class="storage-legend-left"><span class="storage-dot avail"></span>Available</span><span class="storage-legend-val" style="color:var(--accent-bright)">${formatMB(availBytes)}</span></div>
        `;
      }
      if (quotaEl) quotaEl.textContent = `Cap: ${capLabel}`;
    } else {
      if (availBigEl) availBigEl.textContent = 'Unlimited Cap';
      if (legendEl) {
        legendEl.innerHTML = `
          <div class="storage-legend-pill"><span class="storage-legend-left"><span class="storage-dot music"></span>Music (${stats.songCount})</span><span class="storage-legend-val">${formatMB(stats.songBytes)}</span></div>
          <div class="storage-legend-pill"><span class="storage-legend-left"><span class="storage-dot pod"></span>Podcasts (${stats.podCount})</span><span class="storage-legend-val">${formatMB(stats.podBytes)}</span></div>
          <div class="storage-legend-pill"><span class="storage-legend-left"><span class="storage-dot book"></span>Books (${stats.bookCount})</span><span class="storage-legend-val">${formatMB(stats.bookBytes)}</span></div>
          <div class="storage-legend-pill"><span class="storage-legend-left"><span class="storage-dot avail"></span>Cap</span><span class="storage-legend-val">Unlimited</span></div>
        `;
      }
      if (quotaEl) quotaEl.textContent = `${formatMB(stats.totalBytes)} used`;
    }

    const bookQuotaEl = $('storage-book-quota-text');
    const bookFillEl = $('storage-sub-book-fill');
    if (bookQuotaEl && bookFillEl) {
      if (booksCapBytes > 0) {
        const bPct2 = Math.min(100, (stats.bookBytes / booksCapBytes) * 100);
        const bAvail = Math.max(0, booksCapBytes - stats.bookBytes);
        const bCapLabel = booksCapMB >= 1024 ? `${(booksCapMB / 1024).toFixed(0)} GB` : `${booksCapMB} MB`;
        bookFillEl.style.width = `${bPct2.toFixed(1)}%`;
        bookQuotaEl.textContent = `${formatMB(stats.bookBytes)} used • ${formatMB(bAvail)} left (of ${bCapLabel})`;
      } else {
        bookFillEl.style.width = stats.bookBytes > 0 ? '25%' : '0%';
        bookQuotaEl.textContent = `${formatMB(stats.bookBytes)} used (Unlimited)`;
      }
    }

    if (navigator.storage?.estimate) {
      navigator.storage.estimate().then((est) => {
        if (est?.quota && quotaEl) {
          const avail = formatMB(Math.max(0, est.quota - (est.usage || 0)));
          quotaEl.textContent += ` • Browser space free: ${avail}`;
        }
      }).catch(() => {});
    }

    const cachedEntries = Object.entries(state.offlineSongs || {});
    const cachedWrap = $('cached-items-wrap');
    if (cachedWrap && cachedEntries.length) {
      cachedWrap.innerHTML = `<div class="cached-items-list"></div>`;
      const cl = cachedWrap.querySelector('.cached-items-list');
      cachedEntries.forEach(([key, item]) => {
        const row = document.createElement('div');
        row.className = 'cached-item-row';
        const isLvBook = item.kind === 'podcast' && String(item.showId || '').startsWith('lv-');
        const isAbsBook = item.kind === 'audiobook';
        const icon = isAbsBook || isLvBook ? '📖 ' : item.kind === 'podcast' ? '🎙 ' : '♪ ';
        const subLabel = isAbsBook ? (item.author || 'Audiobook') : item.kind === 'podcast' ? item.showTitle : item.artist;
        row.innerHTML = `
          <div class="cached-item-info"${isAbsBook ? ' style="cursor:pointer"' : ''}>
            <div class="cached-item-title">${icon}${escapeHtml(item.title)}</div>
            <div class="cached-item-sub">${escapeHtml(subLabel || '')} • ${formatMB(item.sizeBytes)}</div>
          </div>
          <button type="button" class="btn-ghost-sm cached-del-btn" title="Remove">✕</button>
        `;
        if (isAbsBook) {
          row.querySelector('.cached-item-info').addEventListener('click', () => navigate('audiobook', { id: item.bookId || item.id }));
        }
        row.querySelector('.cached-del-btn').addEventListener('click', async () => {
          await removeOfflineItem(key);
          renderSettings();
        });
        cl.appendChild(row);
      });
    }

    $('setting-offline-cap').addEventListener('change', (e) => {
      saveSettings({ offlineCapMB: Number(e.target.value) });
      showToast('Total storage cap updated');
      renderSettings();
    });

    $('setting-offline-books-cap').addEventListener('change', (e) => {
      saveSettings({ offlineBooksCapMB: Number(e.target.value) });
      showToast('Audiobooks space cap updated');
      renderSettings();
    });

    $('setting-offline-br').addEventListener('change', (e) => {
      saveSettings({ offlineBitRate: e.target.value });
      showToast('Offline music quality updated');
    });

    $('setting-autodel-pod').addEventListener('change', (e) => {
      saveSettings({ autoDeletePlayedPods: e.target.value === 'true' });
      showToast('Auto-delete played podcasts updated');
    });

    $('setting-autodel-book').addEventListener('change', (e) => {
      saveSettings({ autoDeletePlayedBooks: e.target.value === 'true' });
      showToast('Auto-delete finished audiobooks updated');
    });

    $('settings-play-offline').addEventListener('click', () => {
      const songs = Object.values(state.offlineSongs).filter((x) => x && x.kind !== 'podcast' && x.kind !== 'audiobook');
      if (!songs.length) {
        showToast('No offline music cached yet — tap "Save Offline" on Favorites or a Playlist');
        return;
      }
      playSongList(songs, 0);
      showToast(`Playing ${songs.length} offline tracks`);
    });

    $('settings-clear-books').addEventListener('click', async () => {
      await clearOfflineAudioCache('audiobook');
      renderSettings();
    });

    $('settings-clear-pods').addEventListener('click', async () => {
      await clearOfflineAudioCache('podcast');
      renderSettings();
    });

    $('settings-clear-music').addEventListener('click', async () => {
      await clearOfflineAudioCache('song');
      renderSettings();
    });

    $('settings-clear-offline').addEventListener('click', async () => {
      await clearOfflineAudioCache('all');
      renderSettings();
    });

    $('settings-clear-hist').addEventListener('click', () => {
      clearRadioHistory();
      renderSettings();
    });
  }

  function renderGuide() {
    $('topbar-title').textContent = 'Quick Start Guide';
    const vc = $('view-container');
    vc.innerHTML = `
      <div class="guide-hero">
        <div>
          <h1>Welcome to Naviffy 🎧</h1>
          <p>Your all-in-one music library, live radio, Soulseek downloader, AI playlist builder, podcasts, audiobooks, and local concert guide—in one app.</p>
          <div class="guide-tip-pill">📱 <strong>Install as an App:</strong> On iPhone Safari tap <strong>Share → Add to Home Screen</strong> · On Android/Desktop tap <strong>Install App</strong></div>
        </div>
      </div>

      <div class="guide-grid">
        <div class="guide-card">
          <div class="guide-card-icon">🎵</div>
          <h3>1. Music Library &amp; Player</h3>
          <ul>
            <li>Browse <strong>Home</strong>, <strong>Your Library</strong> (Albums, Artists, Songs, Favorites), and <strong>Playlists</strong>.</li>
            <li>Click the bottom player bar (or tap on mobile) to open the full <strong>Now Playing</strong> screen with synced <strong>Lyrics</strong>, <strong>Play Queue</strong>, and a <strong>5-Band Equalizer</strong>.</li>
            <li>Save any song, podcast, or audiobook for flights with <strong>Save Offline</strong>.</li>
          </ul>
          <button type="button" class="btn-secondary guide-cta" data-guide-go="library">Open Library →</button>
        </div>

        <div class="guide-card">
          <div class="guide-card-icon">📻</div>
          <h3>2. Live Radio &amp; Recently Heard</h3>
          <ul>
            <li>Stream ad-free <strong>Radio Paradise (FLAC)</strong>, <strong>SomaFM</strong>, or search thousands of stations worldwide and pin your favorites.</li>
            <li>Every song you hear is saved to <strong>Recently Heard on Radio</strong> (synced across your devices).</li>
            <li>Click any track in Recently Heard to <strong>▶ Play in Library</strong> if we own it, or <strong>⬇ Auto-Download</strong> it (or its <strong>💿 Full Album</strong>) via Soulseek.</li>
          </ul>
          <button type="button" class="btn-secondary guide-cta" data-guide-go="radio">Open Radio →</button>
        </div>

        <div class="guide-card">
          <div class="guide-card-icon">⬇️</div>
          <h3>3. Search &amp; Download Music (Soulseek)</h3>
          <ul>
            <li>Go to <strong>Search → ⬇️ Search Soulseek (slskd)</strong> to search any artist, song, or album.</li>
            <li>Use <strong>Search Peers</strong> to pick a specific FLAC/MP3, or click <strong>⚡ Auto Song</strong> / <strong>💿 Auto Album</strong> for 1-click download.</li>
            <li>Watch live progress in the top-bar <strong>Downloads Drawer (↓)</strong>—downloads automatically skip duplicates, organize into <code>Artist/Album/</code>, and sync into Navidrome!</li>
          </ul>
          <button type="button" class="btn-secondary guide-cta" data-guide-go="slsk">Search Soulseek →</button>
        </div>

        <div class="guide-card">
          <div class="guide-card-icon">✨</div>
          <h3>4. AI Mix Playlist Generator</h3>
          <ul>
            <li>Click <strong>✨ AI Mix</strong> in the top bar and type any mood (e.g. <em>"chill 70s Sunday morning"</em> or <em>"upbeat 90s road trip"</em>), or tap a preset chip.</li>
            <li>Blends tracks already in the library with fresh discovery picks.</li>
            <li>Click <strong>▶ Play Available</strong>, <strong>+ Save Playlist</strong> to Navidrome, or <strong>⬇ Download Missing</strong> via Soulseek.</li>
          </ul>
          <button type="button" class="btn-secondary guide-cta" data-guide-go="aimix">Try AI Mix →</button>
        </div>

        <div class="guide-card">
          <div class="guide-card-icon">🎫</div>
          <h3>5. Tour Dates &amp; Local Shows</h3>
          <ul>
            <li>Click <strong>🎫 Tour</strong> on any playing song, Recently Heard track, or AI Mix row to see upcoming tour dates, cities, venues, and tickets (New England shows are highlighted with <strong>📍 Near You</strong>).</li>
            <li>Open <strong>📍 ${escapeHtml(shortCityLabel(localShowsCity))} This Week</strong> in the sidebar (or switch to <strong>any city or ZIP</strong>) for a full 7 days of local clubs &amp; concerts.</li>
            <li>Tap <strong>🎧 Listen</strong> on any band to hear an instant 30-second preview before buying tickets!</li>
          </ul>
          <button type="button" class="btn-secondary guide-cta" data-guide-go="local">See Local Shows →</button>
        </div>

        <div class="guide-card">
          <div class="guide-card-icon">🎸</div>
          <h3>6. Live Concerts, Podcasts &amp; Audiobooks</h3>
          <ul>
            <li><strong>Live Concerts:</strong> Stream 250,000+ free live show recordings from Internet Archive (Grateful Dead, Phish, Billy Strings, etc.).</li>
            <li><strong>Podcasts:</strong> Search millions of shows, adjust speed (<code>1x–2x</code>), and sync progress across devices.</li>
            <li><strong>Audiobooks:</strong> Stream from Audiobookshelf or free LibriVox classics.</li>
          </ul>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn-secondary guide-cta" data-guide-go="concerts">Concerts</button>
            <button type="button" class="btn-secondary guide-cta" data-guide-go="podcasts">Podcasts</button>
            <button type="button" class="btn-secondary guide-cta" data-guide-go="audiobooks">Audiobooks</button>
          </div>
        </div>

        <div class="guide-card">
          <div class="guide-card-icon">🚗</div>
          <h3>7. Driving Mode &amp; Keyboard Shortcuts</h3>
          <ul>
            <li>Tap the <strong>Car icon</strong> in the top bar for high-contrast big-button <strong>Driving Mode</strong> (keeps your screen awake).</li>
            <li>On desktop, press <strong><code>⌘K</code></strong> (or <strong><code>/</code></strong>) for Quick Jump, <strong><code>Space</code></strong> for Play/Pause, <strong><code>L</code></strong> for Lyrics, <strong><code>Q</code></strong> for Queue, <strong><code>E</code></strong> for Equalizer, and <strong><code>?</code></strong> for all shortcuts.</li>
          </ul>
          <button type="button" class="btn-secondary guide-cta" data-guide-go="driving">Try Driving Mode →</button>
        </div>
      </div>
    `;

    vc.querySelectorAll('[data-guide-go]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dest = btn.getAttribute('data-guide-go');
        if (dest === 'slsk') navigate('search', { mode: 'soulseek' });
        else if (dest === 'aimix') openAiPlaylistModal();
        else if (dest === 'local') openBostonShowsModal();
        else if (dest === 'driving') openDrivingMode();
        else navigate(dest);
      });
    });
  }

  let searchMode = 'library';
  let slskTabPollTimer = null;

  function renderSearch(params = {}) {
    if (params?.mode === 'soulseek') searchMode = 'soulseek';
    else if (params?.mode === 'library') searchMode = 'library';
    if (slskTabPollTimer) { clearInterval(slskTabPollTimer); slskTabPollTimer = null; }

    $('topbar-title').textContent = 'Search';
    const vc = $('view-container');
    vc.innerHTML = `
      <div class="search-mode-tabs">
        <button type="button" id="search-tab-lib" class="search-mode-btn ${searchMode === 'library' ? 'active' : ''}">🎵 My Library</button>
        <button type="button" id="search-tab-slsk" class="search-mode-btn ${searchMode === 'soulseek' ? 'active' : ''}">⬇️ Search Soulseek (slskd)</button>
      </div>
      <div id="search-lib-pane" class="${searchMode === 'library' ? '' : 'hidden'}">
        <div class="search-bar-wrap">
          <svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
          <input id="search-input" class="search-input" type="search" placeholder="Artists, albums, songs, or radio in your library..." ${searchMode === 'library' ? 'autofocus' : ''} />
        </div>
        <div id="search-results">
          <div class="empty-state"><h3>Search your music &amp; radio</h3><p>Start typing to find anything on your Navidrome server.</p></div>
        </div>
      </div>
      <div id="search-slsk-pane" class="${searchMode === 'soulseek' ? '' : 'hidden'}">
        <form id="slsk-page-form" class="slsk-page-bar">
          <div class="search-bar-wrap" style="margin-bottom:0;flex:1">
            <svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
            <input id="slsk-page-input" class="search-input" type="search" placeholder="Search Soulseek (e.g. Fleetwood Mac Dreams, Radiohead In Rainbows)..." ${searchMode === 'soulseek' ? 'autofocus' : ''} />
          </div>
          <div class="slsk-page-actions">
            <button type="submit" id="slsk-page-search-btn" class="btn-primary">Search Peers</button>
            <button type="button" id="slsk-page-auto-song" class="slsk-auto-btn" title="Auto-pick &amp; download best matching song">⚡ Auto Song</button>
            <button type="button" id="slsk-page-auto-album" class="slsk-album-btn" title="Auto-pick &amp; download full album folder">💿 Auto Album</button>
          </div>
        </form>
        <div id="slsk-page-status" class="slsk-page-status"></div>
        <div id="slsk-page-results">
          <div class="empty-state"><h3>Search Soulseek (slskd)</h3><p>Type an artist, song, or album to browse open-queue FLAC/MP3 peers—or use <strong>⚡ Auto Song</strong> / <strong>💿 Auto Album</strong> for 1-click download into Navidrome.</p></div>
        </div>
      </div>
    `;

    const switchMode = (m, prefillQuery = '') => {
      searchMode = m;
      if (slskTabPollTimer) { clearInterval(slskTabPollTimer); slskTabPollTimer = null; }
      $('search-tab-lib')?.classList.toggle('active', m === 'library');
      $('search-tab-slsk')?.classList.toggle('active', m === 'soulseek');
      $('search-lib-pane')?.classList.toggle('hidden', m !== 'library');
      $('search-slsk-pane')?.classList.toggle('hidden', m !== 'soulseek');
      if (m === 'soulseek') {
        const inp = $('slsk-page-input');
        if (inp) {
          if (prefillQuery) inp.value = prefillQuery;
          inp.focus();
          if (prefillQuery) runSlskPageSearch(prefillQuery);
        }
      } else {
        $('search-input')?.focus();
      }
    };

    $('search-tab-lib')?.addEventListener('click', () => switchMode('library'));
    $('search-tab-slsk')?.addEventListener('click', () => switchMode('soulseek', ($('search-input')?.value || '').trim()));

    let debounce;
    $('search-input').addEventListener('input', (e) => {
      clearTimeout(debounce);
      const q = e.target.value.trim();
      debounce = setTimeout(() => runSearch(q, switchMode), 250);
    });

    $('slsk-page-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = ($('slsk-page-input')?.value || '').trim();
      if (q) runSlskPageSearch(q);
    });

    $('slsk-page-auto-song')?.addEventListener('click', async () => {
      const q = ($('slsk-page-input')?.value || '').trim();
      if (!q) { showToast('Type an artist and song first'); return; }
      const btn = $('slsk-page-auto-song');
      btn.disabled = true;
      btn.textContent = 'Searching…';
      $('slsk-page-status').textContent = `Auto-searching Soulseek for best match of "${q}"…`;
      try {
        const r = await fetch('/api/slskd-auto-download', {
          method: 'POST',
          headers: userApiHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ query: q, title: q, slskdUrl: getEffectiveSlskdUrl() })
        });
        const res = await r.json();
        if (res.queued && res.file) {
          showToast(`Downloading ${res.file.shortName} — check Downloads drawer!`);
          $('slsk-page-status').textContent = `Queued: ${res.file.shortName} (${res.file.ext}) from ${res.file.username}`;
          refreshSlskdBadge();
          setTimeout(() => api('startScan').catch(() => {}), 20000);
        } else {
          const msg = res.reason || res.error || 'No auto-match found';
          showToast(msg);
          $('slsk-page-status').textContent = msg;
        }
      } catch (err) {
        showToast(`Soulseek error: ${err.message}`);
        $('slsk-page-status').textContent = `Error: ${err.message}`;
      } finally {
        btn.disabled = false;
        btn.textContent = '⚡ Auto Song';
      }
    });

    $('slsk-page-auto-album')?.addEventListener('click', async () => {
      const q = ($('slsk-page-input')?.value || '').trim();
      if (!q) { showToast('Type an artist and album first'); return; }
      const btn = $('slsk-page-auto-album');
      btn.disabled = true;
      btn.textContent = 'Finding…';
      $('slsk-page-status').textContent = `Searching Soulseek for full album "${q}"…`;
      try {
        const r = await fetch('/api/slskd-auto-album', {
          method: 'POST',
          headers: userApiHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ artist: q, album: q, slskdUrl: getEffectiveSlskdUrl() })
        });
        const res = await r.json();
        if (res.queued) {
          showToast(`Queued "${res.album}" (${res.trackCount} ${res.format || ''} tracks)!`);
          $('slsk-page-status').textContent = `Queued full album "${res.album}" (${res.trackCount} tracks from ${res.username})`;
          refreshSlskdBadge();
          setTimeout(() => api('startScan').catch(() => {}), 25000);
        } else {
          const msg = res.reason || res.error || 'No complete album folder found';
          showToast(msg);
          $('slsk-page-status').textContent = msg;
        }
      } catch (err) {
        showToast(`Album error: ${err.message}`);
        $('slsk-page-status').textContent = `Error: ${err.message}`;
      } finally {
        btn.disabled = false;
        btn.textContent = '💿 Auto Album';
      }
    });

    if (params?.query) {
      if (searchMode === 'soulseek') {
        $('slsk-page-input').value = params.query;
        runSlskPageSearch(params.query);
      } else {
        $('search-input').value = params.query;
        runSearch(params.query, switchMode);
      }
    }
  }

  async function runSlskPageSearch(query) {
    if (slskTabPollTimer) { clearInterval(slskTabPollTimer); slskTabPollTimer = null; }
    const out = $('slsk-page-results');
    const stEl = $('slsk-page-status');
    const base = getEffectiveSlskdUrl();
    if (!out) return;
    if (stEl) stEl.textContent = `Querying Soulseek peers for "${query}"…`;
    out.innerHTML = '<div class="radio-dir-empty">Searching open-queue Soulseek peers (takes ~4–10 seconds)…</div>';

    try {
      const res = await fetch('/api/slskd-search', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ query, slskdUrl: base })
      });
      const data = await res.json();
      if (!res.ok || !data.started || !data.id) {
        throw new Error(data.error || 'Could not start Soulseek search');
      }
      const searchId = data.id;
      let polls = 0;
      const pollOnce = async () => {
        polls += 1;
        if (state.view !== 'search' || searchMode !== 'soulseek') {
          clearInterval(slskTabPollTimer);
          slskTabPollTimer = null;
          return;
        }
        try {
          const r = await fetch(`/api/slskd-search/${encodeURIComponent(searchId)}/responses?slskdUrl=${encodeURIComponent(base)}`, { headers: userApiHeaders() });
          const d = await r.json();
          const list = d.results || [];
          const total = Number(d.totalFound || 0);
          if (list.length) {
            if (stEl) stEl.textContent = `Showing ${list.length} open-queue matches (${total} total files found)`;
            out.innerHTML = '';
            list.forEach((item) => {
              const mb = item.size ? `${(item.size / (1024 * 1024)).toFixed(1)} MB` : '';
              const br = item.bitRate ? `${item.bitRate}k` : '';
              const row = document.createElement('div');
              row.className = 'radio-dir-item';
              row.innerHTML = `
                <div class="radio-dir-info">
                  <div class="radio-dir-name">${escapeHtml(item.shortName)}</div>
                  <div class="radio-dir-meta">${escapeHtml([item.ext, br, mb, 'Open Slot', item.username].filter(Boolean).join(' • '))}</div>
                </div>
                <button type="button" class="slsk-auto-btn">⬇ Download</button>
              `;
              const btn = row.querySelector('button');
              btn.addEventListener('click', async () => {
                btn.disabled = true;
                btn.textContent = 'Queuing…';
                try {
                  const dr = await fetch('/api/slskd-download', {
                    method: 'POST',
                    headers: userApiHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify({ slskdUrl: base, username: item.username, filename: item.filename, size: item.size })
                  });
                  const dres = await dr.json();
                  if (!dr.ok || !dres.queued) throw new Error(dres.error || 'Download failed');
                  state.stats.soulseekDownloads += 1;
                  saveStats();
                  btn.textContent = 'Downloading ✓';
                  btn.classList.add('is-done');
                  showToast(`Downloading ${item.shortName} — auto-organizes into Navidrome!`);
                  refreshSlskdBadge();
                  setTimeout(() => api('startScan').catch(() => {}), 20000);
                } catch (err) {
                  btn.disabled = false;
                  btn.textContent = '⬇ Download';
                  showToast(`Download error: ${err.message}`);
                }
              });
              out.appendChild(row);
            });
          } else if (polls >= 7) {
            if (stEl) stEl.textContent = total ? `${total} files matched, but none have an open queue right now.` : `No Soulseek results for "${query}".`;
            out.innerHTML = `<div class="radio-dir-empty">${escapeHtml(stEl.textContent)}</div>`;
          }
        } catch {
          // ignore transient poll error
        }
        if (polls >= 8) {
          clearInterval(slskTabPollTimer);
          slskTabPollTimer = null;
        }
      };
      slskTabPollTimer = setInterval(pollOnce, 2200);
      setTimeout(pollOnce, 1800);
    } catch (err) {
      if (stEl) stEl.textContent = `Search failed: ${err.message}`;
      out.innerHTML = `<div class="radio-dir-empty">Soulseek error: ${escapeHtml(err.message)}</div>`;
    }
  }

  async function runSearch(query, switchMode) {
    const out = $('search-results');
    if (!query) {
      out.innerHTML = `<div class="empty-state"><h3>Search your music &amp; radio</h3></div>`;
      return;
    }

    try {
      const res = await api('search3', { query, artistCount: 8, albumCount: 12, songCount: 20 });
      const r = res.searchResult3 || {};
      const songs = r.song || [];
      const albums = r.album || [];
      const artists = r.artist || [];
      const matchingRadios = state.radios.filter((st) =>
        st.name.toLowerCase().includes(query.toLowerCase())
      );

      out.innerHTML = '';

      const slskBanner = document.createElement('div');
      slskBanner.className = 'slsk-search-cta';
      slskBanner.innerHTML = `
        <span>Looking for something not in your library?</span>
        <button type="button" class="slsk-auto-btn">⬇️ Search Soulseek for "${escapeHtml(query)}"</button>
      `;
      slskBanner.querySelector('button').addEventListener('click', () => {
        if (typeof switchMode === 'function') switchMode('soulseek', query);
        else navigate('search', { mode: 'soulseek', query });
      });

      if (!songs.length && !albums.length && !artists.length && !matchingRadios.length) {
        out.innerHTML = `<div class="empty-state"><h3>No library results for "${escapeHtml(query)}"</h3></div>`;
        out.appendChild(slskBanner);
        return;
      }

      out.appendChild(slskBanner);

      if (matchingRadios.length) {
        const sec = document.createElement('section');
        sec.className = 'section';
        sec.innerHTML = `<div class="section-header"><h2>Radio Stations</h2></div><div class="radio-grid"></div>`;
        matchingRadios.forEach((st, i) => sec.querySelector('.radio-grid').appendChild(createRadioCard(st, i)));
        out.appendChild(sec);
      }

      if (songs.length) {
        const sec = document.createElement('section');
        sec.className = 'section';
        sec.innerHTML = `<div class="section-header"><h2>Songs</h2></div><div class="track-list"></div>`;
        songs.forEach((s, i) => sec.querySelector('.track-list').appendChild(createTrackRow(s, i, songs)));
        out.appendChild(sec);
      }

      if (albums.length) {
        const sec = document.createElement('section');
        sec.className = 'section';
        sec.innerHTML = `<div class="section-header"><h2>Albums</h2></div><div class="card-grid"></div>`;
        albums.forEach((a) => sec.querySelector('.card-grid').appendChild(createAlbumCard(a)));
        out.appendChild(sec);
      }

      if (artists.length) {
        const sec = document.createElement('section');
        sec.className = 'section';
        sec.innerHTML = `<div class="section-header"><h2>Artists</h2></div><div class="card-grid"></div>`;
        artists.forEach((ar) => {
          const card = document.createElement('div');
          card.className = 'media-card';
          card.innerHTML = `
            <div class="media-card-art-wrap round">
              <img class="media-card-art" src="${coverUrl(ar.coverArt || ar.id, 300)}" loading="lazy" alt="" />
            </div>
            <div class="media-card-title">${escapeHtml(ar.name)}</div>
            <div class="media-card-sub">Artist</div>
          `;
          card.addEventListener('click', () => navigate('artist', { id: ar.id }));
          sec.querySelector('.card-grid').appendChild(card);
        });
        out.appendChild(sec);
      }
    } catch (err) {
      out.innerHTML = `<div class="empty-state"><h3>Search failed</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  async function renderLibrary() {
    $('topbar-title').textContent = 'Your Library';
    const vc = $('view-container');
    vc.innerHTML = `
      <div class="pill-tabs">
        <button class="pill-tab${state.libraryTab === 'albums' ? ' active' : ''}" data-tab="albums">Albums</button>
        <button class="pill-tab${state.libraryTab === 'artists' ? ' active' : ''}" data-tab="artists">Artists</button>
        <button class="pill-tab${state.libraryTab === 'playlists' ? ' active' : ''}" data-tab="playlists">Playlists</button>
        <button class="pill-tab${state.libraryTab === 'favorites' ? ' active' : ''}" data-tab="favorites">Favorites</button>
      </div>
      <div id="library-body"><p style="color:var(--text-secondary)">Loading...</p></div>
    `;

    vc.querySelectorAll('.pill-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.libraryTab = tab.dataset.tab;
        renderLibrary();
      });
    });

    const body = $('library-body');
    try {
      if (state.libraryTab === 'albums') {
        const res = await api('getAlbumList2', { type: 'alphabeticalByName', size: 100 });
        const albums = res.albumList2?.album || [];
        body.innerHTML = '<div class="card-grid"></div>';
        albums.forEach((a) => body.querySelector('.card-grid').appendChild(createAlbumCard(a)));
      } else if (state.libraryTab === 'artists') {
        const res = await api('getArtists');
        const indexes = res.artists?.index || [];
        const artists = indexes.flatMap((idx) => idx.artist || []);
        body.innerHTML = '<div class="card-grid"></div>';
        artists.forEach((ar) => {
          const card = document.createElement('div');
          card.className = 'media-card';
          card.innerHTML = `
            <div class="media-card-art-wrap round">
              <img class="media-card-art" src="${coverUrl(ar.coverArt || ar.id, 300)}" loading="lazy" alt="" />
            </div>
            <div class="media-card-title">${escapeHtml(ar.name)}</div>
            <div class="media-card-sub">${ar.albumCount || 0} albums</div>
          `;
          card.addEventListener('click', () => navigate('artist', { id: ar.id }));
          body.querySelector('.card-grid').appendChild(card);
        });
      } else if (state.libraryTab === 'playlists') {
        await loadPlaylistsSidebar();
        body.innerHTML = `
          <div class="section-header" style="margin-bottom:16px">
            <h2>Your Playlists</h2>
            <button id="lib-new-playlist-btn" class="btn-primary" style="padding:8px 14px;font-size:13px">+ New Playlist</button>
          </div>
          <div id="lib-pl-grid"></div>
        `;
        $('lib-new-playlist-btn').addEventListener('click', openCreatePlaylistModal);
        const plWrap = $('lib-pl-grid');
        if (!state.playlists.length) {
          plWrap.innerHTML = '<div class="empty-state"><h3>No playlists yet</h3><p>Tap <strong>+ New Playlist</strong> to create your first playlist.</p></div>';
          return;
        }
        plWrap.innerHTML = '<div class="card-grid"></div>';
        state.playlists.forEach((pl) => {
          const card = document.createElement('div');
          card.className = 'media-card';
          card.innerHTML = `
            <div class="media-card-art-wrap">
              <img class="media-card-art" src="${coverUrl(pl.coverArt || pl.id, 300)}" loading="lazy" alt="" />
            </div>
            <div class="media-card-title">${escapeHtml(pl.name)}</div>
            <div class="media-card-sub">${pl.songCount || 0} tracks</div>
          `;
          card.addEventListener('click', () => navigate('playlist', { id: pl.id }));
          plWrap.querySelector('.card-grid').appendChild(card);
        });
      } else if (state.libraryTab === 'favorites') {
        const res = await api('getStarred2');
        const songs = res.starred2?.song || [];
        if (!songs.length) {
          body.innerHTML = '<div class="empty-state"><h3>No favorites yet</h3><p>Tap the heart on any song to save it here.</p></div>';
          return;
        }
        body.innerHTML = `
          <div class="section-header" style="margin-bottom:12px">
            <h2>Favorites (${songs.length})</h2>
            <button id="fav-offline-btn" class="btn-secondary" style="padding:7px 13px;font-size:12px">↓ Save Offline</button>
          </div>
          <div class="track-list"></div>
        `;
        $('fav-offline-btn').addEventListener('click', (e) => cacheSongsOffline(songs, e.currentTarget));
        songs.forEach((s, i) => body.querySelector('.track-list').appendChild(createTrackRow(s, i, songs)));
      }
    } catch (err) {
      body.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  async function renderAlbum(id) {
    const vc = $('view-container');
    vc.innerHTML = '<p style="color:var(--text-secondary)">Loading album...</p>';
    try {
      const res = await api('getAlbum', { id });
      const album = res.album;
      const songs = album.song || [];
      $('topbar-title').textContent = album.name;

      vc.innerHTML = `
        <div class="detail-hero">
          <img class="detail-art" src="${coverUrl(album.coverArt || album.id, 500)}" alt="" />
          <div class="detail-meta">
            <div class="detail-type">Album</div>
            <h1 class="detail-title">${escapeHtml(album.name)}</h1>
            <div class="detail-sub">${escapeHtml(album.artist || '')}${album.year ? ' • ' + album.year : ''} • ${songs.length} songs</div>
            <div class="detail-actions">
              <button id="album-play-btn" class="btn-primary">Play</button>
              <button id="album-shuffle-btn" class="btn-secondary">Shuffle</button>
              <button id="album-add-pl-btn" class="btn-secondary">+ Playlist</button>
            </div>
          </div>
        </div>
        <div class="track-list"></div>
      `;

      $('album-play-btn').addEventListener('click', () => playSongList(songs, 0));
      $('album-shuffle-btn').addEventListener('click', () => {
        const shuffled = songs.slice().sort(() => Math.random() - 0.5);
        playSongList(shuffled, 0);
      });
      $('album-add-pl-btn').addEventListener('click', () => {
        openAddToPlaylistModal(songs.map((s) => s.id), `${album.name} (${songs.length} tracks)`);
      });

      const list = vc.querySelector('.track-list');
      songs.forEach((s, i) => list.appendChild(createTrackRow(s, i, songs)));
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Couldn't load album</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  async function renderArtist(id) {
    const vc = $('view-container');
    vc.innerHTML = '<p style="color:var(--text-secondary)">Loading artist...</p>';
    try {
      const res = await api('getArtist', { id });
      const artist = res.artist;
      const albums = artist.album || [];
      $('topbar-title').textContent = artist.name;

      vc.innerHTML = `
        <div class="detail-hero">
          <img class="detail-art" style="border-radius:50%" src="${coverUrl(artist.coverArt || artist.id, 500)}" alt="" />
          <div class="detail-meta">
            <div class="detail-type">Artist</div>
            <h1 class="detail-title">${escapeHtml(artist.name)}</h1>
            <div class="detail-sub">${albums.length} albums</div>
          </div>
        </div>
        <div class="section-header"><h2>Albums</h2></div>
        <div class="card-grid"></div>
      `;

      const grid = vc.querySelector('.card-grid');
      albums.forEach((a) => grid.appendChild(createAlbumCard(a)));
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Couldn't load artist</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  async function renderPlaylist(id) {
    const vc = $('view-container');
    vc.innerHTML = '<p style="color:var(--text-secondary)">Loading playlist...</p>';
    try {
      const res = await api('getPlaylist', { id });
      const pl = res.playlist;
      const songs = pl.entry || [];
      $('topbar-title').textContent = pl.name;

      vc.innerHTML = `
        <div class="detail-hero">
          <img class="detail-art" src="${coverUrl(pl.coverArt || pl.id, 500)}" alt="" />
          <div class="detail-meta">
            <div class="detail-type">Playlist</div>
            <h1 class="detail-title">${escapeHtml(pl.name)}</h1>
            <div class="detail-sub">${songs.length} songs</div>
            <div class="detail-actions">
              <button id="pl-play-btn" class="btn-primary">Play</button>
              <button id="pl-shuffle-btn" class="btn-secondary">Shuffle</button>
              <button id="pl-offline-btn" class="btn-secondary">↓ Save Offline</button>
              <button id="pl-rename-btn" class="btn-secondary">Rename</button>
              <button id="pl-delete-btn" class="btn-secondary">Delete</button>
            </div>
          </div>
        </div>
        <div class="track-list"></div>
      `;

      $('pl-play-btn').addEventListener('click', () => playSongList(songs, 0));
      $('pl-shuffle-btn').addEventListener('click', () => {
        const shuffled = songs.slice().sort(() => Math.random() - 0.5);
        playSongList(shuffled, 0);
      });
      $('pl-offline-btn').addEventListener('click', (e) => cacheSongsOffline(songs, e.currentTarget));
      $('pl-rename-btn').addEventListener('click', async () => {
        const nextName = prompt('Rename playlist:', pl.name);
        if (!nextName || !nextName.trim() || nextName.trim() === pl.name) return;
        try {
          await api('updatePlaylist', { playlistId: pl.id, name: nextName.trim() });
          showToast(`Renamed to "${nextName.trim()}"`);
          await loadPlaylistsSidebar();
          renderPlaylist(pl.id);
        } catch (err) {
          showToast(`Rename failed: ${err.message}`);
        }
      });
      $('pl-delete-btn').addEventListener('click', async () => {
        if (!confirm(`Delete playlist "${pl.name}"?`)) return;
        try {
          await api('deletePlaylist', { id: pl.id });
          showToast(`Deleted "${pl.name}"`);
          await loadPlaylistsSidebar();
          navigate('library', null, false);
        } catch (err) {
          showToast(`Delete failed: ${err.message}`);
        }
      });

      const list = vc.querySelector('.track-list');
      if (!songs.length) {
        list.innerHTML = '<div class="empty-state"><h3>This playlist is empty</h3><p>Click the <strong>+</strong> icon on any song or album to add tracks here.</p></div>';
      } else {
        songs.forEach((s, i) => list.appendChild(createTrackRow(s, i, songs, { playlistId: pl.id })));
      }
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Couldn't load playlist</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  function moveQueueItem(fromIdx, toIdx) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= state.queue.length || toIdx >= state.queue.length) return;
    const [moved] = state.queue.splice(fromIdx, 1);
    state.queue.splice(toIdx, 0, moved);
    if (state.queueIndex === fromIdx) {
      state.queueIndex = toIdx;
    } else if (fromIdx < state.queueIndex && toIdx >= state.queueIndex) {
      state.queueIndex -= 1;
    } else if (fromIdx > state.queueIndex && toIdx <= state.queueIndex) {
      state.queueIndex += 1;
    }
    renderQueue();
  }

  function removeQueueItem(idx) {
    if (idx < 0 || idx >= state.queue.length) return;
    state.queue.splice(idx, 1);
    if (idx < state.queueIndex) {
      state.queueIndex -= 1;
    } else if (idx === state.queueIndex) {
      state.queueIndex = Math.min(state.queueIndex, state.queue.length - 1);
    }
    renderQueue();
  }

  function renderQueue() {
    $('topbar-title').textContent = 'Play Queue';
    const vc = $('view-container');
    if (!state.queue.length) {
      vc.innerHTML = `<div class="empty-state"><h3>Your queue is empty</h3><p>Play an album or playlist to fill your queue.</p></div>`;
      return;
    }
    vc.innerHTML = `
      <div class="queue-header-bar">
        <div class="section-header" style="margin:0"><h2>Up Next <span style="font-size:14px;font-weight:500;color:var(--text-secondary)">• ${state.queue.length} track${state.queue.length === 1 ? '' : 's'}</span></h2></div>
        <div class="queue-header-actions">
          <button type="button" id="queue-autodj-btn" class="autodj-toggle-btn ${state.settings?.autoDj ? 'active' : ''}" title="Automatically add similar songs from your library when the queue ends">∞ Auto-DJ: ${state.settings?.autoDj ? 'ON' : 'OFF'}</button>
          <button type="button" id="queue-save-pl-btn" class="btn-primary" style="padding:8px 14px;font-size:12px">+ Save as Playlist</button>
          <button type="button" id="queue-clear-btn" class="btn-secondary" style="padding:8px 14px;font-size:12px">Clear Queue</button>
        </div>
      </div>
      <div class="track-list" id="queue-track-list"></div>
    `;

    $('queue-autodj-btn')?.addEventListener('click', () => {
      const next = !state.settings?.autoDj;
      saveSettings({ autoDj: next });
      showToast(next ? '∞ Endless Auto-DJ enabled' : 'Auto-DJ turned off');
      renderQueue();
    });
    $('queue-save-pl-btn').addEventListener('click', () => {
      const ids = state.queue.map((s) => s.id).filter(Boolean);
      if (ids.length) openAddToPlaylistModal(ids, `Queue (${ids.length} tracks)`);
    });
    $('queue-clear-btn').addEventListener('click', () => {
      state.queue = [];
      state.queueIndex = -1;
      showToast('Play queue cleared');
      renderQueue();
    });

    const list = $('queue-track-list');
    let dragSrcIdx = -1;

    state.queue.forEach((s, i) => {
      const row = createTrackRow(s, i, state.queue);
      row.classList.add('queue-row');
      row.draggable = true;
      row.dataset.qidx = String(i);

      const handle = document.createElement('div');
      handle.className = 'queue-drag-handle';
      handle.title = 'Drag to reorder';
      handle.textContent = '⋮⋮';
      row.insertBefore(handle, row.firstChild);

      const numEl = row.querySelector('.track-num');
      if (numEl) numEl.textContent = String(i + 1);

      const actions = row.querySelector('.track-actions');
      if (actions) {
        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'queue-move-btn';
        upBtn.title = 'Move up';
        upBtn.textContent = '↑';
        upBtn.disabled = i === 0;
        upBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          moveQueueItem(i, i - 1);
        });

        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'queue-move-btn';
        downBtn.title = 'Move down';
        downBtn.textContent = '↓';
        downBtn.disabled = i === state.queue.length - 1;
        downBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          moveQueueItem(i, i + 1);
        });

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'queue-move-btn';
        rmBtn.title = 'Remove from queue';
        rmBtn.textContent = '✕';
        rmBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          removeQueueItem(i);
        });

        actions.prepend(upBtn, downBtn, rmBtn);
      }

      row.addEventListener('dragstart', (e) => {
        dragSrcIdx = i;
        row.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(i));
        }
      });
      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (dragSrcIdx !== i) row.classList.add('drag-over');
      });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('drag-over');
        if (dragSrcIdx >= 0 && dragSrcIdx !== i) {
          moveQueueItem(dragSrcIdx, i);
        }
      });
      row.addEventListener('dragend', () => {
        dragSrcIdx = -1;
        row.classList.remove('dragging', 'drag-over');
      });

      list.appendChild(row);
    });
  }

  // --- Playlist Management Modals ---
  function openCreatePlaylistModal() {
    $('new-playlist-name').value = '';
    $('playlist-create-modal').classList.remove('hidden');
    setTimeout(() => $('new-playlist-name')?.focus(), 40);
  }

  $('new-playlist-btn').addEventListener('click', openCreatePlaylistModal);
  $('playlist-create-close').addEventListener('click', () => $('playlist-create-modal').classList.add('hidden'));
  $('playlist-create-modal').addEventListener('click', (e) => {
    if (e.target.id === 'playlist-create-modal') $('playlist-create-modal').classList.add('hidden');
  });

  $('playlist-create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('new-playlist-name').value.trim();
    if (!name) return;
    try {
      const res = await api('createPlaylist', { name });
      $('playlist-create-modal').classList.add('hidden');
      showToast(`Created playlist "${name}"`);
      await loadPlaylistsSidebar();
      const newId = res.playlist?.id;
      if (newId) navigate('playlist', { id: newId });
      else if (state.view === 'library') renderLibrary();
    } catch (err) {
      showToast(`Could not create playlist: ${err.message}`);
    }
  });

  async function openAddToPlaylistModal(songIds, label = '') {
    if (!songIds || !songIds.length) return;
    state.pendingPlaylistSongIds = songIds;
    $('add-to-pl-title').textContent = label ? `Add "${label}"` : 'Add to Playlist';
    $('quick-pl-name').value = '';
    $('add-to-playlist-modal').classList.remove('hidden');

    const listEl = $('add-to-pl-list');
    listEl.innerHTML = '<div class="radio-dir-empty">Loading playlists...</div>';
    await loadPlaylistsSidebar();

    if (!state.playlists.length) {
      listEl.innerHTML = '<div class="radio-dir-empty">No playlists yet — create one below!</div>';
      return;
    }

    listEl.innerHTML = '';
    state.playlists.forEach((pl) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pl-pick-btn';
      btn.innerHTML = `<span>${escapeHtml(pl.name)}</span><span style="font-size:12px;opacity:0.7">${pl.songCount || 0} tracks</span>`;
      btn.addEventListener('click', async () => {
        try {
          await api('updatePlaylist', { playlistId: pl.id, songIdToAdd: state.pendingPlaylistSongIds });
          $('add-to-playlist-modal').classList.add('hidden');
          showToast(`Added to "${pl.name}"`);
          loadPlaylistsSidebar();
        } catch (err) {
          showToast(`Could not add: ${err.message}`);
        }
      });
      listEl.appendChild(btn);
    });
  }

  $('add-to-pl-close').addEventListener('click', () => $('add-to-playlist-modal').classList.add('hidden'));
  $('add-to-playlist-modal').addEventListener('click', (e) => {
    if (e.target.id === 'add-to-playlist-modal') $('add-to-playlist-modal').classList.add('hidden');
  });

  $('quick-create-pl-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('quick-pl-name').value.trim();
    if (!name) return;
    try {
      await api('createPlaylist', { name, songId: state.pendingPlaylistSongIds });
      $('add-to-playlist-modal').classList.add('hidden');
      showToast(`Created "${name}" & added tracks`);
      loadPlaylistsSidebar();
    } catch (err) {
      showToast(`Create failed: ${err.message}`);
    }
  });

  // --- Podcasts Engine, Views & Modal ---
  async function loadPodcastState() {
    try {
      await detectAdminRole();
      const data = await fetch('/api/podcasts/state', { headers: userApiHeaders() }).then((r) => r.json());
      state.podcasts = Array.isArray(data.subscriptions) ? data.subscriptions : [];
      state.podcastProgress = data.progress && typeof data.progress === 'object' ? data.progress : {};
    } catch {
      // ignore offline errors
    }
  }

  function isLibriVoxProgress(p) {
    return Boolean(p && String(p.showId || '').startsWith('lv-'));
  }

  function getInProgressPodcasts(includeLibriVox = false) {
    return Object.values(state.podcastProgress || {})
      .filter((p) => p && !p.completed && p.position > 5 && p.audioUrl && (includeLibriVox || !isLibriVoxProgress(p)))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async function loadAbsLibrary() {
    try {
      const data = await fetch('/api/audiobooks/library', { headers: getAbsHeaders() }).then((r) => r.json());
      if (data && data.configured && !data.error) {
        state.absLibrary = Array.isArray(data.books) ? data.books : [];
        state.absProgress = data.progress && typeof data.progress === 'object' ? data.progress : {};
      }
      return data;
    } catch {
      return null;
    }
  }

  function getInProgressAudiobooks() {
    const items = [];
    for (const book of state.absLibrary || []) {
      const prog = state.absProgress?.[book.id];
      if (prog && !prog.isFinished && prog.currentTime > 5) {
        items.push({
          kind: 'abs',
          book,
          prog,
          updatedAt: prog.lastUpdate || 0
        });
      }
    }
    for (const prog of Object.values(state.podcastProgress || {})) {
      if (isLibriVoxProgress(prog) && !prog.completed && prog.position > 5 && prog.audioUrl) {
        items.push({
          kind: 'librivox',
          prog,
          updatedAt: prog.updatedAt || 0
        });
      }
    }
    return items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function getContinueListeningItems() {
    const audiobooks = getInProgressAudiobooks();
    const podcasts = getInProgressPodcasts(false).map((prog) => ({
      kind: 'podcast',
      prog,
      updatedAt: prog.updatedAt || 0
    }));
    return [...audiobooks, ...podcasts].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async function syncCurrentPodcastProgress(completed = false) {
    const item = state.currentItem;
    if (!item || item.type !== 'podcast') return;
    state.lastPodSyncAt = Date.now();
    const pos = Math.floor(audio.currentTime || 0);
    const dur = Math.floor(audio.duration || item.duration || 0);
    const payload = {
      guid: item.guid,
      showId: item.showId || '',
      showTitle: item.showTitle || '',
      feedUrl: item.feedUrl || '',
      episodeTitle: item.title || '',
      audioUrl: item.audioUrl || '',
      artworkUrl: item.artworkUrl || '',
      position: completed ? dur : pos,
      duration: dur,
      completed: Boolean(completed)
    };
    state.podcastProgress[item.guid] = { ...payload, updatedAt: Date.now() };
    if (completed && state.settings?.autoDeletePlayedPods !== false && state.offlineSongs[`pod:${item.guid}`]) {
      removeOfflineItem(`pod:${item.guid}`, true).then(() => {
        showToast('Finished episode removed from offline cache');
      });
    }
    try {
      await fetch('/api/podcasts/progress', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
    } catch {
      // ignore offline errors
    }
  }

  function cyclePodcastSpeed() {
    const speeds = [1, 1.25, 1.5, 1.75, 2];
    const idx = speeds.indexOf(Number(state.podcastSpeed || 1));
    const next = speeds[(idx + 1) % speeds.length];
    state.podcastSpeed = next;
    saveSettings({ podcastSpeed: next });
    if (state.currentItem?.type === 'podcast') {
      audio.playbackRate = next;
      updatePlayerUI();
    }
    showToast(`Speed: ${next}x`);
  }

  $('player-speed-btn').addEventListener('click', (e) => { e.stopPropagation(); cyclePodcastSpeed(); });
  $('np-speed-btn').addEventListener('click', cyclePodcastSpeed);

  function playPodcastEpisode(ep, show, overrideSeekSec = null) {
    stopRadioMetadataPolling();
    state.radioNowPlaying = null;
    destroyHls();

    const saved = state.podcastProgress[ep.guid];
    const resumeAt =
      overrideSeekSec !== null && Number.isFinite(Number(overrideSeekSec))
        ? Math.max(0, Number(overrideSeekSec))
        : saved && !saved.completed && saved.position > 5
        ? saved.position
        : 0;

    state.currentItem = {
      type: 'podcast',
      guid: ep.guid,
      title: ep.title || ep.episodeTitle || 'Episode',
      audioUrl: ep.audioUrl,
      duration: ep.duration || saved?.duration || 0,
      description: ep.description || '',
      artworkUrl: ep.artworkUrl || show?.artworkUrl || '',
      showId: show?.id || ep.showId || '',
      showTitle: show?.title || ep.showTitle || 'Podcast',
      feedUrl: show?.feedUrl || ep.feedUrl || ''
    };

    audio.src = `/api/radio-proxy?url=${encodeURIComponent(ep.audioUrl)}`;
    audio.playbackRate = Number(state.podcastSpeed || 1);

    const onLoaded = () => {
      audio.removeEventListener('loadedmetadata', onLoaded);
      if (resumeAt > 0 && (!audio.duration || resumeAt < audio.duration - 10)) {
        audio.currentTime = resumeAt;
      }
      audio.playbackRate = Number(state.podcastSpeed || 1);
    };
    audio.addEventListener('loadedmetadata', onLoaded);

    audio.play().catch((err) => showToast(`Podcast playback error: ${err.message}`));
    updatePlayerUI();
    updateMediaSession();
  }

  function addEpisodeToPodcastQueue(ep, show) {
    if (!ep?.guid || !ep?.audioUrl) return;
    const exists = state.podcastQueue.some((q) => q.guid === ep.guid);
    if (exists) {
      showToast('Already in Up Next');
      return;
    }
    state.podcastQueue.push({
      guid: ep.guid,
      title: ep.title || ep.episodeTitle || 'Episode',
      audioUrl: ep.audioUrl,
      duration: Number(ep.duration || 0),
      description: ep.description || '',
      artworkUrl: ep.artworkUrl || show?.artworkUrl || '',
      showId: show?.id || ep.showId || '',
      showTitle: show?.title || ep.showTitle || 'Podcast',
      feedUrl: show?.feedUrl || ep.feedUrl || '',
      pubDate: ep.pubDate || ''
    });
    savePodcastQueue();
    showToast(`Added "${ep.title || ep.episodeTitle}" to Up Next`);
  }

  function removePodcastQueueAt(idx) {
    if (idx < 0 || idx >= state.podcastQueue.length) return;
    state.podcastQueue.splice(idx, 1);
    savePodcastQueue();
  }

  function movePodcastQueue(idx, delta) {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= state.podcastQueue.length) return;
    const [item] = state.podcastQueue.splice(idx, 1);
    state.podcastQueue.splice(nextIdx, 0, item);
    savePodcastQueue();
  }

  function playNextPodcastFromQueue() {
    if (!state.podcastQueue.length) return false;
    const next = state.podcastQueue.shift();
    savePodcastQueue();
    playPodcastEpisode(next, {
      id: next.showId,
      title: next.showTitle,
      feedUrl: next.feedUrl,
      artworkUrl: next.artworkUrl
    });
    showToast(`Up Next: ${next.title}`);
    if (state.view === 'podcasts' && state.podcastTab === 'queue') {
      renderPodcasts();
    }
    return true;
  }

  function createContinuePodcastCard(prog, showBadge = false) {
    const card = document.createElement('div');
    card.className = 'pod-continue-card';
    const pct = prog.duration > 0 ? Math.min(100, Math.round((prog.position / prog.duration) * 100)) : 0;
    const rem = prog.duration > 0 ? `${formatTime(Math.max(0, prog.duration - prog.position))} left` : formatTime(prog.position);
    const isBook = isLibriVoxProgress(prog);
    const badgeHtml = showBadge
      ? `<span class="continue-type-badge ${isBook ? 'audiobook' : 'podcast'}">${isBook ? 'Audiobook' : 'Podcast'}</span>`
      : '';
    card.innerHTML = `
      <img class="pod-continue-art" src="${escapeHtml(prog.artworkUrl || '/icon.svg')}" alt="" />
      <div class="pod-continue-info">
        ${badgeHtml}
        <div class="pod-continue-title">${escapeHtml(prog.episodeTitle)}</div>
        <div class="pod-continue-show">${escapeHtml(prog.showTitle)} • ${rem}</div>
        <div class="pod-progress-track"><div class="pod-progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;
    card.addEventListener('click', () => {
      playPodcastEpisode(
        {
          guid: prog.guid,
          title: prog.episodeTitle,
          audioUrl: prog.audioUrl,
          duration: prog.duration,
          artworkUrl: prog.artworkUrl
        },
        { id: prog.showId, title: prog.showTitle, feedUrl: prog.feedUrl, artworkUrl: prog.artworkUrl }
      );
    });
    return card;
  }

  async function resumeAbsBook(bookId) {
    try {
      const book = await fetch(`/api/audiobooks/item/${encodeURIComponent(bookId)}`, { headers: getAbsHeaders() }).then((r) => r.json());
      if (book.error || !book.tracks?.length) {
        navigate('audiobook', { id: bookId });
        return;
      }
      const resumeTime = book.progress && !book.progress.isFinished ? Number(book.progress.currentTime || 0) : 0;
      let targetTrack = book.tracks[0];
      let seekInTrack = 0;
      for (const t of book.tracks) {
        const start = t.startOffset || 0;
        const end = start + (t.duration || 0);
        if (resumeTime >= start && resumeTime < end) {
          targetTrack = t;
          seekInTrack = Math.max(0, resumeTime - start);
          break;
        }
      }
      playAbsTrack(book, targetTrack, seekInTrack);
      navigate('audiobook', { id: bookId });
    } catch {
      navigate('audiobook', { id: bookId });
    }
  }

  function createContinueAudiobookCard(book, prog, showBadge = false) {
    const card = document.createElement('div');
    card.className = 'pod-continue-card';
    const dur = Number(prog.duration || book.duration || 0);
    const cur = Number(prog.currentTime || 0);
    const pct = dur > 0 ? Math.min(100, Math.round((cur / dur) * 100)) : Math.round((prog.progress || 0) * 100);
    const rem = dur > 0 ? `${formatTime(Math.max(0, dur - cur))} left` : `${pct}%`;
    const badgeHtml = showBadge ? '<span class="continue-type-badge audiobook">Audiobook</span>' : '';
    card.innerHTML = `
      <img class="pod-continue-art" src="${book.hasCover ? absCoverUrl(book.id) : '/icon.svg'}" alt="" />
      <div class="pod-continue-info">
        ${badgeHtml}
        <div class="pod-continue-title">${escapeHtml(book.title)}</div>
        <div class="pod-continue-show">${escapeHtml(book.author || 'Audiobook')} • ${rem}</div>
        <div class="pod-progress-track"><div class="pod-progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;
    card.addEventListener('click', () => resumeAbsBook(book.id));
    return card;
  }

  async function renderPodcasts() {
    $('topbar-title').textContent = 'Podcasts';
    const vc = $('view-container');
    await loadPodcastState();

    const tab = state.podcastTab || 'latest';
    const queueCount = state.podcastQueue.length;

    vc.innerHTML = `
      <div class="section-header">
        <h2>Podcasts</h2>
        <button id="open-add-podcast" class="btn-primary" style="padding:9px 16px;font-size:13px">+ Add Podcast</button>
      </div>
      <div id="pod-continue-wrap"></div>
      <div class="pod-view-bar">
        <div class="pod-view-tabs">
          <button type="button" class="pod-view-tab${tab === 'latest' ? ' active' : ''}" data-pod-tab="latest">Latest Episodes</button>
          <button type="button" class="pod-view-tab${tab === 'shows' ? ' active' : ''}" data-pod-tab="shows">Your Shows (${state.podcasts.length})</button>
          <button type="button" class="pod-view-tab${tab === 'queue' ? ' active' : ''}" data-pod-tab="queue">Up Next${queueCount ? ` (${queueCount})` : ''}</button>
        </div>
        <div id="pod-tab-controls" class="pod-inbox-controls"></div>
      </div>
      <div id="pod-main-wrap"></div>
    `;

    $('open-add-podcast').addEventListener('click', () => {
      $('pod-rss-error').classList.add('hidden');
      setPodcastModalTab('search');
      $('podcast-modal').classList.remove('hidden');
      setTimeout(() => $('pod-search-input')?.focus(), 40);
    });

    vc.querySelectorAll('[data-pod-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.podcastTab = btn.dataset.podTab;
        renderPodcasts();
      });
    });

    const inProg = getInProgressPodcasts().slice(0, 6);
    if (inProg.length) {
      const cw = $('pod-continue-wrap');
      cw.innerHTML = `<section class="section"><div class="section-header"><h2>Continue Listening</h2></div><div class="pod-continue-grid"></div></section>`;
      const grid = cw.querySelector('.pod-continue-grid');
      inProg.forEach((p) => grid.appendChild(createContinuePodcastCard(p)));
    }

    const mw = $('pod-main-wrap');
    const ctrl = $('pod-tab-controls');

    if (tab === 'queue') {
      if (state.podcastQueue.length) {
        ctrl.innerHTML = `
          <button type="button" id="pod-queue-play-btn" class="btn-primary" style="padding:7px 14px;font-size:12px">Play Up Next</button>
          <button type="button" id="pod-queue-clear-btn" class="btn-ghost-sm">Clear Queue</button>
        `;
        $('pod-queue-play-btn').addEventListener('click', () => playNextPodcastFromQueue());
        $('pod-queue-clear-btn').addEventListener('click', () => {
          state.podcastQueue = [];
          savePodcastQueue();
          showToast('Cleared Up Next queue');
          renderPodcasts();
        });
      }
      if (!state.podcastQueue.length) {
        mw.innerHTML = `
          <div class="empty-state">
            <h3>Up Next is empty</h3>
            <p>Tap <strong>+ Next</strong> on any episode in <strong>Latest Episodes</strong> or a podcast page to build a hands-free listening queue.</p>
          </div>
        `;
        return;
      }
      mw.innerHTML = '<div class="episode-list" id="pod-queue-list"></div>';
      const list = $('pod-queue-list');
      state.podcastQueue.forEach((ep, idx) => {
        const row = document.createElement('div');
        row.className = 'episode-row episode-row-inbox';
        const durStr = ep.duration ? formatTime(ep.duration) : '';
        row.innerHTML = `
          <img class="pod-inbox-art" src="${escapeHtml(ep.artworkUrl || '/icon.svg')}" alt="" />
          <div class="episode-info">
            <div class="pod-inbox-show">${escapeHtml(ep.showTitle || 'Podcast')}</div>
            <div class="episode-title">${escapeHtml(ep.title)}</div>
            <div class="episode-meta"><span>#${idx + 1} in Up Next</span>${durStr ? `<span>${durStr}</span>` : ''}</div>
          </div>
          <div class="episode-actions">
            <button type="button" class="btn-primary pq-play" style="padding:7px 12px;font-size:12px">Play</button>
            <button type="button" class="copy-btn pq-up" title="Move up"${idx === 0 ? ' disabled' : ''}>↑</button>
            <button type="button" class="copy-btn pq-down" title="Move down"${idx === state.podcastQueue.length - 1 ? ' disabled' : ''}>↓</button>
            <button type="button" class="copy-btn pq-del" title="Remove">✕</button>
          </div>
        `;
        row.querySelector('.pq-play').addEventListener('click', () => {
          const [picked] = state.podcastQueue.splice(idx, 1);
          savePodcastQueue();
          playPodcastEpisode(picked, {
            id: picked.showId,
            title: picked.showTitle,
            feedUrl: picked.feedUrl,
            artworkUrl: picked.artworkUrl
          });
          renderPodcasts();
        });
        row.querySelector('.pq-up').addEventListener('click', () => {
          movePodcastQueue(idx, -1);
          renderPodcasts();
        });
        row.querySelector('.pq-down').addEventListener('click', () => {
          movePodcastQueue(idx, 1);
          renderPodcasts();
        });
        row.querySelector('.pq-del').addEventListener('click', () => {
          removePodcastQueueAt(idx);
          renderPodcasts();
        });
        list.appendChild(row);
      });
      return;
    }

    if (!state.podcasts.length) {
      mw.innerHTML = `
        <div class="empty-state">
          <h3>No podcasts yet</h3>
          <p>Tap <strong>+ Add Podcast</strong> to search millions of shows or paste an RSS feed URL.</p>
        </div>
      `;
      return;
    }

    if (tab === 'shows') {
      mw.innerHTML = '<div class="card-grid"></div>';
      const grid = mw.querySelector('.card-grid');
      state.podcasts.forEach((show) => {
        const card = document.createElement('div');
        card.className = 'media-card';
        card.innerHTML = `
          <div class="media-card-art-wrap">
            <img class="media-card-art" src="${escapeHtml(show.artworkUrl || '/icon.svg')}" loading="lazy" alt="" />
          </div>
          <div class="media-card-title">${escapeHtml(show.title)}</div>
          <div class="media-card-sub">${escapeHtml(show.author || show.genre || 'Podcast')}</div>
        `;
        card.addEventListener('click', () => navigate('podcast', { id: show.id }));
        grid.appendChild(card);
      });
      return;
    }

    // Latest Episodes Inbox tab
    const filter = state.podcastInboxFilter || 'unplayed';
    ctrl.innerHTML = `
      <button type="button" class="genre-chip${filter === 'unplayed' ? ' active' : ''}" data-inbox-filter="unplayed">Unplayed</button>
      <button type="button" class="genre-chip${filter === 'all' ? ' active' : ''}" data-inbox-filter="all">All</button>
      <button type="button" id="pod-inbox-refresh" class="btn-ghost-sm">↻ Refresh</button>
    `;

    ctrl.querySelectorAll('[data-inbox-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.podcastInboxFilter = chip.dataset.inboxFilter;
        renderPodcasts();
      });
    });

    const loadInbox = async (force = false) => {
      if (!force && state.podcastLatestCache && Date.now() - state.podcastLatestCache.ts < 5 * 60 * 1000) {
        renderPodcastLatestList(mw, state.podcastLatestCache.episodes);
        return;
      }
      mw.innerHTML = '<p style="color:var(--text-secondary)">Fetching latest episodes across your shows...</p>';
      try {
        const data = await fetch(`/api/podcasts/latest?limit=60&force=${force ? '1' : '0'}`, {
          headers: userApiHeaders()
        }).then((r) => r.json());
        const episodes = Array.isArray(data.episodes) ? data.episodes : [];
        state.podcastLatestCache = { ts: Date.now(), episodes };
        if (state.view === 'podcasts' && state.podcastTab === 'latest') {
          renderPodcastLatestList(mw, episodes);
        }
      } catch (err) {
        mw.innerHTML = `<div class="empty-state"><h3>Couldn't load latest episodes</h3><p>${escapeHtml(err.message)}</p></div>`;
      }
    };

    $('pod-inbox-refresh').addEventListener('click', () => loadInbox(true));
    loadInbox(false);
  }

  function renderPodcastLatestList(container, allEpisodes) {
    const filter = state.podcastInboxFilter || 'unplayed';
    const filtered = allEpisodes.filter((ep) => {
      const prog = state.podcastProgress[ep.guid];
      if (filter === 'unplayed') return !prog?.completed;
      return true;
    });

    if (!filtered.length) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>${filter === 'unplayed' ? 'All caught up!' : 'No episodes found'}</h3>
          <p>${filter === 'unplayed' ? 'Switch to <strong>All</strong> or tap <strong>↻ Refresh</strong> to check for new releases.' : 'Try refreshing your subscribed feeds.'}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = '<div class="episode-list" id="pod-latest-list"></div>';
    const list = container.querySelector('#pod-latest-list');
    filtered.forEach((ep) => {
      const prog = state.podcastProgress[ep.guid];
      const isActive = state.currentItem?.type === 'podcast' && state.currentItem.guid === ep.guid;
      const pct = prog && prog.duration > 0 ? Math.min(100, Math.round((prog.position / prog.duration) * 100)) : 0;
      const dateStr = ep.pubDate ? new Date(ep.pubDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
      const durStr = ep.duration ? formatTime(ep.duration) : '';
      const isCached = Boolean(state.offlineSongs[`pod:${ep.guid}`]);
      const isQueued = state.podcastQueue.some((q) => q.guid === ep.guid);
      const showObj = { id: ep.showId, title: ep.showTitle, feedUrl: ep.feedUrl, artworkUrl: ep.artworkUrl };

      const row = document.createElement('div');
      row.className = `episode-row episode-row-inbox${isActive ? ' active' : ''}`;
      row.innerHTML = `
        <img class="pod-inbox-art" src="${escapeHtml(ep.artworkUrl || '/icon.svg')}" loading="lazy" alt="" />
        <div class="episode-info">
          <div class="pod-inbox-show">${escapeHtml(ep.showTitle || 'Podcast')}</div>
          <div class="episode-title">${escapeHtml(ep.title)}</div>
          <div class="episode-meta">
            ${dateStr ? `<span>${escapeHtml(dateStr)}</span>` : ''}
            ${durStr ? `<span>${durStr}</span>` : ''}
            ${prog?.completed ? '<span class="played-pill">Played ✓</span>' : prog?.position > 5 ? `<span class="played-pill">${formatTime(prog.position)} played</span>` : ''}
            ${isCached ? '<span class="offline-badge">Offline ✓</span>' : ''}
          </div>
          ${pct > 0 && !prog?.completed ? `<div class="pod-progress-track" style="max-width:260px"><div class="pod-progress-fill" style="width:${pct}%"></div></div>` : ''}
        </div>
        <div class="episode-actions">
          <button type="button" class="btn-primary ep-play-btn" style="padding:7px 14px;font-size:12px">${prog?.position > 5 && !prog?.completed ? 'Resume' : 'Play'}</button>
          <button type="button" class="copy-btn ep-queue-btn" title="Add to Up Next">${isQueued ? 'Queued ✓' : '+ Next'}</button>
          <button type="button" class="copy-btn ep-offline-btn" title="${isCached ? 'Saved offline (click to remove)' : 'Save episode offline'}">${isCached ? '✓ Off' : '↓'}</button>
          <button type="button" class="copy-btn ep-played-btn" title="Toggle Played">${prog?.completed ? 'Unplayed' : '✓'}</button>
        </div>
      `;

      row.querySelector('.pod-inbox-art').addEventListener('click', () => navigate('podcast', { id: ep.showId }));
      row.querySelector('.pod-inbox-show').addEventListener('click', () => navigate('podcast', { id: ep.showId }));
      row.querySelector('.ep-play-btn').addEventListener('click', () => playPodcastEpisode(ep, showObj));
      row.querySelector('.ep-queue-btn').addEventListener('click', (e) => {
        addEpisodeToPodcastQueue(ep, showObj);
        e.currentTarget.textContent = 'Queued ✓';
        const qTab = document.querySelector('[data-pod-tab="queue"]');
        if (qTab) qTab.textContent = `Up Next (${state.podcastQueue.length})`;
      });
      row.querySelector('.ep-offline-btn').addEventListener('click', async (e) => {
        if (state.offlineSongs[`pod:${ep.guid}`]) {
          await removeOfflineItem(`pod:${ep.guid}`);
          renderPodcastLatestList(container, allEpisodes);
        } else {
          await cachePodcastEpisodeOffline(ep, showObj, e.currentTarget);
          renderPodcastLatestList(container, allEpisodes);
        }
      });
      row.querySelector('.ep-played-btn').addEventListener('click', async () => {
        const nextDone = !prog?.completed;
        await fetch('/api/podcasts/progress', {
          method: 'POST',
          headers: userApiHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            guid: ep.guid,
            showId: ep.showId,
            showTitle: ep.showTitle,
            feedUrl: ep.feedUrl,
            episodeTitle: ep.title,
            audioUrl: ep.audioUrl,
            artworkUrl: ep.artworkUrl || '',
            position: nextDone ? ep.duration || 0 : 0,
            duration: ep.duration || 0,
            completed: nextDone
          })
        });
        await loadPodcastState();
        renderPodcastLatestList(container, allEpisodes);
      });
      list.appendChild(row);
    });
  }

  async function renderPodcastShow(showId) {
    const vc = $('view-container');
    const show = state.podcasts.find((p) => String(p.id) === String(showId));
    if (!show) {
      vc.innerHTML = '<div class="empty-state"><h3>Podcast not found</h3></div>';
      return;
    }
    $('topbar-title').textContent = show.title;
    vc.innerHTML = '<p style="color:var(--text-secondary)">Loading episodes...</p>';

    try {
      const feed = await fetch(`/api/podcasts/feed?url=${encodeURIComponent(show.feedUrl)}`).then((r) => r.json());
      if (feed.error) throw new Error(feed.detail || feed.error);
      const episodes = feed.episodes || [];
      const art = feed.artworkUrl || show.artworkUrl || '/icon.svg';

      vc.innerHTML = `
        <div class="detail-hero">
          <img class="detail-art" src="${escapeHtml(art)}" alt="" />
          <div class="detail-meta">
            <div class="detail-type">Podcast</div>
            <h1 class="detail-title">${escapeHtml(feed.title || show.title)}</h1>
            <div class="detail-sub">${escapeHtml(feed.author || show.author || '')} • ${episodes.length} episodes</div>
            <div class="detail-actions">
              ${episodes.length ? '<button id="pod-play-latest" class="btn-primary">Play Latest</button>' : ''}
              <button id="pod-unsub-btn" class="btn-secondary">Unsubscribe</button>
            </div>
          </div>
        </div>
        <div class="episode-list" id="pod-ep-list"></div>
      `;

      if (episodes.length) {
        $('pod-play-latest').addEventListener('click', () => playPodcastEpisode(episodes[0], show));
      }
      $('pod-unsub-btn').addEventListener('click', async () => {
        if (!confirm(`Unsubscribe from "${show.title}"?`)) return;
        const res = await fetch(`/api/podcasts/subscriptions?id=${encodeURIComponent(show.id)}`, { method: 'DELETE', headers: userApiHeaders() }).then((r) => r.json());
        state.podcasts = res.subscriptions || [];
        state.podcastLatestCache = null;
        showToast(`Unsubscribed from ${show.title}`);
        navigate('podcasts', null, false);
      });

      const list = $('pod-ep-list');
      episodes.forEach((ep) => {
        const prog = state.podcastProgress[ep.guid];
        const isActive = state.currentItem?.type === 'podcast' && state.currentItem.guid === ep.guid;
        const pct = prog && prog.duration > 0 ? Math.min(100, Math.round((prog.position / prog.duration) * 100)) : 0;
        const dateStr = ep.pubDate ? new Date(ep.pubDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
        const durStr = ep.duration ? formatTime(ep.duration) : '';

        const isCached = Boolean(state.offlineSongs[`pod:${ep.guid}`]);
        const row = document.createElement('div');
        row.className = `episode-row${isActive ? ' active' : ''}`;
        row.innerHTML = `
          <div class="episode-info">
            <div class="episode-title">${escapeHtml(ep.title)}</div>
            <div class="episode-meta">
              ${dateStr ? `<span>${escapeHtml(dateStr)}</span>` : ''}
              ${durStr ? `<span>${durStr}</span>` : ''}
              ${prog?.completed ? '<span class="played-pill">Played ✓</span>' : prog?.position > 5 ? `<span class="played-pill">${formatTime(prog.position)} played</span>` : ''}
              ${isCached ? '<span class="offline-badge">Offline ✓</span>' : ''}
            </div>
            ${ep.description ? `<div class="episode-desc">${escapeHtml(ep.description)}</div>` : ''}
            ${pct > 0 && !prog?.completed ? `<div class="pod-progress-track" style="max-width:260px"><div class="pod-progress-fill" style="width:${pct}%"></div></div>` : ''}
          </div>
          <div class="episode-actions">
            <button type="button" class="btn-primary ep-play-btn" style="padding:7px 14px;font-size:12px">${prog?.position > 5 && !prog?.completed ? 'Resume' : 'Play'}</button>
            <button type="button" class="copy-btn ep-queue-btn" title="Add to Up Next">${state.podcastQueue.some((q) => q.guid === ep.guid) ? 'Queued ✓' : '+ Next'}</button>
            <button type="button" class="copy-btn ep-offline-btn" title="${isCached ? 'Saved offline (click to remove)' : 'Save episode offline'}">${isCached ? '✓ Off' : '↓'}</button>
            <button type="button" class="copy-btn ep-played-btn" title="Toggle Played">${prog?.completed ? 'Unplayed' : '✓'}</button>
          </div>
        `;
        row.querySelector('.ep-play-btn').addEventListener('click', () => playPodcastEpisode(ep, show));
        row.querySelector('.ep-queue-btn').addEventListener('click', (e) => {
          addEpisodeToPodcastQueue(ep, { ...show, artworkUrl: ep.artworkUrl || art });
          e.currentTarget.textContent = 'Queued ✓';
        });
        row.querySelector('.ep-offline-btn').addEventListener('click', async (e) => {
          if (state.offlineSongs[`pod:${ep.guid}`]) {
            await removeOfflineItem(`pod:${ep.guid}`);
            renderPodcastShow(showId);
          } else {
            await cachePodcastEpisodeOffline(ep, show, e.currentTarget);
            renderPodcastShow(showId);
          }
        });
        row.querySelector('.ep-played-btn').addEventListener('click', async () => {
          const nextDone = !prog?.completed;
          await fetch('/api/podcasts/progress', {
            method: 'POST',
            headers: userApiHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              guid: ep.guid,
              showId: show.id,
              showTitle: show.title,
              feedUrl: show.feedUrl,
              episodeTitle: ep.title,
              audioUrl: ep.audioUrl,
              artworkUrl: ep.artworkUrl || art,
              position: nextDone ? ep.duration || 0 : 0,
              duration: ep.duration || 0,
              completed: nextDone
            })
          });
          await loadPodcastState();
          renderPodcastShow(showId);
        });
        list.appendChild(row);
      });
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Couldn't load podcast</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  function setPodcastModalTab(tab) {
    const isSearch = tab === 'search';
    $('pod-tab-search').classList.toggle('active', isSearch);
    $('pod-tab-rss').classList.toggle('active', !isSearch);
    $('pod-search-pane').classList.toggle('hidden', !isSearch);
    $('pod-rss-form').classList.toggle('hidden', isSearch);
  }

  $('pod-tab-search').addEventListener('click', () => setPodcastModalTab('search'));
  $('pod-tab-rss').addEventListener('click', () => setPodcastModalTab('rss'));
  $('podcast-modal-close').addEventListener('click', () => $('podcast-modal').classList.add('hidden'));
  $('podcast-modal').addEventListener('click', (e) => {
    if (e.target.id === 'podcast-modal') $('podcast-modal').classList.add('hidden');
  });

  async function runPodcastDirectorySearch() {
    const q = $('pod-search-input').value.trim();
    const out = $('pod-search-results');
    if (!q) return;
    out.innerHTML = '<div class="radio-dir-empty">Searching podcasts...</div>';
    try {
      const data = await fetch(`/api/podcasts/search?q=${encodeURIComponent(q)}`).then((r) => r.json());
      const list = data.podcasts || [];
      if (!list.length) {
        out.innerHTML = '<div class="radio-dir-empty">No podcasts found. Try another keyword or Manual RSS URL.</div>';
        return;
      }
      out.innerHTML = '';
      list.forEach((pod) => {
        const already = state.podcasts.some((s) => s.feedUrl === pod.feedUrl);
        const item = document.createElement('div');
        item.className = 'radio-dir-item';
        item.innerHTML = `
          <img src="${escapeHtml(pod.artworkUrl || '/icon.svg')}" style="width:42px;height:42px;border-radius:8px;object-fit:cover;flex-shrink:0" alt="" />
          <div class="radio-dir-info">
            <div class="radio-dir-name">${escapeHtml(pod.title)}</div>
            <div class="radio-dir-meta">${escapeHtml([pod.author, pod.genre].filter(Boolean).join(' • '))}</div>
          </div>
          <button type="button" class="radio-dir-add"${already ? ' disabled' : ''}>${already ? 'Subscribed ✓' : '+ Subscribe'}</button>
        `;
        const btn = item.querySelector('.radio-dir-add');
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          btn.textContent = 'Adding...';
          try {
            const res = await fetch('/api/podcasts/subscriptions', {
              method: 'POST',
              headers: userApiHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(pod)
            }).then((r) => r.json());
            state.podcasts = res.subscriptions || state.podcasts;
            state.podcastLatestCache = null;
            btn.textContent = 'Subscribed ✓';
            showToast(`Subscribed to ${pod.title}`);
            if (state.view === 'podcasts') renderPodcasts();
          } catch (err) {
            btn.disabled = false;
            btn.textContent = '+ Subscribe';
            showToast(`Subscribe failed: ${err.message}`);
          }
        });
        out.appendChild(item);
      });
    } catch (err) {
      out.innerHTML = `<div class="radio-dir-empty">Search failed: ${escapeHtml(err.message)}</div>`;
    }
  }

  $('pod-search-btn').addEventListener('click', runPodcastDirectorySearch);
  $('pod-search-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runPodcastDirectorySearch();
    }
  });

  $('pod-rss-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('pod-rss-error');
    errEl.classList.add('hidden');
    const feedUrl = $('pod-rss-url').value.trim();
    try {
      const feed = await fetch(`/api/podcasts/feed?url=${encodeURIComponent(feedUrl)}`).then((r) => r.json());
      if (feed.error) throw new Error(feed.detail || feed.error);
      const res = await fetch('/api/podcasts/subscriptions', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: feed.title,
          author: feed.author,
          feedUrl,
          artworkUrl: feed.artworkUrl
        })
      }).then((r) => r.json());
      state.podcasts = res.subscriptions || state.podcasts;
      state.podcastLatestCache = null;
      $('pod-rss-form').reset();
      $('podcast-modal').classList.add('hidden');
      showToast(`Subscribed to ${feed.title}`);
      renderPodcasts();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // --- Listening Stats Tracker (ticks every 10s while audio is playing) ---
  setInterval(() => {
    if (audio.paused || !state.currentItem) return;
    if (state.currentItem.type === 'song') {
      state.stats.musicSec += 10;
    } else if (state.currentItem.type === 'podcast') {
      if (isCurrentItemAudiobook(state.currentItem)) {
        state.stats.audiobookSec = Number(state.stats.audiobookSec || 0) + 10;
      } else {
        state.stats.podcastSec += 10;
      }
    } else if (state.currentItem.type === 'radio') {
      state.stats.radioSec += 10;
      const id = String(state.currentItem.id);
      const cur = state.stats.radioByStation[id] || { name: state.currentItem.name, sec: 0 };
      cur.name = state.currentItem.name;
      cur.sec += 10;
      state.stats.radioByStation[id] = cur;
    }
    saveStats();
  }, 10000);

  async function renderStats() {
    $('topbar-title').textContent = 'Naviffy Stats';
    const vc = $('view-container');
    vc.innerHTML = '<p style="color:var(--text-secondary)">Loading your listening stats...</p>';

    try {
      const [scanRes, freqRes, , bmRes] = await Promise.all([
        api('getScanStatus').catch(() => ({ scanStatus: {} })),
        api('getAlbumList2', { type: 'frequent', size: 6 }).catch(() => ({ albumList2: {} })),
        loadPodcastState(),
        fetchAudiobookBookmarks('').catch(() => []),
        loadAbsLibrary().catch(() => null)
      ]);

      const totalTracks = scanRes.scanStatus?.count || 0;
      const topAlbums = freqRes.albumList2?.album || [];
      const st = state.stats;
      const bookSec = Number(st.audiobookSec || 0);
      const totalSec = st.musicSec + st.radioSec + st.podcastSec + bookSec;
      const completedPods = Object.values(state.podcastProgress || {}).filter(
        (p) => p && p.completed && !isLibriVoxProgress(p)
      ).length;
      const finishedAbsBooks = Object.values(state.absProgress || {}).filter((p) => p && p.isFinished).length;
      const totalBookmarks = Array.isArray(bmRes) ? bmRes.length : 0;

      const mPct = totalSec ? (st.musicSec / totalSec) * 100 : 25;
      const rPct = totalSec ? (st.radioSec / totalSec) * 100 : 25;
      const pPct = totalSec ? (st.podcastSec / totalSec) * 100 : 25;
      const bPct = totalSec ? (bookSec / totalSec) * 100 : 25;

      vc.innerHTML = `
        <div class="section-header" style="margin-bottom:16px">
          <h2>Your Listening Overview</h2>
          <button type="button" id="open-wrapped-btn" class="btn-primary" style="padding:9px 16px;font-size:13px">✨ View Naviffy Wrapped</button>
        </div>
        <div class="stats-kpi-grid">
          <div class="stats-kpi-card">
            <div class="stats-kpi-label">Library Tracks</div>
            <div class="stats-kpi-value">${totalTracks.toLocaleString()}</div>
            <div class="stats-kpi-sub">On Navidrome</div>
          </div>
          <div class="stats-kpi-card">
            <div class="stats-kpi-label">Listening Time</div>
            <div class="stats-kpi-value">${formatHoursMins(totalSec)}</div>
            <div class="stats-kpi-sub">Music • Radio • Podcasts • Books</div>
          </div>
          <div class="stats-kpi-card">
            <div class="stats-kpi-label">Radio Discoveries</div>
            <div class="stats-kpi-value">${state.radioHistory.length}</div>
            <div class="stats-kpi-sub">${st.soulseekDownloads} sent to Soulseek</div>
          </div>
          <div class="stats-kpi-card">
            <div class="stats-kpi-label">Podcasts</div>
            <div class="stats-kpi-value">${state.podcasts.length}</div>
            <div class="stats-kpi-sub">${completedPods} episode(s) finished</div>
          </div>
          <div class="stats-kpi-card">
            <div class="stats-kpi-label">Audiobooks</div>
            <div class="stats-kpi-value">${formatHoursMins(bookSec)}</div>
            <div class="stats-kpi-sub">${finishedAbsBooks} finished • ${totalBookmarks} bookmark(s)</div>
          </div>
        </div>

        <section class="section">
          <div class="section-header"><h2>Listening Mix</h2></div>
          <div class="settings-card">
            <div class="stats-mix-bar">
              <div class="stats-mix-music" style="width:${mPct.toFixed(1)}%"></div>
              <div class="stats-mix-radio" style="width:${rPct.toFixed(1)}%"></div>
              <div class="stats-mix-pod" style="width:${pPct.toFixed(1)}%"></div>
              <div class="stats-mix-book" style="width:${bPct.toFixed(1)}%"></div>
            </div>
            <div class="stats-legend">
              <span><i class="legend-dot" style="background:#1ed760"></i>Music: ${formatHoursMins(st.musicSec)}</span>
              <span><i class="legend-dot" style="background:#f43f5e"></i>Live Radio: ${formatHoursMins(st.radioSec)}</span>
              <span><i class="legend-dot" style="background:#38bdf8"></i>Podcasts: ${formatHoursMins(st.podcastSec)}</span>
              <span><i class="legend-dot" style="background:#a855f7"></i>Audiobooks: ${formatHoursMins(bookSec)}</span>
            </div>
          </div>
        </section>

        <div id="stats-radio-wrap"></div>
        <div id="stats-albums-wrap"></div>
      `;

      // Favorite Live Radio Stations
      const radioEntries = Object.entries(st.radioByStation || {})
        .map(([id, v]) => ({ id, name: v.name, sec: v.sec }))
        .filter((x) => x.sec > 0)
        .sort((a, b) => b.sec - a.sec)
        .slice(0, 5);

      $('open-wrapped-btn')?.addEventListener('click', () => {
        openWrappedModal({
          totalTracks,
          totalSec,
          musicSec: st.musicSec,
          radioSec: st.radioSec,
          podcastSec: st.podcastSec,
          bookSec,
          radioDiscoveries: state.radioHistory.length,
          soulseekDownloads: st.soulseekDownloads,
          podcastsCount: state.podcasts.length,
          completedPods,
          finishedAbsBooks,
          totalBookmarks,
          topRadios: radioEntries,
          topAlbums: topAlbums.slice(0, 5),
          offlineStats: getOfflineBreakdown()
        });
      });

      if (radioEntries.length) {
        const rw = $('stats-radio-wrap');
        rw.innerHTML = `<section class="section"><div class="section-header"><h2>Favorite Radio Stations</h2></div><div class="stats-bar-list"></div></section>`;
        const list = rw.querySelector('.stats-bar-list');
        const maxSec = radioEntries[0].sec || 1;
        radioEntries.forEach((entry) => {
          const pct = Math.max(6, Math.round((entry.sec / maxSec) * 100));
          const row = document.createElement('div');
          row.className = 'stats-bar-row';
          row.innerHTML = `
            <div class="stats-bar-top">
              <span>${escapeHtml(entry.name)}</span>
              <span class="stats-bar-meta">${formatHoursMins(entry.sec)}</span>
            </div>
            <div class="pod-progress-track"><div class="pod-progress-fill" style="width:${pct}%;background:#f43f5e"></div></div>
          `;
          row.addEventListener('click', () => {
            const found = state.radios.find((r) => String(r.id) === String(entry.id));
            if (found) playRadioStation(found);
          });
          list.appendChild(row);
        });
      }

      // Top Played Albums
      if (topAlbums.length) {
        const aw = $('stats-albums-wrap');
        aw.innerHTML = `<section class="section"><div class="section-header"><h2>Top Played Albums</h2></div><div class="card-grid"></div></section>`;
        const grid = aw.querySelector('.card-grid');
        topAlbums.forEach((a) => grid.appendChild(createAlbumCard(a)));
      }
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Couldn't load stats</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  // --- Driving / Big-Button Mode (iPhone + Desktop) ---
  function updateDrivingUI() {
    const overlay = $('driving-overlay');
    if (!overlay || overlay.classList.contains('hidden')) return;

    const item = state.currentItem;
    const isRadio = item?.type === 'radio';
    const isPodcast = item?.type === 'podcast';
    const playing = !audio.paused && Boolean(item);

    $('driving-icon-play').classList.toggle('hidden', playing);
    $('driving-icon-pause').classList.toggle('hidden', !playing);

    const badge = $('driving-badge');
    if (isRadio && playing) {
      badge.textContent = '● PLAYING LIVE';
      badge.classList.add('live');
    } else if (isPodcast) {
      badge.textContent = `${isCurrentItemAudiobook(item) ? 'AUDIOBOOK' : 'PODCAST'} • ${state.podcastSpeed}x`;
      badge.classList.remove('live');
    } else if (item) {
      badge.textContent = playing ? 'MUSIC' : 'PAUSED';
      badge.classList.remove('live');
    } else {
      badge.textContent = 'READY';
      badge.classList.remove('live');
    }

    $('driving-prev-lbl').textContent = isPodcast ? `-${state.settings.podcastSkipBack || 15}s` : 'Prev';
    $('driving-next-lbl').textContent = isPodcast ? `+${state.settings.podcastSkipFwd || 30}s` : 'Next';

    if (!item) {
      $('driving-title').textContent = 'Not Playing';
      $('driving-subtitle').textContent = 'Tap a radio preset below or press Play';
    } else if (isRadio) {
      const m = state.radioNowPlaying;
      $('driving-title').textContent = m?.title || item.name;
      $('driving-subtitle').textContent = m?.artist ? `${m.artist} • ${item.name}` : item.name;
    } else if (isPodcast) {
      $('driving-title').textContent = item.title;
      $('driving-subtitle').textContent = item.showTitle || 'Podcast';
    } else {
      $('driving-title').textContent = item.title;
      $('driving-subtitle').textContent = `${item.artist || ''}${item.album ? ' • ' + item.album : ''}`;
    }

    // Top 4 Radio Presets (Pinned first, then Recent/All)
    const presetsWrap = $('driving-presets');
    const top4 = getHomeRadioStations();
    presetsWrap.innerHTML = '';
    if (!top4.length) {
      presetsWrap.innerHTML = '<div style="grid-column:span 2;text-align:center;color:#8e8e93;font-size:14px">Add radio stations to see 1-tap presets here.</div>';
    } else {
      top4.forEach((st, idx) => {
        const isActive = isRadio && String(item.id) === String(st.id) && playing;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `driving-preset-btn${isActive ? ' active' : ''}`;
        btn.style.background = RADIO_GRADIENTS[idx % RADIO_GRADIENTS.length];
        btn.innerHTML = `
          <span>${escapeHtml(st.name)}</span>
          <span class="driving-preset-sub">${isActive ? '● LIVE NOW' : 'TAP TO PLAY'}</span>
        `;
        btn.addEventListener('click', () => playRadioStation(st));
        presetsWrap.appendChild(btn);
      });
    }
  }

  async function openDrivingMode() {
    $('now-playing-sheet').classList.add('hidden');
    $('driving-overlay').classList.remove('hidden');
    updateDrivingUI();
    try {
      if ('wakeLock' in navigator) {
        state.wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {
      // ignore if unsupported
    }
  }

  function closeDrivingMode() {
    $('driving-overlay').classList.add('hidden');
    if (state.wakeLock) {
      state.wakeLock.release().catch(() => {});
      state.wakeLock = null;
    }
  }

  $('topbar-driving-btn').addEventListener('click', openDrivingMode);
  $('np-driving-btn').addEventListener('click', openDrivingMode);
  $('driving-exit-btn').addEventListener('click', closeDrivingMode);
  $('driving-play').addEventListener('click', togglePlayPause);
  $('driving-prev').addEventListener('click', playPrev);
  $('driving-next').addEventListener('click', playNext);

  // --- Audiobooks Hub (Audiobookshelf + LibriVox Free Classics + Soulseek Search) ---
  function getAbsHeaders() {
    const h = {};
    if (state.settings?.absUrl) h['X-Abs-Url'] = state.settings.absUrl;
    if (state.settings?.absToken) h['X-Abs-Token'] = state.settings.absToken;
    return h;
  }

  function absCoverUrl(itemId) {
    const p = new URLSearchParams();
    if (state.settings?.absUrl) p.set('absUrl', state.settings.absUrl);
    if (state.settings?.absToken) p.set('absToken', state.settings.absToken);
    const qs = p.toString();
    return `/api/audiobooks/cover/${encodeURIComponent(itemId)}${qs ? '?' + qs : ''}`;
  }

  function absStreamUrl(contentUrl) {
    const p = new URLSearchParams({ path: contentUrl });
    if (state.settings?.absUrl) p.set('absUrl', state.settings.absUrl);
    if (state.settings?.absToken) p.set('absToken', state.settings.absToken);
    return `/api/audiobooks/stream?${p.toString()}`;
  }

  async function syncAbsBookProgress(item, curSec, durSec, isFinished = false) {
    if (!item?.absItemId) return;
    state.lastPodSyncAt = Date.now();
    const absTime = (item.trackOffset || 0) + curSec;
    const totalDur = item.bookDuration || durSec || 0;
    state.absProgress[item.absItemId] = {
      currentTime: absTime,
      duration: totalDur,
      progress: totalDur > 0 ? Math.min(1, absTime / totalDur) : 0,
      isFinished: Boolean(isFinished),
      lastUpdate: Date.now()
    };
    if (isFinished && state.settings?.autoDeletePlayedBooks !== false && state.offlineSongs[`abs:${item.absItemId}`]) {
      removeOfflineItem(`abs:${item.absItemId}`, true).then(() => {
        showToast('Finished audiobook removed from offline cache');
      });
    }
    try {
      await fetch(`/api/audiobooks/progress/${encodeURIComponent(item.absItemId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAbsHeaders() },
        body: JSON.stringify({
          currentTime: absTime,
          duration: totalDur,
          isFinished
        })
      });
    } catch {
      // ignore offline errors
    }
  }

  function playAbsTrack(book, track, seekSec = 0) {
    stopRadioMetadataPolling();
    state.radioNowPlaying = null;
    destroyHls();

    state.currentItem = {
      type: 'podcast', // reuses speed pill, -15s/+30s skip, Driving Mode & Show Notes!
      absItemId: book.id,
      guid: `abs-${book.id}-${track.index}`,
      title: `${book.title} — ${track.title}`,
      showTitle: book.author || 'Audiobook',
      duration: track.duration || book.duration || 0,
      bookDuration: book.duration || 0,
      trackOffset: track.startOffset || 0,
      description: book.description || '',
      artworkUrl: absCoverUrl(book.id)
    };

    audio.src = absStreamUrl(track.contentUrl);
    audio.playbackRate = Number(state.podcastSpeed || 1);
    const onLoaded = () => {
      audio.removeEventListener('loadedmetadata', onLoaded);
      if (seekSec > 2 && (!audio.duration || seekSec < audio.duration - 5)) {
        audio.currentTime = seekSec;
      }
      audio.playbackRate = Number(state.podcastSpeed || 1);
    };
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.play().catch((err) => showToast(`Audiobook playback error: ${err.message}`));
    updatePlayerUI();
    updateMediaSession();
  }

  async function renderAudiobooks() {
    $('topbar-title').textContent = 'Audiobooks';
    const vc = $('view-container');
    vc.innerHTML = `
      <div id="ab-continue-wrap"></div>
      <div class="section-header">
        <h2>Your Audiobooks</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button id="ab-scan-btn" class="btn-secondary" style="padding:8px 13px;font-size:12px">↻ Scan Books</button>
          <button id="ab-slsk-btn" class="btn-secondary" style="padding:8px 13px;font-size:12px">Find on Soulseek</button>
          <button id="ab-settings-btn" class="btn-ghost-sm">Connect ABS</button>
        </div>
      </div>
      <div id="ab-library-wrap"><p style="color:var(--text-secondary)">Loading Audiobookshelf library...</p></div>

      <section class="section" style="margin-top:28px">
        <div class="section-header"><h2>Free Public-Domain Classics (LibriVox)</h2></div>
        <div class="radio-dir-search-row">
          <input type="search" id="lv-search-input" placeholder="Search free classics by title or author (e.g. Sherlock Holmes, Verne, Twain)..." />
          <button type="button" id="lv-search-btn" class="btn-primary" style="padding:10px 16px;white-space:nowrap">Search</button>
        </div>
        <div id="lv-results" class="radio-dir-list">
          <div class="radio-dir-empty">Search 20,000+ free LibriVox audiobooks and stream chapters immediately.</div>
        </div>
      </section>
    `;

    $('ab-scan-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Scanning...';
      try {
        const res = await fetch('/api/audiobooks/scan', { method: 'POST', headers: getAbsHeaders() }).then((r) => r.json());
        if (res.error) throw new Error(res.error);
        showToast('Audiobookshelf scan started — refreshing in 4s...');
        setTimeout(() => {
          if (state.view === 'audiobooks') renderAudiobooks();
        }, 4000);
      } catch (err) {
        showToast(`Scan failed: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = '↻ Scan Books';
      }
    });
    $('ab-settings-btn').addEventListener('click', () => navigate('settings'));
    $('ab-slsk-btn').addEventListener('click', () => {
      const q = prompt('Search Audiobooks on Soulseek (Author + Book Title):');
      if (q && q.trim()) runSlskModalSearch(`${q.trim()} m4b`);
    });

    const runLvSearch = async () => {
      const q = $('lv-search-input').value.trim();
      const out = $('lv-results');
      if (!q) return;
      out.innerHTML = '<div class="radio-dir-empty">Searching LibriVox...</div>';
      try {
        const data = await fetch(`/api/audiobooks/librivox/search?q=${encodeURIComponent(q)}`).then((r) => r.json());
        const books = data.books || [];
        if (!books.length) {
          out.innerHTML = '<div class="radio-dir-empty">No matching classics found on LibriVox.</div>';
          return;
        }
        out.innerHTML = '';
        books.forEach((b) => {
          const row = document.createElement('div');
          row.className = 'radio-dir-item';
          row.innerHTML = `
            <div class="radio-dir-info">
              <div class="radio-dir-name">${escapeHtml(b.title)}</div>
              <div class="radio-dir-meta">${escapeHtml([b.author, b.totalTime].filter(Boolean).join(' • '))}</div>
            </div>
            <button type="button" class="radio-dir-add">Listen</button>
          `;
          row.querySelector('.radio-dir-add').addEventListener('click', () => navigate('librivox', b));
          out.appendChild(row);
        });
      } catch (err) {
        out.innerHTML = `<div class="radio-dir-empty">Search failed: ${escapeHtml(err.message)}</div>`;
      }
    };

    $('lv-search-btn').addEventListener('click', runLvSearch);
    $('lv-search-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runLvSearch();
      }
    });

    const renderAbContinue = () => {
      const cw = $('ab-continue-wrap');
      if (!cw) return;
      const inProg = getInProgressAudiobooks().slice(0, 6);
      if (!inProg.length) {
        cw.innerHTML = '';
        return;
      }
      cw.innerHTML = `<section class="section"><div class="section-header"><h2>Continue Listening</h2></div><div class="pod-continue-grid"></div></section>`;
      const grid = cw.querySelector('.pod-continue-grid');
      inProg.forEach((entry) => {
        if (entry.kind === 'abs') grid.appendChild(createContinueAudiobookCard(entry.book, entry.prog, false));
        else grid.appendChild(createContinuePodcastCard(entry.prog, false));
      });
    };

    // Load Audiobookshelf library + podcast/LibriVox state
    const libWrap = $('ab-library-wrap');
    try {
      const [data] = await Promise.all([loadAbsLibrary(), loadPodcastState()]);
      renderAbContinue();
      if (!data || !data.configured) {
        libWrap.innerHTML = `
          <div class="empty-state">
            <h3>Connect Audiobookshelf</h3>
            <p>Add your Audiobookshelf URL &amp; API Token in <strong>Settings</strong> to browse and sync your personal audiobooks here—or search free classics below!</p>
          </div>
        `;
        return;
      }
      if (data.error) throw new Error(data.error);
      const books = data.books || [];
      const progMap = data.progress || {};
      if (!books.length) {
        libWrap.innerHTML = '<div class="empty-state"><h3>No audiobooks in Audiobookshelf yet</h3></div>';
        return;
      }
      libWrap.innerHTML = '<div class="card-grid"></div>';
      const grid = libWrap.querySelector('.card-grid');
      books.forEach((b) => {
        const p = progMap[b.id];
        const pct = p ? Math.round((p.progress || 0) * 100) : 0;
        const isOff = Boolean(state.offlineSongs[`abs:${b.id}`]);
        const card = document.createElement('div');
        card.className = 'media-card';
        card.innerHTML = `
          <div class="media-card-art-wrap">
            <img class="media-card-art" src="${b.hasCover ? absCoverUrl(b.id) : '/icon.svg'}" loading="lazy" alt="" />
          </div>
          <div class="media-card-title">${escapeHtml(b.title)}</div>
          <div class="media-card-sub">${escapeHtml(b.author || 'Audiobook')}${pct > 0 ? ` • ${pct}%` : ''}${isOff ? ' • ✓ Offline' : ''}</div>
        `;
        card.addEventListener('click', () => navigate('audiobook', { id: b.id }));
        grid.appendChild(card);
      });
    } catch (err) {
      const offlineBooks = Object.values(state.offlineSongs || {}).filter((x) => x && x.kind === 'audiobook');
      if (offlineBooks.length) {
        libWrap.innerHTML = '<div class="card-grid"></div>';
        const grid = libWrap.querySelector('.card-grid');
        offlineBooks.forEach((b) => {
          const card = document.createElement('div');
          card.className = 'media-card';
          card.innerHTML = `
            <div class="media-card-art-wrap">
              <img class="media-card-art" src="/icon.svg" alt="" />
            </div>
            <div class="media-card-title">${escapeHtml(b.title)}</div>
            <div class="media-card-sub">${escapeHtml(b.author || 'Audiobook')} • ✓ Offline (${formatMB(b.sizeBytes)})</div>
          `;
          card.addEventListener('click', () => navigate('audiobook', { id: b.bookId || b.id }));
          grid.appendChild(card);
        });
      } else {
        libWrap.innerHTML = `<div class="empty-state"><h3>Couldn't reach Audiobookshelf</h3><p>${escapeHtml(err.message)} — check URL &amp; API Token in Settings.</p></div>`;
      }
    }
  }

  // --- Audiobook Bookmarks (Audiobookshelf + LibriVox) ---
  async function fetchAudiobookBookmarks(bookId = '') {
    try {
      const qs = bookId ? `?bookId=${encodeURIComponent(bookId)}` : '';
      const data = await fetch(`/api/audiobooks/bookmarks${qs}`, { headers: userApiHeaders() }).then((r) => r.json());
      const list = Array.isArray(data.bookmarks) ? data.bookmarks : [];
      if (!bookId) state.audiobookBookmarks = list;
      return list;
    } catch {
      return [];
    }
  }

  async function saveAudiobookBookmark(payload) {
    const r = await fetch('/api/audiobooks/bookmarks', {
      method: 'POST',
      headers: userApiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Could not save bookmark');
    return data;
  }

  async function deleteAudiobookBookmark(id) {
    const r = await fetch(`/api/audiobooks/bookmarks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: userApiHeaders()
    });
    if (!r.ok) throw new Error('Could not delete bookmark');
  }

  async function bookmarkCurrentlyPlayingAudiobook() {
    const item = state.currentItem;
    if (!isCurrentItemAudiobook(item)) return;
    const isAbs = Boolean(item.absItemId);
    const bookId = isAbs ? item.absItemId : item.showId;
    const curTime = isAbs ? (item.trackOffset || 0) + (audio.currentTime || 0) : audio.currentTime || 0;
    const note = prompt(`Add bookmark at ${formatTime(curTime)} (optional note):`, '');
    if (note === null) return;
    try {
      await saveAudiobookBookmark({
        bookId,
        bookTitle: isAbs ? (item.title.split(' — ')[0] || item.title) : item.showTitle,
        time: Math.floor(curTime),
        chapterTitle: item.title || '',
        note: note.trim(),
        guid: item.guid || '',
        audioUrl: item.audioUrl || '',
        feedUrl: item.feedUrl || '',
        artworkUrl: item.artworkUrl || '',
        source: isAbs ? 'abs' : 'librivox'
      });
      showToast(`Bookmarked at ${formatTime(curTime)}`);
      if (state.view === 'audiobook' && state.viewParams?.id === bookId) {
        renderAudiobookDetail(bookId);
      } else if (state.view === 'librivox' && state.viewParams?.id === bookId) {
        renderLibriVoxBook(state.viewParams);
      }
    } catch (err) {
      showToast(`Bookmark error: ${err.message}`);
    }
  }

  $('np-bookmark-btn')?.addEventListener('click', bookmarkCurrentlyPlayingAudiobook);

  function renderBookmarksSection(container, bookmarks, onJump, onAfterDelete) {
    if (!container) return;
    if (!bookmarks.length) {
      container.innerHTML = '';
      return;
    }
    container.innerHTML = `
      <div class="section-header"><h2>Bookmarks (${bookmarks.length})</h2></div>
      <div class="bookmark-list"></div>
    `;
    const list = container.querySelector('.bookmark-list');
    bookmarks.forEach((bm) => {
      const row = document.createElement('div');
      row.className = 'bookmark-row';
      const dateStr = bm.createdAt
        ? new Date(bm.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
        : '';
      row.innerHTML = `
        <div class="bookmark-main">
          <div class="bookmark-top">
            <span class="bookmark-time-pill">${formatTime(bm.time)}</span>
            ${bm.chapterTitle ? `<span class="bookmark-chapter">${escapeHtml(bm.chapterTitle)}</span>` : ''}
            ${dateStr ? `<span style="font-size:11px;color:var(--text-secondary)">${escapeHtml(dateStr)}</span>` : ''}
          </div>
          ${bm.note ? `<div class="bookmark-note">${escapeHtml(bm.note)}</div>` : ''}
        </div>
        <div class="episode-actions">
          <button type="button" class="btn-primary bm-jump-btn" style="padding:6px 12px;font-size:12px">Jump</button>
          <button type="button" class="copy-btn bm-del-btn" title="Delete bookmark">✕</button>
        </div>
      `;
      row.querySelector('.bm-jump-btn').addEventListener('click', () => onJump(bm));
      row.querySelector('.bm-del-btn').addEventListener('click', async () => {
        try {
          await deleteAudiobookBookmark(bm.id);
          showToast('Bookmark removed');
          onAfterDelete();
        } catch (err) {
          showToast(err.message);
        }
      });
      list.appendChild(row);
    });
  }

  async function renderAudiobookDetail(bookId) {
    const vc = $('view-container');
    vc.innerHTML = '<p style="color:var(--text-secondary)">Loading audiobook...</p>';
    try {
      let book = null;
      try {
        const res = await fetch(`/api/audiobooks/item/${encodeURIComponent(bookId)}`, { headers: getAbsHeaders() }).then((r) => r.json());
        if (!res.error) book = res;
      } catch {
        // offline fallback below
      }
      const cachedBook = state.offlineSongs[`abs:${bookId}`];
      if (!book && cachedBook) {
        book = {
          id: cachedBook.bookId || bookId,
          title: cachedBook.title,
          author: cachedBook.author,
          narrator: cachedBook.narrator,
          description: cachedBook.description,
          duration: cachedBook.duration,
          tracks: cachedBook.tracks || [],
          chapters: cachedBook.chapters || [],
          progress: state.absProgress?.[bookId] || null
        };
      }
      if (!book) throw new Error('Audiobook unavailable offline — save it offline first while connected');
      $('topbar-title').textContent = book.title;
      const tracks = book.tracks || [];
      const chapters = book.chapters || [];
      const curTime = book.progress?.currentTime || 0;
      const offEntry = state.offlineSongs[`abs:${book.id}`];

      const jumpToTime = (sec) => {
        if (!tracks.length) return showToast('No audio tracks in this book');
        const tr = tracks.find((t) => sec >= t.startOffset && sec < t.startOffset + t.duration) || tracks[0];
        playAbsTrack(book, tr, Math.max(0, sec - tr.startOffset));
      };

      const findChapterForTime = (sec) => {
        const ch = chapters.find((c) => sec >= c.start && sec < c.end);
        return ch ? ch.title : '';
      };

      vc.innerHTML = `
        <div class="detail-hero">
          <img class="detail-art" src="${absCoverUrl(book.id)}" onerror="this.src='/icon.svg'" alt="" />
          <div class="detail-meta">
            <div class="detail-type">Audiobook${offEntry ? ' • ✓ Saved Offline' : ''}</div>
            <h1 class="detail-title">${escapeHtml(book.title)}</h1>
            <div class="detail-sub">${escapeHtml([book.author, book.narrator ? `Narrated by ${book.narrator}` : '', formatTime(book.duration)].filter(Boolean).join(' • '))}</div>
            <div class="detail-actions">
              <button id="ab-resume-btn" class="btn-primary">${curTime > 10 ? `Resume (${formatTime(curTime)})` : 'Play Book'}</button>
              <button id="ab-bookmark-btn" class="btn-secondary">+ Bookmark</button>
              <button id="ab-offline-btn" class="btn-secondary">${offEntry ? `✓ Saved Offline (${formatMB(offEntry.sizeBytes)})` : '↓ Save Offline'}</button>
            </div>
          </div>
        </div>
        <div id="ab-bookmarks-wrap"></div>
        <div class="section-header"><h2>${chapters.length ? 'Chapters' : 'Audio Files'}</h2></div>
        <div class="episode-list" id="ab-chapters-list"></div>
      `;

      const loadBookMarks = async () => {
        const bms = await fetchAudiobookBookmarks(book.id);
        renderBookmarksSection(
          $('ab-bookmarks-wrap'),
          bms,
          (bm) => jumpToTime(bm.time),
          loadBookMarks
        );
      };
      loadBookMarks();

      $('ab-resume-btn').addEventListener('click', () => jumpToTime(curTime));
      $('ab-bookmark-btn').addEventListener('click', async () => {
        const isPlayingThis = state.currentItem?.absItemId === book.id;
        const pos = isPlayingThis
          ? (state.currentItem.trackOffset || 0) + (audio.currentTime || 0)
          : curTime;
        const note = prompt(`Bookmark at ${formatTime(pos)} (optional note):`, '');
        if (note === null) return;
        try {
          await saveAudiobookBookmark({
            bookId: book.id,
            bookTitle: book.title,
            time: Math.floor(pos),
            chapterTitle: findChapterForTime(pos),
            note: note.trim(),
            source: 'abs'
          });
          showToast(`Bookmarked at ${formatTime(pos)}`);
          loadBookMarks();
        } catch (err) {
          showToast(`Bookmark error: ${err.message}`);
        }
      });
      $('ab-offline-btn').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const key = `abs:${book.id}`;
        if (state.offlineSongs[key]) {
          await removeOfflineItem(key);
          renderAudiobookDetail(book.id);
        } else {
          await cacheAudiobookOffline(book, btn);
          if (state.offlineSongs[key]) renderAudiobookDetail(book.id);
        }
      });

      const list = $('ab-chapters-list');
      if (chapters.length) {
        chapters.forEach((ch, idx) => {
          const row = document.createElement('div');
          row.className = 'episode-row';
          row.innerHTML = `
            <div class="episode-info">
              <div class="episode-title">${escapeHtml(ch.title || `Chapter ${idx + 1}`)}</div>
              <div class="episode-meta"><span>Starts at ${formatTime(ch.start)}</span><span>${formatTime(Math.max(0, ch.end - ch.start))}</span></div>
            </div>
            <button type="button" class="btn-primary" style="padding:7px 14px;font-size:12px">Play</button>
          `;
          row.querySelector('button').addEventListener('click', () => jumpToTime(ch.start));
          list.appendChild(row);
        });
      } else {
        tracks.forEach((tr) => {
          const row = document.createElement('div');
          row.className = 'episode-row';
          row.innerHTML = `
            <div class="episode-info">
              <div class="episode-title">${escapeHtml(tr.title)}</div>
              <div class="episode-meta"><span>${formatTime(tr.duration)}</span></div>
            </div>
            <button type="button" class="btn-primary" style="padding:7px 14px;font-size:12px">Play</button>
          `;
          row.querySelector('button').addEventListener('click', () => playAbsTrack(book, tr, 0));
          list.appendChild(row);
        });
      }
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Couldn't load audiobook</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  async function renderLibriVoxBook(book) {
    const vc = $('view-container');
    $('topbar-title').textContent = book.title || 'LibriVox Audiobook';
    vc.innerHTML = '<p style="color:var(--text-secondary)">Loading LibriVox chapters...</p>';
    try {
      const feed = await fetch(`/api/podcasts/feed?url=${encodeURIComponent(book.feedUrl)}`).then((r) => r.json());
      if (feed.error) throw new Error(feed.detail || feed.error);
      const chapters = feed.episodes || [];
      const showObj = { id: book.id, title: book.title, feedUrl: book.feedUrl, artworkUrl: feed.artworkUrl || '/icon.svg' };

      vc.innerHTML = `
        <div class="detail-hero">
          <img class="detail-art" src="${escapeHtml(showObj.artworkUrl)}" alt="" />
          <div class="detail-meta">
            <div class="detail-type">Free Audiobook • LibriVox</div>
            <h1 class="detail-title">${escapeHtml(book.title)}</h1>
            <div class="detail-sub">${escapeHtml([book.author, book.totalTime, `${chapters.length} chapters`].filter(Boolean).join(' • '))}</div>
            <div class="detail-actions">
              ${chapters.length ? '<button id="lv-play-first" class="btn-primary">Play Chapter 1</button>' : ''}
              <button id="lv-bookmark-btn" class="btn-secondary">+ Bookmark</button>
              ${chapters.length ? '<button id="lv-save-all" class="btn-secondary">↓ Save Book Offline</button>' : ''}
            </div>
          </div>
        </div>
        <div id="lv-bookmarks-wrap"></div>
        <div class="episode-list" id="lv-ch-list"></div>
      `;
      if (chapters.length) {
        $('lv-play-first').addEventListener('click', () => playPodcastEpisode(chapters[0], showObj));
        $('lv-save-all')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          let saved = 0;
          for (let i = 0; i < chapters.length; i++) {
            btn.textContent = `Saving ${i + 1}/${chapters.length}...`;
            await cachePodcastEpisodeOffline(chapters[i], showObj);
            if (state.offlineSongs[`pod:${chapters[i].audioUrl}`]) saved += 1;
          }
          btn.disabled = false;
          btn.textContent = saved ? `✓ Saved (${saved}/${chapters.length} ch)` : '↓ Save Book Offline';
        });
      }
      const loadLvBookmarks = async () => {
        const bms = await fetchAudiobookBookmarks(book.id);
        renderBookmarksSection(
          $('lv-bookmarks-wrap'),
          bms,
          (bm) => {
            const matched = chapters.find((c) => c.guid === bm.guid || c.audioUrl === bm.audioUrl) || chapters[0];
            if (matched) playPodcastEpisode(matched, showObj, bm.time);
          },
          loadLvBookmarks
        );
      };
      loadLvBookmarks();
      $('lv-bookmark-btn').addEventListener('click', async () => {
        const isPlayingThis = state.currentItem?.showId === book.id;
        const pos = isPlayingThis ? audio.currentTime || 0 : 0;
        const chTitle = isPlayingThis ? state.currentItem.title : chapters[0]?.title || '';
        const guid = isPlayingThis ? state.currentItem.guid : chapters[0]?.guid || '';
        const audioUrl = isPlayingThis ? state.currentItem.audioUrl : chapters[0]?.audioUrl || '';
        const note = prompt(`Bookmark "${chTitle || book.title}" at ${formatTime(pos)} (optional note):`, '');
        if (note === null) return;
        try {
          await saveAudiobookBookmark({
            bookId: book.id,
            bookTitle: book.title,
            time: Math.floor(pos),
            chapterTitle: chTitle,
            note: note.trim(),
            guid,
            audioUrl,
            feedUrl: book.feedUrl,
            artworkUrl: showObj.artworkUrl,
            source: 'librivox'
          });
          showToast(`Bookmarked at ${formatTime(pos)}`);
          loadLvBookmarks();
        } catch (err) {
          showToast(`Bookmark error: ${err.message}`);
        }
      });
      const list = $('lv-ch-list');
      chapters.forEach((ch) => {
        const row = document.createElement('div');
        row.className = 'episode-row';
        row.innerHTML = `
          <div class="episode-info">
            <div class="episode-title">${escapeHtml(ch.title)}</div>
            <div class="episode-meta">${ch.duration ? `<span>${formatTime(ch.duration)}</span>` : ''}</div>
          </div>
          <div class="episode-actions">
            <button type="button" class="btn-primary lv-play-btn" style="padding:7px 14px;font-size:12px">Play</button>
            <button type="button" class="copy-btn lv-off-btn" title="Save chapter offline">↓</button>
          </div>
        `;
        row.querySelector('.lv-play-btn').addEventListener('click', () => playPodcastEpisode(ch, showObj));
        row.querySelector('.lv-off-btn').addEventListener('click', (e) => cachePodcastEpisodeOffline(ch, showObj, e.currentTarget));
        list.appendChild(row);
      });
    } catch (err) {
      vc.innerHTML = `<div class="empty-state"><h3>Couldn't load LibriVox chapters</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  // Graceful image error fallback so broken/missing artwork never shows a broken icon
  $('player-art').addEventListener('error', () => {
    $('player-art').classList.add('hidden');
    $('player-art-placeholder').classList.remove('hidden');
  });
  $('np-art').addEventListener('error', () => {
    $('np-art').classList.add('hidden');
    $('np-art-placeholder').classList.remove('hidden');
  });

  // --- Command Palette (Cmd+K / /) & Global Keyboard Shortcuts ---
  let cmdkItems = [];
  let cmdkActiveIdx = 0;
  let cmdkTimer = null;
  let cmdkReqSeq = 0;
  let prevVolumeBeforeMute = 0.9;

  function openCmdk() {
    const modal = $('cmdk-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    const inp = $('cmdk-input');
    inp.value = '';
    cmdkActiveIdx = 0;
    renderCmdkResults('');
    setTimeout(() => inp.focus(), 20);
  }

  function closeCmdk() {
    $('cmdk-modal')?.classList.add('hidden');
  }

  function buildLocalCmdkItems(query) {
    const q = query.trim().toLowerCase();
    const groups = [];

    const actions = [
      { title: audio.paused ? 'Play' : 'Pause', sub: 'Playback', badge: 'Space', run: () => togglePlayPause() },
      { title: 'Next Track', sub: 'Playback', badge: 'N', run: () => playNext() },
      { title: 'Previous Track', sub: 'Playback', badge: 'P', run: () => playPrev() },
      { title: 'Go to Home', sub: 'Navigation', badge: 'View', run: () => navigate('home') },
      { title: 'Go to Radio', sub: 'Navigation', badge: 'View', run: () => navigate('radio') },
      { title: 'Go to Podcasts', sub: 'Navigation', badge: 'View', run: () => navigate('podcasts') },
      { title: 'Go to Audiobooks', sub: 'Navigation', badge: 'View', run: () => navigate('audiobooks') },
      { title: 'Go to Live Concerts', sub: 'Internet Archive (250k+ Shows)', badge: 'View', run: () => navigate('concerts') },
      { title: 'Boston Live Shows This Week', sub: 'Local clubs (BostonShows.org) + SeatGeek Boston', badge: 'Live', run: () => openBostonShowsModal() },
      { title: 'Go to Your Library', sub: 'Navigation', badge: 'View', run: () => navigate('library') },
      { title: 'Open Play Queue', sub: 'Navigation', badge: 'Q', run: () => navigate('queue') },
      { title: 'Open Stats', sub: 'Navigation', badge: 'View', run: () => navigate('stats') },
      { title: 'Open Settings', sub: 'Navigation', badge: 'View', run: () => navigate('settings') },
      { title: 'Open Equalizer', sub: 'Audio', badge: 'E', run: () => openEqModal() },
      { title: 'Toggle Driving Mode', sub: 'Car / Big-Button UI', badge: 'D', run: () => openDrivingMode() },
      { title: 'Keyboard Shortcuts', sub: 'View all hotkeys', badge: '?', run: () => $('shortcuts-modal')?.classList.remove('hidden') }
    ].filter((a) => !q || `${a.title} ${a.sub}`.toLowerCase().includes(q));

    const radios = (state.radios || [])
      .filter((r) => !q || String(r.name || '').toLowerCase().includes(q))
      .slice(0, q ? 8 : 4)
      .map((r) => ({ title: r.name, sub: 'Live Radio Station', badge: 'Radio', run: () => playRadioStation(r) }));

    const playlists = (state.playlists || [])
      .filter((p) => !q || String(p.name || '').toLowerCase().includes(q))
      .slice(0, q ? 6 : 3)
      .map((p) => ({
        title: p.name,
        sub: `${p.songCount || 0} tracks`,
        badge: 'Playlist',
        run: () => navigate('playlist', { id: p.id })
      }));

    const podcasts = (state.podcasts || [])
      .filter((p) => !q || `${p.title} ${p.author || ''}`.toLowerCase().includes(q))
      .slice(0, q ? 6 : 3)
      .map((p) => ({
        title: p.title,
        sub: p.author || 'Podcast',
        badge: 'Podcast',
        run: () => navigate('podcast-detail', { show: p })
      }));

    if (radios.length) groups.push({ label: 'Live Radio', items: radios });
    if (playlists.length) groups.push({ label: 'Playlists', items: playlists });
    if (podcasts.length) groups.push({ label: 'Podcasts', items: podcasts });
    if (actions.length) groups.push({ label: 'Quick Actions', items: actions.slice(0, q ? 8 : 6) });
    return groups;
  }

  function paintCmdkGroups(groups) {
    const box = $('cmdk-results');
    if (!box) return;
    cmdkItems = [];
    box.innerHTML = '';

    for (const grp of groups) {
      if (!grp.items.length) continue;
      const lbl = document.createElement('div');
      lbl.className = 'cmdk-group-label';
      lbl.textContent = grp.label;
      box.appendChild(lbl);

      for (const item of grp.items) {
        const idx = cmdkItems.length;
        cmdkItems.push(item);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cmdk-item${idx === cmdkActiveIdx ? ' active' : ''}`;
        btn.dataset.cmdkIdx = String(idx);
        btn.innerHTML = `
          <div class="cmdk-item-main">
            <div class="cmdk-item-title">${escapeHtml(item.title)}</div>
            <div class="cmdk-item-sub">${escapeHtml(item.sub || '')}</div>
          </div>
          <span class="cmdk-item-badge">${escapeHtml(item.badge || '')}</span>
        `;
        btn.addEventListener('click', () => {
          closeCmdk();
          item.run();
        });
        btn.addEventListener('mouseenter', () => {
          cmdkActiveIdx = idx;
          updateCmdkHighlight();
        });
        box.appendChild(btn);
      }
    }

    if (!cmdkItems.length) {
      box.innerHTML = '<div class="radio-dir-empty">No matches found. Try another keyword.</div>';
    }
  }

  function updateCmdkHighlight() {
    const box = $('cmdk-results');
    if (!box) return;
    box.querySelectorAll('.cmdk-item').forEach((el) => {
      const active = Number(el.dataset.cmdkIdx) === cmdkActiveIdx;
      el.classList.toggle('active', active);
      if (active) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderCmdkResults(query) {
    const localGroups = buildLocalCmdkItems(query);
    cmdkActiveIdx = 0;
    paintCmdkGroups(localGroups);

    const trimmed = query.trim();
    if (trimmed.length < 2 || !state.auth) return;

    clearTimeout(cmdkTimer);
    const seq = ++cmdkReqSeq;
    cmdkTimer = setTimeout(async () => {
      try {
        const res = await api('search3', { query: trimmed, songCount: 6, albumCount: 4, artistCount: 4 });
        if (seq !== cmdkReqSeq || $('cmdk-modal').classList.contains('hidden')) return;
        const r = res.searchResult3 || {};
        const extraGroups = [];
        if (r.song?.length) {
          extraGroups.push({
            label: 'Songs',
            items: r.song.map((s) => ({
              title: s.title,
              sub: `${s.artist || 'Unknown'}${s.album ? ' • ' + s.album : ''}`,
              badge: 'Song',
              run: () => playSongList(r.song, r.song.indexOf(s))
            }))
          });
        }
        if (r.album?.length) {
          extraGroups.push({
            label: 'Albums',
            items: r.album.map((a) => ({
              title: a.name,
              sub: a.artist || 'Album',
              badge: 'Album',
              run: () => navigate('album', { id: a.id })
            }))
          });
        }
        if (r.artist?.length) {
          extraGroups.push({
            label: 'Artists',
            items: r.artist.map((a) => ({
              title: a.name,
              sub: `${a.albumCount || 0} albums`,
              badge: 'Artist',
              run: () => navigate('artist', { id: a.id })
            }))
          });
        }
        if (extraGroups.length) {
          paintCmdkGroups([...extraGroups, ...localGroups]);
        }
      } catch {
        // ignore search errors
      }
    }, 180);
  }

  $('topbar-cmdk-btn')?.addEventListener('click', openCmdk);
  $('cmdk-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'cmdk-modal') closeCmdk();
  });
  $('cmdk-input')?.addEventListener('input', (e) => renderCmdkResults(e.target.value));
  $('cmdk-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cmdkItems.length) {
        cmdkActiveIdx = (cmdkActiveIdx + 1) % cmdkItems.length;
        updateCmdkHighlight();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdkItems.length) {
        cmdkActiveIdx = (cmdkActiveIdx - 1 + cmdkItems.length) % cmdkItems.length;
        updateCmdkHighlight();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = cmdkItems[cmdkActiveIdx];
      if (chosen) {
        closeCmdk();
        chosen.run();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCmdk();
    }
  });

  $('shortcuts-modal-close')?.addEventListener('click', () => $('shortcuts-modal').classList.add('hidden'));
  $('shortcuts-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'shortcuts-modal') $('shortcuts-modal').classList.add('hidden');
  });

  function isTypingTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function closeTopmostOverlay() {
    const ids = [
      'cmdk-modal',
      'shortcuts-modal',
      'eq-modal',
      'slsk-modal',
      'radio-modal',
      'radio-edit-modal',
      'podcast-modal',
      'playlist-create-modal',
      'add-to-playlist-modal',
      'now-playing-sheet'
    ];
    for (const id of ids) {
      const el = $(id);
      if (el && !el.classList.contains('hidden')) {
        el.classList.add('hidden');
        if (id === 'now-playing-sheet') stopVisualizerLoop();
        return true;
      }
    }
    if (!$('driving-overlay')?.classList.contains('hidden')) {
      closeDrivingMode();
      return true;
    }
    return false;
  }

  document.addEventListener('keydown', (e) => {
    // Cmd+K / Ctrl+K works anywhere when logged in
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      if (!state.auth) return;
      e.preventDefault();
      if ($('cmdk-modal')?.classList.contains('hidden')) openCmdk();
      else closeCmdk();
      return;
    }

    if (e.key === 'Escape') {
      if (closeTopmostOverlay()) e.preventDefault();
      return;
    }

    if (!state.auth || isTypingTarget(e.target)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const key = e.key.toLowerCase();
    if (e.key === '/') {
      e.preventDefault();
      openCmdk();
    } else if (e.key === '?') {
      e.preventDefault();
      $('shortcuts-modal')?.classList.toggle('hidden');
    } else if (e.code === 'Space') {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key === 'ArrowRight' && e.shiftKey) {
      e.preventDefault();
      playNext();
    } else if (e.key === 'ArrowLeft' && e.shiftKey) {
      e.preventDefault();
      playPrev();
    } else if (e.key === 'ArrowRight') {
      if (state.currentItem?.type !== 'radio' && audio.duration) {
        e.preventDefault();
        const step = state.currentItem?.type === 'podcast' ? Number(state.settings.podcastSkipFwd || 30) : 10;
        audio.currentTime = Math.min(audio.duration, (audio.currentTime || 0) + step);
      }
    } else if (e.key === 'ArrowLeft') {
      if (state.currentItem?.type !== 'radio' && audio.duration) {
        e.preventDefault();
        const step = state.currentItem?.type === 'podcast' ? Number(state.settings.podcastSkipBack || 15) : 10;
        audio.currentTime = Math.max(0, (audio.currentTime || 0) - step);
      }
    } else if (e.key === 'ArrowUp' && e.shiftKey) {
      e.preventDefault();
      const bar = $('volume-bar');
      bar.value = String(Math.min(1, Number(bar.value) + 0.1));
      applyEffectiveVolume();
      showToast(`Volume ${Math.round(Number(bar.value) * 100)}%`);
    } else if (e.key === 'ArrowDown' && e.shiftKey) {
      e.preventDefault();
      const bar = $('volume-bar');
      bar.value = String(Math.max(0, Number(bar.value) - 0.1));
      applyEffectiveVolume();
      showToast(`Volume ${Math.round(Number(bar.value) * 100)}%`);
    } else if (key === 'n') {
      e.preventDefault();
      playNext();
    } else if (key === 'p') {
      e.preventDefault();
      playPrev();
    } else if (key === 'm') {
      e.preventDefault();
      const bar = $('volume-bar');
      const cur = Number(bar.value);
      if (cur > 0) {
        prevVolumeBeforeMute = cur;
        bar.value = '0';
        showToast('Muted');
      } else {
        bar.value = String(prevVolumeBeforeMute || 0.9);
        showToast(`Unmuted (${Math.round(Number(bar.value) * 100)}%)`);
      }
      applyEffectiveVolume();
    } else if (key === 's') {
      e.preventDefault();
      toggleShuffle();
      showToast(state.shuffle ? 'Shuffle On' : 'Shuffle Off');
    } else if (key === 'r') {
      e.preventDefault();
      toggleRepeat();
      showToast(state.repeat ? 'Repeat On' : 'Repeat Off');
    } else if (key === 'l') {
      e.preventDefault();
      if (state.currentItem) {
        $('now-playing-sheet')?.classList.remove('hidden');
        $('np-lyrics-btn')?.click();
        syncVisualizerState();
      }
    } else if (key === 'q') {
      e.preventDefault();
      navigate('queue');
    } else if (key === 'e') {
      e.preventDefault();
      if ($('eq-modal')?.classList.contains('hidden')) openEqModal();
      else $('eq-modal')?.classList.add('hidden');
    } else if (key === 'd') {
      e.preventDefault();
      if ($('driving-overlay')?.classList.contains('hidden')) openDrivingMode();
      else closeDrivingMode();
    }
  });

  // =========================================================================
  // Feature 4: Cross-Device Remote Control & Playback Handoff
  // =========================================================================
  function buildRemoteSnapshot() {
    const item = state.currentItem;
    const slimItem = item
      ? {
          type: item.type,
          id: item.id || '',
          title: item.title || item.name || '',
          name: item.name || '',
          artist: item.artist || '',
          album: item.album || '',
          coverArt: item.coverArt || '',
          artworkUrl: item.artworkUrl || '',
          streamUrl: item.streamUrl || '',
          audioUrl: item.audioUrl || '',
          guid: item.guid || '',
          showId: item.showId || '',
          showTitle: item.showTitle || '',
          feedUrl: item.feedUrl || '',
          absItemId: item.absItemId || '',
          trackOffset: item.trackOffset || 0,
          duration: item.duration || 0
        }
      : null;
    return {
      deviceId: state.deviceId,
      deviceName: state.deviceName,
      isPlaying: !audio.paused && Boolean(item),
      volume: audio.volume,
      currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      duration: Number.isFinite(audio.duration) ? audio.duration : (item?.duration || 0),
      podcastSpeed: Number(state.podcastSpeed || 1),
      currentItem: slimItem,
      queue: state.currentItem?.type === 'song' ? state.queue.slice(0, 80) : [],
      queueIndex: state.queueIndex
    };
  }

  function updateDevicesBadge() {
    const badge = $('topbar-devices-badge');
    if (!badge) return;
    const others = (state.remoteDevices || []).filter((d) => d.deviceId !== state.deviceId);
    badge.textContent = String(others.length);
    badge.classList.toggle('hidden', others.length === 0);
  }

  async function applyHandoffPayload(payload) {
    if (!payload || !payload.currentItem) return;
    const item = payload.currentItem;
    const seekTo = Math.max(0, Number(payload.currentTime || 0));
    if (item.type === 'radio') {
      playRadio(item);
      showToast(`Handed off radio: ${item.name || item.title}`);
      return;
    }
    if (item.type === 'podcast') {
      if (payload.podcastSpeed) {
        state.podcastSpeed = Number(payload.podcastSpeed);
      }
      if (item.absItemId) {
        navigate('audiobook', { id: item.absItemId });
        showToast(`Opened audiobook "${item.showTitle || item.title}" — tap Resume`);
        return;
      }
      playPodcastEpisode(
        {
          guid: item.guid,
          title: item.title,
          audioUrl: item.audioUrl,
          duration: item.duration,
          artworkUrl: item.artworkUrl
        },
        {
          id: item.showId,
          title: item.showTitle,
          feedUrl: item.feedUrl,
          artworkUrl: item.artworkUrl
        },
        seekTo
      );
      showToast(`Transferred "${item.title}" at ${formatTime(seekTo)}`);
      return;
    }
    // Music song handoff
    const queue = Array.isArray(payload.queue) && payload.queue.length ? payload.queue : [item];
    const idx =
      Number.isFinite(Number(payload.queueIndex)) && payload.queueIndex >= 0 && payload.queueIndex < queue.length
        ? Number(payload.queueIndex)
        : 0;
    state.queue = queue;
    playSongAt(idx);
    if (seekTo > 2) {
      const onLoaded = () => {
        audio.removeEventListener('loadedmetadata', onLoaded);
        if (!audio.duration || seekTo < audio.duration - 2) audio.currentTime = seekTo;
      };
      audio.addEventListener('loadedmetadata', onLoaded);
    }
    showToast(`Transferred "${item.title}" at ${formatTime(seekTo)}`);
  }

  async function executeRemoteCommand(cmd) {
    if (!cmd || !cmd.command) return;
    const { command, payload = {}, from = 'Remote' } = cmd;
    if (command === 'togglePlay') {
      togglePlayPause();
    } else if (command === 'play') {
      if (audio.paused && state.currentItem) audio.play().catch(() => {});
    } else if (command === 'pause') {
      if (!audio.paused) audio.pause();
    } else if (command === 'next') {
      playNext();
    } else if (command === 'prev') {
      playPrev();
    } else if (command === 'volume' && Number.isFinite(Number(payload.volume))) {
      const v = Math.min(1, Math.max(0, Number(payload.volume)));
      audio.volume = v;
      if ($('volume-bar')) $('volume-bar').value = String(v);
    } else if (command === 'seek' && Number.isFinite(Number(payload.time))) {
      audio.currentTime = Math.max(0, Number(payload.time));
    } else if (command === 'handoff') {
      await applyHandoffPayload(payload);
    }
    if (command !== 'volume') {
      showToast(`Remote (${from}): ${command}`);
    }
  }

  async function sendRemoteHeartbeat(renderIfOpen = false) {
    if (!state.auth || state.offlineMode) return;
    try {
      const res = await fetch('/api/remote/heartbeat', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(buildRemoteSnapshot())
      });
      if (!res.ok) return;
      const data = await res.json();
      state.remoteDevices = Array.isArray(data.devices) ? data.devices : [];
      updateDevicesBadge();
      if (Array.isArray(data.commands)) {
        for (const cmd of data.commands) {
          await executeRemoteCommand(cmd);
        }
      }
      if (renderIfOpen && !$('devices-modal')?.classList.contains('hidden')) {
        renderDevicesList();
      }
    } catch {
      // ignore transient offline errors
    }
  }

  function startRemoteHeartbeat() {
    clearInterval(state.remotePollTimer);
    sendRemoteHeartbeat(false);
    state.remotePollTimer = setInterval(() => {
      const modalOpen = !$('devices-modal')?.classList.contains('hidden');
      if (document.visibilityState === 'visible' || !audio.paused || modalOpen) {
        sendRemoteHeartbeat(modalOpen);
      }
    }, 3000);
  }

  async function sendRemoteCommand(targetDeviceId, command, payload = {}) {
    try {
      const res = await fetch('/api/remote/command', {
        method: 'POST',
        headers: userApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          targetDeviceId,
          command,
          payload,
          fromDeviceName: state.deviceName
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Command failed');
      setTimeout(() => sendRemoteHeartbeat(true), 600);
    } catch (err) {
      showToast(`Remote error: ${err.message}`);
    }
  }

  function renderDevicesList() {
    const listEl = $('devices-list');
    if (!listEl) return;
    const devices = state.remoteDevices || [];
    if (!devices.length) {
      listEl.innerHTML = '<div class="radio-dir-empty">No devices online yet. Open Naviffy on another phone or computer signed into the same account!</div>';
      return;
    }
    listEl.innerHTML = '';
    devices.forEach((dev) => {
      const isSelf = dev.deviceId === state.deviceId;
      const card = document.createElement('div');
      card.className = `device-card${isSelf ? ' is-self' : ''}`;
      const item = dev.currentItem;
      const nowLabel = item
        ? `<strong>${escapeHtml(item.title || item.name || 'Playing')}</strong>${
            item.artist || item.showTitle ? ` — ${escapeHtml(item.artist || item.showTitle)}` : ''
          }${dev.duration > 0 ? ` (${formatTime(dev.currentTime)} / ${formatTime(dev.duration)})` : ''}`
        : 'Idle — nothing playing';

      card.innerHTML = `
        <div class="device-card-head">
          <div class="device-name">
            <span class="device-dot" style="background:${dev.isPlaying ? '#1ed760' : '#94a3b8'}"></span>
            <span>${escapeHtml(dev.deviceName)}${isSelf ? ' (This Device)' : ''}</span>
          </div>
          <span class="slsk-state-pill ${dev.isPlaying ? 'completed' : 'queued'}">${dev.isPlaying ? 'Playing' : 'Idle'}</span>
        </div>
        <div class="device-now">${nowLabel}</div>
        ${
          !isSelf
            ? `
          <div class="device-controls-row">
            <button type="button" class="copy-btn dev-prev">⏮ Prev</button>
            <button type="button" class="btn-primary dev-play" style="padding:6px 12px;font-size:12px">${dev.isPlaying ? '⏸ Pause' : '▶ Play'}</button>
            <button type="button" class="copy-btn dev-next">⏭ Next</button>
            ${item ? '<button type="button" class="copy-btn dev-pull" title="Move playback to this device">📲 Transfer Here</button>' : ''}
            ${state.currentItem ? '<button type="button" class="copy-btn dev-push" title="Send what is playing here to this device">📡 Send Here</button>' : ''}
            <label class="device-vol-wrap">
              <span>Vol</span>
              <input type="range" class="device-vol-slider" min="0" max="1" step="0.05" value="${Number(dev.volume ?? 0.9).toFixed(2)}" />
            </label>
          </div>
        `
            : ''
        }
      `;

      if (!isSelf) {
        card.querySelector('.dev-prev')?.addEventListener('click', () => sendRemoteCommand(dev.deviceId, 'prev'));
        card.querySelector('.dev-play')?.addEventListener('click', () => sendRemoteCommand(dev.deviceId, 'togglePlay'));
        card.querySelector('.dev-next')?.addEventListener('click', () => sendRemoteCommand(dev.deviceId, 'next'));
        card.querySelector('.device-vol-slider')?.addEventListener('change', (e) => {
          sendRemoteCommand(dev.deviceId, 'volume', { volume: Number(e.target.value) });
        });
        card.querySelector('.dev-pull')?.addEventListener('click', async () => {
          await applyHandoffPayload(dev);
          await sendRemoteCommand(dev.deviceId, 'pause');
          closeDevicesModal();
        });
        card.querySelector('.dev-push')?.addEventListener('click', async () => {
          const snap = buildRemoteSnapshot();
          await sendRemoteCommand(dev.deviceId, 'handoff', snap);
          if (!audio.paused) audio.pause();
          showToast(`Sent playback to ${dev.deviceName}`);
        });
      }
      listEl.appendChild(card);
    });
  }

  function openDevicesModal() {
    $('device-name-input').value = state.deviceName;
    $('devices-modal').classList.remove('hidden');
    sendRemoteHeartbeat(true);
    clearInterval(state.remoteModalTimer);
    state.remoteModalTimer = setInterval(() => sendRemoteHeartbeat(true), 2000);
  }

  function closeDevicesModal() {
    clearInterval(state.remoteModalTimer);
    state.remoteModalTimer = null;
    $('devices-modal').classList.add('hidden');
  }

  $('topbar-devices-btn')?.addEventListener('click', openDevicesModal);
  $('np-devices-btn')?.addEventListener('click', openDevicesModal);
  $('devices-modal-close')?.addEventListener('click', closeDevicesModal);
  $('devices-refresh-btn')?.addEventListener('click', () => sendRemoteHeartbeat(true));
  $('devices-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'devices-modal') closeDevicesModal();
  });
  $('device-name-save')?.addEventListener('click', () => {
    state.deviceName = setDeviceName($('device-name-input').value);
    showToast(`Device renamed to "${state.deviceName}"`);
    sendRemoteHeartbeat(true);
  });

  // =========================================================================
  // Feature 6: Offline "Flight Mode" Hub
  // =========================================================================
  function updateOfflineModeBanner() {
    const pill = $('topbar-offline-pill');
    if (!pill) return;
    pill.classList.toggle('hidden', !state.offlineMode);
  }

  $('topbar-offline-pill')?.addEventListener('click', () => navigate('offline'));

  window.addEventListener('offline', () => {
    state.offlineMode = true;
    updateOfflineModeBanner();
    showToast('You are offline — Offline Hub is ready');
  });

  window.addEventListener('online', async () => {
    if (state.auth) {
      try {
        await api('ping');
        state.offlineMode = false;
        updateOfflineModeBanner();
        showToast('Back online!');
        startLibrarySync();
        startRemoteHeartbeat();
      } catch {
        // server still unreachable
      }
    }
  });

  function renderOfflineHub() {
    $('topbar-title').textContent = 'Offline Hub';
    const vc = $('view-container');
    const breakdown = getOfflineBreakdown();
    const entries = Object.entries(state.offlineSongs || {}).map(([key, val]) => ({ key, ...val }));

    const songs = entries.filter((x) => x.kind !== 'podcast' && x.kind !== 'audiobook');
    const podcasts = entries.filter((x) => x.kind === 'podcast' && !String(x.showId || '').startsWith('lv-'));
    const books = entries.filter((x) => x.kind === 'audiobook' || (x.kind === 'podcast' && String(x.showId || '').startsWith('lv-')));

    const filter = state.offlineFilter || 'all';
    const shown =
      filter === 'music' ? songs : filter === 'podcasts' ? podcasts : filter === 'books' ? books : entries;

    vc.innerHTML = `
      <div class="offline-hub-banner${state.offlineMode ? ' is-offline' : ''}">
        <div>
          <div style="font-size:16px;font-weight:800;color:#fff">${state.offlineMode ? '✈ Flight Mode Active' : 'Offline Library Hub'}</div>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-top:3px">
            ${formatMB(breakdown.totalBytes)} cached on this device • ${songs.length} song(s), ${podcasts.length} podcast(s), ${books.length} audiobook(s)
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${songs.length ? '<button type="button" id="off-shuffle-btn" class="btn-primary" style="padding:8px 14px;font-size:12.5px">🔀 Shuffle Offline Music</button>' : ''}
          ${state.offlineMode ? '<button type="button" id="off-retry-btn" class="btn-ghost-sm">↻ Reconnect Server</button>' : '<button type="button" id="off-settings-btn" class="btn-ghost-sm">Storage Settings</button>'}
        </div>
      </div>

      <div class="pod-view-bar">
        <div class="pod-view-tabs">
          <button type="button" class="pod-view-tab${filter === 'all' ? ' active' : ''}" data-off-tab="all">All (${entries.length})</button>
          <button type="button" class="pod-view-tab${filter === 'music' ? ' active' : ''}" data-off-tab="music">Music (${songs.length})</button>
          <button type="button" class="pod-view-tab${filter === 'podcasts' ? ' active' : ''}" data-off-tab="podcasts">Podcasts (${podcasts.length})</button>
          <button type="button" class="pod-view-tab${filter === 'books' ? ' active' : ''}" data-off-tab="books">Audiobooks (${books.length})</button>
        </div>
      </div>
      <div id="off-list-wrap"></div>
    `;

    vc.querySelectorAll('[data-off-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.offlineFilter = btn.dataset.offTab;
        renderOfflineHub();
      });
    });

    $('off-settings-btn')?.addEventListener('click', () => navigate('settings'));
    $('off-retry-btn')?.addEventListener('click', async () => {
      try {
        await api('ping');
        state.offlineMode = false;
        updateOfflineModeBanner();
        showToast('Reconnected to Navidrome!');
        navigate('home');
      } catch {
        showToast('Still offline — server unreachable');
      }
    });

    $('off-shuffle-btn')?.addEventListener('click', () => {
      const shuffled = songs.slice().sort(() => Math.random() - 0.5);
      state.queue = shuffled;
      playSongAt(0);
      showToast(`Shuffling ${shuffled.length} offline song(s)`);
    });

    const wrap = $('off-list-wrap');
    if (!shown.length) {
      wrap.innerHTML = `
        <div class="empty-state">
          <h3>Nothing saved offline${filter !== 'all' ? ' in this category' : ''} yet</h3>
          <p>Tap the <strong>↓</strong> offline button on any song, album, podcast episode, or audiobook to download it for flights and commutes.</p>
        </div>
      `;
      return;
    }

    wrap.innerHTML = '<div class="episode-list" id="off-items-list"></div>';
    const list = $('off-items-list');
    shown.forEach((item) => {
      const isBook = item.kind === 'audiobook' || (item.kind === 'podcast' && String(item.showId || '').startsWith('lv-'));
      const isPod = item.kind === 'podcast' && !isBook;
      const typeLabel = isBook ? 'Audiobook' : isPod ? 'Podcast' : 'Music';
      const sub = isBook
        ? item.author || item.showTitle || 'Audiobook'
        : isPod
          ? item.showTitle || 'Podcast'
          : [item.artist, item.album].filter(Boolean).join(' • ');

      const row = document.createElement('div');
      row.className = 'episode-row';
      row.innerHTML = `
        <div class="episode-info">
          <div class="episode-title">${escapeHtml(item.title || 'Saved Audio')}</div>
          <div class="episode-meta">
            <span class="offline-badge">${typeLabel}</span>
            ${sub ? `<span>${escapeHtml(sub)}</span>` : ''}
            ${item.sizeBytes ? `<span>${formatMB(item.sizeBytes)}</span>` : ''}
          </div>
        </div>
        <div class="episode-actions">
          <button type="button" class="btn-primary off-play-btn" style="padding:7px 14px;font-size:12px">${item.kind === 'audiobook' ? 'Open' : 'Play'}</button>
          <button type="button" class="copy-btn off-del-btn" title="Remove from device">✕</button>
        </div>
      `;

      row.querySelector('.off-play-btn').addEventListener('click', () => {
        if (item.kind === 'audiobook') {
          navigate('audiobook', { id: item.bookId || item.key.replace(/^abs:/, '') });
        } else if (item.kind === 'podcast') {
          playPodcastEpisode(
            {
              guid: item.guid,
              title: item.title,
              audioUrl: item.audioUrl,
              duration: item.duration,
              artworkUrl: item.artworkUrl
            },
            {
              id: item.showId,
              title: item.showTitle,
              feedUrl: item.feedUrl,
              artworkUrl: item.artworkUrl
            }
          );
        } else {
          const songIdx = songs.findIndex((s) => s.id === item.id);
          state.queue = songs;
          playSongAt(songIdx >= 0 ? songIdx : 0);
        }
      });

      row.querySelector('.off-del-btn').addEventListener('click', async () => {
        await removeOfflineItem(item.key);
        renderOfflineHub();
      });

      list.appendChild(row);
    });
  }

  // =========================================================================
  // Feature 8: "Naviffy Wrapped" Recap Modal & PNG Share Card
  // =========================================================================
  function computeListeningPersonality(d) {
    const total = Math.max(1, d.totalSec);
    if (d.radioSec / total >= 0.45) return '📻 Live Radio Explorer';
    if (d.bookSec / total >= 0.4) return '📚 Audiobook Binger';
    if (d.podcastSec / total >= 0.4) return '🎙️ Podcast Connoisseur';
    if (d.musicSec / total >= 0.65) return '🎵 Library Purist';
    return '🎧 All-Rounder Audiophile';
  }

  function openWrappedModal(d) {
    state.wrappedData = d;
    const personality = computeListeningPersonality(d);
    const total = Math.max(1, d.totalSec);
    const mPct = Math.round((d.musicSec / total) * 100);
    const rPct = Math.round((d.radioSec / total) * 100);
    const pPct = Math.round((d.podcastSec / total) * 100);
    const bPct = Math.max(0, 100 - mPct - rPct - pPct);

    const content = $('wrapped-content');
    content.innerHTML = `
      <div class="wrapped-hero">
        <div class="wrapped-badge">${escapeHtml(personality)}</div>
        <div class="wrapped-big-num">${formatHoursMins(d.totalSec)}</div>
        <div class="wrapped-sub">Total listening time tracked across Naviffy (${new Date().getFullYear()})</div>
      </div>
      <div class="wrapped-grid">
        <div class="wrapped-stat"><div class="wrapped-stat-val">${formatHoursMins(d.musicSec)}</div><div class="wrapped-stat-lbl">Music (${mPct}%)</div></div>
        <div class="wrapped-stat"><div class="wrapped-stat-val">${formatHoursMins(d.radioSec)}</div><div class="wrapped-stat-lbl">Live Radio (${rPct}%)</div></div>
        <div class="wrapped-stat"><div class="wrapped-stat-val">${formatHoursMins(d.podcastSec)}</div><div class="wrapped-stat-lbl">Podcasts (${pPct}%)</div></div>
        <div class="wrapped-stat"><div class="wrapped-stat-val">${formatHoursMins(d.bookSec)}</div><div class="wrapped-stat-lbl">Audiobooks (${bPct}%)</div></div>
        <div class="wrapped-stat"><div class="wrapped-stat-val">${d.radioDiscoveries}</div><div class="wrapped-stat-lbl">Radio Discoveries</div></div>
        <div class="wrapped-stat"><div class="wrapped-stat-val">${d.soulseekDownloads}</div><div class="wrapped-stat-lbl">Soulseek Gems</div></div>
        <div class="wrapped-stat"><div class="wrapped-stat-val">${d.completedPods}</div><div class="wrapped-stat-lbl">Episodes Finished</div></div>
        <div class="wrapped-stat"><div class="wrapped-stat-val">${d.totalBookmarks}</div><div class="wrapped-stat-lbl">Book Bookmarks</div></div>
      </div>
      ${
        d.topRadios?.length
          ? `
        <div class="section-header" style="margin-bottom:8px"><h3 style="font-size:14px">Top Radio Stations</h3></div>
        <div class="wrapped-top-list" style="margin-bottom:14px">
          ${d.topRadios
            .map(
              (r, i) =>
                `<div class="wrapped-top-row"><span><strong>#${i + 1}</strong> ${escapeHtml(r.name)}</span><span style="color:var(--text-secondary)">${formatHoursMins(r.sec)}</span></div>`
            )
            .join('')}
        </div>
      `
          : ''
      }
      ${
        d.topAlbums?.length
          ? `
        <div class="section-header" style="margin-bottom:8px"><h3 style="font-size:14px">Most Played Albums</h3></div>
        <div class="wrapped-top-list">
          ${d.topAlbums
            .map(
              (a, i) =>
                `<div class="wrapped-top-row"><span><strong>#${i + 1}</strong> ${escapeHtml(a.name || a.title || '')}</span><span style="color:var(--text-secondary)">${escapeHtml(a.artist || '')}</span></div>`
            )
            .join('')}
        </div>
      `
          : ''
      }
    `;
    $('wrapped-modal').classList.remove('hidden');
  }

  $('wrapped-modal-close')?.addEventListener('click', () => $('wrapped-modal').classList.add('hidden'));
  $('wrapped-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'wrapped-modal') $('wrapped-modal').classList.add('hidden');
  });

  $('wrapped-copy-btn')?.addEventListener('click', async () => {
    const d = state.wrappedData;
    if (!d) return;
    const personality = computeListeningPersonality(d);
    const lines = [
      `🎧 My Naviffy Wrapped (${new Date().getFullYear()})`,
      `${personality}`,
      `⏱ Total Listening: ${formatHoursMins(d.totalSec)}`,
      `• Music: ${formatHoursMins(d.musicSec)} | Radio: ${formatHoursMins(d.radioSec)} | Podcasts: ${formatHoursMins(d.podcastSec)} | Audiobooks: ${formatHoursMins(d.bookSec)}`,
      `📻 Radio Discoveries: ${d.radioDiscoveries} | ⬇ Soulseek Gems: ${d.soulseekDownloads} | 📚 Bookmarks: ${d.totalBookmarks}`
    ];
    if (d.topRadios?.[0]) lines.push(`⭐ #1 Radio Station: ${d.topRadios[0].name} (${formatHoursMins(d.topRadios[0].sec)})`);
    if (d.topAlbums?.[0]) lines.push(`💿 #1 Album: ${d.topAlbums[0].name || d.topAlbums[0].title} — ${d.topAlbums[0].artist || ''}`);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Copied Wrapped summary to clipboard!');
    } catch {
      showToast('Could not access clipboard');
    }
  });

  $('wrapped-download-btn')?.addEventListener('click', () => {
    const d = state.wrappedData;
    if (!d) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.5, '#1e1b4b');
    grad.addColorStop(1, '#14532d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1350);

    ctx.fillStyle = '#1ed760';
    ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(`NAVIFFY WRAPPED • ${new Date().getFullYear()}`, 80, 120);

    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 42px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(computeListeningPersonality(d), 80, 195);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 116px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(formatHoursMins(d.totalSec), 80, 340);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '32px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('Total Listening Time', 80, 395);

    const rows = [
      ['Music', formatHoursMins(d.musicSec), '#1ed760'],
      ['Live Radio', formatHoursMins(d.radioSec), '#f43f5e'],
      ['Podcasts', formatHoursMins(d.podcastSec), '#38bdf8'],
      ['Audiobooks', formatHoursMins(d.bookSec), '#a855f7']
    ];
    rows.forEach(([label, val, color], idx) => {
      const y = 490 + idx * 82;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(96, y - 12, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '34px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(label, 130, y);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 36px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(val, 680, y);
    });

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(80, 825, 920, 2);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('HIGHLIGHTS', 80, 885);

    const highlights = [
      `Radio Discoveries: ${d.radioDiscoveries}`,
      `Soulseek Downloads: ${d.soulseekDownloads}`,
      `Podcast Episodes Finished: ${d.completedPods}`,
      `Audiobook Bookmarks: ${d.totalBookmarks}`,
      d.topRadios?.[0] ? `Top Radio: ${d.topRadios[0].name}` : '',
      d.topAlbums?.[0] ? `Top Album: ${d.topAlbums[0].name || d.topAlbums[0].title}` : ''
    ].filter(Boolean);

    ctx.fillStyle = '#ffffff';
    ctx.font = '32px -apple-system, BlinkMacSystemFont, sans-serif';
    highlights.slice(0, 6).forEach((line, i) => {
      ctx.fillText(line.slice(0, 48), 80, 945 + i * 56);
    });

    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '24px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('Self-hosted with Naviffy', 80, 1295);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `naviffy-wrapped-${new Date().getFullYear()}.png`;
    a.click();
    showToast('Saved Naviffy Wrapped PNG!');
  });

  if ('serviceWorker' in navigator) {
    let swReloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (swReloading) return;
      swReloading = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  }
  applyUiScale();
  renderEqModalState();
  syncVisualizerState();
  init();
})();
