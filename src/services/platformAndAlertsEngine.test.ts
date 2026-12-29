import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedCriticalAlerts,
  computePlatformStatusData,
  formatFraudAlertTitle,
  formatOperationalAlertTitle,
} from './platformAndAlertsEngine';
import {
  TEST_AGENTS_STATE,
  TEST_ALERTS,
  TEST_FRAUD_ALERTS,
} from './commercialFixtures.test';
import { getDefaultSysConfig, LatinaUserSession } from './latinaApiEngine';
import { loadAuditLogs } from './geoAuditLogger';

const ALL_AGENTS = Object.values(TEST_AGENTS_STATE);
const DEFAULT_CONFIG = getDefaultSysConfig();
const MOCK_SESSION: LatinaUserSession = {
  usuario: 'XBRIONES',
  nombreCompleto: 'Briones Narváez Xavier Benji',
  rol: 'ADMINISTRADOR',
  admUserRole: 'ADMIN',
  permisos: ['ALL'],
  token: 'test-token',
  sucursal: 'Matriz Guayaquil',
  aplicacion: 'GEOLATINA',
  authMode: 'API_IIS_LIVE',
  mappedGeoLatinaRole: 'DIRECTOR_GENERAL',
  mappedGeoLatinaUserId: 'usr-dir-1',
  timestamp: Date.now(),
  expiresAt: Date.now() + 8 * 3600 * 1000,
};

describe('platformAndAlertsEngine — Estado de Plataforma y Centro Unificado de Alertas Críticas', () => {
  it('calcula correctamente la telemetría de flota, batería promedio y checklist de servicios cuando la plataforma está operativa', () => {
    const data = computePlatformStatusData({
      apiSemaphore: 'CONNECTED',
      latinaConfig: { ...DEFAULT_CONFIG, baseUrl: 'https://syspro.latina.ec' },
      latinaSession: MOCK_SESSION,
      lastPingLatencyMs: 42,
      agents: ALL_AGENTS,
      auditLogs: loadAuditLogs(),
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
      activeProfileLabel: 'Super Administrador / Director General',
    });

    assert.equal(data.overallStatus, 'OPERATIVO');
    assert.equal(data.overallLabel, 'Plataforma Operativa');
    assert.notEqual(data.apiBaseUrl, 'No configurado');
    assert.equal(data.totalAgents, 4);
    assert.equal(data.onlineAgents, 3);
    assert.equal(data.offlineAgents, 1);
    assert.equal(data.lastPingLatencyMs, 42);
    assert.equal(data.browserGpsPermission, 'ACTIVO');
    assert.equal(data.activeUsername, 'XBRIONES');
    assert.ok(data.avgBatteryPercent > 0 && data.avgBatteryPercent <= 100);
    assert.equal(data.services.length, 5);
    assert.ok(data.services.every((s) => s.name.length > 0 && s.statusLabel.length > 0 && !s.endpointOrDetail.includes('No configurado')));
  });

  it('refleja estados de contingencia y sin enlace API con etiquetas claras', () => {
    const contingency = computePlatformStatusData({
      apiSemaphore: 'CONTINGENCY',
      latinaConfig: DEFAULT_CONFIG,
      latinaSession: MOCK_SESSION,
      agents: ALL_AGENTS,
      auditLogs: [],
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
      activeProfileLabel: 'Super Administrador',
    });
    assert.equal(contingency.overallStatus, 'ADVERTENCIA');
    assert.equal(contingency.overallLabel, 'Modo Contingencia');

    const unconfigured = computePlatformStatusData({
      apiSemaphore: 'UNCONFIGURED',
      latinaConfig: { ...DEFAULT_CONFIG, baseUrl: '' },
      latinaSession: MOCK_SESSION,
      agents: [],
      auditLogs: [],
      isGpsLiveActive: false,
      gpsPermissionDenied: true,
      activeProfileLabel: 'Super Administrador',
    });
    assert.equal(unconfigured.overallStatus, 'CRITICO');
    assert.equal(unconfigured.overallLabel, 'Enlace API Pendiente');
    assert.equal(unconfigured.browserGpsPermission, 'BLOQUEADO');
    assert.equal(unconfigured.avgBatteryPercent, 0);
  });

  it('unifica y reconcilia exactamente alertas Anti-Fraude GPS y Operativas en Ruta sin códigos SNAKE_CASE ni backticks', () => {
    const fraudAlerts = TEST_FRAUD_ALERTS;
    const summary = buildUnifiedCriticalAlerts({
      scopeLabel: 'Consolidado Nacional',
      scopedAgents: ALL_AGENTS,
      operationalAlerts: TEST_ALERTS,
      gpsFraudAlerts: fraudAlerts,
      canSeeFraudAlerts: true,
    });

    assert.equal(summary.openFraudCount, 1);
    assert.equal(summary.openOperationalCount, 1);
    assert.equal(summary.totalActive, summary.openFraudCount + summary.openOperationalCount);
    assert.equal(summary.totalActive, 2);
    assert.equal(summary.items.length >= 2, true);

    // Ningún título debe contener SNAKE_CASE ni backticks
    for (const item of summary.items) {
      assert.equal(item.title.includes('_'), false, `Título contiene guión bajo: ${item.title}`);
      assert.equal(item.title.includes('`'), false, `Título contiene backticks: ${item.title}`);
      assert.ok(item.executiveName.length > 0);
      assert.ok(item.timestampDisplay.length > 0);
    }

    // Las alertas activas deben ordenarse primero
    const firstActiveIndex = summary.items.findIndex((i) => !i.isResolved);
    const firstResolvedIndex = summary.items.findIndex((i) => i.isResolved);
    if (firstResolvedIndex !== -1) {
      assert.ok(firstActiveIndex < firstResolvedIndex);
    }
  });

  it('oculta alertas anti-fraude si canSeeFraudAlerts es false y respeta el alcance de agentes filtrados', () => {
    const fraudAlerts = TEST_FRAUD_ALERTS;
    const withoutFraudPerm = buildUnifiedCriticalAlerts({
      scopeLabel: 'Solo Operativas',
      scopedAgents: ALL_AGENTS,
      operationalAlerts: TEST_ALERTS,
      gpsFraudAlerts: fraudAlerts,
      canSeeFraudAlerts: false,
    });

    assert.equal(withoutFraudPerm.openFraudCount, 0);
    assert.equal(
      withoutFraudPerm.items.some((i) => i.category === 'ANTIFRAUDE_GPS'),
      false
    );
    assert.equal(withoutFraudPerm.totalActive, withoutFraudPerm.openOperationalCount);

    // Filtrar solo a un agente sin alertas activas ('exec-test-2')
    const onlyExec2 = buildUnifiedCriticalAlerts({
      scopeLabel: 'Ejecutivo Prueba 2',
      scopedAgents: [TEST_AGENTS_STATE['exec-test-2']],
      operationalAlerts: TEST_ALERTS,
      gpsFraudAlerts: fraudAlerts,
      canSeeFraudAlerts: true,
    });
    assert.equal(
      onlyExec2.items.every((i) => i.executiveId === 'exec-test-2'),
      true
    );
  });

  it('formatea títulos legibles en español para todos los tipos operativos y códigos de fraude', () => {
    assert.equal(formatOperationalAlertTitle('PARADA_PROLONGADA'), 'Parada Prolongada Sin Gestión');
    assert.equal(formatOperationalAlertTitle('FUERA_GEOCERCA'), 'Salida de Geocerca Asignada');
    assert.equal(formatOperationalAlertTitle('PANICO_SOS'), 'Botón de Pánico SOS Activado');
    assert.equal(
      formatFraudAlertTitle('Heurística #1: Velocidad Imposible (Teletransporte)', 'ALERTA_TELETRANSPORTE'),
      'Velocidad Imposible (Teletransporte)'
    );
    assert.equal(
      formatFraudAlertTitle('', 'ALERTA_MOCK_PRECISION'),
      'Precisión Fija Artificial (Fake GPS)'
    );
  });
});
