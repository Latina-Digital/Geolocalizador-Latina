/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Servicio de Rutero Semanal (Lunes a Sábado), Adicionales y Hoja de Ruta (PDF + Excel/CSV)
 * — GEO LATINA / LatinaWebApi (Industrial Latina S.A.)
 *
 * Endpoints POST (enviando `apiKey` limpia en body JSON y cabecera `X-API-KEY`):
 *  - POST /api/syspro/geolatina/rutero/consultar
 *  - POST /api/syspro/geolatina/rutero/guardar
 *  - POST /api/syspro/geolatina/rutero/actualizar-gestion
 */

import { jsPDF } from 'jspdf';
import { formatCoordinate7Decimals, isValidNonZeroCoordinate } from './visitPersistenceService';
import { sanitizeCsvCell } from './coordinatesExportService';
import { formatEcuadorLocalIso, getEcuadorTodayDateString } from '../utils/ecuadorTime';

export const LATINA_RUTERO_CONSULTAR_PATH = '/api/syspro/geolatina/rutero/consultar';
export const LATINA_RUTERO_GUARDAR_PATH = '/api/syspro/geolatina/rutero/guardar';
export const LATINA_RUTERO_ACTUALIZAR_GESTION_PATH =
  '/api/syspro/geolatina/rutero/actualizar-gestion';

export type RuteroGestionPlanificada =
  | 'Venta'
  | 'Cobranza'
  | 'Seguimiento'
  | 'Entrega'
  | 'Prospección'
  | 'Visita Técnica';

export type RuteroItemEstado = 'PENDIENTE' | 'CUMPLIDA' | 'REPROGRAMADA' | 'NO_VISITADO';

export const RUTERO_GESTIONES_PLANIFICADAS: RuteroGestionPlanificada[] = [
  'Venta',
  'Cobranza',
  'Seguimiento',
  'Entrega',
  'Prospección',
  'Visita Técnica',
];

export const RUTERO_ESTADOS: RuteroItemEstado[] = [
  'PENDIENTE',
  'CUMPLIDA',
  'REPROGRAMADA',
  'NO_VISITADO',
];

export const RUTERO_DAY_NAMES = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

export const WEEKLY_RUTERO_CSV_HEADERS = [
  'Día',
  'Fecha',
  'Orden',
  'Código Cliente',
  'Cliente',
  'Dirección',
  'Coordenadas (Lat, Lng)',
  'Tipo (Planificado / Adicional)',
  'Gestión Planificada',
  'Estado',
  'Gestión Realizada',
] as const;

export interface WeeklyRuteroItem {
  id: string;
  semanaInicio: string; // YYYY-MM-DD (Lunes)
  fechaDia: string; // YYYY-MM-DD (Lun..Sáb)
  diaSemana: number; // 1=Lunes .. 6=Sábado
  usuarioAsignado: string;
  nombreUsuarioAsignado: string;
  ordenVisita: number;
  codigoCliente: string;
  nombreCliente: string;
  direccionCliente: string;
  latCliente: number | null;
  lngCliente: number | null;
  gestionPlanificada: RuteroGestionPlanificada;
  detalleObjetivo: string;
  esAdicional: boolean;
  estado: RuteroItemEstado;
  gestionRealizada: string;
  fechaGestion?: string | null;
  creadoPor?: string;
  actualizadoPor?: string;
  actualizadoEn?: string;
}

export interface WeeklyRuteroDay {
  diaSemana: number; // 1..6
  dayName: (typeof RUTERO_DAY_NAMES)[number];
  shortDayName: string;
  fechaYmd: string; // YYYY-MM-DD
  fechaDisplay: string; // DD/MM/YYYY
  isToday: boolean;
}

export interface WeeklyRuteroSummary {
  plannedCount: number;
  plannedCompletedCount: number;
  adicionalesCount: number;
  adicionalesCompletedCount: number;
  totalCount: number;
  totalCompletedCount: number;
  compliancePct: number;
}

export interface WeeklyRuteroExportMeta {
  usuarioAsignado: string;
  nombreUsuarioAsignado: string;
  zona?: string;
  semanaInicio: string;
  generadoPor?: string;
}

// ============================================================================
// UTILIDADES PURAS DE CALENDARIO SEMANAL (LUNES A SÁBADO — ECUADOR UTC-5)
// ============================================================================

function parseYmdToUtcNoon(ymd: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim().slice(0, 10));
  if (!match) {
    const today = getEcuadorTodayDateString();
    const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today)!;
    return new Date(Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]), 12, 0, 0));
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0));
}

function formatUtcNoonToYmd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatYmdToDmy(ymd: string): string {
  const clean = String(ymd || '').trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) return clean;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/**
 * Devuelve la fecha del LUNES (`YYYY-MM-DD`) correspondiente a la semana de `dateYmd`
 * (si no se envía, usa la fecha actual de Ecuador `America/Guayaquil`).
 * Si cae en Domingo (getUTCDay() === 0), toma el Lunes de esa semana laboral que termina (o -6 días).
 */
export function getMondayOfWeekEcuador(dateYmd?: string): string {
  const base = parseYmdToUtcNoon(dateYmd || getEcuadorTodayDateString());
  const dayOfWeek = base.getUTCDay(); // 0=Dom, 1=Lun, ..., 6=Sáb
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  base.setUTCDate(base.getUTCDate() + diffToMonday);
  return formatUtcNoonToYmd(base);
}

/**
 * Desplaza una fecha de lunes semanal en `deltaWeeks` semanas (+1 siguiente, -1 anterior).
 */
export function shiftWeekMonday(semanaInicioYmd: string, deltaWeeks: number): string {
  const monday = parseYmdToUtcNoon(getMondayOfWeekEcuador(semanaInicioYmd));
  monday.setUTCDate(monday.getUTCDate() + Math.trunc(deltaWeeks) * 7);
  return formatUtcNoonToYmd(monday);
}

/**
 * Genera exactamente los 6 días fijos laborales: Lunes, Martes, Miércoles, Jueves, Viernes y Sábado.
 */
export function buildMondayToSaturdayDays(
  semanaInicioYmd: string,
  todayYmd: string = getEcuadorTodayDateString()
): WeeklyRuteroDay[] {
  const monday = parseYmdToUtcNoon(getMondayOfWeekEcuador(semanaInicioYmd));
  const shortNames = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const days: WeeklyRuteroDay[] = [];

  for (let i = 0; i < 6; i += 1) {
    const d = new Date(monday.getTime());
    d.setUTCDate(monday.getUTCDate() + i);
    const fechaYmd = formatUtcNoonToYmd(d);
    days.push({
      diaSemana: i + 1,
      dayName: RUTERO_DAY_NAMES[i],
      shortDayName: shortNames[i],
      fechaYmd,
      fechaDisplay: formatYmdToDmy(fechaYmd),
      isToday: fechaYmd === todayYmd,
    });
  }

  return days;
}

export function formatWeekRangeLabel(semanaInicioYmd: string): string {
  const days = buildMondayToSaturdayDays(semanaInicioYmd);
  const mon = days[0];
  const sat = days[5];
  if (!mon || !sat) return semanaInicioYmd;
  return `Lun ${mon.fechaDisplay.slice(0, 5)} – Sáb ${sat.fechaDisplay}`;
}

export function getDayNameForYmd(fechaYmd: string): string {
  const d = parseYmdToUtcNoon(fechaYmd);
  const dow = d.getUTCDay(); // 1..6
  if (dow >= 1 && dow <= 6) return RUTERO_DAY_NAMES[dow - 1];
  return 'Domingo';
}

export function computeWeeklyRuteroSummary(items: WeeklyRuteroItem[]): WeeklyRuteroSummary {
  let plannedCount = 0;
  let plannedCompletedCount = 0;
  let adicionalesCount = 0;
  let adicionalesCompletedCount = 0;

  for (const item of items || []) {
    const completed = item.estado === 'CUMPLIDA';
    if (item.esAdicional) {
      adicionalesCount += 1;
      if (completed) adicionalesCompletedCount += 1;
    } else {
      plannedCount += 1;
      if (completed) plannedCompletedCount += 1;
    }
  }

  const totalCount = plannedCount + adicionalesCount;
  const totalCompletedCount = plannedCompletedCount + adicionalesCompletedCount;
  // Cumplimiento: % sobre planificadas (o sobre totales si solo hay adicionales)
  const denominator = plannedCount > 0 ? plannedCount : totalCount;
  const numerator = plannedCount > 0 ? plannedCompletedCount : totalCompletedCount;
  const compliancePct =
    denominator > 0 ? Math.min(100, Math.round((numerator / denominator) * 100)) : 0;

  return {
    plannedCount,
    plannedCompletedCount,
    adicionalesCount,
    adicionalesCompletedCount,
    totalCount,
    totalCompletedCount,
    compliancePct,
  };
}

// ============================================================================
// NORMALIZACIÓN Y CONSUMO POST DE LATINAWEBAPI
// ============================================================================

function normalizeRuteroGestion(raw: unknown): RuteroGestionPlanificada {
  const v = String(raw || '').trim().toLowerCase();
  if (v.includes('venta') || v.includes('pedido')) return 'Venta';
  if (v.includes('cobran') || v.includes('cobro')) return 'Cobranza';
  if (v.includes('entreg') || v.includes('despach')) return 'Entrega';
  if (v.includes('prospec')) return 'Prospección';
  if (v.includes('tecn') || v.includes('técn')) return 'Visita Técnica';
  return 'Seguimiento';
}

function normalizeRuteroEstado(raw: unknown): RuteroItemEstado {
  const v = String(raw || '').trim().toUpperCase().replace(/\s+/g, '_');
  if (v === 'CUMPLIDA' || v === 'COMPLETADA' || v === 'VISITADO') return 'CUMPLIDA';
  if (v === 'REPROGRAMADA' || v === 'REPROGRAMADO') return 'REPROGRAMADA';
  if (v === 'NO_VISITADO' || v === 'NO_VISITADA' || v === 'CERRADO') return 'NO_VISITADO';
  return 'PENDIENTE';
}

export function normalizeWeeklyRuteroItems(raw: unknown): WeeklyRuteroItem[] {
  let rows: any[] = [];
  if (Array.isArray(raw)) {
    rows = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const candidate =
      obj.items ??
      obj.Items ??
      obj.rutero ??
      obj.Rutero ??
      obj.data ??
      obj.Data ??
      obj.records;
    if (Array.isArray(candidate)) {
      rows = candidate;
    } else if (obj.item && typeof obj.item === 'object') {
      rows = [obj.item];
    }
  }

  const normalized: WeeklyRuteroItem[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    if (!r || typeof r !== 'object') continue;
    const fechaDia = String(r.fechaDia ?? r.FechaDia ?? r.fecha ?? r.Fecha ?? '')
      .trim()
      .slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaDia)) continue;

    const semanaInicio = getMondayOfWeekEcuador(
      String(r.semanaInicio ?? r.SemanaInicio ?? fechaDia).trim().slice(0, 10)
    );
    const d = parseYmdToUtcNoon(fechaDia);
    const dow = d.getUTCDay();
    const diaSemana = dow >= 1 && dow <= 6 ? dow : 1;

    const rawLat = r.latCliente ?? r.LatCliente ?? r.lat ?? r.Lat;
    const rawLng = r.lngCliente ?? r.LngCliente ?? r.lng ?? r.Lng;
    const validCoord =
      rawLat !== null &&
      rawLat !== undefined &&
      rawLng !== null &&
      rawLng !== undefined &&
      isValidNonZeroCoordinate(rawLat, rawLng);

    normalized.push({
      id: String(
        r.id ?? r.Id ?? r.idRuteroItem ?? r.IdRuteroItem ?? `rut-${fechaDia}-${i + 1}`
      ).trim(),
      semanaInicio,
      fechaDia,
      diaSemana,
      usuarioAsignado: String(
        r.usuarioAsignado ?? r.UsuarioAsignado ?? r.usuario ?? r.Usuario ?? ''
      )
        .trim()
        .toUpperCase(),
      nombreUsuarioAsignado: String(
        r.nombreUsuarioAsignado ??
          r.NombreUsuarioAsignado ??
          r.nombreCompleto ??
          r.usuarioAsignado ??
          ''
      ).trim(),
      ordenVisita: Math.max(1, Math.round(Number(r.ordenVisita ?? r.OrdenVisita ?? r.orden) || i + 1)),
      codigoCliente: String(r.codigoCliente ?? r.CodigoCliente ?? '').trim(),
      nombreCliente: String(
        r.nombreCliente ?? r.NombreCliente ?? 'Cliente sin nombre'
      ).trim(),
      direccionCliente: String(
        r.direccionCliente ?? r.DireccionCliente ?? r.direccion ?? r.Direccion ?? ''
      ).trim(),
      latCliente: validCoord ? formatCoordinate7Decimals(Number(rawLat)) : null,
      lngCliente: validCoord ? formatCoordinate7Decimals(Number(rawLng)) : null,
      gestionPlanificada: normalizeRuteroGestion(
        r.gestionPlanificada ?? r.GestionPlanificada ?? r.tipoVisita
      ),
      detalleObjetivo: String(
        r.detalleObjetivo ?? r.DetalleObjetivo ?? r.objetivo ?? r.Objetivo ?? ''
      ).trim(),
      esAdicional: Boolean(r.esAdicional ?? r.EsAdicional),
      estado: normalizeRuteroEstado(r.estado ?? r.Estado),
      gestionRealizada: String(
        r.gestionRealizada ?? r.GestionRealizada ?? r.observaciones ?? ''
      ).trim(),
      fechaGestion: r.fechaGestion ?? r.FechaGestion ? String(r.fechaGestion ?? r.FechaGestion) : null,
      creadoPor: r.creadoPor ? String(r.creadoPor) : undefined,
      actualizadoPor: r.actualizadoPor ? String(r.actualizadoPor) : undefined,
      actualizadoEn: r.actualizadoEn ? String(r.actualizadoEn) : undefined,
    });
  }

  return normalized.sort((a, b) => {
    if (a.fechaDia !== b.fechaDia) return a.fechaDia.localeCompare(b.fechaDia);
    if (a.ordenVisita !== b.ordenVisita) return a.ordenVisita - b.ordenVisita;
    return a.nombreCliente.localeCompare(b.nombreCliente);
  });
}

function buildRuteroHeaders(params: {
  apiBaseUrl?: string;
  apiKey?: string;
  targetPath: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const cleanKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';
  if (cleanKey) {
    headers['X-API-KEY'] = cleanKey;
    headers['X-Latina-ApiKey'] = cleanKey;
  }
  if (params.apiBaseUrl && params.apiBaseUrl.trim()) {
    const cleanBase = params.apiBaseUrl.trim().replace(/\/+$/, '');
    headers['x-syspro-target-base'] = cleanBase;
    headers['X-Syspro-Api-Base-Url'] = cleanBase;
  }
  if (params.targetPath) {
    headers['x-syspro-target-path'] = params.targetPath;
    headers['X-Syspro-Endpoint-Path'] = params.targetPath;
  }
  return headers;
}

export async function consultarRuteroSemanal(
  params: {
    apiBaseUrl?: string;
    apiKey?: string;
    endpointPath?: string;
    usuario: string;
    nivel: number;
    semanaInicio: string;
    usuarioFiltro?: string;
  },
  fetchImpl?: typeof fetch
): Promise<{ ok: boolean; items: WeeklyRuteroItem[]; source?: string; error?: string }> {
  const fetchFn = fetchImpl || globalThis.fetch;
  const targetPath =
    params.endpointPath && params.endpointPath.trim().startsWith('/')
      ? params.endpointPath.trim()
      : LATINA_RUTERO_CONSULTAR_PATH;
  const cleanKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';

  const body = {
    ...(cleanKey ? { apiKey: cleanKey } : {}),
    usuario: String(params.usuario || '').trim(),
    nivel: Math.max(1, Math.min(4, Math.round(Number(params.nivel) || 1))),
    semanaInicio: getMondayOfWeekEcuador(params.semanaInicio),
    usuarioFiltro: String(params.usuarioFiltro || '').trim().toUpperCase(),
  };

  const useDirectUrl = Boolean(fetchImpl && params.apiBaseUrl);
  const url = useDirectUrl
    ? `${String(params.apiBaseUrl || '').replace(/\/+$/, '')}${targetPath}`
    : LATINA_RUTERO_CONSULTAR_PATH;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: buildRuteroHeaders({ apiBaseUrl: params.apiBaseUrl, apiKey: cleanKey, targetPath }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        items: [],
        error:
          (data && (data.error || data.mensaje || data.message)) ||
          `HTTP ${res.status} al consultar el rutero semanal`,
      };
    }
    return {
      ok: true,
      items: normalizeWeeklyRuteroItems(data),
      source: data?.source || 'LATINA_WEB_API',
    };
  } catch (err: any) {
    return {
      ok: false,
      items: [],
      error:
        err?.name === 'AbortError'
          ? 'Tiempo de espera agotado al consultar rutero semanal.'
          : err?.message || 'Error de red al consultar rutero semanal.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function guardarRuteroItem(
  params: {
    apiBaseUrl?: string;
    apiKey?: string;
    endpointPath?: string;
    usuario: string;
    nivel: number;
    item: Omit<WeeklyRuteroItem, 'id' | 'diaSemana' | 'semanaInicio'> & {
      id?: string;
      semanaInicio?: string;
    };
  },
  fetchImpl?: typeof fetch
): Promise<{ ok: boolean; item?: WeeklyRuteroItem; source?: string; error?: string }> {
  const fetchFn = fetchImpl || globalThis.fetch;
  const targetPath =
    params.endpointPath && params.endpointPath.trim().startsWith('/')
      ? params.endpointPath.trim()
      : LATINA_RUTERO_GUARDAR_PATH;
  const cleanKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';

  const semanaInicio = getMondayOfWeekEcuador(params.item.semanaInicio || params.item.fechaDia);
  const body = {
    ...(cleanKey ? { apiKey: cleanKey } : {}),
    usuario: String(params.usuario || '').trim(),
    nivel: Math.max(1, Math.min(4, Math.round(Number(params.nivel) || 1))),
    id: params.item.id || undefined,
    semanaInicio,
    fechaDia: params.item.fechaDia.slice(0, 10),
    usuarioAsignado: String(params.item.usuarioAsignado || params.usuario || '')
      .trim()
      .toUpperCase(),
    nombreUsuarioAsignado: String(
      params.item.nombreUsuarioAsignado || params.item.usuarioAsignado || ''
    ).trim(),
    ordenVisita: Math.max(1, Math.round(Number(params.item.ordenVisita) || 1)),
    codigoCliente: String(params.item.codigoCliente || '').trim(),
    nombreCliente: String(params.item.nombreCliente || '').trim(),
    direccionCliente: String(params.item.direccionCliente || '').trim(),
    latCliente:
      params.item.latCliente !== null &&
      params.item.lngCliente !== null &&
      isValidNonZeroCoordinate(params.item.latCliente, params.item.lngCliente)
        ? formatCoordinate7Decimals(params.item.latCliente)
        : null,
    lngCliente:
      params.item.latCliente !== null &&
      params.item.lngCliente !== null &&
      isValidNonZeroCoordinate(params.item.latCliente, params.item.lngCliente)
        ? formatCoordinate7Decimals(params.item.lngCliente)
        : null,
    gestionPlanificada: params.item.gestionPlanificada,
    detalleObjetivo: String(params.item.detalleObjetivo || '').trim(),
    esAdicional: Boolean(params.item.esAdicional),
    estado: params.item.estado || 'PENDIENTE',
    gestionRealizada: String(params.item.gestionRealizada || '').trim(),
    fechaRegistro: formatEcuadorLocalIso(),
  };

  const useDirectUrl = Boolean(fetchImpl && params.apiBaseUrl);
  const url = useDirectUrl
    ? `${String(params.apiBaseUrl || '').replace(/\/+$/, '')}${targetPath}`
    : LATINA_RUTERO_GUARDAR_PATH;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: buildRuteroHeaders({ apiBaseUrl: params.apiBaseUrl, apiKey: cleanKey, targetPath }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        error:
          (data && (data.error || data.mensaje || data.message)) ||
          `HTTP ${res.status} al guardar cliente en rutero`,
      };
    }
    const normalized = normalizeWeeklyRuteroItems(data?.item ? [data.item] : data);
    return {
      ok: true,
      item: normalized[0],
      source: data?.source || 'LATINA_WEB_API',
    };
  } catch (err: any) {
    return {
      ok: false,
      error:
        err?.name === 'AbortError'
          ? 'Tiempo de espera agotado al guardar en rutero.'
          : err?.message || 'Error de red al guardar en rutero.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function actualizarGestionRutero(
  params: {
    apiBaseUrl?: string;
    apiKey?: string;
    endpointPath?: string;
    usuario: string;
    nivel: number;
    idRuteroItem: string;
    estado: RuteroItemEstado;
    gestionRealizada: string;
    fechaGestion?: string;
  },
  fetchImpl?: typeof fetch
): Promise<{ ok: boolean; item?: WeeklyRuteroItem; source?: string; error?: string }> {
  const fetchFn = fetchImpl || globalThis.fetch;
  const targetPath =
    params.endpointPath && params.endpointPath.trim().startsWith('/')
      ? params.endpointPath.trim()
      : LATINA_RUTERO_ACTUALIZAR_GESTION_PATH;
  const cleanKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';

  const body = {
    ...(cleanKey ? { apiKey: cleanKey } : {}),
    usuario: String(params.usuario || '').trim(),
    nivel: Math.max(1, Math.min(4, Math.round(Number(params.nivel) || 1))),
    idRuteroItem: String(params.idRuteroItem || '').trim(),
    estado: params.estado,
    gestionRealizada: String(params.gestionRealizada || '').trim(),
    fechaGestion: params.fechaGestion || formatEcuadorLocalIso(),
  };

  const useDirectUrl = Boolean(fetchImpl && params.apiBaseUrl);
  const url = useDirectUrl
    ? `${String(params.apiBaseUrl || '').replace(/\/+$/, '')}${targetPath}`
    : LATINA_RUTERO_ACTUALIZAR_GESTION_PATH;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: buildRuteroHeaders({ apiBaseUrl: params.apiBaseUrl, apiKey: cleanKey, targetPath }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        error:
          (data && (data.error || data.mensaje || data.message)) ||
          `HTTP ${res.status} al actualizar gestión del rutero`,
      };
    }
    const normalized = normalizeWeeklyRuteroItems(data?.item ? [data.item] : data);
    return {
      ok: true,
      item: normalized[0],
      source: data?.source || 'LATINA_WEB_API',
    };
  } catch (err: any) {
    return {
      ok: false,
      error:
        err?.name === 'AbortError'
          ? 'Tiempo de espera agotado al actualizar gestión.'
          : err?.message || 'Error de red al actualizar gestión.',
    };
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// EXPORTACIÓN HOJA DE RUTA SEMANAL — EXCEL / CSV (UTF-8 BOM)
// ============================================================================

export function formatRuteroCoordsLabel(lat: number | null, lng: number | null): string {
  if (lat !== null && lng !== null && isValidNonZeroCoordinate(lat, lng)) {
    return `${formatCoordinate7Decimals(lat).toFixed(7)}, ${formatCoordinate7Decimals(lng).toFixed(7)}`;
  }
  return 'Sin coordenadas';
}

export function buildWeeklyRuteroCsv(
  items: WeeklyRuteroItem[],
  meta: WeeklyRuteroExportMeta
): string {
  const days = buildMondayToSaturdayDays(meta.semanaInicio);
  const dayByYmd = new Map(days.map((d) => [d.fechaYmd, d]));
  const summary = computeWeeklyRuteroSummary(items);

  const sorted = [...(items || [])].sort((a, b) => {
    if (a.fechaDia !== b.fechaDia) return a.fechaDia.localeCompare(b.fechaDia);
    return a.ordenVisita - b.ordenVisita;
  });

  const metaLines = [
    [
      sanitizeCsvCell('INDUSTRIAL LATINA S.A. — HOJA DE RUTA SEMANAL (GEO LATINA)'),
      sanitizeCsvCell(`Usuario: ${meta.nombreUsuarioAsignado || meta.usuarioAsignado} (${meta.usuarioAsignado})`),
      sanitizeCsvCell(`Semana: ${formatWeekRangeLabel(meta.semanaInicio)}`),
    ].join(','),
    '',
  ];

  const headerLine = WEEKLY_RUTERO_CSV_HEADERS.map((h) => sanitizeCsvCell(h)).join(',');

  const rows = sorted.map((it) => {
    const dayInfo = dayByYmd.get(it.fechaDia);
    const dayName = dayInfo ? dayInfo.dayName : getDayNameForYmd(it.fechaDia);
    const fechaDisplay = dayInfo ? dayInfo.fechaDisplay : formatYmdToDmy(it.fechaDia);
    const tipo = it.esAdicional ? 'Adicional' : 'Planificado';
    const gestionPlan = it.detalleObjetivo
      ? `${it.gestionPlanificada} — ${it.detalleObjetivo}`
      : it.gestionPlanificada;

    return [
      sanitizeCsvCell(dayName),
      sanitizeCsvCell(fechaDisplay),
      String(it.ordenVisita),
      sanitizeCsvCell(it.codigoCliente),
      sanitizeCsvCell(it.nombreCliente),
      sanitizeCsvCell(it.direccionCliente),
      sanitizeCsvCell(formatRuteroCoordsLabel(it.latCliente, it.lngCliente)),
      sanitizeCsvCell(tipo),
      sanitizeCsvCell(gestionPlan),
      sanitizeCsvCell(it.estado),
      sanitizeCsvCell(it.gestionRealizada),
    ].join(',');
  });

  const footerLines = [
    '',
    [
      sanitizeCsvCell('RESUMEN SEMANAL'),
      sanitizeCsvCell(`Planificadas: ${summary.plannedCount}`),
      sanitizeCsvCell(`Planificadas Cumplidas: ${summary.plannedCompletedCount}`),
      sanitizeCsvCell(`Adicionales: ${summary.adicionalesCount}`),
      sanitizeCsvCell(`Adicionales Cumplidas: ${summary.adicionalesCompletedCount}`),
      sanitizeCsvCell(`Total Visitas: ${summary.totalCount}`),
      sanitizeCsvCell(`Cumplimiento: ${summary.compliancePct}%`),
    ].join(','),
  ];

  return `\uFEFF${[...metaLines, headerLine, ...rows, ...footerLines].join('\r\n')}`;
}

export function buildWeeklyRuteroFilename(
  meta: WeeklyRuteroExportMeta,
  ext: 'pdf' | 'csv'
): string {
  const userSlug = String(meta.usuarioAsignado || 'USUARIO')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_');
  const weekSlug = getMondayOfWeekEcuador(meta.semanaInicio);
  return `Hoja_de_Ruta_${userSlug}_Semana_${weekSlug}.${ext}`;
}

export function downloadWeeklyRuteroCsv(
  items: WeeklyRuteroItem[],
  meta: WeeklyRuteroExportMeta
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const csv = buildWeeklyRuteroCsv(items, meta);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = buildWeeklyRuteroFilename(meta, 'csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// EXPORTACIÓN HOJA DE RUTA SEMANAL — PDF CORPORATIVO (jsPDF A4 LANDSCAPE)
// ============================================================================

export interface PdfLogoAsset {
  dataUrl: string;
  aspectRatio: number; // width / height
}

async function resolveUndistortedLogoAsset(
  customLogoUrlOrBase64?: string | null
): Promise<PdfLogoAsset | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const tryLoad = (src: string): Promise<PdfLogoAsset | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      const timer = window.setTimeout(() => resolve(null), 2500);
      img.onload = () => {
        window.clearTimeout(timer);
        try {
          const nw = img.naturalWidth || 240;
          const nh = img.naturalHeight || 240;
          const aspectRatio = Math.max(0.25, Math.min(6, nw / nh));
          const maxDim = 360;
          const canvas = document.createElement('canvas');
          if (aspectRatio >= 1) {
            canvas.width = maxDim;
            canvas.height = Math.max(40, Math.round(maxDim / aspectRatio));
          } else {
            canvas.height = maxDim;
            canvas.width = Math.max(40, Math.round(maxDim * aspectRatio));
          }
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve({
            dataUrl: canvas.toDataURL('image/png'),
            aspectRatio: canvas.width / canvas.height,
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });

  if (customLogoUrlOrBase64 && customLogoUrlOrBase64.trim()) {
    const custom = await tryLoad(customLogoUrlOrBase64.trim());
    if (custom) return custom;
  }

  return tryLoad('/logo-industrial-latina.png');
}

function drawVectorCorporateEmblem(doc: jsPDF, x: number, y: number, size: number): void {
  const cx = x + size / 2;
  const cy = y + size * 0.44;
  const rOuter = size * 0.34;
  const rInner = size * 0.23;

  doc.setFillColor(211, 47, 47);
  doc.triangle(
    cx - rInner * 0.6,
    cy + rInner * 0.6,
    cx - rOuter * 0.9,
    y + size,
    cx - rInner * 0.1,
    y + size * 0.92,
    'F'
  );
  doc.triangle(
    cx + rInner * 0.6,
    cy + rInner * 0.6,
    cx + rOuter * 0.9,
    y + size,
    cx + rInner * 0.1,
    y + size * 0.92,
    'F'
  );

  doc.setFillColor(15, 53, 104);
  doc.circle(cx, cy, rOuter, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.45);
  doc.circle(cx, cy, rOuter * 0.8, 'S');

  doc.setFillColor(245, 183, 0);
  doc.circle(cx, cy, rInner, 'F');
  doc.setTextColor(15, 53, 104);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('L', cx, cy + 1.3, { align: 'center' });
}

/**
 * Construye el PDF corporativo A4 Horizontal ("Hoja de Ruta Semanal") de Industrial Latina S.A.
 */
export function createWeeklyRuteroJsPdf(
  items: WeeklyRuteroItem[],
  meta: WeeklyRuteroExportMeta,
  logoAsset?: PdfLogoAsset | null
): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const marginX = 11;
  const contentW = pageW - marginX * 2; // 275mm
  const summary = computeWeeklyRuteroSummary(items);
  const days = buildMondayToSaturdayDays(meta.semanaInicio);
  const weekRangeLabel = formatWeekRangeLabel(meta.semanaInicio);
  const generatedLabel = formatEcuadorLocalIso().replace('T', ' ').slice(0, 19);

  // Column widths summing strictly to 275mm
  const cols = [
    { label: 'Día / Fecha', w: 22 },
    { label: 'Ord', w: 9 },
    { label: 'Cód.', w: 18 },
    { label: 'Cliente', w: 42 },
    { label: 'Dirección', w: 38 },
    { label: 'Coordenadas (Lat, Lng)', w: 34 },
    { label: 'Tipo', w: 19 },
    { label: 'Gestión Planificada', w: 35 },
    { label: 'Estado', w: 21 },
    { label: 'Gestión Realizada', w: 37 },
  ];

  const drawPageHeader = (pageNumber: number) => {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageW, pageH, 'F');

    // Franja superior corporativa (#0F172A + #D97706)
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, 8, contentW * 0.72, 1.8, 'F');
    doc.setFillColor(217, 119, 6);
    doc.rect(marginX + contentW * 0.72, 8, contentW * 0.28, 1.8, 'F');

    const headerY = 12;
    const maxLogoW = 36;
    const maxLogoH = 15;
    let textStartX = marginX + 18;

    if (logoAsset?.dataUrl) {
      try {
        const ar = logoAsset.aspectRatio || 1;
        let drawW = maxLogoH * ar;
        let drawH = maxLogoH;
        if (drawW > maxLogoW) {
          drawW = maxLogoW;
          drawH = maxLogoW / ar;
        }
        const drawY = headerY + (maxLogoH - drawH) / 2;
        doc.addImage(logoAsset.dataUrl, 'PNG', marginX, drawY, drawW, drawH);
        textStartX = marginX + drawW + 4;
      } catch {
        drawVectorCorporateEmblem(doc, marginX, headerY, 15);
      }
    } else {
      drawVectorCorporateEmblem(doc, marginX, headerY, 15);
    }

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('INDUSTRIAL LATINA S.A.', textStartX, headerY + 5);

    doc.setTextColor(217, 119, 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('GEO LATINA · HOJA DE RUTA SEMANAL (LUNES A SÁBADO)', textStartX, headerY + 9.5);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `Ejecutivo: ${meta.nombreUsuarioAsignado || meta.usuarioAsignado} (${meta.usuarioAsignado})${meta.zona ? ` · Zona: ${meta.zona}` : ''}`,
      textStartX,
      headerY + 13.8
    );

    // Caja derecha con período semanal y resumen
    const boxW = 92;
    const boxX = pageW - marginX - boxW;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.4);
    doc.roundedRect(boxX, headerY, boxW, 15.5, 1.8, 1.8, 'S');
    doc.setFillColor(217, 119, 6);
    doc.rect(boxX + 0.4, headerY + 0.4, boxW - 0.8, 1, 'F');

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(`SEMANA: ${weekRangeLabel}`, boxX + boxW / 2, headerY + 5.6, { align: 'center' });

    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(
      `Planificadas: ${summary.plannedCount} (${summary.plannedCompletedCount} cumpl.) · Adicionales: ${summary.adicionalesCount} · Cumpl: ${summary.compliancePct}%`,
      boxX + boxW / 2,
      headerY + 10,
      { align: 'center' }
    );
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(6.5);
    doc.text(`Emitido: ${generatedLabel} (ECT) · Pág. ${pageNumber}`, boxX + boxW / 2, headerY + 13.8, {
      align: 'center',
    });

    // Encabezado de tabla
    const tableHeaderY = 30.5;
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, tableHeaderY, contentW, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);

    let cx = marginX;
    for (const col of cols) {
      doc.text(col.label, cx + 1.5, tableHeaderY + 4.6);
      cx += col.w;
    }

    return tableHeaderY + 7;
  };

  let pageNumber = 1;
  let y = drawPageHeader(pageNumber);

  const itemsByDay = new Map<string, WeeklyRuteroItem[]>();
  for (const d of days) {
    itemsByDay.set(d.fechaYmd, []);
  }
  for (const it of items || []) {
    const arr = itemsByDay.get(it.fechaDia);
    if (arr) {
      arr.push(it);
    } else {
      itemsByDay.set(it.fechaDia, [it]);
    }
  }

  for (const day of days) {
    const dayItems = (itemsByDay.get(day.fechaYmd) || []).sort(
      (a, b) => a.ordenVisita - b.ordenVisita
    );

    if (y > pageH - 28) {
      doc.addPage();
      pageNumber += 1;
      y = drawPageHeader(pageNumber);
    }

    // Banda separadora del día (Lun..Sáb)
    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, y, contentW, 5.5, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(marginX, y + 5.5, marginX + contentW, y + 5.5);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.text(
      `${day.dayName.toUpperCase()} · ${day.fechaDisplay}  (${dayItems.length} ${dayItems.length === 1 ? 'cliente' : 'clientes'})`,
      marginX + 2,
      y + 3.8
    );
    y += 5.5;

    if (dayItems.length === 0) {
      doc.setTextColor(148, 163, 184);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.8);
      doc.text('Sin clientes planificados ni adicionales registrados para este día.', marginX + 3, y + 4);
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + 5.8, marginX + contentW, y + 5.8);
      y += 6;
      continue;
    }

    for (const item of dayItems) {
      const gestionPlanText = item.detalleObjetivo
        ? `${item.gestionPlanificada}: ${item.detalleObjetivo}`
        : item.gestionPlanificada;

      const cellValues = [
        `${day.shortDayName} ${day.fechaDisplay.slice(0, 5)}`,
        String(item.ordenVisita),
        item.codigoCliente || '—',
        item.nombreCliente || '—',
        item.direccionCliente || '—',
        formatRuteroCoordsLabel(item.latCliente, item.lngCliente),
        item.esAdicional ? 'ADICIONAL' : 'Planificado',
        gestionPlanText,
        item.estado,
        item.gestionRealizada || '—',
      ];

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      const wrappedCols = cellValues.map((txt, idx) =>
        doc.splitTextToSize(String(txt), Math.max(6, cols[idx].w - 2.6)) as string[]
      );
      const maxLines = Math.max(1, ...wrappedCols.map((lines) => Math.min(3, lines.length)));
      const rowH = Math.max(6.2, maxLines * 3.1 + 2.4);

      if (y + rowH > pageH - 22) {
        doc.addPage();
        pageNumber += 1;
        y = drawPageHeader(pageNumber);
      }

      if (item.esAdicional) {
        doc.setFillColor(255, 251, 235); // suave ámbar para adicionales
        doc.rect(marginX, y, contentW, rowH, 'F');
      }

      let cx = marginX;
      for (let cIdx = 0; cIdx < cols.length; cIdx += 1) {
        const lines = wrappedCols[cIdx].slice(0, 3);
        if (cIdx === 6 && item.esAdicional) {
          doc.setTextColor(180, 83, 9);
          doc.setFont('helvetica', 'bold');
        } else if (cIdx === 8) {
          doc.setFont('helvetica', 'bold');
          if (item.estado === 'CUMPLIDA') doc.setTextColor(5, 150, 105);
          else if (item.estado === 'NO_VISITADO') doc.setTextColor(220, 38, 38);
          else if (item.estado === 'REPROGRAMADA') doc.setTextColor(217, 119, 6);
          else doc.setTextColor(71, 85, 105);
        } else {
          doc.setTextColor(30, 41, 59);
          doc.setFont('helvetica', cIdx === 3 ? 'bold' : 'normal');
        }
        doc.text(lines, cx + 1.3, y + 3.6);
        cx += cols[cIdx].w;
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(marginX, y + rowH, marginX + contentW, y + rowH);
      y += rowH;
    }
  }

  // Pie de totales y cumplimiento
  if (y > pageH - 20) {
    doc.addPage();
    pageNumber += 1;
    y = drawPageHeader(pageNumber);
  }

  const footerY = Math.max(y + 4, pageH - 18);
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, footerY, contentW, 11, 1.5, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(
    `RESUMEN SEMANAL · Planificadas: ${summary.plannedCount} | Planificadas Cumplidas: ${summary.plannedCompletedCount} | Adicionales: ${summary.adicionalesCount} (${summary.adicionalesCompletedCount} cumpl.) | Total Clientes: ${summary.totalCount}`,
    marginX + 3,
    footerY + 5
  );

  doc.setTextColor(251, 191, 36);
  doc.setFontSize(8.5);
  doc.text(
    `CUMPLIMIENTO: ${summary.compliancePct}%`,
    marginX + contentW - 3,
    footerY + 5,
    { align: 'right' }
  );

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text(
    'Industrial Latina S.A. · GEO LATINA — Documento operativo generado con coordenadas reales y seguimiento de gestiones en campo.',
    marginX + 3,
    footerY + 9
  );

  return doc;
}

export async function downloadWeeklyRuteroPdf(
  items: WeeklyRuteroItem[],
  meta: WeeklyRuteroExportMeta,
  customLogoUrlOrBase64?: string | null
): Promise<void> {
  const logoAsset = await resolveUndistortedLogoAsset(customLogoUrlOrBase64);
  const doc = createWeeklyRuteroJsPdf(items, meta, logoAsset);
  doc.save(buildWeeklyRuteroFilename(meta, 'pdf'));
}
