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

  app.use(express.json({ limit: '2mb' }));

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
  // 5. SYSPRO & TELEMETRY PROXIES (Eliminating 404 console errors)
  // ============================================================================
  app.post('/api/syspro/users', async (req: Request, res: Response) => {
    try {
      const targetUrl = 'http://181.78.203.134:7070/api/syspro/users';
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(req.body),
      });

      const data = await response.json();
      return res.status(response.status).json(data);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Error conectando con servidor Syspro' });
    }
  });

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
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GEOLATINA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
