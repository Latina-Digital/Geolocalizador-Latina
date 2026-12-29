/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Servicio corporativo de envío del Recibo Oficial de Cobranza PDF por WhatsApp
 * para GEO LATINA — Industrial Latina S.A.
 *
 * Soporta:
 * 1. Normalización inteligente de teléfonos de Ecuador (+593) y detección de líneas fijas.
 * 2. Plantilla corporativa estructurada con todos los datos exactos del cobro.
 * 3. Flujo adaptativo Móvil (Web Share API con archivo PDF real) vs. Escritorio (descarga + wa.me).
 * 4. Punto de extensión documentado `enviarPorWhatsAppCloudAPI` controlado desde Conexiones TIC / API.
 */

import {
  CollectionReceiptPayload,
  formatCheckTypeLabel,
  formatPaymentMethodLabel,
  generateCollectionReceiptPdfAsset,
  triggerPdfBlobDownload,
} from './collectionReceiptPdfEngine';
import {
  LatinaSysConfig,
  buildApiUrl,
  loadSysConfig,
} from './latinaApiEngine';

export type EcuadorPhoneStatus = 'EMPTY' | 'LANDLINE' | 'VALID_MOBILE' | 'INVALID_FORMAT';

export interface NormalizedEcuadorPhoneResult {
  rawInput: string;
  digitsOnly: string;
  /** Dígitos internacionales listos para wa.me / Cloud API (ej: 593991234567) */
  normalizedDigits: string;
  /** Formato legible corporativo (ej: +593 99 123 4567) */
  displayFormatted: string;
  status: EcuadorPhoneStatus;
  isLandline: boolean;
  isMobileValid: boolean;
  /** Etiqueta de advertencia ámbar si es vacío o teléfono fijo */
  warningMessage: string | null;
}

export const LANDLINE_WARNING_LABEL =
  'Teléfono fijo detectado — ingrese celular WhatsApp';

/**
 * Normaliza un número telefónico ecuatoriano para WhatsApp (+593):
 * - Limpia espacios, guiones, paréntesis, signo '+' y símbolos.
 * - Si empieza con "09" (10 dígitos) -> convierte automáticamente a "5939...".
 * - Si empieza con "59309" (13 dígitos) -> corrige a "5939...".
 * - Si empieza con "9" (9 dígitos) -> convierte a "5939...".
 * - Detecta teléfonos fijos de Ecuador (02..07 o 5932..5937) o vacíos.
 */
export function normalizeEcuadorWhatsAppPhone(rawInput: string | undefined | null): NormalizedEcuadorPhoneResult {
  const raw = (rawInput || '').trim();
  const digits = raw.replace(/\D+/g, '');

  if (!digits) {
    return {
      rawInput: raw,
      digitsOnly: '',
      normalizedDigits: '',
      displayFormatted: '',
      status: 'EMPTY',
      isLandline: false,
      isMobileValid: false,
      warningMessage: LANDLINE_WARNING_LABEL,
    };
  }

  // Detección de teléfono fijo Ecuador:
  // Códigos de área fijos Ecuador: 02 (Pichincha/Sierra Norte), 03 (Sierra Centro),
  // 04 (Guayas/Santa Elena), 05 (Galápagos/Manabí/Los Ríos), 06 (Esmeraldas/Oriente), 07 (Azuay/El Oro/Loja).
  const isEcLandlineWithZero = /^0[2-7]\d{6,8}$/.test(digits);
  const isEcLandlineWith593 = /^5930?[2-7]\d{6,8}$/.test(digits);
  const isShortLocalLandline = /^[2-7]\d{6}$/.test(digits); // 7 dígitos locales Guayaquil/Quito

  if (isEcLandlineWithZero || isEcLandlineWith593 || isShortLocalLandline) {
    return {
      rawInput: raw,
      digitsOnly: digits,
      normalizedDigits: '',
      displayFormatted: raw,
      status: 'LANDLINE',
      isLandline: true,
      isMobileValid: false,
      warningMessage: LANDLINE_WARNING_LABEL,
    };
  }

  // Móvil Ecuador: 09XXXXXXXX (10 dígitos) -> 5939XXXXXXXX
  if (/^09\d{8}$/.test(digits)) {
    const normalized = `593${digits.slice(1)}`;
    return {
      rawInput: raw,
      digitsOnly: digits,
      normalizedDigits: normalized,
      displayFormatted: formatInternationalEcMobile(normalized),
      status: 'VALID_MOBILE',
      isLandline: false,
      isMobileValid: true,
      warningMessage: null,
    };
  }

  // Móvil Ecuador con prefijo 59309XXXXXXXX (13 dígitos) -> 5939XXXXXXXX
  if (/^59309\d{8}$/.test(digits)) {
    const normalized = `593${digits.slice(4)}`;
    return {
      rawInput: raw,
      digitsOnly: digits,
      normalizedDigits: normalized,
      displayFormatted: formatInternationalEcMobile(normalized),
      status: 'VALID_MOBILE',
      isLandline: false,
      isMobileValid: true,
      warningMessage: null,
    };
  }

  // Móvil Ecuador ya normalizado: 5939XXXXXXXX (12 dígitos)
  if (/^5939\d{8}$/.test(digits)) {
    return {
      rawInput: raw,
      digitsOnly: digits,
      normalizedDigits: digits,
      displayFormatted: formatInternationalEcMobile(digits),
      status: 'VALID_MOBILE',
      isLandline: false,
      isMobileValid: true,
      warningMessage: null,
    };
  }

  // Móvil Ecuador sin cero inicial: 9XXXXXXXX (9 dígitos) -> 5939XXXXXXXX
  if (/^9\d{8}$/.test(digits)) {
    const normalized = `593${digits}`;
    return {
      rawInput: raw,
      digitsOnly: digits,
      normalizedDigits: normalized,
      displayFormatted: formatInternationalEcMobile(normalized),
      status: 'VALID_MOBILE',
      isLandline: false,
      isMobileValid: true,
      warningMessage: null,
    };
  }

  // Número internacional válido genérico (10 a 15 dígitos, distinto de fijo EC)
  if (digits.length >= 10 && digits.length <= 15 && !digits.startsWith('593')) {
    return {
      rawInput: raw,
      digitsOnly: digits,
      normalizedDigits: digits,
      displayFormatted: `+${digits}`,
      status: 'VALID_MOBILE',
      isLandline: false,
      isMobileValid: true,
      warningMessage: null,
    };
  }

  return {
    rawInput: raw,
    digitsOnly: digits,
    normalizedDigits: '',
    displayFormatted: raw,
    status: 'INVALID_FORMAT',
    isLandline: false,
    isMobileValid: false,
    warningMessage: 'Ingrese un celular WhatsApp válido (ej: 0991234567 o +593 99 123 4567).',
  };
}

function formatInternationalEcMobile(normalized12: string): string {
  // 593991234567 -> +593 99 123 4567
  if (/^5939\d{8}$/.test(normalized12)) {
    return `+593 ${normalized12.slice(3, 5)} ${normalized12.slice(5, 8)} ${normalized12.slice(8)}`;
  }
  return `+${normalized12}`;
}

function formatMoneyUsd(amount: number): string {
  return Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatBankLabel(bankName: string): string {
  const clean = bankName.trim();
  return /^banco\b/i.test(clean) ? clean : `Banco ${clean}`;
}

/**
 * Construye el resumen del detalle de pago condicional (Banco / Referencia SPI / N° Cheque y Fecha).
 */
export function buildPaymentDetailSummary(payload: CollectionReceiptPayload): string | null {
  if (payload.paymentMethod === 'TRANSFERENCIA') {
    const parts: string[] = [];
    if (payload.bankName?.trim()) parts.push(formatBankLabel(payload.bankName));
    if (payload.referenceOrReceiptNumber?.trim()) {
      parts.push(`Ref./Comprobante ${payload.referenceOrReceiptNumber.trim()}`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  if (payload.paymentMethod === 'CHEQUE') {
    const parts: string[] = [];
    if (payload.bankName?.trim()) parts.push(formatBankLabel(payload.bankName));
    if (payload.checkNumber?.trim()) parts.push(`Cheque N° ${payload.checkNumber.trim()}`);
    if (payload.checkDate?.trim()) {
      parts.push(`Fecha ${payload.checkDate.trim()} (${formatCheckTypeLabel(payload.checkType)})`);
    }
    if (payload.referenceOrReceiptNumber?.trim()) {
      parts.push(`Comp./Ret. ${payload.referenceOrReceiptNumber.trim()}`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  if (payload.referenceOrReceiptNumber?.trim()) {
    return `Comprobante interno / Retención: ${payload.referenceOrReceiptNumber.trim()}`;
  }

  return null;
}

/**
 * Genera la plantilla exacta del mensaje corporativo de WhatsApp para Industrial Latina.
 */
export function buildWhatsAppReceiptMessage(
  payload: CollectionReceiptPayload,
  contactName?: string
): string {
  const recipientName = (contactName || '').trim() || payload.clientName;
  const paymentMethodLabel = formatPaymentMethodLabel(payload.paymentMethod);
  const paymentDetail = buildPaymentDetailSummary(payload);
  const formattedDate = payload.registeredAtLabel.slice(0, 16); // DD/MM/YYYY HH:mm

  const lines: string[] = [
    `Estimado/a *${recipientName}*,`,
    `*INDUSTRIAL LATINA* le confirma el registro de su cobranza:`,
    '',
    `• *Recibo N°:* ${payload.receiptNumber}`,
    `• *Factura:* ${payload.invoiceNumber}`,
    `• *Fecha:* ${formattedDate}`,
    `• *Monto Recibido:* $${formatMoneyUsd(payload.paidAmountUsd)} USD`,
    `• *Forma de Pago:* ${paymentMethodLabel}`,
  ];

  if (paymentDetail) {
    lines.push(`• *Detalle de Pago:* ${paymentDetail}`);
  }

  lines.push(
    `• *Nuevo Saldo Pendiente:* $${formatMoneyUsd(payload.newPendingBalanceUsd)} USD`,
    `• *Ejecutivo:* ${payload.executiveName}`,
    '',
    `Adjunto remitimos su *Recibo Oficial de Cobranza en formato PDF*.`,
    `_Todo pago está sujeto a verificación por el departamento de Cobranza de Industrial Latina._`
  );

  return lines.join('\n');
}

/**
 * Construye el enlace oficial `https://wa.me/[NUMERO_593]?text=[MENSAJE_CODIFICADO]`.
 */
export function buildWhatsAppWebUrl(normalizedPhone593: string, message: string): string {
  const cleanDigits = normalizedPhone593.replace(/\D+/g, '');
  return `https://wa.me/${cleanDigits}?text=${encodeURIComponent(message)}`;
}

export interface WhatsAppCloudApiResult {
  ok: boolean;
  skipped?: boolean;
  provider?: 'LATINA_WEB_API' | 'META_CLOUD_API';
  endpointUrl?: string;
  messageId?: string;
  httpStatus?: number;
  error?: string;
}

/**
 * PREPARACIÓN PARA ENVÍO AUTOMÁTICO FUTURO (API):
 * Envía el PDF del recibo directamente al cliente sin abrir WhatsApp Web cuando el área de TIC
 * habilite y configure el endpoint de WhatsApp en `Conexiones TIC / API` (`geolatina_sys_config`).
 *
 * Compatible con:
 * - Proxy corporativo IIS `LatinaWebApi` (ej: `POST /api/WhatsApp/EnviarReciboPdf` en `multipart/form-data`)
 * - Meta WhatsApp Business Cloud API (subida de media + envío de documento PDF)
 *
 * @param telefono Número normalizado internacional sin '+' (ej: "593991234567")
 * @param pdfBlob Archivo PDF generado como Blob (`application/pdf`)
 * @param datosRecibo Datos estructurados del Recibo Oficial de Cobranza
 * @param options Configuración TIC opcional y nombre de contacto
 */
export async function enviarPorWhatsAppCloudAPI(
  telefono: string,
  pdfBlob: Blob,
  datosRecibo: CollectionReceiptPayload,
  options?: {
    contactName?: string;
    filename?: string;
    sysConfig?: LatinaSysConfig;
  }
): Promise<WhatsAppCloudApiResult> {
  const cfg = options?.sysConfig || loadSysConfig();
  const enabled = Boolean(cfg.whatsappCloudApiEnabled);
  const endpoint = (cfg.whatsappCloudApiEndpoint || '').trim();
  const provider = cfg.whatsappCloudApiProvider || 'LATINA_WEB_API';

  if (!enabled || !endpoint) {
    return {
      ok: false,
      skipped: true,
      provider,
      error: 'WhatsApp Cloud API desactivado o sin endpoint configurado en Conexiones TIC / API.',
    };
  }

  const normalized = normalizeEcuadorWhatsAppPhone(telefono);
  if (!normalized.isMobileValid) {
    return {
      ok: false,
      skipped: false,
      provider,
      error: normalized.warningMessage || 'Número de WhatsApp inválido para envío vía API.',
    };
  }

  const isBrowser = typeof window !== 'undefined';
  const normalizedRelativeEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const useLocalWhatsAppProxy =
    isBrowser && !/^https?:\/\//i.test(endpoint) && normalizedRelativeEndpoint.startsWith('/api/');
  const targetUrl = /^https?:\/\//i.test(endpoint)
    ? endpoint
    : useLocalWhatsAppProxy
    ? normalizedRelativeEndpoint
    : buildApiUrl(cfg.baseUrl, endpoint);

  const message = buildWhatsAppReceiptMessage(datosRecibo, options?.contactName);
  const filename =
    options?.filename ||
    `Recibo_Cobranza_${datosRecibo.invoiceNumber.replace(/[^A-Za-z0-9_-]+/g, '-')}_${datosRecibo.registeredDateIso.replace(/-/g, '')}.pdf`;

  const formData = new FormData();
  formData.append('telefono', normalized.normalizedDigits);
  formData.append('mensaje', message);
  formData.append('reciboNumero', datosRecibo.receiptNumber);
  formData.append('facturaNumero', datosRecibo.invoiceNumber);
  formData.append('clienteRazonSocial', datosRecibo.clientName);
  formData.append('montoCobradoUsd', String(datosRecibo.paidAmountUsd));
  formData.append('formaPago', datosRecibo.paymentMethod);
  formData.append('provider', provider);
  if (cfg.whatsappCloudApiPhoneNumberId?.trim()) {
    formData.append('phoneNumberId', cfg.whatsappCloudApiPhoneNumberId.trim());
  }
  formData.append('datosReciboJson', JSON.stringify(datosRecibo));
  formData.append('archivoPdf', pdfBlob, filename);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (useLocalWhatsAppProxy && cfg.baseUrl?.trim()) {
    headers['x-syspro-target-base'] = cfg.baseUrl.trim().replace(/\/+$/, '');
  }
  if (cfg.apiKey?.trim()) {
    const cleanKey = cfg.apiKey.trim();
    headers['X-API-KEY'] = cleanKey;
    if (cfg.authHeaderType === 'Authorization-Bearer' || cfg.authHeaderType === 'Both') {
      headers['Authorization'] = `Bearer ${cleanKey}`;
    }
    if (cfg.authHeaderType === 'X-Latina-ApiKey' || cfg.authHeaderType === 'Both') {
      headers['X-Latina-ApiKey'] = cleanKey;
    }
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(3000, cfg.timeoutMs || 10000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: formData,
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        skipped: false,
        provider,
        endpointUrl: targetUrl,
        httpStatus: response.status,
        error: `El servidor respondió HTTP ${response.status} al intentar enviar por WhatsApp Cloud API.`,
      };
    }

    let messageId: string | undefined;
    try {
      const json = (await response.json()) as { messageId?: string; id?: string; messages?: Array<{ id?: string }> };
      messageId = json?.messageId || json?.id || json?.messages?.[0]?.id;
    } catch {
      // Respuesta sin JSON estructurado pero HTTP 2xx
    }

    return {
      ok: true,
      skipped: false,
      provider,
      endpointUrl: targetUrl,
      httpStatus: response.status,
      messageId,
    };
  } catch (err: any) {
    return {
      ok: false,
      skipped: false,
      provider,
      endpointUrl: targetUrl,
      error: err?.message || 'Error de red al invocar WhatsApp Cloud API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export type WhatsAppDeliveryChannel = 'CLOUD_API' | 'WEB_SHARE_MOBILE' | 'WHATSAPP_WEB_DESKTOP';

export interface SendWhatsAppReceiptResult {
  ok: boolean;
  channel?: WhatsAppDeliveryChannel;
  filename?: string;
  normalizedPhone?: string;
  displayPhone?: string;
  waUrl?: string;
  message?: string;
  confirmationAlertText?: string;
  error?: string;
}

/**
 * Abre una URL externa en una nueva pestaña mediante enlace programático seguro
 * (evita bloqueos de `window.open` dentro de iframes embebidos).
 */
function openExternalLinkInNewTab(url: string): void {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

/**
 * Flujo inteligente completo de envío del Recibo Oficial de Cobranza PDF por WhatsApp:
 * 1. Valida y normaliza el número ecuatoriano (+593).
 * 2. Genera el PDF como `File` (`Recibo_Cobranza_[N_Factura]_[YYYYMMDD].pdf`, `application/pdf`).
 * 3. Si `WhatsApp Cloud API` está habilitado en Conexiones TIC / API -> intenta envío directo por API.
 * 4. MODO MÓVIL / MÓVIL AGENTE: si `navigator.canShare({ files: [pdfFile] })` -> invoca `navigator.share`.
 *    Si el usuario cancela o no está soportado -> pasa automáticamente al modo escritorio.
 * 5. MODO ESCRITORIO / FALLBACK WEB: descarga el PDF (si aún no se descargó), abre `https://wa.me/...`
 *    en nueva pestaña y retorna el texto exacto para la alerta persistente.
 */
export async function sendCollectionReceiptViaWhatsApp(params: {
  rawPhone: string;
  payload: CollectionReceiptPayload;
  contactName?: string;
  customLogoUrlOrBase64?: string;
  alreadyDownloadedPdf?: boolean;
  sysConfig?: LatinaSysConfig;
}): Promise<SendWhatsAppReceiptResult> {
  const normalized = normalizeEcuadorWhatsAppPhone(params.rawPhone);
  if (!normalized.isMobileValid || !normalized.normalizedDigits) {
    return {
      ok: false,
      error:
        normalized.warningMessage ||
        'Ingrese un número celular WhatsApp válido antes de enviar el recibo.',
    };
  }

  const asset = await generateCollectionReceiptPdfAsset(
    params.payload,
    params.customLogoUrlOrBase64
  );
  const message = buildWhatsAppReceiptMessage(params.payload, params.contactName);
  const waUrl = buildWhatsAppWebUrl(normalized.normalizedDigits, message);
  const sysConfig = params.sysConfig || loadSysConfig();

  // 1. Intento automático por WhatsApp Cloud API si TIC lo tiene habilitado
  if (sysConfig.whatsappCloudApiEnabled && sysConfig.whatsappCloudApiEndpoint?.trim()) {
    const cloudResult = await enviarPorWhatsAppCloudAPI(
      normalized.normalizedDigits,
      asset.blob,
      params.payload,
      {
        contactName: params.contactName,
        filename: asset.filename,
        sysConfig,
      }
    );

    if (cloudResult.ok) {
      return {
        ok: true,
        channel: 'CLOUD_API',
        filename: asset.filename,
        normalizedPhone: normalized.normalizedDigits,
        displayPhone: normalized.displayFormatted,
        waUrl,
        message,
        confirmationAlertText: `Recibo ${asset.filename} enviado automáticamente por WhatsApp Business API a ${params.payload.clientName} (${normalized.displayFormatted}).`,
      };
    }
  }

  // 2. MODO MÓVIL / MÓVIL AGENTE: Web Share API con archivo PDF real
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const canUseWebShareFiles = Boolean(
    nav &&
      typeof nav.share === 'function' &&
      typeof nav.canShare === 'function' &&
      (() => {
        try {
          return nav.canShare({ files: [asset.file] });
        } catch {
          return false;
        }
      })()
  );

  if (canUseWebShareFiles && nav) {
    try {
      await nav.share({
        title: `Recibo de Cobranza ${params.payload.receiptNumber} — Industrial Latina`,
        text: message,
        files: [asset.file],
      });

      return {
        ok: true,
        channel: 'WEB_SHARE_MOBILE',
        filename: asset.filename,
        normalizedPhone: normalized.normalizedDigits,
        displayPhone: normalized.displayFormatted,
        waUrl,
        message,
        confirmationAlertText: `Recibo ${asset.filename} compartido directamente desde el dispositivo hacia WhatsApp para ${params.payload.clientName} (${normalized.displayFormatted}).`,
      };
    } catch {
      // Si el usuario cancela o el SO móvil rechaza compartir archivos, pasa automáticamente al modo escritorio
    }
  }

  // 3. MODO ESCRITORIO / FALLBACK WEB
  if (!params.alreadyDownloadedPdf) {
    triggerPdfBlobDownload(asset.blob, asset.filename);
  }
  openExternalLinkInNewTab(waUrl);

  return {
    ok: true,
    channel: 'WHATSAPP_WEB_DESKTOP',
    filename: asset.filename,
    normalizedPhone: normalized.normalizedDigits,
    displayPhone: normalized.displayFormatted,
    waUrl,
    message,
    confirmationAlertText: `Chat de WhatsApp abierto para ${params.payload.clientName} (${normalized.displayFormatted}). El archivo ${asset.filename} se descargó en tu equipo; solo arrástralo o adjúntalo en la conversación.`,
  };
}
