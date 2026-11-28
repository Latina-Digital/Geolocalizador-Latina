/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Motor de Perfiles Simulados ("Ver como / Modo Configuración") y Matriz Dinámica
 * de Permisos por Perfil (`rolePermissionsConfig`) — Exclusivo para XBRIONES.
 *
 * Garantiza seguridad anti-bloqueo manteniendo separada la sesión real (`realUser`)
 * del perfil simulado activo (`activeProfile`).
 */

import { UserRole } from '../types';
import { LatinaUserSession } from './latinaApiEngine';
import {
  HIERARCHY_EXECUTIVES,
  HIERARCHY_SUPERVISORS,
} from './commercialIntelligenceEngine';

export const ROLE_PERMISSIONS_STORAGE_KEY = 'geolatina_role_permissions_config_v1';

export type SystemProfileId =
  | 'SUPER_ADMIN'
  | 'JEFE_VENTAS'
  | 'SUPERVISOR_ZONA'
  | 'EJECUTIVO_VENTAS'
  | 'COBRANZA_CARTERA';

export interface ProfilePermissionsSet {
  // 1. Módulos visibles
  mapaSatelital: boolean;
  clientesAnalisis: boolean;
  inteligenciaComercial: boolean;
  facturasCobros: boolean;
  registrarCerrarVisita: boolean;
  informesPdf: boolean;
  modoMovilAgente: boolean;

  // 2. Acciones y datos sensibles
  exportarHistorial12M: boolean;
  registrarCobrosReciboPdf: boolean;
  enviarReciboWhatsApp: boolean;
  editarWhatsAppCliente: boolean;
  verAlertasGpsAntifraude: boolean;
  verCupoSaldoCredito: boolean;

  // 3. Herramientas administrativas
  accesoConexionesTicApi: boolean;
  editorPlataforma: boolean;
  descargaApk: boolean;

  // 4. Hub de Control Vital (maestro + tarjetas específicas por perfil)
  hubControlVitalHabilitado: boolean;
  // Ejecutivo de Ventas
  hubEjecutivoGps: boolean;
  hubEjecutivoVisitaAvance: boolean;
  hubEjecutivoUrgenciasCartera: boolean;
  // Supervisor de Zona
  hubSupervisorEquipoRuta: boolean;
  hubSupervisorAlertasGps: boolean;
  hubSupervisorRiesgoZona: boolean;
  // Cobranza / Cartera
  hubCobranzaVencidoHoy: boolean;
  hubCobranzaRecaudadoHoy: boolean;
  hubCobranzaSeguimientosPendientes: boolean;
  // Jefe de Ventas
  hubJefeSaludComercial: boolean;
  hubJefeFugaExpansion: boolean;
  hubJefeIncidenciasSupervision: boolean;
  // Super Administrador / Director General
  hubAdminEstadoPlataforma: boolean;
  hubAdminAlertasSistema: boolean;
  hubAdminResumenEjecutivo: boolean;
}

export type PermissionKey = keyof ProfilePermissionsSet;

export type RolePermissionsConfig = Record<SystemProfileId, ProfilePermissionsSet>;

export interface ProfileSpecificUserOption {
  id: string;
  username: string;
  fullName: string;
  zoneLabel: string;
  mappedGeoLatinaUserId: string;
  mappedGeoLatinaRole: UserRole;
  sysproRole: string;
  hierarchyLevel: 1 | 2 | 3 | 4;
}

export interface SystemProfileDefinition {
  id: SystemProfileId;
  label: string;
  shortLabel: string;
  levelBadge: string;
  description: string;
  defaultSysproRole: string;
  defaultHierarchyLevel: 1 | 2 | 3 | 4;
  defaultMappedRole: UserRole;
  defaultMappedUserId: string;
  defaultDisplayName: string;
  defaultUsername: string;
  specificUsers: ProfileSpecificUserOption[];
}

export interface ActiveImpersonationState {
  profileId: SystemProfileId;
  specificUserId?: string;
}

export interface PermissionMetadataItem {
  key: PermissionKey;
  group: 'MODULOS' | 'ACCIONES_SENSIBLES' | 'ADMIN' | 'HUB_VITAL';
  label: string;
  description: string;
  profileScope?: SystemProfileId;
}

export const PERMISSION_METADATA_LIST: PermissionMetadataItem[] = [
  // Módulos visibles
  {
    key: 'mapaSatelital',
    group: 'MODULOS',
    label: 'Mapa y Control Satelital',
    description: 'Pestaña principal del mapa GPS, rutas en vivo y HUD de telemetría.',
  },
  {
    key: 'clientesAnalisis',
    group: 'MODULOS',
    label: 'Mis Clientes y Análisis Comercial',
    description: 'Cartera de clientes asignados, fichas y vista consolidada.',
  },
  {
    key: 'inteligenciaComercial',
    group: 'MODULOS',
    label: 'Inteligencia Comercial (Fuga / Expansión)',
    description: 'Alertas de productos que dejó de comprar y expansión por subgrupo.',
  },
  {
    key: 'facturasCobros',
    group: 'MODULOS',
    label: 'Facturas por Vencer y Cobros',
    description: 'Módulo de cartera vencida, semáforo de cobros y seguimiento.',
  },
  {
    key: 'registrarCerrarVisita',
    group: 'MODULOS',
    label: 'Registrar / Cerrar Visita',
    description: 'Botones y modal para registrar visitas en campo con validación GPS.',
  },
  {
    key: 'informesPdf',
    group: 'MODULOS',
    label: 'Informes PDF',
    description: 'Vista previa A4, reportes ejecutivos PDF y bitácora exportable.',
  },
  {
    key: 'modoMovilAgente',
    group: 'MODULOS',
    label: 'Modo Móvil Agente',
    description: 'Acceso a la vista operativa móvil de campo del vendedor.',
  },

  // Acciones y datos sensibles
  {
    key: 'exportarHistorial12M',
    group: 'ACCIONES_SENSIBLES',
    label: 'Ver / Exportar Historial 12M (PDF / CSV)',
    description: 'Consulta del historial de compras de 12 meses y exportación de archivos.',
  },
  {
    key: 'registrarCobrosReciboPdf',
    group: 'ACCIONES_SENSIBLES',
    label: 'Registrar Cobros y Generar Recibo PDF',
    description: 'Permite registrar abonos/pagos, descontar saldos y emitir recibos oficiales.',
  },
  {
    key: 'enviarReciboWhatsApp',
    group: 'ACCIONES_SENSIBLES',
    label: 'Enviar Recibo por WhatsApp',
    description: 'Botones de envío y reenvío del recibo PDF por WhatsApp al cliente.',
  },
  {
    key: 'editarWhatsAppCliente',
    group: 'ACCIONES_SENSIBLES',
    label: 'Editar número de WhatsApp del cliente',
    description: 'Permite modificar el teléfono WhatsApp y actualizar la ficha del cliente.',
  },
  {
    key: 'verAlertasGpsAntifraude',
    group: 'ACCIONES_SENSIBLES',
    label: 'Ver Alertas GPS / Anti-fraude',
    description: 'Drawer y notificaciones críticas de anomalías o spoofing GPS.',
  },
  {
    key: 'verCupoSaldoCredito',
    group: 'ACCIONES_SENSIBLES',
    label: 'Ver Cupo y Saldo de Crédito',
    description: 'Visibilidad de cupo de crédito asignado y saldo disponible del cliente.',
  },

  // Herramientas administrativas
  {
    key: 'accesoConexionesTicApi',
    group: 'ADMIN',
    label: 'Acceso a Conexiones TIC / API',
    description: 'Configuración de servidor IIS LatinaWebApi, Google Maps y WhatsApp API.',
  },
  {
    key: 'editorPlataforma',
    group: 'ADMIN',
    label: 'Editor de Plataforma',
    description: 'Personalización de marca, colores, logo y orden de bloques del panel.',
  },
  {
    key: 'descargaApk',
    group: 'ADMIN',
    label: 'Descarga de APK',
    description: 'Acceso al instalador Android .APK y paquete móvil GEOLATINA.',
  },
];

export const VITAL_HUB_MASTER_PERMISSION_ITEM: PermissionMetadataItem = {
  key: 'hubControlVitalHabilitado',
  group: 'HUB_VITAL',
  label: 'Habilitar Hub de Control Vital para este perfil',
  description:
    'Si se desactiva, el bloque superior no se renderiza y deja el espacio libre.',
};

export const VITAL_HUB_CARD_PERMISSIONS_BY_PROFILE: Record<
  SystemProfileId,
  PermissionMetadataItem[]
> = {
  EJECUTIVO_VENTAS: [
    {
      key: 'hubEjecutivoGps',
      group: 'HUB_VITAL',
      profileScope: 'EJECUTIVO_VENTAS',
      label: 'Estado de mi ruta / GPS',
      description: 'Indicador claro de GPS activo o alerta de permiso requerido.',
    },
    {
      key: 'hubEjecutivoVisitaAvance',
      group: 'HUB_VITAL',
      profileScope: 'EJECUTIVO_VENTAS',
      label: 'Visita activa y avance del día',
      description: 'Cliente en curso o acceso directo a iniciar visita + visitas completadas hoy.',
    },
    {
      key: 'hubEjecutivoUrgenciasCartera',
      group: 'HUB_VITAL',
      profileScope: 'EJECUTIVO_VENTAS',
      label: 'Urgencias de hoy (mi cartera)',
      description: 'Promesas de cobro / facturas críticas de hoy y alertas prioritarias de fuga.',
    },
  ],
  SUPERVISOR_ZONA: [
    {
      key: 'hubSupervisorEquipoRuta',
      group: 'HUB_VITAL',
      profileScope: 'SUPERVISOR_ZONA',
      label: 'Equipo en ruta',
      description: 'Ejecutivos activos vs. inactivos únicamente en su zona asignada.',
    },
    {
      key: 'hubSupervisorAlertasGps',
      group: 'HUB_VITAL',
      profileScope: 'SUPERVISOR_ZONA',
      label: 'Alertas críticas de ubicación / Anti-fraude GPS',
      description: 'Contador destacado en rojo únicamente si existen incidencias abiertas en su equipo.',
    },
    {
      key: 'hubSupervisorRiesgoZona',
      group: 'HUB_VITAL',
      profileScope: 'SUPERVISOR_ZONA',
      label: 'Riesgo de zona',
      description: 'Clientes en alerta de fuga y cartera vencida crítica únicamente de su zona.',
    },
  ],
  COBRANZA_CARTERA: [
    {
      key: 'hubCobranzaVencidoHoy',
      group: 'HUB_VITAL',
      profileScope: 'COBRANZA_CARTERA',
      label: 'Por cobrar crítico / Vencido hoy',
      description: 'Monto y número de facturas con compromiso de pago hoy o en mora.',
    },
    {
      key: 'hubCobranzaRecaudadoHoy',
      group: 'HUB_VITAL',
      profileScope: 'COBRANZA_CARTERA',
      label: 'Recaudado hoy',
      description: 'Total recaudado del día y cantidad de Recibos PDF oficiales emitidos.',
    },
    {
      key: 'hubCobranzaSeguimientosPendientes',
      group: 'HUB_VITAL',
      profileScope: 'COBRANZA_CARTERA',
      label: 'Seguimientos pendientes',
      description: 'Promesas sin gestión o recibos pendientes de envío por WhatsApp.',
    },
  ],
  JEFE_VENTAS: [
    {
      key: 'hubJefeSaludComercial',
      group: 'HUB_VITAL',
      profileScope: 'JEFE_VENTAS',
      label: 'Salud comercial global',
      description: 'Rendimiento de ventas 12M y saldo total de cartera por cobrar.',
    },
    {
      key: 'hubJefeFugaExpansion',
      group: 'HUB_VITAL',
      profileScope: 'JEFE_VENTAS',
      label: 'Alerta de fuga y expansión',
      description: 'Monto total en riesgo (Latina / Induless) y potencial de expansión inmediata.',
    },
    {
      key: 'hubJefeIncidenciasSupervision',
      group: 'HUB_VITAL',
      profileScope: 'JEFE_VENTAS',
      label: 'Incidencias críticas de supervisión',
      description: 'Únicamente alertas escaladas o ejecutivos con inactividad crítica.',
    },
  ],
  SUPER_ADMIN: [
    {
      key: 'hubAdminEstadoPlataforma',
      group: 'HUB_VITAL',
      profileScope: 'SUPER_ADMIN',
      label: 'Estado vital de plataforma',
      description: 'Indicador unificado de LatinaSoft + LatinaWebApi + telemetría GPS.',
    },
    {
      key: 'hubAdminAlertasSistema',
      group: 'HUB_VITAL',
      profileScope: 'SUPER_ADMIN',
      label: 'Alertas críticas del sistema',
      description: 'Resumen de alertas GPS activas y eventos operativos prioritarios.',
    },
    {
      key: 'hubAdminResumenEjecutivo',
      group: 'HUB_VITAL',
      profileScope: 'SUPER_ADMIN',
      label: 'Resumen ejecutivo rápido',
      description: 'Ventas 12M globales, cartera total y acceso directo al Editor de Plataforma.',
    },
  ],
};

export function getVitalHubCardPermissionsForProfile(
  profileId: SystemProfileId
): PermissionMetadataItem[] {
  return VITAL_HUB_CARD_PERMISSIONS_BY_PROFILE[profileId] || [];
}

export const SYSTEM_PROFILE_DEFINITIONS: SystemProfileDefinition[] = [
  {
    id: 'SUPER_ADMIN',
    label: 'Super Administrador / Director General',
    shortLabel: 'Super Admin',
    levelBadge: 'Nivel 4',
    description: 'Vista real completa, Editor de Plataforma y Conexiones TIC / API.',
    defaultSysproRole: 'ADMIN',
    defaultHierarchyLevel: 4,
    defaultMappedRole: 'DIRECTOR_GENERAL',
    defaultMappedUserId: 'usr-dir',
    defaultDisplayName: 'Briones Narváez Xavier Benji',
    defaultUsername: 'XBRIONES',
    specificUsers: [],
  },
  {
    id: 'JEFE_VENTAS',
    label: 'Jefe de Ventas',
    shortLabel: 'Jefe de Ventas',
    levelBadge: 'Nivel 3/4',
    description: 'Gestión comercial multinivel, reportes ejecutivos y alertas de equipo.',
    defaultSysproRole: 'JEFE NACIONAL DE VENTAS',
    defaultHierarchyLevel: 3,
    defaultMappedRole: 'DIRECTOR_GENERAL',
    defaultMappedUserId: 'usr-dir',
    defaultDisplayName: 'Ing. Roberto Alcívar (Jefe de Ventas)',
    defaultUsername: 'jefe.ventas',
    specificUsers: [
      {
        id: 'usr-dir',
        username: 'ralcivar',
        fullName: 'Ing. Roberto Alcívar',
        zoneLabel: 'Nacional (Todas las Zonas)',
        mappedGeoLatinaUserId: 'usr-dir',
        mappedGeoLatinaRole: 'DIRECTOR_GENERAL',
        sysproRole: 'JEFE NACIONAL DE VENTAS',
        hierarchyLevel: 3,
      },
    ],
  },
  {
    id: 'SUPERVISOR_ZONA',
    label: 'Supervisor de Zona',
    shortLabel: 'Supervisor',
    levelBadge: 'Nivel 2',
    description: 'Restringido únicamente a su zona y vendedores asignados en la cascada.',
    defaultSysproRole: 'SUPERVISOR VENTAS',
    defaultHierarchyLevel: 2,
    defaultMappedRole: 'SUPERVISOR_REGIONAL',
    defaultMappedUserId: HIERARCHY_SUPERVISORS[0].id,
    defaultDisplayName: HIERARCHY_SUPERVISORS[0].name,
    defaultUsername: 'mparedes',
    specificUsers: HIERARCHY_SUPERVISORS.map((sup, idx) => ({
      id: sup.id,
      username: idx === 0 ? 'mparedes' : 'dcardenas',
      fullName: sup.name,
      zoneLabel: sup.zone,
      mappedGeoLatinaUserId: sup.id,
      mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL',
      sysproRole: 'SUPERVISOR VENTAS',
      hierarchyLevel: 2,
    })),
  },
  {
    id: 'EJECUTIVO_VENTAS',
    label: 'Ejecutivo de Ventas / Vendedor',
    shortLabel: 'Ejecutivo',
    levelBadge: 'Nivel 1',
    description: 'Restringido a su propia cartera, visitas, cobros PDF, WhatsApp y Móvil Agente.',
    defaultSysproRole: 'EJECUTIVO DE VENTAS',
    defaultHierarchyLevel: 1,
    defaultMappedRole: 'EJECUTIVO_VENTAS',
    defaultMappedUserId: HIERARCHY_EXECUTIVES[0].id,
    defaultDisplayName: HIERARCHY_EXECUTIVES[0].name,
    defaultUsername: 'cvera',
    specificUsers: HIERARCHY_EXECUTIVES.map((exec) => ({
      id: exec.id,
      username:
        exec.id === 'agt-1'
          ? 'cvera'
          : exec.id === 'agt-2'
          ? 'emendoza'
          : exec.id === 'agt-3'
          ? 'jsolis'
          : 'mquintero',
      fullName: exec.name,
      zoneLabel: `${exec.zone} · ${exec.roleLabel}`,
      mappedGeoLatinaUserId: exec.id,
      mappedGeoLatinaRole: exec.id === 'trans-1' ? 'TRANSPORTISTA' : 'EJECUTIVO_VENTAS',
      sysproRole: 'EJECUTIVO DE VENTAS',
      hierarchyLevel: 1,
    })),
  },
  {
    id: 'COBRANZA_CARTERA',
    label: 'Cobranza / Cartera',
    shortLabel: 'Cobranza',
    levelBadge: 'Cartera',
    description: 'Enfocado en Facturas por Vencer, Gestión de Cobranza, Recibos PDF y WhatsApp.',
    defaultSysproRole: 'COBRANZA_CARTERA',
    defaultHierarchyLevel: 3,
    defaultMappedRole: 'DIRECTOR_GENERAL',
    defaultMappedUserId: 'usr-cobranza',
    defaultDisplayName: 'Lcda. Patricia Romero (Cobranza)',
    defaultUsername: 'cobranza.cartera',
    specificUsers: [
      {
        id: 'usr-cobranza',
        username: 'promero',
        fullName: 'Lcda. Patricia Romero (Cobranza Nacional)',
        zoneLabel: 'Cartera Nacional Industrial Latina',
        mappedGeoLatinaUserId: 'usr-cobranza',
        mappedGeoLatinaRole: 'DIRECTOR_GENERAL',
        sysproRole: 'COBRANZA_CARTERA',
        hierarchyLevel: 3,
      },
      {
        id: 'usr-cobranza-norte',
        username: 'cobranza.norte',
        fullName: 'Gestor de Cobranza — Zona Norte',
        zoneLabel: 'Zona Norte & Guayaquil Metropolitano',
        mappedGeoLatinaUserId: 'usr-sup-norte',
        mappedGeoLatinaRole: 'SUPERVISOR_REGIONAL',
        sysproRole: 'SUPERVISOR COBRANZA',
        hierarchyLevel: 2,
      },
    ],
  },
];

/**
 * Verificación estricta de autorización exclusiva para el usuario XBRIONES.
 * NINGÚN otro usuario puede ver ni invocar el cambiador de perfil o el configurador en vivo.
 */
export function isXbrionesSuperAdmin(
  realUser: { usuario?: string } | null | undefined
): boolean {
  if (!realUser || !realUser.usuario) return false;
  return realUser.usuario.trim().toUpperCase() === 'XBRIONES';
}

export function getDefaultPermissionsForProfile(
  profileId: SystemProfileId
): ProfilePermissionsSet {
  const baseVitalHubFlags = {
    hubControlVitalHabilitado: true,
    hubEjecutivoGps: false,
    hubEjecutivoVisitaAvance: false,
    hubEjecutivoUrgenciasCartera: false,
    hubSupervisorEquipoRuta: false,
    hubSupervisorAlertasGps: false,
    hubSupervisorRiesgoZona: false,
    hubCobranzaVencidoHoy: false,
    hubCobranzaRecaudadoHoy: false,
    hubCobranzaSeguimientosPendientes: false,
    hubJefeSaludComercial: false,
    hubJefeFugaExpansion: false,
    hubJefeIncidenciasSupervision: false,
    hubAdminEstadoPlataforma: false,
    hubAdminAlertasSistema: false,
    hubAdminResumenEjecutivo: false,
  };

  switch (profileId) {
    case 'SUPER_ADMIN':
      return {
        ...baseVitalHubFlags,
        mapaSatelital: true,
        clientesAnalisis: true,
        inteligenciaComercial: true,
        facturasCobros: true,
        registrarCerrarVisita: true,
        informesPdf: true,
        modoMovilAgente: true,
        exportarHistorial12M: true,
        registrarCobrosReciboPdf: true,
        enviarReciboWhatsApp: true,
        editarWhatsAppCliente: true,
        verAlertasGpsAntifraude: true,
        verCupoSaldoCredito: true,
        accesoConexionesTicApi: true,
        editorPlataforma: true,
        descargaApk: true,
        hubAdminEstadoPlataforma: true,
        hubAdminAlertasSistema: true,
        hubAdminResumenEjecutivo: true,
      };
    case 'JEFE_VENTAS':
      return {
        ...baseVitalHubFlags,
        mapaSatelital: true,
        clientesAnalisis: true,
        inteligenciaComercial: true,
        facturasCobros: true,
        registrarCerrarVisita: true,
        informesPdf: true,
        modoMovilAgente: true,
        exportarHistorial12M: true,
        registrarCobrosReciboPdf: true,
        enviarReciboWhatsApp: true,
        editarWhatsAppCliente: true,
        verAlertasGpsAntifraude: true,
        verCupoSaldoCredito: true,
        accesoConexionesTicApi: false,
        editorPlataforma: false,
        descargaApk: true,
        hubJefeSaludComercial: true,
        hubJefeFugaExpansion: true,
        hubJefeIncidenciasSupervision: true,
      };
    case 'SUPERVISOR_ZONA':
      return {
        ...baseVitalHubFlags,
        mapaSatelital: true,
        clientesAnalisis: true,
        inteligenciaComercial: true,
        facturasCobros: true,
        registrarCerrarVisita: true,
        informesPdf: true,
        modoMovilAgente: true,
        exportarHistorial12M: true,
        registrarCobrosReciboPdf: true,
        enviarReciboWhatsApp: true,
        editarWhatsAppCliente: true,
        verAlertasGpsAntifraude: true,
        verCupoSaldoCredito: true,
        accesoConexionesTicApi: false,
        editorPlataforma: false,
        descargaApk: true,
        hubSupervisorEquipoRuta: true,
        hubSupervisorAlertasGps: true,
        hubSupervisorRiesgoZona: true,
      };
    case 'EJECUTIVO_VENTAS':
      return {
        ...baseVitalHubFlags,
        mapaSatelital: true,
        clientesAnalisis: true,
        inteligenciaComercial: true,
        facturasCobros: true,
        registrarCerrarVisita: true,
        informesPdf: true,
        modoMovilAgente: true,
        exportarHistorial12M: true,
        registrarCobrosReciboPdf: true,
        enviarReciboWhatsApp: true,
        editarWhatsAppCliente: true,
        verAlertasGpsAntifraude: false,
        verCupoSaldoCredito: true,
        accesoConexionesTicApi: false,
        editorPlataforma: false,
        descargaApk: true,
        hubEjecutivoGps: true,
        hubEjecutivoVisitaAvance: true,
        hubEjecutivoUrgenciasCartera: true,
      };
    case 'COBRANZA_CARTERA':
      return {
        ...baseVitalHubFlags,
        mapaSatelital: false,
        clientesAnalisis: true,
        inteligenciaComercial: false,
        facturasCobros: true,
        registrarCerrarVisita: false,
        informesPdf: true,
        modoMovilAgente: false,
        exportarHistorial12M: false,
        registrarCobrosReciboPdf: true,
        enviarReciboWhatsApp: true,
        editarWhatsAppCliente: true,
        verAlertasGpsAntifraude: false,
        verCupoSaldoCredito: true,
        accesoConexionesTicApi: false,
        editorPlataforma: false,
        descargaApk: true,
        hubCobranzaVencidoHoy: true,
        hubCobranzaRecaudadoHoy: true,
        hubCobranzaSeguimientosPendientes: true,
      };
  }
}

export function getDefaultRolePermissionsConfig(): RolePermissionsConfig {
  return {
    SUPER_ADMIN: getDefaultPermissionsForProfile('SUPER_ADMIN'),
    JEFE_VENTAS: getDefaultPermissionsForProfile('JEFE_VENTAS'),
    SUPERVISOR_ZONA: getDefaultPermissionsForProfile('SUPERVISOR_ZONA'),
    EJECUTIVO_VENTAS: getDefaultPermissionsForProfile('EJECUTIVO_VENTAS'),
    COBRANZA_CARTERA: getDefaultPermissionsForProfile('COBRANZA_CARTERA'),
  };
}

export function loadRolePermissionsConfig(
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): RolePermissionsConfig {
  const defaults = getDefaultRolePermissionsConfig();
  const targetStorage =
    storage || (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage) return defaults;

  try {
    const raw = targetStorage.getItem(ROLE_PERMISSIONS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<RolePermissionsConfig>;
    return {
      SUPER_ADMIN: { ...defaults.SUPER_ADMIN, ...(parsed.SUPER_ADMIN || {}) },
      JEFE_VENTAS: { ...defaults.JEFE_VENTAS, ...(parsed.JEFE_VENTAS || {}) },
      SUPERVISOR_ZONA: { ...defaults.SUPERVISOR_ZONA, ...(parsed.SUPERVISOR_ZONA || {}) },
      EJECUTIVO_VENTAS: { ...defaults.EJECUTIVO_VENTAS, ...(parsed.EJECUTIVO_VENTAS || {}) },
      COBRANZA_CARTERA: { ...defaults.COBRANZA_CARTERA, ...(parsed.COBRANZA_CARTERA || {}) },
    };
  } catch {
    return defaults;
  }
}

export function saveRolePermissionsConfig(
  config: RolePermissionsConfig,
  storage?: Pick<Storage, 'setItem'>
): RolePermissionsConfig {
  const targetStorage =
    storage || (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (targetStorage) {
    try {
      targetStorage.setItem(ROLE_PERMISSIONS_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // noop
    }
  }
  return config;
}

/**
 * Infiere el `SystemProfileId` correspondiente a una sesión real (cuando no hay simulación activa).
 */
export function inferSystemProfileFromSession(
  session: Pick<LatinaUserSession, 'rol' | 'usuario'> | null | undefined
): SystemProfileId {
  if (!session) return 'EJECUTIVO_VENTAS';
  const cleanUser = (session.usuario || '').trim().toUpperCase();
  const normRol = (session.rol || '').trim().toUpperCase();

  if (cleanUser === 'XBRIONES' || normRol === 'ADMIN' || normRol === 'ADMINISTRADOR' || normRol.includes('SISTEMA')) {
    return 'SUPER_ADMIN';
  }
  if (normRol.includes('COBRANZA') || normRol.includes('CARTERA')) {
    return 'COBRANZA_CARTERA';
  }
  if (normRol.includes('JEFE') || normRol.includes('GERENCIA') || normRol.includes('DIRECTOR')) {
    return 'JEFE_VENTAS';
  }
  if (normRol.includes('SUPERVISOR')) {
    return 'SUPERVISOR_ZONA';
  }
  return 'EJECUTIVO_VENTAS';
}

export function getProfileDefinition(profileId: SystemProfileId): SystemProfileDefinition {
  return (
    SYSTEM_PROFILE_DEFINITIONS.find((p) => p.id === profileId) ||
    SYSTEM_PROFILE_DEFINITIONS[0]
  );
}

/**
 * Construye la sesión efectiva (`activeSession`) que consumen todos los módulos,
 * filtros en cascada y vistas, manteniendo intacta `realUser`.
 */
export function buildEffectiveSessionForProfile(
  realUser: LatinaUserSession | null,
  impersonation: ActiveImpersonationState | null
): {
  activeSession: LatinaUserSession | null;
  activeProfileId: SystemProfileId;
  isImpersonating: boolean;
  activeProfileLabel: string;
  activeSpecificUserLabel: string | null;
} {
  if (!realUser) {
    return {
      activeSession: null,
      activeProfileId: 'EJECUTIVO_VENTAS',
      isImpersonating: false,
      activeProfileLabel: 'Sin sesión',
      activeSpecificUserLabel: null,
    };
  }

  // Seguridad estricta: solo XBRIONES puede simular perfiles
  if (!isXbrionesSuperAdmin(realUser) || !impersonation || impersonation.profileId === 'SUPER_ADMIN') {
    const inferredProfile = inferSystemProfileFromSession(realUser);
    return {
      activeSession: realUser,
      activeProfileId: inferredProfile,
      isImpersonating: false,
      activeProfileLabel: getProfileDefinition(inferredProfile).label,
      activeSpecificUserLabel: null,
    };
  }

  const def = getProfileDefinition(impersonation.profileId);
  const specificUser =
    def.specificUsers.find((u) => u.id === impersonation.specificUserId) ||
    def.specificUsers[0] ||
    null;

  const simulatedSession: LatinaUserSession = {
    ...realUser,
    usuario: specificUser ? specificUser.username : def.defaultUsername,
    nombreCompleto: specificUser ? specificUser.fullName : def.defaultDisplayName,
    rol: specificUser ? specificUser.sysproRole : def.defaultSysproRole,
    hierarchyLevel: specificUser ? specificUser.hierarchyLevel : def.defaultHierarchyLevel,
    admUserRole: `Simulado_${def.id}_N${specificUser ? specificUser.hierarchyLevel : def.defaultHierarchyLevel}`,
    mappedGeoLatinaRole: specificUser ? specificUser.mappedGeoLatinaRole : def.defaultMappedRole,
    mappedGeoLatinaUserId: specificUser ? specificUser.mappedGeoLatinaUserId : def.defaultMappedUserId,
  };

  return {
    activeSession: simulatedSession,
    activeProfileId: def.id,
    isImpersonating: true,
    activeProfileLabel: def.shortLabel,
    activeSpecificUserLabel: specificUser ? specificUser.fullName : def.defaultDisplayName,
  };
}
