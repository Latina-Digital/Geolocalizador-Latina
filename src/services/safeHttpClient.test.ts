import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { safeFetchJson, SingleFlightGuard } from './safeHttpClient.ts';

describe('SafeHttpClient', () => {
  it('parses valid JSON responses cleanly', async () => {
    const res = await safeFetchJson<{ ok: boolean; count: number }>('/api/test', {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ ok: true, count: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as unknown as typeof fetch,
    });

    assert.equal(res.ok, true);
    assert.equal(res.code, 'OK');
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, { ok: true, count: 3 });
  });

  it('handles HTML 404/500 pages without throwing JSON.parse errors', async () => {
    const res = await safeFetchJson('/api/missing', {
      fetchImpl: (async () =>
        new Response('<!DOCTYPE html><html><body>500 Server Error</body></html>', {
          status: 500,
          headers: { 'Content-Type': 'text/html' },
        })) as unknown as typeof fetch,
    });

    assert.equal(res.ok, false);
    assert.equal(res.code, 'HTTP_ERROR');
    assert.equal(res.status, 500);
    assert.equal(res.data, null);
  });

  it('handles HTML returned with 200 status as INVALID_JSON cleanly', async () => {
    const res = await safeFetchJson('/api/html-200', {
      fetchImpl: (async () =>
        new Response('<!DOCTYPE html><html><body>SPA Fallback</body></html>', {
          status: 200,
        })) as unknown as typeof fetch,
    });

    assert.equal(res.ok, false);
    assert.equal(res.code, 'INVALID_JSON');
    assert.equal(res.data, null);
  });

  it('handles empty 204/200 response bodies safely', async () => {
    const res = await safeFetchJson('/api/empty', {
      fetchImpl: (async () => new Response('', { status: 200 })) as unknown as typeof fetch,
    });

    assert.equal(res.ok, true);
    assert.equal(res.data, null);
  });

  it('handles CORS/network failures cleanly without throwing', async () => {
    const res = await safeFetchJson('https://blocked.example/api', {
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch,
    });

    assert.equal(res.ok, false);
    assert.equal(res.code, 'NETWORK_OR_CORS');
    assert.match(res.error || '', /Failed to fetch/i);
  });

  it('aborts hung requests after timeoutMs', async () => {
    const res = await safeFetchJson('/api/slow', {
      timeoutMs: 40,
      fetchImpl: ((_url: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })) as unknown as typeof fetch,
    });

    assert.equal(res.ok, false);
    assert.equal(res.code, 'TIMEOUT');
  });

  it('SingleFlightGuard skips overlapping polling calls while one is in flight', async () => {
    const guard = new SingleFlightGuard();
    let resolveFirst: () => void = () => {};

    const firstPromise = guard.run(
      () =>
        new Promise<string>((resolve) => {
          resolveFirst = () => resolve('done-1');
        })
    );

    const overlapped = await guard.run(async () => 'should-skip');
    assert.equal(overlapped.executed, false);
    assert.equal(guard.getSkippedCount(), 1);
    assert.equal(guard.isRunning(), true);

    resolveFirst();
    const firstResult = await firstPromise;
    assert.equal(firstResult.executed, true);
    assert.equal(firstResult.value, 'done-1');
    assert.equal(guard.isRunning(), false);

    const next = await guard.run(async () => 'done-2');
    assert.equal(next.executed, true);
    assert.equal(next.value, 'done-2');
  });
});
