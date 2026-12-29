/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * SafeHttpClient — Cliente HTTP centralizado para GEO LATINA.
 * Características de blindaje:
 * - AbortController con timeout máximo configurable (por defecto 10 000 ms).
 * - Validación estricta de `response.ok` y parsing JSON protegido con try/catch
 *   (maneja respuestas vacías, páginas HTML 404/500 y bloqueos CORS sin excepciones no controladas).
 * - SingleFlightGuard para impedir peticiones solapadas en polling continuo.
 */

export interface SafeFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  credentials?: RequestCredentials;
  fetchImpl?: typeof fetch;
}

export interface SafeFetchResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
  error: string | null;
  code:
    | 'OK'
    | 'HTTP_ERROR'
    | 'TIMEOUT'
    | 'NETWORK_OR_CORS'
    | 'INVALID_JSON'
    | 'ABORTED';
  latencyMs: number;
}

export const DEFAULT_SAFE_FETCH_TIMEOUT_MS = 10_000;

/**
 * Ejecuta un fetch con AbortController (máx. 10s por defecto), valida response.ok
 * y parsea JSON de forma segura sin lanzar nunca una excepción no controlada.
 */
export async function safeFetchJson<T = unknown>(
  url: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult<T>> {
  const startedAt = Date.now();
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.min(options.timeoutMs, DEFAULT_SAFE_FETCH_TIMEOUT_MS)
      : DEFAULT_SAFE_FETCH_TIMEOUT_MS;

  const fetchFn = options.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) {
    return {
      ok: false,
      status: 0,
      data: null,
      rawText: '',
      error: 'API fetch no disponible en este entorno.',
      code: 'NETWORK_OR_CORS',
      latencyMs: 0,
    };
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    try {
      controller.abort();
    } catch {
      // ignore
    }
  };

  if (options.signal) {
    if (options.signal.aborted) {
      return {
        ok: false,
        status: 0,
        data: null,
        rawText: '',
        error: 'Solicitud cancelada.',
        code: 'ABORTED',
        latencyMs: Date.now() - startedAt,
      };
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }, timeoutMs);

  try {
    const response = await fetchFn(url, {
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.headers || {}),
      },
      body: options.body,
      credentials: options.credentials,
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    let rawText = '';
    try {
      rawText = await response.text();
    } catch {
      rawText = '';
    }

    const trimmed = rawText.trim();
    let parsed: T | null = null;
    let jsonParseFailed = false;

    if (trimmed.length > 0) {
      const looksLikeHtml =
        trimmed.startsWith('<!DOCTYPE') ||
        trimmed.startsWith('<html') ||
        trimmed.startsWith('<HTML') ||
        trimmed.startsWith('<?xml');

      if (!looksLikeHtml) {
        try {
          parsed = JSON.parse(trimmed) as T;
        } catch {
          jsonParseFailed = true;
        }
      } else {
        jsonParseFailed = true;
      }
    }

    if (!response.ok) {
      const serverMsg =
        parsed && typeof parsed === 'object'
          ? ((parsed as Record<string, unknown>).message as string | undefined) ||
            ((parsed as Record<string, unknown>).error as string | undefined)
          : undefined;
      return {
        ok: false,
        status: response.status,
        data: parsed,
        rawText,
        error: serverMsg || `Error HTTP ${response.status}`,
        code: 'HTTP_ERROR',
        latencyMs,
      };
    }

    if (jsonParseFailed) {
      return {
        ok: false,
        status: response.status,
        data: null,
        rawText,
        error: 'El servidor devolvió una respuesta no JSON (HTML o formato inválido).',
        code: 'INVALID_JSON',
        latencyMs,
      };
    }

    return {
      ok: true,
      status: response.status,
      data: parsed,
      rawText,
      error: null,
      code: 'OK',
      latencyMs,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startedAt;
    const errName = err instanceof Error ? err.name : '';
    const errMsg = err instanceof Error ? err.message : String(err || '');

    if (timedOut) {
      return {
        ok: false,
        status: 0,
        data: null,
        rawText: '',
        error: `Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s).`,
        code: 'TIMEOUT',
        latencyMs,
      };
    }

    if (errName === 'AbortError' || options.signal?.aborted) {
      return {
        ok: false,
        status: 0,
        data: null,
        rawText: '',
        error: 'Solicitud abortada.',
        code: 'ABORTED',
        latencyMs,
      };
    }

    return {
      ok: false,
      status: 0,
      data: null,
      rawText: '',
      error: errMsg || 'Fallo de red o bloqueo CORS al conectar con el servidor.',
      code: 'NETWORK_OR_CORS',
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      try {
        options.signal.removeEventListener('abort', onExternalAbort);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Guardia anti-solapamiento para consultas periódicas (ej. polling cada 5s a /api/ubicaciones/activas).
 * Si la ejecución anterior sigue en curso, omite el nuevo ciclo limpiamente.
 */
export class SingleFlightGuard {
  private inFlight = false;
  private skippedCount = 0;

  public isRunning(): boolean {
    return this.inFlight;
  }

  public getSkippedCount(): number {
    return this.skippedCount;
  }

  public async run<T>(task: () => Promise<T>): Promise<{ executed: boolean; value?: T }> {
    if (this.inFlight) {
      this.skippedCount += 1;
      return { executed: false };
    }
    this.inFlight = true;
    try {
      const value = await task();
      return { executed: true, value };
    } finally {
      this.inFlight = false;
    }
  }
}
