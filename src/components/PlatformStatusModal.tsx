/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal "Estado de Plataforma" de GEO LATINA (Industrial Latina S.A.).
 * Vista amigable y clara de la salud del ERP, Google Maps, flota GPS y sesión activa.
 */

import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  History,
  MapPin,
  Radio,
  RefreshCw,
  Server,
  Settings,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { PlatformStatusSummaryData } from '../services/platformAndAlertsEngine';
import {
  GmpPlatformHealthSummary,
  runGoogleMapsPlatformHealthCheck,
} from '../utils/googleMapsRouting';
import { ProfilePermissionsSet } from '../services/rolePermissionsEngine';
import { ModalShell, ModalDisclosure } from './ui/OverlayPrimitives';

interface PlatformStatusModalProps {
  isOpen: boolean;
  data: PlatformStatusSummaryData;
  activePermissions: ProfilePermissionsSet;
  onClose: () => void;
  onOpenTicConfig: () => void;
  onOpenAuditHistory: () => void;
}

export const PlatformStatusModal: React.FC<PlatformStatusModalProps> = ({
  isOpen,
  data,
  activePermissions,
  onClose,
  onOpenTicConfig,
  onOpenAuditHistory,
}) => {
  const [gmpHealth, setGmpHealth] = useState<GmpPlatformHealthSummary | null>(null);
  const [isCheckingGmp, setIsCheckingGmp] = useState(false);

  const runLiveGmpCheck = async () => {
    setIsCheckingGmp(true);
    try {
      const res = await runGoogleMapsPlatformHealthCheck();
      setGmpHealth(res);
    } catch {
      const fallbackCheck = (name: string) => ({
        ok: false,
        code: 'OFFLINE_FALLBACK',
        latencyMs: 0,
        message: `${name} no disponible temporalmente; el resto de módulos funciona normalmente.`,
      });
      setGmpHealth({
        checkedAt: new Date().toISOString(),
        hasKey: Boolean(data?.hasGoogleMapsKeyConfigured),
        mapsJs: fallbackCheck('Mapas'),
        routes: fallbackCheck('Rutas'),
        roads: fallbackCheck('Ajuste vial'),
        geocoding: fallbackCheck('Direcciones'),
      });
    } finally {
      setIsCheckingGmp(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      runLiveGmpCheck();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const gmpApiRows = gmpHealth
    ? [
        { id: 'mapsJs', name: 'Mapa interactivo (Maps JS)', ...gmpHealth.mapsJs },
        { id: 'routes', name: 'Trazado de rutas (Routes)', ...gmpHealth.routes },
        { id: 'roads', name: 'Ajuste vial (Roads)', ...gmpHealth.roads },
        { id: 'geocoding', name: 'Direcciones exactas (Geocoding)', ...gmpHealth.geocoding },
      ]
    : [];

  const activeGmpCount = gmpApiRows.filter((r) => r.ok).length;

  const checkedDateMs = Date.parse(data?.checkedAtIso || '');
  const checkedTime = !Number.isNaN(checkedDateMs)
    ? new Date(checkedDateMs).toLocaleString('es-EC', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Ahora';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Estado de la plataforma"
      subtitle={`${data.overallLabel} · Actualizado ${checkedTime}`}
      maxWidthClass="max-w-3xl"
      testId="platform-status-modal"
      icon={
        <Activity
          className={`w-5 h-5 ${
            data.overallStatus === 'OPERATIVO'
              ? 'text-emerald-600 dark:text-emerald-400'
              : data.overallStatus === 'ADVERTENCIA'
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        />
      }
      headerActions={
        <button
          type="button"
          onClick={runLiveGmpCheck}
          disabled={isCheckingGmp}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isCheckingGmp ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Actualizar</span>
        </button>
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
      <div className="space-y-6">
        {/* Resumen en 4 bloques simples */}
        <section
          aria-label="Resumen de estado"
          className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-slate-100 dark:border-slate-800"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Server className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>ERP LatinaSoft</span>
            </div>
            <div
              data-testid="platform-status-erp"
              className={`text-lg font-bold ${
                data.apiSemaphore === 'CONNECTED'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : data.apiSemaphore === 'CONTINGENCY'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {data.apiSemaphore === 'CONNECTED'
                ? 'Conectado'
                : data.apiSemaphore === 'CONTINGENCY'
                ? 'Respaldo local'
                : 'Sin enlace'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {data.branchName}
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Google Maps</span>
            </div>
            <div
              data-testid="platform-status-gmp"
              className="text-lg font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {isCheckingGmp && !gmpHealth
                ? 'Verificando...'
                : gmpHealth
                ? `${activeGmpCount}/4 servicios`
                : 'Pendiente'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {gmpHealth && activeGmpCount >= 3 ? 'Operativo' : 'Revisar permisos'}
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Radio className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Equipo en campo</span>
            </div>
            <div
              data-testid="platform-status-fleet"
              className="text-lg font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {data.onlineAgents}/{data.totalAgents}{' '}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                en línea
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Batería prom. {data.avgBatteryPercent}%
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Sesión activa</span>
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-white truncate">
              {data.activeUsername}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {data.activeRoleLabel}
            </p>
          </div>
        </section>

        {/* Estado de servicios de mapas */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Servicios de Google Maps
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {gmpHealth ? `${activeGmpCount} de 4 activos` : 'Consultando...'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" data-testid="platform-gmp-apis-grid">
            {gmpApiRows.length === 0 ? (
              <div className="col-span-full py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                Verificando servicios de mapas...
              </div>
            ) : (
              gmpApiRows.map((api) => {
                const isOptionalRoadsFallback =
                  api.id === 'roads' && !api.ok && Boolean(gmpHealth?.routes.ok);
                const statusText = api.ok
                  ? `Activo · ${api.latencyMs} ms`
                  : isOptionalRoadsFallback
                  ? 'Opcional'
                  : 'Sin acceso';

                return (
                  <div
                    key={api.id}
                    className="rounded-xl bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {api.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : isOptionalRoadsFallback ? (
                        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                      )}
                      <span className="text-xs font-medium text-slate-900 dark:text-white truncate">
                        {api.name}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-medium shrink-0 tabular-nums ${
                        api.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : isOptionalRoadsFallback
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Detalle técnico colapsable de integraciones */}
        <ModalDisclosure label={`Ver detalle de integraciones y servidores (${data.services.length})`}>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {data.services.map((srv) => (
              <div key={srv.id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-white">{srv.name}</p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">{srv.notes}</p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                    {srv.endpointOrDetail}
                  </p>
                </div>
                <span
                  className={`text-xs font-medium shrink-0 ${
                    srv.status === 'OPERATIVO'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : srv.status === 'ADVERTENCIA'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {srv.statusLabel}
                </span>
              </div>
            ))}
          </div>
        </ModalDisclosure>
      </div>
    </ModalShell>
  );
};
