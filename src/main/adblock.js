// Built-in ad blocker for YouTube Music, in layers:
//  1. Player data: ads are scheduled by fields in each song's player response (adPlacements, playerAds,
//     adSlots...). The page hook removes them before the player reads them (see pageHook.js).
//  2. Network: requests to ad servers and ad-tracking endpoints are cancelled.
//  3. Fallback in the page: if an ad still starts, it is skipped (see preload/ytm.js).
//  4. Cosmetic: "Try Premium" / sign-in promo banners are hidden.

// Keys that carry ads in YouTube's player responses. Removed wherever they appear (top level or nested).
const AD_KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams', 'adBreakParams', 'adParams'];

// Self-contained (serialized into the page). Returns how many ad entries were removed.
function pruneAds(obj) {
  const KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams', 'adBreakParams', 'adParams'];
  let removed = 0;
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 6) return;
    for (const k of KEYS) {
      if (Object.prototype.hasOwnProperty.call(o, k)) {
        removed += Array.isArray(o[k]) ? Math.max(1, o[k].length) : 1;
        delete o[k];
      }
    }
    // Ads only live in the player response and its direct containers; no need to scan everything.
    for (const k of ['playerResponse', 'response', 'playbackTracking']) if (o[k] && typeof o[k] === 'object') walk(o[k], depth + 1);
    if (Array.isArray(o)) for (const x of o) walk(x, depth + 1);
  };
  walk(obj, 0);
  return removed;
}

// Ad servers and ad endpoints. Media (googlevideo.com) and the music API itself are never touched.
const BLOCKED_URLS = [
  '*://*.doubleclick.net/*',
  '*://*.googlesyndication.com/*',
  '*://*.googleadservices.com/*',
  '*://*.googletagservices.com/*',
  '*://*.youtube.com/pagead/*',
  '*://*.youtube.com/api/stats/ads*',
  '*://*.youtube.com/get_midroll_*',
  '*://*.youtube.com/youtubei/v1/player/ad_break*',
  '*://*.youtube.com/ptracking*',
  '*://*.google.com/pagead/*',
  // Offline test page only (Aurora's mock YouTube Music)
  '*://127.0.0.1/pagead/*'
];

// Promotions YouTube Music shows to everyone, more so when signed out.
const COSMETIC_CSS = `
ytmusic-mealbar-promo-renderer, ytmusic-statement-banner-renderer, ytmusic-guide-signin-promo-renderer,
ytmusic-popup-container tp-yt-paper-dialog:has(ytmusic-mealbar-promo-renderer),
ytmusic-player-bar .ytp-ad-overlay-container, #movie_player .ytp-ad-overlay-container,
#movie_player .ytp-ad-module .ytp-ad-image-overlay { display: none !important; }
`;

module.exports = { AD_KEYS, pruneAds, BLOCKED_URLS, COSMETIC_CSS };
