import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LATINA_VISITAS_CONSULTAR_PATH,
  LATINA_VISITAS_REGISTRAR_PATH,
  calculateRouteDistanceKmFromPoints,
  computeVisitComplianceKpi,
  evaluateVisitGeofence,
  fetchRegisteredVisits,
  filterGpsAntiNoiseAndThrottle,
  generateVisitsCsvContent,
  mergeDbAndPendingVisits,
  registerVisitToServer,
  sortNearestClients,
} from './visitPersistenceService';

test('filterGpsAntiNoiseAndThrottle rejects (0,0) and precision > 80m, and enforces >=15m or >=15s', () => {
  const t0 = 1_700_000_000_000;

  // Reject (0,0)
  const zeroRes = filterGpsAntiNoiseAndThrottle({
    lat: 0,
    lng: 0,
    precision: 5,
    prevLat: null,
    prevLng: null,
    prevSentAtMs: 0,
    nowMs: t0,
  });
  assert.equal(zeroRes.accepted, false);
  assert.equal(zeroRes.reason, 'INVALID_COORDS');

  // Reject precision > 80m
  const noisyRes = filterGpsAntiNoiseAndThrottle({
    lat: -2.1709,
    lng: -79.9224,
    precision: 95,
    prevLat: null,
    prevLng: null,
    prevSentAtMs: 0,
    nowMs: t0,
  });
  assert.equal(noisyRes.accepted, false);
  assert.equal(noisyRes.reason, 'HIGH_NOISE_PRECISION');

  // First valid point sends immediately
  const firstRes = filterGpsAntiNoiseAndThrottle({
    lat: -2.1709,
    lng: -79.9224,
    precision: 12,
    prevLat: null,
    prevLng: null,
    prevSentAtMs: 0,
    nowMs: t0,
  });
  assert.equal(firstRes.shouldSend, true);
  assert.equal(firstRes.reason, 'FIRST_POINT');

  // Small drift (<15m) and <15s is throttled
  const driftRes = filterGpsAntiNoiseAndThrottle({
    lat: -2.17095,
    lng: -79.9224,
    precision: 10,
    prevLat: -2.1709,
    prevLng: -79.9224,
    prevSentAtMs: t0,
    nowMs: t0 + 8_000,
  });
  assert.equal(driftRes.accepted, true);
  assert.equal(driftRes.shouldSend, false);
  assert.equal(driftRes.reason, 'THROTTLED');

  // Moved >= 15m triggers DISTANCE_THRESHOLD
  const moveRes = filterGpsAntiNoiseAndThrottle({
    lat: -2.17115,
    lng: -79.9224,
    precision: 10,
    prevLat: -2.1709,
    prevLng: -79.9224,
    prevSentAtMs: t0,
    nowMs: t0 + 4_000,
  });
  assert.equal(moveRes.shouldSend, true);
  assert.equal(moveRes.reason, 'DISTANCE_THRESHOLD');
  assert.ok(moveRes.movedMeters >= 15);

  // Elapsed >= 15s even without moving triggers TIME_THRESHOLD
  const timeRes = filterGpsAntiNoiseAndThrottle({
    lat: -2.1709,
    lng: -79.9224,
    precision: 10,
    prevLat: -2.1709,
    prevLng: -79.9224,
    prevSentAtMs: t0,
    nowMs: t0 + 15_500,
  });
  assert.equal(timeRes.shouldSend, true);
  assert.equal(timeRes.reason, 'TIME_THRESHOLD');
});

test('calculateRouteDistanceKmFromPoints sums Haversine km and ignores (0,0) and teleport glitches', () => {
  const km = calculateRouteDistanceKmFromPoints([
    { lat: -2.1709, lng: -79.9224, timestamp: '2026-12-18T08:00:00.000Z' },
    { lat: 0, lng: 0, timestamp: '2026-12-18T08:01:00.000Z' }, // ignored
    { lat: -2.1799, lng: -79.9224, timestamp: '2026-12-18T08:05:00.000Z' }, // ~1.0 km south
    { lat: -2.1889, lng: -79.9224, timestamp: '2026-12-18T08:10:00.000Z' }, // ~1.0 km south
  ]);
  assert.ok(km >= 1.9 && km <= 2.1, `Expected ~2.0 km, got ${km}`);
});

test('evaluateVisitGeofence classifies <=100m inside and >100m outside accurately', () => {
  const inside = evaluateVisitGeofence(-2.1709, -79.9224, -2.1712, -79.9224);
  assert.equal(inside.dentroGeocerca, true);
  assert.ok((inside.distanciaMetros ?? 999) <= 100);
  assert.match(inside.label, /Dentro de geocerca/i);

  const outside = evaluateVisitGeofence(-2.1709, -79.9224, -2.175, -79.9224);
  assert.equal(outside.dentroGeocerca, false);
  assert.ok((outside.distanciaMetros ?? 0) > 100);
  assert.match(outside.label, /Fuera de rango/i);
});

test('sortNearestClients suggests closest SYSPRO clients first and filters by query', () => {
  const clients = [
    { codigo: 'C-FAR', nombre: 'Ferretería Sur', lat: -2.21, lng: -79.92 },
    { codigo: 'C-NEAR', nombre: 'Distribuidora Centro', lat: -2.1711, lng: -79.9225 },
    { codigo: 'C-NOGPS', nombre: 'Comercial Sin Mapa', lat: null, lng: null },
  ];

  const sorted = sortNearestClients(clients, -2.1709, -79.9224);
  assert.equal(sorted[0].codigo, 'C-NEAR');
  assert.equal(sorted[0].dentroGeocerca, true);
  assert.equal(sorted[1].codigo, 'C-FAR');
  assert.equal(sorted[2].codigo, 'C-NOGPS');

  const filtered = sortNearestClients(clients, -2.1709, -79.9224, 'sur');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].codigo, 'C-FAR');
});

test('registerVisitToServer and fetchRegisteredVisits send POST with apiKey in JSON body AND X-API-KEY header', async () => {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body: any }> = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: String(init?.method || 'GET'),
      headers: (init?.headers || {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });

    if (String(input).endsWith(LATINA_VISITAS_CONSULTAR_PATH)) {
      return new Response(
        JSON.stringify({
          visitas: [
            {
              Id: 'V-1',
              Usuario: 'VEND01',
              NombreCompleto: 'Carlos Vera',
              Rol: 'VENDEDOR',
              CodigoSupervisor: 'SUP01',
              Zona: 'Guayaquil Norte',
              CodigoCliente: 'CLI-100',
              NombreCliente: 'Ferretería Industrial',
              LatVisita: -2.171,
              LngVisita: -79.922,
              LatCliente: -2.1711,
              LngCliente: -79.922,
              DistanciaMetros: 11,
              DentroGeocerca: true,
              TipoVisita: 'Venta',
              Resultado: 'Pedido tomado',
              Observaciones: 'Pedido confirmado',
              FechaCheckIn: '2026-12-18T14:00:00.000Z',
              FechaCheckOut: '2026-12-18T14:25:00.000Z',
              DuracionMinutos: 25,
              Bateria: 84,
              TipoDispositivo: 'Android',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;

  const regRes = await registerVisitToServer(
    {
      usuario: 'VEND01',
      nombreCompleto: 'Carlos Vera',
      rol: 'VENDEDOR',
      codigoSupervisor: 'SUP01',
      zona: 'Guayaquil Norte',
      codigoCliente: 'CLI-100',
      nombreCliente: 'Ferretería Industrial',
      latVisita: -2.171,
      lngVisita: -79.922,
      latCliente: -2.1711,
      lngCliente: -79.922,
      distanciaMetros: 11,
      dentroGeocerca: true,
      tipoVisita: 'Venta',
      resultado: 'Pedido tomado',
      observaciones: 'Pedido confirmado',
      fotoBase64: null,
      fechaCheckIn: '2026-12-18T14:00:00.000Z',
      fechaCheckOut: '2026-12-18T14:25:00.000Z',
      duracionMinutos: 25,
      bateria: 84,
      tipoDispositivo: 'Android',
    },
    {
      apiBaseUrl: 'https://api.industriallatina.com',
      apiKey: 'KEY-TEST-123',
      fetchImpl: mockFetch,
    }
  );

  assert.equal(regRes.ok, true);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, `https://api.industriallatina.com${LATINA_VISITAS_REGISTRAR_PATH}`);
  assert.equal(calls[0].body.apiKey, 'KEY-TEST-123');
  assert.equal(calls[0].headers['X-API-KEY'], 'KEY-TEST-123');
  assert.equal(calls[0].body.codigoCliente, 'CLI-100');

  const consultRes = await fetchRegisteredVisits(
    {
      apiBaseUrl: 'https://api.industriallatina.com',
      apiKey: 'KEY-TEST-123',
      usuario: 'XBRIONES',
      nivel: 4,
      fechaInicio: '2026-12-18',
      fechaFin: '2026-12-18',
      usuarioFiltro: '',
    },
    mockFetch
  );

  assert.equal(consultRes.ok, true);
  assert.equal(consultRes.visitas.length, 1);
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].body.apiKey, 'KEY-TEST-123');
  assert.equal(calls[1].headers['X-API-KEY'], 'KEY-TEST-123');
  assert.equal(calls[1].body.nivel, 4);

  const kpi = computeVisitComplianceKpi(consultRes.visitas, 5);
  assert.equal(kpi.completedCount, 1);
  assert.equal(kpi.percent, 20);
  assert.equal(kpi.inGeofenceCount, 1);

  const merged = mergeDbAndPendingVisits(consultRes.visitas, [
    {
      ...consultRes.visitas[0],
      id: 'local-2',
      localId: 'local-2',
      codigoCliente: 'CLI-200',
      nombreCliente: 'Cliente Offline',
      syncStatus: 'PENDING_SYNC',
    },
  ]);
  assert.equal(merged.length, 2);

  const csv = generateVisitsCsvContent(merged);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /Ferretería Industrial/);
  assert.match(csv, /Pendiente de sincronizar/);
});
