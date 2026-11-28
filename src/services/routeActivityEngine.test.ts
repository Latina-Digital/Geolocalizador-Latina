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
});
