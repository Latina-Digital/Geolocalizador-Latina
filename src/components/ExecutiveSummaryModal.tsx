/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal "Resumen Ejecutivo" de GEO LATINA (Industrial Latina S.A.).
 * Vista clara y directa con ventas, cartera, operación diaria y acciones clave.
 */

import React from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileText,
  Palette,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { ExecutiveSummaryData } from '../services/executiveSummaryEngine';
import { ProfilePermissionsSet } from '../services/rolePermissionsEngine';
import { ModalShell, ModalDisclosure } from './ui/OverlayPrimitives';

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
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Resumen ejecutivo"
      subtitle={`${data.scopeLabel} · ${data.totalClientsCount} clientes · ${data.totalAgentsCount} ejecutivos · ${formattedTime}`}
      maxWidthClass="max-w-4xl"
      testId="executive-summary-modal"
      icon={<BarChart3 className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
      headerActions={
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenPdfPreview();
          }}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Informe PDF</span>
        </button>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {activePermissions.facturasCobros && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateToReceivables('ALL');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Análisis 12M</span>
              </button>
            )}
            {activePermissions.editorPlataforma && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenUiBuilder();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5 text-slate-500" />
                <span>Personalizar</span>
              </button>
            )}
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
        {/* 4 indicadores clave */}
        <section
          aria-label="Indicadores clave"
          className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-slate-100 dark:border-slate-800"
        >
          <div className="space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Ventas 12 meses</span>
            </span>
            <div
              data-testid="exec-summary-sales-12m"
              className="text-xl font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {formatUsd(data.totalSales12MUsd)}
            </div>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
              Hoy: {formatUsd(data.salesTodayUsd)}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Cartera pendiente</span>
            </span>
            <div
              data-testid="exec-summary-portfolio"
              className="text-xl font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {formatUsd(data.totalPortfolioUsd)}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Mora:{' '}
              <span
                className={
                  data.overdueMoraUsd > 0
                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                    : ''
                }
              >
                {formatUsd(data.overdueMoraUsd)} ({data.moraPct}%)
              </span>
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Visitas hoy</span>
            </span>
            <div
              data-testid="exec-summary-field-ops"
              className="text-xl font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {data.visitCompliancePct}%{' '}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                ({data.completedVisitsToday}/{data.totalVisitsToday})
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {data.onlineAgentsCount}/{data.totalAgentsCount} en línea · {data.totalKmToday.toFixed(1)} km
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Oportunidad mensual</span>
            </span>
            <div
              data-testid="exec-summary-risk-expansion"
              className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
            >
              +{formatUsd(data.totalExpansionMonthlyUsd)}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {data.totalCriticalAlertsCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAlertsOrFraud();
                  }}
                  className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                >
                  {data.totalCriticalAlertsCount} alertas pendientes →
                </button>
              ) : (
                'Sin alertas pendientes'
              )}
            </p>
          </div>
        </section>

        {/* Bloque central: Cartera y Top Productos */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Facturas prioritarias */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Cartera y cobros prioritarios
              </h3>
              {activePermissions.facturasCobros && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToReceivables(data.overdueMoraCount > 0 ? 'MORA' : 'ALL');
                  }}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Ver cobros</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Barra de salud */}
            <div className="space-y-1.5">
              <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                {data.currentHealthyPct > 0 && (
                  <div style={{ width: `${data.currentHealthyPct}%` }} className="bg-emerald-500 h-full" />
                )}
                {data.dueSoonPct > 0 && (
                  <div style={{ width: `${data.dueSoonPct}%` }} className="bg-amber-400 h-full" />
                )}
                {data.moraPct > 0 && (
                  <div style={{ width: `${data.moraPct}%` }} className="bg-rose-500 h-full" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>Vigente: {formatUsd(data.currentHealthyUsd)}</span>
                <span>Vence pronto: {formatUsd(data.dueSoon0to5Usd)}</span>
                <span className="text-rose-600 dark:text-rose-400 font-medium">
                  Mora: {formatUsd(data.overdueMoraUsd)}
                </span>
              </div>
            </div>

            {data.priorityInvoices.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {data.priorityInvoices.slice(0, 4).map((inv) => (
                  <div key={inv.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white truncate">
                        {inv.clientName}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        {inv.invoiceNumber} · {inv.executiveName}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatUsd(inv.pendingBalanceUsd, 2)}
                      </p>
                      <p
                        className={`text-[11px] font-medium ${
                          inv.statusTag === 'MORA'
                            ? 'text-rose-600 dark:text-rose-400'
                            : inv.statusTag === 'CRITICA_0_5'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {inv.daysToMaturity < 0
                          ? `${Math.abs(inv.daysToMaturity)} días vencida`
                          : inv.daysToMaturity === 0
                          ? 'Vence hoy'
                          : `Vence en ${inv.daysToMaturity} días`}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-4 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>Sin facturas pendientes.</span>
              </p>
            )}
          </div>

          {/* Top productos 12M */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Productos más vendidos (12M)
              </h3>
              {activePermissions.clientesAnalisis && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToCommercialAnalysis();
                  }}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Ver análisis</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Latina {data.latinaSharePct}% ({formatUsd(data.latinaSales12MUsd)}) · Induless{' '}
              {data.indulessSharePct}% ({formatUsd(data.indulessSales12MUsd)})
            </p>

            {data.topProducts12M.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {data.topProducts12M.slice(0, 4).map((prod) => (
                  <div key={prod.sku} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white truncate">
                        {prod.productName}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        {prod.brand} · {prod.subgrupo}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatUsd(prod.totalSalesUsd12M, 2)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {prod.sharePercent}% del total
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                Sin historial de ventas en este filtro.
              </p>
            )}
          </div>
        </section>

        {/* Rendimiento del equipo (colapsable o limpio al fondo) */}
        <ModalDisclosure
          label={`Ver detalle del equipo en campo hoy (${data.executiveRows.length} ejecutivos)`}
          defaultOpen={true}
        >
          {data.executiveRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Ejecutivo</th>
                    <th className="py-2 px-2 font-medium">Estado</th>
                    <th className="py-2 px-2 font-medium text-right">Visitas</th>
                    <th className="py-2 px-2 font-medium text-right">Cobrado</th>
                    <th className="py-2 pl-2 font-medium text-right">Facturado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {data.executiveRows.map((row) => (
                    <tr key={row.agentId}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900 dark:text-white">{row.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.zone}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 ${
                            row.isOnline
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : 'text-slate-400'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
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
                            ? 'Detenido'
                            : 'Sin conexión'}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-slate-800 dark:text-slate-200">
                        {row.completedVisits}/{row.totalVisits} ({row.compliancePct}%)
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                        {formatUsd(row.collectedTodayUsd)}
                      </td>
                      <td className="py-2.5 pl-2 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                        {formatUsd(row.salesTodayUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No hay ejecutivos en este filtro.
            </p>
          )}
        </ModalDisclosure>
      </div>
    </ModalShell>
  );
};
