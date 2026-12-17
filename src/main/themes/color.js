// Color helpers + album-art palette extraction (runs in the main process on raw bitmaps).

function clamp(v, lo = 0, hi = 1) { return Math.min(hi, Math.max(lo, v)); }

function parseColor(input) {
  if (!input || typeof input !== 'string') return null;
  let s = input.trim().toLowerCase();
  if (s[0] === '#') {
    s = s.slice(1);
    if (s.length === 3 || s.length === 4) s = s.split('').map((c) => c + c).join('');
    if (s.length !== 6 && s.length !== 8) return null;
    const n = parseInt(s.slice(0, 6), 16);
    if (Number.isNaN(n)) return null;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3] };
  return null;
}

function toHex({ r, g, b }) {
  const h = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function rgbToHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  let h = 0; let s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return { h: h * 360, s, l };
}

function hslToRgb({ h, s, l }) {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) return { r: l * 255, g: l * 255, b: l * 255 };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return { r: f(h + 1 / 3) * 255, g: f(h) * 255, b: f(h - 1 / 3) * 255 };
}

function hsl(h, s, l) { return toHex(hslToRgb({ h, s: clamp(s), l: clamp(l) })); }

function luminance(c) {
  const rgb = typeof c === 'string' ? parseColor(c) : c;
  if (!rgb) return 0;
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

function contrast(a, b) {
  const la = luminance(a); const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function readableOn(bg) {
  return contrast(bg, '#ffffff') >= contrast(bg, '#0b0b0f') ? '#ffffff' : '#0b0b0f';
}

function mix(a, b, t) {
  const A = parseColor(a); const B = parseColor(b);
  if (!A || !B) return a;
  return toHex({ r: A.r + (B.r - A.r) * t, g: A.g + (B.g - A.g) * t, b: A.b + (B.b - A.b) * t });
}

/**
 * Extract a palette from a BGRA bitmap (nativeImage.toBitmap()).
 * Buckets pixels by hue/saturation/lightness and scores buckets by population * vibrancy.
 */
function extractPalette(bitmap, width, height) {
  const buckets = new Map();
  const step = Math.max(1, Math.floor((width * height) / 6000));
  let total = 0; let sumL = 0;
  for (let i = 0; i < width * height; i += step) {
    const o = i * 4;
    const b = bitmap[o]; const g = bitmap[o + 1]; const r = bitmap[o + 2]; const a = bitmap[o + 3];
    if (a < 128) continue;
    const c = rgbToHsl({ r, g, b });
    sumL += c.l; total++;
    const key = `${Math.round(c.h / 15)}|${Math.round(c.s * 4)}|${Math.round(c.l * 5)}`;
    let e = buckets.get(key);
    if (!e) { e = { n: 0, r: 0, g: 0, b: 0 }; buckets.set(key, e); }
    e.n++; e.r += r; e.g += g; e.b += b;
  }
  if (!total) return null;

  let best = null; let bestScore = -1; let dominant = null; let domN = -1;
  for (const e of buckets.values()) {
    const avg = { r: e.r / e.n, g: e.g / e.n, b: e.b / e.n };
    const c = rgbToHsl(avg);
    if (e.n > domN) { domN = e.n; dominant = c; }
    // Prefer saturated, mid-light colours that still have some presence in the image.
    const vib = c.s * (1 - Math.abs(c.l - 0.55) * 1.6);
    const score = Math.pow(e.n / total, 0.45) * Math.max(0, vib);
    if (score > bestScore) { bestScore = score; best = c; }
  }
  const avgL = sumL / total;
  const vibrant = best && best.s > 0.18 ? best : null;
  return { vibrant, dominant, avgLightness: avgL };
}

/** Turn an extracted palette into theme colour overrides. mode: 'accent' | 'full' */
function paletteToVars(pal, mode, baseColors) {
  if (!pal) return null;
  const src = pal.vibrant || pal.dominant;
  if (!src) return null;
  const greyish = !pal.vibrant;
  const h = src.h;
  const s = greyish ? Math.min(src.s, 0.12) : clamp(src.s, 0.5, 0.9);
  const accent = greyish ? hsl(h, s, 0.78) : hsl(h, s, clamp(src.l, 0.58, 0.68));
  const out = { accent, accentText: readableOn(accent) };
  if (mode === 'full') {
    const bs = greyish ? 0.06 : clamp(src.s * 0.45, 0.12, 0.38);
    out.background = hsl(h, bs, 0.065);
    out.surface = hsl(h, bs, 0.095);
    out.surfaceAlt = hsl(h, bs, 0.135);
    out.border = hsl(h, bs * 0.9, 0.19);
    out.text = hsl(h, Math.min(bs, 0.2), 0.94);
    out.textSecondary = hsl(h, Math.min(bs, 0.18), 0.7);
  } else if (baseColors && contrast(accent, baseColors.background) < 2.2) {
    // Keep accent legible against light/odd backgrounds.
    out.accent = mix(accent, baseColors.text, 0.35);
    out.accentText = readableOn(out.accent);
  }
  return out;
}

module.exports = { parseColor, toHex, rgbToHsl, hslToRgb, hsl, luminance, contrast, readableOn, mix, extractPalette, paletteToVars, clamp };
