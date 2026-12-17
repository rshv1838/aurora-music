// Tracks YouTube Music playback state (reported by the page preload) and sends media commands.
const { EventEmitter } = require('events');

const EMPTY = {
  hasSong: false, videoId: '', title: '', artist: '', album: '', art: '',
  isPlaying: false, position: 0, duration: 0, likeStatus: 'INDIFFERENT', volume: 100, url: ''
};

class Player extends EventEmitter {
  constructor() {
    super();
    this.state = { ...EMPTY };
    this.wc = null;
  }

  attach(webContents) { this.wc = webContents; }

  update(partial) {
    const prev = this.state;
    const next = { ...prev, ...partial };
    next.hasSong = !!(next.title || next.videoId);
    this.state = next;
    const trackChanged = (next.videoId && next.videoId !== prev.videoId) || (!next.videoId && next.title !== prev.title);
    if (trackChanged && next.hasSong) this.emit('track', next, prev);
    if (next.isPlaying !== prev.isPlaying) this.emit('playing', next.isPlaying);
    if (next.art !== prev.art) this.emit('art', next.art);
    this.emit('change', next, prev);
  }

  reset() { this.update({ ...EMPTY }); }

  _main(js) {
    if (!this.wc || this.wc.isDestroyed()) return Promise.resolve(null);
    return this.wc.executeJavaScript(js, true).catch(() => null);
  }

  async command(cmd, value) {
    if (!this.wc || this.wc.isDestroyed()) return;
    switch (cmd) {
      case 'volumeUp':
      case 'volumeDown':
      case 'setVolume': {
        const cur = await this._main(`(() => { const p = document.getElementById('movie_player'); return p && p.getVolume ? p.getVolume() : null; })()`);
        let v = cmd === 'setVolume' ? Number(value) : (cur ?? this.state.volume) + (cmd === 'volumeUp' ? 5 : -5);
        v = Math.max(0, Math.min(100, Math.round(v)));
        await this._main(`(() => {
          const p = document.getElementById('movie_player');
          if (p && p.setVolume) { p.setVolume(${v}); if (${v} > 0 && p.isMuted && p.isMuted()) p.unMute(); }
          const s = document.querySelector('ytmusic-player-bar #volume-slider');
          if (s) { s.value = ${v}; s.dispatchEvent(new CustomEvent('immediate-value-change')); }
          try { const d = JSON.parse(localStorage.getItem('yt-player-volume') || '{}'); d.data = JSON.stringify({ volume: ${v}, muted: false }); localStorage.setItem('yt-player-volume', JSON.stringify(d)); } catch (e) {}
        })()`);
        this.update({ volume: v });
        this.emit('volume', v);
        break;
      }
      default:
        this.wc.send('player:command', { cmd, value });
    }
  }

  /** The playing video's id, asked from the page's own player API (most reliable), else the last reported one. */
  async currentVideoId() {
    const id = await this._main(`(() => {
      const p = document.getElementById('movie_player');
      const d = p && p.getVideoData ? p.getVideoData() : null;
      return d && d.video_id ? d.video_id : null;
    })()`);
    return id || this.state.videoId || null;
  }
}

module.exports = { Player };
