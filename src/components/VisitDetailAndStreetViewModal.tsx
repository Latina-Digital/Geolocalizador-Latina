/// <reference types="google.maps" />
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Detalle simplificado y amigable de una visita en campo con visor opcional de Street View.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ClientVisit, User } from '../types';
import { canUserAccessGpsFraudAlerts } from '../services/geoIntegrityGuard';
import {
  classifyVisitMarkerCategory,
  resolveExactStreetAddress,
} from '../utils/googleMapsRouting';
import {
  formatVisitActivitiesLabel,
  getVisitCombinedAmountUsd,
} from '../services/routeActivityEngine';
import { ModalShell, ModalDisclosure } from './ui/OverlayPrimitives';
import {
  MapPin,
  Clock,
  ShieldCheck,
  ShieldAlert,
  Eye,
  Phone,
  Camera,
  ExternalLink,
  User as UserIcon,
} from 'lucide-react';

interface VisitDetailAndStreetViewModalProps {
  visit: ClientVisit | null;
  visitSequenceIndex: number;
  totalVisitsInRoute: number;
  executiveUser: User;
  viewerRole: string;
  onClose: () => void;
}

export const VisitDetailAndStreetViewModal: React.FC<VisitDetailAndStreetViewModalProps> = ({
  visit,
  visitSequenceIndex,
  totalVisitsInRoute,
  executiveUser,
  viewerRole,
  onClose,
}) => {
  const [resolvedStreetAddress, setResolvedStreetAddress] = useState<string>('');
  const [showStreetViewPanorama, setShowStreetViewPanorama] = useState<boolean>(false);
  const [streetViewStatus, setStreetViewStatus] = useState<
    'IDLE' | 'LOADING' | 'READY' | 'UNAVAILABLE'
  >('IDLE');
  const streetViewContainerRef = useRef<HTMLDivElement | null>(null);

  const isSupervisorOrHigher = canUserAccessGpsFraudAlerts(viewerRole);

  useEffect(() => {
    if (!visit) return;
    setResolvedStreetAddress(
      resolveExactStreetAddress(
        visit.lat,
        visit.lng,
        visit.reverseGeocodedAddress || visit.address
      )
    );
    setShowStreetViewPanorama(false);
    setStreetViewStatus('IDLE');
  }, [visit]);

  useEffect(() => {
    if (!showStreetViewPanorama || !visit || !streetViewContainerRef.current) return;

    if (typeof window !== 'undefined' && Boolean((window as any).__gmpBillingRestricted)) {
      setStreetViewStatus('UNAVAILABLE');
      return;
    }

    setStreetViewStatus('LOADING');
    if (typeof window !== 'undefined' && (window as any).google?.maps?.StreetViewPanorama) {
      try {
        const svService = new google.maps.StreetViewService();
        const targetLatLng = { lat: visit.lat, lng: visit.lng };

        svService.getPanorama({ location: targetLatLng, radius: 120 }, (data, status) => {
          if (!streetViewContainerRef.current) return;
          if (status === google.maps.StreetViewStatus.OK && data?.location?.latLng) {
            new google.maps.StreetViewPanorama(streetViewContainerRef.current, {
              position: data.location.latLng,
              pov: { heading: 165, pitch: 5 },
              zoom: 1,
              addressControl: true,
              fullscreenControl: true,
              panControl: true,
              zoomControl: true,
            });
            setStreetViewStatus('READY');
          } else {
            setStreetViewStatus('UNAVAILABLE');
          }
        });
      } catch {
        setStreetViewStatus('UNAVAILABLE');
      }
    } else {
      setStreetViewStatus('UNAVAILABLE');
    }
  }, [showStreetViewPanorama, visit]);

  if (!visit) return null;

  const pinCategory = classifyVisitMarkerCategory(visit);
  const isRedAlert = pinCategory === 'RED_ALERT';
  const isGreenEffective = pinCategory === 'GREEN_EFFECTIVE';
  const totalAmount = getVisitCombinedAmountUsd(visit);
  const activitiesLabel = formatVisitActivitiesLabel(visit);
  const statusLabel = isRedAlert
    ? 'Revisar ubicación'
    : isGreenEffective
    ? 'Completada'
    : visit.operationStatus || 'En seguimiento';

  return (
    <ModalShell
      isOpen={Boolean(visit)}
      onClose={onClose}
      title={visit.name}
      subtitle={`Parada ${visitSequenceIndex} de ${totalVisitsInRoute} · ${executiveUser.name}`}
      maxWidthClass="max-w-2xl"
      zIndexClass="z-[9995]"
      testId="visit-detail-modal"
      icon={
        <span
          className={`w-full h-full rounded-xl flex items-center justify-center text-sm font-bold ${
            isRedAlert
              ? 'bg-red-600 text-white'
              : isGreenEffective
              ? 'bg-emerald-600 text-white'
              : 'bg-sky-600 text-white'
          }`}
        >
          {visitSequenceIndex}
        </span>
      }
      headerActions={
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
            isRedAlert
              ? 'text-red-600 dark:text-red-400'
              : isGreenEffective
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-sky-700 dark:text-sky-400'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isRedAlert
                ? 'bg-red-500'
                : isGreenEffective
                ? 'bg-emerald-500'
                : 'bg-sky-500'
            }`}
          />
          <span>{statusLabel}</span>
        </span>
      }
      footer={
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Resumen rápido (3 datos clave) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">Actividad</span>
            <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
              {activitiesLabel}
            </p>
          </div>
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">Monto</span>
            <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
              {totalAmount > 0
                ? `$${totalAmount.toLocaleString('es-EC', { minimumFractionDigits: 2 })}`
                : 'Sin monto registrado'}
            </p>
          </div>
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Llegada y duración
            </span>
            <p className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                {visit.actualArrivalTime || visit.scheduledTime} ·{' '}
                {visit.durationMinutes ? `${visit.durationMinutes} min` : '30 min'}
              </span>
            </p>
          </div>
        </div>

        {/* Cliente y dirección */}
        <div className="space-y-2.5">
          <div className="flex items-start gap-2.5">
            <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                {resolvedStreetAddress}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {visit.companyName}
              </p>
            </div>
          </div>

          {(visit.contactPerson || visit.phone) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400 pl-6.5">
              {visit.contactPerson && (
                <span className="inline-flex items-center gap-1.5">
                  <UserIcon className="w-3.5 h-3.5 text-slate-400" />
                  <span>{visit.contactPerson}</span>
                </span>
              )}
              {visit.phone && (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  <span>{visit.phone}</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Actividades detalladas (Venta / Cobranza / Visita) */}
        {(visit.venta || visit.cobranza || visit.visita?.comentario) && (
          <div className="space-y-2.5 pt-1">
            {visit.venta && (
              <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    Venta de pedido
                  </span>
                  <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    ${visit.venta.monto.toLocaleString('es-EC', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {visit.venta.numeroPedido ? `Pedido ${visit.venta.numeroPedido} · ` : ''}
                  {visit.venta.modalidadVenta}
                </p>
                {visit.venta.observaciones && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {visit.venta.observaciones}
                  </p>
                )}
              </div>
            )}

            {visit.cobranza && (
              <div className="rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/70 dark:border-purple-800/60 p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-purple-800 dark:text-purple-300">
                    Cobranza
                    {visit.cobranza.invoiceNumber ? ` · ${visit.cobranza.invoiceNumber}` : ''}
                  </span>
                  <span className="text-sm font-semibold text-purple-700 dark:text-purple-400 tabular-nums">
                    ${visit.cobranza.montoCobrado.toLocaleString('es-EC', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  {visit.cobranza.numeroRecibo ? `Recibo ${visit.cobranza.numeroRecibo} · ` : ''}
                  {visit.cobranza.metodoPago}
                  {visit.cobranza.invoiceNewBalanceUsd !== undefined
                    ? ` · Saldo restante: $${visit.cobranza.invoiceNewBalanceUsd.toLocaleString('es-EC', { minimumFractionDigits: 2 })}`
                    : ''}
                </p>
                {visit.cobranza.observaciones && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {visit.cobranza.observaciones}
                  </p>
                )}
              </div>
            )}

            {visit.visita?.comentario && (
              <div className="rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/60 p-3.5 space-y-1">
                <span className="text-xs font-semibold text-sky-800 dark:text-sky-300 block">
                  Comentario de visita
                </span>
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  {visit.visita.comentario}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Notas y productos */}
        {(visit.notes || visit.managedProducts || visit.invoiceOrReceiptNumber) && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            {visit.invoiceOrReceiptNumber && !visit.venta && !visit.cobranza && (
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span className="text-slate-500 dark:text-slate-400">Documento: </span>
                <span className="font-medium text-slate-900 dark:text-white">
                  {visit.invoiceOrReceiptNumber}
                  {visit.paymentMethod ? ` (${visit.paymentMethod})` : ''}
                </span>
              </div>
            )}
            {visit.managedProducts && (
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">
                  Productos gestionados
                </span>
                <p className="text-sm text-slate-800 dark:text-slate-200 mt-0.5">
                  {visit.managedProducts}
                </p>
              </div>
            )}
            {visit.notes && (
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Notas</span>
                <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5">{visit.notes}</p>
              </div>
            )}
          </div>
        )}

        {/* Evidencia fotográfica */}
        {visit.evidenceUrl && (
          <div className="flex items-center gap-3.5 pt-4 border-t border-slate-100 dark:border-slate-800">
            <img
              src={visit.evidenceUrl}
              alt="Evidencia de visita"
              className="w-24 h-18 object-cover rounded-xl border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Evidencia fotográfica adjunta</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Capturada a las {visit.evidenceTimestamp || visit.departureTime || visit.scheduledTime}
              </p>
            </div>
          </div>
        )}

        {/* Verificación de ubicación y Street View (Supervisores y Gerencia) */}
        {isSupervisorOrHigher && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                {isRedAlert ? (
                  <>
                    <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                    <span className="text-red-700 dark:text-red-400">
                      Posible alteración de ubicación GPS
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-slate-800 dark:text-slate-200">
                      Ubicación GPS verificada
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowStreetViewPanorama((prev) => !prev)}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showStreetViewPanorama ? 'Ocultar fachada' : 'Ver fachada'}</span>
                </button>
                <a
                  href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${visit.lat},${visit.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-xs flex items-center gap-1 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Maps 360°</span>
                </a>
              </div>
            </div>

            {showStreetViewPanorama && (
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 relative">
                <div ref={streetViewContainerRef} className="w-full h-64 sm:h-72" />
                {streetViewStatus === 'UNAVAILABLE' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/95 dark:bg-slate-950/95 p-4 text-center">
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Street View no está disponible en este punto.
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {resolvedStreetAddress}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Detalles adicionales colapsables */}
        <ModalDisclosure label="Ver más detalles (horarios, RUC y datos GPS)">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">RUC / Código</span>
              <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                {visit.clientRuc || '0992348192001'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Tipo de cliente</span>
              <span className="font-medium text-slate-900 dark:text-white">
                {visit.clientType || 'Distribuidor comercial'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Zona y unidad</span>
              <span className="font-medium text-slate-900 dark:text-white">
                {executiveUser.zone} · {executiveUser.assignedVehicle || 'Unidad asignada'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Hora programada</span>
              <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                {visit.scheduledTime}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Hora de llegada</span>
              <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                {visit.actualArrivalTime || visit.scheduledTime}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Hora de salida</span>
              <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                {visit.departureTime || (visit.status === 'en_visita' ? 'En atención' : '—')}
              </span>
            </div>
            {isSupervisorOrHigher && (
              <>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Coordenadas</span>
                  <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                    {visit.lat.toFixed(5)}, {visit.lng.toFixed(5)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Precisión GPS</span>
                  <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                    ±{(visit.gpsAccuracyMeters ?? 4.5).toFixed(1)} m
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">
                    Velocidad previa
                  </span>
                  <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                    {visit.arrivalSpeedKmh ?? 38} km/h
                  </span>
                </div>
              </>
            )}
          </div>
        </ModalDisclosure>
      </div>
    </ModalShell>
  );
};
