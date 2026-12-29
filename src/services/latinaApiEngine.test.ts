import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDefaultSysConfig,
  isSessionValid,
  adaptLatinaApiResponse,
  buildApiUrl,
  buildAuthHeaders,
  buildLoginRequestPayload,
  extractRealServerErrorMessage,
  maskApiKeyForDiagnostic,
  authenticateLatinaUser,
  pingLatinaApiServer,
  buildGoogleMapsScriptUrl,
  saveGoogleMapsApiKeyToSysConfig,
  saveSysConfig,
  loadSysConfig,
  SYS_CONFIG_STORAGE_KEY,
  LatinaUserSession,
  SYSPRO_CONFIGURED_ROLES,
  getRoleHierarchyLevel,
  mapRoleToGeoLatinaRole,
  canUserAccessTicConfig,
  buildAndroidCapacitorConfigBundle,
} from './latinaApiEngine';

test('getDefaultSysConfig initializes dynamic Syspro URL with zero-secret defaults', () => {
  const config = getDefaultSysConfig();
  assert.equal(config.baseUrl, '');
  assert.equal(config.authEndpoint, '/api/syspro/users');
  assert.equal(config.sysproUsersEndpoint, '/api/syspro/users');
  assert.equal(config.telemetrySyncEndpoint, '/api/ubicaciones/sync');
  assert.equal(config.telemetryPollIntervalSec, 5);
  assert.equal(config.apiKey, '');
  assert.equal(config.windowsInstallerUrl, '');
  assert.equal(config.httpMethod, 'POST');
  assert.equal(config.payloadFormat, 'JSON');
  assert.equal(config.timeoutMs, 10000);
  assert.equal(config.sessionExpirationHours, 8);
});

test('SYSPRO_CONFIGURED_ROLES contains all 14 configured corporate roles with appropriate levels', () => {
  assert.equal(SYSPRO_CONFIGURED_ROLES.length, 14);

  const expectedRoles = [
    'ADMIN',
    'JEFE DE COMPRAS',
    'JEFE DE VENTAS',
    'VENDEDOR',
    'SUPERVISOR',
    'IMPULSADOR(A)',
    'AUXILIAR DE BODEGA',
    'SUPERVISOR IMP',
    'SUPERVISOR BODEGA',
    'JEFE DE PROYECTOS E INDUSTRIAS',
    'JEFE NACIONAL DE VENTAS',
    'ASESOR CORPORATIVO',
    'GESTOR(A) DE COBRANZA',
    'JEFE LOGISTICA',
  ];

  expectedRoles.forEach((roleCode) => {
    const found = SYSPRO_CONFIGURED_ROLES.find((r) => r.codigo === roleCode);
    assert.ok(found, `Role ${roleCode} must be present in SYSPRO_CONFIGURED_ROLES`);
  });

  // Verify hierarchy levels
  assert.equal(getRoleHierarchyLevel('ADMIN'), 4);
  assert.equal(getRoleHierarchyLevel('JEFE DE COMPRAS'), 3);
  assert.equal(getRoleHierarchyLevel('JEFE DE VENTAS'), 3);
  assert.equal(getRoleHierarchyLevel('JEFE NACIONAL DE VENTAS'), 3);
  assert.equal(getRoleHierarchyLevel('JEFE LOGISTICA'), 3);
  assert.equal(getRoleHierarchyLevel('SUPERVISOR'), 2);
  assert.equal(getRoleHierarchyLevel('SUPERVISOR IMP'), 2);
  assert.equal(getRoleHierarchyLevel('SUPERVISOR BODEGA'), 2);
  assert.equal(getRoleHierarchyLevel('VENDEDOR'), 1);
  assert.equal(getRoleHierarchyLevel('IMPULSADOR(A)'), 1);
  assert.equal(getRoleHierarchyLevel('AUXILIAR DE BODEGA'), 1);
  assert.equal(getRoleHierarchyLevel('ASESOR CORPORATIVO'), 1);
  assert.equal(getRoleHierarchyLevel('GESTOR(A) DE COBRANZA'), 1);

  // Verify operational mapping
  assert.equal(mapRoleToGeoLatinaRole('ADMIN').geoRole, 'DIRECTOR_GENERAL');
  assert.equal(mapRoleToGeoLatinaRole('SUPERVISOR').geoRole, 'SUPERVISOR_REGIONAL');
  assert.equal(mapRoleToGeoLatinaRole('AUXILIAR DE BODEGA').geoRole, 'TRANSPORTISTA');
  assert.equal(mapRoleToGeoLatinaRole('VENDEDOR').geoRole, 'EJECUTIVO_VENTAS');
});

test('adaptLatinaApiResponse parses Syspro user array response preserving exact rol field', () => {
  const config = getDefaultSysConfig();
  const sysproApiResponse = [
    {
      nombre: 'YAGUACHI MENDOZA CARLOS EDUARDO',
      user: 'CYAGUACHI',
      pass: '',
      rol: 'ADMIN',
      supervisor: '',
      apiKey: null,
    },
  ];

  const session = adaptLatinaApiResponse(sysproApiResponse, config, 'cyaguachi', 'Matriz Guayaquil');
  assert.ok(session);
  assert.equal(session.usuario, 'CYAGUACHI');
  assert.equal(session.nombreCompleto, 'YAGUACHI MENDOZA CARLOS EDUARDO');
  assert.equal(session.rol, 'ADMIN'); // Verbatim from API
  assert.equal(session.hierarchyLevel, 4);
  assert.equal(session.mappedGeoLatinaRole, 'DIRECTOR_GENERAL');
});

test('adaptLatinaApiResponse returns null when Syspro API responds with empty array []', () => {
  const config = getDefaultSysConfig();
  const emptyResponse: any[] = [];
  const session = adaptLatinaApiResponse(emptyResponse, config, 'baduser', 'Matriz');
  assert.equal(session, null);
});

test('buildApiUrl normalizes base URL and endpoint slashes cleanly', () => {
  assert.equal(
    buildApiUrl('http://181.78.203.134:7070/', '/api/syspro/users'),
    'http://181.78.203.134:7070/api/syspro/users'
  );
  assert.equal(
    buildApiUrl('http://181.78.203.134:7070', 'api/syspro/users'),
    'http://181.78.203.134:7070/api/syspro/users'
  );
});

test('isSessionValid respects configured sessionExpirationHours', () => {
  const config = getDefaultSysConfig();
  config.sessionExpirationHours = 8;
  const now = 1_700_000_000_000;

  const validSession: LatinaUserSession = {
    usuario: 'CYAGUACHI',
    nombreCompleto: 'Carlos Yaguachi',
    rol: 'ADMIN',
    admUserRole: 'Syspro_ADMIN_N4',
    permisos: ['ALL'],
    token: 'tok-123',
    sucursal: 'Matriz',
    aplicacion: 'GEOLATINA',
    timestamp: now - 2 * 3600 * 1000, // 2h ago
    expiresAt: now + 6 * 3600 * 1000,
    authMode: 'API_IIS_LIVE',
    mappedGeoLatinaRole: 'DIRECTOR_GENERAL',
    mappedGeoLatinaUserId: 'usr-dir',
  };

  assert.equal(isSessionValid(validSession, config, now), true);

  const expiredSession: LatinaUserSession = {
    ...validSession,
    timestamp: now - 9 * 3600 * 1000, // 9h ago (> 8h)
    expiresAt: now - 1 * 3600 * 1000,
  };

  assert.equal(isSessionValid(expiredSession, config, now), false);
});

test('authenticateLatinaUser authenticates cleanly against mocked SYSPRO endpoint response', async () => {
  const config = {
    ...getDefaultSysConfig(),
    baseUrl: 'https://syspro.example.internal',
    apiKey: 'unit-test-key',
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify([
        {
          nombre: 'CARLOS EDUARDO YAGUACHI',
          user: 'CYAGUACHI',
          rol: 'ADMIN',
          supervisor: '',
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const result = await authenticateLatinaUser(
      {
        usuario: 'cyaguachi',
        password: 'unit-test-password',
      },
      config
    );

    assert.equal(result.ok, true);
    assert.ok(result.session);
    assert.equal(result.session.usuario, 'CYAGUACHI');
    assert.equal(result.session.rol, 'ADMIN');
    assert.equal(result.session.nombreCompleto, 'CARLOS EDUARDO YAGUACHI');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('authenticateLatinaUser detects empty array [] as invalid credentials', async () => {
  const config = {
    ...getDefaultSysConfig(),
    baseUrl: 'https://syspro.example.internal',
    apiKey: 'unit-test-key',
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  try {
    const result = await authenticateLatinaUser(
      {
        usuario: 'cyaguachi',
        password: 'wrong_password_test',
      },
      config
    );

    assert.equal(result.ok, false);
    assert.ok(result.error);
    assert.match(result.error, /credenciales/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('saveGoogleMapsApiKeyToSysConfig stores googleMapsApiKey in geolatina_sys_config and buildGoogleMapsScriptUrl builds exact script URL', () => {
  const store: Record<string, string> = {};
  const mockStorage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  };

  const saved = saveGoogleMapsApiKeyToSysConfig('AIzaSyTestProdKey123', mockStorage);
  assert.equal(saved.googleMapsApiKey, 'AIzaSyTestProdKey123');

  const rawJson = JSON.parse(store[SYS_CONFIG_STORAGE_KEY]);
  assert.equal(rawJson.googleMapsApiKey, 'AIzaSyTestProdKey123');

  const loaded = loadSysConfig(mockStorage);
  assert.equal(loaded.googleMapsApiKey, 'AIzaSyTestProdKey123');

  const scriptUrl = buildGoogleMapsScriptUrl(loaded.googleMapsApiKey, 'geometry,places,marker');
  assert.equal(
    scriptUrl,
    'https://maps.googleapis.com/maps/api/js?key=AIzaSyTestProdKey123&libraries=geometry,places,marker'
  );
});

test('canUserAccessTicConfig restricts TIC connection configurations strictly to ADMIN profile and user XBRIONES', () => {
  // Unauthenticated / null session -> false
  assert.equal(canUserAccessTicConfig(null), false);
  assert.equal(canUserAccessTicConfig(undefined), false);

  // ADMIN profile -> true
  assert.equal(canUserAccessTicConfig({ usuario: 'CYAGUACHI', rol: 'ADMIN' }), true);
  assert.equal(canUserAccessTicConfig({ usuario: 'otro_admin', rol: 'admin' }), true);

  // User XBRIONES -> true (regardless of casing or assigned Syspro role)
  assert.equal(canUserAccessTicConfig({ usuario: 'XBRIONES', rol: 'ADMIN' }), true);
  assert.equal(canUserAccessTicConfig({ usuario: 'xbriones', rol: 'SUPERVISOR' }), true);
  assert.equal(canUserAccessTicConfig({ usuario: 'XBRIONES', rol: 'JEFE LOGISTICA' }), true);

  // Other profiles and users -> false
  assert.equal(canUserAccessTicConfig({ usuario: 'JPEREZ', rol: 'VENDEDOR' }), false);
  assert.equal(canUserAccessTicConfig({ usuario: 'MGOMEZ', rol: 'SUPERVISOR' }), false);
  assert.equal(canUserAccessTicConfig({ usuario: 'LRAMIREZ', rol: 'JEFE DE VENTAS' }), false);
  assert.equal(canUserAccessTicConfig({ usuario: 'ACASTRO', rol: 'JEFE DE COMPRAS' }), false);
  assert.equal(canUserAccessTicConfig({ usuario: 'DVERA', rol: 'AUXILIAR DE BODEGA' }), false);
});

test('buildAndroidCapacitorConfigBundle generates capacitor.config.json, AndroidManifest.xml with ACCESS_FINE_LOCATION and INTERNET, and MainActivity.java', () => {
  const config = getDefaultSysConfig();
  const bundle = buildAndroidCapacitorConfigBundle(config);

  assert.equal(bundle.capacitorConfigJson.appId, 'com.industriallatina.geolatina');
  assert.equal(bundle.capacitorConfigJson.server.url, 'https://geolatina.ai.studio/');
  assert.match(bundle.androidManifestXml, /ACCESS_FINE_LOCATION/);
  assert.match(bundle.androidManifestXml, /INTERNET/);
  assert.match(bundle.mainActivityJava, /AppCompatActivity/);
  assert.match(bundle.mainActivityJava, /ACCESS_FINE_LOCATION/);
});

test('buildLoginRequestPayload trims user and apiKey, preserves password case, and includes ApiKey + apiKey', () => {
  const payload = buildLoginRequestPayload({
    user: '  xbriones  ',
    pass: 'MiClave$2026',
    apiKey: '  LATINA-SECRET-9876  ',
  });
  assert.deepEqual(payload, {
    user: 'xbriones',
    pass: 'MiClave$2026',
    ApiKey: 'LATINA-SECRET-9876',
    apiKey: 'LATINA-SECRET-9876',
  });
});

test('maskApiKeyForDiagnostic masks secrets without revealing full key', () => {
  assert.equal(maskApiKeyForDiagnostic(''), 'No configurada');
  assert.equal(maskApiKeyForDiagnostic('   '), 'No configurada');
  assert.equal(maskApiKeyForDiagnostic('abc'), '••••');
  assert.equal(maskApiKeyForDiagnostic('LATINA-SECRET-9876'), '••••9876');
});

test('extractRealServerErrorMessage extracts real backend messages without masking 401', () => {
  assert.equal(
    extractRealServerErrorMessage({ mensaje: 'API Key inválida o expirada' }, undefined, 401),
    'API Key inválida o expirada'
  );
  assert.equal(
    extractRealServerErrorMessage({ message: 'Unauthorized: invalid X-API-KEY' }, undefined, 401),
    'Unauthorized: invalid X-API-KEY'
  );
  assert.equal(
    extractRealServerErrorMessage({ title: 'Unauthorized', detail: 'Token rejected' }, undefined, 401),
    'Token rejected'
  );
  assert.equal(
    extractRealServerErrorMessage(null, '<html><head><title>401.2 - Unauthorized</title></head></html>', 401),
    '401.2 - Unauthorized'
  );
  assert.equal(
    extractRealServerErrorMessage(null, 'API Key requerida en cuerpo JSON', 401),
    'API Key requerida en cuerpo JSON'
  );
});

test('authenticateLatinaUser sends trimmed ApiKey, apiKey, and X-API-KEY header and retries once in UPPERCASE on HTTP 401', async () => {
  const config = {
    ...getDefaultSysConfig(),
    baseUrl: 'https://syspro.example.internal/',
    apiKey: '  KEY-LATINA-4321  ',
  };

  const calls: Array<{ body: any; headers: Record<string, string> }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: any, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    const headers = (init?.headers || {}) as Record<string, string>;
    calls.push({ body, headers });

    if (calls.length === 1) {
      return new Response(JSON.stringify({ mensaje: 'Usuario en minúsculas no encontrado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify([
        {
          nombre: 'XAVIER BRIONES',
          user: 'XBRIONES',
          rol: 'ADMIN',
          supervisor: '',
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const result = await authenticateLatinaUser(
      {
        usuario: '  xbriones ',
        password: 'ExactCasePass!1',
      },
      config
    );

    assert.equal(result.ok, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].body.user, 'xbriones');
    assert.equal(calls[1].body.user, 'XBRIONES');
    assert.equal(calls[0].body.pass, 'ExactCasePass!1');
    assert.equal(calls[1].body.pass, 'ExactCasePass!1');
    assert.equal(calls[0].body.ApiKey, 'KEY-LATINA-4321');
    assert.equal(calls[0].body.apiKey, 'KEY-LATINA-4321');
    assert.equal(calls[0].headers['X-API-KEY'], 'KEY-LATINA-4321');
    assert.equal(calls[0].headers['X-Latina-ApiKey'], 'KEY-LATINA-4321');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('authenticateLatinaUser surfaces real HTTP 401 server message and does not retry when username is already UPPERCASE', async () => {
  const config = {
    ...getDefaultSysConfig(),
    baseUrl: 'https://syspro.example.internal',
    apiKey: 'BAD-KEY-0000',
  };

  let callCount = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    callCount += 1;
    return new Response(JSON.stringify({ mensaje: 'API Key inválida para LatinaWebApi' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const result = await authenticateLatinaUser(
      {
        usuario: 'XBRIONES',
        password: 'SomePassword',
      },
      config
    );

    assert.equal(callCount, 1);
    assert.equal(result.ok, false);
    assert.equal(result.httpStatus, 401);
    assert.ok(result.error);
    assert.match(result.error, /HTTP 401/);
    assert.match(result.error, /API Key inválida para LatinaWebApi/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('saveSysConfig and loadSysConfig persist trimmed baseUrl, authEndpoint, and apiKey across reload', () => {
  const store: Record<string, string> = {};
  const mockStorage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  };

  const base = getDefaultSysConfig();
  saveSysConfig(
    {
      ...base,
      baseUrl: '  https://api.industriallatina.com:7070/  ',
      authEndpoint: '  /api/syspro/users  ',
      apiKey: '  KEY-PERSIST-8899  ',
    },
    mockStorage
  );

  const reloaded = loadSysConfig(mockStorage);
  assert.equal(reloaded.baseUrl, 'https://api.industriallatina.com:7070');
  assert.equal(reloaded.authEndpoint, '/api/syspro/users');
  assert.equal(reloaded.apiKey, 'KEY-PERSIST-8899');
});

test('pingLatinaApiServer sends ApiKey/apiKey + X-API-KEY and returns diagnostic URL, HTTP code, real message, and masked key', async () => {
  const config = {
    ...getDefaultSysConfig(),
    baseUrl: 'https://syspro.example.internal',
    authEndpoint: '/api/syspro/users',
    apiKey: 'PING-KEY-5678',
  };

  let capturedBody: any = null;
  let capturedHeaders: Record<string, string> = {};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: any, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body || '{}'));
    capturedHeaders = (init?.headers || {}) as Record<string, string>;
    return new Response(JSON.stringify({ mensaje: 'API Key rechazada por el servidor' }), {
      status: 401,
      statusText: 'Unauthorized',
      headers: {
        'Content-Type': 'application/json',
        'x-geolatina-target-url': 'https://syspro.example.internal/api/syspro/users',
        'x-geolatina-apikey-source': 'client',
        'x-geolatina-apikey-masked': '****5678',
      },
    });
  }) as typeof fetch;

  try {
    const diag = await pingLatinaApiServer(config);
    assert.equal(capturedBody.ApiKey, 'PING-KEY-5678');
    assert.equal(capturedBody.apiKey, 'PING-KEY-5678');
    assert.equal(capturedHeaders['X-API-KEY'], 'PING-KEY-5678');
    assert.equal(diag.ok, false);
    assert.equal(diag.httpStatus, 401);
    assert.equal(diag.resolvedTargetUrl, 'https://syspro.example.internal/api/syspro/users');
    assert.equal(diag.realServerMessage, 'API Key rechazada por el servidor');
    assert.equal(diag.apiKeyPresent, true);
    assert.equal(diag.apiKeyMasked, '****5678');
    assert.equal(diag.apiKeySource, 'client');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pingLatinaApiServer interprets structured HTTP 200 unreachable probe response cleanly without false ok', async () => {
  const config = {
    ...getDefaultSysConfig(),
    baseUrl: 'http://181.78.203.134:7070',
    authEndpoint: '/api/syspro/users',
    apiKey: 'PING-KEY-9999',
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        ok: false,
        reachable: false,
        code: 'SYSPRO_UNREACHABLE',
        upstreamStatus: 502,
        error: 'No se pudo conectar con el servidor Syspro.',
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'x-geolatina-target-url': 'http://181.78.203.134:7070/api/syspro/users',
          'x-geolatina-apikey-source': 'client',
          'x-geolatina-apikey-masked': '****9999',
        },
      }
    )) as typeof fetch;

  try {
    const diag = await pingLatinaApiServer(config);
    assert.equal(diag.ok, false);
    assert.equal(diag.serverReachable, false);
    assert.equal(diag.networkError, true);
    assert.equal(diag.httpStatus, 502);
    assert.ok(diag.realServerMessage);
    assert.match(diag.realServerMessage, /No se pudo conectar/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


