import { icon } from '../shared/icons.js';
import { api, state, emit, on, esc, get, setSetting, toast, formatOptions, fillRange } from './lib.js';

const TEMPLATE_HELP = 'Fields: %(title)s %(track)s %(artist)s %(album)s %(release_year)s %(playlist_title)s %(playlist_index)02d %(id)s — use / for sub-folders.';

function toggleRow(key, label, desc = '') {
  return `<div class="row"><div class="grow"><div class="label">${label}</div>${desc ? `<div class="desc">${desc}</div>` : ''}</div>
    <label class="toggle"><input type="checkbox" data-set="${key}"><span></span></label></div>`;
}

function accelFromEvent(e) {
  const key = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('CommandOrControl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  const map = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', '+': 'Plus' };
  let k = map[key] || (key.length === 1 ? key.toUpperCase() : key);
  if (/^F\d{1,2}$/.test(k) || ['MediaPlayPause', 'MediaNextTrack', 'MediaPreviousTrack', 'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'Delete'].includes(k)) return [...mods, k].join('+');
  if (!mods.length) return null; // require a modifier for normal keys
  return [...mods, k].join('+');
}
const prettyAccel = (a) => (a || '').replace('CommandOrControl', 'Ctrl').replace(/\+/g, ' + ');

export function initSettings(root) {
  const info = state.info;
  root.innerHTML = `
    <div class="section-title"><span>Downloads</span></div>
    <div class="card">
      <div class="row"><div class="grow"><div class="label">Save to</div><div class="path" id="set-folder"></div></div>
        <button class="btn small" data-act="folder">Change</button><button class="icon-btn small" data-act="open-folder" title="Open">${icon('folder-open', 15)}</button></div>
      <div class="row"><div class="grow"><div class="label">Default format</div></div>
        <select class="select" id="set-format" style="width:190px"></select></div>
      <div class="row" style="flex-wrap:wrap;padding:6px 0"><div class="label" style="width:100%">File names</div>
        <div class="segmented" data-seg="downloads.organize" style="width:100%">
          <button data-v="flat">Artist - Title</button><button data-v="artist-album">Artist › Album</button><button data-v="custom">Custom</button>
        </div>
        <input class="input mono" data-text="downloads.template" id="set-template" spellcheck="false" style="margin-top:6px">
        <div class="tiny muted" id="set-template-help">${esc(TEMPLATE_HELP)}</div>
      </div>
      ${toggleRow('downloads.playlistFolders', 'Folder per album / playlist', 'Albums get numbered tracks')}
      ${toggleRow('downloads.embedMetadata', 'Write tags', 'Title, artist, album, year, track number')}
      ${toggleRow('downloads.embedThumbnail', 'Embed cover art')}
      ${toggleRow('downloads.squareCover', 'Square cover art', 'Crop YouTube thumbnails to 1:1 album covers')}
      ${toggleRow('downloads.skipExisting', 'Skip files that already exist')}
      ${toggleRow('downloads.useCookies', 'Use my sign-in for downloads', 'Needed for private playlists, Liked Music, uploads and when YouTube asks to confirm you are not a bot. Your cookies are passed to yt-dlp in a temporary file that is deleted after each download.')}
      ${toggleRow('downloads.notifyOnComplete', 'Notify when a download finishes')}
      <div class="row"><div class="grow"><div class="label">Parallel downloads</div></div>
        <input type="range" min="1" max="6" step="1" data-num="downloads.concurrency" style="width:120px"><span class="val tiny" data-numval="downloads.concurrency" style="width:18px;text-align:right"></span></div>
      <div class="row" style="flex-wrap:wrap;padding:6px 0"><div class="grow"><div class="label">Extra yt-dlp options</div><div class="desc">Advanced. Example: --sponsorblock-remove music_offtopic</div></div>
        <input class="input mono" data-text="downloads.extraArgs" spellcheck="false" placeholder="(none)"></div>
    </div>

    <div class="section-title"><span>Download tools</span><button class="btn ghost small" data-act="tools-refresh">${icon('refresh-cw', 13)} Check</button></div>
    <div class="card" id="set-tools"></div>

    <div class="section-title"><span>Playback &amp; desktop</span></div>
    <div class="card">
      <div class="row"><div class="grow"><div class="label">Audio quality</div>
        <div class="desc">High is 256 kbps with YouTube Music Premium (about 160 kbps without). Applies from the next song. Also on the quality button in the player bar.</div></div>
        <select class="select" id="set-audio" style="width:150px">
          <option value="auto">Auto</option><option value="high">High</option><option value="normal">Normal (~128 kbps)</option><option value="low">Low (data saver)</option>
        </select></div>
      <div class="row"><div class="grow"><div class="label">Video quality</div>
        <div class="desc">For music videos.</div></div>
        <select class="select" id="set-quality" style="width:150px">
          <option value="auto">Auto</option><option value="hd2160">2160p (4K)</option><option value="hd1440">1440p</option>
          <option value="hd1080">1080p</option><option value="hd720">720p</option><option value="large">480p</option>
          <option value="medium">360p</option><option value="small">240p</option><option value="tiny">144p (data saver)</option>
        </select></div>
      ${toggleRow('general.notifications', 'Song change notifications', 'Shown when the window is in the background')}
      ${toggleRow('general.taskbarProgress', 'Show song progress on the taskbar button')}
      ${toggleRow('general.miniPlayerOnTop', 'Keep the mini player on top')}
      ${toggleRow('general.miniHidesMain', 'Hide the main window while the mini player is open')}
      ${toggleRow('library.openWhenOffline', 'Open the Library (downloaded songs) when you are offline')}
      <div class="row"><div class="grow"><div class="label">Page zoom</div></div>
        <input type="range" min="0.5" max="2" step="0.1" data-num="zoom" style="width:120px"><span class="val tiny" data-numval="zoom" style="width:38px;text-align:right"></span></div>
    </div>

    <div class="section-title"><span>Ad blocker</span></div>
    <div class="card">
      ${toggleRow('adblock.enabled', 'Block ads', 'Removes audio and video ads, ad tracking and "Try Premium" banners. Works signed in or signed out.')}
      ${toggleRow('adblock.keepPlaying', 'Keep playing', 'Answers "Are you still listening?" for you so music never stops')}
      <div class="row"><div class="grow desc" id="set-adstats">&nbsp;</div><button class="btn small ghost" data-act="adstats">${icon('refresh-cw', 13)}</button></div>
    </div>

    <div class="section-title"><span>Window &amp; startup</span></div>
    <div class="card">
      ${toggleRow('general.closeToTray', 'Closing the window keeps music playing', 'Aurora stays in the system tray; quit from the tray icon')}
      ${toggleRow('general.minimizeToTray', 'Minimize to tray')}
      ${info.platform === 'linux' ? '' : toggleRow('general.startOnLogin', `Start with ${info.isWin ? 'Windows' : 'the system'}`)}
      ${toggleRow('general.startMinimized', 'Start hidden in the tray')}
      ${toggleRow('general.resumeLastPage', 'Reopen the last page')}
      ${toggleRow('general.hardwareAcceleration', 'Hardware acceleration', 'Turn off if you see flickering or a black window. Needs a restart.')}
      <div class="row" id="restart-row" hidden><div class="grow desc">Restart to apply.</div><button class="btn small primary" data-act="relaunch">Restart now</button></div>
    </div>

    <div class="section-title"><span>Global shortcuts</span>
      <label class="toggle" title="Enable global shortcuts"><input type="checkbox" data-set="shortcuts.enabled"><span></span></label></div>
    <div class="card" id="set-shortcuts"></div>
    <div class="tiny muted" style="margin:6px 2px 0">Click a shortcut, then press the new key combination. Backspace clears it. Media keys and the Windows media overlay work automatically.</div>

    <div class="section-title"><span>Account</span></div>
    <div class="card">
      <div class="row" id="set-account"></div>
      <div class="row"><div class="grow"><div class="label">Sign out &amp; clear site data</div><div class="desc">Cookies, cache and storage for YouTube Music</div></div><button class="btn small danger" data-act="clear-data">Clear…</button></div>
      <div class="row"><div class="grow"><div class="label">App data folder</div><div class="desc">Settings, themes, download history</div></div><button class="btn small" data-act="open-data">Open</button></div>
    </div>

    <div class="section-title"><span>Updates</span></div>
    <div class="card" id="set-update"></div>
    <div class="card" style="margin-top:8px">
      ${toggleRow('updates.checkOnStartup', 'Check for updates automatically', 'On start and every few hours. New versions are built from every change pushed to GitHub.')}
      ${toggleRow('updates.autoDownload', 'Download updates in the background', 'You choose when to restart and install')}
    </div>

    <div class="about">
      <img src="../../../assets/icons/logo.svg" alt="">
      <h3>Aurora Music ${esc(info.version)}</h3>
      <div class="tiny muted">Electron ${esc(info.electron)} · Chromium ${esc(info.chrome)} · Node ${esc(info.node)}</div>
      <p class="tiny muted">An unofficial desktop client. Not affiliated with, endorsed by or sponsored by Google or YouTube. Only download content you have the right to download.</p>
    </div>`;

  const $ = (s) => root.querySelector(s);
  let hwAtStart = state.settings.general.hardwareAcceleration;

  function render() {
    const s = state.settings;
    for (const el of root.querySelectorAll('[data-set]')) el.checked = !!get(s, el.dataset.set);
    for (const el of root.querySelectorAll('[data-num]')) {
      el.value = get(s, el.dataset.num); fillRange(el);
      const lab = root.querySelector(`[data-numval="${el.dataset.num}"]`);
      if (lab) lab.textContent = el.dataset.num === 'zoom' ? `${Math.round(el.value * 100)}%` : el.value;
    }
    for (const el of root.querySelectorAll('[data-text]')) if (document.activeElement !== el) el.value = get(s, el.dataset.text) || '';
    for (const seg of root.querySelectorAll('[data-seg]')) for (const b of seg.children) b.classList.toggle('on', b.dataset.v === get(s, seg.dataset.seg));
    $('#set-folder').textContent = s.downloads.folder || info.defaultDownloadFolder;
    $('#set-folder').title = $('#set-folder').textContent;
    $('#set-format').innerHTML = formatOptions(state.formats, s.downloads.format);
    $('#set-quality').value = s.playback?.quality || 'auto';
    $('#set-audio').value = s.playback?.audio || 'auto';
    const custom = s.downloads.organize === 'custom';
    $('#set-template').hidden = !custom;
    $('#set-template-help').hidden = !custom;
    $('[data-set="downloads.squareCover"]').disabled = !s.downloads.embedThumbnail;
    $('#restart-row').hidden = s.general.hardwareAcceleration === hwAtStart;
    renderShortcuts();
  }

  function renderShortcuts() {
    const s = state.settings.shortcuts;
    const st = state.shortcutStatus || {};
    $('#set-shortcuts').innerHTML = Object.entries(state.shortcutLabels).map(([id, label]) => `
      <div class="row"><div class="grow"><div class="label">${esc(label)}</div></div>
        ${s.enabled && s[id] && st[id] === 'conflict' ? '<span class="badge warn" title="Another app already uses this shortcut">In use</span>' : ''}
        <input class="input kbd-input" readonly data-accel="${id}" value="${esc(prettyAccel(s[id]) || 'Not set')}" ${s.enabled ? '' : 'disabled'}></div>`).join('');
  }

  function renderTools() {
    const t = state.tools;
    const p = state.toolsProgress;
    const box = $('#set-tools');
    if (!t) { box.innerHTML = `<div class="row muted">${icon('loader-circle', 16, 'spin')} Checking…</div>`; return; }
    const row = (name, info, key, canInstall) => `
      <div class="row tool-row"><div class="grow">
        <div class="label">${name} ${info ? `<span class="badge ok">${esc(info.source)}</span>` : '<span class="badge error">missing</span>'}</div>
        <div class="desc ver" title="${esc(info?.path || '')}">${info ? esc(info.version) : 'Not installed'}</div></div>
        ${key === 'yt-dlp' && info ? `<button class="btn small" data-act="update-ytdlp" ${p ? 'disabled' : ''}>Update</button>` : ''}
        ${!info && canInstall ? `<button class="btn small primary" data-act="install" ${p ? 'disabled' : ''}>Install</button>` : ''}
        <button class="icon-btn small" data-act="pick-${key}" title="Use a custom ${name} executable">${icon('folder-open', 15)}</button>
      </div>`;
    box.innerHTML = row('yt-dlp', t.ytdlp, 'yt-dlp', t.canInstall) + row('ffmpeg', t.ffmpeg, 'ffmpeg', t.canInstallFfmpeg) +
      (p ? `<div class="progress ${p.total ? '' : 'indeterminate'}" style="margin:8px 0 4px"><i style="width:${p.total ? Math.round(p.done / p.total * 100) : 0}%"></i></div>
           <div class="tiny muted">${p.stage === 'extracting' ? `Extracting ${esc(p.label)}…` : `Downloading ${esc(p.label)}…`}</div>` : '') +
      ((state.settings.downloads.ytdlpPath || state.settings.downloads.ffmpegPath) ? `<div class="row"><div class="grow desc">Custom paths are set.</div><button class="btn small ghost" data-act="reset-paths">Reset to automatic</button></div>` : '');
  }
  on('tools', renderTools);

  function renderUpdate() {
    const u = state.update || {};
    const box = $('#set-update');
    const ver = `Version ${esc(u.current || info.version)}${u.commit ? ` <span class="badge" title="Git commit this build was made from">${icon('git-commit-horizontal', 12)} ${esc(u.commit)}</span>` : ''}`;
    const when = u.checkedAt ? ` · checked ${new Date(u.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
    let status = '';
    let action = `<button class="btn small" data-act="update-check" ${u.status === 'checking' ? 'disabled' : ''}>${u.status === 'checking' ? `${icon('loader-circle', 13, 'spin')} Checking…` : `${icon('refresh-cw', 13)} Check now`}</button>`;
    switch (u.status) {
      case 'latest': status = `${icon('circle-check', 14)} You're up to date${when}`; break;
      case 'available':
        status = `New version <b>${esc(u.version)}</b> available`;
        action = u.canInstall
          ? `<button class="btn small primary" data-act="update-download">${icon('download', 13)} Download</button>`
          : `<button class="btn small primary" data-act="update-download">${icon('external-link', 13)} Get it</button>`;
        break;
      case 'downloading': status = `Downloading ${esc(u.version)}… ${u.progress || 0}%`; action = ''; break;
      case 'ready':
        status = `<b>${esc(u.version)}</b> is downloaded and ready`;
        action = `<button class="btn small primary" data-act="update-install">${icon('circle-arrow-up', 13)} Restart &amp; update</button>`;
        break;
      case 'error': status = `<span style="color:#ff6b81">${esc(u.error)}</span>`; break;
      default:
        if (!u.packaged) status = 'Running from source: use <span class="mono">git pull</span> to update.';
    }
    const hint = u.packaged && u.portable
      ? '<div class="tiny muted" style="margin-top:4px">The portable version can\'t update itself. Use the installer to get automatic updates.</div>' : '';
    box.innerHTML = `
      <div class="row"><div class="grow"><div class="label">${ver}</div><div class="desc update-status">${status}</div></div>${action}</div>
      ${u.status === 'downloading' ? `<div class="progress" style="margin:2px 0 8px"><i style="width:${u.progress || 0}%"></i></div>` : ''}
      ${(u.status === 'available' || u.status === 'ready' || u.status === 'downloading') && u.notes?.length
        ? `<div class="tiny muted">What's new</div><div class="update-notes">${u.notes.map(esc).join('\n')}</div>` : ''}
      ${hint}`;
  }
  on('update', renderUpdate);

  // Sign-in lives here now that YouTube Music's own top bar is merged into Aurora's.
  let accountSig = '';
  function renderAccount() {
    const a = state.player?.account || { signedIn: null };
    const sig = `${a.signedIn}|${a.avatar}`;
    if (sig === accountSig) return;
    accountSig = sig;
    const box = $('#set-account');
    const pic = a.avatar ? `<img class="acct-pic" src="${esc(a.avatar)}" alt="">` : `<span class="acct-pic">${icon('user-round', 18)}</span>`;
    if (a.signedIn) {
      box.innerHTML = `${pic}<div class="grow"><div class="label">Signed in to YouTube Music</div>
        <div class="desc">Switch account, sign out, your channel and YouTube Music settings</div></div>
        <button class="btn small" data-act="account-menu">Account menu</button>`;
    } else {
      box.innerHTML = `${pic}<div class="grow"><div class="label">${a.signedIn === false ? 'Not signed in' : 'Checking…'}</div>
        <div class="desc">Sign in for your library, Liked Music, playlists and recommendations. Everything else works without it.</div></div>
        <button class="btn small primary" data-act="sign-in" ${a.signedIn === false ? '' : 'disabled'}>${icon('log-in', 14)} Sign in</button>
        <button class="icon-btn small" data-act="account-menu" title="YouTube Music settings">${icon('settings', 15)}</button>`;
    }
  }
  api.on('player:state', () => renderAccount());

  async function renderAdStats() {
    const st = await api.invoke('adblock:stats').catch(() => null);
    const el = $('#set-adstats');
    if (!st) return;
    if (!st.enabled) { el.textContent = 'Ad blocker is off.'; return; }
    const total = st.removed + st.blocked + st.skipped;
    el.textContent = total
      ? `This session: ${st.removed} ad slot${st.removed === 1 ? '' : 's'} removed · ${st.blocked} ad request${st.blocked === 1 ? '' : 's'} blocked · ${st.skipped} skipped`
      : 'No ads so far this session.';
  }
  on('tools-progress', renderTools);

  // ---------- events ----------
  root.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.set) setSetting(el.dataset.set, el.checked);
    if (el.dataset.num) setSetting(el.dataset.num, Number(el.value));
    if (el.dataset.text) setSetting(el.dataset.text, el.value.trim());
    if (el.id === 'set-format') setSetting('downloads.format', el.value);
    if (el.id === 'set-quality') setSetting('playback.quality', el.value);
    if (el.id === 'set-audio') setSetting('playback.audio', el.value);
  });
  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.num) {
      fillRange(el);
      const lab = root.querySelector(`[data-numval="${el.dataset.num}"]`);
      if (lab) lab.textContent = el.dataset.num === 'zoom' ? `${Math.round(el.value * 100)}%` : el.value;
    }
  });

  root.addEventListener('click', async (e) => {
    const segBtn = e.target.closest('[data-seg] button');
    if (segBtn) {
      const key = segBtn.parentElement.dataset.seg;
      await setSetting(key, segBtn.dataset.v);
      if (key === 'downloads.organize' && segBtn.dataset.v === 'custom') $('#set-template').focus();
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    switch (b.dataset.act) {
      case 'folder': {
        const p = await api.invoke('settings:pickFolder', state.settings.downloads.folder);
        if (p) setSetting('downloads.folder', p);
        break;
      }
      case 'open-folder': api.invoke('dl:openFolder'); break;
      case 'open-data': api.invoke('settings:openPath', 'userData'); break;
      case 'clear-data': if (await api.invoke('app:clearData')) toast('Signed out and cleared.'); break;
      case 'relaunch': api.invoke('app:relaunch'); break;
      case 'tools-refresh': emit('tools:refresh'); break;
      case 'update-check': state.update = { ...state.update, status: 'checking' }; renderUpdate(); state.update = await api.invoke('update:check'); renderUpdate(); break;
      case 'update-download': api.invoke('update:download'); break;
      case 'adstats': renderAdStats(); break;
      case 'sign-in': api.invoke('account:signIn'); emit('panel', null); break;
      case 'account-menu': api.invoke('account:menu'); emit('panel', null); break;
      case 'update-install': api.invoke('update:install'); break;
      case 'install': emit('tools:install'); break;
      case 'update-ytdlp':
        try {
          state.tools = await api.invoke('dl:updateYtdlp');
          toast(`yt-dlp updated to ${state.tools.ytdlp?.version || 'latest'}.`);
        } catch (err) { toast(`Update failed: ${String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`, 'error'); }
        state.toolsProgress = null;
        emit('tools:refresh');
        break;
      case 'pick-yt-dlp':
      case 'pick-ffmpeg': {
        const which = b.dataset.act === 'pick-yt-dlp' ? 'yt-dlp' : 'ffmpeg';
        const p = await api.invoke('settings:pickFile', `Choose the ${which} executable`);
        if (p) { await setSetting(which === 'yt-dlp' ? 'downloads.ytdlpPath' : 'downloads.ffmpegPath', p); emit('tools:refresh'); }
        break;
      }
      case 'reset-paths':
        await setSetting('downloads.ytdlpPath', '');
        await setSetting('downloads.ffmpegPath', '');
        emit('tools:refresh');
        break;
      default:
    }
  });

  // Shortcut capture
  root.addEventListener('keydown', async (e) => {
    const el = e.target.closest('[data-accel]');
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') { el.blur(); return; }
    const id = el.dataset.accel;
    if (e.key === 'Backspace' || e.key === 'Delete') { await setSetting(`shortcuts.${id}`, ''); return; }
    const accel = accelFromEvent(e);
    if (!accel) { el.value = 'Press a key combo…'; return; }
    el.blur();
    await setSetting(`shortcuts.${id}`, accel);
  }, true);
  root.addEventListener('focusin', (e) => {
    const el = e.target.closest('[data-accel]');
    if (el) { el.classList.add('capturing'); el.value = 'Press a key combo…'; }
  });
  root.addEventListener('focusout', (e) => {
    const el = e.target.closest('[data-accel]');
    if (el) { el.classList.remove('capturing'); renderShortcuts(); }
  });

  api.on('shortcuts:status', (st) => { state.shortcutStatus = st; renderShortcuts(); });
  on('settings', render);
  render();
  renderTools();
  renderUpdate();
  renderAccount();

  return {
    show() {
      hwAtStart = hwAtStart ?? state.settings.general.hardwareAcceleration;
      if (!state.tools) emit('tools:refresh'); else renderTools();
      renderAdStats();
    }
  };
}
