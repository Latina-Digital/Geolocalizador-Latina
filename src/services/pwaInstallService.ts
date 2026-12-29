/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de Instalación PWA (Android Chrome / Desktop / iOS) y Validación de URL Oficial .APK
 * Garantiza que GEO LATINA nunca descargue archivos .apk ficticios o generados en el navegador.
 */

import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface OfficialApkValidationResult {
  isConfigured: boolean;
  validUrl: string;
  fileName: string;
  reason?: 'empty' | 'legacy_placeholder' | 'invalid_protocol' | 'invalid_url';
}

export type PwaInstallUiMode =
  | 'ALREADY_INSTALLED'
  | 'NATIVE_PROMPT_READY'
  | 'IOS_SAFARI_GUIDE'
  | 'CHROME_MANUAL_GUIDE';

const LEGACY_FAKE_APK_PATTERNS = [
  /\/descargas\/geolatina_industriallatina\.apk/i,
  /^geolatina_industriallatina\.apk$/i,
];

/**
 * Valida estrictamente `officialApkUrl`.
 * - Rechaza valores vacíos, blobs, data URIs, javascript:, o rutas ficticias heredadas.
 * - Solo habilita descarga directa cuando existe una URL real http(s) configurada por el Super Admin.
 */
export function validateOfficialApkUrl(rawUrl?: string | null): OfficialApkValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { isConfigured: false, validUrl: '', fileName: '', reason: 'empty' };
  }

  if (LEGACY_FAKE_APK_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return { isConfigured: false, validUrl: '', fileName: '', reason: 'legacy_placeholder' };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('blob:') ||
    lower.startsWith('data:') ||
    lower.startsWith('javascript:')
  ) {
    return { isConfigured: false, validUrl: '', fileName: '', reason: 'invalid_protocol' };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { isConfigured: false, validUrl: '', fileName: '', reason: 'invalid_protocol' };
    }
    const pathSegments = parsed.pathname.split('/').filter(Boolean);
    const lastSegment = pathSegments[pathSegments.length - 1] || '';
    const fileName = lastSegment.toLowerCase().endsWith('.apk')
      ? lastSegment
      : 'GEOLATINA_Oficial.apk';

    return {
      isConfigured: true,
      validUrl: parsed.href,
      fileName,
    };
  } catch {
    return { isConfigured: false, validUrl: '', fileName: '', reason: 'invalid_url' };
  }
}

export function sanitizeOfficialApkUrlForStorage(rawUrl?: string | null): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (LEGACY_FAKE_APK_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return '';
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('blob:') ||
    lower.startsWith('data:') ||
    lower.startsWith('javascript:')
  ) {
    return '';
  }
  return trimmed;
}

export function getPwaInstallUiMode(params: {
  isInstalled: boolean;
  hasDeferredPrompt: boolean;
  isIOS: boolean;
}): PwaInstallUiMode {
  if (params.isInstalled) return 'ALREADY_INSTALLED';
  if (params.hasDeferredPrompt) return 'NATIVE_PROMPT_READY';
  if (params.isIOS) return 'IOS_SAFARI_GUIDE';
  return 'CHROME_MANUAL_GUIDE';
}

export function detectIsStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

export function detectIsInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function detectIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ua = window.navigator?.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
  } catch {
    return false;
  }
}

// =========================================================================
// Captura global singleton del evento nativo `beforeinstallprompt`
// =========================================================================
let deferredGlobalPwaPrompt: BeforeInstallPromptEvent | null = null;
let globalAppInstalled = false;
let globalListenerInitialized = false;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function initGlobalPwaInstallListener(): void {
  if (typeof window === 'undefined' || globalListenerInitialized) return;
  globalListenerInitialized = true;
  globalAppInstalled = detectIsStandaloneMode();

  try {
    window.addEventListener('beforeinstallprompt', (event: Event) => {
      try {
        event.preventDefault();
        deferredGlobalPwaPrompt = event as BeforeInstallPromptEvent;
        notifyListeners();
      } catch {
        // ignore unsupported browser prompt events
      }
    });

    window.addEventListener('appinstalled', () => {
      globalAppInstalled = true;
      deferredGlobalPwaPrompt = null;
      notifyListeners();
    });
  } catch {
    // ignore in restricted environments
  }
}

export function getDeferredPwaPrompt(): BeforeInstallPromptEvent | null {
  return deferredGlobalPwaPrompt;
}

export async function triggerNativePwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredGlobalPwaPrompt) return 'unavailable';
  const promptEvent = deferredGlobalPwaPrompt;
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice?.outcome === 'accepted') {
      globalAppInstalled = true;
      deferredGlobalPwaPrompt = null;
      notifyListeners();
      return 'accepted';
    }
    return 'dismissed';
  } catch {
    deferredGlobalPwaPrompt = null;
    notifyListeners();
    return 'unavailable';
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    initGlobalPwaInstallListener();
    return deferredGlobalPwaPrompt;
  });
  const [isInstalled, setIsInstalled] = useState<boolean>(
    () => globalAppInstalled || detectIsStandaloneMode()
  );
  const [isIOS] = useState<boolean>(() => detectIsIOS());
  const [isInIframe] = useState<boolean>(() => detectIsInIframe());

  useEffect(() => {
    initGlobalPwaInstallListener();
    const syncState = () => {
      setDeferredPrompt(deferredGlobalPwaPrompt);
      setIsInstalled(globalAppInstalled || detectIsStandaloneMode());
    };
    listeners.add(syncState);
    syncState();
    return () => {
      listeners.delete(syncState);
    };
  }, []);

  const promptInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    return triggerNativePwaInstall();
  };

  const uiMode = getPwaInstallUiMode({
    isInstalled,
    hasDeferredPrompt: Boolean(deferredPrompt),
    isIOS,
  });

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isInIframe,
    uiMode,
    promptInstall,
  };
}
