/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Apartado Independiente Superior Derecho — HUD de Control Vital y Vial en Vivo
 * Reemplaza el bloque "Auditoría & Telemetría en Vivo (Vista 4K)" fuera del mapa,
 * manteniendo el lienzo de Google Maps 100% despejado.
 */

import React, { useMemo, useState, useCallback } from 'react';
import {
  Navigation,
  ChevronDown,
  ChevronUp,
  Users,
  UserCheck,
  Wifi,
  WifiOff,
  Battery,
  BatteryCharging,
  Radio,
  Crosshair,
  Play,
  Square,
  Clock,
  Pause,
  Calendar,
  Activity,
  Settings,
} from 'lucide-react';
import { AgentRealTimeState } from '../types';
import {
  DetailedStreetStepPoint,
  filterAgentsBySupervisorForHud,
} from '../utils/googleMapsRouting';
import {
  LiveTrajectoryNode,
  computeTrajectoryVitalMetrics,
} from '../services/liveTrajectoryTracker';
import {
  normalizeFleetUserKey,
  resolveUnifiedFleetTelemetry,
} from '../services/liveLocationService';
import { HudTelemetryStatsPanel } from './HudTelemetryStatsPanel';
import { formatMinutesToHuman } from '../utils/geoCalculations';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { canUserAccessTicConfig } from '../services/latinaApiEngine';
import { NetworkStatusBadge } from './DeviceBatteryBadge';

export interface MapLiveTelemetrySnapshot {
  trajectoryCheckpoints: LiveTrajectoryNode[];
  trajectoryVitalMetrics: {
    totalDistanceKm: number;
    movingMinutes: number;
    stoppedMinutes: number;
    unregisteredStopsCount: number;
  };
  roadStats: {
    roadDistanceKm: number;
    roadDurationMinutes: number;
    chunkCount?: number;
    detailedSteps: DetailedStreetStepPoint[];
  };
  playbackProgress: {
    isPlaying: boolean;
    currentStepIndex: number;
    totalSteps: number;
    currentStreetName: string;
  };
  hardwareStatus: {
    browserIsOnline: boolean;
    batteryPercent: number | null;
    isCharging: boolean;
    wakeLockActive: boolean;
  };
}

interface LiveVitalControlHudPanelProps {
  selectedAgent: AgentRealTimeState;
  allAgents: AgentRealTimeState[];
  onSelectAgent?: (agentId: string) => void;
  telemetrySnapshot: MapLiveTelemetrySnapshot | null;
  isAutoFollowEnabled: boolean;
  onToggleAutoFollow: () => void;
  isPlayingRoute: boolean;
  onTogglePlaybackRoute: () => void;
  selectedDateFilter: string;
  onChangeDateFilter: (date: string) => void;
  totalFraudAlertsForAgent: number;
}

export const LiveVitalControlHudPanel: React.FC<LiveVitalControlHudPanelProps> = ({
  selectedAgent,
  allAgents,
  onSelectAgent,
  telemetrySnapshot,
  isAutoFollowEnabled,
  onToggleAutoFollow,
  isPlayingRoute,
  onTogglePlaybackRoute,
  selectedDateFilter,
  onChangeDateFilter,
  totalFraudAlertsForAgent,
}) => {
  const {
    user: latinaSession,
    managedUsers,
    liveFleetByUser,
    deviceTelemetrySnapshot,
    openSysConfigModal,
  } = useGeoLatinaSystem();
  const [isHudCollapsed, setIsHudCollapsed] = useState(false);
  const [selectedHudSupervisorId, setSelectedHudSupervisorId] = useState<string>('ALL');

  const browserIsOnline = telemetrySnapshot?.hardwareStatus.browserIsOnline ?? true;
  const wakeLockActive = telemetrySnapshot?.hardwareStatus.wakeLockActive ?? false;

  const resolveAgentUserKey = useCallback(
    (ag: AgentRealTimeState): string => {
      const fromId = normalizeFleetUserKey(ag.user.id);
      if (fromId && liveFleetByUser[fromId]) return fromId;
      const fromEmail = normalizeFleetUserKey((ag.user.email || '').split('@')[0]);
      if (fromEmail && liveFleetByUser[fromEmail]) return fromEmail;
      const nameLower = (ag.user.name || '').trim().toLowerCase();
      const matchedManaged = (managedUsers || []).find(
        (u) =>
          normalizeFleetUserKey(u.usuario) === fromId ||
          normalizeFleetUserKey(u.usuario) === fromEmail ||
          (nameLower && (u.nombreCompleto || '').trim().toLowerCase() === nameLower)
      );
      if (matchedManaged) return normalizeFleetUserKey(matchedManaged.usuario);
      return fromId || fromEmail;
    },
    [liveFleetByUser, managedUsers]
  );

  // Fuente única de estado vital para TODOS los ejecutivos (Mapa, Jerarquía y HUD 100% alineados)
  const resolveUnifiedAgentVital = useCallback(
    (ag: AgentRealTimeState) => {
      const uKey = resolveAgentUserKey(ag);
      const liveRec = uKey ? liveFleetByUser[uKey] : undefined;
      const managedMatch = uKey
        ? (managedUsers || []).find((u) => normalizeFleetUserKey(u.usuario) === uKey)
        : undefined;
      const unified = resolveUnifiedFleetTelemetry(liveRec);

      const isSelfLoggedUser =
        Boolean(latinaSession?.usuario) &&
        normalizeFleetUserKey(latinaSession?.usuario) === uKey;

      const batteryPercent =
        liveRec
          ? unified.battery
          : isSelfLoggedUser && deviceTelemetrySnapshot.bateria !== null
          ? deviceTelemetrySnapshot.bateria
          : managedMatch?.batteryLevel ?? null;
      const isCharging =
        liveRec
          ? Boolean(unified.isCharging)
          : isSelfLoggedUser
          ? Boolean(deviceTelemetrySnapshot.cargando)
          : Boolean(managedMatch?.batteryCharging);

      const deviceHint = `${
        liveRec?.tipoDispositivo || managedMatch?.deviceType || (isSelfLoggedUser ? deviceTelemetrySnapshot.tipoDispositivo : '')
      } ${
        liveRec?.dispositivo || managedMatch?.deviceLabel || (isSelfLoggedUser ? deviceTelemetrySnapshot.dispositivo : '')
      }`.toLowerCase();
      const isIosDevice = /iphone|ipad|ipod|ios|safari/.test(deviceHint);
      const batteryLabel =
        batteryPercent !== null
          ? `${batteryPercent}%${isCharging ? ' ⚡' : ''}`
          : isIosDevice
          ? 'N/D (iOS)'
          : 'N/D';

      const batterySeverity: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN' =
        batteryPercent === null
          ? 'UNKNOWN'
          : batteryPercent >= 50
          ? 'HIGH'
          : batteryPercent >= 20
          ? 'MEDIUM'
          : 'LOW';

      const isOnline = Boolean(browserIsOnline) && unified.isLive;
      const statusLabel = isOnline ? unified.statusLabel : 'Fuera de línea';
      const activityBadge = isOnline ? unified.statusLabel : 'Sin reporte activo';
      const reportAgeLabel = liveRec ? unified.reportAgeLabel : 'Sin reporte GPS';

      const networkType = liveRec
        ? unified.networkType
        : isSelfLoggedUser
        ? deviceTelemetrySnapshot.tipoRed
        : managedMatch?.networkType ?? 'DESCONOCIDO';
      const networkDetail = liveRec
        ? unified.networkDetail
        : isSelfLoggedUser
        ? deviceTelemetrySnapshot.detalleRed
        : managedMatch?.networkDetail ?? null;

      return {
        userKey: uKey,
        batteryPercent,
        batteryLabel,
        isCharging,
        batterySeverity,
        networkType,
        networkDetail,
        isOnline,
        statusLabel,
        activityBadge,
        reportAgeLabel,
        speedKmh: unified.speedKmh,
        secondsAgo: unified.secondsAgo,
      };
    },
    [
      resolveAgentUserKey,
      liveFleetByUser,
      managedUsers,
      latinaSession?.usuario,
      deviceTelemetrySnapshot,
      browserIsOnline,
    ]
  );

  // Listado de Supervisores reales desde SYSPRO y Ejecutivos asignados a cada Supervisor
  const hudSupervisorsList = useMemo(() => {
    const supervisors = (managedUsers || []).filter(
      (u) => u.assignedProfileId === 'SUPERVISOR_ZONA' || u.hierarchyLevel === 2
    );
    return supervisors.map((sup) => {
      const supKey = normalizeFleetUserKey(sup.usuario);
      const supName = (sup.nombreCompleto || sup.usuario).trim().toLowerCase();
      const assignedAgents = allAgents.filter((ag) => {
        const supRef = normalizeFleetUserKey(ag.user.supervisorId);
        const supRefRaw = (ag.user.supervisorId || '').trim().toLowerCase();
        return (supKey && supRef === supKey) || (supName && supRefRaw === supName);
      });
      const onlineCount = assignedAgents.filter(
        (ag) => resolveUnifiedAgentVital(ag).isOnline
      ).length;
      return {
        supervisor: {
          id: `syspro-${sup.usuario.trim().toLowerCase()}`,
          name: sup.nombreCompleto || sup.usuario,
          zone: sup.zona || sup.sucursal || 'Nacional',
          role: 'SUPERVISOR_REGIONAL' as const,
        },
        totalExecutives: assignedAgents.length,
        onlineExecutives: onlineCount,
      };
    });
  }, [managedUsers, allAgents, resolveUnifiedAgentVital]);

  // Ejecutivos filtrados abajo según el Supervisor activo en el HUD (usuarios en vivo primero)
  const hudFilteredAgents = useMemo(() => {
    const baseList =
      allAgents.length > 0
        ? selectedHudSupervisorId === 'ALL'
          ? allAgents
          : allAgents.filter((ag) => {
              const targetSup = normalizeFleetUserKey(selectedHudSupervisorId);
              return (
                normalizeFleetUserKey(ag.user.supervisorId) === targetSup ||
                ag.user.supervisorId === selectedHudSupervisorId
              );
            })
        : [selectedAgent];
    const nonEmpty = baseList.length > 0 ? [...baseList] : [selectedAgent];
    nonEmpty.sort((a, b) => {
      const va = resolveUnifiedAgentVital(a);
      const vb = resolveUnifiedAgentVital(b);
      if (va.isOnline !== vb.isOnline) return va.isOnline ? -1 : 1;
      if (va.secondsAgo !== vb.secondsAgo) return va.secondsAgo - vb.secondsAgo;
      return (a.user.name || '').localeCompare(b.user.name || '', 'es');
    });
    return nonEmpty;
  }, [allAgents, selectedHudSupervisorId, selectedAgent, resolveUnifiedAgentVital]);

  const handleSelectHudSupervisor = useCallback(
    (supervisorId: string) => {
      setSelectedHudSupervisorId(supervisorId);
      if (supervisorId !== 'ALL' && onSelectAgent) {
        const targetSup = normalizeFleetUserKey(supervisorId);
        const matchingAgents = filterAgentsBySupervisorForHud(allAgents, supervisorId).length > 0
          ? filterAgentsBySupervisorForHud(allAgents, supervisorId)
          : allAgents.filter((ag) => normalizeFleetUserKey(ag.user.supervisorId) === targetSup);
        if (
          matchingAgents.length > 0 &&
          !matchingAgents.some((ag) => ag.user.id === selectedAgent.user.id)
        ) {
          onSelectAgent(matchingAgents[0].user.id);
        }
      }
    },
    [allAgents, onSelectAgent, selectedAgent.user.id]
  );

  // Telemetría vital del ejecutivo actualmente seleccionado (desde fuente única liveFleetByUser)
  const activeExecutiveVital = useMemo(
    () => resolveUnifiedAgentVital(selectedAgent),
    [selectedAgent, resolveUnifiedAgentVital]
  );

  const trajectoryCheckpoints = useMemo<LiveTrajectoryNode[]>(() => {
    return telemetrySnapshot?.trajectoryCheckpoints || [];
  }, [telemetrySnapshot?.trajectoryCheckpoints]);

  const trajectoryVitalMetrics = useMemo(() => {
    if (telemetrySnapshot?.trajectoryVitalMetrics) {
      return telemetrySnapshot.trajectoryVitalMetrics;
    }
    const fallback = computeTrajectoryVitalMetrics(trajectoryCheckpoints);
    return {
      ...fallback,
      totalDistanceKm: Math.max(fallback.totalDistanceKm, Number(selectedAgent.todayKm) || 0),
    };
  }, [telemetrySnapshot?.trajectoryVitalMetrics, trajectoryCheckpoints, selectedAgent.todayKm]);

  const roadDurationMinutes =
    telemetrySnapshot?.roadStats.roadDurationMinutes ||
    (trajectoryVitalMetrics.movingMinutes + trajectoryVitalMetrics.stoppedMinutes);

  const completedVisitsCount = selectedAgent.visits.filter((v) => v.status === 'completada').length;
  const playbackProgress = telemetrySnapshot?.playbackProgress;

  return (
    <aside
      data-testid="external-hud-vital-control-panel"
      aria-label="HUD de Control Vital en Vivo"
      className="geo-fluid-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden text-xs flex flex-col justify-start h-full"
    >
      {/* Cabecera Superior del Apartado HUD */}
      <div className="bg-slate-50 dark:bg-slate-800/80 px-3.5 py-2.5 flex items-center justify-between border-b border-slate-200 dark:border-slate-700/80 shrink-0 -mx-[var(--geo-fluid-pad)] -mt-[var(--geo-fluid-pad)] mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex items-center justify-center shrink-0">
            <Navigation className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="truncate">
            <span className="font-bold text-slate-900 dark:text-white block leading-tight">
              HUD de Control Vital en Vivo
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  activeExecutiveVital.isOnline
                    ? 'bg-emerald-500 animate-pulse'
                    : 'bg-slate-400'
                }`}
              />
              <span className="truncate">{selectedAgent.user.name}:</span>
              <strong
                className={
                  activeExecutiveVital.isOnline
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }
              >
                {activeExecutiveVital.statusLabel}
              </strong>
              <span>·</span>
              <span className="font-mono text-amber-700 dark:text-amber-300 font-semibold tabular-nums">
                {activeExecutiveVital.batteryLabel}
              </span>
              <NetworkStatusBadge
                compact
                tipoRed={activeExecutiveVital.networkType}
                detalleRed={activeExecutiveVital.networkDetail}
              />
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsHudCollapsed((prev) => !prev)}
          className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 cursor-pointer shrink-0 transition-colors"
          aria-label="Colapsar o expandir HUD de Control Vital"
        >
          {isHudCollapsed ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronUp className="w-4 h-4" />
          )}
        </button>
      </div>

      {!isHudCollapsed && (
        <div className="space-y-3 overflow-y-auto flex-1 pr-0.5">
          {/* 1. LISTADO DE SUPERVISORES (Nivel Superior del HUD) */}
          <div className="bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="hud-supervisor-select"
                className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-amber-400 flex items-center gap-1"
              >
                <Users className="w-3 h-3 text-amber-500" />
                <span>1. Supervisores</span>
              </label>
              <button
                type="button"
                onClick={() => handleSelectHudSupervisor('ALL')}
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  selectedHudSupervisorId === 'ALL'
                    ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Todos ({allAgents.length})
              </button>
            </div>

            <select
              id="hud-supervisor-select"
              value={selectedHudSupervisorId}
              onChange={(e) => handleSelectHudSupervisor(e.target.value)}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-900 dark:text-white font-semibold focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">
                Todos los Supervisores ({allAgents.length} Ejecutivos)
              </option>
              {hudSupervisorsList.map(({ supervisor, totalExecutives, onlineExecutives }) => (
                <option key={supervisor.id} value={supervisor.id}>
                  {supervisor.name} — {supervisor.zone.split('&')[0].trim()} (
                  {onlineExecutives}/{totalExecutives} En Línea)
                </option>
              ))}
            </select>

            <div className="grid grid-cols-1 gap-1">
              {hudSupervisorsList.map(({ supervisor, totalExecutives, onlineExecutives }) => {
                const isSupSelected = selectedHudSupervisorId === supervisor.id;
                return (
                  <button
                    key={supervisor.id}
                    type="button"
                    onClick={() =>
                      handleSelectHudSupervisor(isSupSelected ? 'ALL' : supervisor.id)
                    }
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      isSupSelected
                        ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-400 dark:border-amber-500/70 text-slate-900 dark:text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          onlineExecutives > 0 ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <span className="font-semibold text-[11px] truncate">
                        {supervisor.name}
                      </span>
                      <span className="text-[10px] text-slate-400 truncate">
                        ({supervisor.zone.split('&')[0].trim()})
                      </span>
                    </div>
                    <span className="shrink-0 text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
                      {onlineExecutives}/{totalExecutives} En Línea
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. LISTADO DE EJECUTIVOS PERTENECIENTES AL SUPERVISOR (con % Batería y En Línea) */}
          <div className="bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="hud-executive-select"
                className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-emerald-400 flex items-center gap-1"
              >
                <UserCheck className="w-3 h-3 text-emerald-500" />
                <span>2. Ejecutivos del Supervisor</span>
              </label>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                {hudFilteredAgents.filter((ag) => resolveUnifiedAgentVital(ag).isOnline).length}/{hudFilteredAgents.length} en vivo
              </span>
            </div>

            {onSelectAgent && (
              <select
                id="hud-executive-select"
                value={selectedAgent.user.id}
                onChange={(e) => onSelectAgent(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-900 dark:text-white font-semibold focus:border-emerald-500 focus:outline-none"
              >
                {hudFilteredAgents.map((ag) => {
                  const vital = resolveUnifiedAgentVital(ag);
                  return (
                    <option key={ag.user.id} value={ag.user.id}>
                      {ag.user.name} — {vital.statusLabel} ({vital.batteryLabel})
                    </option>
                  );
                })}
              </select>
            )}

            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
              {hudFilteredAgents.map((ag) => {
                const isCurrentExec = ag.user.id === selectedAgent.user.id;
                const vital = resolveUnifiedAgentVital(ag);

                const batteryColorClass =
                  vital.batterySeverity === 'HIGH'
                    ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40'
                    : vital.batterySeverity === 'MEDIUM'
                    ? 'text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/40'
                    : vital.batterySeverity === 'LOW'
                    ? 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-500/40 bg-red-50 dark:bg-red-950/40'
                    : 'text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800';

                const batteryBarColor =
                  vital.batterySeverity === 'HIGH'
                    ? 'bg-emerald-500'
                    : vital.batterySeverity === 'MEDIUM'
                    ? 'bg-amber-500'
                    : 'bg-red-500';

                return (
                  <button
                    key={ag.user.id}
                    type="button"
                    onClick={() => onSelectAgent && onSelectAgent(ag.user.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-all cursor-pointer ${
                      isCurrentExec
                        ? 'bg-amber-50/70 dark:bg-amber-500/15 border-amber-400 dark:border-amber-500/80 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            vital.isOnline
                              ? 'bg-emerald-500 animate-pulse'
                              : 'bg-slate-400'
                          }`}
                        />
                        <span className="font-semibold text-slate-900 dark:text-white text-[11px] truncate">
                          {ag.user.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <NetworkStatusBadge
                          compact
                          tipoRed={vital.networkType}
                          detalleRed={vital.networkDetail}
                        />
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-semibold border ${
                            vital.isOnline
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {vital.isOnline ? (
                            <Wifi className="w-2.5 h-2.5 text-emerald-500" />
                          ) : (
                            <WifiOff className="w-2.5 h-2.5 text-slate-400" />
                          )}
                          <span>{vital.statusLabel}</span>
                        </span>

                        <div
                          className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md border font-mono text-[10px] font-bold tabular-nums ${batteryColorClass}`}
                          title={`Nivel de batería reportado: ${vital.batteryLabel}`}
                        >
                          {vital.isCharging ? (
                            <BatteryCharging className="w-2.5 h-2.5" />
                          ) : (
                            <Battery className="w-2.5 h-2.5" />
                          )}
                          <span>{vital.batteryLabel}</span>
                          {vital.batteryPercent !== null && (
                            <div className="w-4 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full ${batteryBarColor}`}
                                style={{ width: `${vital.batteryPercent}%` }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 pl-3.5">
                      <span className="truncate">
                        {ag.user.zone} ·{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {vital.isOnline ? `${vital.speedKmh} km/h` : vital.activityBadge}
                        </strong>
                      </span>
                      <span className="font-mono">{vital.reportAgeLabel}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. MODO "SEGUIR USUARIO EN VIVO" & REPRODUCTOR DE RECORRIDO CALLE A CALLE */}
          <div className="bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 flex items-center gap-1.5">
                <Radio className="w-3 h-3 text-emerald-500 animate-pulse" />
                <span>Grabando Trayecto en Vivo</span>
              </span>
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 font-mono text-[10px] text-emerald-700 dark:text-emerald-300 font-bold tabular-nums">
                {trajectoryCheckpoints.length} pts GPS
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={isAutoFollowEnabled}
                onClick={onToggleAutoFollow}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  isAutoFollowEnabled
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs font-bold'
                    : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Auto-Follow</span>
              </button>

              <button
                type="button"
                onClick={onTogglePlaybackRoute}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  isPlayingRoute
                    ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs font-bold'
                    : 'bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/40'
                }`}
              >
                {isPlayingRoute ? (
                  <>
                    <Square className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Detener Ruta</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Reproducir Ruta</span>
                  </>
                )}
              </button>
            </div>

            {isPlayingRoute && playbackProgress && (
              <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/50 space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                    Animando ({playbackProgress.currentStepIndex + 1}/
                    {Math.max(1, playbackProgress.totalSteps)})
                  </span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
                    {Math.round(
                      ((playbackProgress.currentStepIndex + 1) /
                        Math.max(1, playbackProgress.totalSteps)) *
                        100
                    )}
                    %
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        ((playbackProgress.currentStepIndex + 1) /
                          Math.max(1, playbackProgress.totalSteps)) *
                          100
                      )}%`,
                    }}
                  />
                </div>
                <div className="text-[10px] text-slate-600 dark:text-slate-300 truncate">
                  {playbackProgress.currentStreetName || 'Av. Juan Tanca Marengo'}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 text-[10px]">
              <div className="bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-emerald-500" />
                  <span>Movimiento:</span>
                </span>
                <strong className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatMinutesToHuman(trajectoryVitalMetrics.movingMinutes)}
                </strong>
              </div>
              <div className="bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Pause className="w-3 h-3 text-amber-500" />
                  <span>Detenido:</span>
                </span>
                <strong className="font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                  {formatMinutesToHuman(trajectoryVitalMetrics.stoppedMinutes)}
                </strong>
              </div>
            </div>

            <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800">
              <span>
                Filtro GPS: <strong className="text-slate-700 dark:text-slate-200">≥ 8m</strong>
              </span>
              <span>
                WakeLock:{' '}
                <strong className={wakeLockActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-300'}>
                  {wakeLockActive ? 'Activo' : 'Auto'}
                </strong>
              </span>
            </div>
          </div>

          {/* 4. PANEL DE ESTADÍSTICAS DETALLADO EN EL HUD (Recharts) */}
          <HudTelemetryStatsPanel
            nodes={trajectoryCheckpoints}
            movingMinutes={trajectoryVitalMetrics.movingMinutes}
            stoppedMinutes={trajectoryVitalMetrics.stoppedMinutes}
            executiveName={selectedAgent.user.name}
          />

          {/* 5. ESTADO VITAL DEL DISPOSITIVO + FECHA DE OPERACIÓN */}
          <div className="bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                {browserIsOnline ? (
                  <Wifi className="w-3 h-3 text-emerald-500" />
                ) : (
                  <WifiOff className="w-3 h-3 text-red-500" />
                )}
                <span>
                  Red:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {browserIsOnline ? 'En Línea' : 'Sin Red'}
                  </strong>
                </span>
              </span>
              <span className="font-mono text-slate-600 dark:text-slate-300">
                Bat:{' '}
                <strong className="text-amber-600 dark:text-amber-400">{activeExecutiveVital.batteryLabel}</strong> ·{' '}
                GPS:{' '}
                <strong className={activeExecutiveVital.isOnline ? 'text-emerald-600 dark:text-emerald-400 uppercase' : 'text-slate-500 dark:text-slate-400 uppercase'}>
                  {activeExecutiveVital.isOnline ? selectedAgent.gpsSignal : 'SIN SEÑAL'}
                </strong>
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="hud-operation-date"
                className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0"
              >
                <Calendar className="w-3 h-3 text-sky-500" />
                <span>Fecha:</span>
              </label>
              <input
                id="hud-operation-date"
                type="date"
                value={selectedDateFilter}
                onChange={(e) => onChangeDateFilter(e.target.value)}
                className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-900 dark:text-white font-mono"
              />
            </div>
          </div>

          {/* Resumen de Ruta en Vivo */}
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
            <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Km Reales en Vía</span>
              <strong className="text-amber-600 dark:text-amber-400 font-mono text-sm tabular-nums">
                {trajectoryVitalMetrics.totalDistanceKm} km
              </strong>
            </div>
            <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Visitas</span>
              <strong className="text-emerald-600 dark:text-emerald-400 font-mono text-sm tabular-nums">
                {completedVisitsCount} / {selectedAgent.visits.length}
              </strong>
            </div>
            <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Tiempo Ruta</span>
              <strong className="text-sky-600 dark:text-sky-400 font-mono text-sm tabular-nums">
                {formatMinutesToHuman(roadDurationMinutes)}
              </strong>
            </div>
            <div className="bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Alertas GPS</span>
              <strong
                className={`font-mono text-sm tabular-nums ${
                  totalFraudAlertsForAgent > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {totalFraudAlertsForAgent} activas
              </strong>
            </div>
          </div>

          {/* Pie informativo del trazado */}
          <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Activity className="w-3 h-3 text-emerald-500" />
              <span>Trazado vial calle a calle</span>
            </span>
          </div>
        </div>
      )}
    </aside>
  );
};
