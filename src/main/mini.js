// Compact always-on-top mini player window.
const path = require('path');
const { BrowserWindow, screen } = require('electron');

const W = 360;
const H = 124;

class MiniPlayer {
  constructor({ store, getBootState, onOpen, onClose }) {
    this.store = store;
    this.getBootState = getBootState;
    this.onOpen = onOpen || (() => {});
    this.onClose = onClose || (() => {});
    this.win = null;
  }

  isOpen() { return !!this.win && !this.win.isDestroyed() && this.win.isVisible(); }

  _position() {
    const saved = this.store.get('miniPlayer');
    if (saved?.x !== undefined && saved?.y !== undefined) {
      const ok = screen.getAllDisplays().some(({ workArea: a }) =>
        saved.x >= a.x - 20 && saved.y >= a.y - 20 && saved.x + W <= a.x + a.width + 20 && saved.y + H <= a.y + a.height + 20);
      if (ok) return { x: saved.x, y: saved.y };
    }
    const a = screen.getPrimaryDisplay().workArea;
    return { x: a.x + a.width - W - 24, y: a.y + a.height - H - 24 };
  }

  open() {
    if (this.win && !this.win.isDestroyed()) { this.win.show(); this.win.focus(); this.onOpen(); return; }
    const boot = this.getBootState();
    this.win = new BrowserWindow({
      width: W, height: H, ...this._position(),
      frame: false, resizable: false, maximizable: false, fullscreenable: false, minimizable: true,
      alwaysOnTop: !!this.store.get('general.miniPlayerOnTop'),
      skipTaskbar: false,
      show: false,
      title: 'Aurora Mini Player',
      icon: path.join(__dirname, '..', '..', 'assets', 'icons', 'icon.png'),
      backgroundColor: boot.background || '#0b0a14',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'app.js'),
        contextIsolation: true, sandbox: true, nodeIntegration: false
      }
    });
    if (process.platform === 'win32') this.win.setAlwaysOnTop(!!this.store.get('general.miniPlayerOnTop'), 'screen-saver');
    this.win.loadFile(path.join(__dirname, '..', 'renderer', 'mini', 'index.html'));
    this.win.once('ready-to-show', () => { this.win.show(); this.onOpen(); });
    this.win.on('moved', () => {
      const [x, y] = this.win.getPosition();
      this.store.set('miniPlayer', { x, y });
    });
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.webContents.on('will-navigate', (e) => e.preventDefault());
    this.win.on('closed', () => { this.win = null; this.onClose(); });
  }

  close() { if (this.win && !this.win.isDestroyed()) this.win.close(); }

  toggle() { if (this.isOpen()) this.close(); else this.open(); }

  setOnTop(on) { if (this.win && !this.win.isDestroyed()) this.win.setAlwaysOnTop(!!on, process.platform === 'win32' ? 'screen-saver' : 'floating'); }

  send(channel, payload) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload); }
}

module.exports = { MiniPlayer };
