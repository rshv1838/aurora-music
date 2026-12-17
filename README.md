# Aurora Music

An unofficial **YouTube Music desktop app for Windows**. It has a full theme engine and downloads music in 18 formats.

Aurora runs the complete YouTube Music web app (library, search, playlists, radio, lyrics, uploads, Premium and account sign-in) inside a native desktop window. On top of that it adds Windows integration, a live theme engine with album-art colours, and a download manager built on yt-dlp and ffmpeg.

> Aurora Music is not affiliated with, endorsed by or sponsored by Google or YouTube. Only download content you have the right to download, and respect YouTube's Terms of Service and your local laws.

---

## Features

### Everything YouTube Music does
Aurora runs the real YouTube Music site, so every feature works exactly as it does on the web: your library, Liked Music, uploads, lyrics, radio, Premium (background play, no ads with your own subscription), multiple accounts and the queue. Your sign-in is kept between sessions.

### Desktop integration
| | |
|---|---|
| **One title bar** | YouTube Music's top bar is merged into Aurora's: ☰ menu, search (`/` or `Ctrl+L`), back/forward/reload/home, now-playing pill and Windows 11 snap layouts. Sign-in and the account menu live in Settings → Account. |
| **Media keys & Windows media overlay** | Hardware media keys, the Windows volume flyout / lock-screen controls (SMTC) |
| **Taskbar** | Thumbnail toolbar buttons (previous · play/pause · next · like), song progress on the taskbar button, "Title — Artist" window title |
| **System tray** | Playback controls, download current song, open panels; closing the window keeps the music playing |
| **Mini player** | Compact always-on-top window with album art, seek bar, like and download |
| **Global hotkeys** | Configurable, work while the app is in the background (defaults below) |
| **Notifications** | Song-change notifications with cover art, download-complete notifications |
| **Startup** | Start with Windows, start hidden in tray, resume the last page, remembers window position |
| **Ad blocker** | Built in and on by default, signed in or out. It removes ad slots from each song's data and blocks ad servers and ad tracking. Any ad that still starts is skipped. It also hides "Try Premium"/sign-in promo banners and answers "Are you still listening?" so playback never stops. Toggle it in Settings → Ad blocker. |
| **Playback quality** | Quality button in the player bar and in Settings. **Audio:** Auto / High (up to 256 kbps with Premium) / Normal (~128 kbps) / Low (data saver). **Video:** Auto or 144p–4K. It shows which stream is actually playing. |
| **Zoom** | `Ctrl` + `+` / `-` / `0` |

### Theme engine
- **9 built-in themes**: Aurora (animated northern-lights backdrop with frosted glass), Chameleon (fully album-art driven), Midnight, OLED Black, Frost, Sunset, Forest, Rosé, Classic.
- **Theme Studio** with live preview: 8-colour palette with pickers, *Auto palette from accent*, corner radius, fonts, frosted-glass chrome (opacity and blur), and custom CSS.
- **Backdrops**: CSS gradients (optionally animated), your own image, or the **blurred album art** of the song that is playing.
- **Album-art colours**: accent only or the whole theme follows the cover art. Colours cross-fade smoothly on every track change.
- **Themes are files**: import and export `.auroratheme` (JSON). Files dropped in the themes folder hot-reload as you edit them.
- No flash of the default look: the theme is injected before YouTube Music paints.

### Downloads
- **Formats**:
  - Audio: MP3 320/256/192/128 kbps and VBR V0, M4A/AAC (original), Opus (original), FLAC, ALAC, WAV, OGG Vorbis, or the best audio as-is.
  - Video: MP4 1080p/720p/480p/best, WebM, MKV.
- **Where to download from**:
  - the ⤓ button in the player bar (right-click it to choose a format)
  - a **Download** entry added to YouTube Music's own ⋮ menus
  - right-clicking any song, album or playlist link
  - Downloads panel buttons for the current song or the whole album/playlist page
  - pasting or dropping a link
  - a global hotkey, the tray, and the mini player
- **Tags and cover art**: title, artist, album, year and track number. Cover art is embedded and cropped to a **square** album cover. Album tracks are numbered and placed in their own folder.
- **Queue**: parallel downloads (1–6) with live progress, speed, ETA and stage (downloading, converting, embedding cover). Cancel, retry, play and show-in-folder actions, and history that survives restarts.
- **File naming**: `Artist - Title`, `Artist/Album/Title`, or your own yt-dlp template.
- **Optional sign-in for downloads**: needed for private playlists, Liked Music, uploads and "confirm you're not a bot" checks. Cookies go to yt-dlp in a temporary private file that is deleted after each job.
- **Tools managed for you**: one click installs yt-dlp and ffmpeg (about 110 MB) from their official GitHub releases. Another click updates yt-dlp when YouTube changes something. Aurora's own bundled Node.js runtime is passed to yt-dlp to solve YouTube's JavaScript challenges, so no extra runtime is needed.

---

### Offline library
- **Library** (title bar, `Ctrl+Shift+L`) lists every song in your download folder (and any extra folders you add), with tags, cover art, search, sorting, shuffle and repeat.
- Plays the files from disk, so it works with **no internet connection**. When YouTube Music can't be reached, Aurora opens the Library by itself.
- Media keys, the tray, the taskbar buttons, the Windows media overlay and the mini player all control the Library player while it's playing.
- New downloads appear in the Library as soon as they finish.

### Playlists without a Google account
- **Library → Playlists**: playlists saved on this PC. They can mix YouTube Music songs (streamed) and downloaded songs (played from disk).
- Add songs with the **+** button in YouTube Music's player bar, **Add to Aurora playlist…** in any song's ⋮ menu, or a downloaded song's menu in the Library.
- Play, shuffle, repeat, rename, delete and drag to reorder. Aurora plays the list in order, overriding YouTube Music's autoplay; media keys and the tray follow the playlist. Offline, streamed songs are skipped.

## Install / build

### Prerequisites
- [Node.js](https://nodejs.org) 20 or newer
- Windows 10/11 x64 to run the app (it also runs on Linux and macOS for development)

### Run from source
```bat
npm install
npm start
```

### Build the Windows installer
Run this on Windows, or let GitHub Actions do it (below):
```bat
npm run dist:win
```
On Linux/macOS, `npx electron-builder --win portable zip --x64` builds the portable `.exe` and a `.zip` without Wine. The NSIS setup `.exe` needs a Windows machine or a working Wine with 32-bit support.
Outputs to `dist/`:
- `AuroraMusic-Setup-1.0.0.exe`: installer with Start-menu and desktop shortcuts and a choice of install folder
- `AuroraMusic-Portable-1.0.0.exe`: single-file portable build

To ship yt-dlp and ffmpeg **inside** the installer so downloads work offline on first run:
```bat
npm run dist:win:bundled
```

### GitHub Actions
`.github/workflows/build-windows.yml` builds both executables on `windows-latest` for every push and uploads them as workflow artifacts. Run it manually to choose the bundled variant.

> The executables are not code-signed, so Windows SmartScreen will warn on first launch (**More info → Run anyway**). To sign them, set `CSC_LINK` and `CSC_KEY_PASSWORD` for electron-builder.

---

## Keyboard shortcuts

**Global** (configurable in Settings):

| Action | Default |
|---|---|
| Play / pause | `Ctrl` `Alt` `Space` |
| Next / previous | `Ctrl` `Alt` `→` / `←` |
| Volume up / down | `Ctrl` `Alt` `↑` / `↓` |
| Like | `Ctrl` `Alt` `L` |
| Download current song | `Ctrl` `Alt` `D` |
| Mini player | `Ctrl` `Alt` `M` |
| Show / hide window | `Ctrl` `Alt` `Y` |

**In the app:** `/` or `Ctrl+L` search · `Ctrl+,` Settings (with Downloads and Themes tabs) · `Ctrl+J` Downloads · `Ctrl+Shift+T` Themes · `Ctrl+Shift+L` Library · `Ctrl+Shift+M` mini player · `Alt+←/→` back/forward · `F5` reload · `F11` full screen · `Esc` close panel · `Ctrl+Shift+I` developer tools.

---

## Theme file format

A theme is a JSON file. Every field is optional except `name`; missing values fall back to the defaults.

```json
{
  "name": "Neon Night",
  "author": "you",
  "colors": {
    "background": "#0b0a14", "surface": "#15121f", "surfaceAlt": "#1f1b2e",
    "text": "#eeecf8", "textSecondary": "#a6a1c0",
    "accent": "#8b5cf6", "accentText": "#ffffff", "border": "#2b2742"
  },
  "font": { "family": "\"Segoe UI Variable Text\", sans-serif" },
  "radius": 14,
  "chrome": { "glass": true, "opacity": 0.6, "blur": 28 },
  "backdrop": {
    "type": "gradient",
    "gradient": "radial-gradient(60% 50% at 15% 10%, #2dd4bf55, transparent 70%), #07060d",
    "animate": true, "blur": 60, "dim": 0.2
  },
  "dynamic": "accent",
  "customCss": "ytmusic-player-bar { border-top: 2px solid var(--au-accent) !important; }"
}
```

| Field | Values |
|---|---|
| `backdrop.type` | `none`, `gradient`, `image` (embedded `data:` URL, set from the Studio), `albumArt` |
| `dynamic` | `off`, `accent` (accent follows cover art), `full` (whole palette follows cover art) |
| `customCss` | Any CSS, applied to YouTube Music last. Use the `--au-*` variables: `--au-bg`, `--au-surface`, `--au-surface-alt`, `--au-text`, `--au-text-2`, `--au-accent`, `--au-accent-text`, `--au-border`, `--au-radius`, `--au-radius-sm`, `--au-hover`, `--au-accent-soft`, `--au-chrome-bg` |

User themes live in `%APPDATA%\Aurora Music\themes\`. Use **Theme Studio → folder icon** to open it.

---

## Project layout

```
src/
  main/                 Electron main process
    main.js             app lifecycle, IPC, wiring
    window.js           themed shell window + YouTube Music WebContentsView, navigation policy, context menus
    player.js           playback state & media commands
    tray.js taskbar.js mini.js shortcuts.js store.js
    themes/             builtin.js, compiler.js (theme -> CSS), ThemeManager.js, color.js (palette extraction)
    downloads/          DownloadManager.js (yt-dlp queue), formats.js, binaries.js (install/update tools), cookies.js
  preload/
    ytm.js              runs inside music.youtube.com (isolated world): theme injection, state, download button/menu
    app.js              allow-listed IPC bridge for Aurora's own pages
  renderer/
    shell/              title bar, drawer panels (Downloads, Theme Studio, Settings)
    mini/               mini player
    shared/             design system CSS, theme runtime, icons (Lucide)
assets/icons/           app, tray and taskbar icons (generated by scripts/gen-icons.js)
test/                   unit tests and a mock YouTube Music page for offline UI testing
```

### Development notes
- `npm run dev` adds **Inspect element** to the page context menu.
- `npm test` runs the unit tests.
- Keep Electron's **RunAsNode** fuse enabled (it is by default). yt-dlp runs `Aurora Music.exe` with `ELECTRON_RUN_AS_NODE=1` as its JavaScript runtime for YouTube's player challenges. Turning the fuse off breaks YouTube downloads.
- **Offline UI testing.** `test/mock-ytm/index.html` imitates YouTube Music's DOM. Serve it and start the app with `AURORA_START_URL=http://127.0.0.1:8766/` to try themes, the player bridge and the download button without YouTube. Set `AURORA_USER_DATA=<dir>` to use a separate profile.
- **Security.** Both web views are sandboxed with context isolation. YouTube Music's page gets no access to Aurora's APIs. Only Aurora's own `file://` pages can call the IPC handlers, and the YouTube Music preload uses a separate, narrow set of channels. Links outside YouTube/Google sign-in open in your browser.

## Licence
MIT for Aurora's own code. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for Lucide icons, Electron, yt-dlp and ffmpeg.
