/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor puro del "Hub de Control Vital" de GEO LATINA.
 * Calcula estrictamente las 3 tarjetas críticas y accionables según `activeProfileId`
 * y `rolePermissionsConfig`, garantizando aislamiento por rol, jerarquía por excepción
 * y cero ruido visual o fugas de información entre perfiles.
 */

import { AgentRealTimeState, SuspiciousAlert } from '../types';
import {
  ClientPortfolioRecord,
  ReceivableInvoiceRecord,
  analyzeSubgroupAndChurnIntelligence,
  buildConsolidatedPortfolioVirtualClient,
  calculateReceivablesKpis,
  isActualPaymentCollectionStatus,
} from './commercialIntelligenceEngine';
import { GpsFraudAlertRecord } from './geoIntegrityGuard';
import {
  PermissionKey,
  ProfilePermissionsSet,
  SystemProfileId,
} from './rolePermissionsEngine';
import { getVisitActivitiesList } from './routeActivityEngine';

export type VitalHubCardSeverity = 'neutral' | 'warning' | 'critical';

export type VitalHubCardActionType =
  | 'FOCUS_MAP_GPS'
  | 'OPEN_REGISTER_VISIT'
  | 'OPEN_URGENT_RECEIVABLES'
  | 'OPEN_ALL_RECEIVABLES'
  | 'OPEN_CHURN_INTELLIGENCE'
  | 'OPEN_PORTFOLIO_ANALYSIS'
  | 'OPEN_GPS_FRAUD'
  | 'OPEN_ALERTS_DRAWER'
  | 'OPEN_TIC_CONFIG'
  | 'OPEN_UI_BUILDER'
  | 'OPEN_EXECUTIVE_SUMMARY'
  | 'OPEN_PLATFORM_STATUS'
  | 'OPEN_CRITICAL_ALERTS';

export type VitalHubCardIconKey =
  | 'gps'
  | 'visit'
  | 'urgent'
  | 'team'
  | 'shield'
  | 'risk'
  | 'wallet'
  | 'receipt'
  | 'followup'
  | 'chart'
  | 'server'
  | 'sparkles';

export interface VitalHubCardModel {
  id: string;
  permissionKey: PermissionKey;
  label: string;
  primaryValue: string;
  subtitle: string;
  severity: VitalHubCardSeverity;
  actionType: VitalHubCardActionType;
  iconKey: VitalHubCardIconKey;
}

export interface ComputeVitalHubInput {
  activeProfileId: SystemProfileId;
  activePermissions: ProfilePermissionsSet;
  scopedClients: ClientPortfolioRecord[];
  scopedInvoices: ReceivableInvoiceRecord[];
  scopedAgents: AgentRealTimeState[];
  activeAgentForMobile?: AgentRealTimeState | null;
  operationalAlerts: SuspiciousAlert[];
  gpsFraudAlerts: GpsFraudAlertRecord[];
  committedOpportunities?: Record<string, string>;
  apiSemaphore: 'CONNECTED' | 'CONTINGENCY' | 'UNCONFIGURED';
  isGpsLiveActive: boolean;
  gpsPermissionDenied: boolean;
  todayIso?: string;
}

export interface VitalHubComputationResult {
  enabled: boolean;
  profileId: SystemProfileId;
  cards: VitalHubCardModel[];
}

export const VITAL_HUB_COLLAPSE_KEY_PREFIX = 'geolatina_vital_hub_collapsed_v1_';

export function formatUsdCompact(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (safe >= 1_000_000) {
    return `$${(safe / 1_000_000).toFixed(2)}M`;
  }
  if (safe >= 10_000) {
    return `$${(safe / 1_000).toFixed(1)}k`;
  }
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getVitalHubCollapseStorageKey(username: string): string {
  const clean = (username || 'anon').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  return `${VITAL_HUB_COLLAPSE_KEY_PREFIX}${clean}`;
}

export function loadVitalHubCollapsedPreference(
  username: string,
  storage?: Pick<Storage, 'getItem'>
): boolean {
  const target = storage || (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return false;
  try {
    return target.getItem(getVitalHubCollapseStorageKey(username)) === 'true';
  } catch {
    return false;
  }
}

export function saveVitalHubCollapsedPreference(
  username: string,
  collapsed: boolean,
  storage?: Pick<Storage, 'setItem'>
): void {
  const target = storage || (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(getVitalHubCollapseStorageKey(username), collapsed ? 'true' : 'false');
  } catch {
    // noop
  }
}

interface PortfolioVitalMetrics {
  totalSales12MUsd: number;
  churnClientsCount: number;
  totalValueAtRiskUsd: number;
  totalExpansionOpportunityUsd: number;
}

function computePortfolioVitalMetrics(
  clients: ClientPortfolioRecord[],
  committedOpportunities: Record<string, string>
): PortfolioVitalMetrics {
  let totalSales12MUsd = 0;
  let churnClientsCount = 0;

  for (const client of clients) {
    if (client.estadoAtencion === 'EN_RIESGO_FUGA') {
      churnClientsCount += 1;
    }
    for (const purchase of client.purchases12M || []) {
      totalSales12MUsd += purchase.totalSalesUsd12M || 0;
    }
  }

  if (clients.length === 0) {
    return {
      totalSales12MUsd: 0,
      churnClientsCount: 0,
      totalValueAtRiskUsd: 0,
      totalExpansionOpportunityUsd: 0,
    };
  }

  const virtualClient = buildConsolidatedPortfolioVirtualClient(clients);
  const intel = analyzeSubgroupAndChurnIntelligence(virtualClient, committedOpportunities);

  return {
    totalSales12MUsd,
    churnClientsCount,
    totalValueAtRiskUsd: intel.totalValueAtRiskUsd,
    totalExpansionOpportunityUsd: intel.totalSubgroupExpansionMonthlyUsd,
  };
}

interface CollectionsVitalMetrics {
  totalPortfolioUsd: number;
  overdueMoraUsd: number;
  overdueMoraCount: number;
  criticalTodayOrOverdueUsd: number;
  criticalTodayOrOverdueCount: number;
  promisesDueTodayCount: number;
  collectedTodayUsd: number;
  receiptsTodayCount: number;
  pendingFollowUpsCount: number;
}

function computeCollectionsVitalMetrics(
  invoices: ReceivableInvoiceRecord[],
  todayIso: string
): CollectionsVitalMetrics {
  const kpis = calculateReceivablesKpis(invoices);

  let criticalTodayOrOverdueUsd = 0;
  let criticalTodayOrOverdueCount = 0;
  let promisesDueTodayCount = 0;
  let collectedTodayUsd = 0;
  let receiptsTodayCount = 0;
  let pendingFollowUpsCount = 0;

  for (const inv of invoices) {
    const balance = Math.max(0, inv.pendingBalanceUsd || 0);
    const followUps = inv.followUps || [];

    const hasPromiseToday = followUps.some(
      (f) => f.promiseDate === todayIso && !f.isActualPayment && !isActualPaymentCollectionStatus(f.status)
    );
    if (hasPromiseToday && balance > 0) {
      promisesDueTodayCount += 1;
    }

    if (balance > 0 && (inv.daysToMaturity <= 5 || hasPromiseToday)) {
      criticalTodayOrOverdueUsd += balance;
      criticalTodayOrOverdueCount += 1;
    }

    let hasManagementToday = false;
    for (const f of followUps) {
      const createdDate = (f.createdAt || '').slice(0, 10);
      const isToday = createdDate === todayIso;
      if (isToday) {
        hasManagementToday = true;
      }
      const isPayment = Boolean(f.isActualPayment) || isActualPaymentCollectionStatus(f.status);
      if (isPayment && isToday) {
        collectedTodayUsd += Math.max(0, f.committedOrPaidAmountUsd || 0);
        if (f.officialReceiptCode || f.receiptNumber) {
          receiptsTodayCount += 1;
        }
      }
    }

    // Seguimiento pendiente: factura en mora/vence hoy sin gestión hoy, o promesa de pago para hoy pendiente
    if (balance > 0 && ((inv.daysToMaturity <= 0 && !hasManagementToday) || hasPromiseToday)) {
      pendingFollowUpsCount += 1;
    }
  }

  return {
    totalPortfolioUsd: kpis.totalPortfolioUsd,
    overdueMoraUsd: kpis.overdueMoraUsd,
    overdueMoraCount: kpis.overdueMoraCount,
    criticalTodayOrOverdueUsd,
    criticalTodayOrOverdueCount,
    promisesDueTodayCount,
    collectedTodayUsd,
    receiptsTodayCount,
    pendingFollowUpsCount,
  };
}

/**
 * Calcula las tarjetas vitales (máximo 3) para el perfil activo respetando:
 * - Switch maestro `hubControlVitalHabilitado`
 * - Switches individuales por tarjeta de `rolePermissionsConfig`
 * - Aislamiento estricto por perfil (cero fugas de datos de TIC/API/otros roles)
 * - Jerarquía visual por excepción (neutral si todo está normal; warning/critical solo ante acción)
 */
export function computeVitalHubCards(
  input: ComputeVitalHubInput
): VitalHubComputationResult {
  const {
    activeProfileId,
    activePermissions,
    scopedClients,
    scopedInvoices,
    scopedAgents,
    activeAgentForMobile,
    operationalAlerts,
    gpsFraudAlerts,
    committedOpportunities = {},
    apiSemaphore,
    isGpsLiveActive,
    gpsPermissionDenied,
    todayIso = new Date().toISOString().slice(0, 10),
  } = input;

  if (!activePermissions.hubControlVitalHabilitado) {
    return {
      enabled: false,
      profileId: activeProfileId,
      cards: [],
    };
  }

  const cards: VitalHubCardModel[] = [];

  if (activeProfileId === 'EJECUTIVO_VENTAS') {
    const agent = activeAgentForMobile || scopedAgents[0] || null;
    const isShiftActive =
      agent !== null &&
      (agent.currentStatus === 'activo_ruta' || agent.currentStatus === 'en_cliente');

    // 1. Estado de mi ruta / GPS (SIN detalles de servidor ni API)
    if (activePermissions.hubEjecutivoGps) {
      if (gpsPermissionDenied || !isGpsLiveActive) {
        cards.push({
          id: 'ej-gps',
          permissionKey: 'hubEjecutivoGps',
          label: 'Mi ruta / GPS',
          primaryValue: 'GPS Inactivo',
          subtitle: 'Activa el permiso de ubicación',
          severity: 'critical',
          actionType: 'FOCUS_MAP_GPS',
          iconKey: 'gps',
        });
      } else if (isShiftActive) {
        cards.push({
          id: 'ej-gps',
          permissionKey: 'hubEjecutivoGps',
          label: 'Mi ruta / GPS',
          primaryValue: 'GPS Activo',
          subtitle: `Seguimiento en vivo · ${Math.round(agent?.speed || 0)} km/h`,
          severity: 'neutral',
          actionType: 'FOCUS_MAP_GPS',
          iconKey: 'gps',
        });
      } else {
        cards.push({
          id: 'ej-gps',
          permissionKey: 'hubEjecutivoGps',
          label: 'Mi ruta / GPS',
          primaryValue: 'GPS Listo',
          subtitle: 'Inicia tu jornada para registrar ruta',
          severity: 'warning',
          actionType: 'FOCUS_MAP_GPS',
          iconKey: 'gps',
        });
      }
    }

    // 2. Visita activa / Avance del día (con desglose multi-actividad: Venta / Cobranza / Visita)
    if (activePermissions.hubEjecutivoVisitaAvance) {
      const visits = agent?.visits || [];
      const activeVisit = visits.find((v) => v.status === 'en_visita');
      const completedVisits = visits.filter((v) => v.status === 'completada');
      const completedCount = completedVisits.length;

      let ventaCount = 0;
      let cobroCount = 0;
      let visitaCount = 0;
      for (const cv of completedVisits) {
        const acts = getVisitActivitiesList(cv);
        if (acts.includes('VENTA')) ventaCount += 1;
        if (acts.includes('COBRANZA')) cobroCount += 1;
        if (acts.includes('VISITA')) visitaCount += 1;
      }
      const activityParts: string[] = [];
      if (ventaCount > 0) activityParts.push(`${ventaCount} Vta`);
      if (cobroCount > 0) activityParts.push(`${cobroCount} Cob`);
      if (visitaCount > 0) activityParts.push(`${visitaCount} Vis`);
      const activitySummary = activityParts.join(' · ');

      cards.push({
        id: 'ej-visita',
        permissionKey: 'hubEjecutivoVisitaAvance',
        label: activeVisit ? 'Visita en curso' : 'Avance del día',
        primaryValue: activeVisit ? activeVisit.name : `${completedCount}/${visits.length} visitas`,
        subtitle: activeVisit
          ? `${completedCount}/${visits.length} hoy${activitySummary ? ` · ${activitySummary}` : ''} · Cerrar visita`
          : activitySummary
          ? `${activitySummary} · Toca para nueva visita`
          : 'Toca para iniciar nueva visita',
        severity: 'neutral',
        actionType: 'OPEN_REGISTER_VISIT',
        iconKey: 'visit',
      });
    }

    // 3. Urgencias de hoy (mi cartera)
    if (activePermissions.hubEjecutivoUrgenciasCartera) {
      const col = computeCollectionsVitalMetrics(scopedInvoices, todayIso);
      const port = computePortfolioVitalMetrics(scopedClients, committedOpportunities);
      const urgentCount = col.criticalTodayOrOverdueCount;
      const churnCount = port.churnClientsCount;

      if (urgentCount > 0) {
        cards.push({
          id: 'ej-urgencias',
          permissionKey: 'hubEjecutivoUrgenciasCartera',
          label: 'Urgencias de hoy',
          primaryValue: `${urgentCount} cobro${urgentCount === 1 ? '' : 's'} crítico${urgentCount === 1 ? '' : 's'}`,
          subtitle:
            churnCount > 0
              ? `${churnCount} cliente${churnCount === 1 ? '' : 's'} en alerta de fuga`
              : `${formatUsdCompact(col.criticalTodayOrOverdueUsd)} por gestionar hoy`,
          severity: col.overdueMoraCount > 0 ? 'critical' : 'warning',
          actionType: 'OPEN_URGENT_RECEIVABLES',
          iconKey: 'urgent',
        });
      } else if (churnCount > 0) {
        cards.push({
          id: 'ej-urgencias',
          permissionKey: 'hubEjecutivoUrgenciasCartera',
          label: 'Urgencias de hoy',
          primaryValue: `${churnCount} en fuga`,
          subtitle: 'Clientes prioritarios sin compra reciente',
          severity: 'warning',
          actionType: 'OPEN_CHURN_INTELLIGENCE',
          iconKey: 'urgent',
        });
      } else {
        cards.push({
          id: 'ej-urgencias',
          permissionKey: 'hubEjecutivoUrgenciasCartera',
          label: 'Urgencias de hoy',
          primaryValue: 'Cartera al día',
          subtitle: 'Sin promesas vencidas ni fugas críticas',
          severity: 'neutral',
          actionType: 'OPEN_URGENT_RECEIVABLES',
          iconKey: 'urgent',
        });
      }
    }
  } else if (activeProfileId === 'SUPERVISOR_ZONA') {
    const scopedAgentIds = new Set(scopedAgents.map((a) => a.user.id));

    // 1. Equipo en ruta (solo zona asignada)
    if (activePermissions.hubSupervisorEquipoRuta) {
      const activeCount = scopedAgents.filter(
        (a) => a.currentStatus === 'activo_ruta' || a.currentStatus === 'en_cliente'
      ).length;
      const inactiveCount = Math.max(0, scopedAgents.length - activeCount);

      cards.push({
        id: 'sup-equipo',
        permissionKey: 'hubSupervisorEquipoRuta',
        label: 'Equipo en ruta',
        primaryValue: `${activeCount}/${scopedAgents.length} activos`,
        subtitle:
          inactiveCount > 0
            ? `${inactiveCount} ejecutivo${inactiveCount === 1 ? '' : 's'} fuera de ruta`
            : 'Todo tu equipo operando en zona',
        severity:
          scopedAgents.length > 0 && activeCount === 0
            ? 'critical'
            : inactiveCount > 0
            ? 'warning'
            : 'neutral',
        actionType: 'FOCUS_MAP_GPS',
        iconKey: 'team',
      });
    }

    // 2. Alertas críticas de ubicación / Anti-fraude GPS (rojo SOLO si hay incidencias abiertas)
    if (activePermissions.hubSupervisorAlertasGps) {
      const openFraudZone = gpsFraudAlerts.filter(
        (a) => !a.acknowledgedBySupervisor && scopedAgentIds.has(a.executiveId)
      ).length;
      const openOpsZone = operationalAlerts.filter(
        (a) => !a.resolved && scopedAgentIds.has(a.agentId)
      ).length;
      const totalZoneAlerts = openFraudZone + openOpsZone;

      cards.push({
        id: 'sup-gps-alertas',
        permissionKey: 'hubSupervisorAlertasGps',
        label: 'Alertas GPS equipo',
        primaryValue: totalZoneAlerts > 0 ? `${totalZoneAlerts} abiertas` : '0 incidencias',
        subtitle:
          totalZoneAlerts > 0
            ? 'Incidencias de ubicación por revisar'
            : 'Telemetría de tu zona sin anomalías',
        severity: totalZoneAlerts > 0 ? 'critical' : 'neutral',
        actionType: 'OPEN_CRITICAL_ALERTS',
        iconKey: 'shield',
      });
    }

    // 3. Riesgo de zona (solo su zona)
    if (activePermissions.hubSupervisorRiesgoZona) {
      const col = computeCollectionsVitalMetrics(scopedInvoices, todayIso);
      const port = computePortfolioVitalMetrics(scopedClients, committedOpportunities);

      cards.push({
        id: 'sup-riesgo-zona',
        permissionKey: 'hubSupervisorRiesgoZona',
        label: 'Riesgo de zona',
        primaryValue:
          col.overdueMoraUsd > 0
            ? `${formatUsdCompact(col.overdueMoraUsd)} mora`
            : `${port.churnClientsCount} en fuga`,
        subtitle: `${port.churnClientsCount} clientes fuga · ${col.overdueMoraCount} facturas vencidas`,
        severity:
          col.overdueMoraCount > 0
            ? 'critical'
            : port.churnClientsCount > 0
            ? 'warning'
            : 'neutral',
        actionType: col.overdueMoraCount > 0 ? 'OPEN_URGENT_RECEIVABLES' : 'OPEN_CHURN_INTELLIGENCE',
        iconKey: 'risk',
      });
    }
  } else if (activeProfileId === 'COBRANZA_CARTERA') {
    const col = computeCollectionsVitalMetrics(scopedInvoices, todayIso);

    // 1. Por cobrar crítico / Vencido hoy (CERO GPS ni TIC)
    if (activePermissions.hubCobranzaVencidoHoy) {
      cards.push({
        id: 'cob-critico',
        permissionKey: 'hubCobranzaVencidoHoy',
        label: 'Por cobrar crítico',
        primaryValue: formatUsdCompact(col.criticalTodayOrOverdueUsd),
        subtitle: `${col.criticalTodayOrOverdueCount} facturas vencidas o por vencer`,
        severity:
          col.overdueMoraCount > 0
            ? 'critical'
            : col.criticalTodayOrOverdueCount > 0
            ? 'warning'
            : 'neutral',
        actionType: 'OPEN_URGENT_RECEIVABLES',
        iconKey: 'wallet',
      });
    }

    // 2. Recaudado hoy
    if (activePermissions.hubCobranzaRecaudadoHoy) {
      cards.push({
        id: 'cob-recaudado',
        permissionKey: 'hubCobranzaRecaudadoHoy',
        label: 'Recaudado hoy',
        primaryValue: formatUsdCompact(col.collectedTodayUsd),
        subtitle: `${col.receiptsTodayCount} recibo${col.receiptsTodayCount === 1 ? '' : 's'} PDF emitido${col.receiptsTodayCount === 1 ? '' : 's'} hoy`,
        severity: 'neutral',
        actionType: 'OPEN_ALL_RECEIVABLES',
        iconKey: 'receipt',
      });
    }

    // 3. Seguimientos pendientes
    if (activePermissions.hubCobranzaSeguimientosPendientes) {
      cards.push({
        id: 'cob-seguimientos',
        permissionKey: 'hubCobranzaSeguimientosPendientes',
        label: 'Seguimientos pendientes',
        primaryValue:
          col.pendingFollowUpsCount > 0 ? `${col.pendingFollowUpsCount} pendientes` : 'Al día',
        subtitle:
          col.pendingFollowUpsCount > 0
            ? 'Promesas sin gestión o envío WhatsApp'
            : 'Sin promesas atrasadas hoy',
        severity: col.pendingFollowUpsCount > 0 ? 'warning' : 'neutral',
        actionType: 'OPEN_URGENT_RECEIVABLES',
        iconKey: 'followup',
      });
    }
  } else if (activeProfileId === 'JEFE_VENTAS') {
    const col = computeCollectionsVitalMetrics(scopedInvoices, todayIso);
    const port = computePortfolioVitalMetrics(scopedClients, committedOpportunities);

    // 1. Salud comercial global (SIN TIC/API)
    if (activePermissions.hubJefeSaludComercial) {
      cards.push({
        id: 'jefe-salud',
        permissionKey: 'hubJefeSaludComercial',
        label: 'Salud comercial 12M',
        primaryValue: formatUsdCompact(port.totalSales12MUsd),
        subtitle: `Cartera por cobrar: ${formatUsdCompact(col.totalPortfolioUsd)}`,
        severity: 'neutral',
        actionType: 'OPEN_PORTFOLIO_ANALYSIS',
        iconKey: 'chart',
      });
    }

    // 2. Alerta de fuga y expansión
    if (activePermissions.hubJefeFugaExpansion) {
      cards.push({
        id: 'jefe-fuga-expansion',
        permissionKey: 'hubJefeFugaExpansion',
        label: 'Fuga y expansión',
        primaryValue: `${formatUsdCompact(port.totalValueAtRiskUsd)} riesgo`,
        subtitle: `Expansión Latina/Induless: +${formatUsdCompact(port.totalExpansionOpportunityUsd)}/mes`,
        severity: port.totalValueAtRiskUsd > 0 ? 'warning' : 'neutral',
        actionType: 'OPEN_CHURN_INTELLIGENCE',
        iconKey: 'risk',
      });
    }

    // 3. Incidencias críticas de supervisión
    if (activePermissions.hubJefeIncidenciasSupervision) {
      const escalatedOps = operationalAlerts.filter(
        (a) => !a.resolved && (a.severity === 'critica' || a.severity === 'alta')
      ).length;
      const openFraud = gpsFraudAlerts.filter((a) => !a.acknowledgedBySupervisor).length;
      const inactiveCriticalReps = scopedAgents.filter(
        (a) => a.currentStatus === 'inactivo' || a.currentStatus === 'cerrado_auto_9h'
      ).length;
      const totalEscalated = escalatedOps + openFraud + inactiveCriticalReps;

      cards.push({
        id: 'jefe-incidencias',
        permissionKey: 'hubJefeIncidenciasSupervision',
        label: 'Incidencias supervisión',
        primaryValue: totalEscalated > 0 ? `${totalEscalated} críticas` : 'Sin incidencias',
        subtitle:
          totalEscalated > 0
            ? `${escalatedOps + openFraud} alertas · ${inactiveCriticalReps} reps inactivos`
            : 'Operación comercial estable',
        severity: totalEscalated > 0 ? 'critical' : 'neutral',
        actionType: 'OPEN_CRITICAL_ALERTS',
        iconKey: 'shield',
      });
    }
  } else if (activeProfileId === 'SUPER_ADMIN') {
    const scopedAgentIds = new Set(scopedAgents.map((a) => a.user.id));
    const onlineGpsCount = scopedAgents.filter(
      (a) =>
        a.currentStatus === 'activo_ruta' ||
        a.currentStatus === 'en_cliente' ||
        a.currentStatus === 'pausa_almuerzo' ||
        a.currentStatus === 'detenido_alerta'
    ).length;

    // 1. Estado vital de plataforma (LatinaSoft + LatinaWebApi + Google Maps + GPS)
    if (activePermissions.hubAdminEstadoPlataforma) {
      if (apiSemaphore === 'CONNECTED') {
        cards.push({
          id: 'adm-plataforma',
          permissionKey: 'hubAdminEstadoPlataforma',
          label: 'Estado plataforma',
          primaryValue: 'Operativa',
          subtitle: `LatinaSoft · WebApi · ${onlineGpsCount}/${scopedAgents.length} GPS activos`,
          severity: 'neutral',
          actionType: 'OPEN_PLATFORM_STATUS',
          iconKey: 'server',
        });
      } else if (apiSemaphore === 'CONTINGENCY') {
        cards.push({
          id: 'adm-plataforma',
          permissionKey: 'hubAdminEstadoPlataforma',
          label: 'Estado plataforma',
          primaryValue: 'Contingencia',
          subtitle: `Respaldo local · ${onlineGpsCount}/${scopedAgents.length} GPS activos`,
          severity: 'warning',
          actionType: 'OPEN_PLATFORM_STATUS',
          iconKey: 'server',
        });
      } else {
        cards.push({
          id: 'adm-plataforma',
          permissionKey: 'hubAdminEstadoPlataforma',
          label: 'Estado plataforma',
          primaryValue: 'Sin enlace API',
          subtitle: 'Configurar conexión LatinaWebApi',
          severity: 'critical',
          actionType: 'OPEN_PLATFORM_STATUS',
          iconKey: 'server',
        });
      }
    }

    // 2. Alertas críticas del sistema (100% reconciliado con CriticalAlertsModal y cascada ERP)
    if (activePermissions.hubAdminAlertasSistema) {
      const openFraud = activePermissions.verAlertasGpsAntifraude
        ? gpsFraudAlerts.filter(
            (a) =>
              !a.acknowledgedBySupervisor &&
              (scopedAgentIds.size === 0 || scopedAgentIds.has(a.executiveId))
          ).length
        : 0;
      const openOps = operationalAlerts.filter(
        (a) =>
          !a.resolved &&
          (scopedAgentIds.size === 0 || scopedAgentIds.has(a.agentId))
      ).length;
      const totalSystemAlerts = openFraud + openOps;

      cards.push({
        id: 'adm-alertas',
        permissionKey: 'hubAdminAlertasSistema',
        label: 'Alertas críticas',
        primaryValue:
          totalSystemAlerts > 0
            ? `${totalSystemAlerts} ${totalSystemAlerts === 1 ? 'activa' : 'activas'}`
            : '0 alertas',
        subtitle:
          totalSystemAlerts > 0
            ? `${openFraud} anti-fraude GPS · ${openOps} en ruta`
            : 'Sin eventos prioritarios abiertos',
        severity: totalSystemAlerts > 0 ? 'critical' : 'neutral',
        actionType: 'OPEN_CRITICAL_ALERTS',
        iconKey: 'shield',
      });
    }

    // 3. Resumen ejecutivo rápido (Ventas 12M + Cartera + Morosidad -> Abre Modal Resumen Ejecutivo)
    if (activePermissions.hubAdminResumenEjecutivo) {
      const col = computeCollectionsVitalMetrics(scopedInvoices, todayIso);
      const port = computePortfolioVitalMetrics(scopedClients, committedOpportunities);

      cards.push({
        id: 'adm-resumen',
        permissionKey: 'hubAdminResumenEjecutivo',
        label: 'Resumen ejecutivo',
        primaryValue: formatUsdCompact(port.totalSales12MUsd),
        subtitle: `Cartera ${formatUsdCompact(col.totalPortfolioUsd)} · Mora ${formatUsdCompact(col.overdueMoraUsd)}`,
        severity: 'neutral',
        actionType: 'OPEN_EXECUTIVE_SUMMARY',
        iconKey: 'sparkles',
      });
    }
  }

  return {
    enabled: cards.length > 0,
    profileId: activeProfileId,
    cards,
  };
}
