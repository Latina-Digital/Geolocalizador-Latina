/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de Sincronización en Tiempo Real (Web / Android / iOS) y Estado Operativo Desde Cero
 * GEOLATINA — Industrial Latina S.A.
 *
 * Mantiene el estado operativo real sincronizado con el servidor central mediante eventos
 * idempotentes (SSE + REST) y provee fábricas puras para crear clientes, facturas y registros
 * reales partiendo desde 0 (sin datos ficticios ni modo prueba).
 */

import { AgentRealTimeState, ClientVisit, CustomGeofence, SuspiciousAlert, User } from '../types';
import {
  ClientPortfolioRecord,
  CollectionFollowUpEntry,
  ReceivableInvoiceRecord,
  RegisterInvoiceFollowUpParams,
  applyCollectionPaymentToClientPortfolio,
  applyInvoiceFollowUpToCollection,
} from './commercialIntelligenceEngine';
import {
  ClientDataUpdatePayload,
  applyClientUpdateToAgents,
  applyClientUpdateToInvoices,
  applyClientUpdateToPortfolio,
  normalizeToOfficialClientType,
} from './clientCatalogEngine';
import { GeoAuditLogEntry } from './geoAuditLogger';
import { GpsFraudAlertRecord } from './geoIntegrityGuard';
import { getSafeLocalStorage } from './safeBrowserStorage';

export const PRODUCTION_ZERO_BOOT_KEY = 'geolatina_production_zero_boot_v1';

export const LEGACY_DEMO_CACHE_KEYS = [
  'geo_latina_agents',
  'geo_latina_alerts',
  'geo_latina_geofences',
  'geolatina_erp_portfolio_v2',
  'geolatina_erp_collections_v1',
  'geolatina_erp_commitments_v1',
  'geolatina_audit_logs',
  'geolatina_gps_fraud_alerts',
] as const;

export const ALLOWED_REALTIME_EVENT_TYPES = [
  'AGENT_UPSERT',
  'VISIT_UPSERT',
  'GPS_POINT',
  'CLIENT_UPSERT',
  'CLIENT_UPDATE',
  'INVOICE_UPSERT',
  'INVOICE_FOLLOWUP',
  'ALERT_UPSERT',
  'ALERT_RESOLVE',
  'GEOFENCE_UPSERT',
  'GEOFENCE_DELETE',
  'AUDIT_APPEND',
  'FRAUD_APPEND',
  'FRAUD_ACK',
  'OPPORTUNITY_COMMIT',
  'STATE_RESET',
] as const;

export type RealtimeSyncEventType = (typeof ALLOWED_REALTIME_EVENT_TYPES)[number];

export interface RealtimeSyncEnvelope {
  eventId: string;
  clientId: string;
  eventType: RealtimeSyncEventType;
  timestamp: string;
  payload: any;
}

export interface LiveOperationsSnapshot {
  mode: 'PRODUCTION_ZERO';
  revision: number;
  updatedAt: string;
  startedAt: string;
  connectedClients?: number;
  agents: Record<string, AgentRealTimeState>;
  clients: ClientPortfolioRecord[];
  invoices: ReceivableInvoiceRecord[];
  alerts: SuspiciousAlert[];
  geofences: CustomGeofence[];
  committedOpportunities: Record<string, string>;
  auditLogs: GeoAuditLogEntry[];
  gpsFraudAlerts: GpsFraudAlertRecord[];
}

export function createEmptyProductionSnapshot(nowIso: string = new Date().toISOString()): LiveOperationsSnapshot {
  return {
    mode: 'PRODUCTION_ZERO',
    revision: 0,
    updatedAt: nowIso,
    startedAt: nowIso,
    connectedClients: 0,
    agents: {},
    clients: [],
    invoices: [],
    alerts: [],
    geofences: [],
    committedOpportunities: {},
    auditLogs: [],
    gpsFraudAlerts: [],
  };
}

/**
 * Crea un contenedor operativo en espera (0 visitas, 0 km, 0 ventas) para renderizar
 * el mapa y los modales sin errores cuando el sistema arranca en 0 antes del primer registro.
 */
export function createStandbyAgentForUser(user: User): AgentRealTimeState {
  return {
    user: {
      ...user,
      assignedVehicle: user.assignedVehicle || 'Sin unidad activa en ruta',
      shiftActive: false,
    },
    currentLocation: { lat: -2.1709, lng: -79.9224 },
    speed: 0,
    battery: 100,
    gpsSignal: 'excelente',
    lastPing: 'Sin registros aún',
    todayKm: 0,
    currentStatus: 'inactivo',
    routeHistory: [],
    visits: [],
    assignedGeofence: {
      id: `geo-base-${user.id}`,
      name: user.zone || 'Matriz Guayaquil',
      center: { lat: -2.1709, lng: -79.9224 },
      radiusKm: 12,
    },
  };
}

/**
 * Purga una sola vez los cachés demo heredados del navegador para garantizar inicio real desde 0,
 * preservando la sesión de usuario, configuración TIC/API y permisos configurados.
 */
export function purgeLegacyDemoCachesOnce(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): boolean {
  try {
    const target = storage ?? getSafeLocalStorage();
    if (!target) return false;
    if (target.getItem(PRODUCTION_ZERO_BOOT_KEY) === '1') {
      return false;
    }
    for (const key of LEGACY_DEMO_CACHE_KEYS) {
      target.removeItem(key);
    }
    target.setItem(PRODUCTION_ZERO_BOOT_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

export interface CreateRealClientInput {
  nombreComercial: string;
  razonSocial?: string;
  ruc: string;
  tipoCliente: string;
  contactoNombre?: string;
  contactoTelefono?: string;
  direccion: string;
  ciudad?: string;
  sector?: string;
  zoneName?: string;
  cupoCreditoUsd?: number;
  supervisorId: string;
  supervisorName: string;
  executiveId: string;
  executiveName: string;
  lat?: number;
  lng?: number;
}

export function createNewRealClientRecord(
  input: CreateRealClientInput,
  now: Date = new Date()
): ClientPortfolioRecord {
  const cleanName = input.nombreComercial.trim();
  const cleanRazon = (input.razonSocial || cleanName).trim();
  const cleanRuc = input.ruc.trim();
  const officialType = normalizeToOfficialClientType(input.tipoCliente);
  const creditLimit = Math.max(0, Number(input.cupoCreditoUsd) || 0);
  const id = `cli-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    codigoLatinaSoft: `CLI-${cleanRuc.slice(-6) || now.getTime().toString().slice(-6)}`,
    ruc: cleanRuc,
    razonSocial: cleanRazon,
    nombreComercial: cleanName,
    ciudad: (input.ciudad || 'Guayaquil').trim(),
    sector: (input.sector || officialType).trim(),
    direccion: input.direccion.trim(),
    lat: typeof input.lat === 'number' && Number.isFinite(input.lat) ? input.lat : -2.1709,
    lng: typeof input.lng === 'number' && Number.isFinite(input.lng) ? input.lng : -79.9224,
    categoria: officialType,
    estadoAtencion: 'ACTIVO',
    cupoCreditoUsd: creditLimit,
    saldoDisponibleUsd: creditLimit,
    frecuenciaVisita: 'Quincenal',
    supervisorId: input.supervisorId,
    supervisorName: input.supervisorName,
    zoneName: (input.zoneName || 'Matriz Guayaquil').trim(),
    executiveId: input.executiveId,
    executiveName: input.executiveName,
    contactoNombre: (input.contactoNombre || '').trim(),
    contactoTelefono: (input.contactoTelefono || '').trim(),
    purchases12M: [],
  };
}

export interface CreateRealInvoiceInput {
  clientId?: string;
  clientName: string;
  clientRuc: string;
  invoiceNumber: string;
  issueDate?: string;
  dueDate: string;
  totalAmountUsd: number;
  pendingBalanceUsd?: number;
  creditTermDays?: number;
  supervisorId: string;
  supervisorName: string;
  executiveId: string;
  executiveName: string;
  zone?: string;
}

export function createNewRealInvoiceRecord(
  input: CreateRealInvoiceInput,
  now: Date = new Date()
): ReceivableInvoiceRecord {
  const total = Math.max(0.01, Number(input.totalAmountUsd) || 0);
  const pending =
    input.pendingBalanceUsd !== undefined
      ? Math.max(0, Math.min(total, Number(input.pendingBalanceUsd)))
      : total;
  const applied = Math.max(0, Number((total - pending).toFixed(2)));
  const issueDate = (input.issueDate || now.toISOString().split('T')[0]).trim();
  const dueDate = input.dueDate.trim();
  const dueMs = new Date(`${dueDate}T23:59:59`).getTime();
  const diffDays = Number.isFinite(dueMs)
    ? Math.ceil((dueMs - now.getTime()) / (24 * 3600 * 1000))
    : 0;

  return {
    id: `inv-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    invoiceNumber: input.invoiceNumber.trim(),
    clientId: (input.clientId || `cli-ext-${input.clientRuc.trim()}`).trim(),
    clientName: input.clientName.trim(),
    clientRuc: input.clientRuc.trim(),
    supervisorId: input.supervisorId,
    supervisorName: input.supervisorName,
    executiveId: input.executiveId,
    executiveName: input.executiveName,
    zoneName: (input.zone || 'Matriz Guayaquil').trim(),
    issueDate,
    dueDate,
    creditTermDays: Math.max(1, Number(input.creditTermDays) || 30),
    originalAmountUsd: total,
    appliedCreditsUsd: applied,
    pendingBalanceUsd: pending,
    daysToMaturity: diffDays,
    followUps: [],
  };
}

/**
 * Aplica de forma pura e idempotente un evento de sincronización en tiempo real sobre
 * el snapshot operativo (evita duplicados en reconexiones o reintentos).
 */
export function applyRealtimeEventToSnapshot(
  snapshot: LiveOperationsSnapshot,
  envelope: RealtimeSyncEnvelope
): LiveOperationsSnapshot {
  const nextBase: LiveOperationsSnapshot = {
    ...snapshot,
    revision: snapshot.revision + 1,
    updatedAt: envelope.timestamp || new Date().toISOString(),
  };

  const payload = envelope.payload || {};

  switch (envelope.eventType) {
    case 'STATE_RESET': {
      return {
        ...createEmptyProductionSnapshot(nextBase.updatedAt),
        revision: nextBase.revision,
        connectedClients: snapshot.connectedClients,
      };
    }

    case 'AGENT_UPSERT': {
      const agent: AgentRealTimeState | undefined = payload.agent;
      if (!agent?.user?.id) return snapshot;
      return {
        ...nextBase,
        agents: {
          ...snapshot.agents,
          [agent.user.id]: agent,
        },
      };
    }

    case 'VISIT_UPSERT': {
      const agentId = String(payload.agentId || '').trim();
      const visit: ClientVisit | undefined = payload.visit;
      if (!agentId || !visit?.id) return snapshot;
      const existingAgent = snapshot.agents[agentId];
      if (!existingAgent) return snapshot;

      const existsIdx = existingAgent.visits.findIndex((v) => v.id === visit.id);
      const updatedVisits =
        existsIdx >= 0
          ? existingAgent.visits.map((v, idx) => (idx === existsIdx ? visit : v))
          : [...existingAgent.visits, visit];

      return {
        ...nextBase,
        agents: {
          ...snapshot.agents,
          [agentId]: {
            ...existingAgent,
            currentLocation:
              typeof visit.lat === 'number' && typeof visit.lng === 'number'
                ? { lat: visit.lat, lng: visit.lng }
                : existingAgent.currentLocation,
            visits: updatedVisits,
          },
        },
      };
    }

    case 'GPS_POINT': {
      const agentId = String(payload.agentId || '').trim();
      const agentSnapshot: AgentRealTimeState | undefined = payload.agent;
      if (agentSnapshot?.user?.id) {
        return {
          ...nextBase,
          agents: {
            ...snapshot.agents,
            [agentSnapshot.user.id]: agentSnapshot,
          },
        };
      }
      if (!agentId || !snapshot.agents[agentId] || !payload.point) return snapshot;
      const ag = snapshot.agents[agentId];
      const pt = payload.point;
      const alreadyHas = ag.routeHistory.some((p) => p.timestamp === pt.timestamp);
      return {
        ...nextBase,
        agents: {
          ...snapshot.agents,
          [agentId]: {
            ...ag,
            currentLocation: { lat: pt.lat, lng: pt.lng },
            speed: typeof pt.speed === 'number' ? pt.speed : ag.speed,
            todayKm: typeof payload.todayKm === 'number' ? payload.todayKm : ag.todayKm,
            lastPing: 'En este instante',
            routeHistory: alreadyHas ? ag.routeHistory : [...ag.routeHistory, pt],
          },
        },
      };
    }

    case 'CLIENT_UPSERT': {
      const client: ClientPortfolioRecord | undefined = payload.client;
      if (!client?.id) return snapshot;
      const idx = snapshot.clients.findIndex(
        (c) => c.id === client.id || (client.ruc && c.ruc === client.ruc)
      );
      const nextClients =
        idx >= 0
          ? snapshot.clients.map((c, i) => (i === idx ? { ...c, ...client } : c))
          : [client, ...snapshot.clients];
      return {
        ...nextBase,
        clients: nextClients,
      };
    }

    case 'CLIENT_UPDATE': {
      const updatePayload: ClientDataUpdatePayload | undefined = payload.update;
      if (!updatePayload) return snapshot;
      return {
        ...nextBase,
        agents: applyClientUpdateToAgents(snapshot.agents, updatePayload),
        clients: applyClientUpdateToPortfolio(snapshot.clients, updatePayload),
        invoices: applyClientUpdateToInvoices(snapshot.invoices, updatePayload),
      };
    }

    case 'INVOICE_UPSERT': {
      const invoice: ReceivableInvoiceRecord | undefined = payload.invoice;
      if (!invoice?.id) return snapshot;
      const idx = snapshot.invoices.findIndex(
        (inv) =>
          inv.id === invoice.id ||
          (invoice.invoiceNumber && inv.invoiceNumber === invoice.invoiceNumber)
      );
      const nextInvoices =
        idx >= 0
          ? snapshot.invoices.map((inv, i) => (i === idx ? { ...inv, ...invoice } : inv))
          : [invoice, ...snapshot.invoices];
      return {
        ...nextBase,
        invoices: nextInvoices,
      };
    }

    case 'INVOICE_FOLLOWUP': {
      const rawParams = payload.params as
        | (Partial<RegisterInvoiceFollowUpParams> & {
            registeredBy?: string;
            registeredRole?: string;
          })
        | undefined;
      if (!rawParams?.invoiceId || !rawParams?.status) return snapshot;
      // Idempotencia: evitar aplicar dos veces el mismo seguimiento si trae followUpId
      const target = snapshot.invoices.find((i) => i.id === rawParams.invoiceId);
      if (
        target &&
        payload.followUpId &&
        target.followUps.some((f: CollectionFollowUpEntry) => f.id === payload.followUpId)
      ) {
        return snapshot;
      }
      const normalizedParams: RegisterInvoiceFollowUpParams & {
        registeredBy: string;
        registeredRole: string;
      } = {
        invoiceId: rawParams.invoiceId,
        status: rawParams.status,
        promiseDate: rawParams.promiseDate ?? '',
        reminderTime: rawParams.reminderTime ?? '',
        receiptNumber: rawParams.receiptNumber ?? '',
        committedOrPaidAmountUsd: Number(rawParams.committedOrPaidAmountUsd) || 0,
        notes: rawParams.notes ?? '',
        paymentMethod: rawParams.paymentMethod,
        bankName: rawParams.bankName,
        checkNumber: rawParams.checkNumber,
        checkDate: rawParams.checkDate,
        checkType: rawParams.checkType,
        isActualPayment: rawParams.isActualPayment,
        officialReceiptCode: rawParams.officialReceiptCode,
        clientCode: rawParams.clientCode,
        clientAddress: rawParams.clientAddress,
        registeredBy: rawParams.registeredBy || 'Usuario',
        registeredRole: rawParams.registeredRole || 'EJECUTIVO_VENTAS',
      };
      const { updatedInvoices, createdFollowUp, targetInvoice } = applyInvoiceFollowUpToCollection(
        snapshot.invoices,
        normalizedParams
      );
      let nextClients = snapshot.clients;
      if (
        targetInvoice &&
        createdFollowUp.isActualPayment &&
        createdFollowUp.committedOrPaidAmountUsd > 0
      ) {
        nextClients = applyCollectionPaymentToClientPortfolio(
          snapshot.clients,
          updatedInvoices,
          targetInvoice,
          createdFollowUp.committedOrPaidAmountUsd
        );
      }
      return {
        ...nextBase,
        invoices: updatedInvoices,
        clients: nextClients,
      };
    }

    case 'ALERT_UPSERT': {
      const alert: SuspiciousAlert | undefined = payload.alert;
      if (!alert?.id) return snapshot;
      if (snapshot.alerts.some((a) => a.id === alert.id)) return snapshot;
      return {
        ...nextBase,
        alerts: [alert, ...snapshot.alerts].slice(0, 200),
      };
    }

    case 'ALERT_RESOLVE': {
      const alertId = String(payload.alertId || '').trim();
      if (!alertId) return snapshot;
      return {
        ...nextBase,
        alerts: snapshot.alerts.map((a) =>
          a.id === alertId
            ? {
                ...a,
                resolved: true,
                resolvedBy: payload.resolvedBy || a.resolvedBy,
                resolvedAt: payload.resolvedAt || nextBase.updatedAt,
              }
            : a
        ),
      };
    }

    case 'GEOFENCE_UPSERT': {
      const geofence: CustomGeofence | undefined = payload.geofence;
      if (!geofence?.id) return snapshot;
      const idx = snapshot.geofences.findIndex((g) => g.id === geofence.id);
      const nextGeos =
        idx >= 0
          ? snapshot.geofences.map((g, i) => (i === idx ? geofence : g))
          : [geofence, ...snapshot.geofences];
      return {
        ...nextBase,
        geofences: nextGeos,
      };
    }

    case 'GEOFENCE_DELETE': {
      const id = String(payload.id || '').trim();
      if (!id) return snapshot;
      return {
        ...nextBase,
        geofences: snapshot.geofences.filter((g) => g.id !== id),
      };
    }

    case 'AUDIT_APPEND': {
      const entry: GeoAuditLogEntry | undefined = payload.entry;
      if (!entry?.id) return snapshot;
      if (snapshot.auditLogs.some((a) => a.id === entry.id)) return snapshot;
      return {
        ...nextBase,
        auditLogs: [entry, ...snapshot.auditLogs].slice(0, 500),
      };
    }

    case 'FRAUD_APPEND': {
      const fraud: GpsFraudAlertRecord | undefined = payload.alert;
      if (!fraud?.id) return snapshot;
      if (snapshot.gpsFraudAlerts.some((f) => f.id === fraud.id)) return snapshot;
      return {
        ...nextBase,
        gpsFraudAlerts: [fraud, ...snapshot.gpsFraudAlerts].slice(0, 200),
      };
    }

    case 'FRAUD_ACK': {
      const alertId = String(payload.alertId || '').trim();
      if (!alertId) return snapshot;
      return {
        ...nextBase,
        gpsFraudAlerts: snapshot.gpsFraudAlerts.map((f) =>
          f.id === alertId
            ? {
                ...f,
                acknowledgedBySupervisor: true,
                acknowledgedBy: payload.acknowledgedBy || f.acknowledgedBy,
                acknowledgedAt: payload.acknowledgedAt || f.acknowledgedAt,
              }
            : f
        ),
      };
    }

    case 'OPPORTUNITY_COMMIT': {
      const oppId = String(payload.opportunityId || '').trim();
      const label = String(payload.label || '').trim();
      if (!oppId || !label) return snapshot;
      return {
        ...nextBase,
        committedOpportunities: {
          ...snapshot.committedOpportunities,
          [oppId]: label,
        },
      };
    }

    default:
      return snapshot;
  }
}
