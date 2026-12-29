// GEO LATINA — Industrial Latina S.A.
// Service Worker de Producción v3.5.0
// Reglas estrictas anti-pantalla-en-blanco, tiempo real y sincronización en segundo plano:
// 1. NUNCA intercepta ni cachea peticiones POST/PUT/DELETE/PATCH, ni `/api/*`,
//    ni orígenes externos (SYSPRO_API_BASE_URL / LatinaWebApi / Google Maps).
// 2. Navegaciones y `/index.html` SIEMPRE usan Network-First con `cache: 'no-store'`
//    para garantizar que iOS/Android/PC carguen siempre los hashes JS/CSS actuales.
// 3. Limpia automáticamente cachés antiguas en `activate` y hace `clients.claim()`.
// 4. Implementa Background Sync ('geolatina-sync-trajectory') y Periodic Background Sync
//    ('geolatina-bg-heartbeat') leyendo la cola pendiente en IndexedDB (`geolatina_bg_tracking_v1`)
//    y despachando en orden cronológico hacia `/api/syspro/geolatina/ubicaciones/sync`.

const CACHE_NAME = 'geolatina-static-v3.5.0';
const STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
];

const BG_TRACKING_DB_NAME = 'geolatina_bg_tracking_v1';
const BG_TRACKING_DB_VERSION = 1;
const BG_SESSION_STORE = 'session';
const BG_GPS_QUEUE_STORE = 'pending_gps_queue';
const SW_BG_SYNC_TAG = 'geolatina-sync-trajectory';
const SW_PERIODIC_SYNC_TAG = 'geolatina-bg-heartbeat';
const SYNC_PROXY_PATH = '/api/syspro/geolatina/ubicaciones/sync';

function openBgTrackingDb() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(BG_TRACKING_DB_NAME, BG_TRACKING_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BG_SESSION_STORE)) {
          db.createObjectStore(BG_SESSION_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(BG_GPS_QUEUE_STORE)) {
          const store = db.createObjectStore(BG_GPS_QUEUE_STORE, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readActiveTrackingSessionFromIdb() {
  const db = await openBgTrackingDb();
  if (!db) return null;
  try {
    const record = await new Promise((resolve) => {
      const tx = db.transaction(BG_SESSION_STORE, 'readonly');
      const req = tx.objectStore(BG_SESSION_STORE).get('active');
      req.onsuccess = () => resolve(req.result && req.result.value ? req.result.value : null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return record;
  } catch {
    try {
      db.close();
    } catch {
      // ignore
    }
    return null;
  }
}

async function readPendingQueueFromIdb() {
  const db = await openBgTrackingDb();
  if (!db) return [];
  try {
    const items = await new Promise((resolve) => {
      const tx = db.transaction(BG_GPS_QUEUE_STORE, 'readonly');
      const req = tx.objectStore(BG_GPS_QUEUE_STORE).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? req.result : [];
        list.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
    db.close();
    return items;
  } catch {
    try {
      db.close();
    } catch {
      // ignore
    }
    return [];
  }
}

async function deletePendingQueueIdsFromIdb(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const db = await openBgTrackingDb();
  if (!db) return;
  try {
    await new Promise((resolve) => {
      const tx = db.transaction(BG_GPS_QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(BG_GPS_QUEUE_STORE);
      for (const id of ids) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}

async function flushIdbTrajectoryQueue() {
  const [session, pendingItems] = await Promise.all([
    readActiveTrackingSessionFromIdb(),
    readPendingQueueFromIdb(),
  ]);

  if (!Array.isArray(pendingItems) || pendingItems.length === 0) {
    return { sent: 0, remaining: 0 };
  }

  const completedIds = [];
  for (const item of pendingItems) {
    const apiKey = String(item.apiKey || (session && session.apiKey) || '').trim();
    const apiBaseUrl = String(item.apiBaseUrl || (session && session.apiBaseUrl) || '').trim();
    const endpointUrl = String(item.endpointUrl || SYNC_PROXY_PATH);

    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (apiKey) {
      headers['X-API-KEY'] = apiKey;
      headers['X-Latina-ApiKey'] = apiKey;
    }
    if (apiBaseUrl) {
      headers['x-syspro-target-base'] = apiBaseUrl;
    }

    const bodyPayload = Object.assign({}, item.payload || {});
    if (apiKey) {
      bodyPayload.apiKey = apiKey;
      bodyPayload.ApiKey = apiKey;
    }

    try {
      const response = await fetch(endpointUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
      });

      if (response.ok) {
        completedIds.push(item.id);
      } else if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
        completedIds.push(item.id);
      } else {
        // Detener envío en error temporal de red/servidor para preservar orden cronológico FIFO
        break;
      }
    } catch {
      break;
    }
  }

  if (completedIds.length > 0) {
    await deletePendingQueueIdsFromIdb(completedIds);
  }

  return {
    sent: completedIds.length,
    remaining: Math.max(0, pendingItems.length - completedIds.length),
  };
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'FLUSH_TRAJECTORY_QUEUE') {
    event.waitUntil(flushIdbTrajectoryQueue());
  }
});

// Background Sync (uno-a-uno al recuperar señal o cerrar/minimizar la PWA)
self.addEventListener('sync', (event) => {
  if (event.tag === SW_BG_SYNC_TAG) {
    event.waitUntil(flushIdbTrajectoryQueue());
  }
});

// Periodic Background Sync (latido periódico de respaldo en segundo plano cuando el SO lo permita)
self.addEventListener('periodicsync', (event) => {
  if (event.tag === SW_PERIODIC_SYNC_TAG) {
    event.waitUntil(flushIdbTrajectoryQueue());
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // 1. NUNCA interceptar métodos no-GET (POST sync GPS, visitas, login, etc.)
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // 2. NUNCA interceptar peticiones cross-origin (SYSPRO_API_BASE_URL, Google Maps, CDNs externos)
  if (url.origin !== self.location.origin) return;

  // 3. NUNCA cachear ni interceptar rutas de API, tiempo real (SSE) o endpoints de configuración
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/api') ||
    url.pathname.includes('/ubicaciones/') ||
    url.pathname.includes('/visitas/') ||
    url.pathname.includes('/realtime/')
  ) {
    return;
  }

  // 4. NUNCA cachear `index.html` ni navegaciones de documento: Network-First estricto con `cache: 'no-store'`
  if (
    req.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html'
  ) {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(async () => {
        return new Response(
          '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GEO LATINA — Sin conexión</title></head><body style="font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center"><div><h1 style="font-size:20px;margin-bottom:8px">GEO LATINA</h1><p style="font-size:14px;color:#cbd5e1;margin-bottom:16px">Sin conexión a internet. Verifica tu señal y recarga la aplicación.</p><button onclick="location.reload()" style="background:#f59e0b;color:#0f172a;border:none;border-radius:10px;padding:10px 18px;font-weight:700;cursor:pointer">Reintentar</button></div></body></html>',
          {
            status: 503,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          }
        );
      })
    );
    return;
  }

  // 5. Bundles JS/CSS con hash (`/assets/*`): Network-First para evitar desincronización de chunks
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || Response.error())
    );
    return;
  }

  // 6. Íconos PWA y manifest estáticos: Stale-While-Revalidate seguro
  if (
    url.pathname === '/manifest.webmanifest' ||
    url.pathname.startsWith('/pwa-') ||
    url.pathname === '/favicon.ico'
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached || Response.error());
        return cached || networkPromise;
      })
    );
  }
});
