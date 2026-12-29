/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal "Alertas Críticas" de GEO LATINA — vista clara, ordenada y fácil de atender.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  History,
  MapPin,
  Users,
} from 'lucide-react';
import {
  UnifiedCriticalAlertItem,
  UnifiedCriticalAlertsSummary,
} from '../services/platformAndAlertsEngine';
import { ProfilePermissionsSet } from '../services/rolePermissionsEngine';
import { ModalShell } from './ui/OverlayPrimitives';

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
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Alertas críticas"
      subtitle={`${summary.scopeLabel} · ${summary.totalActive} pendiente${
        summary.totalActive === 1 ? '' : 's'
      }`}
      maxWidthClass="max-w-3xl"
      testId="critical-alerts-modal"
      icon={
        <AlertTriangle
          className={`w-5 h-5 ${
            summary.totalActive > 0
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-emerald-600 dark:text-emerald-400'
          }`}
        />
      }
      headerActions={
        <div className="flex items-center gap-2">
          <span
            data-testid="critical-alerts-total-badge"
            className={`text-xs font-semibold tabular-nums ${
              summary.totalActive > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {summary.totalActive > 0 ? `${summary.totalActive} activas` : 'Todo al día'}
          </span>
          {activePermissions.verAlertasGpsAntifraude && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFraudPdfReport();
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Informe PDF</span>
            </button>
          )}
        </div>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuditHistory();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-slate-500" />
              <span>Historial</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-sm font-semibold transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* 4 contadores limpios */}
        <section
          aria-label="Resumen de alertas"
          className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-100 dark:border-slate-800"
        >
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">Activas</span>
            <span
              data-testid="critical-alerts-kpi-total"
              className={`text-2xl font-bold tabular-nums ${
                summary.totalActive > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summary.totalActive}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Validación GPS
            </span>
            <span
              data-testid="critical-alerts-kpi-fraud"
              className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {summary.openFraudCount}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">En ruta</span>
            <span
              data-testid="critical-alerts-kpi-ops"
              className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {summary.openOperationalCount}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">Resueltas</span>
            <span
              data-testid="critical-alerts-kpi-resolved"
              className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
            >
              {summary.resolvedCount}
            </span>
          </div>
        </section>

        {/* Filtros */}
        <div className="flex flex-wrap items-center justify-between gap-2">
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
                        label: `GPS (${
                          statusScopedItems.filter((i) => i.category === 'ANTIFRAUDE_GPS').length
                        })`,
                      },
                    ]
                  : []),
                {
                  id: 'OPERATIVA_RUTA',
                  label: `Ruta (${
                    statusScopedItems.filter((i) => i.category === 'OPERATIVA_RUTA').length
                  })`,
                },
              ] as const;

              return tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    categoryFilter === tab.id
                      ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ));
            })()}
          </div>

          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl">
            {(
              [
                { id: 'ACTIVAS', label: 'Pendientes' },
                { id: 'TODAS', label: 'Todas' },
                { id: 'CERRADAS', label: 'Resueltas' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === st.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Lista de alertas */}
        <section className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="critical-alerts-list">
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Sin alertas en esta vista
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No hay incidencias pendientes para este filtro.
              </p>
            </div>
          ) : (
            filteredItems.map((alert) => {
              const isFraud = alert.category === 'ANTIFRAUDE_GPS';
              return (
                <article
                  key={alert.id}
                  data-testid={`critical-alert-item-${alert.category}`}
                  className={`py-4 first:pt-1 space-y-2.5 ${alert.isResolved ? 'opacity-70' : ''}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            alert.isResolved
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isFraud
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {alert.isResolved ? alert.resolvedStatusLabel : alert.categoryLabel}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 tabular-nums">
                          <Clock className="w-3 h-3" />
                          <span>{alert.timestampDisplay}</span>
                        </span>
                      </div>

                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {alert.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {alert.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      <strong className="font-medium text-slate-800 dark:text-slate-200">
                        {alert.executiveName}
                      </strong>
                      <span>· {alert.zoneName}</span>
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onFocusOnMap(alert.executiveId, alert.lat, alert.lng);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5 text-rose-500" />
                        <span>Ver en mapa</span>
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isFraud ? 'Marcar revisada' : 'Resolver'}</span>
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
    </ModalShell>
  );
};
