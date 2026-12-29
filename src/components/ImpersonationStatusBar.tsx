/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Barra superior ultra delgada (36px) de simulación activa ("Ver como / Modo Configuración").
 * Exclusiva para el usuario real XBRIONES cuando simula otro perfil.
 */

import React from 'react';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { Eye, RotateCcw, SlidersHorizontal, Smartphone, Monitor } from 'lucide-react';

interface ImpersonationStatusBarProps {
  previewMode: 'dashboard' | 'mobile';
  onToggleMobileAgentView: () => void;
}

export const ImpersonationStatusBar: React.FC<ImpersonationStatusBarProps> = ({
  previewMode,
  onToggleMobileAgentView,
}) => {
  const {
    isSuperAdminXbriones,
    isImpersonating,
    activeProfileId,
    activeProfileLabel,
    activeSpecificUserLabel,
    activePermissions,
    realUser,
    openRolePermissionsDrawer,
    exitImpersonationToSuperAdmin,
  } = useGeoLatinaSystem();

  // Seguridad estricta: solo visible para sesión real XBRIONES en modo simulación
  if (!isSuperAdminXbriones || !isImpersonating) {
    return null;
  }

  const simulatedDisplay = activeSpecificUserLabel
    ? `${activeProfileLabel} — ${activeSpecificUserLabel}`
    : activeProfileLabel;

  return (
    <div
      data-testid="xbriones-impersonation-bar"
      role="region"
      aria-label="Barra de simulación de perfil XBRIONES"
      className="sticky top-0 z-30 w-full max-w-full overflow-hidden bg-slate-900 dark:bg-slate-950 text-white border-b border-amber-500/50 geo-safe-top no-print shrink-0"
    >
      <div className="w-full px-3 sm:px-5 py-1.5 sm:py-0 sm:h-9 sm:min-h-[36px] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2 text-[11px]">
        {/* Línea 1 en móvil / Izquierda en escritorio: Indicador de perfil activo */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 w-full sm:w-auto">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-extrabold text-[10px] tracking-wide shrink-0">
            <Eye className="w-3 h-3 shrink-0" />
            <span>VER COMO</span>
          </span>
          <span className="truncate font-medium text-slate-100 min-w-0">
            <span className="hidden sm:inline">Viendo como: </span>
            <strong className="text-amber-300 font-bold">{simulatedDisplay}</strong>
            <span className="hidden md:inline text-slate-400">
              {' '}
              · Sesión real:{' '}
              <strong className="font-mono text-emerald-400">
                {(realUser?.usuario || 'XBRIONES').toUpperCase()}
              </strong>
            </span>
          </span>
        </div>

        {/* Línea 2 en móvil / Derecha en escritorio: Acciones rápidas sin superposición */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 w-full sm:w-auto sm:shrink-0">
          {activeProfileId === 'EJECUTIVO_VENTAS' && activePermissions.modoMovilAgente && (
            <button
              type="button"
              data-testid="impersonation-toggle-mobile-btn"
              onClick={onToggleMobileAgentView}
              className="geo-btn-compact h-7 sm:h-6 px-2 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title={previewMode === 'mobile' ? 'Cambiar a Vista Escritorio' : 'Cambiar a Móvil Agente'}
            >
              {previewMode === 'mobile' ? (
                <>
                  <Monitor className="w-3 h-3 text-amber-400 shrink-0" />
                  <span className="hidden md:inline">Vista Escritorio</span>
                </>
              ) : (
                <>
                  <Smartphone className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span className="hidden md:inline">Móvil Agente</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            data-testid="impersonation-configure-profile-btn"
            onClick={() => openRolePermissionsDrawer(activeProfileId)}
            className="geo-btn-compact h-7 sm:h-6 px-2 sm:px-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap shadow-xs flex-1 sm:flex-none"
          >
            <SlidersHorizontal className="w-3 h-3 shrink-0" />
            <span className="sm:hidden">Configurar perfil</span>
            <span className="hidden sm:inline">Configurar este perfil</span>
          </button>

          <button
            type="button"
            data-testid="impersonation-exit-superadmin-btn"
            onClick={exitImpersonationToSuperAdmin}
            className="geo-btn-compact h-7 sm:h-6 px-2 sm:px-2.5 rounded-md bg-white/10 hover:bg-white/20 border border-white/15 text-white font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap flex-1 sm:flex-none"
          >
            <RotateCcw className="w-3 h-3 shrink-0" />
            <span>Volver a Super Admin</span>
          </button>
        </div>
      </div>
    </div>
  );
};
