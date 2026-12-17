// Tracks YouTube Music playback state (reported by the page preload) and sends media commands.
// YouTube player quality ids, lowest to highest, with the labels people know.
const QUALITY_ORDER = ['tiny', 'small', 'medium', 'large', 'hd720', 'hd1080', 'hd1440', 'hd2160', 'highres'];
const QUALITY_LABELS = {
  auto: 'Auto', tiny: '144p', small: '240p', medium: '360p', large: '480p', hd720: '720p', hd1080: '1080p',
  hd1440: '1440p', hd2160: '2160p (4K)', highres: 'Highest'
};
const QUALITY_PREFS = ['auto', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];

// Best level the track offers that does not exceed the preference (or the lowest one if all exceed it).
function pickQuality(pref, levels) {
  const avail = (levels || []).filter((l) => QUALITY_ORDER.includes(l));
  if (!avail.length || pref === 'auto' || !QUALITY_ORDER.includes(pref)) return 'auto';
  const cap = QUALITY_ORDER.indexOf(pref);
  const ok = avail.filter((l) => QUALITY_ORDER.indexOf(l) <= cap).sort((a, b) => QUALITY_ORDER.indexOf(b) - QUALITY_ORDER.indexOf(a));
  if (ok.length) return ok[0];
  return avail.sort((a, b) => QUALITY_ORDER.indexOf(a) - QUALITY_ORDER.indexOf(b))[0];
}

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
    // Two sources share the app's player plumbing (tray, mini player, taskbar, title):
    // YouTube Music, and the offline library player in the shell. Only one is shown.
    this.source = 'ytm';
    this.sources = { ytm: { ...EMPTY, source: 'ytm' }, local: { ...EMPTY, source: 'local' } };
    // While an Aurora playlist plays YouTube Music songs, next/previous go to the playlist.
    this.plSession = false;
  }

  attach(webContents) { this.wc = webContents; }

  /** Make 'ytm' or 'local' the source whose state is shown and which receives commands. */
  setSource(src) {
    if (!this.sources[src] || src === this.source) return;
    this.source = src;
    this.emit('source', src);
    this._apply(this.sources[src]);
  }

  update(partial, from = 'ytm') {
    const src = this.sources[from] ? from : 'ytm';
    this.sources[src] = { ...this.sources[src], ...partial, source: src };
    if (src === this.source) this._apply(this.sources[src]);
    else if (src === 'ytm' && partial.isPlaying === true) this.emit('ytm-started');
  }

  _apply(state) {
    const prev = this.state;
    const next = { ...EMPTY, ...state };
    next.hasSong = !!(next.title || next.videoId);
    this.state = next;
    const trackChanged = (next.videoId && next.videoId !== prev.videoId) || (!next.videoId && next.title !== prev.title);
    if (trackChanged && next.hasSong) this.emit('track', next, prev);
    if (next.isPlaying !== prev.isPlaying) this.emit('playing', next.isPlaying);
    if (next.art !== prev.art) this.emit('art', next.art);
    this.emit('change', next, prev);
  }

  reset() { this.update({ ...EMPTY }, 'ytm'); }

  _main(js) {
    if (!this.wc || this.wc.isDestroyed()) return Promise.resolve(null);
    return this.wc.executeJavaScript(js, true).catch(() => null);
  }

  // ---------- playback quality ----------
  async qualityInfo() {
    if (!this.wc || this.wc.isDestroyed()) return null;
    return this._main(`(() => {
      const p = document.getElementById('movie_player');
      if (!p || !p.getAvailableQualityLevels) return null;
      let stats = {};
      try { stats = (p.getStatsForNerds && p.getStatsForNerds()) || {}; } catch (e) {}
      let levels = [];
      try { levels = p.getAvailableQualityLevels() || []; } catch (e) {}
      return { levels, current: p.getPlaybackQuality ? p.getPlaybackQuality() : '', codecs: String(stats.codecs || ''), resolution: String(stats.resolution || '') };
    })()`);
  }

  async applyQuality(pref) {
    const info = await this.qualityInfo();
    if (!info) return null;
    const q = pickQuality(pref, info.levels);
    await this._main(`(() => {
      const p = document.getElementById('movie_player');
      if (!p) return;
      try { if (p.setPlaybackQualityRange) p.setPlaybackQualityRange(${JSON.stringify(q)}, ${JSON.stringify(q)}); } catch (e) {}
      try { if (p.setPlaybackQuality) p.setPlaybackQuality(${JSON.stringify(q)}); } catch (e) {}
    })()`);
    return q;
  }

  async command(cmd, value) {
    if (this.source === 'local' || (this.plSession && (cmd === 'next' || cmd === 'previous'))) { this.emit('local-command', { cmd, value }); return; }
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

  /** Send a command to YouTube Music whatever the active source is. */
  ytmCommand(cmd, value) { if (this.wc && !this.wc.isDestroyed()) this.wc.send('player:command', { cmd, value }); }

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

module.exports = { Player, pickQuality, QUALITY_LABELS, QUALITY_PREFS, QUALITY_ORDER };
