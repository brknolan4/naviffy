# Naviffy

A lightweight, zero-dependency, dark-mode Progressive Web App (PWA) for **Navidrome** (and Subsonic-compatible music servers) that brings your **self-hosted music library, live internet radio, ad-free curated channels, 250,000+ live concerts, podcasts, and audiobooks** together in one fast interface.

![Naviffy Home](docs/home-preview.png)

Designed to run effortlessly on a **Raspberry Pi**, home server, or local machine via Docker or Node.js—locally or remotely over **Tailscale**—and install cleanly on **iPhone, Android, macOS, and desktop browsers**.

---

## Screenshots

### Live Radio Hub, Health Checker & Ad-Free Curated Radio (Radio Paradise & SomaFM)
![Naviffy Live Radio](docs/radio-preview.png)

### Internet Archive Live Concerts (250,000+ Free Shows)
![Naviffy Live Concerts](docs/concerts-preview.png)

### Quick Jump Command Palette (`⌘K` / `/`)
![Naviffy Command Palette](docs/cmdk-preview.png)

---

## Features

### Music Library & Queue
- **Full Navidrome / Subsonic Library:** Home, Quick Picks, Recently Added, Jump Back In, Albums, Artists, Playlists, Favorites, Search, and Listening Stats.
- **Drag-to-Reorder Play Queue:** Reorder upcoming tracks via drag-and-drop handles (or mobile `↑`/`↓` buttons), remove individual tracks, clear the queue, or click **+ Save as Playlist** to save any ad-hoc queue directly into Navidrome.
- **Automatic Library Sync:** Polls Navidrome's scan status while open (and immediately when returning to the app) so newly imported music appears automatically.
- **Synced & Plain Lyrics:** Live synced karaoke-style lyrics (and plain fallback) via `lrclib.net`.

### Live Radio Hub & Superpowers
- **Live Radio Time-Shift Rewind (`-15s` & `● Go Live`):** Rewind live MP3/AAC and HLS radio streams (with a 90-second HLS back-buffer) and jump back to the live broadcast edge in 1 tap.
- **1-Tap Song ID ("Shazam for Radio"):** Sample ~5 seconds of any live station directly on the server (works on iOS Safari too!) via **AudD** audio fingerprinting to identify tracks even on stations without ICY tags, pull cover art, log to history, and unlock 1-tap **Soulseek ↗** lookup.
- **Station Health Checker:** Click **Check Stations** to probe all saved stations in parallel and display live `● Online • 320k / HLS` or `● Offline` badges on every card.
- **Ad-Free Curated Radio (Zero Setup):** Built-in 1-tap **Radio Paradise** (Main, Mellow, Rock, Global — **320k AAC** & **Lossless FLAC**) and **SomaFM** (30+ commercial-free channels with live listener counts and currently playing tracks), playable instantly or saveable to Navidrome.
- **Live Song & Artist Metadata + Soulseek (`slskd`) Integration:** Reads ICY `StreamTitle` and HLS/ID3 tags, logs **Recently Heard on Radio**, and launches instant free-slot **Soulseek (`slskd`)** searches & downloads right inside Naviffy.
- **Built-In Stream Proxy & Per-Station Controls:** Plays MP3, AAC, and HLS (`.m3u8`) streams while avoiding CORS and mixed-content issues, with per-station volume trim, playback mode (`Auto / Proxy / Direct / HLS`), and auto-reconnect.

### Internet Archive Live Concerts
- **250,000+ Free Legal Live Shows:** Browse and search the Internet Archive Live Music Archive (`archive.org`, `collection:etree`) by artist, band, venue, or year, with quick artist presets (*Grateful Dead, Billy Strings, Phish, Smashing Pumpkins, Goose, King Gizzard, Pearl Jam, Ween*).
- **Full Setlist Streaming:** Stream entire live concerts straight inside Naviffy's Play Queue with track skipping, seeking, visualizer, ambient artwork colors, and Lock Screen / CarPlay controls.

### Podcasts & Audiobooks
- **Built-In Podcasts Hub:** Search millions of podcasts via iTunes Search (or paste any RSS feed URL), sync subscriptions and exact episode resume timestamps across devices (`./data:/app/data`), adjust playback speed (`1.0x–2.0x`), skip `-15s/+30s`, view Show Notes, and import/export OPML.
- **Audiobooks Hub:** Connect your self-hosted **Audiobookshelf** server (with chapters & synced progress) or browse and stream thousands of free public-domain classics from **LibriVox**.

### Visual Polish, Audio & Power-User UX
- **Dynamic Ambient Artwork Colors & Web Audio Visualizer:** Samples dominant colors from the active album/radio cover to softly tint the Now Playing sheet, Player Bar, and Driving Mode, paired with a toggleable Web Audio spectrum visualizer.
- **5-Band Web Audio Equalizer:** Built-in presets (*Flat, Classic Rock, Bass Boost, Acoustic, Vocal / NPR Talk, Late Night*) plus custom sliders.
- **Command Palette (`⌘K` / `/`) & Global Keyboard Shortcuts:** Search Songs, Albums, Artists, Radio Stations, Playlists, Podcasts, and Quick Actions from anywhere, plus full desktop hotkeys (`Space` play/pause, `←/→` seek, `N`/`P` next/prev, `⇧↑`/`⇧↓` volume, `M` mute, `S` shuffle, `R` repeat, `L` lyrics, `Q` queue, `E` EQ, `D` Driving Mode, `?` cheat sheet).
- **OLED Driving Mode & Offline Flight Cache:** High-contrast big-button Driving Mode with Wake Lock and quick radio presets, plus Service Worker offline caching for music, podcasts, and audiobooks with configurable per-device MB caps.
- **Zero npm Dependencies & Hardened Proxy:** Pure Node.js built-ins (`http`, `https`, `fs`, `path`, `crypto`) and vanilla HTML/CSS/JS, with SSRF protection on external radio/RSS proxy routes.

---

## Build & Runtime Requirements

Choose **either** Docker (recommended) **or** a direct Node.js install:

### Option A: Docker (Recommended)
- **Docker Engine** 20.10+ and **Docker Compose** v2+ (`docker compose`)
- Works on `linux/amd64` and `linux/arm64` (including Raspberry Pi 4/5) — builds from `node:22-alpine`.

### Option B: Local Node.js
- **Node.js** 20+ (22 LTS recommended)
- No `npm install` or build step required — zero external packages.

### Upstream Server
- A running **Navidrome** instance (or any Subsonic API `1.16.1`-compatible server) reachable from the Naviffy host.

---

## Quick Start

### 1. Run with Docker Compose (Recommended)

```bash
git clone https://github.com/brknolan4/naviffy.git
cd naviffy
```

Create a `.env` file with your Navidrome URL (LAN or Tailscale IP—`.env` is gitignored so `git pull` never overwrites it):

```bash
echo "NAVIDROME_URL=http://192.168.1.50:4533" > .env
```

> **Tip:** If Naviffy and Navidrome share a Docker network, use `http://navidrome:4533`. For remote access over **Tailscale**, use your server's Tailscale IP (e.g. `http://100.x.y.z:4533`) and open `http://100.x.y.z:3005` on your phone or laptop.

Build and start the container:

```bash
docker compose up -d --build
```

Open **`http://<your-server-ip>:3005`** in your browser and sign in with your Navidrome username and password.

### Updating Later

```bash
cd naviffy && git pull && docker compose up -d --build
```

### 2. Run Directly with Node.js

```bash
git clone https://github.com/brknolan4/naviffy.git
cd naviffy
NAVIDROME_URL=http://192.168.1.50:4533 PORT=3000 npm start
```

Open **`http://localhost:3000`**.

---

## Configuration

| Environment Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port the Node.js server listens on inside the container (`docker-compose.yml` maps host `3005` → container `3000`). |
| `NAVIDROME_URL` | *(empty)* | Default Navidrome base URL (e.g. `http://192.168.1.50:4533` or Tailscale IP). If omitted, users enter it on the login screen. |
| `SLSKD_URL` | *(empty)* | Optional Soulseek (`slskd`) web UI URL (e.g. `http://192.168.1.50:5030`) for 1-click track search & download from live radio. |
| `SLSKD_API_KEY` | *(empty)* | Optional `slskd` API key (or use `SLSKD_USERNAME` / `SLSKD_PASSWORD`). |
| `ABS_URL` | *(empty)* | Optional **Audiobookshelf** server URL (e.g. `http://192.168.1.50:13378`). |
| `ABS_TOKEN` | *(empty)* | Optional **Audiobookshelf** API token (can also be set in Settings). |
| `AUDD_API_TOKEN` | *(empty)* | Optional **AudD** API token (`dashboard.audd.io`) for 1-tap **ID Song** audio fingerprinting on live radio (can also be set in Settings). |
| `ALLOW_PRIVATE_PROXY` | `false` | Set to `true` only if you need `/api/radio-proxy` or `/api/podcasts/feed` to fetch private RFC1918 LAN URLs (Navidrome, `slskd`, and Audiobookshelf always work on LAN). |

---

## Install as an App (PWA)

### iPhone / iPad (Safari)
1. Open **`http://<your-server-ip>:3005`** in **Safari**.
2. Tap the **Share** button → **Add to Home Screen**.
3. Launch **Naviffy** directly from your Home Screen like a native app.

### Desktop (Chrome / Edge)
1. Open **`http://<your-server-ip>:3005`**.
2. Click the **Install App** icon in the address bar.

---

## Project Structure

```text
naviffy/
├── Dockerfile           # Lightweight node:22-alpine image
├── docker-compose.yml   # Single-container deployment (port 3005 -> 3000)
├── package.json         # App metadata & start script (zero dependencies)
├── server.js            # Static server, Subsonic/radio/podcast/ABS proxies, Song ID, SomaFM & Archive.org APIs
├── docs/                # README preview screenshots
└── public/
    ├── index.html       # App shell, player bar, Cmd+K palette, Driving Mode & Now Playing sheet
    ├── styles.css       # Responsive dark-mode UI, dynamic ambient colors & visualizer styles
    ├── app.js           # Subsonic client, audio/HLS engine, live radio, concerts, podcasts, books & EQ
    ├── sw.js            # Offline Service Worker cache (app shell + cached audio)
    ├── manifest.json    # PWA web app manifest
    └── icon.svg         # App icon
```

## License

MIT
