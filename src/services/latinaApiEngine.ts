/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de Autenticación, Configuración de Sistema y Puente de Datos
 * para Interconexión Corporativa GEOLATINA <-> LatinaSoft (LatinaWebApi IIS / SQL Server)
 */

import { UserRole } from '../types';
import { getSafeLocalStorage } from './safeBrowserStorage';
import { sanitizeWindowsInstallerUrlForStorage } from './windowsDesktopInstallerEngine';

export const SYS_CONFIG_STORAGE_KEY = 'geolatina_sys_config';
export const USER_SESSION_STORAGE_KEY = 'geolatina_user_session';

export type LatinaOperationMode = 'PRODUCTION_LIVE' | 'HYBRID_CONTINGENCY';

export interface LatinaJsonFieldMapping {
  successField: string;
  userIdField: string;
  fullNameField: string;
  roleField: string;
  permissionsField: string;
  tokenField: string;
  branchField: string;
}

export type LatinaRoleTier =
  | 'EJECUTIVO_VENTAS'
  | 'SUPERVISOR'
  | 'JEFE_VENTAS'
  | 'GERENCIA'
  | 'ADMINISTRADOR'
  | 'SISTEMAS';

export interface SysproConfiguredRole {
  codigo: string;
  descripcion: string;
  nivel: 1 | 2 | 3 | 4;
  categoria: string;
  mappedGeoLatinaRole: UserRole;
}

/**
 * Matriz oficial de los 14 roles configurados en Syspro (LatinaSoft).
 * Mapeados a los 4 niveles de jerarquía corporativa y perfiles operativos.
 */
export const SYSPRO_CONFIGURED_ROLES: SysproConfiguredRole[] = [
  { codigo: 'ADMIN', descripcion: 'ADMIN', nivel: 4, categoria: 'Nivel 4 · Administrador / Dirección General', mappedGeoLatinaRole: 'DIRECTOR_GENERAL' },
  { codigo: 'JEFE DE COMPRAS', descripcion: 'JEFE DE COMPRAS', nivel: 3, categoria: 'Nivel 3 · Jefatura Corporativa', mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL' },
  { codigo: 'JEFE DE VENTAS', descripcion: 'JEFE DE VENTAS', nivel: 3, categoria: 'Nivel 3 · Jefatura Comercial Regional', mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL' },
  { codigo: 'VENDEDOR', descripcion: 'VENDEDOR', nivel: 1, categoria: 'Nivel 1 · Ejecutivo de Ventas en Ruta', mappedGeoLatinaRole: 'EJECUTIVO_VENTAS' },
  { codigo: 'SUPERVISOR', descripcion: 'SUPERVISOR', nivel: 2, categoria: 'Nivel 2 · Supervisión Regional', mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL' },
  { codigo: 'IMPULSADOR(A)', descripcion: 'IMPULSADOR(A)', nivel: 1, categoria: 'Nivel 1 · Fuerza en Campo / Merchandising', mappedGeoLatinaRole: 'EJECUTIVO_VENTAS' },
  { codigo: 'AUXILIAR DE BODEGA', descripcion: 'AUXILIAR DE BODEGA', nivel: 1, categoria: 'Nivel 1 · Logística, Despacho y Transporte', mappedGeoLatinaRole: 'TRANSPORTISTA' },
  { codigo: 'SUPERVISOR IMP', descripcion: 'SUPERVISOR IMP', nivel: 2, categoria: 'Nivel 2 · Supervisión de Impulso en Punto de Venta', mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL' },
  { codigo: 'SUPERVISOR BODEGA', descripcion: 'SUPERVISOR BODEGA', nivel: 2, categoria: 'Nivel 2 · Supervisión Logística y Despacho', mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL' },
  { codigo: 'JEFE DE PROYECTOS E INDUSTRIAS', descripcion: 'JEFE DE PROYECTOS E INDUSTRIAS', nivel: 3, categoria: 'Nivel 3 · Jefatura de Proyectos Industriales', mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL' },
  { codigo: 'JEFE NACIONAL DE VENTAS', descripcion: 'JEFE NACIONAL DE VENTAS', nivel: 3, categoria: 'Nivel 3 · Dirección Nacional Comercial', mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL' },
  { codigo: 'ASESOR CORPORATIVO', descripcion: 'ASESOR CORPORATIVO', nivel: 1, categoria: 'Nivel 1 · Ejecutivo Cuentas Corporativas B2B', mappedGeoLatinaRole: 'EJECUTIVO_VENTAS' },
  { codigo: 'GESTOR(A) DE COBRANZA', descripcion: 'GESTOR(A) DE COBRANZA', nivel: 1, categoria: 'Nivel 1 · Gestión y Recaudación en Ruta', mappedGeoLatinaRole: 'EJECUTIVO_VENTAS' },
  { codigo: 'JEFE LOGISTICA', descripcion: 'JEFE LOGISTICA', nivel: 3, categoria: 'Nivel 3 · Jefatura Nacional de Logística', mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL' },
];

export function getRoleHierarchyLevel(rol: string | undefined, usuario?: string): 1 | 2 | 3 | 4 {
  const cleanUser = (usuario || '').toUpperCase().trim();
  if (cleanUser === 'XBRIONES') return 4;

  const norm = (rol || '').toUpperCase().trim();
  const matched = SYSPRO_CONFIGURED_ROLES.find((r) => r.codigo === norm);
  if (matched) return matched.nivel;

  if (norm === 'COBRANZA_CARTERA') return 3;
  if (norm.includes('ADMIN') || norm.includes('SISTEMA')) return 4;
  if (norm.includes('JEFE') || norm.includes('GERENCIA') || norm.includes('DIRECTOR')) return 3;
  if (norm.includes('SUPERVISOR')) return 2;
  return 1; // Nivel 1 - Operativo en ruta
}

/**
 * Valida si la sesión activa tiene acceso a las Configuraciones de Conexiones del Área de TIC.
 * Regla de Seguridad: Exclusivamente disponible dentro del perfil 'ADMIN' y el usuario 'XBRIONES'.
 */
export function canUserAccessTicConfig(
  session: { usuario?: string; rol?: string } | null | undefined
): boolean {
  if (!session) return false;
  const cleanUser = (session.usuario || '').trim().toUpperCase();
  const cleanRol = (session.rol || '').trim().toUpperCase();
  return cleanRol === 'ADMIN' || cleanRol === 'ADMINISTRADOR' || cleanUser === 'XBRIONES';
}

export interface LatinaSysConfig {
  // Sección A: Interconexión API LatinaSoft (LatinaWebApi)
  baseUrl: string;
  authEndpoint: string;
  sysproUsersEndpoint: string;
  permissionsEndpoint: string;
  syncEndpoint: string;
  telemetrySyncEndpoint: string;
  telemetryPollIntervalSec: number;
  ubicacionesSyncEndpoint?: string;
  ubicacionesActivasEndpoint?: string;
  ubicacionesHistorialEndpoint?: string;
  visitasRegistrarEndpoint?: string;
  visitasConsultarEndpoint?: string;
  auditLogEndpoint: string;
  gpsAlertsEndpoint: string;
  portfolioCascadeEndpoint: string;
  salesHistory12MEndpoint: string;
  productOpportunitiesEndpoint: string;
  invoicesCollectionsEndpoint: string;
  whatsappCloudApiEnabled?: boolean;
  whatsappCloudApiProvider?: 'LATINA_WEB_API' | 'META_CLOUD_API';
  whatsappCloudApiEndpoint?: string;
  whatsappCloudApiPhoneNumberId?: string;
  httpMethod: 'POST' | 'GET';
  payloadFormat: 'JSON' | 'FORM_URLENCODED';
  defaultSucursal: string;

  // Sección B: Seguridad, Cabeceras y Red + Google Maps Producción
  authHeaderType: 'X-Latina-ApiKey' | 'Authorization-Bearer' | 'Both';
  apiKey: string;
  googleMapsApiKey: string;
  timeoutMs: number;
  sessionExpirationHours: number;
  operationMode: LatinaOperationMode;
  enableTechCredentials: boolean;
  techUsername: string;
  techPassword: string;

  // Sección C: Mapeo de Respuesta JSON (Adaptador Flexible)
  jsonMapping: LatinaJsonFieldMapping;

  // Sección E: Distribución App Móvil y Escritorio Windows (.exe/.msix exclusivo XBRIONES)
  officialApkUrl: string;
  apkDownloadUrl: string;
  apkVersion: string;
  apkReleaseNotes: string;
  forceApkUpdate: boolean;
  apkTargetWebUrl: string;
  windowsInstallerUrl: string;

  // Metadatos de auditoría de configuración
  lastUpdated: string;
  updatedBy: string;
}

export interface LatinaUserSession {
  usuario: string;
  nombreCompleto: string;
  rol: string; // EJECUTIVO_VENTAS (N1), SUPERVISOR (N2), JEFE_VENTAS / GERENCIA (N3), ADMINISTRADOR / SISTEMAS (N4)
  hierarchyLevel?: 1 | 2 | 3 | 4;
  admUserRole: string; // Etiqueta AdmUser en SQL Server
  permisos: string[]; // Lista de permisos AdmRelacionPermisoUsuario
  token: string;
  sucursal: string;
  zona?: string;
  codigoSupervisor?: string;
  deviceId?: string;
  sessionToken?: string;
  impersonatedBy?: string;
  aplicacion: 'GEOLATINA';
  timestamp: number;
  expiresAt: number;
  authMode: 'API_IIS_LIVE' | 'CONTINGENCIA_LOCAL' | 'CREDENCIAL_TECNICA_SISTEMAS';
  mappedGeoLatinaRole: UserRole;
  mappedGeoLatinaUserId: string;
}

export interface PingDiagnosticResult {
  ok: boolean;
  timestamp: string;
  targetUrl: string;
  resolvedTargetUrl?: string;
  latencyMs: number;
  httpStatus: number | null;
  statusText: string;
  corsBlocked: boolean;
  networkError: boolean;
  serverReachable: boolean;
  diagnosticSummary: string;
  realServerMessage?: string;
  apiKeyPresent?: boolean;
  apiKeyMasked?: string;
  apiKeySource?: 'client' | 'server_env' | 'missing';
  technicalDetails: string[];
}

export interface AuthorizedLocalCredential {
  usuario: string;
  password: string;
  nombreCompleto: string;
  rol: LatinaRoleTier;
  admUserRole: string;
  permisos: string[];
  sucursal: string;
  mappedGeoLatinaRole: UserRole;
  mappedGeoLatinaUserId: string;
}

// Sin usuarios ficticios quemados en código: la autenticación ocurre exclusivamente contra SYSPRO API.
export const AUTHORIZED_CONTINGENCY_USERS: AuthorizedLocalCredential[] = [];

export function getProvisionedGoogleMapsKey(): string {
  try {
    const metaEnv = (import.meta as any)?.env;
    if (metaEnv?.VITE_GOOGLE_MAPS_PLATFORM_KEY) return String(metaEnv.VITE_GOOGLE_MAPS_PLATFORM_KEY).trim();
    if (metaEnv?.VITE_GOOGLE_MAPS_API_KEY) return String(metaEnv.VITE_GOOGLE_MAPS_API_KEY).trim();
    if (metaEnv?.GOOGLE_MAPS_PLATFORM_KEY) return String(metaEnv.GOOGLE_MAPS_PLATFORM_KEY).trim();
  } catch {
    // ignore import.meta unavailability
  }
  try {
    // Vite statically replaces `process.env.GOOGLE_MAPS_PLATFORM_KEY` via `define` at build time
    const definedPlatformKey = process.env.GOOGLE_MAPS_PLATFORM_KEY;
    if (definedPlatformKey) return String(definedPlatformKey).trim();
  } catch {
    // Safe fallback when `process` is undefined in browser runtime
  }
  try {
    const definedApiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (definedApiKey) return String(definedApiKey).trim();
  } catch {
    // Safe fallback when `process` is undefined in browser runtime
  }
  try {
    if (typeof process !== 'undefined' && process?.env?.VITE_GOOGLE_MAPS_API_KEY) {
      return String(process.env.VITE_GOOGLE_MAPS_API_KEY).trim();
    }
  } catch {
    // ignore
  }
  return '';
}

function resolveConfiguredSysproBaseUrl(): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv?.VITE_SYSPRO_API_BASE_URL && metaEnv.VITE_SYSPRO_API_BASE_URL.trim()) {
      return metaEnv.VITE_SYSPRO_API_BASE_URL.trim().replace(/\/+$/, '');
    }
  } catch {
    // Safe fallback outside Vite ESM context
  }
  try {
    if (typeof process !== 'undefined' && process?.env) {
      const fromProc =
        process.env.VITE_SYSPRO_API_BASE_URL || process.env.SYSPRO_API_BASE_URL || '';
      if (fromProc.trim()) {
        return fromProc.trim().replace(/\/+$/, '');
      }
    }
  } catch {
    // ignore
  }
  return '';
}

export const DEFAULT_SYSPRO_API_BASE_URL = resolveConfiguredSysproBaseUrl();

export function getDefaultSysConfig(): LatinaSysConfig {
  return {
    baseUrl: DEFAULT_SYSPRO_API_BASE_URL,
    authEndpoint: '/api/syspro/users',
    sysproUsersEndpoint: '/api/syspro/users',
    permissionsEndpoint: '/api/syspro/permissions',
    syncEndpoint: '/api/syspro/sync',
    telemetrySyncEndpoint: '/api/ubicaciones/sync',
    telemetryPollIntervalSec: 5,
    ubicacionesSyncEndpoint: '/api/syspro/geolatina/ubicaciones/sync',
    ubicacionesActivasEndpoint: '/api/syspro/geolatina/ubicaciones/activas',
    ubicacionesHistorialEndpoint: '/api/syspro/geolatina/ubicaciones/historial',
    visitasRegistrarEndpoint: '/api/syspro/geolatina/visitas/registrar',
    visitasConsultarEndpoint: '/api/syspro/geolatina/visitas/consultar',
    auditLogEndpoint: '/api/syspro/audit',
    gpsAlertsEndpoint: '/api/syspro/gps-alerts',
    portfolioCascadeEndpoint: '/api/Clientes/CarteraEjecutivo',
    salesHistory12MEndpoint: '/api/Ventas/Historial12Meses',
    productOpportunitiesEndpoint: '/api/Productos/PotencialCliente',
    invoicesCollectionsEndpoint: '/api/Cobranzas/FacturasPendientes',
    whatsappCloudApiEnabled: false,
    whatsappCloudApiProvider: 'LATINA_WEB_API',
    whatsappCloudApiEndpoint: '/api/WhatsApp/EnviarReciboPdf',
    whatsappCloudApiPhoneNumberId: '',
    httpMethod: 'POST',
    payloadFormat: 'JSON',
    defaultSucursal: 'Matriz Guayaquil - Parque Industrial Latina',

    authHeaderType: 'X-Latina-ApiKey',
    apiKey: '',
    googleMapsApiKey: getProvisionedGoogleMapsKey(),
    timeoutMs: 10000,
    sessionExpirationHours: 8,
    operationMode: 'PRODUCTION_LIVE',
    enableTechCredentials: false,
    techUsername: '',
    techPassword: '',

    jsonMapping: {
      successField: 'rol',
      userIdField: 'user',
      fullNameField: 'nombre',
      roleField: 'rol',
      permissionsField: 'permisos',
      tokenField: 'apiKey',
      branchField: 'supervisor',
    },

    officialApkUrl: '',
    apkDownloadUrl: '',
    apkVersion: 'v2.4.0',
    apkReleaseNotes:
      'Motor de Inteligencia Comercial 12M por Subgrupo y Último Precio Vendido (Latina & Induless), Alerta de Inactividad/Fuga, Cobranzas y Telemetría GPS Anti-Fraude en tiempo real.',
    forceApkUpdate: false,
    apkTargetWebUrl: 'https://geolatina.ai.studio/',
    windowsInstallerUrl: '',

    lastUpdated: new Date().toISOString(),
    updatedBy: 'Sistemas Industrial Latina S.A. (Syspro API)',
  };
}

export const GOOGLE_MAPS_DEFAULT_LIBRARIES = 'geometry,places,marker';
export const GOOGLE_MAPS_SCRIPT_ELEMENT_ID = 'geolatina-google-maps-sdk';

export function buildGoogleMapsScriptUrl(
  apiKey: string,
  libraries: string = GOOGLE_MAPS_DEFAULT_LIBRARIES
): string {
  const cleanKey = (apiKey || '').trim();
  const cleanLibs = (libraries || GOOGLE_MAPS_DEFAULT_LIBRARIES).trim();
  return 'https://maps.googleapis.com/maps/api/js?key=' + cleanKey + '&libraries=' + cleanLibs;
}

export function loadSysConfig(storage?: Pick<Storage, 'getItem' | 'setItem'>): LatinaSysConfig {
  const defaults = getDefaultSysConfig();
  const targetStorage = storage ?? getSafeLocalStorage();
  if (!targetStorage) return defaults;

  try {
    const raw = targetStorage.getItem(SYS_CONFIG_STORAGE_KEY);
    if (!raw) {
      if ('setItem' in targetStorage && typeof targetStorage.setItem === 'function') {
        targetStorage.setItem(SYS_CONFIG_STORAGE_KEY, JSON.stringify(defaults));
      }
      return defaults;
    }
    const parsed = JSON.parse(raw);

    // Auto-migrar si el almacenamiento local aún tiene la URL ficticia previa
    if (parsed.baseUrl && (parsed.baseUrl.includes('servidor-iis.industriallatina.com') || parsed.baseUrl.includes('localhost:5000'))) {
      parsed.baseUrl = defaults.baseUrl;
      parsed.authEndpoint = defaults.authEndpoint;
      parsed.apiKey = defaults.apiKey;
    }

    const sanitizeApkUrl = (val: unknown): string => {
      if (typeof val !== 'string') return '';
      const trimmed = val.trim();
      if (
        !trimmed ||
        /\/descargas\/geolatina_industriallatina\.apk/i.test(trimmed) ||
        /^geolatina_industriallatina\.apk$/i.test(trimmed) ||
        /^(blob|data|javascript):/i.test(trimmed)
      ) {
        return '';
      }
      return trimmed;
    };

    const resolvedOfficialApkUrl =
      typeof parsed.officialApkUrl === 'string'
        ? sanitizeApkUrl(parsed.officialApkUrl)
        : sanitizeApkUrl(parsed.apkDownloadUrl);

    const resolvedWindowsInstallerUrl = sanitizeWindowsInstallerUrlForStorage(
      typeof parsed.windowsInstallerUrl === 'string' ? parsed.windowsInstallerUrl : ''
    );

    const safePollInterval = Math.max(
      5,
      Math.min(60, Number(parsed.telemetryPollIntervalSec) || defaults.telemetryPollIntervalSec)
    );

    return {
      ...defaults,
      ...parsed,
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl.trim().replace(/\/+$/, '')
          : defaults.baseUrl,
      authEndpoint:
        typeof parsed.authEndpoint === 'string' && parsed.authEndpoint.trim()
          ? parsed.authEndpoint.trim()
          : defaults.authEndpoint,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : defaults.apiKey,
      officialApkUrl: resolvedOfficialApkUrl,
      apkDownloadUrl: resolvedOfficialApkUrl,
      windowsInstallerUrl: resolvedWindowsInstallerUrl,
      telemetryPollIntervalSec: safePollInterval,
      googleMapsApiKey:
        typeof parsed.googleMapsApiKey === 'string' && parsed.googleMapsApiKey.trim().length > 0
          ? parsed.googleMapsApiKey.trim()
          : defaults.googleMapsApiKey,
      jsonMapping: {
        ...defaults.jsonMapping,
        ...(parsed.jsonMapping || {}),
      },
    };
  } catch {
    return defaults;
  }
}

export function saveSysConfig(
  config: LatinaSysConfig,
  storage?: Pick<Storage, 'setItem'>
): LatinaSysConfig {
  const rawApkUrl = (config.officialApkUrl ?? config.apkDownloadUrl ?? '').trim();
  const cleanOfficialApkUrl =
    /\/descargas\/geolatina_industriallatina\.apk/i.test(rawApkUrl) ||
    /^geolatina_industriallatina\.apk$/i.test(rawApkUrl) ||
    /^(blob|data|javascript):/i.test(rawApkUrl)
      ? ''
      : rawApkUrl;

  const cleanWindowsInstallerUrl = sanitizeWindowsInstallerUrlForStorage(
    config.windowsInstallerUrl || ''
  );
  const safePollInterval = Math.max(
    5,
    Math.min(60, Number(config.telemetryPollIntervalSec) || 5)
  );

  const updated: LatinaSysConfig = {
    ...config,
    baseUrl: (config.baseUrl || '').trim().replace(/\/+$/, ''),
    authEndpoint: (config.authEndpoint || '/api/syspro/users').trim() || '/api/syspro/users',
    apiKey: (config.apiKey || '').trim(),
    officialApkUrl: cleanOfficialApkUrl,
    apkDownloadUrl: cleanOfficialApkUrl,
    windowsInstallerUrl: cleanWindowsInstallerUrl,
    telemetryPollIntervalSec: safePollInterval,
    googleMapsApiKey: (config.googleMapsApiKey || '').trim(),
    lastUpdated: new Date().toISOString(),
  };
  const targetStorage = storage ?? getSafeLocalStorage();
  if (targetStorage) {
    try {
      targetStorage.setItem(SYS_CONFIG_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore quota errors
    }
  }
  return updated;
}

/**
 * Almacena específicamente `googleMapsApiKey` dentro de `geolatina_sys_config` en localStorage
 * y devuelve la configuración actualizada.
 */
export function saveGoogleMapsApiKeyToSysConfig(
  googleMapsApiKey: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): LatinaSysConfig {
  const current = loadSysConfig(storage);
  const nextConfig: LatinaSysConfig = {
    ...current,
    googleMapsApiKey: (googleMapsApiKey || '').trim(),
    lastUpdated: new Date().toISOString(),
  };
  return saveSysConfig(nextConfig, storage);
}

let activeGoogleMapsLoadPromise: Promise<{
  loaded: boolean;
  scriptUrl: string;
  error?: string;
}> | null = null;
let lastLoadedGoogleMapsKey: string | null = null;

/**
 * Carga dinámicamente el script oficial de Google Maps JavaScript API usando:
 * 'https://maps.googleapis.com/maps/api/js?key=' + apiKey + '&libraries=geometry,places,marker'
 */
export function loadGoogleMapsScriptDynamically(
  apiKey?: string,
  libraries: string = GOOGLE_MAPS_DEFAULT_LIBRARIES
): Promise<{
  loaded: boolean;
  scriptUrl: string;
  error?: string;
}> {
  const storedConfig = loadSysConfig();
  const effectiveKey = (
    (apiKey !== undefined ? apiKey : storedConfig.googleMapsApiKey) ||
    getProvisionedGoogleMapsKey()
  ).trim();

  const scriptUrl = buildGoogleMapsScriptUrl(effectiveKey, libraries);

  // Entorno sin DOM (ej. pruebas unitarias en Node.js)
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve({
      loaded: Boolean(effectiveKey),
      scriptUrl,
      error: effectiveKey ? undefined : 'No se ha configurado una Google Maps API Key.',
    });
  }

  if (!effectiveKey) {
    return Promise.resolve({
      loaded: false,
      scriptUrl,
      error: 'Google Maps API Key vacía en geolatina_sys_config.',
    });
  }

  // Si ya está cargado Google Maps con la misma llave, resolver de inmediato
  const gmapsLoaded = Boolean((window as any).google?.maps);
  const existingScript = document.getElementById(
    GOOGLE_MAPS_SCRIPT_ELEMENT_ID
  ) as HTMLScriptElement | null;
  const anyGmapsScript = document.querySelector(
    'script[src*="maps.googleapis.com/maps/api/js"]'
  ) as HTMLScriptElement | null;

  if (gmapsLoaded && (lastLoadedGoogleMapsKey === effectiveKey || anyGmapsScript)) {
    lastLoadedGoogleMapsKey = effectiveKey;
    if (!existingScript && anyGmapsScript) {
      anyGmapsScript.id = GOOGLE_MAPS_SCRIPT_ELEMENT_ID;
      anyGmapsScript.setAttribute('data-geolatina-gmaps-url', scriptUrl);
    }
    return Promise.resolve({
      loaded: true,
      scriptUrl,
    });
  }

  if (activeGoogleMapsLoadPromise && lastLoadedGoogleMapsKey === effectiveKey) {
    return activeGoogleMapsLoadPromise;
  }

  // Si cambió la llave y existía un script previo creado por este cargador, actualizarlo
  if (existingScript && lastLoadedGoogleMapsKey !== effectiveKey) {
    existingScript.remove();
    activeGoogleMapsLoadPromise = null;
  }

  lastLoadedGoogleMapsKey = effectiveKey;

  activeGoogleMapsLoadPromise = new Promise((resolve) => {
    // Si otro componente ya insertó el script (completado o en curso), reutilizarlo sin duplicar
    const currentScript = document.querySelector(
      'script[src*="maps.googleapis.com/maps/api/js"]'
    ) as HTMLScriptElement | null;

    if (currentScript) {
      currentScript.id = GOOGLE_MAPS_SCRIPT_ELEMENT_ID;
      currentScript.setAttribute('data-geolatina-gmaps-url', scriptUrl);
      if ((window as any).google?.maps) {
        resolve({ loaded: true, scriptUrl });
        return;
      }
      currentScript.addEventListener('load', () => {
        resolve({ loaded: true, scriptUrl });
      });
      currentScript.addEventListener('error', () => {
        activeGoogleMapsLoadPromise = null;
        resolve({
          loaded: false,
          scriptUrl,
          error: 'No se pudo cargar el script de Google Maps desde maps.googleapis.com.',
        });
      });
      return;
    }

    const script = document.createElement('script');
    script.id = GOOGLE_MAPS_SCRIPT_ELEMENT_ID;
    script.type = 'text/javascript';
    script.src = 'https://maps.googleapis.com/maps/api/js?key=' + effectiveKey + '&libraries=' + libraries;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-geolatina-gmaps-key', effectiveKey);
    script.setAttribute('data-geolatina-gmaps-libraries', libraries);

    script.onload = () => {
      resolve({
        loaded: true,
        scriptUrl: script.src,
      });
    };

    script.onerror = () => {
      activeGoogleMapsLoadPromise = null;
      resolve({
        loaded: false,
        scriptUrl: script.src,
        error: 'No se pudo cargar el script de Google Maps desde maps.googleapis.com.',
      });
    };

    document.head.appendChild(script);
  });

  return activeGoogleMapsLoadPromise;
}

export function loadUserSession(
  config?: LatinaSysConfig,
  storage?: Pick<Storage, 'getItem' | 'removeItem'>
): LatinaUserSession | null {
  const targetStorage = storage ?? getSafeLocalStorage();
  if (!targetStorage) return null;

  try {
    const raw = targetStorage.getItem(USER_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: LatinaUserSession = JSON.parse(raw);
    if (!isSessionValid(parsed, config)) {
      targetStorage.removeItem(USER_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveUserSession(
  session: LatinaUserSession | null,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>
): void {
  const targetStorage = storage ?? getSafeLocalStorage();
  if (!targetStorage) return;

  try {
    if (!session) {
      targetStorage.removeItem(USER_SESSION_STORAGE_KEY);
    } else {
      targetStorage.setItem(USER_SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage errors
  }
}

export function isSessionValid(
  session: LatinaUserSession | null | undefined,
  config?: LatinaSysConfig,
  nowMs: number = Date.now()
): boolean {
  if (!session || !session.usuario || !session.timestamp) {
    return false;
  }
  const expirationHours = config?.sessionExpirationHours ?? 8;
  const maxAgeMs = expirationHours * 3600 * 1000;
  const effectiveExpiry = session.expiresAt || session.timestamp + maxAgeMs;

  if (nowMs > effectiveExpiry) {
    return false;
  }
  if (nowMs - session.timestamp > maxAgeMs) {
    return false;
  }
  return true;
}

/**
 * Busca un campo dentro de la respuesta JSON de LatinaWebApi soportando el nombre configurado
 * y alias secundarios separados por coma, o anidamiento dentro de `data` / `resultado`.
 */
export function extractMappedField(obj: Record<string, any> | null | undefined, fieldSpec: string, fallbackKeys: string[] = []): any {
  if (!obj || typeof obj !== 'object') return undefined;

  const candidates = [
    ...fieldSpec.split(',').map(s => s.trim()).filter(Boolean),
    ...fallbackKeys,
  ];

  const containers = [obj, obj.data, obj.resultado, obj.usuario, obj.result].filter(
    c => c && typeof c === 'object'
  );

  for (const container of containers) {
    for (const key of candidates) {
      if (key in container && container[key] !== undefined && container[key] !== null) {
        return container[key];
      }
      // Búsqueda case-insensitive
      const foundKey = Object.keys(container).find(k => k.toLowerCase() === key.toLowerCase());
      if (foundKey && container[foundKey] !== undefined && container[foundKey] !== null) {
        return container[foundKey];
      }
    }
  }
  return undefined;
}

export function mapRoleToGeoLatinaRole(rawRole: string, username?: string): {
  geoRole: UserRole;
  mappedUserId: string;
} {
  const norm = (rawRole || '').toUpperCase().trim();
  const slug = String(username || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const matched = SYSPRO_CONFIGURED_ROLES.find((r) => r.codigo === norm);
  if (matched) {
    if (matched.mappedGeoLatinaRole === 'DIRECTOR_GENERAL') {
      return { geoRole: 'DIRECTOR_GENERAL', mappedUserId: slug ? `syspro-admin-${slug}` : 'syspro-director' };
    }
    if (matched.mappedGeoLatinaRole === 'SUPERVISOR_REGIONAL') {
      return {
        geoRole: 'SUPERVISOR_REGIONAL',
        mappedUserId: slug ? `syspro-${slug}` : 'syspro-supervisor',
      };
    }
    if (matched.mappedGeoLatinaRole === 'TRANSPORTISTA') {
      return { geoRole: 'TRANSPORTISTA', mappedUserId: slug ? `syspro-${slug}` : 'syspro-logistica' };
    }
    return { geoRole: 'EJECUTIVO_VENTAS', mappedUserId: slug ? `syspro-${slug}` : 'syspro-ejecutivo' };
  }

  if (norm.includes('SISTEMA') || norm.includes('ADMIN') || norm.includes('DIRECTOR') || norm.includes('GERENTE')) {
    return { geoRole: 'DIRECTOR_GENERAL', mappedUserId: slug ? `syspro-admin-${slug}` : 'syspro-director' };
  }
  if (norm.includes('SUPERVISOR') || norm.includes('JEFE')) {
    return { geoRole: 'SUPERVISOR_REGIONAL', mappedUserId: slug ? `syspro-${slug}` : 'syspro-supervisor' };
  }
  if (norm.includes('BODEGA') || norm.includes('TRANSPOR') || norm.includes('CHOFER') || norm.includes('LOGIST')) {
    return { geoRole: 'TRANSPORTISTA', mappedUserId: slug ? `syspro-${slug}` : 'syspro-logistica' };
  }
  if (norm.includes('VENTA') || norm.includes('EJECUTIVO') || norm.includes('COMERCIAL') || norm.includes('AGENTE') || norm.includes('COBRAN') || norm.includes('IMPUL')) {
    return { geoRole: 'EJECUTIVO_VENTAS', mappedUserId: slug ? `syspro-${slug}` : 'syspro-ejecutivo' };
  }
  return { geoRole: 'DIRECTOR_GENERAL', mappedUserId: slug ? `syspro-admin-${slug}` : 'syspro-director' };
}

export function generateSysproPermissions(rawRole: string): string[] {
  const level = getRoleHierarchyLevel(rawRole);
  const norm = (rawRole || '').toUpperCase();
  const perms = ['GEOLATINA_ACCESO_GENERAL', 'SYSPRO_SESSION_ACTIVE'];

  if (level === 4) {
    perms.push(
      'GEOLATINA_TOTAL_CONTROL',
      'ADM_UI_BUILDER',
      'ADM_CONFIG_SISTEMA',
      'ADM_BITACORA_EXPORT',
      'ADM_ANTIFRAUDE_GPS',
      'ADM_GEOCERCAS_WRITE',
      'ADM_REPORTES_EJECUTIVOS'
    );
  } else if (level === 3) {
    perms.push(
      'GEOLATINA_DIRECCION_COMERCIAL',
      'ADM_BITACORA_EXPORT',
      'ADM_ANTIFRAUDE_GPS',
      'ADM_REPORTES_EJECUTIVOS'
    );
  } else if (level === 2) {
    perms.push(
      'GEOLATINA_SUPERVISION_ZONA',
      'ADM_BITACORA_EXPORT',
      'ADM_ANTIFRAUDE_GPS',
      'ADM_GEOCERCAS_WRITE'
    );
  } else {
    if (norm.includes('BODEGA') || norm.includes('LOGIST')) {
      perms.push('GEOLATINA_DESPACHO_RUTA', 'REGISTRO_ENTREGAS_BODEGA', 'EMISION_SOS_PANICO');
    } else {
      perms.push('GEOLATINA_RUTA_MOVIL', 'REGISTRO_VISITAS_EVIDENCIA', 'EMISION_SOS_PANICO');
    }
  }
  return perms;
}

/**
 * Adaptador flexible para transformar cualquier respuesta JSON de Syspro Users API / LatinaSoft
 * en un objeto de sesión corporativo estandarizado para GEOLATINA.
 */
export function adaptLatinaApiResponse(
  rawJson: any,
  config: LatinaSysConfig,
  requestUser: string,
  requestSucursal: string
): LatinaUserSession | null {
  if (!rawJson) return null;

  // Manejo de respuesta en arreglo (Syspro API devuelve: [{ nombre, user, pass, rol, supervisor, apiKey }])
  if (Array.isArray(rawJson)) {
    if (rawJson.length === 0) return null;
    const userRecord = rawJson[0];
    if (!userRecord || typeof userRecord !== 'object') return null;

    const roleName = String(userRecord.rol || 'VENDEDOR').trim();
    const normRole = roleName.toUpperCase();
    const cleanUserName = String(userRecord.user || requestUser).trim();
    const normUser = cleanUserName.toLowerCase();
    const fullName = String(userRecord.nombre || userRecord.Nombre || userRecord.name || cleanUserName).trim();
    const branchOrSupervisor = String(userRecord.supervisor || requestSucursal || config.defaultSucursal).trim();
    const normBranch = branchOrSupervisor.toLowerCase();
    const isTicAuthorized = canUserAccessTicConfig({ usuario: cleanUserName, rol: roleName });
    const level = getRoleHierarchyLevel(roleName, cleanUserName);
    const userSlug = normUser.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'usuario';

    let geoRole: UserRole;
    let mappedUserId: string;

    if (normRole.includes('COBRANZA') || normRole.includes('CARTERA')) {
      geoRole = normBranch.includes('zona') ? 'SUPERVISOR_REGIONAL' : 'DIRECTOR_GENERAL';
      mappedUserId = `syspro-cob-${userSlug}`;
    } else if (isTicAuthorized || level === 4) {
      geoRole = 'DIRECTOR_GENERAL';
      mappedUserId = `syspro-admin-${userSlug}`;
    } else if (level === 3) {
      geoRole = 'DIRECTOR_GENERAL';
      mappedUserId = `syspro-jefe-${userSlug}`;
    } else if (level === 2) {
      geoRole = 'SUPERVISOR_REGIONAL';
      mappedUserId = `syspro-${userSlug}`;
    } else {
      const baseMapped = mapRoleToGeoLatinaRole(roleName, cleanUserName);
      geoRole = baseMapped.geoRole;
      mappedUserId = `syspro-${userSlug}`;
    }

    const now = Date.now();
    const expiresAt = now + config.sessionExpirationHours * 3600 * 1000;
    const permisos = generateSysproPermissions(isTicAuthorized ? 'ADMIN' : roleName);

    return {
      usuario: cleanUserName,
      nombreCompleto: fullName,
      rol: roleName, // ROL EXACTO OBTENIDO DE LA API (campo 'rol')
      hierarchyLevel: level,
      admUserRole: `Syspro_${roleName.replace(/[\s\(\)\/]+/g, '_')}_N${level}`,
      permisos,
      token: String(userRecord.apiKey || config.apiKey || `syspro-token-${now}`),
      sucursal: branchOrSupervisor,
      aplicacion: 'GEOLATINA',
      timestamp: now,
      expiresAt,
      authMode: 'API_IIS_LIVE',
      mappedGeoLatinaRole: geoRole,
      mappedGeoLatinaUserId: mappedUserId,
    };
  }

  if (typeof rawJson !== 'object') return null;

  const { jsonMapping } = config;
  const rawSuccess = extractMappedField(rawJson, jsonMapping.successField, [
    'success',
    'estado',
    'ok',
    'autenticado',
    'valido',
    'rol',
  ]);

  const roleRaw =
    extractMappedField(rawJson, jsonMapping.roleField, [
      'rol',
      'Perfil',
      'AdmUser',
      'cargo',
    ]) || rawJson.rol;

  if (!rawSuccess && !roleRaw) {
    return null;
  }

  const fullName =
    extractMappedField(rawJson, jsonMapping.fullNameField, [
      'nombre',
      'nombreCompleto',
      'NombreUsuario',
      'nombres',
      'name',
    ]) || requestUser;

  const roleName = String(roleRaw || 'VENDEDOR').trim();
  const permsRaw = extractMappedField(rawJson, jsonMapping.permissionsField, [
    'permisos',
    'ListaPermisos',
    'AdmRelacionPermisoUsuario',
  ]);

  let permisos: string[] = [];
  if (Array.isArray(permsRaw)) {
    permisos = permsRaw.map(p => (typeof p === 'string' ? p : p?.codigo || p?.permiso || JSON.stringify(p)));
  } else if (typeof permsRaw === 'string' && permsRaw.trim()) {
    permisos = permsRaw.split(',').map(s => s.trim());
  } else {
    permisos = generateSysproPermissions(roleName);
  }

  const token =
    extractMappedField(rawJson, jsonMapping.tokenField, [
      'token',
      'TokenSesion',
      'jwt',
      'accessToken',
    ]) || `latina-iis-jwt-${Date.now()}`;

  const sucursal =
    extractMappedField(rawJson, jsonMapping.branchField, [
      'sucursal',
      'NombreSucursal',
      'planta',
    ]) ||
    requestSucursal ||
    config.defaultSucursal;

  const now = Date.now();
  const expiresAt = now + config.sessionExpirationHours * 3600 * 1000;
  const { geoRole, mappedUserId } = mapRoleToGeoLatinaRole(String(roleRaw));

  return {
    usuario: requestUser,
    nombreCompleto: String(fullName),
    rol: String(roleRaw).toUpperCase(),
    admUserRole: `AdmUser_${String(roleRaw).replace(/\s+/g, '_')}`,
    permisos,
    token: String(token),
    sucursal: String(sucursal),
    aplicacion: 'GEOLATINA',
    timestamp: now,
    expiresAt,
    authMode: 'API_IIS_LIVE',
    mappedGeoLatinaRole: geoRole,
    mappedGeoLatinaUserId: mappedUserId,
  };
}

export function buildApiUrl(baseUrl: string, endpoint: string): string {
  const cleanBase = (baseUrl || '').trim().replace(/\/+$/, '');
  const cleanEndpoint = (endpoint || '').trim();
  if (!cleanEndpoint) return cleanBase;
  if (cleanEndpoint.startsWith('http://') || cleanEndpoint.startsWith('https://')) {
    return cleanEndpoint;
  }
  return `${cleanBase}/${cleanEndpoint.replace(/^\/+/, '')}`;
}

export function maskApiKeyForDiagnostic(apiKey: string | null | undefined): string {
  const trimmed = (apiKey || '').trim();
  if (!trimmed) return 'No configurada';
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export function buildLoginRequestPayload(params: {
  user: string;
  pass: string;
  apiKey?: string | null;
}): {
  user: string;
  pass: string;
  ApiKey: string;
  apiKey: string;
} {
  const cleanUser = (params.user || '').trim();
  const cleanPass = params.pass ?? '';
  const cleanApiKey = (params.apiKey || '').trim();
  return {
    user: cleanUser,
    pass: cleanPass,
    ApiKey: cleanApiKey,
    apiKey: cleanApiKey,
  };
}

export function extractRealServerErrorMessage(
  data: unknown,
  rawText?: string,
  status?: number | null
): string {
  const cleanString = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    return val.replace(/\s+/g, ' ').trim();
  };

  if (typeof data === 'string') {
    const trimmed = cleanString(data);
    if (trimmed) return trimmed.slice(0, 280);
  }

  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    const preferredKeys = [
      'mensaje',
      'Mensaje',
      'message',
      'Message',
      'error',
      'Error',
      'detail',
      'Detail',
      'title',
      'Title',
      'descripcion',
      'Descripcion',
      'reason',
      'Reason',
      'rawText',
    ];
    const parts: string[] = [];
    for (const key of preferredKeys) {
      const val = cleanString(record[key]);
      if (val && !parts.includes(val)) {
        parts.push(val);
        if (key !== 'title' && key !== 'Title') break;
      }
    }
    if (parts.length > 0) {
      return parts.join(' — ').slice(0, 280);
    }

    // ASP.NET ValidationProblemDetails { errors: { Field: ["msg"] } }
    if (record.errors && typeof record.errors === 'object') {
      const flatErrors: string[] = [];
      for (const value of Object.values(record.errors as Record<string, unknown>)) {
        if (Array.isArray(value)) {
          value.forEach((entry) => {
            const msg = cleanString(entry);
            if (msg) flatErrors.push(msg);
          });
        } else {
          const msg = cleanString(value);
          if (msg) flatErrors.push(msg);
        }
      }
      if (flatErrors.length > 0) {
        return flatErrors.join('; ').slice(0, 280);
      }
    }
  }

  if (typeof rawText === 'string' && rawText.trim()) {
    const trimmedRaw = rawText.trim();
    if (trimmedRaw.startsWith('<')) {
      const titleMatch = trimmedRaw.match(/<title[^>]*>([^<]+)<\/title>/i);
      if (titleMatch?.[1]) {
        return cleanString(titleMatch[1]).slice(0, 280);
      }
      const stripped = cleanString(trimmedRaw.replace(/<[^>]+>/g, ' '));
      if (stripped) return stripped.slice(0, 280);
    }
    return cleanString(trimmedRaw).slice(0, 280);
  }

  if (typeof status === 'number' && status > 0) {
    return `El servidor devolvió HTTP ${status} sin detalle adicional.`;
  }
  return 'Sin respuesta detallada del servidor.';
}

export function buildAuthHeaders(
  config: LatinaSysConfig,
  session?: LatinaUserSession | null,
  extraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (config.payloadFormat === 'JSON') {
    headers['Content-Type'] = 'application/json';
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }

  const cleanApiKey = (config.apiKey || '').trim();
  if (cleanApiKey) {
    headers['X-API-KEY'] = cleanApiKey;
    if (config.authHeaderType === 'X-Latina-ApiKey' || config.authHeaderType === 'Both') {
      headers['X-Latina-ApiKey'] = cleanApiKey;
    }
    if (config.authHeaderType === 'Authorization-Bearer' || config.authHeaderType === 'Both') {
      headers['Authorization'] = `Bearer ${session?.token || cleanApiKey}`;
    }
  } else if (session?.token) {
    headers['Authorization'] = `Bearer ${session.token}`;
  }

  if (extraHeaders) {
    Object.assign(headers, extraHeaders);
  }

  return headers;
}

/**
 * Función global apiFetch(endpoint, options) que inyecta automáticamente URL Base,
 * cabeceras de autorización, AbortController (timeout) y manejo de errores.
 */
export async function executeLatinaApiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {},
  config: LatinaSysConfig = loadSysConfig(),
  session: LatinaUserSession | null = loadUserSession(config)
): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  latencyMs: number;
}> {
  if (
    endpoint.startsWith('/api/geolatina/') &&
    (config.operationMode === 'HYBRID_CONTINGENCY' || !(config.baseUrl || '').trim())
  ) {
    return {
      ok: true,
      status: 200,
      data: ({ synced: true, mode: 'LATINA_HYBRID_SYNC', endpoint } as unknown) as T,
      latencyMs: 4,
    };
  }

  let url = buildApiUrl(config.baseUrl, endpoint);
  const isBrowser = typeof window !== 'undefined';
  const hasBrowserOrigin = isBrowser && Boolean(window.location?.origin);
  const cleanEp = (endpoint || '').trim();
  const isCoreSysproPath =
    cleanEp.startsWith('/api/syspro/') || cleanEp.startsWith('/api/geolatina/');
  const isExtendedErpPath =
    cleanEp.startsWith('/api/Clientes/') ||
    cleanEp.startsWith('/api/Ventas/') ||
    cleanEp.startsWith('/api/Productos/') ||
    cleanEp.startsWith('/api/Cobranzas/') ||
    cleanEp.startsWith('/api/WhatsApp/');

  // En navegador real (con mismo origen), usar siempre el proxy local de server.ts para evitar CORS y Mixed Content
  const extraProxyHeaders: Record<string, string> = {};
  if (isBrowser && (isCoreSysproPath || (hasBrowserOrigin && isExtendedErpPath))) {
    url = cleanEp;
    if (config.baseUrl) {
      extraProxyHeaders['x-syspro-target-base'] = config.baseUrl;
    }
  } else if (isBrowser && window.location?.protocol === 'https:' && url.startsWith('http://')) {
    return {
      ok: false,
      status: 0,
      data: null,
      error:
        'Conexión HTTP protegida bajo HTTPS (Mixed Content); operando en modo respaldo local seguro.',
      latencyMs: 0,
    };
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(1000, Math.min(config.timeoutMs || 10000, 10000));
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  try {
    const mergedHeaders = buildAuthHeaders(
      config,
      session,
      {
        ...extraProxyHeaders,
        ...((options.headers as Record<string, string> | undefined) || {}),
      }
    );

    const response = await fetch(url, {
      ...options,
      headers: mergedHeaders,
      signal: controller.signal,
    });

    const latencyMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs
    );
    clearTimeout(timer);

    let data: T | null = null;
    const rawText = await response.text().catch(() => '');
    const trimmed = rawText.trim();
    if (trimmed) {
      const looksLikeHtml =
        trimmed.startsWith('<!DOCTYPE') ||
        trimmed.startsWith('<html') ||
        trimmed.startsWith('<HTML');
      if (!looksLikeHtml) {
        try {
          data = JSON.parse(trimmed) as T;
        } catch {
          data = ({ rawText } as unknown) as T;
        }
      } else {
        data = ({ rawText } as unknown) as T;
      }
    }

    return {
      ok: response.ok,
      status: response.status,
      data,
      error: response.ok ? undefined : `HTTP ${response.status}: ${response.statusText || 'Error del servidor IIS'}`,
      latencyMs,
    };
  } catch (err: any) {
    clearTimeout(timer);
    const latencyMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs
    );
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      data: null,
      error: isAbort
        ? `Tiempo de espera agotado (${timeoutMs} ms) intentando conectar con ${url}`
        : err?.message || 'Fallo de red o bloqueo CORS en IIS',
      latencyMs,
    };
  }
}

/**
 * Herramienta de Diagnóstico: Probar Conexión con API (Ping)
 */
export async function pingLatinaApiServer(config: LatinaSysConfig): Promise<PingDiagnosticResult> {
  const isBrowser = typeof window !== 'undefined';
  const cleanBaseUrl = (config.baseUrl || '').trim().replace(/\/+$/, '');
  const authPath = (config.authEndpoint || '/api/syspro/users').trim() || '/api/syspro/users';
  const cleanApiKey = (config.apiKey || '').trim();
  const proxyUrl = '/api/syspro/users';
  const directUrl = buildApiUrl(cleanBaseUrl, authPath);

  // En navegador, enrutar SIEMPRE vía proxy local /api/syspro/users para evitar CORS y Mixed Content
  const targetUrl = isBrowser ? proxyUrl : directUrl;

  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const controller = new AbortController();
  const timeoutMs = Math.max(1500, Math.min(config.timeoutMs || 10000, 10000));
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const pingHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-geolatina-ping': '1',
    };
    if (cleanApiKey) {
      pingHeaders['X-API-KEY'] = cleanApiKey;
      pingHeaders['X-Latina-ApiKey'] = cleanApiKey;
    }
    if (isBrowser) {
      if (cleanBaseUrl) {
        pingHeaders['x-syspro-target-base'] = cleanBaseUrl;
      }
      if (authPath.startsWith('/')) {
        pingHeaders['x-syspro-login-path'] = authPath;
      }
    }

    const pingPayload = buildLoginRequestPayload({
      user: '',
      pass: '',
      apiKey: cleanApiKey,
    });

    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: pingHeaders,
      body: JSON.stringify(pingPayload),
      signal: controller.signal,
    });

    clearTimeout(timer);
    const latencyMs = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs)
    );
    const rawProbeText = await response.text().catch(() => '');
    let jsonProbe: any = null;
    if (rawProbeText.trim() && !rawProbeText.trim().startsWith('<')) {
      try {
        jsonProbe = JSON.parse(rawProbeText);
      } catch {
        jsonProbe = null;
      }
    }

    const headerTargetUrl = response.headers?.get?.('x-geolatina-target-url') || '';
    const headerApiKeySource = (response.headers?.get?.('x-geolatina-apikey-source') || '') as
      | 'client'
      | 'server_env'
      | 'missing'
      | '';
    const headerApiKeyMasked = response.headers?.get?.('x-geolatina-apikey-masked') || '';

    const resolvedTargetUrl =
      headerTargetUrl || (cleanBaseUrl ? directUrl : targetUrl);
    const apiKeySource: 'client' | 'server_env' | 'missing' =
      headerApiKeySource === 'client' ||
      headerApiKeySource === 'server_env' ||
      headerApiKeySource === 'missing'
        ? headerApiKeySource
        : cleanApiKey
        ? 'client'
        : 'missing';
    const apiKeyPresent = apiKeySource !== 'missing';
    const apiKeyMasked =
      headerApiKeyMasked ||
      (cleanApiKey ? maskApiKeyForDiagnostic(cleanApiKey) : 'No configurada');

    const isUnconfigured =
      jsonProbe?.code === 'SYSPRO_UNCONFIGURED' ||
      jsonProbe?.code === 'SYSPRO_INVALID_BASE_URL' ||
      jsonProbe?.configured === false;
    const isUpstreamUnreachable =
      jsonProbe?.reachable === false ||
      jsonProbe?.code === 'SYSPRO_TIMEOUT' ||
      jsonProbe?.code === 'SYSPRO_UNREACHABLE';
    const isOk = response.ok && !isUnconfigured && !isUpstreamUnreachable;
    const effectiveStatus = isUpstreamUnreachable
      ? typeof jsonProbe?.upstreamStatus === 'number'
        ? jsonProbe.upstreamStatus
        : null
      : isUnconfigured && jsonProbe?.code === 'SYSPRO_UNCONFIGURED'
      ? 0
      : response.status;

    const realServerMessage = isOk
      ? Array.isArray(jsonProbe)
        ? `Respuesta válida de LatinaWebApi (${jsonProbe.length} registros)`
        : extractRealServerErrorMessage(jsonProbe, rawProbeText, response.status)
      : extractRealServerErrorMessage(jsonProbe, rawProbeText, effectiveStatus ?? response.status);

    return {
      ok: isOk,
      timestamp: new Date().toLocaleTimeString(),
      targetUrl,
      resolvedTargetUrl,
      latencyMs,
      httpStatus: effectiveStatus,
      statusText: isOk
        ? 'Syspro Users API Operativa'
        : isUnconfigured
        ? jsonProbe?.code === 'SYSPRO_INVALID_BASE_URL'
          ? 'URL Base inválida o bloqueada'
          : 'Pendiente configurar SYSPRO_API_BASE_URL'
        : isUpstreamUnreachable
        ? jsonProbe?.code === 'SYSPRO_TIMEOUT'
          ? 'Timeout conectando con Syspro'
          : 'Servidor Syspro inaccesible'
        : response.statusText || `HTTP ${response.status}`,
      corsBlocked: false,
      networkError: isUpstreamUnreachable,
      serverReachable: !isUnconfigured && !isUpstreamUnreachable,
      realServerMessage,
      apiKeyPresent,
      apiKeyMasked,
      apiKeySource,
      diagnosticSummary: isOk
        ? `Conexión exitosa con Syspro Users API (${latencyMs} ms) — HTTP ${response.status}`
        : isUnconfigured || isUpstreamUnreachable
        ? realServerMessage
        : `HTTP ${response.status}: ${realServerMessage}`,
      technicalDetails: [
        `URL exacta consultada: ${resolvedTargetUrl}`,
        `Código HTTP: ${effectiveStatus ?? 'SIN_RESPUESTA'}${
          !isUpstreamUnreachable && response.statusText ? ` ${response.statusText}` : ''
        }`,
        `Mensaje del servidor: ${realServerMessage}`,
        `API Key: ${
          apiKeySource === 'client'
            ? `Presente en sesión (${apiKeyMasked})`
            : apiKeySource === 'server_env'
            ? `Presente en servidor SYSPRO_API_KEY (${apiKeyMasked})`
            : 'No configurada en el servidor (SYSPRO_API_KEY)'
        }`,
        `Tiempo de respuesta: ${latencyMs} ms`,
      ],
    };
  } catch (err: any) {
    clearTimeout(timer);
    const latencyMs = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs)
    );
    const isTimeout = err?.name === 'AbortError';
    const isCorsOrNetwork =
      !isTimeout && (err instanceof TypeError || String(err?.message).includes('Failed to fetch'));
    const realErr = err?.message || 'Error de red o CORS al conectar con Syspro';
    const resolvedTargetUrl = cleanBaseUrl ? directUrl : targetUrl;

    return {
      ok: false,
      timestamp: new Date().toLocaleTimeString(),
      targetUrl,
      resolvedTargetUrl,
      latencyMs,
      httpStatus: null,
      statusText: isTimeout ? 'TIMEOUT' : 'RED / FALLO DE CONEXIÓN',
      corsBlocked: isCorsOrNetwork,
      networkError: true,
      serverReachable: false,
      realServerMessage: realErr,
      apiKeyPresent: Boolean(cleanApiKey),
      apiKeyMasked: maskApiKeyForDiagnostic(cleanApiKey),
      apiKeySource: cleanApiKey ? 'client' : 'missing',
      diagnosticSummary: isTimeout
        ? `Timeout tras ${latencyMs} ms: El servidor Syspro no respondió dentro del límite (${config.timeoutMs} ms).`
        : `No se pudo conectar con el servidor Syspro (${latencyMs} ms): ${realErr}`,
      technicalDetails: [
        `URL exacta consultada: ${resolvedTargetUrl}`,
        `Tiempo transcurrido: ${latencyMs} ms`,
        `Detalle del error: ${realErr}`,
        `API Key local: ${maskApiKeyForDiagnostic(cleanApiKey)}`,
      ],
    };
  }
}

/**
 * Motor Principal de Autenticación de Usuarios Syspro (LatinaSoft)
 * Integra endpoint POST /api/syspro/users con { user, pass, ApiKey, apiKey } + cabecera X-API-KEY.
 * - Aplica .trim() al usuario y API Key (sin alterar mayúsculas/minúsculas de la contraseña).
 * - Si el servidor responde HTTP 401 con el usuario en minúsculas, reintenta automáticamente una vez en MAYÚSCULAS.
 * - Nunca enmascara el mensaje real de error devuelto por el servidor en 401/403/4xx/5xx.
 */
export async function authenticateLatinaUser(
  credentials: {
    usuario: string;
    password: string;
    sucursal?: string;
    apiKey?: string;
  },
  config: LatinaSysConfig = loadSysConfig()
): Promise<{
  ok: boolean;
  session?: LatinaUserSession;
  adminToken?: string;
  error?: string;
  latencyMs: number;
  httpStatus?: number;
}> {
  const cleanUser = (credentials.usuario || '').trim();
  const cleanPassword = credentials.password ?? '';
  const cleanSucursal = (credentials.sucursal || config.defaultSucursal).trim();

  // Resolver API Key limpia (Config API en memoria -> localStorage -> fallback servidor SYSPRO_API_KEY)
  const storedConfig = loadSysConfig();
  const effectiveApiKey = (
    credentials.apiKey ||
    config.apiKey ||
    storedConfig.apiKey ||
    ''
  ).trim();
  const effectiveBaseUrl = (config.baseUrl || storedConfig.baseUrl || '')
    .trim()
    .replace(/\/+$/, '');
  const effectiveAuthEndpoint = (
    config.authEndpoint ||
    storedConfig.authEndpoint ||
    '/api/syspro/users'
  ).trim() || '/api/syspro/users';

  if (!cleanUser || !cleanPassword) {
    return {
      ok: false,
      error: 'Por favor ingrese su Usuario Syspro y Contraseña corporativa.',
      latencyMs: 0,
    };
  }

  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  // 1. Verificar si es la Credencial Técnica de Sistemas (si está habilitada en configuración)
  if (
    config.enableTechCredentials &&
    cleanUser.toLowerCase() === config.techUsername.trim().toLowerCase() &&
    cleanPassword === config.techPassword
  ) {
    const now = Date.now();
    const techSession: LatinaUserSession = {
      usuario: cleanUser,
      nombreCompleto: 'Administrador Técnico de Sistemas (Root)',
      rol: 'ADMIN',
      hierarchyLevel: 4,
      admUserRole: 'Syspro_ADMIN_N4',
      permisos: generateSysproPermissions('ADMIN'),
      token: `syspro-tech-token-${now}`,
      sucursal: cleanSucursal,
      aplicacion: 'GEOLATINA',
      timestamp: now,
      expiresAt: now + config.sessionExpirationHours * 3600 * 1000,
      authMode: 'CREDENCIAL_TECNICA_SISTEMAS',
      mappedGeoLatinaRole: 'DIRECTOR_GENERAL',
      mappedGeoLatinaUserId: 'syspro-tech-root',
    };

    return {
      ok: true,
      session: techSession,
      latencyMs: Math.max(
        12,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs)
      ),
      httpStatus: 200,
    };
  }

  // 2. Autenticación en vivo contra Syspro Users API:
  // En navegador web, SIEMPRE usamos primero el proxy local '/api/syspro/users' del servidor Express
  // para evitar bloqueos CORS (en HTTP y HTTPS) y Mixed Content, reenviando x-syspro-target-base y x-syspro-login-path.
  const isBrowser = typeof window !== 'undefined';
  const proxyUrl = '/api/syspro/users';
  const directUrl = buildApiUrl(effectiveBaseUrl, effectiveAuthEndpoint);

  const primaryUrl = isBrowser ? proxyUrl : directUrl;
  const fallbackUrl =
    isBrowser && window.location.protocol === 'https:' ? proxyUrl : directUrl;

  const timeoutMs = Math.max(1500, config.timeoutMs || 10000);

  const executeAuthRequest = async (
    targetUrl: string,
    usernameToSend: string
  ): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (effectiveApiKey) {
        reqHeaders['X-API-KEY'] = effectiveApiKey;
        reqHeaders['X-Latina-ApiKey'] = effectiveApiKey;
      }
      if (targetUrl.startsWith('/api/')) {
        if (effectiveBaseUrl) {
          reqHeaders['x-syspro-target-base'] = effectiveBaseUrl;
        }
        if (effectiveAuthEndpoint.startsWith('/')) {
          reqHeaders['x-syspro-login-path'] = effectiveAuthEndpoint;
        }
      }
      const payload = buildLoginRequestPayload({
        user: usernameToSend,
        pass: cleanPassword,
        apiKey: effectiveApiKey,
      });
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      return res;
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
  };

  const tryFetchWithFallback = async (
    usernameToSend: string
  ): Promise<{ response: Response | null; networkError: string | null }> => {
    try {
      const res = await executeAuthRequest(primaryUrl, usernameToSend);
      return { response: res, networkError: null };
    } catch (primaryErr: any) {
      if (primaryUrl !== fallbackUrl) {
        try {
          const res = await executeAuthRequest(fallbackUrl, usernameToSend);
          return { response: res, networkError: null };
        } catch (fallbackErr: any) {
          return {
            response: null,
            networkError: fallbackErr?.message || primaryErr?.message || 'Error de red',
          };
        }
      }
      return {
        response: null,
        networkError: primaryErr?.message || 'Error de red',
      };
    }
  };

  let usedUser = cleanUser;
  let { response, networkError } = await tryFetchWithFallback(usedUser);

  // Reintento automático único en MAYÚSCULAS si el servidor devuelve HTTP 401 y el usuario tenía minúsculas
  const upperUser = cleanUser.toUpperCase();
  if (response && response.status === 401 && cleanUser !== upperUser) {
    const retryAttempt = await tryFetchWithFallback(upperUser);
    if (retryAttempt.response) {
      response = retryAttempt.response;
      usedUser = upperUser;
    }
  }

  const latencyMs = Math.max(
    1,
    Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs)
  );

  if (response) {
    const rawBodyText = await response.text().catch(() => '');
    let parsedBody: any = null;
    if (rawBodyText.trim() && !rawBodyText.trim().startsWith('<')) {
      try {
        parsedBody = JSON.parse(rawBodyText);
      } catch {
        parsedBody = null;
      }
    }

    if (response.ok) {
      if (parsedBody === null) {
        return {
          ok: false,
          error: `HTTP ${response.status}: El servidor Syspro devolvió una respuesta que no es JSON válido (${extractRealServerErrorMessage(null, rawBodyText, response.status)}).`,
          latencyMs,
          httpStatus: response.status,
        };
      }

      const adminTokenHeader = response.headers?.get?.('X-GeoLatina-Admin-Token') || undefined;

      // Regla crítica del contrato Syspro:
      // Si devuelve arreglo vacío [], las credenciales son incorrectas.
      if (Array.isArray(parsedBody)) {
        if (parsedBody.length === 0) {
          return {
            ok: false,
            error: 'Credenciales incorrectas: El usuario o contraseña ingresados no son válidos en Syspro.',
            latencyMs,
            httpStatus: 200,
          };
        }

        const adapted = adaptLatinaApiResponse(parsedBody, config, usedUser, cleanSucursal);
        if (adapted) {
          return {
            ok: true,
            session: adapted,
            adminToken: adminTokenHeader,
            latencyMs,
            httpStatus: 200,
          };
        }
      } else if (typeof parsedBody === 'object' && parsedBody !== null) {
        const adapted = adaptLatinaApiResponse(parsedBody, config, usedUser, cleanSucursal);
        if (adapted) {
          return {
            ok: true,
            session: adapted,
            adminToken: adminTokenHeader,
            latencyMs,
            httpStatus: response.status,
          };
        }
      }

      const realMessage = extractRealServerErrorMessage(parsedBody, rawBodyText, response.status);
      return {
        ok: false,
        error: realMessage || 'Credenciales rechazadas por Syspro o estructura JSON no reconocida.',
        latencyMs,
        httpStatus: response.status,
      };
    }

    // Respuestas HTTP no exitosas (401, 403, 400, 404, 405, 500, 502, 503, 504...):
    // NUNCA enmascarar el mensaje real del servidor con un texto genérico.
    const realServerError = extractRealServerErrorMessage(parsedBody, rawBodyText, response.status);
    const hasHttpPrefix = new RegExp(`HTTP\\s+${response.status}`, 'i').test(realServerError);

    if (response.status < 500 || config.operationMode !== 'HYBRID_CONTINGENCY') {
      return {
        ok: false,
        error: hasHttpPrefix ? realServerError : `HTTP ${response.status}: ${realServerError}`,
        latencyMs,
        httpStatus: response.status,
      };
    }
  }

  // 3. Respaldo de contingencia local SOLO si el modo es HYBRID_CONTINGENCY y Syspro no es alcanzable
  // (NUNCA se ejecuta si Syspro respondió [] o 4xx).
  if (config.operationMode === 'HYBRID_CONTINGENCY' && (!response || response.status >= 500)) {
    const localMatch = AUTHORIZED_CONTINGENCY_USERS.find(
      (u) => u.usuario.toLowerCase() === cleanUser.toLowerCase() && u.password === cleanPassword
    );
    if (localMatch) {
      const now = Date.now();
      return {
        ok: true,
        session: {
          usuario: localMatch.usuario,
          nombreCompleto: localMatch.nombreCompleto,
          rol: localMatch.rol,
          hierarchyLevel: getRoleHierarchyLevel(localMatch.rol, localMatch.usuario),
          admUserRole: localMatch.admUserRole,
          permisos: localMatch.permisos,
          token: `latina-contingency-${now}`,
          sucursal: cleanSucursal || localMatch.sucursal,
          aplicacion: 'GEOLATINA',
          timestamp: now,
          expiresAt: now + config.sessionExpirationHours * 3600 * 1000,
          authMode: 'CONTINGENCIA_LOCAL',
          mappedGeoLatinaRole: localMatch.mappedGeoLatinaRole,
          mappedGeoLatinaUserId: localMatch.mappedGeoLatinaUserId,
        },
        latencyMs,
        httpStatus: 200,
      };
    }
  }

  // 4. Si falló la conexión por red hacia el servidor Syspro
  const targetLabel = effectiveBaseUrl || DEFAULT_SYSPRO_API_BASE_URL;
  return {
    ok: false,
    error: `No fue posible conectar con el servidor Syspro (${targetLabel})${networkError ? `: ${networkError}` : ''}. Verifique la disponibilidad del servidor o contacte a Sistemas.`,
    latencyMs,
    httpStatus: response?.status,
  };
}

/**
 * Construye el paquete completo de configuración Android (Capacitor + WebView + Permisos GPS)
 * para compilar el instalador corporativo GEOLATINA_IndustrialLatina.apk en un clic.
 */
export function buildAndroidCapacitorConfigBundle(config: LatinaSysConfig): {
  capacitorConfigJson: Record<string, any>;
  manifestJson: Record<string, any>;
  androidManifestXml: string;
  mainActivityJava: string;
} {
  const targetUrl = (config.apkTargetWebUrl || 'https://geolatina.ai.studio/').trim();
  const cleanVersion = (config.apkVersion || 'v2.4.0').replace(/^v/i, '');

  let configuredApiHost: string | null = null;
  try {
    if (config.baseUrl) {
      configuredApiHost = new URL(config.baseUrl).hostname || null;
    }
  } catch {
    configuredApiHost = null;
  }

  const capacitorConfigJson = {
    appId: 'com.industriallatina.geolatina',
    appName: 'GEOLATINA',
    webDir: 'dist',
    bundledWebRuntime: false,
    version: cleanVersion,
    server: {
      url: targetUrl,
      cleartext: true,
      allowNavigation: [
        'geolatina.ai.studio',
        '*.run.app',
        ...(configuredApiHost ? [configuredApiHost] : []),
        '*.industriallatina.com',
        'maps.googleapis.com',
      ],
    },
    plugins: {
      Geolocation: {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 3000,
      },
      SplashScreen: {
        launchShowDuration: 1500,
        backgroundColor: '#0A2540',
      },
    },
  };

  const manifestJson = {
    id: '/',
    name: 'GEO LATINA — Industrial Latina',
    short_name: 'GEO LATINA',
    description:
      'Plataforma corporativa de geolocalización satelital, control de rutas, inteligencia comercial 12M y gestión de cobranzas de Industrial Latina S.A.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F8FAFC',
    theme_color: '#0F172A',
    icons: [
      {
        src: '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any maskable',
      },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any maskable',
      },
    ],
  };

  const androidManifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.industriallatina.geolatina">

    <!-- Permisos Corporativos Obligatorios para Telemetría GPS de Alta Precisión y Conexión Syspro -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_LOCATION" />
    <uses-feature android:name="android.hardware.location.gps" android:required="true" />

    <application
        android:allowBackup="true"
        android:label="GEOLATINA"
        android:usesCleartextTraffic="true"
        android:supportsRtl="true"
        android:theme="@style/AppTheme">
        <activity
            android:name=".MainActivity"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            android:exported="true"
            android:launchMode="singleTask">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>`;

  const mainActivityJava = `package com.industriallatina.geolatina;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

/**
 * GEOLATINA — Industrial Latina S.A. (${config.apkVersion})
 * Contenedor Android Nativo con Permisos GPS de Alta Precisión (ACCESS_FINE_LOCATION) y Conexión Internet.
 */
public class MainActivity extends AppCompatActivity {
    private static final int LOCATION_PERMISSION_REQUEST_CODE = 1001;
    private static final String GEOLATINA_PRODUCTION_URL = "${targetUrl}";
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        setContentView(webView);

        requestHighAccuracyGpsPermissions();

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, true, false);
            }
        });

        webView.loadUrl(GEOLATINA_PRODUCTION_URL);
    }

    private void requestHighAccuracyGpsPermissions() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                this,
                new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                    Manifest.permission.INTERNET
                },
                LOCATION_PERMISSION_REQUEST_CODE
            );
        }
    }
}
`;

  return {
    capacitorConfigJson,
    manifestJson,
    androidManifestXml,
    mainActivityJava,
  };
}

export function downloadAndroidCapacitorPackage(config: LatinaSysConfig): void {
  if (typeof window === 'undefined') return;
  const bundle = buildAndroidCapacitorConfigBundle(config);
  const fullPackage = {
    packageTitle: `GEOLATINA Android Native Builder Package (${config.apkVersion}) — Industrial Latina S.A.`,
    generatedAt: new Date().toISOString(),
    officialApkUrl: config.officialApkUrl || '',
    targetProductionUrl: config.apkTargetWebUrl || 'https://geolatina.ai.studio/',
    files: {
      'capacitor.config.json': bundle.capacitorConfigJson,
      'manifest.json': bundle.manifestJson,
      'android/app/src/main/AndroidManifest.xml': bundle.androidManifestXml,
      'android/app/src/main/java/com/industriallatina/geolatina/MainActivity.java':
        bundle.mainActivityJava,
    },
  };

  const blob = new Blob([JSON.stringify(fullPackage, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `GEOLATINA_Android_Capacitor_Package_${config.apkVersion}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

