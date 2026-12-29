/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Safe Browser Storage Wrapper — GEOLATINA
 * Protege todas las lecturas/escrituras de localStorage y sessionStorage contra:
 * - SecurityError en iframes cross-origin (ej. Preview / modo incógnito estricto)
 * - QuotaExceededError
 * - JSON corrupto heredado
 * Provee respaldo en memoria automático cuando el almacenamiento del navegador no está disponible.
 */

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const memoryLocalFallback = new Map<string, string>();
const memorySessionFallback = new Map<string, string>();

function createMemoryStorage(backing: Map<string, string>): StorageLike {
  return {
    getItem(key: string): string | null {
      return backing.has(key) ? backing.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      backing.set(key, String(value));
    },
    removeItem(key: string): void {
      backing.delete(key);
    },
  };
}

const fallbackLocalStorage = createMemoryStorage(memoryLocalFallback);
const fallbackSessionStorage = createMemoryStorage(memorySessionFallback);

/**
 * Obtiene `window.localStorage` de forma 100% segura (nunca lanza SecurityError).
 * Si un `override` explícito es pasado (ej. pruebas unitarias), lo retorna tal cual.
 * Si el entorno bloquea `localStorage`, retorna el respaldo en memoria para que la app opere normalmente.
 */
export function getSafeLocalStorage(override?: StorageLike): StorageLike | undefined {
  if (override) return override;
  if (typeof window === 'undefined') return undefined;
  try {
    const ls = window.localStorage;
    if (!ls) return fallbackLocalStorage;
    return ls;
  } catch {
    return fallbackLocalStorage;
  }
}

/**
 * Obtiene `window.sessionStorage` de forma 100% segura (nunca lanza SecurityError).
 */
export function getSafeSessionStorage(override?: StorageLike): StorageLike | undefined {
  if (override) return override;
  if (typeof window === 'undefined') return undefined;
  try {
    const ss = window.sessionStorage;
    if (!ss) return fallbackSessionStorage;
    return ss;
  } catch {
    return fallbackSessionStorage;
  }
}

export function safeStorageGetItem(key: string, override?: StorageLike): string | null {
  try {
    const target = getSafeLocalStorage(override);
    if (!target) return null;
    return target.getItem(key);
  } catch {
    return fallbackLocalStorage.getItem(key);
  }
}

export function safeStorageSetItem(key: string, value: string, override?: StorageLike): boolean {
  try {
    const target = getSafeLocalStorage(override);
    if (!target) return false;
    target.setItem(key, value);
    return true;
  } catch {
    try {
      fallbackLocalStorage.setItem(key, value);
    } catch {
      // noop
    }
    return false;
  }
}

export function safeStorageRemoveItem(key: string, override?: StorageLike): void {
  try {
    const target = getSafeLocalStorage(override);
    if (!target) return;
    target.removeItem(key);
  } catch {
    // noop
  }
  try {
    fallbackLocalStorage.removeItem(key);
  } catch {
    // noop
  }
}

export function safeSessionGetItem(key: string, override?: StorageLike): string | null {
  try {
    const target = getSafeSessionStorage(override);
    if (!target) return null;
    return target.getItem(key);
  } catch {
    return fallbackSessionStorage.getItem(key);
  }
}

export function safeSessionSetItem(key: string, value: string, override?: StorageLike): boolean {
  try {
    const target = getSafeSessionStorage(override);
    if (!target) return false;
    target.setItem(key, value);
    return true;
  } catch {
    try {
      fallbackSessionStorage.setItem(key, value);
    } catch {
      // noop
    }
    return false;
  }
}

export function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === undefined || parsed === null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

export function isBrowserStorageRestricted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ls = window.localStorage;
    const probe = '__geolatina_storage_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return false;
  } catch {
    return true;
  }
}
