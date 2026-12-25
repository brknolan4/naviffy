# 🎧 Naviffy

**Your all-in-one self-hosted audio hub for Navidrome.**  
Stream your personal music library, live internet radio, commercial-free stations, 250,000+ live concerts, podcasts, and audiobooks from one fast, dark-mode app—with **zero npm dependencies** and **zero subscriptions**.

![Zero Dependencies](https://img.shields.io/badge/dependencies-0-1db954?style=flat-square)
![Node.js 20+](https://img.shields.io/badge/node-20%2B-339933?style=flat-square)
![Docker Ready](https://img.shields.io/badge/docker-ready-2496ed?style=flat-square)
![PWA Ready](https://img.shields.io/badge/PWA-iPhone%20%7C%20Android%20%7C%20Desktop-8b5cf6?style=flat-square)
![License: MIT](https://img.shields.io/badge/license-MIT-gray?style=flat-square)

[Features](#-whats-inside) • [Screenshots](#-screenshots) • [Install (Docker)](#-quick-install-docker--recommended) • [Remote Access (Tailscale)](#-listen-from-anywhere-with-tailscale) • [Install on Phone](#-install-as-an-app-iphone-android--desktop) • [Updating](#-updating-naviffy) • [Shortcuts](#%EF%B8%8F-keyboard-shortcuts)

![Naviffy Home](docs/home-preview.png)

---

## ✨ What's Inside

| Source / Feature | What You Get |
| --- | --- |
| **🎵 Navidrome Music** | Full library (Albums, Artists, Playlists, Favorites, Search, Stats), synced lyrics (`lrclib.net`), drag-to-reorder Play Queue, and 1-click **Save Queue as Playlist**. |
| **📻 Live Radio Hub** | Search thousands of stations (Radio Browser), pin favorites, check station health in 1 click, cross-device synced **Recently Heard on Radio**, **"In Library"** duplicate detection, and 1-click **Soulseek** track & **💿 Full Album** downloads. |
| **⬇️ Soulseek Auto-Engine** | 1-click best-match track & full-album downloads via `slskd` (open-queue FLAC/320k scoring), automatic duplicate prevention, zero-dependency FLAC/ID3 `Artist/Album/` auto-organizer, instant Navidrome library scan (`▶ Play in Library`), and a live top-bar **Downloads Drawer** with Cancel & next-peer Retry. |
| **✨ AI Mix Generator** | Type any mood or vibe (e.g. *"chill 70s Sunday morning"*) — powered by **Gemini**, blends your Navidrome library with discovery picks, saves straight to Navidrome playlists, and offers 1-click Soulseek downloads for missing gems. |
| **🎫 Tour Dates & Local Shows** | Look up upcoming tour dates, cities, venues, and ticket links for any playing or recent artist via **SeatGeek**, plus a **📍 Local Shows This Week** sidebar view for any city or ZIP code (with **BostonShows.org** local clubs built in for Greater Boston). |
| **🌴 Ad-Free Curated Radio** | Built-in **Radio Paradise** (320k AAC & Lossless FLAC) and **SomaFM** (30+ commercial-free channels)—ready to play or save out of the box. |
| **🎸 Live Concerts** | Stream **250,000+ free live shows** from the Internet Archive Live Music Archive (`archive.org`), searchable by artist, venue, or year. |
| **🎙️ Podcasts** | Search millions of shows (iTunes or RSS), import/export OPML, adjust speed (`1.0x–2.0x`), skip `-15s/+30s`, and sync progress across devices. |
| **📚 Audiobooks** | Connect your **Audiobookshelf** server (chapters + synced progress) or stream free classics from **LibriVox**. |
| **🚗 Driving & Offline** | High-contrast big-button **Driving Mode** (with Wake Lock), **Offline Flight Cache** for music/podcasts/books, **5-band Equalizer**, dynamic ambient artwork colors, and live audio visualizer. |

---

## 📸 Screenshots

<details open>
<summary><strong>Live Radio Hub, Station Health Checker & Ad-Free Curated Radio</strong></summary>
<br />
<img src="docs/radio-preview.png" alt="Naviffy Live Radio Hub" />
</details>

<details open>
<summary><strong>Internet Archive Live Concerts (250,000+ Free Shows)</strong></summary>
<br />
<img src="docs/concerts-preview.png" alt="Naviffy Live Concerts" />
</details>

<details open>
<summary><strong>Quick Jump Command Palette (⌘K / /)</strong></summary>
<br />
<img src="docs/cmdk-preview.png" alt="Naviffy Command Palette" />
</details>

---

## 🚀 Quick Install (Docker — Recommended)

Works on **Raspberry Pi 4/5**, Linux home servers, Synology/Unraid NAS, and macOS/Windows with Docker Desktop.

### What You Need
- [Docker & Docker Compose](https://docs.docker.com/get-docker/)
- A running **Navidrome** (or Subsonic-compatible) server

### Step 1 — Clone Naviffy
```bash
git clone https://github.com/brknolan4/naviffy.git
cd naviffy
```

### Step 2 — Set Your Navidrome Address
Create a `.env` file with your server's IP and Navidrome port (usually `4533`).  
*(Tip: `.env` is ignored by Git, so future updates will never overwrite your config.)*

```bash
echo "NAVIDROME_URL=http://192.168.1.50:4533" > .env
```

> **Not sure of your server's IP?** Run `hostname -I` on Linux/Raspberry Pi.  
> **Same Docker network as Navidrome?** You can use `http://navidrome:4533`.

### Step 3 — Start Naviffy
```bash
docker compose up -d --build
```

### Step 4 — Open & Sign In
Open **`http://<your-server-ip>:3005`** in your browser and sign in with your Navidrome username and password. *(Leave the Server URL field blank—it automatically uses your `.env` setting.)*

---

## 🌍 Listen From Anywhere with Tailscale

Want to use Naviffy in your car or away from home **without opening router ports**?

1. Install [Tailscale](https://tailscale.com) on your Raspberry Pi / server and your phone.
2. Put your server's **Tailscale IP** (`100.x.y.z`) into `~/naviffy/.env`:
   ```bash
   echo "NAVIDROME_URL=http://100.x.y.z:4533" > ~/naviffy/.env
   cd ~/naviffy && docker compose up -d --force-recreate
   ```
3. Open **`http://100.x.y.z:3005`** on your phone or laptop from anywhere in the world.

---

## 💻 Alternative: Run Without Docker (Node.js)

Requires **Node.js 20+** (no `npm install` or build step needed).

```bash
git clone https://github.com/brknolan4/naviffy.git
cd naviffy
NAVIDROME_URL=http://192.168.1.50:4533 PORT=3000 npm start
```

Then open **`http://localhost:3000`**.

---

## 📱 Install as an App (iPhone, Android & Desktop)

Naviffy is a full Progressive Web App (PWA) with Lock Screen & CarPlay controls.

- **iPhone / iPad (Safari):** Open your Naviffy URL → tap **Share** → **Add to Home Screen**.
- **Android (Chrome):** Open your Naviffy URL → tap **⋮ Menu** → **Add to Home Screen / Install App**.
- **macOS / Windows (Chrome / Edge):** Click the **Install App** icon on the right side of the address bar.

---

## 🔄 Updating Naviffy

Whenever new features are pushed, update in one command (your `.env` and `./data` podcast progress are preserved):

```bash
cd ~/naviffy && git pull && docker compose up -d --build
```

---

## ⚙️ Optional Integrations & Settings

Everything below is **100% optional** and can be added to your `.env` file (or configured directly in Naviffy's **Settings** screen):

| Variable | Default | What It Unlocks |
| --- | --- | --- |
| `NAVIDROME_URL` | *(empty)* | Default Navidrome server URL so you don't have to type it at login. |
| `PORT` | `3000` | Internal server port (`docker-compose.yml` exposes it on host port `3005`). |
| `SLSKD_URL` | *(empty)* | Your Soulseek (`slskd`) URL (e.g. `http://192.168.1.50:5030`) for 1-click track downloads from live radio. |
| `SLSKD_API_KEY` | *(empty)* | API key for `slskd` (or use `SLSKD_USERNAME` & `SLSKD_PASSWORD`). |
| `ABS_URL` | *(empty)* | Your **Audiobookshelf** server URL (e.g. `http://192.168.1.50:13378`). |
| `ABS_TOKEN` | *(empty)* | Your **Audiobookshelf** API token (*ABS → Settings → Users*). |
| `AUDD_API_TOKEN` | *(empty)* | Free **AudD** token (`dashboard.audd.io`) for 1-tap **ID Song** audio fingerprinting on live radio. |
| `SLSKD_USERNAME` / `SLSKD_PASSWORD` | *(empty)* | Username & password for `slskd` session auth (alternative to `SLSKD_API_KEY`). |
| `MUSIC_DIR` | `/music` | Mounted music library path (e.g. `/mnt/media/music:/music`) for automatic `Artist/Album/` organization and duplicate prevention. |
| `GEMINI_API_KEY` | *(empty)* | Free Google AI Studio key for the **AI Mix** mood/vibe playlist generator (`gemini-flash-lite-latest`). |
| `SEATGEEK_CLIENT_ID` | *(empty)* | Free SeatGeek Client ID (`seatgeek.com/account/develop`) for live **🎫 Tour** dates and multi-city **📍 Local Shows**. |
| `ALLOW_PRIVATE_PROXY` | `false` | Set to `true` only if you stream radio/RSS feeds from private LAN IPs (Navidrome, `slskd`, and Audiobookshelf always work on LAN). |

---

## ⌨️ Keyboard Shortcuts

Press **`?`** anywhere in Naviffy on desktop to view the shortcut cheat sheet:

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `⌘K` / `/` | Quick Jump Command Palette | `Space` | Play / Pause |
| `←` / `→` | Seek Back / Forward | `N` / `P` | Next / Previous Track |
| `⇧↑` / `⇧↓` | Volume Up / Down | `M` | Mute / Unmute |
| `S` / `R` | Toggle Shuffle / Repeat | `L` | Toggle Lyrics / Show Notes |
| `Q` | Open Play Queue | `E` | Open 5-Band Equalizer |
| `D` | Toggle Driving Mode | `Esc` | Close Modal / Sheet |

---

## 🛠️ Quick Troubleshooting

- **Login hangs or fails to connect:** Check `cat ~/naviffy/.env` and make sure `NAVIDROME_URL` points to your server's real IP and port, then run `docker compose up -d --force-recreate`.
- **A specific radio station won't start:** Tap the **✏️ Edit** icon on that station card and switch **Playback Mode** to **Force Pi Proxy** or **Force HLS**, or click **Inspect** to test the stream.
- **Not seeing a new update in the mobile app:** Close and reopen the installed PWA (or pull-to-refresh in the browser) so the Service Worker loads the latest version.

---

## 📄 License

MIT
