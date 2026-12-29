/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Módulo 1 ERP/CRM: Barra Ligera y Desplegable de "Filtros de Alcance ERP" (Roll-Up & Drill-Down).
 * Mantiene el 100% de las reglas jerárquicas (N1 Ejecutivo, N2 Supervisor, N3/N4 Jefe/Gerente/Admin),
 * reduciendo el peso visual a una franja discreta con panel colapsable.
 */

import React, { useState } from 'react';
import {
  ClientPortfolioRecord,
  CascadeFilterState,
  ReceivableInvoiceRecord,
  calculateReceivablesKpis,
} from '../services/commercialIntelligenceEngine';
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Filter,
  Lock,
  RotateCcw,
  Shield,
  UserCheck,
  Users,
} from 'lucide-react';

interface HierarchyCascadeBarProps {
  roleName: string;
  hierarchyLevel: number;
  canSelectJefe?: boolean;
  canSelectSupervisor: boolean;
  canSelectExecutive: boolean;
  availableJefesVentas?: Array<{ id: string; name: string; zone: string }>;
  availableSupervisors: Array<{ id: string; name: string; zone: string }>;
  availableExecutives: Array<{ id: string; name: string; supervisorId: string; zone: string }>;
  availableClients: ClientPortfolioRecord[];
  effectiveJefeId?: string;
  effectiveSupervisorId: string;
  effectiveExecutiveId: string;
  effectiveClientId: string;
  filteredClients: ClientPortfolioRecord[];
  filteredInvoices: ReceivableInvoiceRecord[];
  onChangeJefe?: (jefeId: string) => void;
  onChangeCascade: (next: CascadeFilterState) => void;
  onResetCascade: () => void;
}

export const HierarchyCascadeBar: React.FC<HierarchyCascadeBarProps> = ({
  roleName,
  hierarchyLevel,
  canSelectJefe = false,
  canSelectSupervisor,
  canSelectExecutive,
  availableJefesVentas = [],
  availableSupervisors,
  availableExecutives,
  availableClients,
  effectiveJefeId = 'ALL',
  effectiveSupervisorId,
  effectiveExecutiveId,
  effectiveClientId,
  filteredClients,
  filteredInvoices,
  onChangeJefe,
  onChangeCascade,
  onResetCascade,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const receivablesKpis = calculateReceivablesKpis(filteredInvoices);
  const totalSales12M = filteredClients.reduce(
    (sum, cli) => sum + cli.purchases12M.reduce((s, p) => s + p.totalSalesUsd12M, 0),
    0
  );

  const showJefeSelector = availableJefesVentas.length > 0 || (hierarchyLevel >= 4 && Boolean(onChangeJefe));

  const activeJefeName =
    effectiveJefeId === 'ALL'
      ? 'Todos los Jefes'
      : availableJefesVentas.find((j) => j.id === effectiveJefeId)?.name || 'Jefe de Ventas';

  const activeSupervisorName =
    effectiveSupervisorId === 'ALL'
      ? 'Todos los Supervisores'
      : availableSupervisors.find((s) => s.id === effectiveSupervisorId)?.name || 'Supervisor';

  const activeExecutiveName =
    effectiveExecutiveId === 'ALL'
      ? 'Todos los Ejecutivos'
      : availableExecutives.find((e) => e.id === effectiveExecutiveId)?.name || 'Ejecutivo';

  const activeClientName =
    effectiveClientId === 'ALL'
      ? `Toda la Cartera (${availableClients.length})`
      : availableClients.find((c) => c.id === effectiveClientId)?.razonSocial || 'Cliente';

  const hasActiveFilter =
    (canSelectJefe && effectiveJefeId !== 'ALL') ||
    (canSelectSupervisor && effectiveSupervisorId !== 'ALL') ||
    (canSelectExecutive && effectiveExecutiveId !== 'ALL') ||
    effectiveClientId !== 'ALL';

  const roleSummaryLabel = canSelectSupervisor
    ? 'Consolidado Nacional'
    : canSelectExecutive
    ? 'Zona Supervisada'
    : hierarchyLevel <= 1
    ? 'Cartera Propia'
    : 'Consolidado Nacional';

  return (
    <section
      aria-label="Filtros de Alcance ERP"
      data-testid="erp-scope-bar"
      className="w-full max-w-full bg-slate-50/90 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 py-1.5 sm:py-2 transition-colors no-print"
    >
      {/* Franja compacta siempre visible */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-1.5 sm:gap-2 text-xs">
        <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0 w-full sm:w-auto">
          <button
            type="button"
            data-testid="erp-scope-toggle-btn"
            onClick={() => setIsExpanded((prev) => !prev)}
            className={`geo-btn-compact min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center justify-between sm:justify-start gap-1.5 transition-colors cursor-pointer flex-1 sm:flex-none ${
              isExpanded || hasActiveFilter
                ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-300'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Filter className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">Filtros de Alcance ERP</span>
            </span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={onResetCascade}
              className="geo-btn-compact sm:hidden min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1 shrink-0 cursor-pointer"
              title="Restablecer filtros jerárquicos"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpiar</span>
            </button>
          )}

          {/* Resumen de alcance discreto en línea */}
          <div className="hidden md:flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {roleSummaryLabel}:
            </span>
            <span className="font-medium text-slate-800 dark:text-slate-100 truncate max-w-[160px]">
              {activeSupervisorName}
            </span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="font-medium text-slate-800 dark:text-slate-100 truncate max-w-[150px]">
              {activeExecutiveName}
            </span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="font-semibold text-amber-700 dark:text-amber-400 truncate max-w-[190px]">
              {activeClientName}
            </span>
          </div>
        </div>

        {/* Totales Rápidos (2 columnas iguales en móvil, fila compacta en escritorio) + Restablecer */}
        <div className="grid grid-cols-2 gap-1.5 w-full sm:w-auto sm:flex sm:items-center sm:gap-4 shrink-0">
          <div className="bg-white dark:bg-slate-800/80 sm:bg-transparent sm:dark:bg-transparent border border-slate-200/80 dark:border-slate-700/70 sm:border-0 rounded-lg px-2.5 py-1.5 sm:p-0 flex items-center justify-between sm:justify-start gap-1.5 min-w-0">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Venta 12M:</span>
            <strong className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums truncate">
              ${totalSales12M.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </strong>
          </div>
          <div className="hidden sm:block h-3.5 w-px bg-slate-200 dark:bg-slate-700" />
          <div className="bg-white dark:bg-slate-800/80 sm:bg-transparent sm:dark:bg-transparent border border-slate-200/80 dark:border-slate-700/70 sm:border-0 rounded-lg px-2.5 py-1.5 sm:p-0 flex items-center justify-between sm:justify-start gap-1.5 min-w-0">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Por Cobrar:</span>
            <strong className="font-bold text-amber-700 dark:text-amber-400 tabular-nums truncate">
              ${receivablesKpis.totalPortfolioUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </strong>
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={onResetCascade}
              className="hidden sm:flex px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 items-center gap-1 transition-colors cursor-pointer"
              title="Restablecer filtros jerárquicos"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restablecer</span>
            </button>
          )}
        </div>
      </div>

      {/* Panel Desplegable de Selectores en Cascada (Niveles 1-4) */}
      {isExpanded && (
        <div
          data-testid="erp-scope-dropdown-panel"
          className={`mt-2.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 ${
            showJefeSelector ? 'md:grid-cols-4' : 'md:grid-cols-3'
          } gap-3 animate-in fade-in duration-150`}
        >
          {showJefeSelector && (
            <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 flex flex-col gap-1.5">
              <label
                htmlFor="cascade-jefe-select"
                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between"
              >
                <span className="flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Nivel 3 · Jefe de Ventas</span>
                </span>
                {!canSelectJefe && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                    <Lock className="w-3 h-3" /> {roleName}
                  </span>
                )}
              </label>
              <select
                id="cascade-jefe-select"
                data-testid="cascade-jefe-select"
                disabled={!canSelectJefe}
                value={effectiveJefeId}
                onChange={(e) => {
                  if (onChangeJefe) onChangeJefe(e.target.value);
                  onChangeCascade({
                    supervisorId: 'ALL',
                    executiveId: 'ALL',
                    clientId: 'ALL',
                  });
                }}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60 cursor-pointer"
              >
                {canSelectJefe && (
                  <option value="ALL">
                    Todos los Jefes ({availableJefesVentas.length})
                  </option>
                )}
                {availableJefesVentas.map((jefe) => (
                  <option key={jefe.id} value={jefe.id}>
                    {jefe.name} ({jefe.zone})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Nivel 2: Supervisor */}
          <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 flex flex-col gap-1.5">
            <label
              htmlFor="cascade-supervisor-select"
              className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between"
            >
              <span className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-amber-500" />
                <span>Nivel 1 · Supervisor Regional</span>
              </span>
              {!canSelectSupervisor && (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                  <Lock className="w-3 h-3" /> {roleName}
                </span>
              )}
            </label>
            <select
              id="cascade-supervisor-select"
              disabled={!canSelectSupervisor}
              value={effectiveSupervisorId}
              onChange={(e) =>
                onChangeCascade({
                  supervisorId: e.target.value,
                  executiveId: 'ALL',
                  clientId: 'ALL',
                })
              }
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {canSelectSupervisor && (
                <option value="ALL">
                  Todos los Supervisores ({availableSupervisors.length})
                </option>
              )}
              {availableSupervisors.map((sup) => (
                <option key={sup.id} value={sup.id}>
                  {sup.name} ({sup.zone})
                </option>
              ))}
            </select>
          </div>

          {/* Nivel 2: Ejecutivo */}
          <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 flex flex-col gap-1.5">
            <label
              htmlFor="cascade-executive-select"
              className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between"
            >
              <span className="flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>Nivel 2 · Ejecutivo de Ventas</span>
              </span>
              {!canSelectExecutive && (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                  <Lock className="w-3 h-3" /> Propia
                </span>
              )}
            </label>
            <select
              id="cascade-executive-select"
              disabled={!canSelectExecutive}
              value={effectiveExecutiveId}
              onChange={(e) =>
                onChangeCascade({
                  supervisorId: effectiveSupervisorId,
                  executiveId: e.target.value,
                  clientId: 'ALL',
                })
              }
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {canSelectExecutive && (
                <option value="ALL">
                  Todos los Ejecutivos ({availableExecutives.length})
                </option>
              )}
              {availableExecutives.map((exec) => (
                <option key={exec.id} value={exec.id}>
                  {exec.name} — {exec.zone}
                </option>
              ))}
            </select>
          </div>

          {/* Nivel 3: Cliente */}
          <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 flex flex-col gap-1.5">
            <label
              htmlFor="cascade-client-select"
              className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between"
            >
              <span className="flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-sky-500" />
                <span>Nivel 3 · Cliente de Cartera</span>
              </span>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                {availableClients.length} clientes
              </span>
            </label>
            <select
              id="cascade-client-select"
              value={effectiveClientId}
              onChange={(e) =>
                onChangeCascade({
                  supervisorId: effectiveSupervisorId,
                  executiveId: effectiveExecutiveId,
                  clientId: e.target.value,
                })
              }
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
            >
              <option value="ALL">
                Todos los Clientes ({availableClients.length} cuentas)
              </option>
              {availableClients.map((cli) => (
                <option key={cli.id} value={cli.id}>
                  {cli.razonSocial} ({cli.codigoLatinaSoft})
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </section>
  );
};
