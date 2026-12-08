/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  User, 
  AgentRealTimeState, 
  SuspiciousAlert, 
  DailyReportSummary, 
  ClientVisit,
  RoutePoint,
  AlertType,
  ActivityType,
  PaymentMethod
} from './types';
import { 
  INITIAL_USERS, 
  INITIAL_AGENTS_STATE, 
  INITIAL_ALERTS, 
  INITIAL_DAILY_REPORTS,
  INITIAL_GEOFENCES
} from './data/mockData';
import { checkForAnomalies, calculateDistanceKm, hasShiftExceeded9Hours } from './utils/geoCalculations';
import { generateDailyPDFReport } from './services/pdfReportGenerator';

import { UnifiedTopbar } from './components/UnifiedTopbar';
import { AdminSupervisorDashboard } from './components/AdminSupervisorDashboard';
import { AgentMobileView } from './components/AgentMobileView';
import { LoginModal } from './components/LoginModal';
import { ReportsModal } from './components/ReportsModal';
import { AlertsDrawer } from './components/AlertsDrawer';
import { CorporateLoginGate } from './components/CorporateLoginGate';
import { SystemConfigModal } from './components/SystemConfigModal';
import { AuditHistoryModal } from './components/AuditHistoryModal';
import { GpsAntiFraudModal } from './components/GpsAntiFraudModal';
import { AdminUiBuilderModal } from './components/AdminUiBuilderModal';
import { NativePdfReportModal, NativeReportMode } from './components/NativePdfReportModal';
import { ProductionVisitRegistrationModal } from './components/ProductionVisitRegistrationModal';
import { HierarchyCascadeBar } from './components/HierarchyCascadeBar';
import { CommercialPortfolioAnalysisView } from './components/CommercialPortfolioAnalysisView';
import { ReceivablesCollectionsView } from './components/ReceivablesCollectionsView';
import { ImpersonationStatusBar } from './components/ImpersonationStatusBar';
import { RolePermissionsConfigDrawer } from './components/RolePermissionsConfigDrawer';
import { VitalControlHubBar } from './components/VitalControlHubBar';
import { ExecutiveSummaryModal } from './components/ExecutiveSummaryModal';
import { PlatformStatusModal } from './components/PlatformStatusModal';
import { CriticalAlertsModal } from './components/CriticalAlertsModal';
import { computeExecutiveSummaryData } from './services/executiveSummaryEngine';
import {
  buildUnifiedCriticalAlerts,
  computePlatformStatusData,
} from './services/platformAndAlertsEngine';
import {
  RouteActivityUpdatePayload,
  formatVisitActivitiesLabel,
} from './services/routeActivityEngine';
import {
  sanitizeStoredAgents,
  sanitizeStoredAlerts,
  sanitizeStoredGeofences,
  sanitizeStoredUser,
} from './services/storageSanitizer';
import {
  VitalHubCardActionType,
  computeVitalHubCards,
} from './services/vitalControlHubEngine';
import { GeoLatinaSystemProvider, useGeoLatinaSystem } from './context/GeoLatinaSystemContext';
import {
  CascadeFilterState,
  ClientPortfolioRecord,
  CollectionFollowUpEntry,
  ERP_PORTFOLIO_STORAGE_KEY,
  ProductOpportunityRecommendation,
  ReceivableInvoiceRecord,
  RegisterInvoiceFollowUpParams,
  applyInvoiceFollowUpToCollection,
  filterInvoicesByCascade,
  filterPortfolioByCascade,
  loadClientPortfolioFromCache,
  loadCommittedOpportunitiesFromCache,
  loadReceivableInvoicesFromCache,
  resolveEffectiveCascadeFilter,
  saveCommittedOpportunitiesToCache,
  saveReceivableInvoicesToCache,
  syncCommercialEventToLatinaWebApi,
} from './services/commercialIntelligenceEngine';
import { CustomGeofence } from './types';
import { ShieldAlert } from 'lucide-react';

function safeStorageGet(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or iframe SecurityError
  }
}

export default function App() {
  return (
    <GeoLatinaSystemProvider>
      <GeoLatinaApplicationCore />
      <SystemConfigModal />
      <AdminUiBuilderModal />
      <RolePermissionsConfigDrawer />
    </GeoLatinaSystemProvider>
  );
}

function GeoLatinaApplicationCore() {
  const {
    user: latinaSession,
    activeProfileId,
    activeProfileLabel,
    activeImpersonation,
    activePermissions,
    config: latinaConfig,
    uiConfig,
    auditLogs,
    gpsFraudAlerts,
    apiSemaphore,
    lastPingResult,
    isAuditHistoryOpen,
    openAuditHistoryModal,
    closeAuditHistoryModal,
    openGpsFraudDrawer,
    acknowledgeGpsFraudAlert,
    openSysConfigModal,
    openUiBuilderModal,
    recordAuditAction,
    evaluateAndRecordGpsSample,
    switchActiveCorporateRole,
  } = useGeoLatinaSystem();

  // Dual Theme (Light Default + Quick Dark Mode Toggle persisted in localStorage)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = safeStorageGet('geolatina_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    safeStorageSet('geolatina_theme', theme);
  }, [theme]);

  // Google Maps Platform Demo Key Quota Exceeded state
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Current user state (Default to Director General for full power, with easy 1-click switch)
  const [currentUser, setCurrentUser] = useState<User>(() => {
    const saved = safeStorageGet('geo_latina_user');
    if (saved) {
      try {
        return sanitizeStoredUser(JSON.parse(saved), INITIAL_USERS[0]);
      } catch {
        /* ignore */
      }
    }
    return INITIAL_USERS[0]; // Director General
  });

  // Sync authenticated Syspro corporate session with GEOLATINA user profile when logging in
  useEffect(() => {
    if (!latinaSession) return;
    const matchedUser = INITIAL_USERS.find(u => u.id === latinaSession.mappedGeoLatinaUserId);
    if (matchedUser) {
      setCurrentUser({
        ...matchedUser,
        name: latinaSession.nombreCompleto || matchedUser.name,
        role: latinaSession.mappedGeoLatinaRole || matchedUser.role,
        zone: latinaSession.sucursal || matchedUser.zone,
      });
      if (matchedUser.role === 'EJECUTIVO_VENTAS' || matchedUser.role === 'TRANSPORTISTA') {
        setSelectedAgentId(matchedUser.id);
      }
    } else {
      setCurrentUser({
        id: latinaSession.mappedGeoLatinaUserId || `usr-${latinaSession.usuario.toLowerCase()}`,
        name: latinaSession.nombreCompleto || latinaSession.usuario,
        email: `${latinaSession.usuario.toLowerCase()}@industriallatina.com`,
        role: latinaSession.mappedGeoLatinaRole || 'DIRECTOR_GENERAL',
        phone: '+593 99 412 8890',
        zone: latinaSession.sucursal || 'Matriz Guayaquil',
        avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=150&q=80',
      });
      if (latinaSession.mappedGeoLatinaRole === 'EJECUTIVO_VENTAS' || latinaSession.mappedGeoLatinaRole === 'TRANSPORTISTA') {
        setSelectedAgentId('agt-1');
      }
    }
  }, [
    latinaSession?.timestamp,
    latinaSession?.rol,
    latinaSession?.usuario,
    latinaSession?.mappedGeoLatinaUserId,
  ]);

  // Custom Geofences state
  const [customGeofences, setCustomGeofences] = useState<CustomGeofence[]>(() => {
    const saved = safeStorageGet('geo_latina_geofences');
    if (saved) {
      try {
        return sanitizeStoredGeofences(JSON.parse(saved), INITIAL_GEOFENCES);
      } catch {
        /* ignore */
      }
    }
    return INITIAL_GEOFENCES;
  });

  // Agents live state
  const [agents, setAgents] = useState<Record<string, AgentRealTimeState>>(() => {
    const saved = safeStorageGet('geo_latina_agents');
    if (saved) {
      try {
        return sanitizeStoredAgents(JSON.parse(saved), INITIAL_AGENTS_STATE);
      } catch {
        /* ignore */
      }
    }
    return INITIAL_AGENTS_STATE;
  });

  // Focused agent for map/reports
  const [selectedAgentId, setSelectedAgentId] = useState<string>('agt-1');

  // Alerts
  const [alerts, setAlerts] = useState<SuspiciousAlert[]>(() => {
    const saved = safeStorageGet('geo_latina_alerts');
    if (saved) {
      try {
        return sanitizeStoredAlerts(JSON.parse(saved), INITIAL_ALERTS);
      } catch {
        /* ignore */
      }
    }
    return INITIAL_ALERTS;
  });

  // Latest toast alert for immediate push banner
  const [latestToastAlert, setLatestToastAlert] = useState<SuspiciousAlert | null>(null);

  // Modals
  const [showLoginModal, setShowLoginModal] = useState<boolean>(false);
  const [showReportsModal, setShowReportsModal] = useState<boolean>(false);
  const [showAlertsDrawer, setShowAlertsDrawer] = useState<boolean>(false);
  const [nativePdfMode, setNativePdfMode] = useState<NativeReportMode | null>(null);
  const [showProductionVisitModal, setShowProductionVisitModal] = useState<boolean>(false);

  // Solicitudes de navegación profunda 1-clic desde el Hub de Control Vital
  const [receivablesFilterRequest, setReceivablesFilterRequest] = useState<{
    filter: 'ALL' | 'MORA' | 'CRITICAL_0_5' | 'UPCOMING_6_15' | 'PREVENTIVE_16_PLUS';
    token: number;
  } | null>(null);
  const [intelligenceOpenRequest, setIntelligenceOpenRequest] = useState<{
    tab: 'INACTIVOS_FUGA' | 'EXPANSION_SUBGRUPO';
    token: number;
  } | null>(null);
  const [gpsPermissionDenied, setGpsPermissionDenied] = useState<boolean>(false);

  // Mode override: Allow supervisor/director to preview the mobile agent experience
  const [previewMode, setPreviewMode] = useState<'auto' | 'mobile' | 'dashboard'>('auto');

  // Primary module navigation: 'MAPA_GPS' | 'CLIENTES_ANALISIS_12M' | 'COBRANZAS_CARTERA'
  const [activePrimaryModule, setActivePrimaryModule] = useState<
    'MAPA_GPS' | 'CLIENTES_ANALISIS_12M' | 'COBRANZAS_CARTERA'
  >('MAPA_GPS');

  // ERP/CRM: Filtro Jerárquico en Cascada (Nivel 1: Supervisor/Zona -> Nivel 2: Ejecutivo -> Nivel 3: Cliente)
  const [cascadeFilter, setCascadeFilter] = useState<CascadeFilterState>({
    supervisorId: 'ALL',
    executiveId: 'ALL',
    clientId: 'ALL',
  });
  const [showExecutiveSummaryModal, setShowExecutiveSummaryModal] = useState(false);
  const [showPlatformStatusModal, setShowPlatformStatusModal] = useState(false);
  const [showCriticalAlertsModal, setShowCriticalAlertsModal] = useState(false);

  // Reset cascade filter & sync active agent when XBRIONES switches simulated profile or specific user
  useEffect(() => {
    setCascadeFilter({ supervisorId: 'ALL', executiveId: 'ALL', clientId: 'ALL' });
    setIntelligenceOpenRequest(null);
    setReceivablesFilterRequest(null);
    if (
      activeImpersonation?.profileId === 'EJECUTIVO_VENTAS' &&
      activeImpersonation.specificUserId &&
      agents[activeImpersonation.specificUserId]
    ) {
      setSelectedAgentId(activeImpersonation.specificUserId);
    }
    if (activeProfileId !== 'EJECUTIVO_VENTAS') {
      setPreviewMode('dashboard');
    }
  }, [activeProfileId, activeImpersonation?.specificUserId]);

  // Auto-switch active primary module if the current module becomes disabled by live permissions
  useEffect(() => {
    const isCurrentAllowed =
      (activePrimaryModule === 'MAPA_GPS' && activePermissions.mapaSatelital) ||
      (activePrimaryModule === 'CLIENTES_ANALISIS_12M' && activePermissions.clientesAnalisis) ||
      (activePrimaryModule === 'COBRANZAS_CARTERA' && activePermissions.facturasCobros);

    if (!isCurrentAllowed) {
      if (activePermissions.facturasCobros) {
        setActivePrimaryModule('COBRANZAS_CARTERA');
      } else if (activePermissions.clientesAnalisis) {
        setActivePrimaryModule('CLIENTES_ANALISIS_12M');
      } else if (activePermissions.mapaSatelital) {
        setActivePrimaryModule('MAPA_GPS');
      }
    }
  }, [
    activePrimaryModule,
    activePermissions.mapaSatelital,
    activePermissions.clientesAnalisis,
    activePermissions.facturasCobros,
  ]);

  // Revert mobile preview mode if modoMovilAgente is disabled for the active profile
  useEffect(() => {
    if (!activePermissions.modoMovilAgente && previewMode === 'mobile') {
      setPreviewMode('dashboard');
    }
  }, [activePermissions.modoMovilAgente, previewMode]);

  // ERP/CRM: Cartera de Clientes 12M, Facturas por Vencer y Compromisos de Potencialización (con caché en localStorage)
  const [clientPortfolio, setClientPortfolio] = useState<ClientPortfolioRecord[]>(() =>
    loadClientPortfolioFromCache()
  );

  const handleUpdateClientPhone = (clientId: string, newFormattedPhone: string) => {
    const cleanPhone = newFormattedPhone.trim();
    if (!clientId || !cleanPhone) return;
    setClientPortfolio((prev) => {
      const updated = prev.map((cli) =>
        cli.id === clientId ? { ...cli, contactoTelefono: cleanPhone } : cli
      );
      try {
        localStorage.setItem(ERP_PORTFOLIO_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // noop
      }
      return updated;
    });
  };
  const [receivableInvoices, setReceivableInvoices] = useState<ReceivableInvoiceRecord[]>(() =>
    loadReceivableInvoicesFromCache()
  );
  const [committedOpportunities, setCommittedOpportunities] = useState<Record<string, string>>(() =>
    loadCommittedOpportunitiesFromCache()
  );

  // Real GPS watchPosition ref
  const watchIdRef = useRef<number | null>(null);

  // Sync state to localStorage for offline resilience (safe against quota / iframe restrictions)
  useEffect(() => {
    safeStorageSet('geo_latina_user', JSON.stringify(currentUser));
  }, [currentUser]);

  useEffect(() => {
    safeStorageSet('geo_latina_agents', JSON.stringify(agents));
  }, [agents]);

  useEffect(() => {
    safeStorageSet('geo_latina_alerts', JSON.stringify(alerts));
  }, [alerts]);

  useEffect(() => {
    safeStorageSet('geo_latina_geofences', JSON.stringify(customGeofences));
  }, [customGeofences]);

  const handleSaveGeofence = (geofence: CustomGeofence) => {
    setCustomGeofences(prev => {
      const idx = prev.findIndex(g => g.id === geofence.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = geofence;
        return copy;
      }
      return [geofence, ...prev];
    });
    recordAuditAction({
      eventType: 'CAMBIO_RUTA',
      detail: `Geocerca corporativa guardada/actualizada: "${geofence.name}" (${geofence.type}).`,
      lat: geofence.center?.lat,
      lng: geofence.center?.lng,
    });
  };

  const handleDeleteGeofence = (id: string) => {
    setCustomGeofences(prev => prev.filter(g => g.id !== id));
    recordAuditAction({
      eventType: 'CAMBIO_RUTA',
      detail: `Geocerca eliminada (ID: ${id}).`,
    });
  };

  const handleToggleGeofenceActive = (id: string, active: boolean) => {
    setCustomGeofences(prev => prev.map(g => g.id === id ? { ...g, active } : g));
  };

  const handleAssignGeofenceToAgent = (geofenceId: string, agentId: string) => {
    const geo = customGeofences.find(g => g.id === geofenceId);
    if (!geo) return;

    setAgents(prev => {
      const ag = prev[agentId];
      if (!ag) return prev;
      return {
        ...prev,
        [agentId]: {
          ...ag,
          assignedGeofence: {
            id: geo.id,
            name: geo.name,
            center: geo.center || { lat: -2.1700, lng: -79.9000 },
            radiusKm: geo.radiusKm || 10,
            coordinates: geo.coordinates,
          },
        },
      };
    });

    setCustomGeofences(prev => prev.map(g => {
      if (g.id === geofenceId && !g.assignedAgentIds.includes(agentId)) {
        return { ...g, assignedAgentIds: [...g.assignedAgentIds, agentId] };
      }
      return g;
    }));

    recordAuditAction({
      eventType: 'CAMBIO_RUTA',
      detail: `Geocerca "${geo.name}" asignada al agente ${agentId}.`,
      lat: geo.center?.lat,
      lng: geo.center?.lng,
    });
  };

  const handleSimulateGeofenceBreach = (agentId: string) => {
    // Simulate moving agent to coordinates outside their normal zone
    const outLat = -2.3100;
    const outLng = -79.9200;
    handleRecordGPSPoint(agentId, outLat, outLng, 42, 4, 'Vía Perimetral Sur - Fuera de Zona Autorizada');
  };

  // Real GPS hardware integration when agent has active shift
  useEffect(() => {
    const isAgent = currentUser.role === 'EJECUTIVO_VENTAS' || currentUser.role === 'TRANSPORTISTA';
    const agentData = agents[currentUser.id];

    if (isAgent && agentData?.currentStatus !== 'inactivo' && 'geolocation' in navigator) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          setGpsPermissionDenied(false);
          const { latitude, longitude, speed: rawSpeed, accuracy, altitudeAccuracy } = position.coords;
          const currentSpeed = rawSpeed !== null ? rawSpeed * 3.6 : 32; // m/s to km/h

          handleRecordGPSPoint(
            currentUser.id,
            latitude,
            longitude,
            currentSpeed,
            accuracy,
            undefined,
            altitudeAccuracy,
            position.timestamp
          );
        },
        (error) => {
          if (error.code === error.PERMISSION_DENIED) {
            setGpsPermissionDenied(true);
          }
          console.warn('GPS hardware access warning:', error.message);
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 3000,
        }
      );
    } else {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    }

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [currentUser, agents[currentUser.id]?.currentStatus]);

  // Handle GPS point record (called by real GPS or simulation)
  const handleRecordGPSPoint = (
    agentId: string, 
    lat: number, 
    lng: number, 
    speed: number, 
    accuracy: number = 5,
    customAddress?: string,
    altitudeAccuracy: number | null = 4,
    positionTimestampMs: number = Date.now()
  ) => {
    const targetSnapshot = agents[agentId];
    if (targetSnapshot) {
      const prevHist = targetSnapshot.routeHistory;
      const lastPt = prevHist.length > 0 ? prevHist[prevHist.length - 1] : null;
      const recentAccuracies = prevHist.slice(-3).map(p => p.accuracy ?? 5);

      // Evaluate real-time Anti-Fraud GPS Integrity Heuristics for sales executives
      evaluateAndRecordGpsSample(
        {
          lat,
          lng,
          accuracy,
          altitudeAccuracy,
          speedKmh: speed,
          positionTimestamp: positionTimestampMs,
          systemTimestamp: Date.now(),
          previousLat: lastPt ? lastPt.lat : targetSnapshot.currentLocation.lat,
          previousLng: lastPt ? lastPt.lng : targetSnapshot.currentLocation.lng,
          previousTimestamp: lastPt ? new Date(lastPt.timestamp).getTime() : Date.now() - 120000,
          recentAccuracies,
        },
        {
          id: targetSnapshot.user.id,
          name: targetSnapshot.user.name,
          role: 'EJECUTIVO_VENTAS',
          sucursal: targetSnapshot.user.zone,
        }
      );

      recordAuditAction({
        eventType: 'PUNTO_GPS',
        detail: `Punto GPS registrado para ${targetSnapshot.user.name} (${customAddress || `${lat.toFixed(4)}, ${lng.toFixed(4)}`}) a ${Math.round(speed)} km/h (±${accuracy.toFixed(1)}m).`,
        lat,
        lng,
        alertState: 'NORMAL',
      });
    }

    setAgents(prev => {
      const targetAgent = prev[agentId];
      if (!targetAgent) return prev;

      const newPoint: RoutePoint = {
        lat,
        lng,
        timestamp: new Date().toISOString(),
        speed,
        accuracy,
        status: speed > 5 ? 'driving' : 'stopped',
        address: customAddress || `Punto GPS Registrado (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      };

      // Calculate incremental distance from previous position
      const addedKm = calculateDistanceKm(
        targetAgent.currentLocation.lat,
        targetAgent.currentLocation.lng,
        lat,
        lng
      );

      const updatedHistory = [...targetAgent.routeHistory, newPoint];
      const updatedKm = parseFloat((targetAgent.todayKm + addedKm).toFixed(2));

      // Check for anomalies & geofence violations
      const anomaly = checkForAnomalies(
        newPoint,
        updatedHistory,
        targetAgent.assignedGeofence,
        targetAgent.user.id,
        targetAgent.user.name,
        targetAgent.user.zone
      );

      if (anomaly) {
        // Trigger alert
        setAlerts(cur => [anomaly, ...cur]);
        setLatestToastAlert(anomaly);
      }

      return {
        ...prev,
        [agentId]: {
          ...targetAgent,
          currentLocation: { lat, lng },
          speed,
          todayKm: updatedKm,
          lastPing: 'En este instante',
          routeHistory: updatedHistory,
        },
      };
    });
  };

  // Simulate a realistic movement step for demonstrations
  const handleSimulateMovement = (agentId: string) => {
    const ag = agents[agentId];
    if (!ag) return;

    // Realistic small street step (~150-300m)
    const latDelta = (Math.random() - 0.45) * 0.0035;
    const lngDelta = (Math.random() - 0.45) * 0.0035;
    const newLat = ag.currentLocation.lat + latDelta;
    const newLng = ag.currentLocation.lng + lngDelta;
    const newSpeed = 25 + Math.random() * 30; // 25-55 km/h

    handleRecordGPSPoint(agentId, newLat, newLng, newSpeed, 4.2, 'Av. Comercial en tránsito');
  };

  // Periodic check for automatic 9-hour shift closure
  useEffect(() => {
    const check9HourLimit = () => {
      setAgents(prev => {
        let changed = false;
        const next = { ...prev };

        Object.entries(next).forEach(([id, agent]) => {
          if (
            (agent.currentStatus === 'activo_ruta' || agent.currentStatus === 'en_cliente') &&
            agent.shiftStartTimestamp &&
            hasShiftExceeded9Hours(agent.shiftStartTimestamp)
          ) {
            changed = true;
            const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            next[id] = {
              ...agent,
              currentStatus: 'cerrado_auto_9h',
              shiftEndTime: nowTime,
            };

            const autoAlert: SuspiciousAlert = {
              id: `cierre-9h-${Date.now()}-${id}`,
              agentId: id,
              agentName: agent.user.name,
              type: 'CIERRE_AUTO_9H',
              severity: 'alta',
              timestamp: new Date().toISOString(),
              lat: agent.currentLocation.lat,
              lng: agent.currentLocation.lng,
              description: `⚠️ Cierre automático de jornada: El ejecutivo ${agent.user.name} completó el límite de 9 horas de jornada continua. Sistema procedió al cierre automático obligatorio.`,
              resolved: false,
              zone: agent.user.zone,
            };

            setAlerts(cur => [autoAlert, ...cur]);
            setLatestToastAlert(autoAlert);
          }
        });

        return changed ? next : prev;
      });
    };

    const interval = setInterval(check9HourLimit, 15000);
    return () => clearInterval(interval);
  }, []);

  // Toggle shift on/off for agent
  const handleToggleShift = (agentId: string, active: boolean) => {
    const ag = agents[agentId];
    if (ag) {
      recordAuditAction({
        eventType: 'CAMBIO_RUTA',
        detail: `${active ? 'Inicio' : 'Finalización'} de jornada laboral en ruta por ${ag.user.name}.`,
        lat: ag.currentLocation.lat,
        lng: ag.currentLocation.lng,
      });
    }
    setAgents(prev => {
      const target = prev[agentId];
      if (!target) return prev;
      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return {
        ...prev,
        [agentId]: {
          ...target,
          currentStatus: active ? 'activo_ruta' : 'finalizado',
          shiftStartTimestamp: active ? (target.shiftStartTimestamp || Date.now()) : target.shiftStartTimestamp,
          activeShiftStartTime: active ? (target.activeShiftStartTime || nowStr) : target.activeShiftStartTime,
          shiftEndTime: active ? undefined : nowStr,
        },
      };
    });
  };

  // Simulate 9-hour limit reached for testing/demonstration
  const handleSimulate9HourLimit = (agentId: string) => {
    setAgents(prev => {
      const target = prev[agentId];
      if (!target) return prev;
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const autoAlert: SuspiciousAlert = {
        id: `cierre-9h-${Date.now()}-${agentId}`,
        agentId,
        agentName: target.user.name,
        type: 'CIERRE_AUTO_9H',
        severity: 'alta',
        timestamp: new Date().toISOString(),
        lat: target.currentLocation.lat,
        lng: target.currentLocation.lng,
        description: `⚠️ Cierre automático de jornada: El ejecutivo ${target.user.name} cumplió el límite reglamentario de 9 horas continuas. La jornada se ha cerrado automáticamente.`,
        resolved: false,
        zone: target.user.zone,
      };

      setAlerts(cur => [autoAlert, ...cur]);
      setLatestToastAlert(autoAlert);

      return {
        ...prev,
        [agentId]: {
          ...target,
          currentStatus: 'cerrado_auto_9h',
          shiftEndTime: nowTime,
          shiftStartTimestamp: Date.now() - (9 * 60 * 60 * 1000 + 60000), // Exceeded by 1 minute
        },
      };
    });
  };

  // Update client visit status (check-in, check-out, multi-activity details)
  const handleUpdateVisitStatus = (
    agentId: string,
    visitId: string,
    status: ClientVisit['status'],
    activityDetails?: Partial<RouteActivityUpdatePayload>
  ) => {
    const agSnap = agents[agentId];
    const visSnap = agSnap?.visits.find(v => v.id === visitId);
    if (agSnap && visSnap) {
      const actLabel = activityDetails?.actividades?.length
        ? formatVisitActivitiesLabel({ actividades: activityDetails.actividades })
        : activityDetails?.activityType || '';
      const saleAmt = activityDetails?.venta?.monto ?? activityDetails?.orderAmount;
      const collAmt = activityDetails?.cobranza?.montoCobrado ?? activityDetails?.collectedAmount;
      recordAuditAction({
        eventType: 'VISITA_CLIENTE',
        detail: `Cliente "${visSnap.name}" actualizado a estado [${status.toUpperCase()}] por ${agSnap.user.name}.${
          actLabel ? ` Actividades: ${actLabel}.` : ''
        }${saleAmt ? ` Venta: $${saleAmt.toLocaleString()}` : ''}${
          collAmt ? ` Cobro: $${collAmt.toLocaleString()}` : ''
        }`,
        lat: visSnap.lat,
        lng: visSnap.lng,
        alertState: 'NORMAL',
      });
    }

    setAgents(prev => {
      const target = prev[agentId];
      if (!target) return prev;

      const updatedVisits = target.visits.map(v => {
        if (v.id === visitId) {
          const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const isComplete = status === 'completada';
          const hasMultiPayload = Array.isArray(activityDetails?.actividades);
          return {
            ...v,
            status,
            actualArrivalTime: status === 'en_visita' ? nowStr : v.actualArrivalTime,
            departureTime: isComplete ? (v.departureTime || nowStr) : v.departureTime,
            hasTachuelaPin: isComplete ? true : v.hasTachuelaPin,
            clientRuc: activityDetails?.clientRuc || v.clientRuc,
            activityType: activityDetails?.activityType || v.activityType,
            actividades: hasMultiPayload ? activityDetails?.actividades : v.actividades,
            venta: hasMultiPayload ? activityDetails?.venta : v.venta,
            cobranza: hasMultiPayload ? activityDetails?.cobranza : v.cobranza,
            visita: hasMultiPayload ? activityDetails?.visita : v.visita,
            orderAmount: hasMultiPayload
              ? activityDetails?.orderAmount
              : activityDetails?.orderAmount !== undefined
              ? activityDetails.orderAmount
              : v.orderAmount,
            collectedAmount: hasMultiPayload
              ? activityDetails?.collectedAmount
              : activityDetails?.collectedAmount !== undefined
              ? activityDetails.collectedAmount
              : v.collectedAmount,
            invoiceOrReceiptNumber: hasMultiPayload
              ? activityDetails?.invoiceOrReceiptNumber
              : activityDetails?.invoiceOrReceiptNumber || v.invoiceOrReceiptNumber,
            paymentMethod: hasMultiPayload
              ? activityDetails?.paymentMethod
              : activityDetails?.paymentMethod || v.paymentMethod,
            notes: activityDetails?.notes !== undefined ? activityDetails.notes : v.notes,
            evidenceUrl: activityDetails?.evidenceUrl || v.evidenceUrl,
            evidenceType: activityDetails?.evidenceType || v.evidenceType,
            durationMinutes: activityDetails?.durationMinutes !== undefined ? activityDetails.durationMinutes : (v.durationMinutes || 25),
            travelMinutesFromPrevious: activityDetails?.travelMinutesFromPrevious !== undefined ? activityDetails.travelMinutesFromPrevious : (v.travelMinutesFromPrevious || 15),
          };
        }
        return v;
      });

      return {
        ...prev,
        [agentId]: {
          ...target,
          currentStatus: status === 'en_visita' ? 'en_cliente' : (target.currentStatus === 'en_cliente' && status === 'completada' ? 'activo_ruta' : target.currentStatus),
          visits: updatedVisits,
        },
      };
    });
  };

  // Trigger Panic SOS
  const handleTriggerSOS = (agentId: string) => {
    const ag = agents[agentId];
    if (!ag) return;

    const sosAlert: SuspiciousAlert = {
      id: `sos-${Date.now()}`,
      agentId,
      agentName: ag.user.name,
      type: 'PANICO_SOS',
      severity: 'critica',
      timestamp: new Date().toISOString(),
      lat: ag.currentLocation.lat,
      lng: ag.currentLocation.lng,
      description: `¡BOTÓN DE PÁNICO ACTIVADO! El agente ${ag.user.name} ha emitido señal de auxilio en ruta.`,
      resolved: false,
      zone: ag.user.zone,
    };

    recordAuditAction({
      eventType: 'ALERTA_FRAUDE_GPS',
      detail: `¡BOTÓN SOS DE EMERGENCIA ACTIVADO! Ejecutivo: ${ag.user.name} en zona ${ag.user.zone}.`,
      lat: ag.currentLocation.lat,
      lng: ag.currentLocation.lng,
      alertState: 'CRITICA',
    });

    setAlerts(prev => [sosAlert, ...prev]);
    setLatestToastAlert(sosAlert);
  };

  // Resolve alert
  const handleResolveAlert = (alertId: string) => {
    setAlerts(prev => prev.map(a => {
      if (a.id === alertId) {
        return {
          ...a,
          resolved: true,
          resolvedBy: currentUser.name,
          resolvedAt: new Date().toISOString(),
        };
      }
      return a;
    }));
  };

  // Trigger manual simulated alert
  const handleTriggerSimulatedAlert = (type: AlertType) => {
    const ag = agents[selectedAgentId] || agents['agt-1'];
    const newAlert: SuspiciousAlert = {
      id: `alt-sim-${Date.now()}`,
      agentId: ag.user.id,
      agentName: ag.user.name,
      type,
      severity: type === 'PANICO_SOS' ? 'critica' : 'alta',
      timestamp: new Date().toISOString(),
      lat: ag.currentLocation.lat,
      lng: ag.currentLocation.lng,
      description: type === 'PARADA_PROLONGADA'
        ? `Detención prolongada no justificada de 22 minutos en zona no comercial.`
        : `Exceso de velocidad registrado: 89 km/h en vía regulada a 60 km/h.`,
      resolved: false,
      zone: ag.user.zone,
    };

    setAlerts(prev => [newAlert, ...prev]);
    setLatestToastAlert(newAlert);
  };

  // Export PDF helper: opens native auto-fitting A4 PDF preview AND triggers existing report generator
  const handleExportPDF = (agentId: string) => {
    const ag = agents[agentId] || agents[selectedAgentId] || agents['agt-1'];
    setSelectedAgentId(ag.user.id);
    setNativePdfMode('ACTIVIDADES_EJECUTIVO');

    recordAuditAction({
      eventType: 'EXPORTACION_REPORTE',
      detail: `Generación de Reporte Ejecutivo PDF de Ruta para ${ag.user.name} (${ag.user.zone}).`,
      lat: ag.currentLocation.lat,
      lng: ag.currentLocation.lng,
      alertState: 'NORMAL',
    });

    const agentAlerts = alerts.filter(a => a.agentId === ag.user.id);
    const completed = ag.visits.filter(v => v.status === 'completada').length;
    let totalSales = 0;
    ag.visits.forEach(v => {
      if (v.status === 'completada' && v.orderAmount) totalSales += v.orderAmount;
    });

    generateDailyPDFReport({
      report: {
        agentId: ag.user.id,
        agentName: ag.user.name,
        role: ag.user.role,
        date: new Date().toISOString().split('T')[0],
        shiftStart: ag.activeShiftStartTime || '08:00',
        shiftEnd: 'Cierre de Jornada',
        totalHours: '6h 30m',
        totalKm: ag.todayKm,
        plannedVisits: ag.visits.length,
        completedVisits: completed,
        visitCompliancePercent: ag.visits.length > 0 ? (completed / ag.visits.length) * 100 : 0,
        totalSalesOrders: totalSales,
        efficiencyScore: 89,
        alertsTriggered: agentAlerts.length,
        avgSpeed: 40.5,
        timeSpentInVisitsMinutes: 130,
        timeSpentDrivingMinutes: 115,
        supervisorSignature: 'Mariana Paredes - Jefa Regional de Ventas',
      },
      visits: ag.visits,
      alerts: agentAlerts,
      routePoints: ag.routeHistory,
      zoneName: ag.user.zone,
    });
  };

  // Production Visit Registration handler (creates or closes a real field visit with GPS & Reverse Geocoding)
  const handleRegisterVisitInField = (visitRecord: ClientVisit, isNewVisit: boolean) => {
    const targetAgentId = isSupervisorRole ? selectedAgentId : currentUser.id;
    handleRecordGPSPoint(
      targetAgentId,
      visitRecord.lat,
      visitRecord.lng,
      visitRecord.arrivalSpeedKmh || 0,
      visitRecord.gpsAccuracyMeters || 4.2,
      visitRecord.reverseGeocodedAddress || visitRecord.address
    );

    setAgents((prev) => {
      const target = prev[targetAgentId];
      if (!target) return prev;

      const updatedVisits = isNewVisit
        ? [...target.visits, visitRecord]
        : target.visits.map((v) => (v.id === visitRecord.id ? visitRecord : v));

      return {
        ...prev,
        [targetAgentId]: {
          ...target,
          currentLocation: { lat: visitRecord.lat, lng: visitRecord.lng },
          visits: updatedVisits,
        },
      };
    });
  };

  // Determine which UI to show:
  const isSupervisorRole = currentUser.role === 'DIRECTOR_GENERAL' || currentUser.role === 'SUPERVISOR_REGIONAL';
  const shouldShowDashboard =
    !activePermissions.modoMovilAgente ||
    previewMode === 'dashboard' ||
    (previewMode === 'auto' && isSupervisorRole);

  const activeAgentForMobile = isSupervisorRole
    ? (agents[selectedAgentId] || agents['agt-1'])
    : (agents[currentUser.id] || agents['agt-1']);

  const allAgentsList = Object.values(agents);

  // Resolver el Filtro Jerárquico en Cascada según el rol autenticado
  const effectiveCascade = resolveEffectiveCascadeFilter(latinaSession, cascadeFilter);

  // Cartera de clientes disponible para el selector Nivel 3 (filtrada por Supervisor + Ejecutivo)
  const cascadeAvailableClients = filterPortfolioByCascade(clientPortfolio, {
    effectiveSupervisorId: effectiveCascade.effectiveSupervisorId,
    effectiveExecutiveId: effectiveCascade.effectiveExecutiveId,
    effectiveClientId: 'ALL',
  });

  // Cartera de clientes y facturas filtradas por los 3 niveles de la cascada
  const cascadeFilteredClients = filterPortfolioByCascade(clientPortfolio, {
    effectiveSupervisorId: effectiveCascade.effectiveSupervisorId,
    effectiveExecutiveId: effectiveCascade.effectiveExecutiveId,
    effectiveClientId: effectiveCascade.effectiveClientId,
  });

  const cascadeFilteredInvoices = filterInvoicesByCascade(receivableInvoices, {
    effectiveSupervisorId: effectiveCascade.effectiveSupervisorId,
    effectiveExecutiveId: effectiveCascade.effectiveExecutiveId,
    effectiveClientId: effectiveCascade.effectiveClientId,
  });

  // Filtrar la lista de ejecutivos en el mapa según la cascada activa (sin dejar vacía la lista)
  const allowedExecIds = new Set(effectiveCascade.availableExecutives.map((e) => e.id));
  const cascadeAgentsList = allAgentsList.filter((ag) => {
    if (effectiveCascade.effectiveExecutiveId !== 'ALL') {
      return ag.user.id === effectiveCascade.effectiveExecutiveId;
    }
    return allowedExecIds.has(ag.user.id);
  });
  const effectiveAgentsForMap = cascadeAgentsList.length > 0 ? cascadeAgentsList : allAgentsList;

  const handleCascadeChange = (next: CascadeFilterState) => {
    setCascadeFilter(next);
    if (next.executiveId !== 'ALL' && agents[next.executiveId]) {
      setSelectedAgentId(next.executiveId);
    }
  };

  // Agendar compromiso de potencialización (Latina / Induless) en visita y bitácora diaria
  const handleScheduleOpportunityCommitment = (
    client: ClientPortfolioRecord,
    opportunity: ProductOpportunityRecommendation
  ) => {
    const nowTime = new Date().toLocaleTimeString('es-EC', {
      hour: '2-digit',
      minute: '2-digit',
    });

    setCommittedOpportunities((prev) => {
      const updated = { ...prev, [opportunity.id]: `Hoy ${nowTime}` };
      saveCommittedOpportunitiesToCache(updated);
      return updated;
    });

    recordAuditAction({
      eventType: 'VISITA_CLIENTE',
      alertState: 'NORMAL',
      lat: client.lat,
      lng: client.lng,
      detail: `[POTENCIALIZACIÓN ${opportunity.brand}] Compromiso agendado en visita/proforma para "${client.razonSocial}" (RUC: ${client.ruc}): ${opportunity.sku} ${opportunity.productName} — Meta: ${opportunity.suggestedGoalQty} ${opportunity.unitLabel} (+$${opportunity.estimatedMonthlyExtraUsd.toLocaleString('en-US')}/mes).`,
    });

    syncCommercialEventToLatinaWebApi(
      latinaConfig.productOpportunitiesEndpoint,
      {
        clientId: client.id,
        clientRuc: client.ruc,
        opportunityId: opportunity.id,
        sku: opportunity.sku,
        brand: opportunity.brand,
        category: opportunity.category,
        suggestedGoalQty: opportunity.suggestedGoalQty,
        estimatedMonthlyExtraUsd: opportunity.estimatedMonthlyExtraUsd,
        committedBy: currentUser.name,
        timestamp: new Date().toISOString(),
      },
      latinaConfig,
      latinaSession
    );
  };

  // Registrar seguimiento de cobro de factura en cartera, bitácora y LatinaWebApi
  const handleRegisterInvoiceFollowUp = (
    params: RegisterInvoiceFollowUpParams
  ): {
    createdFollowUp: CollectionFollowUpEntry;
    targetInvoice: ReceivableInvoiceRecord | null;
  } => {
    const { updatedInvoices, createdFollowUp, targetInvoice } = applyInvoiceFollowUpToCollection(
      receivableInvoices,
      {
        ...params,
        registeredBy: currentUser.name,
        registeredRole: latinaSession?.rol || currentUser.role,
      }
    );

    setReceivableInvoices(updatedInvoices);
    saveReceivableInvoicesToCache(updatedInvoices);

    if (targetInvoice) {
      const paymentMeta = createdFollowUp.paymentMethod
        ? ` | Forma Pago: ${createdFollowUp.paymentMethod}${
            createdFollowUp.bankName ? ` (${createdFollowUp.bankName})` : ''
          }`
        : '';
      const receiptMeta = createdFollowUp.officialReceiptCode
        ? ` | Recibo Oficial: ${createdFollowUp.officialReceiptCode}`
        : '';

      recordAuditAction({
        eventType: 'CONSULTA_CLIENTE',
        alertState: 'NORMAL',
        detail: `[GESTIÓN DE COBRO - ${targetInvoice.invoiceNumber}] Cliente "${targetInvoice.clientName}" -> Estado: ${createdFollowUp.status}${paymentMeta} | Compromiso/Abono: $${createdFollowUp.committedOrPaidAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} | Nuevo Saldo: $${targetInvoice.pendingBalanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} | Promesa: ${createdFollowUp.promiseDate} (${createdFollowUp.reminderTime}) | Comp: ${createdFollowUp.receiptNumber}${receiptMeta}.`,
      });

      syncCommercialEventToLatinaWebApi(
        latinaConfig.invoicesCollectionsEndpoint,
        {
          invoiceNumber: targetInvoice.invoiceNumber,
          clientRuc: targetInvoice.clientRuc,
          followUp: createdFollowUp,
          pendingBalanceUsd: targetInvoice.pendingBalanceUsd,
        },
        latinaConfig,
        latinaSession
      );
    }

    return { createdFollowUp, targetInvoice };
  };

  // Navegar directamente desde la tarjeta de un cliente a Google Maps / Iniciar Visita
  const handleNavigateToClientOnMap = (client: ClientPortfolioRecord) => {
    if (agents[client.executiveId]) {
      setSelectedAgentId(client.executiveId);
    }
    setActivePrimaryModule('MAPA_GPS');
    setPreviewMode('dashboard');
    handleRecordGPSPoint(
      agents[client.executiveId] ? client.executiveId : selectedAgentId,
      client.lat,
      client.lng,
      0,
      4.0,
      `${client.razonSocial} — ${client.sector}`
    );
    setShowProductionVisitModal(true);
  };

  // Módulo 1: Login Gate Corporativo — si no existe sesión válida en geolatina_user_session, mostrar pantalla de inicio de sesión
  if (!latinaSession) {
    return <CorporateLoginGate />;
  }

  const unreadOperationalAlertsCount = alerts.filter((a) => !a.resolved).length;

  // Cálculo reactivo del Hub de Control Vital filtrado por perfil activo, cascada y matriz de permisos
  const vitalHubResult = computeVitalHubCards({
    activeProfileId,
    activePermissions,
    scopedClients: cascadeFilteredClients,
    scopedInvoices: cascadeFilteredInvoices,
    scopedAgents: effectiveAgentsForMap,
    activeAgentForMobile,
    operationalAlerts: alerts,
    gpsFraudAlerts,
    committedOpportunities,
    apiSemaphore,
    isGpsLiveActive: !gpsPermissionDenied && typeof navigator !== 'undefined' && 'geolocation' in navigator,
    gpsPermissionDenied,
  });

  // Navegación accionable 1-clic desde cada tarjeta del Hub de Control Vital
  const handleVitalHubCardAction = (actionType: VitalHubCardActionType) => {
    const token = Date.now();
    switch (actionType) {
      case 'FOCUS_MAP_GPS':
        if (activePermissions.mapaSatelital) {
          setActivePrimaryModule('MAPA_GPS');
        }
        break;
      case 'OPEN_REGISTER_VISIT':
        if (activePermissions.registrarCerrarVisita) {
          setShowProductionVisitModal(true);
        }
        break;
      case 'OPEN_URGENT_RECEIVABLES':
        if (activePermissions.facturasCobros) {
          const hasMora = cascadeFilteredInvoices.some(
            (i) => i.pendingBalanceUsd > 0 && i.daysToMaturity < 0
          );
          setReceivablesFilterRequest({
            filter: hasMora ? 'MORA' : 'CRITICAL_0_5',
            token,
          });
          setActivePrimaryModule('COBRANZAS_CARTERA');
        }
        break;
      case 'OPEN_ALL_RECEIVABLES':
        if (activePermissions.facturasCobros) {
          setReceivablesFilterRequest({ filter: 'ALL', token });
          setActivePrimaryModule('COBRANZAS_CARTERA');
        }
        break;
      case 'OPEN_CHURN_INTELLIGENCE':
        if (activePermissions.clientesAnalisis) {
          setActivePrimaryModule('CLIENTES_ANALISIS_12M');
          if (activePermissions.inteligenciaComercial) {
            setIntelligenceOpenRequest({ tab: 'INACTIVOS_FUGA', token });
          }
        }
        break;
      case 'OPEN_PORTFOLIO_ANALYSIS':
        if (activePermissions.clientesAnalisis) {
          setActivePrimaryModule('CLIENTES_ANALISIS_12M');
        }
        break;
      case 'OPEN_GPS_FRAUD':
        if (activePermissions.verAlertasGpsAntifraude) {
          openGpsFraudDrawer();
        } else {
          setShowAlertsDrawer(true);
        }
        break;
      case 'OPEN_ALERTS_DRAWER':
        setShowAlertsDrawer(true);
        break;
      case 'OPEN_TIC_CONFIG':
        if (activePermissions.accesoConexionesTicApi) {
          openSysConfigModal();
        }
        break;
      case 'OPEN_UI_BUILDER':
        if (activePermissions.editorPlataforma) {
          openUiBuilderModal();
        }
        break;
      case 'OPEN_EXECUTIVE_SUMMARY':
        setShowExecutiveSummaryModal(true);
        break;
      case 'OPEN_PLATFORM_STATUS':
        setShowPlatformStatusModal(true);
        break;
      case 'OPEN_CRITICAL_ALERTS':
        setShowCriticalAlertsModal(true);
        break;
    }
  };

  const executiveSummaryScopeLabel = (() => {
    const parts: string[] = [];
    if (effectiveCascade.effectiveSupervisorId !== 'ALL') {
      const sup = effectiveCascade.availableSupervisors.find(
        (s) => s.id === effectiveCascade.effectiveSupervisorId
      );
      if (sup) parts.push(sup.name);
    }
    if (effectiveCascade.effectiveExecutiveId !== 'ALL') {
      const exec = effectiveCascade.availableExecutives.find(
        (e) => e.id === effectiveCascade.effectiveExecutiveId
      );
      if (exec) parts.push(exec.name);
    }
    if (effectiveCascade.effectiveClientId !== 'ALL') {
      const cli = cascadeAvailableClients.find(
        (c) => c.id === effectiveCascade.effectiveClientId
      );
      if (cli) parts.push(cli.razonSocial);
    }
    return parts.length > 0 ? parts.join(' / ') : 'Consolidado Nacional';
  })();

  const executiveSummaryData = computeExecutiveSummaryData({
    scopeLabel: executiveSummaryScopeLabel,
    scopedClients: cascadeFilteredClients,
    scopedInvoices: cascadeFilteredInvoices,
    scopedAgents: effectiveAgentsForMap,
    operationalAlerts: alerts,
    gpsFraudAlerts,
    committedOpportunities,
    apiSemaphore,
  });

  const isGpsBrowserLive =
    !gpsPermissionDenied && typeof navigator !== 'undefined' && 'geolocation' in navigator;

  const platformStatusData = computePlatformStatusData({
    apiSemaphore,
    latinaConfig,
    latinaSession,
    lastPingLatencyMs: lastPingResult?.latencyMs ?? null,
    agents: effectiveAgentsForMap,
    auditLogs,
    isGpsLiveActive: isGpsBrowserLive,
    gpsPermissionDenied,
    activeProfileLabel,
  });

  const unifiedCriticalAlerts = buildUnifiedCriticalAlerts({
    scopeLabel: executiveSummaryScopeLabel,
    scopedAgents: effectiveAgentsForMap,
    operationalAlerts: alerts,
    gpsFraudAlerts,
    canSeeFraudAlerts: activePermissions.verAlertasGpsAntifraude,
  });

  return (
    <div
      id="app"
      className="w-screen max-w-full min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans selection:bg-amber-400 selection:text-slate-950 overflow-x-hidden m-0 p-0 transition-colors"
    >
      {/* Google Maps Platform Demo Key Quota Exceeded Banner */}
      {quotaExceeded && (
        <div role="alert" className="sticky top-0 z-50 flex items-center justify-between gap-4 bg-amber-50 border-b border-amber-300 px-4 py-2.5 text-sm text-amber-900 w-full">
          <span>
            Google Maps quota reached — map features are paused. To keep using Maps,{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium underline"
            >
              link your Google Cloud project
            </a>
            .
          </span>
          <button onClick={() => setQuotaExceeded(false)} aria-label="Dismiss" className="text-amber-700 hover:text-amber-900">✕</button>
        </div>
      )}

      {/* Barra Superior Ultradelgada (36px) de Simulación de Perfil — EXCLUSIVA XBRIONES */}
      <ImpersonationStatusBar
        previewMode={shouldShowDashboard ? 'dashboard' : 'mobile'}
        onToggleMobileAgentView={() => {
          setActivePrimaryModule('MAPA_GPS');
          setPreviewMode((prev) => (prev === 'mobile' ? 'dashboard' : 'mobile'));
        }}
      />

      {/* Única Barra Superior Compacta (64px) */}
      <UnifiedTopbar
        currentUser={currentUser}
        activePrimaryModule={activePrimaryModule}
        onSelectPrimaryModule={(mod) => setActivePrimaryModule(mod)}
        previewMode={previewMode}
        shouldShowDashboard={shouldShowDashboard}
        onChangePreviewMode={(mode) => setPreviewMode(mode)}
        unreadOperationalAlertsCount={unreadOperationalAlertsCount}
        onOpenNotificationsDrawer={() => setShowAlertsDrawer(true)}
        onOpenReportsModal={() => setShowReportsModal(true)}
        onOpenNativePdfPreview={() => setNativePdfMode('ACTIVIDADES_EJECUTIVO')}
        onOpenRegisterVisitModal={() => setShowProductionVisitModal(true)}
        onOpenSwitchUserModal={() => setShowLoginModal(true)}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      />

      {/* Real-time Push Alert Banner (immediate notification) */}
      {latestToastAlert && !latestToastAlert.resolved && (
        <div className="w-full bg-red-600 text-white px-4 py-2.5 shadow-md flex items-center justify-between z-30 animate-in slide-in-from-top duration-200">
          <div className="w-full max-w-full flex flex-wrap items-center gap-3">
            <ShieldAlert className="w-4 h-4 text-white shrink-0" />
            <div className="text-xs sm:text-sm flex-1 min-w-[200px]">
              <strong className="font-bold uppercase tracking-wide">
                Alerta en ruta ({String(latestToastAlert.type || 'ALERTA_RUTA').replace(/_/g, ' ')}):
              </strong>
              <span className="ml-2 opacity-95">
                {latestToastAlert.description} — <b>{latestToastAlert.agentName}</b>
              </span>
            </div>
            <div className="ml-auto flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  setSelectedAgentId(latestToastAlert.agentId);
                  setActivePrimaryModule('MAPA_GPS');
                  setShowAlertsDrawer(true);
                }}
                className="px-2.5 py-1 bg-white text-slate-950 font-semibold text-xs rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Ver detalle
              </button>
              <button
                onClick={() => setLatestToastAlert(null)}
                className="p-1 hover:bg-white/20 rounded text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Barra Ligera y Colapsable de Filtros de Alcance ERP */}
      <HierarchyCascadeBar
        roleName={latinaSession.rol}
        hierarchyLevel={effectiveCascade.hierarchyLevel}
        canSelectSupervisor={effectiveCascade.canSelectSupervisor}
        canSelectExecutive={effectiveCascade.canSelectExecutive}
        availableSupervisors={effectiveCascade.availableSupervisors}
        availableExecutives={effectiveCascade.availableExecutives}
        availableClients={cascadeAvailableClients}
        effectiveSupervisorId={effectiveCascade.effectiveSupervisorId}
        effectiveExecutiveId={effectiveCascade.effectiveExecutiveId}
        effectiveClientId={effectiveCascade.effectiveClientId}
        filteredClients={cascadeFilteredClients}
        filteredInvoices={cascadeFilteredInvoices}
        onChangeCascade={handleCascadeChange}
        onResetCascade={() =>
          setCascadeFilter({ supervisorId: 'ALL', executiveId: 'ALL', clientId: 'ALL' })
        }
      />

      {/* Hub de Control Vital — Dinámico por perfil activo, accionable en 1 clic y colapsable */}
      <VitalControlHubBar
        hubResult={vitalHubResult}
        activeUsername={latinaSession.usuario}
        isMobileAgentMode={!shouldShowDashboard}
        onCardAction={handleVitalHubCardAction}
      />

      {/* Main View Display (Responsive Layout supporting TOP_BAR, LEFT_SIDEBAR, RIGHT_SIDEBAR) */}
      <div
        className={`flex-1 w-full max-w-full min-h-[calc(100dvh-108px)] flex ${
          uiConfig.navPosition === 'LEFT_SIDEBAR'
            ? 'flex-col lg:flex-row'
            : uiConfig.navPosition === 'RIGHT_SIDEBAR'
            ? 'flex-col lg:flex-row-reverse'
            : 'flex-col'
        }`}
      >
        {(uiConfig.navPosition === 'LEFT_SIDEBAR' || uiConfig.navPosition === 'RIGHT_SIDEBAR') && (
          <aside className="w-full lg:w-64 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-x border-slate-200 dark:border-slate-800 p-4 space-y-3 shrink-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Navegación Rápida ({uiConfig.navPosition === 'LEFT_SIDEBAR' ? 'Lateral Izq.' : 'Lateral Der.'})
            </div>
            <div className="space-y-1.5 text-xs">
              {activePermissions.mapaSatelital && (
                <button
                  onClick={() => {
                    setActivePrimaryModule('MAPA_GPS');
                    setPreviewMode('dashboard');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Panel Central de Control
                </button>
              )}
              {activePermissions.clientesAnalisis && (
                <button
                  onClick={() => setActivePrimaryModule('CLIENTES_ANALISIS_12M')}
                  className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-emerald-700 dark:text-emerald-300 font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Mis Clientes y Análisis Comercial
                </button>
              )}
              {activePermissions.facturasCobros && (
                <button
                  onClick={() => setActivePrimaryModule('COBRANZAS_CARTERA')}
                  className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-sky-700 dark:text-sky-300 font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Facturas por Vencer y Cobros
                </button>
              )}
              {activePermissions.mapaSatelital && activePermissions.modoMovilAgente && (
                <button
                  onClick={() => {
                    setActivePrimaryModule('MAPA_GPS');
                    setPreviewMode('mobile');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Rutero Móvil Ejecutivo
                </button>
              )}
              {activePermissions.informesPdf && (
                <button
                  onClick={() => setNativePdfMode('ACTIVIDADES_EJECUTIVO')}
                  className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-amber-700 dark:text-amber-300 font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Reporte Ejecutivo PDF A4
                </button>
              )}
            </div>
          </aside>
        )}

        <main className="flex-1 w-full max-w-full min-h-[calc(100dvh-108px)] flex flex-col min-w-0 p-0 m-0">
          {activePrimaryModule === 'CLIENTES_ANALISIS_12M' ? (
            <CommercialPortfolioAnalysisView
              clients={cascadeAvailableClients}
              selectedClientId={effectiveCascade.effectiveClientId}
              onSelectClient={(clientId) =>
                setCascadeFilter((prev) => ({ ...prev, clientId }))
              }
              committedOpportunities={committedOpportunities}
              onScheduleOpportunityCommitment={handleScheduleOpportunityCommitment}
              onNavigateToClientOnMap={handleNavigateToClientOnMap}
              invoices={cascadeFilteredInvoices}
              currentUserName={currentUser.name}
              currentUserRole={latinaSession.rol}
              onRegisterInvoiceFollowUp={handleRegisterInvoiceFollowUp}
              onUpdateClientPhone={handleUpdateClientPhone}
              onOpenRegisterVisitModal={() => setShowProductionVisitModal(true)}
              externalOpenIntelligenceRequest={intelligenceOpenRequest}
            />
          ) : activePrimaryModule === 'COBRANZAS_CARTERA' ? (
            <ReceivablesCollectionsView
              invoices={cascadeFilteredInvoices}
              clients={clientPortfolio}
              scopeLabel={`${latinaSession.rol} — ${currentUser.name}`}
              currentUserName={currentUser.name}
              currentUserRole={latinaSession.rol}
              onRegisterInvoiceFollowUp={handleRegisterInvoiceFollowUp}
              onUpdateClientPhone={handleUpdateClientPhone}
              externalFilterRequest={receivablesFilterRequest}
            />
          ) : shouldShowDashboard ? (
            <AdminSupervisorDashboard
              currentUser={currentUser}
              agents={effectiveAgentsForMap}
              selectedAgentId={selectedAgentId}
              onSelectAgent={(id) => {
                setSelectedAgentId(id);
                const ag = agents[id];
                if (ag) {
                  recordAuditAction({
                    eventType: 'CONSULTA_CLIENTE',
                    detail: `Consulta de telemetría y rutero del ejecutivo ${ag.user.name} (${ag.user.zone}).`,
                    lat: ag.currentLocation.lat,
                    lng: ag.currentLocation.lng,
                  });
                }
              }}
              alerts={alerts}
              onResolveAlert={handleResolveAlert}
              onExportPDF={handleExportPDF}
              onOpenRegisterVisitModal={() => setShowProductionVisitModal(true)}
              onAddNewAlert={(a) => {
                setAlerts(cur => [a, ...cur]);
                setLatestToastAlert(a);
              }}
              customGeofences={customGeofences}
              onSaveGeofence={handleSaveGeofence}
              onDeleteGeofence={handleDeleteGeofence}
              onToggleGeofenceActive={handleToggleGeofenceActive}
              onAssignGeofenceToAgent={handleAssignGeofenceToAgent}
            />
          ) : (
            <AgentMobileView
              agentState={activeAgentForMobile}
              onToggleShift={(active) => handleToggleShift(activeAgentForMobile.user.id, active)}
              onUpdateVisitStatus={(vId, status, activityDetails) =>
                handleUpdateVisitStatus(activeAgentForMobile.user.id, vId, status, activityDetails)
              }
              onTriggerSOS={() => handleTriggerSOS(activeAgentForMobile.user.id)}
              onOpenReport={() => setShowReportsModal(true)}
              onOpenRegisterVisitModal={() => setShowProductionVisitModal(true)}
            />
          )}
        </main>
      </div>

      {/* Global Modals & Drawers */}
      {showLoginModal && (
        <LoginModal
          currentUser={currentUser}
          onSelectUser={(u) => {
            setCurrentUser(u);
            if (u.role === 'EJECUTIVO_VENTAS' || u.role === 'TRANSPORTISTA') {
              setSelectedAgentId(u.id);
              switchActiveCorporateRole('EJECUTIVO_VENTAS', u.name, u.id);
            } else if (u.role === 'SUPERVISOR_REGIONAL') {
              switchActiveCorporateRole('SUPERVISOR', u.name, u.id);
            } else {
              switchActiveCorporateRole('ADMINISTRADOR', u.name, u.id);
            }
          }}
          onClose={() => setShowLoginModal(false)}
        />
      )}

      {showReportsModal && (
        <ReportsModal
          agents={allAgentsList}
          alerts={alerts}
          onClose={() => setShowReportsModal(false)}
        />
      )}

      <AlertsDrawer
        isOpen={showAlertsDrawer}
        alerts={alerts}
        onClose={() => setShowAlertsDrawer(false)}
        onResolveAlert={handleResolveAlert}
        onTriggerSimulatedAlert={handleTriggerSimulatedAlert}
      />

      {/* Módulo 3: Bitácora Diaria Automática, Descarga y Consulta Histórica */}
      <AuditHistoryModal
        isOpen={isAuditHistoryOpen}
        onClose={closeAuditHistoryModal}
        onOpenNativePdfReport={() => {
          closeAuditHistoryModal();
          setNativePdfMode('HISTORIAL_BITACORA');
        }}
        executiveNames={allAgentsList.map((a) => a.user.name)}
      />

      {/* Módulo 4: Detector Anti-Fraude GPS y Alertas Jerárquicas (Supervisor+) */}
      <GpsAntiFraudModal
        onFocusExecutiveOnMap={(executiveId, lat, lng) => {
          if (agents[executiveId]) {
            setSelectedAgentId(executiveId);
          }
          setPreviewMode('dashboard');
          handleRecordGPSPoint(
            agents[executiveId] ? executiveId : selectedAgentId,
            lat,
            lng,
            0,
            3,
            'Coordenada auditada por Alerta Anti-Fraude GPS'
          );
        }}
        onOpenFraudPdfReport={() => setNativePdfMode('ALERTAS_UBICACION_GPS')}
      />

      {/* Módulo 5: Generador Nativo de Reportes PDF Estructurados y Autoajustables */}
      <NativePdfReportModal
        isOpen={nativePdfMode !== null}
        initialMode={nativePdfMode || 'ACTIVIDADES_EJECUTIVO'}
        selectedAgentId={selectedAgentId}
        agents={allAgentsList}
        alerts={alerts}
        auditLogs={auditLogs}
        fraudAlerts={gpsFraudAlerts}
        onClose={() => setNativePdfMode(null)}
      />

      {/* Modal Resumen Ejecutivo Consolidado (alcance jerárquico ERP en tiempo real) */}
      <ExecutiveSummaryModal
        isOpen={showExecutiveSummaryModal}
        data={executiveSummaryData}
        activePermissions={activePermissions}
        onClose={() => setShowExecutiveSummaryModal(false)}
        onNavigateToReceivables={(filter) => {
          setReceivablesFilterRequest({ filter: filter || 'ALL', token: Date.now() });
          setActivePrimaryModule('COBRANZAS_CARTERA');
        }}
        onNavigateToCommercialAnalysis={() => {
          setActivePrimaryModule('CLIENTES_ANALISIS_12M');
        }}
        onOpenAlertsOrFraud={() => {
          setShowCriticalAlertsModal(true);
        }}
        onOpenPdfPreview={() => setNativePdfMode('ACTIVIDADES_EJECUTIVO')}
        onOpenUiBuilder={() => openUiBuilderModal()}
      />

      {/* Modal Estado de Plataforma (ERP LatinaSoft, Google Maps 4-APIs, Telemetría GPS Flota) */}
      <PlatformStatusModal
        isOpen={showPlatformStatusModal}
        data={platformStatusData}
        activePermissions={activePermissions}
        onClose={() => setShowPlatformStatusModal(false)}
        onOpenTicConfig={() => openSysConfigModal()}
        onOpenAuditHistory={() => openAuditHistoryModal()}
      />

      {/* Modal Centro de Alertas Críticas (Anti-Fraude GPS + Operativas en Ruta reconciliadas) */}
      <CriticalAlertsModal
        isOpen={showCriticalAlertsModal}
        summary={unifiedCriticalAlerts}
        activePermissions={activePermissions}
        onClose={() => setShowCriticalAlertsModal(false)}
        onFocusOnMap={(executiveId, lat, lng) => {
          if (agents[executiveId]) {
            setSelectedAgentId(executiveId);
          }
          setActivePrimaryModule('MAPA_GPS');
          setPreviewMode('dashboard');
          handleRecordGPSPoint(
            agents[executiveId] ? executiveId : selectedAgentId,
            lat,
            lng,
            0,
            3,
            'Coordenada auditada desde Centro de Alertas Críticas'
          );
        }}
        onAcknowledgeFraudAlert={(fraudAlertId) => acknowledgeGpsFraudAlert(fraudAlertId)}
        onResolveOperationalAlert={(operationalAlertId) => handleResolveAlert(operationalAlertId)}
        onOpenFraudPdfReport={() => setNativePdfMode('ALERTAS_UBICACION_GPS')}
        onOpenFraudSimulatorModal={() => openGpsFraudDrawer()}
        onOpenAuditHistory={() => openAuditHistoryModal()}
      />

      {/* Módulo Producción: Registro Real de Visita en Ubicación Actual */}
      <ProductionVisitRegistrationModal
        isOpen={showProductionVisitModal}
        onClose={() => setShowProductionVisitModal(false)}
        currentLocation={activeAgentForMobile.currentLocation}
        existingVisits={activeAgentForMobile.visits}
        executiveId={activeAgentForMobile.user.id}
        executiveName={activeAgentForMobile.user.name}
        executiveZone={activeAgentForMobile.user.zone}
        onRegisterVisitInField={handleRegisterVisitInField}
      />
    </div>
  );
}
