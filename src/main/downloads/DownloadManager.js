// Download queue driving yt-dlp + ffmpeg. Emits 'update' (item) and 'completed' (item).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { app } = require('electron');
const { getFormat } = require('./formats');
const { writeCookieFile, removeCookieFile } = require('./cookies');

const IS_WIN = process.platform === 'win32';
const MAX_HISTORY = 300;

// Crops YouTube's 16:9 thumbnails to a square cover before embedding.
// yt-dlp skips conversion when the thumbnail is already a JPEG, so JPEG sources go to PNG (others to JPEG)
// to guarantee the crop filter runs.
const SQUARE_PPA = 'ThumbnailsConvertor+ffmpeg_o:-q:v 2 -vf crop="\'if(gt(ih,iw),iw,ih)\':\'if(gt(iw,ih),ih,iw)\'"';

const STAGES = {
  ExtractAudio: 'Converting', FFmpegExtractAudio: 'Converting', FFmpegMetadata: 'Writing tags', Metadata: 'Writing tags',
  EmbedThumbnail: 'Embedding cover', ThumbnailsConvertor: 'Preparing cover', FFmpegThumbnailsConvertor: 'Preparing cover',
  Merger: 'Merging', FFmpegMerger: 'Merging', VideoRemuxer: 'Remuxing', FFmpegVideoRemuxer: 'Remuxing',
  MoveFiles: 'Finishing', MoveFilesAfterDownload: 'Finishing', MetadataParser: 'Reading tags', FixupM4a: 'Fixing container',
  FixupM3u8: 'Fixing container', FixupDuplicateMoov: 'Fixing container', FixupStretched: 'Fixing container'
};

function classify(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  const list = u.searchParams.get('list') || '';
  if (host === 'youtu.be') return 'track';
  if (u.pathname === '/watch' && u.searchParams.get('v')) return 'track';
  if (u.pathname.startsWith('/browse/MPREb') || list.startsWith('OLAK5uy_')) return 'album';
  if (u.pathname === '/playlist' || u.pathname.startsWith('/browse/VL') || list) return 'playlist';
  if (u.pathname.startsWith('/channel/') || u.pathname.startsWith('/browse/UC') || u.pathname.startsWith('/@')) return 'artist';
  if (/youtube\.com$/.test(host)) return 'track';
  return 'track';
}

function splitArgs(str) {
  const out = []; let cur = ''; let q = null; let any = false;
  for (const ch of String(str || '')) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; any = true; continue; }
    if (/\s/.test(ch)) { if (cur || any) out.push(cur); cur = ''; any = false; continue; }
    cur += ch;
  }
  if (cur || any) out.push(cur);
  return out;
}

function friendlyError(text) {
  const t = String(text || '');
  if (/confirm you.?re not a bot|Sign in to confirm/i.test(t)) return 'YouTube wants to confirm you\'re not a bot. Turn on "Use my sign-in for downloads" in Settings › Downloads, then retry.';
  if (/members-only|Private video|This video is private|requires? (?:payment|purchase)|age.?restricted|Sign in to confirm your age/i.test(t)) return 'This item needs a signed-in account. Turn on "Use my sign-in for downloads" in Settings › Downloads, then retry.';
  if (/ffprobe and ffmpeg not found|ffmpeg not found|ffmpeg is not installed|Postprocessing: ffmpeg/i.test(t)) return 'ffmpeg is missing. Install it from Settings › Downloads.';
  if (/Failed to resolve|Name or service not known|getaddrinfo|Network is unreachable|timed out|Connection refused|Unable to download (?:webpage|API page)|No address associated|Temporary failure in name resolution|ConnectionResetError|SSL: /i.test(t)) return 'Could not reach YouTube. Check your internet connection (or VPN/proxy), then retry.';
  if (/HTTP Error 403|Forbidden/i.test(t)) return 'YouTube refused the download (HTTP 403). Updating yt-dlp usually fixes this: Settings › Downloads › Update yt-dlp.';
  if (/Requested format is not available/i.test(t)) return 'That format is not available for this item. Try a different format.';
  if (/Unsupported URL/i.test(t)) return 'This link is not supported.';
  if (/Video unavailable|This video is not available/i.test(t)) return 'This item is unavailable in your region or has been removed.';
  if (/No space left|Errno 28/i.test(t)) return 'The download folder\'s drive is full.';
  if (/Permission denied|Errno 13|Access is denied/i.test(t)) return 'Could not write to the download folder. Choose another folder in Settings.';
  if (/challenge|n challenge|signature|JS runtime|javascript runtime/i.test(t)) return `${t.replace(/^ERROR:\s*/, '')} — try Settings › Downloads › Update yt-dlp.`;
  return t.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '').trim() || 'Download failed.';
}

class DownloadManager extends EventEmitter {
  constructor({ store, binaries, getSession }) {
    super();
    this.store = store;
    this.binaries = binaries;
    this.getSession = getSession;
    this.items = [];
    this.procs = new Map();
    this.historyFile = path.join(app.getPath('userData'), 'downloads.json');
    this._loadHistory();
  }

  // ---------- persistence ----------
  _loadHistory() {
    try {
      const list = JSON.parse(fs.readFileSync(this.historyFile, 'utf8'));
      if (Array.isArray(list)) {
        this.items = list.map((i) => (['queued', 'starting', 'downloading', 'processing'].includes(i.status)
          ? { ...i, status: 'canceled', stage: 'Interrupted', error: 'The app was closed during this download.' } : i));
      }
    } catch { /* first run */ }
  }

  _saveHistory() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      try {
        const keep = this.items.slice(-MAX_HISTORY).map((i) => this._public(i));
        fs.writeFileSync(this.historyFile, JSON.stringify(keep));
      } catch (e) { console.warn('[downloads] could not save history', e.message); }
    }, 500);
  }

  defaultFolder() {
    return path.join(app.getPath('music'), 'Aurora Music');
  }

  folder() {
    return this.store.get('downloads.folder') || this.defaultFolder();
  }

  // ---------- public API ----------
  list() { return this.items.map((i) => this._public(i)); }

  _public(i) {
    const out = {};
    for (const [k, v] of Object.entries(i)) if (k !== 'log' && k[0] !== '_') out[k] = v;
    return out;
  }

  enqueue({ url, formatId, title, artist, thumbnail, kind } = {}) {
    const k = kind || classify(url);
    if (!k) throw new Error('That does not look like a valid link.');
    const fmt = getFormat(formatId || this.store.get('downloads.format'));
    const dup = this.items.find((i) => i.url === url && i.formatId === fmt.id && ['queued', 'starting', 'downloading', 'processing'].includes(i.status));
    if (dup) return { ...this._public(dup), duplicate: true };
    const item = {
      id: crypto.randomBytes(6).toString('hex'),
      url, kind: k, formatId: fmt.id, formatLabel: fmt.label,
      title: title || '', artist: artist || '', album: '', thumbnail: thumbnail || '',
      status: 'queued', stage: 'Queued', progress: 0, speed: '', eta: '',
      playlist: k === 'track' ? null : { index: 0, count: 0, title: '' },
      files: [], skipped: 0, failed: 0, error: '', createdAt: Date.now(), finishedAt: 0, folder: this.folder(), log: []
    };
    this.items.push(item);
    this._emit(item);
    this._pump();
    return this._public(item);
  }

  cancel(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    if (item.status === 'queued') {
      Object.assign(item, { status: 'canceled', stage: 'Canceled' });
      this._emit(item);
      return;
    }
    const proc = this.procs.get(id);
    if (proc) {
      item._canceled = true;
      this._kill(proc);
    }
  }

  cancelAll() {
    for (const i of this.items) if (['queued', 'starting', 'downloading', 'processing'].includes(i.status)) this.cancel(i.id);
  }

  retry(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item || ['queued', 'starting', 'downloading', 'processing'].includes(item.status)) return;
    Object.assign(item, {
      status: 'queued', stage: 'Queued', progress: 0, speed: '', eta: '', error: '', files: [], skipped: 0, failed: 0,
      _canceled: false, log: [], createdAt: Date.now(), finishedAt: 0, folder: this.folder()
    });
    this._emit(item);
    this._pump();
  }

  remove(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    if (this.procs.has(id)) this.cancel(id);
    this.items = this.items.filter((i) => i.id !== id);
    this.emit('removed', id);
    this._saveHistory();
  }

  clearFinished() {
    this.items = this.items.filter((i) => !['done', 'error', 'canceled'].includes(i.status));
    this.emit('reset', this.list());
    this._saveHistory();
  }

  activeCount() {
    return this.items.filter((i) => ['queued', 'starting', 'downloading', 'processing'].includes(i.status)).length;
  }

  // ---------- internals ----------
  _emit(item) {
    this.emit('update', this._public(item));
    if (['done', 'error', 'canceled'].includes(item.status)) this._saveHistory();
  }

  _pump() {
    const limit = Math.max(1, Math.min(6, Number(this.store.get('downloads.concurrency')) || 2));
    let running = this.procs.size + this.items.filter((i) => i.status === 'starting').length;
    for (const item of this.items) {
      if (running >= limit) break;
      if (item.status !== 'queued') continue;
      running++;
      this._start(item).catch((e) => this._fail(item, e.message));
    }
  }

  _fail(item, message, code) {
    Object.assign(item, { status: 'error', stage: 'Failed', error: message, errorCode: code || '', speed: '', eta: '', finishedAt: Date.now() });
    this._emit(item);
    this.emit('completed', this._public(item));
    this._pump();
  }

  _template(item) {
    const s = this.store.get('downloads');
    const base = s.organize === 'custom' && s.template ? s.template
      : s.organize === 'artist-album' ? '%(artist,uploader,channel|Unknown Artist)s/%(album|Singles)s/%(track,title)s.%(ext)s'
        : (s.template || '%(artist,uploader)s - %(track,title)s.%(ext)s');
    if (item.kind === 'track' || !s.playlistFolders) return base;
    if (item.kind === 'album') {
      return s.organize === 'artist-album'
        ? '%(artist,uploader,channel|Unknown Artist)s/%(album,playlist_title|Album)s/%(playlist_index)02d - %(track,title)s.%(ext)s'
        : '%(album,playlist_title|Album)s/%(playlist_index)02d - %(track,title)s.%(ext)s';
    }
    return `%(playlist_title,playlist_id|Playlist)s/${base.split('/').pop()}`;
  }

  async buildArgs(item, bins, cookieFile) {
    const s = this.store.get('downloads');
    const fmt = getFormat(item.formatId);
    // Per-job temp dir: the same song can be downloaded in several formats at once.
    const tmp = path.join(os.tmpdir(), 'aurora-music-dl', item.id);
    item._tmp = tmp;
    fs.mkdirSync(item.folder, { recursive: true });
    fs.mkdirSync(tmp, { recursive: true });
    const args = [
      '--ignore-config', '--newline', '--no-colors', '--progress', '--quiet', '--no-simulate', '--no-mtime',
      '--ffmpeg-location', path.dirname(bins.ffmpeg.path),
      '-P', item.folder, '-P', `temp:${tmp}`,
      '-o', this._template(item),
      '--progress-template', 'download:__AU_P__%(progress.{status,downloaded_bytes,total_bytes,total_bytes_estimate,speed,eta,fragment_index,fragment_count})j',
      '--progress-template', 'postprocess:__AU_PP__%(progress.{status,postprocessor})j',
      '--print', 'before_dl:__AU_ITEM__%(.{id,title,track,artist,uploader,album,playlist_index,n_entries,playlist_count,playlist_title,thumbnail,duration})j',
      '--print', 'after_move:__AU_FILE__%(filepath)j',
      '--replace-in-metadata', 'uploader,artist,album_artist,creator,channel', ' - Topic$', '',
      ...fmt.args
    ];
    args.push(...(item.kind === 'track' ? ['--no-playlist'] : ['--yes-playlist', '--ignore-errors']));
    if (item.kind === 'album') args.push('--parse-metadata', 'playlist_index:%(track_number)s');
    if (s.embedMetadata) args.push('--embed-metadata');
    if (s.embedThumbnail && fmt.thumb) {
      if (s.squareCover && !fmt.video) args.push('--embed-thumbnail', '--convert-thumbnails', 'jpg>png/jpg', '--ppa', SQUARE_PPA);
      else args.push('--embed-thumbnail', '--convert-thumbnails', 'jpg');
    }
    if (!s.skipExisting) args.push('--force-overwrites');
    if (cookieFile) args.push('--cookies', cookieFile);
    if (this.binaries.supportsJsRuntimes(bins.ytdlp.version)) {
      // Use this app's own bundled Node.js (Electron in node mode) to solve YouTube's JS challenges.
      args.push('--js-runtimes', `node:${process.execPath}`);
    }
    if (s.extraArgs) args.push(...splitArgs(s.extraArgs));
    args.push('--', item.url);
    return args;
  }

  async _start(item) {
    Object.assign(item, { status: 'starting', stage: 'Preparing', error: '', errorCode: '' });
    this._emit(item);

    const bins = await this.binaries.status();
    if (!bins.ytdlp) return this._fail(item, 'yt-dlp is not installed. Open Settings › Downloads and click "Install tools".', 'NO_YTDLP');
    if (!bins.ffmpeg) return this._fail(item, 'ffmpeg is not installed. Open Settings › Downloads and click "Install tools".', 'NO_FFMPEG');

    let cookieFile = null;
    if (this.store.get('downloads.useCookies')) {
      try { cookieFile = await writeCookieFile(this.getSession()); } catch (e) { console.warn('[downloads] cookie export failed', e.message); }
    }
    let args;
    try { args = await this.buildArgs(item, bins, cookieFile); } catch (e) { removeCookieFile(cookieFile); throw e; }

    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
    const proc = spawn(bins.ytdlp.path, args, { env, windowsHide: true, detached: !IS_WIN });
    this.procs.set(item.id, proc);
    Object.assign(item, { status: 'downloading', stage: item.kind === 'track' ? 'Fetching info' : 'Reading playlist' });
    this._emit(item);

    let lastEmit = 0;
    const throttledEmit = () => {
      const now = Date.now();
      if (now - lastEmit > 200) { lastEmit = now; this._emit(item); }
    };
    const onLine = (line) => this._handleLine(item, line, throttledEmit);
    const attach = (stream) => {
      let buf = '';
      stream.setEncoding('utf8');
      stream.on('data', (d) => {
        buf += d;
        let idx;
        while ((idx = buf.search(/\r?\n|\r/)) >= 0) {
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + (buf[idx] === '\r' && buf[idx + 1] === '\n' ? 2 : 1));
          if (line.trim()) onLine(line);
        }
      });
      stream.on('end', () => { if (buf.trim()) onLine(buf); });
    };
    attach(proc.stdout);
    attach(proc.stderr);

    await new Promise((resolve) => {
      proc.on('error', (e) => { item.log.push(`spawn error: ${e.message}`); resolve(); });
      proc.on('close', (code) => { item.exitCode = code; resolve(); });
    });
    this.procs.delete(item.id);
    removeCookieFile(cookieFile);
    if (item._tmp) fs.rm(item._tmp, { recursive: true, force: true }, () => {});

    if (item._canceled) {
      Object.assign(item, { status: 'canceled', stage: 'Canceled', speed: '', eta: '', finishedAt: Date.now() });
      this._emit(item);
    } else if (item.exitCode === 0 || (item.kind !== 'track' && item.files.length > 0)) {
      const errs = item.log.filter((l) => /^ERROR:/.test(l));
      Object.assign(item, {
        status: 'done', progress: 100, speed: '', eta: '', finishedAt: Date.now(),
        stage: item.failed || errs.length ? `Done · ${errs.length || item.failed} failed` : (item.skipped && !item.files.length ? 'Already downloaded' : 'Done'),
        error: errs.length ? friendlyError(errs[errs.length - 1]) : ''
      });
      this._emit(item);
      this.emit('completed', this._public(item));
    } else {
      const errLine = [...item.log].reverse().find((l) => /^ERROR:/.test(l)) || item.log[item.log.length - 1] || `yt-dlp exited with code ${item.exitCode}`;
      this._fail(item, friendlyError(errLine), /bot|Sign in/i.test(errLine) ? 'AUTH' : '');
      return;
    }
    this._pump();
  }

  _handleLine(item, line, emit) {
    const m = line.match(/__AU_(P|PP|ITEM|FILE)__(.*)$/);
    if (!m) {
      item.log.push(line);
      if (item.log.length > 200) item.log.shift();
      if (/has already been (?:downloaded|recorded)/.test(line)) item.skipped++;
      if (/^ERROR:/.test(line) && item.kind !== 'track') { item.failed++; emit(); }
      return;
    }
    let data;
    try { data = JSON.parse(m[2]); } catch { return; }
    switch (m[1]) {
      case 'ITEM': {
        item.title = data.track || data.title || item.title;
        item.artist = data.artist || data.uploader || item.artist;
        item.album = data.album || item.album;
        if (data.thumbnail && (!item.thumbnail || item.kind !== 'track')) item.thumbnail = data.thumbnail;
        if (item.playlist) {
          item.playlist.index = Number(data.playlist_index) || item.playlist.index + 1;
          item.playlist.count = Number(data.n_entries || data.playlist_count) || item.playlist.count;
          item.playlist.title = data.playlist_title || item.playlist.title;
        }
        item._entryProgress = 0;
        item.status = 'downloading';
        item.stage = 'Downloading';
        this._updateProgress(item);
        this._emit(item);
        break;
      }
      case 'P': {
        const total = data.total_bytes || data.total_bytes_estimate || 0;
        let frac = total ? data.downloaded_bytes / total : 0;
        if (!total && data.fragment_count) frac = (data.fragment_index || 0) / data.fragment_count;
        if (data.status === 'finished') frac = 1;
        // Video formats download two streams; weight them so the bar does not jump back.
        item._entryProgress = Math.max(0, Math.min(1, frac)) * 0.9;
        item.speed = data.speed ? `${(data.speed / 1048576).toFixed(data.speed > 10485760 ? 0 : 1)} MB/s` : '';
        item.eta = Number.isFinite(data.eta) && data.eta > 0 ? formatEta(data.eta) : '';
        item.status = 'downloading';
        item.stage = 'Downloading';
        this._updateProgress(item);
        emit();
        break;
      }
      case 'PP': {
        const name = String(data.postprocessor || '');
        if (/^MetadataParser$|^MetadataFromField$/.test(name)) break; // pre-download tag rewriting
        item.status = 'processing';
        item.stage = STAGES[name] || STAGES[name.replace(/^FFmpeg/, '')] || 'Processing';
        item.speed = ''; item.eta = '';
        item._entryProgress = Math.max(item._entryProgress || 0, 0.92);
        this._updateProgress(item);
        emit();
        break;
      }
      case 'FILE': {
        if (typeof data === 'string') item.files.push(data);
        item._entryProgress = 1;
        this._updateProgress(item);
        this._emit(item);
        break;
      }
      default:
    }
  }

  _updateProgress(item) {
    const e = item._entryProgress || 0;
    if (item.playlist && item.playlist.count > 0) {
      const idx = Math.max(1, item.playlist.index);
      item.progress = Math.min(99.5, ((idx - 1 + e) / item.playlist.count) * 100);
    } else {
      item.progress = Math.min(99.5, e * 100);
    }
  }

  _kill(proc) {
    if (!proc || proc.exitCode !== null) return;
    if (IS_WIN) {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true });
    } else {
      try { process.kill(-proc.pid, 'SIGTERM'); } catch { try { proc.kill('SIGTERM'); } catch { /* gone */ } }
    }
  }

  shutdown() {
    for (const [, proc] of this.procs) this._kill(proc);
    clearTimeout(this._saveTimer);
    try {
      const keep = this.items.slice(-MAX_HISTORY).map((i) => this._public(i));
      fs.writeFileSync(this.historyFile, JSON.stringify(keep));
    } catch { /* ignore */ }
  }
}

function formatEta(sec) {
  sec = Math.round(sec);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60); const s = sec % 60;
  if (m < 60) return `${m}:${String(s).padStart(2, '0')}`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

module.exports = { DownloadManager, classify, splitArgs, friendlyError, SQUARE_PPA };
