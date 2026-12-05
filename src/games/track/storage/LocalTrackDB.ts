import { type DBSchema, type IDBPDatabase, openDB } from 'idb';

export type MedalTier = 'Bronze' | 'Silver' | 'Gold' | 'Author';

export interface TrackMedalTargetsMs {
  readonly author: number;
  readonly gold: number;
  readonly silver: number;
  readonly bronze: number;
}

export interface TrackRecordEntry {
  readonly trackId: string;
  readonly personalBestMs: number | null;
  readonly bestSectorsMs: readonly [number | null, number | null, number | null];
  readonly unlockedMedals: readonly MedalTier[];
  readonly updatedAt: number;
}

export interface TrackGhostEntry {
  readonly trackId: string;
  readonly lapTimeMs: number;
  readonly sectorTimesMs: readonly [number | null, number | null, number | null];
  readonly compressedPayload: Uint8Array;
  readonly byteLength: number;
  readonly recordedAt: number;
}

export interface TrackPreferenceEntry {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

interface StudioTrackDBSchema extends DBSchema {
  records: {
    key: string;
    value: TrackRecordEntry;
  };
  ghosts: {
    key: string;
    value: TrackGhostEntry;
  };
  preferences: {
    key: string;
    value: TrackPreferenceEntry;
  };
}

const DB_NAME = 'studio-arcade-track-db';
const DB_VERSION = 1;

const MEDAL_ORDER: readonly MedalTier[] = ['Bronze', 'Silver', 'Gold', 'Author'];

/**
 * Evaluates all medal tiers earned by a given lap time in milliseconds.
 */
export function evaluateEarnedMedals(
  lapTimeMs: number | null,
  targets: TrackMedalTargetsMs
): MedalTier[] {
  if (lapTimeMs === null || !Number.isFinite(lapTimeMs)) return [];
  const earned: MedalTier[] = [];
  if (lapTimeMs <= targets.bronze) earned.push('Bronze');
  if (lapTimeMs <= targets.silver) earned.push('Silver');
  if (lapTimeMs <= targets.gold) earned.push('Gold');
  if (lapTimeMs <= targets.author) earned.push('Author');
  return earned;
}

export function getHighestMedal(
  medals: readonly MedalTier[]
): MedalTier | null {
  for (let i = MEDAL_ORDER.length - 1; i >= 0; i--) {
    if (medals.includes(MEDAL_ORDER[i])) return MEDAL_ORDER[i];
  }
  return null;
}

export function getNextTargetMedal(
  personalBestMs: number | null,
  targets: TrackMedalTargetsMs
): { tier: MedalTier; targetMs: number } {
  if (personalBestMs === null || personalBestMs > targets.bronze) {
    return { tier: 'Bronze', targetMs: targets.bronze };
  }
  if (personalBestMs > targets.silver) {
    return { tier: 'Silver', targetMs: targets.silver };
  }
  if (personalBestMs > targets.gold) {
    return { tier: 'Gold', targetMs: targets.gold };
  }
  return { tier: 'Author', targetMs: targets.author };
}

/**
 * LocalTrackDB backed by IndexedDB via `idb` (with transparent in-memory fallback in
 * headless Node test environments where `indexedDB` is not defined).
 */
export class LocalTrackDB {
  private dbPromise: Promise<IDBPDatabase<StudioTrackDBSchema>> | null = null;
  private readonly memoryRecords = new Map<string, TrackRecordEntry>();
  private readonly memoryGhosts = new Map<string, TrackGhostEntry>();
  private readonly memoryPrefs = new Map<string, TrackPreferenceEntry>();

  private hasIndexedDb(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  private async getDb(): Promise<IDBPDatabase<StudioTrackDBSchema> | null> {
    if (!this.hasIndexedDb()) return null;
    if (!this.dbPromise) {
      this.dbPromise = openDB<StudioTrackDBSchema>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('records')) {
            db.createObjectStore('records', { keyPath: 'trackId' });
          }
          if (!db.objectStoreNames.contains('ghosts')) {
            db.createObjectStore('ghosts', { keyPath: 'trackId' });
          }
          if (!db.objectStoreNames.contains('preferences')) {
            db.createObjectStore('preferences', { keyPath: 'key' });
          }
        },
      });
    }
    try {
      return await this.dbPromise;
    } catch {
      return null;
    }
  }

  public async getTrackRecord(
    trackId: string
  ): Promise<TrackRecordEntry | null> {
    const db = await this.getDb();
    if (!db) {
      return this.memoryRecords.get(trackId) ?? null;
    }
    try {
      return (await db.get('records', trackId)) ?? null;
    } catch {
      return this.memoryRecords.get(trackId) ?? null;
    }
  }

  public async getAllTrackRecords(): Promise<TrackRecordEntry[]> {
    const db = await this.getDb();
    if (!db) {
      return Array.from(this.memoryRecords.values());
    }
    try {
      return await db.getAll('records');
    } catch {
      return Array.from(this.memoryRecords.values());
    }
  }

  /**
   * Merges a newly completed PB-eligible lap & sector splits into IndexedDB,
   * preserving best sectors, lowest PB time, and all unlocked medals.
   */
  public async saveTrackResult(
    trackId: string,
    lapTimeMs: number,
    sectorTimesMs: readonly [number | null, number | null, number | null],
    medalTargets: TrackMedalTargetsMs
  ): Promise<TrackRecordEntry> {
    const existing = await this.getTrackRecord(trackId);
    const prevBest = existing?.personalBestMs ?? null;
    const personalBestMs =
      prevBest === null ? lapTimeMs : Math.min(prevBest, lapTimeMs);

    const mergedSectors: [number | null, number | null, number | null] = [
      existing?.bestSectorsMs[0] ?? null,
      existing?.bestSectorsMs[1] ?? null,
      existing?.bestSectorsMs[2] ?? null,
    ];
    for (let i = 0; i < 3; i++) {
      const candidate = sectorTimesMs[i];
      if (
        candidate !== null &&
        (mergedSectors[i] === null || candidate < (mergedSectors[i] as number))
      ) {
        mergedSectors[i] = candidate;
      }
    }

    const newlyEarned = evaluateEarnedMedals(personalBestMs, medalTargets);
    const medalSet = new Set<MedalTier>([
      ...(existing?.unlockedMedals ?? []),
      ...newlyEarned,
    ]);
    const unlockedMedals = MEDAL_ORDER.filter((m) => medalSet.has(m));

    const entry: TrackRecordEntry = {
      trackId,
      personalBestMs,
      bestSectorsMs: mergedSectors,
      unlockedMedals,
      updatedAt: Date.now(),
    };

    this.memoryRecords.set(trackId, entry);
    const db = await this.getDb();
    if (db) {
      try {
        await db.put('records', entry);
      } catch {
        // Memory cache already updated
      }
    }
    return entry;
  }

  public async getGhost(trackId: string): Promise<TrackGhostEntry | null> {
    const db = await this.getDb();
    if (!db) {
      return this.memoryGhosts.get(trackId) ?? null;
    }
    try {
      return (await db.get('ghosts', trackId)) ?? null;
    } catch {
      return this.memoryGhosts.get(trackId) ?? null;
    }
  }

  public async saveGhost(entry: TrackGhostEntry): Promise<void> {
    this.memoryGhosts.set(entry.trackId, entry);
    const db = await this.getDb();
    if (db) {
      try {
        await db.put('ghosts', entry);
      } catch {
        // Memory cache already updated
      }
    }
  }

  public async getPreference<T>(key: string): Promise<T | null> {
    const db = await this.getDb();
    if (!db) {
      const hit = this.memoryPrefs.get(key);
      return hit ? (hit.value as T) : null;
    }
    try {
      const hit = await db.get('preferences', key);
      return hit ? (hit.value as T) : null;
    } catch {
      const hit = this.memoryPrefs.get(key);
      return hit ? (hit.value as T) : null;
    }
  }

  public async setPreference(key: string, value: unknown): Promise<void> {
    const entry: TrackPreferenceEntry = {
      key,
      value,
      updatedAt: Date.now(),
    };
    this.memoryPrefs.set(key, entry);
    const db = await this.getDb();
    if (db) {
      try {
        await db.put('preferences', entry);
      } catch {
        // Ignore IndexedDB quota errors
      }
    }
  }
}

export const localTrackDB = new LocalTrackDB();
