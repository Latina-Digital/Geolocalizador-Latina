/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor Corporativo de Generación de Recibo Oficial de Cobranza (PDF + Impresión A4)
 * para Industrial Latina S.A. (GEO LATINA).
 *
 * - Paleta limpia apta para impresión: fondo blanco (#FFFFFF), azul pizarra oscuro (#0F172A)
 *   y acentos ámbar/dorado corporativo (#D97706), sin fondos oscuros que desperdicien tinta.
 * - Renderizado garantizado del logotipo oficial de Industrial Latina (soporta imagen cargada
 *   en configuración UI con respaldo vectorial oficial en alta resolución).
 * - Numeración correlativa automática persistente (ej. REC-2026-00001).
 */

import { jsPDF } from 'jspdf';
import type {
  CollectionCheckType,
  CollectionFollowUpEntry,
  CollectionManagementStatus,
  CollectionPaymentMethod,
  ReceivableInvoiceRecord,
} from './commercialIntelligenceEngine';

export const COLLECTION_RECEIPT_SEQ_STORAGE_KEY = 'geolatina_collection_receipt_seq_v1';

export const CHEQUE_LEGAL_DISCLAIMER =
  'Recibido salvo buen cobro. Sujeto a verificación y efectivización bancaria.';

export const CORPORATE_FOOTER_NOTE =
  'Documento generado electrónicamente desde GEO LATINA. Todo pago debe ser reportado y validado por el departamento de Cobranza de Industrial Latina.';

export interface CollectionReceiptPayload {
  receiptNumber: string; // Ej: REC-2026-00001
  registeredAtLabel: string; // Ej: 26/11/2026 12:30:15
  registeredDateIso: string; // YYYY-MM-DD
  // Bloque 1: Cliente y Ejecutivo
  clientName: string;
  clientRuc: string;
  clientCode?: string;
  clientAddress?: string;
  executiveName: string;
  managementStatus: CollectionManagementStatus;
  // Bloque 2: Factura y Saldos
  invoiceNumber: string;
  originalAmountUsd: number;
  previousAppliedCreditsUsd: number;
  paidAmountUsd: number;
  newPendingBalanceUsd: number;
  promiseDate?: string;
  reminderTime?: string;
  // Bloque 3: Forma de Pago
  paymentMethod: CollectionPaymentMethod;
  bankName?: string;
  referenceOrReceiptNumber?: string;
  checkNumber?: string;
  checkDate?: string;
  checkType?: CollectionCheckType;
  // Bloque 4: Observaciones
  observations: string;
}

export function formatCorrelativeReceiptNumber(year: number, sequence: number): string {
  const safeYear = Number.isFinite(year) ? Math.floor(year) : new Date().getFullYear();
  const safeSeq = Math.max(1, Math.floor(sequence));
  return `REC-${safeYear}-${String(safeSeq).padStart(5, '0')}`;
}

export function generateNextCorrelativeReceiptNumber(now: Date = new Date()): string {
  const year = now.getFullYear();
  let nextSeq = 1;

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(COLLECTION_RECEIPT_SEQ_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { year?: number; lastSeq?: number };
        if (parsed.year === year && typeof parsed.lastSeq === 'number' && parsed.lastSeq >= 0) {
          nextSeq = parsed.lastSeq + 1;
        }
      }
      window.localStorage.setItem(
        COLLECTION_RECEIPT_SEQ_STORAGE_KEY,
        JSON.stringify({ year, lastSeq: nextSeq })
      );
    } catch {
      nextSeq = Math.max(1, Math.floor(Date.now() % 99999));
    }
  }

  return formatCorrelativeReceiptNumber(year, nextSeq);
}

export function buildCollectionReceiptFilename(
  invoiceNumber: string,
  dateInput: Date | string = new Date()
): string {
  const cleanInvoice = (invoiceNumber || 'SIN-FACTURA')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-');

  let yyyymmdd: string;
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateInput)) {
    yyyymmdd = dateInput.slice(0, 10).replace(/-/g, '');
  } else {
    const d = dateInput instanceof Date ? dateInput : new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    yyyymmdd = `${y}${m}${day}`;
  }

  return `Recibo_Cobranza_${cleanInvoice}_${yyyymmdd}.pdf`;
}

export function formatPaymentMethodLabel(method: CollectionPaymentMethod): string {
  switch (method) {
    case 'EFECTIVO':
      return 'Efectivo';
    case 'TRANSFERENCIA':
      return 'Transferencia';
    case 'CHEQUE':
      return 'Cheque';
  }
}

export function formatCheckTypeLabel(checkType?: CollectionCheckType): string {
  return checkType === 'POSFECHADO' ? 'Posfechado' : 'Al día';
}

export function formatUsdCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildReceiptPayloadFromFollowUp(params: {
  invoice: ReceivableInvoiceRecord;
  followUp: CollectionFollowUpEntry;
  clientCode?: string;
  clientAddress?: string;
}): CollectionReceiptPayload {
  const { invoice, followUp, clientCode, clientAddress } = params;
  const paidAmount = Math.max(0, Number(followUp.committedOrPaidAmountUsd) || 0);
  const newPending =
    typeof followUp.newPendingBalanceUsd === 'number'
      ? followUp.newPendingBalanceUsd
      : invoice.pendingBalanceUsd;
  const previousApplied =
    typeof followUp.previousAppliedCreditsUsd === 'number'
      ? followUp.previousAppliedCreditsUsd
      : Math.max(0, Number((invoice.appliedCreditsUsd - paidAmount).toFixed(2)));

  const dateIso = /^\d{4}-\d{2}-\d{2}/.test(followUp.createdAt)
    ? followUp.createdAt.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  return {
    receiptNumber:
      followUp.officialReceiptCode ||
      followUp.receiptNumber ||
      formatCorrelativeReceiptNumber(new Date().getFullYear(), 1),
    registeredAtLabel: followUp.createdAt || new Date().toLocaleString('es-EC'),
    registeredDateIso: dateIso,
    clientName: invoice.clientName,
    clientRuc: invoice.clientRuc,
    clientCode: followUp.clientCode || clientCode,
    clientAddress: followUp.clientAddress || clientAddress,
    executiveName: followUp.registeredBy || invoice.executiveName,
    managementStatus: followUp.status,
    invoiceNumber: invoice.invoiceNumber,
    originalAmountUsd: invoice.originalAmountUsd,
    previousAppliedCreditsUsd: previousApplied,
    paidAmountUsd: paidAmount,
    newPendingBalanceUsd: newPending,
    promiseDate: followUp.promiseDate,
    reminderTime: followUp.reminderTime,
    paymentMethod: followUp.paymentMethod || 'EFECTIVO',
    bankName: followUp.bankName,
    referenceOrReceiptNumber:
      followUp.receiptNumber && followUp.receiptNumber !== 'S/N'
        ? followUp.receiptNumber
        : undefined,
    checkNumber: followUp.checkNumber,
    checkDate: followUp.checkDate,
    checkType: followUp.checkType,
    observations: followUp.notes || 'Sin observaciones adicionales.',
  };
}

/**
 * Construye el SVG vectorial oficial de Industrial Latina sobre fondo blanco (apto para impresión).
 */
export function buildOfficialIndustrialLatinaSvgMarkup(): string {
  const gearTeethCount = 20;
  const cx = 60;
  const cy = 54;
  const outerR = 32;
  const innerR = 27.5;
  const points: string[] = [];
  const totalSteps = gearTeethCount * 2;
  for (let i = 0; i < totalSteps; i++) {
    const angle = (i * Math.PI * 2) / totalSteps - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    points.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  points.push('Z');
  const rosettePath = points.join(' ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="Industrial Latina">
    <path d="M 46 72 L 28 110 L 40 105 L 48 114 L 58 79 Z" fill="#D32F2F" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
    <path d="M 74 72 L 92 110 L 80 105 L 72 114 L 62 79 Z" fill="#D32F2F" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
    <path d="${rosettePath}" fill="#0F3568" stroke="#0F172A" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="${cx}" cy="${cy}" r="22.5" fill="none" stroke="#FFFFFF" stroke-width="1.6"/>
    <circle cx="${cx}" cy="${cy}" r="18.5" fill="#F5B700" stroke="#0F3568" stroke-width="1.5"/>
    <path d="M 53 43 H 60.5 V 59 H 69 V 65 H 53 Z" fill="#0F3568"/>
  </svg>`;
}

/**
 * Convierte el logo oficial (personalizado del administrador o emblema oficial SVG)
 * a PNG Data URL para incrustarlo de forma segura y nítida en jsPDF.
 */
async function resolveLogoPngDataUrl(customLogoUrlOrBase64?: string): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const tryLoadToCanvas = (src: string): Promise<string | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      const timer = window.setTimeout(() => resolve(null), 2500);

      img.onload = () => {
        window.clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          const targetW = 240;
          const targetH = Math.max(80, Math.round((img.naturalHeight / (img.naturalWidth || 1)) * targetW));
          canvas.width = targetW;
          canvas.height = Math.min(240, targetH);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };

      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };

      img.src = src;
    });

  if (customLogoUrlOrBase64 && customLogoUrlOrBase64.trim().length > 0) {
    const customPng = await tryLoadToCanvas(customLogoUrlOrBase64.trim());
    if (customPng) return customPng;
  }

  const svgMarkup = buildOfficialIndustrialLatinaSvgMarkup();
  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  return tryLoadToCanvas(svgDataUrl);
}

/**
 * Dibuja el emblema vectorial de respaldo de Industrial Latina directamente en jsPDF
 * si el entorno no permite renderizar canvas/imágenes.
 */
function drawFallbackVectorEmblemInJsPdf(doc: jsPDF, x: number, y: number, size: number): void {
  const cx = x + size / 2;
  const cy = y + size * 0.44;
  const rOuter = size * 0.34;
  const rInner = size * 0.23;

  // Cintas rojas inferiores
  doc.setFillColor(211, 47, 47);
  doc.triangle(cx - rInner * 0.6, cy + rInner * 0.6, cx - rOuter * 0.9, y + size, cx - rInner * 0.1, y + size * 0.92, 'F');
  doc.triangle(cx + rInner * 0.6, cy + rInner * 0.6, cx + rOuter * 0.9, y + size, cx + rInner * 0.1, y + size * 0.92, 'F');

  // Escarapela azul corporativa
  doc.setFillColor(15, 53, 104);
  doc.circle(cx, cy, rOuter, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.5);
  doc.circle(cx, cy, rOuter * 0.8, 'S');

  // Medallón dorado con "L"
  doc.setFillColor(245, 183, 0);
  doc.circle(cx, cy, rInner, 'F');
  doc.setTextColor(15, 53, 104);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('L', cx, cy + 1.5, { align: 'center' });
}

/**
 * Construye el documento jsPDF A4 vertical limpio (fondo blanco, acentos #0F172A y #D97706).
 */
export function createCollectionReceiptJsPdf(
  payload: CollectionReceiptPayload,
  logoPngDataUrl?: string | null
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 210;
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182mm

  // Fondo blanco puro para impresión nítida
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageW, 297, 'F');

  // Franja superior delgada corporativa (azul pizarra + ámbar) sin desperdiciar tinta
  doc.setFillColor(15, 23, 42);
  doc.rect(marginX, 11, contentW * 0.68, 1.8, 'F');
  doc.setFillColor(217, 119, 6);
  doc.rect(marginX + contentW * 0.68, 11, contentW * 0.32, 1.8, 'F');

  // =========================================================================
  // ENCABEZADO CORPORATIVO
  // =========================================================================
  const headerTopY = 17;

  // Izquierda: Logo oficial + Razón Social + Matriz
  const logoSize = 20;
  if (logoPngDataUrl) {
    try {
      doc.addImage(logoPngDataUrl, 'PNG', marginX, headerTopY, logoSize, logoSize);
    } catch {
      drawFallbackVectorEmblemInJsPdf(doc, marginX, headerTopY, logoSize);
    }
  } else {
    drawFallbackVectorEmblemInJsPdf(doc, marginX, headerTopY, logoSize);
  }

  const brandTextX = marginX + logoSize + 4;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('INDUSTRIAL LATINA', brandTextX, headerTopY + 6);

  doc.setTextColor(217, 119, 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text('Soluciones Integrales para la Construcción', brandTextX, headerTopY + 11.2);

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text('Matriz Guayaquil — Parque Industrial Latina', brandTextX, headerTopY + 16);
  doc.text('Departamento de Cartera y Cobranzas · GEO LATINA', brandTextX, headerTopY + 20.2);

  // Derecha: Caja destacada con bordes sutiles en azul pizarra y ámbar
  const boxW = 74;
  const boxX = pageW - marginX - boxW;
  const boxH = 26;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.roundedRect(boxX, headerTopY - 1, boxW, boxH, 2.2, 2.2, 'S');

  // Línea superior ámbar dentro de la caja
  doc.setFillColor(217, 119, 6);
  doc.rect(boxX + 0.5, headerTopY - 0.5, boxW - 1, 1.2, 'F');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('RECIBO OFICIAL DE COBRANZA', boxX + boxW / 2, headerTopY + 5.5, { align: 'center' });

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.text(
    'Comprobante de Gestión y Recaudación — GEO LATINA',
    boxX + boxW / 2,
    headerTopY + 9.5,
    { align: 'center' }
  );

  // Línea divisoria sutil
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(boxX + 4, headerTopY + 11.8, boxX + boxW - 4, headerTopY + 11.8);

  doc.setTextColor(217, 119, 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(`N° ${payload.receiptNumber}`, boxX + boxW / 2, headerTopY + 17.5, { align: 'center' });

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(`Fecha y hora: ${payload.registeredAtLabel}`, boxX + boxW / 2, headerTopY + 22.3, {
    align: 'center',
  });

  // Divisor inferior del encabezado
  let y = headerTopY + boxH + 4;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageW - marginX, y);

  // =========================================================================
  // BLOQUE 1 — DATOS DEL CLIENTE Y EJECUTIVO
  // =========================================================================
  y += 6;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('1. DATOS DEL CLIENTE Y EJECUTIVO RECAUDADOR', marginX, y);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.6);
  doc.line(marginX, y + 1.5, marginX + 68, y + 1.5);

  y += 4.5;
  const b1Height = 29;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, y, contentW, b1Height, 2, 2, 'S');

  const colLeftX = marginX + 4;
  const colRightX = marginX + contentW * 0.56;

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.text('RAZÓN SOCIAL DEL CLIENTE:', colLeftX, y + 5.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  const wrappedClient = doc.splitTextToSize(payload.clientName, contentW * 0.5);
  doc.text(wrappedClient[0] || payload.clientName, colLeftX, y + 10.2);

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.text('RUC / IDENTIFICACIÓN:', colRightX, y + 5.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text(payload.clientRuc, colRightX, y + 10.2);

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.text('CÓDIGO CLIENTE:', colLeftX, y + 16);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.text(payload.clientCode || 'No registrado', colLeftX + 27, y + 16);

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.text('DIRECCIÓN:', colLeftX, y + 21.2);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  const wrappedAddr = doc.splitTextToSize(
    payload.clientAddress || 'Guayaquil — Ecuador',
    contentW * 0.44
  );
  doc.text(wrappedAddr[0] || 'Guayaquil — Ecuador', colLeftX + 19, y + 21.2);

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.text('EJECUTIVO RECAUDADOR:', colRightX, y + 16);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(payload.executiveName, colRightX, y + 20.5);

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.text('ESTADO DE GESTIÓN:', colRightX, y + 25.5);
  doc.setTextColor(217, 119, 6);
  doc.setFont('helvetica', 'bold');
  doc.text(payload.managementStatus, colRightX + 31, y + 25.5);

  // =========================================================================
  // BLOQUE 2 — DETALLE DE LA COBRANZA Y FACTURA
  // =========================================================================
  y += b1Height + 8;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('2. DETALLE DE LA COBRANZA Y FACTURA', marginX, y);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.6);
  doc.line(marginX, y + 1.5, marginX + 60, y + 1.5);

  y += 4.5;
  // Cabecera de tabla (fondo gris muy tenue para ahorro de tinta)
  const tableHeaderH = 8.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(marginX, y, contentW, tableHeaderH, 'FD');

  const col1 = marginX + 3; // N° Factura
  const col2 = marginX + 62; // Valor Original (right)
  const col3 = marginX + 98; // Abonos Ant. (right)
  const col4 = marginX + 140; // Monto Cobrado (right)
  const col5 = marginX + contentW - 3; // Nuevo Saldo (right)

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text('N° DE FACTURA', col1, y + 5.5);
  doc.text('VALOR ORIGINAL', col2, y + 5.5, { align: 'right' });
  doc.text('ABONOS / NC ANT.', col3, y + 5.5, { align: 'right' });
  doc.text('MONTO COBRADO', col4, y + 5.5, { align: 'right' });
  doc.text('NUEVO SALDO', col5, y + 5.5, { align: 'right' });

  // Fila de valores
  y += tableHeaderH;
  const tableRowH = 11.5;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.rect(marginX, y, contentW, tableRowH, 'S');

  // Celda resaltada suavemente para el Monto Cobrado (ámbar muy pálido)
  doc.setFillColor(255, 251, 235);
  doc.rect(marginX + 104, y + 0.2, 39, tableRowH - 0.4, 'F');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(payload.invoiceNumber, col1, y + 7.2);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(formatUsdCurrency(payload.originalAmountUsd), col2, y + 7.2, { align: 'right' });
  doc.text(formatUsdCurrency(payload.previousAppliedCreditsUsd), col3, y + 7.2, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(formatUsdCurrency(payload.paidAmountUsd), col4, y + 7.4, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(payload.newPendingBalanceUsd <= 0 ? 22 : 217, payload.newPendingBalanceUsd <= 0 ? 163 : 119, payload.newPendingBalanceUsd <= 0 ? 74 : 6);
  doc.text(formatUsdCurrency(payload.newPendingBalanceUsd), col5, y + 7.2, { align: 'right' });

  y += tableRowH;

  // Promesa discreta para saldo restante si aplica
  if (payload.newPendingBalanceUsd > 0 && payload.promiseDate) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    const reminderPart = payload.reminderTime ? ` (${payload.reminderTime})` : '';
    doc.text(
      `Compromiso / recordatorio para saldo restante (${formatUsdCurrency(payload.newPendingBalanceUsd)}): ${payload.promiseDate}${reminderPart}`,
      marginX,
      y + 5
    );
    y += 7;
  } else if (payload.newPendingBalanceUsd <= 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(22, 163, 74);
    doc.text('Factura cancelada en su totalidad (Saldo pendiente: $0.00).', marginX, y + 5);
    y += 7;
  } else {
    y += 2;
  }

  // =========================================================================
  // BLOQUE 3 — IDENTIFICACIÓN DE FORMA DE PAGO (DESTACADO)
  // =========================================================================
  y += 6;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('3. IDENTIFICACIÓN DE FORMA DE PAGO', marginX, y);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.6);
  doc.line(marginX, y + 1.5, marginX + 58, y + 1.5);

  y += 4.5;
  const isCheque = payload.paymentMethod === 'CHEQUE';
  const b3Height = isCheque ? 40 : 28;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.roundedRect(marginX, y, contentW, b3Height, 2, 2, 'S');

  // Fila de casillas visuales [X] EFECTIVO   [ ] TRANSFERENCIA   [ ] CHEQUE
  const methods: Array<{ key: CollectionPaymentMethod; label: string; xOffset: number }> = [
    { key: 'EFECTIVO', label: 'EFECTIVO', xOffset: 6 },
    { key: 'TRANSFERENCIA', label: 'TRANSFERENCIA', xOffset: 64 },
    { key: 'CHEQUE', label: 'CHEQUE', xOffset: 132 },
  ];

  const checkBoxY = y + 6;
  for (const m of methods) {
    const bx = marginX + m.xOffset;
    const checked = payload.paymentMethod === m.key;

    doc.setDrawColor(checked ? 217 : 148, checked ? 119 : 163, checked ? 6 : 184);
    doc.setLineWidth(checked ? 0.6 : 0.35);
    if (checked) {
      doc.setFillColor(255, 251, 235);
      doc.rect(bx, checkBoxY, 4.5, 4.5, 'FD');
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('X', bx + 2.25, checkBoxY + 3.4, { align: 'center' });
    } else {
      doc.rect(bx, checkBoxY, 4.5, 4.5, 'S');
    }

    doc.setFont('helvetica', checked ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(checked ? 15 : 100, checked ? 23 : 116, checked ? 42 : 139);
    doc.text(m.label, bx + 7, checkBoxY + 3.5);
  }

  // Línea separadora interna
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(marginX + 4, y + 13.5, pageW - marginX - 4, y + 13.5);

  // Desglose condicional de los datos de pago
  const detailY = y + 19.5;
  doc.setFontSize(8);

  if (payload.paymentMethod === 'EFECTIVO') {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.text('Confirmación:', colLeftX, detailY);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Recepción en efectivo por ${formatUsdCurrency(payload.paidAmountUsd)} USD.`,
      colLeftX + 24,
      detailY
    );

    if (payload.referenceOrReceiptNumber) {
      doc.setFont('helvetica', 'bold');
      doc.text('N° Comprobante / Retención:', colLeftX, detailY + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.text(payload.referenceOrReceiptNumber, colLeftX + 44, detailY + 5.5);
    }
  } else if (payload.paymentMethod === 'TRANSFERENCIA') {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.text('Banco Emisor / Destino:', colLeftX, detailY);
    doc.setFont('helvetica', 'normal');
    doc.text(payload.bankName || 'No especificado', colLeftX + 37, detailY);

    doc.setFont('helvetica', 'bold');
    doc.text('N° Comprobante / Referencia SPI:', colLeftX, detailY + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.text(payload.referenceOrReceiptNumber || 'No especificado', colLeftX + 51, detailY + 5.5);
  } else {
    // CHEQUE
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.text('Banco Emisor:', colLeftX, detailY);
    doc.setFont('helvetica', 'normal');
    doc.text(payload.bankName || 'No especificado', colLeftX + 24, detailY);

    doc.setFont('helvetica', 'bold');
    doc.text('N° de Cheque:', colRightX, detailY);
    doc.setFont('helvetica', 'normal');
    doc.text(payload.checkNumber || 'No especificado', colRightX + 24, detailY);

    doc.setFont('helvetica', 'bold');
    doc.text('Fecha de Cheque:', colLeftX, detailY + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `${payload.checkDate || payload.registeredDateIso} (${formatCheckTypeLabel(payload.checkType)})`,
      colLeftX + 28,
      detailY + 5.5
    );

    if (payload.referenceOrReceiptNumber) {
      doc.setFont('helvetica', 'bold');
      doc.text('Comp. / Retención:', colRightX, detailY + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.text(payload.referenceOrReceiptNumber, colRightX + 30, detailY + 5.5);
    }

    // Nota legal destacada para cheque
    const legalBoxY = detailY + 9;
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX + 4, legalBoxY, contentW - 8, 8, 1.5, 1.5, 'FD');

    doc.setTextColor(146, 64, 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.text(`NOTA LEGAL: ${CHEQUE_LEGAL_DISCLAIMER}`, marginX + 7, legalBoxY + 5.1);
  }

  // =========================================================================
  // BLOQUE 4 — OBSERVACIONES Y ACUERDOS
  // =========================================================================
  y += b3Height + 8;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('4. OBSERVACIONES Y ACUERDOS CON EL CLIENTE', marginX, y);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.6);
  doc.line(marginX, y + 1.5, marginX + 72, y + 1.5);

  y += 4.5;
  const obsLines = doc.splitTextToSize(
    payload.observations || 'Sin observaciones adicionales.',
    contentW - 8
  );
  const obsBoxH = Math.max(20, Math.min(44, obsLines.length * 4.8 + 8));
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, y, contentW, obsBoxH, 2, 2, 'S');

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(obsLines.slice(0, 8), marginX + 4, y + 6);

  // =========================================================================
  // PIE DE PÁGINA Y FIRMAS
  // =========================================================================
  const signaturesY = Math.max(y + obsBoxH + 26, 238);
  const sigLineW = 74;
  const leftSigX = marginX + 6;
  const rightSigX = pageW - marginX - sigLineW - 6;

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.line(leftSigX, signaturesY, leftSigX + sigLineW, signaturesY);
  doc.line(rightSigX, signaturesY, rightSigX + sigLineW, signaturesY);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('Recibido por (Ejecutivo Industrial Latina)', leftSigX + sigLineW / 2, signaturesY + 5, {
    align: 'center',
  });
  doc.text('Entregado por (Cliente — Nombre, Cédula y Sello)', rightSigX + sigLineW / 2, signaturesY + 5, {
    align: 'center',
  });

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text(payload.executiveName, leftSigX + sigLineW / 2, signaturesY + 9.5, { align: 'center' });
  doc.text(payload.clientName.slice(0, 44), rightSigX + sigLineW / 2, signaturesY + 9.5, {
    align: 'center',
  });

  // Pie de página corporativo en letra pequeña
  const footerY = 278;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(marginX, footerY - 4, pageW - marginX, footerY - 4);

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  const footerLines = doc.splitTextToSize(CORPORATE_FOOTER_NOTE, contentW);
  doc.text(footerLines, pageW / 2, footerY, { align: 'center' });

  doc.setTextColor(148, 163, 184);
  doc.setFontSize(6.6);
  doc.text(
    `INDUSTRIAL LATINA S.A. · Recibo ${payload.receiptNumber} · Factura ${payload.invoiceNumber}`,
    pageW / 2,
    footerY + 8,
    { align: 'center' }
  );

  return doc;
}

export interface GeneratedCollectionReceiptPdfAsset {
  filename: string;
  blob: Blob;
  file: File;
}

/**
 * Genera el Recibo Oficial de Cobranza en formato PDF como Blob y File real (`application/pdf`),
 * reutilizable tanto para descarga directa como para envío por WhatsApp (Web Share / Cloud API).
 */
export async function generateCollectionReceiptPdfAsset(
  payload: CollectionReceiptPayload,
  customLogoUrlOrBase64?: string
): Promise<GeneratedCollectionReceiptPdfAsset> {
  const filename = buildCollectionReceiptFilename(payload.invoiceNumber, payload.registeredDateIso);
  const logoPngDataUrl = await resolveLogoPngDataUrl(customLogoUrlOrBase64);
  const doc = createCollectionReceiptJsPdf(payload, logoPngDataUrl);
  const blob = doc.output('blob');
  const file =
    typeof File !== 'undefined'
      ? new File([blob], filename, { type: 'application/pdf', lastModified: Date.now() })
      : (blob as unknown as File);

  return { filename, blob, file };
}

/**
 * Dispara la descarga local de un Blob PDF sin abrir popups.
 */
export function triggerPdfBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // noop
    }
  }, 15000);
}

/**
 * Descarga automáticamente el PDF del Recibo de Cobranza con nombre estándar corporativo.
 */
export async function downloadCollectionReceiptPdf(
  payload: CollectionReceiptPayload,
  customLogoUrlOrBase64?: string
): Promise<string> {
  const asset = await generateCollectionReceiptPdfAsset(payload, customLogoUrlOrBase64);
  triggerPdfBlobDownload(asset.blob, asset.filename);
  return asset.filename;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Construye la plantilla HTML A4 vertical limpia (fondo blanco, acentos #0F172A y #D97706)
 * lista para impresión directa desde navegador sin abrir popups bloqueados.
 */
export function buildCollectionReceiptHtml(
  payload: CollectionReceiptPayload,
  customLogoUrlOrBase64?: string
): string {
  const hasCustomLogo = Boolean(customLogoUrlOrBase64 && customLogoUrlOrBase64.trim().length > 0);
  const svgFallback = buildOfficialIndustrialLatinaSvgMarkup();
  const logoMarkup = hasCustomLogo
    ? `<img src="${escapeHtml(customLogoUrlOrBase64!.trim())}" alt="Industrial Latina" style="width:68px;height:68px;object-fit:contain;" />`
    : `<div style="width:68px;height:68px;display:flex;align-items:center;justify-content:center;">${svgFallback}</div>`;

  const checkBox = (method: CollectionPaymentMethod, label: string) => {
    const active = payload.paymentMethod === method;
    return `<div style="display:inline-flex;align-items:center;gap:8px;margin-right:28px;font-size:12px;font-weight:${
      active ? '700' : '500'
    };color:${active ? '#0F172A' : '#64748B'};">
      <span style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:3px;border:1.5px solid ${
        active ? '#D97706' : '#94A3B8'
      };background:${active ? '#FFFBEB' : '#FFFFFF'};color:#0F172A;font-size:11px;font-weight:800;">
        ${active ? 'X' : '&nbsp;'}
      </span>
      <span>${label}</span>
    </div>`;
  };

  let paymentDetailsHtml = '';
  if (payload.paymentMethod === 'EFECTIVO') {
    paymentDetailsHtml = `
      <div style="font-size:12px;color:#1E293B;line-height:1.6;">
        <div><strong>Confirmación:</strong> Recepción en efectivo por <strong>${formatUsdCurrency(payload.paidAmountUsd)} USD</strong>.</div>
        ${
          payload.referenceOrReceiptNumber
            ? `<div><strong>N° de Comprobante Interno / Retención:</strong> ${escapeHtml(payload.referenceOrReceiptNumber)}</div>`
            : ''
        }
      </div>`;
  } else if (payload.paymentMethod === 'TRANSFERENCIA') {
    paymentDetailsHtml = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;font-size:12px;color:#1E293B;">
        <div><strong>Banco Emisor / Destino:</strong> ${escapeHtml(payload.bankName || 'No especificado')}</div>
        <div><strong>N° Comprobante / Referencia SPI:</strong> ${escapeHtml(payload.referenceOrReceiptNumber || 'No especificado')}</div>
      </div>`;
  } else {
    paymentDetailsHtml = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;font-size:12px;color:#1E293B;">
        <div><strong>Banco Emisor:</strong> ${escapeHtml(payload.bankName || 'No especificado')}</div>
        <div><strong>N° de Cheque:</strong> ${escapeHtml(payload.checkNumber || 'No especificado')}</div>
        <div><strong>Fecha de Cheque:</strong> ${escapeHtml(payload.checkDate || payload.registeredDateIso)} (${formatCheckTypeLabel(payload.checkType)})</div>
        ${
          payload.referenceOrReceiptNumber
            ? `<div><strong>Comp. / Retención:</strong> ${escapeHtml(payload.referenceOrReceiptNumber)}</div>`
            : ''
        }
      </div>
      <div style="margin-top:10px;padding:8px 12px;border-radius:6px;border:1px solid #D97706;background:#FFFBEB;color:#92400E;font-size:11.5px;font-weight:700;">
        NOTA LEGAL: ${CHEQUE_LEGAL_DISCLAIMER}
      </div>`;
  }

  const promiseNoteHtml =
    payload.newPendingBalanceUsd > 0 && payload.promiseDate
      ? `<p style="margin:8px 0 0 0;font-size:11px;color:#64748B;">Compromiso / recordatorio para el saldo restante (${formatUsdCurrency(payload.newPendingBalanceUsd)}): <strong>${escapeHtml(payload.promiseDate)}</strong>${payload.reminderTime ? ` (${escapeHtml(payload.reminderTime)})` : ''}</p>`
      : payload.newPendingBalanceUsd <= 0
      ? `<p style="margin:8px 0 0 0;font-size:11px;color:#15803D;font-weight:600;">Factura cancelada en su totalidad (Saldo pendiente: $0.00).</p>`
      : '';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Recibo Oficial de Cobranza ${escapeHtml(payload.receiptNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #FFFFFF;
      color: #0F172A;
      font-family: 'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      max-width: 780px;
      margin: 0 auto;
      background: #FFFFFF;
    }
    .top-bar {
      display: flex;
      height: 5px;
      margin-bottom: 14px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 14px;
      border-bottom: 1px solid #CBD5E1;
    }
    .section-title {
      margin: 18px 0 8px 0;
      font-size: 11.5px;
      font-weight: 800;
      color: #0F172A;
      letter-spacing: 0.04em;
      padding-bottom: 4px;
      border-bottom: 2px solid #D97706;
      display: inline-block;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    th {
      background: #F8FAFC;
      color: #0F172A;
      font-size: 10.5px;
      font-weight: 700;
      padding: 8px 10px;
      border: 1px solid #0F172A;
      text-align: left;
    }
    td {
      padding: 10px;
      border: 1px solid #CBD5E1;
    }
    .num { text-align: right; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="top-bar">
      <div style="width:68%;background:#0F172A;"></div>
      <div style="width:32%;background:#D97706;"></div>
    </div>

    <div class="header">
      <div style="display:flex;align-items:center;gap:12px;">
        ${logoMarkup}
        <div>
          <div style="font-size:19px;font-weight:800;color:#0F172A;letter-spacing:0.02em;">INDUSTRIAL LATINA</div>
          <div style="font-size:11.5px;font-weight:700;color:#D97706;">Soluciones Integrales para la Construcción</div>
          <div style="font-size:11px;color:#475569;margin-top:3px;">Matriz Guayaquil — Parque Industrial Latina</div>
          <div style="font-size:10.5px;color:#64748B;">Departamento de Cartera y Cobranzas · GEO LATINA</div>
        </div>
      </div>

      <div style="min-width:260px;border:1.5px solid #0F172A;border-top:4px solid #D97706;border-radius:8px;padding:10px 14px;text-align:center;">
        <div style="font-size:12.5px;font-weight:800;color:#0F172A;">RECIBO OFICIAL DE COBRANZA</div>
        <div style="font-size:9.5px;color:#64748B;margin-top:2px;">Comprobante de Gestión y Recaudación — GEO LATINA</div>
        <div style="margin:7px 0;border-top:1px solid #E2E8F0;"></div>
        <div style="font-size:16px;font-weight:800;color:#D97706;font-family:monospace;">N° ${escapeHtml(payload.receiptNumber)}</div>
        <div style="font-size:10.5px;color:#334155;margin-top:3px;">Fecha y hora: ${escapeHtml(payload.registeredAtLabel)}</div>
      </div>
    </div>

    <div class="section-title">1. DATOS DEL CLIENTE Y EJECUTIVO</div>
    <div style="border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;display:grid;grid-template-columns:1.25fr 1fr;gap:8px 18px;font-size:12px;">
      <div>
        <div style="font-size:10px;font-weight:700;color:#64748B;">RAZÓN SOCIAL</div>
        <div style="font-weight:700;color:#0F172A;font-size:13px;margin-top:2px;">${escapeHtml(payload.clientName)}</div>
      </div>
      <div>
        <div style="font-size:10px;font-weight:700;color:#64748B;">RUC</div>
        <div style="font-weight:700;color:#0F172A;font-family:monospace;margin-top:2px;">${escapeHtml(payload.clientRuc)}</div>
      </div>
      <div>
        <div style="font-size:10px;font-weight:700;color:#64748B;">CÓDIGO DE CLIENTE</div>
        <div style="color:#1E293B;margin-top:2px;">${escapeHtml(payload.clientCode || 'No registrado')}</div>
      </div>
      <div>
        <div style="font-size:10px;font-weight:700;color:#64748B;">EJECUTIVO RECAUDADOR</div>
        <div style="font-weight:700;color:#0F172A;margin-top:2px;">${escapeHtml(payload.executiveName)}</div>
      </div>
      <div>
        <div style="font-size:10px;font-weight:700;color:#64748B;">DIRECCIÓN</div>
        <div style="color:#1E293B;margin-top:2px;">${escapeHtml(payload.clientAddress || 'Guayaquil — Ecuador')}</div>
      </div>
      <div>
        <div style="font-size:10px;font-weight:700;color:#64748B;">ESTADO DE GESTIÓN REGISTRADA</div>
        <div style="font-weight:700;color:#D97706;margin-top:2px;">${escapeHtml(payload.managementStatus)}</div>
      </div>
    </div>

    <div class="section-title">2. DETALLE DE LA COBRANZA Y FACTURA</div>
    <table>
      <thead>
        <tr>
          <th>N° DE FACTURA</th>
          <th class="num">VALOR ORIGINAL</th>
          <th class="num">ABONOS / NC ANT.</th>
          <th class="num">MONTO COBRADO</th>
          <th class="num">NUEVO SALDO</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="font-family:monospace;font-weight:700;">${escapeHtml(payload.invoiceNumber)}</td>
          <td class="num">${formatUsdCurrency(payload.originalAmountUsd)}</td>
          <td class="num">${formatUsdCurrency(payload.previousAppliedCreditsUsd)}</td>
          <td class="num" style="background:#FFFBEB;font-weight:800;font-size:14px;color:#0F172A;">${formatUsdCurrency(payload.paidAmountUsd)}</td>
          <td class="num" style="font-weight:800;color:${payload.newPendingBalanceUsd <= 0 ? '#15803D' : '#D97706'};">${formatUsdCurrency(payload.newPendingBalanceUsd)}</td>
        </tr>
      </tbody>
    </table>
    ${promiseNoteHtml}

    <div class="section-title">3. IDENTIFICACIÓN DE FORMA DE PAGO</div>
    <div style="border:1.5px solid #0F172A;border-radius:8px;padding:12px 14px;">
      <div style="padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid #E2E8F0;">
        ${checkBox('EFECTIVO', 'EFECTIVO')}
        ${checkBox('TRANSFERENCIA', 'TRANSFERENCIA')}
        ${checkBox('CHEQUE', 'CHEQUE')}
      </div>
      ${paymentDetailsHtml}
    </div>

    <div class="section-title">4. OBSERVACIONES Y ACUERDOS</div>
    <div style="border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;min-height:56px;font-size:12px;color:#1E293B;line-height:1.55;">
      ${escapeHtml(payload.observations || 'Sin observaciones adicionales.')}
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:64px;padding:0 16px;">
      <div style="text-align:center;">
        <div style="border-top:1.5px solid #0F172A;padding-top:6px;font-size:11.5px;font-weight:700;color:#0F172A;">
          Recibido por (Ejecutivo Industrial Latina)
        </div>
        <div style="font-size:11px;color:#475569;margin-top:3px;">${escapeHtml(payload.executiveName)}</div>
      </div>
      <div style="text-align:center;">
        <div style="border-top:1.5px solid #0F172A;padding-top:6px;font-size:11.5px;font-weight:700;color:#0F172A;">
          Entregado por (Cliente — Nombre, Cédula y Sello)
        </div>
        <div style="font-size:11px;color:#475569;margin-top:3px;">${escapeHtml(payload.clientName)}</div>
      </div>
    </div>

    <div style="margin-top:36px;padding-top:10px;border-top:1px solid #E2E8F0;text-align:center;font-size:10px;color:#64748B;line-height:1.5;">
      ${CORPORATE_FOOTER_NOTE}
    </div>
  </div>
</body>
</html>`;
}

/**
 * Imprime el Recibo Oficial de Cobranza mediante un iframe oculto (compatible con iframes y sin window.open).
 */
export function printCollectionReceipt(
  payload: CollectionReceiptPayload,
  customLogoUrlOrBase64?: string
): void {
  if (typeof document === 'undefined') return;
  const html = buildCollectionReceiptHtml(payload, customLogoUrlOrBase64);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentWindow?.document;
  if (!frameDoc) {
    document.body.removeChild(iframe);
    return;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // Fallback silencioso si el entorno embebido restringe print()
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    }
  }, 250);
}
