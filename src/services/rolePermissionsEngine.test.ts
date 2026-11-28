import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROLE_PERMISSIONS_STORAGE_KEY,
  buildEffectiveSessionForProfile,
  getDefaultPermissionsForProfile,
  getDefaultRolePermissionsConfig,
  inferSystemProfileFromSession,
  isXbrionesSuperAdmin,
  loadRolePermissionsConfig,
  saveRolePermissionsConfig,
} from './rolePermissionsEngine';
import { resolveEffectiveCascadeFilter } from './commercialIntelligenceEngine';
import { LatinaUserSession } from './latinaApiEngine';

const XBRIONES_SESSION: LatinaUserSession = {
  usuario: 'XBRIONES',
  nombreCompleto: 'Briones Narváez Xavier Benji',
  rol: 'ADMIN',
  hierarchyLevel: 4,
  admUserRole: 'Syspro_ADMIN_N4',
  permisos: ['GEOLATINA_TOTAL_CONTROL'],
  token: 'tok-xbriones',
  sucursal: 'Matriz Guayaquil',
  aplicacion: 'GEOLATINA',
  timestamp: Date.now(),
  expiresAt: Date.now() + 3600_000,
  authMode: 'API_IIS_LIVE',
  mappedGeoLatinaRole: 'DIRECTOR_GENERAL',
  mappedGeoLatinaUserId: 'usr-dir',
};

const OTHER_ADMIN_SESSION: LatinaUserSession = {
  ...XBRIONES_SESSION,
  usuario: 'ralcivar',
  nombreCompleto: 'Ing. Roberto Alcívar',
  rol: 'ADMIN',
};

describe('rolePermissionsEngine — Seguridad XBRIONES, Simulación de Perfil y Matriz de Permisos', () => {
  it('restringe estrictamente el modo cambio de perfil exclusivamente al usuario XBRIONES', () => {
    assert.equal(isXbrionesSuperAdmin(XBRIONES_SESSION), true);
    assert.equal(isXbrionesSuperAdmin({ usuario: 'xbriones' }), true);
    assert.equal(isXbrionesSuperAdmin(OTHER_ADMIN_SESSION), false);
    assert.equal(isXbrionesSuperAdmin({ usuario: 'cvera' }), false);
    assert.equal(isXbrionesSuperAdmin(null), false);

    // Aunque se pase impersonation a un usuario distinto a XBRIONES, nunca se simula
    const blocked = buildEffectiveSessionForProfile(OTHER_ADMIN_SESSION, {
      profileId: 'EJECUTIVO_VENTAS',
      specificUserId: 'agt-1',
    });
    assert.equal(blocked.isImpersonating, false);
    assert.equal(blocked.activeSession?.usuario, 'ralcivar');
  });

  it('separa realUser de activeProfile y conecta la simulación con la Cascada Jerárquica ERP', () => {
    // 1. Simular como Supervisor de Zona: Lic. Mariana Paredes (usr-sup-norte)
    const supResult = buildEffectiveSessionForProfile(XBRIONES_SESSION, {
      profileId: 'SUPERVISOR_ZONA',
      specificUserId: 'usr-sup-norte',
    });
    assert.equal(supResult.isImpersonating, true);
    assert.equal(supResult.activeProfileId, 'SUPERVISOR_ZONA');
    assert.equal(supResult.activeSession?.nombreCompleto, 'Lic. Mariana Paredes');
    assert.equal(XBRIONES_SESSION.usuario, 'XBRIONES'); // realUser intacto

    const supCascade = resolveEffectiveCascadeFilter(supResult.activeSession, {
      supervisorId: 'ALL',
      executiveId: 'ALL',
      clientId: 'ALL',
    });
    assert.equal(supCascade.hierarchyLevel, 2);
    assert.equal(supCascade.canSelectSupervisor, false);
    assert.equal(supCascade.effectiveSupervisorId, 'usr-sup-norte');

    // 2. Simular como Ejecutivo de Ventas: Carlos Vera (agt-1)
    const execResult = buildEffectiveSessionForProfile(XBRIONES_SESSION, {
      profileId: 'EJECUTIVO_VENTAS',
      specificUserId: 'agt-1',
    });
    assert.equal(execResult.isImpersonating, true);
    assert.equal(execResult.activeProfileId, 'EJECUTIVO_VENTAS');
    assert.equal(execResult.activeSession?.mappedGeoLatinaUserId, 'agt-1');

    const execCascade = resolveEffectiveCascadeFilter(execResult.activeSession, {
      supervisorId: 'ALL',
      executiveId: 'ALL',
      clientId: 'ALL',
    });
    assert.equal(execCascade.hierarchyLevel, 1);
    assert.equal(execCascade.canSelectSupervisor, false);
    assert.equal(execCascade.canSelectExecutive, false);
    assert.equal(execCascade.effectiveExecutiveId, 'agt-1');

    // 3. Simular como Cobranza / Cartera -> Nivel 3 con visión nacional de facturas
    const cobResult = buildEffectiveSessionForProfile(XBRIONES_SESSION, {
      profileId: 'COBRANZA_CARTERA',
      specificUserId: 'usr-cobranza',
    });
    assert.equal(cobResult.isImpersonating, true);
    assert.equal(cobResult.activeProfileId, 'COBRANZA_CARTERA');
    const cobCascade = resolveEffectiveCascadeFilter(cobResult.activeSession, {
      supervisorId: 'ALL',
      executiveId: 'ALL',
      clientId: 'ALL',
    });
    assert.equal(cobCascade.hierarchyLevel, 3);
    assert.equal(cobCascade.canSelectSupervisor, true);

    // 4. Volver a Super Admin restaura sesión real XBRIONES
    const restored = buildEffectiveSessionForProfile(XBRIONES_SESSION, null);
    assert.equal(restored.isImpersonating, false);
    assert.equal(restored.activeProfileId, 'SUPER_ADMIN');
    assert.equal(restored.activeSession?.usuario, 'XBRIONES');
  });

  it('persiste y recarga la matriz rolePermissionsConfig y restablece valores por defecto', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    const initial = getDefaultRolePermissionsConfig();
    assert.equal(initial.SUPER_ADMIN.accesoConexionesTicApi, true);
    assert.equal(initial.EJECUTIVO_VENTAS.verAlertasGpsAntifraude, false);
    assert.equal(initial.COBRANZA_CARTERA.facturasCobros, true);
    assert.equal(initial.COBRANZA_CARTERA.mapaSatelital, false);

    const modified = {
      ...initial,
      EJECUTIVO_VENTAS: {
        ...initial.EJECUTIVO_VENTAS,
        verCupoSaldoCredito: false,
        enviarReciboWhatsApp: false,
      },
    };

    saveRolePermissionsConfig(modified, mockStorage);
    assert.ok(store.has(ROLE_PERMISSIONS_STORAGE_KEY));

    const reloaded = loadRolePermissionsConfig(mockStorage);
    assert.equal(reloaded.EJECUTIVO_VENTAS.verCupoSaldoCredito, false);
    assert.equal(reloaded.EJECUTIVO_VENTAS.enviarReciboWhatsApp, false);
    assert.equal(reloaded.EJECUTIVO_VENTAS.facturasCobros, true);

    const resetExec = getDefaultPermissionsForProfile('EJECUTIVO_VENTAS');
    assert.equal(resetExec.verCupoSaldoCredito, true);
    assert.equal(resetExec.enviarReciboWhatsApp, true);
  });

  it('infiere correctamente el perfil para sesiones regulares y Cobranza', () => {
    assert.equal(inferSystemProfileFromSession(XBRIONES_SESSION), 'SUPER_ADMIN');
    assert.equal(
      inferSystemProfileFromSession({ usuario: 'promero', rol: 'COBRANZA_CARTERA' }),
      'COBRANZA_CARTERA'
    );
    assert.equal(
      inferSystemProfileFromSession({ usuario: 'mparedes', rol: 'SUPERVISOR VENTAS' }),
      'SUPERVISOR_ZONA'
    );
    assert.equal(
      inferSystemProfileFromSession({ usuario: 'cvera', rol: 'EJECUTIVO DE VENTAS' }),
      'EJECUTIVO_VENTAS'
    );
  });
});
