/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Componentes reutilizables para mostrar en vivo:
 * - Tipo de Dispositivo (`DeviceTypeBadge`)
 * - Indicador de Batería (`BatteryStatusBadge`): >50% verde, 21%-50% amarillo, <=20% rojo + alerta,
 *   rayo si cargando === true, y gris "N/D (iOS)" si bateria === null.
 * - Tipo de Conexión de Red (`NetworkStatusBadge`): azul Wi-Fi vs. señal Datos Móviles / Megas,
 *   Cable LAN, Sin conexión o Red Web.
 */

import React from 'react';
import {
  AlertTriangle,
  Battery,
  BatteryLow,
  BatteryMedium,
  Cable,
  Globe,
  Laptop,
  Monitor,
  Signal,
  Smartphone,
  Tablet,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { classifyBatteryBadge, classifyNetworkBadge } from '../services/deviceTelemetryService';

interface DeviceTypeBadgeProps {
  tipoDispositivo?: string | null;
  dispositivo?: string | null;
  compact?: boolean;
  className?: string;
}

export const DeviceTypeBadge: React.FC<DeviceTypeBadgeProps> = ({
  tipoDispositivo,
  dispositivo,
  compact = false,
  className = '',
}) => {
  const rawType = (tipoDispositivo || '').trim();
  const rawDesc = (dispositivo || '').trim();
  const combined = `${rawType} ${rawDesc}`.toLowerCase();

  if (!rawType && !rawDesc) {
    return null;
  }

  const isIphone = combined.includes('iphone');
  const isIpad = combined.includes('ipad');
  const isAndroidTablet = combined.includes('tablet');
  const isAndroid = combined.includes('android');
  const isWindows = combined.includes('windows');
  const isMac = combined.includes('mac') && !isIpad;

  const Icon =
    isIpad || isAndroidTablet
      ? Tablet
      : isIphone || isAndroid
      ? Smartphone
      : isMac
      ? Laptop
      : Monitor;

  const badgePalette =
    isIphone || isIpad
      ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
      : isAndroid || isAndroidTablet
      ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
      : isWindows || isMac
      ? 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30'
      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';

  const displayLabel = compact ? rawType || rawDesc : rawDesc || rawType;

  return (
    <span
      data-testid="device-type-badge"
      title={rawDesc || rawType}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold leading-none whitespace-nowrap ${badgePalette} ${className}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span className="truncate max-w-[140px]">{displayLabel}</span>
    </span>
  );
};

interface BatteryStatusBadgeProps {
  bateria: number | null | undefined;
  cargando?: boolean | null;
  tipoDispositivo?: string | null;
  dispositivo?: string | null;
  compact?: boolean;
  className?: string;
}

export const BatteryStatusBadge: React.FC<BatteryStatusBadgeProps> = ({
  bateria,
  cargando = null,
  tipoDispositivo = null,
  dispositivo = null,
  compact = false,
  className = '',
}) => {
  const presentation = classifyBatteryBadge(bateria, cargando, tipoDispositivo, dispositivo);

  const toneClass =
    presentation.tone === 'green'
      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
      : presentation.tone === 'yellow'
      ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40'
      : presentation.tone === 'red'
      ? 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-300 dark:border-red-500/40'
      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700';

  return (
    <span
      data-testid="battery-status-badge"
      data-battery-tone={presentation.tone}
      title={
        presentation.tone === 'unavailable'
          ? 'Batería no disponible por restricción de Safari iOS Web (requiere app nativa iOS/Capacitor)'
          : presentation.label
      }
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold tabular-nums leading-none whitespace-nowrap ${toneClass} ${className}`}
    >
      {presentation.tone === 'red' ? (
        <BatteryLow className="w-3 h-3 shrink-0" />
      ) : presentation.tone === 'yellow' ? (
        <BatteryMedium className="w-3 h-3 shrink-0" />
      ) : (
        <Battery className="w-3 h-3 shrink-0" />
      )}
      {presentation.charging && (
        <Zap
          data-testid="battery-charging-icon"
          className="w-2.5 h-2.5 shrink-0 fill-current text-amber-500 dark:text-amber-300"
        />
      )}
      <span>{compact ? presentation.shortLabel : presentation.label}</span>
      {presentation.isLowBattery && !presentation.charging && (
        <AlertTriangle
          data-testid="battery-low-alert-icon"
          className="w-2.5 h-2.5 shrink-0 text-red-600 dark:text-red-400"
        />
      )}
    </span>
  );
};

interface NetworkStatusBadgeProps {
  tipoRed?: string | null;
  detalleRed?: string | null;
  compact?: boolean;
  className?: string;
}

export const NetworkStatusBadge: React.FC<NetworkStatusBadgeProps> = ({
  tipoRed,
  detalleRed = null,
  compact = false,
  className = '',
}) => {
  if (!tipoRed && !detalleRed) return null;
  const presentation = classifyNetworkBadge(tipoRed, detalleRed);

  const toneClass =
    presentation.tone === 'wifi'
      ? 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/35'
      : presentation.tone === 'cellular'
      ? 'bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-500/35'
      : presentation.tone === 'ethernet'
      ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/35'
      : presentation.tone === 'offline'
      ? 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/35'
      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';

  const Icon =
    presentation.tone === 'wifi'
      ? Wifi
      : presentation.tone === 'cellular'
      ? Signal
      : presentation.tone === 'ethernet'
      ? Cable
      : presentation.tone === 'offline'
      ? WifiOff
      : Globe;

  return (
    <span
      data-testid="network-status-badge"
      data-network-type={presentation.tipoRed}
      title={presentation.tooltip}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold leading-none whitespace-nowrap ${toneClass} ${className}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{compact ? presentation.shortLabel : presentation.label}</span>
    </span>
  );
};
