// Compiles a theme definition into:
//   - vars:      CSS custom properties shared by the YouTube Music page, the app shell and the mini player
//   - pageCss:   the stylesheet injected into music.youtube.com
//   - backdrop:  instructions for the shell's backdrop layer (gradient / image / album art)
const { DEFAULT_THEME } = require('./builtin');
const { parseColor, toHex, readableOn, clamp } = require('./color');

const COLOR_KEYS = ['background', 'surface', 'surfaceAlt', 'text', 'textSecondary', 'accent', 'accentText', 'border'];
const COLOR_VAR = {
  background: '--au-bg', surface: '--au-surface', surfaceAlt: '--au-surface-alt', text: '--au-text',
  textSecondary: '--au-text-2', accent: '--au-accent', accentText: '--au-accent-text', border: '--au-border'
};

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function deepMerge(base, over) {
  const out = { ...base };
  if (!isObj(over)) return out;
  for (const k of Object.keys(over)) {
    out[k] = isObj(base[k]) && isObj(over[k]) ? deepMerge(base[k], over[k]) : over[k];
  }
  return out;
}

// CSS values coming from theme files must not be able to break out of their declaration.
function safeCssValue(v, fallback = '') {
  if (typeof v !== 'string') return fallback;
  if (/[;{}<>]|\/\*|\*\//.test(v)) return fallback;
  return v.trim();
}

function normalize(theme) {
  const t = deepMerge(DEFAULT_THEME, theme || {});
  t.id = String(t.id || 'custom').replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
  t.name = String(t.name || 'Untitled').slice(0, 60);
  for (const k of COLOR_KEYS) {
    const c = parseColor(t.colors[k]);
    t.colors[k] = c ? toHex(c) : DEFAULT_THEME.colors[k];
  }
  if (!theme?.colors?.accentText) t.colors.accentText = readableOn(t.colors.accent);
  t.radius = clamp(Number(t.radius) || 0, 0, 32);
  t.chrome.opacity = clamp(Number(t.chrome.opacity), 0.15, 1);
  t.chrome.blur = clamp(Number(t.chrome.blur) || 0, 0, 80);
  t.backdrop.blur = clamp(Number(t.backdrop.blur) || 0, 0, 160);
  t.backdrop.dim = clamp(Number(t.backdrop.dim), 0, 1);
  if (!['none', 'gradient', 'image', 'albumArt'].includes(t.backdrop.type)) t.backdrop.type = 'none';
  if (t.backdrop.type === 'image' && !/^data:image\/(png|jpe?g|webp|gif);base64,/.test(t.backdrop.image || '')) t.backdrop.type = 'none';
  t.backdrop.gradient = safeCssValue(t.backdrop.gradient, '');
  if (t.backdrop.type === 'gradient' && !t.backdrop.gradient) t.backdrop.type = 'none';
  if (!['off', 'accent', 'full'].includes(t.dynamic)) t.dynamic = 'off';
  t.font.family = safeCssValue(t.font.family, '');
  t.customCss = typeof t.customCss === 'string' ? t.customCss.replace(/<\/?style/gi, '') : '';
  return t;
}

function buildVars(t) {
  const vars = {};
  for (const k of COLOR_KEYS) vars[COLOR_VAR[k]] = t.colors[k];
  const hasBackdrop = !t.classic && t.backdrop.type !== 'none';
  const op = Math.round(t.chrome.opacity * 100);
  vars['--au-radius'] = `${t.radius}px`;
  vars['--au-radius-sm'] = `${Math.round(t.radius * 0.6)}px`;
  vars['--au-font'] = t.font.family || 'inherit';
  vars['--au-blur'] = t.chrome.glass ? `${t.chrome.blur}px` : '0px';
  vars['--au-hover'] = 'color-mix(in srgb, var(--au-text) 8%, transparent)';
  vars['--au-active'] = 'color-mix(in srgb, var(--au-text) 14%, transparent)';
  vars['--au-accent-soft'] = 'color-mix(in srgb, var(--au-accent) 20%, transparent)';
  vars['--au-text-3'] = 'color-mix(in srgb, var(--au-text-2) 70%, transparent)';
  vars['--au-chrome-bg'] = t.chrome.glass ? `color-mix(in srgb, var(--au-surface) ${op}%, transparent)` : 'var(--au-surface)';
  vars['--au-menu-bg'] = t.chrome.glass ? `color-mix(in srgb, var(--au-surface) ${Math.min(96, op + 22)}%, transparent)` : 'var(--au-surface)';
  vars['--au-page-bg'] = hasBackdrop ? 'transparent' : 'var(--au-bg)';
  return vars;
}

function varsBlock(vars) {
  return Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`).join('\n');
}

// Registered properties let colour changes (dynamic album-art themes) animate smoothly.
const PROPERTY_DEFS = Object.values(COLOR_VAR)
  .map((v) => `@property ${v} { syntax: '<color>'; inherits: true; initial-value: #000000; }`).join('\n');

// Styles for Aurora's own widgets injected into the page (download button, toasts). Always present.
const BASE_PAGE_CSS = `
/* Aurora's search suggestions, drawn just under the title bar's search box */
#au-suggest { position: fixed; top: 2px; z-index: 2147483647; padding: 6px 0; border-radius: 14px;
  background: var(--au-menu-bg, #222); color: var(--au-text, #fff); border: 1px solid var(--au-border, #444);
  backdrop-filter: blur(var(--au-blur, 0px)); box-shadow: 0 12px 32px rgba(0,0,0,.45); font: 14px/1.2 var(--au-font, inherit); }
#au-suggest .au-sg-row { padding: 9px 16px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--au-text-2, #bbb); }
#au-suggest .au-sg-row b { color: var(--au-text, #fff); font-weight: 600; }
#au-suggest .au-sg-row:hover, #au-suggest .au-sg-row.on { background: var(--au-hover, rgba(255,255,255,.08)); }
#au-suggest .au-sg-row.on { box-shadow: inset 3px 0 var(--au-accent, #f0f); }
/* Sidebar: Aurora Library replaces YouTube Music's Library (needs sign-in). */
ytmusic-guide-entry-renderer[au-ytlib] { display: none !important; }
.au-guide-entry { display: flex; align-items: center; gap: 14px; height: 40px; margin: 2px 0; padding: 0 12px; border-radius: var(--au-radius-sm, 8px);
  color: var(--au-text-2, #aaa); cursor: pointer; font-size: 14px; font-weight: 500; outline: none; user-select: none;
  transition: background .15s, color .15s; font-family: inherit; }
.au-guide-entry:hover, .au-guide-entry:focus-visible { background: var(--au-hover, rgba(255,255,255,.1)); color: var(--au-text, #fff); }
.au-guide-entry svg { width: 20px; height: 20px; flex: none; }
html[au-library-open] .au-guide-entry { background: var(--au-accent-soft, rgba(255,255,255,.15)); color: var(--au-accent, #fff); font-weight: 600; }
html[au-library-open] ytmusic-guide-entry-renderer[active] tp-yt-paper-item { background: transparent !important; color: var(--au-text-2) !important; }
html[au-library-open] ytmusic-guide-entry-renderer[active] yt-icon { color: var(--au-text-2) !important; }
/* The narrow icon-only sidebar: icon above a small label. */
#mini-guide .au-guide-entry { flex-direction: column; justify-content: center; gap: 4px; height: 72px; padding: 0; font-size: 10px; }
#mini-guide .au-guide-entry svg { width: 24px; height: 24px; }

/* One download item in ⋮ menus: hide YouTube Music's Premium-only one. */
ytmusic-menu-service-item-download-renderer { display: none !important; }
/* One top bar: Aurora's title bar takes over YouTube Music's (menu, search, sign-in live in Aurora).
   The bar is collapsed rather than removed, so its buttons still work and the account menu still
   opens at the top right. The layout reads the bar's height from this variable. */
ytmusic-app, ytmusic-app-layout { --ytmusic-nav-bar-height: 0px !important; }
ytmusic-nav-bar { height: 0 !important; min-height: 0 !important; padding-top: 0 !important; padding-bottom: 0 !important;
  overflow: hidden !important; visibility: hidden !important; pointer-events: none !important; }
#nav-bar-background, #nav-bar-divider { display: none !important; }
.au-dl-btn { display:inline-flex; align-items:center; justify-content:center; width:40px; height:40px; margin:0 4px;
  border:0; border-radius:50%; background:transparent; color:var(--au-text, #fff); cursor:pointer; opacity:.85;
  transition:background .15s, opacity .15s, transform .15s; flex:none; }
.au-dl-btn:hover { background:var(--au-hover, rgba(255,255,255,.1)); opacity:1; }
.au-dl-btn:active { transform:scale(.92); }
.au-dl-btn svg { width:22px; height:22px; pointer-events:none; }
.au-pl-btn { margin-left:0; }
.au-q-btn { display:inline-flex; align-items:center; height:24px; padding:0 8px; margin:0 4px; flex:none; cursor:pointer;
  border:1px solid color-mix(in srgb, var(--au-text, #fff) 22%, transparent); border-radius:12px; background:transparent;
  color:var(--au-text-2, #aaa); font:600 11px/1 var(--au-font, Roboto, sans-serif); letter-spacing:.02em; white-space:nowrap;
  transition:background .15s, color .15s, border-color .15s; }
.au-q-btn:hover { background:var(--au-hover, rgba(255,255,255,.1)); color:var(--au-text, #fff); }
.au-q-btn.au-q-set { color:var(--au-accent, #8b5cf6); border-color:color-mix(in srgb, var(--au-accent, #8b5cf6) 55%, transparent); }
.au-dl-btn.au-busy svg { animation: au-bounce 1s ease-in-out infinite; color: var(--au-accent, #8b5cf6); }
@keyframes au-bounce { 0%,100% { transform: translateY(0) } 50% { transform: translateY(3px) } }
.au-menu-item { display:flex; align-items:center; gap:16px; padding:0 16px; height:48px; cursor:pointer;
  color:var(--au-text, #fff); font-size:14px; font-family:inherit; }
.au-menu-item:hover { background:var(--au-hover, rgba(255,255,255,.1)); }
.au-menu-item svg { width:24px; height:24px; flex:none; }
#au-toast { position:fixed; left:50%; bottom:96px; transform:translate(-50%, 20px); opacity:0; z-index:99999;
  pointer-events:none; display:flex; align-items:center; gap:10px; max-width:min(560px, 80vw);
  padding:10px 16px; border-radius:var(--au-radius-sm, 8px); font:500 13px/1.35 var(--au-font, Roboto, sans-serif);
  color:var(--au-text, #fff); background:var(--au-menu-bg, #212121); border:1px solid var(--au-border, #333);
  box-shadow:0 12px 32px rgba(0,0,0,.45); backdrop-filter:blur(var(--au-blur, 0px));
  transition:opacity .2s, transform .2s; }
#au-toast.au-show { opacity:1; transform:translate(-50%, 0); }
#au-toast .au-dot { width:8px; height:8px; border-radius:50%; background:var(--au-accent, #8b5cf6); flex:none; }
`;

function themePageCss(t) {
  const sel = 'html, html[dark], ytmusic-app, ytmusic-app-layout, ytmusic-nav-bar, ytmusic-player-bar, ytmusic-player-page, ytmusic-guide-renderer, ytmusic-browse-response, ytmusic-search-page, ytmusic-popup-container, tp-yt-iron-dropdown, ytmusic-menu-popup-renderer, tp-yt-paper-dialog, ytmusic-player-queue';
  const glass = t.chrome.glass
    ? 'backdrop-filter: blur(var(--au-blur)) saturate(1.4) !important; -webkit-backdrop-filter: blur(var(--au-blur)) saturate(1.4) !important;'
    : '';
  const font = t.font.family
    ? `html, body, ytmusic-app, ytmusic-app *:not(svg):not(path):not(g), tp-yt-paper-dialog *, ytmusic-popup-container * { font-family: var(--au-font) !important; }`
    : '';
  return `
html { transition: --au-bg .7s ease, --au-surface .7s ease, --au-surface-alt .7s ease, --au-text .7s ease,
  --au-text-2 .7s ease, --au-accent .7s ease, --au-accent-text .7s ease, --au-border .7s ease; }

/* ---- Remap YouTube Music's own design tokens ---- */
${sel} {
  --ytmusic-general-background-a: var(--au-surface-alt) !important;
  --ytmusic-general-background-b: var(--au-surface) !important;
  --ytmusic-general-background-c: var(--au-page-bg) !important;
  --ytmusic-brand-background-solid: var(--au-surface) !important;
  --ytmusic-brand-background-translucent: var(--au-chrome-bg) !important;
  --ytmusic-search-background: var(--au-surface-alt) !important;
  --ytmusic-text-primary: var(--au-text) !important;
  --ytmusic-text-secondary: var(--au-text-2) !important;
  --ytmusic-color-white1: var(--au-text) !important;
  --ytmusic-color-white1-alpha10: color-mix(in srgb, var(--au-text) 10%, transparent) !important;
  --ytmusic-color-white1-alpha15: color-mix(in srgb, var(--au-text) 15%, transparent) !important;
  --ytmusic-color-white1-alpha20: color-mix(in srgb, var(--au-text) 20%, transparent) !important;
  --ytmusic-color-white1-alpha30: color-mix(in srgb, var(--au-text) 30%, transparent) !important;
  --ytmusic-color-white1-alpha50: color-mix(in srgb, var(--au-text) 50%, transparent) !important;
  --ytmusic-color-white1-alpha70: var(--au-text-2) !important;
  --ytmusic-color-black1: var(--au-page-bg) !important;
  --ytmusic-color-black2: var(--au-surface) !important;
  --ytmusic-color-black3: var(--au-surface) !important;
  --ytmusic-color-black4: var(--au-surface-alt) !important;
  --ytmusic-overlay-background-brand: var(--au-menu-bg) !important;
  --ytmusic-play-button-icon-color: var(--au-accent-text) !important;
  --ytmusic-play-button-background-color: var(--au-accent) !important;
  --ytmusic-play-button-active-background-color: var(--au-accent) !important;
  --ytmusic-player-page-background: transparent !important;
  --yt-spec-general-background-a: var(--au-page-bg) !important;
  --yt-spec-general-background-b: var(--au-surface) !important;
  --yt-spec-general-background-c: var(--au-surface-alt) !important;
  --yt-spec-base-background: var(--au-page-bg) !important;
  --yt-spec-raised-background: var(--au-surface) !important;
  --yt-spec-menu-background: var(--au-menu-bg) !important;
  --yt-spec-brand-background-solid: var(--au-surface) !important;
  --yt-spec-brand-background-primary: var(--au-chrome-bg) !important;
  --yt-spec-brand-background-secondary: var(--au-surface-alt) !important;
  --yt-spec-additive-background: var(--au-hover) !important;
  --yt-spec-badge-chip-background: var(--au-hover) !important;
  --yt-spec-10-percent-layer: var(--au-border) !important;
  --yt-spec-outline: var(--au-border) !important;
  --yt-spec-text-primary: var(--au-text) !important;
  --yt-spec-text-primary-inverse: var(--au-bg) !important;
  --yt-spec-text-secondary: var(--au-text-2) !important;
  --yt-spec-text-disabled: var(--au-text-3) !important;
  --yt-spec-icon-active-other: var(--au-text) !important;
  --yt-spec-icon-inactive: var(--au-text-2) !important;
  --yt-spec-call-to-action: var(--au-accent) !important;
  --yt-spec-call-to-action-inverse: var(--au-accent) !important;
  --yt-spec-brand-icon-active: var(--au-accent) !important;
  --yt-spec-brand-button-background: var(--au-accent) !important;
  --yt-spec-suggested-action: var(--au-accent-soft) !important;
  --yt-spec-touch-response: var(--au-text) !important;
  --paper-listbox-background-color: transparent !important;
  --paper-tabs-selection-bar-color: var(--au-accent) !important;
  --paper-toast-background-color: var(--au-surface-alt) !important;
  --paper-toast-color: var(--au-text) !important;
}

/* ---- Page & layout ---- */
html, body { background: var(--au-page-bg) !important; }
ytmusic-app, ytmusic-app-layout, ytmusic-browse-response, ytmusic-search-page, ytmusic-tabbed-search-results-renderer,
ytmusic-section-list-renderer, #contents.ytmusic-section-list-renderer { background-color: transparent !important; }
ytmusic-player-page, #player-page { background: var(--au-page-bg) !important; }
ytmusic-browse-response[has-background] #background, ytmusic-browse-response #background.immersive-background { opacity: .55; }

/* ---- Top bar, sidebar, player bar ---- */
ytmusic-app-layout > #nav-bar-background, #nav-bar-background { background: var(--au-chrome-bg) !important; ${glass} }
#nav-bar-divider { border-color: var(--au-border) !important; }
/* No blur on the sidebar: a backdrop-filter there makes the slide-out drawer (narrow windows) position
   itself inside the sidebar instead of the window, so it opened below the top bar with the top bar's
   menu button and logo showing above the drawer's own. */
#guide-wrapper, #mini-guide-background, #guide-spacer, ytmusic-app-layout #mini-guide, tp-yt-app-drawer #contentContainer,
ytmusic-guide-renderer { background: var(--au-chrome-bg) !important; border-color: var(--au-border) !important;
  backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
#guide-wrapper, #mini-guide-background { border-right: 1px solid var(--au-border) !important; }
/* The slide-out drawer covers the page, so make it solid. */
tp-yt-app-drawer:not([persistent]) #contentContainer, tp-yt-app-drawer:not([persistent]) #guide-wrapper,
tp-yt-app-drawer:not([persistent]) #guide-spacer, tp-yt-app-drawer:not([persistent]) ytmusic-guide-renderer {
  background: var(--au-surface) !important; }
ytmusic-player-bar { background: var(--au-chrome-bg) !important; border-top: 1px solid var(--au-border) !important; ${glass} }
#player-bar-background { background: transparent !important; }

/* ---- Navigation items: same look as Aurora's own lists and buttons ---- */
ytmusic-guide-entry-renderer tp-yt-paper-item, ytmusic-guide-entry-renderer #endpoint {
  border-radius: var(--au-radius-sm) !important; color: var(--au-text-2) !important; background: transparent !important;
  transition: background .15s, color .15s !important; }
ytmusic-guide-entry-renderer .title, ytmusic-guide-entry-renderer yt-formatted-string { color: inherit !important; }
ytmusic-guide-entry-renderer yt-icon, ytmusic-guide-entry-renderer .guide-icon { color: inherit !important; fill: currentColor !important; transition: color .15s; }
ytmusic-guide-entry-renderer tp-yt-paper-item:hover, ytmusic-guide-entry-renderer #endpoint:hover { background: var(--au-hover) !important; color: var(--au-text) !important; }
ytmusic-guide-entry-renderer[active] tp-yt-paper-item, ytmusic-guide-entry-renderer[active] #endpoint {
  background: var(--au-accent-soft) !important; color: var(--au-accent) !important; }
ytmusic-guide-entry-renderer[active] .title { font-weight: 600 !important; }
ytmusic-guide-entry-renderer[active] yt-icon, ytmusic-guide-entry-renderer[active] .guide-icon { color: var(--au-accent) !important; }
/* Full sidebar: compact rows like Aurora's lists (the narrow icon-only sidebar keeps its layout). */
#guide-wrapper ytmusic-guide-entry-renderer tp-yt-paper-item, #guide-wrapper ytmusic-guide-entry-renderer #endpoint,
tp-yt-app-drawer ytmusic-guide-entry-renderer tp-yt-paper-item {
  min-height: 40px !important; height: 40px !important; margin: 2px 0 !important; padding: 0 12px !important; }
#guide-wrapper ytmusic-guide-entry-renderer .title, tp-yt-app-drawer ytmusic-guide-entry-renderer .title {
  font-size: 14px !important; font-weight: 500; letter-spacing: 0 !important; }
#guide-wrapper ytmusic-guide-entry-renderer yt-icon, tp-yt-app-drawer ytmusic-guide-entry-renderer yt-icon {
  width: 20px !important; height: 20px !important; margin-right: 14px !important; }
#guide-wrapper ytmusic-guide-entry-renderer[active] .title, tp-yt-app-drawer ytmusic-guide-entry-renderer[active] .title { font-weight: 600 !important; }
ytmusic-guide-section-renderer #divider, ytmusic-guide-renderer #divider, ytmusic-guide-renderer hr {
  border-color: var(--au-border) !important; background: var(--au-border) !important; opacity: 1 !important; }
ytmusic-guide-section-renderer .title-group, ytmusic-guide-section-renderer #header { color: var(--au-text-3) !important; }
/* Sign-in now lives in Settings → Account. */
ytmusic-guide-signin-promo-renderer { display: none !important; }
ytmusic-pivot-bar-item-renderer.iron-selected, ytmusic-pivot-bar-item-renderer[aria-selected="true"] { color: var(--au-accent) !important; }

/* ---- Search ---- */
ytmusic-search-box #input-box, ytmusic-search-box .search-box, ytmusic-search-box[opened] .search-box,
ytmusic-search-box #suggestion-list { background: var(--au-surface-alt) !important; border-color: var(--au-border) !important; }
ytmusic-search-box .search-box, ytmusic-search-box #input-box { border-radius: var(--au-radius-sm) !important; }
ytmusic-search-box input, ytmusic-search-box #input { color: var(--au-text) !important; caret-color: var(--au-accent) !important; }
ytmusic-search-suggestion:hover, ytmusic-search-suggestion[selected] { background: var(--au-hover) !important; }

/* ---- Menus, dialogs, toasts ---- */
ytmusic-menu-popup-renderer, ytmusic-multi-page-menu-renderer, tp-yt-paper-listbox#items, ytmusic-notification-action-renderer,
tp-yt-iron-dropdown #contentWrapper > *, ytmusic-popup-container tp-yt-iron-dropdown tp-yt-paper-listbox {
  background: var(--au-menu-bg) !important; color: var(--au-text) !important; ${glass} }
ytmusic-menu-popup-renderer, ytmusic-multi-page-menu-renderer { border: 1px solid var(--au-border) !important;
  border-radius: var(--au-radius) !important; box-shadow: 0 16px 48px rgba(0,0,0,.5) !important; overflow: hidden; }
ytmusic-menu-navigation-item-renderer:hover, ytmusic-menu-service-item-renderer:hover, ytmusic-toggle-menu-service-item-renderer:hover,
ytmusic-menu-service-item-download-renderer:hover, tp-yt-paper-item:focus:not([disabled]) { background: var(--au-hover) !important; }
tp-yt-paper-dialog, ytmusic-dialog, yt-dialog-view-model, ytmusic-add-to-playlist-renderer, ytmusic-playlist-form {
  background: var(--au-surface) !important; color: var(--au-text) !important; border-radius: var(--au-radius) !important; }
tp-yt-paper-toast, #toast { background: var(--au-surface-alt) !important; color: var(--au-text) !important;
  border-radius: var(--au-radius-sm) !important; border: 1px solid var(--au-border) !important; }

/* ---- Chips ---- */
ytmusic-chip-cloud-chip-renderer .gradient-box, ytmusic-chip-cloud-chip-renderer a, ytmusic-chip-cloud-chip-renderer button {
  background: var(--au-surface-alt) !important; border-color: var(--au-border) !important; border-radius: var(--au-radius-sm) !important; }
ytmusic-chip-cloud-chip-renderer:hover .gradient-box { background: var(--au-active) !important; }
ytmusic-chip-cloud-chip-renderer[is-selected] .gradient-box, ytmusic-chip-cloud-chip-renderer[is-selected] a,
ytmusic-chip-cloud-chip-renderer[is-selected] button { background: var(--au-accent) !important; border-color: var(--au-accent) !important; }
ytmusic-chip-cloud-chip-renderer[is-selected] yt-formatted-string, ytmusic-chip-cloud-chip-renderer[is-selected] .text { color: var(--au-accent-text) !important; }

/* ---- Lists, cards, queue ---- */
ytmusic-responsive-list-item-renderer { border-radius: var(--au-radius-sm); }
ytmusic-responsive-list-item-renderer:hover, ytmusic-player-queue-item:hover { background: var(--au-hover) !important; }
ytmusic-player-queue-item[selected], ytmusic-player-queue-item[play-button-state="playing"],
ytmusic-player-queue-item[play-button-state="paused"] { background: var(--au-accent-soft) !important; }
ytmusic-player-queue-item { border-radius: var(--au-radius-sm) !important; }
ytmusic-two-row-item-renderer .image-wrapper:not(.circle):not([class*="circle"]),
ytmusic-two-row-item-renderer .image-wrapper:not(.circle):not([class*="circle"]) img,
ytmusic-player-bar .image, ytmusic-player-bar img.image, #song-image img, ytmusic-player #song-image,
ytmusic-detail-header-renderer #thumbnail img, ytmusic-responsive-header-renderer ytmusic-thumbnail-renderer img {
  border-radius: var(--au-radius-sm) !important; }
ytmusic-player #song-image, ytmusic-player #song-image img { border-radius: var(--au-radius) !important; }

/* ---- Buttons ---- */
yt-button-shape .yt-spec-button-shape-next--filled.yt-spec-button-shape-next--mono,
yt-button-shape .yt-spec-button-shape-next--filled.yt-spec-button-shape-next--call-to-action,
.yt-spec-button-shape-next--call-to-action.yt-spec-button-shape-next--filled {
  background: var(--au-accent) !important; color: var(--au-accent-text) !important; }
yt-button-shape .yt-spec-button-shape-next--outline { border-color: var(--au-border) !important; color: var(--au-text) !important; }
/* Tonal buttons take YouTube Music's own (remapped) tokens instead of a forced solid colour: YouTube
   Music keeps placeholder buttons with nothing in them (e.g. in the queue header), and a forced
   background turned those into blank dark boxes. Buttons with no label and no icon stay invisible. */
yt-button-shape .yt-spec-button-shape-next--tonal { color: var(--au-text) !important; }
/* Label and icon always follow the button's own colour (set above to a readable pair). YouTube Music
   colours them from separate tokens, which could match the button's background and leave e.g. the
   queue's "Save" button blank until hovered. */
yt-button-shape button :is(.yt-spec-button-shape-next__button-text-content, .yt-spec-button-shape-next__icon,
  .yt-core-attributed-string, span, yt-icon, .yt-icon-shape) { color: inherit !important; }
yt-button-shape button svg { fill: currentColor; }
yt-button-shape button:not(:has(.yt-spec-button-shape-next__button-text-content:not(:empty), yt-icon, .yt-spec-button-shape-next__icon:not(:empty), img, svg)) {
  background: transparent !important; border-color: transparent !important; box-shadow: none !important; }
yt-button-shape .yt-spec-button-shape-next--tonal:hover, yt-button-shape .yt-spec-button-shape-next--text:hover { background: var(--au-hover) !important; }
ytmusic-like-button-renderer[like-status="LIKE"] #button-shape-like button,
ytmusic-like-button-renderer[like-status="LIKE"] .like { color: var(--au-accent) !important; }

/* ---- Sliders & progress ---- */
ytmusic-player-bar #progress-bar, #progress-bar.ytmusic-player-bar, #volume-slider, #expand-volume-slider,
ytmusic-player-bar tp-yt-paper-slider, ytmusic-player-expanding-menu tp-yt-paper-slider {
  --paper-slider-active-color: var(--au-accent) !important;
  --paper-slider-knob-color: var(--au-accent) !important;
  --paper-slider-knob-start-color: var(--au-accent) !important;
  --paper-slider-knob-start-border-color: var(--au-accent) !important;
  --paper-slider-pin-color: var(--au-accent) !important;
  --paper-slider-secondary-color: color-mix(in srgb, var(--au-text) 28%, transparent) !important;
  --paper-slider-container-color: color-mix(in srgb, var(--au-text) 14%, transparent) !important;
  --paper-progress-active-color: var(--au-accent) !important;
  --paper-progress-secondary-color: color-mix(in srgb, var(--au-text) 28%, transparent) !important;
  --paper-progress-container-color: color-mix(in srgb, var(--au-text) 14%, transparent) !important;
}
tp-yt-paper-slider #primaryProgress, #progress-bar #primaryProgress { background-color: var(--au-accent) !important; }
tp-yt-paper-slider .slider-knob-inner { background-color: var(--au-accent) !important; border-color: var(--au-accent) !important; }
tp-yt-paper-tabs #selectionBar { border-bottom-color: var(--au-accent) !important; }
tp-yt-paper-tab.iron-selected { color: var(--au-text) !important; }
tp-yt-paper-spinner-lite, tp-yt-paper-spinner { --paper-spinner-color: var(--au-accent) !important; }
tp-yt-paper-checkbox { --paper-checkbox-checked-color: var(--au-accent) !important; --paper-checkbox-checkmark-color: var(--au-accent-text) !important; }
tp-yt-paper-toggle-button { --paper-toggle-button-checked-bar-color: var(--au-accent) !important; --paper-toggle-button-checked-button-color: var(--au-accent) !important; }

/* ---- Lyrics, links, selection, scrollbars ---- */
ytmusic-description-shelf-renderer .description, ytmusic-description-shelf-renderer yt-formatted-string { color: var(--au-text) !important; }
a.yt-simple-endpoint:hover, yt-formatted-string a:hover { color: var(--au-text) !important; }
::selection { background: color-mix(in srgb, var(--au-accent) 45%, transparent); color: var(--au-text); }
::-webkit-scrollbar { width: 12px; height: 12px; background: transparent !important; }
::-webkit-scrollbar-track { background: transparent !important; }
::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--au-text) 18%, transparent) !important; border-radius: 12px;
  border: 3px solid transparent !important; background-clip: padding-box !important; }
::-webkit-scrollbar-thumb:hover { background-color: color-mix(in srgb, var(--au-text) 32%, transparent) !important; }
${font}
`;
}

function compile(themeInput) {
  const t = normalize(themeInput);
  const vars = buildVars(t);
  let pageCss = `${PROPERTY_DEFS}\n:root {\n${varsBlock(vars)}\n}\n${BASE_PAGE_CSS}`;
  if (!t.classic) {
    pageCss += themePageCss(t);
    if (t.customCss.trim()) pageCss += `\n/* ---- Custom CSS: ${t.name.replace(/\*\//g, '')} ---- */\n${t.customCss}\n`;
  }
  const hasBackdrop = !t.classic && t.backdrop.type !== 'none';
  return {
    id: t.id,
    theme: t,
    vars,
    pageCss,
    backdrop: hasBackdrop ? { ...t.backdrop } : { type: 'none' },
    viewTransparent: hasBackdrop,
    dynamic: t.classic ? 'off' : t.dynamic
  };
}

module.exports = { compile, normalize, COLOR_KEYS, COLOR_VAR, BASE_PAGE_CSS };
