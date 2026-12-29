/**
 * Servicio de Persistencia Real de Visitas y Recorridos — GEO LATINA / LatinaWebApi
 *
 * Implementa:
 *  - Filtro anti-ruido GPS (>80m o 0,0) y regla de envío (>= 15m o >= 15s)
 *  - Cálculo real de distancia Haversine para "Km Totales Ruta"
 *  - Búsqueda de clientes SYSPRO con sugerencia automática de los más cercanos al GPS
 *  - Evaluación de geocerca en punto de visita (<= 100m)
 *  - Compresión de fotografía de evidencia a base64 liviano (< 300KB)
 *  - Consumo POST con apiKey en body JSON + cabecera X-API-KEY:
 *      * /api/syspro/geolatina/visitas/registrar
 *      * /api/syspro/geolatina/visitas/consultar
 *  - KPI "Cumplimiento Visitas" y exportación CSV/Excel (UTF-8 BOM) para "Bitácora de Visitas del Día"
 */

import { calculateGpsDistanceMeters, type DailyLocationHistoryPoint } from './liveLocationService';
import type { ClientVisit, RouteActivityKind } from '../types';
import {
  formatEcuadorLocalIso,
  formatEcuadorTimeHHMM,
  getEcuadorTodayDateString,
  normalizeToEcuadorLocalIso,
  parseTimestampAsEcuadorMs,
} from '../utils/ecuadorTime';

export const LATINA_VISITAS_REGISTRAR_PATH = '/api/syspro/geolatina/visitas/registrar';
export const LATINA_VISITAS_CONSULTAR_PATH = '/api/syspro/geolatina/visitas/consultar';

export const GEOFENCE_RADIUS_METERS = 100;
export const GPS_ANTI_NOISE_MAX_PRECISION_METERS = 80;
export const GPS_ROUTE_MIN_DISTANCE_METERS = 15;
export const GPS_ROUTE_MAX_INTERVAL_MS = 15_000;
export const MAX_VISIT_PHOTO_BYTES = 300 * 1024;

export type VisitManagementType =
  | 'Venta'
  | 'Cobranza'
  | 'Seguimiento'
  | 'Entrega'
  | 'Prospección'
  | 'Visita Técnica';

export type VisitOutcomeType =
  | 'Visitado'
  | 'Pedido tomado'
  | 'Cobro realizado'
  | 'Cliente cerrado'
  | 'Reprogramado';

export const VISIT_MANAGEMENT_TYPES: VisitManagementType[] = [
  'Venta',
  'Cobranza',
  'Seguimiento',
  'Entrega',
  'Prospección',
  'Visita Técnica',
];

export const VISIT_OUTCOME_TYPES: VisitOutcomeType[] = [
  'Visitado',
  'Pedido tomado',
  'Cobro realizado',
  'Cliente cerrado',
  'Reprogramado',
];

export interface RegisterVisitPayload {
  apiKey?: string;
  localId?: string;
  usuario: string;
  nombreCompleto: string;
  rol: string;
  codigoSupervisor: string;
  zona: string;
  codigoCliente: string;
  nombreCliente: string;
  direccionCliente?: string;
  latVisita: number;
  lngVisita: number;
  latCliente: number | null;
  lngCliente: number | null;
  distanciaMetros: number | null;
  dentroGeocerca: boolean;
  tipoVisita: VisitManagementType;
  resultado: VisitOutcomeType;
  gestionRealizada?: string;
  observaciones: string;
  fotoBase64: string | null;
  fechaCheckIn: string;
  fechaCheckOut: string;
  duracionMinutos: number;
  bateria: number | null;
  tipoDispositivo: string | null;
  montoVenta?: number;
  montoCobrado?: number;
  montoGestion?: number;
  idRuteroItem?: string | null;
  precision?: number | null;
}

export interface PersistedVisitRecord {
  id: string;
  localId?: string;
  usuario: string;
  nombreCompleto: string;
  rol: string;
  codigoSupervisor: string;
  zona: string;
  codigoCliente: string;
  nombreCliente: string;
  direccionCliente?: string;
  latVisita: number;
  lngVisita: number;
  latCliente: number | null;
  lngCliente: number | null;
  distanciaMetros: number | null;
  dentroGeocerca: boolean;
  tipoVisita: VisitManagementType;
  resultado: VisitOutcomeType;
  gestionRealizada?: string;
  observaciones: string;
  fotoBase64: string | null;
  fechaCheckIn: string;
  fechaCheckOut: string;
  duracionMinutos: number;
  bateria: number | null;
  tipoDispositivo: string | null;
  montoVenta?: number;
  montoCobrado?: number;
  montoGestion?: number;
  idRuteroItem?: string | null;
  precision?: number | null;
  syncStatus: 'SYNCED' | 'PENDING_SYNC';
}

export interface ConsultVisitsRequest {
  apiBaseUrl?: string;
  apiKey?: string;
  endpointPath?: string;
  usuario: string;
  nivel: number;
  fechaInicio: string;
  fechaFin: string;
  usuarioFiltro?: string;
}

export interface NearestClientCandidate {
  codigo: string;
  nombre: string;
  ruc: string;
  direccion: string;
  telefono: string;
  zona: string;
  ciudad: string;
  contacto: string;
  lat: number | null;
  lng: number | null;
  distanciaMetros: number | null;
  dentroGeocerca: boolean;
}

export interface GeofenceEvaluation {
  distanciaMetros: number | null;
  dentroGeocerca: boolean;
  label: string;
}

export interface GpsAntiNoiseFilterResult {
  accepted: boolean;
  shouldSend: boolean;
  reason:
    | 'INVALID_COORDS'
    | 'HIGH_NOISE_PRECISION'
    | 'FIRST_POINT'
    | 'DISTANCE_THRESHOLD'
    | 'TIME_THRESHOLD'
    | 'THROTTLED';
  movedMeters: number;
  elapsedMs: number;
}

export function isValidNonZeroCoordinate(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (Math.abs(nLat) < 0.0001 && Math.abs(nLng) < 0.0001) return false;
  if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) return false;
  return true;
}

/**
 * Filtro anti-ruido GPS + regla de persistencia de recorrido continuo:
 * - Descarta coordenadas inválidas o (0, 0).
 * - Descarta lecturas con precisión > 80 metros.
 * - Autoriza envío cuando se movió >= 15 metros O pasaron >= 15 segundos.
 */
export function filterGpsAntiNoiseAndThrottle(params: {
  lat: number;
  lng: number;
  precision: number | null | undefined;
  prevLat: number | null;
  prevLng: number | null;
  prevSentAtMs: number;
  nowMs: number;
  maxPrecisionMeters?: number;
  minDistanceMeters?: number;
  maxIntervalMs?: number;
}): GpsAntiNoiseFilterResult {
  const maxPrecision = params.maxPrecisionMeters ?? GPS_ANTI_NOISE_MAX_PRECISION_METERS;
  const minDistance = params.minDistanceMeters ?? GPS_ROUTE_MIN_DISTANCE_METERS;
  const maxInterval = params.maxIntervalMs ?? GPS_ROUTE_MAX_INTERVAL_MS;

  if (!isValidNonZeroCoordinate(params.lat, params.lng)) {
    return {
      accepted: false,
      shouldSend: false,
      reason: 'INVALID_COORDS',
      movedMeters: 0,
      elapsedMs: 0,
    };
  }

  if (
    params.precision !== null &&
    params.precision !== undefined &&
    Number.isFinite(Number(params.precision)) &&
    Number(params.precision) > maxPrecision
  ) {
    return {
      accepted: false,
      shouldSend: false,
      reason: 'HIGH_NOISE_PRECISION',
      movedMeters: 0,
      elapsedMs: Math.max(0, params.nowMs - params.prevSentAtMs),
    };
  }

  if (params.prevLat === null || params.prevLng === null || params.prevSentAtMs <= 0) {
    return {
      accepted: true,
      shouldSend: true,
      reason: 'FIRST_POINT',
      movedMeters: 0,
      elapsedMs: 0,
    };
  }

  const movedMeters = calculateGpsDistanceMeters(
    params.prevLat,
    params.prevLng,
    params.lat,
    params.lng
  );
  const elapsedMs = Math.max(0, params.nowMs - params.prevSentAtMs);

  if (movedMeters >= minDistance) {
    return {
      accepted: true,
      shouldSend: true,
      reason: 'DISTANCE_THRESHOLD',
      movedMeters,
      elapsedMs,
    };
  }

  if (elapsedMs >= maxInterval) {
    return {
      accepted: true,
      shouldSend: true,
      reason: 'TIME_THRESHOLD',
      movedMeters,
      elapsedMs,
    };
  }

  return {
    accepted: true,
    shouldSend: false,
    reason: 'THROTTLED',
    movedMeters,
    elapsedMs,
  };
}

/**
 * Calcula la distancia real en kilómetros (Haversine) de un arreglo cronológico
 * de puntos GPS históricos, descartando coordenadas (0,0) o saltos irreales (>200 km/h o >25km instantáneos).
 */
export function calculateRouteDistanceKmFromPoints(
  points: Array<{ lat: number; lng: number; timestamp?: string }>
): number {
  if (!Array.isArray(points) || points.length < 2) return 0;

  const valid = points.filter((p) => isValidNonZeroCoordinate(p?.lat, p?.lng));
  if (valid.length < 2) return 0;

  let totalMeters = 0;
  for (let i = 1; i < valid.length; i += 1) {
    const prev = valid[i - 1];
    const curr = valid[i];
    const distMeters = calculateGpsDistanceMeters(prev.lat, prev.lng, curr.lat, curr.lng);

    // Filter obvious GPS glitch/teleport jumps (> 25km in a single hop or < 2m noise)
    if (distMeters < 2 || distMeters > 25_000) continue;

    if (prev.timestamp && curr.timestamp) {
      const prevMs = parseTimestampAsEcuadorMs(prev.timestamp);
      const currMs = parseTimestampAsEcuadorMs(curr.timestamp);
      const dtSec = prevMs !== null && currMs !== null ? (currMs - prevMs) / 1000 : NaN;
      if (Number.isFinite(dtSec) && dtSec > 0) {
        const impliedKmh = (distMeters / 1000) / (dtSec / 3600);
        if (impliedKmh > 200) continue;
      }
    }

    totalMeters += distMeters;
  }

  return Math.round((totalMeters / 1000) * 100) / 100;
}

/**
 * Evalúa si la coordenada de registro está dentro de la geocerca del cliente (<= 100m).
 */
export function evaluateVisitGeofence(
  visitLat: number | null | undefined,
  visitLng: number | null | undefined,
  clientLat: number | null | undefined,
  clientLng: number | null | undefined,
  maxRadiusMeters = GEOFENCE_RADIUS_METERS
): GeofenceEvaluation {
  if (
    !isValidNonZeroCoordinate(visitLat, visitLng) ||
    !isValidNonZeroCoordinate(clientLat, clientLng)
  ) {
    return {
      distanciaMetros: null,
      dentroGeocerca: true,
      label: 'Sin coordenada base del cliente · GPS capturado',
    };
  }

  const dist = Math.round(
    calculateGpsDistanceMeters(Number(visitLat), Number(visitLng), Number(clientLat), Number(clientLng))
  );
  const inside = dist <= maxRadiusMeters;
  return {
    distanciaMetros: dist,
    dentroGeocerca: inside,
    label: inside
      ? `En punto / Dentro de geocerca (${dist} m ≤ ${maxRadiusMeters}m)`
      : `Fuera de rango (${dist} m > ${maxRadiusMeters}m)`,
  };
}

/**
 * Filtra y ordena el catálogo de clientes SYSPRO sugiriendo primero los más cercanos al GPS actual.
 */
export function sortNearestClients(
  clients: Array<{
    codigo?: string;
    id?: string;
    nombre?: string;
    razonSocial?: string;
    ruc?: string;
    direccion?: string;
    telefono?: string;
    zona?: string;
    ciudad?: string;
    contacto?: string;
    lat?: number | null;
    lng?: number | null;
  }>,
  currentLat: number | null,
  currentLng: number | null,
  query = '',
  maxRadiusMeters = GEOFENCE_RADIUS_METERS
): NearestClientCandidate[] {
  const q = query.trim().toLowerCase();
  const hasCurrentGps = isValidNonZeroCoordinate(currentLat, currentLng);

  const mapped: NearestClientCandidate[] = (Array.isArray(clients) ? clients : [])
    .filter((c) => {
      if (!c) return false;
      const nombre = String(c.nombre || c.razonSocial || '').trim();
      const codigo = String(c.codigo || c.id || '').trim();
      if (!nombre && !codigo) return false;
      if (!q) return true;
      const ruc = String(c.ruc || '').toLowerCase();
      const dir = String(c.direccion || '').toLowerCase();
      const ciudad = String(c.ciudad || '').toLowerCase();
      return (
        nombre.toLowerCase().includes(q) ||
        codigo.toLowerCase().includes(q) ||
        ruc.includes(q) ||
        dir.includes(q) ||
        ciudad.includes(q)
      );
    })
    .map((c) => {
      const cLat = isValidNonZeroCoordinate(c.lat, c.lng) ? Number(c.lat) : null;
      const cLng = isValidNonZeroCoordinate(c.lat, c.lng) ? Number(c.lng) : null;
      const dist =
        hasCurrentGps && cLat !== null && cLng !== null
          ? Math.round(calculateGpsDistanceMeters(Number(currentLat), Number(currentLng), cLat, cLng))
          : null;
      return {
        codigo: String(c.codigo || c.id || c.ruc || '').trim(),
        nombre: String(c.nombre || c.razonSocial || c.codigo || 'Cliente').trim(),
        ruc: String(c.ruc || c.codigo || '').trim(),
        direccion: String(c.direccion || '').trim(),
        telefono: String(c.telefono || '').trim(),
        zona: String(c.zona || '').trim(),
        ciudad: String(c.ciudad || '').trim(),
        contacto: String(c.contacto || '').trim(),
        lat: cLat,
        lng: cLng,
        distanciaMetros: dist,
        dentroGeocerca: dist !== null ? dist <= maxRadiusMeters : false,
      };
    });

  mapped.sort((a, b) => {
    if (a.distanciaMetros !== null && b.distanciaMetros !== null) {
      return a.distanciaMetros - b.distanciaMetros;
    }
    if (a.distanciaMetros !== null) return -1;
    if (b.distanciaMetros !== null) return 1;
    return a.nombre.localeCompare(b.nombre, 'es');
  });

  return mapped;
}

export function formatCoordinate7Decimals(value: number): number {
  return Number(Number(value).toFixed(7));
}

export function buildRegisterVisitPayload(
  input: Omit<RegisterVisitPayload, 'apiKey'>,
  apiKey?: string
): RegisterVisitPayload {
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  const computedMontoGestion =
    Number.isFinite(Number(input.montoGestion)) && Number(input.montoGestion) > 0
      ? Number(Number(input.montoGestion).toFixed(2))
      : Number(
          ((Number(input.montoVenta) || 0) + (Number(input.montoCobrado) || 0)).toFixed(2)
        );
  const cleanGestion = String(input.gestionRealizada || input.observaciones || '')
    .trim()
    .slice(0, 1000);
  const cleanDireccion = String(input.direccionCliente || '').trim().slice(0, 300);

  const base: RegisterVisitPayload = {
    ...(cleanKey ? { apiKey: cleanKey } : {}),
    ...(input.localId ? { localId: input.localId } : {}),
    usuario: String(input.usuario || '').trim(),
    nombreCompleto: String(input.nombreCompleto || input.usuario || '').trim(),
    rol: String(input.rol || 'EJECUTIVO').trim(),
    codigoSupervisor: String(input.codigoSupervisor || '').trim(),
    zona: String(input.zona || '').trim(),
    codigoCliente: String(input.codigoCliente || '').trim(),
    nombreCliente: String(input.nombreCliente || '').trim(),
    ...(cleanDireccion ? { direccionCliente: cleanDireccion } : {}),
    latVisita: formatCoordinate7Decimals(input.latVisita),
    lngVisita: formatCoordinate7Decimals(input.lngVisita),
    latCliente:
      input.latCliente !== null && Number.isFinite(Number(input.latCliente))
        ? formatCoordinate7Decimals(Number(input.latCliente))
        : null,
    lngCliente:
      input.lngCliente !== null && Number.isFinite(Number(input.lngCliente))
        ? formatCoordinate7Decimals(Number(input.lngCliente))
        : null,
    distanciaMetros:
      input.distanciaMetros !== null && Number.isFinite(Number(input.distanciaMetros))
        ? Math.max(0, Math.round(Number(input.distanciaMetros)))
        : null,
    dentroGeocerca: Boolean(input.dentroGeocerca),
    tipoVisita: input.tipoVisita || 'Seguimiento',
    resultado: input.resultado || 'Visitado',
    ...(cleanGestion ? { gestionRealizada: cleanGestion } : {}),
    observaciones: String(input.observaciones || '').trim().slice(0, 1000),
    fotoBase64: input.fotoBase64 ? String(input.fotoBase64) : null,
    fechaCheckIn: normalizeToEcuadorLocalIso(input.fechaCheckIn),
    fechaCheckOut: normalizeToEcuadorLocalIso(input.fechaCheckOut),
    duracionMinutos: Math.max(1, Math.round(Number(input.duracionMinutos) || 1)),
    bateria:
      input.bateria === null || input.bateria === undefined
        ? null
        : Math.max(0, Math.min(100, Math.round(Number(input.bateria)))),
    tipoDispositivo: input.tipoDispositivo ? String(input.tipoDispositivo).trim() : null,
    ...(Number.isFinite(Number(input.montoVenta)) && Number(input.montoVenta) > 0
      ? { montoVenta: Number(input.montoVenta) }
      : {}),
    ...(Number.isFinite(Number(input.montoCobrado)) && Number(input.montoCobrado) > 0
      ? { montoCobrado: Number(input.montoCobrado) }
      : {}),
    ...(computedMontoGestion > 0 ? { montoGestion: computedMontoGestion } : {}),
    ...(input.idRuteroItem ? { idRuteroItem: String(input.idRuteroItem).trim() } : {}),
    ...(Number.isFinite(Number(input.precision))
      ? { precision: Number(Number(input.precision).toFixed(1)) }
      : {}),
  };
  return base;
}

export function buildConsultVisitsPayload(params: {
  apiKey?: string;
  usuario: string;
  nivel: number;
  fechaInicio: string;
  fechaFin: string;
  usuarioFiltro?: string;
}): Record<string, unknown> {
  const cleanKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';
  return {
    ...(cleanKey ? { apiKey: cleanKey } : {}),
    usuario: String(params.usuario || '').trim(),
    nivel: Math.max(1, Math.min(4, Math.round(Number(params.nivel) || 1))),
    fechaInicio: String(params.fechaInicio || '').trim(),
    fechaFin: String(params.fechaFin || params.fechaInicio || '').trim(),
    usuarioFiltro: String(params.usuarioFiltro || '').trim(),
  };
}

function normalizeVisitType(raw: unknown): VisitManagementType {
  const v = String(raw || '').trim().toLowerCase();
  if (v.includes('venta') || v.includes('pedido') || v.includes('cotiz')) return 'Venta';
  if (v.includes('cobran') || v.includes('cobro')) return 'Cobranza';
  if (v.includes('entreg') || v.includes('despach')) return 'Entrega';
  if (v.includes('prospec')) return 'Prospección';
  if (v.includes('tecn') || v.includes('técn')) return 'Visita Técnica';
  return 'Seguimiento';
}

function normalizeVisitOutcome(raw: unknown): VisitOutcomeType {
  const v = String(raw || '').trim().toLowerCase();
  if (v.includes('pedido')) return 'Pedido tomado';
  if (v.includes('cobro')) return 'Cobro realizado';
  if (v.includes('cerrado')) return 'Cliente cerrado';
  if (v.includes('reprog')) return 'Reprogramado';
  return 'Visitado';
}

export function normalizeVisitsResponse(raw: unknown): PersistedVisitRecord[] {
  let rows: any[] = [];
  if (Array.isArray(raw)) {
    rows = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const candidate =
      obj.visitas ?? obj.Visitas ?? obj.data ?? obj.Data ?? obj.items ?? obj.result ?? obj.records;
    if (Array.isArray(candidate)) {
      rows = candidate;
    }
  }

  const normalized: PersistedVisitRecord[] = [];
  for (let idx = 0; idx < rows.length; idx += 1) {
    const item = rows[idx];
    if (!item || typeof item !== 'object') continue;
    const latVisita = Number(item.latVisita ?? item.LatVisita ?? item.lat ?? item.Lat);
    const lngVisita = Number(item.lngVisita ?? item.LngVisita ?? item.lng ?? item.Lng);
    if (!isValidNonZeroCoordinate(latVisita, lngVisita)) continue;

    const rawLatCli = item.latCliente ?? item.LatCliente;
    const rawLngCli = item.lngCliente ?? item.LngCliente;
    const latCliente =
      rawLatCli !== null && rawLatCli !== undefined && isValidNonZeroCoordinate(rawLatCli, rawLngCli)
        ? Number(rawLatCli)
        : null;
    const lngCliente =
      rawLngCli !== null && rawLngCli !== undefined && isValidNonZeroCoordinate(rawLatCli, rawLngCli)
        ? Number(rawLngCli)
        : null;

    const rawDist = item.distanciaMetros ?? item.DistanciaMetros;
    const distanciaMetros =
      rawDist !== null && rawDist !== undefined && Number.isFinite(Number(rawDist))
        ? Math.max(0, Math.round(Number(rawDist)))
        : latCliente !== null && lngCliente !== null
        ? Math.round(calculateGpsDistanceMeters(latVisita, lngVisita, latCliente, lngCliente))
        : null;

    const dentroGeocerca =
      typeof item.dentroGeocerca === 'boolean'
        ? item.dentroGeocerca
        : typeof item.DentroGeocerca === 'boolean'
        ? item.DentroGeocerca
        : distanciaMetros !== null
        ? distanciaMetros <= GEOFENCE_RADIUS_METERS
        : true;

    const fechaCheckIn = normalizeToEcuadorLocalIso(
      (item.fechaCheckIn ?? item.FechaCheckIn ?? item.timestamp ?? item.Timestamp) as string | undefined
    );
    const fechaCheckOut = normalizeToEcuadorLocalIso(
      (item.fechaCheckOut ?? item.FechaCheckOut ?? fechaCheckIn) as string | undefined
    );

    const id = String(
      item.id ??
        item.Id ??
        item.visitaId ??
        item.VisitaId ??
        item.localId ??
        `vis-${idx}-${fechaCheckIn}`
    );

    normalized.push({
      id,
      localId: item.localId ? String(item.localId) : undefined,
      usuario: String(item.usuario ?? item.Usuario ?? '').trim(),
      nombreCompleto: String(
        item.nombreCompleto ?? item.NombreCompleto ?? item.usuario ?? item.Usuario ?? 'Ejecutivo'
      ).trim(),
      rol: String(item.rol ?? item.Rol ?? 'EJECUTIVO').trim(),
      codigoSupervisor: String(item.codigoSupervisor ?? item.CodigoSupervisor ?? '').trim(),
      zona: String(item.zona ?? item.Zona ?? '').trim(),
      codigoCliente: String(item.codigoCliente ?? item.CodigoCliente ?? '').trim(),
      nombreCliente: String(item.nombreCliente ?? item.NombreCliente ?? 'Cliente').trim(),
      direccionCliente: String(
        item.direccionCliente ?? item.DireccionCliente ?? item.direccion ?? item.Direccion ?? ''
      ).trim() || undefined,
      latVisita: formatCoordinate7Decimals(latVisita),
      lngVisita: formatCoordinate7Decimals(lngVisita),
      latCliente: latCliente !== null ? formatCoordinate7Decimals(latCliente) : null,
      lngCliente: lngCliente !== null ? formatCoordinate7Decimals(lngCliente) : null,
      distanciaMetros,
      dentroGeocerca,
      tipoVisita: normalizeVisitType(item.tipoVisita ?? item.TipoVisita),
      resultado: normalizeVisitOutcome(item.resultado ?? item.Resultado),
      gestionRealizada:
        String(item.gestionRealizada ?? item.GestionRealizada ?? item.observaciones ?? item.Observaciones ?? '').trim() ||
        undefined,
      observaciones: String(item.observaciones ?? item.Observaciones ?? '').trim(),
      fotoBase64:
        typeof (item.fotoBase64 ?? item.FotoBase64) === 'string' &&
        String(item.fotoBase64 ?? item.FotoBase64).trim().length > 0
          ? String(item.fotoBase64 ?? item.FotoBase64)
          : null,
      fechaCheckIn,
      fechaCheckOut,
      duracionMinutos: Math.max(1, Math.round(Number(item.duracionMinutos ?? item.DuracionMinutos) || 1)),
      bateria:
        item.bateria === null || item.bateria === undefined
          ? item.Bateria === null || item.Bateria === undefined
            ? null
            : Math.round(Number(item.Bateria))
          : Math.round(Number(item.bateria)),
      tipoDispositivo:
        item.tipoDispositivo || item.TipoDispositivo
          ? String(item.tipoDispositivo ?? item.TipoDispositivo)
          : null,
      montoVenta: Number(item.montoVenta ?? item.MontoVenta) || undefined,
      montoCobrado: Number(item.montoCobrado ?? item.MontoCobrado) || undefined,
      montoGestion: Number(item.montoGestion ?? item.MontoGestion) || undefined,
      idRuteroItem:
        item.idRuteroItem ?? item.IdRuteroItem
          ? String(item.idRuteroItem ?? item.IdRuteroItem)
          : null,
      precision:
        Number.isFinite(Number(item.precision ?? item.Precision ?? item.PrecisionMetros))
          ? Number(Number(item.precision ?? item.Precision ?? item.PrecisionMetros).toFixed(1))
          : null,
      syncStatus: item.syncStatus === 'PENDING_SYNC' ? 'PENDING_SYNC' : 'SYNCED',
    });
  }

  return normalized.sort(
    (a, b) => (parseTimestampAsEcuadorMs(a.fechaCheckIn) ?? 0) - (parseTimestampAsEcuadorMs(b.fechaCheckIn) ?? 0)
  );
}

/**
 * Convierte un registro persistido en DB (`PersistedVisitRecord`) a `ClientVisit`
 * para integrarse sin fricción con MapTracker, InfoWindow y VisitDetailAndStreetViewModal.
 */
export function persistedVisitToClientVisit(v: PersistedVisitRecord): ClientVisit {
  const timeStr = formatEcuadorTimeHHMM(v.fechaCheckIn, '00:00');
  const depStr = formatEcuadorTimeHHMM(v.fechaCheckOut, timeStr);

  const actividades: RouteActivityKind[] =
    v.tipoVisita === 'Venta'
      ? ['VENTA']
      : v.tipoVisita === 'Cobranza'
      ? ['COBRANZA']
      : ['VISITA'];

  return {
    id: v.id,
    name: v.nombreCliente,
    companyName: v.nombreCliente,
    clientRuc: v.codigoCliente || undefined,
    contactPerson: v.nombreCompleto,
    phone: '',
    address: v.zona || `GPS ${v.latVisita.toFixed(5)}, ${v.lngVisita.toFixed(5)}`,
    lat: v.latVisita,
    lng: v.lngVisita,
    scheduledTime: timeStr,
    actualArrivalTime: timeStr,
    departureTime: depStr,
    durationMinutes: v.duracionMinutos,
    status: v.resultado === 'Reprogramado' ? 'pendiente' : 'completada',
    activityType:
      v.tipoVisita === 'Venta'
        ? 'VENTA'
        : v.tipoVisita === 'Cobranza'
        ? 'COBRANZA'
        : 'SEGUIMIENTO',
    actividades,
    venta:
      v.montoVenta && v.montoVenta > 0
        ? { monto: v.montoVenta, modalidadVenta: 'CREDITO', observaciones: v.observaciones }
        : undefined,
    cobranza:
      v.montoCobrado && v.montoCobrado > 0
        ? { montoCobrado: v.montoCobrado, metodoPago: 'TRANSFERENCIA', observaciones: v.observaciones }
        : undefined,
    visita: v.observaciones ? { comentario: v.observaciones } : undefined,
    orderAmount: v.montoVenta,
    collectedAmount: v.montoCobrado,
    operationStatus:
      v.resultado === 'Reprogramado'
        ? 'Reprogramado'
        : v.resultado === 'Cliente cerrado'
        ? 'Sin gestión'
        : 'Concretado',
    notes: v.observaciones,
    evidenceType: v.fotoBase64 ? 'photo' : undefined,
    evidenceUrl: v.fotoBase64 || undefined,
    evidenceTimestamp: v.fechaCheckOut,
    gpsAuthenticSeal: v.dentroGeocerca,
    hasFraudAlert: !v.dentroGeocerca && (v.distanciaMetros ?? 0) > 500,
    // Extended metadata preserved on the object for map InfoWindow & Bitácora
    ...({
      dbVisitMeta: v,
    } as Record<string, unknown>),
  } as ClientVisit;
}

export function computeVisitComplianceKpi(
  visits: PersistedVisitRecord[],
  plannedTargetCount: number
): {
  completedCount: number;
  targetCount: number;
  percent: number;
  inGeofenceCount: number;
  pendingSyncCount: number;
} {
  const completedCount = Array.isArray(visits) ? visits.length : 0;
  const targetCount = Math.max(0, Math.round(plannedTargetCount || 0));
  const percent =
    targetCount > 0
      ? Math.min(100, Math.round((completedCount / targetCount) * 100))
      : completedCount > 0
      ? 100
      : 0;
  const inGeofenceCount = (visits || []).filter((v) => v.dentroGeocerca).length;
  const pendingSyncCount = (visits || []).filter((v) => v.syncStatus === 'PENDING_SYNC').length;
  return {
    completedCount,
    targetCount,
    percent,
    inGeofenceCount,
    pendingSyncCount,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Genera contenido CSV compatible con Excel (UTF-8 BOM) para la "Bitácora de Visitas del Día".
 */
export function generateVisitsCsvContent(visits: PersistedVisitRecord[]): string {
  const headers = [
    '#',
    'Fecha Check-In',
    'Fecha Check-Out',
    'Duración (min)',
    'Usuario',
    'Ejecutivo',
    'Rol',
    'Supervisor',
    'Zona',
    'Código Cliente',
    'Cliente',
    'Tipo Gestión',
    'Resultado',
    'Distancia al Punto (m)',
    'Geocerca (≤100m)',
    'Lat Visita',
    'Lng Visita',
    'Batería (%)',
    'Dispositivo',
    'Estado Sincronización',
    'Observaciones',
  ];

  const rows = (visits || []).map((v, index) => [
    index + 1,
    v.fechaCheckIn,
    v.fechaCheckOut,
    v.duracionMinutos,
    v.usuario,
    v.nombreCompleto,
    v.rol,
    v.codigoSupervisor,
    v.zona,
    v.codigoCliente,
    v.nombreCliente,
    v.tipoVisita,
    v.resultado,
    v.distanciaMetros ?? '',
    v.dentroGeocerca ? 'Dentro de geocerca' : 'Fuera de rango',
    v.latVisita,
    v.lngVisita,
    v.bateria ?? 'N/D',
    v.tipoDispositivo ?? '',
    v.syncStatus === 'PENDING_SYNC' ? 'Pendiente de sincronizar' : 'Sincronizado DB',
    v.observaciones,
  ]);

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Comprime una imagen (File/Blob) en el navegador mediante <canvas> a base64 JPEG liviano (< 300KB).
 */
export async function compressImageFileToBase64(
  file: File,
  maxBytes = MAX_VISIT_PHOTO_BYTES
): Promise<{ dataUrl: string; byteSize: number }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const byteSize = Math.ceil((rawDataUrl.length * 3) / 4);
    return { dataUrl: rawDataUrl, byteSize };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('No se pudo procesar la fotografía.'));
    image.src = rawDataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const byteSize = Math.ceil((rawDataUrl.length * 3) / 4);
    return { dataUrl: rawDataUrl, byteSize };
  }

  let maxDim = 1280;
  let quality = 0.78;
  let bestUrl = rawDataUrl;
  let bestSize = Math.ceil((rawDataUrl.length * 3) / 4);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const candidate = canvas.toDataURL('image/jpeg', quality);
    const approxBytes = Math.ceil(((candidate.split(',')[1] || '').length * 3) / 4);
    bestUrl = candidate;
    bestSize = approxBytes;

    if (approxBytes <= maxBytes) {
      break;
    }

    quality = Math.max(0.35, quality - 0.12);
    maxDim = Math.max(480, Math.round(maxDim * 0.78));
  }

  return { dataUrl: bestUrl, byteSize: bestSize };
}

function normalizeEndpointPath(path?: string, fallback?: string): string {
  const raw = String(path || fallback || '').trim();
  if (!raw) return fallback || '/';
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function buildProxyHeaders(options?: {
  apiBaseUrl?: string;
  apiKey?: string;
  targetPath?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const cleanKey = typeof options?.apiKey === 'string' ? options.apiKey.trim() : '';
  if (cleanKey) {
    headers['X-API-KEY'] = cleanKey;
    headers['X-Latina-ApiKey'] = cleanKey;
  }
  const cleanBase = typeof options?.apiBaseUrl === 'string' ? options.apiBaseUrl.trim() : '';
  if (cleanBase) {
    headers['x-syspro-target-base'] = cleanBase;
  }
  const cleanPath = typeof options?.targetPath === 'string' ? options.targetPath.trim() : '';
  if (cleanPath) {
    headers['x-syspro-target-path'] = cleanPath;
  }
  return headers;
}

/**
 * Envía el registro de visita mediante POST con apiKey en el JSON y en cabecera X-API-KEY.
 */
export async function registerVisitToServer(
  payload: Omit<RegisterVisitPayload, 'apiKey'>,
  options?: {
    apiBaseUrl?: string;
    apiKey?: string;
    endpointPath?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<{ ok: boolean; status: number; visit?: PersistedVisitRecord; error?: string }> {
  const fetchFn = options?.fetchImpl || globalThis.fetch;
  const targetPath = normalizeEndpointPath(options?.endpointPath, LATINA_VISITAS_REGISTRAR_PATH);
  const body = buildRegisterVisitPayload(payload, options?.apiKey);

  // When running in browser against our Express proxy, always call local proxy route
  // forwarding custom baseUrl + path via headers to avoid browser CORS failures.
  const useDirectUrl = Boolean(options?.fetchImpl && options?.apiBaseUrl);
  const url = useDirectUrl
    ? `${String(options?.apiBaseUrl || '').replace(/\/+$/, '')}${targetPath}`
    : LATINA_VISITAS_REGISTRAR_PATH;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: buildProxyHeaders({
        apiBaseUrl: options?.apiBaseUrl,
        apiKey: options?.apiKey,
        targetPath,
      }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          (data && (data.mensaje || data.message || data.error)) ||
          `HTTP ${res.status} al registrar visita`,
      };
    }

    const normalizedList = normalizeVisitsResponse(
      data?.visita ? [data.visita] : data?.data ? [data.data] : [body]
    );
    return {
      ok: true,
      status: res.status,
      visit: normalizedList[0],
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      error:
        err?.name === 'AbortError'
          ? 'Tiempo de espera agotado al registrar visita'
          : err?.message || 'Sin conexión para registrar visita',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Consulta visitas registradas mediante POST a /api/syspro/geolatina/visitas/consultar
 * enviando apiKey en el cuerpo JSON y en la cabecera X-API-KEY.
 */
export async function fetchRegisteredVisits(
  request: ConsultVisitsRequest,
  fetchImpl?: typeof fetch
): Promise<{
  ok: boolean;
  visitas: PersistedVisitRecord[];
  error?: string;
}> {
  const fetchFn = fetchImpl || globalThis.fetch;
  const targetPath = normalizeEndpointPath(request.endpointPath, LATINA_VISITAS_CONSULTAR_PATH);
  const body = buildConsultVisitsPayload({
    apiKey: request.apiKey,
    usuario: request.usuario,
    nivel: request.nivel,
    fechaInicio: request.fechaInicio,
    fechaFin: request.fechaFin,
    usuarioFiltro: request.usuarioFiltro,
  });

  const useDirectUrl = Boolean(fetchImpl && request.apiBaseUrl);
  const url = useDirectUrl
    ? `${String(request.apiBaseUrl || '').replace(/\/+$/, '')}${targetPath}`
    : LATINA_VISITAS_CONSULTAR_PATH;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: buildProxyHeaders({
        apiBaseUrl: request.apiBaseUrl,
        apiKey: request.apiKey,
        targetPath,
      }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        visitas: [],
        error:
          (data && (data.mensaje || data.message || data.error)) ||
          `HTTP ${res.status} al consultar visitas`,
      };
    }

    return {
      ok: true,
      visitas: normalizeVisitsResponse(data),
    };
  } catch (err: any) {
    return {
      ok: false,
      visitas: [],
      error:
        err?.name === 'AbortError'
          ? 'Tiempo de espera agotado al consultar visitas'
          : err?.message || 'Error de red al consultar visitas',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Helper para obtener la fecha de hoy en formato local de Ecuador (`America/Guayaquil`, YYYY-MM-DD).
 */
export function getLocalTodayDateString(now = new Date()): string {
  return getEcuadorTodayDateString(now);
}

export function mergeDbAndPendingVisits(
  dbVisits: PersistedVisitRecord[],
  pendingVisits: PersistedVisitRecord[],
  targetDate?: string,
  usuarioFiltro?: string
): PersistedVisitRecord[] {
  const filterUser = String(usuarioFiltro || '').trim().toUpperCase();
  const byKey = new Map<string, PersistedVisitRecord>();

  for (const v of dbVisits || []) {
    if (filterUser && v.usuario.trim().toUpperCase() !== filterUser) continue;
    const key = v.localId || `${v.usuario.toUpperCase()}|${v.codigoCliente}|${v.fechaCheckIn}`;
    byKey.set(key, { ...v, syncStatus: 'SYNCED' });
  }

  for (const pv of pendingVisits || []) {
    if (filterUser && pv.usuario.trim().toUpperCase() !== filterUser) continue;
    if (targetDate && !pv.fechaCheckIn.startsWith(targetDate)) continue;
    const key = pv.localId || `${pv.usuario.toUpperCase()}|${pv.codigoCliente}|${pv.fechaCheckIn}`;
    if (!byKey.has(key)) {
      byKey.set(key, { ...pv, syncStatus: 'PENDING_SYNC' });
    }
  }

  return Array.from(byKey.values()).sort(
    (a, b) => parseTimestampAsEcuadorMs(a.fechaCheckIn) - parseTimestampAsEcuadorMs(b.fechaCheckIn)
  );
}

export function historyPointsToRoutePoints(points: DailyLocationHistoryPoint[]) {
  return (points || [])
    .filter((p) => isValidNonZeroCoordinate(p.lat, p.lng))
    .map((p) => ({
      lat: p.lat,
      lng: p.lng,
      timestamp: p.timestamp,
      speed: Number(p.velocidad) || 0,
      accuracy: Number(p.precision) || 10,
      batteryLevel: p.bateria ?? undefined,
      status: (Number(p.velocidad) || 0) > 3 ? ('driving' as const) : ('stopped' as const),
    }));
}
