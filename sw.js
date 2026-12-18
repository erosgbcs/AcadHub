/* sw.js — Kirby's POS Service Worker
 *
 * Offline-first design:
 *   1. APP SHELL is precached at install — index.html + every local
 *      JS/CSS/image the app needs. This is what lets the app boot
 *      from a cold offline reload.
 *   2. VERSIONED CDN ASSETS (Chart.js, Font Awesome, Google Fonts,
 *      Firebase SDK) are cached at runtime with cache-first semantics.
 *      Their URLs are pinned to specific versions, so they never
 *      change under us.
 *   3. LIVE API CALLS (Firestore, Firebase Auth) pass straight
 *      through to the network. The Firebase SDK has its own IndexedDB
 *      offline layer for those — we must not intercept them.
 *   4. VERSION SKEW is avoided by treating each release as a single
 *      atomic unit. New SW installs → precache everything → activate
 *      → delete old cache. Clients get the new version on next reload.
 */

// ---- Stamped automatically at deploy by scripts/stamp-version.js ----
// (a hash of every APP_SHELL file). Any change to the shell changes this
// string, which makes the browser install a new SW and drop the old caches.
// You no longer need to bump it by hand; `npm run build` does it.
const CACHE_VERSION = 'kirby-pos-355d4f0b5e';

const CACHE_PREFIX = 'kirby-pos-';
const APP_CACHE   = `${CACHE_VERSION}-app`;      // versioned: wiped on deploy
const ASSET_CACHE = `${CACHE_VERSION}-assets`;   // versioned CDN libs
// Unversioned: survives deploys so product photos aren't re-downloaded
// every release. Refreshed in the background and trimmed to a size cap.
const MEDIA_CACHE = 'kirby-media-v2';   // v2: flushes entries poisoned by old 404s
const MEDIA_MAX_ENTRIES = 120;

// ---- App shell — precached at install. Must be same-origin. ----
// If any of these 404 at install, the whole precache fails. So this
// list must only include files we're certain exist.
const APP_SHELL = [
  '/pos',
  '/index.html',
  '/manifest.json',

  // App code
  '/firebase.js',
  '/auth.js',
  '/csv-export.js',
  '/monitor.js',
  '/encode.js',
  '/inventory.js',
  '/audit.js',
  '/ai.js',
  '/script.js',
  '/pos.js',
  '/overview-enhancements.js',
  '/online-orders.js',

  // Styles
  '/tailwind.css',
  '/style.css',

  // Brand assets
  '/assets/logo.png',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-192.png',
  '/assets/icons/icon-maskable-512.png',
  '/assets/icons/favicon-32.png',
  '/assets/icons/favicon-16.png',
  '/assets/icons/icon-180.png',

  // Optional — if these exist, great; if not, install still succeeds
  // because we don't fail on 404s below.
  '/bg.jpg'
];

// ---- Versioned third-party assets — cache-first at runtime. ----
// Any URL starting with one of these prefixes gets cached on first use
// and served from cache thereafter. Bumping CACHE_VERSION clears them.
const VERSIONED_ASSET_ORIGINS = [
  'cdn.jsdelivr.net',           // Chart.js
  'cdnjs.cloudflare.com',       // Font Awesome
  'fonts.googleapis.com',       // Google Fonts CSS
  'fonts.gstatic.com',          // Google Fonts files
  'www.gstatic.com',            // Firebase SDK
];

// ---- Live data — never cache. Let the SDK handle offline. ----
const LIVE_DATA_ORIGINS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'firebaseio.com',
];

// ============================================================
// INSTALL — precache the app shell
// ============================================================
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);

    // Fetch each shell URL individually so one 404 doesn't kill install.
    // (addAll() is all-or-nothing — too brittle for real deploys.)
    await Promise.all(APP_SHELL.map(async (url) => {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res.ok) {
          await cache.put(url, res);
        } else {
          console.warn(`[SW] Shell asset ${url} responded ${res.status}`);
        }
      } catch (err) {
        console.warn(`[SW] Shell asset ${url} failed:`, err.message);
      }
    }));

    // Take over immediately — don't wait for old tabs to close.
    await self.skipWaiting();
  })());
});

// ============================================================
// ACTIVATE — clean old caches, claim clients, notify them
// ============================================================
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const keep = new Set([APP_CACHE, ASSET_CACHE, MEDIA_CACHE]);
    // Only treat it as an *update* if an older version of our caches existed.
    // On a first-ever install there is nothing to update from, so no toast.
    const isUpdate = keys.some(k => k.startsWith(CACHE_PREFIX) && !keep.has(k));
    await Promise.all(keys.filter(k => !keep.has(k)).map(k => caches.delete(k)));

    await self.clients.claim();

    if (isUpdate) {
      const clients = await self.clients.matchAll({ type: 'window' });
      clients.forEach(client => client.postMessage({
        type: 'SW_UPDATED',
        version: CACHE_VERSION
      }));
    }
  })());
});

// ============================================================
// FETCH — routing
// ============================================================
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  // Only GET requests are cacheable.
  if (request.method !== 'GET') return;

  // Never touch live data — Firebase SDK owns offline for those.
  if (LIVE_DATA_ORIGINS.some(h => url.hostname.includes(h))) return;

  // Versioned third-party assets — cache-first.
  if (VERSIONED_ASSET_ORIGINS.some(h => url.hostname.includes(h))) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  // Cross-origin requests we don't recognize — let them through.
  if (url.origin !== location.origin) return;

  // Range requests (video/audio/PDF) can't be stored with cache.put().
  if (request.headers.has('range')) return;

  // Our own serverless API and the SW file itself: always live, never cached.
  // (Previously /api/* GETs fell through to cache-first and were served
  // stale until the next version bump.)
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;

  // Only the POS app (/pos, /index.html) uses the cached app shell. The public
  // storefront (/ and /shop) must always come from the network.
  if (request.mode === 'navigate' && !['/pos', '/index.html'].includes(url.pathname)) return;

  // Navigation requests (opening / or /index.html or any SPA route).
  // Serve the cached shell immediately, refresh it in the background.
  if (request.mode === 'navigate') {
    event.respondWith(staleWhileRevalidateShell(request));
    return;
  }

  // Photos (storefront gallery, product images, logos) — show the cached
  // copy instantly but refresh it in the background so a replaced photo
  // shows up on the next visit instead of never.
  if (request.destination === 'image' || /\.(?:jpe?g|png|webp|gif|svg|ico)$/i.test(url.pathname)) {
    if (APP_SHELL.includes(url.pathname)) {
      event.respondWith(cacheFirst(request, APP_CACHE));   // versioned shell icons
    } else {
      event.respondWith(staleWhileRevalidate(request, MEDIA_CACHE, MEDIA_MAX_ENTRIES));
    }
    return;
  }

  // Same-origin app code (JS, CSS, manifest) — served from the precached,
  // versioned shell so a page never mixes old and new files.
  event.respondWith(cacheFirst(request, APP_CACHE));
});

// ============================================================
// Strategies
// ============================================================

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  if (cached) {
    // Kick off a background refresh only for cross-origin assets.
    // Same-origin app code should NOT silently update mid-session —
    // version skew would break the running app.
    const isCrossOrigin = new URL(request.url).origin !== location.origin;
    if (isCrossOrigin) {
      refreshInBackground(request, cache);
    }
    return cached;
  }

  try {
    const res = await fetch(request);
    if (isCacheable(res)) {
      cache.put(request, res.clone());
    }
    return res;
  } catch (err) {
    // Nothing cached, no network — return a transparent 1x1 PNG
    // or a minimal 204 for images, a plain empty response otherwise.
    return offlineFallback(request);
  }
}

async function staleWhileRevalidateShell(request) {
  const cache = await caches.open(APP_CACHE);

  // Serve the cached shell if we have it. On a cold offline boot
  // this is the difference between "app loads" and "app is dead".
  const cached = await cache.match('/index.html') || await cache.match('/pos');

  // Prefer the cached shell. We deliberately do NOT refresh index.html on
  // its own in the background: a new index.html paired with the old cached
  // JS/CSS is exactly the version skew that breaks the app. The whole shell
  // is replaced atomically when a new SW version installs.
  if (cached) return cached;

  // No cache yet (first visit) — go to the network.
  let fresh = null;
  try { fresh = await fetch(request); } catch (e) {}
  if (fresh) return fresh;

  return new Response(
    '<!doctype html><meta charset=utf-8><title>Offline</title>' +
    '<body style="font-family:system-ui;padding:2rem;text-align:center">' +
    '<h1>Offline</h1><p>The app could not be loaded offline. ' +
    'Please open it once while online to enable offline mode.</p>',
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

function refreshInBackground(request, cache) {
  // Fire-and-forget. If it fails, we keep the cached version.
  fetch(request, { cache: 'no-cache' })
    .then(res => { if (isCacheable(res)) cache.put(request, res.clone()); })
    .catch(() => {});
}

// Only full, successful responses can be cached (206 partials throw in put()).
function isCacheable(res) {
  return res && res.status === 200 && (res.type === 'basic' || res.type === 'cors');
}

async function staleWhileRevalidate(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  // cache:'no-cache' = always revalidate with the server, so Chrome can't
  // hand back a stale/404 copy from its own HTTP cache (Brave had none).
  const network = fetch(request, { cache: 'no-cache' })
    .then(async res => {
      if (isCacheable(res)) {
        await cache.put(request, res.clone());
        if (maxEntries) trimCache(cache, maxEntries);
      }
      return res;
    })
    .catch(() => null);
  if (cached) return cached;
  return (await network) || offlineFallback(request);
}

// Oldest-inserted entries go first (cache.keys() is insertion ordered).
async function trimCache(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

function offlineFallback(request) {
  const accept = request.headers.get('accept') || '';

  if (accept.includes('image/')) {
    // Transparent 1x1 PNG
    const bytes = Uint8Array.from(atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkAAIAAAoAAv/lxKUAAAAASUVORK5CYII='
    ), c => c.charCodeAt(0));
    return new Response(bytes, {
      headers: { 'Content-Type': 'image/png' }
    });
  }

  return new Response('', { status: 504, statusText: 'Offline' });
}

// ============================================================
// Message hook — allow the app to force-update
// ============================================================
self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'GET_VERSION' && event.source) {
    event.source.postMessage({ type: 'SW_VERSION', version: CACHE_VERSION });
  }
  if (event.data === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k))))
    );
  }
});
