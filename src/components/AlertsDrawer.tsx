/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Drawer Lateral Derecho: "Notificaciones y Alertas de Ubicación"
 * Concentra alertas operativas en ruta, alertas Anti-Fraude GPS (Supervisor+)
 * y eventos recientes de la bitácora diaria en un panel limpio con modo Claro/Oscuro.
 */

import React, { useState } from 'react';
import { SuspiciousAlert, AlertType } from '../types';
import {
  ShieldAlert,
  CheckCircle,
  Bell,
  History,
  MapPin,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import { SlideOverDrawer } from './ui/OverlayPrimitives';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { canUserAccessGpsFraudAlerts } from '../services/geoIntegrityGuard';

interface AlertsDrawerProps {
  isOpen: boolean;
  alerts: SuspiciousAlert[];
  onClose: () => void;
  onResolveAlert: (id: string) => void;
  onTriggerSimulatedAlert: (type: AlertType) => void;
}

export const AlertsDrawer: React.FC<AlertsDrawerProps> = ({
  isOpen,
  alerts,
  onClose,
  onResolveAlert,
}) => {
  const {
    user: latinaSession,
    gpsFraudAlerts,
    auditLogs,
    acknowledgeGpsFraudAlert,
    openGpsFraudDrawer,
    openAuditHistoryModal,
  } = useGeoLatinaSystem();

  const [activeTab, setActiveTab] = useState<'ruta' | 'fraude' | 'bitacora'>('ruta');
  const [filter, setFilter] = useState<'todos' | 'pendientes' | 'resueltas'>('todos');

  const canSeeFraud = latinaSession ? canUserAccessGpsFraudAlerts(latinaSession.rol) : false;
  const pendingOperational = alerts.filter((a) => !a.resolved).length;
  const pendingFraud = canSeeFraud
    ? gpsFraudAlerts.filter((a) => !a.acknowledgedBySupervisor).length
    : 0;

  const filteredAlerts = alerts.filter((a) => {
    if (filter === 'pendientes') return !a.resolved;
    if (filter === 'resueltas') return a.resolved;
    return true;
  });

  return (
    <SlideOverDrawer
      isOpen={isOpen}
      onClose={onClose}
      side="right"
      title="Notificaciones y Alertas de Ubicación"
      subtitle="Telemetría satelital, auditoría GPS y bitácora operativa"
      icon={<Bell className="w-5 h-5" />}
      widthClass="max-w-md sm:max-w-lg"
      testId="notifications-right-drawer"
      footer={
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Enlace LatinaSoft Activo
          </span>
          <button
            type="button"
            onClick={() => {
              onClose();
              openAuditHistoryModal();
            }}
            className="text-amber-600 dark:text-amber-400 hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Abrir Bitácora Completa</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      }
    >
      <div className="flex flex-col h-full">
        {/* Tabs del Drawer */}
        <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 sticky top-0 z-10">
          <button
            type="button"
            onClick={() => setActiveTab('ruta')}
            className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'ruta'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>En Ruta</span>
            {pendingOperational > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums">
                {pendingOperational}
              </span>
            )}
          </button>

          {canSeeFraud && (
            <button
              type="button"
              onClick={() => setActiveTab('fraude')}
              className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'fraude'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Anti-Fraude</span>
              {pendingFraud > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums">
                  {pendingFraud}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('bitacora')}
            className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'bitacora'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Bitácora</span>
          </button>
        </div>

        {/* TAB 1: Alertas Operativas en Ruta */}
        {activeTab === 'ruta' && (
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-1.5">
              {(['todos', 'pendientes', 'resueltas'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    filter === f
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {filteredAlerts.length === 0 ? (
              <div className="text-center py-12 text-slate-500 dark:text-slate-400 text-xs bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                No hay alertas operativas en esta categoría.
              </div>
            ) : (
              filteredAlerts.map((alt) => (
                <div
                  key={alt.id}
                  className={`p-4 rounded-xl border text-xs transition-all ${
                    alt.resolved
                      ? 'bg-white/70 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-70'
                      : 'bg-white dark:bg-slate-900 border-red-200 dark:border-red-900/60 shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          alt.resolved ? 'bg-emerald-500' : 'bg-red-500'
                        }`}
                      />
                      <strong className="text-slate-900 dark:text-white uppercase font-bold text-[11px]">
                        {String(alt.type || 'ALERTA_RUTA').replace(/_/g, ' ')}
                      </strong>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase ${
                        alt.resolved
                          ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {alt.resolved ? 'Resuelta' : alt.severity || 'media'}
                    </span>
                  </div>

                  <p className="text-slate-600 dark:text-slate-300 text-xs mt-2 leading-relaxed">
                    {alt.description || 'Incidencia operativa registrada en ruta.'}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      Agente:{' '}
                      <strong className="text-slate-800 dark:text-slate-100">
                        {alt.agentName || 'Ejecutivo en Ruta'}
                      </strong>
                    </span>
                    <span className="font-mono tabular-nums">
                      {!Number.isNaN(Date.parse(alt.timestamp || ''))
                        ? new Date(alt.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Hoy'}
                    </span>
                  </div>

                  {!alt.resolved && (
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onResolveAlert(alt.id)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>Marcar como Resuelta</span>
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 2: Alertas Anti-Fraude GPS (Supervisor+) */}
        {activeTab === 'fraude' && canSeeFraud && (
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Heurísticas GeoIntegrityGuard ({gpsFraudAlerts.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openGpsFraudDrawer();
                }}
                className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Abrir Consola Completa</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            {gpsFraudAlerts.length === 0 ? (
              <div className="text-center py-12 text-slate-500 dark:text-slate-400 text-xs bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                Sin anomalías de ubicación GPS registradas.
              </div>
            ) : (
              gpsFraudAlerts.slice(0, 15).map((fraud) => (
                <div
                  key={fraud.id}
                  className={`p-4 rounded-xl border text-xs ${
                    fraud.acknowledgedBySupervisor
                      ? 'bg-white/70 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-75'
                      : 'bg-white dark:bg-slate-900 border-red-200 dark:border-red-900/60 shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-red-700 dark:text-red-400 uppercase text-[11px]">
                      {fraud.anomalyCode.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {fraud.timestampLocal}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 mt-1.5 leading-relaxed">
                    {fraud.technicalReason}
                  </p>
                  <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">
                      Ejecutivo:{' '}
                      <strong className="text-slate-900 dark:text-white">
                        {fraud.executiveName}
                      </strong>
                    </span>
                    {fraud.acknowledgedBySupervisor ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Auditada
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => acknowledgeGpsFraudAlert(fraud.id)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-[11px] cursor-pointer"
                      >
                        Acusar Recibo
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: Bitácora Operativa Reciente */}
        {activeTab === 'bitacora' && (
          <div className="p-4 space-y-2.5">
            {auditLogs.slice(0, 20).map((entry) => (
              <div
                key={entry.id}
                className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {entry.eventType.replace(/_/g, ' ')}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {entry.timestampLocal}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {entry.detail}
                </p>
                <div className="text-[11px] text-slate-400">
                  {entry.nombreUsuario} · {entry.rol}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </SlideOverDrawer>
  );
};
