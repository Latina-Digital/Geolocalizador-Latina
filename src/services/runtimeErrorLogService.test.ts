import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RUNTIME_ERROR_LOGS,
  clearRuntimeErrorLogs,
  getRuntimeErrorLogs,
  recordRuntimeError,
  subscribeRuntimeErrorLogs,
} from './runtimeErrorLogService.ts';

describe('RuntimeErrorLogService', () => {
  it('maintains a circular buffer capped at 50 records with newest first', () => {
    clearRuntimeErrorLogs();

    for (let i = 1; i <= 65; i++) {
      recordRuntimeError({
        source: 'window.onerror',
        scope: 'TestModule',
        message: `Error #${i}`,
      });
    }

    const logs = getRuntimeErrorLogs();
    assert.equal(logs.length, MAX_RUNTIME_ERROR_LOGS);
    assert.equal(logs.length, 50);
    assert.equal(logs[0].message, 'Error #65');
    assert.equal(logs[49].message, 'Error #16');
  });

  it('notifies subscribers and supports safe unsubscribe and clear', () => {
    clearRuntimeErrorLogs();
    let lastCount = -1;
    const unsub = subscribeRuntimeErrorLogs((entries) => {
      lastCount = entries.length;
    });

    assert.equal(lastCount, 0);
    recordRuntimeError({
      source: 'error_boundary',
      scope: 'Mapa Google',
      message: new Error('Marker error'),
    });
    assert.equal(lastCount, 1);

    unsub();
    recordRuntimeError({
      source: 'api_fetch',
      scope: 'SYSPRO',
      message: 'HTTP 500',
    });
    assert.equal(lastCount, 1);
    assert.equal(getRuntimeErrorLogs().length, 2);

    clearRuntimeErrorLogs();
    assert.equal(getRuntimeErrorLogs().length, 0);
  });
});
