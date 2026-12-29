import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LATINA_UBICACIONES_ACTIVAS_PATH,
  LATINA_UBICACIONES_HISTORIAL_PATH,
  LATINA_UBICACIONES_SYNC_PATH,
  buildActiveLocationsRequestBody,
  buildLiveFleetByUserMap,
  buildLocationHistoryRequestBody,
  buildSyncLocationRequestBody,
  calculateGpsDistanceMeters,
  classifyLiveConnectionStatus,
  fetchActiveLiveLocations,
  fetchDailyLocationHistory,
  formatSecondsSinceReport,
  normalizeFleetUserKey,
  resolveUnifiedFleetTelemetry,
  sanitizeLocationSyncPayload,
  shouldTransmitLocationUpdate,
  syncLocationToServer,
} from './liveLocationService';
import { getEcuadorTodayDateString } from '../utils/ecuadorTime';

test('shouldTransmitLocationUpdate respects 10m movement and 15s heartbeat rules', () => {
  const baseMs = 1_700_000_000_000;

  // First point always transmits
  assert.equal(
    shouldTransmitLocationUpdate({
      prevLat: null,
      prevLng: null,
      prevSentAtMs: 0,
      nextLat: -2.1709,
      nextLng: -79.9224,
      nowMs: baseMs,
    }).shouldSend,
    true
  );

  // Within 3s and tiny drift (< 10m): throttled
  assert.equal(
    shouldTransmitLocationUpdate({
      prevLat: -2.1709,
      prevLng: -79.9224,
      prevSentAtMs: baseMs,
      nextLat: -2.17091,
      nextLng: -79.92241,
      nowMs: baseMs + 3000,
    }).shouldSend,
    false
  );

  // Moved >= 10m (~15m south) after 5.5s: transmits MOVEMENT
  const moveRes = shouldTransmitLocationUpdate({
    prevLat: -2.1709,
    prevLng: -79.9224,
    prevSentAtMs: baseMs,
    nextLat: -2.17104,
    nextLng: -79.9224,
    nowMs: baseMs + 5500,
  });
  assert.equal(moveRes.shouldSend, true);
  assert.equal(moveRes.reason, 'MOVEMENT');
  assert.ok(moveRes.movedMeters >= 10);

  // Stationary before 15s heartbeat: throttled
  assert.equal(
    shouldTransmitLocationUpdate({
      prevLat: -2.1709,
      prevLng: -79.9224,
      prevSentAtMs: baseMs,
      nextLat: -2.1709,
      nextLng: -79.9224,
      nowMs: baseMs + 12_000,
    }).shouldSend,
    false
  );

  // Heartbeat after 15.5s even without movement
  const hbRes = shouldTransmitLocationUpdate({
    prevLat: -2.1709,
    prevLng: -79.9224,
    prevSentAtMs: baseMs,
    nextLat: -2.1709,
    nextLng: -79.9224,
    nowMs: baseMs + 15_500,
  });
  assert.equal(hbRes.shouldSend, true);
  assert.equal(hbRes.reason, 'HEARTBEAT');
});

test('classifyLiveConnectionStatus and formatSecondsSinceReport compute 5-min (300s) live states accurately', () => {
  const now = 1_700_000_000_000;
  const freshIso = new Date(now - 12_000).toISOString();
  const recent4MinIso = new Date(now - 240_000).toISOString();
  const stale6MinIso = new Date(now - 360_000).toISOString();

  assert.equal(classifyLiveConnectionStatus(freshIso, true, 25, now).status, 'EN_RUTA');
  assert.equal(classifyLiveConnectionStatus(freshIso, false, 0, now).status, 'EN_LINEA');
  assert.equal(classifyLiveConnectionStatus(recent4MinIso, true, 12, now).status, 'EN_RUTA');
  assert.equal(classifyLiveConnectionStatus(stale6MinIso, true, 25, now).status, 'FUERA_DE_LINEA');

  assert.equal(formatSecondsSinceReport(freshIso, now), 'hace 12s');
  assert.equal(formatSecondsSinceReport(recent4MinIso, now), 'hace 4m');
  assert.equal(formatSecondsSinceReport(stale6MinIso, now), 'hace 6m');
  assert.equal(formatSecondsSinceReport(null, now), 'Sin reporte GPS');
});

test('normalizeFleetUserKey, buildLiveFleetByUserMap and resolveUnifiedFleetTelemetry unify fleet state without fake 100% battery', () => {
  const now = 1_700_000_000_000;
  assert.equal(normalizeFleetUserKey('  live-xbriones  '), 'XBRIONES');
  assert.equal(normalizeFleetUserKey('syspro-fabarca'), 'FABARCA');

  const fleetMap = buildLiveFleetByUserMap(
    [
      {
        usuario: 'xbriones',
        nombreCompleto: 'Xavier Briones',
        rol: 'SUPER_ADMIN',
        nivelJerarquico: 4,
        lat: -2.1709,
        lng: -79.9224,
        precision: 8,
        velocidad: 32,
        bateria: null,
        cargando: null,
        tipoDispositivo: 'iPhone',
        dispositivo: 'iPhone · Safari',
        enRuta: true,
        timestamp: new Date(now - 20_000).toISOString(),
        connectionStatus: 'EN_RUTA',
        secondsAgo: 20,
        todayKm: 4.2,
      },
      {
        usuario: 'fabarca',
        nombreCompleto: 'Fabián Abarca',
        rol: 'EJECUTIVO',
        nivelJerarquico: 1,
        lat: -2.18,
        lng: -79.91,
        precision: 12,
        velocidad: 0,
        bateria: 44,
        cargando: false,
        tipoDispositivo: 'Android',
        dispositivo: 'Android · Chrome',
        enRuta: false,
        timestamp: new Date(now - 420_000).toISOString(),
        connectionStatus: 'EN_LINEA',
        secondsAgo: 420,
        todayKm: 0,
      },
    ],
    now
  );

  assert.ok(fleetMap.XBRIONES);
  assert.ok(fleetMap.FABARCA);

  const xbTelemetry = resolveUnifiedFleetTelemetry(fleetMap.XBRIONES, now);
  assert.equal(xbTelemetry.isLive, true);
  assert.equal(xbTelemetry.statusLabel, 'En ruta');
  assert.equal(xbTelemetry.battery, null);
  assert.equal(xbTelemetry.batteryLabel, 'N/D (iOS)');
  assert.equal(xbTelemetry.speedKmh, 32);
  assert.equal(xbTelemetry.reportAgeLabel, 'hace 20s');

  const faTelemetry = resolveUnifiedFleetTelemetry(fleetMap.FABARCA, now);
  assert.equal(faTelemetry.isLive, false);
  assert.equal(faTelemetry.isDisconnectedToday, true);
  assert.equal(faTelemetry.statusLabel, 'Desconectado hoy');
  assert.equal(faTelemetry.battery, 44);
  assert.equal(faTelemetry.batteryLabel, '44%');

  const emptyTelemetry = resolveUnifiedFleetTelemetry(null, now);
  assert.equal(emptyTelemetry.isLive, false);
  assert.equal(emptyTelemetry.hasValidCoordinates, false);
  assert.equal(emptyTelemetry.battery, null);
  assert.equal(emptyTelemetry.batteryLabel, 'N/D');
  assert.equal(emptyTelemetry.speedKmh, 0);
});

test('sanitizeLocationSyncPayload rejects invalid coordinates and clamps out-of-range telemetry', () => {
  assert.equal(sanitizeLocationSyncPayload({ usuario: '', lat: -2.17, lng: -79.9 }), null);
  assert.equal(sanitizeLocationSyncPayload({ usuario: 'vend1', lat: 95, lng: -79.9 }), null);

  const clean = sanitizeLocationSyncPayload({
    usuario: 'vend01',
    rol: 'VENDEDOR',
    lat: -2.17091234,
    lng: -79.92241234,
    precision: 6.42,
    velocidad: 45.28,
    bateria: 150,
    cargando: true,
    tipoDispositivo: 'Android',
    enRuta: true,
    dispositivo: 'Android · App Instalada',
  });
  assert.ok(clean);
  assert.equal(clean.bateria, 100);
  assert.equal(clean.cargando, true);
  assert.equal(clean.tipoDispositivo, 'Android');
  assert.equal(clean.lat, -2.170912);
  assert.ok(calculateGpsDistanceMeters(-2.17, -79.9, -2.17, -79.9) === 0);

  // Critical Safari iOS rule: null battery must NEVER become 0
  const iosClean = sanitizeLocationSyncPayload({
    usuario: 'vend_ios',
    rol: 'VENDEDOR',
    lat: -2.171,
    lng: -79.922,
    bateria: null,
    cargando: null,
    tipoDispositivo: 'iPhone',
    dispositivo: 'iPhone · Safari',
  });
  assert.ok(iosClean);
  assert.equal(iosClean.bateria, null);
  assert.equal(iosClean.cargando, null);
  assert.equal(iosClean.tipoDispositivo, 'iPhone');
  assert.equal(iosClean.dispositivo, 'iPhone · Safari');
});

test('LatinaWebApi ubicaciones POST endpoints send apiKey inside JSON body with exact schemas', async () => {
  const capturedCalls: Array<{ url: string; method: string; body: any }> = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = String(init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    capturedCalls.push({ url, method, body });

    if (url.endsWith(LATINA_UBICACIONES_ACTIVAS_PATH)) {
      return new Response(
        JSON.stringify({
          ubicaciones: [
            {
              Usuario: 'VEND01',
              NombreCompleto: 'Carlos Vera',
              Rol: 'EJECUTIVO',
              Lat: -2.1709,
              Lng: -79.9224,
              Velocidad: 28,
              Bateria: 82,
              Cargando: false,
              TipoDispositivo: 'Android',
              EnRuta: true,
              Timestamp: new Date().toISOString(),
              KmHoy: 14.5,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith(LATINA_UBICACIONES_HISTORIAL_PATH)) {
      return new Response(
        JSON.stringify({
          historial: [
            {
              Usuario: 'VEND01',
              Lat: -2.172,
              Lng: -79.923,
              Velocidad: 22,
              Timestamp: '2026-12-17T14:10:00.000Z',
            },
            {
              Usuario: 'VEND01',
              Lat: 0,
              Lng: 0,
              Timestamp: '2026-12-17T14:05:00.000Z',
            },
            {
              Usuario: 'VEND01',
              Lat: -2.1709,
              Lng: -79.9224,
              Velocidad: 15,
              Timestamp: '2026-12-17T14:00:00.000Z',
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

  const baseUrl = 'https://api.industriallatina.com';
  const testApiKey = 'unit-test-syspro-key';

  // 1. Sync GPS
  const syncRes = await syncLocationToServer(
    {
      usuario: 'VEND01',
      nombreCompleto: 'Carlos Vera',
      rol: 'EJECUTIVO',
      lat: -2.1709,
      lng: -79.9224,
      precision: 8,
      velocidad: 25,
      bateria: 80,
      cargando: false,
      tipoDispositivo: 'Android',
      timestamp: '2026-12-17T14:00:00.000Z',
      dispositivo: 'Android · App Móvil',
      enRuta: true,
    },
    LATINA_UBICACIONES_SYNC_PATH,
    { apiBaseUrl: baseUrl, apiKey: testApiKey, fetchImpl: mockFetch }
  );
  assert.equal(syncRes.ok, true);
  assert.equal(capturedCalls[0].method, 'POST');
  assert.equal(capturedCalls[0].url, `${baseUrl}/api/syspro/geolatina/ubicaciones/sync`);
  assert.equal(capturedCalls[0].body.apiKey, testApiKey);
  assert.equal(capturedCalls[0].body.usuario, 'VEND01');

  // 2. Activas en vivo
  const activeRes = await fetchActiveLiveLocations(
    {
      apiBaseUrl: baseUrl,
      apiKey: testApiKey,
      usuario: 'XBRIONES',
      nivel: 4,
      minutosOnline: 5,
      soloHoy: false,
    },
    undefined,
    mockFetch
  );
  assert.equal(activeRes.ok, true);
  assert.equal(activeRes.ubicaciones.length, 1);
  assert.equal(activeRes.ubicaciones[0].usuario, 'VEND01');
  assert.equal(activeRes.ubicaciones[0].todayKm, 14.5);
  assert.equal(capturedCalls[1].method, 'POST');
  assert.equal(capturedCalls[1].url, `${baseUrl}/api/syspro/geolatina/ubicaciones/activas`);
  assert.deepEqual(capturedCalls[1].body, {
    apiKey: testApiKey,
    usuario: 'XBRIONES',
    nivel: 4,
    minutosOnline: 5,
    soloHoy: false,
    fecha: getEcuadorTodayDateString(),
  });

  // 3. Historial diario
  const histRes = await fetchDailyLocationHistory(
    {
      apiBaseUrl: baseUrl,
      apiKey: testApiKey,
      usuario: 'VEND01',
      fecha: '2026-12-17',
    },
    mockFetch
  );
  assert.equal(histRes.ok, true);
  assert.equal(histRes.puntos.length, 2); // (0,0) filtered out, sorted chronologically in Ecuador UTC-5
  assert.equal(histRes.puntos[0].timestamp, '2026-12-17T09:00:00-05:00');
  assert.equal(histRes.puntos[1].timestamp, '2026-12-17T09:10:00-05:00');
  assert.equal(capturedCalls[2].method, 'POST');
  assert.equal(capturedCalls[2].url, `${baseUrl}/api/syspro/geolatina/ubicaciones/historial`);
  assert.deepEqual(capturedCalls[2].body, {
    apiKey: testApiKey,
    usuario: 'VEND01',
    fecha: '2026-12-17',
  });

  // Verify default payload builders and Ecuador -05:00 timestamp on FechaDispositivo (never UTC Z)
  assert.deepEqual(buildActiveLocationsRequestBody({ usuario: 'XBRIONES', nivel: 4 }), {
    usuario: 'XBRIONES',
    nivel: 4,
    minutosOnline: 5,
    soloHoy: true,
    fecha: getEcuadorTodayDateString(),
  });
  assert.deepEqual(buildLocationHistoryRequestBody({ usuario: 'VEND01', fecha: '2026-12-17' }), {
    usuario: 'VEND01',
    fecha: '2026-12-17',
  });
  const syncBody = buildSyncLocationRequestBody(
    {
      usuario: 'VEND01',
      rol: 'EJECUTIVO',
      lat: -2.17,
      lng: -79.92,
      precision: 5,
      velocidad: 10,
      bateria: null,
      cargando: null,
      tipoDispositivo: 'iPhone',
      timestamp: '2026-12-17T14:00:00.000Z',
      dispositivo: 'iPhone · Safari',
      enRuta: true,
    },
    'k123'
  );
  assert.equal(syncBody.apiKey, 'k123');
  assert.equal(syncBody.timestamp, '2026-12-17T09:00:00-05:00');
  assert.equal(syncBody.FechaDispositivo, '2026-12-17T09:00:00-05:00');
  assert.ok(!String(syncBody.FechaDispositivo).endsWith('Z'));
});

test('server-authoritative segundosDesdeReporte eliminates +5h drift and drives isPulsingLive (<=180s)', async () => {
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        ubicaciones: [
          {
            Usuario: 'DTEJADA',
            NombreCompleto: 'Diego Tejada',
            Rol: 'EJECUTIVO',
            Lat: -2.171,
            Lng: -79.922,
            Velocidad: 24,
            Bateria: null,
            TipoDispositivo: 'iPhone',
            EnRuta: true,
            // Even if SQL Server sends a naive date 5 hours off, segundosDesdeReporte = 8 is authoritative
            FechaDispositivo: '2026-12-17T05:00:00',
            segundosDesdeReporte: 8,
          },
          {
            Usuario: 'MGOMEZ',
            NombreCompleto: 'María Gómez',
            Rol: 'SUPERVISOR',
            Lat: -2.185,
            Lng: -79.91,
            Velocidad: 0,
            Bateria: 76,
            TipoDispositivo: 'Android',
            EnRuta: false,
            FechaDispositivo: '2026-12-17T05:00:00',
            segundosDesdeReporte: 220,
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as unknown as typeof fetch;

  const activeRes = await fetchActiveLiveLocations(
    {
      apiBaseUrl: 'https://api.industriallatina.com',
      apiKey: 'unit-test-key',
      usuario: 'XBRIONES',
      nivel: 4,
      minutosOnline: 5,
      soloHoy: false,
    },
    undefined,
    mockFetch
  );

  assert.equal(activeRes.ok, true);
  const nowMs = Date.now();
  const fleetMap = buildLiveFleetByUserMap(activeRes.ubicaciones, nowMs);

  const dtejada = resolveUnifiedFleetTelemetry(fleetMap.DTEJADA, nowMs);
  assert.equal(dtejada.isLive, true);
  assert.equal(dtejada.isPulsingLive, true);
  assert.equal(dtejada.statusLabel, 'En ruta');
  assert.equal(dtejada.reportAgeLabel, 'hace 8s');
  assert.equal(dtejada.batteryLabel, 'N/D (iOS)');

  const mgomez = resolveUnifiedFleetTelemetry(fleetMap.MGOMEZ, nowMs);
  assert.equal(mgomez.isLive, true);
  assert.equal(mgomez.isPulsingLive, false); // > 180s and <= 300s
  assert.equal(mgomez.status, 'EN_LINEA');
  assert.equal(mgomez.statusLabel, 'En vivo');
  assert.equal(mgomez.reportAgeLabel, 'hace 3m');
});




