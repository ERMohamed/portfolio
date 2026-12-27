// Réseau d'abord (les mises à jour arrivent tout de suite), copie locale quand il n'y a pas de connexion.
const CACHE = "gs-2";
const CDN = "https://www.gstatic.com/firebasejs/10.12.2/"; // même version que dans account.js
const FILES = [
  "./", "app.js", "model.js", "store.js", "account.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  `${CDN}firebase-app.js`, `${CDN}firebase-auth.js`, `${CDN}firebase-firestore.js`,
  "fonts/bricolage-grotesque-latin-600-normal.woff2", "fonts/bricolage-grotesque-latin-800-normal.woff2",
  "fonts/instrument-sans-latin-400-normal.woff2", "fonts/instrument-sans-latin-600-normal.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("gs-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (request.url.startsWith(CDN)) { // bibliothèque d'une version donnée : elle ne change jamais
    event.respondWith(caches.match(request.url).then((hit) => hit || fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then((c) => c.put(request.url, copy)));
      }
      return response;
    })));
    return;
  }
  if (new URL(request.url).origin !== location.origin) return;
  event.respondWith(fetch(request.url, { cache: "no-cache" })
    .then((response) => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then((c) => c.put(request.url, copy)));
      }
      return response;
    })
    .catch(async () => (await caches.match(request.url, { ignoreSearch: true }))
      || (request.mode === "navigate" && (await caches.match("./")))
      || Response.error()));
});
