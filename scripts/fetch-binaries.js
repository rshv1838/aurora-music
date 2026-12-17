// Downloads yt-dlp and ffmpeg into resources/bin/<platform>-<arch> so they ship inside the installer
// (offline-ready build). Usage: node scripts/fetch-binaries.js [win32-x64|linux-x64|...]
// Without this step the app downloads them on first use instead (Settings › Downloads › Install).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const key = process.argv[2] || `${process.platform}-${process.arch}`;
const YT = {
  'win32-x64': ['yt-dlp.exe', 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'],
  'win32-arm64': ['yt-dlp.exe', 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'],
  'linux-x64': ['yt-dlp', 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux'],
  'linux-arm64': ['yt-dlp', 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64']
};
const BASE = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/';
const FF = {
  'win32-x64': `${BASE}ffmpeg-master-latest-win64-gpl-shared.zip`,
  'win32-arm64': `${BASE}ffmpeg-master-latest-winarm64-gpl.zip`,
  'linux-x64': `${BASE}ffmpeg-master-latest-linux64-gpl.tar.xz`,
  'linux-arm64': `${BASE}ffmpeg-master-latest-linuxarm64-gpl.tar.xz`
};

async function download(url, dest) {
  process.stdout.write(`↓ ${url}\n`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
}

(async () => {
  if (!YT[key]) throw new Error(`Unsupported target ${key}`);
  const out = path.join(__dirname, '..', 'resources', 'bin', key);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'ffmpeg'), { recursive: true });

  const [ytName, ytUrl] = YT[key];
  await download(ytUrl, path.join(out, ytName));
  if (!key.startsWith('win')) fs.chmodSync(path.join(out, ytName), 0o755);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aurora-bin-'));
  try {
    const archive = path.join(work, path.basename(FF[key]));
    await download(FF[key], archive);
    const x = path.join(work, 'x');
    fs.mkdirSync(x);
    if (archive.endsWith('.zip')) await require('extract-zip')(archive, { dir: x });
    else execFileSync('tar', ['-xJf', archive, '-C', x]);
    const top = fs.readdirSync(x).find((d) => fs.existsSync(path.join(x, d, 'bin')));
    for (const f of fs.readdirSync(path.join(x, top, 'bin'))) {
      if (/^ffplay/i.test(f)) continue;
      fs.copyFileSync(path.join(x, top, 'bin', f), path.join(out, 'ffmpeg', f));
      if (!key.startsWith('win')) fs.chmodSync(path.join(out, 'ffmpeg', f), 0o755);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(`✓ Binaries ready in ${path.relative(process.cwd(), out)}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
