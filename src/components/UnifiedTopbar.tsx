/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Cabecera Única Compacta (64px) de GEO LATINA — Industrial Latina S.A.
 * Reemplaza las 4 barras superiores apiladas por una única Topbar limpia:
 * - Izquierda: Marca + 3 módulos principales (Mapa Satelital, Mis Clientes, Cobros y Facturas)
 * - Derecha: 1 indicador compacto de telemetría/conexiones (popover), selector Tema Claro/Oscuro,
 *   campana de notificaciones (Drawer derecho), menú "Herramientas" (TIC, Editor, APK, PDFs, Modo Móvil)
 *   y menú de Perfil de Usuario único (con Cerrar Sesión).
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  Map as MapIcon,
  Users,
  CreditCard,
  Bell,
  Sun,
  Moon,
  Wrench,
  ChevronDown,
  LogOut,
  Settings,
  Palette,
  History,
  FileText,
  Smartphone,
  Monitor,
  Plus,
  ShieldAlert,
  Radio,
  Wifi,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
  ShieldCheck,
  Check,
} from 'lucide-react';
import { User } from '../types';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { getRoleHierarchyLevel } from '../services/latinaApiEngine';
import {
  SYSTEM_PROFILE_DEFINITIONS,
  SystemProfileId,
} from '../services/rolePermissionsEngine';
import { ApkDownloadModal } from './ApkDownloadModal';
import { usePWAInstall } from '../services/pwaInstallService';

export type PrimaryErpModule = 'MAPA_GPS' | 'CLIENTES_ANALISIS_12M' | 'COBRANZAS_CARTERA';

interface UnifiedTopbarProps {
  currentUser: User;
  activePrimaryModule: PrimaryErpModule;
  onSelectPrimaryModule: (mod: PrimaryErpModule) => void;
  previewMode: 'auto' | 'dashboard' | 'mobile';
  shouldShowDashboard: boolean;
  onChangePreviewMode: (mode: 'dashboard' | 'mobile') => void;
  unreadOperationalAlertsCount: number;
  onOpenNotificationsDrawer: () => void;
  onOpenReportsModal: () => void;
  onOpenNativePdfPreview: () => void;
  onOpenRegisterVisitModal: () => void;
  onOpenSwitchUserModal: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const UnifiedTopbar: React.FC<UnifiedTopbarProps> = ({
  currentUser,
  activePrimaryModule,
  onSelectPrimaryModule,
  shouldShowDashboard,
  onChangePreviewMode,
  unreadOperationalAlertsCount,
  onOpenNotificationsDrawer,
  onOpenReportsModal,
  onOpenNativePdfPreview,
  onOpenRegisterVisitModal,
  onOpenSwitchUserModal,
  theme,
  onToggleTheme,
}) => {
  const {
    user: latinaSession,
    realUser,
    isSuperAdminXbriones,
    activeProfileId,
    activeImpersonation,
    isImpersonating,
    activePermissions,
    switchImpersonatedProfile,
    openRolePermissionsDrawer,
    config,
    uiConfig,
    apiSemaphore,
    lastPingResult,
    auditLogs,
    gpsFraudAlerts,
    openSysConfigModal,
    openSysConfigModalAtTab,
    openAuditHistoryModal,
    openGpsFraudDrawer,
    openUiBuilderModal,
    logoutLatinaSession,
    runServerPing,
  } = useGeoLatinaSystem();

  const { isInstallable: isPwaInstallable, isInstalled: isPwaInstalled } = usePWAInstall();

  const [openMenu, setOpenMenu] = useState<'none' | 'status' | 'tools' | 'profile'>('none');
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [isPinging, setIsPinging] = useState(false);
  const [isApkModalOpen, setIsApkModalOpen] = useState(false);

  const headerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu('none');
        setConfirmLogout(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu('none');
        setConfirmLogout(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  if (!latinaSession) return null;

  const canAccessTic = activePermissions.accesoConexionesTicApi;
  const canAccessUiBuilder = activePermissions.editorPlataforma;
  const canDownloadApk = activePermissions.descargaApk;
  const canSeeFraudAlerts = activePermissions.verAlertasGpsAntifraude;
  const canSeeReportsPdf = activePermissions.informesPdf;
  const canRegisterVisit = activePermissions.registrarCerrarVisita;
  const canUseMobileMode = activePermissions.modoMovilAgente;

  const unacknowledgedFraudCount = canSeeFraudAlerts
    ? gpsFraudAlerts.filter((a) => !a.acknowledgedBySupervisor).length
    : 0;
  const totalNotificationsCount = unreadOperationalAlertsCount + unacknowledgedFraudCount;

  const roleLevel = getRoleHierarchyLevel(latinaSession.rol, latinaSession.usuario);
  const isApkUpdateForced = Boolean(config.forceApkUpdate && canDownloadApk);
  const apkVersionLabel = config.apkVersion || 'v2.4.0';

  const statusDotColor =
    apiSemaphore === 'CONNECTED'
      ? 'bg-emerald-500'
      : apiSemaphore === 'CONTINGENCY'
      ? 'bg-amber-500'
      : 'bg-red-500';

  const statusShortLabel =
    apiSemaphore === 'CONNECTED'
      ? 'En línea · GPS 3s'
      : apiSemaphore === 'CONTINGENCY'
      ? 'Contingencia · GPS 3s'
      : 'Sin configurar';

  const handleManualPing = async () => {
    setIsPinging(true);
    try {
      await runServerPing();
    } finally {
      setIsPinging(false);
    }
  };

  const allNavItems: Array<{
    id: PrimaryErpModule;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    enabled: boolean;
  }> = [
    {
      id: 'MAPA_GPS',
      label: 'Mapa y Control Satelital',
      shortLabel: 'Mapa',
      icon: <MapIcon className="w-4 h-4 shrink-0" />,
      enabled: activePermissions.mapaSatelital,
    },
    {
      id: 'CLIENTES_ANALISIS_12M',
      label: 'Mis Clientes y Análisis',
      shortLabel: 'Clientes',
      icon: <Users className="w-4 h-4 shrink-0" />,
      enabled: activePermissions.clientesAnalisis,
    },
    {
      id: 'COBRANZAS_CARTERA',
      label: 'Facturas y Cobros',
      shortLabel: 'Cobros',
      icon: <CreditCard className="w-4 h-4 shrink-0" />,
      enabled: activePermissions.facturasCobros,
    },
  ];

  const navItems = allNavItems.filter((item) => item.enabled);
  const firstEnabledNavId: PrimaryErpModule = navItems[0]?.id || 'COBRANZAS_CARTERA';
  const activeProfileMeta =
    SYSTEM_PROFILE_DEFINITIONS.find((p) => p.id === activeProfileId) ||
    SYSTEM_PROFILE_DEFINITIONS[0];

  const displayName = latinaSession.nombreCompleto || currentUser.name;
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <div ref={headerRef} className="sticky top-0 z-40 w-full no-print">
      {/* Banner discreto si hay actualización APK obligatoria */}
      {isApkUpdateForced && (
        <div className="bg-red-600 text-white px-4 py-1.5 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold truncate">
            Actualización móvil requerida: GEOLATINA {apkVersionLabel} disponible.
          </span>
          <button
            type="button"
            onClick={() => setIsApkModalOpen(true)}
            className="px-2.5 py-0.5 rounded-md bg-white text-red-700 font-bold text-[11px] hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
          >
            Instalar / Actualizar App
          </button>
        </div>
      )}

      {/* ÚNICA TOPBAR LIMPIA Y COMPACTA (64px) */}
      <header className="h-16 w-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4 shadow-xs">
        {/* IZQUIERDA: Marca + Navegación de 3 Módulos */}
        <div className="flex items-center gap-3 lg:gap-5 min-w-0">
          {/* Logo GEO LATINA */}
          <button
            type="button"
            onClick={() => onSelectPrimaryModule(firstEnabledNavId)}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer text-left group"
          >
            {uiConfig.logoUrlOrBase64 ? (
              <img
                src={uiConfig.logoUrlOrBase64}
                alt={uiConfig.appTitle}
                className="w-9 h-9 rounded-xl object-contain bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center shadow-sm shadow-amber-500/20">
                <MapIcon className="w-5 h-5 text-slate-950 stroke-[2.25]" />
              </div>
            )}
            <div className="hidden sm:flex flex-col leading-none">
              <span className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                {uiConfig.appTitle || 'GEO LATINA'}
              </span>
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                Industrial Latina S.A.
              </span>
            </div>
          </button>

          {/* Separador sutil */}
          <div className="hidden md:block h-6 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />

          {/* Pestañas Principales de Módulos (Desktop/Tablet) */}
          <nav
            role="tablist"
            aria-label="Módulos Principales GEOLATINA"
            className="hidden md:flex items-center gap-1 bg-slate-100/90 dark:bg-slate-800/70 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/60"
          >
            {navItems.map((item) => {
              const isActive = activePrimaryModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`nav-tab-${item.id}`}
                  onClick={() => {
                    setOpenMenu('none');
                    onSelectPrimaryModule(item.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs ring-1 ring-slate-200/80 dark:ring-slate-700'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.icon}
                  <span className="hidden xl:inline">{item.label}</span>
                  <span className="xl:hidden">{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* DERECHA: Pill Técnico (1 único indicador) + Tema + Campana + Herramientas + Perfil Único */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Botón directo de instalación PWA visible solo cuando el navegador dispara beforeinstallprompt y aún no está instalada */}
          {canDownloadApk && isPwaInstallable && !isPwaInstalled && (
            <button
              type="button"
              data-testid="topbar-pwa-install-btn"
              onClick={() => setIsApkModalOpen(true)}
              className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs transition-colors cursor-pointer"
              title="Instalar GEO LATINA en pantalla de inicio"
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Instalar App</span>
            </button>
          )}

          {/* 1. Indicador compacto único de estado técnico (con popover de telemetría y conexiones) */}
          <div className="relative">
            <button
              type="button"
              data-testid="topbar-status-pill"
              onClick={() => setOpenMenu(openMenu === 'status' ? 'none' : 'status')}
              className="h-9 px-2.5 sm:px-3 rounded-full bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              title="Estado de LatinaSoft, LatinaWebApi y GPS Satelital"
            >
              <span className="relative flex h-2 w-2 shrink-0">
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${statusDotColor}`}
                />
                <span className={`relative inline-flex rounded-full h-2 w-2 ${statusDotColor}`} />
              </span>
              <span className="hidden lg:inline">{statusShortLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {openMenu === 'status' && (
              <div
                data-testid="topbar-status-popover"
                className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xl p-4 space-y-3 z-50 animate-in fade-in zoom-in-95 duration-150"
              >
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Wifi className="w-4 h-4 text-emerald-500" />
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      Telemetría y Conexiones ERP
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleManualPing}
                    disabled={isPinging}
                    className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${isPinging ? 'animate-spin' : ''}`} />
                    <span>{isPinging ? 'Probando...' : 'Probar Ping'}</span>
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        LatinaSoft / LatinaWebApi
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[175px]">
                        {config.baseUrl}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                        apiSemaphore === 'CONNECTED'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : apiSemaphore === 'CONTINGENCY'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${statusDotColor}`} />
                      {apiSemaphore === 'CONNECTED'
                        ? 'Conectado'
                        : apiSemaphore === 'CONTINGENCY'
                        ? 'Contingencia'
                        : 'Sin URL'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <div className="flex items-center gap-2">
                      <Radio className="w-4 h-4 text-emerald-500 shrink-0" />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          GPS Satelital Activo
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Frecuencia 3s · Filtro anti-ruido ≥ 8m
                        </div>
                      </div>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  </div>

                  <div className="flex items-center justify-between px-1 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Sucursal: <strong className="text-slate-700 dark:text-slate-200">{latinaSession.sucursal}</strong></span>
                    <span className="font-mono tabular-nums">
                      {lastPingResult ? `${lastPingResult.latencyMs}ms` : `${auditLogs.length} eventos`}
                    </span>
                  </div>
                </div>

                {canAccessTic && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu('none');
                      openSysConfigModal();
                    }}
                    className="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-amber-500" />
                    <span>Configurar Conexiones TIC / API</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 2. Selector de Tema Claro / Oscuro */}
          <button
            type="button"
            data-testid="topbar-theme-toggle"
            onClick={onToggleTheme}
            className="h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title={theme === 'light' ? 'Cambiar a Modo Oscuro' : 'Cambiar a Modo Claro'}
            aria-label={theme === 'light' ? 'Cambiar a Modo Oscuro' : 'Cambiar a Modo Claro'}
          >
            {theme === 'light' ? (
              <Moon className="w-4 h-4" />
            ) : (
              <Sun className="w-4 h-4 text-amber-400" />
            )}
          </button>

          {/* 3. Campana de Notificaciones y Alertas de Ubicación (Drawer derecho) */}
          <button
            type="button"
            data-testid="topbar-notifications-btn"
            onClick={() => {
              setOpenMenu('none');
              onOpenNotificationsDrawer();
            }}
            className="relative h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title="Notificaciones y Alertas de Ubicación"
            aria-label="Notificaciones y Alertas de Ubicación"
          >
            <Bell className="w-4 h-4" />
            {totalNotificationsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-red-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-slate-900 tabular-nums">
                {totalNotificationsCount}
              </span>
            )}
          </button>

          {/* 4. Menú Desplegable "Herramientas" */}
          <div className="relative">
            <button
              type="button"
              data-testid="topbar-tools-btn"
              onClick={() => setOpenMenu(openMenu === 'tools' ? 'none' : 'tools')}
              className={`h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                openMenu === 'tools'
                  ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-amber-500/40 text-amber-700 dark:text-amber-300'
                  : 'bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/80 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="hidden sm:inline">Herramientas</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {openMenu === 'tools' && (
              <div
                data-testid="topbar-tools-menu"
                className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xl py-2 z-50 animate-in fade-in zoom-in-95 duration-150"
              >
                <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Operación y Reportes
                </div>

                {canRegisterVisit && (
                  <button
                    type="button"
                    data-testid="tools-register-visit-btn"
                    onClick={() => {
                      setOpenMenu('none');
                      onOpenRegisterVisitModal();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Registrar / Cerrar Visita</span>
                  </button>
                )}

                {canSeeReportsPdf && (
                  <>
                    <button
                      type="button"
                      data-testid="tools-pdf-preview-btn"
                      onClick={() => {
                        setOpenMenu('none');
                        onOpenNativePdfPreview();
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>Vista Previa PDF A4</span>
                    </button>

                    <button
                      type="button"
                      data-testid="tools-reports-pdf-btn"
                      onClick={() => {
                        setOpenMenu('none');
                        onOpenReportsModal();
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                      <span>Informes Ejecutivos PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu('none');
                        openAuditHistoryModal();
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>Historial y Bitácora PDF</span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                        {auditLogs.length}
                      </span>
                    </button>
                  </>
                )}

                {canSeeFraudAlerts && (
                  <button
                    type="button"
                    data-testid="tools-gps-fraud-btn"
                    onClick={() => {
                      setOpenMenu('none');
                      openGpsFraudDrawer();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <ShieldAlert className="w-4 h-4 text-red-500 shrink-0" />
                      <span>Auditoría Anti-Fraude GPS</span>
                    </span>
                    {unacknowledgedFraudCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300 text-[10px] font-bold tabular-nums">
                        {unacknowledgedFraudCount}
                      </span>
                    )}
                  </button>
                )}

                {activePermissions.mapaSatelital && canUseMobileMode && (
                  <>
                    <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
                    <div className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Modo de Visualización Mapa
                    </div>
                    <div className="px-3 py-1.5">
                      <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectPrimaryModule('MAPA_GPS');
                            onChangePreviewMode('dashboard');
                            setOpenMenu('none');
                          }}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            shouldShowDashboard
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <Monitor className="w-3.5 h-3.5" />
                          <span>Panel Central</span>
                        </button>
                        <button
                          type="button"
                          data-testid="tools-mobile-agent-mode-btn"
                          onClick={() => {
                            onSelectPrimaryModule('MAPA_GPS');
                            onChangePreviewMode('mobile');
                            setOpenMenu('none');
                          }}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            !shouldShowDashboard
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>Móvil Agente</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {(canDownloadApk || canAccessUiBuilder || canAccessTic || isSuperAdminXbriones) && (
                  <>
                    <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
                    <div className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Aplicación y Administración
                    </div>

                    {canDownloadApk && (
                      <button
                        type="button"
                        data-testid="tools-apk-download-btn"
                        onClick={() => {
                          setOpenMenu('none');
                          setIsApkModalOpen(true);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>Instalar App Android</span>
                        </span>
                        <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                          {isPwaInstalled ? 'PWA' : apkVersionLabel}
                        </span>
                      </button>
                    )}

                    {canAccessUiBuilder && (
                      <button
                        type="button"
                        data-testid="tools-ui-builder-btn"
                        onClick={() => {
                          setOpenMenu('none');
                          openUiBuilderModal();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Palette className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                        <span>Editor de Plataforma</span>
                      </button>
                    )}

                    {canAccessTic && (
                      <button
                        type="button"
                        data-testid="tools-tic-config-btn"
                        onClick={() => {
                          setOpenMenu('none');
                          openSysConfigModal();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Settings className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>Conexiones TIC / API</span>
                      </button>
                    )}

                    {isSuperAdminXbriones && (
                      <button
                        type="button"
                        data-testid="tools-xbriones-role-config-btn"
                        onClick={() => {
                          setOpenMenu('none');
                          openRolePermissionsDrawer();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50/70 dark:hover:bg-amber-500/10 flex items-center gap-2.5 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>Configurar Permisos por Perfil</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* 5. Perfil de Usuario Único (Elimina la triplicación anterior) */}
          <div className="relative">
            <button
              type="button"
              data-testid="topbar-profile-btn"
              onClick={() => {
                setOpenMenu(openMenu === 'profile' ? 'none' : 'profile');
                setConfirmLogout(false);
              }}
              className="h-9 pl-1.5 pr-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              {currentUser.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt={displayName}
                  className="w-6 h-6 rounded-lg object-cover border border-amber-400/60 shrink-0"
                />
              ) : (
                <div className="w-6 h-6 rounded-lg bg-amber-500 text-slate-950 font-bold text-[10px] flex items-center justify-center shrink-0">
                  {initials}
                </div>
              )}
              <div className="hidden lg:flex flex-col items-start leading-none max-w-[140px]">
                <span className="text-xs font-semibold text-slate-900 dark:text-white truncate max-w-full">
                  {displayName}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-full mt-0.5">
                  {latinaSession.rol}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {openMenu === 'profile' && (
              <div
                data-testid="topbar-profile-menu"
                className="absolute right-0 mt-2 w-80 max-w-[92vw] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xl p-3 space-y-2.5 z-50 animate-in fade-in zoom-in-95 duration-150"
              >
                {/* Datos de Sesión Activa */}
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {displayName}
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 shrink-0">
                      N{roleLevel}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {latinaSession.rol} · @{latinaSession.usuario}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {latinaSession.sucursal}
                  </div>
                  {isSuperAdminXbriones && isImpersonating && realUser && (
                    <div className="pt-1 mt-1 border-t border-slate-200/70 dark:border-slate-700/60 text-[10px] font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        Sesión real protegida: {realUser.usuario.toUpperCase()}
                      </span>
                    </div>
                  )}
                </div>

                {/* SECCIÓN EXCLUSIVA XBRIONES: Cambiar Perfil (Configuración) */}
                {isSuperAdminXbriones && (
                  <div
                    data-testid="xbriones-profile-switcher-section"
                    className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/90 dark:border-amber-500/30 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Cambiar Perfil (Configuración)</span>
                      </span>
                      <span className="text-[9px] font-mono font-bold text-amber-700 dark:text-amber-400">
                        XBRIONES
                      </span>
                    </div>

                    <div className="space-y-1">
                      {SYSTEM_PROFILE_DEFINITIONS.map((prof) => {
                        const isSelected = activeProfileId === prof.id;
                        return (
                          <button
                            key={prof.id}
                            type="button"
                            data-testid={`xbriones-switch-profile-${prof.id}`}
                            onClick={() => {
                              switchImpersonatedProfile(
                                prof.id as SystemProfileId,
                                prof.specificUsers[0]?.id
                              );
                            }}
                            className={`w-full px-2.5 py-1.5 rounded-lg text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              isSelected
                                ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-bold shadow-xs'
                                : 'bg-white/80 dark:bg-slate-900/70 hover:bg-white dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700/60'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold truncate leading-tight">
                                {prof.shortLabel}
                              </div>
                              <div
                                className={`text-[10px] truncate ${
                                  isSelected
                                    ? 'text-amber-300 dark:text-slate-900/80'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {prof.levelBadge}
                              </div>
                            </div>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>

                    {/* Selector opcional: Usuario específico del rol */}
                    {activeProfileMeta.specificUsers.length > 0 && (
                      <div className="pt-1.5 border-t border-amber-200/80 dark:border-amber-500/20 space-y-1">
                        <label
                          htmlFor="xbriones-specific-user-select"
                          className="block text-[10px] font-bold text-slate-600 dark:text-slate-300"
                        >
                          Usuario específico del rol
                        </label>
                        <select
                          id="xbriones-specific-user-select"
                          data-testid="xbriones-specific-user-select"
                          value={
                            activeImpersonation?.specificUserId ||
                            activeProfileMeta.specificUsers[0]?.id ||
                            ''
                          }
                          onChange={(e) => {
                            switchImpersonatedProfile(activeProfileId, e.target.value);
                          }}
                          className="w-full bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-500/40 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                        >
                          {activeProfileMeta.specificUsers.map((su) => (
                            <option key={su.id} value={su.id}>
                              {su.fullName} · {su.zoneLabel}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Botón directo al panel de configuración de permisos en vivo */}
                    <button
                      type="button"
                      data-testid="xbriones-open-config-drawer-from-menu"
                      onClick={() => {
                        setOpenMenu('none');
                        openRolePermissionsDrawer(activeProfileId);
                      }}
                      className="w-full py-1.5 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                      <span>Configurar permisos de este perfil</span>
                    </button>
                  </div>
                )}

                <div className="border-t border-slate-100 dark:border-slate-800 pt-2">
                  {!confirmLogout ? (
                    <button
                      type="button"
                      onClick={() => setConfirmLogout(true)}
                      className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Cerrar Sesión</span>
                    </button>
                  ) : (
                    <div className="p-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 space-y-2">
                      <div className="text-[11px] font-semibold text-red-700 dark:text-red-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>¿Confirmas cerrar la sesión activa?</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmLogout(false);
                            setOpenMenu('none');
                            logoutLatinaSession();
                          }}
                          className="flex-1 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Sí, salir
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmLogout(false)}
                          className="flex-1 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Navegación móvil compacta solo en pantallas < md */}
      {navItems.length > 0 && (
        <nav
          aria-label="Módulos Principales Móvil"
          className="md:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2 py-1.5 grid gap-1"
          style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        >
          {navItems.map((item) => {
            const isActive = activePrimaryModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectPrimaryModule(item.id)}
                className={`py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Modal "Instalar GEO LATINA en Android" (PWA Directa + APK Corporativo Firmado) */}
      <ApkDownloadModal
        isOpen={isApkModalOpen && canDownloadApk}
        onClose={() => setIsApkModalOpen(false)}
        config={config}
        canExportCapacitorBundle={canAccessTic}
        isSuperAdminXbriones={isSuperAdminXbriones}
        onOpenApkConfig={
          isSuperAdminXbriones && canAccessTic
            ? () => {
                setIsApkModalOpen(false);
                openSysConfigModalAtTab('apk_movil');
              }
            : undefined
        }
      />
    </div>
  );
};
