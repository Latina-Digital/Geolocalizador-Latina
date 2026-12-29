/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal Universal "Descargar App GEO LATINA (Android e iOS)"
 * Disponible en todos los perfiles de usuario con sincronización en tiempo real
 * entre Web, Android (PWA / .APK corporativo) e iOS (Safari Agregar a inicio).
 */

import React, { useEffect, useMemo, useState } from 'react';
import { LatinaSysConfig } from '../services/latinaApiEngine';
import {
  usePWAInstall,
  validateOfficialApkUrl,
} from '../services/pwaInstallService';
import {
  generateWindowsAppLauncherBat,
  validateWindowsInstallerUrl,
} from '../services/windowsDesktopInstallerEngine';
import { ModalShell, ModalDisclosure } from './ui/OverlayPrimitives';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Info,
  Monitor,
  RefreshCw,
  Settings,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';

export { usePWAInstall };

interface ApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: LatinaSysConfig;
  canExportCapacitorBundle?: boolean;
  isSuperAdminXbriones?: boolean;
  /** Estricto: SOLO true cuando el usuario real autenticado es XBRIONES y NO está en modo "Ver como". */
  canAccessWindowsDesktop?: boolean;
  onOpenApkConfig?: () => void;
  realtimeConnected?: boolean;
}

export const ApkDownloadModal: React.FC<ApkDownloadModalProps> = ({
  isOpen,
  onClose,
  config,
  isSuperAdminXbriones = false,
  canAccessWindowsDesktop = false,
  onOpenApkConfig,
  realtimeConnected = true,
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, promptInstall } = usePWAInstall();
  const [platformTab, setPlatformTab] = useState<'android' | 'ios' | 'windows'>(
    isIOS ? 'ios' : 'android'
  );
  const [installStatus, setInstallStatus] = useState<'idle' | 'accepted' | 'dismissed' | 'guide'>(
    'idle'
  );
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [apkDownloadInitiated, setApkDownloadInitiated] = useState<boolean>(false);
  const [winDownloadStatus, setWinDownloadStatus] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPlatformTab(isIOS ? 'ios' : 'android');
      setShareStatus(null);
      setWinDownloadStatus(null);
    }
  }, [isOpen, isIOS]);

  // Si se pierde acceso (ej. entra en "Ver como"), volver inmediatamente a pestaña móvil
  useEffect(() => {
    if (!canAccessWindowsDesktop && platformTab === 'windows') {
      setPlatformTab(isIOS ? 'ios' : 'android');
    }
  }, [canAccessWindowsDesktop, platformTab, isIOS]);

  const apkValidation = useMemo(
    () => validateOfficialApkUrl(config.officialApkUrl),
    [config.officialApkUrl]
  );

  const windowsInstallerValidation = useMemo(
    () => validateWindowsInstallerUrl(config.windowsInstallerUrl),
    [config.windowsInstallerUrl]
  );

  const currentAppUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://geolatina.ai.studio/';
    return window.location.origin;
  }, []);

  if (!isOpen) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleDirectInstallClick = async () => {
    if (isInstalled) return;
    if (isInstallable) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        setInstallStatus('accepted');
      } else if (outcome === 'dismissed') {
        setInstallStatus('dismissed');
      } else {
        setInstallStatus('guide');
      }
      return;
    }
    setInstallStatus('guide');
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(currentAppUrl);
    } catch {
      // Fallback silencioso si el portapapeles está restringido en iframe
    }
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) {
      await handleCopyUrl();
      return;
    }
    try {
      await navigator.share({
        title: 'GEO LATINA — App Móvil',
        text: 'Instala GEO LATINA en tu celular Android o iOS con sincronización en tiempo real.',
        url: currentAppUrl,
      });
      setShareStatus('Enlace compartido correctamente.');
    } catch {
      // Usuario canceló compartir
    }
  };

  const handleDownloadWindowsBatLauncher = () => {
    const launcher = generateWindowsAppLauncherBat(currentAppUrl);
    const blob = new Blob([launcher.content], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = launcher.fileName || 'GEOLATINA_Escritorio.bat';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setWinDownloadStatus(
      `Lanzador ${launcher.fileName || 'GEOLATINA_Escritorio.bat'} descargado. Haz doble clic en Windows para abrir la app en ventana dedicada.`
    );
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Descargar App GEO LATINA"
      subtitle={
        canAccessWindowsDesktop
          ? `Versión ${config.apkVersion || 'v2.4.0'} · Android, iOS y Windows Escritorio (Admin)`
          : `Versión ${config.apkVersion || 'v2.4.0'} · Android e iOS con sincronización en tiempo real`
      }
      maxWidthClass="max-w-xl"
      zIndexClass="z-[9999]"
      testId="android-install-modal"
      icon={
        <img
          src="/pwa-192x192.png"
          alt="GEO LATINA"
          className="w-full h-full rounded-xl object-cover"
        />
      }
      footer={
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Industrial Latina S.A. · Todos los perfiles</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Indicador limpio de sincronización en tiempo real */}
        <div
          data-testid="app-download-realtime-banner"
          className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 px-3.5 py-2.5"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              {realtimeConnected && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                  realtimeConnected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </span>
            <p className="text-xs text-emerald-900 dark:text-emerald-200 leading-snug">
              <strong>Sincronización en tiempo real:</strong> cada visita, cliente, cobro o ubicación registrada en el celular se refleja al instante en todos los equipos.
            </p>
          </div>
          <RefreshCw
            className={`w-4 h-4 shrink-0 ${
              realtimeConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'
            }`}
          />
        </div>

        {/* Selector de Plataforma: Android / iOS (+ Windows .exe EXCLUSIVO para XBRIONES) */}
        <div
          role="tablist"
          aria-label="Seleccionar sistema operativo"
          className={`grid ${
            canAccessWindowsDesktop ? 'grid-cols-3' : 'grid-cols-2'
          } gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700/70`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={platformTab === 'android'}
            data-testid="download-tab-android"
            onClick={() => setPlatformTab('android')}
            className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              platformTab === 'android'
                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs ring-1 ring-slate-200 dark:ring-slate-700'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>Android</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={platformTab === 'ios'}
            data-testid="download-tab-ios"
            onClick={() => setPlatformTab('ios')}
            className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              platformTab === 'ios'
                ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-xs ring-1 ring-slate-200 dark:ring-slate-700'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Share className="w-4 h-4 shrink-0" />
            <span>iOS (iPhone)</span>
          </button>

          {canAccessWindowsDesktop && (
            <button
              type="button"
              role="tab"
              aria-selected={platformTab === 'windows'}
              data-testid="download-tab-windows"
              onClick={() => setPlatformTab('windows')}
              className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                platformTab === 'windows'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs ring-1 ring-slate-200 dark:ring-slate-700'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Monitor className="w-4 h-4 shrink-0" />
              <span>Windows (.exe)</span>
            </button>
          )}
        </div>

        {/* =================================================================
            PESTAÑA ANDROID
           ================================================================= */}
        {platformTab === 'android' && (
          <div className="space-y-4">
            <section
              aria-label="Instalación directa en Android"
              className="bg-white dark:bg-slate-900 border-2 border-emerald-500/40 rounded-2xl p-4 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Instalación rápida en Android</span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    App oficial en pantalla de inicio
                  </h3>
                </div>

                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  {isInstalled
                    ? 'Ya instalada'
                    : isInstallable
                    ? 'Lista para instalar'
                    : 'Vía Google Chrome'}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Instala <strong>GEO LATINA</strong> en tu celular Android con ícono oficial, pantalla completa, GPS continuo y actualizaciones automáticas sin reinstalar archivos.
              </p>

              {installStatus === 'accepted' ? (
                <div
                  role="status"
                  data-testid="pwa-already-installed-banner"
                  className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-semibold"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    Instalación confirmada. Busca el ícono de <strong>GEO LATINA</strong> en tu pantalla de inicio.
                  </span>
                </div>
              ) : isInstalled ? (
                <div
                  data-testid="pwa-already-installed-banner"
                  className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-semibold"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>GEO LATINA ya está instalada en este dispositivo.</span>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="pwa-direct-install-btn"
                  onClick={handleDirectInstallClick}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Instalar App en Android</span>
                </button>
              )}

              {installStatus === 'dismissed' && (
                <div
                  role="status"
                  className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2"
                >
                  <Info className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>
                    Instalación cancelada. Puedes volver a tocar <strong>Instalar App en Android</strong> cuando gustes.
                  </span>
                </div>
              )}

              {!isInstalled && (!isInstallable || installStatus === 'guide') && (
                <div
                  data-testid="pwa-two-step-guide"
                  className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                    installStatus === 'guide'
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    {isInIframe
                      ? 'Instala en 2 pasos desde Google Chrome en tu Android:'
                      : 'Pasos rápidos desde Google Chrome:'}
                  </span>

                  <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <li className="flex items-start gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 font-bold text-[11px] flex items-center justify-center shrink-0">
                        1
                      </span>
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white">
                          Abre este enlace en Chrome
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Usa el enlace de abajo en tu celular Android.
                        </p>
                      </div>
                    </li>
                    <li className="flex items-start gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 font-bold text-[11px] flex items-center justify-center shrink-0">
                        2
                      </span>
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1 flex-wrap">
                          <span>Menú</span>
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[11px] leading-none">
                            ⋮
                          </span>
                          <span>→ Instalar app</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Confirma «Instalar» para agregar el ícono oficial.
                        </p>
                      </div>
                    </li>
                  </ol>

                  <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5">
                    <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                      {currentAppUrl}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyUrl}
                        className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        {copiedUrl ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>
                      {canNativeShare && (
                        <button
                          type="button"
                          onClick={handleNativeShare}
                          className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Share className="w-3.5 h-3.5" />
                          <span>Enviar</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Opción secundaria: .APK Corporativo Firmado */}
            <ModalDisclosure label="Archivo instalador .APK corporativo (opcional)">
              <div className="space-y-3">
                {apkValidation.isConfigured ? (
                  <>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Descarga el paquete <strong>.APK firmado</strong> desde el servidor autorizado de Industrial Latina:
                    </p>
                    <a
                      href={apkValidation.validUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={apkValidation.fileName}
                      data-testid="official-apk-download-link"
                      onClick={() => setApkDownloadInitiated(true)}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>Descargar {apkValidation.fileName}</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                    </a>
                    {apkDownloadInitiated && (
                      <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Descarga iniciada. Abre el archivo desde las notificaciones de Android.</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div
                    data-testid="official-apk-unconfigured-notice"
                    className="space-y-2.5"
                  >
                    <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/50 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">
                        Usa la <strong>Instalación rápida en Android</strong> superior (funciona de inmediato con sincronización en vivo). Si el área de Sistemas publica un archivo <strong>.APK</strong>, se habilitará aquí automáticamente.
                      </p>
                    </div>
                    {isSuperAdminXbriones && onOpenApkConfig && (
                      <button
                        type="button"
                        data-testid="open-apk-tic-config-btn"
                        onClick={onOpenApkConfig}
                        className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5 shrink-0" />
                        <span>Configurar URL .APK en TIC / API</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </ModalDisclosure>
          </div>
        )}

        {/* =================================================================
            PESTAÑA iOS (iPhone / iPad)
           ================================================================= */}
        {platformTab === 'ios' && (
          <section
            aria-label="Instalación en iPhone y iPad (iOS)"
            data-testid="ios-install-guide-panel"
            className="bg-white dark:bg-slate-900 border-2 border-sky-500/40 rounded-2xl p-4 shadow-xs space-y-3.5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Compatible con iPhone y iPad (Safari)</span>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Instalar GEO LATINA en iOS en 3 pasos
                </h3>
              </div>

              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 shrink-0">
                Sin App Store
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Agrega <strong>GEO LATINA</strong> a la pantalla de inicio de tu iPhone o iPad para abrirla a pantalla completa como aplicación nativa, con GPS y sincronización en vivo.
            </p>

            <ol className="space-y-2.5 text-xs">
              <li className="flex items-start gap-3 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-sky-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white">
                    Abre el enlace en Safari
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Copia o comparte la dirección de abajo y ábrela directamente en el navegador <strong>Safari</strong> de tu iPhone o iPad.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-sky-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                  2
                </span>
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                    <span>Toca el botón Compartir</span>
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sky-600 dark:text-sky-400">
                      <Share className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Lo encontrarás centrado en la barra inferior de Safari (o arriba a la derecha en iPad).
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                <span className="w-6 h-6 rounded-full bg-sky-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                  3
                </span>
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white">
                    Selecciona «Agregar a inicio» → «Agregar»
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    El ícono oficial de <strong>GEO LATINA</strong> quedará listo en tu pantalla de inicio y sincronizado al instante.
                  </p>
                </div>
              </li>
            </ol>

            {/* Acciones para copiar o compartir enlace a iOS */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="ios-copy-url-btn"
                onClick={handleCopyUrl}
                className="flex-1 py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-4 h-4 shrink-0" />
                    <span>Enlace copiado para Safari</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 shrink-0" />
                    <span>Copiar enlace para iPhone / iPad</span>
                  </>
                )}
              </button>

              {canNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Share className="w-4 h-4 shrink-0" />
                  <span>Compartir</span>
                </button>
              )}
            </div>

            {shareStatus && (
              <div className="text-xs text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{shareStatus}</span>
              </div>
            )}
          </section>
        )}

        {/* =================================================================
            PESTAÑA WINDOWS ESCRITORIO (.exe / PWA) — ESTRICTAMENTE SOLO XBRIONES
           ================================================================= */}
        {canAccessWindowsDesktop && platformTab === 'windows' && (
          <section
            aria-label="App de Escritorio Windows exclusiva para Super Admin XBRIONES"
            data-testid="windows-desktop-download-card"
            className="bg-white dark:bg-slate-900 border-2 border-indigo-500/40 rounded-2xl p-4 shadow-xs space-y-3.5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Exclusivo Super Admin · XBRIONES</span>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  GEO LATINA para Windows (.exe / Escritorio)
                </h3>
              </div>

              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                Windows 10 / 11
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Ejecuta el centro de comando satelital de <strong>GEO LATINA</strong> en ventana independiente de escritorio para monitoreo nacional en tiempo real.
            </p>

            {windowsInstallerValidation.isConfigured ? (
              <div className="space-y-2.5">
                <a
                  href={windowsInstallerValidation.validUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={windowsInstallerValidation.fileName}
                  data-testid="windows-exe-download-link"
                  onClick={() =>
                    setWinDownloadStatus(
                      `Descarga iniciada: ${windowsInstallerValidation.fileName}`
                    )
                  }
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Descargar Instalador {windowsInstallerValidation.fileName}</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
                </a>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Paquete corporativo publicado desde Configuración TIC / API.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  data-testid="windows-pwa-install-btn"
                  onClick={handleDirectInstallClick}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                >
                  <Monitor className="w-4 h-4 shrink-0" />
                  <span>Instalar App de Escritorio (Edge / Chrome)</span>
                </button>

                <button
                  type="button"
                  data-testid="windows-bat-launcher-btn"
                  onClick={handleDownloadWindowsBatLauncher}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Descargar Lanzador de Escritorio (GEOLATINA_Escritorio.bat)</span>
                </button>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed space-y-2">
                  <p>
                    El lanzador abre <strong>GEO LATINA</strong> en modo aplicación dedicada sin barra de navegador usando Edge o Chrome en Windows. Si cuentas con un instalador corporativo <strong>.exe / .msix</strong>, configura su URL en TIC / API:
                  </p>
                  {onOpenApkConfig && (
                    <button
                      type="button"
                      data-testid="open-windows-tic-config-btn"
                      onClick={onOpenApkConfig}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 shrink-0" />
                      <span>Configurar URL instalador .exe / .msix</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {winDownloadStatus && (
              <div
                role="status"
                className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl px-3 py-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{winDownloadStatus}</span>
              </div>
            )}
          </section>
        )}
      </div>
    </ModalShell>
  );
};

export const AndroidInstallModal = ApkDownloadModal;
