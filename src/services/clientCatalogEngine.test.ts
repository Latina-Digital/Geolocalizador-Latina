import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFICIAL_CLIENT_TYPES,
  applyClientUpdateToAgents,
  applyClientUpdateToInvoices,
  applyClientUpdateToPortfolio,
  isOfficialClientType,
  normalizeToOfficialClientType,
  validateClientDataUpdate,
} from './clientCatalogEngine';
import {
  TEST_AGENTS_STATE,
  TEST_CLIENT_PORTFOLIO,
  TEST_RECEIVABLE_INVOICES,
} from './commercialFixtures.test';

test('clientCatalogEngine — catálogo oficial de Tipos de Cliente y actualización en visita', async (t) => {
  await t.test('contiene exactamente los 10 tipos oficiales solicitados y excluye 07 EMPLEADOS', () => {
    assert.equal(OFFICIAL_CLIENT_TYPES.length, 10);
    assert.deepEqual(
      OFFICIAL_CLIENT_TYPES.map((o) => `${o.code}:${o.label}`),
      [
        '01:FERRETERIA',
        '02:PINTURERO',
        '03:CERAMIQUERO',
        '04:DISENSA',
        '05:DISTRIBUIDOR',
        '06:CADENA DE SUPERMERCADO',
        '08:ELECTRICO',
        '09:CONSUMIDOR FINAL',
        '10:AUTOSERVICIOS',
        '11:CONSTRUCTORA',
      ]
    );
    assert.equal(
      OFFICIAL_CLIENT_TYPES.some(
        (o) => o.code === '07' || o.label.toUpperCase().includes('EMPLEADO')
      ),
      false
    );
    assert.equal(isOfficialClientType('EMPLEADOS'), false);
    assert.equal(isOfficialClientType('07'), false);
    assert.equal(isOfficialClientType('DISENSA'), true);
    assert.equal(isOfficialClientType('CONSTRUCTORA'), true);
  });

  await t.test('normaliza valores legados y códigos al catálogo oficial sin devolver nunca EMPLEADOS', () => {
    assert.equal(normalizeToOfficialClientType('Ferretería Industrial AA'), 'FERRETERIA');
    assert.equal(normalizeToOfficialClientType('Almacén Pinturero A'), 'PINTURERO');
    assert.equal(normalizeToOfficialClientType('Constructora & Obra Civil'), 'CONSTRUCTORA');
    assert.equal(normalizeToOfficialClientType('Distribuidor Mayorista AAA'), 'DISTRIBUIDOR');
    assert.equal(normalizeToOfficialClientType('04'), 'DISENSA');
    assert.equal(normalizeToOfficialClientType('10'), 'AUTOSERVICIOS');
    assert.equal(normalizeToOfficialClientType('EMPLEADOS'), 'FERRETERIA');
    assert.equal(normalizeToOfficialClientType('07'), 'FERRETERIA');
  });

  await t.test('valida campos obligatorios y rechaza EMPLEADOS en actualización de cliente', () => {
    const emptyName = validateClientDataUpdate({
      name: '',
      companyName: '',
      clientRuc: '0992348192001',
      clientType: 'FERRETERIA',
      contactPerson: 'Juan',
      phone: '0991234567',
      address: 'Guayaquil',
    });
    assert.equal(emptyName.valid, false);

    const empType = validateClientDataUpdate({
      name: 'Ferretería Prueba',
      companyName: 'Ferretería Prueba S.A.',
      clientRuc: '0992348192001',
      clientType: 'EMPLEADOS',
      contactPerson: 'Juan',
      phone: '0991234567',
      address: 'Guayaquil',
    });
    assert.equal(empType.valid, false);

    const ok = validateClientDataUpdate({
      name: 'Ferretería Prueba',
      companyName: 'Ferretería Prueba S.A.',
      clientRuc: '0992348192001',
      clientType: 'CERAMIQUERO',
      contactPerson: 'Juan Pérez',
      phone: '+593 99 123 4567',
      address: 'Av. Kennedy Norte',
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.error, null);
  });

  await t.test('sincroniza los datos actualizados en cartera, rutero de agentes y facturas pendientes', () => {
    const payload = {
      visitId: 'vis-1',
      previousRuc: '0992348192001',
      previousName: 'Ferretería El Tornillo Cía. Ltda.',
      name: 'Ferretería El Tornillo del Norte',
      companyName: 'Ferretería El Tornillo Cía. Ltda.',
      clientRuc: '0992348192001',
      clientType: 'DISENSA',
      contactPerson: 'Ing. Roberto Morales',
      phone: '+593 99 876 5432',
      address: 'Av. Juan Tanca Marengo Km 4.2, Guayaquil',
    };

    const nextPortfolio = applyClientUpdateToPortfolio(TEST_CLIENT_PORTFOLIO, payload);
    const updatedClient = nextPortfolio.find((c) => c.ruc === '0992348192001');
    assert.ok(updatedClient);
    assert.equal(updatedClient.nombreComercial, 'Ferretería El Tornillo del Norte');
    assert.equal(updatedClient.categoria, 'DISENSA');
    assert.equal(updatedClient.contactoNombre, 'Ing. Roberto Morales');
    assert.equal(updatedClient.contactoTelefono, '+593 99 876 5432');
    assert.equal(updatedClient.direccion, 'Av. Juan Tanca Marengo Km 4.2, Guayaquil');

    const nextAgents = applyClientUpdateToAgents(TEST_AGENTS_STATE, payload);
    const updatedVisit = nextAgents['exec-test-1'].visits.find((v) => v.id === 'vis-1');
    assert.ok(updatedVisit);
    assert.equal(updatedVisit.name, 'Ferretería El Tornillo del Norte');
    assert.equal(updatedVisit.clientType, 'DISENSA');
    assert.equal(updatedVisit.contactPerson, 'Ing. Roberto Morales');
    assert.equal(updatedVisit.phone, '+593 99 876 5432');

    const nextInvoices = applyClientUpdateToInvoices(TEST_RECEIVABLE_INVOICES, payload);
    const updatedInv = nextInvoices.find((i) => i.id === 'inv-002');
    assert.ok(updatedInv);
    assert.equal(updatedInv.clientName, 'Ferretería El Tornillo del Norte');
  });
});
