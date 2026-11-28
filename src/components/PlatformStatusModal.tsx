/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal "Estado de Plataforma" de GEO LATINA (Industrial Latina S.A.).
 * Presenta en formato limpio, estructurado y ejecutivo la salud real en vivo de:
 * 1. ERP LatinaSoft / LatinaWebApi y latencia de enlace
 * 2. Google Maps Platform (verificación en tiempo real de las 4 APIs)
 * 3. Telemetría Satelital y Flota Activa (en línea, señal GPS, batería)
 * 4. Sesión Activa, Bitácora Inborrable y Canal WhatsApp
 * Con acceso directo a Configuración Avanzada TIC y Bitácora.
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
  X,
  XCircle,
} from 'lucide-react';
import { PlatformStatusSummaryData } from '../services/platformAndAlertsEngine';
import {
  GmpPlatformHealthSummary,
  runGoogleMapsPlatformHealthCheck,
} from '../utils/googleMapsRouting';
import { ProfilePermissionsSet } from '../services/rolePermissionsEngine';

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
        message: `Servicio ${name} no disponible temporalmente; el resto de módulos opera con normalidad.`,
      });
      setGmpHealth({
        checkedAt: new Date().toISOString(),
        hasKey: Boolean(data?.hasGoogleMapsKeyConfigured),
        mapsJs: fallbackCheck('Maps JavaScript API'),
        routes: fallbackCheck('Routes API v2'),
        roads: fallbackCheck('Roads API'),
        geocoding: fallbackCheck('Geocoding API'),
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
        { id: 'mapsJs', name: 'Maps JavaScript API', ...gmpHealth.mapsJs },
        { id: 'routes', name: 'Routes API v2 (Trazado Vial)', ...gmpHealth.routes },
        { id: 'roads', name: 'Roads API (Snap to Roads)', ...gmpHealth.roads },
        { id: 'geocoding', name: 'Geocoding API (Ecuador)', ...gmpHealth.geocoding },
      ]
    : [];

  const activeGmpCount = gmpApiRows.filter((r) => r.ok).length;

  const overallBadgeStyle =
    data.overallStatus === 'OPERATIVO'
      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
      : data.overallStatus === 'ADVERTENCIA'
      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
      : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';

  const checkedDateMs = Date.parse(data?.checkedAtIso || '');
  const checkedTime = !Number.isNaN(checkedDateMs)
    ? new Date(checkedDateMs).toLocaleString('es-EC', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Ahora';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="platform-status-modal-title"
      data-testid="platform-status-modal"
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
                id="platform-status-modal-title"
                className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight"
              >
                Estado de Plataforma — GEO LATINA
              </h2>
              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${overallBadgeStyle}`}>
                {data.overallLabel}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {data.overallSubtitle} · Verificado: {checkedTime}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={runLiveGmpCheck}
              disabled={isCheckingGmp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingGmp ? 'animate-spin' : ''}`} />
              <span>Re-verificar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Estado de Plataforma"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Contenido */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* 1. 4 TARJETAS DE SALUD VITAL */}
          <section
            aria-label="Indicadores de salud de plataforma"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
          >
            {/* ERP LatinaSoft */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="font-semibold uppercase tracking-wide text-[10px]">
                  ERP LatinaSoft / WebApi
                </span>
                <Server className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <div
                  data-testid="platform-status-erp"
                  className={`text-lg font-extrabold ${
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
                    ? 'Contingencia'
                    : 'Sin enlace'}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 truncate" title={data.apiBaseUrl}>
                  {data.apiBaseUrl}
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-700/70 pt-1.5 truncate">
                Sucursal: {data.branchName}
              </div>
            </div>

            {/* Google Maps Platform (4 APIs) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="font-semibold uppercase tracking-wide text-[10px]">
                  Google Maps Platform
                </span>
                <MapPin className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div>
                <div
                  data-testid="platform-status-gmp"
                  className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums"
                >
                  {isCheckingGmp && !gmpHealth
                    ? 'Verificando...'
                    : gmpHealth
                    ? `${activeGmpCount}/4 APIs activas`
                    : 'Pendiente'}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  Trazado vial exacto (Región EC · ES)
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-700/70 pt-1.5">
                {gmpHealth && activeGmpCount < 4
                  ? activeGmpCount === 3 && !gmpHealth.roads.ok && gmpHealth.routes.ok
                    ? 'Trazado vial operativo (1 API opcional)'
                    : `${4 - activeGmpCount} servicio(s) requieren habilitación`
                  : 'Servicios geoespaciales verificados'}
              </div>
            </div>

            {/* Telemetría GPS de Flota */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="font-semibold uppercase tracking-wide text-[10px]">
                  Telemetría GPS Flota
                </span>
                <Radio className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div>
                <div
                  data-testid="platform-status-fleet"
                  className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums"
                >
                  {data.onlineAgents}/{data.totalAgents}{' '}
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    en línea
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                  Señal buena: {data.goodSignalAgents}/{data.totalAgents} · Bat. prom. {data.avgBatteryPercent}%
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-700/70 pt-1.5">
                GPS navegador: <strong className="text-slate-700 dark:text-slate-200">{data.browserGpsPermission}</strong>
              </div>
            </div>

            {/* Sesión y Auditoría */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="font-semibold uppercase tracking-wide text-[10px]">
                  Sesión y Bitácora
                </span>
                <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div>
                <div className="text-lg font-extrabold text-slate-900 dark:text-white truncate">
                  {data.activeUsername}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                  {data.activeRoleLabel}
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-700/70 pt-1.5 tabular-nums">
                Bitácora inmutable: <strong>{data.auditLogsCount}</strong> registro(s)
              </div>
            </div>
          </section>

          {/* 2. DIAGNÓSTICO EN VIVO DE LAS 4 APIS DE GOOGLE MAPS PLATFORM */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Diagnóstico en Vivo — Google Maps Platform (Ecuador)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Estado en tiempo real de los 4 servicios de cartografía, enrutamiento vial y geocodificación
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                {gmpHealth ? `${activeGmpCount} de 4 activas` : 'Consultando...'}
              </span>
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="platform-gmp-apis-grid">
              {gmpApiRows.length === 0 ? (
                <div className="col-span-full py-6 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
                  <Activity className="w-4 h-4 animate-pulse text-amber-500" />
                  <span>Verificando latencia y permisos de las 4 APIs de Google Maps Platform...</span>
                </div>
              ) : (
                gmpApiRows.map((api) => {
                  const isOptionalRoadsFallback =
                    api.id === 'roads' && !api.ok && Boolean(gmpHealth?.routes.ok);
                  const displayMessage = isOptionalRoadsFallback
                    ? 'Servicio opcional sin permiso en la clave actual; el trazado vial exacto opera normalmente vía Routes API v2.'
                    : api.message;
                  const displayBadge = api.ok
                    ? `ACTIVA · ${api.latencyMs}ms`
                    : isOptionalRoadsFallback
                    ? 'OPCIONAL'
                    : api.code;

                  return (
                    <div
                      key={api.id}
                      className={`rounded-xl border p-3 flex items-start justify-between gap-3 ${
                        api.ok
                          ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/60'
                          : isOptionalRoadsFallback
                          ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/60'
                          : 'bg-rose-50/60 dark:bg-rose-950/25 border-rose-200/80 dark:border-rose-900/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {api.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : isOptionalRoadsFallback ? (
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                          )}
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {api.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-snug">
                          {displayMessage}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 tabular-nums ${
                          api.ok
                            ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                            : isOptionalRoadsFallback
                            ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200'
                            : 'bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-200'
                        }`}
                      >
                        {displayBadge}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* 3. TABLA DE SERVICIOS CORPORATIVOS Y MÓDULOS */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Servicios Corporativos e Integraciones Activas
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Estado operativo de módulos ERP, auditoría, telemetría y mensajería de Industrial Latina
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900">
                    <th className="py-2.5 px-4 font-bold">Servicio / Módulo</th>
                    <th className="py-2.5 px-3 font-bold">Estado</th>
                    <th className="py-2.5 px-4 font-bold">Detalle Operativo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.services.map((srv) => (
                    <tr key={srv.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {srv.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate max-w-[340px]">
                          {srv.endpointOrDetail}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            srv.status === 'OPERATIVO'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : srv.status === 'ADVERTENCIA'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                              : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {srv.status === 'OPERATIVO' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                          <span>{srv.statusLabel}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {srv.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Footer */}
        <footer className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {activePermissions.accesoConexionesTicApi && (
              <button
                type="button"
                data-testid="platform-open-tic-config-btn"
                onClick={() => {
                  onClose();
                  onOpenTicConfig();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Configuración Avanzada TIC</span>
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
