import React, { useState } from 'react';
import {
  AgentRealTimeState,
  ClientVisit,
} from '../types';
import {
  Play,
  Square,
  Navigation,
  CheckCircle,
  Clock,
  MapPin,
  Battery,
  TrendingUp,
  FileText,
  ShieldAlert,
  Camera,
  AlertCircle,
  Eye,
  Timer,
  Download,
} from 'lucide-react';
import { MapTracker } from './MapTracker';
import { RouteActivityEvidenceModal } from './RouteActivityEvidenceModal';
import { formatMinutesToHuman, getRemainingMinutesTo9Hours } from '../utils/geoCalculations';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  RouteActivityUpdatePayload,
  buildCollectionReceiptPayloadFromVisit,
  formatVisitActivitiesLabel,
  getVisitActivitiesList,
} from '../services/routeActivityEngine';
import { downloadCollectionReceiptPdf } from '../services/collectionReceiptPdfEngine';
import { sendCollectionReceiptViaWhatsApp } from '../services/whatsappReceiptService';

interface AgentMobileViewProps {
  agentState: AgentRealTimeState;
  onToggleShift: (active: boolean) => void;
  onUpdateVisitStatus: (
    visitId: string,
    status: ClientVisit['status'],
    activityDetails?: Partial<RouteActivityUpdatePayload>
  ) => void;
  onTriggerSOS: () => void;
  onOpenReport: () => void;
  onOpenRegisterVisitModal?: () => void;
}

export const AgentMobileView: React.FC<AgentMobileViewProps> = ({
  agentState,
  onToggleShift,
  onUpdateVisitStatus,
  onTriggerSOS,
  onOpenReport,
  onOpenRegisterVisitModal,
}) => {
  const { uiConfig, config: sysConfig } = useGeoLatinaSystem();
  const [activeTab, setActiveTab] = useState<'agenda' | 'mapa' | 'eficiencia'>('agenda');

  // Activity & Evidence Modal State
  const [selectedVisitForModal, setSelectedVisitForModal] = useState<ClientVisit | null>(null);
  const [quickReceiptAlert, setQuickReceiptAlert] = useState<string | null>(null);

  const { user, speed, battery, visits, routeHistory, currentStatus, shiftStartTimestamp } = agentState;
  const isShiftActive = currentStatus !== 'sin_iniciar' && currentStatus !== 'finalizado' && currentStatus !== 'cerrado_auto_9h';

  // Calculate remaining time to 9h
  const remainingMinutesTo9h = shiftStartTimestamp ? getRemainingMinutesTo9Hours(shiftStartTimestamp) : 540;
  const shiftDurationMinutes = shiftStartTimestamp ? Math.floor((Date.now() - shiftStartTimestamp) / 60000) : 0;

  const completedVisits = visits.filter(v => v.status === 'completada').length;
  const totalPlannedVisits = visits.length;
  const complianceRate = totalPlannedVisits > 0 ? Math.round((completedVisits / totalPlannedVisits) * 100) : 0;

  const handleOpenCheckInModal = (visit: ClientVisit) => {
    setSelectedVisitForModal(visit);
  };

  const handleQuickDownloadCobranzaPdf = async (visit: ClientVisit) => {
    const cobranza = visit.cobranza || (visit.activityType === 'COBRANZA' && visit.collectedAmount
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
    const cobranza = visit.cobranza || (visit.activityType === 'COBRANZA' && visit.collectedAmount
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
        : res.error || 'Verifique el celular WhatsApp del cliente en el detalle de actividad.'
    );
  };

  return (
    <div className="geo-workspace-shell w-full max-w-full flex-1 min-h-[calc(100dvh-118px)] flex flex-col gap-3">
      {/* Mandatory Shift Start Gate (When Shift is Inactive) */}
      {!isShiftActive && (
        <div className="w-full bg-white dark:bg-slate-900 border-2 border-amber-400 dark:border-amber-500 rounded-3xl p-6 shadow-md space-y-4 text-center animate-in zoom-in-95 duration-200">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-500/40 flex items-center justify-center mx-auto shadow-xs">
            <Timer className="w-8 h-8 animate-pulse text-amber-600 dark:text-amber-400" />
          </div>

          <div>
            <span className="text-[11px] font-black uppercase tracking-widest text-amber-700 dark:text-amber-400 px-3 py-1 bg-amber-50 dark:bg-amber-500/10 rounded-full border border-amber-200 dark:border-amber-500/30">
              Control de Asistencia & GPS Obligatorio
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-2">
              Obligación de Inicio de Jornada Laboral
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 w-full mt-1.5 leading-relaxed">
              Para habilitar su rutero de clientes del día, activar la telemetría satelital en tiempo real y registrar ventas o cobranzas, debe iniciar formalmente su jornada.
            </p>
          </div>

          {currentStatus === 'cerrado_auto_9h' && (
            <div className="bg-red-50 dark:bg-red-950/80 border border-red-200 dark:border-red-700/80 p-3 rounded-xl w-full text-xs text-red-700 dark:text-red-200 flex items-center justify-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-500 dark:text-red-400 shrink-0" />
              <span>Su jornada anterior fue <b>cerrada automáticamente</b> tras alcanzar el límite reglamentario de 9 horas continuas.</span>
            </div>
          )}

          <div className="bg-slate-50 dark:bg-slate-950/70 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 w-full text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <div className="flex items-center justify-between text-slate-800 dark:text-slate-300">
              <span>Límite Máximo Diario:</span>
              <strong className="text-amber-600 dark:text-amber-400">9 Horas Continuas</strong>
            </div>
            <p className="text-[11px] text-slate-500 text-left">
              * Si olvida cerrar la aplicación al terminar el día, el sistema cerrará automáticamente la jornada al cumplirse las 9 horas exactas.
            </p>
          </div>

          <div className="pt-2">
            <button
              onClick={() => onToggleShift(true)}
              className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-base flex items-center justify-center gap-2.5 shadow-md transition-all active:scale-95 mx-auto cursor-pointer"
            >
              <Play className="w-5 h-5 fill-white" />
              <span>INICIAR JORNADA LABORAL AHORA</span>
            </button>
          </div>
        </div>
      )}

      {/* Top Shift Active Status & 9-Hour Limit Bar */}
      {isShiftActive && (
        <div className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3 shrink-0 transition-colors">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="relative">
                <img
                  src={user.avatar}
                  alt={user.name}
                  className="w-14 h-14 rounded-2xl object-cover border-2 border-amber-500 shadow-xs"
                />
                <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white dark:border-slate-900 bg-emerald-500 animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">{user.name}</h2>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/30">
                    {user.role === 'TRANSPORTISTA' ? 'Logística' : 'Ventas en Ruta'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {user.assignedVehicle || 'Móvil de Operación'} • {user.zone}
                </p>
              </div>
            </div>

            {/* Shift Controls Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {onOpenRegisterVisitModal && (
                <button
                  onClick={onOpenRegisterVisitModal}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Registrar / Cerrar Visita</span>
                </button>
              )}

              <button
                onClick={() => onToggleShift(false)}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs active:scale-95 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-white" />
                <span>Finalizar Jornada</span>
              </button>

              {/* Panic SOS Button */}
              <button
                onClick={onTriggerSOS}
                className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700/80 text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs active:scale-90 cursor-pointer"
                title="Alerta de emergencia inmediata a supervisión"
              >
                <ShieldAlert className="w-4 h-4 text-rose-500 dark:text-rose-400 animate-pulse" />
                <span>SOS</span>
              </button>
            </div>
          </div>

          {/* 9-Hour Mandatory Session Bar */}
          <div className="bg-slate-50 dark:bg-slate-950/70 p-3 rounded-xl border border-slate-200 dark:border-slate-800/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between text-xs gap-2">
              <div className="flex items-center gap-2">
                <Timer className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <span className="text-slate-700 dark:text-slate-300">
                  Inicio: <b>{agentState.activeShiftStartTime || '08:00'}</b> | Duración: <strong className="text-emerald-600 dark:text-emerald-400 tabular-nums">{formatMinutesToHuman(shiftDurationMinutes)}</strong>
                </span>
              </div>
              <div className="text-slate-500 dark:text-slate-400 text-[11px] tabular-nums">
                Cierre automático en: <strong className={remainingMinutesTo9h <= 60 ? 'text-red-600 dark:text-red-400 font-bold' : 'text-amber-600 dark:text-amber-400 font-bold'}>
                  {formatMinutesToHuman(remainingMinutesTo9h)}
                </strong> (Límite 9h)
              </div>
            </div>

            {/* Progress bar towards 9h limit */}
            <div className="w-full bg-slate-200 dark:bg-slate-900 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  shiftDurationMinutes >= 510 ? 'bg-red-500' : shiftDurationMinutes >= 420 ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.min(100, (shiftDurationMinutes / 540) * 100)}%` }}
              />
            </div>
          </div>

          {/* Telemetry Live HUD Bar */}
          <div className="geo-kpi-auto-grid pt-1 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div className="geo-fluid-card bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400 text-[11px] block">Velocidad Actual</span>
              <span className="geo-kpi-value font-bold text-slate-900 dark:text-white font-mono tabular-nums">{Math.round(speed)} km/h</span>
            </div>
            <div className="geo-fluid-card bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400 text-[11px] block">Distancia Hoy</span>
              <span className="geo-kpi-value font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums">{agentState.todayKm} km</span>
            </div>
            <div className="geo-fluid-card bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400 text-[11px] block">Batería & Señal GPS</span>
              <span className="text-base sm:text-lg font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums flex items-center gap-1">
                <Battery className="w-3.5 h-3.5" /> {battery}% • {agentState.gpsSignal}
              </span>
            </div>
            <div className="geo-fluid-card bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400 text-[11px] block">Puntos GPS Guardados</span>
              <span className="geo-kpi-value font-bold text-sky-600 dark:text-sky-400 font-mono tabular-nums">
                {routeHistory.length + 1} pts
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Navigation Tabs */}
      <div className="w-full flex items-center gap-2 p-1 bg-slate-100 dark:bg-slate-900/90 rounded-xl border border-slate-200 dark:border-slate-800 shrink-0">
        <button
          onClick={() => setActiveTab('agenda')}
          className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'agenda'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>Agenda de Clientes ({completedVisits}/{totalPlannedVisits})</span>
        </button>
        <button
          onClick={() => setActiveTab('mapa')}
          className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'mapa'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <MapPin className="w-4 h-4" />
          <span>Mapa & Tachuelas</span>
        </button>
        <button
          onClick={() => setActiveTab('eficiencia')}
          className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'eficiencia'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>Eficiencia ({complianceRate}%)</span>
        </button>
      </div>

      {/* Tab 1: Agenda de Visitas con Registro de Actividad y Tachuela */}
      {activeTab === 'agenda' && (
        <div className="flex-1 w-full flex flex-col space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
              Ruta Programada del Día
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {completedVisits} de {totalPlannedVisits} visitas completadas
            </span>
          </div>

          {quickReceiptAlert && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2"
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

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 w-full">
            {visits.map((vis, idx) => {
              const isCompleted = vis.status === 'completada';
              const isInVisit = vis.status === 'en_visita';
              const isEnRoute = vis.status === 'en_camino';
              const activityList = getVisitActivitiesList(vis);
              const activitiesLabel = formatVisitActivitiesLabel(vis);
              const hasVenta = activityList.includes('VENTA');
              const hasCobranza = activityList.includes('COBRANZA');
              const hasVisitaOnly = activityList.length === 1 && activityList[0] === 'VISITA';
              const saleVal = vis.venta?.monto ?? vis.orderAmount ?? 0;
              const collVal = vis.cobranza?.montoCobrado ?? vis.collectedAmount ?? 0;

              return (
                <div
                  key={vis.id}
                  data-testid={`agenda-visit-card-${vis.id}`}
                  className={`geo-fluid-card bg-white dark:bg-slate-900 border rounded-2xl p-4 transition-all shadow-xs ${
                    isInVisit
                      ? 'border-amber-400 dark:border-amber-500 ring-2 ring-amber-400/30 bg-amber-50/50 dark:bg-amber-950/20'
                      : isCompleted
                      ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/30 dark:bg-emerald-950/15'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 h-full">
                    <div className="flex items-start gap-3">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-sm shrink-0 ${
                        isCompleted
                          ? 'bg-emerald-500 text-white shadow-xs'
                          : isInVisit
                          ? 'bg-amber-500 text-slate-950 animate-pulse'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}>
                        {idx + 1}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">{vis.name}</h4>

                          {/* Tachuela de actividad multi-selección */}
                          {isCompleted && (
                            <span
                              data-testid={`agenda-visit-badge-${vis.id}`}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border ${
                                hasVenta && hasCobranza
                                  ? 'bg-amber-50 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-600'
                                  : hasCobranza
                                  ? 'bg-purple-50 dark:bg-purple-900/80 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-600'
                                  : hasVisitaOnly
                                  ? 'bg-sky-50 dark:bg-sky-900/80 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-600'
                                  : 'bg-emerald-50 dark:bg-emerald-900/80 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-600'
                              }`}
                            >
                              <span>{activitiesLabel}</span>
                            </span>
                          )}

                          {isCompleted && hasVenta && saleVal > 0 && (
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-100/80 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              Venta ${saleVal.toLocaleString('es-EC')}
                            </span>
                          )}

                          {isCompleted && hasCobranza && collVal > 0 && (
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-100/80 dark:bg-purple-950 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                              Cobro ${collVal.toLocaleString('es-EC')}
                            </span>
                          )}

                          {!isCompleted && (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isInVisit
                                ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 animate-pulse'
                                : isEnRoute
                                ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                            }`}>
                              {isInVisit ? '● En Atención' : isEnRoute ? 'En Camino' : 'Pendiente'}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{vis.address}</span>
                        </p>

                        {/* Breakdown of time spent at client and travel */}
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 pt-1">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-amber-500" />
                            Prog: <strong className="text-slate-900 dark:text-slate-100">{vis.scheduledTime}</strong>
                          </span>
                          {vis.durationMinutes && (
                            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                              En cliente: {vis.durationMinutes} min
                            </span>
                          )}
                          {vis.travelMinutesFromPrevious && (
                            <span className="flex items-center gap-1 text-sky-600 dark:text-sky-400 font-semibold">
                              Trayecto: {vis.travelMinutesFromPrevious} min
                            </span>
                          )}
                        </div>

                        {/* Evidence preview badge if attached */}
                        {vis.evidenceUrl && (
                          <div className="mt-2 flex items-center gap-2 bg-slate-50 dark:bg-slate-950 p-2 rounded-xl border border-slate-200 dark:border-slate-800">
                            <img
                              src={vis.evidenceUrl}
                              alt="Evidencia"
                              className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 cursor-pointer"
                              onClick={() => handleOpenCheckInModal(vis)}
                            />
                            <div className="text-[11px] min-w-0">
                              <span className="font-bold text-emerald-600 dark:text-emerald-400 block">✓ Evidencia {vis.evidenceType === 'video' ? 'Video' : 'Fotográfica'}</span>
                              <span className="text-slate-500 dark:text-slate-400 truncate block">Doc: {vis.invoiceOrReceiptNumber || 'Registrado'}</span>
                            </div>
                          </div>
                        )}

                        {vis.notes && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 italic pt-1">
                            "{vis.notes}"
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex sm:flex-col gap-2 shrink-0 mt-2 sm:mt-0">
                      {!isCompleted && !isInVisit && (
                        <>
                          <button
                            disabled={!isShiftActive}
                            onClick={() => onUpdateVisitStatus(vis.id, 'en_camino')}
                            className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>En Camino</span>
                          </button>
                          <button
                            disabled={!isShiftActive}
                            onClick={() => {
                              onUpdateVisitStatus(vis.id, 'en_visita', {
                                activityType: 'VENTA',
                                travelMinutesFromPrevious: 15,
                              });
                            }}
                            className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Llegada (Check-in)</span>
                          </button>
                        </>
                      )}

                      {isInVisit && (
                        <button
                          onClick={() => handleOpenCheckInModal(vis)}
                          className="w-full px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <Camera className="w-4 h-4" />
                          <span>Registrar Actividad & Evidencia</span>
                        </button>
                      )}

                      {isCompleted && (
                        <>
                          <button
                            onClick={() => handleOpenCheckInModal(vis)}
                            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Ver Actividad</span>
                          </button>
                          {hasCobranza && collVal > 0 && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleQuickDownloadCobranzaPdf(vis)}
                                title="Descargar Recibo Oficial de Cobranza PDF"
                                className="flex-1 px-2.5 py-1.5 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-300 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickSendCobranzaWhatsApp(vis)}
                                title="Reenviar Recibo PDF por WhatsApp"
                                className="flex-1 px-2.5 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                              >
                                <span>WhatsApp</span>
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 2: Mapa & Tachuelas */}
      {activeTab === 'mapa' && (
        <div className="geo-map-surface geo-map-surface-mobile-full w-full h-full min-h-[520px] flex-1 relative flex flex-col rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
          <MapTracker
            selectedAgent={agentState}
            onOpenRegisterVisitModal={onOpenRegisterVisitModal}
          />
        </div>
      )}

      {/* Tab 3: Eficiencia y Métricas de Ruta */}
      {activeTab === 'eficiencia' && (
        <div className="flex-1 w-full flex flex-col">
          <div className="geo-fluid-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex-1 transition-colors">
            <div>
              <h3 className="geo-fluid-title font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-amber-500" />
                Tablero de Eficiencia de Ruta - Industrial Latina
              </h3>

              <div className="geo-kpi-auto-grid">
                <div className="geo-fluid-card bg-slate-50 dark:bg-slate-950/80 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Score de Eficiencia</span>
                  <div className="geo-kpi-value font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">91%</div>
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400">Excelente desempeño</span>
                </div>
                <div className="geo-fluid-card bg-slate-50 dark:bg-slate-950/80 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Cumplimiento de Visitas</span>
                  <div className="geo-kpi-value font-black text-sky-600 dark:text-sky-400 mt-1 tabular-nums">{complianceRate}%</div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{completedVisits} de {totalPlannedVisits} programadas</span>
                </div>
                <div className="geo-fluid-card bg-slate-50 dark:bg-slate-950/80 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-center col-span-2 md:col-span-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Kilómetros Recorridos</span>
                  <div className="geo-kpi-value font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">{agentState.todayKm} km</div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Ruta optimizada</span>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Registro continuo en segundo plano. Datos sincronizados con base de control.
              </div>
              <button
                onClick={onOpenReport}
                className="w-full sm:w-auto px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-amber-400 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>Exportar Informe PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Barra de Pestañas Inferiores Rápidas para Smartphones (<= 767px) */}
      <nav
        aria-label="Pestañas rápidas del ejecutivo en ruta"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 grid grid-cols-3 gap-1.5 shadow-xl"
      >
        <button
          type="button"
          onClick={() => setActiveTab('mapa')}
          className={`py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
            activeTab === 'mapa'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <MapPin className="w-4 h-4 shrink-0" />
          <span className="truncate">Mapa en Vivo</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (onOpenRegisterVisitModal) onOpenRegisterVisitModal();
          }}
          className="py-2 px-2 rounded-xl text-[11px] font-black bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center gap-1 shadow-xs"
        >
          <MapPin className="w-4 h-4 shrink-0" />
          <span className="truncate">Registrar Visita</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('agenda')}
          className={`py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
            activeTab === 'agenda'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span className="truncate">Mis Visitas</span>
        </button>
      </nav>

      {/* Modal: Registro Multi-Actividad (Venta / Cobranza / Visita) + Evidencia + Recibo PDF Cobranza */}
      {selectedVisitForModal && (
        <RouteActivityEvidenceModal
          visit={selectedVisitForModal}
          executiveName={user.name}
          onClose={() => setSelectedVisitForModal(null)}
          onSave={(visitId, payload) => {
            onUpdateVisitStatus(visitId, 'completada', payload);
          }}
        />
      )}
    </div>
  );
};
