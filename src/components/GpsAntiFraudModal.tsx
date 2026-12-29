/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Alertas de ubicación GPS y panel de revisión para Supervisores y Gerencia.
 */

import React from 'react';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { ModalShell } from './ui/OverlayPrimitives';
import {
  ShieldAlert,
  MapPin,
  CheckCircle2,
  FileText,
} from 'lucide-react';

interface GpsAntiFraudModalProps {
  onFocusExecutiveOnMap: (executiveId: string, lat: number, lng: number) => void;
  onOpenFraudPdfReport: () => void;
}

export const GpsAntiFraudModal: React.FC<GpsAntiFraudModalProps> = ({
  onFocusExecutiveOnMap,
  onOpenFraudPdfReport,
}) => {
  const {
    user,
    activePermissions,
    gpsFraudAlerts,
    urgentFraudPopup,
    dismissUrgentFraudPopup,
    acknowledgeGpsFraudAlert,
    isGpsFraudDrawerOpen,
    closeGpsFraudDrawer,
  } = useGeoLatinaSystem();

  if (!user || !activePermissions.verAlertasGpsAntifraude) {
    return null;
  }

  return (
    <>
      {/* 1. Aviso urgente de alteración GPS */}
      <ModalShell
        isOpen={Boolean(urgentFraudPopup)}
        onClose={dismissUrgentFraudPopup}
        title="Alerta de ubicación GPS"
        subtitle={
          urgentFraudPopup
            ? `${urgentFraudPopup.executiveName} · ${urgentFraudPopup.timestampLocal}`
            : ''
        }
        maxWidthClass="max-w-lg"
        zIndexClass="z-[60]"
        icon={<ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400" />}
        footer={
          urgentFraudPopup ? (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  acknowledgeGpsFraudAlert(urgentFraudPopup.id);
                  dismissUrgentFraudPopup();
                }}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Marcar revisada
              </button>
              <button
                type="button"
                onClick={() => {
                  onFocusExecutiveOnMap(
                    urgentFraudPopup.executiveId,
                    urgentFraudPopup.lat,
                    urgentFraudPopup.lng
                  );
                  dismissUrgentFraudPopup();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-sm flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <MapPin className="w-4 h-4" />
                <span>Ver en el mapa</span>
              </button>
            </div>
          ) : undefined
        }
      >
        {urgentFraudPopup && (
          <div className="space-y-4">
            <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 p-4 space-y-1.5">
              <p className="text-sm font-semibold text-red-800 dark:text-red-300">
                {urgentFraudPopup.heuristicTitle}
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                {urgentFraudPopup.technicalReason}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-400">
              <div>
                <span className="block text-slate-500">Coordenadas</span>
                <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                  {urgentFraudPopup.lat.toFixed(5)}, {urgentFraudPopup.lng.toFixed(5)}
                </span>
              </div>
              <div>
                <span className="block text-slate-500">Precisión reportada</span>
                <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                  ±{urgentFraudPopup.reportedAccuracyMeters} m
                </span>
              </div>
            </div>
          </div>
        )}
      </ModalShell>

      {/* 2. Panel de revisión de alertas GPS */}
      <ModalShell
        isOpen={isGpsFraudDrawerOpen}
        onClose={closeGpsFraudDrawer}
        title="Alertas de ubicación GPS"
        subtitle="Revisión de anomalías detectadas en ruta"
        maxWidthClass="max-w-3xl"
        icon={<ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400" />}
        headerActions={
          <button
            type="button"
            onClick={() => {
              closeGpsFraudDrawer();
              onOpenFraudPdfReport();
            }}
            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Informe PDF</span>
          </button>
        }
        footer={
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {gpsFraudAlerts.length} alertas registradas
            </span>
            <button
              type="button"
              onClick={closeGpsFraudDrawer}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Lista de alertas */}
          {gpsFraudAlerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center space-y-1.5">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                Sin anomalías de ubicación GPS registradas
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                El monitoreo en tiempo real notificará aquí automáticamente si detecta alteraciones de ubicación en ruta.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {gpsFraudAlerts.map((item) => (
                <div key={item.id} className="py-4 first:pt-0 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {item.executiveName} ·{' '}
                        <span className="text-red-600 dark:text-red-400">{item.heuristicTitle}</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        {item.timestampLocal} · {item.lat.toFixed(4)}, {item.lng.toFixed(4)} (±
                        {item.reportedAccuracyMeters} m)
                      </p>
                    </div>

                    {item.acknowledgedBySupervisor ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Revisada</span>
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                        Pendiente
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {item.technicalReason}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onFocusExecutiveOnMap(item.executiveId, item.lat, item.lng);
                        closeGpsFraudDrawer();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-red-500" />
                      <span>Ver en mapa</span>
                    </button>

                    {!item.acknowledgedBySupervisor && (
                      <button
                        type="button"
                        onClick={() => acknowledgeGpsFraudAlert(item.id)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors cursor-pointer"
                      >
                        Marcar revisada
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </ModalShell>
    </>
  );
};
