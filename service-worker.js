// Offline cache so the app runs on the tablet with no internet.
// Shell files are cache-first; questions.json is network-first so edits to the
// question bank reach the tablet whenever it's online (no cache bump needed).
// VERSION drives the cache name AND the displayed app version — bump it (and
// APP_VERSION in app.js) whenever a shell file (html/css/js) changes.
const VERSION = "1.1.0";
const CACHE = "math-prep-" + VERSION;
const ASSETS = [
  ".",
  "index.html",
  "styles.css",
  "app.js",
  "questions.json",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "images/hero.webp",
  "fonts/baloo2-600.woff2",
  "fonts/baloo2-700.woff2",
];

self.addEventListener("install", (e) => {
  // No skipWaiting() here: a new version waits so the page can offer "Refresh"
  // instead of swapping assets mid-session. The page posts SKIP_WAITING on tap.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
});
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const isData = new URL(e.request.url).pathname.endsWith("/questions.json");
  if (isData) {
    // Network-first: fetch fresh questions, update cache, fall back offline.
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return res;
        })
        .catch(() => caches.match(e.request))
    );
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});
