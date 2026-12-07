// Service worker: keeps the app working with no internet, and replaces itself when a new version is published.
// The file list below is written by `npm run precache` (scripts/precache.mjs). Do not edit it by hand.
/* PRECACHE-START */
const VERSION = "36d5fa6b05e0";
const PRECACHE = [
  "./",
  "css/app.css",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "index.html",
  "js/app.js",
  "js/boot.js",
  "js/build.js",
  "js/crisis.js",
  "js/i18n.js",
  "js/lang.js",
  "js/llm-worker.js",
  "js/llm.js",
  "js/memory.js",
  "js/prompts.js",
  "js/safe.js",
  "js/store.js",
  "js/tools.js",
  "manifest.webmanifest",
  "safe.html",
  "vendor/web-llm/index.js"
];
/* PRECACHE-END */

const PREFIX = "local-friend-app-";
const APP_CACHE = `${PREFIX}${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    await cache.addAll(PRECACHE.map((p) => new Request(p, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    let replacedOld = false;
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== APP_CACHE) { await caches.delete(key); replacedOld = true; }
    }
    await self.clients.claim();
    // We do NOT reload open windows from here. The page decides (it reloads at most once per build and never in a
    // loop); two reloaders at once is how reload ping-pong starts. Old copies pick the update up on their next open.
    void replacedOld;
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "version") event.ports?.[0]?.postMessage({ version: VERSION });
  if (event.data === "skip-waiting") self.skipWaiting();
});

const scopeUrl = new URL(self.registration.scope);

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only our own files. The AI model download (Hugging Face) is cached by WebLLM itself.
  if (req.method !== "GET" || url.origin !== location.origin || !url.href.startsWith(scopeUrl.href)) return;

  // Rescue page (and ?safe=1): always from the network when possible, never the cached app.
  if (req.mode === "navigate" && (url.pathname.endsWith("/safe.html") || /[?&]safe(=|&|$)/.test(url.search))) {
    event.respondWith((async () => {
      try { return await fetch(new URL("safe.html", self.registration.scope), { cache: "no-store" }); } catch {
        return (await caches.match(new URL("safe.html", self.registration.scope).href)) || Response.error();
      }
    })());
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = (await caches.has(APP_CACHE)) ? await caches.open(APP_CACHE) : null; // never re-create a cache the rescue page deleted
      const cached = cache && (await cache.match("./index.html") || await cache.match("./"));
      if (cached) return cached;
      return fetch(req);
    })());
    return;
  }

  event.respondWith((async () => {
    // Only the current version's cache: a file from an older version must never be served.
    const cache = (await caches.has(APP_CACHE)) ? await caches.open(APP_CACHE) : null;
    const hit = cache && await cache.match(url.origin + url.pathname, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
