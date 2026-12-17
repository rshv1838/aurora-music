// Main-world script for the YouTube Music page. It sees each song's player response before the
// player does, and (depending on settings) removes ads and trims audio streams to a quality tier.
// Run again with new settings to update them; the hook itself is only installed once.
const { filterAudioFormats, AUDIO_PREFS } = require('./audioQuality');
const { pruneAds } = require('./adblock');

function pageHookSource({ audio = 'auto', adblock = false } = {}) {
  const cfg = { audio: AUDIO_PREFS.includes(audio) ? audio : 'auto', adblock: !!adblock };
  return `(() => {
  const st = window.__auroraHook || (window.__auroraHook = { hooked: false, patched: 0, adsRemoved: 0 });
  st.audio = ${JSON.stringify(cfg.audio)};
  st.adblock = ${JSON.stringify(cfg.adblock)};
  if (st.hooked) return true;
  st.hooked = true;
  const filterAudio = ${filterAudioFormats.toString()};
  const pruneAds = ${pruneAds.toString()};
  const active = () => st.adblock || st.audio !== 'auto';
  const patch = (data) => {
    if (!data || typeof data !== 'object') return false;
    let changed = false;
    if (st.adblock) { const n = pruneAds(data); if (n) { st.adsRemoved += n; changed = true; } }
    const sd = data.streamingData;
    if (st.audio !== 'auto' && sd && Array.isArray(sd.adaptiveFormats)) {
      sd.adaptiveFormats = filterAudio(sd.adaptiveFormats, st.audio);
      st.patched++;
      changed = true;
    }
    return changed;
  };
  st.patch = patch;

  // Each song's data comes from /youtubei/v1/player (and /next, which can embed one).
  const PLAYER_URL = /(^|\\/)youtubei\\/v1\\/(player|next)(\\?|$)/;
  const origFetch = window.fetch;
  window.fetch = async function (input, init) {
    const res = await origFetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || String(input || '');
      if (active() && res.ok && PLAYER_URL.test(url)) {
        const data = await res.clone().json();
        if (patch(data)) return new Response(JSON.stringify(data), { status: res.status, statusText: res.statusText, headers: res.headers });
      }
    } catch (e) { /* leave the response alone */ }
    return res;
  };

  // A first song can also arrive embedded in the page.
  try {
    let initial = window.ytInitialPlayerResponse;
    if (initial) patch(initial);
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      get() { return initial; },
      set(v) { try { patch(v); } catch (e) {} initial = v; }
    });
  } catch (e) { /* property already locked */ }
  return true;
})()`;
}

module.exports = { pageHookSource };
