// Small helpers shared by the shell and its panels.
export const api = window.aurora;

export const state = {
  info: {},
  settings: {},
  theme: null,
  player: {},
  formats: [],
  downloads: new Map(),
  shortcutLabels: {},
  shortcutStatus: {},
  nav: { canGoBack: false, canGoForward: false, url: '', pageKind: null, loading: false },
  tools: null,
  toolsProgress: null
};

const bus = new EventTarget();
export function emit(name, detail) { bus.dispatchEvent(new CustomEvent(name, { detail })); }
export function on(name, fn) { const h = (e) => fn(e.detail); bus.addEventListener(name, h); return () => bus.removeEventListener(name, h); }

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function get(obj, key) { return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }

export async function setSetting(key, value) {
  state.settings = await api.invoke('settings:set', key, value);
  emit('settings', state.settings);
}

export function toast(text, kind = '') { emit('toast', { text, kind }); }

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function fillRange(input) {
  const min = Number(input.min || 0); const max = Number(input.max || 100);
  input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`);
}

export function formatOptions(formats, selected) {
  const groups = {};
  for (const f of formats) (groups[f.group] ||= []).push(f);
  return Object.entries(groups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((f) =>
    `<option value="${esc(f.id)}" ${f.id === selected ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}</optgroup>`).join('');
}

export function bytes(n) {
  if (!n) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i > 1 ? 1 : 0)} ${u[i]}`;
}
