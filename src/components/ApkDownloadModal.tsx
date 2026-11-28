/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modal "Instalar GEO LATINA en Android"
 * - Opción 1 (Recomendada): Instalación Directa PWA (beforeinstallprompt + guía visual de 2 pasos para Chrome/iframe).
 * - Opción 2: Descarga de .APK Corporativo Firmado únicamente desde `config.officialApkUrl` (sin archivos ficticios ni Blobs).
 */

import React, { useMemo, useState } from 'react';
import { LatinaSysConfig } from '../services/latinaApiEngine';
import {
  usePWAInstall,
  validateOfficialApkUrl,
} from '../services/pwaInstallService';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Info,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';

export { usePWAInstall };

interface ApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: LatinaSysConfig;
  canExportCapacitorBundle?: boolean;
  isSuperAdminXbriones?: boolean;
  onOpenApkConfig?: () => void;
}

export const ApkDownloadModal: React.FC<ApkDownloadModalProps> = ({
  isOpen,
  onClose,
  config,
  isSuperAdminXbriones = false,
  onOpenApkConfig,
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, promptInstall } = usePWAInstall();
  const [installStatus, setInstallStatus] = useState<'idle' | 'accepted' | 'dismissed' | 'guide'>(
    'idle'
  );
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [apkDownloadInitiated, setApkDownloadInitiated] = useState<boolean>(false);

  const apkValidation = useMemo(
    () => validateOfficialApkUrl(config.officialApkUrl),
    [config.officialApkUrl]
  );

  const currentAppUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://geolatina.ai.studio/';
    return window.location.origin;
  }, []);

  if (!isOpen) return null;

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
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Fallback silencioso si el portapapeles está restringido en iframe
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="android-install-modal-title"
      data-testid="android-install-modal"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100 my-auto">
        {/* Cabecera limpia corporativa */}
        <div className="bg-[#0F172A] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Logo GEO LATINA"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl border border-amber-400/40 shadow-md shrink-0 bg-[#0F172A] object-cover"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2
                  id="android-install-modal-title"
                  className="text-[15px] sm:text-lg font-extrabold text-white tracking-tight leading-snug"
                >
                  Instalar GEO LATINA en Android
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[11px] font-bold shrink-0">
                  {config.apkVersion || 'v2.4.0'}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-300 leading-tight mt-0.5">
                Industrial Latina S.A. · Aplicación móvil a pantalla completa con GPS activo
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de instalación Android"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cuerpo: Dos opciones claras */}
        <div className="p-4 sm:p-5 space-y-3.5 bg-slate-50/70 dark:bg-slate-950/60 max-h-[82vh] overflow-y-auto">
          {/* =================================================================
              OPCIÓN 1 (RECOMENDADA — INSTALACIÓN DIRECTA PWA)
             ================================================================= */}
          <section
            aria-label="Opción 1: Instalación Directa"
            className="bg-white dark:bg-slate-900 border-2 border-emerald-500/50 dark:border-emerald-500/40 rounded-2xl p-4 shadow-sm space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/50 px-2.5 py-0.5 rounded-md">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Opción 1 · Recomendada — Instalación Directa</span>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  App Instalable en Pantalla de Inicio (Sin barra de navegador)
                </h3>
              </div>

              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                {isInstalled
                  ? 'Ya instalada'
                  : isInstallable
                  ? 'Instalador listo'
                  : 'Vía Google Chrome'}
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Instala <strong>GEO LATINA</strong> directamente en tu celular Android con ícono oficial de Industrial Latina, apertura instantánea a pantalla completa y actualizaciones automáticas sin descargar paquetes manualmente.
            </p>

            {/* Botón Principal o Confirmación Única */}
            {installStatus === 'accepted' ? (
              <div
                role="status"
                data-testid="pwa-already-installed-banner"
                className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-semibold"
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  Instalación confirmada. Busca el ícono de <strong>GEO LATINA</strong> en la pantalla de inicio de tu Android.
                </span>
              </div>
            ) : isInstalled ? (
              <div
                data-testid="pwa-already-installed-banner"
                className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-semibold"
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>GEO LATINA ya está instalada y ejecutándose en modo aplicación.</span>
              </div>
            ) : (
              <button
                type="button"
                data-testid="pwa-direct-install-btn"
                onClick={handleDirectInstallClick}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-sm shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Smartphone className="w-4 h-4 shrink-0" />
                <span>Instalar App en este Android</span>
              </button>
            )}

            {installStatus === 'dismissed' && (
              <div
                role="status"
                className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2"
              >
                <Info className="w-4 h-4 text-slate-500 shrink-0" />
                <span>
                  Instalación cancelada. Puedes volver a tocar <strong>Instalar App en este Android</strong> cuando gustes.
                </span>
              </div>
            )}

            {/* Guía visual simple de 2 pasos cuando beforeinstallprompt no está disponible (iframe / otro navegador) */}
            {!isInstalled && (!isInstallable || installStatus === 'guide') && (
              <div
                data-testid="pwa-two-step-guide"
                className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                  installStatus === 'guide'
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700'
                    : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isInIframe
                      ? 'Vista previa detectada — Instala en 2 pasos desde Google Chrome:'
                      : isIOS
                      ? 'En iPhone / iPad (Safari):'
                      : 'Si el instalador automático no se abrió, sigue estos 2 pasos:'}
                  </span>
                </div>

                {isIOS ? (
                  <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <li className="flex items-start gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#0F172A] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                        1
                      </span>
                      <span className="text-slate-700 dark:text-slate-300">
                        Abre esta dirección en <strong>Safari</strong> y toca el botón <strong>Compartir</strong>.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#0F172A] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                        2
                      </span>
                      <span className="text-slate-700 dark:text-slate-300">
                        Selecciona <strong>Agregar a pantalla de inicio</strong> y confirma <strong>GEO LATINA</strong>.
                      </span>
                    </li>
                  </ol>
                ) : (
                  <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <li className="flex items-start gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#0F172A] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                        1
                      </span>
                      <div className="space-y-1 min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white">
                          Abre esta URL en Google Chrome
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Usa Google Chrome en tu celular Android fuera de la vista previa.
                        </p>
                      </div>
                    </li>
                    <li className="flex items-start gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#0F172A] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                        2
                      </span>
                      <div className="space-y-1 min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1 flex-wrap">
                          <span>Toca el menú</span>
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[11px] leading-none">
                            ⋮
                          </span>
                          <span>→ Instalar aplicación</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Confirma «Instalar» para agregar GEO LATINA en pantalla completa.
                        </p>
                      </div>
                    </li>
                  </ol>
                )}

                {/* Barra compacta para copiar URL actual */}
                <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5">
                  <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                    {currentAppUrl}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Copiada</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar URL</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* =================================================================
              OPCIÓN 2 (DESCARGAR .APK CORPORATIVO FIRMADO)
             ================================================================= */}
          <section
            aria-label="Opción 2: Descargar APK Corporativo Firmado"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-md">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Opción 2 · Descargar .APK Corporativo Firmado</span>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Instalador Android Firmado desde Servidor Corporativo
                </h3>
              </div>

              <span
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg shrink-0 ${
                  apkValidation.isConfigured
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/50'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-700/50'
                }`}
              >
                {apkValidation.isConfigured ? 'Publicado en servidor' : 'No publicado aún'}
              </span>
            </div>

            {apkValidation.isConfigured ? (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Descarga el archivo <strong>.APK firmado</strong> directamente desde el servidor autorizado de Industrial Latina:
                </p>

                <a
                  href={apkValidation.validUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={apkValidation.fileName}
                  data-testid="official-apk-download-link"
                  onClick={() => setApkDownloadInitiated(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-bold text-sm shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Descargar {apkValidation.fileName}</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                </a>

                {apkDownloadInitiated && (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Descarga solicitada desde el servidor corporativo. Abre el archivo desde la barra de notificaciones de tu Android.
                    </span>
                  </div>
                )}

                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 truncate">
                  URL oficial: {apkValidation.validUrl}
                </div>

                {/* Guía breve de habilitar "Instalar apps desconocidas" en Android */}
                <div
                  data-testid="apk-unknown-sources-guide"
                  className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3 space-y-1"
                >
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>Guía breve: Habilitar «Instalar apps desconocidas» en Android</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    Si Android solicita permiso al abrir el archivo <strong>.APK</strong>, ve a{' '}
                    <strong>Ajustes → Seguridad / Aplicaciones → Instalar apps desconocidas</strong>, selecciona tu navegador (ej. <strong>Chrome</strong>) y activa <strong>Permitir desde esta fuente</strong>. Luego vuelve a tocar el archivo descargado para instalar.
                  </p>
                </div>
              </>
            ) : (
              <>
                <div
                  data-testid="official-apk-unconfigured-notice"
                  className="rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/50 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
                >
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    APK oficial aún no publicado en el servidor. Use la <strong>Instalación Directa</strong> o configure la URL del APK en <strong>Conexiones TIC / API</strong>.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <button
                    type="button"
                    disabled
                    data-testid="official-apk-disabled-btn"
                    className="flex-1 py-2.5 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 font-semibold text-xs flex items-center justify-center gap-2 whitespace-nowrap cursor-not-allowed"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Descargar .APK (No disponible)</span>
                  </button>

                  {isSuperAdminXbriones && onOpenApkConfig && (
                    <button
                      type="button"
                      data-testid="open-apk-tic-config-btn"
                      onClick={onOpenApkConfig}
                      className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 shrink-0" />
                      <span>Configurar URL en TIC / API</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        </div>

        {/* Footer simple */}
        <div className="px-5 sm:px-6 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Industrial Latina S.A. · GEO LATINA Mobile</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};

export const AndroidInstallModal = ApkDownloadModal;
