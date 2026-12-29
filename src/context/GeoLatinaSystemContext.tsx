/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  LatinaSysConfig,
  LatinaUserSession,
  PingDiagnosticResult,
  loadSysConfig,
  saveSysConfig,
  getDefaultSysConfig,
  loadUserSession,
  saveUserSession,
  authenticateLatinaUser,
  executeLatinaApiFetch,
  pingLatinaApiServer,
  getRoleHierarchyLevel,
  canUserAccessTicConfig,
} from '../services/latinaApiEngine';
import {
  GeoAuditLogEntry,
  GeoAuditEventType,
  GeoAuditAlertState,
  saveAuditLogs,
  createAuditLogEntry,
} from '../services/geoAuditLogger';
import {
  GpsFraudAlertRecord,
  GpsTelemetrySample,
  saveGpsFraudAlerts,
  evaluateGpsIntegrityHeuristics,
} from '../services/geoIntegrityGuard';
import {
  GeoLatinaUiConfig,
  loadUiConfig,
  saveUiConfig,
  getDefaultUiConfig,
  applyUiConfigToDocumentRoot,
} from '../services/uiConfigEngine';
import {
  ActiveImpersonationState,
  PermissionKey,
  ProfilePermissionsSet,
  RolePermissionsConfig,
  SYSTEM_PROFILE_DEFINITIONS,
  SystemProfileId,
  buildEffectiveSessionForProfile,
  getDefaultPermissionsForProfile,
  isXbrionesSuperAdmin,
  loadRolePermissionsConfig,
  saveRolePermissionsConfig,
} from '../services/rolePermissionsEngine';
import {
  ManagedUserAccessRecord,
  UserValidationStatus,
  findManagedUserByUsername,
  isSuperAdminSession,
  loadManagedUsersFromStorage,
  resolveEffectivePermissionsForUser,
  sanitizeManagedUserRecord,
  saveManagedUsersToStorage,
  upsertManagedUserRecord,
} from '../services/userAccessManagementEngine';
import {
  LiveOperationsSnapshot,
  RealtimeSyncEnvelope,
  RealtimeSyncEventType,
  applyRealtimeEventToSnapshot,
  createEmptyProductionSnapshot,
  purgeLegacyDemoCachesOnce,
} from '../services/realtimeSyncEngine';
import {
  ActiveUserLocationRecord,
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  DEFAULT_MINUTOS_ONLINE,
  DEFAULT_MOVEMENT_THRESHOLD_METERS,
  LATINA_UBICACIONES_ACTIVAS_PATH,
  LATINA_UBICACIONES_HISTORIAL_PATH,
  LATINA_UBICACIONES_SYNC_PATH,
  LiveLocationService,
  LiveLocationSyncPayload,
  LocationHistoryPoint,
  ONLINE_WINDOW_SECONDS,
  TelemetryDiagnosticEntry,
  buildLiveFleetByUserMap,
  classifyLiveConnectionStatus,
  fetchActiveLiveLocations,
  fetchDailyLocationHistory,
  filterFleetRecordsForDate,
  normalizeFleetUserKey,
  purgeStaleLocationCachesIfDateChanged,
  syncLocationToServer,
} from '../services/liveLocationService';
import { canDownloadCoordinatesBase } from '../services/coordinatesExportService';
import { safeFetchJson, SingleFlightGuard } from '../services/safeHttpClient';
import {
  DeviceTelemetryService,
  DeviceTelemetrySettings,
  FullDeviceTelemetrySnapshot,
  applyTelemetrySettingsToFields,
  loadDeviceTelemetrySettings,
  sanitizeDeviceTelemetrySettings,
  saveDeviceTelemetrySettings,
} from '../services/deviceTelemetryService';
import { resolveHierarchyLevelAndProfile } from '../services/commercialHierarchyEngine';
import {
  OfflineQueueCounts,
  sharedOfflineSyncQueue,
} from '../services/offlineSyncQueue';
import {
  LATINA_VISITAS_CONSULTAR_PATH,
  LATINA_VISITAS_REGISTRAR_PATH,
  PersistedVisitRecord,
  RegisterVisitPayload,
  fetchRegisteredVisits,
  getLocalTodayDateString,
  isValidNonZeroCoordinate,
  mergeDbAndPendingVisits,
  normalizeVisitsResponse,
  registerVisitToServer,
} from '../services/visitPersistenceService';
import {
  formatEcuadorLocalIso,
  formatEcuadorTimeHHMMSS,
  getEcuadorTodayDateString,
} from '../utils/ecuadorTime';
import {
  ActiveTrackingSessionRecord,
  TrackingStopReason,
  buildActiveTrackingSessionRecord,
  flushPendingGpsPointsFromIdb,
  isStandalonePwa,
  loadActiveTrackingSessionAsync,
  loadActiveTrackingSessionSync,
  saveActiveTrackingSession,
  shouldRequireBackgroundTrackingGate,
  triggerBackgroundSyncRegistration,
} from '../services/backgroundTrackingPersistence';
import {
  adminReleaseUserDeviceSession,
  closeSingleDeviceSession,
  generateSecureUuid,
  getOrCreatePersistentDeviceId,
  saveSessionRevokedNotice,
  startSingleDeviceSession,
  validateSingleDeviceSession,
} from '../services/singleDeviceSessionService';

export type ApiConnectionSemaphore = 'CONNECTED' | 'CONTINGENCY' | 'UNCONFIGURED';
export type SysConfigTabId = 'interconexion' | 'seguridad' | 'mapeo' | 'diagnostico' | 'apk_movil';

export interface SysproSyncStatusState {
  loading: boolean;
  ok: boolean | null;
  lastSyncedAt: string | null;
  importedCount: number;
  totalCount: number;
  sourceUrl: string | null;
  diagnosticMessage: string | null;
}

export interface LiveLocationsSummaryState {
  totalTracked: number;
  totalOnline: number;
  totalEnRuta: number;
  totalKm: number;
  updatedAt: string | null;
}

export interface GeoLatinaGlobalBridge {
  /** Sesión activa efectiva (simulada si XBRIONES está en modo Ver Como, o sesión real) */
  user: LatinaUserSession | null;
  /** Sesión autenticada real (nunca se sobreescribe al cambiar de perfil) */
  realUser: LatinaUserSession | null;
  config: LatinaSysConfig;
  uiConfig: GeoLatinaUiConfig;
  rolePermissionsConfig: RolePermissionsConfig;
  auditLogs: GeoAuditLogEntry[];
  gpsFraudAlerts: GpsFraudAlertRecord[];
  apiFetch: <T = any>(
    endpoint: string,
    options?: RequestInit
  ) => Promise<{
    ok: boolean;
    status: number;
    data: T | null;
    error?: string;
    latencyMs: number;
  }>;
}

declare global {
  interface Window {
    GEOLATINA_SYSTEM?: GeoLatinaGlobalBridge;
  }
}

interface GeoLatinaSystemContextValue extends GeoLatinaGlobalBridge {
  apiSemaphore: ApiConnectionSemaphore;
  lastPingResult: PingDiagnosticResult | null;

  // Dual session & XBRIONES exclusive profile switching
  isSuperAdmin: boolean;
  isSuperAdminXbriones: boolean;
  activeProfileId: SystemProfileId;
  activeProfileLabel: string;
  activeSpecificUserLabel: string | null;
  activeImpersonation: ActiveImpersonationState | null;
  isImpersonating: boolean;
  activePermissions: ProfilePermissionsSet;

  // Super Admin User Validation & Individual Access Management
  managedUsers: ManagedUserAccessRecord[];
  isManagedUsersLoading: boolean;
  pendingUsersCount: number;
  sysproSyncStatus: SysproSyncStatusState;
  syncUsersWithSyspro: () => Promise<{
    ok: boolean;
    importedCount: number;
    totalCount: number;
    diagnostic: string;
    syncedAt: string;
  }>;
  isUserAccessModalOpen: boolean;
  openUserAccessModal: () => void;
  closeUserAccessModal: () => void;
  refreshManagedUsers: () => Promise<ManagedUserAccessRecord[]>;
  validateUserForAccess: (payload: {
    mode: 'SYSPRO_LIVE' | 'MANUAL';
    usuario: string;
    password?: string;
    nombreCompleto?: string;
    rolSyspro?: string;
    sucursal?: string;
    notes?: string;
  }) => Promise<{
    ok: boolean;
    record?: ManagedUserAccessRecord;
    message?: string;
    error?: string;
  }>;
  updateManagedUserAccess: (
    usuario: string,
    patch: {
      validationStatus?: UserValidationStatus;
      assignedProfileId?: SystemProfileId | null;
      rolSyspro?: string;
      sucursal?: string;
      zona?: string;
      supervisorAsignado?: string;
      jefeVentasAsignado?: string;
      nombreCompleto?: string;
      permissionOverrides?: Partial<ProfilePermissionsSet>;
      notes?: string;
    }
  ) => Promise<{
    ok: boolean;
    record?: ManagedUserAccessRecord;
    error?: string;
  }>;
  resetManagedUserOverrides: (usuario: string) => Promise<{
    ok: boolean;
    record?: ManagedUserAccessRecord;
    error?: string;
  }>;
  forceReleaseUserDeviceSession: (targetUsuario: string) => Promise<{
    ok: boolean;
    mensaje?: string;
    error?: string;
  }>;

  // Real-Time GPS Telemetry & Live Locations (Fuente Única: liveFleetByUser indexado en MAYÚSCULAS)
  liveFleetByUser: Record<string, ActiveUserLocationRecord>;
  liveLocations: ActiveUserLocationRecord[];
  liveLocationsSummary: LiveLocationsSummaryState;
  liveGpsActive: boolean;
  telemetryLogs: TelemetryDiagnosticEntry[];
  clearTelemetryLogs: () => void;
  refreshLiveLocationsNow: () => Promise<void>;

  // Mandatory Background Tracking Gate & Strict Route Stop (Finalizar Ruta / Cerrar Sesión)
  activeTrackingSession: ActiveTrackingSessionRecord | null;
  isRouteTrackingActive: boolean;
  isBackgroundTrackingGateRequired: boolean;
  wakeLockActive: boolean;
  isStopRouteModalOpen: boolean;
  openStopRouteModal: () => void;
  closeStopRouteModal: () => void;
  buildPreviewTrackingSessionConfig: () => ActiveTrackingSessionRecord;
  completeBackgroundTrackingGate: (result?: {
    coords?: { lat: number; lng: number; accuracy: number };
  }) => Promise<void>;
  stopActiveRouteTracking: (reason: TrackingStopReason) => Promise<void>;
  resumeRouteTrackingFromUi: () => void;

  // Explicit Battery & Device Type Telemetry (Real-Time + Global Super Admin Policy)
  deviceTelemetrySnapshot: FullDeviceTelemetrySnapshot;
  deviceTelemetrySettings: DeviceTelemetrySettings;
  updateDeviceTelemetrySettings: (patch: Partial<DeviceTelemetrySettings>) => Promise<{
    ok: boolean;
    syncedGlobally: boolean;
    settings: DeviceTelemetrySettings;
    error?: string;
  }>;
  lastSyncedLocationPayload: LiveLocationSyncPayload | null;
  sendDeviceTelemetryPingNow: () => Promise<{
    ok: boolean;
    payload: LiveLocationSyncPayload | null;
    error?: string;
  }>;
  isDeviceTelemetryModalOpen: boolean;
  openDeviceTelemetryModal: () => void;
  closeDeviceTelemetryModal: () => void;

  // Real DB Route History, Persisted Visits & OfflineSyncQueue
  offlineQueueCounts: OfflineQueueCounts;
  isFlushingOfflineQueue: boolean;
  flushOfflineQueueNow: () => Promise<{ succeeded: number; remaining: number }>;
  selectedRouteDate: string;
  setSelectedRouteDate: (dateIso: string) => void;
  isHistoricalMapMode: boolean;
  canUseHistoricalMapMode: boolean;
  isLoadingHistoricalMode: boolean;
  enterHistoricalDateMode: (dateYmd: string) => Promise<void>;
  returnToLiveTodayMode: () => Promise<void>;
  canExportCoordinatesBase: boolean;
  isCoordinatesExportModalOpen: boolean;
  openCoordinatesExportModal: () => void;
  closeCoordinatesExportModal: () => void;
  dbRouteHistoryByUser: Record<string, LocationHistoryPoint[]>;
  isLoadingRouteHistory: boolean;
  fetchUserRouteHistory: (
    usuario: string,
    fecha?: string
  ) => Promise<{ ok: boolean; puntos: LocationHistoryPoint[]; error?: string }>;
  fetchAllActiveUsersRouteHistories: (
    fecha?: string
  ) => Promise<Record<string, LocationHistoryPoint[]>>;
  persistedVisits: PersistedVisitRecord[];
  isLoadingPersistedVisits: boolean;
  refreshPersistedVisits: (
    fecha?: string,
    usuarioFiltro?: string
  ) => Promise<{ ok: boolean; visitas: PersistedVisitRecord[]; error?: string }>;
  registerClientVisit: (
    payload: Omit<RegisterVisitPayload, 'apiKey'>
  ) => Promise<{
    ok: boolean;
    synced: boolean;
    visit: PersistedVisitRecord;
    error?: string;
  }>;

  switchImpersonatedProfile: (profileId: SystemProfileId, specificUserId?: string) => void;
  exitImpersonationToSuperAdmin: () => void;

  // Live Role Permissions Drawer (XBRIONES exclusive)
  isRolePermissionsDrawerOpen: boolean;
  configuringProfileId: SystemProfileId;
  openRolePermissionsDrawer: (profileId?: SystemProfileId) => void;
  closeRolePermissionsDrawer: () => void;
  setConfiguringProfileId: (profileId: SystemProfileId) => void;
  toggleProfilePermissionLive: (profileId: SystemProfileId, key: PermissionKey, value?: boolean) => void;
  saveProfilePermissionsMatrix: (profileId: SystemProfileId) => RolePermissionsConfig;
  resetProfilePermissionsToDefault: (profileId: SystemProfileId) => ProfilePermissionsSet;

  // Modals visibility
  isSysConfigOpen: boolean;
  sysConfigInitialTab: SysConfigTabId;
  openSysConfigModal: () => void;
  openSysConfigModalAtTab: (initialTab: SysConfigTabId) => void;
  closeSysConfigModal: () => void;

  isAuditHistoryOpen: boolean;
  openAuditHistoryModal: () => void;
  closeAuditHistoryModal: () => void;

  isGpsFraudDrawerOpen: boolean;
  openGpsFraudDrawer: () => void;
  closeGpsFraudDrawer: () => void;

  isUiBuilderOpen: boolean;
  openUiBuilderModal: () => void;
  closeUiBuilderModal: () => void;

  // Urgent red popup for superior roles
  urgentFraudPopup: GpsFraudAlertRecord | null;
  dismissUrgentFraudPopup: () => void;
  acknowledgeGpsFraudAlert: (alertId: string) => void;

  // Actions
  updateSysConfig: (newConfig: LatinaSysConfig) => void;
  resetSysConfigToDefaults: () => LatinaSysConfig;
  updateUiConfig: (newUiConfig: GeoLatinaUiConfig) => void;
  resetUiConfigToDefaults: () => GeoLatinaUiConfig;

  recordAuditAction: (params: {
    eventType: GeoAuditEventType;
    alertState?: GeoAuditAlertState;
    detail: string;
    lat?: number;
    lng?: number;
  }) => GeoAuditLogEntry;

  evaluateAndRecordGpsSample: (
    sample: GpsTelemetrySample,
    executiveInfo: { id: string; name: string; role: string; sucursal: string }
  ) => GpsFraudAlertRecord[];

  triggerSimulatedGpsFraudHeuristic: (heuristicNumber: 1 | 2 | 3 | 4 | 5) => GpsFraudAlertRecord | null;

  loginWithLatinaSoft: (credentials: {
    usuario: string;
    password: string;
    sucursal?: string;
    apiKey?: string;
  }) => Promise<{
    ok: boolean;
    session?: LatinaUserSession;
    error?: string;
    latencyMs: number;
  }>;
  // Real-time multi-device sync (Web / Android / iOS)
  realtimeConnected: boolean;
  realtimeStatus: 'CONNECTING' | 'CONNECTED' | 'DEGRADED';
  realtimeConnectedClients: number;
  realtimeRevision: number;
  realtimeSnapshot: LiveOperationsSnapshot;
  realtimeClientId: string;
  publishRealtimeEvent: (eventType: RealtimeSyncEventType, payload: Record<string, any>) => void;
  resetProductionDataToZero: () => Promise<{ ok: boolean; message?: string; error?: string }>;

  switchActiveCorporateRole: (rol: string, nombre: string, mappedUserId: string) => void;
  logoutLatinaSession: () => void;
  runServerPing: (customConfig?: LatinaSysConfig) => Promise<PingDiagnosticResult>;
  ensureAdminAuthToken: () => Promise<string | null>;
}

const GeoLatinaSystemContext = createContext<GeoLatinaSystemContextValue | undefined>(undefined);

export const GeoLatinaSystemProvider: React.FC<{
  children: React.ReactNode;
  onSessionAuthenticated?: (session: LatinaUserSession) => void;
}> = ({ children, onSessionAuthenticated }) => {
  const [config, setConfig] = useState<LatinaSysConfig>(() => {
    purgeLegacyDemoCachesOnce();
    return loadSysConfig();
  });
  const [uiConfig, setUiConfig] = useState<GeoLatinaUiConfig>(() => {
    const initialUi = loadUiConfig();
    applyUiConfigToDocumentRoot(initialUi);
    return initialUi;
  });
  const [rolePermissionsConfig, setRolePermissionsConfig] = useState<RolePermissionsConfig>(() =>
    loadRolePermissionsConfig()
  );

  // Inicio limpio desde 0 (sincronizado con servidor en tiempo real; sin datos ficticios)
  const [auditLogs, setAuditLogs] = useState<GeoAuditLogEntry[]>([]);
  const [gpsFraudAlerts, setGpsFraudAlerts] = useState<GpsFraudAlertRecord[]>([]);
  const [urgentFraudPopup, setUrgentFraudPopup] = useState<GpsFraudAlertRecord | null>(null);

  // Sincronización en tiempo real multi-dispositivo (Web / Android / iOS)
  const realtimeClientIdRef = useRef<string>(
    `cli-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  const [realtimeSnapshot, setRealtimeSnapshot] = useState<LiveOperationsSnapshot>(() =>
    createEmptyProductionSnapshot()
  );
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);
  const [realtimeStatus, setRealtimeStatus] = useState<'CONNECTING' | 'CONNECTED' | 'DEGRADED'>(
    'CONNECTING'
  );
  const [realtimeConnectedClients, setRealtimeConnectedClients] = useState<number>(1);
  const pendingSyncQueueRef = useRef<RealtimeSyncEnvelope[]>([]);

  // Live GPS Telemetry & SYSPRO Directory Sync State (Fuente Única centralizada por usuario en MAYÚSCULAS)
  const [liveFleetByUser, setLiveFleetByUser] = useState<
    Record<string, ActiveUserLocationRecord>
  >({});
  const liveFleetByUserRef = useRef<Record<string, ActiveUserLocationRecord>>({});
  liveFleetByUserRef.current = liveFleetByUser;
  const liveLocations = useMemo<ActiveUserLocationRecord[]>(
    () =>
      Object.values(liveFleetByUser).sort((a, b) => (a.secondsAgo ?? 0) - (b.secondsAgo ?? 0)),
    [liveFleetByUser]
  );
  const [liveLocationsSummary, setLiveLocationsSummary] = useState<LiveLocationsSummaryState>({
    totalTracked: 0,
    totalOnline: 0,
    totalEnRuta: 0,
    totalKm: 0,
    updatedAt: null,
  });
  const [liveGpsActive, setLiveGpsActive] = useState<boolean>(false);
  const [telemetryLogs, setTelemetryLogs] = useState<TelemetryDiagnosticEntry[]>([]);

  // Servicio de Telemetría Real de Batería y Tipo de Dispositivo
  const deviceTelemetryServiceRef = useRef<DeviceTelemetryService | null>(null);
  if (!deviceTelemetryServiceRef.current) {
    deviceTelemetryServiceRef.current = new DeviceTelemetryService();
  }
  const liveLocationServiceRef = useRef<LiveLocationService | null>(null);
  const [deviceTelemetrySnapshot, setDeviceTelemetrySnapshot] =
    useState<FullDeviceTelemetrySnapshot>(() =>
      deviceTelemetryServiceRef.current!.getSnapshot()
    );
  const [deviceTelemetrySettings, setDeviceTelemetrySettings] =
    useState<DeviceTelemetrySettings>(() => loadDeviceTelemetrySettings());
  const [lastSyncedLocationPayload, setLastSyncedLocationPayload] =
    useState<LiveLocationSyncPayload | null>(null);
  const [isDeviceTelemetryModalOpen, setIsDeviceTelemetryModalOpen] = useState<boolean>(false);

  // Persistencia Real: OfflineSyncQueue + Historial diario de rutas + Visitas registradas
  const [offlineQueueCounts, setOfflineQueueCounts] = useState<OfflineQueueCounts>(() =>
    sharedOfflineSyncQueue.getCounts()
  );
  const [isFlushingOfflineQueue, setIsFlushingOfflineQueue] = useState<boolean>(false);
  const [selectedRouteDate, setSelectedRouteDateRaw] = useState<string>(() => {
    purgeStaleLocationCachesIfDateChanged();
    return getEcuadorTodayDateString();
  });
  const [isLoadingHistoricalMode, setIsLoadingHistoricalMode] = useState<boolean>(false);
  const [isCoordinatesExportModalOpen, setIsCoordinatesExportModalOpen] = useState<boolean>(false);
  const isHistoricalMapMode = useMemo(() => {
    const today = getEcuadorTodayDateString();
    return Boolean(selectedRouteDate && selectedRouteDate < today);
  }, [selectedRouteDate]);
  const isHistoricalMapModeRef = useRef(isHistoricalMapMode);
  isHistoricalMapModeRef.current = isHistoricalMapMode;

  const [dbRouteHistoryByUser, setDbRouteHistoryByUser] = useState<
    Record<string, LocationHistoryPoint[]>
  >({});
  const [isLoadingRouteHistory, setIsLoadingRouteHistory] = useState<boolean>(false);
  const [persistedVisits, setPersistedVisits] = useState<PersistedVisitRecord[]>([]);
  const [isLoadingPersistedVisits, setIsLoadingPersistedVisits] = useState<boolean>(false);
  const lastDbVisitsRef = useRef<PersistedVisitRecord[]>([]);

  // Iniciar detección real de batería (AndroidBridge -> navigator.getBattery) y dispositivo
  useEffect(() => {
    const svc = deviceTelemetryServiceRef.current;
    if (!svc) return;
    const unsub = svc.subscribe((snap) => {
      setDeviceTelemetrySnapshot(snap);
    });
    svc.start();
    return () => {
      unsub();
      svc.stop();
    };
  }, []);

  // Hidratar política global de telemetría de dispositivo desde el servidor (si existe actualización más reciente del Super Admin)
  useEffect(() => {
    let active = true;
    safeFetchJson<{ ok?: boolean; settings?: Partial<DeviceTelemetrySettings> }>(
      '/api/telemetry/device-settings',
      { timeoutMs: 10000 }
    )
      .then((res) => {
        const json = res.ok ? res.data : null;
        if (!active || !json?.ok || !json.settings) return;
        const serverSettings = sanitizeDeviceTelemetrySettings(json.settings);
        if (!serverSettings.updatedAt) return;
        setDeviceTelemetrySettings((localPrev) => {
          const localMs = localPrev.updatedAt ? Date.parse(localPrev.updatedAt) : 0;
          const serverMs = Date.parse(serverSettings.updatedAt || '');
          if (Number.isFinite(serverMs) && serverMs > (Number.isFinite(localMs) ? localMs : 0)) {
            saveDeviceTelemetrySettings(serverSettings);
            return serverSettings;
          }
          return localPrev;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Mantener sincronizados los ajustes de telemetría en la instancia activa de LiveLocationService
  useEffect(() => {
    liveLocationServiceRef.current?.updateTelemetrySettings(deviceTelemetrySettings);
  }, [deviceTelemetrySettings]);

  const [sysproSyncStatus, setSysproSyncStatus] = useState<SysproSyncStatusState>({
    loading: false,
    ok: null,
    lastSyncedAt: null,
    importedCount: 0,
    totalCount: 0,
    sourceUrl: null,
    diagnosticMessage: null,
  });

  const appendTelemetryLog = useCallback((entry: TelemetryDiagnosticEntry) => {
    setTelemetryLogs((prev) => [entry, ...prev].slice(0, 60));
  }, []);

  const clearTelemetryLogs = useCallback(() => {
    setTelemetryLogs([]);
  }, []);

  const configRef = useRef(config);
  configRef.current = config;
  const selectedRouteDateRef = useRef(selectedRouteDate);
  selectedRouteDateRef.current = selectedRouteDate;

  const applyLiveLocationsSummaryPayload = useCallback((payload: any) => {
    if (!payload || typeof payload !== 'object') return;
    const nowMs = Date.now();
    if (Array.isArray(payload.ubicaciones)) {
      const incoming = payload.ubicaciones as ActiveUserLocationRecord[];
      const normalizedMap = buildLiveFleetByUserMap(incoming, nowMs, ONLINE_WINDOW_SECONDS);
      setLiveFleetByUser(normalizedMap);

      const normalizedList = Object.values(normalizedMap);
      if (normalizedList.length > 0) {
        setManagedUsers((prev) => {
          if (prev.length === 0) return prev;
          let changed = false;
          const next = prev.map((u) => {
            const loc = normalizedMap[normalizeFleetUserKey(u.usuario)];
            if (!loc) return u;
            if (
              u.lastGpsSyncAt === loc.timestamp &&
              u.connectionStatus === loc.connectionStatus &&
              u.lastLat === loc.lat &&
              u.lastLng === loc.lng &&
              u.batteryLevel === loc.bateria &&
              u.networkType === (loc.tipoRed || null) &&
              u.networkDetail === (loc.detalleRed || null) &&
              u.lastSpeedKmh === loc.velocidad
            ) {
              return u;
            }
            changed = true;
            return {
              ...u,
              connectionStatus: loc.connectionStatus,
              lastGpsSyncAt: loc.timestamp,
              lastLat: loc.lat,
              lastLng: loc.lng,
              lastSpeedKmh: loc.velocidad,
              batteryLevel: loc.bateria,
              batteryCharging: loc.cargando,
              batteryOrigin: loc.estadoBateriaOrigen ? String(loc.estadoBateriaOrigen) : u.batteryOrigin,
              networkType: (loc.tipoRed as ManagedUserAccessRecord['networkType']) || u.networkType || null,
              networkDetail: loc.detalleRed ?? u.networkDetail ?? null,
              deviceId: loc.deviceId || u.deviceId || null,
              deviceType: loc.tipoDispositivo,
              deviceLabel: loc.dispositivo,
            };
          });
          return changed ? next : prev;
        });
      }

      const computedOnline = normalizedList.filter(
        (l) => l.connectionStatus !== 'FUERA_DE_LINEA'
      ).length;
      const computedEnRuta = normalizedList.filter((l) => l.connectionStatus === 'EN_RUTA').length;
      const computedKm = Number(
        normalizedList.reduce((sum, l) => sum + (Number(l.todayKm) || 0), 0).toFixed(2)
      );

      setLiveLocationsSummary({
        totalTracked: normalizedList.length,
        totalOnline: computedOnline,
        totalEnRuta: computedEnRuta,
        totalKm: Math.max(computedKm, Number(payload.totalKm ?? 0)),
        updatedAt:
          typeof payload.timestamp === 'string'
            ? payload.timestamp
            : formatEcuadorLocalIso(nowMs),
      });
      return;
    }

    setLiveLocationsSummary({
      totalTracked: Number(payload.totalTracked ?? 0),
      totalOnline: Number(payload.totalOnline ?? 0),
      totalEnRuta: Number(payload.totalEnRuta ?? 0),
      totalKm: Number(payload.totalKm ?? 0),
      updatedAt:
        typeof payload.timestamp === 'string'
          ? payload.timestamp
          : formatEcuadorLocalIso(nowMs),
    });
  }, []);

  const liveLocationsRefreshGuardRef = useRef(new SingleFlightGuard());
  const allRoutesRefreshGuardRef = useRef(new SingleFlightGuard());
  const flushOfflineQueueNowRef = useRef<(() => Promise<{ succeeded: number; remaining: number }>) | null>(
    null
  );
  const realUserSessionRef = useRef<LatinaUserSession | null>(null);

  const refreshLiveLocationsNow = useCallback(async () => {
    if (isHistoricalMapModeRef.current) return;
    await liveLocationsRefreshGuardRef.current.run(async () => {
      const currentReal = realUserSessionRef.current;
      const cfg = configRef.current;
      const todayEcuador = getEcuadorTodayDateString();
      const resolvedLevel = currentReal
        ? resolveHierarchyLevelAndProfile(currentReal.rol, currentReal.usuario).level
        : 1;
      const res = await fetchActiveLiveLocations({
        endpoint:
          (cfg.ubicacionesActivasEndpoint || '').trim() || LATINA_UBICACIONES_ACTIVAS_PATH,
        apiBaseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        usuario: currentReal?.usuario || '',
        nivel: resolvedLevel,
        minutosOnline: DEFAULT_MINUTOS_ONLINE,
        soloHoy: true,
        fecha: todayEcuador,
      });
      if (res.ok) {
        if (isHistoricalMapModeRef.current) return;
        const todayOnly = filterFleetRecordsForDate(res.ubicaciones, todayEcuador, true);
        applyLiveLocationsSummaryPayload({
          ubicaciones: todayOnly,
          totalTracked: todayOnly.length,
          totalOnline: todayOnly.filter((l) => l.connectionStatus !== 'FUERA_DE_LINEA').length,
          totalEnRuta: todayOnly.filter((l) => l.connectionStatus === 'EN_RUTA').length,
          totalKm: Number(
            todayOnly.reduce((sum, l) => sum + (Number(l.todayKm) || 0), 0).toFixed(2)
          ),
          timestamp: formatEcuadorLocalIso(),
        });
      } else if (res.error) {
        appendTelemetryLog({
          id: `poll-err-${Date.now()}`,
          timestamp: formatEcuadorLocalIso(),
          level: 'WARN',
          event: 'POLL_LOCATIONS',
          message: res.error,
        });
      }
    });
  }, [applyLiveLocationsSummaryPayload, appendTelemetryLog]);

  const applyServerSnapshotToContext = useCallback((rawSnap: LiveOperationsSnapshot) => {
    if (!rawSnap || typeof rawSnap !== 'object') return;
    const baseEmpty = createEmptyProductionSnapshot();
    const snap: LiveOperationsSnapshot = {
      ...baseEmpty,
      ...rawSnap,
      revision: typeof rawSnap.revision === 'number' ? rawSnap.revision : 0,
      agents: rawSnap.agents && typeof rawSnap.agents === 'object' ? rawSnap.agents : {},
      clients: Array.isArray(rawSnap.clients) ? rawSnap.clients : [],
      invoices: Array.isArray(rawSnap.invoices) ? rawSnap.invoices : [],
      alerts: Array.isArray(rawSnap.alerts) ? rawSnap.alerts : [],
      geofences: Array.isArray(rawSnap.geofences) ? rawSnap.geofences : [],
      committedOpportunities:
        rawSnap.committedOpportunities && typeof rawSnap.committedOpportunities === 'object'
          ? rawSnap.committedOpportunities
          : {},
      auditLogs: Array.isArray(rawSnap.auditLogs) ? rawSnap.auditLogs : [],
      gpsFraudAlerts: Array.isArray(rawSnap.gpsFraudAlerts) ? rawSnap.gpsFraudAlerts : [],
    };
    setRealtimeSnapshot((prev) => {
      if (snap.revision < prev.revision && snap.revision !== 0) {
        return prev;
      }
      return snap;
    });
    if (typeof snap.connectedClients === 'number') {
      setRealtimeConnectedClients(snap.connectedClients);
    }
    if (Array.isArray(snap.auditLogs)) {
      setAuditLogs(snap.auditLogs);
      saveAuditLogs(snap.auditLogs);
    }
    if (Array.isArray(snap.gpsFraudAlerts)) {
      setGpsFraudAlerts(snap.gpsFraudAlerts);
      saveGpsFraudAlerts(snap.gpsFraudAlerts);
    }
  }, []);

  const flushPendingRealtimeQueue = useCallback(async () => {
    if (pendingSyncQueueRef.current.length === 0) return;
    const queueCopy = [...pendingSyncQueueRef.current];
    pendingSyncQueueRef.current = [];
    for (let i = 0; i < queueCopy.length; i++) {
      const envelope = queueCopy[i];
      const resp = await safeFetchJson('/api/realtime/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
        timeoutMs: 10000,
      });
      if (!resp.ok) {
        pendingSyncQueueRef.current = [...queueCopy.slice(i), ...pendingSyncQueueRef.current];
        break;
      }
    }
  }, []);

  const publishRealtimeEvent = useCallback(
    (eventType: RealtimeSyncEventType, payload: Record<string, any>) => {
      const envelope: RealtimeSyncEnvelope = {
        eventId: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        clientId: realtimeClientIdRef.current,
        eventType,
        timestamp: new Date().toISOString(),
        payload,
      };

      // Actualización optimista local inmediata
      setRealtimeSnapshot((prev) => applyRealtimeEventToSnapshot(prev, envelope));

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        pendingSyncQueueRef.current.push(envelope);
        return;
      }

      safeFetchJson<{ ok?: boolean; snapshot?: LiveOperationsSnapshot }>('/api/realtime/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
        timeoutMs: 10000,
      })
        .then((res) => {
          if (!res.ok) {
            pendingSyncQueueRef.current.push(envelope);
            return;
          }
          if (res.data?.ok && res.data.snapshot) {
            applyServerSnapshotToContext(res.data.snapshot);
          }
        })
        .catch(() => {
          pendingSyncQueueRef.current.push(envelope);
        });
    },
    [applyServerSnapshotToContext]
  );

  // Suscripción persistente SSE + reconexión exponencial segura + recuperación de estado inicial
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let consecutiveFailures = 0;

    const scheduleReconnect = () => {
      if (!active) return;
      consecutiveFailures += 1;
      setRealtimeConnected(false);
      if (consecutiveFailures >= 2) {
        setRealtimeStatus('DEGRADED');
      }
      const delayMs = Math.min(20000, 3000 * Math.pow(2, Math.min(consecutiveFailures - 1, 3)));
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        if (active) {
          hydrateFromRest();
          connectStream();
        }
      }, delayMs);
    };

    const hydrateFromRest = async () => {
      const resp = await safeFetchJson<{ ok?: boolean; snapshot?: LiveOperationsSnapshot }>(
        '/api/realtime/state',
        { timeoutMs: 10000 }
      );
      if (!resp.ok) {
        if (active && consecutiveFailures >= 1) setRealtimeStatus('DEGRADED');
        return;
      }
      if (active && resp.data?.ok && resp.data.snapshot) {
        applyServerSnapshotToContext(resp.data.snapshot);
      }
    };

    const connectStream = () => {
      if (!active) return;
      if (eventSource) {
        try {
          eventSource.close();
        } catch {
          // noop
        }
        eventSource = null;
      }
      if (typeof EventSource === 'undefined') {
        hydrateFromRest();
        return;
      }

      const streamUrl = `/api/realtime/stream?clientId=${encodeURIComponent(
        realtimeClientIdRef.current
      )}`;

      let es: EventSource;
      try {
        es = new EventSource(streamUrl);
      } catch {
        scheduleReconnect();
        return;
      }
      eventSource = es;

      es.addEventListener('open', () => {
        if (!active) return;
        consecutiveFailures = 0;
        setRealtimeConnected(true);
        setRealtimeStatus('CONNECTED');
        flushPendingRealtimeQueue().catch(() => {});
      });

      es.addEventListener('snapshot', (ev: MessageEvent) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.snapshot) {
            consecutiveFailures = 0;
            setRealtimeConnected(true);
            setRealtimeStatus('CONNECTED');
            applyServerSnapshotToContext(parsed.snapshot);
          }
        } catch {
          // noop
        }
      });

      es.addEventListener('sync', (ev: MessageEvent) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.snapshot) {
            consecutiveFailures = 0;
            setRealtimeConnected(true);
            setRealtimeStatus('CONNECTED');
            applyServerSnapshotToContext(parsed.snapshot);
          }
        } catch {
          // noop
        }
      });

      es.addEventListener('presence', (ev: MessageEvent) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(ev.data);
          if (typeof parsed?.connectedClients === 'number') {
            setRealtimeConnectedClients(parsed.connectedClients);
          }
        } catch {
          // noop
        }
      });

      es.addEventListener('location_update', (ev: MessageEvent) => {
        if (!active || isHistoricalMapModeRef.current) return;
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.summary) {
            const todayEcuador = getEcuadorTodayDateString();
            const filteredList = Array.isArray(parsed.summary.ubicaciones)
              ? filterFleetRecordsForDate(parsed.summary.ubicaciones, todayEcuador, true)
              : undefined;
            applyLiveLocationsSummaryPayload(
              filteredList
                ? { ...parsed.summary, ubicaciones: filteredList }
                : parsed.summary
            );
          }
          const loc = parsed?.location;
          if (
            loc &&
            typeof loc.usuario === 'string' &&
            isValidNonZeroCoordinate(loc.lat, loc.lng) &&
            typeof loc.timestamp === 'string' &&
            loc.timestamp.slice(0, 10) === getLocalTodayDateString()
          ) {
            const uKey = loc.usuario.trim().toUpperCase();
            setDbRouteHistoryByUser((prev) => {
              const existing = prev[uKey] || [];
              const last = existing[existing.length - 1];
              if (
                last &&
                Math.abs(last.lat - Number(loc.lat)) < 0.00001 &&
                Math.abs(last.lng - Number(loc.lng)) < 0.00001 &&
                last.timestamp === loc.timestamp
              ) {
                return prev;
              }
              const nextPt: LocationHistoryPoint = {
                usuario: loc.usuario,
                lat: Number(loc.lat),
                lng: Number(loc.lng),
                timestamp: loc.timestamp,
                velocidad: Number(loc.velocidad) || 0,
                precision: Number(loc.precision) || 10,
                bateria: loc.bateria ?? null,
                cargando: loc.cargando ?? null,
                tipoDispositivo: loc.tipoDispositivo ?? null,
                dispositivo: loc.dispositivo || 'Navegador',
                enRuta: Boolean(loc.enRuta),
              };
              return {
                ...prev,
                [uKey]: [...existing, nextPt].slice(-1500),
              };
            });
          }
        } catch {
          // noop
        }
      });

      es.addEventListener('visits_updated', (ev: MessageEvent) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(ev.data);
          if (!parsed?.visit) return;
          const normalizedList = normalizeVisitsResponse([parsed.visit]);
          const incomingVisit = normalizedList[0];
          if (!incomingVisit) return;

          const activeDate = selectedRouteDateRef.current || getLocalTodayDateString();
          if (incomingVisit.fechaCheckIn.slice(0, 10) !== activeDate) return;

          const nextDb = [
            ...lastDbVisitsRef.current.filter(
              (v) =>
                v.id !== incomingVisit.id &&
                (!incomingVisit.localId || v.localId !== incomingVisit.localId)
            ),
            { ...incomingVisit, syncStatus: 'SYNCED' as const },
          ];
          lastDbVisitsRef.current = nextDb;

          const pendingItems = sharedOfflineSyncQueue.getItems('CLIENT_VISIT').map((item) => {
            const p = item.payload as Record<string, any>;
            return {
              id: String(p.localId || item.id),
              localId: String(p.localId || item.id),
              usuario: String(p.usuario || ''),
              nombreCompleto: String(p.nombreCompleto || p.usuario || 'Ejecutivo'),
              rol: String(p.rol || 'EJECUTIVO'),
              codigoSupervisor: String(p.codigoSupervisor || ''),
              zona: String(p.zona || ''),
              codigoCliente: String(p.codigoCliente || ''),
              nombreCliente: String(p.nombreCliente || 'Cliente'),
              latVisita: Number(p.latVisita) || 0,
              lngVisita: Number(p.lngVisita) || 0,
              latCliente: p.latCliente ?? null,
              lngCliente: p.lngCliente ?? null,
              distanciaMetros: p.distanciaMetros ?? null,
              dentroGeocerca: Boolean(p.dentroGeocerca),
              tipoVisita: p.tipoVisita || 'Seguimiento',
              resultado: p.resultado || 'Visitado',
              observaciones: String(p.observaciones || ''),
              fotoBase64: typeof p.fotoBase64 === 'string' ? p.fotoBase64 : null,
              fechaCheckIn: String(p.fechaCheckIn || item.createdAt),
              fechaCheckOut: String(p.fechaCheckOut || item.createdAt),
              duracionMinutos: Math.max(1, Number(p.duracionMinutos) || 1),
              bateria: p.bateria ?? null,
              tipoDispositivo: p.tipoDispositivo ?? null,
              montoVenta: Number(p.montoVenta) || undefined,
              montoCobrado: Number(p.montoCobrado) || undefined,
              syncStatus: 'PENDING_SYNC' as const,
            };
          });

          setPersistedVisits(mergeDbAndPendingVisits(nextDb, pendingItems, activeDate));
        } catch {
          // noop
        }
      });

      es.addEventListener('users_directory_updated', () => {
        if (!active) return;
        safeFetchJson<{ ok?: boolean; users?: unknown[] }>('/api/team/directory', {
          timeoutMs: 10000,
        })
          .then((res) => {
            const json = res.ok ? res.data : null;
            if (active && json?.ok && Array.isArray(json.users)) {
              const cleaned = json.users
                .map(sanitizeManagedUserRecord)
                .filter((r: ManagedUserAccessRecord | null): r is ManagedUserAccessRecord => r !== null);
              if (cleaned.length > 0) {
                setManagedUsers((prev) => {
                  if (prev.length === 0) return cleaned;
                  const byKey = new Map(prev.map((u) => [u.usuario.trim().toUpperCase(), u]));
                  for (const fresh of cleaned) {
                    const key = fresh.usuario.trim().toUpperCase();
                    const existing = byKey.get(key);
                    byKey.set(key, existing ? { ...existing, ...fresh } : fresh);
                  }
                  return Array.from(byKey.values());
                });
              }
            }
          })
          .catch(() => {});
      });

      es.addEventListener('device_telemetry_settings_updated', (ev: MessageEvent) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.settings) {
            const cleaned = sanitizeDeviceTelemetrySettings(parsed.settings);
            saveDeviceTelemetrySettings(cleaned);
            setDeviceTelemetrySettings(cleaned);
          }
        } catch {
          // noop
        }
      });

      es.onerror = () => {
        if (!active) return;
        try {
          es.close();
        } catch {
          // noop
        }
        eventSource = null;
        scheduleReconnect();
      };
    };

    const handleOnline = () => {
      consecutiveFailures = 0;
      flushPendingRealtimeQueue().catch(() => {});
      hydrateFromRest();
      connectStream();
    };

    hydrateFromRest();
    connectStream();
    window.addEventListener('online', handleOnline);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (eventSource) {
        try {
          eventSource.close();
        } catch {
          // noop
        }
        eventSource = null;
      }
    };
  }, [applyServerSnapshotToContext, flushPendingRealtimeQueue]);

  // SESIÓN AUTENTICADA REAL (NUNCA se sobreescribe al simular perfiles; cero usuarios mock)
  const [realUser, setRealUser] = useState<LatinaUserSession | null>(() => {
    const initialCfg = loadSysConfig();
    const existing = loadUserSession(initialCfg);
    return existing || null;
  });

  // PERFIL SIMULADO ACTIVO (exclusivo XBRIONES)
  const [activeImpersonation, setActiveImpersonation] =
    useState<ActiveImpersonationState | null>(null);
  const [isRolePermissionsDrawerOpen, setIsRolePermissionsDrawerOpen] = useState<boolean>(false);
  const [configuringProfileId, setConfiguringProfileId] =
    useState<SystemProfileId>('SUPER_ADMIN');

  // VALIDACIÓN DE USUARIOS Y ACCESOS INDIVIDUALES (SUPER ADMIN)
  const [managedUsers, setManagedUsers] = useState<ManagedUserAccessRecord[]>(() =>
    loadManagedUsersFromStorage()
  );
  const [isManagedUsersLoading, setIsManagedUsersLoading] = useState<boolean>(false);
  const [adminAuthToken, setAdminAuthToken] = useState<string | null>(null);
  const [isUserAccessModalOpen, setIsUserAccessModalOpen] = useState<boolean>(false);

  const isSuperAdmin = useMemo(() => isSuperAdminSession(realUser), [realUser]);
  realUserSessionRef.current = realUser;
  const isSuperAdminXbriones = useMemo(() => isXbrionesSuperAdmin(realUser), [realUser]);

  // Limpiar cualquier estado administrativo si realUser deja de ser Super Admin / XBRIONES
  useEffect(() => {
    if (!isSuperAdminXbriones) {
      setActiveImpersonation(null);
      setIsRolePermissionsDrawerOpen(false);
    }
    if (!isSuperAdmin) {
      setAdminAuthToken(null);
      setIsUserAccessModalOpen(false);
    }
  }, [isSuperAdminXbriones, isSuperAdmin]);

  const effectiveProfileState = useMemo(
    () => buildEffectiveSessionForProfile(realUser, activeImpersonation, managedUsers),
    [realUser, activeImpersonation, managedUsers]
  );

  // Estado persistente de seguimiento continuo en segundo plano (localStorage + IndexedDB)
  const [activeTrackingSession, setActiveTrackingSession] =
    useState<ActiveTrackingSessionRecord | null>(() => loadActiveTrackingSessionSync());
  const activeTrackingSessionRef = useRef<ActiveTrackingSessionRecord | null>(activeTrackingSession);
  activeTrackingSessionRef.current = activeTrackingSession;

  const [gpsPermissionState, setGpsPermissionState] = useState<
    'granted' | 'prompt' | 'denied' | 'unknown'
  >('unknown');
  const [gateCompletedThisSession, setGateCompletedThisSession] = useState<boolean>(false);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [isStopRouteModalOpen, setIsStopRouteModalOpen] = useState<boolean>(false);
  const wakeLockSentinelRef = useRef<{ release?: () => Promise<void> } | null>(null);

  // Hidratar sesión de rastreo desde IndexedDB al arrancar / recargar
  useEffect(() => {
    let active = true;
    loadActiveTrackingSessionAsync()
      .then((record) => {
        if (active && record) {
          setActiveTrackingSession(record);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Monitorear permiso de geolocalización en tiempo real (detecta revocación en caliente)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('permissions' in navigator) || !navigator.permissions?.query) {
      return;
    }
    let active = true;
    let permStatus: PermissionStatus | null = null;
    const handlePermChange = () => {
      if (!active || !permStatus) return;
      const st = permStatus.state as 'granted' | 'prompt' | 'denied';
      setGpsPermissionState(st);
      if (st === 'denied') {
        setGateCompletedThisSession(false);
      }
    };
    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((status) => {
        if (!active) return;
        permStatus = status;
        handlePermChange();
        status.addEventListener?.('change', handlePermChange);
      })
      .catch(() => {});
    return () => {
      active = false;
      permStatus?.removeEventListener?.('change', handlePermChange);
    };
  }, []);

  // Reiniciar estado de asistente al cambiar de usuario autenticado
  useEffect(() => {
    if (!realUser) {
      setGateCompletedThisSession(false);
      setIsStopRouteModalOpen(false);
      return;
    }
    const existing = activeTrackingSessionRef.current;
    const matchesUser =
      Boolean(existing?.active) &&
      String(existing?.usuario || '').trim().toUpperCase() ===
        String(realUser.usuario || '').trim().toUpperCase();
    if (matchesUser && gpsPermissionState === 'granted') {
      // Auto-reanudación transparente al recargar/reabrir PWA
      setGateCompletedThisSession(true);
    }
  }, [realUser?.usuario, gpsPermissionState]);

  const isRouteTrackingActive = useMemo(() => {
    if (!realUser || !activeTrackingSession?.active) return false;
    return (
      String(activeTrackingSession.usuario || '').trim().toUpperCase() ===
      String(realUser.usuario || '').trim().toUpperCase()
    );
  }, [realUser, activeTrackingSession]);

  const isBackgroundTrackingGateRequired = useMemo(() => {
    if (!realUser) return false;
    // Si el usuario finalizó explícitamente su ruta (FINALIZAR_RUTA) y no fue revocado el GPS,
    // no lo atrapamos de nuevo en el modal bloqueante; puede consultar su resumen o cerrar sesión.
    const explicitlyStoppedRoute =
      activeTrackingSession &&
      activeTrackingSession.active === false &&
      activeTrackingSession.stopReason === 'FINALIZAR_RUTA' &&
      String(activeTrackingSession.usuario || '').trim().toUpperCase() ===
        String(realUser.usuario || '').trim().toUpperCase();
    if (explicitlyStoppedRoute && gpsPermissionState !== 'denied') {
      return false;
    }
    return shouldRequireBackgroundTrackingGate({
      hasSession: Boolean(realUser),
      activeTrackingSession,
      sessionUsername: realUser.usuario,
      gpsPermissionState,
      isStandaloneLaunch: isStandalonePwa(),
      gateCompletedThisSession,
    });
  }, [realUser, activeTrackingSession, gpsPermissionState, gateCompletedThisSession]);

  // Gestión automática de Screen Wake Lock mientras la ruta esté activa (se re-adquiere en visibilitychange)
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof document === 'undefined') return;
    if (!isRouteTrackingActive) {
      if (wakeLockSentinelRef.current) {
        wakeLockSentinelRef.current.release?.().catch(() => {});
        wakeLockSentinelRef.current = null;
      }
      setWakeLockActive(false);
      return;
    }

    let cancelled = false;
    const acquireWakeLock = async () => {
      try {
        const navWithWake = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void>; addEventListener?: (ev: string, fn: () => void) => void }> };
        };
        if (!navWithWake?.wakeLock?.request) return;
        const sentinel = await navWithWake.wakeLock.request('screen');
        if (cancelled) {
          sentinel?.release?.().catch(() => {});
          return;
        }
        wakeLockSentinelRef.current = sentinel;
        setWakeLockActive(true);
        sentinel?.addEventListener?.('release', () => {
          if (!cancelled) setWakeLockActive(false);
        });
      } catch {
        if (!cancelled) setWakeLockActive(false);
      }
    };

    void acquireWakeLock();

    const handleVisibilityReacquire = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityReacquire);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityReacquire);
      if (wakeLockSentinelRef.current) {
        wakeLockSentinelRef.current.release?.().catch(() => {});
        wakeLockSentinelRef.current = null;
      }
      setWakeLockActive(false);
    };
  }, [isRouteTrackingActive]);

  const buildPreviewTrackingSessionConfig = useCallback((): ActiveTrackingSessionRecord => {
    const actor = realUser;
    const myRecord = actor ? findManagedUserByUsername(managedUsers, actor.usuario) : null;
    const resolvedRole = actor
      ? resolveHierarchyLevelAndProfile(actor.rol, actor.usuario)
      : { roleDisplayLabel: 'EJECUTIVO', level: 1 };
    return buildActiveTrackingSessionRecord({
      usuario: actor?.usuario || '',
      nombreCompleto: actor?.nombreCompleto || '',
      rol: resolvedRole.roleDisplayLabel,
      nivelJerarquico: resolvedRole.level,
      codigoSupervisor: myRecord?.supervisorAsignado || '',
      zona: myRecord?.zona || actor?.sucursal || 'Nacional',
      apiBaseUrl: config.baseUrl,
      apiKey: config.apiKey,
      active: true,
      enRuta: true,
    });
  }, [realUser, managedUsers, config.baseUrl, config.apiKey]);

  const completeBackgroundTrackingGate = useCallback(
    async (result?: { coords?: { lat: number; lng: number; accuracy: number } }) => {
      if (!realUser) return;
      const nextSession = buildPreviewTrackingSessionConfig();
      await saveActiveTrackingSession(nextSession);
      setActiveTrackingSession(nextSession);
      setGpsPermissionState('granted');
      setGateCompletedThisSession(true);

      // Registrar sync / periodicSync en SW de forma segura
      void triggerBackgroundSyncRegistration().catch(() => {});

      // Si tenemos lectura GPS inicial del asistente, transmitirla enseguida
      if (result?.coords && liveLocationServiceRef.current) {
        void liveLocationServiceRef.current.publishManualPosition({
          lat: result.coords.lat,
          lng: result.coords.lng,
          precision: result.coords.accuracy,
          velocidad: 0,
          enRuta: true,
        });
      }

      const startEntry = createAuditLogEntry({
        usuario: realUser.usuario,
        nombreUsuario: realUser.nombreCompleto,
        rol: realUser.rol,
        sucursal: realUser.sucursal,
        eventType: 'CAMBIO_RUTA',
        alertState: 'NORMAL',
        lat: result?.coords?.lat,
        lng: result?.coords?.lng,
        detail: `Ruta continua y permisos en segundo plano activados por ${realUser.usuario}.`,
      });
      setAuditLogs((prev) => {
        const next = [startEntry, ...prev];
        saveAuditLogs(next);
        return next;
      });
    },
    [realUser, buildPreviewTrackingSessionConfig]
  );

  /**
   * ÚNICO método autorizado para detener el rastreo continuo de trayectoria.
   * Solo puede invocarse desde el botón explícito "Finalizar Ruta" (con confirmación)
   * o desde "Cerrar Sesión".
   */
  const stopActiveRouteTracking = useCallback(
    async (reason: TrackingStopReason) => {
      const actor = realUserSessionRef.current;

      // 1. Vaciar cola offline + cola IndexedDB antes de detener
      try {
        await flushOfflineQueueNowRef.current?.();
      } catch {
        // continuar con cierre seguro
      }
      try {
        await flushPendingGpsPointsFromIdb();
      } catch {
        // continuar
      }

      // 2. Enviar punto de cierre con enRuta: false y detener LiveLocationService / watchPosition
      if (liveLocationServiceRef.current) {
        try {
          await liveLocationServiceRef.current.sendClosingRouteSignal(reason);
        } catch {
          liveLocationServiceRef.current.stop();
        }
      }

      // 3. Liberar Screen Wake Lock
      if (wakeLockSentinelRef.current) {
        try {
          await wakeLockSentinelRef.current.release?.();
        } catch {
          // ignore
        }
        wakeLockSentinelRef.current = null;
      }
      setWakeLockActive(false);

      // 4. Detener servicio nativo en primer plano si corre en APK Android
      try {
        if (typeof window !== 'undefined') {
          await window.GeoLatinaNativeBridge?.stopForegroundLocationService?.();
        }
      } catch {
        // ignore
      }

      // 5. Marcar sesión de rastreo como active: false en localStorage e IndexedDB
      const nowIso = formatEcuadorLocalIso(new Date());
      const prevSession = activeTrackingSessionRef.current;
      const closedRecord: ActiveTrackingSessionRecord = prevSession
        ? {
            ...prevSession,
            active: false,
            enRuta: false,
            stoppedAt: nowIso,
            stopReason: reason,
            updatedAt: nowIso,
          }
        : buildActiveTrackingSessionRecord({
            usuario: actor?.usuario || '',
            nombreCompleto: actor?.nombreCompleto || '',
            rol: actor?.rol || 'EJECUTIVO',
            nivelJerarquico: actor?.hierarchyLevel || 1,
            apiBaseUrl: configRef.current.baseUrl,
            apiKey: configRef.current.apiKey,
            active: false,
            enRuta: false,
            stoppedAt: nowIso,
            stopReason: reason,
          });

      await saveActiveTrackingSession(closedRecord);
      setActiveTrackingSession(closedRecord);
      setLiveGpsActive(false);
      setIsStopRouteModalOpen(false);

      if (actor) {
        const stopEntry = createAuditLogEntry({
          usuario: actor.usuario,
          nombreUsuario: actor.nombreCompleto,
          rol: actor.rol,
          sucursal: actor.sucursal,
          eventType: reason === 'FINALIZAR_RUTA' ? 'CAMBIO_RUTA' : 'CIERRE_SESION',
          alertState: 'NORMAL',
          detail:
            reason === 'FINALIZAR_RUTA'
              ? `Ruta finalizada manualmente por ${actor.usuario}. Registro de trayectoria detenido.`
              : `Rastreo GPS detenido limpiamente por Cierre de Sesión de ${actor.usuario}.`,
        });
        setAuditLogs((prev) => {
          const next = [stopEntry, ...prev];
          saveAuditLogs(next);
          return next;
        });
      }
    },
    []
  );

  const resumeRouteTrackingFromUi = useCallback(() => {
    setGateCompletedThisSession(false);
    setActiveTrackingSession((prev) =>
      prev
        ? { ...prev, stopReason: undefined }
        : null
    );
  }, []);

  const user = effectiveProfileState.activeSession;
  const isImpersonating = effectiveProfileState.isImpersonating;
  const activeSpecificUserLabel = effectiveProfileState.activeSpecificUserLabel;

  const userAccessResolution = useMemo(
    () => resolveEffectivePermissionsForUser(user, rolePermissionsConfig, managedUsers),
    [user, rolePermissionsConfig, managedUsers]
  );

  const activeProfileId: SystemProfileId = isImpersonating
    ? effectiveProfileState.activeProfileId
    : userAccessResolution.effectiveProfileId;

  const activeProfileLabel: string = useMemo(() => {
    if (isImpersonating) return effectiveProfileState.activeProfileLabel;
    const def = SYSTEM_PROFILE_DEFINITIONS.find((p) => p.id === activeProfileId);
    return def?.label || effectiveProfileState.activeProfileLabel;
  }, [isImpersonating, effectiveProfileState.activeProfileLabel, activeProfileId]);

  const activePermissions: ProfilePermissionsSet = useMemo(() => {
    if (isImpersonating) {
      return (
        rolePermissionsConfig[effectiveProfileState.activeProfileId] ||
        getDefaultPermissionsForProfile(effectiveProfileState.activeProfileId)
      );
    }
    return userAccessResolution.permissions;
  }, [
    isImpersonating,
    rolePermissionsConfig,
    effectiveProfileState.activeProfileId,
    userAccessResolution.permissions,
  ]);

  const pendingUsersCount = useMemo(
    () => managedUsers.filter((u) => u.validationStatus === 'PENDIENTE').length,
    [managedUsers]
  );

  const [lastPingResult, setLastPingResult] = useState<PingDiagnosticResult | null>(null);
  const [isSysConfigOpen, setIsSysConfigOpen] = useState<boolean>(false);
  const [sysConfigInitialTab, setSysConfigInitialTab] = useState<SysConfigTabId>('interconexion');
  const [isAuditHistoryOpen, setIsAuditHistoryOpen] = useState<boolean>(false);
  const [isGpsFraudDrawerOpen, setIsGpsFraudDrawerOpen] = useState<boolean>(false);
  const [isUiBuilderOpen, setIsUiBuilderOpen] = useState<boolean>(false);

  const apiSemaphore: ApiConnectionSemaphore = useMemo(() => {
    if (!config.baseUrl || !config.baseUrl.trim().startsWith('http')) {
      return 'UNCONFIGURED';
    }
    if (lastPingResult?.ok || realUser?.authMode === 'API_IIS_LIVE') {
      return 'CONNECTED';
    }
    if (config.operationMode === 'HYBRID_CONTINGENCY') {
      return 'CONTINGENCY';
    }
    return lastPingResult && !lastPingResult.ok ? 'CONTINGENCY' : 'CONNECTED';
  }, [config.baseUrl, config.operationMode, lastPingResult, realUser?.authMode]);

  const apiFetch = useCallback(
    async <T = any>(endpoint: string, options: RequestInit = {}) => {
      return executeLatinaApiFetch<T>(endpoint, options, config, realUser || user);
    },
    [config, realUser, user]
  );

  // Sync CSS variables when uiConfig changes
  useEffect(() => {
    applyUiConfigToDocumentRoot(uiConfig);
  }, [uiConfig]);

  // Verificar conectividad real con Syspro Users API al iniciar el aplicativo
  useEffect(() => {
    let active = true;
    pingLatinaApiServer(config)
      .then((res) => {
        if (active) setLastPingResult(res);
      })
      .catch(() => {
        // noop
      });
    return () => {
      active = false;
    };
  }, [config.baseUrl, config.authEndpoint]);

  // Expose global window.GEOLATINA_SYSTEM
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.GEOLATINA_SYSTEM = {
        user,
        realUser,
        config,
        uiConfig,
        rolePermissionsConfig,
        auditLogs,
        gpsFraudAlerts,
        apiFetch,
      };
    }
  }, [user, realUser, config, uiConfig, rolePermissionsConfig, auditLogs, gpsFraudAlerts, apiFetch]);

  // Record audit log entry and attempt background sync with LatinaWebApi
  const recordAuditAction = useCallback(
    (params: {
      eventType: GeoAuditEventType;
      alertState?: GeoAuditAlertState;
      detail: string;
      lat?: number;
      lng?: number;
    }) => {
      const auditActor = realUser || user;
      const taggedDetail =
        isImpersonating && !params.detail.includes('PRUEBA')
          ? `[PRUEBA POR ${auditActor?.usuario?.toUpperCase() || 'XBRIONES'} como ${user?.usuario?.toUpperCase() || activeProfileLabel}] ${params.detail}`
          : params.detail;
      const entry = createAuditLogEntry({
        usuario: auditActor?.usuario || 'sistema',
        nombreUsuario: auditActor?.nombreCompleto || 'Operador GEOLATINA',
        rol: isImpersonating ? `${auditActor?.rol || 'ADMIN'} (Simulando: ${activeProfileLabel})` : auditActor?.rol || 'SISTEMA',
        sucursal: user?.sucursal || auditActor?.sucursal || config.defaultSucursal,
        lat: params.lat,
        lng: params.lng,
        eventType: params.eventType,
        alertState: params.alertState,
        detail: taggedDetail,
      });

      setAuditLogs((prev) => {
        const next = [entry, ...prev];
        saveAuditLogs(next);
        return next;
      });

      publishRealtimeEvent('AUDIT_APPEND', { entry });

      if (
        config.auditLogEndpoint &&
        apiSemaphore === 'CONNECTED' &&
        auditActor?.authMode === 'API_IIS_LIVE'
      ) {
        executeLatinaApiFetch(
          config.auditLogEndpoint,
          {
            method: 'POST',
            body: JSON.stringify(entry),
          },
          config,
          auditActor
        ).catch(() => {
          // Offline resilience maintained in localStorage + IndexedDB
        });
      }

      return entry;
    },
    [realUser, user, isImpersonating, activeProfileLabel, config, apiSemaphore, publishRealtimeEvent]
  );

  // =========================================================================
  // CONTROLES EXCLUSIVOS DE XBRIONES: CAMBIO DE PERFIL Y CONFIGURADOR EN VIVO
  // =========================================================================
  const switchImpersonatedProfile = useCallback(
    (profileId: SystemProfileId, specificUserId?: string) => {
      if (!isSuperAdminXbriones) return;
      if (profileId === 'SUPER_ADMIN') {
        setActiveImpersonation(null);
        setConfiguringProfileId('SUPER_ADMIN');
        return;
      }
      setActiveImpersonation({ profileId, specificUserId });
      setConfiguringProfileId(profileId);
      recordAuditAction({
        eventType: 'CONFIG_SISTEMA',
        alertState: 'NORMAL',
        detail: `XBRIONES activó modo "Ver como" -> Perfil ${profileId}${specificUserId ? ` (${specificUserId})` : ''}.`,
      });
    },
    [isSuperAdminXbriones, recordAuditAction]
  );

  const exitImpersonationToSuperAdmin = useCallback(() => {
    if (!isSuperAdminXbriones) return;
    setActiveImpersonation(null);
    setConfiguringProfileId('SUPER_ADMIN');
  }, [isSuperAdminXbriones]);

  const openRolePermissionsDrawer = useCallback(
    (profileId?: SystemProfileId) => {
      if (!isSuperAdminXbriones) return;
      setConfiguringProfileId(profileId || activeProfileId);
      setIsRolePermissionsDrawerOpen(true);
    },
    [isSuperAdminXbriones, activeProfileId]
  );

  const closeRolePermissionsDrawer = useCallback(() => {
    setIsRolePermissionsDrawerOpen(false);
  }, []);

  const toggleProfilePermissionLive = useCallback(
    (profileId: SystemProfileId, key: PermissionKey, value?: boolean) => {
      if (!isSuperAdminXbriones) return;
      setRolePermissionsConfig((prev) => {
        const current = prev[profileId] || getDefaultPermissionsForProfile(profileId);
        const nextVal = typeof value === 'boolean' ? value : !current[key];
        return {
          ...prev,
          [profileId]: {
            ...current,
            [key]: nextVal,
          },
        };
      });
    },
    [isSuperAdminXbriones]
  );

  const saveProfilePermissionsMatrix = useCallback(
    (profileId: SystemProfileId) => {
      if (!isSuperAdminXbriones) return rolePermissionsConfig;
      const saved = saveRolePermissionsConfig(rolePermissionsConfig);
      recordAuditAction({
        eventType: 'CONFIG_SISTEMA',
        alertState: 'NORMAL',
        detail: `XBRIONES guardó la matriz rolePermissionsConfig para el perfil ${profileId}.`,
      });
      return saved;
    },
    [isSuperAdminXbriones, rolePermissionsConfig, recordAuditAction]
  );

  const resetProfilePermissionsToDefault = useCallback(
    (profileId: SystemProfileId) => {
      const defaults = getDefaultPermissionsForProfile(profileId);
      if (!isSuperAdminXbriones) return defaults;
      setRolePermissionsConfig((prev) => {
        const next = {
          ...prev,
          [profileId]: defaults,
        };
        saveRolePermissionsConfig(next);
        return next;
      });
      recordAuditAction({
        eventType: 'CONFIG_SISTEMA',
        alertState: 'NORMAL',
        detail: `XBRIONES restableció permisos por defecto para el perfil ${profileId}.`,
      });
      return defaults;
    },
    [isSuperAdminXbriones, recordAuditAction]
  );

  // =========================================================================
  // VALIDACIÓN DE USUARIOS Y ACCESOS INDIVIDUALES (SUPER ADMIN)
  // =========================================================================
  const ensureAdminAuthToken = useCallback(async (): Promise<string | null> => {
    if (!isSuperAdmin || !realUser) return null;
    if (adminAuthToken) return adminAuthToken;
    const resp = await safeFetchJson<{ ok?: boolean; token?: string }>('/api/admin/session-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        usuario: realUser.usuario,
        rol: realUser.rol,
      }),
      timeoutMs: 10000,
    });
    if (resp.ok && resp.data?.ok && typeof resp.data.token === 'string') {
      setAdminAuthToken(resp.data.token);
      return resp.data.token;
    }
    return null;
  }, [isSuperAdmin, realUser, adminAuthToken]);

  const refreshManagedUsers = useCallback(async (): Promise<ManagedUserAccessRecord[]> => {
    if (!realUser) return managedUsers;
    setIsManagedUsersLoading(true);
    try {
      if (isSuperAdmin) {
        const token = await ensureAdminAuthToken();
        if (token) {
          const resp = await safeFetchJson<{ ok?: boolean; users?: unknown[] }>(
            '/api/admin/users-access',
            {
              headers: {
                Authorization: `Bearer ${token}`,
              },
              timeoutMs: 10000,
            }
          );
          if (resp.ok && resp.data?.ok && Array.isArray(resp.data.users)) {
            const cleaned = resp.data.users
              .map(sanitizeManagedUserRecord)
              .filter((r: ManagedUserAccessRecord | null): r is ManagedUserAccessRecord => r !== null);
            setManagedUsers(cleaned);
            saveManagedUsersToStorage(cleaned);
            return cleaned;
          }
        }
      } else {
        const resp = await safeFetchJson<{ ok?: boolean; users?: unknown[] }>(
          '/api/team/directory',
          { timeoutMs: 10000 }
        );
        if (resp.ok && resp.data?.ok && Array.isArray(resp.data.users)) {
          const cleaned = resp.data.users
            .map(sanitizeManagedUserRecord)
            .filter((r: ManagedUserAccessRecord | null): r is ManagedUserAccessRecord => r !== null);
          setManagedUsers(cleaned);
          saveManagedUsersToStorage(cleaned);
          return cleaned;
        }
      }
    } catch {
      // mantener estado local
    } finally {
      setIsManagedUsersLoading(false);
    }
    return managedUsers;
  }, [isSuperAdmin, realUser, managedUsers, ensureAdminAuthToken]);

  const syncUsersWithSyspro = useCallback(async (): Promise<{
    ok: boolean;
    importedCount: number;
    totalCount: number;
    diagnostic: string;
    syncedAt: string;
  }> => {
    const nowIso = new Date().toISOString();
    if (!isSuperAdmin || !realUser) {
      const msg = 'Solo el Super Administrador puede sincronizar el directorio SYSPRO.';
      return { ok: false, importedCount: 0, totalCount: managedUsers.length, diagnostic: msg, syncedAt: nowIso };
    }

    setSysproSyncStatus((prev) => ({ ...prev, loading: true }));
    setIsManagedUsersLoading(true);

    try {
      const token = await ensureAdminAuthToken();
      if (!token) {
        const diagnostic = 'No se pudo obtener token de Super Administrador para sincronizar con SYSPRO.';
        setSysproSyncStatus({
          loading: false,
          ok: false,
          lastSyncedAt: nowIso,
          importedCount: 0,
          totalCount: managedUsers.length,
          sourceUrl: null,
          diagnosticMessage: diagnostic,
        });
        return { ok: false, importedCount: 0, totalCount: managedUsers.length, diagnostic, syncedAt: nowIso };
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      if (config.baseUrl) {
        headers['x-syspro-target-base'] = config.baseUrl;
      }
      if (config.apiKey && config.apiKey.trim()) {
        const cleanKey = config.apiKey.trim();
        headers['X-API-KEY'] = cleanKey;
        headers['X-Latina-ApiKey'] = cleanKey;
      }

      const resp = await safeFetchJson<any>('/api/admin/users-access/sync-syspro', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          baseUrl: config.baseUrl || '',
          usersEndpoint: config.sysproUsersEndpoint || config.authEndpoint || '/api/syspro/users',
          apiKey: config.apiKey || '',
        }),
        timeoutMs: 10000,
      });

      const json = resp.data;
      if (json && Array.isArray(json.users)) {
        const cleaned = json.users
          .map(sanitizeManagedUserRecord)
          .filter((r: ManagedUserAccessRecord | null): r is ManagedUserAccessRecord => r !== null);
        setManagedUsers(cleaned);
        saveManagedUsersToStorage(cleaned);
      }

      const ok = Boolean(resp.ok && json?.ok);
      const importedCount = Number(json?.importedCount || 0);
      const totalCount = Number(json?.totalCount ?? managedUsers.length);
      const syncedAt = typeof json?.syncedAt === 'string' ? json.syncedAt : nowIso;
      const diagnostic =
        typeof json?.diagnostic === 'string'
          ? json.diagnostic
          : ok
          ? `Sincronización completada: ${importedCount} usuario(s).`
          : json?.error || `Error HTTP ${resp.status} al sincronizar con SYSPRO.`;

      setSysproSyncStatus({
        loading: false,
        ok,
        lastSyncedAt: syncedAt,
        importedCount,
        totalCount,
        sourceUrl: json?.sourceUrl || null,
        diagnosticMessage: diagnostic,
      });

      appendTelemetryLog({
        id: `syspro-sync-${Date.now()}`,
        timestamp: syncedAt,
        level: ok ? 'INFO' : 'WARN',
        event: 'SYSPRO_USERS_SYNC',
        message: diagnostic,
      });

      recordAuditAction({
        eventType: 'CONFIG_SISTEMA',
        alertState: ok ? 'NORMAL' : 'ADVERTENCIA',
        detail: `Sincronización directorio SYSPRO (${realUser.usuario}): ${diagnostic}`,
      });

      return { ok, importedCount, totalCount, diagnostic, syncedAt };
    } catch (err: any) {
      const diagnostic = `Error de red al sincronizar con SYSPRO: ${err?.message || 'sin conexión'}.`;
      setSysproSyncStatus({
        loading: false,
        ok: false,
        lastSyncedAt: nowIso,
        importedCount: 0,
        totalCount: managedUsers.length,
        sourceUrl: null,
        diagnosticMessage: diagnostic,
      });
      appendTelemetryLog({
        id: `syspro-sync-err-${Date.now()}`,
        timestamp: nowIso,
        level: 'ERROR',
        event: 'SYSPRO_USERS_SYNC',
        message: diagnostic,
      });
      return { ok: false, importedCount: 0, totalCount: managedUsers.length, diagnostic, syncedAt: nowIso };
    } finally {
      setIsManagedUsersLoading(false);
    }
  }, [
    isSuperAdmin,
    realUser,
    managedUsers.length,
    ensureAdminAuthToken,
    config.baseUrl,
    config.sysproUsersEndpoint,
    config.authEndpoint,
    config.apiKey,
    appendTelemetryLog,
    recordAuditAction,
  ]);

  // Sincronizar políticas de acceso y directorio jerárquico desde el servidor cuando cambia la sesión real
  useEffect(() => {
    let active = true;
    if (!realUser) return () => { active = false; };

    if (isSuperAdmin) {
      refreshManagedUsers().catch(() => {});
    } else {
      refreshManagedUsers().catch(() => {});
      safeFetchJson<any>(`/api/user-access/${encodeURIComponent(realUser.usuario)}`, {
        timeoutMs: 10000,
      })
        .then((res) => {
          const json = res.ok ? res.data : null;
          if (!active || !json?.found || !json.record) return;
          if (json.record.validationStatus === 'BLOQUEADO') {
            saveUserSession(null);
            setRealUser(null);
            return;
          }
          setManagedUsers((prev) => {
            const next = upsertManagedUserRecord(prev, {
              usuario: realUser.usuario,
              nombreCompleto: realUser.nombreCompleto,
              rolSyspro: realUser.rol,
              sucursal: realUser.sucursal,
              validationStatus: json.record.validationStatus,
              assignedProfileId: json.record.assignedProfileId,
              permissionOverrides: json.record.permissionOverrides || {},
              sysproVerified: Boolean(json.record.sysproVerified),
              validatedBy: json.record.validatedBy,
              validatedAt: json.record.validatedAt,
            });
            saveManagedUsersToStorage(next);
            return next;
          });
        })
        .catch(() => {
          // Resiliencia offline usando caché local
        });
    }

    return () => {
      active = false;
    };
  }, [realUser?.usuario, realUser?.rol, isSuperAdmin]);

  // Rastreo GPS en tiempo real (watchPosition + POST /api/syspro/geolatina/ubicaciones/sync + polling 5s)
  // Se mantiene activo de forma continua mientras activeTrackingSession.active === true;
  // NUNCA se detiene al recargar o cambiar de app, SOLO con stopActiveRouteTracking('FINALIZAR_RUTA' | 'CERRAR_SESION').
  useEffect(() => {
    if (!realUser || typeof window === 'undefined' || !isRouteTrackingActive) {
      setLiveGpsActive(false);
      return;
    }

    let cancelled = false;
    const myRecord = findManagedUserByUsername(managedUsers, realUser.usuario);
    const resolvedRole = resolveHierarchyLevelAndProfile(realUser.rol, realUser.usuario);

    const pollIntervalMs = Math.max(5000, Math.min(60000, (config.telemetryPollIntervalSec || 5) * 1000));

    const effectiveSyncEndpoint =
      (config.ubicacionesSyncEndpoint || '').trim() ||
      (config.telemetrySyncEndpoint && config.telemetrySyncEndpoint !== '/api/ubicaciones/sync'
        ? config.telemetrySyncEndpoint
        : LATINA_UBICACIONES_SYNC_PATH);
    const effectiveActiveEndpoint =
      (config.ubicacionesActivasEndpoint || '').trim() || LATINA_UBICACIONES_ACTIVAS_PATH;
    const effectiveHistoryEndpoint =
      (config.ubicacionesHistorialEndpoint || '').trim() || LATINA_UBICACIONES_HISTORIAL_PATH;

    const service = new LiveLocationService({
      syncEndpoint: effectiveSyncEndpoint,
      activeEndpoint: effectiveActiveEndpoint,
      historyEndpoint: effectiveHistoryEndpoint,
      apiBaseUrl: config.baseUrl,
      apiKey: config.apiKey,
      minutosOnline: DEFAULT_MINUTOS_ONLINE,
      soloHoy: true,
      pollIntervalMs,
      minDistanceMeters: DEFAULT_MOVEMENT_THRESHOLD_METERS,
      heartbeatIntervalMs: DEFAULT_HEARTBEAT_INTERVAL_MS,
      maxPrecisionMeters: 80,
      offlineQueue: sharedOfflineSyncQueue,
      deviceTelemetry: deviceTelemetryServiceRef.current || undefined,
      telemetrySettings: deviceTelemetrySettings,
      onActiveLocations: (locations) => {
        if (cancelled || isHistoricalMapModeRef.current) return;
        const todayEcuador = getEcuadorTodayDateString();
        const todayOnly = filterFleetRecordsForDate(locations, todayEcuador, true);
        applyLiveLocationsSummaryPayload({
          ubicaciones: todayOnly,
          totalTracked: todayOnly.length,
          totalOnline: todayOnly.filter((l) => l.connectionStatus !== 'FUERA_DE_LINEA').length,
          totalEnRuta: todayOnly.filter((l) => l.connectionStatus === 'EN_RUTA').length,
          totalKm: Number(
            todayOnly.reduce((sum, l) => sum + (Number(l.todayKm) || 0), 0).toFixed(2)
          ),
          timestamp: formatEcuadorLocalIso(),
        });
      },
      onLocalPosition: () => {
        if (!cancelled) setLiveGpsActive(true);
      },
      onReconnectFlush: () => {
        if (!cancelled) {
          flushOfflineQueueNowRef.current?.().catch(() => {});
        }
      },
      onSyncedPayload: (payload) => {
        if (!cancelled) {
          setLastSyncedLocationPayload(payload);
          if (isHistoricalMapModeRef.current) {
            // En Modo Histórico no sobrescribimos la vista histórica en pantalla; el GPS propio sigue transmitiendo en segundo plano.
            return;
          }
          const uKey = normalizeFleetUserKey(payload.usuario);
          const nowMs = Date.now();
          if (uKey) {
            // Actualizar inmediatamente la fuente única `liveFleetByUser` sin anidar setState dentro de un updater
            const currentFleet = liveFleetByUserRef.current;
            const existing = currentFleet[uKey];
            const classified = classifyLiveConnectionStatus(
              payload.timestamp,
              Boolean(payload.enRuta),
              Number(payload.velocidad) || 0,
              nowMs,
              ONLINE_WINDOW_SECONDS,
              0
            );
            const updatedRecord: ActiveUserLocationRecord = {
              ...payload,
              usuario: uKey,
              connectionStatus: classified.status,
              secondsAgo: 0,
              segundosDesdeReporte: 0,
              serverSegundosDesdeReporte: 0,
              receivedAtMs: nowMs,
              todayKm: existing?.todayKm ?? 0,
              pointsCount: (existing?.pointsCount || 0) + 1,
            };
            const nextFleetSnapshot = { ...currentFleet, [uKey]: updatedRecord };
            const nextList = Object.values(nextFleetSnapshot);
            setLiveFleetByUser((prev) => ({ ...prev, [uKey]: updatedRecord }));
            setLiveLocationsSummary({
              totalTracked: nextList.length,
              totalOnline: nextList.filter((l) => l.connectionStatus !== 'FUERA_DE_LINEA').length,
              totalEnRuta: nextList.filter((l) => l.connectionStatus === 'EN_RUTA').length,
              totalKm: Number(
                nextList.reduce((sum, l) => sum + (Number(l.todayKm) || 0), 0).toFixed(2)
              ),
              updatedAt: payload.timestamp,
            });
          }

          // Append live point locally into today's DB route history cache for instant map polyline feedback
          const todayIso = getEcuadorTodayDateString();
          if (uKey && payload.timestamp.slice(0, 10) === todayIso) {
            setDbRouteHistoryByUser((prev) => {
              const existing = prev[uKey] || [];
              const last = existing[existing.length - 1];
              if (
                last &&
                Math.abs(last.lat - payload.lat) < 0.00001 &&
                Math.abs(last.lng - payload.lng) < 0.00001 &&
                last.timestamp === payload.timestamp
              ) {
                return prev;
              }
              const nextPt: LocationHistoryPoint = {
                usuario: uKey,
                lat: payload.lat,
                lng: payload.lng,
                timestamp: payload.timestamp,
                velocidad: payload.velocidad,
                precision: payload.precision,
                bateria: payload.bateria,
                cargando: payload.cargando,
                tipoDispositivo: payload.tipoDispositivo,
                dispositivo: payload.dispositivo,
                enRuta: payload.enRuta,
              };
              return {
                ...prev,
                [uKey]: [...existing, nextPt].slice(-1500),
              };
            });
          }
        }
      },
      onDiagnosticLog: (entry) => {
        if (cancelled) return;
        appendTelemetryLog(entry);
      },
    });
    liveLocationServiceRef.current = service;

    service.start({
      usuario: realUser.usuario,
      nombreCompleto: realUser.nombreCompleto,
      rol: resolvedRole.roleDisplayLabel,
      nivel: resolvedRole.level,
      codigoSupervisor: myRecord?.supervisorAsignado || '',
      zona: myRecord?.zona || realUser.sucursal || 'Nacional',
      enRuta: true,
    });
    setLiveGpsActive(service.isRunning());

    return () => {
      cancelled = true;
      service.stop();
      if (liveLocationServiceRef.current === service) {
        liveLocationServiceRef.current = null;
      }
      setLiveGpsActive(false);
    };
  }, [
    realUser?.usuario,
    realUser?.nombreCompleto,
    realUser?.rol,
    realUser?.sucursal,
    isRouteTrackingActive,
    config.baseUrl,
    config.apiKey,
    config.ubicacionesSyncEndpoint,
    config.ubicacionesActivasEndpoint,
    config.ubicacionesHistorialEndpoint,
    config.telemetrySyncEndpoint,
    config.telemetryPollIntervalSec,
    applyLiveLocationsSummaryPayload,
    appendTelemetryLog,
  ]);

  // Helper para extraer visitas pendientes desde OfflineSyncQueue
  const readPendingQueueVisits = useCallback((): PersistedVisitRecord[] => {
    const items = sharedOfflineSyncQueue.getItems('CLIENT_VISIT');
    return items.map((item) => {
      const p = item.payload as Record<string, any>;
      return {
        id: String(p.localId || item.id),
        localId: String(p.localId || item.id),
        usuario: String(p.usuario || ''),
        nombreCompleto: String(p.nombreCompleto || p.usuario || 'Ejecutivo'),
        rol: String(p.rol || 'EJECUTIVO'),
        codigoSupervisor: String(p.codigoSupervisor || ''),
        zona: String(p.zona || ''),
        codigoCliente: String(p.codigoCliente || ''),
        nombreCliente: String(p.nombreCliente || 'Cliente'),
        latVisita: Number(p.latVisita) || 0,
        lngVisita: Number(p.lngVisita) || 0,
        latCliente: p.latCliente !== null && p.latCliente !== undefined ? Number(p.latCliente) : null,
        lngCliente: p.lngCliente !== null && p.lngCliente !== undefined ? Number(p.lngCliente) : null,
        distanciaMetros:
          p.distanciaMetros !== null && p.distanciaMetros !== undefined
            ? Number(p.distanciaMetros)
            : null,
        dentroGeocerca: Boolean(p.dentroGeocerca),
        tipoVisita: p.tipoVisita || 'Seguimiento',
        resultado: p.resultado || 'Visitado',
        observaciones: String(p.observaciones || ''),
        fotoBase64: typeof p.fotoBase64 === 'string' ? p.fotoBase64 : null,
        fechaCheckIn: String(p.fechaCheckIn || item.createdAt),
        fechaCheckOut: String(p.fechaCheckOut || item.createdAt),
        duracionMinutos: Math.max(1, Number(p.duracionMinutos) || 1),
        bateria: p.bateria !== null && p.bateria !== undefined ? Number(p.bateria) : null,
        tipoDispositivo: p.tipoDispositivo ? String(p.tipoDispositivo) : null,
        montoVenta: Number(p.montoVenta) || undefined,
        montoCobrado: Number(p.montoCobrado) || undefined,
        syncStatus: 'PENDING_SYNC',
      };
    });
  }, []);

  const fetchUserRouteHistory = useCallback(
    async (
      usuario: string,
      fecha?: string
    ): Promise<{ ok: boolean; puntos: LocationHistoryPoint[]; error?: string }> => {
      const cleanUser = String(usuario || '').trim();
      const targetFecha = fecha || selectedRouteDate || getEcuadorTodayDateString();
      if (!cleanUser) {
        return { ok: false, puntos: [], error: 'Usuario no especificado' };
      }
      setIsLoadingRouteHistory(true);
      try {
        const res = await fetchDailyLocationHistory({
          usuario: cleanUser,
          fecha: targetFecha,
          endpoint:
            (config.ubicacionesHistorialEndpoint || '').trim() ||
            LATINA_UBICACIONES_HISTORIAL_PATH,
          apiBaseUrl: config.baseUrl,
          apiKey: config.apiKey,
        });
        const uKey = cleanUser.toUpperCase();
        if (res.ok) {
          setDbRouteHistoryByUser((prev) => ({
            ...prev,
            [uKey]: res.puntos,
          }));
        }
        return res;
      } finally {
        setIsLoadingRouteHistory(false);
      }
    },
    [
      selectedRouteDate,
      config.ubicacionesHistorialEndpoint,
      config.baseUrl,
      config.apiKey,
    ]
  );

  const fetchAllActiveUsersRouteHistories = useCallback(
    async (fecha?: string): Promise<Record<string, LocationHistoryPoint[]>> => {
      const targetFecha = fecha || selectedRouteDateRef.current || getEcuadorTodayDateString();
      const activeUsers = Object.keys(liveFleetByUserRef.current);
      if (activeUsers.length === 0) return {};

      const collected: Record<string, LocationHistoryPoint[]> = {};
      await allRoutesRefreshGuardRef.current.run(async () => {
        setIsLoadingRouteHistory(true);
        try {
          const cfg = configRef.current;
          const endpoint =
            (cfg.ubicacionesHistorialEndpoint || '').trim() ||
            LATINA_UBICACIONES_HISTORIAL_PATH;
          // Batch concurrency up to 4 users at a time to avoid flooding mobile connections
          const batchSize = 4;
          for (let i = 0; i < activeUsers.length; i += batchSize) {
            const chunk = activeUsers.slice(i, i + batchSize);
            const results = await Promise.all(
              chunk.map(async (uKey) => {
                const res = await fetchDailyLocationHistory({
                  usuario: uKey,
                  fecha: targetFecha,
                  endpoint,
                  apiBaseUrl: cfg.baseUrl,
                  apiKey: cfg.apiKey,
                });
                return { uKey, res };
              })
            );
            for (const { uKey, res } of results) {
              if (res.ok) {
                collected[uKey] = res.puntos;
              }
            }
          }

          if (Object.keys(collected).length > 0) {
            setDbRouteHistoryByUser((prev) => ({
              ...prev,
              ...collected,
            }));
          }
        } finally {
          setIsLoadingRouteHistory(false);
        }
      });
      return collected;
    },
    []
  );

  const refreshPersistedVisits = useCallback(
    async (
      fecha?: string,
      usuarioFiltro?: string
    ): Promise<{ ok: boolean; visitas: PersistedVisitRecord[]; error?: string }> => {
      const activeSession = user || realUser;
      const targetDate = fecha || selectedRouteDate || getLocalTodayDateString();
      if (!activeSession) {
        return { ok: false, visitas: [] };
      }
      const resolved = resolveHierarchyLevelAndProfile(activeSession.rol, activeSession.usuario);
      setIsLoadingPersistedVisits(true);
      try {
        const res = await fetchRegisteredVisits({
          apiBaseUrl: config.baseUrl,
          apiKey: config.apiKey,
          endpointPath:
            (config.visitasConsultarEndpoint || '').trim() || LATINA_VISITAS_CONSULTAR_PATH,
          usuario: activeSession.usuario,
          nivel: resolved.level,
          fechaInicio: targetDate,
          fechaFin: targetDate,
          usuarioFiltro: usuarioFiltro || '',
        });
        if (res.ok) {
          lastDbVisitsRef.current = res.visitas;
        }
        const merged = mergeDbAndPendingVisits(
          res.ok ? res.visitas : lastDbVisitsRef.current,
          readPendingQueueVisits(),
          targetDate,
          usuarioFiltro
        );
        setPersistedVisits(merged);
        return { ok: res.ok, visitas: merged, error: res.error };
      } finally {
        setIsLoadingPersistedVisits(false);
      }
    },
    [
      user,
      realUser,
      selectedRouteDate,
      config.baseUrl,
      config.apiKey,
      config.visitasConsultarEndpoint,
      readPendingQueueVisits,
    ]
  );

  // Permisos de Modo Histórico (según sesión efectiva activa: si XBRIONES simula Ejecutivo se oculta)
  // y Permiso EXCLUSIVO de Descarga de Base de Coordenadas GPS (únicamente XBRIONES / Nivel 4 real)
  const canUseHistoricalMapMode = useMemo(() => {
    const active = user || realUser;
    if (!active) return false;
    if (
      active.usuario.trim().toUpperCase() === 'XBRIONES' ||
      (active.hierarchyLevel !== undefined && active.hierarchyLevel >= 2)
    ) {
      return true;
    }
    const resolved = resolveHierarchyLevelAndProfile(active.rol, active.usuario);
    return resolved.level >= 2;
  }, [user, realUser]);

  const canExportCoordinatesBase = useMemo(() => {
    return canDownloadCoordinatesBase(
      realUser
        ? {
            usuario: realUser.usuario,
            rol: realUser.rol,
            hierarchyLevel:
              realUser.hierarchyLevel ??
              resolveHierarchyLevelAndProfile(realUser.rol, realUser.usuario).level,
            isSuperAdmin: isSuperAdminSession(realUser),
          }
        : null
    );
  }, [realUser]);

  const returnToLiveTodayMode = useCallback(async () => {
    const todayEcuador = getEcuadorTodayDateString();
    isHistoricalMapModeRef.current = false;
    setSelectedRouteDateRaw(todayEcuador);
    setDbRouteHistoryByUser({});
    setIsLoadingHistoricalMode(true);
    try {
      liveLocationServiceRef.current?.resumeActivePolling(true);
      await Promise.all([
        refreshLiveLocationsNow(),
        refreshPersistedVisits(todayEcuador),
      ]);
    } finally {
      setIsLoadingHistoricalMode(false);
    }
  }, [refreshLiveLocationsNow, refreshPersistedVisits]);

  const enterHistoricalDateMode = useCallback(
    async (dateYmd: string) => {
      const cleanDate = String(dateYmd || '').trim().slice(0, 10);
      const todayEcuador = getEcuadorTodayDateString();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || cleanDate >= todayEcuador) {
        await returnToLiveTodayMode();
        return;
      }

      isHistoricalMapModeRef.current = true;
      setSelectedRouteDateRaw(cleanDate);
      setIsLoadingHistoricalMode(true);
      setDbRouteHistoryByUser({});
      // Pausar temporalmente el polling en vivo cada 5s mientras se consulta un día anterior
      liveLocationServiceRef.current?.pauseActivePolling();

      try {
        const effectiveActor = user || realUserSessionRef.current;
        const cfg = configRef.current;
        const resolvedLevel = effectiveActor
          ? effectiveActor.hierarchyLevel ??
            resolveHierarchyLevelAndProfile(effectiveActor.rol, effectiveActor.usuario).level
          : 1;

        const [locRes] = await Promise.all([
          fetchActiveLiveLocations({
            endpoint:
              (cfg.ubicacionesActivasEndpoint || '').trim() || LATINA_UBICACIONES_ACTIVAS_PATH,
            apiBaseUrl: cfg.baseUrl,
            apiKey: cfg.apiKey,
            usuario: effectiveActor?.usuario || '',
            nivel: resolvedLevel,
            minutosOnline: DEFAULT_MINUTOS_ONLINE,
            soloHoy: false,
            fecha: cleanDate,
          }),
          refreshPersistedVisits(cleanDate),
        ]);

        const historicalFleet = locRes.ok
          ? filterFleetRecordsForDate(locRes.ubicaciones, cleanDate, false)
          : [];

        applyLiveLocationsSummaryPayload({
          ubicaciones: historicalFleet,
          totalTracked: historicalFleet.length,
          totalOnline: 0,
          totalEnRuta: 0,
          totalKm: Number(
            historicalFleet.reduce((sum, l) => sum + (Number(l.todayKm) || 0), 0).toFixed(2)
          ),
          timestamp: `${cleanDate}T23:59:59-05:00`,
        });

        // Consultar ubicaciones/historial por cada usuario que reportó en la fecha seleccionada
        const userKeys = historicalFleet
          .map((u) => normalizeFleetUserKey(u.usuario))
          .filter(Boolean);
        if (userKeys.length > 0) {
          const endpoint =
            (cfg.ubicacionesHistorialEndpoint || '').trim() || LATINA_UBICACIONES_HISTORIAL_PATH;
          const collected: Record<string, LocationHistoryPoint[]> = {};
          const batchSize = 4;
          for (let i = 0; i < userKeys.length; i += batchSize) {
            const chunk = userKeys.slice(i, i + batchSize);
            const results = await Promise.all(
              chunk.map(async (uKey) => {
                const histRes = await fetchDailyLocationHistory({
                  usuario: uKey,
                  fecha: cleanDate,
                  endpoint,
                  apiBaseUrl: cfg.baseUrl,
                  apiKey: cfg.apiKey,
                });
                return { uKey, histRes };
              })
            );
            for (const { uKey, histRes } of results) {
              if (histRes.ok) {
                collected[uKey] = histRes.puntos;
              }
            }
          }
          setDbRouteHistoryByUser(collected);
        }
      } finally {
        setIsLoadingHistoricalMode(false);
      }
    },
    [user, applyLiveLocationsSummaryPayload, refreshPersistedVisits, returnToLiveTodayMode]
  );

  const setSelectedRouteDate = useCallback(
    (dateIso: string) => {
      const cleanDate = String(dateIso || '').trim().slice(0, 10);
      const todayEcuador = getEcuadorTodayDateString();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || cleanDate >= todayEcuador) {
        void returnToLiveTodayMode();
        return;
      }
      if (!canUseHistoricalMapMode) {
        setSelectedRouteDateRaw(cleanDate);
        return;
      }
      void enterHistoricalDateMode(cleanDate);
    },
    [canUseHistoricalMapMode, enterHistoricalDateMode, returnToLiveTodayMode]
  );

  const flushOfflineQueueNow = useCallback(async (): Promise<{
    succeeded: number;
    remaining: number;
  }> => {
    if (sharedOfflineSyncQueue.getCounts().total === 0) {
      return { succeeded: 0, remaining: 0 };
    }
    setIsFlushingOfflineQueue(true);
    try {
      const syncPath =
        (config.ubicacionesSyncEndpoint || '').trim() || LATINA_UBICACIONES_SYNC_PATH;
      const visitPath =
        (config.visitasRegistrarEndpoint || '').trim() || LATINA_VISITAS_REGISTRAR_PATH;

      const res = await sharedOfflineSyncQueue.flush({
        sendGpsPoint: async (payload) => {
          const r = await syncLocationToServer(
            payload as unknown as LiveLocationSyncPayload,
            syncPath,
            {
              apiBaseUrl: config.baseUrl,
              apiKey: config.apiKey,
            }
          );
          return { ok: r.ok, error: r.error };
        },
        sendClientVisit: async (payload) => {
          const r = await registerVisitToServer(
            payload as unknown as Omit<RegisterVisitPayload, 'apiKey'>,
            {
              apiBaseUrl: config.baseUrl,
              apiKey: config.apiKey,
              endpointPath: visitPath,
            }
          );
          return { ok: r.ok, error: r.error };
        },
      });

      setOfflineQueueCounts(sharedOfflineSyncQueue.getCounts());
      if (res.succeededVisitLocalIds.length > 0) {
        refreshPersistedVisits(selectedRouteDate).catch(() => {});
      }
      return { succeeded: res.succeeded, remaining: res.remaining };
    } finally {
      setIsFlushingOfflineQueue(false);
    }
  }, [
    config.baseUrl,
    config.apiKey,
    config.ubicacionesSyncEndpoint,
    config.visitasRegistrarEndpoint,
    selectedRouteDate,
    refreshPersistedVisits,
  ]);
  flushOfflineQueueNowRef.current = flushOfflineQueueNow;

  const registerClientVisit = useCallback(
    async (
      payload: Omit<RegisterVisitPayload, 'apiKey'>
    ): Promise<{
      ok: boolean;
      synced: boolean;
      visit: PersistedVisitRecord;
      error?: string;
    }> => {
      const localId =
        payload.localId || `vis-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const taggedObservaciones =
        isImpersonating && !String(payload.observaciones || '').includes('[PRUEBA XBRIONES]')
          ? `${String(payload.observaciones || '').trim()} [PRUEBA XBRIONES]`.trim()
          : payload.observaciones;
      const enriched: Omit<RegisterVisitPayload, 'apiKey'> = {
        ...payload,
        observaciones: taggedObservaciones,
        localId,
      };

      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const visitPath =
        (config.visitasRegistrarEndpoint || '').trim() || LATINA_VISITAS_REGISTRAR_PATH;

      let synced = false;
      let serverVisit: PersistedVisitRecord | undefined;
      let errMsg: string | undefined;

      if (!isOffline) {
        const res = await registerVisitToServer(enriched, {
          apiBaseUrl: config.baseUrl,
          apiKey: config.apiKey,
          endpointPath: visitPath,
        });
        synced = res.ok;
        serverVisit = res.visit;
        errMsg = res.error;
      } else {
        errMsg = 'Sin conexión a internet';
      }

      const finalVisit: PersistedVisitRecord = serverVisit
        ? { ...serverVisit, syncStatus: 'SYNCED' }
        : {
            id: localId,
            localId,
            usuario: enriched.usuario,
            nombreCompleto: enriched.nombreCompleto,
            rol: enriched.rol,
            codigoSupervisor: enriched.codigoSupervisor,
            zona: enriched.zona,
            codigoCliente: enriched.codigoCliente,
            nombreCliente: enriched.nombreCliente,
            latVisita: enriched.latVisita,
            lngVisita: enriched.lngVisita,
            latCliente: enriched.latCliente,
            lngCliente: enriched.lngCliente,
            distanciaMetros: enriched.distanciaMetros,
            dentroGeocerca: enriched.dentroGeocerca,
            tipoVisita: enriched.tipoVisita,
            resultado: enriched.resultado,
            observaciones: enriched.observaciones,
            fotoBase64: enriched.fotoBase64,
            fechaCheckIn: enriched.fechaCheckIn,
            fechaCheckOut: enriched.fechaCheckOut,
            duracionMinutos: enriched.duracionMinutos,
            bateria: enriched.bateria,
            tipoDispositivo: enriched.tipoDispositivo,
            montoVenta: enriched.montoVenta,
            montoCobrado: enriched.montoCobrado,
            syncStatus: synced ? 'SYNCED' : 'PENDING_SYNC',
          };

      if (!synced) {
        sharedOfflineSyncQueue.enqueue(
          'CLIENT_VISIT',
          enriched as unknown as Record<string, unknown>,
          enriched.fechaCheckIn
        );
        setOfflineQueueCounts(sharedOfflineSyncQueue.getCounts());
      } else {
        lastDbVisitsRef.current = [...lastDbVisitsRef.current, finalVisit];
      }

      setPersistedVisits((prev) =>
        mergeDbAndPendingVisits(
          synced ? [...prev.filter((v) => v.localId !== localId), finalVisit] : prev,
          readPendingQueueVisits(),
          selectedRouteDate
        )
      );

      // Reflejar inmediatamente el punto de la visita en el recorrido del día si tiene GPS válido
      if (
        isValidNonZeroCoordinate(finalVisit.latVisita, finalVisit.lngVisita) &&
        finalVisit.fechaCheckIn.slice(0, 10) === getLocalTodayDateString()
      ) {
        const uKey = finalVisit.usuario.trim().toUpperCase();
        setDbRouteHistoryByUser((prev) => {
          const existing = prev[uKey] || [];
          const nextPt: LocationHistoryPoint = {
            usuario: finalVisit.usuario,
            lat: finalVisit.latVisita,
            lng: finalVisit.lngVisita,
            timestamp: finalVisit.fechaCheckOut || finalVisit.fechaCheckIn,
            velocidad: 0,
            precision: Number(enriched.precision) || 10,
            bateria: finalVisit.bateria ?? null,
            cargando: null,
            tipoDispositivo: finalVisit.tipoDispositivo ?? null,
            dispositivo: finalVisit.tipoDispositivo || 'Registro Visita',
            enRuta: true,
          };
          return {
            ...prev,
            [uKey]: [...existing, nextPt].slice(-1500),
          };
        });
      }

      return { ok: true, synced, visit: finalVisit, error: errMsg };
    },
    [
      isImpersonating,
      config.baseUrl,
      config.apiKey,
      config.visitasRegistrarEndpoint,
      selectedRouteDate,
      readPendingQueueVisits,
    ]
  );

  // Suscripción reactiva a OfflineSyncQueue + auto-flush al reconectar internet
  useEffect(() => {
    const unsub = sharedOfflineSyncQueue.subscribe((counts) => {
      setOfflineQueueCounts(counts);
    });
    const handleOnlineReconnect = () => {
      flushOfflineQueueNow().catch(() => {});
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnlineReconnect);
    }
    const retryTimer = setInterval(() => {
      if (
        typeof navigator !== 'undefined' &&
        navigator.onLine !== false &&
        sharedOfflineSyncQueue.getCounts().total > 0
      ) {
        flushOfflineQueueNow().catch(() => {});
      }
    }, 25_000);

    return () => {
      unsub();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnlineReconnect);
      }
      clearInterval(retryTimer);
    };
  }, [flushOfflineQueueNow]);

  // Cargar visitas del día automáticamente al iniciar sesión o cambiar fecha
  useEffect(() => {
    if (!user && !realUser) {
      setPersistedVisits([]);
      return;
    }
    refreshPersistedVisits(selectedRouteDate).catch(() => {});
  }, [user?.usuario, user?.rol, realUser?.usuario, selectedRouteDate, refreshPersistedVisits]);

  const updateDeviceTelemetrySettings = useCallback(
    async (
      patch: Partial<DeviceTelemetrySettings>
    ): Promise<{
      ok: boolean;
      syncedGlobally: boolean;
      settings: DeviceTelemetrySettings;
      error?: string;
    }> => {
      const nextSettings: DeviceTelemetrySettings = sanitizeDeviceTelemetrySettings({
        ...deviceTelemetrySettings,
        ...patch,
        updatedAt: new Date().toISOString(),
        updatedBy: realUser?.usuario?.toUpperCase() || 'LOCAL',
      });
      setDeviceTelemetrySettings(nextSettings);
      saveDeviceTelemetrySettings(nextSettings);
      liveLocationServiceRef.current?.updateTelemetrySettings(nextSettings);

      if (!isSuperAdmin || !realUser) {
        return { ok: true, syncedGlobally: false, settings: nextSettings };
      }

      try {
        const token = await ensureAdminAuthToken();
        if (!token) {
          return {
            ok: true,
            syncedGlobally: false,
            settings: nextSettings,
            error: 'Guardado localmente; sin token Super Admin para aplicar política global.',
          };
        }
        const resp = await safeFetchJson<any>('/api/telemetry/device-settings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(nextSettings),
          timeoutMs: 10000,
        });
        const json = resp.data;
        if (resp.ok && json?.ok && json.settings) {
          const confirmed = sanitizeDeviceTelemetrySettings(json.settings);
          setDeviceTelemetrySettings(confirmed);
          saveDeviceTelemetrySettings(confirmed);
          liveLocationServiceRef.current?.updateTelemetrySettings(confirmed);
          return { ok: true, syncedGlobally: true, settings: confirmed };
        }
        return {
          ok: true,
          syncedGlobally: false,
          settings: nextSettings,
          error: json?.error || resp.error || `HTTP ${resp.status}`,
        };
      } catch (err: any) {
        return {
          ok: true,
          syncedGlobally: false,
          settings: nextSettings,
          error: err?.message || 'Sin conexión para sincronizar política global.',
        };
      }
    },
    [deviceTelemetrySettings, isSuperAdmin, realUser, ensureAdminAuthToken]
  );

  const sendDeviceTelemetryPingNow = useCallback(async (): Promise<{
    ok: boolean;
    payload: LiveLocationSyncPayload | null;
    error?: string;
  }> => {
    if (!realUser) {
      return { ok: false, payload: null, error: 'Inicia sesión para enviar telemetría.' };
    }
    const resolvedRole = resolveHierarchyLevelAndProfile(realUser.rol, realUser.usuario);
    const myRecord = findManagedUserByUsername(managedUsers, realUser.usuario);
    const myLive = liveLocations.find(
      (loc) => loc.usuario.trim().toLowerCase() === realUser.usuario.trim().toLowerCase()
    );
    const snap = deviceTelemetryServiceRef.current?.getSnapshot() || deviceTelemetrySnapshot;
    const applied = applyTelemetrySettingsToFields(snap, deviceTelemetrySettings);

    const nowEcuadorIso = formatEcuadorLocalIso();
    const payload: LiveLocationSyncPayload = {
      usuario: realUser.usuario,
      nombreCompleto: realUser.nombreCompleto,
      rol: resolvedRole.roleDisplayLabel,
      nivelJerarquico: resolvedRole.level,
      codigoSupervisor: myRecord?.supervisorAsignado || '',
      zona: myRecord?.zona || realUser.sucursal || 'Nacional',
      lat: lastSyncedLocationPayload?.lat ?? myLive?.lat ?? -2.1709,
      lng: lastSyncedLocationPayload?.lng ?? myLive?.lng ?? -79.9224,
      precision: lastSyncedLocationPayload?.precision ?? myLive?.precision ?? 12,
      velocidad: lastSyncedLocationPayload?.velocidad ?? myLive?.velocidad ?? 0,
      bateria: applied.bateria,
      cargando: applied.cargando,
      estadoBateriaOrigen: applied.estadoBateriaOrigen,
      tipoRed: applied.tipoRed,
      detalleRed: applied.detalleRed,
      deviceId: applied.deviceId,
      tipoDispositivo: applied.tipoDispositivo,
      dispositivo: applied.dispositivo,
      timestamp: nowEcuadorIso,
      fechaDispositivo: nowEcuadorIso,
      enRuta: true,
    };

    const targetSyncEndpoint =
      (config.ubicacionesSyncEndpoint || '').trim() ||
      (config.telemetrySyncEndpoint && config.telemetrySyncEndpoint !== '/api/ubicaciones/sync'
        ? config.telemetrySyncEndpoint
        : LATINA_UBICACIONES_SYNC_PATH);
    const res = await syncLocationToServer(payload, targetSyncEndpoint, {
      apiBaseUrl: config.baseUrl,
      apiKey: config.apiKey,
    });
    if (res.ok) {
      setLastSyncedLocationPayload(payload);
      refreshLiveLocationsNow().catch(() => {});
      return { ok: true, payload };
    }
    return {
      ok: false,
      payload,
      error: res.error || `Error HTTP ${res.status}`,
    };
  }, [
    realUser,
    managedUsers,
    liveLocations,
    deviceTelemetrySnapshot,
    deviceTelemetrySettings,
    lastSyncedLocationPayload,
    config.baseUrl,
    config.apiKey,
    config.ubicacionesSyncEndpoint,
    config.telemetrySyncEndpoint,
    refreshLiveLocationsNow,
  ]);

  const openUserAccessModal = useCallback(() => {
    if (!isSuperAdmin) return;
    setIsUserAccessModalOpen(true);
    refreshManagedUsers().catch(() => {});
  }, [isSuperAdmin, refreshManagedUsers]);

  const closeUserAccessModal = useCallback(() => {
    setIsUserAccessModalOpen(false);
  }, []);

  const validateUserForAccess = useCallback(
    async (payload: {
      mode: 'SYSPRO_LIVE' | 'MANUAL';
      usuario: string;
      password?: string;
      nombreCompleto?: string;
      rolSyspro?: string;
      sucursal?: string;
      notes?: string;
    }): Promise<{
      ok: boolean;
      record?: ManagedUserAccessRecord;
      message?: string;
      error?: string;
    }> => {
      if (!isSuperAdmin || !realUser) {
        return { ok: false, error: 'Solo el Super Administrador puede validar usuarios.' };
      }

      const cleanUser = payload.usuario.trim();
      if (!cleanUser) {
        return { ok: false, error: 'Ingrese el nombre de usuario corporativo.' };
      }

      try {
        const token = await ensureAdminAuthToken();
        if (token) {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          };
          if (config.baseUrl) {
            headers['x-syspro-target-base'] = config.baseUrl;
          }
          if (config.apiKey && config.apiKey.trim()) {
            const cleanKey = config.apiKey.trim();
            headers['X-API-KEY'] = cleanKey;
            headers['X-Latina-ApiKey'] = cleanKey;
          }
          const resp = await safeFetchJson<any>('/api/admin/users-access/validate-syspro', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              ...payload,
              usuario: cleanUser,
              apiKey: config.apiKey,
            }),
            timeoutMs: 10000,
          });
          const json = resp.data;
          if (!resp.ok || !json?.ok) {
            return {
              ok: false,
              error: json?.error || resp.error || 'No se pudo validar el usuario en el servidor.',
            };
          }
          if (Array.isArray(json.users)) {
            const cleaned = json.users
              .map(sanitizeManagedUserRecord)
              .filter((r: ManagedUserAccessRecord | null): r is ManagedUserAccessRecord => r !== null);
            setManagedUsers(cleaned);
            saveManagedUsersToStorage(cleaned);
          }
          const rec = sanitizeManagedUserRecord(json.record) || undefined;
          recordAuditAction({
            eventType: 'CONFIG_SISTEMA',
            alertState: 'NORMAL',
            detail: `Super Admin (${realUser.usuario}) validó al usuario ${cleanUser} (${payload.mode === 'SYSPRO_LIVE' ? 'verificación en vivo Syspro' : 'pre-validación administrativa'}).`,
          });
          return { ok: true, record: rec, message: json.message };
        }
      } catch {
        // Fallback offline solo en modo MANUAL
        if (payload.mode === 'SYSPRO_LIVE') {
          return {
            ok: false,
            error: 'No se pudo contactar al servidor para validar credenciales en Syspro.',
          };
        }
      }

      if (payload.mode === 'MANUAL') {
        let createdRecord: ManagedUserAccessRecord | undefined;
        setManagedUsers((prev) => {
          const next = upsertManagedUserRecord(prev, {
            usuario: cleanUser,
            nombreCompleto: payload.nombreCompleto?.trim() || cleanUser,
            rolSyspro: payload.rolSyspro?.trim() || 'VENDEDOR',
            sucursal: payload.sucursal?.trim() || config.defaultSucursal,
            validationStatus: 'VALIDADO',
            sysproVerified: false,
            validatedBy: realUser.usuario,
            validatedAt: new Date().toISOString(),
            notes: payload.notes,
          });
          createdRecord = findManagedUserByUsername(next, cleanUser) || undefined;
          saveManagedUsersToStorage(next);
          return next;
        });
        recordAuditAction({
          eventType: 'CONFIG_SISTEMA',
          alertState: 'NORMAL',
          detail: `Super Admin (${realUser.usuario}) pre-validó al usuario ${cleanUser}.`,
        });
        return {
          ok: true,
          record: createdRecord,
          message: `Usuario ${cleanUser} validado correctamente.`,
        };
      }

      return { ok: false, error: 'No se pudo completar la validación de usuario.' };
    },
    [isSuperAdmin, realUser, config.baseUrl, config.apiKey, config.defaultSucursal, ensureAdminAuthToken, recordAuditAction]
  );

  const updateManagedUserAccess = useCallback(
    async (
      usuario: string,
      patch: {
        validationStatus?: UserValidationStatus;
        assignedProfileId?: SystemProfileId | null;
        rolSyspro?: string;
        sucursal?: string;
        zona?: string;
        supervisorAsignado?: string;
        jefeVentasAsignado?: string;
        nombreCompleto?: string;
        permissionOverrides?: Partial<ProfilePermissionsSet>;
        notes?: string;
      }
    ): Promise<{ ok: boolean; record?: ManagedUserAccessRecord; error?: string }> => {
      if (!isSuperAdmin || !realUser) {
        return { ok: false, error: 'Solo el Super Administrador puede modificar accesos.' };
      }

      const cleanUser = usuario.trim();
      if (!cleanUser) return { ok: false, error: 'Usuario inválido.' };

      const normalizedPatch: Partial<ManagedUserAccessRecord> & { usuario: string } = {
        usuario: cleanUser,
        ...(patch.nombreCompleto !== undefined ? { nombreCompleto: patch.nombreCompleto } : {}),
        ...(patch.rolSyspro !== undefined ? { rolSyspro: patch.rolSyspro } : {}),
        ...(patch.sucursal !== undefined ? { sucursal: patch.sucursal } : {}),
        ...(patch.zona !== undefined ? { zona: patch.zona } : {}),
        ...(patch.supervisorAsignado !== undefined ? { supervisorAsignado: patch.supervisorAsignado } : {}),
        ...(patch.jefeVentasAsignado !== undefined ? { jefeVentasAsignado: patch.jefeVentasAsignado } : {}),
        ...(patch.validationStatus !== undefined ? { validationStatus: patch.validationStatus } : {}),
        ...(patch.validationStatus === 'VALIDADO'
          ? { validatedBy: realUser.usuario, validatedAt: new Date().toISOString() }
          : {}),
        ...(patch.assignedProfileId !== undefined
          ? { assignedProfileId: patch.assignedProfileId || undefined }
          : {}),
        ...(patch.permissionOverrides !== undefined
          ? { permissionOverrides: patch.permissionOverrides }
          : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      };

      try {
        const token = await ensureAdminAuthToken();
        if (token) {
          const resp = await safeFetchJson<any>(`/api/admin/users-access/${encodeURIComponent(cleanUser)}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(patch),
            timeoutMs: 10000,
          });
          const json = resp.data;
          if (resp.ok && json?.ok) {
            if (Array.isArray(json.users)) {
              const cleaned = json.users
                .map(sanitizeManagedUserRecord)
                .filter((r: ManagedUserAccessRecord | null): r is ManagedUserAccessRecord => r !== null);
              setManagedUsers(cleaned);
              saveManagedUsersToStorage(cleaned);
            }
            const rec = sanitizeManagedUserRecord(json.record) || undefined;
            recordAuditAction({
              eventType: 'CONFIG_SISTEMA',
              alertState: patch.validationStatus === 'BLOQUEADO' ? 'ADVERTENCIA' : 'NORMAL',
              detail: `Super Admin (${realUser.usuario}) actualizó validación y accesos de @${cleanUser}${
                patch.validationStatus ? ` [${patch.validationStatus}]` : ''
              }.`,
            });
            return { ok: true, record: rec };
          }
        }
      } catch {
        // Fallback local si el backend no está disponible
      }

      let updatedRecord: ManagedUserAccessRecord | undefined;
      setManagedUsers((prev) => {
        const next = upsertManagedUserRecord(prev, normalizedPatch);
        updatedRecord = findManagedUserByUsername(next, cleanUser) || undefined;
        saveManagedUsersToStorage(next);
        return next;
      });

      recordAuditAction({
        eventType: 'CONFIG_SISTEMA',
        alertState: patch.validationStatus === 'BLOQUEADO' ? 'ADVERTENCIA' : 'NORMAL',
        detail: `Super Admin (${realUser.usuario}) actualizó accesos de @${cleanUser}.`,
      });
      return { ok: true, record: updatedRecord };
    },
    [isSuperAdmin, realUser, ensureAdminAuthToken, recordAuditAction]
  );

  const resetManagedUserOverrides = useCallback(
    async (
      usuario: string
    ): Promise<{ ok: boolean; record?: ManagedUserAccessRecord; error?: string }> => {
      if (!isSuperAdmin || !realUser) {
        return { ok: false, error: 'Solo el Super Administrador puede restablecer accesos.' };
      }

      const cleanUser = usuario.trim();
      try {
        const token = await ensureAdminAuthToken();
        if (token) {
          const resp = await safeFetchJson<any>(
            `/api/admin/users-access/${encodeURIComponent(cleanUser)}/overrides`,
            {
              method: 'DELETE',
              headers: {
                Authorization: `Bearer ${token}`,
              },
              timeoutMs: 10000,
            }
          );
          const json = resp.data;
          if (resp.ok && json?.ok) {
            if (Array.isArray(json.users)) {
              const cleaned = json.users
                .map(sanitizeManagedUserRecord)
                .filter((r: ManagedUserAccessRecord | null): r is ManagedUserAccessRecord => r !== null);
              setManagedUsers(cleaned);
              saveManagedUsersToStorage(cleaned);
            }
            const rec = sanitizeManagedUserRecord(json.record) || undefined;
            recordAuditAction({
              eventType: 'CONFIG_SISTEMA',
              alertState: 'NORMAL',
              detail: `Super Admin (${realUser.usuario}) restableció permisos individuales de @${cleanUser} a su rol base.`,
            });
            return { ok: true, record: rec };
          }
        }
      } catch {
        // Fallback local
      }

      let resetRec: ManagedUserAccessRecord | undefined;
      setManagedUsers((prev) => {
        const next = upsertManagedUserRecord(prev, {
          usuario: cleanUser,
          assignedProfileId: undefined,
          permissionOverrides: {},
        });
        resetRec = findManagedUserByUsername(next, cleanUser) || undefined;
        saveManagedUsersToStorage(next);
        return next;
      });
      return { ok: true, record: resetRec };
    },
    [isSuperAdmin, realUser, ensureAdminAuthToken, recordAuditAction]
  );

  // Evaluate GPS sample against the 5 GeoIntegrityGuard heuristics
  const evaluateAndRecordGpsSample = useCallback(
    (
      sample: GpsTelemetrySample,
      executiveInfo: { id: string; name: string; role: string; sucursal: string }
    ): GpsFraudAlertRecord[] => {
      const detected = evaluateGpsIntegrityHeuristics(sample, executiveInfo);
      if (detected.length === 0) return [];

      setGpsFraudAlerts((prev) => {
        const next = [...detected, ...prev];
        saveGpsFraudAlerts(next);
        return next;
      });

      setUrgentFraudPopup(detected[0]);

      detected.forEach((fraud) => {
        publishRealtimeEvent('FRAUD_APPEND', { alert: fraud });

        recordAuditAction({
          eventType: 'ALERTA_FRAUDE_GPS',
          alertState: 'CRITICA',
          lat: fraud.lat,
          lng: fraud.lng,
          detail: `[INBORRABLE - ${fraud.anomalyCode}] Ejecutivo ${fraud.executiveName}: ${fraud.technicalReason}`,
        });

        if (config.gpsAlertsEndpoint && (apiSemaphore === 'CONNECTED' || config.operationMode === 'PRODUCTION_LIVE')) {
          executeLatinaApiFetch(
            config.gpsAlertsEndpoint,
            {
              method: 'POST',
              body: JSON.stringify(fraud),
            },
            config,
            realUser || user
          ).catch(() => {});
        }
      });

      return detected;
    },
    [config, realUser, user, apiSemaphore, recordAuditAction, publishRealtimeEvent]
  );

  const triggerSimulatedGpsFraudHeuristic = useCallback(
    (heuristicNumber: 1 | 2 | 3 | 4 | 5): GpsFraudAlertRecord | null => {
      const now = Date.now();
      const execInfo = {
        id: user?.usuario || 'live-session',
        name: user?.nombreCompleto || 'Operador en Ruta',
        role: user?.rol || 'EJECUTIVO_VENTAS',
        sucursal: user?.sucursal || config.defaultSucursal,
      };

      let sample: GpsTelemetrySample = {
        lat: -2.1810,
        lng: -79.9130,
        accuracy: 6,
        positionTimestamp: now,
        systemTimestamp: now,
      };

      if (heuristicNumber === 1) {
        sample = {
          ...sample,
          previousLat: -2.1810,
          previousLng: -79.9130,
          lat: -2.0420,
          lng: -79.9850,
          previousTimestamp: now - 25_000,
        };
      } else if (heuristicNumber === 2) {
        sample = {
          ...sample,
          lat: -2.1725,
          lng: -79.9045,
          accuracy: 1,
          altitudeAccuracy: null,
          recentAccuracies: [1, 1, 1],
        };
      } else if (heuristicNumber === 3) {
        sample = {
          ...sample,
          lat: -2.1680,
          lng: -79.8990,
          positionTimestamp: now - 480_000,
        };
      } else if (heuristicNumber === 4) {
        sample = {
          ...sample,
          lat: -2.1590,
          lng: -79.9080,
          speedKmh: 74,
          deviceMotionAcceleration: 0,
          isWebDriverOrEmulator: true,
        };
      } else if (heuristicNumber === 5) {
        sample = {
          ...sample,
          lat: 4.7110,
          lng: -74.0721,
          reportedTimezoneOffsetMinutes: -120,
        };
      }

      const alerts = evaluateAndRecordGpsSample(sample, execInfo);
      return alerts[0] || null;
    },
    [evaluateAndRecordGpsSample, user, config.defaultSucursal]
  );

  const acknowledgeGpsFraudAlert = useCallback(
    (alertId: string) => {
      if (!user || (!activePermissions.verAlertasGpsAntifraude && getRoleHierarchyLevel(user.rol) < 2)) return;
      const ackTime = formatEcuadorTimeHHMMSS();
      setGpsFraudAlerts((prev) => {
        const next = prev.map((a) =>
          a.id === alertId
            ? {
                ...a,
                acknowledgedBySupervisor: true,
                acknowledgedBy: user.nombreCompleto,
                acknowledgedAt: ackTime,
              }
            : a
        );
        saveGpsFraudAlerts(next);
        return next;
      });
      publishRealtimeEvent('FRAUD_ACK', {
        alertId,
        acknowledgedBy: user.nombreCompleto,
        acknowledgedAt: ackTime,
      });
    },
    [user, activePermissions.verAlertasGpsAntifraude, publishRealtimeEvent]
  );

  const resetProductionDataToZero = useCallback(async (): Promise<{
    ok: boolean;
    message?: string;
    error?: string;
  }> => {
    if (!isSuperAdmin || !realUser) {
      return { ok: false, error: 'Solo el Super Administrador puede reiniciar la operación a 0.' };
    }
    try {
      const token = await ensureAdminAuthToken();
      if (!token) {
        return { ok: false, error: 'No se pudo verificar la sesión de Super Administrador.' };
      }
      const resp = await safeFetchJson<any>('/api/admin/production-reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ clientId: realtimeClientIdRef.current }),
        timeoutMs: 10000,
      });
      const json = resp.data;
      if (!resp.ok || !json?.ok) {
        return { ok: false, error: json?.error || resp.error || 'No se pudo reiniciar el estado operativo.' };
      }
      if (json.snapshot) {
        applyServerSnapshotToContext(json.snapshot);
      }
      return { ok: true, message: json.message || 'Plataforma reiniciada desde 0.' };
    } catch {
      return { ok: false, error: 'Error de conexión al intentar reiniciar a 0.' };
    }
  }, [isSuperAdmin, realUser, ensureAdminAuthToken, applyServerSnapshotToContext]);

  const updateSysConfig = useCallback((newConfig: LatinaSysConfig) => {
    const saved = saveSysConfig(newConfig);
    setConfig(saved);
  }, []);

  const resetSysConfigToDefaults = useCallback(() => {
    const defaults = getDefaultSysConfig();
    const saved = saveSysConfig(defaults);
    setConfig(saved);
    return saved;
  }, []);

  const updateUiConfig = useCallback((newUi: GeoLatinaUiConfig) => {
    const saved = saveUiConfig(newUi);
    setUiConfig(saved);
  }, []);

  const resetUiConfigToDefaults = useCallback(() => {
    const defaults = getDefaultUiConfig();
    const saved = saveUiConfig(defaults);
    setUiConfig(saved);
    return saved;
  }, []);

  const forceReleaseUserDeviceSession = useCallback(
    async (
      targetUsuario: string
    ): Promise<{ ok: boolean; mensaje?: string; error?: string }> => {
      if (!isSuperAdminXbriones || !realUser) {
        return {
          ok: false,
          error: 'Acción exclusiva del Super Administrador XBRIONES.',
        };
      }
      const cleanTarget = String(targetUsuario || '').trim().toUpperCase();
      if (!cleanTarget) {
        return { ok: false, error: 'Usuario objetivo inválido.' };
      }

      const token = await ensureAdminAuthToken();
      const res = await adminReleaseUserDeviceSession({
        apiBaseUrl: config.baseUrl,
        apiKey: config.apiKey,
        usuarioObjetivo: cleanTarget,
        adminUsuario: realUser.usuario,
        adminNivel: 4,
        adminAuthToken: token,
      });

      if (!res.ok) {
        return {
          ok: false,
          error: res.error || 'No se pudo liberar el dispositivo del usuario.',
        };
      }

      setManagedUsers((prev) => {
        const next = prev.map((u) =>
          u.usuario.trim().toUpperCase() === cleanTarget
            ? { ...u, activeSessionDevice: null, activeSessionStartedAt: null }
            : u
        );
        saveManagedUsersToStorage(next);
        return next;
      });

      recordAuditAction({
        eventType: 'CONFIG_SISTEMA',
        alertState: 'ADVERTENCIA',
        detail: `XBRIONES forzó el cierre y liberó el dispositivo activo de @${cleanTarget}.`,
      });

      return {
        ok: true,
        mensaje:
          res.mensaje ||
          `Dispositivo de ${cleanTarget} liberado correctamente. El usuario ya puede iniciar sesión en otro equipo.`,
      };
    },
    [isSuperAdminXbriones, realUser, config.baseUrl, config.apiKey, ensureAdminAuthToken, recordAuditAction]
  );

  const loginWithLatinaSoft = useCallback(
    async (credentials: { usuario: string; password: string; sucursal?: string; apiKey?: string }) => {
      const result = await authenticateLatinaUser(credentials, config);
      if (result.ok && result.session) {
        // Verificar también localmente si el Super Admin marcó al usuario como BLOQUEADO
        const localPolicy = findManagedUserByUsername(managedUsers, result.session.usuario);
        if (
          localPolicy?.validationStatus === 'BLOQUEADO' &&
          result.session.usuario.trim().toUpperCase() !== 'XBRIONES'
        ) {
          return {
            ok: false,
            error:
              'Tu usuario ha sido deshabilitado por el Super Administrador. Contacta al área de Sistemas.',
            latencyMs: result.latencyMs,
          };
        }

        // BLOQUEO ESTRICTO DE SESIÓN ÚNICA POR DISPOSITIVO (1 EQUIPO A LA VEZ)
        const deviceId = getOrCreatePersistentDeviceId();
        const candidateSessionToken = generateSecureUuid();
        const currentTelemetry =
          deviceTelemetryServiceRef.current?.getSnapshot() || deviceTelemetrySnapshot;
        const singleDeviceCheck = await startSingleDeviceSession({
          apiBaseUrl: config.baseUrl,
          apiKey: config.apiKey,
          usuario: result.session.usuario,
          deviceId,
          sessionToken: candidateSessionToken,
          tipoDispositivo: currentTelemetry.tipoDispositivo,
          dispositivo: currentTelemetry.dispositivo,
          tipoRed: currentTelemetry.tipoRed,
          detalleRed: currentTelemetry.detalleRed,
        });

        if (!singleDeviceCheck.permitido) {
          return {
            ok: false,
            error:
              singleDeviceCheck.mensaje ||
              'Ya existe una sesión activa en otro dispositivo. Debes cerrar sesión en el dispositivo anterior para ingresar aquí.',
            latencyMs: result.latencyMs,
          };
        }

        const enriched: LatinaUserSession = {
          ...result.session,
          hierarchyLevel: getRoleHierarchyLevel(result.session.rol, result.session.usuario),
          zona: localPolicy?.zona || result.session.sucursal,
          codigoSupervisor: localPolicy?.supervisorAsignado,
          deviceId,
          sessionToken: singleDeviceCheck.sessionToken || candidateSessionToken,
        };
        if (result.adminToken) {
          setAdminAuthToken(result.adminToken);
        }
        saveUserSession(enriched);
        setRealUser(enriched);
        setActiveImpersonation(null);

        setManagedUsers((prev) => {
          const existing = findManagedUserByUsername(prev, enriched.usuario);
          const next = upsertManagedUserRecord(prev, {
            usuario: enriched.usuario,
            nombreCompleto: enriched.nombreCompleto,
            rolSyspro: enriched.rol,
            sucursal: enriched.sucursal,
            sysproVerified: enriched.authMode === 'API_IIS_LIVE' || Boolean(existing?.sysproVerified),
            validationStatus:
              existing?.validationStatus ||
              (isSuperAdminSession(enriched) ? 'VALIDADO' : 'PENDIENTE'),
            lastLoginAt: new Date().toISOString(),
            deviceId,
            activeSessionDevice: currentTelemetry.dispositivo,
            activeSessionStartedAt: formatEcuadorLocalIso(),
          });
          saveManagedUsersToStorage(next);
          return next;
        });

        if (onSessionAuthenticated) {
          onSessionAuthenticated(enriched);
        }

        const loginEntry = createAuditLogEntry({
          usuario: enriched.usuario,
          nombreUsuario: enriched.nombreCompleto,
          rol: enriched.rol,
          sucursal: enriched.sucursal,
          eventType: 'INICIO_SESION',
          alertState: 'NORMAL',
          detail: `Inicio de sesión corporativo exitoso en GEOLATINA (${enriched.authMode}) — Dispositivo: ${currentTelemetry.dispositivo}.`,
        });
        setAuditLogs((prev) => {
          const next = [loginEntry, ...prev];
          saveAuditLogs(next);
          return next;
        });
      }
      return result;
    },
    [config, managedUsers, deviceTelemetrySnapshot, onSessionAuthenticated]
  );

  const switchActiveCorporateRole = useCallback(
    (rol: string, nombre: string, mappedUserId: string) => {
      if (!realUser) return;
      const updated: LatinaUserSession = {
        ...realUser,
        rol,
        nombreCompleto: nombre,
        hierarchyLevel: getRoleHierarchyLevel(rol),
        admUserRole: `AdmUser_${rol}_N${getRoleHierarchyLevel(rol)}`,
        mappedGeoLatinaUserId: mappedUserId,
      };
      saveUserSession(updated);
      setRealUser(updated);
    },
    [realUser]
  );

  const performLocalSessionTeardown = useCallback(() => {
    setActiveImpersonation(null);
    setAdminAuthToken(null);
    setIsUserAccessModalOpen(false);
    setIsRolePermissionsDrawerOpen(false);
    setIsSysConfigOpen(false);
    setIsUiBuilderOpen(false);
    setIsStopRouteModalOpen(false);
    setGateCompletedThisSession(false);
    saveUserSession(null);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem('geo_latina_user');
      }
    } catch {
      // noop
    }
    setRealUser(null);
  }, []);

  const logoutLatinaSession = useCallback(() => {
    const closingSession = realUserSessionRef.current;
    const cfg = configRef.current;
    const closeRemotePromise =
      closingSession?.usuario && closingSession?.deviceId && closingSession?.sessionToken
        ? closeSingleDeviceSession({
            apiBaseUrl: cfg.baseUrl,
            apiKey: cfg.apiKey,
            usuario: closingSession.usuario,
            deviceId: closingSession.deviceId,
            sessionToken: closingSession.sessionToken,
          }).catch(() => ({ ok: false, cerrada: false }))
        : Promise.resolve({ ok: true, cerrada: true });

    void Promise.allSettled([
      stopActiveRouteTracking('CERRAR_SESION'),
      closeRemotePromise,
    ]).finally(() => {
      performLocalSessionTeardown();
    });
  }, [stopActiveRouteTracking, performLocalSessionTeardown]);

  // Validación periódica cada 30 segundos de sesión única por dispositivo (`POST /sesion/validar`)
  useEffect(() => {
    if (!realUser?.usuario || !realUser?.deviceId || !realUser?.sessionToken) return;
    let active = true;
    let revoking = false;

    const verifyActiveDeviceSession = async () => {
      if (!active || revoking) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const res = await validateSingleDeviceSession({
        apiBaseUrl: configRef.current.baseUrl,
        apiKey: configRef.current.apiKey,
        usuario: realUser.usuario,
        deviceId: realUser.deviceId!,
        sessionToken: realUser.sessionToken!,
      });
      if (!active || revoking) return;
      if (res.ok && res.valida === false) {
        revoking = true;
        saveSessionRevokedNotice(
          res.motivo ||
            'Tu sesión fue liberada o cerrada por el Administrador. Inicia sesión nuevamente para continuar.'
        );
        void stopActiveRouteTracking('CERRAR_SESION').finally(() => {
          performLocalSessionTeardown();
        });
      }
    };

    const intervalId = setInterval(() => {
      void verifyActiveDeviceSession();
    }, 30_000);

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void verifyActiveDeviceSession();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      active = false;
      clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [
    realUser?.usuario,
    realUser?.deviceId,
    realUser?.sessionToken,
    stopActiveRouteTracking,
    performLocalSessionTeardown,
  ]);

  const runServerPing = useCallback(
    async (customConfig?: LatinaSysConfig) => {
      const targetCfg = customConfig || config;
      const res = await pingLatinaApiServer(targetCfg);
      setLastPingResult(res);
      return res;
    },
    [config]
  );

  const canOpenTicModal =
    activePermissions.accesoConexionesTicApi &&
    (canUserAccessTicConfig(user) || (isSuperAdminXbriones && activePermissions.accesoConexionesTicApi));

  const canOpenUiBuilder =
    activePermissions.editorPlataforma &&
    (canUserAccessTicConfig(user) || (isSuperAdminXbriones && activePermissions.editorPlataforma));

  return (
    <GeoLatinaSystemContext.Provider
      value={{
        user,
        realUser,
        config,
        uiConfig,
        rolePermissionsConfig,
        auditLogs,
        gpsFraudAlerts,
        apiFetch,
        apiSemaphore,
        lastPingResult,
        isSuperAdmin,
        isSuperAdminXbriones,
        activeProfileId,
        activeProfileLabel,
        activeSpecificUserLabel,
        activeImpersonation,
        isImpersonating,
        activePermissions,
        managedUsers,
        isManagedUsersLoading,
        pendingUsersCount,
        sysproSyncStatus,
        syncUsersWithSyspro,
        isUserAccessModalOpen: isUserAccessModalOpen && isSuperAdmin,
        openUserAccessModal,
        closeUserAccessModal,
        refreshManagedUsers,
        validateUserForAccess,
        updateManagedUserAccess,
        resetManagedUserOverrides,
        forceReleaseUserDeviceSession,
        liveFleetByUser,
        liveLocations,
        liveLocationsSummary,
        liveGpsActive,
        telemetryLogs,
        clearTelemetryLogs,
        refreshLiveLocationsNow,
        activeTrackingSession,
        isRouteTrackingActive,
        isBackgroundTrackingGateRequired,
        wakeLockActive,
        isStopRouteModalOpen,
        openStopRouteModal: () => setIsStopRouteModalOpen(true),
        closeStopRouteModal: () => setIsStopRouteModalOpen(false),
        buildPreviewTrackingSessionConfig,
        completeBackgroundTrackingGate,
        stopActiveRouteTracking,
        resumeRouteTrackingFromUi,
        deviceTelemetrySnapshot,
        deviceTelemetrySettings,
        updateDeviceTelemetrySettings,
        lastSyncedLocationPayload,
        sendDeviceTelemetryPingNow,
        isDeviceTelemetryModalOpen,
        openDeviceTelemetryModal: () => setIsDeviceTelemetryModalOpen(true),
        closeDeviceTelemetryModal: () => setIsDeviceTelemetryModalOpen(false),
        offlineQueueCounts,
        isFlushingOfflineQueue,
        flushOfflineQueueNow,
        selectedRouteDate,
        setSelectedRouteDate,
        isHistoricalMapMode,
        canUseHistoricalMapMode,
        isLoadingHistoricalMode,
        enterHistoricalDateMode,
        returnToLiveTodayMode,
        canExportCoordinatesBase,
        isCoordinatesExportModalOpen: isCoordinatesExportModalOpen && canExportCoordinatesBase,
        openCoordinatesExportModal: () => {
          if (canExportCoordinatesBase) {
            setIsCoordinatesExportModalOpen(true);
          }
        },
        closeCoordinatesExportModal: () => setIsCoordinatesExportModalOpen(false),
        dbRouteHistoryByUser,
        isLoadingRouteHistory,
        fetchUserRouteHistory,
        fetchAllActiveUsersRouteHistories,
        persistedVisits,
        isLoadingPersistedVisits,
        refreshPersistedVisits,
        registerClientVisit,
        switchImpersonatedProfile,
        exitImpersonationToSuperAdmin,
        isRolePermissionsDrawerOpen: isRolePermissionsDrawerOpen && isSuperAdminXbriones,
        configuringProfileId,
        openRolePermissionsDrawer,
        closeRolePermissionsDrawer,
        setConfiguringProfileId,
        toggleProfilePermissionLive,
        saveProfilePermissionsMatrix,
        resetProfilePermissionsToDefault,
        isSysConfigOpen: isSysConfigOpen && canOpenTicModal,
        sysConfigInitialTab,
        openSysConfigModal: () => {
          if (canOpenTicModal) {
            setSysConfigInitialTab('interconexion');
            setIsSysConfigOpen(true);
          }
        },
        openSysConfigModalAtTab: (initialTab: SysConfigTabId) => {
          if (canOpenTicModal) {
            setSysConfigInitialTab(initialTab);
            setIsSysConfigOpen(true);
          }
        },
        closeSysConfigModal: () => setIsSysConfigOpen(false),
        isAuditHistoryOpen,
        openAuditHistoryModal: () => setIsAuditHistoryOpen(true),
        closeAuditHistoryModal: () => setIsAuditHistoryOpen(false),
        isGpsFraudDrawerOpen,
        openGpsFraudDrawer: () => setIsGpsFraudDrawerOpen(true),
        closeGpsFraudDrawer: () => setIsGpsFraudDrawerOpen(false),
        isUiBuilderOpen: isUiBuilderOpen && canOpenUiBuilder,
        openUiBuilderModal: () => {
          if (canOpenUiBuilder) {
            setIsUiBuilderOpen(true);
          }
        },
        closeUiBuilderModal: () => setIsUiBuilderOpen(false),
        urgentFraudPopup,
        dismissUrgentFraudPopup: () => setUrgentFraudPopup(null),
        acknowledgeGpsFraudAlert,
        updateSysConfig,
        resetSysConfigToDefaults,
        updateUiConfig,
        resetUiConfigToDefaults,
        recordAuditAction,
        evaluateAndRecordGpsSample,
        triggerSimulatedGpsFraudHeuristic,
        loginWithLatinaSoft,
        realtimeConnected,
        realtimeStatus,
        realtimeConnectedClients,
        realtimeRevision: realtimeSnapshot.revision,
        realtimeSnapshot,
        realtimeClientId: realtimeClientIdRef.current,
        publishRealtimeEvent,
        resetProductionDataToZero,
        switchActiveCorporateRole,
        logoutLatinaSession,
        runServerPing,
        ensureAdminAuthToken,
      }}
    >
      {children}
    </GeoLatinaSystemContext.Provider>
  );
};

export function useGeoLatinaSystem(): GeoLatinaSystemContextValue {
  const ctx = useContext(GeoLatinaSystemContext);
  if (!ctx) {
    throw new Error('useGeoLatinaSystem debe utilizarse dentro de un GeoLatinaSystemProvider');
  }
  return ctx;
}
