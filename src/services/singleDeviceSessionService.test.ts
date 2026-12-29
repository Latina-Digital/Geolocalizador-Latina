import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_ID_STORAGE_KEY,
  adminReleaseUserDeviceSession,
  buildSingleDeviceConflictMessage,
  consumeSessionRevokedNotice,
  generateSecureUuid,
  getOrCreatePersistentDeviceId,
  saveSessionRevokedNotice,
} from './singleDeviceSessionService';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('generateSecureUuid devuelve un UUID v4 válido y único', () => {
  const id1 = generateSecureUuid();
  const id2 = generateSecureUuid();
  assert.match(id1, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(id1, id2);
});

test('getOrCreatePersistentDeviceId persiste y reutiliza el mismo deviceId en storage', () => {
  const storage = createMemoryStorage();
  const first = getOrCreatePersistentDeviceId(storage);
  const second = getOrCreatePersistentDeviceId(storage);
  assert.equal(first, second);
  assert.equal(storage.getItem(DEVICE_ID_STORAGE_KEY), first);
});

test('buildSingleDeviceConflictMessage incluye dispositivo y hora de la sesión activa anterior', () => {
  const msg = buildSingleDeviceConflictMessage({
    dispositivoActivo: 'iPhone 15 · iOS',
    horaInicioActiva: '08:15:00',
  });
  assert.match(msg, /iPhone 15 · iOS/);
  assert.match(msg, /08:15/);
  assert.match(msg, /Debes cerrar sesión en el dispositivo anterior/i);
});

test('saveSessionRevokedNotice y consumeSessionRevokedNotice consumen el aviso una sola vez', () => {
  const storage = createMemoryStorage();
  saveSessionRevokedNotice('Tu sesión fue liberada por el administrador.', storage);
  const firstRead = consumeSessionRevokedNotice(storage);
  const secondRead = consumeSessionRevokedNotice(storage);
  assert.equal(firstRead, 'Tu sesión fue liberada por el administrador.');
  assert.equal(secondRead, null);
});

test('adminReleaseUserDeviceSession envía Authorization Bearer, X-API-KEY, X-Latina-ApiKey y x-syspro-target-base', async () => {
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};
  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    capturedHeaders = (init?.headers || {}) as Record<string, string>;
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(
      JSON.stringify({ ok: true, liberado: true, mensaje: 'Dispositivo liberado' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const res = await adminReleaseUserDeviceSession(
    {
      apiBaseUrl: 'http://181.78.203.134:7070/',
      apiKey: '  KEY-SESSION-99  ',
      usuarioObjetivo: 'fabarca',
      adminUsuario: 'XBRIONES',
      adminNivel: 4,
      adminAuthToken: 'signed-hmac-token-abc',
    },
    mockFetch
  );

  assert.equal(res.ok, true);
  assert.equal(capturedHeaders['Authorization'], 'Bearer signed-hmac-token-abc');
  assert.equal(capturedHeaders['x-geolatina-admin-token'], 'signed-hmac-token-abc');
  assert.equal(capturedHeaders['X-API-KEY'], 'KEY-SESSION-99');
  assert.equal(capturedHeaders['X-Latina-ApiKey'], 'KEY-SESSION-99');
  assert.equal(capturedHeaders['x-syspro-target-base'], 'http://181.78.203.134:7070');
  assert.equal(capturedBody.usuarioObjetivo, 'FABARCA');
  assert.equal(capturedBody.apiKey, 'KEY-SESSION-99');
});
