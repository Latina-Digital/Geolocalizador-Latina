/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panel de Validación de Usuarios y Accesos Individuales (Exclusivo Super Administrador)
 * GEOLATINA — Industrial Latina S.A.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ShieldCheck,
  Search,
  UserPlus,
  CheckCircle2,
  Clock,
  Ban,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Lock,
  Sparkles,
  AlertCircle,
  KeyRound,
  UserCheck,
  Radio,
  MapPin,
  CloudDownload,
  Users,
  Smartphone,
  LogOut,
} from 'lucide-react';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  PermissionKey,
  ProfilePermissionsSet,
  SYSTEM_PROFILE_DEFINITIONS,
  SystemProfileId,
  getDefaultPermissionsForProfile,
  inferSystemProfileFromSession,
} from '../services/rolePermissionsEngine';
import {
  AVAILABLE_SYSPRO_ROLE_CODES,
  ManagedUserAccessRecord,
  UserConnectionStatus,
  UserValidationStatus,
  computeUsersAccessStats,
  countEffectiveOverrides,
  filterManagedUsers,
  getConfigurableUserPermissionGroups,
  getUserBaseProfileId,
  normalizeUsernameKey,
  toggleUserPermissionOverride,
} from '../services/userAccessManagementEngine';
import { resolveHierarchyLevelAndProfile } from '../services/commercialHierarchyEngine';
import {
  normalizeFleetUserKey,
  resolveUnifiedFleetTelemetry,
} from '../services/liveLocationService';
import {
  formatEcuadorTimeHHMM,
  formatEcuadorTimeHHMMSS,
} from '../utils/ecuadorTime';
import { BatteryStatusBadge, DeviceTypeBadge, NetworkStatusBadge } from './DeviceBatteryBadge';

function getUserInitials(name: string): string {
  const parts = (name || 'U')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getStatusStyles(status: UserValidationStatus) {
  if (status === 'VALIDADO') {
    return {
      label: 'Validado',
      badge:
        'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
      dot: 'bg-emerald-500',
    };
  }
  if (status === 'BLOQUEADO') {
    return {
      label: 'Bloqueado',
      badge:
        'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30',
      dot: 'bg-red-500',
    };
  }
  return {
    label: 'Pendiente',
    badge:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    dot: 'bg-amber-500',
  };
}

function getConnectionBadge(status: UserConnectionStatus | undefined) {
  if (status === 'EN_RUTA') {
    return {
      label: 'En ruta',
      cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
      dot: 'bg-emerald-500 animate-pulse',
    };
  }
  if (status === 'EN_LINEA') {
    return {
      label: 'En línea',
      cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35',
      dot: 'bg-sky-500',
    };
  }
  return {
    label: 'Fuera de línea',
    cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border-slate-200 dark:border-slate-700',
    dot: 'bg-slate-400',
  };
}

export const SuperAdminUserAccessModal: React.FC = () => {
  const {
    isSuperAdmin,
    isSuperAdminXbriones,
    isUserAccessModalOpen,
    closeUserAccessModal,
    managedUsers,
    isManagedUsersLoading,
    sysproSyncStatus,
    syncUsersWithSyspro,
    liveFleetByUser,
    rolePermissionsConfig,
    refreshManagedUsers,
    validateUserForAccess,
    updateManagedUserAccess,
    resetManagedUserOverrides,
    forceReleaseUserDeviceSession,
  } = useGeoLatinaSystem();

  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!isUserAccessModalOpen) return;
    const id = setInterval(() => setNowTickMs(Date.now()), 5000);
    return () => clearInterval(id);
  }, [isUserAccessModalOpen]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | UserValidationStatus | 'CUSTOM'>('TODOS');
  const [profileFilter, setProfileFilter] = useState<'TODOS' | SystemProfileId>('TODOS');
  const [selectedUsername, setSelectedUsername] = useState<string>('');

  // Draft state for selected user
  const [draftStatus, setDraftStatus] = useState<UserValidationStatus>('VALIDADO');
  const [draftAssignedProfile, setDraftAssignedProfile] = useState<SystemProfileId | ''>('');
  const [draftZona, setDraftZona] = useState<string>('');
  const [draftSupervisor, setDraftSupervisor] = useState<string>('');
  const [draftOverrides, setDraftOverrides] = useState<Partial<ProfilePermissionsSet>>({});
  const [draftNotes, setDraftNotes] = useState<string>('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [isReleasingDevice, setIsReleasingDevice] = useState(false);
  const [releaseFeedback, setReleaseFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Add / Validate user form state
  const [showValidateForm, setShowValidateForm] = useState(false);
  const [validateMode, setValidateMode] = useState<'SYSPRO_LIVE' | 'MANUAL'>('SYSPRO_LIVE');
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserFullName, setNewUserFullName] = useState('');
  const [newUserRol, setNewUserRol] = useState('VENDEDOR');
  const [newUserSucursal, setNewUserSucursal] = useState('Matriz Guayaquil - Parque Industrial Latina');
  const [isValidatingNew, setIsValidatingNew] = useState(false);
  const [validateFeedback, setValidateFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(
    null
  );

  const stats = useMemo(
    () => computeUsersAccessStats(managedUsers, rolePermissionsConfig),
    [managedUsers, rolePermissionsConfig]
  );

  const filteredUsers = useMemo(() => {
    const base = filterManagedUsers(managedUsers, {
      search,
      statusFilter: statusFilter === 'CUSTOM' ? 'TODOS' : statusFilter,
      profileFilter,
    });
    if (statusFilter === 'CUSTOM') {
      return base.filter((u) => {
        const bp = getUserBaseProfileId(u);
        const bpPerms = rolePermissionsConfig[bp] || getDefaultPermissionsForProfile(bp);
        return countEffectiveOverrides(u.permissionOverrides, bpPerms) > 0 || Boolean(u.assignedProfileId);
      });
    }
    return base;
  }, [managedUsers, search, statusFilter, profileFilter, rolePermissionsConfig]);

  const selectedUser: ManagedUserAccessRecord | null = useMemo(() => {
    if (!selectedUsername) return filteredUsers[0] || managedUsers[0] || null;
    return (
      managedUsers.find(
        (u) => normalizeUsernameKey(u.usuario) === normalizeUsernameKey(selectedUsername)
      ) ||
      filteredUsers[0] ||
      managedUsers[0] ||
      null
    );
  }, [managedUsers, filteredUsers, selectedUsername]);

  // Sync draft state when switching to a different user or reopening the modal
  useEffect(() => {
    if (!isUserAccessModalOpen || !selectedUser) return;
    setSelectedUsername(selectedUser.usuario);
    setDraftStatus(selectedUser.validationStatus);
    setDraftAssignedProfile(selectedUser.assignedProfileId || '');
    setDraftZona(selectedUser.zona || selectedUser.sucursal || '');
    setDraftSupervisor(selectedUser.supervisorAsignado || '');
    setDraftOverrides({ ...(selectedUser.permissionOverrides || {}) });
    setDraftNotes(selectedUser.notes || '');
    setHasUnsavedChanges(false);
    setSaveFeedback(null);
  }, [isUserAccessModalOpen, selectedUser?.usuario]);

  // Close on Escape
  useEffect(() => {
    if (!isUserAccessModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeUserAccessModal();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isUserAccessModalOpen, closeUserAccessModal]);

  if (!isSuperAdmin || !isUserAccessModalOpen) return null;

  const permissionGroups = getConfigurableUserPermissionGroups();
  const isRootXbrionesSelected =
    selectedUser && normalizeUsernameKey(selectedUser.usuario) === 'xbriones';

  const inferredProfileForSelected: SystemProfileId = selectedUser
    ? inferSystemProfileFromSession({
        usuario: selectedUser.usuario,
        rol: selectedUser.rolSyspro,
      })
    : 'EJECUTIVO_VENTAS';

  const effectiveBaseProfileId: SystemProfileId =
    !isRootXbrionesSelected && draftAssignedProfile
      ? draftAssignedProfile
      : inferredProfileForSelected;

  const basePermissionsForSelected: ProfilePermissionsSet =
    rolePermissionsConfig[effectiveBaseProfileId] ||
    getDefaultPermissionsForProfile(effectiveBaseProfileId);

  const inferredProfileMeta =
    SYSTEM_PROFILE_DEFINITIONS.find((p) => p.id === inferredProfileForSelected) ||
    SYSTEM_PROFILE_DEFINITIONS[0];

  const activeOverrideCount = countEffectiveOverrides(draftOverrides, basePermissionsForSelected);

  const handleTogglePermission = (key: PermissionKey) => {
    if (!selectedUser) return;
    if (
      isRootXbrionesSelected &&
      (key === 'accesoConexionesTicApi' || key === 'editorPlataforma')
    ) {
      return;
    }
    const next = toggleUserPermissionOverride(draftOverrides, basePermissionsForSelected, key);
    setDraftOverrides(next);
    setHasUnsavedChanges(true);
    setSaveFeedback(null);
  };

  const handleSaveSelectedUser = async () => {
    if (!selectedUser) return;
    setIsSaving(true);
    setSaveFeedback(null);
    const res = await updateManagedUserAccess(selectedUser.usuario, {
      validationStatus: isRootXbrionesSelected ? 'VALIDADO' : draftStatus,
      assignedProfileId: isRootXbrionesSelected
        ? null
        : draftAssignedProfile
        ? draftAssignedProfile
        : null,
      zona: draftZona.trim() || undefined,
      sucursal: draftZona.trim() || undefined,
      supervisorAsignado: draftSupervisor.trim(),
      permissionOverrides: draftOverrides,
      notes: draftNotes,
    });
    setIsSaving(false);
    if (res.ok) {
      setHasUnsavedChanges(false);
      setSaveFeedback({
        type: 'ok',
        text: `Accesos de @${selectedUser.usuario} guardados y activos.`,
      });
    } else {
      setSaveFeedback({
        type: 'error',
        text: res.error || 'No se pudieron guardar los cambios.',
      });
    }
  };

  const handleResetOverrides = async () => {
    if (!selectedUser) return;
    setIsSaving(true);
    setSaveFeedback(null);
    const res = await resetManagedUserOverrides(selectedUser.usuario);
    setIsSaving(false);
    if (res.ok) {
      setDraftAssignedProfile('');
      setDraftOverrides({});
      setHasUnsavedChanges(false);
      setSaveFeedback({
        type: 'ok',
        text: `Permisos de @${selectedUser.usuario} restablecidos a su rol base.`,
      });
    } else {
      setSaveFeedback({
        type: 'error',
        text: res.error || 'No se pudo restablecer la configuración.',
      });
    }
  };

  const handleValidateNewUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidateFeedback(null);
    setIsValidatingNew(true);

    const res = await validateUserForAccess({
      mode: validateMode,
      usuario: newUserUsername,
      password: validateMode === 'SYSPRO_LIVE' ? newUserPassword : undefined,
      nombreCompleto: validateMode === 'MANUAL' ? newUserFullName : undefined,
      rolSyspro: validateMode === 'MANUAL' ? newUserRol : undefined,
      sucursal: validateMode === 'MANUAL' ? newUserSucursal : undefined,
    });

    setIsValidatingNew(false);
    setNewUserPassword('');

    if (res.ok && res.record) {
      setValidateFeedback({
        type: 'ok',
        text: res.message || `Usuario @${res.record.usuario} validado correctamente.`,
      });
      setSelectedUsername(res.record.usuario);
      setDraftStatus(res.record.validationStatus);
      setDraftAssignedProfile(res.record.assignedProfileId || '');
      setDraftOverrides({ ...(res.record.permissionOverrides || {}) });
      setDraftNotes(res.record.notes || '');
      setHasUnsavedChanges(false);
      setNewUserUsername('');
      setNewUserFullName('');
      setStatusFilter('TODOS');
      setProfileFilter('TODOS');
      setSearch('');
    } else {
      setValidateFeedback({
        type: 'error',
        text: res.error || 'No se pudo validar el usuario.',
      });
    }
  };

  const renderPermissionSection = (
    title: string,
    items: ReturnType<typeof getConfigurableUserPermissionGroups>['modulos']
  ) => (
    <div className="space-y-2">
      <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {title}
      </h4>
      <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
        {items.map((item) => {
          const baseVal = Boolean(basePermissionsForSelected[item.key]);
          const hasOverride = typeof draftOverrides[item.key] === 'boolean';
          const effectiveVal = hasOverride ? Boolean(draftOverrides[item.key]) : baseVal;
          const isCustomized = effectiveVal !== baseVal;
          const isLockedRootPerm = Boolean(
            isRootXbrionesSelected &&
              (item.key === 'accesoConexionesTicApi' || item.key === 'editorPlataforma')
          );

          return (
            <div
              key={item.key}
              className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    {item.label}
                  </span>
                  {isCustomized && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                      Personalizado
                    </span>
                  )}
                  {isLockedRootPerm && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                      <Lock className="w-3 h-3" /> Protegido
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  {item.description}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={effectiveVal}
                aria-label={`${item.label} para ${selectedUser?.usuario}`}
                data-testid={`user-perm-toggle-${item.key}`}
                disabled={isLockedRootPerm}
                onClick={() => handleTogglePermission(item.key)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-500/40 disabled:opacity-50 disabled:cursor-not-allowed ${
                  effectiveVal
                    ? 'bg-emerald-500 dark:bg-emerald-500'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    effectiveVal ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      data-testid="superadmin-user-access-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeUserAccessModal();
      }}
    >
      <div className="w-full max-w-6xl h-[100dvh] sm:h-auto sm:max-h-[94vh] bg-slate-50 dark:bg-slate-950 border-0 sm:border border-slate-200 dark:border-slate-800 rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 geo-safe-top bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                Validar Usuarios y Accesos
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Valida cuentas del sistema y define los permisos individuales de cada usuario.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            <button
              type="button"
              data-testid="sync-syspro-users-btn"
              onClick={() => syncUsersWithSyspro()}
              disabled={sysproSyncStatus.loading || isManagedUsersLoading}
              className="min-h-[40px] sm:min-h-0 sm:h-9 px-3 sm:px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
              title="Importar y sincronizar usuarios reales desde la API de SYSPRO"
            >
              <CloudDownload className={`w-4 h-4 ${sysproSyncStatus.loading ? 'animate-bounce' : ''}`} />
              <span className="hidden sm:inline">
                {sysproSyncStatus.loading ? 'Sincronizando SYSPRO...' : 'Sincronizar con SYSPRO'}
              </span>
              <span className="sm:hidden">
                {sysproSyncStatus.loading ? 'Sync...' : 'Sync SYSPRO'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => refreshManagedUsers()}
              disabled={isManagedUsersLoading}
              className="min-h-[40px] sm:min-h-0 sm:h-9 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              title="Recargar estado local y GPS"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isManagedUsersLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              data-testid="close-user-access-modal-btn"
              onClick={closeUserAccessModal}
              aria-label="Cerrar panel de usuarios"
              className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-9 sm:w-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Estado en vivo de sincronización SYSPRO API */}
        <div
          data-testid="syspro-sync-status-banner"
          className={`px-4 sm:px-6 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 ${
            sysproSyncStatus.ok === true
              ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
              : sysproSyncStatus.ok === false
              ? 'bg-amber-50/95 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
              : 'bg-slate-100/80 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Radio
              className={`w-3.5 h-3.5 shrink-0 ${
                sysproSyncStatus.ok === true
                  ? 'text-emerald-500'
                  : sysproSyncStatus.ok === false
                  ? 'text-amber-500'
                  : 'text-slate-400'
              }`}
            />
            <span className="font-semibold truncate">
              {sysproSyncStatus.diagnosticMessage ||
                'Directorio real conectado a SYSPRO API (0 usuarios ficticios). Use "Sincronizar con SYSPRO" para actualizar.'}
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums shrink-0">
            <span>Directorio: {managedUsers.length}</span>
            {sysproSyncStatus.lastSyncedAt && (
              <>
                <span>·</span>
                <span>Importados: {sysproSyncStatus.importedCount}</span>
                <span>·</span>
                <span>
                  Última sync: {formatEcuadorTimeHHMMSS(sysproSyncStatus.lastSyncedAt)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Franja de resumen clickable */}
        <div className="px-4 sm:px-6 py-2.5 sm:py-3 bg-white/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex sm:grid sm:grid-cols-5 gap-2 overflow-x-auto geo-touch-scroll shrink-0">
          {[
            { id: 'TODOS' as const, label: 'Total usuarios', value: stats.total, tone: 'slate' },
            { id: 'VALIDADO' as const, label: 'Validados', value: stats.validated, tone: 'emerald' },
            { id: 'PENDIENTE' as const, label: 'Pendientes', value: stats.pending, tone: 'amber' },
            { id: 'BLOQUEADO' as const, label: 'Bloqueados', value: stats.blocked, tone: 'red' },
            { id: 'CUSTOM' as const, label: 'Personalizados', value: stats.customized, tone: 'indigo' },
          ].map((kpi) => {
            const active = statusFilter === kpi.id;
            return (
              <button
                key={kpi.id}
                type="button"
                data-testid={`user-access-kpi-${kpi.id}`}
                onClick={() => setStatusFilter(kpi.id)}
                className={`min-w-[104px] sm:min-w-0 px-3 py-1.5 sm:py-2 rounded-xl border text-left transition-all cursor-pointer shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500 shadow-xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div
                  className={`text-[11px] font-semibold truncate ${
                    active ? 'text-slate-300 dark:text-slate-900/80' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {kpi.label}
                </div>
                <div
                  className={`text-base sm:text-lg font-extrabold tabular-nums leading-tight mt-0.5 ${
                    active ? 'text-white dark:text-slate-950' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {kpi.value}
                </div>
              </button>
            );
          })}
        </div>

        {/* Contenido principal en 2 paneles */}
        <div className="flex-1 min-h-0 overflow-y-auto geo-touch-scroll-y lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Panel Izquierdo: Directorio + Validar Nuevo Usuario */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 bg-white dark:bg-slate-900/40">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    data-testid="user-access-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por nombre, usuario o rol..."
                    className="w-full min-h-[44px] sm:min-h-0 sm:h-9 pl-9 pr-3 rounded-xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <button
                  type="button"
                  data-testid="open-validate-user-form-btn"
                  onClick={() => {
                    setShowValidateForm((v) => !v);
                    setValidateFeedback(null);
                  }}
                  className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Validar usuario</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Filtrar por perfil operativo"
                  value={profileFilter}
                  onChange={(e) => setProfileFilter(e.target.value as 'TODOS' | SystemProfileId)}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="TODOS">Todos los perfiles operativos</option>
                  {SYSTEM_PROFILE_DEFINITIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.shortLabel} ({p.levelBadge})
                    </option>
                  ))}
                </select>
              </div>

              {/* Formulario inline para validar usuario en Syspro o pre-validar manualmente */}
              {showValidateForm && (
                <form
                  data-testid="validate-user-form"
                  onSubmit={handleValidateNewUserSubmit}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-amber-300/70 dark:border-amber-500/30 space-y-3"
                >
                  <div className="grid grid-cols-2 gap-1 bg-slate-200/70 dark:bg-slate-900 p-1 rounded-lg">
                    <button
                      type="button"
                      data-testid="validate-mode-syspro-btn"
                      onClick={() => {
                        setValidateMode('SYSPRO_LIVE');
                        setValidateFeedback(null);
                      }}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        validateMode === 'SYSPRO_LIVE'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                      <span>Verificar Syspro</span>
                    </button>
                    <button
                      type="button"
                      data-testid="validate-mode-manual-btn"
                      onClick={() => {
                        setValidateMode('MANUAL');
                        setValidateFeedback(null);
                      }}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        validateMode === 'MANUAL'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Pre-validar</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    <input
                      type="text"
                      required
                      data-testid="validate-new-username-input"
                      value={newUserUsername}
                      onChange={(e) => setNewUserUsername(e.target.value)}
                      placeholder="Usuario Syspro (ej. jramirez)"
                      className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />

                    {validateMode === 'SYSPRO_LIVE' ? (
                      <>
                        <input
                          type="password"
                          required
                          data-testid="validate-new-password-input"
                          value={newUserPassword}
                          onChange={(e) => setNewUserPassword(e.target.value)}
                          placeholder="Contraseña Syspro (solo verificación, no se guarda)"
                          className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                        />
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          Verifica la cuenta directo contra el servidor Syspro y carga su nombre y rol oficial.
                        </p>
                      </>
                    ) : (
                      <>
                        <input
                          type="text"
                          required
                          data-testid="validate-new-fullname-input"
                          value={newUserFullName}
                          onChange={(e) => setNewUserFullName(e.target.value)}
                          placeholder="Nombre completo (ej. Juan Ramírez)"
                          className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            data-testid="validate-new-role-select"
                            value={newUserRol}
                            onChange={(e) => setNewUserRol(e.target.value)}
                            className="min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                          >
                            {AVAILABLE_SYSPRO_ROLE_CODES.map((roleCode) => (
                              <option key={roleCode} value={roleCode}>
                                {roleCode}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            data-testid="validate-new-sucursal-input"
                            value={newUserSucursal}
                            onChange={(e) => setNewUserSucursal(e.target.value)}
                            placeholder="Sucursal / Zona"
                            className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {validateFeedback && (
                    <div
                      className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 ${
                        validateFeedback.type === 'ok'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                      }`}
                    >
                      {validateFeedback.type === 'ok' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{validateFeedback.text}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowValidateForm(false)}
                      className="h-8 px-3 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      data-testid="submit-validate-user-btn"
                      disabled={isValidatingNew}
                      className="h-8 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-600 text-white dark:text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isValidatingNew ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{validateMode === 'SYSPRO_LIVE' ? 'Validar en Syspro' : 'Registrar y validar'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Lista / Directorio completo de usuarios SYSPRO con estado GPS en vivo */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2 max-h-[340px] lg:max-h-none">
              {filteredUsers.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-3">
                  <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 mx-auto flex items-center justify-center text-slate-400">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {managedUsers.length === 0
                      ? 'Sin usuarios importados desde SYSPRO aún'
                      : 'No se encontraron usuarios con los filtros seleccionados'}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                    {managedUsers.length === 0
                      ? 'El aplicativo inició limpio en 0 sin usuarios de prueba. Presione "Sincronizar con SYSPRO" o valide un usuario.'
                      : 'Ajuste la búsqueda o los filtros de estado y perfil para ver el directorio.'}
                  </p>
                </div>
              ) : (
                filteredUsers.map((u) => {
                  const isSelected =
                    selectedUser &&
                    normalizeUsernameKey(selectedUser.usuario) === normalizeUsernameKey(u.usuario);
                  const st = getStatusStyles(u.validationStatus);
                  const baseProf = getUserBaseProfileId(u);
                  const basePerms =
                    rolePermissionsConfig[baseProf] || getDefaultPermissionsForProfile(baseProf);
                  const customCount = countEffectiveOverrides(u.permissionOverrides, basePerms);
                  const resolvedRole = resolveHierarchyLevelAndProfile(
                    u.assignedProfileId || u.rolSyspro,
                    u.usuario
                  );
                  const live = liveFleetByUser[normalizeFleetUserKey(u.usuario)];
                  const unified = resolveUnifiedFleetTelemetry(live, nowTickMs);
                  const connBadge = getConnectionBadge(
                    live ? unified.status : u.connectionStatus
                  );
                  const lastGpsIso = live?.timestamp || u.lastGpsSyncAt;
                  const lastGpsText = live
                    ? unified.reportAgeLabel
                    : lastGpsIso
                    ? formatEcuadorTimeHHMM(lastGpsIso)
                    : 'Sin GPS';

                  return (
                    <button
                      key={u.usuario}
                      type="button"
                      data-testid={`managed-user-card-${u.usuario}`}
                      onClick={() => setSelectedUsername(u.usuario)}
                      className={`w-full p-3 rounded-xl border text-left transition-all flex items-start gap-3 cursor-pointer ${
                        isSelected
                          ? 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-400 dark:border-amber-500/50 shadow-xs'
                          : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-xl font-extrabold text-xs flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {getUserInitials(u.nombreCompleto)}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {u.nombreCompleto}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${connBadge.cls}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${connBadge.dot}`} />
                            {connBadge.label}
                          </span>
                        </div>

                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                          <span className="font-mono font-semibold">{u.codigoUsuario || String(u.usuario || '').toUpperCase()}</span>
                          <span> · {resolvedRole.roleDisplayLabel}</span>
                          {u.zona || u.sucursal ? <span> · {u.zona || u.sucursal}</span> : null}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                          <span className="truncate">
                            Sup: {u.supervisorAsignado || 'Sin asignar'}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono shrink-0">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {lastGpsText}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold ${st.badge}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                            {st.label}
                          </span>
                          {u.sysproVerified && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-500/15 px-1.5 py-0.5 rounded">
                              <CheckCircle2 className="w-3 h-3" />
                              SYSPRO
                            </span>
                          )}
                          {customCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 px-1.5 py-0.5 rounded">
                              <Sparkles className="w-3 h-3" />
                              {customCount} {customCount === 1 ? 'ajuste' : 'ajustes'}
                            </span>
                          )}
                        </div>

                        {(live || u.deviceType || u.deviceLabel || u.batteryLevel !== undefined || u.networkType) && (
                          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                            <DeviceTypeBadge
                              compact
                              tipoDispositivo={live?.tipoDispositivo ?? u.deviceType ?? null}
                              dispositivo={live?.dispositivo ?? u.deviceLabel ?? null}
                            />
                            <BatteryStatusBadge
                              compact
                              bateria={live ? live.bateria : (u.batteryLevel ?? null)}
                              cargando={live ? live.cargando : (u.batteryCharging ?? null)}
                              tipoDispositivo={live?.tipoDispositivo ?? u.deviceType ?? null}
                              dispositivo={live?.dispositivo ?? u.deviceLabel ?? null}
                            />
                            <NetworkStatusBadge
                              compact
                              tipoRed={live?.tipoRed ?? u.networkType ?? null}
                              detalleRed={live?.detalleRed ?? u.networkDetail ?? null}
                            />
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Panel Derecho: Validación + Matriz de Accesos del Usuario Seleccionado */}
          <div className="lg:col-span-7 flex flex-col min-h-0 bg-slate-50/70 dark:bg-slate-950">
            {selectedUser ? (
              <>
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
                  {/* Ficha del usuario seleccionado */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-extrabold text-sm flex items-center justify-center shrink-0">
                        {getUserInitials(selectedUser.nombreCompleto)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                            {selectedUser.nombreCompleto}
                          </h3>
                          {selectedUser.sysproVerified && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                              <CheckCircle2 className="w-3 h-3" />
                              Verificado en Syspro
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          @{selectedUser.usuario} · Rol Syspro: <strong className="text-slate-700 dark:text-slate-200">{selectedUser.rolSyspro}</strong>
                        </div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                          {selectedUser.sucursal}
                          {selectedUser.validatedBy ? ` · Validado por ${selectedUser.validatedBy}` : ''}
                        </div>
                        {(() => {
                          const selectedLive =
                            liveFleetByUser[normalizeFleetUserKey(selectedUser.usuario)];
                          const selDeviceType =
                            selectedLive?.tipoDispositivo ?? selectedUser.deviceType ?? null;
                          const selDeviceLabel =
                            selectedLive?.dispositivo ?? selectedUser.deviceLabel ?? null;
                          const selBattery = selectedLive
                            ? selectedLive.bateria
                            : (selectedUser.batteryLevel ?? null);
                          const selCharging = selectedLive
                            ? selectedLive.cargando
                            : (selectedUser.batteryCharging ?? null);
                          const selNetType = selectedLive?.tipoRed ?? selectedUser.networkType ?? null;
                          const selNetDetail = selectedLive?.detalleRed ?? selectedUser.networkDetail ?? null;
                          if (
                            !selectedLive &&
                            !selDeviceType &&
                            !selDeviceLabel &&
                            selBattery === null &&
                            !selNetType
                          ) {
                            return null;
                          }
                          return (
                            <div className="flex flex-wrap items-center gap-1.5 mt-2">
                              <DeviceTypeBadge
                                tipoDispositivo={selDeviceType}
                                dispositivo={selDeviceLabel}
                              />
                              <BatteryStatusBadge
                                bateria={selBattery}
                                cargando={selCharging}
                                tipoDispositivo={selDeviceType}
                                dispositivo={selDeviceLabel}
                              />
                              <NetworkStatusBadge
                                tipoRed={selNetType}
                                detalleRed={selNetDetail}
                              />
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
                      {activeOverrideCount > 0 && (
                        <div className="px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/80 dark:border-indigo-500/30 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 self-start sm:self-end">
                          {activeOverrideCount} {activeOverrideCount === 1 ? 'permiso personalizado' : 'permisos personalizados'}
                        </div>
                      )}
                      {isSuperAdminXbriones && (
                        <button
                          type="button"
                          data-testid="admin-force-release-device-btn"
                          disabled={isReleasingDevice}
                          onClick={async () => {
                            setIsReleasingDevice(true);
                            setReleaseFeedback(null);
                            try {
                              const res = await forceReleaseUserDeviceSession(selectedUser.usuario);
                              setReleaseFeedback({
                                type: res.ok ? 'ok' : 'error',
                                text: res.ok
                                  ? res.mensaje || `Dispositivo de ${selectedUser.usuario} liberado.`
                                  : res.error || 'No se pudo liberar el dispositivo.',
                              });
                            } finally {
                              setIsReleasingDevice(false);
                            }
                          }}
                          className="h-9 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                          title="Cierra inmediatamente la sesión activa en otro dispositivo para permitir el ingreso en un nuevo equipo (Exclusivo XBRIONES)"
                        >
                          {isReleasingDevice ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <LogOut className="w-3.5 h-3.5" />
                          )}
                          <span>Forzar Cierre / Liberar Dispositivo</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {(selectedUser.activeSessionDevice || releaseFeedback) && (
                    <div className="space-y-2">
                      {selectedUser.activeSessionDevice && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-2 text-sky-900 dark:text-sky-200">
                            <Smartphone className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                            <span>
                              Sesión única activa en: <strong>{selectedUser.activeSessionDevice}</strong>
                              {selectedUser.activeSessionStartedAt
                                ? ` · desde ${formatEcuadorTimeHHMMSS(selectedUser.activeSessionStartedAt)}`
                                : ''}
                            </span>
                          </div>
                        </div>
                      )}
                      {releaseFeedback && (
                        <div
                          data-testid="admin-force-release-feedback"
                          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                            releaseFeedback.type === 'ok'
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
                          }`}
                        >
                          {releaseFeedback.type === 'ok' ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                          ) : (
                            <AlertCircle className="w-4 h-4 shrink-0" />
                          )}
                          <span>{releaseFeedback.text}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Paso 1: Estado de validación */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                        1. Estado de validación de acceso
                      </h4>
                      {isRootXbrionesSelected && (
                        <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          Cuenta Super Admin raíz protegida
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(
                        [
                          {
                            status: 'VALIDADO' as UserValidationStatus,
                            label: 'Validar acceso',
                            icon: <CheckCircle2 className="w-4 h-4" />,
                            activeCls:
                              'bg-emerald-600 text-white border-emerald-600 shadow-xs',
                            idleCls:
                              'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-400',
                          },
                          {
                            status: 'PENDIENTE' as UserValidationStatus,
                            label: 'Pendiente',
                            icon: <Clock className="w-4 h-4" />,
                            activeCls:
                              'bg-amber-500 text-slate-950 border-amber-500 shadow-xs',
                            idleCls:
                              'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-amber-400',
                          },
                          {
                            status: 'BLOQUEADO' as UserValidationStatus,
                            label: 'Bloquear',
                            icon: <Ban className="w-4 h-4" />,
                            activeCls:
                              'bg-red-600 text-white border-red-600 shadow-xs',
                            idleCls:
                              'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-red-400',
                          },
                        ] as const
                      ).map((opt) => {
                        const isActive = draftStatus === opt.status;
                        const isDisabled = Boolean(
                          isRootXbrionesSelected && opt.status !== 'VALIDADO'
                        );
                        return (
                          <button
                            key={opt.status}
                            type="button"
                            data-testid={`set-status-${opt.status}`}
                            disabled={isDisabled}
                            onClick={() => {
                              setDraftStatus(opt.status);
                              setHasUnsavedChanges(true);
                              setSaveFeedback(null);
                            }}
                            className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              isActive ? opt.activeCls : opt.idleCls
                            }`}
                          >
                            {opt.icon}
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Paso 2: Perfil operativo base + Nota */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="user-base-profile-select"
                        className="block text-xs font-extrabold text-slate-800 dark:text-slate-100"
                      >
                        2. Perfil operativo base
                      </label>
                      <select
                        id="user-base-profile-select"
                        data-testid="user-base-profile-select"
                        disabled={Boolean(isRootXbrionesSelected)}
                        value={draftAssignedProfile}
                        onChange={(e) => {
                          setDraftAssignedProfile(e.target.value as SystemProfileId | '');
                          setHasUnsavedChanges(true);
                          setSaveFeedback(null);
                        }}
                        className="w-full min-h-[44px] sm:min-h-0 sm:h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-base sm:text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer disabled:opacity-60"
                      >
                        <option value="">
                          Automático según Syspro ({inferredProfileMeta.shortLabel})
                        </option>
                        {SYSTEM_PROFILE_DEFINITIONS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label} ({p.levelBadge})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="user-access-notes-input"
                        className="block text-xs font-extrabold text-slate-800 dark:text-slate-100"
                      >
                        Observación interna (opcional)
                      </label>
                      <input
                        id="user-access-notes-input"
                        type="text"
                        value={draftNotes}
                        onChange={(e) => {
                          setDraftNotes(e.target.value);
                          setHasUnsavedChanges(true);
                          setSaveFeedback(null);
                        }}
                        placeholder="Ej. Acceso habilitado para auditoría Zona Norte..."
                        className="w-full min-h-[44px] sm:min-h-0 sm:h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-base sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="user-zona-input"
                        className="block text-xs font-extrabold text-slate-800 dark:text-slate-100"
                      >
                        Zona / Sucursal comercial
                      </label>
                      <input
                        id="user-zona-input"
                        type="text"
                        value={draftZona}
                        onChange={(e) => {
                          setDraftZona(e.target.value);
                          setHasUnsavedChanges(true);
                          setSaveFeedback(null);
                        }}
                        placeholder="Ej. Zona Norte - Guayaquil"
                        className="w-full min-h-[44px] sm:min-h-0 sm:h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-base sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="user-supervisor-input"
                        className="block text-xs font-extrabold text-slate-800 dark:text-slate-100"
                      >
                        Supervisor asignado (árbol jerárquico)
                      </label>
                      <input
                        id="user-supervisor-input"
                        type="text"
                        value={draftSupervisor}
                        onChange={(e) => {
                          setDraftSupervisor(e.target.value);
                          setHasUnsavedChanges(true);
                          setSaveFeedback(null);
                        }}
                        placeholder="Usuario o nombre del supervisor"
                        className="w-full min-h-[44px] sm:min-h-0 sm:h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-base sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>

                  {/* Paso 3: Accesos individuales */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <SlidersHorizontal className="w-4 h-4 text-amber-500" />
                        <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                          3. Accesos individuales para @{selectedUser.usuario}
                        </h4>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Se aplican al instante sobre su perfil base
                      </span>
                    </div>

                    {renderPermissionSection('Módulos principales', permissionGroups.modulos)}
                    {renderPermissionSection(
                      'Acciones y datos sensibles',
                      permissionGroups.accionesSensibles
                    )}
                    {renderPermissionSection(
                      'Herramientas administrativas',
                      permissionGroups.admin
                    )}
                  </div>
                </div>

                {/* Pie con acciones de guardado */}
                <div className="px-4 sm:px-5 py-3.5 geo-safe-bottom bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      data-testid="reset-user-overrides-btn"
                      disabled={isSaving || (activeOverrideCount === 0 && !draftAssignedProfile)}
                      onClick={handleResetOverrides}
                      className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restablecer al rol base</span>
                    </button>

                    {saveFeedback && (
                      <span
                        data-testid="user-access-save-feedback"
                        className={`text-xs font-semibold flex items-center gap-1.5 ${
                          saveFeedback.type === 'ok'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {saveFeedback.type === 'ok' ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{saveFeedback.text}</span>
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="save-user-access-btn"
                    disabled={isSaving}
                    onClick={handleSaveSelectedUser}
                    className={`min-h-[44px] sm:min-h-0 sm:h-9 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
                      hasUnsavedChanges
                        ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-sm'
                        : 'bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-600 text-white dark:text-slate-950'
                    }`}
                  >
                    {isSaving ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>{hasUnsavedChanges ? 'Guardar cambios' : 'Guardar accesos'}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-500 dark:text-slate-400">
                Selecciona un usuario del directorio para revisar su validación y accesos.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
