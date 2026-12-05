export type RaceFsmState =
  | 'LOADING'
  | 'COUNTDOWN'
  | 'RACING'
  | 'PAUSED'
  | 'FINISHED';

export interface RaceStateSnapshot {
  readonly state: RaceFsmState;
  readonly redLightsLit: number;
  readonly greenLights: boolean;
  readonly reactionMs: number | null;
  readonly jumpStartPenalty: boolean;
  readonly pbEligible: boolean;
  readonly respawnCount: number;
  readonly wrongWay: boolean;
  readonly wrongWayElapsedSec: number;
  readonly lastRestartDurationMs: number;
}

const LIGHT_STEP_SEC = 0.28; // 5 red lights = 1.40 s
const MIN_HOLD_SEC = 0.28; // + 0.28..0.52 s hold => ~1.8 s total countdown
const HOLD_RANGE_SEC = 0.24;
const GREEN_LIGHT_DISPLAY_SEC = 2.4;
const WRONG_WAY_THRESHOLD_SEC = 1.0;

/**
 * Phase 6 Race State Machine:
 *   LOADING -> COUNTDOWN (5 red gantry lights -> lights out ~1.8 s) -> RACING <-> PAUSED -> FINISHED
 *
 * Also tracks:
 * - Zero-reload instant restart duration (< 50 ms target)
 * - Checkpoint respawn PB/medal ineligibility
 * - Wrong-Way detection (dot(vel, forward) < -0.5 for > 1.0 s)
 */
export class RaceStateMachine {
  private state: RaceFsmState = 'LOADING';
  private resumeState: 'COUNTDOWN' | 'RACING' = 'RACING';

  private countdownElapsedSec = 0;
  private holdSec = 0.4;
  private redLightsLit = 0;
  private greenLights = false;
  private greenElapsedSec = 0;
  private lightsOutTimestampMs = 0;
  private reactionMs: number | null = null;
  private jumpStartPenalty = false;

  private pbEligible = true;
  private respawnCount = 0;
  private wrongWayElapsedSec = 0;
  private wrongWay = false;
  private lastRestartDurationMs = 0;

  private prevRedLightsLit = 0;

  public getState(): RaceFsmState {
    return this.state;
  }

  public isControlsLocked(): boolean {
    return this.state !== 'RACING';
  }

  public isPaused(): boolean {
    return this.state === 'PAUSED';
  }

  public isFinished(): boolean {
    return this.state === 'FINISHED';
  }

  public isPbEligible(): boolean {
    return this.pbEligible;
  }

  public isWrongWay(): boolean {
    return this.wrongWay;
  }

  public getSnapshot(): RaceStateSnapshot {
    return {
      state: this.state,
      redLightsLit: this.redLightsLit,
      greenLights: this.greenLights,
      reactionMs: this.reactionMs,
      jumpStartPenalty: this.jumpStartPenalty,
      pbEligible: this.pbEligible,
      respawnCount: this.respawnCount,
      wrongWay: this.wrongWay,
      wrongWayElapsedSec: this.wrongWayElapsedSec,
      lastRestartDurationMs: this.lastRestartDurationMs,
    };
  }

  public setLoading(): void {
    this.state = 'LOADING';
    this.redLightsLit = 0;
    this.prevRedLightsLit = 0;
    this.greenLights = false;
    this.wrongWay = false;
    this.wrongWayElapsedSec = 0;
  }

  /**
   * Begins the ~1.8 s 5-red-light F1 start sequence (or jumps directly to RACING if immediate=true).
   */
  public startCountdown(immediate = false, nowMs = performance.now()): void {
    this.countdownElapsedSec = 0;
    this.holdSec = MIN_HOLD_SEC + Math.random() * HOLD_RANGE_SEC;
    this.redLightsLit = 0;
    this.prevRedLightsLit = 0;
    this.greenLights = false;
    this.greenElapsedSec = 0;
    this.reactionMs = null;
    this.jumpStartPenalty = false;
    this.pbEligible = true;
    this.respawnCount = 0;
    this.wrongWay = false;
    this.wrongWayElapsedSec = 0;

    if (immediate) {
      this.state = 'RACING';
      this.greenLights = true;
      this.lightsOutTimestampMs = nowMs;
    } else {
      this.state = 'COUNTDOWN';
    }
  }

  /**
   * Executes a synchronous zero-reload instant restart callback and records elapsed ms (< 50 ms).
   */
  public triggerInstantRestart(
    resetHook: () => void,
    skipCountdown = false
  ): number {
    const t0 = performance.now();
    resetHook();
    this.startCountdown(skipCountdown, t0);
    const elapsed = Math.max(0, performance.now() - t0);
    this.lastRestartDurationMs = Math.round(elapsed * 100) / 100;
    return this.lastRestartDurationMs;
  }

  /**
   * Marks the current run ineligible for PB & medals after a Backspace checkpoint respawn.
   */
  public markCheckpointRespawn(): void {
    this.pbEligible = false;
    this.respawnCount += 1;
    this.wrongWay = false;
    this.wrongWayElapsedSec = 0;
  }

  public pause(): void {
    if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
      this.resumeState = this.state;
      this.state = 'PAUSED';
    }
  }

  public resume(): void {
    if (this.state === 'PAUSED') {
      this.state = this.resumeState;
    }
  }

  public finish(): void {
    if (this.state === 'RACING') {
      this.state = 'FINISHED';
      this.wrongWay = false;
      this.wrongWayElapsedSec = 0;
    }
  }

  /**
   * Advances countdown lights, jump-start detection, green-light fade, and wrong-way tracking.
   * Returns discrete transition events so audio/gantry/haptics react cleanly.
   */
  public update(
    dt: number,
    nowMs: number,
    throttleInput: number,
    velDotForward: number,
    speedMps: number
  ): {
    lightTicked: boolean;
    lightsOutNow: boolean;
    jumpStartedNow: boolean;
  } {
    let lightTicked = false;
    let lightsOutNow = false;
    let jumpStartedNow = false;

    if (this.state === 'PAUSED' || this.state === 'LOADING' || this.state === 'FINISHED') {
      return { lightTicked, lightsOutNow, jumpStartedNow };
    }

    if (this.state === 'COUNTDOWN') {
      this.countdownElapsedSec += dt;
      const nextLit = Math.min(
        5,
        Math.floor(this.countdownElapsedSec / LIGHT_STEP_SEC) + 1
      );
      if (nextLit > this.prevRedLightsLit) {
        this.prevRedLightsLit = nextLit;
        this.redLightsLit = nextLit;
        lightTicked = true;
      }

      if (this.redLightsLit >= 3 && throttleInput > 0.65 && !this.jumpStartPenalty) {
        this.jumpStartPenalty = true;
        jumpStartedNow = true;
      }

      const totalCountdownSec = 5 * LIGHT_STEP_SEC + this.holdSec;
      if (this.countdownElapsedSec >= totalCountdownSec) {
        this.state = 'RACING';
        this.redLightsLit = 0;
        this.greenLights = true;
        this.greenElapsedSec = 0;
        this.lightsOutTimestampMs = nowMs;
        lightsOutNow = true;
      }
      return { lightTicked, lightsOutNow, jumpStartedNow };
    }

    // RACING state
    if (this.reactionMs === null && throttleInput > 0.2) {
      this.reactionMs = Math.max(12, Math.round(nowMs - this.lightsOutTimestampMs));
    }

    if (this.greenLights) {
      this.greenElapsedSec += dt;
      if (this.greenElapsedSec >= GREEN_LIGHT_DISPLAY_SEC) {
        this.greenLights = false;
      }
    }

    // Wrong-way detection: dot(velNormalized, trackForward) < -0.5 for > 1.0 s while moving
    if (speedMps > 2.5 && velDotForward < -0.5) {
      this.wrongWayElapsedSec += dt;
      if (this.wrongWayElapsedSec >= WRONG_WAY_THRESHOLD_SEC) {
        this.wrongWay = true;
      }
    } else {
      this.wrongWayElapsedSec = 0;
      this.wrongWay = false;
    }

    return { lightTicked, lightsOutNow, jumpStartedNow };
  }
}
