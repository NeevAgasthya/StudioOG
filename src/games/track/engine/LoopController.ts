/**
 * LoopController — Phase 4 Deterministic 120 Hz Fixed-Step Accumulator & Transform Interpolator.
 *
 * Guarantees:
 * - Driven strictly by monotonic `performance.now()` timestamps (never `THREE.Clock`).
 * - Fixed physics step `FIXED_DT = 1 / 120` s (120 Hz) with spiral-of-death cap `MAX_SUBSTEPS = 8`.
 * - Outputs exact `alpha = accumulator / FIXED_DT` in `[0, 1]` so render transforms interpolate
 *   smoothly between previous and current physics snapshots on 60 Hz, 120 Hz, and 144 Hz displays
 *   while physics outcomes remain 100% deterministic across all frame rates.
 * - Zero heap allocations per frame.
 */

import * as THREE from 'three';

export const PHYSICS_HZ = 120;
export const FIXED_DT = 1 / PHYSICS_HZ;
export const MAX_SUBSTEPS = 8;
export const MAX_FRAME_DT = 0.1;

export interface FixedStepFrameResult {
  /** Clamped frame delta in seconds (used for visual-only animations & camera smoothing). */
  readonly frameDt: number;
  /** Raw unclamped frame duration in milliseconds (for FPS / p95 telemetry). */
  readonly rawFrameMs: number;
  /** Number of 120 Hz physics substeps executed this frame (0..MAX_SUBSTEPS). */
  readonly substeps: number;
  /** Interpolation fraction in [0, 1] between previous and current physics states. */
  readonly alpha: number;
  /** True if the spiral-of-death cap clamped excess accumulated time. */
  readonly clamped: boolean;
}

export class FixedStepLoopController {
  private lastPerfMs: number;
  private accumulatorSec = 0;
  private initialized = false;

  // Reusable result object for zero per-frame GC allocations
  private readonly result = {
    frameDt: FIXED_DT,
    rawFrameMs: 16.667,
    substeps: 0,
    alpha: 0,
    clamped: false,
  };

  constructor(initialPerfMs?: number) {
    this.lastPerfMs =
      initialPerfMs ?? (typeof performance !== 'undefined' ? performance.now() : 0);
    this.initialized = initialPerfMs !== undefined;
  }

  /**
   * Resets timing baseline & clears leftover accumulator (call on pause/resume or tab refocus).
   */
  public reset(nowMs?: number): void {
    this.lastPerfMs =
      nowMs ?? (typeof performance !== 'undefined' ? performance.now() : 0);
    this.accumulatorSec = 0;
    this.initialized = true;
  }

  /**
   * Advances the fixed-step accumulator from `nowMs`, invoking `onFixedStep(FIXED_DT)`
   * up to `MAX_SUBSTEPS` times, and returns the render interpolation `alpha`.
   */
  public advance(
    nowMs: number,
    onFixedStep: (dt: number) => void,
    paused = false
  ): FixedStepFrameResult {
    if (!this.initialized) {
      this.lastPerfMs = nowMs;
      this.initialized = true;
      this.result.frameDt = FIXED_DT;
      this.result.rawFrameMs = FIXED_DT * 1000;
      this.result.substeps = 0;
      this.result.alpha = 1;
      this.result.clamped = false;
      return this.result;
    }

    const rawFrameMs = Math.max(0, nowMs - this.lastPerfMs);
    this.lastPerfMs = nowMs;
    const frameDt = Math.min(MAX_FRAME_DT, Math.max(0.0005, rawFrameMs / 1000));

    if (paused) {
      this.result.frameDt = frameDt;
      this.result.rawFrameMs = rawFrameMs;
      this.result.substeps = 0;
      this.result.alpha = this.accumulatorSec / FIXED_DT;
      this.result.clamped = false;
      return this.result;
    }

    this.accumulatorSec += frameDt;
    let substeps = 0;
    while (this.accumulatorSec >= FIXED_DT && substeps < MAX_SUBSTEPS) {
      onFixedStep(FIXED_DT);
      this.accumulatorSec -= FIXED_DT;
      substeps += 1;
    }

    let clamped = false;
    if (substeps === MAX_SUBSTEPS && this.accumulatorSec >= FIXED_DT) {
      // Spiral-of-death guard: discard excess lag so simulation recovers smoothly
      this.accumulatorSec = 0;
      clamped = true;
    }

    this.result.frameDt = frameDt;
    this.result.rawFrameMs = rawFrameMs;
    this.result.substeps = substeps;
    this.result.alpha = THREE.MathUtils.clamp(
      this.accumulatorSec / FIXED_DT,
      0,
      1
    );
    this.result.clamped = clamped;
    return this.result;
  }

  public getAccumulatorSec(): number {
    return this.accumulatorSec;
  }
}

/**
 * Zero-allocation previous/current transform interpolator for 120 Hz physics entities.
 */
export class InterpolatedTransform {
  public readonly prevPosition = new THREE.Vector3();
  public readonly currPosition = new THREE.Vector3();
  public readonly prevQuaternion = new THREE.Quaternion();
  public readonly currQuaternion = new THREE.Quaternion();

  public snap(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.prevPosition.copy(position);
    this.currPosition.copy(position);
    this.prevQuaternion.copy(quaternion);
    this.currQuaternion.copy(quaternion);
  }

  public beginStep(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.prevPosition.copy(position);
    this.prevQuaternion.copy(quaternion);
  }

  public commitStep(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.currPosition.copy(position);
    this.currQuaternion.copy(quaternion);
  }

  public interpolateInto(
    alpha: number,
    outPosition: THREE.Vector3,
    outQuaternion: THREE.Quaternion
  ): void {
    const t = THREE.MathUtils.clamp(alpha, 0, 1);
    outPosition.lerpVectors(this.prevPosition, this.currPosition, t);
    outQuaternion.slerpQuaternions(this.prevQuaternion, this.currQuaternion, t);
  }
}
