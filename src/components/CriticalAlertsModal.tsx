/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal "Centro de Alertas Críticas" de GEO LATINA (Industrial Latina S.A.).
 * Unifica en un formato limpio, ejecutivo y 100% reconciliado con el Hub de Control Vital:
 * - Todas las Alertas Anti-Fraude GPS activas e históricas (GeoIntegrityGuard)
 * - Todas las Alertas Operativas en Ruta activas e históricas (geocerca, parada, señal, jornada)
 * Con filtros por categoría/estado, acciones directas (Ver en Mapa, Marcar Auditada / Resuelta)
 * y accesos a Dictamen Forense PDF, Banco de Pruebas Anti-Fraude y Bitácora.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  FlaskConical,
  History,
  MapPin,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import {
  UnifiedCriticalAlertItem,
  UnifiedCriticalAlertsSummary,
} from '../services/platformAndAlertsEngine';
import { ProfilePermissionsSet } from '../services/rolePermissionsEngine';

interface CriticalAlertsModalProps {
  isOpen: boolean;
  summary: UnifiedCriticalAlertsSummary;
  activePermissions: ProfilePermissionsSet;
  onClose: () => void;
  onFocusOnMap: (executiveId: string, lat: number, lng: number) => void;
  onAcknowledgeFraudAlert: (fraudAlertId: string) => void;
  onResolveOperationalAlert: (operationalAlertId: string) => void;
  onOpenFraudPdfReport: () => void;
  onOpenFraudSimulatorModal: () => void;
  onOpenAuditHistory: () => void;
}

export const CriticalAlertsModal: React.FC<CriticalAlertsModalProps> = ({
  isOpen,
  summary,
  activePermissions,
  onClose,
  onFocusOnMap,
  onAcknowledgeFraudAlert,
  onResolveOperationalAlert,
  onOpenFraudPdfReport,
  onOpenFraudSimulatorModal,
  onOpenAuditHistory,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'TODAS' | 'ANTIFRAUDE_GPS' | 'OPERATIVA_RUTA'>('TODAS');
  const [statusFilter, setStatusFilter] = useState<'ACTIVAS' | 'TODAS' | 'CERRADAS'>('ACTIVAS');

  const safeItems = Array.isArray(summary?.items) ? summary.items : [];

  const filteredItems = useMemo<UnifiedCriticalAlertItem[]>(() => {
    return safeItems.filter((item) => {
      if (categoryFilter !== 'TODAS' && item.category !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'ACTIVAS' && item.isResolved) return false;
      if (statusFilter === 'CERRADAS' && !item.isResolved) return false;
      return true;
    });
  }, [safeItems, categoryFilter, statusFilter]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="critical-alerts-modal-title"
      data-testid="critical-alerts-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start sm:items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-900 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="critical-alerts-modal-title"
                className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight"
              >
                Centro de Alertas Críticas — GEO LATINA
              </h2>
              <span
                data-testid="critical-alerts-total-badge"
                className={`px-2 py-0.5 rounded-md border text-[11px] font-bold tabular-nums ${
                  summary.totalActive > 0
                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                    : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                }`}
              >
                {summary.totalActive > 0
                  ? `${summary.totalActive} alerta${summary.totalActive === 1 ? '' : 's'} activa${summary.totalActive === 1 ? '' : 's'}`
                  : '0 alertas activas'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Alcance activo: <strong className="text-slate-700 dark:text-slate-200">{summary.scopeLabel}</strong> ·{' '}
              Anti-fraude GPS ({summary.openFraudCount}) + Incidencias en ruta ({summary.openOperationalCount})
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activePermissions.verAlertasGpsAntifraude && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFraudPdfReport();
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Dictamen Forense PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Centro de Alertas Críticas"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Cuerpo */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* 1. 4 CONTADORES RECONCILIADOS */}
          <section
            aria-label="Resumen de alertas críticas"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3"
          >
            <div
              className={`rounded-xl border p-3.5 ${
                summary.totalActive > 0
                  ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200/90 dark:border-rose-900/70'
                  : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <span>Total Activas</span>
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              </div>
              <div
                data-testid="critical-alerts-kpi-total"
                className={`text-2xl font-extrabold mt-1 tabular-nums ${
                  summary.totalActive > 0
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {summary.totalActive}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {summary.affectedExecutivesCount} ejecutivo(s) con atención
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <span>Anti-Fraude GPS</span>
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              </div>
              <div
                data-testid="critical-alerts-kpi-fraud"
                className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums"
              >
                {summary.openFraudCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Heurísticas GeoIntegrityGuard
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <span>Alertas en Ruta</span>
                <MapPin className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div
                data-testid="critical-alerts-kpi-ops"
                className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums"
              >
                {summary.openOperationalCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Geocerca, parada y telemetría
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <span>Auditadas / Resueltas</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div
                data-testid="critical-alerts-kpi-resolved"
                className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums"
              >
                {summary.resolvedCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Historial cerrado con respaldo
              </div>
            </div>
          </section>

          {/* 2. BARRA DE FILTROS LIMPIA */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                const statusScopedItems = safeItems.filter((i) =>
                  statusFilter === 'ACTIVAS'
                    ? !i.isResolved
                    : statusFilter === 'CERRADAS'
                    ? i.isResolved
                    : true
                );
                const tabs = [
                  { id: 'TODAS', label: `Todas (${statusScopedItems.length})` },
                  ...(activePermissions.verAlertasGpsAntifraude
                    ? [
                        {
                          id: 'ANTIFRAUDE_GPS',
                          label: `Anti-Fraude GPS (${statusScopedItems.filter((i) => i.category === 'ANTIFRAUDE_GPS').length})`,
                        },
                      ]
                    : []),
                  {
                    id: 'OPERATIVA_RUTA',
                    label: `En Ruta (${statusScopedItems.filter((i) => i.category === 'OPERATIVA_RUTA').length})`,
                  },
                ] as const;

                return tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    categoryFilter === tab.id
                      ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-bold'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ));
              })()}
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'ACTIVAS', label: 'Activas' },
                  { id: 'TODAS', label: 'Todas' },
                  { id: 'CERRADAS', label: 'Cerradas' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    statusFilter === st.id
                      ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-400 text-amber-800 dark:text-amber-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. LISTA UNIFICADA DE ALERTAS */}
          <section className="space-y-3" data-testid="critical-alerts-list">
            {filteredItems.length === 0 ? (
              <div className="py-10 px-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-center space-y-1.5">
                <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  Sin alertas en esta vista
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No existen incidencias que coincidan con el filtro seleccionado.
                </p>
              </div>
            ) : (
              filteredItems.map((alert) => {
                const isFraud = alert.category === 'ANTIFRAUDE_GPS';
                return (
                  <article
                    key={alert.id}
                    data-testid={`critical-alert-item-${alert.category}`}
                    className={`rounded-xl border p-4 transition-colors ${
                      alert.isResolved
                        ? 'bg-slate-50/60 dark:bg-slate-800/30 border-slate-200 dark:border-slate-800 opacity-80'
                        : isFraud
                        ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/70'
                        : 'bg-amber-50/45 dark:bg-amber-950/15 border-amber-200 dark:border-amber-900/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wide ${
                              isFraud
                                ? 'bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-200'
                                : 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200'
                            }`}
                          >
                            {alert.categoryLabel}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                              alert.isResolved
                                ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                                : alert.severity === 'CRITICA'
                                ? 'bg-rose-600 text-white'
                                : 'bg-amber-500 text-slate-950'
                            }`}
                          >
                            {alert.isResolved ? alert.resolvedStatusLabel : `Severidad ${alert.severityLabel}`}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            <Clock className="w-3 h-3" />
                            <span>{alert.timestampDisplay}</span>
                          </span>
                        </div>

                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          {alert.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {alert.description}
                        </p>
                      </div>
                    </div>

                    {/* Metadatos y Acciones 1-clic */}
                    <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            Ejecutivo: <strong className="text-slate-900 dark:text-white">{alert.executiveName}</strong> ({alert.zoneName})
                          </span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          GPS: {Number.isFinite(alert.lat) ? alert.lat.toFixed(5) : '-2.18940'},{' '}
                          {Number.isFinite(alert.lng) ? alert.lng.toFixed(5) : '-79.88910'}
                          {Number.isFinite(alert.accuracyMeters) ? ` (±${alert.accuracyMeters}m)` : ''}
                        </span>
                        {alert.immutableHash && (
                          <span className="font-mono text-[10px] text-slate-400">
                            Hash: {alert.immutableHash}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onFocusOnMap(alert.executiveId, alert.lat, alert.lng);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                          <span>Ver en Mapa</span>
                        </button>

                        {!alert.isResolved && (
                          <button
                            type="button"
                            onClick={() => {
                              if (isFraud) {
                                onAcknowledgeFraudAlert(alert.sourceId);
                              } else {
                                onResolveOperationalAlert(alert.sourceId);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{isFraud ? 'Marcar Auditada' : 'Marcar Resuelta'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        </div>

        {/* Footer */}
        <footer className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {activePermissions.verAlertasGpsAntifraude && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFraudSimulatorModal();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <FlaskConical className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Simulador Forense GPS</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuditHistory();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-slate-500" />
              <span>Bitácora de Auditoría</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <span>Volver al tablero</span>
          </button>
        </footer>
      </div>
    </div>
  );
};
