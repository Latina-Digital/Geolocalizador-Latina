import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSafeLocalStorage,
  getSafeSessionStorage,
  safeParseJson,
  safeSessionGetItem,
  safeSessionSetItem,
  safeStorageGetItem,
  safeStorageRemoveItem,
  safeStorageSetItem,
} from './safeBrowserStorage';
import { purgeLegacyDemoCachesOnce, PRODUCTION_ZERO_BOOT_KEY } from './realtimeSyncEngine';

test('safeStorage helpers never throw when backing storage throws SecurityError', () => {
  const brokenStorage = {
    getItem() {
      throw new Error('SecurityError: Blocked by iframe policy');
    },
    setItem() {
      throw new Error('SecurityError: Blocked by iframe policy');
    },
    removeItem() {
      throw new Error('SecurityError: Blocked by iframe policy');
    },
  };

  assert.equal(safeStorageSetItem('k1', 'val1', brokenStorage), false);
  assert.equal(safeStorageGetItem('k1', brokenStorage), 'val1');
  safeStorageRemoveItem('k1', brokenStorage);
  assert.equal(safeStorageGetItem('k1', brokenStorage), null);

  assert.equal(safeSessionSetItem('s1', 'sval1', brokenStorage), false);
  assert.equal(safeSessionGetItem('s1', brokenStorage), 'sval1');
});

test('getSafeLocalStorage and getSafeSessionStorage return undefined cleanly in Node without override', () => {
  assert.equal(getSafeLocalStorage(), undefined);
  assert.equal(getSafeSessionStorage(), undefined);
});

test('safeParseJson returns safe fallback for invalid or null JSON', () => {
  assert.deepEqual(safeParseJson('{broken', []), []);
  assert.deepEqual(safeParseJson(null, { ok: true }), { ok: true });
  assert.deepEqual(safeParseJson('null', []), []);
  assert.deepEqual(safeParseJson('{"a":1}', {}), { a: 1 });
});

test('purgeLegacyDemoCachesOnce never throws on restricted storage and preserves auth session', () => {
  const throwingStorage = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('SecurityError');
    },
    removeItem() {
      throw new Error('SecurityError');
    },
  };
  assert.equal(purgeLegacyDemoCachesOnce(throwingStorage), false);

  const mem = new Map<string, string>([
    ['geolatina_user_session', '{"usuario":"XBRIONES"}'],
    ['geo_latina_agents', '{"agt-1":{}}'],
  ]);
  const fakeStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
  };

  assert.equal(purgeLegacyDemoCachesOnce(fakeStorage), true);
  assert.equal(mem.get(PRODUCTION_ZERO_BOOT_KEY), '1');
  assert.equal(mem.get('geolatina_user_session'), '{"usuario":"XBRIONES"}');
  assert.equal(mem.has('geo_latina_agents'), false);
  // Second run is a safe no-op
  assert.equal(purgeLegacyDemoCachesOnce(fakeStorage), false);
});
