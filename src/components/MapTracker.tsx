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
import { isValidGeoCoordinate, sanitizeCoordinate } from '../utils/geoCoordinateGuard';
import { canUserAccessTicConfig } from '../services/latinaApiEngine';
import {
  ActiveUserLocationRecord,
  formatSecondsSinceReport,
  normalizeFleetUserKey,
  resolveUnifiedFleetTelemetry,
} from '../services/liveLocationService';
import { sharedGeolocationHub } from '../services/sharedGeolocationHub';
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
import { BatteryStatusBadge, DeviceTypeBadge, NetworkStatusBadge } from './DeviceBatteryBadge';
import {
  enrichTrajectoryNodes,
  shouldPreferRealGpsPath,
} from '../services/trajectoryEnrichmentEngine';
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
  Calendar,
  CloudOff,
  RefreshCw,
  Users,
  Route,
  Clock,
  Radio,
} from 'lucide-react';
import {
  PersistedVisitRecord,
  calculateRouteDistanceKmFromPoints,
} from '../services/visitPersistenceService';
import {
  formatEcuadorLocalIso,
  formatShortDeviceKind,
  getEcuadorTodayDateString,
  parseTimestampAsEcuadorMs,
} from '../utils/ecuadorTime';

const FLEET_TRAJECTORY_PALETTE = [
  '#F59E0B',
  '#10B981',
  '#38BDF8',
  '#A855F7',
  '#F43F5E',
  '#14B8A6',
  '#FB923C',
  '#6366F1',
] as const;

interface FleetTrajectoryOverlayItem {
  userKey: string;
  agentId: string;
  name: string;
  color: string;
  points: LatLngPoint[];
  pointsCount: number;
  visitsCount: number;
  totalKm: number;
  isLive: boolean;
  isPulsingLive: boolean;
  lastNetworkType?: string | null;
  lastNetworkDetail?: string | null;
  lastBattery?: number | null;
  lastIsCharging?: boolean | null;
  lastDeviceType?: string | null;
  lastDeviceModel?: string | null;
  lastReportAgeLabel?: string;
  lastSpeedKmh?: number;
}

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
  isViewAllMode?: boolean;
  onResetViewAll?: () => void;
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
  isViewAllMode: boolean;
  allFleetTrajectories: FleetTrajectoryOverlayItem[];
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
  onSelectFleetTrajectory?: (traj: FleetTrajectoryOverlayItem, position: LatLngPoint) => void;
}> = ({
  selectedAgent,
  isViewAllMode,
  allFleetTrajectories,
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
  onSelectFleetTrajectory,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const geometryLib = useMapsLibrary('geometry');

  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);
  const roadPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const allFleetPolylinesRef = useRef<google.maps.Polyline[]>([]);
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
    if (!map || isViewAllMode) return;
    if (playbackPosition && isValidGeoCoordinate(playbackPosition)) {
      lastProgrammaticMoveAtRef.current = Date.now();
      map.panTo(playbackPosition);
      return;
    }
    if (isAutoFollowEnabled && isValidGeoCoordinate(activeLivePosition)) {
      lastProgrammaticMoveAtRef.current = Date.now();
      map.panTo(activeLivePosition);
    }
  }, [map, isViewAllMode, isAutoFollowEnabled, activeLivePosition, playbackPosition]);

  // 3. Motor de Auto-Centrado Inteligente: aplica LatLngBounds con padding responsivo y control de zoom máximo
  const fitEntireRouteBounds = useCallback(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.LatLngBounds) return;
    if (smartRoutePlan.mode === 'EMPTY') return;

    lastProgrammaticMoveAtRef.current = Date.now();

    if (smartRoutePlan.mode === 'FIT_BOUNDS' && smartRoutePlan.bounds) {
      const sw = { lat: smartRoutePlan.bounds.south, lng: smartRoutePlan.bounds.west };
      const ne = { lat: smartRoutePlan.bounds.north, lng: smartRoutePlan.bounds.east };
      if (!isValidGeoCoordinate(sw) || !isValidGeoCoordinate(ne)) return;
      const bounds = new google.maps.LatLngBounds(sw, ne);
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

    if (smartRoutePlan.mode === 'CENTER_POINT' && isValidGeoCoordinate(smartRoutePlan.center)) {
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

    let orientationTimer: ReturnType<typeof setTimeout> | null = null;
    const handleWindowResize = () => triggerResize(false);
    const handleOrientationChange = () => {
      if (orientationTimer) clearTimeout(orientationTimer);
      orientationTimer = setTimeout(() => triggerResize(true), 140);
    };

    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('orientationchange', handleOrientationChange);

    return () => {
      clearTimeout(timer);
      if (orientationTimer) clearTimeout(orientationTimer);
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

    if (isViewAllMode || stableStopWaypoints.length < 2) {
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

      // PRIORIDAD ABSOLUTA AL RECORRIDO GPS REAL:
      // Cuando existen >= 2 puntos GPS reales del usuario (BD o tracker en vivo), renderizar SIEMPRE
      // la polilínea direccional con el camino realmente recorrido (NUNCA reemplazar por ruta teórica entre 2 visitas).
      const hasRealHistoryGps = shouldPreferRealGpsPath(selectedAgent.routeHistory);
      const hasRealLiveNodes = shouldPreferRealGpsPath(liveTrajectoryNodes);

      if (hasRealHistoryGps || hasRealLiveNodes) {
        const realPointsSource = hasRealHistoryGps
          ? selectedAgent.routeHistory.filter((p) => isValidGeoCoordinate(p))
          : liveTrajectoryNodes.filter((p) => isValidGeoCoordinate(p));
        const realGpsPath: LatLngPoint[] = realPointsSource.map((p) => ({
          lat: p.lat,
          lng: p.lng,
        }));

        renderDirectionalStreetPolyline(realGpsPath);
        const dbKm = calculateRouteDistanceKmFromPoints(realGpsPath);
        const visitStaySum = selectedAgent.visits.reduce(
          (acc, v) => acc + (v.durationMinutes || (v.status === 'completada' ? 15 : 0)),
          0
        );
        onRoadStatsComputed({
          roadDistanceKm: dbKm,
          roadDurationMinutes: visitStaySum,
          detailedSteps: realPointsSource.map((pt: any, i: number) => ({
            lat: pt.lat,
            lng: pt.lng,
            streetName:
              pt.streetName ||
              pt.address ||
              resolveExactStreetAddress(pt.lat, pt.lng) ||
              `Punto GPS #${i + 1}`,
            distanceMeters: 0,
            durationSeconds: 0,
          })),
          anomalousSegments,
          routeSource: 'CACHE',
          diagnosticError: null,
        });
        return;
      }

      // Solo cuando NO hay >= 2 puntos GPS reales, intentar trazar ruta sugerida entre visitas con Routes API
      const routeResult = await computeStreetNetworkRouteWithDirectionsService(
        stableStopWaypoints,
        routesLib
      );

      if (cancelled) return;

      if (routeResult.status !== 'OK' || routeResult.path.length < 2) {
        const fallbackWaypoints = stableStopWaypoints
          .filter((p) => isValidGeoCoordinate(p))
          .map((p) => ({ lat: p.lat, lng: p.lng }));

        if (fallbackWaypoints.length >= 2) {
          renderDirectionalStreetPolyline(fallbackWaypoints);
          const fallbackKm = calculateRouteDistanceKmFromPoints(fallbackWaypoints);
          const visitStaySum = selectedAgent.visits.reduce(
            (acc, v) => acc + (v.durationMinutes || (v.status === 'completada' ? 15 : 0)),
            0
          );
          onRoadStatsComputed({
            roadDistanceKm: fallbackKm,
            roadDurationMinutes: visitStaySum,
            detailedSteps: fallbackWaypoints.map((pt, i) => ({
              lat: pt.lat,
              lng: pt.lng,
              streetName: `Punto #${i + 1}`,
              distanceMeters: 0,
              durationSeconds: 0,
            })),
            anomalousSegments,
            routeSource: 'CACHE',
            diagnosticError: null,
          });
          return;
        }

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
  }, [map, routesLib, geometryLib, stableWaypointsSignature, selectedAgent.user.id, isViewAllMode]);

  // 5.B Capa multi-usuario "Ver todas las trayectorias hoy" (Super Admin) — un color distinto por usuario
  useEffect(() => {
    allFleetPolylinesRef.current.forEach((p) => p.setMap(null));
    allFleetPolylinesRef.current = [];

    if (!map || typeof google === 'undefined' || !google.maps?.Polyline) return;
    if (!Array.isArray(allFleetTrajectories) || allFleetTrajectories.length === 0) return;

    allFleetTrajectories.forEach((traj) => {
      if (!Array.isArray(traj.points) || traj.points.length < 2) return;
      const line = new google.maps.Polyline({
        path: traj.points,
        geodesic: true,
        strokeColor: traj.color,
        strokeOpacity: 0.9,
        strokeWeight: 4,
        zIndex: 14,
        icons:
          typeof google.maps.SymbolPath !== 'undefined'
            ? [
                {
                  icon: {
                    path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                    scale: 2.6,
                    strokeColor: '#FFFFFF',
                    strokeWeight: 1,
                    fillColor: traj.color,
                    fillOpacity: 1,
                  },
                  offset: '18px',
                  repeat: '75px',
                },
              ]
            : undefined,
        map,
      });
        line.addListener('click', (ev: any) => {
          const midPt = traj.points[Math.floor(traj.points.length / 2)] || traj.points[0];
          const clickPos: LatLngPoint =
            ev?.latLng && typeof ev.latLng.lat === 'function'
              ? { lat: ev.latLng.lat(), lng: ev.latLng.lng() }
              : midPt;
          if (onSelectFleetTrajectory && isValidGeoCoordinate(clickPos)) {
            onSelectFleetTrajectory(traj, clickPos);
          }
        });
      allFleetPolylinesRef.current.push(line);
    });

    return () => {
      allFleetPolylinesRef.current.forEach((p) => {
        if (typeof google !== 'undefined' && google.maps?.event?.clearInstanceListeners) {
          google.maps.event.clearInstanceListeners(p);
        }
        p.setMap(null);
      });
      allFleetPolylinesRef.current = [];
    };
  }, [map, allFleetTrajectories, onSelectFleetTrajectory]);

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
  isViewAllMode = false,
  onResetViewAll,
}) => {
  const {
    user: latinaSession,
    realUser,
    isSuperAdmin,
    isSuperAdminXbriones,
    gpsFraudAlerts,
    liveFleetByUser,
    dbRouteHistoryByUser,
    deviceTelemetrySnapshot,
    apiFetch,
    openSysConfigModal,
    selectedRouteDate,
    setSelectedRouteDate,
    isHistoricalMapMode,
    canUseHistoricalMapMode,
    isLoadingHistoricalMode,
    returnToLiveTodayMode,
    persistedVisits,
    isLoadingRouteHistory,
    fetchAllActiveUsersRouteHistories,
    offlineQueueCounts,
    isFlushingOfflineQueue,
    flushOfflineQueueNow,
  } = useGeoLatinaSystem();
  const isTicAuthorized = canUserAccessTicConfig(latinaSession);
  const canViewAllFleetTrajectories = isSuperAdmin || isSuperAdminXbriones;
  const [showAllFleetTrajectories, setShowAllFleetTrajectories] = useState<boolean>(false);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const todayIsoDate = useMemo(() => getEcuadorTodayDateString(), []);
  const datePickerInputRef = useRef<HTMLInputElement | null>(null);
  const selectedRouteDateDmy = useMemo(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(selectedRouteDate || '').slice(0, 10));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : selectedRouteDate;
  }, [selectedRouteDate]);

  const handleOpenHistoricalDayPicker = useCallback(() => {
    const el = datePickerInputRef.current;
    if (el) {
      el.focus();
      if (typeof (el as HTMLInputElement & { showPicker?: () => void }).showPicker === 'function') {
        try {
          (el as HTMLInputElement & { showPicker: () => void }).showPicker();
          return;
        } catch {
          // fallback below
        }
      }
    }
    // Si estamos en hoy, cambiar a ayer en Ecuador para activar inmediatamente la vista histórica
    if (!isHistoricalMapMode) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIsoDate);
      if (m) {
        const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
        d.setUTCDate(d.getUTCDate() - 1);
        const yYmd = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
          d.getUTCDate()
        ).padStart(2, '0')}`;
        setSelectedRouteDate(yYmd);
      }
    }
  }, [isHistoricalMapMode, todayIsoDate, setSelectedRouteDate]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, []);

  // Refrescar todas las trayectorias activas cada 10s cuando Super Admin activa "Ver todas las trayectorias hoy"
  useEffect(() => {
    if (!showAllFleetTrajectories || !canViewAllFleetTrajectories) return;
    let active = true;
    void fetchAllActiveUsersRouteHistories(selectedRouteDate);
    if (selectedRouteDate !== todayIsoDate) {
      return () => {
        active = false;
      };
    }
    const intervalId = window.setInterval(() => {
      if (active) {
        void fetchAllActiveUsersRouteHistories(selectedRouteDate);
      }
    }, 10_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [
    showAllFleetTrajectories,
    canViewAllFleetTrajectories,
    selectedRouteDate,
    todayIsoDate,
    fetchAllActiveUsersRouteHistories,
  ]);

  const selectedUserKey = useMemo(
    () =>
      normalizeFleetUserKey(
        selectedAgent.user.id ||
          (selectedAgent.user.email || '').split('@')[0] ||
          selectedAgent.user.name
      ),
    [selectedAgent.user.id, selectedAgent.user.email, selectedAgent.user.name]
  );

  const loggedInUserKey = useMemo(
    () => normalizeFleetUserKey(realUser?.usuario || latinaSession?.usuario || ''),
    [realUser?.usuario, latinaSession?.usuario]
  );

  const isViewingSelf = Boolean(loggedInUserKey && selectedUserKey === loggedInUserKey);
  const selectedLiveRecord: ActiveUserLocationRecord | null =
    liveFleetByUser[selectedUserKey] || null;
  const selectedUnified = useMemo(
    () => resolveUnifiedFleetTelemetry(selectedLiveRecord, nowTickMs),
    [selectedLiveRecord, nowTickMs]
  );

  const effectiveRouteHistory = useMemo<AgentRealTimeState['routeHistory']>(() => {
    const dbPts = dbRouteHistoryByUser[selectedUserKey] || [];
    if (dbPts.length > 0) {
      return dbPts
        .filter((p) => isValidGeoCoordinate(p))
        .map((p) => ({
          lat: p.lat,
          lng: p.lng,
          timestamp: p.timestamp,
          speed: typeof p.velocidad === 'number' && Number.isFinite(p.velocidad) ? Math.max(0, Math.round(p.velocidad)) : 0,
          status: (Number(p.velocidad) || 0) >= 3 ? ('driving' as const) : ('stopped' as const),
          accuracy: typeof p.precision === 'number' && Number.isFinite(p.precision) ? p.precision : undefined,
        }));
    }
    return (Array.isArray(selectedAgent.routeHistory) ? selectedAgent.routeHistory : []).filter(
      (p) => isValidGeoCoordinate(p)
    );
  }, [dbRouteHistoryByUser, selectedUserKey, selectedAgent.routeHistory]);

  const effectiveSelectedAgent = useMemo<AgentRealTimeState>(
    () => ({
      ...selectedAgent,
      routeHistory: effectiveRouteHistory,
    }),
    [selectedAgent, effectiveRouteHistory]
  );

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

  // Reconocimiento en vivo de Batería (centralizado en GeoLatinaSystemContext) y Conectividad (`navigator.onLine`)
  const [browserIsOnline, setBrowserIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true
  );
  const hardwareBattery = useMemo<{
    levelPercent: number;
    isCharging: boolean;
  } | null>(() => {
    if (
      typeof deviceTelemetrySnapshot?.bateria === 'number' &&
      Number.isFinite(deviceTelemetrySnapshot.bateria)
    ) {
      return {
        levelPercent: Math.max(0, Math.min(100, Math.round(deviceTelemetrySnapshot.bateria))),
        isCharging: Boolean(deviceTelemetrySnapshot.cargando),
      };
    }
    return null;
  }, [deviceTelemetrySnapshot?.bateria, deviceTelemetrySnapshot?.cargando]);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);

  // Nodos del Trayecto en Vivo locales (solo aplicables cuando el usuario inspecciona SU propia sesión del día actual)
  const [liveTrajectoryNodes, setLiveTrajectoryNodes] = useState<LiveTrajectoryNode[]>(() =>
    isViewingSelf && selectedRouteDate === todayIsoDate
      ? loadLiveTrajectoryFromStorage(selectedUserKey)
      : []
  );
  const [livePositionOverride, setLivePositionOverride] = useState<LatLngPoint | null>(null);
  const [liveSpeedKmh, setLiveSpeedKmh] = useState<number>(selectedUnified.speedKmh);
  const [liveHeadingDeg, setLiveHeadingDeg] = useState<number>(0);
  const [infoWindowAgentId, setInfoWindowAgentId] = useState<string | null>(null);
  const [selectedFleetTrajectoryInfo, setSelectedFleetTrajectoryInfo] = useState<{
    traj: FleetTrajectoryOverlayItem;
    position: LatLngPoint;
  } | null>(null);

  // Recargar estado del trayecto estrictamente al cambiar de usuario o fecha
  useEffect(() => {
    const stored =
      isViewingSelf && selectedRouteDate === todayIsoDate
        ? loadLiveTrajectoryFromStorage(selectedUserKey)
        : [];
    setLiveTrajectoryNodes(stored);
    setLivePositionOverride(null);
    setLiveSpeedKmh(selectedUnified.speedKmh);
    setIsPlayingRoute(false);
    setPlaybackStepIndex(0);
    setSelectedTrajectoryNode(null);
    setGeocodedNodeState(null);
    setSelectedFleetTrajectoryInfo(null);
  }, [selectedUserKey, selectedRouteDate, isViewingSelf, todayIsoDate]);

  // Mantener velocidad en vivo sincronizada con la fuente única (`liveFleetByUser`)
  useEffect(() => {
    if (!isViewingSelf || !livePositionOverride) {
      setLiveSpeedKmh(selectedUnified.speedKmh);
    }
  }, [selectedUnified.speedKmh, isViewingSelf, livePositionOverride]);

  // 1.A Conectividad (`navigator.onLine`)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let mounted = true;
    const handleOnline = () => {
      if (mounted) setBrowserIsOnline(true);
    };
    const handleOffline = () => {
      if (mounted) setBrowserIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      mounted = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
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

      const batteryPct = hardwareBattery?.levelPercent ?? selectedUnified.battery;
      const streetName = resolveExactStreetAddress(params.lat, params.lng);
      const stopEval = evaluateUnregisteredStopAtPoint(
        params.lat,
        params.lng,
        computedSpeedKmh < 2 ? Math.round(elapsedSec / 60) : 0,
        selectedAgent.visits
      );

      const newNode: LiveTrajectoryNode = {
        id: `live-${selectedUserKey}-${nowMs}`,
        userId: selectedUserKey,
        userName: latinaSession?.nombreCompleto || selectedAgent.user.name,
        lat: Number(params.lat.toFixed(6)),
        lng: Number(params.lng.toFixed(6)),
        timestamp: formatExactTimeHHMMSS(nowMs),
        isoTimestamp: formatEcuadorLocalIso(nowMs),
        epochMs: nowMs,
        speedKmh: computedSpeedKmh,
        heading: computedHeading,
        accuracy: Number((params.accuracy || 0).toFixed(1)),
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
        saveLiveTrajectoryToStorage(selectedUserKey, updated);
        return updated;
      });

      // Sincronización continua no bloqueante con LatinaWebApi
      apiFetch('/api/geolatina/live-trajectory', {
        method: 'POST',
        body: JSON.stringify(newNode),
      }).catch(() => {});
    },
    [
      selectedUserKey,
      selectedAgent.user.name,
      selectedAgent.visits,
      selectedUnified.battery,
      latinaSession?.nombreCompleto,
      hardwareBattery?.levelPercent,
      apiFetch,
    ]
  );

  // Suscribirse al Hub único de geolocalización SOLO cuando el usuario observa su propia sesión del día actual
  // (evita contaminar el rastro de otros ejecutivos con las coordenadas locales del supervisor)
  useEffect(() => {
    if (typeof window === 'undefined' || !isViewingSelf || selectedRouteDate !== todayIsoDate) {
      return;
    }
    const unsubscribe = sharedGeolocationHub.subscribe({
      id: 'MapTracker',
      onPosition: (sample) => {
        if (isValidEcuadorCoordinate({ lat: sample.lat, lng: sample.lng })) {
          const projected =
            roadStats.detailedSteps.length >= 2
              ? projectPointOntoRoadVertices({ lat: sample.lat, lng: sample.lng }, roadStats.detailedSteps)
              : null;
          const targetLat = projected && projected.distanceToRoadMeters <= 60 ? projected.position.lat : sample.lat;
          const targetLng = projected && projected.distanceToRoadMeters <= 60 ? projected.position.lng : sample.lng;
          const targetHeading =
            typeof sample.heading === 'number' && Number.isFinite(sample.heading)
              ? sample.heading
              : projected?.heading ?? null;

          registerNewLiveTrajectoryStep({
            lat: targetLat,
            lng: targetLng,
            accuracy: sample.accuracy || 0,
            nativeSpeedMps: sample.speedMps,
            nativeHeading: targetHeading,
          });
        }
      },
    });

    return () => {
      unsubscribe();
    };
  }, [
    isViewingSelf,
    selectedRouteDate,
    todayIsoDate,
    registerNewLiveTrajectoryStep,
    roadStats.detailedSteps,
  ]);

  // Lista unificada y deduplicada de TODOS los usuarios con coordenadas válidas (para modo "Ver todo" y mapa en vivo)
  const fleetMarkersToRender = useMemo(() => {
    const byKey = new Map<
      string,
      {
        userKey: string;
        agentId: string;
        name: string;
        avatar: string;
        roleLabel: string;
        nivelJerarquico: number;
        zona: string;
        position: LatLngPoint;
        liveRecord: ActiveUserLocationRecord | null;
        unified: ReturnType<typeof resolveUnifiedFleetTelemetry>;
      }
    >();

    const sourceAgents = allAgents.length > 0 ? allAgents : [selectedAgent];
    for (const ag of sourceAgents) {
      if (!ag?.user?.id) continue;
      const uKey = normalizeFleetUserKey(
        ag.user.id || (ag.user.email || '').split('@')[0] || ag.user.name
      );
      if (!uKey) continue;
      const liveRec = liveFleetByUser[uKey] || null;
      const unified = resolveUnifiedFleetTelemetry(liveRec, nowTickMs);
      const isFocused = uKey === selectedUserKey;
      const historyPtsForDay = dbRouteHistoryByUser[uKey] || [];
      const lastHistoryPt =
        historyPtsForDay.length > 0 ? historyPtsForDay[historyPtsForDay.length - 1] : null;

      // REGLA ESTRICTA DÍA A DÍA: Nunca arrastrar coordenadas viejas de días anteriores desde `ag.currentLocation`.
      // Solo renderizar usuarios con actividad real en `liveFleetByUser` (ya filtrado por fecha) o historial de `selectedRouteDate` (o GPS propio en vivo HOY).
      const candidatePos =
        liveRec && isValidGeoCoordinate(liveRec)
          ? { lat: liveRec.lat, lng: liveRec.lng }
          : lastHistoryPt && isValidGeoCoordinate(lastHistoryPt)
          ? { lat: lastHistoryPt.lat, lng: lastHistoryPt.lng }
          : !isHistoricalMapMode &&
            isFocused &&
            isViewingSelf &&
            livePositionOverride &&
            isValidGeoCoordinate(livePositionOverride)
          ? livePositionOverride
          : null;
      if (!candidatePos) continue;

      const nivel =
        liveRec?.nivelJerarquico ??
        (ag.user.role === 'DIRECTOR_GENERAL'
          ? 4
          : ag.user.role === 'SUPERVISOR_REGIONAL'
          ? 2
          : 1);
      const roleLabel =
        liveRec?.rol ||
        (ag.user.role === 'DIRECTOR_GENERAL'
          ? 'Super Admin'
          : ag.user.role === 'SUPERVISOR_REGIONAL'
          ? 'Supervisor'
          : ag.user.role === 'TRANSPORTISTA'
          ? 'Logística'
          : 'Ejecutivo');

      byKey.set(uKey, {
        userKey: uKey,
        agentId: ag.user.id,
        name: liveRec?.nombreCompleto || ag.user.name,
        avatar: ag.user.avatar || '',
        roleLabel,
        nivelJerarquico: nivel,
        zona: liveRec?.zona || ag.user.zone || 'Nacional',
        position: candidatePos,
        liveRecord: liveRec,
        unified,
      });
    }

    for (const [uKey, liveRec] of Object.entries(liveFleetByUser)) {
      if (!liveRec || !isValidGeoCoordinate(liveRec)) continue;
      if (byKey.has(uKey)) continue;
      const unified = resolveUnifiedFleetTelemetry(liveRec, nowTickMs);
      byKey.set(uKey, {
        userKey: uKey,
        agentId: uKey,
        name: liveRec.nombreCompleto || liveRec.usuario || uKey,
        avatar: '',
        roleLabel: liveRec.rol || 'Ejecutivo',
        nivelJerarquico: liveRec.nivelJerarquico || 1,
        zona: liveRec.zona || 'Nacional',
        position: { lat: liveRec.lat, lng: liveRec.lng },
        liveRecord: liveRec,
        unified,
      });
    }

    return Array.from(byKey.values());
  }, [
    allAgents,
    selectedAgent,
    liveFleetByUser,
    dbRouteHistoryByUser,
    isHistoricalMapMode,
    nowTickMs,
    selectedUserKey,
    isViewingSelf,
    livePositionOverride,
  ]);

  const liveFleetOnlineCount = useMemo(
    () => fleetMarkersToRender.filter((m) => m.unified.isLive).length,
    [fleetMarkersToRender]
  );

  // Posición actual en vivo del ejecutivo seleccionado (desde fuente única `liveFleetByUser` o último punto real)
  const activeLivePosition = useMemo<LatLngPoint>(() => {
    if (selectedLiveRecord && isValidGeoCoordinate(selectedLiveRecord)) {
      return { lat: selectedLiveRecord.lat, lng: selectedLiveRecord.lng };
    }
    if (isViewingSelf && livePositionOverride && isValidEcuadorCoordinate(livePositionOverride)) {
      return livePositionOverride;
    }
    if (effectiveRouteHistory.length > 0) {
      const lastHist = effectiveRouteHistory[effectiveRouteHistory.length - 1];
      if (isValidGeoCoordinate(lastHist)) {
        return { lat: lastHist.lat, lng: lastHist.lng };
      }
    }
    if (isValidGeoCoordinate(selectedAgent.currentLocation)) {
      return selectedAgent.currentLocation;
    }
    return { lat: -2.170998, lng: -79.922359 };
  }, [
    selectedLiveRecord,
    isViewingSelf,
    livePositionOverride,
    effectiveRouteHistory,
    selectedAgent.currentLocation,
  ]);

  // Nodos reales de trayectoria enriquecidos (rumbo esférico real, km acumulados, paradas >= 5 min <= 35 m, red y batería)
  const effectiveTrajectoryNodes = useMemo<LiveTrajectoryNode[]>(() => {
    const rawDbPts = dbRouteHistoryByUser[selectedUserKey] || [];
    const fallbackMeta = {
      userId: selectedUserKey,
      userName: selectedAgent.user.name,
      battery: selectedUnified.battery,
      isCharging: selectedUnified.isCharging,
      deviceType: selectedLiveRecord?.tipoDispositivo || null,
      networkType: selectedUnified.networkType,
      networkDetail: selectedUnified.networkDetail,
      resolveStreetName: resolveExactStreetAddress,
    };

    if (rawDbPts.length > 0) {
      return enrichTrajectoryNodes(
        rawDbPts.map((p) => ({
          lat: p.lat,
          lng: p.lng,
          timestamp: p.timestamp,
          velocidad: p.velocidad,
          precision: p.precision,
          bateria: p.bateria,
          cargando: p.cargando,
          tipoDispositivo: p.tipoDispositivo,
          tipoRed: p.tipoRed,
          detalleRed: p.detalleRed,
        })),
        selectedAgent.visits,
        fallbackMeta
      );
    }

    if (effectiveRouteHistory.length > 0) {
      return enrichTrajectoryNodes(
        effectiveRouteHistory.map((pt) => ({
          lat: pt.lat,
          lng: pt.lng,
          timestamp: pt.timestamp,
          speed: pt.speed,
          accuracy: pt.accuracy,
          address: pt.address,
        })),
        selectedAgent.visits,
        fallbackMeta
      );
    }

    if (isViewingSelf && selectedRouteDate === todayIsoDate && liveTrajectoryNodes.length > 0) {
      return enrichTrajectoryNodes(
        liveTrajectoryNodes.map((n) => ({
          lat: n.lat,
          lng: n.lng,
          timestamp: n.isoTimestamp || n.timestamp,
          speed: n.speedKmh,
          accuracy: n.accuracy,
          address: n.streetName,
          bateria: n.battery,
          cargando: n.isCharging,
          tipoDispositivo: n.deviceType,
          tipoRed: n.tipoRed,
          detalleRed: n.detalleRed,
        })),
        selectedAgent.visits,
        fallbackMeta
      );
    }
    return [];
  }, [
    dbRouteHistoryByUser,
    selectedUserKey,
    effectiveRouteHistory,
    selectedAgent.user.name,
    selectedAgent.visits,
    selectedUnified.battery,
    selectedUnified.isCharging,
    selectedUnified.networkType,
    selectedUnified.networkDetail,
    selectedLiveRecord?.tipoDispositivo,
    isViewingSelf,
    selectedRouteDate,
    todayIsoDate,
    liveTrajectoryNodes,
  ]);

  const selectedUserHasZeroGpsPoints =
    !isViewAllMode &&
    !isLoadingRouteHistory &&
    effectiveRouteHistory.length === 0 &&
    effectiveTrajectoryNodes.length === 0 &&
    !selectedUnified.hasValidCoordinates;

  // Trayectorias simultáneas de toda la flota activa para Super Admin o durante Modo Histórico
  const allFleetTrajectories = useMemo<FleetTrajectoryOverlayItem[]>(() => {
    const showHistoricalAll = isHistoricalMapMode && canUseHistoricalMapMode;
    if (!showHistoricalAll && (!showAllFleetTrajectories || !canViewAllFleetTrajectories)) return [];
    const candidateKeys = Array.from(
      new Set([
        ...Object.keys(liveFleetByUser || {}),
        ...Object.keys(dbRouteHistoryByUser || {}),
      ])
    ).sort();

    const items: FleetTrajectoryOverlayItem[] = [];
    candidateKeys.forEach((uKey, idx) => {
      const dbPts = (dbRouteHistoryByUser[uKey] || []).filter((p) => isValidGeoCoordinate(p));
      const marker = fleetMarkersToRender.find((m) => m.userKey === uKey);
      const pts: LatLngPoint[] = dbPts.map((p) => ({ lat: p.lat, lng: p.lng }));
      if (marker && isValidGeoCoordinate(marker.position)) {
        const last = pts[pts.length - 1];
        if (
          !last ||
          Math.abs(last.lat - marker.position.lat) > 0.00005 ||
          Math.abs(last.lng - marker.position.lng) > 0.00005
        ) {
          pts.push(marker.position);
        }
      }
      if (pts.length < 2) return;
      const liveRec = liveFleetByUser[uKey] || null;
      const unified = resolveUnifiedFleetTelemetry(liveRec, nowTickMs);
      const lastDbPt = dbPts.length > 0 ? dbPts[dbPts.length - 1] : null;
      const matchingAgent = (allAgents.length > 0 ? allAgents : [selectedAgent]).find(
        (ag) =>
          normalizeFleetUserKey(
            ag.user.id || (ag.user.email || '').split('@')[0] || ag.user.name
          ) === uKey
      );
      items.push({
        userKey: uKey,
        agentId: marker?.agentId || uKey,
        name: marker?.name || liveRec?.nombreCompleto || uKey,
        color: FLEET_TRAJECTORY_PALETTE[idx % FLEET_TRAJECTORY_PALETTE.length],
        points: pts,
        pointsCount: pts.length,
        visitsCount: Array.isArray(matchingAgent?.visits) ? matchingAgent.visits.length : 0,
        totalKm: Number(calculateRouteDistanceKmFromPoints(pts).toFixed(2)),
        isLive: unified.isLive,
        isPulsingLive: unified.isPulsingLive,
        lastNetworkType: liveRec?.tipoRed ?? lastDbPt?.tipoRed ?? unified.networkType,
        lastNetworkDetail: liveRec?.detalleRed ?? lastDbPt?.detalleRed ?? unified.networkDetail,
        lastBattery: unified.battery ?? lastDbPt?.bateria ?? null,
        lastIsCharging: unified.isCharging ?? lastDbPt?.cargando ?? null,
        lastDeviceType: liveRec?.tipoDispositivo ?? lastDbPt?.tipoDispositivo ?? null,
        lastDeviceModel: liveRec?.dispositivo ?? null,
        lastReportAgeLabel: unified.reportAgeLabel,
        lastSpeedKmh: unified.speedKmh,
      });
    });
    return items;
  }, [
    isHistoricalMapMode,
    canUseHistoricalMapMode,
    showAllFleetTrajectories,
    canViewAllFleetTrajectories,
    liveFleetByUser,
    dbRouteHistoryByUser,
    fleetMarkersToRender,
    allAgents,
    selectedAgent,
    nowTickMs,
  ]);

  // Plan de Auto-centrado inteligente: en "Ver todo" encuadra a TODA la flota activa; en enfoque encuadra la ruta del usuario
  const smartRoutePlan = useMemo<SmartAutoCenterPlan>(() => {
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    if (isViewAllMode) {
      const fleetPoints = fleetMarkersToRender.map((m) => m.position);
      const collected = collectActiveExecutiveRoutePoints({
        routeHistory: fleetPoints,
        visits: [],
        liveTrajectoryNodes: [],
        detailedRoadSteps: [],
        activeLivePosition: fleetPoints[0] || activeLivePosition,
      });
      return computeSmartAutoCenterPlan(collected, {
        isFullscreen,
        viewportWidth,
      });
    }

    const collected = collectActiveExecutiveRoutePoints({
      routeHistory: effectiveRouteHistory,
      visits: selectedAgent.visits,
      liveTrajectoryNodes: effectiveTrajectoryNodes,
      detailedRoadSteps: roadStats.detailedSteps,
      activeLivePosition:
        selectedUnified.hasValidCoordinates || effectiveRouteHistory.length > 0
          ? activeLivePosition
          : undefined,
    });
    return computeSmartAutoCenterPlan(collected, {
      isFullscreen,
      viewportWidth,
    });
  }, [
    isViewAllMode,
    fleetMarkersToRender,
    effectiveRouteHistory,
    selectedAgent.visits,
    effectiveTrajectoryNodes,
    roadStats.detailedSteps,
    activeLivePosition,
    selectedUnified.hasValidCoordinates,
    isFullscreen,
  ]);

  // Ceder Auto-centrado inteligente cuando el usuario activa Auto-Follow o Reproducción animada
  useEffect(() => {
    if (isAutoFollowEnabled || isPlayingRoute) {
      setIsSmartAutoCenterEnabled(false);
    }
  }, [isAutoFollowEnabled, isPlayingRoute]);

  // Micro-nodos interactivos (Puntos de Paso y Auditoría) estrictamente sobre los datos reales del usuario seleccionado
  const trajectoryCheckpoints = useMemo<LiveTrajectoryNode[]>(() => {
    if (effectiveTrajectoryNodes.length === 0 && effectiveRouteHistory.length === 0) {
      return [];
    }
    if (roadStats.detailedSteps.length >= 2) {
      return buildInteractiveTrajectoryCheckpoints(
        effectiveSelectedAgent,
        roadStats.detailedSteps,
        effectiveTrajectoryNodes
      );
    }
    return effectiveTrajectoryNodes;
  }, [effectiveSelectedAgent, roadStats.detailedSteps, effectiveTrajectoryNodes, effectiveRouteHistory.length]);

  // Métricas en vivo del trayecto: estrictamente basadas en los puntos reales del usuario seleccionado (0 si no tiene puntos)
  const trajectoryVitalMetrics = useMemo(() => {
    if (trajectoryCheckpoints.length === 0) {
      return {
        totalDistanceKm: 0,
        movingMinutes: 0,
        stoppedMinutes: 0,
        unregisteredStopsCount: 0,
        avgSpeedKmh: 0,
        maxSpeedKmh: 0,
      };
    }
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

  // Animación de "Reproducir Recorrido del Día" priorizando los nodos GPS reales con velocidad, hora y paradas
  const playbackPathSteps = useMemo<
    Array<
      DetailedStreetStepPoint & {
        timestamp?: string;
        speedKmh?: number;
        cumulativeDistanceKm?: number;
        stoppedMinutes?: number;
      }
    >
  >(() => {
    if (isViewAllMode) return [];
    if (effectiveTrajectoryNodes.length >= 2) {
      return effectiveTrajectoryNodes.map((n) => ({
        lat: n.lat,
        lng: n.lng,
        streetName: n.streetName,
        distanceMeters: 0,
        durationSeconds: 0,
        timestamp: n.timestamp,
        speedKmh: n.speedKmh,
        cumulativeDistanceKm: n.cumulativeDistanceKm,
        stoppedMinutes: n.stoppedMinutes,
      }));
    }
    if (roadStats.detailedSteps.length >= 2) {
      return roadStats.detailedSteps;
    }
    return [];
  }, [isViewAllMode, roadStats.detailedSteps, effectiveTrajectoryNodes]);

  useEffect(() => {
    if (isPlayingRoute && playbackPathSteps.length < 2) {
      setIsPlayingRoute(false);
      return;
    }
    if (!isPlayingRoute || playbackPathSteps.length < 2) return;

    const currentNode = playbackPathSteps[Math.min(playbackStepIndex, playbackPathSteps.length - 1)];
    const stepDelayMs =
      currentNode && (currentNode.stoppedMinutes || 0) >= 5
        ? 900
        : currentNode && (currentNode.speedKmh || 0) >= 35
        ? 240
        : 380;

    const timer = setTimeout(() => {
      setPlaybackStepIndex((prev) => {
        if (prev >= playbackPathSteps.length - 1) {
          setIsPlayingRoute(false);
          return 0;
        }
        return prev + 1;
      });
    }, stepDelayMs);

    return () => clearTimeout(timer);
  }, [isPlayingRoute, playbackStepIndex, playbackPathSteps, setIsPlayingRoute]);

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
  }, [isPlayingRoute, playbackPathSteps.length, setIsPlayingRoute]);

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
  const onTelemetrySnapshotChangeRef = useRef(onTelemetrySnapshotChange);
  onTelemetrySnapshotChangeRef.current = onTelemetrySnapshotChange;

  useEffect(() => {
    const callback = onTelemetrySnapshotChangeRef.current;
    if (!callback) return;
    callback({
      trajectoryCheckpoints,
      trajectoryVitalMetrics,
      roadStats,
      playbackProgress: {
        isPlaying: isPlayingRoute,
        currentStepIndex: playbackStepIndex,
        totalSteps: playbackPathSteps.length,
        currentStreetName: currentPlaybackStep?.streetName || 'Sin recorrido registrado',
      },
      hardwareStatus: {
        browserIsOnline,
        batteryPercent: hardwareBattery?.levelPercent ?? null,
        isCharging: hardwareBattery?.isCharging ?? false,
        wakeLockActive,
      },
    });
  }, [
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
            {/* Indicador unificado en tiempo real (Ver todo vs Usuario enfocado) */}
            {isViewAllMode ? (
              <div
                data-testid="map-toolbar-live-pill"
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950/90 border text-xs text-slate-700 dark:text-slate-200 shadow-xs ${
                  liveFleetOnlineCount > 0
                    ? 'border-emerald-200 dark:border-emerald-500/40'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    liveFleetOnlineCount > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                  }`}
                />
                <span className="font-semibold text-slate-900 dark:text-amber-400">
                  Ver todo
                </span>
                <span className="text-slate-300 dark:text-slate-600">|</span>
                <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {liveFleetOnlineCount} en vivo
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  · {fleetMarkersToRender.length} en mapa
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <div
                  data-testid="map-toolbar-live-pill"
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950/90 border text-xs text-slate-700 dark:text-slate-200 shadow-xs ${
                    selectedUnified.isLive
                      ? 'border-emerald-200 dark:border-emerald-500/40'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      selectedUnified.isLive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                    }`}
                  />
                  <span
                    className={`font-semibold ${
                      selectedUnified.isLive
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {selectedUnified.statusLabel}
                  </span>
                  <span className="text-slate-300 dark:text-slate-600">|</span>
                  <strong className="text-slate-900 dark:text-amber-400">
                    {selectedAgent.user.name}
                  </strong>
                  <span className="font-mono text-[11px] text-slate-700 dark:text-white bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded tabular-nums">
                    {selectedUnified.speedKmh} km/h
                  </span>
                  <span className="hidden sm:inline font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                    · {selectedUnified.batteryLabel} · {selectedUnified.reportAgeLabel}
                  </span>
                </div>
                {onResetViewAll && (
                  <button
                    type="button"
                    data-testid="map-view-all-fleet-btn"
                    onClick={onResetViewAll}
                    className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 text-white dark:text-amber-300 border border-slate-700 dark:border-amber-500/50 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Volver a la vista simultánea de toda la flota activa"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Ver todo</span>
                  </button>
                )}
              </div>
            )}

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
            {/* Selector de Fecha del Recorrido Histórico (por defecto HOY) */}
            <label
              className={`flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[11px] ${
                isHistoricalMapMode
                  ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-500/70 text-amber-900 dark:text-amber-200'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
              title="Seleccionar fecha del recorrido y visitas guardadas en base de datos"
            >
              <Calendar className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <input
                ref={datePickerInputRef}
                type="date"
                max={todayIsoDate}
                data-testid="map-route-date-picker"
                value={selectedRouteDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedRouteDate(e.target.value);
                }}
                className="bg-transparent text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
              />
              {(isLoadingRouteHistory || isLoadingHistoricalMode) && (
                <Loader2 className="w-3 h-3 animate-spin text-amber-500 shrink-0" />
              )}
            </label>

            {/* Botón rápido Histórico por Día (exclusivo Admin / Jefes / Supervisores) */}
            {canUseHistoricalMapMode && (
              <button
                type="button"
                data-testid="map-historical-mode-btn"
                onClick={handleOpenHistoricalDayPicker}
                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  isHistoricalMapMode
                    ? 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950 font-bold shadow-xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400'
                }`}
                title="Consultar trayectorias y visitas guardadas de un día anterior"
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>Histórico por Día</span>
              </button>
            )}

            {/* Botón exclusivo Super Admin: Ver todas las trayectorias del día simultáneamente */}
            {canViewAllFleetTrajectories && (
              <button
                type="button"
                data-testid="map-all-trajectories-btn"
                onClick={() => setShowAllFleetTrajectories((prev) => !prev)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  showAllFleetTrajectories
                    ? 'bg-indigo-600 hover:bg-indigo-500 border-indigo-400 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                }`}
                title="Dibujar en el mapa las trayectorias del día de todos los usuarios activos con colores distintos"
              >
                <Route className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {showAllFleetTrajectories
                    ? `Trayectorias (${allFleetTrajectories.length})`
                    : 'Ver todas las trayectorias hoy'}
                </span>
              </button>
            )}

            {/* Indicador discreto de OfflineSyncQueue cuando existen elementos pendientes */}
            {offlineQueueCounts.total > 0 && (
              <button
                type="button"
                data-testid="map-offline-queue-badge"
                onClick={() => flushOfflineQueueNow()}
                disabled={isFlushingOfflineQueue}
                className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-600/60 text-amber-800 dark:text-amber-200 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                title={`Pendientes por sincronizar: ${offlineQueueCounts.gpsPoints} GPS · ${offlineQueueCounts.visits} visitas. Clic para reintentar ahora.`}
              >
                {isFlushingOfflineQueue ? (
                  <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                ) : (
                  <CloudOff className="w-3 h-3 shrink-0" />
                )}
                <span>Pendientes: {offlineQueueCounts.total}</span>
              </button>
            )}
          </div>

          {/* Controles de Centrado de Recorrido y Maximización / Vista Completa */}
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenRegisterVisitModal && (
              <button
                type="button"
                data-testid="map-register-visit-btn"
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

        {/* BANNER PROMINENTE DE MODO HISTÓRICO (polling en vivo pausado mientras se revisa un día anterior) */}
        {isHistoricalMapMode && (
          <div
            data-testid="map-historical-mode-banner"
            className="bg-amber-500/15 dark:bg-amber-500/20 border-b border-amber-400/70 dark:border-amber-500/50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 z-20 shrink-0"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 font-black text-[11px] tracking-wide uppercase">
                <Clock className="w-3.5 h-3.5" />
                MODO HISTÓRICO · Gestión del {selectedRouteDateDmy}
              </span>
              <span className="text-xs font-medium text-slate-800 dark:text-amber-100">
                {isLoadingHistoricalMode
                  ? 'Consultando recorridos y visitas de la fecha seleccionada...'
                  : `${fleetMarkersToRender.length} usuarios en mapa · ${persistedVisits.length} visitas registradas · Polling en vivo pausado`}
              </span>
            </div>
            <button
              type="button"
              data-testid="map-return-live-today-btn"
              onClick={() => void returnToLiveTodayMode()}
              className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-700" />
              <span>Volver a En Vivo (Hoy)</span>
            </button>
          </div>
        )}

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

        {/* AVISO CLARO CUANDO EL USUARIO ENFOCADO TIENE 0 PUNTOS GPS PARA LA FECHA SELECCIONADA */}
        {selectedUserHasZeroGpsPoints && (
          <div
            data-testid="map-no-gps-user-notice"
            className="bg-slate-900/95 border-b border-amber-500/40 px-3.5 py-2 text-amber-100 flex flex-wrap items-center justify-between gap-2 text-xs z-20 shrink-0"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-semibold">
                {selectedUserKey} aún no ha activado GPS{' '}
                {selectedRouteDate === todayIsoDate ? 'hoy' : `el ${selectedRouteDate}`} — Sin puntos registrados
              </span>
            </div>
            {onResetViewAll && (
              <button
                type="button"
                onClick={onResetViewAll}
                className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
              >
                Ver flota activa
              </button>
            )}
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
              selectedAgent={effectiveSelectedAgent}
              isViewAllMode={isViewAllMode}
              allFleetTrajectories={allFleetTrajectories}
              liveTrajectoryNodes={effectiveTrajectoryNodes}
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
              onSelectFleetTrajectory={(traj, position) => {
                setInfoWindowAgentId(null);
                setInfoWindowVisit(null);
                setSelectedTrajectoryNode(null);
                setSelectedFleetTrajectoryInfo({ traj, position });
              }}
            />

            {/* Punto de INICIO de trayectoria (Verde corporativo con hora exacta Ecuador) */}
            {!isViewAllMode &&
              effectiveTrajectoryNodes.length > 0 &&
              isValidGeoCoordinate(effectiveTrajectoryNodes[0]) && (
              <AdvancedMarker
                position={{
                  lat: effectiveTrajectoryNodes[0].lat,
                  lng: effectiveTrajectoryNodes[0].lng,
                }}
                zIndex={12}
                onClick={() => inspectTrajectoryMicroNode(effectiveTrajectoryNodes[0])}
                title={`Inicio de Ruta (${effectiveTrajectoryNodes[0].timestamp})`}
              >
                <div
                  data-testid="map-route-start-marker"
                  className="px-2 py-1 rounded-lg bg-emerald-700 border-2 border-white text-white font-black text-[10px] shadow-xl flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-200" />
                  <span>INICIO</span>
                  <span className="font-mono text-emerald-100">
                    {effectiveTrajectoryNodes[0].timestamp}
                  </span>
                </div>
              </AdvancedMarker>
            )}

            {/* Punto ACTUAL / FIN de trayectoria (Azul en vivo / Rojo histórico con última hora Ecuador) */}
            {!isViewAllMode &&
              effectiveTrajectoryNodes.length >= 2 &&
              (() => {
                const lastNode = effectiveTrajectoryNodes[effectiveTrajectoryNodes.length - 1];
                if (!lastNode || !isValidGeoCoordinate(lastNode)) return null;
                const isHistoricEnd = isHistoricalMapMode || !selectedUnified.isLive;
                return (
                  <AdvancedMarker
                    position={{ lat: lastNode.lat, lng: lastNode.lng }}
                    zIndex={14}
                    onClick={() => inspectTrajectoryMicroNode(lastNode)}
                    title={`${isHistoricEnd ? 'Fin de Ruta' : 'Posición Actual'} (${lastNode.timestamp})`}
                  >
                    <div
                      data-testid="map-route-end-marker"
                      className={`px-2 py-1 rounded-lg border-2 border-white text-white font-black text-[10px] shadow-xl flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                        isHistoricEnd ? 'bg-rose-600' : 'bg-sky-600'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isHistoricEnd ? 'bg-rose-200' : 'bg-sky-200 animate-pulse'
                        }`}
                      />
                      <span>{isHistoricEnd ? 'FIN' : 'ACTUAL'}</span>
                      <span className="font-mono opacity-95">{lastNode.timestamp}</span>
                    </div>
                  </AdvancedMarker>
                );
              })()}

            {/* PUNTOS DE PASO INTERACTIVOS (MICRO-NODOS) A LO LARGO DE LA POLILÍNEA VIAL REAL */}
            {!isViewAllMode && (() => {
              const startPt = effectiveRouteHistory[0];
              const renderedPausePts: { lat: number; lng: number }[] = [];

              return trajectoryCheckpoints.map((chkNode, chkIdx) => {
                if (!isValidGeoCoordinate(chkNode)) return null;
                const isSelectedNode = selectedTrajectoryNode?.id === chkNode.id;
                if (
                  startPt &&
                  isValidGeoCoordinate(startPt) &&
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

            {/* Ventana detallada de punto / parada del recorrido */}
            {selectedTrajectoryNode && isValidGeoCoordinate(selectedTrajectoryNode) && (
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
                <div
                  data-testid="map-trajectory-node-infowindow"
                  className="text-slate-900 p-1 min-w-[245px] max-w-[300px] text-xs space-y-2 font-sans"
                >
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                    <span className="font-extrabold text-slate-950 truncate">
                      {selectedTrajectoryNode.userName}
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-slate-600 tabular-nums shrink-0">
                      {selectedTrajectoryNode.timestamp} (EC)
                    </span>
                  </div>

                  <div className="text-slate-700 leading-snug space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-900">
                        {geocodedNodeState?.nodeId === selectedTrajectoryNode.id
                          ? geocodedNodeState.street || geocodedNodeState.formattedAddress
                          : selectedTrajectoryNode.streetName}
                      </span>
                      {geocodedNodeState?.nodeId === selectedTrajectoryNode.id &&
                        geocodedNodeState.loading && (
                          <Loader2 className="w-3 h-3 animate-spin text-amber-600 shrink-0" />
                        )}
                    </div>
                    <div className="grid grid-cols-3 gap-1 pt-0.5 text-[10px] font-mono text-slate-700">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-center">
                        {selectedTrajectoryNode.speedKmh} km/h
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-center">
                        ±{Math.round(selectedTrajectoryNode.accuracy || 0)} m
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-center">
                        {(selectedTrajectoryNode.cumulativeDistanceKm ?? 0).toFixed(2)} km
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <DeviceTypeBadge
                      tipoDispositivo={selectedTrajectoryNode.deviceType ?? selectedLiveRecord?.tipoDispositivo ?? null}
                      dispositivo={selectedLiveRecord?.dispositivo ?? null}
                    />
                    <BatteryStatusBadge
                      bateria={selectedTrajectoryNode.battery}
                      cargando={selectedTrajectoryNode.isCharging ?? selectedUnified.isCharging}
                      tipoDispositivo={selectedTrajectoryNode.deviceType ?? selectedLiveRecord?.tipoDispositivo ?? null}
                      dispositivo={selectedLiveRecord?.dispositivo ?? null}
                    />
                    <NetworkStatusBadge
                      tipoRed={selectedTrajectoryNode.tipoRed ?? selectedUnified.networkType}
                      detalleRed={selectedTrajectoryNode.detalleRed ?? selectedUnified.networkDetail}
                    />
                  </div>

                  {selectedTrajectoryNode.isClientStop &&
                    (selectedTrajectoryNode.stoppedMinutes || 0) >= 5 && (
                      <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-1.5 rounded-lg font-semibold">
                        Parada en cliente ({selectedTrajectoryNode.matchedVisitName || 'Visita'}):{' '}
                        {selectedTrajectoryNode.stoppedMinutes} min
                      </p>
                    )}

                  {selectedTrajectoryNode.isUnregisteredStop &&
                    (selectedTrajectoryNode.stoppedMinutes || 0) >= 5 && (
                      <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 px-2 py-1.5 rounded-lg font-semibold">
                        Parada no registrada: {selectedTrajectoryNode.stoppedMinutes} min
                      </p>
                    )}
                </div>
              </InfoWindow>
            )}

            {/* MARCADORES NUMERADOS CRONOLÓGICAMENTE DE CADA VISITA (1, 2, 3...) — solo en enfoque de usuario */}
            {(!isViewAllMode && Array.isArray(selectedAgent.visits) ? selectedAgent.visits : []).map((visit, idx) => {
              if (!isValidGeoCoordinate(visit)) return null;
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
            {(Array.isArray(activeAlerts) ? activeAlerts : [])
              .filter((a) => !a.resolved && isValidGeoCoordinate(a))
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
            {isPlayingRoute && currentPlaybackStep && isValidGeoCoordinate(currentPlaybackStep) && (
              <AdvancedMarker
                position={{ lat: currentPlaybackStep.lat, lng: currentPlaybackStep.lng }}
                title={`Reproduciendo recorrido: ${selectedAgent.user.name}`}
              >
                <div className="flex flex-col items-center">
                  <div className="px-2.5 py-1 rounded-full bg-amber-500 text-slate-950 font-black text-[10px] border-2 border-white shadow-2xl flex items-center gap-1.5 whitespace-nowrap">
                    <span>▶️ {(selectedAgent.user?.name || 'Ejecutivo').split(' ')[0]}</span>
                    {currentPlaybackStep.timestamp && (
                      <span className="font-mono">{currentPlaybackStep.timestamp}</span>
                    )}
                    {typeof currentPlaybackStep.speedKmh === 'number' && (
                      <span className="font-mono">{currentPlaybackStep.speedKmh} km/h</span>
                    )}
                    <span className="font-mono">
                      ({playbackStepIndex + 1}/{playbackPathSteps.length})
                    </span>
                  </div>
                  <div className="w-4 h-4 rounded-full bg-[#FF6D00] border-2 border-white shadow-xl mt-0.5 animate-ping" />
                </div>
              </AdvancedMarker>
            )}

            {/* Marcadores simultáneos multi-usuario en tiempo real (color por rol, iniciales, pulso verde si segundosDesdeReporte <= 180) */}
            {fleetMarkersToRender.map((item) => {
              const isFocused = !isViewAllMode && item.userKey === selectedUserKey;
              const isLiveOnline = item.unified.isLive;
              const isPulsingLive = item.unified.isPulsingLive;
              const shortDevice = formatShortDeviceKind(
                item.liveRecord?.tipoDispositivo,
                item.liveRecord?.dispositivo
              );
              const roleBadgeColor =
                item.nivelJerarquico >= 4
                  ? 'bg-amber-500 text-slate-950'
                  : item.nivelJerarquico === 3
                  ? 'bg-indigo-600 text-white'
                  : item.nivelJerarquico === 2
                  ? 'bg-sky-600 text-white'
                  : 'bg-emerald-600 text-white';
              const initials = item.name
                .split(' ')
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase() || item.userKey.slice(0, 2);

              return (
                <AdvancedMarker
                  key={item.userKey}
                  position={item.position}
                  zIndex={isFocused ? 40 : isPulsingLive ? 30 : isLiveOnline ? 24 : 16}
                  onClick={() => {
                    if (onSelectAgent) onSelectAgent(item.agentId);
                    setInfoWindowVisit(null);
                    setInfoWindowAgentId(item.userKey);
                  }}
                  title={`${item.name} · ${item.roleLabel} (${item.unified.speedKmh} km/h · ${item.unified.batteryLabel} · ${shortDevice} · ${item.unified.reportAgeLabel})`}
                >
                  <div
                    data-testid={`map-live-marker-${item.userKey}`}
                    className="relative flex flex-col items-center cursor-pointer transition-all duration-500 ease-out"
                  >
                    {isFocused && isLiveOnline && (
                      <span className="mb-1 px-2 py-0.5 rounded-full bg-emerald-950/95 border border-emerald-400 text-[9px] font-extrabold text-emerald-300 flex items-center gap-1 shadow-lg whitespace-nowrap">
                        <span
                          className={`w-1.5 h-1.5 rounded-full bg-emerald-400 ${
                            isPulsingLive ? 'animate-ping' : ''
                          }`}
                        />
                        <span>{item.unified.statusLabel} • {liveHeadingDeg}°</span>
                      </span>
                    )}
                    <div className="relative">
                      {isPulsingLive && (
                        <span className="absolute -inset-1 rounded-full bg-emerald-400/45 animate-ping pointer-events-none" />
                      )}
                      <div
                        className={`relative rounded-full overflow-hidden border-2 shadow-2xl ${
                          isFocused
                            ? 'w-11 h-11 border-amber-400 ring-4 ring-emerald-500/40'
                            : isPulsingLive
                            ? 'w-10 h-10 border-emerald-400 ring-2 ring-emerald-500/45'
                            : isLiveOnline
                            ? 'w-10 h-10 border-sky-400 ring-2 ring-sky-500/30'
                            : 'w-9 h-9 border-slate-300 opacity-85'
                        }`}
                      >
                        {item.avatar ? (
                          <img
                            src={item.avatar}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div
                            className={`w-full h-full ${roleBadgeColor} font-extrabold text-xs flex items-center justify-center`}
                          >
                            {initials}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="mt-0.5 px-2 py-0.5 rounded-md bg-slate-950/92 border border-amber-500/50 text-[10px] leading-tight text-center shadow whitespace-nowrap">
                      <div className="font-bold text-amber-300 flex items-center justify-center gap-1">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isPulsingLive
                              ? 'bg-emerald-400 animate-pulse'
                              : isLiveOnline
                              ? 'bg-sky-400'
                              : 'bg-slate-400'
                          }`}
                        />
                        <span>{item.name.split(' ').slice(0, 2).join(' ')}</span>
                        <span className="text-[9px] text-slate-300 font-semibold">· {shortDevice}</span>
                      </div>
                      <div className="text-[9px] font-mono text-slate-200 flex items-center justify-center gap-1">
                        <span>
                          {item.unified.speedKmh} km/h · {item.unified.reportAgeLabel}
                        </span>
                        <span
                          className={`font-bold ${
                            item.unified.battery === null
                              ? 'text-slate-400'
                              : item.unified.battery <= 20
                              ? 'text-red-400'
                              : item.unified.battery <= 50
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                          }`}
                        >
                          · {item.unified.batteryLabel}
                        </span>
                      </div>
                    </div>
                  </div>
                </AdvancedMarker>
              );
            })}

            {/* Ventana rápida (InfoWindow) del usuario/ejecutivo en el mapa alimentada por `liveFleetByUser` */}
            {infoWindowAgentId && (() => {
              const targetKey = normalizeFleetUserKey(infoWindowAgentId);
              const targetItem = fleetMarkersToRender.find((m) => m.userKey === targetKey);
              if (!targetItem || !isValidGeoCoordinate(targetItem.position)) return null;
              const liveMatch = targetItem.liveRecord;

              return (
                <InfoWindow
                  position={targetItem.position}
                  onCloseClick={() => setInfoWindowAgentId(null)}
                >
                  <div
                    data-testid="map-agent-infowindow"
                    className="text-slate-900 p-1 min-w-[235px] max-w-[290px] text-xs space-y-2 font-sans"
                  >
                    <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-200">
                      <div className="min-w-0">
                        <div className="font-extrabold text-slate-950 text-sm leading-tight truncate">
                          {targetItem.name}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {targetItem.roleLabel} · {targetItem.zona} · {targetItem.unified.statusLabel}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                        {targetItem.unified.speedKmh} km/h
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <DeviceTypeBadge
                        tipoDispositivo={liveMatch?.tipoDispositivo ?? null}
                        dispositivo={liveMatch?.dispositivo ?? null}
                      />
                      <BatteryStatusBadge
                        bateria={targetItem.unified.battery}
                        cargando={targetItem.unified.isCharging}
                        tipoDispositivo={liveMatch?.tipoDispositivo ?? null}
                        dispositivo={liveMatch?.dispositivo ?? null}
                      />
                      <NetworkStatusBadge
                        tipoRed={targetItem.unified.networkType}
                        detalleRed={targetItem.unified.networkDetail}
                      />
                    </div>

                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                      <span>GPS: {targetItem.unified.reportAgeLabel}</span>
                      <span>
                        {targetItem.position.lat.toFixed(4)}, {targetItem.position.lng.toFixed(4)}
                      </span>
                    </div>
                  </div>
                </InfoWindow>
              );
            })()}

            {/* Ventana resumen al tocar una trayectoria en modo "Ver todas las trayectorias hoy" */}
            {selectedFleetTrajectoryInfo &&
              isValidGeoCoordinate(selectedFleetTrajectoryInfo.position) && (
                <InfoWindow
                  position={selectedFleetTrajectoryInfo.position}
                  onCloseClick={() => setSelectedFleetTrajectoryInfo(null)}
                >
                  <div
                    data-testid="fleet-trajectory-summary-infowindow"
                    className="text-slate-900 p-1 min-w-[245px] max-w-[295px] text-xs space-y-2 font-sans"
                  >
                    <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-200">
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: selectedFleetTrajectoryInfo.traj.color }}
                        />
                        <span className="font-extrabold text-slate-950 text-sm truncate">
                          {selectedFleetTrajectoryInfo.traj.name}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 shrink-0">
                        {selectedFleetTrajectoryInfo.traj.totalKm} km
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1 text-[10px] font-mono text-slate-700">
                      <span className="px-1.5 py-1 rounded bg-slate-100 text-center">
                        {selectedFleetTrajectoryInfo.traj.pointsCount} pts GPS
                      </span>
                      <span className="px-1.5 py-1 rounded bg-slate-100 text-center">
                        {selectedFleetTrajectoryInfo.traj.visitsCount} visitas
                      </span>
                      <span className="px-1.5 py-1 rounded bg-slate-100 text-center">
                        {selectedFleetTrajectoryInfo.traj.lastSpeedKmh ?? 0} km/h
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <NetworkStatusBadge
                        tipoRed={selectedFleetTrajectoryInfo.traj.lastNetworkType}
                        detalleRed={selectedFleetTrajectoryInfo.traj.lastNetworkDetail}
                      />
                      <BatteryStatusBadge
                        bateria={selectedFleetTrajectoryInfo.traj.lastBattery ?? null}
                        cargando={selectedFleetTrajectoryInfo.traj.lastIsCharging ?? null}
                        tipoDispositivo={selectedFleetTrajectoryInfo.traj.lastDeviceType ?? null}
                        dispositivo={selectedFleetTrajectoryInfo.traj.lastDeviceModel ?? null}
                      />
                    </div>

                    {onSelectAgent && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAgent(selectedFleetTrajectoryInfo.traj.agentId);
                          setSelectedFleetTrajectoryInfo(null);
                        }}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-[11px] cursor-pointer"
                      >
                        Enfocar recorrido de {selectedFleetTrajectoryInfo.traj.name.split(' ')[0]}
                      </button>
                    )}
                  </div>
                </InfoWindow>
              )}

            {/* Ventana rápida al tocar un pin numerado de visita en el mapa */}
            {infoWindowVisit && isValidGeoCoordinate(infoWindowVisit.visit) && (() => {
              const dbMeta = (infoWindowVisit.visit as any).dbVisitMeta as
                | PersistedVisitRecord
                | undefined;
              const photoSrc = dbMeta?.fotoBase64 || infoWindowVisit.visit.evidenceUrl || null;
              const observationsText =
                dbMeta?.observaciones ||
                infoWindowVisit.visit.visita?.comentario ||
                infoWindowVisit.visit.notes ||
                '';

              return (
                <InfoWindow
                  position={{
                    lat: infoWindowVisit.visit.lat,
                    lng: infoWindowVisit.visit.lng,
                  }}
                  onCloseClick={() => setInfoWindowVisit(null)}
                >
                  <div
                    data-testid="map-visit-pin-infowindow"
                    className="text-slate-900 p-1 min-w-[245px] max-w-[300px] text-xs space-y-2 font-sans"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-bold text-slate-800">
                        Visita #{infoWindowVisit.seqNumber} de {selectedAgent.visits.length}
                      </span>
                      <span className="tabular-nums font-mono">
                        {infoWindowVisit.visit.actualArrivalTime ||
                          infoWindowVisit.visit.scheduledTime}{' '}
                        · {dbMeta?.duracionMinutos ?? infoWindowVisit.visit.durationMinutes ?? 15} min
                      </span>
                    </div>

                    <div>
                      <p className="font-bold text-slate-950 text-sm leading-snug">
                        {infoWindowVisit.visit.name}
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                        {infoWindowVisit.visit.reverseGeocodedAddress ||
                          infoWindowVisit.visit.address}
                      </p>
                    </div>

                    {/* Estado de Geocerca y Sincronización */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {dbMeta?.distanciaMetros !== null && dbMeta?.distanciaMetros !== undefined ? (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            dbMeta.dentroGeocerca
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {dbMeta.distanciaMetros}m ·{' '}
                          {dbMeta.dentroGeocerca ? 'Dentro de geocerca' : 'Fuera de rango'}
                        </span>
                      ) : null}
                      {dbMeta?.syncStatus === 'PENDING_SYNC' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-900">
                          Guardado local · Pendiente de sincronizar
                        </span>
                      )}
                    </div>

                    <div className="pt-1.5 border-t border-slate-100 text-[11px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          {dbMeta?.tipoVisita || formatVisitActivitiesLabel(infoWindowVisit.visit)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                          {dbMeta?.resultado || infoWindowVisit.visit.operationStatus || 'Visitado'}
                        </span>
                      </div>
                      {infoWindowVisit.visit.venta && (
                        <div className="text-emerald-700 font-semibold tabular-nums">
                          Venta: $
                          {infoWindowVisit.visit.venta.monto.toLocaleString('es-EC', {
                            minimumFractionDigits: 2,
                          })}
                        </div>
                      )}
                      {infoWindowVisit.visit.cobranza && (
                        <div className="text-purple-700 font-semibold tabular-nums">
                          Cobranza: $
                          {infoWindowVisit.visit.cobranza.montoCobrado.toLocaleString('es-EC', {
                            minimumFractionDigits: 2,
                          })}
                        </div>
                      )}
                      {observationsText && (
                        <div className="text-slate-600 line-clamp-3">
                          &ldquo;{observationsText}&rdquo;
                        </div>
                      )}
                      {photoSrc && (
                        <img
                          src={photoSrc}
                          alt={`Evidencia ${infoWindowVisit.visit.name}`}
                          className="w-full h-24 object-cover rounded-lg border border-slate-200 mt-1"
                        />
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setDetailModalVisit(infoWindowVisit);
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Ver detalle completo</span>
                    </button>
                  </div>
                </InfoWindow>
              );
            })()}
          </GoogleMapEngine>

          {/* LEYENDA FLOTANTE DE TODAS LAS TRAYECTORIAS DEL DÍA (SUPER ADMIN) */}
          {showAllFleetTrajectories && canViewAllFleetTrajectories && (
            <div
              data-testid="all-trajectories-legend"
              className="absolute top-3 left-3 z-20 max-w-[260px] max-h-[220px] overflow-y-auto bg-[#0F172A]/95 backdrop-blur-md px-3 py-2 rounded-xl border border-indigo-400/50 text-[11px] text-slate-100 shadow-2xl space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-700/80">
                <span className="font-extrabold text-indigo-300 flex items-center gap-1.5">
                  <Route className="w-3.5 h-3.5" />
                  <span>Trayectorias ({selectedRouteDate})</span>
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {allFleetTrajectories.length} rutas
                </span>
              </div>
              {allFleetTrajectories.length === 0 ? (
                <p className="text-[10px] text-slate-400 py-1">
                  {isLoadingRouteHistory
                    ? 'Cargando recorridos de toda la flota...'
                    : 'Sin trayectorias con 2+ puntos GPS para esta fecha.'}
                </p>
              ) : (
                <div className="space-y-1">
                  {allFleetTrajectories.map((traj) => (
                    <button
                      key={traj.userKey}
                      type="button"
                      onClick={() => {
                        if (onSelectAgent) onSelectAgent(traj.agentId);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-800/80 text-left transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-3 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: traj.color }}
                        />
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            traj.isPulsingLive
                              ? 'bg-emerald-400 animate-pulse'
                              : traj.isLive
                              ? 'bg-sky-400'
                              : 'bg-slate-500'
                          }`}
                        />
                        <span className="truncate font-semibold text-slate-100">
                          {traj.name.split(' ').slice(0, 2).join(' ')}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-300 shrink-0">
                        {traj.totalKm} km
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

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
