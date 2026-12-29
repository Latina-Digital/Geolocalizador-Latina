/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Hub Único de Geolocalización (`SharedGeolocationHub`)
 * Garantiza que exista como máximo UN SOLO `navigator.geolocation.watchPosition`
 * activo por sesión, compartido por `LiveLocationService`, `MapTracker` y `App.tsx`.
 * - Aplica filtro anti-ruido estricto (`accuracy <= 80m`, descarta `(0, 0)` y NaN/fuera de rango).
 * - Libera automáticamente `clearWatch()` cuando no quedan suscriptores activos.
 * - Soporta inyección de `Geolocation` para pruebas unitarias determinísticas.
 */

import { isValidGeoCoordinate } from '../utils/geoCoordinateGuard';
import { formatEcuadorLocalIso } from '../utils/ecuadorTime';

export const DEFAULT_MAX_GPS_ACCURACY_METERS = 80;
export const DEFAULT_WATCH_MAXIMUM_AGE_MS = 5000;
export const DEFAULT_WATCH_TIMEOUT_MS = 15000;

export interface SharedGeolocationSample {
  lat: number;
  lng: number;
  accuracy: number;
  altitudeAccuracy: number | null;
  speedMps: number | null;
  speedKmh: number;
  heading: number | null;
  timestampMs: number;
  timestampIso: string;
  rawPosition?: GeolocationPosition;
}

export interface SharedGeolocationSubscriber {
  id?: string;
  maxAccuracyMeters?: number;
  onPosition: (sample: SharedGeolocationSample) => void;
  onRejectedNoise?: (info: { lat: number; lng: number; accuracy: number; reason: 'INVALID_COORDS' | 'HIGH_NOISE_ACCURACY' }) => void;
  onError?: (error: Pick<GeolocationPositionError, 'code' | 'message'>) => void;
}

export interface GeolocationApiLike {
  watchPosition: (
    successCallback: PositionCallback,
    errorCallback?: PositionErrorCallback | null,
    options?: PositionOptions
  ) => number;
  clearWatch: (watchId: number) => void;
  getCurrentPosition?: (
    successCallback: PositionCallback,
    errorCallback?: PositionErrorCallback | null,
    options?: PositionOptions
  ) => void;
}

export function isAcceptedGpsReading(
  lat: number,
  lng: number,
  accuracy: number | null | undefined,
  maxAccuracyMeters: number = DEFAULT_MAX_GPS_ACCURACY_METERS
): { accepted: boolean; reason: 'OK' | 'INVALID_COORDS' | 'HIGH_NOISE_ACCURACY'; safeAccuracy: number } {
  if (!isValidGeoCoordinate({ lat, lng })) {
    return { accepted: false, reason: 'INVALID_COORDS', safeAccuracy: 0 };
  }
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) {
    return { accepted: false, reason: 'INVALID_COORDS', safeAccuracy: 0 };
  }
  const safeAccuracy =
    typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 10;
  if (safeAccuracy > maxAccuracyMeters) {
    return { accepted: false, reason: 'HIGH_NOISE_ACCURACY', safeAccuracy };
  }
  return { accepted: true, reason: 'OK', safeAccuracy };
}

export class SharedGeolocationHub {
  private readonly subscribers = new Set<SharedGeolocationSubscriber>();
  private watchId: number | null = null;
  private lastSample: SharedGeolocationSample | null = null;
  private lastEmitAtMs: number = 0;
  private refreshInFlight: boolean = false;
  private readonly customGeoApi?: GeolocationApiLike;
  private readonly defaultMaxAccuracyMeters: number;

  constructor(options?: {
    geolocationApi?: GeolocationApiLike;
    defaultMaxAccuracyMeters?: number;
  }) {
    this.customGeoApi = options?.geolocationApi;
    this.defaultMaxAccuracyMeters =
      options?.defaultMaxAccuracyMeters ?? DEFAULT_MAX_GPS_ACCURACY_METERS;
  }

  private getGeoApi(): GeolocationApiLike | null {
    if (this.customGeoApi) return this.customGeoApi;
    if (
      typeof navigator !== 'undefined' &&
      navigator.geolocation &&
      typeof navigator.geolocation.watchPosition === 'function'
    ) {
      return navigator.geolocation;
    }
    return null;
  }

  public getSubscriberCount(): number {
    return this.subscribers.size;
  }

  public isWatching(): boolean {
    return this.watchId !== null;
  }

  public getLastAcceptedSample(): SharedGeolocationSample | null {
    return this.lastSample ? { ...this.lastSample } : null;
  }

  public getLastEmitAtMs(): number {
    return this.lastEmitAtMs;
  }

  /**
   * Fuerza una lectura puntual mediante `getCurrentPosition` cuando `watchPosition`
   * no emitió recientemente (heartbeat de 15s, retorno desde WhatsApp/bloqueo o reconexión).
   */
  public requestFreshPosition(): boolean {
    if (this.refreshInFlight) return false;
    const geo = this.getGeoApi();
    if (!geo || typeof geo.getCurrentPosition !== 'function') return false;
    this.refreshInFlight = true;
    try {
      geo.getCurrentPosition(
        (pos) => {
          this.refreshInFlight = false;
          this.handlePosition(pos);
        },
        (err) => {
          this.refreshInFlight = false;
          this.handleError(err);
        },
        {
          enableHighAccuracy: true,
          maximumAge: DEFAULT_WATCH_MAXIMUM_AGE_MS,
          timeout: DEFAULT_WATCH_TIMEOUT_MS,
        }
      );
      return true;
    } catch (err: any) {
      this.refreshInFlight = false;
      this.handleError({
        code: 2,
        message: err?.message || 'No se pudo refrescar getCurrentPosition',
      });
      return false;
    }
  }

  public subscribe(subscriber: SharedGeolocationSubscriber): () => void {
    this.subscribers.add(subscriber);

    // Emitir la última muestra válida reciente (<= 30s) si ya existe
    if (
      this.lastSample &&
      Date.now() - this.lastSample.timestampMs <= 30_000 &&
      this.lastSample.accuracy <= (subscriber.maxAccuracyMeters ?? this.defaultMaxAccuracyMeters)
    ) {
      try {
        subscriber.onPosition({ ...this.lastSample });
      } catch {
        // Aislar fallos de un suscriptor
      }
    }

    this.ensureWatcherStarted();

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      this.subscribers.delete(subscriber);
      if (this.subscribers.size === 0) {
        this.stopWatcher();
      }
    };
  }

  private ensureWatcherStarted(): void {
    if (this.watchId !== null) return;
    const geo = this.getGeoApi();
    if (!geo) return;

    try {
      this.watchId = geo.watchPosition(
        (pos) => this.handlePosition(pos),
        (err) => this.handleError(err),
        {
          enableHighAccuracy: true,
          timeout: DEFAULT_WATCH_TIMEOUT_MS,
          maximumAge: DEFAULT_WATCH_MAXIMUM_AGE_MS,
        }
      );
    } catch (err: any) {
      this.watchId = null;
      this.handleError({
        code: 2,
        message: err?.message || 'No se pudo iniciar watchPosition',
      });
    }
  }

  private stopWatcher(): void {
    if (this.watchId === null) return;
    const idToClear = this.watchId;
    this.watchId = null;
    this.refreshInFlight = false;
    const geo = this.getGeoApi();
    if (geo && typeof geo.clearWatch === 'function') {
      try {
        geo.clearWatch(idToClear);
      } catch {
        // Ignore clearWatch errors
      }
    }
  }

  private handlePosition(position: GeolocationPosition): void {
    if (!position?.coords) return;
    const { latitude, longitude, accuracy, altitudeAccuracy, speed, heading } = position.coords;

    const baseCheck = isAcceptedGpsReading(
      latitude,
      longitude,
      accuracy,
      this.defaultMaxAccuracyMeters
    );

    if (!baseCheck.accepted) {
      for (const sub of this.subscribers) {
        try {
          sub.onRejectedNoise?.({
            lat: latitude,
            lng: longitude,
            accuracy: baseCheck.safeAccuracy,
            reason: baseCheck.reason === 'INVALID_COORDS' ? 'INVALID_COORDS' : 'HIGH_NOISE_ACCURACY',
          });
        } catch {
          // noop
        }
      }
      return;
    }

    const speedMps =
      typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? speed : null;
    const speedKmh = speedMps !== null ? Number((speedMps * 3.6).toFixed(1)) : 0;
    const cleanHeading =
      typeof heading === 'number' && Number.isFinite(heading) ? heading : null;
    const ts =
      typeof position.timestamp === 'number' && Number.isFinite(position.timestamp) && position.timestamp > 0
        ? position.timestamp
        : Date.now();

    const sample: SharedGeolocationSample = {
      lat: latitude,
      lng: longitude,
      accuracy: baseCheck.safeAccuracy,
      altitudeAccuracy:
        typeof altitudeAccuracy === 'number' && Number.isFinite(altitudeAccuracy)
          ? altitudeAccuracy
          : null,
      speedMps,
      speedKmh,
      heading: cleanHeading,
      timestampMs: ts,
      timestampIso: formatEcuadorLocalIso(ts),
      rawPosition: position,
    };

    this.lastSample = sample;
    this.lastEmitAtMs = Date.now();

    for (const sub of this.subscribers) {
      const subMaxAcc = sub.maxAccuracyMeters ?? this.defaultMaxAccuracyMeters;
      if (sample.accuracy > subMaxAcc) {
        try {
          sub.onRejectedNoise?.({
            lat: sample.lat,
            lng: sample.lng,
            accuracy: sample.accuracy,
            reason: 'HIGH_NOISE_ACCURACY',
          });
        } catch {
          // noop
        }
        continue;
      }
      try {
        sub.onPosition(sample);
      } catch {
        // Aislar fallos entre suscriptores
      }
    }
  }

  private handleError(error: Pick<GeolocationPositionError, 'code' | 'message'>): void {
    for (const sub of this.subscribers) {
      try {
        sub.onError?.(error);
      } catch {
        // noop
      }
    }
  }

  public resetForTests(): void {
    this.subscribers.clear();
    this.stopWatcher();
    this.lastSample = null;
    this.lastEmitAtMs = 0;
    this.refreshInFlight = false;
  }
}

export const sharedGeolocationHub = new SharedGeolocationHub();
