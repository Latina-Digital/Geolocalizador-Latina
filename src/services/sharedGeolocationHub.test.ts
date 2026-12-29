/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SharedGeolocationHub,
  SharedGeolocationSample,
  isAcceptedGpsReading,
} from './sharedGeolocationHub';

function createMockGeolocation() {
  let nextId = 1;
  let watchCount = 0;
  let clearCount = 0;
  let activeSuccess: PositionCallback | null = null;
  let activeError: PositionErrorCallback | null = null;
  const clearedIds: number[] = [];

  return {
    api: {
      watchPosition(
        success: PositionCallback,
        error?: PositionErrorCallback | null
      ): number {
        watchCount++;
        activeSuccess = success;
        activeError = error || null;
        return nextId++;
      },
      clearWatch(id: number): void {
        clearCount++;
        clearedIds.push(id);
        activeSuccess = null;
        activeError = null;
      },
    },
    emitPosition(coords: Partial<GeolocationCoordinates>, timestamp = Date.now()) {
      activeSuccess?.({
        coords: {
          latitude: -2.1709,
          longitude: -79.9224,
          accuracy: 8,
          altitude: null,
          altitudeAccuracy: 4,
          heading: 90,
          speed: 5,
          toJSON: () => ({}),
          ...coords,
        },
        timestamp,
        toJSON: () => ({}),
      } as GeolocationPosition);
    },
    emitError(code: number, message: string) {
      activeError?.({
        code,
        message,
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError);
    },
    getStats() {
      return { watchCount, clearCount, clearedIds };
    },
  };
}

test('isAcceptedGpsReading rejects (0,0), invalid coords, and >80m noise', () => {
  assert.equal(isAcceptedGpsReading(0, 0, 5).accepted, false);
  assert.equal(isAcceptedGpsReading(NaN, -79.9, 5).accepted, false);
  assert.equal(isAcceptedGpsReading(-2.17, -79.92, 50000).accepted, false);
  assert.equal(isAcceptedGpsReading(-2.17, -79.92, 81).reason, 'HIGH_NOISE_ACCURACY');
  assert.equal(isAcceptedGpsReading(-2.17, -79.92, 80).accepted, true);
  assert.equal(isAcceptedGpsReading(-2.17, -79.92, 6.5).accepted, true);
});

test('SharedGeolocationHub uses ONE single watchPosition for 3 subscribers and cleans up on 0', () => {
  const mock = createMockGeolocation();
  const hub = new SharedGeolocationHub({ geolocationApi: mock.api });

  const receivedA: SharedGeolocationSample[] = [];
  const receivedB: SharedGeolocationSample[] = [];
  const receivedC: SharedGeolocationSample[] = [];
  const rejectedA: string[] = [];

  const unsubA = hub.subscribe({
    id: 'liveLocation',
    onPosition: (s) => receivedA.push(s),
    onRejectedNoise: (info) => rejectedA.push(info.reason),
  });
  const unsubB = hub.subscribe({
    id: 'mapTracker',
    onPosition: (s) => receivedB.push(s),
  });
  const unsubC = hub.subscribe({
    id: 'appCore',
    onPosition: (s) => receivedC.push(s),
  });

  // Only ONE watchPosition started despite 3 subscribers
  assert.equal(mock.getStats().watchCount, 1);
  assert.equal(hub.getSubscriberCount(), 3);
  assert.equal(hub.isWatching(), true);

  // Noisy reading (>80m) must be rejected for everyone
  mock.emitPosition({ latitude: -2.19, longitude: -80.08, accuracy: 50000 });
  assert.equal(receivedA.length, 0);
  assert.equal(receivedB.length, 0);
  assert.equal(receivedC.length, 0);
  assert.deepEqual(rejectedA, ['HIGH_NOISE_ACCURACY']);

  // (0, 0) coordinate must be rejected
  mock.emitPosition({ latitude: 0, longitude: 0, accuracy: 5 });
  assert.equal(receivedA.length, 0);

  // Valid reading reaches all 3 subscribers
  mock.emitPosition({ latitude: -2.1709, longitude: -79.9224, accuracy: 12, speed: 10 });
  assert.equal(receivedA.length, 1);
  assert.equal(receivedB.length, 1);
  assert.equal(receivedC.length, 1);
  assert.equal(receivedA[0].speedKmh, 36);

  // Unsubscribing 2 subscribers keeps watcher alive
  unsubA();
  unsubB();
  assert.equal(mock.getStats().clearCount, 0);
  assert.equal(hub.isWatching(), true);

  // Unsubscribing last subscriber immediately clears watch
  unsubC();
  assert.equal(mock.getStats().clearCount, 1);
  assert.equal(hub.isWatching(), false);
  assert.equal(hub.getSubscriberCount(), 0);
});

test('SharedGeolocationHub forwards permission errors and restarts cleanly on re-subscribe', () => {
  const mock = createMockGeolocation();
  const hub = new SharedGeolocationHub({ geolocationApi: mock.api });
  const errors: number[] = [];

  const unsub1 = hub.subscribe({
    onPosition: () => {},
    onError: (e) => errors.push(e.code),
  });

  mock.emitError(1, 'Permission denied');
  assert.deepEqual(errors, [1]);

  unsub1();
  assert.equal(mock.getStats().clearCount, 1);

  const unsub2 = hub.subscribe({ onPosition: () => {} });
  assert.equal(mock.getStats().watchCount, 2);
  unsub2();
  assert.equal(mock.getStats().clearCount, 2);
});

test('SharedGeolocationHub requestFreshPosition triggers getCurrentPosition and emits Ecuador -05:00 timestampIso', () => {
  const mock = createMockGeolocation();
  let getCurrentCount = 0;
  const extendedApi = {
    ...mock.api,
    getCurrentPosition(success: PositionCallback) {
      getCurrentCount++;
      success({
        coords: {
          latitude: -2.1755,
          longitude: -79.9201,
          accuracy: 9,
          altitude: null,
          altitudeAccuracy: 4,
          heading: 180,
          speed: 8,
          toJSON: () => ({}),
        },
        timestamp: Date.UTC(2026, 11, 18, 16, 30, 0),
        toJSON: () => ({}),
      } as GeolocationPosition);
    },
  };

  const hub = new SharedGeolocationHub({ geolocationApi: extendedApi });
  const received: SharedGeolocationSample[] = [];
  const unsub = hub.subscribe({
    id: 'heartbeatTest',
    onPosition: (s) => received.push(s),
  });

  const triggered = hub.requestFreshPosition();
  assert.equal(triggered, true);
  assert.equal(getCurrentCount, 1);
  assert.equal(received.length, 1);
  assert.equal(received[0].timestampIso, '2026-12-18T11:30:00-05:00');
  assert.ok(hub.getLastEmitAtMs() > 0);

  unsub();
});

