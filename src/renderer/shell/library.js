// Library: downloaded songs (played from disk, no network needed) and Aurora playlists
// (saved on this PC; they can hold downloaded songs and YouTube Music songs).
import { icon } from '../shared/icons.js';
import { api, state, esc, toast, on } from './lib.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fmt = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec % 60); const m = Math.floor(sec / 60) % 60; const h = Math.floor(sec / 3600);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const FALLBACK_ART = '../../../assets/icons/icon.png';
/** Bigger YouTube Music thumbnails, and YouTube's own thumbnail when a song has none. */
function ytArt(art, videoId) {
  if (art) return art.replace(/=w\d+-h\d+(-[a-z0-9-]+)?$/i, '=w226-h226-l90-rj').replace(/\/(default|mqdefault)\.jpg/, '/hqdefault.jpg');
  return videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg` : '';
}

export function initLibrary(root, { onOpenChange, onTracks, searchInput }) {
  root.innerHTML = `
    <div class="lib-main">
      <div class="lib-head">
        <div class="lib-title">
          <div class="lib-tabs" role="tablist">
            <button data-view="songs" class="on">Downloaded songs</button>
            <button data-view="playlists">Playlists</button>
          </div>
          <p class="muted" id="lib-sub"></p>
        </div>
        <div class="lib-actions" data-for="songs">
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
        <div class="lib-actions" data-for="playlists" hidden>
          <button class="btn primary" id="pl-new">${icon('plus', 15)}<span>New playlist</span></button>
        </div>
        <div class="lib-actions" data-for="playlist" hidden>
          <button class="btn primary" id="pl-play">${icon('play', 15)}<span>Play</span></button>
          <button class="btn" id="pl-shuffle">${icon('shuffle', 15)}<span>Shuffle</span></button>
          <button class="icon-btn" id="pl-rename" title="Rename">${icon('pencil', 16)}</button>
          <button class="icon-btn" id="pl-delete" title="Delete playlist">${icon('trash-2', 16)}</button>
        </div>
      </div>
      <div class="lib-offline" id="lib-offline" hidden>
        ${icon('wifi-off', 16)}<span>You’re offline. Downloaded songs play; YouTube Music songs in playlists are skipped.</span>
        <button class="btn small" id="lib-retry">Try YouTube Music again</button>
      </div>

      <div class="lib-view" data-view="songs">
        <div class="lib-cols"><span>#</span><span></span><span>Title</span><span>Album</span><span>${icon('music', 13)}</span><span></span></div>
        <div class="lib-list" id="lib-list" role="list"></div>
        <div class="lib-empty" id="lib-empty" hidden>
          ${icon('library', 40)}
          <h2>No downloaded songs yet</h2>
          <p class="muted">Songs you download with Aurora show up here and play without an internet connection.</p>
        </div>
      </div>

      <div class="lib-view" data-view="playlists" hidden>
        <div class="pl-grid" id="pl-grid"></div>
        <div class="lib-empty" id="pl-empty" hidden>
          ${icon('list-music', 40)}
          <h2>No playlists yet</h2>
          <p class="muted">Make playlists without a Google account. Add songs with the <b>+</b> button in YouTube Music’s player bar,
            <b>Add to Aurora playlist…</b> in any song’s ⋮ menu, or a downloaded song’s menu here.</p>
          <button class="btn primary" id="pl-new-empty">${icon('plus', 15)}<span>New playlist</span></button>
        </div>
      </div>

      <div class="lib-view" data-view="playlist" hidden>
        <button class="btn ghost small pl-back" id="pl-back">${icon('chevron-left', 14)}<span>All playlists</span></button>
        <div class="lib-cols pl-cols"><span>#</span><span></span><span>Title</span><span>Source</span><span>${icon('music', 13)}</span><span></span></div>
        <div class="lib-list" id="pl-list" role="list"></div>
        <div class="lib-empty" id="pl-detail-empty" hidden>
          ${icon('list-plus', 36)}
          <h2>This playlist is empty</h2>
          <p class="muted">Use <b>+</b> in YouTube Music’s player bar or <b>Add to Aurora playlist…</b> in a song’s ⋮ menu.
            Downloaded songs: open their menu in <b>Downloaded songs</b>.</p>
        </div>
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
        <span class="lp-from muted" id="lp-from"></span>
        <button class="icon-btn" id="lp-add" title="Add to playlist">${icon('list-plus', 16)}</button>
        <button class="icon-btn" id="lp-mute" title="Mute">${icon('volume-2', 16)}</button>
        <input type="range" id="lp-vol" min="0" max="100" value="100">
      </div>
    </footer>
    <div class="lib-menu" id="lib-menu" hidden></div>
    <div class="lib-dialog" id="lib-dialog" hidden>
      <form class="lib-dialog-card">
        <h3 id="dlg-title"></h3>
        <input class="input" id="dlg-input" maxlength="100" spellcheck="false">
        <div class="lib-dialog-btns"><button type="button" class="btn" id="dlg-cancel">Cancel</button><button class="btn primary" id="dlg-ok">Save</button></div>
      </form>
    </div>`;

  const media = $('#lib-media', root);
  const songList = $('#lib-list', root);
  let tracks = [];
  let playlists = [];
  let open = false;
  let view = 'songs';
  let openPl = null; // playlist id shown in the detail view
  let filter = '';
  // The play queue. Entries: { kind: 'local', id } or { kind: 'yt', videoId, title, artist, album, art, duration }.
  let queue = [];
  let qi = -1;
  let from = null; // { type: 'songs' } or { type: 'playlist', id, name }
  let shuffle = false;
  let repeat = 'off'; // off | all | one
  let seeking = false;
  // YouTube Music songs from a playlist play in YouTube Music's own player (hidden while the Library is open).
  const yt = { expect: '', seen: false, lastAdvance: 0 };
  const saved = JSON.parse(localStorage.getItem('aurora.lib') || '{}');
  media.volume = Number.isFinite(saved.volume) ? saved.volume : 1;
  shuffle = !!saved.shuffle;
  repeat = saved.repeat || 'off';
  $('#lib-sort', root).value = saved.sort || 'added';
  const persist = () => localStorage.setItem('aurora.lib', JSON.stringify({ volume: media.volume, shuffle, repeat, sort: $('#lib-sort', root).value }));

  const byId = (id) => tracks.find((t) => t.id === id);
  // A song without its own art borrows the art of another song from the same album.
  let albumArt = new Map();
  const albumKey = (t) => `${(t.album || '').toLowerCase()}\u0000${(t.artist || '').toLowerCase()}`;
  const coverOf = (t) => (t ? t.cover || (t.album ? albumArt.get(albumKey(t)) : '') || '' : '');
  const plById = (id) => playlists.find((p) => p.id === id);
  const entry = () => queue[qi] || null;
  const isYt = () => entry()?.kind === 'yt';
  const offline = () => !!state.navError;
  /** Display info for a queue entry or playlist item. */
  function info(e) {
    if (!e) return null;
    if (e.kind === 'yt') return { ...e, cover: e.art };
    const t = byId(e.id || e.libId);
    return t ? { ...t, kind: 'local' } : null;
  }
  const current = () => info(entry());
  const sameEntry = (a, b) => a && b && a.kind === b.kind && (a.kind === 'yt' ? a.videoId === b.videoId : a.id === b.id);

  // ---------- songs view ----------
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

  const rowNum = (i) => `<span class="lr-num"><span class="n">${i + 1}</span><span class="eq"><i></i><i></i><i></i></span>${icon('play', 14)}</span>`;

  function renderSongs() {
    const arr = sorted();
    const total = tracks.reduce((s, t) => s + (t.duration || 0), 0);
    if (view === 'songs') {
      $('#lib-sub', root).textContent = tracks.length
        ? `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'} · ${fmt(total)}${filter ? ` · ${arr.length} shown` : ''} · play offline`
        : '';
    }
    $('#lib-empty', root).hidden = tracks.length > 0;
    $('.lib-view[data-view="songs"] .lib-cols', root).hidden = tracks.length === 0;
    $('#lib-shuffle-all', root).disabled = tracks.length === 0;
    const e = entry();
    songList.innerHTML = arr.map((t, i) => `
      <div class="lib-row${e?.kind === 'local' && e.id === t.id ? ' current' : ''}" role="listitem" data-id="${esc(t.id)}" tabindex="0">
        ${rowNum(i)}
        <img class="lr-art" loading="lazy" alt="" src="${esc(coverOf(t) || FALLBACK_ART)}">
        <span class="lr-text"><span class="lr-title">${esc(t.title)}${t.video ? ` <span class="lr-tag">${icon('video', 11)}</span>` : ''}</span><span class="lr-artist muted">${esc(t.artist)}${t.album ? `<span class="lr-alb-inline"> · ${esc(t.album)}</span>` : ''}</span></span>
        <span class="lr-album muted">${esc(t.album)}</span>
        <span class="lr-dur muted">${fmt(t.duration)}</span>
        <button class="icon-btn small lr-more" title="More">${icon('ellipsis', 16)}</button>
      </div>`).join('');
    paintPlayingClass();
  }

  // ---------- playlists views ----------
  function mosaic(pl) {
    const arts = [];
    for (const it of pl.items) {
      const a = it.kind === 'local' ? (coverOf(byId(it.libId)) || it.art) : ytArt(it.art, it.videoId);
      if (a && !arts.includes(a)) arts.push(a);
      if (arts.length === 4) break;
    }
    if (!arts.length) return `<div class="pl-cover empty">${icon('list-music', 34)}</div>`;
    if (arts.length < 4) return `<div class="pl-cover"><img alt="" src="${esc(arts[0])}"></div>`;
    return `<div class="pl-cover quad">${arts.map((a) => `<img alt="" src="${esc(a)}">`).join('')}</div>`;
  }

  function renderPlaylists() {
    const q = filter.toLowerCase();
    const list = playlists.filter((p) => !q || p.name.toLowerCase().includes(q) || p.items.some((i) => `${i.title} ${i.artist}`.toLowerCase().includes(q)));
    if (view === 'playlists') $('#lib-sub', root).textContent = playlists.length ? `${playlists.length} ${playlists.length === 1 ? 'playlist' : 'playlists'} · saved on this PC` : '';
    $('#pl-empty', root).hidden = playlists.length > 0;
    $('#pl-grid', root).innerHTML = list.map((p) => `
      <div class="pl-card${from?.type === 'playlist' && from.id === p.id ? ' current' : ''}" data-pl="${esc(p.id)}" tabindex="0">
        ${mosaic(p)}
        <button class="pl-card-play" title="Play">${icon('play', 18)}</button>
        <div class="pl-card-name">${esc(p.name)}</div>
        <div class="pl-card-meta muted">${p.items.length} ${p.items.length === 1 ? 'song' : 'songs'}</div>
      </div>`).join('');
  }

  function renderPlaylist() {
    const pl = plById(openPl);
    if (!pl) { if (view === 'playlist') setView('playlists'); return; }
    const total = pl.items.reduce((s, it) => s + ((it.kind === 'local' ? byId(it.libId)?.duration : it.duration) || 0), 0);
    const local = pl.items.filter((i) => i.kind === 'local').length;
    if (view === 'playlist') {
      $('#lib-sub', root).innerHTML = `<b class="pl-name">${esc(pl.name)}</b> · ${pl.items.length} ${pl.items.length === 1 ? 'song' : 'songs'}${total ? ` · ${fmt(total)}` : ''}${local ? ` · ${local} downloaded` : ''}`;
    }
    $('#pl-detail-empty', root).hidden = pl.items.length > 0;
    $('.pl-cols', root).hidden = pl.items.length === 0;
    $('#pl-play', root).disabled = $('#pl-shuffle', root).disabled = pl.items.length === 0;
    const e = entry();
    const q = filter.toLowerCase();
    $('#pl-list', root).innerHTML = pl.items.map((it, i) => {
      const d = it.kind === 'local' ? byId(it.libId) : it;
      const missing = it.kind === 'local' && !d;
      const shown = d || it;
      if (q && !`${shown.title} ${shown.artist}`.toLowerCase().includes(q)) return '';
      const isCur = from?.type === 'playlist' && from.id === pl.id && e && (it.kind === 'yt' ? e.kind === 'yt' && e.videoId === it.videoId : e.kind === 'local' && e.id === it.libId);
      return `
      <div class="lib-row${isCur ? ' current' : ''}${missing ? ' missing' : ''}" role="listitem" data-key="${esc(it.key)}" data-i="${i}" tabindex="0" draggable="true">
        ${rowNum(i)}
        <img class="lr-art" loading="lazy" alt="" src="${esc((it.kind === 'local' ? coverOf(d) : ytArt(it.art, it.videoId)) || FALLBACK_ART)}">
        <span class="lr-text"><span class="lr-title">${esc(shown.title)}</span><span class="lr-artist muted">${esc(missing ? 'File not found' : shown.artist)}</span></span>
        <span class="lr-album muted">${it.kind === 'local' ? `<span class="src-tag dl">${icon('download', 11)}Downloaded</span>` : `<span class="src-tag">${icon('music', 11)}YouTube Music</span>`}</span>
        <span class="lr-dur muted">${shown.duration ? fmt(shown.duration) : ''}</span>
        <button class="icon-btn small lr-more" title="Remove from playlist">${icon('x', 15)}</button>
      </div>`;
    }).join('');
    paintPlayingClass();
  }

  function render() {
    if (view === 'songs') renderSongs();
    else if (view === 'playlists') renderPlaylists();
    else renderPlaylist();
  }

  function setView(v, plId) {
    view = v;
    if (plId) openPl = plId;
    for (const b of $$('.lib-tabs button', root)) b.classList.toggle('on', b.dataset.view === v || (v === 'playlist' && b.dataset.view === 'playlists'));
    for (const el of $$('.lib-view', root)) el.hidden = el.dataset.view !== v;
    for (const el of $$('.lib-actions', root)) el.hidden = el.dataset.for !== v;
    render();
  }
  for (const b of $$('.lib-tabs button', root)) b.addEventListener('click', () => setView(b.dataset.view));

  // ---------- playback ----------
  function shuffled(arr, first) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (first) { const k = a.findIndex((x) => sameEntry(x, first)); if (k > 0) a.unshift(a.splice(k, 1)[0]); }
    return a;
  }

  /** Play a list of entries, starting at `start` (an entry) or the first one. */
  function playEntries(entries, start, src) {
    const list = entries.filter((e) => e.kind === 'yt' || byId(e.id));
    if (!list.length) { toast('Nothing to play here.'); return; }
    from = src;
    queue = shuffle ? shuffled(list, start) : list;
    const k = start ? queue.findIndex((x) => sameEntry(x, start)) : 0;
    load(Math.max(0, k));
  }

  const songEntries = () => sorted().map((t) => ({ kind: 'local', id: t.id }));
  function plEntries(pl) {
    return pl.items.map((it) => (it.kind === 'local' ? { kind: 'local', id: it.libId } : { kind: 'yt', videoId: it.videoId, title: it.title, artist: it.artist, album: it.album, art: it.art, duration: it.duration }));
  }
  function playPlaylist(id, startKey, forceShuffle) {
    const pl = plById(id);
    if (!pl) return;
    if (forceShuffle !== undefined) { shuffle = forceShuffle; persist(); paintButtons(); }
    const start = startKey ? plEntries(pl)[pl.items.findIndex((i) => i.key === startKey)] : null;
    playEntries(plEntries(pl), start, { type: 'playlist', id: pl.id, name: pl.name });
  }

  let skipGuard = 0;
  function load(index, autoplay = true) {
    if (index < 0 || index >= queue.length) return;
    qi = index;
    const e = entry();
    if (e.kind === 'yt') {
      if (offline()) {
        // Can't stream: try the next song, but don't loop forever over a list of only streamed songs.
        if (++skipGuard > queue.length) { skipGuard = 0; toast('You’re offline: this playlist has no downloaded songs to play.', 'warn'); stopAll(); return; }
        return next(true, true);
      }
      skipGuard = 0;
      media.pause();
      $('#lib-video-box', root).hidden = true;
      yt.expect = e.videoId; yt.seen = false; yt.lastAdvance = Date.now();
      api.invoke('pl:session', true);
      api.invoke('pl:playYt', e.videoId);
    } else {
      const t = byId(e.id);
      if (!t) return next(true, true);
      skipGuard = 0;
      endYtSession();
      media.src = t.url;
      $('#lib-video-box', root).hidden = !t.video;
      if (autoplay) media.play().catch((err) => toast(`Can’t play this file: ${err.message}`, 'error'));
      report(true);
    }
    paintTrack();
    paintButtons();
    render();
  }

  function endYtSession() {
    if (!yt.expect) return;
    yt.expect = ''; yt.seen = false;
    api.invoke('pl:session', false);
  }
  function stopAll() {
    media.pause();
    endYtSession();
    queue = []; qi = -1; from = null;
    api.invoke('lib:release');
    paintTrack(); paintButtons(); render();
  }

  function next(auto = false, skipping = false) {
    if (!queue.length) return;
    if (auto && !skipping && repeat === 'one') {
      if (isYt()) load(qi); else { media.currentTime = 0; media.play(); }
      return;
    }
    if (qi + 1 < queue.length) load(qi + 1);
    else if (repeat === 'all' || !auto) { if (shuffle) queue = shuffled(queue); load(0); }
    else if (isYt()) { endYtSession(); paintButtons(); }
    else { media.pause(); media.currentTime = 0; }
  }
  function prev() {
    if (isYt()) {
      if ((state.player.position || 0) > 3 || qi <= 0) api.invoke('player:command', 'seek', 0); else load(qi - 1);
      return;
    }
    if (media.currentTime > 3 || qi <= 0) { media.currentTime = 0; return; }
    load(qi - 1);
  }
  function playPause() {
    if (!entry()) { if (tracks.length) playEntries(songEntries(), null, { type: 'songs' }); return; }
    if (isYt()) { api.invoke('player:command', 'playPause'); return; }
    if (media.paused) media.play(); else media.pause();
  }

  // YouTube Music tells us when a playlist song ends or its own next/previous is clicked.
  api.on('pl:ytEvent', ({ type }) => {
    if (!isYt()) return;
    yt.lastAdvance = Date.now();
    if (type === 'ended') next(true);
    else if (type === 'next') next();
    else if (type === 'prev') prev();
  });
  // If something else starts playing in YouTube Music (you picked another song there), the playlist stops.
  on('player', (p) => {
    if (isYt()) {
      if (p.videoId === yt.expect) yt.seen = true;
      else if (yt.seen && p.source !== 'local' && p.videoId && Date.now() - yt.lastAdvance > 4000) {
        endYtSession();
        queue = []; qi = -1; from = null;
        paintTrack(); render();
      }
      paintButtons(); paintTime();
    }
  });

  function paintTrack() {
    const t = current();
    $('#lp-art', root).src = (t && (t.kind === 'yt' ? ytArt(t.art, t.videoId) : coverOf(t))) || FALLBACK_ART;
    $('#lp-title', root).textContent = t ? t.title : 'Nothing playing';
    $('#lp-artist', root).textContent = t ? [t.artist, t.album].filter(Boolean).join(' · ') : '';
    $('#lp-from', root).textContent = from?.type === 'playlist' ? from.name : '';
    $('#lp-add', root).disabled = !t;
    if ('mediaSession' in navigator && !isYt()) {
      navigator.mediaSession.metadata = t ? new MediaMetadata({
        title: t.title, artist: t.artist, album: t.album,
        artwork: t.cover ? [{ src: t.cover, sizes: '400x400', type: 'image/jpeg' }] : []
      }) : null;
    }
  }

  const playing = () => (isYt() ? !!state.player.isPlaying && state.player.videoId === yt.expect : !media.paused);
  function paintPlayingClass() {
    for (const l of $$('.lib-list', root)) l.classList.toggle('playing', playing());
  }
  function paintButtons() {
    const p = playing();
    $('#lp-play', root).innerHTML = icon(p ? 'pause' : 'play', 20);
    $('#lp-play', root).title = p ? 'Pause' : 'Play';
    $('#lp-shuffle', root).classList.toggle('on', shuffle);
    $('#lp-repeat', root).classList.toggle('on', repeat !== 'off');
    $('#lp-repeat', root).innerHTML = icon(repeat === 'one' ? 'repeat-1' : 'repeat', 16);
    $('#lp-repeat', root).title = { off: 'Repeat: off', all: 'Repeat: all', one: 'Repeat: this song' }[repeat];
    $('#lp-mute', root).innerHTML = icon(media.muted || media.volume === 0 ? 'volume-x' : 'volume-2', 16);
    const vol = $('#lp-vol', root);
    vol.value = String(Math.round((media.muted ? 0 : media.volume) * 100));
    vol.style.setProperty('--fill', `${vol.value}%`);
    // Volume here is the Library player's; YouTube Music songs use YouTube Music's volume.
    $('#lp-mute', root).disabled = vol.disabled = isYt();
    paintPlayingClass();
    if ('mediaSession' in navigator && !isYt()) navigator.mediaSession.playbackState = entry() ? (media.paused ? 'paused' : 'playing') : 'none';
  }

  // Smooth seek bar, painted every frame while playing.
  function times() {
    if (isYt()) {
      const p = state.player;
      if (p.videoId !== yt.expect) return { pos: 0, dur: entry()?.duration || 0 };
      // Player state arrives about once a second; fill in between.
      const pos = (p.position || 0) + (p.isPlaying ? (performance.now() - ytStamp) / 1000 : 0);
      return { pos: Math.min(pos, p.duration || pos), dur: p.duration || 0 };
    }
    return { pos: media.currentTime || 0, dur: media.duration || current()?.duration || 0 };
  }
  let ytStamp = performance.now();
  on('player', () => { ytStamp = performance.now(); });
  function paintTime() {
    const { pos, dur } = times();
    $('#lp-pos', root).textContent = fmt(pos);
    $('#lp-dur', root).textContent = fmt(dur);
    if (!seeking) {
      const s = $('#lp-seek', root);
      s.value = String(dur ? Math.round((pos / dur) * 1000) : 0);
      s.style.setProperty('--fill', `${dur ? (pos / dur) * 100 : 0}%`);
    }
  }
  let ticking = false;
  function loop() {
    if (!open || !playing()) { ticking = false; return; }
    paintTime();
    requestAnimationFrame(loop);
  }
  function kick() { if (!ticking) { ticking = true; requestAnimationFrame(loop); } }
  on('player', kick);

  // Tell the main process, so the tray, mini player, taskbar and title show this song.
  let lastReport = 0;
  function report(force = false) {
    const e = entry();
    if (!e || e.kind !== 'local') return;
    const t = byId(e.id);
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
  media.addEventListener('playing', kick);
  media.addEventListener('error', () => {
    const t = current();
    if (t && !isYt() && media.getAttribute('src')) toast(`Can’t play “${t.title}”. The file may have been moved or deleted.`, 'error');
  });

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => media.play());
    ms.setActionHandler('pause', () => media.pause());
    ms.setActionHandler('nexttrack', () => next());
    ms.setActionHandler('previoustrack', () => prev());
    ms.setActionHandler('seekto', (d) => { if (Number.isFinite(d.seekTime)) media.currentTime = d.seekTime; });
  }

  // Commands from the tray, mini player, taskbar, media keys and shortcuts while this player is in charge.
  api.on('lib:command', ({ cmd, value }) => {
    switch (cmd) {
      case 'playPause': playPause(); break;
      case 'play': if (!playing()) playPause(); break;
      case 'pause': if (isYt()) api.invoke('player:command', 'pause'); else media.pause(); break;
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
    const e = entry();
    if (queue.length && from) {
      const base = from.type === 'playlist' && plById(from.id) ? plEntries(plById(from.id)) : songEntries();
      queue = shuffle ? shuffled(base, e) : base;
      qi = e ? queue.findIndex((x) => sameEntry(x, e)) : -1;
    }
    paintButtons(); persist();
  }
  function cycleRepeat() {
    repeat = { off: 'all', all: 'one', one: 'off' }[repeat];
    paintButtons(); persist();
  }

  // ---------- dialogs & menus ----------
  function ask(title, value, okLabel = 'Save') {
    return new Promise((resolve) => {
      const dlg = $('#lib-dialog', root);
      const input = $('#dlg-input', root);
      $('#dlg-title', root).textContent = title;
      $('#dlg-ok', root).textContent = okLabel;
      input.value = value || '';
      dlg.hidden = false;
      setTimeout(() => { input.focus(); input.select(); });
      const done = (v) => { dlg.hidden = true; form.onsubmit = null; $('#dlg-cancel', root).onclick = null; resolve(v); };
      const form = $('form', dlg);
      form.onsubmit = (ev) => { ev.preventDefault(); done(input.value.trim() || null); };
      $('#dlg-cancel', root).onclick = () => done(null);
      dlg.onkeydown = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(null); } };
    });
  }

  // Native "Add to playlist" menu (main process). Coordinates are relative to the page area.
  function addToPlaylistMenu(songs, x, y) {
    const top = $('#stage').getBoundingClientRect().top;
    api.invoke('pl:menu', songs, x, y - top);
  }
  const asItem = (e) => {
    if (!e) return null;
    if (e.kind === 'yt') return { kind: 'yt', videoId: e.videoId, title: e.title, artist: e.artist, album: e.album, art: e.art, duration: e.duration };
    const t = byId(e.id);
    return t && { kind: 'local', libId: t.id, title: t.title, artist: t.artist, album: t.album, art: t.cover, duration: t.duration };
  };

  const menu = $('#lib-menu', root);
  function showSongMenu(id, anchor, x, y) {
    const t = byId(id);
    if (!t) return;
    menu.innerHTML = `
      <button data-act="play">${icon('play', 14)}Play</button>
      <button data-act="next">${icon('skip-forward', 14)}Play next</button>
      <button data-act="playlist">${icon('list-plus', 14)}Add to playlist…</button>
      <button data-act="reveal">${icon('folder-open', 14)}Show in folder</button>
      <hr>
      <button data-act="delete" class="danger">${icon('trash-2', 14)}Delete file</button>`;
    menu.hidden = false;
    const r = anchor ? anchor.getBoundingClientRect() : { left: x, bottom: y, right: x };
    const mw = menu.offsetWidth; const mh = menu.offsetHeight;
    const mx = Math.min(window.innerWidth - mw - 8, anchor ? r.right - mw : r.left);
    const my = Math.min(window.innerHeight - mh - 8, r.bottom + 4);
    menu.style.left = `${mx}px`;
    menu.style.top = `${my}px`;
    menu.onclick = async (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (!act) return;
      menu.hidden = true;
      if (act === 'play') playEntries(songEntries(), { kind: 'local', id }, { type: 'songs' });
      else if (act === 'next') {
        if (!entry()) { playEntries(songEntries(), { kind: 'local', id }, { type: 'songs' }); return; }
        const at = queue.findIndex((q) => q.kind === 'local' && q.id === id);
        if (at > -1) { queue.splice(at, 1); if (at < qi) qi--; }
        queue.splice(qi + 1, 0, { kind: 'local', id });
        toast(`“${t.title}” plays next`);
      } else if (act === 'playlist') addToPlaylistMenu([asItem({ kind: 'local', id })], mx, my);
      else if (act === 'reveal') api.invoke('lib:reveal', id);
      else if (act === 'delete') {
        if (!confirm(`Delete “${t.title}” from your computer?\n\n${t.path}`)) return;
        if (entry()?.kind === 'local' && entry().id === id) { media.pause(); media.removeAttribute('src'); media.load(); }
        try { await api.invoke('lib:remove', id, true); toast('File deleted'); } catch (err) { toast(err.message, 'error'); }
      }
    };
  }
  document.addEventListener('mousedown', (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { menu.hidden = true; e.preventDefault(); } });

  // ---------- songs view events ----------
  songList.addEventListener('click', (e) => {
    const row = e.target.closest('.lib-row');
    if (!row) return;
    if (e.target.closest('.lr-more')) { showSongMenu(row.dataset.id, e.target.closest('.lr-more')); return; }
    const cur = entry();
    if (cur?.kind === 'local' && cur.id === row.dataset.id) playPause();
    else playEntries(songEntries(), { kind: 'local', id: row.dataset.id }, { type: 'songs' });
  });
  songList.addEventListener('keydown', (e) => {
    const row = e.target.closest('.lib-row');
    if (row && e.key === 'Enter') playEntries(songEntries(), { kind: 'local', id: row.dataset.id }, { type: 'songs' });
  });
  songList.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.lib-row');
    if (!row) return;
    e.preventDefault();
    showSongMenu(row.dataset.id, null, e.clientX, e.clientY);
  });

  // ---------- playlists view events ----------
  async function newPlaylist() {
    const name = await ask('New playlist', '', 'Create');
    if (!name) return;
    const pl = await api.invoke('pl:create', name, []);
    setView('playlist', pl.id);
  }
  $('#pl-new', root).addEventListener('click', newPlaylist);
  $('#pl-new-empty', root).addEventListener('click', newPlaylist);
  $('#pl-grid', root).addEventListener('click', (e) => {
    const card = e.target.closest('.pl-card');
    if (!card) return;
    if (e.target.closest('.pl-card-play')) playPlaylist(card.dataset.pl);
    else setView('playlist', card.dataset.pl);
  });
  $('#pl-grid', root).addEventListener('keydown', (e) => {
    const card = e.target.closest('.pl-card');
    if (card && e.key === 'Enter') setView('playlist', card.dataset.pl);
  });
  $('#pl-back', root).addEventListener('click', () => setView('playlists'));
  $('#pl-play', root).addEventListener('click', () => playPlaylist(openPl, null, false));
  $('#pl-shuffle', root).addEventListener('click', () => playPlaylist(openPl, null, true));
  $('#pl-rename', root).addEventListener('click', async () => {
    const pl = plById(openPl);
    const name = pl && await ask('Rename playlist', pl.name);
    if (name) api.invoke('pl:rename', pl.id, name);
  });
  $('#pl-delete', root).addEventListener('click', async () => {
    const pl = plById(openPl);
    if (!pl || !confirm(`Delete the playlist “${pl.name}”?\n\nThe songs themselves (and downloaded files) are not deleted.`)) return;
    await api.invoke('pl:delete', pl.id);
    setView('playlists');
  });
  const plList = $('#pl-list', root);
  plList.addEventListener('click', (e) => {
    const row = e.target.closest('.lib-row');
    if (!row) return;
    if (e.target.closest('.lr-more')) { api.invoke('pl:removeItem', openPl, row.dataset.key); return; }
    if (row.classList.contains('missing')) { toast('This downloaded file was moved or deleted.', 'warn'); return; }
    const pl = plById(openPl);
    const it = pl?.items.find((i) => i.key === row.dataset.key);
    const cur = entry();
    if (it && cur && from?.id === openPl && (it.kind === 'yt' ? cur.videoId === it.videoId : cur.id === it.libId)) playPause();
    else playPlaylist(openPl, row.dataset.key);
  });
  plList.addEventListener('keydown', (e) => {
    const row = e.target.closest('.lib-row');
    if (row && e.key === 'Enter') playPlaylist(openPl, row.dataset.key);
    if (row && e.key === 'Delete') api.invoke('pl:removeItem', openPl, row.dataset.key);
  });
  // Drag to reorder.
  let dragFrom = -1;
  plList.addEventListener('dragstart', (e) => {
    const row = e.target.closest('.lib-row');
    if (!row) return;
    dragFrom = Number(row.dataset.i);
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/x-aurora-row', String(dragFrom));
  });
  plList.addEventListener('dragover', (e) => {
    if (dragFrom < 0) return;
    e.preventDefault();
    for (const r of $$('.drop-before, .drop-after', plList)) r.classList.remove('drop-before', 'drop-after');
    const row = e.target.closest('.lib-row');
    if (!row) return;
    const rect = row.getBoundingClientRect();
    row.classList.add(e.clientY < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after');
  });
  plList.addEventListener('drop', (e) => {
    e.preventDefault();
    const row = e.target.closest('.lib-row');
    if (row && dragFrom >= 0) {
      let to = Number(row.dataset.i) + (row.classList.contains('drop-after') ? 1 : 0);
      if (to > dragFrom) to--;
      if (to !== dragFrom) api.invoke('pl:move', openPl, dragFrom, to);
    }
  });
  plList.addEventListener('dragend', () => {
    dragFrom = -1;
    for (const r of $$('.dragging, .drop-before, .drop-after', plList)) r.classList.remove('dragging', 'drop-before', 'drop-after');
  });

  // ---------- player bar ----------
  $('#lp-play', root).addEventListener('click', playPause);
  $('#lp-next', root).addEventListener('click', () => next());
  $('#lp-prev', root).addEventListener('click', prev);
  $('#lp-shuffle', root).addEventListener('click', toggleShuffle);
  $('#lp-repeat', root).addEventListener('click', cycleRepeat);
  $('#lp-add', root).addEventListener('click', (e) => {
    const it = asItem(entry());
    if (!it) return;
    const r = e.currentTarget.getBoundingClientRect();
    addToPlaylistMenu([it], r.left, r.top);
  });
  $('#lp-mute', root).addEventListener('click', () => { media.muted = !media.muted; if (!media.muted && media.volume === 0) media.volume = 0.5; });
  $('#lp-vol', root).addEventListener('input', (e) => { media.muted = false; media.volume = Number(e.target.value) / 100; });
  const seek = $('#lp-seek', root);
  seek.addEventListener('input', () => {
    seeking = true;
    const { dur } = times();
    seek.style.setProperty('--fill', `${seek.value / 10}%`);
    $('#lp-pos', root).textContent = fmt((seek.value / 1000) * dur);
  });
  seek.addEventListener('change', () => {
    const { dur } = times();
    if (dur) {
      const t = (seek.value / 1000) * dur;
      if (isYt()) api.invoke('player:command', 'seek', t); else media.currentTime = t;
    }
    seeking = false;
    report(true);
  });
  $('#lib-shuffle-all', root).addEventListener('click', () => {
    shuffle = true; persist(); paintButtons();
    playEntries(songEntries(), null, { type: 'songs' });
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

  // ---------- data ----------
  function setTracks(list) {
    tracks = list || [];
    albumArt = new Map();
    for (const t of tracks) if (t.cover && t.album && !albumArt.has(albumKey(t))) albumArt.set(albumKey(t), t.cover);
    // Drop queued downloaded songs whose files are gone.
    const keep = new Set(tracks.map((t) => t.id));
    const cur = entry();
    queue = queue.filter((e) => e.kind === 'yt' || keep.has(e.id));
    qi = cur ? queue.findIndex((x) => sameEntry(x, cur)) : -1;
    render();
    onTracks?.(tracks.length);
  }
  api.on('lib:changed', setTracks);
  api.on('lib:progress', ({ done, total }) => { if (view === 'songs') $('#lib-sub', root).textContent = `Scanning… ${done} of ${total}`; });
  api.invoke('lib:list').then(setTracks);
  function setPlaylists(list) {
    playlists = list || [];
    if (from?.type === 'playlist') { const pl = plById(from.id); if (pl) from.name = pl.name; }
    render();
    paintTrack();
  }
  api.on('pl:changed', setPlaylists);
  api.invoke('pl:list').then(setPlaylists);

  // ---------- open / close ----------
  function setOpen(on2, { offline: off = false, view: v } = {}) {
    open = !!on2;
    root.hidden = !open;
    $('#lib-offline', root).hidden = !off;
    onOpenChange(open);
    if (open) kick();
    if (open) {
      if (v) setView(v);
      searchInput.placeholder = 'Filter library · Enter searches YouTube Music';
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
  paintTime();
  persist();

  return {
    isOpen: () => open,
    setOpen,
    toggle: () => setOpen(!open),
    count: () => tracks.length,
    isPlaying: playing
  };
}
