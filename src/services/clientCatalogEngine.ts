/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Catálogo oficial de Tipos de Cliente (LatinaSoft — excluyendo 07 EMPLEADOS)
 * y utilidades puras para actualizar datos del cliente en ruta y sincronizar
 * agenda de visitas, cartera comercial y cuentas por cobrar.
 */

import type { AgentRealTimeState } from '../types';
import type {
  ClientPortfolioRecord,
  ReceivableInvoiceRecord,
} from './commercialIntelligenceEngine';

export interface OfficialClientTypeOption {
  code: string;
  label: string;
}

/**
 * Lista oficial de Tipos de Cliente suministrada por Industrial Latina S.A.
 * Nota: Se excluye expresamente el código 07 (EMPLEADOS).
 */
export const OFFICIAL_CLIENT_TYPES: readonly OfficialClientTypeOption[] = [
  { code: '01', label: 'FERRETERIA' },
  { code: '02', label: 'PINTURERO' },
  { code: '03', label: 'CERAMIQUERO' },
  { code: '04', label: 'DISENSA' },
  { code: '05', label: 'DISTRIBUIDOR' },
  { code: '06', label: 'CADENA DE SUPERMERCADO' },
  { code: '08', label: 'ELECTRICO' },
  { code: '09', label: 'CONSUMIDOR FINAL' },
  { code: '10', label: 'AUTOSERVICIOS' },
  { code: '11', label: 'CONSTRUCTORA' },
] as const;

export type OfficialClientTypeLabel = (typeof OFFICIAL_CLIENT_TYPES)[number]['label'];

const OFFICIAL_TYPE_LABELS_SET = new Set<string>(
  OFFICIAL_CLIENT_TYPES.map((item) => item.label)
);

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

/**
 * Verifica si un tipo de cliente pertenece exactamente al catálogo oficial vigente
 * (nunca acepta 07 / EMPLEADOS).
 */
export function isOfficialClientType(raw?: string | null): boolean {
  if (!raw) return false;
  const normalized = normalizeForMatch(raw);
  if (!normalized || normalized.includes('EMPLEADO') || normalized === '07') {
    return false;
  }
  return OFFICIAL_TYPE_LABELS_SET.has(normalized);
}

/**
 * Normaliza un valor previo o legado al tipo oficial más cercano del catálogo.
 * Nunca devuelve "EMPLEADOS".
 */
export function normalizeToOfficialClientType(raw?: string | null): OfficialClientTypeLabel {
  if (!raw) return 'FERRETERIA';
  const norm = normalizeForMatch(raw);

  if (!norm || norm.includes('EMPLEADO') || norm === '07') {
    return 'FERRETERIA';
  }

  // Coincidencia exacta por código o etiqueta oficial
  for (const opt of OFFICIAL_CLIENT_TYPES) {
    if (norm === opt.code || norm === opt.label) {
      return opt.label;
    }
  }

  // Mapeo semántico de valores legados del ERP / rutero
  if (norm.includes('CONSTRUCTOR') || norm.includes('OBRA')) return 'CONSTRUCTORA';
  if (norm.includes('DISENSA')) return 'DISENSA';
  if (norm.includes('CERAMIQ') || norm.includes('CERAMIC')) return 'CERAMIQUERO';
  if (norm.includes('PINTUR')) return 'PINTURERO';
  if (norm.includes('SUPERMERCAD')) return 'CADENA DE SUPERMERCADO';
  if (norm.includes('AUTOSERVIC')) return 'AUTOSERVICIOS';
  if (norm.includes('ELECTR')) return 'ELECTRICO';
  if (norm.includes('CONSUMIDOR')) return 'CONSUMIDOR FINAL';
  if (norm.includes('DISTRIBUID') || norm.includes('MAYORIST')) return 'DISTRIBUIDOR';
  if (norm.includes('FERRET')) return 'FERRETERIA';

  return 'FERRETERIA';
}

export function formatOfficialClientTypeOption(option: OfficialClientTypeOption): string {
  return `${option.code} · ${option.label}`;
}

export interface ClientDataUpdatePayload {
  visitId?: string;
  previousRuc?: string;
  previousName?: string;
  name: string;
  companyName: string;
  clientRuc: string;
  clientType: string;
  contactPerson: string;
  phone: string;
  address: string;
  lat?: number;
  lng?: number;
}

export interface ClientDataValidationResult {
  valid: boolean;
  error: string | null;
}

export function validateClientDataUpdate(
  payload: ClientDataUpdatePayload
): ClientDataValidationResult {
  if (!payload.name.trim()) {
    return { valid: false, error: 'Ingresa el nombre comercial del cliente.' };
  }
  if (!payload.clientRuc.trim()) {
    return { valid: false, error: 'Ingresa el RUC o código del cliente.' };
  }
  if (!isOfficialClientType(payload.clientType)) {
    return {
      valid: false,
      error: 'Selecciona un tipo de cliente válido de la lista oficial.',
    };
  }
  return { valid: true, error: null };
}

function sameText(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return normalizeForMatch(a) === normalizeForMatch(b);
}

/**
 * Actualiza los datos maestros del cliente en la cartera comercial (ClientPortfolioRecord[]).
 */
export function applyClientUpdateToPortfolio(
  clients: ClientPortfolioRecord[],
  payload: ClientDataUpdatePayload
): ClientPortfolioRecord[] {
  const cleanName = payload.name.trim();
  const cleanCompany = (payload.companyName || payload.name).trim();
  const cleanRuc = payload.clientRuc.trim();
  const cleanType = normalizeToOfficialClientType(payload.clientType);
  const cleanContact = payload.contactPerson.trim();
  const cleanPhone = payload.phone.trim();
  const cleanAddress = payload.address.trim();

  return clients.map((client) => {
    const matchesByRuc =
      (payload.previousRuc && sameText(client.ruc, payload.previousRuc)) ||
      sameText(client.ruc, cleanRuc);
    const matchesByName =
      (payload.previousName &&
        (sameText(client.nombreComercial, payload.previousName) ||
          sameText(client.razonSocial, payload.previousName))) ||
      sameText(client.nombreComercial, cleanName) ||
      sameText(client.razonSocial, cleanCompany);

    if (!matchesByRuc && !matchesByName) {
      return client;
    }

    return {
      ...client,
      nombreComercial: cleanName,
      razonSocial: cleanCompany,
      ruc: cleanRuc,
      categoria: cleanType,
      contactoNombre: cleanContact || client.contactoNombre,
      contactoTelefono: cleanPhone || client.contactoTelefono,
      direccion: cleanAddress || client.direccion,
      lat: typeof payload.lat === 'number' && Number.isFinite(payload.lat) ? payload.lat : client.lat,
      lng: typeof payload.lng === 'number' && Number.isFinite(payload.lng) ? payload.lng : client.lng,
    };
  });
}

/**
 * Actualiza los datos del cliente en las visitas de los agentes (rutero activo).
 */
export function applyClientUpdateToAgents(
  agents: Record<string, AgentRealTimeState>,
  payload: ClientDataUpdatePayload
): Record<string, AgentRealTimeState> {
  const cleanName = payload.name.trim();
  const cleanCompany = (payload.companyName || payload.name).trim();
  const cleanRuc = payload.clientRuc.trim();
  const cleanType = normalizeToOfficialClientType(payload.clientType);
  const cleanContact = payload.contactPerson.trim();
  const cleanPhone = payload.phone.trim();
  const cleanAddress = payload.address.trim();

  const nextAgents: Record<string, AgentRealTimeState> = {};

  for (const [agentId, agent] of Object.entries(agents)) {
    let changed = false;
    const updatedVisits = agent.visits.map((visit) => {
      const matchesVisitId = Boolean(payload.visitId && visit.id === payload.visitId);
      const matchesRuc =
        (payload.previousRuc && sameText(visit.clientRuc, payload.previousRuc)) ||
        sameText(visit.clientRuc, cleanRuc);
      const matchesName =
        (payload.previousName &&
          (sameText(visit.name, payload.previousName) ||
            sameText(visit.companyName, payload.previousName))) ||
        sameText(visit.name, cleanName);

      if (!matchesVisitId && !matchesRuc && !matchesName) {
        return visit;
      }

      changed = true;
      return {
        ...visit,
        name: cleanName,
        companyName: cleanCompany,
        clientRuc: cleanRuc,
        clientType: cleanType,
        contactPerson: cleanContact || visit.contactPerson,
        phone: cleanPhone || visit.phone,
        address: cleanAddress || visit.address,
        reverseGeocodedAddress: cleanAddress || visit.reverseGeocodedAddress,
      };
    });

    nextAgents[agentId] = changed ? { ...agent, visits: updatedVisits } : agent;
  }

  return nextAgents;
}

/**
 * Mantiene sincronizados nombre comercial y RUC en las facturas por cobrar del cliente.
 */
export function applyClientUpdateToInvoices(
  invoices: ReceivableInvoiceRecord[],
  payload: ClientDataUpdatePayload
): ReceivableInvoiceRecord[] {
  const cleanName = payload.name.trim();
  const cleanRuc = payload.clientRuc.trim();

  return invoices.map((inv) => {
    const matchesRuc =
      (payload.previousRuc && sameText(inv.clientRuc, payload.previousRuc)) ||
      sameText(inv.clientRuc, cleanRuc);
    const matchesName =
      (payload.previousName && sameText(inv.clientName, payload.previousName)) ||
      sameText(inv.clientName, cleanName);

    if (!matchesRuc && !matchesName) {
      return inv;
    }

    return {
      ...inv,
      clientName: cleanName,
      clientRuc: cleanRuc,
    };
  });
}
