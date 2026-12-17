// Tiny JSON settings store with defaults, change events and atomic, debounced writes.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const DEFAULTS = {
  window: { width: 1280, height: 820, x: undefined, y: undefined, maximized: false },
  lastUrl: '',
  zoom: 1,
  general: {
    closeToTray: true,
    minimizeToTray: false,
    startOnLogin: false,
    startMinimized: false,
    resumeLastPage: true,
    hardwareAcceleration: true,
    notifications: true,
    taskbarProgress: true,
    miniPlayerOnTop: true,
    miniHidesMain: true
  },
  shortcuts: {
    enabled: true,
    playPause: 'CommandOrControl+Alt+Space',
    next: 'CommandOrControl+Alt+Right',
    previous: 'CommandOrControl+Alt+Left',
    volumeUp: 'CommandOrControl+Alt+Up',
    volumeDown: 'CommandOrControl+Alt+Down',
    like: 'CommandOrControl+Alt+L',
    download: 'CommandOrControl+Alt+D',
    miniPlayer: 'CommandOrControl+Alt+M',
    showHide: 'CommandOrControl+Alt+Y'
  },
  theme: { active: 'aurora' },
  library: { extraFolders: [], openWhenOffline: true },
  playback: { quality: 'auto', audio: 'auto' },
  adblock: { enabled: true, keepPlaying: true },
  downloads: {
    folder: '',
    format: 'mp3-320',
    concurrency: 2,
    organize: 'flat',            // flat | artist-album | custom
    template: '%(artist,uploader,channel|Unknown Artist)s - %(track,title)s.%(ext)s',
    playlistFolders: true,
    embedMetadata: true,
    embedThumbnail: true,
    squareCover: true,
    skipExisting: true,
    useCookies: false,
    notifyOnComplete: true,
    ytdlpPath: '',
    ffmpegPath: '',
    extraArgs: ''
  },
  updates: { checkOnStartup: true, autoDownload: true },
  miniPlayer: { x: undefined, y: undefined }
};

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

function merge(base, over) {
  if (!isObj(base)) return over === undefined ? base : over;
  const out = { ...base };
  if (isObj(over)) {
    for (const k of Object.keys(over)) out[k] = isObj(base[k]) ? merge(base[k], over[k]) : over[k];
  }
  return out;
}

class Store extends EventEmitter {
  constructor(dir, name = 'settings.json') {
    super();
    this.file = path.join(dir, name);
    this.data = merge(DEFAULTS, this._read());
    this._timer = null;
  }

  _read() {
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return {}; }
  }

  get(key) {
    if (!key) return this.data;
    return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), this.data);
  }

  set(key, value) {
    const parts = key.split('.');
    let o = this.data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!isObj(o[parts[i]])) o[parts[i]] = {};
      o = o[parts[i]];
    }
    const last = parts[parts.length - 1];
    if (JSON.stringify(o[last]) === JSON.stringify(value)) return;
    o[last] = value;
    this._save();
    this.emit('change', key, value);
  }

  _save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 250);
  }

  flush() {
    clearTimeout(this._timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) {
      console.error('[store] save failed', e);
    }
  }
}

module.exports = { Store, DEFAULTS };
