// Offline cache so the app runs on the tablet with no internet.
// Shell files are cache-first; questions.json is network-first so edits to the
// question bank reach the tablet whenever it's online (no cache bump needed).
// Bump CACHE only when a shell file (html/css/js) changes.
const CACHE = "math-prep-v4";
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
  "fonts/baloo2-600.woff2",
  "fonts/baloo2-700.woff2",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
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
