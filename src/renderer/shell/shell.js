import { icon } from '../shared/icons.js';
import { applyTheme, applyDynamic, Backdrop } from '../shared/theme-runtime.js';
import { api, state, emit, on, esc, debounce } from './lib.js';
import { initDownloads } from './downloads.js';
import { initThemes } from './themes.js';
import { initSettings } from './settings.js';
import { initLibrary } from './library.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const DRAWER_W = 400;

// ---------- static icons ----------
const NAV_ICONS = { back: 'chevron-left', forward: 'chevron-right', reload: 'rotate-cw', home: 'house' };
for (const b of $$('[data-nav]')) b.innerHTML = icon(NAV_ICONS[b.dataset.nav], 18);
// Downloads and Themes are tabs of the Settings panel; its button also shows download progress.
$('[data-panel="settings"]').insertAdjacentHTML('afterbegin', icon('settings', 18));
$('#btn-mini').innerHTML = icon('picture-in-picture-2', 18);
$('#btn-library').innerHTML = icon('library', 18);
$('#btn-guide').innerHTML = icon('menu', 18);
$('#tb-search .s-ic').innerHTML = icon('search', 15);
$('#btn-update').innerHTML = `${icon('circle-arrow-up', 15)}<span>Update</span>`;
$('#drawer-close').innerHTML = icon('x', 16);
$('.overlay-icon').innerHTML = icon('triangle-alert', 34);
$('[data-win="minimize"]').innerHTML = icon('minus', 16);
$('[data-win="maximize"]').innerHTML = icon('square', 13);
$('[data-win="close"]').innerHTML = icon('x', 16);

const backdrop = new Backdrop($('#backdrop'));
let toastTimer = null;

// ---------- boot ----------
const boot = await api.invoke('app:boot');
Object.assign(state, {
  info: boot.info, settings: boot.settings, theme: boot.theme, player: boot.player, formats: boot.formats,
  shortcutLabels: boot.shortcutLabels, shortcutStatus: boot.shortcutStatus, update: boot.update
});
for (const d of boot.downloads) state.downloads.set(d.id, d);

const root = document.documentElement;
root.classList.toggle('win', boot.info.isWin);
root.classList.toggle('mac', boot.info.isMac);
$('#caption').hidden = boot.info.isWin || boot.info.isMac;

function onTheme(t) {
  state.theme = t;
  applyTheme(t);
  backdrop.set(t.backdrop);
  root.classList.toggle('has-backdrop', t.backdrop.type !== 'none');
  emit('theme', t);
}
onTheme(boot.theme);
applyDynamic(boot.dynamicVars);
backdrop.setArt(boot.player.art);

api.on('theme:applied', onTheme);
api.on('theme:dynamic', (vars) => applyDynamic(vars));

// Windows: keep our buttons clear of the native caption buttons (Window Controls Overlay).
function updateCaptionPad() {
  let pad = 0;
  if (boot.info.isWin) {
    const wco = navigator.windowControlsOverlay;
    if (wco && wco.visible) {
      const r = wco.getTitlebarAreaRect();
      pad = Math.max(0, window.innerWidth - (r.x + r.width));
    } else pad = 138;
  }
  root.style.setProperty('--cap-pad', `${pad}px`);
}
updateCaptionPad();
navigator.windowControlsOverlay?.addEventListener('geometrychange', updateCaptionPad);
window.addEventListener('resize', updateCaptionPad);

// ---------- title bar ----------
for (const b of $$('[data-nav]')) b.addEventListener('click', () => {
  // Leaving the library goes back to YouTube Music; then the button does its usual job.
  if (library.isOpen() && b.dataset.nav !== 'reload') { library.setOpen(false); if (b.dataset.nav === 'back') return; }
  api.invoke('nav', b.dataset.nav);
});
for (const b of $$('[data-win]')) b.addEventListener('click', () => api.invoke('win:control', b.dataset.win));
$('#titlebar').addEventListener('dblclick', (e) => {
  if (!boot.info.isWin && !e.target.closest('button')) api.invoke('win:control', 'maximize');
});
$('#btn-mini').addEventListener('click', () => api.invoke('mini:toggle'));

// ---------- self-update indicator ----------
function renderUpdatePill(u) {
  const b = $('#btn-update');
  const ready = u?.status === 'ready';
  b.hidden = !ready;
  if (ready) b.title = `Aurora Music ${u.version} is ready. Click to restart and install.`;
}
$('#btn-update').addEventListener('click', () => api.invoke('update:install'));
api.on('update:state', (u) => { state.update = u; renderUpdatePill(u); emit('update', u); });
renderUpdatePill(state.update);

// ---------- search (YouTube Music's own top bar is merged into this one) ----------
const searchInput = $('#tb-search-input');
// The menu lives in YouTube Music's page, which the Library covers: from the Library, go back
// to the page with the menu shown (and its Library entry highlighted as the way back).
// In the Library, the menu opens over it: YouTube Music's own menu is in the page behind.
$('#btn-guide').addEventListener('click', () => {
  if (library.isOpen()) { toggleNavMenu(); return; }
  api.invoke('nav', 'guide');
});
const NAV_ICON = (t) => (/home/i.test(t) ? 'house' : /explore/i.test(t) ? 'compass' : /upgrade|premium/i.test(t) ? 'crown' : /playlist|liked/i.test(t) ? 'list-music' : 'music');
async function toggleNavMenu(force) {
  const menu = $('#nav-menu');
  const show = force ?? menu.hidden;
  if (!show) { menu.hidden = true; return; }
  const entries = (await api.invoke('nav:guideEntries').catch(() => [])) || [];
  const panel = $('#nav-menu-panel');
  panel.innerHTML = entries.map((e) => `<button data-i="${e.i}">${icon(NAV_ICON(e.title), 20)}<span>${esc(e.title)}</span></button>`).join('')
    + `<button class="on" data-lib>${icon('library', 20)}<span>Library</span></button>`;
  // Keep YouTube Music's order: Library goes where its own Library entry was.
  const lib = panel.querySelector('[data-lib]');
  const after = entries.findIndex((e) => e.afterLibrary);
  if (after > -1) panel.querySelectorAll('[data-i]')[after].before(lib);
  menu.hidden = false;
  (panel.querySelector('.on') || panel.querySelector('button'))?.focus();
}
$('#nav-menu').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) { if (e.target.classList.contains('nav-menu-scrim')) toggleNavMenu(false); return; }
  toggleNavMenu(false);
  if (b.hasAttribute('data-lib')) return;
  library.setOpen(false);
  api.invoke('nav:guideClick', Number(b.dataset.i));
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#nav-menu').hidden) { e.preventDefault(); toggleNavMenu(false); } });
// In the Library, typing filters it; Enter searches YouTube Music (and leaves the Library).
function runSearch(q) {
  q = q.trim();
  hideSuggest();
  if (!q) return;
  if (library.isOpen()) library.setOpen(false);
  searchInput.value = q;
  api.invoke('nav:search', q);
  searchInput.blur();
}
$('#tb-search').addEventListener('submit', (e) => {
  e.preventDefault();
  runSearch(sg.active >= 0 ? sg.items[sg.active] : searchInput.value);
});
searchInput.addEventListener('keydown', (e) => {
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && sg.items.length) {
    e.preventDefault();
    const n = sg.items.length;
    sg.active = e.key === 'ArrowDown' ? (sg.active + 1) % n : (sg.active <= 0 ? n - 1 : sg.active - 1);
    showSuggest();
    return;
  }
  if (e.key !== 'Escape') return;
  if (sg.items.length) { e.preventDefault(); hideSuggest(); return; }
  searchInput.blur();
  if (library.isOpen()) { searchInput.value = ''; searchInput.dispatchEvent(new Event('input')); } else api.invoke('nav:search', '');
});

// Suggestions come from YouTube Music and are drawn in its page, under this box.
const sg = { items: [], active: -1, typed: '', seq: 0 };
function showSuggest() {
  const r = $('#tb-search').getBoundingClientRect();
  api.invoke('nav:suggestUI', { items: sg.items, active: sg.active, typed: sg.typed, x: Math.round(r.left), width: Math.round(r.width) });
}
function hideSuggest() {
  sg.seq++;
  if (!sg.items.length) return;
  sg.items = []; sg.active = -1;
  api.invoke('nav:suggestUI', null);
}
const fetchSuggest = debounce(async () => {
  const q = searchInput.value.trim();
  const seq = ++sg.seq;
  if (!q || library.isOpen() || document.activeElement !== searchInput) { hideSuggest(); return; }
  const items = (await api.invoke('nav:suggest', q).catch(() => [])) || [];
  if (seq !== sg.seq || document.activeElement !== searchInput) return; // typed on, or left the box
  if (!items.length) { hideSuggest(); return; }
  Object.assign(sg, { items, active: -1, typed: q });
  showSuggest();
}, 150);
searchInput.addEventListener('input', fetchSuggest);
searchInput.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== searchInput) hideSuggest(); }, 200));
window.addEventListener('resize', () => { if (sg.items.length) showSuggest(); });
api.on('search:pick', (q) => runSearch(q));
api.on('focus:search', () => { searchInput.focus(); searchInput.select(); });
function syncSearch(url) {
  if (document.activeElement === searchInput || library.isOpen()) return;
  try {
    const u = new URL(url);
    searchInput.value = u.pathname.startsWith('/search') ? (u.searchParams.get('q') || '') : '';
  } catch { /* ignore */ }
}

function renderNav(n) {
  state.nav = n;
  if (n.url) syncSearch(n.url);
  $('[data-nav="back"]').disabled = !n.canGoBack;
  $('[data-nav="forward"]').disabled = !n.canGoForward;
  $('#titlebar').classList.toggle('loading', !!n.loading);
  if (!n.loading && !$('#overlay').hidden && !state.navError) setOverlay(false);
  emit('nav', n);
}
api.on('nav:state', (n) => {
  if (n.error) { if (!overlayOn) showNavError(n.error); } else if (!n.loading) state.navError = null;
  renderNav(n);
});
api.on('nav:error', (err) => showNavError(err));
function showNavError(err) {
  state.navError = err;
  $('#overlay-msg').textContent = `${err.desc || 'Network error'} — check your internet connection and try again.`;
  setOverlay(true);
  maybeOpenOffline();
}
// Offline: go straight to the downloaded songs (once per outage; also when the
// library finishes loading after the error, as on a fresh start).
let offlineOpened = false;
function maybeOpenOffline() {
  if (!overlayOn || offlineOpened || library.isOpen() || library.count() === 0) return;
  if (state.settings.library?.openWhenOffline === false) return;
  offlineOpened = true;
  library.setOpen(true, { offline: true });
}
$('#overlay-retry').addEventListener('click', () => { state.navError = null; setOverlay(false); api.invoke('nav', 'reload'); });
$('#overlay-library').addEventListener('click', () => library.setOpen(true, { offline: true }));
let overlayOn = false;
function setOverlay(on) {
  overlayOn = !!on;
  if (!on) offlineOpened = false;
  $('#overlay').hidden = !on;
  $('#overlay-library').hidden = !(on && library.count() > 0);
  syncViewHidden();
}
// YouTube Music's page is a separate native view on top of this one: hide it while
// the error card or the library is showing.
function syncViewHidden() { api.invoke('layout:overlay', overlayOn || library.isOpen()); }

// ---------- offline library ----------
const library = initLibrary($('#library'), {
  searchInput,
  onOpenChange: (open) => {
    if (!open) $('#nav-menu').hidden = true;
    $('#btn-library').classList.toggle('active', open);
    root.classList.toggle('library-open', open);
    syncViewHidden();
    api.invoke('lib:openChanged', open); // highlights Library in YouTube Music's sidebar
  },
  onTracks: (n) => {
    $('#overlay-library').hidden = !(overlayOn && n > 0);
    maybeOpenOffline();
  }
});
$('#btn-library').addEventListener('click', () => library.toggle());
// The Aurora logo is a Home button: leaves the Library and any panel, and opens YouTube Music's home page.
$('#btn-brand').addEventListener('click', () => {
  if (library.isOpen()) library.setOpen(false);
  if (openPanel) setPanel(null);
  api.invoke('nav', 'home');
});

api.on('win:state', (s) => {
  root.classList.toggle('fullscreen', !!s.fullscreen);
  root.classList.toggle('maximized', !!s.maximized);
  root.classList.toggle('idle', s.focused === false);
  $('[data-win="maximize"]').innerHTML = icon(s.maximized ? 'copy' : 'square', 13);
});

// ---------- now playing ----------
function renderPlayer(p) {
  state.player = p;
  const np = $('#now-playing');
  np.hidden = !p.hasSong || !!toastTimer;
  np.classList.toggle('playing', !!p.isPlaying);
  if (p.hasSong) {
    const art = $('.np-art', np);
    if (art.getAttribute('src') !== (p.art || '')) art.src = p.art || '../../../assets/icons/icon.png';
    $('.np-title', np).textContent = p.title;
    $('.np-artist', np).textContent = p.artist;
    $('.np-artist', np).hidden = !p.artist;
    np.title = [p.title, p.artist, p.album].filter(Boolean).join(' — ');
  }
  backdrop.setArt(p.art);
  emit('player', p);
}
renderPlayer(boot.player);
api.on('player:state', renderPlayer);

// ---------- toasts in the title bar (the page covers the rest of the window) ----------
function showToast({ text, kind }) {
  const t = $('#tb-toast');
  t.textContent = text;
  t.className = kind || '';
  t.hidden = false;
  $('#now-playing').hidden = true;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastTimer = null;
    t.hidden = true;
    renderPlayer(state.player);
  }, 2800);
}
on('toast', showToast);
api.on('toast', showToast);

// ---------- drawer ----------
let openPanel = null;
const panels = {
  downloads: initDownloads($('#panel-downloads')),
  themes: initThemes($('#panel-themes')),
  settings: initSettings($('#panel-settings'))
};

function setPanel(name) {
  if (name === openPanel) name = null;
  const prev = openPanel;
  openPanel = name;
  if (prev && panels[prev]?.hide) panels[prev].hide();
  const drawer = $('#drawer');
  drawer.classList.toggle('open', !!name);
  drawer.setAttribute('aria-hidden', String(!name));
  for (const b of $$('.tb-panel')) b.classList.toggle('active', !!name);
  for (const b of $$('[data-tab]')) b.classList.toggle('on', b.dataset.tab === name);
  for (const p of $$('.panel')) p.classList.toggle('on', p.id === `panel-${name}`);
  root.style.setProperty('--drawer-w', `${DRAWER_W}px`);
  api.invoke('layout:drawer', name ? DRAWER_W : 0);
  if (name && panels[name]?.show) panels[name].show();
}
// The panel button opens Settings, or Downloads while something is downloading; it closes the panel when open.
for (const b of $$('.tb-panel')) b.addEventListener('click', () => setPanel(openPanel ? null : (b.classList.contains('busy') ? 'downloads' : b.dataset.panel)));
for (const b of $$('[data-tab]')) b.addEventListener('click', () => { if (b.dataset.tab !== openPanel) setPanel(b.dataset.tab); });
$('#drawer-close').addEventListener('click', () => setPanel(null));
api.on('panel:open', (name) => {
  if (name === 'library') library.toggle();
  else if (name === 'library:open') library.setOpen(true);
  else setPanel(name);
});
on('panel', (name) => { if (name !== openPanel) setPanel(name); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openPanel && !e.defaultPrevented) setPanel(null);
});

// ---------- downloads indicator ----------
function renderDlIndicator() {
  const active = [...state.downloads.values()].filter((d) => ['queued', 'starting', 'downloading', 'processing'].includes(d.status));
  const btn = $('[data-panel="settings"]');
  btn.classList.toggle('busy', active.length > 0);
  btn.title = active.length ? `Downloading ${active.length} · click to see downloads` : 'Settings, downloads and themes (Ctrl+,)';
  const tb = $('[data-tab="downloads"] .tab-badge');
  tb.hidden = active.length === 0;
  tb.textContent = String(active.length);
  const badge = $('.dl-badge', btn);
  badge.hidden = active.length === 0;
  badge.textContent = String(active.length);
  const avg = active.length ? active.reduce((s, d) => s + (d.progress || 0), 0) / active.length : 0;
  $('.dl-ring circle', btn).style.strokeDashoffset = String(100.5 * (1 - avg / 100));
}
renderDlIndicator();
on('downloads', renderDlIndicator);
api.on('dl:added', ({ text }) => {
  showToast({ text });
  const b = $('[data-panel="settings"]');
  b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash');
});

api.on('settings:changed', (s) => { state.settings = s; emit('settings', s); });

// Focus the paste box when a link is dropped on the window.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
  if (url && /^https?:\/\//.test(url)) { setPanel('downloads'); emit('dl:prefill', url.trim()); }
});

api.invoke('nav', 'state'); // catch a load that failed before this page was ready

console.log('%cAurora Music', `color:${esc(state.theme.vars['--au-accent'])};font-weight:700`, state.info.version);
