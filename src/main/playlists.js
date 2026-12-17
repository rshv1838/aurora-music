// Local playlists, saved on this PC (no Google account needed). An item is either a
// YouTube Music song (streamed, needs internet) or a downloaded file from the Library.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const newId = () => crypto.randomBytes(6).toString('hex');
const str = (v, max = 300) => String(v ?? '').slice(0, max);

/** Clean an item from the renderer or the page; returns null if unusable. */
function cleanItem(it) {
  if (!it || typeof it !== 'object') return null;
  if (it.kind === 'local' && it.libId) {
    return { key: newId(), kind: 'local', libId: str(it.libId, 40), title: str(it.title), artist: str(it.artist), album: str(it.album), art: str(it.art, 2000), duration: Number(it.duration) || 0 };
  }
  const videoId = str(it.videoId, 20);
  if (!/^[\w-]{6,20}$/.test(videoId)) return null;
  return { key: newId(), kind: 'yt', videoId, title: str(it.title) || 'Unknown song', artist: str(it.artist), album: str(it.album), art: str(it.art, 2000), duration: Number(it.duration) || 0 };
}

const sameSong = (a, b) => a.kind === b.kind && (a.kind === 'yt' ? a.videoId === b.videoId : a.libId === b.libId);

class Playlists extends EventEmitter {
  constructor(dir) {
    super();
    this.file = path.join(dir, 'playlists.json');
    this.items = [];
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(data.playlists)) this.items = data.playlists;
    } catch { /* none yet */ }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, playlists: this.items }, null, 1));
      fs.renameSync(tmp, this.file);
    } catch (e) { console.warn('[playlists] save failed', e.message); }
    this.emit('changed', this.list());
  }

  list() { return this.items; }

  get(id) { return this.items.find((p) => p.id === id) || null; }

  create(name, items = []) {
    const n = str(name, 100).trim() || this._nextName();
    const pl = { id: newId(), name: n, created: Date.now(), updated: Date.now(), items: [] };
    for (const it of items) { const c = cleanItem(it); if (c) pl.items.push(c); }
    this.items.unshift(pl);
    this._save();
    return pl;
  }

  _nextName() {
    let i = this.items.length + 1;
    while (this.items.some((p) => p.name === `My playlist ${i}`)) i++;
    return `My playlist ${i}`;
  }

  rename(id, name) {
    const pl = this.get(id);
    const n = str(name, 100).trim();
    if (!pl || !n) return false;
    pl.name = n; pl.updated = Date.now();
    this._save();
    return true;
  }

  remove(id) {
    const before = this.items.length;
    this.items = this.items.filter((p) => p.id !== id);
    if (this.items.length !== before) this._save();
    return this.items.length !== before;
  }

  /** Add items; songs already in the playlist are skipped. Returns how many were added. */
  add(id, items) {
    const pl = this.get(id);
    if (!pl) return 0;
    let added = 0;
    for (const it of items || []) {
      const c = cleanItem(it);
      if (!c || pl.items.some((x) => sameSong(x, c))) continue;
      pl.items.push(c);
      added++;
    }
    if (added) { pl.updated = Date.now(); this._save(); }
    return added;
  }

  removeItem(id, key) {
    const pl = this.get(id);
    if (!pl) return false;
    const n = pl.items.length;
    pl.items = pl.items.filter((x) => x.key !== key);
    if (pl.items.length !== n) { pl.updated = Date.now(); this._save(); }
    return pl.items.length !== n;
  }

  move(id, from, to) {
    const pl = this.get(id);
    if (!pl || from === to || from < 0 || to < 0 || from >= pl.items.length || to >= pl.items.length) return false;
    const [it] = pl.items.splice(from, 1);
    pl.items.splice(to, 0, it);
    pl.updated = Date.now();
    this._save();
    return true;
  }

}

module.exports = { Playlists, cleanItem };
