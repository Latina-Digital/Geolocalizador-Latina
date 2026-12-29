/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor puro de cálculo y formato para:
 * 1. "Estado de Plataforma" (ERP LatinaSoft / LatinaWebApi, Telemetría GPS de Flota,
 *    Sesión/Bitácora/WhatsApp y Checklist de Servicios Corporativos).
 * 2. "Centro de Alertas Críticas" (Fusión unificada y reconciliada de Alertas Anti-Fraude GPS
 *    y Alertas Operativas en Ruta con etiquetas legibles en español).
 */

import { AgentRealTimeState, AlertType, SuspiciousAlert } from '../types';
import { GpsFraudAlertRecord } from './geoIntegrityGuard';
import { GeoAuditLogEntry } from './geoAuditLogger';
import { LatinaSysConfig, LatinaUserSession } from './latinaApiEngine';

// ============================================================================
// 1. ESTADO DE PLATAFORMA
// ============================================================================

export type PlatformServiceStatus = 'OPERATIVO' | 'ADVERTENCIA' | 'CRITICO';

export interface PlatformServiceCheckRow {
  id: string;
  name: string;
  endpointOrDetail: string;
  status: PlatformServiceStatus;
  statusLabel: string;
  notes: string;
}

export interface PlatformStatusSummaryData {
  checkedAtIso: string;
  overallStatus: PlatformServiceStatus;
  overallLabel: string;
  overallSubtitle: string;
  // Bloque 1: ERP LatinaSoft & LatinaWebApi
  apiSemaphore: 'CONNECTED' | 'CONTINGENCY' | 'UNCONFIGURED';
  apiBaseUrl: string;
  branchName: string;
  lastPingLatencyMs: number | null;
  // Bloque 2: Telemetría GPS de Flota
  totalAgents: number;
  onlineAgents: number;
  offlineAgents: number;
  goodSignalAgents: number;
  lowBatteryAgents: number;
  avgBatteryPercent: number;
  browserGpsPermission: 'ACTIVO' | 'BLOQUEADO' | 'NO_DISPONIBLE';
  // Bloque 3: Sesión, Bitácora y Canales
  activeUsername: string;
  activeFullName: string;
  activeRoleLabel: string;
  auditLogsCount: number;
  whatsappCloudEnabled: boolean;
  hasGoogleMapsKeyConfigured: boolean;
  // Tabla estructurada de servicios corporativos
  services: PlatformServiceCheckRow[];
}

export interface ComputePlatformStatusInput {
  apiSemaphore: 'CONNECTED' | 'CONTINGENCY' | 'UNCONFIGURED';
  latinaConfig: LatinaSysConfig;
  latinaSession: LatinaUserSession;
  lastPingLatencyMs?: number | null;
  agents: AgentRealTimeState[];
  auditLogs: GeoAuditLogEntry[];
  isGpsLiveActive: boolean;
  gpsPermissionDenied: boolean;
  activeProfileLabel: string;
}

export function computePlatformStatusData(
  input: ComputePlatformStatusInput
): PlatformStatusSummaryData {
  const {
    apiSemaphore,
    latinaConfig,
    latinaSession,
    lastPingLatencyMs = null,
    agents,
    auditLogs,
    isGpsLiveActive,
    gpsPermissionDenied,
    activeProfileLabel,
  } = input;

  const safeAgents = Array.isArray(agents) ? agents.filter(Boolean) : [];
  const safeAuditLogs = Array.isArray(auditLogs) ? auditLogs : [];
  const totalAgents = safeAgents.length;
  let onlineAgents = 0;
  let goodSignalAgents = 0;
  let lowBatteryAgents = 0;
  let batterySum = 0;

  for (const ag of safeAgents) {
    const isOnline =
      ag.currentStatus === 'activo_ruta' ||
      ag.currentStatus === 'en_cliente' ||
      ag.currentStatus === 'pausa_almuerzo' ||
      ag.currentStatus === 'detenido_alerta';
    if (isOnline) onlineAgents += 1;
    if (ag.gpsSignal === 'excelente' || ag.gpsSignal === 'bueno') {
      goodSignalAgents += 1;
    }
    const bat = Number.isFinite(ag.battery) ? Math.max(0, Math.min(100, ag.battery)) : 0;
    batterySum += bat;
    if (bat > 0 && bat <= 25) lowBatteryAgents += 1;
  }

  const offlineAgents = Math.max(0, totalAgents - onlineAgents);
  const avgBatteryPercent = totalAgents > 0 ? Math.round(batterySum / totalAgents) : 0;

  const browserGpsPermission: PlatformStatusSummaryData['browserGpsPermission'] =
    gpsPermissionDenied ? 'BLOQUEADO' : isGpsLiveActive ? 'ACTIVO' : 'NO_DISPONIBLE';

  const overallStatus: PlatformServiceStatus =
    apiSemaphore === 'CONNECTED'
      ? 'OPERATIVO'
      : apiSemaphore === 'CONTINGENCY'
      ? 'ADVERTENCIA'
      : 'CRITICO';

  const overallLabel =
    overallStatus === 'OPERATIVO'
      ? 'Plataforma Operativa'
      : overallStatus === 'ADVERTENCIA'
      ? 'Modo Contingencia'
      : 'Enlace API Pendiente';

  const overallSubtitle =
    overallStatus === 'OPERATIVO'
      ? `LatinaSoft conectado · ${onlineAgents}/${totalAgents} ejecutivos transmitiendo GPS`
      : overallStatus === 'ADVERTENCIA'
      ? `Operando con respaldo local seguro · ${onlineAgents}/${totalAgents} ejecutivos en ruta`
      : 'Requiere configurar URL base o credenciales de LatinaWebApi en TIC';

  const apiBaseUrl = (latinaConfig.baseUrl || '').trim() || 'No configurado';
  const authPath = (latinaConfig.authEndpoint || '/api/LatinaSoft/Auth/Login').trim();
  const branchName = (latinaConfig.defaultSucursal || latinaSession.sucursal || '').trim() || 'Matriz Guayaquil';
  const hasGoogleMapsKeyConfigured =
    Boolean((latinaConfig.googleMapsApiKey || '').trim().length >= 20);
  const whatsappCloudEnabled = Boolean(latinaConfig.whatsappCloudApiEnabled);

  const normalizedAuthEndpoint =
    apiBaseUrl !== 'No configurado'
      ? `${apiBaseUrl.replace(/\/+$/, '')}/${authPath.replace(/^\/+/, '')}`
      : authPath;

  const services: PlatformServiceCheckRow[] = [
    {
      id: 'srv-erp-auth',
      name: 'ERP LatinaSoft / Autenticación SYSPRO',
      endpointOrDetail: normalizedAuthEndpoint,
      status:
        apiSemaphore === 'CONNECTED'
          ? 'OPERATIVO'
          : apiSemaphore === 'CONTINGENCY'
          ? 'ADVERTENCIA'
          : 'CRITICO',
      statusLabel:
        apiSemaphore === 'CONNECTED'
          ? 'Conectado'
          : apiSemaphore === 'CONTINGENCY'
          ? 'Respaldo Local'
          : 'Sin enlace',
      notes:
        lastPingLatencyMs !== null
          ? `Latencia verificada: ${lastPingLatencyMs} ms · Sucursal ${branchName}`
          : `Sucursal activa: ${branchName}`,
    },
    {
      id: 'srv-commercial-bi',
      name: 'Cartera Comercial 12M y Cobranzas ERP',
      endpointOrDetail: `${latinaConfig.invoicesCollectionsEndpoint || '/api/Cobranzas/FacturasPendientes'}`,
      status: apiSemaphore === 'UNCONFIGURED' ? 'ADVERTENCIA' : 'OPERATIVO',
      statusLabel: apiSemaphore === 'UNCONFIGURED' ? 'Caché Local' : 'Sincronizado',
      notes: 'Persistencia resiliente local + generación oficial de Recibos PDF',
    },
    {
      id: 'srv-gps-fleet',
      name: 'Telemetría Satelital y Flota en Campo',
      endpointOrDetail: `${onlineAgents} de ${totalAgents} ejecutivos en línea · Señal estable: ${goodSignalAgents}`,
      status:
        totalAgents === 0
          ? 'ADVERTENCIA'
          : onlineAgents > 0
          ? 'OPERATIVO'
          : 'ADVERTENCIA',
      statusLabel: onlineAgents > 0 ? 'Transmitiendo' : 'Sin flota activa',
      notes:
        lowBatteryAgents > 0
          ? `Batería promedio ${avgBatteryPercent}% · ${lowBatteryAgents} equipo(s) con batería ≤25%`
          : `Batería promedio de flota: ${avgBatteryPercent}% · GPS navegador: ${browserGpsPermission}`,
    },
    {
      id: 'srv-audit-guard',
      name: 'Bitácora Inborrable y Escudo Anti-Fraude',
      endpointOrDetail: `${safeAuditLogs.length} eventos registrados · 5 heurísticas activas`,
      status: 'OPERATIVO',
      statusLabel: 'Activo',
      notes: 'Registro inmutable con hash SHA-256 local y exportación PDF A4',
    },
    {
      id: 'srv-whatsapp',
      name: 'Canal de Envío de Recibos por WhatsApp',
      endpointOrDetail: whatsappCloudEnabled
        ? latinaConfig?.whatsappCloudApiEndpoint || '/api/WhatsApp/EnviarReciboPdf'
        : 'WhatsApp Web / App Nativa (+593 Ecuador)',
      status: 'OPERATIVO',
      statusLabel: whatsappCloudEnabled ? 'Cloud API Activa' : 'Envío Directo Web',
      notes: whatsappCloudEnabled
        ? 'Envío automático de PDF vía pasarela corporativa habilitado'
        : 'Normalización +593 activa; Cloud API opcional disponible en TIC',
    },
  ];

  return {
    checkedAtIso: new Date().toISOString(),
    overallStatus,
    overallLabel,
    overallSubtitle,
    apiSemaphore,
    apiBaseUrl,
    branchName,
    lastPingLatencyMs,
    totalAgents,
    onlineAgents,
    offlineAgents,
    goodSignalAgents,
    lowBatteryAgents,
    avgBatteryPercent,
    browserGpsPermission,
    activeUsername: latinaSession?.usuario || 'OPERADOR',
    activeFullName: latinaSession?.nombreCompleto || latinaSession?.usuario || 'Usuario',
    activeRoleLabel: activeProfileLabel || latinaSession?.rol || 'Administrador',
    auditLogsCount: safeAuditLogs.length,
    whatsappCloudEnabled,
    hasGoogleMapsKeyConfigured,
    services,
  };
}

// ============================================================================
// 2. CENTRO UNIFICADO DE ALERTAS CRÍTICAS
// ============================================================================

export type UnifiedAlertCategory = 'ANTIFRAUDE_GPS' | 'OPERATIVA_RUTA';
export type UnifiedAlertSeverity = 'CRITICA' | 'ALTA' | 'MEDIA';

export interface UnifiedCriticalAlertItem {
  id: string;
  sourceId: string;
  category: UnifiedAlertCategory;
  categoryLabel: string;
  severity: UnifiedAlertSeverity;
  severityLabel: string;
  title: string;
  description: string;
  executiveId: string;
  executiveName: string;
  zoneName: string;
  timestampIso: string;
  timestampDisplay: string;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  immutableHash?: string;
  isResolved: boolean;
  resolvedStatusLabel: string;
}

export interface UnifiedCriticalAlertsSummary {
  scopeLabel: string;
  totalActive: number;
  openFraudCount: number;
  openOperationalCount: number;
  resolvedCount: number;
  affectedExecutivesCount: number;
  items: UnifiedCriticalAlertItem[];
}

export interface BuildUnifiedCriticalAlertsInput {
  scopeLabel: string;
  scopedAgents: AgentRealTimeState[];
  operationalAlerts: SuspiciousAlert[];
  gpsFraudAlerts: GpsFraudAlertRecord[];
  canSeeFraudAlerts: boolean;
}

const OPERATIONAL_ALERT_TITLES: Record<AlertType, string> = {
  PARADA_PROLONGADA: 'Parada Prolongada Sin Gestión',
  DESVIO_RUTA: 'Desvío de Ruta Planificada',
  FUERA_GEOCERCA: 'Salida de Geocerca Asignada',
  EXCESO_VELOCIDAD: 'Exceso de Velocidad en Ruta',
  PERDIDA_GPS: 'Pérdida o Desactivación de Señal GPS',
  PANICO_SOS: 'Botón de Pánico SOS Activado',
  CIERRE_AUTO_9H: 'Cierre Automático de Jornada (9h)',
};

export function formatOperationalAlertTitle(type: AlertType | string): string {
  if (type in OPERATIONAL_ALERT_TITLES) {
    return OPERATIONAL_ALERT_TITLES[type as AlertType];
  }
  return String(type || 'Alerta Operativa')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

export function formatFraudAlertTitle(heuristicTitle?: string, anomalyCode?: string): string {
  const cleanHeuristic = (heuristicTitle || '')
    .replace(/^Heurística #\d+:\s*/i, '')
    .trim();
  if (cleanHeuristic) return cleanHeuristic;

  const code = String(anomalyCode || '');
  switch (code) {
    case 'ALERTA_TELETRANSPORTE':
      return 'Velocidad / Teletransporte Imposible';
    case 'ALERTA_MOCK_PRECISION':
      return 'Precisión Fija Artificial (Fake GPS)';
    case 'ALERTA_DESFASE_TIMESTAMP':
      return 'Desfase de Timestamp Satelital';
    case 'ALERTA_SENSOR_EMULADOR':
      return 'Inconsistencia de Sensores / Emulador';
    case 'ALERTA_ZONA_HORARIA_RED':
      return 'Discrepancia de Zona Horaria / Red';
    default:
      return code
        ? code
            .replace(/^ALERTA_/, '')
            .replace(/_/g, ' ')
            .toLowerCase()
            .replace(/(^|\s)\S/g, (c) => c.toUpperCase())
        : 'Anomalía de Integridad GPS';
  }
}

function normalizeSeverity(raw: string): UnifiedAlertSeverity {
  const upper = String(raw || '').toUpperCase();
  if (upper === 'CRITICA' || upper === 'CRITICAL') return 'CRITICA';
  if (upper === 'ALTA' || upper === 'HIGH') return 'ALTA';
  return 'MEDIA';
}

function formatAlertDateTime(isoOrLocal: string): string {
  const parsed = Date.parse(isoOrLocal);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toLocaleString('es-EC', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return isoOrLocal || 'Hoy';
}

export function buildUnifiedCriticalAlerts(
  input: BuildUnifiedCriticalAlertsInput
): UnifiedCriticalAlertsSummary {
  const {
    scopeLabel,
    scopedAgents,
    operationalAlerts,
    gpsFraudAlerts,
    canSeeFraudAlerts,
  } = input;

  const safeAgents = Array.isArray(scopedAgents) ? scopedAgents.filter((a) => Boolean(a?.user?.id)) : [];
  const safeOperationalAlerts = Array.isArray(operationalAlerts) ? operationalAlerts.filter(Boolean) : [];
  const safeFraudAlerts = Array.isArray(gpsFraudAlerts) ? gpsFraudAlerts.filter(Boolean) : [];

  const agentLookup = new Map<string, AgentRealTimeState>();
  safeAgents.forEach((a) => agentLookup.set(a.user.id, a));
  const restrictByScope = safeAgents.length > 0;

  const items: UnifiedCriticalAlertItem[] = [];

  // 1. Alertas Anti-Fraude GPS (si el perfil tiene permiso)
  if (canSeeFraudAlerts) {
    for (const f of safeFraudAlerts) {
      const execId = f.executiveId || '';
      if (restrictByScope && (!execId || !agentLookup.has(execId))) {
        continue;
      }
      const matchedAgent = agentLookup.get(execId);
      const isResolved = Boolean(f.acknowledgedBySupervisor);
      items.push({
        id: `fraud-${f.id || Math.random().toString(36).slice(2)}`,
        sourceId: f.id || '',
        category: 'ANTIFRAUDE_GPS',
        categoryLabel: 'Anti-Fraude GPS',
        severity: 'CRITICA',
        severityLabel: 'Crítica',
        title: formatFraudAlertTitle(f.heuristicTitle, f.anomalyCode),
        description: f.technicalReason || 'Se detectó una alteración en las coordenadas GPS reportadas.',
        executiveId: execId,
        executiveName: f.executiveName || matchedAgent?.user?.name || 'Ejecutivo',
        zoneName: matchedAgent?.user?.zone || 'Zona Corporativa',
        timestampIso: f.timestampIso || new Date().toISOString(),
        timestampDisplay: f.timestampLocal || formatAlertDateTime(f.timestampIso || ''),
        lat: Number.isFinite(f.lat) ? f.lat : -2.1894,
        lng: Number.isFinite(f.lng) ? f.lng : -79.8891,
        accuracyMeters: Number.isFinite(f.reportedAccuracyMeters)
          ? f.reportedAccuracyMeters
          : undefined,
        immutableHash: f.immutableHash,
        isResolved,
        resolvedStatusLabel: isResolved ? 'Auditada' : 'Pendiente de auditoría',
      });
    }
  }

  // 2. Alertas Operativas en Ruta
  for (const op of safeOperationalAlerts) {
    const agId = op.agentId || '';
    if (restrictByScope && (!agId || !agentLookup.has(agId))) {
      continue;
    }
    const matchedAgent = agentLookup.get(agId);
    const sev = normalizeSeverity(op.severity);
    const isResolved = Boolean(op.resolved);
    items.push({
      id: `ops-${op.id || Math.random().toString(36).slice(2)}`,
      sourceId: op.id || '',
      category: 'OPERATIVA_RUTA',
      categoryLabel: 'Alerta en Ruta',
      severity: sev,
      severityLabel: sev === 'CRITICA' ? 'Crítica' : sev === 'ALTA' ? 'Alta' : 'Media',
      title: formatOperationalAlertTitle(op.type),
      description: op.description || 'Incidencia operativa detectada durante el recorrido en campo.',
      executiveId: agId,
      executiveName: op.agentName || matchedAgent?.user?.name || 'Ejecutivo',
      zoneName: matchedAgent?.user?.zone || 'Zona Corporativa',
      timestampIso: op.timestamp || new Date().toISOString(),
      timestampDisplay: formatAlertDateTime(op.timestamp || ''),
      lat: Number.isFinite(op.lat) ? op.lat : matchedAgent?.currentLocation?.lat ?? -2.1894,
      lng: Number.isFinite(op.lng) ? op.lng : matchedAgent?.currentLocation?.lng ?? -79.8891,
      isResolved,
      resolvedStatusLabel: isResolved ? 'Resuelta' : 'Activa',
    });
  }

  // Orden: primero activas, luego severidad (CRITICA -> ALTA -> MEDIA), luego Anti-Fraude, luego más reciente
  const sevRank: Record<UnifiedAlertSeverity, number> = {
    CRITICA: 0,
    ALTA: 1,
    MEDIA: 2,
  };

  items.sort((a, b) => {
    if (a.isResolved !== b.isResolved) return a.isResolved ? 1 : -1;
    if (sevRank[a.severity] !== sevRank[b.severity]) {
      return sevRank[a.severity] - sevRank[b.severity];
    }
    if (a.category !== b.category) {
      return a.category === 'ANTIFRAUDE_GPS' ? -1 : 1;
    }
    return Date.parse(b.timestampIso || '') - Date.parse(a.timestampIso || '');
  });

  const openFraudCount = items.filter(
    (i) => !i.isResolved && i.category === 'ANTIFRAUDE_GPS'
  ).length;
  const openOperationalCount = items.filter(
    (i) => !i.isResolved && i.category === 'OPERATIVA_RUTA'
  ).length;
  const resolvedCount = items.filter((i) => i.isResolved).length;
  const affectedExecutives = new Set(
    items.filter((i) => !i.isResolved).map((i) => i.executiveId)
  );

  return {
    scopeLabel: scopeLabel || 'Consolidado Nacional',
    totalActive: openFraudCount + openOperationalCount,
    openFraudCount,
    openOperationalCount,
    resolvedCount,
    affectedExecutivesCount: affectedExecutives.size,
    items,
  };
}
