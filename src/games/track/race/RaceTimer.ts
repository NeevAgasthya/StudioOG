export type SectorTuple = [number | null, number | null, number | null];
export type SectorBoolTuple = [boolean, boolean, boolean];

export interface RaceTimerSnapshot {
  readonly currentLapMs: number;
  readonly totalRaceMs: number;
  readonly penaltyMs: number;
  readonly lastCompletedLapMs: number | null;
  readonly bestLapMs: number | null;
  readonly currentSectorsMs: readonly [number | null, number | null, number | null];
  readonly bestSectorsMs: readonly [number | null, number | null, number | null];
  readonly sectorDeltasMs: readonly [number | null, number | null, number | null];
  readonly sectorIsPersonalBest: readonly [boolean, boolean, boolean];
  readonly completedLapsMs: readonly number[];
}

/**
 * Formats millisecond durations into crisp FIA `MM:SS.mmm` format.
 */
export function formatExactRaceTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—:—.———';
  const totalMs = Math.max(0, Math.round(ms));
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(
    2,
    '0'
  )}.${String(millis).padStart(3, '0')}`;
}

/**
 * Formats exact millisecond sector or PB deltas (`-0.245s` / `+0.180s`).
 */
export function formatSectorDeltaMs(deltaMs: number | null): string {
  if (deltaMs === null || !Number.isFinite(deltaMs)) return '';
  const sign = deltaMs <= 0 ? '-' : '+';
  const absSec = Math.abs(deltaMs) / 1000;
  return `${sign}${absSec.toFixed(3)}s`;
}

/**
 * Phase 6 1 ms Precision Race Timer:
 * - Accumulates deterministic fixed-step time (`dt * 1000`)
 * - Applies exact sub-tick crossing interpolation (`dt * 1000 * crossingAlpha`) on every sector
 *   gate and finish line crossing for true millisecond accuracy (`MM:SS.mmm`)
 * - Computes live Sector 1/2/3 split deltas against historical personal best sectors
 */
export class RaceTimer {
  private currentLapMs = 0;
  private totalRaceMs = 0;
  private penaltyMs = 0;
  private sectorStartLapMs = 0;

  private lastCompletedLapMs: number | null = null;
  private bestLapMs: number | null = null;
  private readonly completedLapsMs: number[] = [];

  private currentSectorsMs: SectorTuple = [null, null, null];
  private bestSectorsMs: SectorTuple = [null, null, null];
  private baselineBestSectorsMs: SectorTuple = [null, null, null];
  private sectorDeltasMs: SectorTuple = [null, null, null];
  private sectorIsPersonalBest: SectorBoolTuple = [false, false, false];

  constructor(
    savedBestLapMs: number | null = null,
    savedBestSectorsMs: readonly [number | null, number | null, number | null] = [
      null,
      null,
      null,
    ]
  ) {
    this.setHistoricalBest(savedBestLapMs, savedBestSectorsMs);
  }

  public setHistoricalBest(
    savedBestLapMs: number | null,
    savedBestSectorsMs: readonly [number | null, number | null, number | null]
  ): void {
    this.bestLapMs = savedBestLapMs;
    this.bestSectorsMs = [
      savedBestSectorsMs[0],
      savedBestSectorsMs[1],
      savedBestSectorsMs[2],
    ];
    this.baselineBestSectorsMs = [
      savedBestSectorsMs[0],
      savedBestSectorsMs[1],
      savedBestSectorsMs[2],
    ];
  }

  public resetRun(): void {
    this.currentLapMs = 0;
    this.totalRaceMs = 0;
    this.penaltyMs = 0;
    this.sectorStartLapMs = 0;
    this.lastCompletedLapMs = null;
    this.completedLapsMs.length = 0;
    this.currentSectorsMs = [null, null, null];
    this.sectorDeltasMs = [null, null, null];
    this.sectorIsPersonalBest = [false, false, false];
    // Preserve historical best sectors across restarts
    this.baselineBestSectorsMs = [
      this.bestSectorsMs[0],
      this.bestSectorsMs[1],
      this.bestSectorsMs[2],
    ];
  }

  public addPenaltyMs(ms: number): void {
    this.penaltyMs += Math.max(0, ms);
  }

  /**
   * Advances timer by `dt` seconds and resolves any swept sector/lap crossing
   * using exact sub-tick interpolation (`dt * 1000 * crossingAlpha`).
   */
  public advanceStep(
    dtSec: number,
    completedSectorIndex: -1 | 0 | 1 | 2,
    completedLap: boolean,
    crossingAlpha: number,
    pbEligible: boolean
  ): {
    completedLapTimeMs: number | null;
    isNewBestLap: boolean;
    completedSectorIdx: -1 | 0 | 1 | 2;
    sectorDeltaMs: number | null;
    isNewBestSector: boolean;
  } {
    const stepMs = Math.max(0, dtSec * 1000);
    const lapBeforeMs = this.currentLapMs;
    const raceBeforeMs = this.totalRaceMs;

    this.currentLapMs += stepMs;
    this.totalRaceMs += stepMs;

    let completedLapTimeMs: number | null = null;
    let isNewBestLap = false;
    let sectorDeltaMs: number | null = null;
    let isNewBestSector = false;

    const clampedAlpha =
      crossingAlpha < 0 ? 0 : crossingAlpha > 1 ? 1 : crossingAlpha;

    if (completedSectorIndex === 0 || completedSectorIndex === 1) {
      const exactCrossingLapMs = lapBeforeMs + stepMs * clampedAlpha;
      const sectorDurationMs = Math.max(1, exactCrossingLapMs - this.sectorStartLapMs);
      this.currentSectorsMs[completedSectorIndex] = sectorDurationMs;
      this.sectorStartLapMs = exactCrossingLapMs;

      const prevBest = this.baselineBestSectorsMs[completedSectorIndex];
      if (prevBest !== null) {
        sectorDeltaMs = sectorDurationMs - prevBest;
        this.sectorDeltasMs[completedSectorIndex] = sectorDeltaMs;
      } else {
        this.sectorDeltasMs[completedSectorIndex] = null;
      }

      const currentBest = this.bestSectorsMs[completedSectorIndex];
      if (pbEligible && (currentBest === null || sectorDurationMs < currentBest)) {
        this.bestSectorsMs[completedSectorIndex] = sectorDurationMs;
        this.sectorIsPersonalBest[completedSectorIndex] = true;
        isNewBestSector = true;
      } else {
        this.sectorIsPersonalBest[completedSectorIndex] = false;
      }
    }

    if (completedLap) {
      const exactLapMs = lapBeforeMs + stepMs * clampedAlpha;
      const remainderMs = stepMs * (1 - clampedAlpha);

      // Finalize Sector 3 with exact sub-tick finish crossing
      const s3DurationMs = Math.max(1, exactLapMs - this.sectorStartLapMs);
      this.currentSectorsMs[2] = s3DurationMs;
      const prevBestS3 = this.baselineBestSectorsMs[2];
      if (prevBestS3 !== null) {
        sectorDeltaMs = s3DurationMs - prevBestS3;
        this.sectorDeltasMs[2] = sectorDeltaMs;
      } else {
        this.sectorDeltasMs[2] = null;
      }
      const currentBestS3 = this.bestSectorsMs[2];
      if (pbEligible && (currentBestS3 === null || s3DurationMs < currentBestS3)) {
        this.bestSectorsMs[2] = s3DurationMs;
        this.sectorIsPersonalBest[2] = true;
        isNewBestSector = true;
      } else {
        this.sectorIsPersonalBest[2] = false;
      }

      completedLapTimeMs = exactLapMs;
      this.lastCompletedLapMs = exactLapMs;
      this.completedLapsMs.push(exactLapMs);

      if (pbEligible && (this.bestLapMs === null || exactLapMs < this.bestLapMs)) {
        this.bestLapMs = exactLapMs;
        isNewBestLap = true;
      }

      // Carry the exact sub-tick remainder into the start of the next lap (zero lost ms!)
      this.currentLapMs = remainderMs;
      this.totalRaceMs = raceBeforeMs + stepMs;
      this.sectorStartLapMs = 0;
      this.baselineBestSectorsMs = [
        this.bestSectorsMs[0],
        this.bestSectorsMs[1],
        this.bestSectorsMs[2],
      ];
    }

    return {
      completedLapTimeMs,
      isNewBestLap,
      completedSectorIdx: completedLap ? 2 : completedSectorIndex,
      sectorDeltaMs,
      isNewBestSector,
    };
  }

  public getCurrentLapMs(): number {
    return this.currentLapMs;
  }

  public getTotalRaceMs(): number {
    return this.totalRaceMs + this.penaltyMs;
  }

  public getBestLapMs(): number | null {
    return this.bestLapMs;
  }

  public getBestSectorsMs(): readonly [number | null, number | null, number | null] {
    return this.bestSectorsMs;
  }

  public getSnapshot(): RaceTimerSnapshot {
    return {
      currentLapMs: this.currentLapMs,
      totalRaceMs: this.totalRaceMs + this.penaltyMs,
      penaltyMs: this.penaltyMs,
      lastCompletedLapMs: this.lastCompletedLapMs,
      bestLapMs: this.bestLapMs,
      currentSectorsMs: [
        this.currentSectorsMs[0],
        this.currentSectorsMs[1],
        this.currentSectorsMs[2],
      ],
      bestSectorsMs: [
        this.bestSectorsMs[0],
        this.bestSectorsMs[1],
        this.bestSectorsMs[2],
      ],
      sectorDeltasMs: [
        this.sectorDeltasMs[0],
        this.sectorDeltasMs[1],
        this.sectorDeltasMs[2],
      ],
      sectorIsPersonalBest: [
        this.sectorIsPersonalBest[0],
        this.sectorIsPersonalBest[1],
        this.sectorIsPersonalBest[2],
      ],
      completedLapsMs: this.completedLapsMs.slice(),
    };
  }
}
