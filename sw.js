// Service worker: keeps the app working with no internet, and replaces itself when a new version is published.
// The file list below is written by `npm run precache` (scripts/precache.mjs). Do not edit it by hand.
/* PRECACHE-START */
const VERSION = "fdedfda21cd7";
const PRECACHE = [
  "./",
  "css/app.css",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "index.html",
  "js/app.js",
  "js/build.js",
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
    // An older version of the app may still be open (even one that has no update code of its own).
    // Reload those windows so they run the new files now instead of at some later visit.
    // Not awaited on purpose: the reload is answered by this worker's own fetch handler, which cannot run until
    // this activate step has finished, so waiting for it here would deadlock.
    if (replacedOld) {
      for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) {
        client.navigate(client.url).catch(() => { /* the page will pick the update up on its next open */ });
      }
    }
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
    // Only the current version's cache: a file from an older version must never be served.
    const cache = await caches.open(APP_CACHE);
    const hit = await cache.match(url.origin + url.pathname, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
