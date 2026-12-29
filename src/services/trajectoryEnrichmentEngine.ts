/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor puro de enriquecimiento de trayectorias GPS reales — GEO LATINA / Industrial Latina S.A.
 *
 * Responsabilidades:
 * 1. Calcular rumbo esférico real (0° - 359°) entre coordenadas consecutivas.
 * 2. Detectar paradas reales (>= 5 min dentro de un radio <= 35 m) y clasificarlas:
 *    - Parada en cliente (dentro de <= 120 m de una visita registrada).
 *    - Parada no registrada (fuera de clientes registrados).
 * 3. Calcular distancia acumulada real (km) nodo a nodo con Haversine.
 * 4. Garantizar prioridad absoluta al rastro GPS real (>= 2 puntos) frente a rutas teóricas.
 */

import type { ClientVisit, LatLngPoint } from '../types';
import {
  calculateDistanceMeters,
  formatExactTimeHHMMSS,
  type LiveTrajectoryNode,
} from './liveTrajectoryTracker';
import {
  formatEcuadorLocalIso,
  parseTimestampAsEcuadorMs,
} from '../utils/ecuadorTime';

export const DEFAULT_STOP_MIN_MINUTES = 5;
export const DEFAULT_STOP_RADIUS_METERS = 35;
export const DEFAULT_CLIENT_VISIT_RADIUS_METERS = 120;

export interface RawTrajectoryHistoryInput {
  lat: number;
  lng: number;
  timestamp?: string;
  speed?: number;
  velocidad?: number;
  accuracy?: number;
  precision?: number;
  address?: string;
  bateria?: number | null;
  cargando?: boolean | null;
  tipoDispositivo?: string | null;
  tipoRed?: string | null;
  detalleRed?: string | null;
}

export interface TrajectoryFallbackMeta {
  userId: string;
  userName: string;
  battery?: number | null;
  isCharging?: boolean | null;
  deviceType?: string | null;
  networkType?: string | null;
  networkDetail?: string | null;
  resolveStreetName?: (lat: number, lng: number) => string;
}

export interface DetectedTrajectoryStop {
  anchorIndex: number;
  startIndex: number;
  endIndex: number;
  lat: number;
  lng: number;
  startedAtMs: number;
  endedAtMs: number;
  stoppedMinutes: number;
  isClientStop: boolean;
  isUnregisteredStop: boolean;
  matchedVisitName?: string;
}

export interface StopDetectionOptions {
  minStopMinutes?: number;
  radiusMeters?: number;
  clientVisitRadiusMeters?: number;
}

function isFiniteCoord<T extends { lat?: number; lng?: number }>(
  pt: T | null | undefined
): pt is T & LatLngPoint {
  return (
    Boolean(pt) &&
    typeof pt?.lat === 'number' &&
    typeof pt?.lng === 'number' &&
    Number.isFinite(pt.lat) &&
    Number.isFinite(pt.lng) &&
    Math.abs(pt.lat) <= 90 &&
    Math.abs(pt.lng) <= 180 &&
    !(pt.lat === 0 && pt.lng === 0)
  );
}

/**
 * Determina si el mapa debe priorizar el rastro GPS real registrado en BD/dispositivo
 * en lugar de una ruta teórica entre visitas.
 */
export function shouldPreferRealGpsPath(
  points: ReadonlyArray<{ lat?: number; lng?: number }> | null | undefined
): boolean {
  if (!Array.isArray(points) || points.length < 2) return false;
  let validCount = 0;
  for (const pt of points) {
    if (isFiniteCoord(pt)) {
      validCount++;
      if (validCount >= 2) return true;
    }
  }
  return false;
}

/**
 * Calcula el rumbo esférico real en grados enteros `0..359` entre dos puntos GPS.
 * Devuelve `0` si ambos puntos son idénticos o inválidos.
 */
export function calculateSphericalBearingDeg(
  from: LatLngPoint,
  to: LatLngPoint
): number {
  if (!isFiniteCoord(from) || !isFiniteCoord(to)) return 0;
  if (Math.abs(from.lat - to.lat) < 1e-8 && Math.abs(from.lng - to.lng) < 1e-8) {
    return 0;
  }

  const phi1 = (from.lat * Math.PI) / 180;
  const phi2 = (to.lat * Math.PI) / 180;
  const deltaLambda = ((to.lng - from.lng) * Math.PI) / 180;

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
  const theta = Math.atan2(y, x);
  return Math.round(((theta * 180) / Math.PI + 360) % 360) % 360;
}

/**
 * Agrupa secuencias de puntos GPS estacionados dentro de un radio <= `radiusMeters` (35 m)
 * durante al menos `minStopMinutes` (5 min), clasificando si corresponde a una visita
 * registrada en cliente (<= 120 m) o a una parada no registrada.
 */
export function detectRealTrajectoryStops(
  points: ReadonlyArray<{ lat: number; lng: number; epochMs: number }>,
  visits: ReadonlyArray<Pick<ClientVisit, 'lat' | 'lng' | 'name' | 'status'>> = [],
  options: StopDetectionOptions = {}
): DetectedTrajectoryStop[] {
  if (!Array.isArray(points) || points.length < 2) return [];

  const minStopMinutes = Math.max(1, options.minStopMinutes ?? DEFAULT_STOP_MIN_MINUTES);
  const radiusMeters = Math.max(5, options.radiusMeters ?? DEFAULT_STOP_RADIUS_METERS);
  const clientVisitRadiusMeters = Math.max(
    20,
    options.clientVisitRadiusMeters ?? DEFAULT_CLIENT_VISIT_RADIUS_METERS
  );

  const stops: DetectedTrajectoryStop[] = [];
  let clusterStart = 0;

  const finalizeCluster = (startIdx: number, endIdx: number) => {
    if (endIdx <= startIdx) return;
    const startedAtMs = points[startIdx].epochMs;
    const endedAtMs = points[endIdx].epochMs;
    const elapsedMinutes = Math.round(Math.max(0, endedAtMs - startedAtMs) / 60_000);
    if (elapsedMinutes < minStopMinutes) return;

    const anchorIdx = Math.floor((startIdx + endIdx) / 2);
    const anchor = points[anchorIdx];

    let matchedVisitName: string | undefined;
    for (const v of visits) {
      if (!isFiniteCoord(v)) continue;
      const dist = calculateDistanceMeters(anchor.lat, anchor.lng, v.lat, v.lng);
      if (dist <= clientVisitRadiusMeters) {
        matchedVisitName = v.name || 'Cliente visitado';
        break;
      }
    }

    const isClientStop = Boolean(matchedVisitName);
    stops.push({
      anchorIndex: anchorIdx,
      startIndex: startIdx,
      endIndex: endIdx,
      lat: anchor.lat,
      lng: anchor.lng,
      startedAtMs,
      endedAtMs,
      stoppedMinutes: elapsedMinutes,
      isClientStop,
      isUnregisteredStop: !isClientStop,
      matchedVisitName,
    });
  };

  for (let i = 1; i < points.length; i++) {
    const anchor = points[clusterStart];
    const current = points[i];
    const distFromAnchor = calculateDistanceMeters(
      anchor.lat,
      anchor.lng,
      current.lat,
      current.lng
    );

    if (distFromAnchor > radiusMeters) {
      finalizeCluster(clusterStart, i - 1);
      clusterStart = i;
    }
  }
  finalizeCluster(clusterStart, points.length - 1);

  return stops;
}

/**
 * Convierte y enriquece un historial GPS real con rumbo esférico, km acumulados,
 * paradas reales (>= 5 min / <= 35 m) y telemetría de batería/red/dispositivo por punto.
 */
export function enrichTrajectoryNodes(
  rawPoints: ReadonlyArray<RawTrajectoryHistoryInput>,
  visits: ReadonlyArray<Pick<ClientVisit, 'lat' | 'lng' | 'name' | 'status'>> = [],
  meta: TrajectoryFallbackMeta,
  stopOptions?: StopDetectionOptions
): LiveTrajectoryNode[] {
  if (!Array.isArray(rawPoints) || rawPoints.length === 0) return [];

  const validRaw = rawPoints.filter((pt) => isFiniteCoord(pt));
  if (validRaw.length === 0) return [];

  const nowMs = Date.now();
  const baseNodes: LiveTrajectoryNode[] = [];
  let cumulativeMeters = 0;

  for (let idx = 0; idx < validRaw.length; idx++) {
    const pt = validRaw[idx];
    const parsedMs = pt.timestamp ? parseTimestampAsEcuadorMs(pt.timestamp) : Number.NaN;
    const epochMs = Number.isFinite(parsedMs)
      ? parsedMs
      : nowMs - (validRaw.length - idx) * 60_000;

    if (idx > 0) {
      const prev = baseNodes[idx - 1];
      const segMeters = calculateDistanceMeters(prev.lat, prev.lng, pt.lat, pt.lng);
      // Ignorar saltos imposibles (> 30 km entre dos lecturas) para no inflar la distancia acumulada
      if (segMeters <= 30_000) {
        cumulativeMeters += segMeters;
      }
    }

    const rawSpeed =
      typeof pt.speed === 'number' && Number.isFinite(pt.speed)
        ? pt.speed
        : typeof pt.velocidad === 'number' && Number.isFinite(pt.velocidad)
        ? pt.velocidad
        : 0;
    const rawAccuracy =
      typeof pt.accuracy === 'number' && Number.isFinite(pt.accuracy)
        ? pt.accuracy
        : typeof pt.precision === 'number' && Number.isFinite(pt.precision)
        ? pt.precision
        : 0;
    const rawBattery =
      typeof pt.bateria === 'number' && Number.isFinite(pt.bateria)
        ? Math.max(0, Math.min(100, Math.round(pt.bateria)))
        : typeof meta.battery === 'number' && Number.isFinite(meta.battery)
        ? Math.max(0, Math.min(100, Math.round(meta.battery)))
        : null;
    const rawCharging =
      typeof pt.cargando === 'boolean'
        ? pt.cargando
        : typeof meta.isCharging === 'boolean'
        ? meta.isCharging
        : null;

    const streetName =
      (pt.address && pt.address.trim()) ||
      (meta.resolveStreetName
        ? meta.resolveStreetName(pt.lat, pt.lng)
        : `GPS ${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`);

    baseNodes.push({
      id: `traj-${meta.userId}-${idx}-${epochMs}`,
      userId: meta.userId,
      userName: meta.userName,
      lat: Number(pt.lat.toFixed(6)),
      lng: Number(pt.lng.toFixed(6)),
      timestamp:
        pt.timestamp && pt.timestamp.trim().length <= 8
          ? pt.timestamp.trim()
          : formatExactTimeHHMMSS(epochMs),
      isoTimestamp: formatEcuadorLocalIso(epochMs),
      epochMs,
      speedKmh: Math.max(0, Math.round(rawSpeed)),
      heading: 0,
      accuracy: Number(Math.max(0, rawAccuracy).toFixed(1)),
      battery: rawBattery,
      isCharging: rawCharging,
      deviceType: pt.tipoDispositivo || meta.deviceType || null,
      tipoRed: pt.tipoRed || meta.networkType || null,
      detalleRed: pt.detalleRed || meta.networkDetail || null,
      cumulativeDistanceKm: Number((cumulativeMeters / 1000).toFixed(2)),
      streetName,
      stoppedMinutes: 0,
      isClientStop: false,
      isUnregisteredStop: false,
    });
  }

  // Calcular rumbo esférico real entre nodos consecutivos
  for (let i = 0; i < baseNodes.length; i++) {
    if (i < baseNodes.length - 1) {
      const nextBearing = calculateSphericalBearingDeg(baseNodes[i], baseNodes[i + 1]);
      const dist = calculateDistanceMeters(
        baseNodes[i].lat,
        baseNodes[i].lng,
        baseNodes[i + 1].lat,
        baseNodes[i + 1].lng
      );
      baseNodes[i].heading =
        dist >= 2 ? nextBearing : i > 0 ? baseNodes[i - 1].heading : nextBearing;
    } else if (i > 0) {
      const prevBearing = calculateSphericalBearingDeg(baseNodes[i - 1], baseNodes[i]);
      const dist = calculateDistanceMeters(
        baseNodes[i - 1].lat,
        baseNodes[i - 1].lng,
        baseNodes[i].lat,
        baseNodes[i].lng
      );
      baseNodes[i].heading = dist >= 2 ? prevBearing : baseNodes[i - 1].heading;
    }
  }

  // Detectar y anotar paradas reales (>= 5 min dentro de <= 35 m)
  const detectedStops = detectRealTrajectoryStops(baseNodes, visits, stopOptions);
  for (const stop of detectedStops) {
    const targetNode = baseNodes[stop.anchorIndex];
    if (!targetNode) continue;
    targetNode.stoppedMinutes = stop.stoppedMinutes;
    targetNode.isClientStop = stop.isClientStop;
    targetNode.isUnregisteredStop = stop.isUnregisteredStop;
    targetNode.matchedVisitName = stop.matchedVisitName;
  }

  return baseNodes;
}
