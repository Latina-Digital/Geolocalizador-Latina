/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor puro de cálculo para el panel "Resumen Ejecutivo" de GEO LATINA.
 * Consolida métricas directivas 100% reales y consistentes filtradas por el
 * alcance jerárquico activo (Nacional / Supervisor / Ejecutivo / Cliente):
 * - Desempeño Comercial 12M (Mix Latina vs Induless) y Facturación del Día
 * - Salud de Cartera, Morosidad, Recaudación Hoy y Facturas Prioritarias
 * - Rendimiento de Fuerza de Campo (Equipo en ruta, Visitas, Km hoy)
 * - Riesgos de Fuga, Expansión Comercial y Alertas Críticas GPS/Operativas
 */

import { AgentRealTimeState, SuspiciousAlert } from '../types';
import {
  ClientPortfolioRecord,
  ReceivableInvoiceRecord,
  analyzeSubgroupAndChurnIntelligence,
  buildConsolidatedPortfolioVirtualClient,
  isActualPaymentCollectionStatus,
  rankAndFilterClientPurchases12M,
} from './commercialIntelligenceEngine';
import { GpsFraudAlertRecord } from './geoIntegrityGuard';

export interface ExecutiveSummaryTopProduct {
  sku: string;
  productName: string;
  brand: 'LATINA' | 'INDULESS';
  subgrupo: string;
  totalSalesUsd12M: number;
  totalQuantity12M: number;
  unitLabel: string;
  sharePercent: number;
}

export interface ExecutiveSummaryPriorityInvoice {
  id: string;
  invoiceNumber: string;
  clientName: string;
  executiveName: string;
  pendingBalanceUsd: number;
  daysToMaturity: number;
  dueDate: string;
  statusTag: 'MORA' | 'CRITICA_0_5' | 'VIGENTE';
}

export interface ExecutiveSummaryAgentRow {
  agentId: string;
  name: string;
  zone: string;
  roleLabel: string;
  isOnline: boolean;
  status: AgentRealTimeState['currentStatus'];
  battery: number;
  completedVisits: number;
  totalVisits: number;
  compliancePct: number;
  salesTodayUsd: number;
  collectedTodayUsd: number;
  kmToday: number;
}

export interface ExecutiveSummaryData {
  generatedAtIso: string;
  scopeLabel: string;
  // 1. Comercial (12M + Hoy)
  totalSales12MUsd: number;
  latinaSales12MUsd: number;
  latinaSharePct: number;
  indulessSales12MUsd: number;
  indulessSharePct: number;
  salesTodayUsd: number;
  totalClientsCount: number;
  activeClientsCount: number;
  churnRiskClientsCount: number;
  totalValueAtRiskMonthlyUsd: number;
  totalExpansionMonthlyUsd: number;
  topProducts12M: ExecutiveSummaryTopProduct[];
  // 2. Cartera y Cobranza
  totalPortfolioUsd: number;
  pendingInvoicesCount: number;
  currentHealthyUsd: number;
  currentHealthyPct: number;
  dueSoon0to5Usd: number;
  dueSoon0to5Count: number;
  dueSoonPct: number;
  overdueMoraUsd: number;
  overdueMoraCount: number;
  moraPct: number;
  collectedTodayUsd: number;
  receiptsTodayCount: number;
  pendingFollowUpsCount: number;
  priorityInvoices: ExecutiveSummaryPriorityInvoice[];
  // 3. Fuerza de Campo y Telemetría
  totalAgentsCount: number;
  onlineAgentsCount: number;
  completedVisitsToday: number;
  totalVisitsToday: number;
  visitCompliancePct: number;
  totalKmToday: number;
  executiveRows: ExecutiveSummaryAgentRow[];
  // 4. Riesgos y Plataforma
  openGpsFraudCount: number;
  openOperationalAlertsCount: number;
  totalCriticalAlertsCount: number;
  apiSemaphore: 'CONNECTED' | 'CONTINGENCY' | 'UNCONFIGURED';
}

export interface ComputeExecutiveSummaryInput {
  scopeLabel: string;
  scopedClients: ClientPortfolioRecord[];
  scopedInvoices: ReceivableInvoiceRecord[];
  scopedAgents: AgentRealTimeState[];
  operationalAlerts: SuspiciousAlert[];
  gpsFraudAlerts: GpsFraudAlertRecord[];
  committedOpportunities?: Record<string, string>;
  apiSemaphore: 'CONNECTED' | 'CONTINGENCY' | 'UNCONFIGURED';
  todayIso?: string;
}

function safePositive(val: unknown): number {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function safePercent(part: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const pct = (Math.max(0, part) / total) * 100;
  return Math.min(100, Math.max(0, Math.round(pct)));
}

export function computeExecutiveSummaryData(
  input: ComputeExecutiveSummaryInput
): ExecutiveSummaryData {
  const {
    scopeLabel,
    scopedClients,
    scopedInvoices,
    scopedAgents,
    operationalAlerts,
    gpsFraudAlerts,
    committedOpportunities = {},
    apiSemaphore,
  } = input;

  const todayIso = input.todayIso || new Date().toISOString().slice(0, 10);

  // 1. Comercial 12M + Mix Latina vs Induless + Fuga & Expansión
  let totalSales12MUsd = 0;
  let latinaSales12MUsd = 0;
  let indulessSales12MUsd = 0;
  let churnRiskClientsCount = 0;
  let activeClientsCount = 0;

  for (const client of scopedClients) {
    if (client.estadoAtencion === 'EN_RIESGO_FUGA') {
      churnRiskClientsCount += 1;
    } else {
      activeClientsCount += 1;
    }
    for (const p of client.purchases12M || []) {
      const amt = safePositive(p.totalSalesUsd12M);
      totalSales12MUsd += amt;
      if (p.brand === 'INDULESS') {
        indulessSales12MUsd += amt;
      } else {
        latinaSales12MUsd += amt;
      }
    }
  }

  const latinaSharePct =
    totalSales12MUsd > 0 ? safePercent(latinaSales12MUsd, totalSales12MUsd) : 0;
  const indulessSharePct =
    totalSales12MUsd > 0 ? Math.max(0, 100 - latinaSharePct) : 0;

  let totalValueAtRiskMonthlyUsd = 0;
  let totalExpansionMonthlyUsd = 0;
  let topProducts12M: ExecutiveSummaryTopProduct[] = [];

  if (scopedClients.length > 0) {
    const virtualClient = buildConsolidatedPortfolioVirtualClient(scopedClients);
    const intel = analyzeSubgroupAndChurnIntelligence(virtualClient, committedOpportunities);
    totalValueAtRiskMonthlyUsd = safePositive(intel.totalValueAtRiskUsd);
    totalExpansionMonthlyUsd = safePositive(intel.totalSubgroupExpansionMonthlyUsd);

    const ranked = rankAndFilterClientPurchases12M(
      virtualClient.purchases12M,
      'VALOR_DESC',
      'TODOS',
      'TODOS'
    );
    topProducts12M = ranked.items.slice(0, 4).map((item) => ({
      sku: item.sku,
      productName: item.productName,
      brand: item.brand,
      subgrupo: item.subgrupo,
      totalSalesUsd12M: safePositive(item.totalSalesUsd12M),
      totalQuantity12M: safePositive(item.totalQuantity12M),
      unitLabel: item.unitLabel || 'und',
      sharePercent: safePercent(item.totalSalesUsd12M, ranked.totals.totalSalesUsd),
    }));
  }

  // 2. Salud de Cartera y Cobranza (reconciliado 100% con vencimiento real de cada factura)
  let totalPortfolioUsd = 0;
  let overdueMoraUsd = 0;
  let overdueMoraCount = 0;
  let dueSoon0to5Usd = 0;
  let dueSoon0to5Count = 0;
  let currentHealthyUsd = 0;
  let pendingInvoicesCount = 0;
  let collectedTodayFromInvoicesUsd = 0;
  let receiptsTodayCount = 0;
  let pendingFollowUpsCount = 0;

  const urgentInvoiceCandidates: ExecutiveSummaryPriorityInvoice[] = [];

  for (const inv of scopedInvoices) {
    const balance = safePositive(inv.pendingBalanceUsd);
    if (balance > 0) {
      pendingInvoicesCount += 1;
      totalPortfolioUsd += balance;

      let statusTag: ExecutiveSummaryPriorityInvoice['statusTag'];
      if (inv.daysToMaturity < 0) {
        statusTag = 'MORA';
        overdueMoraUsd += balance;
        overdueMoraCount += 1;
      } else if (inv.daysToMaturity <= 5) {
        statusTag = 'CRITICA_0_5';
        dueSoon0to5Usd += balance;
        dueSoon0to5Count += 1;
      } else {
        statusTag = 'VIGENTE';
        currentHealthyUsd += balance;
      }

      urgentInvoiceCandidates.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        clientName: inv.clientName,
        executiveName: inv.executiveName,
        pendingBalanceUsd: balance,
        daysToMaturity: inv.daysToMaturity,
        dueDate: inv.dueDate,
        statusTag,
      });
    }

    const followUps = inv.followUps || [];
    let hasManagementToday = false;
    let hasPromiseToday = false;

    for (const f of followUps) {
      const createdDate = (f.createdAt || '').slice(0, 10);
      const isToday = createdDate === todayIso;
      if (isToday) hasManagementToday = true;

      const isPayment = Boolean(f.isActualPayment) || isActualPaymentCollectionStatus(f.status);
      if (!isPayment && f.promiseDate === todayIso && balance > 0) {
        hasPromiseToday = true;
      }
      if (isPayment && isToday) {
        collectedTodayFromInvoicesUsd += safePositive(f.committedOrPaidAmountUsd);
        if (f.officialReceiptCode || f.receiptNumber) {
          receiptsTodayCount += 1;
        }
      }
    }

    if (balance > 0 && ((inv.daysToMaturity <= 0 && !hasManagementToday) || hasPromiseToday)) {
      pendingFollowUpsCount += 1;
    }
  }

  const moraPct = safePercent(overdueMoraUsd, totalPortfolioUsd);
  const dueSoonPct = safePercent(dueSoon0to5Usd, totalPortfolioUsd);
  const currentHealthyPct =
    totalPortfolioUsd > 0 ? Math.max(0, 100 - moraPct - dueSoonPct) : 0;

  // Ordenar facturas prioritarias: primero en mora (más vencidas / mayor saldo), luego críticas 0-5d
  urgentInvoiceCandidates.sort((a, b) => {
    const rank = (s: ExecutiveSummaryPriorityInvoice['statusTag']) =>
      s === 'MORA' ? 0 : s === 'CRITICA_0_5' ? 1 : 2;
    if (rank(a.statusTag) !== rank(b.statusTag)) {
      return rank(a.statusTag) - rank(b.statusTag);
    }
    if (a.daysToMaturity !== b.daysToMaturity) {
      return a.daysToMaturity - b.daysToMaturity;
    }
    return b.pendingBalanceUsd - a.pendingBalanceUsd;
  });

  const priorityInvoices = urgentInvoiceCandidates.slice(0, 4);

  // 3. Fuerza de Campo y Telemetría (100% alineado con AdminSupervisorDashboard)
  let onlineAgentsCount = 0;
  let completedVisitsToday = 0;
  let totalVisitsToday = 0;
  let totalKmToday = 0;
  let salesTodayUsd = 0;
  let fieldVisitsCollectedTodayUsd = 0;

  const executiveRows: ExecutiveSummaryAgentRow[] = scopedAgents.map((agent) => {
    const isOnline =
      agent.currentStatus === 'activo_ruta' ||
      agent.currentStatus === 'en_cliente' ||
      agent.currentStatus === 'pausa_almuerzo' ||
      agent.currentStatus === 'detenido_alerta';
    if (isOnline) onlineAgentsCount += 1;

    const totalV = agent.visits.length;
    const completedVisits = agent.visits.filter((v) => v.status === 'completada');
    const completedV = completedVisits.length;
    const agentSales = completedVisits.reduce(
      (sum, v) => sum + safePositive(v.orderAmount),
      0
    );
    const agentCollections = completedVisits.reduce(
      (sum, v) => sum + safePositive(v.collectedAmount),
      0
    );
    const km = Number(safePositive(agent.todayKm).toFixed(1));

    completedVisitsToday += completedV;
    totalVisitsToday += totalV;
    totalKmToday += km;
    salesTodayUsd += agentSales;
    fieldVisitsCollectedTodayUsd += agentCollections;

    return {
      agentId: agent.user.id,
      name: agent.user.name,
      zone: agent.user.zone || 'Sin zona',
      roleLabel: agent.user.role === 'TRANSPORTISTA' ? 'Transportista' : 'Ventas',
      isOnline,
      status: agent.currentStatus,
      battery: Math.round(safePositive(agent.battery)),
      completedVisits: completedV,
      totalVisits: totalV,
      compliancePct: safePercent(completedV, totalV),
      salesTodayUsd: agentSales,
      collectedTodayUsd: agentCollections,
      kmToday: km,
    };
  });

  const collectedTodayUsd = collectedTodayFromInvoicesUsd + fieldVisitsCollectedTodayUsd;

  executiveRows.sort((a, b) => {
    if (b.salesTodayUsd !== a.salesTodayUsd) return b.salesTodayUsd - a.salesTodayUsd;
    if (b.collectedTodayUsd !== a.collectedTodayUsd) return b.collectedTodayUsd - a.collectedTodayUsd;
    return b.kmToday - a.kmToday;
  });

  // 4. Alertas y Riesgos Activos
  const scopedAgentIds = new Set(scopedAgents.map((a) => a.user.id));
  const openGpsFraudCount = gpsFraudAlerts.filter(
    (a) => !a.acknowledgedBySupervisor && (scopedAgentIds.size === 0 || scopedAgentIds.has(a.executiveId))
  ).length;
  const openOperationalAlertsCount = operationalAlerts.filter(
    (a) => !a.resolved && (scopedAgentIds.size === 0 || scopedAgentIds.has(a.agentId))
  ).length;

  return {
    generatedAtIso: new Date().toISOString(),
    scopeLabel: scopeLabel || 'Consolidado Nacional',
    totalSales12MUsd: Number(totalSales12MUsd.toFixed(2)),
    latinaSales12MUsd: Number(latinaSales12MUsd.toFixed(2)),
    latinaSharePct,
    indulessSales12MUsd: Number(indulessSales12MUsd.toFixed(2)),
    indulessSharePct,
    salesTodayUsd: Number(salesTodayUsd.toFixed(2)),
    totalClientsCount: scopedClients.length,
    activeClientsCount,
    churnRiskClientsCount,
    totalValueAtRiskMonthlyUsd: Number(totalValueAtRiskMonthlyUsd.toFixed(2)),
    totalExpansionMonthlyUsd: Number(totalExpansionMonthlyUsd.toFixed(2)),
    topProducts12M,
    totalPortfolioUsd: Number(totalPortfolioUsd.toFixed(2)),
    pendingInvoicesCount,
    currentHealthyUsd: Number(currentHealthyUsd.toFixed(2)),
    currentHealthyPct,
    dueSoon0to5Usd: Number(dueSoon0to5Usd.toFixed(2)),
    dueSoon0to5Count,
    dueSoonPct,
    overdueMoraUsd: Number(overdueMoraUsd.toFixed(2)),
    overdueMoraCount,
    moraPct,
    collectedTodayUsd: Number(collectedTodayUsd.toFixed(2)),
    receiptsTodayCount,
    pendingFollowUpsCount,
    priorityInvoices,
    totalAgentsCount: scopedAgents.length,
    onlineAgentsCount,
    completedVisitsToday,
    totalVisitsToday,
    visitCompliancePct: safePercent(completedVisitsToday, totalVisitsToday),
    totalKmToday: Number(totalKmToday.toFixed(1)),
    executiveRows,
    openGpsFraudCount,
    openOperationalAlertsCount,
    totalCriticalAlertsCount: openGpsFraudCount + openOperationalAlertsCount,
    apiSemaphore,
  };
}
