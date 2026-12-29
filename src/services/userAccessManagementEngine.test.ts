import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getInitialManagedUsersRegistry,
  resolveEffectivePermissionsForUser,
  toggleUserPermissionOverride,
  upsertManagedUserRecord,
  sanitizeManagedUserRecord,
  filterManagedUsers,
  computeUsersAccessStats,
  countEffectiveOverrides,
} from './userAccessManagementEngine';
import { getDefaultRolePermissionsConfig } from './rolePermissionsEngine';

test('resolveEffectivePermissionsForUser applies per-user overrides on top of base profile permissions', () => {
  const roleConfig = getDefaultRolePermissionsConfig();
  let users = getInitialManagedUsersRegistry();

  // Pre-validate a new VENDEDOR with custom overrides: hide facturasCobros, enable verAlertasGpsAntifraude
  users = upsertManagedUserRecord(users, {
    usuario: 'jramirez',
    nombreCompleto: 'Juan Ramírez',
    rolSyspro: 'VENDEDOR',
    sucursal: 'Zona Norte',
    validationStatus: 'VALIDADO',
    sysproVerified: true,
    validatedBy: 'XBRIONES',
    permissionOverrides: {
      facturasCobros: false,
      verAlertasGpsAntifraude: true,
    },
  });

  const resolved = resolveEffectivePermissionsForUser(
    { usuario: 'JRAMIREZ', rol: 'VENDEDOR' },
    roleConfig,
    users
  );

  assert.equal(resolved.effectiveProfileId, 'EJECUTIVO_VENTAS');
  assert.equal(resolved.validationStatus, 'VALIDADO');
  assert.equal(resolved.isBlocked, false);
  assert.equal(resolved.hasCustomOverrides, true);
  assert.equal(resolved.overrideCount, 2);
  assert.equal(resolved.permissions.facturasCobros, false);
  assert.equal(resolved.permissions.verAlertasGpsAntifraude, true);
  // Untouched permissions inherit cleanly from EJECUTIVO_VENTAS
  assert.equal(resolved.permissions.mapaSatelital, true);
  assert.equal(resolved.permissions.accesoConexionesTicApi, false);
});

test('blocking a user marks isBlocked=true while protecting root XBRIONES from self-lockout', () => {
  const roleConfig = getDefaultRolePermissionsConfig();
  let users = getInitialManagedUsersRegistry();

  users = upsertManagedUserRecord(users, {
    usuario: 'cvera',
    validationStatus: 'BLOQUEADO',
  });
  const blockedRes = resolveEffectivePermissionsForUser(
    { usuario: 'cvera', rol: 'VENDEDOR' },
    roleConfig,
    users
  );
  assert.equal(blockedRes.isBlocked, true);
  assert.equal(blockedRes.validationStatus, 'BLOQUEADO');

  // Even if XBRIONES record were tampered, XBRIONES cannot be locked out
  users = upsertManagedUserRecord(users, {
    usuario: 'XBRIONES',
    validationStatus: 'BLOQUEADO',
    permissionOverrides: { accesoConexionesTicApi: false },
  });
  const rootRes = resolveEffectivePermissionsForUser(
    { usuario: 'XBRIONES', rol: 'ADMIN' },
    roleConfig,
    users
  );
  assert.equal(rootRes.isBlocked, false);
  assert.equal(rootRes.validationStatus, 'VALIDADO');
  assert.equal(rootRes.permissions.accesoConexionesTicApi, true);
});

test('toggleUserPermissionOverride stores only deltas from base profile and cleans redundant keys', () => {
  const basePerms = getDefaultRolePermissionsConfig().EJECUTIVO_VENTAS;
  // Base has informesPdf: true, verAlertasGpsAntifraude: false
  let overrides = toggleUserPermissionOverride({}, basePerms, 'verAlertasGpsAntifraude');
  assert.equal(overrides.verAlertasGpsAntifraude, true);
  assert.equal(countEffectiveOverrides(overrides, basePerms), 1);

  // Toggling back removes the override key cleanly
  overrides = toggleUserPermissionOverride(overrides, basePerms, 'verAlertasGpsAntifraude');
  assert.equal('verAlertasGpsAntifraude' in overrides, false);
  assert.equal(countEffectiveOverrides(overrides, basePerms), 0);
});

test('sanitizeManagedUserRecord strips sensitive password fields and normalizes invalid statuses', () => {
  const sanitized = sanitizeManagedUserRecord({
    usuario: 'mlopez',
    nombreCompleto: 'María López',
    rolSyspro: 'VENDEDOR',
    pass: 'SUPER_SECRET_PASSWORD',
    password: 'ANOTHER_SECRET',
    validationStatus: 'INVALID_STATUS',
    permissionOverrides: { mapaSatelital: false, badValue: 'yes' },
  });

  assert.ok(sanitized);
  assert.equal(sanitized.validationStatus, 'PENDIENTE');
  assert.equal(sanitized.permissionOverrides.mapaSatelital, false);
  assert.equal('badValue' in sanitized.permissionOverrides, false);
  assert.equal('pass' in (sanitized as any), false);
  assert.equal('password' in (sanitized as any), false);
});

test('filterManagedUsers and computeUsersAccessStats accurately summarize and filter users', () => {
  const roleConfig = getDefaultRolePermissionsConfig();
  let users = getInitialManagedUsersRegistry();
  assert.equal(users.length, 0);

  users = upsertManagedUserRecord(users, {
    usuario: 'cvera',
    nombreCompleto: 'Carlos Vera',
    rolSyspro: 'VENDEDOR',
    validationStatus: 'BLOQUEADO',
    permissionOverrides: { informesPdf: false },
  });
  users = upsertManagedUserRecord(users, {
    usuario: 'promero',
    nombreCompleto: 'Paola Romero',
    rolSyspro: 'GESTOR(A) DE COBRANZA',
    assignedProfileId: 'COBRANZA_CARTERA',
    validationStatus: 'VALIDADO',
  });

  const stats = computeUsersAccessStats(users, roleConfig);
  assert.equal(stats.total, users.length);
  assert.equal(stats.blocked, 1);
  assert.equal(stats.customized, 1);
  assert.equal(stats.validated + stats.pending + stats.blocked, stats.total);

  const onlyBlocked = filterManagedUsers(users, { statusFilter: 'BLOQUEADO' });
  assert.equal(onlyBlocked.length, 1);
  assert.equal(onlyBlocked[0].usuario, 'cvera');

  const cobranzaUsers = filterManagedUsers(users, { profileFilter: 'COBRANZA_CARTERA' });
  assert.equal(cobranzaUsers.length, 1);
  assert.equal(cobranzaUsers[0].usuario, 'promero');
});
