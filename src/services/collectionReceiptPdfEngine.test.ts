import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyInvoiceFollowUpToCollection } from './commercialIntelligenceEngine';
import {
  TEST_CLIENT_PORTFOLIO,
  TEST_RECEIVABLE_INVOICES,
} from './commercialFixtures.test';
import {
  CHEQUE_LEGAL_DISCLAIMER,
  CORPORATE_FOOTER_NOTE,
  buildCollectionReceiptFilename,
  buildCollectionReceiptHtml,
  buildReceiptPayloadFromFollowUp,
  createCollectionReceiptJsPdf,
  formatCorrelativeReceiptNumber,
} from './collectionReceiptPdfEngine';

describe('collectionReceiptPdfEngine — Forma de Pago, Recálculo de Saldo y Recibo Oficial PDF Industrial Latina', () => {
  it('formatea numeración correlativa REC-YYYY-00001 y nombre de archivo Recibo_Cobranza_[N_Factura]_[YYYYMMDD].pdf', () => {
    assert.equal(formatCorrelativeReceiptNumber(2026, 1), 'REC-2026-00001');
    assert.equal(formatCorrelativeReceiptNumber(2026, 42), 'REC-2026-00042');

    const filename = buildCollectionReceiptFilename('FAC-001-002-0089412', '2026-11-26');
    assert.equal(filename, 'Recibo_Cobranza_FAC-001-002-0089412_20261126.pdf');
  });

  it('recalcula saldos en Pago Parcial / Abono con Cheque Posfechado y preserva saldos en seguimiento sin cobro', () => {
    const initialInv = TEST_RECEIVABLE_INVOICES[0]; // FAC-001-002-0089412: orig 18400, credits 3200, pending 15200
    assert.equal(initialInv.pendingBalanceUsd, 15200);

    // 1. Seguimiento sin cobro real no debe descontar saldo
    const noPayRes = applyInvoiceFollowUpToCollection(TEST_RECEIVABLE_INVOICES, {
      invoiceId: initialInv.id,
      status: 'Contactado - Promesa de Pago',
      promiseDate: '2026-11-28',
      reminderTime: '11:00',
      receiptNumber: 'GES-1001',
      committedOrPaidAmountUsd: 5000,
      notes: 'Cliente promete abonar el viernes.',
      paymentMethod: 'TRANSFERENCIA',
      isActualPayment: false,
      registeredBy: 'Carlos Vera',
      registeredRole: 'EJECUTIVO_VENTAS',
    });

    assert.equal(noPayRes.targetInvoice?.appliedCreditsUsd, 3200);
    assert.equal(noPayRes.targetInvoice?.pendingBalanceUsd, 15200);
    assert.equal(noPayRes.createdFollowUp.isActualPayment, false);

    // 2. Pago Parcial / Abono con Cheque Posfechado descuenta saldo y guarda snapshot
    const chequeRes = applyInvoiceFollowUpToCollection(TEST_RECEIVABLE_INVOICES, {
      invoiceId: initialInv.id,
      status: 'Pago Parcial / Abono',
      promiseDate: '2026-12-05',
      reminderTime: '09:30',
      receiptNumber: 'CHQ-00458912',
      committedOrPaidAmountUsd: 4200,
      notes: 'Cheque posfechado entregado por gerencia financiera.',
      paymentMethod: 'CHEQUE',
      bankName: 'Banco Pichincha',
      checkNumber: '00458912',
      checkDate: '2026-12-05',
      checkType: 'POSFECHADO',
      isActualPayment: true,
      officialReceiptCode: 'REC-2026-00001',
      clientCode: TEST_CLIENT_PORTFOLIO[1].codigoLatinaSoft,
      clientAddress: TEST_CLIENT_PORTFOLIO[1].direccion,
      registeredBy: 'Carlos Vera',
      registeredRole: 'EJECUTIVO_VENTAS',
    });

    assert.ok(chequeRes.targetInvoice);
    assert.equal(chequeRes.targetInvoice.appliedCreditsUsd, 7400);
    assert.equal(chequeRes.targetInvoice.pendingBalanceUsd, 11000);
    assert.equal(chequeRes.createdFollowUp.paymentMethod, 'CHEQUE');
    assert.equal(chequeRes.createdFollowUp.bankName, 'Banco Pichincha');
    assert.equal(chequeRes.createdFollowUp.checkNumber, '00458912');
    assert.equal(chequeRes.createdFollowUp.checkType, 'POSFECHADO');
    assert.equal(chequeRes.createdFollowUp.officialReceiptCode, 'REC-2026-00001');
    assert.equal(chequeRes.createdFollowUp.previousAppliedCreditsUsd, 3200);
    assert.equal(chequeRes.createdFollowUp.newPendingBalanceUsd, 11000);

    // 3. Cobro Total / Cancelado liquida saldo a $0.00
    const totalRes = applyInvoiceFollowUpToCollection(chequeRes.updatedInvoices, {
      invoiceId: initialInv.id,
      status: 'Cobro Total / Cancelado',
      promiseDate: '2026-11-26',
      reminderTime: '12:00',
      receiptNumber: 'SPI-998877',
      committedOrPaidAmountUsd: 11000,
      notes: 'Cancelación total vía transferencia SPI.',
      paymentMethod: 'TRANSFERENCIA',
      bankName: 'Banco Guayaquil',
      isActualPayment: true,
      officialReceiptCode: 'REC-2026-00002',
      registeredBy: 'Carlos Vera',
      registeredRole: 'EJECUTIVO_VENTAS',
    });

    assert.equal(totalRes.targetInvoice?.appliedCreditsUsd, 18400);
    assert.equal(totalRes.targetInvoice?.pendingBalanceUsd, 0);
  });

  it('genera plantilla HTML corporativa y documento jsPDF válido con todos los bloques y nota legal de cheque', () => {
    const inv = TEST_RECEIVABLE_INVOICES[0];
    const cli = TEST_CLIENT_PORTFOLIO.find((c) => c.id === inv.clientId);
    const { createdFollowUp, targetInvoice } = applyInvoiceFollowUpToCollection(
      TEST_RECEIVABLE_INVOICES,
      {
        invoiceId: inv.id,
        status: 'Pago Parcial / Abono',
        promiseDate: '2026-12-05',
        reminderTime: '10:30',
        receiptNumber: 'CHQ-00458912',
        committedOrPaidAmountUsd: 2500,
        notes: 'Acuerdo firmado en oficina central del cliente.',
        paymentMethod: 'CHEQUE',
        bankName: 'Banco del Pacífico',
        checkNumber: '00458912',
        checkDate: '2026-12-05',
        checkType: 'POSFECHADO',
        isActualPayment: true,
        officialReceiptCode: 'REC-2026-00007',
        clientCode: cli?.codigoLatinaSoft,
        clientAddress: cli?.direccion,
        registeredBy: 'Ing. Roberto Alcívar',
        registeredRole: 'ADMINISTRADOR',
      }
    );

    assert.ok(targetInvoice);
    const payload = buildReceiptPayloadFromFollowUp({
      invoice: targetInvoice,
      followUp: createdFollowUp,
      clientCode: cli?.codigoLatinaSoft,
      clientAddress: cli?.direccion,
    });

    const html = buildCollectionReceiptHtml(payload);
    assert.ok(html.includes('INDUSTRIAL LATINA'));
    assert.ok(html.includes('Soluciones Integrales para la Construcción'));
    assert.ok(html.includes('Matriz Guayaquil — Parque Industrial Latina'));
    assert.ok(html.includes('RECIBO OFICIAL DE COBRANZA'));
    assert.ok(html.includes('REC-2026-00007'));
    assert.ok(html.includes(targetInvoice.invoiceNumber));
    assert.ok(html.includes(targetInvoice.clientRuc));
    assert.ok(html.includes('Banco del Pacífico'));
    assert.ok(html.includes('00458912'));
    assert.ok(html.includes('Posfechado'));
    assert.ok(html.includes(CHEQUE_LEGAL_DISCLAIMER));
    assert.ok(html.includes('Acuerdo firmado en oficina central del cliente.'));
    assert.ok(html.includes('Recibido por (Ejecutivo Industrial Latina)'));
    assert.ok(html.includes('Entregado por (Cliente — Nombre, Cédula y Sello)'));
    assert.ok(html.includes(CORPORATE_FOOTER_NOTE));

    const pdfDoc = createCollectionReceiptJsPdf(payload, null);
    const rawPdf = pdfDoc.output();
    assert.ok(rawPdf.startsWith('%PDF-'), 'Debe generar un documento PDF válido con cabecera %PDF-');
    assert.ok(rawPdf.length > 2000, 'El PDF generado debe contener el contenido completo del recibo');
  });
});
