// Preload for music.youtube.com. Runs in an isolated world: nothing here is exposed to the page.
//  - injects the active theme's CSS before first paint and swaps it live
//  - reports playback state to the main process
//  - executes media commands
//  - adds a Download button to the player bar and a "Download" entry to YouTube Music's own menus
const { ipcRenderer, webFrame } = require('electron');

// ---------------------------------------------------------------------------
// Theme injection
// ---------------------------------------------------------------------------
let themeKey = null;
let dynKey = null;

function setThemeCss(css) {
  const key = css ? webFrame.insertCSS(css, { cssOrigin: 'author' }) : null;
  if (themeKey) webFrame.removeInsertedCSS(themeKey);
  themeKey = key;
}

function setDynamic(vars) {
  const entries = Object.entries(vars || {}).filter(([k, v]) => /^--au-[a-z0-9-]+$/.test(k) && /^#[0-9a-f]{3,8}$/i.test(v));
  const key = entries.length ? webFrame.insertCSS(`:root:root { ${entries.map(([k, v]) => `${k}: ${v};`).join(' ')} }`) : null;
  if (dynKey) webFrame.removeInsertedCSS(dynKey);
  dynKey = key;
}

let qualityChip = { pref: 'auto', label: 'Auto' };

// Ad blocker settings (see main/adblock.js). Banners are hidden with CSS; ads that still start are skipped in tick().
let adblock = { enabled: false, keepPlaying: false };
let adCssKey = null;
function setAdblock(cfg) {
  adblock = { enabled: !!cfg.enabled, keepPlaying: !!cfg.keepPlaying };
  if (adCssKey) { webFrame.removeInsertedCSS(adCssKey); adCssKey = null; }
  if (adblock.enabled && cfg.css) adCssKey = webFrame.insertCSS(cfg.css);
}

try {
  const init = ipcRenderer.sendSync('ytm:init');
  if (init) { setThemeCss(init.css); setDynamic(init.dynamicVars); if (init.quality) qualityChip = init.quality;
    // Ad removal and audio quality work on the page's own requests, so the hook goes in before the page starts.
    if (init.pageHook) webFrame.executeJavaScript(init.pageHook).catch(() => {});
    if (init.adblock) setAdblock(init.adblock); }
} catch (e) { console.warn('[aurora] theme init failed', e); }

ipcRenderer.on('theme:css', (_e, css) => setThemeCss(css));
ipcRenderer.on('theme:dynamic', (_e, vars) => setDynamic(vars));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const $ = (sel, root = document) => root.querySelector(sel);
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const SVG_NS = 'http://www.w3.org/2000/svg';

// The song's own <video>. YouTube Music can have other <video> elements on the page (e.g. ad or
// preview players), so never just take the first one.
function mainVideo() {
  return $('#movie_player video.html5-main-video') || $('#movie_player video') || $('ytmusic-player video') || $('video');
}

// What YouTube Music's player bar shows, e.g. "1:05 / 2:56". Used to sanity-check the video element.
function barTimes() {
  const el = $('ytmusic-player-bar .time-info');
  const m = el && /(\d+(?::\d{2}){1,2})\s*\/\s*(\d+(?::\d{2}){1,2})/.exec(el.textContent);
  if (!m) return null;
  const sec = (t) => t.split(':').reduce((a, n) => a * 60 + Number(n), 0);
  return { position: sec(m[1]), duration: sec(m[2]) };
}

function svgIcon(paths) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}
const DOWNLOAD_ICON = ['M12 15V3', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5'];
const LIST_PLUS_ICON = ['M11 12H3', 'M16 6H3', 'M16 18H3', 'M18 9v6', 'M21 12h-6'];

function upscaleArt(url) {
  if (!url) return '';
  if (/googleusercontent\.com|ggpht\.com/.test(url)) return url.replace(/=[wsh]\d+[^/?#]*$/, '=w544-h544-l90-rj');
  return url;
}

function zoom() { try { return webFrame.getZoomFactor() || 1; } catch { return 1; } }

// ---------------------------------------------------------------------------
// Playback state
// ---------------------------------------------------------------------------
let lastSig = '';
let lastPosSent = 0;
let lastTitleKey = '';
let videoId = '';
let boundVideo = null;

function readState() {
  const v = mainVideo();
  const bar = $('ytmusic-player-bar');
  const md = navigator.mediaSession && navigator.mediaSession.metadata;
  const title = (md && md.title) || text(bar && $('.title', bar));
  let artist = md && md.artist;
  if (!artist && bar) {
    const by = $('.byline', bar);
    artist = by ? text(by).split(' • ')[0] : '';
  }
  const album = (md && md.album) || '';
  let art = '';
  if (md && md.artwork && md.artwork.length) art = md.artwork[md.artwork.length - 1].src;
  if (!art && bar) { const img = $('img.image', bar) || $('.image img', bar) || $('img', bar); art = img ? img.src : ''; }
  // The URL is only a hint (it can lag behind the player); the page's player API is authoritative.
  const titleKey = `${title}|${artist}`;
  if (titleKey !== lastTitleKey) {
    lastTitleKey = titleKey;
    videoId = new URLSearchParams(location.search).get('v') || '';
    resolveVideoId(titleKey);
  }
  // Sign-in state, read from YouTube Music's (hidden) top bar.
  const nav = $('ytmusic-nav-bar');
  const signInLink = nav && $('.sign-in-link, a[href*="ServiceLogin"]', nav);
  const avatar = nav && $('ytmusic-settings-button img', nav);
  const account = signInLink ? { signedIn: false, avatar: '' }
    : avatar && avatar.src ? { signedIn: true, avatar: avatar.src } : { signedIn: null, avatar: '' };
  const likeEl = bar && $('ytmusic-like-button-renderer', bar);
  const volEl = bar && $('#volume-slider', bar);
  const hasMedia = !!(v && (title || v.currentSrc));
  return {
    videoId,
    title: title || '',
    artist: artist || '',
    album,
    art: upscaleArt(art),
    isPlaying: hasMedia ? (!v.paused && !v.ended && v.readyState > 1) || (navigator.mediaSession && navigator.mediaSession.playbackState === 'playing' && !v.paused) : false,
    ...songTimes(v),
    likeStatus: (likeEl && likeEl.getAttribute('like-status')) || 'INDIFFERENT',
    volume: volEl && volEl.getAttribute('value') !== null ? Number(volEl.getAttribute('value')) : (v ? Math.round(v.volume * 100) : 100),
    url: location.href,
    account
  };
}

// Position and length of the song. The video element is precise, but if its length disagrees with
// what YouTube Music's player bar shows, the bar wins (the element would then be the wrong one).
function songTimes(v) {
  const pos = v && Number.isFinite(v.currentTime) ? v.currentTime : 0;
  const dur = v && Number.isFinite(v.duration) ? v.duration : 0;
  const bar = barTimes();
  if (bar && bar.duration > 0 && Math.abs(bar.duration - dur) > 2) {
    // Keep sub-second precision when the element still agrees on the position.
    return { position: Math.abs(pos - bar.position) < 2 ? pos : bar.position, duration: bar.duration };
  }
  return { position: pos, duration: dur };
}

// The page's own player API lives in the main world; ask it once per track.
function resolveVideoId(key) {
  webFrame.executeJavaScript(`(() => { const p = document.getElementById('movie_player'); const d = p && p.getVideoData ? p.getVideoData() : null; return d && d.video_id ? d.video_id : ''; })()`)
    .then((id) => { if (id && key === lastTitleKey) { videoId = id; report(true); } })
    .catch(() => {});
}

function report(force = false) {
  let s;
  try { s = readState(); } catch { return; }
  const sig = [s.videoId, s.title, s.artist, s.art, s.isPlaying, s.likeStatus, Math.round(s.duration), s.volume, s.account.signedIn, s.account.avatar].join('|');
  const now = Date.now();
  if (force || sig !== lastSig || (s.isPlaying && now - lastPosSent > 1000)) {
    lastSig = sig;
    lastPosSent = now;
    ipcRenderer.send('ytm:state', s);
  }
}

function bindVideo() {
  const v = mainVideo();
  if (!v || v === boundVideo) return;
  boundVideo = v;
  for (const ev of ['play', 'playing', 'pause', 'ended', 'loadedmetadata', 'durationchange', 'seeked', 'volumechange', 'emptied']) {
    v.addEventListener(ev, () => report(true));
  }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------
function clickFirst(selectors) {
  for (const sel of selectors) {
    const el = $(sel);
    if (el) { el.click(); return true; }
  }
  return false;
}

ipcRenderer.on('player:command', (_e, { cmd, value }) => {
  const v = mainVideo();
  switch (cmd) {
    case 'playPause':
      if (!clickFirst(['ytmusic-player-bar #play-pause-button', 'ytmusic-player-bar .play-pause-button']) && v) {
        if (v.paused) v.play(); else v.pause();
      }
      break;
    case 'play': if (v && v.paused) clickFirst(['ytmusic-player-bar #play-pause-button']) || v.play(); break;
    case 'pause': if (v && !v.paused) clickFirst(['ytmusic-player-bar #play-pause-button']) || v.pause(); break;
    case 'next': clickFirst(['ytmusic-player-bar .next-button', 'ytmusic-player-bar [aria-label="Next"]']); break;
    case 'previous': clickFirst(['ytmusic-player-bar .previous-button', 'ytmusic-player-bar [aria-label="Previous"]']); break;
    case 'like':
      clickFirst(['ytmusic-player-bar ytmusic-like-button-renderer #button-shape-like button', 'ytmusic-player-bar ytmusic-like-button-renderer .like',
        'ytmusic-player-bar ytmusic-like-button-renderer button[aria-label*="like" i]:not([aria-label*="dislike" i])']);
      break;
    case 'dislike':
      clickFirst(['ytmusic-player-bar ytmusic-like-button-renderer #button-shape-dislike button', 'ytmusic-player-bar ytmusic-like-button-renderer .dislike']);
      break;
    case 'shuffle': clickFirst(['ytmusic-player-bar .shuffle']); break;
    case 'repeat': clickFirst(['ytmusic-player-bar .repeat']); break;
    case 'seek': if (v && Number.isFinite(Number(value))) v.currentTime = Math.max(0, Number(value)); break;
    default:
  }
  setTimeout(() => report(true), 250);
});

// ---------------------------------------------------------------------------
// Download button in the player bar
// ---------------------------------------------------------------------------
let dlActive = 0;

function ensureDownloadButton() {
  const bar = $('ytmusic-player-bar');
  if (!bar || $('.au-dl-btn', bar)) return;
  const mid = $('.middle-controls-buttons', bar);
  const right = $('.right-controls-buttons', bar);
  if (!mid && !right) return;
  const btn = document.createElement('button');
  btn.className = 'au-dl-btn';
  btn.type = 'button';
  btn.title = 'Download this song (right-click to choose a format)';
  btn.setAttribute('aria-label', 'Download this song');
  btn.appendChild(svgIcon(DOWNLOAD_ICON));
  btn.addEventListener('click', (e) => { e.stopPropagation(); ipcRenderer.send('ytm:download', {}); });
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    const r = btn.getBoundingClientRect();
    ipcRenderer.send('ytm:downloadMenu', { x: r.left * zoom(), y: r.top * zoom() });
  });
  if (mid) {
    const like = $('ytmusic-like-button-renderer', mid);
    if (like) like.after(btn); else mid.prepend(btn);
  } else {
    right.prepend(btn);
  }
  btn.classList.toggle('au-busy', dlActive > 0);
  // Aurora playlists (saved on this PC; no Google account needed).
  const add = document.createElement('button');
  add.className = 'au-dl-btn au-pl-btn';
  add.type = 'button';
  add.title = 'Add to an Aurora playlist';
  add.setAttribute('aria-label', 'Add to an Aurora playlist');
  add.appendChild(svgIcon(LIST_PLUS_ICON));
  add.addEventListener('click', (e) => {
    e.stopPropagation();
    const r = add.getBoundingClientRect();
    ipcRenderer.send('ytm:playlistMenu', { current: true, x: r.left * zoom(), y: r.top * zoom() });
  });
  btn.after(add);
}

// ---------------------------------------------------------------------------
// Playback quality chip next to the download button
// ---------------------------------------------------------------------------
function ensureQualityButton() {
  const bar = $('ytmusic-player-bar');
  const dl = bar && $('.au-dl-btn', bar);
  if (!dl || $('.au-q-btn', bar)) return;
  const btn = document.createElement('button');
  btn.className = 'au-q-btn';
  btn.type = 'button';
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const r = btn.getBoundingClientRect();
    ipcRenderer.send('ytm:qualityMenu', { x: r.left * zoom(), y: r.top * zoom() });
  });
  dl.after(btn);
  renderQualityButton();
}

function renderQualityButton() {
  const b = $('.au-q-btn');
  if (!b) return;
  b.textContent = qualityChip.label;
  b.classList.toggle('au-q-set', qualityChip.pref !== 'auto');
  b.title = `Playback quality: ${qualityChip.label}`;
  b.setAttribute('aria-label', b.title);
}

ipcRenderer.on('ytm:adblock', (_e, cfg) => { if (cfg) setAdblock(cfg); });

// ---------------------------------------------------------------------------
// One top bar: Aurora's title bar drives YouTube Music's hidden one.
// ---------------------------------------------------------------------------
const clickIn = (sels) => { for (const sel of sels) { const el = $(sel); if (el) { el.click(); return true; } } return false; };

function guideVisible() {
  const layout = $('ytmusic-app-layout');
  if (layout && layout.hasAttribute('guide-persistent-and-visible')) return true;
  const drawer = $('tp-yt-app-drawer#guide, tp-yt-app-drawer');
  if (drawer && drawer.hasAttribute('opened') && !drawer.hasAttribute('persistent')) return true;
  const w = $('#guide-wrapper');
  if (w) { const r = w.getBoundingClientRect(); if (r.width > 150 && r.left >= 0 && getComputedStyle(w).visibility !== 'hidden') return true; }
  return false;
}
ipcRenderer.on('ytm:guide', (_e, opts = {}) => {
  // { show: true } only opens it: toggling would close a menu that's already showing.
  if (opts && opts.show && guideVisible()) return;
  clickIn(['ytmusic-nav-bar #guide-button button', 'ytmusic-nav-bar #guide-button', 'ytmusic-nav-bar [aria-label="Guide"]']);
});

ipcRenderer.on('ytm:search', (_e, q) => {
  // YouTube Music's own search box is hidden with its top bar and ignores synthetic key presses,
  // so navigate the way its search suggestions do; reload to the results page as a fallback.
  webFrame.executeJavaScript(`(() => {
    const app = document.querySelector('ytmusic-app');
    if (app) app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint: { searchEndpoint: { query: ${JSON.stringify(q)} } } } }));
  })()`).catch(() => {});
  setTimeout(() => {
    if (!location.pathname.startsWith('/search') || new URLSearchParams(location.search).get('q') !== q) {
      location.assign(`/search?q=${encodeURIComponent(q)}`);
    }
  }, 1500);
});

// Search suggestions: the title bar sits above this page, so the dropdown is drawn here, just under it.
let suggestBox = null;
ipcRenderer.on('ytm:suggestUI', (_e, ui) => {
  if (!ui || !ui.items || !ui.items.length) { suggestBox?.remove(); suggestBox = null; return; }
  if (!suggestBox) {
    suggestBox = document.createElement('div');
    suggestBox.id = 'au-suggest';
    suggestBox.setAttribute('role', 'listbox');
    suggestBox.addEventListener('mousedown', (e) => {
      const row = e.target.closest('[data-q]');
      if (!row) return;
      e.preventDefault();
      ipcRenderer.send('ytm:suggestPick', row.dataset.q);
    });
    (document.body || document.documentElement).append(suggestBox);
  }
  suggestBox.style.left = `${Math.max(4, ui.x)}px`;
  suggestBox.style.width = `${Math.max(200, ui.width)}px`;
  const typed = String(ui.typed || '').toLowerCase();
  suggestBox.replaceChildren(...ui.items.map((text, i) => {
    const row = document.createElement('div');
    row.className = 'au-sg-row' + (i === ui.active ? ' on' : '');
    row.dataset.q = text;
    row.setAttribute('role', 'option');
    const head = typed && text.toLowerCase().startsWith(typed) ? text.slice(0, typed.length) : '';
    const s1 = document.createElement('span'); s1.textContent = head;
    const s2 = document.createElement('b'); s2.textContent = text.slice(head.length);
    row.append(s1, s2);
    return row;
  }));
});

ipcRenderer.on('ytm:signIn', () => {
  if (!clickIn(['ytmusic-nav-bar a.sign-in-link', 'ytmusic-nav-bar .sign-in-link', 'ytmusic-nav-bar a[href*="ServiceLogin"]'])) {
    location.assign('https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=' +
      encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&next=https%3A%2F%2Fmusic.youtube.com%2F'));
  }
});

ipcRenderer.on('ytm:accountMenu', () => {
  clickIn(['ytmusic-nav-bar ytmusic-settings-button button', 'ytmusic-nav-bar ytmusic-settings-button tp-yt-paper-icon-button', 'ytmusic-nav-bar ytmusic-settings-button']);
});

// "/" focuses search on YouTube Music; send it to the title bar's search box instead.
window.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.altKey || e.metaKey) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  ipcRenderer.send('ytm:focusSearch');
}, true);

// ---------------------------------------------------------------------------
// Smooth seek bar: YouTube Music only moves it about once a second; glide it between updates instead.
// ---------------------------------------------------------------------------
const GLIDE_MS = 500; // = the main loop's interval
let lastRatio = -1;
let windowFocused = true;
ipcRenderer.on('ytm:focus', (_e, on) => { windowFocused = !!on; });
function smoothProgress() {
  try {
    const bar = $('ytmusic-player-bar #progress-bar');
    const v = mainVideo();
    if (!bar || !v || v.paused || !Number.isFinite(v.duration) || v.duration <= 0 ||
        bar.hasAttribute('dragging') || bar.classList.contains('dragging') || document.hidden || !windowFocused) {
      // Not gliding: hand the bar back to YouTube Music as it was.
      const p = bar && (bar.shadowRoot || bar).querySelector('#primaryProgress');
      if (p && lastRatio >= 0) p.style.transition = '';
      lastRatio = -1;
      return;
    }
    const root = bar.shadowRoot || bar;
    const progress = root.querySelector('#primaryProgress');
    const knob = root.querySelector('#sliderKnob');
    const t = songTimes(v);
    if (!t.duration) return;
    // Aim where the song will be when the glide ends, so the bar is on time rather than behind.
    const r = Math.min(1, Math.max(0, (t.position + (GLIDE_MS / 1000) * (v.playbackRate || 1)) / t.duration));
    const jump = lastRatio < 0 || r < lastRatio || r - lastRatio > 0.05; // seek or new song: snap, don't sweep
    // Glide a whole screen pixel at a time: same look as 60 fps (the bar moves a few px a second), far fewer frames.
    const px = Math.max(1, Math.round((r - lastRatio) * bar.getBoundingClientRect().width * (window.devicePixelRatio || 1)));
    lastRatio = r;
    if (progress) {
      progress.style.transition = jump ? 'none' : `transform ${GLIDE_MS}ms steps(${px}, end)`;
      progress.style.transform = `scaleX(${r})`;
    }
    if (knob) knob.style.left = `${r * 100}%`;
  } catch { /* player not ready */ }
}

// ---------------------------------------------------------------------------
// Ad fallback: if an ad starts anyway, skip it. "Are you still listening?": keep playing.
// ---------------------------------------------------------------------------
let adActive = false;
let mutedBeforeAd = false;
function handleAds() {
  if (!adblock.enabled && !adblock.keepPlaying) return;
  const player = document.getElementById('movie_player');
  const v = mainVideo();
  if (adblock.enabled && player && player.classList.contains('ad-showing')) {
    if (!adActive) { adActive = true; mutedBeforeAd = !!(v && v.muted); ipcRenderer.send('ytm:adSkipped'); }
    const skip = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, button[id^="skip-button"]');
    if (skip) skip.click();
    if (v) {
      v.muted = true;
      if (Number.isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.1) v.currentTime = v.duration;
    }
  } else if (adActive) {
    adActive = false;
    if (v && !mutedBeforeAd) v.muted = false;
  }
  if (adblock.keepPlaying) {
    const there = document.querySelector('ytmusic-you-there-renderer');
    if (there && there.offsetParent !== null) {
      const btn = there.querySelector('button, tp-yt-paper-button, yt-button-renderer');
      if (btn) btn.click();
      if (v && v.paused) v.play().catch(() => {});
    }
  }
}

ipcRenderer.on('ytm:quality', (_e, chip) => {
  if (chip && typeof chip.label === 'string') { qualityChip = chip; renderQualityButton(); }
});

ipcRenderer.on('ytm:downloads', (_e, { active }) => {
  dlActive = active;
  const b = $('.au-dl-btn');
  if (b) b.classList.toggle('au-busy', active > 0);
});

// ---------------------------------------------------------------------------
// "Download" entry inside YouTube Music's own popup menus
// ---------------------------------------------------------------------------
let menuTarget = null;
const ROW_SEL = 'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer, ytmusic-player-bar, ytmusic-detail-header-renderer, ytmusic-responsive-header-renderer, ytmusic-immersive-header-renderer, ytmusic-card-shelf-renderer, ytmusic-player-queue-item';
const LINK_SEL = 'a[href*="watch?v="], a[href*="playlist?list="], a[href*="browse/MPREb"], a[href*="browse/VL"]';

function targetFrom(el) {
  const row = el && el.closest && el.closest(ROW_SEL);
  if (!row) return null;
  const tag = row.tagName.toLowerCase();
  if (tag === 'ytmusic-player-bar') return { current: true, title: text($('.title', row)) };
  if (/header-renderer$/.test(tag)) {
    if (/[?&]list=|\/browse\/(MPREb|VL)|\/playlist/.test(location.href)) return { url: location.href, title: text($('h1, h2, .title', row)) };
    return null;
  }
  const a = $(LINK_SEL, row);
  if (!a) return null;
  const url = new URL(a.getAttribute('href'), location.href);
  const sub = text($('.secondary-flex-columns yt-formatted-string, .subtitle, .sub, .byline', row));
  const img = $('img', row);
  return {
    url: url.href,
    title: text($('.title', row)) || text(a),
    videoId: url.pathname.endsWith('/watch') ? url.searchParams.get('v') || '' : '',
    artist: sub.split(/\s+[•·]\s+/)[0] || '',
    art: img && /^https?:/.test(img.src) ? img.src : ''
  };
}

function rememberTarget(e) {
  const t = targetFrom(e.target);
  menuTarget = t ? { ...t, at: Date.now() } : null;
}
document.addEventListener('click', (e) => {
  if (e.target.closest && e.target.closest('ytmusic-menu-renderer, ytmusic-menu-renderer *, [aria-label="Action menu"], [aria-label="More actions"]')) rememberTarget(e);
}, true);
document.addEventListener('contextmenu', rememberTarget, true);

function injectMenuItem() {
  if (!menuTarget || Date.now() - menuTarget.at > 2500) return;
  const popup = [...document.querySelectorAll('ytmusic-menu-popup-renderer')].find((p) => p.offsetParent !== null);
  if (!popup) return;
  const list = $('tp-yt-paper-listbox#items', popup) || $('#items', popup) || popup;
  if ($('.au-menu-item', list)) return;
  const target = menuTarget;
  const item = document.createElement('div');
  item.className = 'au-menu-item';
  item.setAttribute('role', 'menuitem');
  item.tabIndex = 0;
  item.appendChild(svgIcon(DOWNLOAD_ICON));
  const label = document.createElement('span');
  label.textContent = target.current || /watch\?v=/.test(target.url || '') ? 'Download song…' : 'Download all…';
  item.appendChild(label);
  item.addEventListener('click', (e) => {
    e.stopPropagation();
    const r = item.getBoundingClientRect();
    document.body.click(); // closes YouTube Music's menu
    ipcRenderer.send('ytm:downloadMenu', { x: r.left * zoom(), y: r.top * zoom(), url: target.url, title: target.title });
  });
  list.prepend(item);
  if (target.current || target.videoId) {
    const pl = document.createElement('div');
    pl.className = 'au-menu-item';
    pl.setAttribute('role', 'menuitem');
    pl.tabIndex = 0;
    pl.appendChild(svgIcon(LIST_PLUS_ICON));
    const l2 = document.createElement('span');
    l2.textContent = 'Add to Aurora playlist…';
    pl.appendChild(l2);
    pl.addEventListener('click', (e) => {
      e.stopPropagation();
      const r = pl.getBoundingClientRect();
      document.body.click();
      ipcRenderer.send('ytm:playlistMenu', {
        current: !!target.current, videoId: target.videoId, title: target.title, artist: target.artist, art: target.art,
        x: r.left * zoom(), y: r.top * zoom()
      });
    });
    item.after(pl);
  }
}

// YouTube Music's own "Download" item is Premium-only offline storage inside the
// site, and sits right under Aurora's real download item. Hide it so there's one.
const NATIVE_DL_ITEM = 'ytmusic-menu-service-item-download-renderer';
function hideNativeDownload() {
  for (const popup of document.querySelectorAll('ytmusic-menu-popup-renderer')) {
    const list = $('#items', popup) || popup;
    for (const el of list.children) {
      if (el.classList.contains('au-menu-item') || el.dataset.auHidden) continue;
      const labelled = [...el.querySelectorAll('*')].some((n) => !n.children.length
        && /^(remove )?download$/i.test((n.textContent || '').trim()));
      if (el.matches(NATIVE_DL_ITEM) || labelled) {
        el.style.setProperty('display', 'none', 'important');
        el.dataset.auHidden = '1';
      }
    }
  }
}

let popupObserver = null;
function watchPopups() {
  const container = $('ytmusic-popup-container');
  if (!container || popupObserver) return;
  popupObserver = new MutationObserver(() => { hideNativeDownload(); injectMenuItem(); });
  popupObserver.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'aria-hidden'] });
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
let toastTimer = null;
ipcRenderer.on('ytm:toast', (_e, { text: msg }) => {
  let t = $('#au-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'au-toast';
    const dot = document.createElement('span'); dot.className = 'au-dot';
    const span = document.createElement('span'); span.className = 'au-text';
    t.append(dot, span);
    document.body.appendChild(t);
  }
  $('.au-text', t).textContent = msg;
  t.classList.add('au-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('au-show'), 2600);
});

// ---------------------------------------------------------------------------
// Sidebar: Aurora Library takes the place of YouTube Music's Library (which needs sign-in)
// ---------------------------------------------------------------------------
const LIBRARY_ICON = ['m16 6 4 14', 'M12 6v14', 'M8 8v12', 'M4 4v16'];
let guideMarkPending = false;
function ensureGuideLibrary() {
  const entries = document.querySelectorAll('ytmusic-guide-entry-renderer');
  if (!entries.length) return;
  // Find YouTube Music's Library entry by where it leads (page world), else by its label.
  if (!guideMarkPending) {
    guideMarkPending = true;
    webFrame.executeJavaScript(`(() => {
      for (const e of document.querySelectorAll('ytmusic-guide-entry-renderer:not([au-ytlib])')) {
        const d = e.data || (e.__data && e.__data.data) || {};
        const ep = d.navigationEndpoint || {};
        if ((ep.browseEndpoint && ep.browseEndpoint.browseId === 'FEmusic_library_landing')) e.setAttribute('au-ytlib', '');
      }
    })()`).catch(() => {}).finally(() => { guideMarkPending = false; });
  }
  for (const e of entries) {
    if (e.hasAttribute('au-ytlib')) continue;
    const label = text($('.title, yt-formatted-string', e));
    const href = ($('a[href]', e) || {}).getAttribute?.('href') || '';
    if (/^library$/i.test(label) || /(^|\/)library$/.test(href)) e.setAttribute('au-ytlib', '');
  }
  for (const yl of document.querySelectorAll('ytmusic-guide-entry-renderer[au-ytlib]')) {
    const next = yl.nextElementSibling;
    if (next && next.classList.contains('au-guide-entry')) continue;
    const item = document.createElement('div');
    item.className = 'au-guide-entry';
    item.setAttribute('role', 'link');
    item.tabIndex = 0;
    item.title = 'Aurora Library: downloaded songs and your playlists (Ctrl+Shift+L)';
    const ic = svgIcon(LIBRARY_ICON);
    ic.classList.add('au-guide-icon');
    const label = document.createElement('span');
    label.className = 'au-guide-title';
    label.textContent = 'Library';
    item.append(ic, label);
    const open = () => {
      ipcRenderer.send('ytm:openLibrary');
      // Narrow windows: close the slide-out menu.
      webFrame.executeJavaScript(`(() => { const d = document.querySelector('tp-yt-app-drawer#guide, tp-yt-app-drawer'); if (d && !d.persistent && d.opened && d.close) d.close(); })()`).catch(() => {});
    };
    item.addEventListener('click', open);
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    yl.after(item);
  }
}
ipcRenderer.on('ytm:libraryOpen', (_e, isOpen) => {
  document.documentElement.toggleAttribute('au-library-open', !!isOpen);
});

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
function tick() {
  try {
    bindVideo();
    ensureDownloadButton();
    ensureQualityButton();
    ensureGuideLibrary();
    handleAds();
    watchPopups();
    smoothProgress();
    report();
  } catch (e) { /* page still booting */ }
}

window.addEventListener('DOMContentLoaded', () => {
  tick();
  setInterval(tick, 500);
});


// ---------------------------------------------------------------------------
// Aurora playlists: play a given song, and report when it ends or is skipped
// ---------------------------------------------------------------------------
// The page player's API lives in the page's own world, not in this isolated one.
function currentId() {
  return webFrame.executeJavaScript(`(() => {
    try { const p = document.getElementById('movie_player'); const d = p && p.getVideoData && p.getVideoData(); return (d && d.video_id) || ''; } catch (e) { return ''; }
  })()`).catch(() => '').then((id) => id || new URLSearchParams(location.search).get('v') || '');
}
ipcRenderer.on('ytm:playVideo', (_e, videoId) => {
  if (!/^[\w-]{6,20}$/.test(videoId)) return;
  // In-app navigation, as YouTube Music does when you click a song; full load as a fallback.
  // Dispatched from the page's own world: an event's detail doesn't cross from this isolated one.
  webFrame.executeJavaScript(`(() => {
    const app = document.querySelector('ytmusic-app');
    if (app) app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint: { watchEndpoint: { videoId: ${JSON.stringify(videoId)} } } } }));
  })()`).catch(() => {});
  setTimeout(async () => {
    if ((await currentId()) !== videoId) location.assign(`/watch?v=${encodeURIComponent(videoId)}`);
  }, 2500);
});
// 'ended' doesn't bubble, but a capturing listener on the document still sees it.
let lastEndSent = 0;
function sendTrackEvent(type) {
  currentId().then((videoId) => ipcRenderer.send('ytm:trackEvent', { type, videoId }));
}
document.addEventListener('ended', (e) => {
  if (e.target !== mainVideo()) return;
  lastEndSent = Date.now();
  sendTrackEvent('ended');
}, true);
document.addEventListener('timeupdate', (e) => {
  const v = e.target;
  if (v !== mainVideo() || !v.duration || adActive) return;
  // YouTube Music sometimes moves on just before 'ended'.
  if (v.duration - v.currentTime < 0.35 && Date.now() - lastEndSent > 3000) { lastEndSent = Date.now(); sendTrackEvent('ended'); }
}, true);
document.addEventListener('click', (e) => {
  const bar = e.target.closest && e.target.closest('ytmusic-player-bar');
  if (!bar) return;
  if (e.target.closest('.next-button, [aria-label="Next"]')) sendTrackEvent('next');
  else if (e.target.closest('.previous-button, [aria-label="Previous"]')) sendTrackEvent('prev');
}, true);
