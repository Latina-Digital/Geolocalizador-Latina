/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panel Completo de Configuración del Sistema e Interfaz API (Para el Equipo de Sistemas)
 * Organizado en 4 pestañas:
 * A) Interconexión API LatinaSoft (LatinaWebApi)
 * B) Seguridad, Cabeceras y Red
 * C) Mapeo de Respuesta JSON (Adaptador Flexible para Sistemas)
 * D) Herramientas de Diagnóstico y Respaldo de Configuración
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  LatinaSysConfig,
  PingDiagnosticResult,
  adaptLatinaApiResponse,
  GOOGLE_MAPS_DEFAULT_LIBRARIES,
  buildGoogleMapsScriptUrl,
  saveGoogleMapsApiKeyToSysConfig,
  canUserAccessTicConfig,
  downloadAndroidCapacitorPackage,
  buildAndroidCapacitorConfigBundle,
} from '../services/latinaApiEngine';
import {
  GmpPlatformHealthSummary,
  runGoogleMapsPlatformHealthCheck,
} from '../utils/googleMapsRouting';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import {
  Settings,
  Server,
  Shield,
  FileJson,
  Activity,
  X,
  Save,
  RotateCcw,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Wifi,
  Lock,
  Eye,
  EyeOff,
  Sliders,
  Terminal,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { ModalShell } from './ui/OverlayPrimitives';
import { validateWindowsInstallerUrl } from '../services/windowsDesktopInstallerEngine';
import {
  RuntimeErrorEntry,
  clearRuntimeErrorLogs,
  getRuntimeErrorLogs,
  subscribeRuntimeErrorLogs,
} from '../services/runtimeErrorLogService';

type ConfigTabId = 'interconexion' | 'seguridad' | 'mapeo' | 'diagnostico' | 'apk_movil';

export const SystemConfigModal: React.FC = () => {
  const {
    user,
    isSuperAdminXbriones,
    config,
    isSysConfigOpen,
    sysConfigInitialTab,
    closeSysConfigModal,
    updateSysConfig,
    resetSysConfigToDefaults,
    runServerPing,
    lastPingResult,
    telemetryLogs,
    clearTelemetryLogs,
    liveLocationsSummary,
    refreshLiveLocationsNow,
  } = useGeoLatinaSystem();

  const [activeTab, setActiveTab] = useState<ConfigTabId>(
    sysConfigInitialTab === 'apk_movil' ? 'apk_movil' : 'diagnostico'
  );
  const [draft, setDraft] = useState<LatinaSysConfig>(config);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showGoogleMapsKey, setShowGoogleMapsKey] = useState(true);
  const [showTechPass, setShowTechPass] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [gmapsScriptStatus, setGmapsScriptStatus] = useState<{
    loading: boolean;
    loaded: boolean;
    scriptUrl: string;
    error?: string;
  }>(() => ({
    loading: false,
    loaded: typeof window !== 'undefined' && Boolean((window as any).google?.maps),
    scriptUrl: buildGoogleMapsScriptUrl(config.googleMapsApiKey || '', GOOGLE_MAPS_DEFAULT_LIBRARIES),
  }));

  // Diagnostic ping state
  const [isPinging, setIsPinging] = useState(false);
  const [pingResult, setPingResult] = useState<PingDiagnosticResult | null>(lastPingResult);

  // Google Maps Platform 4-API Health Diagnostic state
  const [isCheckingGmpApis, setIsCheckingGmpApis] = useState(false);
  const [gmpHealth, setGmpHealth] = useState<GmpPlatformHealthSummary | null>(null);
  const [runtimeErrors, setRuntimeErrors] = useState<RuntimeErrorEntry[]>(() =>
    getRuntimeErrorLogs()
  );

  useEffect(() => {
    return subscribeRuntimeErrorLogs((entries) => {
      setRuntimeErrors(entries);
    });
  }, []);

  const handleCheckGmpApis = async (overrideKey?: string) => {
    setIsCheckingGmpApis(true);
    try {
      const summary = await runGoogleMapsPlatformHealthCheck(
        overrideKey !== undefined ? overrideKey : draft.googleMapsApiKey
      );
      setGmpHealth(summary);
      setGmapsScriptStatus((prev) => ({
        ...prev,
        loading: false,
        loaded: summary.mapsJs.ok,
        error: summary.mapsJs.ok ? undefined : summary.mapsJs.message,
      }));
    } finally {
      setIsCheckingGmpApis(false);
    }
  };

  // JSON Mapping live preview tester state
  const [sampleJsonInput, setSampleJsonInput] = useState<string>(() =>
    JSON.stringify(
      {
        estado: true,
        CodUsuario: 'USR-045',
        NombreUsuario: 'Usuario Corporativo SYSPRO',
        Perfil: 'ADMINISTRADOR',
        ListaPermisos: ['GEOLATINA_TOTAL_CONTROL', 'ADM_CONFIG_SISTEMA', 'ADM_GEOCERCAS_WRITE'],
        TokenSesion: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.LatinaSoftIIS',
        NombreSucursal: 'Matriz Guayaquil - Parque Industrial Latina',
      },
      null,
      2
    )
  );
  const [mappingPreviewResult, setMappingPreviewResult] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Función interna en SystemConfigModal para almacenar 'googleMapsApiKey' en 'geolatina_sys_config'
  // y cargar dinámicamente el script de Google Maps usando 'https://maps.googleapis.com/maps/api/js?key=' + apiKey con las librerías 'geometry,places,marker'
  const storeKeyAndLoadGoogleMapsScript = async (rawApiKey: string) => {
    const apiKey = (rawApiKey || '').trim();
    const cleanOfficialApkUrl = (draft.officialApkUrl || '').trim();
    const updatedConfig: LatinaSysConfig = {
      ...draft,
      officialApkUrl: cleanOfficialApkUrl,
      apkDownloadUrl: cleanOfficialApkUrl,
      googleMapsApiKey: apiKey,
      lastUpdated: new Date().toISOString(),
    };

    try {
      const existingRaw = localStorage.getItem('geolatina_sys_config');
      const existingParsed = existingRaw ? JSON.parse(existingRaw) : {};
      const payloadToStore = {
        ...existingParsed,
        ...updatedConfig,
        officialApkUrl: cleanOfficialApkUrl,
        apkDownloadUrl: cleanOfficialApkUrl,
        googleMapsApiKey: apiKey,
      };
      localStorage.setItem('geolatina_sys_config', JSON.stringify(payloadToStore));
    } catch {
      // Fallback via engine helper
    }

    saveGoogleMapsApiKeyToSysConfig(apiKey);
    setDraft(updatedConfig);
    updateSysConfig(updatedConfig);

    const scriptSrc =
      'https://maps.googleapis.com/maps/api/js?key=' + apiKey + '&libraries=geometry,places,marker,routes';

    if (!apiKey) {
      setGmapsScriptStatus({
        loading: false,
        loaded: false,
        scriptUrl: scriptSrc,
        error: 'Ingrese una Google Maps API Key válida.',
      });
      return { loaded: false, scriptUrl: scriptSrc };
    }

    const isLoaded = typeof window !== 'undefined' && Boolean((window as any).google?.maps);
    setGmapsScriptStatus({
      loading: false,
      loaded: isLoaded,
      scriptUrl: scriptSrc,
    });
    handleCheckGmpApis(apiKey);
    return {
      loaded: isLoaded,
      scriptUrl: scriptSrc,
      error: isLoaded ? undefined : 'Verificando carga de Maps JavaScript API...',
    };
  };

  useEffect(() => {
    if (isSysConfigOpen) {
      setDraft(config);
      setPingResult(lastPingResult);
      setSaveBanner(null);
      setActiveTab(sysConfigInitialTab === 'apk_movil' ? 'apk_movil' : 'diagnostico');
      // Ejecutar diagnóstico de las 4 APIs de Google Maps Platform al abrir el modal
      runGoogleMapsPlatformHealthCheck(config.googleMapsApiKey).then((summary) => {
        setGmpHealth(summary);
        setGmapsScriptStatus((prev) => ({
          ...prev,
          loading: false,
          loaded: summary.mapsJs.ok,
          error: summary.mapsJs.ok ? undefined : summary.mapsJs.message,
        }));
      });
    }
  }, [isSysConfigOpen, config, lastPingResult, sysConfigInitialTab]);

  if (!isSysConfigOpen) return null;

  const handleSaveAndLoadGoogleMapsScript = async (customKey?: string) => {
    const cleanKey = (customKey !== undefined ? customKey : draft.googleMapsApiKey || '').trim();
    const result = await storeKeyAndLoadGoogleMapsScript(cleanKey);

    setSaveBanner(
      result.loaded
        ? 'googleMapsApiKey almacenada en geolatina_sys_config y script de Google Maps (geometry,places,marker) cargado dinámicamente.'
        : `googleMapsApiKey almacenada en geolatina_sys_config. ${result.error || ''}`
    );
    setTimeout(() => setSaveBanner(null), 4500);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = (draft.googleMapsApiKey || '').trim();
    await storeKeyAndLoadGoogleMapsScript(cleanKey);

    setSaveBanner(
      'Configuración y googleMapsApiKey guardadas en localStorage (geolatina_sys_config) y script de Google Maps sincronizado.'
    );
    setTimeout(() => setSaveBanner(null), 4000);
  };

  const handlePingNow = async () => {
    setIsPinging(true);
    try {
      const res = await runServerPing(draft);
      setPingResult(res);
    } finally {
      setIsPinging(false);
    }
  };

  const handleExportJson = () => {
    const dataStr = JSON.stringify(draft, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `geolatina_sys_config_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setSaveBanner('Archivo de respaldo .JSON exportado correctamente.');
    setTimeout(() => setSaveBanner(null), 3500);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(String(event.target?.result || '{}'));
        if (parsed && typeof parsed === 'object' && parsed.baseUrl) {
          const merged: LatinaSysConfig = {
            ...draft,
            ...parsed,
            jsonMapping: {
              ...draft.jsonMapping,
              ...(parsed.jsonMapping || {}),
            },
          };
          setDraft(merged);
          updateSysConfig(merged);
          setSaveBanner('Configuración importada desde archivo .JSON y aplicada exitosamente.');
        } else {
          setSaveBanner('Error: El archivo JSON no contiene una estructura válida de geolatina_sys_config.');
        }
      } catch {
        setSaveBanner('Error al leer el archivo .JSON. Verifique que tenga formato JSON válido.');
      }
      setTimeout(() => setSaveBanner(null), 4500);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRestoreDefaults = () => {
    const restored = resetSysConfigToDefaults();
    setDraft(restored);
    setSaveBanner('Valores por defecto de fábrica restaurados en geolatina_sys_config.');
    setTimeout(() => setSaveBanner(null), 4000);
  };

  const handleTestJsonAdapter = () => {
    try {
      const raw = JSON.parse(sampleJsonInput);
      const adapted = adaptLatinaApiResponse(raw, draft, 'usuario.prueba', draft.defaultSucursal);
      if (adapted) {
        setMappingPreviewResult(JSON.stringify(adapted, null, 2));
      } else {
        setMappingPreviewResult(
          '⚠️ El adaptador devolvió NULL: Verifique que el campo de éxito (' +
            draft.jsonMapping.successField +
            ') tenga valor true / 1 / "ok" en el JSON.'
        );
      }
    } catch (err: any) {
      setMappingPreviewResult(`❌ Error de sintaxis JSON: ${err?.message || 'JSON inválido'}`);
    }
  };

  return (
    <ModalShell
      isOpen={isSysConfigOpen}
      onClose={closeSysConfigModal}
      title="Configuración de conexiones y sistemas"
      subtitle={`Área TIC · Operador: ${user?.usuario || 'Admin'} (${user?.rol || 'TIC'})`}
      icon={<Settings className="w-5 h-5 text-amber-500" />}
      maxWidthClass="max-w-4xl"
      bodyClassName="flex-1 overflow-y-auto geo-touch-scroll-y overflow-x-hidden px-3.5 sm:px-6 pb-5 pt-0 bg-slate-900 text-slate-100"
      footer={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Última actualización: {new Date(draft.lastUpdated).toLocaleString()}
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={closeSysConfigModal}
              className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="submit"
              form="geolatina-sys-config-form"
              className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg text-sm font-semibold bg-[#D32F2F] hover:bg-red-700 text-white shadow-sm flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Guardar cambios</span>
            </button>
          </div>
        </div>
      }
    >
      {/* 2 Navigation Tabs (API configuration is preconfigured on server and hidden from UI) */}
      <div className="sticky top-0 z-10 -mx-3.5 sm:-mx-6 mb-5 bg-slate-950 px-3.5 sm:px-6 border-b border-slate-800 flex overflow-x-auto geo-touch-scroll sm:grid sm:grid-cols-2 gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('diagnostico')}
          className={`shrink-0 min-h-[44px] sm:min-h-0 px-3 py-3 text-xs font-semibold border-b-2 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
            activeTab === 'diagnostico'
              ? 'border-amber-500 text-amber-400 bg-slate-900/60'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Activity className="w-3.5 h-3.5 shrink-0" />
          <span>Diagnóstico</span>
        </button>

        <button
          type="button"
          data-testid="sysconfig-tab-apk"
          onClick={() => setActiveTab('apk_movil')}
          className={`shrink-0 min-h-[44px] sm:min-h-0 px-3 py-3 text-xs font-semibold border-b-2 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
            activeTab === 'apk_movil'
              ? 'border-emerald-400 text-emerald-300 bg-emerald-950/30'
              : 'border-transparent text-emerald-400/80 hover:text-emerald-300'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>App Android</span>
        </button>
      </div>

      {/* Save confirmation banner */}
      {saveBanner && (
        <div className="mb-4 rounded-xl bg-emerald-950/80 border border-emerald-700/60 px-4 py-2.5 flex items-center gap-2 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{saveBanner}</span>
        </div>
      )}

      {/* Form Body */}
      <form id="geolatina-sys-config-form" onSubmit={handleSave} className="space-y-6">
        {/* TAB A: INTERCONEXIÓN API LATINASOFT */}
        {activeTab === 'interconexion' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-700/70">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    A. Interconexión con Servidor IIS (`LatinaWebApi`)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Defina la URL base del servidor IIS corporativo y los endpoints de procedimientos almacenados / controladores.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  Llave: geolatina_sys_config
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label htmlFor="cfg-base-url" className="block text-xs font-semibold text-slate-200 mb-1.5">
                    URL Base del Servidor API (IIS LatinaWebApi)
                  </label>
                  <input
                    id="cfg-base-url"
                    type="text"
                    value={draft.baseUrl}
                    onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                    placeholder="https://servidor-iis.industriallatina.com/LatinaWebApi"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-amber-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Ejemplo: https://servidor-iis.industriallatina.com/LatinaWebApi o http://192.168.10.15/LatinaWebApi
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="cfg-auth-endpoint" className="text-xs font-semibold text-slate-200">
                        Endpoint de Autenticación de Usuarios
                      </label>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, authEndpoint: '/api/Seguridad/spConsultaUsuario' })}
                          className="text-amber-400 hover:underline"
                        >
                          spConsultaUsuario
                        </button>
                        <span className="text-slate-600">·</span>
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, authEndpoint: '/api/Usuarios/Login' })}
                          className="text-amber-400 hover:underline"
                        >
                          /api/Usuarios/Login
                        </button>
                      </div>
                    </div>
                    <input
                      id="cfg-auth-endpoint"
                      type="text"
                      value={draft.authEndpoint}
                      onChange={(e) => setDraft({ ...draft, authEndpoint: e.target.value })}
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="cfg-perm-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Endpoint de Permisos y Roles (`AdmUser` / `AdmRelacionPermisoUsuario`)
                    </label>
                    <input
                      id="cfg-perm-endpoint"
                      type="text"
                      value={draft.permissionsEndpoint}
                      onChange={(e) => setDraft({ ...draft, permissionsEndpoint: e.target.value })}
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="cfg-sync-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Endpoint de Sincronización de Datos / Parámetros GEOLATINA
                    </label>
                    <input
                      id="cfg-sync-endpoint"
                      type="text"
                      value={draft.syncEndpoint}
                      onChange={(e) => setDraft({ ...draft, syncEndpoint: e.target.value })}
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="cfg-default-sucursal" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Sucursal / Planta Operativa por Defecto
                    </label>
                    <input
                      id="cfg-default-sucursal"
                      type="text"
                      value={draft.defaultSucursal}
                      onChange={(e) => setDraft({ ...draft, defaultSucursal: e.target.value })}
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="cfg-audit-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Endpoint de Bitácora Diaria (`GeoAuditLogger`)
                    </label>
                    <input
                      id="cfg-audit-endpoint"
                      type="text"
                      value={draft.auditLogEndpoint || '/api/GeoLatina/BitacoraDiaria'}
                      onChange={(e) => setDraft({ ...draft, auditLogEndpoint: e.target.value })}
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="cfg-gps-alerts-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Endpoint de Alertas Anti-Fraude GPS (`GeoIntegrityGuard`)
                    </label>
                    <input
                      id="cfg-gps-alerts-endpoint"
                      type="text"
                      value={draft.gpsAlertsEndpoint || '/api/GeoLatina/AlertasFraudeGps'}
                      onChange={(e) => setDraft({ ...draft, gpsAlertsEndpoint: e.target.value })}
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Sección Directorio SYSPRO & Telemetría GPS en Tiempo Real */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-700/80">
                  <div>
                    <label htmlFor="cfg-syspro-users-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Endpoint Directorio Usuarios SYSPRO
                    </label>
                    <input
                      id="cfg-syspro-users-endpoint"
                      type="text"
                      value={draft.sysproUsersEndpoint || '/api/syspro/users'}
                      onChange={(e) => setDraft({ ...draft, sysproUsersEndpoint: e.target.value })}
                      placeholder="/api/syspro/users"
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="cfg-telemetry-sync-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Endpoint Telemetría GPS Tiempo Real
                    </label>
                    <input
                      id="cfg-telemetry-sync-endpoint"
                      type="text"
                      value={draft.ubicacionesSyncEndpoint || '/api/syspro/geolatina/ubicaciones/sync'}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          ubicacionesSyncEndpoint: e.target.value,
                          telemetrySyncEndpoint: e.target.value,
                        })
                      }
                      placeholder="/api/syspro/geolatina/ubicaciones/sync"
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="cfg-telemetry-poll" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Frecuencia GPS en Mapa (segundos)
                    </label>
                    <input
                      id="cfg-telemetry-poll"
                      type="number"
                      min={3}
                      max={60}
                      value={draft.telemetryPollIntervalSec ?? 5}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          telemetryPollIntervalSec: Math.max(3, Math.min(60, Number(e.target.value) || 5)),
                        })
                      }
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {/* Endpoints Persistencia Real de Recorridos GPS y Visitas (LatinaWebApi POST + apiKey + X-API-KEY) */}
                <div
                  data-testid="sysconfig-persistence-endpoints"
                  className="pt-3 border-t border-slate-700/80 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wide">
                      Persistencia Real LatinaWebApi (Recorridos GPS y Visitas · POST + apiKey + X-API-KEY)
                    </h4>
                    <span className="text-[11px] font-mono text-slate-400">
                      5 rutas configurables
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="cfg-ubicaciones-sync" className="block text-xs font-semibold text-slate-200 mb-1">
                        Guardar punto de recorrido (Sync GPS)
                      </label>
                      <input
                        id="cfg-ubicaciones-sync"
                        type="text"
                        value={draft.ubicacionesSyncEndpoint || '/api/syspro/geolatina/ubicaciones/sync'}
                        onChange={(e) => setDraft({ ...draft, ubicacionesSyncEndpoint: e.target.value })}
                        placeholder="/api/syspro/geolatina/ubicaciones/sync"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label htmlFor="cfg-ubicaciones-activas" className="block text-xs font-semibold text-slate-200 mb-1">
                        Consultar activos en vivo
                      </label>
                      <input
                        id="cfg-ubicaciones-activas"
                        type="text"
                        value={draft.ubicacionesActivasEndpoint || '/api/syspro/geolatina/ubicaciones/activas'}
                        onChange={(e) => setDraft({ ...draft, ubicacionesActivasEndpoint: e.target.value })}
                        placeholder="/api/syspro/geolatina/ubicaciones/activas"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label htmlFor="cfg-ubicaciones-historial" className="block text-xs font-semibold text-slate-200 mb-1">
                        Consultar recorrido histórico del día
                      </label>
                      <input
                        id="cfg-ubicaciones-historial"
                        type="text"
                        value={draft.ubicacionesHistorialEndpoint || '/api/syspro/geolatina/ubicaciones/historial'}
                        onChange={(e) => setDraft({ ...draft, ubicacionesHistorialEndpoint: e.target.value })}
                        placeholder="/api/syspro/geolatina/ubicaciones/historial"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label htmlFor="cfg-visitas-registrar" className="block text-xs font-semibold text-slate-200 mb-1">
                        Registrar visita en cliente
                      </label>
                      <input
                        id="cfg-visitas-registrar"
                        type="text"
                        value={draft.visitasRegistrarEndpoint || '/api/syspro/geolatina/visitas/registrar'}
                        onChange={(e) => setDraft({ ...draft, visitasRegistrarEndpoint: e.target.value })}
                        placeholder="/api/syspro/geolatina/visitas/registrar"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label htmlFor="cfg-visitas-consultar" className="block text-xs font-semibold text-slate-200 mb-1">
                        Consultar visitas registradas
                      </label>
                      <input
                        id="cfg-visitas-consultar"
                        type="text"
                        value={draft.visitasConsultarEndpoint || '/api/syspro/geolatina/visitas/consultar'}
                        onChange={(e) => setDraft({ ...draft, visitasConsultarEndpoint: e.target.value })}
                        placeholder="/api/syspro/geolatina/visitas/consultar"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>


                {/* Sección ERP/CRM e Inteligencia de Negocios (SQL Server / LatinaWebApi) */}
                <div className="pt-3 border-t border-slate-700/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                      Endpoints de Inteligencia Comercial ERP/CRM y Cobranzas (SQL Server)
                    </h4>
                    <span className="text-[10px] font-mono text-emerald-400">Latina & Induless BI</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="cfg-portfolio-cascade-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                        Endpoint de Cartera y Cascada Jerárquica
                      </label>
                      <input
                        id="cfg-portfolio-cascade-endpoint"
                        type="text"
                        value={draft.portfolioCascadeEndpoint || '/api/Clientes/CarteraEjecutivo'}
                        onChange={(e) => setDraft({ ...draft, portfolioCascadeEndpoint: e.target.value })}
                        placeholder="/api/Clientes/CarteraEjecutivo"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                      />
                    </div>

                    <div>
                      <label htmlFor="cfg-sales-12m-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                        Endpoint de Historial de Ventas 12 Meses
                      </label>
                      <input
                        id="cfg-sales-12m-endpoint"
                        type="text"
                        value={draft.salesHistory12MEndpoint || '/api/Ventas/Historial12Meses'}
                        onChange={(e) => setDraft({ ...draft, salesHistory12MEndpoint: e.target.value })}
                        placeholder="/api/Ventas/Historial12Meses"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                      />
                    </div>

                    <div>
                      <label htmlFor="cfg-opportunities-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                        Endpoint de Catálogo y Oportunidades Latina/Induless
                      </label>
                      <input
                        id="cfg-opportunities-endpoint"
                        type="text"
                        value={draft.productOpportunitiesEndpoint || '/api/Productos/PotencialCliente'}
                        onChange={(e) => setDraft({ ...draft, productOpportunitiesEndpoint: e.target.value })}
                        placeholder="/api/Productos/PotencialCliente"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                      />
                    </div>

                    <div>
                      <label htmlFor="cfg-collections-endpoint" className="block text-xs font-semibold text-slate-200 mb-1.5">
                        Endpoint de Facturas por Vencer y Seguimiento de Cobros
                      </label>
                      <input
                        id="cfg-collections-endpoint"
                        type="text"
                        value={draft.invoicesCollectionsEndpoint || '/api/Cobranzas/FacturasPendientes'}
                        onChange={(e) => setDraft({ ...draft, invoicesCollectionsEndpoint: e.target.value })}
                        placeholder="/api/Cobranzas/FacturasPendientes"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Sección WhatsApp Business / Cloud API para Envío Automático de Recibos PDF */}
                <div className="pt-3 border-t border-slate-700/80 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-[#25D366] uppercase tracking-wider">
                        WhatsApp Business / Cloud API — Envío Automático de Recibos PDF
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Cuando esté habilitado, `enviarPorWhatsAppCloudAPI` enviará el PDF adjunto directo sin abrir WhatsApp Web.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-200 font-semibold cursor-pointer">
                      <input
                        id="cfg-whatsapp-cloud-enabled"
                        data-testid="cfg-whatsapp-cloud-enabled"
                        type="checkbox"
                        checked={Boolean(draft.whatsappCloudApiEnabled)}
                        onChange={(e) =>
                          setDraft({ ...draft, whatsappCloudApiEnabled: e.target.checked })
                        }
                        className="w-4 h-4 rounded accent-[#25D366]"
                      />
                      <span>Activar envío automático vía API</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label
                        htmlFor="cfg-whatsapp-provider"
                        className="block text-xs font-semibold text-slate-200 mb-1.5"
                      >
                        Proveedor / Pasarela
                      </label>
                      <select
                        id="cfg-whatsapp-provider"
                        value={draft.whatsappCloudApiProvider || 'LATINA_WEB_API'}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            whatsappCloudApiProvider: e.target.value as
                              | 'LATINA_WEB_API'
                              | 'META_CLOUD_API',
                          })
                        }
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#25D366]"
                      >
                        <option value="LATINA_WEB_API">Proxy IIS LatinaWebApi (Recomendado)</option>
                        <option value="META_CLOUD_API">Meta WhatsApp Business Cloud API</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="cfg-whatsapp-endpoint"
                        className="block text-xs font-semibold text-slate-200 mb-1.5"
                      >
                        Endpoint de Envío de Recibo PDF
                      </label>
                      <input
                        id="cfg-whatsapp-endpoint"
                        data-testid="cfg-whatsapp-endpoint"
                        type="text"
                        value={draft.whatsappCloudApiEndpoint || '/api/WhatsApp/EnviarReciboPdf'}
                        onChange={(e) =>
                          setDraft({ ...draft, whatsappCloudApiEndpoint: e.target.value })
                        }
                        placeholder="/api/WhatsApp/EnviarReciboPdf"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#25D366]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="cfg-whatsapp-phone-id"
                        className="block text-xs font-semibold text-slate-200 mb-1.5"
                      >
                        Phone Number ID / Remitente (opcional)
                      </label>
                      <input
                        id="cfg-whatsapp-phone-id"
                        type="text"
                        value={draft.whatsappCloudApiPhoneNumberId || ''}
                        onChange={(e) =>
                          setDraft({ ...draft, whatsappCloudApiPhoneNumberId: e.target.value })
                        }
                        placeholder="Ej: 109482716253411"
                        className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#25D366]"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <label htmlFor="cfg-http-method" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Método HTTP para Login
                    </label>
                    <select
                      id="cfg-http-method"
                      value={draft.httpMethod}
                      onChange={(e) => setDraft({ ...draft, httpMethod: e.target.value as 'POST' | 'GET' })}
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    >
                      <option value="POST">POST (Recomendado para credenciales en Body)</option>
                      <option value="GET">GET (Consulta por parámetros QueryString)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="cfg-payload-format" className="block text-xs font-semibold text-slate-200 mb-1.5">
                      Formato de Envío de Datos
                    </label>
                    <select
                      id="cfg-payload-format"
                      value={draft.payloadFormat}
                      onChange={(e) =>
                        setDraft({ ...draft, payloadFormat: e.target.value as 'JSON' | 'FORM_URLENCODED' })
                      }
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    >
                      <option value="JSON">JSON (application/json)</option>
                      <option value="FORM_URLENCODED">Form URL-Encoded (application/x-www-form-urlencoded)</option>
                    </select>
                  </div>
                </div>

                {/* Google Maps API Key (Producción) & Cargador Dinámico de Script */}
                <div className="mt-2 pt-4 border-t border-slate-700/80 bg-[#0F172A]/90 p-4 rounded-xl border border-amber-500/40 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="cfg-gmaps-key" className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <span>🗺️ Google Maps API Key (Producción)</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-700/60">
                        geolatina_sys_config.googleMapsApiKey
                      </span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          gmapsScriptStatus.loaded
                            ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                            : gmapsScriptStatus.loading
                            ? 'bg-amber-950/80 border-amber-500/60 text-amber-300'
                            : 'bg-slate-900 border-slate-700 text-slate-400'
                        }`}
                      >
                        {gmapsScriptStatus.loading
                          ? '⏳ Cargando SDK...'
                          : gmapsScriptStatus.loaded
                          ? '✓ SDK Activo (geometry,places,marker)'
                          : 'SDK Pendiente'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <input
                        id="cfg-gmaps-key"
                        type={showGoogleMapsKey ? 'text' : 'password'}
                        value={draft.googleMapsApiKey || ''}
                        onChange={(e) => setDraft({ ...draft, googleMapsApiKey: e.target.value })}
                        placeholder="AIzaSy... (Google Maps Platform JavaScript API Key)"
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-3.5 pr-9 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGoogleMapsKey(!showGoogleMapsKey)}
                        aria-label={showGoogleMapsKey ? 'Ocultar Google Maps API Key' : 'Mostrar Google Maps API Key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                      >
                        {showGoogleMapsKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSaveAndLoadGoogleMapsScript(draft.googleMapsApiKey)}
                      className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap transition-colors shadow cursor-pointer"
                    >
                      Guardar y Cargar Script JS
                    </button>
                  </div>

                  <div className="bg-slate-950/90 border border-slate-800 rounded-lg px-3 py-1.5 font-mono text-[10px] text-slate-300 break-all">
                    <span className="text-slate-500">Script dinámico: </span>
                    <span className="text-amber-300">
                      {'https://maps.googleapis.com/maps/api/js?key=' +
                        (draft.googleMapsApiKey ? draft.googleMapsApiKey.trim() : 'TU_API_KEY') +
                        '&libraries=geometry,places,marker'}
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    Almacena <code className="text-amber-300">googleMapsApiKey</code> en{' '}
                    <code className="text-amber-300">geolatina_sys_config</code> y sincroniza{' '}
                    <code className="text-emerald-300">GOOGLE_MAPS_PLATFORM_KEY</code> (región EC, idioma es).
                  </p>

                  {/* Indicador de Estado en Vivo de las 4 APIs de Google Maps Platform */}
                  <div
                    data-testid="gmp-api-health-widget"
                    className="mt-3 pt-3 border-t border-slate-800 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h5 className="text-xs font-bold text-white">
                          Diagnóstico de APIs — GOOGLE_MAPS_PLATFORM_KEY
                        </h5>
                        <p className="text-[11px] text-slate-400">
                          Verifica en tiempo real si cada servicio responde para trazado vial exacto en Ecuador.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCheckGmpApis()}
                        disabled={isCheckingGmpApis}
                        data-testid="btn-check-gmp-apis"
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-slate-600 text-amber-300 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isCheckingGmpApis ? 'animate-spin' : ''}`} />
                        <span>{isCheckingGmpApis ? 'Verificando APIs...' : 'Verificar 4 APIs'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(
                        [
                          { key: 'mapsJs', label: 'Maps JavaScript API', data: gmpHealth?.mapsJs },
                          { key: 'routes', label: 'Directions / Routes API', data: gmpHealth?.routes },
                          { key: 'roads', label: 'Roads API (Snap to Roads)', data: gmpHealth?.roads },
                          { key: 'geocoding', label: 'Geocoding API', data: gmpHealth?.geocoding },
                        ] as const
                      ).map((item) => {
                        const isOk = Boolean(item.data?.ok);
                        const hasResult = Boolean(item.data);
                        return (
                          <div
                            key={item.key}
                            data-testid={`gmp-status-${item.key}`}
                            className={`rounded-lg border px-3 py-2 text-[11px] space-y-1 ${
                              !hasResult
                                ? 'bg-slate-950/70 border-slate-800 text-slate-300'
                                : isOk
                                ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-100'
                                : 'bg-red-950/50 border-red-500/60 text-red-100'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 font-bold">
                                <span
                                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                    !hasResult
                                      ? 'bg-slate-500'
                                      : isOk
                                      ? 'bg-emerald-400'
                                      : 'bg-red-500'
                                  }`}
                                />
                                <span>{item.label}</span>
                              </div>
                              <span
                                className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                  !hasResult
                                    ? 'bg-slate-800 text-slate-400'
                                    : isOk
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-red-500/25 text-red-300'
                                }`}
                              >
                                {!hasResult
                                  ? 'PENDIENTE'
                                  : isOk
                                  ? `ACTIVA · ${item.data?.latencyMs ?? 0}ms`
                                  : item.data?.code || 'ERROR'}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-300/90 leading-snug line-clamp-2">
                              {item.data?.message || 'Haga clic en "Verificar 4 APIs" para comprobar estado.'}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB B: SEGURIDAD, CABECERAS Y RED */}
          {activeTab === 'seguridad' && (
            <div className="space-y-5">
              <div className="pb-3 border-b border-slate-700/70">
                <h3 className="text-sm font-bold text-white">
                  B. Seguridad, Cabeceras de Autorización y Modo de Operación
                </h3>
                <p className="text-xs text-slate-400">
                  Configure tokens de aplicación, tiempos de espera (`AbortController`), vigencia de sesión y contingencia híbrida.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cfg-header-type" className="block text-xs font-semibold text-slate-200 mb-1.5">
                    Esquema de Cabecera de Seguridad
                  </label>
                  <select
                    id="cfg-header-type"
                    value={draft.authHeaderType}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        authHeaderType: e.target.value as LatinaSysConfig['authHeaderType'],
                      })
                    }
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  >
                    <option value="X-Latina-ApiKey">Cabecera Corporativa (X-Latina-ApiKey)</option>
                    <option value="Authorization-Bearer">Estándar JWT (Authorization: Bearer)</option>
                    <option value="Both">Ambas Cabeceras (X-Latina-ApiKey + Authorization: Bearer)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="cfg-api-key" className="block text-xs font-semibold text-slate-200 mb-1.5">
                    API Key o Token de Aplicación (`LatinaWebApi`)
                  </label>
                  <div className="relative">
                    <input
                      id="cfg-api-key"
                      type={showApiKey ? 'text' : 'password'}
                      value={draft.apiKey}
                      onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg pl-3.5 pr-10 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey(!showApiKey)}
                      aria-label={showApiKey ? 'Ocultar API Key' : 'Mostrar API Key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cfg-timeout" className="block text-xs font-semibold text-slate-200 mb-1.5">
                    Tiempo Máximo de Espera / Timeout (ms)
                  </label>
                  <input
                    id="cfg-timeout"
                    type="number"
                    min={1000}
                    max={60000}
                    step={500}
                    value={draft.timeoutMs}
                    onChange={(e) => setDraft({ ...draft, timeoutMs: Number(e.target.value) || 10000 })}
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono tabular-nums focus:outline-none focus:border-amber-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Por defecto: 10000 ms (10 segundos) controlados vía AbortController.
                  </p>
                </div>

                <div>
                  <label htmlFor="cfg-session-exp" className="block text-xs font-semibold text-slate-200 mb-1.5">
                    Tiempo de Expiración de Sesión (Horas)
                  </label>
                  <input
                    id="cfg-session-exp"
                    type="number"
                    min={1}
                    max={72}
                    value={draft.sessionExpirationHours}
                    onChange={(e) =>
                      setDraft({ ...draft, sessionExpirationHours: Number(e.target.value) || 8 })
                    }
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono tabular-nums focus:outline-none focus:border-amber-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Por defecto: 8 horas (jornada laboral estándar de Industrial Latina).
                  </p>
                </div>
              </div>

              {/* Selector de Modo de Operación */}
              <div className="pt-2">
                <span className="block text-xs font-semibold text-slate-200 mb-2">
                  Modo de Operación del Sistema
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, operationMode: 'PRODUCTION_LIVE' })}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      draft.operationMode === 'PRODUCTION_LIVE'
                        ? 'bg-[#0A2540] border-amber-500 text-white'
                        : 'bg-[#0F172A] border-slate-700/80 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-white">
                        1. Producción (API LatinaSoft en Vivo)
                      </span>
                      {draft.operationMode === 'PRODUCTION_LIVE' && (
                        <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Exige validación HTTP en tiempo real contra el servidor IIS corporativo.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, operationMode: 'HYBRID_CONTINGENCY' })}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      draft.operationMode === 'HYBRID_CONTINGENCY'
                        ? 'bg-[#0A2540] border-amber-500 text-white'
                        : 'bg-[#0F172A] border-slate-700/80 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-white">
                        2. Híbrido / Contingencia (Alta Disponibilidad)
                      </span>
                      {draft.operationMode === 'HYBRID_CONTINGENCY' && (
                        <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Intenta validar contra IIS y, ante corte de red/VPN, permite acceso local autorizado sin detener rutas.
                    </p>
                  </button>
                </div>
              </div>

              {/* Credencial Técnica de Sistemas */}
              <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      Credencial Técnica de Configuración Inicial (Equipo de Sistemas)
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Permite al departamento de Sistemas ingresar a configurar la interfaz aunque el servidor IIS aún no esté en línea.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={draft.enableTechCredentials}
                      onChange={(e) => setDraft({ ...draft, enableTechCredentials: e.target.checked })}
                      className="rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500"
                    />
                    <span>Habilitada</span>
                  </label>
                </div>

                {draft.enableTechCredentials && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div>
                      <label htmlFor="cfg-tech-user" className="block text-[11px] font-medium text-slate-300 mb-1">
                        Usuario Técnico Sistemas
                      </label>
                      <input
                        id="cfg-tech-user"
                        type="text"
                        value={draft.techUsername}
                        onChange={(e) => setDraft({ ...draft, techUsername: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="cfg-tech-pass" className="block text-[11px] font-medium text-slate-300 mb-1">
                        Clave Técnica Sistemas
                      </label>
                      <div className="relative">
                        <input
                          id="cfg-tech-pass"
                          type={showTechPass ? 'text' : 'password'}
                          value={draft.techPassword}
                          onChange={(e) => setDraft({ ...draft, techPassword: e.target.value })}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-3 pr-9 py-1.5 text-xs text-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowTechPass(!showTechPass)}
                          aria-label="Mostrar u ocultar clave técnica"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                        >
                          {showTechPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB C: MAPEO DE RESPUESTA JSON */}
          {activeTab === 'mapeo' && (
            <div className="space-y-5">
              <div className="pb-3 border-b border-slate-700/70">
                <h3 className="text-sm font-bold text-white">
                  C. Mapeo de Respuesta JSON (Adaptador Flexible para Sistemas)
                </h3>
                <p className="text-xs text-slate-400">
                  Adapte los nombres de las propiedades devueltas por `LatinaWebApi` sin modificar el código fuente de GEOLATINA.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="map-success" className="block text-xs font-semibold text-slate-200 mb-1">
                    Campo de Éxito / Estado
                  </label>
                  <input
                    id="map-success"
                    type="text"
                    value={draft.jsonMapping.successField}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        jsonMapping: { ...draft.jsonMapping, successField: e.target.value },
                      })
                    }
                    placeholder="success o estado"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                  />
                  <span className="text-[11px] text-slate-400">Ej: estado, success, ok</span>
                </div>

                <div>
                  <label htmlFor="map-fullname" className="block text-xs font-semibold text-slate-200 mb-1">
                    Campo de Nombre de Usuario
                  </label>
                  <input
                    id="map-fullname"
                    type="text"
                    value={draft.jsonMapping.fullNameField}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        jsonMapping: { ...draft.jsonMapping, fullNameField: e.target.value },
                      })
                    }
                    placeholder="NombreUsuario o nombreCompleto"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                  />
                  <span className="text-[11px] text-slate-400">Ej: NombreUsuario, nombreCompleto</span>
                </div>

                <div>
                  <label htmlFor="map-role" className="block text-xs font-semibold text-slate-200 mb-1">
                    Campo de Rol / Perfil (`AdmUser`)
                  </label>
                  <input
                    id="map-role"
                    type="text"
                    value={draft.jsonMapping.roleField}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        jsonMapping: { ...draft.jsonMapping, roleField: e.target.value },
                      })
                    }
                    placeholder="Perfil o rol"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                  />
                  <span className="text-[11px] text-slate-400">Ej: Perfil, rol, AdmUser</span>
                </div>

                <div>
                  <label htmlFor="map-perms" className="block text-xs font-semibold text-slate-200 mb-1">
                    Campo de Permisos (`AdmRelacionPermisoUsuario`)
                  </label>
                  <input
                    id="map-perms"
                    type="text"
                    value={draft.jsonMapping.permissionsField}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        jsonMapping: { ...draft.jsonMapping, permissionsField: e.target.value },
                      })
                    }
                    placeholder="ListaPermisos o permisos"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                  />
                  <span className="text-[11px] text-slate-400">Ej: ListaPermisos, permisos</span>
                </div>

                <div>
                  <label htmlFor="map-token" className="block text-xs font-semibold text-slate-200 mb-1">
                    Campo de Token / Sesión JWT
                  </label>
                  <input
                    id="map-token"
                    type="text"
                    value={draft.jsonMapping.tokenField}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        jsonMapping: { ...draft.jsonMapping, tokenField: e.target.value },
                      })
                    }
                    placeholder="TokenSesion o token"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                  />
                  <span className="text-[11px] text-slate-400">Ej: TokenSesion, token, jwt</span>
                </div>

                <div>
                  <label htmlFor="map-branch" className="block text-xs font-semibold text-slate-200 mb-1">
                    Campo de Sucursal / Planta
                  </label>
                  <input
                    id="map-branch"
                    type="text"
                    value={draft.jsonMapping.branchField}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        jsonMapping: { ...draft.jsonMapping, branchField: e.target.value },
                      })
                    }
                    placeholder="NombreSucursal o sucursal"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
                  />
                  <span className="text-[11px] text-slate-400">Ej: NombreSucursal, sucursal</span>
                </div>
              </div>

              {/* Simulador de Mapeo JSON en Vivo */}
              <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-amber-400" />
                      Validador de Adaptador JSON en Caliente
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Pegue una respuesta JSON real de `spConsultaUsuario` para verificar cómo GEOLATINA interpreta los campos.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestJsonAdapter}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-400 border border-slate-700 rounded-lg text-xs font-semibold transition-colors"
                  >
                    Probar Mapeo JSON
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sample-json-textarea" className="block text-[11px] text-slate-400 mb-1">
                      JSON de Entrada (Respuesta IIS):
                    </label>
                    <textarea
                      id="sample-json-textarea"
                      rows={6}
                      value={sampleJsonInput}
                      onChange={(e) => setSampleJsonInput(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-400 mb-1">
                      Objeto de Sesión GEOLATINA Resultante:
                    </span>
                    <pre className="w-full h-[142px] overflow-auto bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[11px] font-mono text-emerald-300">
                      {mappingPreviewResult ||
                        'Haga clic en "Probar Mapeo JSON" para previsualizar el objeto de sesión adaptado.'}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB D: HERRAMIENTAS DE DIAGNÓSTICO Y RESPALDO */}
          {activeTab === 'diagnostico' && (
            <div className="space-y-5">
              <div className="pb-3 border-b border-slate-700/70">
                <h3 className="text-sm font-bold text-white">
                  D. Herramientas de Diagnóstico de Red (Ping IIS) y Respaldo de Configuración
                </h3>
                <p className="text-xs text-slate-400">
                  Verifique la conectividad HTTP/CORS con el servidor `LatinaWebApi` y exporte o importe perfiles `.JSON`.
                </p>
              </div>

              {/* Botón Probar Conexión con API (Ping) */}
              <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <Wifi className="w-4 h-4 text-amber-400" />
                      Prueba de Enlace en Vivo con Servidor IIS
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5 font-mono">
                      Destino: {draft.baseUrl.replace(/\/+$/, '')}/{draft.authEndpoint.replace(/^\/+/, '')}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handlePingNow}
                    disabled={isPinging}
                    className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold text-xs rounded-lg shadow transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-4 h-4 ${isPinging ? 'animate-spin' : ''}`} />
                    <span>{isPinging ? 'Ejecutando Ping a IIS...' : '🔌 Probar Conexión con API (Ping)'}</span>
                  </button>
                </div>

                {pingResult && (
                  <div
                    className={`rounded-xl border p-4 space-y-2.5 ${
                      pingResult.ok
                        ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-100'
                        : 'bg-amber-950/40 border-amber-700/60 text-amber-100'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold">
                        {pingResult.ok ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                        )}
                        <span>{pingResult.diagnosticSummary}</span>
                      </div>
                      <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                        <span>Latencia: {pingResult.latencyMs} ms</span>
                        <span>·</span>
                        <span>HTTP: {pingResult.httpStatus ?? 'SIN ENLACE DIRECTO'}</span>
                        <span>·</span>
                        <span>Hora: {pingResult.timestamp}</span>
                      </div>
                    </div>

                    <div className="bg-slate-950/80 rounded-lg p-3 border border-slate-800 font-mono text-[11px] text-slate-300 space-y-1">
                      {pingResult.technicalDetails.map((line, i) => (
                        <div key={i} className="flex items-start gap-2">
                          <Terminal className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                          <span>{line}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Diagnóstico de APIs Google Maps Platform (GOOGLE_MAPS_PLATFORM_KEY) */}
              <div
                data-testid="gmp-api-health-tab-panel"
                className="bg-[#0F172A] border border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <Activity className="w-4 h-4 text-emerald-400" />
                      <span>Estado de APIs Google Maps Platform (GOOGLE_MAPS_PLATFORM_KEY)</span>
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Confirma en verde o rojo si Maps JavaScript, Directions/Routes, Roads (Snap to Roads) y Geocoding API responden correctamente en Ecuador.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCheckGmpApis()}
                    disabled={isCheckingGmpApis}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-xs rounded-lg shadow transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${isCheckingGmpApis ? 'animate-spin' : ''}`} />
                    <span>{isCheckingGmpApis ? 'Verificando 4 APIs...' : 'Verificar APIs Google Maps'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(
                    [
                      { key: 'mapsJs', label: '1. Maps JavaScript API', data: gmpHealth?.mapsJs },
                      { key: 'routes', label: '2. Directions / Routes API', data: gmpHealth?.routes },
                      { key: 'roads', label: '3. Roads API (Snap to Roads)', data: gmpHealth?.roads },
                      { key: 'geocoding', label: '4. Geocoding API', data: gmpHealth?.geocoding },
                    ] as const
                  ).map((item) => {
                    const isOk = Boolean(item.data?.ok);
                    const hasResult = Boolean(item.data);
                    return (
                      <div
                        key={item.key}
                        className={`rounded-xl border p-3.5 space-y-1.5 ${
                          !hasResult
                            ? 'bg-slate-950/70 border-slate-800 text-slate-300'
                            : isOk
                            ? 'bg-emerald-950/40 border-emerald-500/60 text-emerald-100'
                            : 'bg-red-950/50 border-red-500/60 text-red-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold flex items-center gap-2">
                            <span
                              className={`w-2.5 h-2.5 rounded-full ${
                                !hasResult
                                  ? 'bg-slate-500'
                                  : isOk
                                  ? 'bg-emerald-400'
                                  : 'bg-red-500'
                              }`}
                            />
                            <span>{item.label}</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              !hasResult
                                ? 'bg-slate-800 text-slate-400'
                                : isOk
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-red-500/25 text-red-300'
                            }`}
                          >
                            {!hasResult
                              ? 'SIN VERIFICAR'
                              : isOk
                              ? `OK (${item.data?.latencyMs ?? 0} ms)`
                              : `FALLO: ${item.data?.code || 'ERROR'}`}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-snug">
                          {item.data?.message || 'Presione "Verificar APIs Google Maps" para ejecutar prueba en vivo.'}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Consola Discreta de Diagnóstico de Telemetría GPS y Sincronización SYSPRO */}
              <div
                data-testid="telemetry-diagnostic-console"
                className="bg-[#0F172A] border border-slate-800 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-100 flex items-center gap-2">
                      <Terminal className="w-4 h-4 text-sky-400" />
                      <span>Consola de Diagnóstico — Telemetría GPS y SYSPRO (No bloqueante)</span>
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      En línea: {liveLocationsSummary.totalOnline} · En ruta: {liveLocationsSummary.totalEnRuta} · Flota hoy: {liveLocationsSummary.totalKm} km
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => refreshLiveLocationsNow()}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[11px] font-semibold cursor-pointer"
                    >
                      Actualizar GPS
                    </button>
                    <button
                      type="button"
                      onClick={clearTelemetryLogs}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold cursor-pointer"
                    >
                      Limpiar consola
                    </button>
                  </div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 max-h-44 overflow-y-auto font-mono text-[11px] space-y-1.5">
                  {telemetryLogs.length === 0 ? (
                    <div className="text-slate-500">
                      Sin incidentes registrados. El servicio LiveLocationService opera en segundo plano.
                    </div>
                  ) : (
                    telemetryLogs.map((log) => (
                      <div key={log.id} className="flex items-start gap-2">
                        <span
                          className={`shrink-0 font-bold ${
                            log.level === 'ERROR'
                              ? 'text-red-400'
                              : log.level === 'WARN'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          [{log.level}]
                        </span>
                        <span className="text-slate-500 shrink-0">
                          {new Date(log.timestamp).toLocaleTimeString('es-EC')}
                        </span>
                        <span className="text-slate-200 break-words">
                          {log.event}: {log.message}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Registro Interno de Errores Globales (window.onerror, unhandledrejection, ErrorBoundary — máx. 50 registros) */}
              <div
                data-testid="runtime-error-log-panel"
                className="bg-[#0F172A] border border-slate-800 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-100 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                      <span>Registro Interno de Errores Globales ({runtimeErrors.length}/50)</span>
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Captura automática de `window.onerror`, promesas rechazadas (`unhandledrejection`) y módulos protegidos por ErrorBoundary.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="clear-runtime-error-log-btn"
                    onClick={() => clearRuntimeErrorLogs()}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold cursor-pointer"
                  >
                    Limpiar errores
                  </button>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 max-h-48 overflow-y-auto font-mono text-[11px] space-y-1.5">
                  {runtimeErrors.length === 0 ? (
                    <div className="text-emerald-400">
                      0 errores globales capturados en esta sesión. Todos los escudos de estabilidad operan con normalidad.
                    </div>
                  ) : (
                    runtimeErrors.map((errEntry) => (
                      <div key={errEntry.id} className="border-b border-slate-800/80 pb-1.5 last:border-b-0 last:pb-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-red-400 font-bold shrink-0">[{errEntry.source}]</span>
                          <span className="text-amber-300 shrink-0">{errEntry.scope}</span>
                          <span className="text-slate-500 shrink-0">
                            {new Date(errEntry.timestamp).toLocaleTimeString('es-EC')}
                          </span>
                        </div>
                        <div className="text-slate-200 break-words mt-0.5">{errEntry.message}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Exportar / Importar / Restaurar */}
              <div className="bg-[#0F172A] border border-slate-800 rounded-xl p-5 space-y-3">
                <h4 className="text-xs font-bold text-slate-200">
                  Gestión de Respaldo de Configuración (`geolatina_sys_config`)
                </h4>
                <p className="text-xs text-slate-400">
                  Exporte los parámetros actuales a un archivo `.JSON` para distribuirlos en terminales de supervisores o restaure los valores de fábrica.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4 text-amber-400" />
                    <span>Exportar Configuración (.JSON)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors"
                  >
                    <Upload className="w-4 h-4 text-blue-400" />
                    <span>Importar Configuración (.JSON)</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportJson}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={handleRestoreDefaults}
                    className="px-4 py-2 bg-red-950/60 hover:bg-red-900/70 text-red-200 border border-red-800/60 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors ml-auto"
                  >
                    <RotateCcw className="w-4 h-4 text-red-400" />
                    <span>Restaurar Valores por Defecto</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB E: 📱 DISTRIBUCIÓN APK MÓVIL Y EMPAQUETADO ANDROID (WEBVIEW / CAPACITOR) */}
          {activeTab === 'apk_movil' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-700/70">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-emerald-400" />
                    <span>Distribución App Móvil Android (PWA Instalable y APK Corporativo Firmado)</span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Configure la variable <code className="text-emerald-300">officialApkUrl</code> cuando el archivo <code className="text-slate-200">.apk</code> firmado esté publicado en su servidor corporativo. Si queda vacía, el sistema recomendará la Instalación Directa PWA.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-black">
                  Versión Activa: {draft.apkVersion || 'v2.4.0'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-8">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label htmlFor="cfg-official-apk-url" className="text-xs font-semibold text-slate-200">
                      URL del .APK Corporativo Firmado (<code className="text-emerald-300">officialApkUrl</code>)
                    </label>
                    {isSuperAdminXbriones ? (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            (draft.officialApkUrl || '').trim()
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {(draft.officialApkUrl || '').trim()
                            ? 'APK configurado'
                            : 'Vacío (Solo PWA)'}
                        </span>
                        {(draft.officialApkUrl || '').trim() && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                officialApkUrl: '',
                                apkDownloadUrl: '',
                              })
                            }
                            className="text-amber-400 hover:underline cursor-pointer"
                          >
                            Limpiar URL
                          </button>
                        )}
                      </div>
                    ) : (
                      <span
                        data-testid="official-apk-readonly-badge"
                        className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-semibold"
                      >
                        <Lock className="w-3 h-3" />
                        <span>Solo editable por Super Administrador (XBRIONES)</span>
                      </span>
                    )}
                  </div>
                  <input
                    id="cfg-official-apk-url"
                    data-testid="cfg-official-apk-url"
                    type="url"
                    value={draft.officialApkUrl || ''}
                    readOnly={!isSuperAdminXbriones}
                    disabled={!isSuperAdminXbriones}
                    onChange={(e) => {
                      if (!isSuperAdminXbriones) return;
                      setDraft({
                        ...draft,
                        officialApkUrl: e.target.value,
                        apkDownloadUrl: e.target.value,
                      });
                    }}
                    placeholder="https://tu-servidor/descargas/GEOLATINA_v1.apk"
                    className={`w-full bg-[#0F172A] border rounded-lg px-3.5 py-2 text-xs font-mono focus:outline-none ${
                      isSuperAdminXbriones
                        ? 'border-slate-700 text-white focus:border-emerald-500'
                        : 'border-slate-800 text-slate-400 cursor-not-allowed opacity-75'
                    }`}
                  />
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    Déjelo vacío si aún no ha publicado un archivo <code className="text-slate-300">.apk</code> firmado en su servidor IIS/HTTPS. La app nunca generará un .apk falso en el navegador.
                  </p>
                </div>

                <div className="md:col-span-4">
                  <label htmlFor="cfg-apk-version" className="block text-xs font-semibold text-slate-200 mb-1.5">
                    Versión Actual de la App (<code className="text-emerald-300">apkVersion</code>)
                  </label>
                  <input
                    id="cfg-apk-version"
                    type="text"
                    value={draft.apkVersion || 'v2.4.0'}
                    onChange={(e) => setDraft({ ...draft, apkVersion: e.target.value })}
                    placeholder="v2.4.0"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-emerald-300 font-mono font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Exclusivo XBRIONES: URL Instalador Escritorio Windows (.exe / .msix) */}
              {isSuperAdminXbriones && (
                <div
                  data-testid="windows-installer-config-block"
                  className="bg-slate-950/80 border border-sky-500/40 rounded-xl p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="cfg-windows-installer-url"
                      className="text-xs font-bold text-sky-300"
                    >
                      Aplicativo de Escritorio Windows (.exe / .msix) — Exclusivo XBRIONES
                    </label>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
                      {validateWindowsInstallerUrl(draft.windowsInstallerUrl).isConfigured
                        ? 'Instalador corporativo activo'
                        : 'Modo PWA / Lanzador Windows'}
                    </span>
                  </div>
                  <input
                    id="cfg-windows-installer-url"
                    data-testid="cfg-windows-installer-url"
                    type="url"
                    value={draft.windowsInstallerUrl || ''}
                    onChange={(e) => setDraft({ ...draft, windowsInstallerUrl: e.target.value })}
                    placeholder="https://tu-servidor/descargas/GEOLATINA_Desktop_Setup.exe"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                  />
                  <p className="text-[11px] text-slate-400">
                    Si queda vacío, el módulo de descarga exclusivo de <strong className="text-sky-300">XBRIONES</strong> ofrecerá instalación directa como App de Escritorio Windows (Edge/Chrome) y lanzador corporativo sin barra del navegador.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cfg-apk-target-web" className="block text-xs font-semibold text-slate-200 mb-1.5">
                    URL de Producción embebida en el WebView / Capacitor
                  </label>
                  <input
                    id="cfg-apk-target-web"
                    type="text"
                    value={draft.apkTargetWebUrl || 'https://geolatina.ai.studio/'}
                    onChange={(e) => setDraft({ ...draft, apkTargetWebUrl: e.target.value })}
                    placeholder="https://geolatina.ai.studio/"
                    className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-sky-300 font-mono focus:outline-none focus:border-sky-500"
                  />
                </div>

                {/* Switch "Forzar Actualización de APK" */}
                <div className="bg-[#0F172A] border border-amber-500/40 rounded-xl p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-black text-amber-300">
                      🔔 Forzar Actualización de APK
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Notifica inmediatamente en pantalla a los Ejecutivos de Ventas cuando hay una nueva versión disponible.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.forceApkUpdate)}
                      onChange={(e) => setDraft({ ...draft, forceApkUpdate: e.target.checked })}
                      className="w-4 h-4 rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500"
                    />
                    <span className="text-xs font-bold text-white">
                      {draft.forceApkUpdate ? 'ACTIVO' : 'Inactivo'}
                    </span>
                  </label>
                </div>
              </div>

              <div>
                <label htmlFor="cfg-apk-notes" className="block text-xs font-semibold text-slate-200 mb-1.5">
                  Notas de la Versión (Release Notes para Ejecutivos y Supervisores)
                </label>
                <textarea
                  id="cfg-apk-notes"
                  rows={2}
                  value={draft.apkReleaseNotes || ''}
                  onChange={(e) => setDraft({ ...draft, apkReleaseNotes: e.target.value })}
                  className="w-full bg-[#0F172A] border border-slate-700 rounded-lg p-3 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Generador y Descarga del Paquete de Configuración Android (WebView / Capacitor) */}
              <div className="bg-gradient-to-br from-slate-900 via-[#0F172A] to-slate-950 border border-emerald-500/40 rounded-xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-emerald-300">
                      🛠️ Generador de Paquete Base Android Studio (WebView / Capacitor)
                    </h4>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Exporta <code className="text-amber-300">capacitor.config.json</code>,{' '}
                      <code className="text-amber-300">manifest.json</code>,{' '}
                      <code className="text-amber-300">AndroidManifest.xml</code> y{' '}
                      <code className="text-amber-300">MainActivity.java</code> preconfigurados con{' '}
                      <strong className="text-emerald-300">ACCESS_FINE_LOCATION</strong> e{' '}
                      <strong className="text-emerald-300">INTERNET</strong> apuntando a{' '}
                      <code className="text-sky-300">
                        {draft.apkTargetWebUrl || 'https://geolatina.ai.studio/'}
                      </code>
                      .
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      downloadAndroidCapacitorPackage(draft);
                      setSaveBanner(
                        'Paquete de Configuración Android (WebView / Capacitor) exportado exitosamente.'
                      );
                      setTimeout(() => setSaveBanner(null), 4000);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs shadow-lg flex items-center gap-2 shrink-0 cursor-pointer transition-all"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>🛠️ Descargar Paquete de Configuración Android (WebView / Capacitor)</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-amber-300 mb-1">
                      Vista Previa: capacitor.config.json
                    </span>
                    <pre className="w-full h-32 overflow-auto bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[10px] font-mono text-emerald-300">
                      {JSON.stringify(
                        buildAndroidCapacitorConfigBundle(draft).capacitorConfigJson,
                        null,
                        2
                      )}
                    </pre>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-sky-300 mb-1">
                      Vista Previa: AndroidManifest.xml (GPS + Internet)
                    </span>
                    <pre className="w-full h-32 overflow-auto bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[10px] font-mono text-sky-200">
                      {buildAndroidCapacitorConfigBundle(draft).androidManifestXml}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          )}
      </form>
    </ModalShell>
  );
};
