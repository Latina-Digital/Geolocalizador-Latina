/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * RuntimeErrorLogService — Registro interno de errores globales en tiempo de ejecución.
 * Mantiene un búfer circular de hasta 50 registros (window.onerror, unhandledrejection,
 * ErrorBoundary y fallos HTTP/CORS) consultable desde "Herramientas -> Diagnóstico".
 */

export type RuntimeErrorSource =
  | 'window.onerror'
  | 'unhandledrejection'
  | 'error_boundary'
  | 'api_fetch'
  | 'boot';

export interface RuntimeErrorEntry {
  id: string;
  timestamp: string;
  source: RuntimeErrorSource;
  scope: string;
  message: string;
  detail?: string;
}

export const MAX_RUNTIME_ERROR_LOGS = 50;

type RuntimeErrorListener = (entries: RuntimeErrorEntry[]) => void;

let entries: RuntimeErrorEntry[] = [];
let seq = 0;
const listeners = new Set<RuntimeErrorListener>();

function normalizeText(value: unknown, maxLen: number): string {
  if (value === null || value === undefined) return '';
  let str = '';
  if (typeof value === 'string') {
    str = value;
  } else if (value instanceof Error) {
    str = value.message || value.name || 'Error';
  } else {
    try {
      str = String(value);
    } catch {
      str = 'Objeto no serializable';
    }
  }
  const clean = str.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function notifyListeners(): void {
  const snapshot = entries.slice();
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Never let a diagnostic subscriber crash the app
    }
  });
}

export function recordRuntimeError(input: {
  source: RuntimeErrorSource;
  scope?: string;
  message: unknown;
  detail?: unknown;
  timestamp?: string;
}): RuntimeErrorEntry {
  seq += 1;
  const entry: RuntimeErrorEntry = {
    id: `rerr-${Date.now()}-${seq}`,
    timestamp: input.timestamp || new Date().toISOString(),
    source: input.source,
    scope: normalizeText(input.scope || 'GEO LATINA', 80) || 'GEO LATINA',
    message: normalizeText(input.message, 320) || 'Error sin detalle',
    detail: input.detail !== undefined ? normalizeText(input.detail, 900) || undefined : undefined,
  };

  entries = [entry, ...entries].slice(0, MAX_RUNTIME_ERROR_LOGS);
  notifyListeners();
  return entry;
}

export function getRuntimeErrorLogs(): RuntimeErrorEntry[] {
  return entries.slice();
}

export function clearRuntimeErrorLogs(): void {
  entries = [];
  notifyListeners();
}

export function subscribeRuntimeErrorLogs(listener: RuntimeErrorListener): () => void {
  listeners.add(listener);
  try {
    listener(entries.slice());
  } catch {
    // ignore subscriber error
  }
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Instala oyentes globales seguros para window.onerror y unhandledrejection.
 * Es idempotente (puede invocarse varias veces sin duplicar oyentes).
 */
let globalCaptureInstalled = false;

export function installGlobalRuntimeErrorCapture(): void {
  if (globalCaptureInstalled || typeof window === 'undefined') return;
  globalCaptureInstalled = true;

  try {
    const prevOnError = window.onerror;
    window.onerror = (message, source, lineno, colno, error) => {
      try {
        recordRuntimeError({
          source: 'window.onerror',
          scope: source ? String(source).split('/').pop() || 'window' : 'window',
          message: error?.message || message || 'Error global de JavaScript',
          detail: error?.stack || `${source || 'script'}:${lineno ?? 0}:${colno ?? 0}`,
        });
      } catch {
        // never throw inside global error handler
      }
      if (typeof prevOnError === 'function') {
        try {
          return prevOnError(message, source, lineno, colno, error);
        } catch {
          return false;
        }
      }
      return false;
    };

    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      try {
        const reason = event.reason;
        const msg =
          typeof reason === 'string'
            ? reason
            : reason?.message || String(reason || 'Promesa rechazada sin manejador');
        const detail =
          reason instanceof Error && reason.stack ? reason.stack : undefined;
        recordRuntimeError({
          source: 'unhandledrejection',
          scope: 'Promise',
          message: msg,
          detail,
        });
      } catch {
        // never throw inside rejection handler
      }
    });
  } catch {
    // ignore in restricted environments
  }
}
