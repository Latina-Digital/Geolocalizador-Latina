/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * GlobalErrorBoundary — Protección contra White Screen of Death (WSOD) en GEO LATINA.
 * Captura cualquier excepción de renderizado en React, muestra el mensaje exacto del error,
 * el componente afectado y acciones inmediatas de recuperación ("Recargar vista" y limpieza segura de caché).
 */

import React from 'react';
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';
import { recordRuntimeError } from '../services/runtimeErrorLogService';

interface GlobalErrorBoundaryProps {
  children: React.ReactNode;
  scopeName?: string;
  compact?: boolean;
}

interface GlobalErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string;
}

export function extractAffectedComponentName(componentStack: string): string {
  if (!componentStack) return 'Árbol raíz de la aplicación';
  const lines = componentStack
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    const match = line.match(/^at\s+([A-Za-z0-9_$.]+)/);
    if (match && match[1]) {
      return match[1];
    }
  }
  return lines[0] || 'Componente React';
}

export class GlobalErrorBoundary extends React.Component<
  GlobalErrorBoundaryProps,
  GlobalErrorBoundaryState
> {
  constructor(props: GlobalErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<GlobalErrorBoundaryState> {
    return {
      hasError: true,
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    const stack = errorInfo?.componentStack || '';
    const errMsg = error?.message || String(error || '');
    const affected = extractAffectedComponentName(stack);
    const scopeLabel = this.props.scopeName || affected || 'GEO LATINA';

    try {
      recordRuntimeError({
        source: 'error_boundary',
        scope: scopeLabel,
        message: errMsg || 'Error de renderizado en módulo',
        detail: [error?.stack, stack].filter(Boolean).join('\n'),
      });
    } catch {
      // never fail while logging an error
    }

    const isDynamicChunkError =
      /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Outdated Optimize Dep/i.test(
        errMsg
      );

    if (isDynamicChunkError && typeof window !== 'undefined' && !this.props.compact) {
      try {
        const key = 'geolatina_eb_chunk_reload_ts';
        const lastTs = Number(window.sessionStorage?.getItem(key) || '0');
        const now = Date.now();
        if (!Number.isFinite(lastTs) || now - lastTs > 15000) {
          window.sessionStorage?.setItem(key, String(now));
          window.location.reload();
          return;
        }
      } catch {
        // Ignore sessionStorage restrictions in embedded iframe
      }
    }

    this.setState({
      hasError: true,
      error: error instanceof Error ? error : new Error(String(error)),
      componentStack: stack,
    });
    try {
      console.error('[GEO LATINA ErrorBoundary]', scopeLabel, error, stack);
    } catch {
      // ignore console issues
    }
  }

  handleReloadView = (): void => {
    this.setState({ hasError: false, error: null, componentStack: '' });
    if (typeof window !== 'undefined' && !this.props.compact) {
      window.location.reload();
    }
  };

  handleResetCacheAndReload = (): void => {
    try {
      if (typeof window !== 'undefined') {
        const keysToReset = [
          'geo_latina_agents',
          'geo_latina_alerts',
          'geo_latina_geofences',
          'geo_latina_user',
          'geolatina_gps_fraud_alerts',
          'geolatina_audit_logs',
          'geolatina_audit_logs_v1',
          'geolatina_erp_portfolio_v2',
          'geolatina_erp_collections_v1',
          'geolatina_erp_commitments_v1',
          'geolatina_ui_config',
          'geolatina_role_permissions_v1',
          'geolatina_managed_users_v1',
          'geolatina_production_zero_boot_v1',
        ];
        try {
          const ls = window.localStorage;
          keysToReset.forEach((k) => {
            try {
              ls.removeItem(k);
            } catch {
              // ignore per-key errors
            }
          });
        } catch {
          // ignore iframe SecurityError
        }
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker
            .getRegistrations()
            .then((regs) => Promise.all(regs.map((r) => r.unregister())))
            .catch(() => {});
        }
      }
    } catch {
      // ignore storage errors
    }
    this.setState({ hasError: false, error: null, componentStack: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const errorMessage = this.state.error?.message || 'Error inesperado durante el renderizado.';
    const affectedComponent = extractAffectedComponentName(this.state.componentStack);
    const scopeLabel = this.props.scopeName || 'GEO LATINA';

    if (this.props.compact) {
      return (
        <div
          role="alert"
          data-testid="compact-error-boundary"
          className="w-full h-full min-h-[240px] rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-slate-900 p-6 flex flex-col items-center justify-center text-center gap-3"
        >
          <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Incidencia controlada en {scopeLabel}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
              {errorMessage}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Componente afectado: {affectedComponent}
            </p>
          </div>
          <button
            type="button"
            data-testid="error-boundary-retry-btn"
            onClick={this.handleReloadView}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reintentar</span>
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        data-testid="global-error-boundary"
        className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 sm:p-6 font-sans"
      >
        <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 bg-rose-50/70 dark:bg-rose-950/30 flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-900/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                Error de renderizado capturado — {scopeLabel}
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                El escudo de estabilidad impidió una pantalla en blanco. Puedes recargar la vista o limpiar caché local corrupta.
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/40 dark:bg-rose-950/20 p-4 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                Mensaje exacto del error
              </div>
              <p className="text-sm font-mono font-semibold text-slate-900 dark:text-white break-words">
                {errorMessage}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Componente afectado
              </div>
              <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200">
                {affectedComponent}
              </div>
              {this.state.componentStack && (
                <pre className="mt-2 text-[11px] font-mono text-slate-600 dark:text-slate-400 whitespace-pre-wrap max-h-40 overflow-y-auto leading-relaxed">
                  {this.state.componentStack.trim()}
                </pre>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={this.handleResetCacheAndReload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Restablecer caché local y recargar</span>
              </button>
              <button
                type="button"
                onClick={this.handleReloadView}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Recargar vista</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
