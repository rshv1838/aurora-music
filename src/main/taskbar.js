// Windows taskbar integration: thumbnail toolbar buttons (prev / play-pause / next / like),
// track progress on the taskbar button, and a "Title — Artist" window title.
const path = require('path');
const { nativeImage } = require('electron');

const ICONS = path.join(__dirname, '..', '..', 'assets', 'icons');
const img = (name) => nativeImage.createFromPath(path.join(ICONS, `thumb-${name}.png`));

class Taskbar {
  constructor({ win, player, store }) {
    this.win = win;
    this.player = player;
    this.store = store;
    this.isWin = process.platform === 'win32';
    this.icons = this.isWin ? { play: img('play'), pause: img('pause'), next: img('next'), prev: img('prev'), like: img('like') } : null;
    this._buttonsSig = '';
    player.on('change', (s) => this.update(s));
    win.on('show', () => { this._buttonsSig = ''; this.update(player.state); });
  }

  update(s) {
    if (this.win.isDestroyed()) return;
    const title = s.hasSong ? `${s.title}${s.artist ? ` — ${s.artist}` : ''} · Aurora Music` : 'Aurora Music';
    if (this.win.getTitle() !== title) this.win.setTitle(title);

    if (this.store.get('general.taskbarProgress') && s.hasSong && s.duration > 0) {
      this.win.setProgressBar(Math.min(1, s.position / s.duration), { mode: s.isPlaying ? 'normal' : 'paused' });
    } else {
      this.win.setProgressBar(-1);
    }

    if (!this.isWin) return;
    const sig = `${s.hasSong}|${s.isPlaying}|${s.likeStatus}`;
    if (sig === this._buttonsSig) return;
    this._buttonsSig = sig;
    const flags = s.hasSong ? [] : ['disabled'];
    const cmd = (c) => () => this.player.command(c);
    this.win.setThumbarButtons([
      { tooltip: 'Previous', icon: this.icons.prev, flags, click: cmd('previous') },
      { tooltip: s.isPlaying ? 'Pause' : 'Play', icon: s.isPlaying ? this.icons.pause : this.icons.play, flags, click: cmd('playPause') },
      { tooltip: 'Next', icon: this.icons.next, flags, click: cmd('next') },
      { tooltip: s.likeStatus === 'LIKE' ? 'Liked' : 'Like', icon: this.icons.like, flags, click: cmd('like') }
    ]);
  }
}

module.exports = { Taskbar };
