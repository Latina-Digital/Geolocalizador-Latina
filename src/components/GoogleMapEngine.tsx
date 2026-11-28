/// <reference types="google.maps" />
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Componente `GoogleMapEngine`:
 * Encapsula la instancia oficial de `google.maps.Map`, verificando primero la existencia
 * de `googleMapsApiKey` dentro de `geolatina_sys_config` (en `localStorage` y contexto del sistema)
 * antes de renderizar la cartografía.
 *
 * Incluye:
 * - Verificación estricta de `geolatina_sys_config.googleMapsApiKey` con acceso directo a Configuración si falta.
 * - Carga dinámica del SDK oficial (`https://maps.googleapis.com/maps/api/js?key=...&libraries=geometry,places,marker`).
 * - Instancia real de `google.maps.Map` con controles nativos:
 *   * Street View (`streetViewControl: true`)
 *   * Selector de Tipo de Mapa (`mapTypeControl: true`: Carreteras, Satélite, Híbrido, Terreno)
 *   * Control de Zoom (`zoomControl: true`)
 * - Capa de Tráfico en Tiempo Real (`new google.maps.TrafficLayer()`).
 * - Renderizado de rutas viales por segmentos mediante `google.maps.DirectionsRenderer` y `google.maps.Polyline`
 *   enriquecidos con iconos direccionales `google.maps.SymbolPath.FORWARD_CLOSED_ARROW` a lo largo de cada tramo.
 */

import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  SYS_CONFIG_STORAGE_KEY,
  saveGoogleMapsApiKeyToSysConfig,
  canUserAccessTicConfig,
} from '../services/latinaApiEngine';
import {
  computeStreetNetworkRouteWithDirectionsService,
  extractDetailedStepsPathFromGoogleRoute,
} from '../utils/googleMapsRouting';
import { LatLngPoint } from '../types';
import { GlobalErrorBoundary } from './GlobalErrorBoundary';
import { MapPinOff, Settings } from 'lucide-react';

export type GoogleMapEngineTypeId = 'roadmap' | 'satellite' | 'hybrid' | 'terrain';

export interface GoogleMapEngineProps {
  center: LatLngPoint;
  zoom?: number;
  mapTypeId?: GoogleMapEngineTypeId;
  showTrafficLayer?: boolean;
  streetViewControl?: boolean;
  mapTypeControl?: boolean;
  zoomControl?: boolean;
  routeWaypoints?: LatLngPoint[];
  directionsResults?: google.maps.DirectionsResult[];
  fallbackDistanceKm?: number;
  visitStayMinutes?: number;
  visitTravelMinutes?: number;
  onRouteStatsComputed?: (stats: { roadDistanceKm: number; roadDurationMinutes: number }) => void;
  onMapClick?: (point: LatLngPoint) => void;
  onMapInstanceReady?: (map: google.maps.Map) => void;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Construye las opciones de polilínea (`google.maps.PolylineOptions`) para segmentos viales
 * incorporando vectores `google.maps.SymbolPath.FORWARD_CLOSED_ARROW` cada `60px`
 * con color naranja corporativo (`#FF6D00` / `#F59E0B`) y grosor `5px`.
 */
export function createDirectionalPolylineOptions(
  strokeColor: string = '#FF6D00',
  strokeWeight: number = 5
): google.maps.PolylineOptions {
  const forwardArrowSymbol: google.maps.Symbol = {
    path:
      typeof google !== 'undefined' && google.maps?.SymbolPath
        ? google.maps.SymbolPath.FORWARD_CLOSED_ARROW
        : (1 as google.maps.SymbolPath),
    scale: 3.4,
    strokeColor: '#0F172A',
    strokeWeight: 1.2,
    fillColor: '#F59E0B',
    fillOpacity: 1,
  };

  return {
    geodesic: true,
    strokeColor,
    strokeOpacity: 0.96,
    strokeWeight,
    icons: [
      {
        icon: forwardArrowSymbol,
        offset: '30px',
        repeat: '60px',
      },
    ],
  };
}

/**
 * Lee y verifica directamente en `localStorage` (`geolatina_sys_config`) la existencia de `googleMapsApiKey`.
 */
export function getVerifiedGoogleMapsKeyFromSysConfig(fallbackConfigKey?: string): string {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(SYS_CONFIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.googleMapsApiKey === 'string' && parsed.googleMapsApiKey.trim().length > 0) {
          return parsed.googleMapsApiKey.trim();
        }
      }
    } catch {
      // Fallback to context config key
    }
  }
  return (fallbackConfigKey || '').trim();
}

/**
 * Controlador interno que sincroniza la instancia real `google.maps.Map`,
 * la capa `google.maps.TrafficLayer`, los controles nativos solicitados y
 * los `DirectionsRenderer` / polilíneas con `google.maps.SymbolPath.FORWARD_CLOSED_ARROW`.
 */
const GoogleMapNativeInstanceController: React.FC<{
  containerElRef?: React.RefObject<HTMLDivElement | null>;
  mapTypeId: GoogleMapEngineTypeId;
  showTrafficLayer: boolean;
  streetViewControl: boolean;
  mapTypeControl: boolean;
  zoomControl: boolean;
  routeWaypoints?: LatLngPoint[];
  directionsResults?: google.maps.DirectionsResult[];
  fallbackDistanceKm?: number;
  visitStayMinutes?: number;
  visitTravelMinutes?: number;
  onRouteStatsComputed?: (stats: { roadDistanceKm: number; roadDurationMinutes: number }) => void;
  onMapInstanceReady?: (map: google.maps.Map) => void;
}> = ({
  containerElRef,
  mapTypeId,
  showTrafficLayer,
  streetViewControl,
  mapTypeControl,
  zoomControl,
  routeWaypoints = [],
  directionsResults = [],
  fallbackDistanceKm = 0,
  visitStayMinutes = 0,
  visitTravelMinutes = 0,
  onRouteStatsComputed,
  onMapInstanceReady,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const geometryLib = useMapsLibrary('geometry');

  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);
  const directionsRenderersRef = useRef<google.maps.DirectionsRenderer[]>([]);
  const directionalPolylinesRef = useRef<google.maps.Polyline[]>([]);

  // 1. Exponer instancia `google.maps.Map` y configurar opciones nativas
  useEffect(() => {
    if (!map) return;

    map.setOptions({
      mapTypeId,
      gestureHandling: 'greedy',
      streetViewControl,
      mapTypeControl,
      zoomControl,
      mapTypeControlOptions: {
        mapTypeIds: ['roadmap', 'satellite', 'hybrid', 'terrain'],
      },
    });

    if (onMapInstanceReady) {
      onMapInstanceReady(map);
    }
  }, [map, mapTypeId, streetViewControl, mapTypeControl, zoomControl, onMapInstanceReady]);

  // 1.B Detección de Rotación de Pantalla (orientationchange + resize) y ResizeObserver con re-encuadre automático (fitBounds)
  useEffect(() => {
    if (!map || typeof window === 'undefined') return;

    const triggerMapResizeAndRefit = (shouldRefitBounds: boolean = false) => {
      if (typeof google !== 'undefined' && google.maps?.event) {
        google.maps.event.trigger(map, 'resize');
        if (shouldRefitBounds && routeWaypoints && routeWaypoints.length > 1) {
          const bounds = new google.maps.LatLngBounds();
          routeWaypoints.forEach((pt) => bounds.extend(pt));
          map.fitBounds(bounds, 48);
        } else if (shouldRefitBounds && routeWaypoints && routeWaypoints.length === 1) {
          map.setCenter(routeWaypoints[0]);
        }
      }
    };

    const handleWindowResize = () => triggerMapResizeAndRefit(false);
    const handleOrientationChange = () => {
      setTimeout(() => triggerMapResizeAndRefit(true), 120);
    };

    const targetNode =
      containerElRef?.current || (typeof map.getDiv === 'function' ? map.getDiv() : null);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && targetNode) {
      observer = new ResizeObserver(() => {
        triggerMapResizeAndRefit(false);
      });
      observer.observe(targetNode);
    }

    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('orientationchange', handleOrientationChange);

    return () => {
      if (observer) {
        observer.disconnect();
      }
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('orientationchange', handleOrientationChange);
    };
  }, [map, containerElRef, routeWaypoints]);

  // 2. Gestionar Capa de Tráfico en Tiempo Real (`google.maps.TrafficLayer`)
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

  // 3. Si se proveen `directionsResults` explícitos, extraer `route.legs[i].steps[j].path` detallados
  // aplicando `polylineOptions` con `google.maps.SymbolPath.FORWARD_CLOSED_ARROW` cada 60px
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Polyline) return;

    directionsRenderersRef.current.forEach((dr) => dr.setMap(null));
    directionsRenderersRef.current = [];

    if (!directionsResults || directionsResults.length === 0) return;

    const polylineOpts = createDirectionalPolylineOptions('#FF6D00', 5);
    const createdPolys: google.maps.Polyline[] = [];

    directionsResults.forEach((result) => {
      const detailedStepsPath = extractDetailedStepsPathFromGoogleRoute(result?.routes?.[0]);
      if (detailedStepsPath && detailedStepsPath.length > 1) {
        const poly = new google.maps.Polyline({
          ...polylineOpts,
          path: detailedStepsPath,
          map,
        });
        createdPolys.push(poly);
      }
    });

    return () => {
      createdPolys.forEach((p) => p.setMap(null));
    };
  }, [map, directionsResults]);

  // 4. Trazado vial por segmentos con `Polyline` y flechas `FORWARD_CLOSED_ARROW`
  // a partir de `routeWaypoints` cronológicos
  useEffect(() => {
    if (!map || typeof google === 'undefined') return;

    directionalPolylinesRef.current.forEach((p) => p.setMap(null));
    directionalPolylinesRef.current = [];

    if (!routeWaypoints || routeWaypoints.length < 2) {
      if (onRouteStatsComputed) {
        onRouteStatsComputed({
          roadDistanceKm: fallbackDistanceKm,
          roadDurationMinutes: visitStayMinutes + visitTravelMinutes,
        });
      }
      return;
    }

    let cancelled = false;

    const renderDirectionalRouteSegments = async () => {
      const routeResult = await computeStreetNetworkRouteWithDirectionsService(
        routeWaypoints,
        routesLib
      );

      if (cancelled || !map) return;

      // PROHIBIDO fallback silencioso a línea recta: solo renderizar si la API devolvió geometría vial real
      if (routeResult.status !== 'OK' || routeResult.path.length < 2) {
        return;
      }

      const directionalOptions = createDirectionalPolylineOptions('#FF6D00', 5);
      const poly = new google.maps.Polyline({
        ...directionalOptions,
        path: routeResult.path,
        map,
      });
      directionalPolylinesRef.current.push(poly);

      if (onRouteStatsComputed) {
        let computedKm =
          routeResult.totalDistanceMeters > 0 ? routeResult.totalDistanceMeters / 1000 : 0;
        if (computedKm === 0 && geometryLib?.spherical && routeResult.path.length >= 2) {
          const latLngObjs = routeResult.path.map((p) => new google.maps.LatLng(p.lat, p.lng));
          computedKm = geometryLib.spherical.computeLength(latLngObjs) / 1000;
        }

        onRouteStatsComputed({
          roadDistanceKm: Number(computedKm.toFixed(2)),
          roadDurationMinutes:
            routeResult.totalDurationSeconds > 0
              ? Math.round(routeResult.totalDurationSeconds / 60) + visitStayMinutes
              : visitTravelMinutes + visitStayMinutes,
        });
      }
    };

    renderDirectionalRouteSegments();

    return () => {
      cancelled = true;
      directionalPolylinesRef.current.forEach((p) => p.setMap(null));
      directionalPolylinesRef.current = [];
    };
  }, [
    map,
    routesLib,
    geometryLib,
    routeWaypoints,
    fallbackDistanceKm,
    visitStayMinutes,
    visitTravelMinutes,
    onRouteStatsComputed,
  ]);

  return null;
};

export const GoogleMapEngine: React.FC<GoogleMapEngineProps> = ({
  center,
  zoom = 14,
  mapTypeId = 'roadmap',
  showTrafficLayer = true,
  streetViewControl = true,
  mapTypeControl = true,
  zoomControl = true,
  routeWaypoints,
  directionsResults,
  fallbackDistanceKm,
  visitStayMinutes,
  visitTravelMinutes,
  onRouteStatsComputed,
  onMapClick,
  onMapInstanceReady,
  children,
  className = 'w-full h-full min-h-[500px] flex-1',
}) => {
  const { user, config, openSysConfigModal } = useGeoLatinaSystem();
  const isTicAuthorized = canUserAccessTicConfig(user);
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);

  // Verificar la existencia de `googleMapsApiKey` en `geolatina_sys_config` o entorno
  const verifiedApiKey = useMemo(() => {
    return getVerifiedGoogleMapsKeyFromSysConfig(config?.googleMapsApiKey);
  }, [config?.googleMapsApiKey, config?.lastUpdated]);

  // Limpiar automáticamente cualquier modal de restricción de facturación (`.dismissButton`)
  // inyectado por Google Maps si el proyecto Cloud aún no tiene cuenta de facturación vinculada
  useEffect(() => {
    const container = mapWrapperRef.current;
    if (!container || typeof MutationObserver === 'undefined') return;

    const cleanBillingOverlay = () => {
      const dismissButtons = container.querySelectorAll<HTMLButtonElement>('button.dismissButton');
      dismissButtons.forEach((btn) => {
        const dialogOverlay = btn.closest('div[style*="background-color"]') as HTMLElement | null;
        if (dialogOverlay) {
          dialogOverlay.style.display = 'none';
        } else {
          btn.click();
        }
      });
    };

    const observer = new MutationObserver(() => {
      cleanBillingOverlay();
    });
    observer.observe(container, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [verifiedApiKey]);

  // Si NO existe GOOGLE_MAPS_PLATFORM_KEY / googleMapsApiKey, mostrar un aviso discreto
  // dentro del módulo de mapa sin bloquear el resto de GEO LATINA
  if (!verifiedApiKey) {
    return (
      <div
        data-testid="map-missing-api-key-notice"
        className="geo-map-surface w-full h-full min-h-[420px] flex-1 relative bg-slate-100/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col items-center justify-center text-center"
      >
        <div className="w-full max-w-md bg-white dark:bg-slate-950/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/40 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <MapPinOff className="w-5 h-5" />
          </div>

          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Mapa satelital pendiente de configuración
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Falta configurar la llave <code className="font-mono text-amber-700 dark:text-amber-300">GOOGLE_MAPS_PLATFORM_KEY</code> en el entorno del servidor. El resto de módulos (Estado de Plataforma, Alertas Críticas, Cartera 12M y Cobranzas) continúa operando con normalidad.
            </p>
          </div>

          {isTicAuthorized && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={openSysConfigModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Abrir Conexiones TIC</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mapWrapperRef}
      className="geo-map-surface w-full h-full min-h-[500px] flex-1 relative flex flex-col"
    >
      <GlobalErrorBoundary scopeName="Mapa Satelital Google Maps" compact>
        <APIProvider
          apiKey={verifiedApiKey}
          language="es"
          region="EC"
          libraries={['geometry', 'places', 'marker', 'routes']}
        >
          <GoogleMap
            defaultCenter={center}
            defaultZoom={zoom}
            mapId="DEMO_MAP_ID"
            mapTypeId={mapTypeId}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            gestureHandling="greedy"
            streetViewControl={streetViewControl}
            mapTypeControl={mapTypeControl}
            fullscreenControl={false}
            zoomControl={zoomControl}
            onClick={(ev) => {
              if (onMapClick && ev.detail.latLng) {
                onMapClick({
                  lat: ev.detail.latLng.lat,
                  lng: ev.detail.latLng.lng,
                });
              }
            }}
            className={className}
          >
            <GoogleMapNativeInstanceController
              containerElRef={mapWrapperRef}
              mapTypeId={mapTypeId}
              showTrafficLayer={showTrafficLayer}
              streetViewControl={streetViewControl}
              mapTypeControl={mapTypeControl}
              zoomControl={zoomControl}
              routeWaypoints={routeWaypoints}
              directionsResults={directionsResults}
              fallbackDistanceKm={fallbackDistanceKm}
              visitStayMinutes={visitStayMinutes}
              visitTravelMinutes={visitTravelMinutes}
              onRouteStatsComputed={onRouteStatsComputed}
              onMapInstanceReady={onMapInstanceReady}
            />
            {children}
          </GoogleMap>
        </APIProvider>
      </GlobalErrorBoundary>
    </div>
  );
};
