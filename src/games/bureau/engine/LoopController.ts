/**
 * Deterministic 60 Hz Fixed-Step Loop Controller (`FIXED_DT = 1 / 60`)
 * with render transform interpolation (`alpha = accumulator / FIXED_DT`)
 * and spiral-of-death cap (`MAX_SUBSTEPS = 5`) for zero-stutter motion
 * across 60 Hz, 120 Hz, and 144 Hz displays.
 * Never uses deprecated `THREE.Clock`.
 */

export const BUREAU_FIXED_DT = 1 / 60;
export const BUREAU_MAX_SUBSTEPS = 5;
export const BUREAU_MAX_FRAME_DELTA_SEC = 0.25;

export interface BureauLoopTickResult {
  readonly substepsExecuted: number;
  readonly alpha: number;
  readonly frameTimeMs: number;
  readonly clampedSpiralOfDeath: boolean;
}

export class BureauLoopController {
  private accumulatorSec = 0;
  private lastTimestampMs: number | null = null;
  private totalTicks = 0;

  public reset(): void {
    this.accumulatorSec = 0;
    this.lastTimestampMs = null;
    this.totalTicks = 0;
  }

  public getTotalTicks(): number {
    return this.totalTicks;
  }

  public getAccumulatorSec(): number {
    return this.accumulatorSec;
  }

  /**
   * Advances the fixed-timestep accumulator from a `performance.now()` timestamp (ms)
   * and invokes `onFixedStep(BUREAU_FIXED_DT)` for each full tick, returning the
   * interpolation fraction `alpha` in `[0, 1)`.
   */
  public advance(
    nowMs: number,
    onFixedStep: (fixedDt: number, tickIndex: number) => void
  ): BureauLoopTickResult {
    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = nowMs;
      return {
        substepsExecuted: 0,
        alpha: 0,
        frameTimeMs: 16.667,
        clampedSpiralOfDeath: false,
      };
    }

    const rawDeltaMs = Math.max(0, nowMs - this.lastTimestampMs);
    this.lastTimestampMs = nowMs;
    const clampedDeltaSec = Math.min(
      BUREAU_MAX_FRAME_DELTA_SEC,
      rawDeltaMs / 1000
    );

    this.accumulatorSec += clampedDeltaSec;

    let substeps = 0;
    let clampedSpiralOfDeath = false;

    while (this.accumulatorSec >= BUREAU_FIXED_DT) {
      if (substeps >= BUREAU_MAX_SUBSTEPS) {
        this.accumulatorSec = 0;
        clampedSpiralOfDeath = true;
        break;
      }
      this.totalTicks += 1;
      onFixedStep(BUREAU_FIXED_DT, this.totalTicks);
      this.accumulatorSec -= BUREAU_FIXED_DT;
      substeps += 1;
    }

    const alpha = Math.max(
      0,
      Math.min(0.999999, this.accumulatorSec / BUREAU_FIXED_DT)
    );

    return {
      substepsExecuted: substeps,
      alpha,
      frameTimeMs: rawDeltaMs,
      clampedSpiralOfDeath,
    };
  }
}

/**
 * Linearly interpolates 3D position between previous and current physics ticks
 * into a pre-allocated target array or vector with zero heap allocations.
 */
export function interpolateVec3InPlace(
  out: [number, number, number],
  prev: readonly [number, number, number],
  curr: readonly [number, number, number],
  alpha: number
): [number, number, number] {
  const t = Math.max(0, Math.min(1, alpha));
  out[0] = prev[0] + (curr[0] - prev[0]) * t;
  out[1] = prev[1] + (curr[1] - prev[1]) * t;
  out[2] = prev[2] + (curr[2] - prev[2]) * t;
  return out;
}
