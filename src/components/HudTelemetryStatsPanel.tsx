/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panel de Estadísticas Detallado dentro del "HUD de Control Vital en Vivo"
 * Visualiza mediante un gráfico circular dinámico de Recharts (`PieChart` / `Pie` / `Cell` / `Tooltip`):
 * 1) Distribución de Velocidad Promedio (`km/h`)
 * 2) Tiempo Total en Movimiento vs. Tiempo Detenido (`min` y `%`)
 * 3) Precisión Promedio del GPS (`±m` y calidad satelital)
 */

import React, { useMemo, useState } from 'react';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Gauge,
  Clock,
  Compass,
  PieChart as PieChartIcon,
  Activity,
} from 'lucide-react';
import {
  HudCircularChartSlice,
  HudDetailedTrajectoryStats,
  LiveTrajectoryNode,
  computeHudDetailedStatsDistribution,
} from '../services/liveTrajectoryTracker';

export type HudChartMetricMode = 'COMBINED_360' | 'MOTION_VS_STOPPED' | 'SPEED_DIST' | 'GPS_ACCURACY';

interface HudTelemetryStatsPanelProps {
  nodes: LiveTrajectoryNode[];
  movingMinutes: number;
  stoppedMinutes: number;
  executiveName: string;
}

function formatDurationCompact(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${m}m`;
}

export const HudTelemetryStatsPanel: React.FC<HudTelemetryStatsPanelProps> = ({
  nodes,
  movingMinutes,
  stoppedMinutes,
  executiveName,
}) => {
  const [chartMode, setChartMode] = useState<HudChartMetricMode>('COMBINED_360');
  const [activeSliceId, setActiveSliceId] = useState<string | null>(null);

  const stats: HudDetailedTrajectoryStats = useMemo(() => {
    return computeHudDetailedStatsDistribution(nodes, movingMinutes, stoppedMinutes);
  }, [nodes, movingMinutes, stoppedMinutes]);

  const activeSlices: HudCircularChartSlice[] = useMemo(() => {
    if (chartMode === 'SPEED_DIST') return stats.speedDistributionSlices;
    if (chartMode === 'GPS_ACCURACY') return stats.gpsAccuracyDistributionSlices;
    return stats.motionDistributionSlices;
  }, [chartMode, stats]);

  const secondaryRingSlices: HudCircularChartSlice[] = useMemo(() => {
    // En modo COMBINED_360 mostramos en el anillo exterior Movimiento vs. Detenido
    // y en el anillo interior la Distribución de Velocidad Promedio
    return stats.speedDistributionSlices;
  }, [stats.speedDistributionSlices]);

  const hasData = Array.isArray(nodes) && nodes.length > 0;

  const centerReadout = useMemo(() => {
    if (!hasData) {
      return {
        topLabel: 'SIN PUNTOS GPS',
        mainValue: '0',
        unit: 'registros',
        subLabel: 'Sin señal en esta fecha',
        accentColor: 'text-slate-400 dark:text-slate-500',
      };
    }
    if (chartMode === 'SPEED_DIST') {
      return {
        topLabel: 'VEL. PROMEDIO',
        mainValue: `${stats.movingAverageSpeedKmh}`,
        unit: 'km/h',
        subLabel: `Máx ${stats.maxSpeedKmh} km/h`,
        accentColor: 'text-amber-600 dark:text-amber-300',
      };
    }
    if (chartMode === 'GPS_ACCURACY') {
      return {
        topLabel: 'PRECISIÓN GPS',
        mainValue: stats.averageGpsAccuracyMeters > 0 ? `±${stats.averageGpsAccuracyMeters}` : 'N/D',
        unit: stats.averageGpsAccuracyMeters > 0 ? 'metros' : '',
        subLabel: stats.averageGpsAccuracyMeters > 0 ? stats.gpsQualityLabel : 'Sin lecturas',
        accentColor: 'text-sky-600 dark:text-sky-300',
      };
    }
    return {
      topLabel: 'EN MOVIMIENTO',
      mainValue: `${stats.movingPercentage}%`,
      unit: `${formatDurationCompact(stats.movingMinutes)} / ${formatDurationCompact(
        stats.stoppedMinutes
      )} det.`,
      subLabel: `${stats.averageGpsAccuracyMeters > 0 ? `±${stats.averageGpsAccuracyMeters}m` : 'GPS N/D'} • ${stats.movingAverageSpeedKmh} km/h`,
      accentColor: 'text-emerald-600 dark:text-emerald-300',
    };
  }, [hasData, chartMode, stats]);

  return (
    <div
      data-testid="hud-detailed-stats-panel"
      className="bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 space-y-2"
    >
      {/* Cabecera */}
      <div className="flex items-center justify-between gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <PieChartIcon className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-white truncate">
            4. Estadísticas Viales &amp; GPS
          </span>
        </div>
        <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[9px] font-mono text-amber-700 dark:text-amber-300 shrink-0">
          {executiveName.split(' ')[0]}
        </span>
      </div>

      {/* 3 Tarjetas KPI */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setChartMode('SPEED_DIST')}
          data-testid="hud-stat-kpi-speed"
          className={`text-left p-1.5 rounded-lg border transition-all cursor-pointer ${
            chartMode === 'SPEED_DIST'
              ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-400 dark:border-amber-400/80 shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400 font-semibold">
            <Gauge className="w-2.5 h-2.5 text-amber-500 shrink-0" />
            <span className="truncate">Vel. Prom.</span>
          </div>
          <div className="font-mono font-bold text-[12px] text-amber-700 dark:text-amber-300 leading-tight mt-0.5 tabular-nums">
            {stats.movingAverageSpeedKmh}{' '}
            <span className="text-[9px] font-normal text-slate-400">km/h</span>
          </div>
          <div className="text-[8px] font-mono text-slate-400 truncate tabular-nums">
            Máx: {stats.maxSpeedKmh}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setChartMode('MOTION_VS_STOPPED')}
          data-testid="hud-stat-kpi-motion"
          className={`text-left p-1.5 rounded-lg border transition-all cursor-pointer ${
            chartMode === 'MOTION_VS_STOPPED'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400 dark:border-emerald-400/80 shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400 font-semibold">
            <Clock className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
            <span className="truncate">Mov. vs Det.</span>
          </div>
          <div className="font-mono font-bold text-[12px] text-emerald-600 dark:text-emerald-400 leading-tight mt-0.5 tabular-nums">
            {stats.movingPercentage}%{' '}
            <span className="text-[9px] font-normal text-amber-600 dark:text-amber-300">
              / {stats.stoppedPercentage}%
            </span>
          </div>
          <div className="text-[8px] font-mono text-slate-400 truncate tabular-nums">
            {formatDurationCompact(stats.movingMinutes)} · {formatDurationCompact(stats.stoppedMinutes)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setChartMode('GPS_ACCURACY')}
          data-testid="hud-stat-kpi-gps"
          className={`text-left p-1.5 rounded-lg border transition-all cursor-pointer ${
            chartMode === 'GPS_ACCURACY'
              ? 'bg-sky-50 dark:bg-sky-500/15 border-sky-400 dark:border-sky-400/80 shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400 font-semibold">
            <Compass className="w-2.5 h-2.5 text-sky-500 shrink-0" />
            <span className="truncate">Precisión</span>
          </div>
          <div className="font-mono font-bold text-[12px] text-sky-600 dark:text-sky-300 leading-tight mt-0.5 tabular-nums">
            {hasData && stats.averageGpsAccuracyMeters > 0 ? (
              <>
                ±{stats.averageGpsAccuracyMeters}{' '}
                <span className="text-[9px] font-normal text-slate-400">m</span>
              </>
            ) : (
              'N/D'
            )}
          </div>
          <div className="text-[8px] font-mono text-emerald-600 dark:text-emerald-400 truncate">
            {hasData && stats.averageGpsAccuracyMeters > 0 ? stats.gpsQualityLabel : 'Sin GPS'}
          </div>
        </button>
      </div>

      {/* Selector de Vista del Gráfico Circular Recharts */}
      <div
        role="tablist"
        aria-label="Modo de distribución del gráfico circular"
        className="grid grid-cols-4 gap-1 bg-slate-200/70 dark:bg-slate-900 p-1 rounded-lg"
      >
        {(
          [
            { id: 'COMBINED_360', label: '360°' },
            { id: 'MOTION_VS_STOPPED', label: 'Mov/Det' },
            { id: 'SPEED_DIST', label: 'Velocidad' },
            { id: 'GPS_ACCURACY', label: 'GPS' },
          ] as Array<{ id: HudChartMetricMode; label: string }>
        ).map((tab) => {
          const active = chartMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`hud-chart-tab-${tab.id}`}
              onClick={() => setChartMode(tab.id)}
              className={`py-1 px-1 rounded-md text-[9px] font-semibold transition-colors truncate cursor-pointer ${
                active
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-amber-300 shadow-xs font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Contenedor del Gráfico Circular Dinámico Recharts + Desglose Lateral */}
      {!hasData ? (
        <div
          data-testid="hud-stats-empty-notice"
          className="bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-3 text-center space-y-1"
        >
          <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Sin puntos GPS registrados para {executiveName}
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            Las estadísticas reales de velocidad, movimiento y precisión aparecerán automáticamente al recibir reportes GPS.
          </p>
        </div>
      ) : (
      <div className="grid grid-cols-12 gap-2 items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2">
        <div className="col-span-5 relative h-[136px] min-w-[118px] flex items-center justify-center">
          <ResponsiveContainer width="100%" height={136} minWidth={115} minHeight={125}>
            <PieChart>
              {chartMode === 'COMBINED_360' && (
                <Pie
                  data={secondaryRingSlices}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={32}
                  outerRadius={41}
                  paddingAngle={2}
                  stroke="transparent"
                  strokeWidth={1}
                  isAnimationActive={false}
                >
                  {secondaryRingSlices.map((slice) => (
                    <Cell key={slice.id} fill={slice.color} fillOpacity={0.85} />
                  ))}
                </Pie>
              )}

              <Pie
                data={activeSlices}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={chartMode === 'COMBINED_360' ? 44 : 38}
                outerRadius={58}
                paddingAngle={3}
                stroke="transparent"
                strokeWidth={1.5}
                isAnimationActive={false}
                onMouseEnter={(_, idx) => {
                  const item = activeSlices[idx];
                  if (item) setActiveSliceId(item.id);
                }}
                onMouseLeave={() => setActiveSliceId(null)}
              >
                {activeSlices.map((slice) => (
                  <Cell
                    key={slice.id}
                    fill={slice.color}
                    fillOpacity={activeSliceId && activeSliceId !== slice.id ? 0.5 : 1}
                  />
                ))}
              </Pie>

              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const data = payload[0].payload as HudCircularChartSlice;
                  return (
                    <div className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 shadow-xl text-[10px] text-white z-50 max-w-[190px]">
                      <div className="font-bold text-amber-300 flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: data.color }}
                        />
                        <span className="truncate">{data.shortLabel}</span>
                      </div>
                      <div className="font-mono font-bold text-white mt-0.5 tabular-nums">
                        {data.value} {data.unit} ({data.percentage}%)
                      </div>
                      <div className="text-[9px] text-slate-300 leading-tight mt-0.5">
                        {data.detail}
                      </div>
                    </div>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2">
            <span className="text-[6.5px] font-bold uppercase tracking-tight text-slate-400 leading-none">
              {centerReadout.topLabel}
            </span>
            <span
              className={`font-mono font-extrabold text-[11px] leading-tight mt-0.5 tabular-nums ${centerReadout.accentColor}`}
            >
              {centerReadout.mainValue}
            </span>
            <span className="text-[6.5px] font-mono text-slate-500 dark:text-slate-300 leading-none mt-0.5">
              {centerReadout.unit}
            </span>
          </div>
        </div>

        <div className="col-span-7 space-y-1">
          {activeSlices.map((slice) => {
            const isHighlighted = activeSliceId === slice.id;
            return (
              <div
                key={slice.id}
                onMouseEnter={() => setActiveSliceId(slice.id)}
                onMouseLeave={() => setActiveSliceId(null)}
                className={`px-2 py-1 rounded-lg border transition-colors ${
                  isHighlighted
                    ? 'bg-amber-50 dark:bg-slate-800 border-amber-400/70'
                    : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                      {slice.shortLabel}
                    </span>
                  </div>
                  <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0 tabular-nums">
                    {slice.percentage}%
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[9px] text-slate-500 dark:text-slate-400 pl-3.5">
                  <span className="truncate">{slice.detail}</span>
                  <span className="font-mono text-slate-600 dark:text-slate-300 shrink-0 ml-1 tabular-nums">
                    {slice.value} {slice.unit}
                  </span>
                </div>
              </div>
            );
          })}

          {chartMode === 'COMBINED_360' && (
            <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-[9px] text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold">
                <Activity className="w-2.5 h-2.5" />
                <span>Vel. {stats.movingAverageSpeedKmh} km/h</span>
              </span>
              <span className="font-mono text-sky-600 dark:text-sky-300 font-bold tabular-nums">
                {stats.averageGpsAccuracyMeters > 0 ? `GPS ±${stats.averageGpsAccuracyMeters}m` : 'GPS N/D'}
              </span>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
