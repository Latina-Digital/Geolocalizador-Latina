import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActiveTrackingSessionRecord,
  detectClientPlatform,
  isMobilePlatform,
  shouldRequireBackgroundTrackingGate,
} from './backgroundTrackingPersistence';
import {
  getProfileSpecificUsersFromManagedUsers,
  type ManagedUserProfileCandidate,
} from './rolePermissionsEngine';
import {
  HIERARCHY_EXECUTIVES,
  HIERARCHY_SUPERVISORS,
  INITIAL_CLIENT_PORTFOLIO,
  INITIAL_RECEIVABLE_INVOICES,
} from './commercialIntelligenceEngine';
import {
  INITIAL_AGENTS_STATE,
  INITIAL_ALERTS,
  INITIAL_DAILY_REPORTS,
  INITIAL_USERS,
} from '../data/mockData';

test('shouldRequireBackgroundTrackingGate blocks immediately after login when no active route exists', () => {
  const required = shouldRequireBackgroundTrackingGate({
    hasSession: true,
    activeTrackingSession: null,
    sessionUsername: 'XBRIONES',
    gpsPermissionState: 'prompt',
    isStandaloneLaunch: false,
    gateCompletedThisSession: false,
  });
  assert.equal(required, true);
});

test('shouldRequireBackgroundTrackingGate auto-resumes after reload when active route matches user and GPS is granted', () => {
  const activeSession = buildActiveTrackingSessionRecord({
    usuario: 'xbriones',
    nombreCompleto: 'Xavier Briones',
    rol: 'ADMINISTRADOR',
    nivelJerarquico: 4,
    apiBaseUrl: 'http://181.78.203.134:7070',
    apiKey: 'TEST_KEY',
    active: true,
    enRuta: true,
  });

  const required = shouldRequireBackgroundTrackingGate({
    hasSession: true,
    activeTrackingSession: activeSession,
    sessionUsername: 'XBRIONES',
    gpsPermissionState: 'granted',
    isStandaloneLaunch: true,
    gateCompletedThisSession: false,
  });
  assert.equal(required, false);
});

test('shouldRequireBackgroundTrackingGate ALWAYS blocks when GPS permission is denied, even if gate was completed', () => {
  const activeSession = buildActiveTrackingSessionRecord({
    usuario: 'FABARCA',
    nombreCompleto: 'F. Abarca',
    rol: 'EJECUTIVO',
    nivelJerarquico: 1,
    apiBaseUrl: 'http://181.78.203.134:7070',
    apiKey: 'TEST_KEY',
    active: true,
    enRuta: true,
  });

  const required = shouldRequireBackgroundTrackingGate({
    hasSession: true,
    activeTrackingSession: activeSession,
    sessionUsername: 'FABARCA',
    gpsPermissionState: 'denied',
    isStandaloneLaunch: false,
    gateCompletedThisSession: true,
  });
  assert.equal(required, true);
});

test('shouldRequireBackgroundTrackingGate blocks again after Finalizar Ruta stopped the session', () => {
  const stoppedSession = buildActiveTrackingSessionRecord({
    usuario: 'FABARCA',
    nombreCompleto: 'F. Abarca',
    rol: 'EJECUTIVO',
    nivelJerarquico: 1,
    apiBaseUrl: 'http://181.78.203.134:7070',
    apiKey: 'TEST_KEY',
    active: false,
    enRuta: false,
    stopReason: 'FINALIZAR_RUTA',
  });

  const required = shouldRequireBackgroundTrackingGate({
    hasSession: true,
    activeTrackingSession: stoppedSession,
    sessionUsername: 'FABARCA',
    gpsPermissionState: 'granted',
    isStandaloneLaunch: false,
    gateCompletedThisSession: false,
  });
  assert.equal(required, true);
});

test('detectClientPlatform classifies Android APK, Android Web, iOS Safari, and Windows Desktop accurately', () => {
  assert.equal(detectClientPlatform('Mozilla/5.0 (Linux; Android 14)', true), 'ANDROID_APK');
  assert.equal(detectClientPlatform('Mozilla/5.0 (Linux; Android 14) Chrome/124.0', false), 'ANDROID_WEB');
  assert.equal(detectClientPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)', false), 'IOS_SAFARI');
  assert.equal(detectClientPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', false), 'WINDOWS_DESKTOP');
  assert.equal(isMobilePlatform('ANDROID_APK'), true);
  assert.equal(isMobilePlatform('IOS_SAFARI'), true);
  assert.equal(isMobilePlatform('WINDOWS_DESKTOP'), false);
});

test('buildActiveTrackingSessionRecord normalizes username and uses Ecuador -05:00 timestamp', () => {
  const record = buildActiveTrackingSessionRecord({
    usuario: '  xbriones  ',
    nombreCompleto: 'Xavier Briones',
    rol: 'SUPER_ADMIN',
    nivelJerarquico: 4,
    codigoSupervisor: '  sup01 ',
    apiBaseUrl: 'http://181.78.203.134:7070///',
    apiKey: '  KEY123  ',
  });

  assert.equal(record.usuario, 'XBRIONES');
  assert.equal(record.codigoSupervisor, 'SUP01');
  assert.equal(record.apiBaseUrl, 'http://181.78.203.134:7070');
  assert.equal(record.apiKey, 'KEY123');
  assert.match(record.startedAt, /-05:00$/);
  assert.equal(record.active, true);
  assert.equal(record.enRuta, true);
});

test('Zero hardcoded fictitious users remain in production collections', () => {
  assert.equal(INITIAL_USERS.length, 0);
  assert.equal(Object.keys(INITIAL_AGENTS_STATE).length, 0);
  assert.equal(INITIAL_ALERTS.length, 0);
  assert.equal(INITIAL_DAILY_REPORTS.length, 0);
  assert.equal(HIERARCHY_SUPERVISORS.length, 0);
  assert.equal(HIERARCHY_EXECUTIVES.length, 0);
  assert.equal(INITIAL_CLIENT_PORTFOLIO.length, 0);
  assert.equal(INITIAL_RECEIVABLE_INVOICES.length, 0);
});

test('getProfileSpecificUsersFromManagedUsers dynamically builds profile switch list solely from real SYSPRO managedUsers', () => {
  const realSysproUsers: ManagedUserProfileCandidate[] = [
    {
      usuario: 'XBRIONES',
      nombreCompleto: 'Xavier Briones',
      rolSyspro: 'ADMIN',
      assignedProfileId: 'SUPER_ADMIN',
      zona: 'NACIONAL',
      validationStatus: 'VALIDADO',
    },
    {
      usuario: 'JRAMIREZ',
      nombreCompleto: 'Juan Ramirez',
      rolSyspro: 'SUPERVISOR VENTAS',
      assignedProfileId: 'SUPERVISOR_ZONA',
      zona: 'GUAYAQUIL',
      validationStatus: 'VALIDADO',
    },
    {
      usuario: 'FABARCA',
      nombreCompleto: 'Fernando Abarca',
      rolSyspro: 'VENDEDOR',
      assignedProfileId: 'EJECUTIVO_VENTAS',
      zona: 'GUAYAQUIL',
      validationStatus: 'VALIDADO',
    },
  ];

  const supervisors = getProfileSpecificUsersFromManagedUsers('SUPERVISOR_ZONA', realSysproUsers);
  assert.equal(supervisors.length, 1);
  assert.equal(supervisors[0].username, 'JRAMIREZ');

  const executives = getProfileSpecificUsersFromManagedUsers('EJECUTIVO_VENTAS', realSysproUsers);
  assert.equal(executives.length, 1);
  assert.equal(executives[0].username, 'FABARCA');

  // Con lista vacía, NUNCA debe inyectar usuarios ficticios
  assert.equal(getProfileSpecificUsersFromManagedUsers('SUPERVISOR_ZONA', []).length, 0);
  assert.equal(getProfileSpecificUsersFromManagedUsers('EJECUTIVO_VENTAS', []).length, 0);
});
