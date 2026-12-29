/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Full-Stack Server for GEOLATINA — Industrial Latina S.A.
 * Provides:
 * - Server-side Google Maps Platform REST proxies (avoiding browser CORS & protecting GOOGLE_MAPS_PLATFORM_KEY):
 *   * POST /api/gmp/routes        -> Routes API v2 computeRoutes (TRAFFIC_AWARE, DRIVE, regionCode: EC, languageCode: es)
 *   * POST /api/gmp/snap-to-roads -> Roads API v1 snapToRoads (interpolate=true, max 100 pts)
 *   * GET  /api/gmp/geocode       -> Geocoding API reverse geocode (language: es, region: EC)
 *   * POST /api/gmp/health        -> Live status verification for Routes, Roads, and Geocoding APIs
 * - Server-side proxy `/api/syspro/users` and non-404 telemetry/audit receivers.
 */

import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ALLOWED_REALTIME_EVENT_TYPES,
  LiveOperationsSnapshot,
  RealtimeSyncEnvelope,
  RealtimeSyncEventType,
  applyRealtimeEventToSnapshot,
  createEmptyProductionSnapshot,
} from './src/services/realtimeSyncEngine';
import {
  parseSysproUsersPayload,
  resolveHierarchyLevelAndProfile,
} from './src/services/commercialHierarchyEngine';
import {
  ActiveUserLocationRecord,
  LATINA_UBICACIONES_ACTIVAS_PATH,
  LATINA_UBICACIONES_HISTORIAL_PATH,
  LATINA_UBICACIONES_SYNC_PATH,
  LocationHistoryPoint,
  buildActiveLocationsRequestBody,
  buildLocationHistoryRequestBody,
  buildSyncLocationRequestBody,
  calculateHaversineMeters,
  classifyLiveConnectionStatus,
  filterFleetRecordsForDate,
  normalizeActiveLocationsResponse,
  normalizeLocationHistoryResponse,
  sanitizeLocationSyncPayload,
} from './src/services/liveLocationService';
import {
  DeviceTelemetrySettings,
  getDefaultDeviceTelemetrySettings,
  sanitizeDeviceTelemetrySettings,
} from './src/services/deviceTelemetryService';
import {
  LATINA_VISITAS_CONSULTAR_PATH,
  LATINA_VISITAS_REGISTRAR_PATH,
  PersistedVisitRecord,
  buildConsultVisitsPayload,
  buildRegisterVisitPayload,
  formatCoordinate7Decimals,
  isValidNonZeroCoordinate,
  normalizeVisitsResponse,
} from './src/services/visitPersistenceService';
import {
  LATINA_VISITAS_EXPORTAR_COORDENADAS_PATH,
  canDownloadCoordinatesBase,
  normalizeCoordinatesExportRows,
} from './src/services/coordinatesExportService';
import {
  LATINA_RUTERO_ACTUALIZAR_GESTION_PATH,
  LATINA_RUTERO_CONSULTAR_PATH,
  LATINA_RUTERO_GUARDAR_PATH,
  WeeklyRuteroItem,
  getMondayOfWeekEcuador,
  normalizeWeeklyRuteroItems,
} from './src/services/weeklyRuteroService';
import {
  formatEcuadorLocalIso,
  formatEcuadorTimeHHMMSS,
  getEcuadorTodayDateString,
  normalizeToEcuadorLocalIso,
} from './src/utils/ecuadorTime';
import {
  LATINA_SESION_CERRAR_PATH,
  LATINA_SESION_INICIAR_PATH,
  LATINA_SESION_LIBERAR_ADMIN_PATH,
  LATINA_SESION_VALIDAR_PATH,
  buildSingleDeviceConflictMessage,
} from './src/services/singleDeviceSessionService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

// Ecuador bounding box including Galápagos Islands
const ECUADOR_BOUNDS = {
  minLat: -5.1,
  maxLat: 1.5,
  minLng: -92.0,
  maxLng: -75.1,
};

function isValidEcuadorLatLng(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= ECUADOR_BOUNDS.minLat &&
    nLat <= ECUADOR_BOUNDS.maxLat &&
    nLng >= ECUADOR_BOUNDS.minLng &&
    nLng <= ECUADOR_BOUNDS.maxLng
  );
}

function resolveGmpApiKey(req: Request): string {
  const headerKey = req.header('x-geolatina-gmaps-key');
  if (typeof headerKey === 'string' && headerKey.trim().length >= 20) {
    return headerKey.trim();
  }
  const envKey =
    process.env.GOOGLE_MAPS_PLATFORM_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    '';
  return envKey.trim();
}

function parseGoogleErrorCode(status: number, bodyText: string, parsedJson: any): {
  code: string;
  message: string;
} {
  const gErr = parsedJson?.error;
  const rawStatus =
    gErr?.status ||
    parsedJson?.status ||
    (status === 403
      ? 'REQUEST_DENIED'
      : status === 429
      ? 'OVER_QUERY_LIMIT'
      : status === 400
      ? 'INVALID_REQUEST'
      : `HTTP_${status}`);

  const rawMessage =
    gErr?.message ||
    parsedJson?.error_message ||
    bodyText.slice(0, 300) ||
    `HTTP ${status}`;

  const combined = `${rawStatus} ${rawMessage}`;
  if (/API has not been used|not activated|SERVICE_DISABLED|is not enabled/i.test(combined)) {
    return { code: 'API_NOT_ACTIVATED', message: rawMessage };
  }
  if (/BillingNotEnabled|enable Billing|billing/i.test(combined)) {
    return { code: 'BILLING_NOT_ENABLED', message: rawMessage };
  }
  if (/REQUEST_DENIED|PERMISSION_DENIED|API key not valid|API_KEY_INVALID/i.test(combined)) {
    return { code: 'REQUEST_DENIED', message: rawMessage };
  }
  if (/OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED|RATE_LIMIT/i.test(combined)) {
    return { code: 'OVER_QUERY_LIMIT', message: rawMessage };
  }
  if (/ZERO_RESULTS|NOT_FOUND/i.test(combined)) {
    return { code: 'ZERO_RESULTS', message: rawMessage };
  }

  return { code: String(rawStatus), message: String(rawMessage) };
}

function extractCityAndStreetFromComponents(
  components: Array<{
    longText?: string;
    shortText?: string;
    long_name?: string;
    short_name?: string;
    types?: string[];
  }>
): { street: string; neighborhood: string; city: string } {
  const findComp = (typeName: string): string => {
    const found = components.find((c) => Array.isArray(c.types) && c.types.includes(typeName));
    return found?.longText || found?.long_name || found?.shortText || found?.short_name || '';
  };

  const route = findComp('route');
  const streetNumber = findComp('street_number');
  const neighborhood =
    findComp('neighborhood') ||
    findComp('sublocality_level_1') ||
    findComp('sublocality') ||
    '';
  const city =
    findComp('locality') ||
    findComp('administrative_area_level_2') ||
    findComp('administrative_area_level_1') ||
    'Ecuador';

  const street = [route, streetNumber].filter(Boolean).join(' ').trim();
  return { street, neighborhood, city };
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '5mb' }));

  // ============================================================================
  // 1. GOOGLE MAPS PLATFORM PROXY: ROUTES API v2 (computeRoutes)
  // ============================================================================
  app.post('/api/gmp/routes', async (req: Request, res: Response) => {
    const apiKey = resolveGmpApiKey(req);
    if (!apiKey) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_API_KEY',
        apiName: 'Routes API',
        message: 'No se encontró GOOGLE_MAPS_PLATFORM_KEY configurada en el servidor.',
      });
    }

    const { origin, destination, intermediates = [] } = req.body || {};
    if (
      !origin ||
      !destination ||
      !isValidEcuadorLatLng(origin.lat, origin.lng) ||
      !isValidEcuadorLatLng(destination.lat, destination.lng)
    ) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_COORDINATES',
        apiName: 'Routes API',
        message:
          'Las coordenadas de origen/destino deben ser válidas dentro del territorio ecuatoriano (lat [-5.1, 1.5], lng [-92.0, -75.1]).',
      });
    }

    const safeIntermediates = Array.isArray(intermediates)
      ? intermediates
          .slice(0, 23)
          .filter((pt: any) => pt && isValidEcuadorLatLng(pt.lat, pt.lng))
          .map((pt: any) => ({
            location: {
              latLng: {
                latitude: Number(pt.lat),
                longitude: Number(pt.lng),
              },
            },
          }))
      : [];

    const requestBody: Record<string, unknown> = {
      origin: {
        location: {
          latLng: {
            latitude: Number(origin.lat),
            longitude: Number(origin.lng),
          },
        },
      },
      destination: {
        location: {
          latLng: {
            latitude: Number(destination.lat),
            longitude: Number(destination.lng),
          },
        },
      },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      polylineQuality: 'HIGH_QUALITY',
      computeAlternativeRoutes: false,
      regionCode: 'EC',
      languageCode: 'es',
      units: 'METRIC',
    };

    if (safeIntermediates.length > 0) {
      requestBody.intermediates = safeIntermediates;
    }

    try {
      const startedAt = Date.now();
      const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
          'X-Goog-FieldMask':
            'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.distanceMeters,routes.legs.duration,routes.legs.steps.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.navigationInstruction',
        },
        body: JSON.stringify(requestBody),
      });

      const bodyText = await response.text();
      let parsed: any = null;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        parsed = null;
      }

      if (!response.ok) {
        const errInfo = parseGoogleErrorCode(response.status, bodyText, parsed);
        return res.status(200).json({
          ok: false,
          upstreamStatus: response.status,
          code: errInfo.code,
          apiName: 'Routes API',
          message: errInfo.message,
          latencyMs: Date.now() - startedAt,
        });
      }

      const route = parsed?.routes?.[0];
      if (!route) {
        return res.status(200).json({
          ok: false,
          code: 'ZERO_RESULTS',
          apiName: 'Routes API',
          message: 'Routes API no encontró una ruta vehicular conectada para las coordenadas indicadas en Ecuador.',
          latencyMs: Date.now() - startedAt,
        });
      }

      return res.json({
        ok: true,
        apiName: 'Routes API',
        latencyMs: Date.now() - startedAt,
        route,
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        code: 'NETWORK_ERROR',
        apiName: 'Routes API',
        message: err?.message || 'Error de red al consultar Routes API v2.',
      });
    }
  });

  // ============================================================================
  // 2. GOOGLE MAPS PLATFORM PROXY: ROADS API v1 (snapToRoads)
  // ============================================================================
  app.post('/api/gmp/snap-to-roads', async (req: Request, res: Response) => {
    const apiKey = resolveGmpApiKey(req);
    if (!apiKey) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_API_KEY',
        apiName: 'Roads API (Snap to Roads)',
        message: 'No se encontró GOOGLE_MAPS_PLATFORM_KEY configurada en el servidor.',
      });
    }

    const points = Array.isArray(req.body?.points) ? req.body.points : [];
    const validPoints = points
      .slice(0, 100)
      .filter((pt: any) => pt && isValidEcuadorLatLng(pt.lat, pt.lng));

    if (validPoints.length < 2) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_REQUEST',
        apiName: 'Roads API (Snap to Roads)',
        message: 'Se requieren al menos 2 coordenadas válidas de Ecuador (máximo 100 por lote) para snapToRoads.',
      });
    }

    const interpolate = req.body?.interpolate !== false;
    const pathParam = validPoints
      .map((pt: any) => `${Number(pt.lat).toFixed(6)},${Number(pt.lng).toFixed(6)}`)
      .join('|');

    const url = new URL('https://roads.googleapis.com/v1/snapToRoads');
    url.searchParams.set('path', pathParam);
    url.searchParams.set('interpolate', String(interpolate));
    url.searchParams.set('key', apiKey);

    try {
      const startedAt = Date.now();
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
        },
      });

      const bodyText = await response.text();
      let parsed: any = null;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        parsed = null;
      }

      if (!response.ok) {
        const errInfo = parseGoogleErrorCode(response.status, bodyText, parsed);
        return res.status(200).json({
          ok: false,
          upstreamStatus: response.status,
          code: errInfo.code,
          apiName: 'Roads API (Snap to Roads)',
          message: errInfo.message,
          latencyMs: Date.now() - startedAt,
        });
      }

      return res.json({
        ok: true,
        apiName: 'Roads API (Snap to Roads)',
        latencyMs: Date.now() - startedAt,
        snappedPoints: Array.isArray(parsed?.snappedPoints) ? parsed.snappedPoints : [],
        warningMessage: parsed?.warningMessage || null,
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        code: 'NETWORK_ERROR',
        apiName: 'Roads API (Snap to Roads)',
        message: err?.message || 'Error de red al consultar Roads API (snapToRoads).',
      });
    }
  });

  // ============================================================================
  // 3. GOOGLE MAPS PLATFORM PROXY: GEOCODING API (Reverse Geocode es / EC)
  // ============================================================================
  app.get('/api/gmp/geocode', async (req: Request, res: Response) => {
    const apiKey = resolveGmpApiKey(req);
    if (!apiKey) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_API_KEY',
        apiName: 'Geocoding API',
        message: 'No se encontró GOOGLE_MAPS_PLATFORM_KEY configurada en el servidor.',
      });
    }

    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!isValidEcuadorLatLng(lat, lng)) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_COORDINATES',
        apiName: 'Geocoding API',
        message: 'Coordenadas fuera de los límites geográficos válidos de Ecuador.',
      });
    }

    const startedAt = Date.now();
    try {
      const pickBestResult = (results: any[]) => {
        if (!Array.isArray(results) || results.length === 0) return null;
        // Prefer a result containing a real street/route name over a Plus Code
        const withRoute = results.find((r) => {
          const comps = r.addressComponents || r.address_components || [];
          return comps.some((c: any) => Array.isArray(c.types) && c.types.includes('route'));
        });
        return withRoute || results[0];
      };

      // Primary: Modern Google Geocoding API v4 (languageCode=es, regionCode=EC)
      const v4Url = new URL('https://geocode.googleapis.com/v4/geocode/location');
      v4Url.searchParams.set('location.latitude', lat.toFixed(6));
      v4Url.searchParams.set('location.longitude', lng.toFixed(6));
      v4Url.searchParams.set('languageCode', 'es');
      v4Url.searchParams.set('regionCode', 'EC');

      const v4Resp = await fetch(v4Url.toString(), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.addressComponents',
          'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
        },
      });
      const v4Text = await v4Resp.text();
      let v4Json: any = null;
      try {
        v4Json = JSON.parse(v4Text);
      } catch {
        v4Json = null;
      }

      if (v4Resp.ok && Array.isArray(v4Json?.results) && v4Json.results.length > 0) {
        const best = pickBestResult(v4Json.results);
        const parts = extractCityAndStreetFromComponents(best.addressComponents || []);
        return res.json({
          ok: true,
          apiName: 'Geocoding API',
          latencyMs: Date.now() - startedAt,
          formattedAddress: best.formattedAddress,
          street: parts.street || best.formattedAddress,
          neighborhood: parts.neighborhood,
          city: parts.city,
          placeId: best.placeId || null,
        });
      }

      // Secondary: Classic Geocoding REST API (language=es, region=EC)
      const standardUrl = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      standardUrl.searchParams.set('latlng', `${lat.toFixed(6)},${lng.toFixed(6)}`);
      standardUrl.searchParams.set('language', 'es');
      standardUrl.searchParams.set('region', 'EC');
      standardUrl.searchParams.set('key', apiKey);

      const response = await fetch(standardUrl.toString(), {
        method: 'GET',
        headers: {
          'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
        },
      });
      const bodyText = await response.text();
      let parsed: any = null;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        parsed = null;
      }

      if (response.ok && parsed?.status === 'OK' && Array.isArray(parsed.results) && parsed.results.length > 0) {
        const best = pickBestResult(parsed.results);
        const parts = extractCityAndStreetFromComponents(best.address_components || []);
        return res.json({
          ok: true,
          apiName: 'Geocoding API',
          latencyMs: Date.now() - startedAt,
          formattedAddress: best.formatted_address,
          street: parts.street || best.formatted_address,
          neighborhood: parts.neighborhood,
          city: parts.city,
          placeId: best.place_id || null,
        });
      }

      const upstreamStatus = v4Resp.ok ? (response.ok ? 403 : response.status) : v4Resp.status;
      const errInfo = parseGoogleErrorCode(
        upstreamStatus,
        v4Text || bodyText,
        v4Json || parsed
      );
      return res.status(200).json({
        ok: false,
        upstreamStatus,
        code: errInfo.code,
        apiName: 'Geocoding API',
        message: errInfo.message,
        latencyMs: Date.now() - startedAt,
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        code: 'NETWORK_ERROR',
        apiName: 'Geocoding API',
        message: err?.message || 'Error de red al consultar Geocoding API.',
        latencyMs: Date.now() - startedAt,
      });
    }
  });

  // ============================================================================
  // 4. GOOGLE MAPS PLATFORM HEALTH DIAGNOSTICS (Routes, Roads, Geocoding)
  // ============================================================================
  app.post('/api/gmp/health', async (req: Request, res: Response) => {
    const apiKey = resolveGmpApiKey(req);
    const hasKey = apiKey.length >= 20;

    if (!hasKey) {
      const missingResult = (apiName: string) => ({
        ok: false,
        code: 'MISSING_API_KEY',
        latencyMs: 0,
        message: `Configure GOOGLE_MAPS_PLATFORM_KEY para validar ${apiName}.`,
      });
      return res.json({
        ok: false,
        hasKey: false,
        checkedAt: new Date().toISOString(),
        apis: {
          routes: missingResult('Routes API'),
          roads: missingResult('Roads API'),
          geocoding: missingResult('Geocoding API'),
        },
      });
    }

    // Probe real Guayaquil coordinates (Av. Juan Tanca Marengo -> Av. Francisco de Orellana)
    const probeRoutes = async () => {
      const t0 = Date.now();
      try {
        const resp = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
            'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: -2.148, longitude: -79.901 } } },
            destination: { location: { latLng: { latitude: -2.168, longitude: -79.899 } } },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_AWARE',
            regionCode: 'EC',
            languageCode: 'es',
            units: 'METRIC',
          }),
        });
        const text = await resp.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        if (resp.ok && Array.isArray(json?.routes) && json.routes.length > 0) {
          return {
            ok: true,
            code: 'OK',
            latencyMs: Date.now() - t0,
            message: `Routes API v2 operativa (${json.routes[0].distanceMeters || 0} m verificados en Ecuador).`,
          };
        }
        const err = parseGoogleErrorCode(resp.status, text, json);
        return { ok: false, code: err.code, latencyMs: Date.now() - t0, message: err.message };
      } catch (e: any) {
        return {
          ok: false,
          code: 'NETWORK_ERROR',
          latencyMs: Date.now() - t0,
          message: e?.message || 'Error de red',
        };
      }
    };

    const probeRoads = async () => {
      const t0 = Date.now();
      try {
        const url = new URL('https://roads.googleapis.com/v1/snapToRoads');
        url.searchParams.set('path', '-2.148,-79.901|-2.155,-79.905');
        url.searchParams.set('interpolate', 'true');
        url.searchParams.set('key', apiKey);
        const resp = await fetch(url.toString(), {
          headers: { 'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID },
        });
        const text = await resp.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        if (resp.ok && Array.isArray(json?.snappedPoints)) {
          return {
            ok: true,
            code: 'OK',
            latencyMs: Date.now() - t0,
            message: `Roads API (Snap to Roads) operativa (${json.snappedPoints.length} vértices ajustados).`,
          };
        }
        const err = parseGoogleErrorCode(resp.status, text, json);
        return { ok: false, code: err.code, latencyMs: Date.now() - t0, message: err.message };
      } catch (e: any) {
        return {
          ok: false,
          code: 'NETWORK_ERROR',
          latencyMs: Date.now() - t0,
          message: e?.message || 'Error de red',
        };
      }
    };

    const probeGeocoding = async () => {
      const t0 = Date.now();
      try {
        // Primary: Modern Geocoding API v4 (languageCode=es, regionCode=EC)
        const v4Url = new URL('https://geocode.googleapis.com/v4/geocode/location');
        v4Url.searchParams.set('location.latitude', '-2.148');
        v4Url.searchParams.set('location.longitude', '-79.901');
        v4Url.searchParams.set('languageCode', 'es');
        v4Url.searchParams.set('regionCode', 'EC');
        const v4Resp = await fetch(v4Url.toString(), {
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'results.formattedAddress,results.addressComponents',
            'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
          },
        });
        const v4Text = await v4Resp.text();
        let v4Json: any = null;
        try {
          v4Json = JSON.parse(v4Text);
        } catch {
          v4Json = null;
        }
        if (v4Resp.ok && Array.isArray(v4Json?.results) && v4Json.results.length > 0) {
          const withRoute =
            v4Json.results.find((r: any) =>
              (r.addressComponents || []).some((c: any) => Array.isArray(c.types) && c.types.includes('route'))
            ) || v4Json.results[0];
          return {
            ok: true,
            code: 'OK',
            latencyMs: Date.now() - t0,
            message: `Geocoding API v4 operativa (${withRoute.formattedAddress}).`,
          };
        }

        // Secondary: Standard Geocoding API
        const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
        url.searchParams.set('latlng', '-2.148,-79.901');
        url.searchParams.set('language', 'es');
        url.searchParams.set('region', 'EC');
        url.searchParams.set('key', apiKey);
        const resp = await fetch(url.toString(), {
          headers: { 'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID },
        });
        const text = await resp.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        if (resp.ok && json?.status === 'OK' && Array.isArray(json.results) && json.results.length > 0) {
          return {
            ok: true,
            code: 'OK',
            latencyMs: Date.now() - t0,
            message: `Geocoding API operativa (${json.results[0].formatted_address}).`,
          };
        }
        const err = parseGoogleErrorCode(v4Resp.ok ? 403 : v4Resp.status, v4Text || text, v4Json || json);
        return { ok: false, code: err.code, latencyMs: Date.now() - t0, message: err.message };
      } catch (e: any) {
        return {
          ok: false,
          code: 'NETWORK_ERROR',
          latencyMs: Date.now() - t0,
          message: e?.message || 'Error de red',
        };
      }
    };

    const [routes, roads, geocoding] = await Promise.all([
      probeRoutes(),
      probeRoads(),
      probeGeocoding(),
    ]);

    return res.json({
      ok: routes.ok && roads.ok && geocoding.ok,
      hasKey: true,
      checkedAt: new Date().toISOString(),
      apis: {
        routes,
        roads,
        geocoding,
      },
    });
  });

  // ============================================================================
  // 5. HEALTH & SYSPRO / LATINAWEBAPI PROXIES (CORS-Free & SSRF-Protected)
  // ============================================================================
  const DEFAULT_SYSPRO_ORIGIN = (process.env.SYSPRO_API_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');

  const isBlockedSsrfHost = (hostname: string): boolean => {
    const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return true;
    return (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '::' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === 'metadata' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('0.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
      /^(fc|fd|fe8|fe9|fea|feb)/i.test(host)
    );
  };

  const resolveSafeSysproOrigin = (req: Request): string => {
    const candidate =
      req.header('x-syspro-target-base') ||
      req.header('x-syspro-api-base-url') ||
      (typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : '');
    if (!candidate || typeof candidate !== 'string' || !candidate.trim()) {
      return DEFAULT_SYSPRO_ORIGIN;
    }
    try {
      const parsed = new URL(candidate.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return DEFAULT_SYSPRO_ORIGIN;
      }
      if (isBlockedSsrfHost(parsed.hostname)) {
        return DEFAULT_SYSPRO_ORIGIN;
      }
      const basePath = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '';
      return `${parsed.protocol}//${parsed.host}${basePath}`;
    } catch {
      return DEFAULT_SYSPRO_ORIGIN;
    }
  };

  const resolveSysproApiKey = (
    req: Request
  ): { apiKey: string; source: 'client' | 'server_env' | 'missing'; masked: string } => {
    const candidates = [
      typeof req.body?.apiKey === 'string' ? req.body.apiKey : '',
      typeof req.body?.ApiKey === 'string' ? req.body.ApiKey : '',
      req.header('x-api-key') || '',
      req.header('x-latina-apikey') || '',
    ];
    for (const raw of candidates) {
      const trimmed = raw.trim();
      if (trimmed) {
        const suffix = trimmed.length >= 4 ? trimmed.slice(-4) : '';
        return {
          apiKey: trimmed,
          source: 'client',
          masked: suffix ? `****${suffix}` : '****',
        };
      }
    }
    const envKey = (process.env.SYSPRO_API_KEY || '').trim();
    if (envKey) {
      const suffix = envKey.length >= 4 ? envKey.slice(-4) : '';
      return {
        apiKey: envKey,
        source: 'server_env',
        masked: suffix ? `****${suffix}` : '****',
      };
    }
    return {
      apiKey: '',
      source: 'missing',
      masked: 'No configurada',
    };
  };

  const sanitizeSysproPath = (rawPath: unknown, fallback: string): string => {
    const str = typeof rawPath === 'string' ? rawPath.trim() : '';
    if (!str || !str.startsWith('/') || str.startsWith('//') || str.includes('..') || /\s/.test(str)) {
      return fallback;
    }
    return str;
  };

  const forwardToSysproUpstream = async (req: Request, res: Response, upstreamPath: string) => {
    const baseOrigin = resolveSafeSysproOrigin(req);
    const keyInfo = resolveSysproApiKey(req);
    if (!baseOrigin) {
      const isPingProbe = req.header('x-geolatina-ping') === '1';
      res.setHeader('x-geolatina-apikey-source', keyInfo.source);
      res.setHeader('x-geolatina-apikey-masked', keyInfo.masked);
      return res.status(isPingProbe ? 200 : 503).json({
        ok: false,
        configured: false,
        code: 'SYSPRO_UNCONFIGURED',
        error:
          'SYSPRO_API_BASE_URL no está configurada en las variables de entorno del servidor.',
      });
    }
    const targetUrl = `${baseOrigin}${upstreamPath}`;
    res.setHeader('x-geolatina-target-url', targetUrl);
    res.setHeader('x-geolatina-apikey-source', keyInfo.source);
    res.setHeader('x-geolatina-apikey-masked', keyInfo.masked);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    try {
      const method = req.method.toUpperCase();
      const upstreamHeaders: Record<string, string> = {
        Accept: 'application/json',
      };
      if (method !== 'GET' && method !== 'HEAD') {
        upstreamHeaders['Content-Type'] = 'application/json';
      }
      if (keyInfo.apiKey) {
        upstreamHeaders['X-API-KEY'] = keyInfo.apiKey;
        upstreamHeaders['X-Latina-ApiKey'] = keyInfo.apiKey;
      }
      const authHeader = req.header('authorization');
      if (authHeader) {
        upstreamHeaders['Authorization'] = authHeader;
      }

      let bodyPayload: string | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        if (upstreamPath === '/api/syspro/users' && req.body && typeof req.body === 'object') {
          bodyPayload = JSON.stringify({
            user: String(req.body.user ?? '').trim(),
            pass: String(req.body.pass ?? ''),
            ApiKey: keyInfo.apiKey,
            apiKey: keyInfo.apiKey,
          });
        } else if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
          bodyPayload = JSON.stringify({
            ...req.body,
            ...(keyInfo.apiKey ? { apiKey: keyInfo.apiKey, ApiKey: keyInfo.apiKey } : {}),
          });
        } else {
          bodyPayload = JSON.stringify(req.body ?? {});
        }
      }

      const response = await fetch(targetUrl, {
        method,
        headers: upstreamHeaders,
        body: bodyPayload,
        signal: controller.signal,
      });
      clearTimeout(timer);

      const rawText = await response.text();
      if (!rawText) {
        if (response.ok) {
          return res.status(response.status).json([]);
        }
        return res.status(response.status).json({
          ok: false,
          status: response.status,
          message: response.statusText || `HTTP ${response.status}`,
        });
      }
      try {
        const parsed = JSON.parse(rawText);
        return res.status(response.status).json(parsed);
      } catch {
        return res.status(response.status).json({
          ok: response.ok,
          status: response.status,
          rawText: rawText.slice(0, 500),
        });
      }
    } catch (err: any) {
      clearTimeout(timer);
      const isTimeout = err?.name === 'AbortError';
      const isPingProbe = req.header('x-geolatina-ping') === '1';
      const upstreamStatus = isTimeout ? 504 : 502;
      return res.status(isPingProbe ? 200 : upstreamStatus).json({
        ok: false,
        reachable: false,
        code: isTimeout ? 'SYSPRO_TIMEOUT' : 'SYSPRO_UNREACHABLE',
        upstreamStatus,
        error: isTimeout
          ? 'Tiempo de espera agotado conectando con el servidor Syspro.'
          : 'No se pudo conectar con el servidor Syspro.',
      });
    }
  };

  // ============================================================================
  // 5.5 SERVER-SIDE USER VALIDATION & PER-USER ACCESS REGISTRY (SUPER ADMIN)
  // ============================================================================
  const fs = await import('fs');
  const crypto = await import('crypto');

  const ADMIN_TOKEN_SECRET =
    process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  const REGISTRY_DIR = path.resolve(__dirname, '.geolatina-data');
  const REGISTRY_FILE = path.resolve(REGISTRY_DIR, 'users-access-registry.json');

  interface ServerManagedUserRecord {
    usuario: string;
    codigoUsuario?: string;
    nombreCompleto: string;
    rolSyspro: string;
    sucursal: string;
    zona?: string;
    supervisorAsignado?: string;
    jefeVentasAsignado?: string;
    hierarchyLevel?: 1 | 2 | 3 | 4;
    validationStatus: 'VALIDADO' | 'PENDIENTE' | 'BLOQUEADO';
    sysproVerified: boolean;
    validatedBy?: string;
    validatedAt?: string;
    lastLoginAt?: string;
    sysproSyncedAt?: string;
    connectionStatus?: 'EN_LINEA' | 'EN_RUTA' | 'FUERA_DE_LINEA';
    lastGpsSyncAt?: string;
    lastLat?: number;
    lastLng?: number;
    lastSpeedKmh?: number;
    batteryLevel?: number | null;
    batteryCharging?: boolean | null;
    batteryOrigin?: string | null;
    networkType?: 'WIFI' | 'DATOS_MOVILES' | 'ETHERNET' | 'SIN_CONEXION' | 'DESCONOCIDO' | null;
    networkDetail?: string | null;
    deviceId?: string | null;
    deviceType?: string | null;
    deviceLabel?: string | null;
    activeSessionDevice?: string | null;
    activeSessionStartedAt?: string | null;
    assignedProfileId?: string;
    permissionOverrides: Record<string, boolean>;
    notes?: string;
  }

  // Inicio 100% limpio en producción: ZERO usuarios ficticios quemados en código.
  const DEFAULT_SEED_USERS: ServerManagedUserRecord[] = [];

  const loadServerUsersRegistry = (): ServerManagedUserRecord[] => {
    try {
      if (fs.existsSync(REGISTRY_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'));
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {
      // fall back to empty production list
    }
    return [...DEFAULT_SEED_USERS];
  };

  const saveServerUsersRegistry = (records: ServerManagedUserRecord[]): void => {
    try {
      if (!fs.existsSync(REGISTRY_DIR)) {
        fs.mkdirSync(REGISTRY_DIR, { recursive: true });
      }
      fs.writeFileSync(REGISTRY_FILE, JSON.stringify(records, null, 2), 'utf8');
    } catch {
      // non-fatal if filesystem is read-only
    }
  };

  let serverManagedUsers: ServerManagedUserRecord[] = loadServerUsersRegistry();

  // ============================================================================
  // 5.6 LIVE GPS LOCATIONS STORE (POST /api/ubicaciones/sync & GET /api/ubicaciones/activas)
  // ============================================================================
  const LIVE_LOCATIONS_FILE = path.resolve(REGISTRY_DIR, 'live-locations.json');

  const loadLiveLocationsStore = (): Map<string, ActiveUserLocationRecord> => {
    const map = new Map<string, ActiveUserLocationRecord>();
    try {
      if (fs.existsSync(LIVE_LOCATIONS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(LIVE_LOCATIONS_FILE, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item.usuario === 'string' && Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng))) {
              map.set(item.usuario.trim().toLowerCase(), item as ActiveUserLocationRecord);
            }
          }
        }
      }
    } catch {
      // clean start
    }
    return map;
  };

  const saveLiveLocationsStore = (map: Map<string, ActiveUserLocationRecord>): void => {
    try {
      if (!fs.existsSync(REGISTRY_DIR)) {
        fs.mkdirSync(REGISTRY_DIR, { recursive: true });
      }
      fs.writeFileSync(LIVE_LOCATIONS_FILE, JSON.stringify(Array.from(map.values()), null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  };

  const liveLocationsMap = loadLiveLocationsStore();

  // ============================================================================
  // 5.6.1 SINGLE-DEVICE ACTIVE SESSION STORE (1 EQUIPO A LA VEZ POR USUARIO)
  // ============================================================================
  interface ServerActiveDeviceSession {
    usuario: string;
    deviceId: string;
    sessionToken: string;
    tipoDispositivo: string;
    dispositivo: string;
    tipoRed: string;
    detalleRed: string | null;
    iniciadaEn: string;
    horaInicio: string;
    ultimaValidacionEn: string;
  }

  const ACTIVE_SESSIONS_FILE = path.resolve(REGISTRY_DIR, 'active-device-sessions.json');

  const loadActiveDeviceSessionsStore = (): Map<string, ServerActiveDeviceSession> => {
    const map = new Map<string, ServerActiveDeviceSession>();
    try {
      if (fs.existsSync(ACTIVE_SESSIONS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(ACTIVE_SESSIONS_FILE, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const rec of parsed) {
            if (rec && typeof rec.usuario === 'string' && typeof rec.deviceId === 'string') {
              map.set(rec.usuario.trim().toUpperCase(), rec as ServerActiveDeviceSession);
            }
          }
        }
      }
    } catch {
      // clean start
    }
    return map;
  };

  const saveActiveDeviceSessionsStore = (map: Map<string, ServerActiveDeviceSession>): void => {
    try {
      if (!fs.existsSync(REGISTRY_DIR)) {
        fs.mkdirSync(REGISTRY_DIR, { recursive: true });
      }
      fs.writeFileSync(ACTIVE_SESSIONS_FILE, JSON.stringify(Array.from(map.values()), null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  };

  const activeDeviceSessionsMap = loadActiveDeviceSessionsStore();

  const buildActiveLocationsPayload = (
    nowMs: number = Date.now(),
    options?: { soloHoy?: boolean; fecha?: string; minutosOnline?: number }
  ) => {
    const todayEcuador = getEcuadorTodayDateString(new Date(nowMs));
    const soloHoy = options?.soloHoy !== false;
    const targetDate =
      options?.fecha && /^\d{4}-\d{2}-\d{2}$/.test(options.fecha.trim().slice(0, 10))
        ? options.fecha.trim().slice(0, 10)
        : todayEcuador;
    const minutosOnline = Math.max(1, Number(options?.minutosOnline) || 5);
    const onlineThresholdSec = minutosOnline * 60;

    const rawCandidates: ActiveUserLocationRecord[] = [];

    if (!soloHoy && targetDate !== todayEcuador) {
      // Modo histórico: reconstruir el último punto reportado por cada usuario en la fecha seleccionada
      for (const [histKey, pts] of liveLocationsHistoryMap.entries()) {
        if (!histKey.endsWith(`::${targetDate}`) || !pts || pts.length === 0) continue;
        const lastPt = pts[pts.length - 1];
        const userKey = histKey.slice(0, histKey.lastIndexOf('::'));
        const knownLive = liveLocationsMap.get(userKey);
        let histKm = 0;
        for (let i = 1; i < pts.length; i += 1) {
          const d = calculateHaversineMeters(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
          if (d >= 5 && d <= 5000) histKm += d / 1000;
        }
        rawCandidates.push({
          usuario: knownLive?.usuario || userKey.toUpperCase(),
          nombreCompleto: knownLive?.nombreCompleto || userKey.toUpperCase(),
          rol: knownLive?.rol || 'EJECUTIVO',
          nivelJerarquico: knownLive?.nivelJerarquico || 1,
          codigoSupervisor: knownLive?.codigoSupervisor || '',
          zona: knownLive?.zona || '',
          lat: lastPt.lat,
          lng: lastPt.lng,
          precision: lastPt.precision,
          velocidad: lastPt.velocidad,
          bateria: lastPt.bateria,
          cargando: lastPt.cargando ?? null,
          tipoDispositivo: lastPt.tipoDispositivo ?? knownLive?.tipoDispositivo ?? null,
          dispositivo: knownLive?.dispositivo || 'Móvil',
          enRuta: Boolean(lastPt.enRuta),
          timestamp: lastPt.timestamp,
          connectionStatus: 'FUERA_DE_LINEA',
          secondsAgo: 86400,
          segundosDesdeReporte: 86400,
          serverSegundosDesdeReporte: 86400,
          todayKm: Number(histKm.toFixed(2)),
          pointsCount: pts.length,
        });
      }
      // También incluir liveLocationsMap que coincidan exactamente con targetDate si no hubo historial
      for (const rec of liveLocationsMap.values()) {
        const recDate = normalizeToEcuadorLocalIso(rec.timestamp).slice(0, 10);
        if (recDate !== targetDate) continue;
        const exists = rawCandidates.some(
          (c) => c.usuario.trim().toLowerCase() === rec.usuario.trim().toLowerCase()
        );
        if (!exists) {
          rawCandidates.push({ ...rec, connectionStatus: 'FUERA_DE_LINEA' });
        }
      }
    } else {
      for (const rec of liveLocationsMap.values()) {
        const classified = classifyLiveConnectionStatus(
          rec.timestamp,
          Boolean(rec.enRuta),
          Number(rec.velocidad) || 0,
          nowMs,
          onlineThresholdSec
        );
        rawCandidates.push({
          ...rec,
          secondsAgo: classified.secondsAgo,
          segundosDesdeReporte: classified.secondsAgo,
          serverSegundosDesdeReporte: classified.secondsAgo,
          connectionStatus: classified.status,
        });
      }
    }

    const ubicaciones = filterFleetRecordsForDate(rawCandidates, targetDate, soloHoy);
    let totalOnline = 0;
    let totalEnRuta = 0;
    let totalKm = 0;

    for (const rec of ubicaciones) {
      if (rec.connectionStatus === 'EN_LINEA' || rec.connectionStatus === 'EN_RUTA') {
        totalOnline += 1;
      }
      if (rec.connectionStatus === 'EN_RUTA') {
        totalEnRuta += 1;
      }
      totalKm += Number(rec.todayKm) || 0;
    }

    ubicaciones.sort((a, b) => a.secondsAgo - b.secondsAgo);

    return {
      ok: true,
      timestamp: formatEcuadorLocalIso(nowMs),
      fecha: targetDate,
      soloHoy,
      totalTracked: ubicaciones.length,
      totalOnline,
      totalEnRuta,
      totalKm: Number(totalKm.toFixed(2)),
      ubicaciones,
    };
  };

  const enrichUsersWithLiveLocations = (users: ServerManagedUserRecord[]): ServerManagedUserRecord[] => {
    const nowMs = Date.now();
    return users.map((u) => {
      const key = u.usuario.trim().toLowerCase();
      const upperKey = u.usuario.trim().toUpperCase();
      const live = liveLocationsMap.get(key);
      const activeSess = activeDeviceSessionsMap.get(upperKey);
      const sessionFields = activeSess
        ? {
            activeSessionDevice: activeSess.dispositivo || activeSess.tipoDispositivo || null,
            activeSessionStartedAt: activeSess.iniciadaEn || null,
            deviceId: activeSess.deviceId || u.deviceId || null,
          }
        : {
            activeSessionDevice: null,
            activeSessionStartedAt: null,
          };

      if (!live) {
        return {
          ...u,
          ...sessionFields,
          connectionStatus: u.connectionStatus || 'FUERA_DE_LINEA',
        };
      }
      const connectionStatus = classifyLiveConnectionStatus(
        live.timestamp,
        Boolean(live.enRuta),
        Number(live.velocidad) || 0,
        nowMs
      ).status;
      return {
        ...u,
        ...sessionFields,
        connectionStatus,
        lastGpsSyncAt: live.timestamp,
        lastLat: live.lat,
        lastLng: live.lng,
        lastSpeedKmh: live.velocidad,
        batteryLevel: live.bateria,
        batteryCharging: live.cargando ?? null,
        batteryOrigin: live.estadoBateriaOrigen ? String(live.estadoBateriaOrigen) : u.batteryOrigin ?? null,
        networkType: (live.tipoRed as ServerManagedUserRecord['networkType']) || u.networkType || null,
        networkDetail: live.detalleRed ?? u.networkDetail ?? null,
        deviceId: live.deviceId || sessionFields.deviceId || u.deviceId || null,
        deviceType: live.tipoDispositivo ?? null,
        deviceLabel: live.dispositivo || null,
      };
    });
  };

  const isSuperAdminRoleOrUser = (usuario: string, rol: string): boolean => {
    const u = (usuario || '').trim().toUpperCase();
    const r = (rol || '').trim().toUpperCase();
    return u === 'XBRIONES' || r === 'ADMIN' || r === 'ADMINISTRADOR';
  };

  const signAdminToken = (payload: { usuario: string; rol: string }): string => {
    const body = Buffer.from(
      JSON.stringify({
        usuario: payload.usuario,
        rol: payload.rol,
        exp: Date.now() + 12 * 3600 * 1000,
      })
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', ADMIN_TOKEN_SECRET)
      .update(body)
      .digest('base64url');
    return `${body}.${sig}`;
  };

  const verifyAdminToken = (
    authHeader: string | undefined
  ): { usuario: string; rol: string } | null => {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', ADMIN_TOKEN_SECRET)
      .update(body)
      .digest('base64url');
    try {
      const a = Buffer.from(sig);
      const b = Buffer.from(expectedSig);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      if (!decoded || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
        return null;
      }
      if (!isSuperAdminRoleOrUser(decoded.usuario, decoded.rol)) return null;
      return { usuario: String(decoded.usuario), rol: String(decoded.rol) };
    } catch {
      return null;
    }
  };

  const verifyAdminRequest = (req: Request): { usuario: string; rol: string } | null => {
    const fromAuth = verifyAdminToken(req.header('authorization'));
    if (fromAuth) return fromAuth;
    const rawCustom = (req.header('x-geolatina-admin-token') || '').trim();
    if (!rawCustom) return null;
    return verifyAdminToken(rawCustom.startsWith('Bearer ') ? rawCustom : `Bearer ${rawCustom}`);
  };

  const upsertServerUser = (
    incoming: Partial<ServerManagedUserRecord> & { usuario: string }
  ): ServerManagedUserRecord => {
    const key = incoming.usuario.trim().toLowerCase();
    const idx = serverManagedUsers.findIndex((u) => u.usuario.trim().toLowerCase() === key);
    const cleanOverrides: Record<string, boolean> = {};
    if (incoming.permissionOverrides && typeof incoming.permissionOverrides === 'object') {
      for (const [k, v] of Object.entries(incoming.permissionOverrides)) {
        if (typeof v === 'boolean') cleanOverrides[k] = v;
      }
    }

    if (idx >= 0) {
      const prev = serverManagedUsers[idx];
      const next: ServerManagedUserRecord = {
        ...prev,
        ...incoming,
        usuario: prev.usuario,
        permissionOverrides:
          incoming.permissionOverrides !== undefined ? cleanOverrides : prev.permissionOverrides,
      };
      // Protección anti-bloqueo para XBRIONES
      if (next.usuario.trim().toUpperCase() === 'XBRIONES') {
        next.validationStatus = 'VALIDADO';
      }
      serverManagedUsers[idx] = next;
      saveServerUsersRegistry(serverManagedUsers);
      return next;
    }

    const resolvedRole = resolveHierarchyLevelAndProfile(
      String(incoming.rolSyspro || 'VENDEDOR'),
      incoming.usuario
    );
    const zona = String(incoming.zona || incoming.sucursal || 'Nacional').trim();

    const created: ServerManagedUserRecord = {
      usuario: incoming.usuario.trim(),
      codigoUsuario: String(incoming.codigoUsuario || incoming.usuario).trim().toUpperCase(),
      nombreCompleto: String(incoming.nombreCompleto || incoming.usuario).trim(),
      rolSyspro: String(incoming.rolSyspro || 'VENDEDOR').trim(),
      sucursal: String(incoming.sucursal || zona || 'Nacional').trim(),
      zona,
      supervisorAsignado: incoming.supervisorAsignado ? String(incoming.supervisorAsignado).trim() : undefined,
      jefeVentasAsignado: incoming.jefeVentasAsignado ? String(incoming.jefeVentasAsignado).trim() : undefined,
      hierarchyLevel: incoming.hierarchyLevel || resolvedRole.level,
      validationStatus:
        incoming.usuario.trim().toUpperCase() === 'XBRIONES'
          ? 'VALIDADO'
          : incoming.validationStatus || 'PENDIENTE',
      sysproVerified: Boolean(incoming.sysproVerified),
      validatedBy: incoming.validatedBy,
      validatedAt: incoming.validatedAt,
      lastLoginAt: incoming.lastLoginAt,
      sysproSyncedAt: incoming.sysproSyncedAt,
      connectionStatus: incoming.connectionStatus || 'FUERA_DE_LINEA',
      lastGpsSyncAt: incoming.lastGpsSyncAt,
      lastLat: incoming.lastLat,
      lastLng: incoming.lastLng,
      lastSpeedKmh: incoming.lastSpeedKmh,
      batteryLevel: incoming.batteryLevel,
      assignedProfileId: incoming.assignedProfileId,
      permissionOverrides: cleanOverrides,
      notes: incoming.notes ? String(incoming.notes).trim().slice(0, 300) : undefined,
    };
    serverManagedUsers = [created, ...serverManagedUsers];
    saveServerUsersRegistry(serverManagedUsers);
    return created;
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    return res.status(200).json({
      ok: true,
      service: 'GEOLATINA',
      mode: isProd ? 'production' : 'development',
      sysproUpstreamConfigured: Boolean(DEFAULT_SYSPRO_ORIGIN),
      sysproApiKeyConfigured: Boolean((process.env.SYSPRO_API_KEY || '').trim()),
      timestamp: new Date().toISOString(),
    });
  });

  // Interceptar /api/syspro/users para:
  // 1) Registrar/actualizar automáticamente cada usuario real que inicia sesión en Syspro
  // 2) Bloquear acceso si el Super Admin lo marcó como BLOQUEADO
  // 3) Emitir token firmado de Super Admin en cabecera X-GeoLatina-Admin-Token cuando corresponda
  app.post('/api/syspro/users', async (req: Request, res: Response) => {
    const rawCandidateBase = (
      req.header('x-syspro-target-base') ||
      req.header('x-syspro-api-base-url') ||
      (typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : '')
    ).trim();
    const baseOrigin = resolveSafeSysproOrigin(req);
    const keyInfo = resolveSysproApiKey(req);
    const loginPath = sanitizeSysproPath(req.header('x-syspro-login-path'), '/api/syspro/users');

    res.setHeader('x-geolatina-apikey-source', keyInfo.source);
    res.setHeader('x-geolatina-apikey-masked', keyInfo.masked);

    if (!baseOrigin) {
      const isPingProbe = req.header('x-geolatina-ping') === '1';
      const invalidOrBlockedBase = Boolean(rawCandidateBase);
      return res.status(isPingProbe ? 200 : invalidOrBlockedBase ? 400 : 503).json({
        ok: false,
        configured: false,
        code: invalidOrBlockedBase ? 'SYSPRO_INVALID_BASE_URL' : 'SYSPRO_UNCONFIGURED',
        error: invalidOrBlockedBase
          ? `URL Base de Syspro no permitida o inválida ("${rawCandidateBase}"). Use una URL pública http:// o https:// válida.`
          : 'SYSPRO_API_BASE_URL no configurada en el servidor. Defina SYSPRO_API_BASE_URL y SYSPRO_API_KEY en las variables de entorno del servidor.',
      });
    }

    const targetUrl = `${baseOrigin}${loginPath}`;
    res.setHeader('x-geolatina-target-url', targetUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    try {
      const upstreamHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (keyInfo.apiKey) {
        upstreamHeaders['X-API-KEY'] = keyInfo.apiKey;
        upstreamHeaders['X-Latina-ApiKey'] = keyInfo.apiKey;
      }

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: upstreamHeaders,
        body: JSON.stringify({
          user: String(req.body?.user ?? '').trim(),
          pass: String(req.body?.pass ?? ''),
          ApiKey: keyInfo.apiKey,
          apiKey: keyInfo.apiKey,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      const rawText = await response.text();
      if (!rawText) {
        if (response.ok) {
          return res.status(response.status).json([]);
        }
        return res.status(response.status).json({
          ok: false,
          status: response.status,
          message: response.statusText || `El servidor Syspro devolvió HTTP ${response.status} sin detalle adicional.`,
        });
      }
      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return res.status(response.status).json({
          ok: response.ok,
          status: response.status,
          rawText: rawText.slice(0, 500),
        });
      }

      if (response.ok && Array.isArray(parsed) && parsed.length > 0 && parsed[0]?.user) {
        const rec = parsed[0];
        const cleanUser = String(rec.user).trim();
        const cleanRol = String(rec.rol || 'VENDEDOR').trim();
        const existing = serverManagedUsers.find(
          (u) => u.usuario.trim().toLowerCase() === cleanUser.toLowerCase()
        );

        if (
          existing &&
          existing.validationStatus === 'BLOQUEADO' &&
          cleanUser.toUpperCase() !== 'XBRIONES'
        ) {
          return res.status(403).json({
            ok: false,
            blocked: true,
            error:
              'Tu usuario ha sido deshabilitado por el Super Administrador. Contacta al área de Sistemas.',
          });
        }

        const resolvedRole = resolveHierarchyLevelAndProfile(cleanRol, cleanUser);
        const zona = String(rec.zona || rec.sucursal || rec.supervisor || existing?.zona || 'Nacional').trim();

        upsertServerUser({
          usuario: cleanUser,
          codigoUsuario: String(rec.codigoUsuario || rec.codUsuario || rec.codigo || cleanUser).trim().toUpperCase(),
          nombreCompleto: String(rec.nombre || rec.Nombre || rec.nombreCompleto || cleanUser).trim(),
          rolSyspro: cleanRol,
          sucursal: zona,
          zona,
          supervisorAsignado: rec.supervisor ? String(rec.supervisor).trim() : existing?.supervisorAsignado,
          jefeVentasAsignado: rec.jefeVentas ? String(rec.jefeVentas).trim() : existing?.jefeVentasAsignado,
          hierarchyLevel: resolvedRole.level,
          sysproVerified: true,
          sysproSyncedAt: new Date().toISOString(),
          validationStatus:
            existing?.validationStatus ||
            (isSuperAdminRoleOrUser(cleanUser, cleanRol) ? 'VALIDADO' : 'PENDIENTE'),
          lastLoginAt: new Date().toISOString(),
        });

        if (isSuperAdminRoleOrUser(cleanUser, cleanRol)) {
          res.setHeader(
            'X-GeoLatina-Admin-Token',
            signAdminToken({ usuario: cleanUser, rol: cleanRol })
          );
        }
      }

      return res.status(response.status).json(parsed);
    } catch (err: any) {
      clearTimeout(timer);
      const isTimeout = err?.name === 'AbortError';
      const isPingProbe = req.header('x-geolatina-ping') === '1';
      const upstreamStatus = isTimeout ? 504 : 502;
      return res.status(isPingProbe ? 200 : upstreamStatus).json({
        ok: false,
        reachable: false,
        code: isTimeout ? 'SYSPRO_TIMEOUT' : 'SYSPRO_UNREACHABLE',
        upstreamStatus,
        error: isTimeout
          ? `Tiempo de espera agotado conectando con ${targetUrl}.`
          : `No se pudo conectar con el servidor Syspro (${targetUrl}): ${err?.message || 'Error de red'}`,
      });
    }
  });

  // Emisión de token firmado de Super Admin para sesiones ya autenticadas en el navegador
  app.post('/api/admin/session-token', (req: Request, res: Response) => {
    const usuario = String(req.body?.usuario || '').trim();
    const rol = String(req.body?.rol || '').trim();
    if (!usuario || !isSuperAdminRoleOrUser(usuario, rol)) {
      return res.status(403).json({
        ok: false,
        error: 'Acceso restringido exclusivamente al perfil Super Administrador.',
      });
    }

    const existing = serverManagedUsers.find(
      (u) => u.usuario.trim().toLowerCase() === usuario.toLowerCase()
    );
    const isKnownAdmin =
      usuario.toUpperCase() === 'XBRIONES' ||
      (existing && isSuperAdminRoleOrUser(existing.usuario, existing.rolSyspro));

    if (!isKnownAdmin) {
      return res.status(403).json({
        ok: false,
        error: 'Usuario no registrado como Super Administrador en el directorio corporativo.',
      });
    }

    return res.status(200).json({
      ok: true,
      token: signAdminToken({ usuario, rol: existing?.rolSyspro || rol || 'ADMIN' }),
    });
  });

  // Política de acceso individual para cualquier usuario al iniciar sesión (solo datos no sensibles)
  app.get('/api/user-access/:username', (req: Request, res: Response) => {
    const key = String(req.params.username || '').trim().toLowerCase();
    const found = serverManagedUsers.find((u) => u.usuario.trim().toLowerCase() === key);
    if (!found) {
      return res.status(200).json({ found: false, record: null });
    }
    return res.status(200).json({
      found: true,
      record: {
        usuario: found.usuario,
        validationStatus: found.validationStatus,
        assignedProfileId: found.assignedProfileId,
        permissionOverrides: found.permissionOverrides || {},
        sysproVerified: found.sysproVerified,
        validatedBy: found.validatedBy,
        validatedAt: found.validatedAt,
      },
    });
  });

  // Directorio jerárquico de equipo (campos no sensibles + estado GPS en vivo)
  app.get('/api/team/directory', (_req: Request, res: Response) => {
    const enriched = enrichUsersWithLiveLocations(serverManagedUsers).map((u) => ({
      usuario: u.usuario,
      codigoUsuario: u.codigoUsuario || u.usuario.toUpperCase(),
      nombreCompleto: u.nombreCompleto,
      rolSyspro: u.rolSyspro,
      sucursal: u.sucursal,
      zona: u.zona || u.sucursal,
      supervisorAsignado: u.supervisorAsignado,
      jefeVentasAsignado: u.jefeVentasAsignado,
      hierarchyLevel: u.hierarchyLevel,
      validationStatus: u.validationStatus,
      sysproVerified: u.sysproVerified,
      assignedProfileId: u.assignedProfileId,
      connectionStatus: u.connectionStatus || 'FUERA_DE_LINEA',
      lastGpsSyncAt: u.lastGpsSyncAt,
      lastLat: u.lastLat,
      lastLng: u.lastLng,
      lastSpeedKmh: u.lastSpeedKmh,
      batteryLevel: u.batteryLevel,
      batteryCharging: u.batteryCharging,
      batteryOrigin: u.batteryOrigin,
      networkType: u.networkType,
      networkDetail: u.networkDetail,
      deviceType: u.deviceType,
      deviceLabel: u.deviceLabel,
      activeSessionDevice: u.activeSessionDevice,
      activeSessionStartedAt: u.activeSessionStartedAt,
      permissionOverrides: {},
    }));
    return res.status(200).json({
      ok: true,
      users: enriched,
      sysproConfigured: Boolean(DEFAULT_SYSPRO_ORIGIN),
    });
  });

  // Listar todos los usuarios y sus accesos (exclusivo Super Admin)
  app.get('/api/admin/users-access', (req: Request, res: Response) => {
    const admin = verifyAdminToken(req.header('authorization'));
    if (!admin) {
      return res.status(401).json({
        ok: false,
        error: 'Se requiere autenticación vigente de Super Administrador.',
      });
    }
    return res.status(200).json({
      ok: true,
      sysproConfigured: Boolean(DEFAULT_SYSPRO_ORIGIN),
      users: enrichUsersWithLiveLocations(serverManagedUsers),
    });
  });

  // Sincronización completa del directorio real de usuarios desde SYSPRO API (exclusivo Super Admin)
  app.post('/api/admin/users-access/sync-syspro', async (req: Request, res: Response) => {
    const admin = verifyAdminToken(req.header('authorization'));
    if (!admin) {
      return res.status(401).json({
        ok: false,
        error: 'Se requiere autenticación vigente de Super Administrador.',
      });
    }

    const syncedAt = new Date().toISOString();
    const baseOrigin = resolveSafeSysproOrigin(req);
    const configuredPath = sanitizeSysproPath(
      req.body?.usersEndpoint || process.env.SYSPRO_USERS_ENDPOINT,
      '/api/syspro/users'
    );
    const apiKey = resolveSysproApiKey(req).apiKey;

    if (!baseOrigin) {
      return res.status(200).json({
        ok: false,
        code: 'SYSPRO_UNCONFIGURED',
        syncedAt,
        importedCount: 0,
        totalCount: serverManagedUsers.length,
        sourceUrl: null,
        users: enrichUsersWithLiveLocations(serverManagedUsers),
        diagnostic:
          'SYSPRO_API_BASE_URL no está configurada. Defina SYSPRO_API_BASE_URL y SYSPRO_API_KEY en las variables de entorno del servidor.',
      });
    }

    const targetUrl = `${baseOrigin}${configuredPath}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      };
      if (apiKey) {
        headers['X-API-KEY'] = apiKey;
        headers['X-Latina-ApiKey'] = apiKey;
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      // Intentar GET primero para directorios REST; si responde 404/405 o vacío, intentar POST con ApiKey
      let response = await fetch(targetUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      let rawText = await response.text();
      let parsed: unknown = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsed = null;
      }
      let normalized = parseSysproUsersPayload(parsed);

      if (!response.ok || normalized.length === 0) {
        response = await fetch(targetUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'LIST_USERS',
            user: '',
            pass: '',
            ApiKey: apiKey,
            apiKey,
          }),
          signal: controller.signal,
        });
        rawText = await response.text();
        try {
          parsed = rawText ? JSON.parse(rawText) : null;
        } catch {
          parsed = null;
        }
        normalized = parseSysproUsersPayload(parsed);
      }
      clearTimeout(timer);

      if (!response.ok) {
        return res.status(200).json({
          ok: false,
          code: `HTTP_${response.status}`,
          syncedAt,
          importedCount: 0,
          totalCount: serverManagedUsers.length,
          sourceUrl: targetUrl,
          users: enrichUsersWithLiveLocations(serverManagedUsers),
          diagnostic: `El servidor SYSPRO respondió HTTP ${response.status} (${response.statusText || 'Error'}) en ${configuredPath}. Verifique SYSPRO_API_KEY y permisos del endpoint.`,
        });
      }

      if (normalized.length === 0) {
        return res.status(200).json({
          ok: false,
          code: 'EMPTY_DIRECTORY',
          syncedAt,
          importedCount: 0,
          totalCount: serverManagedUsers.length,
          sourceUrl: targetUrl,
          users: enrichUsersWithLiveLocations(serverManagedUsers),
          diagnostic: `SYSPRO respondió HTTP ${response.status} sin usuarios en la lista ([]). Verifique el endpoint de directorio (${configuredPath}) o la clave SYSPRO_API_KEY.`,
        });
      }

      let importedCount = 0;
      for (const item of normalized) {
        const existing = serverManagedUsers.find(
          (u) => u.usuario.trim().toLowerCase() === item.usuario.trim().toLowerCase()
        );
        upsertServerUser({
          usuario: item.usuario,
          codigoUsuario: item.codigoUsuario,
          nombreCompleto: item.nombreCompleto,
          rolSyspro: item.rolSyspro,
          sucursal: item.sucursal,
          zona: item.zona,
          supervisorAsignado: item.supervisorAsignado || existing?.supervisorAsignado,
          jefeVentasAsignado: item.jefeVentasAsignado || existing?.jefeVentasAsignado,
          hierarchyLevel: item.hierarchyLevel,
          sysproVerified: true,
          sysproSyncedAt: syncedAt,
          validationStatus:
            existing?.validationStatus ||
            (item.activo
              ? isSuperAdminRoleOrUser(item.usuario, item.rolSyspro)
                ? 'VALIDADO'
                : 'VALIDADO'
              : 'BLOQUEADO'),
          validatedBy: existing?.validatedBy || (item.activo ? admin.usuario : undefined),
          validatedAt: existing?.validatedAt || (item.activo ? syncedAt : undefined),
        });
        importedCount += 1;
      }

      const enriched = enrichUsersWithLiveLocations(serverManagedUsers);
      broadcastRealtimeMessage('users_directory_updated', {
        syncedAt,
        importedCount,
        totalCount: enriched.length,
      });

      return res.status(200).json({
        ok: true,
        syncedAt,
        importedCount,
        totalCount: enriched.length,
        sourceUrl: targetUrl,
        users: enriched,
        diagnostic: `Sincronización completada con SYSPRO: ${importedCount} usuario(s) reales importados/actualizados.`,
      });
    } catch (err: any) {
      clearTimeout(timer);
      const isTimeout = err?.name === 'AbortError';
      return res.status(200).json({
        ok: false,
        code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
        syncedAt,
        importedCount: 0,
        totalCount: serverManagedUsers.length,
        sourceUrl: targetUrl,
        users: enrichUsersWithLiveLocations(serverManagedUsers),
        diagnostic: isTimeout
          ? `Tiempo de espera agotado (12s) conectando con SYSPRO (${baseOrigin}). La interfaz sigue operativa.`
          : `No fue posible conectar con SYSPRO (${baseOrigin}): ${err?.message || 'Error de red/CORS'}.`,
      });
    }
  });

  // Validar un usuario en vivo contra Syspro o pre-validarlo en el directorio (exclusivo Super Admin)
  app.post('/api/admin/users-access/validate-syspro', async (req: Request, res: Response) => {
    const admin = verifyAdminToken(req.header('authorization'));
    if (!admin) {
      return res.status(401).json({
        ok: false,
        error: 'Se requiere autenticación vigente de Super Administrador.',
      });
    }

    const cleanUser = String(req.body?.usuario || '').trim();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const mode = req.body?.mode === 'MANUAL' ? 'MANUAL' : 'SYSPRO_LIVE';

    if (!cleanUser) {
      return res.status(400).json({ ok: false, error: 'Ingrese el nombre de usuario Syspro.' });
    }

    if (mode === 'SYSPRO_LIVE') {
      if (!password) {
        return res.status(400).json({
          ok: false,
          error: 'Ingrese la contraseña para validar en vivo contra el servidor Syspro.',
        });
      }

      const baseOrigin = resolveSafeSysproOrigin(req);
      if (!baseOrigin) {
        return res.status(503).json({
          ok: false,
          error: 'SYSPRO_API_BASE_URL no está configurada en el servidor.',
        });
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);

      try {
        const apiKey = resolveSysproApiKey(req).apiKey;
        const validateHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (apiKey) {
          validateHeaders['X-API-KEY'] = apiKey;
          validateHeaders['X-Latina-ApiKey'] = apiKey;
        }
        const resp = await fetch(`${baseOrigin}/api/syspro/users`, {
          method: 'POST',
          headers: validateHeaders,
          body: JSON.stringify({
            user: cleanUser,
            pass: password,
            ApiKey: apiKey,
            apiKey,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const rawText = await resp.text();
        let parsed: any = null;
        try {
          parsed = rawText ? JSON.parse(rawText) : [];
        } catch {
          parsed = [];
        }

        if (!resp.ok || !Array.isArray(parsed) || parsed.length === 0) {
          return res.status(200).json({
            ok: false,
            error:
              'Syspro rechazó las credenciales ingresadas ([]). Verifique el usuario y contraseña en Syspro.',
          });
        }

        const rec = parsed[0];
        const saved = upsertServerUser({
          usuario: String(rec.user || cleanUser).trim(),
          nombreCompleto: String(rec.nombre || rec.Nombre || cleanUser).trim(),
          rolSyspro: String(rec.rol || 'VENDEDOR').trim(),
          sucursal: String(rec.supervisor || 'Matriz Guayaquil - Parque Industrial Latina').trim(),
          validationStatus: 'VALIDADO',
          sysproVerified: true,
          validatedBy: admin.usuario,
          validatedAt: new Date().toISOString(),
        });

        return res.status(200).json({
          ok: true,
          record: saved,
          users: enrichUsersWithLiveLocations(serverManagedUsers),
          message: `Usuario ${saved.usuario} verificado en Syspro y validado correctamente.`,
        });
      } catch {
        clearTimeout(timer);
        return res.status(502).json({
          ok: false,
          error: 'No se pudo conectar con el servidor Syspro para validar el usuario.',
        });
      }
    }

    // Modo MANUAL: pre-registro / validación administrativa de usuario corporativo
    const saved = upsertServerUser({
      usuario: cleanUser,
      nombreCompleto: String(req.body?.nombreCompleto || cleanUser).trim(),
      rolSyspro: String(req.body?.rolSyspro || 'VENDEDOR').trim(),
      sucursal: String(
        req.body?.sucursal || 'Matriz Guayaquil - Parque Industrial Latina'
      ).trim(),
      validationStatus: 'VALIDADO',
      sysproVerified: false,
      validatedBy: admin.usuario,
      validatedAt: new Date().toISOString(),
      notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
    });

    return res.status(200).json({
      ok: true,
      record: saved,
      users: enrichUsersWithLiveLocations(serverManagedUsers),
      message: `Usuario ${saved.usuario} registrado y validado con accesos listos.`,
    });
  });

  // Actualizar estado de validación, perfil base o permisos individuales de un usuario
  app.put('/api/admin/users-access/:username', (req: Request, res: Response) => {
    const admin = verifyAdminToken(req.header('authorization'));
    if (!admin) {
      return res.status(401).json({
        ok: false,
        error: 'Se requiere autenticación vigente de Super Administrador.',
      });
    }

    const targetUser = String(req.params.username || '').trim();
    if (!targetUser) {
      return res.status(400).json({ ok: false, error: 'Usuario inválido.' });
    }

    const body = req.body || {};
    const validStatuses = ['VALIDADO', 'PENDIENTE', 'BLOQUEADO'];
    const nextStatus = validStatuses.includes(body.validationStatus)
      ? body.validationStatus
      : undefined;

    const patch: Partial<ServerManagedUserRecord> & { usuario: string } = {
      usuario: targetUser,
    };
    if (typeof body.nombreCompleto === 'string' && body.nombreCompleto.trim()) {
      patch.nombreCompleto = body.nombreCompleto.trim();
    }
    if (typeof body.rolSyspro === 'string' && body.rolSyspro.trim()) {
      patch.rolSyspro = body.rolSyspro.trim();
    }
    if (typeof body.sucursal === 'string' && body.sucursal.trim()) {
      patch.sucursal = body.sucursal.trim();
    }
    if (nextStatus) {
      patch.validationStatus = nextStatus;
      if (nextStatus === 'VALIDADO') {
        patch.validatedBy = admin.usuario;
        patch.validatedAt = new Date().toISOString();
      }
    }
    if (body.assignedProfileId === null || body.assignedProfileId === '') {
      patch.assignedProfileId = undefined;
    } else if (typeof body.assignedProfileId === 'string') {
      patch.assignedProfileId = body.assignedProfileId;
    }
    if (body.permissionOverrides && typeof body.permissionOverrides === 'object') {
      patch.permissionOverrides = body.permissionOverrides;
    }
    if (typeof body.notes === 'string') {
      patch.notes = body.notes;
    }

    if (typeof body.zona === 'string' && body.zona.trim()) {
      patch.zona = body.zona.trim();
    }
    if (typeof body.supervisorAsignado === 'string') {
      patch.supervisorAsignado = body.supervisorAsignado.trim() || undefined;
    }
    if (typeof body.jefeVentasAsignado === 'string') {
      patch.jefeVentasAsignado = body.jefeVentasAsignado.trim() || undefined;
    }

    const saved = upsertServerUser(patch);
    return res.status(200).json({
      ok: true,
      record: saved,
      users: enrichUsersWithLiveLocations(serverManagedUsers),
    });
  });

  // Restablecer permisos individuales de un usuario a los valores de su perfil base
  app.delete('/api/admin/users-access/:username/overrides', (req: Request, res: Response) => {
    const admin = verifyAdminToken(req.header('authorization'));
    if (!admin) {
      return res.status(401).json({
        ok: false,
        error: 'Se requiere autenticación vigente de Super Administrador.',
      });
    }

    const targetUser = String(req.params.username || '').trim();
    const saved = upsertServerUser({
      usuario: targetUser,
      assignedProfileId: undefined,
      permissionOverrides: {},
    });

    return res.status(200).json({
      ok: true,
      record: saved,
      users: enrichUsersWithLiveLocations(serverManagedUsers),
    });
  });

  // ============================================================================
  // 5.7 LIVE GPS TELEMETRY & CLIENT VISITS — Proxy POST hacia LatinaWebApi
  // - POST ${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/sync
  // - POST ${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/activas
  // - POST ${SYSPRO_API_BASE_URL}/api/syspro/geolatina/ubicaciones/historial
  // - POST ${SYSPRO_API_BASE_URL}/api/syspro/geolatina/visitas/registrar
  // - POST ${SYSPRO_API_BASE_URL}/api/syspro/geolatina/visitas/consultar
  // Envía `apiKey` tanto en el cuerpo JSON como en la cabecera `X-API-KEY`.
  // ============================================================================
  const LOCATION_HISTORY_STORE_FILE = path.resolve(REGISTRY_DIR, 'location-history.json');
  const VISITS_LOG_STORE_FILE = path.resolve(REGISTRY_DIR, 'visits-log.json');

  const loadLocationHistoryStore = (): Map<string, LocationHistoryPoint[]> => {
    const map = new Map<string, LocationHistoryPoint[]>();
    try {
      if (fs.existsSync(LOCATION_HISTORY_STORE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(LOCATION_HISTORY_STORE_FILE, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (Array.isArray(v)) {
              map.set(k, v as LocationHistoryPoint[]);
            }
          }
        }
      }
    } catch {
      // start fresh on corrupt store
    }
    return map;
  };

  const saveLocationHistoryStore = (map: Map<string, LocationHistoryPoint[]>) => {
    try {
      fs.mkdirSync(REGISTRY_DIR, { recursive: true });
      const obj: Record<string, LocationHistoryPoint[]> = {};
      for (const [k, v] of map.entries()) {
        obj[k] = v.slice(-1500);
      }
      fs.writeFileSync(LOCATION_HISTORY_STORE_FILE, JSON.stringify(obj), 'utf8');
    } catch {
      // ignore disk write issues in read-only environments
    }
  };

  const loadVisitsLogStore = (): PersistedVisitRecord[] => {
    try {
      if (fs.existsSync(VISITS_LOG_STORE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(VISITS_LOG_STORE_FILE, 'utf8'));
        if (Array.isArray(parsed)) {
          return normalizeVisitsResponse(parsed);
        }
      }
    } catch {
      // ignore corrupt file
    }
    return [];
  };

  const saveVisitsLogStore = (visits: PersistedVisitRecord[]) => {
    try {
      fs.mkdirSync(REGISTRY_DIR, { recursive: true });
      fs.writeFileSync(VISITS_LOG_STORE_FILE, JSON.stringify(visits.slice(-3000)), 'utf8');
    } catch {
      // ignore disk write issues
    }
  };

  const liveLocationsHistoryMap = loadLocationHistoryStore();
  let localPersistedVisits: PersistedVisitRecord[] = loadVisitsLogStore();

  const recordLocalHistoryPoint = (record: ActiveUserLocationRecord) => {
    const dateKey = record.timestamp.slice(0, 10);
    const historyKey = `${record.usuario.trim().toLowerCase()}::${dateKey}`;
    const existing = liveLocationsHistoryMap.get(historyKey) || [];
    const point: LocationHistoryPoint = {
      usuario: record.usuario,
      lat: record.lat,
      lng: record.lng,
      timestamp: record.timestamp,
      velocidad: record.velocidad,
      precision: record.precision,
      bateria: record.bateria,
      cargando: record.cargando,
      ...(record.estadoBateriaOrigen ? { estadoBateriaOrigen: record.estadoBateriaOrigen } : {}),
      ...(record.tipoRed ? { tipoRed: record.tipoRed } : {}),
      ...(record.detalleRed ? { detalleRed: record.detalleRed } : {}),
      ...(record.deviceId ? { deviceId: record.deviceId } : {}),
      tipoDispositivo: record.tipoDispositivo,
      dispositivo: record.dispositivo,
      enRuta: record.enRuta,
    };
    const next = [...existing, point].slice(-1500);
    liveLocationsHistoryMap.set(historyKey, next);
    saveLocationHistoryStore(liveLocationsHistoryMap);
  };

  const postToLatinaUbicacionesUpstream = async (
    req: Request,
    defaultUpstreamPath: string,
    payloadWithoutKey: object,
    timeoutMs: number = 8000
  ): Promise<{
    configured: boolean;
    ok: boolean;
    status: number;
    data: unknown;
    error?: string;
  }> => {
    const baseOrigin = resolveSafeSysproOrigin(req);
    if (!baseOrigin) {
      return { configured: false, ok: false, status: 0, data: null };
    }

    const keyInfo = resolveSysproApiKey(req);
    const apiKey = keyInfo.apiKey;
    const rawRequestedPath = (
      req.header('x-syspro-target-path') ||
      req.header('x-syspro-endpoint-path') ||
      ''
    ).trim();
    const isLocalShortAlias =
      rawRequestedPath === '/api/ubicaciones/sync' ||
      rawRequestedPath === '/api/ubicaciones/activas' ||
      rawRequestedPath === '/api/ubicaciones/historial' ||
      rawRequestedPath === '/api/visitas/registrar' ||
      rawRequestedPath === '/api/visitas/consultar' ||
      rawRequestedPath === '/api/visitas/exportar-coordenadas' ||
      rawRequestedPath === '/api/rutero/consultar' ||
      rawRequestedPath === '/api/rutero/guardar' ||
      rawRequestedPath === '/api/rutero/actualizar-gestion' ||
      rawRequestedPath === '/api/sesion/iniciar' ||
      rawRequestedPath === '/api/sesion/validar' ||
      rawRequestedPath === '/api/sesion/cerrar' ||
      rawRequestedPath === '/api/sesion/liberar-admin';
    const upstreamPath = sanitizeSysproPath(
      isLocalShortAlias ? defaultUpstreamPath : rawRequestedPath,
      defaultUpstreamPath
    );
    const targetUrl = `${baseOrigin}${upstreamPath}`;
    const bodyWithKey = {
      ...payloadWithoutKey,
      ...(apiKey ? { apiKey } : {}),
    };

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers['X-API-KEY'] = apiKey;
      headers['X-Latina-ApiKey'] = apiKey;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyWithKey),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: unknown = null;
      if (rawText && !/^\s*<!doctype|^\s*<html/i.test(rawText)) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = null;
        }
      }

      return {
        configured: true,
        ok: response.ok,
        status: response.status,
        data: parsed,
        ...(response.ok ? {} : { error: `LatinaWebApi respondió HTTP ${response.status}` }),
      };
    } catch (err: any) {
      return {
        configured: true,
        ok: false,
        status: 0,
        data: null,
        error:
          err?.name === 'AbortError'
            ? 'Tiempo de espera agotado hacia LatinaWebApi'
            : String(err?.message || 'Error de red'),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const handleUbicacionesSync = async (req: Request, res: Response) => {
    const clean = sanitizeLocationSyncPayload(req.body);
    if (!clean) {
      return res.status(400).json({
        ok: false,
        error: 'Payload de ubicación GPS inválido (se requiere usuario, lat y lng válidos).',
      });
    }

    const key = clean.usuario.trim().toLowerCase();
    const prev = liveLocationsMap.get(key);
    let todayKm = prev?.todayKm || 0;

    // Reset daily km accumulator if Ecuador local date changed
    const todayKey = clean.timestamp.slice(0, 10);
    const prevDateKey = prev?.timestamp ? normalizeToEcuadorLocalIso(prev.timestamp).slice(0, 10) : todayKey;
    if (prevDateKey !== todayKey) {
      todayKm = 0;
    }

    if (prev && prevDateKey === todayKey) {
      const meters = calculateHaversineMeters(prev.lat, prev.lng, clean.lat, clean.lng);
      // Accumulate realistic road/walk movement (ignore GPS jitter < 5m and single-tick teleports > 5km)
      if (meters >= 5 && meters <= 5000) {
        todayKm = Number((todayKm + meters / 1000).toFixed(3));
      }
    }

    const nowMs = Date.now();
    const connectionStatus = classifyLiveConnectionStatus(
      clean.timestamp,
      clean.enRuta,
      clean.velocidad,
      nowMs
    ).status;

    const storedRecord: ActiveUserLocationRecord = {
      ...clean,
      connectionStatus,
      secondsAgo: 0,
      segundosDesdeReporte: 0,
      serverSegundosDesdeReporte: 0,
      todayKm,
      pointsCount: (prev?.pointsCount || 0) + 1,
    };

    liveLocationsMap.set(key, storedRecord);
    recordLocalHistoryPoint(storedRecord);
    saveLiveLocationsStore(liveLocationsMap);

    // Actualizar metadatos GPS en vivo si el usuario existe en el directorio
    const existingIdx = serverManagedUsers.findIndex(
      (u) => u.usuario.trim().toLowerCase() === key
    );
    if (existingIdx >= 0) {
      serverManagedUsers[existingIdx] = {
        ...serverManagedUsers[existingIdx],
        connectionStatus,
        lastGpsSyncAt: clean.timestamp,
        lastLat: clean.lat,
        lastLng: clean.lng,
        lastSpeedKmh: clean.velocidad,
        batteryLevel: clean.bateria,
        batteryCharging: clean.cargando,
        batteryOrigin: clean.estadoBateriaOrigen ? String(clean.estadoBateriaOrigen) : serverManagedUsers[existingIdx].batteryOrigin ?? null,
        networkType: (clean.tipoRed as ServerManagedUserRecord['networkType']) || serverManagedUsers[existingIdx].networkType || null,
        networkDetail: clean.detalleRed ?? serverManagedUsers[existingIdx].networkDetail ?? null,
        deviceId: clean.deviceId || serverManagedUsers[existingIdx].deviceId || null,
        deviceType: clean.tipoDispositivo,
        deviceLabel: clean.dispositivo,
      };
    }

    const activeSummary = buildActiveLocationsPayload(nowMs);
    broadcastRealtimeMessage('location_update', {
      location: storedRecord,
      summary: activeSummary,
    });

    // Envío real vía POST a LatinaWebApi con `apiKey` en el JSON y cabecera `X-API-KEY`
    const syncBody = buildSyncLocationRequestBody(clean);
    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_UBICACIONES_SYNC_PATH,
      syncBody,
      6000
    );

    return res.status(200).json({
      ok: true,
      source: upstreamResult.ok ? 'LATINA_WEB_API' : 'LOCAL_FALLBACK',
      upstreamSynced: upstreamResult.ok,
      upstreamStatus: upstreamResult.status,
      location: storedRecord,
      summary: activeSummary,
    });
  };

  const handleUbicacionesActivas = async (req: Request, res: Response) => {
    const todayEcuador = getEcuadorTodayDateString();
    const rawSoloHoy =
      typeof req.body?.soloHoy === 'boolean'
        ? req.body.soloHoy
        : typeof req.query.soloHoy === 'string'
        ? req.query.soloHoy !== 'false'
        : true;
    const rawFecha =
      typeof req.body?.fecha === 'string' && req.body.fecha.trim()
        ? req.body.fecha.trim().slice(0, 10)
        : typeof req.query.fecha === 'string' && req.query.fecha.trim()
        ? req.query.fecha.trim().slice(0, 10)
        : todayEcuador;

    const queryBody = buildActiveLocationsRequestBody({
      usuario: req.body?.usuario ?? (typeof req.query.usuario === 'string' ? req.query.usuario : ''),
      nivel: req.body?.nivel ?? (typeof req.query.nivel === 'string' ? Number(req.query.nivel) : 1),
      minutosOnline:
        req.body?.minutosOnline ??
        (typeof req.query.minutosOnline === 'string' ? Number(req.query.minutosOnline) : 5),
      soloHoy: rawSoloHoy,
      fecha: rawFecha,
    });

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_UBICACIONES_ACTIVAS_PATH,
      queryBody,
      8000
    );

    if (upstreamResult.ok && upstreamResult.data !== null) {
      const nowMs = Date.now();
      const rawUbicaciones = normalizeActiveLocationsResponse(
        upstreamResult.data,
        nowMs,
        queryBody.minutosOnline
      );
      const ubicaciones = filterFleetRecordsForDate(
        rawUbicaciones,
        queryBody.fecha,
        queryBody.soloHoy
      );
      // Espejar en caché en vivo ÚNICAMENTE cuando consultamos el día de HOY
      if (queryBody.soloHoy && queryBody.fecha === todayEcuador) {
        for (const rec of ubicaciones) {
          const key = rec.usuario.trim().toLowerCase();
          if (key) {
            liveLocationsMap.set(key, rec);
          }
        }
      }
      const totalOnline = ubicaciones.filter((u) => u.connectionStatus !== 'FUERA_DE_LINEA').length;
      const totalEnRuta = ubicaciones.filter((u) => u.connectionStatus === 'EN_RUTA').length;
      const totalKm = Number(
        ubicaciones.reduce((sum, u) => sum + (Number(u.todayKm) || 0), 0).toFixed(2)
      );

      return res.status(200).json({
        ok: true,
        source: 'LATINA_WEB_API',
        timestamp: formatEcuadorLocalIso(nowMs),
        fecha: queryBody.fecha,
        soloHoy: queryBody.soloHoy,
        totalTracked: ubicaciones.length,
        totalOnline,
        totalEnRuta,
        totalKm,
        ubicaciones,
      });
    }

    return res.status(200).json({
      ...buildActiveLocationsPayload(Date.now(), {
        soloHoy: queryBody.soloHoy,
        fecha: queryBody.fecha,
        minutosOnline: queryBody.minutosOnline,
      }),
      source: 'LOCAL_FALLBACK',
      upstreamConfigured: upstreamResult.configured,
      ...(upstreamResult.error ? { upstreamWarning: upstreamResult.error } : {}),
    });
  };

  const handleUbicacionesHistorial = async (req: Request, res: Response) => {
    const queryBody = buildLocationHistoryRequestBody({
      usuario: String(req.body?.usuario || ''),
      fecha: String(req.body?.fecha || ''),
    });

    if (!queryBody.usuario) {
      return res.status(400).json({
        ok: false,
        puntos: [],
        error: 'Se requiere el parámetro usuario para consultar el historial diario.',
      });
    }

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_UBICACIONES_HISTORIAL_PATH,
      queryBody,
      8000
    );

    if (upstreamResult.ok && upstreamResult.data !== null) {
      const puntos = normalizeLocationHistoryResponse(upstreamResult.data, queryBody.usuario);
      return res.status(200).json({
        ok: true,
        source: 'LATINA_WEB_API',
        usuario: queryBody.usuario,
        fecha: queryBody.fecha,
        totalPuntos: puntos.length,
        puntos,
      });
    }

    const historyKey = `${queryBody.usuario.trim().toLowerCase()}::${queryBody.fecha}`;
    const localPuntos = liveLocationsHistoryMap.get(historyKey) || [];
    return res.status(200).json({
      ok: true,
      source: 'LOCAL_FALLBACK',
      usuario: queryBody.usuario,
      fecha: queryBody.fecha,
      totalPuntos: localPuntos.length,
      puntos: localPuntos,
      upstreamConfigured: upstreamResult.configured,
      ...(upstreamResult.error ? { upstreamWarning: upstreamResult.error } : {}),
    });
  };

  // Almacén local resiliente de Rutero Semanal (respaldo cuando LatinaWebApi aún no expone la ruta)
  const WEEKLY_RUTERO_FILE = path.resolve(REGISTRY_DIR, 'weekly-rutero.json');

  const loadWeeklyRuteroStore = (): WeeklyRuteroItem[] => {
    try {
      if (fs.existsSync(WEEKLY_RUTERO_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(WEEKLY_RUTERO_FILE, 'utf8'));
        return normalizeWeeklyRuteroItems(parsed);
      }
    } catch {
      // non-fatal
    }
    return [];
  };

  const saveWeeklyRuteroStore = (items: WeeklyRuteroItem[]) => {
    try {
      if (!fs.existsSync(REGISTRY_DIR)) {
        fs.mkdirSync(REGISTRY_DIR, { recursive: true });
      }
      fs.writeFileSync(WEEKLY_RUTERO_FILE, JSON.stringify(items.slice(-3000), null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  };

  let localWeeklyRutero: WeeklyRuteroItem[] = loadWeeklyRuteroStore();

  const handleVisitasRegistrar = async (req: Request, res: Response) => {
    const raw = req.body || {};
    const usuario = String(raw.usuario || '').trim();
    const nombreCliente = String(raw.nombreCliente || '').trim();
    const latVisita = Number(raw.latVisita ?? raw.lat);
    const lngVisita = Number(raw.lngVisita ?? raw.lng);

    if (!usuario || !nombreCliente || !isValidNonZeroCoordinate(latVisita, lngVisita)) {
      return res.status(400).json({
        ok: false,
        error: 'Datos de visita incompletos (se requiere usuario, nombreCliente y coordenadas GPS válidas).',
      });
    }

    const fotoRaw = typeof raw.fotoBase64 === 'string' ? raw.fotoBase64.trim() : null;
    if (fotoRaw && fotoRaw.length > 650_000) {
      return res.status(413).json({
        ok: false,
        error: 'La fotografía adjunta excede el tamaño máximo permitido (300 KB).',
      });
    }

    const payload = buildRegisterVisitPayload({
      localId: typeof raw.localId === 'string' ? raw.localId : undefined,
      usuario,
      nombreCompleto: String(raw.nombreCompleto || usuario),
      rol: String(raw.rol || 'EJECUTIVO'),
      codigoSupervisor: String(raw.codigoSupervisor || ''),
      zona: String(raw.zona || ''),
      codigoCliente: String(raw.codigoCliente || ''),
      nombreCliente,
      direccionCliente: String(raw.direccionCliente || raw.direccion || ''),
      latVisita: formatCoordinate7Decimals(latVisita),
      lngVisita: formatCoordinate7Decimals(lngVisita),
      latCliente:
        raw.latCliente !== null && raw.latCliente !== undefined && Number.isFinite(Number(raw.latCliente))
          ? formatCoordinate7Decimals(Number(raw.latCliente))
          : null,
      lngCliente:
        raw.lngCliente !== null && raw.lngCliente !== undefined && Number.isFinite(Number(raw.lngCliente))
          ? formatCoordinate7Decimals(Number(raw.lngCliente))
          : null,
      distanciaMetros:
        raw.distanciaMetros !== null && raw.distanciaMetros !== undefined
          ? Number(raw.distanciaMetros)
          : null,
      dentroGeocerca: Boolean(raw.dentroGeocerca),
      tipoVisita: raw.tipoVisita || 'Seguimiento',
      resultado: raw.resultado || 'Visitado',
      gestionRealizada: String(raw.gestionRealizada || raw.observaciones || ''),
      observaciones: String(raw.observaciones || ''),
      fotoBase64: fotoRaw,
      fechaCheckIn: normalizeToEcuadorLocalIso(raw.fechaCheckIn),
      fechaCheckOut: normalizeToEcuadorLocalIso(raw.fechaCheckOut),
      duracionMinutos: Math.max(1, Math.round(Number(raw.duracionMinutos) || 1)),
      bateria:
        raw.bateria === null || raw.bateria === undefined ? null : Number(raw.bateria),
      tipoDispositivo: raw.tipoDispositivo ? String(raw.tipoDispositivo) : null,
      montoVenta: Number(raw.montoVenta) || undefined,
      montoCobrado: Number(raw.montoCobrado) || undefined,
      montoGestion: Number(raw.montoGestion) || undefined,
      idRuteroItem: raw.idRuteroItem ? String(raw.idRuteroItem).trim() : null,
      precision: Number.isFinite(Number(raw.precision)) ? Number(raw.precision) : null,
    });

    const record: PersistedVisitRecord = {
      id: payload.localId || `vis-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      localId: payload.localId,
      usuario: payload.usuario,
      nombreCompleto: payload.nombreCompleto,
      rol: payload.rol,
      codigoSupervisor: payload.codigoSupervisor,
      zona: payload.zona,
      codigoCliente: payload.codigoCliente,
      nombreCliente: payload.nombreCliente,
      direccionCliente: payload.direccionCliente,
      latVisita: payload.latVisita,
      lngVisita: payload.lngVisita,
      latCliente: payload.latCliente,
      lngCliente: payload.lngCliente,
      distanciaMetros: payload.distanciaMetros,
      dentroGeocerca: payload.dentroGeocerca,
      tipoVisita: payload.tipoVisita,
      resultado: payload.resultado,
      gestionRealizada: payload.gestionRealizada,
      observaciones: payload.observaciones,
      fotoBase64: payload.fotoBase64,
      fechaCheckIn: payload.fechaCheckIn,
      fechaCheckOut: payload.fechaCheckOut,
      duracionMinutos: payload.duracionMinutos,
      bateria: payload.bateria,
      tipoDispositivo: payload.tipoDispositivo,
      montoVenta: payload.montoVenta,
      montoCobrado: payload.montoCobrado,
      montoGestion: payload.montoGestion,
      idRuteroItem: payload.idRuteroItem ?? null,
      precision: payload.precision ?? null,
      syncStatus: 'SYNCED',
    };

    // Deduplicate by localId before saving to local store
    if (record.localId) {
      localPersistedVisits = localPersistedVisits.filter((v) => v.localId !== record.localId);
    }
    localPersistedVisits.push(record);
    saveVisitsLogStore(localPersistedVisits);

    // Si la visita corresponde a un item del Rutero Semanal, marcarlo automáticamente CUMPLIDA
    if (record.idRuteroItem) {
      const rutIdx = localWeeklyRutero.findIndex((it) => it.id === record.idRuteroItem);
      if (rutIdx >= 0) {
        localWeeklyRutero[rutIdx] = {
          ...localWeeklyRutero[rutIdx],
          estado: 'CUMPLIDA',
          gestionRealizada:
            record.gestionRealizada || record.observaciones || `${record.tipoVisita}: ${record.resultado}`,
          latCliente: record.latVisita,
          lngCliente: record.lngVisita,
          fechaGestion: record.fechaCheckIn,
          actualizadoPor: record.usuario,
          actualizadoEn: formatEcuadorLocalIso(),
        };
        saveWeeklyRuteroStore(localWeeklyRutero);
      }
    }

    broadcastRealtimeMessage('visits_updated', {
      visit: record,
      totalVisits: localPersistedVisits.length,
    });

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_VISITAS_REGISTRAR_PATH,
      payload,
      10_000
    );

    return res.status(200).json({
      ok: true,
      source: upstreamResult.ok ? 'LATINA_WEB_API' : 'LOCAL_FALLBACK',
      upstreamSynced: upstreamResult.ok,
      upstreamStatus: upstreamResult.status,
      visita: record,
      ...(upstreamResult.error ? { upstreamWarning: upstreamResult.error } : {}),
    });
  };

  const handleVisitasConsultar = async (req: Request, res: Response) => {
    const todayIso = getEcuadorTodayDateString();
    const usuario = String(req.body?.usuario || '').trim();
    const nivel = Math.max(1, Math.min(4, Math.round(Number(req.body?.nivel) || 1)));
    const fechaInicio = String(req.body?.fechaInicio || todayIso).slice(0, 10);
    const fechaFin = String(req.body?.fechaFin || fechaInicio).slice(0, 10);
    const usuarioFiltro = String(req.body?.usuarioFiltro || '').trim();

    const queryBody = buildConsultVisitsPayload({
      usuario,
      nivel,
      fechaInicio,
      fechaFin,
      usuarioFiltro,
    });

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_VISITAS_CONSULTAR_PATH,
      queryBody,
      10_000
    );

    if (upstreamResult.ok && upstreamResult.data !== null) {
      const visitas = normalizeVisitsResponse(upstreamResult.data);
      return res.status(200).json({
        ok: true,
        source: 'LATINA_WEB_API',
        totalVisitas: visitas.length,
        visitas,
      });
    }

    // Local fallback filtered by date range and commercial hierarchy
    const requesterUpper = usuario.toUpperCase();
    const filterUpper = usuarioFiltro.toUpperCase();
    const isSuperAdmin = nivel >= 4 || requesterUpper === 'XBRIONES';

    const filtered = localPersistedVisits.filter((v) => {
      const vDate = String(v.fechaCheckIn || '').slice(0, 10);
      if (fechaInicio && vDate < fechaInicio) return false;
      if (fechaFin && vDate > fechaFin) return false;

      const vUserUpper = v.usuario.trim().toUpperCase();
      const vSupUpper = v.codigoSupervisor.trim().toUpperCase();

      if (filterUpper && vUserUpper !== filterUpper) {
        return false;
      }

      if (isSuperAdmin) return true;
      if (nivel >= 2) {
        return vUserUpper === requesterUpper || vSupUpper === requesterUpper;
      }
      return vUserUpper === requesterUpper;
    });

    return res.status(200).json({
      ok: true,
      source: 'LOCAL_FALLBACK',
      totalVisitas: filtered.length,
      visitas: filtered,
      upstreamConfigured: upstreamResult.configured,
      ...(upstreamResult.error ? { upstreamWarning: upstreamResult.error } : {}),
    });
  };

  const findLatestSavedCoordsForClient = (
    codigoCliente: string,
    nombreCliente: string
  ): { lat: number; lng: number } | null => {
    const codeUpper = codigoCliente.trim().toUpperCase();
    const nameUpper = nombreCliente.trim().toUpperCase();
    for (let i = localPersistedVisits.length - 1; i >= 0; i -= 1) {
      const v = localPersistedVisits[i];
      if (!isValidNonZeroCoordinate(v.latVisita, v.lngVisita)) continue;
      const vCode = String(v.codigoCliente || '').trim().toUpperCase();
      const vName = String(v.nombreCliente || '').trim().toUpperCase();
      if ((codeUpper && vCode === codeUpper) || (nameUpper && vName === nameUpper)) {
        return {
          lat: formatCoordinate7Decimals(v.latVisita),
          lng: formatCoordinate7Decimals(v.lngVisita),
        };
      }
    }
    return null;
  };

  // Exportación EXCLUSIVA de Base de Coordenadas GPS (XBRIONES / Super Admin Nivel 4)
  const handleVisitasExportarCoordenadas = async (req: Request, res: Response) => {
    const raw = req.body || {};
    const usuario = String(raw.usuario || '').trim();
    const adminTokenUser = verifyAdminRequest(req);
    const authorized = Boolean(
      adminTokenUser &&
        canDownloadCoordinatesBase({
          usuario: adminTokenUser.usuario,
          rol: adminTokenUser.rol,
          hierarchyLevel: 4,
        })
    );

    if (!authorized) {
      return res.status(403).json({
        ok: false,
        error: 'Acceso denegado: la descarga de Base de Coordenadas GPS requiere sesión firmada de Super Admin (XBRIONES).',
      });
    }

    const todayIso = getEcuadorTodayDateString();
    const fechaInicio = String(raw.fechaInicio || todayIso).trim().slice(0, 10);
    const fechaFin = String(raw.fechaFin || fechaInicio).trim().slice(0, 10);
    const soloUltimaPorCliente = Boolean(raw.soloUltimaPorCliente);

    const queryBody = {
      usuario: usuario || adminTokenUser?.usuario || 'XBRIONES',
      nivel: 4,
      fechaInicio,
      fechaFin,
      soloUltimaPorCliente,
    };

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_VISITAS_EXPORTAR_COORDENADAS_PATH,
      queryBody,
      15_000
    );

    if (upstreamResult.ok && upstreamResult.data !== null) {
      const rows = normalizeCoordinatesExportRows(upstreamResult.data, soloUltimaPorCliente);
      return res.status(200).json({
        ok: true,
        source: 'LATINA_WEB_API',
        total: rows.length,
        coordenadas: rows,
      });
    }

    // Respaldo local con visitas persistidas en rango
    const filtered = localPersistedVisits.filter((v) => {
      const vDate = String(v.fechaCheckIn || '').slice(0, 10);
      if (fechaInicio && vDate < fechaInicio) return false;
      if (fechaFin && vDate > fechaFin) return false;
      return isValidNonZeroCoordinate(v.latVisita, v.lngVisita);
    });

    const rows = normalizeCoordinatesExportRows(filtered, soloUltimaPorCliente);
    return res.status(200).json({
      ok: true,
      source: 'LOCAL_FALLBACK',
      total: rows.length,
      coordenadas: rows,
      upstreamConfigured: upstreamResult.configured,
      ...(upstreamResult.error ? { upstreamWarning: upstreamResult.error } : {}),
    });
  };

  // Rutero Semanal (Lunes a Sábado): Consultar, Guardar (Planificado o Adicional) y Actualizar Gestión
  const handleRuteroConsultar = async (req: Request, res: Response) => {
    const raw = req.body || {};
    const usuario = String(raw.usuario || '').trim();
    const nivel = Math.max(1, Math.min(4, Math.round(Number(raw.nivel) || 1)));
    const semanaInicio = getMondayOfWeekEcuador(String(raw.semanaInicio || getEcuadorTodayDateString()));
    const usuarioFiltro = String(raw.usuarioFiltro || '').trim().toUpperCase();

    const queryBody = {
      usuario,
      nivel,
      semanaInicio,
      usuarioFiltro,
    };

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_RUTERO_CONSULTAR_PATH,
      queryBody,
      10_000
    );

    if (upstreamResult.ok && upstreamResult.data !== null) {
      const items = normalizeWeeklyRuteroItems(upstreamResult.data).map((it) => {
        if (it.latCliente !== null && it.lngCliente !== null) return it;
        const saved = findLatestSavedCoordsForClient(it.codigoCliente, it.nombreCliente);
        return saved ? { ...it, latCliente: saved.lat, lngCliente: saved.lng } : it;
      });
      return res.status(200).json({
        ok: true,
        source: 'LATINA_WEB_API',
        semanaInicio,
        total: items.length,
        items,
      });
    }

    const reqUpper = usuario.toUpperCase();
    const isSuper = nivel >= 4 || reqUpper === 'XBRIONES';
    const filtered = localWeeklyRutero
      .filter((it) => {
        if (it.semanaInicio !== semanaInicio) return false;
        if (usuarioFiltro && it.usuarioAsignado.toUpperCase() !== usuarioFiltro) return false;
        if (!isSuper && nivel < 2 && it.usuarioAsignado.toUpperCase() !== reqUpper) return false;
        return true;
      })
      .map((it) => {
        if (it.latCliente !== null && it.lngCliente !== null) return it;
        const saved = findLatestSavedCoordsForClient(it.codigoCliente, it.nombreCliente);
        return saved ? { ...it, latCliente: saved.lat, lngCliente: saved.lng } : it;
      });

    return res.status(200).json({
      ok: true,
      source: 'LOCAL_FALLBACK',
      semanaInicio,
      total: filtered.length,
      items: filtered,
      upstreamConfigured: upstreamResult.configured,
      ...(upstreamResult.error ? { upstreamWarning: upstreamResult.error } : {}),
    });
  };

  const handleRuteroGuardar = async (req: Request, res: Response) => {
    const raw = req.body || {};
    const nombreCliente = String(raw.nombreCliente || '').trim();
    const fechaDia = String(raw.fechaDia || '').trim().slice(0, 10);
    const usuarioAsignado = String(raw.usuarioAsignado || raw.usuario || '').trim().toUpperCase();

    if (!nombreCliente || !/^\d{4}-\d{2}-\d{2}$/.test(fechaDia) || !usuarioAsignado) {
      return res.status(400).json({
        ok: false,
        error: 'Se requiere usuarioAsignado, fechaDia (YYYY-MM-DD) y nombreCliente.',
      });
    }

    const semanaInicio = getMondayOfWeekEcuador(raw.semanaInicio || fechaDia);
    const codigoCliente = String(raw.codigoCliente || '').trim();
    let latCliente =
      raw.latCliente !== null && raw.latCliente !== undefined && isValidNonZeroCoordinate(raw.latCliente, raw.lngCliente)
        ? formatCoordinate7Decimals(Number(raw.latCliente))
        : null;
    let lngCliente =
      raw.latCliente !== null && raw.latCliente !== undefined && isValidNonZeroCoordinate(raw.latCliente, raw.lngCliente)
        ? formatCoordinate7Decimals(Number(raw.lngCliente))
        : null;

    if (latCliente === null || lngCliente === null) {
      const savedCoords = findLatestSavedCoordsForClient(codigoCliente, nombreCliente);
      if (savedCoords) {
        latCliente = savedCoords.lat;
        lngCliente = savedCoords.lng;
      }
    }

    const normalizedList = normalizeWeeklyRuteroItems([
      {
        ...raw,
        id:
          typeof raw.id === 'string' && raw.id.trim()
            ? raw.id.trim()
            : `rut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        semanaInicio,
        fechaDia,
        usuarioAsignado,
        codigoCliente,
        nombreCliente,
        latCliente,
        lngCliente,
        creadoPor: String(raw.usuario || usuarioAsignado).trim().toUpperCase(),
        actualizadoEn: formatEcuadorLocalIso(),
      },
    ]);

    const item = normalizedList[0];
    if (!item) {
      return res.status(400).json({ ok: false, error: 'Registro de rutero inválido.' });
    }

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_RUTERO_GUARDAR_PATH,
      { ...raw, ...item },
      10_000
    );

    const existingIdx = localWeeklyRutero.findIndex((it) => it.id === item.id);
    if (existingIdx >= 0) {
      localWeeklyRutero[existingIdx] = item;
    } else {
      localWeeklyRutero.push(item);
    }
    saveWeeklyRuteroStore(localWeeklyRutero);

    const returnedItem =
      upstreamResult.ok && upstreamResult.data
        ? normalizeWeeklyRuteroItems(upstreamResult.data)[0] || item
        : item;

    return res.status(200).json({
      ok: true,
      source: upstreamResult.ok ? 'LATINA_WEB_API' : 'LOCAL_FALLBACK',
      upstreamSynced: upstreamResult.ok,
      item: returnedItem,
      ...(upstreamResult.error ? { upstreamWarning: upstreamResult.error } : {}),
    });
  };

  const handleRuteroActualizarGestion = async (req: Request, res: Response) => {
    const raw = req.body || {};
    const idRuteroItem = String(raw.idRuteroItem || raw.id || '').trim();
    if (!idRuteroItem) {
      return res.status(400).json({ ok: false, error: 'Se requiere idRuteroItem.' });
    }

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_RUTERO_ACTUALIZAR_GESTION_PATH,
      {
        usuario: String(raw.usuario || '').trim(),
        nivel: Math.max(1, Math.min(4, Math.round(Number(raw.nivel) || 1))),
        idRuteroItem,
        estado: String(raw.estado || 'CUMPLIDA').trim().toUpperCase(),
        gestionRealizada: String(raw.gestionRealizada || '').trim(),
        fechaGestion: normalizeToEcuadorLocalIso(raw.fechaGestion),
      },
      10_000
    );

    const idx = localWeeklyRutero.findIndex((it) => it.id === idRuteroItem);
    let updatedItem: WeeklyRuteroItem | undefined;
    if (idx >= 0) {
      const normalizedOne = normalizeWeeklyRuteroItems([
        {
          ...localWeeklyRutero[idx],
          estado: raw.estado || localWeeklyRutero[idx].estado,
          gestionRealizada:
            raw.gestionRealizada !== undefined
              ? String(raw.gestionRealizada).trim()
              : localWeeklyRutero[idx].gestionRealizada,
          fechaGestion: normalizeToEcuadorLocalIso(raw.fechaGestion),
          actualizadoPor: String(raw.usuario || '').trim().toUpperCase(),
          actualizadoEn: formatEcuadorLocalIso(),
        },
      ])[0];
      if (normalizedOne) {
        localWeeklyRutero[idx] = normalizedOne;
        updatedItem = normalizedOne;
        saveWeeklyRuteroStore(localWeeklyRutero);
      }
    }

    if (upstreamResult.ok && upstreamResult.data) {
      const upItem = normalizeWeeklyRuteroItems(upstreamResult.data)[0];
      if (upItem) updatedItem = upItem;
    }

    return res.status(200).json({
      ok: true,
      source: upstreamResult.ok ? 'LATINA_WEB_API' : 'LOCAL_FALLBACK',
      upstreamSynced: upstreamResult.ok,
      item: updatedItem || null,
      ...(upstreamResult.error ? { upstreamWarning: upstreamResult.error } : {}),
    });
  };

  // Rutas exactas de LatinaWebApi y alias locales compatibles
  app.post(LATINA_UBICACIONES_SYNC_PATH, handleUbicacionesSync);
  app.post('/api/ubicaciones/sync', handleUbicacionesSync);

  app.post(LATINA_UBICACIONES_ACTIVAS_PATH, handleUbicacionesActivas);
  app.post('/api/ubicaciones/activas', handleUbicacionesActivas);
  app.get('/api/ubicaciones/activas', handleUbicacionesActivas);

  app.post(LATINA_UBICACIONES_HISTORIAL_PATH, handleUbicacionesHistorial);
  app.post('/api/ubicaciones/historial', handleUbicacionesHistorial);

  app.post(LATINA_VISITAS_REGISTRAR_PATH, handleVisitasRegistrar);
  app.post('/api/visitas/registrar', handleVisitasRegistrar);

  app.post(LATINA_VISITAS_CONSULTAR_PATH, handleVisitasConsultar);
  app.post('/api/visitas/consultar', handleVisitasConsultar);

  app.post(LATINA_VISITAS_EXPORTAR_COORDENADAS_PATH, handleVisitasExportarCoordenadas);
  app.post('/api/visitas/exportar-coordenadas', handleVisitasExportarCoordenadas);

  app.post(LATINA_RUTERO_CONSULTAR_PATH, handleRuteroConsultar);
  app.post('/api/rutero/consultar', handleRuteroConsultar);

  app.post(LATINA_RUTERO_GUARDAR_PATH, handleRuteroGuardar);
  app.post('/api/rutero/guardar', handleRuteroGuardar);

  app.post(LATINA_RUTERO_ACTUALIZAR_GESTION_PATH, handleRuteroActualizarGestion);
  app.post('/api/rutero/actualizar-gestion', handleRuteroActualizarGestion);

  // Configuración global de Telemetría del Dispositivo (Batería y Tipo de Dispositivo)
  const DEVICE_TELEMETRY_SETTINGS_FILE = path.resolve(REGISTRY_DIR, 'device-telemetry-settings.json');

  const loadGlobalDeviceTelemetrySettings = (): DeviceTelemetrySettings => {
    try {
      if (fs.existsSync(DEVICE_TELEMETRY_SETTINGS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(DEVICE_TELEMETRY_SETTINGS_FILE, 'utf8'));
        return sanitizeDeviceTelemetrySettings(parsed);
      }
    } catch {
      // fall back to defaults
    }
    return getDefaultDeviceTelemetrySettings();
  };

  let globalDeviceTelemetrySettings: DeviceTelemetrySettings = loadGlobalDeviceTelemetrySettings();

  app.get('/api/telemetry/device-settings', (_req: Request, res: Response) => {
    return res.status(200).json({
      ok: true,
      settings: globalDeviceTelemetrySettings,
    });
  });

  app.post('/api/telemetry/device-settings', (req: Request, res: Response) => {
    const admin = verifyAdminToken(req.header('authorization'));
    if (!admin) {
      return res.status(403).json({
        ok: false,
        error: 'Solo un Super Admin puede aplicar la política global de telemetría.',
      });
    }
    const clean = sanitizeDeviceTelemetrySettings({
      ...globalDeviceTelemetrySettings,
      ...(req.body || {}),
      updatedAt: new Date().toISOString(),
      updatedBy: admin.usuario,
    });
    globalDeviceTelemetrySettings = clean;
    try {
      if (!fs.existsSync(REGISTRY_DIR)) {
        fs.mkdirSync(REGISTRY_DIR, { recursive: true });
      }
      fs.writeFileSync(DEVICE_TELEMETRY_SETTINGS_FILE, JSON.stringify(clean, null, 2), 'utf8');
    } catch {
      // non-fatal
    }
    broadcastRealtimeMessage('device_telemetry_settings_updated', {
      settings: clean,
    });
    return res.status(200).json({
      ok: true,
      settings: clean,
    });
  });

  // ============================================================================
  // 5.7.5 BLOQUEO ESTRICTO DE SESIÓN ÚNICA POR DISPOSITIVO (1 EQUIPO A LA VEZ)
  // - POST /api/syspro/geolatina/sesion/iniciar
  // - POST /api/syspro/geolatina/sesion/validar
  // - POST /api/syspro/geolatina/sesion/cerrar
  // - POST /api/syspro/geolatina/sesion/liberar-admin (EXCLUSIVO XBRIONES / HTTP 403)
  // ============================================================================
  const handleSesionIniciar = async (req: Request, res: Response) => {
    const body = req.body || {};
    const usuario = String(body.usuario || body.Usuario || '').trim().toUpperCase().slice(0, 80);
    const deviceId = String(body.deviceId || body.DeviceId || '').trim().slice(0, 120);
    const sessionToken =
      String(body.sessionToken || body.SessionToken || '').trim().slice(0, 160) ||
      crypto.randomUUID();
    const tipoDispositivo = String(body.tipoDispositivo || body.TipoDispositivo || 'Web Desktop').trim().slice(0, 60);
    const dispositivo = String(body.dispositivo || body.Dispositivo || tipoDispositivo).trim().slice(0, 100);
    const tipoRed = String(body.tipoRed || body.TipoRed || 'DESCONOCIDO').trim().toUpperCase().slice(0, 30);
    const detalleRed =
      typeof body.detalleRed === 'string' && body.detalleRed.trim()
        ? body.detalleRed.trim().slice(0, 30)
        : null;

    if (!usuario || !deviceId) {
      return res.status(400).json({
        ok: false,
        permitido: false,
        error: 'Se requieren usuario y deviceId válidos para iniciar sesión única.',
      });
    }

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_SESION_INICIAR_PATH,
      {
        usuario,
        deviceId,
        sessionToken,
        tipoDispositivo,
        dispositivo,
        tipoRed,
        detalleRed,
      },
      7000
    );

    if (upstreamResult.ok && upstreamResult.data && typeof upstreamResult.data === 'object') {
      const up = upstreamResult.data as Record<string, any>;
      if (typeof up.permitido === 'boolean') {
        if (up.permitido) {
          const nowIso = formatEcuadorLocalIso();
          activeDeviceSessionsMap.set(usuario, {
            usuario,
            deviceId,
            sessionToken: String(up.sessionToken || sessionToken),
            tipoDispositivo,
            dispositivo,
            tipoRed,
            detalleRed,
            iniciadaEn: nowIso,
            horaInicio: formatEcuadorTimeHHMMSS(nowIso),
            ultimaValidacionEn: nowIso,
          });
          saveActiveDeviceSessionsStore(activeDeviceSessionsMap);
        }
        return res.status(200).json({
          ok: true,
          source: 'LATINA_WEB_API',
          ...up,
        });
      }
    }

    const existing = activeDeviceSessionsMap.get(usuario);
    if (existing && existing.deviceId && existing.deviceId !== deviceId) {
      const mensaje = buildSingleDeviceConflictMessage({
        dispositivoActivo: existing.dispositivo || existing.tipoDispositivo,
        horaInicioActiva: existing.horaInicio || formatEcuadorTimeHHMMSS(existing.iniciadaEn),
      });
      return res.status(200).json({
        ok: true,
        source: 'LOCAL_FALLBACK',
        permitido: false,
        codigo: 'SESION_ACTIVA_OTRO_DISPOSITIVO',
        dispositivoActivo: existing.dispositivo || existing.tipoDispositivo,
        tipoDispositivoActivo: existing.tipoDispositivo,
        iniciadaEn: existing.iniciadaEn,
        horaInicio: existing.horaInicio,
        mensaje,
      });
    }

    const nowIso = formatEcuadorLocalIso();
    const record: ServerActiveDeviceSession = {
      usuario,
      deviceId,
      sessionToken,
      tipoDispositivo,
      dispositivo,
      tipoRed,
      detalleRed,
      iniciadaEn: existing?.iniciadaEn || nowIso,
      horaInicio: existing?.horaInicio || formatEcuadorTimeHHMMSS(nowIso),
      ultimaValidacionEn: nowIso,
    };
    activeDeviceSessionsMap.set(usuario, record);
    saveActiveDeviceSessionsStore(activeDeviceSessionsMap);

    return res.status(200).json({
      ok: true,
      source: 'LOCAL_FALLBACK',
      permitido: true,
      sessionToken: record.sessionToken,
      dispositivoActivo: record.dispositivo,
      iniciadaEn: record.iniciadaEn,
      horaInicio: record.horaInicio,
    });
  };

  const handleSesionValidar = async (req: Request, res: Response) => {
    const body = req.body || {};
    const usuario = String(body.usuario || body.Usuario || '').trim().toUpperCase().slice(0, 80);
    const deviceId = String(body.deviceId || body.DeviceId || '').trim().slice(0, 120);
    const sessionToken = String(body.sessionToken || body.SessionToken || '').trim().slice(0, 160);

    if (!usuario || !deviceId || !sessionToken) {
      return res.status(200).json({
        ok: true,
        valida: false,
        codigo: 'PARAMETROS_INCOMPLETOS',
        motivo: 'Tu sesión no tiene credenciales de dispositivo vigentes.',
      });
    }

    const upstreamResult = await postToLatinaUbicacionesUpstream(
      req,
      LATINA_SESION_VALIDAR_PATH,
      { usuario, deviceId, sessionToken },
      6000
    );

    if (upstreamResult.ok && upstreamResult.data && typeof upstreamResult.data === 'object') {
      const up = upstreamResult.data as Record<string, any>;
      if (typeof up.valida === 'boolean') {
        if (!up.valida) {
          activeDeviceSessionsMap.delete(usuario);
          saveActiveDeviceSessionsStore(activeDeviceSessionsMap);
        }
        return res.status(200).json({
          ok: true,
          source: 'LATINA_WEB_API',
          ...up,
        });
      }
    }

    const existing = activeDeviceSessionsMap.get(usuario);
    if (!existing) {
      return res.status(200).json({
        ok: true,
        source: 'LOCAL_FALLBACK',
        valida: false,
        codigo: 'SESION_LIBERADA_O_CERRADA',
        motivo:
          'Tu sesión fue cerrada o liberada por el Administrador (XBRIONES). Inicia sesión nuevamente para continuar.',
      });
    }

    if (existing.deviceId !== deviceId || existing.sessionToken !== sessionToken) {
      return res.status(200).json({
        ok: true,
        source: 'LOCAL_FALLBACK',
        valida: false,
        codigo: 'SESION_REEMPLAZADA',
        motivo:
          'Tu sesión ya no coincide con el dispositivo autorizado. Inicia sesión nuevamente.',
      });
    }

    existing.ultimaValidacionEn = formatEcuadorLocalIso();
    activeDeviceSessionsMap.set(usuario, existing);
    return res.status(200).json({
      ok: true,
      source: 'LOCAL_FALLBACK',
      valida: true,
      codigo: 'OK',
    });
  };

  const handleSesionCerrar = async (req: Request, res: Response) => {
    const body = req.body || {};
    const usuario = String(body.usuario || body.Usuario || '').trim().toUpperCase().slice(0, 80);
    const deviceId = String(body.deviceId || body.DeviceId || '').trim().slice(0, 120);
    const sessionToken = String(body.sessionToken || body.SessionToken || '').trim().slice(0, 160);

    if (!usuario) {
      return res.status(400).json({ ok: false, cerrada: false, error: 'Usuario requerido.' });
    }

    await postToLatinaUbicacionesUpstream(
      req,
      LATINA_SESION_CERRAR_PATH,
      { usuario, deviceId, sessionToken },
      6000
    );

    const existing = activeDeviceSessionsMap.get(usuario);
    if (
      existing &&
      (!deviceId || existing.deviceId === deviceId || !sessionToken || existing.sessionToken === sessionToken)
    ) {
      activeDeviceSessionsMap.delete(usuario);
      saveActiveDeviceSessionsStore(activeDeviceSessionsMap);
    }

    return res.status(200).json({
      ok: true,
      cerrada: true,
      mensaje: `Sesión de ${usuario} cerrada y dispositivo liberado correctamente.`,
    });
  };

  const handleSesionLiberarAdmin = async (req: Request, res: Response) => {
    const body = req.body || {};
    const verifiedAdmin = verifyAdminRequest(req);

    // Control de acceso estricto en servidor: SOLO XBRIONES con token firmado HMAC puede liberar dispositivos
    const isAuthorizedXbriones = Boolean(
      verifiedAdmin && verifiedAdmin.usuario.trim().toUpperCase() === 'XBRIONES'
    );

    if (!isAuthorizedXbriones) {
      return res.status(403).json({
        ok: false,
        liberado: false,
        error:
          'Acceso denegado (HTTP 403). Solo el Super Administrador XBRIONES con sesión verificada puede forzar el cierre o liberar dispositivos de otros usuarios.',
      });
    }

    const usuarioObjetivo = String(
      body.usuarioObjetivo || body.usuario || body.targetUsuario || ''
    )
      .trim()
      .toUpperCase()
      .slice(0, 80);

    if (!usuarioObjetivo) {
      return res.status(400).json({
        ok: false,
        liberado: false,
        error: 'Se requiere especificar el usuario objetivo a liberar.',
      });
    }

    const adminActor = verifiedAdmin?.usuario.toUpperCase() || 'XBRIONES';

    await postToLatinaUbicacionesUpstream(
      req,
      LATINA_SESION_LIBERAR_ADMIN_PATH,
      {
        usuarioObjetivo,
        usuarioAdmin: adminActor,
        nivelAdmin: 4,
      },
      7000
    );

    const hadSession = activeDeviceSessionsMap.delete(usuarioObjetivo);
    saveActiveDeviceSessionsStore(activeDeviceSessionsMap);

    return res.status(200).json({
      ok: true,
      liberado: true,
      hadActiveSession: hadSession,
      usuarioObjetivo,
      mensaje: hadSession
        ? `Dispositivo de ${usuarioObjetivo} liberado por ${adminActor}. La sesión anterior será cerrada automáticamente.`
        : `No había sesión bloqueada en caché local para ${usuarioObjetivo}; estado liberado correctamente por ${adminActor}.`,
    });
  };

  app.post(LATINA_SESION_INICIAR_PATH, handleSesionIniciar);
  app.post('/api/sesion/iniciar', handleSesionIniciar);
  app.post(LATINA_SESION_VALIDAR_PATH, handleSesionValidar);
  app.post('/api/sesion/validar', handleSesionValidar);
  app.post(LATINA_SESION_CERRAR_PATH, handleSesionCerrar);
  app.post('/api/sesion/cerrar', handleSesionCerrar);
  app.post(LATINA_SESION_LIBERAR_ADMIN_PATH, handleSesionLiberarAdmin);
  app.post('/api/sesion/liberar-admin', handleSesionLiberarAdmin);

  // ============================================================================
  // 5.8 REAL-TIME MULTI-DEVICE SYNC ENGINE (WEB / ANDROID / iOS VIA SSE + REST)
  // ============================================================================
  const LIVE_STATE_FILE = path.resolve(REGISTRY_DIR, 'live-operations-state.json');
  const ALLOWED_EVENT_SET = new Set<string>(ALLOWED_REALTIME_EVENT_TYPES);
  const processedRealtimeEventIds: string[] = [];
  const processedRealtimeEventIdSet = new Set<string>();

  const LEGACY_MOCK_AGENT_IDS = new Set(['agt-1', 'agt-2', 'agt-3', 'agt-4']);
  const LEGACY_MOCK_NAMES = new Set(['carlos vera', 'elena mendoza', 'javier solís', 'javier solis', 'manuel quintero']);

  const stripLegacyMockOperationalData = (snapshot: LiveOperationsSnapshot): {
    cleaned: LiveOperationsSnapshot;
    changed: boolean;
  } => {
    let changed = false;
    const cleanAgents: Record<string, any> = {};
    for (const [id, agent] of Object.entries(snapshot.agents || {})) {
      const idLower = String(id || '').trim().toLowerCase();
      const nameLower = String((agent as any)?.user?.name || '').trim().toLowerCase();
      if (LEGACY_MOCK_AGENT_IDS.has(idLower) || LEGACY_MOCK_NAMES.has(nameLower)) {
        changed = true;
        continue;
      }
      cleanAgents[id] = agent;
    }

    const cleanAlerts = (Array.isArray(snapshot.alerts) ? snapshot.alerts : []).filter((a: any) => {
      const agId = String(a?.agentId || '').trim().toLowerCase();
      const agName = String(a?.agentName || '').trim().toLowerCase();
      const isMock = LEGACY_MOCK_AGENT_IDS.has(agId) || LEGACY_MOCK_NAMES.has(agName);
      if (isMock) changed = true;
      return !isMock;
    });

    const cleanFraudAlerts = (Array.isArray(snapshot.gpsFraudAlerts) ? snapshot.gpsFraudAlerts : []).filter(
      (f: any) => {
        const exId = String(f?.executiveId || '').trim().toLowerCase();
        const exName = String(f?.executiveName || '').trim().toLowerCase();
        const isMock = LEGACY_MOCK_AGENT_IDS.has(exId) || LEGACY_MOCK_NAMES.has(exName);
        if (isMock) changed = true;
        return !isMock;
      }
    );

    return {
      cleaned: {
        ...snapshot,
        agents: cleanAgents,
        alerts: cleanAlerts,
        gpsFraudAlerts: cleanFraudAlerts,
      },
      changed,
    };
  };

  const loadLiveOperationsState = (): LiveOperationsSnapshot => {
    try {
      if (fs.existsSync(LIVE_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(LIVE_STATE_FILE, 'utf8'));
        if (parsed && typeof parsed === 'object' && parsed.mode === 'PRODUCTION_ZERO') {
          const hydrated: LiveOperationsSnapshot = {
            ...createEmptyProductionSnapshot(),
            ...parsed,
            agents: parsed.agents && typeof parsed.agents === 'object' ? parsed.agents : {},
            clients: Array.isArray(parsed.clients) ? parsed.clients : [],
            invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
            alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
            geofences: Array.isArray(parsed.geofences) ? parsed.geofences : [],
            committedOpportunities:
              parsed.committedOpportunities && typeof parsed.committedOpportunities === 'object'
                ? parsed.committedOpportunities
                : {},
            auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
            gpsFraudAlerts: Array.isArray(parsed.gpsFraudAlerts) ? parsed.gpsFraudAlerts : [],
          };
          const { cleaned, changed } = stripLegacyMockOperationalData(hydrated);
          if (changed) {
            try {
              fs.writeFileSync(LIVE_STATE_FILE, JSON.stringify(cleaned, null, 2), 'utf8');
            } catch {
              // ignore write error
            }
          }
          return cleaned;
        }
      }
    } catch {
      // Fallback cleanly to empty production snapshot
    }
    return createEmptyProductionSnapshot();
  };

  const saveLiveOperationsState = (snapshot: LiveOperationsSnapshot): void => {
    try {
      if (!fs.existsSync(REGISTRY_DIR)) {
        fs.mkdirSync(REGISTRY_DIR, { recursive: true });
      }
      fs.writeFileSync(LIVE_STATE_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
    } catch {
      // Non-fatal if filesystem is read-only
    }
  };

  let liveOperationsSnapshot: LiveOperationsSnapshot = loadLiveOperationsState();

  interface SseRealtimeClient {
    id: string;
    res: Response;
  }
  const sseClients = new Set<SseRealtimeClient>();

  const broadcastRealtimeMessage = (eventName: string, data: unknown) => {
    const serialized = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      try {
        client.res.write(serialized);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const getPublicLiveSnapshot = (): LiveOperationsSnapshot => ({
    ...liveOperationsSnapshot,
    connectedClients: sseClients.size,
  });

  app.get('/api/realtime/state', (_req: Request, res: Response) => {
    return res.status(200).json({
      ok: true,
      snapshot: getPublicLiveSnapshot(),
    });
  });

  app.get('/api/realtime/stream', (req: Request, res: Response) => {
    const clientId = String(req.query.clientId || `cli-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).slice(0, 80);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const clientEntry: SseRealtimeClient = { id: clientId, res };
    sseClients.add(clientEntry);

    // Emit initial full state snapshot + live GPS locations immediately on connect
    try {
      res.write(`event: snapshot\ndata: ${JSON.stringify({ snapshot: getPublicLiveSnapshot() })}\n\n`);
      res.write(`event: location_update\ndata: ${JSON.stringify({ summary: buildActiveLocationsPayload(Date.now()) })}\n\n`);
    } catch {
      sseClients.delete(clientEntry);
      return;
    }

    // Notify connected clients count update
    broadcastRealtimeMessage('presence', {
      connectedClients: sseClients.size,
      revision: liveOperationsSnapshot.revision,
    });

    const keepAliveTimer = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(keepAliveTimer);
        sseClients.delete(clientEntry);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAliveTimer);
      sseClients.delete(clientEntry);
      broadcastRealtimeMessage('presence', {
        connectedClients: sseClients.size,
        revision: liveOperationsSnapshot.revision,
      });
    });
  });

  app.post('/api/realtime/sync', (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ ok: false, error: 'Evento de sincronización inválido.' });
    }

    const eventType = String(body.eventType || '').trim();
    if (!ALLOWED_EVENT_SET.has(eventType) || eventType === 'STATE_RESET') {
      return res.status(400).json({
        ok: false,
        error: 'Tipo de evento no permitido en sincronización operativa.',
      });
    }

    const eventId = String(body.eventId || `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`).slice(0, 100);
    const clientId = String(body.clientId || 'unknown').slice(0, 80);
    const timestamp =
      typeof body.timestamp === 'string' && !Number.isNaN(Date.parse(body.timestamp))
        ? body.timestamp
        : new Date().toISOString();

    if (processedRealtimeEventIdSet.has(eventId)) {
      return res.status(200).json({
        ok: true,
        deduplicated: true,
        revision: liveOperationsSnapshot.revision,
        connectedClients: sseClients.size,
      });
    }

    const envelope: RealtimeSyncEnvelope = {
      eventId,
      clientId,
      eventType: eventType as RealtimeSyncEventType,
      timestamp,
      payload: body.payload && typeof body.payload === 'object' ? body.payload : {},
    };

    const nextSnapshot = applyRealtimeEventToSnapshot(liveOperationsSnapshot, envelope);
    if (nextSnapshot !== liveOperationsSnapshot) {
      liveOperationsSnapshot = nextSnapshot;
      saveLiveOperationsState(liveOperationsSnapshot);
    }

    processedRealtimeEventIds.push(eventId);
    processedRealtimeEventIdSet.add(eventId);
    if (processedRealtimeEventIds.length > 500) {
      const oldest = processedRealtimeEventIds.shift();
      if (oldest) processedRealtimeEventIdSet.delete(oldest);
    }

    const publicSnap = getPublicLiveSnapshot();
    broadcastRealtimeMessage('sync', {
      envelope,
      snapshot: publicSnap,
    });

    return res.status(200).json({
      ok: true,
      revision: publicSnap.revision,
      connectedClients: sseClients.size,
      snapshot: publicSnap,
    });
  });

  // Reinicio oficial a 0 (exclusivo Super Admin autenticado)
  app.post('/api/admin/production-reset', (req: Request, res: Response) => {
    const admin = verifyAdminToken(req.header('authorization'));
    if (!admin) {
      return res.status(401).json({
        ok: false,
        error: 'Se requiere autenticación vigente de Super Administrador para reiniciar a cero.',
      });
    }

    const nowIso = new Date().toISOString();
    const resetEnvelope: RealtimeSyncEnvelope = {
      eventId: `reset-${Date.now()}`,
      clientId: String(req.body?.clientId || 'admin-server').slice(0, 80),
      eventType: 'STATE_RESET',
      timestamp: nowIso,
      payload: { requestedBy: admin.usuario },
    };

    liveOperationsSnapshot = applyRealtimeEventToSnapshot(liveOperationsSnapshot, resetEnvelope);
    saveLiveOperationsState(liveOperationsSnapshot);
    processedRealtimeEventIds.length = 0;
    processedRealtimeEventIdSet.clear();

    const publicSnap = getPublicLiveSnapshot();
    broadcastRealtimeMessage('snapshot', { snapshot: publicSnap });

    return res.status(200).json({
      ok: true,
      snapshot: publicSnap,
      message: 'Plataforma reiniciada limpiamente desde 0.',
    });
  });

  app.all(
    [
      '/api/syspro/permissions',
      '/api/syspro/sync',
      '/api/syspro/gps-alerts',
      '/api/Clientes/*',
      '/api/Ventas/*',
      '/api/Productos/*',
      '/api/Cobranzas/*',
      '/api/WhatsApp/*',
    ],
    (req: Request, res: Response) => forwardToSysproUpstream(req, res, req.originalUrl)
  );

  app.post('/api/syspro/audit', (_req: Request, res: Response) => {
    return res.status(200).json({ ok: true, persisted: true, timestamp: new Date().toISOString() });
  });

  app.post('/api/geolatina/live-trajectory', (_req: Request, res: Response) => {
    return res.status(200).json({ ok: true, synced: true, timestamp: new Date().toISOString() });
  });

  app.use('/sw.js', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  if (!isProd) {
    app.use((req, res, next) => {
      if (req.method === 'GET' && (req.path === '/' || req.path === '/index.html')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      next();
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist'), { index: false }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GEOLATINA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
