import {
  User,
  AgentRealTimeState,
  SuspiciousAlert,
  DailyReportSummary,
  ClientVisit,
  RoutePoint,
  CustomGeofence,
} from '../types';

export const INITIAL_GEOFENCES: CustomGeofence[] = [
  {
    id: 'geo-zn-01',
    name: 'Perímetro Comercial Guayaquil Norte',
    zone: 'Zona Norte & Guayaquil Metropolitano',
    type: 'polygon',
    color: '#3b82f6',
    coordinates: [
      { lat: -2.14, lng: -79.92 },
      { lat: -2.14, lng: -79.88 },
      { lat: -2.19, lng: -79.88 },
      { lat: -2.195, lng: -79.925 },
      { lat: -2.165, lng: -79.93 },
    ],
    assignedAgentIds: [],
    active: true,
    createdAt: '2026-10-24T08:00:00Z',
  },
  {
    id: 'geo-zs-02',
    name: 'Corredor Industrial & Logístico Sur',
    zone: 'Zona Sur & Costa Austral',
    type: 'polygon',
    color: '#8b5cf6',
    coordinates: [
      { lat: -2.195, lng: -79.92 },
      { lat: -2.195, lng: -79.88 },
      { lat: -2.25, lng: -79.89 },
      { lat: -2.25, lng: -79.93 },
    ],
    assignedAgentIds: [],
    active: true,
    createdAt: '2026-10-24T08:00:00Z',
  },
];

// Política estricta: 0 usuarios/agentes quemados o ficticios.
// Todos los usuarios y su telemetría provienen exclusivamente de la API real de SYSPRO / LatinaWebApi.
export const INITIAL_USERS: User[] = [];

export const CARLOS_VISITS: ClientVisit[] = [];

export const CARLOS_ROUTE_BREADCRUMBS: RoutePoint[] = [];

export const INITIAL_AGENTS_STATE: Record<string, AgentRealTimeState> = {};

export const INITIAL_ALERTS: SuspiciousAlert[] = [];

export const INITIAL_DAILY_REPORTS: DailyReportSummary[] = [];
