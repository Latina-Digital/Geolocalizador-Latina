/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Servicio de Telemetría y Ubicación GPS en Tiempo Real (`LiveLocationService`).
 * Consume los endpoints reales de LatinaWebApi vía POST (a través del proxy seguro del servidor
 * que inyecta `apiKey: SYSPRO_API_KEY` en el JSON del body, o directamente con `apiBaseUrl`/`apiKey` explícitos):
 * - Sync GPS: POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/sync`
 * - Activas en vivo: POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/activas`
 *   con body `{ apiKey, usuario, nivel, minutosOnline: 3, soloHoy: false }`
 * - Historial diario: POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/historial`
 *   con body `{ apiKey, usuario, fecha }`
 */

import { UserConnectionStatus } from './userAccessManagementEngine';
import {
  BatteryOriginSource,
  DeviceTelemetryService,
  DeviceTelemetrySettings,
  FullDeviceTelemetrySnapshot,
  NetworkConnectionType,
  applyTelemetrySettingsToFields,
  getDefaultDeviceTelemetrySettings,
} from './deviceTelemetryService';
import { safeFetchJson, SingleFlightGuard } from './safeHttpClient';
import { isValidGeoCoordinate } from '../utils/geoCoordinateGuard';
import {
  formatEcuadorLocalIso,
  getEcuadorTodayDateString,
  normalizeToEcuadorLocalIso,
  parseTimestampAsEcuadorMs,
} from '../utils/ecuadorTime';
import { OfflineSyncQueue, sharedOfflineSyncQueue } from './offlineSyncQueue';
import { sharedGeolocationHub, SharedGeolocationSample } from './sharedGeolocationHub';
import {
  enqueuePendingGpsPointToIdb,
  flushPendingGpsPointsFromIdb,
  sendKeepaliveLocationSync,
  triggerBackgroundSyncRegistration,
  TrackingStopReason,
} from './backgroundTrackingPersistence';

export const LATINA_UBICACIONES_SYNC_PATH = '/api/syspro/geolatina/ubicaciones/sync';
export const LATINA_UBICACIONES_ACTIVAS_PATH = '/api/syspro/geolatina/ubicaciones/activas';
export const LATINA_UBICACIONES_HISTORIAL_PATH = '/api/syspro/geolatina/ubicaciones/historial';

export interface LiveLocationSyncPayload {
  usuario: string;
  nombreCompleto?: string;
  rol: string;
  nivelJerarquico?: number;
  codigoSupervisor?: string;
  zona?: string;
  lat: number;
  lng: number;
  precision: number;
  velocidad: number;
  bateria: number | null;
  cargando: boolean | null;
  estadoBateriaOrigen?: BatteryOriginSource | string | null;
  tipoRed?: NetworkConnectionType | string | null;
  detalleRed?: string | null;
  deviceId?: string | null;
  tipoDispositivo: string | null;
  timestamp: string;
  fechaDispositivo?: string;
  fechaServidor?: string;
  dispositivo: string;
  enRuta: boolean;
}

export interface ActiveUserLocationRecord extends LiveLocationSyncPayload {
  connectionStatus: UserConnectionStatus;
  secondsAgo: number;
  segundosDesdeReporte?: number;
  serverSegundosDesdeReporte?: number | null;
  receivedAtMs?: number;
  todayKm: number;
  pointsCount?: number;
}

export type LiveLocationRecord = ActiveUserLocationRecord;

export interface ActiveLocationsQueryParams {
  usuario?: string;
  nivel?: number;
  minutosOnline?: number;
  soloHoy?: boolean;
  fecha?: string;
  apiKey?: string;
  apiBaseUrl?: string;
  endpoint?: string;
}

export interface LocationHistoryQueryParams {
  usuario: string;
  fecha: string;
  apiKey?: string;
  apiBaseUrl?: string;
  endpoint?: string;
}

export interface LocationHistoryPoint {
  usuario: string;
  lat: number;
  lng: number;
  timestamp: string;
  velocidad: number;
  precision: number;
  bateria: number | null;
  cargando: boolean | null;
  estadoBateriaOrigen?: BatteryOriginSource | string | null;
  tipoRed?: NetworkConnectionType | string | null;
  detalleRed?: string | null;
  deviceId?: string | null;
  tipoDispositivo: string | null;
  dispositivo?: string;
  enRuta: boolean;
  calle?: string;
}

export type DailyLocationHistoryPoint = LocationHistoryPoint;

export interface TelemetryDiagnosticEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  source?: 'GPS_WATCH' | 'SYNC_POST' | 'POLL_GET' | 'POLL_POST' | 'HISTORY_POST' | 'SYSPRO_SYNC';
  event?: string;
  message: string;
  endpoint?: string;
  httpStatus?: number;
}

export const DEFAULT_MIN_SYNC_INTERVAL_MS = 5000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 15000;
export const DEFAULT_MOVEMENT_THRESHOLD_METERS = 10;
export const DEFAULT_ACTIVE_POLL_INTERVAL_MS = 5000;
export const DEFAULT_MINUTOS_ONLINE = 5;
export const PULSE_ONLINE_WINDOW_SECONDS = 180;
export const ONLINE_WINDOW_SECONDS = 300;

/**
 * Normaliza cualquier identificador de usuario (ej. `xbriones`, `live-fabarca`, `syspro-FABARCA`)
 * a su clave canónica en MAYÚSCULAS (`.trim().toUpperCase()`) usada como índice único en `liveFleetByUser`.
 */
export function normalizeFleetUserKey(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/^(live-|syspro-)/i, '').trim().toUpperCase();
}

/**
 * Resuelve la URL final para un endpoint de ubicaciones de LatinaWebApi.
 * Si se pasa una URL absoluta o `apiBaseUrl`, la combina de forma segura; por defecto
 * usa el mismo origen (`/api/syspro/geolatina/ubicaciones/*`) para que el backend inyecte `SYSPRO_API_KEY`.
 */
export function resolveLatinaUbicacionesUrl(
  pathOrUrl: string,
  apiBaseUrl?: string
): string {
  const cleanPath = (pathOrUrl || '').trim();
  if (/^https?:\/\//i.test(cleanPath)) {
    return cleanPath;
  }
  const normalizedPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  const cleanBase = (apiBaseUrl || '').trim().replace(/\/+$/, '');
  if (cleanBase && /^https?:\/\//i.test(cleanBase)) {
    return `${cleanBase}${normalizedPath}`;
  }
  return normalizedPath;
}

/**
 * Construye el cuerpo JSON para POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/sync`.
 * Envía siempre la hora local de Ecuador (`YYYY-MM-DDTHH:mm:ss-05:00`) en `timestamp`,
 * `fechaDispositivo` y `FechaDispositivo` para eliminar el desfase de +5 horas con `FechaServidor`.
 */
export function buildSyncLocationRequestBody(
  payload: LiveLocationSyncPayload,
  apiKey?: string
): LiveLocationSyncPayload & { apiKey?: string; fechaDispositivo: string; FechaDispositivo: string } {
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  const ecuadorIso = normalizeToEcuadorLocalIso(payload.fechaDispositivo || payload.timestamp);
  const normalizedPayload: LiveLocationSyncPayload & {
    fechaDispositivo: string;
    FechaDispositivo: string;
  } = {
    ...payload,
    timestamp: ecuadorIso,
    fechaDispositivo: ecuadorIso,
    FechaDispositivo: ecuadorIso,
  };
  return trimmedKey ? { apiKey: trimmedKey, ...normalizedPayload } : normalizedPayload;
}

/**
 * Construye el cuerpo JSON para POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/activas`.
 * Por defecto para el DÍA DE HOY: `{ apiKey, usuario, nivel, minutosOnline: 5, soloHoy: true, fecha: fechaEcuadorHoy }`.
 * Para MODO HISTÓRICO: `{ apiKey, usuario, nivel, minutosOnline: 5, soloHoy: false, fecha: fechaSeleccionada }`.
 */
export function buildActiveLocationsRequestBody(params: {
  usuario?: string;
  nivel?: number;
  minutosOnline?: number;
  soloHoy?: boolean;
  fecha?: string;
  apiKey?: string;
}): {
  apiKey?: string;
  usuario: string;
  nivel: number;
  minutosOnline: number;
  soloHoy: boolean;
  fecha: string;
} {
  const usuario = String(params.usuario || '').trim().slice(0, 80);
  const rawNivel = Number(params.nivel);
  const nivel =
    Number.isFinite(rawNivel) && rawNivel >= 1 && rawNivel <= 4
      ? Math.round(rawNivel)
      : 1;
  const rawMin = Number(params.minutosOnline);
  const minutosOnline =
    Number.isFinite(rawMin) && rawMin >= 1
      ? Math.min(1440, Math.round(rawMin))
      : DEFAULT_MINUTOS_ONLINE;
  const soloHoy = typeof params.soloHoy === 'boolean' ? params.soloHoy : true;
  const rawFecha = String(params.fecha || '').trim();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(rawFecha)
    ? rawFecha
    : getEcuadorTodayDateString();
  const trimmedKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';

  return {
    ...(trimmedKey ? { apiKey: trimmedKey } : {}),
    usuario,
    nivel,
    minutosOnline,
    soloHoy,
    fecha,
  };
}

/**
 * Construye el cuerpo JSON para POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/historial`.
 * Formato exacto: `{ apiKey, usuario, fecha }`.
 */
export function buildLocationHistoryRequestBody(params: {
  usuario: string;
  fecha: string;
  apiKey?: string;
}): {
  apiKey?: string;
  usuario: string;
  fecha: string;
} {
  const usuario = String(params.usuario || '').trim().slice(0, 80);
  const rawFecha = String(params.fecha || '').trim();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(rawFecha)
    ? rawFecha
    : getEcuadorTodayDateString();
  const trimmedKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';

  return {
    ...(trimmedKey ? { apiKey: trimmedKey } : {}),
    usuario,
    fecha,
  };
}

/**
 * Distancia geodésica Haversine exacta en metros entre dos coordenadas GPS.
 */
export function calculateGpsDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export const calculateHaversineMeters = calculateGpsDistanceMeters;

/**
 * Decide si se debe enviar una nueva trama GPS según regla:
 * - Primera transmisión siempre se envía.
 * - Si pasaron >= maxIntervalMs (ej. 8–10s), envía latido de presencia.
 * - Si el usuario se movió > minDistanceMeters (10m) y pasaron >= minIntervalMs (5s), envía actualización.
 */
export function shouldTransmitLocationUpdate(params: {
  prevLat: number | null;
  prevLng: number | null;
  prevSentAtMs: number;
  nextLat: number;
  nextLng: number;
  nowMs: number;
  minIntervalMs?: number;
  maxIntervalMs?: number;
  minDistanceMeters?: number;
}): { shouldSend: boolean; reason: 'INITIAL' | 'HEARTBEAT' | 'MOVEMENT' | 'THROTTLED'; movedMeters: number } {
  const minInterval = params.minIntervalMs ?? DEFAULT_MIN_SYNC_INTERVAL_MS;
  const maxInterval = params.maxIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
  const minDistance = params.minDistanceMeters ?? DEFAULT_MOVEMENT_THRESHOLD_METERS;

  if (params.prevLat === null || params.prevLng === null || params.prevSentAtMs <= 0) {
    return { shouldSend: true, reason: 'INITIAL', movedMeters: 0 };
  }

  const elapsedMs = Math.max(0, params.nowMs - params.prevSentAtMs);
  const movedMeters = calculateGpsDistanceMeters(
    params.prevLat,
    params.prevLng,
    params.nextLat,
    params.nextLng
  );

  if (elapsedMs >= maxInterval) {
    return { shouldSend: true, reason: 'HEARTBEAT', movedMeters };
  }

  if (movedMeters > minDistance && elapsedMs >= minInterval) {
    return { shouldSend: true, reason: 'MOVEMENT', movedMeters };
  }

  return { shouldSend: false, reason: 'THROTTLED', movedMeters };
}

/**
 * Clasifica el estado en tiempo real según antigüedad del último reporte GPS y velocidad/jornada.
 * Ventana unificada de conexión en vivo: <= 300 segundos (5 minutos).
 * Interpreta fechas sin zona horaria en hora de Ecuador (`-05:00`) para evitar desfases de +5h.
 */
export function classifyLiveConnectionStatus(
  lastSyncIso?: string | null,
  enRuta: boolean = false,
  speedKmh: number = 0,
  nowMs: number = Date.now(),
  onlineThresholdSeconds: number = ONLINE_WINDOW_SECONDS,
  serverSecondsAgo?: number | null
): { status: UserConnectionStatus; secondsAgo: number } {
  if (
    typeof serverSecondsAgo === 'number' &&
    Number.isFinite(serverSecondsAgo) &&
    serverSecondsAgo >= 0
  ) {
    const cleanSec = Math.max(0, Math.round(serverSecondsAgo));
    if (cleanSec > onlineThresholdSeconds) {
      return { status: 'FUERA_DE_LINEA', secondsAgo: cleanSec };
    }
    if (enRuta || speedKmh >= 4) {
      return { status: 'EN_RUTA', secondsAgo: cleanSec };
    }
    return { status: 'EN_LINEA', secondsAgo: cleanSec };
  }

  if (!lastSyncIso) {
    return { status: 'FUERA_DE_LINEA', secondsAgo: Number.MAX_SAFE_INTEGER };
  }
  const parsedMs = parseTimestampAsEcuadorMs(lastSyncIso);
  if (!Number.isFinite(parsedMs)) {
    return { status: 'FUERA_DE_LINEA', secondsAgo: Number.MAX_SAFE_INTEGER };
  }
  const secondsAgo = Math.max(0, Math.round((nowMs - parsedMs) / 1000));
  if (secondsAgo > onlineThresholdSeconds) {
    return { status: 'FUERA_DE_LINEA', secondsAgo };
  }
  if (enRuta || speedKmh >= 4) {
    return { status: 'EN_RUTA', secondsAgo };
  }
  return { status: 'EN_LINEA', secondsAgo };
}

export interface UnifiedFleetTelemetry {
  userKey: string;
  isLive: boolean;
  isPulsingLive: boolean;
  isDisconnectedToday: boolean;
  status: UserConnectionStatus;
  statusLabel: 'En ruta' | 'En vivo' | 'Desconectado hoy' | 'Fuera de línea';
  speedKmh: number;
  battery: number | null;
  batteryLabel: string;
  isCharging: boolean | null;
  batteryOrigin: string | null;
  networkType: NetworkConnectionType;
  networkDetail: string | null;
  deviceId: string | null;
  deviceType: string | null;
  deviceLabel: string | null;
  reportAgeLabel: string;
  secondsAgo: number;
  hasValidCoordinates: boolean;
  lat: number | null;
  lng: number | null;
  precision: number | null;
  todayKm: number;
  timestamp: string | null;
}

/**
 * Extrae la fecha calendario de Ecuador (`YYYY-MM-DD`, America/Guayaquil) de un registro GPS.
 */
export function getRecordEcuadorDate(
  record?: Pick<ActiveUserLocationRecord, 'timestamp' | 'fechaDispositivo' | 'fechaServidor'> | null
): string {
  if (!record) return '';
  const candidate = record.fechaServidor || record.fechaDispositivo || record.timestamp;
  if (!candidate) return '';
  const ms = parseTimestampAsEcuadorMs(candidate);
  if (!Number.isFinite(ms)) return '';
  return getEcuadorTodayDateString(ms);
}

/**
 * Filtra estrictamente registros de flota GPS por fecha calendario de Ecuador (`YYYY-MM-DD`).
 * - En modo DÍA DE HOY (`soloHoy: true`): excluye 100% cualquier reporte de días anteriores
 *   (ej. ayer "hace 14h/18h"), evitando arrastrar pines viejos. Si un usuario reportó hoy
 *   hace > 5 minutos, se conserva marcado como `FUERA_DE_LINEA` ("Desconectado hoy").
 * - En modo HISTÓRICO (`soloHoy: false`): conserva únicamente los reportes cuya fecha
 *   Ecuador coincide con `targetDateYmd` (o si el backend devolvió actividad específica de esa fecha).
 */
export function filterFleetRecordsForDate(
  records: ActiveUserLocationRecord[],
  targetDateYmd: string,
  options?:
    | boolean
    | {
        soloHoy?: boolean;
        nowMs?: number;
        onlineThresholdSeconds?: number;
      }
): ActiveUserLocationRecord[] {
  if (!Array.isArray(records) || records.length === 0) return [];
  const cleanTarget = /^\d{4}-\d{2}-\d{2}$/.test(String(targetDateYmd || '').trim())
    ? String(targetDateYmd).trim()
    : getEcuadorTodayDateString();
  const resolvedOptions =
    typeof options === 'boolean' ? { soloHoy: options } : options || {};
  const nowMs = resolvedOptions.nowMs ?? Date.now();
  const todayYmd = getEcuadorTodayDateString(nowMs);
  const soloHoy = resolvedOptions.soloHoy ?? cleanTarget === todayYmd;
  const thresholdSeconds = resolvedOptions.onlineThresholdSeconds ?? ONLINE_WINDOW_SECONDS;

  const filtered: ActiveUserLocationRecord[] = [];
  for (const rec of records) {
    if (!rec || !rec.usuario) continue;
    const recDate = getRecordEcuadorDate(rec);
    if (recDate !== cleanTarget) {
      continue;
    }

    // Adicionalmente, si estamos en modo HOY y el servidor indicó > 24h transcurridas (desfase extremo), excluir
    const secAgo = resolveAuthoritativeSecondsAgo(rec, nowMs);
    if (soloHoy && Number.isFinite(secAgo) && secAgo >= 86_400) {
      continue;
    }

    if (soloHoy) {
      const classified = classifyLiveConnectionStatus(
        rec.timestamp,
        Boolean(rec.enRuta),
        Number(rec.velocidad) || 0,
        nowMs,
        thresholdSeconds,
        rec.serverSegundosDesdeReporte ?? rec.segundosDesdeReporte ?? null
      );
      filtered.push({
        ...rec,
        connectionStatus: classified.status,
        secondsAgo: classified.secondsAgo,
        segundosDesdeReporte: classified.secondsAgo,
      });
    } else {
      filtered.push(rec);
    }
  }
  return filtered;
}

const FLEET_CACHE_DATE_STORAGE_KEY = 'geolatina_active_fleet_cache_date_v1';

/**
 * Purga cualquier caché local en `localStorage` de ubicaciones/trayectos que pertenezca
 * a un día distinto a la fecha actual de Ecuador (`America/Guayaquil`).
 */
export function purgeStaleLocationCachesIfDateChanged(
  todayYmd: string = getEcuadorTodayDateString()
): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  let removed = 0;
  try {
    const storedDate = window.localStorage.getItem(FLEET_CACHE_DATE_STORAGE_KEY);
    const keysToCheck: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k) keysToCheck.push(k);
    }

    for (const key of keysToCheck) {
      // Trayectorias diarias con fecha incrustada `geolatina_live_traj_..._YYYY-MM-DD`
      const dateMatch = /(\d{4}-\d{2}-\d{2})$/.exec(key);
      if (
        dateMatch &&
        dateMatch[1] !== todayYmd &&
        (key.includes('traj') || key.includes('fleet') || key.includes('location') || key.includes('ubicacion'))
      ) {
        window.localStorage.removeItem(key);
        removed += 1;
        continue;
      }

      // Cachés genéricas de flota si cambió el día
      if (
        storedDate &&
        storedDate !== todayYmd &&
        (key === 'geolatina_live_locations_cache' ||
          key === 'geolatina_fleet_cache_v1' ||
          key === 'geolatina_last_fleet_snapshot')
      ) {
        window.localStorage.removeItem(key);
        removed += 1;
      }
    }

    window.localStorage.setItem(FLEET_CACHE_DATE_STORAGE_KEY, todayYmd);
  } catch {
    // ignore storage quota/privacy restrictions
  }
  return removed;
}

/**
 * Calcula los segundos transcurridos desde el último reporte dando PRIORIDAD ABSOLUTA
 * al campo `segundosDesdeReporte` devuelto por el servidor (`POST /ubicaciones/activas`),
 * sumando únicamente el tiempo local transcurrido desde que llegó ese polling (`receivedAtMs`).
 * Esto elimina definitivamente el error de mostrar "hace 5h" por diferencias de reloj o zona horaria.
 */
export function resolveAuthoritativeSecondsAgo(
  record?: Pick<
    ActiveUserLocationRecord,
    'serverSegundosDesdeReporte' | 'segundosDesdeReporte' | 'secondsAgo' | 'receivedAtMs' | 'timestamp'
  > | null,
  nowMs: number = Date.now()
): number {
  if (!record) return Number.MAX_SAFE_INTEGER;

  const rawServerSec =
    typeof record.serverSegundosDesdeReporte === 'number' &&
    Number.isFinite(record.serverSegundosDesdeReporte) &&
    record.serverSegundosDesdeReporte >= 0
      ? record.serverSegundosDesdeReporte
      : typeof record.segundosDesdeReporte === 'number' &&
        Number.isFinite(record.segundosDesdeReporte) &&
        record.segundosDesdeReporte >= 0
      ? record.segundosDesdeReporte
      : null;

  if (rawServerSec !== null) {
    const elapsedSinceFetchSec =
      typeof record.receivedAtMs === 'number' && Number.isFinite(record.receivedAtMs)
        ? Math.max(0, Math.round((nowMs - record.receivedAtMs) / 1000))
        : 0;
    return Math.max(0, Math.round(rawServerSec) + elapsedSinceFetchSec);
  }

  const parsedMs = parseTimestampAsEcuadorMs(record.timestamp);
  if (Number.isFinite(parsedMs)) {
    return Math.max(0, Math.round((nowMs - parsedMs) / 1000));
  }

  if (
    typeof record.secondsAgo === 'number' &&
    Number.isFinite(record.secondsAgo) &&
    record.secondsAgo >= 0 &&
    record.secondsAgo < 1_000_000_000
  ) {
    return Math.round(record.secondsAgo);
  }

  return Number.MAX_SAFE_INTEGER;
}

/**
 * Fuente única de cálculo de estado en tiempo real para Mapa, Jerarquía, Flota GPS, Usuarios y HUD.
 * - Usa SIEMPRE `segundosDesdeReporte` del servidor (cuando existe) para evitar desfases horarios.
 * - Si reportó hace <= 180s muestra punto verde pulsante (`isPulsingLive: true`).
 * - Si reportó hace <= 300s (5 min), TODOS los paneles muestran el mismo estado en vivo.
 * - Batería null en iOS muestra "N/D (iOS)" (y "N/D" en otros navegadores sin Battery API), jamás 100% inventado.
 */
export function resolveUnifiedFleetTelemetry(
  record?: ActiveUserLocationRecord | null,
  nowMs: number = Date.now(),
  onlineThresholdSeconds: number = ONLINE_WINDOW_SECONDS
): UnifiedFleetTelemetry {
  if (!record) {
    return {
      userKey: '',
      isLive: false,
      isPulsingLive: false,
      isDisconnectedToday: false,
      status: 'FUERA_DE_LINEA',
      statusLabel: 'Fuera de línea',
      speedKmh: 0,
      battery: null,
      batteryLabel: 'N/D',
      isCharging: null,
      batteryOrigin: null,
      networkType: 'DESCONOCIDO',
      networkDetail: null,
      deviceId: null,
      deviceType: null,
      deviceLabel: null,
      reportAgeLabel: 'Sin reporte GPS',
      secondsAgo: Number.MAX_SAFE_INTEGER,
      hasValidCoordinates: false,
      lat: null,
      lng: null,
      precision: null,
      todayKm: 0,
      timestamp: null,
    };
  }

  const secondsAgo = resolveAuthoritativeSecondsAgo(record, nowMs);
  const isLive = secondsAgo <= onlineThresholdSeconds;
  const isPulsingLive = secondsAgo <= PULSE_ONLINE_WINDOW_SECONDS;
  const recordDateYmd = getRecordEcuadorDate(record);
  const todayYmd = getEcuadorTodayDateString(nowMs);
  const isDisconnectedToday = !isLive && Boolean(recordDateYmd) && recordDateYmd === todayYmd;

  const status: UserConnectionStatus = !isLive
    ? 'FUERA_DE_LINEA'
    : record.enRuta || (Number(record.velocidad) || 0) >= 4
    ? 'EN_RUTA'
    : 'EN_LINEA';

  const statusLabel: 'En ruta' | 'En vivo' | 'Desconectado hoy' | 'Fuera de línea' =
    status === 'EN_RUTA'
      ? 'En ruta'
      : status === 'EN_LINEA'
      ? 'En vivo'
      : isDisconnectedToday
      ? 'Desconectado hoy'
      : 'Fuera de línea';

  const rawBat = record.bateria;
  const battery =
    typeof rawBat === 'number' && Number.isFinite(rawBat)
      ? Math.max(0, Math.min(100, Math.round(rawBat)))
      : null;

  const deviceHint = `${record.tipoDispositivo || ''} ${record.dispositivo || ''}`.toLowerCase();
  const isIosDevice = /iphone|ipad|ipod|ios|safari/.test(deviceHint);
  const batteryLabel =
    battery !== null
      ? `${battery}%${record.cargando ? ' ⚡' : ''}`
      : isIosDevice
      ? 'N/D (iOS)'
      : 'N/D';

  const hasValidCoordinates = isValidGeoCoordinate({ lat: record.lat, lng: record.lng });

  const validNetTypes: NetworkConnectionType[] = [
    'WIFI',
    'DATOS_MOVILES',
    'ETHERNET',
    'SIN_CONEXION',
    'DESCONOCIDO',
  ];
  const rawNetType = String(record.tipoRed || '').trim().toUpperCase() as NetworkConnectionType;
  const networkType: NetworkConnectionType = validNetTypes.includes(rawNetType)
    ? rawNetType
    : 'DESCONOCIDO';

  return {
    userKey: normalizeFleetUserKey(record.usuario),
    isLive,
    isPulsingLive,
    isDisconnectedToday,
    status,
    statusLabel,
    speedKmh: isLive ? Math.max(0, Math.round(Number(record.velocidad) || 0)) : 0,
    battery,
    batteryLabel,
    isCharging: record.cargando ?? null,
    batteryOrigin: record.estadoBateriaOrigen ? String(record.estadoBateriaOrigen) : null,
    networkType,
    networkDetail: record.detalleRed ? String(record.detalleRed) : null,
    deviceId: record.deviceId ? String(record.deviceId) : null,
    deviceType: record.tipoDispositivo ?? null,
    deviceLabel: record.dispositivo || null,
    reportAgeLabel: formatSecondsSinceReport(secondsAgo),
    secondsAgo,
    hasValidCoordinates,
    lat: hasValidCoordinates ? record.lat : null,
    lng: hasValidCoordinates ? record.lng : null,
    precision: Number.isFinite(Number(record.precision)) ? Number(record.precision) : null,
    todayKm: Number.isFinite(Number(record.todayKm)) ? Math.max(0, Number(record.todayKm)) : 0,
    timestamp: record.timestamp || null,
  };
}

/**
 * Construye el diccionario centralizado `liveFleetByUser` indexado por usuario normalizado en MAYÚSCULAS
 * (ej. `XBRIONES`, `FABARCA`, `DTEJADA`), conservando el reporte más reciente y respetando
 * `segundosDesdeReporte` del servidor sin restar fechas sin zona horaria.
 */
export function buildLiveFleetByUserMap(
  records: ActiveUserLocationRecord[],
  nowMs: number = Date.now(),
  onlineThresholdSeconds: number = ONLINE_WINDOW_SECONDS
): Record<string, ActiveUserLocationRecord> {
  const map: Record<string, ActiveUserLocationRecord> = {};
  if (!Array.isArray(records)) return map;

  for (const loc of records) {
    if (!loc || !loc.usuario) continue;
    const key = normalizeFleetUserKey(loc.usuario);
    if (!key) continue;

    const prev = map[key];
    const incomingSec = resolveAuthoritativeSecondsAgo(loc, nowMs);
    const prevSec = prev ? resolveAuthoritativeSecondsAgo(prev, nowMs) : Number.MAX_SAFE_INTEGER;
    if (prev && prevSec < incomingSec) {
      continue;
    }

    const hasServerSec =
      typeof loc.serverSegundosDesdeReporte === 'number' &&
      Number.isFinite(loc.serverSegundosDesdeReporte)
        ? loc.serverSegundosDesdeReporte
        : typeof loc.segundosDesdeReporte === 'number' &&
          Number.isFinite(loc.segundosDesdeReporte)
        ? loc.segundosDesdeReporte
        : null;

    const classified = classifyLiveConnectionStatus(
      loc.timestamp,
      Boolean(loc.enRuta),
      Number(loc.velocidad) || 0,
      nowMs,
      onlineThresholdSeconds,
      hasServerSec !== null ? incomingSec : null
    );
    map[key] = {
      ...loc,
      usuario: key,
      connectionStatus: classified.status,
      secondsAgo: classified.secondsAgo,
      segundosDesdeReporte: classified.secondsAgo,
      serverSegundosDesdeReporte: hasServerSec !== null ? hasServerSec : undefined,
      receivedAtMs: loc.receivedAtMs ?? nowMs,
    };
  }

  return map;
}

/**
 * Formatea los segundos transcurridos desde el último reporte GPS para etiquetas de mapa y tablas.
 */
export function formatSecondsSinceReport(
  lastSyncIsoOrSeconds?: string | number | null,
  nowMs: number = Date.now()
): string {
  let sec: number;
  if (typeof lastSyncIsoOrSeconds === 'number') {
    if (!Number.isFinite(lastSyncIsoOrSeconds) || lastSyncIsoOrSeconds > 1_000_000_000) {
      return 'Sin reporte GPS';
    }
    sec = Math.max(0, Math.round(lastSyncIsoOrSeconds));
  } else {
    if (!lastSyncIsoOrSeconds) return 'Sin reporte GPS';
    const parsedMs = parseTimestampAsEcuadorMs(lastSyncIsoOrSeconds);
    if (!Number.isFinite(parsedMs)) return 'Sin reporte GPS';
    sec = Math.max(0, Math.round((nowMs - parsedMs) / 1000));
  }
  if (sec < 5) return 'hace instantes';
  if (sec < 60) return `hace ${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `hace ${min}m`;
  const hrs = Math.floor(min / 60);
  return `hace ${hrs}h`;
}

/**
 * Detecta etiqueta corta de dispositivo desde el User-Agent del navegador.
 */
export function detectDeviceLabel(userAgent?: string): string {
  const ua = (userAgent || '').toLowerCase();
  if (!ua) return 'Web Desktop';
  if (/iphone|ipad|ipod/.test(ua)) return 'iOS Safari / PWA';
  if (/android/.test(ua)) return 'Android Móvil';
  if (/windows/.test(ua)) return 'Windows Desktop';
  if (/mac os x|macintosh/.test(ua)) return 'macOS Desktop';
  if (/linux/.test(ua)) return 'Linux Desktop';
  return 'Navegador Web';
}

/**
 * Valida y sanea un payload de ubicación antes de transmitirlo o almacenarlo en el backend.
 */
export function sanitizeLocationSyncPayload(raw: unknown): LiveLocationSyncPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const usuario = String(obj.usuario ?? obj.Usuario ?? obj.user ?? '').trim().slice(0, 80);
  if (!usuario) return null;

  const lat = Number(obj.lat ?? obj.Lat ?? obj.latitud ?? obj.Latitud);
  const lng = Number(obj.lng ?? obj.Lng ?? obj.longitud ?? obj.Longitud);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  const rawPrecision = Number(obj.precision ?? obj.Precision ?? obj.accuracy);
  const precision =
    Number.isFinite(rawPrecision) && rawPrecision >= 0
      ? Number(Math.min(5000, rawPrecision).toFixed(1))
      : 10;

  const rawVel = Number(obj.velocidad ?? obj.Velocidad ?? obj.speed ?? obj.velocidadKmh);
  const velocidad =
    Number.isFinite(rawVel) && rawVel >= 0
      ? Number(Math.min(260, rawVel).toFixed(1))
      : 0;

  const rawBatVal = obj.bateria ?? obj.Bateria ?? obj.battery;
  let bateria: number | null = null;
  if (rawBatVal !== null && rawBatVal !== undefined && rawBatVal !== '' && typeof rawBatVal !== 'boolean') {
    const numBat = Number(rawBatVal);
    if (Number.isFinite(numBat)) {
      bateria = Math.max(0, Math.min(100, Math.round(numBat)));
    }
  }

  const rawCargando = obj.cargando ?? obj.Cargando ?? obj.isCharging;
  let cargando: boolean | null = null;
  if (typeof rawCargando === 'boolean') {
    cargando = rawCargando;
  } else if (rawCargando === null || rawCargando === undefined) {
    cargando = null;
  }

  const rawTipoCandidate = obj.tipoDispositivo ?? obj.TipoDispositivo ?? obj.deviceType;
  const rawTipo =
    typeof rawTipoCandidate === 'string' && rawTipoCandidate.trim()
      ? rawTipoCandidate.trim().slice(0, 40)
      : null;

  const rawTsCandidate =
    obj.fechaDispositivo ??
    obj.FechaDispositivo ??
    obj.timestamp ??
    obj.Timestamp ??
    obj.fechaHora ??
    obj.FechaHora ??
    obj.fechaServidor ??
    obj.FechaServidor ??
    obj.ultimaActualizacion ??
    obj.UltimaActualizacion;
  const rawTs = normalizeToEcuadorLocalIso(
    typeof rawTsCandidate === 'string' || typeof rawTsCandidate === 'number'
      ? rawTsCandidate
      : null
  );
  const rawServerTsCandidate = obj.fechaServidor ?? obj.FechaServidor;
  const fechaServidor =
    typeof rawServerTsCandidate === 'string' && rawServerTsCandidate.trim()
      ? normalizeToEcuadorLocalIso(rawServerTsCandidate)
      : undefined;

  const nombreCandidate = obj.nombreCompleto ?? obj.NombreCompleto ?? obj.nombre ?? obj.Nombre;
  const rolCandidate = obj.rol ?? obj.Rol ?? 'EJECUTIVO';
  const nivelCandidate = Number(obj.nivelJerarquico ?? obj.NivelJerarquico ?? obj.nivel ?? obj.Nivel);
  const nivelJerarquico =
    Number.isFinite(nivelCandidate) && nivelCandidate >= 1 && nivelCandidate <= 4
      ? Math.round(nivelCandidate)
      : undefined;
  const supCandidate = obj.codigoSupervisor ?? obj.CodigoSupervisor ?? obj.supervisor ?? obj.Supervisor;
  const zonaCandidate = obj.zona ?? obj.Zona ?? obj.sucursal ?? obj.Sucursal;
  const dispCandidate = obj.dispositivo ?? obj.Dispositivo ?? 'Navegador Web';
  const enRutaCandidate = obj.enRuta ?? obj.EnRuta ?? false;

  const rawBatOriginCandidate =
    obj.estadoBateriaOrigen ?? obj.EstadoBateriaOrigen ?? obj.batteryOrigin;
  const estadoBateriaOrigen =
    typeof rawBatOriginCandidate === 'string' && rawBatOriginCandidate.trim()
      ? rawBatOriginCandidate.trim().slice(0, 40)
      : undefined;

  const rawTipoRedCandidate = obj.tipoRed ?? obj.TipoRed ?? obj.networkType;
  const rawTipoRedNorm =
    typeof rawTipoRedCandidate === 'string' ? rawTipoRedCandidate.trim().toUpperCase() : '';
  const validTipoRed = ['WIFI', 'DATOS_MOVILES', 'ETHERNET', 'SIN_CONEXION', 'DESCONOCIDO'];
  const tipoRed = validTipoRed.includes(rawTipoRedNorm)
    ? (rawTipoRedNorm as NetworkConnectionType)
    : undefined;

  const rawDetalleRedCandidate = obj.detalleRed ?? obj.DetalleRed ?? obj.networkDetail;
  const detalleRed =
    typeof rawDetalleRedCandidate === 'string' && rawDetalleRedCandidate.trim()
      ? rawDetalleRedCandidate.trim().slice(0, 30)
      : undefined;

  const rawDeviceIdCandidate = obj.deviceId ?? obj.DeviceId ?? obj.idDispositivo;
  const deviceId =
    typeof rawDeviceIdCandidate === 'string' && rawDeviceIdCandidate.trim()
      ? rawDeviceIdCandidate.trim().slice(0, 120)
      : undefined;

  return {
    usuario,
    nombreCompleto: nombreCandidate
      ? String(nombreCandidate).trim().slice(0, 120)
      : undefined,
    rol: String(rolCandidate || 'EJECUTIVO').trim().slice(0, 60),
    ...(nivelJerarquico !== undefined ? { nivelJerarquico } : {}),
    ...(supCandidate ? { codigoSupervisor: String(supCandidate).trim().slice(0, 80) } : {}),
    zona: zonaCandidate ? String(zonaCandidate).trim().slice(0, 100) : undefined,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    precision,
    velocidad,
    bateria,
    cargando,
    ...(estadoBateriaOrigen ? { estadoBateriaOrigen } : {}),
    ...(tipoRed ? { tipoRed } : {}),
    ...(detalleRed ? { detalleRed } : {}),
    ...(deviceId ? { deviceId } : {}),
    tipoDispositivo: rawTipo,
    timestamp: rawTs,
    fechaDispositivo: rawTs,
    ...(fechaServidor ? { fechaServidor } : {}),
    dispositivo: String(dispCandidate || 'Navegador Web').trim().slice(0, 80),
    enRuta: Boolean(enRutaCandidate),
  };
}

/**
 * Normaliza cualquier estructura de respuesta de `/api/syspro/geolatina/ubicaciones/activas`
 * (camelCase o PascalCase, arreglo directo o envuelto en `ubicaciones`/`data`/`items`/`result`).
 * Usa SIEMPRE `segundosDesdeReporte` del servidor cuando está presente para eliminar desfases horarios.
 */
export function normalizeActiveLocationsResponse(
  raw: unknown,
  nowMs: number = Date.now(),
  minutosOnline: number = DEFAULT_MINUTOS_ONLINE
): ActiveUserLocationRecord[] {
  const extractArray = (input: unknown): unknown[] => {
    if (Array.isArray(input)) return input;
    if (!input || typeof input !== 'object') return [];
    const obj = input as Record<string, unknown>;
    const candidates = [
      obj.ubicaciones,
      obj.Ubicaciones,
      obj.activas,
      obj.Activas,
      obj.data,
      obj.Data,
      obj.items,
      obj.Items,
      obj.result,
      obj.Result,
    ];
    for (const c of candidates) {
      if (Array.isArray(c)) return c;
    }
    return [];
  };

  const rows = extractArray(raw);
  const thresholdSeconds = Math.max(60, minutosOnline * 60);
  const normalized: ActiveUserLocationRecord[] = [];

  for (const row of rows) {
    const clean = sanitizeLocationSyncPayload(row);
    if (!clean) continue;
    const obj = row as Record<string, unknown>;

    const rawServerSecCandidate =
      obj.segundosDesdeReporte ??
      obj.SegundosDesdeReporte ??
      obj.secondsAgo ??
      obj.segundosAtras ??
      obj.SegundosAtras;
    const parsedServerSec =
      rawServerSecCandidate !== null &&
      rawServerSecCandidate !== undefined &&
      rawServerSecCandidate !== ''
        ? Number(rawServerSecCandidate)
        : Number.NaN;
    const serverSegundosDesdeReporte =
      Number.isFinite(parsedServerSec) && parsedServerSec >= 0
        ? Math.round(parsedServerSec)
        : null;

    const classified = classifyLiveConnectionStatus(
      clean.timestamp,
      clean.enRuta,
      clean.velocidad,
      nowMs,
      thresholdSeconds,
      serverSegundosDesdeReporte
    );

    const secondsAgo =
      serverSegundosDesdeReporte !== null ? serverSegundosDesdeReporte : classified.secondsAgo;

    const rawStatus = String(obj.connectionStatus ?? obj.estadoConexion ?? obj.EstadoConexion ?? '')
      .trim()
      .toUpperCase();
    const connectionStatus: UserConnectionStatus =
      serverSegundosDesdeReporte !== null
        ? classified.status
        : rawStatus === 'EN_RUTA' || rawStatus === 'EN_LINEA' || rawStatus === 'FUERA_DE_LINEA'
        ? (rawStatus as UserConnectionStatus)
        : classified.status;

    const rawKm = Number(obj.todayKm ?? obj.kmHoy ?? obj.KmHoy ?? obj.distanciaKm ?? 0);
    const todayKm = Number.isFinite(rawKm) && rawKm >= 0 ? Number(rawKm.toFixed(2)) : 0;

    const rawPts = Number(obj.pointsCount ?? obj.puntos ?? obj.Puntos);
    const pointsCount = Number.isFinite(rawPts) && rawPts >= 0 ? Math.round(rawPts) : undefined;

    normalized.push({
      ...clean,
      connectionStatus,
      secondsAgo,
      segundosDesdeReporte: secondsAgo,
      serverSegundosDesdeReporte,
      receivedAtMs: nowMs,
      todayKm,
      ...(pointsCount !== undefined ? { pointsCount } : {}),
    });
  }

  return normalized;
}

/**
 * Normaliza la respuesta de `/api/syspro/geolatina/ubicaciones/historial` en puntos cronológicos válidos.
 */
export function normalizeLocationHistoryResponse(
  raw: unknown,
  fallbackUsuario: string = ''
): LocationHistoryPoint[] {
  const extractArray = (input: unknown): unknown[] => {
    if (Array.isArray(input)) return input;
    if (!input || typeof input !== 'object') return [];
    const obj = input as Record<string, unknown>;
    const candidates = [
      obj.historial,
      obj.Historial,
      obj.puntos,
      obj.Puntos,
      obj.ubicaciones,
      obj.Ubicaciones,
      obj.data,
      obj.Data,
      obj.items,
      obj.Items,
      obj.result,
      obj.Result,
    ];
    for (const c of candidates) {
      if (Array.isArray(c)) return c;
    }
    return [];
  };

  const rows = extractArray(raw);
  const points: LocationHistoryPoint[] = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const obj = row as Record<string, unknown>;
    const withUser = {
      usuario: obj.usuario ?? obj.Usuario ?? fallbackUsuario,
      ...obj,
    };
    const clean = sanitizeLocationSyncPayload(withUser);
    if (!clean) continue;
    if (!isValidGeoCoordinate({ lat: clean.lat, lng: clean.lng })) continue;

    const calleCandidate = obj.calle ?? obj.Calle ?? obj.direccion ?? obj.Direccion ?? obj.address;
    points.push({
      usuario: clean.usuario,
      lat: clean.lat,
      lng: clean.lng,
      timestamp: clean.timestamp,
      velocidad: clean.velocidad,
      precision: clean.precision,
      bateria: clean.bateria,
      cargando: clean.cargando,
      ...(clean.estadoBateriaOrigen ? { estadoBateriaOrigen: clean.estadoBateriaOrigen } : {}),
      ...(clean.tipoRed ? { tipoRed: clean.tipoRed } : {}),
      ...(clean.detalleRed ? { detalleRed: clean.detalleRed } : {}),
      ...(clean.deviceId ? { deviceId: clean.deviceId } : {}),
      tipoDispositivo: clean.tipoDispositivo,
      dispositivo: clean.dispositivo,
      enRuta: clean.enRuta,
      ...(typeof calleCandidate === 'string' && calleCandidate.trim()
        ? { calle: calleCandidate.trim().slice(0, 160) }
        : {}),
    });
  }

  return points.sort(
    (a, b) => parseTimestampAsEcuadorMs(a.timestamp) - parseTimestampAsEcuadorMs(b.timestamp)
  );
}

export interface LiveLocationServiceOptions {
  syncEndpoint?: string;
  activeEndpoint?: string;
  historyEndpoint?: string;
  apiBaseUrl?: string;
  apiKey?: string;
  minutosOnline?: number;
  soloHoy?: boolean;
  pollIntervalMs?: number;
  minIntervalMs?: number;
  heartbeatIntervalMs?: number;
  minDistanceMeters?: number;
  maxPrecisionMeters?: number;
  offlineQueue?: OfflineSyncQueue;
  telemetrySettings?: DeviceTelemetrySettings;
  deviceTelemetry?: DeviceTelemetryService;
  onActiveLocations?: (locations: ActiveUserLocationRecord[]) => void;
  onLocalPosition?: (payload: LiveLocationSyncPayload) => void;
  onSyncedPayload?: (payload: LiveLocationSyncPayload) => void;
  onReconnectFlush?: () => void;
  onDiagnosticLog?: (entry: TelemetryDiagnosticEntry) => void;
}

/**
 * Orquestador en navegador para rastreo continuo real (`watchPosition`) y sincronización
 * vía POST con LatinaWebApi:
 * - POST `/api/syspro/geolatina/ubicaciones/sync`
 * - POST `/api/syspro/geolatina/ubicaciones/activas`
 * - POST `/api/syspro/geolatina/ubicaciones/historial`
 */
export class LiveLocationService {
  private geoUnsub: (() => void) | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private lifecycleCleanup: (() => void) | null = null;
  private activePollAbort: AbortController | null = null;
  private lastLat: number | null = null;
  private lastLng: number | null = null;
  private lastSentAtMs: number = 0;
  private lastPositionPayload: LiveLocationSyncPayload | null = null;
  private readonly activePollGuard = new SingleFlightGuard();
  private readonly syncPostGuard = new SingleFlightGuard();
  private readonly offlineQueue: OfflineSyncQueue;
  private telemetryService: DeviceTelemetryService;
  private ownsTelemetryService: boolean;
  private telemetryUnsub: (() => void) | null = null;
  private deviceSnapshot: FullDeviceTelemetrySnapshot;
  private telemetrySettings: DeviceTelemetrySettings;
  private running = false;
  private activePollingPaused = false;
  private sessionInfo: {
    usuario: string;
    nombreCompleto: string;
    rol: string;
    nivel: number;
    codigoSupervisor: string;
    zona: string;
    enRuta: boolean;
  } | null = null;

  private options: Required<
    Pick<
      LiveLocationServiceOptions,
      | 'syncEndpoint'
      | 'activeEndpoint'
      | 'historyEndpoint'
      | 'minutosOnline'
      | 'soloHoy'
      | 'pollIntervalMs'
      | 'minIntervalMs'
      | 'heartbeatIntervalMs'
      | 'minDistanceMeters'
      | 'maxPrecisionMeters'
    >
  > &
    Pick<
      LiveLocationServiceOptions,
      | 'apiBaseUrl'
      | 'apiKey'
      | 'onActiveLocations'
      | 'onLocalPosition'
      | 'onSyncedPayload'
      | 'onReconnectFlush'
      | 'onDiagnosticLog'
    >;

  constructor(options: LiveLocationServiceOptions = {}) {
    this.ownsTelemetryService = !options.deviceTelemetry;
    this.telemetryService = options.deviceTelemetry || new DeviceTelemetryService();
    this.deviceSnapshot = this.telemetryService.getSnapshot();
    this.telemetrySettings = options.telemetrySettings || getDefaultDeviceTelemetrySettings();
    this.offlineQueue = options.offlineQueue || sharedOfflineSyncQueue;

    this.options = {
      syncEndpoint: options.syncEndpoint || LATINA_UBICACIONES_SYNC_PATH,
      activeEndpoint: options.activeEndpoint || LATINA_UBICACIONES_ACTIVAS_PATH,
      historyEndpoint: options.historyEndpoint || LATINA_UBICACIONES_HISTORIAL_PATH,
      apiBaseUrl: options.apiBaseUrl,
      apiKey: options.apiKey,
      minutosOnline:
        typeof options.minutosOnline === 'number' && options.minutosOnline >= 1
          ? Math.round(options.minutosOnline)
          : DEFAULT_MINUTOS_ONLINE,
      soloHoy: typeof options.soloHoy === 'boolean' ? options.soloHoy : true,
      pollIntervalMs: Math.max(3000, options.pollIntervalMs ?? DEFAULT_ACTIVE_POLL_INTERVAL_MS),
      minIntervalMs: Math.max(2000, options.minIntervalMs ?? 4000),
      heartbeatIntervalMs: Math.max(5000, options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS),
      minDistanceMeters: Math.max(3, options.minDistanceMeters ?? DEFAULT_MOVEMENT_THRESHOLD_METERS),
      maxPrecisionMeters: Math.max(15, options.maxPrecisionMeters ?? 80),
      onActiveLocations: options.onActiveLocations,
      onLocalPosition: options.onLocalPosition,
      onSyncedPayload: options.onSyncedPayload,
      onReconnectFlush: options.onReconnectFlush,
      onDiagnosticLog: options.onDiagnosticLog,
    };
  }

  private emitLog(
    level: TelemetryDiagnosticEntry['level'],
    source: NonNullable<TelemetryDiagnosticEntry['source']>,
    message: string,
    endpoint?: string,
    httpStatus?: number
  ) {
    this.options.onDiagnosticLog?.({
      id: `tel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: formatEcuadorLocalIso(),
      level,
      source,
      event: source,
      message,
      endpoint,
      httpStatus,
    });
  }

  public isRunning(): boolean {
    return this.running;
  }

  public pauseActivePolling() {
    this.activePollingPaused = true;
  }

  public resumeActivePolling(triggerImmediateFetch: boolean = true) {
    this.activePollingPaused = false;
    if (triggerImmediateFetch && this.running) {
      this.fetchActiveLocations().catch(() => {});
    }
  }

  public updateOptions(partial: Partial<LiveLocationServiceOptions>) {
    if (partial.syncEndpoint) this.options.syncEndpoint = partial.syncEndpoint;
    if (partial.activeEndpoint) this.options.activeEndpoint = partial.activeEndpoint;
    if (partial.historyEndpoint) this.options.historyEndpoint = partial.historyEndpoint;
    if (partial.apiBaseUrl !== undefined) this.options.apiBaseUrl = partial.apiBaseUrl;
    if (partial.apiKey !== undefined) this.options.apiKey = partial.apiKey;
    if (typeof partial.minutosOnline === 'number' && partial.minutosOnline >= 1) {
      this.options.minutosOnline = Math.round(partial.minutosOnline);
    }
    if (typeof partial.soloHoy === 'boolean') {
      this.options.soloHoy = partial.soloHoy;
    }
    if (typeof partial.pollIntervalMs === 'number' && partial.pollIntervalMs >= 3000) {
      this.options.pollIntervalMs = partial.pollIntervalMs;
    }
    if (partial.onActiveLocations) this.options.onActiveLocations = partial.onActiveLocations;
    if (partial.onLocalPosition) this.options.onLocalPosition = partial.onLocalPosition;
    if (partial.onDiagnosticLog) this.options.onDiagnosticLog = partial.onDiagnosticLog;
    if (partial.onSyncedPayload) this.options.onSyncedPayload = partial.onSyncedPayload;
    if (partial.onReconnectFlush) this.options.onReconnectFlush = partial.onReconnectFlush;
  }

  public updateSession(session: {
    usuario: string;
    nombreCompleto: string;
    rol: string;
    nivel?: number;
    codigoSupervisor?: string;
    zona: string;
    enRuta?: boolean;
  }) {
    const rawNivel = Number(session.nivel);
    this.sessionInfo = {
      usuario: session.usuario,
      nombreCompleto: session.nombreCompleto,
      rol: session.rol,
      nivel: Number.isFinite(rawNivel) && rawNivel >= 1 && rawNivel <= 4 ? Math.round(rawNivel) : 1,
      codigoSupervisor: String(session.codigoSupervisor || '').trim(),
      zona: session.zona,
      enRuta: Boolean(session.enRuta),
    };
  }

  public updateTelemetrySettings(settings: DeviceTelemetrySettings) {
    this.telemetrySettings = settings;
  }

  private getCurrentTelemetryFields() {
    this.deviceSnapshot = this.telemetryService.getSnapshot();
    return applyTelemetrySettingsToFields(this.deviceSnapshot, this.telemetrySettings);
  }

  public start(session: {
    usuario: string;
    nombreCompleto: string;
    rol: string;
    nivel?: number;
    codigoSupervisor?: string;
    zona: string;
    enRuta?: boolean;
  }) {
    this.updateSession(session);
    if (this.running || typeof window === 'undefined') return;
    this.running = true;

    // 1. Suscribirse a lectura real de batería (AndroidBridge / getBattery + levelchange/chargingchange) y dispositivo
    if (this.ownsTelemetryService) {
      this.telemetryService.start();
    }
    this.telemetryUnsub = this.telemetryService.subscribe((snap) => {
      this.deviceSnapshot = snap;
    });

    // 2. Suscribirse al Hub único de geolocalización (un solo watchPosition por sesión con filtro <= 80m)
    this.geoUnsub = sharedGeolocationHub.subscribe({
      id: 'LiveLocationService',
      maxAccuracyMeters: this.options.maxPrecisionMeters,
      onPosition: (sample) => this.handleSharedGeolocationSample(sample),
      onRejectedNoise: (info) => {
        if (info.reason === 'HIGH_NOISE_ACCURACY') {
          this.emitLog(
            'INFO',
            'GPS_WATCH',
            `Lectura GPS descartada por filtro anti-ruido (precisión ${Math.round(info.accuracy)}m > ${this.options.maxPrecisionMeters}m).`
          );
        }
      },
      onError: (err) => {
        this.emitLog(
          'WARN',
          'GPS_WATCH',
          `GPS del navegador reportó: ${err.message || `código ${err.code}`}`
        );
      },
    });

    // 3. Latido periódico cada 15s: envía última coordenada válida y dispara getCurrentPosition
    //    si watchPosition no emitió recientemente para garantizar grabación continua en campo
    this.heartbeatTimer = setInterval(() => {
      if (!this.running || !this.sessionInfo) return;
      const nowMs = Date.now();
      const lastWatchEmit = sharedGeolocationHub.getLastEmitAtMs();
      if (lastWatchEmit === 0 || nowMs - lastWatchEmit >= Math.max(10000, this.options.heartbeatIntervalMs - 1000)) {
        sharedGeolocationHub.requestFreshPosition();
      }
      if (!this.lastPositionPayload) return;
      if (nowMs - this.lastSentAtMs >= this.options.heartbeatIntervalMs) {
        const deviceFields = this.getCurrentTelemetryFields();
        const ecuadorNowIso = formatEcuadorLocalIso(nowMs);
        const refreshed: LiveLocationSyncPayload = {
          ...this.lastPositionPayload,
          usuario: this.sessionInfo.usuario,
          nombreCompleto: this.sessionInfo.nombreCompleto,
          rol: this.sessionInfo.rol,
          nivelJerarquico: this.sessionInfo.nivel,
          codigoSupervisor: this.sessionInfo.codigoSupervisor,
          zona: this.sessionInfo.zona,
          enRuta: this.sessionInfo.enRuta,
          bateria: deviceFields.bateria,
          cargando: deviceFields.cargando,
          estadoBateriaOrigen: deviceFields.estadoBateriaOrigen,
          tipoRed: deviceFields.tipoRed,
          detalleRed: deviceFields.detalleRed,
          deviceId: deviceFields.deviceId,
          tipoDispositivo: deviceFields.tipoDispositivo,
          dispositivo: deviceFields.dispositivo,
          timestamp: ecuadorNowIso,
          fechaDispositivo: ecuadorNowIso,
        };
        this.sendPayload(refreshed);
      }
    }, this.options.heartbeatIntervalMs);

    // 4. Recuperación inmediata al volver a la app (WhatsApp / pantalla bloqueada en iPhone/Android),
    //    al restaurar página (`pageshow`) o al recuperar internet (`online`)
    const triggerImmediateRecoverySync = (reason: 'visibility' | 'pageshow' | 'online') => {
      if (!this.running || !this.sessionInfo) return;
      // Capturar punto GPS fresco al instante
      sharedGeolocationHub.requestFreshPosition();

      // Si ya hay última coordenada válida, sincronizar inmediatamente presencia en línea
      if (this.lastPositionPayload && typeof navigator !== 'undefined' && navigator.onLine !== false) {
        const nowMs = Date.now();
        if (nowMs - this.lastSentAtMs >= 3000) {
          const deviceFields = this.getCurrentTelemetryFields();
          const ecuadorNowIso = formatEcuadorLocalIso(nowMs);
          const recovered: LiveLocationSyncPayload = {
            ...this.lastPositionPayload,
            usuario: this.sessionInfo.usuario,
            nombreCompleto: this.sessionInfo.nombreCompleto,
            rol: this.sessionInfo.rol,
            nivelJerarquico: this.sessionInfo.nivel,
            codigoSupervisor: this.sessionInfo.codigoSupervisor,
            zona: this.sessionInfo.zona,
            enRuta: this.sessionInfo.enRuta,
            bateria: deviceFields.bateria,
            cargando: deviceFields.cargando,
            estadoBateriaOrigen: deviceFields.estadoBateriaOrigen,
            tipoRed: deviceFields.tipoRed,
            detalleRed: deviceFields.detalleRed,
            deviceId: deviceFields.deviceId,
            tipoDispositivo: deviceFields.tipoDispositivo,
            dispositivo: deviceFields.dispositivo,
            timestamp: ecuadorNowIso,
            fechaDispositivo: ecuadorNowIso,
          };
          this.sendPayload(recovered).catch(() => {});
        }
      }

      // Vaciar cola cronológica offlineSyncQueue + IndexedDB y refrescar flota activa
      this.options.onReconnectFlush?.();
      flushPendingGpsPointsFromIdb().catch(() => {});
      if (reason === 'visibility' || reason === 'online') {
        this.fetchActiveLocations().catch(() => {});
      }
    };

    const persistAndKeepaliveSnapshot = (lifecycleEvent: string) => {
      if (!this.running || !this.sessionInfo || !this.lastPositionPayload) return;
      const nowMs = Date.now();
      const deviceFields = this.getCurrentTelemetryFields();
      const ecuadorNowIso = formatEcuadorLocalIso(nowMs);
      const snapshot: LiveLocationSyncPayload = {
        ...this.lastPositionPayload,
        usuario: this.sessionInfo.usuario,
        nombreCompleto: this.sessionInfo.nombreCompleto,
        rol: this.sessionInfo.rol,
        nivelJerarquico: this.sessionInfo.nivel,
        codigoSupervisor: this.sessionInfo.codigoSupervisor,
        zona: this.sessionInfo.zona,
        enRuta: this.sessionInfo.enRuta,
        bateria: deviceFields.bateria,
        cargando: deviceFields.cargando,
        estadoBateriaOrigen: deviceFields.estadoBateriaOrigen,
        tipoRed: deviceFields.tipoRed,
        detalleRed: deviceFields.detalleRed,
        deviceId: deviceFields.deviceId,
        tipoDispositivo: deviceFields.tipoDispositivo,
        dispositivo: deviceFields.dispositivo,
        timestamp: ecuadorNowIso,
        fechaDispositivo: ecuadorNowIso,
      };
      const requestBody = buildSyncLocationRequestBody(snapshot, this.options.apiKey);

      void enqueuePendingGpsPointToIdb({
        endpointUrl: LATINA_UBICACIONES_SYNC_PATH,
        apiBaseUrl: this.options.apiBaseUrl || '',
        apiKey: this.options.apiKey || '',
        payload: requestBody as unknown as Record<string, unknown>,
        createdAt: ecuadorNowIso,
      }).catch(() => {});

      sendKeepaliveLocationSync({
        endpointUrl: LATINA_UBICACIONES_SYNC_PATH,
        apiBaseUrl: this.options.apiBaseUrl || '',
        apiKey: this.options.apiKey || '',
        payload: requestBody as unknown as Record<string, unknown>,
      });

      void triggerBackgroundSyncRegistration().catch(() => {});
      this.emitLog(
        'INFO',
        'GPS_WATCH',
        `Respaldo continuo ejecutado ante evento ${lifecycleEvent} (keepalive + IndexedDB + SW Sync).`
      );
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'visible') {
        triggerImmediateRecoverySync('visibility');
      } else if (document.visibilityState === 'hidden') {
        persistAndKeepaliveSnapshot('visibilitychange:hidden');
      }
    };
    const handlePageHide = () => {
      persistAndKeepaliveSnapshot('pagehide');
    };
    const handleBeforeUnload = () => {
      persistAndKeepaliveSnapshot('beforeunload');
    };
    const handleFreeze = () => {
      persistAndKeepaliveSnapshot('freeze');
    };
    const handlePageShow = () => {
      triggerImmediateRecoverySync('pageshow');
    };
    const handleOnline = () => {
      triggerImmediateRecoverySync('online');
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      document.addEventListener('freeze', handleFreeze);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pageshow', handlePageShow);
      window.addEventListener('pagehide', handlePageHide);
      window.addEventListener('beforeunload', handleBeforeUnload);
      window.addEventListener('online', handleOnline);
    }
    this.lifecycleCleanup = () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        document.removeEventListener('freeze', handleFreeze);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pageshow', handlePageShow);
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('beforeunload', handleBeforeUnload);
        window.removeEventListener('online', handleOnline);
      }
    };

    // Solicitar lectura inicial inmediata para no esperar al primer movimiento de watchPosition
    sharedGeolocationHub.requestFreshPosition();

    // 5. Polling inmediato y periódico cada 5s de ubicaciones activas (`POST /api/syspro/geolatina/ubicaciones/activas`)
    if (!this.activePollingPaused) {
      this.fetchActiveLocations().catch(() => {});
    }
    this.pollTimer = setInterval(() => {
      if (this.running && !this.activePollingPaused) {
        this.fetchActiveLocations().catch(() => {});
      }
    }, this.options.pollIntervalMs);
  }

  public stop() {
    this.running = false;
    if (this.lifecycleCleanup) {
      this.lifecycleCleanup();
      this.lifecycleCleanup = null;
    }
    if (this.activePollAbort) {
      try {
        this.activePollAbort.abort();
      } catch {
        // noop
      }
      this.activePollAbort = null;
    }
    if (this.telemetryUnsub) {
      this.telemetryUnsub();
      this.telemetryUnsub = null;
    }
    if (this.ownsTelemetryService) {
      this.telemetryService.stop();
    }
    if (this.geoUnsub) {
      this.geoUnsub();
      this.geoUnsub = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * Envía un punto final de cierre con `enRuta: false` (con keepalive) y detiene
   * el rastreo activo ÚNICAMENTE cuando el usuario pulsa "Finalizar Ruta" o "Cerrar Sesión".
   */
  public async sendClosingRouteSignal(reason: TrackingStopReason): Promise<boolean> {
    let sent = false;
    try {
      await flushPendingGpsPointsFromIdb();
    } catch {
      // continuar con cierre
    }

    if (this.sessionInfo && this.lastPositionPayload) {
      const nowIso = formatEcuadorLocalIso(new Date());
      const deviceFields = this.getCurrentTelemetryFields();
      const closingPayload: LiveLocationSyncPayload = {
        ...this.lastPositionPayload,
        usuario: this.sessionInfo.usuario,
        nombreCompleto: this.sessionInfo.nombreCompleto,
        rol: this.sessionInfo.rol,
        nivelJerarquico: this.sessionInfo.nivel,
        codigoSupervisor: this.sessionInfo.codigoSupervisor,
        zona: this.sessionInfo.zona,
        velocidad: 0,
        enRuta: false,
        bateria: deviceFields.bateria,
        cargando: deviceFields.cargando,
        estadoBateriaOrigen: deviceFields.estadoBateriaOrigen,
        tipoRed: deviceFields.tipoRed,
        detalleRed: deviceFields.detalleRed,
        deviceId: deviceFields.deviceId,
        tipoDispositivo: deviceFields.tipoDispositivo,
        dispositivo: deviceFields.dispositivo,
        timestamp: nowIso,
        fechaDispositivo: nowIso,
      };
      const requestBody = buildSyncLocationRequestBody(closingPayload, this.options.apiKey);
      sent = sendKeepaliveLocationSync({
        endpointUrl: LATINA_UBICACIONES_SYNC_PATH,
        apiBaseUrl: this.options.apiBaseUrl || '',
        apiKey: this.options.apiKey || '',
        payload: requestBody as unknown as Record<string, unknown>,
      });
      this.emitLog(
        'INFO',
        'SYNC_POST',
        `Punto de cierre enviado (enRuta: false) por motivo: ${reason}.`
      );
    }

    this.stop();
    return sent;
  }

  public async publishManualPosition(coords: {
    lat: number;
    lng: number;
    precision?: number;
    velocidad?: number;
    enRuta?: boolean;
  }): Promise<boolean> {
    if (!this.sessionInfo) return false;
    if (!isValidGeoCoordinate(coords)) return false;
    const deviceFields = this.getCurrentTelemetryFields();
    const safePrec = Number.isFinite(Number(coords.precision)) ? Number(coords.precision) : 8;
    const safeSpeed = Number.isFinite(Number(coords.velocidad)) ? Number(coords.velocidad) : 0;
    const ecuadorNowIso = formatEcuadorLocalIso();
    const payload: LiveLocationSyncPayload = {
      usuario: this.sessionInfo.usuario,
      nombreCompleto: this.sessionInfo.nombreCompleto,
      rol: this.sessionInfo.rol,
      nivelJerarquico: this.sessionInfo.nivel,
      codigoSupervisor: this.sessionInfo.codigoSupervisor,
      zona: this.sessionInfo.zona,
      lat: Number(coords.lat.toFixed(6)),
      lng: Number(coords.lng.toFixed(6)),
      precision: Number(safePrec.toFixed(1)),
      velocidad: Number(safeSpeed.toFixed(1)),
      bateria: deviceFields.bateria,
      cargando: deviceFields.cargando,
      estadoBateriaOrigen: deviceFields.estadoBateriaOrigen,
      tipoRed: deviceFields.tipoRed,
      detalleRed: deviceFields.detalleRed,
      deviceId: deviceFields.deviceId,
      tipoDispositivo: deviceFields.tipoDispositivo,
      timestamp: ecuadorNowIso,
      fechaDispositivo: ecuadorNowIso,
      dispositivo: deviceFields.dispositivo,
      enRuta: coords.enRuta ?? this.sessionInfo.enRuta,
    };
    this.lastPositionPayload = payload;
    this.options.onLocalPosition?.(payload);
    return this.sendPayload(payload);
  }

  private handleSharedGeolocationSample(sample: SharedGeolocationSample) {
    if (!this.sessionInfo) return;
    const nowMs = Date.now();
    const { lat: latitude, lng: longitude, accuracy: safeAccuracy, speedKmh } = sample;
    const deviceFields = this.getCurrentTelemetryFields();
    const ecuadorIso = formatEcuadorLocalIso(nowMs);

    const payload: LiveLocationSyncPayload = {
      usuario: this.sessionInfo.usuario,
      nombreCompleto: this.sessionInfo.nombreCompleto,
      rol: this.sessionInfo.rol,
      nivelJerarquico: this.sessionInfo.nivel,
      codigoSupervisor: this.sessionInfo.codigoSupervisor,
      zona: this.sessionInfo.zona,
      lat: Number(latitude.toFixed(6)),
      lng: Number(longitude.toFixed(6)),
      precision: Number(safeAccuracy.toFixed(1)),
      velocidad: Number(speedKmh.toFixed(1)),
      bateria: deviceFields.bateria,
      cargando: deviceFields.cargando,
      estadoBateriaOrigen: deviceFields.estadoBateriaOrigen,
      tipoRed: deviceFields.tipoRed,
      detalleRed: deviceFields.detalleRed,
      deviceId: deviceFields.deviceId,
      tipoDispositivo: deviceFields.tipoDispositivo,
      timestamp: ecuadorIso,
      fechaDispositivo: ecuadorIso,
      dispositivo: deviceFields.dispositivo,
      enRuta: this.sessionInfo.enRuta || speedKmh >= 4,
    };

    this.lastPositionPayload = payload;
    this.options.onLocalPosition?.(payload);

    // Enviar cada vez que el usuario avance >= 10 metros O hayan pasado >= 15 segundos
    const decision = shouldTransmitLocationUpdate({
      prevLat: this.lastLat,
      prevLng: this.lastLng,
      prevSentAtMs: this.lastSentAtMs,
      nextLat: payload.lat,
      nextLng: payload.lng,
      nowMs,
      minIntervalMs: 0,
      maxIntervalMs: this.options.heartbeatIntervalMs,
      minDistanceMeters: Math.max(0, this.options.minDistanceMeters - 0.01),
    });

    if (decision.shouldSend) {
      this.sendPayload(payload);
    }
  }

  private buildProxyHeaders(configuredEndpoint: string): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const cleanKey = (this.options.apiKey || '').trim();
    if (cleanKey) {
      headers['X-API-KEY'] = cleanKey;
      headers['X-Latina-ApiKey'] = cleanKey;
    }
    const cleanBase = (this.options.apiBaseUrl || '').trim();
    if (cleanBase) {
      headers['x-syspro-target-base'] = cleanBase;
    }
    const cleanPath = (configuredEndpoint || '').trim();
    if (cleanPath && cleanPath.startsWith('/')) {
      headers['x-syspro-target-path'] = cleanPath;
    }
    return headers;
  }

  private async sendPayload(payload: LiveLocationSyncPayload): Promise<boolean> {
    this.lastLat = payload.lat;
    this.lastLng = payload.lng;
    this.lastSentAtMs = Date.now();
    this.options.onSyncedPayload?.(payload);

    // If browser is offline, enqueue directly in OfflineSyncQueue + IndexedDB so no route point is lost
    const requestBody = buildSyncLocationRequestBody(payload, this.options.apiKey);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.offlineQueue.enqueue('GPS_POINT', payload as unknown as Record<string, unknown>, payload.timestamp);
      void enqueuePendingGpsPointToIdb({
        endpointUrl: LATINA_UBICACIONES_SYNC_PATH,
        apiBaseUrl: this.options.apiBaseUrl || '',
        apiKey: this.options.apiKey || '',
        payload: requestBody as unknown as Record<string, unknown>,
        createdAt: payload.timestamp,
      }).catch(() => {});
      void triggerBackgroundSyncRegistration().catch(() => {});
      return false;
    }

    const configuredPath = this.options.syncEndpoint || LATINA_UBICACIONES_SYNC_PATH;
    // Always route through our server proxy in browser to avoid CORS while forwarding configured base + path
    const targetEndpoint = LATINA_UBICACIONES_SYNC_PATH;

    const result = await this.syncPostGuard.run(async () => {
      const resp = await safeFetchJson(targetEndpoint, {
        method: 'POST',
        headers: this.buildProxyHeaders(configuredPath),
        body: JSON.stringify(requestBody),
        timeoutMs: 10000,
      });
      if (!resp.ok) {
        this.offlineQueue.enqueue('GPS_POINT', payload as unknown as Record<string, unknown>, payload.timestamp);
        void enqueuePendingGpsPointToIdb({
          endpointUrl: targetEndpoint,
          apiBaseUrl: this.options.apiBaseUrl || '',
          apiKey: this.options.apiKey || '',
          payload: requestBody as unknown as Record<string, unknown>,
          createdAt: payload.timestamp,
        }).catch(() => {});
        void triggerBackgroundSyncRegistration().catch(() => {});
        this.emitLog(
          'WARN',
          'SYNC_POST',
          resp.status > 0
            ? `Endpoint de telemetría respondió HTTP ${resp.status}; punto resguardado en OfflineSyncQueue e IndexedDB.`
            : `Sin conexión al sincronizar GPS (${resp.error || 'offline'}); punto encolado localmente.`,
          configuredPath,
          resp.status || undefined
        );
        return false;
      }
      return true;
    });
    return result.executed ? Boolean(result.value) : true;
  }

  public async fetchActiveLocations(
    overrides: Partial<ActiveLocationsQueryParams> = {}
  ): Promise<ActiveUserLocationRecord[]> {
    const configuredPath =
      overrides.endpoint || this.options.activeEndpoint || LATINA_UBICACIONES_ACTIVAS_PATH;
    const endpoint = LATINA_UBICACIONES_ACTIVAS_PATH;
    const todayEcuador = getEcuadorTodayDateString();
    const targetFecha = overrides.fecha || todayEcuador;
    const soloHoy = overrides.soloHoy ?? this.options.soloHoy;
    const body = buildActiveLocationsRequestBody({
      usuario: overrides.usuario ?? this.sessionInfo?.usuario ?? '',
      nivel: overrides.nivel ?? this.sessionInfo?.nivel ?? 1,
      minutosOnline: overrides.minutosOnline ?? this.options.minutosOnline,
      soloHoy,
      fecha: targetFecha,
      apiKey: overrides.apiKey ?? this.options.apiKey,
    });

    const flight = await this.activePollGuard.run(async () => {
      const controller = new AbortController();
      this.activePollAbort = controller;
      try {
        const resp = await safeFetchJson<unknown>(endpoint, {
          method: 'POST',
          headers: this.buildProxyHeaders(configuredPath),
          body: JSON.stringify(body),
          timeoutMs: 10000,
          signal: controller.signal,
        });
        if (!resp.ok) {
          this.emitLog(
            'WARN',
            'POLL_POST',
            resp.status > 0
              ? `No se pudo leer ubicaciones activas (HTTP ${resp.status}).`
              : `Error de red consultando ubicaciones activas: ${resp.error || 'desconectado'}.`,
            configuredPath,
            resp.status || undefined
          );
          return null;
        }
        const rawList = normalizeActiveLocationsResponse(resp.data, Date.now(), body.minutosOnline);
        const list = filterFleetRecordsForDate(rawList, body.fecha, {
          soloHoy: body.soloHoy,
          onlineThresholdSeconds: body.minutosOnline * 60,
        });
        if (!this.activePollingPaused || overrides.soloHoy === false) {
          this.options.onActiveLocations?.(list);
        }
        return list;
      } finally {
        if (this.activePollAbort === controller) {
          this.activePollAbort = null;
        }
      }
    });
    return flight.executed && Array.isArray(flight.value) ? flight.value : [];
  }

  public async fetchDailyHistory(
    params: { usuario?: string; fecha: string; apiKey?: string; apiBaseUrl?: string; endpoint?: string }
  ): Promise<{ ok: boolean; puntos: LocationHistoryPoint[]; error?: string }> {
    const targetUser = (params.usuario || this.sessionInfo?.usuario || '').trim();
    const res = await fetchDailyLocationHistory({
      usuario: targetUser,
      fecha: params.fecha,
      endpoint: params.endpoint || this.options.historyEndpoint || LATINA_UBICACIONES_HISTORIAL_PATH,
      apiBaseUrl: params.apiBaseUrl ?? this.options.apiBaseUrl,
      apiKey: params.apiKey ?? this.options.apiKey,
    });
    if (!res.ok && res.error) {
      this.emitLog(
        'WARN',
        'HISTORY_POST',
        res.error,
        params.endpoint || this.options.historyEndpoint
      );
    }
    return res;
  }
}

export async function fetchActiveLiveLocations(
  endpointOrParams: string | ActiveLocationsQueryParams = LATINA_UBICACIONES_ACTIVAS_PATH,
  extraParams?: Omit<ActiveLocationsQueryParams, 'endpoint'>,
  fetchImpl?: typeof fetch
): Promise<{
  ok: boolean;
  ubicaciones: ActiveUserLocationRecord[];
  totalOnline: number;
  totalEnRuta: number;
  totalKm: number;
  error?: string;
}> {
  const params: ActiveLocationsQueryParams =
    typeof endpointOrParams === 'string'
      ? { ...(extraParams || {}), endpoint: endpointOrParams }
      : endpointOrParams || {};

  const configuredPath = params.endpoint || LATINA_UBICACIONES_ACTIVAS_PATH;
  const useDirectUrl = Boolean(fetchImpl && params.apiBaseUrl);
  const endpoint = useDirectUrl
    ? resolveLatinaUbicacionesUrl(configuredPath, params.apiBaseUrl)
    : LATINA_UBICACIONES_ACTIVAS_PATH;
  const body = buildActiveLocationsRequestBody({
    usuario: params.usuario,
    nivel: params.nivel,
    minutosOnline: params.minutosOnline ?? DEFAULT_MINUTOS_ONLINE,
    soloHoy: params.soloHoy ?? true,
    fecha: params.fecha ?? getEcuadorTodayDateString(),
    apiKey: params.apiKey,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (params.apiKey?.trim()) {
    headers['X-API-KEY'] = params.apiKey.trim();
    headers['X-Latina-ApiKey'] = params.apiKey.trim();
  }
  if (params.apiBaseUrl?.trim()) {
    headers['x-syspro-target-base'] = params.apiBaseUrl.trim();
  }
  if (configuredPath.startsWith('/')) {
    headers['x-syspro-target-path'] = configuredPath;
  }

  const resp = await safeFetchJson<any>(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    timeoutMs: 10000,
    fetchImpl,
  });
  if (!resp.ok) {
    return {
      ok: false,
      ubicaciones: [],
      totalOnline: 0,
      totalEnRuta: 0,
      totalKm: 0,
      error:
        resp.status > 0
          ? `Endpoint ${endpoint} respondió HTTP ${resp.status}`
          : `Error de red consultando ubicaciones activas: ${resp.error || 'sin conexión'}`,
    };
  }
  const json = resp.data;
  const rawUbicaciones = normalizeActiveLocationsResponse(json, Date.now(), body.minutosOnline);
  const shouldApplyDateFilter = params.soloHoy !== false || Boolean(params.fecha);
  const ubicaciones = shouldApplyDateFilter
    ? filterFleetRecordsForDate(rawUbicaciones, body.fecha, {
        soloHoy: body.soloHoy,
        onlineThresholdSeconds: body.minutosOnline * 60,
      })
    : rawUbicaciones;
  return {
    ok: true,
    ubicaciones,
    totalOnline: ubicaciones.filter((u) => u?.connectionStatus !== 'FUERA_DE_LINEA').length,
    totalEnRuta: ubicaciones.filter((u) => u?.connectionStatus === 'EN_RUTA').length,
    totalKm: Number(ubicaciones.reduce((sum, u) => sum + (Number(u?.todayKm) || 0), 0).toFixed(2)),
  };
}

export async function fetchDailyLocationHistory(
  params: LocationHistoryQueryParams,
  fetchImpl?: typeof fetch
): Promise<{
  ok: boolean;
  puntos: LocationHistoryPoint[];
  error?: string;
}> {
  const configuredPath = params.endpoint || LATINA_UBICACIONES_HISTORIAL_PATH;
  const useDirectUrl = Boolean(fetchImpl && params.apiBaseUrl);
  const endpoint = useDirectUrl
    ? resolveLatinaUbicacionesUrl(configuredPath, params.apiBaseUrl)
    : LATINA_UBICACIONES_HISTORIAL_PATH;
  const body = buildLocationHistoryRequestBody({
    usuario: params.usuario,
    fecha: params.fecha,
    apiKey: params.apiKey,
  });

  if (!body.usuario) {
    return {
      ok: false,
      puntos: [],
      error: 'Se requiere el parámetro usuario para consultar el historial diario.',
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.apiKey?.trim()) {
    headers['X-API-KEY'] = params.apiKey.trim();
    headers['X-Latina-ApiKey'] = params.apiKey.trim();
  }
  if (params.apiBaseUrl?.trim()) {
    headers['x-syspro-target-base'] = params.apiBaseUrl.trim();
  }
  if (configuredPath.startsWith('/')) {
    headers['x-syspro-target-path'] = configuredPath;
  }

  const resp = await safeFetchJson<any>(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    timeoutMs: 10000,
    fetchImpl,
  });

  if (!resp.ok) {
    return {
      ok: false,
      puntos: [],
      error:
        resp.data?.error ||
        resp.error ||
        `Endpoint ${endpoint} respondió HTTP ${resp.status}`,
    };
  }

  const puntos = normalizeLocationHistoryResponse(resp.data, body.usuario);
  return {
    ok: true,
    puntos,
  };
}

export async function syncLocationToServer(
  payload: LiveLocationSyncPayload,
  endpoint: string = LATINA_UBICACIONES_SYNC_PATH,
  options?: { apiKey?: string; apiBaseUrl?: string; fetchImpl?: typeof fetch }
): Promise<{ ok: boolean; status: number; error?: string }> {
  const useDirectUrl = Boolean(options?.fetchImpl && options?.apiBaseUrl);
  const targetUrl = useDirectUrl
    ? resolveLatinaUbicacionesUrl(endpoint, options?.apiBaseUrl)
    : LATINA_UBICACIONES_SYNC_PATH;
  const requestBody = buildSyncLocationRequestBody(payload, options?.apiKey);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.apiKey?.trim()) {
    headers['X-API-KEY'] = options.apiKey.trim();
    headers['X-Latina-ApiKey'] = options.apiKey.trim();
  }
  if (options?.apiBaseUrl?.trim()) {
    headers['x-syspro-target-base'] = options.apiBaseUrl.trim();
  }
  if (endpoint.startsWith('/')) {
    headers['x-syspro-target-path'] = endpoint;
  }

  const resp = await safeFetchJson<any>(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(requestBody),
    timeoutMs: 10000,
    fetchImpl: options?.fetchImpl,
  });
  if (!resp.ok) {
    return {
      ok: false,
      status: resp.status,
      error:
        resp.data?.error ||
        resp.error ||
        `Endpoint ${targetUrl} respondió HTTP ${resp.status}`,
    };
  }
  return { ok: true, status: resp.status };
}
