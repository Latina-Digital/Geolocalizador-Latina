/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor exclusivo del Aplicativo de Escritorio Windows (.exe / App de Escritorio)
 * Regla estricta de visibilidad: SOLO habilitado para la sesión real autenticada de `XBRIONES` (Super Admin).
 */

export interface WindowsInstallerValidationResult {
  isConfigured: boolean;
  validUrl: string;
  fileName: string;
  reason?: 'empty' | 'invalid_protocol' | 'invalid_url';
}

/**
 * Guardia estricto de visibilidad para el módulo de Descarga de Escritorio Windows.
 * - Solo retorna `true` si la sesión REAL autenticada pertenece a `XBRIONES` y NO está simulando otro rol
 *   (de modo que ningún otro usuario ni vista previa de otro rol pueda ver esta opción).
 */
export function canAccessWindowsDesktopDownload(
  realSessionUser: { usuario?: string | null } | null | undefined,
  isImpersonating: boolean = false
): boolean {
  if (!realSessionUser || !realSessionUser.usuario) return false;
  if (isImpersonating) return false;
  return realSessionUser.usuario.trim().toUpperCase() === 'XBRIONES';
}

/**
 * Valida estrictamente la URL del instalador corporativo de Windows (.exe / .msix / .msi).
 * Bloquea cualquier esquema peligroso (`javascript:`, `data:`, `blob:`, `file:`).
 */
export function validateWindowsInstallerUrl(
  rawUrl?: string | null
): WindowsInstallerValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { isConfigured: false, validUrl: '', fileName: '', reason: 'empty' };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('file:')
  ) {
    return { isConfigured: false, validUrl: '', fileName: '', reason: 'invalid_protocol' };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { isConfigured: false, validUrl: '', fileName: '', reason: 'invalid_protocol' };
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    const lastSeg = segments[segments.length - 1] || '';
    const hasWinExt = /\.(exe|msix|msi|zip)$/i.test(lastSeg);
    const fileName = hasWinExt ? lastSeg : 'GEOLATINA_Desktop_Setup.exe';

    return {
      isConfigured: true,
      validUrl: parsed.href,
      fileName,
    };
  } catch {
    return { isConfigured: false, validUrl: '', fileName: '', reason: 'invalid_url' };
  }
}

export function sanitizeWindowsInstallerUrlForStorage(rawUrl?: string | null): string {
  const res = validateWindowsInstallerUrl(rawUrl);
  return res.isConfigured ? res.validUrl : '';
}

/**
 * Genera un lanzador Windows seguro (`.bat`) que abre GEO LATINA en ventana de escritorio
 * dedicada sin barra de navegador (`--app=<origin>` en Microsoft Edge o Google Chrome).
 * Sanitiza estrictamente la URL a un origen `http:`/`https:` válido sin metacaracteres de shell.
 */
export function generateWindowsAppLauncherBat(rawAppUrl: string): {
  ok: boolean;
  fileName: string;
  content: string;
  safeOrigin: string;
} {
  let safeOrigin = 'https://geolatina.industriallatina.com';
  try {
    const parsed = new URL((rawAppUrl || '').trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      // Solo conservar origen limpio (esquema + host + puerto) sin caracteres especiales de cmd
      const candidate = parsed.origin;
      if (/^https?:\/\/[a-zA-Z0-9._:-]+$/.test(candidate)) {
        safeOrigin = candidate;
      }
    }
  } catch {
    // mantener fallback seguro
  }

  const lines = [
    '@echo off',
    'title GEO LATINA - Aplicativo de Escritorio (Super Admin)',
    'set "GEOLATINA_URL=' + safeOrigin + '"',
    '',
    'REM 1. Intentar abrir en modo App de Escritorio con Microsoft Edge',
    'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" (',
    '  start "" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%GEOLATINA_URL%" --window-size=1440,900',
    '  exit /b 0',
    ')',
    'if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" (',
    '  start "" "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%GEOLATINA_URL%" --window-size=1440,900',
    '  exit /b 0',
    ')',
    '',
    'REM 2. Intentar abrir en modo App de Escritorio con Google Chrome',
    'if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" (',
    '  start "" "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" --app="%GEOLATINA_URL%" --window-size=1440,900',
    '  exit /b 0',
    ')',
    'if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" (',
    '  start "" "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" --app="%GEOLATINA_URL%" --window-size=1440,900',
    '  exit /b 0',
    ')',
    '',
    'REM 3. Respaldo en navegador predeterminado',
    'start "" "%GEOLATINA_URL%"',
    'exit /b 0',
    '',
  ];

  return {
    ok: true,
    fileName: 'GEO_LATINA_Escritorio_Windows.bat',
    content: lines.join('\r\n'),
    safeOrigin,
  };
}
