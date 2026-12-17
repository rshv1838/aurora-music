// Configurable global hotkeys (work while the app is in the background).
// Hardware media keys are handled natively by Chromium's Windows media integration (SMTC).
const { globalShortcut } = require('electron');

const LABELS = {
  playPause: 'Play / pause', next: 'Next track', previous: 'Previous track', volumeUp: 'Volume up', volumeDown: 'Volume down',
  like: 'Like current song', download: 'Download current song', miniPlayer: 'Toggle mini player', showHide: 'Show / hide window'
};

class Shortcuts {
  constructor({ store, actions }) {
    this.store = store;
    this.actions = actions;
    this.status = {};
  }

  register() {
    globalShortcut.unregisterAll();
    this.status = {};
    if (!this.store.get('shortcuts.enabled')) return this.status;
    const map = this.store.get('shortcuts');
    for (const id of Object.keys(LABELS)) {
      const accel = map[id];
      if (!accel || !this.actions[id]) continue;
      let ok = false;
      try { ok = globalShortcut.register(accel, () => this.actions[id]()); } catch { ok = false; }
      this.status[id] = ok ? 'ok' : 'conflict';
    }
    return this.status;
  }

  dispose() { globalShortcut.unregisterAll(); }
}

module.exports = { Shortcuts, SHORTCUT_LABELS: LABELS };
