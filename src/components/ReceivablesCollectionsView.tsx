/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Módulo 4: Gestión de Cartera — Facturas por Vencer y Seguimiento de Cobros.
 * Diseño moderno Dual Theme (Claro por defecto + Oscuro elegante), acoplado al 100%
 * del viewport y reutilizable también dentro de ventanas emergentes desde "Mis Clientes".
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClientPortfolioRecord,
  CollectionCheckType,
  CollectionFollowUpEntry,
  CollectionManagementStatus,
  CollectionPaymentMethod,
  ReceivableInvoiceRecord,
  RegisterInvoiceFollowUpParams,
  calculateReceivablesKpis,
  classifyInvoiceMaturitySemaphore,
  exportCollectionsStatementPdf,
  isActualPaymentCollectionStatus,
  sortReceivableInvoices,
} from '../services/commercialIntelligenceEngine';
import {
  CHEQUE_LEGAL_DISCLAIMER,
  CollectionReceiptPayload,
  buildCollectionReceiptFilename,
  buildReceiptPayloadFromFollowUp,
  downloadCollectionReceiptPdf,
  formatCheckTypeLabel,
  formatPaymentMethodLabel,
  generateNextCorrelativeReceiptNumber,
  printCollectionReceipt,
} from '../services/collectionReceiptPdfEngine';
import {
  normalizeEcuadorWhatsAppPhone,
  sendCollectionReceiptViaWhatsApp,
} from '../services/whatsappReceiptService';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  AlertTriangle,
  ArrowUpDown,
  BadgeDollarSign,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  History,
  Landmark,
  PhoneCall,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { ModalShell } from './ui/OverlayPrimitives';
import { CreateRealInvoiceInput } from '../services/realtimeSyncEngine';

const WhatsAppIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.15 1.59 5.95L0 24l6.33-1.66a11.86 11.86 0 0 0 5.73 1.46h.01c6.56 0 11.9-5.34 11.9-11.9 0-3.18-1.24-6.17-3.45-8.42Zm-8.45 18.31h-.01a9.88 9.88 0 0 1-5.04-1.38l-.36-.21-3.76.99 1-3.66-.24-.38a9.86 9.86 0 0 1-1.51-5.25c0-5.45 4.44-9.89 9.91-9.89 2.65 0 5.13 1.03 7 2.9a9.82 9.82 0 0 1 2.9 7c0 5.45-4.44 9.88-9.89 9.88Zm5.42-7.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.25-.46-2.39-1.47-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.21 5.09 4.5.71.31 1.27.49 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.42-.07-.12-.27-.2-.57-.35Z" />
  </svg>
);

export interface ReceivablesCollectionsViewProps {
  invoices: ReceivableInvoiceRecord[];
  clients?: ClientPortfolioRecord[];
  scopeLabel: string;
  currentUserName: string;
  currentUserRole: string;
  embeddedInModal?: boolean;
  onRegisterInvoiceFollowUp: (
    params: RegisterInvoiceFollowUpParams
  ) =>
    | {
        createdFollowUp: CollectionFollowUpEntry;
        targetInvoice: ReceivableInvoiceRecord | null;
      }
    | void;
  onUpdateClientPhone?: (clientId: string, newFormattedPhone: string) => void;
  onCreateInvoice?: (
    input: Omit<
      CreateRealInvoiceInput,
      'supervisorId' | 'supervisorName' | 'executiveId' | 'executiveName'
    >
  ) => ReceivableInvoiceRecord;
  externalFilterRequest?: {
    filter: 'ALL' | 'MORA' | 'CRITICAL_0_5' | 'UPCOMING_6_15' | 'PREVENTIVE_16_PLUS';
    token: number;
  } | null;
}

const COLLECTION_STATUS_OPTIONS: CollectionManagementStatus[] = [
  'Pago Parcial / Abono',
  'Cobro Total / Cancelado',
  'Contactado - Promesa de Pago',
  'Abono Parcial Recibido',
  'Pago Total / Transferencia',
  'Pendiente de Retención',
  'En trámite de Nota de Crédito (NC)',
  'Cliente solicita prórroga',
];

const PAYMENT_METHOD_OPTIONS: Array<{
  id: CollectionPaymentMethod;
  label: string;
  hint: string;
}> = [
  { id: 'EFECTIVO', label: 'Efectivo', hint: 'Caja / Directo' },
  { id: 'TRANSFERENCIA', label: 'Transferencia', hint: 'Banco / SPI' },
  { id: 'CHEQUE', label: 'Cheque', hint: 'Al día / Posf.' },
];

export const ReceivablesCollectionsView: React.FC<ReceivablesCollectionsViewProps> = ({
  invoices,
  clients = [],
  scopeLabel,
  currentUserName,
  embeddedInModal = false,
  onRegisterInvoiceFollowUp,
  onUpdateClientPhone,
  onCreateInvoice,
  externalFilterRequest,
}) => {
  const { config: sysConfig, uiConfig, activePermissions } = useGeoLatinaSystem();
  const canExportStatementPdf = activePermissions.informesPdf;
  const canRecordPaymentReceipt = activePermissions.registrarCobrosReciboPdf;
  const canSendReceiptWhatsApp = activePermissions.enviarReciboWhatsApp;
  const canEditClientWhatsApp = activePermissions.editarWhatsAppCliente;
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'DAYS_ASC' | 'BALANCE_DESC'>('DAYS_ASC');
  const [semaphoreFilter, setSemaphoreFilter] = useState<
    'ALL' | 'MORA' | 'CRITICAL_0_5' | 'UPCOMING_6_15' | 'PREVENTIVE_16_PLUS'
  >('ALL');

  // Aplicar filtro de semáforo directo cuando se navega desde el Hub de Control Vital (solo una vez por token)
  const lastHandledFilterTokenRef = useRef<number>(0);
  useEffect(() => {
    if (
      externalFilterRequest &&
      externalFilterRequest.token !== lastHandledFilterTokenRef.current
    ) {
      lastHandledFilterTokenRef.current = externalFilterRequest.token;
      setSemaphoreFilter(externalFilterRequest.filter);
    }
  }, [externalFilterRequest]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Estado del Modal para Registrar Nueva Factura Real
  const [isCreateInvoiceModalOpen, setIsCreateInvoiceModalOpen] = useState(false);
  const [newInvClientId, setNewInvClientId] = useState('');
  const [newInvClientName, setNewInvClientName] = useState('');
  const [newInvClientRuc, setNewInvClientRuc] = useState('');
  const [newInvNumber, setNewInvNumber] = useState('');
  const [newInvDueDate, setNewInvDueDate] = useState(todayIso);
  const [newInvAmountUsd, setNewInvAmountUsd] = useState('');
  const [createInvoiceError, setCreateInvoiceError] = useState<string | null>(null);

  const handleOpenCreateInvoiceModal = () => {
    setCreateInvoiceError(null);
    const defaultClient = clients.length === 1 ? clients[0] : null;
    setNewInvClientId(defaultClient ? defaultClient.id : '');
    setNewInvClientName(defaultClient ? defaultClient.razonSocial || defaultClient.nombreComercial : '');
    setNewInvClientRuc(defaultClient ? defaultClient.ruc : '');
    setNewInvNumber('');
    const due = new Date(Date.now() + 15 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    setNewInvDueDate(due);
    setNewInvAmountUsd('');
    setIsCreateInvoiceModalOpen(true);
  };

  const handleSubmitCreateInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateInvoice) return;
    const cleanName = newInvClientName.trim();
    const cleanRuc = newInvClientRuc.trim();
    const cleanNum = newInvNumber.trim();
    const parsedAmount = Number(newInvAmountUsd);
    if (!cleanName || !cleanRuc || !cleanNum || !newInvDueDate || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setCreateInvoiceError('Complete cliente, RUC, número de factura, vencimiento y un monto mayor a 0.');
      return;
    }
    onCreateInvoice({
      clientId: newInvClientId || undefined,
      clientName: cleanName,
      clientRuc: cleanRuc,
      invoiceNumber: cleanNum,
      dueDate: newInvDueDate,
      totalAmountUsd: parsedAmount,
    });
    setIsCreateInvoiceModalOpen(false);
  };

  // Estado del Modal de Seguimiento de Cobro y Forma de Pago
  const [activeInvoiceIdForModal, setActiveInvoiceIdForModal] = useState<string | null>(null);
  const [followUpStatus, setFollowUpStatus] = useState<CollectionManagementStatus>(
    'Pago Parcial / Abono'
  );
  const [paymentMethod, setPaymentMethod] = useState<CollectionPaymentMethod>('EFECTIVO');
  const [bankName, setBankName] = useState<string>('');
  const [checkNumber, setCheckNumber] = useState<string>('');
  const [checkDate, setCheckDate] = useState<string>(todayIso);
  const [checkType, setCheckType] = useState<CollectionCheckType>('AL_DIA');
  const [generateReceiptOnSave, setGenerateReceiptOnSave] = useState<boolean>(true);
  const [promiseDate, setPromiseDate] = useState<string>(
    new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10)
  );
  const [reminderTime, setReminderTime] = useState<string>('10:30');
  const [receiptNumber, setReceiptNumber] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [notesInput, setNotesInput] = useState<string>('');
  const [formValidationError, setFormValidationError] = useState<string | null>(null);

  // Confirmación persistente de Recibo PDF generado (no se cierra sola)
  const [confirmedReceipt, setConfirmedReceipt] = useState<{
    payload: CollectionReceiptPayload;
    filename: string;
  } | null>(null);
  const receiptBannerRef = useRef<HTMLDivElement | null>(null);

  // Estado de WhatsApp del Cliente y confirmación persistente de envío
  const [whatsAppPhoneInput, setWhatsAppPhoneInput] = useState<string>('');
  const [savePhoneToClient, setSavePhoneToClient] = useState<boolean>(false);
  const [openWhatsAppOnSave, setOpenWhatsAppOnSave] = useState<boolean>(true);
  const [isSendingWhatsApp, setIsSendingWhatsApp] = useState<boolean>(false);
  const [whatsAppInlineError, setWhatsAppInlineError] = useState<string | null>(null);
  const [whatsAppConfirmationAlert, setWhatsAppConfirmationAlert] = useState<{
    text: string;
    waUrl?: string;
    channel?: string;
  } | null>(null);
  const whatsAppInputRef = useRef<HTMLInputElement | null>(null);
  const whatsAppAlertRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!confirmedReceipt || !receiptBannerRef.current) return;
    receiptBannerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [confirmedReceipt]);

  useEffect(() => {
    if (!whatsAppConfirmationAlert || !whatsAppAlertRef.current) return;
    whatsAppAlertRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [whatsAppConfirmationAlert]);

  const kpis = useMemo(() => calculateReceivablesKpis(invoices), [invoices]);

  const clientsById = useMemo(() => {
    const map = new Map<string, ClientPortfolioRecord>();
    for (const cli of clients) {
      map.set(cli.id, cli);
    }
    return map;
  }, [clients]);

  const displayedInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = invoices.filter((inv) => {
      if (semaphoreFilter === 'MORA' && inv.daysToMaturity >= 0) return false;
      if (
        semaphoreFilter === 'CRITICAL_0_5' &&
        (inv.daysToMaturity < 0 || inv.daysToMaturity > 5)
      ) {
        return false;
      }
      if (
        semaphoreFilter === 'UPCOMING_6_15' &&
        (inv.daysToMaturity < 6 || inv.daysToMaturity > 15)
      ) {
        return false;
      }
      if (semaphoreFilter === 'PREVENTIVE_16_PLUS' && inv.daysToMaturity < 16) {
        return false;
      }
      if (q) {
        const hay = `${inv.invoiceNumber} ${inv.clientName} ${inv.clientRuc} ${inv.executiveName} ${inv.zoneName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return sortReceivableInvoices(filtered, sortBy);
  }, [invoices, searchQuery, semaphoreFilter, sortBy]);

  const activeModalInvoice = useMemo(
    () => invoices.find((inv) => inv.id === activeInvoiceIdForModal) || null,
    [invoices, activeInvoiceIdForModal]
  );

  const activeClientMeta = useMemo(
    () => (activeModalInvoice ? clientsById.get(activeModalInvoice.clientId) || null : null),
    [activeModalInvoice, clientsById]
  );

  const normalizedWhatsAppPhone = useMemo(
    () => normalizeEcuadorWhatsAppPhone(whatsAppPhoneInput),
    [whatsAppPhoneInput]
  );

  const clientRegisteredPhone = activeClientMeta?.contactoTelefono || '';
  const whatsAppPhoneWasEdited =
    whatsAppPhoneInput.trim() !== clientRegisteredPhone.trim();

  const isActualPaymentActive =
    canRecordPaymentReceipt &&
    (generateReceiptOnSave || isActualPaymentCollectionStatus(followUpStatus));

  const handleOpenFollowUpModal = (inv: ReceivableInvoiceRecord) => {
    const cli = clientsById.get(inv.clientId);
    setActiveInvoiceIdForModal(inv.id);
    setFollowUpStatus(
      canRecordPaymentReceipt ? 'Pago Parcial / Abono' : 'Contactado - Promesa de Pago'
    );
    setPaymentMethod('EFECTIVO');
    setBankName('');
    setCheckNumber('');
    setCheckDate(todayIso);
    setCheckType('AL_DIA');
    setGenerateReceiptOnSave(canRecordPaymentReceipt);
    setOpenWhatsAppOnSave(canRecordPaymentReceipt && canSendReceiptWhatsApp);
    setPromiseDate(new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10));
    setReminderTime('10:30');
    setReceiptNumber('');
    setAmountInput(String(inv.pendingBalanceUsd));
    setNotesInput('');
    setWhatsAppPhoneInput(cli?.contactoTelefono || '');
    setSavePhoneToClient(false);
    setWhatsAppInlineError(null);
    setWhatsAppConfirmationAlert(null);
    setFormValidationError(null);
    setConfirmedReceipt(null);
  };

  const handleStatusChange = (nextStatus: CollectionManagementStatus) => {
    setFollowUpStatus(nextStatus);
    setFormValidationError(null);
    const isPayStatus = isActualPaymentCollectionStatus(nextStatus);
    setGenerateReceiptOnSave(isPayStatus);
    if (
      (nextStatus === 'Cobro Total / Cancelado' || nextStatus === 'Pago Total / Transferencia') &&
      activeModalInvoice
    ) {
      setAmountInput(String(activeModalInvoice.pendingBalanceUsd));
    }
  };

  const handleCheckDateChange = (nextDate: string) => {
    setCheckDate(nextDate);
    if (nextDate && nextDate > todayIso) {
      setCheckType('POSFECHADO');
    } else {
      setCheckType('AL_DIA');
    }
  };

  const handleSendReceiptViaWhatsApp = async (
    payload: CollectionReceiptPayload,
    options?: {
      alreadyDownloadedPdf?: boolean;
      contactNameOverride?: string;
    }
  ) => {
    const check = normalizeEcuadorWhatsAppPhone(whatsAppPhoneInput);
    if (!check.isMobileValid) {
      setWhatsAppInlineError(
        check.warningMessage ||
          'Ingrese un número celular WhatsApp válido (ej: 0991234567 o +593 99 123 4567).'
      );
      whatsAppInputRef.current?.focus();
      whatsAppInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (savePhoneToClient && activeModalInvoice && onUpdateClientPhone) {
      onUpdateClientPhone(activeModalInvoice.clientId, check.displayFormatted);
      setSavePhoneToClient(false);
    }

    setWhatsAppInlineError(null);
    setIsSendingWhatsApp(true);
    try {
      const result = await sendCollectionReceiptViaWhatsApp({
        rawPhone: whatsAppPhoneInput,
        payload,
        contactName: options?.contactNameOverride ?? activeClientMeta?.contactoNombre,
        customLogoUrlOrBase64: uiConfig.logoUrlOrBase64,
        alreadyDownloadedPdf: options?.alreadyDownloadedPdf,
        sysConfig,
      });

      if (!result.ok) {
        setWhatsAppInlineError(
          result.error || 'No se pudo iniciar el envío por WhatsApp. Verifique el número celular.'
        );
        return;
      }

      if (result.confirmationAlertText) {
        setWhatsAppConfirmationAlert({
          text: result.confirmationAlertText,
          waUrl: result.waUrl,
          channel: result.channel,
        });
      }
    } finally {
      setIsSendingWhatsApp(false);
    }
  };

  const handleReopenOrDownloadReceipt = async (
    inv: ReceivableInvoiceRecord,
    fup: CollectionFollowUpEntry
  ) => {
    const cli = clientsById.get(inv.clientId);
    const payload = buildReceiptPayloadFromFollowUp({
      invoice: inv,
      followUp: fup,
      clientCode: cli?.codigoLatinaSoft,
      clientAddress: cli?.direccion,
    });
    const filename = await downloadCollectionReceiptPdf(payload, uiConfig.logoUrlOrBase64);
    setConfirmedReceipt({ payload, filename });
  };

  const handleResendHistoryReceiptWhatsApp = async (
    inv: ReceivableInvoiceRecord,
    fup: CollectionFollowUpEntry
  ) => {
    const cli = clientsById.get(inv.clientId);
    const payload = buildReceiptPayloadFromFollowUp({
      invoice: inv,
      followUp: fup,
      clientCode: cli?.codigoLatinaSoft,
      clientAddress: cli?.direccion,
    });
    await handleSendReceiptViaWhatsApp(payload, {
      alreadyDownloadedPdf: false,
      contactNameOverride: cli?.contactoNombre,
    });
  };

  const handleSubmitFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModalInvoice) return;

    const parsedAmount = Number(amountInput) || 0;
    const willRecordPayment =
      canRecordPaymentReceipt &&
      (generateReceiptOnSave || isActualPaymentCollectionStatus(followUpStatus));

    if (willRecordPayment && parsedAmount <= 0) {
      setFormValidationError('Ingrese un monto cobrado/abonado mayor a $0.00 USD.');
      return;
    }

    if (willRecordPayment && paymentMethod === 'TRANSFERENCIA') {
      if (!bankName.trim()) {
        setFormValidationError('Ingrese el Banco Emisor / Destino para la transferencia.');
        return;
      }
      if (!receiptNumber.trim()) {
        setFormValidationError('Ingrese el N° de Comprobante / Referencia SPI.');
        return;
      }
    }

    if (willRecordPayment && paymentMethod === 'CHEQUE') {
      if (!bankName.trim()) {
        setFormValidationError('Ingrese el Banco Emisor del cheque.');
        return;
      }
      if (!checkNumber.trim()) {
        setFormValidationError('Ingrese el N° de Cheque.');
        return;
      }
      if (!checkDate.trim()) {
        setFormValidationError('Seleccione la Fecha del Cheque.');
        return;
      }
    }

    setFormValidationError(null);

    const officialReceiptCode = willRecordPayment
      ? generateNextCorrelativeReceiptNumber(new Date())
      : undefined;

    const cleanNotes =
      notesInput.trim() ||
      (willRecordPayment
        ? `Cobro registrado (${followUpStatus} · ${formatPaymentMethodLabel(
            paymentMethod
          )}) por ${currentUserName}.`
        : `Gestión registrada (${followUpStatus}) por ${currentUserName} con compromiso al ${promiseDate}.`);

    const submissionParams: RegisterInvoiceFollowUpParams = {
      invoiceId: activeModalInvoice.id,
      status: followUpStatus,
      promiseDate,
      reminderTime,
      receiptNumber:
        receiptNumber.trim() ||
        (paymentMethod === 'CHEQUE' && checkNumber.trim()
          ? `CHQ-${checkNumber.trim()}`
          : officialReceiptCode || `GES-${Date.now().toString().slice(-5)}`),
      committedOrPaidAmountUsd: parsedAmount,
      notes: cleanNotes,
      paymentMethod,
      bankName: paymentMethod !== 'EFECTIVO' ? bankName.trim() : undefined,
      checkNumber: paymentMethod === 'CHEQUE' ? checkNumber.trim() : undefined,
      checkDate: paymentMethod === 'CHEQUE' ? checkDate : undefined,
      checkType: paymentMethod === 'CHEQUE' ? checkType : undefined,
      isActualPayment: willRecordPayment,
      officialReceiptCode,
      clientCode: activeClientMeta?.codigoLatinaSoft,
      clientAddress: activeClientMeta?.direccion,
    };

    const result = onRegisterInvoiceFollowUp(submissionParams);

    if (willRecordPayment) {
      const safeApplied = Number(activeModalInvoice.appliedCreditsUsd) || 0;
      const safeOriginal = Number(activeModalInvoice.originalAmountUsd) || 0;
      const updatedInv = result?.targetInvoice || {
        ...activeModalInvoice,
        appliedCreditsUsd: Number((safeApplied + parsedAmount).toFixed(2)),
        pendingBalanceUsd: Math.max(
          0,
          Number((safeOriginal - (safeApplied + parsedAmount)).toFixed(2))
        ),
      };

      const createdFup: CollectionFollowUpEntry = result?.createdFollowUp || {
        id: `fup-${Date.now()}`,
        invoiceId: activeModalInvoice.id,
        status: followUpStatus,
        promiseDate,
        reminderTime,
        receiptNumber: submissionParams.receiptNumber,
        committedOrPaidAmountUsd: parsedAmount,
        notes: cleanNotes,
        registeredBy: currentUserName,
        registeredRole: 'EJECUTIVO',
        createdAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
        paymentMethod,
        bankName: submissionParams.bankName,
        checkNumber: submissionParams.checkNumber,
        checkDate: submissionParams.checkDate,
        checkType: submissionParams.checkType,
        isActualPayment: true,
        officialReceiptCode,
        previousAppliedCreditsUsd: activeModalInvoice.appliedCreditsUsd,
        previousPendingBalanceUsd: activeModalInvoice.pendingBalanceUsd,
        newPendingBalanceUsd: updatedInv.pendingBalanceUsd,
        clientCode: activeClientMeta?.codigoLatinaSoft,
        clientAddress: activeClientMeta?.direccion,
      };

      const payload = buildReceiptPayloadFromFollowUp({
        invoice: updatedInv,
        followUp: createdFup,
        clientCode: activeClientMeta?.codigoLatinaSoft,
        clientAddress: activeClientMeta?.direccion,
      });

      const filename = generateReceiptOnSave
        ? await downloadCollectionReceiptPdf(payload, uiConfig.logoUrlOrBase64)
        : buildCollectionReceiptFilename(updatedInv.invoiceNumber, payload.registeredDateIso);

      setConfirmedReceipt({ payload, filename });
      setAmountInput(String(updatedInv.pendingBalanceUsd));

      // Guardar actualización de celular en la ficha del cliente si el vendedor marcó la opción
      if (
        canEditClientWhatsApp &&
        savePhoneToClient &&
        normalizedWhatsAppPhone.isMobileValid &&
        onUpdateClientPhone
      ) {
        onUpdateClientPhone(activeModalInvoice.clientId, normalizedWhatsAppPhone.displayFormatted);
        setSavePhoneToClient(false);
      }

      // Flujo automático de WhatsApp al guardar (si el checkbox y permiso están activados)
      if (canSendReceiptWhatsApp && generateReceiptOnSave && openWhatsAppOnSave) {
        if (normalizedWhatsAppPhone.isMobileValid) {
          await handleSendReceiptViaWhatsApp(payload, { alreadyDownloadedPdf: true });
        } else {
          setWhatsAppInlineError(
            'Cobro guardado y PDF descargado. Ingrese un celular WhatsApp válido arriba y pulse "Enviar PDF por WhatsApp".'
          );
        }
      }
    }

    setNotesInput('');
    setReceiptNumber('');
    setBankName('');
    setCheckNumber('');
  };

  return (
    <div
      className={`w-full max-w-full flex-1 min-h-0 flex flex-col gap-4 overflow-x-hidden ${
        embeddedInModal
          ? 'bg-transparent text-slate-900 dark:text-slate-100'
          : 'p-4 sm:p-6 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100'
      }`}
    >
      {/* FILA SUPERIOR DE 5 TARJETAS KPI INTERACTIVAS */}
      <div
        className="w-full max-w-full grid gap-3 shrink-0"
        style={{
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        }}
      >
        {/* KPI 1: Total Cartera */}
        <button
          type="button"
          onClick={() => setSemaphoreFilter('ALL')}
          className={`text-left p-4 rounded-2xl border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
            semaphoreFilter === 'ALL'
              ? 'bg-white dark:bg-slate-900 border-amber-400 dark:border-amber-500 ring-2 ring-amber-400/20 shadow-sm'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total por Cobrar
            </span>
            <BadgeDollarSign className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            ${kpis.totalPortfolioUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>{kpis.totalInvoicesCount} facturas</span>
            <span className="text-amber-600 dark:text-amber-400 font-semibold">Ver todas</span>
          </div>
        </button>

        {/* KPI 2: Crítico < 5 días */}
        <button
          type="button"
          onClick={() => setSemaphoreFilter('CRITICAL_0_5')}
          className={`text-left p-4 rounded-2xl border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
            semaphoreFilter === 'CRITICAL_0_5'
              ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-400 dark:border-amber-500 ring-2 ring-amber-400/20 shadow-sm'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-500/50'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Vencen &lt; 5 días
            </span>
            <Clock className="w-4 h-4 text-orange-500 shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-orange-600 dark:text-orange-400 tabular-nums">
            ${kpis.critical0To5DaysUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>{kpis.critical0To5DaysCount} urgentes</span>
            <span className="text-orange-600 dark:text-orange-400 font-semibold">Prioridad</span>
          </div>
        </button>

        {/* KPI 3: Próximas 6 a 15 días */}
        <button
          type="button"
          onClick={() => setSemaphoreFilter('UPCOMING_6_15')}
          className={`text-left p-4 rounded-2xl border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
            semaphoreFilter === 'UPCOMING_6_15'
              ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-400 dark:border-amber-500 ring-2 ring-amber-400/20 shadow-sm'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Próximas (6–15 días)
            </span>
            <Calendar className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
            ${kpis.upcoming6To15DaysUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>{kpis.upcoming6To15DaysCount} facturas</span>
            <span className="text-slate-600 dark:text-slate-300 font-medium">Preventivo</span>
          </div>
        </button>

        {/* KPI 4: Preventivo 16+ días */}
        <button
          type="button"
          onClick={() => setSemaphoreFilter('PREVENTIVE_16_PLUS')}
          className={`text-left p-4 rounded-2xl border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
            semaphoreFilter === 'PREVENTIVE_16_PLUS'
              ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-400 dark:border-emerald-500 ring-2 ring-emerald-400/20 shadow-sm'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-500/50'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Corriente (16+ días)
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
            ${kpis.preventive16PlusDaysUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>{kpis.preventive16PlusDaysCount} facturas</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Al día</span>
          </div>
        </button>

        {/* KPI 5: Cartera Vencida en Mora */}
        <button
          type="button"
          onClick={() => setSemaphoreFilter('MORA')}
          className={`text-left p-4 rounded-2xl border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
            semaphoreFilter === 'MORA'
              ? 'bg-red-50/80 dark:bg-red-950/30 border-red-400 dark:border-red-500 ring-2 ring-red-400/20 shadow-sm'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-red-300 dark:hover:border-red-500/50'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Vencida en Mora
            </span>
            <ShieldAlert className="w-4 h-4 text-red-500 shrink-0" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-red-600 dark:text-red-400 tabular-nums">
            ${kpis.overdueMoraUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>{kpis.overdueMoraCount} vencidas</span>
            <span className="text-red-600 dark:text-red-400 font-semibold">Cobro urgente</span>
          </div>
        </button>
      </div>

      {/* TABLA PRINCIPAL DE FACTURAS Y DÍAS PARA VENCER */}
      <section className="w-full max-w-full flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 shadow-xs min-h-0">
        {/* Barra de Controles */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-amber-500 shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Facturas por Vencer y Seguimiento de Cobros ({displayedInvoices.length})
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Saldos pendientes LatinaSoft, semáforo de vencimiento y registro de promesas de pago.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Buscador */}
            <div className="relative w-full sm:w-auto sm:min-w-[220px] min-w-0 flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar factura, cliente o RUC..."
                className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl pl-8 pr-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
              />
            </div>

            {/* Ordenamiento */}
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-1">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-1.5 hidden sm:flex items-center gap-1">
                <ArrowUpDown className="w-3 h-3 text-amber-500" />
                Ordenar:
              </span>
              <button
                type="button"
                onClick={() => setSortBy('DAYS_ASC')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  sortBy === 'DAYS_ASC'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Urgentes 1°
              </button>
              <button
                type="button"
                onClick={() => setSortBy('BALANCE_DESC')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  sortBy === 'BALANCE_DESC'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Mayor Saldo
              </button>
            </div>

            {/* Nueva Factura */}
            {onCreateInvoice && (
              <button
                type="button"
                data-testid="open-create-invoice-modal-btn"
                onClick={handleOpenCreateInvoiceModal}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Nueva Factura</span>
              </button>
            )}

            {/* Exportar PDF */}
            {canExportStatementPdf && (
              <button
                type="button"
                data-testid="collections-export-pdf-btn"
                onClick={() => exportCollectionsStatementPdf(displayedInvoices, kpis, scopeLabel)}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Exportar PDF</span>
              </button>
            )}
          </div>
        </div>

        {/* Tabla Limpia */}
        <div className="w-full overflow-x-auto geo-touch-scroll rounded-xl border border-slate-200 dark:border-slate-800 flex-1">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-3 px-3">N° Factura</th>
                <th className="py-3 px-3">Cliente / RUC</th>
                <th className="py-3 px-3">Ejecutivo</th>
                <th className="py-3 px-3">Vencimiento</th>
                <th className="py-3 px-3 text-right">Original</th>
                <th className="py-3 px-3 text-right">Abonos</th>
                <th className="py-3 px-3 text-right">Saldo Pendiente</th>
                <th className="py-3 px-3">Estado</th>
                <th className="py-3 px-3">Último Seguimiento</th>
                <th className="py-3 px-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {displayedInvoices.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="py-12 px-4 text-center text-slate-500 dark:text-slate-400 text-xs"
                  >
                    <div className="flex flex-col items-center justify-center gap-3">
                      <p>
                        {invoices.length === 0
                          ? 'Aún no existen facturas registradas. Crea la primera factura real para iniciar la gestión de cobros.'
                          : 'No se encontraron facturas con los criterios de filtro actuales.'}
                      </p>
                      {invoices.length === 0 && onCreateInvoice && (
                        <button
                          type="button"
                          onClick={handleOpenCreateInvoiceModal}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Registrar primera factura</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                displayedInvoices.map((inv) => {
                  const sem = classifyInvoiceMaturitySemaphore(inv.daysToMaturity);
                  const latestFollowUp = inv.followUps[0] || null;

                  return (
                    <tr
                      key={inv.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-3 font-mono font-semibold text-slate-900 dark:text-amber-300 whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-3 min-w-[190px]">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {inv.clientName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          RUC: {inv.clientRuc}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-700 dark:text-slate-200">
                          {inv.executiveName}
                        </div>
                        <div className="text-[11px] text-slate-400">{inv.supervisorName}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                          {inv.dueDate}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Plazo {inv.creditTermDays}d
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                        ${inv.originalAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 text-right text-sky-600 dark:text-sky-400 whitespace-nowrap tabular-nums">
                        ${inv.appliedCreditsUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-sm text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                        ${inv.pendingBalanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {sem.level === 'RED_CRITICAL' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                            {sem.badgeLabel}
                          </span>
                        )}
                        {sem.level === 'AMBER_URGENT' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/30 text-orange-700 dark:text-orange-300 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                            {sem.badgeLabel}
                          </span>
                        )}
                        {sem.level === 'YELLOW_SOON' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            {sem.badgeLabel}
                          </span>
                        )}
                        {sem.level === 'GREEN_PREVENTIVE' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            {sem.badgeLabel}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 min-w-[190px]">
                        {latestFollowUp ? (
                          <div className="text-[11px]">
                            <div className="font-semibold text-slate-800 dark:text-amber-300">
                              {latestFollowUp.status}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                              Promesa: {latestFollowUp.promiseDate} · {latestFollowUp.notes}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">
                            Sin seguimiento
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenFollowUpModal(inv)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                          <span>Gestionar</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* MODAL MODERNO DE SEGUIMIENTO DE COBRO Y GENERACIÓN DE RECIBO PDF */}
      <ModalShell
        isOpen={Boolean(activeModalInvoice)}
        onClose={() => {
          setActiveInvoiceIdForModal(null);
          setConfirmedReceipt(null);
          setWhatsAppConfirmationAlert(null);
        }}
        title={
          activeModalInvoice
            ? `Gestión de Cobranza — Factura ${activeModalInvoice.invoiceNumber}`
            : 'Gestión de Cobranza'
        }
        subtitle={
          activeModalInvoice
            ? `${activeModalInvoice.clientName} (RUC: ${activeModalInvoice.clientRuc}) · Ejecutivo: ${activeModalInvoice.executiveName}`
            : undefined
        }
        icon={<PhoneCall className="w-5 h-5" />}
        maxWidthClass="max-w-5xl"
        testId="modal-collection-management"
      >
        {activeModalInvoice && (
          <div className="flex flex-col gap-4">
            {/* ALERTA PERSISTENTE DE ENVÍO POR WHATSAPP (NO SE CIERRA SOLA) */}
            {whatsAppConfirmationAlert && (
              <div
                ref={whatsAppAlertRef}
                data-testid="whatsapp-confirmation-alert"
                role="alert"
                className="rounded-2xl border border-[#25D366]/60 bg-[#25D366]/10 dark:bg-[#25D366]/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 shadow-xs scroll-mt-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#25D366] text-white flex items-center justify-center shrink-0 shadow-xs">
                    <WhatsAppIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Envío por WhatsApp — Recibo Oficial de Cobranza
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 leading-relaxed">
                      {whatsAppConfirmationAlert.text}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {whatsAppConfirmationAlert.waUrl &&
                    whatsAppConfirmationAlert.channel === 'WHATSAPP_WEB_DESKTOP' && (
                      <a
                        href={whatsAppConfirmationAlert.waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="whatsapp-reopen-chat-link"
                        className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 border border-[#25D366]/50 text-[#128C7E] dark:text-[#25D366] font-semibold text-xs inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>Abrir chat</span>
                      </a>
                    )}
                  <button
                    type="button"
                    data-testid="whatsapp-alert-dismiss-btn"
                    onClick={() => setWhatsAppConfirmationAlert(null)}
                    className="px-3.5 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Entendido</span>
                  </button>
                </div>
              </div>
            )}

            {/* CUADRO DE CONFIRMACIÓN PERSISTENTE DE RECIBO PDF GENERADO */}
            {confirmedReceipt && (
              <div
                ref={receiptBannerRef}
                data-testid="receipt-confirmation-banner"
                role="status"
                className="rounded-2xl border border-emerald-300 dark:border-emerald-700/70 bg-emerald-50/90 dark:bg-emerald-950/40 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs scroll-mt-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-700/60 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        Recibo Oficial de Cobranza Generado
                      </h4>
                      <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-500/15 border border-amber-300/70 dark:border-amber-500/30 px-2 py-0.5 rounded-md">
                        {confirmedReceipt.payload.receiptNumber}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 tabular-nums">
                      Forma de pago:{' '}
                      <strong>
                        {formatPaymentMethodLabel(confirmedReceipt.payload.paymentMethod)}
                      </strong>{' '}
                      · Monto cobrado:{' '}
                      <strong className="text-emerald-700 dark:text-emerald-300">
                        $
                        {confirmedReceipt.payload.paidAmountUsd.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                        })}
                      </strong>{' '}
                      · Nuevo saldo pendiente:{' '}
                      <strong>
                        $
                        {confirmedReceipt.payload.newPendingBalanceUsd.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                        })}
                      </strong>
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      Archivo: {confirmedReceipt.filename}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canSendReceiptWhatsApp && (
                    <button
                      type="button"
                      data-testid="receipt-confirm-whatsapp-btn"
                      disabled={isSendingWhatsApp}
                      onClick={() =>
                        handleSendReceiptViaWhatsApp(confirmedReceipt.payload, {
                          alreadyDownloadedPdf: true,
                        })
                      }
                      className="px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] disabled:opacity-60 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {isSendingWhatsApp ? 'Preparando...' : 'Enviar PDF por WhatsApp'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="receipt-confirm-download-btn"
                    onClick={() =>
                      downloadCollectionReceiptPdf(
                        confirmedReceipt.payload,
                        uiConfig.logoUrlOrBase64
                      )
                    }
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>Descargar PDF</span>
                  </button>
                  <button
                    type="button"
                    data-testid="receipt-confirm-print-btn"
                    onClick={() =>
                      printCollectionReceipt(
                        confirmedReceipt.payload,
                        uiConfig.logoUrlOrBase64
                      )
                    }
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5 shrink-0" />
                    <span>Imprimir</span>
                  </button>
                  <button
                    type="button"
                    data-testid="receipt-confirm-close-btn"
                    onClick={() => setConfirmedReceipt(null)}
                    className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5 shrink-0" />
                    <span>Cerrar</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Formulario */}
              <form
                onSubmit={handleSubmitFollowUp}
                className="lg:col-span-7 flex flex-col gap-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4"
              >
                {/* Resumen de Saldos de Factura */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800 text-xs">
                  <div className="min-w-0 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Original</div>
                    <div
                      data-testid="modal-invoice-original"
                      className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5 truncate"
                    >
                      $
                      {activeModalInvoice.originalAmountUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                  <div className="min-w-0 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Abonos / NC
                    </div>
                    <div
                      data-testid="modal-invoice-credits"
                      className="font-bold text-sky-600 dark:text-sky-400 tabular-nums mt-0.5 truncate"
                    >
                      $
                      {activeModalInvoice.appliedCreditsUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                  <div className="min-w-0 bg-amber-50/70 dark:bg-amber-500/10 p-2.5 rounded-xl border border-amber-200 dark:border-amber-500/30">
                    <div className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                      Saldo Pendiente
                    </div>
                    <div
                      data-testid="modal-invoice-pending"
                      className="font-extrabold text-amber-700 dark:text-amber-400 text-sm tabular-nums mt-0.5 truncate"
                    >
                      $
                      {activeModalInvoice.pendingBalanceUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                </div>

                {/* Aviso si el perfil restringe registro de cobros y emisión de recibo PDF */}
                {!canRecordPaymentReceipt && (
                  <div
                    data-testid="collection-payment-restricted-notice"
                    className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 text-[11px] font-medium text-amber-800 dark:text-amber-300"
                  >
                    Registro de cobros y emisión de Recibo PDF restringidos para este perfil. Solo puede registrar seguimiento de promesas.
                  </div>
                )}

                {/* Estado de Gestión */}
                <div>
                  <label
                    htmlFor="collection-status-select"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Estado de Gestión de Cobro
                  </label>
                  <select
                    id="collection-status-select"
                    data-testid="collection-status-select"
                    value={followUpStatus}
                    onChange={(e) =>
                      handleStatusChange(e.target.value as CollectionManagementStatus)
                    }
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-base sm:text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  >
                    {COLLECTION_STATUS_OPTIONS.filter(
                      (st) => canRecordPaymentReceipt || !isActualPaymentCollectionStatus(st)
                    ).map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Selector Visual Obligatorio de Forma de Pago */}
                {canRecordPaymentReceipt && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Forma de Pago <span className="text-amber-600 dark:text-amber-400">*</span>
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Seleccione el medio de recaudación
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Forma de Pago"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                  >
                    {PAYMENT_METHOD_OPTIONS.map((opt) => {
                      const active = paymentMethod === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`payment-method-${opt.id.toLowerCase()}`}
                          aria-pressed={active}
                          onClick={() => {
                            setPaymentMethod(opt.id);
                            setFormValidationError(null);
                          }}
                          className={`px-2 py-2.5 sm:p-2.5 rounded-xl border transition-all flex flex-col sm:flex-row items-center text-center sm:text-left gap-1.5 sm:gap-2.5 cursor-pointer ${
                            active
                              ? 'bg-amber-50/90 dark:bg-amber-500/15 border-amber-500 dark:border-amber-400 ring-2 ring-amber-400/20 text-slate-900 dark:text-amber-200 shadow-xs'
                              : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              active
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {opt.id === 'EFECTIVO' && <Banknote className="w-4 h-4" />}
                            {opt.id === 'TRANSFERENCIA' && <Landmark className="w-4 h-4" />}
                            {opt.id === 'CHEQUE' && <FileCheck2 className="w-4 h-4" />}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[11px] sm:text-xs font-bold leading-tight whitespace-nowrap">
                              {opt.label}
                            </span>
                            <span className="hidden sm:block text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {opt.hint}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                )}

                {/* Campos Condicionales por Forma de Pago */}
                {paymentMethod === 'TRANSFERENCIA' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70">
                    <div>
                      <label
                        htmlFor="collection-bank-input"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Banco Emisor / Destino
                      </label>
                      <input
                        id="collection-bank-input"
                        data-testid="collection-bank-input"
                        type="text"
                        required={isActualPaymentActive}
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="Ej: Banco Pichincha / Guayaquil"
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="collection-receipt-input"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        N° Comprobante / Referencia SPI
                      </label>
                      <input
                        id="collection-receipt-input"
                        data-testid="collection-receipt-input"
                        type="text"
                        required={isActualPaymentActive}
                        value={receiptNumber}
                        onChange={(e) => setReceiptNumber(e.target.value)}
                        placeholder="Ej: COMP-SPI-9012"
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                )}

                {paymentMethod === 'CHEQUE' && (
                  <div className="flex flex-col gap-3 p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="collection-bank-input"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Banco Emisor
                        </label>
                        <input
                          id="collection-bank-input"
                          data-testid="collection-bank-input"
                          type="text"
                          required={isActualPaymentActive}
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="Ej: Banco del Pacífico"
                          className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="collection-check-number-input"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          N° de Cheque
                        </label>
                        <input
                          id="collection-check-number-input"
                          data-testid="collection-check-number-input"
                          type="text"
                          required={isActualPaymentActive}
                          value={checkNumber}
                          onChange={(e) => setCheckNumber(e.target.value)}
                          placeholder="Ej: 00458912"
                          className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <div>
                        <label
                          htmlFor="collection-check-date-input"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Fecha del Cheque
                        </label>
                        <input
                          id="collection-check-date-input"
                          data-testid="collection-check-date-input"
                          type="date"
                          required={isActualPaymentActive}
                          value={checkDate}
                          onChange={(e) => handleCheckDateChange(e.target.value)}
                          className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>
                      <div>
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Condición del Cheque
                        </span>
                        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                          <button
                            type="button"
                            data-testid="check-type-al-dia"
                            onClick={() => setCheckType('AL_DIA')}
                            className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              checkType === 'AL_DIA'
                                ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            Al día
                          </button>
                          <button
                            type="button"
                            data-testid="check-type-posfechado"
                            onClick={() => setCheckType('POSFECHADO')}
                            className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              checkType === 'POSFECHADO'
                                ? 'bg-amber-500 text-slate-950'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            Posfechado
                          </button>
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      Nota legal en recibo: {CHEQUE_LEGAL_DISCLAIMER}
                    </p>
                  </div>
                )}

                {/* Monto y Comprobante (en Efectivo / Cheque opcional) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="collection-amount-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isActualPaymentActive
                        ? 'Monto Abonado / Cobrado ($ USD)'
                        : 'Monto Comprometido ($ USD)'}
                    </label>
                    <input
                      id="collection-amount-input"
                      data-testid="collection-amount-input"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 focus:outline-none focus:border-amber-500 tabular-nums"
                    />
                  </div>
                  {paymentMethod !== 'TRANSFERENCIA' ? (
                    <div>
                      <label
                        htmlFor="collection-receipt-input"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        N° Comprobante Interno / Retención{' '}
                        <span className="font-normal text-slate-400">(opcional)</span>
                      </label>
                      <input
                        id="collection-receipt-input"
                        data-testid="collection-receipt-input"
                        type="text"
                        value={receiptNumber}
                        onChange={(e) => setReceiptNumber(e.target.value)}
                        placeholder="Ej: RET-001-99201"
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor="collection-promise-date"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Promesa / Recordatorio Saldo
                      </label>
                      <input
                        id="collection-promise-date"
                        type="date"
                        required
                        value={promiseDate}
                        onChange={(e) => setPromiseDate(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  )}
                </div>

                {/* Fecha de Promesa y Hora de Alerta */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {paymentMethod !== 'TRANSFERENCIA' && (
                    <div>
                      <label
                        htmlFor="collection-promise-date"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Fecha de Promesa / Recordatorio
                      </label>
                      <input
                        id="collection-promise-date"
                        type="date"
                        required
                        value={promiseDate}
                        onChange={(e) => setPromiseDate(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  )}
                  <div className={paymentMethod === 'TRANSFERENCIA' ? 'sm:col-span-2' : ''}>
                    <label
                      htmlFor="collection-reminder-time"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Hora de Alerta
                    </label>
                    <input
                      id="collection-reminder-time"
                      type="time"
                      required
                      value={reminderTime}
                      onChange={(e) => setReminderTime(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Observaciones */}
                <div>
                  <label
                    htmlFor="collection-notes-input"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Observaciones y Acuerdo con el Cliente
                  </label>
                  <textarea
                    id="collection-notes-input"
                    data-testid="collection-notes-input"
                    rows={2}
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="Detalle el acuerdo de pago, persona contactada o notas para el recibo..."
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                  />
                </div>

                {/* Campo Compacto: WhatsApp del Cliente (+593 Ecuador) */}
                <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="collection-whatsapp-phone-input"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <WhatsAppIcon className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                      <span>WhatsApp del Cliente</span>
                    </label>
                    {normalizedWhatsAppPhone.isMobileValid ? (
                      <span
                        data-testid="whatsapp-normalized-badge"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300"
                      >
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>{normalizedWhatsAppPhone.displayFormatted}</span>
                      </span>
                    ) : (
                      <span
                        data-testid="whatsapp-landline-warning"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 border border-amber-300/80 dark:border-amber-500/30 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                      >
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>
                          {normalizedWhatsAppPhone.warningMessage ||
                            'Teléfono fijo detectado — ingrese celular WhatsApp'}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      ref={whatsAppInputRef}
                      id="collection-whatsapp-phone-input"
                      data-testid="collection-whatsapp-phone-input"
                      type="tel"
                      readOnly={!canEditClientWhatsApp}
                      value={whatsAppPhoneInput}
                      onChange={(e) => {
                        if (!canEditClientWhatsApp) return;
                        setWhatsAppPhoneInput(e.target.value);
                        setWhatsAppInlineError(null);
                      }}
                      placeholder="Ej: 099 123 4567 o +593 99 123 4567"
                      className={`flex-1 border rounded-xl px-3 py-1.5 text-xs font-mono placeholder:text-slate-400 focus:outline-none ${
                        !canEditClientWhatsApp
                          ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 cursor-not-allowed border-slate-200 dark:border-slate-700'
                          : normalizedWhatsAppPhone.isMobileValid
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-emerald-300 dark:border-emerald-600/60 focus:border-[#25D366]'
                          : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-amber-300 dark:border-amber-600/60 focus:border-amber-500'
                      }`}
                    />
                    {canEditClientWhatsApp &&
                      onUpdateClientPhone &&
                      whatsAppPhoneWasEdited &&
                      normalizedWhatsAppPhone.isMobileValid && (
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 font-medium cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            data-testid="checkbox-save-client-phone"
                            checked={savePhoneToClient}
                            onChange={(e) => setSavePhoneToClient(e.target.checked)}
                            className="w-3.5 h-3.5 rounded accent-[#25D366]"
                          />
                          <span>Actualizar en cliente</span>
                        </label>
                      )}
                  </div>

                  {!canEditClientWhatsApp && (
                    <div
                      data-testid="whatsapp-edit-locked-note"
                      className="text-[10px] text-slate-500 dark:text-slate-400"
                    >
                      Edición de teléfono WhatsApp del cliente bloqueada por perfil.
                    </div>
                  )}

                  {whatsAppInlineError && (
                    <div
                      data-testid="whatsapp-inline-error"
                      className="text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 rounded-lg px-2.5 py-1.5"
                    >
                      {whatsAppInlineError}
                    </div>
                  )}
                </div>

                {/* Switch: Generar Recibo PDF al guardar + Checkbox WhatsApp */}
                {canRecordPaymentReceipt && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 px-3.5 py-2.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          Generar Recibo PDF al guardar
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {generateReceiptOnSave
                            ? 'Descuenta el abono del saldo pendiente y emite el Recibo Oficial PDF.'
                            : 'Solo registra seguimiento en bitácora sin emitir recibo ni descontar saldo.'}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={generateReceiptOnSave}
                        aria-label="Generar Recibo PDF al guardar"
                        data-testid="toggle-generate-receipt-pdf"
                        onClick={() => setGenerateReceiptOnSave((prev) => !prev)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          generateReceiptOnSave
                            ? 'bg-amber-500'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            generateReceiptOnSave ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {generateReceiptOnSave && canSendReceiptWhatsApp && (
                      <label className="flex items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 text-xs text-slate-700 dark:text-slate-200 font-medium cursor-pointer select-none">
                        <input
                          type="checkbox"
                          data-testid="checkbox-open-whatsapp-on-save"
                          checked={openWhatsAppOnSave}
                          onChange={(e) => setOpenWhatsAppOnSave(e.target.checked)}
                          className="w-4 h-4 rounded accent-[#25D366] cursor-pointer"
                        />
                        <WhatsAppIcon className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                        <span>Abrir envío por WhatsApp al guardar</span>
                      </label>
                    )}
                  </div>
                )}

                {formValidationError && (
                  <div
                    role="alert"
                    className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-medium"
                  >
                    {formValidationError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveInvoiceIdForModal(null);
                      setConfirmedReceipt(null);
                      setWhatsAppConfirmationAlert(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    Cerrar
                  </button>
                  <button
                    type="submit"
                    data-testid="submit-collection-btn"
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>
                      {canRecordPaymentReceipt && generateReceiptOnSave
                        ? 'Registrar Cobro y Generar PDF'
                        : 'Guardar Seguimiento'}
                    </span>
                  </button>
                </div>
              </form>

              {/* Historial Cronológico */}
              <div className="lg:col-span-5 flex flex-col gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <History className="w-4 h-4 text-amber-500" />
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      Historial ({activeModalInvoice.followUps.length})
                    </h4>
                  </div>
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                    Bitácora sincronizada
                  </span>
                </div>

                <div
                  data-testid="collection-history-list"
                  className="flex flex-col gap-2.5 max-h-[460px] overflow-y-auto pr-1"
                >
                  {activeModalInvoice.followUps.length === 0 ? (
                    <div className="text-xs text-slate-400 italic py-10 text-center">
                      No existen gestiones previas para esta factura.
                    </div>
                  ) : (
                    activeModalInvoice.followUps.map((fup) => {
                      const canDownloadReceipt = Boolean(
                        fup.officialReceiptCode ||
                          fup.isActualPayment ||
                          isActualPaymentCollectionStatus(fup.status)
                      );
                      return (
                        <div
                          key={fup.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 flex flex-col gap-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-bold text-slate-900 dark:text-amber-300">
                              {fup.status}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono shrink-0">
                              {fup.createdAt}
                            </span>
                          </div>

                          {/* Badge de Forma de Pago + Recibo Correlativo */}
                          {(fup.paymentMethod || fup.officialReceiptCode) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {fup.paymentMethod && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                    fup.paymentMethod === 'EFECTIVO'
                                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                                      : fup.paymentMethod === 'TRANSFERENCIA'
                                      ? 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30'
                                      : 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                                  }`}
                                >
                                  {fup.paymentMethod === 'EFECTIVO' && (
                                    <Banknote className="w-3 h-3" />
                                  )}
                                  {fup.paymentMethod === 'TRANSFERENCIA' && (
                                    <Landmark className="w-3 h-3" />
                                  )}
                                  {fup.paymentMethod === 'CHEQUE' && (
                                    <FileCheck2 className="w-3 h-3" />
                                  )}
                                  <span>{formatPaymentMethodLabel(fup.paymentMethod)}</span>
                                </span>
                              )}
                              {fup.officialReceiptCode && (
                                <span className="font-mono text-[10px] font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded-md">
                                  {fup.officialReceiptCode}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Detalle bancario / cheque si aplica */}
                          {fup.bankName && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              Banco: <strong>{fup.bankName}</strong>
                              {fup.checkNumber && (
                                <>
                                  {' '}
                                  · Chq #{fup.checkNumber} ({formatCheckTypeLabel(fup.checkType)}
                                  {fup.checkDate ? ` · ${fup.checkDate}` : ''})
                                </>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                            <span>
                              Promesa: <strong>{fup.promiseDate}</strong> ({fup.reminderTime})
                            </span>
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
                              $
                              {fup.committedOrPaidAmountUsd.toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                              })}
                            </span>
                            <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400">
                              {fup.receiptNumber}
                            </span>
                          </div>

                          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                            {fup.notes}
                          </p>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60">
                            <span className="text-[10px] text-slate-400 truncate">
                              {fup.registeredBy} ({fup.registeredRole})
                            </span>
                            {canDownloadReceipt && (
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {canSendReceiptWhatsApp && (
                                  <button
                                    type="button"
                                    data-testid={`whatsapp-receipt-btn-${fup.id}`}
                                    disabled={isSendingWhatsApp}
                                    onClick={() =>
                                      handleResendHistoryReceiptWhatsApp(activeModalInvoice, fup)
                                    }
                                    className="px-2 py-1 rounded-lg bg-[#25D366] hover:bg-[#1EBE5D] disabled:opacity-60 text-white font-bold text-[10px] inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap shadow-xs"
                                  >
                                    <WhatsAppIcon className="w-3 h-3 shrink-0" />
                                    <span>WhatsApp</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  data-testid={`reprint-receipt-btn-${fup.id}`}
                                  onClick={() =>
                                    handleReopenOrDownloadReceipt(activeModalInvoice, fup)
                                  }
                                  className="px-2 py-1 rounded-lg bg-white hover:bg-amber-50 dark:bg-slate-900 dark:hover:bg-amber-500/15 border border-slate-200 dark:border-slate-700 hover:border-amber-400 text-slate-700 dark:text-amber-300 font-semibold text-[10px] inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                                >
                                  <FileText className="w-3 h-3 shrink-0" />
                                  <span>Ver / Descargar PDF</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </ModalShell>

      {/* Modal para registrar una nueva factura real */}
      <ModalShell
        isOpen={isCreateInvoiceModalOpen}
        onClose={() => setIsCreateInvoiceModalOpen(false)}
        title="Registrar nueva factura por cobrar"
        subtitle="Sincronización instantánea con Cobros, Mis Clientes y Visitas en campo"
        icon={<FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
        maxWidthClass="max-w-lg"
        testId="create-invoice-modal"
      >
        <form onSubmit={handleSubmitCreateInvoice} className="space-y-4">
          {createInvoiceError && (
            <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
              {createInvoiceError}
            </div>
          )}

          {clients.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Seleccionar cliente registrado (opcional)
              </label>
              <select
                data-testid="new-invoice-client-select"
                value={newInvClientId}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setNewInvClientId(chosenId);
                  const found = clients.find((c) => c.id === chosenId);
                  if (found) {
                    setNewInvClientName(found.razonSocial || found.nombreComercial);
                    setNewInvClientRuc(found.ruc);
                  }
                }}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              >
                <option value="">— Ingresar cliente manualmente —</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombreComercial} · RUC {c.ruc}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Cliente *
              </label>
              <input
                type="text"
                required
                data-testid="new-invoice-client-name-input"
                value={newInvClientName}
                onChange={(e) => setNewInvClientName(e.target.value)}
                placeholder="Razón social o comercial"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                RUC / Cédula *
              </label>
              <input
                type="text"
                required
                data-testid="new-invoice-client-ruc-input"
                value={newInvClientRuc}
                onChange={(e) => setNewInvClientRuc(e.target.value)}
                placeholder="099..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                N° Factura *
              </label>
              <input
                type="text"
                required
                data-testid="new-invoice-number-input"
                value={newInvNumber}
                onChange={(e) => setNewInvNumber(e.target.value)}
                placeholder="FAC-001-0001"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Vencimiento *
              </label>
              <input
                type="date"
                required
                data-testid="new-invoice-duedate-input"
                value={newInvDueDate}
                onChange={(e) => setNewInvDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Monto ($ USD) *
              </label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                data-testid="new-invoice-amount-input"
                value={newInvAmountUsd}
                onChange={(e) => setNewInvAmountUsd(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 geo-safe-bottom">
            <button
              type="button"
              onClick={() => setIsCreateInvoiceModalOpen(false)}
              className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="submit-create-invoice-btn"
              className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              Guardar factura
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
};
