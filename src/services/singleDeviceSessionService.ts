/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Servicio de Bloqueo Estricto de Sesión Única por Dispositivo (1 equipo a la vez).
 * - Identificador único persistente por equipo: `geolatina_device_id_v1` en `localStorage` (`crypto.randomUUID()`).
 * - Endpoints POST hacia LatinaWebApi (con `apiKey` limpia en body JSON y cabecera `X-API-KEY`):
 *   * `POST /api/syspro/geolatina/sesion/iniciar`
 *   * `POST /api/syspro/geolatina/sesion/validar`
 *   * `POST /api/syspro/geolatina/sesion/cerrar`
 *   * `POST /api/syspro/geolatina/sesion/liberar-admin` (exclusivo XBRIONES)
 */

import { getSafeLocalStorage } from './safeBrowserStorage';
import { formatEcuadorLocalIso, formatEcuadorTimeHHMM } from '../utils/ecuadorTime';

export const DEVICE_ID_STORAGE_KEY = 'geolatina_device_id_v1';
export const SESSION_REVOKED_NOTICE_STORAGE_KEY = 'geolatina_session_revoked_notice_v1';

export const LATINA_SESION_INICIAR_PATH = '/api/syspro/geolatina/sesion/iniciar';
export const LATINA_SESION_VALIDAR_PATH = '/api/syspro/geolatina/sesion/validar';
export const LATINA_SESION_CERRAR_PATH = '/api/syspro/geolatina/sesion/cerrar';
export const LATINA_SESION_LIBERAR_ADMIN_PATH = '/api/syspro/geolatina/sesion/liberar-admin';

export interface ActiveDeviceSessionRecord {
  usuario: string;
  deviceId: string;
  sessionToken: string;
  tipoDispositivo: string;
  dispositivo: string;
  tipoRed: string;
  detalleRed?: string | null;
  iniciadaEn: string;
  ultimaValidacionEn: string;
}

export interface StartSingleDeviceSessionParams {
  apiBaseUrl?: string;
  apiKey?: string;
  usuario: string;
  deviceId: string;
  sessionToken: string;
  tipoDispositivo: string;
  dispositivo: string;
  tipoRed: string;
  detalleRed?: string | null;
}

export interface StartSingleDeviceSessionResult {
  ok: boolean;
  permitido: boolean;
  codigo?: string;
  mensaje?: string;
  sessionToken?: string;
  dispositivoActivo?: string;
  tipoDispositivoActivo?: string;
  horaInicioActiva?: string;
  iniciadaEnActiva?: string;
  error?: string;
}

export interface ValidateSingleDeviceSessionParams {
  apiBaseUrl?: string;
  apiKey?: string;
  usuario: string;
  deviceId: string;
  sessionToken: string;
}

export interface ValidateSingleDeviceSessionResult {
  ok: boolean;
  valida: boolean;
  codigo?: string;
  motivo?: string;
  networkError?: boolean;
}

export interface CloseSingleDeviceSessionParams {
  apiBaseUrl?: string;
  apiKey?: string;
  usuario: string;
  deviceId: string;
  sessionToken?: string;
  motivo?: string;
}

export interface AdminReleaseDeviceSessionParams {
  apiBaseUrl?: string;
  apiKey?: string;
  adminUsuario: string;
  adminNivel: number;
  adminAuthToken?: string | null;
  usuarioObjetivo: string;
  motivo?: string;
}

export interface AdminReleaseDeviceSessionResult {
  ok: boolean;
  liberado: boolean;
  mensaje?: string;
  error?: string;
}

/**
 * Genera un UUID v4 seguro usando `crypto.randomUUID()` cuando está disponible.
 */
export function generateSecureUuid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback
  }
  const bytes = new Uint8Array(16);
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
  } catch {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Obtiene o crea el identificador persistente único de este dispositivo (`geolatina_device_id_v1`).
 */
export function getOrCreatePersistentDeviceId(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): string {
  const target = storage ?? getSafeLocalStorage();
  if (target) {
    try {
      const existing = target.getItem(DEVICE_ID_STORAGE_KEY);
      if (existing && existing.trim().length >= 8) {
        return existing.trim();
      }
      const generated = generateSecureUuid();
      target.setItem(DEVICE_ID_STORAGE_KEY, generated);
      return generated;
    } catch {
      // ignore storage errors
    }
  }
  return generateSecureUuid();
}

export function saveSessionRevokedNotice(
  message: string | null,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null
): void {
  const target = storage ?? getSafeLocalStorage();
  if (!target) return;
  try {
    if (!message) {
      target.removeItem(SESSION_REVOKED_NOTICE_STORAGE_KEY);
    } else {
      target.setItem(SESSION_REVOKED_NOTICE_STORAGE_KEY, message.slice(0, 400));
    }
  } catch {
    // ignore
  }
}

export function consumeSessionRevokedNotice(
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null
): string | null {
  const target = storage ?? getSafeLocalStorage();
  if (!target) return null;
  try {
    const val = target.getItem(SESSION_REVOKED_NOTICE_STORAGE_KEY);
    if (val) {
      target.removeItem(SESSION_REVOKED_NOTICE_STORAGE_KEY);
      return val;
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildSingleDeviceConflictMessage(info: {
  dispositivoActivo?: string | null;
  tipoDispositivoActivo?: string | null;
  horaInicioActiva?: string | null;
  iniciadaEnActiva?: string | null;
}): string {
  const deviceLabel =
    (info.dispositivoActivo || info.tipoDispositivoActivo || 'otro dispositivo').trim();
  const rawHora =
    (info.horaInicioActiva || '').trim() ||
    (info.iniciadaEnActiva ? formatEcuadorTimeHHMM(info.iniciadaEnActiva) : '');
  const timeFragment = rawHora ? ` desde las ${rawHora}` : '';
  return `Sesión activa detectada en ${deviceLabel}${timeFragment}. Debes cerrar sesión en el dispositivo anterior para ingresar aquí.`;
}

function buildSessionHeaders(params: {
  apiKey?: string;
  apiBaseUrl?: string;
  adminAuthToken?: string | null;
}): Record<string, string> {
  const cleanKey = String(params.apiKey || '').trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (cleanKey) {
    headers['X-API-KEY'] = cleanKey;
    headers['X-Latina-ApiKey'] = cleanKey;
  }
  if (params.apiBaseUrl && params.apiBaseUrl.trim()) {
    headers['x-syspro-target-base'] = params.apiBaseUrl.trim().replace(/\/+$/, '');
  }
  if (params.adminAuthToken && params.adminAuthToken.trim()) {
    const cleanAdminToken = params.adminAuthToken.trim();
    headers['Authorization'] = `Bearer ${cleanAdminToken}`;
    headers['x-geolatina-admin-token'] = cleanAdminToken;
  }
  return headers;
}

function resolveSessionEndpoint(
  path: string,
  apiBaseUrl?: string,
  fetchImpl?: typeof fetch
): string {
  if (fetchImpl && apiBaseUrl && apiBaseUrl.trim()) {
    return `${apiBaseUrl.trim().replace(/\/+$/, '')}${path}`;
  }
  return path;
}

/**
 * Registra e intenta adquirir el bloqueo de sesión única para este equipo.
 * POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/sesion/iniciar`
 */
export async function startSingleDeviceSession(
  params: StartSingleDeviceSessionParams,
  fetchImpl?: typeof fetch
): Promise<StartSingleDeviceSessionResult> {
  const fetcher = fetchImpl ?? fetch;
  const cleanKey = String(params.apiKey || '').trim();
  const cleanUser = String(params.usuario || '').trim().toUpperCase();
  const endpoint = resolveSessionEndpoint(LATINA_SESION_INICIAR_PATH, params.apiBaseUrl, fetchImpl);

  const body = {
    ...(cleanKey ? { apiKey: cleanKey } : {}),
    usuario: cleanUser,
    deviceId: String(params.deviceId || '').trim(),
    sessionToken: String(params.sessionToken || '').trim(),
    tipoDispositivo: String(params.tipoDispositivo || 'PC Escritorio').trim(),
    dispositivo: String(params.dispositivo || 'Navegador Web').trim(),
    tipoRed: String(params.tipoRed || 'DESCONOCIDO').trim(),
    detalleRed: params.detalleRed || null,
    timestamp: formatEcuadorLocalIso(),
  };

  try {
    const resp = await fetcher(endpoint, {
      method: 'POST',
      headers: buildSessionHeaders({ apiKey: cleanKey, apiBaseUrl: params.apiBaseUrl }),
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => ({}));

    const permitido =
      typeof data?.permitido === 'boolean'
        ? data.permitido
        : resp.ok && data?.codigo !== 'SESION_ACTIVA_OTRO_DISPOSITIVO';

    if (!permitido || data?.codigo === 'SESION_ACTIVA_OTRO_DISPOSITIVO') {
      const dispositivoActivo =
        data?.dispositivoActivo ||
        data?.dispositivo ||
        data?.sesionActiva?.dispositivo ||
        data?.sesionActiva?.tipoDispositivo ||
        null;
      const tipoDispositivoActivo =
        data?.tipoDispositivoActivo || data?.sesionActiva?.tipoDispositivo || null;
      const iniciadaEnActiva =
        data?.iniciadaEn || data?.fechaInicio || data?.sesionActiva?.iniciadaEn || null;
      const horaInicioActiva =
        data?.horaInicio || (iniciadaEnActiva ? formatEcuadorTimeHHMM(iniciadaEnActiva) : null);

      const mensaje =
        data?.mensaje ||
        buildSingleDeviceConflictMessage({
          dispositivoActivo,
          tipoDispositivoActivo,
          horaInicioActiva,
          iniciadaEnActiva,
        });

      return {
        ok: false,
        permitido: false,
        codigo: data?.codigo || 'SESION_ACTIVA_OTRO_DISPOSITIVO',
        mensaje,
        dispositivoActivo: dispositivoActivo || undefined,
        tipoDispositivoActivo: tipoDispositivoActivo || undefined,
        horaInicioActiva: horaInicioActiva || undefined,
        iniciadaEnActiva: iniciadaEnActiva || undefined,
        error: mensaje,
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        permitido: false,
        error: data?.error || `Error validando sesión única (HTTP ${resp.status}).`,
      };
    }

    return {
      ok: true,
      permitido: true,
      codigo: data?.codigo || 'OK',
      sessionToken: String(data?.sessionToken || params.sessionToken),
      mensaje: data?.mensaje,
    };
  } catch (err: any) {
    return {
      ok: false,
      permitido: false,
      error: err?.message || 'No se pudo verificar el bloqueo de sesión única con el servidor.',
    };
  }
}

/**
 * Valida periódicamente (cada 30s) que la sesión siga vigente en este equipo.
 * POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/sesion/validar`
 */
export async function validateSingleDeviceSession(
  params: ValidateSingleDeviceSessionParams,
  fetchImpl?: typeof fetch
): Promise<ValidateSingleDeviceSessionResult> {
  const fetcher = fetchImpl ?? fetch;
  const cleanKey = String(params.apiKey || '').trim();
  const endpoint = resolveSessionEndpoint(LATINA_SESION_VALIDAR_PATH, params.apiBaseUrl, fetchImpl);

  try {
    const resp = await fetcher(endpoint, {
      method: 'POST',
      headers: buildSessionHeaders({ apiKey: cleanKey, apiBaseUrl: params.apiBaseUrl }),
      body: JSON.stringify({
        ...(cleanKey ? { apiKey: cleanKey } : {}),
        usuario: String(params.usuario || '').trim().toUpperCase(),
        deviceId: String(params.deviceId || '').trim(),
        sessionToken: String(params.sessionToken || '').trim(),
        timestamp: formatEcuadorLocalIso(),
      }),
    });

    const data = await resp.json().catch(() => ({}));
    if (typeof data?.valida === 'boolean') {
      return {
        ok: true,
        valida: data.valida,
        codigo: data?.codigo,
        motivo: data?.motivo || data?.mensaje,
      };
    }

    if (!resp.ok) {
      // Ante fallo transitorio 5xx no expulsar por error de red; ante 401/403 sí invalidar
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: true,
          valida: false,
          codigo: 'SESION_REVOCADA',
          motivo: data?.mensaje || 'Tu sesión ya no es válida. Inicia sesión nuevamente.',
        };
      }
      return { ok: false, valida: true, networkError: true };
    }

    return { ok: true, valida: true };
  } catch {
    return { ok: false, valida: true, networkError: true };
  }
}

/**
 * Cierra explícitamente la sesión activa del dispositivo en servidor para liberar al usuario.
 * POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/sesion/cerrar`
 */
export async function closeSingleDeviceSession(
  params: CloseSingleDeviceSessionParams,
  fetchImpl?: typeof fetch
): Promise<{ ok: boolean }> {
  const fetcher = fetchImpl ?? fetch;
  const cleanKey = String(params.apiKey || '').trim();
  const endpoint = resolveSessionEndpoint(LATINA_SESION_CERRAR_PATH, params.apiBaseUrl, fetchImpl);

  try {
    const resp = await fetcher(endpoint, {
      method: 'POST',
      headers: buildSessionHeaders({ apiKey: cleanKey, apiBaseUrl: params.apiBaseUrl }),
      body: JSON.stringify({
        ...(cleanKey ? { apiKey: cleanKey } : {}),
        usuario: String(params.usuario || '').trim().toUpperCase(),
        deviceId: String(params.deviceId || '').trim(),
        sessionToken: params.sessionToken ? String(params.sessionToken).trim() : undefined,
        motivo: params.motivo || 'CIERRE_VOLUNTARIO',
        timestamp: formatEcuadorLocalIso(),
      }),
    });
    return { ok: resp.ok };
  } catch {
    return { ok: false };
  }
}

/**
 * Acción exclusiva de Super Admin (`XBRIONES`): libera / fuerza el cierre del dispositivo activo
 * de cualquier usuario (robo, pérdida o daño del celular).
 * POST `${SYSPRO_API_BASE_URL}/api/syspro/geolatina/sesion/liberar-admin`
 */
export async function adminReleaseUserDeviceSession(
  params: AdminReleaseDeviceSessionParams,
  fetchImpl?: typeof fetch
): Promise<AdminReleaseDeviceSessionResult> {
  const fetcher = fetchImpl ?? fetch;
  const cleanKey = String(params.apiKey || '').trim();
  const adminUser = String(params.adminUsuario || '').trim().toUpperCase();
  const targetUser = String(params.usuarioObjetivo || '').trim().toUpperCase();

  if (adminUser !== 'XBRIONES' && params.adminNivel < 4) {
    return {
      ok: false,
      liberado: false,
      error: 'Acción exclusiva del Super Administrador (XBRIONES).',
    };
  }
  if (!targetUser) {
    return {
      ok: false,
      liberado: false,
      error: 'Se requiere el usuario objetivo para liberar el dispositivo.',
    };
  }

  const endpoint = resolveSessionEndpoint(
    LATINA_SESION_LIBERAR_ADMIN_PATH,
    params.apiBaseUrl,
    fetchImpl
  );

  try {
    const resp = await fetcher(endpoint, {
      method: 'POST',
      headers: buildSessionHeaders({
        apiKey: cleanKey,
        apiBaseUrl: params.apiBaseUrl,
        adminAuthToken: params.adminAuthToken,
      }),
      body: JSON.stringify({
        ...(cleanKey ? { apiKey: cleanKey } : {}),
        usuarioAdmin: adminUser,
        nivelAdmin: Math.max(4, Number(params.adminNivel) || 4),
        usuarioObjetivo: targetUser,
        usuario: targetUser,
        motivo: params.motivo || 'LIBERACION_SUPER_ADMIN',
        timestamp: formatEcuadorLocalIso(),
      }),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data?.ok === false) {
      return {
        ok: false,
        liberado: false,
        error: data?.error || `No se pudo liberar el dispositivo (HTTP ${resp.status}).`,
      };
    }

    return {
      ok: true,
      liberado: true,
      mensaje:
        data?.mensaje ||
        `Dispositivo liberado para ${targetUser}. El usuario ya puede ingresar en un nuevo equipo.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      liberado: false,
      error: err?.message || 'Error de red liberando el dispositivo.',
    };
  }
}
