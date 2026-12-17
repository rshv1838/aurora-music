// Offline library: plays downloaded files from disk inside Aurora, no network needed.
import { icon } from '../shared/icons.js';
import { api, state, esc, toast } from './lib.js';

const $ = (s, r = document) => r.querySelector(s);
const fmt = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec % 60); const m = Math.floor(sec / 60) % 60; const h = Math.floor(sec / 3600);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const FALLBACK_ART = '../../../assets/icons/icon.png';

export function initLibrary(root, { onOpenChange, onTracks, searchInput }) {
  root.innerHTML = `
    <div class="lib-main">
      <div class="lib-head">
        <div class="lib-title">
          <h1>Library</h1>
          <p class="muted" id="lib-sub"></p>
        </div>
        <div class="lib-actions">
          <select class="select" id="lib-sort" title="Sort" style="width:160px">
            <option value="added">Recently added</option>
            <option value="title">Title</option>
            <option value="artist">Artist</option>
            <option value="album">Album</option>
          </select>
          <button class="btn primary" id="lib-shuffle-all">${icon('shuffle', 15)}<span>Shuffle all</span></button>
          <button class="icon-btn" id="lib-rescan" title="Scan for new files">${icon('refresh-cw', 16)}</button>
          <button class="icon-btn" id="lib-add-folder" title="Add another music folder">${icon('folder-plus', 16)}</button>
          <button class="icon-btn" id="lib-open-folder" title="Open the download folder">${icon('folder-open', 16)}</button>
        </div>
      </div>
      <div class="lib-offline" id="lib-offline" hidden>
        ${icon('wifi-off', 16)}<span>You’re offline. Playing from your downloads.</span>
        <button class="btn small" id="lib-retry">Try YouTube Music again</button>
      </div>
      <div class="lib-cols"><span>#</span><span></span><span>Title</span><span>Album</span><span>${icon('music', 13)}</span><span></span></div>
      <div class="lib-list" id="lib-list" role="list"></div>
      <div class="lib-empty" id="lib-empty" hidden>
        ${icon('library', 40)}
        <h2>No downloaded songs yet</h2>
        <p class="muted">Songs you download with Aurora show up here and play without an internet connection.</p>
      </div>
      <div class="lib-video" id="lib-video-box" hidden><video id="lib-media" playsinline></video></div>
    </div>
    <footer class="lib-player" id="lib-player">
      <div class="lp-track">
        <img class="lp-art" id="lp-art" alt="" src="${FALLBACK_ART}">
        <div class="lp-text"><span class="lp-title" id="lp-title">Nothing playing</span><span class="lp-artist muted" id="lp-artist"></span></div>
      </div>
      <div class="lp-center">
        <div class="lp-buttons">
          <button class="icon-btn" id="lp-shuffle" title="Shuffle">${icon('shuffle', 16)}</button>
          <button class="icon-btn" id="lp-prev" title="Previous">${icon('skip-back', 18)}</button>
          <button class="lp-play" id="lp-play" title="Play">${icon('play', 20)}</button>
          <button class="icon-btn" id="lp-next" title="Next">${icon('skip-forward', 18)}</button>
          <button class="icon-btn" id="lp-repeat" title="Repeat">${icon('repeat', 16)}</button>
        </div>
        <div class="lp-seek">
          <span class="lp-time" id="lp-pos">0:00</span>
          <input type="range" id="lp-seek" min="0" max="1000" value="0" step="1">
          <span class="lp-time" id="lp-dur">0:00</span>
        </div>
      </div>
      <div class="lp-right">
        <button class="icon-btn" id="lp-mute" title="Mute">${icon('volume-2', 16)}</button>
        <input type="range" id="lp-vol" min="0" max="100" value="100">
      </div>
    </footer>
    <div class="lib-menu" id="lib-menu" hidden></div>`;

  const media = $('#lib-media', root);
  const list = $('#lib-list', root);
  let tracks = [];
  let open = false;
  let filter = '';
  let queue = []; // ids
  let qi = -1;
  let shuffle = false;
  let repeat = 'off'; // off | all | one
  let seeking = false;
  const saved = JSON.parse(localStorage.getItem('aurora.lib') || '{}');
  media.volume = Number.isFinite(saved.volume) ? saved.volume : 1;
  shuffle = !!saved.shuffle;
  repeat = saved.repeat || 'off';
  $('#lib-sort', root).value = saved.sort || 'added';
  const persist = () => localStorage.setItem('aurora.lib', JSON.stringify({ volume: media.volume, shuffle, repeat, sort: $('#lib-sort', root).value }));

  const byId = (id) => tracks.find((t) => t.id === id);
  const current = () => byId(queue[qi]);

  function sorted() {
    const key = $('#lib-sort', root).value;
    const q = filter.toLowerCase();
    const arr = tracks.filter((t) => !q || `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q));
    const cmp = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
    if (key === 'title') arr.sort((a, b) => cmp(a.title, b.title));
    else if (key === 'artist') arr.sort((a, b) => cmp(a.artist, b.artist) || cmp(a.album, b.album) || a.track - b.track || cmp(a.title, b.title));
    else if (key === 'album') arr.sort((a, b) => cmp(a.album || '\uffff', b.album || '\uffff') || a.track - b.track || cmp(a.title, b.title));
    else arr.sort((a, b) => b.added - a.added);
    return arr;
  }

  function render() {
    const arr = sorted();
    const total = tracks.reduce((s, t) => s + (t.duration || 0), 0);
    $('#lib-sub', root).textContent = tracks.length
      ? `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'} · ${fmt(total)}${filter ? ` · ${arr.length} shown` : ''}`
      : '';
    $('#lib-empty', root).hidden = tracks.length > 0;
    $('.lib-cols', root).hidden = tracks.length === 0;
    $('#lib-shuffle-all', root).disabled = tracks.length === 0;
    const cur = current();
    list.innerHTML = arr.map((t, i) => `
      <div class="lib-row${cur && cur.id === t.id ? ' current' : ''}" role="listitem" data-id="${esc(t.id)}" tabindex="0">
        <span class="lr-num"><span class="n">${i + 1}</span><span class="eq"><i></i><i></i><i></i></span>${icon('play', 14)}</span>
        <img class="lr-art" loading="lazy" alt="" src="${esc(t.cover || FALLBACK_ART)}">
        <span class="lr-text"><span class="lr-title">${esc(t.title)}${t.video ? ` <span class="lr-tag">${icon('video', 11)}</span>` : ''}</span><span class="lr-artist muted">${esc(t.artist)}</span></span>
        <span class="lr-album muted">${esc(t.album)}</span>
        <span class="lr-dur muted">${fmt(t.duration)}</span>
        <button class="icon-btn small lr-more" title="More">${icon('ellipsis', 16)}</button>
      </div>`).join('');
    list.classList.toggle('playing', !media.paused);
  }

  // ---------- playback ----------
  function buildQueue(startId) {
    const ids = sorted().map((t) => t.id);
    if (shuffle) {
      for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      if (startId) { ids.splice(ids.indexOf(startId), 1); ids.unshift(startId); }
    }
    queue = ids;
    qi = startId ? queue.indexOf(startId) : 0;
  }

  function load(index, autoplay = true) {
    if (index < 0 || index >= queue.length) return;
    qi = index;
    const t = current();
    if (!t) return;
    media.src = t.url;
    $('#lib-video-box', root).hidden = !t.video;
    if (autoplay) media.play().catch((e) => toast(`Can’t play this file: ${e.message}`, 'error'));
    paintTrack();
    render();
    report(true);
  }

  function playId(id) { buildQueue(id); load(qi); }

  function next(auto = false) {
    if (!queue.length) return;
    if (auto && repeat === 'one') { media.currentTime = 0; media.play(); return; }
    if (qi + 1 < queue.length) load(qi + 1);
    else if (repeat === 'all' || !auto) { if (shuffle) buildQueue(null); load(0, repeat === 'all' || !auto); }
    else { media.pause(); media.currentTime = 0; }
  }
  function prev() {
    if (media.currentTime > 3 || qi <= 0) { media.currentTime = 0; return; }
    load(qi - 1);
  }
  function playPause() {
    if (!current()) { if (tracks.length) { buildQueue(null); load(0); } return; }
    if (media.paused) media.play(); else media.pause();
  }

  function paintTrack() {
    const t = current();
    $('#lp-art', root).src = t?.cover || FALLBACK_ART;
    $('#lp-title', root).textContent = t ? t.title : 'Nothing playing';
    $('#lp-artist', root).textContent = t ? [t.artist, t.album].filter(Boolean).join(' · ') : '';
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = t ? new MediaMetadata({
        title: t.title, artist: t.artist, album: t.album,
        artwork: t.cover ? [{ src: t.cover, sizes: '400x400', type: 'image/jpeg' }] : []
      }) : null;
    }
  }

  function paintButtons() {
    $('#lp-play', root).innerHTML = icon(media.paused ? 'play' : 'pause', 20);
    $('#lp-play', root).title = media.paused ? 'Play' : 'Pause';
    $('#lp-shuffle', root).classList.toggle('on', shuffle);
    $('#lp-repeat', root).classList.toggle('on', repeat !== 'off');
    $('#lp-repeat', root).innerHTML = icon(repeat === 'one' ? 'repeat-1' : 'repeat', 16);
    $('#lp-repeat', root).title = { off: 'Repeat: off', all: 'Repeat: all', one: 'Repeat: this song' }[repeat];
    $('#lp-mute', root).innerHTML = icon(media.muted || media.volume === 0 ? 'volume-x' : 'volume-2', 16);
    const vol = $('#lp-vol', root);
    vol.value = String(Math.round((media.muted ? 0 : media.volume) * 100));
    vol.style.setProperty('--fill', `${vol.value}%`);
    list.classList.toggle('playing', !media.paused);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = current() ? (media.paused ? 'paused' : 'playing') : 'none';
  }

  // Smooth seek bar, painted every frame while playing.
  function paintTime() {
    const d = media.duration || current()?.duration || 0;
    const p = media.currentTime || 0;
    $('#lp-pos', root).textContent = fmt(p);
    $('#lp-dur', root).textContent = fmt(d);
    if (!seeking) {
      const s = $('#lp-seek', root);
      s.value = String(d ? Math.round((p / d) * 1000) : 0);
      s.style.setProperty('--fill', `${d ? (p / d) * 100 : 0}%`);
    }
  }
  (function loop() { if (!media.paused) paintTime(); requestAnimationFrame(loop); })();

  // Tell the main process, so the tray, mini player, taskbar and title show this song.
  let lastReport = 0;
  function report(force = false) {
    const t = current();
    if (!t) return;
    const now = Date.now();
    if (!force && now - lastReport < 900) return;
    lastReport = now;
    api.invoke('lib:state', {
      videoId: `local:${t.id}`, title: t.title, artist: t.artist, album: t.album, art: t.cover || '',
      isPlaying: !media.paused, position: media.currentTime || 0, duration: media.duration || t.duration || 0,
      volume: Math.round(media.volume * 100), likeStatus: 'INDIFFERENT', url: ''
    }).catch(() => {});
  }

  media.addEventListener('play', () => { paintButtons(); report(true); });
  media.addEventListener('pause', () => { paintButtons(); paintTime(); report(true); });
  media.addEventListener('timeupdate', () => { report(); if (media.paused) paintTime(); });
  media.addEventListener('loadedmetadata', () => { paintTime(); report(true); });
  media.addEventListener('volumechange', () => { paintButtons(); persist(); report(true); });
  media.addEventListener('ended', () => next(true));
  media.addEventListener('error', () => {
    const t = current();
    if (t) toast(`Can’t play “${t.title}”. The file may have been moved or deleted.`, 'error');
  });

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => media.play());
    ms.setActionHandler('pause', () => media.pause());
    ms.setActionHandler('nexttrack', () => next());
    ms.setActionHandler('previoustrack', () => prev());
    ms.setActionHandler('seekto', (d) => { if (Number.isFinite(d.seekTime)) media.currentTime = d.seekTime; });
  }

  // Commands from the tray, mini player, taskbar, media keys and shortcuts while this is the active player.
  api.on('lib:command', ({ cmd, value }) => {
    switch (cmd) {
      case 'playPause': playPause(); break;
      case 'play': if (media.paused) playPause(); break;
      case 'pause': media.pause(); break;
      case 'next': next(); break;
      case 'previous': prev(); break;
      case 'seek': if (Number.isFinite(Number(value))) media.currentTime = Math.max(0, Number(value)); break;
      case 'volumeUp': media.muted = false; media.volume = Math.min(1, media.volume + 0.05); break;
      case 'volumeDown': media.volume = Math.max(0, media.volume - 0.05); break;
      case 'setVolume': media.muted = false; media.volume = Math.max(0, Math.min(100, Number(value) || 0)) / 100; break;
      case 'shuffle': toggleShuffle(); break;
      case 'repeat': cycleRepeat(); break;
      default: break; // like/dislike: not available for local files
    }
  });

  function toggleShuffle() {
    shuffle = !shuffle;
    const id = queue[qi];
    if (queue.length) { buildQueue(id || null); if (!id) qi = -1; }
    paintButtons(); persist();
  }
  function cycleRepeat() {
    repeat = { off: 'all', all: 'one', one: 'off' }[repeat];
    paintButtons(); persist();
  }

  // ---------- UI events ----------
  list.addEventListener('click', (e) => {
    const row = e.target.closest('.lib-row');
    if (!row) return;
    if (e.target.closest('.lr-more')) { showMenu(row.dataset.id, e.target.closest('.lr-more')); return; }
    const cur = current();
    if (cur && cur.id === row.dataset.id) playPause(); else playId(row.dataset.id);
  });
  list.addEventListener('keydown', (e) => {
    const row = e.target.closest('.lib-row');
    if (row && e.key === 'Enter') playId(row.dataset.id);
  });
  list.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.lib-row');
    if (!row) return;
    e.preventDefault();
    showMenu(row.dataset.id, null, e.clientX, e.clientY);
  });

  const menu = $('#lib-menu', root);
  function showMenu(id, anchor, x, y) {
    const t = byId(id);
    if (!t) return;
    menu.innerHTML = `
      <button data-act="play">${icon('play', 14)}Play</button>
      <button data-act="next">${icon('list-plus', 14)}Play next</button>
      <button data-act="reveal">${icon('folder-open', 14)}Show in folder</button>
      <hr>
      <button data-act="delete" class="danger">${icon('trash-2', 14)}Delete file</button>`;
    menu.hidden = false;
    const r = anchor ? anchor.getBoundingClientRect() : { left: x, bottom: y, right: x };
    const mw = menu.offsetWidth; const mh = menu.offsetHeight;
    menu.style.left = `${Math.min(window.innerWidth - mw - 8, anchor ? r.right - mw : r.left)}px`;
    menu.style.top = `${Math.min(window.innerHeight - mh - 8, r.bottom + 4)}px`;
    menu.onclick = async (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (!act) return;
      menu.hidden = true;
      if (act === 'play') playId(id);
      else if (act === 'next') {
        if (!current()) { playId(id); return; }
        const at = queue.indexOf(id);
        if (at > -1) { queue.splice(at, 1); if (at < qi) qi--; }
        queue.splice(qi + 1, 0, id);
        toast(`“${t.title}” plays next`);
      } else if (act === 'reveal') api.invoke('lib:reveal', id);
      else if (act === 'delete') {
        if (!confirm(`Delete “${t.title}” from your computer?\n\n${t.path}`)) return;
        if (current()?.id === id) { media.pause(); media.removeAttribute('src'); media.load(); }
        try { await api.invoke('lib:remove', id, true); toast('File deleted'); } catch (err) { toast(err.message, 'error'); }
      }
    };
  }
  document.addEventListener('mousedown', (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { menu.hidden = true; e.preventDefault(); } });

  $('#lp-play', root).addEventListener('click', playPause);
  $('#lp-next', root).addEventListener('click', () => next());
  $('#lp-prev', root).addEventListener('click', prev);
  $('#lp-shuffle', root).addEventListener('click', toggleShuffle);
  $('#lp-repeat', root).addEventListener('click', cycleRepeat);
  $('#lp-mute', root).addEventListener('click', () => { media.muted = !media.muted; if (!media.muted && media.volume === 0) media.volume = 0.5; });
  $('#lp-vol', root).addEventListener('input', (e) => { media.muted = false; media.volume = Number(e.target.value) / 100; });
  const seek = $('#lp-seek', root);
  seek.addEventListener('input', () => {
    seeking = true;
    const d = media.duration || current()?.duration || 0;
    seek.style.setProperty('--fill', `${seek.value / 10}%`);
    $('#lp-pos', root).textContent = fmt((seek.value / 1000) * d);
  });
  seek.addEventListener('change', () => {
    const d = media.duration || 0;
    if (d) media.currentTime = (seek.value / 1000) * d;
    seeking = false;
    report(true);
  });
  $('#lib-shuffle-all', root).addEventListener('click', () => {
    shuffle = true; persist(); paintButtons();
    buildQueue(null); load(0);
  });
  $('#lib-sort', root).addEventListener('change', () => { persist(); render(); });
  $('#lib-rescan', root).addEventListener('click', async () => {
    const b = $('#lib-rescan', root);
    b.classList.add('spin');
    try { await api.invoke('lib:scan'); toast('Library up to date'); } finally { b.classList.remove('spin'); }
  });
  $('#lib-add-folder', root).addEventListener('click', () => api.invoke('lib:addFolder'));
  $('#lib-open-folder', root).addEventListener('click', () => api.invoke('dl:openFolder'));
  $('#lib-retry', root).addEventListener('click', () => { setOpen(false); api.invoke('nav', 'reload'); });

  function setTracks(list2) {
    tracks = list2 || [];
    // Drop queue entries whose files are gone.
    const keep = new Set(tracks.map((t) => t.id));
    const curId = queue[qi];
    queue = queue.filter((id) => keep.has(id));
    qi = curId ? queue.indexOf(curId) : -1;
    render();
    onTracks?.(tracks.length);
  }
  api.on('lib:changed', setTracks);
  api.on('lib:progress', ({ done, total }) => { $('#lib-sub', root).textContent = `Scanning… ${done} of ${total}`; });
  api.invoke('lib:list').then(setTracks);

  // ---------- open / close ----------
  function setOpen(on, { offline = false } = {}) {
    open = !!on;
    root.hidden = !open;
    $('#lib-offline', root).hidden = !offline;
    onOpenChange(open);
    if (open) {
      searchInput.placeholder = 'Search your library';
      searchInput.value = filter;
      render();
    } else {
      searchInput.placeholder = 'Search songs, albums, artists, podcasts';
      searchInput.value = '';
    }
  }
  // The title bar search filters the library while it's open.
  searchInput.addEventListener('input', () => { if (open) { filter = searchInput.value.trim(); render(); } });

  paintButtons();
  paintTrack();
  persist();

  return {
    isOpen: () => open,
    setOpen,
    toggle: () => setOpen(!open),
    count: () => tracks.length,
    isPlaying: () => !media.paused
  };
}
