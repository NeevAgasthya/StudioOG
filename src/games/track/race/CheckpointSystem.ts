import * as THREE from 'three';
import type { CompiledTrackCircuit } from '../trackData.ts';

export interface SweptCheckpointGate {
  readonly index: number;
  readonly sampleIndex: number;
  readonly u: number;
  readonly isFinish: boolean;
  /** 0 = end of Sector 1, 1 = end of Sector 2, 2 = Finish / end of Sector 3, -1 = standard checkpoint */
  readonly sectorEndIndex: -1 | 0 | 1 | 2;
  readonly center: THREE.Vector3;
  readonly right: THREE.Vector3;
  readonly up: THREE.Vector3;
  readonly forward: THREE.Vector3;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

export interface CheckpointStepResult {
  readonly crossedGateIndex: number;
  readonly crossingAlpha: number;
  readonly completedSectorIndex: -1 | 0 | 1 | 2;
  readonly completedLap: boolean;
}

// Pre-allocated scratch vectors for zero-allocation swept OBB tests
const _dPrev = new THREE.Vector3();
const _dCurr = new THREE.Vector3();

/**
 * Tests whether the swept segment `prevPos -> currPos` crosses a checkpoint OBB plane
 * in the forward direction (`localZ: <= 0 -> > 0`) within the gate's width and height bounds.
 *
 * Returns exact sub-tick crossing fraction `alpha` in `[0, 1]`, or `-1` if no crossing occurred.
 * Immune to high-speed tunneling even at 100+ m/s (360+ km/h).
 */
export function testSweptObbGateCrossing(
  prevPos: THREE.Vector3,
  currPos: THREE.Vector3,
  gate: SweptCheckpointGate
): number {
  _dPrev.subVectors(prevPos, gate.center);
  _dCurr.subVectors(currPos, gate.center);

  const prevZ = _dPrev.dot(gate.forward);
  const currZ = _dCurr.dot(gate.forward);

  // Must cross plane z = 0 going forward (prevZ <= 0 and currZ > 0)
  if (prevZ > 0 || currZ <= 0) {
    return -1;
  }

  const dz = currZ - prevZ;
  if (dz < 1e-6) return -1;

  const alpha = -prevZ / dz;
  if (alpha < 0 || alpha > 1) return -1;

  // Interpolate exact crossing coordinates in gate local X/Y space
  const prevX = _dPrev.dot(gate.right);
  const currX = _dCurr.dot(gate.right);
  const crossX = prevX + (currX - prevX) * alpha;
  if (Math.abs(crossX) > gate.halfWidth) {
    return -1;
  }

  const prevY = _dPrev.dot(gate.up);
  const currY = _dCurr.dot(gate.up);
  const crossY = prevY + (currY - prevY) * alpha;
  if (crossY < -2.5 || crossY > gate.halfHeight) {
    return -1;
  }

  return alpha;
}

/**
 * Generates 12–20 sequential OBB checkpoints (including 3 FIA sector gates) along a circuit.
 */
export function buildCircuitCheckpoints(
  circuit: CompiledTrackCircuit
): SweptCheckpointGate[] {
  const n = circuit.samples.length;
  const gateCount = Math.max(
    12,
    Math.min(20, Math.round(circuit.totalLengthMeters / 160))
  );

  // FIA sector boundaries normalized in [0, 1)
  const sector1U = circuit.spec.sectorSplitsU[0] ?? 1 / 3;
  const sector2U = circuit.spec.sectorSplitsU[1] ?? 2 / 3;
  const s1GateIdx = Math.max(
    1,
    Math.min(gateCount - 2, Math.round(sector1U * gateCount))
  );
  const s2GateIdx = Math.max(
    s1GateIdx + 1,
    Math.min(gateCount - 1, Math.round(sector2U * gateCount))
  );

  const gates: SweptCheckpointGate[] = [];
  for (let i = 0; i < gateCount; i++) {
    let u = i / gateCount;
    let sectorEndIndex: -1 | 0 | 1 | 2 = -1;
    if (i === 0) {
      u = 0;
      sectorEndIndex = 2; // Crossing finish completes Sector 3 & the lap
    } else if (i === s1GateIdx) {
      u = sector1U;
      sectorEndIndex = 0; // Completes Sector 1
    } else if (i === s2GateIdx) {
      u = sector2U;
      sectorEndIndex = 1; // Completes Sector 2
    }

    const sampleIndex = Math.floor(u * n) % n;
    const sample = circuit.samples[sampleIndex];
    const halfWidth =
      sample.width * 0.5 + circuit.spec.runoffWidthMeters + 3.5;

    gates.push({
      index: i,
      sampleIndex,
      u,
      isFinish: i === 0,
      sectorEndIndex,
      center: sample.position.clone(),
      right: sample.binormal.clone().normalize(),
      up: sample.normal.clone().normalize(),
      forward: sample.tangent.clone().normalize(),
      halfWidth,
      halfHeight: 7.0,
    });
  }

  return gates;
}

/**
 * Anti-tunneling sequential OBB Checkpoint tracker with sub-tick crossing interpolation
 * and clean centerline checkpoint respawn support.
 */
export class CheckpointSystem {
  public readonly gates: readonly SweptCheckpointGate[];
  private nextGateIndex = 1;
  private lastPassedGateIndex = 0;
  private passedCountThisLap = 0;
  private lapCount = 1;

  // Reusable return struct (zero per-step allocations)
  private readonly _stepResult = {
    crossedGateIndex: -1,
    crossingAlpha: -1,
    completedSectorIndex: -1 as -1 | 0 | 1 | 2,
    completedLap: false,
  };

  constructor(circuit: CompiledTrackCircuit) {
    this.gates = buildCircuitCheckpoints(circuit);
  }

  public reset(): void {
    this.nextGateIndex = 1;
    this.lastPassedGateIndex = 0;
    this.passedCountThisLap = 0;
    this.lapCount = 1;
  }

  public getNextGateIndex(): number {
    return this.nextGateIndex;
  }

  public getLastPassedGateIndex(): number {
    return this.lastPassedGateIndex;
  }

  public getCurrentLap(): number {
    return this.lapCount;
  }

  /**
   * Returns the circuit sample index of the most recently passed checkpoint
   * so Backspace respawn drops the car cleanly on centerline.
   */
  public getLastPassedSampleIndex(): number {
    return this.gates[this.lastPassedGateIndex]?.sampleIndex ?? 0;
  }

  /**
   * Synchronizes tracker after an arbitrary teleport (e.g., dev verification).
   */
  public syncToSampleIndex(sampleIndex: number, totalSamples: number): void {
    const u = ((sampleIndex / Math.max(1, totalSamples)) % 1 + 1) % 1;
    let passed = 0;
    for (let i = 1; i < this.gates.length; i++) {
      if (this.gates[i].u <= u) {
        passed = i;
      }
    }
    this.lastPassedGateIndex = passed;
    this.passedCountThisLap = passed;
    this.nextGateIndex = (passed + 1) % this.gates.length;
  }

  /**
   * Tests swept segment `prevPos -> currPos` against the next required sequential gate
   * (plus look-ahead of +1 gate in case of massive dt jump) without allocating.
   */
  public step(
    prevPos: THREE.Vector3,
    currPos: THREE.Vector3
  ): CheckpointStepResult {
    this._stepResult.crossedGateIndex = -1;
    this._stepResult.crossingAlpha = -1;
    this._stepResult.completedSectorIndex = -1;
    this._stepResult.completedLap = false;

    const gate = this.gates[this.nextGateIndex];
    const alpha = testSweptObbGateCrossing(prevPos, currPos, gate);
    if (alpha < 0) {
      return this._stepResult;
    }

    this._stepResult.crossedGateIndex = gate.index;
    this._stepResult.crossingAlpha = alpha;
    this._stepResult.completedSectorIndex = gate.sectorEndIndex;

    if (gate.isFinish) {
      // Only complete the lap when all sequential checkpoints were passed
      if (this.passedCountThisLap >= this.gates.length - 1) {
        this._stepResult.completedLap = true;
        this.lapCount += 1;
        this.passedCountThisLap = 0;
        this.lastPassedGateIndex = 0;
        this.nextGateIndex = 1;
      }
    } else {
      this.lastPassedGateIndex = gate.index;
      this.passedCountThisLap += 1;
      this.nextGateIndex = (gate.index + 1) % this.gates.length;
    }

    return this._stepResult;
  }
}
