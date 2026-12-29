/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Historial y descargas diarias de actividades en un diseño limpio y fácil de consultar.
 */

import React, { useState, useMemo } from 'react';
import {
  AuditFilterCriteria,
  filterAuditLogs,
  generateAuditLogsCsvContent,
} from '../services/geoAuditLogger';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { ModalShell } from './ui/OverlayPrimitives';
import {
  ClipboardList,
  Search,
  FileSpreadsheet,
  FileJson,
  FileText,
  CheckCircle2,
} from 'lucide-react';

interface AuditHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenNativePdfReport: () => void;
  executiveNames: string[];
}

const EVENT_LABELS: Record<string, string> = {
  INICIO_SESION: 'Inicio de sesión',
  VISITA_CLIENTE: 'Visita a cliente',
  PUNTO_GPS: 'Ubicación GPS',
  ALERTA_FRAUDE_GPS: 'Alerta GPS',
  EXPORTACION_REPORTE: 'Descarga de reporte',
  CONFIG_SISTEMA: 'Configuración',
};

export const AuditHistoryModal: React.FC<AuditHistoryModalProps> = ({
  isOpen,
  onClose,
  onOpenNativePdfReport,
  executiveNames,
}) => {
  const { auditLogs, recordAuditAction } = useGeoLatinaSystem();

  const [criteria, setCriteria] = useState<AuditFilterCriteria>({
    datePreset: 'TODOS',
    customStartDate: '',
    customEndDate: '',
    executiveFilter: 'TODOS',
    eventTypeFilter: 'TODOS',
    alertStateFilter: 'TODOS',
    searchQuery: '',
  });

  const [downloadBanner, setDownloadBanner] = useState<string | null>(null);

  const filteredLogs = useMemo(() => {
    return filterAuditLogs(auditLogs, criteria);
  }, [auditLogs, criteria]);

  if (!isOpen) return null;

  const handleDownloadCsv = () => {
    const csvContent = generateAuditLogsCsvContent(filteredLogs);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bitacora_geolatina_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    recordAuditAction({
      eventType: 'EXPORTACION_REPORTE',
      alertState: 'NORMAL',
      detail: `Descarga de historial en Excel/CSV (${filteredLogs.length} registros).`,
    });
    setDownloadBanner(`Archivo Excel (.csv) con ${filteredLogs.length} registros descargado.`);
    setTimeout(() => setDownloadBanner(null), 4000);
  };

  const handleDownloadJson = () => {
    const payload = {
      empresa: 'Industrial Latina S.A.',
      sistema: 'GEOLATINA - LatinaSoft',
      fechaExportacion: new Date().toISOString(),
      totalRegistros: filteredLogs.length,
      registros: filteredLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bitacora_geolatina_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    recordAuditAction({
      eventType: 'EXPORTACION_REPORTE',
      alertState: 'NORMAL',
      detail: `Descarga de respaldo JSON (${filteredLogs.length} registros).`,
    });
    setDownloadBanner(`Respaldo JSON con ${filteredLogs.length} registros descargado.`);
    setTimeout(() => setDownloadBanner(null), 4000);
  };

  const selectClass =
    'w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Historial de actividades"
      subtitle="Consulta y descarga los registros del equipo"
      maxWidthClass="max-w-4xl"
      testId="audit-history-modal"
      icon={<ClipboardList className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Mostrando {filteredLogs.length} registros
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {downloadBanner && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{downloadBanner}</span>
          </div>
        )}

        {/* Búsqueda y filtros */}
        <div className="space-y-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <div className="sm:col-span-2 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Buscar en historial"
                value={criteria.searchQuery}
                onChange={(e) => setCriteria({ ...criteria, searchQuery: e.target.value })}
                placeholder="Buscar por cliente, usuario o detalle..."
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <select
              aria-label="Periodo"
              value={criteria.datePreset}
              onChange={(e) =>
                setCriteria({
                  ...criteria,
                  datePreset: e.target.value as AuditFilterCriteria['datePreset'],
                })
              }
              className={selectClass}
            >
              <option value="TODOS">Todo el historial</option>
              <option value="HOY">Hoy</option>
              <option value="AYER">Ayer</option>
              <option value="SEMANA">Últimos 7 días</option>
              <option value="MES">Últimos 30 días</option>
              <option value="PERSONALIZADO">Fechas personalizadas</option>
            </select>

            <select
              aria-label="Ejecutivo"
              value={criteria.executiveFilter}
              onChange={(e) => setCriteria({ ...criteria, executiveFilter: e.target.value })}
              className={selectClass}
            >
              <option value="TODOS">Todos los usuarios</option>
              {executiveNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <select
              aria-label="Estado"
              value={criteria.alertStateFilter}
              onChange={(e) => setCriteria({ ...criteria, alertStateFilter: e.target.value })}
              className={selectClass}
            >
              <option value="TODOS">Todos los estados</option>
              <option value="NORMAL">Normal</option>
              <option value="ADVERTENCIA">Advertencia</option>
              <option value="CRITICA">Crítica</option>
            </select>
          </div>

          {criteria.datePreset === 'PERSONALIZADO' && (
            <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                <span>Desde:</span>
                <input
                  type="date"
                  value={criteria.customStartDate || ''}
                  onChange={(e) => setCriteria({ ...criteria, customStartDate: e.target.value })}
                  className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                />
              </label>
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                <span>Hasta:</span>
                <input
                  type="date"
                  value={criteria.customEndDate || ''}
                  onChange={(e) => setCriteria({ ...criteria, customEndDate: e.target.value })}
                  className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                />
              </label>
            </div>
          )}

          {/* Tipo y descargas */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <select
              aria-label="Tipo de actividad"
              value={criteria.eventTypeFilter}
              onChange={(e) => setCriteria({ ...criteria, eventTypeFilter: e.target.value })}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value="TODOS">Todas las actividades</option>
              <option value="INICIO_SESION">Inicios de sesión</option>
              <option value="VISITA_CLIENTE">Visitas a clientes</option>
              <option value="PUNTO_GPS">Ubicaciones GPS</option>
              <option value="ALERTA_FRAUDE_GPS">Alertas GPS</option>
              <option value="EXPORTACION_REPORTE">Descargas de reportes</option>
              <option value="CONFIG_SISTEMA">Cambios de configuración</option>
            </select>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel (.csv)</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadJson}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>

              <button
                type="button"
                onClick={onOpenNativePdfReport}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Informe PDF</span>
              </button>
            </div>
          </div>
        </div>

        {/* Lista de registros */}
        {filteredLogs.length === 0 ? (
          <div className="text-center py-12 text-slate-500 dark:text-slate-400 text-sm">
            No se encontraron registros con estos filtros.
          </div>
        ) : (
          <>
            {/* Vista móvil */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLogs.map((entry) => (
                <div key={`card-${entry.id}`} className="py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-white">
                      {entry.nombreUsuario}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {entry.timestampLocal}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {EVENT_LABELS[entry.eventType] || entry.eventType}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span
                      className={
                        entry.alertState === 'CRITICA'
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : entry.alertState === 'ADVERTENCIA'
                          ? 'text-amber-600 dark:text-amber-400 font-medium'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }
                    >
                      {entry.alertState === 'CRITICA'
                        ? 'Crítica'
                        : entry.alertState === 'ADVERTENCIA'
                        ? 'Advertencia'
                        : 'Normal'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {entry.detail}
                  </p>
                </div>
              ))}
            </div>

            {/* Vista escritorio */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3 font-medium whitespace-nowrap">Fecha y hora</th>
                    <th className="py-2.5 px-2 font-medium whitespace-nowrap">Usuario</th>
                    <th className="py-2.5 px-2 font-medium whitespace-nowrap">Actividad</th>
                    <th className="py-2.5 pl-2 font-medium">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filteredLogs.map((entry) => (
                    <tr
                      key={entry.id}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                        entry.alertState === 'CRITICA' ? 'bg-red-50/40 dark:bg-red-950/20' : ''
                      }`}
                    >
                      <td className="py-3 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {entry.timestampLocal}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {entry.nombreUsuario}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {entry.rol}
                        </div>
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {EVENT_LABELS[entry.eventType] || entry.eventType}
                        </div>
                        <span
                          className={`text-[11px] ${
                            entry.alertState === 'CRITICA'
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : entry.alertState === 'ADVERTENCIA'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {entry.alertState === 'CRITICA'
                            ? 'Crítica'
                            : entry.alertState === 'ADVERTENCIA'
                            ? 'Advertencia'
                            : 'Normal'}
                        </span>
                      </td>
                      <td className="py-3 pl-2 text-slate-700 dark:text-slate-300 leading-relaxed">
                        {entry.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
};
