/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure Ecuador Road Routing & GPS Snapping Engine — GEO LATINA (Industrial Latina S.A.)
 *
 * Implements:
 * 1. Ecuador coordinate bounds validation (including Galápagos: lat [-5.1, 1.5], lng [-92.0, -75.1])
 * 2. Standard Google Encoded Polyline (precision 1e-5) decoder for Routes API v2 high-quality polylines
 * 3. Waypoint chunking for Routes API (max 25 points = origin + 23 intermediates + destination) with seamless overlap
 * 4. Breadcrumb batching for Roads API snapToRoads (max 100 points per batch) with seamless overlap
 * 5. Raw GPS breadcrumb segmentation:
 *    - Anomalous anti-spoofing segments (> 140 km/h or teleportation) -> red dashed ALERTA GPS layer
 *    - Signal-gap segments (> 250 m at realistic speed <= 140 km/h) -> Routes API bridge (NO straight line)
 *    - Continuous on-road GPS clusters (<= 250 m) -> Roads API snapToRoads (interpolate=true)
 * 6. Quota-safe route & geocode cache (in-memory Map + sessionStorage)
 * 7. Live snapToRoads throttle gate (every 30–60s OR >= 150m traveled)
 * 8. Structured Google Maps API error classifier for persistent UI diagnostic banners (ZERO silent straight-line fallback)
 */

import { LatLngPoint } from '../types';
import {
  calculateBearingDegrees,
  calculateDistanceMeters,
} from './liveTrajectoryTracker';

export const ECUADOR_GEO_BOUNDS = {
  minLat: -5.1,
  maxLat: 1.5,
  minLng: -92.0,
  maxLng: -75.1,
} as const;

export const MAX_ROUTES_API_WAYPOINTS = 25; // origin + 23 intermediates + destination
export const MAX_SNAP_TO_ROADS_POINTS = 100;
export const GPS_SIGNAL_GAP_METERS = 250;
export const GPS_SPOOFING_SPEED_KMH = 140;
export const LIVE_SNAP_MIN_INTERVAL_MS = 45_000; // 30–60s window
export const LIVE_SNAP_MIN_DISTANCE_METERS = 150;

export interface TimestampedGpsPoint extends LatLngPoint {
  epochMs?: number;
  speedKmh?: number;
  timestamp?: string;
}

export interface RoutesApiChunk {
  chunkIndex: number;
  origin: LatLngPoint;
  intermediates: LatLngPoint[];
  destination: LatLngPoint;
}

export interface AnomalousGpsSegment {
  id: string;
  from: LatLngPoint;
  to: LatLngPoint;
  distanceMeters: number;
  elapsedSeconds: number;
  impliedSpeedKmh: number;
  reason: 'SPEED_EXCEEDS_140_KMH' | 'TELEPORTATION_JUMP';
  alertMessage: string;
}

export interface SignalGapBridgeSegment {
  from: LatLngPoint;
  to: LatLngPoint;
  distanceMeters: number;
}

export type BreadcrumbTimelineSegment =
  | { kind: 'SNAP_CLUSTER'; points: TimestampedGpsPoint[] }
  | { kind: 'SIGNAL_GAP_BRIDGE'; segment: SignalGapBridgeSegment }
  | { kind: 'ANOMALOUS_SPOOFING'; segment: AnomalousGpsSegment };

export interface GoogleMapsRoutingDiagnosticError {
  code: string;
  apiName: 'Maps JavaScript API' | 'Routes API' | 'Roads API (Snap to Roads)' | 'Geocoding API';
  rawMessage: string;
  userTitle: string;
  userAction: string;
  timestamp: string;
}

/**
 * Validates finite numeric coordinates strictly inside Ecuador (mainland + Galápagos Islands).
 */
export function isValidEcuadorCoordinate(point: Partial<LatLngPoint> | null | undefined): point is LatLngPoint {
  if (!point) return false;
  const lat = Number(point.lat);
  const lng = Number(point.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return (
    lat >= ECUADOR_GEO_BOUNDS.minLat &&
    lat <= ECUADOR_GEO_BOUNDS.maxLat &&
    lng >= ECUADOR_GEO_BOUNDS.minLng &&
    lng <= ECUADOR_GEO_BOUNDS.maxLng
  );
}

/**
 * Filters a coordinate array keeping only valid Ecuador coordinates and removing exact duplicates.
 */
export function sanitizeEcuadorWaypoints<T extends LatLngPoint>(points: T[]): {
  valid: T[];
  rejectedCount: number;
} {
  const valid: T[] = [];
  let rejectedCount = 0;

  for (const pt of points || []) {
    if (!isValidEcuadorCoordinate(pt)) {
      rejectedCount++;
      continue;
    }
    const prev = valid[valid.length - 1];
    if (
      prev &&
      Math.abs(prev.lat - pt.lat) < 0.000005 &&
      Math.abs(prev.lng - pt.lng) < 0.000005
    ) {
      continue;
    }
    valid.push({ ...pt, lat: Number(pt.lat), lng: Number(pt.lng) });
  }

  return { valid, rejectedCount };
}

/**
 * Decodes a Google Encoded Polyline string (precision 1e-5) into LatLngPoint[].
 */
export function decodeGoogleEncodedPolyline(encoded: string): LatLngPoint[] {
  if (!encoded || typeof encoded !== 'string') return [];

  const points: LatLngPoint[] = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let shift = 0;
    let result = 0;
    let byte: number;

    do {
      if (index >= len) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;

    do {
      if (index >= len) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    points.push({
      lat: Number((lat / 1e5).toFixed(6)),
      lng: Number((lng / 1e5).toFixed(6)),
    });
  }

  return points;
}

/**
 * Splits a list of stops into chained chunks respecting the 25-waypoint limit
 * (origin + max 23 intermediates + destination) with exact overlap between chunk N and chunk N+1.
 */
export function chunkWaypointsForRoutesApi(
  waypoints: LatLngPoint[],
  maxPerRequest: number = MAX_ROUTES_API_WAYPOINTS
): RoutesApiChunk[] {
  const { valid } = sanitizeEcuadorWaypoints(waypoints);
  if (valid.length < 2) return [];

  const cap = Math.max(2, Math.min(MAX_ROUTES_API_WAYPOINTS, maxPerRequest));
  const chunks: RoutesApiChunk[] = [];
  let startIdx = 0;
  let chunkIndex = 0;

  while (startIdx < valid.length - 1) {
    const endIdx = Math.min(startIdx + cap - 1, valid.length - 1);
    const slice = valid.slice(startIdx, endIdx + 1);

    chunks.push({
      chunkIndex,
      origin: slice[0],
      intermediates: slice.slice(1, -1),
      destination: slice[slice.length - 1],
    });

    if (endIdx >= valid.length - 1) break;
    // Overlap last point of chunk N as first point of chunk N+1
    startIdx = endIdx;
    chunkIndex++;
  }

  return chunks;
}

/**
 * Splits raw GPS breadcrumbs into overlapping batches of max 100 points for Roads API snapToRoads.
 */
export function chunkBreadcrumbsForSnapToRoads<T extends LatLngPoint>(
  points: T[],
  maxPerBatch: number = MAX_SNAP_TO_ROADS_POINTS
): T[][] {
  const { valid } = sanitizeEcuadorWaypoints(points);
  if (valid.length < 2) return [];

  const cap = Math.max(2, Math.min(MAX_SNAP_TO_ROADS_POINTS, maxPerBatch));
  const batches: T[][] = [];
  let startIdx = 0;

  while (startIdx < valid.length - 1) {
    const endIdx = Math.min(startIdx + cap - 1, valid.length - 1);
    batches.push(valid.slice(startIdx, endIdx + 1));
    if (endIdx >= valid.length - 1) break;
    // Overlap last point of batch N as first point of batch N+1
    startIdx = endIdx;
  }

  return batches;
}

/**
 * Segments raw field GPS breadcrumbs into:
 * 1. Normal on-road clusters (<= 250 m between consecutive points) -> Roads API snapToRoads
 * 2. Signal-gap bridges (> 250 m with realistic speed <= 140 km/h) -> Routes API computeRoutes
 * 3. Anomalous GPS anti-spoofing jumps (> 140 km/h or impossible teleportation) -> red dashed ALERTA GPS segment
 */
export function segmentRawGpsBreadcrumbs(
  rawPoints: TimestampedGpsPoint[],
  options?: {
    gapThresholdMeters?: number;
    maxRealisticSpeedKmh?: number;
  }
): {
  timeline: BreadcrumbTimelineSegment[];
  anomalousSegments: AnomalousGpsSegment[];
  gapSegments: SignalGapBridgeSegment[];
} {
  const gapThresholdMeters = options?.gapThresholdMeters ?? GPS_SIGNAL_GAP_METERS;
  const maxRealisticSpeedKmh = options?.maxRealisticSpeedKmh ?? GPS_SPOOFING_SPEED_KMH;

  const { valid } = sanitizeEcuadorWaypoints(rawPoints);
  if (valid.length < 2) {
    return { timeline: [], anomalousSegments: [], gapSegments: [] };
  }

  const timeline: BreadcrumbTimelineSegment[] = [];
  const anomalousSegments: AnomalousGpsSegment[] = [];
  const gapSegments: SignalGapBridgeSegment[] = [];

  let currentCluster: TimestampedGpsPoint[] = [valid[0]];

  const flushCluster = () => {
    if (currentCluster.length >= 2) {
      timeline.push({ kind: 'SNAP_CLUSTER', points: currentCluster });
    }
    currentCluster = [];
  };

  for (let i = 1; i < valid.length; i++) {
    const prev = valid[i - 1];
    const curr = valid[i];
    const distMeters = calculateDistanceMeters(prev.lat, prev.lng, curr.lat, curr.lng);

    const hasTimestamps =
      typeof prev.epochMs === 'number' &&
      typeof curr.epochMs === 'number' &&
      curr.epochMs > prev.epochMs;
    const elapsedSeconds = hasTimestamps ? Math.max(1, (curr.epochMs! - prev.epochMs!) / 1000) : 0;
    const impliedSpeedKmh =
      elapsedSeconds > 0
        ? (distMeters / 1000) / (elapsedSeconds / 3600)
        : typeof curr.speedKmh === 'number'
        ? curr.speedKmh
        : 0;

    // Anti-spoofing detection: > 140 km/h (over at least 120m to avoid tiny GPS jitter false positives)
    // OR impossible teleportation (> 2500m in <= 20s)
    const isTeleportation = hasTimestamps && distMeters > 2500 && elapsedSeconds <= 20;
    const isExcessiveSpeed =
      distMeters >= 120 && impliedSpeedKmh > maxRealisticSpeedKmh;

    if (isTeleportation || isExcessiveSpeed) {
      flushCluster();
      const anomaly: AnomalousGpsSegment = {
        id: `gps-anomaly-${i}-${Math.round(distMeters)}`,
        from: { lat: prev.lat, lng: prev.lng },
        to: { lat: curr.lat, lng: curr.lng },
        distanceMeters: Math.round(distMeters),
        elapsedSeconds: Math.round(elapsedSeconds),
        impliedSpeedKmh: Math.round(impliedSpeedKmh),
        reason: isTeleportation ? 'TELEPORTATION_JUMP' : 'SPEED_EXCEEDS_140_KMH',
        alertMessage: isTeleportation
          ? `ALERTA GPS: Teletransporte detectado (${(distMeters / 1000).toFixed(2)} km en ${Math.round(elapsedSeconds)} s).`
          : `ALERTA GPS: Velocidad anómala de ${Math.round(impliedSpeedKmh)} km/h (> ${maxRealisticSpeedKmh} km/h).`,
      };
      anomalousSegments.push(anomaly);
      timeline.push({ kind: 'ANOMALOUS_SPOOFING', segment: anomaly });
      currentCluster = [curr];
      continue;
    }

    // Signal gap (> 250 m at realistic speed) -> bridge with Routes API instead of straight line
    if (distMeters > gapThresholdMeters) {
      flushCluster();
      const gap: SignalGapBridgeSegment = {
        from: { lat: prev.lat, lng: prev.lng },
        to: { lat: curr.lat, lng: curr.lng },
        distanceMeters: Math.round(distMeters),
      };
      gapSegments.push(gap);
      timeline.push({ kind: 'SIGNAL_GAP_BRIDGE', segment: gap });
      currentCluster = [curr];
      continue;
    }

    if (currentCluster.length === 0) {
      currentCluster.push(prev);
    }
    currentCluster.push(curr);
  }

  flushCluster();
  return { timeline, anomalousSegments, gapSegments };
}

/**
 * Sums exact road path length in meters along a sequence of snapped/routed road vertices.
 */
export function computeSnappedRoadPathDistanceMeters(roadPath: LatLngPoint[]): number {
  if (!roadPath || roadPath.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < roadPath.length; i++) {
    total += calculateDistanceMeters(
      roadPath[i - 1].lat,
      roadPath[i - 1].lng,
      roadPath[i].lat,
      roadPath[i].lng
    );
  }
  return Math.round(total);
}

/**
 * Computes the exact marker position and vertex-to-vertex heading strictly on a snapped road polyline.
 */
export function resolveOnRoadVertexState(
  roadPath: LatLngPoint[],
  vertexIndex: number
): { position: LatLngPoint; heading: number } | null {
  if (!roadPath || roadPath.length === 0) return null;
  const clampedIdx = Math.max(0, Math.min(roadPath.length - 1, Math.floor(vertexIndex)));
  const current = roadPath[clampedIdx];
  if (roadPath.length === 1) {
    return { position: current, heading: 0 };
  }

  const nextIdx = clampedIdx < roadPath.length - 1 ? clampedIdx + 1 : clampedIdx;
  const prevIdx = clampedIdx < roadPath.length - 1 ? clampedIdx : clampedIdx - 1;
  const heading = calculateBearingDegrees(
    roadPath[prevIdx].lat,
    roadPath[prevIdx].lng,
    roadPath[nextIdx].lat,
    roadPath[nextIdx].lng
  );
  return { position: current, heading };
}

/**
 * Snaps an arbitrary GPS coordinate to the closest vertex on the active road polyline
 * (keeping the live executive marker locked to the real street geometry).
 */
export function projectPointOntoRoadVertices(
  point: LatLngPoint,
  roadPath: LatLngPoint[]
): { position: LatLngPoint; vertexIndex: number; heading: number; distanceToRoadMeters: number } | null {
  if (!roadPath || roadPath.length === 0) return null;
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i < roadPath.length; i++) {
    const d = calculateDistanceMeters(point.lat, point.lng, roadPath[i].lat, roadPath[i].lng);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }

  const state = resolveOnRoadVertexState(roadPath, bestIdx);
  if (!state) return null;
  return {
    position: state.position,
    vertexIndex: bestIdx,
    heading: state.heading,
    distanceToRoadMeters: Math.round(bestDist),
  };
}

/**
 * Quota-saving throttle gate for live `snapToRoads` calls:
 * triggers ONLY when >= 30–60s have elapsed OR >= 150m have been traveled since last snap.
 */
export function shouldTriggerLiveSnapToRoads(params: {
  lastSnapEpochMs: number;
  nowEpochMs: number;
  accumulatedDistanceMeters: number;
  minIntervalMs?: number;
  minDistanceMeters?: number;
}): boolean {
  const minInterval = params.minIntervalMs ?? LIVE_SNAP_MIN_INTERVAL_MS;
  const minDistance = params.minDistanceMeters ?? LIVE_SNAP_MIN_DISTANCE_METERS;

  if (params.lastSnapEpochMs <= 0) return true;
  const elapsed = params.nowEpochMs - params.lastSnapEpochMs;
  return elapsed >= minInterval || params.accumulatedDistanceMeters >= minDistance;
}

/**
 * Builds a deterministic cache key for a waypoint sequence rounded to 5 decimals (~1.1m precision)
 * so toggling map layers, traffic, zoom, or center never repeats Google Maps API requests.
 */
export function buildRouteCacheKey(
  waypoints: LatLngPoint[],
  mode: 'ROUTES_V2' | 'SNAP_TO_ROADS' | 'GEOCODE' = 'ROUTES_V2'
): string {
  const serialized = waypoints
    .map((p) => `${Number(p.lat).toFixed(5)},${Number(p.lng).toFixed(5)}`)
    .join(';');
  return `geolatina_gmp_v2_${mode}_${serialized}`;
}

/**
 * In-memory Map + sessionStorage cache for route polylines and reverse-geocoded addresses.
 */
export class RouteGeometryCache<T> {
  private memory = new Map<string, T>();
  private readonly maxEntries: number;
  private readonly storagePrefix: string;

  constructor(storagePrefix: string = 'geolatina_gmp_cache_', maxEntries: number = 120) {
    this.storagePrefix = storagePrefix;
    this.maxEntries = maxEntries;
  }

  get(key: string): T | null {
    if (this.memory.has(key)) {
      return this.memory.get(key) ?? null;
    }
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const raw = window.sessionStorage.getItem(`${this.storagePrefix}${key}`);
        if (raw) {
          const parsed = JSON.parse(raw) as T;
          this.memory.set(key, parsed);
          return parsed;
        }
      }
    } catch {
      // Ignore sessionStorage SecurityError or parse errors
    }
    return null;
  }

  set(key: string, value: T): void {
    if (this.memory.size >= this.maxEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey !== undefined) {
        this.memory.delete(oldestKey);
      }
    }
    this.memory.set(key, value);

    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(`${this.storagePrefix}${key}`, JSON.stringify(value));
      }
    } catch {
      // Ignore sessionStorage SecurityError or quota exceeded errors
    }
  }

  clear(): void {
    this.memory.clear();
  }

  size(): number {
    return this.memory.size;
  }
}

/**
 * Maps raw Google Maps Platform API error codes into clear Spanish diagnostic objects
 * naming the exact API to enable in GOOGLE_MAPS_PLATFORM_KEY (never silently swallowed).
 */
export function classifyGoogleMapsApiError(
  apiName: GoogleMapsRoutingDiagnosticError['apiName'],
  rawCode: string,
  rawMessage: string
): GoogleMapsRoutingDiagnosticError {
  const upperCode = (rawCode || 'UNKNOWN_ERROR').toUpperCase();
  const msg = rawMessage || '';
  const combined = `${upperCode} ${msg}`;

  let code = upperCode;
  let userTitle = `Error en ${apiName} (${code})`;
  let userAction = `Verifique que ${apiName} esté habilitada y sin restricciones incompatibles en GOOGLE_MAPS_PLATFORM_KEY.`;

  if (/MISSING_API_KEY/i.test(combined)) {
    code = 'MISSING_API_KEY';
    userTitle = 'Llave GOOGLE_MAPS_PLATFORM_KEY no configurada';
    userAction =
      'Configure GOOGLE_MAPS_PLATFORM_KEY en el servidor o en Conexiones TIC para habilitar el trazado vial exacto.';
  } else if (/API_NOT_ACTIVATED|SERVICE_DISABLED|NOT_ACTIVATED|HAS NOT BEEN USED/i.test(combined)) {
    code = 'API_NOT_ACTIVATED';
    userTitle = `${apiName} no está activada en Google Cloud`;
    userAction = `Habilite "${apiName}" en Google Cloud Console para el proyecto asociado a GOOGLE_MAPS_PLATFORM_KEY.`;
  } else if (/BILLING_NOT_ENABLED|BILLINGNOTENABLED|ENABLE BILLING/i.test(combined)) {
    code = 'BILLING_NOT_ENABLED';
    userTitle = `Facturación requerida para ${apiName}`;
    userAction = `Vincule una cuenta de facturación activa en Google Cloud Console para usar ${apiName} con GOOGLE_MAPS_PLATFORM_KEY.`;
  } else if (/REQUEST_DENIED|PERMISSION_DENIED|API_KEY_INVALID|NOT VALID/i.test(combined)) {
    code = 'REQUEST_DENIED';
    userTitle = `Acceso denegado (REQUEST_DENIED) en ${apiName}`;
    userAction = `Revise los permisos, restricciones de API y clave GOOGLE_MAPS_PLATFORM_KEY para habilitar ${apiName}.`;
  } else if (/OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED|429|RATE_LIMIT/i.test(combined)) {
    code = 'OVER_QUERY_LIMIT';
    userTitle = `Límite de cuota alcanzado (OVER_QUERY_LIMIT) en ${apiName}`;
    userAction = `Se excedió la cuota temporal de ${apiName}. Los trazados previos continúan en caché; espere o amplíe la cuota en Google Cloud.`;
  } else if (/ZERO_RESULTS|NOT_FOUND/i.test(combined)) {
    code = 'ZERO_RESULTS';
    userTitle = `Sin ruta vehicular conectada (ZERO_RESULTS)`;
    userAction = `Google ${apiName} no encontró calles conectadas entre las coordenadas enviadas en Ecuador. Verifique los puntos GPS del ejecutivo.`;
  } else if (/INVALID_COORDINATES/i.test(combined)) {
    code = 'INVALID_COORDINATES';
    userTitle = 'Coordenadas fuera de Ecuador';
    userAction =
      'Se detectaron coordenadas inválidas o fuera de los límites geográficos de Ecuador (lat [-5.1, 1.5], lng [-92.0, -75.1]).';
  }

  return {
    code,
    apiName,
    rawMessage: msg || code,
    userTitle,
    userAction,
    timestamp: new Date().toISOString(),
  };
}
