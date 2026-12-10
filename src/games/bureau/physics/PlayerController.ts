import * as THREE from 'three';
import { interpolateVec3InPlace } from '../engine/LoopController.ts';
import {
  BureauPhysicsWorld,
  CHARACTER_CONTROLLER_CONFIG,
} from './PhysicsWorld.ts';

export const BUREAU_MOVE_SPEEDS = {
  walkMps: 3.4,
  sprintMps: 5.2,
  crouchMps: 1.8,
  accelerationRate: 18.0,
  decelerationRate: 22.0,
  gravityMps2: 18.0,
  maxPitchRad: (82 * Math.PI) / 180,
} as const;

export type BureauCameraViewMode = 'first_person' | 'third_person';

export interface PlayerInputState {
  moveX: number; // -1 (left) to +1 (right)
  moveZ: number; // -1 (forward) to +1 (backward)
  sprint: boolean;
  crouch: boolean;
  lookDeltaYawRad: number;
  lookDeltaPitchRad: number;
}

export interface PlayerControllerTelemetry {
  readonly position: readonly [number, number, number];
  readonly eyeHeightM: number;
  readonly speedMps: number;
  readonly crouching: boolean;
  readonly sprinting: boolean;
  readonly grounded: boolean;
  readonly viewMode: BureauCameraViewMode;
  readonly yawRad: number;
  readonly pitchRad: number;
}

/**
 * Glitch-Free First-Person & Over-The-Shoulder Third-Person Character Controller.
 * Zero per-frame allocations; supports keyboard/mouse Pointer Lock + dual-zone mobile touch.
 */
export class BureauPlayerController {
  private readonly physics: BureauPhysicsWorld;
  private viewMode: BureauCameraViewMode = 'first_person';
  private reducedMotion = false;

  private yawRad = 0;
  private pitchRad = 0;

  private prevBodyPos: [number, number, number] = [0, 0.9, 3.2];
  private currBodyPos: [number, number, number] = [0, 0.9, 3.2];
  private interpBodyPos: [number, number, number] = [0, 0.9, 3.2];
  private lastDisplacement: [number, number, number] = [0, 0, 0];
  private desiredDeltaScratch: [number, number, number] = [0, 0, 0];

  private velX = 0;
  private velY = 0;
  private velZ = 0;
  private grounded = true;
  private crouching = false;
  private sprinting = false;

  private prevEyeOffsetM: number = CHARACTER_CONTROLLER_CONFIG.standingEyeHeight;
  private currEyeOffsetM: number = CHARACTER_CONTROLLER_CONFIG.standingEyeHeight;

  private headBobPhaseRad = 0;
  private flashlightYawSway = 0;
  private flashlightPitchSway = 0;

  // Pre-allocated scratch vectors/quaternions for camera & spring-arm math
  private readonly rayOriginScratch: [number, number, number] = [0, 0, 0];
  private readonly rayDirScratch: [number, number, number] = [0, 0, 1];
  private readonly eulerScratch = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly baseCamPosScratch = new THREE.Vector3();
  private readonly baseCamQuatScratch = new THREE.Quaternion();
  private readonly focusPosScratch = new THREE.Vector3();
  private readonly focusLookAtScratch = new THREE.Vector3();
  private readonly focusQuatScratch = new THREE.Quaternion();
  private readonly focusMatScratch = new THREE.Matrix4();
  private readonly upVecScratch = new THREE.Vector3(0, 1, 0);

  private instrumentFocusActive = false;
  private instrumentFocusBlend01 = 0;

  constructor(physics: BureauPhysicsWorld, reducedMotion = false) {
    this.physics = physics;
    this.reducedMotion = reducedMotion;
    this.physics.getPlayerPosition(this.currBodyPos);
    this.prevBodyPos[0] = this.currBodyPos[0];
    this.prevBodyPos[1] = this.currBodyPos[1];
    this.prevBodyPos[2] = this.currBodyPos[2];
    this.interpBodyPos[0] = this.currBodyPos[0];
    this.interpBodyPos[1] = this.currBodyPos[1];
    this.interpBodyPos[2] = this.currBodyPos[2];
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  /**
   * Sets an optional world-space camera focus target for desk/wall forensic instruments
   * so entering and exiting an instrument smoothly eases (`120–240ms`, instant if `reducedMotion`).
   */
  public setInstrumentFocusTarget(
    target: {
      readonly position: readonly [number, number, number];
      readonly lookAt: readonly [number, number, number];
    } | null
  ): void {
    if (!target) {
      this.instrumentFocusActive = false;
      if (this.reducedMotion) {
        this.instrumentFocusBlend01 = 0;
      }
      return;
    }
    this.instrumentFocusActive = true;
    this.focusPosScratch.set(
      target.position[0],
      target.position[1],
      target.position[2]
    );
    this.focusLookAtScratch.set(
      target.lookAt[0],
      target.lookAt[1],
      target.lookAt[2]
    );
    this.focusMatScratch.lookAt(
      this.focusPosScratch,
      this.focusLookAtScratch,
      this.upVecScratch
    );
    this.focusQuatScratch.setFromRotationMatrix(this.focusMatScratch);
    if (this.reducedMotion) {
      this.instrumentFocusBlend01 = 1;
    }
  }

  public getInstrumentFocusBlend01(): number {
    return this.instrumentFocusBlend01;
  }

  public getViewMode(): BureauCameraViewMode {
    return this.viewMode;
  }

  public toggleViewMode(): BureauCameraViewMode {
    this.viewMode =
      this.viewMode === 'first_person' ? 'third_person' : 'first_person';
    return this.viewMode;
  }

  public setViewMode(mode: BureauCameraViewMode): void {
    this.viewMode = mode;
  }

  public setCrouching(crouch: boolean): void {
    this.crouching = crouch;
  }

  public toggleCrouch(): boolean {
    this.crouching = !this.crouching;
    return this.crouching;
  }

  public isCrouching(): boolean {
    return this.crouching;
  }

  public setOrientation(yawRad: number, pitchRad: number): void {
    this.yawRad = yawRad;
    this.pitchRad = Math.max(
      -BUREAU_MOVE_SPEEDS.maxPitchRad,
      Math.min(BUREAU_MOVE_SPEEDS.maxPitchRad, pitchRad)
    );
  }

  public applyLookDelta(deltaYawRad: number, deltaPitchRad: number): void {
    this.yawRad -= deltaYawRad;
    this.pitchRad = Math.max(
      -BUREAU_MOVE_SPEEDS.maxPitchRad,
      Math.min(BUREAU_MOVE_SPEEDS.maxPitchRad, this.pitchRad - deltaPitchRad)
    );
    this.flashlightYawSway = Math.max(
      -0.09,
      Math.min(0.09, this.flashlightYawSway + deltaYawRad * 0.45)
    );
    this.flashlightPitchSway = Math.max(
      -0.07,
      Math.min(0.07, this.flashlightPitchSway + deltaPitchRad * 0.45)
    );
  }

  public resetAt(
    position: readonly [number, number, number],
    yawRad = 0,
    pitchRad = 0
  ): void {
    this.physics.setPlayerPosition(position);
    this.prevBodyPos[0] = position[0];
    this.prevBodyPos[1] = position[1];
    this.prevBodyPos[2] = position[2];
    this.currBodyPos[0] = position[0];
    this.currBodyPos[1] = position[1];
    this.currBodyPos[2] = position[2];
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.instrumentFocusActive = false;
    this.instrumentFocusBlend01 = 0;
    this.setOrientation(yawRad, pitchRad);
  }

  /**
   * Executes one deterministic 60 Hz physics step (`fixedDt = 1 / 60`).
   */
  public stepFixed(fixedDt: number, input: Readonly<PlayerInputState>): void {
    if (input.lookDeltaYawRad !== 0 || input.lookDeltaPitchRad !== 0) {
      this.applyLookDelta(input.lookDeltaYawRad, input.lookDeltaPitchRad);
    }

    // Smooth ~160ms exponential camera easing into/out of instruments
    const targetFocusBlend = this.instrumentFocusActive ? 1 : 0;
    if (this.reducedMotion) {
      this.instrumentFocusBlend01 = targetFocusBlend;
    } else {
      const focusRate = 1 - Math.exp(-14 * fixedDt);
      this.instrumentFocusBlend01 +=
        (targetFocusBlend - this.instrumentFocusBlend01) * focusRate;
      if (Math.abs(targetFocusBlend - this.instrumentFocusBlend01) < 0.002) {
        this.instrumentFocusBlend01 = targetFocusBlend;
      }
    }

    this.prevBodyPos[0] = this.currBodyPos[0];
    this.prevBodyPos[1] = this.currBodyPos[1];
    this.prevBodyPos[2] = this.currBodyPos[2];
    this.prevEyeOffsetM = this.currEyeOffsetM;

    this.crouching = input.crouch;
    this.sprinting = input.sprint && !this.crouching;

    // Smooth crouch eye-height lerp (1.62m standing <-> 1.05m crouched)
    const capsuleBottomOffset =
      CHARACTER_CONTROLLER_CONFIG.capsuleHalfHeight +
      CHARACTER_CONTROLLER_CONFIG.capsuleRadius;
    const targetEyeAboveFeet = this.crouching
      ? CHARACTER_CONTROLLER_CONFIG.crouchingEyeHeight
      : CHARACTER_CONTROLLER_CONFIG.standingEyeHeight;
    const eyeLerp = 1 - Math.exp(-14 * fixedDt);
    this.currEyeOffsetM +=
      (targetEyeAboveFeet - this.currEyeOffsetM) * eyeLerp;

    // Compute world-space movement wish direction from camera yaw
    let ix = input.moveX;
    let iz = input.moveZ;
    const inputLen = Math.hypot(ix, iz);
    if (inputLen > 1) {
      ix /= inputLen;
      iz /= inputLen;
    }

    const sinY = Math.sin(this.yawRad);
    const cosY = Math.cos(this.yawRad);
    // Forward in Three.js camera space is (-sinY, 0, -cosY); right is (cosY, 0, -sinY)
    const wishDirX = ix * cosY + iz * sinY;
    const wishDirZ = -ix * sinY + iz * cosY;

    const targetSpeed =
      inputLen > 0.01
        ? (this.crouching
            ? BUREAU_MOVE_SPEEDS.crouchMps
            : this.sprinting
              ? BUREAU_MOVE_SPEEDS.sprintMps
              : BUREAU_MOVE_SPEEDS.walkMps) * Math.min(1, inputLen)
        : 0;

    const targetVelX = wishDirX * targetSpeed;
    const targetVelZ = wishDirZ * targetSpeed;

    // Crisp exponential acceleration / deceleration curve (zero ice-skating, zero instant robotic stop)
    const rate =
      targetSpeed > 0.05
        ? BUREAU_MOVE_SPEEDS.accelerationRate
        : BUREAU_MOVE_SPEEDS.decelerationRate;
    const blend = 1 - Math.exp(-rate * fixedDt);
    this.velX += (targetVelX - this.velX) * blend;
    this.velZ += (targetVelZ - this.velZ) * blend;

    if (Math.hypot(this.velX, this.velZ) < 0.01 && targetSpeed === 0) {
      this.velX = 0;
      this.velZ = 0;
    }

    // Gravity accumulator
    if (this.grounded && this.velY < 0) {
      this.velY = -1.2; // Gentle downward keep-grounded force for snapToGround
    } else {
      this.velY = Math.max(
        -22,
        this.velY - BUREAU_MOVE_SPEEDS.gravityMps2 * fixedDt
      );
    }

    this.desiredDeltaScratch[0] = this.velX * fixedDt;
    this.desiredDeltaScratch[1] = this.velY * fixedDt;
    this.desiredDeltaScratch[2] = this.velZ * fixedDt;

    const moveRes = this.physics.moveCharacter(
      this.desiredDeltaScratch,
      this.currBodyPos,
      this.lastDisplacement
    );
    this.grounded = moveRes.grounded;

    // Reconcile horizontal velocity when blocked by vertical walls, while preserving full walk speed when climbing slopes
    if (fixedDt > 0 && this.lastDisplacement[1] <= 0.001) {
      this.velX = this.lastDisplacement[0] / fixedDt;
      this.velZ = this.lastDisplacement[2] / fixedDt;
    }

    // Advance sinusoidal walk head-bob and decay flashlight lag-sway
    const horizSpeed = Math.hypot(this.velX, this.velZ);
    if (!this.reducedMotion && this.grounded && horizSpeed > 0.25) {
      const freq = this.sprinting ? 11.5 : this.crouching ? 6.5 : 8.8;
      this.headBobPhaseRad =
        (this.headBobPhaseRad + fixedDt * freq) % (Math.PI * 2);
    } else {
      this.headBobPhaseRad *= Math.exp(-10 * fixedDt);
    }

    const swayDecay = Math.exp(-12 * fixedDt);
    this.flashlightYawSway *= swayDecay;
    this.flashlightPitchSway *= swayDecay;

    void capsuleBottomOffset;
  }

  /**
   * Interpolates camera & character transforms at render fraction `alpha` (`[0, 1)`)
   * and applies either First-Person or anti-clipping Third-Person spring-arm camera.
   */
  public syncCameraAndFlashlight(
    alpha: number,
    camera: THREE.PerspectiveCamera,
    playerAvatarMesh?: THREE.Object3D | null
  ): {
    readonly eyePosition: readonly [number, number, number];
    readonly flashlightYawRad: number;
    readonly flashlightPitchRad: number;
  } {
    interpolateVec3InPlace(
      this.interpBodyPos,
      this.prevBodyPos,
      this.currBodyPos,
      alpha
    );

    const interpEyeAboveFeet =
      this.prevEyeOffsetM +
      (this.currEyeOffsetM - this.prevEyeOffsetM) * Math.max(0, Math.min(1, alpha));

    const capsuleBottomOffset =
      CHARACTER_CONTROLLER_CONFIG.capsuleHalfHeight +
      CHARACTER_CONTROLLER_CONFIG.capsuleRadius;
    const feetY = this.interpBodyPos[1] - capsuleBottomOffset;

    const horizSpeed = Math.hypot(this.velX, this.velZ);
    const bobAmp =
      this.reducedMotion || this.viewMode === 'third_person'
        ? 0
        : Math.min(1, horizSpeed / BUREAU_MOVE_SPEEDS.walkMps) * 0.024;
    const bobOffsetY = Math.sin(this.headBobPhaseRad) * bobAmp;
    const bobOffsetX = Math.cos(this.headBobPhaseRad * 0.5) * bobAmp * 0.45;

    const eyeX =
      this.interpBodyPos[0] + Math.cos(this.yawRad) * bobOffsetX;
    const eyeY = feetY + interpEyeAboveFeet + bobOffsetY;
    const eyeZ =
      this.interpBodyPos[2] - Math.sin(this.yawRad) * bobOffsetX;

    if (playerAvatarMesh) {
      playerAvatarMesh.visible = this.viewMode === 'third_person';
      playerAvatarMesh.position.set(
        this.interpBodyPos[0],
        feetY,
        this.interpBodyPos[2]
      );
      playerAvatarMesh.rotation.set(0, this.yawRad, 0);
      if (!playerAvatarMesh.userData?.usesArticulatedAnimator) {
        const crouchScaleY =
          interpEyeAboveFeet / CHARACTER_CONTROLLER_CONFIG.standingEyeHeight;
        playerAvatarMesh.scale.set(1, crouchScaleY, 1);
      }
    }

    if (this.viewMode === 'first_person') {
      camera.position.set(eyeX, eyeY, eyeZ);
      this.eulerScratch.set(this.pitchRad, this.yawRad, 0, 'YXZ');
      camera.quaternion.setFromEuler(this.eulerScratch);
    } else {
      // Third-Person over-the-shoulder spring arm with Rapier anti-clipping raycast
      const shoulderRightOffset = 0.38;
      const shoulderUpOffset = 0.14;
      const pivotX =
        eyeX + Math.cos(this.yawRad) * shoulderRightOffset;
      const pivotY = eyeY + shoulderUpOffset;
      const pivotZ =
        eyeZ - Math.sin(this.yawRad) * shoulderRightOffset;

      // Backward vector along camera look direction
      const cosP = Math.cos(this.pitchRad);
      const backX = Math.sin(this.yawRad) * cosP;
      const backY = -Math.sin(this.pitchRad);
      const backZ = Math.cos(this.yawRad) * cosP;

      const desiredArmDist = 2.15;
      this.rayOriginScratch[0] = pivotX;
      this.rayOriginScratch[1] = pivotY;
      this.rayOriginScratch[2] = pivotZ;
      this.rayDirScratch[0] = backX;
      this.rayDirScratch[1] = backY;
      this.rayDirScratch[2] = backZ;

      const hitToi = this.physics.castAntiClipRay(
        this.rayOriginScratch,
        this.rayDirScratch,
        desiredArmDist
      );
      const safeDist =
        hitToi !== null
          ? Math.max(0.25, hitToi - 0.16)
          : desiredArmDist;

      camera.position.set(
        pivotX + backX * safeDist,
        pivotY + backY * safeDist,
        pivotZ + backZ * safeDist
      );
      this.eulerScratch.set(this.pitchRad, this.yawRad, 0, 'YXZ');
      camera.quaternion.setFromEuler(this.eulerScratch);
    }

    // Apply smooth cubic-eased instrument focus blend if active or easing out
    if (this.instrumentFocusBlend01 > 0.001) {
      const t = this.instrumentFocusBlend01;
      const smoothT = t * t * (3 - 2 * t);
      this.baseCamPosScratch.copy(camera.position);
      this.baseCamQuatScratch.copy(camera.quaternion);
      camera.position.lerpVectors(
        this.baseCamPosScratch,
        this.focusPosScratch,
        smoothT
      );
      camera.quaternion.slerpQuaternions(
        this.baseCamQuatScratch,
        this.focusQuatScratch,
        smoothT
      );
    }

    const swayFactor = this.reducedMotion ? 0 : 1;
    return {
      eyePosition: [eyeX, eyeY, eyeZ],
      flashlightYawRad: this.yawRad - this.flashlightYawSway * swayFactor,
      flashlightPitchRad: this.pitchRad - this.flashlightPitchSway * swayFactor,
    };
  }

  public getTelemetry(): PlayerControllerTelemetry {
    const capsuleBottomOffset =
      CHARACTER_CONTROLLER_CONFIG.capsuleHalfHeight +
      CHARACTER_CONTROLLER_CONFIG.capsuleRadius;
    return {
      position: [
        this.currBodyPos[0],
        this.currBodyPos[1] - capsuleBottomOffset,
        this.currBodyPos[2],
      ],
      eyeHeightM: this.currEyeOffsetM,
      speedMps: Math.hypot(this.velX, this.velZ),
      crouching: this.crouching,
      sprinting: this.sprinting,
      grounded: this.grounded,
      viewMode: this.viewMode,
      yawRad: this.yawRad,
      pitchRad: this.pitchRad,
    };
  }
}
