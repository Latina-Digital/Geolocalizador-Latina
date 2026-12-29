import test from 'node:test';
import assert from 'node:assert/strict';
import { SharedGeolocationHub, GeolocationApiLike } from './sharedGeolocationHub';
import {
  subscribeLiveTrajectoryFromHub,
  LiveTrajectoryNode,
  computeHudDetailedStatsDistribution,
  computeTrajectoryVitalMetrics,
} from './liveTrajectoryTracker';

function createMockGeo() {
  let watchCount = 0;
  let clearCount = 0;
  let activeSuccess: PositionCallback | null = null;

  const api: GeolocationApiLike = {
    watchPosition(success) {
      watchCount += 1;
      activeSuccess = success;
      return watchCount;
    },
    clearWatch() {
      clearCount += 1;
      activeSuccess = null;
    },
  };

  const emit = (lat: number, lng: number, accuracy: number, timestamp: number, speed: number | null = 5) => {
    if (!activeSuccess) throw new Error('No active watcher');
    activeSuccess({
      coords: {
        latitude: lat,
        longitude: lng,
        accuracy,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed,
        toJSON: () => ({}),
      },
      timestamp,
      toJSON: () => ({}),
    } as GeolocationPosition);
  };

  return {
    api,
    emit,
    getWatchCount: () => watchCount,
    getClearCount: () => clearCount,
  };
}

test('subscribeLiveTrajectoryFromHub shares ONE watchPosition on SharedGeolocationHub and deduplicates stationary/noisy points', () => {
  const mock = createMockGeo();
  const hub = new SharedGeolocationHub({ geolocationApi: mock.api });
  const recorded: LiveTrajectoryNode[] = [];
  let peerCount = 0;

  // Another subscriber already attached to the hub
  const unsubPeer = hub.subscribe({
    id: 'PeerLocationService',
    onPosition: () => {
      peerCount += 1;
    },
  });

  const unsubTraj = subscribeLiveTrajectoryFromHub({
    userId: 'XBRIONES',
    userName: 'Xavier Briones',
    hub,
    persistToStorage: false,
    minStepMeters: 8,
    onNode: (node) => recorded.push(node),
  });

  // Must share the exact single watchPosition
  assert.equal(mock.getWatchCount(), 1);
  assert.equal(hub.getSubscriberCount(), 2);

  // 1) Noisy point (> 80m) must be ignored
  mock.emit(-2.1709, -79.9224, 150, 1700000000000);
  assert.equal(recorded.length, 0);

  // 2) First valid point is recorded and unknown battery stays null (never 100%)
  mock.emit(-2.1709, -79.9224, 10, 1700000001000, 6);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].battery, null);
  assert.equal(peerCount, 1);

  // 3) Duplicate / < 8m jitter point must be deduplicated
  mock.emit(-2.17092, -79.92241, 10, 1700000005000, 0);
  assert.equal(recorded.length, 1);

  // 4) Movement >= 8m (~111m north) must be recorded with bearing and speed
  mock.emit(-2.1699, -79.9224, 12, 1700000015000, 10);
  assert.equal(recorded.length, 2);
  assert.equal(recorded[1].speedKmh, 36);
  assert.equal(recorded[1].heading, 0);

  unsubTraj();
  assert.equal(mock.getClearCount(), 0); // Peer still subscribed
  unsubPeer();
  assert.equal(mock.getClearCount(), 1); // Cleared cleanly when 0 subscribers remain
});

test('computeHudDetailedStatsDistribution and computeTrajectoryVitalMetrics return clean zeros when a user has 0 GPS points', () => {
  const vital = computeTrajectoryVitalMetrics([], []);
  assert.equal(vital.totalDistanceKm, 0);
  assert.equal(vital.movingMinutes, 0);
  assert.equal(vital.stoppedMinutes, 0);
  assert.equal(vital.unregisteredStopsCount, 0);

  const hudStats = computeHudDetailedStatsDistribution([], 0);
  assert.equal(hudStats.averageSpeedKmh, 0);
  assert.equal(hudStats.movingAverageSpeedKmh, 0);
  assert.equal(hudStats.maxSpeedKmh, 0);
  assert.equal(hudStats.movingMinutes, 0);
  assert.equal(hudStats.stoppedMinutes, 0);
  assert.equal(hudStats.averageGpsAccuracyMeters, 0);
  assert.equal(hudStats.motionDistributionSlices.length, 0);
  assert.equal(hudStats.gpsAccuracyDistributionSlices.length, 0);
});
