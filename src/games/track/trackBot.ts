import * as THREE from 'three';
import type { CompiledTrackCircuit } from './trackData.ts';
import {
  RaycastVehicleEngine,
  VEHICLE_FIXED_DT,
  type VehicleControlInput,
} from './trackPhysics.ts';

export type BotDifficulty = 'easy' | 'medium' | 'hard';

const DIFFICULTY_SPEED_SCALE: Record<BotDifficulty, number> = {
  easy: 0.78,
  medium: 0.9,
  hard: 1.0,
};

const _botTarget = new THREE.Vector3();

/**
 * Pure-pursuit + curvature speed-envelope AI racing driver.
 * Drives any `RaycastVehicleEngine` smoothly around all 14 circuits (including
 * hairpins, chicanes, banked bowls, and the Ring of Eight bridge crossover).
 */
export class TrackBotDriver {
  private readonly circuit: CompiledTrackCircuit;
  private readonly difficulty: BotDifficulty;
  private readonly preferredLaneMeters: number;

  constructor(
    circuit: CompiledTrackCircuit,
    difficulty: BotDifficulty = 'hard',
    preferredLaneMeters = 0
  ) {
    this.circuit = circuit;
    this.difficulty = difficulty;
    this.preferredLaneMeters = preferredLaneMeters;
  }

  public computeInput(vehicle: RaycastVehicleEngine): VehicleControlInput {
    const samples = this.circuit.samples;
    const count = samples.length;
    const spacing = this.circuit.sampleSpacingMeters;
    const currentIdx = vehicle.nearestSampleIndex;
    const speed = Math.max(0, vehicle.forwardSpeedMps);

    // Dynamic lookahead distance scales with speed (10 m in hairpins -> 34 m at 300 km/h)
    const lookaheadMeters = THREE.MathUtils.clamp(9.5 + speed * 0.28, 10, 34);
    const lookaheadSamples = Math.max(2, Math.round(lookaheadMeters / spacing));
    const targetIdx = (currentIdx + lookaheadSamples) % count;
    const targetSample = samples[targetIdx];

    // Gentle outside-inside racing line bias based on upcoming curvature
    const maxOffset = Math.max(0.8, targetSample.width * 0.28);
    const apexBias = THREE.MathUtils.clamp(
      targetSample.curvature * 140,
      -maxOffset * 0.55,
      maxOffset * 0.55
    );
    const desiredLateral = THREE.MathUtils.clamp(
      this.preferredLaneMeters + apexBias,
      -maxOffset,
      maxOffset
    );

    _botTarget
      .copy(targetSample.position)
      .addScaledVector(targetSample.binormal, desiredLateral);

    // Angle from car heading (-Z forward) to lookahead target point
    const dx = _botTarget.x - vehicle.position.x;
    const dz = _botTarget.z - vehicle.position.z;
    const targetHeading = Math.atan2(-dx, -dz);
    let headingError = targetHeading - vehicle.headingRad;
    while (headingError > Math.PI) headingError -= Math.PI * 2;
    while (headingError < -Math.PI) headingError += Math.PI * 2;

    const steerGain = speed < 22 ? 2.4 : 2.1;
    const steer = THREE.MathUtils.clamp(headingError * steerGain, -1, 1);

    // Look ahead for minimum safe speed across the braking horizon
    const speedScale = DIFFICULTY_SPEED_SCALE[this.difficulty];
    const checkHorizonSamples = Math.max(
      4,
      Math.round(THREE.MathUtils.clamp(12 + speed * 0.5, 12, 55) / spacing)
    );
    let minTargetSpeed = samples[currentIdx].recommendedSpeedMps;
    for (let s = 1; s <= checkHorizonSamples; s += 2) {
      const idx = (currentIdx + s) % count;
      const v = samples[idx].recommendedSpeedMps;
      if (v < minTargetSpeed) minTargetSpeed = v;
    }

    // Slow slightly if heading error is large (e.g. tight hairpin recovery)
    const errorPenalty = Math.max(0.55, 1 - Math.abs(headingError) * 0.55);
    const desiredSpeed = minTargetSpeed * speedScale * errorPenalty;

    let throttle = 0;
    let brake = 0;
    let boost = false;

    if (speed > desiredSpeed + 2.5) {
      brake = THREE.MathUtils.clamp((speed - desiredSpeed) / 14, 0.15, 1.0);
      throttle = 0;
    } else if (speed > desiredSpeed - 1.5) {
      throttle = 0.45;
      brake = 0;
    } else {
      throttle = 1.0;
      brake = 0;
      // Use DRS/boost on straights when hard/medium bot has energy
      if (
        this.difficulty !== 'easy' &&
        Math.abs(headingError) < 0.08 &&
        minTargetSpeed > 75 &&
        vehicle.boostCharge > 0.35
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
  readonly maxSpeedKmh: number;
  readonly wallHits: number;
  readonly autoResets: number;
}

/**
 * Runs a fast deterministic headless 1-lap simulation with `TrackBotDriver`
 * to verify circuit drivability and calibrate medal times.
 */
export function simulateBotLap(
  circuit: CompiledTrackCircuit,
  difficulty: BotDifficulty = 'hard',
  maxSimSeconds = 180
): BotLapSimulationResult {
  let autoResets = 0;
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

  const bot = new TrackBotDriver(circuit, difficulty, 0);
  const maxSteps = Math.round(maxSimSeconds / VEHICLE_FIXED_DT);
  let maxSpeedMps = 0;
  let wallHits = 0;
  let wallCooldown = 0;

  for (let step = 0; step < maxSteps; step++) {
    const input = bot.computeInput(engine);
    engine.stepFixed(input, VEHICLE_FIXED_DT);
    if (engine.forwardSpeedMps > maxSpeedMps) {
      maxSpeedMps = engine.forwardSpeedMps;
    }
    if (wallCooldown > 0) wallCooldown -= 1;
    if (engine.wallImpactIntensity > 0.15 && wallCooldown === 0) {
      wallHits += 1;
      wallCooldown = 30;
    }
    if (engine.finished) {
      return {
        completed: true,
        lapTimeMs: engine.lastLapMs ?? engine.finishTimeMs,
        maxSpeedKmh: Math.round(maxSpeedMps * 3.6),
        wallHits,
        autoResets,
      };
    }
  }

  return {
    completed: false,
    lapTimeMs: null,
    maxSpeedKmh: Math.round(maxSpeedMps * 3.6),
    wallHits,
    autoResets,
  };
}
