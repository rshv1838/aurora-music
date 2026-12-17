// Loads built-in + user themes, compiles the active one, supports live preview, import/export,
// hot-reload of the user themes folder, and album-art driven dynamic colours.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { nativeImage, net } = require('electron');
const { BUILTIN } = require('./builtin');
const { compile, normalize } = require('./compiler');
const { extractPalette, paletteToVars } = require('./color');

const DYN_VARS = {
  background: '--au-bg', surface: '--au-surface', surfaceAlt: '--au-surface-alt', text: '--au-text',
  textSecondary: '--au-text-2', accent: '--au-accent', accentText: '--au-accent-text', border: '--au-border'
};

class ThemeManager extends EventEmitter {
  constructor(store, userDataDir) {
    super();
    this.store = store;
    this.dir = path.join(userDataDir, 'themes');
    fs.mkdirSync(this.dir, { recursive: true });
    this.userThemes = new Map();
    this.previewTheme = null;
    this.compiled = null;
    this.dynamicVars = {};
    this.paletteCache = new Map();
    this.lastArt = '';
    this._artSeq = 0;
    this.loadUserThemes();
    this._watch();
  }

  // ---------- loading ----------
  loadUserThemes() {
    this.userThemes.clear();
    let files = [];
    try { files = fs.readdirSync(this.dir).filter((f) => f.toLowerCase().endsWith('.json')); } catch { /* empty */ }
    for (const f of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8'));
        const t = normalize({ ...raw, id: raw.id || path.basename(f, '.json') });
        if (BUILTIN.some((b) => b.id === t.id)) t.id = `${t.id}-custom`;
        t._file = f;
        this.userThemes.set(t.id, t);
      } catch (e) {
        console.warn('[themes] skipping invalid theme file', f, e.message);
      }
    }
  }

  _watch() {
    let timer = null;
    try {
      this.watcher = fs.watch(this.dir, () => {
        if (this._selfWrite && Date.now() - this._selfWrite < 600) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          this.loadUserThemes();
          this.emit('list-changed');
          if (this.userThemes.has(this.activeId)) this.apply();
        }, 300);
      });
    } catch (e) { console.warn('[themes] watch unavailable', e.message); }
  }

  list() {
    const builtins = BUILTIN.map((t) => ({ ...normalize(t), builtin: true }));
    const users = [...this.userThemes.values()].map((t) => ({ ...t, builtin: false }));
    return [...builtins, ...users];
  }

  get(id) {
    const b = BUILTIN.find((t) => t.id === id);
    if (b) return { ...normalize(b), builtin: true };
    const u = this.userThemes.get(id);
    return u ? { ...u, builtin: false } : null;
  }

  get activeId() { return this.store.get('theme.active') || 'aurora'; }

  // ---------- applying ----------
  current() {
    if (this.previewTheme) return this.previewTheme;
    return this.get(this.activeId) || this.get('aurora');
  }

  apply() {
    const prevDynamic = this.compiled?.dynamic;
    this.compiled = compile(this.current());
    this.emit('applied', this.compiled);
    if (this.compiled.dynamic === 'off') {
      this._setDynamic({});
    } else if (prevDynamic !== this.compiled.dynamic || !Object.keys(this.dynamicVars).length) {
      this.dynamicVars = {};
      if (this.lastArt) this.setArtwork(this.lastArt, true);
    } else {
      this.emit('dynamic', this.dynamicVars);
    }
    return this.compiled;
  }

  setActive(id) {
    if (!this.get(id)) throw new Error(`Unknown theme: ${id}`);
    this.previewTheme = null;
    this.store.set('theme.active', id);
    return this.apply();
  }

  preview(theme) {
    this.previewTheme = normalize(theme);
    return this.apply();
  }

  endPreview() {
    if (!this.previewTheme) return this.compiled;
    this.previewTheme = null;
    return this.apply();
  }

  // ---------- persistence ----------
  _uniqueId(base) {
    let id = String(base || 'theme').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'theme';
    if (BUILTIN.some((b) => b.id === id)) id = `${id}-custom`;
    let n = 2; const root = id;
    while (BUILTIN.some((b) => b.id === id)) id = `${root}-${n++}`;
    return id;
  }

  save(theme, { asNew = false } = {}) {
    const t = normalize(theme);
    if (asNew || BUILTIN.some((b) => b.id === t.id) || !t.id) {
      let id = this._uniqueId(t.name);
      let n = 2; const root = id;
      while (this.userThemes.has(id) || BUILTIN.some((b) => b.id === id)) id = `${root}-${n++}`;
      t.id = id;
    }
    const { _file, builtin, ...clean } = t;
    const file = _file || `${t.id}.json`;
    this._selfWrite = Date.now();
    fs.writeFileSync(path.join(this.dir, file), JSON.stringify(clean, null, 2));
    this.userThemes.set(t.id, { ...clean, _file: file });
    this.emit('list-changed');
    if (t.id === this.activeId && !this.previewTheme) this.apply();
    return t.id;
  }

  remove(id) {
    const t = this.userThemes.get(id);
    if (!t) return false;
    this._selfWrite = Date.now();
    try { fs.unlinkSync(path.join(this.dir, t._file || `${id}.json`)); } catch { /* already gone */ }
    this.userThemes.delete(id);
    if (this.activeId === id) this.setActive('aurora');
    this.emit('list-changed');
    return true;
  }

  importFile(file) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object' || !raw.colors) throw new Error('Not an Aurora theme file (missing "colors").');
    return this.save({ ...raw, id: raw.id || path.basename(file, path.extname(file)) }, { asNew: this.userThemes.has(raw.id) });
  }

  exportFile(id, file) {
    const t = this.get(id);
    if (!t) throw new Error('Theme not found');
    const { _file, builtin, ...clean } = t;
    fs.writeFileSync(file, JSON.stringify(clean, null, 2));
  }

  async imageToDataUrl(file) {
    let img = nativeImage.createFromPath(file);
    if (img.isEmpty()) throw new Error('Could not read that image. Use PNG or JPEG.');
    const { width } = img.getSize();
    if (width > 2560) img = img.resize({ width: 2560, quality: 'best' });
    return `data:image/jpeg;base64,${img.toJPEG(86).toString('base64')}`;
  }

  // ---------- dynamic colours ----------
  _setDynamic(vars) {
    this.dynamicVars = vars;
    this.emit('dynamic', vars);
  }

  static smallArtUrl(url) {
    if (!url) return url;
    if (/googleusercontent\.com|ggpht\.com/.test(url)) return url.replace(/=[wsh]\d+[^/?#]*$/, '') + '=w96-h96-l90-rj';
    return url;
  }

  async setArtwork(url, force = false) {
    if (!url) return;
    if (url === this.lastArt && !force) return;
    this.lastArt = url;
    const mode = this.compiled?.dynamic;
    if (!mode || mode === 'off') return;
    const seq = ++this._artSeq;
    try {
      let pal = this.paletteCache.get(url);
      if (!pal) {
        const res = await net.fetch(ThemeManager.smallArtUrl(url));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        let img = nativeImage.createFromBuffer(buf);
        if (img.isEmpty()) throw new Error('unsupported image format');
        img = img.resize({ width: 64, height: 64, quality: 'good' });
        const { width, height } = img.getSize();
        pal = extractPalette(img.toBitmap(), width, height);
        this.paletteCache.set(url, pal);
        if (this.paletteCache.size > 64) this.paletteCache.delete(this.paletteCache.keys().next().value);
      }
      if (seq !== this._artSeq) return;
      const colors = paletteToVars(pal, mode, this.compiled.theme.colors);
      if (!colors) return;
      const vars = {};
      for (const [k, v] of Object.entries(colors)) vars[DYN_VARS[k]] = v;
      this._setDynamic(vars);
    } catch (e) {
      console.warn('[themes] palette extraction failed:', e.message);
    }
  }

  // Effective colours for native chrome (Windows caption buttons, tray, etc.)
  effectiveColors() {
    const c = { ...(this.compiled?.theme.colors || {}) };
    const map = Object.fromEntries(Object.entries(DYN_VARS).map(([k, v]) => [v, k]));
    for (const [v, val] of Object.entries(this.dynamicVars)) if (map[v]) c[map[v]] = val;
    return c;
  }
}

module.exports = { ThemeManager };
