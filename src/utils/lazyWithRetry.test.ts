import test from 'node:test';
import assert from 'node:assert/strict';
import { importWithRetry, isDynamicImportFetchError } from './lazyWithRetry';

test('isDynamicImportFetchError detects Vite/browser module fetch errors accurately', () => {
  assert.equal(
    isDynamicImportFetchError(
      new TypeError('Failed to fetch dynamically imported module: https://example.run.app/src/components/AdminSupervisorDashboard.tsx')
    ),
    true
  );
  assert.equal(isDynamicImportFetchError(new Error('Importing a module script failed.')), true);
  assert.equal(isDynamicImportFetchError(new Error('ChunkLoadError: Loading chunk 4 failed')), true);
  assert.equal(isDynamicImportFetchError(new ReferenceError('foo is not defined')), false);
});

test('importWithRetry recovers automatically after transient module fetch errors', async () => {
  let calls = 0;
  const mod = await importWithRetry(
    async () => {
      calls += 1;
      if (calls < 3) {
        throw new TypeError('Failed to fetch dynamically imported module: /src/components/AdminSupervisorDashboard.tsx');
      }
      return { default: 'OK_COMPONENT' };
    },
    { maxAttempts: 3, baseDelayMs: 5, allowOneTimeReload: false }
  );

  assert.equal(calls, 3);
  assert.equal(mod.default, 'OK_COMPONENT');
});

test('importWithRetry does not retry non-fetch syntax/runtime errors and rejects cleanly', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      importWithRetry(
        async () => {
          calls += 1;
          throw new ReferenceError('Unexpected runtime crash');
        },
        { maxAttempts: 3, baseDelayMs: 5, allowOneTimeReload: false }
      ),
    /Unexpected runtime crash/
  );
  assert.equal(calls, 1);
});
