import { icon } from '../shared/icons.js';
import { applyTheme, applyDynamic, Backdrop } from '../shared/theme-runtime.js';

const api = window.aurora;
const $ = (s) => document.querySelector(s);

$('#expand').innerHTML = icon('maximize-2', 14);
$('#close').innerHTML = icon('x', 15);
$('[data-cmd="previous"]').innerHTML = icon('skip-back', 17);
$('[data-cmd="next"]').innerHTML = icon('skip-forward', 17);
$('#like').innerHTML = icon('thumbs-up', 16);
$('#dl').innerHTML = icon('download', 16);
$('#art-empty').innerHTML = icon('music', 30);

const backdrop = new Backdrop($('#backdrop'));
backdrop.set({ type: 'albumArt', blur: 28, dim: 0.62 });

const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
};

let player = {};
let lastUpdate = 0;
let lastPP = null;

function render(p) {
  player = p;
  lastUpdate = performance.now();
  document.body.classList.toggle('empty', !p.hasSong);
  $('#title').textContent = p.hasSong ? p.title : 'Nothing playing';
  $('#artist').textContent = p.hasSong ? [p.artist, p.album].filter(Boolean).join(' · ') : 'Pick something in Aurora';
  document.title = p.hasSong ? `${p.title} — ${p.artist}` : 'Aurora Mini Player';
  const art = $('#art');
  if (p.art && art.getAttribute('src') !== p.art) art.src = p.art;
  art.hidden = !p.art;
  $('#art-empty').hidden = !!p.art;
  if (lastPP !== p.isPlaying) {
    $('#pp').innerHTML = icon(p.isPlaying ? 'pause' : 'play', 17);
    lastPP = p.isPlaying;
  }
  $('#like').classList.toggle('on', p.likeStatus === 'LIKE');
  // A downloaded file can't be liked or downloaded again.
  $('#like').hidden = $('#dl').hidden = p.source === 'local';
  backdrop.setArt(p.art);
  paintTime();
}

function paintTime() {
  const p = player;
  let pos = p.position || 0;
  if (p.isPlaying) pos += (performance.now() - lastUpdate) / 1000;
  pos = Math.min(pos, p.duration || pos);
  $('#pos').textContent = fmt(pos);
  $('#dur').textContent = fmt(p.duration);
  $('#fill').style.width = p.duration ? `${(pos / p.duration) * 100}%` : '0%';
}
setInterval(paintTime, 250);

for (const b of document.querySelectorAll('[data-cmd]')) {
  b.addEventListener('click', () => api.invoke('player:command', b.dataset.cmd));
}
$('#dl').addEventListener('click', () => api.invoke('dl:current'));
$('#expand').addEventListener('click', () => api.invoke('mini:showMain'));
$('#close').addEventListener('click', () => api.invoke('win:control', 'close'));
$('#seek').addEventListener('click', (e) => {
  if (!player.duration) return;
  const r = e.currentTarget.getBoundingClientRect();
  const t = ((e.clientX - r.left) / r.width) * player.duration;
  api.invoke('player:command', 'seek', t);
  player = { ...player, position: t };
  lastUpdate = performance.now();
  paintTime();
});
document.addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); api.invoke('player:command', 'playPause'); }
  if (e.key === 'ArrowRight') api.invoke('player:command', 'next');
  if (e.key === 'ArrowLeft') api.invoke('player:command', 'previous');
  if (e.key === 'Escape') api.invoke('win:control', 'close');
});

const boot = await api.invoke('app:boot');
applyTheme(boot.theme);
applyDynamic(boot.dynamicVars);
render(boot.player);
api.on('player:state', render);
api.on('theme:applied', applyTheme);
api.on('theme:dynamic', applyDynamic);
