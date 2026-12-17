// Unit tests for pure logic. Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { compile, normalize } = require('../src/main/themes/compiler');
const { BUILTIN } = require('../src/main/themes/builtin');
const { extractPalette, paletteToVars, contrast, readableOn } = require('../src/main/themes/color');
const { FORMATS, getFormat } = require('../src/main/downloads/formats');
const { classify, splitArgs, friendlyError } = require('../src/main/downloads/DownloadManager');

test('every built-in theme compiles', () => {
  for (const t of BUILTIN) {
    const c = compile(t);
    assert.equal(c.id, t.id);
    assert.match(c.pageCss, /--au-accent:/);
    assert.ok(c.vars['--au-bg'].startsWith('#'));
  }
});

test('classic theme injects only variables and Aurora widgets', () => {
  const c = compile(BUILTIN.find((t) => t.id === 'classic'));
  assert.ok(!c.pageCss.includes('--ytmusic-general-background-c'));
  assert.ok(c.pageCss.includes('.au-dl-btn'));
  assert.equal(c.viewTransparent, false);
});

test('backdrop themes make the page transparent', () => {
  const c = compile(BUILTIN.find((t) => t.id === 'aurora'));
  assert.equal(c.viewTransparent, true);
  assert.equal(c.vars['--au-page-bg'], 'transparent');
});

test('theme values cannot break out of their CSS declarations', () => {
  const t = normalize({
    id: '../../evil', name: 'x',
    colors: { accent: 'red;}</style><script>', background: '#123' },
    font: { family: 'Arial; } body { display:none' },
    backdrop: { type: 'gradient', gradient: 'red } * { color: red' }
  });
  assert.equal(t.id, '------evil');
  assert.equal(t.colors.accent, '#8b5cf6');
  assert.equal(t.colors.background, '#112233');
  assert.equal(t.font.family, '');
  assert.equal(t.backdrop.type, 'none');
});

test('image backdrops must be embedded data URLs', () => {
  assert.equal(normalize({ backdrop: { type: 'image', image: 'https://evil.example/x.png' } }).backdrop.type, 'none');
  assert.equal(normalize({ backdrop: { type: 'image', image: 'data:image/jpeg;base64,AAAA' } }).backdrop.type, 'image');
});

test('palette extraction finds the vibrant colour', () => {
  const w = 32; const h = 32; const buf = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const red = i % 4 === 0; // 25% vivid red, rest dark grey
    buf[o] = red ? 30 : 20; buf[o + 1] = red ? 40 : 20; buf[o + 2] = red ? 230 : 22; buf[o + 3] = 255; // BGRA
  }
  const pal = extractPalette(buf, w, h);
  assert.ok(pal.vibrant, 'vibrant colour found');
  assert.ok(pal.vibrant.h < 15 || pal.vibrant.h > 345, `hue ${pal.vibrant.h} should be red`);
  const vars = paletteToVars(pal, 'full');
  assert.ok(contrast(vars.text, vars.background) > 7, 'text stays readable on generated background');
  assert.ok(contrast(vars.accentText, vars.accent) > 3);
});

test('readableOn picks a legible text colour', () => {
  assert.equal(readableOn('#000000'), '#ffffff');
  assert.equal(readableOn('#ffffff'), '#0b0b0f');
});

test('URL classification', () => {
  assert.equal(classify('https://music.youtube.com/watch?v=abc&list=RDAMVM'), 'track');
  assert.equal(classify('https://youtu.be/abc'), 'track');
  assert.equal(classify('https://music.youtube.com/playlist?list=PL123'), 'playlist');
  assert.equal(classify('https://music.youtube.com/playlist?list=OLAK5uy_abc'), 'album');
  assert.equal(classify('https://music.youtube.com/browse/MPREb_abc'), 'album');
  assert.equal(classify('https://music.youtube.com/channel/UCabc'), 'artist');
  assert.equal(classify('ftp://x'), null);
  assert.equal(classify('not a url'), null);
});

test('formats are unique and well formed', () => {
  const ids = new Set(FORMATS.map((f) => f.id));
  assert.equal(ids.size, FORMATS.length);
  for (const f of FORMATS) {
    assert.ok(f.args.includes('-f'), `${f.id} selects a format`);
    if (!f.video) assert.ok(f.args.includes('-x'), `${f.id} extracts audio`);
  }
  assert.equal(getFormat('nope').id, FORMATS[0].id);
});

test('extra-args splitting honours quotes', () => {
  assert.deepEqual(splitArgs('--proxy "" --sponsorblock-remove "music_offtopic,intro"'), ['--proxy', '', '--sponsorblock-remove', 'music_offtopic,intro']);
  assert.deepEqual(splitArgs(''), []);
});

test('friendly errors', () => {
  assert.match(friendlyError('ERROR: [youtube] x: Sign in to confirm you’re not a bot'), /not a bot/);
  assert.match(friendlyError('ERROR: unable to download video data: HTTP Error 403: Forbidden'), /Update yt-dlp/);
  assert.match(friendlyError('ERROR: Failed to resolve music.youtube.com'), /internet connection/);
  assert.equal(friendlyError('ERROR: [generic] Something odd'), 'Something odd');
});

test('updater: version comparison', () => {
  const { newer } = require('../src/main/updater');
  assert.equal(newer('1.0.12', '1.0.9'), true);
  assert.equal(newer('v1.0.3', '1.0.0'), true);
  assert.equal(newer('1.0.3', '1.0.3'), false);
  assert.equal(newer('1.0.2', '1.1.0'), false);
});

test('updater: release notes become plain text lines', () => {
  const { notesToLines } = require('../src/main/updater');
  assert.deepEqual(notesToLines('<h2>What&#39;s new</h2><ul><li>Fix <b>mini</b> player (abc1234)</li><li>New theme</li></ul>'),
    ['• Fix mini player (abc1234)', '• New theme']);
  assert.deepEqual(notesToLines("## What's new\n\n- Fix lyrics (1a2b3c4)\n- Faster downloads"),
    ['• Fix lyrics (1a2b3c4)', '• Faster downloads']);
  assert.deepEqual(notesToLines(''), []);
});

test('playback quality: best level within the preference', () => {
  const { pickQuality } = require('../src/main/player');
  const levels = ['hd1080', 'hd720', 'large', 'medium', 'small', 'tiny', 'auto'];
  assert.equal(pickQuality('hd720', levels), 'hd720');
  assert.equal(pickQuality('hd1440', levels), 'hd1080');
  assert.equal(pickQuality('auto', levels), 'auto');
  assert.equal(pickQuality('hd720', []), 'auto'); // audio-only track
  assert.equal(pickQuality('tiny', ['hd720', 'large']), 'large'); // nothing low enough: lowest offered
});

test('themes never blur the sidebar (it breaks the slide-out drawer)', () => {
  const { compile } = require('../src/main/themes/compiler');
  const { BUILTIN } = require('../src/main/themes/builtin');
  for (const t of BUILTIN) {
    const css = compile(t).pageCss;
    if (t.classic) continue; // Classic leaves YouTube Music's own styles alone
    const rule = css.slice(css.indexOf('#guide-wrapper, #mini-guide-background, #guide-spacer'));
    const body = rule.slice(0, rule.indexOf('}'));
    assert.match(body, /backdrop-filter: none/, t.id);
  }
});

test('audio quality: player stream list is trimmed to the chosen tier', () => {
  const { filterAudioFormats, describeAudio } = require('../src/main/audioQuality');
  const { pageHookSource } = require('../src/main/pageHook');
  const fs = require('fs');
  const formats = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'mock-ytm/youtubei/v1/player'), 'utf8')).streamingData.adaptiveFormats;
  const audio = (tier) => filterAudioFormats(formats, tier).filter((f) => f.mimeType.startsWith('audio')).map((f) => f.itag).sort();
  assert.deepEqual(audio('high'), [141, 774]);
  assert.deepEqual(audio('normal'), [140, 251]);
  assert.deepEqual(audio('low'), [139, 249]);
  assert.equal(filterAudioFormats(formats, 'auto'), formats);
  assert.equal(filterAudioFormats(formats, 'low').filter((f) => f.mimeType.startsWith('video')).length, 2); // video untouched
  assert.equal(describeAudio('avc1.64001f (136) / opus (774)'), 'Opus 256 kbps');
  assert.equal(describeAudio('mp4a.40.2 (140)'), 'AAC 128 kbps');
  assert.doesNotThrow(() => new Function(`return ${pageHookSource({ audio: 'high', adblock: true })}`)); // valid script
});

test('ad blocker: ad fields are removed from player data, music data kept', () => {
  const { pruneAds } = require('../src/main/adblock');
  const data = {
    streamingData: { adaptiveFormats: [{ itag: 251 }] }, videoDetails: { videoId: 'x' },
    adPlacements: [{ a: 1 }, { a: 2 }], playerAds: [{ b: 1 }], adSlots: [{ c: 1 }], adBreakHeartbeatParams: 'p',
    playerResponse: { adPlacements: [{ d: 1 }] }
  };
  assert.equal(pruneAds(data), 6);
  assert.deepEqual(Object.keys(data).sort(), ['playerResponse', 'streamingData', 'videoDetails']);
  assert.deepEqual(data.playerResponse, {});
  assert.equal(pruneAds({ streamingData: {} }), 0);
});

test('library: title and artist guessed from file names', () => {
  const { guessFromName } = require('../src/main/library');
  assert.deepEqual(guessFromName('/m/Jagjit Singh - Hoshwalon Ko.mp3'), { artist: 'Jagjit Singh', title: 'Hoshwalon Ko' });
  assert.deepEqual(guessFromName('/m/Some Song [dQw4w9WgXcQ].opus'), { artist: '', title: 'Some Song' });
});

test('player: local library and YouTube Music sources do not mix', () => {
  const { Player } = require('../src/main/player');
  const p = new Player();
  const sent = [];
  p.on('local-command', (c) => sent.push(c.cmd));
  p.update({ title: 'YT song', isPlaying: false });
  assert.equal(p.state.title, 'YT song');
  p.setSource('local');
  p.update({ title: 'Local song', isPlaying: true }, 'local');
  p.update({ title: 'YT song 2' }); // YouTube Music keeps reporting in the background
  assert.equal(p.state.title, 'Local song');
  assert.equal(p.state.source, 'local');
  p.command('next');
  assert.deepEqual(sent, ['next']);
  let started = false;
  p.on('ytm-started', () => { started = true; });
  p.update({ isPlaying: true });
  assert.ok(started);
  p.setSource('ytm');
  assert.equal(p.state.title, 'YT song 2');
});

test('playlists: add, skip duplicates, reorder, rename, persist', () => {
  const os = require('os'); const fs = require('fs'); const path = require('path');
  const { Playlists } = require('../src/main/playlists');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurora-pl-'));
  const p = new Playlists(dir);
  const pl = p.create('', [{ kind: 'yt', videoId: 'abcdefghijk', title: 'A' }]);
  assert.equal(pl.name, 'My playlist 1');
  assert.equal(p.add(pl.id, [{ kind: 'yt', videoId: 'abcdefghijk' }, { kind: 'local', libId: 'f1', title: 'B' }, { videoId: 'bad id!' }]), 1);
  assert.ok(p.move(pl.id, 1, 0));
  assert.ok(p.rename(pl.id, 'Road trip'));
  const again = new Playlists(dir).get(pl.id);
  assert.equal(again.name, 'Road trip');
  assert.deepEqual(again.items.map((i) => i.title), ['B', 'A']);
  assert.ok(p.removeItem(pl.id, again.items[0].key));
  assert.ok(p.remove(pl.id));
});
