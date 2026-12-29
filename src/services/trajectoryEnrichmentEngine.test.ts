import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSphericalBearingDeg,
  detectRealTrajectoryStops,
  enrichTrajectoryNodes,
  shouldPreferRealGpsPath,
} from './trajectoryEnrichmentEngine';

test('calculateSphericalBearingDeg calcula rumbos cardinales reales (0, 90, 180, 270)', () => {
  const origin = { lat: -2.17, lng: -79.92 };
  const north = { lat: -2.16, lng: -79.92 };
  const east = { lat: -2.17, lng: -79.91 };
  const south = { lat: -2.18, lng: -79.92 };
  const west = { lat: -2.17, lng: -79.93 };

  assert.equal(calculateSphericalBearingDeg(origin, north), 0);
  assert.equal(calculateSphericalBearingDeg(origin, east), 90);
  assert.equal(calculateSphericalBearingDeg(origin, south), 180);
  assert.equal(calculateSphericalBearingDeg(origin, west), 270);
  assert.equal(calculateSphericalBearingDeg(origin, origin), 0);
});

test('shouldPreferRealGpsPath exige al menos 2 coordenadas GPS válidas', () => {
  assert.equal(shouldPreferRealGpsPath([]), false);
  assert.equal(shouldPreferRealGpsPath([{ lat: -2.17, lng: -79.92 }]), false);
  assert.equal(shouldPreferRealGpsPath([{ lat: 0, lng: 0 }, { lat: -2.17, lng: -79.92 }]), false);
  assert.equal(
    shouldPreferRealGpsPath([
      { lat: -2.17, lng: -79.92 },
      { lat: -2.171, lng: -79.921 },
    ]),
    true
  );
});

test('detectRealTrajectoryStops detecta paradas >= 5 min en <= 35 m y clasifica cliente vs no registrada', () => {
  const baseMs = Date.parse('2026-12-19T09:00:00-05:00');
  const points = [
    // Parada 1 (8 min dentro de ~10m) cerca de un cliente registrado
    { lat: -2.1700, lng: -79.9200, epochMs: baseMs },
    { lat: -2.17005, lng: -79.92005, epochMs: baseMs + 4 * 60_000 },
    { lat: -2.17008, lng: -79.92002, epochMs: baseMs + 8 * 60_000 },
    // Tránsito
    { lat: -2.1750, lng: -79.9250, epochMs: baseMs + 12 * 60_000 },
    // Parada 2 (7 min dentro de ~10m) lejos de cualquier cliente -> parada no registrada
    { lat: -2.1820, lng: -79.9300, epochMs: baseMs + 15 * 60_000 },
    { lat: -2.18204, lng: -79.93004, epochMs: baseMs + 22 * 60_000 },
  ];

  const visits = [
    {
      lat: -2.1701,
      lng: -79.9201,
      name: 'Ferretería Industrial Sur',
      status: 'completada' as const,
    },
  ];

  const stops = detectRealTrajectoryStops(points, visits);
  assert.equal(stops.length, 2);

  assert.equal(stops[0].isClientStop, true);
  assert.equal(stops[0].isUnregisteredStop, false);
  assert.equal(stops[0].stoppedMinutes, 8);
  assert.equal(stops[0].matchedVisitName, 'Ferretería Industrial Sur');

  assert.equal(stops[1].isClientStop, false);
  assert.equal(stops[1].isUnregisteredStop, true);
  assert.equal(stops[1].stoppedMinutes, 7);
});

test('enrichTrajectoryNodes calcula km acumulados, rumbo real y propaga red/batería por punto', () => {
  const rawPoints = [
    {
      lat: -2.17,
      lng: -79.92,
      timestamp: '2026-12-19T08:00:00-05:00',
      velocidad: 28,
      precision: 6,
      bateria: 88,
      cargando: false,
      tipoDispositivo: 'Android',
      tipoRed: 'DATOS_MOVILES',
      detalleRed: '4G',
    },
    {
      lat: -2.17,
      lng: -79.91,
      timestamp: '2026-12-19T08:05:00-05:00',
      velocidad: 32,
      precision: 5,
      bateria: 86,
      cargando: false,
      tipoDispositivo: 'Android',
      tipoRed: 'WIFI',
      detalleRed: 'Wi-Fi',
    },
  ];

  const nodes = enrichTrajectoryNodes(rawPoints, [], {
    userId: 'FABARCA',
    userName: 'Fabian Abarca',
  });

  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].heading, 90);
  assert.equal(nodes[0].cumulativeDistanceKm, 0);
  assert.ok((nodes[1].cumulativeDistanceKm ?? 0) > 1.0 && (nodes[1].cumulativeDistanceKm ?? 0) < 1.2);
  assert.equal(nodes[0].tipoRed, 'DATOS_MOVILES');
  assert.equal(nodes[1].tipoRed, 'WIFI');
  assert.equal(nodes[1].battery, 86);
});
