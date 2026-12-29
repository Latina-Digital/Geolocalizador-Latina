/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de Hidratación de Identidad y Sesiones Multiusuario — GEOLATINA (Industrial Latina S.A.)
 *
 * Garantiza que CADA usuario registrado en Syspro / LatinaSoft opere con su identidad real,
 * rol exacto, alcance jerárquico y estado de campo aislado (sin colisionar con cuentas demo
 * ni mezclar datos entre vendedores, supervisores, gestores de cobranza, jefes o administradores).
 */

import { AgentRealTimeState, ClientVisit, User, UserRole } from '../types';
import {
  LatinaUserSession,
  SYSPRO_CONFIGURED_ROLES,
  canUserAccessTicConfig,
  getRoleHierarchyLevel,
} from './latinaApiEngine';
import {
  SystemProfileId,
  inferSystemProfileFromSession,
} from './rolePermissionsEngine';
import {
  HierarchyExecutiveOption,
  HierarchySupervisorOption,
} from './commercialIntelligenceEngine';
import { formatEcuadorLocalIso, formatEcuadorTimeHHMM } from '../utils/ecuadorTime';

export interface ResolvedSysproIdentity {
  geoRole: UserRole;
  mappedUserId: string;
  hierarchyLevel: 1 | 2 | 3 | 4;
  profileId: SystemProfileId;
  matchedSupervisorId: string | null;
  isKnownSeedExecutive: boolean;
}

function normalizeText(value: string | undefined | null): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function buildSysproUserSlug(username: string): string {
  const cleaned = normalizeText(username)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'usuario';
}

/**
 * Resuelve si una cadena de zona o nombre de supervisor corresponde a un supervisor
 * real de SYSPRO pasado dinámicamente.
 */
export function matchSupervisorFromHint(
  supervisorOrBranch?: string | null,
  supervisors: HierarchySupervisorOption[] = []
): HierarchySupervisorOption | null {
  const norm = normalizeText(supervisorOrBranch);
  if (!norm || !Array.isArray(supervisors) || supervisors.length === 0) return null;

  for (const sup of supervisors) {
    const supName = normalizeText(sup.name);
    const supZone = normalizeText(sup.zone);
    const supId = normalizeText(sup.id.replace(/^syspro-/, ''));
    if (
      (supName && (norm.includes(supName) || supName.includes(norm))) ||
      (supId && (norm === supId || norm.includes(supId))) ||
      (supZone && (norm.includes(supZone) || supZone.includes(norm)))
    ) {
      return sup;
    }
  }

  return null;
}

/**
 * Determina la identidad mapeada exacta dentro de GEOLATINA para cualquier usuario
 * autenticado desde Syspro (`POST /api/syspro/users`), respetando los 14 roles configurados
 * con IDs 100% dinámicos basados en el usuario real de SYSPRO (cero usuarios quemados).
 */
export function resolveSysproMappedIdentity(params: {
  usuario: string;
  nombreCompleto?: string;
  rol: string;
  supervisor?: string;
  supervisors?: HierarchySupervisorOption[];
}): ResolvedSysproIdentity {
  const cleanUser = (params.usuario || '').trim();
  const normRole = (params.rol || '').trim().toUpperCase();
  const slug = buildSysproUserSlug(cleanUser);

  const isTicAdmin = canUserAccessTicConfig({ usuario: cleanUser, rol: normRole });
  const level = getRoleHierarchyLevel(normRole, cleanUser);
  const profileId = inferSystemProfileFromSession({ usuario: cleanUser, rol: normRole });
  const matchedSup = matchSupervisorFromHint(params.supervisor, params.supervisors);

  // 1. Perfil Cobranza / Cartera (incluye GESTOR(A) DE COBRANZA)
  if (profileId === 'COBRANZA_CARTERA') {
    return {
      geoRole: matchedSup ? 'SUPERVISOR_REGIONAL' : 'DIRECTOR_GENERAL',
      mappedUserId: matchedSup ? matchedSup.id : `syspro-cob-${slug}`,
      hierarchyLevel: level,
      profileId: 'COBRANZA_CARTERA',
      matchedSupervisorId: matchedSup?.id || null,
      isKnownSeedExecutive: false,
    };
  }

  // 2. Super Administrador / ADMIN / XBRIONES (Nivel 4)
  if (isTicAdmin || level === 4) {
    return {
      geoRole: 'DIRECTOR_GENERAL',
      mappedUserId: `syspro-admin-${slug}`,
      hierarchyLevel: 4,
      profileId: 'SUPER_ADMIN',
      matchedSupervisorId: null,
      isKnownSeedExecutive: false,
    };
  }

  // 3. Jefaturas Corporativas / Nacionales (Nivel 3)
  if (level === 3 || profileId === 'JEFE_VENTAS') {
    return {
      geoRole: 'DIRECTOR_GENERAL',
      mappedUserId: `syspro-jefe-${slug}`,
      hierarchyLevel: 3,
      profileId: 'JEFE_VENTAS',
      matchedSupervisorId: matchedSup?.id || null,
      isKnownSeedExecutive: false,
    };
  }

  // 4. Supervisores Regionales / Impulso / Bodega (Nivel 2)
  if (level === 2 || profileId === 'SUPERVISOR_ZONA') {
    const supId = matchedSup?.id || `syspro-${slug}`;
    return {
      geoRole: 'SUPERVISOR_REGIONAL',
      mappedUserId: supId,
      hierarchyLevel: 2,
      profileId: 'SUPERVISOR_ZONA',
      matchedSupervisorId: supId,
      isKnownSeedExecutive: false,
    };
  }

  // 5. Personal Operativo en Campo (Nivel 1: VENDEDOR, IMPULSADOR(A), ASESOR CORPORATIVO, AUXILIAR DE BODEGA)
  const configuredRole = SYSPRO_CONFIGURED_ROLES.find((r) => r.codigo === normRole);
  const isLogistics =
    configuredRole?.mappedGeoLatinaRole === 'TRANSPORTISTA' ||
    normRole.includes('BODEGA') ||
    normRole.includes('TRANSPOR') ||
    normRole.includes('CHOFER') ||
    normRole.includes('LOGIST');
  const geoRole: UserRole = isLogistics ? 'TRANSPORTISTA' : 'EJECUTIVO_VENTAS';

  return {
    geoRole,
    mappedUserId: `syspro-${slug}`,
    hierarchyLevel: 1,
    profileId: 'EJECUTIVO_VENTAS',
    matchedSupervisorId: matchedSup?.id || null,
    isKnownSeedExecutive: false,
  };
}

/**
 * Construye el perfil `User` limpio a partir de cualquier sesión autenticada de Syspro,
 * asegurando que SIEMPRE muestre el nombre, rol y zona reales del usuario conectado.
 */
export function buildUserProfileFromSession(
  session: LatinaUserSession,
  knownUsers: User[]
): User {
  const cleanUser = (session.usuario || 'usuario').trim();
  const displayName = (session.nombreCompleto || cleanUser).trim();
  const mappedId = session.mappedGeoLatinaUserId || `syspro-${buildSysproUserSlug(cleanUser)}`;
  const matchedById = knownUsers.find((u) => u.id === mappedId);
  const isSamePersonAsSeed =
    Boolean(matchedById) &&
    (normalizeText(matchedById?.name) === normalizeText(displayName) ||
      normalizeText(matchedById?.email).startsWith(`${normalizeText(cleanUser)}@`));

  return {
    id: mappedId,
    name: displayName,
    email: `${buildSysproUserSlug(cleanUser)}@industriallatina.com`,
    role: session.mappedGeoLatinaRole || 'EJECUTIVO_VENTAS',
    phone: isSamePersonAsSeed && matchedById?.phone ? matchedById.phone : '+593 99 000 0000',
    zone: session.sucursal || matchedById?.zone || 'Matriz Guayaquil - Parque Industrial Latina',
    avatar: isSamePersonAsSeed && matchedById?.avatar ? matchedById.avatar : '',
  };
}

/**
 * Asegura que cualquier usuario operativo Nivel 1 (Vendedor, Impulsador, Asesor Corporativo,
 * Auxiliar de Bodega) autenticado desde Syspro tenga su propia ficha en `agents` con su
 * identidad real, vehículo/unidad y visitas aisladas (nunca sobrescribiendo a otro vendedor).
 */
export function ensureAgentStateForSession(
  agents: Record<string, AgentRealTimeState>,
  session: LatinaUserSession,
  userProfile: User,
  options?: { startEmptyVisits?: boolean }
): Record<string, AgentRealTimeState> {
  const isFieldOperator =
    userProfile.role === 'EJECUTIVO_VENTAS' || userProfile.role === 'TRANSPORTISTA';
  if (!isFieldOperator) {
    return agents;
  }

  const existing = agents[userProfile.id];
  if (existing) {
    // Actualizar metadatos de identidad sin perder historial GPS ni visitas registradas
    const sameIdentity =
      existing.user.name === userProfile.name &&
      existing.user.zone === userProfile.zone &&
      existing.user.role === userProfile.role;
    if (sameIdentity) {
      return agents;
    }
    return {
      ...agents,
      [userProfile.id]: {
        ...existing,
        user: {
          ...existing.user,
          name: userProfile.name,
          zone: userProfile.zone,
          role: userProfile.role,
          email: userProfile.email,
        },
      },
    };
  }

  // Crear un estado operativo limpio e independiente para el usuario real SYSPRO (sin clonar demo)
  const templateAgent = options?.startEmptyVisits ? undefined : Object.values(agents)[0];

  const nowTs = Date.now();
  const baseLat = templateAgent?.currentLocation?.lat ?? -2.1709;
  const baseLng = templateAgent?.currentLocation?.lng ?? -79.9224;

  const clonedVisits: ClientVisit[] = options?.startEmptyVisits
    ? []
    : (templateAgent?.visits || []).map((v, idx) => ({
        ...v,
        id: `${userProfile.id}-vis-${idx + 1}`,
        status: 'pendiente',
        actualArrivalTime: undefined,
        actualDepartureTime: undefined,
        checkInTimestamp: undefined,
        checkOutTimestamp: undefined,
        durationMinutes: undefined,
        outcome: undefined,
        notes: undefined,
        orderAmount: undefined,
        collectedAmount: undefined,
        receiptNumber: undefined,
        paymentMethod: undefined,
        actividades: undefined,
        venta: undefined,
        cobranza: undefined,
        visita: undefined,
        evidenceUrl: undefined,
        evidenceType: undefined,
        evidenceTimestamp: undefined,
      }));

  const vehicleName =
    userProfile.role === 'TRANSPORTISTA'
      ? `Unidad Logística · ${session.rol}`
      : `Ruta Comercial · ${session.rol}`;

  const freshAgentState: AgentRealTimeState = {
    user: {
      ...userProfile,
      assignedVehicle: vehicleName,
      shiftActive: true,
    },
    currentLocation: {
      lat: baseLat,
      lng: baseLng,
    },
    speed: 0,
    battery: 0,
    gpsSignal: 'excelente',
    lastPing: 'En línea ahora',
    shiftStartTimestamp: nowTs,
    activeShiftStartTime: formatEcuadorTimeHHMM(new Date(nowTs)),
    todayKm: 0,
    currentStatus: 'activo_ruta',
    routeHistory: options?.startEmptyVisits
      ? []
      : [
          {
            lat: baseLat,
            lng: baseLng,
            timestamp: formatEcuadorLocalIso(nowTs),
            speed: 0,
            accuracy: 10,
            address: `${userProfile.zone} — Base Operativa`,
            status: 'stopped',
          },
        ],
    visits: clonedVisits,
    assignedGeofence: templateAgent?.assignedGeofence
      ? { ...templateAgent.assignedGeofence }
      : {
          id: `geo-${userProfile.id}`,
          name: userProfile.zone || 'Zona Comercial Guayaquil',
          center: { lat: baseLat, lng: baseLng },
          radiusKm: 12,
        },
  };

  return {
    ...agents,
    [userProfile.id]: freshAgentState,
  };
}

/**
 * Construye una opción dinámica de ejecutivo para la cascada jerárquica cuando el
 * usuario Nivel 1 autenticado desde Syspro no pertenece a los 4 IDs semilla.
 */
export function buildDynamicExecutiveOptionForSession(
  session: Pick<LatinaUserSession, 'usuario' | 'nombreCompleto' | 'rol' | 'sucursal' | 'mappedGeoLatinaUserId'>,
  fallbackSupervisor: HierarchySupervisorOption
): HierarchyExecutiveOption {
  const matchedSup = matchSupervisorFromHint(session.sucursal) || fallbackSupervisor;
  return {
    id: session.mappedGeoLatinaUserId || `syspro-${buildSysproUserSlug(session.usuario)}`,
    name: session.nombreCompleto || session.usuario,
    roleLabel: session.rol || 'VENDEDOR',
    supervisorId: matchedSup.id,
    zone: session.sucursal || matchedSup.zone,
  };
}

/**
 * Resuelve el módulo principal inicial permitido para un perfil al iniciar sesión o cambiar de usuario.
 */
export function resolveInitialPrimaryModuleForProfile(
  profileId: SystemProfileId
): 'MAPA_GPS' | 'CLIENTES_ANALISIS_12M' | 'COBRANZAS_CARTERA' {
  if (profileId === 'COBRANZA_CARTERA') {
    return 'COBRANZAS_CARTERA';
  }
  return 'MAPA_GPS';
}

/**
 * Valida una URL objetivo opcional para el proxy Syspro en servidor, previniendo SSRF
 * al bloquear hosts loopback, redes privadas e IPs de metadatos y exigir lista blanca.
 */
export function validateSysproUpstreamOrigin(
  candidateUrl: string | undefined | null,
  defaultOrigin: string
): string {
  const cleanDefault = (defaultOrigin || '').trim().replace(/\/+$/, '');
  if (!candidateUrl || typeof candidateUrl !== 'string' || !candidateUrl.trim()) {
    return cleanDefault;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl.trim());
  } catch {
    return cleanDefault;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return cleanDefault;
  }

  const host = parsed.hostname.toLowerCase();
  const isBlockedPrivateOrMeta =
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);

  if (isBlockedPrivateOrMeta) {
    return cleanDefault;
  }

  let defaultHost = '';
  try {
    if (cleanDefault) {
      defaultHost = new URL(cleanDefault).hostname.toLowerCase();
    }
  } catch {
    defaultHost = '';
  }

  const isAllowlisted =
    (Boolean(defaultHost) && host === defaultHost) ||
    host === 'industriallatina.com' ||
    host.endsWith('.industriallatina.com');

  if (!isAllowlisted) {
    return cleanDefault;
  }

  return `${parsed.protocol}//${parsed.host}`;
}
