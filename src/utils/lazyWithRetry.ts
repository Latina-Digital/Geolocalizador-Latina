import React, { ComponentType, LazyExoticComponent } from 'react';
import { safeSessionGetItem, safeSessionSetItem } from '../services/safeBrowserStorage';

const CHUNK_RELOAD_GUARD_KEY = 'geolatina_chunk_reload_guard_ts';
const CHUNK_RELOAD_COOLDOWN_MS = 15000;

export function isDynamicImportFetchError(err: unknown): boolean {
  const msg =
    typeof err === 'string'
      ? err
      : err && typeof (err as { message?: unknown }).message === 'string'
      ? String((err as { message: string }).message)
      : '';
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk \d+ failed|Outdated Optimize Dep/i.test(
    msg
  );
}

export interface RetryDynamicImportOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  allowOneTimeReload?: boolean;
  onReload?: () => void;
}

/**
 * Ejecuta un import() dinámico con reintentos exponenciales ante fallos transitorios
 * (reinicio de servidor Vite, dep hash desactualizado 504 o micro-corte de red).
 */
export async function importWithRetry<T>(
  importer: () => Promise<T>,
  options: RetryDynamicImportOptions = {}
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 350);
  const allowOneTimeReload = options.allowOneTimeReload ?? true;

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await importer();
    } catch (err) {
      lastError = err;
      const retryable = isDynamicImportFetchError(err);
      if (!retryable || attempt >= maxAttempts) {
        break;
      }
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  // Si tras reintentos el módulo sigue fallando por hash/dep desactualizado en Vite/CDN,
  // realiza una única recarga segura (protegida contra bucles con cooldown de 15s).
  if (
    allowOneTimeReload &&
    isDynamicImportFetchError(lastError) &&
    typeof window !== 'undefined'
  ) {
    const lastReloadRaw = safeSessionGetItem(CHUNK_RELOAD_GUARD_KEY);
    const lastReloadTs = lastReloadRaw ? Number(lastReloadRaw) : 0;
    const now = Date.now();

    if (!Number.isFinite(lastReloadTs) || now - lastReloadTs > CHUNK_RELOAD_COOLDOWN_MS) {
      safeSessionSetItem(CHUNK_RELOAD_GUARD_KEY, String(now));
      if (options.onReload) {
        options.onReload();
      } else {
        window.location.reload();
      }
      // Mantener la promesa pendiente brevemente mientras el navegador recarga para evitar flash de error
      return new Promise<T>(() => {});
    }
  }

  throw lastError;
}

/**
 * Reemplazo resiliente de React.lazy() con reintentos automáticos ante fallos de red/chunk.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  options?: RetryDynamicImportOptions
): LazyExoticComponent<T> {
  return React.lazy(() => importWithRetry(importer, options));
}
