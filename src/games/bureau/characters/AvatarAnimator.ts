import type { DetectiveHeldTool } from '../../../shared/protocol.ts';
import type { ArticulatedDetectiveJoints } from './DetectiveAvatar.ts';

export type AvatarGesturePose =
  | 'default'
  | 'studying_board'
  | 'reading_dossier'
  | 'watching_window'
  | 'checking_archive'
  | 'conversing'
  | 'camera_recoil'
  | 'phone_alert'
  | 'urgent_torch';

export interface AvatarAnimationInput {
  readonly dtSec: number;
  readonly horizontalSpeedMps: number;
  readonly crouching?: boolean;
  readonly sprinting?: boolean;
  /**
   * Relative horizontal look offset in radians (clamped to ±75°)
   * so head & upper spine turn toward where the character is looking.
   */
  readonly lookYawOffsetRad?: number;
  /**
   * Vertical look pitch in radians (negative = looking down, positive = looking up).
   */
  readonly lookPitchRad?: number;
  /**
   * When true, raises the right arm & forearm into a stabilized flashlight/camera aim pose.
   */
  readonly aimingTool?: boolean;
  /**
   * Active right-hand forensic tool so hand/wrist posture adapts naturally.
   */
  readonly heldTool?: DetectiveHeldTool;
  /**
   * Contextual investigation or reaction gesture pose for living NPCs & preview studio.
   */
  readonly gesturePose?: AvatarGesturePose;
  /**
   * Normalized [0, 1] attentive head nod pulse when greeting or acknowledging a colleague.
   */
  readonly nodPulse01?: number;
  /**
   * Normalized [0, 1] live microphone / WebRTC `AnalyserNode` or NPC dialogue voice energy.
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
  readonly activeGesturePose: AvatarGesturePose;
}

/**
 * Procedural Animation Controller (`AvatarAnimator.ts`) for Bureau 13 Sculpted Detectives.
 * Zero per-frame heap allocations. Drives:
 * 1. Multi-harmonic idle breathing (chest pitch + collarbone/shoulder rise) + contrapposto weight shift.
 * 2. Randomized natural eye blink (`3–6s` interval, `140ms` smooth close/open) + contextual squint.
 * 3. Velocity-driven walk/sprint/crouch stride cycle with opposite arm/leg swing, dynamic elbow
 *    and wrist follow-through, hip/torso counter-rotation, and synced footstep audio triggers.
 * 4. Live head, neck & upper-spine look-at tracking driven by camera/target pitch & yaw.
 * 5. Contextual hand poses & detective gestures (`studying_board`, `reading_dossier`,
 *    `watching_window`, `checking_archive`, `conversing`, `camera_recoil`, `phone_alert`, `urgent_torch`).
 * 6. Live voice-chat & NPC dialogue speaking animation (jaw articulation & syllable head nod).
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
  private smoothNod01 = 0;
  private smoothSquint01 = 0;
  private voiceSyllablePhase = 0;
  private jawOpenRad = 0;
  private activeGesturePose: AvatarGesturePose = 'default';

  // Smoothed limb rotation targets so gesture transitions never snap abruptly
  private smoothLeftUpperArmX = 0;
  private smoothLeftUpperArmY = 0;
  private smoothLeftUpperArmZ = 0.08;
  private smoothLeftForearmX = -0.24;
  private smoothLeftForearmY = 0;
  private smoothLeftHandX = 0;
  private smoothRightUpperArmX = -0.68;
  private smoothRightUpperArmY = 0;
  private smoothRightUpperArmZ = -0.08;
  private smoothRightForearmX = -0.82;
  private smoothRightForearmY = 0;
  private smoothRightHandX = 0;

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
      activeGesturePose: this.activeGesturePose,
    };
  }

  /**
   * Forces an immediate blink cycle (useful for customizer preview, reactions, or unit tests).
   */
  public triggerBlink(): void {
    this.blinkTimerSec = 0;
  }

  public update(input: AvatarAnimationInput): void {
    const dt = Math.max(0, Math.min(0.1, input.dtSec));
    const reduced = Boolean(input.reducedMotion);
    const gesturePose = input.gesturePose ?? 'default';
    this.activeGesturePose = gesturePose;

    this.idleTimeSec += dt;

    // 1. Smoothly blend movement, crouch, aim, look-at, nod, and voice energy
    const blendFast = 1 - Math.exp(-14 * dt);
    const blendMed = 1 - Math.exp(-9.5 * dt);

    this.smoothSpeedMps +=
      (input.horizontalSpeedMps - this.smoothSpeedMps) * blendFast;
    const targetCrouch = input.crouching ? 1 : 0;
    this.smoothCrouch01 += (targetCrouch - this.smoothCrouch01) * blendMed;

    const targetAim = input.aimingTool !== false ? 1 : 0;
    this.smoothAim01 += (targetAim - this.smoothAim01) * blendFast;

    const clampedYaw = Math.max(
      -1.35,
      Math.min(1.35, input.lookYawOffsetRad ?? 0)
    );
    const clampedPitch = Math.max(
      -0.95,
      Math.min(0.95, input.lookPitchRad ?? 0)
    );
    this.smoothLookYaw += (clampedYaw - this.smoothLookYaw) * blendFast;
    this.smoothLookPitch += (clampedPitch - this.smoothLookPitch) * blendFast;

    const rawVoice = Math.max(0, Math.min(1, input.voiceVolume01 ?? 0));
    this.smoothVoice01 += (rawVoice - this.smoothVoice01) * blendFast;

    const rawNod = Math.max(0, Math.min(1, input.nodPulse01 ?? 0));
    this.smoothNod01 += (rawNod - this.smoothNod01) * blendFast;

    const targetSquint =
      gesturePose === 'camera_recoil'
        ? 0.48
        : gesturePose === 'studying_board' || gesturePose === 'reading_dossier'
          ? 0.16
          : 0;
    this.smoothSquint01 += (targetSquint - this.smoothSquint01) * blendMed;

    // 2. Natural Randomized Eye Blink (3–6s timer) + Contextual Eyelid Squint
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

    const effectiveClosure01 = Math.max(
      this.blinkProgress01,
      this.smoothSquint01
    );
    // Apply eyelid rotation (-1.25 rad open -> -0.08 rad closed)
    const eyelidRotX = -1.25 + effectiveClosure01 * 1.17;
    this.joints.leftEyelidMesh.rotation.x = eyelidRotX;
    this.joints.rightEyelidMesh.rotation.x = eyelidRotX;

    // 3. Soft Idle Breathing (Chest + Shoulder Rise), Contrapposto Weight Shift & Glance
    const breathAmp = reduced ? 0.002 : 0.014;
    const breathWave = Math.sin(this.idleTimeSec * 1.95);
    const weightShiftWave = reduced
      ? 0
      : Math.sin(this.idleTimeSec * 0.82) * 0.75 +
        Math.sin(this.idleTimeSec * 0.37) * 0.25;

    const idleFactor = 1 - Math.min(1, this.smoothSpeedMps * 0.85);
    const idleGlanceYaw = reduced
      ? 0
      : (Math.sin(this.idleTimeSec * 0.48) * 0.048 +
          Math.sin(this.idleTimeSec * 1.15) * 0.018) *
        idleFactor;
    const idleGlancePitch = reduced
      ? 0
      : Math.cos(this.idleTimeSec * 0.62) * 0.022 * idleFactor;

    // Subtle shoulder rise during inhalation
    const shoulderBreathLift = reduced ? 0 : (breathWave * 0.5 + 0.5) * 0.0045;
    this.joints.leftUpperArmPivot.position.y = 0.395 + shoulderBreathLift;
    this.joints.rightUpperArmPivot.position.y = 0.395 + shoulderBreathLift;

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
      // Smoothly damp stride phase toward neutral stance when coming to a stop
      this.stridePhaseRad *= Math.exp(-6 * dt);
    }

    const strideSin = Math.sin(this.stridePhaseRad);
    const strideCos = Math.cos(this.stridePhaseRad);

    // Pelvis height & subtle vertical stride bounce + crouch drop
    const crouchDropM = this.smoothCrouch01 * 0.24;
    const strideBounceM = reduced
      ? 0
      : Math.abs(strideCos) * 0.024 * walkNorm;
    this.joints.pelvisPivot.position.set(
      weightShiftWave * 0.012 * (1 - walkNorm),
      0.86 - crouchDropM + strideBounceM + breathWave * 0.003,
      0
    );

    // Subtle hip counter-rotation during stride & contrapposto tilt when standing
    this.joints.pelvisPivot.rotation.set(
      this.smoothCrouch01 * 0.14 + walkNorm * 0.045,
      -strideSin * 0.12 * walkNorm,
      weightShiftWave * 0.018 * (1 - walkNorm) + strideSin * 0.024 * walkNorm
    );

    // 4. Spine, Neck & Head Look-At Tracking + Breathing + Speaking Jaw + Attentive Nod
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
    const greetingNodPitch =
      Math.sin(this.smoothNod01 * Math.PI) * 0.14;

    // Contextual torso lean for desk reading or camera recoil
    const gestureSpinePitch =
      gesturePose === 'reading_dossier' && walkNorm < 0.2
        ? 0.13
        : gesturePose === 'camera_recoil'
          ? -0.09
          : gesturePose === 'studying_board' && walkNorm < 0.2
            ? -0.04
            : 0;

    // Distribute look-at across upper spine (30%), neck (25%), and head (45%)
    this.joints.spinePivot.rotation.set(
      breathWave * breathAmp +
        this.smoothCrouch01 * 0.22 -
        this.smoothLookPitch * 0.22 +
        walkNorm * 0.038 +
        gestureSpinePitch,
      this.smoothLookYaw * 0.3 + strideSin * 0.15 * walkNorm,
      -strideSin * 0.018 * walkNorm - weightShiftWave * 0.012 * (1 - walkNorm)
    );

    this.joints.neckPivot.rotation.set(
      -this.smoothLookPitch * 0.25 +
        voiceHeadNod * 0.4 +
        greetingNodPitch * 0.35 -
        breathWave * 0.008,
      this.smoothLookYaw * 0.25 + idleGlanceYaw * 0.4,
      0
    );

    this.joints.headPivot.rotation.set(
      -this.smoothLookPitch * 0.48 -
        this.smoothCrouch01 * 0.18 +
        voiceHeadNod * 0.6 +
        greetingNodPitch * 0.65 +
        idleGlancePitch,
      this.smoothLookYaw * 0.45 + idleGlanceYaw,
      weightShiftWave * -0.018
    );

    // 5. Articulated Leg Stride Cycle + Crouch Knee Flexion + Idle Contrapposto Knee Softening
    const legSwingAngle = strideSin * 0.56 * strideAmplitude;
    const crouchThighPitch = -this.smoothCrouch01 * 0.58;
    const crouchKneePitch = this.smoothCrouch01 * 0.92;
    const idleLeftKneeSoft =
      !reduced && walkNorm < 0.1 && this.smoothCrouch01 < 0.1
        ? Math.max(0, weightShiftWave) * 0.06
        : 0;
    const idleRightKneeSoft =
      !reduced && walkNorm < 0.1 && this.smoothCrouch01 < 0.1
        ? Math.max(0, -weightShiftWave) * 0.06
        : 0;

    this.joints.leftUpperLegPivot.rotation.set(
      crouchThighPitch + legSwingAngle - idleLeftKneeSoft * 0.5,
      0,
      0
    );
    this.joints.rightUpperLegPivot.rotation.set(
      crouchThighPitch - legSwingAngle - idleRightKneeSoft * 0.5,
      0,
      0
    );

    const leftKneeBend =
      crouchKneePitch +
      idleLeftKneeSoft +
      Math.max(0, -strideCos) * 0.62 * strideAmplitude;
    const rightKneeBend =
      crouchKneePitch +
      idleRightKneeSoft +
      Math.max(0, strideCos) * 0.62 * strideAmplitude;

    this.joints.leftLowerLegPivot.rotation.set(leftKneeBend, 0, 0);
    this.joints.rightLowerLegPivot.rotation.set(rightKneeBend, 0, 0);

    // 6. Articulated Arms & Contextual Hand/Gesture Poses
    const leftWalkSwing = -strideSin * 0.44 * strideAmplitude;
    const rightWalkSwing = strideSin * 0.44 * strideAmplitude;

    // Default left arm target (natural counter-swing + soft elbow bend)
    let targetLeftUpperX = leftWalkSwing + breathWave * 0.02;
    let targetLeftUpperY = 0;
    let targetLeftUpperZ = 0.08;
    let targetLeftForearmX = -0.24 - Math.max(0, -leftWalkSwing) * 0.38;
    let targetLeftForearmY = 0;
    let targetLeftHandX = 0;

    // Default right arm target (blends between natural walk swing and stabilized forward tool aim)
    const toolPitchOffset =
      input.heldTool === 'slr_camera'
        ? -0.18
        : input.heldTool === 'magnifying_loupe'
          ? -0.24
          : 0;
    const rightAimUpperX =
      -0.68 + toolPitchOffset - this.smoothLookPitch * 0.55;
    const rightAimUpperY = this.smoothLookYaw * 0.35;
    const rightAimForearmX =
      -0.82 + toolPitchOffset * 0.5 - this.smoothLookPitch * 0.35;

    const aim = this.smoothAim01;
    let targetRightUpperX =
      rightWalkSwing * (1 - aim) + rightAimUpperX * aim;
    let targetRightUpperY = rightAimUpperY * aim;
    let targetRightUpperZ = -0.08;
    let targetRightForearmX =
      (-0.24 - Math.max(0, -rightWalkSwing) * 0.38) * (1 - aim) +
      rightAimForearmX * aim;
    let targetRightForearmY = 0;
    let targetRightHandX = 0;

    // Apply contextual detective gesture overrides when standing/investigating (blended out if walking)
    const gestureBlend = 1 - Math.min(1, walkNorm * 1.4);
    if (gestureBlend > 0.01 && gesturePose !== 'default') {
      const t = this.idleTimeSec;
      let gLeftUX = targetLeftUpperX;
      let gLeftUY = targetLeftUpperY;
      let gLeftUZ = targetLeftUpperZ;
      let gLeftFX = targetLeftForearmX;
      let gLeftFY = targetLeftForearmY;
      let gLeftHX = 0;

      let gRightUX = targetRightUpperX;
      let gRightUY = targetRightUpperY;
      let gRightUZ = targetRightUpperZ;
      let gRightFX = targetRightForearmX;
      let gRightFY = targetRightForearmY;
      let gRightHX = 0;

      if (gesturePose === 'studying_board') {
        // Left hand thoughtfully near chin/collar; right arm tracing red strings across the Corkboard
        gLeftUX = -0.52;
        gLeftUY = -0.28;
        gLeftUZ = 0.14;
        gLeftFX = -1.32;
        gLeftFY = -0.22;
        gRightUX = -0.86 + Math.sin(t * 1.4) * 0.14;
        gRightUY = Math.cos(t * 0.95) * 0.24;
        gRightUZ = -0.14;
        gRightFX = -0.58 + Math.sin(t * 1.9) * 0.12;
        gRightHX = -0.15;
      } else if (gesturePose === 'reading_dossier') {
        // Left forearm raised holding a case file/clipboard; right hand turning pages / pointing at entry
        gLeftUX = -0.46;
        gLeftUY = -0.22;
        gLeftUZ = 0.12;
        gLeftFX = -1.05;
        gLeftFY = 0.18;
        gLeftHX = -0.18;
        gRightUX = -0.58 + Math.sin(t * 2.1) * 0.08;
        gRightUY = 0.18 + Math.cos(t * 1.6) * 0.12;
        gRightUZ = -0.1;
        gRightFX = -0.94 + Math.sin(t * 2.4) * 0.1;
      } else if (gesturePose === 'watching_window') {
        // Calm noir window-watch silhouette: left forearm folded across coat belt, right hand steady with tool
        gLeftUX = -0.18;
        gLeftUY = -0.35;
        gLeftUZ = 0.16;
        gLeftFX = -1.18;
        gLeftFY = -0.35;
        gRightUX = -0.52 + breathWave * 0.03;
        gRightUY = 0.12;
        gRightUZ = -0.1;
        gRightFX = -0.78;
      } else if (gesturePose === 'checking_archive') {
        // Scanning along shelf / CRT terminal height
        gLeftUX = -0.38;
        gLeftUY = -0.15;
        gLeftUZ = 0.1;
        gLeftFX = -0.72;
        gRightUX = -0.74 + Math.sin(t * 1.7) * 0.12;
        gRightUY = -0.2 + Math.cos(t * 1.2) * 0.22;
        gRightUZ = -0.12;
        gRightFX = -0.68;
      } else if (gesturePose === 'conversing') {
        // Attentive partner briefing stance: subtle open-palm emphasis synced to voice energy
        const talkPulse =
          this.smoothVoice01 * Math.sin(this.voiceSyllablePhase * 0.5);
        gLeftUX = -0.36 - talkPulse * 0.16;
        gLeftUY = -0.16;
        gLeftUZ = 0.14;
        gLeftFX = -0.82 - Math.abs(talkPulse) * 0.22;
        gLeftHX = -0.12;
        gRightUX = -0.54 - talkPulse * 0.12;
        gRightUY = this.smoothLookYaw * 0.25;
        gRightUZ = -0.12;
        gRightFX = -0.78;
      } else if (gesturePose === 'camera_recoil') {
        //Photographed reaction: raises left hand toward brow to shield eyes from lens/flash
        gLeftUX = -1.18;
        gLeftUY = -0.34;
        gLeftUZ = 0.24;
        gLeftFX = -1.12;
        gLeftFY = -0.42;
        gLeftHX = 0.28;
        gRightUX = -0.42;
        gRightUY = 0.22;
        gRightUZ = -0.18;
        gRightFX = -0.64;
      } else if (gesturePose === 'phone_alert') {
        // Line 2 ringing alert: points left hand toward the desk rotary phone
        gLeftUX = -0.78;
        gLeftUY = -0.38;
        gLeftUZ = 0.18;
        gLeftFX = -0.42;
        gRightUX = -0.58;
        gRightFX = -0.76;
      } else if (gesturePose === 'urgent_torch') {
        // 04:05 AM breaker trip: raises right-hand brass torch high, scanning the room
        gLeftUX = -0.32;
        gLeftFX = -0.68;
        gRightUX = -0.96 + Math.sin(t * 2.4) * 0.08;
        gRightUY = Math.sin(t * 1.5) * 0.32;
        gRightUZ = -0.14;
        gRightFX = -0.74;
      }

      targetLeftUpperX =
        targetLeftUpperX * (1 - gestureBlend) + gLeftUX * gestureBlend;
      targetLeftUpperY =
        targetLeftUpperY * (1 - gestureBlend) + gLeftUY * gestureBlend;
      targetLeftUpperZ =
        targetLeftUpperZ * (1 - gestureBlend) + gLeftUZ * gestureBlend;
      targetLeftForearmX =
        targetLeftForearmX * (1 - gestureBlend) + gLeftFX * gestureBlend;
      targetLeftForearmY =
        targetLeftForearmY * (1 - gestureBlend) + gLeftFY * gestureBlend;
      targetLeftHandX =
        targetLeftHandX * (1 - gestureBlend) + gLeftHX * gestureBlend;

      targetRightUpperX =
        targetRightUpperX * (1 - gestureBlend) + gRightUX * gestureBlend;
      targetRightUpperY =
        targetRightUpperY * (1 - gestureBlend) + gRightUY * gestureBlend;
      targetRightUpperZ =
        targetRightUpperZ * (1 - gestureBlend) + gRightUZ * gestureBlend;
      targetRightForearmX =
        targetRightForearmX * (1 - gestureBlend) + gRightFX * gestureBlend;
      targetRightForearmY =
        targetRightForearmY * (1 - gestureBlend) + gRightFY * gestureBlend;
      targetRightHandX =
        targetRightHandX * (1 - gestureBlend) + gRightHX * gestureBlend;
    }

    // Apply smooth exponential damping to arm and hand joints
    this.smoothLeftUpperArmX +=
      (targetLeftUpperX - this.smoothLeftUpperArmX) * blendFast;
    this.smoothLeftUpperArmY +=
      (targetLeftUpperY - this.smoothLeftUpperArmY) * blendFast;
    this.smoothLeftUpperArmZ +=
      (targetLeftUpperZ - this.smoothLeftUpperArmZ) * blendFast;
    this.smoothLeftForearmX +=
      (targetLeftForearmX - this.smoothLeftForearmX) * blendFast;
    this.smoothLeftForearmY +=
      (targetLeftForearmY - this.smoothLeftForearmY) * blendFast;
    this.smoothLeftHandX +=
      (targetLeftHandX - this.smoothLeftHandX) * blendFast;

    this.smoothRightUpperArmX +=
      (targetRightUpperX - this.smoothRightUpperArmX) * blendFast;
    this.smoothRightUpperArmY +=
      (targetRightUpperY - this.smoothRightUpperArmY) * blendFast;
    this.smoothRightUpperArmZ +=
      (targetRightUpperZ - this.smoothRightUpperArmZ) * blendFast;
    this.smoothRightForearmX +=
      (targetRightForearmX - this.smoothRightForearmX) * blendFast;
    this.smoothRightForearmY +=
      (targetRightForearmY - this.smoothRightForearmY) * blendFast;
    this.smoothRightHandX +=
      (targetRightHandX - this.smoothRightHandX) * blendFast;

    this.joints.leftUpperArmPivot.rotation.set(
      this.smoothLeftUpperArmX,
      this.smoothLeftUpperArmY,
      this.smoothLeftUpperArmZ
    );
    this.joints.leftForearmPivot.rotation.set(
      this.smoothLeftForearmX,
      this.smoothLeftForearmY,
      0
    );
    this.joints.leftHandSocket.rotation.set(
      this.smoothLeftHandX + leftWalkSwing * 0.12,
      0,
      0
    );

    this.joints.rightUpperArmPivot.rotation.set(
      this.smoothRightUpperArmX,
      this.smoothRightUpperArmY,
      this.smoothRightUpperArmZ
    );
    this.joints.rightForearmPivot.rotation.set(
      this.smoothRightForearmX,
      this.smoothRightForearmY,
      0
    );
    this.joints.rightHandSocket.rotation.set(
      this.smoothRightHandX + rightWalkSwing * 0.12 * (1 - aim),
      0,
      0
    );
  }
}
