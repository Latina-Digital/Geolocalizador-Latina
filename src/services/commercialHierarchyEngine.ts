/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de Jerarquía Comercial Real (4 Niveles) y Normalizador de Directorio SYSPRO.
 * Nivel 4: Super Admin (acceso total nacional)
 * Nivel 3: Jefe de Ventas
 * Nivel 2: Supervisor
 * Nivel 1: Ejecutivos / Cobranza
 */

import { SystemProfileId } from './rolePermissionsEngine';
import { ManagedUserAccessRecord, UserConnectionStatus } from './userAccessManagementEngine';

export type HierarchyLevelNumber = 1 | 2 | 3 | 4;

export interface CommercialHierarchyNode {
  id: string;
  usuario: string;
  nombreCompleto: string;
  rolSyspro: string;
  roleDisplayLabel: string;
  profileId: SystemProfileId;
  level: HierarchyLevelNumber;
  zona: string;
  supervisorAsignado: string;
  jefeVentasAsignado: string;
  connectionStatus: UserConnectionStatus;
  lastGpsSyncAt?: string;
  lastLat?: number;
  lastLng?: number;
  lastSpeedKmh?: number;
  batteryLevel?: number | null;
  validationStatus: ManagedUserAccessRecord['validationStatus'];
  children: CommercialHierarchyNode[];
  stats: {
    totalDescendants: number;
    onlineCount: number;
    enRutaCount: number;
  };
}

export interface RawSysproDirectoryEntry {
  [key: string]: unknown;
}

export interface NormalizedSysproUserRecord {
  usuario: string;
  codigoUsuario: string;
  nombreCompleto: string;
  rolSyspro: string;
  profileId: SystemProfileId;
  hierarchyLevel: HierarchyLevelNumber;
  zona: string;
  sucursal: string;
  supervisorAsignado: string;
  jefeVentasAsignado: string;
  activo: boolean;
}

function readFirstNonEmptyString(
  obj: Record<string, unknown>,
  keys: string[],
  fallback: string = ''
): string {
  for (const key of keys) {
    const direct = obj[key];
    if (typeof direct === 'string' && direct.trim()) return direct.trim();
    if (typeof direct === 'number' && Number.isFinite(direct)) return String(direct);
    const foundKey = Object.keys(obj).find((k) => k.toLowerCase() === key.toLowerCase());
    if (foundKey) {
      const val = obj[foundKey];
      if (typeof val === 'string' && val.trim()) return val.trim();
      if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    }
  }
  return fallback;
}

export function resolveHierarchyLevelAndProfile(
  rawRole: string,
  usuario?: string
): {
  level: HierarchyLevelNumber;
  profileId: SystemProfileId;
  roleDisplayLabel: string;
} {
  const cleanUser = (usuario || '').trim().toUpperCase();
  if (cleanUser === 'XBRIONES') {
    return {
      level: 4,
      profileId: 'SUPER_ADMIN',
      roleDisplayLabel: 'Super Admin',
    };
  }

  const norm = (rawRole || '').trim().toUpperCase();

  if (
    norm === 'SUPER_ADMIN' ||
    norm === 'ADMIN' ||
    norm === 'ADMINISTRADOR' ||
    norm.includes('SUPER ADMIN') ||
    norm.includes('SISTEMA')
  ) {
    return {
      level: 4,
      profileId: 'SUPER_ADMIN',
      roleDisplayLabel: 'Super Admin',
    };
  }

  if (
    norm === 'JEFE_VENTAS' ||
    norm.includes('JEFE') ||
    norm.includes('GERENTE') ||
    norm.includes('GERENCIA') ||
    norm.includes('DIRECTOR')
  ) {
    return {
      level: 3,
      profileId: 'JEFE_VENTAS',
      roleDisplayLabel: 'Jefe de Ventas',
    };
  }

  if (norm === 'SUPERVISOR_ZONA' || norm.includes('SUPERVISOR')) {
    return {
      level: 2,
      profileId: 'SUPERVISOR_ZONA',
      roleDisplayLabel: 'Supervisor',
    };
  }

  if (norm === 'COBRANZA_CARTERA' || norm.includes('COBRAN') || norm.includes('CARTERA')) {
    return {
      level: 1,
      profileId: 'COBRANZA_CARTERA',
      roleDisplayLabel: 'Cobranza',
    };
  }

  return {
    level: 1,
    profileId: 'EJECUTIVO_VENTAS',
    roleDisplayLabel: 'Ejecutivo',
  };
}

/**
 * Extrae y normaliza un arreglo de usuarios desde cualquier respuesta JSON de SYSPRO API.
 */
export function parseSysproUsersPayload(rawPayload: unknown): NormalizedSysproUserRecord[] {
  let candidates: unknown[] = [];

  if (Array.isArray(rawPayload)) {
    candidates = rawPayload;
  } else if (rawPayload && typeof rawPayload === 'object') {
    const obj = rawPayload as Record<string, unknown>;
    const arrayKeys = ['users', 'usuarios', 'data', 'items', 'result', 'resultado', 'records', 'lista'];
    for (const k of arrayKeys) {
      if (Array.isArray(obj[k])) {
        candidates = obj[k] as unknown[];
        break;
      }
      const ciKey = Object.keys(obj).find((ok) => ok.toLowerCase() === k.toLowerCase());
      if (ciKey && Array.isArray(obj[ciKey])) {
        candidates = obj[ciKey] as unknown[];
        break;
      }
    }
    if (candidates.length === 0 && (obj.user || obj.usuario || obj.CodUsuario || obj.codigo)) {
      candidates = [obj];
    }
  }

  const seen = new Set<string>();
  const normalized: NormalizedSysproUserRecord[] = [];

  for (const item of candidates) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;

    const usuario = readFirstNonEmptyString(rec, [
      'usuario',
      'user',
      'username',
      'codUsuario',
      'codigoUsuario',
      'login',
      'codigo',
    ]);
    if (!usuario) continue;

    const dedupKey = usuario.toLowerCase();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const codigoUsuario =
      readFirstNonEmptyString(rec, ['codigoUsuario', 'codUsuario', 'codigo', 'id', 'userCode']) ||
      usuario.toUpperCase();

    const nombreCompleto =
      readFirstNonEmptyString(rec, [
        'nombreCompleto',
        'nombreUsuario',
        'nombre',
        'nombres',
        'fullName',
        'name',
      ]) || usuario;

    const rolSyspro =
      readFirstNonEmptyString(rec, ['rolSyspro', 'rol', 'perfil', 'cargo', 'role', 'puesto']) ||
      'VENDEDOR';

    const zona =
      readFirstNonEmptyString(rec, [
        'zona',
        'zone',
        'sucursal',
        'nombreSucursal',
        'region',
        'ciudad',
        'planta',
      ]) || 'Nacional';

    const supervisorAsignado = readFirstNonEmptyString(rec, [
      'supervisorAsignado',
      'supervisor',
      'nombreSupervisor',
      'codSupervisor',
      'jefeInmediato',
    ]);

    const jefeVentasAsignado = readFirstNonEmptyString(rec, [
      'jefeVentasAsignado',
      'jefeVentas',
      'jefe',
      'jefeComercial',
      'gerente',
    ]);

    const rawActive = rec.activo ?? rec.active ?? rec.estado ?? true;
    const activo =
      typeof rawActive === 'boolean'
        ? rawActive
        : typeof rawActive === 'number'
        ? rawActive !== 0
        : !['0', 'false', 'inactivo', 'bloqueado', 'n'].includes(
            String(rawActive).trim().toLowerCase()
          );

    const { level, profileId } = resolveHierarchyLevelAndProfile(rolSyspro, usuario);

    normalized.push({
      usuario,
      codigoUsuario,
      nombreCompleto,
      rolSyspro,
      profileId,
      hierarchyLevel: level,
      zona,
      sucursal: zona,
      supervisorAsignado,
      jefeVentasAsignado,
      activo,
    });
  }

  return normalized;
}

function matchIdentity(candidate: string | undefined, targetNode: CommercialHierarchyNode): boolean {
  const clean = String(candidate ?? '').trim().toLowerCase();
  if (!clean) return false;
  const targetUser = String(targetNode?.usuario ?? '').trim().toLowerCase();
  const targetName = String(targetNode?.nombreCompleto ?? '').trim().toLowerCase();
  if (!targetUser && !targetName) return false;
  return (
    clean === targetUser ||
    clean === targetName ||
    (clean.length >= 4 && targetName.includes(clean)) ||
    (targetUser.length >= 3 && clean.includes(targetUser))
  );
}

function computeTreeStats(
  node: CommercialHierarchyNode,
  visited: Set<string> = new Set()
): CommercialHierarchyNode['stats'] {
  const nodeKey = String(node?.id || node?.usuario || '').trim().toLowerCase();
  if (!node || (nodeKey && visited.has(nodeKey))) {
    return { totalDescendants: 0, onlineCount: 0, enRutaCount: 0 };
  }
  if (nodeKey) visited.add(nodeKey);

  let totalDescendants = 0;
  let onlineCount = 0;
  let enRutaCount = 0;

  const safeChildren = Array.isArray(node.children) ? node.children : [];
  for (const child of safeChildren) {
    if (!child) continue;
    const childKey = String(child.id || child.usuario || '').trim().toLowerCase();
    if (childKey && visited.has(childKey)) continue;
    const childStats = computeTreeStats(child, visited);
    totalDescendants += 1 + childStats.totalDescendants;
    onlineCount +=
      (child.connectionStatus === 'EN_LINEA' || child.connectionStatus === 'EN_RUTA' ? 1 : 0) +
      childStats.onlineCount;
    enRutaCount += (child.connectionStatus === 'EN_RUTA' ? 1 : 0) + childStats.enRutaCount;
  }

  node.stats = {
    totalDescendants,
    onlineCount,
    enRutaCount,
  };
  return node.stats;
}

export interface LiveLocationDigest {
  usuario: string;
  connectionStatus: UserConnectionStatus;
  lastGpsSyncAt?: string;
  lat?: number;
  lng?: number;
  speedKmh?: number;
  batteryLevel?: number;
}

/**
 * Construye el árbol jerárquico real de 4 niveles:
 * Nivel 4 (Super Admin) -> Nivel 3 (Jefe de Ventas) -> Nivel 2 (Supervisor) -> Nivel 1 (Ejecutivos / Cobranza)
 */
export function buildCommercialHierarchyTree(
  users: ManagedUserAccessRecord[],
  liveByUsername: Record<string, LiveLocationDigest> = {}
): CommercialHierarchyNode[] {
  const safeUsers = Array.isArray(users)
    ? users.filter(
        (u): u is ManagedUserAccessRecord =>
          Boolean(u && typeof u === 'object' && typeof u.usuario === 'string' && u.usuario.trim().length > 0)
      )
    : [];
  if (safeUsers.length === 0) return [];
  const safeLiveMap = liveByUsername && typeof liveByUsername === 'object' ? liveByUsername : {};

  const seenNodeIds = new Set<string>();
  const nodes: CommercialHierarchyNode[] = [];
  for (const u of safeUsers) {
    const cleanUsername = u.usuario.trim();
    const lowerUser = cleanUsername.toLowerCase();
    const nodeId = `hier-${lowerUser}`;
    if (seenNodeIds.has(nodeId)) continue;
    seenNodeIds.add(nodeId);

    const effectiveRole = u.assignedProfileId || u.rolSyspro || 'VENDEDOR';
    const resolved = resolveHierarchyLevelAndProfile(effectiveRole, cleanUsername);
    const live = safeLiveMap[lowerUser];
    const connectionStatus: UserConnectionStatus =
      live?.connectionStatus || u.connectionStatus || 'FUERA_DE_LINEA';

    nodes.push({
      id: nodeId,
      usuario: cleanUsername,
      nombreCompleto: (typeof u.nombreCompleto === 'string' && u.nombreCompleto.trim()) || cleanUsername,
      rolSyspro: (typeof u.rolSyspro === 'string' && u.rolSyspro.trim()) || resolved.roleDisplayLabel,
      roleDisplayLabel: resolved.roleDisplayLabel,
      profileId: resolved.profileId,
      level: u.hierarchyLevel || resolved.level,
      zona: (typeof u.zona === 'string' && u.zona.trim()) || (typeof u.sucursal === 'string' && u.sucursal.trim()) || 'Nacional',
      supervisorAsignado: typeof u.supervisorAsignado === 'string' ? u.supervisorAsignado.trim() : '',
      jefeVentasAsignado: typeof u.jefeVentasAsignado === 'string' ? u.jefeVentasAsignado.trim() : '',
      connectionStatus,
      lastGpsSyncAt: live?.lastGpsSyncAt || u.lastGpsSyncAt,
      lastLat: live?.lat ?? u.lastLat,
      lastLng: live?.lng ?? u.lastLng,
      lastSpeedKmh: live?.speedKmh ?? u.lastSpeedKmh,
      batteryLevel: live?.batteryLevel ?? u.batteryLevel ?? null,
      validationStatus: u.validationStatus || 'PENDIENTE',
      children: [],
      stats: { totalDescendants: 0, onlineCount: 0, enRutaCount: 0 },
    });
  }

  const level4 = nodes.filter((n) => n.level === 4);
  const level3 = nodes.filter((n) => n.level === 3);
  const level2 = nodes.filter((n) => n.level === 2);
  const level1 = nodes.filter((n) => n.level === 1);

  const attachedIds = new Set<string>();

  // 1. Adjuntar Nivel 1 (Ejecutivos / Cobranza) -> Nivel 2 (Supervisor) -> Nivel 3 (Jefe) -> Nivel 4 (Super Admin)
  for (const exec of level1) {
    const parentSup =
      level2.find((sup) => matchIdentity(exec.supervisorAsignado, sup)) ||
      level2.find(
        (sup) =>
          exec.zona &&
          sup.zona &&
          exec.zona !== 'Nacional' &&
          sup.zona.toLowerCase() === exec.zona.toLowerCase()
      );
    if (parentSup) {
      parentSup.children.push(exec);
      attachedIds.add(exec.id);
      continue;
    }

    const parentJefe =
      level3.find((jefe) => matchIdentity(exec.jefeVentasAsignado || exec.supervisorAsignado, jefe)) ||
      level3.find(
        (jefe) =>
          exec.zona &&
          jefe.zona &&
          exec.zona !== 'Nacional' &&
          jefe.zona.toLowerCase() === exec.zona.toLowerCase()
      );
    if (parentJefe) {
      parentJefe.children.push(exec);
      attachedIds.add(exec.id);
      continue;
    }

    if (level4.length > 0) {
      level4[0].children.push(exec);
      attachedIds.add(exec.id);
    }
  }

  // 2. Adjuntar Nivel 2 (Supervisores) -> Nivel 3 (Jefe de Ventas) -> Nivel 4 (Super Admin)
  for (const sup of level2) {
    const parentJefe =
      level3.find((jefe) => matchIdentity(sup.jefeVentasAsignado || sup.supervisorAsignado, jefe)) ||
      level3.find(
        (jefe) =>
          sup.zona &&
          jefe.zona &&
          sup.zona !== 'Nacional' &&
          jefe.zona.toLowerCase() === sup.zona.toLowerCase()
      ) ||
      (level3.length === 1 ? level3[0] : undefined);

    if (parentJefe) {
      parentJefe.children.push(sup);
      attachedIds.add(sup.id);
      continue;
    }

    if (level4.length > 0) {
      level4[0].children.push(sup);
      attachedIds.add(sup.id);
    }
  }

  // 3. Adjuntar Nivel 3 (Jefes de Ventas) -> Nivel 4 (Super Admin)
  for (const jefe of level3) {
    if (level4.length > 0) {
      level4[0].children.push(jefe);
      attachedIds.add(jefe.id);
    }
  }

  // Ordenar hijos alfabéticamente por nivel descendente y luego nombre (con protección anti-ciclos)
  const sortRecursive = (arr: CommercialHierarchyNode[], visited: Set<string> = new Set()) => {
    if (!Array.isArray(arr)) return;
    arr.sort((a, b) => {
      if (b.level !== a.level) return b.level - a.level;
      return String(a.nombreCompleto || '').localeCompare(String(b.nombreCompleto || ''), 'es');
    });
    arr.forEach((n) => {
      const key = String(n?.id || n?.usuario || '').toLowerCase();
      if (!n || (key && visited.has(key))) return;
      if (key) visited.add(key);
      sortRecursive(n.children, visited);
    });
  };

  const roots = nodes.filter((n) => !attachedIds.has(n.id));
  sortRecursive(roots, new Set());
  roots.forEach((root) => computeTreeStats(root, new Set()));
  return roots;
}

/**
 * Recolecta todos los usernames (en minúsculas) dentro de un subárbol seleccionado.
 * Protegido contra ciclos circulares mediante Set de nodos visitados.
 */
export function collectDescendantUsernames(
  node: CommercialHierarchyNode,
  visited: Set<string> = new Set()
): string[] {
  if (!node || typeof node.usuario !== 'string') return [];
  const key = node.usuario.trim().toLowerCase();
  if (!key || visited.has(key)) return [];
  visited.add(key);

  const result = [key];
  const children = Array.isArray(node.children) ? node.children : [];
  for (const child of children) {
    result.push(...collectDescendantUsernames(child, visited));
  }
  return result;
}

/**
 * Busca un nodo por usuario dentro del árbol jerárquico con protección anti-ciclos.
 */
export function findHierarchyNodeByUsername(
  roots: CommercialHierarchyNode[],
  usuario: string,
  visited: Set<string> = new Set()
): CommercialHierarchyNode | null {
  const target = String(usuario ?? '').trim().toLowerCase();
  if (!target || !Array.isArray(roots)) return null;

  for (const root of roots) {
    if (!root || typeof root.usuario !== 'string') continue;
    const key = root.usuario.trim().toLowerCase();
    if (!key || visited.has(key)) continue;
    visited.add(key);

    if (key === target) return root;
    const found = findHierarchyNodeByUsername(root.children, target, visited);
    if (found) return found;
  }
  return null;
}

/**
 * Dado un usuario seleccionado (Jefe de Ventas, Supervisor o Ejecutivo), devuelve el conjunto
 * de usernames visibles bajo esa rama. Si viewer es XBRIONES / Super Admin y selection es 'ALL',
 * devuelve null (indicando visibilidad global sin restricción).
 */
export function resolveVisibleUsernamesForHierarchyScope(params: {
  roots: CommercialHierarchyNode[];
  viewerUsername?: string;
  viewerLevel: HierarchyLevelNumber;
  selectedJefeUsername?: string;
  selectedSupervisorUsername?: string;
  selectedExecutiveUsername?: string;
}): Set<string> | null {
  const isGlobalSuperAdmin =
    params.viewerLevel === 4 || (params.viewerUsername || '').trim().toUpperCase() === 'XBRIONES';

  if (params.selectedExecutiveUsername && params.selectedExecutiveUsername !== 'ALL') {
    return new Set([params.selectedExecutiveUsername.trim().toLowerCase()]);
  }

  if (params.selectedSupervisorUsername && params.selectedSupervisorUsername !== 'ALL') {
    const supNode = findHierarchyNodeByUsername(params.roots, params.selectedSupervisorUsername);
    if (supNode) return new Set(collectDescendantUsernames(supNode));
    return new Set([params.selectedSupervisorUsername.trim().toLowerCase()]);
  }

  if (params.selectedJefeUsername && params.selectedJefeUsername !== 'ALL') {
    const jefeNode = findHierarchyNodeByUsername(params.roots, params.selectedJefeUsername);
    if (jefeNode) return new Set(collectDescendantUsernames(jefeNode));
    return new Set([params.selectedJefeUsername.trim().toLowerCase()]);
  }

  if (isGlobalSuperAdmin) {
    return null; // Visibilidad global completa
  }

  if (params.viewerUsername) {
    const viewerNode = findHierarchyNodeByUsername(params.roots, params.viewerUsername);
    if (viewerNode) {
      return new Set(collectDescendantUsernames(viewerNode));
    }
    return new Set([params.viewerUsername.trim().toLowerCase()]);
  }

  return null;
}
