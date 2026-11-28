import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeExecutiveSummaryData } from './executiveSummaryEngine';
import {
  loadClientPortfolioFromCache,
  loadReceivableInvoicesFromCache,
} from './commercialIntelligenceEngine';
import { INITIAL_AGENTS_STATE, INITIAL_ALERTS } from '../data/mockData';

describe('executiveSummaryEngine — Validación de métricas del Resumen Ejecutivo', () => {
  const allClients = loadClientPortfolioFromCache();
  const allInvoices = loadReceivableInvoicesFromCache();
  const allAgents = Object.values(INITIAL_AGENTS_STATE);

  it('consolida ventas 12M, mix Latina/Induless (100%), cartera, mora y fuerza de campo sin NaN', () => {
    const summary = computeExecutiveSummaryData({
      scopeLabel: 'Consolidado Nacional',
      scopedClients: allClients,
      scopedInvoices: allInvoices,
      scopedAgents: allAgents,
      operationalAlerts: INITIAL_ALERTS,
      gpsFraudAlerts: [],
      apiSemaphore: 'CONNECTED',
      todayIso: '2026-11-28',
    });

    assert.equal(summary.scopeLabel, 'Consolidado Nacional');
    assert.ok(summary.totalSales12MUsd > 0);
    assert.equal(
      Math.round(summary.latinaSales12MUsd + summary.indulessSales12MUsd),
      Math.round(summary.totalSales12MUsd)
    );
    assert.equal(summary.latinaSharePct + summary.indulessSharePct, 100);
    assert.ok(summary.topProducts12M.length > 0 && summary.topProducts12M.length <= 4);

    assert.ok(summary.totalPortfolioUsd > 0);
    assert.ok(summary.dueSoon0to5Count >= 1);
    assert.ok(summary.dueSoon0to5Usd > 0);
    assert.equal(
      Math.round(summary.currentHealthyUsd + summary.dueSoon0to5Usd + summary.overdueMoraUsd),
      Math.round(summary.totalPortfolioUsd)
    );
    assert.equal(
      summary.currentHealthyPct + summary.dueSoonPct + summary.moraPct,
      100
    );
    assert.ok(summary.priorityInvoices.length > 0);
    // Primera factura prioritaria debe estar en mora si existe mora en cartera
    if (summary.overdueMoraCount > 0) {
      assert.equal(summary.priorityInvoices[0].statusTag, 'MORA');
    }

    assert.equal(summary.totalAgentsCount, allAgents.length);
    assert.equal(summary.onlineAgentsCount, 3);
    assert.equal(summary.totalKmToday, 125.2);
    assert.equal(summary.salesTodayUsd, 15000);
    assert.ok(summary.totalVisitsToday > 0);
    assert.ok(summary.visitCompliancePct >= 0 && summary.visitCompliancePct <= 100);
    assert.equal(summary.executiveRows.length, allAgents.length);
  });

  it('contabiliza correctamente recaudación y recibos PDF emitidos en la fecha actual', () => {
    const todayIso = '2026-11-28';
    const invoicesWithPayment = allInvoices.map((inv, idx) =>
      idx === 0
        ? {
            ...inv,
            followUps: [
              ...inv.followUps,
              {
                id: 'fu-exec-1',
                invoiceId: inv.id,
                status: 'Pago Parcial / Abono' as const,
                promiseDate: todayIso,
                reminderTime: '09:30',
                receiptNumber: 'REC-990',
                committedOrPaidAmountUsd: 2450,
                notes: 'Transferencia confirmada',
                registeredBy: 'Carlos Vera',
                registeredRole: 'EJECUTIVO_VENTAS',
                createdAt: `${todayIso}T14:00:00.000Z`,
                isActualPayment: true,
                officialReceiptCode: 'RC-2026-0099',
              },
            ],
          }
        : inv
    );

    const summary = computeExecutiveSummaryData({
      scopeLabel: 'Zona Norte',
      scopedClients: allClients,
      scopedInvoices: invoicesWithPayment,
      scopedAgents: allAgents,
      operationalAlerts: [],
      gpsFraudAlerts: [],
      apiSemaphore: 'CONNECTED',
      todayIso,
    });

    // $2,450 de recibo registrado hoy + $12,400 cobrados en visitas cerradas hoy
    assert.equal(summary.collectedTodayUsd, 14850);
    assert.equal(summary.receiptsTodayCount, 1);
  });

  it('maneja alcance vacío sin errores ni divisiones por cero (NaN)', () => {
    const summary = computeExecutiveSummaryData({
      scopeLabel: 'Sin resultados',
      scopedClients: [],
      scopedInvoices: [],
      scopedAgents: [],
      operationalAlerts: [],
      gpsFraudAlerts: [],
      apiSemaphore: 'UNCONFIGURED',
    });

    assert.equal(summary.totalSales12MUsd, 0);
    assert.equal(summary.latinaSharePct, 0);
    assert.equal(summary.indulessSharePct, 0);
    assert.equal(summary.totalPortfolioUsd, 0);
    assert.equal(summary.moraPct, 0);
    assert.equal(summary.visitCompliancePct, 0);
    assert.equal(summary.topProducts12M.length, 0);
    assert.equal(summary.priorityInvoices.length, 0);
    assert.equal(summary.executiveRows.length, 0);
  });
});
