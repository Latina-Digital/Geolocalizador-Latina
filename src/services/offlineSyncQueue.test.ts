import test from 'node:test';
import assert from 'node:assert/strict';
import { OfflineSyncQueue, type StorageLike } from './offlineSyncQueue';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('OfflineSyncQueue persists GPS points and client visits chronologically (FIFO) and deduplicates', () => {
  const storage = createMemoryStorage();
  const queue = new OfflineSyncQueue({ storage });

  queue.enqueue(
    'GPS_POINT',
    { usuario: 'VEND01', lat: -2.171, lng: -79.922, timestamp: '2026-12-18T10:02:00.000Z' },
    '2026-12-18T10:02:00.000Z'
  );
  queue.enqueue(
    'CLIENT_VISIT',
    { localId: 'loc-1', usuario: 'VEND01', nombreCliente: 'Ferretería Norte' },
    '2026-12-18T10:01:00.000Z'
  );
  // Duplicate GPS timestamp should replace rather than duplicate
  queue.enqueue(
    'GPS_POINT',
    { usuario: 'VEND01', lat: -2.171, lng: -79.922, timestamp: '2026-12-18T10:02:00.000Z' },
    '2026-12-18T10:02:00.000Z'
  );

  // Re-instantiate against same storage to verify persistence across reloads
  const reloaded = new OfflineSyncQueue({ storage });
  const counts = reloaded.getCounts();
  assert.equal(counts.total, 2);
  assert.equal(counts.gpsPoints, 1);
  assert.equal(counts.visits, 1);

  const items = reloaded.getItems();
  assert.equal(items[0].kind, 'CLIENT_VISIT');
  assert.equal(items[1].kind, 'GPS_POINT');
});

test('OfflineSyncQueue.flush sends items in order and retains remaining items on failure', async () => {
  const storage = createMemoryStorage();
  const queue = new OfflineSyncQueue({ storage });

  queue.enqueue('GPS_POINT', { seq: 1, usuario: 'U1', timestamp: '2026-12-18T09:00:00.000Z' }, '2026-12-18T09:00:00.000Z');
  queue.enqueue('CLIENT_VISIT', { localId: 'v-100', seq: 2 }, '2026-12-18T09:01:00.000Z');
  queue.enqueue('GPS_POINT', { seq: 3, usuario: 'U1', timestamp: '2026-12-18T09:02:00.000Z' }, '2026-12-18T09:02:00.000Z');

  const sent: number[] = [];
  // Fail on the 2nd item (CLIENT_VISIT)
  const firstFlush = await queue.flush({
    sendGpsPoint: async (p) => {
      sent.push(Number(p.seq));
      return { ok: true };
    },
    sendClientVisit: async () => ({ ok: false, error: 'Sin conexión' }),
  });

  assert.deepEqual(sent, [1]);
  assert.equal(firstFlush.succeeded, 1);
  assert.equal(firstFlush.failed, 1);
  assert.equal(firstFlush.remaining, 2);

  // Next flush succeeds for remaining items
  const secondFlush = await queue.flush({
    sendGpsPoint: async (p) => {
      sent.push(Number(p.seq));
      return { ok: true };
    },
    sendClientVisit: async (p) => {
      sent.push(Number(p.seq));
      return { ok: true };
    },
  });

  assert.deepEqual(sent, [1, 2, 3]);
  assert.equal(secondFlush.succeeded, 2);
  assert.equal(secondFlush.remaining, 0);
  assert.deepEqual(secondFlush.succeededVisitLocalIds, ['v-100']);
  assert.equal(queue.getCounts().total, 0);
});
