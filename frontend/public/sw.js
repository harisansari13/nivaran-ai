/* NivaranAI Standalone PWA Service Worker
 * Strictly bypasses /api/* and /health so live grievance data is never stale.
 */
const CACHE_NAME = "nivaran-ai-shell-v3";
const SHELL_ASSETS = [
  "/",
  "/index.html",
  "/manifest.webmanifest?v=2",
  "/favicon.ico?v=2",
  "/favicon-32x32.png?v=2",
  "/apple-touch-icon.png?v=2",
  "/icon-192.png?v=2",
  "/icon-512.png?v=2",
  "/nivaran-logo-icon.png",
  "/nivaran-pwa-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Never cache backend API or health requests, or non-GET calls
  if (
    req.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api") ||
    url.pathname === "/health"
  ) {
    return;
  }

  // Network-first for static app shell assets
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
