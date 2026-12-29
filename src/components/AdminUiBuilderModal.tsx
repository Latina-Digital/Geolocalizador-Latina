/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Personalización de apariencia, marca y estructura de la plataforma.
 */

import React, { useState, useEffect } from 'react';
import {
  GeoLatinaUiConfig,
  CustomRegistrationField,
  DashboardBlockId,
} from '../services/uiConfigEngine';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { IndustrialLatinaLogoWall } from './IndustrialLatinaLogoWall';
import { ModalShell } from './ui/OverlayPrimitives';
import {
  Palette,
  Layout,
  Sparkles,
  RotateCcw,
  Download,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  CheckCircle2,
  Upload,
  SlidersHorizontal,
} from 'lucide-react';

const BLOCK_LABELS: Record<DashboardBlockId, string> = {
  KPIS_RESUMEN: 'Indicadores principales',
  MAPA_Y_OPERACIONES: 'Mapa interactivo y operaciones',
  ALERTAS_RECIENTES: 'Alertas y notificaciones',
  RESUMEN_BITACORA: 'Lista de visitas y bitácora',
};

export const AdminUiBuilderModal: React.FC = () => {
  const {
    user,
    activePermissions,
    isSuperAdminXbriones,
    uiConfig,
    updateUiConfig,
    resetUiConfigToDefaults,
    isUiBuilderOpen,
    closeUiBuilderModal,
    openRolePermissionsDrawer,
  } = useGeoLatinaSystem();

  const [draft, setDraft] = useState<GeoLatinaUiConfig>(uiConfig);
  const [activeTab, setActiveTab] = useState<'marca' | 'estructura'>('marca');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldPlaceholder, setNewFieldPlaceholder] = useState('');

  useEffect(() => {
    if (isUiBuilderOpen) {
      setDraft(uiConfig);
      setStatusBanner(null);
    }
  }, [isUiBuilderOpen, uiConfig]);

  if (!isUiBuilderOpen || !user || !activePermissions.editorPlataforma) {
    return null;
  }

  const handleApplyLive = (e: React.FormEvent) => {
    e.preventDefault();
    updateUiConfig(draft);
    setStatusBanner('Cambios aplicados correctamente.');
    setTimeout(() => setStatusBanner(null), 4000);
  };

  const handleMoveBlock = (blockId: DashboardBlockId, direction: 'UP' | 'DOWN') => {
    const idx = draft.dashboardBlocksOrder.indexOf(blockId);
    if (idx < 0) return;
    const targetIdx = direction === 'UP' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= draft.dashboardBlocksOrder.length) return;

    const updated = [...draft.dashboardBlocksOrder];
    const [removed] = updated.splice(idx, 1);
    updated.splice(targetIdx, 0, removed);
    setDraft({ ...draft, dashboardBlocksOrder: updated });
  };

  const handleAddCustomField = () => {
    const label = newFieldLabel.trim();
    if (!label) return;
    const field: CustomRegistrationField = {
      id: `cf-${Date.now()}`,
      label,
      type: 'text',
      required: false,
      placeholder: newFieldPlaceholder.trim() || `Ingrese ${label}...`,
    };
    setDraft({
      ...draft,
      customFormFields: [...draft.customFormFields, field],
    });
    setNewFieldLabel('');
    setNewFieldPlaceholder('');
  };

  const handleRemoveCustomField = (id: string) => {
    setDraft({
      ...draft,
      customFormFields: draft.customFormFields.filter((f) => f.id !== id),
    });
  };

  const handleLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (ev.target?.result) {
        setDraft((prev) => ({ ...prev, logoUrlOrBase64: String(ev.target?.result) }));
        setStatusBanner('Logo cargado. Haz clic en "Aplicar cambios" para guardarlo.');
        setTimeout(() => setStatusBanner(null), 4000);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleExportTemplateJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `geolatina_plantilla_ui_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setStatusBanner('Plantilla exportada correctamente.');
    setTimeout(() => setStatusBanner(null), 3500);
  };

  const handleRestoreDefaults = () => {
    const restored = resetUiConfigToDefaults();
    setDraft(restored);
    setStatusBanner('Diseño original restaurado.');
    setTimeout(() => setStatusBanner(null), 3500);
  };

  const inputClass =
    'w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500';

  return (
    <ModalShell
      isOpen={isUiBuilderOpen}
      onClose={closeUiBuilderModal}
      title="Personalizar plataforma"
      subtitle="Ajusta colores, logotipo y estructura del tablero"
      maxWidthClass="max-w-3xl"
      icon={<Palette className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
      headerActions={
        isSuperAdminXbriones ? (
          <button
            type="button"
            data-testid="uibuilder-open-role-perms-btn"
            onClick={() => {
              closeUiBuilderModal();
              openRolePermissionsDrawer();
            }}
            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Permisos por perfil</span>
          </button>
        ) : undefined
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportTemplateJson}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar</span>
            </button>

            <button
              type="button"
              onClick={handleRestoreDefaults}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/40 text-slate-600 hover:text-rose-700 dark:text-slate-300 dark:hover:text-rose-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar</span>
            </button>
          </div>

          <button
            type="submit"
            form="ui-builder-form"
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            <span>Aplicar cambios</span>
          </button>
        </div>
      }
    >
      <form id="ui-builder-form" onSubmit={handleApplyLive} className="space-y-5">
        {/* Pestañas */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('marca')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'marca'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Apariencia y marca</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('estructura')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'estructura'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layout className="w-3.5 h-3.5" />
            <span>Estructura y campos</span>
          </button>
        </div>

        {statusBanner && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{statusBanner}</span>
          </div>
        )}

        {/* TAB A: APARIENCIA Y MARCA */}
        {activeTab === 'marca' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="ui-app-title"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Nombre de la aplicación
                </label>
                <input
                  id="ui-app-title"
                  type="text"
                  value={draft.appTitle}
                  onChange={(e) => setDraft({ ...draft, appTitle: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="ui-app-subtitle"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Subtítulo
                </label>
                <input
                  id="ui-app-subtitle"
                  type="text"
                  value={draft.appSubtitle}
                  onChange={(e) => setDraft({ ...draft, appSubtitle: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>

            {/* Logotipo */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label
                    htmlFor="ui-logo-url"
                    className="block text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    Logo corporativo
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Sube una imagen o pega un enlace. Si queda vacío se usa el logo oficial.
                  </p>
                </div>
                {draft.logoUrlOrBase64 && (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, logoUrlOrBase64: '' })}
                    className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    Restaurar logo oficial
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="ui-logo-url"
                  type="text"
                  value={draft.logoUrlOrBase64}
                  onChange={(e) => setDraft({ ...draft, logoUrlOrBase64: e.target.value })}
                  placeholder="https://... o sube una imagen"
                  className={`flex-1 ${inputClass}`}
                />
                <label className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Subir imagen</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="rounded-xl bg-[#1B2A3A] p-4 flex items-center justify-center overflow-hidden">
                <IndustrialLatinaLogoWall customLogoUrlOrBase64={draft.logoUrlOrBase64} compact />
              </div>
            </div>

            {/* Colores */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                Paleta de colores
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {[
                  { key: 'primaryColor', label: 'Color principal' },
                  { key: 'secondaryColor', label: 'Color secundario' },
                  { key: 'accentRedColor', label: 'Color de alerta' },
                  { key: 'pageBgColor', label: 'Fondo general' },
                  { key: 'cardBgColor', label: 'Fondo de tarjetas' },
                  { key: 'textColor', label: 'Texto principal' },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {(draft as any)[item.key]}
                      </div>
                    </div>
                    <input
                      type="color"
                      aria-label={item.label}
                      value={(draft as any)[item.key]}
                      onChange={(e) => setDraft({ ...draft, [item.key]: e.target.value })}
                      className="w-7 h-7 rounded-lg cursor-pointer border border-slate-300 dark:border-slate-600 bg-transparent shrink-0"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Tipografía y bordes */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label
                  htmlFor="ui-font-family"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Tipografía
                </label>
                <select
                  id="ui-font-family"
                  value={draft.fontFamily}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fontFamily: e.target.value as GeoLatinaUiConfig['fontFamily'],
                    })
                  }
                  className={inputClass}
                >
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                  <option value="System Sans">Fuente del sistema</option>
                  <option value="JetBrains Mono">JetBrains Mono</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="ui-font-size"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Tamaño de texto ({draft.baseFontSizePx}px)
                </label>
                <input
                  id="ui-font-size"
                  type="range"
                  min={14}
                  max={18}
                  value={draft.baseFontSizePx}
                  onChange={(e) =>
                    setDraft({ ...draft, baseFontSizePx: Number(e.target.value) || 16 })
                  }
                  className="w-full accent-amber-500 mt-2"
                />
              </div>

              <div>
                <label
                  htmlFor="ui-border-radius"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Estilo de esquinas
                </label>
                <select
                  id="ui-border-radius"
                  value={draft.borderRadiusStyle}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      borderRadiusStyle: e.target.value as GeoLatinaUiConfig['borderRadiusStyle'],
                    })
                  }
                  className={inputClass}
                >
                  <option value="minimal_square">Rectas</option>
                  <option value="modern_rounded">Redondeadas</option>
                  <option value="pill_soft">Suaves</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* TAB B: ESTRUCTURA */}
        {activeTab === 'estructura' && (
          <div className="space-y-5">
            <div>
              <span className="block text-xs font-semibold text-slate-900 dark:text-white mb-2">
                Posición del menú principal
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { id: 'TOP_BAR', label: 'Barra superior' },
                  { id: 'LEFT_SIDEBAR', label: 'Menú izquierdo' },
                  { id: 'RIGHT_SIDEBAR', label: 'Menú derecho' },
                ].map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        navPosition: pos.id as GeoLatinaUiConfig['navPosition'],
                      })
                    }
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      draft.navPosition === pos.id
                        ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-400 text-amber-900 dark:text-amber-300'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Orden de bloques */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                Orden de secciones en el tablero
              </h4>
              <div className="space-y-1.5">
                {draft.dashboardBlocksOrder.map((blockId, idx) => (
                  <div
                    key={blockId}
                    className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3.5 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {idx + 1}. {BLOCK_LABELS[blockId] || blockId}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveBlock(blockId, 'UP')}
                        aria-label={`Subir ${blockId}`}
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-30 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.dashboardBlocksOrder.length - 1}
                        onClick={() => handleMoveBlock(blockId, 'DOWN')}
                        aria-label={`Bajar ${blockId}`}
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-30 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Visibilidad por perfil */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Visible para Ejecutivos de Ventas
                </h4>
                {[
                  { key: 'showMapTab', label: 'Mapa y visitas' },
                  { key: 'showEfficiencyTab', label: 'Tablero de eficiencia' },
                  { key: 'showSosButton', label: 'Botón SOS' },
                  { key: 'showPdfReportButton', label: 'Exportar PDF' },
                ].map((m) => (
                  <label
                    key={m.key}
                    className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300 py-1 cursor-pointer"
                  >
                    <span>{m.label}</span>
                    <input
                      type="checkbox"
                      checked={(draft.roleVisibility.EJECUTIVO_VENTAS as any)[m.key]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          roleVisibility: {
                            ...draft.roleVisibility,
                            EJECUTIVO_VENTAS: {
                              ...draft.roleVisibility.EJECUTIVO_VENTAS,
                              [m.key]: e.target.checked,
                            },
                          },
                        })
                      }
                      className="rounded border-slate-300 dark:border-slate-600 text-amber-500"
                    />
                  </label>
                ))}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Visible para Supervisores
                </h4>
                {[
                  { key: 'showGeofenceBuilder', label: 'Editor de geocercas' },
                  { key: 'showAuditHistoryButton', label: 'Historial y descargas' },
                  { key: 'showGpsFraudBell', label: 'Alertas GPS' },
                  { key: 'showSimulationControls', label: 'Simulación en ruta' },
                ].map((m) => (
                  <label
                    key={m.key}
                    className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300 py-1 cursor-pointer"
                  >
                    <span>{m.label}</span>
                    <input
                      type="checkbox"
                      checked={(draft.roleVisibility.SUPERVISOR as any)[m.key]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          roleVisibility: {
                            ...draft.roleVisibility,
                            SUPERVISOR: {
                              ...draft.roleVisibility.SUPERVISOR,
                              [m.key]: e.target.checked,
                            },
                          },
                        })
                      }
                      className="rounded border-slate-300 dark:border-slate-600 text-amber-500"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Campos personalizados */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                Campos adicionales en formularios de visita
              </h4>

              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                  placeholder="Nombre del campo (ej. Guía de remisión)"
                  className={`flex-1 min-w-[180px] ${inputClass}`}
                />
                <input
                  type="text"
                  value={newFieldPlaceholder}
                  onChange={(e) => setNewFieldPlaceholder(e.target.value)}
                  placeholder="Texto de ayuda..."
                  className={`flex-1 min-w-[150px] ${inputClass}`}
                />
                <button
                  type="button"
                  onClick={handleAddCustomField}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-semibold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar</span>
                </button>
              </div>

              <div className="space-y-1.5">
                {draft.customFormFields.map((field) => (
                  <div
                    key={field.id}
                    className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 px-3 py-2 rounded-xl text-xs"
                  >
                    <div>
                      <span className="font-medium text-slate-900 dark:text-white">
                        {field.label}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 ml-2">
                        ({field.placeholder})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomField(field.id)}
                      className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </form>
    </ModalShell>
  );
};
