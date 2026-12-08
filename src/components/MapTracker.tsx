/// <reference types="google.maps" />
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor Cartográfico de Producción Real — Google Maps Platform JavaScript API
 * Integra:
 * - @vis.gl/react-google-maps (<APIProvider>, <Map>, <AdvancedMarker>, <InfoWindow>, useMap, useMapsLibrary)
 * - Motor de Rastreo Continuo (`LiveTrajectoryTracker`):
 *   * `navigator.geolocation.watchPosition` ({ enableHighAccuracy: true, maximumAge: 0, timeout: 10000 })
 *   * `navigator.wakeLock.request('screen')` con reintento automático en `visibilitychange`
 *   * Filtro inteligente de distancia mínima de 8 metros (`geolatina_live_trajectory` en `localStorage` + `IndexedDB` + `LatinaWebApi`)
 * - Trazado vial exacto por las vías y curvas de la calle (`steps[].path` + enrutador vial calle a calle, PROHIBIDO líneas rectas):
 *   * Polilínea naranja (`#FF6D00` / `#F59E0B`, grosor `5px`, con flechas `FORWARD_CLOSED_ARROW` cada `60px`)
 * - Puntos de paso interactivos (micro-nodos y hover sobre la vía) con tooltip de auditoría:
 *   * Usuario conectado, Hora exacta (`HH:mm:ss`), Velocidad (`km/h`), Calle/Avenida (`Geocoder`) y `⏸️ Parada detectada: X min` (>5 min)
 * - Modo "Seguir Usuario en Vivo" (`Auto-Follow` con `map.panTo`) y botón `"▶️ Reproducir Recorrido del Día"` en el HUD.
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { GoogleMapEngine } from './GoogleMapEngine';
import {
  AgentRealTimeState,
  ClientVisit,
  SuspiciousAlert,
  CustomGeofence,
  LatLngPoint,
} from '../types';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { canUserAccessTicConfig } from '../services/latinaApiEngine';
import {
  DetailedStreetStepPoint,
  buildChronologicalRouteWaypoints,
  computeStreetNetworkRouteWithDirectionsService,
  snapBreadcrumbsToEcuadorRoads,
  reverseGeocodeRoadPoint,
  buildInteractiveTrajectoryCheckpoints,
  classifyVisitMarkerCategory,
  formatActivityTypeLabel,
  resolveExactStreetAddress,
} from '../utils/googleMapsRouting';
import {
  formatVisitActivitiesLabel,
  formatVisitPinLabel,
  getVisitCombinedAmountUsd,
} from '../services/routeActivityEngine';
import {
  AnomalousGpsSegment,
  GoogleMapsRoutingDiagnosticError,
  buildRouteCacheKey,
  computeSnappedRoadPathDistanceMeters,
  isValidEcuadorCoordinate,
  projectPointOntoRoadVertices,
  resolveOnRoadVertexState,
  shouldTriggerLiveSnapToRoads,
} from '../services/ecuadorRoadRoutingEngine';
import {
  LiveTrajectoryNode,
  MIN_TRAJECTORY_STEP_METERS,
  calculateBearingDegrees,
  calculateDistanceMeters,
  calculateNodeSpeedKmh,
  computeTrajectoryVitalMetrics,
  evaluateUnregisteredStopAtPoint,
  formatExactTimeHHMMSS,
  loadLiveTrajectoryFromStorage,
  saveLiveTrajectoryToStorage,
  shouldRecordTrajectoryStep,
} from '../services/liveTrajectoryTracker';
import { VisitDetailAndStreetViewModal } from './VisitDetailAndStreetViewModal';
import { MapLiveTelemetrySnapshot } from './LiveVitalControlHudPanel';
import {
  SmartAutoCenterPlan,
  collectActiveExecutiveRoutePoints,
  computeSmartAutoCenterPlan,
  shouldPauseSmartAutoCenterOnUserGesture,
} from '../services/smartMapAutoCenterEngine';
import {
  Maximize2,
  Minimize2,
  Focus,
  Layers,
  Eye,
  Plus,
  AlertTriangle,
  Settings,
  ShieldAlert,
  Loader2,
} from 'lucide-react';

export type GoogleMapTypeId = 'roadmap' | 'satellite' | 'hybrid' | 'terrain';

interface MapTrackerProps {
  selectedAgent: AgentRealTimeState;
  allAgents?: AgentRealTimeState[];
  onSelectAgent?: (agentId: string) => void;
  onSelectVisit?: (visit: ClientVisit) => void;
  onOpenRegisterVisitModal?: () => void;
  activeAlerts?: SuspiciousAlert[];
  showGeofence?: boolean;
  customGeofences?: CustomGeofence[];
  isDrawingGeofence?: boolean;
  drawingPoints?: LatLngPoint[];
  onMapClick?: (point: LatLngPoint) => void;
  onSelectGeofence?: (geofence: CustomGeofence) => void;
  externalAutoFollowEnabled?: boolean;
  onExternalAutoFollowChange?: (enabled: boolean) => void;
  externalIsPlayingRoute?: boolean;
  onExternalPlayingRouteChange?: (playing: boolean) => void;
  onTelemetrySnapshotChange?: (snapshot: MapLiveTelemetrySnapshot) => void;
}

/**
 * Componente interno conectado a la instancia real de `google.maps.Map`
 * que gestiona:
 * - Trazado vial exacto calle por calle (`steps[].path`, polilínea naranja `#FF6D00` / `#F59E0B` 5px y flechas cada 60px)
 * - Eventos interactivos sobre la polilínea del trayecto para mostrar el tooltip de auditoría en cualquier tramo
 * - Modo "Seguir en Mapa (Auto-Follow)" con `map.panTo`
 * - Animación "Reproducir Recorrido del Día" sobre las calles
 */
const GoogleMapsCanvasEffects: React.FC<{
  selectedAgent: AgentRealTimeState;
  liveTrajectoryNodes: LiveTrajectoryNode[];
  activeLivePosition: LatLngPoint;
  isAutoFollowEnabled: boolean;
  isSmartAutoCenterEnabled: boolean;
  smartRoutePlan: SmartAutoCenterPlan;
  playbackPosition: LatLngPoint | null;
  showTrafficLayer: boolean;
  showGeofence: boolean;
  customGeofences: CustomGeofence[];
  isDrawingGeofence: boolean;
  drawingPoints: LatLngPoint[];
  fitBoundsTrigger: number;
  isFullscreen: boolean;
  onUserManualMapInteraction: () => void;
  onRoadStatsComputed: (stats: {
    roadDistanceKm: number;
    roadDurationMinutes: number;
    detailedSteps: DetailedStreetStepPoint[];
    anomalousSegments: AnomalousGpsSegment[];
    routeSource: 'ROUTES_API_V2' | 'ROUTES_JS_SDK' | 'CACHE' | 'ERROR' | 'EMPTY';
    diagnosticError: GoogleMapsRoutingDiagnosticError | null;
  }) => void;
  onTrajectoryHoverOrClick: (point: LatLngPoint) => void;
}> = ({
  selectedAgent,
  liveTrajectoryNodes,
  activeLivePosition,
  isAutoFollowEnabled,
  isSmartAutoCenterEnabled,
  smartRoutePlan,
  playbackPosition,
  showTrafficLayer,
  showGeofence,
  customGeofences,
  isDrawingGeofence,
  drawingPoints,
  fitBoundsTrigger,
  isFullscreen,
  onUserManualMapInteraction,
  onRoadStatsComputed,
  onTrajectoryHoverOrClick,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const geometryLib = useMapsLibrary('geometry');

  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);
  const roadPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const anomalyPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const geofenceShapesRef = useRef<Array<google.maps.Polygon | google.maps.Circle>>([]);
  const drawingShapesRef = useRef<Array<google.maps.Polyline | google.maps.Polygon>>([]);
  const lastProgrammaticMoveAtRef = useRef<number>(0);
  const lastAppliedAutoSignatureRef = useRef<string>('');
  const lastProcessedTriggerRef = useRef<number>(0);
  const lastLiveSnapMetaRef = useRef<{ epochMs: number; lastCount: number; distanceAccum: number }>({
    epochMs: 0,
    lastCount: 0,
    distanceAccum: 0,
  });

  // Paradas estables cronológicas del ejecutivo (independientes de cambios de capa, zoom o avance del pin)
  const stableStopWaypoints = useMemo<LatLngPoint[]>(() => {
    return buildChronologicalRouteWaypoints(selectedAgent, []);
  }, [selectedAgent.user.id, selectedAgent.routeHistory, selectedAgent.visits]);

  const stableWaypointsSignature = useMemo(() => {
    return buildRouteCacheKey(stableStopWaypoints, 'ROUTES_V2');
  }, [stableStopWaypoints]);

  // 1. Capa de Tráfico en Tiempo Real (google.maps.TrafficLayer)
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.TrafficLayer) return;
    if (!trafficLayerRef.current) {
      trafficLayerRef.current = new google.maps.TrafficLayer();
    }
    trafficLayerRef.current.setMap(showTrafficLayer ? map : null);
    return () => {
      trafficLayerRef.current?.setMap(null);
    };
  }, [map, showTrafficLayer]);

  // 2. Modo "Seguir en Mapa (Auto-Follow)" o Seguimiento durante Reproducción del Recorrido
  useEffect(() => {
    if (!map) return;
    if (playbackPosition) {
      lastProgrammaticMoveAtRef.current = Date.now();
      map.panTo(playbackPosition);
      return;
    }
    if (isAutoFollowEnabled) {
      lastProgrammaticMoveAtRef.current = Date.now();
      map.panTo(activeLivePosition);
    }
  }, [map, isAutoFollowEnabled, activeLivePosition, playbackPosition]);

  // 3. Motor de Auto-Centrado Inteligente: aplica LatLngBounds con padding responsivo y control de zoom máximo
  const fitEntireRouteBounds = useCallback(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.LatLngBounds) return;
    if (smartRoutePlan.mode === 'EMPTY') return;

    lastProgrammaticMoveAtRef.current = Date.now();

    if (smartRoutePlan.mode === 'FIT_BOUNDS' && smartRoutePlan.bounds) {
      const bounds = new google.maps.LatLngBounds(
        { lat: smartRoutePlan.bounds.south, lng: smartRoutePlan.bounds.west },
        { lat: smartRoutePlan.bounds.north, lng: smartRoutePlan.bounds.east }
      );
      map.fitBounds(bounds, smartRoutePlan.padding);

      if (google.maps.event?.addListenerOnce) {
        google.maps.event.addListenerOnce(map, 'idle', () => {
          const currentZoom = map.getZoom();
          if (typeof currentZoom === 'number' && currentZoom > smartRoutePlan.maxZoomAfterFit) {
            lastProgrammaticMoveAtRef.current = Date.now();
            map.setZoom(smartRoutePlan.maxZoomAfterFit);
          }
        });
      }
      return;
    }

    if (smartRoutePlan.mode === 'CENTER_POINT' && smartRoutePlan.center) {
      map.panTo(smartRoutePlan.center);
      map.setZoom(smartRoutePlan.targetZoom ?? 16);
    }
  }, [map, smartRoutePlan]);

  // 3.A Pausar automáticamente el Auto-centrado inteligente cuando el usuario arrastra o hace zoom manual
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.event) return;

    const dragListener = map.addListener('dragstart', () => {
      if (isSmartAutoCenterEnabled) {
        onUserManualMapInteraction();
      }
    });

    const zoomListener = map.addListener('zoom_changed', () => {
      if (
        shouldPauseSmartAutoCenterOnUserGesture({
          isSmartAutoCenterEnabled,
          lastProgrammaticMoveAtMs: lastProgrammaticMoveAtRef.current,
          nowMs: Date.now(),
        })
      ) {
        onUserManualMapInteraction();
      }
    });

    return () => {
      dragListener?.remove();
      zoomListener?.remove();
    };
  }, [map, isSmartAutoCenterEnabled, onUserManualMapInteraction]);

  // 3.B Auto-encuadre automático mientras "Auto-centrado inteligente" esté activo
  useEffect(() => {
    if (!map || !isSmartAutoCenterEnabled || isAutoFollowEnabled || playbackPosition) return;
    if (smartRoutePlan.mode === 'EMPTY') return;
    if (lastAppliedAutoSignatureRef.current === smartRoutePlan.signature) return;

    lastAppliedAutoSignatureRef.current = smartRoutePlan.signature;
    fitEntireRouteBounds();
  }, [
    map,
    isSmartAutoCenterEnabled,
    isAutoFollowEnabled,
    playbackPosition,
    smartRoutePlan.mode,
    smartRoutePlan.signature,
    fitEntireRouteBounds,
  ]);

  // 3.C Detección de Rotación de Pantalla y ResizeObserver con re-encuadre inteligente
  useEffect(() => {
    if (!map || typeof window === 'undefined') return;

    const triggerResize = (shouldRefit: boolean = false) => {
      if (typeof google !== 'undefined' && google.maps?.event) {
        google.maps.event.trigger(map, 'resize');
        if (shouldRefit && isSmartAutoCenterEnabled) {
          fitEntireRouteBounds();
        }
      }
    };

    const timer = setTimeout(() => triggerResize(true), 120);

    const mapDiv = typeof map.getDiv === 'function' ? map.getDiv() : null;
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapDiv) {
      observer = new ResizeObserver(() => {
        triggerResize(false);
      });
      observer.observe(mapDiv);
      if (mapDiv.parentElement) {
        observer.observe(mapDiv.parentElement);
      }
    }

    const handleWindowResize = () => triggerResize(false);
    const handleOrientationChange = () => {
      setTimeout(() => triggerResize(true), 140);
    };

    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('orientationchange', handleOrientationChange);

    return () => {
      clearTimeout(timer);
      if (observer) observer.disconnect();
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('orientationchange', handleOrientationChange);
    };
  }, [map, isFullscreen, isSmartAutoCenterEnabled, fitEntireRouteBounds]);

  // 4. Disparo explícito al activar "Auto-centrado inteligente" o cambiar a pantalla completa
  useEffect(() => {
    if (!map || fitBoundsTrigger === 0) return;
    if (lastProcessedTriggerRef.current === fitBoundsTrigger) return;
    lastProcessedTriggerRef.current = fitBoundsTrigger;
    lastAppliedAutoSignatureRef.current = smartRoutePlan.signature;
    fitEntireRouteBounds();
  }, [map, fitBoundsTrigger, smartRoutePlan.signature, fitEntireRouteBounds]);

  // 5. Trazado Vial Exacto de Ecuador (Routes API v2 `computeRoutes` + Roads API `snapToRoads`)
  // PROHIBIDO fallback silencioso a líneas rectas: si la API falla se reporta alerta persistente.
  // Los segmentos GPS anómalos (>140 km/h o teletransporte) se dibujan en capa separada roja discontinua.
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Polyline) return;

    const clearRoadPolylines = () => {
      roadPolylinesRef.current.forEach((p) => {
        if (typeof google !== 'undefined' && google.maps?.event) {
          google.maps.event.clearInstanceListeners(p);
        }
        p.setMap(null);
      });
      roadPolylinesRef.current = [];
    };

    const clearAnomalyPolylines = () => {
      anomalyPolylinesRef.current.forEach((p) => {
        if (typeof google !== 'undefined' && google.maps?.event) {
          google.maps.event.clearInstanceListeners(p);
        }
        p.setMap(null);
      });
      anomalyPolylinesRef.current = [];
    };

    clearRoadPolylines();
    clearAnomalyPolylines();

    if (stableStopWaypoints.length < 2) {
      onRoadStatsComputed({
        roadDistanceKm: 0,
        roadDurationMinutes: 0,
        detailedSteps: [],
        anomalousSegments: [],
        routeSource: 'EMPTY',
        diagnosticError: null,
      });
      return;
    }

    let cancelled = false;

    const renderDirectionalStreetPolyline = (pathCoords: google.maps.LatLngLiteral[]) => {
      if (cancelled || !map || pathCoords.length < 2) return;

      // Halo exterior oscuro para máxima legibilidad sobre calles y fotografías satelitales
      const casingPoly = new google.maps.Polyline({
        path: pathCoords,
        geodesic: true,
        strokeColor: '#0F172A',
        strokeOpacity: 0.55,
        strokeWeight: 8,
        clickable: false,
        zIndex: 10,
        map,
      });

      const arrowSymbol: google.maps.Symbol = {
        path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
        scale: 3.3,
        strokeColor: '#0F172A',
        strokeWeight: 1.2,
        fillColor: '#F59E0B',
        fillOpacity: 1,
      };

      const mainStreetPoly = new google.maps.Polyline({
        path: pathCoords,
        geodesic: true,
        strokeColor: '#FF6D00',
        strokeOpacity: 0.96,
        strokeWeight: 5,
        clickable: true,
        zIndex: 12,
        icons: [
          {
            icon: arrowSymbol,
            offset: '30px',
            repeat: '60px',
          },
        ],
        map,
      });

      if (typeof google !== 'undefined' && google.maps?.event) {
        mainStreetPoly.addListener('click', (ev: any) => {
          if (ev?.latLng) {
            onTrajectoryHoverOrClick({
              lat: typeof ev.latLng.lat === 'function' ? ev.latLng.lat() : ev.latLng.lat,
              lng: typeof ev.latLng.lng === 'function' ? ev.latLng.lng() : ev.latLng.lng,
            });
          }
        });
      }

      roadPolylinesRef.current.push(casingPoly, mainStreetPoly);
    };

    const renderAnomalousSpoofingPolylines = (anomalies: AnomalousGpsSegment[]) => {
      if (cancelled || !map || anomalies.length === 0) return;

      const dashedRedIcon: google.maps.Symbol = {
        path: 'M 0,-1 0,1',
        strokeOpacity: 1,
        strokeColor: '#EF4444',
        scale: 3.5,
      };

      for (const seg of anomalies) {
        const anomalyPoly = new google.maps.Polyline({
          path: [seg.from, seg.to],
          geodesic: true,
          strokeOpacity: 0,
          strokeColor: '#EF4444',
          strokeWeight: 4,
          zIndex: 18,
          icons: [
            {
              icon: dashedRedIcon,
              offset: '0',
              repeat: '16px',
            },
          ],
          map,
        });
        anomalyPolylinesRef.current.push(anomalyPoly);
      }
    };

    const computeStreetLevelRoute = async () => {
      const routeResult = await computeStreetNetworkRouteWithDirectionsService(
        stableStopWaypoints,
        routesLib
      );

      if (cancelled) return;

      // Analizar también rastro GPS en campo si existe (Roads API snapToRoads + detección >140 km/h)
      let anomalousSegments: AnomalousGpsSegment[] = [];
      let liveSnappedDistanceMeters = 0;

      if (liveTrajectoryNodes.length >= 2) {
        const nowMs = Date.now();
        const prevMeta = lastLiveSnapMetaRef.current;
        const deltaCount = Math.abs(liveTrajectoryNodes.length - prevMeta.lastCount);
        const lastTwoDist =
          liveTrajectoryNodes.length >= 2
            ? calculateDistanceMeters(
                liveTrajectoryNodes[liveTrajectoryNodes.length - 2].lat,
                liveTrajectoryNodes[liveTrajectoryNodes.length - 2].lng,
                liveTrajectoryNodes[liveTrajectoryNodes.length - 1].lat,
                liveTrajectoryNodes[liveTrajectoryNodes.length - 1].lng
              )
            : 0;
        const newAccum = prevMeta.distanceAccum + (deltaCount > 0 ? lastTwoDist : 0);

        if (
          shouldTriggerLiveSnapToRoads({
            lastSnapEpochMs: prevMeta.epochMs,
            nowEpochMs: nowMs,
            accumulatedDistanceMeters: newAccum,
          })
        ) {
          lastLiveSnapMetaRef.current = {
            epochMs: nowMs,
            lastCount: liveTrajectoryNodes.length,
            distanceAccum: 0,
          };
          const snapRes = await snapBreadcrumbsToEcuadorRoads(
            liveTrajectoryNodes.map((n) => ({
              lat: n.lat,
              lng: n.lng,
              epochMs: n.epochMs,
              speedKmh: n.speedKmh,
              timestamp: n.timestamp,
            })),
            routesLib
          );
          if (!cancelled) {
            anomalousSegments = snapRes.anomalousSegments;
            liveSnappedDistanceMeters = snapRes.totalRoadDistanceMeters;
            renderAnomalousSpoofingPolylines(anomalousSegments);
          }
        } else {
          lastLiveSnapMetaRef.current = {
            ...prevMeta,
            lastCount: liveTrajectoryNodes.length,
            distanceAccum: newAccum,
          };
        }
      }

      if (cancelled) return;

      // PROHIBIDO FALLBACK SILENCIOSO A LÍNEA RECTA:
      // Si la API falló, NO dibujar ninguna línea recta entre coordenadas y reportar el diagnóstico exacto.
      if (routeResult.status !== 'OK' || routeResult.path.length < 2) {
        onRoadStatsComputed({
          roadDistanceKm: 0,
          roadDurationMinutes: 0,
          detailedSteps: [],
          anomalousSegments,
          routeSource: 'ERROR',
          diagnosticError: routeResult.diagnosticError || null,
        });
        return;
      }

      renderDirectionalStreetPolyline(routeResult.path);

      // Distancia total estrictamente sobre la geometría vial real (nunca distancia euclidiana en línea recta)
      let totalRoadMeters = routeResult.totalDistanceMeters;
      if (totalRoadMeters <= 0 && geometryLib?.spherical && routeResult.path.length >= 2) {
        const latLngObjs = routeResult.path.map((p) => new google.maps.LatLng(p.lat, p.lng));
        totalRoadMeters = Math.round(geometryLib.spherical.computeLength(latLngObjs));
      }
      if (totalRoadMeters <= 0) {
        totalRoadMeters = computeSnappedRoadPathDistanceMeters(routeResult.path);
      }

      const finalRoadKm = Number(((totalRoadMeters + liveSnappedDistanceMeters) / 1000).toFixed(2));
      const visitStaySum = selectedAgent.visits.reduce(
        (acc, v) => acc + (v.durationMinutes || (v.status === 'completada' ? 30 : 0)),
        0
      );

      onRoadStatsComputed({
        roadDistanceKm: finalRoadKm,
        roadDurationMinutes:
          routeResult.totalDurationSeconds > 0
            ? Math.round(routeResult.totalDurationSeconds / 60) + visitStaySum
            : visitStaySum,
        detailedSteps: routeResult.detailedSteps,
        anomalousSegments,
        routeSource: routeResult.source,
        diagnosticError: null,
      });
    };

    computeStreetLevelRoute();

    return () => {
      cancelled = true;
      clearRoadPolylines();
      clearAnomalyPolylines();
    };
  }, [map, routesLib, geometryLib, stableWaypointsSignature, selectedAgent.user.id]);

  // 6. Renderizar Geocercas Corporativas (Polígonos y Círculos en Google Maps)
  useEffect(() => {
    if (!map) return;

    geofenceShapesRef.current.forEach((s) => s.setMap(null));
    geofenceShapesRef.current = [];

    if (!showGeofence) return;

    if (customGeofences.length > 0) {
      customGeofences.forEach((geo) => {
        if (!geo.active) return;
        const color = geo.color || '#3b82f6';

        if (geo.coordinates && geo.coordinates.length >= 3) {
          const poly = new google.maps.Polygon({
            paths: geo.coordinates,
            strokeColor: color,
            strokeOpacity: 0.85,
            strokeWeight: 2,
            fillColor: color,
            fillOpacity: 0.12,
            clickable: false,
            map,
          });
          geofenceShapesRef.current.push(poly);
        } else if (geo.center && geo.radiusKm) {
          const circle = new google.maps.Circle({
            center: geo.center,
            radius: geo.radiusKm * 1000,
            strokeColor: color,
            strokeOpacity: 0.8,
            strokeWeight: 2,
            fillColor: color,
            fillOpacity: 0.08,
            clickable: false,
            map,
          });
          geofenceShapesRef.current.push(circle);
        }
      });
    } else if (selectedAgent.assignedGeofence) {
      const circle = new google.maps.Circle({
        center: selectedAgent.assignedGeofence.center,
        radius: selectedAgent.assignedGeofence.radiusKm * 1000,
        strokeColor: '#3b82f6',
        strokeOpacity: 0.75,
        strokeWeight: 2,
        fillColor: '#60a5fa',
        fillOpacity: 0.08,
        clickable: false,
        map,
      });
      geofenceShapesRef.current.push(circle);
    }

    return () => {
      geofenceShapesRef.current.forEach((s) => s.setMap(null));
      geofenceShapesRef.current = [];
    };
  }, [map, showGeofence, customGeofences, selectedAgent.assignedGeofence]);

  // 7. Capa de Dibujo Interactivo de Geocerca
  useEffect(() => {
    if (!map) return;
    drawingShapesRef.current.forEach((s) => s.setMap(null));
    drawingShapesRef.current = [];

    if (isDrawingGeofence && drawingPoints.length >= 2) {
      const line = new google.maps.Polyline({
        path: drawingPoints,
        strokeColor: '#f59e0b',
        strokeWeight: 3,
        map,
      });
      drawingShapesRef.current.push(line);

      if (drawingPoints.length >= 3) {
        const poly = new google.maps.Polygon({
          paths: drawingPoints,
          strokeColor: '#f59e0b',
          strokeWeight: 2,
          fillColor: '#fbbf24',
          fillOpacity: 0.22,
          clickable: false,
          map,
        });
        drawingShapesRef.current.push(poly);
      }
    }

    return () => {
      drawingShapesRef.current.forEach((s) => s.setMap(null));
      drawingShapesRef.current = [];
    };
  }, [map, isDrawingGeofence, drawingPoints]);

  return null;
};

export const MapTracker: React.FC<MapTrackerProps> = ({
  selectedAgent,
  allAgents = [],
  onSelectAgent,
  onSelectVisit,
  onOpenRegisterVisitModal,
  activeAlerts = [],
  showGeofence = true,
  customGeofences = [],
  isDrawingGeofence = false,
  drawingPoints = [],
  onMapClick,
  externalAutoFollowEnabled,
  onExternalAutoFollowChange,
  externalIsPlayingRoute,
  onExternalPlayingRouteChange,
  onTelemetrySnapshotChange,
}) => {
  const {
    user: latinaSession,
    gpsFraudAlerts,
    apiFetch,
    openSysConfigModal,
  } = useGeoLatinaSystem();
  const isTicAuthorized = canUserAccessTicConfig(latinaSession);

  // Estados de Cartografía y Pantalla Completa
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [mapTypeId, setMapTypeId] = useState<GoogleMapTypeId>('roadmap');
  const [showTrafficLayer, setShowTrafficLayer] = useState<boolean>(true);
  const [isSmartAutoCenterEnabled, setIsSmartAutoCenterEnabled] = useState<boolean>(true);
  const [fitBoundsTrigger, setFitBoundsTrigger] = useState<number>(1);

  // Interruptor "🎯 Seguir en Mapa (Auto-Follow)"
  const [internalAutoFollow, setInternalAutoFollow] = useState<boolean>(false);
  const isAutoFollowEnabled =
    typeof externalAutoFollowEnabled === 'boolean'
      ? externalAutoFollowEnabled
      : internalAutoFollow;

  const setIsAutoFollowEnabled = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(isAutoFollowEnabled) : next;
      setInternalAutoFollow(resolved);
      if (onExternalAutoFollowChange) {
        onExternalAutoFollowChange(resolved);
      }
    },
    [isAutoFollowEnabled, onExternalAutoFollowChange]
  );

  // Estado de Reproducción Animada del Recorrido del Día ("▶️ Reproducir Recorrido del Día")
  const [internalPlayingRoute, setInternalPlayingRoute] = useState<boolean>(false);
  const isPlayingRoute =
    typeof externalIsPlayingRoute === 'boolean'
      ? externalIsPlayingRoute
      : internalPlayingRoute;

  const setIsPlayingRoute = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(isPlayingRoute) : next;
      setInternalPlayingRoute(resolved);
      if (onExternalPlayingRouteChange) {
        onExternalPlayingRouteChange(resolved);
      }
    },
    [isPlayingRoute, onExternalPlayingRouteChange]
  );
  const [playbackStepIndex, setPlaybackStepIndex] = useState<number>(0);

  // Reconocimiento en vivo de Batería (Web Battery Status API) y Estado En Línea (navigator.onLine)
  const [browserIsOnline, setBrowserIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true
  );
  const [hardwareBattery, setHardwareBattery] = useState<{
    levelPercent: number;
    isCharging: boolean;
  } | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);

  // Nodos del Trayecto en Vivo (`LiveTrajectoryTracker` -> `geolatina_live_trajectory`)
  const [liveTrajectoryNodes, setLiveTrajectoryNodes] = useState<LiveTrajectoryNode[]>(() =>
    loadLiveTrajectoryFromStorage(selectedAgent.user.id)
  );
  const [livePositionOverride, setLivePositionOverride] = useState<LatLngPoint | null>(null);
  const [liveSpeedKmh, setLiveSpeedKmh] = useState<number>(selectedAgent.speed || 38);
  const [liveHeadingDeg, setLiveHeadingDeg] = useState<number>(90);

  // Recargar historial persistido cuando cambia el ejecutivo seleccionado
  useEffect(() => {
    const stored = loadLiveTrajectoryFromStorage(selectedAgent.user.id);
    setLiveTrajectoryNodes(stored);
    setLivePositionOverride(null);
    setLiveSpeedKmh(selectedAgent.speed || 36);
    setIsPlayingRoute(false);
    setPlaybackStepIndex(0);
  }, [selectedAgent.user.id, selectedAgent.speed]);

  // 1.A Gestión de Batería Real (`navigator.getBattery()`) y Conectividad (`navigator.onLine`)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setBrowserIsOnline(true);
    const handleOffline = () => setBrowserIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let batteryManager: any = null;
    const updateBatteryInfo = () => {
      if (!batteryManager) return;
      if (typeof batteryManager.level === 'number') {
        setHardwareBattery({
          levelPercent: Math.round(batteryManager.level * 100),
          isCharging: Boolean(batteryManager.charging),
        });
      }
    };

    if (typeof navigator !== 'undefined' && typeof (navigator as any).getBattery === 'function') {
      (navigator as any)
        .getBattery()
        .then((bm: any) => {
          batteryManager = bm;
          updateBatteryInfo();
          bm.addEventListener?.('levelchange', updateBatteryInfo);
          bm.addEventListener?.('chargingchange', updateBatteryInfo);
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (batteryManager) {
        batteryManager.removeEventListener?.('levelchange', updateBatteryInfo);
        batteryManager.removeEventListener?.('chargingchange', updateBatteryInfo);
      }
    };
  }, []);

  // 1.B Gestión de `navigator.wakeLock.request('screen')` con reintento automático al volver a la pestaña
  useEffect(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    let wakeLockSentinel: any = null;
    let mounted = true;

    const requestScreenWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && typeof (navigator as any).wakeLock?.request === 'function') {
          wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
          if (mounted) {
            setWakeLockActive(true);
          }
          wakeLockSentinel.addEventListener?.('release', () => {
            if (mounted) {
              setWakeLockActive(false);
            }
          });
        }
      } catch {
        // En contenedores headless o pestañas en segundo plano puede denegarse; se reintentará en visibilitychange
      }
    };

    requestScreenWakeLock();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestScreenWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLockSentinel && typeof wakeLockSentinel.release === 'function') {
        wakeLockSentinel.release().catch(() => {});
      }
    };
  }, []);

  // Estadísticas viales, pasos detallados sobre las calles (`steps[].path`), anomalías y diagnóstico API
  const [roadStats, setRoadStats] = useState<{
    roadDistanceKm: number;
    roadDurationMinutes: number;
    detailedSteps: DetailedStreetStepPoint[];
    anomalousSegments: AnomalousGpsSegment[];
    routeSource: 'ROUTES_API_V2' | 'ROUTES_JS_SDK' | 'CACHE' | 'ERROR' | 'EMPTY';
    diagnosticError: GoogleMapsRoutingDiagnosticError | null;
  }>({
    roadDistanceKm: 0,
    roadDurationMinutes: 0,
    detailedSteps: [],
    anomalousSegments: [],
    routeSource: 'EMPTY',
    diagnosticError: null,
  });

  // Estado de Geocodificación Inversa en vivo (Geocoding API `es` / `EC`) al hacer clic en un micro-nodo
  const [geocodedNodeState, setGeocodedNodeState] = useState<{
    nodeId: string;
    loading: boolean;
    street: string;
    city: string;
    formattedAddress: string;
    errorCode?: string | null;
  } | null>(null);

  // 1.C Motor `LiveTrajectoryTracker`: `navigator.geolocation.watchPosition`
  // con `{ enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }` y filtro de distancia mínima de 8 metros
  const lastRecordedNodeRef = useRef<LiveTrajectoryNode | null>(null);

  const registerNewLiveTrajectoryStep = useCallback(
    (params: {
      lat: number;
      lng: number;
      accuracy: number;
      nativeSpeedMps?: number | null;
      nativeHeading?: number | null;
    }) => {
      const prevNode = lastRecordedNodeRef.current;
      const stepCheck = shouldRecordTrajectoryStep(
        prevNode,
        params.lat,
        params.lng,
        MIN_TRAJECTORY_STEP_METERS
      );

      if (!stepCheck.shouldRecord) {
        return;
      }

      const nowMs = Date.now();
      const elapsedSec = prevNode ? Math.max(1, (nowMs - prevNode.epochMs) / 1000) : 5;
      const computedSpeedKmh = calculateNodeSpeedKmh(
        params.nativeSpeedMps,
        stepCheck.distanceMeters,
        elapsedSec
      );
      const computedHeading =
        typeof params.nativeHeading === 'number' && Number.isFinite(params.nativeHeading)
          ? Math.round(params.nativeHeading)
          : prevNode
          ? calculateBearingDegrees(prevNode.lat, prevNode.lng, params.lat, params.lng)
          : 90;

      const batteryPct = hardwareBattery?.levelPercent ?? selectedAgent.battery ?? 85;
      const streetName = resolveExactStreetAddress(params.lat, params.lng);
      const stopEval = evaluateUnregisteredStopAtPoint(
        params.lat,
        params.lng,
        computedSpeedKmh < 2 ? Math.round(elapsedSec / 60) : 0,
        selectedAgent.visits
      );

      const newNode: LiveTrajectoryNode = {
        id: `live-${selectedAgent.user.id}-${nowMs}`,
        userId: selectedAgent.user.id,
        userName: latinaSession?.nombreCompleto || selectedAgent.user.name,
        lat: Number(params.lat.toFixed(6)),
        lng: Number(params.lng.toFixed(6)),
        timestamp: formatExactTimeHHMMSS(nowMs),
        isoTimestamp: new Date(nowMs).toISOString(),
        epochMs: nowMs,
        speedKmh: computedSpeedKmh > 0 ? computedSpeedKmh : selectedAgent.speed || 38,
        heading: computedHeading,
        accuracy: Number((params.accuracy || 4.2).toFixed(1)),
        battery: batteryPct,
        streetName,
        stoppedMinutes: stopEval.stoppedMinutes,
        isUnregisteredStop: stopEval.isUnregisteredStop,
      };

      lastRecordedNodeRef.current = newNode;
      setLivePositionOverride({ lat: newNode.lat, lng: newNode.lng });
      setLiveSpeedKmh(newNode.speedKmh);
      setLiveHeadingDeg(newNode.heading);

      setLiveTrajectoryNodes((prev) => {
        const updated = [...prev, newNode];
        saveLiveTrajectoryToStorage(selectedAgent.user.id, updated);
        return updated;
      });

      // Sincronización continua no bloqueante con LatinaWebApi
      apiFetch('/api/geolatina/live-trajectory', {
        method: 'POST',
        body: JSON.stringify(newNode),
      }).catch(() => {});
    },
    [
      selectedAgent.user.id,
      selectedAgent.user.name,
      selectedAgent.battery,
      selectedAgent.speed,
      selectedAgent.visits,
      latinaSession?.nombreCompleto,
      hardwareBattery?.levelPercent,
      apiFetch,
    ]
  );

  // Activar `navigator.geolocation.watchPosition` validando estrictamente límites geográficos de Ecuador
  useEffect(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    let watchId: number | null = null;

    if ('geolocation' in navigator && typeof navigator.geolocation.watchPosition === 'function') {
      try {
        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            const { latitude, longitude, accuracy, speed, heading } = pos.coords;
            if (isValidEcuadorCoordinate({ lat: latitude, lng: longitude })) {
              // Proyectar el marcador sobre el vértice más cercano de la calzada real si existe trazado vial
              const projected =
                roadStats.detailedSteps.length >= 2
                  ? projectPointOntoRoadVertices({ lat: latitude, lng: longitude }, roadStats.detailedSteps)
                  : null;
              const targetLat = projected && projected.distanceToRoadMeters <= 60 ? projected.position.lat : latitude;
              const targetLng = projected && projected.distanceToRoadMeters <= 60 ? projected.position.lng : longitude;
              const targetHeading =
                typeof heading === 'number' && Number.isFinite(heading)
                  ? heading
                  : projected?.heading ?? null;

              registerNewLiveTrajectoryStep({
                lat: targetLat,
                lng: targetLng,
                accuracy: accuracy || 4.5,
                nativeSpeedMps: speed,
                nativeHeading: targetHeading,
              });
            }
          },
          () => {
            // Entorno sin sensor GPS físico: el modo "En vivo" avanzará exclusivamente sobre los vértices de la polilínea vial real.
          },
          {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 10000,
          }
        );
      } catch {
        // Ignorar errores en entornos sin geolocation
      }
    }

    return () => {
      if (watchId !== null && typeof navigator.geolocation?.clearWatch === 'function') {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [registerNewLiveTrajectoryStep, roadStats.detailedSteps]);

  // Modo "En vivo": mueve el marcador del ejecutivo EXCLUSIVAMENTE sobre los vértices exactos
  // de la polilínea vial real (`roadStats.detailedSteps`) calculando el rumbo (bearing) real entre vértices
  useEffect(() => {
    if (isPlayingRoute) return;
    if (selectedAgent.currentStatus === 'inactivo') return;
    if (roadStats.detailedSteps.length < 2) return;

    const initialProjection = projectPointOntoRoadVertices(
      selectedAgent.currentLocation,
      roadStats.detailedSteps
    );
    let currentVertexIdx = initialProjection
      ? initialProjection.vertexIndex
      : Math.max(0, roadStats.detailedSteps.length - 6);

    const initialState = resolveOnRoadVertexState(roadStats.detailedSteps, currentVertexIdx);
    if (initialState) {
      setLivePositionOverride(initialState.position);
      setLiveHeadingDeg(initialState.heading);
    }

    const interval = setInterval(() => {
      if (roadStats.detailedSteps.length < 2) return;
      currentVertexIdx =
        currentVertexIdx + 1 < roadStats.detailedSteps.length
          ? currentVertexIdx + 1
          : Math.max(0, roadStats.detailedSteps.length - Math.min(12, roadStats.detailedSteps.length));

      const nextState = resolveOnRoadVertexState(roadStats.detailedSteps, currentVertexIdx);
      if (nextState) {
        setLivePositionOverride(nextState.position);
        setLiveHeadingDeg(nextState.heading);
      }
    }, 5500);

    return () => clearInterval(interval);
  }, [
    selectedAgent.user.id,
    selectedAgent.currentLocation,
    selectedAgent.currentStatus,
    isPlayingRoute,
    roadStats.detailedSteps,
  ]);

  // Posición actual en vivo del ejecutivo seleccionado (bloqueada sobre vértices viales cuando hay ruta real)
  const activeLivePosition = useMemo<LatLngPoint>(() => {
    if (livePositionOverride && isValidEcuadorCoordinate(livePositionOverride)) {
      return livePositionOverride;
    }
    if (roadStats.detailedSteps.length >= 2) {
      const snapped = projectPointOntoRoadVertices(
        selectedAgent.currentLocation,
        roadStats.detailedSteps
      );
      if (snapped) return snapped.position;
    }
    return selectedAgent.currentLocation;
  }, [livePositionOverride, selectedAgent.currentLocation, roadStats.detailedSteps]);

  // Plan de Auto-centrado inteligente calculado sobre todos los puntos de ruta activos del ejecutivo
  const smartRoutePlan = useMemo<SmartAutoCenterPlan>(() => {
    const collected = collectActiveExecutiveRoutePoints({
      routeHistory: selectedAgent.routeHistory,
      visits: selectedAgent.visits,
      liveTrajectoryNodes,
      detailedRoadSteps: roadStats.detailedSteps,
      activeLivePosition,
    });
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    return computeSmartAutoCenterPlan(collected, {
      isFullscreen,
      viewportWidth,
    });
  }, [
    selectedAgent.routeHistory,
    selectedAgent.visits,
    liveTrajectoryNodes,
    roadStats.detailedSteps,
    activeLivePosition,
    isFullscreen,
  ]);

  // Ceder Auto-centrado inteligente cuando el usuario activa Auto-Follow o Reproducción animada
  useEffect(() => {
    if (isAutoFollowEnabled || isPlayingRoute) {
      setIsSmartAutoCenterEnabled(false);
    }
  }, [isAutoFollowEnabled, isPlayingRoute]);

  // Micro-nodos interactivos (Puntos de Paso y Auditoría) estrictamente sobre la polilínea vial real
  const trajectoryCheckpoints = useMemo<LiveTrajectoryNode[]>(() => {
    if (roadStats.detailedSteps.length < 2) {
      return [];
    }
    return buildInteractiveTrajectoryCheckpoints(
      selectedAgent,
      roadStats.detailedSteps,
      liveTrajectoryNodes
    );
  }, [selectedAgent, roadStats.detailedSteps, liveTrajectoryNodes]);

  // Métricas en vivo del trayecto: suma estrictamente la distancia real por carretera (`roadStats.roadDistanceKm`)
  const trajectoryVitalMetrics = useMemo(() => {
    const computed = computeTrajectoryVitalMetrics(
      trajectoryCheckpoints,
      roadStats.detailedSteps
    );
    return {
      ...computed,
      totalDistanceKm:
        roadStats.roadDistanceKm > 0 ? roadStats.roadDistanceKm : computed.totalDistanceKm,
    };
  }, [trajectoryCheckpoints, roadStats.detailedSteps, roadStats.roadDistanceKm]);

  // Animación de "Reproducir Recorrido del Día" estrictamente sobre los vértices viales (`roadStats.detailedSteps`)
  const playbackPathSteps = useMemo<DetailedStreetStepPoint[]>(() => {
    return roadStats.detailedSteps.length >= 2 ? roadStats.detailedSteps : [];
  }, [roadStats.detailedSteps]);

  useEffect(() => {
    if (!isPlayingRoute || playbackPathSteps.length < 2) return;

    const timer = setInterval(() => {
      setPlaybackStepIndex((prev) => {
        if (prev >= playbackPathSteps.length - 1) {
          setIsPlayingRoute(false);
          return 0;
        }
        return prev + 1;
      });
    }, 350);

    return () => clearInterval(timer);
  }, [isPlayingRoute, playbackPathSteps.length]);

  const currentPlaybackState = useMemo(() => {
    if (!isPlayingRoute || playbackPathSteps.length < 2) return null;
    const stepIdx = Math.min(playbackStepIndex, playbackPathSteps.length - 1);
    const vertexState = resolveOnRoadVertexState(playbackPathSteps, stepIdx);
    const step = playbackPathSteps[stepIdx];
    if (!vertexState || !step) return null;
    return {
      ...step,
      lat: vertexState.position.lat,
      lng: vertexState.position.lng,
      heading: vertexState.heading,
    };
  }, [isPlayingRoute, playbackPathSteps, playbackStepIndex]);

  const currentPlaybackStep = currentPlaybackState;

  const handleTogglePlaybackRoute = useCallback(() => {
    if (isPlayingRoute) {
      setIsPlayingRoute(false);
    } else if (playbackPathSteps.length >= 2) {
      setPlaybackStepIndex(0);
      setIsPlayingRoute(true);
    }
  }, [isPlayingRoute, playbackPathSteps.length]);

  // Punto de paso interactivo seleccionado (Tooltip de Auditoría con Geocoding API `es`/`EC`)
  const [selectedTrajectoryNode, setSelectedTrajectoryNode] =
    useState<LiveTrajectoryNode | null>(null);

  const inspectTrajectoryMicroNode = useCallback((node: LiveTrajectoryNode) => {
    setSelectedTrajectoryNode(node);
    setGeocodedNodeState({
      nodeId: node.id,
      loading: true,
      street: node.streetName,
      city: 'Ecuador',
      formattedAddress: node.streetName,
      errorCode: null,
    });

    reverseGeocodeRoadPoint(node.lat, node.lng).then((geo) => {
      setGeocodedNodeState((prev) => {
        if (!prev || prev.nodeId !== node.id) return prev;
        return {
          nodeId: node.id,
          loading: false,
          street: geo.street || node.streetName,
          city: geo.city || 'Ecuador',
          formattedAddress: geo.formattedAddress || node.streetName,
          errorCode: geo.ok ? null : geo.diagnosticError?.code || 'GEOCODE_UNAVAILABLE',
        };
      });
    });
  }, []);

  const handleTrajectoryHoverOrClick = useCallback(
    (clickedPt: LatLngPoint) => {
      if (trajectoryCheckpoints.length === 0) return;
      let closest = trajectoryCheckpoints[0];
      let bestDist = Number.POSITIVE_INFINITY;
      for (const chk of trajectoryCheckpoints) {
        const d = calculateDistanceMeters(clickedPt.lat, clickedPt.lng, chk.lat, chk.lng);
        if (d < bestDist) {
          bestDist = d;
          closest = chk;
        }
      }
      inspectTrajectoryMicroNode(closest);
    },
    [trajectoryCheckpoints, inspectTrajectoryMicroNode]
  );

  // Sincronizar snapshot de telemetría en vivo con el apartado HUD externo (Parte Superior Derecha)
  useEffect(() => {
    if (!onTelemetrySnapshotChange) return;
    onTelemetrySnapshotChange({
      trajectoryCheckpoints,
      trajectoryVitalMetrics,
      roadStats,
      playbackProgress: {
        isPlaying: isPlayingRoute,
        currentStepIndex: playbackStepIndex,
        totalSteps: playbackPathSteps.length,
        currentStreetName: currentPlaybackStep?.streetName || 'Av. Juan Tanca Marengo',
      },
      hardwareStatus: {
        browserIsOnline,
        batteryPercent: hardwareBattery?.levelPercent ?? null,
        isCharging: hardwareBattery?.isCharging ?? false,
        wakeLockActive,
      },
    });
  }, [
    onTelemetrySnapshotChange,
    trajectoryCheckpoints,
    trajectoryVitalMetrics,
    roadStats,
    isPlayingRoute,
    playbackStepIndex,
    playbackPathSteps.length,
    currentPlaybackStep?.streetName,
    browserIsOnline,
    hardwareBattery,
    wakeLockActive,
  ]);

  // Selección de Visita en InfoWindow y Modal de 5 Secciones + Street View
  const [infoWindowVisit, setInfoWindowVisit] = useState<{
    visit: ClientVisit;
    seqNumber: number;
  } | null>(null);
  const [detailModalVisit, setDetailModalVisit] = useState<{
    visit: ClientVisit;
    seqNumber: number;
  } | null>(null);

  // Soporte de tecla ESC para restaurar la vista cuando el mapa está en Pantalla Completa
  useEffect(() => {
    if (!isFullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev);
    if (isSmartAutoCenterEnabled) {
      setTimeout(() => setFitBoundsTrigger((c) => c + 1), 180);
    }
  }, [isSmartAutoCenterEnabled]);

  const handleToggleSmartAutoCenter = useCallback(() => {
    if (isSmartAutoCenterEnabled) {
      setIsSmartAutoCenterEnabled(false);
      return;
    }
    setIsAutoFollowEnabled(false);
    setIsPlayingRoute(false);
    setIsSmartAutoCenterEnabled(true);
    setFitBoundsTrigger((c) => c + 1);
  }, [isSmartAutoCenterEnabled, setIsAutoFollowEnabled, setIsPlayingRoute]);

  const handleUserManualMapInteraction = useCallback(() => {
    setIsSmartAutoCenterEnabled(false);
  }, []);

  const fraudCoordsList = useMemo(
    () =>
      gpsFraudAlerts
        .filter((a) => a.executiveId === selectedAgent.user.id)
        .map((a) => ({ lat: a.lat, lng: a.lng })),
    [gpsFraudAlerts, selectedAgent.user.id]
  );

  return (
    <>
      <div
        className={
          isFullscreen
            ? 'fixed inset-0 w-screen h-[100dvh] z-[9990] bg-white dark:bg-slate-950 flex flex-col overflow-hidden'
            : `geo-map-surface relative w-full h-full min-h-[500px] flex-1 bg-slate-100 dark:bg-slate-900 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700/80 shadow-inner flex flex-col ${
                isDrawingGeofence ? 'cursor-crosshair ring-2 ring-amber-500' : ''
              }`
        }
      >
        {/* BARRA DE HERRAMIENTAS SUPERIOR FLOTANTE DE GOOGLE MAPS */}
        <div className="bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-700/80 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 z-20 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Indicador Oficial Google Maps Producción + Pulso Verde de Rastreo en Vivo */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950/90 border border-emerald-200 dark:border-emerald-500/40 text-xs text-slate-700 dark:text-slate-200 shadow-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="font-semibold text-emerald-700 dark:text-emerald-300">En vivo</span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <strong className="text-slate-900 dark:text-amber-400">{selectedAgent.user.name}</strong>
              <span className="font-mono text-[11px] text-slate-700 dark:text-white bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded tabular-nums">
                {Math.round(liveSpeedKmh)} km/h
              </span>
            </div>

            {/* Selector de Tipo de Mapa (Carreteras, Satélite, Híbrido, Terreno) */}
            <div className="flex items-center bg-slate-200/70 dark:bg-slate-950/90 rounded-lg p-0.5 border border-slate-200 dark:border-slate-700 text-[11px]">
              {(
                [
                  { id: 'roadmap', label: 'Mapa' },
                  { id: 'satellite', label: 'Satélite' },
                  { id: 'hybrid', label: 'Híbrido' },
                  { id: 'terrain', label: 'Terreno' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMapTypeId(t.id)}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    mapTypeId === t.id
                      ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Capa de Tráfico en Tiempo Real (google.maps.TrafficLayer) */}
            <button
              type="button"
              onClick={() => setShowTrafficLayer((prev) => !prev)}
              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                showTrafficLayer
                  ? 'bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-500/60 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Activar/Desactivar Capa de Tráfico en Tiempo Real (google.maps.TrafficLayer)"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Tráfico</span>
            </button>
          </div>

          {/* Controles de Centrado de Recorrido y Maximización / Vista Completa */}
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenRegisterVisitModal && (
              <button
                type="button"
                onClick={onOpenRegisterVisitModal}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 shadow-xs cursor-pointer"
                title="Registrar o cerrar una visita comercial en ubicación actual"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Registrar Visita</span>
              </button>
            )}

            <button
              type="button"
              data-testid="smart-autocenter-btn"
              aria-pressed={isSmartAutoCenterEnabled}
              data-smart-autocenter={isSmartAutoCenterEnabled ? 'active' : 'paused'}
              data-active-route-points={smartRoutePlan.pointsCount}
              onClick={handleToggleSmartAutoCenter}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                isSmartAutoCenterEnabled
                  ? 'bg-amber-50 hover:bg-amber-100/90 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 border-amber-400/80 dark:border-amber-500/60 shadow-xs'
                  : 'bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
              title={
                isSmartAutoCenterEnabled
                  ? `Auto-centrado inteligente activo (${smartRoutePlan.pointsCount} puntos de ruta encuadrados automáticamente). Haz clic para pausar o arrastra el mapa para navegar libremente.`
                  : `Activar Auto-centrado inteligente para ajustar automáticamente el zoom y encuadrar los ${smartRoutePlan.pointsCount} puntos de ruta activos del ejecutivo.`
              }
            >
              <Focus
                className={`w-3.5 h-3.5 shrink-0 ${
                  isSmartAutoCenterEnabled
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              />
              <span>Auto-centrado inteligente</span>
              {smartRoutePlan.pointsCount > 0 && (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                    isSmartAutoCenterEnabled
                      ? 'bg-amber-500/20 dark:bg-amber-400/20 text-amber-900 dark:text-amber-200'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isSmartAutoCenterEnabled && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  )}
                  {smartRoutePlan.pointsCount} pts
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] flex items-center gap-1 transition-all cursor-pointer ${
                isFullscreen
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 border border-amber-300'
                  : 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white border border-slate-700'
              }`}
              title={isFullscreen ? 'Restaurar vista (ESC)' : 'Agrandar mapa a pantalla completa'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Salir (ESC)</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Pantalla Completa</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* ALERTA PERSISTENTE DE DIAGNÓSTICO DE API DE RUTAS (CERO FALLBACK SILENCIOSO A LÍNEAS RECTAS) */}
        {roadStats.diagnosticError && (
          <div
            role="alert"
            data-testid="gmaps-routing-diagnostic-alert"
            className="bg-red-950/95 border-b border-red-500/60 px-3.5 py-2.5 text-red-100 flex flex-wrap items-center justify-between gap-3 z-20 shrink-0"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs leading-snug space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-white">{roadStats.diagnosticError.userTitle}</span>
                  <span className="px-1.5 py-0.5 rounded bg-red-900 border border-red-600/80 font-mono text-[10px] font-bold text-amber-300">
                    {roadStats.diagnosticError.code}
                  </span>
                  <span className="text-[11px] text-red-200/90 font-semibold">
                    API: {roadStats.diagnosticError.apiName}
                  </span>
                </div>
                <p className="text-[11px] text-red-200">
                  {roadStats.diagnosticError.userAction} No se trazan líneas rectas sobre el mapa por política de exactitud vial.
                </p>
              </div>
            </div>
            {isTicAuthorized && (
              <button
                type="button"
                onClick={() => openSysConfigModal()}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Diagnosticar APIs Google Maps</span>
              </button>
            )}
          </div>
        )}

        {/* ALERTA DE SEGMENTOS GPS ANÓMALOS (>140 km/h o Teletransporte) */}
        {roadStats.anomalousSegments.length > 0 && (
          <div
            data-testid="gps-anomaly-layer-alert"
            className="bg-amber-950/95 border-b border-red-500/50 px-3.5 py-1.5 text-amber-100 flex items-center justify-between gap-2 text-[11px] z-20 shrink-0"
          >
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                ALERTA GPS: {roadStats.anomalousSegments.length} tramo(s) anómalo(s) (&gt;140 km/h o teletransporte) aislado(s) en línea roja discontinua.
              </span>
            </div>
            <span className="font-mono text-red-300 text-[10px]">
              Máx: {Math.max(...roadStats.anomalousSegments.map((s) => s.impliedSpeedKmh))} km/h
            </span>
          </div>
        )}

        {/* SUPERFICIE REAL DE GOOGLE MAPS JAVASCRIPT API ENCAPSULADA EN GoogleMapEngine */}
        <div className="geo-map-surface relative flex-1 w-full h-full min-h-[500px] flex flex-col">
          <GoogleMapEngine
            center={activeLivePosition}
            zoom={14}
            mapTypeId={mapTypeId}
            showTrafficLayer={showTrafficLayer}
            streetViewControl={true}
            mapTypeControl={true}
            zoomControl={true}
            onMapClick={(pt) => {
              if (isDrawingGeofence && onMapClick) {
                onMapClick(pt);
              }
            }}
            className="w-full h-full min-h-[500px] flex-1"
          >
            {/* Efectos de Trazado Vial Exacto por Calles (`steps[].path`), Flechas cada 60px, Auto-Follow y Auto-centrado inteligente */}
            <GoogleMapsCanvasEffects
              selectedAgent={selectedAgent}
              liveTrajectoryNodes={liveTrajectoryNodes}
              activeLivePosition={activeLivePosition}
              isAutoFollowEnabled={isAutoFollowEnabled}
              isSmartAutoCenterEnabled={isSmartAutoCenterEnabled}
              smartRoutePlan={smartRoutePlan}
              playbackPosition={
                currentPlaybackStep
                  ? { lat: currentPlaybackStep.lat, lng: currentPlaybackStep.lng }
                  : null
              }
              showTrafficLayer={showTrafficLayer}
              showGeofence={showGeofence}
              customGeofences={customGeofences}
              isDrawingGeofence={isDrawingGeofence}
              drawingPoints={drawingPoints}
              fitBoundsTrigger={fitBoundsTrigger}
              isFullscreen={isFullscreen}
              onUserManualMapInteraction={handleUserManualMapInteraction}
              onRoadStatsComputed={setRoadStats}
              onTrajectoryHoverOrClick={handleTrajectoryHoverOrClick}
            />

            {/* Punto de Inicio de Jornada (Bandera de Salida) */}
            {selectedAgent.routeHistory.length > 0 && (
              <AdvancedMarker
                position={{
                  lat: selectedAgent.routeHistory[0].lat,
                  lng: selectedAgent.routeHistory[0].lng,
                }}
                zIndex={8}
                title={`Inicio de Jornada (${selectedAgent.activeShiftStartTime || '08:00'})`}
              >
                <div className="px-2 py-1 rounded-lg bg-[#0A2540] border-2 border-amber-400 text-amber-300 font-black text-[10px] shadow-xl flex items-center gap-1 whitespace-nowrap">
                  <span>INICIO RUTA</span>
                  <span>({selectedAgent.activeShiftStartTime || '08:00'})</span>
                </div>
              </AdvancedMarker>
            )}

            {/* PUNTOS DE PASO INTERACTIVOS (MICRO-NODOS) A LO LARGO DE LA POLILÍNEA VIAL REAL */}
            {(() => {
              const startPt = selectedAgent.routeHistory[0];
              const renderedPausePts: { lat: number; lng: number }[] = [];

              return trajectoryCheckpoints.map((chkNode, chkIdx) => {
                const isSelectedNode = selectedTrajectoryNode?.id === chkNode.id;
                if (
                  startPt &&
                  (chkIdx === 0 ||
                    calculateDistanceMeters(startPt.lat, startPt.lng, chkNode.lat, chkNode.lng) < 140)
                ) {
                  return null;
                }

                let isPauseDetected = Boolean(chkNode.isUnregisteredStop);
                if (isPauseDetected) {
                  const hasNearbyPause = renderedPausePts.some(
                    (p) => calculateDistanceMeters(p.lat, p.lng, chkNode.lat, chkNode.lng) < 600
                  );
                  if (hasNearbyPause) {
                    isPauseDetected = false;
                  } else {
                    renderedPausePts.push({ lat: chkNode.lat, lng: chkNode.lng });
                  }
                }

                return (
                  <AdvancedMarker
                    key={chkNode.id}
                    position={{ lat: chkNode.lat, lng: chkNode.lng }}
                    zIndex={isSelectedNode ? 30 : isPauseDetected ? 22 : 18}
                    onClick={() => inspectTrajectoryMicroNode(chkNode)}
                    title={`${chkNode.userName} • ${chkNode.timestamp} • ${chkNode.speedKmh} km/h • ${chkNode.streetName}`}
                  >
                    <div
                      data-testid="road-micronode"
                      aria-label={`Punto de control vial ${chkNode.timestamp} en ${chkNode.streetName}`}
                      className={`group relative flex items-center justify-center transition-transform cursor-pointer select-none ${
                        isPauseDetected
                          ? 'px-2 py-0.5 rounded-full bg-amber-950/95 border-2 border-amber-400 text-amber-200 text-[10px] font-extrabold shadow-lg hover:scale-110'
                          : isSelectedNode
                          ? 'w-5 h-5 rounded-full bg-[#FF6D00] border-2 border-white ring-4 ring-amber-400/50 scale-125 shadow-lg'
                          : 'w-3.5 h-3.5 rounded-full bg-[#FF6D00] border-2 border-slate-950 hover:scale-125 hover:border-white shadow-md'
                      }`}
                    >
                      {isPauseDetected ? (
                        <span className="flex items-center gap-1 whitespace-nowrap">
                          <span>Parada: {chkNode.stoppedMinutes} min</span>
                        </span>
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-200" />
                      )}
                    </div>
                  </AdvancedMarker>
                );
              });
            })()}

            {/* Tooltip Flotante de Auditoría de Punto de Paso con Geocoding API Oficial (es / EC) */}
            {selectedTrajectoryNode && (
              <InfoWindow
                position={{
                  lat: selectedTrajectoryNode.lat,
                  lng: selectedTrajectoryNode.lng,
                }}
                onCloseClick={() => {
                  setSelectedTrajectoryNode(null);
                  setGeocodedNodeState(null);
                }}
              >
                <div className="text-slate-900 p-1 min-w-[260px] max-w-[310px] text-xs space-y-1.5 font-sans">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1 gap-2">
                    <span className="font-black text-[#0A2540] text-xs">
                      Auditoría de Micro-Nodo Vial
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-amber-300 font-mono font-bold text-[10px]">
                      {selectedTrajectoryNode.timestamp}
                    </span>
                  </div>

                  <div className="space-y-1 text-[11px]">
                    <div>
                      <span className="text-slate-500 font-semibold">Ejecutivo:</span>{' '}
                      <strong className="text-slate-950">{selectedTrajectoryNode.userName}</strong>
                    </div>
                    <div className="flex items-center justify-between bg-slate-100 px-2 py-1 rounded border border-slate-200">
                      <span>
                        <b>Velocidad:</b>{' '}
                        <span className="font-mono font-bold text-emerald-700">
                          {selectedTrajectoryNode.speedKmh} km/h
                        </span>
                      </span>
                      <span>
                        <b>Rumbo:</b>{' '}
                        <span className="font-mono">{selectedTrajectoryNode.heading}°</span>
                      </span>
                      <span>
                        <b>Bat:</b>{' '}
                        <span className="font-mono font-bold">
                          {selectedTrajectoryNode.battery}%
                        </span>
                      </span>
                    </div>
                    <div className="text-slate-800 leading-snug bg-slate-50 p-1.5 rounded border border-slate-200">
                      <div className="flex items-center justify-between gap-1">
                        <b>Calle / Avenida (Geocoding API EC):</b>
                        {geocodedNodeState?.nodeId === selectedTrajectoryNode.id &&
                          geocodedNodeState.loading && (
                            <Loader2 className="w-3 h-3 animate-spin text-amber-600" />
                          )}
                      </div>
                      <div className="text-slate-900 font-semibold mt-0.5">
                        {geocodedNodeState?.nodeId === selectedTrajectoryNode.id
                          ? geocodedNodeState.street || geocodedNodeState.formattedAddress
                          : selectedTrajectoryNode.streetName}
                      </div>
                      {geocodedNodeState?.nodeId === selectedTrajectoryNode.id &&
                        !geocodedNodeState.loading && (
                          <div className="text-[10px] text-slate-600 mt-0.5">
                            Ciudad: <b>{geocodedNodeState.city}</b>
                            {geocodedNodeState.errorCode && (
                              <span className="ml-1.5 text-amber-700 font-mono">
                                ({geocodedNodeState.errorCode})
                              </span>
                            )}
                          </div>
                        )}
                    </div>

                    {selectedTrajectoryNode.isUnregisteredStop &&
                      (selectedTrajectoryNode.stoppedMinutes || 0) > 5 && (
                        <div className="p-2 rounded-lg bg-amber-50 border border-amber-400 text-amber-950 font-bold flex items-center gap-1.5">
                          <span>
                            Parada detectada: {selectedTrajectoryNode.stoppedMinutes} min (Sin visita
                            registrada)
                          </span>
                        </div>
                      )}
                  </div>
                </div>
              </InfoWindow>
            )}

            {/* MARCADORES NUMERADOS CRONOLÓGICAMENTE DE CADA VISITA (1, 2, 3...) */}
            {selectedAgent.visits.map((visit, idx) => {
              const seqNumber = idx + 1;
              const category = classifyVisitMarkerCategory(visit, fraudCoordsList);
              const isRed = category === 'RED_ALERT';
              const isGreen = category === 'GREEN_EFFECTIVE';

              const amountVal = getVisitCombinedAmountUsd(visit);

              return (
                <AdvancedMarker
                  key={visit.id}
                  position={{ lat: visit.lat, lng: visit.lng }}
                  onClick={() => {
                    setInfoWindowVisit({ visit, seqNumber });
                    if (onSelectVisit) onSelectVisit(visit);
                  }}
                  title={`Visita #${seqNumber}: ${visit.name} (${visit.address})`}
                >
                  <div className="flex flex-col items-center cursor-pointer group select-none">
                    <div
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border-2 border-white shadow-xl transition-transform group-hover:scale-110 ${
                        isRed
                          ? 'bg-red-600 text-white animate-bounce ring-4 ring-red-500/50'
                          : isGreen
                          ? 'bg-emerald-600 text-white'
                          : 'bg-sky-600 text-white'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-slate-950/80 text-white font-black text-[11px] flex items-center justify-center">
                        {seqNumber}
                      </span>
                      <span className="font-extrabold text-[10px] uppercase tracking-tight whitespace-nowrap">
                        {isRed
                          ? '🚨 ALERTA GPS'
                          : isGreen
                          ? formatVisitPinLabel(visit)
                          : 'SEGUIMIENTO'}
                      </span>
                      {amountVal > 0 && (
                        <span className="bg-black/30 px-1.5 py-0.2 rounded text-[10px] font-mono font-bold">
                          ${amountVal.toLocaleString('es-EC', { maximumFractionDigits: 0 })}
                        </span>
                      )}
                    </div>
                    <div
                      className={`w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[8px] -mt-0.5 ${
                        isRed
                          ? 'border-t-red-600'
                          : isGreen
                          ? 'border-t-emerald-600'
                          : 'border-t-sky-600'
                      }`}
                    />
                  </div>
                </AdvancedMarker>
              );
            })}

            {/* Marcadores de Alertas Operativas en Ruta */}
            {activeAlerts
              .filter((a) => !a.resolved)
              .map((alt) => (
                <AdvancedMarker
                  key={alt.id}
                  position={{ lat: alt.lat, lng: alt.lng }}
                  title={`Alerta: ${alt.type} - ${alt.description}`}
                >
                  <div className="w-8 h-8 rounded-full bg-red-600 border-2 border-white text-white flex items-center justify-center text-sm shadow-xl animate-pulse">
                    ⚠️
                  </div>
                </AdvancedMarker>
              ))}

            {/* Marcador Animado durante la Reproducción del Recorrido del Día */}
            {isPlayingRoute && currentPlaybackStep && (
              <AdvancedMarker
                position={{ lat: currentPlaybackStep.lat, lng: currentPlaybackStep.lng }}
                title={`Reproduciendo recorrido: ${selectedAgent.user.name}`}
              >
                <div className="flex flex-col items-center">
                  <div className="px-2.5 py-1 rounded-full bg-amber-500 text-slate-950 font-black text-[10px] border-2 border-white shadow-2xl flex items-center gap-1.5 whitespace-nowrap">
                    <span>▶️ {selectedAgent.user.name.split(' ')[0]}</span>
                    <span className="font-mono">
                      Paso {playbackStepIndex + 1}/{playbackPathSteps.length}
                    </span>
                  </div>
                  <div className="w-4 h-4 rounded-full bg-[#FF6D00] border-2 border-white shadow-xl mt-0.5 animate-ping" />
                </div>
              </AdvancedMarker>
            )}

            {/* Marcadores de Ejecutivos / Flota en Tiempo Real con transición suave y pulso verde */}
            {(allAgents.length > 0 ? allAgents : [selectedAgent]).map((ag) => {
              const isFocused = ag.user.id === selectedAgent.user.id;
              const markerPos = isFocused ? activeLivePosition : ag.currentLocation;
              const markerSpeed = isFocused ? Math.round(liveSpeedKmh) : Math.round(ag.speed);

              return (
                <AdvancedMarker
                  key={ag.user.id}
                  position={markerPos}
                  onClick={() => {
                    if (onSelectAgent) onSelectAgent(ag.user.id);
                  }}
                  title={`${ag.user.name} (${markerSpeed} km/h)`}
                >
                  <div className="relative flex flex-col items-center cursor-pointer transition-all duration-500 ease-out">
                    {isFocused && (
                      <span className="mb-1 px-2 py-0.5 rounded-full bg-emerald-950/95 border border-emerald-400 text-[9px] font-extrabold text-emerald-300 flex items-center gap-1 shadow-lg whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                        <span>Rastreando trayecto en vivo • {liveHeadingDeg}°</span>
                      </span>
                    )}
                    <div
                      className={`rounded-full overflow-hidden border-2 shadow-2xl ${
                        isFocused
                          ? 'w-11 h-11 border-amber-400 ring-4 ring-emerald-500/40'
                          : 'w-9 h-9 border-white opacity-90'
                      }`}
                    >
                      <img
                        src={ag.user.avatar}
                        alt={ag.user.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <span className="mt-0.5 px-2 py-0.5 rounded bg-slate-950/90 border border-amber-500/50 text-[10px] font-bold text-amber-300 whitespace-nowrap shadow">
                      {ag.user.name.split(' ')[0]} · {markerSpeed} km/h
                    </span>
                  </div>
                </AdvancedMarker>
              );
            })}

            {/* InfoWindow Enriquecido de Google Maps al hacer clic en cualquier visita */}
            {infoWindowVisit && (
              <InfoWindow
                position={{
                  lat: infoWindowVisit.visit.lat,
                  lng: infoWindowVisit.visit.lng,
                }}
                onCloseClick={() => setInfoWindowVisit(null)}
              >
                <div className="text-slate-900 p-1 min-w-[255px] max-w-[300px] text-xs space-y-2 font-sans">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 gap-2">
                    <span className="font-black text-[#0A2540] text-xs">
                      Parada #{infoWindowVisit.seqNumber} de {selectedAgent.visits.length}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono font-bold text-[10px]">
                      {infoWindowVisit.visit.actualArrivalTime ||
                        infoWindowVisit.visit.scheduledTime}
                    </span>
                  </div>

                  <div>
                    <div className="font-bold text-slate-950 text-sm">
                      {infoWindowVisit.visit.name}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {infoWindowVisit.visit.companyName} · RUC:{' '}
                      <b>{infoWindowVisit.visit.clientRuc || '0992348192001'}</b>
                    </div>
                    <div className="text-[11px] text-slate-700 mt-1">
                      📍{' '}
                      {infoWindowVisit.visit.reverseGeocodedAddress ||
                        infoWindowVisit.visit.address}
                    </div>
                  </div>

                  <div className="bg-slate-100 p-2 rounded-lg border border-slate-200 text-[11px] space-y-0.5">
                    <div>
                      <b>Gestión:</b> {formatVisitActivitiesLabel(infoWindowVisit.visit)}{' '}
                      ({infoWindowVisit.visit.operationStatus || 'Concretado'})
                    </div>
                    <div>
                      <b>Permanencia:</b> {infoWindowVisit.visit.durationMinutes || 35} min
                      {infoWindowVisit.visit.invoiceOrReceiptNumber && (
                        <>
                          {' '}· <b>Doc:</b> {infoWindowVisit.visit.invoiceOrReceiptNumber}
                        </>
                      )}
                    </div>
                    {infoWindowVisit.visit.venta && (
                      <div className="text-emerald-700 font-bold">
                        Venta: ${infoWindowVisit.visit.venta.monto.toLocaleString('es-EC', { minimumFractionDigits: 2 })} USD
                        {infoWindowVisit.visit.venta.numeroPedido ? ` (${infoWindowVisit.visit.venta.numeroPedido})` : ''}
                      </div>
                    )}
                    {infoWindowVisit.visit.cobranza && (
                      <div className="text-purple-700 font-bold">
                        Cobranza: ${infoWindowVisit.visit.cobranza.montoCobrado.toLocaleString('es-EC', { minimumFractionDigits: 2 })} USD
                        {infoWindowVisit.visit.cobranza.numeroRecibo ? ` (${infoWindowVisit.visit.cobranza.numeroRecibo})` : ''}
                      </div>
                    )}
                    {infoWindowVisit.visit.visita?.comentario && (
                      <div className="text-sky-800 italic">
                        Visita: &ldquo;{infoWindowVisit.visit.visita.comentario}&rdquo;
                      </div>
                    )}
                    {!infoWindowVisit.visit.venta &&
                      !infoWindowVisit.visit.cobranza &&
                      (infoWindowVisit.visit.orderAmount || infoWindowVisit.visit.collectedAmount) && (
                        <div className="text-emerald-700 font-bold">
                          Monto: $
                          {(
                            infoWindowVisit.visit.orderAmount ||
                            infoWindowVisit.visit.collectedAmount ||
                            0
                          ).toLocaleString('es-EC', { minimumFractionDigits: 2 })}{' '}
                          USD
                        </div>
                      )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDetailModalVisit(infoWindowVisit);
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-[#0A2540] hover:bg-slate-800 text-amber-400 font-bold text-xs flex items-center justify-center gap-1.5 shadow cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Ver Ficha 5 Secciones & Street View</span>
                  </button>
                </div>
              </InfoWindow>
            )}
          </GoogleMapEngine>

          {/* LEYENDA INFERIOR DE COLORES DE MARCADORES, MICRO-NODOS Y VECTORES */}
          <div className="absolute bottom-8 left-3 max-w-[calc(100%-5rem)] z-20 bg-[#0F172A]/95 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-700/90 text-[11px] text-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1 shadow-xl">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-emerald-500 border border-white" />
              <span>Visita Efectiva</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-sky-500 border border-white" />
              <span>Seguimiento</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed border-red-500" />
              <span className="text-red-300 font-semibold">Alerta GPS (&gt;140 km/h)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-[#FF6D00] border border-white" />
              <span>Micro-Nodo Vial (Clic: Geocoding EC)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[#FF6D00] font-black">&gt;&gt;</span>
              <span>
                Ruta Vial Exacta ({roadStats.roadDistanceKm > 0 ? `${roadStats.roadDistanceKm} km` : 'Routes API v2'})
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL DE DETALLE COMPLETO DE VISITA (5 SECCIONES + STREET VIEW PANORAMA) */}
      <VisitDetailAndStreetViewModal
        visit={detailModalVisit?.visit || null}
        visitSequenceIndex={detailModalVisit?.seqNumber || 1}
        totalVisitsInRoute={selectedAgent.visits.length}
        executiveUser={selectedAgent.user}
        viewerRole={latinaSession?.rol || 'ADMINISTRADOR'}
        onClose={() => setDetailModalVisit(null)}
      />
    </>
  );
};
