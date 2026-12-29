import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeStoredAgents,
  sanitizeStoredAlerts,
  sanitizeStoredGeofences,
  sanitizeStoredUser,
} from './storageSanitizer';
import {
  executeLatinaApiFetch,
  getDefaultSysConfig,
  getProvisionedGoogleMapsKey,
} from './latinaApiEngine';
import {
  buildUnifiedCriticalAlerts,
  computePlatformStatusData,
} from './platformAndAlertsEngine';
import { INITIAL_GEOFENCES } from '../data/mockData';
import {
  TEST_AGENTS_STATE,
  TEST_ALERTS,
  TEST_USERS,
} from './commercialFixtures.test';

describe('runtimeResilience — Prevención de WSOD, Mixed Content y Caché Corrupta', () => {
  it('getProvisionedGoogleMapsKey retorna string seguro sin lanzar ReferenceError', () => {
    const key = getProvisionedGoogleMapsKey();
    assert.equal(typeof key, 'string');
  });

  it('sanitizeStoredAlerts repara alertas legadas sin type, timestamp ni coordenadas', () => {
    const legacyRaw = [{ id: 'bad-1', agentId: 'exec-test-1', description: 'legacy alert' }];
    const clean = sanitizeStoredAlerts(legacyRaw, TEST_ALERTS);
    assert.equal(clean.length, 1);
    assert.equal(clean[0].type, 'PARADA_PROLONGADA');
    assert.equal(typeof clean[0].lat, 'number');
    assert.equal(Number.isFinite(clean[0].lat), true);
    assert.equal(Number.isNaN(Date.parse(clean[0].timestamp)), false);

    // Non-array falls back safely
    assert.deepEqual(sanitizeStoredAlerts({ broken: true }, TEST_ALERTS), TEST_ALERTS);
  });

  it('sanitizeStoredAgents y sanitizeStoredUser recuperan estado válido ante objetos corruptos', () => {
    const corruptedAgents = { 'exec-test-1': { user: { id: 'exec-test-1' } } };
    const cleanAgents = sanitizeStoredAgents(corruptedAgents, TEST_AGENTS_STATE);
    assert.ok(cleanAgents['exec-test-1']);
    assert.ok(cleanAgents['exec-test-1'].user.name.length > 0);
    assert.ok(Array.isArray(cleanAgents['exec-test-1'].visits));

    const cleanUser = sanitizeStoredUser({ broken: 123 }, TEST_USERS[0]);
    assert.equal(cleanUser.id, TEST_USERS[0].id);

    const cleanGeo = sanitizeStoredGeofences('not-an-array', INITIAL_GEOFENCES);
    assert.deepEqual(cleanGeo, INITIAL_GEOFENCES);
  });

  it('platformAndAlertsEngine tolera listas vacías o campos parciales sin lanzar excepciones', () => {
    const cfg = getDefaultSysConfig();
    const status = computePlatformStatusData({
      apiSemaphore: 'CONNECTED',
      latinaConfig: cfg,
      latinaSession: {} as any,
      agents: [null as any],
      auditLogs: null as any,
      isGpsLiveActive: false,
      gpsPermissionDenied: false,
      activeProfileLabel: '',
    });
    assert.equal(status.totalAgents, 0);
    assert.equal(status.auditLogsCount, 0);

    const alerts = buildUnifiedCriticalAlerts({
      scopeLabel: '',
      scopedAgents: [],
      operationalAlerts: [{ id: 'x1' } as any],
      gpsFraudAlerts: [{ id: 'f1' } as any],
      canSeeFraudAlerts: true,
    });
    assert.equal(alerts.totalActive, 2);
    assert.ok(alerts.items.every((i) => Number.isFinite(i.lat) && Number.isFinite(i.lng)));
  });

  it('executeLatinaApiFetch protege contra Mixed Content (HTTPS -> HTTP) sin lanzar excepción', async () => {
    const origWindow = (globalThis as any).window;
    (globalThis as any).window = { location: { protocol: 'https:' } };
    try {
      const cfg = { ...getDefaultSysConfig(), baseUrl: 'http://192.168.1.50:8080' };
      const res = await executeLatinaApiFetch('/api/Cobranzas/FacturasPendientes', {}, cfg, null);
      assert.equal(res.ok, false);
      assert.equal(res.status, 0);
      assert.match(res.error || '', /Mixed Content|HTTPS/i);
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = origWindow;
      }
    }
  });
});
