import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidEcuadorCoordinate,
  sanitizeEcuadorWaypoints,
  decodeGoogleEncodedPolyline,
  chunkWaypointsForRoutesApi,
  chunkBreadcrumbsForSnapToRoads,
  segmentRawGpsBreadcrumbs,
  computeSnappedRoadPathDistanceMeters,
  resolveOnRoadVertexState,
  projectPointOntoRoadVertices,
  shouldTriggerLiveSnapToRoads,
  buildRouteCacheKey,
  RouteGeometryCache,
  classifyGoogleMapsApiError,
} from './ecuadorRoadRoutingEngine';

test('isValidEcuadorCoordinate accepts mainland Ecuador and Galápagos, rejects invalid/foreign points', () => {
  // Guayaquil, Quito, Cuenca, Galápagos (Santa Cruz)
  assert.equal(isValidEcuadorCoordinate({ lat: -2.148, lng: -79.901 }), true);
  assert.equal(isValidEcuadorCoordinate({ lat: -0.1807, lng: -78.4678 }), true);
  assert.equal(isValidEcuadorCoordinate({ lat: -2.9001, lng: -79.0059 }), true);
  assert.equal(isValidEcuadorCoordinate({ lat: -0.7436, lng: -90.3134 }), true);

  // Outside Ecuador / NaN / Infinity
  assert.equal(isValidEcuadorCoordinate({ lat: 40.4168, lng: -3.7038 }), false); // Madrid
  assert.equal(isValidEcuadorCoordinate({ lat: -12.0464, lng: -77.0428 }), false); // Lima
  assert.equal(isValidEcuadorCoordinate({ lat: Number.NaN, lng: -79.9 }), false);
  assert.equal(isValidEcuadorCoordinate({ lat: -2.15, lng: Number.POSITIVE_INFINITY }), false);
  assert.equal(isValidEcuadorCoordinate(null), false);

  const sanitized = sanitizeEcuadorWaypoints([
    { lat: -2.148, lng: -79.901 },
    { lat: -2.148, lng: -79.901 }, // duplicate removed
    { lat: 40.41, lng: -3.7 }, // rejected
    { lat: -2.168, lng: -79.899 },
  ]);
  assert.equal(sanitized.valid.length, 2);
  assert.equal(sanitized.rejectedCount, 1);
});

test('decodeGoogleEncodedPolyline accurately decodes standard Google encoded polyline strings', () => {
  // Classic Google polyline example: "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
  // Decodes to (38.5, -120.2), (40.7, -120.95), (43.252, -126.453)
  const decoded = decodeGoogleEncodedPolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.equal(decoded.length, 3);
  assert.ok(Math.abs(decoded[0].lat - 38.5) < 0.0001);
  assert.ok(Math.abs(decoded[0].lng - -120.2) < 0.0001);
  assert.ok(Math.abs(decoded[1].lat - 40.7) < 0.0001);
  assert.ok(Math.abs(decoded[1].lng - -120.95) < 0.0001);
  assert.ok(Math.abs(decoded[2].lat - 43.252) < 0.0001);
  assert.ok(Math.abs(decoded[2].lng - -126.453) < 0.0001);
});

test('chunkWaypointsForRoutesApi splits > 25 waypoints into overlapping chained requests of max 23 intermediates', () => {
  const fiftyTwoStops = Array.from({ length: 52 }, (_, i) => ({
    lat: -2.14 - i * 0.001,
    lng: -79.90 - i * 0.0005,
  }));

  const chunks = chunkWaypointsForRoutesApi(fiftyTwoStops);
  assert.equal(chunks.length, 3);

  // Chunk 0: 0..24 (origin + 23 intermediates + destination)
  assert.deepEqual(chunks[0].origin, fiftyTwoStops[0]);
  assert.equal(chunks[0].intermediates.length, 23);
  assert.deepEqual(chunks[0].destination, fiftyTwoStops[24]);

  // Seamless continuity: chunk 1 starts at exact destination of chunk 0
  assert.deepEqual(chunks[1].origin, chunks[0].destination);
  assert.equal(chunks[1].intermediates.length, 23);
  assert.deepEqual(chunks[1].destination, fiftyTwoStops[48]);

  // Chunk 2 finishes remaining points
  assert.deepEqual(chunks[2].origin, chunks[1].destination);
  assert.equal(chunks[2].intermediates.length, 2);
  assert.deepEqual(chunks[2].destination, fiftyTwoStops[51]);
});

test('chunkBreadcrumbsForSnapToRoads splits > 100 breadcrumbs into overlapping batches of max 100 points', () => {
  const breadcrumbs = Array.from({ length: 205 }, (_, i) => ({
    lat: -2.14 - i * 0.0002,
    lng: -79.90,
  }));

  const batches = chunkBreadcrumbsForSnapToRoads(breadcrumbs);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 100);
  assert.equal(batches[1].length, 100);
  assert.equal(batches[2].length, 7);

  // Overlap continuity: last point of batch N == first point of batch N+1
  assert.deepEqual(batches[0][batches[0].length - 1], batches[1][0]);
  assert.deepEqual(batches[1][batches[1].length - 1], batches[2][0]);
});

test('segmentRawGpsBreadcrumbs separates on-road clusters, >250m signal gaps, and >140 km/h anti-spoofing anomalies', () => {
  const t0 = Date.parse('2026-11-27T14:00:00Z');
  const rawTrace = [
    // Normal cluster (~80m step in 10s -> ~29 km/h)
    { lat: -2.1480, lng: -79.9010, epochMs: t0 },
    { lat: -2.1487, lng: -79.9010, epochMs: t0 + 10_000 },
    // Signal gap: ~670m in 60s -> ~40 km/h (realistic speed, > 250m -> Routes API bridge!)
    { lat: -2.1547, lng: -79.9010, epochMs: t0 + 70_000 },
    // Normal step (~90m in 10s -> ~32 km/h)
    { lat: -2.1555, lng: -79.9010, epochMs: t0 + 80_000 },
    // Anti-spoofing jump: ~5.5 km in 15s -> ~1320 km/h (> 140 km/h -> ALERTA GPS red dashed!)
    { lat: -2.2055, lng: -79.9010, epochMs: t0 + 95_000 },
  ];

  const segmented = segmentRawGpsBreadcrumbs(rawTrace);
  assert.equal(segmented.gapSegments.length, 1);
  assert.ok(segmented.gapSegments[0].distanceMeters > 250);

  assert.equal(segmented.anomalousSegments.length, 1);
  assert.ok(segmented.anomalousSegments[0].impliedSpeedKmh > 140);
  assert.match(segmented.anomalousSegments[0].alertMessage, /ALERTA GPS/);

  const kinds = segmented.timeline.map((item) => item.kind);
  assert.deepEqual(kinds, [
    'SNAP_CLUSTER',
    'SIGNAL_GAP_BRIDGE',
    'SNAP_CLUSTER',
    'ANOMALOUS_SPOOFING',
  ]);
});

test('shouldTriggerLiveSnapToRoads throttles calls to >= 30-60s or >= 150m traveled', () => {
  const base = 1_700_000_000_000;
  // First call always runs
  assert.equal(
    shouldTriggerLiveSnapToRoads({
      lastSnapEpochMs: 0,
      nowEpochMs: base,
      accumulatedDistanceMeters: 0,
    }),
    true
  );

  // Only 10s elapsed and 40m moved -> throttle (false)
  assert.equal(
    shouldTriggerLiveSnapToRoads({
      lastSnapEpochMs: base,
      nowEpochMs: base + 10_000,
      accumulatedDistanceMeters: 40,
    }),
    false
  );

  // 46s elapsed -> trigger (true)
  assert.equal(
    shouldTriggerLiveSnapToRoads({
      lastSnapEpochMs: base,
      nowEpochMs: base + 46_000,
      accumulatedDistanceMeters: 25,
    }),
    true
  );

  // Only 12s elapsed, but 165m traveled -> trigger (true)
  assert.equal(
    shouldTriggerLiveSnapToRoads({
      lastSnapEpochMs: base,
      nowEpochMs: base + 12_000,
      accumulatedDistanceMeters: 165,
    }),
    true
  );
});

test('RouteGeometryCache stores & retrieves cached road routes and vertex projection locks live marker on road', () => {
  const cache = new RouteGeometryCache<{ distanceMeters: number }>('test_prefix_', 5);
  const key = buildRouteCacheKey(
    [
      { lat: -2.148001, lng: -79.901001 },
      { lat: -2.168002, lng: -79.899002 },
    ],
    'ROUTES_V2'
  );
  assert.equal(cache.get(key), null);
  cache.set(key, { distanceMeters: 2840 });
  assert.deepEqual(cache.get(key), { distanceMeters: 2840 });

  const roadVertices = [
    { lat: -2.148, lng: -79.901 },
    { lat: -2.150, lng: -79.901 },
    { lat: -2.152, lng: -79.901 },
  ];
  const dist = computeSnappedRoadPathDistanceMeters(roadVertices);
  assert.ok(dist > 400 && dist < 500);

  const onRoad = resolveOnRoadVertexState(roadVertices, 1);
  assert.ok(onRoad);
  assert.equal(onRoad!.heading, 180);

  const projected = projectPointOntoRoadVertices({ lat: -2.1501, lng: -79.9012 }, roadVertices);
  assert.ok(projected);
  assert.equal(projected!.vertexIndex, 1);
  assert.deepEqual(projected!.position, roadVertices[1]);
});

test('classifyGoogleMapsApiError provides explicit Spanish diagnostics for REQUEST_DENIED, OVER_QUERY_LIMIT, ZERO_RESULTS, and API_NOT_ACTIVATED', () => {
  const denied = classifyGoogleMapsApiError('Routes API', 'REQUEST_DENIED', 'API key not authorized');
  assert.equal(denied.code, 'REQUEST_DENIED');
  assert.match(denied.userAction, /GOOGLE_MAPS_PLATFORM_KEY/);

  const quota = classifyGoogleMapsApiError('Roads API (Snap to Roads)', 'OVER_QUERY_LIMIT', 'Quota exceeded');
  assert.equal(quota.code, 'OVER_QUERY_LIMIT');

  const zero = classifyGoogleMapsApiError('Routes API', 'ZERO_RESULTS', 'No route found');
  assert.equal(zero.code, 'ZERO_RESULTS');

  const disabled = classifyGoogleMapsApiError(
    'Roads API (Snap to Roads)',
    'PERMISSION_DENIED',
    'Roads API has not been used in project before or it is disabled'
  );
  assert.equal(disabled.code, 'API_NOT_ACTIVATED');
  assert.match(disabled.userTitle, /Roads API/);
});
