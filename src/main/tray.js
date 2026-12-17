// System tray icon with playback controls.
const path = require('path');
const { Tray, Menu, nativeImage } = require('electron');

const ICONS = path.join(__dirname, '..', '..', 'assets', 'icons');

class AppTray {
  constructor({ player, onShowToggle, onMini, onDownload, onQuit, onPanel, onInstallUpdate }) {
    this.player = player;
    this.handlers = { onShowToggle, onMini, onDownload, onQuit, onPanel, onInstallUpdate };
    this.updateReady = '';
    const img = nativeImage.createFromPath(path.join(ICONS, process.platform === 'win32' ? 'tray@2x.png' : 'tray.png'));
    this.tray = new Tray(process.platform === 'win32' ? img.resize({ width: 16, height: 16, quality: 'best' }) : img);
    this.tray.setToolTip('Aurora Music');
    this.tray.on('click', () => onShowToggle());
    this.tray.on('double-click', () => onShowToggle());
    this._sig = '';
    this.refresh();
    player.on('change', () => this.refresh());
  }

  refresh() {
    const s = this.player.state;
    const sig = [s.title, s.artist, s.isPlaying, s.likeStatus, s.hasSong, this.updateReady].join('|');
    if (sig === this._sig) return;
    this._sig = sig;
    const h = this.handlers;
    const cmd = (c) => () => this.player.command(c);
    const now = s.hasSong ? `${trim(s.title, 48)}${s.artist ? ` — ${trim(s.artist, 32)}` : ''}` : 'Nothing playing';
    this.tray.setToolTip(s.hasSong ? `${s.isPlaying ? '▶' : '❚❚'} ${now}`.slice(0, 127) : 'Aurora Music');
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: now, enabled: false },
      { type: 'separator' },
      { label: s.isPlaying ? 'Pause' : 'Play', enabled: s.hasSong, click: cmd('playPause') },
      { label: 'Next', enabled: s.hasSong, click: cmd('next') },
      { label: 'Previous', enabled: s.hasSong, click: cmd('previous') },
      { label: s.likeStatus === 'LIKE' ? 'Remove like' : 'Like', enabled: s.hasSong, click: cmd('like') },
      { type: 'separator' },
      { label: 'Download this song', enabled: s.hasSong, click: () => h.onDownload() },
      { label: 'Downloads…', click: () => h.onPanel('downloads') },
      { label: 'Themes…', click: () => h.onPanel('themes') },
      { label: 'Mini player', click: () => h.onMini() },
      ...(this.updateReady ? [{ type: 'separator' }, { label: `Restart to update to ${this.updateReady}`, click: () => h.onInstallUpdate() }] : []),
      { type: 'separator' },
      { label: 'Show / hide Aurora Music', click: () => h.onShowToggle() },
      { label: 'Quit', click: () => h.onQuit() }
    ]));
  }

  setUpdate(st) {
    const v = st.status === 'ready' ? st.version : '';
    if (v !== this.updateReady) { this.updateReady = v; this.refresh(); }
  }

  destroy() { if (!this.tray.isDestroyed()) this.tray.destroy(); }
}

function trim(s, n) { s = String(s || ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; }

module.exports = { AppTray };
