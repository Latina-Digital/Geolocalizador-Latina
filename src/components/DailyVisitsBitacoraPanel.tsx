import React, { useMemo } from 'react';
import {
  Download,
  MapPin,
  Clock,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  Plus,
  Camera,
} from 'lucide-react';
import {
  PersistedVisitRecord,
  generateVisitsCsvContent,
} from '../services/visitPersistenceService';
import {
  formatEcuadorTimeHHMM,
  parseTimestampAsEcuadorMs,
} from '../utils/ecuadorTime';

interface DailyVisitsBitacoraPanelProps {
  visits: PersistedVisitRecord[];
  selectedDate: string;
  scopeLabel?: string;
  isLoading?: boolean;
  offlinePendingCount?: number;
  isFlushingOfflineQueue?: boolean;
  onFlushOfflineQueue?: () => void;
  onRefresh?: () => void;
  onOpenRegisterVisit?: () => void;
  onFocusVisit?: (visit: PersistedVisitRecord) => void;
}

export const DailyVisitsBitacoraPanel: React.FC<DailyVisitsBitacoraPanelProps> = ({
  visits,
  selectedDate,
  scopeLabel,
  isLoading = false,
  offlinePendingCount = 0,
  isFlushingOfflineQueue = false,
  onFlushOfflineQueue,
  onRefresh,
  onOpenRegisterVisit,
  onFocusVisit,
}) => {
  const sortedVisits = useMemo(
    () =>
      [...(visits || [])].sort(
        (a, b) => parseTimestampAsEcuadorMs(a.fechaCheckIn) - parseTimestampAsEcuadorMs(b.fechaCheckIn)
      ),
    [visits]
  );

  const handleExportCsv = () => {
    const csv = generateVisitsCsvContent(sortedVisits);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `geolatina-bitacora-visitas-${selectedDate || 'hoy'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const formatTimeShort = (iso: string) => {
    return formatEcuadorTimeHHMM(iso);
  };

  return (
    <div
      data-testid="daily-visits-bitacora"
      className="w-full max-w-full min-w-0 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 overflow-hidden"
    >
      <div className="px-3 py-2.5 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">Bitácora de Visitas del Día</span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-mono text-[10px] shrink-0">
              {sortedVisits.length}
            </span>
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {selectedDate}
            {scopeLabel ? ` · ${scopeLabel}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {offlinePendingCount > 0 && onFlushOfflineQueue && (
            <button
              type="button"
              data-testid="bitacora-sync-pending-btn"
              onClick={onFlushOfflineQueue}
              disabled={isFlushingOfflineQueue}
              className="geo-btn-compact px-2 py-1 min-h-[32px] rounded-lg bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/70 dark:hover:bg-amber-900/70 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 shrink-0 ${isFlushingOfflineQueue ? 'animate-spin' : ''}`}
              />
              <span>Pendientes ({offlinePendingCount})</span>
            </button>
          )}

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="geo-btn-compact p-1.5 min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
              title="Actualizar bitácora desde LatinaWebApi"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          )}

          <button
            type="button"
            data-testid="bitacora-export-csv-btn"
            onClick={handleExportCsv}
            disabled={sortedVisits.length === 0}
            className="geo-btn-compact px-2.5 py-1 min-h-[32px] rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 disabled:opacity-40 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
            title="Exportar Bitácora de Visitas a CSV / Excel"
          >
            <Download className="w-3 h-3 shrink-0" />
            <span>CSV / Excel</span>
          </button>

          {onOpenRegisterVisit && (
            <button
              type="button"
              onClick={onOpenRegisterVisit}
              className="geo-btn-compact px-2.5 py-1 min-h-[32px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3 shrink-0" />
              <span>Visita</span>
            </button>
          )}
        </div>
      </div>

      {sortedVisits.length === 0 ? (
        <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
          {isLoading
            ? 'Consultando visitas registradas en base de datos...'
            : 'Sin visitas registradas para la fecha y filtro seleccionados.'}
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
          {sortedVisits.map((visit, idx) => (
            <div
              key={visit.id}
              data-testid={`bitacora-visit-row-${idx + 1}`}
              onClick={() => onFocusVisit?.(visit)}
              className={`p-3 flex items-start gap-2.5 transition-colors ${
                onFocusVisit ? 'hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer' : ''
              }`}
            >
              <span className="w-6 h-6 rounded-full bg-emerald-600 text-white font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                {idx + 1}
              </span>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {visit.nombreCliente}
                  </p>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3" />
                    {formatTimeShort(visit.fechaCheckIn)} · {visit.duracionMinutos}m
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold">
                    {visit.tipoVisita}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 font-semibold">
                    {visit.resultado}
                  </span>
                  {visit.distanciaMetros !== null && (
                    <span
                      className={`px-1.5 py-0.5 rounded font-semibold ${
                        visit.dentroGeocerca
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {visit.distanciaMetros}m ·{' '}
                      {visit.dentroGeocerca ? 'En punto' : 'Fuera rango'}
                    </span>
                  )}
                  {visit.syncStatus === 'PENDING_SYNC' ? (
                    <span
                      data-testid="bitacora-pending-sync-badge"
                      className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 font-semibold inline-flex items-center gap-1"
                    >
                      <CloudOff className="w-2.5 h-2.5" />
                      Guardado local · Pendiente de sincronizar
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      Sincronizado
                    </span>
                  )}
                </div>

                {visit.observaciones && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                    {visit.observaciones}
                  </p>
                )}

                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span className="truncate">
                    {visit.nombreCompleto} ({visit.usuario})
                    {visit.zona ? ` · ${visit.zona}` : ''}
                  </span>
                  {visit.fotoBase64 && (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium shrink-0">
                      <Camera className="w-3 h-3" />
                      Foto
                    </span>
                  )}
                </div>
              </div>

              {visit.fotoBase64 && (
                <img
                  src={visit.fotoBase64}
                  alt={visit.nombreCliente}
                  className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
