import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_DEMO_CACHE_KEYS,
  PRODUCTION_ZERO_BOOT_KEY,
  applyRealtimeEventToSnapshot,
  createEmptyProductionSnapshot,
  createNewRealClientRecord,
  createNewRealInvoiceRecord,
  purgeLegacyDemoCachesOnce,
} from './realtimeSyncEngine';

test('createEmptyProductionSnapshot starts completely from zero without mock records', () => {
  const snap = createEmptyProductionSnapshot('2026-12-16T12:00:00.000Z');
  assert.equal(snap.mode, 'PRODUCTION_ZERO');
  assert.equal(snap.revision, 0);
  assert.equal(Object.keys(snap.agents).length, 0);
  assert.equal(snap.clients.length, 0);
  assert.equal(snap.invoices.length, 0);
  assert.equal(snap.alerts.length, 0);
  assert.equal(snap.geofences.length, 0);
  assert.equal(snap.auditLogs.length, 0);
  assert.equal(snap.gpsFraudAlerts.length, 0);
});

test('applyRealtimeEventToSnapshot is idempotent for CLIENT_UPSERT, INVOICE_UPSERT and INVOICE_FOLLOWUP', () => {
  let snap = createEmptyProductionSnapshot('2026-12-16T12:00:00.000Z');

  const client = createNewRealClientRecord({
    nombreComercial: 'Ferretería Central',
    ruc: '0991122334001',
    tipoCliente: 'FERRETERIA',
    contactoNombre: 'Luis Mora',
    contactoTelefono: '0991234567',
    direccion: 'Av. 9 de Octubre 420, Guayaquil',
    cupoCreditoUsd: 5000,
    supervisorId: 'usr-sup-norte',
    supervisorName: 'Mariana Paredes',
    executiveId: 'syspro-jramirez',
    executiveName: 'Juan Ramírez',
  });

  const clientEvent = {
    eventId: 'ev-1',
    clientId: 'dev-android-1',
    eventType: 'CLIENT_UPSERT' as const,
    timestamp: '2026-12-16T12:01:00.000Z',
    payload: { client },
  };

  snap = applyRealtimeEventToSnapshot(snap, clientEvent);
  // Applying twice must NOT duplicate the client
  snap = applyRealtimeEventToSnapshot(snap, clientEvent);
  assert.equal(snap.clients.length, 1);
  assert.equal(snap.clients[0].ruc, '0991122334001');
  assert.equal(snap.clients[0].sector, 'FERRETERIA');

  const invoice = createNewRealInvoiceRecord({
    clientId: client.id,
    clientName: client.nombreComercial,
    clientRuc: client.ruc,
    invoiceNumber: 'FAC-001-001-0000101',
    dueDate: '2026-12-20',
    totalAmountUsd: 1200,
    supervisorId: client.supervisorId,
    supervisorName: client.supervisorName,
    executiveId: client.executiveId,
    executiveName: client.executiveName,
  });

  const invEvent = {
    eventId: 'ev-2',
    clientId: 'dev-ios-1',
    eventType: 'INVOICE_UPSERT' as const,
    timestamp: '2026-12-16T12:02:00.000Z',
    payload: { invoice },
  };

  snap = applyRealtimeEventToSnapshot(snap, invEvent);
  snap = applyRealtimeEventToSnapshot(snap, invEvent);
  assert.equal(snap.invoices.length, 1);
  assert.equal(snap.invoices[0].pendingBalanceUsd, 1200);

  // Register partial payment of $400 synced from another device
  snap = applyRealtimeEventToSnapshot(snap, {
    eventId: 'ev-3',
    clientId: 'dev-web-1',
    eventType: 'INVOICE_FOLLOWUP',
    timestamp: '2026-12-16T12:03:00.000Z',
    payload: {
      params: {
        invoiceId: invoice.id,
        status: 'Pago Parcial / Abono',
        committedOrPaidAmountUsd: 400,
        paymentMethod: 'TRANSFERENCIA',
        notes: 'Abono inicial vía transferencia',
        registeredBy: 'Juan Ramírez',
        registeredRole: 'VENDEDOR',
      },
    },
  });

  assert.equal(snap.invoices[0].pendingBalanceUsd, 800);
  assert.equal(snap.invoices[0].followUps.length, 1);
});

test('purgeLegacyDemoCachesOnce clears demo caches once while preserving user session and config', () => {
  const store = new Map<string, string>();
  for (const k of LEGACY_DEMO_CACHE_KEYS) {
    store.set(k, 'legacy-demo');
  }
  store.set('geolatina_user_session', '{"usuario":"XBRIONES"}');
  store.set('geolatina_sys_config', '{"baseUrl":"http://181.78.203.134:7070"}');

  const fakeStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  const didPurgeFirst = purgeLegacyDemoCachesOnce(fakeStorage);
  assert.equal(didPurgeFirst, true);
  assert.equal(store.get(PRODUCTION_ZERO_BOOT_KEY), '1');
  for (const k of LEGACY_DEMO_CACHE_KEYS) {
    assert.equal(store.has(k), false);
  }
  assert.equal(store.get('geolatina_user_session'), '{"usuario":"XBRIONES"}');
  assert.equal(store.get('geolatina_sys_config'), '{"baseUrl":"http://181.78.203.134:7070"}');

  // Second boot should not wipe freshly recorded live data
  store.set('geolatina_erp_portfolio_v2', '[{"id":"real-1"}]');
  const didPurgeSecond = purgeLegacyDemoCachesOnce(fakeStorage);
  assert.equal(didPurgeSecond, false);
  assert.equal(store.get('geolatina_erp_portfolio_v2'), '[{"id":"real-1"}]');
});

test('STATE_RESET clears all operational collections and increments revision', () => {
  let snap = createEmptyProductionSnapshot('2026-12-16T12:00:00.000Z');
  const client = createNewRealClientRecord({
    nombreComercial: 'Distribuidora Sur',
    ruc: '0998877665001',
    tipoCliente: 'DISTRIBUIDOR',
    direccion: 'Av. Domingo Comín',
    supervisorId: 'usr-sup-sur',
    supervisorName: 'Diego Cárdenas',
    executiveId: 'syspro-vendedor',
    executiveName: 'Vendedor Real',
  });
  snap = applyRealtimeEventToSnapshot(snap, {
    eventId: 'ev-add',
    clientId: 'c1',
    eventType: 'CLIENT_UPSERT',
    timestamp: '2026-12-16T12:01:00.000Z',
    payload: { client },
  });
  assert.equal(snap.clients.length, 1);

  snap = applyRealtimeEventToSnapshot(snap, {
    eventId: 'ev-reset',
    clientId: 'admin',
    eventType: 'STATE_RESET',
    timestamp: '2026-12-16T12:05:00.000Z',
    payload: {},
  });
  assert.equal(snap.clients.length, 0);
  assert.equal(snap.revision, 2);
});
