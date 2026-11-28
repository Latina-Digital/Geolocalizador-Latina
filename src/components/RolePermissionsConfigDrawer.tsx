/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panel Lateral de Configuración en Vivo por Perfil (Drawer) — Exclusivo XBRIONES.
 * Permite activar/desactivar módulos, acciones sensibles y herramientas administrativas
 * en tiempo real y ver el cambio reflejado al instante sobre la interfaz activa.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  PERMISSION_METADATA_LIST,
  SYSTEM_PROFILE_DEFINITIONS,
  SystemProfileId,
  VITAL_HUB_MASTER_PERMISSION_ITEM,
  getProfileDefinition,
  getVitalHubCardPermissionsForProfile,
} from '../services/rolePermissionsEngine';
import { SlideOverDrawer } from './ui/OverlayPrimitives';
import {
  Activity,
  CheckCircle2,
  Eye,
  LayoutGrid,
  Lock,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';

export const RolePermissionsConfigDrawer: React.FC = () => {
  const {
    isSuperAdminXbriones,
    isRolePermissionsDrawerOpen,
    closeRolePermissionsDrawer,
    configuringProfileId,
    setConfiguringProfileId,
    activeProfileId,
    rolePermissionsConfig,
    toggleProfilePermissionLive,
    saveProfilePermissionsMatrix,
    resetProfilePermissionsToDefault,
    switchImpersonatedProfile,
  } = useGeoLatinaSystem();

  // Confirmación persistente al guardar (no se cierra sola hasta pulsar Cerrar)
  const [persistentConfirmation, setPersistentConfirmation] = useState<{
    profileLabel: string;
    action: 'SAVED' | 'RESET';
    timestamp: string;
  } | null>(null);
  const confirmationRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (persistentConfirmation && confirmationRef.current) {
      confirmationRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [persistentConfirmation]);

  if (!isSuperAdminXbriones) {
    return null;
  }

  const profileDef = getProfileDefinition(configuringProfileId);
  const currentMatrix = rolePermissionsConfig[configuringProfileId];

  const moduleItems = PERMISSION_METADATA_LIST.filter((i) => i.group === 'MODULOS');
  const sensitiveItems = PERMISSION_METADATA_LIST.filter((i) => i.group === 'ACCIONES_SENSIBLES');
  const adminItems = PERMISSION_METADATA_LIST.filter((i) => i.group === 'ADMIN');
  const vitalHubCardItems = getVitalHubCardPermissionsForProfile(configuringProfileId);
  const isVitalHubMasterOn = Boolean(currentMatrix.hubControlVitalHabilitado);

  const applicableKeys = [
    ...PERMISSION_METADATA_LIST.map((i) => i.key),
    VITAL_HUB_MASTER_PERMISSION_ITEM.key,
    ...vitalHubCardItems.map((i) => i.key),
  ];
  const enabledCount = applicableKeys.filter((k) => Boolean(currentMatrix[k])).length;
  const totalCount = applicableKeys.length;

  const handleSave = () => {
    saveProfilePermissionsMatrix(configuringProfileId);
    setPersistentConfirmation({
      profileLabel: profileDef.label,
      action: 'SAVED',
      timestamp: new Date().toLocaleTimeString('es-EC', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    });
  };

  const handleReset = () => {
    resetProfilePermissionsToDefault(configuringProfileId);
    setPersistentConfirmation({
      profileLabel: profileDef.label,
      action: 'RESET',
      timestamp: new Date().toLocaleTimeString('es-EC', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    });
  };

  const renderPermissionGroup = (
    title: string,
    icon: React.ReactNode,
    items: typeof PERMISSION_METADATA_LIST
  ) => (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 pt-1">
        {icon}
        <span>{title}</span>
      </div>
      <div className="space-y-1.5">
        {items.map((item) => {
          const isOn = Boolean(currentMatrix[item.key]);
          return (
            <div
              key={item.key}
              className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition-colors ${
                isOn
                  ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80'
                  : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200/60 dark:border-slate-800 opacity-80'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                  {item.label}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  {item.description}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isOn}
                aria-label={`${item.label} (${profileDef.shortLabel})`}
                data-testid={`perm-switch-${item.key}`}
                onClick={() => toggleProfilePermissionLive(configuringProfileId, item.key)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  isOn ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    isOn ? 'translate-x-6' : 'translate-x-1'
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
    <SlideOverDrawer
      isOpen={isRolePermissionsDrawerOpen}
      onClose={closeRolePermissionsDrawer}
      title="Configuración de Permisos en Vivo"
      subtitle="Exclusivo XBRIONES · Los cambios se reflejan al instante sobre la vista activa"
      icon={<SlidersHorizontal className="w-5 h-5" />}
      widthClass="max-w-lg"
      testId="role-permissions-config-drawer"
      footer={
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
          <button
            type="button"
            data-testid="role-perms-reset-btn"
            onClick={handleReset}
            className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Restablecer valores por defecto</span>
          </button>
          <button
            type="button"
            data-testid="role-perms-save-btn"
            onClick={handleSave}
            className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>Guardar Configuración del Perfil</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Confirmación persistente (no se cierra sola) */}
        {persistentConfirmation && (
          <div
            ref={confirmationRef}
            data-testid="role-perms-persistent-confirmation"
            role="status"
            className="rounded-xl border border-emerald-300 dark:border-emerald-700/70 bg-emerald-50 dark:bg-emerald-950/40 p-3 flex items-start justify-between gap-3 scroll-mt-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-800 dark:text-slate-100 leading-snug">
                <div className="font-bold">
                  {persistentConfirmation.action === 'SAVED'
                    ? 'Configuración de perfil guardada'
                    : 'Valores por defecto restablecidos'}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  Perfil: <strong>{persistentConfirmation.profileLabel}</strong> · Persistido en{' '}
                  <span className="font-mono">rolePermissionsConfig</span> ({persistentConfirmation.timestamp}).
                </div>
              </div>
            </div>
            <button
              type="button"
              data-testid="role-perms-confirmation-close-btn"
              onClick={() => setPersistentConfirmation(null)}
              aria-label="Cerrar confirmación"
              className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Selector de Perfil a Configurar */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Perfil en edición
            </span>
            <span className="text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-300">
              {enabledCount}/{totalCount} activos
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {SYSTEM_PROFILE_DEFINITIONS.map((def) => {
              const selected = def.id === configuringProfileId;
              const isCurrentlyViewed = def.id === activeProfileId;
              return (
                <button
                  key={def.id}
                  type="button"
                  data-testid={`config-profile-tab-${def.id}`}
                  onClick={() => {
                    setConfiguringProfileId(def.id as SystemProfileId);
                    setPersistentConfirmation(null);
                  }}
                  className={`px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                    selected
                      ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-500 text-slate-900 dark:text-amber-200 shadow-xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-bold truncate">{def.shortLabel}</span>
                    {isCurrentlyViewed && (
                      <span
                        title="Perfil visualizado actualmente"
                        className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                      />
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {def.levelBadge}
                  </div>
                </button>
              );
            })}
          </div>

          {configuringProfileId !== activeProfileId && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Cambie la pantalla actual a este perfil para probar en vivo:
              </span>
              <button
                type="button"
                onClick={() => switchImpersonatedProfile(configuringProfileId)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Eye className="w-3 h-3" />
                <span>Ver como {profileDef.shortLabel}</span>
              </button>
            </div>
          )}
        </div>

        {/* Grupo 0: Hub de Control Vital (Maestro + Tarjetas del Perfil) */}
        <div
          data-testid="role-perms-vital-hub-section"
          className="space-y-2 rounded-2xl border border-amber-200/80 dark:border-amber-800/50 bg-amber-50/40 dark:bg-amber-950/15 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              <Activity className="w-3.5 h-3.5 text-amber-500" />
              <span>Hub de Control Vital</span>
            </div>
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              {isVitalHubMasterOn
                ? `${vitalHubCardItems.filter((i) => Boolean(currentMatrix[i.key])).length}/${vitalHubCardItems.length} tarjetas`
                : 'Oculto'}
            </span>
          </div>

          {/* Switch maestro del Hub de Control Vital */}
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border bg-white dark:bg-slate-900 border-amber-300/80 dark:border-amber-700/60">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                {VITAL_HUB_MASTER_PERMISSION_ITEM.label}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {VITAL_HUB_MASTER_PERMISSION_ITEM.description}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isVitalHubMasterOn}
              aria-label={`${VITAL_HUB_MASTER_PERMISSION_ITEM.label} (${profileDef.shortLabel})`}
              data-testid={`perm-switch-${VITAL_HUB_MASTER_PERMISSION_ITEM.key}`}
              onClick={() =>
                toggleProfilePermissionLive(
                  configuringProfileId,
                  VITAL_HUB_MASTER_PERMISSION_ITEM.key
                )
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                isVitalHubMasterOn ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                  isVitalHubMasterOn ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Switches individuales por tarjeta vital del perfil */}
          <div
            className={`space-y-1.5 pl-1 transition-opacity ${
              isVitalHubMasterOn ? 'opacity-100' : 'opacity-50'
            }`}
          >
            {vitalHubCardItems.map((item) => {
              const isOn = Boolean(currentMatrix[item.key]);
              return (
                <div
                  key={item.key}
                  className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border transition-colors ${
                    isOn && isVitalHubMasterOn
                      ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80'
                      : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200/60 dark:border-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                      {item.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {item.description}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    disabled={!isVitalHubMasterOn}
                    aria-label={`${item.label} (${profileDef.shortLabel})`}
                    data-testid={`perm-switch-${item.key}`}
                    onClick={() => toggleProfilePermissionLive(configuringProfileId, item.key)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      !isVitalHubMasterOn
                        ? 'bg-slate-200 dark:bg-slate-800 cursor-not-allowed'
                        : isOn
                        ? 'bg-amber-500 cursor-pointer'
                        : 'bg-slate-300 dark:bg-slate-700 cursor-pointer'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                        isOn ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Grupo 1: Módulos visibles */}
        {renderPermissionGroup(
          'Módulos visibles',
          <LayoutGrid className="w-3.5 h-3.5 text-amber-500" />,
          moduleItems
        )}

        {/* Grupo 2: Acciones y datos sensibles */}
        {renderPermissionGroup(
          'Acciones y datos sensibles',
          <Lock className="w-3.5 h-3.5 text-sky-500" />,
          sensitiveItems
        )}

        {/* Grupo 3: Herramientas administrativas */}
        {renderPermissionGroup(
          'Herramientas administrativas',
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />,
          adminItems
        )}
      </div>
    </SlideOverDrawer>
  );
};
