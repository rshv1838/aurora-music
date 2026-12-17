// Audio quality for YouTube Music. The website has no audio-quality control: for every song its player
// fetches /youtubei/v1/player, whose streamingData.adaptiveFormats lists the audio streams on offer
// (e.g. Opus 50/70/160 kbps, AAC 48/128 kbps, and 256 kbps Opus/AAC with Premium), and then picks one.
// Aurora trims that list to the chosen tier, so the player can only pick a stream from it.

const AUDIO_PREFS = ['auto', 'high', 'normal', 'low'];
const AUDIO_LABELS = { auto: 'Auto', high: 'High', normal: 'Normal', low: 'Low' };
const AUDIO_HINTS = {
  auto: 'YouTube Music decides',
  high: 'up to 256 kbps',
  normal: '~128 kbps',
  low: 'data saver'
};

// Well-known YouTube audio streams, for showing what is playing.
const AUDIO_ITAGS = {
  139: 'AAC 48 kbps', 140: 'AAC 128 kbps', 141: 'AAC 256 kbps',
  249: 'Opus 50 kbps', 250: 'Opus 70 kbps', 251: 'Opus 160 kbps', 774: 'Opus 256 kbps'
};

// Self-contained (it is also serialized into the page): keeps, per codec and audio track, the one stream
// that matches the tier. Video streams and anything it does not understand pass through unchanged.
function filterAudioFormats(formats, tier) {
  if (!Array.isArray(formats) || !tier || tier === 'auto') return formats;
  const isAudio = (f) => !!f && typeof f.mimeType === 'string' && f.mimeType.indexOf('audio/') === 0;
  const rate = (f) => Number(f.averageBitrate || f.bitrate) || 0;
  const audio = formats.filter(isAudio);
  if (audio.length < 2) return formats;
  const groups = {};
  for (const f of audio) {
    const codec = /opus/i.test(f.mimeType) ? 'opus' : /mp4a/i.test(f.mimeType) ? 'aac' : f.mimeType.split(';')[0];
    const key = `${codec}|${(f.audioTrack && f.audioTrack.id) || ''}|${f.isDrc ? 'drc' : ''}`;
    (groups[key] = groups[key] || []).push(f);
  }
  const keep = new Set();
  for (const key of Object.keys(groups)) {
    const g = groups[key].slice().sort((a, b) => rate(a) - rate(b));
    let pick;
    if (tier === 'high') pick = g[g.length - 1];
    else if (tier === 'low') pick = g[0];
    else {
      const under = g.filter((f) => rate(f) <= 140000);
      pick = under.length ? under[under.length - 1] : g[0];
    }
    keep.add(pick);
  }
  return formats.filter((f) => !isAudio(f) || keep.has(f));
}

// Main-world script for the YouTube Music page: wraps fetch so player responses are trimmed.
function pageHookSource(tier) {
  return `(() => {
  const st = window.__auroraAQ || (window.__auroraAQ = { tier: 'auto', hooked: false, patched: 0 });
  st.tier = ${JSON.stringify(AUDIO_PREFS.includes(tier) ? tier : 'auto')};
  if (st.hooked) return true;
  st.hooked = true;
  const filter = ${filterAudioFormats.toString()};
  const origFetch = window.fetch;
  window.fetch = async function (input, init) {
    const res = await origFetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || String(input || '');
      if (st.tier !== 'auto' && res.ok && /(^|\\/)youtubei\\/v1\\/player(\\?|$)/.test(url)) {
        const data = await res.clone().json();
        const sd = data && data.streamingData;
        if (sd && Array.isArray(sd.adaptiveFormats)) {
          sd.adaptiveFormats = filter(sd.adaptiveFormats, st.tier);
          st.patched++;
          return new Response(JSON.stringify(data), { status: res.status, statusText: res.statusText, headers: res.headers });
        }
      }
    } catch (e) { /* leave the response alone */ }
    return res;
  };
  return true;
})()`;
}

// "opus (251)" or "avc1.64001f (136) / mp4a.40.2 (140)" -> "Opus 160 kbps"
function describeAudio(codecs) {
  const m = String(codecs || '').match(/(opus|mp4a[^\s(]*)\s*\((\d+)\)/i);
  if (!m) return '';
  return AUDIO_ITAGS[m[2]] || `${/opus/i.test(m[1]) ? 'Opus' : 'AAC'} (format ${m[2]})`;
}

module.exports = { AUDIO_PREFS, AUDIO_LABELS, AUDIO_HINTS, AUDIO_ITAGS, filterAudioFormats, pageHookSource, describeAudio };
