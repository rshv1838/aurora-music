# Third-party notices

## Lucide icons — ISC License
Icons in `src/renderer/shared/icons.js` and `assets/icons/thumb-*.png` are derived from [Lucide](https://lucide.dev).

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

## Electron — MIT License
Aurora Music is built on [Electron](https://www.electronjs.org), which bundles Chromium and Node.js under their respective licenses (see `LICENSES.chromium.html` in the packaged app).

## extract-zip — BSD-2-Clause
Used to unpack the ffmpeg download on Windows.

## External tools (not part of this repository)
Aurora downloads these at the user's request, or `npm run dist:win:bundled` places them in the installer. They run as separate programs.
- **yt-dlp**: The Unlicense. https://github.com/yt-dlp/yt-dlp
- **FFmpeg** (yt-dlp/FFmpeg-Builds, GPL build): GPL-3.0-or-later. https://github.com/yt-dlp/FFmpeg-Builds. If you redistribute an installer that bundles FFmpeg, you must comply with the GPL, including offering the corresponding source.

"YouTube" and "YouTube Music" are trademarks of Google LLC. This project is not affiliated with Google.
