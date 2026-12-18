// Aurora Music — unofficial YouTube Music desktop client.
const path = require('path');
const fs = require('fs');
const { app, ipcMain, dialog, shell, Notification, nativeImage, net, BrowserWindow, Menu, session } = require('electron');
const { Store } = require('./store');
const { ThemeManager } = require('./themes/ThemeManager');
const { MainWindow, TITLEBAR_H, HOME_URL, PARTITION } = require('./window');
const { Player, QUALITY_LABELS, QUALITY_PREFS } = require('./player');
const { Binaries } = require('./downloads/binaries');
const { DownloadManager, classify } = require('./downloads/DownloadManager');
const { publicFormats, getFormat } = require('./downloads/formats');
const { AppTray } = require('./tray');
const { Taskbar } = require('./taskbar');
const { MiniPlayer } = require('./mini');
const { Library } = require('./library');
const { Playlists } = require('./playlists');
const { Shortcuts, SHORTCUT_LABELS } = require('./shortcuts');
const { Updater } = require('./updater');
const { AUDIO_PREFS, AUDIO_LABELS, AUDIO_HINTS, describeAudio } = require('./audioQuality');
const { pageHookSource } = require('./pageHook');
const { BLOCKED_URLS, COSMETIC_CSS } = require('./adblock');

const IS_WIN = process.platform === 'win32';
const DEV = process.argv.includes('--dev') || !!process.env.AURORA_DEV;
const START_HIDDEN = process.argv.includes('--hidden');

app.setName('Aurora Music');
if (IS_WIN) app.setAppUserModelId('com.auroramusic.desktop');
if (process.env.AURORA_USER_DATA) app.setPath('userData', path.resolve(process.env.AURORA_USER_DATA));

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const store = new Store(app.getPath('userData'));
if (!store.get('general.hardwareAcceleration')) app.disableHardwareAcceleration();
// Media keys and the Windows media overlay (SMTC) work through Chromium's built-in Media Session support.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const ctx = {};

function broadcast(channel, payload) {
  ctx.main?.sendShell(channel, payload);
  ctx.mini?.send(channel, payload);
}

function themePayload(compiled) {
  return {
    id: compiled.id,
    name: compiled.theme.name,
    classic: !!compiled.theme.classic,
    vars: compiled.vars,
    backdrop: compiled.backdrop,
    dynamic: compiled.dynamic,
    previewing: !!ctx.themes.previewTheme
  };
}

function smallArt(url, size = 120) {
  if (!url) return url;
  if (/googleusercontent\.com|ggpht\.com/.test(url)) return `${url.replace(/=[wsh]\d+[^/?#]*$/, '')}=w${size}-h${size}-l90-rj`;
  return url;
}

async function fetchImage(url) {
  try {
    const res = await net.fetch(url);
    if (!res.ok) return null;
    const img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
    return img.isEmpty() ? null : img;
  } catch { return null; }
}

function notify(opts, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ silent: true, ...opts });
  if (onClick) n.on('click', onClick);
  n.show();
}

// ---------------------------------------------------------------------------
// Downloads helpers
// ---------------------------------------------------------------------------
async function downloadCurrent(formatId) {
  if (ctx.player.source === 'local') {
    ctx.main.sendShell('toast', { text: 'This song is already downloaded: it’s playing from your Library.' });
    return null;
  }
  const s = ctx.player.state;
  const id = await ctx.player.currentVideoId();
  if (!id) {
    ctx.main.sendShell('toast', { text: 'Nothing is playing right now.', kind: 'warn' });
    return null;
  }
  return enqueue({ url: `https://music.youtube.com/watch?v=${id}`, formatId, title: s.title, artist: s.artist, thumbnail: s.art, kind: 'track' });
}

function downloadPage(formatId) {
  const url = ctx.main.webContents.getURL();
  const kind = classify(url);
  if (!kind || kind === 'track') {
    ctx.main.sendShell('toast', { text: 'Open an album or playlist page first.', kind: 'warn' });
    return null;
  }
  return enqueue({ url, formatId, kind });
}

// ---- local playlists ----
/** Native "Add to playlist" menu for some songs. `toast` shows the result where the user is. */
function playlistMenu(songs, x, y, toast) {
  const pls = ctx.playlists.list();
  const one = songs.length === 1 ? songs[0] : null;
  const has = (pl) => one && pl.items.some((i) => (one.kind === 'local' ? i.libId === one.libId : i.videoId === one.videoId));
  const addTo = (pl) => {
    const n = ctx.playlists.add(pl.id, songs);
    toast(n ? `Added to “${pl.name}”` : `Already in “${pl.name}”`);
  };
  const items = [
    { label: one ? `Add “${(one.title || 'song').slice(0, 40)}” to…` : `Add ${songs.length} songs to…`, enabled: false },
    { type: 'separator' },
    ...pls.slice(0, 30).map((pl) => ({ label: `${pl.name}  (${pl.items.length})`, type: 'checkbox', checked: !!has(pl), click: () => addTo(pl) })),
    ...(pls.length ? [{ type: 'separator' }] : []),
    { label: 'New playlist', click: () => { const pl = ctx.playlists.create('', songs); toast(`Added to new playlist “${pl.name}” (rename it in Library → Playlists)`); } }
  ];
  ctx.main.popupMenu(items, x, y);
}

/** The song playing in YouTube Music, as a playlist item. */
async function currentYtSong() {
  if (ctx.player.source !== 'ytm') return null;
  const s = ctx.player.sources.ytm;
  const videoId = await ctx.player.currentVideoId();
  if (!videoId || String(videoId).startsWith('local:')) return null;
  return { kind: 'yt', videoId, title: s.title, artist: s.artist, album: s.album, art: s.art, duration: s.duration };
}

function enqueue(req) {
  try {
    const item = ctx.dm.enqueue(req);
    const fmt = getFormat(item.formatId);
    const what = item.title || (item.kind === 'track' ? 'Song' : item.kind === 'album' ? 'Album' : 'Playlist');
    const text = item.duplicate ? `Already downloading “${what}”` : `Downloading “${what}” · ${fmt.label}`;
    ctx.main.sendView('ytm:toast', { text });
    ctx.main.sendShell('dl:added', { id: item.id, text });
    return item;
  } catch (e) {
    ctx.main.sendShell('toast', { text: e.message, kind: 'error' });
    return null;
  }
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function fromApp(e) {
  try { return new URL(e.senderFrame.url).protocol === 'file:'; } catch { return false; }
}
function fromYtm(e) { return ctx.main && e.sender === ctx.main.webContents; }

function handle(channel, fn) {
  ipcMain.handle(channel, async (e, ...args) => {
    if (!fromApp(e)) throw new Error('Forbidden');
    return fn(e, ...args);
  });
}

// ---- ad blocker ----
const adStats = { blocked: 0, skipped: 0 };
function pageHookConfig() {
  return pageHookSource({ audio: store.get('playback.audio'), adblock: store.get('adblock.enabled') });
}
function adblockPayload() {
  return { enabled: !!store.get('adblock.enabled'), keepPlaying: !!store.get('adblock.keepPlaying'), css: COSMETIC_CSS };
}
function setupAdblockNetwork() {
  session.fromPartition(PARTITION).webRequest.onBeforeRequest({ urls: BLOCKED_URLS }, (details, cb) => {
    if (!store.get('adblock.enabled')) return cb({});
    adStats.blocked++;
    cb({ cancel: true });
  });
}
async function adblockStats() {
  const page = await ctx.main.webContents.executeJavaScript('(() => { const s = window.__auroraHook; return s ? s.adsRemoved : 0; })()').catch(() => 0);
  return { enabled: !!store.get('adblock.enabled'), removed: page || 0, blocked: adStats.blocked, skipped: adStats.skipped };
}

// Label for the quality chip in the player bar.
function qualityChip() {
  const q = store.get('playback.quality');
  const a = store.get('playback.audio') || 'auto';
  const parts = [q !== 'auto' ? (QUALITY_LABELS[q] || '').replace(' (4K)', '') : '', a !== 'auto' ? `${AUDIO_LABELS[a]} audio` : ''].filter(Boolean);
  return { pref: q === 'auto' && a === 'auto' ? 'auto' : 'set', label: parts.join(' · ') || 'Auto' };
}

// YouTube Music picks a quality per track, so re-apply the preference once the new track's levels are known.
let qualityTimers = [];
function applyQualitySoon() {
  qualityTimers.forEach(clearTimeout);
  qualityTimers = [600, 2000, 5000].map((ms) => setTimeout(() => ctx.player.applyQuality(store.get('playback.quality')).catch(() => {}), ms));
}

function registerIpc() {
  const { main, player, themes, dm, bins, mini } = ctx;

  // ---- boot / app ----
  handle('app:boot', () => ({
    info: {
      version: app.getVersion(), platform: process.platform, electron: process.versions.electron,
      chrome: process.versions.chrome, node: process.versions.node, isWin: IS_WIN, isMac: process.platform === 'darwin',
      titlebarHeight: TITLEBAR_H, dev: DEV, homeUrl: HOME_URL, userData: app.getPath('userData'),
      defaultDownloadFolder: dm.defaultFolder()
    },
    settings: store.get(),
    theme: themePayload(themes.compiled),
    dynamicVars: themes.dynamicVars,
    player: player.state,
    formats: publicFormats(),
    downloads: dm.list(),
    shortcutLabels: SHORTCUT_LABELS,
    shortcutStatus: ctx.shortcuts.status,
    update: ctx.updater.public()
  }));
  // ---- self-update ----
  handle('adblock:stats', () => adblockStats());
  handle('nav:search', (_e, q) => main.search(q));
  handle('nav:suggest', (_e, q) => main.suggest(q));
  handle('nav:suggestUI', (_e, ui) => main.sendView('ytm:suggestUI', ui));
  handle('account:signIn', () => { main.sendView('ytm:signIn'); main.view.webContents.focus(); });
  handle('account:menu', () => { main.sendView('ytm:accountMenu'); main.view.webContents.focus(); });
  handle('update:check', () => ctx.updater.check());
  handle('update:download', () => ctx.updater.download());
  handle('update:install', () => ctx.updater.install());
  handle('app:openExternal', (_e, url) => main.openExternal(url));
  handle('app:relaunch', () => { app.relaunch(); app.quit(); });
  handle('app:clearData', async () => {
    const r = await dialog.showMessageBox(main.win, {
      type: 'warning', buttons: ['Cancel', 'Sign out & clear'], defaultId: 0, cancelId: 0,
      message: 'Sign out and clear YouTube Music data?',
      detail: 'Removes cookies, cache and local storage for YouTube Music in this app. Your themes, settings and downloads are kept.'
    });
    if (r.response !== 1) return false;
    await session.fromPartition(PARTITION).clearStorageData();
    await session.fromPartition(PARTITION).clearCache();
    main.nav('home');
    return true;
  });

  // ---- window ----
  handle('win:control', (e, action) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (action === 'minimize') w.minimize();
    else if (action === 'maximize') (w.isMaximized() ? w.unmaximize() : w.maximize());
    else if (action === 'close') w.close();
    else if (action === 'fullscreen') w.setFullScreen(!w.isFullScreen());
  });
  handle('nav', (_e, action) => main.nav(action));
  handle('nav:load', (_e, url) => main.loadUrl(url));
  handle('layout:drawer', (_e, width) => main.setDrawer(width));
  handle('layout:overlay', (_e, on) => main.setOverlay(on));

  // ---- player ----
  handle('player:command', (_e, cmd, value) => player.command(cmd, value));
  handle('mini:toggle', () => mini.toggle());
  // ---- offline library ----
  handle('lib:list', () => ctx.library.list());
  handle('lib:scan', () => ctx.library.scan());
  handle('lib:folders', () => ctx.library.folders());
  handle('lib:reveal', (_e, id) => { const t = ctx.library.get(id); if (t) shell.showItemInFolder(t.path); });
  handle('lib:remove', (_e, id, del) => ctx.library.remove(String(id), !!del));
  handle('lib:addFolder', async () => {
    const r = await dialog.showOpenDialog(main.win, { properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return ctx.library.folders();
    const extra = new Set(store.get('library.extraFolders') || []);
    extra.add(r.filePaths[0]);
    store.set('library.extraFolders', [...extra]);
    ctx.library.scan();
    return ctx.library.folders();
  });
  handle('lib:state', (_e, partial) => {
    if (!partial || typeof partial !== 'object') return;
    if (partial.isPlaying && player.source !== 'local') {
      player.ytmCommand('pause');
      player.setSource('local');
    }
    player.update(partial, 'local');
  });
  handle('lib:release', () => player.setSource('ytm'));
  handle('pl:list', () => ctx.playlists.list());
  handle('pl:create', (_e, name, items) => ctx.playlists.create(name, Array.isArray(items) ? items : []));
  handle('pl:rename', (_e, id, name) => ctx.playlists.rename(String(id), name));
  handle('pl:delete', (_e, id) => ctx.playlists.remove(String(id)));
  handle('pl:add', (_e, id, items) => ctx.playlists.add(String(id), Array.isArray(items) ? items : []));
  handle('pl:removeItem', (_e, id, key) => ctx.playlists.removeItem(String(id), String(key)));
  handle('pl:move', (_e, id, from, to) => ctx.playlists.move(String(id), Number(from), Number(to)));
  handle('pl:menu', (_e, songs, x, y) => playlistMenu(Array.isArray(songs) ? songs : [], Number(x) || 0, Number(y) || 0,
    (text) => main.sendShell('toast', { text })));
  handle('pl:addCurrent', async (_e, x, y) => {
    const song = await currentYtSong();
    if (!song) { main.sendShell('toast', { text: 'Play a YouTube Music song first.', kind: 'warn' }); return; }
    playlistMenu([song], Number(x) || 0, Number(y) || 0, (text) => main.sendShell('toast', { text }));
  });
  // Play one YouTube Music song for an Aurora playlist; the shell steps through the list.
  handle('pl:playYt', (_e, videoId) => {
    if (!/^[\w-]{6,20}$/.test(String(videoId))) return false;
    player.setSource('ytm');
    main.sendView('ytm:playVideo', String(videoId));
    return true;
  });
  handle('pl:session', (_e, on) => { player.plSession = !!on; });
  handle('mini:showMain', () => { if (mini.isOpen() && store.get('general.miniHidesMain')) mini.close(); else main.show(); });

  // ---- settings ----
  handle('settings:set', (_e, key, value) => { store.set(key, value); return store.get(); });
  handle('settings:pickFolder', async (_e, current) => {
    const r = await dialog.showOpenDialog(main.win, { properties: ['openDirectory', 'createDirectory'], defaultPath: current || dm.folder() });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('settings:pickFile', async (_e, title) => {
    const r = await dialog.showOpenDialog(main.win, {
      title, properties: ['openFile'], filters: IS_WIN ? [{ name: 'Programs', extensions: ['exe'] }] : []
    });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('settings:openPath', (_e, which) => {
    const p = which === 'themes' ? themes.dir : which === 'downloads' ? dm.folder() : app.getPath('userData');
    fs.mkdirSync(p, { recursive: true });
    return shell.openPath(p);
  });
  handle('shortcuts:status', () => ctx.shortcuts.status);

  // ---- themes ----
  handle('themes:list', () => ({ active: themes.activeId, themes: themes.list() }));
  handle('themes:apply', (_e, id) => themePayload(themes.setActive(id)));
  handle('themes:preview', (_e, theme) => themePayload(themes.preview(theme)));
  handle('themes:endPreview', () => themePayload(themes.endPreview()));
  handle('themes:save', (_e, theme, opts) => themes.save(theme, opts));
  handle('themes:delete', async (_e, id) => {
    const t = themes.get(id);
    if (!t || t.builtin) return false;
    const r = await dialog.showMessageBox(main.win, {
      type: 'question', buttons: ['Cancel', 'Delete'], defaultId: 0, cancelId: 0, message: `Delete the theme “${t.name}”?`
    });
    return r.response === 1 ? themes.remove(id) : false;
  });
  handle('themes:import', async () => {
    const r = await dialog.showOpenDialog(main.win, { title: 'Import theme', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Aurora theme', extensions: ['json', 'auroratheme'] }] });
    if (r.canceled) return null;
    const ids = [];
    for (const f of r.filePaths) {
      try { ids.push(themes.importFile(f)); } catch (e) { dialog.showErrorBox('Could not import theme', `${path.basename(f)}: ${e.message}`); }
    }
    return ids;
  });
  handle('themes:export', async (_e, id) => {
    const t = themes.get(id);
    if (!t) return false;
    const r = await dialog.showSaveDialog(main.win, { title: 'Export theme', defaultPath: `${t.id}.auroratheme`, filters: [{ name: 'Aurora theme', extensions: ['auroratheme', 'json'] }] });
    if (r.canceled || !r.filePath) return false;
    themes.exportFile(id, r.filePath);
    return true;
  });
  handle('themes:pickImage', async () => {
    const r = await dialog.showOpenDialog(main.win, { title: 'Choose a background image', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png'] }] });
    if (r.canceled) return null;
    return themes.imageToDataUrl(r.filePaths[0]);
  });

  // ---- downloads ----
  handle('dl:list', () => dm.list());
  handle('dl:enqueue', (_e, req) => enqueue(req));
  handle('dl:current', (_e, formatId) => downloadCurrent(formatId));
  handle('dl:page', (_e, formatId) => downloadPage(formatId));
  handle('dl:cancel', (_e, id) => dm.cancel(id));
  handle('dl:retry', (_e, id) => dm.retry(id));
  handle('dl:remove', (_e, id) => dm.remove(id));
  handle('dl:clear', () => dm.clearFinished());
  handle('dl:open', (_e, id) => {
    const i = dm.items.find((x) => x.id === id);
    const f = i?.files?.find((p) => fs.existsSync(p));
    return f ? shell.openPath(f) : shell.openPath(i?.folder || dm.folder());
  });
  handle('dl:reveal', (_e, id) => {
    const i = dm.items.find((x) => x.id === id);
    const f = i?.files?.find((p) => fs.existsSync(p));
    if (f) shell.showItemInFolder(f); else shell.openPath(i?.folder || dm.folder());
  });
  handle('dl:openFolder', () => { fs.mkdirSync(dm.folder(), { recursive: true }); return shell.openPath(dm.folder()); });
  handle('dl:tools', (_e, refresh) => bins.status(!!refresh));
  handle('dl:install', async (_e, opts) => {
    try {
      return await bins.install(opts || {}, (p) => main.sendShell('dl:tools-progress', p));
    } finally { main.sendShell('dl:tools-progress', null); }
  });
  handle('dl:updateYtdlp', async () => {
    try {
      return await bins.updateYtDlp((p) => main.sendShell('dl:tools-progress', p));
    } finally { main.sendShell('dl:tools-progress', null); }
  });
  handle('dl:formatMenu', (_e, { x, y, target }) => {
    main.popupFormatMenu({ x, y: y - TITLEBAR_H, title: target === 'page' ? 'Download this page as…' : 'Download current song as…' },
      (formatId) => (target === 'page' ? downloadPage(formatId) : downloadCurrent(formatId)));
  });

  // ---- YouTube Music page preload ----
  ipcMain.on('ytm:init', (e) => {
    e.returnValue = fromYtm(e) ? { css: themes.compiled.pageCss, dynamicVars: themes.dynamicVars, quality: qualityChip(), pageHook: pageHookConfig(), adblock: adblockPayload() } : null;
  });
  ipcMain.on('ytm:state', (e, partial) => {
    if (fromYtm(e) && partial && typeof partial === 'object') player.update(partial);
  });
  ipcMain.on('ytm:download', (e, req = {}) => {
    if (!fromYtm(e)) return;
    if (req.url) enqueue({ url: String(req.url), formatId: req.formatId, title: req.title, artist: req.artist, thumbnail: req.thumbnail });
    else downloadCurrent(req.formatId);
  });
  ipcMain.on('ytm:qualityMenu', async (e, req = {}) => {
    if (!fromYtm(e)) return;
    const info = await player.qualityInfo().catch(() => null);
    const pref = store.get('playback.quality');
    const apref = store.get('playback.audio') || 'auto';
    const levels = (info?.levels || []).filter((l) => QUALITY_LABELS[l] && l !== 'auto');
    const choices = ['auto', ...QUALITY_PREFS.filter((q) => q !== 'auto' && (!levels.length || levels.includes(q)))];
    const playingAudio = describeAudio(info?.codecs);
    const items = [
      { label: 'Audio quality', enabled: false },
      ...AUDIO_PREFS.map((a) => ({
        label: a === 'auto' ? 'Auto (recommended)' : `${AUDIO_LABELS[a]}  ·  ${AUDIO_HINTS[a]}`, type: 'radio', checked: a === apref,
        click: () => store.set('playback.audio', a)
      })),
      { label: playingAudio ? `Playing ${playingAudio}` : 'Changes apply from the next song', enabled: false },
      { type: 'separator' },
      { label: 'Video quality (music videos)', enabled: false },
      ...(levels.length ? choices.map((q) => ({
        label: q === 'auto' ? 'Auto (recommended)' : QUALITY_LABELS[q], type: 'radio', checked: q === pref,
        click: () => store.set('playback.quality', q)
      })) : [{ label: pref === 'auto' ? 'Auto — this song has no video' : `${QUALITY_LABELS[pref]} — this song has no video`, enabled: false }])
    ];
    if (levels.length && info?.current && info.current !== 'unknown') items.push({ label: `Playing ${QUALITY_LABELS[info.current] || info.current}`, enabled: false });
    main.popupMenu(items, req.x, req.y);
  });
  ipcMain.on('ytm:adSkipped', (e) => { if (fromYtm(e)) adStats.skipped++; });
  ipcMain.on('ytm:focusSearch', (e) => { if (fromYtm(e)) main.focusSearch(); });
  ipcMain.on('ytm:suggestPick', (e, q) => { if (fromYtm(e) && typeof q === 'string') main.sendShell('search:pick', q.slice(0, 300)); });
  ipcMain.on('ytm:openLibrary', (e) => { if (fromYtm(e)) main.sendShell('panel:open', 'library:open'); });
  const GUIDE_JS = `const g = [...document.querySelectorAll('#guide-wrapper ytmusic-guide-renderer, tp-yt-app-drawer ytmusic-guide-renderer, ytmusic-guide-renderer')]
      .find((r) => r.querySelector('ytmusic-guide-entry-renderer'));
    const all = g ? [...g.querySelectorAll('ytmusic-guide-entry-renderer')] : [];`;
  handle('nav:guideEntries', async () => {
    const r = await main.webContents.executeJavaScript(`(() => { ${GUIDE_JS}
      const out = []; let lib = false;
      all.forEach((e, i) => {
        if (e.hasAttribute('au-ytlib')) { lib = true; return; }
        const t = (e.querySelector('.title, yt-formatted-string') || e).textContent.replace(/\\s+/g, ' ').trim();
        if (t) { out.push({ i, title: t.slice(0, 60), afterLibrary: lib && !out.some((o) => o.afterLibrary) }); }
      });
      return out;
    })()`, true).catch(() => []);
    return Array.isArray(r) ? r.slice(0, 40) : [];
  });
  handle('nav:guideClick', (_e, i) => main.webContents.executeJavaScript(`(() => { ${GUIDE_JS}
      const e = all[${Number(i) | 0}];
      const t = e && (e.querySelector('tp-yt-paper-item, #endpoint, a') || e);
      if (t) t.click();
    })()`, true).catch(() => {}));
  handle('lib:openChanged', (_e, isOpen) => main.sendView('ytm:libraryOpen', !!isOpen));
  ipcMain.on('ytm:playlistMenu', async (e, req = {}) => {
    if (!fromYtm(e)) return;
    let song = null;
    if (req.current) song = await currentYtSong();
    else if (req.videoId) song = { kind: 'yt', videoId: String(req.videoId), title: req.title, artist: req.artist, album: req.album, art: req.art };
    if (!song) { main.sendView('ytm:toast', { text: 'Only single songs can be added to Aurora playlists.' }); return; }
    playlistMenu([song], Number(req.x) || 0, Number(req.y) || 0, (text) => main.sendView('ytm:toast', { text }));
  });
  // End of a song / YouTube Music's own next & previous buttons: the playlist decides what's next.
  ipcMain.on('ytm:trackEvent', (e, ev = {}) => {
    if (fromYtm(e) && player.plSession) main.sendShell('pl:ytEvent', { type: String(ev.type), videoId: String(ev.videoId || '') });
  });
  ipcMain.on('ytm:downloadMenu', (e, req = {}) => {
    if (!fromYtm(e)) return;
    main.popupFormatMenu({ x: req.x, y: req.y, title: req.title ? `Download “${String(req.title).slice(0, 40)}” as…` : 'Download as…' },
      (formatId) => (req.url ? enqueue({ url: String(req.url), formatId, title: req.title }) : downloadCurrent(formatId)));
  });
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
function wire() {
  const { main, player, themes, dm, mini } = ctx;

  player.attach(main.webContents);

  themes.on('applied', (compiled) => {
    main.applyTheme(compiled, themes.dynamicVars);
    main.sendView('theme:css', compiled.pageCss);
    broadcast('theme:applied', themePayload(compiled));
  });
  themes.on('dynamic', (vars) => {
    main.applyTheme(themes.compiled, vars);
    main.sendView('theme:dynamic', vars);
    broadcast('theme:dynamic', vars);
  });
  themes.on('list-changed', () => broadcast('themes:changed', null));

  let lastStateSend = 0; let pendingState = null;
  player.on('change', (s, prev) => {
    const important = s.isPlaying !== prev.isPlaying || s.videoId !== prev.videoId || s.title !== prev.title || s.likeStatus !== prev.likeStatus || s.art !== prev.art;
    const now = Date.now();
    if (important || now - lastStateSend > 900) {
      lastStateSend = now;
      broadcast('player:state', s);
    } else {
      clearTimeout(pendingState);
      pendingState = setTimeout(() => broadcast('player:state', player.state), 950);
    }
  });
  player.on('art', (url) => themes.setArtwork(url));
  player.on('track', () => { if (player.source === 'ytm' && store.get('playback.quality') !== 'auto') applyQualitySoon(); });
  // Offline library: commands go to the shell's local player while it's the active source.
  player.on('local-command', (c) => main.sendShell('lib:command', c));
  player.on('ytm-started', () => { main.sendShell('lib:command', { cmd: 'pause' }); player.setSource('ytm'); });
  ctx.library.on('changed', (list) => main.sendShell('lib:changed', list));
  ctx.playlists.on('changed', (list) => main.sendShell('pl:changed', list));
  ctx.library.on('progress', (p) => main.sendShell('lib:progress', p));
  setTimeout(() => ctx.library.scan().catch((e) => console.warn('[library] scan failed', e)), 1500);
  player.on('track', async (s) => {
    if (!store.get('general.notifications') || main.win.isFocused() || mini.isOpen()) return;
    const icon = (await fetchImage(smallArt(s.art, 128))) || nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'icons', 'notify.png'));
    notify({ title: s.title || 'Now playing', body: [s.artist, s.album].filter(Boolean).join(' · '), icon }, () => main.show());
  });

  dm.on('update', (item) => {
    main.sendShell('dl:update', item);
    main.sendView('ytm:downloads', { active: dm.activeCount() });
  });
  dm.on('removed', (id) => main.sendShell('dl:removed', id));
  dm.on('reset', (list) => main.sendShell('dl:reset', list));
  dm.on('completed', async (item) => {
    if (item.status === 'done' && item.files?.length) ctx.library.addFiles(item.files).catch(() => {});
    if (!store.get('downloads.notifyOnComplete') || item.status === 'canceled') return;
    const ok = item.status === 'done';
    const count = item.files.length;
    const icon = (item.thumbnail && await fetchImage(smallArt(item.thumbnail))) || undefined;
    notify({
      title: ok ? (count > 1 ? `Downloaded ${count} tracks` : 'Download complete') : 'Download failed',
      body: ok ? `${item.playlist?.title || item.title || 'Item'} · ${item.formatLabel}` : `${item.title || item.url}\n${item.error}`,
      icon
    }, () => {
      const f = item.files.find((p) => fs.existsSync(p));
      if (f) shell.showItemInFolder(f); else main.show();
    });
  });

  store.on('change', (key) => {
    broadcast('settings:changed', store.get());
    if (key.startsWith('shortcuts')) {
      ctx.shortcuts.register();
      main.sendShell('shortcuts:status', ctx.shortcuts.status);
    }
    if (key === 'general.startOnLogin' || key === 'general.startMinimized') applyLoginItem();
    if (key === 'general.miniPlayerOnTop') mini.setOnTop(store.get('general.miniPlayerOnTop'));
    if (key === 'general.taskbarProgress') ctx.taskbar.update(player.state);
    if (key === 'downloads.concurrency') dm._pump();
    if (key === 'playback.quality') applyQualitySoon();
    if (key === 'playback.audio' || key.startsWith('adblock')) main.webContents.executeJavaScript(pageHookConfig()).catch(() => {});
    if (key.startsWith('adblock')) main.sendView('ytm:adblock', adblockPayload());
    if (key.startsWith('playback')) main.sendView('ytm:quality', qualityChip());
    if (key === 'zoom') main.webContents.setZoomFactor(Number(store.get('zoom')) || 1);
  });

  main.on('download', ({ url, formatId }) => enqueue({ url, formatId }));
  main.on('toggle-mini', () => mini.toggle());
  main.on('context-menu-extras', (t) => {
    if (player.state.hasSong) {
      t.push({ label: 'Download current song', submenu: main.formatMenu((f) => downloadCurrent(f)) });
    }
    const kind = classify(main.webContents.getURL());
    if (kind && kind !== 'track') t.push({ label: `Download this ${kind === 'album' ? 'album' : kind === 'artist' ? 'artist page' : 'playlist'}`, submenu: main.formatMenu((f) => downloadPage(f)) });
    if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' });
  });
  main.webContents.on('did-start-navigation', (_e, url, inPage, isMain) => {
    if (isMain && !inPage && !/^https:\/\/music\.youtube\.com/.test(url) && !process.env.AURORA_START_URL) player.reset();
  });
}

function applyLoginItem() {
  if (process.platform === 'linux') return;
  app.setLoginItemSettings({
    openAtLogin: !!store.get('general.startOnLogin'),
    args: store.get('general.startMinimized') ? ['--hidden'] : []
  });
}

app.on('second-instance', (_e, argv) => {
  if (!ctx.main) return;
  ctx.main.show();
  const url = argv.find((a) => /^https:\/\/music\.youtube\.com\//.test(a));
  if (url) ctx.main.loadUrl(url);
});

app.whenReady().then(async () => {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  } else {
    Menu.setApplicationMenu(null);
  }

  ctx.themes = new ThemeManager(store, app.getPath('userData'));
  ctx.themes.apply();
  const formats = publicFormats();
  ctx.main = new MainWindow({ store, themes: ctx.themes, formats, devMode: DEV });
  ctx.player = new Player();
  ctx.bins = new Binaries(store);
  ctx.dm = new DownloadManager({ store, binaries: ctx.bins, getSession: () => session.fromPartition(PARTITION) });
  ctx.playlists = new Playlists(app.getPath('userData'));
  ctx.library = new Library({ store, binaries: ctx.bins, getFolder: () => ctx.dm.folder(), cacheDir: path.join(app.getPath('userData'), 'library') });
  // Mini player mode: only the mini player shows; the main window comes back when it closes.
  let hidMainForMini = false;
  ctx.mini = new MiniPlayer({
    store,
    getBootState: () => ({ background: ctx.themes.effectiveColors().background }),
    onOpen: () => {
      if (store.get('general.miniHidesMain') && ctx.main.win.isVisible()) { ctx.main.win.hide(); hidMainForMini = true; }
    },
    onClose: () => {
      if (hidMainForMini && !ctx.main.quitting) ctx.main.show();
      hidMainForMini = false;
    }
  });
  ctx.taskbar = new Taskbar({ win: ctx.main.win, player: ctx.player, store });
  ctx.shortcuts = new Shortcuts({
    store,
    actions: {
      playPause: () => ctx.player.command('playPause'),
      next: () => ctx.player.command('next'),
      previous: () => ctx.player.command('previous'),
      volumeUp: () => ctx.player.command('volumeUp'),
      volumeDown: () => ctx.player.command('volumeDown'),
      like: () => ctx.player.command('like'),
      download: () => downloadCurrent(),
      miniPlayer: () => ctx.mini.toggle(),
      showHide: () => ctx.main.toggle()
    }
  });
  ctx.shortcuts.register();
  ctx.tray = new AppTray({
    player: ctx.player,
    onShowToggle: () => ctx.main.toggle(),
    onMini: () => ctx.mini.toggle(),
    onDownload: () => downloadCurrent(),
    onPanel: (name) => { ctx.main.show(); ctx.main.sendShell('panel:open', name); },
    onInstallUpdate: () => ctx.updater.install(),
    onQuit: () => app.quit()
  });

  ctx.updater = new Updater({
    store,
    beforeInstall: () => { if (ctx.main) ctx.main.quitting = true; ctx.dm?.shutdown(); store.flush(); }
  });
  ctx.updater.on('change', (st) => { ctx.main?.sendShell('update:state', st); ctx.tray?.setUpdate?.(st); });
  ctx.updater.on('ready', (st) => {
    if (Notification.isSupported()) {
      const n = new Notification({ title: `Aurora Music ${st.version} is ready`, body: 'Restart Aurora to install the update.', icon: path.join(__dirname, '..', '..', 'assets', 'icons', 'notify.png') });
      n.on('click', () => { ctx.main.show(); ctx.main.sendShell('panel:open', 'settings'); });
      n.show();
    }
  });

  setupAdblockNetwork();
  registerIpc();
  wire();
  ctx.updater.start();
  ctx.main.applyTheme(ctx.themes.compiled, ctx.themes.dynamicVars);
  applyLoginItem();

  ctx.main.win.once('ready-to-show', () => {
    if (!(START_HIDDEN || store.get('general.startMinimized'))) ctx.main.show();
  });
  // Pre-check download tools in the background so the Downloads panel opens instantly.
  ctx.bins.status(true).catch(() => {});
});

app.on('before-quit', () => {
  if (ctx.main) ctx.main.quitting = true;
  ctx.dm?.shutdown();
  ctx.shortcuts?.dispose();
  ctx.updater?.dispose();
  store.flush();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => ctx.main?.show());

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
