const CACHE = "ajaleye-car-wash-offline-v5";
const SHELL = "/car-wash/offline.html";
const assets = [SHELL, "/car-wash/offline.css", "/car-wash/offline.js"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("ajaleye-car-wash-offline-") && key !== CACHE).map(key => caches.delete(key)))),
    self.clients.claim(),
  ]));
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (assets.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(url.pathname)).then(cached => cached || fetch(event.request)));
  } else if (event.request.mode === "navigate" && (url.pathname === "/car-wash" || url.pathname === "/car-wash/login")) {
    event.respondWith(fetch(event.request).then(response => {
      if (response.status >= 500) throw new Error("Station unavailable");
      return response;
    }).catch(async () => (await caches.match(SHELL)) || Response.error()));
  }
});
