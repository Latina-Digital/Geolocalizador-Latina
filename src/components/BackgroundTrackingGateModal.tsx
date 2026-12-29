/**
 * Asistente Bloqueante Obligatorio de Permisos GPS y Segundo Plano
 * Montado en App.tsx inmediatamente tras la autenticación (y ante permisos revocados
 * o lanzamiento en modo PWA standalone).
 *
 * Reglas:
 * - No puede cerrarse, saltarse ni descartarse haciendo clic fuera o con Escape.
 * - Exige completar los pasos activos del dispositivo:
 *   1. GPS de Alta Precisión (obligatorio, con guía paso a paso por SO si está denegado).
 *   2. Segundo Plano y Almacenamiento Persistente (SW /sw.js, storage.persist,
 *      periodicSync + sync con fallback silencioso en iOS, notificaciones, Wake Lock).
 *   3. APK Android nativo (window.GeoLatinaNativeBridge) o guía verificable en móvil web
 *      (auto-verificado en navegador de escritorio PC).
 * - Incluye botón secundario de Cerrar Sesión por seguridad en caso de que el usuario
 *   no desee iniciar ruta en ese equipo.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  Compass,
  HardDrive,
  Loader2,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  ActiveTrackingSessionRecord,
  ClientPlatformType,
  detectClientPlatform,
  hasNativeAndroidBridge,
  isMobilePlatform,
  isStandalonePwa,
  triggerBackgroundSyncRegistration,
} from '../services/backgroundTrackingPersistence';

export interface BackgroundTrackingGateResult {
  coords?: { lat: number; lng: number; accuracy: number };
  wakeLockAcquired: boolean;
  storagePersisted: boolean;
  serviceWorkerReady: boolean;
  notificationPermission: string;
}

interface BackgroundTrackingGateModalProps {
  userDisplayName: string;
  username: string;
  roleLabel: string;
  sessionConfigPreview: ActiveTrackingSessionRecord;
  onComplete: (result: BackgroundTrackingGateResult) => void;
  onLogout: () => void;
}

type GpsStepStatus = 'idle' | 'checking' | 'granted' | 'denied' | 'error';

export const BackgroundTrackingGateModal: React.FC<BackgroundTrackingGateModalProps> = ({
  userDisplayName,
  username,
  roleLabel,
  sessionConfigPreview,
  onComplete,
  onLogout,
}) => {
  const platform: ClientPlatformType = useMemo(() => detectClientPlatform(), []);
  const hasBridge = useMemo(() => hasNativeAndroidBridge(), []);
  const standalone = useMemo(() => isStandalonePwa(), []);
  const mobileWeb = useMemo(() => !hasBridge && isMobilePlatform(platform), [hasBridge, platform]);

  // Paso 1: GPS Alta Precisión
  const [gpsStatus, setGpsStatus] = useState<GpsStepStatus>('idle');
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string | null>(null);
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);

  // Paso 2: Segundo Plano, SW, Storage Persistente, Notificaciones, Wake Lock
  const [bgChecking, setBgChecking] = useState(false);
  const [bgCompleted, setBgCompleted] = useState(false);
  const [swReady, setSwReady] = useState(false);
  const [storagePersisted, setStoragePersisted] = useState(false);
  const [bgSyncRegistered, setBgSyncRegistered] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [wakeLockAcquired, setWakeLockAcquired] = useState(false);
  const [bgNote, setBgNote] = useState<string | null>(null);

  // Paso 3: Puente Nativo Android APK o Confirmación Móvil Web (auto-OK en PC)
  const [nativeChecking, setNativeChecking] = useState(false);
  const [nativeAlwaysLocationOk, setNativeAlwaysLocationOk] = useState(false);
  const [nativeBatteryOk, setNativeBatteryOk] = useState(false);
  const [nativeForegroundOk, setNativeForegroundOk] = useState(false);
  const [nativeError, setNativeError] = useState<string | null>(null);
  const [mobileChecklistAck, setMobileChecklistAck] = useState(false);

  const [submitting, setSubmitting] = useState(false);

  // Bloquear Escape mientras el modal está montado
  useEffect(() => {
    const preventEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', preventEscape, true);
    return () => window.removeEventListener('keydown', preventEscape, true);
  }, []);

  // Verificación inicial silenciosa del permiso de geolocalización
  useEffect(() => {
    let cancelled = false;
    const inspectPermission = async () => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        if (!cancelled) {
          setGpsStatus('error');
          setGpsErrorMsg('Este dispositivo no expone sensor GPS al navegador.');
        }
        return;
      }
      try {
        if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
          const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
          if (cancelled) return;
          if (status.state === 'denied') {
            setGpsStatus('denied');
            setGpsErrorMsg('El permiso de ubicación está bloqueado en este dispositivo.');
          }
        }
      } catch {
        // Safari iOS no soporta permissions.query para geolocation en todas las versiones
      }
    };
    inspectPermission();
    return () => {
      cancelled = true;
    };
  }, []);

  // Paso 1: Solicitar GPS de alta precisión real
  const handleVerifyGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('error');
      setGpsErrorMsg('Geolocalización no disponible en este navegador.');
      return;
    }

    setGpsStatus('checking');
    setGpsErrorMsg(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const accuracy = Math.round(pos.coords.accuracy || 0);
        setGpsCoords({ lat, lng, accuracy });
        setGpsStatus('granted');
        setGpsErrorMsg(null);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsStatus('denied');
          setGpsErrorMsg(
            'Permiso de ubicación denegado. Sigue las instrucciones de tu sistema operativo y pulsa "Ya lo activé, volver a verificar".'
          );
        } else if (err.code === err.TIMEOUT) {
          setGpsStatus('error');
          setGpsErrorMsg(
            'Tiempo de espera agotado obteniendo señal GPS. Verifica que el GPS/Ubicación esté encendido e intenta nuevamente.'
          );
        } else {
          setGpsStatus('error');
          setGpsErrorMsg(
            err.message || 'No se pudo obtener una lectura GPS de alta precisión. Intenta de nuevo.'
          );
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  }, []);

  // Paso 2: Activar Service Worker, Storage Persistente, Sync, Notificaciones y Wake Lock
  const handleActivateBackgroundMode = useCallback(async () => {
    setBgChecking(true);
    setBgNote(null);

    const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
      new Promise<T>((resolve) => {
        let done = false;
        const t = setTimeout(() => {
          if (!done) {
            done = true;
            resolve(fallback);
          }
        }, ms);
        promise
          .then((v) => {
            if (!done) {
              done = true;
              clearTimeout(t);
              resolve(v);
            }
          })
          .catch(() => {
            if (!done) {
              done = true;
              clearTimeout(t);
              resolve(fallback);
            }
          });
      });

    try {
      // 1. Service Worker + Background Sync / Periodic Sync (fallback silencioso en Safari iOS)
      const swResult = await withTimeout(
        triggerBackgroundSyncRegistration(),
        2500,
        { serviceWorkerReady: false, oneOffSyncRegistered: false, periodicSyncRegistered: false }
      );
      setSwReady(swResult.serviceWorkerReady);
      setBgSyncRegistered(swResult.oneOffSyncRegistered || swResult.periodicSyncRegistered);

      // 2. Almacenamiento persistente para proteger cola IndexedDB contra purgas del SO
      let persisted = false;
      try {
        if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
          persisted = await withTimeout(navigator.storage.persist(), 1500, false);
        }
      } catch {
        persisted = false;
      }
      setStoragePersisted(persisted);

      // 3. Permiso de notificaciones para alertas de seguimiento activo
      let currentNotif = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          currentNotif = await withTimeout(Notification.requestPermission(), 1500, currentNotif);
        }
      } catch {
        // Fallback seguro en Safari iOS sin modo standalone
      }
      setNotifPermission(currentNotif);

      // 4. Screen Wake Lock (para evitar suspensión brusca de telemetría en ruta)
      let wakeOk = false;
      try {
        const navWithWake = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
        };
        if (navWithWake?.wakeLock && typeof navWithWake.wakeLock.request === 'function') {
          const sentinel = await withTimeout(navWithWake.wakeLock.request('screen'), 1500, null);
          wakeOk = Boolean(sentinel);
          // Liberamos este sentinel temporal porque GeoLatinaSystemContext adquiere el gestionado
          try {
            await sentinel?.release?.();
          } catch {
            // ignore
          }
        }
      } catch {
        wakeOk = false;
      }
      setWakeLockAcquired(wakeOk);

      setBgCompleted(true);
      if (!swResult.serviceWorkerReady) {
        setBgNote(
          'Modo compatible activado: se usará persistencia en IndexedDB + envío keepalive continuo.'
        );
      } else {
        setBgNote(
          'Operación en segundo plano y respaldo persistente configurados correctamente.'
        );
      }
    } finally {
      setBgChecking(false);
    }
  }, []);

  // Paso 3 (APK Android con GeoLatinaNativeBridge)
  const handleActivateNativeBridge = useCallback(async () => {
    const bridge = typeof window !== 'undefined' ? window.GeoLatinaNativeBridge : undefined;
    if (!bridge) return;

    setNativeChecking(true);
    setNativeError(null);
    try {
      const locOk = bridge.requestAlwaysLocationPermission
        ? Boolean(await bridge.requestAlwaysLocationPermission())
        : true;
      setNativeAlwaysLocationOk(locOk);

      const batOk = bridge.requestIgnoreBatteryOptimizations
        ? Boolean(await bridge.requestIgnoreBatteryOptimizations())
        : true;
      setNativeBatteryOk(batOk);

      let fgOk = false;
      if (locOk && batOk) {
        fgOk = bridge.startForegroundLocationService
          ? Boolean(await bridge.startForegroundLocationService(sessionConfigPreview))
          : true;
      }
      setNativeForegroundOk(fgOk);

      if (!locOk || !batOk || !fgOk) {
        setNativeError(
          'Debes autorizar ubicación "Permitir siempre", excluir ahorro de batería e iniciar el servicio en primer plano de Android para continuar.'
        );
      }
    } catch (err) {
      setNativeError(
        err instanceof Error
          ? err.message
          : 'Error invocando permisos nativos de Android. Reintenta.'
      );
    } finally {
      setNativeChecking(false);
    }
  }, [sessionConfigPreview]);

  const step1Passed = gpsStatus === 'granted';
  const step2Passed = bgCompleted;
  const step3Passed = hasBridge
    ? nativeAlwaysLocationOk && nativeBatteryOk && nativeForegroundOk
    : mobileWeb
      ? mobileChecklistAck
      : true;

  const canProceed = step1Passed && step2Passed && step3Passed && !submitting;

  const handleContinue = () => {
    if (!canProceed) return;
    setSubmitting(true);
    onComplete({
      coords: gpsCoords || undefined,
      wakeLockAcquired,
      storagePersisted,
      serviceWorkerReady: swReady,
      notificationPermission: notifPermission,
    });
  };

  const platformLabel =
    platform === 'ANDROID_APK'
      ? 'Android APK Nativo'
      : platform === 'ANDROID_WEB'
        ? 'Android Móvil (Chrome / PWA)'
        : platform === 'IOS_SAFARI'
          ? 'iPhone / iPad (Safari / PWA)'
          : platform === 'WINDOWS_DESKTOP'
            ? 'PC Windows (Edge / Chrome)'
            : 'Escritorio Web';

  return (
    <div
      data-testid="background-tracking-gate-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bg-gate-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-3 sm:p-5 overflow-y-auto"
    >
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[94dvh] flex flex-col">
        {/* Cabecera Corporativa Industrial Latina */}
        <div className="bg-slate-900 px-4 sm:px-6 py-4 sm:py-5 text-white shrink-0 border-b-4 border-amber-500">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-amber-400 text-[11px] font-bold uppercase tracking-wider mb-1">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Requisito Obligatorio de Ruta Continua • GEO LATINA</span>
              </div>
              <h2
                id="bg-gate-title"
                className="text-base sm:text-xl font-extrabold tracking-tight text-white leading-snug"
              >
                Activar GPS y Operación en Segundo Plano
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">
                Hola <span className="font-semibold text-white">{userDisplayName || username}</span> ({roleLabel}). Para garantizar el registro ininterrumpido de tu trayectoria hasta que pulses{' '}
                <span className="font-semibold text-amber-300">Finalizar Ruta</span> o{' '}
                <span className="font-semibold text-amber-300">Cerrar Sesión</span>, completa estos pasos obligatorios.
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 border border-slate-700 font-medium">
              <Smartphone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              {platformLabel}
            </span>
            {standalone && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-950/80 text-emerald-300 border border-emerald-700/60 font-semibold">
                App Instalada (PWA)
              </span>
            )}
          </div>
        </div>

        {/* Checklist Interactivo */}
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {/* PASO 1: GPS ALTA PRECISIÓN */}
          <div
            className={`rounded-xl border p-4 transition-colors ${
              step1Passed
                ? 'border-emerald-300 bg-emerald-50/70'
                : gpsStatus === 'denied'
                  ? 'border-red-300 bg-red-50/70'
                  : 'border-slate-200 bg-slate-50/80'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    step1Passed
                      ? 'bg-emerald-600 text-white'
                      : gpsStatus === 'denied'
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-900 text-amber-400'
                  }`}
                >
                  {step1Passed ? <CheckCircle2 className="w-5 h-5" /> : <MapPin className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      1. Ubicación GPS de Alta Precisión
                    </h3>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        step1Passed
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {step1Passed ? 'Verificado' : 'Obligatorio'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Solicita una lectura GPS real en tiempo real (<code className="text-[11px]">enableHighAccuracy: true</code>) para iniciar tu trazado oficial.
                  </p>
                  {step1Passed && gpsCoords && (
                    <p className="text-[11px] font-semibold text-emerald-800 mt-1.5">
                      Señal confirmada: {gpsCoords.lat}, {gpsCoords.lng} (±{gpsCoords.accuracy}m)
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                data-testid="gate-gps-btn"
                onClick={handleVerifyGps}
                disabled={gpsStatus === 'checking'}
                className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  step1Passed
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 text-amber-400'
                } disabled:opacity-60`}
              >
                {gpsStatus === 'checking' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Verificando GPS...
                  </>
                ) : gpsStatus === 'denied' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    Ya lo activé, volver a verificar
                  </>
                ) : step1Passed ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    GPS Activo
                  </>
                ) : (
                  <>
                    <Compass className="w-3.5 h-3.5" />
                    Activar GPS Ahora
                  </>
                )}
              </button>
            </div>

            {gpsErrorMsg && (
              <div className="mt-3 rounded-lg bg-white border border-red-200 p-3 text-xs text-red-800 space-y-2">
                <div className="flex items-start gap-2 font-semibold">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{gpsErrorMsg}</span>
                </div>

                {gpsStatus === 'denied' && (
                  <div className="pl-6 text-[11px] text-slate-700 space-y-1.5">
                    <p className="font-bold text-slate-900">Cómo habilitar la ubicación en tu equipo:</p>
                    {platform === 'IOS_SAFARI' ? (
                      <ol className="list-decimal pl-4 space-y-1">
                        <li>Abre <strong>Ajustes &gt; Privacidad y seguridad &gt; Localización</strong> y actívala.</li>
                        <li>Selecciona <strong>Sitios web de Safari</strong> (o GEO LATINA) y elige <strong>Al usar la app / Permitir</strong> con <strong>Ubicación precisa</strong> activada.</li>
                        <li>Regresa aquí y pulsa <strong>"Ya lo activé, volver a verificar"</strong>.</li>
                      </ol>
                    ) : platform === 'ANDROID_WEB' || platform === 'ANDROID_APK' ? (
                      <ol className="list-decimal pl-4 space-y-1">
                        <li>Toca el ícono de candado/ajustes en la barra del navegador o abre <strong>Ajustes &gt; Aplicaciones &gt; GEO LATINA / Chrome &gt; Permisos &gt; Ubicación</strong>.</li>
                        <li>Selecciona <strong>Permitir siempre</strong> o <strong>Mientras se usa la app</strong> y activa <strong>Usar ubicación precisa</strong>.</li>
                        <li>Regresa aquí y pulsa <strong>"Ya lo activé, volver a verificar"</strong>.</li>
                      </ol>
                    ) : (
                      <ol className="list-decimal pl-4 space-y-1">
                        <li>Haz clic en el ícono de candado/información a la izquierda de la dirección web en Chrome o Edge.</li>
                        <li>En <strong>Ubicación</strong>, cambia de "Bloquear" a <strong>Permitir</strong>.</li>
                        <li>Pulsa <strong>"Ya lo activé, volver a verificar"</strong>.</li>
                      </ol>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* PASO 2: SEGUNDO PLANO Y ALMACENAMIENTO PERSISTENTE */}
          <div
            className={`rounded-xl border p-4 transition-colors ${
              step2Passed
                ? 'border-emerald-300 bg-emerald-50/70'
                : 'border-slate-200 bg-slate-50/80'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    step2Passed ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-amber-400'
                  }`}
                >
                  {step2Passed ? <CheckCircle2 className="w-5 h-5" /> : <HardDrive className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      2. Operación en Segundo Plano y Respaldo Persistente
                    </h3>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        step2Passed
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {step2Passed ? 'Configurado' : 'Obligatorio'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Activa el Service Worker (<code className="text-[11px]">/sw.js</code>), almacenamiento persistente IndexedDB, sincronización en segundo plano, notificaciones y protección de pantalla activa (Wake Lock).
                  </p>

                  {step2Passed && (
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                        SW: {swReady ? 'Activo' : 'Modo compatible'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                        Storage: {storagePersisted ? 'Persistente' : 'IndexedDB OK'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                        Sync BG: {bgSyncRegistered ? 'Registrado' : 'Keepalive activo'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                        Wake Lock: {wakeLockAcquired ? 'Soportado' : 'Auto-recuperación'}
                      </span>
                    </div>
                  )}
                  {bgNote && <p className="text-[11px] text-slate-600 mt-1.5">{bgNote}</p>}
                </div>
              </div>

              <button
                type="button"
                data-testid="gate-bg-btn"
                onClick={handleActivateBackgroundMode}
                disabled={bgChecking}
                className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  step2Passed
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 text-amber-400'
                } disabled:opacity-60`}
              >
                {bgChecking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Activando...
                  </>
                ) : step2Passed ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Re-verificar
                  </>
                ) : (
                  <>
                    <BatteryCharging className="w-3.5 h-3.5" />
                    Activar Segundo Plano
                  </>
                )}
              </button>
            </div>
          </div>

          {/* PASO 3: PUENTE NATIVO ANDROID APK / GUÍA MÓVIL / PC */}
          <div
            className={`rounded-xl border p-4 transition-colors ${
              step3Passed
                ? 'border-emerald-300 bg-emerald-50/70'
                : 'border-slate-200 bg-slate-50/80'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    step3Passed ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-amber-400'
                  }`}
                >
                  {step3Passed ? <CheckCircle2 className="w-5 h-5" /> : <Smartphone className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      {hasBridge
                        ? '3. Servicio Nativo Android APK (Primer Plano)'
                        : mobileWeb
                          ? '3. Configuración de Segundo Plano en Dispositivo Móvil'
                          : '3. Continuidad en Navegador de Escritorio'}
                    </h3>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        step3Passed
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {step3Passed ? 'Verificado' : 'Obligatorio'}
                    </span>
                  </div>

                  {hasBridge ? (
                    <div className="text-xs text-slate-600 mt-1 space-y-1">
                      <p>
                        Se detectó la app nativa Android de GEO LATINA. Autoriza ubicación "Permitir siempre", exclusión de ahorro de batería y el servicio continuo en primer plano.
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] font-semibold">
                        <span className={`px-2 py-0.5 rounded border ${nativeAlwaysLocationOk ? 'bg-emerald-100 border-emerald-300 text-emerald-800' : 'bg-white border-slate-200 text-slate-600'}`}>
                          Ubicación Siempre: {nativeAlwaysLocationOk ? 'OK' : 'Pendiente'}
                        </span>
                        <span className={`px-2 py-0.5 rounded border ${nativeBatteryOk ? 'bg-emerald-100 border-emerald-300 text-emerald-800' : 'bg-white border-slate-200 text-slate-600'}`}>
                          Sin Ahorro Batería: {nativeBatteryOk ? 'OK' : 'Pendiente'}
                        </span>
                        <span className={`px-2 py-0.5 rounded border ${nativeForegroundOk ? 'bg-emerald-100 border-emerald-300 text-emerald-800' : 'bg-white border-slate-200 text-slate-600'}`}>
                          Servicio Activo: {nativeForegroundOk ? 'OK' : 'Pendiente'}
                        </span>
                      </div>
                      {nativeError && (
                        <p className="text-[11px] font-semibold text-red-700 pt-1">{nativeError}</p>
                      )}
                    </div>
                  ) : mobileWeb ? (
                    <div className="text-xs text-slate-600 mt-1.5 space-y-2">
                      <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-700">
                        <li>
                          Mantén el permiso de ubicación en <strong>"Permitir siempre"</strong> o <strong>"Al usar la app"</strong> con precisión exacta.
                        </li>
                        <li>
                          Desactiva el ahorro estricto de batería para el navegador / PWA instalada en pantalla de inicio.
                        </li>
                        {!standalone && (
                          <li>
                            Recomendado: usa <strong>"Añadir a pantalla de inicio"</strong> para ejecutar GEO LATINA como app instalada.
                          </li>
                        )}
                      </ul>
                      <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          data-testid="gate-mobile-ack-checkbox"
                          checked={mobileChecklistAck}
                          onChange={(e) => setMobileChecklistAck(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                        />
                        <span className="text-xs font-semibold text-slate-900">
                          Confirmo que mantendré la ubicación activa y sin restricciones de batería hasta pulsar "Finalizar Ruta".
                        </span>
                      </label>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 mt-1">
                      Equipo de escritorio detectado. La grabación continua se mantendrá activa automáticamente mientras tu ruta permanezca abierta.
                    </p>
                  )}
                </div>
              </div>

              {hasBridge && (
                <button
                  type="button"
                  data-testid="gate-native-btn"
                  onClick={handleActivateNativeBridge}
                  disabled={nativeChecking}
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 text-amber-400 disabled:opacity-60 cursor-pointer"
                >
                  {nativeChecking ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Autorizando...
                    </>
                  ) : (
                    'Autorizar APK Nativo'
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Aviso de Política de Cierre */}
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Una vez iniciada tu ruta, el histórico GPS se grabará de forma continua (incluso si recargas la app o cambias de aplicación) y <strong>solo se detendrá</strong> cuando pulses <strong>Finalizar Ruta</strong> o <strong>Cerrar Sesión</strong>.
            </p>
          </div>
        </div>

        {/* Footer de Acciones */}
        <div className="px-4 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Cerrar Sesión
          </button>

          <button
            type="button"
            data-testid="gate-continue-btn"
            onClick={handleContinue}
            disabled={!canProceed}
            className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
              canProceed
                ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-md cursor-pointer'
                : 'bg-slate-200 text-slate-500 cursor-not-allowed'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            Iniciar Ruta y Continuar a GEO LATINA
          </button>
        </div>
      </div>
    </div>
  );
};
