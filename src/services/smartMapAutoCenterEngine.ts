/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor puro de Auto-Centrado Inteligente del Mapa (GEOLATINA)
 * - Recolecta todos los puntos activos del recorrido de un ejecutivo
 *   (historial de ruta, visitas/tachuelas, breadcrumbs en vivo, vértices viales y posición actual).
 * - Calcula el encuadre óptimo (LatLngBounds + padding responsivo + límite inteligente de zoom)
 *   para visualizar todo el recorrido sin intervención manual.
 * - Detecta gestos manuales del usuario fuera de la ventana de animación programática
 *   para ceder el control sin pelear contra el pan/zoom manual.
 */

import { LatLngPoint } from '../types';
import { isValidEcuadorCoordinate } from './ecuadorRoadRoutingEngine';
import { calculateDistanceMeters } from './liveTrajectoryTracker';

export interface SmartAutoCenterBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface SmartAutoCenterPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CollectActiveRoutePointsInput {
  routeHistory?: ReadonlyArray<{ lat: number; lng: number }>;
  visits?: ReadonlyArray<{ lat: number; lng: number; status?: string }>;
  liveTrajectoryNodes?: ReadonlyArray<{ lat: number; lng: number }>;
  detailedRoadSteps?: ReadonlyArray<{ lat: number; lng: number }>;
  activeLivePosition?: LatLngPoint | null;
}

export interface CollectedActiveRoutePoints {
  /** Puntos clave del ejecutivo (inicio/paradas/visitas/breadcrumbs/posición actual), deduplicados */
  keyRoutePoints: LatLngPoint[];
  /** Todos los puntos usados para el cálculo exacto del bounding box (incluye extremos viales) */
  framedPoints: LatLngPoint[];
}

export interface SmartAutoCenterPlanOptions {
  isFullscreen?: boolean;
  viewportWidth?: number;
}

export interface SmartAutoCenterPlan {
  mode: 'FIT_BOUNDS' | 'CENTER_POINT' | 'EMPTY';
  /** Cantidad de puntos de ruta activos del ejecutivo (paradas, visitas, nodos en vivo y posición actual) */
  pointsCount: number;
  /** Cantidad total de vértices contemplados para el bounding box */
  framedVerticesCount: number;
  /** Extensión diagonal aproximada del recorrido en metros */
  spanMeters: number;
  bounds?: SmartAutoCenterBounds;
  center?: LatLngPoint;
  targetZoom?: number;
  maxZoomAfterFit: number;
  padding: SmartAutoCenterPadding;
  /** Firma determinística del encuadre para evitar re-encuadres innecesarios */
  signature: string;
}

export const SINGLE_CLUSTER_THRESHOLD_METERS = 45;
export const DEFAULT_SINGLE_POINT_ZOOM = 16;
export const DEFAULT_MAX_FIT_ZOOM = 17;
export const SHORT_ROUTE_MAX_FIT_ZOOM = 16;
export const DEFAULT_PROGRAMMATIC_COOLDOWN_MS = 750;

function coordinateKey(pt: LatLngPoint): string {
  return `${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}`;
}

function appendUniqueValidPoint(
  target: LatLngPoint[],
  seen: Set<string>,
  candidate?: { lat: number; lng: number } | null
): void {
  if (!candidate || !isValidEcuadorCoordinate(candidate)) return;
  const pt: LatLngPoint = { lat: candidate.lat, lng: candidate.lng };
  const key = coordinateKey(pt);
  if (!seen.has(key)) {
    seen.add(key);
    target.push(pt);
  }
}

/**
 * Muestrea vértices de la geometría vial preservando siempre los 4 extremos cardinales
 * (Norte, Sur, Este, Oeste) y los extremos inicial/final, manteniendo el cálculo veloz
 * sin recortar curvas pronunciadas de las vías.
 */
function sampleRoadVerticesPreservingExtremes(
  steps: ReadonlyArray<{ lat: number; lng: number }>,
  maxSamples: number = 48
): LatLngPoint[] {
  const valid: LatLngPoint[] = [];
  for (const s of steps) {
    if (isValidEcuadorCoordinate(s)) {
      valid.push({ lat: s.lat, lng: s.lng });
    }
  }
  if (valid.length <= maxSamples) return valid;

  let northIdx = 0;
  let southIdx = 0;
  let eastIdx = 0;
  let westIdx = 0;

  for (let i = 1; i < valid.length; i++) {
    const p = valid[i];
    if (p.lat > valid[northIdx].lat) northIdx = i;
    if (p.lat < valid[southIdx].lat) southIdx = i;
    if (p.lng > valid[eastIdx].lng) eastIdx = i;
    if (p.lng < valid[westIdx].lng) westIdx = i;
  }

  const chosenIndices = new Set<number>([
    0,
    valid.length - 1,
    northIdx,
    southIdx,
    eastIdx,
    westIdx,
  ]);

  const stride = Math.max(1, Math.floor(valid.length / maxSamples));
  for (let i = 0; i < valid.length; i += stride) {
    chosenIndices.add(i);
  }

  return Array.from(chosenIndices)
    .sort((a, b) => a - b)
    .map((idx) => valid[idx]);
}

/**
 * Recolecta todos los puntos activos de la ruta de un ejecutivo filtrando coordenadas inválidas
 * o fuera del territorio ecuatoriano.
 */
export function collectActiveExecutiveRoutePoints(
  input: CollectActiveRoutePointsInput
): CollectedActiveRoutePoints {
  const keyRoutePoints: LatLngPoint[] = [];
  const keySeen = new Set<string>();

  if (input.routeHistory) {
    for (const pt of input.routeHistory) {
      appendUniqueValidPoint(keyRoutePoints, keySeen, pt);
    }
  }

  if (input.visits) {
    for (const visit of input.visits) {
      appendUniqueValidPoint(keyRoutePoints, keySeen, visit);
    }
  }

  if (input.liveTrajectoryNodes) {
    for (const node of input.liveTrajectoryNodes) {
      appendUniqueValidPoint(keyRoutePoints, keySeen, node);
    }
  }

  appendUniqueValidPoint(keyRoutePoints, keySeen, input.activeLivePosition);

  const framedPoints: LatLngPoint[] = [...keyRoutePoints];
  const framedSeen = new Set<string>(keySeen);

  if (input.detailedRoadSteps && input.detailedRoadSteps.length > 0) {
    const sampledRoad = sampleRoadVerticesPreservingExtremes(input.detailedRoadSteps);
    for (const step of sampledRoad) {
      appendUniqueValidPoint(framedPoints, framedSeen, step);
    }
  }

  return {
    keyRoutePoints,
    framedPoints,
  };
}

/**
 * Calcula padding inteligente para dejar despejada la barra superior y la leyenda inferior del mapa.
 */
export function computeSmartAutoCenterPadding(
  options: SmartAutoCenterPlanOptions = {}
): SmartAutoCenterPadding {
  const viewportWidth = options.viewportWidth ?? 1280;
  if (viewportWidth < 640) {
    return { top: 44, right: 28, bottom: 58, left: 28 };
  }
  if (options.isFullscreen) {
    return { top: 64, right: 56, bottom: 84, left: 56 };
  }
  return { top: 52, right: 44, bottom: 72, left: 44 };
}

/**
 * Genera el plan determinístico de cámara (`FIT_BOUNDS`, `CENTER_POINT` o `EMPTY`)
 * para encuadrar automáticamente todos los puntos activos del ejecutivo.
 */
export function computeSmartAutoCenterPlan(
  collected: CollectedActiveRoutePoints,
  options: SmartAutoCenterPlanOptions = {}
): SmartAutoCenterPlan {
  const padding = computeSmartAutoCenterPadding(options);
  const { keyRoutePoints, framedPoints } = collected;

  if (framedPoints.length === 0) {
    return {
      mode: 'EMPTY',
      pointsCount: 0,
      framedVerticesCount: 0,
      spanMeters: 0,
      maxZoomAfterFit: DEFAULT_SINGLE_POINT_ZOOM,
      padding,
      signature: 'EMPTY',
    };
  }

  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;

  for (const pt of framedPoints) {
    if (pt.lat > north) north = pt.lat;
    if (pt.lat < south) south = pt.lat;
    if (pt.lng > east) east = pt.lng;
    if (pt.lng < west) west = pt.lng;
  }

  const center: LatLngPoint = {
    lat: (north + south) / 2,
    lng: (east + west) / 2,
  };

  const spanMeters = Math.round(calculateDistanceMeters(south, west, north, east));
  const pointsCount = keyRoutePoints.length > 0 ? keyRoutePoints.length : framedPoints.length;

  if (framedPoints.length === 1 || spanMeters < SINGLE_CLUSTER_THRESHOLD_METERS) {
    return {
      mode: 'CENTER_POINT',
      pointsCount,
      framedVerticesCount: framedPoints.length,
      spanMeters,
      bounds: { north, south, east, west },
      center,
      targetZoom: DEFAULT_SINGLE_POINT_ZOOM,
      maxZoomAfterFit: DEFAULT_SINGLE_POINT_ZOOM,
      padding,
      signature: `CENTER|${center.lat.toFixed(4)},${center.lng.toFixed(4)}`,
    };
  }

  const maxZoomAfterFit =
    spanMeters < 250 ? SHORT_ROUTE_MAX_FIT_ZOOM : DEFAULT_MAX_FIT_ZOOM;

  return {
    mode: 'FIT_BOUNDS',
    pointsCount,
    framedVerticesCount: framedPoints.length,
    spanMeters,
    bounds: { north, south, east, west },
    center,
    maxZoomAfterFit,
    padding,
    signature: `FIT|${north.toFixed(4)},${south.toFixed(4)},${east.toFixed(4)},${west.toFixed(4)}`,
  };
}

/**
 * Determina si una interacción de zoom/arrastre debe pausar el modo de Auto-centrado inteligente.
 * Ignora eventos disparados dentro de la ventana de animación programática (`fitBounds` / `panTo`).
 */
export function shouldPauseSmartAutoCenterOnUserGesture(params: {
  isSmartAutoCenterEnabled: boolean;
  lastProgrammaticMoveAtMs: number;
  nowMs: number;
  cooldownMs?: number;
}): boolean {
  if (!params.isSmartAutoCenterEnabled) return false;
  const cooldown = params.cooldownMs ?? DEFAULT_PROGRAMMATIC_COOLDOWN_MS;
  return params.nowMs - params.lastProgrammaticMoveAtMs >= cooldown;
}
