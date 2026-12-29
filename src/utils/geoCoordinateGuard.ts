/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * GeoCoordinateGuard — Validación estricta de coordenadas GPS para Google Maps.
 * Impide crear marcadores, polilíneas o llamar panTo/fitBounds con NaN, Infinity,
 * valores fuera de rango o el origen nulo (0, 0).
 */

export interface GeoCoord {
  lat: number;
  lng: number;
}

export const DEFAULT_ECUADOR_CENTER: GeoCoord = {
  lat: -2.1709,
  lng: -79.9224,
};

/**
 * Valida que la coordenada tenga latitud y longitud finitas, dentro de rango
 * geográfico válido y distintas de (0, 0).
 */
export function isValidGeoCoordinate(
  coord: { lat?: unknown; lng?: unknown } | null | undefined
): coord is GeoCoord {
  if (!coord || typeof coord !== 'object') return false;
  const lat = Number(coord.lat);
  const lng = Number(coord.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

/**
 * Devuelve una coordenada segura o el fallback (por defecto centro operativo Ecuador).
 */
export function sanitizeCoordinate(
  coord: { lat?: unknown; lng?: unknown } | null | undefined,
  fallback: GeoCoord = DEFAULT_ECUADOR_CENTER
): GeoCoord {
  if (isValidGeoCoordinate(coord)) {
    return { lat: Number(coord.lat), lng: Number(coord.lng) };
  }
  return { lat: fallback.lat, lng: fallback.lng };
}

/**
 * Filtra un arreglo de puntos dejando únicamente coordenadas válidas y finitas.
 */
export function sanitizeCoordinateList<T extends { lat?: unknown; lng?: unknown }>(
  points: readonly T[] | null | undefined
): Array<T & GeoCoord> {
  if (!Array.isArray(points)) return [];
  const valid: Array<T & GeoCoord> = [];
  for (const pt of points) {
    if (isValidGeoCoordinate(pt)) {
      valid.push({ ...pt, lat: Number(pt.lat), lng: Number(pt.lng) } as T & GeoCoord);
    }
  }
  return valid;
}

/**
 * Formatea una coordenada numérica de forma segura sin lanzar si es NaN/null/undefined.
 */
export function formatCoordSafe(value: unknown, decimals = 4, fallback = '—'): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return num.toFixed(decimals);
}
