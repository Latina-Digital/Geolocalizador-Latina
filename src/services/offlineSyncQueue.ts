/**
 * OfflineSyncQueue — Cola cronológica FIFO persistida en localStorage para GEO LATINA.
 *
 * Resguarda:
 *  - Puntos GPS de recorrido (`GPS_POINT`) cuando no hay internet o falla el envío.
 *  - Registros de visitas a clientes (`CLIENT_VISIT`) para sincronización automática al reconectar.
 */

import { formatEcuadorLocalIso, parseTimestampAsEcuadorMs } from '../utils/ecuadorTime';

export const OFFLINE_SYNC_QUEUE_STORAGE_KEY = 'geolatina_offline_sync_queue_v1';
export const MAX_OFFLINE_QUEUE_ITEMS = 1200;

export type OfflineQueueItemKind = 'GPS_POINT' | 'CLIENT_VISIT';

export interface OfflineQueueItem<TPayload = Record<string, unknown>> {
  id: string;
  kind: OfflineQueueItemKind;
  createdAt: string;
  attempts: number;
  lastError?: string;
  payload: TPayload;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface OfflineQueueCounts {
  total: number;
  gpsPoints: number;
  visits: number;
}

export interface FlushHandlers {
  sendGpsPoint: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
  sendClientVisit: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
}

export interface FlushResult {
  processed: number;
  succeeded: number;
  failed: number;
  remaining: number;
  succeededVisitLocalIds: string[];
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

function generateQueueId(kind: OfflineQueueItemKind): string {
  return `${kind.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export class OfflineSyncQueue {
  private readonly storageKey: string;
  private readonly maxItems: number;
  private readonly storage: StorageLike | null;
  private listeners = new Set<(counts: OfflineQueueCounts) => void>();
  private isFlushing = false;

  constructor(options?: {
    storageKey?: string;
    maxItems?: number;
    storage?: StorageLike | null;
  }) {
    this.storageKey = options?.storageKey || OFFLINE_SYNC_QUEUE_STORAGE_KEY;
    this.maxItems = options?.maxItems || MAX_OFFLINE_QUEUE_ITEMS;
    this.storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  }

  private readAll(): OfflineQueueItem[] {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (item): item is OfflineQueueItem =>
            item &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            (item.kind === 'GPS_POINT' || item.kind === 'CLIENT_VISIT') &&
            typeof item.createdAt === 'string' &&
            item.payload &&
            typeof item.payload === 'object'
        )
        .sort((a, b) => parseTimestampAsEcuadorMs(a.createdAt) - parseTimestampAsEcuadorMs(b.createdAt));
    } catch {
      return [];
    }
  }

  private writeAll(items: OfflineQueueItem[]): void {
    if (!this.storage) return;
    try {
      const trimmed = items.slice(-this.maxItems);
      this.storage.setItem(this.storageKey, JSON.stringify(trimmed));
    } catch {
      // If quota exceeded, keep all visits and newest GPS points
      try {
        const visits = items.filter((i) => i.kind === 'CLIENT_VISIT');
        const gps = items.filter((i) => i.kind === 'GPS_POINT').slice(-200);
        const merged = [...visits, ...gps].sort(
          (a, b) => parseTimestampAsEcuadorMs(a.createdAt) - parseTimestampAsEcuadorMs(b.createdAt)
        );
        this.storage.setItem(this.storageKey, JSON.stringify(merged));
      } catch {
        // Storage unavailable
      }
    }
    this.notify();
  }

  private notify(): void {
    const counts = this.getCounts();
    this.listeners.forEach((cb) => {
      try {
        cb(counts);
      } catch {
        // Ignore listener errors
      }
    });
  }

  subscribe(listener: (counts: OfflineQueueCounts) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getItems(kind?: OfflineQueueItemKind): OfflineQueueItem[] {
    const all = this.readAll();
    return kind ? all.filter((i) => i.kind === kind) : all;
  }

  getCounts(): OfflineQueueCounts {
    const all = this.readAll();
    let gpsPoints = 0;
    let visits = 0;
    for (const item of all) {
      if (item.kind === 'GPS_POINT') gpsPoints += 1;
      else if (item.kind === 'CLIENT_VISIT') visits += 1;
    }
    return { total: all.length, gpsPoints, visits };
  }

  enqueue<TPayload extends Record<string, unknown>>(
    kind: OfflineQueueItemKind,
    payload: TPayload,
    createdAt?: string
  ): OfflineQueueItem<TPayload> {
    const all = this.readAll();
    const item: OfflineQueueItem<TPayload> = {
      id: generateQueueId(kind),
      kind,
      createdAt: createdAt || formatEcuadorLocalIso(),
      attempts: 0,
      payload,
    };

    // Deduplicate identical visit localId or identical GPS usuario+timestamp
    const next = all.filter((existing) => {
      if (existing.kind !== kind) return true;
      if (kind === 'CLIENT_VISIT') {
        const existingLocalId = String((existing.payload as any).localId || '');
        const newLocalId = String((payload as any).localId || '');
        if (existingLocalId && newLocalId && existingLocalId === newLocalId) return false;
      }
      if (kind === 'GPS_POINT') {
        const u1 = String((existing.payload as any).usuario || '').toUpperCase();
        const u2 = String((payload as any).usuario || '').toUpperCase();
        const t1 = String((existing.payload as any).timestamp || '');
        const t2 = String((payload as any).timestamp || '');
        if (u1 && u1 === u2 && t1 && t1 === t2) return false;
      }
      return true;
    });

    next.push(item);
    next.sort((a, b) => parseTimestampAsEcuadorMs(a.createdAt) - parseTimestampAsEcuadorMs(b.createdAt));
    this.writeAll(next);
    return item;
  }

  removeById(id: string): void {
    const all = this.readAll();
    const filtered = all.filter((item) => item.id !== id);
    if (filtered.length !== all.length) {
      this.writeAll(filtered);
    }
  }

  clear(): void {
    this.writeAll([]);
  }

  /**
   * Envía los elementos en orden cronológico (FIFO).
   * Detiene el vaciado ante el primer fallo para preservar orden y reintentar al reconectar.
   */
  async flush(handlers: FlushHandlers): Promise<FlushResult> {
    if (this.isFlushing) {
      return {
        processed: 0,
        succeeded: 0,
        failed: 0,
        remaining: this.getCounts().total,
        succeededVisitLocalIds: [],
      };
    }

    this.isFlushing = true;
    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    const succeededVisitLocalIds: string[] = [];

    try {
      const snapshot = this.readAll();
      if (snapshot.length === 0) {
        return {
          processed: 0,
          succeeded: 0,
          failed: 0,
          remaining: 0,
          succeededVisitLocalIds: [],
        };
      }

      const succeededIds = new Set<string>();
      const failedMeta = new Map<string, { attempts: number; lastError?: string }>();

      for (const item of snapshot) {
        processed += 1;
        let result: { ok: boolean; error?: string };
        try {
          if (item.kind === 'GPS_POINT') {
            result = await handlers.sendGpsPoint(item.payload);
          } else {
            result = await handlers.sendClientVisit(item.payload);
          }
        } catch (err: any) {
          result = { ok: false, error: err?.message || 'Error de red' };
        }

        if (result.ok) {
          succeeded += 1;
          succeededIds.add(item.id);
          if (item.kind === 'CLIENT_VISIT') {
            const localId = String((item.payload as any).localId || '');
            if (localId) succeededVisitLocalIds.push(localId);
          }
        } else {
          failed += 1;
          failedMeta.set(item.id, {
            attempts: item.attempts + 1,
            lastError: result.error || 'Error de sincronización',
          });
          // Stop FIFO flush on first network/API failure to keep chronological integrity
          break;
        }
      }

      // Re-read current storage to preserve any new items enqueued while flushing
      const latest = this.readAll();
      const updated = latest
        .filter((item) => !succeededIds.has(item.id))
        .map((item) => {
          const meta = failedMeta.get(item.id);
          return meta ? { ...item, attempts: meta.attempts, lastError: meta.lastError } : item;
        });

      this.writeAll(updated);

      return {
        processed,
        succeeded,
        failed,
        remaining: updated.length,
        succeededVisitLocalIds,
      };
    } finally {
      this.isFlushing = false;
    }
  }
}

export const sharedOfflineSyncQueue = new OfflineSyncQueue();
