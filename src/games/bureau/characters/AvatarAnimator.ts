import type { ArticulatedDetectiveJoints } from './DetectiveAvatar.ts';

export interface AvatarAnimationInput {
  readonly dtSec: number;
  readonly horizontalSpeedMps: number;
  readonly crouching?: boolean;
  readonly sprinting?: boolean;
  /**
   * Relative horizontal look offset in radians (clamped to ±75°)
   * so head & upper spine turn toward where the player is looking.
   */
  readonly lookYawOffsetRad?: number;
  /**
   * Vertical camera pitch in radians (negative = looking down, positive = looking up).
   */
  readonly lookPitchRad?: number;
  /**
   * When true, raises the right arm & forearm into a stabilized flashlight/camera aim pose.
   */
  readonly aimingTool?: boolean;
  /**
   * Normalized [0, 1] live microphone / WebRTC `AnalyserNode` voice energy.
   */
  readonly voiceVolume01?: number;
  readonly reducedMotion?: boolean;
  readonly onFootstep?: (foot: 'left' | 'right', speedMps: number) => void;
}

export interface AvatarAnimatorSnapshot {
  readonly idleTimeSec: number;
  readonly stridePhaseRad: number;
  readonly blinkProgress01: number;
  readonly timeUntilNextBlinkSec: number;
  readonly jawOpenRad: number;
  readonly footstepCount: number;
}

/**
 * Procedural Animation Controller (`AvatarAnimator.ts`) for Bureau 13 Stylized Detectives.
 * Zero per-frame heap allocations. Drives:
 * 1. Soft idle breathing + subtle weight shift.
 * 2. Randomized natural eye blink (`3–6s` interval, `140ms` smooth close/open).
 * 3. Velocity-driven walk/sprint/crouch stride cycle with opposite arm/leg swing,
 *    hip/torso counter-rotation, and synced footstep audio triggers.
 * 4. Live head & upper-spine look-at tracking driven by camera pitch/yaw.
 * 5. Right-arm aim pose when holding the flashlight or 35mm SLR camera.
 * 6. Live voice-chat speaking animation (jaw articulation & subtle head nod from `AnalyserNode` volume).
 */
export class AvatarAnimator {
  private readonly joints: ArticulatedDetectiveJoints;
  private rngState = 0x2468ace1;

  private idleTimeSec = 0;
  private stridePhaseRad = 0;
  private prevStrideSin = 0;
  private footstepCount = 0;

  // Randomized blink timer (strictly 3.0s to 6.0s)
  private timeUntilNextBlinkSec: number;
  private blinkTimerSec = -1; // >= 0 while blinking
  private readonly blinkDurationSec = 0.14;
  private blinkProgress01 = 0;

  // Smoothed state accumulators
  private smoothSpeedMps = 0;
  private smoothCrouch01 = 0;
  private smoothAim01 = 1;
  private smoothLookYaw = 0;
  private smoothLookPitch = 0;
  private smoothVoice01 = 0;
  private voiceSyllablePhase = 0;
  private jawOpenRad = 0;

  constructor(joints: ArticulatedDetectiveJoints, seed = 0x2468ace1) {
    this.joints = joints;
    this.rngState = seed | 0 || 0x2468ace1;
    this.timeUntilNextBlinkSec = this.sampleBlinkIntervalSec();
  }

  private nextRand01(): number {
    this.rngState = (Math.imul(1664525, this.rngState) + 1013904223) | 0;
    return (this.rngState >>> 0) / 4294967296;
  }

  private sampleBlinkIntervalSec(): number {
    return 3.0 + this.nextRand01() * 3.0; // Strictly [3.0, 6.0] seconds
  }

  public getSnapshot(): AvatarAnimatorSnapshot {
    return {
      idleTimeSec: this.idleTimeSec,
      stridePhaseRad: this.stridePhaseRad,
      blinkProgress01: this.blinkProgress01,
      timeUntilNextBlinkSec: this.timeUntilNextBlinkSec,
      jawOpenRad: this.jawOpenRad,
      footstepCount: this.footstepCount,
    };
  }

  /**
   * Forces an immediate blink cycle (useful for customizer preview or unit tests).
   */
  public triggerBlink(): void {
    this.blinkTimerSec = 0;
  }

  public update(input: AvatarAnimationInput): void {
    const dt = Math.max(0, Math.min(0.1, input.dtSec));
    const reduced = Boolean(input.reducedMotion);

    this.idleTimeSec += dt;

    // 1. Smoothly blend movement, crouch, aim, look-at, and voice energy
    const blendFast = 1 - Math.exp(-14 * dt);
    const blendMed = 1 - Math.exp(-10 * dt);

    this.smoothSpeedMps +=
      (input.horizontalSpeedMps - this.smoothSpeedMps) * blendFast;
    const targetCrouch = input.crouching ? 1 : 0;
    this.smoothCrouch01 += (targetCrouch - this.smoothCrouch01) * blendMed;

    const targetAim = input.aimingTool !== false ? 1 : 0;
    this.smoothAim01 += (targetAim - this.smoothAim01) * blendFast;

    const clampedYaw = Math.max(
      -1.3,
      Math.min(1.3, input.lookYawOffsetRad ?? 0)
    );
    const clampedPitch = Math.max(
      -0.95,
      Math.min(0.95, input.lookPitchRad ?? 0)
    );
    this.smoothLookYaw += (clampedYaw - this.smoothLookYaw) * blendFast;
    this.smoothLookPitch += (clampedPitch - this.smoothLookPitch) * blendFast;

    const rawVoice = Math.max(0, Math.min(1, input.voiceVolume01 ?? 0));
    this.smoothVoice01 += (rawVoice - this.smoothVoice01) * blendFast;

    // 2. Natural Randomized Eye Blink (3–6s timer)
    if (this.blinkTimerSec >= 0) {
      this.blinkTimerSec += dt;
      if (this.blinkTimerSec >= this.blinkDurationSec) {
        this.blinkTimerSec = -1;
        this.blinkProgress01 = 0;
        this.timeUntilNextBlinkSec = this.sampleBlinkIntervalSec();
      } else {
        const norm = this.blinkTimerSec / this.blinkDurationSec;
        this.blinkProgress01 = Math.sin(norm * Math.PI);
      }
    } else {
      this.timeUntilNextBlinkSec -= dt;
      if (this.timeUntilNextBlinkSec <= 0) {
        this.blinkTimerSec = 0;
        this.blinkProgress01 = 0;
      }
    }

    // Apply eyelid rotation (-1.25 rad open -> -0.08 rad closed)
    const eyelidRotX = -1.25 + this.blinkProgress01 * 1.17;
    this.joints.leftEyelidMesh.rotation.x = eyelidRotX;
    this.joints.rightEyelidMesh.rotation.x = eyelidRotX;

    // 3. Soft Idle Breathing & Weight Shift + Crouch Pelvis Drop
    const breathAmp = reduced ? 0.002 : 0.011;
    const breathWave = Math.sin(this.idleTimeSec * 2.1);
    const weightShiftWave = reduced ? 0 : Math.sin(this.idleTimeSec * 0.95);

    // Velocity-normalized stride amplitude [0, 1]
    const walkNorm = Math.min(1, this.smoothSpeedMps / 3.4);
    const sprintBoost = input.sprinting
      ? Math.min(1.35, this.smoothSpeedMps / 3.8)
      : 1.0;
    const strideAmplitude = walkNorm * sprintBoost;

    if (this.smoothSpeedMps > 0.15) {
      const cadenceHz = input.crouching ? 1.55 : input.sprinting ? 2.65 : 1.95;
      this.stridePhaseRad =
        (this.stridePhaseRad + dt * cadenceHz * Math.PI * 2) % (Math.PI * 2);

      const currSin = Math.sin(this.stridePhaseRad);
      // Detect zero-crossing for left & right footstep audio triggers
      if (this.prevStrideSin <= 0 && currSin > 0) {
        this.footstepCount += 1;
        input.onFootstep?.('left', this.smoothSpeedMps);
      } else if (this.prevStrideSin >= 0 && currSin < 0) {
        this.footstepCount += 1;
        input.onFootstep?.('right', this.smoothSpeedMps);
      }
      this.prevStrideSin = currSin;
    } else {
      this.prevStrideSin = 0;
    }

    const strideSin = Math.sin(this.stridePhaseRad);
    const strideCos = Math.cos(this.stridePhaseRad);

    // Pelvis height & subtle vertical stride bounce + crouch drop
    const crouchDropM = this.smoothCrouch01 * 0.24;
    const strideBounceM = reduced
      ? 0
      : Math.abs(strideCos) * 0.026 * walkNorm;
    this.joints.pelvisPivot.position.set(
      weightShiftWave * 0.012 * (1 - walkNorm),
      0.86 - crouchDropM + strideBounceM,
      0
    );

    // Subtle hip counter-rotation during stride
    this.joints.pelvisPivot.rotation.set(
      this.smoothCrouch01 * 0.14,
      -strideSin * 0.11 * walkNorm,
      weightShiftWave * 0.018 * (1 - walkNorm)
    );

    // 4. Spine & Head Look-At Tracking + Breathing + Voice Nod
    if (this.smoothVoice01 > 0.03) {
      this.voiceSyllablePhase =
        (this.voiceSyllablePhase + dt * 13.5) % (Math.PI * 2);
    }
    const voiceModulation =
      this.smoothVoice01 * (0.55 + 0.45 * Math.sin(this.voiceSyllablePhase));
    this.jawOpenRad = voiceModulation * 0.34;
    this.joints.jawPivot.rotation.x = this.jawOpenRad;

    const voiceHeadNod = reduced
      ? 0
      : this.smoothVoice01 * Math.sin(this.voiceSyllablePhase * 0.5) * 0.055;

    // Distribute look-at across upper spine (30%), neck (25%), and head (45%)
    this.joints.spinePivot.rotation.set(
      breathWave * breathAmp +
        this.smoothCrouch01 * 0.22 -
        this.smoothLookPitch * 0.22,
      this.smoothLookYaw * 0.3 + strideSin * 0.14 * walkNorm,
      0
    );

    this.joints.neckPivot.rotation.set(
      -this.smoothLookPitch * 0.25 + voiceHeadNod * 0.4,
      this.smoothLookYaw * 0.25,
      0
    );

    this.joints.headPivot.rotation.set(
      -this.smoothLookPitch * 0.48 -
        this.smoothCrouch01 * 0.18 +
        voiceHeadNod * 0.6,
      this.smoothLookYaw * 0.45,
      weightShiftWave * -0.015
    );

    // 5. Articulated Leg Stride Cycle + Crouch Knee Flexion
    const legSwingAngle = strideSin * 0.56 * strideAmplitude;
    const crouchThighPitch = -this.smoothCrouch01 * 0.58;
    const crouchKneePitch = this.smoothCrouch01 * 0.92;

    this.joints.leftUpperLegPivot.rotation.set(
      crouchThighPitch + legSwingAngle,
      0,
      0
    );
    this.joints.rightUpperLegPivot.rotation.set(
      crouchThighPitch - legSwingAngle,
      0,
      0
    );

    const leftKneeBend =
      crouchKneePitch + Math.max(0, -strideCos) * 0.62 * strideAmplitude;
    const rightKneeBend =
      crouchKneePitch + Math.max(0, strideCos) * 0.62 * strideAmplitude;

    this.joints.leftLowerLegPivot.rotation.set(leftKneeBend, 0, 0);
    this.joints.rightLowerLegPivot.rotation.set(rightKneeBend, 0, 0);

    // 6. Articulated Left Arm Counter-Swing & Right Arm Flashlight/Camera Aim Pose
    const leftArmSwing = -strideSin * 0.42 * strideAmplitude;
    this.joints.leftUpperArmPivot.rotation.set(
      leftArmSwing + breathWave * 0.02,
      0,
      0.08
    );
    this.joints.leftForearmPivot.rotation.set(
      -0.24 - Math.max(0, -leftArmSwing) * 0.35,
      0,
      0
    );

    // Right arm blends smoothly between natural walk swing (aim=0) and stabilized forward tool aim (aim=1)
    const rightWalkUpperX = strideSin * 0.42 * strideAmplitude;
    const rightWalkForearmX = -0.24 - Math.max(0, -rightWalkUpperX) * 0.35;

    const rightAimUpperX = -0.68 - this.smoothLookPitch * 0.55;
    const rightAimUpperY = this.smoothLookYaw * 0.35;
    const rightAimForearmX = -0.82 - this.smoothLookPitch * 0.35;

    const aim = this.smoothAim01;
    this.joints.rightUpperArmPivot.rotation.set(
      rightWalkUpperX * (1 - aim) + rightAimUpperX * aim,
      rightAimUpperY * aim,
      -0.08
    );
    this.joints.rightForearmPivot.rotation.set(
      rightWalkForearmX * (1 - aim) + rightAimForearmX * aim,
      0,
      0
    );
  }
}
