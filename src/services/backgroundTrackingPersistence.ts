/**
 * Persistencia Dual (localStorage + IndexedDB) y ciclo de vida en segundo plano
 * para el rastreo continuo de trayectoria en GEO LATINA.
 *
 * Reglas:
 * 1. La sesión activa se guarda simultáneamente en localStorage ('geolatina_active_tracking_session')
 *    e IndexedDB ('geolatina_bg_tracking_v1', store 'session') para que tanto la app como el
 *    Service Worker (/sw.js) puedan consultar el estado y enviar puntos pendientes en segundo plano.
 * 2. Los puntos GPS pendientes se espejan en IndexedDB ('pending_gps_queue') y se despachan
 *    en orden cronológico al volver la red o durante eventos 'sync' / 'periodicsync' del SW.
 * 3. El rastreo NUNCA se detiene solo por cambiar de pestaña, minimizar o recargar;
 *    únicamente finaliza mediante stopActiveRouteTracking('FINALIZAR_RUTA' | 'CERRAR_SESION').
 */

import { formatEcuadorLocalIso } from '../utils/ecuadorTime';

export const ACTIVE_TRACKING_SESSION_KEY = 'geolatina_active_tracking_session';
export const BG_TRACKING_DB_NAME = 'geolatina_bg_tracking_v1';
export const BG_TRACKING_DB_VERSION = 1;
export const BG_SESSION_STORE = 'session';
export const BG_GPS_QUEUE_STORE = 'pending_gps_queue';
export const SW_BG_SYNC_TAG = 'geolatina-sync-trajectory';
export const SW_PERIODIC_SYNC_TAG = 'geolatina-bg-heartbeat';
export const MAX_IDB_PENDING_GPS_POINTS = 1000;

export type TrackingStopReason = 'FINALIZAR_RUTA' | 'CERRAR_SESION';

export type ClientPlatformType =
  | 'ANDROID_APK'
  | 'ANDROID_WEB'
  | 'IOS_SAFARI'
  | 'WINDOWS_DESKTOP'
  | 'OTHER';

export interface ActiveTrackingSessionRecord {
  active: boolean;
  enRuta: boolean;
  usuario: string;
  nombreCompleto: string;
  rol: string;
  nivelJerarquico: number;
  codigoSupervisor: string;
  zona: string;
  apiBaseUrl: string;
  apiKey: string;
  startedAt: string;
  updatedAt?: string;
  stoppedAt?: string;
  stopReason?: TrackingStopReason;
}

export interface PendingIdbGpsPoint {
  id: string;
  createdAt: string;
  endpointUrl: string;
  apiBaseUrl: string;
  apiKey: string;
  payload: Record<string, unknown>;
}

export interface GeoLatinaNativeBridgeApi {
  requestAlwaysLocationPermission?: () => Promise<boolean> | boolean;
  requestIgnoreBatteryOptimizations?: () => Promise<boolean> | boolean;
  startForegroundLocationService?: (sessionConfig: ActiveTrackingSessionRecord) => Promise<boolean> | boolean;
  stopForegroundLocationService?: () => Promise<boolean> | boolean;
  getBatteryLevel?: () => number | string | null | undefined;
  isBatteryCharging?: () => boolean | number | string | null | undefined;
  getNetworkType?: () =>
    | string
    | { type?: string; connectionType?: string; effectiveType?: string; connected?: boolean }
    | null
    | undefined;
  getPermissionsStatus?: () =>
    | Promise<{
        alwaysLocation?: boolean;
        batteryOptimizationIgnored?: boolean;
        foregroundServiceRunning?: boolean;
      }>
    | {
        alwaysLocation?: boolean;
        batteryOptimizationIgnored?: boolean;
        foregroundServiceRunning?: boolean;
      };
}

declare global {
  interface Window {
    GeoLatinaNativeBridge?: GeoLatinaNativeBridgeApi;
  }
}

export interface GateRequirementCheckInput {
  hasSession: boolean;
  activeTrackingSession: ActiveTrackingSessionRecord | null;
  sessionUsername: string;
  gpsPermissionState: 'granted' | 'prompt' | 'denied' | 'unknown';
  isStandaloneLaunch: boolean;
  gateCompletedThisSession: boolean;
}

/**
 * Determina si debe mostrarse el asistente bloqueante obligatorio de permisos y segundo plano.
 */
export function shouldRequireBackgroundTrackingGate(input: GateRequirementCheckInput): boolean {
  if (!input.hasSession) return false;
  const normalizedUser = String(input.sessionUsername || '').trim().toUpperCase();
  if (!normalizedUser) return false;

  // Si el permiso de GPS fue revocado o denegado, SIEMPRE bloquear hasta recuperar permiso.
  if (input.gpsPermissionState === 'denied') return true;

  // Si ya completó el asistente en esta sesión activa y el GPS no está denegado, permitir continuar.
  if (input.gateCompletedThisSession) return false;

  // Verificar si existe una sesión de ruta activa persistida para el mismo usuario.
  const activeMatchesUser =
    Boolean(input.activeTrackingSession?.active) &&
    String(input.activeTrackingSession?.usuario || '').trim().toUpperCase() === normalizedUser;

  if (activeMatchesUser && input.gpsPermissionState === 'granted') {
    // Reanudación automática tras recarga / cambio de app sin pedir volver a pulsar "Iniciar Jornada".
    return false;
  }

  // En instalación/apertura en modo PWA standalone sin ruta activa o sin permiso granted, exigir asistente.
  if (input.isStandaloneLaunch && (!activeMatchesUser || input.gpsPermissionState !== 'granted')) {
    return true;
  }

  // En primer inicio tras login o si no hay ruta activa confirmada, exigir asistente obligatorio.
  return true;
}

/**
 * Detecta la plataforma actual del cliente para adaptar instrucciones y pasos del asistente.
 */
export function detectClientPlatform(
  userAgentInput?: string,
  hasNativeBridgeOverride?: boolean
): ClientPlatformType {
  const hasBridge =
    typeof hasNativeBridgeOverride === 'boolean'
      ? hasNativeBridgeOverride
      : hasNativeAndroidBridge();

  if (hasBridge) return 'ANDROID_APK';

  const ua =
    typeof userAgentInput === 'string'
      ? userAgentInput
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';

  const lower = ua.toLowerCase();
  if (/iphone|ipad|ipod/.test(lower) || (/macintosh/.test(lower) && typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 1)) {
    return 'IOS_SAFARI';
  }
  if (/android/.test(lower)) {
    return 'ANDROID_WEB';
  }
  if (/windows|win32|win64/.test(lower)) {
    return 'WINDOWS_DESKTOP';
  }
  return 'OTHER';
}

export function hasNativeAndroidBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = window.GeoLatinaNativeBridge;
  return Boolean(
    bridge &&
      (typeof bridge.requestAlwaysLocationPermission === 'function' ||
        typeof bridge.startForegroundLocationService === 'function')
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const mediaStandalone =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches);
    const iosStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean })?.standalone);
    return Boolean(mediaStandalone || iosStandalone);
  } catch {
    return false;
  }
}

export function isMobilePlatform(platform: ClientPlatformType): boolean {
  return platform === 'ANDROID_APK' || platform === 'ANDROID_WEB' || platform === 'IOS_SAFARI';
}

/**
 * Construye un registro normalizado de sesión activa de rastreo.
 */
export function buildActiveTrackingSessionRecord(params: {
  usuario: string;
  nombreCompleto: string;
  rol: string;
  nivelJerarquico: number;
  codigoSupervisor?: string;
  zona?: string;
  apiBaseUrl: string;
  apiKey: string;
  startedAt?: string;
  active?: boolean;
  enRuta?: boolean;
  stoppedAt?: string;
  stopReason?: TrackingStopReason;
}): ActiveTrackingSessionRecord {
  const nowIso = formatEcuadorLocalIso(new Date());
  return {
    active: params.active ?? true,
    enRuta: params.enRuta ?? true,
    usuario: String(params.usuario || '').trim().toUpperCase(),
    nombreCompleto: String(params.nombreCompleto || params.usuario || '').trim(),
    rol: String(params.rol || '').trim(),
    nivelJerarquico: Number.isFinite(params.nivelJerarquico) ? params.nivelJerarquico : 1,
    codigoSupervisor: String(params.codigoSupervisor || '').trim().toUpperCase(),
    zona: String(params.zona || 'NACIONAL').trim(),
    apiBaseUrl: String(params.apiBaseUrl || '').trim().replace(/\/+$/, ''),
    apiKey: String(params.apiKey || '').trim(),
    startedAt: params.startedAt || nowIso,
    updatedAt: nowIso,
    ...(params.stoppedAt ? { stoppedAt: params.stoppedAt } : {}),
    ...(params.stopReason ? { stopReason: params.stopReason } : {}),
  };
}

// ============================================================================
// IndexedDB Core Helpers (disponibles en navegador, fallback seguro en SSR/test)
// ============================================================================

function openBackgroundTrackingDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(BG_TRACKING_DB_NAME, BG_TRACKING_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(BG_SESSION_STORE)) {
          db.createObjectStore(BG_SESSION_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(BG_GPS_QUEUE_STORE)) {
          const store = db.createObjectStore(BG_GPS_QUEUE_STORE, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function loadActiveTrackingSessionSync(): ActiveTrackingSessionRecord | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVE_TRACKING_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveTrackingSessionRecord;
    if (!parsed || typeof parsed !== 'object' || !parsed.usuario) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function loadActiveTrackingSessionAsync(): Promise<ActiveTrackingSessionRecord | null> {
  const fromLocal = loadActiveTrackingSessionSync();
  const db = await openBackgroundTrackingDb();
  if (!db) return fromLocal;

  try {
    const fromIdb = await new Promise<ActiveTrackingSessionRecord | null>((resolve) => {
      const tx = db.transaction(BG_SESSION_STORE, 'readonly');
      const store = tx.objectStore(BG_SESSION_STORE);
      const req = store.get('active');
      req.onsuccess = () => {
        const val = req.result as { key: string; value?: ActiveTrackingSessionRecord } | undefined;
        resolve(val?.value || null);
      };
      req.onerror = () => resolve(null);
    });
    db.close();
    if (fromLocal && fromIdb) {
      // Tomar el más reciente según updatedAt
      const localTs = Date.parse(fromLocal.updatedAt || fromLocal.startedAt || '') || 0;
      const idbTs = Date.parse(fromIdb.updatedAt || fromIdb.startedAt || '') || 0;
      return idbTs > localTs ? fromIdb : fromLocal;
    }
    return fromLocal || fromIdb;
  } catch {
    try {
      db.close();
    } catch {
      // ignore
    }
    return fromLocal;
  }
}

export async function saveActiveTrackingSession(
  record: ActiveTrackingSessionRecord
): Promise<void> {
  const stamped: ActiveTrackingSessionRecord = {
    ...record,
    updatedAt: formatEcuadorLocalIso(new Date()),
  };

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ACTIVE_TRACKING_SESSION_KEY, JSON.stringify(stamped));
    } catch {
      // Quota or private mode fallback
    }
  }

  const db = await openBackgroundTrackingDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(BG_SESSION_STORE, 'readwrite');
      tx.objectStore(BG_SESSION_STORE).put({ key: 'active', value: stamped });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore IDB write error
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}

export async function enqueuePendingGpsPointToIdb(input: {
  endpointUrl: string;
  apiBaseUrl: string;
  apiKey: string;
  payload: Record<string, unknown>;
  createdAt?: string;
}): Promise<PendingIdbGpsPoint | null> {
  const entry: PendingIdbGpsPoint = {
    id: `gps-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: input.createdAt || formatEcuadorLocalIso(new Date()),
    endpointUrl: input.endpointUrl,
    apiBaseUrl: input.apiBaseUrl,
    apiKey: input.apiKey,
    payload: input.payload,
  };

  const db = await openBackgroundTrackingDb();
  if (!db) return null;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(BG_GPS_QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(BG_GPS_QUEUE_STORE);
      store.put(entry);

      // Mantener tope razonable de cola
      const countReq = store.count();
      countReq.onsuccess = () => {
        if (countReq.result > MAX_IDB_PENDING_GPS_POINTS) {
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const sorted = (allReq.result as PendingIdbGpsPoint[]).sort((a, b) =>
              String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
            );
            const excess = sorted.length - MAX_IDB_PENDING_GPS_POINTS;
            for (let i = 0; i < excess; i += 1) {
              if (sorted[i]?.id) store.delete(sorted[i].id);
            }
          };
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    return entry;
  } catch {
    return null;
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}

export async function readPendingGpsPointsFromIdb(): Promise<PendingIdbGpsPoint[]> {
  const db = await openBackgroundTrackingDb();
  if (!db) return [];

  try {
    const items = await new Promise<PendingIdbGpsPoint[]>((resolve) => {
      const tx = db.transaction(BG_GPS_QUEUE_STORE, 'readonly');
      const req = tx.objectStore(BG_GPS_QUEUE_STORE).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as PendingIdbGpsPoint[]) : [];
        list.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
    return items;
  } catch {
    return [];
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}

export async function removePendingGpsPointsFromIdb(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openBackgroundTrackingDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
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

export async function flushPendingGpsPointsFromIdb(): Promise<{ sent: number; remaining: number }> {
  const items = await readPendingGpsPointsFromIdb();
  if (items.length === 0) return { sent: 0, remaining: 0 };

  const succeededIds: string[] = [];
  for (const item of items) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (item.apiKey) headers['X-API-KEY'] = item.apiKey;
      if (item.apiBaseUrl) headers['x-syspro-target-base'] = item.apiBaseUrl;

      const bodyPayload = {
        ...item.payload,
        ...(item.apiKey ? { apiKey: item.apiKey, ApiKey: item.apiKey } : {}),
      };

      const res = await fetch(item.endpointUrl || '/api/syspro/geolatina/ubicaciones/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
        keepalive: true,
      });

      if (res.ok) {
        succeededIds.push(item.id);
      } else if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        // Descartar payloads estructuralmente inválidos para no bloquear la cola FIFO
        succeededIds.push(item.id);
      } else {
        break;
      }
    } catch {
      break;
    }
  }

  if (succeededIds.length > 0) {
    await removePendingGpsPointsFromIdb(succeededIds);
  }

  return {
    sent: succeededIds.length,
    remaining: Math.max(0, items.length - succeededIds.length),
  };
}

/**
 * Envío inmediato resistente a cierre/minimizado de pestaña usando fetch(keepalive: true)
 * con respaldo navigator.sendBeacon.
 */
export function sendKeepaliveLocationSync(params: {
  endpointUrl: string;
  apiBaseUrl: string;
  apiKey: string;
  payload: Record<string, unknown>;
}): boolean {
  const bodyObj = {
    ...params.payload,
    ...(params.apiKey ? { apiKey: params.apiKey, ApiKey: params.apiKey } : {}),
  };
  const serialized = JSON.stringify(bodyObj);

  try {
    if (typeof fetch === 'function') {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (params.apiKey) headers['X-API-KEY'] = params.apiKey;
      if (params.apiBaseUrl) headers['x-syspro-target-base'] = params.apiBaseUrl;

      void fetch(params.endpointUrl, {
        method: 'POST',
        headers,
        body: serialized,
        keepalive: true,
      }).catch(() => {
        // Fallback beacon si fetch falla durante descarga de página
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
            const blob = new Blob([serialized], { type: 'application/json' });
            navigator.sendBeacon(params.endpointUrl, blob);
          }
        } catch {
          // ignore
        }
      });
      return true;
    }
  } catch {
    // Fallback a sendBeacon
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([serialized], { type: 'application/json' });
      return navigator.sendBeacon(params.endpointUrl, blob);
    }
  } catch {
    // ignore
  }

  return false;
}

function resolveWithTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, timeoutMs);

    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

/**
 * Registra de forma segura Background Sync y Periodic Background Sync en el Service Worker
 * (con fallback silencioso y timeout seguro en Safari iOS, iframes o navegadores sin estas APIs).
 */
export async function triggerBackgroundSyncRegistration(): Promise<{
  serviceWorkerReady: boolean;
  oneOffSyncRegistered: boolean;
  periodicSyncRegistered: boolean;
}> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return {
      serviceWorkerReady: false,
      oneOffSyncRegistered: false,
      periodicSyncRegistered: false,
    };
  }

  let registration: ServiceWorkerRegistration | undefined;
  try {
    registration = await resolveWithTimeout(navigator.serviceWorker.getRegistration(), 2000, undefined);
    if (!registration) {
      registration = await resolveWithTimeout(
        navigator.serviceWorker.register('/sw.js', { scope: '/' }),
        2500,
        undefined
      );
    }
    const readyReg = await resolveWithTimeout<ServiceWorkerRegistration | undefined>(
      navigator.serviceWorker.ready,
      2500,
      registration
    );
    registration = readyReg || registration;
  } catch {
    return {
      serviceWorkerReady: false,
      oneOffSyncRegistered: false,
      periodicSyncRegistered: false,
    };
  }

  if (!registration) {
    return {
      serviceWorkerReady: false,
      oneOffSyncRegistered: false,
      periodicSyncRegistered: false,
    };
  }

  let oneOffSyncRegistered = false;
  let periodicSyncRegistered = false;

  try {
    const syncMgr = (registration as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    }).sync;
    if (syncMgr && typeof syncMgr.register === 'function') {
      oneOffSyncRegistered = await resolveWithTimeout(
        syncMgr.register(SW_BG_SYNC_TAG).then(() => true),
        1500,
        false
      );
    }
  } catch {
    // No soportado o sin permiso en este navegador
  }

  try {
    const periodicSyncMgr = (registration as ServiceWorkerRegistration & {
      periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
    }).periodicSync;
    if (periodicSyncMgr && typeof periodicSyncMgr.register === 'function') {
      periodicSyncRegistered = await resolveWithTimeout(
        periodicSyncMgr
          .register(SW_PERIODIC_SYNC_TAG, { minInterval: 15 * 60 * 1000 })
          .then(() => true),
        1500,
        false
      );
    }
  } catch {
    // Safari iOS o permiso periodic-background-sync no concedido: fallback silencioso
  }

  try {
    registration.active?.postMessage({ type: 'FLUSH_TRAJECTORY_QUEUE' });
  } catch {
    // ignore
  }

  return {
    serviceWorkerReady: Boolean(registration),
    oneOffSyncRegistered,
    periodicSyncRegistered,
  };
}
