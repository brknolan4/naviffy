# Naviffy

A lightweight, zero-dependency Progressive Web App (PWA) for **Navidrome** (and Subsonic-compatible music servers) with a modern dark-mode interface for your self-hosted music library and live internet radio stations.

![Naviffy Home](docs/home-preview.png)

Designed to run effortlessly on a **Raspberry Pi**, home server, or local machine via Docker or Node.js, and install cleanly on **iPhone, Android, macOS, and desktop browsers**.

## Features

- **Full Navidrome Music Library:** Home, Recently Added, Jump Back In, Albums, Artists, Playlists, Favorites, Search, and Play Queue.
- **Live Radio Hub:**
  - Colorful 1-tap radio cards with **Pin to Top**, **+ Add Station** (built-in **Radio Browser** directory search or manual URL), and delete synced directly to Navidrome.
  - **Live Song & Artist Metadata:** Automatically reads ICY (Icecast/Shoutcast) `StreamTitle` tags and HLS/ID3 stream metadata and displays the current song and artist in the player bar, active radio card, full-screen Now Playing sheet, and Lock Screen / CarPlay.
  - **Recently Heard on Radio:** Logs detected radio tracks with 1-click **Copy** (`Artist - Title`) for quick lookup or downloading.
  - **Live Playing Indicators:** Highlights the active station with a glowing ring, pulsing `PLAYING LIVE` badge, and animated equalizer bars, and surfaces only the currently playing station on Home.
  - **Built-in Stream Proxy:** Plays MP3, AAC, and HLS (`.m3u8`) streams (native HLS on Safari/iOS, `hls.js` on Chrome/Firefox/Edge) while avoiding CORS and mixed-content issues.
- **Built-In Podcasts Hub:** Search millions of podcasts via iTunes Podcast Search (or paste any RSS feed URL), sync subscriptions and exact episode resume timestamps across devices (`./data:/app/data`), adjust playback speed (`1.0x–2.0x`), skip `-15s/+30s`, view Show Notes, and import/export OPML.
- **Settings & Controls:** Manage server connection status, trigger on-demand Navidrome library rescans, choose streaming quality (`Original / Lossless`, `320k`, `192k`, `128k`), and customize auto-sync & metadata polling intervals.
- **Automatic Library Sync:** Polls Navidrome's scan status while open (and immediately when switching back to the app) so newly imported music appears automatically without reloading.
- **Mobile & CarPlay Ready:** Responsive desktop sidebar, mobile bottom navigation, full-screen Now Playing sheet, and Media Session API lock-screen controls.
- **Zero npm Dependencies:** Built purely with Node.js built-in modules (`http`, `https`, `fs`, `path`, `crypto`) and vanilla HTML/CSS/JavaScript.

---

## Build & Runtime Requirements

Choose **either** Docker (recommended) **or** a direct Node.js install:

### Option A: Docker (Recommended)
- **Docker Engine** 20.10+
- **Docker Compose** v2+ (`docker compose`)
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

Set your Navidrome server URL via a `.env` file (or edit `docker-compose.yml`):

```bash
echo "NAVIDROME_URL=http://192.168.1.50:4533" > .env
```

> If Naviffy and Navidrome share a Docker network, you can use `http://navidrome:4533`. You can also leave `NAVIDROME_URL` blank and enter the server URL on the login screen.

Build and start the container:

```bash
docker compose up -d --build
```

Open **`http://<your-server-ip>:3005`** in your browser and sign in with your Navidrome username and password.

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
| `NAVIDROME_URL` | *(empty)* | Optional default Navidrome base URL (e.g. `http://192.168.1.50:4533`). If omitted, users enter it on the login screen. |
| `SLSKD_URL` | *(empty)* | Optional default Soulseek (`slskd`) web UI URL (e.g. `http://192.168.1.50:5030`) for 1-click track lookup from live radio. |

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
├── server.js            # Static file server, Subsonic proxy, radio proxy & ICY/HLS metadata reader
└── public/
    ├── index.html       # App shell, player bar, mobile nav & Now Playing sheet
    ├── styles.css       # Responsive dark-mode UI styles
    ├── app.js           # Subsonic client, audio/HLS engine, live radio & library sync
    ├── manifest.json    # PWA web app manifest
    └── icon.svg         # App icon
```

## License

MIT
