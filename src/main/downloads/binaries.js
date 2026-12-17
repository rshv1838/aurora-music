// Locates, installs and updates the external tools used for downloading: yt-dlp and ffmpeg.
// Lookup order: user-configured path > app data folder (installed/updated by the app) >
//               bundled with the installer (resources/bin) > system PATH.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { app, net } = require('electron');

const IS_WIN = process.platform === 'win32';
const EXE = IS_WIN ? '.exe' : '';
const KEY = `${process.platform}-${process.arch}`;

const YTDLP_URLS = {
  'win32-x64': 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
  'win32-arm64': 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
  'win32-ia32': 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_x86.exe',
  'linux-x64': 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux',
  'linux-arm64': 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64',
  'darwin-x64': 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos',
  'darwin-arm64': 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos'
};
const FFMPEG_BASE = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/';
const FFMPEG_URLS = {
  'win32-x64': `${FFMPEG_BASE}ffmpeg-master-latest-win64-gpl-shared.zip`,
  'win32-arm64': `${FFMPEG_BASE}ffmpeg-master-latest-winarm64-gpl.zip`,
  'linux-x64': `${FFMPEG_BASE}ffmpeg-master-latest-linux64-gpl.tar.xz`,
  'linux-arm64': `${FFMPEG_BASE}ffmpeg-master-latest-linuxarm64-gpl.tar.xz`
};

function run(file, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      resolve(err ? null : String(stdout || stderr));
    });
  });
}

function which(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  const exts = IS_WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const d of dirs) {
    for (const e of exts) {
      const p = path.join(d, name + e.toLowerCase());
      const P = path.join(d, name + e);
      for (const c of [p, P]) { try { if (fs.statSync(c).isFile()) return c; } catch { /* next */ } }
    }
  }
  return null;
}

function exists(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }

class Binaries {
  constructor(store) {
    this.store = store;
    this.userBin = path.join(app.getPath('userData'), 'bin');
    this.bundledBin = app.isPackaged
      ? path.join(process.resourcesPath, 'bin')
      : path.join(__dirname, '..', '..', '..', 'resources', 'bin', KEY);
    this.installing = null;
    this._cache = null;
  }

  _candidates(tool) {
    const custom = this.store.get(`downloads.${tool === 'yt-dlp' ? 'ytdlpPath' : 'ffmpegPath'}`);
    const name = tool + EXE;
    const list = [];
    if (custom) list.push({ source: 'custom', path: fs.existsSync(custom) && fs.statSync(custom).isDirectory() ? path.join(custom, name) : custom });
    if (tool === 'ffmpeg') {
      list.push({ source: 'app', path: path.join(this.userBin, 'ffmpeg', name) });
      list.push({ source: 'bundled', path: path.join(this.bundledBin, 'ffmpeg', name) });
      list.push({ source: 'bundled', path: path.join(this.bundledBin, name) });
    } else {
      list.push({ source: 'app', path: path.join(this.userBin, name) });
      list.push({ source: 'bundled', path: path.join(this.bundledBin, name) });
    }
    const sys = which(tool);
    if (sys) list.push({ source: 'system', path: sys });
    return list;
  }

  locate(tool) {
    for (const c of this._candidates(tool)) if (exists(c.path)) return c;
    return null;
  }

  async status(refresh = false) {
    if (this._cache && !refresh) return this._cache;
    const y = this.locate('yt-dlp');
    const f = this.locate('ffmpeg');
    const yv = y ? (await run(y.path, ['--version']))?.trim() : null;
    const fvRaw = f ? await run(f.path, ['-version']) : null;
    const fv = fvRaw ? (fvRaw.match(/ffmpeg version (\S+)/) || [])[1] || 'unknown' : null;
    this._cache = {
      platform: KEY,
      canInstall: !!YTDLP_URLS[KEY],
      canInstallFfmpeg: !!FFMPEG_URLS[KEY],
      ytdlp: y && yv ? { ...y, version: yv } : null,
      ffmpeg: f && fv ? { ...f, version: fv } : null,
      installing: !!this.installing
    };
    return this._cache;
  }

  /** True when yt-dlp is recent enough to accept --js-runtimes (2025.11+). */
  supportsJsRuntimes(version) {
    const m = String(version || '').match(/^(\d{4})\.(\d{1,2})\.(\d{1,2})/);
    if (!m) return false;
    return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) >= 20251112;
  }

  async _download(url, dest, onProgress, label) {
    const res = await net.fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${label}`);
    const total = Number(res.headers.get('content-length')) || 0;
    let done = 0; let lastEmit = 0;
    const counter = new (require('stream').Transform)({
      transform(chunk, _enc, cb) {
        done += chunk.length;
        const now = Date.now();
        if (now - lastEmit > 150) { lastEmit = now; onProgress?.({ label, done, total }); }
        cb(null, chunk);
      }
    });
    const tmp = `${dest}.part`;
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(tmp));
    onProgress?.({ label, done, total: total || done });
    fs.renameSync(tmp, dest);
  }

  async installYtDlp(onProgress) {
    const url = YTDLP_URLS[KEY];
    if (!url) throw new Error(`No yt-dlp build available for ${KEY}. Install it manually and set its path in Settings.`);
    fs.mkdirSync(this.userBin, { recursive: true });
    const dest = path.join(this.userBin, `yt-dlp${EXE}`);
    const tmp = `${dest}.new`;
    await this._download(url, tmp, onProgress, 'yt-dlp');
    if (!IS_WIN) fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, dest);
  }

  async installFfmpeg(onProgress) {
    const url = FFMPEG_URLS[KEY];
    if (!url) throw new Error(`No ffmpeg build available for ${KEY}. Install ffmpeg (e.g. "brew install ffmpeg") and it will be picked up from PATH.`);
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aurora-ffmpeg-'));
    try {
      const archive = path.join(work, path.basename(url));
      await this._download(url, archive, onProgress, 'ffmpeg');
      onProgress?.({ label: 'ffmpeg', stage: 'extracting' });
      const out = path.join(work, 'x');
      fs.mkdirSync(out);
      if (archive.endsWith('.zip')) {
        await require('extract-zip')(archive, { dir: out });
      } else {
        await new Promise((resolve, reject) => {
          const p = spawn('tar', ['-xJf', archive, '-C', out]);
          p.on('error', reject);
          p.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`tar exited with ${c}`))));
        });
      }
      const top = fs.readdirSync(out).find((d) => fs.existsSync(path.join(out, d, 'bin')));
      if (!top) throw new Error('Unexpected ffmpeg archive layout');
      const binDir = path.join(out, top, 'bin');
      const target = path.join(this.userBin, 'ffmpeg');
      fs.rmSync(target, { recursive: true, force: true });
      fs.mkdirSync(target, { recursive: true });
      for (const f of fs.readdirSync(binDir)) {
        if (/^ffplay/i.test(f)) continue; // not needed
        fs.copyFileSync(path.join(binDir, f), path.join(target, f));
        if (!IS_WIN) fs.chmodSync(path.join(target, f), 0o755);
      }
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  /** Install whatever is missing (or everything with force). */
  async install({ force = false, only = null } = {}, onProgress) {
    if (this.installing) return this.installing;
    this.installing = (async () => {
      const st = await this.status(true);
      if ((only === null || only === 'yt-dlp') && (force || !st.ytdlp)) await this.installYtDlp(onProgress);
      if ((only === null || only === 'ffmpeg') && (force || !st.ffmpeg)) await this.installFfmpeg(onProgress);
    })();
    try { await this.installing; } finally { this.installing = null; this._cache = null; }
    return this.status(true);
  }

  /** Update yt-dlp: always fetches the latest release into the app data folder. */
  async updateYtDlp(onProgress) {
    return this.install({ force: true, only: 'yt-dlp' }, onProgress);
  }
}

module.exports = { Binaries, KEY };
