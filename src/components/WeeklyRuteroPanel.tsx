/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panel de Rutero Semanal (Lunes a Sábado), Adicionales en la misma semana
 * y Descarga de Hoja de Ruta por Usuario (PDF Corporativo + Excel/CSV)
 * — GEO LATINA / Industrial Latina S.A.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  MapPin,
  Maximize2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { ModalShell } from './ui/OverlayPrimitives';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  RUTERO_ESTADOS,
  RUTERO_GESTIONES_PLANIFICADAS,
  RuteroGestionPlanificada,
  RuteroItemEstado,
  WeeklyRuteroItem,
  actualizarGestionRutero,
  buildMondayToSaturdayDays,
  computeWeeklyRuteroSummary,
  consultarRuteroSemanal,
  downloadWeeklyRuteroCsv,
  downloadWeeklyRuteroPdf,
  formatRuteroCoordsLabel,
  formatWeekRangeLabel,
  getMondayOfWeekEcuador,
  guardarRuteroItem,
  shiftWeekMonday,
} from '../services/weeklyRuteroService';
import { getEcuadorTodayDateString } from '../utils/ecuadorTime';
import { resolveHierarchyLevelAndProfile } from '../services/commercialHierarchyEngine';
import type { ClientPortfolioRecord } from '../services/commercialIntelligenceEngine';

interface WeeklyRuteroPanelProps {
  clientPortfolio?: ClientPortfolioRecord[];
  onRegisterVisitFromRutero?: (item: WeeklyRuteroItem) => void;
  /** Permite forzar recarga externa cuando una visita vinculada al rutero se guarda */
  refreshSignal?: number;
}

const ESTADO_BADGE_STYLES: Record<RuteroItemEstado, string> = {
  PENDIENTE:
    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
  CUMPLIDA:
    'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-500/50',
  REPROGRAMADA:
    'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-500/50',
  NO_VISITADO:
    'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-500/50',
};

export const WeeklyRuteroPanel: React.FC<WeeklyRuteroPanelProps> = ({
  clientPortfolio = [],
  onRegisterVisitFromRutero,
  refreshSignal = 0,
}) => {
  const {
    user,
    realUser,
    isImpersonating,
    config,
    uiConfig,
    managedUsers,
    canExportCoordinatesBase,
    openCoordinatesExportModal,
  } = useGeoLatinaSystem();

  const activeSession = user || realUser;
  const sessionResolved = useMemo(
    () =>
      activeSession
        ? resolveHierarchyLevelAndProfile(activeSession.rol, activeSession.usuario)
        : { level: 1, profileId: 'EJECUTIVO_CAMPO' as const, roleDisplayLabel: 'Ejecutivo' },
    [activeSession]
  );

  const canManageOtherUsers =
    sessionResolved.level >= 2 ||
    (!isImpersonating &&
      String(activeSession?.usuario || '')
        .trim()
        .toUpperCase() === 'XBRIONES');

  // Lista 100% real de usuarios SYSPRO (CERO usuarios quemados)
  const realSysproUsersOptions = useMemo(() => {
    const map = new Map<string, { usuario: string; nombre: string; zona: string }>();
    if (activeSession?.usuario) {
      const uKey = activeSession.usuario.trim().toUpperCase();
      map.set(uKey, {
        usuario: uKey,
        nombre: activeSession.nombreCompleto || uKey,
        zona: activeSession.sucursal || 'Nacional',
      });
    }
    if (canManageOtherUsers) {
      for (const mu of managedUsers || []) {
        const uKey = String(mu.usuario || '')
          .trim()
          .toUpperCase();
        if (!uKey) continue;
        map.set(uKey, {
          usuario: uKey,
          nombre: mu.nombreCompleto || uKey,
          zona: mu.zona || 'Nacional',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [activeSession, canManageOtherUsers, managedUsers]);

  const todayYmd = getEcuadorTodayDateString();
  const [semanaInicio, setSemanaInicio] = useState<string>(() => getMondayOfWeekEcuador(todayYmd));
  const [selectedUserFilter, setSelectedUserFilter] = useState<string>(() =>
    String(activeSession?.usuario || '')
      .trim()
      .toUpperCase()
  );

  useEffect(() => {
    if (activeSession?.usuario) {
      setSelectedUserFilter(activeSession.usuario.trim().toUpperCase());
    }
  }, [activeSession?.usuario, isImpersonating]);

  const selectedUserMeta = useMemo(() => {
    return (
      realSysproUsersOptions.find((u) => u.usuario === selectedUserFilter) || {
        usuario: selectedUserFilter || activeSession?.usuario?.toUpperCase() || '',
        nombre: activeSession?.nombreCompleto || selectedUserFilter || '',
        zona: activeSession?.sucursal || '',
      }
    );
  }, [realSysproUsersOptions, selectedUserFilter, activeSession]);

  const weekDays = useMemo(
    () => buildMondayToSaturdayDays(semanaInicio, todayYmd),
    [semanaInicio, todayYmd]
  );

  const [items, setItems] = useState<WeeklyRuteroItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isFullscreenModalOpen, setIsFullscreenModalOpen] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);

  // Estado del formulario "Planificar Cliente" / "Agregar Adicional"
  const [isAddFormOpen, setIsAddFormOpen] = useState<boolean>(false);
  const [formIsAdicional, setFormIsAdicional] = useState<boolean>(false);
  const [formFechaDia, setFormFechaDia] = useState<string>(() =>
    weekDays.some((d) => d.fechaYmd === todayYmd) ? todayYmd : weekDays[0]?.fechaYmd || todayYmd
  );
  const [formClientSearch, setFormClientSearch] = useState<string>('');
  const [formCodigoCliente, setFormCodigoCliente] = useState<string>('');
  const [formNombreCliente, setFormNombreCliente] = useState<string>('');
  const [formDireccionCliente, setFormDireccionCliente] = useState<string>('');
  const [formLatCliente, setFormLatCliente] = useState<number | null>(null);
  const [formLngCliente, setFormLngCliente] = useState<number | null>(null);
  const [formOrdenVisita, setFormOrdenVisita] = useState<number>(1);
  const [formGestionPlanificada, setFormGestionPlanificada] =
    useState<RuteroGestionPlanificada>('Venta');
  const [formDetalleObjetivo, setFormDetalleObjetivo] = useState<string>('');
  const [formEstadoInicial, setFormEstadoInicial] = useState<RuteroItemEstado>('PENDIENTE');
  const [formGestionRealizadaInicial, setFormGestionRealizadaInicial] = useState<string>('');
  const [savingForm, setSavingForm] = useState<boolean>(false);

  // Estado de edición rápida "Especificar Gestión Realizada"
  const [editingGestionId, setEditingGestionId] = useState<string | null>(null);
  const [editEstado, setEditEstado] = useState<RuteroItemEstado>('CUMPLIDA');
  const [editGestionText, setEditGestionText] = useState<string>('');
  const [savingGestion, setSavingGestion] = useState<boolean>(false);

  const loadWeeklyRutero = useCallback(async () => {
    if (!activeSession?.usuario) return;
    setLoading(true);
    setError(null);
    try {
      const targetUser = selectedUserFilter || activeSession.usuario.trim().toUpperCase();
      const res = await consultarRuteroSemanal({
        apiBaseUrl: config.baseUrl,
        apiKey: config.apiKey,
        usuario: activeSession.usuario,
        nivel: sessionResolved.level,
        semanaInicio,
        usuarioFiltro: targetUser,
      });
      if (!res.ok) {
        setError(res.error || 'No se pudo cargar el rutero semanal.');
      } else {
        setItems(res.items);
      }
    } finally {
      setLoading(false);
    }
  }, [
    activeSession?.usuario,
    selectedUserFilter,
    config.baseUrl,
    config.apiKey,
    sessionResolved.level,
    semanaInicio,
  ]);

  useEffect(() => {
    void loadWeeklyRutero();
  }, [loadWeeklyRutero, refreshSignal]);

  const summary = useMemo(() => computeWeeklyRuteroSummary(items), [items]);

  const itemsByDay = useMemo(() => {
    const map: Record<string, WeeklyRuteroItem[]> = {};
    for (const d of weekDays) {
      map[d.fechaYmd] = [];
    }
    for (const it of items) {
      if (!map[it.fechaDia]) map[it.fechaDia] = [];
      map[it.fechaDia].push(it);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => a.ordenVisita - b.ordenVisita);
    }
    return map;
  }, [items, weekDays]);

  const filteredCatalogClients = useMemo(() => {
    const q = formClientSearch.trim().toLowerCase();
    if (!q) return clientPortfolio.slice(0, 8);
    return clientPortfolio
      .filter((c) => {
        const hay = `${c.nombreComercial || ''} ${c.razonSocial || ''} ${c.ruc || ''} ${
          c.codigoLatinaSoft || ''
        } ${c.ciudad || ''} ${c.direccion || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [clientPortfolio, formClientSearch]);

  const openAddModalForDay = (fechaDia: string, esAdicional: boolean) => {
    const existingForDay = itemsByDay[fechaDia] || [];
    setFormIsAdicional(esAdicional);
    setFormFechaDia(fechaDia);
    setFormClientSearch('');
    setFormCodigoCliente('');
    setFormNombreCliente('');
    setFormDireccionCliente('');
    setFormLatCliente(null);
    setFormLngCliente(null);
    setFormOrdenVisita(existingForDay.length + 1);
    setFormGestionPlanificada('Venta');
    setFormDetalleObjetivo('');
    setFormEstadoInicial('PENDIENTE');
    setFormGestionRealizadaInicial('');
    setNotice(null);
    setError(null);
    setIsAddFormOpen(true);
  };

  const handleSelectCatalogClient = (client: ClientPortfolioRecord) => {
    const displayName = client.nombreComercial || client.razonSocial || client.id;
    setFormCodigoCliente(client.codigoLatinaSoft || client.ruc || client.id || '');
    setFormNombreCliente(displayName);
    setFormDireccionCliente([client.direccion, client.ciudad].filter(Boolean).join(' · '));
    setFormLatCliente(typeof client.lat === 'number' && Number.isFinite(client.lat) ? client.lat : null);
    setFormLngCliente(typeof client.lng === 'number' && Number.isFinite(client.lng) ? client.lng : null);
    setFormClientSearch(displayName);
  };

  const handleSaveRuteroItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession?.usuario) return;
    if (!formNombreCliente.trim()) {
      setError('Ingresa o selecciona el nombre del cliente.');
      return;
    }
    setSavingForm(true);
    setError(null);
    try {
      const targetUser = selectedUserFilter || activeSession.usuario.trim().toUpperCase();
      const rawDetalle = formDetalleObjetivo.trim();
      const taggedDetalle = isImpersonating
        ? `${rawDetalle ? `${rawDetalle} ` : ''}[PRUEBA XBRIONES]`
        : rawDetalle;
      const rawGestionInicial = formIsAdicional ? formGestionRealizadaInicial.trim() : '';
      const taggedGestionInicial =
        isImpersonating && rawGestionInicial
          ? `${rawGestionInicial} [PRUEBA XBRIONES]`
          : rawGestionInicial;
      const res = await guardarRuteroItem({
        apiBaseUrl: config.baseUrl,
        apiKey: config.apiKey,
        usuario: activeSession.usuario,
        nivel: sessionResolved.level,
        item: {
          semanaInicio,
          fechaDia: formFechaDia,
          usuarioAsignado: targetUser,
          nombreUsuarioAsignado: selectedUserMeta.nombre || targetUser,
          ordenVisita: formOrdenVisita,
          codigoCliente: formCodigoCliente.trim(),
          nombreCliente: formNombreCliente.trim(),
          direccionCliente: formDireccionCliente.trim(),
          latCliente: formLatCliente,
          lngCliente: formLngCliente,
          gestionPlanificada: formGestionPlanificada,
          detalleObjetivo: taggedDetalle,
          esAdicional: formIsAdicional,
          estado: formIsAdicional ? formEstadoInicial : 'PENDIENTE',
          gestionRealizada: taggedGestionInicial,
        },
      });

      if (!res.ok) {
        setError(res.error || 'Error al guardar el cliente en el rutero.');
      } else {
        setIsAddFormOpen(false);
        setNotice(
          formIsAdicional
            ? `Cliente adicional "${formNombreCliente.trim()}" agregado a la semana.`
            : `Cliente "${formNombreCliente.trim()}" planificado correctamente.`
        );
        await loadWeeklyRutero();
      }
    } finally {
      setSavingForm(false);
    }
  };

  const handleOpenGestionEditor = (item: WeeklyRuteroItem) => {
    setEditingGestionId(item.id);
    setEditEstado(item.estado === 'PENDIENTE' ? 'CUMPLIDA' : item.estado);
    setEditGestionText(item.gestionRealizada || '');
  };

  const handleSaveGestionUpdate = async (item: WeeklyRuteroItem) => {
    if (!activeSession?.usuario) return;
    setSavingGestion(true);
    setError(null);
    try {
      const rawGestion = editGestionText.trim();
      const taggedGestion = isImpersonating
        ? `${rawGestion ? `${rawGestion} ` : ''}[PRUEBA XBRIONES]`
        : rawGestion;
      const res = await actualizarGestionRutero({
        apiBaseUrl: config.baseUrl,
        apiKey: config.apiKey,
        usuario: activeSession.usuario,
        nivel: sessionResolved.level,
        idRuteroItem: item.id,
        estado: editEstado,
        gestionRealizada: taggedGestion,
      });
      if (!res.ok) {
        setError(res.error || 'No se pudo actualizar la gestión.');
      } else {
        setEditingGestionId(null);
        setNotice(`Gestión de "${item.nombreCliente}" actualizada (${editEstado}).`);
        await loadWeeklyRutero();
      }
    } finally {
      setSavingGestion(false);
    }
  };

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    try {
      await downloadWeeklyRuteroPdf(
        items,
        {
          usuarioAsignado: selectedUserMeta.usuario,
          nombreUsuarioAsignado: selectedUserMeta.nombre,
          zona: selectedUserMeta.zona,
          semanaInicio,
          generadoPor: activeSession?.usuario,
        },
        uiConfig?.logoUrlOrBase64 || null
      );
      setNotice('Hoja de Ruta semanal descargada en formato PDF corporativo.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadCsv = () => {
    downloadWeeklyRuteroCsv(items, {
      usuarioAsignado: selectedUserMeta.usuario,
      nombreUsuarioAsignado: selectedUserMeta.nombre,
      zona: selectedUserMeta.zona,
      semanaInicio,
      generadoPor: activeSession?.usuario,
    });
    setNotice('Hoja de Ruta semanal descargada en formato Excel/CSV.');
  };

  const renderRuteroContent = (isExpandedView: boolean) => (
    <div className="space-y-3 w-full max-w-full min-w-0 overflow-hidden">
      {/* Barra superior: Selector de Semana (Lun–Sáb) + Selector de Usuario Real SYSPRO */}
      <div className="w-full max-w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-900/70 p-2.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 w-full min-w-0">
          {/* Fila 1: Navegación semanal completa al 100% del ancho en móvil */}
          <div className="w-full sm:w-auto flex items-center justify-between gap-1 min-w-0">
            <button
              type="button"
              data-testid="rutero-prev-week-btn"
              onClick={() => setSemanaInicio((prev) => shiftWeekMonday(prev, -1))}
              className="geo-btn-compact p-1.5 min-h-[36px] min-w-[34px] flex items-center justify-center rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400 cursor-pointer shrink-0"
              title="Semana anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <div
              data-testid="rutero-week-label"
              className="flex-1 min-w-0 px-2 py-1.5 min-h-[36px] rounded-lg bg-slate-900 dark:bg-slate-950 border border-slate-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 overflow-hidden"
            >
              <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{formatWeekRangeLabel(semanaInicio)}</span>
            </div>
            <button
              type="button"
              data-testid="rutero-next-week-btn"
              onClick={() => setSemanaInicio((prev) => shiftWeekMonday(prev, 1))}
              className="geo-btn-compact p-1.5 min-h-[36px] min-w-[34px] flex items-center justify-center rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400 cursor-pointer shrink-0"
              title="Semana siguiente"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSemanaInicio(getMondayOfWeekEcuador(todayYmd))}
              className="geo-btn-compact px-2.5 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:border-amber-400 cursor-pointer shrink-0"
            >
              Hoy
            </button>
          </div>

          {/* Fila 2 en móvil / derecha en sm+: Recargar + Ampliar */}
          <div className="w-full grid grid-cols-[auto_1fr] sm:flex sm:w-auto items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => void loadWeeklyRutero()}
              disabled={loading}
              className="geo-btn-compact p-1.5 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-amber-500 cursor-pointer shrink-0"
              title="Recargar rutero"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {!isExpandedView && (
              <button
                type="button"
                data-testid="rutero-expand-fullscreen-btn"
                onClick={() => setIsFullscreenModalOpen(true)}
                className="geo-btn-compact w-full sm:w-auto px-2.5 py-1.5 min-h-[36px] rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-[11px] sm:text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                title="Abrir tablero semanal Lunes a Sábado en vista ampliada"
              >
                <Maximize2 className="w-3 h-3 text-amber-400 shrink-0" />
                <span>Ampliar</span>
              </button>
            )}
          </div>
        </div>

        {/* Selector de usuario real SYSPRO */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full min-w-0">
          <label className="w-full sm:flex-1 min-w-0 max-w-full overflow-hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700">
            <UserCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <select
              data-testid="rutero-user-selector"
              value={selectedUserFilter}
              onChange={(e) => setSelectedUserFilter(e.target.value)}
              disabled={!canManageOtherUsers}
              className="geo-compact-select min-w-0 w-full max-w-full overflow-hidden text-ellipsis truncate bg-transparent text-[14px] md:text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer disabled:cursor-default"
            >
              {realSysproUsersOptions.map((u) => (
                <option key={u.usuario} value={u.usuario}>
                  {u.nombre} ({u.usuario})
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            data-testid="rutero-add-adicional-btn"
            onClick={() => {
              const defaultDay =
                weekDays.find((d) => d.isToday)?.fechaYmd || weekDays[0]?.fechaYmd || todayYmd;
              openAddModalForDay(defaultDay, true);
            }}
            className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center text-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>+ Agregar Adicional a esta Semana</span>
          </button>
        </div>

        {/* Barra de cumplimiento semanal: Planificadas vs Cumplidas + Adicionales */}
        <div className="w-full min-w-0 rounded-lg bg-white dark:bg-slate-950/90 border border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-700 dark:text-slate-200 font-semibold min-w-0">
              <span className="whitespace-nowrap">
                Planificadas:{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  {summary.plannedCompletedCount}/{summary.plannedCount}
                </strong>
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
              <span className="text-amber-700 dark:text-amber-300 whitespace-nowrap">
                Adicionales:{' '}
                <strong className="font-mono">
                  {summary.adicionalesCompletedCount}/{summary.adicionalesCount}
                </strong>
              </span>
            </div>
            <span
              data-testid="rutero-compliance-pct"
              className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap"
            >
              {summary.compliancePct}% cumplimiento
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
              style={{ width: `${summary.compliancePct}%` }}
            />
          </div>
        </div>

        {/* Barra de descargas: Hoja de Ruta (PDF + Excel/CSV) + Base de Coordenadas GPS (EXCLUSIVO XBRIONES) */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2 w-full min-w-0">
          <button
            type="button"
            data-testid="rutero-download-pdf-btn"
            onClick={() => void handleDownloadPdf()}
            disabled={isExportingPdf}
            className="w-full sm:w-auto min-w-0 px-2 py-2 sm:px-2.5 sm:py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-[11px] leading-tight font-bold flex items-center justify-center text-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isExportingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )}
            <span>Hoja de Ruta (PDF)</span>
          </button>

          <button
            type="button"
            data-testid="rutero-download-csv-btn"
            onClick={handleDownloadCsv}
            className="w-full sm:w-auto min-w-0 px-2 py-2 sm:px-2.5 sm:py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] leading-tight font-bold flex items-center justify-center text-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>Hoja de Ruta (Excel/CSV)</span>
          </button>

          {canExportCoordinatesBase && (
            <button
              type="button"
              data-testid="rutero-export-coords-btn"
              onClick={openCoordinatesExportModal}
              className="col-span-2 sm:col-span-1 w-full sm:w-auto min-w-0 px-2.5 py-2 sm:py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/50 text-amber-800 dark:text-amber-300 text-[11px] leading-tight font-bold flex items-center justify-center text-center gap-1.5 cursor-pointer"
              title="Exclusivo Super Admin XBRIONES: descargar base consolidada de coordenadas GPS de clientes"
            >
              <Database className="w-3.5 h-3.5 shrink-0" />
              <span>Descargar Base de Coordenadas GPS</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Grilla fija de 6 días: Lunes a Sábado */}
      <div
        className={
          isExpandedView
            ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 w-full min-w-0'
            : 'space-y-2.5 w-full min-w-0'
        }
      >
        {weekDays.map((day) => {
          const dayItems = itemsByDay[day.fechaYmd] || [];
          return (
            <div
              key={day.fechaYmd}
              data-testid={`rutero-day-${day.diaSemana}`}
              className={`w-full max-w-full min-w-0 rounded-xl border overflow-hidden ${
                day.isToday
                  ? 'border-amber-400 dark:border-amber-500/60 bg-amber-50/30 dark:bg-amber-950/10'
                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/60'
              }`}
            >
              {/* Encabezado del día */}
              <div className="px-3 py-2 bg-slate-100/90 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {day.dayName}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {day.fechaDisplay}
                  </span>
                  {day.isToday && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9px] font-black uppercase">
                      HOY
                    </span>
                  )}
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    ({dayItems.length})
                  </span>
                </div>
                <button
                  type="button"
                  data-testid={`rutero-plan-day-${day.diaSemana}`}
                  onClick={() => openAddModalForDay(day.fechaYmd, false)}
                  className="geo-btn-compact px-2 py-1 min-h-[32px] rounded-md bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>Planificar</span>
                </button>
              </div>

              {/* Lista de clientes del día */}
              <div className="p-2.5 space-y-2">
                {dayItems.length === 0 ? (
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 italic py-1.5 text-center">
                    Sin clientes asignados este día.
                  </p>
                ) : (
                  dayItems.map((item) => {
                    const isEditing = editingGestionId === item.id;
                    const hasCoords = item.latCliente !== null && item.lngCliente !== null;

                    return (
                      <div
                        key={item.id}
                        data-testid={`rutero-item-${item.id}`}
                        className={`rounded-lg border p-2.5 space-y-2 ${
                          item.esAdicional
                            ? 'border-amber-300 dark:border-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20'
                            : 'border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-950/70'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-slate-900 dark:bg-slate-800 text-amber-400 font-mono text-[10px] font-bold shrink-0">
                                {item.ordenVisita}
                              </span>
                              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {item.nombreCliente}
                              </span>
                              {item.esAdicional && (
                                <span
                                  data-testid="rutero-adicional-badge"
                                  className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9px] font-black uppercase tracking-wide"
                                >
                                  ADICIONAL
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                              {item.codigoCliente && (
                                <span className="font-mono">Cód: {item.codigoCliente}</span>
                              )}
                              {item.direccionCliente && (
                                <span className="truncate max-w-[220px]">
                                  {item.direccionCliente}
                                </span>
                              )}
                            </div>
                          </div>

                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-extrabold uppercase shrink-0 ${
                              ESTADO_BADGE_STYLES[item.estado]
                            }`}
                          >
                            {item.estado.replace('_', ' ')}
                          </span>
                        </div>

                        {/* Gestión planificada, coordenadas y gestión realizada */}
                        <div className="space-y-1 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold text-[10px]">
                              {item.gestionPlanificada}
                            </span>
                            {item.detalleObjetivo && (
                              <span className="text-slate-600 dark:text-slate-300">
                                {item.detalleObjetivo}
                              </span>
                            )}
                          </div>

                          {hasCoords && (
                            <div className="flex items-center gap-1 text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span>{formatRuteroCoordsLabel(item.latCliente, item.lngCliente)}</span>
                            </div>
                          )}

                          {item.gestionRealizada && (
                            <div className="rounded-md bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/50 px-2 py-1 text-[10px] text-emerald-900 dark:text-emerald-200">
                              <strong>Gestión realizada:</strong> {item.gestionRealizada}
                            </div>
                          )}
                        </div>

                        {/* Editor inline de "Especificar Gestión Realizada" */}
                        {isEditing ? (
                          <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              <select
                                data-testid="rutero-edit-estado-select"
                                value={editEstado}
                                onChange={(e) => setEditEstado(e.target.value as RuteroItemEstado)}
                                className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-800 dark:text-white"
                              >
                                {RUTERO_ESTADOS.map((est) => (
                                  <option key={est} value={est}>
                                    {est.replace('_', ' ')}
                                  </option>
                                ))}
                              </select>
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => setEditingGestionId(null)}
                                  className="px-2 py-1 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold cursor-pointer"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  data-testid="rutero-save-gestion-btn"
                                  disabled={savingGestion}
                                  onClick={() => void handleSaveGestionUpdate(item)}
                                  className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                >
                                  {savingGestion && <Loader2 className="w-3 h-3 animate-spin" />}
                                  <span>Guardar</span>
                                </button>
                              </div>
                            </div>
                            <textarea
                              rows={2}
                              data-testid="rutero-edit-gestion-textarea"
                              value={editGestionText}
                              onChange={(e) => setEditGestionText(e.target.value)}
                              placeholder="Detalle de la gestión realizada con el cliente..."
                              className="w-full px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                            />
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-800/80">
                            {onRegisterVisitFromRutero && (
                              <button
                                type="button"
                                data-testid={`rutero-register-visit-${item.id}`}
                                onClick={() => onRegisterVisitFromRutero(item)}
                                className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <MapPin className="w-3 h-3" />
                                <span>Registrar Visita GPS</span>
                              </button>
                            )}
                            <button
                              type="button"
                              data-testid={`rutero-specify-gestion-${item.id}`}
                              onClick={() => handleOpenGestionEditor(item)}
                              className="px-2 py-1 rounded-md bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <ClipboardCheck className="w-3 h-3 text-amber-500" />
                              <span>Especificar Gestión Realizada</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div data-testid="weekly-rutero-panel" className="min-w-0">
      {renderRuteroContent(false)}

      {/* Modal de Vista Completa Semanal (Lunes a Sábado) */}
      <ModalShell
        isOpen={isFullscreenModalOpen}
        onClose={() => setIsFullscreenModalOpen(false)}
        title="Rutero Semanal · Lunes a Sábado"
        subtitle={`${selectedUserMeta.nombre || selectedUserMeta.usuario} · ${formatWeekRangeLabel(semanaInicio)}`}
        maxWidthClass="max-w-7xl"
        testId="weekly-rutero-fullscreen-modal"
        icon={<Calendar className="w-5 h-5 text-amber-500" />}
      >
        {renderRuteroContent(true)}
      </ModalShell>

      {/* Modal de Planificar Cliente / Agregar Adicional a esta Semana */}
      <ModalShell
        isOpen={isAddFormOpen}
        onClose={() => setIsAddFormOpen(false)}
        title={formIsAdicional ? 'Agregar Cliente Adicional a esta Semana' : 'Planificar Cliente en Rutero'}
        subtitle={`Asignado a ${selectedUserMeta.nombre || selectedUserMeta.usuario} · ${formatWeekRangeLabel(semanaInicio)}`}
        maxWidthClass="max-w-xl"
        testId="rutero-add-item-modal"
        icon={
          formIsAdicional ? (
            <Sparkles className="w-5 h-5 text-amber-500" />
          ) : (
            <Plus className="w-5 h-5 text-amber-500" />
          )
        }
      >
        <form onSubmit={handleSaveRuteroItem} className="space-y-3">
          {/* Selector de día Lun-Sáb y orden */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="sm:col-span-2 block space-y-1">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Día de la Semana (Lun–Sáb)
              </span>
              <select
                data-testid="rutero-form-day-select"
                value={formFechaDia}
                onChange={(e) => setFormFechaDia(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              >
                {weekDays.map((d) => (
                  <option key={d.fechaYmd} value={d.fechaYmd}>
                    {d.dayName} — {d.fechaDisplay}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Orden Visita
              </span>
              <input
                type="number"
                min={1}
                max={99}
                data-testid="rutero-form-order-input"
                value={formOrdenVisita}
                onChange={(e) => setFormOrdenVisita(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white"
              />
            </label>
          </div>

          {/* Buscador rápido de catálogo SYSPRO */}
          {clientPortfolio.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <Search className="w-3.5 h-3.5 text-amber-500" />
                Buscar cliente en catálogo SYSPRO (opcional)
              </span>
              <input
                type="text"
                value={formClientSearch}
                onChange={(e) => setFormClientSearch(e.target.value)}
                placeholder="Buscar por nombre, RUC o ciudad..."
                className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
              {formClientSearch.trim().length > 0 && filteredCatalogClients.length > 0 && (
                <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {filteredCatalogClients.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectCatalogClient(c)}
                      className="w-full px-2.5 py-1.5 text-left hover:bg-amber-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs cursor-pointer"
                    >
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {c.nombreComercial || c.razonSocial}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">
                        {c.codigoLatinaSoft || c.ruc || c.ciudad}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Datos del cliente */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Código / RUC
              </span>
              <input
                type="text"
                data-testid="rutero-form-code-input"
                value={formCodigoCliente}
                onChange={(e) => setFormCodigoCliente(e.target.value)}
                placeholder="Ej. CLI-0045"
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white"
              />
            </label>

            <label className="sm:col-span-2 block space-y-1">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Nombre del Cliente *
              </span>
              <input
                type="text"
                required
                data-testid="rutero-form-name-input"
                value={formNombreCliente}
                onChange={(e) => setFormNombreCliente(e.target.value)}
                placeholder="Razón social o nombre comercial"
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Dirección del Cliente
            </span>
            <input
              type="text"
              data-testid="rutero-form-address-input"
              value={formDireccionCliente}
              onChange={(e) => setFormDireccionCliente(e.target.value)}
              placeholder="Av. / Calle / Sector / Ciudad"
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
          </label>

          {/* Gestión planificada y detalle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Gestión Planificada
              </span>
              <select
                data-testid="rutero-form-gestion-select"
                value={formGestionPlanificada}
                onChange={(e) =>
                  setFormGestionPlanificada(e.target.value as RuteroGestionPlanificada)
                }
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              >
                {RUTERO_GESTIONES_PLANIFICADAS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Detalle / Objetivo
              </span>
              <input
                type="text"
                data-testid="rutero-form-objective-input"
                value={formDetalleObjetivo}
                onChange={(e) => setFormDetalleObjetivo(e.target.value)}
                placeholder="Ej. Presentar nueva lista de precios"
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
            </label>
          </div>

          {/* Si es adicional, permitir registrar estado y gestión realizada en el momento */}
          {formIsAdicional && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/20 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-amber-800 dark:text-amber-300 uppercase">
                  Registro de Cliente Adicional
                </span>
                <select
                  data-testid="rutero-form-adicional-estado"
                  value={formEstadoInicial}
                  onChange={(e) => setFormEstadoInicial(e.target.value as RuteroItemEstado)}
                  className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-600 text-xs font-semibold text-slate-800 dark:text-white"
                >
                  {RUTERO_ESTADOS.map((est) => (
                    <option key={est} value={est}>
                      {est.replace('_', ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                data-testid="rutero-form-adicional-gestion"
                value={formGestionRealizadaInicial}
                onChange={(e) => setFormGestionRealizadaInicial(e.target.value)}
                placeholder="Opcional: especificar la gestión realizada inmediatamente..."
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-amber-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsAddFormOpen(false)}
              className="px-3.5 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="rutero-form-submit-btn"
              disabled={savingForm}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
            >
              {savingForm ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{formIsAdicional ? 'Guardar Adicional' : 'Guardar en Rutero'}</span>
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
};
