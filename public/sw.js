const CACHE_NAME = 'geolatina-pwa-v3.2.0';
const STATIC_PWA_ASSETS = [
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_PWA_ASSETS))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Purge ALL legacy caches (including geolatina-pwa-v3.0.0) so stale Vite/JS chunks never cause a blank screen
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Strictly bypass cross-origin, API, Vite dev modules, and JS/CSS bundles so code updates always load fresh
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/assets/') ||
    url.pathname.toLowerCase().endsWith('.apk') ||
    /\.(tsx?|jsx?|mjs|css|map)$/i.test(url.pathname)
  ) {
    return;
  }

  // Serve static PWA manifest & icons from cache with network fallback
  if (STATIC_PWA_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((networkRes) => {
          if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
            const clone = networkRes.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(req, clone))
              .catch(() => {});
          }
          return networkRes;
        });
      })
    );
    return;
  }

  // Network-first for HTML document navigations; never cache broken responses or return undefined
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() =>
        new Response(
          '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GEO LATINA — Sin conexión</title></head><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f8fafc;color:#0f172a;margin:0;padding:24px;text-align:center"><div><h1 style="font-size:18px;margin-bottom:8px">GEO LATINA — Sin conexión</h1><p style="font-size:13px;color:#475569;margin-bottom:16px">Verifica tu conexión a internet e intenta recargar.</p><button onclick="location.reload()" style="padding:10px 18px;border-radius:10px;border:none;background:#0f172a;color:#fff;font-weight:700;cursor:pointer">Recargar</button></div></body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        )
      )
    );
  }
});
