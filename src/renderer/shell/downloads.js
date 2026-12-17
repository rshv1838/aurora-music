import { icon } from '../shared/icons.js';
import { api, state, emit, on, esc, setSetting, toast, formatOptions, bytes } from './lib.js';

const ACTIVE = ['queued', 'starting', 'downloading', 'processing'];
const KIND_LABEL = { track: '', album: 'ALBUM', playlist: 'LIST', artist: 'ARTIST' };

export function initDownloads(root) {
  root.innerHTML = `
    <div id="dl-tools"></div>
    <div class="section-title"><span>Quick download</span></div>
    <div class="card stack">
      <select class="select" id="dl-format" title="Default format"></select>
      <div class="tiny muted" id="dl-format-hint"></div>
      <div class="dl-quick">
        <button class="btn primary" data-act="current">${icon('music', 15)} Current song</button>
        <button class="btn" data-act="page" id="dl-page-btn">${icon('list-music', 15)} <span>This page</span></button>
      </div>
      <form class="hstack" id="dl-url-form">
        <input class="input grow" id="dl-url" placeholder="Paste a song, album or playlist link…" spellcheck="false" autocomplete="off">
        <button class="btn" type="submit" title="Download link">${icon('download', 15)}</button>
      </form>
    </div>
    <div class="section-title">
      <span>Queue &amp; history</span>
      <span class="hstack">
        <button class="btn ghost small" data-act="folder">${icon('folder-open', 13)} Folder</button>
        <button class="btn ghost small" data-act="clear">${icon('trash-2', 13)} Clear done</button>
      </span>
    </div>
    <div id="dl-list"></div>`;

  const $ = (s) => root.querySelector(s);
  const list = $('#dl-list');
  const fmtSel = $('#dl-format');

  function renderFormat() {
    fmtSel.innerHTML = formatOptions(state.formats, state.settings.downloads.format);
    const f = state.formats.find((x) => x.id === state.settings.downloads.format);
    $('#dl-format-hint').textContent = f?.hint || (f?.video ? 'Video with audio.' : '');
    $('#dl-format-hint').hidden = !$('#dl-format-hint').textContent;
  }
  fmtSel.addEventListener('change', () => setSetting('downloads.format', fmtSel.value));
  on('settings', renderFormat);
  renderFormat();

  function renderPageBtn() {
    const k = state.nav.pageKind;
    const btn = $('#dl-page-btn');
    btn.disabled = !k || k === 'track';
    btn.querySelector('span').textContent = k === 'album' ? 'This album' : k === 'playlist' ? 'This playlist' : k === 'artist' ? 'This artist' : 'This page';
    btn.title = btn.disabled ? 'Open an album or playlist to download it' : 'Download every track on this page';
  }
  on('nav', renderPageBtn);
  renderPageBtn();

  function renderCurrentBtn() {
    root.querySelector('[data-act="current"]').disabled = !state.player.hasSong;
  }
  on('player', renderCurrentBtn);
  renderCurrentBtn();

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.closest('[data-id]')?.dataset.id;
    switch (b.dataset.act) {
      case 'current': api.invoke('dl:current', fmtSel.value); break;
      case 'page': api.invoke('dl:page', fmtSel.value); break;
      case 'folder': api.invoke('dl:openFolder'); break;
      case 'clear': api.invoke('dl:clear'); break;
      case 'cancel': api.invoke('dl:cancel', id); break;
      case 'retry': api.invoke('dl:retry', id); break;
      case 'remove': api.invoke('dl:remove', id); break;
      case 'open': api.invoke('dl:open', id); break;
      case 'reveal': api.invoke('dl:reveal', id); break;
      case 'install': installTools(); break;
      case 'settings': emit('panel', 'settings'); break;
      default:
    }
  });

  $('#dl-url-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = $('#dl-url').value.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) { toast('Paste a full link starting with https://', 'warn'); return; }
    const r = await api.invoke('dl:enqueue', { url, formatId: fmtSel.value });
    if (r) $('#dl-url').value = '';
  });
  on('dl:prefill', (url) => { $('#dl-url').value = url; $('#dl-url').focus(); });

  // ---------- list ----------
  function itemHtml(d) {
    const pct = Math.round(d.progress || 0);
    const active = ACTIVE.includes(d.status);
    const pl = d.playlist;
    const title = d.kind !== 'track' && pl?.title ? pl.title : (d.title || d.url);
    let sub = d.kind !== 'track'
      ? [pl?.count ? `Track ${Math.max(1, pl.index)} of ${pl.count}` : '', d.title && pl?.title ? d.title : ''].filter(Boolean).join(' · ')
      : d.artist;
    sub = [sub, d.formatLabel].filter(Boolean).join(' · ');
    let meta = d.status === 'error' || d.status === 'canceled' ? '' : esc(d.stage || '');
    if (d.status === 'done') {
      const n = d.files?.length || 0;
      meta = n > 1 ? `${n} files` : n === 1 ? esc(d.files[0].split(/[\\/]/).pop()) : esc(d.stage);
    }
    const thumb = d.thumbnail ? `style="background-image:url('${esc(d.thumbnail).replace(/'/g, '%27')}')"` : '';
    const kind = KIND_LABEL[d.kind] ? `<span class="kind">${KIND_LABEL[d.kind]}</span>` : '';
    const status = d.status === 'done' ? `<span class="badge ok">${icon('check', 11)}</span>`
      : d.status === 'error' ? '<span class="badge error">Failed</span>'
        : d.status === 'canceled' ? '<span class="badge">Canceled</span>' : '';
    const actions = active
      ? `<button class="icon-btn small" data-act="cancel" title="Cancel">${icon('x', 15)}</button>`
      : d.status === 'done'
        ? `<button class="icon-btn small" data-act="open" title="Play file">${icon('play', 15)}</button>
           <button class="icon-btn small" data-act="reveal" title="Show in folder">${icon('folder-open', 15)}</button>`
        : `<button class="icon-btn small" data-act="retry" title="Retry">${icon('refresh-cw', 15)}</button>
           <button class="icon-btn small" data-act="remove" title="Remove">${icon('trash-2', 15)}</button>`;
    const err = d.error ? `<div class="dl-error">${esc(d.error)}${d.errorCode?.startsWith('NO_') ? ' <a data-act="install">Install now</a>' : ''}${d.errorCode === 'AUTH' ? ' <a data-act="settings">Open settings</a>' : ''}</div>` : '';
    return `
      <div class="dl-thumb" ${thumb}>${d.thumbnail ? '' : icon(d.kind === 'track' ? 'music' : 'list-music', 20)}${kind}</div>
      <div class="dl-body">
        <div class="dl-title" title="${esc(title)}">${esc(title)}</div>
        <div class="dl-sub" title="${esc(sub)}">${esc(sub)}</div>
        <div class="progress dl-progress ${d.status === 'starting' || (d.status === 'downloading' && !pct) ? 'indeterminate' : ''}"><i style="width:${active || d.status === 'error' ? pct : 100}%"></i></div>
        <div class="dl-meta">${status}<span class="stage">${meta}</span><span class="spacer"></span>${active && d.speed ? `<span>${esc(d.speed)}</span>` : ''}${active && d.eta ? `<span>${esc(d.eta)}</span>` : ''}${active && pct ? `<span>${pct}%</span>` : ''}</div>
        ${err}
      </div>
      <div class="dl-actions">${actions}${d.status === 'done' ? `<button class="icon-btn small" data-act="remove" title="Remove from list">${icon('trash-2', 15)}</button>` : ''}</div>`;
  }

  function renderItem(d) {
    let el = list.querySelector(`[data-id="${d.id}"]`);
    if (!el) {
      el = document.createElement('div');
      el.dataset.id = d.id;
      list.prepend(el);
    }
    el.className = `dl-item ${d.status}`;
    el.innerHTML = itemHtml(d);
  }

  function renderAll() {
    list.innerHTML = '';
    const items = [...state.downloads.values()].sort((a, b) => a.createdAt - b.createdAt);
    for (const d of items) renderItem(d);
    renderEmpty();
  }

  function renderEmpty() {
    if (state.downloads.size === 0) {
      list.innerHTML = `<div class="empty">${icon('arrow-down-to-line', 30)}<div>No downloads yet.</div>
        <div class="tiny">Use the download button in the player bar, right-click any song, album or playlist, or paste a link above.</div></div>`;
    } else {
      list.querySelector('.empty')?.remove();
    }
  }

  api.on('dl:update', (d) => {
    const fresh = !state.downloads.has(d.id);
    state.downloads.set(d.id, d);
    if (fresh) renderEmpty();
    renderItem(d);
    emit('downloads');
  });
  api.on('dl:removed', (id) => {
    state.downloads.delete(id);
    list.querySelector(`[data-id="${id}"]`)?.remove();
    renderEmpty();
    emit('downloads');
  });
  api.on('dl:reset', (items) => {
    state.downloads = new Map(items.map((d) => [d.id, d]));
    renderAll();
    emit('downloads');
  });
  renderAll();

  // ---------- tools (yt-dlp / ffmpeg) ----------
  const tools = $('#dl-tools');
  function renderTools() {
    const t = state.tools;
    const p = state.toolsProgress;
    if (!t) { tools.innerHTML = ''; return; }
    const missing = [!t.ytdlp && 'yt-dlp', !t.ffmpeg && 'ffmpeg'].filter(Boolean);
    if (!missing.length && !p) { tools.innerHTML = ''; return; }
    const pct = p?.total ? Math.round((p.done / p.total) * 100) : 0;
    tools.innerHTML = `
      <div class="card tools-card" style="margin-top:8px">
        <div class="hstack">
          ${icon(p ? 'loader-circle' : 'triangle-alert', 18, p ? 'spin' : '')}
          <div class="grow">
            <div class="label" style="font-weight:600">${p ? `Installing ${esc(p.label)}…` : `Download tools needed: ${missing.join(' and ')}`}</div>
            <div class="tiny muted">${p ? (p.stage === 'extracting' ? 'Extracting…' : `${bytes(p.done)}${p.total ? ` of ${bytes(p.total)}` : ''}`)
              : 'A one-time download from GitHub (about 110 MB). Aurora uses them to save music to your PC.'}</div>
          </div>
          ${p ? '' : `<button class="btn primary small" data-act="install">Install</button>`}
        </div>
        ${p ? `<div class="progress ${p.total ? '' : 'indeterminate'}"><i style="width:${pct}%"></i></div>` : ''}
      </div>`;
  }

  async function refreshTools(force) {
    state.tools = await api.invoke('dl:tools', force);
    renderTools();
    emit('tools', state.tools);
  }

  async function installTools() {
    try {
      state.tools = await api.invoke('dl:install', {});
      toast('Download tools installed.');
    } catch (e) {
      toast(`Install failed: ${String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`, 'error');
    }
    state.toolsProgress = null;
    await refreshTools(true);
  }
  on('tools:install', installTools);
  on('tools:refresh', () => refreshTools(true));

  api.on('dl:tools-progress', (p) => { state.toolsProgress = p; renderTools(); emit('tools-progress', p); });

  return {
    show() { refreshTools(false); }
  };
}
