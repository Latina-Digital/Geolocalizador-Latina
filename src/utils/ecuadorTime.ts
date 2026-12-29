/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Utilidad canónica de Fecha y Hora para Ecuador (`America/Guayaquil`, UTC-5).
 * Garantiza que:
 * - Todos los envíos a LatinaWebApi (`FechaDispositivo`, `timestamp`, `fechaCheckIn`, `fechaCheckOut`)
 *   usen hora local real de Ecuador en formato ISO-8601 con offset explícito: `YYYY-MM-DDTHH:mm:ss-05:00`.
 * - Las fechas devueltas por SQL Server / IIS sin zona horaria (ej. `2026-12-18T10:30:00`)
 *   se interpreten como hora de Ecuador (`-05:00`) y jamás generen desfases de +5 horas.
 * - Todas las horas visibles en pantalla (mapa, bitácora, tabla de usuarios, tooltips)
 *   se formateen consistentemente en `America/Guayaquil` (`es-EC`).
 */

export const ECUADOR_TIME_ZONE = 'America/Guayaquil';
export const ECUADOR_UTC_OFFSET = '-05:00';

const NAIVE_SQL_DATETIME_REGEX =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,7})?)$/;
const HAS_EXPLICIT_TZ_REGEX = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

const ecuadorPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: ECUADOR_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/**
 * Convierte cualquier valor de fecha/hora a milisegundos epoch.
 * Si recibe una cadena ISO/SQL sin sufijo de zona horaria (ej. `2026-12-18T10:30:00`
 * o `2026-12-18 10:30:00`), la interpreta explícitamente en hora de Ecuador (`-05:00`).
 */
export function parseTimestampAsEcuadorMs(
  input?: Date | number | string | null
): number {
  if (input === null || input === undefined) return Number.NaN;
  if (input instanceof Date) {
    return input.getTime();
  }
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : Number.NaN;
  }

  const trimmed = String(input).trim();
  if (!trimmed) return Number.NaN;

  // Cadena con fecha/hora de SQL Server sin offset explícito -> interpretar en Ecuador UTC-5
  if (!HAS_EXPLICIT_TZ_REGEX.test(trimmed)) {
    const naiveMatch = NAIVE_SQL_DATETIME_REGEX.exec(trimmed);
    if (naiveMatch) {
      const datePart = naiveMatch[1];
      let timePart = naiveMatch[2];
      // Completar segundos si viene solo HH:mm
      if (/^\d{2}:\d{2}$/.test(timePart)) {
        timePart = `${timePart}:00`;
      }
      // Recortar fracciones mayores a 3 dígitos (SQL datetime2 envía hasta 7 dígitos)
      timePart = timePart.replace(/(\.\d{3})\d+$/, '$1');
      return Date.parse(`${datePart}T${timePart}${ECUADOR_UTC_OFFSET}`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return Date.parse(`${trimmed}T00:00:00${ECUADOR_UTC_OFFSET}`);
    }
  }

  // Recortar fracciones mayores a 3 dígitos si trae offset o Z
  const normalized = trimmed.replace(/(\.\d{3})\d+(?=[zZ]|[+-]\d{2}:?\d{2}$)/, '$1');
  return Date.parse(normalized);
}

/**
 * Devuelve el timestamp en hora local real de Ecuador (`America/Guayaquil`)
 * con formato exacto `YYYY-MM-DDTHH:mm:ss-05:00`.
 * NUNCA devuelve UTC con sufijo `Z`.
 */
export function formatEcuadorLocalIso(input: Date | number | string = new Date()): string {
  const ms = parseTimestampAsEcuadorMs(input);
  const safeDate = Number.isFinite(ms) ? new Date(ms) : new Date();

  const parts = ecuadorPartsFormatter.formatToParts(safeDate);
  let year = '1970';
  let month = '01';
  let day = '01';
  let hour = '00';
  let minute = '00';
  let second = '00';

  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = part.value;
        break;
      case 'month':
        month = part.value;
        break;
      case 'day':
        day = part.value;
        break;
      case 'hour':
        hour = part.value === '24' ? '00' : part.value;
        break;
      case 'minute':
        minute = part.value;
        break;
      case 'second':
        second = part.value;
        break;
      default:
        break;
    }
  }

  return `${year}-${month}-${day}T${hour}:${minute}:${second}${ECUADOR_UTC_OFFSET}`;
}

/**
 * Normaliza una fecha entrante al formato canónico de Ecuador `YYYY-MM-DDTHH:mm:ss-05:00`.
 */
export function normalizeToEcuadorLocalIso(
  input?: Date | number | string | null,
  fallback: Date = new Date()
): string {
  const ms = parseTimestampAsEcuadorMs(input);
  return formatEcuadorLocalIso(Number.isFinite(ms) ? ms : fallback);
}

/**
 * Devuelve la fecha actual (o de `date`) en zona horaria de Ecuador (`YYYY-MM-DD`).
 * Evita que después de las 19:00 hora Ecuador se salte al día siguiente por usar UTC.
 */
export function getEcuadorTodayDateString(date: Date | number | string = new Date()): string {
  return formatEcuadorLocalIso(date).slice(0, 10);
}

/**
 * Formatea una fecha/hora en `HH:mm` (24h) en zona horaria `America/Guayaquil` (`es-EC`).
 */
export function formatEcuadorTimeHHMM(
  input?: Date | number | string | null,
  fallback: string = '--:--'
): string {
  const ms = parseTimestampAsEcuadorMs(input);
  if (!Number.isFinite(ms)) return fallback;
  try {
    return new Date(ms).toLocaleTimeString('es-EC', {
      timeZone: ECUADOR_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return formatEcuadorLocalIso(ms).slice(11, 16);
  }
}

/**
 * Formatea una fecha/hora en `HH:mm:ss` (24h) en zona horaria `America/Guayaquil` (`es-EC`).
 */
export function formatEcuadorTimeHHMMSS(
  input?: Date | number | string | null,
  fallback: string = '--:--:--'
): string {
  const ms = parseTimestampAsEcuadorMs(input);
  if (!Number.isFinite(ms)) return fallback;
  try {
    return new Date(ms).toLocaleTimeString('es-EC', {
      timeZone: ECUADOR_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return formatEcuadorLocalIso(ms).slice(11, 19);
  }
}

/**
 * Formatea una fecha/hora compacta en `America/Guayaquil` (`es-EC`), ej. `18/12 10:42`.
 */
export function formatEcuadorDateTimeShort(
  input?: Date | number | string | null,
  fallback: string = '--'
): string {
  const ms = parseTimestampAsEcuadorMs(input);
  if (!Number.isFinite(ms)) return fallback;
  try {
    return new Date(ms).toLocaleString('es-EC', {
      timeZone: ECUADOR_TIME_ZONE,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    const iso = formatEcuadorLocalIso(ms);
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`;
  }
}

/**
 * Extrae etiqueta corta de dispositivo (`iPhone`, `Android`, `Windows`, `Mac`, `Web`)
 * para marcadores en vivo del mapa y tablas de monitoreo.
 */
export function formatShortDeviceKind(
  tipoDispositivo?: string | null,
  dispositivo?: string | null
): 'iPhone' | 'Android' | 'Windows' | 'Mac' | 'Web' {
  const hint = `${tipoDispositivo || ''} ${dispositivo || ''}`.toLowerCase();
  if (/iphone|ipad|ipod|ios/.test(hint)) return 'iPhone';
  if (/android/.test(hint)) return 'Android';
  if (/windows|win32|win64/.test(hint)) return 'Windows';
  if (/mac|darwin/.test(hint)) return 'Mac';
  return 'Web';
}
