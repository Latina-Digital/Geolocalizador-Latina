/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pantalla Ejecutiva de Inicio de Sesión — INDUSTRIAL LATINA S.A.
 * Diseño Arquitectónico Split-Screen (100vw x 100dvh):
 * - Panel Izquierdo / Principal de Marca: Muro arquitectónico en Azul Pizarra mate (#1B2A3A / #152230)
 *   con iluminación cálida ambiental lateral y el Logo Oficial "INDUSTRIAL LATINA", su escarapela con la "L"
 *   y el eslogan inalterable "SOLUCIONES INTEGRALES PARA LA CONSTRUCCIÓN".
 * - Panel Derecho / Tarjeta Ejecutiva de Acceso: Cristal esmerilado oscuro con únicamente dos campos:
 *   1. "Usuario"
 *   2. "Contraseña" (con botón de mostrar/ocultar caracteres)
 *   La conexión a LatinaWebApi está preconfigurada en el servidor (sin opción visual de Config API).
 */

import React, { useEffect, useState } from 'react';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { IndustrialLatinaLogoWall } from './IndustrialLatinaLogoWall';
import { ApkDownloadModal } from './ApkDownloadModal';
import { consumeSessionRevokedNotice } from '../services/singleDeviceSessionService';
import {
  Lock,
  User as UserIcon,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  ShieldAlert,
} from 'lucide-react';

export const CorporateLoginGate: React.FC = () => {
  const {
    config,
    uiConfig,
    loginWithLatinaSoft,
  } = useGeoLatinaSystem();

  const [usuario, setUsuario] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  // Modal discreto de esquina inferior ("📲 Descargar App")
  const [isApkModalOpen, setIsApkModalOpen] = useState<boolean>(false);

  useEffect(() => {
    const notice = consumeSessionRevokedNotice();
    if (notice) {
      setSessionNotice(notice);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSessionNotice(null);

    const cleanUser = usuario.trim();
    if (!cleanUser || !password) {
      setErrorMessage('Por favor ingrese su Usuario y Contraseña.');
      return;
    }

    setIsLoading(true);
    try {
      // La sucursal predeterminada y la conexión al servidor se gestionan internamente.
      const [result] = await Promise.all([
        loginWithLatinaSoft({
          usuario: cleanUser,
          password,
          sucursal: config.defaultSucursal,
        }),
        new Promise((resolve) => setTimeout(resolve, 350)),
      ]);

      if (!result.ok) {
        setErrorMessage(
          result.error || 'El servidor rechazó el inicio de sesión sin detalle adicional.'
        );
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error de comunicación con el servidor.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="w-screen max-w-full min-h-[100dvh] h-[100dvh] bg-[#152230] text-white flex flex-col lg:flex-row items-stretch overflow-x-hidden overflow-y-auto lg:overflow-hidden select-none"
      style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}
    >
      {/* ===================================================================
          PANEL IZQUIERDO / PRINCIPAL DE MARCA (MURO ARQUITECTÓNICO #1B2A3A)
          =================================================================== */}
      <section
        aria-label="Identidad Corporativa Industrial Latina"
        className="relative w-full lg:w-[58%] xl:w-[62%] lg:min-h-full lg:h-full bg-[#1B2A3A] flex flex-col items-center justify-center px-4 py-5 sm:px-10 sm:py-7 lg:px-16 overflow-hidden border-b lg:border-b-0 lg:border-r border-white/10 shrink-0"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `
              radial-gradient(circle at 0% 50%, rgba(245, 183, 0, 0.14) 0%, rgba(245, 183, 0, 0.03) 26%, transparent 55%),
              radial-gradient(circle at 100% 50%, rgba(245, 183, 0, 0.12) 0%, rgba(211, 47, 47, 0.04) 28%, transparent 55%),
              radial-gradient(ellipse at 50% 42%, #223549 0%, #1B2A3A 58%, #152230 100%)
            `,
          }}
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-transparent via-[#F5B700]/45 to-transparent opacity-80"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-1 bg-gradient-to-b from-transparent via-[#F5B700]/25 to-transparent opacity-60"
        />

        <div className="relative z-10 w-full max-w-[640px] flex flex-col items-center justify-center">
          <IndustrialLatinaLogoWall customLogoUrlOrBase64={uiConfig.logoUrlOrBase64} />
        </div>
      </section>

      {/* ===================================================================
          PANEL DERECHO / TARJETA EJECUTIVA DE ACCESO
          =================================================================== */}
      <main className="relative w-full lg:w-[42%] xl:w-[38%] flex-1 lg:h-full bg-[#152230] flex flex-col justify-between px-4 py-4 sm:px-10 sm:py-6 lg:px-12 xl:px-14 overflow-y-auto">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(27, 42, 58, 0.9) 0%, rgba(21, 34, 48, 1) 100%)',
          }}
        />

        <div className="hidden lg:block" />

        <div className="relative z-10 w-full max-w-[430px] mx-auto my-auto">
          <div
            className="w-full rounded-2xl p-5 sm:p-8 lg:p-9 shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.85)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
            }}
          >
            <div className="mb-5 sm:mb-7">
              <span className="block text-xs font-bold uppercase tracking-[0.2em] text-[#F5B700] mb-1">
                Bienvenido
              </span>
              <h1 className="text-xl sm:text-[26px] font-extrabold text-white tracking-tight">
                Acceso al Sistema
              </h1>
              <div className="mt-2.5 h-0.5 w-12 bg-gradient-to-r from-[#D32F2F] to-[#F5B700] rounded-full" />
            </div>

            {sessionNotice && !errorMessage && (
              <div
                role="status"
                data-testid="login-session-notice"
                className="mb-4 bg-amber-950/80 border border-[#F5B700]/70 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-100 shadow-md animate-in fade-in duration-150"
              >
                <ShieldAlert className="w-4 h-4 text-[#F5B700] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold text-white">Sesión cerrada por seguridad</div>
                  <div className="text-amber-100/90 leading-relaxed">{sessionNotice}</div>
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                data-testid="login-error-alert"
                className="mb-4 bg-red-950/80 border border-[#D32F2F]/80 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-red-100 shadow-md animate-in fade-in duration-150"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold text-white">
                    {errorMessage.toLowerCase().includes('dispositivo')
                      ? 'Sesión Activa en Otro Dispositivo'
                      : 'Acceso Denegado'}
                  </div>
                  <div className="text-red-200 leading-relaxed">{errorMessage}</div>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5" noValidate>
              <div>
                <label
                  htmlFor="syspro-user"
                  className="block text-xs font-semibold text-slate-200 mb-1.5 tracking-wide"
                >
                  Usuario
                </label>
                <div className="relative group">
                  <UserIcon className="w-4 h-4 text-slate-400 group-focus-within:text-[#F5B700] absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors" />
                  <input
                    id="syspro-user"
                    type="text"
                    autoComplete="username"
                    value={usuario}
                    onChange={(e) => setUsuario(e.target.value)}
                    placeholder="Ingrese su usuario"
                    disabled={isLoading}
                    required
                    className="w-full bg-[#152230]/90 border border-white/15 rounded-xl pl-10 pr-4 py-2.5 sm:py-3 text-base sm:text-sm text-white placeholder:text-slate-400/70 focus:outline-none focus:border-[#F5B700] focus:ring-2 focus:ring-[#1E40AF]/40 transition-all"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="syspro-pass"
                  className="block text-xs font-semibold text-slate-200 mb-1.5 tracking-wide"
                >
                  Contraseña
                </label>
                <div className="relative group">
                  <Lock className="w-4 h-4 text-slate-400 group-focus-within:text-[#F5B700] absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors" />
                  <input
                    id="syspro-pass"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ingrese su contraseña"
                    disabled={isLoading}
                    required
                    className="w-full bg-[#152230]/90 border border-white/15 rounded-xl pl-10 pr-11 py-2.5 sm:py-3 text-base sm:text-sm text-white placeholder:text-slate-400/70 focus:outline-none focus:border-[#F5B700] focus:ring-2 focus:ring-[#1E40AF]/40 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1.5 rounded-lg transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-1.5">
                <button
                  type="submit"
                  disabled={isLoading}
                  style={{
                    backgroundImage: 'linear-gradient(135deg, #C62828 0%, #E53935 100%)',
                  }}
                  className="w-full py-3 sm:py-3.5 px-6 rounded-xl font-bold text-sm text-white shadow-[0_10px_25px_-5px_rgba(211,47,47,0.55)] hover:shadow-[0_16px_32px_-4px_rgba(229,57,53,0.7)] hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-70 disabled:hover:translate-y-0 transition-all duration-150 flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#F5B700]" />
                      <span>Verificando acceso...</span>
                    </>
                  ) : (
                    <span>Iniciar Sesión</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Pie discreto: únicamente marca corporativa y descarga de App móvil */}
        <footer className="relative z-10 w-full max-w-[430px] mx-auto pt-3 geo-safe-bottom flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span className="text-[11px] text-slate-400/80 font-medium tracking-wide">
            Industrial Latina S.A.
          </span>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              data-testid="login-install-android-btn"
              onClick={() => setIsApkModalOpen(true)}
              className="geo-btn-compact px-2.5 py-1.5 min-h-[36px] rounded-lg bg-slate-900/70 hover:bg-slate-800/90 text-slate-300 hover:text-white border border-white/10 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              title="Descargar e instalar GEO LATINA en Android o iOS con sincronización en tiempo real"
            >
              <span>📲 Descargar App<span className="hidden sm:inline"> (Android / iOS)</span></span>
            </button>
          </div>
        </footer>
      </main>

      {/* Modal de Descarga de App Móvil (.APK) y Modo Nativo PWA */}
      <ApkDownloadModal
        isOpen={isApkModalOpen}
        onClose={() => setIsApkModalOpen(false)}
        config={config}
      />
    </div>
  );
};
