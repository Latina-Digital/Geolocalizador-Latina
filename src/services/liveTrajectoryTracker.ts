/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de Rastreo Continuo del Usuario Conectado (`LiveTrajectoryTracker`)
 * - Consume el Hub Único de Geolocalización (`SharedGeolocationHub`) en lugar de abrir su propio
 *   `navigator.geolocation.watchPosition`, evitando doble consumo de GPS y puntos duplicados.
 * - Gestión de `navigator.wakeLock.request('screen')` con reintento automático en `visibilitychange`.
 * - Filtro inteligente de distancia mínima de 8 metros para evitar ruido GPS cuando está estacionado.
 * - Detección de paradas no registradas mayores a 5 minutos (`⏸️ Parada detectada: X min`).
 * - Persistencia dual en `localStorage` (`geolatina_live_trajectory`) e `IndexedDB` (`GeoLatinaTrajectoryDB`)
 *   y sincronización continua con `LatinaWebApi`.
 */

import { ClientVisit, LatLngPoint } from '../types';
import {
  DEFAULT_MAX_GPS_ACCURACY_METERS,
  SharedGeolocationHub,
  SharedGeolocationSample,
  sharedGeolocationHub,
} from './sharedGeolocationHub';
import { formatEcuadorLocalIso, formatEcuadorTimeHHMMSS } from '../utils/ecuadorTime';

export const LIVE_TRAJECTORY_STORAGE_KEY = 'geolatina_live_trajectory';
export const MIN_TRAJECTORY_STEP_METERS = 8;
export const UNREGISTERED_STOP_THRESHOLD_MINUTES = 5;

const IDB_DATABASE_NAME = 'GeoLatinaTrajectoryDB';
const IDB_STORE_NAME = 'live_trajectories';

export interface LiveTrajectoryNode {
  id: string;
  userId: string;
  userName: string;
  lat: number;
  lng: number;
  timestamp: string; // HH:mm:ss exacto
  isoTimestamp: string; // ISO-8601
  epochMs: number;
  speedKmh: number;
  heading: number; // 0 - 360 grados
  accuracy: number; // metros
  battery: number | null; // % real (0 - 100) o null si el dispositivo no lo expone (ej. iOS Safari)
  isCharging?: boolean | null;
  deviceType?: string | null;
  tipoRed?: string | null;
  detalleRed?: string | null;
  cumulativeDistanceKm?: number;
  streetName: string;
  stoppedMinutes?: number;
  isClientStop?: boolean;
  isUnregisteredStop?: boolean;
  matchedVisitName?: string;
  isCheckpoint?: boolean;
}

export interface TrajectoryVitalSummary {
  totalDistanceKm: number;
  movingMinutes: number;
  stoppedMinutes: number;
  pointsCount: number;
  currentSpeedKmh: number;
  currentHeading: number;
  isTrackingLive: boolean;
  wakeLockActive: boolean;
  unregisteredStopsCount: number;
}

/**
 * Calcula la distancia geodésica exacta en metros entre dos coordenadas GPS (Fórmula de Haversine).
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000; // Radio terrestre en metros
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Calcula el rumbo o dirección de giro en grados (0° - 360°) entre dos coordenadas consecutivas.
 */
export function calculateBearingDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaLambda = ((lng2 - lng1) * Math.PI) / 180;

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
  const theta = Math.atan2(y, x);
  return Math.round(((theta * 180) / Math.PI + 360) % 360);
}

/**
 * Calcula la velocidad real en km/h a partir de la velocidad nativa del sensor GPS (m/s)
 * o mediante el diferencial de distancia y tiempo entre dos nodos consecutivos.
 */
export function calculateNodeSpeedKmh(
  nativeSpeedMetersPerSec: number | null | undefined,
  distanceMeters: number,
  elapsedSeconds: number
): number {
  if (
    typeof nativeSpeedMetersPerSec === 'number' &&
    Number.isFinite(nativeSpeedMetersPerSec) &&
    nativeSpeedMetersPerSec >= 0
  ) {
    return Number((nativeSpeedMetersPerSec * 3.6).toFixed(1));
  }
  if (elapsedSeconds <= 0 || distanceMeters < MIN_TRAJECTORY_STEP_METERS) {
    return 0;
  }
  const computedKmh = (distanceMeters / elapsedSeconds) * 3.6;
  return Number(Math.min(130, Math.max(0, computedKmh)).toFixed(1));
}

/**
 * Filtro inteligente de distancia mínima (8 metros) para evitar ruido GPS cuando el ejecutivo está estacionado.
 */
export function shouldRecordTrajectoryStep(
  previousNode: Pick<LiveTrajectoryNode, 'lat' | 'lng'> | null | undefined,
  candidateLat: number,
  candidateLng: number,
  minDistanceMeters: number = MIN_TRAJECTORY_STEP_METERS
): { shouldRecord: boolean; distanceMeters: number } {
  if (!previousNode) {
    return { shouldRecord: true, distanceMeters: 0 };
  }
  const distanceMeters = calculateDistanceMeters(
    previousNode.lat,
    previousNode.lng,
    candidateLat,
    candidateLng
  );
  return {
    shouldRecord: distanceMeters >= minDistanceMeters,
    distanceMeters,
  };
}

/**
 * Determina si una detención mayor a 5 minutos en un punto de la calle corresponde
 * a una parada no registrada como visita comercial (`⏸️ Parada detectada: X min`).
 */
export function evaluateUnregisteredStopAtPoint(
  lat: number,
  lng: number,
  stoppedMinutes: number,
  visits: ClientVisit[] = [],
  thresholdMinutes: number = UNREGISTERED_STOP_THRESHOLD_MINUTES
): { isUnregisteredStop: boolean; stoppedMinutes: number } {
  const cleanMinutes = Math.round(stoppedMinutes || 0);
  if (cleanMinutes <= thresholdMinutes) {
    return { isUnregisteredStop: false, stoppedMinutes: cleanMinutes };
  }

  // Verificar si está dentro de 120 metros de alguna visita registrada
  const isNearRegisteredVisit = visits.some((v) => {
    const dist = calculateDistanceMeters(lat, lng, v.lat, v.lng);
    return dist <= 120 && (v.status === 'completada' || v.status === 'en_visita');
  });

  return {
    isUnregisteredStop: !isNearRegisteredVisit,
    stoppedMinutes: cleanMinutes,
  };
}

/**
 * Formatea una fecha u hora en formato exacto `HH:mm:ss` en zona horaria de Ecuador (`America/Guayaquil`).
 */
export function formatExactTimeHHMMSS(dateOrIso?: Date | string | number): string {
  return formatEcuadorTimeHHMMSS(dateOrIso ?? new Date(), '08:00:00');
}

/**
 * Guarda el historial de trayecto en `IndexedDB` para resiliencia ante recargas o pérdida de señal.
 */
function saveTrajectoryToIndexedDB(
  userId: string,
  nodes: LiveTrajectoryNode[]
): void {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  try {
    const request = window.indexedDB.open(IDB_DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME, { keyPath: 'userId' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      store.put({
        userId,
        updatedAt: Date.now(),
        nodes,
      });
    };
  } catch {
    // Fallback silencioso a localStorage
  }
}

/**
 * Carga desde `localStorage` (`geolatina_live_trajectory`) los nodos del trayecto diario por ejecutivo.
 */
export function loadLiveTrajectoryFromStorage(userId: string): LiveTrajectoryNode[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(LIVE_TRAJECTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((n: LiveTrajectoryNode) => !userId || n.userId === userId);
    }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed[userId])) {
      return parsed[userId];
    }
  } catch {
    // Ignore SecurityError or parse error
  }
  return [];
}

/**
 * Persiste el arreglo continuo de puntos del trayecto en `localStorage` (`geolatina_live_trajectory`)
 * e `IndexedDB`.
 */
export function saveLiveTrajectoryToStorage(
  userId: string,
  nodes: LiveTrajectoryNode[]
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(LIVE_TRAJECTORY_STORAGE_KEY);
    let storeMap: Record<string, LiveTrajectoryNode[]> = {};
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        storeMap = parsed;
      }
    }
    storeMap[userId] = nodes.slice(-600); // Conservar hasta 600 puntos detallados por jornada
    window.localStorage.setItem(LIVE_TRAJECTORY_STORAGE_KEY, JSON.stringify(storeMap));
    saveTrajectoryToIndexedDB(userId, storeMap[userId]);
  } catch {
    // Ignore SecurityError or quota errors
  }
}

/**
 * Calcula las métricas en vivo del trayecto (distancia vial total en km, minutos en movimiento vs. detenido,
 * paradas no registradas y velocidad actual).
 */
export function computeTrajectoryVitalMetrics(
  nodes: LiveTrajectoryNode[],
  streetPathPoints: LatLngPoint[] = []
): {
  totalDistanceKm: number;
  movingMinutes: number;
  stoppedMinutes: number;
  unregisteredStopsCount: number;
} {
  let distanceMeters = 0;
  const pathForLength = streetPathPoints.length >= 2 ? streetPathPoints : nodes;

  for (let i = 1; i < pathForLength.length; i++) {
    distanceMeters += calculateDistanceMeters(
      pathForLength[i - 1].lat,
      pathForLength[i - 1].lng,
      pathForLength[i].lat,
      pathForLength[i].lng
    );
  }

  let movingMinutes = 0;
  let stoppedMinutes = 0;
  let unregisteredStopsCount = 0;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.isUnregisteredStop) {
      unregisteredStopsCount++;
    }
    if (node.stoppedMinutes && node.stoppedMinutes > 0) {
      stoppedMinutes += node.stoppedMinutes;
    }

    if (i > 0) {
      const deltaMin = Math.max(
        0,
        Math.min(45, Math.round((node.epochMs - nodes[i - 1].epochMs) / 60000))
      );
      if (node.speedKmh > 3) {
        movingMinutes += Math.max(1, deltaMin || 2);
      } else if (!node.stoppedMinutes) {
        stoppedMinutes += Math.max(1, deltaMin || 1);
      }
    }
  }

  return {
    totalDistanceKm: Number((distanceMeters / 1000).toFixed(2)),
    movingMinutes,
    stoppedMinutes,
    unregisteredStopsCount,
  };
}

export interface HudCircularChartSlice {
  id: string;
  name: string;
  shortLabel: string;
  value: number;
  percentage: number;
  unit: string;
  color: string;
  detail: string;
}

export interface HudDetailedTrajectoryStats {
  averageSpeedKmh: number;
  movingAverageSpeedKmh: number;
  maxSpeedKmh: number;
  movingMinutes: number;
  stoppedMinutes: number;
  commercialVisitStoppedMinutes: number;
  unregisteredStoppedMinutes: number;
  movingPercentage: number;
  stoppedPercentage: number;
  averageGpsAccuracyMeters: number;
  bestGpsAccuracyMeters: number;
  gpsQualityLabel: 'ÓPTIMA (≤5m)' | 'BUENA (≤10m)' | 'MODERADA (>10m)';
  motionDistributionSlices: HudCircularChartSlice[];
  speedDistributionSlices: HudCircularChartSlice[];
  gpsAccuracyDistributionSlices: HudCircularChartSlice[];
}

/**
 * Calcula las estadísticas detalladas del HUD de Control Vial en Vivo para el gráfico circular Recharts:
 * 1) Distribución de Velocidad Promedio (km/h y tramos viales)
 * 2) Tiempo Total en Movimiento vs. Tiempo Detenido (Visita comercial vs. Parada en vía)
 * 3) Precisión Promedio del GPS (±metros y distribución de calidad satelital)
 */
export function computeHudDetailedStatsDistribution(
  nodes: LiveTrajectoryNode[],
  movingMinutesInput?: number,
  stoppedMinutesInput?: number
): HudDetailedTrajectoryStats {
  const safeNodes = Array.isArray(nodes) ? nodes : [];
  const totalNodes = safeNodes.length;

  // Cuando el usuario no tiene puntos GPS registrados para la fecha, devolver ceros reales (cero datos inventados)
  if (totalNodes === 0) {
    return {
      averageSpeedKmh: 0,
      movingAverageSpeedKmh: 0,
      maxSpeedKmh: 0,
      movingMinutes: 0,
      stoppedMinutes: 0,
      commercialVisitStoppedMinutes: 0,
      unregisteredStoppedMinutes: 0,
      movingPercentage: 0,
      stoppedPercentage: 0,
      averageGpsAccuracyMeters: 0,
      bestGpsAccuracyMeters: 0,
      gpsQualityLabel: 'MODERADA (>10m)',
      motionDistributionSlices: [],
      speedDistributionSlices: [],
      gpsAccuracyDistributionSlices: [],
    };
  }

  // 1. Estadísticas reales de Velocidad
  const speeds = safeNodes.map((n) => Math.max(0, Number(n.speedKmh) || 0));
  const movingSpeeds = speeds.filter((s) => s > 3);

  const rawAvgSpeed = speeds.reduce((acc, s) => acc + s, 0) / totalNodes;
  const rawMovingAvgSpeed =
    movingSpeeds.length > 0
      ? movingSpeeds.reduce((acc, s) => acc + s, 0) / movingSpeeds.length
      : rawAvgSpeed;
  const maxSpeed = speeds.length > 0 ? Math.max(...speeds) : 0;

  const averageSpeedKmh = Number(rawAvgSpeed.toFixed(1));
  const movingAverageSpeedKmh = Number(rawMovingAvgSpeed.toFixed(1));
  const maxSpeedKmh = Number(maxSpeed.toFixed(1));

  // Rangos de distribución de velocidad
  let stationaryCount = 0;
  let urbanTrafficCount = 0;
  let fluidAvenueCount = 0;
  let fastCorridorCount = 0;

  for (const s of speeds) {
    if (s <= 5) stationaryCount++;
    else if (s <= 25) urbanTrafficCount++;
    else if (s <= 42) fluidAvenueCount++;
    else fastCorridorCount++;
  }

  const speedTotal = Math.max(
    1,
    stationaryCount + urbanTrafficCount + fluidAvenueCount + fastCorridorCount
  );

  const speedDistributionSlices: HudCircularChartSlice[] = [
    {
      id: 'speed-fluid',
      name: 'Fluido en Avenida (26-42 km/h)',
      shortLabel: 'Fluido 26-42 km/h',
      value: fluidAvenueCount,
      percentage: Math.round((fluidAvenueCount / speedTotal) * 100),
      unit: 'tramos',
      color: '#10B981', // Emerald
      detail: `${fluidAvenueCount} nodos a ritmo arterial fluido`,
    },
    {
      id: 'speed-urban',
      name: 'Tráfico Urbano (6-25 km/h)',
      shortLabel: 'Urbano 6-25 km/h',
      value: urbanTrafficCount,
      percentage: Math.round((urbanTrafficCount / speedTotal) * 100),
      unit: 'tramos',
      color: '#F59E0B', // Amber
      detail: `${urbanTrafficCount} nodos en intersección o tráfico denso`,
    },
    {
      id: 'speed-fast',
      name: 'Corredor Rápido (>42 km/h)',
      shortLabel: 'Vía Rápida >42 km/h',
      value: fastCorridorCount,
      percentage: Math.round((fastCorridorCount / speedTotal) * 100),
      unit: 'tramos',
      color: '#38BDF8', // Sky
      detail: `${fastCorridorCount} nodos en vía rápida / autopista`,
    },
    {
      id: 'speed-stop',
      name: 'Detenido / Espera (0-5 km/h)',
      shortLabel: 'Detenido 0-5 km/h',
      value: stationaryCount,
      percentage: Math.max(
        0,
        100 -
          Math.round((fluidAvenueCount / speedTotal) * 100) -
          Math.round((urbanTrafficCount / speedTotal) * 100) -
          Math.round((fastCorridorCount / speedTotal) * 100)
      ),
      unit: 'tramos',
      color: '#F97316', // Orange
      detail: `${stationaryCount} nodos con detención temporal`,
    },
  ].filter((s) => s.value > 0);

  // 2. Tiempo Real en Movimiento vs. Tiempo Detenido
  const computedVital = computeTrajectoryVitalMetrics(safeNodes);
  const movingMinutes = Math.max(0, movingMinutesInput ?? computedVital.movingMinutes);

  const unregisteredStoppedMinutes = safeNodes.reduce(
    (acc, n) => acc + (n.isUnregisteredStop && n.stoppedMinutes ? n.stoppedMinutes : 0),
    0
  );
  const rawStoppedInput = Math.max(0, stoppedMinutesInput ?? computedVital.stoppedMinutes);
  const commercialVisitStoppedMinutes = Math.max(0, rawStoppedInput - unregisteredStoppedMinutes);
  const effectiveUnregisteredMin = unregisteredStoppedMinutes;
  const stoppedMinutes = commercialVisitStoppedMinutes + effectiveUnregisteredMin;

  const totalTimeMinutes = movingMinutes + stoppedMinutes;
  const movingPercentage =
    totalTimeMinutes > 0 ? Math.round((movingMinutes / totalTimeMinutes) * 100) : 0;
  const stoppedPercentage = totalTimeMinutes > 0 ? Math.max(0, 100 - movingPercentage) : 0;

  const visitStopPct =
    totalTimeMinutes > 0 && commercialVisitStoppedMinutes > 0
      ? Math.max(1, Math.round((commercialVisitStoppedMinutes / totalTimeMinutes) * 100))
      : 0;
  const unregStopPct =
    effectiveUnregisteredMin > 0 && totalTimeMinutes > 0
      ? Math.max(1, 100 - movingPercentage - visitStopPct)
      : 0;

  const motionDistributionSlices: HudCircularChartSlice[] = [
    ...(movingMinutes > 0
      ? [
          {
            id: 'time-moving',
            name: 'Tiempo en Movimiento Vial',
            shortLabel: 'En Movimiento',
            value: movingMinutes,
            percentage: movingPercentage,
            unit: 'min',
            color: '#10B981', // Emerald
            detail: `${movingMinutes} min desplazándose en ruta (${movingAverageSpeedKmh} km/h prom.)`,
          },
        ]
      : []),
    ...(commercialVisitStoppedMinutes > 0
      ? [
          {
            id: 'time-visit-stop',
            name: 'Detenido en Visita / Cliente',
            shortLabel: 'Permanencia Clientes',
            value: commercialVisitStoppedMinutes,
            percentage: effectiveUnregisteredMin > 0 ? visitStopPct : stoppedPercentage,
            unit: 'min',
            color: '#38BDF8', // Sky
            detail: `${commercialVisitStoppedMinutes} min en gestión comercial con clientes`,
          },
        ]
      : []),
    ...(effectiveUnregisteredMin > 0
      ? [
          {
            id: 'time-unregistered-stop',
            name: 'Parada Detectada (>5 min)',
            shortLabel: 'Parada sin Visita',
            value: effectiveUnregisteredMin,
            percentage: unregStopPct,
            unit: 'min',
            color: '#F59E0B', // Amber
            detail: `${effectiveUnregisteredMin} min en paradas fuera de cliente`,
          },
        ]
      : []),
  ];

  // 3. Precisión Real Promedio del GPS (metros)
  const accuracies = safeNodes
    .map((n) => Number(n.accuracy))
    .filter((a) => Number.isFinite(a) && a > 0);

  const avgAccuracyRaw =
    accuracies.length > 0
      ? accuracies.reduce((acc, a) => acc + a, 0) / accuracies.length
      : 0;
  const bestAccuracyRaw = accuracies.length > 0 ? Math.min(...accuracies) : 0;

  const averageGpsAccuracyMeters = Number(avgAccuracyRaw.toFixed(1));
  const bestGpsAccuracyMeters = Number(bestAccuracyRaw.toFixed(1));

  const gpsQualityLabel: 'ÓPTIMA (≤5m)' | 'BUENA (≤10m)' | 'MODERADA (>10m)' =
    averageGpsAccuracyMeters > 0 && averageGpsAccuracyMeters <= 5
      ? 'ÓPTIMA (≤5m)'
      : averageGpsAccuracyMeters > 0 && averageGpsAccuracyMeters <= 10
      ? 'BUENA (≤10m)'
      : 'MODERADA (>10m)';

  let highPrecisionCount = 0;
  let goodPrecisionCount = 0;
  let urbanDriftCount = 0;

  for (const acc of accuracies) {
    if (acc <= 5.0) highPrecisionCount++;
    else if (acc <= 10.0) goodPrecisionCount++;
    else urbanDriftCount++;
  }

  const accTotal = Math.max(1, highPrecisionCount + goodPrecisionCount + urbanDriftCount);

  const gpsAccuracyDistributionSlices: HudCircularChartSlice[] = [
    {
      id: 'gps-optimal',
      name: 'Alta Precisión Satelital (≤ 5 m)',
      shortLabel: 'Óptima ≤ 5m',
      value: highPrecisionCount,
      percentage: Math.round((highPrecisionCount / accTotal) * 100),
      unit: 'lecturas',
      color: '#10B981', // Emerald
      detail: `${highPrecisionCount} lecturas con exactitud centimétrica/vial ≤ 5m`,
    },
    {
      id: 'gps-good',
      name: 'Buena Señal Urbana (5.1 - 10 m)',
      shortLabel: 'Buena 5-10m',
      value: goodPrecisionCount,
      percentage: Math.round((goodPrecisionCount / accTotal) * 100),
      unit: 'lecturas',
      color: '#38BDF8', // Sky
      detail: `${goodPrecisionCount} lecturas con cobertura satelital estándar`,
    },
    {
      id: 'gps-drift',
      name: 'Atenuación Edificios (> 10 m)',
      shortLabel: 'Moderada > 10m',
      value: urbanDriftCount,
      percentage: Math.round((urbanDriftCount / accTotal) * 100),
      unit: 'lecturas',
      color: '#F59E0B', // Amber
      detail: `${urbanDriftCount} lecturas con rebote urbano`,
    },
  ].filter((s) => s.value > 0);

  return {
    averageSpeedKmh,
    movingAverageSpeedKmh,
    maxSpeedKmh,
    movingMinutes,
    stoppedMinutes,
    commercialVisitStoppedMinutes,
    unregisteredStoppedMinutes: effectiveUnregisteredMin,
    movingPercentage,
    stoppedPercentage,
    averageGpsAccuracyMeters,
    bestGpsAccuracyMeters,
    gpsQualityLabel,
    motionDistributionSlices,
    speedDistributionSlices,
    gpsAccuracyDistributionSlices,
  };
}

export interface LiveTrajectoryHubSubscriptionOptions {
  userId: string;
  userName: string;
  initialNodes?: LiveTrajectoryNode[];
  minStepMeters?: number;
  maxAccuracyMeters?: number;
  persistToStorage?: boolean;
  hub?: SharedGeolocationHub;
  getBatteryLevel?: () => number | null;
  getStreetLabel?: (lat: number, lng: number) => string;
  onNode: (node: LiveTrajectoryNode, allNodes: LiveTrajectoryNode[]) => void;
  onError?: (error: Pick<GeolocationPositionError, 'code' | 'message'>) => void;
}

/**
 * Suscribe el motor de trazado continuo (`LiveTrajectoryTracker`) al Hub Único de GPS
 * (`SharedGeolocationHub`), evitando abrir un `watchPosition` propio y deduplicando
 * lecturas repetidas o con desplazamiento menor a `minStepMeters` (8 m por defecto).
 */
export function subscribeLiveTrajectoryFromHub(
  options: LiveTrajectoryHubSubscriptionOptions
): () => void {
  const hub = options.hub ?? sharedGeolocationHub;
  const minStepMeters = Math.max(1, options.minStepMeters ?? MIN_TRAJECTORY_STEP_METERS);
  const maxAccuracyMeters = Math.max(
    10,
    options.maxAccuracyMeters ?? DEFAULT_MAX_GPS_ACCURACY_METERS
  );
  const shouldPersist = options.persistToStorage !== false;

  const nodes: LiveTrajectoryNode[] = Array.isArray(options.initialNodes)
    ? [...options.initialNodes]
    : shouldPersist
    ? loadLiveTrajectoryFromStorage(options.userId)
    : [];

  return hub.subscribe({
    id: `LiveTrajectoryTracker:${options.userId}`,
    maxAccuracyMeters,
    onPosition: (sample: SharedGeolocationSample) => {
      const prevNode = nodes.length > 0 ? nodes[nodes.length - 1] : null;

      // Evitar duplicados exactos por timestamp + coordenadas
      if (
        prevNode &&
        prevNode.epochMs === sample.timestampMs &&
        Math.abs(prevNode.lat - sample.lat) < 0.000001 &&
        Math.abs(prevNode.lng - sample.lng) < 0.000001
      ) {
        return;
      }

      const stepCheck = shouldRecordTrajectoryStep(
        prevNode,
        sample.lat,
        sample.lng,
        minStepMeters
      );
      if (!stepCheck.shouldRecord) {
        return;
      }

      const elapsedSeconds = prevNode
        ? Math.max(1, (sample.timestampMs - prevNode.epochMs) / 1000)
        : 0;
      const speedKmh = calculateNodeSpeedKmh(
        sample.speedMps,
        stepCheck.distanceMeters,
        elapsedSeconds
      );
      const heading =
        sample.heading !== null
          ? Math.round((sample.heading + 360) % 360)
          : prevNode
          ? calculateBearingDegrees(prevNode.lat, prevNode.lng, sample.lat, sample.lng)
          : 0;

      const rawBattery = options.getBatteryLevel ? options.getBatteryLevel() : null;
      const battery =
        typeof rawBattery === 'number' && Number.isFinite(rawBattery)
          ? Math.max(0, Math.min(100, Math.round(rawBattery)))
          : null;

      const prevCumulativeKm =
        typeof prevNode?.cumulativeDistanceKm === 'number' &&
        Number.isFinite(prevNode.cumulativeDistanceKm)
          ? prevNode.cumulativeDistanceKm
          : 0;
      const nextCumulativeKm = Number(
        (prevCumulativeKm + stepCheck.distanceMeters / 1000).toFixed(2)
      );

      const isoTimestamp = formatEcuadorLocalIso(sample.timestampMs);
      const newNode: LiveTrajectoryNode = {
        id: `traj-${options.userId}-${sample.timestampMs}-${nodes.length}`,
        userId: options.userId,
        userName: options.userName,
        lat: Number(sample.lat.toFixed(6)),
        lng: Number(sample.lng.toFixed(6)),
        timestamp: formatExactTimeHHMMSS(sample.timestampMs),
        isoTimestamp,
        epochMs: sample.timestampMs,
        speedKmh,
        heading,
        accuracy: Number(sample.accuracy.toFixed(1)),
        battery,
        cumulativeDistanceKm: nextCumulativeKm,
        streetName: options.getStreetLabel
          ? options.getStreetLabel(sample.lat, sample.lng)
          : `GPS ${sample.lat.toFixed(5)}, ${sample.lng.toFixed(5)}`,
      };

      nodes.push(newNode);
      if (nodes.length > 600) {
        nodes.splice(0, nodes.length - 600);
      }

      if (shouldPersist) {
        saveLiveTrajectoryToStorage(options.userId, nodes);
      }

      options.onNode(newNode, [...nodes]);
    },
    onError: options.onError,
  });
}
