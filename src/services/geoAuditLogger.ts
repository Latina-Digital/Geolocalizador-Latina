/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Módulo 3: Bitácora Diaria Automática, Descarga y Consulta Histórica (GeoAuditLogger)
 * Registra automáticamente cada acción realizada en GEOLATINA con respaldo en localStorage + IndexedDB
 * y exportación en CSV (UTF-8 BOM), JSON estructurado y PDF ejecutivo.
 */

import { getSafeLocalStorage } from './safeBrowserStorage';

export const AUDIT_LOGS_STORAGE_KEY = 'geolatina_audit_logs';
const IDB_NAME = 'GeoLatinaAuditDB';
const IDB_STORE = 'audit_logs';

export type GeoAuditEventType =
  | 'INICIO_SESION'
  | 'CIERRE_SESION'
  | 'VISITA_CLIENTE'
  | 'CONSULTA_CLIENTE'
  | 'CAMBIO_RUTA'
  | 'PUNTO_GPS'
  | 'GEOCERCA_EVENTO'
  | 'EXPORTACION_REPORTE'
  | 'ALERTA_OPERATIVA'
  | 'ALERTA_FRAUDE_GPS'
  | 'CONFIG_SISTEMA';

export type GeoAuditAlertState = 'NORMAL' | 'ADVERTENCIA' | 'CRITICA';

export interface GeoAuditLogEntry {
  id: string;
  timestampIso: string;
  timestampLocal: string;
  dateKey: string; // YYYY-MM-DD
  usuario: string;
  nombreUsuario: string;
  rol: string;
  sucursal: string;
  lat: number;
  lng: number;
  deviceBrowser: string;
  eventType: GeoAuditEventType;
  alertState: GeoAuditAlertState;
  detail: string;
  syncedWithApi: boolean;
}

export interface AuditFilterCriteria {
  datePreset: 'HOY' | 'AYER' | 'SEMANA' | 'MES' | 'TODOS' | 'PERSONALIZADO';
  customStartDate?: string; // YYYY-MM-DD
  customEndDate?: string; // YYYY-MM-DD
  executiveFilter: string; // 'TODOS' or user name / id
  eventTypeFilter: string; // 'TODOS' or GeoAuditEventType
  alertStateFilter: string; // 'TODOS' or GeoAuditAlertState
  searchQuery: string;
}

export function detectDeviceBrowserLabel(): string {
  if (typeof navigator === 'undefined') return 'Servidor / Node.js Test Runner';
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua)
    ? 'Chrome'
    : /Firefox/i.test(ua)
    ? 'Firefox'
    : /Safari/i.test(ua)
    ? 'Safari'
    : 'Navegador Corporativo';
  return `${isMobile ? 'Móvil' : 'Desktop'} · ${browser} (${navigator.platform || 'OS'})`;
}

export function getInitialSeedAuditLogs(): GeoAuditLogEntry[] {
  return [];
}

function persistToIndexedDB(logs: GeoAuditLogEntry[]): void {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  try {
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      logs.slice(0, 200).forEach((entry) => store.put(entry));
    };
  } catch {
    // Fallback to localStorage already handled
  }
}

export function loadAuditLogs(storage?: Pick<Storage, 'getItem' | 'setItem'>): GeoAuditLogEntry[] {
  const target = storage ?? getSafeLocalStorage();
  if (!target) return getInitialSeedAuditLogs();

  try {
    const raw = target.getItem(AUDIT_LOGS_STORAGE_KEY);
    if (!raw) {
      const seeds = getInitialSeedAuditLogs();
      target.setItem(AUDIT_LOGS_STORAGE_KEY, JSON.stringify(seeds));
      persistToIndexedDB(seeds);
      return seeds;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : getInitialSeedAuditLogs();
  } catch {
    return getInitialSeedAuditLogs();
  }
}

export function saveAuditLogs(
  logs: GeoAuditLogEntry[],
  storage?: Pick<Storage, 'setItem'>
): void {
  const target = storage ?? getSafeLocalStorage();
  if (target) {
    try {
      target.setItem(AUDIT_LOGS_STORAGE_KEY, JSON.stringify(logs));
    } catch {
      // Ignore quota errors
    }
  }
  persistToIndexedDB(logs);
}

export function createAuditLogEntry(params: {
  usuario: string;
  nombreUsuario: string;
  rol: string;
  sucursal: string;
  lat?: number;
  lng?: number;
  eventType: GeoAuditEventType;
  alertState?: GeoAuditAlertState;
  detail: string;
  now?: Date;
}): GeoAuditLogEntry {
  const nowDate = params.now || new Date();
  return {
    id: `aud-${nowDate.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    timestampIso: nowDate.toISOString(),
    timestampLocal: nowDate.toLocaleString('es-EC'),
    dateKey: nowDate.toISOString().split('T')[0],
    usuario: params.usuario || 'sistema',
    nombreUsuario: params.nombreUsuario || 'Usuario GEOLATINA',
    rol: params.rol || 'OPERADOR',
    sucursal: params.sucursal || 'Matriz Guayaquil',
    lat: params.lat ?? -2.1700,
    lng: params.lng ?? -79.9000,
    deviceBrowser: detectDeviceBrowserLabel(),
    eventType: params.eventType,
    alertState: params.alertState || 'NORMAL',
    detail: params.detail,
    syncedWithApi: true,
  };
}

/**
 * Filtra los registros de la bitácora según criterios avanzados y buscador en tiempo real.
 */
export function filterAuditLogs(
  logs: GeoAuditLogEntry[],
  criteria: AuditFilterCriteria,
  referenceNow: Date = new Date()
): GeoAuditLogEntry[] {
  const todayStr = referenceNow.toISOString().split('T')[0];
  const yesterdayStr = new Date(referenceNow.getTime() - 24 * 3600 * 1000)
    .toISOString()
    .split('T')[0];
  const weekAgoMs = referenceNow.getTime() - 7 * 24 * 3600 * 1000;
  const monthAgoMs = referenceNow.getTime() - 30 * 24 * 3600 * 1000;

  return logs.filter((entry) => {
    const entryMs = new Date(entry.timestampIso).getTime();

    // 1. Filtro de Rango de Fechas
    if (criteria.datePreset === 'HOY' && entry.dateKey !== todayStr) {
      return false;
    }
    if (criteria.datePreset === 'AYER' && entry.dateKey !== yesterdayStr) {
      return false;
    }
    if (criteria.datePreset === 'SEMANA' && entryMs < weekAgoMs) {
      return false;
    }
    if (criteria.datePreset === 'MES' && entryMs < monthAgoMs) {
      return false;
    }
    if (criteria.datePreset === 'PERSONALIZADO') {
      if (criteria.customStartDate && entry.dateKey < criteria.customStartDate) return false;
      if (criteria.customEndDate && entry.dateKey > criteria.customEndDate) return false;
    }

    // 2. Filtro por Ejecutivo / Usuario
    if (
      criteria.executiveFilter &&
      criteria.executiveFilter !== 'TODOS' &&
      !entry.nombreUsuario.toLowerCase().includes(criteria.executiveFilter.toLowerCase()) &&
      entry.usuario.toLowerCase() !== criteria.executiveFilter.toLowerCase()
    ) {
      return false;
    }

    // 3. Filtro por Tipo de Actividad
    if (
      criteria.eventTypeFilter &&
      criteria.eventTypeFilter !== 'TODOS' &&
      entry.eventType !== criteria.eventTypeFilter
    ) {
      return false;
    }

    // 4. Filtro por Estado de Alerta
    if (
      criteria.alertStateFilter &&
      criteria.alertStateFilter !== 'TODOS' &&
      entry.alertState !== criteria.alertStateFilter
    ) {
      return false;
    }

    // 5. Buscador en tiempo real
    if (criteria.searchQuery && criteria.searchQuery.trim() !== '') {
      const q = criteria.searchQuery.toLowerCase().trim();
      const hay = `${entry.id} ${entry.nombreUsuario} ${entry.usuario} ${entry.rol} ${entry.eventType} ${entry.detail} ${entry.sucursal} ${entry.deviceBrowser}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
}

/**
 * Genera el contenido CSV compatible con Microsoft Excel incluyendo el BOM UTF-8 (\uFEFF) para preservar tildes y eñes.
 */
export function generateAuditLogsCsvContent(logs: GeoAuditLogEntry[]): string {
  const BOM = '\uFEFF';
  const headers = [
    'ID Registro',
    'Fecha/Hora Local',
    'Timestamp ISO',
    'Usuario',
    'Nombre Completo',
    'Rol LatinaSoft',
    'Sucursal',
    'Tipo de Evento',
    'Estado Alerta',
    'Latitud GPS',
    'Longitud GPS',
    'Dispositivo / Navegador',
    'Detalle de Actividad',
  ];

  const escapeCsvCell = (val: string | number) => {
    const str = String(val ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = logs.map((l) =>
    [
      l.id,
      l.timestampLocal,
      l.timestampIso,
      l.usuario,
      l.nombreUsuario,
      l.rol,
      l.sucursal,
      l.eventType,
      l.alertState,
      l.lat.toFixed(5),
      l.lng.toFixed(5),
      l.deviceBrowser,
      l.detail,
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  return BOM + [headers.map(escapeCsvCell).join(';'), ...rows].join('\r\n');
}
