/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal Exclusivo para Super Admin (`XBRIONES` / Nivel 4):
 * Descarga de Base de Coordenadas GPS verificadas (7 decimales, Excel/CSV 13 columnas).
 * 100% oculto e inaccesible para cualquier otro usuario o rol.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { ModalShell } from './ui/OverlayPrimitives';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  COORDINATES_EXPORT_CSV_HEADERS,
  CoordinatesExportRow,
  canDownloadCoordinatesBase,
  downloadCoordinatesBaseCsv,
  fetchCoordinatesBaseForExport,
} from '../services/coordinatesExportService';
import { getEcuadorTodayDateString } from '../utils/ecuadorTime';
import { resolveHierarchyLevelAndProfile } from '../services/commercialHierarchyEngine';

function getStartOfMonthEcuador(todayYmd: string): string {
  const clean = String(todayYmd || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return `${clean.slice(0, 8)}01`;
  }
  return todayYmd;
}

export const CoordinatesBaseExportModal: React.FC = () => {
  const {
    realUser,
    config,
    canExportCoordinatesBase,
    isCoordinatesExportModalOpen,
    closeCoordinatesExportModal,
    ensureAdminAuthToken,
  } = useGeoLatinaSystem();

  const todayYmd = getEcuadorTodayDateString();
  const [fechaInicio, setFechaInicio] = useState<string>(() => getStartOfMonthEcuador(todayYmd));
  const [fechaFin, setFechaFin] = useState<string>(todayYmd);
  const [soloUltimaPorCliente, setSoloUltimaPorCliente] = useState<boolean>(true);
  const [rows, setRows] = useState<CoordinatesExportRow[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadedNotice, setDownloadedNotice] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);

  const isStrictlyAuthorized =
    canExportCoordinatesBase &&
    canDownloadCoordinatesBase(
      realUser
        ? {
            usuario: realUser.usuario,
            rol: realUser.rol,
            hierarchyLevel:
              realUser.hierarchyLevel ??
              resolveHierarchyLevelAndProfile(realUser.rol, realUser.usuario).level,
          }
        : null
    );

  const loadCoordinatesPreview = useCallback(async () => {
    if (!isStrictlyAuthorized || !realUser) return;
    setLoading(true);
    setError(null);
    setDownloadedNotice(null);
    try {
      const level =
        realUser.hierarchyLevel ??
        resolveHierarchyLevelAndProfile(realUser.rol, realUser.usuario).level;
      const signedAdminToken = await ensureAdminAuthToken();
      if (!signedAdminToken) {
        setError('No se pudo verificar la sesión firmada de Super Administrador (XBRIONES).');
        setRows([]);
        return;
      }
      const res = await fetchCoordinatesBaseForExport({
        apiBaseUrl: config.baseUrl,
        apiKey: config.apiKey,
        usuario: realUser.usuario,
        nivel: Math.max(4, level),
        fechaInicio,
        fechaFin,
        soloUltimaPorCliente,
        adminAuthToken: signedAdminToken,
      });
      if (!res.ok) {
        setError(res.error || 'No se pudo consultar la base de coordenadas GPS.');
        setRows([]);
      } else {
        setRows(res.rows);
        setSourceLabel(res.source || 'LATINA_WEB_API');
      }
    } finally {
      setLoading(false);
    }
  }, [
    isStrictlyAuthorized,
    realUser,
    config.baseUrl,
    config.apiKey,
    fechaInicio,
    fechaFin,
    soloUltimaPorCliente,
    ensureAdminAuthToken,
  ]);

  useEffect(() => {
    if (isCoordinatesExportModalOpen && isStrictlyAuthorized) {
      void loadCoordinatesPreview();
    }
  }, [isCoordinatesExportModalOpen, isStrictlyAuthorized, loadCoordinatesPreview]);

  if (!isStrictlyAuthorized || !isCoordinatesExportModalOpen) {
    return null;
  }

  const handleDownloadCsv = () => {
    downloadCoordinatesBaseCsv(rows, fechaInicio, fechaFin, soloUltimaPorCliente);
    setDownloadedNotice(
      `Archivo Excel/CSV descargado (${rows.length} ${rows.length === 1 ? 'registro' : 'registros'}, 13 columnas, coordenadas a 7 decimales).`
    );
  };

  return (
    <ModalShell
      isOpen={isCoordinatesExportModalOpen}
      onClose={closeCoordinatesExportModal}
      title="Base de Coordenadas GPS Verificadas"
      subtitle="Exportación exclusiva Super Admin (XBRIONES) · Coordenadas a 7 decimales compatibles con Excel"
      maxWidthClass="max-w-4xl"
      testId="coordinates-export-modal"
      icon={<Database className="w-5 h-5 text-amber-500" />}
      headerActions={
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
          <ShieldCheck className="w-3.5 h-3.5" />
          Exclusivo XBRIONES
        </span>
      }
    >
      <div className="space-y-4">
        {/* Filtros de rango de fechas y modalidad de exportación */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-900/70 p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-amber-500" />
                Fecha Inicio (Ecuador)
              </span>
              <input
                type="date"
                data-testid="coords-export-start-date"
                value={fechaInicio}
                max={fechaFin || todayYmd}
                onChange={(e) => setFechaInicio(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-amber-500" />
                Fecha Fin (Ecuador)
              </span>
              <input
                type="date"
                data-testid="coords-export-end-date"
                value={fechaFin}
                min={fechaInicio}
                max={todayYmd}
                onChange={(e) => setFechaFin(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </label>
          </div>

          {/* Selector de modalidad */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              data-testid="coords-export-mode-latest"
              onClick={() => setSoloUltimaPorCliente(true)}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                soloUltimaPorCliente
                  ? 'bg-slate-900 dark:bg-amber-500/20 border-slate-900 dark:border-amber-400 text-white dark:text-amber-100 shadow-xs'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <MapPin className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Última coordenada verificada por cliente</span>
              </div>
              <p
                className={`mt-1 text-[11px] ${
                  soloUltimaPorCliente
                    ? 'text-slate-300 dark:text-amber-200/80'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Un registro depurado por cada cliente con su coordenada GPS más reciente.
              </p>
            </button>

            <button
              type="button"
              data-testid="coords-export-mode-history"
              onClick={() => setSoloUltimaPorCliente(false)}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                !soloUltimaPorCliente
                  ? 'bg-slate-900 dark:bg-amber-500/20 border-slate-900 dark:border-amber-400 text-white dark:text-amber-100 shadow-xs'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <FileSpreadsheet className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Historial completo de coordenadas por visita</span>
              </div>
              <p
                className={`mt-1 text-[11px] ${
                  !soloUltimaPorCliente
                    ? 'text-slate-300 dark:text-amber-200/80'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Incluye todas las visitas georreferenciadas realizadas en el rango seleccionado.
              </p>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-[11px] text-slate-600 dark:text-slate-300">
              Columnas ({COORDINATES_EXPORT_CSV_HEADERS.length}):{' '}
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                CodigoCliente, NombreCliente, DireccionCliente, Latitud, Longitud, PrecisionMetros,
                Usuario, NombreVendedor, Zona, TipoVisita, Resultado, GestionRealizada, FechaRegistro
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadCoordinatesPreview()}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar consulta</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {downloadedNotice && (
          <div className="rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 p-3 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{downloadedNotice}</span>
          </div>
        )}

        {/* Vista previa de resultados */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <span>Registros listos para descarga:</span>
              <span
                data-testid="coords-export-count"
                className="px-2 py-0.5 rounded-md bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-mono text-xs tabular-nums"
              >
                {rows.length}
              </span>
              {sourceLabel && (
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  ({sourceLabel === 'LATINA_WEB_API' ? 'LatinaWebApi' : 'Respaldo local'})
                </span>
              )}
            </div>
            <button
              type="button"
              data-testid="coords-export-download-btn"
              onClick={handleDownloadCsv}
              disabled={loading || rows.length === 0}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-slate-950 disabled:text-slate-500 font-bold text-xs flex items-center gap-2 shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Descargar Base de Coordenadas (Excel / CSV)</span>
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
              <span>Consultando coordenadas GPS verificadas...</span>
            </div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No se encontraron visitas georreferenciadas en el rango seleccionado ({fechaInicio} a{' '}
              {fechaFin}).
            </div>
          ) : (
            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="bg-slate-50 dark:bg-slate-950/90 sticky top-0 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-2.5 py-2 font-bold">Cód.</th>
                    <th className="px-2.5 py-2 font-bold">Cliente</th>
                    <th className="px-2.5 py-2 font-bold">Latitud (7d)</th>
                    <th className="px-2.5 py-2 font-bold">Longitud (7d)</th>
                    <th className="px-2.5 py-2 font-bold">Prec.</th>
                    <th className="px-2.5 py-2 font-bold">Usuario</th>
                    <th className="px-2.5 py-2 font-bold">Gestión</th>
                    <th className="px-2.5 py-2 font-bold">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {rows.slice(0, 50).map((r, idx) => (
                    <tr
                      key={`${r.codigoCliente}-${r.fechaRegistro}-${idx}`}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-2.5 py-1.5 font-mono text-slate-600 dark:text-slate-300">
                        {r.codigoCliente || '—'}
                      </td>
                      <td className="px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white max-w-[180px] truncate">
                        {r.nombreCliente}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {r.latitud.toFixed(7)}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {r.longitud.toFixed(7)}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-500 dark:text-slate-400">
                        {r.precisionMetros !== null ? `${r.precisionMetros}m` : '—'}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-700 dark:text-slate-200">
                        {r.usuario}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 max-w-[160px] truncate">
                        {r.tipoVisita} · {r.resultado}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {r.fechaRegistro.replace('T', ' ').slice(0, 16)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > 50 && (
                <div className="px-3 py-1.5 text-[10px] text-center text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800">
                  Mostrando los primeros 50 registros. La descarga Excel/CSV incluye los {rows.length}{' '}
                  registros completos.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
};
