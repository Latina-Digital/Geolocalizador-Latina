/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sanitizadores puros de estado persistido en localStorage para GEO LATINA.
 * Previenen bloqueos o pantallas en blanco (WSOD) cuando existen registros antiguos,
 * incompletos o corruptos en el navegador del usuario.
 */

import { AgentRealTimeState, AlertType, CustomGeofence, SuspiciousAlert, User } from '../types';

const VALID_ALERT_TYPES: Set<string> = new Set<AlertType>([
  'PARADA_PROLONGADA',
  'DESVIO_RUTA',
  'FUERA_GEOCERCA',
  'EXCESO_VELOCIDAD',
  'PERDIDA_GPS',
  'PANICO_SOS',
  'CIERRE_AUTO_9H',
]);

export function sanitizeStoredUser(raw: unknown, fallback: User): User {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback;
  const candidate = raw as Partial<User>;
  if (!candidate.id || !candidate.name || !candidate.role) return fallback;
  return {
    ...fallback,
    ...candidate,
    id: String(candidate.id),
    name: String(candidate.name),
    email: String(candidate.email || fallback.email),
    phone: String(candidate.phone || fallback.phone),
    zone: String(candidate.zone || fallback.zone),
    avatar: String(candidate.avatar || fallback.avatar),
  };
}

export function sanitizeStoredAlerts(
  raw: unknown,
  fallback: SuspiciousAlert[]
): SuspiciousAlert[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned: SuspiciousAlert[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<SuspiciousAlert>;
    const normalizedType =
      typeof obj.type === 'string' && VALID_ALERT_TYPES.has(obj.type)
        ? (obj.type as AlertType)
        : 'PARADA_PROLONGADA';
    const normalizedSeverity =
      obj.severity === 'baja' ||
      obj.severity === 'media' ||
      obj.severity === 'alta' ||
      obj.severity === 'critica'
        ? obj.severity
        : 'media';

    cleaned.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id : `alt-recovered-${i}`,
      agentId: typeof obj.agentId === 'string' && obj.agentId.trim() ? obj.agentId : 'sin-asignar',
      agentName: typeof obj.agentName === 'string' && obj.agentName.trim() ? obj.agentName : 'Ejecutivo en Ruta',
      type: normalizedType,
      severity: normalizedSeverity,
      timestamp:
        typeof obj.timestamp === 'string' && !Number.isNaN(Date.parse(obj.timestamp))
          ? obj.timestamp
          : new Date().toISOString(),
      lat: typeof obj.lat === 'number' && Number.isFinite(obj.lat) ? obj.lat : -2.1894,
      lng: typeof obj.lng === 'number' && Number.isFinite(obj.lng) ? obj.lng : -79.8891,
      description:
        typeof obj.description === 'string' && obj.description.trim()
          ? obj.description
          : 'Incidencia operativa registrada en ruta.',
      resolved: Boolean(obj.resolved),
      resolvedBy: typeof obj.resolvedBy === 'string' ? obj.resolvedBy : undefined,
      resolvedAt: typeof obj.resolvedAt === 'string' ? obj.resolvedAt : undefined,
      zone: typeof obj.zone === 'string' && obj.zone.trim() ? obj.zone : 'Zona Corporativa',
    });
  }

  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeStoredAgents(
  raw: unknown,
  fallback: Record<string, AgentRealTimeState>
): Record<string, AgentRealTimeState> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback;
  const source = raw as Record<string, any>;
  const keys = Object.keys(source);
  if (keys.length === 0) return fallback;

  const sanitized: Record<string, AgentRealTimeState> = {};
  for (const key of keys) {
    const entry = source[key];
    const base = fallback[key] || Object.values(fallback)[0];
    if (!entry || typeof entry !== 'object' || !entry.user || !entry.user.id || !entry.user.name) {
      if (fallback[key]) sanitized[key] = fallback[key];
      continue;
    }

    const lat = Number(entry.currentLocation?.lat);
    const lng = Number(entry.currentLocation?.lng);
    const safeLocation =
      Number.isFinite(lat) && Number.isFinite(lng)
        ? { lat, lng }
        : base?.currentLocation || { lat: 0, lng: 0 };

    const safeBaseUser = base?.user || {
      id: String(entry.user.id),
      name: String(entry.user.name),
      email: String(entry.user.email || ''),
      role: entry.user.role || 'EJECUTIVO_VENTAS',
      phone: String(entry.user.phone || ''),
      zone: String(entry.user.zone || 'Nacional'),
      avatar: String(entry.user.avatar || ''),
    };

    sanitized[key] = {
      ...(base || {}),
      ...entry,
      user: sanitizeStoredUser(entry.user, safeBaseUser),
      currentLocation: safeLocation,
      speed: Number.isFinite(Number(entry.speed)) ? Number(entry.speed) : (base?.speed ?? 0),
      battery: Number.isFinite(Number(entry.battery)) ? Number(entry.battery) : (base?.battery ?? 0),
      todayKm: Number.isFinite(Number(entry.todayKm)) ? Number(entry.todayKm) : (base?.todayKm ?? 0),
      gpsSignal: entry.gpsSignal || base?.gpsSignal || 'sin_conexion',
      currentStatus: entry.currentStatus || base?.currentStatus || 'inactivo',
      routeHistory: Array.isArray(entry.routeHistory) ? entry.routeHistory : (base?.routeHistory ?? []),
      visits: Array.isArray(entry.visits) ? entry.visits : (base?.visits ?? []),
      assignedGeofence:
        entry.assignedGeofence && entry.assignedGeofence.center
          ? entry.assignedGeofence
          : base.assignedGeofence,
    };
  }

  return Object.keys(sanitized).length > 0 ? sanitized : fallback;
}

export function sanitizeStoredGeofences(
  raw: unknown,
  fallback: CustomGeofence[]
): CustomGeofence[] {
  if (!Array.isArray(raw)) return fallback;
  const valid = raw.filter(
    (g): g is CustomGeofence =>
      Boolean(g) &&
      typeof g === 'object' &&
      typeof (g as any).id === 'string' &&
      typeof (g as any).name === 'string' &&
      Array.isArray((g as any).assignedAgentIds)
  );
  return valid.length > 0 ? valid : fallback;
}
