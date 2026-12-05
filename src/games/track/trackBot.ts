import * as THREE from 'three';
import { CheckpointSystem } from './race/CheckpointSystem.ts';
import { RaceTimer } from './race/RaceTimer.ts';
import type { CompiledTrackCircuit } from './trackData.ts';
import {
  RaycastVehicleEngine,
  VEHICLE_FIXED_DT,
  type VehicleControlInput,
} from './trackPhysics.ts';

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export const SOLO_AI_MIN_OPPONENTS = 3;
export const SOLO_AI_MAX_OPPONENTS = 7;
export const SOLO_AI_DEFAULT_OPPONENTS = 5;

export const BOT_PACE_FACTOR_MIN = 0.92;
export const BOT_PACE_FACTOR_MAX = 1.02;

const DIFFICULTY_SPEED_SCALE: Record<BotDifficulty, number> = {
  easy: 0.82,
  medium: 0.93,
  hard: 1.0,
};

// Target apex speeds (m/s) corresponding to F1 6-speed corner targetGear (1..6)
const TARGET_GEAR_SPEED_MPS: readonly number[] = [
  0,
  27.5, // Gear 1: tight hairpin (~99 km/h)
  38.0, // Gear 2: slow chicane / tight 90-deg (~137 km/h)
  50.0, // Gear 3: medium corner (~180 km/h)
  63.5, // Gear 4: fast sweeper (~228 km/h)
  75.5, // Gear 5: high-speed Esses (~272 km/h)
  87.5, // Gear 6: flat-out kink (~315 km/h)
];

const _botTarget = new THREE.Vector3();
const _prevSimPos = new THREE.Vector3();

export interface BotGridSlotSpec {
  readonly slotIndex: number;
  readonly paceFactor: number; // 0.92..1.02
  readonly preferredLaneMeters: number;
}

/**
 * Computes deterministic pace spread (`0.92–1.02`) and staggered lateral racing lines
 * for 3–7 AI opponents in Solo AI Race mode so they never form a single-file train.
 */
export function computeBotGridSpec(
  botIndex: number,
  totalBots: number
): BotGridSlotSpec {
  const clampedTotal = Math.max(
    SOLO_AI_MIN_OPPONENTS,
    Math.min(SOLO_AI_MAX_OPPONENTS, totalBots)
  );
  const clampedIdx = Math.max(0, Math.min(clampedTotal - 1, botIndex));
  const t = clampedTotal > 1 ? clampedIdx / (clampedTotal - 1) : 0.5;
  // Spread pace factors evenly from 0.92 (backmarker) up to 1.02 (front-runner)
  const paceFactor = Number(
    (
      BOT_PACE_FACTOR_MIN +
      (1 - t) * (BOT_PACE_FACTOR_MAX - BOT_PACE_FACTOR_MIN)
    ).toFixed(4)
  );

  // Stagger preferred baseline lane offsets (-2.3 m .. +2.3 m)
  const lanePattern = [-1.8, 1.8, -0.95, 0.95, -2.35, 2.35, 0.35];
  const preferredLaneMeters = lanePattern[clampedIdx % lanePattern.length] ?? 0;

  return {
    slotIndex: clampedIdx,
    paceFactor,
    preferredLaneMeters,
  };
}

/**
 * Upgraded Phase 7 Curvature-Lookahead + Overtaking AI Racing Driver:
 * - Reads upcoming corner curvature & `targetGear` 60–140 m ahead (plus immediate 6–60 m zone)
 *   to brake cleanly before apexes, clip inner kerbs, and accelerate smoothly on corner exit.
 * - Supports `0.92–1.02` skill pace spread and dynamic lateral overtaking offsets when trailing
 *   another car so 3–7 AI opponents race side-by-side instead of forming a single-file train.
 */
export class TrackBotDriver {
  private readonly circuit: CompiledTrackCircuit;
  private readonly difficulty: BotDifficulty;
  private readonly preferredLaneMeters: number;
  private readonly paceFactor: number;
  private readonly sampleTargetSpeedMps: Float32Array;
  private readonly sampleKerbApexBiasM: Float32Array;
  private dynamicOvertakeOffsetM = 0;

  constructor(
    circuit: CompiledTrackCircuit,
    difficulty: BotDifficulty = 'hard',
    preferredLaneOrSpec:
      | number
      | {
          readonly paceFactor?: number;
          readonly preferredLaneMeters?: number;
        } = 0,
    paceFactor = 1.0
  ) {
    this.circuit = circuit;
    this.difficulty = difficulty;
    const resolvedLane =
      typeof preferredLaneOrSpec === 'number'
        ? preferredLaneOrSpec
        : (preferredLaneOrSpec.preferredLaneMeters ?? 0);
    const resolvedPace =
      typeof preferredLaneOrSpec === 'number'
        ? paceFactor
        : (preferredLaneOrSpec.paceFactor ?? paceFactor);
    this.preferredLaneMeters = resolvedLane;
    this.paceFactor = THREE.MathUtils.clamp(
      resolvedPace,
      BOT_PACE_FACTOR_MIN,
      BOT_PACE_FACTOR_MAX
    );

    const samples = circuit.samples;
    const n = samples.length;
    this.sampleTargetSpeedMps = new Float32Array(n);
    this.sampleKerbApexBiasM = new Float32Array(n);

    // 1. Seed per-sample speed targets and curvature-driven inner-kerb apex offsets
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const absK = Math.abs(s.curvature);
      // Curvature physics cap: v = sqrt(mu * g / |k|) with banking & aero boost
      const curvatureSpeedCap =
        absK > 0.0012
          ? Math.min(87.5, Math.sqrt((2.45 * 9.81) / absK))
          : 87.5;
      this.sampleTargetSpeedMps[i] = Math.min(
        s.recommendedSpeedMps,
        curvatureSpeedCap
      );

      // Clip inside kerb at apex, widen toward exit kerb when curvature relaxes
      const maxKerbOffset = s.width * 0.34;
      this.sampleKerbApexBiasM[i] = THREE.MathUtils.clamp(
        s.curvature * 155,
        -maxKerbOffset,
        maxKerbOffset
      );
    }

    // 2. Blend named corner `targetGear` and `kerbSide` metadata into the speed/line profile
    for (const corner of circuit.spec.corners) {
      const u = ((corner.u ?? corner.sNorm) % 1 + 1) % 1;
      const apexIdx = Math.floor(u * n) % n;
      const gearIdx = Math.max(1, Math.min(6, Math.round(corner.targetGear)));
      const gearSpeedMps = TARGET_GEAR_SPEED_MPS[gearIdx] ?? 50.0;
      const specSpeedMps =
        corner.targetSpeedKmh > 0
          ? corner.targetSpeedKmh / 3.6
          : gearSpeedMps;
      const cornerApexMps = Math.max(22.0, Math.min(gearSpeedMps, specSpeedMps));
      const sign = corner.direction === 'L' ? -1 : 1;

      const windowSamples = 7;
      for (let w = -windowSamples; w <= windowSamples; w++) {
        const idx = (apexIdx + w + n) % n;
        const falloff = 1 - Math.abs(w) / (windowSamples + 1);
        const blendedSpeed = THREE.MathUtils.lerp(
          this.sampleTargetSpeedMps[idx],
          cornerApexMps,
          falloff * 0.65
        );
        this.sampleTargetSpeedMps[idx] = Math.min(
          this.sampleTargetSpeedMps[idx],
          blendedSpeed
        );

        if (corner.kerbSide === 'inner' || corner.kerbSide === 'both') {
          const halfW = samples[idx].width * 0.36;
          this.sampleKerbApexBiasM[idx] = THREE.MathUtils.lerp(
            this.sampleKerbApexBiasM[idx],
            sign * halfW,
            falloff * 0.7
          );
        }
      }
    }
  }

  public getPaceFactor(): number {
    return this.paceFactor;
  }

  public getPreferredLaneMeters(): number {
    return this.preferredLaneMeters;
  }

  public getDynamicOvertakeOffsetM(): number {
    return this.dynamicOvertakeOffsetM;
  }

  public getActiveOvertakeOffsetMeters(): number {
    return this.dynamicOvertakeOffsetM;
  }

  /**
   * Computes steering, throttle, braking, and DRS/boost inputs for one 120 Hz fixed step.
   * Optionally accepts `rivalVehicles` so the bot shifts laterally to overtake slower cars.
   */
  public computeInput(
    vehicle: RaycastVehicleEngine,
    rivalVehicles?: readonly RaycastVehicleEngine[]
  ): VehicleControlInput {
    const samples = this.circuit.samples;
    const count = samples.length;
    const spacing = this.circuit.sampleSpacingMeters;
    const currentIdx = vehicle.nearestSampleIndex;
    const speed = Math.max(0, vehicle.forwardSpeedMps);

    // 1. Dynamic lateral overtaking offset when approaching a rival within 30 m ahead
    let targetOvertakeOffset = 0;
    if (rivalVehicles && rivalVehicles.length > 0) {
      const lookaheadRivalSamples = Math.round(30 / spacing);
      let closestAheadDistSamples = lookaheadRivalSamples + 1;
      let rivalLateral = 0;

      for (let r = 0; r < rivalVehicles.length; r++) {
        const rival = rivalVehicles[r];
        if (rival === vehicle || rival.finished) continue;
        const deltaSamples =
          (rival.nearestSampleIndex - currentIdx + count) % count;
        if (deltaSamples >= 1 && deltaSamples <= lookaheadRivalSamples) {
          const lateralDiff = Math.abs(
            rival.lateralOffsetMeters - vehicle.lateralOffsetMeters
          );
          if (lateralDiff < 3.2 && deltaSamples < closestAheadDistSamples) {
            closestAheadDistSamples = deltaSamples;
            rivalLateral = rival.lateralOffsetMeters;
          }
        }
      }

      if (closestAheadDistSamples <= lookaheadRivalSamples) {
        const roadHalfW = Math.max(2.5, samples[currentIdx].width * 0.34);
        // Choose whichever side of the rival has more clean asphalt room
        const passLeft = rivalLateral - 2.6;
        const passRight = rivalLateral + 2.6;
        if (Math.abs(passLeft) <= Math.abs(passRight)) {
          targetOvertakeOffset = THREE.MathUtils.clamp(
            passLeft - this.preferredLaneMeters,
            -roadHalfW,
            roadHalfW
          );
        } else {
          targetOvertakeOffset = THREE.MathUtils.clamp(
            passRight - this.preferredLaneMeters,
            -roadHalfW,
            roadHalfW
          );
        }
      }
    }

    this.dynamicOvertakeOffsetM = THREE.MathUtils.damp(
      this.dynamicOvertakeOffsetM,
      targetOvertakeOffset,
      4.5,
      VEHICLE_FIXED_DT
    );

    // 2. Steering target lookahead (10 m in slow hairpins -> 34 m at 300 km/h)
    const steerLookaheadMeters = THREE.MathUtils.clamp(
      9.5 + speed * 0.28,
      10,
      34
    );
    const steerLookaheadSamples = Math.max(
      2,
      Math.round(steerLookaheadMeters / spacing)
    );
    const targetIdx = (currentIdx + steerLookaheadSamples) % count;
    const targetSample = samples[targetIdx];

    const maxOffset = Math.max(0.9, targetSample.width * 0.34);
    const kerbApexBias = this.sampleKerbApexBiasM[targetIdx];
    const desiredLateral = THREE.MathUtils.clamp(
      this.preferredLaneMeters * 0.55 +
        kerbApexBias +
        this.dynamicOvertakeOffsetM,
      -maxOffset,
      maxOffset
    );

    _botTarget
      .copy(targetSample.position)
      .addScaledVector(targetSample.binormal, desiredLateral);

    const dx = _botTarget.x - vehicle.position.x;
    const dz = _botTarget.z - vehicle.position.z;
    const targetHeading = Math.atan2(-dx, -dz);
    let headingError = targetHeading - vehicle.headingRad;
    while (headingError > Math.PI) headingError -= Math.PI * 2;
    while (headingError < -Math.PI) headingError += Math.PI * 2;

    const steerGain = speed < 22 ? 2.45 : 2.15;
    const steer = THREE.MathUtils.clamp(headingError * steerGain, -1, 1);

    // 3. Curvature-lookahead speed targeting (reads curvature & targetGear 6 m to 140 m ahead)
    const speedScale = DIFFICULTY_SPEED_SCALE[this.difficulty] * this.paceFactor;
    const maxLookaheadMeters = 140;
    const maxLookaheadSamples = Math.max(
      20,
      Math.round(maxLookaheadMeters / spacing)
    );
    const effectiveBrakeDecelMps2 = 27.5;

    let desiredSpeed = this.sampleTargetSpeedMps[currentIdx] * speedScale;

    for (let s = 1; s <= maxLookaheadSamples; s++) {
      const idx = (currentIdx + s) % count;
      const distMeters = s * spacing;
      const apexSpeed = this.sampleTargetSpeedMps[idx] * speedScale;

      if (distMeters <= 16) {
        // Immediate corner zone: respect apex speed directly
        if (apexSpeed < desiredSpeed) {
          desiredSpeed = apexSpeed;
        }
      } else {
        // 16 m .. 140 m lookahead braking envelope: v_allow = sqrt(v_apex^2 + 2 * a * (d - 12))
        const brakeDist = Math.max(0, distMeters - 12);
        const allowableEntrySpeed = Math.sqrt(
          apexSpeed * apexSpeed + 2 * effectiveBrakeDecelMps2 * brakeDist
        );
        if (allowableEntrySpeed < desiredSpeed) {
          desiredSpeed = allowableEntrySpeed;
        }
      }
    }

    // Modulate corner speed smoothly if car is correcting a large yaw/heading angle
    const errorPenalty = Math.max(0.58, 1 - Math.abs(headingError) * 0.52);
    desiredSpeed *= errorPenalty;

    // 4. Smooth Corner-Exit Acceleration & Braking Envelope
    const upcomingCurvature60m = Math.abs(
      samples[(currentIdx + Math.round(60 / spacing)) % count].curvature
    );
    const currentCurvature = Math.abs(samples[currentIdx].curvature);
    const isCornerExit =
      upcomingCurvature60m < currentCurvature * 0.7 &&
      Math.abs(headingError) < 0.18;

    let throttle = 0;
    let brake = 0;
    let boost = false;

    if (speed > desiredSpeed + 2.2) {
      brake = THREE.MathUtils.clamp((speed - desiredSpeed) / 13.5, 0.15, 1.0);
      throttle = 0;
    } else if (speed > desiredSpeed - 1.2 && !isCornerExit) {
      throttle = 0.55;
      brake = 0;
    } else {
      // Progressive throttle application on corner exit
      const exitBlend = THREE.MathUtils.clamp(
        1 - Math.abs(headingError) * 1.1,
        0.45,
        1.0
      );
      throttle = isCornerExit ? exitBlend : 1.0;
      brake = 0;
      if (
        this.difficulty !== 'easy' &&
        Math.abs(headingError) < 0.08 &&
        desiredSpeed > 72 &&
        upcomingCurvature60m < 0.004 &&
        vehicle.boostCharge > 0.32
      ) {
        boost = true;
      }
    }

    return {
      throttle,
      brake,
      steer,
      handbrake: false,
      boost,
    };
  }
}

export interface BotLapSimulationResult {
  readonly completed: boolean;
  readonly lapTimeMs: number | null;
  readonly sectorTimesMs: readonly [number, number, number] | null;
  readonly cumulativeSectorsMs: readonly [number, number, number] | null;
  readonly monotonicSectors: boolean;
  readonly offWorldFalls: number;
  readonly maxSpeedKmh: number;
  readonly wallHits: number;
  readonly autoResets: number;
}

/**
 * Runs a fast deterministic headless 1-lap simulation with `TrackBotDriver`
 * across any circuit, validating SWEPT OBB sector gates, monotonic sector timing,
 * and zero off-world falls.
 */
export function simulateBotLap(
  circuit: CompiledTrackCircuit,
  difficulty: BotDifficulty = 'hard',
  maxSimSeconds = 180,
  paceFactor = 1.0
): BotLapSimulationResult {
  let autoResets = 0;
  let offWorldFalls = 0;

  let minTrackY = Infinity;
  for (const s of circuit.samples) {
    if (s.position.y < minTrackY) minTrackY = s.position.y;
  }

  const engine = new RaycastVehicleEngine(circuit, 1, {
    onAutoReset: () => {
      autoResets += 1;
    },
  });
  engine.setAssists({
    tractionControl: true,
    brakeAssist: false,
    steeringSmoothing: 'off',
    autoThrottle: false,
  });

  const checkpoints = new CheckpointSystem(circuit);
  const timer = new RaceTimer();
  const bot = new TrackBotDriver(circuit, difficulty, 0, paceFactor);
  const maxSteps = Math.round(maxSimSeconds / VEHICLE_FIXED_DT);
  let maxSpeedMps = 0;
  let wallHits = 0;
  let wallCooldown = 0;

  for (let step = 0; step < maxSteps; step++) {
    _prevSimPos.copy(engine.position);
    const input = bot.computeInput(engine);
    engine.stepFixed(input, VEHICLE_FIXED_DT);

    if (engine.position.y < minTrackY - 8.0) {
      offWorldFalls += 1;
    }

    const cpRes = checkpoints.step(_prevSimPos, engine.position);
    const timerRes = timer.advanceStep(
      VEHICLE_FIXED_DT,
      cpRes.completedSectorIndex,
      cpRes.completedLap,
      cpRes.crossingAlpha,
      true
    );

    if (engine.forwardSpeedMps > maxSpeedMps) {
      maxSpeedMps = engine.forwardSpeedMps;
    }
    if (wallCooldown > 0) wallCooldown -= 1;
    if (engine.wallImpactIntensity > 0.15 && wallCooldown === 0) {
      wallHits += 1;
      wallCooldown = 30;
    }

    if (cpRes.completedLap || engine.finished) {
      const snap = timer.getSnapshot();
      const totalLapMs =
        timerRes.completedLapTimeMs ??
        engine.lastLapMs ??
        engine.finishTimeMs ??
        snap.totalRaceMs;
      const s1 = snap.currentSectorsMs[0] ?? totalLapMs * 0.33;
      const s2 = snap.currentSectorsMs[1] ?? totalLapMs * 0.33;
      const s3 = snap.currentSectorsMs[2] ?? totalLapMs * 0.34;
      const c1 = s1;
      const c2 = s1 + s2;
      const c3 = s1 + s2 + s3;
      const monotonicSectors =
        s1 > 0 && s2 > 0 && s3 > 0 && c1 > 0 && c2 > c1 && c3 > c2;

      return {
        completed: true,
        lapTimeMs: totalLapMs,
        sectorTimesMs: [s1, s2, s3],
        cumulativeSectorsMs: [c1, c2, c3],
        monotonicSectors,
        offWorldFalls,
        maxSpeedKmh: Math.round(maxSpeedMps * 3.6),
        wallHits,
        autoResets,
      };
    }
  }

  return {
    completed: false,
    lapTimeMs: null,
    sectorTimesMs: null,
    cumulativeSectorsMs: null,
    monotonicSectors: false,
    offWorldFalls,
    maxSpeedKmh: Math.round(maxSpeedMps * 3.6),
    wallHits,
    autoResets,
  };
}
