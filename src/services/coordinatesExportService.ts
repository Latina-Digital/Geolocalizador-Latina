/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Servicio Exclusivo de Exportación de Base de Coordenadas GPS — GEO LATINA / LatinaWebApi
 *
 * Reglas estrictas:
 *  - Acceso EXCLUSIVO para el Super Administrador `XBRIONES` (o Nivel Jerárquico 4).
 *  - Consume `POST ${SYSPRO_API_BASE_URL}/api/syspro/geolatina/visitas/exportar-coordenadas`
 *    enviando `apiKey` limpia en el body JSON y en la cabecera `X-API-KEY`.
 *  - Formatea Latitud y Longitud a exactamente 7 decimales (`-2.1709979`, `-79.9223592`).
 *  - Genera archivo CSV compatible con Excel (UTF-8 BOM) con neutralización de fórmulas CSV
 *    y las 13 columnas exactas requeridas por Industrial Latina.
 */

import { formatCoordinate7Decimals, isValidNonZeroCoordinate } from './visitPersistenceService';
import { getEcuadorTodayDateString, normalizeToEcuadorLocalIso } from '../utils/ecuadorTime';

export const LATINA_VISITAS_EXPORTAR_COORDENADAS_PATH =
  '/api/syspro/geolatina/visitas/exportar-coordenadas';

export const COORDINATES_EXPORT_CSV_HEADERS = [
  'CodigoCliente',
  'NombreCliente',
  'DireccionCliente',
  'Latitud',
  'Longitud',
  'PrecisionMetros',
  'Usuario',
  'NombreVendedor',
  'Zona',
  'TipoVisita',
  'Resultado',
  'GestionRealizada',
  'FechaRegistro',
] as const;

export interface CoordinatesExportRow {
  codigoCliente: string;
  nombreCliente: string;
  direccionCliente: string;
  latitud: number;
  longitud: number;
  precisionMetros: number | null;
  usuario: string;
  nombreVendedor: string;
  zona: string;
  tipoVisita: string;
  resultado: string;
  gestionRealizada: string;
  fechaRegistro: string;
}

export interface CoordinatesExportRequest {
  apiBaseUrl?: string;
  apiKey?: string;
  endpointPath?: string;
  usuario: string;
  nivel: number;
  fechaInicio: string;
  fechaFin: string;
  soloUltimaPorCliente: boolean;
  adminAuthToken?: string;
}

export interface CoordinatesExportResult {
  ok: boolean;
  rows: CoordinatesExportRow[];
  source?: string;
  error?: string;
}

/**
 * Verificación estricta de autorización para descargar la Base de Coordenadas GPS.
 * Exclusivo para el Super Administrador `XBRIONES` o Nivel Jerárquico 4.
 * Oculto y bloqueado para el resto de usuarios y roles.
 */
export function canDownloadCoordinatesBase(
  realUser?: {
    usuario?: string | null;
    rol?: string | null;
    role?: string | null;
    hierarchyLevel?: number | null;
    nivelJerarquico?: number | null;
    isSuperAdmin?: boolean | null;
  } | null
): boolean {
  if (!realUser) return false;
  const normalizedUser = String(realUser.usuario || '')
    .trim()
    .toUpperCase();
  if (normalizedUser === 'XBRIONES') {
    return true;
  }
  const level = Number(realUser.hierarchyLevel ?? realUser.nivelJerarquico ?? 0);
  if (Number.isFinite(level) && level >= 4) {
    return true;
  }
  const roleStr = String(realUser.rol ?? realUser.role ?? '')
    .trim()
    .toUpperCase();
  if (
    Boolean(realUser.isSuperAdmin) &&
    (roleStr.includes('SUPER') || roleStr.includes('ADMIN') || normalizedUser === 'XBRIONES')
  ) {
    return true;
  }
  return false;
}

/**
 * Neutraliza fórmulas potencialmente maliciosas en CSV (Excel / Calc)
 * manteniendo intactos los números negativos puros como coordenadas GPS (`-2.1709979`).
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let str = String(value).replace(/\r\n/g, ' ').replace(/\n/g, ' ');
  const isPureNumeric = /^-?\d+(\.\d+)?$/.test(str.trim());
  if (!isPureNumeric && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildExportCoordinatesPayload(params: {
  apiKey?: string;
  usuario: string;
  nivel: number;
  fechaInicio: string;
  fechaFin: string;
  soloUltimaPorCliente: boolean;
}): Record<string, unknown> {
  const cleanKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';
  const today = getEcuadorTodayDateString();
  const fechaInicio = String(params.fechaInicio || today).trim().slice(0, 10);
  const fechaFin = String(params.fechaFin || fechaInicio).trim().slice(0, 10);
  return {
    ...(cleanKey ? { apiKey: cleanKey } : {}),
    usuario: String(params.usuario || '').trim(),
    nivel: Math.max(1, Math.min(4, Math.round(Number(params.nivel) || 1))),
    fechaInicio,
    fechaFin,
    soloUltimaPorCliente: Boolean(params.soloUltimaPorCliente),
  };
}

export function normalizeCoordinatesExportRows(
  raw: unknown,
  soloUltimaPorCliente = false
): CoordinatesExportRow[] {
  let items: any[] = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const candidate =
      obj.coordenadas ??
      obj.Coordenadas ??
      obj.visitas ??
      obj.Visitas ??
      obj.data ??
      obj.Data ??
      obj.rows ??
      obj.items ??
      obj.records;
    if (Array.isArray(candidate)) {
      items = candidate;
    }
  }

  const parsed: CoordinatesExportRow[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const lat = Number(
      item.latitud ?? item.Latitud ?? item.latVisita ?? item.LatVisita ?? item.lat ?? item.Lat
    );
    const lng = Number(
      item.longitud ?? item.Longitud ?? item.lngVisita ?? item.LngVisita ?? item.lng ?? item.Lng
    );
    if (!isValidNonZeroCoordinate(lat, lng)) continue;

    const rawPrec =
      item.precisionMetros ?? item.PrecisionMetros ?? item.precision ?? item.Precision;
    const precisionMetros =
      rawPrec !== null && rawPrec !== undefined && Number.isFinite(Number(rawPrec))
        ? Number(Number(rawPrec).toFixed(1))
        : null;

    const rawDate =
      item.fechaRegistro ??
      item.FechaRegistro ??
      item.fechaCheckIn ??
      item.FechaCheckIn ??
      item.timestamp ??
      item.fecha;

    parsed.push({
      codigoCliente: String(item.codigoCliente ?? item.CodigoCliente ?? '').trim(),
      nombreCliente: String(
        item.nombreCliente ?? item.NombreCliente ?? 'Cliente sin nombre'
      ).trim(),
      direccionCliente: String(
        item.direccionCliente ?? item.DireccionCliente ?? item.direccion ?? item.Direccion ?? ''
      ).trim(),
      latitud: formatCoordinate7Decimals(lat),
      longitud: formatCoordinate7Decimals(lng),
      precisionMetros,
      usuario: String(item.usuario ?? item.Usuario ?? '').trim(),
      nombreVendedor: String(
        item.nombreVendedor ??
          item.NombreVendedor ??
          item.nombreCompleto ??
          item.NombreCompleto ??
          item.usuario ??
          ''
      ).trim(),
      zona: String(item.zona ?? item.Zona ?? '').trim(),
      tipoVisita: String(item.tipoVisita ?? item.TipoVisita ?? 'Seguimiento').trim(),
      resultado: String(item.resultado ?? item.Resultado ?? 'Visitado').trim(),
      gestionRealizada: String(
        item.gestionRealizada ??
          item.GestionRealizada ??
          item.observaciones ??
          item.Observaciones ??
          ''
      ).trim(),
      fechaRegistro: rawDate ? normalizeToEcuadorLocalIso(String(rawDate)) : '',
    });
  }

  // Ordenar del más reciente al más antiguo
  parsed.sort((a, b) => b.fechaRegistro.localeCompare(a.fechaRegistro));

  if (!soloUltimaPorCliente) {
    return parsed;
  }

  // Mantener únicamente la última coordenada verificada por cliente
  const seenClients = new Set<string>();
  const latestPerClient: CoordinatesExportRow[] = [];
  for (const row of parsed) {
    const clientKey = (row.codigoCliente || row.nombreCliente).trim().toUpperCase();
    if (!clientKey) continue;
    if (seenClients.has(clientKey)) continue;
    seenClients.add(clientKey);
    latestPerClient.push(row);
  }
  return latestPerClient;
}

/**
 * Construye el CSV UTF-8 BOM compatible con Microsoft Excel con las 13 columnas exactas.
 */
export function buildCoordinatesBaseCsv(rows: CoordinatesExportRow[]): string {
  const headerLine = COORDINATES_EXPORT_CSV_HEADERS.join(',');
  const dataLines = (rows || []).map((r) =>
    [
      sanitizeCsvCell(r.codigoCliente),
      sanitizeCsvCell(r.nombreCliente),
      sanitizeCsvCell(r.direccionCliente),
      formatCoordinate7Decimals(r.latitud).toFixed(7),
      formatCoordinate7Decimals(r.longitud).toFixed(7),
      r.precisionMetros !== null && Number.isFinite(r.precisionMetros)
        ? String(r.precisionMetros)
        : '',
      sanitizeCsvCell(r.usuario),
      sanitizeCsvCell(r.nombreVendedor),
      sanitizeCsvCell(r.zona),
      sanitizeCsvCell(r.tipoVisita),
      sanitizeCsvCell(r.resultado),
      sanitizeCsvCell(r.gestionRealizada),
      sanitizeCsvCell(r.fechaRegistro),
    ].join(',')
  );

  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function buildCoordinatesExportFilename(
  fechaInicio: string,
  fechaFin: string,
  soloUltimaPorCliente: boolean
): string {
  const modeTag = soloUltimaPorCliente ? 'UltimaPorCliente' : 'HistorialCompleto';
  const start = String(fechaInicio || getEcuadorTodayDateString()).replace(/[^0-9-]/g, '');
  const end = String(fechaFin || start).replace(/[^0-9-]/g, '');
  return `GEOLATINA_Base_Coordenadas_GPS_${modeTag}_${start}_a_${end}.csv`;
}

export function downloadCoordinatesBaseCsv(
  rows: CoordinatesExportRow[],
  fechaInicio: string,
  fechaFin: string,
  soloUltimaPorCliente: boolean
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const csvContent = buildCoordinatesBaseCsv(rows);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = buildCoordinatesExportFilename(fechaInicio, fechaFin, soloUltimaPorCliente);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Consulta la Base de Coordenadas GPS vía POST a LatinaWebApi
 * (`/api/syspro/geolatina/visitas/exportar-coordenadas`) con `apiKey` en body JSON y cabecera `X-API-KEY`.
 */
export async function fetchCoordinatesBaseForExport(
  request: CoordinatesExportRequest,
  fetchImpl?: typeof fetch
): Promise<CoordinatesExportResult> {
  const fetchFn = fetchImpl || globalThis.fetch;
  const targetPath =
    request.endpointPath && request.endpointPath.trim().startsWith('/')
      ? request.endpointPath.trim()
      : LATINA_VISITAS_EXPORTAR_COORDENADAS_PATH;

  const cleanKey = typeof request.apiKey === 'string' ? request.apiKey.trim() : '';
  const body = buildExportCoordinatesPayload({
    apiKey: cleanKey,
    usuario: request.usuario,
    nivel: request.nivel,
    fechaInicio: request.fechaInicio,
    fechaFin: request.fechaFin,
    soloUltimaPorCliente: request.soloUltimaPorCliente,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (cleanKey) {
    headers['X-API-KEY'] = cleanKey;
    headers['X-Latina-ApiKey'] = cleanKey;
  }
  if (request.apiBaseUrl && request.apiBaseUrl.trim()) {
    const cleanBase = request.apiBaseUrl.trim().replace(/\/+$/, '');
    headers['x-syspro-target-base'] = cleanBase;
    headers['X-Syspro-Api-Base-Url'] = cleanBase;
  }
  if (targetPath) {
    headers['x-syspro-target-path'] = targetPath;
    headers['X-Syspro-Endpoint-Path'] = targetPath;
  }
  if (request.adminAuthToken && request.adminAuthToken.trim()) {
    const cleanToken = request.adminAuthToken.trim();
    headers.Authorization = `Bearer ${cleanToken}`;
    headers['x-geolatina-admin-token'] = cleanToken;
  }

  const useDirectUrl = Boolean(fetchImpl && request.apiBaseUrl);
  const url = useDirectUrl
    ? `${String(request.apiBaseUrl || '').replace(/\/+$/, '')}${targetPath}`
    : LATINA_VISITAS_EXPORTAR_COORDENADAS_PATH;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        rows: [],
        error:
          (data && (data.error || data.mensaje || data.message)) ||
          `HTTP ${res.status} al exportar base de coordenadas GPS`,
      };
    }

    return {
      ok: true,
      rows: normalizeCoordinatesExportRows(data, request.soloUltimaPorCliente),
      source: data?.source || 'LATINA_WEB_API',
    };
  } catch (err: any) {
    return {
      ok: false,
      rows: [],
      error:
        err?.name === 'AbortError'
          ? 'Tiempo de espera agotado al consultar la base de coordenadas GPS.'
          : err?.message || 'Error de red al exportar coordenadas GPS.',
    };
  } finally {
    clearTimeout(timer);
  }
}
