// Download format presets -> yt-dlp arguments.
// "thumb": whether cover art can be embedded in that container.

const AUDIO = 'Audio';
const VIDEO = 'Video';

const v = (h) => (h ? `[height<=${h}]` : '');

const FORMATS = [
  { id: 'mp3-320', group: AUDIO, label: 'MP3 · 320 kbps', ext: 'mp3', thumb: true,
    hint: 'Plays everywhere. Re-encoded from the best source stream.',
    args: ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '320K'] },
  { id: 'mp3-256', group: AUDIO, label: 'MP3 · 256 kbps', ext: 'mp3', thumb: true,
    args: ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '256K'] },
  { id: 'mp3-192', group: AUDIO, label: 'MP3 · 192 kbps', ext: 'mp3', thumb: true,
    args: ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '192K'] },
  { id: 'mp3-128', group: AUDIO, label: 'MP3 · 128 kbps', ext: 'mp3', thumb: true,
    args: ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '128K'] },
  { id: 'mp3-v0', group: AUDIO, label: 'MP3 · VBR V0', ext: 'mp3', thumb: true,
    hint: 'Variable bitrate, about 245 kbps average.',
    args: ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '0'] },
  { id: 'm4a', group: AUDIO, label: 'M4A (AAC) · Original', ext: 'm4a', thumb: true,
    hint: 'YouTube\'s AAC stream copied without re-encoding when available.',
    args: ['-f', 'ba[ext=m4a]/ba/b', '-x', '--audio-format', 'm4a'] },
  { id: 'opus', group: AUDIO, label: 'Opus · Original', ext: 'opus', thumb: true,
    hint: 'Best quality-per-byte. YouTube\'s Opus stream copied without re-encoding.',
    args: ['-f', 'ba[acodec=opus]/ba/b', '-x', '--audio-format', 'opus'] },
  { id: 'flac', group: AUDIO, label: 'FLAC · Lossless', ext: 'flac', thumb: true,
    hint: 'Lossless container. The source itself is lossy, so this adds size, not quality.',
    args: ['-f', 'ba/b', '-x', '--audio-format', 'flac'] },
  { id: 'alac', group: AUDIO, label: 'ALAC · Apple Lossless', ext: 'm4a', thumb: true,
    hint: 'Lossless for Apple devices. The source itself is lossy.',
    args: ['-f', 'ba/b', '-x', '--audio-format', 'alac'] },
  { id: 'wav', group: AUDIO, label: 'WAV · PCM', ext: 'wav', thumb: false,
    hint: 'Uncompressed; for editing in a DAW. No embedded cover art.',
    args: ['-f', 'ba/b', '-x', '--audio-format', 'wav'] },
  { id: 'ogg', group: AUDIO, label: 'OGG Vorbis · q6', ext: 'ogg', thumb: true,
    args: ['-f', 'ba/b', '-x', '--audio-format', 'vorbis', '--audio-quality', '6'] },
  { id: 'audio-best', group: AUDIO, label: 'Best audio · As-is', ext: '*', thumb: true,
    hint: 'Saves the highest-quality stream in its original container. No conversion.',
    args: ['-f', 'ba/b', '-x'] },

  { id: 'mp4-1080', group: VIDEO, label: 'MP4 · 1080p', ext: 'mp4', thumb: true, video: true,
    args: ['-f', `bv*${v(1080)}[ext=mp4]+ba[ext=m4a]/bv*${v(1080)}+ba/b${v(1080)}/b`, '--merge-output-format', 'mp4', '--remux-video', 'mp4'] },
  { id: 'mp4-720', group: VIDEO, label: 'MP4 · 720p', ext: 'mp4', thumb: true, video: true,
    args: ['-f', `bv*${v(720)}[ext=mp4]+ba[ext=m4a]/bv*${v(720)}+ba/b${v(720)}/b`, '--merge-output-format', 'mp4', '--remux-video', 'mp4'] },
  { id: 'mp4-480', group: VIDEO, label: 'MP4 · 480p', ext: 'mp4', thumb: true, video: true,
    args: ['-f', `bv*${v(480)}[ext=mp4]+ba[ext=m4a]/bv*${v(480)}+ba/b${v(480)}/b`, '--merge-output-format', 'mp4', '--remux-video', 'mp4'] },
  { id: 'mp4-best', group: VIDEO, label: 'MP4 · Best', ext: 'mp4', thumb: true, video: true,
    args: ['-f', 'bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b', '--merge-output-format', 'mp4', '--remux-video', 'mp4'] },
  { id: 'webm-best', group: VIDEO, label: 'WebM · Best (VP9/AV1)', ext: 'webm', thumb: false, video: true,
    args: ['-f', 'bv*[ext=webm]+ba[ext=webm]/bv*+ba/b', '--merge-output-format', 'webm'] },
  { id: 'mkv-best', group: VIDEO, label: 'MKV · Best', ext: 'mkv', thumb: true, video: true,
    args: ['-f', 'bv*+ba/b', '--merge-output-format', 'mkv', '--remux-video', 'mkv'] }
];

function getFormat(id) {
  return FORMATS.find((f) => f.id === id) || FORMATS[0];
}

function publicFormats() {
  return FORMATS.map(({ id, group, label, ext, hint, video }) => ({ id, group, label, ext, hint: hint || '', video: !!video }));
}

module.exports = { FORMATS, getFormat, publicFormats };
