import * as THREE from 'three';
import type { CompiledTrackCircuit } from '../trackData.ts';

export type TrackCameraPreset = 'chase' | 'tcam' | 'hood' | 'victory' | 'orbit';

export const DRIVING_CAMERA_CYCLE: readonly TrackCameraPreset[] = [
  'chase',
  'tcam',
  'hood',
];

export const CAMERA_PRESET_LABELS: Readonly<Record<TrackCameraPreset, string>> = {
  chase: 'Chase Cam',
  tcam: 'Broadcast T-Cam',
  hood: 'Nose / Hood Cam',
  victory: 'Victory Orbit',
  orbit: 'Circuit Overview',
};

export function nextDrivingCameraPreset(
  current: TrackCameraPreset
): TrackCameraPreset {
  const idx = DRIVING_CAMERA_CYCLE.indexOf(current);
  if (idx === -1) return DRIVING_CAMERA_CYCLE[0];
  return DRIVING_CAMERA_CYCLE[(idx + 1) % DRIVING_CAMERA_CYCLE.length];
}

export interface CameraRigUpdateInput {
  readonly preset: TrackCameraPreset;
  readonly carPosition: THREE.Vector3;
  readonly carQuaternion: THREE.Quaternion;
  readonly speedMps: number;
  readonly steerNormalized: number;
  readonly boosting: boolean;
  readonly isOnKerb: boolean;
  readonly airborne: boolean;
  readonly finished: boolean;
  readonly dt: number;
  readonly circuit?: CompiledTrackCircuit;
}

const CHASE_MIN_FOV = 62;
const CHASE_MAX_FOV = 82;
const TOP_SPEED_REF_MPS = 87.5; // 315 km/h

/**
 * Multi-Camera Rig with strictly zero per-frame allocations inside `update()`.
 *
 * Presets:
 * 1. `chase`   - Dynamic Chase Cam with exponential spring damping, steering-yaw anticipation,
 *                62° -> 82° speed FOV, and subtle kerb/landing impulse (disabled under reduced motion).
 * 2. `tcam`    - F1 Broadcast T-Cam mounted directly above the roll hoop looking over Halo & front tires.
 * 3. `hood`    - Nose / Hood Cam for unobstructed high-speed apex visibility.
 * 4. `victory` - Smooth automatic Victory Orbit Cam engaged after crossing the finish line.
 * 5. `orbit`   - Elevated top-down circuit overview (used by verification/spectator tools).
 */
export class CameraRig {
  private reducedMotion = false;
  private currentFov = CHASE_MIN_FOV;
  private initialized = false;
  private activePreset: TrackCameraPreset = 'chase';

  // Damped state scalars (zero allocations)
  private dampedSteerAnticipation = 0;
  private dampedRollRad = 0;
  private impulseY = 0;
  private impulseVelY = 0;
  private kerbPhase = 0;
  private wasAirborne = false;
  private victoryOrbitAngle = 0.65;
  private blendWeight = 1;

  // Pre-allocated scratch vectors (zero GC in update loop)
  private readonly _forward = new THREE.Vector3(0, 0, -1);
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _right = new THREE.Vector3(1, 0, 0);
  private readonly _desiredPos = new THREE.Vector3();
  private readonly _desiredLook = new THREE.Vector3();
  private readonly _currentLook = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _camUp = new THREE.Vector3(0, 1, 0);

  constructor(reducedMotion = false) {
    this.reducedMotion = reducedMotion;
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced) {
      this.impulseY = 0;
      this.impulseVelY = 0;
      this.dampedRollRad = 0;
    }
  }

  public isReducedMotion(): boolean {
    return this.reducedMotion;
  }

  public getCurrentFov(): number {
    return this.currentFov;
  }

  public getActivePreset(): TrackCameraPreset {
    return this.activePreset;
  }

  /**
   * Immediately snaps the camera behind the car (used on reset / teleport / lights-out skip).
   */
  public snapBehindCar(
    camera: THREE.PerspectiveCamera,
    carPosition: THREE.Vector3,
    carQuaternion: THREE.Quaternion
  ): void {
    this._forward.set(0, 0, -1).applyQuaternion(carQuaternion).normalize();
    this._up.set(0, 1, 0).applyQuaternion(carQuaternion).normalize();

    camera.position
      .copy(carPosition)
      .addScaledVector(this._forward, -7.8)
      .addScaledVector(this._up, 2.75);
    this._currentLook
      .copy(carPosition)
      .addScaledVector(this._forward, 14)
      .addScaledVector(this._up, 0.9);
    camera.up.copy(this._worldUp);
    camera.lookAt(this._currentLook);

    this.currentFov = CHASE_MIN_FOV;
    if (Math.abs(camera.fov - CHASE_MIN_FOV) > 0.01) {
      camera.fov = CHASE_MIN_FOV;
      camera.updateProjectionMatrix();
    }

    this.dampedSteerAnticipation = 0;
    this.dampedRollRad = 0;
    this.impulseY = 0;
    this.impulseVelY = 0;
    this.wasAirborne = false;
    this.victoryOrbitAngle = 0.65;
    this.blendWeight = 1;
    this.initialized = true;
  }

  /**
   * Zero-allocation pre-race flyover swoop into the starting grid.
   */
  public updateFlyover(
    camera: THREE.PerspectiveCamera,
    carPosition: THREE.Vector3,
    carQuaternion: THREE.Quaternion,
    progress01: number
  ): void {
    const uFly = progress01 < 0 ? 0 : progress01 > 1 ? 1 : progress01;
    const inv = 1 - uFly;
    const ease = 1 - inv * inv * inv;

    this._forward.set(0, 0, -1).applyQuaternion(carQuaternion).normalize();
    this._right.set(1, 0, 0).applyQuaternion(carQuaternion).normalize();

    const angle = (1 - ease) * 1.15;
    const radius = 48 + (9.2 - 48) * ease;
    const height = 28 + (3.4 - 28) * ease;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    this._desiredPos.set(
      carPosition.x - this._forward.x * cosA * radius + this._right.x * sinA * radius,
      carPosition.y + height,
      carPosition.z - this._forward.z * cosA * radius + this._right.z * sinA * radius
    );
    this._currentLook
      .copy(carPosition)
      .addScaledVector(this._forward, 6);

    camera.position.copy(this._desiredPos);
    camera.up.copy(this._worldUp);
    camera.lookAt(this._currentLook);

    if (Math.abs(this.currentFov - CHASE_MIN_FOV) > 0.05) {
      this.currentFov = CHASE_MIN_FOV;
      camera.fov = CHASE_MIN_FOV;
      camera.updateProjectionMatrix();
    }
    this.initialized = true;
  }

  /**
   * Advances the active camera mode for one render frame with ZERO heap allocations.
   */
  public update(
    camera: THREE.PerspectiveCamera,
    input: CameraRigUpdateInput
  ): void {
    const dt = input.dt > 0.05 ? 0.05 : input.dt > 0 ? input.dt : 1 / 60;
    const effectivePreset: TrackCameraPreset =
      input.finished && input.preset !== 'orbit' ? 'victory' : input.preset;

    if (effectivePreset !== this.activePreset) {
      this.activePreset = effectivePreset;
      // Smooth blend when transitioning into victory orbit or chase; instant crispness into cockpit views
      this.blendWeight =
        effectivePreset === 'tcam' || effectivePreset === 'hood' || effectivePreset === 'orbit'
          ? 1
          : 0.12;
      if (effectivePreset === 'victory') {
        this.victoryOrbitAngle = 0.72;
      }
    }

    this._forward.set(0, 0, -1).applyQuaternion(input.carQuaternion).normalize();
    this._up.set(0, 1, 0).applyQuaternion(input.carQuaternion).normalize();
    this._right.set(1, 0, 0).applyQuaternion(input.carQuaternion).normalize();

    const absSpeed = Math.abs(input.speedMps);
    const speedNorm =
      absSpeed >= TOP_SPEED_REF_MPS ? 1 : absSpeed / TOP_SPEED_REF_MPS;
    const speedNormSq = speedNorm * speedNorm;

    // Kerb rumble & landing shock impulse (disabled under prefers-reduced-motion)
    if (!this.reducedMotion) {
      if (this.wasAirborne && !input.airborne) {
        this.impulseVelY -= Math.min(2.8, 0.9 + speedNorm * 1.9);
      }
      if (input.isOnKerb && !input.airborne && absSpeed > 12) {
        this.kerbPhase += dt * (28 + speedNorm * 24);
        this.impulseVelY += Math.sin(this.kerbPhase) * (0.28 + speedNorm * 0.45);
      }
      // Second-order damped spring for vertical camera impulse
      const springForce = -110 * this.impulseY - 16 * this.impulseVelY;
      this.impulseVelY += springForce * dt;
      this.impulseY += this.impulseVelY * dt;
      if (this.impulseY > 0.14) this.impulseY = 0.14;
      else if (this.impulseY < -0.16) this.impulseY = -0.16;
    } else {
      this.impulseY = 0;
      this.impulseVelY = 0;
    }
    this.wasAirborne = input.airborne;

    let targetFov = CHASE_MIN_FOV;

    if (effectivePreset === 'tcam') {
      // F1 Broadcast T-Cam mounted directly above the roll hoop/airbox looking over Halo & front slicks
      const kerbBump = this.reducedMotion ? 0 : this.impulseY * 0.25;
      this._desiredPos
        .copy(input.carPosition)
        .addScaledVector(this._up, 1.24 + kerbBump)
        .addScaledVector(this._forward, -0.18);
      this._desiredLook
        .copy(input.carPosition)
        .addScaledVector(this._forward, 36)
        .addScaledVector(this._up, 0.62);

      camera.position.copy(this._desiredPos);
      this._currentLook.copy(this._desiredLook);
      camera.up.copy(this._up);
      camera.lookAt(this._currentLook);

      targetFov = 68 + speedNorm * 10 + (input.boosting ? 2 : 0);
    } else if (effectivePreset === 'hood') {
      // Nose / Hood Cam: unobstructed low-slung apex visibility over front wing & nose cone
      const kerbBump = this.reducedMotion ? 0 : this.impulseY * 0.18;
      this._desiredPos
        .copy(input.carPosition)
        .addScaledVector(this._up, 0.78 + kerbBump)
        .addScaledVector(this._forward, 1.08);
      this._desiredLook
        .copy(input.carPosition)
        .addScaledVector(this._forward, 46)
        .addScaledVector(this._up, 0.56);

      camera.position.copy(this._desiredPos);
      this._currentLook.copy(this._desiredLook);
      camera.up.copy(this._up);
      camera.lookAt(this._currentLook);

      targetFov = 70 + speedNorm * 11 + (input.boosting ? 2 : 0);
    } else if (effectivePreset === 'victory') {
      // Smooth automatic Victory Orbit Cam around the hero car
      const orbitRate = this.reducedMotion ? 0.12 : 0.42;
      this.victoryOrbitAngle += dt * orbitRate;
      const radius = 7.6;
      const height = 2.55 + (this.reducedMotion ? 0 : Math.sin(this.victoryOrbitAngle * 1.4) * 0.28);
      const cosA = Math.cos(this.victoryOrbitAngle);
      const sinA = Math.sin(this.victoryOrbitAngle);

      this._desiredPos.set(
        input.carPosition.x + (this._forward.x * cosA + this._right.x * sinA) * radius,
        input.carPosition.y + height,
        input.carPosition.z + (this._forward.z * cosA + this._right.z * sinA) * radius
      );
      this._desiredLook
        .copy(input.carPosition)
        .addScaledVector(this._up, 0.65);

      const posK = 1 - Math.exp(-3.8 * dt);
      const lookK = 1 - Math.exp(-5.5 * dt);
      if (!this.initialized) {
        camera.position.copy(this._desiredPos);
        this._currentLook.copy(this._desiredLook);
      } else {
        camera.position.lerp(this._desiredPos, posK);
        this._currentLook.lerp(this._desiredLook, lookK);
      }
      camera.up.copy(this._worldUp);
      camera.lookAt(this._currentLook);
      targetFov = 52;
    } else if (effectivePreset === 'orbit' && input.circuit) {
      // High top-down circuit overview
      const b = input.circuit.bounds;
      const cx = (b.minX + b.maxX) * 0.5;
      const cz = (b.minZ + b.maxZ) * 0.5;
      const maxSpan = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
      const topHeight = Math.max(260, maxSpan * 0.92);

      camera.position.set(cx, topHeight, cz + maxSpan * 0.22);
      this._currentLook.set(cx, input.circuit.elevationMinMeters, cz);
      camera.up.copy(this._worldUp);
      camera.lookAt(this._currentLook);
      targetFov = 54;
    } else {
      // Dynamic Chase Cam (Default):
      // Frame-rate-independent exponential spring damping, slight steering-yaw anticipation,
      // dynamic 62° -> 82° FOV with speed, and subtle kerb/landing impulse.
      const steerTarget =
        this.reducedMotion ? 0 : input.steerNormalized * (0.25 + speedNorm * 0.75);
      const steerK = 1 - Math.exp(-6.5 * dt);
      this.dampedSteerAnticipation +=
        (steerTarget - this.dampedSteerAnticipation) * steerK;

      const chaseDist = 7.3 + speedNorm * 1.45 + (input.boosting ? 0.55 : 0);
      const chaseHeight = 2.55 + speedNorm * 0.35 + this.impulseY;
      // Lateral swing gives natural steering-yaw anticipation into corners
      const lateralSwing = -this.dampedSteerAnticipation * 1.25;

      this._desiredPos
        .copy(input.carPosition)
        .addScaledVector(this._forward, -chaseDist)
        .addScaledVector(this._up, chaseHeight)
        .addScaledVector(this._right, lateralSwing);

      const lookAheadDist = 13.5 + speedNorm * 5.0;
      const lookLateralLead = -this.dampedSteerAnticipation * 2.1;
      this._desiredLook
        .copy(input.carPosition)
        .addScaledVector(this._forward, lookAheadDist)
        .addScaledVector(this._up, 0.88 + this.impulseY * 0.35)
        .addScaledVector(this._right, lookLateralLead);

      const posK = 1 - Math.exp(-10.5 * dt);
      const lookK = 1 - Math.exp(-14.0 * dt);
      if (!this.initialized) {
        camera.position.copy(this._desiredPos);
        this._currentLook.copy(this._desiredLook);
      } else {
        this.blendWeight += (1 - this.blendWeight) * (1 - Math.exp(-8 * dt));
        camera.position.lerp(this._desiredPos, posK * this.blendWeight);
        this._currentLook.lerp(this._desiredLook, lookK);
      }

      // Subtle horizon roll anticipation on fast corners (disabled under reduced motion)
      const targetRoll = this.reducedMotion ? 0 : -this.dampedSteerAnticipation * 0.032;
      this.dampedRollRad += (targetRoll - this.dampedRollRad) * (1 - Math.exp(-7 * dt));
      this._camUp
        .copy(this._worldUp)
        .addScaledVector(this._right, Math.sin(this.dampedRollRad))
        .normalize();
      camera.up.copy(this._camUp);
      camera.lookAt(this._currentLook);

      // Dynamic FOV: 62° at standstill -> 82° at 315 km/h (with subtle boost punch clamped <= 82°)
      const rawFov =
        CHASE_MIN_FOV +
        (CHASE_MAX_FOV - CHASE_MIN_FOV) * (0.35 * speedNorm + 0.65 * speedNormSq) +
        (input.boosting ? 2.5 : 0);
      targetFov =
        this.reducedMotion
          ? CHASE_MIN_FOV + Math.min(6, speedNorm * 6)
          : rawFov > CHASE_MAX_FOV
            ? CHASE_MAX_FOV
            : rawFov;
    }

    const fovK = 1 - Math.exp(-7.5 * dt);
    const nextFov = this.currentFov + (targetFov - this.currentFov) * fovK;
    if (Math.abs(nextFov - this.currentFov) > 0.04) {
      this.currentFov = nextFov;
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
    this.initialized = true;
  }
}
