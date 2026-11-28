import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVitalHubCards,
  formatUsdCompact,
  loadVitalHubCollapsedPreference,
  saveVitalHubCollapsedPreference,
} from './vitalControlHubEngine';
import { getDefaultPermissionsForProfile } from './rolePermissionsEngine';
import { INITIAL_AGENTS_STATE, INITIAL_ALERTS } from '../data/mockData';
import {
  loadClientPortfolioFromCache,
  loadReceivableInvoicesFromCache,
} from './commercialIntelligenceEngine';

const ALL_AGENTS = Object.values(INITIAL_AGENTS_STATE);
const ALL_CLIENTS = loadClientPortfolioFromCache();
const ALL_INVOICES = loadReceivableInvoicesFromCache();

describe('vitalControlHubEngine — Adaptación por Perfil, Aislamiento y Jerarquía por Excepción', () => {
  it('oculta completamente el Hub cuando el switch maestro hubControlVitalHabilitado está desactivado', () => {
    const perms = {
      ...getDefaultPermissionsForProfile('SUPER_ADMIN'),
      hubControlVitalHabilitado: false,
    };

    const result = computeVitalHubCards({
      activeProfileId: 'SUPER_ADMIN',
      activePermissions: perms,
      scopedClients: ALL_CLIENTS,
      scopedInvoices: ALL_INVOICES,
      scopedAgents: ALL_AGENTS,
      operationalAlerts: INITIAL_ALERTS,
      gpsFraudAlerts: [],
      apiSemaphore: 'CONNECTED',
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
    });

    assert.equal(result.enabled, false);
    assert.equal(result.cards.length, 0);
  });

  it('EJECUTIVO_VENTAS muestra estrictamente GPS, Visita/Avance y Urgencias propias sin datos TIC/API', () => {
    const execAgent = INITIAL_AGENTS_STATE['agt-1'];
    const execClients = ALL_CLIENTS.filter((c) => c.executiveId === 'agt-1');
    const execInvoices = ALL_INVOICES.filter((i) => i.executiveId === 'agt-1');

    const result = computeVitalHubCards({
      activeProfileId: 'EJECUTIVO_VENTAS',
      activePermissions: getDefaultPermissionsForProfile('EJECUTIVO_VENTAS'),
      scopedClients: execClients,
      scopedInvoices: execInvoices,
      scopedAgents: [execAgent],
      activeAgentForMobile: execAgent,
      operationalAlerts: INITIAL_ALERTS,
      gpsFraudAlerts: [],
      apiSemaphore: 'UNCONFIGURED', // Aunque la API esté desconectada, el vendedor NO debe ver esto
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
    });

    assert.equal(result.enabled, true);
    assert.equal(result.cards.length, 3);
    assert.deepEqual(
      result.cards.map((c) => c.id),
      ['ej-gps', 'ej-visita', 'ej-urgencias']
    );
    assert.equal(result.cards[0].primaryValue, 'GPS Activo');
    assert.equal(result.cards[0].severity, 'neutral');

    // Ninguna tarjeta del vendedor menciona API, LatinaSoft o Editor de Plataforma
    const joinedText = result.cards.map((c) => `${c.label} ${c.primaryValue} ${c.subtitle}`).join(' ');
    assert.equal(/LatinaSoft|WebApi|Editor/i.test(joinedText), false);

    // Si se deniega el permiso GPS, la tarjeta GPS pasa inmediatamente a alerta roja (critical)
    const gpsDeniedResult = computeVitalHubCards({
      activeProfileId: 'EJECUTIVO_VENTAS',
      activePermissions: getDefaultPermissionsForProfile('EJECUTIVO_VENTAS'),
      scopedClients: execClients,
      scopedInvoices: execInvoices,
      scopedAgents: [execAgent],
      activeAgentForMobile: execAgent,
      operationalAlerts: [],
      gpsFraudAlerts: [],
      apiSemaphore: 'CONNECTED',
      isGpsLiveActive: false,
      gpsPermissionDenied: true,
    });
    assert.equal(gpsDeniedResult.cards[0].primaryValue, 'GPS Inactivo');
    assert.equal(gpsDeniedResult.cards[0].severity, 'critical');
  });

  it('SUPERVISOR_ZONA filtra estrictamente alertas GPS y riesgo a los agentes de su zona', () => {
    const zoneAgents = ALL_AGENTS.filter((a) => a.user.id === 'agt-1' || a.user.id === 'agt-2');
    const zoneClients = ALL_CLIENTS.filter((c) => c.supervisorId === 'usr-sup-norte');
    const zoneInvoices = ALL_INVOICES.filter((i) => i.supervisorId === 'usr-sup-norte');

    // Alerta de un agente de OTRA zona ('agt-3') NO debe disparar alerta roja al supervisor Norte
    const otherZoneAlert = {
      ...INITIAL_ALERTS[0],
      id: 'alt-other-zone',
      agentId: 'agt-3',
      resolved: false,
    };

    const cleanZoneResult = computeVitalHubCards({
      activeProfileId: 'SUPERVISOR_ZONA',
      activePermissions: getDefaultPermissionsForProfile('SUPERVISOR_ZONA'),
      scopedClients: zoneClients,
      scopedInvoices: zoneInvoices,
      scopedAgents: zoneAgents,
      operationalAlerts: [otherZoneAlert],
      gpsFraudAlerts: [],
      apiSemaphore: 'UNCONFIGURED',
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
    });

    assert.equal(cleanZoneResult.cards.length, 3);
    const gpsCard = cleanZoneResult.cards.find((c) => c.id === 'sup-gps-alertas');
    assert.ok(gpsCard);
    assert.equal(gpsCard.primaryValue, '0 incidencias');
    assert.equal(gpsCard.severity, 'neutral');

    // Alerta dentro de su zona ('agt-1') SÍ destaca en rojo (critical)
    const ownZoneAlert = { ...otherZoneAlert, id: 'alt-own', agentId: 'agt-1' };
    const alertZoneResult = computeVitalHubCards({
      activeProfileId: 'SUPERVISOR_ZONA',
      activePermissions: getDefaultPermissionsForProfile('SUPERVISOR_ZONA'),
      scopedClients: zoneClients,
      scopedInvoices: zoneInvoices,
      scopedAgents: zoneAgents,
      operationalAlerts: [ownZoneAlert],
      gpsFraudAlerts: [],
      apiSemaphore: 'CONNECTED',
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
    });
    const alertGpsCard = alertZoneResult.cards.find((c) => c.id === 'sup-gps-alertas');
    assert.equal(alertGpsCard?.primaryValue, '1 abiertas');
    assert.equal(alertGpsCard?.severity, 'critical');
  });

  it('COBRANZA_CARTERA calcula recaudado hoy, recibos emitidos y oculta completamente GPS/TIC', () => {
    const todayIso = '2026-11-27';
    const invoicesWithTodayPayment = ALL_INVOICES.map((inv, idx) =>
      idx === 0
        ? {
            ...inv,
            followUps: [
              ...inv.followUps,
              {
                id: 'fu-today-1',
                invoiceId: inv.id,
                status: 'Pago Parcial / Abono' as const,
                promiseDate: todayIso,
                reminderTime: '10:00',
                receiptNumber: 'REC-001',
                committedOrPaidAmountUsd: 1250,
                notes: 'Transferencia verificada',
                registeredBy: 'Patricia Romero',
                registeredRole: 'COBRANZA_CARTERA',
                createdAt: `${todayIso}T14:20:00.000Z`,
                isActualPayment: true,
                officialReceiptCode: 'RC-2026-0001',
              },
            ],
          }
        : inv
    );

    const result = computeVitalHubCards({
      activeProfileId: 'COBRANZA_CARTERA',
      activePermissions: getDefaultPermissionsForProfile('COBRANZA_CARTERA'),
      scopedClients: ALL_CLIENTS,
      scopedInvoices: invoicesWithTodayPayment,
      scopedAgents: ALL_AGENTS,
      operationalAlerts: INITIAL_ALERTS,
      gpsFraudAlerts: [],
      apiSemaphore: 'UNCONFIGURED',
      isGpsLiveActive: false,
      gpsPermissionDenied: true,
      todayIso,
    });

    assert.equal(result.cards.length, 3);
    assert.deepEqual(
      result.cards.map((c) => c.id),
      ['cob-critico', 'cob-recaudado', 'cob-seguimientos']
    );
    assert.equal(result.cards[1].primaryValue, '$1,250');
    assert.match(result.cards[1].subtitle, /1 recibo PDF emitido hoy/);

    const joinedText = result.cards.map((c) => `${c.label} ${c.primaryValue} ${c.subtitle}`).join(' ');
    assert.equal(/GPS|Satelital|LatinaWebApi|Ruta/i.test(joinedText), false);
  });

  it('JEFE_VENTAS y SUPER_ADMIN respetan switches individuales y jerarquía por excepción', () => {
    const jefePerms = {
      ...getDefaultPermissionsForProfile('JEFE_VENTAS'),
      hubJefeFugaExpansion: false, // XBRIONES desactivó una tarjeta específica
    };

    const jefeResult = computeVitalHubCards({
      activeProfileId: 'JEFE_VENTAS',
      activePermissions: jefePerms,
      scopedClients: ALL_CLIENTS,
      scopedInvoices: ALL_INVOICES,
      scopedAgents: ALL_AGENTS,
      operationalAlerts: [],
      gpsFraudAlerts: [],
      apiSemaphore: 'UNCONFIGURED',
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
    });

    assert.equal(jefeResult.cards.length, 2);
    assert.deepEqual(
      jefeResult.cards.map((c) => c.id),
      ['jefe-salud', 'jefe-incidencias']
    );

    // SUPER_ADMIN: normal cuando CONNECTED -> neutral; warning cuando CONTINGENCY; critical cuando UNCONFIGURED
    const adminConnected = computeVitalHubCards({
      activeProfileId: 'SUPER_ADMIN',
      activePermissions: getDefaultPermissionsForProfile('SUPER_ADMIN'),
      scopedClients: ALL_CLIENTS,
      scopedInvoices: ALL_INVOICES,
      scopedAgents: ALL_AGENTS,
      operationalAlerts: [],
      gpsFraudAlerts: [],
      apiSemaphore: 'CONNECTED',
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
    });
    assert.equal(adminConnected.cards[0].severity, 'neutral');
    assert.equal(adminConnected.cards[0].primaryValue, 'Operativa');
    assert.equal(adminConnected.cards[0].actionType, 'OPEN_PLATFORM_STATUS');
    assert.match(adminConnected.cards[0].subtitle, /3\/4 GPS activos/);
    assert.equal(adminConnected.cards[1].severity, 'neutral');
    assert.equal(adminConnected.cards[1].actionType, 'OPEN_CRITICAL_ALERTS');
    assert.equal(adminConnected.cards[2].actionType, 'OPEN_EXECUTIVE_SUMMARY');

    const adminContingency = computeVitalHubCards({
      activeProfileId: 'SUPER_ADMIN',
      activePermissions: getDefaultPermissionsForProfile('SUPER_ADMIN'),
      scopedClients: ALL_CLIENTS,
      scopedInvoices: ALL_INVOICES,
      scopedAgents: ALL_AGENTS,
      operationalAlerts: [],
      gpsFraudAlerts: [],
      apiSemaphore: 'CONTINGENCY',
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
    });
    assert.equal(adminContingency.cards[0].severity, 'warning');
  });

  it('persiste preferencia de colapso por usuario y formatea montos compactos', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };

    assert.equal(loadVitalHubCollapsedPreference('XBRIONES', storage), false);
    saveVitalHubCollapsedPreference('XBRIONES', true, storage);
    assert.equal(loadVitalHubCollapsedPreference('XBRIONES', storage), true);
    assert.equal(loadVitalHubCollapsedPreference('cvera', storage), false);

    assert.equal(formatUsdCompact(850), '$850');
    assert.equal(formatUsdCompact(14500), '$14.5k');
    assert.equal(formatUsdCompact(1250000), '$1.25M');
  });

  it('resume actividades combinadas (Venta, Cobranza y Visita) en la tarjeta de avance del Hub de Control Vital', () => {
    const baseAgent = INITIAL_AGENTS_STATE['agt-1'];
    const multiActivityAgent = {
      ...baseAgent,
      visits: [
        {
          ...baseAgent.visits[0],
          status: 'completada' as const,
          actividades: ['VENTA' as const, 'COBRANZA' as const],
          venta: { montoPedido: 3200, numeroPedido: 'PED-10', modalidadVenta: 'Contado', observacionesVenta: '' },
          cobranza: { montoCobrado: 950, numeroRecibo: 'REC-10', metodoPago: 'TRANSFERENCIA' as const, observacionesCobro: '' },
        },
        {
          ...baseAgent.visits[1],
          status: 'completada' as const,
          actividades: ['VISITA' as const],
          visita: { comentario: 'Visita de seguimiento sin cobro.' },
        },
      ],
    };

    const result = computeVitalHubCards({
      activeProfileId: 'EJECUTIVO_VENTAS',
      activePermissions: getDefaultPermissionsForProfile('EJECUTIVO_VENTAS'),
      scopedClients: ALL_CLIENTS.filter((c) => c.executiveId === 'agt-1'),
      scopedInvoices: ALL_INVOICES.filter((i) => i.executiveId === 'agt-1'),
      scopedAgents: [multiActivityAgent],
      activeAgentForMobile: multiActivityAgent,
      operationalAlerts: [],
      gpsFraudAlerts: [],
      apiSemaphore: 'CONNECTED',
      isGpsLiveActive: true,
      gpsPermissionDenied: false,
    });

    const visitCard = result.cards.find((c) => c.id === 'ej-visita');
    assert.ok(visitCard);
    assert.equal(visitCard.primaryValue, '2/2 visitas');
    assert.match(visitCard.subtitle, /1 Vta · 1 Cob · 1 Vis/);
  });
});
