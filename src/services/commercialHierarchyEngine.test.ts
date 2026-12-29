import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommercialHierarchyTree,
  parseSysproUsersPayload,
  resolveHierarchyLevelAndProfile,
  resolveVisibleUsernamesForHierarchyScope,
} from './commercialHierarchyEngine';
import { ManagedUserAccessRecord } from './userAccessManagementEngine';

test('resolveHierarchyLevelAndProfile maps 4 levels accurately including XBRIONES override', () => {
  assert.deepEqual(resolveHierarchyLevelAndProfile('VENDEDOR', 'XBRIONES'), {
    level: 4,
    profileId: 'SUPER_ADMIN',
    roleDisplayLabel: 'Super Admin',
  });
  assert.equal(resolveHierarchyLevelAndProfile('JEFE DE VENTAS').level, 3);
  assert.equal(resolveHierarchyLevelAndProfile('SUPERVISOR').level, 2);
  assert.equal(resolveHierarchyLevelAndProfile('GESTOR(A) DE COBRANZA').profileId, 'COBRANZA_CARTERA');
  assert.equal(resolveHierarchyLevelAndProfile('VENDEDOR').level, 1);
});

test('parseSysproUsersPayload normalizes flexible API payloads and deduplicates', () => {
  const payload = {
    usuarios: [
      {
        user: 'jefe01',
        nombre: 'Ing. Ana Torres',
        rol: 'JEFE DE VENTAS',
        zona: 'Costa',
        activo: true,
      },
      {
        usuario: 'sup01',
        nombreCompleto: 'Luis Mendoza',
        rol: 'SUPERVISOR',
        zona: 'Guayaquil Norte',
        jefeVentas: 'jefe01',
      },
      {
        codigoUsuario: 'VEND-09',
        usuario: 'vend09',
        nombre: 'Pedro Castro',
        rol: 'VENDEDOR',
        zona: 'Guayaquil Norte',
        supervisor: 'sup01',
      },
      {
        usuario: 'vend09', // duplicate ignored
        nombre: 'Duplicado',
        rol: 'VENDEDOR',
      },
    ],
  };

  const parsed = parseSysproUsersPayload(payload);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].hierarchyLevel, 3);
  assert.equal(parsed[1].hierarchyLevel, 2);
  assert.equal(parsed[2].codigoUsuario, 'VEND-09');
  assert.equal(parsed[2].supervisorAsignado, 'sup01');
});

test('buildCommercialHierarchyTree builds 4-level tree with live stats and cascade scope', () => {
  const users: ManagedUserAccessRecord[] = [
    {
      usuario: 'XBRIONES',
      nombreCompleto: 'Xavier Briones',
      rolSyspro: 'ADMIN',
      sucursal: 'Nacional',
      zona: 'Nacional',
      hierarchyLevel: 4,
      validationStatus: 'VALIDADO',
      sysproVerified: true,
      permissionOverrides: {},
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      usuario: 'jefe_costa',
      nombreCompleto: 'Ana Torres',
      rolSyspro: 'JEFE DE VENTAS',
      sucursal: 'Costa',
      zona: 'Costa',
      hierarchyLevel: 3,
      validationStatus: 'VALIDADO',
      sysproVerified: true,
      permissionOverrides: {},
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      usuario: 'sup_norte',
      nombreCompleto: 'Luis Mendoza',
      rolSyspro: 'SUPERVISOR',
      sucursal: 'Guayaquil Norte',
      zona: 'Guayaquil Norte',
      jefeVentasAsignado: 'jefe_costa',
      hierarchyLevel: 2,
      validationStatus: 'VALIDADO',
      sysproVerified: true,
      permissionOverrides: {},
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      usuario: 'vend_01',
      nombreCompleto: 'Pedro Castro',
      rolSyspro: 'VENDEDOR',
      sucursal: 'Guayaquil Norte',
      zona: 'Guayaquil Norte',
      supervisorAsignado: 'sup_norte',
      hierarchyLevel: 1,
      validationStatus: 'VALIDADO',
      sysproVerified: true,
      permissionOverrides: {},
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  const tree = buildCommercialHierarchyTree(users, {
    vend_01: {
      usuario: 'vend_01',
      connectionStatus: 'EN_RUTA',
      lastGpsSyncAt: new Date().toISOString(),
      lat: -2.17,
      lng: -79.9,
      speedKmh: 35,
    },
  });

  assert.equal(tree.length, 1);
  assert.equal(tree[0].usuario, 'XBRIONES');
  assert.equal(tree[0].stats.totalDescendants, 3);
  assert.equal(tree[0].stats.enRutaCount, 1);
  assert.equal(tree[0].children[0].usuario, 'jefe_costa');
  assert.equal(tree[0].children[0].children[0].usuario, 'sup_norte');
  assert.equal(tree[0].children[0].children[0].children[0].usuario, 'vend_01');

  // XBRIONES gets global visibility (null) when ALL selected
  const globalScope = resolveVisibleUsernamesForHierarchyScope({
    roots: tree,
    viewerUsername: 'XBRIONES',
    viewerLevel: 4,
  });
  assert.equal(globalScope, null);

  // Selecting sup_norte filters down to sup_norte + vend_01
  const supScope = resolveVisibleUsernamesForHierarchyScope({
    roots: tree,
    viewerUsername: 'XBRIONES',
    viewerLevel: 4,
    selectedSupervisorUsername: 'sup_norte',
  });
  assert.ok(supScope);
  assert.equal(supScope.has('sup_norte'), true);
  assert.equal(supScope.has('vend_01'), true);
  assert.equal(supScope.has('jefe_costa'), false);
});

test('hierarchy engine safely handles 0 users, null fields, nonexistent supervisors, and circular node cycles', async () => {
  const { collectDescendantUsernames, findHierarchyNodeByUsername } = await import(
    './commercialHierarchyEngine'
  );

  // 0 users
  assert.deepEqual(buildCommercialHierarchyTree([]), []);

  // Corrupt/null fields & nonexistent supervisor
  const messyUsers = [
    null as unknown as ManagedUserAccessRecord,
    { usuario: '' } as unknown as ManagedUserAccessRecord,
    {
      usuario: 'exec_orphan',
      nombreCompleto: undefined as unknown as string,
      rolSyspro: undefined as unknown as string,
      sucursal: '',
      zona: '',
      supervisorAsignado: 'SUPERVISOR_INEXISTENTE_999',
      jefeVentasAsignado: 'JEFE_INEXISTENTE_999',
      validationStatus: 'VALIDADO' as const,
      sysproVerified: false,
      permissionOverrides: {},
      createdAt: '',
      updatedAt: '',
    },
  ];
  const tree = buildCommercialHierarchyTree(messyUsers);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].usuario, 'exec_orphan');
  assert.equal(tree[0].zona, 'Nacional');

  // Circular graph protection (A -> B -> A)
  const nodeA = { ...tree[0], usuario: 'sup_a', id: 'hier-sup_a', children: [] as any[] };
  const nodeB = { ...tree[0], usuario: 'sup_b', id: 'hier-sup_b', children: [nodeA] };
  nodeA.children.push(nodeB);

  const descendants = collectDescendantUsernames(nodeA);
  assert.deepEqual(descendants.sort(), ['sup_a', 'sup_b']);
  assert.equal(findHierarchyNodeByUsername([nodeA], 'nonexistent_user'), null);
  assert.equal(findHierarchyNodeByUsername([nodeA], 'sup_b')?.usuario, 'sup_b');
});

