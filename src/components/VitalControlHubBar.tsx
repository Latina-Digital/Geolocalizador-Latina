/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Hub de Control Vital — Barra ejecutiva compacta, limpia y 100% adaptable al perfil activo.
 * - Se desactiva por completo (return null) si `hubControlVitalHabilitado` está apagado.
 * - Muestra máximo 3 tarjetas accionables con 1 métrica principal + 1 subtítulo breve.
 * - Jerarquía por excepción: neutro en operación normal; ámbar o rojo coral solo ante acción inmediata.
 * - Colapsable de forma discreta con persistencia por usuario en localStorage.
 */

import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  MapPin,
  Navigation,
  Receipt,
  Server,
  ShieldAlert,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import {
  VitalHubCardActionType,
  VitalHubCardIconKey,
  VitalHubCardModel,
  VitalHubComputationResult,
  loadVitalHubCollapsedPreference,
  saveVitalHubCollapsedPreference,
} from '../services/vitalControlHubEngine';

interface VitalControlHubBarProps {
  hubResult: VitalHubComputationResult;
  activeUsername: string;
  isMobileAgentMode?: boolean;
  onCardAction: (actionType: VitalHubCardActionType, card: VitalHubCardModel) => void;
}

const renderCardIcon = (iconKey: VitalHubCardIconKey, className: string) => {
  switch (iconKey) {
    case 'gps':
      return <Navigation className={className} />;
    case 'visit':
      return <MapPin className={className} />;
    case 'urgent':
      return <AlertTriangle className={className} />;
    case 'team':
      return <Users className={className} />;
    case 'shield':
      return <ShieldAlert className={className} />;
    case 'risk':
      return <AlertTriangle className={className} />;
    case 'wallet':
      return <Wallet className={className} />;
    case 'receipt':
      return <Receipt className={className} />;
    case 'followup':
      return <Clock className={className} />;
    case 'chart':
      return <BarChart3 className={className} />;
    case 'server':
      return <Server className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    default:
      return <Activity className={className} />;
  }
};

export const VitalControlHubBar: React.FC<VitalControlHubBarProps> = ({
  hubResult,
  activeUsername,
  isMobileAgentMode = false,
  onCardAction,
}) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() =>
    loadVitalHubCollapsedPreference(activeUsername)
  );

  useEffect(() => {
    setIsCollapsed(loadVitalHubCollapsedPreference(activeUsername));
  }, [activeUsername]);

  // Si está deshabilitado para el perfil o no tiene tarjetas activas, no renderizar en absoluto
  if (!hubResult.enabled || hubResult.cards.length === 0) {
    return null;
  }

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      saveVitalHubCollapsedPreference(activeUsername, next);
      return next;
    });
  };

  const criticalCount = hubResult.cards.filter((c) => c.severity === 'critical').length;
  const warningCount = hubResult.cards.filter((c) => c.severity === 'warning').length;
  const exceptionCount = criticalCount + warningCount;

  const desktopGridColsClass =
    hubResult.cards.length === 1
      ? 'md:grid-cols-1 md:max-w-md'
      : hubResult.cards.length === 2
      ? 'md:grid-cols-2'
      : 'md:grid-cols-3';

  if (isCollapsed) {
    return (
      <section
        aria-label="Hub de Control Vital colapsado"
        data-testid="vital-control-hub-bar"
        data-hub-profile={hubResult.profileId}
        data-hub-collapsed="true"
        className="w-full bg-white/85 dark:bg-slate-900/85 border-b border-slate-200/80 dark:border-slate-800 px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">
            Hub de Control Vital
          </span>
          {exceptionCount > 0 && (
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                criticalCount > 0
                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  criticalCount > 0 ? 'bg-rose-500' : 'bg-amber-500'
                }`}
              />
              <span>
                {exceptionCount} {exceptionCount === 1 ? 'atención' : 'atenciones'}
              </span>
            </span>
          )}
        </div>
        <button
          type="button"
          data-testid="vital-hub-expand-btn"
          aria-expanded={false}
          onClick={toggleCollapsed}
          className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
        >
          <span>Mostrar</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="Hub de Control Vital"
      data-testid="vital-control-hub-bar"
      data-hub-profile={hubResult.profileId}
      data-hub-collapsed="false"
      className="w-full bg-white/90 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800 px-3 sm:px-4 py-2"
    >
      <div className="w-full max-w-full flex items-center gap-2.5">
        {/* Tarjetas vitales: 1 fila limpia en desktop; scroll horizontal fluido en móvil / Móvil Agente */}
        <div
          className={
            isMobileAgentMode
              ? 'flex-1 min-w-0 flex overflow-x-auto snap-x snap-mandatory gap-2 pb-0.5'
              : `flex-1 min-w-0 flex overflow-x-auto snap-x snap-mandatory gap-2 pb-0.5 md:pb-0 md:overflow-visible md:grid ${desktopGridColsClass} md:gap-2.5`
          }
        >
          {hubResult.cards.map((card) => {
            const containerStyle =
              card.severity === 'critical'
                ? 'bg-rose-50/85 dark:bg-rose-950/35 border-rose-300/90 dark:border-rose-800/80 hover:border-rose-400 dark:hover:border-rose-700'
                : card.severity === 'warning'
                ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300/85 dark:border-amber-800/70 hover:border-amber-400 dark:hover:border-amber-700'
                : 'bg-slate-50/80 dark:bg-slate-800/50 border-slate-200/85 dark:border-slate-700/75 hover:border-slate-300 dark:hover:border-slate-600';

            const iconBadgeStyle =
              card.severity === 'critical'
                ? 'bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300'
                : card.severity === 'warning'
                ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700';

            const valueStyle =
              card.severity === 'critical'
                ? 'text-rose-700 dark:text-rose-300'
                : card.severity === 'warning'
                ? 'text-amber-800 dark:text-amber-300'
                : 'text-slate-900 dark:text-white';

            return (
              <button
                key={card.id}
                type="button"
                data-testid={`vital-hub-card-${card.id}`}
                data-severity={card.severity}
                onClick={() => onCardAction(card.actionType, card)}
                className={`group shrink-0 snap-start ${
                  isMobileAgentMode ? 'w-[250px]' : 'w-[255px] md:w-auto'
                } text-left rounded-xl border px-3 py-2 flex items-center gap-2.5 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${containerStyle}`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconBadgeStyle}`}
                >
                  {renderCardIcon(card.iconKey, 'w-4 h-4')}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                      {card.label}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-transform shrink-0" />
                  </div>
                  <div className={`text-sm font-extrabold leading-tight truncate mt-0.5 ${valueStyle}`}>
                    {card.primaryValue}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight truncate mt-0.5">
                    {card.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Botón discreto para contraer el Hub cuando el usuario necesite pantalla completa */}
        <button
          type="button"
          data-testid="vital-hub-collapse-btn"
          aria-expanded={true}
          aria-label="Ocultar Hub de Control Vital"
          title="Ocultar Hub de Control Vital"
          onClick={toggleCollapsed}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 self-start sm:self-center"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
};
