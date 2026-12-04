import * as THREE from 'three';
import {
  type CompiledTrackCircuit,
  type NamedCorner,
  queryTrackSurfaceAt,
  type TrackSurfaceType,
} from './trackData.ts';

export const VEHICLE_PHYSICS_HZ = 120;
export const VEHICLE_FIXED_DT = 1 / VEHICLE_PHYSICS_HZ;

export type SteeringSmoothingLevel = 'off' | 'low' | 'high';

export interface DrivingAssists {
  readonly tractionControl: boolean;
  readonly brakeAssist: boolean;
  readonly steeringSmoothing: SteeringSmoothingLevel;
  readonly autoThrottle: boolean;
}

export const DEFAULT_DRIVING_ASSISTS: DrivingAssists = {
  tractionControl: true,
  brakeAssist: false,
  steeringSmoothing: 'low',
  autoThrottle: false,
};

export interface VehicleControlInput {
  readonly throttle: number; // 0..1
  readonly brake: number; // 0..1
  readonly steer: number; // -1..1 (positive = steer left, negative = steer right)
  readonly handbrake: boolean;
  readonly boost?: boolean;
}

export interface WheelTelemetry {
  readonly compression: number; // 0..1
  readonly inContact: boolean;
  readonly worldPos: THREE.Vector3;
  readonly steerRad: number;
  readonly spinRad: number;
}

export interface NextCornerCallout {
  readonly corner: NamedCorner;
  readonly distanceMeters: number;
}

export interface VehicleSimulationState {
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly angularVelocityY: number;
  readonly headingRad: number;
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly forwardSpeedMps: number;
  readonly lateralSlipMps: number;
  readonly rpm: number;
  readonly gear: number;
  readonly surface: TrackSurfaceType;
  readonly boosting: boolean;
  readonly boostCharge: number; // 0..1
  readonly drifting: boolean;
  readonly braking: boolean;
  readonly airborne: boolean;
  readonly isOnKerb: boolean;
  readonly isTunnel: boolean;
  readonly wallImpactIntensity: number; // 0..1 peak impact in current step
  readonly lateralOffsetMeters: number;
  readonly progressU: number;
  readonly nearestSampleIndex: number;
  readonly currentCheckpoint: number;
  readonly currentLap: number;
  readonly raceElapsedMs: number;
  readonly currentLapElapsedMs: number;
  readonly bestLapMs: number | null;
  readonly lastLapMs: number | null;
  readonly currentSectorTimesMs: readonly [
    number | null,
    number | null,
    number | null,
  ];
  readonly bestSectorTimesMs: readonly [
    number | null,
    number | null,
    number | null,
  ];
  readonly penaltyMs: number;
  readonly nextCorner: NextCornerCallout | null;
  readonly finished: boolean;
  readonly finishTimeMs: number | null;
  readonly wheels: readonly [
    WheelTelemetry,
    WheelTelemetry,
    WheelTelemetry,
    WheelTelemetry,
  ];
}

// Open-wheel F1 wheelbase offsets: [Front-Left, Front-Right, Rear-Left, Rear-Right]
export const WHEEL_LOCAL_OFFSETS: readonly [
  THREE.Vector3,
  THREE.Vector3,
  THREE.Vector3,
  THREE.Vector3,
] = [
  new THREE.Vector3(-0.92, 0.0, -1.62),
  new THREE.Vector3(0.92, 0.0, -1.62),
  new THREE.Vector3(-0.96, 0.0, 1.48),
  new THREE.Vector3(0.96, 0.0, 1.48),
];

const SUSPENSION_REST_LENGTH = 0.44;
const WHEEL_RADIUS = 0.36;
const MAX_TOP_SPEED_MPS = 88.0; // ~317 km/h
const MAX_BOOST_SPEED_MPS = 96.5; // ~347 km/h DRS / boost
const STUCK_AUTO_RESET_SEC = 4.0;

// Pre-allocated scratch math vectors (zero GC in 120 Hz step)
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _wheelWorld = new THREE.Vector3();

export class RaycastVehicleEngine {
  private readonly circuit: CompiledTrackCircuit;
  private readonly targetLaps: number;

  public position = new THREE.Vector3();
  public velocity = new THREE.Vector3();
  public quaternion = new THREE.Quaternion();
  public angularVelocityY = 0;
  public headingRad = 0;
  public pitchRad = 0;
  public rollRad = 0;

  public forwardSpeedMps = 0;
  public lateralSlipMps = 0;
  public rpm = 4400;
  public gear = 1;
  public surface: TrackSurfaceType = 'asphalt';
  public boosting = false;
  public boostCharge = 1.0;
  public drifting = false;
  public braking = false;
  public airborne = false;
  public isOnKerb = false;
  public isTunnel = false;
  public wallImpactIntensity = 0;
  public lateralOffsetMeters = 0;
  public progressU = 0;

  public nearestSampleIndex = 0;
  public currentCheckpoint = 0;
  public currentLap = 1;
  public raceElapsedMs = 0;
  public currentLapElapsedMs = 0;
  public bestLapMs: number | null = null;
  public lastLapMs: number | null = null;
  public penaltyMs = 0;
  public finished = false;
  public finishTimeMs: number | null = null;

  public controlsLocked = false;
  public assists: DrivingAssists = { ...DEFAULT_DRIVING_ASSISTS };

  private currentSectorTimesMs: [number | null, number | null, number | null] = [
    null,
    null,
    null,
  ];
  private bestSectorTimesMs: [number | null, number | null, number | null] = [
    null,
    null,
    null,
  ];
  private sectorStartLapElapsedMs = 0;
  private currentSectorIndex = 0; // 0, 1, or 2

  private padBoostTimerSec = 0;
  private wheelSpinRad = 0;
  private currentSteerRad = 0;
  private smoothedSteerInput = 0;
  private stuckTimerSec = 0;

  private readonly wheels: [
    {
      compression: number;
      inContact: boolean;
      worldPos: THREE.Vector3;
      steerRad: number;
      spinRad: number;
    },
    {
      compression: number;
      inContact: boolean;
      worldPos: THREE.Vector3;
      steerRad: number;
      spinRad: number;
    },
    {
      compression: number;
      inContact: boolean;
      worldPos: THREE.Vector3;
      steerRad: number;
      spinRad: number;
    },
    {
      compression: number;
      inContact: boolean;
      worldPos: THREE.Vector3;
      steerRad: number;
      spinRad: number;
    },
  ] = [
    {
      compression: 0.35,
      inContact: true,
      worldPos: new THREE.Vector3(),
      steerRad: 0,
      spinRad: 0,
    },
    {
      compression: 0.35,
      inContact: true,
      worldPos: new THREE.Vector3(),
      steerRad: 0,
      spinRad: 0,
    },
    {
      compression: 0.35,
      inContact: true,
      worldPos: new THREE.Vector3(),
      steerRad: 0,
      spinRad: 0,
    },
    {
      compression: 0.35,
      inContact: true,
      worldPos: new THREE.Vector3(),
      steerRad: 0,
      spinRad: 0,
    },
  ];

  private onCheckpointCallback?: (cpIdx: number, lap: number) => void;
  private onSectorCompleteCallback?: (
    sectorIdx: number,
    sectorMs: number,
    isPersonalBest: boolean
  ) => void;
  private onLapCompleteCallback?: (
    lapTimeMs: number,
    isBest: boolean,
    finishedRace: boolean
  ) => void;
  private onAutoResetCallback?: () => void;

  constructor(
    circuit: CompiledTrackCircuit,
    targetLaps: number,
    callbacks?: {
      onCheckpoint?: (cpIdx: number, lap: number) => void;
      onSectorComplete?: (
        sectorIdx: number,
        sectorMs: number,
        isPersonalBest: boolean
      ) => void;
      onLapComplete?: (
        lapTimeMs: number,
        isBest: boolean,
        finishedRace: boolean
      ) => void;
      onAutoReset?: () => void;
    }
  ) {
    this.circuit = circuit;
    this.targetLaps = Math.max(1, targetLaps);
    this.onCheckpointCallback = callbacks?.onCheckpoint;
    this.onSectorCompleteCallback = callbacks?.onSectorComplete;
    this.onLapCompleteCallback = callbacks?.onLapComplete;
    this.onAutoResetCallback = callbacks?.onAutoReset;
    this.fullResetRun();
  }

  public setAssists(assists: Partial<DrivingAssists>): void {
    this.assists = { ...this.assists, ...assists };
  }

  public addTimePenaltyMs(ms: number): void {
    this.penaltyMs += Math.max(0, Math.round(ms));
  }

  public fullResetRun(gridSlotIndex = 0): void {
    this.spawnOnGridSlot(gridSlotIndex);
    this.currentCheckpoint = 0;
    this.currentLap = 1;
    this.raceElapsedMs = 0;
    this.currentLapElapsedMs = 0;
    this.bestLapMs = null;
    this.lastLapMs = null;
    this.penaltyMs = 0;
    this.currentSectorTimesMs = [null, null, null];
    this.bestSectorTimesMs = [null, null, null];
    this.sectorStartLapElapsedMs = 0;
    this.currentSectorIndex = 0;
    this.finished = false;
    this.finishTimeMs = null;
    this.boostCharge = 1.0;
    this.stuckTimerSec = 0;
  }

  /**
   * Places the vehicle cleanly on a staggered two-wide F1 starting grid slot
   * behind the Start/Finish line (`slotIndex = 0` is pole position).
   */
  public spawnOnGridSlot(slotIndex = 0): void {
    const n = this.circuit.samples.length;
    const spacing = this.circuit.sampleSpacingMeters;
    const behindMeters = slotIndex === 0 ? 4.0 : 4.0 + slotIndex * 7.5;
    const samplesBehind = Math.round(behindMeters / Math.max(0.5, spacing));
    const spawnIdx = (n - (samplesBehind % n)) % n;
    const sample = this.circuit.samples[spawnIdx];
    const lateralSide = slotIndex === 0 ? 0 : slotIndex % 2 === 1 ? -1 : 1;
    const lateralOffset =
      slotIndex === 0 ? 0 : lateralSide * Math.min(2.4, sample.width * 0.22);

    this.position.copy(sample.position);
    this.position.addScaledVector(sample.binormal, lateralOffset);
    this.position.y += 0.52;
    this.velocity.set(0, 0, 0);

    this.headingRad = Math.atan2(-sample.tangent.x, -sample.tangent.z);
    this.pitchRad = Math.asin(
      THREE.MathUtils.clamp(sample.tangent.y, -0.42, 0.42)
    );
    this.rollRad = sample.bankRad;
    this.angularVelocityY = 0;
    this.syncQuaternion();

    this.forwardSpeedMps = 0;
    this.lateralSlipMps = 0;
    this.rpm = 4400;
    this.gear = 1;
    this.surface = 'asphalt';
    this.boosting = false;
    this.drifting = false;
    this.braking = false;
    this.airborne = false;
    this.isOnKerb = false;
    this.isTunnel = sample.isTunnel;
    this.wallImpactIntensity = 0;
    this.lateralOffsetMeters = lateralOffset;
    this.progressU = sample.u;
    this.padBoostTimerSec = 0;
    this.currentSteerRad = 0;
    this.smoothedSteerInput = 0;
    this.stuckTimerSec = 0;
    this.nearestSampleIndex = spawnIdx;
    this.updateWheelPositions();
  }

  public respawnAtLastCheckpoint(): void {
    if (this.finished) return;
    const gate =
      this.circuit.checkpoints[this.currentCheckpoint] ??
      this.circuit.checkpoints[0];
    this.position.copy(gate.position);
    this.position.y += 0.52;
    this.velocity.set(0, 0, 0);
    this.headingRad = Math.atan2(-gate.forward.x, -gate.forward.z);
    this.pitchRad = Math.asin(
      THREE.MathUtils.clamp(gate.forward.y, -0.42, 0.42)
    );
    const sample = this.circuit.samples[gate.sampleIndex];
    this.rollRad = sample.bankRad;
    this.angularVelocityY = 0;
    this.forwardSpeedMps = 0;
    this.lateralSlipMps = 0;
    this.padBoostTimerSec = 0;
    this.boosting = false;
    this.drifting = false;
    this.wallImpactIntensity = 0;
    this.stuckTimerSec = 0;
    this.nearestSampleIndex = gate.sampleIndex;
    this.syncQuaternion();
    this.updateWheelPositions();
  }

  private syncQuaternion(): void {
    _euler.set(this.pitchRad, this.headingRad, this.rollRad, 'YXZ');
    this.quaternion.setFromEuler(_euler);
  }

  private updateWheelPositions(): void {
    for (let i = 0; i < 4; i++) {
      _wheelWorld
        .copy(WHEEL_LOCAL_OFFSETS[i])
        .applyQuaternion(this.quaternion)
        .add(this.position);
      const wheelDrop =
        SUSPENSION_REST_LENGTH * (1 - this.wheels[i].compression * 0.55);
      _wheelWorld.y -= wheelDrop;
      this.wheels[i].worldPos.copy(_wheelWorld);
      this.wheels[i].steerRad = i < 2 ? this.currentSteerRad : 0;
      this.wheels[i].spinRad = this.wheelSpinRad;
    }
  }

  /**
   * Advances vehicle physics by exactly one 120 Hz fixed step (`dt = 1/120 s`).
   */
  public stepFixed(input: VehicleControlInput, dt = VEHICLE_FIXED_DT): void {
    this.wallImpactIntensity = 0;

    // During 5-red-light countdown, hold car firmly on grid while revving engine
    if (this.controlsLocked) {
      this.velocity.set(0, 0, 0);
      this.forwardSpeedMps = 0;
      this.lateralSlipMps = 0;
      const targetRev = 4400 + input.throttle * 7600;
      this.rpm = THREE.MathUtils.damp(this.rpm, targetRev, 10, dt);
      this.braking = input.brake > 0.1;
      this.updateWheelPositions();
      return;
    }

    if (!this.finished) {
      const dtMs = dt * 1000;
      this.raceElapsedMs += dtMs;
      this.currentLapElapsedMs += dtMs;
    }

    // Height-aware road surface query underneath chassis
    const surf = queryTrackSurfaceAt(
      this.circuit,
      this.position.x,
      this.position.y,
      this.position.z,
      this.nearestSampleIndex
    );
    this.nearestSampleIndex = surf.nearestSampleIndex;
    this.surface = surf.surface;
    this.isOnKerb = surf.isOnKerb;
    this.isTunnel = surf.isTunnel;
    this.lateralOffsetMeters = surf.lateralOffsetMeters;
    this.progressU = surf.progressU;

    // Boost / DRS energy management
    if (surf.surface === 'boost') {
      this.padBoostTimerSec = 0.5;
      this.boostCharge = Math.min(1, this.boostCharge + dt * 0.45);
    } else if (this.padBoostTimerSec > 0) {
      this.padBoostTimerSec = Math.max(0, this.padBoostTimerSec - dt);
    }

    const manualBoostActive =
      Boolean(input.boost) && this.boostCharge > 0.05 && this.forwardSpeedMps > 20;
    if (manualBoostActive) {
      this.boostCharge = Math.max(0, this.boostCharge - dt * 0.34);
    } else if (!this.braking) {
      this.boostCharge = Math.min(1, this.boostCharge + dt * 0.08);
    } else {
      // KERS / energy recovery under heavy braking
      this.boostCharge = Math.min(1, this.boostCharge + dt * 0.24);
    }
    this.boosting = this.padBoostTimerSec > 0 || manualBoostActive;

    // Evaluate 4-wheel raycast suspension contacts (height-aware)
    let contactCount = 0;
    for (let i = 0; i < 4; i++) {
      _wheelWorld
        .copy(WHEEL_LOCAL_OFFSETS[i])
        .applyQuaternion(this.quaternion)
        .add(this.position);
      const wheelSurf = queryTrackSurfaceAt(
        this.circuit,
        _wheelWorld.x,
        _wheelWorld.y,
        _wheelWorld.z,
        this.nearestSampleIndex
      );
      const clearance = _wheelWorld.y - wheelSurf.groundY;
      const maxReach = SUSPENSION_REST_LENGTH + WHEEL_RADIUS;
      if (clearance <= maxReach) {
        contactCount += 1;
        this.wheels[i].inContact = true;
        this.wheels[i].compression = THREE.MathUtils.clamp(
          1 - clearance / maxReach,
          0,
          1
        );
      } else {
        this.wheels[i].inContact = false;
        this.wheels[i].compression = 0;
      }
    }

    this.airborne = contactCount === 0;

    // Local forward (-Z in Three.js) and right (+X)
    _forward.set(-Math.sin(this.headingRad), 0, -Math.cos(this.headingRad));
    _right.set(Math.cos(this.headingRad), 0, -Math.sin(this.headingRad));

    // Decompose horizontal velocity into forward and lateral components
    const vForward =
      this.velocity.x * _forward.x + this.velocity.z * _forward.z;
    const vLateral = this.velocity.x * _right.x + this.velocity.z * _right.z;

    // Apply driving assists
    let effectiveThrottle = this.assists.autoThrottle
      ? Math.max(input.throttle, input.brake > 0.15 ? 0 : 0.92)
      : input.throttle;
    let effectiveBrake = input.brake;

    if (this.assists.brakeAssist && vForward > surf.recommendedSpeedMps + 4) {
      const excess = vForward - surf.recommendedSpeedMps;
      effectiveBrake = Math.max(
        effectiveBrake,
        THREE.MathUtils.clamp(excess / 18, 0, 0.85)
      );
      effectiveThrottle *= 0.25;
    }

    const steerLambda =
      this.assists.steeringSmoothing === 'high'
        ? 11
        : this.assists.steeringSmoothing === 'low'
          ? 18
          : 42;
    this.smoothedSteerInput = THREE.MathUtils.damp(
      this.smoothedSteerInput,
      input.steer,
      steerLambda,
      dt
    );

    // Speed-sensitive F1 steering envelope: sharp low-speed hairpins, rock-steady 300 km/h sweepers
    const speedRatio = THREE.MathUtils.clamp(
      Math.abs(vForward) / MAX_TOP_SPEED_MPS,
      0,
      1
    );
    const maxSteerAngle = THREE.MathUtils.lerp(0.5, 0.155, Math.pow(speedRatio, 0.72));
    const targetSteer = this.smoothedSteerInput * maxSteerAngle;
    this.currentSteerRad = THREE.MathUtils.damp(
      this.currentSteerRad,
      targetSteer,
      24,
      dt
    );

    // Speed-squared aerodynamic downforce multiplier (planted high-speed F1 feel)
    const aeroDownforceGrip = 1.0 + speedRatio * speedRatio * 0.85;

    // Surface friction & drag coefficients
    const surfaceGrip =
      this.surface === 'asphalt'
        ? 1.05
        : this.surface === 'boost'
          ? 1.12
          : this.surface === 'gravel'
            ? 0.44
            : this.surface === 'dirt'
              ? 0.65
              : 0.62;
    const rollingDrag =
      this.surface === 'gravel'
        ? 3.85
        : this.surface === 'offtrack'
          ? 1.65
          : this.surface === 'dirt'
            ? 0.85
            : 0.16;

    // Longitudinal acceleration & braking
    let accel = 0;
    const isReversing = vForward < -0.5;
    this.braking = effectiveBrake > 0.1 && vForward > 1.0;

    if (effectiveThrottle > 0.01) {
      // High-revving F1 powerband: strong launch up to 240 km/h, smooth aero drag top-out ~317 km/h
      const torqueEnvelope = 1 - Math.pow(speedRatio, 1.55) * 0.76;
      const tcScale =
        this.assists.tractionControl && Math.abs(vLateral) > 4.0 ? 0.88 : 1.0;
      accel += effectiveThrottle * 35.5 * torqueEnvelope * surfaceGrip * tcScale;
    }

    if (effectiveBrake > 0.01) {
      if (vForward > 0.4) {
        // Carbon-ceramic F1 brakes boosted by aero downforce
        accel -= effectiveBrake * (44.0 + speedRatio * 14.0) * Math.min(1.0, surfaceGrip);
      } else {
        const revFactor = Math.max(0, 1 - Math.abs(vForward) / 18);
        accel -= effectiveBrake * 16.0 * revFactor;
      }
    }

    if (this.boosting) {
      accel += 14.5;
    }

    // Slope gravity component along track tangent
    const slopeAccel = -9.81 * surf.tangent.y;
    accel += slopeAccel * 0.65;

    // Apply aerodynamic + surface drag
    const aeroDrag = 0.0022 * vForward * Math.abs(vForward);
    const nextForward =
      (vForward + (accel - aeroDrag) * dt) * Math.max(0, 1 - rollingDrag * dt);
    const topCap = this.boosting ? MAX_BOOST_SPEED_MPS : MAX_TOP_SPEED_MPS;
    const clampedForward = THREE.MathUtils.clamp(nextForward, -18, topCap);

    // Lateral cornering grip + banking assistance + controlled drift
    const driftFactor = input.handbrake
      ? 0.28
      : this.surface === 'gravel'
        ? 0.42
        : this.assists.tractionControl
          ? 0.96
          : 0.86;
    const lateralDamping = this.airborne
      ? 0.6
      : 14.5 * driftFactor * surfaceGrip * aeroDownforceGrip;

    if (!this.airborne && Math.abs(clampedForward) > 0.35) {
      const turnSign = isReversing ? -1 : 1;
      const speedYawFactor = THREE.MathUtils.clamp(
        Math.abs(clampedForward) / 11.0,
        0.25,
        3.1
      );
      const yawRate =
        this.currentSteerRad *
        turnSign *
        speedYawFactor *
        (input.handbrake ? 1.25 : 1.0) *
        Math.min(1.05, surfaceGrip);
      this.angularVelocityY = THREE.MathUtils.damp(
        this.angularVelocityY,
        yawRate,
        19,
        dt
      );
      this.headingRad += this.angularVelocityY * dt;
    } else {
      this.angularVelocityY = THREE.MathUtils.damp(
        this.angularVelocityY,
        0,
        8,
        dt
      );
    }

    // Recompute basis after yaw update
    _forward.set(-Math.sin(this.headingRad), 0, -Math.cos(this.headingRad));
    _right.set(Math.cos(this.headingRad), 0, -Math.sin(this.headingRad));

    // Centrifugal slip reduced by inward road banking and aero downforce
    const bankAssist = Math.sin(surf.bankRad) * 9.81;
    const centrifugalSlip =
      (-this.angularVelocityY * clampedForward * (input.handbrake ? 0.36 : 0.11)) /
        aeroDownforceGrip +
      bankAssist * 0.08;
    const nextLateral = THREE.MathUtils.damp(
      vLateral,
      centrifugalSlip,
      lateralDamping,
      dt
    );

    this.forwardSpeedMps = clampedForward;
    this.lateralSlipMps = nextLateral;
    this.drifting =
      !this.airborne &&
      Math.abs(clampedForward) > 12 &&
      (Math.abs(nextLateral) > 3.5 || input.handbrake);

    this.velocity.x = _forward.x * clampedForward + _right.x * nextLateral;
    this.velocity.z = _forward.z * clampedForward + _right.z * nextLateral;

    // Vertical suspension spring + gravity + anti-bottoming
    const targetChassisY = surf.groundY + 0.48;
    const yError = targetChassisY - this.position.y;

    if (yError > -0.35) {
      const springForce = yError * 175 - this.velocity.y * 22.0;
      this.velocity.y += (springForce - 9.81) * dt;
      if (this.position.y < surf.groundY + 0.28) {
        this.position.y = surf.groundY + 0.28;
        if (this.velocity.y < 0) this.velocity.y = 0;
      }
    } else {
      this.velocity.y -= 24.0 * dt;
    }

    // Speed-squared downforce keeping car planted over crests
    if (!this.airborne && Math.abs(clampedForward) > 15) {
      this.velocity.y -= speedRatio * speedRatio * 9.5 * dt;
    }

    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    // Real physical trackside barrier collision at wallOffset = halfWidth + runoffWidth
    const sample = this.circuit.samples[this.nearestSampleIndex];
    const postDx = this.position.x - sample.position.x;
    const postDz = this.position.z - sample.position.z;
    const postLat = postDx * sample.binormal.x + postDz * sample.binormal.z;
    const wallLimit = Math.max(sample.width * 0.5 + 0.8, surf.wallOffsetMeters - 1.0);

    if (Math.abs(postLat) > wallLimit) {
      const sign = Math.sign(postLat);
      const excess = Math.abs(postLat) - wallLimit;
      // Push chassis back inside barrier plane
      this.position.x -= sample.binormal.x * sign * excess;
      this.position.z -= sample.binormal.z * sign * excess;

      // Decompose velocity along barrier normal (binormal * sign) and barrier tangent
      const vIntoWall =
        (this.velocity.x * sample.binormal.x +
          this.velocity.z * sample.binormal.z) *
        sign;
      const vAlongWall =
        this.velocity.x * sample.tangent.x + this.velocity.z * sample.tangent.z;

      if (vIntoWall > 0) {
        // Compute normalized impact intensity for audio/sparks/camera shake
        this.wallImpactIntensity = THREE.MathUtils.clamp(vIntoWall / 22, 0.08, 1);
        const restitution = 0.22;
        const tangentialScrub = THREE.MathUtils.clamp(
          1 - (vIntoWall / Math.max(12, Math.abs(vAlongWall) + vIntoWall)) * 0.42,
          0.55,
          0.95
        );
        const nextAlong = vAlongWall * tangentialScrub;
        const bounceOut = -vIntoWall * restitution;
        this.velocity.x =
          sample.tangent.x * nextAlong + sample.binormal.x * sign * bounceOut;
        this.velocity.z =
          sample.tangent.z * nextAlong + sample.binormal.z * sign * bounceOut;
        this.forwardSpeedMps =
          this.velocity.x * _forward.x + this.velocity.z * _forward.z;
        this.lateralSlipMps =
          this.velocity.x * _right.x + this.velocity.z * _right.z;

        // Nudge heading gently parallel to barrier so car glides instead of wedging
        const wallHeading = Math.atan2(-sample.tangent.x, -sample.tangent.z);
        let hDiff = wallHeading - this.headingRad;
        while (hDiff > Math.PI) hDiff -= Math.PI * 2;
        while (hDiff < -Math.PI) hDiff += Math.PI * 2;
        if (Math.abs(hDiff) < Math.PI * 0.48) {
          this.headingRad += hDiff * 0.12;
        }
      }
    }

    // Align pitch & roll with road slope, banking, and lateral cornering body roll
    const targetPitch = Math.asin(
      THREE.MathUtils.clamp(surf.tangent.y, -0.42, 0.42)
    );
    const bodyRollOffset = THREE.MathUtils.clamp(
      -this.angularVelocityY * (clampedForward / 65) * 0.06,
      -0.08,
      0.08
    );
    const targetRoll = surf.bankRad + bodyRollOffset;

    this.pitchRad = THREE.MathUtils.damp(this.pitchRad, targetPitch, 16, dt);
    this.rollRad = THREE.MathUtils.damp(this.rollRad, targetRoll, 16, dt);
    this.syncQuaternion();

    // Update wheel spin & 8-speed F1 gearbox
    this.wheelSpinRad =
      (this.wheelSpinRad + (clampedForward / WHEEL_RADIUS) * dt) %
      (Math.PI * 2);
    this.updateGearAndRpm(Math.abs(clampedForward), effectiveThrottle);
    this.updateWheelPositions();

    // Stuck / upside-down 4-second auto-reset safety
    const isStuckOfftrack =
      Math.abs(clampedForward) < 1.3 &&
      (effectiveThrottle > 0.3 || effectiveBrake > 0.3) &&
      Math.abs(this.lateralOffsetMeters) > sample.width * 0.5 + 1.2;
    const isUpsideDownOrFallen =
      Math.abs(this.rollRad) > 1.25 || this.position.y < surf.groundY - 12;

    if (!this.finished && (isStuckOfftrack || isUpsideDownOrFallen)) {
      this.stuckTimerSec += dt;
      if (this.stuckTimerSec >= STUCK_AUTO_RESET_SEC) {
        this.respawnAtLastCheckpoint();
        this.onAutoResetCallback?.();
      }
    } else {
      this.stuckTimerSec = Math.max(0, this.stuckTimerSec - dt * 2);
    }

    // Ordered checkpoint, sector & lap crossing detection
    this.evaluateSectorAndCheckpointCrossing();
  }

  private updateGearAndRpm(absSpeedMps: number, throttle: number): void {
    const gearTopSpeeds = [22, 34, 46, 57, 67, 76, 84, 97];
    let g = 1;
    for (let i = 0; i < gearTopSpeeds.length; i++) {
      if (absSpeedMps <= gearTopSpeeds[i] || i === gearTopSpeeds.length - 1) {
        g = i + 1;
        break;
      }
    }
    this.gear = g;
    const prevTop = g === 1 ? 0 : gearTopSpeeds[g - 2] * 0.82;
    const currTop = gearTopSpeeds[g - 1];
    const gearRatio = THREE.MathUtils.clamp(
      (absSpeedMps - prevTop) / Math.max(1, currTop - prevTop),
      0,
      1
    );
    const targetRpm = 4400 + gearRatio * 8400 + throttle * 650;
    this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, 0.24);
  }

  private evaluateSectorAndCheckpointCrossing(): void {
    if (this.finished) return;

    // Evaluate sector 1 & sector 2 crossings cleanly using ordered progress
    const [s1U, s2U] = this.circuit.spec.sectorSplitsU;
    if (
      this.currentSectorIndex === 0 &&
      this.currentCheckpoint >= 1 &&
      this.progressU >= s1U &&
      this.progressU < s2U
    ) {
      const s1Ms = Math.round(
        this.currentLapElapsedMs - this.sectorStartLapElapsedMs
      );
      this.currentSectorTimesMs[0] = s1Ms;
      const isPb =
        this.bestSectorTimesMs[0] === null || s1Ms < this.bestSectorTimesMs[0];
      if (isPb) this.bestSectorTimesMs[0] = s1Ms;
      this.sectorStartLapElapsedMs = this.currentLapElapsedMs;
      this.currentSectorIndex = 1;
      this.onSectorCompleteCallback?.(0, s1Ms, isPb);
    } else if (
      this.currentSectorIndex === 1 &&
      this.progressU >= s2U &&
      this.progressU < 0.98
    ) {
      const s2Ms = Math.round(
        this.currentLapElapsedMs - this.sectorStartLapElapsedMs
      );
      this.currentSectorTimesMs[1] = s2Ms;
      const isPb =
        this.bestSectorTimesMs[1] === null || s2Ms < this.bestSectorTimesMs[1];
      if (isPb) this.bestSectorTimesMs[1] = s2Ms;
      this.sectorStartLapElapsedMs = this.currentLapElapsedMs;
      this.currentSectorIndex = 2;
      this.onSectorCompleteCallback?.(1, s2Ms, isPb);
    }

    const totalGates = this.circuit.checkpoints.length;
    const nextGateIdx = (this.currentCheckpoint + 1) % totalGates;
    const nextGate = this.circuit.checkpoints[nextGateIdx];

    const dx = this.position.x - nextGate.position.x;
    const dy = this.position.y - nextGate.position.y;
    const dz = this.position.z - nextGate.position.z;
    const horizDistSq = dx * dx + dz * dz;
    const gateRadius = nextGate.width * 0.9 + this.circuit.spec.runoffWidthMeters;

    // Height check prevents triggering an underpass/overpass checkpoint on the wrong level
    if (horizDistSq <= gateRadius * gateRadius && Math.abs(dy) < 5.0) {
      this.currentCheckpoint = nextGateIdx;
      this.onCheckpointCallback?.(nextGateIdx, this.currentLap);

      if (nextGateIdx === 0) {
        // Complete Sector 3
        const s3Ms = Math.round(
          this.currentLapElapsedMs - this.sectorStartLapElapsedMs
        );
        this.currentSectorTimesMs[2] = s3Ms;
        const isS3Pb =
          this.bestSectorTimesMs[2] === null || s3Ms < this.bestSectorTimesMs[2];
        if (isS3Pb) this.bestSectorTimesMs[2] = s3Ms;
        this.onSectorCompleteCallback?.(2, s3Ms, isS3Pb);

        const completedLapMs = Math.round(this.currentLapElapsedMs);
        this.lastLapMs = completedLapMs;
        const isBest =
          this.bestLapMs === null || completedLapMs < this.bestLapMs;
        if (isBest) {
          this.bestLapMs = completedLapMs;
        }

        if (this.currentLap >= this.targetLaps) {
          this.finished = true;
          this.finishTimeMs = Math.round(this.raceElapsedMs + this.penaltyMs);
          this.onLapCompleteCallback?.(completedLapMs, isBest, true);
        } else {
          this.currentLap += 1;
          this.currentLapElapsedMs = 0;
          this.sectorStartLapElapsedMs = 0;
          this.currentSectorIndex = 0;
          this.currentSectorTimesMs = [null, null, null];
          this.onLapCompleteCallback?.(completedLapMs, isBest, false);
        }
      }
    }
  }

  public getNextCornerCallout(): NextCornerCallout | null {
    const corners = this.circuit.spec.corners;
    if (corners.length === 0) return null;
    const u = this.progressU;
    let bestCorner = corners[0];
    let bestDeltaU = Infinity;
    for (const c of corners) {
      let du = c.u - u;
      if (du < 0) du += 1;
      if (du < bestDeltaU) {
        bestDeltaU = du;
        bestCorner = c;
      }
    }
    return {
      corner: bestCorner,
      distanceMeters: Math.round(bestDeltaU * this.circuit.totalLengthMeters),
    };
  }

  public getTotalRaceProgress(): number {
    return (this.currentLap - 1) + this.progressU;
  }

  public getSnapshot(): VehicleSimulationState {
    return {
      position: this.position.clone(),
      velocity: this.velocity.clone(),
      quaternion: this.quaternion.clone(),
      angularVelocityY: this.angularVelocityY,
      headingRad: this.headingRad,
      pitchRad: this.pitchRad,
      rollRad: this.rollRad,
      forwardSpeedMps: this.forwardSpeedMps,
      lateralSlipMps: this.lateralSlipMps,
      rpm: this.rpm,
      gear: this.gear,
      surface: this.surface,
      boosting: this.boosting,
      boostCharge: this.boostCharge,
      drifting: this.drifting,
      braking: this.braking,
      airborne: this.airborne,
      isOnKerb: this.isOnKerb,
      isTunnel: this.isTunnel,
      wallImpactIntensity: this.wallImpactIntensity,
      lateralOffsetMeters: this.lateralOffsetMeters,
      progressU: this.progressU,
      nearestSampleIndex: this.nearestSampleIndex,
      currentCheckpoint: this.currentCheckpoint,
      currentLap: this.currentLap,
      raceElapsedMs: this.raceElapsedMs,
      currentLapElapsedMs: this.currentLapElapsedMs,
      bestLapMs: this.bestLapMs,
      lastLapMs: this.lastLapMs,
      currentSectorTimesMs: [
        this.currentSectorTimesMs[0],
        this.currentSectorTimesMs[1],
        this.currentSectorTimesMs[2],
      ],
      bestSectorTimesMs: [
        this.bestSectorTimesMs[0],
        this.bestSectorTimesMs[1],
        this.bestSectorTimesMs[2],
      ],
      penaltyMs: this.penaltyMs,
      nextCorner: this.getNextCornerCallout(),
      finished: this.finished,
      finishTimeMs: this.finishTimeMs,
      wheels: [
        {
          ...this.wheels[0],
          worldPos: this.wheels[0].worldPos.clone(),
        },
        {
          ...this.wheels[1],
          worldPos: this.wheels[1].worldPos.clone(),
        },
        {
          ...this.wheels[2],
          worldPos: this.wheels[2].worldPos.clone(),
        },
        {
          ...this.wheels[3],
          worldPos: this.wheels[3].worldPos.clone(),
        },
      ],
    };
  }
}
