import React, { useState } from 'react';
import { User } from '../types';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { SYSPRO_CONFIGURED_ROLES } from '../services/latinaApiEngine';
import { ModalShell, ModalDisclosure } from './ui/OverlayPrimitives';
import {
  Lock,
  User as UserIcon,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';

interface LoginModalProps {
  currentUser: User;
  onSelectUser: (user: User) => void;
  onClose: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  currentUser,
  onSelectUser,
  onClose,
}) => {
  const {
    user: latinaSession,
    loginWithLatinaSoft,
    config,
  } = useGeoLatinaSystem();

  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSysproLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanUser = usuario.trim();
    if (!cleanUser || !password) {
      setErrorMessage('Ingrese su usuario y contraseña para continuar.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await loginWithLatinaSoft({
        usuario: cleanUser,
        password,
        sucursal: config.defaultSucursal,
        apiKey: config.apiKey,
      });

      if (result.ok && result.session) {
        onSelectUser({
          id: result.session.mappedGeoLatinaUserId || `syspro-${result.session.usuario.toLowerCase()}`,
          name: result.session.nombreCompleto || result.session.usuario,
          email: `${result.session.usuario.toLowerCase()}@industriallatina.com`,
          role: result.session.mappedGeoLatinaRole || 'EJECUTIVO_VENTAS',
          phone: '+593 99 000 0000',
          zone: result.session.sucursal || config.defaultSucursal,
          avatar: '',
        });
        onClose();
      } else {
        setErrorMessage(result.error || 'Usuario o contraseña incorrectos.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'No se pudo conectar con el servidor.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <ModalShell
      isOpen={true}
      onClose={onClose}
      title="Tu cuenta"
      subtitle="Sesión activa y cambio de usuario"
      maxWidthClass="max-w-md"
      icon={<ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
    >
      <div className="space-y-5">
        {/* Sesión actual */}
        <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="w-11 h-11 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 flex items-center justify-center font-semibold text-base shrink-0">
            {(latinaSession?.nombreCompleto || currentUser.name).charAt(0)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {latinaSession?.nombreCompleto || currentUser.name}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {latinaSession?.usuario || currentUser.email}
              {latinaSession?.sucursal ? ` · ${latinaSession.sucursal}` : ''}
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-0.5">
              Rol: {latinaSession?.rol || currentUser.role}
            </p>
          </div>
        </div>

        {/* Cambiar cuenta */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Cambiar de usuario
          </h3>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSysproLogin} className="space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Usuario
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Nombre de usuario"
                  value={usuario}
                  onChange={(e) => setUsuario(e.target.value)}
                  disabled={isLoading}
                  required
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Contraseña
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  placeholder="Tu contraseña"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoading}
                  required
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Validando...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Iniciar sesión</span>
                </>
              )}
            </button>
          </form>
        </div>

        <ModalDisclosure label={`Ver roles disponibles (${SYSPRO_CONFIGURED_ROLES.length})`}>
          <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
            {SYSPRO_CONFIGURED_ROLES.map((r) => (
              <div
                key={r.codigo}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 text-xs flex items-center justify-between gap-1"
              >
                <span className="text-slate-700 dark:text-slate-200 truncate">{r.codigo}</span>
                <span className="text-[11px] text-slate-400 shrink-0">N{r.nivel}</span>
              </div>
            ))}
          </div>
        </ModalDisclosure>
      </div>
    </ModalShell>
  );
};
