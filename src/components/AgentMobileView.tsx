import React, { useMemo, useState } from 'react';
import {
  AgentRealTimeState,
  ClientVisit,
} from '../types';
import {
  Play,
  Square,
  Navigation,
  CheckCircle2,
  Clock,
  MapPin,
  Battery,
  FileText,
  ShieldAlert,
  Camera,
  AlertCircle,
  Eye,
  Download,
  UserCog,
  LocateFixed,
  Plus,
  Route,
  Pause,
} from 'lucide-react';
import { MapTracker } from './MapTracker';
import { GlobalErrorBoundary } from './GlobalErrorBoundary';
import { RouteActivityEvidenceModal } from './RouteActivityEvidenceModal';
import { MapLiveTelemetrySnapshot } from './LiveVitalControlHudPanel';
import { formatMinutesToHuman, getRemainingMinutesTo9Hours } from '../utils/geoCalculations';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  RouteActivityUpdatePayload,
  buildCollectionReceiptPayloadFromVisit,
  formatVisitActivitiesLabel,
  getVisitActivitiesList,
} from '../services/routeActivityEngine';
import type { ReceivableInvoiceRecord } from '../services/commercialIntelligenceEngine';
import type { ClientDataUpdatePayload } from '../services/clientCatalogEngine';
import { downloadCollectionReceiptPdf } from '../services/collectionReceiptPdfEngine';
import { sendCollectionReceiptViaWhatsApp } from '../services/whatsappReceiptService';
import { DailyVisitsBitacoraPanel } from './DailyVisitsBitacoraPanel';

interface AgentMobileViewProps {
  agentState: AgentRealTimeState;
  receivableInvoices?: ReceivableInvoiceRecord[];
  onToggleShift: (active: boolean) => void;
  onUpdateVisitStatus: (
    visitId: string,
    status: ClientVisit['status'],
    activityDetails?: Partial<RouteActivityUpdatePayload>
  ) => void;
  onUpdateClientData?: (payload: ClientDataUpdatePayload) => void;
  onTriggerSOS: () => void;
  onOpenReport: () => void;
  onOpenRegisterVisitModal?: () => void;
}

export const AgentMobileView: React.FC<AgentMobileViewProps> = ({
  agentState,
  receivableInvoices = [],
  onToggleShift,
  onUpdateVisitStatus,
  onUpdateClientData,
  onTriggerSOS,
  onOpenReport,
  onOpenRegisterVisitModal,
}) => {
  const {
    user: latinaSession,
    uiConfig,
    config: sysConfig,
    selectedRouteDate,
    persistedVisits,
    isLoadingPersistedVisits,
    refreshPersistedVisits,
    offlineQueueCounts,
    isFlushingOfflineQueue,
    flushOfflineQueueNow,
    isRouteTrackingActive,
    openStopRouteModal,
    resumeRouteTrackingFromUi,
  } = useGeoLatinaSystem();
  // Por defecto abrimos en el mapa en vivo para que el ejecutivo vea su ubicación y seguimiento al instante
  const [activeTab, setActiveTab] = useState<'mapa' | 'agenda'>('mapa');
  const [isAutoFollowEnabled, setIsAutoFollowEnabled] = useState<boolean>(true);
  const [isPlayingRoute, setIsPlayingRoute] = useState<boolean>(false);
  const [telemetrySnapshot, setTelemetrySnapshot] = useState<MapLiveTelemetrySnapshot | null>(null);

  // Estado del modal de actividad y evidencia (derivado por ID para reflejar cambios en vivo)
  const [selectedVisitIdForModal, setSelectedVisitIdForModal] = useState<string | null>(null);
  const [openClientEditorOnModal, setOpenClientEditorOnModal] = useState<boolean>(false);
  const [quickReceiptAlert, setQuickReceiptAlert] = useState<string | null>(null);

  const user = agentState?.user || {
    id: 'standby',
    name: 'Ejecutivo',
    role: 'EJECUTIVO_VENTAS' as const,
    zone: 'Matriz Guayaquil',
    email: '',
    phone: '',
    shiftActive: false,
  };

  const firstName = useMemo(() => {
    const clean = (user.name || 'Ejecutivo').trim();
    return clean.split(/\s+/)[0] || 'Ejecutivo';
  }, [user.name]);

  const visits = Array.isArray(agentState?.visits) ? agentState.visits : [];
  const routeHistory = Array.isArray(agentState?.routeHistory) ? agentState.routeHistory : [];
  const currentStatus = agentState?.currentStatus || 'inactivo';
  const shiftStartTimestamp = agentState?.shiftStartTimestamp;

  const selectedVisitForModal =
    selectedVisitIdForModal ? visits.find((v) => v.id === selectedVisitIdForModal) || null : null;

  const isShiftActive =
    currentStatus !== 'inactivo' &&
    currentStatus !== 'sin_iniciar' &&
    currentStatus !== 'finalizado' &&
    currentStatus !== 'cerrado_auto_9h';

  const remainingMinutesTo9h = shiftStartTimestamp ? getRemainingMinutesTo9Hours(shiftStartTimestamp) : 540;
  const shiftDurationMinutes = shiftStartTimestamp ? Math.max(0, Math.floor((Date.now() - shiftStartTimestamp) / 60000)) : 0;

  const completedVisits = visits.filter((v) => v.status === 'completada').length;
  const totalPlannedVisits = visits.length;
  const complianceRate = totalPlannedVisits > 0 ? Math.round((completedVisits / totalPlannedVisits) * 100) : 0;

  // Telemetría viva combinada (prioriza lecturas reales del mapa en tiempo real)
  const latestTrajectoryNode = useMemo(() => {
    const nodes = telemetrySnapshot?.trajectoryCheckpoints;
    if (!Array.isArray(nodes) || nodes.length === 0) return null;
    return nodes[nodes.length - 1] || null;
  }, [telemetrySnapshot]);

  const liveSpeedKmh = Math.round(
    Number.isFinite(latestTrajectoryNode?.speedKmh)
      ? Number(latestTrajectoryNode?.speedKmh)
      : Number(agentState?.speed) || 0
  );

  const liveDistanceKm = useMemo(() => {
    const vitalKm = Number(telemetrySnapshot?.trajectoryVitalMetrics?.totalDistanceKm) || 0;
    const roadKm = Number(telemetrySnapshot?.roadStats?.roadDistanceKm) || 0;
    const agentKm = Number(agentState?.todayKm) || 0;
    const best = Math.max(
      Number.isFinite(vitalKm) ? vitalKm : 0,
      Number.isFinite(roadKm) ? roadKm : 0,
      Number.isFinite(agentKm) ? agentKm : 0
    );
    return Number(best.toFixed(1));
  }, [telemetrySnapshot, agentState?.todayKm]);

  const liveBatteryPercent =
    typeof telemetrySnapshot?.hardwareStatus?.batteryPercent === 'number'
      ? telemetrySnapshot.hardwareStatus.batteryPercent
      : typeof agentState?.battery === 'number'
      ? agentState.battery
      : null;

  const resolvedStreet =
    telemetrySnapshot?.playbackProgress?.currentStreetName?.trim() ||
    latestTrajectoryNode?.streetName?.trim() ||
    '';

  const currentStreetLabel =
    resolvedStreet.length > 0
      ? resolvedStreet
      : isShiftActive
      ? 'Seguimiento GPS activo'
      : 'Ubicación lista en mapa';

  const isGpsTrackingActive = Boolean(
    isShiftActive || (telemetrySnapshot?.trajectoryCheckpoints?.length || 0) > 0
  );
  const recordedTrackPoints = Math.max(
    routeHistory.length,
    telemetrySnapshot?.trajectoryCheckpoints?.length || 0
  );

  // Próxima visita prioritaria para mostrar acceso rápido junto al mapa en móvil
  const nextActiveVisit = useMemo(() => {
    return (
      visits.find((v) => v.status === 'en_visita') ||
      visits.find((v) => v.status === 'en_camino') ||
      visits.find((v) => v.status !== 'completada') ||
      null
    );
  }, [visits]);

  const handleOpenCheckInModal = (visit: ClientVisit, openClientEditor = false) => {
    setSelectedVisitIdForModal(visit.id);
    setOpenClientEditorOnModal(openClientEditor);
  };

  const handleQuickDownloadCobranzaPdf = async (visit: ClientVisit) => {
    const cobranza =
      visit.cobranza ||
      (visit.activityType === 'COBRANZA' && visit.collectedAmount
        ? {
            montoCobrado: visit.collectedAmount,
            numeroRecibo: visit.invoiceOrReceiptNumber,
            metodoPago: visit.paymentMethod || 'TRANSFERENCIA',
            observaciones: visit.notes,
          }
        : null);
    if (!cobranza) return;
    const payload = buildCollectionReceiptPayloadFromVisit({
      visit,
      cobranza,
      executiveName: user.name,
    });
    await downloadCollectionReceiptPdf(payload, uiConfig.logoUrlOrBase64);
  };

  const handleQuickSendCobranzaWhatsApp = async (visit: ClientVisit) => {
    const cobranza =
      visit.cobranza ||
      (visit.activityType === 'COBRANZA' && visit.collectedAmount
        ? {
            montoCobrado: visit.collectedAmount,
            numeroRecibo: visit.invoiceOrReceiptNumber,
            metodoPago: visit.paymentMethod || 'TRANSFERENCIA',
            observaciones: visit.notes,
            whatsappPhone: visit.phone,
          }
        : null);
    if (!cobranza) return;
    const payload = buildCollectionReceiptPayloadFromVisit({
      visit,
      cobranza,
      executiveName: user.name,
    });
    const res = await sendCollectionReceiptViaWhatsApp({
      rawPhone: cobranza.whatsappPhone || visit.phone || '',
      payload,
      contactName: visit.contactPerson,
      customLogoUrlOrBase64: uiConfig.logoUrlOrBase64,
      sysConfig,
    });
    setQuickReceiptAlert(
      res.ok
        ? res.confirmationAlertText || 'Recibo enviado por WhatsApp.'
        : res.error || 'Verifica el número de WhatsApp del cliente en el detalle de la visita.'
    );
  };

  return (
    <div className="geo-workspace-shell w-full max-w-full min-w-0 overflow-x-clip flex-1 flex flex-col gap-3">
      {/* Cabecera amigable de jornada del ejecutivo */}
      {!isShiftActive ? (
        <section
          data-testid="shift-start-gate-card"
          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs transition-colors"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{user.role === 'TRANSPORTISTA' ? 'Ruta Logística' : 'Mi Ruta de Ventas'}</span>
                <span aria-hidden="true">·</span>
                <span>{user.zone}</span>
                <span aria-hidden="true">·</span>
                <span>Límite diario 9 horas</span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-snug">
                Hola, {firstName}. Listo para iniciar tu recorrido de hoy
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                Activa tu ruta para que el mapa siga tu ubicación en tiempo real y puedas registrar cada visita, venta o cobro al instante.
              </p>
              {currentStatus === 'cerrado_auto_9h' && (
                <div className="mt-2 inline-flex items-center gap-2 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 px-3 py-1.5 rounded-xl">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Tu jornada anterior se cerró automáticamente al cumplir las 9 horas.</span>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="start-shift-cta-btn"
                onClick={() => {
                  onToggleShift(true);
                  if (!isRouteTrackingActive) {
                    resumeRouteTrackingFromUi();
                  }
                }}
                className="px-5 py-3 min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white shrink-0" />
                <span>Iniciar mi ruta de hoy</span>
              </button>
              {onOpenRegisterVisitModal && (
                <button
                  type="button"
                  onClick={onOpenRegisterVisitModal}
                  className="px-4 py-3 min-h-[46px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Registrar visita</span>
                </button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-3 shrink-0 transition-colors">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-amber-500 text-slate-950 font-extrabold text-base flex items-center justify-center shrink-0">
                {user.name
                  .split(' ')
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0])
                  .join('')
                  .toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                    Hola, {firstName}
                  </h2>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>En ruta en vivo</span>
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {user.zone} · Inicio {agentState.activeShiftStartTime || '08:00'} · Tiempo activo{' '}
                  <strong className="text-slate-800 dark:text-slate-200 tabular-nums">
                    {formatMinutesToHuman(shiftDurationMinutes)}
                  </strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenRegisterVisitModal && (
                <button
                  type="button"
                  onClick={onOpenRegisterVisitModal}
                  className="px-4 py-2.5 min-h-[42px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Registrar visita</span>
                </button>
              )}

              <button
                type="button"
                data-testid="mobile-finalizar-ruta-btn"
                onClick={() => openStopRouteModal()}
                className="px-3.5 py-2.5 min-h-[42px] rounded-xl bg-slate-100 hover:bg-red-600 hover:text-white dark:bg-slate-800 dark:hover:bg-red-600 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                <span>Finalizar Ruta</span>
              </button>

              <button
                type="button"
                onClick={onTriggerSOS}
                className="px-3 py-2.5 min-h-[42px] rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Enviar alerta de emergencia a supervisión"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>SOS</span>
              </button>
            </div>
          </div>

          {/* Barra simple de tiempo restante de jornada */}
          <div className="flex items-center gap-3 pt-1">
            <div className="flex-1 bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  shiftDurationMinutes >= 510
                    ? 'bg-red-500'
                    : shiftDurationMinutes >= 420
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.min(100, Math.max(4, (shiftDurationMinutes / 540) * 100))}%` }}
              />
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
              Restan {formatMinutesToHuman(remainingMinutesTo9h)}
            </span>
          </div>
        </section>
      )}

      {/* Resumen diario sencillo de 3 indicadores claros (sin jerga técnica) */}
      <section className="grid grid-cols-3 gap-2 sm:gap-3 shrink-0" aria-label="Resumen de mi día">
        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 sm:p-4">
          <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 block truncate">
            Visitas hoy
          </span>
          <div className="mt-1 flex items-baseline gap-1 min-w-0">
            <span className="text-base sm:text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {completedVisits}/{totalPlannedVisits}
            </span>
            {totalPlannedVisits > 0 && (
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {complianceRate}%
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate block mt-0.5">
            {totalPlannedVisits === 0
              ? 'Listo para registrar'
              : completedVisits === totalPlannedVisits
              ? 'Ruta completada'
              : `${totalPlannedVisits - completedVisits} pendientes`}
          </span>
        </div>

        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 sm:p-4">
          <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 block truncate">
            Recorrido
          </span>
          <div className="mt-1 flex items-baseline gap-1 min-w-0">
            <span className="text-base sm:text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
              {liveDistanceKm}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">km</span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate block mt-0.5 tabular-nums">
            {liveSpeedKmh > 0 ? `${liveSpeedKmh} km/h ahora` : 'Detenido'}
          </span>
        </div>

        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 sm:p-4">
          <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 block truncate">
            Seguimiento
          </span>
          <div className="mt-1 flex items-center gap-1 min-w-0">
            <span
              className={`text-sm sm:text-lg font-bold truncate ${
                isGpsTrackingActive
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              {isGpsTrackingActive ? 'Activo' : 'En espera'}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 mt-0.5 tabular-nums">
            <Battery className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {liveBatteryPercent !== null ? `${liveBatteryPercent}%` : 'GPS listo'}
            </span>
          </span>
        </div>
      </section>

      {/* Selector simple en móvil/tablet (< lg): Mapa en Vivo vs Mis Visitas */}
      <div className="lg:hidden w-full grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('mapa')}
          className={`geo-btn-compact min-h-[44px] py-2 px-2.5 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 min-w-0 cursor-pointer ${
            activeTab === 'mapa'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <MapPin className="w-4 h-4 text-amber-500 shrink-0" />
          <span className="truncate">Mi Mapa en Vivo</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('agenda')}
          className={`geo-btn-compact min-h-[44px] py-2 px-2.5 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 min-w-0 cursor-pointer ${
            activeTab === 'agenda'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Clock className="w-4 h-4 text-amber-500 shrink-0" />
          <span className="truncate">
            Mis Visitas ({completedVisits}/{totalPlannedVisits})
          </span>
        </button>
      </div>

      {/* Área principal de trabajo: Mapa siempre montado (izquierda en escritorio) + Lista de Visitas (derecha) */}
      <div className="flex-1 w-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-3 min-h-[500px]">
        {/* Columna 1: Mapa en Vivo siempre montado para nunca detener el seguimiento GPS */}
        <section
          data-testid="executive-live-map-container"
          className={`${
            activeTab === 'mapa' ? 'flex' : 'hidden lg:flex'
          } flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-xs min-h-[460px] lg:min-h-[560px]`}
        >
          {/* Barra superior simple del mapa */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Mi Mapa y Seguimiento</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {currentStreetLabel}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="executive-autofollow-toggle"
                onClick={() => setIsAutoFollowEnabled((prev) => !prev)}
                className={`geo-btn-compact px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  isAutoFollowEnabled
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                <span>{isAutoFollowEnabled ? 'Siguiendo' : 'Seguir'}</span>
              </button>

              {recordedTrackPoints >= 2 && (
                <button
                  type="button"
                  onClick={() => setIsPlayingRoute((prev) => !prev)}
                  className={`geo-btn-compact px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                    isPlayingRoute
                      ? 'bg-amber-500 text-slate-950 border-amber-500'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {isPlayingRoute ? (
                    <>
                      <Pause className="w-3.5 h-3.5 shrink-0" />
                      <span>Pausar</span>
                    </>
                  ) : (
                    <>
                      <Route className="w-3.5 h-3.5 shrink-0" />
                      <span>Ver ruta</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Superficie interactiva de Google Maps */}
          <div className="geo-map-surface w-full flex-1 min-h-[360px] lg:min-h-[480px] relative flex flex-col rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
            <GlobalErrorBoundary compact scopeName="Mapa del Ejecutivo">
              <MapTracker
                selectedAgent={agentState}
                onOpenRegisterVisitModal={onOpenRegisterVisitModal}
                externalAutoFollowEnabled={isAutoFollowEnabled}
                onExternalAutoFollowChange={setIsAutoFollowEnabled}
                externalIsPlayingRoute={isPlayingRoute}
                onExternalPlayingRouteChange={setIsPlayingRoute}
                onTelemetrySnapshotChange={setTelemetrySnapshot}
              />
            </GlobalErrorBoundary>
          </div>

          {/* Tarjeta rápida de próxima visita debajo del mapa en móvil para 1 solo toque */}
          {nextActiveVisit && (
            <div className="lg:hidden mt-2.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 block">
                  {nextActiveVisit.status === 'en_visita'
                    ? 'Atendiendo ahora'
                    : nextActiveVisit.status === 'en_camino'
                    ? 'En camino a'
                    : 'Siguiente cliente'}
                </span>
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {nextActiveVisit.name}
                </p>
              </div>
              {nextActiveVisit.status === 'en_visita' ? (
                <button
                  type="button"
                  onClick={() => handleOpenCheckInModal(nextActiveVisit, false)}
                  className="geo-btn-compact px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Registrar gestión
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!isShiftActive}
                  onClick={() =>
                    onUpdateVisitStatus(nextActiveVisit.id, 'en_visita', {
                      activityType: 'VENTA',
                      travelMinutesFromPrevious: 15,
                    })
                  }
                  className="geo-btn-compact px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold shrink-0 cursor-pointer"
                >
                  Ya llegué
                </button>
              )}
            </div>
          )}
        </section>

        {/* Columna 2: Lista sencilla de visitas del día + descarga de informe */}
        <section
          className={`${
            activeTab === 'agenda' ? 'flex' : 'hidden lg:flex'
          } flex-col min-w-0 max-w-full overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 pb-24 md:pb-4 shadow-xs min-h-[460px]`}
        >
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Mis Visitas de Hoy
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {completedVisits} de {totalPlannedVisits} completadas
              </p>
            </div>

            <button
              type="button"
              onClick={onOpenReport}
              className="geo-btn-compact px-3 py-1.5 min-h-[36px] rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Mi resumen PDF</span>
            </button>
          </div>

          {quickReceiptAlert && (
            <div
              role="status"
              className="mb-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2"
            >
              <span>{quickReceiptAlert}</span>
              <button
                type="button"
                onClick={() => setQuickReceiptAlert(null)}
                className="text-emerald-700 dark:text-emerald-300 font-bold text-xs px-1 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          <div className="mb-3">
            <DailyVisitsBitacoraPanel
              visits={(persistedVisits || []).filter((pv) => {
                const selfKey = (latinaSession?.usuario || user.id || '')
                  .replace(/^live-/, '')
                  .replace(/^syspro-/, '')
                  .trim()
                  .toLowerCase();
                return !selfKey || pv.usuario.trim().toLowerCase() === selfKey;
              })}
              selectedDate={selectedRouteDate}
              scopeLabel={user.name}
              isLoading={isLoadingPersistedVisits}
              offlinePendingCount={offlineQueueCounts.total}
              isFlushingOfflineQueue={isFlushingOfflineQueue}
              onFlushOfflineQueue={() => void flushOfflineQueueNow()}
              onRefresh={() => void refreshPersistedVisits(selectedRouteDate)}
              onOpenRegisterVisit={onOpenRegisterVisitModal}
            />
          </div>

          {visits.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-8 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-amber-500 flex items-center justify-center">
                <MapPin className="w-6 h-6" />
              </div>
              <div className="space-y-1 max-w-sm">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Aún no tienes visitas registradas hoy
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Al llegar con tu primer cliente, toca el botón para guardar tu ubicación en el mapa y registrar tu venta o cobro.
                </p>
              </div>
              {onOpenRegisterVisitModal && (
                <button
                  type="button"
                  onClick={onOpenRegisterVisitModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Registrar mi primera visita</span>
                </button>
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
              {visits.map((vis, idx) => {
                const isCompleted = vis.status === 'completada';
                const isInVisit = vis.status === 'en_visita';
                const isEnRoute = vis.status === 'en_camino';
                const activityList = getVisitActivitiesList(vis);
                const activitiesLabel = formatVisitActivitiesLabel(vis);
                const hasVenta = activityList.includes('VENTA');
                const hasCobranza = activityList.includes('COBRANZA');
                const saleVal = vis.venta?.monto ?? vis.orderAmount ?? 0;
                const collVal = vis.cobranza?.montoCobrado ?? vis.collectedAmount ?? 0;

                return (
                  <div
                    key={vis.id}
                    data-testid={`agenda-visit-card-${vis.id}`}
                    className={`rounded-xl border p-3.5 transition-colors space-y-2.5 ${
                      isInVisit
                        ? 'border-amber-400 dark:border-amber-500 bg-amber-50/50 dark:bg-amber-950/20'
                        : isCompleted
                        ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/30 dark:bg-emerald-950/15'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                          isCompleted
                            ? 'bg-emerald-600 text-white'
                            : isInVisit
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {idx + 1}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                            {vis.name}
                          </h4>
                          <span
                            data-testid={isCompleted ? `agenda-visit-badge-${vis.id}` : undefined}
                            className={`text-[11px] font-semibold shrink-0 ${
                              isCompleted
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : isInVisit
                                ? 'text-amber-700 dark:text-amber-400'
                                : isEnRoute
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {isCompleted
                              ? activitiesLabel
                              : isInVisit
                              ? 'En atención'
                              : isEnRoute
                              ? 'En camino'
                              : 'Pendiente'}
                          </span>
                        </div>

                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                          {vis.address}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                          <span>Hora: {vis.scheduledTime}</span>
                          {vis.durationMinutes ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{vis.durationMinutes} min en cliente</span>
                            </>
                          ) : null}
                          {isCompleted && hasVenta && saleVal > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                Venta ${saleVal.toLocaleString('es-EC')}
                              </span>
                            </>
                          )}
                          {isCompleted && hasCobranza && collVal > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-purple-700 dark:text-purple-400">
                                Cobro ${collVal.toLocaleString('es-EC')}
                              </span>
                            </>
                          )}
                        </div>

                        {vis.notes && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                            "{vis.notes}"
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Acciones claras en 1 paso */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!isCompleted && !isInVisit && (
                        <>
                          <button
                            type="button"
                            disabled={!isShiftActive}
                            onClick={() => onUpdateVisitStatus(vis.id, 'en_camino')}
                            className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Navigation className="w-3.5 h-3.5 shrink-0" />
                            <span>Voy en camino</span>
                          </button>
                          <button
                            type="button"
                            disabled={!isShiftActive}
                            onClick={() =>
                              onUpdateVisitStatus(vis.id, 'en_visita', {
                                activityType: 'VENTA',
                                travelMinutesFromPrevious: 15,
                              })
                            }
                            className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Ya llegué</span>
                          </button>
                        </>
                      )}

                      {isInVisit && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenCheckInModal(vis, false)}
                            className="flex-1 min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                          >
                            <Camera className="w-4 h-4 shrink-0" />
                            <span>Registrar resultado y foto</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`agenda-update-client-btn-${vis.id}`}
                            onClick={() => handleOpenCheckInModal(vis, true)}
                            className="min-h-[40px] px-3 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <UserCog className="w-3.5 h-3.5 shrink-0" />
                            <span>Cliente</span>
                          </button>
                        </>
                      )}

                      {isCompleted && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenCheckInModal(vis)}
                            className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>Ver detalle</span>
                          </button>
                          {hasCobranza && collVal > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleQuickDownloadCobranzaPdf(vis)}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5 shrink-0" />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickSendCobranzaWhatsApp(vis)}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-bold cursor-pointer"
                              >
                                WhatsApp
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Barra inferior rápida para teléfonos (<= 767px) con Safe Area iPhone */}
      <nav
        aria-label="Navegación rápida del ejecutivo"
        data-testid="agent-mobile-bottom-nav"
        className="md:hidden fixed bottom-0 left-0 right-0 w-full max-w-[100vw] overflow-hidden z-40 bg-white/[0.98] dark:bg-slate-950/[0.98] border-t border-slate-200 dark:border-slate-800 px-2 pt-1.5 geo-safe-bottom grid grid-cols-3 gap-1.5 shadow-xl"
      >
        <button
          type="button"
          data-testid="bottom-nav-live-map"
          onClick={() => setActiveTab('mapa')}
          className={`w-full min-w-0 min-h-[50px] py-1.5 px-1 rounded-xl text-[11px] font-bold leading-none flex flex-col items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === 'mapa'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <MapPin className="w-4 h-4 shrink-0" />
          <span>Mi Mapa</span>
        </button>

        <button
          type="button"
          data-testid="bottom-nav-register-visit"
          onClick={() => {
            if (onOpenRegisterVisitModal) onOpenRegisterVisitModal();
          }}
          className="w-full min-w-0 min-h-[50px] py-1.5 px-1 rounded-xl text-[11px] font-bold leading-none bg-emerald-600 hover:bg-emerald-500 text-white flex flex-col items-center justify-center gap-1 whitespace-nowrap shadow-xs cursor-pointer"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Nueva Visita</span>
        </button>

        <button
          type="button"
          data-testid="bottom-nav-my-visits"
          onClick={() => setActiveTab('agenda')}
          className={`w-full min-w-0 min-h-[50px] py-1.5 px-1 rounded-xl text-[11px] font-bold leading-none flex flex-col items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === 'agenda'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span>Mis Visitas</span>
        </button>
      </nav>

      {/* Modal: Registro Multi-Actividad (Venta / Cobranza / Visita) + Evidencia + Recibo PDF */}
      {selectedVisitForModal && (
        <RouteActivityEvidenceModal
          visit={selectedVisitForModal}
          executiveId={user.id}
          executiveName={user.name}
          receivableInvoices={receivableInvoices}
          initialOpenClientEditor={openClientEditorOnModal}
          onUpdateClientData={onUpdateClientData}
          onClose={() => {
            setSelectedVisitIdForModal(null);
            setOpenClientEditorOnModal(false);
          }}
          onSave={(visitId, payload) => {
            onUpdateVisitStatus(visitId, 'completada', payload);
          }}
        />
      )}
    </div>
  );
};
