import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  collectActiveExecutiveRoutePoints,
  computeSmartAutoCenterPadding,
  computeSmartAutoCenterPlan,
  shouldPauseSmartAutoCenterOnUserGesture,
  DEFAULT_SINGLE_POINT_ZOOM,
  DEFAULT_MAX_FIT_ZOOM,
  SHORT_ROUTE_MAX_FIT_ZOOM,
} from './smartMapAutoCenterEngine';

describe('smartMapAutoCenterEngine', () => {
  it('recolecta y deduplica todos los puntos activos válidos en Ecuador filtrando coordenadas inválidas', () => {
    const collected = collectActiveExecutiveRoutePoints({
      routeHistory: [
        { lat: -2.1482, lng: -79.8952 }, // Guayaquil norte
        { lat: 0, lng: 0 }, // inválido fuera de Ecuador
        { lat: Number.NaN, lng: -79.9 }, // inválido NaN
      ],
      visits: [
        { lat: -2.1482, lng: -79.8952, status: 'COMPLETED' }, // duplicado exacto
        { lat: -2.1709, lng: -79.9224, status: 'IN_PROGRESS' }, // Guayaquil centro
        { lat: 40.7128, lng: -74.006, status: 'SCHEDULED' }, // Nueva York (fuera de Ecuador)
      ],
      liveTrajectoryNodes: [
        { lat: -2.1615, lng: -79.9081 },
      ],
      detailedRoadSteps: [
        { lat: -2.1482, lng: -79.8952 },
        { lat: -2.1401, lng: -79.9305 }, // curva vial que sobresale al norte y oeste
        { lat: -2.1709, lng: -79.9224 },
      ],
      activeLivePosition: { lat: -2.1855, lng: -79.8891 },
    });

    // 4 puntos clave únicos: routeHistory[0], visits[1], liveTrajectoryNodes[0], activeLivePosition
    assert.equal(collected.keyRoutePoints.length, 4);
    // 5 vértices de encuadre (los 4 clave + 1 vértice vial sobresaliente)
    assert.equal(collected.framedPoints.length, 5);
  });

  it('calcula FIT_BOUNDS abarcando paradas, visitas, posición en vivo y extremos viales', () => {
    const collected = collectActiveExecutiveRoutePoints({
      routeHistory: [{ lat: -2.1482, lng: -79.8952 }],
      visits: [
        { lat: -2.1709, lng: -79.9224 },
        { lat: -2.1920, lng: -79.8840 },
      ],
      detailedRoadSteps: [
        { lat: -2.1390, lng: -79.9310 }, // extremo noroeste vial
      ],
      activeLivePosition: { lat: -2.1855, lng: -79.8891 },
    });

    const plan = computeSmartAutoCenterPlan(collected, {
      isFullscreen: false,
      viewportWidth: 1440,
    });

    assert.equal(plan.mode, 'FIT_BOUNDS');
    assert.equal(plan.pointsCount, 4);
    assert.equal(plan.framedVerticesCount, 5);
    assert.ok(plan.bounds);
    assert.equal(plan.bounds.north, -2.139);
    assert.equal(plan.bounds.south, -2.192);
    assert.equal(plan.bounds.west, -79.931);
    assert.equal(plan.bounds.east, -79.884);
    assert.equal(plan.maxZoomAfterFit, DEFAULT_MAX_FIT_ZOOM);
    assert.ok(plan.spanMeters > 5000);
    assert.equal(plan.padding.bottom, 72); // despeja leyenda inferior en desktop
  });

  it('cambia la firma determinística al añadir un nuevo punto activo que amplía el recorrido', () => {
    const initialPlan = computeSmartAutoCenterPlan(
      collectActiveExecutiveRoutePoints({
        visits: [
          { lat: -2.1482, lng: -79.8952 },
          { lat: -2.1709, lng: -79.9224 },
        ],
      })
    );

    const updatedPlan = computeSmartAutoCenterPlan(
      collectActiveExecutiveRoutePoints({
        visits: [
          { lat: -2.1482, lng: -79.8952 },
          { lat: -2.1709, lng: -79.9224 },
          { lat: -2.2105, lng: -79.9012 },
        ],
      })
    );

    assert.notEqual(initialPlan.signature, updatedPlan.signature);
    assert.equal(updatedPlan.pointsCount, 3);
  });

  it('usa CENTER_POINT con zoom óptimo de calle para un solo punto o puntos muy cercanos (<45m)', () => {
    const singlePlan = computeSmartAutoCenterPlan(
      collectActiveExecutiveRoutePoints({
        activeLivePosition: { lat: -0.1807, lng: -78.4678 }, // Quito
      })
    );

    assert.equal(singlePlan.mode, 'CENTER_POINT');
    assert.equal(singlePlan.pointsCount, 1);
    assert.equal(singlePlan.targetZoom, DEFAULT_SINGLE_POINT_ZOOM);
    assert.deepEqual(singlePlan.center, { lat: -0.1807, lng: -78.4678 });

    const tightClusterPlan = computeSmartAutoCenterPlan(
      collectActiveExecutiveRoutePoints({
        visits: [
          { lat: -0.18070, lng: -78.46780 },
          { lat: -0.18080, lng: -78.46790 }, // ~15 metros de distancia
        ],
      })
    );

    assert.equal(tightClusterPlan.mode, 'CENTER_POINT');
    assert.equal(tightClusterPlan.targetZoom, DEFAULT_SINGLE_POINT_ZOOM);
    assert.ok(tightClusterPlan.spanMeters < 45);
  });

  it('limita el zoom máximo a 16 en recorridos cortos (<250m) para mantener contexto vial', () => {
    const shortRoutePlan = computeSmartAutoCenterPlan(
      collectActiveExecutiveRoutePoints({
        visits: [
          { lat: -2.1700, lng: -79.9220 },
          { lat: -2.1712, lng: -79.9220 }, // ~133 metros
        ],
      })
    );

    assert.equal(shortRoutePlan.mode, 'FIT_BOUNDS');
    assert.equal(shortRoutePlan.maxZoomAfterFit, SHORT_ROUTE_MAX_FIT_ZOOM);
  });

  it('retorna EMPTY cuando no existen coordenadas válidas', () => {
    const emptyPlan = computeSmartAutoCenterPlan(
      collectActiveExecutiveRoutePoints({
        routeHistory: [{ lat: 0, lng: 0 }],
        visits: [],
        activeLivePosition: null,
      })
    );

    assert.equal(emptyPlan.mode, 'EMPTY');
    assert.equal(emptyPlan.pointsCount, 0);
    assert.equal(emptyPlan.signature, 'EMPTY');
  });

  it('ajusta el padding según viewport móvil, escritorio y pantalla completa', () => {
    const mobilePadding = computeSmartAutoCenterPadding({ viewportWidth: 390 });
    const desktopPadding = computeSmartAutoCenterPadding({ viewportWidth: 1440, isFullscreen: false });
    const fullscreenPadding = computeSmartAutoCenterPadding({ viewportWidth: 1440, isFullscreen: true });

    assert.ok(mobilePadding.left < desktopPadding.left);
    assert.ok(fullscreenPadding.bottom > desktopPadding.bottom);
  });

  it('pausa auto-centrado solo ante gestos del usuario fuera de la ventana de animación programática', () => {
    // Dentro de cooldown (animación de fitBounds en curso) -> NO pausar
    assert.equal(
      shouldPauseSmartAutoCenterOnUserGesture({
        isSmartAutoCenterEnabled: true,
        lastProgrammaticMoveAtMs: 1000,
        nowMs: 1400,
      }),
      false
    );

    // Fuera de cooldown (usuario hizo zoom/pan manual) -> SÍ pausar
    assert.equal(
      shouldPauseSmartAutoCenterOnUserGesture({
        isSmartAutoCenterEnabled: true,
        lastProgrammaticMoveAtMs: 1000,
        nowMs: 2100,
      }),
      true
    );

    // Ya estaba desactivado -> false
    assert.equal(
      shouldPauseSmartAutoCenterOnUserGesture({
        isSmartAutoCenterEnabled: false,
        lastProgrammaticMoveAtMs: 0,
        nowMs: 5000,
      }),
      false
    );
  });
});
