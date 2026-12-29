/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Servicio de Detección Real de Batería, Red (Wi-Fi vs. Datos Móviles/Megas) y Tipo de Dispositivo (`DeviceTelemetryService`).
 * - Prioridad de lectura de batería:
 *   1) Capacitor iOS/Android nativo (`window.Capacitor?.Plugins?.Device?.getBatteryInfo()`), `NATIVO_IOS` / `NATIVO_ANDROID`.
 *   2) Puente nativo unificado `window.GeoLatinaNativeBridge` (y respaldo legacy `window.AndroidBridge`), `NATIVO_ANDROID`.
 *   3) API web `navigator.getBattery()` (`levelchange` + `chargingchange`), `WEB_BATTERY_API`.
 *   4) Safari/WebKit iOS web restringido -> `bateria: null`, `cargando: null`, `estadoBateriaOrigen: 'IOS_WEB_RESTRINGIDO'` (NUNCA 0% ni 100% inventados).
 * - Prioridad de detección de red (`tipoRed`, `detalleRed`):
 *   1) `window.Capacitor?.Plugins?.Network?.getStatus()` o `window.GeoLatinaNativeBridge?.getNetworkType?.()`.
 *   2) Network Information API (`navigator.connection || navigator.mozConnection || navigator.webkitConnection`) + eventos `change`, `online`, `offline`.
 */

import { getSafeLocalStorage } from './safeBrowserStorage';
import { getOrCreatePersistentDeviceId } from './singleDeviceSessionService';

export const DEVICE_TELEMETRY_SETTINGS_STORAGE_KEY = 'geolatina_device_telemetry_settings_v1';

export type DeviceTypeCategory =
  | 'Android'
  | 'iPhone'
  | 'iPad'
  | 'Tablet Android'
  | 'Windows PC'
  | 'Mac'
  | 'PC Escritorio';

export type BatteryOriginSource =
  | 'NATIVO_IOS'
  | 'NATIVO_ANDROID'
  | 'WEB_BATTERY_API'
  | 'IOS_WEB_RESTRINGIDO'
  | 'WEB_NO_SOPORTADO';

export type NetworkConnectionType =
  | 'WIFI'
  | 'DATOS_MOVILES'
  | 'ETHERNET'
  | 'SIN_CONEXION'
  | 'DESCONOCIDO';

export interface DeviceTelemetrySettings {
  syncBatteryPercent: boolean;
  identifyDeviceType: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface BatteryTelemetrySnapshot {
  bateria: number | null;
  cargando: boolean | null;
  supported: boolean;
  source: 'CAPACITOR_NATIVE' | 'ANDROID_BRIDGE' | 'WEB_BATTERY_API' | 'UNAVAILABLE_IOS_OR_RESTRICTED';
  estadoBateriaOrigen: BatteryOriginSource;
}

export interface NetworkTelemetrySnapshot {
  tipoRed: NetworkConnectionType;
  detalleRed: string | null;
  online: boolean;
  source: 'CAPACITOR_NETWORK' | 'NATIVE_BRIDGE' | 'NETWORK_INFO_API' | 'NAVIGATOR_ONLINE';
}

export interface DeviceIdentitySnapshot {
  tipoDispositivo: DeviceTypeCategory;
  dispositivo: string;
  isStandalone: boolean;
  isAndroidApkBridge: boolean;
}

export interface FullDeviceTelemetrySnapshot {
  bateria: number | null;
  cargando: boolean | null;
  batterySupported: boolean;
  batterySource: BatteryTelemetrySnapshot['source'];
  estadoBateriaOrigen: BatteryOriginSource;
  tipoRed: NetworkConnectionType;
  detalleRed: string | null;
  networkOnline: boolean;
  networkSource: NetworkTelemetrySnapshot['source'];
  deviceId: string;
  tipoDispositivo: DeviceTypeCategory;
  dispositivo: string;
  isStandalone: boolean;
}

export interface BatteryBadgePresentation {
  tone: 'green' | 'yellow' | 'red' | 'unavailable';
  percent: number | null;
  charging: boolean;
  isLowBattery: boolean;
  label: string;
  shortLabel: string;
}

export interface NetworkBadgePresentation {
  tipoRed: NetworkConnectionType;
  tone: 'wifi' | 'cellular' | 'ethernet' | 'offline' | 'unknown';
  label: string;
  shortLabel: string;
  tooltip: string;
}

export interface AndroidNativeBridge {
  getBatteryLevel?: () => number | string | null | undefined;
  isBatteryCharging?: () => boolean | number | string | null | undefined;
  getNetworkType?: () =>
    | string
    | { type?: string; connectionType?: string; effectiveType?: string; connected?: boolean }
    | null
    | undefined;
}

export interface CapacitorRuntimeGlobal {
  getPlatform?: () => string;
  isNativePlatform?: () => boolean;
  Plugins?: {
    Device?: {
      getBatteryInfo?: () => Promise<{
        batteryLevel?: number | null;
        isCharging?: boolean | null;
      }>;
    };
    Network?: {
      getStatus?: () => Promise<{
        connected?: boolean;
        connectionType?: string;
      }>;
      addListener?: (
        eventName: 'networkStatusChange',
        listenerFunc: (status: { connected?: boolean; connectionType?: string }) => void
      ) => Promise<{ remove?: () => void }> | { remove?: () => void };
    };
  };
}

declare global {
  interface Window {
    AndroidBridge?: AndroidNativeBridge;
    Capacitor?: CapacitorRuntimeGlobal;
  }
}

export function getDefaultDeviceTelemetrySettings(): DeviceTelemetrySettings {
  return {
    syncBatteryPercent: true,
    identifyDeviceType: true,
  };
}

export function sanitizeDeviceTelemetrySettings(raw: unknown): DeviceTelemetrySettings {
  const defaults = getDefaultDeviceTelemetrySettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  return {
    syncBatteryPercent:
      typeof obj.syncBatteryPercent === 'boolean'
        ? obj.syncBatteryPercent
        : defaults.syncBatteryPercent,
    identifyDeviceType:
      typeof obj.identifyDeviceType === 'boolean'
        ? obj.identifyDeviceType
        : defaults.identifyDeviceType,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy.slice(0, 80) : undefined,
  };
}

export function loadDeviceTelemetrySettings(
  storage?: Pick<Storage, 'getItem'>
): DeviceTelemetrySettings {
  const target = storage ?? getSafeLocalStorage();
  if (!target) return getDefaultDeviceTelemetrySettings();
  try {
    const raw = target.getItem(DEVICE_TELEMETRY_SETTINGS_STORAGE_KEY);
    if (!raw) return getDefaultDeviceTelemetrySettings();
    return sanitizeDeviceTelemetrySettings(JSON.parse(raw));
  } catch {
    return getDefaultDeviceTelemetrySettings();
  }
}

export function saveDeviceTelemetrySettings(
  settings: DeviceTelemetrySettings,
  storage?: Pick<Storage, 'setItem'>
): DeviceTelemetrySettings {
  const clean = sanitizeDeviceTelemetrySettings(settings);
  const target = storage ?? getSafeLocalStorage();
  if (target) {
    try {
      target.setItem(DEVICE_TELEMETRY_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors
    }
  }
  return clean;
}

export interface DeviceDetectionInput {
  userAgent?: string;
  userAgentData?: {
    platform?: string;
    mobile?: boolean;
    brands?: Array<{ brand: string; version?: string }>;
  } | null;
  platform?: string;
  maxTouchPoints?: number;
  isStandalone?: boolean;
  hasAndroidBridge?: boolean;
}

/**
 * Clasifica con precisión `tipoDispositivo` y `dispositivo` combinando
 * `navigator.userAgentData`, `navigator.userAgent` y modo standalone/PWA/APK.
 */
export function detectDeviceIdentity(input: DeviceDetectionInput = {}): DeviceIdentitySnapshot {
  const ua = (input.userAgent || '').trim();
  const uaLower = ua.toLowerCase();
  const uaDataPlatform = (input.userAgentData?.platform || '').toLowerCase();
  const navPlatform = (input.platform || '').toLowerCase();
  const maxTouch = Number(input.maxTouchPoints || 0);
  const isStandalone = Boolean(input.isStandalone);
  const isAndroidApkBridge = Boolean(input.hasAndroidBridge);

  const detectBrowserName = (): string => {
    if (/edga|edgios|edg\//i.test(ua)) return 'Edge';
    if (/crios|chrome/i.test(ua) && !/opr|opera|edg/i.test(ua)) return 'Chrome';
    if (/fxios|firefox/i.test(ua)) return 'Firefox';
    if (/safari/i.test(ua) && !/chrome|crios|android/i.test(ua)) return 'Safari';
    return 'Web';
  };

  const browser = detectBrowserName();

  // 1. iPhone
  if (/iphone|ipod/i.test(ua)) {
    return {
      tipoDispositivo: 'iPhone',
      dispositivo: isStandalone ? 'iPhone · App Instalada' : `iPhone · ${browser === 'Web' ? 'Safari' : browser}`,
      isStandalone,
      isAndroidApkBridge: false,
    };
  }

  // 2. iPad (incluye iPadOS 13+ que reporta Macintosh + maxTouchPoints > 1)
  if (/ipad/i.test(ua) || ((/macintosh/i.test(ua) || navPlatform === 'macintel') && maxTouch > 1)) {
    return {
      tipoDispositivo: 'iPad',
      dispositivo: isStandalone ? 'iPad · App Instalada' : `iPad · ${browser === 'Web' ? 'Safari' : browser}`,
      isStandalone,
      isAndroidApkBridge: false,
    };
  }

  // 3. Android (Celular o Tablet)
  const isAndroid =
    isAndroidApkBridge || /android/i.test(ua) || uaDataPlatform === 'android';
  if (isAndroid) {
    const isMobileUa =
      typeof input.userAgentData?.mobile === 'boolean'
        ? input.userAgentData.mobile
        : /mobile/i.test(ua);
    const isTablet =
      !isMobileUa &&
      (/tablet|sm-t|nexus 7|nexus 9|nexus 10|pixel c|lenovo tab/i.test(uaLower) ||
        (!/mobile/i.test(uaLower) && /android/i.test(uaLower)));

    const tipo: DeviceTypeCategory = isTablet ? 'Tablet Android' : 'Android';
    const envLabel = isAndroidApkBridge
      ? 'App Móvil'
      : isStandalone
      ? 'App Instalada'
      : browser;

    return {
      tipoDispositivo: tipo,
      dispositivo: `${tipo} · ${envLabel}`,
      isStandalone: isStandalone || isAndroidApkBridge,
      isAndroidApkBridge,
    };
  }

  // 4. Windows PC
  if (/windows|win32|win64/i.test(ua) || uaDataPlatform.includes('windows') || navPlatform.includes('win')) {
    return {
      tipoDispositivo: 'Windows PC',
      dispositivo: isStandalone ? 'Windows · App Escritorio' : 'Windows · Escritorio',
      isStandalone,
      isAndroidApkBridge: false,
    };
  }

  // 5. Mac
  if (/macintosh|mac os x/i.test(ua) || uaDataPlatform.includes('mac') || navPlatform.includes('mac')) {
    return {
      tipoDispositivo: 'Mac',
      dispositivo: isStandalone ? 'Mac · App Escritorio' : `Mac · ${browser === 'Web' ? 'Escritorio' : browser}`,
      isStandalone,
      isAndroidApkBridge: false,
    };
  }

  // 6. Fallback escritorio genérico
  return {
    tipoDispositivo: 'PC Escritorio',
    dispositivo: isStandalone ? 'PC · App Escritorio' : `PC · ${browser === 'Web' ? 'Escritorio' : browser}`,
    isStandalone,
    isAndroidApkBridge: false,
  };
}

export function isAppleMobileDeviceHint(tipoDispositivo?: string | null, dispositivo?: string | null): boolean {
  const hint = `${tipoDispositivo || ''} ${dispositivo || ''}`.toLowerCase();
  return hint.includes('iphone') || hint.includes('ipad') || hint.includes('ios');
}

/**
 * Prioridad 1: Lee batería nativa desde Capacitor (`window.Capacitor?.Plugins?.Device?.getBatteryInfo()`).
 */
export async function readCapacitorBatteryInfo(
  capacitor?: CapacitorRuntimeGlobal | null,
  deviceTypeHint?: string | null
): Promise<BatteryTelemetrySnapshot | null> {
  const getBatteryInfo = capacitor?.Plugins?.Device?.getBatteryInfo;
  if (typeof getBatteryInfo !== 'function') return null;

  try {
    const info = await getBatteryInfo();
    if (!info || info.batteryLevel === null || info.batteryLevel === undefined) return null;
    const rawLevel = Number(info.batteryLevel);
    if (!Number.isFinite(rawLevel) || rawLevel < 0) return null;

    const normalizedPercent =
      rawLevel > 0 && rawLevel <= 1 ? Math.round(rawLevel * 100) : Math.round(rawLevel);
    const clamped = Math.max(0, Math.min(100, normalizedPercent));
    const platform = String(capacitor?.getPlatform?.() || deviceTypeHint || '').toLowerCase();
    const isIos = platform.includes('ios') || platform.includes('iphone') || platform.includes('ipad');

    return {
      bateria: clamped,
      cargando: typeof info.isCharging === 'boolean' ? info.isCharging : null,
      supported: true,
      source: 'CAPACITOR_NATIVE',
      estadoBateriaOrigen: isIos ? 'NATIVO_IOS' : 'NATIVO_ANDROID',
    };
  } catch {
    return null;
  }
}

/**
 * Prioridad 2: Lee batería desde puente nativo unificado (`window.GeoLatinaNativeBridge`)
 * o respaldo legacy (`window.AndroidBridge`).
 */
export function readAndroidBridgeBattery(
  bridge?: AndroidNativeBridge | null
): BatteryTelemetrySnapshot | null {
  if (!bridge || typeof bridge.getBatteryLevel !== 'function') return null;
  try {
    const rawLevel = bridge.getBatteryLevel();
    if (rawLevel === null || rawLevel === undefined || rawLevel === '') return null;
    const numeric = Number(rawLevel);
    if (!Number.isFinite(numeric) || numeric < 0) return null;
    const normalizedPercent =
      numeric > 0 && numeric <= 1 ? Math.round(numeric * 100) : Math.round(numeric);
    const clamped = Math.max(0, Math.min(100, normalizedPercent));

    let cargando: boolean | null = null;
    if (typeof bridge.isBatteryCharging === 'function') {
      const rawChg = bridge.isBatteryCharging();
      if (typeof rawChg === 'boolean') cargando = rawChg;
      else if (typeof rawChg === 'number') cargando = rawChg !== 0;
      else if (typeof rawChg === 'string') {
        const clean = rawChg.trim().toLowerCase();
        if (clean === 'true' || clean === '1' || clean === 'yes') cargando = true;
        else if (clean === 'false' || clean === '0' || clean === 'no') cargando = false;
      }
    }

    return {
      bateria: clamped,
      cargando,
      supported: true,
      source: 'ANDROID_BRIDGE',
      estadoBateriaOrigen: 'NATIVO_ANDROID',
    };
  } catch {
    return null;
  }
}

/**
 * Lee primero `window.GeoLatinaNativeBridge` y luego el respaldo legacy `window.AndroidBridge`.
 */
export function readUnifiedNativeBattery(
  geoBridge?: AndroidNativeBridge | null,
  legacyAndroidBridge?: AndroidNativeBridge | null
): BatteryTelemetrySnapshot | null {
  return readAndroidBridgeBattery(geoBridge) || readAndroidBridgeBattery(legacyAndroidBridge);
}

/**
 * Normaliza un detalle de red móvil (`5G`, `4G`, `3G`, `2G`) desde `effectiveType` o texto nativo.
 */
export function normalizeNetworkDetail(raw?: string | null): string | null {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return null;
  if (clean.includes('5g')) return '5G';
  if (clean.includes('4g') || clean === 'lte') return '4G';
  if (clean.includes('3g') || clean === 'hspa' || clean === 'umts') return '3G';
  if (clean.includes('2g') || clean === 'slow-2g' || clean === 'edge' || clean === 'gprs') return '2G';
  if (clean === 'wifi' || clean === 'wi-fi') return 'Wi-Fi';
  if (clean === 'ethernet' || clean === 'lan') return 'LAN';
  return raw ? String(raw).trim().toUpperCase().slice(0, 16) : null;
}

export interface NetworkDetectionInput {
  online?: boolean;
  capacitorStatus?: { connected?: boolean; connectionType?: string } | null;
  nativeBridgeNetwork?:
    | string
    | { type?: string; connectionType?: string; effectiveType?: string; connected?: boolean }
    | null;
  connection?: {
    type?: string;
    effectiveType?: string;
    downlink?: number;
  } | null;
}

/**
 * Clasifica en tiempo real el tipo de conexión de red (`WIFI`, `DATOS_MOVILES`, `ETHERNET`, `SIN_CONEXION`, `DESCONOCIDO`).
 */
export function detectNetworkConnection(input: NetworkDetectionInput = {}): NetworkTelemetrySnapshot {
  const browserOnline = typeof input.online === 'boolean' ? input.online : true;

  // Prioridad 1A: Capacitor Network plugin
  if (input.capacitorStatus) {
    const connected = input.capacitorStatus.connected !== false && browserOnline;
    const rawType = String(input.capacitorStatus.connectionType || '').trim().toLowerCase();
    if (!connected || rawType === 'none') {
      return {
        tipoRed: 'SIN_CONEXION',
        detalleRed: null,
        online: false,
        source: 'CAPACITOR_NETWORK',
      };
    }
    if (rawType === 'wifi') {
      return {
        tipoRed: 'WIFI',
        detalleRed: 'Wi-Fi',
        online: true,
        source: 'CAPACITOR_NETWORK',
      };
    }
    if (rawType === 'cellular') {
      return {
        tipoRed: 'DATOS_MOVILES',
        detalleRed: normalizeNetworkDetail(input.connection?.effectiveType) || '4G',
        online: true,
        source: 'CAPACITOR_NETWORK',
      };
    }
    if (rawType === 'ethernet') {
      return {
        tipoRed: 'ETHERNET',
        detalleRed: 'LAN',
        online: true,
        source: 'CAPACITOR_NETWORK',
      };
    }
  }

  // Prioridad 1B: Puente nativo GeoLatinaNativeBridge.getNetworkType()
  if (input.nativeBridgeNetwork !== undefined && input.nativeBridgeNetwork !== null && input.nativeBridgeNetwork !== '') {
    const rawObj =
      typeof input.nativeBridgeNetwork === 'string'
        ? { type: input.nativeBridgeNetwork }
        : input.nativeBridgeNetwork;
    const rawType = String(rawObj.type || rawObj.connectionType || '').trim().toLowerCase();
    const isConnected = rawObj.connected !== false && browserOnline;

    if (!isConnected || rawType === 'none' || rawType === 'offline' || rawType === 'sin_conexion') {
      return {
        tipoRed: 'SIN_CONEXION',
        detalleRed: null,
        online: false,
        source: 'NATIVE_BRIDGE',
      };
    }
    if (rawType.includes('wifi') || rawType === 'wlan') {
      return {
        tipoRed: 'WIFI',
        detalleRed: 'Wi-Fi',
        online: true,
        source: 'NATIVE_BRIDGE',
      };
    }
    if (
      rawType.includes('cell') ||
      rawType.includes('mobile') ||
      rawType.includes('datos') ||
      rawType.includes('5g') ||
      rawType.includes('4g') ||
      rawType.includes('3g') ||
      rawType.includes('2g') ||
      rawType.includes('lte')
    ) {
      return {
        tipoRed: 'DATOS_MOVILES',
        detalleRed:
          normalizeNetworkDetail(rawObj.effectiveType || rawType) ||
          normalizeNetworkDetail(input.connection?.effectiveType) ||
          '4G',
        online: true,
        source: 'NATIVE_BRIDGE',
      };
    }
    if (rawType.includes('ethernet') || rawType.includes('lan')) {
      return {
        tipoRed: 'ETHERNET',
        detalleRed: 'LAN',
        online: true,
        source: 'NATIVE_BRIDGE',
      };
    }
  }

  // Sin conexión reportada por navegador
  if (!browserOnline) {
    return {
      tipoRed: 'SIN_CONEXION',
      detalleRed: null,
      online: false,
      source: 'NAVIGATOR_ONLINE',
    };
  }

  // Prioridad 2: Network Information API
  const conn = input.connection;
  if (conn) {
    const connType = String(conn.type || '').trim().toLowerCase();
    const effDetail = normalizeNetworkDetail(conn.effectiveType);

    if (connType === 'none') {
      return {
        tipoRed: 'SIN_CONEXION',
        detalleRed: null,
        online: false,
        source: 'NETWORK_INFO_API',
      };
    }
    if (connType === 'wifi') {
      return {
        tipoRed: 'WIFI',
        detalleRed: 'Wi-Fi',
        online: true,
        source: 'NETWORK_INFO_API',
      };
    }
    if (connType === 'cellular') {
      return {
        tipoRed: 'DATOS_MOVILES',
        detalleRed: effDetail || '4G',
        online: true,
        source: 'NETWORK_INFO_API',
      };
    }
    if (connType === 'ethernet') {
      return {
        tipoRed: 'ETHERNET',
        detalleRed: 'LAN',
        online: true,
        source: 'NETWORK_INFO_API',
      };
    }

    return {
      tipoRed: 'DESCONOCIDO',
      detalleRed: effDetail,
      online: true,
      source: 'NETWORK_INFO_API',
    };
  }

  return {
    tipoRed: 'DESCONOCIDO',
    detalleRed: null,
    online: true,
    source: 'NAVIGATOR_ONLINE',
  };
}

export function normalizeNetworkConnectionType(raw: unknown): NetworkConnectionType {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'WIFI' || upper === 'WI-FI') return 'WIFI';
  if (
    upper === 'DATOS_MOVILES' ||
    upper === 'CELLULAR' ||
    upper === 'MOBILE' ||
    upper === 'DATOS' ||
    upper === 'MEGAS'
  ) {
    return 'DATOS_MOVILES';
  }
  if (upper === 'ETHERNET' || upper === 'LAN' || upper === 'CABLE_LAN') return 'ETHERNET';
  if (upper === 'SIN_CONEXION' || upper === 'OFFLINE' || upper === 'NONE') return 'SIN_CONEXION';
  return 'DESCONOCIDO';
}

export function classifyNetworkBadge(
  tipoRed?: string | null,
  detalleRed?: string | null
): NetworkBadgePresentation {
  const normalized = normalizeNetworkConnectionType(tipoRed);
  const cleanDetail = normalizeNetworkDetail(detalleRed);

  if (normalized === 'WIFI') {
    return {
      tipoRed: 'WIFI',
      tone: 'wifi',
      label: 'Wi-Fi',
      shortLabel: 'Wi-Fi',
      tooltip: 'Conectado mediante red Wi-Fi',
    };
  }

  if (normalized === 'DATOS_MOVILES') {
    const suffix = cleanDetail && cleanDetail !== 'Wi-Fi' ? ` (${cleanDetail})` : '';
    return {
      tipoRed: 'DATOS_MOVILES',
      tone: 'cellular',
      label: `Datos Móviles${suffix}`,
      shortLabel: cleanDetail && cleanDetail !== 'Wi-Fi' ? `Datos ${cleanDetail}` : 'Datos/Megas',
      tooltip: `Conectado por Datos Móviles / Megas${suffix}`,
    };
  }

  if (normalized === 'ETHERNET') {
    return {
      tipoRed: 'ETHERNET',
      tone: 'ethernet',
      label: 'Cable LAN',
      shortLabel: 'LAN',
      tooltip: 'Conectado por cable de red Ethernet/LAN',
    };
  }

  if (normalized === 'SIN_CONEXION') {
    return {
      tipoRed: 'SIN_CONEXION',
      tone: 'offline',
      label: 'Sin conexión',
      shortLabel: 'Sin red',
      tooltip: 'Dispositivo sin acceso a internet',
    };
  }

  return {
    tipoRed: 'DESCONOCIDO',
    tone: 'unknown',
    label: cleanDetail ? `Red (${cleanDetail})` : 'Red Web',
    shortLabel: cleanDetail || 'Red',
    tooltip: cleanDetail
      ? `Tipo de red no expuesto por el navegador (calidad estimada: ${cleanDetail})`
      : 'Tipo de red no expuesto por el navegador (ej. Safari iOS Web)',
  };
}

/**
 * Formatea la lectura en vivo para el panel de Configuración ("Telemetría y Dispositivo").
 */
export function formatLiveBatteryReading(
  snapshot: Pick<BatteryTelemetrySnapshot, 'bateria' | 'cargando' | 'supported'>,
  deviceType?: string
): string {
  if (snapshot.bateria !== null && Number.isFinite(snapshot.bateria)) {
    const pct = Math.max(0, Math.min(100, Math.round(snapshot.bateria)));
    return snapshot.cargando ? `${pct}% · Cargando` : `${pct}%`;
  }
  const lower = (deviceType || '').toLowerCase();
  if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ios')) {
    return 'No disponible en Safari iOS';
  }
  return 'No disponible en este navegador';
}

/**
 * Clasifica visualmente el indicador de batería con el código de color requerido:
 * - Verde (>50%)
 * - Amarillo (21%-50%)
 * - Rojo + alerta de batería baja (<=20%)
 * - Gris "N/D (iOS)" o "N/D" cuando `bateria === null` (nunca 0 falso)
 */
export function classifyBatteryBadge(
  bateria: number | null | undefined,
  cargando?: boolean | null,
  tipoDispositivo?: string | null,
  dispositivo?: string | null
): BatteryBadgePresentation {
  if (bateria === null || bateria === undefined || !Number.isFinite(Number(bateria))) {
    const hint = `${tipoDispositivo || ''} ${dispositivo || ''}`.toLowerCase();
    const isAppleMobile =
      hint.includes('iphone') || hint.includes('ipad') || hint.includes('ios') || hint.includes('safari');
    return {
      tone: 'unavailable',
      percent: null,
      charging: false,
      isLowBattery: false,
      label: isAppleMobile ? 'N/D (iOS)' : 'N/D',
      shortLabel: isAppleMobile ? 'N/D (iOS)' : 'N/D',
    };
  }

  const pct = Math.max(0, Math.min(100, Math.round(Number(bateria))));
  const isCharging = cargando === true;

  if (pct <= 20) {
    return {
      tone: 'red',
      percent: pct,
      charging: isCharging,
      isLowBattery: true,
      label: isCharging ? `${pct}% · Cargando` : `${pct}% · Batería baja`,
      shortLabel: `${pct}%`,
    };
  }

  if (pct <= 50) {
    return {
      tone: 'yellow',
      percent: pct,
      charging: isCharging,
      isLowBattery: false,
      label: isCharging ? `${pct}% · Cargando` : `${pct}%`,
      shortLabel: `${pct}%`,
    };
  }

  return {
    tone: 'green',
    percent: pct,
    charging: isCharging,
    isLowBattery: false,
    label: isCharging ? `${pct}% · Cargando` : `${pct}%`,
    shortLabel: `${pct}%`,
  };
}

/**
 * Aplica los interruptores de configuración de telemetría a los campos enviados a `/ubicaciones/sync`.
 */
export function applyTelemetrySettingsToFields(
  snapshot: FullDeviceTelemetrySnapshot,
  settings: DeviceTelemetrySettings
): {
  bateria: number | null;
  cargando: boolean | null;
  estadoBateriaOrigen: BatteryOriginSource;
  tipoRed: NetworkConnectionType;
  detalleRed: string | null;
  deviceId: string;
  tipoDispositivo: string | null;
  dispositivo: string;
} {
  const bateria = settings.syncBatteryPercent ? snapshot.bateria : null;
  const cargando = settings.syncBatteryPercent ? snapshot.cargando : null;
  const tipoDispositivo = settings.identifyDeviceType ? snapshot.tipoDispositivo : null;
  const dispositivo = settings.identifyDeviceType ? snapshot.dispositivo : 'Oculto por configuración';

  return {
    bateria,
    cargando,
    estadoBateriaOrigen: snapshot.estadoBateriaOrigen,
    tipoRed: snapshot.tipoRed,
    detalleRed: snapshot.detalleRed,
    deviceId: snapshot.deviceId,
    tipoDispositivo,
    dispositivo,
  };
}

function getNavigatorConnectionObject(): {
  type?: string;
  effectiveType?: string;
  downlink?: number;
  addEventListener?: (ev: string, fn: () => void) => void;
  removeEventListener?: (ev: string, fn: () => void) => void;
} | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as any;
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

/**
 * Servicio en tiempo real en navegador/app nativa que unifica batería (Capacitor -> GeoLatinaNativeBridge ->
 * AndroidBridge -> navigator.getBattery -> IOS_WEB_RESTRINGIDO), red (Wi-Fi vs Datos Móviles/Megas)
 * e identidad del dispositivo (`deviceId`).
 */
export class DeviceTelemetryService {
  private snapshot: FullDeviceTelemetrySnapshot;
  private listeners = new Set<(snap: FullDeviceTelemetrySnapshot) => void>();
  private batteryManager: any = null;
  private bridgePollTimer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private boundBatteryHandler: (() => void) | null = null;
  private boundNetworkHandler: (() => void) | null = null;
  private capacitorNetworkListenerCleanup: (() => void) | null = null;
  private capacitorNetworkStatus: { connected?: boolean; connectionType?: string } | null = null;

  constructor() {
    const device = this.readCurrentDeviceIdentity();
    const bridgeBattery = this.readBridgeBattery();
    const net = this.readCurrentNetworkSnapshot();
    const defaultOrigin: BatteryOriginSource = isAppleMobileDeviceHint(
      device.tipoDispositivo,
      device.dispositivo
    )
      ? 'IOS_WEB_RESTRINGIDO'
      : 'WEB_NO_SOPORTADO';

    this.snapshot = {
      bateria: bridgeBattery ? bridgeBattery.bateria : null,
      cargando: bridgeBattery ? bridgeBattery.cargando : null,
      batterySupported: Boolean(bridgeBattery?.supported),
      batterySource: bridgeBattery ? bridgeBattery.source : 'UNAVAILABLE_IOS_OR_RESTRICTED',
      estadoBateriaOrigen: bridgeBattery ? bridgeBattery.estadoBateriaOrigen : defaultOrigin,
      tipoRed: net.tipoRed,
      detalleRed: net.detalleRed,
      networkOnline: net.online,
      networkSource: net.source,
      deviceId: getOrCreatePersistentDeviceId(),
      tipoDispositivo: device.tipoDispositivo,
      dispositivo: device.dispositivo,
      isStandalone: device.isStandalone,
    };
  }

  private readCurrentDeviceIdentity(): DeviceIdentitySnapshot {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return detectDeviceIdentity({});
    }
    const isStandalone =
      Boolean((window.navigator as any).standalone) ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches);
    const hasAndroidBridge = Boolean(
      window.GeoLatinaNativeBridge?.getBatteryLevel ||
        window.GeoLatinaNativeBridge?.startForegroundLocationService ||
        window.AndroidBridge?.getBatteryLevel
    );

    return detectDeviceIdentity({
      userAgent: navigator.userAgent,
      userAgentData: (navigator as any).userAgentData || null,
      platform: navigator.platform,
      maxTouchPoints: navigator.maxTouchPoints,
      isStandalone,
      hasAndroidBridge,
    });
  }

  private readBridgeBattery(): BatteryTelemetrySnapshot | null {
    if (typeof window === 'undefined') return null;
    return readUnifiedNativeBattery(
      window.GeoLatinaNativeBridge as AndroidNativeBridge | undefined,
      window.AndroidBridge
    );
  }

  private readCurrentNetworkSnapshot(): NetworkTelemetrySnapshot {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return detectNetworkConnection({ online: true });
    }
    let nativeBridgeNetwork: NetworkDetectionInput['nativeBridgeNetwork'] = null;
    try {
      if (typeof window.GeoLatinaNativeBridge?.getNetworkType === 'function') {
        nativeBridgeNetwork = window.GeoLatinaNativeBridge.getNetworkType();
      } else if (typeof window.AndroidBridge?.getNetworkType === 'function') {
        nativeBridgeNetwork = window.AndroidBridge.getNetworkType();
      }
    } catch {
      nativeBridgeNetwork = null;
    }

    return detectNetworkConnection({
      online: typeof navigator.onLine === 'boolean' ? navigator.onLine : true,
      capacitorStatus: this.capacitorNetworkStatus,
      nativeBridgeNetwork,
      connection: getNavigatorConnectionObject(),
    });
  }

  public getSnapshot(): FullDeviceTelemetrySnapshot {
    return { ...this.snapshot };
  }

  public subscribe(listener: (snap: FullDeviceTelemetrySnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const copy = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(copy);
      } catch {
        // Ignore subscriber errors
      }
    });
  }

  private refreshNetworkState() {
    const next = this.readCurrentNetworkSnapshot();
    if (
      next.tipoRed !== this.snapshot.tipoRed ||
      next.detalleRed !== this.snapshot.detalleRed ||
      next.online !== this.snapshot.networkOnline ||
      next.source !== this.snapshot.networkSource
    ) {
      this.snapshot.tipoRed = next.tipoRed;
      this.snapshot.detalleRed = next.detalleRed;
      this.snapshot.networkOnline = next.online;
      this.snapshot.networkSource = next.source;
      this.notify();
    }
  }

  private startNetworkWatchers() {
    if (typeof window === 'undefined') return;

    const handleNetworkChange = () => {
      this.refreshNetworkState();
    };
    this.boundNetworkHandler = handleNetworkChange;

    window.addEventListener('online', handleNetworkChange);
    window.addEventListener('offline', handleNetworkChange);

    const conn = getNavigatorConnectionObject();
    try {
      conn?.addEventListener?.('change', handleNetworkChange);
    } catch {
      // ignore
    }

    // Prioridad 1: Capacitor Network plugin
    const capNet = window.Capacitor?.Plugins?.Network;
    if (capNet && typeof capNet.getStatus === 'function') {
      void capNet
        .getStatus()
        .then((status) => {
          if (!this.started || !status) return;
          this.capacitorNetworkStatus = status;
          this.refreshNetworkState();
        })
        .catch(() => {
          // ignore
        });

      if (typeof capNet.addListener === 'function') {
        try {
          const maybePromise = capNet.addListener('networkStatusChange', (status) => {
            if (!this.started) return;
            this.capacitorNetworkStatus = status;
            this.refreshNetworkState();
          });
          Promise.resolve(maybePromise)
            .then((handle) => {
              if (handle && typeof handle.remove === 'function') {
                this.capacitorNetworkListenerCleanup = () => {
                  try {
                    handle.remove?.();
                  } catch {
                    // noop
                  }
                };
              }
            })
            .catch(() => {
              // ignore
            });
        } catch {
          // ignore
        }
      }
    }

    this.refreshNetworkState();
  }

  public start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    const device = this.readCurrentDeviceIdentity();
    this.snapshot.tipoDispositivo = device.tipoDispositivo;
    this.snapshot.dispositivo = device.dispositivo;
    this.snapshot.isStandalone = device.isStandalone;
    this.snapshot.deviceId = getOrCreatePersistentDeviceId();

    this.startNetworkWatchers();

    const startFallbackChainAfterCapacitor = () => {
      if (!this.started) return;

      // Prioridad 2: Puente nativo unificado (`window.GeoLatinaNativeBridge` -> `window.AndroidBridge`)
      const bridgeSnap = this.readBridgeBattery();
      if (bridgeSnap) {
        this.snapshot.bateria = bridgeSnap.bateria;
        this.snapshot.cargando = bridgeSnap.cargando;
        this.snapshot.batterySupported = true;
        this.snapshot.batterySource = bridgeSnap.source;
        this.snapshot.estadoBateriaOrigen = bridgeSnap.estadoBateriaOrigen;
        this.notify();

        this.bridgePollTimer = setInterval(() => {
          const next = this.readBridgeBattery();
          this.refreshNetworkState();
          if (
            next &&
            (next.bateria !== this.snapshot.bateria || next.cargando !== this.snapshot.cargando)
          ) {
            this.snapshot.bateria = next.bateria;
            this.snapshot.cargando = next.cargando;
            this.snapshot.estadoBateriaOrigen = next.estadoBateriaOrigen;
            this.notify();
          }
        }, 15000);
        return;
      }

      // Prioridad 3: Battery Status API estándar (`navigator.getBattery()`)
      if (typeof navigator !== 'undefined' && typeof (navigator as any).getBattery === 'function') {
        (navigator as any)
          .getBattery()
          .then((bm: any) => {
            if (!this.started || !bm) return;
            this.batteryManager = bm;

            const syncFromManager = () => {
              if (typeof bm.level === 'number' && Number.isFinite(bm.level)) {
                this.snapshot.bateria = Math.max(0, Math.min(100, Math.round(bm.level * 100)));
                this.snapshot.cargando = typeof bm.charging === 'boolean' ? bm.charging : null;
                this.snapshot.batterySupported = true;
                this.snapshot.batterySource = 'WEB_BATTERY_API';
                this.snapshot.estadoBateriaOrigen = 'WEB_BATTERY_API';
                this.notify();
              }
            };

            this.boundBatteryHandler = syncFromManager;
            syncFromManager();
            bm.addEventListener?.('levelchange', syncFromManager);
            bm.addEventListener?.('chargingchange', syncFromManager);
          })
          .catch(() => {
            this.applyRestrictedBatteryFallback();
          });
      } else {
        this.applyRestrictedBatteryFallback();
      }
    };

    // Prioridad 1: Capacitor iOS/Android nativo (`window.Capacitor?.Plugins?.Device?.getBatteryInfo()`)
    if (typeof window.Capacitor?.Plugins?.Device?.getBatteryInfo === 'function') {
      void readCapacitorBatteryInfo(window.Capacitor, device.tipoDispositivo).then((capSnap) => {
        if (!this.started) return;
        if (capSnap) {
          this.snapshot.bateria = capSnap.bateria;
          this.snapshot.cargando = capSnap.cargando;
          this.snapshot.batterySupported = true;
          this.snapshot.batterySource = 'CAPACITOR_NATIVE';
          this.snapshot.estadoBateriaOrigen = capSnap.estadoBateriaOrigen;
          this.notify();

          this.bridgePollTimer = setInterval(() => {
            void readCapacitorBatteryInfo(window.Capacitor, this.snapshot.tipoDispositivo).then(
              (next) => {
                if (!this.started || !next) return;
                if (
                  next.bateria !== this.snapshot.bateria ||
                  next.cargando !== this.snapshot.cargando
                ) {
                  this.snapshot.bateria = next.bateria;
                  this.snapshot.cargando = next.cargando;
                  this.snapshot.estadoBateriaOrigen = next.estadoBateriaOrigen;
                  this.notify();
                }
              }
            );
            this.refreshNetworkState();
          }, 15000);
        } else {
          startFallbackChainAfterCapacitor();
        }
      });
    } else {
      startFallbackChainAfterCapacitor();
    }
  }

  private applyRestrictedBatteryFallback() {
    const isApple = isAppleMobileDeviceHint(
      this.snapshot.tipoDispositivo,
      this.snapshot.dispositivo
    );
    this.snapshot.bateria = null;
    this.snapshot.cargando = null;
    this.snapshot.batterySupported = false;
    this.snapshot.batterySource = 'UNAVAILABLE_IOS_OR_RESTRICTED';
    this.snapshot.estadoBateriaOrigen = isApple ? 'IOS_WEB_RESTRINGIDO' : 'WEB_NO_SOPORTADO';
    this.notify();
  }

  public stop(): void {
    this.started = false;
    if (this.batteryManager && this.boundBatteryHandler) {
      try {
        this.batteryManager.removeEventListener?.('levelchange', this.boundBatteryHandler);
        this.batteryManager.removeEventListener?.('chargingchange', this.boundBatteryHandler);
      } catch {
        // noop
      }
      this.batteryManager = null;
      this.boundBatteryHandler = null;
    }
    if (this.boundNetworkHandler && typeof window !== 'undefined') {
      try {
        window.removeEventListener('online', this.boundNetworkHandler);
        window.removeEventListener('offline', this.boundNetworkHandler);
        getNavigatorConnectionObject()?.removeEventListener?.('change', this.boundNetworkHandler);
      } catch {
        // noop
      }
      this.boundNetworkHandler = null;
    }
    if (this.capacitorNetworkListenerCleanup) {
      this.capacitorNetworkListenerCleanup();
      this.capacitorNetworkListenerCleanup = null;
    }
    if (this.bridgePollTimer) {
      clearInterval(this.bridgePollTimer);
      this.bridgePollTimer = null;
    }
  }
}
