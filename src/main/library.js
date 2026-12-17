// Offline library: finds downloaded songs on disk, reads their tags and cover art,
// so the shell can play them without YouTube Music or a network connection.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { EventEmitter } = require('events');

const AUDIO_EXT = new Set(['.mp3', '.m4a', '.opus', '.flac', '.wav', '.ogg', '.oga', '.aac']);
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mkv', '.mov']);
const MAX_DEPTH = 5;
const MAX_FILES = 20000;

function walk(dir, depth, out) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, depth + 1, out);
    else if (e.isFile()) {
      const ext = path.extname(e.name).toLowerCase();
      if (AUDIO_EXT.has(ext) || VIDEO_EXT.has(ext)) out.push(p);
    }
    if (out.length >= MAX_FILES) return;
  }
}

/** Fallback title/artist from a "Artist - Title.ext" file name. */
function guessFromName(file) {
  const base = path.basename(file, path.extname(file)).replace(/\s*\[[\w-]{11}\]$/, '');
  const m = base.match(/^(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: base };
}

function tag(tags, ...names) {
  if (!tags) return '';
  const lower = Object.fromEntries(Object.entries(tags).map(([k, v]) => [k.toLowerCase(), v]));
  for (const n of names) if (lower[n]) return String(lower[n]).trim();
  return '';
}

const FOLDER_ART = /^(cover|folder|front|album|albumart(small|large)?|albumartsmall)\.(jpe?g|png|webp)$/i;
function folderArt(dir) {
  try {
    const names = fs.readdirSync(dir);
    const hit = names.find((n) => FOLDER_ART.test(n)) || names.find((n) => /^albumart.*\.(jpe?g|png)$/i.test(n));
    return hit ? path.join(dir, hit) : null;
  } catch { return null; }
}

const idFor = (file) => crypto.createHash('sha1').update(file).digest('hex').slice(0, 16);

class Library extends EventEmitter {
  constructor({ store, binaries, getFolder, cacheDir }) {
    super();
    this.store = store;
    this.binaries = binaries;
    this.getFolder = getFolder;
    this.cacheDir = cacheDir;
    this.coverDir = path.join(cacheDir, 'covers');
    this.indexFile = path.join(cacheDir, 'library.json');
    this.tracks = new Map(); // id -> track
    this.scanning = null;
    this._loadIndex();
  }

  _loadIndex() {
    try {
      const data = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
      for (const t of data.tracks || []) this.tracks.set(t.id, t);
    } catch { /* first run */ }
  }

  _saveIndex() {
    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
      fs.writeFileSync(this.indexFile, JSON.stringify({ v: 1, tracks: [...this.tracks.values()] }));
    } catch (e) { console.warn('[library] could not save index', e.message); }
  }

  folders() {
    const list = [this.getFolder(), ...(this.store.get('library.extraFolders') || [])].filter(Boolean);
    return [...new Set(list.map((f) => path.resolve(f)))];
  }

  _ffprobe() {
    const ff = this.binaries.locate('ffmpeg');
    const exe = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
    if (ff) {
      const p = path.join(path.dirname(ff.path), exe);
      if (fs.existsSync(p)) return { probe: p, ffmpeg: ff.path };
    }
    return { probe: null, ffmpeg: ff?.path || null };
  }

  _probe(probe, file) {
    return new Promise((resolve) => {
      if (!probe) return resolve(null);
      execFile(probe, ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file],
        { windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
          if (err) return resolve(null);
          try { resolve(JSON.parse(stdout)); } catch { resolve(null); }
        });
    });
  }

  _extractCover(ffmpeg, file, out) {
    return new Promise((resolve) => {
      if (!ffmpeg) return resolve(false);
      execFile(ffmpeg, ['-v', 'quiet', '-y', '-i', file, '-an', '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=400:-2', out],
        { windowsHide: true, timeout: 20000 }, (err) => resolve(!err && fs.existsSync(out) && fs.statSync(out).size > 0));
    });
  }

  async _describe(file, stat, tools) {
    const info = await this._probe(tools.probe, file);
    const fmt = info?.format || {};
    const streams = info?.streams || [];
    const tags = { ...(streams.find((s) => s.codec_type === 'audio')?.tags || {}), ...(fmt.tags || {}) };
    const guess = guessFromName(file);
    const realVideo = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
    const pic = streams.find((s) => s.codec_type === 'video');
    const id = idFor(file);
    let cover = '';
    if (pic || realVideo) {
      fs.mkdirSync(this.coverDir, { recursive: true });
      const out = path.join(this.coverDir, `${id}.jpg`);
      if (await this._extractCover(tools.ffmpeg, file, out)) cover = pathToFileURL(out).href;
    }
    // No art in the file: use the folder's picture (cover.jpg, folder.jpg, ...), as other players do.
    if (!cover) {
      const art = folderArt(path.dirname(file));
      if (art) cover = pathToFileURL(art).href;
    }
    const trackNo = parseInt(tag(tags, 'track'), 10);
    return {
      id,
      path: file,
      url: pathToFileURL(file).href,
      size: stat.size,
      mtime: stat.mtimeMs,
      title: tag(tags, 'title') || guess.title,
      artist: tag(tags, 'artist', 'album_artist', 'albumartist') || guess.artist || 'Unknown artist',
      album: tag(tags, 'album'),
      track: Number.isFinite(trackNo) ? trackNo : 0,
      duration: Number(fmt.duration) || 0,
      ext: path.extname(file).slice(1).toLowerCase(),
      video: !!realVideo,
      cover,
      added: stat.birthtimeMs || stat.mtimeMs
    };
  }

  list() {
    return [...this.tracks.values()].filter((t) => !t.missing);
  }

  get(id) { return this.tracks.get(id) || null; }

  /** Re-scan the folders; only files that are new or changed get probed again. */
  scan() {
    if (this.scanning) return this.scanning;
    this.scanning = (async () => {
      const files = [];
      for (const f of this.folders()) walk(f, 0, files);
      const tools = this._ffprobe();
      const seen = new Set();
      let changed = false;
      let done = 0;
      for (const file of files) {
        const id = idFor(file);
        seen.add(id);
        let stat;
        try { stat = fs.statSync(file); } catch { continue; }
        const old = this.tracks.get(id);
        if (old && old.size === stat.size && Math.abs(old.mtime - stat.mtimeMs) < 1 && !old.missing) { done++; continue; }
        if (stat.size < 1024) continue; // partial / placeholder
        try {
          this.tracks.set(id, await this._describe(file, stat, tools));
          changed = true;
        } catch (e) { console.warn('[library] skip', file, e.message); }
        done++;
        if (done % 10 === 0) this.emit('progress', { done, total: files.length });
      }
      for (const [id, t] of this.tracks) {
        if (!seen.has(id)) {
          this.tracks.delete(id);
          if (t.cover) fs.rm(path.join(this.coverDir, `${id}.jpg`), { force: true }, () => {});
          changed = true;
        }
      }
      if (changed) this._saveIndex();
      this.emit('changed', this.list());
      return this.list();
    })().finally(() => { this.scanning = null; });
    return this.scanning;
  }

  /** Add (or refresh) specific files, e.g. right after a download finishes. */
  async addFiles(files) {
    const tools = this._ffprobe();
    let changed = false;
    for (const file of files || []) {
      const ext = path.extname(file).toLowerCase();
      if (!AUDIO_EXT.has(ext) && !VIDEO_EXT.has(ext)) continue;
      try {
        const stat = fs.statSync(file);
        this.tracks.set(idFor(file), await this._describe(file, stat, tools));
        changed = true;
      } catch { /* gone */ }
    }
    if (changed) { this._saveIndex(); this.emit('changed', this.list()); }
  }

  remove(id, deleteFile) {
    const t = this.tracks.get(id);
    if (!t) return false;
    if (deleteFile) { try { fs.rmSync(t.path, { force: true }); } catch (e) { throw new Error(`Could not delete the file: ${e.message}`); } }
    this.tracks.delete(id);
    if (t.cover) fs.rm(path.join(this.coverDir, `${id}.jpg`), { force: true }, () => {});
    this._saveIndex();
    this.emit('changed', this.list());
    return true;
  }
}

module.exports = { Library, guessFromName, AUDIO_EXT, VIDEO_EXT };
