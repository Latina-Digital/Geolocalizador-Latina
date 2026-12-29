import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ECUADOR_CENTER,
  formatCoordSafe,
  isValidGeoCoordinate,
  sanitizeCoordinate,
  sanitizeCoordinateList,
} from './geoCoordinateGuard.ts';

describe('GeoCoordinateGuard', () => {
  it('accepts valid finite coordinates and rejects 0,0, NaN, Infinity, and out-of-range values', () => {
    assert.equal(isValidGeoCoordinate({ lat: -2.1709, lng: -79.9224 }), true);
    assert.equal(isValidGeoCoordinate({ lat: 0, lng: 0 }), false);
    assert.equal(isValidGeoCoordinate({ lat: NaN, lng: -79.9 }), false);
    assert.equal(isValidGeoCoordinate({ lat: -2.1, lng: Infinity }), false);
    assert.equal(isValidGeoCoordinate({ lat: 95, lng: -79.9 }), false);
    assert.equal(isValidGeoCoordinate({ lat: -2.1, lng: -200 }), false);
    assert.equal(isValidGeoCoordinate(null), false);
    assert.equal(isValidGeoCoordinate(undefined), false);
  });

  it('sanitizes invalid coordinates to fallback and filters coordinate lists', () => {
    assert.deepEqual(sanitizeCoordinate({ lat: 0, lng: 0 }), DEFAULT_ECUADOR_CENTER);
    assert.deepEqual(sanitizeCoordinate({ lat: -0.1807, lng: -78.4678 }), {
      lat: -0.1807,
      lng: -78.4678,
    });

    const filtered = sanitizeCoordinateList([
      { lat: -2.17, lng: -79.92, id: 'a' },
      { lat: 0, lng: 0, id: 'zero' },
      { lat: Number.NaN, lng: -79.9, id: 'nan' },
      { lat: -0.18, lng: -78.46, id: 'b' },
    ]);
    assert.equal(filtered.length, 2);
    assert.equal(filtered[0].id, 'a');
    assert.equal(filtered[1].id, 'b');
    assert.equal(formatCoordSafe(undefined, 4), '—');
    assert.equal(formatCoordSafe(-2.17091, 4), '-2.1709');
  });
});
