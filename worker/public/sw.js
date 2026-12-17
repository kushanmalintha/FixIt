// FixIt service worker.
//
// 1. Share menu: Android sends shared text as a POST to /share-target. The worker keeps the text
//    for the page (in the Cache API) and redirects to /?shared=1, where app.js picks it up.
// 2. Offline: the app screen is cached, so it opens without a connection. Fixing text still needs
//    one. Pages and scripts are fetched from the network first, so updates arrive when online.
//
// Change CACHE_VERSION when the list of cached files changes.

const CACHE_VERSION = "v1";
const CACHE = "fixit-app-" + CACHE_VERSION;
const SHARE_CACHE = "fixit-share"; // must match app.js
const SHARE_KEY = "/__shared"; // must match app.js

const SHELL = [
  "/",
  "/app.js",
  "/app.css",
  "/panel.css",
  "/manifest.json",
  "/icon-192.png",
  "/shared/chunk.js",
  "/shared/diff.js",
  "/shared/cache.js",
  "/shared/ui.js",
  "/shared/words.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith("fixit-app-") && name !== CACHE)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(handleShare(request));
    return;
  }

  // Leave the API alone, and anything that is not a plain GET from this site.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname === "/ping" || url.pathname === "/fix") return;

  event.respondWith(networkFirst(request));
});

// Shared text can be in "text", or in "title" or "url" when an app sends it there.
async function handleShare(request) {
  try {
    const form = await request.formData();
    const text = String(form.get("text") || form.get("title") || form.get("url") || "");
    const store = await caches.open(SHARE_CACHE);
    await store.put(SHARE_KEY, new Response(text, { headers: { "content-type": "text/plain" } }));
  } catch (error) {
    // The app opens empty instead.
  }
  return Response.redirect(new URL("/?shared=1", self.location.origin).href, 303);
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  // Every page load, with or without a query, is the same app screen.
  const key = request.mode === "navigate" ? "/" : request;
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") await cache.put(key, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(key);
    if (cached) return cached;
    return Response.error();
  }
}
