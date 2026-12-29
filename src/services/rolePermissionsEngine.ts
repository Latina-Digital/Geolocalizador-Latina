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
import { getSafeLocalStorage } from './safeBrowserStorage';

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
  sucursal?: string;
  zona?: string;
  codigoSupervisor?: string;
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
    label: 'Descargar App (Android / iOS)',
    description: 'Acceso para instalar la aplicación móvil GEO LATINA en Android e iOS con sincronización en tiempo real.',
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
    defaultMappedUserId: '',
    defaultDisplayName: 'Super Administrador SYSPRO',
    defaultUsername: '',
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
    defaultMappedUserId: '',
    defaultDisplayName: 'Sin Jefe de Ventas sincronizado en SYSPRO',
    defaultUsername: '',
    specificUsers: [],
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
    defaultMappedUserId: '',
    defaultDisplayName: 'Sin Supervisor sincronizado en SYSPRO',
    defaultUsername: '',
    specificUsers: [],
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
    defaultMappedUserId: '',
    defaultDisplayName: 'Sin Ejecutivo sincronizado en SYSPRO',
    defaultUsername: '',
    specificUsers: [],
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
    defaultMappedUserId: '',
    defaultDisplayName: 'Sin usuario de Cobranza sincronizado en SYSPRO',
    defaultUsername: '',
    specificUsers: [],
  },
];

export interface ManagedUserProfileCandidate {
  usuario: string;
  nombreCompleto: string;
  rolSyspro?: string;
  assignedProfileId?: SystemProfileId | null;
  sucursal?: string;
  zona?: string;
  supervisorAsignado?: string;
  jefeVentasAsignado?: string;
  hierarchyLevel?: 1 | 2 | 3 | 4;
  validationStatus?: string;
}

/**
 * Construye dinámicamente la lista de usuarios específicos de un perfil
 * ÚNICAMENTE a partir de los usuarios reales devueltos por SYSPRO (`managedUsers`).
 */
export function getProfileSpecificUsersFromManagedUsers(
  profileId: SystemProfileId,
  managedUsers: ManagedUserProfileCandidate[] = []
): ProfileSpecificUserOption[] {
  if (!Array.isArray(managedUsers) || managedUsers.length === 0) return [];
  const def = getProfileDefinition(profileId);

  return managedUsers
    .filter((u) => {
      if (!u || !u.usuario || u.validationStatus === 'BLOQUEADO') return false;
      const effectiveProfile =
        u.assignedProfileId ||
        inferSystemProfileFromSession({ usuario: u.usuario, rol: u.rolSyspro || '' });
      return effectiveProfile === profileId;
    })
    .map((u) => {
      const cleanUser = String(u.usuario).trim().toUpperCase();
      const sysproId = `syspro-${cleanUser.toLowerCase().replace(/[^a-z0-9_-]/g, '')}`;
      const normRol = String(u.rolSyspro || def.defaultSysproRole).toUpperCase();
      const mappedRole: UserRole =
        profileId === 'SUPER_ADMIN' || profileId === 'JEFE_VENTAS' || profileId === 'COBRANZA_CARTERA'
          ? 'DIRECTOR_GENERAL'
          : profileId === 'SUPERVISOR_ZONA'
            ? 'SUPERVISOR_REGIONAL'
            : normRol.includes('TRANSPORT') || normRol.includes('DESPACH')
              ? 'TRANSPORTISTA'
              : 'EJECUTIVO_VENTAS';
      const resolvedLevel: 1 | 2 | 3 | 4 =
        u.hierarchyLevel && u.hierarchyLevel >= 1 && u.hierarchyLevel <= 4
          ? u.hierarchyLevel
          : def.defaultHierarchyLevel;
      const resolvedSucursal = String(u.sucursal || u.zona || 'Nacional').trim();
      const resolvedZona = String(u.zona || u.sucursal || 'Nacional').trim();
      const resolvedSupervisor = String(u.supervisorAsignado || u.jefeVentasAsignado || '').trim().toUpperCase() || undefined;
      return {
        id: cleanUser,
        username: cleanUser,
        fullName: String(u.nombreCompleto || cleanUser).trim(),
        zoneLabel: resolvedZona,
        sucursal: resolvedSucursal,
        zona: resolvedZona,
        codigoSupervisor: resolvedSupervisor,
        mappedGeoLatinaUserId: sysproId,
        mappedGeoLatinaRole: mappedRole,
        sysproRole: String(u.rolSyspro || def.defaultSysproRole).trim(),
        hierarchyLevel: resolvedLevel,
      };
    });
}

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
  const targetStorage = storage ?? getSafeLocalStorage();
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
  const targetStorage = storage ?? getSafeLocalStorage();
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
  impersonation: ActiveImpersonationState | null,
  managedUsers: ManagedUserProfileCandidate[] = []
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
  const dynamicUsers = getProfileSpecificUsersFromManagedUsers(impersonation.profileId, managedUsers);
  const specificUser =
    dynamicUsers.find(
      (u) =>
        u.id.toUpperCase() === String(impersonation.specificUserId || '').trim().toUpperCase() ||
        u.username.toUpperCase() === String(impersonation.specificUserId || '').trim().toUpperCase()
    ) ||
    dynamicUsers[0] ||
    null;

  const simulatedLevel = specificUser ? specificUser.hierarchyLevel : def.defaultHierarchyLevel;
  const simulatedUsername = specificUser ? specificUser.username : realUser.usuario;
  const simulatedSucursal = specificUser?.sucursal || specificUser?.zoneLabel || 'Nacional';
  const simulatedZona = specificUser?.zona || specificUser?.zoneLabel || 'Nacional';
  const simulatedSupervisor = specificUser?.codigoSupervisor;

  // Sesión simulada estrictamente aislada: NO hereda permisos, zona ni sucursal de XBRIONES
  const simulatedSession: LatinaUserSession = {
    usuario: simulatedUsername,
    nombreCompleto: specificUser ? specificUser.fullName : `${realUser.nombreCompleto} (${def.shortLabel})`,
    rol: specificUser ? specificUser.sysproRole : def.defaultSysproRole,
    hierarchyLevel: simulatedLevel,
    admUserRole: `Simulado_${def.id}_N${simulatedLevel}`,
    sucursal: simulatedSucursal,
    zona: simulatedZona,
    codigoSupervisor: simulatedSupervisor,
    token: realUser.token,
    sessionToken: realUser.sessionToken,
    deviceId: realUser.deviceId,
    permisos: [],
    aplicacion: realUser.aplicacion,
    timestamp: realUser.timestamp,
    expiresAt: realUser.expiresAt,
    authMode: realUser.authMode,
    mappedGeoLatinaRole: specificUser ? specificUser.mappedGeoLatinaRole : def.defaultMappedRole,
    mappedGeoLatinaUserId: specificUser
      ? specificUser.mappedGeoLatinaUserId
      : `syspro-${String(simulatedUsername || 'user').toLowerCase().replace(/[^a-z0-9_-]/g, '')}`,
    impersonatedBy: realUser.usuario,
  };

  return {
    activeSession: simulatedSession,
    activeProfileId: def.id,
    isImpersonating: true,
    activeProfileLabel: def.shortLabel,
    activeSpecificUserLabel: specificUser ? specificUser.fullName : def.shortLabel,
  };
}

/**
 * Determina si el perfil/rol activo corresponde a un rol superior a los
 * Ejecutivos de Ventas (Nivel 2+: Supervisor de Zona, Jefe de Ventas, Super Admin)
 * autorizado para visualizar el panel derecho HUD de Control Vital en Vivo
 * (`.geo-ultrawide-third-panel`).
 */
export function canViewVitalControlHudPanel(
  activeProfileId: SystemProfileId | null | undefined,
  userRole?: UserRole | null
): boolean {
  if (userRole === 'EJECUTIVO_VENTAS' || userRole === 'TRANSPORTISTA') {
    return false;
  }
  return (
    activeProfileId === 'SUPER_ADMIN' ||
    activeProfileId === 'JEFE_VENTAS' ||
    activeProfileId === 'SUPERVISOR_ZONA'
  );
}

