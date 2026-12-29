/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panel limpio y reutilizable para actualizar los datos del cliente al llegar
 * al punto de visita (Nombre comercial, Razón social, RUC, Tipo de cliente oficial,
 * Contacto, Teléfono y Dirección).
 */

import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, MapPin, UserCog, X } from 'lucide-react';
import {
  ClientDataUpdatePayload,
  OFFICIAL_CLIENT_TYPES,
  formatOfficialClientTypeOption,
  normalizeToOfficialClientType,
  validateClientDataUpdate,
} from '../services/clientCatalogEngine';

interface ClientDataUpdatePanelProps {
  initialData: {
    visitId?: string;
    name: string;
    companyName: string;
    clientRuc: string;
    clientType?: string;
    contactPerson: string;
    phone: string;
    address: string;
    lat?: number;
    lng?: number;
  };
  currentGpsAddress?: string;
  onSaveClientData: (payload: ClientDataUpdatePayload) => void;
  onCancel: () => void;
  testIdPrefix?: string;
}

export const ClientDataUpdatePanel: React.FC<ClientDataUpdatePanelProps> = ({
  initialData,
  currentGpsAddress,
  onSaveClientData,
  onCancel,
  testIdPrefix = 'client-update',
}) => {
  const [name, setName] = useState<string>(initialData.name || '');
  const [companyName, setCompanyName] = useState<string>(
    initialData.companyName || initialData.name || ''
  );
  const [clientRuc, setClientRuc] = useState<string>(initialData.clientRuc || '');
  const [clientType, setClientType] = useState<string>(
    normalizeToOfficialClientType(initialData.clientType)
  );
  const [contactPerson, setContactPerson] = useState<string>(initialData.contactPerson || '');
  const [phone, setPhone] = useState<string>(initialData.phone || '');
  const [address, setAddress] = useState<string>(initialData.address || '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setName(initialData.name || '');
    setCompanyName(initialData.companyName || initialData.name || '');
    setClientRuc(initialData.clientRuc || '');
    setClientType(normalizeToOfficialClientType(initialData.clientType));
    setContactPerson(initialData.contactPerson || '');
    setPhone(initialData.phone || '');
    setAddress(initialData.address || '');
    setErrorMsg(null);
  }, [
    initialData.visitId,
    initialData.name,
    initialData.companyName,
    initialData.clientRuc,
    initialData.clientType,
    initialData.contactPerson,
    initialData.phone,
    initialData.address,
  ]);

  const handleSave = () => {
    const payload: ClientDataUpdatePayload = {
      visitId: initialData.visitId,
      previousRuc: initialData.clientRuc,
      previousName: initialData.name,
      name: name.trim(),
      companyName: (companyName || name).trim(),
      clientRuc: clientRuc.trim(),
      clientType,
      contactPerson: contactPerson.trim(),
      phone: phone.trim(),
      address: address.trim(),
      lat: initialData.lat,
      lng: initialData.lng,
    };

    const validation = validateClientDataUpdate(payload);
    if (!validation.valid) {
      setErrorMsg(validation.error);
      return;
    }

    setErrorMsg(null);
    onSaveClientData(payload);
  };

  const inputClass =
    'w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 transition-colors';

  return (
    <section
      data-testid={`${testIdPrefix}-panel`}
      aria-label="Actualizar datos del cliente"
      className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-slate-900/90 p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-amber-200/70 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <UserCog className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
              Actualizar datos del cliente
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Los cambios se guardan en el rutero y en la cartera comercial.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cerrar actualización de datos del cliente"
          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor={`${testIdPrefix}-name`}
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            Nombre comercial *
          </label>
          <input
            id={`${testIdPrefix}-name`}
            data-testid={`${testIdPrefix}-name`}
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrorMsg(null);
            }}
            placeholder="Ej: Ferretería El Tornillo"
            className={inputClass}
          />
        </div>

        <div>
          <label
            htmlFor={`${testIdPrefix}-company`}
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            Razón social
          </label>
          <input
            id={`${testIdPrefix}-company`}
            data-testid={`${testIdPrefix}-company`}
            type="text"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="Razón social registrada"
            className={inputClass}
          />
        </div>

        <div>
          <label
            htmlFor={`${testIdPrefix}-ruc`}
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            RUC / Código cliente *
          </label>
          <input
            id={`${testIdPrefix}-ruc`}
            data-testid={`${testIdPrefix}-ruc`}
            type="text"
            value={clientRuc}
            onChange={(e) => {
              setClientRuc(e.target.value);
              setErrorMsg(null);
            }}
            placeholder="Ej: 0992348192001"
            className={`${inputClass} tabular-nums`}
          />
        </div>

        <div>
          <label
            htmlFor={`${testIdPrefix}-type`}
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            Tipo de cliente *
          </label>
          <select
            id={`${testIdPrefix}-type`}
            data-testid={`${testIdPrefix}-type`}
            value={clientType}
            onChange={(e) => {
              setClientType(e.target.value);
              setErrorMsg(null);
            }}
            className={inputClass}
          >
            {OFFICIAL_CLIENT_TYPES.map((option) => (
              <option key={option.code} value={option.label}>
                {formatOfficialClientTypeOption(option)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={`${testIdPrefix}-contact`}
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            Persona de contacto
          </label>
          <input
            id={`${testIdPrefix}-contact`}
            data-testid={`${testIdPrefix}-contact`}
            type="text"
            value={contactPerson}
            onChange={(e) => setContactPerson(e.target.value)}
            placeholder="Nombre del contacto"
            className={inputClass}
          />
        </div>

        <div>
          <label
            htmlFor={`${testIdPrefix}-phone`}
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            Teléfono / Celular
          </label>
          <input
            id={`${testIdPrefix}-phone`}
            data-testid={`${testIdPrefix}-phone`}
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+593 99 123 4567"
            className={`${inputClass} tabular-nums`}
          />
        </div>

        <div className="sm:col-span-2">
          <div className="flex items-center justify-between gap-2 mb-1">
            <label
              htmlFor={`${testIdPrefix}-address`}
              className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              Dirección del cliente
            </label>
            {currentGpsAddress && currentGpsAddress !== address && (
              <button
                type="button"
                onClick={() => setAddress(currentGpsAddress)}
                className="text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <MapPin className="w-3 h-3" />
                <span>Usar ubicación GPS actual</span>
              </button>
            )}
          </div>
          <input
            id={`${testIdPrefix}-address`}
            data-testid={`${testIdPrefix}-address`}
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Dirección exacta del local"
            className={inputClass}
          />
        </div>
      </div>

      {errorMsg && (
        <p
          role="alert"
          className="text-xs text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </p>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="button"
          data-testid={`${testIdPrefix}-save-btn`}
          onClick={handleSave}
          className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Guardar datos del cliente</span>
        </button>
      </div>
    </section>
  );
};
