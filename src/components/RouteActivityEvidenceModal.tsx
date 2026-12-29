/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal "Registro de Actividad & Evidencia en Cliente" (REGISTRO DE TACHUELA EN RUTA)
 * Soporta selección múltiple independiente de:
 *   1) Venta de Pedido
 *   2) Cobranza / Cobro
 *   3) Visita
 * Con formularios separados en React, validación dinámica según selección,
 * campos generales compartidos (Evidencia + Código Cliente LatinaSoft / RUC),
 * y generación/envío automático del Recibo Oficial de Cobranza PDF + WhatsApp
 * únicamente cuando "Cobranza / Cobro" forma parte de las actividades guardadas.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Printer,
  ShoppingCart,
  Upload,
  UserCog,
  X,
} from 'lucide-react';
import type { ClientVisit, PaymentMethod, RouteActivityKind } from '../types';
import type { ReceivableInvoiceRecord } from '../services/commercialIntelligenceEngine';
import {
  ClientDataUpdatePayload,
  normalizeToOfficialClientType,
} from '../services/clientCatalogEngine';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { ModalShell } from './ui/OverlayPrimitives';
import { ClientDataUpdatePanel } from './ClientDataUpdatePanel';
import { calculateMinutesBetweenTimes } from '../utils/geoCalculations';
import {
  CobranzaFormState,
  RouteActivityUpdatePayload,
  VentaFormState,
  VisitaFormState,
  buildRouteActivitySubmission,
  computeInvoiceCollectionPreview,
  extractInitialModalStates,
  findEligibleInvoicesForVisit,
  formatVisitActivitiesLabel,
  toggleRouteActivity,
  validateRouteActivityForm,
} from '../services/routeActivityEngine';
import {
  CollectionReceiptPayload,
  downloadCollectionReceiptPdf,
  formatPaymentMethodLabel,
  formatUsdCurrency,
  generateNextCorrelativeReceiptNumber,
  printCollectionReceipt,
} from '../services/collectionReceiptPdfEngine';
import {
  normalizeEcuadorWhatsAppPhone,
  sendCollectionReceiptViaWhatsApp,
} from '../services/whatsappReceiptService';

interface RouteActivityEvidenceModalProps {
  visit: ClientVisit;
  executiveId?: string;
  executiveName: string;
  receivableInvoices?: ReceivableInvoiceRecord[];
  initialOpenClientEditor?: boolean;
  onUpdateClientData?: (payload: ClientDataUpdatePayload) => void;
  onClose: () => void;
  onSave: (visitId: string, payload: RouteActivityUpdatePayload) => void;
}

const WhatsAppOfficialIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M19.11 17.205c-.372 0-1.088 1.39-1.518 1.39a.63.63 0 0 1-.315-.1c-.802-.402-1.504-.817-2.163-1.447-.545-.516-1.146-1.29-1.46-1.963a.426.426 0 0 1-.073-.215c0-.33.99-.945.99-1.49 0-.143-.73-2.09-.832-2.335-.143-.372-.214-.487-.6-.487-.187 0-.36-.043-.53-.043-.302 0-.53.115-.746.315-.688.645-1.032 1.318-1.06 2.264v.114c-.015.99.472 1.977 1.017 2.78 1.23 1.82 2.506 3.41 4.554 4.34.616.287 2.035.888 2.722.888.817 0 2.15-.515 2.478-1.318.13-.33.244-.73.244-1.088 0-.058 0-.144-.03-.215-.1-.172-2.434-1.39-2.678-1.39zm-2.908 7.593c-1.747 0-3.48-.53-4.942-1.49L7.793 24.41l1.132-3.337a8.955 8.955 0 0 1-1.72-5.272c0-4.955 4.04-8.995 8.997-8.995S25.2 10.845 25.2 15.8c0 4.958-4.04 8.998-8.998 8.998zm0-19.798c-5.96 0-10.8 4.842-10.8 10.8 0 1.964.53 3.898 1.546 5.574L5 27.176l5.974-1.92a10.807 10.807 0 0 0 16.03-9.455c0-5.958-4.842-10.8-10.802-10.8z" />
  </svg>
);

export const RouteActivityEvidenceModal: React.FC<RouteActivityEvidenceModalProps> = ({
  visit,
  executiveId,
  executiveName,
  receivableInvoices = [],
  initialOpenClientEditor = false,
  onUpdateClientData,
  onClose,
  onSave,
}) => {
  const { uiConfig, config: sysConfig } = useGeoLatinaSystem();

  const initialStates = useMemo(() => extractInitialModalStates(visit), [visit.id]);

  // Selección múltiple de actividades
  const [selectedActivities, setSelectedActivities] = useState<RouteActivityKind[]>(
    initialStates.actividades
  );

  // Estados 100% independientes por actividad (nunca se mezclan entre sí)
  const [ventaState, setVentaState] = useState<VentaFormState>(initialStates.venta);
  const [cobranzaState, setCobranzaState] = useState<CobranzaFormState>(initialStates.cobranza);
  const [visitaState, setVisitaState] = useState<VisitaFormState>(initialStates.visita);

  // Campos generales del punto visitado (fuera de las tarjetas individuales)
  const [clientRucInput, setClientRucInput] = useState<string>(visit.clientRuc || '');
  const [customFieldsValues, setCustomFieldsValues] = useState<Record<string, string>>({});
  const [evidencePreview, setEvidencePreview] = useState<string | null>(visit.evidenceUrl || null);
  const [evidenceType, setEvidenceType] = useState<'photo' | 'video'>(
    visit.evidenceType || 'photo'
  );

  // Errores dinámicos por sección
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [ventaError, setVentaError] = useState<string | null>(null);
  const [cobranzaError, setCobranzaError] = useState<string | null>(null);
  const [visitaError, setVisitaError] = useState<string | null>(null);

  // Confirmación persistente de Recibo Oficial de Cobranza PDF + WhatsApp (solo si Cobranza fue guardada)
  const [savedReceiptConfirmation, setSavedReceiptConfirmation] = useState<{
    receiptPayload: CollectionReceiptPayload;
    savedActivitiesLabel: string;
    whatsappPhone: string;
    alreadyDownloadedPdf: boolean;
  } | null>(null);
  const [isSendingWhatsApp, setIsSendingWhatsApp] = useState<boolean>(false);
  const [whatsAppFeedback, setWhatsAppFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isEditingClient, setIsEditingClient] = useState<boolean>(initialOpenClientEditor);
  const [clientUpdateFeedback, setClientUpdateFeedback] = useState<string | null>(null);

  // Re-sincronizar si cambia la visita seleccionada
  useEffect(() => {
    const fresh = extractInitialModalStates(visit);
    setSelectedActivities(fresh.actividades);
    setVentaState(fresh.venta);
    setCobranzaState(fresh.cobranza);
    setVisitaState(fresh.visita);
    setClientRucInput(visit.clientRuc || '');
    setCustomFieldsValues({});
    setEvidencePreview(visit.evidenceUrl || null);
    setEvidenceType(visit.evidenceType || 'photo');
    setGeneralError(null);
    setEvidenceError(null);
    setVentaError(null);
    setCobranzaError(null);
    setVisitaError(null);
    setSavedReceiptConfirmation(null);
    setWhatsAppFeedback(null);
    setIsEditingClient(initialOpenClientEditor);
    setClientUpdateFeedback(null);
  }, [visit.id, initialOpenClientEditor]);

  const isVentaActive = selectedActivities.includes('VENTA');
  const isCobranzaActive = selectedActivities.includes('COBRANZA');
  const isVisitaActive = selectedActivities.includes('VISITA');

  const eligibleInvoices = useMemo(
    () =>
      findEligibleInvoicesForVisit(receivableInvoices, {
        executiveId,
        clientRuc: clientRucInput || visit.clientRuc,
        clientName: visit.name,
        companyName: visit.companyName,
      }),
    [receivableInvoices, executiveId, clientRucInput, visit.clientRuc, visit.name, visit.companyName]
  );

  const selectedInvoice = useMemo(
    () =>
      eligibleInvoices.allPendingInvoices.find(
        (inv) => inv.id === (cobranzaState.selectedInvoiceId || '')
      ) || null,
    [eligibleInvoices.allPendingInvoices, cobranzaState.selectedInvoiceId]
  );

  const selectedInvoicePreview = useMemo(
    () =>
      selectedInvoice
        ? computeInvoiceCollectionPreview(selectedInvoice, cobranzaState.montoCobrado)
        : null,
    [selectedInvoice, cobranzaState.montoCobrado]
  );

  // Auto-seleccionar factura del cliente al activar Cobranza si existe una pendiente
  useEffect(() => {
    if (!isCobranzaActive || selectedInvoice) return;
    const candidate = eligibleInvoices.matchingClientInvoices[0];
    if (candidate) {
      setCobranzaState((prev) => ({
        ...prev,
        selectedInvoiceId: candidate.id,
        montoCobrado:
          prev.montoCobrado && Number.parseFloat(prev.montoCobrado) > 0
            ? prev.montoCobrado
            : candidate.pendingBalanceUsd.toFixed(2),
        numeroRecibo: prev.numeroRecibo || candidate.invoiceNumber,
      }));
    }
  }, [isCobranzaActive, selectedInvoice, eligibleInvoices.matchingClientInvoices]);

  const handleSelectCollectionInvoice = (invoiceId: string) => {
    const inv = eligibleInvoices.allPendingInvoices.find((item) => item.id === invoiceId);
    setCobranzaState((prev) => ({
      ...prev,
      selectedInvoiceId: invoiceId,
      montoCobrado: inv ? inv.pendingBalanceUsd.toFixed(2) : prev.montoCobrado,
      numeroRecibo: inv ? inv.invoiceNumber : prev.numeroRecibo,
    }));
    setCobranzaError(null);
  };

  // Campos personalizados adicionales excluyendo el campo de RUC (ya renderizado como campo general dedicado)
  const extraCustomFields = useMemo(() => {
    return (uiConfig.customFormFields || []).filter(
      (f) => f.id !== 'cf-codigo-sap' && !/latinasoft|ruc/i.test(f.label)
    );
  }, [uiConfig.customFormFields]);

  const cobranzaPhoneNorm = useMemo(
    () => normalizeEcuadorWhatsAppPhone(cobranzaState.whatsappPhone),
    [cobranzaState.whatsappPhone]
  );

  const confirmationPhoneNorm = useMemo(
    () => normalizeEcuadorWhatsAppPhone(savedReceiptConfirmation?.whatsappPhone || ''),
    [savedReceiptConfirmation?.whatsappPhone]
  );

  const handleToggleActivity = (kind: RouteActivityKind) => {
    setSelectedActivities((prev) => toggleRouteActivity(prev, kind));
    setGeneralError(null);
    if (kind === 'VENTA') setVentaError(null);
    if (kind === 'COBRANZA') setCobranzaError(null);
    if (kind === 'VISITA') setVisitaError(null);
  };

  const handleEvidenceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const isVid = file.type.startsWith('video');
      setEvidenceType(isVid ? 'video' : 'photo');
      const reader = new FileReader();
      reader.onload = (event) => {
        setEvidencePreview(event.target?.result as string);
        setEvidenceError(null);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveActivityAndCheckout = async () => {
    const validation = validateRouteActivityForm({
      actividades: selectedActivities,
      venta: ventaState,
      cobranza: cobranzaState,
      visita: visitaState,
      evidencePreview,
    });

    setGeneralError(validation.generalError);
    setEvidenceError(validation.evidenceError);
    setVentaError(validation.ventaError);
    setCobranzaError(validation.cobranzaError);
    setVisitaError(validation.visitaError);

    if (isCobranzaActive && selectedInvoice && selectedInvoicePreview?.exceedsBalance) {
      setCobranzaError(
        `El monto cobrado no puede superar el saldo pendiente de la factura ($${selectedInvoice.pendingBalanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}).`
      );
      return;
    }

    if (!validation.valid || !evidencePreview) {
      return;
    }

    const arrivalTime = visit.actualArrivalTime || '09:00';
    const departureTime = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    const duration = calculateMinutesBetweenTimes(arrivalTime, departureTime) || 35;

    const customEntriesText = Object.entries(customFieldsValues)
      .filter(([, val]) => val && val.trim() !== '')
      .map(([fieldId, val]) => {
        const def = extraCustomFields.find((f) => f.id === fieldId);
        return `${def ? def.label : fieldId}: ${val}`;
      })
      .join(' | ');

    const correlativeReceiptNumber = isCobranzaActive
      ? generateNextCorrelativeReceiptNumber()
      : undefined;

    const { updatePayload, collectionReceiptPayload } = buildRouteActivitySubmission({
      visit,
      actividades: selectedActivities,
      venta: ventaState,
      cobranza: cobranzaState,
      visita: visitaState,
      clientRuc: clientRucInput,
      customEntriesText,
      evidencePreview,
      evidenceType,
      durationMinutes: duration,
      travelMinutesFromPrevious: visit.travelMinutesFromPrevious || 15,
      executiveName,
      correlativeReceiptNumber,
      selectedInvoice,
    });

    // Persistir la visita con actividades[], venta, cobranza y visita independientes
    onSave(visit.id, updatePayload);

    // Disparar recibo oficial PDF de Cobranza SOLO si Cobranza / Cobro fue seleccionada
    if (collectionReceiptPayload) {
      // Mostrar panel de confirmación al instante sin bloquear la UI por renderizado de logo/PDF
      setSavedReceiptConfirmation({
        receiptPayload: collectionReceiptPayload,
        savedActivitiesLabel: formatVisitActivitiesLabel({
          actividades: updatePayload.actividades,
        }),
        whatsappPhone: cobranzaState.whatsappPhone || visit.phone || '',
        alreadyDownloadedPdf: false,
      });
      setWhatsAppFeedback(null);

      // Descargar automáticamente el PDF corporativo en segundo plano inmediato
      void downloadCollectionReceiptPdf(collectionReceiptPayload, uiConfig.logoUrlOrBase64)
        .then(() => {
          setSavedReceiptConfirmation((prev) =>
            prev ? { ...prev, alreadyDownloadedPdf: true } : prev
          );
        })
        .catch(() => {
          // El usuario conserva botones manuales de Descargar / Imprimir / WhatsApp
        });
      return;
    }

    // Si NO incluye Cobranza (ej. solo Visita o solo Venta), cerrar limpiamente
    onClose();
  };

  const handleDownloadSavedReceipt = async () => {
    if (!savedReceiptConfirmation) return;
    await downloadCollectionReceiptPdf(
      savedReceiptConfirmation.receiptPayload,
      uiConfig.logoUrlOrBase64
    );
    setSavedReceiptConfirmation((prev) =>
      prev ? { ...prev, alreadyDownloadedPdf: true } : prev
    );
  };

  const handlePrintSavedReceipt = () => {
    if (!savedReceiptConfirmation) return;
    printCollectionReceipt(
      savedReceiptConfirmation.receiptPayload,
      uiConfig.logoUrlOrBase64
    );
  };

  const handleSendSavedReceiptWhatsApp = async () => {
    if (!savedReceiptConfirmation) return;
    setIsSendingWhatsApp(true);
    setWhatsAppFeedback(null);
    try {
      const result = await sendCollectionReceiptViaWhatsApp({
        rawPhone: savedReceiptConfirmation.whatsappPhone,
        payload: savedReceiptConfirmation.receiptPayload,
        contactName: visit.contactPerson,
        customLogoUrlOrBase64: uiConfig.logoUrlOrBase64,
        alreadyDownloadedPdf: savedReceiptConfirmation.alreadyDownloadedPdf,
        sysConfig,
      });
      if (result.ok) {
        setWhatsAppFeedback({
          type: 'success',
          text:
            result.confirmationAlertText ||
            'Recibo PDF preparado correctamente para envío por WhatsApp.',
        });
      } else {
        setWhatsAppFeedback({
          type: 'error',
          text: result.error || 'No se pudo preparar el envío por WhatsApp.',
        });
      }
    } finally {
      setIsSendingWhatsApp(false);
    }
  };

  return (
    <ModalShell
      isOpen={true}
      onClose={onClose}
      title="Registrar actividad en cliente"
      subtitle={`${visit.name}${visit.address ? ` · ${visit.address}` : ''}`}
      maxWidthClass="max-w-2xl"
      testId="route-activity-evidence-modal"
    >
      <div className="space-y-4">

        {/* Confirmación persistente de Recibo Oficial PDF + WhatsApp (solo cuando se guardó Cobranza) */}
        {savedReceiptConfirmation ? (
          <div
            data-testid="route-collection-receipt-confirmation"
            className="space-y-4 py-1"
          >
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Actividad guardada y Recibo Oficial de Cobranza PDF generado
                    </h4>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950">
                      {savedReceiptConfirmation.savedActivitiesLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    El recibo oficial con marca Industrial Latina fue generado estrictamente con los datos del bloque de Cobranza.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-white dark:bg-slate-900 rounded-xl p-3 border border-emerald-200/80 dark:border-emerald-900/70">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                    N° Recibo Oficial
                  </span>
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {savedReceiptConfirmation.receiptPayload.receiptNumber}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                    Monto Cobrado
                  </span>
                  <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                    {formatUsdCurrency(savedReceiptConfirmation.receiptPayload.paidAmountUsd)}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                    Método de Pago
                  </span>
                  <strong className="text-slate-900 dark:text-white">
                    {formatPaymentMethodLabel(
                      savedReceiptConfirmation.receiptPayload.paymentMethod
                    )}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                    Comprobante
                  </span>
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {savedReceiptConfirmation.receiptPayload.invoiceNumber}
                  </strong>
                </div>
              </div>

              {/* WhatsApp del Cliente */}
              <div className="space-y-1.5 bg-white dark:bg-slate-900 rounded-xl p-3 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label
                    htmlFor="route-receipt-whatsapp-input"
                    className="text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    WhatsApp del Cliente (Ecuador +593)
                  </label>
                  {confirmationPhoneNorm.isMobileValid && (
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 font-mono">
                      ✓ {confirmationPhoneNorm.displayFormatted}
                    </span>
                  )}
                </div>
                <input
                  id="route-receipt-whatsapp-input"
                  type="tel"
                  placeholder="Ej. 0991234567 o +593 99 123 4567"
                  value={savedReceiptConfirmation.whatsappPhone}
                  onChange={(e) =>
                    setSavedReceiptConfirmation((prev) =>
                      prev ? { ...prev, whatsappPhone: e.target.value } : prev
                    )
                  }
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
                {confirmationPhoneNorm.warningMessage && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-2.5 py-1.5">
                    {confirmationPhoneNorm.warningMessage}
                  </p>
                )}
              </div>

              {whatsAppFeedback && (
                <div
                  role="status"
                  className={`rounded-xl px-3 py-2 text-xs font-semibold border ${
                    whatsAppFeedback.type === 'success'
                      ? 'bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                  }`}
                >
                  {whatsAppFeedback.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSendSavedReceiptWhatsApp}
                  disabled={isSendingWhatsApp}
                  data-testid="route-receipt-whatsapp-btn"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                >
                  <WhatsAppOfficialIcon className="w-4 h-4" />
                  <span>
                    {isSendingWhatsApp ? 'Preparando...' : 'Enviar PDF por WhatsApp'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSavedReceipt}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintSavedReceipt}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <span>Cerrar</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-4">
              {/* 0. Ficha rápida del cliente con acceso directo a "Actualizar datos del cliente" */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {visit.name}
                    </span>
                    <span
                      data-testid="route-client-type-label"
                      className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-100/70 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 px-2 py-0.5 rounded-md"
                    >
                      {normalizeToOfficialClientType(visit.clientType)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    RUC: {clientRucInput || visit.clientRuc || 'Sin RUC'}
                    {visit.contactPerson ? ` · ${visit.contactPerson}` : ''}
                    {visit.phone ? ` · ${visit.phone}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="route-update-client-btn"
                  onClick={() => {
                    setIsEditingClient((prev) => !prev);
                    setClientUpdateFeedback(null);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700 hover:border-amber-300 dark:hover:border-amber-700 text-xs font-semibold text-slate-800 dark:text-amber-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <UserCog className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>{isEditingClient ? 'Ocultar edición' : 'Actualizar datos del cliente'}</span>
                </button>
              </div>

              {clientUpdateFeedback && !isEditingClient && (
                <div
                  role="status"
                  data-testid="route-client-updated-notice"
                  className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>{clientUpdateFeedback}</span>
                </div>
              )}

              {isEditingClient && (
                <ClientDataUpdatePanel
                  testIdPrefix="route-client-update"
                  initialData={{
                    visitId: visit.id,
                    name: visit.name,
                    companyName: visit.companyName,
                    clientRuc: clientRucInput || visit.clientRuc || '',
                    clientType: visit.clientType,
                    contactPerson: visit.contactPerson,
                    phone: visit.phone,
                    address: visit.reverseGeocodedAddress || visit.address,
                    lat: visit.lat,
                    lng: visit.lng,
                  }}
                  onCancel={() => setIsEditingClient(false)}
                  onSaveClientData={(payload) => {
                    setClientRucInput(payload.clientRuc);
                    if (payload.phone) {
                      setCobranzaState((prev) => ({
                        ...prev,
                        whatsappPhone: payload.phone,
                      }));
                    }
                    onUpdateClientData?.(payload);
                    setIsEditingClient(false);
                    setClientUpdateFeedback(
                      `Datos de "${payload.name}" actualizados (${payload.clientType}).`
                    );
                  }}
                />
              )}

              {/* 1. Selector múltiple de 3 botones */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase">
                    Tipo de Actividad Realizada en el Punto *
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Selección múltiple habilitada
                  </span>
                </div>

                <div
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                  role="group"
                  aria-label="Tipo de Actividad Realizada en el Punto"
                >
                  {/* Botón 1: Venta de Pedido */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isVentaActive}
                    data-testid="activity-toggle-VENTA"
                    onClick={() => handleToggleActivity('VENTA')}
                    className={`relative py-2.5 px-3 rounded-xl border-2 text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                      isVentaActive
                        ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm ring-2 ring-emerald-500/25'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <ShoppingCart className="w-4 h-4 shrink-0" />
                      <span className="truncate">Venta de Pedido</span>
                    </span>
                    <span
                      className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 border ${
                        isVentaActive
                          ? 'bg-white text-emerald-700 border-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {isVentaActive && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>

                  {/* Botón 2: Cobranza / Cobro */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isCobranzaActive}
                    data-testid="activity-toggle-COBRANZA"
                    onClick={() => handleToggleActivity('COBRANZA')}
                    className={`relative py-2.5 px-3 rounded-xl border-2 text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                      isCobranzaActive
                        ? 'bg-purple-600 text-white border-purple-500 shadow-sm ring-2 ring-purple-500/25'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-purple-300 dark:hover:border-purple-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Banknote className="w-4 h-4 shrink-0" />
                      <span className="truncate">Cobranza / Cobro</span>
                    </span>
                    <span
                      className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 border ${
                        isCobranzaActive
                          ? 'bg-white text-purple-700 border-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {isCobranzaActive && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>

                  {/* Botón 3: Visita */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isVisitaActive}
                    data-testid="activity-toggle-VISITA"
                    onClick={() => handleToggleActivity('VISITA')}
                    className={`relative py-2.5 px-3 rounded-xl border-2 text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                      isVisitaActive
                        ? 'bg-sky-600 text-white border-sky-500 shadow-sm ring-2 ring-sky-500/25'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <ClipboardList className="w-4 h-4 shrink-0" />
                      <span className="truncate">Visita</span>
                    </span>
                    <span
                      className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 border ${
                        isVisitaActive
                          ? 'bg-white text-sky-700 border-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {isVisitaActive && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>
                </div>

                {generalError && (
                  <p
                    role="alert"
                    data-testid="activity-general-error"
                    className="mt-2 text-xs text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{generalError}</span>
                  </p>
                )}
              </div>

              {/* 2A. Tarjeta independiente: Datos de Venta de Pedido */}
              {isVentaActive && (
                <section
                  data-testid="card-datos-venta"
                  aria-label="Datos de Venta de Pedido"
                  className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/15 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-emerald-200/80 dark:border-emerald-900/60 pb-2">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                        <ShoppingCart className="w-3.5 h-3.5" />
                      </div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wide text-emerald-900 dark:text-emerald-300">
                        Datos de Venta de Pedido
                      </h4>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      Formulario independiente
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="venta-monto-input"
                        className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                      >
                        Monto del Pedido ($ USD) *
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-slate-400 text-sm font-bold">
                          $
                        </span>
                        <input
                          id="venta-monto-input"
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="0.00"
                          value={ventaState.monto}
                          onChange={(e) => {
                            setVentaState((prev) => ({ ...prev, monto: e.target.value }));
                            setVentaError(null);
                          }}
                          className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl pl-8 pr-3 py-2 text-sm text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="venta-numero-pedido-input"
                        className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                      >
                        N° Pedido / Proforma
                      </label>
                      <input
                        id="venta-numero-pedido-input"
                        type="text"
                        placeholder="Ej: PED-2026-0914"
                        value={ventaState.numeroPedido}
                        onChange={(e) =>
                          setVentaState((prev) => ({ ...prev, numeroPedido: e.target.value }))
                        }
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="venta-modalidad-select"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                    >
                      Modalidad / Condición de Venta
                    </label>
                    <select
                      id="venta-modalidad-select"
                      value={ventaState.modalidadVenta}
                      onChange={(e) =>
                        setVentaState((prev) => ({
                          ...prev,
                          modalidadVenta: e.target.value as PaymentMethod,
                        }))
                      }
                      className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="CREDITO">
                        Crédito Comercial Industrial Latina (30 Días)
                      </option>
                      <option value="EFECTIVO">Contado / Efectivo</option>
                      <option value="TRANSFERENCIA">Transferencia Bancaria Inmediata</option>
                      <option value="CHEQUE">Cheque Cruzado a la Orden</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="venta-observaciones-textarea"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                    >
                      Observaciones / Productos Solicitados o Entregados
                    </label>
                    <textarea
                      id="venta-observaciones-textarea"
                      rows={2}
                      placeholder="Detalle de productos solicitados, cantidades o condiciones de entrega..."
                      value={ventaState.observaciones}
                      onChange={(e) =>
                        setVentaState((prev) => ({ ...prev, observaciones: e.target.value }))
                      }
                      className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  {ventaError && (
                    <p
                      role="alert"
                      data-testid="venta-error"
                      className="text-xs text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{ventaError}</span>
                    </p>
                  )}
                </section>
              )}

              {/* 2B. Tarjeta independiente: Datos de Cobranza / Cobro */}
              {isCobranzaActive && (
                <section
                  data-testid="card-datos-cobranza"
                  aria-label="Datos de Cobranza / Cobro"
                  className="rounded-2xl border border-purple-200 dark:border-purple-800/70 bg-purple-50/40 dark:bg-purple-950/15 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-purple-200/80 dark:border-purple-900/60 pb-2">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-purple-600 text-white flex items-center justify-center">
                        <Banknote className="w-3.5 h-3.5" />
                      </div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wide text-purple-900 dark:text-purple-300">
                        Datos de Cobranza / Cobro
                      </h4>
                    </div>
                    <span className="text-[10px] font-bold text-purple-700 dark:text-purple-400 flex items-center gap-1">
                      <FileText className="w-3 h-3" />
                      Genera Recibo PDF
                    </span>
                  </div>

                  {/* Selector de factura pendiente a cobrar */}
                  {eligibleInvoices.allPendingInvoices.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="route-cobranza-invoice-select"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          Factura a cobrar
                        </label>
                        {selectedInvoice && (
                          <button
                            type="button"
                            onClick={() =>
                              setCobranzaState((prev) => ({
                                ...prev,
                                montoCobrado: selectedInvoice.pendingBalanceUsd.toFixed(2),
                              }))
                            }
                            className="text-[11px] font-medium text-purple-700 dark:text-purple-400 hover:underline tabular-nums cursor-pointer"
                          >
                            Aplicar saldo total ($
                            {selectedInvoice.pendingBalanceUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                            })}
                            )
                          </button>
                        )}
                      </div>
                      <select
                        id="route-cobranza-invoice-select"
                        data-testid="route-cobranza-invoice-select"
                        value={cobranzaState.selectedInvoiceId || ''}
                        onChange={(e) => handleSelectCollectionInvoice(e.target.value)}
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                      >
                        <option value="">Selecciona la factura pendiente...</option>
                        {eligibleInvoices.matchingClientInvoices.length > 0 && (
                          <optgroup label="Facturas pendientes del cliente">
                            {eligibleInvoices.matchingClientInvoices.map((inv) => (
                              <option key={inv.id} value={inv.id}>
                                {inv.invoiceNumber} · Saldo $
                                {inv.pendingBalanceUsd.toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                })}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {eligibleInvoices.otherPendingInvoices.length > 0 && (
                          <optgroup label="Otras facturas pendientes en cartera">
                            {eligibleInvoices.otherPendingInvoices.map((inv) => (
                              <option key={inv.id} value={inv.id}>
                                {inv.invoiceNumber} · {inv.clientName} — Saldo $
                                {inv.pendingBalanceUsd.toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                })}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      {selectedInvoice && selectedInvoicePreview && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                          <span>
                            Saldo actual: $
                            {selectedInvoice.pendingBalanceUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                            })}
                          </span>
                          <span
                            className={
                              selectedInvoicePreview.exceedsBalance
                                ? 'font-semibold text-rose-600 dark:text-rose-400'
                                : selectedInvoicePreview.isFullSettlement
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'font-semibold text-amber-700 dark:text-amber-400'
                            }
                          >
                            {selectedInvoicePreview.exceedsBalance
                              ? 'Supera el saldo pendiente'
                              : `Saldo tras cobro: $${selectedInvoicePreview.newBalanceUsd.toLocaleString(
                                  'en-US',
                                  { minimumFractionDigits: 2 }
                                )} · ${
                                  selectedInvoicePreview.isFullSettlement
                                    ? 'Cancelada'
                                    : 'Abono parcial'
                                }`}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="cobranza-monto-input"
                        className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                      >
                        Monto Cobrado ($ USD) *
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-slate-400 text-sm font-bold">
                          $
                        </span>
                        <input
                          id="cobranza-monto-input"
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="0.00"
                          value={cobranzaState.montoCobrado}
                          onChange={(e) => {
                            setCobranzaState((prev) => ({
                              ...prev,
                              montoCobrado: e.target.value,
                            }));
                            setCobranzaError(null);
                          }}
                          className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl pl-8 pr-3 py-2 text-sm text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:border-purple-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="cobranza-recibo-input"
                        className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                      >
                        N° Recibo / Comprobante
                      </label>
                      <input
                        id="cobranza-recibo-input"
                        type="text"
                        placeholder="Ej: REC-2026-0412"
                        value={cobranzaState.numeroRecibo}
                        onChange={(e) =>
                          setCobranzaState((prev) => ({
                            ...prev,
                            numeroRecibo: e.target.value,
                          }))
                        }
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-purple-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="cobranza-metodo-select"
                        className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                      >
                        Método de Pago
                      </label>
                      <select
                        id="cobranza-metodo-select"
                        value={cobranzaState.metodoPago}
                        onChange={(e) =>
                          setCobranzaState((prev) => ({
                            ...prev,
                            metodoPago: e.target.value as PaymentMethod,
                          }))
                        }
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                      >
                        <option value="TRANSFERENCIA">Transferencia Bancaria</option>
                        <option value="EFECTIVO">Efectivo</option>
                        <option value="CHEQUE">Cheque</option>
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label
                          htmlFor="cobranza-whatsapp-input"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          WhatsApp del Cliente
                        </label>
                        {cobranzaPhoneNorm.isMobileValid && (
                          <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {cobranzaPhoneNorm.displayFormatted}
                          </span>
                        )}
                      </div>
                      <input
                        id="cobranza-whatsapp-input"
                        type="tel"
                        placeholder="0991234567"
                        value={cobranzaState.whatsappPhone}
                        onChange={(e) =>
                          setCobranzaState((prev) => ({
                            ...prev,
                            whatsappPhone: e.target.value,
                          }))
                        }
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                      />
                    </div>
                  </div>

                  {cobranzaPhoneNorm.warningMessage && (
                    <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-2.5 py-1.5">
                      {cobranzaPhoneNorm.warningMessage}
                    </p>
                  )}

                  <div>
                    <label
                      htmlFor="cobranza-observaciones-textarea"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                    >
                      Observaciones de Cobro (opcional)
                    </label>
                    <textarea
                      id="cobranza-observaciones-textarea"
                      rows={2}
                      placeholder="Detalle de factura abonada, banco emisor o referencia de pago..."
                      value={cobranzaState.observaciones}
                      onChange={(e) =>
                        setCobranzaState((prev) => ({
                          ...prev,
                          observaciones: e.target.value,
                        }))
                      }
                      className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  {cobranzaError && (
                    <p
                      role="alert"
                      data-testid="cobranza-error"
                      className="text-xs text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{cobranzaError}</span>
                    </p>
                  )}
                </section>
              )}

              {/* 2C. Tarjeta independiente: Comentario de Visita (SIN campos financieros) */}
              {isVisitaActive && (
                <section
                  data-testid="card-comentario-visita"
                  aria-label="Comentario de Visita"
                  className="rounded-2xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/40 dark:bg-sky-950/15 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-sky-200/80 dark:border-sky-900/60 pb-2">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-sky-600 text-white flex items-center justify-center">
                        <ClipboardList className="w-3.5 h-3.5" />
                      </div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wide text-sky-900 dark:text-sky-300">
                        Comentario de Visita
                      </h4>
                    </div>
                    <span className="text-[10px] font-bold text-sky-700 dark:text-sky-400">
                      Gestión sin transacción financiera
                    </span>
                  </div>

                  <div>
                    <label
                      htmlFor="visita-comentario-textarea"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
                    >
                      Detalle / Comentario de la Visita *
                    </label>
                    <textarea
                      id="visita-comentario-textarea"
                      rows={3}
                      placeholder="Describa el motivo de la visita, acuerdos comerciales, necesidades técnicas o próxima acción..."
                      value={visitaState.comentario}
                      onChange={(e) => {
                        setVisitaState({ comentario: e.target.value });
                        setVisitaError(null);
                      }}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  {visitaError && (
                    <p
                      role="alert"
                      data-testid="visita-error"
                      className="text-xs text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{visitaError}</span>
                    </p>
                  )}
                </section>
              )}

              {/* 3A. Sección General: Evidencia Obligatoria (Foto o Video) * */}
              <div className="space-y-2 p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase flex items-center gap-1.5">
                    <Camera className="w-4 h-4" />
                    <span>Evidencia Obligatoria (Foto o Video) *</span>
                  </label>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                    Cámara o Galería
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex-1 cursor-pointer py-2 px-3 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-center text-xs text-slate-700 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors">
                    <Upload className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                    <span>Tomar o Subir Foto / Video</span>
                    <input
                      type="file"
                      accept="image/*,video/*"
                      capture="environment"
                      onChange={handleEvidenceFileChange}
                      className="hidden"
                    />
                  </label>
                </div>

                {evidencePreview && (
                  <div className="relative mt-2 rounded-xl overflow-hidden border-2 border-emerald-500 max-h-40 bg-black flex items-center justify-center">
                    <img
                      src={evidencePreview}
                      alt="Evidencia cargada"
                      className="w-full h-36 object-cover"
                    />
                    <div className="absolute top-2 left-2 bg-slate-950/90 text-emerald-400 font-bold text-[10px] px-2 py-0.5 rounded shadow">
                      ✓ Evidencia Adjunta Lista
                    </div>
                    <button
                      type="button"
                      aria-label="Eliminar evidencia adjunta"
                      onClick={() => setEvidencePreview(null)}
                      className="absolute top-2 right-2 p-1 bg-red-600/90 hover:bg-red-500 text-white rounded-full text-xs shadow cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {evidenceError && (
                  <p
                    role="alert"
                    data-testid="evidence-error"
                    className="text-xs text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{evidenceError}</span>
                  </p>
                )}
              </div>

              {/* 3B. Sección General: Código Cliente LatinaSoft / RUC (+ campos corporativos adicionales) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-950/70 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className={extraCustomFields.length === 0 ? 'sm:col-span-2' : ''}>
                  <label
                    htmlFor="general-client-ruc-input"
                    className="text-[11px] font-bold text-amber-700 dark:text-amber-400 block mb-1"
                  >
                    Código Cliente LatinaSoft / RUC
                  </label>
                  <input
                    id="general-client-ruc-input"
                    type="text"
                    placeholder="Ej. 0992345678001"
                    value={clientRucInput}
                    onChange={(e) => setClientRucInput(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                {extraCustomFields.map((field) => (
                  <div key={field.id}>
                    <label className="text-[11px] font-bold text-amber-700 dark:text-amber-400 block mb-1">
                      {field.label} {field.required ? '*' : ''}
                    </label>
                    {field.type === 'select' ? (
                      <select
                        value={customFieldsValues[field.id] || ''}
                        onChange={(e) =>
                          setCustomFieldsValues((prev) => ({
                            ...prev,
                            [field.id]: e.target.value,
                          }))
                        }
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      >
                        <option value="">Seleccione...</option>
                        {(field.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={field.type === 'number' ? 'number' : 'text'}
                        placeholder={field.placeholder || ''}
                        value={customFieldsValues[field.id] || ''}
                        onChange={(e) =>
                          setCustomFieldsValues((prev) => ({
                            ...prev,
                            [field.id]: e.target.value,
                          }))
                        }
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    )}
                  </div>
                ))}
              </div>

              {/* Resumen de tiempo & tachuela */}
              <div className="bg-slate-50 dark:bg-slate-950/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap">
                <span>
                  Duración estimada en cliente: <b>35 min</b>
                  {selectedActivities.length > 0 && (
                    <>
                      {' '}
                      · Etiqueta:{' '}
                      <strong className="text-slate-900 dark:text-white">
                        {formatVisitActivitiesLabel({ actividades: selectedActivities })}
                      </strong>
                    </>
                  )}
                </span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                  Colocará Tachuela en Mapa
                </span>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="save-route-activity-btn"
                onClick={handleSaveActivityAndCheckout}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                <span>Guardar Actividad, Tachuela & Check-out</span>
              </button>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
};
