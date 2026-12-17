import { icon } from '../shared/icons.js';
import { api, state, on, esc, toast, debounce, fillRange } from './lib.js';

const COLOR_FIELDS = [
  ['background', 'Background'], ['surface', 'Surface', 'Top bar, sidebar, player bar, menus'], ['surfaceAlt', 'Raised surface', 'Search box, chips, buttons'],
  ['text', 'Text'], ['textSecondary', 'Secondary text'], ['accent', 'Accent', 'Progress bars, highlights, play buttons'],
  ['accentText', 'Text on accent'], ['border', 'Borders & dividers']
];

const FONTS = [
  ['', 'YouTube Music default'],
  ['"Segoe UI Variable Text", "Segoe UI", sans-serif', 'Segoe UI'],
  ['Bahnschrift, "Segoe UI", sans-serif', 'Bahnschrift'],
  ['Inter, "Segoe UI", sans-serif', 'Inter'],
  ['Roboto, "Segoe UI", sans-serif', 'Roboto'],
  ['"Trebuchet MS", sans-serif', 'Trebuchet MS'],
  ['Georgia, "Times New Roman", serif', 'Georgia (serif)'],
  ['"Cascadia Code", Consolas, monospace', 'Cascadia Code (mono)'],
  ['system-ui, sans-serif', 'System UI']
];

const GRADIENTS = {
  Aurora: 'radial-gradient(60% 50% at 15% 10%, #2dd4bf55 0%, transparent 70%), radial-gradient(50% 60% at 85% 20%, #8b5cf666 0%, transparent 70%), radial-gradient(70% 60% at 60% 100%, #f472b644 0%, transparent 70%), linear-gradient(180deg, #0d0b1a 0%, #07060d 100%)',
  Sunset: 'radial-gradient(80% 60% at 100% 0%, #ff7a5940 0%, transparent 65%), radial-gradient(70% 70% at 0% 100%, #c026d340 0%, transparent 65%), linear-gradient(160deg, #1d0f17 0%, #0e070b 100%)',
  Ocean: 'radial-gradient(70% 60% at 0% 0%, #0ea5e955 0%, transparent 70%), radial-gradient(60% 60% at 100% 100%, #14b8a644 0%, transparent 70%), linear-gradient(180deg, #06121d 0%, #030a10 100%)',
  Nebula: 'radial-gradient(50% 50% at 70% 30%, #a855f755 0%, transparent 70%), radial-gradient(40% 50% at 20% 80%, #3b82f655 0%, transparent 70%), radial-gradient(30% 30% at 90% 90%, #ec489944 0%, transparent 70%), #07060f',
  Ember: 'radial-gradient(70% 60% at 50% 110%, #f9731655 0%, transparent 70%), radial-gradient(50% 50% at 0% 0%, #dc262633 0%, transparent 70%), linear-gradient(180deg, #120806 0%, #0a0504 100%)',
  Mint: 'radial-gradient(60% 60% at 100% 0%, #34d39944 0%, transparent 70%), radial-gradient(60% 60% at 0% 100%, #22d3ee33 0%, transparent 70%), linear-gradient(180deg, #07130f 0%, #040a08 100%)'
};

// ---------- tiny colour utils ----------
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1, 7), 16);
  let r = ((n >> 16) & 255) / 255; let g = ((n >> 8) & 255) / 255; let b = (n & 255) / 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  let h = 0; let s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return { h, s, l };
}
function hsl(h, s, l) {
  s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function readable(hex) {
  const n = parseInt(hex.slice(1, 7), 16);
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? '#ffffff' : '#0b0b0f';
}
function autoPalette(accent) {
  const { h, s } = hexToHsl(accent);
  const bs = Math.min(0.32, s * 0.4);
  return {
    background: hsl(h, bs, 0.06), surface: hsl(h, bs, 0.09), surfaceAlt: hsl(h, bs, 0.13), border: hsl(h, bs * 0.9, 0.2),
    text: hsl(h, Math.min(bs, 0.18), 0.94), textSecondary: hsl(h, Math.min(bs, 0.16), 0.7), accent, accentText: readable(accent)
  };
}
const validHex = (v) => /^#[0-9a-f]{6}$/i.test(v);
const clone = (o) => JSON.parse(JSON.stringify(o));

export function initThemes(root) {
  let list = [];
  let active = '';
  let draft = null;       // theme being edited
  let draftOrigin = null; // { id, builtin }

  const preview = debounce(() => { if (draft) api.invoke('themes:preview', draft); }, 90);

  async function load() {
    const r = await api.invoke('themes:list');
    list = r.themes;
    active = r.active;
    if (!draft) renderGallery();
  }

  // ---------------- gallery ----------------
  function cardPreview(t) {
    const c = t.colors;
    let bg = c.background;
    if (!t.classic && t.backdrop?.type === 'gradient') bg = t.backdrop.gradient;
    if (!t.classic && t.backdrop?.type === 'image' && t.backdrop.image) bg = `center/cover url('${t.backdrop.image}')`;
    if (!t.classic && t.backdrop?.type === 'albumArt') bg = `radial-gradient(circle at 30% 30%, ${c.accent}aa, transparent 60%), conic-gradient(from 200deg, #f472b6, #8b5cf6, #22d3ee, #34d399, #f472b6)`;
    const glass = t.chrome?.glass && !t.classic ? 'cc' : '';
    const r = Math.round((t.radius ?? 12) / 3);
    return `<div class="theme-prev" style="background:${esc(bg)}">
      ${t.backdrop?.type === 'albumArt' && !t.classic ? `<div style="position:absolute;inset:0;background:${c.background};opacity:.55"></div>` : ''}
      <div class="p-side" style="background:${c.surface}${glass}"></div>
      <div class="p-top" style="background:${c.surface}${glass}"></div>
      <div class="p-cards">${[0, 1, 2].map(() => `<b style="background:${c.surfaceAlt};border-radius:${r}px"></b>`).join('')}</div>
      <div class="p-line" style="background:${c.textSecondary}"></div>
      <div class="p-bar" style="background:${c.surface}${glass};border-top:1px solid ${c.border}"><i style="width:34%;background:${c.accent}"></i><i style="flex:1;background:${c.border}"></i></div>
    </div>`;
  }

  function renderGallery() {
    root.innerHTML = `
      <div class="section-title"><span>Theme Studio</span>
        <span class="hstack">
          <button class="btn ghost small" data-act="import" title="Import a .auroratheme / .json file">${icon('upload', 13)} Import</button>
          <button class="btn ghost small" data-act="folder" title="Open the themes folder. Files you edit there reload live.">${icon('folder-open', 13)}</button>
        </span>
      </div>
      <button class="btn block" data-act="new" style="margin-bottom:10px">${icon('plus', 15)} Create a theme</button>
      <div class="theme-grid">
        ${list.map((t) => `
          <div class="theme-card ${t.id === active ? 'active' : ''}" data-id="${esc(t.id)}" title="${esc(t.description || t.name)}">
            ${cardPreview(t)}
            <span class="check">${icon('check', 12)}</span>
            ${t.dynamic && t.dynamic !== 'off' ? `<span class="badge dyn" title="Colours follow the album art">${icon('sparkles', 11)}&nbsp;Dynamic</span>` : ''}
            <div class="tc-actions">
              <button data-act="edit" title="${t.builtin ? 'Customize (makes a copy)' : 'Edit'}">${icon(t.builtin ? 'copy' : 'pencil', 13)}</button>
              <button data-act="export" title="Export">${icon('file-down', 13)}</button>
              ${t.builtin ? '' : `<button data-act="delete" title="Delete">${icon('trash-2', 13)}</button>`}
            </div>
            <div class="theme-meta"><span class="name">${esc(t.name)}</span><span class="tag">${t.builtin ? 'Built-in' : 'Custom'}</span></div>
          </div>`).join('')}
      </div>
      <p class="tiny muted" style="margin-top:14px">Themes are JSON files. Drop them into the themes folder or use Import. Every theme can also use custom CSS with the <code>--au-*</code> variables.</p>`;
  }

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    const card = e.target.closest('.theme-card');
    if (!b && card && !draft) {
      const id = card.dataset.id;
      await api.invoke('themes:apply', id);
      active = id;
      for (const c of root.querySelectorAll('.theme-card')) c.classList.toggle('active', c.dataset.id === id);
      return;
    }
    if (!b) return;
    const id = card?.dataset.id;
    switch (b.dataset.act) {
      case 'new': openEditor(null); break;
      case 'edit': openEditor(list.find((t) => t.id === id)); break;
      case 'export': if (await api.invoke('themes:export', id)) toast('Theme exported.'); break;
      case 'delete': if (await api.invoke('themes:delete', id)) { toast('Theme deleted.'); load(); } break;
      case 'import': {
        const ids = await api.invoke('themes:import');
        if (ids?.length) { await load(); await api.invoke('themes:apply', ids[ids.length - 1]); active = ids[ids.length - 1]; renderGallery(); toast(`Imported ${ids.length} theme${ids.length > 1 ? 's' : ''}.`); }
        break;
      }
      case 'folder': api.invoke('settings:openPath', 'themes'); break;
      default:
    }
  });

  // ---------------- editor ----------------
  function openEditor(theme) {
    if (theme) {
      draft = clone(theme);
      draftOrigin = { id: theme.id, builtin: !!theme.builtin };
      if (theme.builtin) { draft.name = `${theme.name} (custom)`; draft.classic = false; }
    } else {
      const base = list.find((t) => t.id === active) || list[0];
      draft = clone(base);
      draft.name = 'My theme';
      draft.classic = false;
      draft.description = '';
      draftOrigin = { id: null, builtin: true };
    }
    delete draft.builtin; delete draft._file;
    draft.author = draft.author && draftOrigin.builtin ? '' : draft.author || '';
    renderEditor();
    preview();
  }

  async function closeEditor({ keep = false } = {}) {
    draft = null;
    if (!keep) await api.invoke('themes:endPreview');
    await load();
  }

  function seg(name, value, options) {
    return `<div class="segmented" data-seg="${name}">${options.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(v) === String(value) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  }
  function slider(name, label, value, min, max, step, unit = '') {
    return `<div class="slider-row"><span>${label}</span><input type="range" data-k="${name}" min="${min}" max="${max}" step="${step}" value="${value}"><span class="val" data-val="${name}">${fmtVal(value, unit)}</span></div>`;
  }
  function fmtVal(v, unit) { return unit === '%' ? `${Math.round(v * 100)}%` : `${v}${unit}`; }
  function toggle(name, checked) { return `<label class="toggle"><input type="checkbox" data-k="${name}" ${checked ? 'checked' : ''}><span></span></label>`; }

  function renderEditor() {
    const t = draft;
    const fontKnown = FONTS.some(([v]) => v === (t.font?.family || ''));
    root.innerHTML = `
      <div class="editor-head">
        <button class="icon-btn" data-ed="back" title="Back without saving">${icon('chevron-left', 18)}</button>
        <input class="input" data-k="name" value="${esc(t.name)}" maxlength="60" spellcheck="false">
      </div>
      <input class="input tiny" data-k="author" value="${esc(t.author || '')}" placeholder="Author (optional)" style="margin-bottom:4px">

      <div class="section-title"><span>Colours</span><button class="btn ghost small" data-ed="auto" title="Build a matching palette from the accent colour">${icon('wand-sparkles', 13)} Auto from accent</button></div>
      <div class="card">
        ${COLOR_FIELDS.map(([k, label, hint]) => `
          <div class="color-row" title="${esc(hint || '')}">
            <span class="color-input"><input type="color" data-color="${k}" value="${t.colors[k]}"></span>
            <span class="label">${label}</span>
            <input class="input hex" data-hex="${k}" value="${t.colors[k]}" maxlength="7" spellcheck="false">
          </div>`).join('')}
      </div>

      <div class="section-title"><span>Album-art colours</span></div>
      <div class="card stack">
        ${seg('dynamic', t.dynamic, [['off', 'Off'], ['accent', 'Accent only'], ['full', 'Whole theme']])}
        <div class="tiny muted">Recolour the interface from the cover of the song that is playing. Changes fade in smoothly.</div>
      </div>

      <div class="section-title"><span>Backdrop</span></div>
      <div class="card stack">
        ${seg('backdrop.type', t.backdrop.type, [['none', 'None'], ['gradient', 'Gradient'], ['image', 'Image'], ['albumArt', 'Album art']])}
        <div data-show="gradient" class="stack">
          <div class="chips">${Object.entries(GRADIENTS).map(([n, g]) => `<span class="chip" data-grad="${n}" title="${n}" style="background:${g}"></span>`).join('')}</div>
          <textarea class="textarea mono" data-k="backdrop.gradient" rows="3" spellcheck="false" placeholder="Any CSS gradient">${esc(t.backdrop.gradient || '')}</textarea>
          <div class="row"><div class="grow"><div class="label">Animate</div><div class="desc">Slow drifting motion</div></div>${toggle('backdrop.animate', t.backdrop.animate)}</div>
        </div>
        <div data-show="image" class="stack">
          <div class="bg-thumb" style="${t.backdrop.image ? `background-image:url('${t.backdrop.image}')` : ''}">${t.backdrop.image ? '' : icon('image', 26)}</div>
          <button class="btn" data-ed="pick-image">${icon('image', 15)} Choose image…</button>
        </div>
        <div data-show="image albumArt gradient" class="stack">
          <div data-show="image albumArt">${slider('backdrop.blur', 'Blur', t.backdrop.blur, 0, 160, 1, 'px')}</div>
          ${slider('backdrop.dim', 'Darken', t.backdrop.dim, 0, 1, 0.01, '%')}
        </div>
      </div>

      <div class="section-title"><span>Glass &amp; shape</span></div>
      <div class="card stack">
        <div class="row"><div class="grow"><div class="label">Frosted glass</div><div class="desc">Translucent top bar, sidebar, player bar and menus</div></div>${toggle('chrome.glass', t.chrome.glass)}</div>
        <div data-show-glass class="stack">
          ${slider('chrome.opacity', 'Opacity', t.chrome.opacity, 0.15, 1, 0.01, '%')}
          ${slider('chrome.blur', 'Blur', t.chrome.blur, 0, 80, 1, 'px')}
        </div>
        ${slider('radius', 'Corners', t.radius, 0, 32, 1, 'px')}
        <div class="stack">
          <select class="select" data-ed="font">
            ${FONTS.map(([v, l]) => `<option value="${esc(v)}" ${v === (t.font?.family || '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            <option value="__custom" ${fontKnown ? '' : 'selected'}>Custom…</option>
          </select>
          <input class="input" data-k="font.family" value="${esc(t.font?.family || '')}" placeholder='e.g. "Poppins", sans-serif' ${fontKnown ? 'hidden' : ''} spellcheck="false">
        </div>
      </div>

      <div class="section-title"><span>Custom CSS</span></div>
      <textarea class="textarea mono" data-k="customCss" rows="7" spellcheck="false" placeholder="/* Applied to YouTube Music after the theme. Example: */
ytmusic-player-bar { border-top: 2px solid var(--au-accent) !important; }">${esc(t.customCss || '')}</textarea>
      <div class="tiny muted" style="margin-top:6px">Variables: --au-bg, --au-surface, --au-surface-alt, --au-text, --au-text-2, --au-accent, --au-accent-text, --au-border, --au-radius, --au-hover, --au-accent-soft</div>

      <div class="editor-foot">
        <button class="btn ghost" data-ed="back">Cancel</button>
        <span class="grow"></span>
        ${draftOrigin.id && !draftOrigin.builtin ? `<button class="btn" data-ed="save-new">Save copy</button>` : ''}
        <button class="btn primary" data-ed="save">${icon('save', 15)} Save &amp; apply</button>
      </div>`;
    for (const r of root.querySelectorAll('input[type=range]')) fillRange(r);
    syncVisibility();
  }

  function syncVisibility() {
    const type = draft.backdrop.type;
    for (const el of root.querySelectorAll('[data-show]')) el.hidden = !el.dataset.show.split(' ').includes(type);
    const g = root.querySelector('[data-show-glass]');
    if (g) g.hidden = !draft.chrome.glass;
  }

  function setPath(obj, path, value) {
    const parts = path.split('.');
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) o = (o[parts[i]] ||= {});
    o[parts[parts.length - 1]] = value;
  }

  function setColor(k, v) {
    draft.colors[k] = v.toLowerCase();
    const c = root.querySelector(`[data-color="${k}"]`); if (c && c.value !== v) c.value = v;
    const h = root.querySelector(`[data-hex="${k}"]`); if (h && h.value !== v && document.activeElement !== h) h.value = v;
    if (k === 'accent' && !draft._accentTextTouched) setColor('accentText', readable(v));
    preview();
  }

  root.addEventListener('input', (e) => {
    if (!draft) return;
    const el = e.target;
    if (el.dataset.color) { if (el.dataset.color === 'accentText') draft._accentTextTouched = true; setColor(el.dataset.color, el.value); return; }
    if (el.dataset.hex) {
      let v = el.value.trim(); if (!v.startsWith('#')) v = `#${v}`;
      if (validHex(v)) { if (el.dataset.hex === 'accentText') draft._accentTextTouched = true; setColor(el.dataset.hex, v); }
      return;
    }
    if (el.dataset.k) {
      let v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
      setPath(draft, el.dataset.k, v);
      if (el.type === 'range') {
        fillRange(el);
        const lab = root.querySelector(`[data-val="${el.dataset.k}"]`);
        const unit = el.dataset.k.endsWith('dim') || el.dataset.k.endsWith('opacity') ? '%' : 'px';
        if (lab) lab.textContent = fmtVal(v, unit);
      }
      if (el.dataset.k === 'chrome.glass') syncVisibility();
      if (!['name', 'author'].includes(el.dataset.k)) preview();
    }
  });

  root.addEventListener('change', (e) => {
    if (!draft || e.target.dataset.ed !== 'font') return;
    const custom = root.querySelector('[data-k="font.family"]');
    if (e.target.value === '__custom') { custom.hidden = false; custom.focus(); return; }
    custom.hidden = true;
    custom.value = e.target.value;
    draft.font = { family: e.target.value };
    preview();
  });

  root.addEventListener('click', async (e) => {
    if (!draft) return;
    const segBtn = e.target.closest('[data-seg] button');
    if (segBtn) {
      const seg = segBtn.parentElement;
      for (const b of seg.children) b.classList.toggle('on', b === segBtn);
      setPath(draft, seg.dataset.seg, segBtn.dataset.v);
      if (seg.dataset.seg === 'backdrop.type') {
        if (segBtn.dataset.v === 'gradient' && !draft.backdrop.gradient) {
          draft.backdrop.gradient = GRADIENTS.Aurora;
          root.querySelector('[data-k="backdrop.gradient"]').value = GRADIENTS.Aurora;
        }
        if (segBtn.dataset.v === 'albumArt' && draft.backdrop.blur < 30) draft.backdrop.blur = 80;
        if (segBtn.dataset.v === 'image' && !draft.backdrop.image) { pickImage(); }
        syncVisibility();
      }
      preview();
      return;
    }
    const chip = e.target.closest('[data-grad]');
    if (chip) {
      draft.backdrop.gradient = GRADIENTS[chip.dataset.grad];
      root.querySelector('[data-k="backdrop.gradient"]').value = draft.backdrop.gradient;
      preview();
      return;
    }
    const b = e.target.closest('[data-ed]');
    if (!b || b.tagName === 'SELECT') return;
    switch (b.dataset.ed) {
      case 'back': await closeEditor(); break;
      case 'auto': {
        const p = autoPalette(draft.colors.accent);
        for (const [k, v] of Object.entries(p)) setColor(k, v);
        break;
      }
      case 'pick-image': pickImage(); break;
      case 'save':
      case 'save-new': {
        const asNew = b.dataset.ed === 'save-new' || draftOrigin.builtin;
        const out = clone(draft);
        delete out._accentTextTouched;
        if (!asNew) out.id = draftOrigin.id;
        if (!out.name.trim()) out.name = 'My theme';
        const id = await api.invoke('themes:save', out, { asNew });
        await api.invoke('themes:apply', id);
        await closeEditor({ keep: true });
        toast(`Saved “${out.name}”.`);
        break;
      }
      default:
    }
  });

  async function pickImage() {
    try {
      const data = await api.invoke('themes:pickImage');
      if (!data) return;
      draft.backdrop.image = data;
      draft.backdrop.type = 'image';
      if (draft.backdrop.dim < 0.3) draft.backdrop.dim = 0.45;
      renderEditor();
      preview();
    } catch (e) {
      toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error');
    }
  }

  api.on('themes:changed', () => load());
  on('theme', (t) => { if (!draft && t && !t.previewing && t.id !== active) { active = t.id; renderGallery(); } });
  load();

  return {
    show() { if (!draft) load(); },
    hide() { if (draft) closeEditor(); }
  };
}
