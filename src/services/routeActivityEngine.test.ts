import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRouteActivitySubmission,
  extractInitialModalStates,
  formatVisitActivitiesLabel,
  formatVisitPinLabel,
  getVisitActivitiesList,
  getVisitCombinedAmountUsd,
  toggleRouteActivity,
  validateRouteActivityForm,
} from './routeActivityEngine';
import type { ClientVisit } from '../types';
import {
  TEST_CLIENT_PORTFOLIO,
  TEST_RECEIVABLE_INVOICES,
} from './commercialFixtures.test';

const SAMPLE_VISIT: ClientVisit = {
  id: 'vis-test-1',
  name: 'Ferretería El Constructor',
  companyName: 'Ferretería El Constructor S.A.',
  clientRuc: '0991234567001',
  contactPerson: 'Ing. Roberto Chávez',
  phone: '0991234567',
  address: 'Av. Juan Tanca Marengo Km 3.5, Guayaquil',
  lat: -2.155,
  lng: -79.905,
  scheduledTime: '09:30',
  status: 'en_visita',
};

describe('routeActivityEngine — Multi-Actividad (Venta, Cobranza, Visita) y Recibo PDF', () => {
  it('permite selección múltiple en orden canónico y deselección limpia', () => {
    let list = toggleRouteActivity(['VENTA'], 'COBRANZA');
    assert.deepEqual(list, ['VENTA', 'COBRANZA']);

    list = toggleRouteActivity(list, 'VISITA');
    assert.deepEqual(list, ['VENTA', 'COBRANZA', 'VISITA']);

    list = toggleRouteActivity(list, 'VENTA');
    assert.deepEqual(list, ['COBRANZA', 'VISITA']);

    list = toggleRouteActivity(list, 'COBRANZA');
    assert.deepEqual(list, ['VISITA']);

    list = toggleRouteActivity(list, 'VISITA');
    assert.deepEqual(list, []);
  });

  it('valida dinámicamente: si solo selecciona "Visita", exige comentario y evidencia pero NO montos financieros', () => {
    // Sin comentario -> inválido solo por comentario
    const missingComment = validateRouteActivityForm({
      actividades: ['VISITA'],
      venta: { monto: '', numeroPedido: '', modalidadVenta: 'CREDITO', observaciones: '' },
      cobranza: {
        montoCobrado: '',
        numeroRecibo: '',
        metodoPago: 'TRANSFERENCIA',
        observaciones: '',
        whatsappPhone: '',
      },
      visita: { comentario: '   ' },
      evidencePreview: 'data:image/png;base64,abc',
    });
    assert.equal(missingComment.valid, false);
    assert.ok(missingComment.visitaError);
    assert.equal(missingComment.ventaError, null);
    assert.equal(missingComment.cobranzaError, null);

    // Con comentario y evidencia, pero montos vacíos -> VÁLIDO
    const validVisitaOnly = validateRouteActivityForm({
      actividades: ['VISITA'],
      venta: { monto: '', numeroPedido: '', modalidadVenta: 'CREDITO', observaciones: '' },
      cobranza: {
        montoCobrado: '',
        numeroRecibo: '',
        metodoPago: 'TRANSFERENCIA',
        observaciones: '',
        whatsappPhone: '',
      },
      visita: { comentario: 'Cliente revisó catálogo 2026 de perfilería.' },
      evidencePreview: 'data:image/png;base64,abc',
    });
    assert.equal(validVisitaOnly.valid, true);
    assert.equal(validVisitaOnly.generalError, null);
    assert.equal(validVisitaOnly.ventaError, null);
    assert.equal(validVisitaOnly.cobranzaError, null);
    assert.equal(validVisitaOnly.visitaError, null);
  });

  it('bloquea guardar si no hay actividades seleccionadas o si falta algún monto de las actividades activas', () => {
    const noneSelected = validateRouteActivityForm({
      actividades: [],
      venta: { monto: '100', numeroPedido: '', modalidadVenta: 'CREDITO', observaciones: '' },
      cobranza: {
        montoCobrado: '100',
        numeroRecibo: '',
        metodoPago: 'EFECTIVO',
        observaciones: '',
        whatsappPhone: '',
      },
      visita: { comentario: 'ok' },
      evidencePreview: 'https://example.com/foto.jpg',
    });
    assert.equal(noneSelected.valid, false);
    assert.ok(noneSelected.generalError);

    const bothSelectedMissingCobranza = validateRouteActivityForm({
      actividades: ['VENTA', 'COBRANZA'],
      venta: { monto: '3500', numeroPedido: 'PED-1', modalidadVenta: 'CREDITO', observaciones: '' },
      cobranza: {
        montoCobrado: '0',
        numeroRecibo: 'REC-1',
        metodoPago: 'EFECTIVO',
        observaciones: '',
        whatsappPhone: '',
      },
      visita: { comentario: '' },
      evidencePreview: 'https://example.com/foto.jpg',
    });
    assert.equal(bothSelectedMissingCobranza.valid, false);
    assert.equal(bothSelectedMissingCobranza.ventaError, null);
    assert.ok(bothSelectedMissingCobranza.cobranzaError);
  });

  it('separa completamente venta y cobranza al guardar y genera Recibo PDF estrictamente con datos de cobranza', () => {
    const result = buildRouteActivitySubmission({
      visit: SAMPLE_VISIT,
      actividades: ['VENTA', 'COBRANZA'],
      venta: {
        monto: '4200.50',
        numeroPedido: 'PED-2026-101',
        modalidadVenta: 'CREDITO',
        observaciones: '50 quintales varilla corrugada',
      },
      cobranza: {
        montoCobrado: '1350.00',
        numeroRecibo: 'REC-9901',
        metodoPago: 'TRANSFERENCIA',
        observaciones: 'Abono factura 001-002-000451',
        whatsappPhone: '0991234567',
      },
      visita: { comentario: 'No debería guardarse porque Visita no está activa' },
      clientRuc: '0991234567001',
      evidencePreview: 'https://example.com/evidence.jpg',
      evidenceType: 'photo',
      durationMinutes: 35,
      travelMinutesFromPrevious: 15,
      executiveName: 'Carlos Vera',
      correlativeReceiptNumber: 'REC-2026-00042',
    });

    assert.deepEqual(result.updatePayload.actividades, ['VENTA', 'COBRANZA']);
    assert.equal(result.updatePayload.venta?.monto, 4200.5);
    assert.equal(result.updatePayload.venta?.numeroPedido, 'PED-2026-101');
    assert.equal(result.updatePayload.venta?.modalidadVenta, 'CREDITO');

    assert.equal(result.updatePayload.cobranza?.montoCobrado, 1350);
    assert.equal(result.updatePayload.cobranza?.numeroRecibo, 'REC-9901');
    assert.equal(result.updatePayload.cobranza?.metodoPago, 'TRANSFERENCIA');
    assert.equal(result.updatePayload.visita, undefined);

    // Compatibilidad hacia atrás
    assert.equal(result.updatePayload.orderAmount, 4200.5);
    assert.equal(result.updatePayload.collectedAmount, 1350);

    // Recibo PDF generado SOLO con datos de cobranza (nunca 4200.50 ni PED-2026-101)
    assert.ok(result.collectionReceiptPayload);
    assert.equal(result.collectionReceiptPayload?.paidAmountUsd, 1350);
    assert.equal(result.collectionReceiptPayload?.invoiceNumber, 'REC-9901');
    assert.equal(result.collectionReceiptPayload?.paymentMethod, 'TRANSFERENCIA');
    assert.equal(result.collectionReceiptPayload?.receiptNumber, 'REC-2026-00042');
    assert.match(result.collectionReceiptPayload?.observations || '', /Abono factura/);

    // Etiquetas multi-actividad
    const mergedVisit: ClientVisit = { ...SAMPLE_VISIT, ...result.updatePayload, status: 'completada' };
    assert.equal(formatVisitActivitiesLabel(mergedVisit), 'Venta + Cobranza');
    assert.equal(formatVisitPinLabel(mergedVisit), 'VENTA + COBRANZA');
    assert.equal(getVisitCombinedAmountUsd(mergedVisit), 5550.5);

    // Rehidratación fiel de estados separados
    const rehydrated = extractInitialModalStates(mergedVisit);
    assert.deepEqual(rehydrated.actividades, ['VENTA', 'COBRANZA']);
    assert.equal(rehydrated.venta.monto, '4200.5');
    assert.equal(rehydrated.cobranza.montoCobrado, '1350');
  });

  it('NO dispara recibo PDF cuando solo se guarda "Visita" o "Venta" y mantiene compatibilidad con registros legados', () => {
    const visitaOnly = buildRouteActivitySubmission({
      visit: SAMPLE_VISIT,
      actividades: ['VISITA'],
      venta: { monto: '999', numeroPedido: 'PED-X', modalidadVenta: 'CREDITO', observaciones: '' },
      cobranza: {
        montoCobrado: '888',
        numeroRecibo: 'REC-X',
        metodoPago: 'EFECTIVO',
        observaciones: '',
        whatsappPhone: '',
      },
      visita: { comentario: 'Visita de fidelización y entrega de muestras.' },
      evidencePreview: 'https://example.com/local.jpg',
      evidenceType: 'photo',
      durationMinutes: 20,
      travelMinutesFromPrevious: 10,
      executiveName: 'Carlos Vera',
    });

    assert.deepEqual(visitaOnly.updatePayload.actividades, ['VISITA']);
    assert.equal(visitaOnly.updatePayload.venta, undefined);
    assert.equal(visitaOnly.updatePayload.cobranza, undefined);
    assert.equal(visitaOnly.updatePayload.orderAmount, undefined);
    assert.equal(visitaOnly.updatePayload.collectedAmount, undefined);
    assert.equal(visitaOnly.updatePayload.visita?.comentario, 'Visita de fidelización y entrega de muestras.');
    assert.equal(visitaOnly.collectionReceiptPayload, null);

    const savedVisita: ClientVisit = { ...SAMPLE_VISIT, ...visitaOnly.updatePayload, status: 'completada' };
    assert.equal(formatVisitActivitiesLabel(savedVisita), 'Visita');
    assert.equal(formatVisitPinLabel(savedVisita), 'VISITA');
    assert.equal(getVisitCombinedAmountUsd(savedVisita), 0);

    // Compatibilidad hacia atrás con registro legado sin `actividades[]`
    const legacyVisit: ClientVisit = {
      ...SAMPLE_VISIT,
      status: 'completada',
      activityType: 'COBRANZA',
      collectedAmount: 12400,
    };
    assert.deepEqual(getVisitActivitiesList(legacyVisit), ['COBRANZA']);
    assert.equal(formatVisitActivitiesLabel(legacyVisit), 'Cobranza');
    assert.equal(getVisitCombinedAmountUsd(legacyVisit), 12400);
  });

  it('expone las 5 actividades del rol ejecutivo (Venta/Pedido, Cotización/Proforma, Cobranza, Capacitación, Negociación) con selección múltiple', async () => {
    const engine = await import('./routeActivityEngine');

    assert.deepEqual(
      engine.EXECUTIVE_VISIT_ACTIVITY_OPTIONS.map((o) => o.label),
      ['Venta/Pedido', 'Cotización/Proforma', 'Cobranza', 'Capacitación', 'Negociación']
    );

    // Selección múltiple combinada respetando orden canónico
    let selected = toggleRouteActivity(['VENTA'], 'NEGOCIACION');
    selected = toggleRouteActivity(selected, 'COTIZACION_PROFORMA');
    selected = toggleRouteActivity(selected, 'CAPACITACION');
    assert.deepEqual(selected, [
      'VENTA',
      'COTIZACION_PROFORMA',
      'CAPACITACION',
      'NEGOCIACION',
    ]);

    assert.equal(
      formatVisitActivitiesLabel({ actividades: selected }),
      'Venta + Cotización/Proforma + Capacitación + Negociación'
    );
    assert.equal(
      formatVisitPinLabel({ actividades: selected }),
      'VENTA + COTIZACIÓN + CAPACITACIÓN + NEGOCIACIÓN'
    );

    // Venta/Cotización + Cobranza separan montos sin mezclarlos
    const dual = engine.buildProductionVisitFinancialFields({
      actividades: ['COTIZACION_PROFORMA', 'COBRANZA', 'NEGOCIACION'],
      amountInput: '3200.50',
      collectionAmountInput: '850.25',
      docNumber: 'DOC-2026-88',
      paymentMethod: 'TRANSFERENCIA',
      notes: 'Cotización anual + abono pendiente',
      phone: '0991234567',
    });
    assert.equal(dual.activityType, 'COTIZACION_PROFORMA');
    assert.equal(dual.orderAmount, 3200.5);
    assert.equal(dual.collectedAmount, 850.25);
    assert.equal(dual.cobranza?.montoCobrado, 850.25);

    // Solo Capacitación omite montos financieros y forma de pago
    const trainingOnly = engine.buildProductionVisitFinancialFields({
      actividades: ['CAPACITACION'],
      amountInput: '2450.00',
      docNumber: 'DOC-1',
      paymentMethod: 'CREDITO',
      notes: 'Capacitación técnica de soldadura',
    });
    assert.equal(trainingOnly.activityType, 'CAPACITACION');
    assert.equal(trainingOnly.orderAmount, undefined);
    assert.equal(trainingOnly.collectedAmount, undefined);
    assert.equal(trainingOnly.paymentMethod, undefined);

    // Rehidratación de visita previa con Capacitación + Negociación
    const rehydrated = engine.extractExecutiveInitialActivities({
      actividades: ['CAPACITACION', 'NEGOCIACION'],
    });
    assert.deepEqual(rehydrated, ['CAPACITACION', 'NEGOCIACION']);
  });

  it('filtra facturas pendientes para cobro en visita, calcula saldo actualizado y sincroniza cartera y cupo del cliente', async () => {
    const engine = await import('./routeActivityEngine');
    const commercial = await import('./commercialIntelligenceEngine');

    const invoices = TEST_RECEIVABLE_INVOICES;
    const clients = TEST_CLIENT_PORTFOLIO;

    // 1. Filtra y prioriza facturas pendientes del cliente por RUC
    const eligible = engine.findEligibleInvoicesForVisit(invoices, {
      executiveId: 'exec-test-1',
      clientRuc: '0992348192001',
      clientName: 'Ferretería El Tornillo Cía. Ltda.',
    });
    assert.ok(eligible.matchingClientInvoices.length >= 2);
    assert.equal(eligible.matchingClientInvoices[0].invoiceNumber, 'FAC-001-002-0090105');

    const targetInvoice = eligible.matchingClientInvoices[0]; // Saldo inicial $10,450.00
    assert.equal(targetInvoice.pendingBalanceUsd, 10450);

    // 2. Vista previa de abono parcial ($4,450.00) -> saldo nuevo $6,000.00
    const partialPreview = engine.computeInvoiceCollectionPreview(targetInvoice, '4450.00');
    assert.equal(partialPreview.paidAmountUsd, 4450);
    assert.equal(partialPreview.newBalanceUsd, 6000);
    assert.equal(partialPreview.isFullSettlement, false);
    assert.equal(partialPreview.exceedsBalance, false);
    assert.equal(partialPreview.managementStatus, 'Pago Parcial / Abono');

    // 3. Vista previa que supera el saldo -> exceedsBalance = true
    const overPreview = engine.computeInvoiceCollectionPreview(targetInvoice, '12000');
    assert.equal(overPreview.exceedsBalance, true);

    // 4. Construcción de campos financieros de visita con factura seleccionada
    const visitFields = engine.buildProductionVisitFinancialFields({
      actividades: ['COBRANZA'],
      amountInput: '4450.00',
      docNumber: '',
      paymentMethod: 'TRANSFERENCIA',
      notes: 'Abono parcial cobrado en visita',
      selectedInvoice: targetInvoice,
    });
    assert.equal(visitFields.cobranza?.invoiceId, targetInvoice.id);
    assert.equal(visitFields.cobranza?.invoiceNumber, 'FAC-001-002-0090105');
    assert.equal(visitFields.cobranza?.invoiceNewBalanceUsd, 6000);
    assert.equal(visitFields.resolvedDocNumber, 'FAC-001-002-0090105');

    // 5. Sincronización completa de factura + cartera comercial (cupo disponible del cliente)
    const followUpParams = engine.buildInvoiceFollowUpFromVisitCollection({
      invoice: targetInvoice,
      paidAmountUsd: 4450,
      paymentMethod: 'TRANSFERENCIA',
      receiptNumber: 'COMP-VIS-551',
      notes: 'Abono parcial cobrado en visita',
    });
    const { updatedInvoices, targetInvoice: updatedTarget } =
      commercial.applyInvoiceFollowUpToCollection(invoices, {
        ...followUpParams,
        registeredBy: 'Carlos Vera',
        registeredRole: 'VENDEDOR',
      });

    assert.ok(updatedTarget);
    assert.equal(updatedTarget?.pendingBalanceUsd, 6000);
    assert.equal(updatedTarget?.appliedCreditsUsd, 6850);
    assert.equal(updatedTarget?.followUps[0].status, 'Pago Parcial / Abono');

    const clientBefore = clients.find((c) => c.id === targetInvoice.clientId)!;
    const updatedClients = commercial.applyCollectionPaymentToClientPortfolio(
      clients,
      updatedInvoices,
      updatedTarget!,
      4450
    );
    const clientAfter = updatedClients.find((c) => c.id === targetInvoice.clientId)!;
    assert.equal(
      clientAfter.saldoDisponibleUsd,
      Math.min(clientBefore.cupoCreditoUsd, Number((clientBefore.saldoDisponibleUsd + 4450).toFixed(2)))
    );
  });
});
