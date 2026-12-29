/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panel de Configuración: "Herramientas" -> "Telemetría y Dispositivo"
 * Gestión explícita en tiempo real de:
 * - Sincronizar porcentaje de batería (con lectura viva o aviso Safari iOS)
 * - Identificar tipo de dispositivo (con detección viva del entorno)
 * - Vista previa del último JSON enviado a POST /api/ubicaciones/sync
 */

import React, { useMemo, useState } from 'react';
import {
  BatteryCharging,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  Globe,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  AlertCircle,
} from 'lucide-react';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { ModalShell } from './ui/OverlayPrimitives';
import { BatteryStatusBadge, DeviceTypeBadge, NetworkStatusBadge } from './DeviceBatteryBadge';
import {
  applyTelemetrySettingsToFields,
  classifyNetworkBadge,
  formatLiveBatteryReading,
} from '../services/deviceTelemetryService';
import { resolveHierarchyLevelAndProfile } from '../services/commercialHierarchyEngine';
import { formatEcuadorLocalIso, formatEcuadorTimeHHMMSS } from '../utils/ecuadorTime';

export const DeviceTelemetryConfigModal: React.FC = () => {
  const {
    user,
    realUser,
    isSuperAdmin,
    config,
    isDeviceTelemetryModalOpen,
    closeDeviceTelemetryModal,
    deviceTelemetrySnapshot,
    deviceTelemetrySettings,
    updateDeviceTelemetrySettings,
    lastSyncedLocationPayload,
    sendDeviceTelemetryPingNow,
  } = useGeoLatinaSystem();

  const [savingKey, setSavingKey] = useState<'battery' | 'device' | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);
  const [isSendingPing, setIsSendingPing] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const liveBatteryReading = useMemo(
    () =>
      formatLiveBatteryReading(
        {
          bateria: deviceTelemetrySnapshot.bateria,
          cargando: deviceTelemetrySnapshot.cargando,
          supported: deviceTelemetrySnapshot.batterySupported,
        },
        deviceTelemetrySnapshot.tipoDispositivo
      ),
    [deviceTelemetrySnapshot]
  );

  const batterySourceLabel = useMemo(() => {
    if (deviceTelemetrySnapshot.estadoBateriaOrigen === 'NATIVO_IOS') {
      return 'Capacitor Nativo iOS (Device.getBatteryInfo)';
    }
    if (deviceTelemetrySnapshot.estadoBateriaOrigen === 'NATIVO_ANDROID') {
      return 'Puente Nativo Android (Capacitor / GeoLatinaNativeBridge / AndroidBridge)';
    }
    if (deviceTelemetrySnapshot.estadoBateriaOrigen === 'WEB_BATTERY_API') {
      return 'Battery Status API (navigator.getBattery)';
    }
    if (deviceTelemetrySnapshot.estadoBateriaOrigen === 'IOS_WEB_RESTRINGIDO') {
      return 'Safari/WebKit iOS restringe la batería web (se envía null, nunca 0% ni 100% falso)';
    }
    return 'Bloqueado / No disponible en este navegador (se envía null)';
  }, [deviceTelemetrySnapshot.estadoBateriaOrigen]);

  const networkBadgeInfo = useMemo(
    () => classifyNetworkBadge(deviceTelemetrySnapshot.tipoRed, deviceTelemetrySnapshot.detalleRed),
    [deviceTelemetrySnapshot.tipoRed, deviceTelemetrySnapshot.detalleRed]
  );

  // Vista previa del último JSON realmente enviado o del próximo paquete exacto con los interruptores actuales
  const effectivePreviewPayload = useMemo(() => {
    const applied = applyTelemetrySettingsToFields(
      deviceTelemetrySnapshot,
      deviceTelemetrySettings
    );

    if (lastSyncedLocationPayload) {
      return {
        ...lastSyncedLocationPayload,
        bateria: applied.bateria,
        cargando: applied.cargando,
        estadoBateriaOrigen: applied.estadoBateriaOrigen,
        tipoRed: applied.tipoRed,
        detalleRed: applied.detalleRed,
        deviceId: applied.deviceId,
        tipoDispositivo: applied.tipoDispositivo,
        dispositivo: applied.dispositivo,
      };
    }

    const activeUser = user || realUser;
    const resolved = activeUser
      ? resolveHierarchyLevelAndProfile(activeUser.rol, activeUser.usuario)
      : { roleDisplayLabel: 'Ejecutivo', level: 1 as const };

    return {
      usuario: activeUser?.usuario || 'SIN_SESION',
      nombreCompleto: activeUser?.nombreCompleto || 'Usuario activo',
      rol: resolved.roleDisplayLabel,
      zona: activeUser?.sucursal || 'Nacional',
      lat: -2.1709,
      lng: -79.9224,
      precision: 12,
      velocidad: 0,
      bateria: applied.bateria,
      cargando: applied.cargando,
      estadoBateriaOrigen: applied.estadoBateriaOrigen,
      tipoRed: applied.tipoRed,
      detalleRed: applied.detalleRed,
      deviceId: applied.deviceId,
      tipoDispositivo: applied.tipoDispositivo,
      dispositivo: applied.dispositivo,
      timestamp: formatEcuadorLocalIso(),
      fechaDispositivo: formatEcuadorLocalIso(),
      enRuta: true,
    };
  }, [
    deviceTelemetrySnapshot,
    deviceTelemetrySettings,
    lastSyncedLocationPayload,
    realUser,
    user,
  ]);

  const formattedJsonPreview = useMemo(
    () => JSON.stringify(effectivePreviewPayload, null, 2),
    [effectivePreviewPayload]
  );

  const handleToggleBattery = async () => {
    setSavingKey('battery');
    setStatusFeedback(null);
    const nextVal = !deviceTelemetrySettings.syncBatteryPercent;
    const res = await updateDeviceTelemetrySettings({ syncBatteryPercent: nextVal });
    setSavingKey(null);
    if (res.syncedGlobally) {
      setStatusFeedback({
        tone: 'ok',
        text: nextVal
          ? 'Sincronización de batería activada y aplicada globalmente a la flota.'
          : 'Sincronización de batería desactivada globalmente (se enviará null).',
      });
    } else if (res.error) {
      setStatusFeedback({ tone: 'warn', text: res.error });
    } else {
      setStatusFeedback({
        tone: 'ok',
        text: 'Preferencia guardada localmente en este dispositivo.',
      });
    }
  };

  const handleToggleDevice = async () => {
    setSavingKey('device');
    setStatusFeedback(null);
    const nextVal = !deviceTelemetrySettings.identifyDeviceType;
    const res = await updateDeviceTelemetrySettings({ identifyDeviceType: nextVal });
    setSavingKey(null);
    if (res.syncedGlobally) {
      setStatusFeedback({
        tone: 'ok',
        text: nextVal
          ? 'Identificación de tipo de dispositivo activada globalmente.'
          : 'Identificación de tipo de dispositivo desactivada globalmente.',
      });
    } else if (res.error) {
      setStatusFeedback({ tone: 'warn', text: res.error });
    } else {
      setStatusFeedback({
        tone: 'ok',
        text: 'Preferencia guardada localmente en este dispositivo.',
      });
    }
  };

  const handleSendTestSync = async () => {
    setIsSendingPing(true);
    setStatusFeedback(null);
    const res = await sendDeviceTelemetryPingNow();
    setIsSendingPing(false);
    if (res.ok) {
      setStatusFeedback({
        tone: 'ok',
        text: `Paquete enviado correctamente a ${config.telemetrySyncEndpoint || '/api/ubicaciones/sync'}.`,
      });
    } else {
      setStatusFeedback({
        tone: 'warn',
        text: res.error || 'No se pudo completar el envío de telemetría.',
      });
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(formattedJsonPreview);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <ModalShell
      isOpen={isDeviceTelemetryModalOpen}
      onClose={closeDeviceTelemetryModal}
      title="Telemetría y Dispositivo"
      subtitle="Configuración en tiempo real de batería e identificación del equipo"
      icon={<Cpu className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
      maxWidthClass="max-w-2xl"
      testId="device-telemetry-modal"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
            {isSuperAdmin ? (
              <>
                <Globe className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="truncate">
                  Super Admin: los cambios se aplican globalmente en tiempo real.
                </span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">Guardado automáticamente en este dispositivo.</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={closeDeviceTelemetryModal}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            Listo
          </button>
        </div>
      }
    >
      <div className="p-4 sm:p-6 space-y-5">
        {/* Encabezado de Sección */}
        <section
          aria-labelledby="device-telemetry-section-title"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                id="device-telemetry-section-title"
                className="text-sm font-extrabold text-slate-900 dark:text-white tracking-tight"
              >
                Telemetría del Dispositivo en Tiempo Real
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Controla qué datos de hardware y entorno se transmiten automáticamente en cada reporte GPS.
              </p>
            </div>
            {deviceTelemetrySettings.updatedAt && (
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg">
                {deviceTelemetrySettings.updatedBy
                  ? `Política: ${deviceTelemetrySettings.updatedBy}`
                  : 'Sincronizado'}
              </span>
            )}
          </div>

          {statusFeedback && (
            <div
              data-testid="device-telemetry-feedback"
              className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                statusFeedback.tone === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200'
              }`}
            >
              {statusFeedback.tone === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <span>{statusFeedback.text}</span>
            </div>
          )}

          {/* Interruptor A: Sincronizar porcentaje de batería */}
          <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/90 dark:border-slate-700/70 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                  <BatteryCharging className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    Sincronizar porcentaje de batería
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Envía <code className="font-mono text-[10px]">bateria</code> (0–100) y{' '}
                    <code className="font-mono text-[10px]">cargando</code> en tiempo real. Si Safari iOS bloquea la API, envía <code className="font-mono text-[10px]">null</code> (nunca un 0 falso).
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={deviceTelemetrySettings.syncBatteryPercent}
                aria-label="Sincronizar porcentaje de batería"
                data-testid="toggle-sync-battery"
                disabled={savingKey === 'battery'}
                onClick={handleToggleBattery}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-500/60 disabled:opacity-60 ${
                  deviceTelemetrySettings.syncBatteryPercent
                    ? 'bg-emerald-600'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    deviceTelemetrySettings.syncBatteryPercent ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Lectura en vivo de este equipo
                </div>
                <div
                  data-testid="live-battery-reading-text"
                  className="text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  {liveBatteryReading}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {batterySourceLabel}
                </div>
              </div>
              <BatteryStatusBadge
                bateria={deviceTelemetrySnapshot.bateria}
                cargando={deviceTelemetrySnapshot.cargando}
                tipoDispositivo={deviceTelemetrySnapshot.tipoDispositivo}
                dispositivo={deviceTelemetrySnapshot.dispositivo}
              />
            </div>

            {deviceTelemetrySnapshot.estadoBateriaOrigen === 'IOS_WEB_RESTRINGIDO' && (
              <div
                data-testid="ios-battery-native-note"
                className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed"
              >
                <strong>Nota técnica iOS:</strong> Safari/WebKit en iPhone y iPad bloquea por política de Apple la lectura web de batería (se reporta <code className="font-mono">null</code> para nunca inventar 0% ni 100%). Para lectura directa de porcentaje y carga en iOS, utiliza el empaquetado nativo iOS (Capacitor) con el plugin <code className="font-mono">Device.getBatteryInfo()</code>.
              </div>
            )}
          </div>

          {/* Tarjeta C: Tipo de Conexión de Red en Tiempo Real */}
          <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/90 dark:border-slate-700/70 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Conexión de Red Activa (Wi-Fi vs. Datos Móviles / Megas)
                </div>
                <div
                  data-testid="live-network-reading-text"
                  className="text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  {networkBadgeInfo.label}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {networkBadgeInfo.tooltip} · ID Equipo:{' '}
                  <span className="font-mono font-semibold">
                    {deviceTelemetrySnapshot.deviceId.slice(0, 12)}
                  </span>
                </div>
              </div>
              <NetworkStatusBadge
                tipoRed={deviceTelemetrySnapshot.tipoRed}
                detalleRed={deviceTelemetrySnapshot.detalleRed}
              />
            </div>
          </div>

          {/* Interruptor B: Identificar tipo de dispositivo */}
          <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/90 dark:border-slate-700/70 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    Identificar tipo de dispositivo
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Clasifica automáticamente Android, iPhone, iPad, Tablet Android, Windows PC o Mac y si corre como App Instalada o navegador.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={deviceTelemetrySettings.identifyDeviceType}
                aria-label="Identificar tipo de dispositivo"
                data-testid="toggle-identify-device"
                disabled={savingKey === 'device'}
                onClick={handleToggleDevice}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-500/60 disabled:opacity-60 ${
                  deviceTelemetrySettings.identifyDeviceType
                    ? 'bg-emerald-600'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    deviceTelemetrySettings.identifyDeviceType ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Detección actual del equipo
                </div>
                <div
                  data-testid="live-device-reading-text"
                  className="text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  {deviceTelemetrySnapshot.dispositivo}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  Categoría: <span className="font-mono font-semibold">{deviceTelemetrySnapshot.tipoDispositivo}</span>
                  {deviceTelemetrySnapshot.isStandalone ? ' · Modo App Instalada (Standalone)' : ' · Navegador Web'}
                </div>
              </div>
              <DeviceTypeBadge
                tipoDispositivo={deviceTelemetrySnapshot.tipoDispositivo}
                dispositivo={deviceTelemetrySnapshot.dispositivo}
              />
            </div>
          </div>
        </section>

        {/* Vista previa del último JSON enviado a /api/ubicaciones/sync */}
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Code2 className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <div className="min-w-0">
                <h4 className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  {lastSyncedLocationPayload
                    ? 'Último JSON enviado a /api/ubicaciones/sync'
                    : 'Vista previa del payload hacia /api/ubicaciones/sync'}
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {lastSyncedLocationPayload
                    ? `Transmitido: ${formatEcuadorTimeHHMMSS(lastSyncedLocationPayload.timestamp)}`
                    : 'En espera del próximo evento GPS o envío manual de verificación'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="send-telemetry-ping-btn"
                onClick={handleSendTestSync}
                disabled={isSendingPing}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {isSendingPing ? (
                  <RefreshCw className="w-3 h-3 animate-spin" />
                ) : (
                  <Send className="w-3 h-3" />
                )}
                <span>{isSendingPing ? 'Enviando...' : 'Sincronizar ahora'}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyJson}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-[11px] inline-flex items-center gap-1 transition-colors cursor-pointer"
                title="Copiar JSON"
              >
                {copiedJson ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-500" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <pre
            data-testid="last-sync-json-preview"
            className="w-full overflow-x-auto rounded-2xl bg-slate-950 text-emerald-300 border border-slate-800 p-3.5 text-[11px] leading-relaxed font-mono max-h-60"
          >
            {formattedJsonPreview}
          </pre>
        </section>
      </div>
    </ModalShell>
  );
};
