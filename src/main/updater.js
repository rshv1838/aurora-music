// Self-update from GitHub Releases. CI publishes a new release (1.0.<run>) for every push to main,
// with the commit messages as release notes. Installed (NSIS) builds download and install updates
// in place; the portable .exe and source runs can only check and link to the download page.
const { EventEmitter } = require('events');
const { app, net, shell } = require('electron');

let pkg = {};
try { pkg = require('../../package.json'); } catch { /* ignore */ }

const PUBLISH = (Array.isArray(pkg.build?.publish) ? pkg.build.publish[0] : pkg.build?.publish) || {};
const OWNER = PUBLISH.owner || 'rshv1838';
const REPO = PUBLISH.repo || 'aurora-music';
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases`;
const CHECK_EVERY = 4 * 60 * 60 * 1000;

// GitHub renders release bodies as HTML for the update feed; the shell shows plain text lines.
function notesToLines(notes) {
  if (!notes) return [];
  const raw = Array.isArray(notes) ? notes.map((n) => n.note || '').join('\n') : String(notes);
  return raw
    .replace(/<li[^>]*>/gi, '\n• ').replace(/<br\s*\/?>|<\/p>|<\/h\d>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split('\n').map((l) => l.trim().replace(/^#+\s*/, '').replace(/^[-*]\s+/, '• ').replace(/\*\*|`/g, '')).filter((l) => l && !/^what'?s new:?$/i.test(l) && !/^install:/i.test(l)).slice(0, 40);
}

function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

class Updater extends EventEmitter {
  constructor({ store, beforeInstall }) {
    super();
    this.store = store;
    this.beforeInstall = beforeInstall || (() => {});
    this.portable = !!process.env.PORTABLE_EXECUTABLE_DIR;
    // electron-updater handles the NSIS install on Windows and AppImage on Linux.
    this.canInstall = app.isPackaged && !this.portable &&
      (process.platform === 'win32' || (process.platform === 'linux' && !!process.env.APPIMAGE));
    this.state = {
      status: 'idle', // idle | checking | latest | available | downloading | ready | error
      current: app.getVersion(),
      commit: (pkg.commit || '').slice(0, 7),
      canInstall: this.canInstall,
      portable: this.portable,
      packaged: app.isPackaged,
      version: '', notes: [], progress: 0, error: '', checkedAt: 0,
      releasesUrl: RELEASES_URL
    };
    this.au = null;
    if (this.canInstall) this._initAutoUpdater();
  }

  _initAutoUpdater() {
    let autoUpdater;
    try { ({ autoUpdater } = require('electron-updater')); } catch (e) {
      this.canInstall = false; this.state.canInstall = false;
      console.error('[updater] electron-updater unavailable', e);
      return;
    }
    this.au = autoUpdater;
    autoUpdater.autoDownload = false; // decided per check from settings
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.logger = null;
    autoUpdater.on('checking-for-update', () => this._set({ status: 'checking', error: '' }));
    autoUpdater.on('update-not-available', () => this._set({ status: 'latest', checkedAt: Date.now() }));
    autoUpdater.on('update-available', (info) => {
      this._set({ status: 'available', version: info.version, notes: notesToLines(info.releaseNotes), checkedAt: Date.now() });
      if (this.store.get('updates.autoDownload')) this.download();
    });
    autoUpdater.on('download-progress', (p) => this._set({ status: 'downloading', progress: Math.round(p.percent || 0) }));
    autoUpdater.on('update-downloaded', (info) => {
      this._set({ status: 'ready', version: info.version, progress: 100, notes: info.releaseNotes ? notesToLines(info.releaseNotes) : this.state.notes });
      this.emit('ready', this.state);
    });
    autoUpdater.on('error', (e) => this._set({ status: 'error', error: friendly(e), checkedAt: Date.now() }));
  }

  _set(patch) {
    Object.assign(this.state, patch);
    this.emit('change', this.public());
  }

  public() { return { ...this.state }; }

  start() {
    if (!app.isPackaged) return; // nothing to update when running from source
    const tick = () => { if (this.store.get('updates.checkOnStartup')) this.check().catch(() => {}); };
    setTimeout(tick, 15000);
    this.timer = setInterval(tick, CHECK_EVERY);
  }

  async check() {
    if (['checking', 'downloading', 'ready'].includes(this.state.status)) return this.public();
    if (this.au) {
      try { await this.au.checkForUpdates(); } catch (e) { this._set({ status: 'error', error: friendly(e) }); }
      return this.public();
    }
    // Portable / source: ask the GitHub API for the newest release and link to it.
    this._set({ status: 'checking', error: '' });
    try {
      const res = await net.fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'AuroraMusic-Updater' }
      });
      if (res.status === 404) { this._set({ status: 'latest', checkedAt: Date.now() }); return this.public(); }
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const rel = await res.json();
      const version = String(rel.tag_name || '').replace(/^v/, '');
      if (version && newer(version, this.state.current)) {
        this._set({ status: 'available', version, notes: notesToLines(rel.body), releasePage: rel.html_url, checkedAt: Date.now() });
      } else this._set({ status: 'latest', checkedAt: Date.now() });
    } catch (e) {
      this._set({ status: 'error', error: friendly(e), checkedAt: Date.now() });
    }
    return this.public();
  }

  async download() {
    if (!this.au) { shell.openExternal(this.state.releasePage || `${RELEASES_URL}/latest`); return this.public(); }
    if (this.state.status !== 'available') return this.public();
    this._set({ status: 'downloading', progress: 0 });
    try { await this.au.downloadUpdate(); } catch (e) { this._set({ status: 'error', error: friendly(e) }); }
    return this.public();
  }

  install() {
    if (!this.au || this.state.status !== 'ready') return false;
    this.beforeInstall();
    // Silent install over the existing one, then relaunch Aurora.
    setImmediate(() => this.au.quitAndInstall(true, true));
    return true;
  }

  dispose() { clearInterval(this.timer); }
}

function friendly(e) {
  const m = String(e?.message || e || '');
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_INTERNET|ERR_NAME|ERR_CONNECTION|net::/i.test(m)) return 'Could not reach GitHub. Check your connection and try again.';
  if (/latest\.yml|404/i.test(m)) return 'No installable release has been published yet.';
  if (/sha512|checksum/i.test(m)) return 'The downloaded update was damaged. Try again.';
  return m.split('\n')[0].slice(0, 200) || 'Update check failed.';
}

module.exports = { Updater, notesToLines, newer, RELEASES_URL };
