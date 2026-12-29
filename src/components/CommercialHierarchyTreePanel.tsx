/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Árbol Jerárquico Comercial Real (4 Niveles) alimentado por SYSPRO y Telemetría GPS en vivo:
 * Nivel 4: Super Admin (acceso total nacional)
 * Nivel 3: Jefe de Ventas
 * Nivel 2: Supervisor
 * Nivel 1: Ejecutivos / Cobranza
 */

import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Crown,
  GitBranch,
  MapPin,
  Radio,
  RefreshCw,
  RotateCcw,
  Shield,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  CommercialHierarchyNode,
  LiveLocationDigest,
  buildCommercialHierarchyTree,
} from '../services/commercialHierarchyEngine';
import { ManagedUserAccessRecord } from '../services/userAccessManagementEngine';
import {
  ActiveUserLocationRecord,
  LiveLocationRecord,
  buildLiveFleetByUserMap,
  normalizeFleetUserKey,
  resolveUnifiedFleetTelemetry,
} from '../services/liveLocationService';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { BatteryStatusBadge, DeviceTypeBadge, NetworkStatusBadge } from './DeviceBatteryBadge';

interface CommercialHierarchyTreePanelProps {
  users: ManagedUserAccessRecord[];
  liveLocations: LiveLocationRecord[];
  selectedBranchUsername: string | null;
  onSelectNode: (node: CommercialHierarchyNode | null) => void;
  onOpenUsersDirectory?: () => void;
  canSyncSyspro?: boolean;
}

const LEVEL_STYLES: Record<
  1 | 2 | 3 | 4,
  { badge: string; short: string; iconBg: string }
> = {
  4: {
    badge: 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40',
    short: 'N4',
    iconBg: 'bg-amber-500 text-slate-950',
  },
  3: {
    badge: 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-500/40',
    short: 'N3',
    iconBg: 'bg-indigo-600 text-white',
  },
  2: {
    badge: 'bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-500/40',
    short: 'N2',
    iconBg: 'bg-sky-600 text-white',
  },
  1: {
    badge: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40',
    short: 'N1',
    iconBg: 'bg-emerald-600 text-white',
  },
};

function renderLevelIcon(level: 1 | 2 | 3 | 4) {
  if (level === 4) return <Crown className="w-3 h-3" />;
  if (level === 3) return <Shield className="w-3 h-3" />;
  if (level === 2) return <Users className="w-3 h-3" />;
  return <UserCheck className="w-3 h-3" />;
}

function getStatusVisual(status: CommercialHierarchyNode['connectionStatus']) {
  if (status === 'EN_RUTA') {
    return {
      dot: 'bg-emerald-500',
      label: 'En ruta',
      text: 'text-emerald-700 dark:text-emerald-400',
      pulse: true,
    };
  }
  if (status === 'EN_LINEA') {
    return {
      dot: 'bg-emerald-500',
      label: 'En vivo',
      text: 'text-emerald-700 dark:text-emerald-400',
      pulse: true,
    };
  }
  return {
    dot: 'bg-slate-400',
    label: 'Fuera de línea',
    text: 'text-slate-500 dark:text-slate-400',
    pulse: false,
  };
}

export const CommercialHierarchyTreePanel: React.FC<CommercialHierarchyTreePanelProps> = ({
  users,
  liveLocations,
  selectedBranchUsername,
  onSelectNode,
  onOpenUsersDirectory,
  canSyncSyspro = false,
}) => {
  const { liveFleetByUser, sysproSyncStatus, syncUsersWithSyspro } = useGeoLatinaSystem();
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});

  // Fuente única centralizada `liveFleetByUser` (con respaldo a prop liveLocations)
  const effectiveFleetByUser = useMemo<Record<string, ActiveUserLocationRecord>>(() => {
    if (liveFleetByUser && Object.keys(liveFleetByUser).length > 0) {
      return liveFleetByUser;
    }
    return buildLiveFleetByUserMap(liveLocations || []);
  }, [liveFleetByUser, liveLocations]);

  const liveByUsername = useMemo(() => {
    const map: Record<string, LiveLocationDigest> = {};
    const nowMs = Date.now();
    for (const loc of Object.values(effectiveFleetByUser)) {
      const key = (loc.usuario || '').trim().toLowerCase();
      if (!key) continue;
      const unified = resolveUnifiedFleetTelemetry(loc, nowMs);
      map[key] = {
        usuario: loc.usuario,
        connectionStatus: unified.status,
        lastGpsSyncAt: loc.timestamp,
        lat: loc.lat,
        lng: loc.lng,
        speedKmh: unified.speedKmh,
        batteryLevel: unified.battery ?? undefined,
      };
    }
    return map;
  }, [effectiveFleetByUser]);

  const userByUsername = useMemo(() => {
    const map: Record<string, ManagedUserAccessRecord> = {};
    for (const u of users) {
      const key = normalizeFleetUserKey(u.usuario);
      if (key) map[key] = u;
    }
    return map;
  }, [users]);

  const treeRoots = useMemo(
    () => buildCommercialHierarchyTree(users, liveByUsername),
    [users, liveByUsername]
  );

  const toggleNode = (id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderNode = (node: CommercialHierarchyNode, depth: number) => {
    const hasChildren = node.children.length > 0;
    const isCollapsed = Boolean(collapsedIds[node.id]);
    const normKeyUpper = normalizeFleetUserKey(node.usuario);
    const isSelected =
      Boolean(selectedBranchUsername) &&
      normalizeFleetUserKey(selectedBranchUsername) === normKeyUpper;
    const levelStyle = LEVEL_STYLES[node.level];
    const liveRec = effectiveFleetByUser[normKeyUpper];
    const unified = resolveUnifiedFleetTelemetry(liveRec);
    const statusVisual = getStatusVisual(liveRec ? unified.status : node.connectionStatus);
    const userRec = userByUsername[normKeyUpper];
    const nodeDeviceType = liveRec?.tipoDispositivo ?? userRec?.deviceType ?? null;
    const nodeDeviceLabel = liveRec?.dispositivo ?? userRec?.deviceLabel ?? null;
    const nodeBattery = liveRec ? unified.battery : (userRec?.batteryLevel ?? null);
    const nodeCharging = liveRec ? unified.isCharging : (userRec?.batteryCharging ?? null);
    const nodeNetType = liveRec?.tipoRed ?? userRec?.networkType ?? null;
    const nodeNetDetail = liveRec?.detalleRed ?? userRec?.networkDetail ?? null;
    const hasTelemetry = Boolean(
      liveRec || nodeDeviceType || nodeDeviceLabel || nodeBattery !== null || nodeNetType
    );

    return (
      <div key={node.id} className="space-y-1">
        <div
          data-testid={`hierarchy-node-${node.usuario.toLowerCase()}`}
          style={{ marginLeft: `${Math.min(depth, 3) * 12}px` }}
          className={`rounded-xl border px-2.5 py-2 transition-all ${
            isSelected
              ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 dark:border-amber-500/80 ring-1 ring-amber-400/40'
              : 'bg-slate-50/80 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-start gap-1.5 min-w-0">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleNode(node.id);
                }}
                aria-label={isCollapsed ? `Expandir ${node.nombreCompleto}` : `Colapsar ${node.nombreCompleto}`}
                className="mt-0.5 p-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0 cursor-pointer"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4.5 shrink-0" />
            )}

            <button
              type="button"
              onClick={() => onSelectNode(isSelected ? null : node)}
              className="flex-1 min-w-0 text-left cursor-pointer"
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${levelStyle.iconBg}`}
                  >
                    {renderLevelIcon(node.level)}
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {node.nombreCompleto}
                  </span>
                </div>

                <span
                  className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${levelStyle.badge}`}
                >
                  {levelStyle.short} · {node.roleDisplayLabel}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px]">
                <span className="text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                  <MapPin className="w-2.5 h-2.5 shrink-0" />
                  <span>{node.zona || 'Nacional'}</span>
                  <span className="font-mono text-[9px] text-slate-400">({node.usuario})</span>
                </span>

                <span className={`inline-flex items-center gap-1 font-semibold ${statusVisual.text}`}>
                  <span className="relative flex h-2 w-2">
                    {statusVisual.pulse && (
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    )}
                    <span className={`relative inline-flex rounded-full h-2 w-2 ${statusVisual.dot}`} />
                  </span>
                  <span>{statusVisual.label}</span>
                  {liveRec && (
                    <span className="font-mono text-[9px] text-slate-500 dark:text-slate-400">
                      · {unified.speedKmh} km/h · {unified.reportAgeLabel}
                    </span>
                  )}
                </span>
              </div>

              {hasTelemetry && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <DeviceTypeBadge
                    compact
                    tipoDispositivo={nodeDeviceType}
                    dispositivo={nodeDeviceLabel}
                  />
                  <BatteryStatusBadge
                    compact
                    bateria={nodeBattery}
                    cargando={nodeCharging}
                    tipoDispositivo={nodeDeviceType}
                    dispositivo={nodeDeviceLabel}
                  />
                  <NetworkStatusBadge
                    compact
                    tipoRed={nodeNetType}
                    detalleRed={nodeNetDetail}
                  />
                </div>
              )}

              {hasChildren && (
                <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                  <span>
                    Equipo: <strong className="text-slate-700 dark:text-slate-200">{node.stats.totalDescendants}</strong>
                  </span>
                  <span>•</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    {node.stats.onlineCount} conectados
                  </span>
                  {node.stats.enRutaCount > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        {node.stats.enRutaCount} en ruta
                      </span>
                    </>
                  )}
                </div>
              )}
            </button>
          </div>
        </div>

        {hasChildren && !isCollapsed && (
          <div className="space-y-1">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div data-testid="commercial-hierarchy-tree" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <GitBranch className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
            Jerarquía Comercial (4 Niveles)
          </span>
        </div>
        {selectedBranchUsername && (
          <button
            type="button"
            onClick={() => onSelectNode(null)}
            className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>Ver todo</span>
          </button>
        )}
      </div>

      {treeRoots.length === 0 ? (
        <div
          data-testid="hierarchy-syspro-empty-state"
          className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-4 text-center space-y-2"
        >
          <Radio className="w-5 h-5 text-slate-400 mx-auto" />
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Sin usuarios sincronizados desde SYSPRO
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {sysproSyncStatus?.diagnosticMessage
              ? sysproSyncStatus.diagnosticMessage
              : 'La jerarquía se alimenta exclusivamente con los usuarios reales devueltos por la API de SYSPRO configurada.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              data-testid="hierarchy-retry-syspro-btn"
              disabled={sysproSyncStatus?.loading}
              onClick={() => {
                void syncUsersWithSyspro();
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${sysproSyncStatus?.loading ? 'animate-spin' : ''}`} />
              <span>
                {sysproSyncStatus?.loading
                  ? 'Sincronizando SYSPRO...'
                  : 'Reintentar sincronización con SYSPRO'}
              </span>
            </button>
            {canSyncSyspro && onOpenUsersDirectory && (
              <button
                type="button"
                onClick={onOpenUsersDirectory}
                className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Abrir Usuarios</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          {treeRoots.map((root) => renderNode(root, 0))}
        </div>
      )}
    </div>
  );
};
