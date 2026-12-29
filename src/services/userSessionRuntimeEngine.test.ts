import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSysproMappedIdentity,
  buildUserProfileFromSession,
  ensureAgentStateForSession,
  resolveInitialPrimaryModuleForProfile,
  validateSysproUpstreamOrigin,
} from './userSessionRuntimeEngine';
import {
  SYSPRO_CONFIGURED_ROLES,
  adaptLatinaApiResponse,
  getDefaultSysConfig,
  LatinaUserSession,
} from './latinaApiEngine';
import { INITIAL_AGENTS_STATE, INITIAL_USERS } from '../data/mockData';
import { resolveEffectiveCascadeFilter } from './commercialIntelligenceEngine';
import {
  TEST_HIERARCHY_EXECUTIVES,
  TEST_HIERARCHY_SUPERVISORS,
} from './commercialFixtures.test';

test('all 14 SYSPRO_CONFIGURED_ROLES resolve to valid hierarchy levels, profiles, and geo roles', () => {
  assert.equal(SYSPRO_CONFIGURED_ROLES.length, 14);

  for (const roleDef of SYSPRO_CONFIGURED_ROLES) {
    const resolved = resolveSysproMappedIdentity({
      usuario: `usr_${roleDef.codigo.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
      nombreCompleto: `Usuario ${roleDef.codigo}`,
      rol: roleDef.codigo,
      supervisor: 'Matriz Guayaquil',
    });

    assert.equal(resolved.hierarchyLevel, roleDef.nivel, `Level mismatch for ${roleDef.codigo}`);
    assert.ok(resolved.mappedUserId.length > 0, `Missing mappedUserId for ${roleDef.codigo}`);

    if (roleDef.codigo === 'ADMIN') {
      assert.equal(resolved.profileId, 'SUPER_ADMIN');
      assert.equal(resolved.geoRole, 'DIRECTOR_GENERAL');
    } else if (roleDef.codigo === 'GESTOR(A) DE COBRANZA') {
      assert.equal(resolved.profileId, 'COBRANZA_CARTERA');
    } else if (roleDef.nivel === 3) {
      assert.equal(resolved.profileId, 'JEFE_VENTAS');
      assert.equal(resolved.geoRole, 'DIRECTOR_GENERAL');
    } else if (roleDef.nivel === 2) {
      assert.equal(resolved.profileId, 'SUPERVISOR_ZONA');
      assert.equal(resolved.geoRole, 'SUPERVISOR_REGIONAL');
    } else if (roleDef.codigo === 'AUXILIAR DE BODEGA') {
      assert.equal(resolved.profileId, 'EJECUTIVO_VENTAS');
      assert.equal(resolved.geoRole, 'TRANSPORTISTA');
    } else {
      assert.equal(resolved.profileId, 'EJECUTIVO_VENTAS');
      assert.equal(resolved.geoRole, 'EJECUTIVO_VENTAS');
    }
  }
});

test('dynamic Syspro VENDEDOR gets isolated user ID and clean agent state without any hardcoded users', () => {
  const config = getDefaultSysConfig();
  const sysproPayload = [
    {
      nombre: 'María Fernanda López',
      user: 'MLOPEZ',
      rol: 'VENDEDOR',
      supervisor: 'Supervisor Prueba Norte',
      apiKey: 'syspro-live-token-1',
    },
  ];

  const session = adaptLatinaApiResponse(sysproPayload, config, 'MLOPEZ', config.defaultSucursal);
  assert.ok(session);
  assert.equal(session.nombreCompleto, 'María Fernanda López');
  assert.equal(session.rol, 'VENDEDOR');
  assert.equal(session.mappedGeoLatinaRole, 'EJECUTIVO_VENTAS');
  assert.equal(session.mappedGeoLatinaUserId, 'syspro-mlopez');

  const userProfile = buildUserProfileFromSession(session, INITIAL_USERS);
  assert.equal(userProfile.id, 'syspro-mlopez');
  assert.equal(userProfile.name, 'María Fernanda López');
  assert.equal(userProfile.role, 'EJECUTIVO_VENTAS');
  assert.equal(userProfile.avatar, '');

  const hydratedAgents = ensureAgentStateForSession(INITIAL_AGENTS_STATE, session, userProfile);
  assert.ok(hydratedAgents['syspro-mlopez'], 'Dynamic Syspro agent should be provisioned');
  assert.equal(hydratedAgents['syspro-mlopez'].user.name, 'María Fernanda López');
  assert.equal(hydratedAgents['syspro-mlopez'].currentStatus, 'activo_ruta');
  assert.equal(Object.keys(hydratedAgents).length, 1);
  assert.ok(Array.isArray(hydratedAgents['syspro-mlopez'].visits));

  const cascade = resolveEffectiveCascadeFilter(
    session,
    {
      supervisorId: 'ALL',
      executiveId: 'ALL',
      clientId: 'ALL',
    },
    {
      supervisors: TEST_HIERARCHY_SUPERVISORS,
      executives: TEST_HIERARCHY_EXECUTIVES,
    }
  );
  assert.equal(cascade.hierarchyLevel, 1);
  assert.equal(cascade.canSelectSupervisor, false);
  assert.equal(cascade.canSelectExecutive, false);
  assert.equal(cascade.effectiveExecutiveId, 'syspro-mlopez');
  assert.equal(cascade.availableExecutives[0].name, 'María Fernanda López');
});

test('GESTOR(A) DE COBRANZA gets COBRANZA_CARTERA profile, COBRANZAS_CARTERA landing tab, and receivable portfolio access', () => {
  const config = getDefaultSysConfig();
  const session = adaptLatinaApiResponse(
    [
      {
        nombre: 'Gestora Cobranza Real',
        user: 'GCOBRANZA',
        rol: 'GESTOR(A) DE COBRANZA',
        supervisor: 'Matriz Guayaquil',
        apiKey: 'syspro-live-token-2',
      },
    ],
    config,
    'GCOBRANZA',
    config.defaultSucursal
  );

  assert.ok(session);
  assert.equal(session.rol, 'GESTOR(A) DE COBRANZA');
  assert.equal(resolveInitialPrimaryModuleForProfile('COBRANZA_CARTERA'), 'COBRANZAS_CARTERA');

  const cascade = resolveEffectiveCascadeFilter(
    session,
    {
      supervisorId: 'ALL',
      executiveId: 'ALL',
      clientId: 'ALL',
    },
    {
      supervisors: TEST_HIERARCHY_SUPERVISORS,
      executives: TEST_HIERARCHY_EXECUTIVES,
    }
  );
  assert.equal(cascade.effectiveExecutiveId, 'ALL');
  assert.equal(cascade.canSelectExecutive, true);
  assert.ok(cascade.availableExecutives.length >= 2);
});

test('zone-scoped GESTOR(A) DE COBRANZA is restricted to their assigned supervisor zone receivables', () => {
  const session: LatinaUserSession = {
    usuario: 'cob_sur',
    nombreCompleto: 'Gestor Sur',
    rol: 'GESTOR(A) DE COBRANZA',
    hierarchyLevel: 1,
    admUserRole: 'Syspro_GESTOR_DE_COBRANZA_N1',
    permisos: [],
    token: 'tok',
    sucursal: 'Zona Sur Test',
    aplicacion: 'GEOLATINA',
    timestamp: Date.now(),
    expiresAt: Date.now() + 3600000,
    authMode: 'API_IIS_LIVE',
    mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL',
    mappedGeoLatinaUserId: 'sup-test-sur',
  };

  const cascade = resolveEffectiveCascadeFilter(
    session,
    {
      supervisorId: 'ALL',
      executiveId: 'ALL',
      clientId: 'ALL',
    },
    {
      supervisors: TEST_HIERARCHY_SUPERVISORS,
      executives: TEST_HIERARCHY_EXECUTIVES,
    }
  );
  assert.equal(cascade.effectiveSupervisorId, 'sup-test-sur');
  assert.equal(cascade.canSelectSupervisor, false);
  assert.equal(cascade.canSelectExecutive, true);
});

test('validateSysproUpstreamOrigin enforces allowlist and blocks SSRF loopback/private/metadata targets', () => {
  const defaultOrigin = 'http://181.78.203.134:7070';

  assert.equal(validateSysproUpstreamOrigin('http://181.78.203.134:7070', defaultOrigin), defaultOrigin);
  assert.equal(
    validateSysproUpstreamOrigin('https://api.industriallatina.com/syspro', defaultOrigin),
    'https://api.industriallatina.com'
  );
  // Blocked targets fall back safely to defaultOrigin
  assert.equal(validateSysproUpstreamOrigin('http://127.0.0.1:8080', defaultOrigin), defaultOrigin);
  assert.equal(validateSysproUpstreamOrigin('http://localhost:3000', defaultOrigin), defaultOrigin);
  assert.equal(validateSysproUpstreamOrigin('http://169.254.169.254/latest/meta-data', defaultOrigin), defaultOrigin);
  assert.equal(validateSysproUpstreamOrigin('http://10.0.0.5:7070', defaultOrigin), defaultOrigin);
  assert.equal(validateSysproUpstreamOrigin('http://192.168.1.10:7070', defaultOrigin), defaultOrigin);
  assert.equal(validateSysproUpstreamOrigin('https://evil.example.com', defaultOrigin), defaultOrigin);
  assert.equal(validateSysproUpstreamOrigin('file:///etc/passwd', defaultOrigin), defaultOrigin);
});
