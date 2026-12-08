/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor puro de Registro Multi-Actividad en Ruta (Venta de Pedido, Cobranza / Cobro y Visita)
 * para GEO LATINA — Industrial Latina S.A.
 *
 * - Mantiene estado, validación y persistencia completamente independientes por actividad.
 * - Preserva compatibilidad total con registros legados que solo contienen `activityType`.
 * - Construye el Recibo Oficial de Cobranza PDF usando estrictamente los datos del bloque `cobranza`.
 */

import type {
  ActivityType,
  ClientVisit,
  PaymentMethod,
  RouteActivityKind,
  VisitCollectionRecord,
  VisitCommentRecord,
  VisitSaleRecord,
} from '../types';
import type { CollectionPaymentMethod } from './commercialIntelligenceEngine';
import type { CollectionReceiptPayload } from './collectionReceiptPdfEngine';

export const ROUTE_ACTIVITY_ORDER: RouteActivityKind[] = ['VENTA', 'COBRANZA', 'VISITA'];

export interface VentaFormState {
  monto: string;
  numeroPedido: string;
  modalidadVenta: PaymentMethod;
  observaciones: string;
}

export interface CobranzaFormState {
  montoCobrado: string;
  numeroRecibo: string;
  metodoPago: PaymentMethod;
  observaciones: string;
  whatsappPhone: string;
}

export interface VisitaFormState {
  comentario: string;
}

export interface RouteActivityFormValidationInput {
  actividades: RouteActivityKind[];
  venta: VentaFormState;
  cobranza: CobranzaFormState;
  visita: VisitaFormState;
  evidencePreview: string | null;
}

export interface RouteActivityValidationResult {
  valid: boolean;
  generalError: string | null;
  evidenceError: string | null;
  ventaError: string | null;
  cobranzaError: string | null;
  visitaError: string | null;
}

export interface RouteActivityUpdatePayload {
  activityType: ActivityType;
  actividades: RouteActivityKind[];
  venta?: VisitSaleRecord;
  cobranza?: VisitCollectionRecord;
  visita?: VisitCommentRecord;
  orderAmount?: number;
  collectedAmount?: number;
  invoiceOrReceiptNumber?: string;
  paymentMethod?: PaymentMethod;
  clientRuc?: string;
  notes?: string;
  evidenceUrl?: string;
  evidenceType?: 'photo' | 'video';
  durationMinutes?: number;
  travelMinutesFromPrevious?: number;
}

/**
 * Activa o desactiva una actividad manteniendo orden canónico (VENTA, COBRANZA, VISITA).
 */
export function toggleRouteActivity(
  current: RouteActivityKind[],
  target: RouteActivityKind
): RouteActivityKind[] {
  const exists = current.includes(target);
  const next = exists ? current.filter((item) => item !== target) : [...current, target];
  return ROUTE_ACTIVITY_ORDER.filter((kind) => next.includes(kind));
}

/**
 * Valida únicamente los campos obligatorios correspondientes a las actividades seleccionadas
 * y la evidencia obligatoria del punto.
 */
export function validateRouteActivityForm(
  input: RouteActivityFormValidationInput
): RouteActivityValidationResult {
  const { actividades, venta, cobranza, visita, evidencePreview } = input;
  let generalError: string | null = null;
  let evidenceError: string | null = null;
  let ventaError: string | null = null;
  let cobranzaError: string | null = null;
  let visitaError: string | null = null;

  if (!Array.isArray(actividades) || actividades.length === 0) {
    generalError = 'Seleccione al menos una actividad realizada en el punto para poder guardar.';
  }

  if (actividades.includes('VENTA')) {
    const parsedSale = Number.parseFloat(venta.monto);
    if (!Number.isFinite(parsedSale) || parsedSale <= 0) {
      ventaError = 'Ingrese un Monto del Pedido ($ USD) válido mayor a 0.';
    }
  }

  if (actividades.includes('COBRANZA')) {
    const parsedCollection = Number.parseFloat(cobranza.montoCobrado);
    if (!Number.isFinite(parsedCollection) || parsedCollection <= 0) {
      cobranzaError = 'Ingrese un Monto Cobrado ($ USD) válido mayor a 0.';
    }
  }

  if (actividades.includes('VISITA')) {
    if (!visita.comentario || visita.comentario.trim().length === 0) {
      visitaError = 'Ingrese el comentario obligatorio de la visita realizada.';
    }
  }

  if (!evidencePreview || evidencePreview.trim().length === 0) {
    evidenceError =
      'Es obligatorio adjuntar una fotografía o video como evidencia de la actividad.';
  }

  const valid =
    !generalError && !evidenceError && !ventaError && !cobranzaError && !visitaError;

  return {
    valid,
    generalError,
    evidenceError,
    ventaError,
    cobranzaError,
    visitaError,
  };
}

/**
 * Extrae la lista normalizada de actividades realizadas en una visita,
 * soportando tanto registros nuevos (`actividades[]`) como registros legados (`activityType`).
 */
export function getVisitActivitiesList(visit?: Partial<ClientVisit> | null): RouteActivityKind[] {
  if (!visit) return [];

  if (Array.isArray(visit.actividades) && visit.actividades.length > 0) {
    return ROUTE_ACTIVITY_ORDER.filter((k) => visit.actividades!.includes(k));
  }

  const inferred: RouteActivityKind[] = [];
  if (visit.venta || visit.activityType === 'VENTA') {
    inferred.push('VENTA');
  }
  if (visit.cobranza || visit.activityType === 'COBRANZA') {
    inferred.push('COBRANZA');
  }
  if (
    visit.visita ||
    visit.activityType === 'VISITA' ||
    visit.activityType === 'VISITA_TECNICA' ||
    visit.activityType === 'SEGUIMIENTO' ||
    visit.activityType === 'POSTVENTA'
  ) {
    inferred.push('VISITA');
  }

  return ROUTE_ACTIVITY_ORDER.filter((k) => inferred.includes(k));
}

export function getRouteActivityDisplayName(kind: RouteActivityKind): string {
  switch (kind) {
    case 'VENTA':
      return 'Venta';
    case 'COBRANZA':
      return 'Cobranza';
    case 'VISITA':
      return 'Visita';
  }
}

/**
 * Devuelve la etiqueta legible combinada de todas las actividades realizadas
 * (ej. "Venta + Cobranza", "Venta + Visita", "Visita", etc.) con compatibilidad hacia atrás.
 */
export function formatVisitActivitiesLabel(visit?: Partial<ClientVisit> | null): string {
  if (!visit) return 'Gestión Comercial';

  if (Array.isArray(visit.actividades) && visit.actividades.length > 0) {
    const ordered = ROUTE_ACTIVITY_ORDER.filter((k) => visit.actividades!.includes(k));
    if (ordered.length > 0) {
      return ordered.map(getRouteActivityDisplayName).join(' + ');
    }
  }

  switch (visit.activityType) {
    case 'VENTA':
      return 'Venta';
    case 'COBRANZA':
      return 'Cobranza';
    case 'VISITA':
      return 'Visita';
    case 'COTIZACION_PROFORMA':
      return 'Cotización / Proforma';
    case 'VISITA_TECNICA':
      return 'Visita Técnica';
    case 'POSTVENTA':
      return 'Postventa';
    case 'SEGUIMIENTO':
      return 'Seguimiento';
    default:
      return visit.status === 'completada' ? 'Gestión Completada' : 'Pendiente';
  }
}

/**
 * Etiqueta compacta en mayúsculas para la tachuela (pin) del mapa.
 */
export function formatVisitPinLabel(visit?: Partial<ClientVisit> | null): string {
  if (!visit) return 'SEGUIMIENTO';
  if (Array.isArray(visit.actividades) && visit.actividades.length > 0) {
    const ordered = ROUTE_ACTIVITY_ORDER.filter((k) => visit.actividades!.includes(k));
    if (ordered.length > 0) {
      return ordered
        .map((k) => (k === 'VENTA' ? 'VENTA' : k === 'COBRANZA' ? 'COBRANZA' : 'VISITA'))
        .join(' + ');
    }
  }
  switch (visit.activityType) {
    case 'VENTA':
      return 'VENTA';
    case 'COBRANZA':
      return 'COBRANZA';
    case 'VISITA':
    case 'VISITA_TECNICA':
      return 'VISITA';
    case 'COTIZACION_PROFORMA':
      return 'COTIZACIÓN';
    case 'POSTVENTA':
      return 'POSTVENTA';
    default:
      return 'SEGUIMIENTO';
  }
}

/**
 * Suma segura de los montos financieros de la visita (Venta + Cobranza).
 * Si la visita solo tiene "Visita", retorna 0.
 */
export function getVisitCombinedAmountUsd(visit?: Partial<ClientVisit> | null): number {
  if (!visit) return 0;
  const hasStructured = Boolean(visit.venta || visit.cobranza || visit.visita);
  if (hasStructured) {
    const sale = Number(visit.venta?.monto) || 0;
    const coll = Number(visit.cobranza?.montoCobrado) || 0;
    return Number((sale + coll).toFixed(2));
  }
  const legacySale = Number(visit.orderAmount) || 0;
  const legacyColl = Number(visit.collectedAmount) || 0;
  return Number((legacySale + legacyColl).toFixed(2));
}

export function mapPaymentMethodToCollectionMethod(
  method?: PaymentMethod
): CollectionPaymentMethod {
  if (method === 'EFECTIVO') return 'EFECTIVO';
  if (method === 'CHEQUE') return 'CHEQUE';
  return 'TRANSFERENCIA';
}

export function formatEcuadorDateTimeLabel(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

/**
 * Construye el payload oficial de Recibo de Cobranza PDF usando ESTRICTAMENTE los datos
 * del bloque `cobranza` (nunca mezcla montos ni documentos del bloque de Venta).
 */
export function buildCollectionReceiptPayloadFromVisit(params: {
  visit: ClientVisit;
  cobranza: VisitCollectionRecord;
  executiveName: string;
  clientRucOverride?: string;
  now?: Date;
}): CollectionReceiptPayload {
  const { visit, cobranza, executiveName, clientRucOverride, now = new Date() } = params;
  const paidAmount = Math.max(0, Number(cobranza.montoCobrado) || 0);
  const receiptNumber =
    (cobranza.receiptNumber || '').trim() ||
    (cobranza.numeroRecibo || '').trim() ||
    `REC-${now.getFullYear()}-${String(Math.floor(10000 + Math.random() * 89999))}`;
  const registeredDateIso =
    cobranza.registeredDateIso || now.toISOString().slice(0, 10);
  const registeredAtLabel =
    cobranza.registeredAtLabel || formatEcuadorDateTimeLabel(now);

  const referenceDoc = (cobranza.numeroRecibo || '').trim() || receiptNumber;

  return {
    receiptNumber,
    registeredAtLabel,
    registeredDateIso,
    clientName: visit.companyName || visit.name,
    clientRuc: (clientRucOverride || visit.clientRuc || '0992348192001').trim(),
    clientCode: (clientRucOverride || visit.clientRuc || '').trim() || undefined,
    clientAddress: visit.reverseGeocodedAddress || visit.address,
    executiveName: executiveName || 'Ejecutivo Comercial Industrial Latina',
    managementStatus:
      mapPaymentMethodToCollectionMethod(cobranza.metodoPago) === 'TRANSFERENCIA'
        ? 'Pago Total / Transferencia'
        : 'Cobro Total / Cancelado',
    invoiceNumber: referenceDoc,
    originalAmountUsd: paidAmount,
    previousAppliedCreditsUsd: 0,
    paidAmountUsd: paidAmount,
    newPendingBalanceUsd: 0,
    paymentMethod: mapPaymentMethodToCollectionMethod(cobranza.metodoPago),
    referenceOrReceiptNumber: referenceDoc,
    observations:
      (cobranza.observaciones || '').trim() ||
      `Cobro registrado en ruta para ${visit.name}.`,
  };
}

/**
 * Construye el payload persistente completo (`actividades`, `venta`, `cobranza`, `visita`
 * + campos de compatibilidad hacia atrás) y el `CollectionReceiptPayload` solo cuando
 * `COBRANZA` forma parte de las actividades seleccionadas.
 */
export function buildRouteActivitySubmission(params: {
  visit: ClientVisit;
  actividades: RouteActivityKind[];
  venta: VentaFormState;
  cobranza: CobranzaFormState;
  visita: VisitaFormState;
  clientRuc?: string;
  customEntriesText?: string;
  evidencePreview: string;
  evidenceType: 'photo' | 'video';
  durationMinutes: number;
  travelMinutesFromPrevious: number;
  executiveName: string;
  correlativeReceiptNumber?: string;
  now?: Date;
}): {
  updatePayload: RouteActivityUpdatePayload;
  collectionReceiptPayload: CollectionReceiptPayload | null;
} {
  const {
    visit,
    actividades,
    venta,
    cobranza,
    visita,
    clientRuc,
    customEntriesText,
    evidencePreview,
    evidenceType,
    durationMinutes,
    travelMinutesFromPrevious,
    executiveName,
    correlativeReceiptNumber,
    now = new Date(),
  } = params;

  const orderedActivities = ROUTE_ACTIVITY_ORDER.filter((k) => actividades.includes(k));
  const hasVenta = orderedActivities.includes('VENTA');
  const hasCobranza = orderedActivities.includes('COBRANZA');
  const hasVisita = orderedActivities.includes('VISITA');

  const ventaRecord: VisitSaleRecord | undefined = hasVenta
    ? {
        monto: Number((Number.parseFloat(venta.monto) || 0).toFixed(2)),
        numeroPedido: venta.numeroPedido.trim() || undefined,
        modalidadVenta: venta.modalidadVenta || 'CREDITO',
        observaciones: venta.observaciones.trim() || undefined,
      }
    : undefined;

  const registeredDateIso = now.toISOString().slice(0, 10);
  const registeredAtLabel = formatEcuadorDateTimeLabel(now);

  const cobranzaRecord: VisitCollectionRecord | undefined = hasCobranza
    ? {
        montoCobrado: Number((Number.parseFloat(cobranza.montoCobrado) || 0).toFixed(2)),
        numeroRecibo: cobranza.numeroRecibo.trim() || correlativeReceiptNumber || undefined,
        metodoPago: cobranza.metodoPago || 'TRANSFERENCIA',
        observaciones: cobranza.observaciones.trim() || undefined,
        whatsappPhone: (cobranza.whatsappPhone || visit.phone || '').trim() || undefined,
        receiptNumber: correlativeReceiptNumber || cobranza.numeroRecibo.trim() || undefined,
        registeredAtLabel,
        registeredDateIso,
      }
    : undefined;

  const visitaRecord: VisitCommentRecord | undefined = hasVisita
    ? {
        comentario: visita.comentario.trim(),
      }
    : undefined;

  // Tipo primario compatible hacia atrás
  const primaryActivityType: ActivityType = hasVenta
    ? 'VENTA'
    : hasCobranza
    ? 'COBRANZA'
    : 'VISITA';

  // Documento primario / combinado para tablas legadas
  const docParts = [
    ventaRecord?.numeroPedido ? `Ped: ${ventaRecord.numeroPedido}` : '',
    cobranzaRecord?.numeroRecibo ? `Rec: ${cobranzaRecord.numeroRecibo}` : '',
  ].filter(Boolean);
  const combinedDoc =
    docParts.length > 1
      ? docParts.join(' · ')
      : ventaRecord?.numeroPedido || cobranzaRecord?.numeroRecibo || undefined;

  // Resumen legible de notas sin mezclar conceptos
  const noteSegments: string[] = [];
  if (ventaRecord?.observaciones) {
    noteSegments.push(`Venta: ${ventaRecord.observaciones}`);
  }
  if (cobranzaRecord?.observaciones) {
    noteSegments.push(`Cobranza: ${cobranzaRecord.observaciones}`);
  }
  if (visitaRecord?.comentario) {
    noteSegments.push(
      orderedActivities.length === 1 ? visitaRecord.comentario : `Visita: ${visitaRecord.comentario}`
    );
  }
  if (customEntriesText && customEntriesText.trim()) {
    noteSegments.push(`[Campos Corporativos: ${customEntriesText.trim()}]`);
  }

  const combinedNotes =
    noteSegments.length > 0
      ? noteSegments.join(' | ')
      : `Gestión de ${orderedActivities.map(getRouteActivityDisplayName).join(' + ')} registrada en punto.`;

  const collectionReceiptPayload = cobranzaRecord
    ? buildCollectionReceiptPayloadFromVisit({
        visit,
        cobranza: cobranzaRecord,
        executiveName,
        clientRucOverride: clientRuc,
        now,
      })
    : null;

  const updatePayload: RouteActivityUpdatePayload = {
    activityType: primaryActivityType,
    actividades: orderedActivities,
    venta: ventaRecord,
    cobranza: cobranzaRecord,
    visita: visitaRecord,
    orderAmount: ventaRecord ? ventaRecord.monto : undefined,
    collectedAmount: cobranzaRecord ? cobranzaRecord.montoCobrado : undefined,
    invoiceOrReceiptNumber: combinedDoc,
    paymentMethod: hasVenta
      ? ventaRecord?.modalidadVenta
      : hasCobranza
      ? cobranzaRecord?.metodoPago
      : undefined,
    clientRuc: clientRuc?.trim() || visit.clientRuc,
    notes: combinedNotes,
    evidenceUrl: evidencePreview,
    evidenceType,
    durationMinutes,
    travelMinutesFromPrevious,
  };

  return {
    updatePayload,
    collectionReceiptPayload,
  };
}

/**
 * Reconstruye los estados independientes del modal al abrir una visita nueva o ya registrada.
 */
export function extractInitialModalStates(visit: ClientVisit): {
  actividades: RouteActivityKind[];
  venta: VentaFormState;
  cobranza: CobranzaFormState;
  visita: VisitaFormState;
} {
  const existingActivities = getVisitActivitiesList(visit);
  const initialActivities: RouteActivityKind[] =
    visit.status === 'completada' && existingActivities.length > 0
      ? existingActivities
      : ['VENTA'];

  const randomSuffix = Math.floor(1000 + Math.random() * 9000);

  const venta: VentaFormState = {
    monto:
      visit.venta?.monto !== undefined
        ? String(visit.venta.monto)
        : visit.status === 'completada' && visit.activityType === 'VENTA' && visit.orderAmount
        ? String(visit.orderAmount)
        : '',
    numeroPedido:
      visit.venta?.numeroPedido ||
      (visit.status === 'completada' && visit.activityType === 'VENTA'
        ? visit.invoiceOrReceiptNumber || ''
        : `PED-LAT-${randomSuffix}`),
    modalidadVenta:
      visit.venta?.modalidadVenta ||
      (visit.activityType === 'VENTA' && visit.paymentMethod ? visit.paymentMethod : 'CREDITO'),
    observaciones:
      visit.venta?.observaciones ||
      (visit.status === 'completada' && visit.activityType === 'VENTA' ? visit.notes || '' : ''),
  };

  const cobranza: CobranzaFormState = {
    montoCobrado:
      visit.cobranza?.montoCobrado !== undefined
        ? String(visit.cobranza.montoCobrado)
        : visit.status === 'completada' &&
          visit.activityType === 'COBRANZA' &&
          visit.collectedAmount
        ? String(visit.collectedAmount)
        : '',
    numeroRecibo:
      visit.cobranza?.numeroRecibo ||
      (visit.status === 'completada' && visit.activityType === 'COBRANZA'
        ? visit.invoiceOrReceiptNumber || ''
        : `REC-LAT-${randomSuffix}`),
    metodoPago:
      visit.cobranza?.metodoPago ||
      (visit.activityType === 'COBRANZA' && visit.paymentMethod
        ? visit.paymentMethod
        : 'TRANSFERENCIA'),
    observaciones:
      visit.cobranza?.observaciones ||
      (visit.status === 'completada' && visit.activityType === 'COBRANZA' ? visit.notes || '' : ''),
    whatsappPhone: visit.cobranza?.whatsappPhone || visit.phone || '',
  };

  const visita: VisitaFormState = {
    comentario:
      visit.visita?.comentario ||
      (visit.status === 'completada' &&
      (visit.activityType === 'VISITA' ||
        visit.activityType === 'VISITA_TECNICA' ||
        visit.activityType === 'SEGUIMIENTO')
        ? visit.notes || ''
        : ''),
  };

  return {
    actividades: initialActivities,
    venta,
    cobranza,
    visita,
  };
}
