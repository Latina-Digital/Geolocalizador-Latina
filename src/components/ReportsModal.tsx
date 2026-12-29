import React, { useState } from 'react';
import { AgentRealTimeState, DailyReportSummary, SuspiciousAlert } from '../types';
import { generateDailyPDFReport } from '../services/pdfReportGenerator';
import {
  formatVisitActivitiesLabel,
  getVisitActivitiesList,
  getVisitCombinedAmountUsd,
} from '../services/routeActivityEngine';
import { ModalShell } from './ui/OverlayPrimitives';
import { FileText, Download, Camera } from 'lucide-react';

interface ReportsModalProps {
  agents: AgentRealTimeState[];
  alerts: SuspiciousAlert[];
  onClose: () => void;
}

export const ReportsModal: React.FC<ReportsModalProps> = ({
  agents,
  alerts,
  onClose,
}) => {
  const [selectedAgentId, setSelectedAgentId] = useState<string>(agents[0]?.user.id || '');

  const agentState = agents.find((a) => a.user.id === selectedAgentId) || agents[0];

  if (!agentState) return null;

  const completedVisits = agentState.visits.filter((v) => v.status === 'completada').length;
  const totalVisits = agentState.visits.length;
  const compliancePercent = totalVisits > 0 ? (completedVisits / totalVisits) * 100 : 0;

  let totalSales = 0;
  let totalCollected = 0;
  let totalVisitMinutes = 0;
  let totalTravelMinutes = 0;

  agentState.visits.forEach((v) => {
    if (v.status === 'completada') {
      const saleAmt = v.venta?.monto ?? v.orderAmount ?? 0;
      const collAmt = v.cobranza?.montoCobrado ?? v.collectedAmount ?? 0;
      if (saleAmt) totalSales += saleAmt;
      if (collAmt) totalCollected += collAmt;
      totalVisitMinutes += v.durationMinutes || 25;
      totalTravelMinutes += v.travelMinutesFromPrevious || 15;
    }
  });

  const totalRouteMinutes = totalVisitMinutes + totalTravelMinutes;
  const hoursRoute = Math.floor(totalRouteMinutes / 60);
  const minsRoute = totalRouteMinutes % 60;
  const routeDurationFormatted = `${hoursRoute}h ${minsRoute}m`;

  const agentAlerts = alerts.filter((al) => al.agentId === agentState.user.id);

  const reportSummary: DailyReportSummary = {
    agentId: agentState.user.id,
    agentName: agentState.user.name,
    role: agentState.user.role,
    date: new Date().toISOString().split('T')[0],
    shiftStart: agentState.activeShiftStartTime || '08:00',
    shiftEnd: agentState.shiftEndTime || 'En Operación',
    totalHours: routeDurationFormatted,
    totalKm: agentState.todayKm,
    plannedVisits: totalVisits,
    completedVisits,
    visitCompliancePercent: compliancePercent,
    totalSalesOrders: totalSales,
    totalSalesCount: agentState.visits.filter((v) =>
      getVisitActivitiesList(v).includes('VENTA')
    ).length,
    totalCollectionsAmount: totalCollected,
    totalCollectionsCount: agentState.visits.filter((v) =>
      getVisitActivitiesList(v).includes('COBRANZA')
    ).length,
    evidencesCount: agentState.visits.filter((v) => !!v.evidenceUrl).length,
    efficiencyScore: 90,
    alertsTriggered: agentAlerts.length,
    avgSpeed: 41.2,
    timeSpentInVisitsMinutes: totalVisitMinutes,
    timeSpentDrivingMinutes: totalTravelMinutes,
    supervisorSignature: 'Supervisión Comercial - Industrial Latina S.A.',
  };

  const handleDownloadPDF = () => {
    generateDailyPDFReport({
      report: reportSummary,
      visits: agentState.visits,
      alerts: agentAlerts,
      routePoints: agentState.routeHistory,
      zoneName: agentState.user.zone,
    });
  };

  return (
    <ModalShell
      isOpen={true}
      onClose={onClose}
      title="Reporte diario de ruta"
      subtitle="Resumen de visitas, tiempos y resultados por ejecutivo"
      maxWidthClass="max-w-4xl"
      icon={<FileText className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
            Incluye membrete corporativo y firmas de supervisión.
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Descargar PDF</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Selector de colaborador */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {agents.map((ag) => (
            <button
              key={ag.user.id}
              type="button"
              onClick={() => setSelectedAgentId(ag.user.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                ag.user.id === agentState.user.id
                  ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {ag.user.name}
            </button>
          ))}
        </div>

        {/* 4 indicadores clave */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Tiempo en ruta
            </span>
            <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
              {routeDurationFormatted}
            </p>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {totalVisitMinutes} min visitas · {totalTravelMinutes} min traslado
            </span>
          </div>

          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Visitas completadas
            </span>
            <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
              {completedVisits} / {totalVisits}
            </p>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {compliancePercent.toFixed(0)}% cumplimiento
            </span>
          </div>

          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">Distancia</span>
            <p className="text-xl font-bold text-sky-700 dark:text-sky-400 tabular-nums mt-0.5">
              {agentState.todayKm} km
            </p>
            <span className="text-xs text-slate-500 dark:text-slate-400">Recorrido del día</span>
          </div>

          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Total gestionado
            </span>
            <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
              ${(totalSales + totalCollected).toLocaleString('es-EC', { minimumFractionDigits: 0 })}
            </p>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Ventas ${totalSales.toFixed(0)} · Cobros ${totalCollected.toFixed(0)}
            </span>
          </div>
        </div>

        {/* Tabla limpia de paradas */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
              Detalle de visitas
            </h4>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {agentState.visits.length} paradas
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">#</th>
                  <th className="py-2.5 px-2 font-medium">Cliente</th>
                  <th className="py-2.5 px-2 font-medium">Actividad</th>
                  <th className="py-2.5 px-2 font-medium">Duración</th>
                  <th className="py-2.5 px-2 font-medium">Estado</th>
                  <th className="py-2.5 pl-2 font-medium text-right">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {agentState.visits.map((vis, i) => {
                  const amountVal = getVisitCombinedAmountUsd(vis);
                  const actList = getVisitActivitiesList(vis);
                  const actLabel = formatVisitActivitiesLabel(vis);
                  return (
                    <tr
                      key={vis.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 pr-3 text-slate-400 tabular-nums">{i + 1}</td>
                      <td className="py-3 px-2">
                        <div className="font-medium text-slate-900 dark:text-white">{vis.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                          {vis.address}
                        </div>
                      </td>
                      <td className="py-3 px-2">
                        {vis.status === 'completada' || actList.length > 0 ? (
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {actLabel}
                          </span>
                        ) : (
                          <span className="text-slate-400">Pendiente</span>
                        )}
                      </td>
                      <td className="py-3 px-2 text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {vis.durationMinutes || (vis.status === 'completada' ? 25 : 0)} min
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        {vis.status === 'completada' || vis.hasTachuelaPin ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                            <span>Completada</span>
                            {vis.evidenceUrl && (
                              <Camera className="w-3.5 h-3.5 text-slate-400" aria-label="Con foto" />
                            )}
                          </span>
                        ) : vis.status === 'en_visita' ? (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            En curso
                          </span>
                        ) : (
                          <span className="text-slate-400">Pendiente</span>
                        )}
                      </td>
                      <td className="py-3 pl-2 text-right font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {amountVal > 0
                          ? `$${amountVal.toLocaleString('es-EC', { minimumFractionDigits: 2 })}`
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
