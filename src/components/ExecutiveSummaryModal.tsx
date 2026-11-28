/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal "Resumen Ejecutivo" de GEO LATINA (Industrial Latina S.A.).
 * Presenta en una sola vista clara, estructurada y accionable toda la información
 * gerencial necesaria filtrada por el alcance jerárquico activo:
 * 1. KPIs Directivos (Ventas 12M + Mix Latina/Induless, Cartera/Mora, Operación Campo, Riesgo/Expansión)
 * 2. Salud de Cartera y Facturas Prioritarias por Vencer / Mora
 * 3. Top Productos 12M y Focos de Acción Inmediata
 * 4. Rendimiento Diario de Fuerza de Campo (Ejecutivos, Visitas, Km, Facturación)
 */

import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileText,
  MapPin,
  Palette,
  ShieldAlert,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ExecutiveSummaryData } from '../services/executiveSummaryEngine';
import { ProfilePermissionsSet } from '../services/rolePermissionsEngine';

interface ExecutiveSummaryModalProps {
  isOpen: boolean;
  data: ExecutiveSummaryData;
  activePermissions: ProfilePermissionsSet;
  onClose: () => void;
  onNavigateToReceivables: (filter?: 'ALL' | 'MORA' | 'CRITICAL_0_5') => void;
  onNavigateToCommercialAnalysis: () => void;
  onOpenAlertsOrFraud: () => void;
  onOpenPdfPreview: () => void;
  onOpenUiBuilder: () => void;
}

const formatUsd = (amount: number, decimals = 0): string =>
  `$${(Number.isFinite(amount) ? amount : 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;

export const ExecutiveSummaryModal: React.FC<ExecutiveSummaryModalProps> = ({
  isOpen,
  data,
  activePermissions,
  onClose,
  onNavigateToReceivables,
  onNavigateToCommercialAnalysis,
  onOpenAlertsOrFraud,
  onOpenPdfPreview,
  onOpenUiBuilder,
}) => {
  if (!isOpen) return null;

  const formattedTime = new Date(data.generatedAtIso).toLocaleString('es-EC', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const apiBadgeLabel =
    data.apiSemaphore === 'CONNECTED'
      ? 'LatinaSoft · WebApi Operativa'
      : data.apiSemaphore === 'CONTINGENCY'
      ? 'Respaldo Local Activo'
      : 'Enlace API sin configurar';

  const apiBadgeColor =
    data.apiSemaphore === 'CONNECTED'
      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
      : data.apiSemaphore === 'CONTINGENCY'
      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
      : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="executive-summary-modal-title"
      data-testid="executive-summary-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera Ejecutiva */}
        <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start sm:items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-900 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="executive-summary-modal-title"
                className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight"
              >
                Resumen Ejecutivo — Industrial Latina
              </h2>
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${apiBadgeColor}`}
              >
                {apiBadgeLabel}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Alcance activo: <strong className="text-slate-700 dark:text-slate-200">{data.scopeLabel}</strong> ·{' '}
              {data.totalClientsCount} clientes · {data.totalAgentsCount} ejecutivos · Corte: {formattedTime}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPdfPreview();
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Informe PDF A4</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Resumen Ejecutivo"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Cuerpo Scrollable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* 1. FILA DE 4 KPIS DIRECTIVOS ESENCIALES */}
          <section
            aria-label="Indicadores directivos clave"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
          >
            {/* KPI 1: Ventas 12M y Mix de Marcas */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold uppercase tracking-wide text-[10px]">
                  Ventas 12 Meses
                </span>
                <BarChart3 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div>
                <div
                  data-testid="exec-summary-sales-12m"
                  className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums"
                >
                  {formatUsd(data.totalSales12MUsd)}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                  Latina <strong>{data.latinaSharePct}%</strong> ({formatUsd(data.latinaSales12MUsd)}) · Induless{' '}
                  <strong>{data.indulessSharePct}%</strong>
                </div>
              </div>
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold border-t border-slate-200/80 dark:border-slate-700/70 pt-1.5 tabular-nums">
                Facturado hoy en ruta: {formatUsd(data.salesTodayUsd)}
              </div>
            </div>

            {/* KPI 2: Cartera, Morosidad y Recaudación Hoy */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold uppercase tracking-wide text-[10px]">
                  Cartera y Cobranza
                </span>
                <Wallet className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div>
                <div
                  data-testid="exec-summary-portfolio"
                  className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums"
                >
                  {formatUsd(data.totalPortfolioUsd)}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                  {data.pendingInvoicesCount} facturas · Mora:{' '}
                  <strong className={data.overdueMoraUsd > 0 ? 'text-rose-600 dark:text-rose-400' : ''}>
                    {formatUsd(data.overdueMoraUsd)} ({data.moraPct}%)
                  </strong>
                </div>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 font-medium border-t border-slate-200/80 dark:border-slate-700/70 pt-1.5 tabular-nums">
                Recaudado hoy: <strong className="text-emerald-700 dark:text-emerald-400">{formatUsd(data.collectedTodayUsd)}</strong> · {data.receiptsTodayCount} recibo(s) PDF
              </div>
            </div>

            {/* KPI 3: Operación en Campo y Visitas */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold uppercase tracking-wide text-[10px]">
                  Fuerza de Campo Hoy
                </span>
                <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <div
                  data-testid="exec-summary-field-ops"
                  className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums"
                >
                  {data.visitCompliancePct}%{' '}
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    ({data.completedVisitsToday}/{data.totalVisitsToday} visitas)
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                  Equipo activo: <strong>{data.onlineAgentsCount}/{data.totalAgentsCount}</strong> en línea
                </div>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 font-medium border-t border-slate-200/80 dark:border-slate-700/70 pt-1.5 tabular-nums">
                Recorrido real hoy: <strong>{data.totalKmToday.toFixed(1)} km</strong>
              </div>
            </div>

            {/* KPI 4: Riesgo de Fuga, Expansión y Alertas */}
            <div
              className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2 ${
                data.totalCriticalAlertsCount > 0 || data.churnRiskClientsCount > 0
                  ? 'border-amber-300/90 dark:border-amber-800/80 bg-amber-50/50 dark:bg-amber-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold uppercase tracking-wide text-[10px]">
                  Riesgo y Oportunidad
                </span>
                <TrendingUp className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div>
                <div
                  data-testid="exec-summary-risk-expansion"
                  className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums"
                >
                  +{formatUsd(data.totalExpansionMonthlyUsd)}
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">/mes</span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                  Riesgo fuga: <strong className="text-rose-600 dark:text-rose-400">{formatUsd(data.totalValueAtRiskMonthlyUsd)}/mes</strong> ({data.churnRiskClientsCount} clientes)
                </div>
              </div>
              <div className="text-[11px] font-semibold border-t border-slate-200/80 dark:border-slate-700/70 pt-1.5 flex items-center justify-between">
                <span className={data.totalCriticalAlertsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>
                  {data.totalCriticalAlertsCount > 0
                    ? `${data.totalCriticalAlertsCount} alerta(s) (${data.openGpsFraudCount} GPS · ${data.openOperationalAlertsCount} ruta)`
                    : 'Sin alertas críticas abiertas'}
                </span>
              </div>
            </div>
          </section>

          {/* 2. BLOQUE CENTRAL: SALUD DE CARTERA + TOP PRODUCTOS 12M */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Izquierda: Composición de Cartera y Facturas Prioritarias */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Salud de Cartera y Facturas Prioritarias
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Vigente {data.currentHealthyPct}% · Por vencer ≤5d {data.dueSoonPct}% · Mora {data.moraPct}%
                    </p>
                  </div>
                  {activePermissions.facturasCobros && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateToReceivables(data.overdueMoraCount > 0 ? 'MORA' : 'ALL');
                      }}
                      className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <span>Gestionar cobros</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Barra de distribución de cartera */}
                <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex mb-3">
                  {data.currentHealthyPct > 0 && (
                    <div
                      style={{ width: `${data.currentHealthyPct}%` }}
                      className="bg-emerald-500 h-full"
                      title={`Vigente: ${formatUsd(data.currentHealthyUsd)}`}
                    />
                  )}
                  {data.dueSoonPct > 0 && (
                    <div
                      style={{ width: `${data.dueSoonPct}%` }}
                      className="bg-amber-400 h-full"
                      title={`Por vencer ≤5d: ${formatUsd(data.dueSoon0to5Usd)}`}
                    />
                  )}
                  {data.moraPct > 0 && (
                    <div
                      style={{ width: `${data.moraPct}%` }}
                      className="bg-rose-500 h-full"
                      title={`Mora: ${formatUsd(data.overdueMoraUsd)}`}
                    />
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 mb-3 text-[11px]">
                  <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 px-2.5 py-1.5">
                    <div className="text-slate-500 dark:text-slate-400">Vigente</div>
                    <div className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {formatUsd(data.currentHealthyUsd)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 px-2.5 py-1.5">
                    <div className="text-slate-500 dark:text-slate-400">Vence ≤5d ({data.dueSoon0to5Count})</div>
                    <div className="font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                      {formatUsd(data.dueSoon0to5Usd)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 px-2.5 py-1.5">
                    <div className="text-slate-500 dark:text-slate-400">En Mora ({data.overdueMoraCount})</div>
                    <div className="font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                      {formatUsd(data.overdueMoraUsd)}
                    </div>
                  </div>
                </div>

                {data.priorityInvoices.length > 0 ? (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {data.priorityInvoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {inv.clientName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {inv.invoiceNumber} · {inv.executiveName}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatUsd(inv.pendingBalanceUsd, 2)}
                          </div>
                          <div
                            className={`text-[10px] font-bold ${
                              inv.statusTag === 'MORA'
                                ? 'text-rose-600 dark:text-rose-400'
                                : inv.statusTag === 'CRITICA_0_5'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {inv.daysToMaturity < 0
                              ? `${Math.abs(inv.daysToMaturity)}d vencida`
                              : inv.daysToMaturity === 0
                              ? 'Vence hoy'
                              : `Vence en ${inv.daysToMaturity}d`}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span>No existen facturas pendientes en el alcance seleccionado.</span>
                  </div>
                )}
              </div>
            </div>

            {/* Derecha: Top Productos 12M (Mix Latina & Induless) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Principales Productos Facturados (12M)
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Latina {formatUsd(data.latinaSales12MUsd)} ({data.latinaSharePct}%) · Induless {formatUsd(data.indulessSales12MUsd)} ({data.indulessSharePct}%)
                    </p>
                  </div>
                  {activePermissions.clientesAnalisis && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateToCommercialAnalysis();
                      }}
                      className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <span>Análisis 12M</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {data.topProducts12M.length > 0 ? (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {data.topProducts12M.map((prod) => (
                      <div
                        key={prod.sku}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {prod.productName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                            <span className="font-mono">{prod.sku}</span>
                            <span>·</span>
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                              {prod.brand}
                            </span>
                            <span>·</span>
                            <span className="truncate">{prod.subgrupo}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatUsd(prod.totalSalesUsd12M, 2)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {prod.totalQuantity12M.toLocaleString('en-US')} {prod.unitLabel} · {prod.sharePercent}%
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Sin historial de compras 12M en el filtro actual.
                  </div>
                )}
              </div>

              {/* Resumen de Seguimientos y Alertas */}
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-3 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  {data.totalCriticalAlertsCount > 0 ? (
                    <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-emerald-500 shrink-0" />
                  )}
                  <span className="text-slate-700 dark:text-slate-200 truncate">
                    Seguimientos de cobro pendientes: <strong>{data.pendingFollowUpsCount}</strong> · Alertas activas:{' '}
                    <strong>{data.totalCriticalAlertsCount}</strong>
                  </span>
                </div>
                {data.totalCriticalAlertsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAlertsOrFraud();
                    }}
                    className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer shrink-0"
                  >
                    Auditar
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 3. TABLA DE RENDIMIENTO DE FUERZA DE CAMPO HOY */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Rendimiento de Fuerza de Campo (Jornada Actual)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Visitas cerradas, kilómetros recorridos en ruta real y facturación por ejecutivo
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                {data.onlineAgentsCount} de {data.totalAgentsCount} en línea
              </span>
            </div>

            {data.executiveRows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900">
                      <th className="py-2.5 px-4 font-bold">Ejecutivo / Rol</th>
                      <th className="py-2.5 px-3 font-bold">Zona</th>
                      <th className="py-2.5 px-3 font-bold">Estado GPS</th>
                      <th className="py-2.5 px-3 font-bold text-right">Visitas</th>
                      <th className="py-2.5 px-3 font-bold text-right">Km Hoy</th>
                      <th className="py-2.5 px-3 font-bold text-right">Cobrado Hoy</th>
                      <th className="py-2.5 px-4 font-bold text-right">Facturado Hoy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.executiveRows.map((row) => (
                      <tr
                        key={row.agentId}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {row.name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {row.roleLabel} · Bat. {row.battery}%
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {row.zone}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                              row.isOnline
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                row.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                            />
                            {row.status === 'en_cliente'
                              ? 'En cliente'
                              : row.status === 'activo_ruta'
                              ? 'En ruta'
                              : row.status === 'pausa_almuerzo'
                              ? 'Pausa'
                              : row.status === 'detenido_alerta'
                              ? 'Detenido (alerta)'
                              : 'Fuera de línea'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {row.completedVisits}/{row.totalVisits}
                          </span>{' '}
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            ({row.compliancePct}%)
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200">
                          {row.kmToday.toFixed(1)} km
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatUsd(row.collectedTodayUsd)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatUsd(row.salesTodayUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                No hay ejecutivos dentro del filtro jerárquico actual.
              </div>
            )}
          </section>
        </div>

        {/* Footer de Acciones Rápidas */}
        <footer className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {activePermissions.facturasCobros && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateToReceivables('ALL');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>Cobranzas</span>
              </button>
            )}
            {activePermissions.clientesAnalisis && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateToCommercialAnalysis();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Análisis Comercial</span>
              </button>
            )}
            {activePermissions.editorPlataforma && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenUiBuilder();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5 text-slate-500" />
                <span>Personalizar Plataforma</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Volver al tablero</span>
          </button>
        </footer>
      </div>
    </div>
  );
};
