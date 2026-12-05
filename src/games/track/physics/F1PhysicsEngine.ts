/**
 * F1PhysicsEngine — Phase 4 Deterministic 120 Hz Simcade F1 Vehicle Physics Solver.
 *
 * Architecture (documented in docs/DECISIONS.md D7):
 * - Deterministic 4-wheel raycast suspension + Pacejka-inspired lateral slip & aerodynamic
 *   downforce solver directly coupled to the welded `PhysicsRibbonData` (`sampleSurfaceAt`).
 * - 6-speed F1 torque curve up to 315 km/h (87.5 m/s), carbon-ceramic aero-assisted braking
 *   (300 -> 80 km/h cleanly between the 100 m board and apex), speed-squared downforce
 *   (`F_down = c_aero * v^2`), speed-attenuated steering (30° hairpin -> 9° at 300 km/h),
 *   exact 5-surface grip matrix (ASPHALT/KERB/GRASS/GRAVEL/OFFROAD), frictionless wall-flow
 *   (friction = 0.0, restitution = 0.08), toggleable assists (ABS, Traction Control, Touch
 *   Steering Assist), and decoupled sprung visual weight transfer (squat / dive / roll).
 * - Zero heap allocations in the 120 Hz `stepFixed()` loop.
 */

import * as THREE from 'three';
import {
  type CompiledTrackCircuit,
  type NamedCorner,
  queryTrackSurfaceAt,
  type TrackSurfaceType,
} from '../trackData.ts';
import {
  buildPhysicsRibbon,
  type PhysicsRibbonData,
  type PhysicsSurfaceKind,
  sampleSurfaceAt,
} from '../world/TrackGeometryBuilder.ts';
import { FIXED_DT, InterpolatedTransform, PHYSICS_HZ } from '../engine/LoopController.ts';

export const VEHICLE_PHYSICS_HZ = PHYSICS_HZ;
export const VEHICLE_FIXED_DT = FIXED_DT;

export const F1_CAR_MASS_KG = 798;
export const F1_MAX_TOP_SPEED_MPS = 87.5; // 315.0 km/h
export const F1_MAX_BOOST_SPEED_MPS = 95.0; // 342.0 km/h DRS / boost
export const F1_RIDE_HEIGHT_M = 0.48;
export const F1_WALL_FRICTION = 0.0;
export const F1_WALL_RESTITUTION = 0.08;

export const STEER_MAX_LOW_DEG = 30;
export const STEER_MAX_HIGH_DEG = 9;
const STEER_MAX_LOW_RAD = THREE.MathUtils.degToRad(STEER_MAX_LOW_DEG);
const STEER_MAX_HIGH_RAD = THREE.MathUtils.degToRad(STEER_MAX_HIGH_DEG);

// Exact Phase 4 Surface Grip & Drag Matrix
export const SURFACE_PHYSICS_MATRIX: Record<
  PhysicsSurfaceKind,
  {
    readonly grip: number;
    readonly drag: number;
    readonly rumbleAmp: number;
  }
> = {
  ASPHALT: { grip: 1.0, drag: 0.028, rumbleAmp: 0.0 },
  KERB: { grip: 0.94, drag: 0.06, rumbleAmp: 1.0 },
  GRASS: { grip: 0.58, drag: 1.75, rumbleAmp: 0.35 },
  GRAVEL: { grip: 0.45, drag: 3.95, rumbleAmp: 0.65 },
  OFFROAD: { grip: 0.5, drag: 2.1, rumbleAmp: 0.45 },
};

export type SteeringSmoothingLevel = 'off' | 'low' | 'high';

export interface DrivingAssists {
  readonly abs: boolean;
  readonly tractionControl: boolean;
  readonly touchSteeringAssist: boolean;
  readonly brakeAssist: boolean;
  readonly steeringSmoothing: SteeringSmoothingLevel;
  readonly autoThrottle: boolean;
}

export const DEFAULT_DRIVING_ASSISTS: DrivingAssists = {
  abs: true,
  tractionControl: true,
  touchSteeringAssist: true,
  brakeAssist: false,
  steeringSmoothing: 'low',
  autoThrottle: false,
};

/**
 * Live-tunable F1 handling parameters exposed in the Phase 4 Dev Handling Lab (`F3` / `` ` ``).
 */
export interface F1HandlingParams {
  /** Multiplier on tire lateral & longitudinal grip (0.65..1.40, default 1.0). */
  readonly gripScale: number;
  /** Multiplier on aerodynamic downforce c_aero * v^2 (0.40..1.80, default 1.0). */
  readonly downforceScale: number;
  /** Multiplier on carbon-ceramic braking force (0.65..1.45, default 1.0). */
  readonly brakingScale: number;
  /** Exponent controlling 30° -> 9° steering attenuation curve (0.45..1.20, default 0.72). */
  readonly steeringCurveExp: number;
  /** Vertical suspension spring stiffness k (100..260, default 185). */
  readonly suspensionStiffness: number;
}

export const DEFAULT_F1_HANDLING_PARAMS: F1HandlingParams = {
  gripScale: 1.0,
  downforceScale: 1.0,
  brakingScale: 1.0,
  steeringCurveExp: 0.72,
  suspensionStiffness: 185,
};

const ASSISTS_STORAGE_KEY = 'studio-arcade:track:driving-assists:v2';

export function loadDrivingAssists(): DrivingAssists {
  if (typeof window === 'undefined') return { ...DEFAULT_DRIVING_ASSISTS };
  try {
    const raw = window.localStorage.getItem(ASSISTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DRIVING_ASSISTS };
    const parsed = JSON.parse(raw) as Partial<DrivingAssists>;
    return {
      abs: typeof parsed.abs === 'boolean' ? parsed.abs : DEFAULT_DRIVING_ASSISTS.abs,
      tractionControl:
        typeof parsed.tractionControl === 'boolean'
          ? parsed.tractionControl
          : DEFAULT_DRIVING_ASSISTS.tractionControl,
      touchSteeringAssist:
        typeof parsed.touchSteeringAssist === 'boolean'
          ? parsed.touchSteeringAssist
          : DEFAULT_DRIVING_ASSISTS.touchSteeringAssist,
      brakeAssist:
        typeof parsed.brakeAssist === 'boolean'
          ? parsed.brakeAssist
          : DEFAULT_DRIVING_ASSISTS.brakeAssist,
      steeringSmoothing:
        parsed.steeringSmoothing === 'off' ||
        parsed.steeringSmoothing === 'low' ||
        parsed.steeringSmoothing === 'high'
          ? parsed.steeringSmoothing
          : DEFAULT_DRIVING_ASSISTS.steeringSmoothing,
      autoThrottle:
        typeof parsed.autoThrottle === 'boolean'
          ? parsed.autoThrottle
          : DEFAULT_DRIVING_ASSISTS.autoThrottle,
    };
  } catch {
    return { ...DEFAULT_DRIVING_ASSISTS };
  }
}

export function saveDrivingAssists(assists: DrivingAssists): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ASSISTS_STORAGE_KEY, JSON.stringify(assists));
  } catch {
    // Ignore storage quota / private-browsing errors
  }
}

export interface VehicleControlInput {
  readonly throttle: number; // 0..1
  readonly brake: number; // 0..1
  readonly steer: number; // -1..1 (positive = steer left, negative = steer right)
  readonly handbrake: boolean;
  readonly boost?: boolean;
  readonly isTouchInput?: boolean;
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
  readonly visualPitchOffsetRad: number;
  readonly visualRollOffsetRad: number;
  readonly visualHeaveOffsetM: number;
  readonly forwardSpeedMps: number;
  readonly lateralSlipMps: number;
  readonly lateralG: number;
  readonly longitudinalG: number;
  readonly slipAngleDeg: number;
  readonly downforceN: number;
  readonly rpm: number;
  readonly gear: number;
  readonly surface: TrackSurfaceType;
  readonly physicsSurface: PhysicsSurfaceKind;
  readonly absActive: boolean;
  readonly tcActive: boolean;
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
const STUCK_AUTO_RESET_SEC = 4.0;

// 6-Speed F1 gearbox speed thresholds (m/s) & torque multipliers
const GEAR_TOP_SPEEDS_MPS: readonly number[] = [
  30.0, // Gear 1: 0 - 108 km/h
  44.0, // Gear 2: 108 - 158 km/h
  57.0, // Gear 3: 158 - 205 km/h
  69.0, // Gear 4: 205 - 248 km/h
  79.5, // Gear 5: 248 - 286 km/h
  95.5, // Gear 6: 286 - 315+ km/h (342 w/ DRS)
];

const GEAR_TORQUE_MULTIPLIERS: readonly number[] = [
  1.26, // G1 punchy launch
  1.08, // G2
  0.94, // G3
  0.80, // G4
  0.66, // G5
  0.55, // G6 top-end pull cleanly to 315 km/h
];

// Shared per-circuit welded physics ribbon cache (zero duplicate allocations across 6-car grids)
const CIRCUIT_RIBBON_CACHE = new WeakMap<CompiledTrackCircuit, PhysicsRibbonData>();

function getOrBuildPhysicsRibbon(circuit: CompiledTrackCircuit): PhysicsRibbonData {
  let ribbon = CIRCUIT_RIBBON_CACHE.get(circuit);
  if (!ribbon) {
    ribbon = buildPhysicsRibbon(circuit);
    CIRCUIT_RIBBON_CACHE.set(circuit, ribbon);
  }
  return ribbon;
}

// Pre-allocated scratch math vectors (zero GC in 120 Hz step)
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _wheelWorld = new THREE.Vector3();

export class F1PhysicsEngine {
  private readonly circuit: CompiledTrackCircuit;
  private readonly ribbon: PhysicsRibbonData;
  private readonly targetLaps: number;

  public readonly transformInterp = new InterpolatedTransform();

  public position = new THREE.Vector3();
  public velocity = new THREE.Vector3();
  public quaternion = new THREE.Quaternion();
  public angularVelocityY = 0;
  public headingRad = 0;
  public pitchRad = 0;
  public rollRad = 0;

  // Decoupled sprung visual weight transfer (launch squat, braking dive, corner roll, kerb rumble)
  public visualPitchOffsetRad = 0;
  public visualRollOffsetRad = 0;
  public visualHeaveOffsetM = 0;
  private visualPitchVel = 0;
  private visualRollVel = 0;
  private visualHeaveVel = 0;
  private kerbPhaseRad = 0;

  public forwardSpeedMps = 0;
  public lateralSlipMps = 0;
  public lateralG = 0;
  public longitudinalG = 0;
  public slipAngleDeg = 0;
  public downforceN = 0;
  public rpm = 4400;
  public gear = 1;
  public surface: TrackSurfaceType = 'asphalt';
  public physicsSurface: PhysicsSurfaceKind = 'ASPHALT';
  public absActive = false;
  public tcActive = false;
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
  public handlingParams: F1HandlingParams = { ...DEFAULT_F1_HANDLING_PARAMS };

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
  private currentSectorIndex = 0;

  private padBoostTimerSec = 0;
  private wheelSpinRad = 0;
  private currentSteerRad = 0;
  private smoothedSteerInput = 0;
  private stuckTimerSec = 0;
  private prevForwardSpeedMps = 0;
  private prevLateralSpeedMps = 0;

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
    this.ribbon = getOrBuildPhysicsRibbon(circuit);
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

  public setHandlingParams(params: Partial<F1HandlingParams>): void {
    this.handlingParams = {
      gripScale: THREE.MathUtils.clamp(
        params.gripScale ?? this.handlingParams.gripScale,
        0.5,
        1.6
      ),
      downforceScale: THREE.MathUtils.clamp(
        params.downforceScale ?? this.handlingParams.downforceScale,
        0.2,
        2.0
      ),
      brakingScale: THREE.MathUtils.clamp(
        params.brakingScale ?? this.handlingParams.brakingScale,
        0.5,
        1.6
      ),
      steeringCurveExp: THREE.MathUtils.clamp(
        params.steeringCurveExp ?? this.handlingParams.steeringCurveExp,
        0.35,
        1.4
      ),
      suspensionStiffness: THREE.MathUtils.clamp(
        params.suspensionStiffness ?? this.handlingParams.suspensionStiffness,
        80,
        300
      ),
    };
  }

  public getHandlingParams(): F1HandlingParams {
    return { ...this.handlingParams };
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
    this.position.y += F1_RIDE_HEIGHT_M;
    this.velocity.set(0, 0, 0);

    this.headingRad = Math.atan2(-sample.tangent.x, -sample.tangent.z);
    this.pitchRad = Math.asin(
      THREE.MathUtils.clamp(sample.tangent.y, -0.42, 0.42)
    );
    this.rollRad = sample.bankRad;
    this.angularVelocityY = 0;
    this.syncQuaternion();
    this.transformInterp.snap(this.position, this.quaternion);

    this.visualPitchOffsetRad = 0;
    this.visualRollOffsetRad = 0;
    this.visualHeaveOffsetM = 0;
    this.visualPitchVel = 0;
    this.visualRollVel = 0;
    this.visualHeaveVel = 0;

    this.forwardSpeedMps = 0;
    this.lateralSlipMps = 0;
    this.prevForwardSpeedMps = 0;
    this.prevLateralSpeedMps = 0;
    this.lateralG = 0;
    this.longitudinalG = 0;
    this.slipAngleDeg = 0;
    this.downforceN = 0;
    this.rpm = 4400;
    this.gear = 1;
    this.surface = 'asphalt';
    this.physicsSurface = 'ASPHALT';
    this.absActive = false;
    this.tcActive = false;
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
    this.position.y += F1_RIDE_HEIGHT_M;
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
    this.prevForwardSpeedMps = 0;
    this.prevLateralSpeedMps = 0;
    this.lateralG = 0;
    this.longitudinalG = 0;
    this.slipAngleDeg = 0;
    this.downforceN = 0;
    this.padBoostTimerSec = 0;
    this.boosting = false;
    this.drifting = false;
    this.wallImpactIntensity = 0;
    this.stuckTimerSec = 0;
    this.nearestSampleIndex = gate.sampleIndex;
    this.syncQuaternion();
    this.transformInterp.snap(this.position, this.quaternion);
    this.updateWheelPositions();
  }

  public teleportToSampleIndex(sampleIdx: number, speedMps = 28): void {
    const n = this.circuit.samples.length;
    const clampedIdx = ((Math.floor(sampleIdx) % n) + n) % n;
    const sample = this.circuit.samples[clampedIdx];
    this.position.copy(sample.position);
    this.position.y += F1_RIDE_HEIGHT_M;
    this.headingRad = Math.atan2(-sample.tangent.x, -sample.tangent.z);
    this.pitchRad = Math.asin(
      THREE.MathUtils.clamp(sample.tangent.y, -0.42, 0.42)
    );
    this.rollRad = sample.bankRad;
    this.angularVelocityY = 0;
    this.forwardSpeedMps = speedMps;
    this.prevForwardSpeedMps = speedMps;
    this.lateralSlipMps = 0;
    this.prevLateralSpeedMps = 0;
    this.velocity.copy(sample.tangent).multiplyScalar(speedMps);
    this.updateGearAndRpm(Math.abs(speedMps), speedMps > 5 ? 0.8 : 0);
    this.surface = 'asphalt';
    this.physicsSurface = 'ASPHALT';
    this.isOnKerb = false;
    this.isTunnel = sample.isTunnel;
    this.lateralOffsetMeters = 0;
    this.progressU = sample.u;
    this.nearestSampleIndex = clampedIdx;
    this.wallImpactIntensity = 0;
    this.stuckTimerSec = 0;
    this.syncQuaternion();
    this.transformInterp.snap(this.position, this.quaternion);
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
   * Computes speed-attenuated steering angle ceiling (30° hairpin -> 9° at 300 km/h).
   */
  public computeMaxSteerAngleRad(absSpeedMps: number): number {
    const speedNorm300 = THREE.MathUtils.clamp(absSpeedMps / 83.333, 0, 1);
    return THREE.MathUtils.lerp(
      STEER_MAX_LOW_RAD,
      STEER_MAX_HIGH_RAD,
      Math.pow(speedNorm300, this.handlingParams.steeringCurveExp)
    );
  }

  /**
   * Advances vehicle physics by exactly one deterministic 120 Hz fixed step (`dt = 1/120 s`).
   */
  public stepFixed(input: VehicleControlInput, dt = VEHICLE_FIXED_DT): void {
    this.transformInterp.beginStep(this.position, this.quaternion);
    this.wallImpactIntensity = 0;
    this.absActive = false;
    this.tcActive = false;

    // During 5-red-light countdown, hold car firmly on grid while revving engine
    if (this.controlsLocked) {
      this.velocity.set(0, 0, 0);
      this.forwardSpeedMps = 0;
      this.lateralSlipMps = 0;
      this.lateralG = 0;
      this.longitudinalG = 0;
      this.slipAngleDeg = 0;
      this.downforceN = 0;
      const targetRev = 4400 + input.throttle * 8200;
      this.rpm = THREE.MathUtils.damp(this.rpm, targetRev, 11, dt);
      this.braking = input.brake > 0.1;
      this.updateVisualWeightTransfer(0, 0, 0, dt);
      this.updateWheelPositions();
      this.transformInterp.commitStep(this.position, this.quaternion);
      return;
    }

    if (!this.finished) {
      const dtMs = dt * 1000;
      this.raceElapsedMs += dtMs;
      this.currentLapElapsedMs += dtMs;
    }

    // 1. Welded physics ribbon query + track metadata query (height-aware for Mie bridge!)
    const ribbonSurf = sampleSurfaceAt(
      this.ribbon,
      this.position.x,
      this.position.z,
      this.position.y
    );
    const trackSurf = queryTrackSurfaceAt(
      this.circuit,
      this.position.x,
      this.position.y,
      this.position.z,
      this.nearestSampleIndex
    );

    this.nearestSampleIndex = ribbonSurf.sampleIndex;
    const activeSample = this.circuit.samples[ribbonSurf.sampleIndex];
    this.physicsSurface = ribbonSurf.surface;
    this.surface =
      trackSurf.surface === 'boost'
        ? 'boost'
        : ribbonSurf.surface === 'ASPHALT' || ribbonSurf.surface === 'KERB'
          ? 'asphalt'
          : ribbonSurf.surface === 'GRAVEL'
            ? 'gravel'
            : 'offtrack';
    this.isOnKerb = ribbonSurf.surface === 'KERB' || trackSurf.isOnKerb;
    this.isTunnel = trackSurf.isTunnel;
    this.lateralOffsetMeters = ribbonSurf.lateralOffset;
    this.progressU = trackSurf.progressU;

    const surfaceProps = SURFACE_PHYSICS_MATRIX[this.physicsSurface];
    const baseSurfaceGrip =
      (this.surface === 'boost' ? 1.08 : surfaceProps.grip) *
      this.handlingParams.gripScale;
    const rollingDrag = surfaceProps.drag;

    // 2. Boost / DRS energy management
    if (trackSurf.surface === 'boost') {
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
      // KERS / ERS energy harvesting under braking
      this.boostCharge = Math.min(1, this.boostCharge + dt * 0.25);
    }
    this.boosting = this.padBoostTimerSec > 0 || manualBoostActive;

    // 3. Evaluate 4-wheel raycast suspension contacts against welded ribbon
    let contactCount = 0;
    let avgWheelGroundY = 0;
    for (let i = 0; i < 4; i++) {
      _wheelWorld
        .copy(WHEEL_LOCAL_OFFSETS[i])
        .applyQuaternion(this.quaternion)
        .add(this.position);
      const wheelSurf = sampleSurfaceAt(
        this.ribbon,
        _wheelWorld.x,
        _wheelWorld.z,
        _wheelWorld.y
      );
      const clearance = _wheelWorld.y - wheelSurf.groundY;
      const maxReach = SUSPENSION_REST_LENGTH + WHEEL_RADIUS;
      if (clearance <= maxReach) {
        contactCount += 1;
        avgWheelGroundY += wheelSurf.groundY;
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
    const effectiveGroundY =
      contactCount > 0 ? avgWheelGroundY / contactCount : ribbonSurf.groundY;

    // Local forward (-Z in Three.js) and right (+X)
    _forward.set(-Math.sin(this.headingRad), 0, -Math.cos(this.headingRad));
    _right.set(Math.cos(this.headingRad), 0, -Math.sin(this.headingRad));

    // Decompose horizontal velocity into forward and lateral components
    const vForward =
      this.velocity.x * _forward.x + this.velocity.z * _forward.z;
    const vLateral = this.velocity.x * _right.x + this.velocity.z * _right.z;
    const absSpeed = Math.abs(vForward);

    // 4. Driving Assists (ABS, Traction Control, Touch Steering Assist, optional Brake Assist)
    let effectiveThrottle = this.assists.autoThrottle
      ? Math.max(input.throttle, input.brake > 0.15 ? 0 : 0.92)
      : input.throttle;
    let effectiveBrake = input.brake;
    let steerCmd = input.steer;

    if (this.assists.brakeAssist && vForward > trackSurf.recommendedSpeedMps + 4) {
      const excess = vForward - trackSurf.recommendedSpeedMps;
      effectiveBrake = Math.max(
        effectiveBrake,
        THREE.MathUtils.clamp(excess / 18, 0, 0.85)
      );
      effectiveThrottle *= 0.25;
    }

    // Touch Steering Assist: progressive ramp + subtle centerline stability on coarse touch inputs
    if (this.assists.touchSteeringAssist && input.isTouchInput) {
      const headingToTrack = Math.atan2(-ribbonSurf.forward.x, -ribbonSurf.forward.z);
      let alignErr = headingToTrack - this.headingRad;
      while (alignErr > Math.PI) alignErr -= Math.PI * 2;
      while (alignErr < -Math.PI) alignErr += Math.PI * 2;
      if (Math.abs(steerCmd) < 0.05 && absSpeed > 8) {
        steerCmd = THREE.MathUtils.clamp(alignErr * 0.45, -0.25, 0.25);
      } else {
        steerCmd *= 0.88;
      }
    }

    const steerLambda =
      this.assists.steeringSmoothing === 'high'
        ? 11
        : this.assists.steeringSmoothing === 'low'
          ? 18
          : 44;
    this.smoothedSteerInput = THREE.MathUtils.damp(
      this.smoothedSteerInput,
      steerCmd,
      steerLambda,
      dt
    );

    // 5. Speed-Attenuated Steering (30° hairpin -> 9° at 300 km/h)
    const maxSteerAngle = this.computeMaxSteerAngleRad(absSpeed);
    let targetSteer = this.smoothedSteerInput * maxSteerAngle;

    // 6. Speed-Squared Aerodynamic Downforce (F_down = c_aero * v^2)
    // c_aero = 1.44 N/(m/s)^2 -> ~10,000 N at 300 km/h (~1.28x car weight)
    const cAero = 1.44 * this.handlingParams.downforceScale;
    const downforceN = cAero * absSpeed * absSpeed;
    this.downforceN = downforceN;
    const downforceWeightRatio = downforceN / (F1_CAR_MASS_KG * 9.81);
    const aeroGripMultiplier = 1.0 + downforceWeightRatio * 0.72;

    // 7. 6-Speed F1 Powertrain & Carbon-Ceramic Braking
    const speedRatio = THREE.MathUtils.clamp(
      absSpeed / F1_MAX_TOP_SPEED_MPS,
      0,
      1
    );
    let accel = 0;
    const isReversing = vForward < -0.5;
    this.braking = effectiveBrake > 0.08 && vForward > 0.8;

    const currentGearIdx = this.resolveGearIndex(absSpeed);
    const gearTorque = GEAR_TORQUE_MULTIPLIERS[currentGearIdx];

    if (effectiveThrottle > 0.01) {
      // Punchy launch & smooth 6-speed torque band up to 315 km/h (87.5 m/s)
      const speedFade = 1 - Math.pow(speedRatio, 2.4) * 0.14;
      let tcScale = 1.0;
      const slipRatio = Math.abs(vLateral) / Math.max(8, absSpeed);
      if (slipRatio > 0.14 || Math.abs(vLateral) > 3.2) {
        if (this.assists.tractionControl) {
          this.tcActive = true;
          tcScale = THREE.MathUtils.clamp(1 - slipRatio * 0.9, 0.58, 0.92);
        }
      }
      accel +=
        effectiveThrottle *
        35.0 *
        gearTorque *
        speedFade *
        Math.min(1.15, baseSurfaceGrip) *
        tcScale;
    }

    // ABS vs Brake Lockup Modeling
    let brakeSteerEfficiency = 1.0;
    if (effectiveBrake > 0.01) {
      if (vForward > 0.4) {
        const heavyBraking = effectiveBrake > 0.75 && absSpeed > 22;
        let absBrakeMult = 1.0;
        if (heavyBraking) {
          if (this.assists.abs) {
            this.absActive = true;
            absBrakeMult = 0.98;
            brakeSteerEfficiency = 0.96;
          } else {
            // Wheel lockup without ABS reduces peak braking & induces mild understeer
            absBrakeMult = 0.84;
            brakeSteerEfficiency = 0.62;
          }
        }
        // Carbon-ceramic F1 deceleration boosted by aero downforce (300 -> 80 km/h in ~62 m)
        const baseBrakeDecel =
          (47.0 + downforceWeightRatio * 14.5) *
          this.handlingParams.brakingScale *
          absBrakeMult;
        accel -=
          effectiveBrake * baseBrakeDecel * Math.min(1.08, baseSurfaceGrip);
      } else {
        const revFactor = Math.max(0, 1 - absSpeed / 18);
        accel -= effectiveBrake * 16.0 * revFactor;
      }
    }

    targetSteer *= brakeSteerEfficiency;
    this.currentSteerRad = THREE.MathUtils.damp(
      this.currentSteerRad,
      targetSteer,
      26,
      dt
    );

    if (this.boosting) {
      accel += 14.0;
    }

    // Slope gravity along track tangent
    const slopeAccel = -9.81 * ribbonSurf.forward.y;
    accel += slopeAccel * 0.72;

    // Aerodynamic drag + surface rolling resistance
    const aeroDrag = 0.00205 * vForward * Math.abs(vForward);
    const nextForward =
      (vForward + (accel - aeroDrag) * dt) * Math.max(0, 1 - rollingDrag * dt);
    const topCap = this.boosting ? F1_MAX_BOOST_SPEED_MPS : F1_MAX_TOP_SPEED_MPS;
    const clampedForward = THREE.MathUtils.clamp(nextForward, -18, topCap);

    // 8. Lateral Cornering Grip + Banking Assist + Controlled Oversteer
    const tcLatBonus = this.assists.tractionControl ? 1.0 : 0.88;
    const driftFactor = input.handbrake
      ? 0.28
      : this.physicsSurface === 'GRAVEL'
        ? 0.46
        : tcLatBonus;
    const lateralDamping = this.airborne
      ? 0.55
      : 15.2 * driftFactor * baseSurfaceGrip * aeroGripMultiplier;

    if (!this.airborne && Math.abs(clampedForward) > 0.35) {
      const turnSign = isReversing ? -1 : 1;
      const speedYawFactor = THREE.MathUtils.clamp(
        Math.abs(clampedForward) / 10.5,
        0.28,
        3.25
      );
      const yawRate =
        this.currentSteerRad *
        turnSign *
        speedYawFactor *
        (input.handbrake ? 1.24 : 1.0) *
        Math.min(1.12, baseSurfaceGrip * (0.9 + downforceWeightRatio * 0.14));
      this.angularVelocityY = THREE.MathUtils.damp(
        this.angularVelocityY,
        yawRate,
        20,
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

    // Centrifugal slip opposed by road banking + speed-squared aero downforce
    const bankAssist = Math.sin(activeSample.bankRad) * 9.81;
    const noTcPowerSlip =
      !this.assists.tractionControl &&
      effectiveThrottle > 0.75 &&
      Math.abs(this.currentSteerRad) > 0.08
        ? 1.24
        : 1.0;
    const centrifugalSlip =
      ((-this.angularVelocityY *
        clampedForward *
        (input.handbrake ? 0.36 : 0.105) *
        noTcPowerSlip) /
        aeroGripMultiplier) +
      bankAssist * 0.09;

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
      (Math.abs(nextLateral) > 3.4 || input.handbrake);

    this.velocity.x = _forward.x * clampedForward + _right.x * nextLateral;
    this.velocity.z = _forward.z * clampedForward + _right.z * nextLateral;

    // 9. Critically-Damped Vertical Suspension Spring + Aero Clamping + Kerb Micro-Rumble
    const targetChassisY = effectiveGroundY + F1_RIDE_HEIGHT_M;
    const yError = targetChassisY - this.position.y;
    const kSusp = this.handlingParams.suspensionStiffness;
    const cSusp = 2.0 * Math.sqrt(kSusp) * 0.96; // critically damped: zero bounce overshoot!

    if (yError > -0.45) {
      // Aerodynamic downforce holds chassis planted over crests & banked bowls
      const aeroClamp = Math.min(24.0, downforceWeightRatio * 14.0);
      const springAccel = yError * kSusp - this.velocity.y * cSusp;
      this.velocity.y += (springAccel - aeroClamp * 0.04) * dt;
      if (this.position.y < effectiveGroundY + 0.30) {
        this.position.y = effectiveGroundY + 0.30;
        if (this.velocity.y < 0) this.velocity.y = 0;
      }
    } else {
      // Airborne gravity + aero downforce
      this.velocity.y -= (18.5 + downforceWeightRatio * 6.5) * dt;
    }

    // Kerb high-frequency micro-rumble impulse (subtle vertical feedback)
    let kerbRumbleImpulse = 0;
    if (surfaceProps.rumbleAmp > 0 && absSpeed > 4 && !this.airborne) {
      this.kerbPhaseRad = (this.kerbPhaseRad + absSpeed * dt * 11.5) % (Math.PI * 2);
      kerbRumbleImpulse = Math.sin(this.kerbPhaseRad) * surfaceProps.rumbleAmp;
      this.velocity.y += kerbRumbleImpulse * 0.22 * dt;
    }

    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    // Keep chassis seamlessly coupled to steep banked bowls (e.g. North Sea Bowl)
    const postSurf = sampleSurfaceAt(
      this.ribbon,
      this.position.x,
      this.position.z,
      this.position.y
    );
    if (
      !this.airborne &&
      this.position.y < postSurf.groundY + F1_RIDE_HEIGHT_M - 0.14
    ) {
      this.position.y = postSurf.groundY + F1_RIDE_HEIGHT_M - 0.14;
      if (this.velocity.y < 0) this.velocity.y = 0;
    }

    // 10. Frictionless Wall-Flow Barrier Collision (friction = 0.0, restitution = 0.08, zero tunneling)
    const sample = this.circuit.samples[postSurf.sampleIndex];
    const postDx = this.position.x - sample.position.x;
    const postDz = this.position.z - sample.position.z;
    const postLat = postDx * sample.binormal.x + postDz * sample.binormal.z;
    const wallLimit = Math.max(
      sample.width * 0.5 + 0.85,
      sample.width * 0.5 + this.circuit.spec.runoffWidthMeters - 1.0
    );

    if (Math.abs(postLat) > wallLimit) {
      const sign = Math.sign(postLat);
      const excess = Math.abs(postLat) - wallLimit;
      // Continuous non-tunneling projection back inside welded barrier plane
      this.position.x -= sample.binormal.x * sign * excess;
      this.position.z -= sample.binormal.z * sign * excess;

      const vIntoWall =
        (this.velocity.x * sample.binormal.x +
          this.velocity.z * sample.binormal.z) *
        sign;
      const vAlongWall =
        this.velocity.x * sample.tangent.x + this.velocity.z * sample.tangent.z;

      if (vIntoWall > 0) {
        this.wallImpactIntensity = THREE.MathUtils.clamp(vIntoWall / 22, 0.06, 1);
        // Frictionless Wall-Flow: F1_WALL_FRICTION = 0.0, F1_WALL_RESTITUTION = 0.08
        // Only dissipate tangential energy on angled impacts (vIntoWall > 1.5 m/s); parallel slides flow cleanly
        const impactRatio =
          vIntoWall > 1.5
            ? vIntoWall / Math.max(10, Math.abs(vAlongWall) + vIntoWall)
            : 0;
        const tangentialRetain = THREE.MathUtils.clamp(
          1 - impactRatio * 0.18 - F1_WALL_FRICTION,
          0.78,
          1.0
        );
        const nextAlong = vAlongWall * tangentialRetain;
        const bounceOut = -vIntoWall * F1_WALL_RESTITUTION;

        this.velocity.x =
          sample.tangent.x * nextAlong + sample.binormal.x * sign * bounceOut;
        this.velocity.z =
          sample.tangent.z * nextAlong + sample.binormal.z * sign * bounceOut;
        this.forwardSpeedMps =
          this.velocity.x * _forward.x + this.velocity.z * _forward.z;
        this.lateralSlipMps =
          this.velocity.x * _right.x + this.velocity.z * _right.z;

        // Smoothly guide heading parallel to barrier so car flows along the wall
        const wallHeading = Math.atan2(-sample.tangent.x, -sample.tangent.z);
        let hDiff = wallHeading - this.headingRad;
        while (hDiff > Math.PI) hDiff -= Math.PI * 2;
        while (hDiff < -Math.PI) hDiff += Math.PI * 2;
        if (Math.abs(hDiff) < Math.PI * 0.48) {
          this.headingRad += hDiff * 0.16;
          this.angularVelocityY *= 0.65;
        }
      }
      this.lateralOffsetMeters = sign * wallLimit;
    }

    // 11. Compute Telemetry (Longitudinal G, Lateral G, Slip Angle) & Decoupled Sprung Visual Transfer
    const longAccelMps2 = (this.forwardSpeedMps - this.prevForwardSpeedMps) / dt;
    const centripetalMps2 = this.angularVelocityY * this.forwardSpeedMps;
    const latAccelMps2 =
      centripetalMps2 + (this.lateralSlipMps - this.prevLateralSpeedMps) / dt * 0.3;

    this.longitudinalG = THREE.MathUtils.damp(
      this.longitudinalG,
      THREE.MathUtils.clamp(longAccelMps2 / 9.81, -6.5, 4.5),
      18,
      dt
    );
    this.lateralG = THREE.MathUtils.damp(
      this.lateralG,
      THREE.MathUtils.clamp(latAccelMps2 / 9.81, -6.0, 6.0),
      18,
      dt
    );
    const rawSlipRad =
      absSpeed > 2.5 ? Math.atan2(this.lateralSlipMps, Math.max(2.5, absSpeed)) : 0;
    this.slipAngleDeg = THREE.MathUtils.damp(
      this.slipAngleDeg,
      THREE.MathUtils.radToDeg(rawSlipRad),
      20,
      dt
    );
    this.prevForwardSpeedMps = this.forwardSpeedMps;
    this.prevLateralSpeedMps = this.lateralSlipMps;

    // Collider orientation follows road slope & banking cleanly (never flips under braking!)
    const targetPitch = Math.asin(
      THREE.MathUtils.clamp(postSurf.forward.y, -0.38, 0.38)
    );
    const targetRoll = THREE.MathUtils.clamp(sample.bankRad, -0.45, 0.45);
    this.pitchRad = THREE.MathUtils.damp(this.pitchRad, targetPitch, 18, dt);
    this.rollRad = THREE.MathUtils.damp(this.rollRad, targetRoll, 18, dt);
    this.syncQuaternion();

    // Sprung visual weight transfer (decoupled from physics collider stability)
    this.updateVisualWeightTransfer(
      this.longitudinalG,
      this.lateralG,
      kerbRumbleImpulse,
      dt
    );

    // 12. Update Wheel Spin & 6-Speed F1 Gearbox
    this.wheelSpinRad =
      (this.wheelSpinRad + (this.forwardSpeedMps / WHEEL_RADIUS) * dt) %
      (Math.PI * 2);
    this.updateGearAndRpm(Math.abs(this.forwardSpeedMps), effectiveThrottle);
    this.updateWheelPositions();

    // 13. Stuck / upside-down 4-second auto-reset safety
    const isStuckOfftrack =
      Math.abs(this.forwardSpeedMps) < 1.3 &&
      (effectiveThrottle > 0.3 || effectiveBrake > 0.3) &&
      Math.abs(this.lateralOffsetMeters) > sample.width * 0.5 + 1.2;
    const isUpsideDownOrFallen =
      Math.abs(this.rollRad) > 1.25 || this.position.y < postSurf.groundY - 12;

    if (!this.finished && (isStuckOfftrack || isUpsideDownOrFallen)) {
      this.stuckTimerSec += dt;
      if (this.stuckTimerSec >= STUCK_AUTO_RESET_SEC) {
        this.respawnAtLastCheckpoint();
        this.onAutoResetCallback?.();
      }
    } else {
      this.stuckTimerSec = Math.max(0, this.stuckTimerSec - dt * 2);
    }

    // 14. Ordered checkpoint, sector & lap crossing detection
    this.evaluateSectorAndCheckpointCrossing();
    this.transformInterp.commitStep(this.position, this.quaternion);
  }

  /**
   * Second-order damped spring weight transfer (launch squat, braking dive, corner roll, kerb vibration).
   * Strictly visual — decoupled from collider stability.
   */
  private updateVisualWeightTransfer(
    longG: number,
    latG: number,
    kerbRumble: number,
    dt: number
  ): void {
    // Launch acceleration (+longG) pitches nose slightly UP (+pitch), braking (-longG) dives nose DOWN (-pitch)
    const targetVisualPitch = THREE.MathUtils.clamp(longG * 0.0085, -0.042, 0.032);
    const targetVisualRoll = THREE.MathUtils.clamp(-latG * 0.011, -0.055, 0.055);
    const targetVisualHeave =
      THREE.MathUtils.clamp(-Math.abs(longG) * 0.003 + kerbRumble * 0.011, -0.025, 0.02);

    const k = 115;
    const c = 18.5;

    this.visualPitchVel +=
      ((targetVisualPitch - this.visualPitchOffsetRad) * k - this.visualPitchVel * c) * dt;
    this.visualPitchOffsetRad = THREE.MathUtils.clamp(
      this.visualPitchOffsetRad + this.visualPitchVel * dt,
      -0.05,
      0.04
    );

    this.visualRollVel +=
      ((targetVisualRoll - this.visualRollOffsetRad) * k - this.visualRollVel * c) * dt;
    this.visualRollOffsetRad = THREE.MathUtils.clamp(
      this.visualRollOffsetRad + this.visualRollVel * dt,
      -0.065,
      0.065
    );

    this.visualHeaveVel +=
      ((targetVisualHeave - this.visualHeaveOffsetM) * 160 - this.visualHeaveVel * 22) * dt;
    this.visualHeaveOffsetM = THREE.MathUtils.clamp(
      this.visualHeaveOffsetM + this.visualHeaveVel * dt,
      -0.03,
      0.025
    );
  }

  private resolveGearIndex(absSpeedMps: number): number {
    for (let i = 0; i < GEAR_TOP_SPEEDS_MPS.length; i++) {
      if (absSpeedMps <= GEAR_TOP_SPEEDS_MPS[i] || i === GEAR_TOP_SPEEDS_MPS.length - 1) {
        return i;
      }
    }
    return GEAR_TOP_SPEEDS_MPS.length - 1;
  }

  private updateGearAndRpm(absSpeedMps: number, throttle: number): void {
    const idx = this.resolveGearIndex(absSpeedMps);
    this.gear = idx + 1;
    const prevTop = idx === 0 ? 0 : GEAR_TOP_SPEEDS_MPS[idx - 1] * 0.80;
    const currTop = GEAR_TOP_SPEEDS_MPS[idx];
    const gearRatio = THREE.MathUtils.clamp(
      (absSpeedMps - prevTop) / Math.max(1, currTop - prevTop),
      0,
      1
    );
    const targetRpm = 4600 + gearRatio * 8400 + throttle * 550;
    this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, 0.25);
  }

  private evaluateSectorAndCheckpointCrossing(): void {
    if (this.finished) return;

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

    if (horizDistSq <= gateRadius * gateRadius && Math.abs(dy) < 5.0) {
      this.currentCheckpoint = nextGateIdx;
      this.onCheckpointCallback?.(nextGateIdx, this.currentLap);

      if (nextGateIdx === 0) {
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
    return this.currentLap - 1 + this.progressU;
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
      visualPitchOffsetRad: this.visualPitchOffsetRad,
      visualRollOffsetRad: this.visualRollOffsetRad,
      visualHeaveOffsetM: this.visualHeaveOffsetM,
      forwardSpeedMps: this.forwardSpeedMps,
      lateralSlipMps: this.lateralSlipMps,
      lateralG: this.lateralG,
      longitudinalG: this.longitudinalG,
      slipAngleDeg: this.slipAngleDeg,
      downforceN: this.downforceN,
      rpm: this.rpm,
      gear: this.gear,
      surface: this.surface,
      physicsSurface: this.physicsSurface,
      absActive: this.absActive,
      tcActive: this.tcActive,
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

export { F1PhysicsEngine as RaycastVehicleEngine };
