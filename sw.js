// Service worker: keeps the app working with no internet.
// release 0.1.1 — model-load lifecycle fix (cached vs loaded).
// The file list below is written by `npm run precache` (scripts/precache.mjs). Do not edit it by hand.
/* PRECACHE-START */
const VERSION = "ff8baee1888b";
const PRECACHE = [
  "./",
  "css/app.css",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "index.html",
  "js/app.js",
  "js/crisis.js",
  "js/i18n.js",
  "js/lang.js",
  "js/llm-worker.js",
  "js/llm.js",
  "js/prompts.js",
  "js/store.js",
  "manifest.webmanifest",
  "vendor/web-llm/index.js"
];
/* PRECACHE-END */

const APP_CACHE = `local-friend-app-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    await cache.addAll(PRECACHE.map((p) => new Request(p, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("local-friend-app-") && key !== APP_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

const scopeUrl = new URL(self.registration.scope);

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only our own files. The AI model download (Hugging Face) is cached by WebLLM itself.
  if (req.method !== "GET" || url.origin !== location.origin || !url.href.startsWith(scopeUrl.href)) return;

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(APP_CACHE);
      const cached = await cache.match("./index.html") || await cache.match("./");
      if (cached) return cached;
      return fetch(req);
    })());
    return;
  }

  event.respondWith((async () => {
    const hit = await caches.match(url.origin + url.pathname, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
