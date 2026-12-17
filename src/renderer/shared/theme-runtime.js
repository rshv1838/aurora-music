// Applies theme variables + backdrop to Aurora's own pages (shell and mini player).
let baseVars = {};
let dynVars = {};

function paint() {
  const root = document.documentElement;
  const merged = { ...baseVars, ...dynVars };
  for (const [k, v] of Object.entries(merged)) root.style.setProperty(k, v);
}

export function applyTheme(payload) {
  if (!payload) return;
  // Remove variables that the new theme no longer defines.
  for (const k of Object.keys(baseVars)) if (!(k in payload.vars)) document.documentElement.style.removeProperty(k);
  baseVars = { ...payload.vars };
  document.documentElement.dataset.theme = payload.id;
  document.documentElement.classList.toggle('classic', !!payload.classic);
  document.documentElement.classList.toggle('glass', payload.vars['--au-blur'] !== '0px');
  paint();
}

export function applyDynamic(vars) {
  for (const k of Object.keys(dynVars)) if (!(vars && k in vars)) document.documentElement.style.removeProperty(k);
  dynVars = { ...(vars || {}) };
  paint();
}

/** Cross-fading backdrop: gradient, custom image, or the current album art. */
export class Backdrop {
  constructor(root) {
    this.root = root;
    this.a = root.querySelector('.bd-a');
    this.b = root.querySelector('.bd-b');
    this.grad = root.querySelector('.bd-gradient');
    this.dim = root.querySelector('.bd-dim');
    this.cfg = { type: 'none' };
    this.art = '';
    this.front = this.a;
    this.shownUrl = '';
  }

  set(cfg) {
    this.cfg = cfg || { type: 'none' };
    const { type } = this.cfg;
    this.root.dataset.type = type;
    this.grad.style.background = type === 'gradient' ? this.cfg.gradient : '';
    this.grad.classList.toggle('animate', type === 'gradient' && !!this.cfg.animate);
    this.root.style.setProperty('--bd-blur', `${this.cfg.blur || 0}px`);
    this.dim.style.opacity = type === 'none' ? 0 : String(this.cfg.dim ?? 0.5);
    if (type === 'image') this._show(this.cfg.image);
    else if (type === 'albumArt') this._show(this.art);
    else this._show('');
  }

  setArt(url) {
    this.art = url || '';
    if (this.cfg.type === 'albumArt') this._show(this.art);
  }

  _show(url) {
    if (url === this.shownUrl) return;
    this.shownUrl = url;
    const next = this.front === this.a ? this.b : this.a;
    const swap = () => {
      if (this.shownUrl !== url) return;
      next.style.backgroundImage = url ? `url("${url.replace(/"/g, '%22')}")` : '';
      next.classList.add('on');
      this.front.classList.remove('on');
      this.front = next;
    };
    if (!url) { swap(); return; }
    const img = new Image();
    img.onload = swap;
    img.onerror = swap;
    img.src = url;
  }
}
