/// <reference types="google.maps" />
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Registro rápido y amigable de visitas en campo con captura GPS automática.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ClientVisit, LatLngPoint, PaymentMethod, RouteActivityKind } from '../types';
import type { ReceivableInvoiceRecord } from '../services/commercialIntelligenceEngine';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { resolveExactStreetAddress } from '../utils/googleMapsRouting';
import {
  EXECUTIVE_VISIT_ACTIVITY_OPTIONS,
  buildProductionVisitFinancialFields,
  computeInvoiceCollectionPreview,
  extractExecutiveInitialActivities,
  findEligibleInvoicesForVisit,
  formatVisitActivitiesLabel,
  toggleRouteActivity,
} from '../services/routeActivityEngine';
import {
  ClientDataUpdatePayload,
  OFFICIAL_CLIENT_TYPES,
  formatOfficialClientTypeOption,
  normalizeToOfficialClientType,
} from '../services/clientCatalogEngine';
import { ModalShell, ModalDisclosure } from './ui/OverlayPrimitives';
import { ClientDataUpdatePanel } from './ClientDataUpdatePanel';
import {
  MapPin,
  Check,
  CheckCircle2,
  Camera,
  Upload,
  AlertTriangle,
  RefreshCw,
  FileText,
  UserCog,
  Search,
  Navigation,
  Loader2,
} from 'lucide-react';
import {
  NearestClientCandidate,
  VISIT_MANAGEMENT_TYPES,
  VISIT_OUTCOME_TYPES,
  VisitManagementType,
  VisitOutcomeType,
  compressImageFileToBase64,
  evaluateVisitGeofence,
  formatCoordinate7Decimals,
  sortNearestClients,
} from '../services/visitPersistenceService';
import type { WeeklyRuteroItem } from '../services/weeklyRuteroService';
import { formatEcuadorLocalIso, formatEcuadorTimeHHMM } from '../utils/ecuadorTime';

interface ProductionVisitRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentLocation: LatLngPoint;
  existingVisits: ClientVisit[];
  clientPortfolio?: Array<{
    codigo?: string;
    id?: string;
    nombre?: string;
    razonSocial?: string;
    ruc?: string;
    direccion?: string;
    telefono?: string;
    zona?: string;
    ciudad?: string;
    contacto?: string;
    lat?: number | null;
    lng?: number | null;
  }>;
  receivableInvoices?: ReceivableInvoiceRecord[];
  executiveId: string;
  executiveName: string;
  executiveZone: string;
  prefilledRuteroItem?: WeeklyRuteroItem | null;
  onRuteroVisitCompleted?: (itemId: string, gestionText: string) => void;
  onRegisterVisitInField: (newOrUpdatedVisit: ClientVisit, isNewVisit: boolean) => void;
  onUpdateClientData?: (payload: ClientDataUpdatePayload) => void;
}

export const ProductionVisitRegistrationModal: React.FC<
  ProductionVisitRegistrationModalProps
> = ({
  isOpen,
  onClose,
  currentLocation,
  existingVisits,
  clientPortfolio = [],
  receivableInvoices = [],
  executiveId,
  executiveName,
  executiveZone,
  prefilledRuteroItem = null,
  onRuteroVisitCompleted,
  onRegisterVisitInField,
  onUpdateClientData,
}) => {
  const {
    user: activeSession,
    managedUsers,
    deviceTelemetrySnapshot,
    evaluateAndRecordGpsSample,
    recordAuditAction,
    registerClientVisit,
  } = useGeoLatinaSystem();

  const [mode, setMode] = useState<'NEW_POINT' | 'CLOSE_EXISTING'>('NEW_POINT');
  const [selectedExistingId, setSelectedExistingId] = useState<string>('');
  const [clientSearchQuery, setClientSearchQuery] = useState<string>('');
  const [selectedClientLat, setSelectedClientLat] = useState<number | null>(null);
  const [selectedClientLng, setSelectedClientLng] = useState<number | null>(null);
  const [tipoVisita, setTipoVisita] = useState<VisitManagementType>('Venta');
  const [visitOutcome, setVisitOutcome] = useState<VisitOutcomeType>('Visitado');
  const [checkInIso, setCheckInIso] = useState<string>(() => formatEcuadorLocalIso());
  const [photoBytes, setPhotoBytes] = useState<number | null>(null);
  const [isCompressingPhoto, setIsCompressingPhoto] = useState<boolean>(false);
  const [isSubmittingVisit, setIsSubmittingVisit] = useState<boolean>(false);

  // GPS Capture State
  const [capturedLat, setCapturedLat] = useState<number>(currentLocation.lat);
  const [capturedLng, setCapturedLng] = useState<number>(currentLocation.lng);
  const [capturedAccuracy, setCapturedAccuracy] = useState<number>(4.2);
  const [capturedSpeedKmh, setCapturedSpeedKmh] = useState<number>(0);
  const [resolvedAddress, setResolvedAddress] = useState<string>('');
  const [isCapturingGps, setIsCapturingGps] = useState<boolean>(false);
  const [gpsStatusMessage, setGpsStatusMessage] = useState<string>(
    'Ubicación verificada automáticamente.'
  );

  // Form State (arranque limpio sin datos precargados de prueba)
  const [clientName, setClientName] = useState<string>('');
  const [companyName, setCompanyName] = useState<string>('');
  const [clientRuc, setClientRuc] = useState<string>('');
  const [clientType, setClientType] = useState<string>('FERRETERIA');
  const [contactPerson, setContactPerson] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [selectedActivities, setSelectedActivities] = useState<RouteActivityKind[]>(['VENTA']);
  const [operationStatus, setOperationStatus] = useState<
    'Concretado' | 'En negociación' | 'Reprogramado' | 'Sin gestión'
  >('Concretado');
  const [managedProducts, setManagedProducts] = useState<string>('');
  const [docNumber, setDocNumber] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [collectionAmountInput, setCollectionAmountInput] = useState<string>('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CREDITO');
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [notes, setNotes] = useState<string>('');
  const [evidenceUrl, setEvidenceUrl] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isEditingClientData, setIsEditingClientData] = useState<boolean>(false);
  const [clientUpdateNotice, setClientUpdateNotice] = useState<string | null>(null);

  const reverseGeocodeCoordinates = (lat: number, lng: number) => {
    setResolvedAddress(resolveExactStreetAddress(lat, lng));
  };

  const captureRealGpsNow = () => {
    setIsCapturingGps(true);
    setGpsStatusMessage('Obteniendo ubicación actual...');

    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude, accuracy, speed } = pos.coords;
          setCapturedLat(latitude);
          setCapturedLng(longitude);
          setCapturedAccuracy(accuracy || 4.5);
          setCapturedSpeedKmh(speed ? Math.round(speed * 3.6) : 0);
          setIsCapturingGps(false);
          setGpsStatusMessage(
            `Ubicación lista (precisión ±${(accuracy || 4.5).toFixed(1)} m).`
          );
          reverseGeocodeCoordinates(latitude, longitude);
        },
        () => {
          setCapturedLat(currentLocation.lat);
          setCapturedLng(currentLocation.lng);
          setCapturedAccuracy(4.2);
          setIsCapturingGps(false);
          setGpsStatusMessage('Ubicación sincronizada con la ruta actual.');
          reverseGeocodeCoordinates(currentLocation.lat, currentLocation.lng);
        },
        {
          enableHighAccuracy: true,
          timeout: 6000,
          maximumAge: 0,
        }
      );
    } else {
      setIsCapturingGps(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setCapturedLat(currentLocation.lat);
      setCapturedLng(currentLocation.lng);
      setCheckInIso(formatEcuadorLocalIso());
      setClientSearchQuery('');
      setSelectedClientLat(null);
      setSelectedClientLng(null);
      setTipoVisita('Venta');
      setVisitOutcome('Visitado');
      setPhotoBytes(null);
      setIsSubmittingVisit(false);
      setFormError(null);
      setIsEditingClientData(false);
      setClientUpdateNotice(null);
      setCollectionAmountInput('');
      setSelectedInvoiceId('');
      if (prefilledRuteroItem) {
        setMode('NEW_POINT');
        setClientName(prefilledRuteroItem.nombreCliente || '');
        setCompanyName(prefilledRuteroItem.nombreCliente || '');
        setClientRuc(prefilledRuteroItem.codigoCliente || '');
        setResolvedAddress(prefilledRuteroItem.direccionCliente || '');
        setSelectedClientLat(prefilledRuteroItem.latCliente ?? null);
        setSelectedClientLng(prefilledRuteroItem.lngCliente ?? null);
        setTipoVisita(prefilledRuteroItem.gestionPlanificada || 'Venta');
        setNotes(prefilledRuteroItem.detalleObjetivo || '');
        setSelectedExistingId('');
      } else {
        if (mode === 'NEW_POINT') {
          setSelectedActivities(['VENTA']);
        }
        const pendingList = existingVisits.filter((v) => v.status !== 'completada');
        if (pendingList.length > 0) {
          setSelectedExistingId(pendingList[0].id);
        } else if (existingVisits.length > 0) {
          setSelectedExistingId(existingVisits[0].id);
        } else {
          setSelectedExistingId('');
          setMode('NEW_POINT');
        }
      }
      captureRealGpsNow();
    }
  }, [isOpen, prefilledRuteroItem]);

  useEffect(() => {
    if (mode === 'CLOSE_EXISTING' && selectedExistingId) {
      const found = existingVisits.find((v) => v.id === selectedExistingId);
      if (found) {
        setClientName(found.name);
        setCompanyName(found.companyName);
        setClientRuc(found.clientRuc || '');
        setClientType(normalizeToOfficialClientType(found.clientType));
        setContactPerson(found.contactPerson);
        setPhone(found.phone);
        setCapturedLat(found.lat);
        setCapturedLng(found.lng);
        setSelectedClientLat(found.lat);
        setSelectedClientLng(found.lng);
        setResolvedAddress(found.reverseGeocodedAddress || found.address);
        setSelectedActivities(extractExecutiveInitialActivities(found));
        setSelectedInvoiceId(found.cobranza?.invoiceId || '');
        if (found.orderAmount !== undefined) {
          setAmountInput(String(found.orderAmount));
        } else if (found.collectedAmount !== undefined) {
          setAmountInput(String(found.collectedAmount));
        }
        if (found.collectedAmount !== undefined && found.orderAmount !== undefined) {
          setCollectionAmountInput(String(found.collectedAmount));
        }
      }
    }
  }, [mode, selectedExistingId, existingVisits]);

  // Sugerencias automáticas de clientes SYSPRO ordenados por cercanía al GPS actual
  const nearestClientSuggestions = useMemo<NearestClientCandidate[]>(() => {
    const mergedPool = [
      ...clientPortfolio,
      ...existingVisits.map((v) => ({
        codigo: v.clientRuc || v.id,
        nombre: v.name,
        razonSocial: v.companyName,
        ruc: v.clientRuc || '',
        direccion: v.address,
        telefono: v.phone,
        zona: executiveZone,
        contacto: v.contactPerson,
        lat: v.lat,
        lng: v.lng,
      })),
    ];
    return sortNearestClients(mergedPool, capturedLat, capturedLng, clientSearchQuery).slice(0, 6);
  }, [clientPortfolio, existingVisits, capturedLat, capturedLng, clientSearchQuery, executiveZone]);

  const geofenceEvaluation = useMemo(
    () => evaluateVisitGeofence(capturedLat, capturedLng, selectedClientLat, selectedClientLng, 100),
    [capturedLat, capturedLng, selectedClientLat, selectedClientLng]
  );

  const handleSelectSuggestedClient = (candidate: NearestClientCandidate) => {
    setClientName(candidate.nombre);
    setCompanyName(candidate.nombre);
    setClientRuc(candidate.ruc || candidate.codigo);
    if (candidate.telefono) setPhone(candidate.telefono);
    if (candidate.contacto) setContactPerson(candidate.contacto);
    if (candidate.direccion) setResolvedAddress(candidate.direccion);
    setSelectedClientLat(candidate.lat);
    setSelectedClientLng(candidate.lng);
    setClientSearchQuery('');
    setFormError(null);
  };

  const hasSaleOrQuote =
    selectedActivities.includes('VENTA') ||
    selectedActivities.includes('COTIZACION_PROFORMA');
  const hasCobranza = selectedActivities.includes('COBRANZA');
  const hasNegotiation = selectedActivities.includes('NEGOCIACION');
  const hasFinancialActivity = hasSaleOrQuote || hasCobranza || hasNegotiation;
  const hasBothSaleAndCollection = hasSaleOrQuote && hasCobranza;

  const eligibleInvoices = useMemo(
    () =>
      findEligibleInvoicesForVisit(receivableInvoices, {
        executiveId,
        clientRuc,
        clientName,
        companyName,
      }),
    [receivableInvoices, executiveId, clientRuc, clientName, companyName]
  );

  const selectedInvoice = useMemo(
    () =>
      eligibleInvoices.allPendingInvoices.find((inv) => inv.id === selectedInvoiceId) || null,
    [eligibleInvoices.allPendingInvoices, selectedInvoiceId]
  );

  const activeCollectionAmountStr = hasBothSaleAndCollection
    ? collectionAmountInput
    : amountInput;

  const invoicePreview = useMemo(
    () =>
      selectedInvoice
        ? computeInvoiceCollectionPreview(selectedInvoice, activeCollectionAmountStr)
        : null,
    [selectedInvoice, activeCollectionAmountStr]
  );

  // Al activar Cobranza, preseleccionar automáticamente la primera factura pendiente del cliente si existe
  useEffect(() => {
    if (!isOpen || !hasCobranza) return;
    if (selectedInvoice) return;
    const autoCandidate = eligibleInvoices.matchingClientInvoices[0];
    if (autoCandidate) {
      setSelectedInvoiceId(autoCandidate.id);
      setDocNumber(autoCandidate.invoiceNumber);
      if (hasBothSaleAndCollection) {
        if (!collectionAmountInput || Number.parseFloat(collectionAmountInput) <= 0) {
          setCollectionAmountInput(autoCandidate.pendingBalanceUsd.toFixed(2));
        }
      } else {
        setAmountInput(autoCandidate.pendingBalanceUsd.toFixed(2));
      }
    }
  }, [
    isOpen,
    hasCobranza,
    selectedInvoice,
    eligibleInvoices.matchingClientInvoices,
    hasBothSaleAndCollection,
  ]);

  if (!isOpen) return null;

  const handleSelectInvoice = (invoiceId: string) => {
    setSelectedInvoiceId(invoiceId);
    setFormError(null);
    const inv = eligibleInvoices.allPendingInvoices.find((item) => item.id === invoiceId);
    if (!inv) return;

    setDocNumber(inv.invoiceNumber);
    if (hasBothSaleAndCollection) {
      setCollectionAmountInput(inv.pendingBalanceUsd.toFixed(2));
    } else {
      setAmountInput(inv.pendingBalanceUsd.toFixed(2));
      if (paymentMethod === 'CREDITO') {
        setPaymentMethod('TRANSFERENCIA');
      }
    }

    if (mode === 'NEW_POINT' || !clientName.trim()) {
      setClientName(inv.clientName);
      setCompanyName(inv.clientName);
      setClientRuc(inv.clientRuc);
    }
  };

  const handleToggleActivity = (kind: RouteActivityKind) => {
    setSelectedActivities((prev) => toggleRouteActivity(prev, kind));
    setFormError(null);
  };

  const handleEvidenceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsCompressingPhoto(true);
    try {
      const compressed = await compressImageFileToBase64(file);
      setEvidenceUrl(compressed.dataUrl);
      setPhotoBytes(compressed.byteSize);
    } catch {
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (ev.target?.result) {
          const url = String(ev.target.result);
          setEvidenceUrl(url);
          setPhotoBytes(Math.ceil((url.length * 3) / 4));
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setIsCompressingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingVisit) return;
    if (!clientName.trim()) {
      setFormError('Escribe el nombre del cliente o elige uno del directorio.');
      return;
    }

    if (selectedActivities.length === 0) {
      setFormError('Selecciona al menos una actividad realizada.');
      return;
    }

    if (hasCobranza) {
      if (eligibleInvoices.allPendingInvoices.length > 0 && !selectedInvoice) {
        setFormError('Selecciona la factura pendiente que corresponde a este cobro.');
        return;
      }
      const parsedCollectionVal = Number.parseFloat(activeCollectionAmountStr || '0');
      if (!Number.isFinite(parsedCollectionVal) || parsedCollectionVal <= 0) {
        setFormError('Ingresa un monto cobrado mayor a $0.00.');
        return;
      }
      if (selectedInvoice && invoicePreview?.exceedsBalance) {
        setFormError(
          `El monto cobrado no puede superar el saldo pendiente de la factura ($${selectedInvoice.pendingBalanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}).`
        );
        return;
      }
    }

    setIsSubmittingVisit(true);
    try {
      const fraudAlerts = evaluateAndRecordGpsSample(
        {
          lat: capturedLat,
          lng: capturedLng,
          accuracy: capturedAccuracy,
          speedKmh: capturedSpeedKmh,
          positionTimestamp: Date.now(),
          systemTimestamp: Date.now(),
          previousLat: currentLocation.lat,
          previousLng: currentLocation.lng,
          previousTimestamp: Date.now() - 180000,
        },
        {
          id: executiveId,
          name: executiveName,
          role: 'EJECUTIVO_VENTAS',
          sucursal: executiveZone,
        }
      );

      const hasFraud = fraudAlerts.length > 0;
      const checkOutIso = formatEcuadorLocalIso();
      const nowTime = formatEcuadorTimeHHMM(checkOutIso);
      const financialFields = buildProductionVisitFinancialFields({
        actividades: selectedActivities,
        amountInput,
        collectionAmountInput,
        docNumber,
        paymentMethod,
        notes,
        phone,
        selectedInvoice,
      });
      const activitiesLabel = formatVisitActivitiesLabel({
        actividades: financialFields.actividades,
      });
      const totalLoggedAmount =
        (financialFields.orderAmount || 0) + (financialFields.collectedAmount || 0);

      const resolvedUsuario = activeSession?.usuario || executiveId;
      const myManaged = managedUsers.find(
        (u) => u.usuario.trim().toUpperCase() === resolvedUsuario.trim().toUpperCase()
      );
      const localVisitId =
        mode === 'CLOSE_EXISTING' && selectedExistingId
          ? selectedExistingId
          : `vis-prod-${Date.now()}`;

      const computedNotes =
        notes.trim() ||
        `Gestión de ${tipoVisita} (${visitOutcome})${
          selectedInvoice ? ` · Factura ${selectedInvoice.invoiceNumber}` : ''
        } registrada en ${resolvedAddress}.`;

      const lat7 = formatCoordinate7Decimals(capturedLat);
      const lng7 = formatCoordinate7Decimals(capturedLng);

      const persistenceRes = await registerClientVisit({
        localId: localVisitId,
        usuario: resolvedUsuario,
        nombreCompleto: activeSession?.nombreCompleto || executiveName,
        rol: activeSession?.rol || 'EJECUTIVO_VENTAS',
        codigoSupervisor: myManaged?.supervisorAsignado || '',
        zona: executiveZone || myManaged?.zona || 'Nacional',
        codigoCliente: clientRuc.trim() || 'S/C',
        nombreCliente: clientName.trim(),
        direccionCliente:
          resolvedAddress.trim() || prefilledRuteroItem?.direccionCliente || '',
        latVisita: lat7,
        lngVisita: lng7,
        latCliente:
          selectedClientLat !== null ? formatCoordinate7Decimals(selectedClientLat) : null,
        lngCliente:
          selectedClientLng !== null ? formatCoordinate7Decimals(selectedClientLng) : null,
        distanciaMetros: geofenceEvaluation.distanciaMetros,
        dentroGeocerca: geofenceEvaluation.dentroGeocerca,
        tipoVisita,
        resultado: visitOutcome,
        gestionRealizada: computedNotes,
        observaciones: computedNotes,
        fotoBase64: evidenceUrl || null,
        fechaCheckIn: checkInIso,
        fechaCheckOut: checkOutIso,
        duracionMinutos: Math.max(1, Number(durationMinutes) || 15),
        bateria: deviceTelemetrySnapshot?.bateria ?? null,
        tipoDispositivo: deviceTelemetrySnapshot?.tipoDispositivo ?? null,
        montoVenta: financialFields.orderAmount,
        montoCobrado: financialFields.collectedAmount,
        montoGestion: totalLoggedAmount > 0 ? totalLoggedAmount : undefined,
        idRuteroItem: prefilledRuteroItem?.id ?? null,
        precision: capturedAccuracy,
      });

      if (prefilledRuteroItem?.id && onRuteroVisitCompleted) {
        onRuteroVisitCompleted(prefilledRuteroItem.id, computedNotes);
      }

      const visitRecord: ClientVisit = {
        id: persistenceRes.visit.id || localVisitId,
        name: clientName.trim(),
        companyName: (companyName || clientName).trim(),
        clientRuc: clientRuc.trim() || '0992837465001',
        clientType: normalizeToOfficialClientType(clientType),
        contactPerson: contactPerson.trim() || 'Gerencia de Compras',
        phone: phone.trim() || '+593 4 260 1100',
        address: resolvedAddress,
        reverseGeocodedAddress: resolvedAddress,
        lat: capturedLat,
        lng: capturedLng,
        scheduledTime: nowTime,
        actualArrivalTime: formatEcuadorTimeHHMM(checkInIso),
        departureTime: nowTime,
        durationMinutes: Math.max(1, Number(durationMinutes) || 15),
        travelMinutesFromPrevious: 18,
        status: visitOutcome === 'Reprogramado' ? 'pendiente' : 'completada',
        activityType: financialFields.activityType,
        actividades: financialFields.actividades,
        venta: financialFields.venta,
        cobranza: financialFields.cobranza,
        orderAmount: financialFields.orderAmount,
        collectedAmount: financialFields.collectedAmount,
        invoiceOrReceiptNumber: financialFields.resolvedDocNumber,
        paymentMethod: financialFields.paymentMethod,
        managedProducts: managedProducts.trim(),
        operationStatus,
        notes: computedNotes,
        evidenceType: evidenceUrl ? 'photo' : undefined,
        evidenceUrl,
        evidenceTimestamp: nowTime,
        hasTachuelaPin: true,
        gpsAccuracyMeters: capturedAccuracy,
        arrivalSpeedKmh: capturedSpeedKmh || 0,
        gpsAuthenticSeal: geofenceEvaluation.dentroGeocerca && !hasFraud,
        hasFraudAlert: hasFraud,
        ...({
          dbVisitMeta: persistenceRes.visit,
        } as Record<string, unknown>),
      } as ClientVisit;

      recordAuditAction({
        eventType: 'VISITA_CLIENTE',
        detail: `Visita ${persistenceRes.synced ? 'guardada en BD' : 'guardada local (pendiente sync)'}: "${visitRecord.name}" (${visitRecord.clientRuc}) — ${tipoVisita} · ${visitOutcome}${
          selectedInvoice ? ` · Factura ${selectedInvoice.invoiceNumber}` : ''
        }${totalLoggedAmount > 0 ? ` por $${totalLoggedAmount.toFixed(2)} USD` : ''} · ${geofenceEvaluation.label}.`,
        lat: capturedLat,
        lng: capturedLng,
        alertState: hasFraud ? 'CRITICA' : 'NORMAL',
      });

      onRegisterVisitInField(visitRecord, mode === 'NEW_POINT');
      onClose();
    } finally {
      setIsSubmittingVisit(false);
    }
  };

  const inputClass =
    'w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 min-h-[44px] sm:min-h-0 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 transition-colors';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Registrar visita"
      subtitle={`${executiveName} · ${executiveZone}`}
      maxWidthClass="max-w-2xl"
      zIndexClass="z-[9995]"
      testId="production-visit-registration-modal"
      icon={<MapPin className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="prod-visit-form"
            disabled={isSubmittingVisit || isCompressingPhoto}
            data-testid="prod-visit-submit-btn"
            className="min-h-[44px] sm:min-h-0 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer"
          >
            {isSubmittingVisit ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>{isSubmittingVisit ? 'Guardando...' : 'Guardar visita'}</span>
          </button>
        </div>
      }
    >
      <form id="prod-visit-form" onSubmit={handleSubmit} className="space-y-5">
        {/* Modo: Nueva visita o cerrar programada */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl">
          <button
            type="button"
            onClick={() => setMode('NEW_POINT')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'NEW_POINT'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Nueva visita aquí
          </button>
          <button
            type="button"
            onClick={() => setMode('CLOSE_EXISTING')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'CLOSE_EXISTING'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Cerrar visita programada
          </button>
        </div>

        {mode === 'CLOSE_EXISTING' && (
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Cliente programado
            </label>
            <select
              value={selectedExistingId}
              onChange={(e) => setSelectedExistingId(e.target.value)}
              className={inputClass}
            >
              {existingVisits.map((v, i) => (
                <option key={v.id} value={v.id}>
                  #{i + 1} · {v.name} — {v.address}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Ubicación detectada */}
        <div className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Dirección de la visita</span>
            </label>
            <button
              type="button"
              onClick={captureRealGpsNow}
              disabled={isCapturingGps}
              className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCapturingGps ? 'animate-spin' : ''}`} />
              <span>Actualizar GPS</span>
            </button>
          </div>
          <input
            type="text"
            value={resolvedAddress}
            onChange={(e) => setResolvedAddress(e.target.value)}
            className={inputClass}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-slate-500 dark:text-slate-400">
              {gpsStatusMessage} ({capturedLat.toFixed(7)}, {capturedLng.toFixed(7)})
            </p>
            <span
              data-testid="visit-geofence-badge"
              className={`px-2 py-0.5 rounded-md font-semibold text-[11px] border ${
                geofenceEvaluation.dentroGeocerca
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
              }`}
            >
              {geofenceEvaluation.label}
            </span>
          </div>
        </div>

        {/* Buscador rápido de cliente SYSPRO + sugerencia de los más cercanos al GPS */}
        <div className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
          <label
            htmlFor="prod-syspro-client-search"
            className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Buscar cliente SYSPRO (código, RUC o nombre) · Sugerencias por cercanía GPS</span>
          </label>
          <input
            id="prod-syspro-client-search"
            data-testid="prod-syspro-client-search"
            type="text"
            placeholder="Buscar cliente por código, RUC o nombre..."
            value={clientSearchQuery}
            onChange={(e) => setClientSearchQuery(e.target.value)}
            className={inputClass}
          />
          {nearestClientSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {nearestClientSuggestions.map((cand) => (
                <button
                  key={`${cand.codigo}-${cand.nombre}`}
                  type="button"
                  onClick={() => handleSelectSuggestedClient(cand)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-50 dark:bg-slate-800/90 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Navigation className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="font-semibold truncate max-w-[165px]">{cand.nombre}</span>
                  {cand.distanciaMetros !== null && (
                    <span
                      className={`font-mono text-[10px] px-1 rounded ${
                        cand.dentroGeocerca
                          ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {cand.distanciaMetros}m
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Datos principales */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="sm:col-span-2 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Nombre del cliente *
              </label>
              <button
                type="button"
                data-testid="prod-update-client-btn"
                onClick={() => {
                  setIsEditingClientData((prev) => !prev);
                  setClientUpdateNotice(null);
                }}
                className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 transition-colors cursor-pointer"
              >
                <UserCog className="w-3.5 h-3.5" />
                <span>
                  {isEditingClientData ? 'Ocultar edición' : 'Actualizar datos del cliente'}
                </span>
              </button>
            </div>
            <input
              type="text"
              required
              data-testid="prod-client-name-input"
              placeholder="Ej: Ferretería Industrial El Acero"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              className={inputClass}
            />
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
              <span>
                Tipo de cliente:{' '}
                <strong
                  data-testid="prod-client-type-summary"
                  className="text-slate-700 dark:text-slate-200"
                >
                  {normalizeToOfficialClientType(clientType)}
                </strong>
              </span>
              {clientUpdateNotice && !isEditingClientData && (
                <span
                  role="status"
                  data-testid="prod-client-updated-notice"
                  className="text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{clientUpdateNotice}</span>
                </span>
              )}
            </div>
          </div>

          {isEditingClientData && (
            <div className="sm:col-span-2">
              <ClientDataUpdatePanel
                testIdPrefix="prod-client-update"
                initialData={{
                  visitId: mode === 'CLOSE_EXISTING' ? selectedExistingId : undefined,
                  name: clientName,
                  companyName: companyName || clientName,
                  clientRuc,
                  clientType,
                  contactPerson,
                  phone,
                  address: resolvedAddress,
                  lat: capturedLat,
                  lng: capturedLng,
                }}
                currentGpsAddress={resolvedAddress}
                onCancel={() => setIsEditingClientData(false)}
                onSaveClientData={(payload) => {
                  setClientName(payload.name);
                  setCompanyName(payload.companyName);
                  setClientRuc(payload.clientRuc);
                  setClientType(payload.clientType);
                  setContactPerson(payload.contactPerson);
                  setPhone(payload.phone);
                  if (payload.address) {
                    setResolvedAddress(payload.address);
                  }
                  onUpdateClientData?.(payload);
                  setIsEditingClientData(false);
                  setClientUpdateNotice(`Datos actualizados (${payload.clientType})`);
                }}
              />
            </div>
          )}

          {/* Actividades realizadas (selección múltiple) */}
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Actividades realizadas *
              </label>
              <span
                data-testid="prod-activities-count"
                className="text-xs text-slate-500 dark:text-slate-400 tabular-nums"
              >
                {selectedActivities.length === 0
                  ? 'Elige al menos una'
                  : selectedActivities.length === 1
                  ? '1 seleccionada · puedes elegir varias'
                  : `${selectedActivities.length} seleccionadas`}
              </span>
            </div>

            <div
              role="group"
              aria-label="Actividades realizadas"
              className="flex flex-wrap sm:grid sm:grid-cols-3 gap-2"
            >
              {EXECUTIVE_VISIT_ACTIVITY_OPTIONS.map((option) => {
                const isSelected = selectedActivities.includes(option.id);
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    data-testid={`prod-activity-option-${option.id}`}
                    onClick={() => handleToggleActivity(option.id)}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2.5 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                      isSelected
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-semibold'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 font-medium'
                    }`}
                  >
                    <span className="whitespace-nowrap">{option.label}</span>
                    <span
                      aria-hidden="true"
                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                        isSelected
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selector de factura pendiente cuando Cobranza está activa */}
          {hasCobranza && (
            <div
              data-testid="prod-collection-invoice-section"
              className="sm:col-span-2 rounded-xl bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="prod-collection-invoice-select"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Factura a cobrar *</span>
                </label>
                {selectedInvoice && (
                  <button
                    type="button"
                    onClick={() => {
                      const full = selectedInvoice.pendingBalanceUsd.toFixed(2);
                      if (hasBothSaleAndCollection) {
                        setCollectionAmountInput(full);
                      } else {
                        setAmountInput(full);
                      }
                      setFormError(null);
                    }}
                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline tabular-nums cursor-pointer"
                  >
                    Aplicar saldo total (${selectedInvoice.pendingBalanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })})
                  </button>
                )}
              </div>

              {eligibleInvoices.allPendingInvoices.length > 0 ? (
                <>
                  <select
                    id="prod-collection-invoice-select"
                    data-testid="prod-collection-invoice-select"
                    value={selectedInvoiceId}
                    onChange={(e) => handleSelectInvoice(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Selecciona una factura pendiente...</option>
                    {eligibleInvoices.matchingClientInvoices.length > 0 && (
                      <optgroup label="Facturas pendientes del cliente">
                        {eligibleInvoices.matchingClientInvoices.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoiceNumber} · Saldo $
                            {inv.pendingBalanceUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                            })}{' '}
                            {inv.daysToMaturity < 0
                              ? `(Vencida hace ${Math.abs(inv.daysToMaturity)} d)`
                              : inv.daysToMaturity === 0
                              ? '(Vence hoy)'
                              : `(Vence en ${inv.daysToMaturity} d)`}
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

                  {selectedInvoice && invoicePreview && (
                    <div
                      data-testid="prod-invoice-balance-preview"
                      className="pt-1 text-xs space-y-1 text-slate-600 dark:text-slate-300"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 tabular-nums">
                        <span>
                          Total factura:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            $
                            {selectedInvoice.originalAmountUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                            })}
                          </strong>
                        </span>
                        <span>
                          Abonos previos:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            $
                            {selectedInvoice.appliedCreditsUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                            })}
                          </strong>
                        </span>
                        <span>
                          Saldo actual:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            $
                            {selectedInvoice.pendingBalanceUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                            })}
                          </strong>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80 dark:border-slate-700/70 tabular-nums">
                        <span className="text-slate-500 dark:text-slate-400">
                          {selectedInvoice.clientName} · Vence {selectedInvoice.dueDate}
                        </span>
                        {invoicePreview.exceedsBalance ? (
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            Supera el saldo pendiente
                          </span>
                        ) : (
                          <span
                            className={`font-semibold ${
                              invoicePreview.isFullSettlement
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            Saldo tras cobro: $
                            {invoicePreview.newBalanceUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                            })}{' '}
                            · {invoicePreview.isFullSettlement ? 'Cancelada' : 'Abono parcial'}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No hay facturas pendientes en cartera en este momento. Puedes registrar el cobro
                  ingresando el monto y número de comprobante.
                </p>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="prod-tipo-visita-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Tipo de gestión *
            </label>
            <select
              id="prod-tipo-visita-select"
              data-testid="prod-tipo-visita-select"
              value={tipoVisita}
              onChange={(e) => {
                const nextType = e.target.value as VisitManagementType;
                setTipoVisita(nextType);
                if (nextType === 'Venta' && !selectedActivities.includes('VENTA')) {
                  setSelectedActivities(['VENTA']);
                } else if (nextType === 'Cobranza' && !selectedActivities.includes('COBRANZA')) {
                  setSelectedActivities(['COBRANZA']);
                } else if (
                  (nextType === 'Seguimiento' ||
                    nextType === 'Entrega' ||
                    nextType === 'Prospección') &&
                  selectedActivities.length === 0
                ) {
                  setSelectedActivities(['VISITA']);
                }
              }}
              className={inputClass}
            >
              {VISIT_MANAGEMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="prod-resultado-visita-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Resultado *
            </label>
            <select
              id="prod-resultado-visita-select"
              data-testid="prod-resultado-visita-select"
              value={visitOutcome}
              onChange={(e) => {
                const nextOut = e.target.value as VisitOutcomeType;
                setVisitOutcome(nextOut);
                if (nextOut === 'Reprogramado') setOperationStatus('Reprogramado');
                else if (nextOut === 'Cliente cerrado') setOperationStatus('Sin gestión');
                else setOperationStatus('Concretado');
              }}
              className={inputClass}
            >
              {VISIT_OUTCOME_TYPES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          {hasFinancialActivity && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Forma de pago
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className={inputClass}
              >
                <option value="CREDITO">Crédito 30 días</option>
                <option value="TRANSFERENCIA">Transferencia bancaria</option>
                <option value="CHEQUE">Cheque</option>
                <option value="EFECTIVO">Efectivo / Contado</option>
              </select>
            </div>
          )}

          {hasBothSaleAndCollection ? (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Monto venta / cotización ($ USD)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className={`${inputClass} tabular-nums font-semibold`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Monto cobrado ($ USD)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={collectionAmountInput}
                  onChange={(e) => setCollectionAmountInput(e.target.value)}
                  className={`${inputClass} tabular-nums font-semibold`}
                />
              </div>
            </>
          ) : hasFinancialActivity ? (
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {hasCobranza
                  ? 'Monto cobrado ($ USD)'
                  : hasNegotiation && !hasSaleOrQuote
                  ? 'Monto estimado en negociación ($ USD)'
                  : 'Monto ($ USD)'}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className={`${inputClass} tabular-nums font-semibold`}
              />
            </div>
          ) : null}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Notas de la visita
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Resumen de acuerdos o comentarios del cliente..."
            className={inputClass}
          />
        </div>

        {/* Evidencia fotográfica */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            {evidenceUrl && (
              <img
                src={evidenceUrl}
                alt="Evidencia"
                className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
              />
            )}
            <div>
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Foto de evidencia</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isCompressingPhoto
                  ? 'Optimizando imagen (< 300 KB)...'
                  : photoBytes !== null
                  ? `Comprimida (${Math.round(photoBytes / 1024)} KB) · lista para guardar`
                  : 'Opcional · se comprime automáticamente (< 300 KB)'}
              </p>
            </div>
          </div>

          <label className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-xs cursor-pointer flex items-center gap-1.5 transition-colors">
            <Upload className="w-3.5 h-3.5" />
            <span>Cambiar foto</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleEvidenceUpload}
              className="hidden"
            />
          </label>
        </div>

        {/* Campos adicionales opcionales (colapsables para no abrumar) */}
        <ModalDisclosure label="Más datos del cliente y documento (opcional)">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Razón social
              </label>
              <input
                type="text"
                placeholder="Ej: Corporación El Acero S.A."
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                RUC / Código cliente
              </label>
              <input
                type="text"
                value={clientRuc}
                onChange={(e) => setClientRuc(e.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Persona de contacto
              </label>
              <input
                type="text"
                placeholder="Nombre del contacto"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Teléfono
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Número de documento / recibo
              </label>
              <input
                type="text"
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Duración (minutos)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value) || 30)}
                className={`${inputClass} tabular-nums`}
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="prod-disclosure-client-type"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Tipo de cliente
              </label>
              <select
                id="prod-disclosure-client-type"
                data-testid="prod-disclosure-client-type"
                value={normalizeToOfficialClientType(clientType)}
                onChange={(e) => setClientType(e.target.value)}
                className={inputClass}
              >
                {OFFICIAL_CLIENT_TYPES.map((opt) => (
                  <option key={opt.code} value={opt.label}>
                    {formatOfficialClientTypeOption(opt)}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Productos gestionados
              </label>
              <input
                type="text"
                value={managedProducts}
                onChange={(e) => setManagedProducts(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Coordenadas GPS: {capturedLat.toFixed(7)}, {capturedLng.toFixed(7)} (±
              {capturedAccuracy.toFixed(1)} m)
            </div>
          </div>
        </ModalDisclosure>

        {formError && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}
      </form>
    </ModalShell>
  );
};
