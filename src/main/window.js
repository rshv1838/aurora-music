// The main window: a themed shell (title bar, backdrop, side drawer) hosting YouTube Music in a WebContentsView.
const path = require('path');
const { BrowserWindow, WebContentsView, shell, Menu, clipboard, screen } = require('electron');
const { EventEmitter } = require('events');
const { classify } = require('./downloads/DownloadManager');

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const TITLEBAR_H = 48;
const HOME_URL = process.env.AURORA_START_URL || 'https://music.youtube.com/';
const PARTITION = 'persist:ytmusic';

// Hosts that stay inside the app (sign-in, consent, account switching). Everything else opens in the browser.
const INTERNAL_HOSTS = [
  /^music\.youtube\.com$/, /^(www\.|m\.)?youtube\.com$/, /^accounts\.youtube\.com$/, /^consent\.youtube\.com$/,
  /^accounts\.google\.[a-z.]+$/, /^(www\.)?google\.[a-z.]+$/, /^consent\.google\.[a-z.]+$/, /^myaccount\.google\.com$/,
  /^gds\.google\.com$/, /^ogs\.google\.com$/, /^support\.google\.com$/
];
const YOUTUBE_NON_MUSIC = /^(www\.|m\.)?youtube\.com$/;

function chromeUserAgent() {
  const major = (process.versions.chrome || '140').split('.')[0];
  const platform = IS_WIN ? 'Windows NT 10.0; Win64; x64' : IS_MAC ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

class MainWindow extends EventEmitter {
  constructor({ store, themes, formats, devMode }) {
    super();
    this.store = store;
    this.themes = themes;
    this.formats = formats;
    this.devMode = devMode;
    this.drawerWidth = 0;
    this.overlay = false;
    this.quitting = false;
    this._create();
  }

  get webContents() { return this.view.webContents; }

  _create() {
    const b = this.store.get('window');
    const bounds = this._validBounds(b);
    const colors = this.themes.compiled?.theme.colors || { background: '#0b0a14', text: '#ffffff' };

    this.win = new BrowserWindow({
      ...bounds,
      minWidth: 860,
      minHeight: 560,
      show: false,
      title: 'Aurora Music',
      icon: path.join(__dirname, '..', '..', 'assets', 'icons', 'icon.png'),
      backgroundColor: colors.background,
      frame: IS_MAC,
      titleBarStyle: IS_WIN || IS_MAC ? (IS_MAC ? 'hiddenInset' : 'hidden') : undefined,
      titleBarOverlay: IS_WIN ? { color: '#00000000', symbolColor: colors.text, height: TITLEBAR_H } : false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'app.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false
      }
    });
    if (b.maximized) this.win.maximize();

    this.view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'ytm.js'),
        partition: PARTITION,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
        spellcheck: false // its search box is hidden; Aurora's own has none either
      }
    });
    this.view.setBackgroundColor(colors.background);
    this.win.contentView.addChildView(this.view);

    const ses = this.view.webContents.session;
    ses.setUserAgent(chromeUserAgent());
    ses.setPermissionRequestHandler((_wc, permission, cb) => {
      cb(['notifications', 'media', 'clipboard-sanitized-write', 'fullscreen', 'speaker-selection'].includes(permission));
    });

    this.win.loadFile(path.join(__dirname, '..', 'renderer', 'shell', 'index.html'));
    this._wireWindow();
    this._wireView();
    this.layout();

    const resume = this.store.get('general.resumeLastPage') && this.store.get('lastUrl');
    const start = process.env.AURORA_START_URL ? HOME_URL : (resume && this.isInternal(resume) ? resume : HOME_URL);
    this.view.webContents.loadURL(start);
    this.view.webContents.setZoomFactor(Number(this.store.get('zoom')) || 1);
  }

  _validBounds(b) {
    const width = Math.max(860, b.width || 1280);
    const height = Math.max(560, b.height || 820);
    if (b.x === undefined || b.y === undefined) return { width, height };
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      b.x + 100 < a.x + a.width && b.x + width - 100 > a.x && b.y >= a.y - 10 && b.y + 60 < a.y + a.height);
    return visible ? { x: b.x, y: b.y, width, height } : { width, height };
  }

  _wireWindow() {
    const save = () => {
      if (this.win.isDestroyed() || this.win.isMinimized()) return;
      const maximized = this.win.isMaximized();
      if (maximized || this.win.isFullScreen()) this.store.set('window.maximized', maximized);
      else this.store.set('window', { ...this.win.getNormalBounds(), maximized: false });
    };
    for (const ev of ['resize', 'move']) this.win.on(ev, () => { clearTimeout(this._saveT); this._saveT = setTimeout(save, 400); });
    // Out of focus, Aurora stops its decorative motion (shell) and the seek-bar glide (page).
    for (const ev of ['focus', 'blur']) {
      this.win.on(ev, () => { this._sendWindowState(ev === 'focus'); this.sendView('ytm:focus', ev === 'focus'); });
    }
    for (const ev of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
      this.win.on(ev, () => { this.layout(); this._sendWindowState(); });
    }
    this.win.on('close', (e) => {
      save();
      if (!this.quitting && this.store.get('general.closeToTray')) {
        e.preventDefault();
        this.win.hide();
        this.emit('hidden-to-tray');
      }
    });
    this.win.on('minimize', (e) => {
      if (this.store.get('general.minimizeToTray')) { e.preventDefault(); this.win.hide(); }
    });
    this.win.webContents.on('before-input-event', (e, input) => this._shortcut(e, input));
    this.win.webContents.on('did-finish-load', () => this.emit('shell-ready'));
    this.win.webContents.setWindowOpenHandler(({ url }) => { this.openExternal(url); return { action: 'deny' }; });
    this.win.webContents.on('will-navigate', (e) => e.preventDefault());
  }

  _wireView() {
    const wc = this.view.webContents;
    wc.on('before-input-event', (e, input) => this._shortcut(e, input));

    wc.setWindowOpenHandler(({ url }) => {
      if (this.isInternal(url) && !this._isPlainYouTube(url)) wc.loadURL(url);
      else this.openExternal(url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (e, url) => {
      if (!this.isInternal(url)) { e.preventDefault(); this.openExternal(url); }
    });
    const navChanged = this._navChanged = () => {
      const url = wc.getURL();
      if (/^https:\/\/music\.youtube\.com\//.test(url)) this.store.set('lastUrl', url);
      this.sendShell('nav:state', {
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        url,
        pageKind: classify(url),
        loading: wc.isLoading(),
        error: this.navError
      });
    };
    // A failed load is followed by did-stop-loading; carry the error in the state so
    // the shell keeps showing it (and learns of it even if it loaded after the failure).
    this.navError = null;
    wc.on('did-start-loading', () => { this.navError = null; });
    for (const ev of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']) wc.on(ev, navChanged);
    wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
      if (!isMain || code === -3) return;
      this.navError = { code, desc, url };
      this.sendShell('nav:error', this.navError);
    });
    wc.on('render-process-gone', (_e, details) => {
      console.error('[ytm] renderer gone', details);
      if (details.reason !== 'clean-exit') setTimeout(() => !wc.isDestroyed() && wc.reload(), 1000);
    });
    wc.on('context-menu', (_e, params) => this._contextMenu(params));
    wc.on('zoom-changed', (_e, dir) => this.zoom(dir === 'in' ? 0.1 : -0.1));
  }

  _isPlainYouTube(url) {
    try { return YOUTUBE_NON_MUSIC.test(new URL(url).hostname) && /^\/(watch|shorts|@|channel|c\/)/.test(new URL(url).pathname); } catch { return false; }
  }

  isInternal(url) {
    try {
      const u = new URL(url);
      if (process.env.AURORA_START_URL && u.origin === new URL(HOME_URL).origin) return true;
      if (u.protocol !== 'https:') return false;
      if (this._isPlainYouTube(url)) return false;
      return INTERNAL_HOSTS.some((re) => re.test(u.hostname));
    } catch { return false; }
  }

  openExternal(url) {
    try {
      const u = new URL(url);
      if (['https:', 'http:', 'mailto:'].includes(u.protocol)) shell.openExternal(url);
    } catch { /* ignore malformed */ }
  }

  // ---------- layout ----------
  layout() {
    if (this.win.isDestroyed()) return;
    const [w, h] = this.win.getContentSize();
    const top = this.win.isFullScreen() ? 0 : TITLEBAR_H;
    const drawer = Math.min(this.drawerWidth, Math.max(0, w - 480));
    this.view.setBounds({ x: 0, y: top, width: Math.max(0, w - drawer), height: Math.max(0, h - top) });
    this.view.setVisible(!this.overlay);
  }

  setDrawer(width) {
    this.drawerWidth = Math.max(0, Math.min(720, Number(width) || 0));
    this.layout();
  }

  setOverlay(on) {
    this.overlay = !!on;
    this.layout();
  }

  _sendWindowState(focused = this.win.isFocused()) {
    this.sendShell('win:state', {
      maximized: this.win.isMaximized(),
      fullscreen: this.win.isFullScreen(),
      focused
    });
  }

  // ---------- theming ----------
  applyTheme(compiled, dynamicVars = {}) {
    if (this.win.isDestroyed()) return;
    const colors = { ...compiled.theme.colors };
    if (dynamicVars['--au-bg']) colors.background = dynamicVars['--au-bg'];
    if (dynamicVars['--au-text']) colors.text = dynamicVars['--au-text'];
    this.win.setBackgroundColor(colors.background);
    this.view.setBackgroundColor(compiled.viewTransparent ? '#00000000' : colors.background);
    if (IS_WIN) {
      try { this.win.setTitleBarOverlay({ color: '#00000000', symbolColor: colors.text, height: TITLEBAR_H }); } catch { /* older Windows */ }
    }
  }

  // ---------- navigation ----------
  nav(action) {
    const wc = this.view.webContents;
    if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (action === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else if (action === 'reload') wc.reload();
    else if (action === 'hard-reload') wc.reloadIgnoringCache();
    else if (action === 'home') wc.loadURL(HOME_URL);
    else if (action === 'guide') this.sendView('ytm:guide');
    else if (action === 'guide-show') this.sendView('ytm:guide', { show: true });
    else if (action === 'state') this._navChanged?.(); // the shell asks once it's ready
  }

  // Search from the title bar (YouTube Music's own search box is hidden).
  search(query) {
    const q = String(query || '').trim().slice(0, 300);
    if (!q) return;
    this.sendView('ytm:search', q);
    this.view.webContents.focus();
  }

  /** YouTube Music's own search suggestions for `query`, fetched from inside its page (signed in or not). */
  async suggest(query) {
    const q = String(query || '').trim().slice(0, 200);
    if (!q || this.view.webContents.isDestroyed()) return [];
    const js = `(async () => {
      const cfg = window.ytcfg && ytcfg.get ? ytcfg : { get: () => undefined };
      const key = cfg.get('INNERTUBE_API_KEY');
      const r = await fetch('/youtubei/v1/music/get_search_suggestions?prettyPrint=false' + (key ? '&key=' + key : ''), {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ context: cfg.get('INNERTUBE_CONTEXT') || { client: { clientName: 'WEB_REMIX', clientVersion: cfg.get('INNERTUBE_CLIENT_VERSION') || '1.20241211.01.00' } }, input: ${JSON.stringify(q)} }),
      });
      if (!r.ok) return [];
      const out = [];
      (function walk(o) {
        if (!o || typeof o !== 'object' || out.length >= 8) return;
        const s = o.searchSuggestionRenderer;
        if (s) {
          const t = s.navigationEndpoint?.searchEndpoint?.query || (s.suggestion?.runs || []).map((x) => x.text).join('');
          if (t && !out.includes(t)) out.push(t);
          return;
        }
        for (const v of Object.values(o)) walk(v);
      })(await r.json());
      return out;
    })()`;
    try { return await this.view.webContents.executeJavaScript(js, true); } catch { return []; }
  }

  focusSearch() {
    this.win.webContents.focus();
    this.sendShell('focus:search');
  }

  loadUrl(url) {
    if (this.isInternal(url)) this.view.webContents.loadURL(url);
    else this.openExternal(url);
  }

  zoom(delta) {
    const z = delta === 0 ? 1 : Math.round(Math.min(2, Math.max(0.5, (this.view.webContents.getZoomFactor() || 1) + delta)) * 10) / 10;
    this.view.webContents.setZoomFactor(z);
    this.store.set('zoom', z);
    this.sendShell('toast', { text: `Zoom ${Math.round(z * 100)}%` });
  }

  _shortcut(e, input) {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const k = input.key.toLowerCase();
    let handled = true;
    if ((ctrl && k === 'r') || k === 'f5') this.nav(input.shift ? 'hard-reload' : 'reload');
    else if (input.alt && k === 'arrowleft') this.nav('back');
    else if (input.alt && k === 'arrowright') this.nav('forward');
    else if (ctrl && (k === '=' || k === '+')) this.zoom(0.1);
    else if (ctrl && k === '-') this.zoom(-0.1);
    else if (ctrl && k === '0') this.zoom(0);
    else if (k === 'f11') this.win.setFullScreen(!this.win.isFullScreen());
    else if (ctrl && input.shift && k === 'i') this.view.webContents.toggleDevTools();
    else if (ctrl && input.shift && k === 'o') this.win.webContents.toggleDevTools();
    else if (ctrl && input.shift && k === 'l') this.sendShell('panel:open', 'library');
    else if (ctrl && (k === 'l' || k === 'k' || k === 'f')) this.focusSearch();
    else if (ctrl && k === ',') this.sendShell('panel:open', 'settings');
    else if (ctrl && k === 'j') this.sendShell('panel:open', 'downloads');
    else if (ctrl && input.shift && k === 't') this.sendShell('panel:open', 'themes');
    else if (ctrl && input.shift && k === 'm') this.emit('toggle-mini');
    else if (k === 'escape' && this.drawerWidth) this.sendShell('panel:open', null);
    else handled = false;
    if (handled) e.preventDefault();
  }

  // ---------- context menu ----------
  formatMenu(onPick) {
    const groups = {};
    for (const f of this.formats) (groups[f.group] ||= []).push(f);
    const def = this.store.get('downloads.format');
    const items = [];
    for (const [g, list] of Object.entries(groups)) {
      items.push({ label: g, enabled: false });
      for (const f of list) items.push({ label: f.label + (f.id === def ? '   (default)' : ''), click: () => onPick(f.id) });
      items.push({ type: 'separator' });
    }
    items.pop();
    return items;
  }

  _contextMenu(params) {
    const wc = this.view.webContents;
    const t = [];
    const link = params.linkURL && /youtube\.com|youtu\.be/.test(params.linkURL) ? params.linkURL : '';
    if (link && classify(link)) {
      const kind = classify(link);
      const what = kind === 'track' ? 'song' : kind === 'album' ? 'album' : kind === 'artist' ? 'artist' : 'playlist';
      t.push({ label: `Download this ${what}`, submenu: this.formatMenu((formatId) => this.emit('download', { url: link, formatId })) });
      t.push({ label: 'Copy link', click: () => clipboard.writeText(link) });
      t.push({ type: 'separator' });
    } else if (params.linkURL) {
      t.push({ label: 'Open link in browser', click: () => this.openExternal(params.linkURL) });
      t.push({ label: 'Copy link', click: () => clipboard.writeText(params.linkURL) });
      t.push({ type: 'separator' });
    }
    if (params.isEditable) {
      t.push({ role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste }, { role: 'selectAll' }, { type: 'separator' });
    } else if (params.selectionText) {
      t.push({ role: 'copy' }, { type: 'separator' });
    }
    this.emit('context-menu-extras', t);
    t.push(
      { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => this.nav('back') },
      { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => this.nav('forward') },
      { label: 'Reload', click: () => this.nav('reload') },
      { label: 'Copy page link', click: () => clipboard.writeText(wc.getURL()) }
    );
    if (this.devMode) t.push({ type: 'separator' }, { label: 'Inspect element', click: () => wc.inspectElement(params.x, params.y) });
    Menu.buildFromTemplate(t).popup({ window: this.win });
  }

  popupMenu(items, x, y) {
    const top = this.win.isFullScreen() ? 0 : TITLEBAR_H;
    Menu.buildFromTemplate(items).popup({ window: this.win, x: Math.round(x), y: Math.round(y + top) });
  }

  popupFormatMenu({ x, y, title }, onPick) {
    const items = this.formatMenu(onPick);
    if (title) items.unshift({ label: title, enabled: false }, { type: 'separator' });
    const top = this.win.isFullScreen() ? 0 : TITLEBAR_H;
    Menu.buildFromTemplate(items).popup({ window: this.win, x: Math.round(x), y: Math.round(y + top) });
  }

  // ---------- helpers ----------
  sendShell(channel, payload) {
    if (!this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  sendView(channel, payload) {
    if (!this.view.webContents.isDestroyed()) this.view.webContents.send(channel, payload);
  }

  show() {
    if (this.win.isMinimized()) this.win.restore();
    this.win.show();
    this.win.focus();
  }

  toggle() {
    if (this.win.isVisible() && this.win.isFocused()) this.win.hide();
    else this.show();
  }
}

module.exports = { MainWindow, TITLEBAR_H, HOME_URL, PARTITION, chromeUserAgent };
