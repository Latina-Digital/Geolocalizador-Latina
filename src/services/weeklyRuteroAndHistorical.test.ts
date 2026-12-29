/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pruebas unitarias integrales para:
 *  1) Filtro estricto día a día (America/Guayaquil) + Modo Histórico + "Desconectado hoy"
 *  2) Coordenadas GPS a 7 decimales en visitas + Exportación exclusiva XBRIONES (13 columnas, fórmula-safe CSV)
 *  3) Rutero Semanal (Lunes a Sábado), Adicionales, cumplimiento y Hoja de Ruta (PDF + Excel/CSV)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ActiveUserLocationRecord,
  buildActiveLocationsRequestBody,
  filterFleetRecordsForDate,
  resolveUnifiedFleetTelemetry,
} from './liveLocationService';
import {
  buildRegisterVisitPayload,
  formatCoordinate7Decimals,
} from './visitPersistenceService';
import {
  COORDINATES_EXPORT_CSV_HEADERS,
  buildCoordinatesBaseCsv,
  canDownloadCoordinatesBase,
  fetchCoordinatesBaseForExport,
  normalizeCoordinatesExportRows,
  sanitizeCsvCell,
} from './coordinatesExportService';
import {
  WEEKLY_RUTERO_CSV_HEADERS,
  WeeklyRuteroItem,
  buildMondayToSaturdayDays,
  buildWeeklyRuteroCsv,
  computeWeeklyRuteroSummary,
  consultarRuteroSemanal,
  createWeeklyRuteroJsPdf,
  getMondayOfWeekEcuador,
  shiftWeekMonday,
} from './weeklyRuteroService';

function makeFleetRecord(
  overrides: Partial<ActiveUserLocationRecord>
): ActiveUserLocationRecord {
  return {
    usuario: 'FABARCA',
    nombreCompleto: 'Fabricio Abarca',
    rol: 'EJECUTIVO',
    nivelJerarquico: 1,
    codigoSupervisor: 'JPEREZ',
    zona: 'Guayaquil',
    lat: -2.1709979,
    lng: -79.9223592,
    precision: 8,
    velocidad: 15,
    bateria: 82,
    cargando: false,
    tipoDispositivo: 'ANDROID',
    dispositivo: 'Android',
    enRuta: true,
    timestamp: '2026-12-19T10:15:00-05:00',
    connectionStatus: 'EN_RUTA',
    secondsAgo: 20,
    segundosDesdeReporte: 20,
    serverSegundosDesdeReporte: 20,
    todayKm: 12.4,
    pointsCount: 18,
    ...overrides,
  };
}

// ============================================================================
// 1. FILTRO ESTRICTO DÍA A DÍA + MODO HISTÓRICO
// ============================================================================

test('buildActiveLocationsRequestBody defaults to soloHoy=true and includes Ecuador fecha', () => {
  const body = buildActiveLocationsRequestBody({
    apiKey: '  secret-key  ',
    usuario: 'XBRIONES',
    nivel: 4,
    fecha: '2026-12-19',
  });
  assert.equal(body.apiKey, 'secret-key');
  assert.equal(body.soloHoy, true);
  assert.equal(body.fecha, '2026-12-19');
  assert.equal(body.minutosOnline, 5);
});

test('filterFleetRecordsForDate excludes yesterday pins on today view and returns 0 when none reported today', () => {
  const yesterdayRec = makeFleetRecord({
    usuario: 'YESTERDAY_USER',
    timestamp: '2026-12-18T18:30:00-05:00',
    secondsAgo: 54_000,
    segundosDesdeReporte: 54_000,
    serverSegundosDesdeReporte: 54_000,
    connectionStatus: 'FUERA_DE_LINEA',
  });
  const todayOnlineRec = makeFleetRecord({
    usuario: 'TODAY_ONLINE',
    timestamp: '2026-12-19T09:50:00-05:00',
    secondsAgo: 30,
    segundosDesdeReporte: 30,
    serverSegundosDesdeReporte: 30,
    connectionStatus: 'EN_RUTA',
  });
  const todayDisconnectedRec = makeFleetRecord({
    usuario: 'TODAY_OFFLINE',
    timestamp: '2026-12-19T08:00:00-05:00',
    secondsAgo: 7200,
    segundosDesdeReporte: 7200,
    serverSegundosDesdeReporte: 7200,
    connectionStatus: 'FUERA_DE_LINEA',
  });

  // Solo hoy (19/12/2026): excluye estrictamente el registro del 18/12/2026
  const onlyToday = filterFleetRecordsForDate(
    [yesterdayRec, todayOnlineRec, todayDisconnectedRec],
    '2026-12-19',
    true
  );
  assert.deepEqual(
    onlyToday.map((r) => r.usuario),
    ['TODAY_ONLINE', 'TODAY_OFFLINE']
  );

  // Si nadie se conectó hoy, el mapa arranca limpio con 0 pines
  const emptyToday = filterFleetRecordsForDate([yesterdayRec], '2026-12-19', true);
  assert.equal(emptyToday.length, 0);

  // En Modo Histórico para 18/12/2026, incluye solo el registro del 18/12/2026
  const historical = filterFleetRecordsForDate(
    [yesterdayRec, todayOnlineRec],
    '2026-12-18',
    false
  );
  assert.deepEqual(
    historical.map((r) => r.usuario),
    ['YESTERDAY_USER']
  );
});

test('resolveUnifiedFleetTelemetry labels user who reported today >5m ago as "Desconectado hoy"', () => {
  const nowMs = Date.parse('2026-12-19T12:00:00-05:00');
  const rec = makeFleetRecord({
    timestamp: '2026-12-19T11:30:00-05:00',
    secondsAgo: 1800,
    segundosDesdeReporte: 1800,
    serverSegundosDesdeReporte: 1800,
    connectionStatus: 'FUERA_DE_LINEA',
    receivedAtMs: nowMs,
  });

  const unified = resolveUnifiedFleetTelemetry(rec, nowMs);
  assert.equal(unified.isLive, false);
  assert.equal(unified.isDisconnectedToday, true);
  assert.equal(unified.statusLabel, 'Desconectado hoy');
});

// ============================================================================
// 2. VISITAS CON 7 DECIMALES + BASE DE COORDENADAS EXCLUSIVA XBRIONES
// ============================================================================

test('buildRegisterVisitPayload formats GPS coordinates to 7 decimals and preserves rutero/gestion fields', () => {
  assert.equal(formatCoordinate7Decimals(-2.17099794444), -2.1709979);
  const payload = buildRegisterVisitPayload(
    {
      usuario: 'FABARCA',
      nombreCompleto: 'Fabricio Abarca',
      rol: 'EJECUTIVO',
      codigoSupervisor: 'JPEREZ',
      zona: 'Guayaquil',
      codigoCliente: 'CLI-101',
      nombreCliente: 'Ferretería Central',
      direccionCliente: 'Av. 9 de Octubre 123',
      latVisita: -2.170997944,
      lngVisita: -79.922359288,
      latCliente: -2.171001122,
      lngCliente: -79.922350011,
      distanciaMetros: 12,
      dentroGeocerca: true,
      tipoVisita: 'Visita Técnica',
      resultado: 'Pedido tomado',
      gestionRealizada: 'Cotización y cierre de pedido',
      observaciones: 'Cliente confirmó despacho',
      fotoBase64: null,
      fechaCheckIn: '2026-12-19T10:00:00-05:00',
      fechaCheckOut: '2026-12-19T10:25:00-05:00',
      duracionMinutos: 25,
      bateria: 77,
      tipoDispositivo: 'ANDROID',
      montoGestion: 450.5,
      idRuteroItem: 'rut-99',
      precision: 6.44,
    },
    '  KEY123  '
  );

  assert.equal(payload.apiKey, 'KEY123');
  assert.equal(payload.latVisita, -2.1709979);
  assert.equal(payload.lngVisita, -79.9223593);
  assert.equal(payload.direccionCliente, 'Av. 9 de Octubre 123');
  assert.equal(payload.gestionRealizada, 'Cotización y cierre de pedido');
  assert.equal(payload.idRuteroItem, 'rut-99');
  assert.equal(payload.montoGestion, 450.5);
  assert.equal(payload.precision, 6.4);
  assert.ok(payload.fechaCheckIn.endsWith('-05:00'));
});

test('canDownloadCoordinatesBase strictly allows ONLY XBRIONES or Level 4 Super Admin', () => {
  assert.equal(canDownloadCoordinatesBase({ usuario: 'XBRIONES', hierarchyLevel: 1 }), true);
  assert.equal(canDownloadCoordinatesBase({ usuario: 'xbriones ', hierarchyLevel: 4 }), true);
  assert.equal(canDownloadCoordinatesBase({ usuario: 'ADMIN_L4', hierarchyLevel: 4 }), true);
  assert.equal(canDownloadCoordinatesBase({ usuario: 'JEFE_NORTE', rol: 'JEFE_VENTAS', hierarchyLevel: 3 }), false);
  assert.equal(canDownloadCoordinatesBase({ usuario: 'SUP_GYE', rol: 'SUPERVISOR', hierarchyLevel: 2 }), false);
  assert.equal(canDownloadCoordinatesBase({ usuario: 'FABARCA', rol: 'EJECUTIVO', hierarchyLevel: 1 }), false);
  assert.equal(canDownloadCoordinatesBase(null), false);
});

test('buildCoordinatesBaseCsv outputs UTF-8 BOM, exact 13 columns, 7-decimal coords and neutralizes CSV formulas', () => {
  const rows = normalizeCoordinatesExportRows(
    [
      {
        codigoCliente: 'CLI-001',
        nombreCliente: '=HYPERLINK("http://evil.com","Click")',
        direccionCliente: 'Av. Kennedy',
        latVisita: -2.1709979,
        lngVisita: -79.9223592,
        precision: 5.5,
        usuario: 'FABARCA',
        nombreCompleto: 'Fabricio Abarca',
        zona: 'Guayaquil',
        tipoVisita: 'Venta',
        resultado: 'Pedido tomado',
        gestionRealizada: '+SUM(1,2) pedido urgente',
        fechaCheckIn: '2026-12-19T11:00:00-05:00',
      },
      {
        codigoCliente: 'CLI-001',
        nombreCliente: 'Ferretería Vieja',
        direccionCliente: 'Av. Kennedy',
        latVisita: -2.18,
        lngVisita: -79.93,
        precision: 12,
        usuario: 'FABARCA',
        nombreCompleto: 'Fabricio Abarca',
        zona: 'Guayaquil',
        tipoVisita: 'Seguimiento',
        resultado: 'Visitado',
        gestionRealizada: 'Visita anterior',
        fechaCheckIn: '2026-12-18T09:00:00-05:00',
      },
    ],
    true
  );

  // Deduplicado a la última coordenada verificada por cliente
  assert.equal(rows.length, 1);
  assert.equal(rows[0].latitud, -2.1709979);

  const csv = buildCoordinatesBaseCsv(rows);
  assert.ok(csv.startsWith('\uFEFF'), 'Debe iniciar con UTF-8 BOM para Excel');
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], COORDINATES_EXPORT_CSV_HEADERS.join(','));
  assert.equal(COORDINATES_EXPORT_CSV_HEADERS.length, 13);
  assert.ok(lines[1].includes('-2.1709979,-79.9223592'));
  // Neutralización de fórmula CSV
  assert.ok(lines[1].includes(`"'=HYPERLINK(`));
  assert.ok(lines[1].includes(`"'+SUM(1,2) pedido urgente"`));
  // Coordenadas negativas puras NO se corrompen con apóstrofe
  assert.equal(sanitizeCsvCell('-2.1709979'), `"-2.1709979"`);
  assert.equal(sanitizeCsvCell('=CMD()'), `"'=CMD()"`);
});

// ============================================================================
// 3. RUTERO SEMANAL (LUNES A SÁBADO), ADICIONALES Y HOJA DE RUTA (PDF + CSV)
// ============================================================================

test('weekly calendar builds exactly 6 days Monday to Saturday and shifts weeks accurately', () => {
  const monday = getMondayOfWeekEcuador('2026-12-19'); // Sábado 19/12/2026 -> Lunes 14/12/2026
  assert.equal(monday, '2026-12-14');
  assert.equal(shiftWeekMonday(monday, 1), '2026-12-21');
  assert.equal(shiftWeekMonday(monday, -1), '2026-12-07');

  const days = buildMondayToSaturdayDays(monday, '2026-12-19');
  assert.equal(days.length, 6);
  assert.deepEqual(
    days.map((d) => d.dayName),
    ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
  );
  assert.equal(days[0].fechaYmd, '2026-12-14');
  assert.equal(days[5].fechaYmd, '2026-12-19');
  assert.equal(days[5].isToday, true);
});

test('computeWeeklyRuteroSummary, buildWeeklyRuteroCsv and createWeeklyRuteroJsPdf produce valid outputs', () => {
  const sampleItems: WeeklyRuteroItem[] = [
    {
      id: 'rut-1',
      semanaInicio: '2026-12-14',
      fechaDia: '2026-12-14',
      diaSemana: 1,
      usuarioAsignado: 'FABARCA',
      nombreUsuarioAsignado: 'Fabricio Abarca',
      ordenVisita: 1,
      codigoCliente: 'CLI-001',
      nombreCliente: 'Distribuidora Pacífico',
      direccionCliente: 'Km 4.5 Vía Daule',
      latCliente: -2.1456789,
      lngCliente: -79.9345678,
      gestionPlanificada: 'Venta',
      detalleObjetivo: 'Reposición de inventario',
      esAdicional: false,
      estado: 'CUMPLIDA',
      gestionRealizada: 'Pedido confirmado $1,200',
    },
    {
      id: 'rut-2',
      semanaInicio: '2026-12-14',
      fechaDia: '2026-12-15',
      diaSemana: 2,
      usuarioAsignado: 'FABARCA',
      nombreUsuarioAsignado: 'Fabricio Abarca',
      ordenVisita: 1,
      codigoCliente: 'CLI-002',
      nombreCliente: 'Constructora Norte',
      direccionCliente: 'Av. Francisco de Orellana',
      latCliente: null,
      lngCliente: null,
      gestionPlanificada: 'Cobranza',
      detalleObjetivo: 'Cobro factura vencida',
      esAdicional: false,
      estado: 'PENDIENTE',
      gestionRealizada: '',
    },
    {
      id: 'rut-3',
      semanaInicio: '2026-12-14',
      fechaDia: '2026-12-19',
      diaSemana: 6,
      usuarioAsignado: 'FABARCA',
      nombreUsuarioAsignado: 'Fabricio Abarca',
      ordenVisita: 1,
      codigoCliente: 'CLI-ADIC',
      nombreCliente: 'Ferretería El Progreso',
      direccionCliente: 'Durán Centro',
      latCliente: -2.1755555,
      lngCliente: -79.8355555,
      gestionPlanificada: 'Prospección',
      detalleObjetivo: 'Cliente adicional visitado en ruta',
      esAdicional: true,
      estado: 'CUMPLIDA',
      gestionRealizada: 'Apertura de ficha comercial',
    },
  ];

  const summary = computeWeeklyRuteroSummary(sampleItems);
  assert.equal(summary.plannedCount, 2);
  assert.equal(summary.plannedCompletedCount, 1);
  assert.equal(summary.adicionalesCount, 1);
  assert.equal(summary.adicionalesCompletedCount, 1);
  assert.equal(summary.totalCount, 3);
  assert.equal(summary.compliancePct, 50);

  const meta = {
    usuarioAsignado: 'FABARCA',
    nombreUsuarioAsignado: 'Fabricio Abarca',
    zona: 'Guayaquil',
    semanaInicio: '2026-12-14',
  };

  const csv = buildWeeklyRuteroCsv(sampleItems, meta);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.equal(WEEKLY_RUTERO_CSV_HEADERS.length, 11);
  assert.ok(csv.includes('Distribuidora Pacífico'));
  assert.ok(csv.includes('Adicional'));
  assert.ok(csv.includes('-2.1456789, -79.9345678'));
  assert.ok(csv.includes('Cumplimiento: 50%'));

  const doc = createWeeklyRuteroJsPdf(sampleItems, meta, null);
  const pdfOutput = doc.output('datauristring');
  assert.ok(
    pdfOutput.startsWith('data:application/pdf'),
    'El PDF corporativo de Hoja de Ruta debe generarse válidamente'
  );
  const rawPdf = doc.output();
  assert.ok(rawPdf.startsWith('%PDF-'), 'El stream PDF debe tener encabezado válido %PDF-');
});

test('fetchCoordinatesBaseForExport and consultarRuteroSemanal send canonical proxy target and API key headers', async () => {
  let coordsHeaders: Record<string, string> = {};
  const coordsRes = await fetchCoordinatesBaseForExport(
    {
      apiBaseUrl: 'http://181.78.203.134:7070/',
      apiKey: '  EXPORT-KEY-77  ',
      usuario: 'XBRIONES',
      nivel: 4,
      fechaInicio: '2026-12-01',
      fechaFin: '2026-12-19',
      soloUltimaPorCliente: true,
      adminAuthToken: 'hmac-admin-token-xyz',
    },
    (async (_url: string | URL | Request, init?: RequestInit) => {
      coordsHeaders = (init?.headers || {}) as Record<string, string>;
      return new Response(JSON.stringify({ ok: true, coordenadas: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch
  );

  assert.equal(coordsRes.ok, true);
  assert.equal(coordsHeaders['x-syspro-target-base'], 'http://181.78.203.134:7070');
  assert.equal(coordsHeaders['x-syspro-target-path'], '/api/syspro/geolatina/visitas/exportar-coordenadas');
  assert.equal(coordsHeaders['X-API-KEY'], 'EXPORT-KEY-77');
  assert.equal(coordsHeaders['X-Latina-ApiKey'], 'EXPORT-KEY-77');
  assert.equal(coordsHeaders['Authorization'], 'Bearer hmac-admin-token-xyz');

  let ruteroHeaders: Record<string, string> = {};
  const ruteroRes = await consultarRuteroSemanal(
    {
      apiBaseUrl: 'http://181.78.203.134:7070/',
      apiKey: '  RUTERO-KEY-88  ',
      usuario: 'XBRIONES',
      nivel: 4,
      semanaInicio: '2026-12-14',
    },
    (async (_url: string | URL | Request, init?: RequestInit) => {
      ruteroHeaders = (init?.headers || {}) as Record<string, string>;
      return new Response(JSON.stringify({ ok: true, items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch
  );

  assert.equal(ruteroRes.ok, true);
  assert.equal(ruteroHeaders['x-syspro-target-base'], 'http://181.78.203.134:7070');
  assert.equal(ruteroHeaders['x-syspro-target-path'], '/api/syspro/geolatina/rutero/consultar');
  assert.equal(ruteroHeaders['X-API-KEY'], 'RUTERO-KEY-88');
  assert.equal(ruteroHeaders['X-Latina-ApiKey'], 'RUTERO-KEY-88');
});
