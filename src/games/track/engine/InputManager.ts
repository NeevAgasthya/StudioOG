/**
 * Studio Arcade — Phase 9 Mobile Multi-Touch, Tilt & Gamepad Input Manager
 * (`src/games/track/engine/InputManager.ts`).
 *
 * - Multi-Touch Pointer Tracking:
 *     Tracks independent `pointerId` -> action mappings (`left`, `right`, `throttle`, `brake`, `boost`)
 *     so simultaneous left-thumb steering (`>= 56px` tactile pads) and right-thumb `Throttle` / `Brake`
 *     pedals never conflict or stick on `pointerup` / `pointercancel`.
 * - Optional DeviceOrientation Tilt Steering toggle for mobile landscape driving.
 * - Full Gamepad API support:
 *     - Left stick horizontal steering with `0.12` deadzone (`GAMEPAD_STICK_DEADZONE = 0.12`)
 *     - Analog triggers (`RT` button 7 throttle, `LT` button 6 brake)
 *     - Edge-triggered button actions: `B / Circle` (button 1) -> Instant Restart,
 *       `Y / Triangle` (button 3) -> Cycle Camera, `Start` (button 9) -> Pause.
 * - Portrait mobile detection helper (`isMobilePortraitViewport`) and `visibilitychange` /
 *   `webglcontextlost` auto-pause integration.
 */

import type { VehicleControlInput } from '../physics/index.ts';

export const GAMEPAD_STICK_DEADZONE = 0.12;
export const GAMEPAD_TRIGGER_DEADZONE = 0.06;
export const TILT_STEER_MAX_DEG = 24;
export const TILT_STEER_DEADZONE_DEG = 2.5;

export type TouchControlAction =
  | 'left'
  | 'right'
  | 'throttle'
  | 'brake'
  | 'boost';

export interface InputActionCallbacks {
  readonly onPauseToggle?: () => void;
  readonly onCycleCamera?: () => void;
  readonly onInstantRestart?: () => void;
  readonly onCheckpointRespawn?: () => void;
  readonly onToggleRacingLine?: () => void;
  readonly onToggleTelemetry?: () => void;
  readonly onSkipIntroOrRestart?: () => void;
  readonly onSkipFlyover?: () => void;
}

export interface GamepadEdgeEvents {
  readonly restartPressed: boolean;
  readonly cameraPressed: boolean;
  readonly pausePressed: boolean;
}

/**
 * Pure helper applying a symmetric deadzone (`0.12` default) with smooth rescaling to `[0..1]`.
 */
export function applyGamepadDeadzone(
  rawAxis: number,
  deadzone = GAMEPAD_STICK_DEADZONE
): number {
  if (!Number.isFinite(rawAxis)) return 0;
  const abs = Math.abs(rawAxis);
  if (abs <= deadzone) return 0;
  const sign = rawAxis < 0 ? -1 : 1;
  const normalized = (abs - deadzone) / Math.max(1e-5, 1 - deadzone);
  return sign * Math.max(0, Math.min(1, normalized));
}

/**
 * Pure helper converting mobile landscape tilt angle (in degrees) into normalized steering `[-1..1]`.
 * Positive `steer` = left turn, negative `steer` = right turn.
 */
export function computeTiltSteerNormalized(
  tiltAngleDeg: number,
  deadzoneDeg = TILT_STEER_DEADZONE_DEG,
  maxDeg = TILT_STEER_MAX_DEG
): number {
  if (!Number.isFinite(tiltAngleDeg)) return 0;
  const abs = Math.abs(tiltAngleDeg);
  if (abs <= deadzoneDeg) return 0;
  const sign = tiltAngleDeg < 0 ? 1 : -1;
  const norm = (abs - deadzoneDeg) / Math.max(1, maxDeg - deadzoneDeg);
  return sign * Math.max(0, Math.min(1, norm));
}

/**
 * Pure helper determining whether a touch/mobile device is currently held vertically (portrait)
 * so the HUD can display a calm rotate-to-landscape prompt.
 */
export function isMobilePortraitViewport(
  widthPx: number,
  heightPx: number,
  isTouchOrCoarse: boolean
): boolean {
  if (!isTouchOrCoarse) return false;
  if (!Number.isFinite(widthPx) || !Number.isFinite(heightPx)) return false;
  return heightPx > widthPx && widthPx < 768;
}

export class TrackInputManager {
  private readonly keys = new Set<string>();
  private readonly activePointers = new Map<number, TouchControlAction>();
  private tiltEnabled = false;
  private latestTiltDeg = 0;

  // Gamepad edge-trigger latches so holding B/Circle or Y/Triangle only fires once per press
  private prevGamepadRestartPressed = false;
  private prevGamepadCameraPressed = false;
  private prevGamepadPausePressed = false;

  // Pre-allocated control output to avoid per-frame object allocations in 120 Hz loop
  private readonly currentInput: {
    throttle: number;
    brake: number;
    steer: number;
    handbrake: boolean;
    boost: boolean;
    isTouchInput: boolean;
  } = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    boost: false,
    isTouchInput: false,
  };

  /**
   * Registers a pointerdown for a specific touch control action (`pointerId`-isolated).
   */
  public handlePointerDown(pointerId: number, action: TouchControlAction): void {
    this.activePointers.set(pointerId, action);
  }

  /**
   * Releases a specific `pointerId` on `pointerup`, `pointercancel`, or `lostpointercapture`.
   */
  public handlePointerUp(pointerId: number): void {
    this.activePointers.delete(pointerId);
  }

  /**
   * Clears all active touch pointers (e.g. on pause, blur, or context loss).
   */
  public clearTouchPointers(): void {
    this.activePointers.clear();
  }

  /**
   * Returns true if at least one active pointer is currently holding `action`.
   */
  public isTouchActionActive(action: TouchControlAction): boolean {
    for (const active of this.activePointers.values()) {
      if (active === action) return true;
    }
    return false;
  }

  /**
   * Returns the count of currently active multi-touch pointers.
   */
  public getActivePointerCount(): number {
    return this.activePointers.size;
  }

  public setTiltEnabled(enabled: boolean): void {
    this.tiltEnabled = enabled;
    if (!enabled) {
      this.latestTiltDeg = 0;
    }
  }

  public isTiltEnabled(): boolean {
    return this.tiltEnabled;
  }

  public updateTiltAngleDeg(angleDeg: number): void {
    if (Number.isFinite(angleDeg)) {
      this.latestTiltDeg = angleDeg;
    }
  }

  public handleKeyDown(
    code: string,
    isPaused: boolean,
    flyoverActive: boolean,
    callbacks: InputActionCallbacks
  ): boolean {
    if (code === 'Escape' || code === 'KeyP') {
      callbacks.onPauseToggle?.();
      return true;
    }
    if (code === 'F3' || code === 'Backquote') {
      callbacks.onToggleTelemetry?.();
      return true;
    }
    if (code === 'KeyC') {
      callbacks.onCycleCamera?.();
      return true;
    }
    if (code === 'KeyL') {
      callbacks.onToggleRacingLine?.();
      return true;
    }
    if (code === 'Backspace' && !isPaused) {
      callbacks.onCheckpointRespawn?.();
      return true;
    }
    if (code === 'KeyR' && !isPaused) {
      callbacks.onInstantRestart?.();
      return true;
    }
    if (code === 'Enter' && !isPaused) {
      if (flyoverActive) {
        callbacks.onSkipFlyover?.();
      } else {
        callbacks.onSkipIntroOrRestart?.();
      }
      return true;
    }
    if (code === 'Space' && flyoverActive && !isPaused) {
      callbacks.onSkipFlyover?.();
      return true;
    }
    this.keys.add(code);
    return false;
  }

  public handleKeyUp(code: string): void {
    this.keys.delete(code);
  }

  public clearKeys(): void {
    this.keys.clear();
  }

  /**
   * Polls connected Gamepads and fires edge-triggered callbacks for:
   * - `B / Circle` (`buttons[1]`) -> Instant Restart
   * - `Y / Triangle` (`buttons[3]`) -> Cycle Camera
   * - `Start / Options` (`buttons[9]`) -> Toggle Pause
   */
  public pollGamepadActions(
    isPaused: boolean,
    callbacks: InputActionCallbacks,
    gamepadOverride?: Gamepad | null
  ): GamepadEdgeEvents {
    const pad =
      gamepadOverride !== undefined ? gamepadOverride : this.getPrimaryGamepad();
    if (!pad) {
      this.prevGamepadRestartPressed = false;
      this.prevGamepadCameraPressed = false;
      this.prevGamepadPausePressed = false;
      return {
        restartPressed: false,
        cameraPressed: false,
        pausePressed: false,
      };
    }

    const bPressed = Boolean(pad.buttons[1]?.pressed);
    const yPressed = Boolean(pad.buttons[3]?.pressed);
    const startPressed = Boolean(pad.buttons[9]?.pressed);

    const restartEdge = bPressed && !this.prevGamepadRestartPressed;
    const cameraEdge = yPressed && !this.prevGamepadCameraPressed;
    const pauseEdge = startPressed && !this.prevGamepadPausePressed;

    this.prevGamepadRestartPressed = bPressed;
    this.prevGamepadCameraPressed = yPressed;
    this.prevGamepadPausePressed = startPressed;

    if (pauseEdge) {
      callbacks.onPauseToggle?.();
    }
    if (cameraEdge && !isPaused) {
      callbacks.onCycleCamera?.();
    }
    if (restartEdge && !isPaused) {
      callbacks.onInstantRestart?.();
    }

    return {
      restartPressed: restartEdge,
      cameraPressed: cameraEdge,
      pausePressed: pauseEdge,
    };
  }

  private getPrimaryGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    try {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        if (pads[i]) return pads[i];
      }
    } catch {
      // Ignore security/permission errors in restricted iframes
    }
    return null;
  }

  /**
   * Reads combined Keyboard + Multi-Touch (`pointerId`-tracked) + Tilt + Gamepad state
   * into a reusable `VehicleControlInput` struct with zero heap allocations.
   */
  public readControlInput(gamepadOverride?: Gamepad | null): VehicleControlInput {
    const touchLeft = this.isTouchActionActive('left');
    const touchRight = this.isTouchActionActive('right');
    const touchThrottle = this.isTouchActionActive('throttle');
    const touchBrake = this.isTouchActionActive('brake');
    const touchBoost = this.isTouchActionActive('boost');

    const isTouchInput =
      touchLeft ||
      touchRight ||
      touchThrottle ||
      touchBrake ||
      touchBoost ||
      this.tiltEnabled;

    let throttle =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') || touchThrottle ? 1 : 0;
    let brake =
      this.keys.has('KeyS') || this.keys.has('ArrowDown') || touchBrake ? 1 : 0;
    let steer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft') || touchLeft) {
      steer += 1;
    }
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight') || touchRight) {
      steer -= 1;
    }

    if (this.tiltEnabled && steer === 0) {
      steer = computeTiltSteerNormalized(this.latestTiltDeg);
    }

    const handbrake = this.keys.has('Space');
    let boost =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      touchBoost;

    const pad =
      gamepadOverride !== undefined ? gamepadOverride : this.getPrimaryGamepad();
    if (pad) {
      const stickX = pad.axes[0] ?? 0;
      const deadzonedStick = applyGamepadDeadzone(stickX, GAMEPAD_STICK_DEADZONE);
      if (deadzonedStick !== 0) {
        steer = Math.max(-1, Math.min(1, -deadzonedStick));
      }
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > GAMEPAD_TRIGGER_DEADZONE) {
        throttle = Math.max(throttle, Math.min(1, rt));
      }
      if (lt > GAMEPAD_TRIGGER_DEADZONE) {
        brake = Math.max(brake, Math.min(1, lt));
      }
      if (pad.buttons[0]?.pressed) {
        boost = true;
      }
    }

    this.currentInput.throttle = throttle;
    this.currentInput.brake = brake;
    this.currentInput.steer = steer;
    this.currentInput.handbrake = handbrake;
    this.currentInput.boost = boost;
    this.currentInput.isTouchInput = isTouchInput;
    return this.currentInput;
  }
}
