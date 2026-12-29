/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useState, useEffect, useRef, useMemo } from 'react';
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
import { checkForAnomalies, calculateDistanceKm, hasShiftExceeded9Hours } from './utils/geoCalculations';
import { importWithRetry, lazyWithRetry } from './utils/lazyWithRetry';
import { sharedGeolocationHub } from './services/sharedGeolocationHub';
import {
  CommercialHierarchyNode,
  buildCommercialHierarchyTree,
  resolveHierarchyLevelAndProfile,
  resolveVisibleUsernamesForHierarchyScope,
} from './services/commercialHierarchyEngine';
import {
  normalizeFleetUserKey,
  resolveUnifiedFleetTelemetry,
} from './services/liveLocationService';
import {
  calculateRouteDistanceKmFromPoints,
  historyPointsToRoutePoints,
  persistedVisitToClientVisit,
} from './services/visitPersistenceService';
import {
  formatEcuadorLocalIso,
  formatEcuadorTimeHHMM,
  getEcuadorTodayDateString,
} from './utils/ecuadorTime';

import { CorporateLoginGate } from './components/CorporateLoginGate';
import { BackgroundTrackingGateModal } from './components/BackgroundTrackingGateModal';
import { GlobalErrorBoundary } from './components/GlobalErrorBoundary';
import type { NativeReportMode } from './components/NativePdfReportModal';

const UnifiedTopbar = lazyWithRetry(() =>
  import('./components/UnifiedTopbar').then((m) => ({ default: m.UnifiedTopbar }))
);
const AdminSupervisorDashboard = lazyWithRetry(() =>
  import('./components/AdminSupervisorDashboard').then((m) => ({ default: m.AdminSupervisorDashboard }))
);
const AgentMobileView = lazyWithRetry(() =>
  import('./components/AgentMobileView').then((m) => ({ default: m.AgentMobileView }))
);
const LoginModal = lazyWithRetry(() =>
  import('./components/LoginModal').then((m) => ({ default: m.LoginModal }))
);
const ReportsModal = lazyWithRetry(() =>
  import('./components/ReportsModal').then((m) => ({ default: m.ReportsModal }))
);
const AlertsDrawer = lazyWithRetry(() =>
  import('./components/AlertsDrawer').then((m) => ({ default: m.AlertsDrawer }))
);
const SystemConfigModal = lazyWithRetry(() =>
  import('./components/SystemConfigModal').then((m) => ({ default: m.SystemConfigModal }))
);
const AuditHistoryModal = lazyWithRetry(() =>
  import('./components/AuditHistoryModal').then((m) => ({ default: m.AuditHistoryModal }))
);
const GpsAntiFraudModal = lazyWithRetry(() =>
  import('./components/GpsAntiFraudModal').then((m) => ({ default: m.GpsAntiFraudModal }))
);
const AdminUiBuilderModal = lazyWithRetry(() =>
  import('./components/AdminUiBuilderModal').then((m) => ({ default: m.AdminUiBuilderModal }))
);
const NativePdfReportModal = lazyWithRetry(() =>
  import('./components/NativePdfReportModal').then((m) => ({ default: m.NativePdfReportModal }))
);
const ProductionVisitRegistrationModal = lazyWithRetry(() =>
  import('./components/ProductionVisitRegistrationModal').then((m) => ({
    default: m.ProductionVisitRegistrationModal,
  }))
);
const HierarchyCascadeBar = lazyWithRetry(() =>
  import('./components/HierarchyCascadeBar').then((m) => ({ default: m.HierarchyCascadeBar }))
);
const CommercialPortfolioAnalysisView = lazyWithRetry(() =>
  import('./components/CommercialPortfolioAnalysisView').then((m) => ({
    default: m.CommercialPortfolioAnalysisView,
  }))
);
const ReceivablesCollectionsView = lazyWithRetry(() =>
  import('./components/ReceivablesCollectionsView').then((m) => ({
    default: m.ReceivablesCollectionsView,
  }))
);
const ImpersonationStatusBar = lazyWithRetry(() =>
  import('./components/ImpersonationStatusBar').then((m) => ({ default: m.ImpersonationStatusBar }))
);
const RolePermissionsConfigDrawer = lazyWithRetry(() =>
  import('./components/RolePermissionsConfigDrawer').then((m) => ({
    default: m.RolePermissionsConfigDrawer,
  }))
);
const SuperAdminUserAccessModal = lazyWithRetry(() =>
  import('./components/SuperAdminUserAccessModal').then((m) => ({
    default: m.SuperAdminUserAccessModal,
  }))
);
const VitalControlHubBar = lazyWithRetry(() =>
  import('./components/VitalControlHubBar').then((m) => ({ default: m.VitalControlHubBar }))
);
const ExecutiveSummaryModal = lazyWithRetry(() =>
  import('./components/ExecutiveSummaryModal').then((m) => ({ default: m.ExecutiveSummaryModal }))
);
const PlatformStatusModal = lazyWithRetry(() =>
  import('./components/PlatformStatusModal').then((m) => ({ default: m.PlatformStatusModal }))
);
const CriticalAlertsModal = lazyWithRetry(() =>
  import('./components/CriticalAlertsModal').then((m) => ({ default: m.CriticalAlertsModal }))
);
const DeviceTelemetryConfigModal = lazyWithRetry(() =>
  import('./components/DeviceTelemetryConfigModal').then((m) => ({
    default: m.DeviceTelemetryConfigModal,
  }))
);
const CoordinatesBaseExportModal = lazyWithRetry(() =>
  import('./components/CoordinatesBaseExportModal').then((m) => ({
    default: m.CoordinatesBaseExportModal,
  }))
);
import {
  WeeklyRuteroItem,
  actualizarGestionRutero,
} from './services/weeklyRuteroService';
import { computeExecutiveSummaryData } from './services/executiveSummaryEngine';
import {
  buildUnifiedCriticalAlerts,
  computePlatformStatusData,
} from './services/platformAndAlertsEngine';
import {
  RouteActivityUpdatePayload,
  buildInvoiceFollowUpFromVisitCollection,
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
  applyCollectionPaymentToClientPortfolio,
  applyInvoiceFollowUpToCollection,
  filterInvoicesByCascade,
  filterPortfolioByCascade,
  loadClientPortfolioFromCache,
  loadCommittedOpportunitiesFromCache,
  loadReceivableInvoicesFromCache,
  resolveEffectiveCascadeFilter,
  saveClientPortfolioToCache,
  saveCommittedOpportunitiesToCache,
  saveReceivableInvoicesToCache,
  syncCommercialEventToLatinaWebApi,
} from './services/commercialIntelligenceEngine';
import {
  ClientDataUpdatePayload,
  applyClientUpdateToAgents,
  applyClientUpdateToInvoices,
  applyClientUpdateToPortfolio,
  normalizeToOfficialClientType,
} from './services/clientCatalogEngine';
import {
  buildUserProfileFromSession,
  ensureAgentStateForSession,
  resolveInitialPrimaryModuleForProfile,
} from './services/userSessionRuntimeEngine';
import {
  CreateRealClientInput,
  CreateRealInvoiceInput,
  createNewRealClientRecord,
  createNewRealInvoiceRecord,
  createStandbyAgentForUser,
} from './services/realtimeSyncEngine';
import { CustomGeofence } from './types';
import { RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';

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

const STANDBY_SESSION_USER: User = {
  id: 'pending-session',
  name: 'Sesión Corporativa',
  email: '',
  role: 'DIRECTOR_GENERAL',
  phone: '',
  zone: 'Nacional',
  avatar: '',
  shiftActive: false,
};

function LazySystemModals() {
  const {
    isSysConfigOpen,
    isUiBuilderOpen,
    isRolePermissionsDrawerOpen,
    isUserAccessModalOpen,
    isDeviceTelemetryModalOpen,
    canExportCoordinatesBase,
    isCoordinatesExportModalOpen,
  } = useGeoLatinaSystem();

  return (
    <Suspense fallback={null}>
      {isSysConfigOpen && (
        <GlobalErrorBoundary compact scopeName="Herramientas y Diagnóstico TIC">
          <SystemConfigModal />
        </GlobalErrorBoundary>
      )}
      {isUiBuilderOpen && (
        <GlobalErrorBoundary compact scopeName="Editor de Plataforma">
          <AdminUiBuilderModal />
        </GlobalErrorBoundary>
      )}
      {isRolePermissionsDrawerOpen && (
        <GlobalErrorBoundary compact scopeName="Configuración de Permisos">
          <RolePermissionsConfigDrawer />
        </GlobalErrorBoundary>
      )}
      {isUserAccessModalOpen && (
        <GlobalErrorBoundary compact scopeName="Módulo de Usuarios">
          <SuperAdminUserAccessModal />
        </GlobalErrorBoundary>
      )}
      {isDeviceTelemetryModalOpen && (
        <GlobalErrorBoundary compact scopeName="Herramientas — Telemetría y Dispositivo">
          <DeviceTelemetryConfigModal />
        </GlobalErrorBoundary>
      )}
      {canExportCoordinatesBase && isCoordinatesExportModalOpen && (
        <GlobalErrorBoundary compact scopeName="Base de Coordenadas GPS">
          <CoordinatesBaseExportModal />
        </GlobalErrorBoundary>
      )}
    </Suspense>
  );
}

export default function App() {
  return (
    <GeoLatinaSystemProvider>
      <GeoLatinaApplicationCore />
      <LazySystemModals />
    </GeoLatinaSystemProvider>
  );
}

function GeoLatinaApplicationCore() {
  const {
    user: latinaSession,
    realUser,
    isSuperAdmin,
    isImpersonating,
    managedUsers,
    liveFleetByUser,
    liveLocations,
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
    isGpsFraudDrawerOpen,
    openAuditHistoryModal,
    closeAuditHistoryModal,
    openGpsFraudDrawer,
    acknowledgeGpsFraudAlert,
    openSysConfigModal,
    openUiBuilderModal,
    recordAuditAction,
    evaluateAndRecordGpsSample,
    switchActiveCorporateRole,
    realtimeSnapshot,
    realtimeStatus,
    publishRealtimeEvent,
    selectedRouteDate,
    dbRouteHistoryByUser,
    fetchUserRouteHistory,
    persistedVisits,
    offlineQueueCounts,
    isFlushingOfflineQueue,
    flushOfflineQueueNow,
    isBackgroundTrackingGateRequired,
    buildPreviewTrackingSessionConfig,
    completeBackgroundTrackingGate,
    isStopRouteModalOpen,
    closeStopRouteModal,
    stopActiveRouteTracking,
    logoutLatinaSession,
  } = useGeoLatinaSystem();

  const [selectedJefeId, setSelectedJefeId] = useState<string>('ALL');
  const [selectedHierarchyUsername, setSelectedHierarchyUsername] = useState<string | null>(null);
  const [isViewAllFleetMode, setIsViewAllFleetMode] = useState<boolean>(true);

  const [dismissedSyncNotice, setDismissedSyncNotice] = useState<boolean>(false);

  // Indicador discreto cuando el dispositivo está sin conexión a internet
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  useEffect(() => {
    const onOnline = () => setIsBrowserOnline(true);
    const onOffline = () => setIsBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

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

  // Current user state (Neutral standby until corporate Syspro session hydrates — zero mock users)
  const [currentUser, setCurrentUser] = useState<User>(() => {
    const saved = safeStorageGet('geo_latina_user');
    if (saved) {
      try {
        return sanitizeStoredUser(JSON.parse(saved), STANDBY_SESSION_USER);
      } catch {
        /* ignore */
      }
    }
    return STANDBY_SESSION_USER;
  });

  // Nota: purgeLegacyDemoCachesOnce() ya se ejecuta una sola vez de forma segura en GeoLatinaSystemProvider.

  // Custom Geofences state (inicio real desde 0, sincronizado con servidor)
  const [customGeofences, setCustomGeofences] = useState<CustomGeofence[]>([]);

  // Agents live state (inicio real desde 0, sincronizado con servidor)
  const [agents, setAgents] = useState<Record<string, AgentRealTimeState>>({});

  // Focused agent for map/reports
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');

  // Alerts (inicio real desde 0, sincronizado con servidor)
  const [alerts, setAlerts] = useState<SuspiciousAlert[]>([]);

  // Latest toast alert for immediate push banner
  const [latestToastAlert, setLatestToastAlert] = useState<SuspiciousAlert | null>(null);

  // Modals
  const [showLoginModal, setShowLoginModal] = useState<boolean>(false);
  const [showReportsModal, setShowReportsModal] = useState<boolean>(false);
  const [showAlertsDrawer, setShowAlertsDrawer] = useState<boolean>(false);
  const [nativePdfMode, setNativePdfMode] = useState<NativeReportMode | null>(null);
  const [showProductionVisitModal, setShowProductionVisitModal] = useState<boolean>(false);
  const [prefilledRuteroVisitItem, setPrefilledRuteroVisitItem] =
    useState<WeeklyRuteroItem | null>(null);
  const [ruteroRefreshSignal, setRuteroRefreshSignal] = useState<number>(0);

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

  // Sincronizar identidad real de Syspro, estado de agente aislado y alcance jerárquico al iniciar sesión o cambiar de perfil
  useEffect(() => {
    if (!latinaSession) return;
    const nextUser = buildUserProfileFromSession(latinaSession, []);
    setCurrentUser(nextUser);

    if (nextUser.role === 'EJECUTIVO_VENTAS' || nextUser.role === 'TRANSPORTISTA') {
      let newlyCreatedAgent: AgentRealTimeState | null = null;
      setAgents((prev) => {
        const nextAgents = ensureAgentStateForSession(prev, latinaSession, nextUser, {
          startEmptyVisits: true,
        });
        if (nextAgents !== prev && nextAgents[nextUser.id]) {
          newlyCreatedAgent = nextAgents[nextUser.id];
        }
        return nextAgents;
      });
      if (newlyCreatedAgent) {
        queueMicrotask(() => {
          if (newlyCreatedAgent) {
            publishRealtimeEvent('AGENT_UPSERT', { agent: newlyCreatedAgent });
          }
        });
      }
      setSelectedAgentId(nextUser.id);
    } else if (
      activeImpersonation?.profileId === 'EJECUTIVO_VENTAS' &&
      activeImpersonation.specificUserId &&
      agents[activeImpersonation.specificUserId]
    ) {
      setSelectedAgentId(activeImpersonation.specificUserId);
    }

    setCascadeFilter({ supervisorId: 'ALL', executiveId: 'ALL', clientId: 'ALL' });
    setSelectedHierarchyUsername(null);
    setSelectedJefeId('ALL');
    setIsViewAllFleetMode(!isImpersonating && activeProfileId === 'SUPER_ADMIN');
    setIntelligenceOpenRequest(null);
    setReceivablesFilterRequest(null);
    setPreviewMode(activeProfileId === 'EJECUTIVO_VENTAS' ? 'auto' : 'dashboard');
    setActivePrimaryModule(resolveInitialPrimaryModuleForProfile(activeProfileId));
  }, [
    latinaSession?.timestamp,
    latinaSession?.rol,
    latinaSession?.usuario,
    latinaSession?.mappedGeoLatinaUserId,
    activeProfileId,
    isImpersonating,
    activeImpersonation?.specificUserId,
  ]);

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

  // ERP/CRM: Cartera de Clientes, Facturas y Compromisos (inicio limpio desde 0 + sincronización real en vivo)
  const [clientPortfolio, setClientPortfolio] = useState<ClientPortfolioRecord[]>([]);
  const [receivableInvoices, setReceivableInvoices] = useState<ReceivableInvoiceRecord[]>([]);
  const [committedOpportunities, setCommittedOpportunities] = useState<Record<string, string>>({});

  // Aplicar actualizaciones entrantes del servidor en tiempo real (Web / Android / iOS)
  const lastAppliedRealtimeRevRef = useRef<number>(-1);
  useEffect(() => {
    if (realtimeSnapshot.revision === lastAppliedRealtimeRevRef.current) return;
    lastAppliedRealtimeRevRef.current = realtimeSnapshot.revision;
    setAgents(realtimeSnapshot.agents || {});
    setClientPortfolio(realtimeSnapshot.clients || []);
    setReceivableInvoices(realtimeSnapshot.invoices || []);
    setAlerts(realtimeSnapshot.alerts || []);
    setCustomGeofences(realtimeSnapshot.geofences || []);
    setCommittedOpportunities(realtimeSnapshot.committedOpportunities || {});
  }, [realtimeSnapshot]);

  const handleUpdateClientPhone = (clientId: string, newFormattedPhone: string) => {
    const cleanPhone = newFormattedPhone.trim();
    if (!clientId || !cleanPhone) return;
    let updatedTarget: ClientPortfolioRecord | null = null;
    setClientPortfolio((prev) => {
      const updated = prev.map((cli) => {
        if (cli.id === clientId) {
          updatedTarget = { ...cli, contactoTelefono: cleanPhone };
          return updatedTarget;
        }
        return cli;
      });
      try {
        safeStorageSet(ERP_PORTFOLIO_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // noop
      }
      return updated;
    });
    if (updatedTarget) {
      publishRealtimeEvent('CLIENT_UPSERT', { client: updatedTarget });
    }
  };

  // Crear un cliente real desde cero y sincronizar al instante con todos los dispositivos
  const handleCreateClient = (
    input: Omit<
      CreateRealClientInput,
      'supervisorId' | 'supervisorName' | 'executiveId' | 'executiveName'
    >
  ): ClientPortfolioRecord => {
    const supId =
      effectiveCascade.effectiveSupervisorId !== 'ALL'
        ? effectiveCascade.effectiveSupervisorId
        : effectiveCascade.availableSupervisors[0]?.id || 'UNASSIGNED';
    const supName =
      effectiveCascade.availableSupervisors.find((s) => s.id === supId)?.name ||
      'Dirección Comercial';
    const execId =
      currentUser.role === 'EJECUTIVO_VENTAS' || currentUser.role === 'TRANSPORTISTA'
        ? currentUser.id
        : effectiveCascade.effectiveExecutiveId !== 'ALL'
        ? effectiveCascade.effectiveExecutiveId
        : currentUser.id;
    const execName =
      currentUser.role === 'EJECUTIVO_VENTAS' || currentUser.role === 'TRANSPORTISTA'
        ? currentUser.name
        : effectiveCascade.availableExecutives.find((e) => e.id === execId)?.name ||
          currentUser.name;

    const created = createNewRealClientRecord({
      ...input,
      supervisorId: supId,
      supervisorName: supName,
      executiveId: execId,
      executiveName: execName,
    });

    setClientPortfolio((prev) => {
      const next = [created, ...prev];
      saveClientPortfolioToCache(next);
      return next;
    });

    publishRealtimeEvent('CLIENT_UPSERT', { client: created });
    recordAuditAction({
      eventType: 'CONSULTA_CLIENTE',
      alertState: 'NORMAL',
      lat: created.lat,
      lng: created.lng,
      detail: `[NUEVO CLIENTE REGISTRADO] "${created.nombreComercial}" (RUC: ${created.ruc}) · Tipo: ${created.sector} · Cupo: $${created.cupoCreditoUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}.`,
    });

    return created;
  };

  // Crear una factura real por cobrar desde cero y sincronizar en tiempo real
  const handleCreateInvoice = (
    input: Omit<
      CreateRealInvoiceInput,
      'supervisorId' | 'supervisorName' | 'executiveId' | 'executiveName'
    >
  ): ReceivableInvoiceRecord => {
    const matchedClient = input.clientId
      ? clientPortfolio.find((c) => c.id === input.clientId)
      : clientPortfolio.find((c) => c.ruc === input.clientRuc.trim());

    const supId =
      matchedClient?.supervisorId ||
      (effectiveCascade.effectiveSupervisorId !== 'ALL'
        ? effectiveCascade.effectiveSupervisorId
        : effectiveCascade.availableSupervisors[0]?.id || 'UNASSIGNED');
    const supName =
      matchedClient?.supervisorName ||
      effectiveCascade.availableSupervisors.find((s) => s.id === supId)?.name ||
      'Dirección Comercial';
    const execId =
      matchedClient?.executiveId ||
      (currentUser.role === 'EJECUTIVO_VENTAS'
        ? currentUser.id
        : effectiveCascade.effectiveExecutiveId !== 'ALL'
        ? effectiveCascade.effectiveExecutiveId
        : currentUser.id);
    const execName = matchedClient?.executiveName || currentUser.name;

    const created = createNewRealInvoiceRecord({
      ...input,
      clientId: matchedClient?.id || input.clientId,
      supervisorId: supId,
      supervisorName: supName,
      executiveId: execId,
      executiveName: execName,
      zone: matchedClient?.ciudad || currentUser.zone || 'Matriz Guayaquil',
    });

    setReceivableInvoices((prev) => {
      const next = [created, ...prev];
      saveReceivableInvoicesToCache(next);
      return next;
    });

    publishRealtimeEvent('INVOICE_UPSERT', { invoice: created });
    recordAuditAction({
      eventType: 'CONSULTA_CLIENTE',
      alertState: 'NORMAL',
      detail: `[NUEVA FACTURA POR COBRAR] ${created.invoiceNumber} — "${created.clientName}" (RUC: ${created.clientRuc}) · Monto: $${created.originalAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} · Vence: ${created.dueDate}.`,
    });

    return created;
  };

  // Shared Geolocation Hub unsubscribe ref (un solo watchPosition por sesión)
  const geoUnsubRef = useRef<(() => void) | null>(null);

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
    publishRealtimeEvent('GEOFENCE_UPSERT', { geofence });
    recordAuditAction({
      eventType: 'CAMBIO_RUTA',
      detail: `Geocerca corporativa guardada/actualizada: "${geofence.name}" (${geofence.type}).`,
      lat: geofence.center?.lat,
      lng: geofence.center?.lng,
    });
  };

  const handleDeleteGeofence = (id: string) => {
    setCustomGeofences(prev => prev.filter(g => g.id !== id));
    publishRealtimeEvent('GEOFENCE_DELETE', { id });
    recordAuditAction({
      eventType: 'CAMBIO_RUTA',
      detail: `Geocerca eliminada (ID: ${id}).`,
    });
  };

  const handleToggleGeofenceActive = (id: string, active: boolean) => {
    let updatedGeofence: CustomGeofence | null = null;
    setCustomGeofences(prev => prev.map(g => {
      if (g.id === id) {
        updatedGeofence = { ...g, active };
        return updatedGeofence;
      }
      return g;
    }));
    queueMicrotask(() => {
      if (updatedGeofence) {
        publishRealtimeEvent('GEOFENCE_UPSERT', { geofence: updatedGeofence });
      }
    });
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

  // Real GPS hardware integration via SharedGeolocationHub (single watchPosition per session + <= 80m filter)
  useEffect(() => {
    const isAgent = currentUser.role === 'EJECUTIVO_VENTAS' || currentUser.role === 'TRANSPORTISTA';
    const agentData = agents[currentUser.id];

    if (isAgent && agentData?.currentStatus !== 'inactivo') {
      geoUnsubRef.current = sharedGeolocationHub.subscribe({
        id: 'AppCore',
        onPosition: (sample) => {
          setGpsPermissionDenied(false);
          handleRecordGPSPoint(
            currentUser.id,
            sample.lat,
            sample.lng,
            sample.speedKmh,
            sample.accuracy,
            undefined,
            sample.altitudeAccuracy,
            sample.timestampMs
          );
        },
        onError: (error) => {
          if (error.code === 1) {
            setGpsPermissionDenied(true);
          }
          console.warn('GPS hardware access warning:', error.message);
        },
      });
    } else if (geoUnsubRef.current) {
      geoUnsubRef.current();
      geoUnsubRef.current = null;
    }

    return () => {
      if (geoUnsubRef.current) {
        geoUnsubRef.current();
        geoUnsubRef.current = null;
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

    let detectedAnomaly: SuspiciousAlert | null = null;
    let emittedPoint: { point: RoutePoint; todayKm: number; agent: AgentRealTimeState } | null = null;

    setAgents(prev => {
      const targetAgent =
        prev[agentId] || (agentId === currentUser.id ? createStandbyAgentForUser(currentUser) : null);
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

      const prevLoc = targetAgent.currentLocation || { lat, lng };
      const addedKm = calculateDistanceKm(prevLoc.lat, prevLoc.lng, lat, lng);

      const updatedHistory = [...(targetAgent.routeHistory || []), newPoint];
      const updatedKm = parseFloat(((targetAgent.todayKm || 0) + addedKm).toFixed(2));

      const anomaly = checkForAnomalies(
        newPoint,
        updatedHistory,
        targetAgent.assignedGeofence,
        targetAgent.user.id,
        targetAgent.user.name,
        targetAgent.user.zone
      );

      if (anomaly) {
        detectedAnomaly = anomaly;
      }

      const updatedAgent: AgentRealTimeState = {
        ...targetAgent,
        currentLocation: { lat, lng },
        speed,
        todayKm: updatedKm,
        lastPing: 'En este instante',
        routeHistory: updatedHistory,
      };
      emittedPoint = { point: newPoint, todayKm: updatedKm, agent: updatedAgent };

      return {
        ...prev,
        [agentId]: updatedAgent,
      };
    });

    queueMicrotask(() => {
      if (detectedAnomaly) {
        const a = detectedAnomaly;
        setAlerts(cur => [a, ...cur]);
        setLatestToastAlert(a);
        publishRealtimeEvent('ALERT_UPSERT', { alert: a });
      }
      if (emittedPoint) {
        publishRealtimeEvent('GPS_POINT', {
          agentId,
          point: emittedPoint.point,
          todayKm: emittedPoint.todayKm,
          agent: emittedPoint.agent,
        });
      }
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
      const triggeredAlerts: SuspiciousAlert[] = [];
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
              agentName: agent.user?.name || 'Ejecutivo',
              type: 'CIERRE_AUTO_9H',
              severity: 'alta',
              timestamp: new Date().toISOString(),
              lat: agent.currentLocation?.lat ?? -2.1709,
              lng: agent.currentLocation?.lng ?? -79.9224,
              description: `⚠️ Cierre automático de jornada: El ejecutivo ${agent.user?.name || 'Ejecutivo'} completó el límite de 9 horas de jornada continua. Sistema procedió al cierre automático obligatorio.`,
              resolved: false,
              zone: agent.user?.zone || 'Nacional',
            };

            triggeredAlerts.push(autoAlert);
          }
        });

        return changed ? next : prev;
      });

      queueMicrotask(() => {
        if (triggeredAlerts.length > 0) {
          setAlerts(cur => [...triggeredAlerts, ...cur]);
          setLatestToastAlert(triggeredAlerts[0]);
        }
      });
    };

    const interval = setInterval(check9HourLimit, 15000);
    return () => clearInterval(interval);
  }, []);

  // Toggle shift on/off for agent
  const handleToggleShift = (agentId: string, active: boolean) => {
    const ag = agents[agentId] || (agentId === currentUser.id ? createStandbyAgentForUser(currentUser) : null);
    if (ag) {
      recordAuditAction({
        eventType: 'CAMBIO_RUTA',
        detail: `${active ? 'Inicio' : 'Finalización'} de jornada laboral en ruta por ${ag.user.name}.`,
        lat: ag.currentLocation.lat,
        lng: ag.currentLocation.lng,
      });
    }
    let emittedAgent: AgentRealTimeState | null = null;
    setAgents(prev => {
      const target =
        prev[agentId] || (agentId === currentUser.id ? createStandbyAgentForUser(currentUser) : null);
      if (!target) return prev;
      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const updatedAgent: AgentRealTimeState = {
        ...target,
        currentStatus: active ? 'activo_ruta' : 'finalizado',
        shiftStartTimestamp: active ? (target.shiftStartTimestamp || Date.now()) : target.shiftStartTimestamp,
        activeShiftStartTime: active ? (target.activeShiftStartTime || nowStr) : target.activeShiftStartTime,
        shiftEndTime: active ? undefined : nowStr,
      };
      emittedAgent = updatedAgent;
      return {
        ...prev,
        [agentId]: updatedAgent,
      };
    });
    queueMicrotask(() => {
      if (emittedAgent) {
        publishRealtimeEvent('AGENT_UPSERT', { agent: emittedAgent });
      }
    });
  };

  // Simulate 9-hour limit reached for testing/demonstration
  const handleSimulate9HourLimit = (agentId: string) => {
    let generatedAlert: SuspiciousAlert | null = null;
    setAgents(prev => {
      const target = prev[agentId];
      if (!target) return prev;
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      generatedAlert = {
        id: `cierre-9h-${Date.now()}-${agentId}`,
        agentId,
        agentName: target.user?.name || 'Ejecutivo',
        type: 'CIERRE_AUTO_9H',
        severity: 'alta',
        timestamp: new Date().toISOString(),
        lat: target.currentLocation?.lat ?? -2.1709,
        lng: target.currentLocation?.lng ?? -79.9224,
        description: `⚠️ Cierre automático de jornada: El ejecutivo ${target.user?.name || 'Ejecutivo'} cumplió el límite reglamentario de 9 horas continuas. La jornada se ha cerrado automáticamente.`,
        resolved: false,
        zone: target.user?.zone || 'Nacional',
      };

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

    queueMicrotask(() => {
      if (generatedAlert) {
        const alertToSet = generatedAlert;
        setAlerts(cur => [alertToSet, ...cur]);
        setLatestToastAlert(alertToSet);
      }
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
      const invRef = activityDetails?.cobranza?.invoiceNumber
        ? ` (${activityDetails.cobranza.invoiceNumber})`
        : '';
      recordAuditAction({
        eventType: 'VISITA_CLIENTE',
        detail: `Cliente "${visSnap.name}" actualizado a estado [${status.toUpperCase()}] por ${agSnap.user.name}.${
          actLabel ? ` Actividades: ${actLabel}.` : ''
        }${saleAmt ? ` Venta: $${saleAmt.toLocaleString()}` : ''}${
          collAmt ? ` Cobro: $${collAmt.toLocaleString()}${invRef}` : ''
        }`,
        lat: visSnap.lat,
        lng: visSnap.lng,
        alertState: 'NORMAL',
      });
    }

    if (
      status === 'completada' &&
      activityDetails?.cobranza?.invoiceId &&
      activityDetails.cobranza.montoCobrado > 0
    ) {
      const matchedInvoice = receivableInvoices.find(
        (inv) => inv.id === activityDetails.cobranza?.invoiceId
      );
      if (matchedInvoice) {
        handleRegisterInvoiceFollowUp(
          buildInvoiceFollowUpFromVisitCollection({
            invoice: matchedInvoice,
            paidAmountUsd: activityDetails.cobranza.montoCobrado,
            paymentMethod: activityDetails.cobranza.metodoPago,
            receiptNumber: activityDetails.cobranza.numeroRecibo,
            officialReceiptCode: activityDetails.cobranza.receiptNumber,
            notes: activityDetails.cobranza.observaciones || activityDetails.notes,
            clientAddress: visSnap?.reverseGeocodedAddress || visSnap?.address,
          })
        );
      }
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

      const updatedAgent: AgentRealTimeState = {
        ...target,
        currentStatus: status === 'en_visita' ? 'en_cliente' : (target.currentStatus === 'en_cliente' && status === 'completada' ? 'activo_ruta' : target.currentStatus),
        visits: updatedVisits,
      };
      queueMicrotask(() => {
        publishRealtimeEvent('AGENT_UPSERT', { agent: updatedAgent });
      });

      return {
        ...prev,
        [agentId]: updatedAgent,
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
    publishRealtimeEvent('ALERT_UPSERT', { alert: sosAlert });
  };

  // Resolve alert
  const handleResolveAlert = (alertId: string) => {
    const resolvedAt = new Date().toISOString();
    setAlerts(prev => prev.map(a => {
      if (a.id === alertId) {
        return {
          ...a,
          resolved: true,
          resolvedBy: currentUser.name,
          resolvedAt,
        };
      }
      return a;
    }));
    publishRealtimeEvent('ALERT_RESOLVE', {
      alertId,
      resolvedBy: currentUser.name,
      resolvedAt,
    });
  };

  // Trigger manual alert (only if an agent exists)
  const handleTriggerSimulatedAlert = (type: AlertType) => {
    const ag = agents[selectedAgentId] || Object.values(agents)[0];
    if (!ag) return;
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
    publishRealtimeEvent('ALERT_UPSERT', { alert: newAlert });
  };

  // Export PDF helper: opens native auto-fitting A4 PDF preview AND triggers existing report generator
  const handleExportPDF = (agentId: string) => {
    const ag = agents[agentId] || agents[selectedAgentId] || Object.values(agents)[0] || createStandbyAgentForUser(currentUser);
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

    void importWithRetry(() => import('./services/pdfReportGenerator')).then(({ generateDailyPDFReport }) => {
      generateDailyPDFReport({
        report: {
          agentId: ag.user.id,
          agentName: ag.user.name,
          role: ag.user.role,
          date: getEcuadorTodayDateString(),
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
          supervisorSignature:
            effectiveCascade.availableSupervisors[0]?.name ||
            'Supervisión Comercial - Industrial Latina S.A.',
        },
        visits: ag.visits,
        alerts: agentAlerts,
        routePoints: ag.routeHistory,
        zoneName: ag.user.zone,
      });
    });
  };

  // Production Visit Registration handler (creates or closes a real field visit with GPS & Reverse Geocoding)
  const handleRegisterVisitInField = (visitRecord: ClientVisit, isNewVisit: boolean) => {
    const targetAgentId = isSupervisorRole
      ? (selectedAgentId && agents[selectedAgentId] ? selectedAgentId : currentUser.id)
      : currentUser.id;

    setAgents((prev) => {
      const existing = prev[targetAgentId];
      const baseAgent: AgentRealTimeState = existing || {
        ...createStandbyAgentForUser(currentUser),
        currentStatus: 'activo_ruta',
        lastPing: 'En este instante',
        shiftStartTimestamp: Date.now(),
        activeShiftStartTime: formatEcuadorTimeHHMM(),
      };

      const newPoint: RoutePoint = {
        lat: visitRecord.lat,
        lng: visitRecord.lng,
        timestamp: formatEcuadorLocalIso(),
        speed: visitRecord.arrivalSpeedKmh || 0,
        accuracy: visitRecord.gpsAccuracyMeters || 4.2,
        status: 'stopped',
        address: visitRecord.reverseGeocodedAddress || visitRecord.address,
      };

      const addedKm =
        baseAgent.routeHistory.length > 0
          ? calculateDistanceKm(
              baseAgent.currentLocation.lat,
              baseAgent.currentLocation.lng,
              visitRecord.lat,
              visitRecord.lng
            )
          : 0;

      const updatedVisits = isNewVisit
        ? [...baseAgent.visits, visitRecord]
        : baseAgent.visits.map((v) => (v.id === visitRecord.id ? visitRecord : v));

      const updatedAgent: AgentRealTimeState = {
        ...baseAgent,
        currentStatus: 'activo_ruta',
        currentLocation: { lat: visitRecord.lat, lng: visitRecord.lng },
        lastPing: 'En este instante',
        todayKm: parseFloat(((baseAgent.todayKm || 0) + addedKm).toFixed(2)),
        routeHistory: [...(baseAgent.routeHistory || []), newPoint],
        visits: updatedVisits,
      };

      queueMicrotask(() => {
        publishRealtimeEvent('AGENT_UPSERT', { agent: updatedAgent });
      });

      return {
        ...prev,
        [targetAgentId]: updatedAgent,
      };
    });
    setSelectedAgentId(targetAgentId);

    // Sincronizar automáticamente la factura cobrada y el cupo de cartera del cliente
    if (visitRecord.cobranza?.invoiceId && visitRecord.cobranza.montoCobrado > 0) {
      const matchedInvoice = receivableInvoices.find(
        (inv) => inv.id === visitRecord.cobranza?.invoiceId
      );
      if (matchedInvoice) {
        handleRegisterInvoiceFollowUp(
          buildInvoiceFollowUpFromVisitCollection({
            invoice: matchedInvoice,
            paidAmountUsd: visitRecord.cobranza.montoCobrado,
            paymentMethod: visitRecord.cobranza.metodoPago,
            receiptNumber:
              visitRecord.cobranza.numeroRecibo || visitRecord.invoiceOrReceiptNumber,
            officialReceiptCode: visitRecord.cobranza.receiptNumber,
            notes: visitRecord.cobranza.observaciones || visitRecord.notes,
            clientAddress: visitRecord.reverseGeocodedAddress || visitRecord.address,
          })
        );
      }
    }

    // Sincronizar también cambios en datos maestros del cliente (ej. tipo de cliente oficial, teléfono, contacto)
    if (visitRecord.clientType) {
      const normalizedType = normalizeToOfficialClientType(visitRecord.clientType);
      setClientPortfolio((prevClients) => {
        const nextClients = applyClientUpdateToPortfolio(prevClients, {
          visitId: visitRecord.id,
          previousRuc: visitRecord.clientRuc,
          previousName: visitRecord.name,
          name: visitRecord.name,
          companyName: visitRecord.companyName,
          clientRuc: visitRecord.clientRuc || '',
          clientType: normalizedType,
          contactPerson: visitRecord.contactPerson,
          phone: visitRecord.phone,
          address: visitRecord.reverseGeocodedAddress || visitRecord.address,
          lat: visitRecord.lat,
          lng: visitRecord.lng,
        });
        saveClientPortfolioToCache(nextClients);
        return nextClients;
      });
    }
  };

  // Actualizar datos maestros del cliente desde la visita en campo (sincroniza rutero, cartera y facturas)
  const handleUpdateClientData = (payload: ClientDataUpdatePayload) => {
    const cleanType = normalizeToOfficialClientType(payload.clientType);
    const normalizedPayload: ClientDataUpdatePayload = {
      ...payload,
      clientType: cleanType,
    };

    setAgents((prevAgents) => applyClientUpdateToAgents(prevAgents, normalizedPayload));

    setClientPortfolio((prevClients) => {
      const nextClients = applyClientUpdateToPortfolio(prevClients, normalizedPayload);
      saveClientPortfolioToCache(nextClients);
      return nextClients;
    });

    setReceivableInvoices((prevInvoices) => {
      const nextInvoices = applyClientUpdateToInvoices(prevInvoices, normalizedPayload);
      saveReceivableInvoicesToCache(nextInvoices);
      return nextInvoices;
    });

    publishRealtimeEvent('CLIENT_UPDATE', { update: normalizedPayload });

    recordAuditAction({
      eventType: 'CONSULTA_CLIENTE',
      alertState: 'NORMAL',
      detail: `[ACTUALIZACIÓN DE CLIENTE EN RUTA] "${normalizedPayload.name}" (RUC: ${normalizedPayload.clientRuc}) · Tipo: ${cleanType}${
        normalizedPayload.contactPerson ? ` · Contacto: ${normalizedPayload.contactPerson}` : ''
      }${normalizedPayload.phone ? ` · Tel: ${normalizedPayload.phone}` : ''}.`,
      lat: normalizedPayload.lat,
      lng: normalizedPayload.lng,
    });

    syncCommercialEventToLatinaWebApi(
      latinaConfig.portfolioCascadeEndpoint,
      {
        action: 'UPDATE_CLIENT_FIELD_VISIT',
        client: normalizedPayload,
        updatedBy: currentUser.name,
        updatedAt: new Date().toISOString(),
      },
      latinaConfig,
      latinaSession
    );
  };

  // Determine which UI to show:
  const isSupervisorRole = currentUser.role === 'DIRECTOR_GENERAL' || currentUser.role === 'SUPERVISOR_REGIONAL';
  const shouldShowDashboard =
    !activePermissions.modoMovilAgente ||
    previewMode === 'dashboard' ||
    (previewMode === 'auto' && isSupervisorRole);

  const standbyAgent = useMemo(
    () => createStandbyAgentForUser(currentUser),
    [currentUser]
  );

  // Resolver username canónico EN MAYÚSCULAS (`XBRIONES`, `FABARCA`) para cruzar `liveFleetByUser`, `dbRouteHistoryByUser` y visitas
  const resolveAgentUsernameKey = (ag: AgentRealTimeState): string => {
    const rawIdKey = normalizeFleetUserKey(ag.user.id);
    if (rawIdKey && liveFleetByUser[rawIdKey]) return rawIdKey;
    const emailPrefixKey = normalizeFleetUserKey((ag.user.email || '').split('@')[0]);
    if (emailPrefixKey && liveFleetByUser[emailPrefixKey]) return emailPrefixKey;
    const agNameLower = (ag.user.name || '').trim().toLowerCase();
    const matchedManaged = (managedUsers || []).find((u) => {
      const uKey = normalizeFleetUserKey(u.usuario);
      return (
        (rawIdKey && uKey === rawIdKey) ||
        (emailPrefixKey && uKey === emailPrefixKey) ||
        (agNameLower && (u.nombreCompleto || '').trim().toLowerCase() === agNameLower)
      );
    });
    if (matchedManaged) return normalizeFleetUserKey(matchedManaged.usuario);
    return rawIdKey || emailPrefixKey;
  };

  // Fuente Única de Flota Multi-Usuario: cruza TODOS los usuarios SYSPRO (`managedUsers`)
  // con `liveFleetByUser` (clave normalizada en MAYÚSCULAS), historial real de BD y visitas.
  const allAgentsList = useMemo<AgentRealTimeState[]>(() => {
    const nowMs = Date.now();
    const byKey = new Map<string, AgentRealTimeState>();

    const mapRoleFromLevel = (rolRaw: string, usuarioRaw: string): { role: User['role']; label: string } => {
      const resolved = resolveHierarchyLevelAndProfile(rolRaw, usuarioRaw);
      const role: User['role'] =
        resolved.level >= 3
          ? 'DIRECTOR_GENERAL'
          : resolved.level === 2
          ? 'SUPERVISOR_REGIONAL'
          : 'EJECUTIVO_VENTAS';
      return { role, label: resolved.roleDisplayLabel };
    };

    // 1. Base local de agentes (preserva visitas / turno activo en memoria)
    for (const ag of Object.values(agents)) {
      const uKey = normalizeFleetUserKey(ag.user.id || (ag.user.email || '').split('@')[0]);
      if (!uKey) continue;
      byKey.set(uKey, ag);
    }

    // 2. Cruzar TODOS los usuarios del directorio SYSPRO (no solo el logueado)
    for (const u of managedUsers || []) {
      const uKey = normalizeFleetUserKey(u.usuario);
      if (!uKey) continue;
      const existing = byKey.get(uKey);
      const { role, label } = mapRoleFromLevel(u.rolSyspro || '', u.usuario);
      const supRef = u.supervisorAsignado
        ? `syspro-${u.supervisorAsignado.trim().toLowerCase()}`
        : existing?.user.supervisorId;
      // REGLA ESTRICTA DÍA A DÍA: No inyectar coordenadas de días anteriores desde `u.lastLat/u.lastLng`.
      // Solo se asignan coordenadas si el usuario tiene reporte real en `liveFleetByUser` o historial del día.
      if (!existing) {
        byKey.set(uKey, {
          user: {
            id: `live-${uKey.toLowerCase()}`,
            name: u.nombreCompleto || uKey,
            email: `${uKey.toLowerCase()}@latina.com.ec`,
            avatar: '',
            phone: '',
            role,
            zone: u.zona || u.sucursal || 'Nacional',
            supervisorId: supRef,
            assignedVehicle: `${label} · ${u.zona || u.sucursal || 'Nacional'}`,
            shiftActive: false,
          },
          activeShiftStartTime: undefined,
          currentStatus: 'inactivo',
          currentLocation: { lat: 0, lng: 0 },
          speed: 0,
          battery: typeof u.batteryLevel === 'number' ? u.batteryLevel : 0,
          gpsSignal: 'sin_conexion',
          lastPing: 'Sin reporte GPS',
          todayKm: 0,
          visits: [],
          assignedGeofence: {
            name: u.zona || u.sucursal || 'Nacional',
            center: { lat: -2.1709, lng: -79.9224 },
            radiusKm: 25,
          },
          routeHistory: [],
        });
      } else {
        byKey.set(uKey, {
          ...existing,
          user: {
            ...existing.user,
            name: u.nombreCompleto || existing.user.name,
            zone: u.zona || u.sucursal || existing.user.zone,
            supervisorId: supRef || existing.user.supervisorId,
          },
        });
      }
    }

    // 3. Incluir cualquier usuario presente en `liveFleetByUser` (POST /ubicaciones/activas) aunque no esté en managedUsers
    for (const [uKey, loc] of Object.entries(liveFleetByUser || {})) {
      if (!uKey || byKey.has(uKey)) continue;
      const { role, label } = mapRoleFromLevel(loc.rol || '', loc.usuario);
      const supRef = loc.codigoSupervisor
        ? `syspro-${loc.codigoSupervisor.trim().toLowerCase()}`
        : undefined;
      byKey.set(uKey, {
        user: {
          id: `live-${uKey.toLowerCase()}`,
          name: loc.nombreCompleto || uKey,
          email: `${uKey.toLowerCase()}@latina.com.ec`,
          avatar: '',
          phone: '',
          role,
          zone: loc.zona || 'Nacional',
          supervisorId: supRef,
          assignedVehicle: `${label} · GPS en vivo`,
          shiftActive: false,
        },
        activeShiftStartTime: formatEcuadorTimeHHMM(loc.timestamp),
        currentStatus: 'inactivo',
        currentLocation: { lat: loc.lat, lng: loc.lng },
        speed: 0,
        battery: loc.bateria ?? 0,
        gpsSignal: 'sin_conexion',
        lastPing: 'Sin reporte GPS',
        todayKm: 0,
        visits: [],
        assignedGeofence: {
          name: loc.zona || 'Nacional',
          center: { lat: loc.lat || -2.1709, lng: loc.lng || -79.9224 },
          radiusKm: 25,
        },
        routeHistory: [],
      });
    }

    // 4. Indexar visitas reales persistidas por clave normalizada en MAYÚSCULAS
    const visitsByUser = new Map<string, ClientVisit[]>();
    for (const pv of persistedVisits || []) {
      const uKey = normalizeFleetUserKey(pv.usuario);
      if (!uKey) continue;
      const list = visitsByUser.get(uKey) || [];
      list.push(persistedVisitToClientVisit(pv));
      visitsByUser.set(uKey, list);
    }

    // 5. Aplicar estado en tiempo real unificado desde `liveFleetByUser[uKey]` + historial real `dbRouteHistoryByUser[uKey]`
    const enriched: Array<{ agent: AgentRealTimeState; isLive: boolean; secondsAgo: number; hasCoords: boolean }> = [];
    for (const [uKey, ag] of byKey.entries()) {
      const liveRec = liveFleetByUser[uKey];
      const unified = resolveUnifiedFleetTelemetry(liveRec, nowMs);

      const dbHistory = dbRouteHistoryByUser[uKey] || [];
      const dbRoutePoints = dbHistory.length > 0 ? historyPointsToRoutePoints(dbHistory) : [];
      const effectiveRouteHistory = dbRoutePoints.length > 0 ? dbRoutePoints : ag.routeHistory || [];
      const dbKm =
        dbHistory.length >= 2
          ? calculateRouteDistanceKmFromPoints(dbHistory)
          : effectiveRouteHistory.length >= 2
          ? calculateRouteDistanceKmFromPoints(effectiveRouteHistory)
          : 0;
      const effectiveTodayKm = Math.max(Number(ag.todayKm) || 0, unified.todayKm, dbKm);

      const dbVisits = visitsByUser.get(uKey) || [];
      let mergedVisits = ag.visits || [];
      if (dbVisits.length > 0) {
        const existingIds = new Set(mergedVisits.map((v) => v.id));
        const existingSignatures = new Set(
          mergedVisits.map(
            (v) => `${(v.name || '').trim().toLowerCase()}|${v.actualArrivalTime || v.scheduledTime}`
          )
        );
        const extraVisits = dbVisits.filter((dv) => {
          if (existingIds.has(dv.id)) return false;
          const sig = `${(dv.name || '').trim().toLowerCase()}|${dv.actualArrivalTime || dv.scheduledTime}`;
          return !existingSignatures.has(sig);
        });
        if (extraVisits.length > 0) {
          mergedVisits = [...mergedVisits, ...extraVisits];
        }
      }

      const lastDbPoint = dbHistory.length > 0 ? dbHistory[dbHistory.length - 1] : null;
      const effectiveCurrentLocation = unified.hasValidCoordinates
        ? { lat: unified.lat!, lng: unified.lng! }
        : lastDbPoint
        ? { lat: lastDbPoint.lat, lng: lastDbPoint.lng }
        : ag.currentLocation;

      const hasCoords =
        Math.abs(effectiveCurrentLocation.lat) > 0.001 ||
        Math.abs(effectiveCurrentLocation.lng) > 0.001;

      enriched.push({
        isLive: unified.isLive,
        secondsAgo: unified.secondsAgo,
        hasCoords,
        agent: {
          ...ag,
          user: {
            ...ag.user,
            shiftActive: unified.isLive,
          },
          currentLocation: effectiveCurrentLocation,
          speed: unified.speedKmh,
          battery: unified.battery ?? ag.battery,
          gpsSignal: unified.isLive
            ? (unified.precision ?? 10) <= 20
              ? 'excelente'
              : 'bueno'
            : 'sin_conexion',
          currentStatus: unified.isLive ? 'activo_ruta' : 'inactivo',
          lastPing: liveRec ? unified.reportAgeLabel : 'Sin reporte GPS',
          routeHistory: effectiveRouteHistory,
          todayKm: Number(effectiveTodayKm.toFixed(2)),
          visits: mergedVisits,
        },
      });
    }

    // Ordenar: primero quienes transmiten GPS en vivo (más recientes primero), luego quienes tienen coordenadas/historial, luego alfabético
    enriched.sort((a, b) => {
      if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
      if (a.isLive && b.isLive && a.secondsAgo !== b.secondsAgo) {
        return a.secondsAgo - b.secondsAgo;
      }
      if (a.hasCoords !== b.hasCoords) return a.hasCoords ? -1 : 1;
      return (a.agent.user.name || '').localeCompare(b.agent.user.name || '', 'es');
    });

    return enriched.map((e) => e.agent);
  }, [agents, liveFleetByUser, managedUsers, dbRouteHistoryByUser, persistedVisits]);

  const activeAgentForMobile = useMemo(() => {
    if (isSupervisorRole) {
      return (
        allAgentsList.find((ag) => ag.user.id === selectedAgentId) ||
        allAgentsList[0] ||
        standbyAgent
      );
    }
    const ownMatch = allAgentsList.find((ag) => ag.user.id === currentUser.id);
    if (ownMatch) return ownMatch;
    const ownKey = normalizeFleetUserKey(latinaSession?.usuario || currentUser.id);
    const dbHistory = dbRouteHistoryByUser[ownKey] || [];
    const ownDbVisits = (persistedVisits || [])
      .filter((pv) => normalizeFleetUserKey(pv.usuario) === ownKey)
      .map((pv) => persistedVisitToClientVisit(pv));
    if (dbHistory.length === 0 && ownDbVisits.length === 0) return standbyAgent;
    const dbRoute = historyPointsToRoutePoints(dbHistory);
    return {
      ...standbyAgent,
      routeHistory: dbRoute.length > 0 ? dbRoute : standbyAgent.routeHistory,
      todayKm: Math.max(standbyAgent.todayKm, calculateRouteDistanceKmFromPoints(dbHistory)),
      visits: ownDbVisits.length > 0 ? ownDbVisits : standbyAgent.visits,
    };
  }, [
    isSupervisorRole,
    allAgentsList,
    selectedAgentId,
    standbyAgent,
    currentUser.id,
    latinaSession?.usuario,
    dbRouteHistoryByUser,
    persistedVisits,
  ]);

  // Consultar automáticamente el recorrido histórico diario desde LatinaWebApi al cambiar usuario o fecha,
  // y refrescarlo cada 10s en vivo cuando se consulta el día actual (hora Ecuador)
  useEffect(() => {
    if (!latinaSession) return;
    const targetAgent = allAgentsList.find((ag) => ag.user.id === selectedAgentId);
    const derivedUser =
      normalizeFleetUserKey(selectedHierarchyUsername) ||
      (targetAgent ? resolveAgentUsernameKey(targetAgent) : '') ||
      normalizeFleetUserKey(latinaSession.usuario);
    if (!derivedUser) return;

    let cancelled = false;
    let inFlight = false;
    const runFetch = () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      void fetchUserRouteHistory(derivedUser, selectedRouteDate).finally(() => {
        inFlight = false;
      });
    };

    runFetch();

    const isTodayEcuador = selectedRouteDate === getEcuadorTodayDateString();
    if (!isTodayEcuador) {
      return () => {
        cancelled = true;
      };
    }

    const intervalId = window.setInterval(runFetch, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    latinaSession,
    selectedHierarchyUsername,
    selectedAgentId,
    selectedRouteDate,
    fetchUserRouteHistory,
  ]);

  const commercialTreeRoots = useMemo(() => {
    const liveDigest: Record<string, { usuario: string; connectionStatus: 'EN_LINEA' | 'EN_RUTA' | 'FUERA_DE_LINEA'; lastGpsSyncAt?: string; lat?: number; lng?: number; speedKmh?: number; batteryLevel?: number }> = {};
    for (const loc of liveLocations || []) {
      liveDigest[loc.usuario.trim().toLowerCase()] = {
        usuario: loc.usuario,
        connectionStatus: loc.connectionStatus,
        lastGpsSyncAt: loc.timestamp,
        lat: loc.lat,
        lng: loc.lng,
        speedKmh: loc.velocidad,
        batteryLevel: loc.bateria ?? undefined,
      };
    }
    return buildCommercialHierarchyTree(managedUsers || [], liveDigest);
  }, [managedUsers, liveLocations]);

  const sysproJefesVentas = useMemo(
    () =>
      (managedUsers || [])
        .filter((u) => u.hierarchyLevel === 3 || u.assignedProfileId === 'JEFE_VENTAS')
        .map((u) => ({
          id: u.usuario.trim().toLowerCase(),
          name: u.nombreCompleto || u.usuario,
          zone: u.zona || u.sucursal || 'Nacional',
        })),
    [managedUsers]
  );

  const sysproSupervisors = useMemo(() => {
    const allSups = (managedUsers || []).filter(
      (u) => u.hierarchyLevel === 2 || u.assignedProfileId === 'SUPERVISOR_ZONA'
    );
    const filtered =
      selectedJefeId !== 'ALL'
        ? allSups.filter((sup) => {
            const jKey = selectedJefeId.trim().toLowerCase();
            return (
              (sup.jefeVentasAsignado || '').trim().toLowerCase() === jKey ||
              (sup.supervisorAsignado || '').trim().toLowerCase() === jKey
            );
          })
        : allSups;
    return filtered.map((u) => ({
      id: `syspro-${u.usuario.trim().toLowerCase()}`,
      name: u.nombreCompleto || u.usuario,
      zone: u.zona || u.sucursal || 'Nacional',
    }));
  }, [managedUsers, selectedJefeId]);

  const allSysproExecutivesBase = useMemo(() => {
    return (managedUsers || [])
      .filter(
        (u) =>
          u.hierarchyLevel === 1 ||
          u.assignedProfileId === 'EJECUTIVO_VENTAS' ||
          u.assignedProfileId === 'COBRANZA_CARTERA'
      )
      .map((u) => ({
        id: `live-${u.usuario.trim().toLowerCase()}`,
        name: u.nombreCompleto || u.usuario,
        supervisorId: u.supervisorAsignado ? `syspro-${u.supervisorAsignado.trim().toLowerCase()}` : '',
        zone: u.zona || u.sucursal || 'Nacional',
        roleLabel: u.rolSyspro || 'VENDEDOR',
        rawUsuario: u.usuario.trim().toLowerCase(),
        rawSupervisor: (u.supervisorAsignado || '').trim().toLowerCase(),
      }));
  }, [managedUsers]);

  // Resolver el Filtro Jerárquico en Cascada 100% con usuarios reales de SYSPRO (cero usuarios quemados)
  const effectiveCascade = resolveEffectiveCascadeFilter(latinaSession, cascadeFilter, {
    supervisors: sysproSupervisors,
    executives: allSysproExecutivesBase,
  });

  const sysproExecutives = useMemo(() => {
    return allSysproExecutivesBase.filter((exec) => {
      if (effectiveCascade.effectiveSupervisorId !== 'ALL') {
        const cleanSup = effectiveCascade.effectiveSupervisorId.replace(/^syspro-/, '').toLowerCase();
        if (exec.rawSupervisor && exec.rawSupervisor !== cleanSup) return false;
      }
      if (selectedJefeId !== 'ALL') {
        const effectiveViewerLevel =
          isSuperAdmin && !isImpersonating
            ? 4
            : resolveHierarchyLevelAndProfile(latinaSession?.rol || '', latinaSession?.usuario).level;
        const scopeSet = resolveVisibleUsernamesForHierarchyScope({
          roots: commercialTreeRoots,
          viewerUsername: latinaSession?.usuario,
          viewerLevel: effectiveViewerLevel,
          selectedJefeUsername: selectedJefeId,
        });
        if (scopeSet && !scopeSet.has(exec.rawUsuario)) return false;
      }
      return true;
    });
  }, [
    allSysproExecutivesBase,
    effectiveCascade.effectiveSupervisorId,
    selectedJefeId,
    commercialTreeRoots,
    isSuperAdmin,
    isImpersonating,
    latinaSession?.rol,
    latinaSession?.usuario,
  ]);

  const mergedAvailableSupervisors = sysproSupervisors;
  const mergedAvailableExecutives = sysproExecutives;

  // Normalizar prefijos live-/syspro- para empatar cartera/facturas del usuario real o simulado.
  // En modo simulación Ejecutivo de Ventas (XBRIONES), NUNCA caer a 'ALL' si el ejecutivo no tiene filas.
  const normalizeExecScopeKey = (raw?: string) =>
    String(raw || '')
      .replace(/^(live-|syspro-)/i, '')
      .trim()
      .toLowerCase();
  const effectiveExecNormKey = normalizeExecScopeKey(effectiveCascade.effectiveExecutiveId);

  const hasDirectPortfolioRowsForExec =
    effectiveCascade.effectiveExecutiveId === 'ALL' ||
    clientPortfolio.some(
      (c) =>
        c.executiveId === effectiveCascade.effectiveExecutiveId ||
        normalizeExecScopeKey(c.executiveId) === effectiveExecNormKey
    );
  const portfolioEffectiveExecId =
    hasDirectPortfolioRowsForExec || (isImpersonating && activeProfileId === 'EJECUTIVO_VENTAS')
      ? effectiveCascade.effectiveExecutiveId
      : 'ALL';

  const hasDirectInvoiceRowsForExec =
    effectiveCascade.effectiveExecutiveId === 'ALL' ||
    receivableInvoices.some(
      (inv) =>
        inv.executiveId === effectiveCascade.effectiveExecutiveId ||
        normalizeExecScopeKey(inv.executiveId) === effectiveExecNormKey
    );
  const invoicesEffectiveExecId =
    hasDirectInvoiceRowsForExec || (isImpersonating && activeProfileId === 'EJECUTIVO_VENTAS')
      ? effectiveCascade.effectiveExecutiveId
      : 'ALL';

  // Cartera de clientes disponible para el selector Nivel 3 (filtrada por Supervisor + Ejecutivo)
  const cascadeAvailableClients = filterPortfolioByCascade(clientPortfolio, {
    effectiveSupervisorId: effectiveCascade.effectiveSupervisorId,
    effectiveExecutiveId: portfolioEffectiveExecId,
    effectiveClientId: 'ALL',
  });

  // Cartera de clientes y facturas filtradas por los 3 niveles de la cascada
  const cascadeFilteredClients = filterPortfolioByCascade(clientPortfolio, {
    effectiveSupervisorId: effectiveCascade.effectiveSupervisorId,
    effectiveExecutiveId: portfolioEffectiveExecId,
    effectiveClientId: effectiveCascade.effectiveClientId,
  });

  const cascadeFilteredInvoices = filterInvoicesByCascade(receivableInvoices, {
    effectiveSupervisorId: effectiveCascade.effectiveSupervisorId,
    effectiveExecutiveId: invoicesEffectiveExecId,
    effectiveClientId: effectiveCascade.effectiveClientId,
  });

  // Filtrar la lista de ejecutivos en el mapa según la jerarquía real de 4 niveles.
  // Garantía estricta: la sesión real de XBRIONES / Super Admin (sin impersonación ni filtro manual)
  // SIEMPRE ve toda la jerarquía y todas las ubicaciones activas en Google Maps.
  const hierarchyVisibleUsernames = useMemo<Set<string> | null>(() => {
    const isRealGlobalAdmin = isSuperAdmin && !isImpersonating;
    const viewerLevel = isRealGlobalAdmin
      ? 4
      : (resolveHierarchyLevelAndProfile(latinaSession?.rol || '', latinaSession?.usuario).level);

    if (selectedHierarchyUsername) {
      return resolveVisibleUsernamesForHierarchyScope({
        roots: commercialTreeRoots,
        viewerUsername: latinaSession?.usuario,
        viewerLevel,
        selectedJefeUsername: selectedHierarchyUsername,
      });
    }

    const cleanSup =
      effectiveCascade.effectiveSupervisorId !== 'ALL'
        ? effectiveCascade.effectiveSupervisorId.replace(/^syspro-/, '')
        : undefined;
    const cleanExec =
      effectiveCascade.effectiveExecutiveId !== 'ALL'
        ? effectiveCascade.effectiveExecutiveId.replace(/^(live-|syspro-)/, '')
        : undefined;

    if (selectedJefeId !== 'ALL' || cleanSup || cleanExec) {
      return resolveVisibleUsernamesForHierarchyScope({
        roots: commercialTreeRoots,
        viewerUsername: latinaSession?.usuario,
        viewerLevel,
        selectedJefeUsername: selectedJefeId !== 'ALL' ? selectedJefeId : undefined,
        selectedSupervisorUsername: cleanSup,
        selectedExecutiveUsername: cleanExec,
      });
    }

    if (isRealGlobalAdmin) {
      return null; // Visibilidad global absoluta
    }

    return resolveVisibleUsernamesForHierarchyScope({
      roots: commercialTreeRoots,
      viewerUsername: latinaSession?.usuario,
      viewerLevel,
    });
  }, [
    isSuperAdmin,
    isImpersonating,
    latinaSession?.rol,
    latinaSession?.usuario,
    selectedHierarchyUsername,
    selectedJefeId,
    effectiveCascade.effectiveSupervisorId,
    effectiveCascade.effectiveExecutiveId,
    commercialTreeRoots,
  ]);

  const effectiveAgentsForMap = useMemo(() => {
    if (!hierarchyVisibleUsernames) return allAgentsList;
    const filtered = allAgentsList.filter((ag) => {
      const agKey = (ag.user.id || '').replace(/^(live-|syspro-)/, '').trim().toLowerCase();
      const emailKey = (ag.user.email || '').split('@')[0]?.trim().toLowerCase() || '';
      return hierarchyVisibleUsernames.has(agKey) || hierarchyVisibleUsernames.has(emailKey);
    });
    // Garantía estricta de alcance: jamás filtrar hacia toda la flota nacional cuando el rol/simulación tiene 0 coincidencias
    return filtered;
  }, [allAgentsList, hierarchyVisibleUsernames]);

  const handleResetViewAllFleet = () => {
    setIsViewAllFleetMode(true);
    setSelectedHierarchyUsername(null);
    setSelectedJefeId('ALL');
    setCascadeFilter({ supervisorId: 'ALL', executiveId: 'ALL', clientId: 'ALL' });
  };

  const handleCascadeChange = (next: CascadeFilterState) => {
    setCascadeFilter(next);
    setSelectedHierarchyUsername(null);
    if (next.executiveId !== 'ALL') {
      const target = allAgentsList.find((a) => a.user.id === next.executiveId);
      if (target) {
        setSelectedAgentId(target.user.id);
        setIsViewAllFleetMode(false);
      }
    }
  };

  const handleSelectHierarchyNode = (node: CommercialHierarchyNode | null) => {
    if (!node) {
      handleResetViewAllFleet();
      return;
    }
    const uKey = normalizeFleetUserKey(node.usuario);
    setSelectedHierarchyUsername(uKey);
    setIsViewAllFleetMode(false);
    const matchingAgent = allAgentsList.find(
      (ag) => resolveAgentUsernameKey(ag) === uKey
    );
    if (matchingAgent) {
      setSelectedAgentId(matchingAgent.user.id);
    }
    if (uKey) {
      void fetchUserRouteHistory(uKey, selectedRouteDate);
    }
    if (node.level === 3) {
      setSelectedJefeId(node.usuario.trim().toLowerCase());
      setCascadeFilter({ supervisorId: 'ALL', executiveId: 'ALL', clientId: 'ALL' });
    } else if (node.level === 2) {
      setCascadeFilter({
        supervisorId: `syspro-${node.usuario.trim().toLowerCase()}`,
        executiveId: 'ALL',
        clientId: 'ALL',
      });
    } else if (node.level === 1) {
      setCascadeFilter((prev) => ({
        ...prev,
        executiveId: `live-${node.usuario.trim().toLowerCase()}`,
        clientId: 'ALL',
      }));
    } else {
      setSelectedJefeId('ALL');
      setCascadeFilter({ supervisorId: 'ALL', executiveId: 'ALL', clientId: 'ALL' });
    }
  };

  // Agendar compromiso de potencialización (Latina / Induless) en visita y bitácora diaria
  const handleScheduleOpportunityCommitment = (
    client: ClientPortfolioRecord,
    opportunity: ProductOpportunityRecommendation
  ) => {
    const nowTime = formatEcuadorTimeHHMM();

    setCommittedOpportunities((prev) => {
      const updated = { ...prev, [opportunity.id]: `Hoy ${nowTime}` };
      saveCommittedOpportunitiesToCache(updated);
      return updated;
    });
    publishRealtimeEvent('OPPORTUNITY_COMMIT', {
      opportunityId: opportunity.id,
      label: `Hoy ${nowTime}`,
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
        timestamp: formatEcuadorLocalIso(),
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
    const enrichedParams: RegisterInvoiceFollowUpParams & {
      registeredBy: string;
      registeredRole: string;
    } = {
      ...params,
      registeredBy: currentUser.name,
      registeredRole: latinaSession?.rol || currentUser.role,
    };

    const { updatedInvoices, createdFollowUp, targetInvoice } = applyInvoiceFollowUpToCollection(
      receivableInvoices,
      enrichedParams
    );

    setReceivableInvoices(updatedInvoices);
    saveReceivableInvoicesToCache(updatedInvoices);

    if (
      targetInvoice &&
      createdFollowUp.isActualPayment &&
      createdFollowUp.committedOrPaidAmountUsd > 0
    ) {
      setClientPortfolio((prevClients) => {
        const nextClients = applyCollectionPaymentToClientPortfolio(
          prevClients,
          updatedInvoices,
          targetInvoice,
          createdFollowUp.committedOrPaidAmountUsd
        );
        saveClientPortfolioToCache(nextClients);
        return nextClients;
      });
    }

    publishRealtimeEvent('INVOICE_FOLLOWUP', {
      params: enrichedParams,
      followUpId: createdFollowUp.id,
    });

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

  // Módulo 1.5: Asistente Bloqueante Obligatorio de Permisos GPS y Segundo Plano
  if (isBackgroundTrackingGateRequired) {
    return (
      <BackgroundTrackingGateModal
        userDisplayName={realUser?.nombreCompleto || latinaSession.nombreCompleto}
        username={realUser?.usuario || latinaSession.usuario}
        roleLabel={realUser?.rol || latinaSession.rol}
        sessionConfigPreview={buildPreviewTrackingSessionConfig()}
        onComplete={(res) => {
          void completeBackgroundTrackingGate({ coords: res.coords });
        }}
        onLogout={logoutLatinaSession}
      />
    );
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
      className="w-full max-w-full min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans selection:bg-amber-400 selection:text-slate-950 overflow-x-clip m-0 p-0 transition-colors"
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

      {/* Indicador discreto cuando no hay conexión a internet (PWA Offline Support) */}
      {!isBrowserOnline && (
        <div
          role="status"
          data-testid="pwa-offline-banner"
          className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-amber-500 text-slate-950 px-4 py-1.5 text-xs font-bold w-full"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Sin conexión a internet — Tus registros se sincronizarán automáticamente al reconectar.</span>
        </div>
      )}

      {/* Indicador discreto de cola offline pendiente por sincronizar */}
      {offlineQueueCounts.total > 0 && (
        <div
          role="status"
          data-testid="header-offline-queue-banner"
          className="w-full bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 px-4 py-1.5 text-xs flex items-center justify-between gap-2"
        >
          <span className="font-semibold">
            Pendientes por sincronizar ({offlineQueueCounts.total}): {offlineQueueCounts.gpsPoints} GPS · {offlineQueueCounts.visits} visitas guardadas localmente.
          </span>
          <button
            type="button"
            onClick={() => void flushOfflineQueueNow()}
            disabled={isFlushingOfflineQueue || !isBrowserOnline}
            className="px-2.5 py-0.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isFlushingOfflineQueue ? 'animate-spin' : ''}`} />
            <span>{isFlushingOfflineQueue ? 'Sincronizando...' : 'Sincronizar ahora'}</span>
          </button>
        </div>
      )}

      {/* Aviso controlado si la sincronización en tiempo real está reconectando (sin bloquear la operación) */}
      {isBrowserOnline && realtimeStatus === 'DEGRADED' && !dismissedSyncNotice && (
        <div
          role="status"
          data-testid="realtime-degraded-banner"
          className="w-full bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 px-4 py-1.5 text-xs flex items-center justify-between gap-2"
        >
          <span>
            Sincronización en tiempo real en reconexión automática — Puedes seguir trabajando con normalidad.
          </span>
          <button
            type="button"
            onClick={() => setDismissedSyncNotice(true)}
            aria-label="Ocultar aviso de sincronización"
            className="text-amber-700 dark:text-amber-300 font-bold px-1.5 py-0.5 rounded hover:bg-amber-200/50 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      <div className="sticky top-0 z-30 w-full max-w-full no-print">
        <Suspense fallback={null}>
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
        </Suspense>
      </div>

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

      <Suspense fallback={null}>
        {/* Barra Ligera y Colapsable de Filtros de Alcance ERP (4 Niveles Jerárquicos) */}
        <HierarchyCascadeBar
          roleName={latinaSession.rol}
          hierarchyLevel={effectiveCascade.hierarchyLevel}
          canSelectJefe={effectiveCascade.hierarchyLevel >= 4 || (isSuperAdmin && !isImpersonating)}
          canSelectSupervisor={effectiveCascade.canSelectSupervisor}
          canSelectExecutive={effectiveCascade.canSelectExecutive}
          availableJefesVentas={sysproJefesVentas}
          availableSupervisors={mergedAvailableSupervisors}
          availableExecutives={mergedAvailableExecutives}
          availableClients={cascadeAvailableClients}
          effectiveJefeId={selectedJefeId}
          effectiveSupervisorId={effectiveCascade.effectiveSupervisorId}
          effectiveExecutiveId={effectiveCascade.effectiveExecutiveId}
          effectiveClientId={effectiveCascade.effectiveClientId}
          filteredClients={cascadeFilteredClients}
          filteredInvoices={cascadeFilteredInvoices}
          onChangeJefe={(jefeId) => {
            setSelectedJefeId(jefeId);
            setSelectedHierarchyUsername(jefeId === 'ALL' ? null : jefeId);
          }}
          onChangeCascade={handleCascadeChange}
          onResetCascade={() => {
            setSelectedJefeId('ALL');
            setSelectedHierarchyUsername(null);
            setCascadeFilter({ supervisorId: 'ALL', executiveId: 'ALL', clientId: 'ALL' });
          }}
        />

        {/* Hub de Control Vital — Dinámico por perfil activo, accionable en 1 clic y colapsable */}
        <VitalControlHubBar
          hubResult={vitalHubResult}
          activeUsername={latinaSession.usuario}
          isMobileAgentMode={!shouldShowDashboard}
          onCardAction={handleVitalHubCardAction}
        />
      </Suspense>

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
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center p-10 text-sm font-semibold text-slate-500 dark:text-slate-400">
                Cargando módulo operativo...
              </div>
            }
          >
            {activePrimaryModule === 'CLIENTES_ANALISIS_12M' ? (
              <GlobalErrorBoundary compact scopeName="Mis Clientes y Análisis Comercial">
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
                  onCreateClient={handleCreateClient}
                  onOpenRegisterVisitModal={() => setShowProductionVisitModal(true)}
                  externalOpenIntelligenceRequest={intelligenceOpenRequest}
                />
              </GlobalErrorBoundary>
            ) : activePrimaryModule === 'COBRANZAS_CARTERA' ? (
              <GlobalErrorBoundary compact scopeName="Facturas y Cobros">
                <ReceivablesCollectionsView
                  invoices={cascadeFilteredInvoices}
                  clients={clientPortfolio}
                  scopeLabel={`${latinaSession.rol} — ${currentUser.name}`}
                  currentUserName={currentUser.name}
                  currentUserRole={latinaSession.rol}
                  onRegisterInvoiceFollowUp={handleRegisterInvoiceFollowUp}
                  onUpdateClientPhone={handleUpdateClientPhone}
                  onCreateInvoice={handleCreateInvoice}
                  externalFilterRequest={receivablesFilterRequest}
                />
              </GlobalErrorBoundary>
            ) : shouldShowDashboard ? (
              <GlobalErrorBoundary compact scopeName="Panel Central de Control y Mapa">
                <AdminSupervisorDashboard
                  currentUser={currentUser}
                  agents={effectiveAgentsForMap}
                  selectedAgentId={selectedAgentId}
                  isViewAllFleetMode={isViewAllFleetMode}
                  onResetViewAllFleet={handleResetViewAllFleet}
                  onSelectAgent={(id) => {
                    setSelectedAgentId(id);
                    setIsViewAllFleetMode(false);
                    const ag = allAgentsList.find((a) => a.user.id === id) || agents[id];
                    if (ag) {
                      const uKey = resolveAgentUsernameKey(ag);
                      if (uKey) {
                        setSelectedHierarchyUsername(uKey);
                        void fetchUserRouteHistory(uKey, selectedRouteDate);
                      }
                      recordAuditAction({
                        eventType: 'CONSULTA_CLIENTE',
                        detail: `Consulta de telemetría y rutero del ejecutivo ${ag.user?.name || 'Ejecutivo'} (${ag.user?.zone || 'Nacional'}).`,
                        lat: ag.currentLocation?.lat,
                        lng: ag.currentLocation?.lng,
                      });
                    }
                  }}
                  alerts={alerts}
                  onResolveAlert={handleResolveAlert}
                  onExportPDF={handleExportPDF}
                  onOpenRegisterVisitModal={() => {
                    setPrefilledRuteroVisitItem(null);
                    setShowProductionVisitModal(true);
                  }}
                  onRegisterVisitFromRutero={(item) => {
                    setPrefilledRuteroVisitItem(item);
                    setShowProductionVisitModal(true);
                  }}
                  clientPortfolio={clientPortfolio}
                  ruteroRefreshSignal={ruteroRefreshSignal}
                  onAddNewAlert={(a) => {
                    setAlerts(cur => [a, ...cur]);
                    setLatestToastAlert(a);
                  }}
                  customGeofences={customGeofences}
                  onSaveGeofence={handleSaveGeofence}
                  onDeleteGeofence={handleDeleteGeofence}
                  onToggleGeofenceActive={handleToggleGeofenceActive}
                  onAssignGeofenceToAgent={handleAssignGeofenceToAgent}
                  selectedHierarchyUsername={selectedHierarchyUsername}
                  onSelectHierarchyNode={handleSelectHierarchyNode}
                />
              </GlobalErrorBoundary>
            ) : (
              <GlobalErrorBoundary compact scopeName="Vista Móvil de Ejecutivo">
                <AgentMobileView
                  agentState={activeAgentForMobile}
                  receivableInvoices={receivableInvoices}
                  onToggleShift={(active) => handleToggleShift(activeAgentForMobile.user.id, active)}
                  onUpdateVisitStatus={(vId, status, activityDetails) =>
                    handleUpdateVisitStatus(activeAgentForMobile.user.id, vId, status, activityDetails)
                  }
                  onUpdateClientData={handleUpdateClientData}
                  onTriggerSOS={() => handleTriggerSOS(activeAgentForMobile.user.id)}
                  onOpenReport={() => setShowReportsModal(true)}
                  onOpenRegisterVisitModal={() => setShowProductionVisitModal(true)}
                />
              </GlobalErrorBoundary>
            )}
          </Suspense>
        </main>
      </div>

      {/* Global Modals & Drawers (Lazy-loaded on demand) */}
      <GlobalErrorBoundary compact scopeName="Herramientas y Reportes">
      <Suspense fallback={null}>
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

        {showAlertsDrawer && (
          <AlertsDrawer
            isOpen={showAlertsDrawer}
            alerts={alerts}
            onClose={() => setShowAlertsDrawer(false)}
            onResolveAlert={handleResolveAlert}
            onTriggerSimulatedAlert={handleTriggerSimulatedAlert}
          />
        )}

        {isAuditHistoryOpen && (
          <AuditHistoryModal
            isOpen={isAuditHistoryOpen}
            onClose={closeAuditHistoryModal}
            onOpenNativePdfReport={() => {
              closeAuditHistoryModal();
              setNativePdfMode('HISTORIAL_BITACORA');
            }}
            executiveNames={allAgentsList.map((a) => a.user.name)}
          />
        )}

        {isGpsFraudDrawerOpen && (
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
        )}

        {nativePdfMode !== null && (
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
        )}

        {showExecutiveSummaryModal && (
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
        )}

        {showPlatformStatusModal && (
          <PlatformStatusModal
            isOpen={showPlatformStatusModal}
            data={platformStatusData}
            activePermissions={activePermissions}
            onClose={() => setShowPlatformStatusModal(false)}
            onOpenTicConfig={() => openSysConfigModal()}
            onOpenAuditHistory={() => openAuditHistoryModal()}
          />
        )}

        {showCriticalAlertsModal && (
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
        )}

        {showProductionVisitModal && (
          <ProductionVisitRegistrationModal
            isOpen={showProductionVisitModal}
            onClose={() => {
              setShowProductionVisitModal(false);
              setPrefilledRuteroVisitItem(null);
            }}
            currentLocation={activeAgentForMobile.currentLocation}
            existingVisits={activeAgentForMobile.visits}
            clientPortfolio={clientPortfolio.map((c) => ({
              codigo: c.codigoLatinaSoft || c.id,
              id: c.id,
              nombre: c.nombreComercial || c.razonSocial,
              razonSocial: c.razonSocial,
              ruc: c.ruc,
              direccion: c.direccion,
              telefono: c.contactoTelefono,
              zona: c.zoneName,
              ciudad: c.ciudad,
              contacto: c.contactoNombre,
              lat: c.lat,
              lng: c.lng,
            }))}
            receivableInvoices={receivableInvoices}
            executiveId={activeAgentForMobile.user.id}
            executiveName={activeAgentForMobile.user.name}
            executiveZone={activeAgentForMobile.user.zone}
            prefilledRuteroItem={prefilledRuteroVisitItem}
            onRuteroVisitCompleted={(itemId, gestionText) => {
              const activeU = realUser || latinaSession;
              if (activeU?.usuario) {
                const resolvedLvl = resolveHierarchyLevelAndProfile(activeU.rol, activeU.usuario).level;
                void actualizarGestionRutero({
                  apiBaseUrl: latinaConfig.baseUrl,
                  apiKey: latinaConfig.apiKey,
                  usuario: activeU.usuario,
                  nivel: resolvedLvl,
                  idRuteroItem: itemId,
                  estado: 'CUMPLIDA',
                  gestionRealizada: gestionText,
                }).finally(() => {
                  setRuteroRefreshSignal((prev) => prev + 1);
                });
              } else {
                setRuteroRefreshSignal((prev) => prev + 1);
              }
            }}
            onRegisterVisitInField={handleRegisterVisitInField}
            onUpdateClientData={handleUpdateClientData}
          />
        )}
      </Suspense>

      {/* Modal Obligatorio de Confirmación para Finalizar Ruta */}
      {isStopRouteModalOpen && (
        <div
          data-testid="stop-route-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stop-route-modal-title"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="bg-slate-900 px-5 py-4 border-b-2 border-amber-500 text-white">
              <h3
                id="stop-route-modal-title"
                className="text-base font-extrabold tracking-tight"
              >
                Finalizar Ruta Activa
              </h3>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed font-medium">
                ¿Deseas finalizar tu ruta? Se detendrá el registro de trayectoria en tiempo real
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Antes de detener el GPS, se sincronizarán los puntos pendientes en cola y se registrará el cierre oficial en el historial diario.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
              <button
                type="button"
                data-testid="stop-route-cancel-btn"
                onClick={closeStopRouteModal}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="stop-route-confirm-btn"
                onClick={() => {
                  void stopActiveRouteTracking('FINALIZAR_RUTA').then(() => {
                    if (currentUser?.id) {
                      handleToggleShift(currentUser.id, false);
                    }
                  });
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                Sí, Finalizar Ruta
              </button>
            </div>
          </div>
        </div>
      )}
      </GlobalErrorBoundary>
    </div>
  );
}
