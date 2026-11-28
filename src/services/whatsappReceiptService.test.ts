import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LANDLINE_WARNING_LABEL,
  buildWhatsAppReceiptMessage,
  buildWhatsAppWebUrl,
  enviarPorWhatsAppCloudAPI,
  normalizeEcuadorWhatsAppPhone,
} from './whatsappReceiptService';
import { CollectionReceiptPayload } from './collectionReceiptPdfEngine';
import { getDefaultSysConfig } from './latinaApiEngine';

const SAMPLE_CHEQUE_PAYLOAD: CollectionReceiptPayload = {
  receiptNumber: 'REC-2026-00018',
  registeredAtLabel: '26/11/2026 14:35:00',
  registeredDateIso: '2026-11-26',
  clientName: 'Constructora & Estructuras Metálicas Andina S.A.',
  clientRuc: '0991122334001',
  clientCode: 'CLI-LAT-00412',
  clientAddress: 'Parque Industrial Guayaquil',
  executiveName: 'Ing. Roberto Alcívar',
  managementStatus: 'Pago Parcial / Abono',
  invoiceNumber: 'FAC-001-002-0089412',
  originalAmountUsd: 18400,
  previousAppliedCreditsUsd: 3200,
  paidAmountUsd: 2000,
  newPendingBalanceUsd: 13200,
  paymentMethod: 'CHEQUE',
  bankName: 'Banco Pichincha',
  checkNumber: '00458912',
  checkDate: '2026-12-26',
  checkType: 'POSFECHADO',
  observations: 'Abono con cheque posfechado.',
};

describe('whatsappReceiptService — Normalización Ecuador (+593), Plantilla y Cloud API', () => {
  it('normaliza celulares ecuatorianos con espacios, guiones, paréntesis y prefijo 09 a 5939...', () => {
    const r1 = normalizeEcuadorWhatsAppPhone('099-123-4567');
    assert.equal(r1.isMobileValid, true);
    assert.equal(r1.isLandline, false);
    assert.equal(r1.normalizedDigits, '593991234567');
    assert.equal(r1.displayFormatted, '+593 99 123 4567');
    assert.equal(r1.warningMessage, null);

    const r2 = normalizeEcuadorWhatsAppPhone('(+593) 098 765 4321');
    assert.equal(r2.isMobileValid, true);
    assert.equal(r2.normalizedDigits, '593987654321');

    const r3 = normalizeEcuadorWhatsAppPhone('+593 99 445 8822');
    assert.equal(r3.isMobileValid, true);
    assert.equal(r3.normalizedDigits, '593994458822');
  });

  it('detecta teléfonos fijos de Ecuador (04, 5934, 5932, 02) y vacíos mostrando la advertencia ámbar exacta', () => {
    for (const landline of ['+593 4 239 8812', '04-288-3105', '59322456789', '(02) 290-1122', '']) {
      const res = normalizeEcuadorWhatsAppPhone(landline);
      assert.equal(res.isMobileValid, false, `Expected invalid mobile for "${landline}"`);
      assert.equal(res.warningMessage, LANDLINE_WARNING_LABEL);
    }

    assert.equal(normalizeEcuadorWhatsAppPhone('+593 4 239 8812').isLandline, true);
    assert.equal(normalizeEcuadorWhatsAppPhone('').status, 'EMPTY');
  });

  it('genera la plantilla exacta de WhatsApp con detalle de pago condicional y URL wa.me codificada', () => {
    const msgCheque = buildWhatsAppReceiptMessage(
      SAMPLE_CHEQUE_PAYLOAD,
      'Ing. Gonzalo Morales (Jefe de Compras)'
    );

    assert.match(msgCheque, /Estimado\/a \*Ing\. Gonzalo Morales \(Jefe de Compras\)\*,/);
    assert.match(msgCheque, /\*INDUSTRIAL LATINA\* le confirma el registro de su cobranza:/);
    assert.match(msgCheque, /• \*Recibo N°:\* REC-2026-00018/);
    assert.match(msgCheque, /• \*Factura:\* FAC-001-002-0089412/);
    assert.match(msgCheque, /• \*Fecha:\* 26\/11\/2026 14:35/);
    assert.match(msgCheque, /• \*Monto Recibido:\* \$2,000\.00 USD/);
    assert.match(msgCheque, /• \*Forma de Pago:\* Cheque/);
    assert.match(msgCheque, /• \*Detalle de Pago:\* Banco Pichincha · Cheque N° 00458912/);
    assert.doesNotMatch(msgCheque, /Banco Banco/);
    assert.match(msgCheque, /• \*Nuevo Saldo Pendiente:\* \$13,200\.00 USD/);
    assert.match(msgCheque, /• \*Ejecutivo:\* Ing\. Roberto Alcívar/);
    assert.match(msgCheque, /Adjunto remitimos su \*Recibo Oficial de Cobranza en formato PDF\*\./);
    assert.match(
      msgCheque,
      /_Todo pago está sujeto a verificación por el departamento de Cobranza de Industrial Latina\._/
    );

    const waUrl = buildWhatsAppWebUrl('593991234567', msgCheque);
    assert.ok(waUrl.startsWith('https://wa.me/593991234567?text='));
    assert.equal(decodeURIComponent(waUrl.split('?text=')[1]), msgCheque);

    // En efectivo sin comprobante no debe duplicar línea vacía de Detalle de Pago
    const msgEfectivo = buildWhatsAppReceiptMessage({
      ...SAMPLE_CHEQUE_PAYLOAD,
      paymentMethod: 'EFECTIVO',
      bankName: undefined,
      checkNumber: undefined,
      checkDate: undefined,
      referenceOrReceiptNumber: undefined,
    });
    assert.doesNotMatch(msgEfectivo, /Detalle de Pago:/);
    assert.match(msgEfectivo, /Estimado\/a \*Constructora & Estructuras Metálicas Andina S\.A\.\*,/);
  });

  it('enviarPorWhatsAppCloudAPI omite el envío limpio cuando TIC tiene desactivada la API', async () => {
    const cfg = { ...getDefaultSysConfig(), whatsappCloudApiEnabled: false };
    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    const res = await enviarPorWhatsAppCloudAPI('0991234567', blob, SAMPLE_CHEQUE_PAYLOAD, {
      sysConfig: cfg,
    });
    assert.equal(res.ok, false);
    assert.equal(res.skipped, true);
  });
});
