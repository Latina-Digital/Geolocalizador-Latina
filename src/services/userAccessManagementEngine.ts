/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de Validación de Usuarios y Control de Accesos Individuales (Super Admin)
 * GEOLATINA — Industrial Latina S.A.
 *
 * Permite al Super Administrador validar usuarios registrados en Syspro, aprobar o
 * bloquear su acceso, ajustar su perfil operativo base y otorgar o restringir permisos
 * individuales por usuario con aplicación inmediata en toda la interfaz.
 */

import {
  LatinaUserSession,
  SYSPRO_CONFIGURED_ROLES,
  canUserAccessTicConfig,
} from './latinaApiEngine';
import { getSafeLocalStorage } from './safeBrowserStorage';
import {
  PERMISSION_METADATA_LIST,
  PermissionKey,
  ProfilePermissionsSet,
  RolePermissionsConfig,
  SystemProfileId,
  getDefaultPermissionsForProfile,
  inferSystemProfileFromSession,
} from './rolePermissionsEngine';

export const MANAGED_USERS_STORAGE_KEY = 'geolatina_managed_users_access_v2';

export type UserValidationStatus = 'VALIDADO' | 'PENDIENTE' | 'BLOQUEADO';
export type UserConnectionStatus = 'EN_LINEA' | 'EN_RUTA' | 'FUERA_DE_LINEA';

export interface ManagedUserAccessRecord {
  usuario: string;
  codigoUsuario?: string;
  nombreCompleto: string;
  rolSyspro: string;
  sucursal: string;
  zona?: string;
  supervisorAsignado?: string;
  jefeVentasAsignado?: string;
  hierarchyLevel?: 1 | 2 | 3 | 4;
  validationStatus: UserValidationStatus;
  sysproVerified: boolean;
  validatedBy?: string;
  validatedAt?: string;
  lastLoginAt?: string;
  sysproSyncedAt?: string;
  connectionStatus?: UserConnectionStatus;
  lastGpsSyncAt?: string;
  lastLat?: number;
  lastLng?: number;
  lastSpeedKmh?: number;
  batteryLevel?: number | null;
  batteryCharging?: boolean | null;
  batteryOrigin?: string | null;
  networkType?: 'WIFI' | 'DATOS_MOVILES' | 'ETHERNET' | 'SIN_CONEXION' | 'DESCONOCIDO' | null;
  networkDetail?: string | null;
  deviceId?: string | null;
  deviceType?: string | null;
  deviceLabel?: string | null;
  activeSessionDevice?: string | null;
  activeSessionStartedAt?: string | null;
  assignedProfileId?: SystemProfileId;
  permissionOverrides: Partial<ProfilePermissionsSet>;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface EffectiveUserAccessResolution {
  effectiveProfileId: SystemProfileId;
  permissions: ProfilePermissionsSet;
  validationStatus: UserValidationStatus;
  isBlocked: boolean;
  hasCustomOverrides: boolean;
  overrideCount: number;
  managedRecord: ManagedUserAccessRecord | null;
}

export function normalizeUsernameKey(username: string | undefined | null): string {
  return (username || '').trim().toLowerCase();
}

export function isSuperAdminSession(
  session: { usuario?: string; rol?: string } | null | undefined
): boolean {
  return canUserAccessTicConfig(session);
}

/**
 * Sanitiza un registro de usuario gestionado eliminando cualquier campo de contraseña
 * y asegurando tipos válidos.
 */
export function sanitizeManagedUserRecord(raw: any): ManagedUserAccessRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const cleanUser = String(raw.usuario || raw.user || '').trim();
  if (!cleanUser) return null;

  const validStatuses: UserValidationStatus[] = ['VALIDADO', 'PENDIENTE', 'BLOQUEADO'];
  const status: UserValidationStatus = validStatuses.includes(raw.validationStatus)
    ? raw.validationStatus
    : 'PENDIENTE';

  const validProfiles: SystemProfileId[] = [
    'SUPER_ADMIN',
    'JEFE_VENTAS',
    'SUPERVISOR_ZONA',
    'EJECUTIVO_VENTAS',
    'COBRANZA_CARTERA',
  ];
  const assignedProfileId: SystemProfileId | undefined = validProfiles.includes(
    raw.assignedProfileId
  )
    ? raw.assignedProfileId
    : undefined;

  const cleanOverrides: Partial<ProfilePermissionsSet> = {};
  if (raw.permissionOverrides && typeof raw.permissionOverrides === 'object') {
    for (const [k, v] of Object.entries(raw.permissionOverrides)) {
      if (typeof v === 'boolean') {
        (cleanOverrides as Record<string, boolean>)[k] = v;
      }
    }
  }

  const validConnectionStatuses: UserConnectionStatus[] = ['EN_LINEA', 'EN_RUTA', 'FUERA_DE_LINEA'];
  const connectionStatus: UserConnectionStatus | undefined = validConnectionStatuses.includes(
    raw.connectionStatus
  )
    ? raw.connectionStatus
    : undefined;

  const rawLevel = Number(raw.hierarchyLevel);
  const hierarchyLevel: 1 | 2 | 3 | 4 | undefined =
    rawLevel === 1 || rawLevel === 2 || rawLevel === 3 || rawLevel === 4 ? rawLevel : undefined;

  const safeNum = (v: unknown): number | undefined => {
    const n = Number(v);
    return typeof v !== 'boolean' && v !== null && v !== '' && Number.isFinite(n) ? n : undefined;
  };

  const zona = String(raw.zona || raw.sucursal || 'Nacional').trim();

  return {
    usuario: cleanUser,
    codigoUsuario: raw.codigoUsuario ? String(raw.codigoUsuario).trim() : cleanUser.toUpperCase(),
    nombreCompleto: String(raw.nombreCompleto || raw.nombre || cleanUser).trim(),
    rolSyspro: String(raw.rolSyspro || raw.rol || 'VENDEDOR').trim(),
    sucursal: String(raw.sucursal || zona || 'Nacional').trim(),
    zona,
    supervisorAsignado: raw.supervisorAsignado ? String(raw.supervisorAsignado).trim() : undefined,
    jefeVentasAsignado: raw.jefeVentasAsignado ? String(raw.jefeVentasAsignado).trim() : undefined,
    hierarchyLevel,
    validationStatus: status,
    sysproVerified: Boolean(raw.sysproVerified),
    validatedBy: raw.validatedBy ? String(raw.validatedBy).trim() : undefined,
    validatedAt: raw.validatedAt ? String(raw.validatedAt) : undefined,
    lastLoginAt: raw.lastLoginAt ? String(raw.lastLoginAt) : undefined,
    sysproSyncedAt: raw.sysproSyncedAt ? String(raw.sysproSyncedAt) : undefined,
    connectionStatus,
    lastGpsSyncAt: raw.lastGpsSyncAt ? String(raw.lastGpsSyncAt) : undefined,
    lastLat: safeNum(raw.lastLat),
    lastLng: safeNum(raw.lastLng),
    lastSpeedKmh: safeNum(raw.lastSpeedKmh),
    batteryLevel: raw.batteryLevel === null ? null : safeNum(raw.batteryLevel),
    batteryCharging:
      typeof raw.batteryCharging === 'boolean'
        ? raw.batteryCharging
        : raw.batteryCharging === null
        ? null
        : undefined,
    batteryOrigin:
      typeof raw.batteryOrigin === 'string' && raw.batteryOrigin.trim()
        ? raw.batteryOrigin.trim().slice(0, 40)
        : raw.batteryOrigin === null
        ? null
        : undefined,
    networkType:
      typeof raw.networkType === 'string' &&
      ['WIFI', 'DATOS_MOVILES', 'ETHERNET', 'SIN_CONEXION', 'DESCONOCIDO'].includes(
        raw.networkType.trim().toUpperCase()
      )
        ? (raw.networkType.trim().toUpperCase() as ManagedUserAccessRecord['networkType'])
        : raw.networkType === null
        ? null
        : undefined,
    networkDetail:
      typeof raw.networkDetail === 'string' && raw.networkDetail.trim()
        ? raw.networkDetail.trim().slice(0, 30)
        : raw.networkDetail === null
        ? null
        : undefined,
    deviceId:
      typeof raw.deviceId === 'string' && raw.deviceId.trim()
        ? raw.deviceId.trim().slice(0, 120)
        : raw.deviceId === null
        ? null
        : undefined,
    deviceType:
      typeof raw.deviceType === 'string' && raw.deviceType.trim()
        ? raw.deviceType.trim().slice(0, 40)
        : raw.deviceType === null
        ? null
        : undefined,
    deviceLabel:
      typeof raw.deviceLabel === 'string' && raw.deviceLabel.trim()
        ? raw.deviceLabel.trim().slice(0, 80)
        : raw.deviceLabel === null
        ? null
        : undefined,
    activeSessionDevice:
      typeof raw.activeSessionDevice === 'string' && raw.activeSessionDevice.trim()
        ? raw.activeSessionDevice.trim().slice(0, 120)
        : raw.activeSessionDevice === null
        ? null
        : undefined,
    activeSessionStartedAt:
      typeof raw.activeSessionStartedAt === 'string' && raw.activeSessionStartedAt.trim()
        ? raw.activeSessionStartedAt.trim().slice(0, 60)
        : raw.activeSessionStartedAt === null
        ? null
        : undefined,
    assignedProfileId,
    permissionOverrides: cleanOverrides,
    notes: raw.notes ? String(raw.notes).trim().slice(0, 300) : undefined,
    createdAt: raw.createdAt ? String(raw.createdAt) : undefined,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

/**
 * Inicio limpio en producción (0 usuarios ficticios quemados en código).
 * El directorio se pobla exclusivamente desde la sincronización real con SYSPRO API
 * y las sesiones reales autenticadas en el sistema.
 */
export function getInitialManagedUsersRegistry(): ManagedUserAccessRecord[] {
  return [];
}

export function loadManagedUsersFromStorage(
  storage?: Pick<Storage, 'getItem'>
): ManagedUserAccessRecord[] {
  const defaults = getInitialManagedUsersRegistry();
  const target = storage ?? getSafeLocalStorage();
  if (!target) return defaults;

  try {
    const raw = target.getItem(MANAGED_USERS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return defaults;
    const cleaned = parsed
      .map(sanitizeManagedUserRecord)
      .filter((r): r is ManagedUserAccessRecord => r !== null);
    return cleaned.length > 0 ? cleaned : defaults;
  } catch {
    return defaults;
  }
}

export function saveManagedUsersToStorage(
  users: ManagedUserAccessRecord[],
  storage?: Pick<Storage, 'setItem'>
): ManagedUserAccessRecord[] {
  const target = storage ?? getSafeLocalStorage();
  if (target) {
    try {
      target.setItem(MANAGED_USERS_STORAGE_KEY, JSON.stringify(users));
    } catch {
      // ignore storage quota errors
    }
  }
  return users;
}

export function findManagedUserByUsername(
  users: ManagedUserAccessRecord[],
  username: string | undefined | null
): ManagedUserAccessRecord | null {
  const key = normalizeUsernameKey(username);
  if (!key) return null;
  return users.find((u) => normalizeUsernameKey(u.usuario) === key) || null;
}

/**
 * Inserta o actualiza un usuario dentro del registro preservando sus overrides y estado
 * de validación existentes si no se sobrescriben explícitamente.
 */
export function upsertManagedUserRecord(
  users: ManagedUserAccessRecord[],
  incoming: Partial<ManagedUserAccessRecord> & { usuario: string }
): ManagedUserAccessRecord[] {
  const key = normalizeUsernameKey(incoming.usuario);
  if (!key) return users;

  const idx = users.findIndex((u) => normalizeUsernameKey(u.usuario) === key);
  if (idx >= 0) {
    const prev = users[idx];
    const merged = sanitizeManagedUserRecord({
      ...prev,
      ...incoming,
      usuario: prev.usuario,
      permissionOverrides:
        incoming.permissionOverrides !== undefined
          ? incoming.permissionOverrides
          : prev.permissionOverrides,
    });
    if (!merged) return users;
    const copy = [...users];
    copy[idx] = merged;
    return copy;
  }

  const created = sanitizeManagedUserRecord({
    ...incoming,
    usuario: incoming.usuario,
    nombreCompleto: incoming.nombreCompleto || incoming.usuario,
    rolSyspro: incoming.rolSyspro || 'VENDEDOR',
    sucursal: incoming.sucursal || incoming.zona || 'Nacional',
    zona: incoming.zona || incoming.sucursal || 'Nacional',
    validationStatus: incoming.validationStatus || 'PENDIENTE',
    sysproVerified: Boolean(incoming.sysproVerified),
    permissionOverrides: incoming.permissionOverrides || {},
  });

  if (!created) return users;
  return [created, ...users];
}

/**
 * Resuelve el perfil efectivo y la matriz de permisos final para cualquier sesión activa,
 * aplicando primero el perfil base (o perfil asignado por Super Admin) y luego los
 * permisos individuales personalizados del usuario.
 */
export function resolveEffectivePermissionsForUser(
  session: Pick<LatinaUserSession, 'usuario' | 'rol'> | null | undefined,
  rolePermissionsConfig: RolePermissionsConfig,
  managedUsers: ManagedUserAccessRecord[]
): EffectiveUserAccessResolution {
  const inferredProfile = inferSystemProfileFromSession(session);
  const record = session ? findManagedUserByUsername(managedUsers, session.usuario) : null;

  const isRootXbriones = normalizeUsernameKey(session?.usuario) === 'xbriones';
  const effectiveProfileId: SystemProfileId =
    !isRootXbriones && record?.assignedProfileId ? record.assignedProfileId : inferredProfile;

  const basePermissions: ProfilePermissionsSet =
    rolePermissionsConfig[effectiveProfileId] ||
    getDefaultPermissionsForProfile(effectiveProfileId);

  const overrides = record?.permissionOverrides || {};
  const mergedPermissions: ProfilePermissionsSet = {
    ...basePermissions,
    ...overrides,
  };

  // Protección anti-bloqueo: XBRIONES siempre conserva administración total
  if (isRootXbriones) {
    mergedPermissions.accesoConexionesTicApi = true;
    mergedPermissions.editorPlataforma = true;
  }

  const overrideCount = countEffectiveOverrides(overrides, basePermissions);
  const validationStatus: UserValidationStatus = isRootXbriones
    ? 'VALIDADO'
    : record?.validationStatus || 'VALIDADO';

  return {
    effectiveProfileId,
    permissions: mergedPermissions,
    validationStatus,
    isBlocked: !isRootXbriones && validationStatus === 'BLOQUEADO',
    hasCustomOverrides: overrideCount > 0,
    overrideCount,
    managedRecord: record,
  };
}

/**
 * Cuenta cuántos permisos individuales difieren realmente del perfil base del usuario.
 */
export function countEffectiveOverrides(
  overrides: Partial<ProfilePermissionsSet> | undefined,
  basePermissions: ProfilePermissionsSet
): number {
  if (!overrides) return 0;
  let count = 0;
  for (const [k, v] of Object.entries(overrides)) {
    if (typeof v === 'boolean' && basePermissions[k as PermissionKey] !== v) {
      count += 1;
    }
  }
  return count;
}

/**
 * Alterna un permiso individual para un usuario específico, guardando únicamente
 * las diferencias respecto a su perfil base para mantener limpia la configuración.
 */
export function toggleUserPermissionOverride(
  currentOverrides: Partial<ProfilePermissionsSet>,
  basePermissions: ProfilePermissionsSet,
  key: PermissionKey,
  explicitValue?: boolean
): Partial<ProfilePermissionsSet> {
  const currentEffective =
    typeof currentOverrides[key] === 'boolean'
      ? Boolean(currentOverrides[key])
      : Boolean(basePermissions[key]);
  const nextVal = typeof explicitValue === 'boolean' ? explicitValue : !currentEffective;

  const nextOverrides: Partial<ProfilePermissionsSet> = { ...currentOverrides };
  if (nextVal === Boolean(basePermissions[key])) {
    delete nextOverrides[key];
  } else {
    nextOverrides[key] = nextVal;
  }
  return nextOverrides;
}

export function getUserBaseProfileId(record: ManagedUserAccessRecord): SystemProfileId {
  if (record.assignedProfileId) return record.assignedProfileId;
  return inferSystemProfileFromSession({
    usuario: record.usuario,
    rol: record.rolSyspro,
  });
}

export function filterManagedUsers(
  users: ManagedUserAccessRecord[],
  filters: {
    search?: string;
    statusFilter?: 'TODOS' | UserValidationStatus;
    profileFilter?: 'TODOS' | SystemProfileId;
  }
): ManagedUserAccessRecord[] {
  const q = (filters.search || '').trim().toLowerCase();
  const statusFilter = filters.statusFilter || 'TODOS';
  const profileFilter = filters.profileFilter || 'TODOS';

  return users.filter((u) => {
    if (statusFilter !== 'TODOS' && u.validationStatus !== statusFilter) {
      return false;
    }
    if (profileFilter !== 'TODOS' && getUserBaseProfileId(u) !== profileFilter) {
      return false;
    }
    if (q) {
      const hay = `${u.usuario} ${u.codigoUsuario || ''} ${u.nombreCompleto} ${u.rolSyspro} ${u.zona || ''} ${u.sucursal} ${u.supervisorAsignado || ''} ${u.jefeVentasAsignado || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function computeUsersAccessStats(
  users: ManagedUserAccessRecord[],
  rolePermissionsConfig: RolePermissionsConfig
): {
  total: number;
  validated: number;
  pending: number;
  blocked: number;
  customized: number;
} {
  let validated = 0;
  let pending = 0;
  let blocked = 0;
  let customized = 0;

  for (const u of users) {
    if (u.validationStatus === 'VALIDADO') validated += 1;
    else if (u.validationStatus === 'BLOQUEADO') blocked += 1;
    else pending += 1;

    const baseProfile = getUserBaseProfileId(u);
    const basePerms =
      rolePermissionsConfig[baseProfile] || getDefaultPermissionsForProfile(baseProfile);
    if (countEffectiveOverrides(u.permissionOverrides, basePerms) > 0) {
      customized += 1;
    }
  }

  return {
    total: users.length,
    validated,
    pending,
    blocked,
    customized,
  };
}

export function getConfigurableUserPermissionGroups() {
  return {
    modulos: PERMISSION_METADATA_LIST.filter((i) => i.group === 'MODULOS'),
    accionesSensibles: PERMISSION_METADATA_LIST.filter((i) => i.group === 'ACCIONES_SENSIBLES'),
    admin: PERMISSION_METADATA_LIST.filter((i) => i.group === 'ADMIN'),
  };
}

export const AVAILABLE_SYSPRO_ROLE_CODES = SYSPRO_CONFIGURED_ROLES.map((r) => r.codigo);
