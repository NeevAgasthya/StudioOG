import * as THREE from 'three';
import {
  CIRCUIT_BLUEPRINTS,
  type CircuitBlueprint,
  type CircuitControlPoint3D,
  type CircuitRunoffType,
  type NamedCorner,
  type SectionTagSpan,
  type TrackBiomeId,
  type TrackSectionTag,
  type TrackTimeOfDay,
} from '../../shared/circuitBlueprints.ts';
import {
  compileTrk1ToTrackSpec,
  decodeTrk1ShareCode,
  TRK1_PREFIX,
} from '../../shared/trkCodec.ts';

export type {
  CircuitBlueprint,
  CircuitControlPoint3D,
  CircuitRunoffType,
  NamedCorner,
  TrackBiomeId,
  TrackSectionTag,
  TrackTimeOfDay,
};

export type OfficialTrackSpec = CircuitBlueprint;

export type TrackSurfaceType = 'asphalt' | 'gravel' | 'dirt' | 'boost' | 'offtrack';

export interface TrackBiomePalette {
  readonly id: TrackBiomeId;
  readonly label: string;
  readonly groundHex: string;
  readonly groundSecondaryHex: string;
  readonly cliffHex: string;
  readonly asphaltHex: string;
  readonly runoffHex: string;
  readonly gravelHex: string;
  readonly curbPrimaryHex: string;
  readonly curbSecondaryHex: string;
  readonly foliagePrimaryHex: string;
  readonly foliageSecondaryHex: string;
  readonly rockHex: string;
  readonly horizonHex: string;
  readonly seaHex: string;
}

export interface TimeOfDayLightingPreset {
  readonly id: TrackTimeOfDay;
  readonly label: string;
  readonly skyZenithHex: string;
  readonly skyHorizonHex: string;
  readonly skySunGlowHex: string;
  readonly fogHex: string;
  readonly sunColorHex: string;
  readonly sunIntensity: number;
  readonly sunElevationDeg: number;
  readonly sunAzimuthDeg: number;
  readonly hemiSkyHex: string;
  readonly hemiGroundHex: string;
  readonly hemiIntensity: number;
  readonly ambientIntensity: number;
  readonly lampsActive: boolean;
  readonly cloudOpacity: number;
}

export const TRACK_BIOMES: Readonly<Record<TrackBiomeId, TrackBiomePalette>> = {
  alpine: {
    id: 'alpine',
    label: 'Alpine Highlands',
    groundHex: '#4A6E43',
    groundSecondaryHex: '#3C5B38',
    cliffHex: '#7A7E85',
    asphaltHex: '#323438',
    runoffHex: '#4B555E',
    gravelHex: '#B6AE9C',
    curbPrimaryHex: '#D93B30',
    curbSecondaryHex: '#F4F2EC',
    foliagePrimaryHex: '#264A32',
    foliageSecondaryHex: '#356042',
    rockHex: '#787C82',
    horizonHex: '#5B6D7D',
    seaHex: '#2E6288',
  },
  forest: {
    id: 'forest',
    label: 'Parkland Forest',
    groundHex: '#3E6B38',
    groundSecondaryHex: '#2F572C',
    cliffHex: '#6A6962',
    asphaltHex: '#333539',
    runoffHex: '#4A5259',
    gravelHex: '#BEB5A2',
    curbPrimaryHex: '#D8382F',
    curbSecondaryHex: '#F6F4EF',
    foliagePrimaryHex: '#1F4B2C',
    foliageSecondaryHex: '#2E643B',
    rockHex: '#6F726C',
    horizonHex: '#455F4E',
    seaHex: '#2B5E7E',
  },
  coastal: {
    id: 'coastal',
    label: 'Coastal Dunes & Marina',
    groundHex: '#9C9666',
    groundSecondaryHex: '#6C7D4C',
    cliffHex: '#9F8F78',
    asphaltHex: '#35373C',
    runoffHex: '#4E5860',
    gravelHex: '#D2C29E',
    curbPrimaryHex: '#E0482C',
    curbSecondaryHex: '#F7F5F0',
    foliagePrimaryHex: '#3C6239',
    foliageSecondaryHex: '#5A7B46',
    rockHex: '#9A8B76',
    horizonHex: '#6E8291',
    seaHex: '#1C6C96',
  },
  desert: {
    id: 'desert',
    label: 'Red Mesa & Oasis',
    groundHex: '#C28A5B',
    groundSecondaryHex: '#A76D45',
    cliffHex: '#8E4E34',
    asphaltHex: '#343336',
    runoffHex: '#2E5E7C',
    gravelHex: '#D4B78C',
    curbPrimaryHex: '#D84E2A',
    curbSecondaryHex: '#F6F0E6',
    foliagePrimaryHex: '#5C6F3B',
    foliageSecondaryHex: '#758749',
    rockHex: '#9E583A',
    horizonHex: '#9B6F56',
    seaHex: '#1E6F8C',
  },
  nordic: {
    id: 'nordic',
    label: 'Nordic Park & Speedway',
    groundHex: '#567554',
    groundSecondaryHex: '#7D968A',
    cliffHex: '#687480',
    asphaltHex: '#30343B',
    runoffHex: '#4A5564',
    gravelHex: '#C4C2BA',
    curbPrimaryHex: '#2468B5',
    curbSecondaryHex: '#F5F7FA',
    foliagePrimaryHex: '#1E4037',
    foliageSecondaryHex: '#2E564B',
    rockHex: '#636E7A',
    horizonHex: '#5A6E82',
    seaHex: '#2A597D',
  },
  urban: {
    id: 'urban',
    label: 'City Street Circuit',
    groundHex: '#4A4E54',
    groundSecondaryHex: '#393D43',
    cliffHex: '#5A5F66',
    asphaltHex: '#2D3036',
    runoffHex: '#3C424A',
    gravelHex: '#9C9A94',
    curbPrimaryHex: '#E03E36',
    curbSecondaryHex: '#F5F5F7',
    foliagePrimaryHex: '#2B5336',
    foliageSecondaryHex: '#3D6C47',
    rockHex: '#5B6068',
    horizonHex: '#3D4654',
    seaHex: '#1E4C6E',
  },
  twilight: {
    id: 'twilight',
    label: 'Twilight Viaduct',
    groundHex: '#2C3832',
    groundSecondaryHex: '#212B26',
    cliffHex: '#48505A',
    asphaltHex: '#2C2F35',
    runoffHex: '#3B424D',
    gravelHex: '#8E8B84',
    curbPrimaryHex: '#E47428',
    curbSecondaryHex: '#EFECE6',
    foliagePrimaryHex: '#1D362B',
    foliageSecondaryHex: '#2A4A3B',
    rockHex: '#4D545E',
    horizonHex: '#323E52',
    seaHex: '#1A3550',
  },
};

export const TIME_OF_DAY_LIGHTING: Readonly<
  Record<TrackTimeOfDay, TimeOfDayLightingPreset>
> = {
  morning: {
    id: 'morning',
    label: 'Morning Sun',
    skyZenithHex: '#4A88C7',
    skyHorizonHex: '#DCEAF5',
    skySunGlowHex: '#FFF0C9',
    fogHex: '#D5E4F0',
    sunColorHex: '#FFF3D6',
    sunIntensity: 2.35,
    sunElevationDeg: 28,
    sunAzimuthDeg: 65,
    hemiSkyHex: '#C2DDF4',
    hemiGroundHex: '#4B5E47',
    hemiIntensity: 0.9,
    ambientIntensity: 0.35,
    lampsActive: false,
    cloudOpacity: 0.72,
  },
  noon: {
    id: 'noon',
    label: 'Bright Midday',
    skyZenithHex: '#2C75C8',
    skyHorizonHex: '#CBE2F6',
    skySunGlowHex: '#FFFBE8',
    fogHex: '#C8DFF2',
    sunColorHex: '#FFFDF5',
    sunIntensity: 2.6,
    sunElevationDeg: 58,
    sunAzimuthDeg: 135,
    hemiSkyHex: '#B6D6F2',
    hemiGroundHex: '#4D5C43',
    hemiIntensity: 0.95,
    ambientIntensity: 0.38,
    lampsActive: false,
    cloudOpacity: 0.65,
  },
  overcast: {
    id: 'overcast',
    label: 'Overcast Crisp',
    skyZenithHex: '#7A8E9F',
    skyHorizonHex: '#CFD8E0',
    skySunGlowHex: '#EAEFF2',
    fogHex: '#C6D1DA',
    sunColorHex: '#EFF4F8',
    sunIntensity: 1.75,
    sunElevationDeg: 44,
    sunAzimuthDeg: 110,
    hemiSkyHex: '#C7D3DC',
    hemiGroundHex: '#4A554A',
    hemiIntensity: 1.15,
    ambientIntensity: 0.48,
    lampsActive: false,
    cloudOpacity: 0.9,
  },
  golden_hour: {
    id: 'golden_hour',
    label: 'Golden Hour',
    skyZenithHex: '#3B6EA8',
    skyHorizonHex: '#F5C496',
    skySunGlowHex: '#FFE0A3',
    fogHex: '#E6BEA0',
    sunColorHex: '#FFD294',
    sunIntensity: 2.45,
    sunElevationDeg: 16,
    sunAzimuthDeg: 245,
    hemiSkyHex: '#F4C9A4',
    hemiGroundHex: '#594538',
    hemiIntensity: 0.85,
    ambientIntensity: 0.34,
    lampsActive: false,
    cloudOpacity: 0.7,
  },
  dusk: {
    id: 'dusk',
    label: 'Twilight Dusk',
    skyZenithHex: '#182442',
    skyHorizonHex: '#CE7862',
    skySunGlowHex: '#FF9E6E',
    fogHex: '#5B4A62',
    sunColorHex: '#FFB085',
    sunIntensity: 1.75,
    sunElevationDeg: 14,
    sunAzimuthDeg: 265,
    hemiSkyHex: '#8E82AA',
    hemiGroundHex: '#353844',
    hemiIntensity: 1.05,
    ambientIntensity: 0.4,
    lampsActive: true,
    cloudOpacity: 0.55,
  },
  night: {
    id: 'night',
    label: 'Night Floodlit',
    skyZenithHex: '#060A16',
    skyHorizonHex: '#15223B',
    skySunGlowHex: '#283F66',
    fogHex: '#111A2E',
    sunColorHex: '#B6D0F5',
    sunIntensity: 1.45,
    sunElevationDeg: 46,
    sunAzimuthDeg: 210,
    hemiSkyHex: '#627FA8',
    hemiGroundHex: '#2A3346',
    hemiIntensity: 1.15,
    ambientIntensity: 0.5,
    lampsActive: true,
    cloudOpacity: 0.22,
  },
};

export const OFFICIAL_TRACKS: readonly CircuitBlueprint[] = CIRCUIT_BLUEPRINTS;

export function getOfficialTrackById(trackId: string): CircuitBlueprint {
  if (trackId.startsWith(TRK1_PREFIX)) {
    const decoded = decodeTrk1ShareCode(trackId);
    if (decoded.ok) {
      return compileTrk1ToTrackSpec(decoded.blueprint, trackId);
    }
  }
  return (
    OFFICIAL_TRACKS.find((t) => t.id === trackId) ?? OFFICIAL_TRACKS[0]
  );
}

export interface TrackSampleFrame {
  readonly index: number;
  readonly u: number;
  readonly distanceAlongTrack: number;
  readonly position: THREE.Vector3;
  readonly tangent: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly binormal: THREE.Vector3;
  readonly width: number;
  readonly leftWidth: number;
  readonly rightWidth: number;
  readonly bankRad: number;
  /** Signed horizontal curvature kappa (rad/m): > 0 = turning right, < 0 = turning left */
  readonly curvature: number;
  /** Target safe cornering speed (m/s) used by AI bots, racing line, and brake assist */
  readonly recommendedSpeedMps: number;
  readonly surface: TrackSurfaceType;
  readonly runoffType: CircuitRunoffType;
  readonly sectorIndex: 0 | 1 | 2;
  readonly hasKerbLeft: boolean;
  readonly hasKerbRight: boolean;
  readonly gravelSide: -1 | 0 | 1 | null;
  readonly isTunnel: boolean;
  readonly isBridge: boolean;
  readonly isChicane: boolean;
}

export interface TrackCheckpointGate {
  readonly index: number;
  readonly isStartFinish: boolean;
  readonly sampleIndex: number;
  readonly u: number;
  readonly position: THREE.Vector3;
  readonly forward: THREE.Vector3;
  readonly right: THREE.Vector3;
  readonly up: THREE.Vector3;
  readonly width: number;
}

export interface CompiledTrackCircuit {
  readonly spec: CircuitBlueprint;
  readonly biome: TrackBiomePalette;
  readonly lighting: TimeOfDayLightingPreset;
  readonly totalLengthMeters: number;
  readonly sampleSpacingMeters: number;
  readonly loopClosureGapMeters: number;
  readonly roadWidth: number;
  readonly elevationMinMeters: number;
  readonly elevationMaxMeters: number;
  readonly maxSlopePercent: number;
  readonly bounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
  readonly sectorSampleIndices: readonly [number, number];
  readonly samples: readonly TrackSampleFrame[];
  readonly checkpoints: readonly TrackCheckpointGate[];
}

function wrap01(u: number): number {
  const m = u % 1;
  return m < 0 ? m + 1 : m;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function circularDeltaU(a: number, b: number): number {
  let d = a - b;
  if (d > 0.5) d -= 1;
  if (d < -0.5) d += 1;
  return d;
}

function isUInSpan(uRaw: number, startU: number, endU: number): boolean {
  const u = wrap01(uRaw);
  if (startU <= endU) {
    return u >= startU && u <= endU;
  }
  return u >= startU || u <= endU;
}

function findSpanTag(
  spans: readonly SectionTagSpan[],
  u: number,
  tag: TrackSectionTag
): SectionTagSpan | null {
  for (const sp of spans) {
    if (sp.tag === tag && isUInSpan(u, sp.startU, sp.endU)) {
      return sp;
    }
  }
  return null;
}

interface ControlPointAttributeSample {
  readonly leftWidth: number;
  readonly rightWidth: number;
  readonly bankDeg: number;
  readonly runoffType: CircuitRunoffType;
}

/**
 * Evaluates smoothly interpolated per-control-point scalar attributes (widths, bankDeg, runoffType)
 * along a closed circuit parameterized by arc-length fraction u in [0, 1).
 */
function sampleControlPointAttributesAtU(
  cps: readonly CircuitControlPoint3D[],
  cpU: readonly number[],
  uRaw: number
): ControlPointAttributeSample {
  const n = cps.length;
  const u = wrap01(uRaw);
  for (let i = 0; i < n; i++) {
    const u0 = cpU[i];
    const u1 = cpU[i + 1];
    if (u >= u0 && u <= u1) {
      const t = smoothstep(u0, u1, u);
      const a = cps[i];
      const b = cps[(i + 1) % n];
      return {
        leftWidth: a.leftWidthM + (b.leftWidthM - a.leftWidthM) * t,
        rightWidth: a.rightWidthM + (b.rightWidthM - a.rightWidthM) * t,
        bankDeg: a.bankDeg + (b.bankDeg - a.bankDeg) * t,
        runoffType: t < 0.5 ? a.runoffType : b.runoffType,
      };
    }
  }
  const first = cps[0];
  return {
    leftWidth: first.leftWidthM,
    rightWidth: first.rightWidthM,
    bankDeg: first.bankDeg,
    runoffType: first.runoffType,
  };
}

/**
 * Smoothly clamps longitudinal elevation grade across a closed loop so every segment
 * strictly obeys |dy / horiz| <= maxGradeRatio (default 0.114 => < 12%), while preserving
 * gradual elevation profiles (such as Mie Figure-Eight's 11 m overpass bridge).
 */
function clampClosedElevationGrades(
  positions: THREE.Vector3[],
  maxGradeRatio = 0.114
): void {
  const n = positions.length;
  if (n < 3) return;

  const horizDist = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = positions[i];
    const b = positions[(i + 1) % n];
    horizDist[i] = Math.max(0.25, Math.hypot(b.x - a.x, b.z - a.z));
  }

  // Exact O(N) periodic Lipschitz projection:
  // Upper envelope yUp satisfies |yUp[i+1] - yUp[i]| <= maxDy (clamping peaks down)
  // Lower envelope yLow satisfies |yLow[i+1] - yLow[i]| <= maxDy (lifting troughs up)
  // Their midpoint 0.5 * (yUp + yLow) mathematically guarantees |y[i+1] - y[i]| <= maxDy
  // everywhere while preserving mean elevation and leaving gentle sections untouched.
  const yUp = new Float64Array(n);
  const yLow = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    yUp[i] = positions[i].y;
    yLow[i] = positions[i].y;
  }

  for (let wrap = 0; wrap < 2; wrap++) {
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const maxDy = horizDist[i] * maxGradeRatio;
      if (yUp[next] > yUp[i] + maxDy) yUp[next] = yUp[i] + maxDy;
      if (yLow[next] < yLow[i] - maxDy) yLow[next] = yLow[i] - maxDy;
    }
    for (let i = n - 1; i >= 0; i--) {
      const next = (i + 1) % n;
      const maxDy = horizDist[i] * maxGradeRatio;
      if (yUp[i] > yUp[next] + maxDy) yUp[i] = yUp[next] + maxDy;
      if (yLow[i] < yLow[next] - maxDy) yLow[i] = yLow[next] - maxDy;
    }
  }

  for (let i = 0; i < n; i++) {
    positions[i].y = 0.5 * (yUp[i] + yLow[i]);
  }

  // Light 2-pass Laplacian smoothing near grade-clamped crests/dips for C1 vertical comfort
  const tmpY = new Float64Array(n);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const prev = positions[(i - 1 + n) % n];
      const curr = positions[i];
      const next = positions[(i + 1) % n];
      const gPrev = Math.abs(curr.y - prev.y) / horizDist[(i - 1 + n) % n];
      const gNext = Math.abs(next.y - curr.y) / horizDist[i];
      if (gPrev > maxGradeRatio * 0.85 || gNext > maxGradeRatio * 0.85) {
        tmpY[i] = prev.y * 0.25 + curr.y * 0.5 + next.y * 0.25;
      } else {
        tmpY[i] = curr.y;
      }
    }
    for (let i = 0; i < n; i++) {
      positions[i].y = tmpY[i];
    }
  }
}

/**
 * Builds an explicit twist-free closed Bishop / parallel-transport frame sequence
 * around a closed 3D spline, distributes any holonomy loop-closure twist uniformly,
 * and returns orthonormal unbanked (right, up) basis vectors for every sample.
 */
function computeClosedBishopFrames(
  tangents: readonly THREE.Vector3[]
): { readonly baseRights: THREE.Vector3[]; readonly baseUps: THREE.Vector3[] } {
  const n = tangents.length;
  const worldUp = new THREE.Vector3(0, 1, 0);

  // Initialize sample 0 aligned cleanly to gravity horizon
  const t0 = tangents[0];
  const r0 = new THREE.Vector3().crossVectors(t0, worldUp);
  if (r0.lengthSq() < 1e-6) {
    r0.set(1, 0, 0);
  } else {
    r0.normalize();
  }
  const u0 = new THREE.Vector3().crossVectors(r0, t0).normalize();

  const transportedUps: THREE.Vector3[] = new Array(n);
  transportedUps[0] = u0.clone();

  const stepQuat = new THREE.Quaternion();
  const prevUp = u0.clone();

  for (let i = 1; i < n; i++) {
    const tPrev = tangents[i - 1];
    const tCurr = tangents[i];
    stepQuat.setFromUnitVectors(tPrev, tCurr);
    const nextUp = prevUp.clone().applyQuaternion(stepQuat);
    // Re-orthogonalize against tCurr
    nextUp.addScaledVector(tCurr, -nextUp.dot(tCurr)).normalize();
    transportedUps[i] = nextUp;
    prevUp.copy(nextUp);
  }

  // Parallel-transport final step (n-1 -> 0) to measure closed-loop holonomy twist error
  stepQuat.setFromUnitVectors(tangents[n - 1], t0);
  const closingUp = prevUp.clone().applyQuaternion(stepQuat);
  closingUp.addScaledVector(t0, -closingUp.dot(t0)).normalize();

  const crossErr = new THREE.Vector3().crossVectors(closingUp, u0);
  const sinErr = crossErr.dot(t0);
  const cosErr = THREE.MathUtils.clamp(closingUp.dot(u0), -1, 1);
  const totalTwistError = Math.atan2(sinErr, cosErr);

  // Distribute holonomy error smoothly around the closed loop AND reconcile residual
  // roll with projected gravity horizon so unbanked roads remain level without twist flips.
  const baseRights: THREE.Vector3[] = new Array(n);
  const baseUps: THREE.Vector3[] = new Array(n);
  const rotQuat = new THREE.Quaternion();
  const horizonProjUp = new THREE.Vector3();
  const twistCross = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    const tCurr = tangents[i];
    const frac = i / n;
    rotQuat.setFromAxisAngle(tCurr, totalTwistError * frac);
    const bishopUp = transportedUps[i].clone().applyQuaternion(rotQuat).normalize();

    // Horizon-level reference (guaranteed well-defined since grade <= 12%)
    horizonProjUp
      .copy(worldUp)
      .addScaledVector(tCurr, -worldUp.dot(tCurr))
      .normalize();

    // Measure roll angle from bishopUp to horizonProjUp around tCurr and remove horizon drift
    twistCross.crossVectors(bishopUp, horizonProjUp);
    const rollToHorizon = Math.atan2(
      twistCross.dot(tCurr),
      THREE.MathUtils.clamp(bishopUp.dot(horizonProjUp), -1, 1)
    );
    rotQuat.setFromAxisAngle(tCurr, rollToHorizon);
    const up = bishopUp.applyQuaternion(rotQuat).normalize();
    const right = new THREE.Vector3().crossVectors(tCurr, up).normalize();
    // Re-ensure strict right-handed orthogonality: up = right x tangent
    up.crossVectors(right, tCurr).normalize();

    baseRights[i] = right;
    baseUps[i] = up;
  }

  return { baseRights, baseUps };
}

/**
 * Compiles a `CircuitBlueprint` into an arc-length-resampled (default 3.0 m spacing) closed spline
 * with clamped elevation grades (<= 12%), closed Bishop / parallel-transport frames,
 * variable left/right track widths, smooth cross-slope banking, apex/exit kerbs,
 * checkpoints every ~250 m, and 3 FIA sector splits.
 */
export function compileTrackCircuit(
  spec: CircuitBlueprint,
  targetSpacingMeters = 3.0
): CompiledTrackCircuit {
  const cps = spec.controlPoints3D;

  // Step 1: Build closed centripetal 3D Catmull-Rom curve from controlPoints3D
  const cpVectors = cps.map((cp) => new THREE.Vector3(cp.x, cp.y, cp.z));
  const curve3D = new THREE.CatmullRomCurve3(cpVectors, true, 'centripetal', 0.5);
  curve3D.arcLengthDivisions = Math.max(1200, cps.length * 64);

  const rawLength = curve3D.getLength();
  const spacing = Math.max(1.2, Math.min(6.0, targetSpacingMeters));
  const sampleCount = Math.max(180, Math.round(rawLength / spacing));

  // Verify mathematical closed-loop continuity at the Catmull-Rom seam
  const seamStart = curve3D.getPointAt(0);
  const seamEnd = curve3D.getPointAt(1);
  const loopClosureGapMeters = seamStart.distanceTo(seamEnd);

  // Precompute normalized arc-length parameter of each control point for scalar attribute lookup
  const cpU: number[] = [0];
  let cpCum = 0;
  for (let i = 0; i < cps.length; i++) {
    const a = cps[i];
    const b = cps[(i + 1) % cps.length];
    cpCum += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    cpU.push(cpCum);
  }
  const safeCpTotal = Math.max(1, cpCum);
  for (let i = 0; i < cpU.length; i++) {
    cpU[i] /= safeCpTotal;
  }

  // Step 2: Uniform arc-length resampling + per-sample left/right widths, bankDeg, runoffType
  const positions: THREE.Vector3[] = new Array(sampleCount);
  const leftWidths: number[] = new Array(sampleCount);
  const rightWidths: number[] = new Array(sampleCount);
  const targetBankDegs: number[] = new Array(sampleCount);
  const runoffTypes: CircuitRunoffType[] = new Array(sampleCount);

  for (let i = 0; i < sampleCount; i++) {
    const u = i / sampleCount;
    positions[i] = curve3D.getPointAt(u);
    const attrs = sampleControlPointAttributesAtU(cps, cpU, u);
    leftWidths[i] = Math.max(4.5, attrs.leftWidth);
    rightWidths[i] = Math.max(4.5, attrs.rightWidth);
    targetBankDegs[i] = attrs.bankDeg;
    runoffTypes[i] = attrs.runoffType;
  }

  // Step 3: Enforce smooth longitudinal grade <= 12% across the closed loop
  clampClosedElevationGrades(positions, 0.114);

  let elevationMinMeters = Infinity;
  let elevationMaxMeters = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < sampleCount; i++) {
    const pt = positions[i];
    if (pt.y < elevationMinMeters) elevationMinMeters = pt.y;
    if (pt.y > elevationMaxMeters) elevationMaxMeters = pt.y;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }

  // Step 4: Compute true 3D cumulative arc lengths, 3D tangents, and max slope
  const cumDist: number[] = new Array(sampleCount);
  let totalLengthMeters = 0;
  let maxSlopePercent = 0;
  for (let i = 0; i < sampleCount; i++) {
    cumDist[i] = totalLengthMeters;
    const p0 = positions[i];
    const p1 = positions[(i + 1) % sampleCount];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const dz = p1.z - p0.z;
    const horiz = Math.hypot(dx, dz);
    const segLen = Math.hypot(horiz, dy);
    totalLengthMeters += segLen;
    if (horiz > 0.1) {
      const slopePct = (Math.abs(dy) / horiz) * 100;
      if (slopePct > maxSlopePercent) maxSlopePercent = slopePct;
    }
  }
  const sampleSpacingMeters = totalLengthMeters / sampleCount;

  const tangents: THREE.Vector3[] = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const prev = positions[(i - 1 + sampleCount) % sampleCount];
    const next = positions[(i + 1) % sampleCount];
    tangents[i] = new THREE.Vector3().subVectors(next, prev).normalize();
  }

  // Step 5: Compute signed horizontal curvature kappa (rad/m)
  // Positive kappa = turning RIGHT (clockwise in XZ looking down from +Y)
  // Negative kappa = turning LEFT (counter-clockwise)
  const rawKappa: number[] = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const tPrev = tangents[(i - 1 + sampleCount) % sampleCount];
    const tNext = tangents[(i + 1) % sampleCount];
    const hPrev = Math.atan2(tPrev.x, -tPrev.z);
    const hNext = Math.atan2(tNext.x, -tNext.z);
    let dHeading = hNext - hPrev;
    while (dHeading > Math.PI) dHeading -= Math.PI * 2;
    while (dHeading < -Math.PI) dHeading += Math.PI * 2;
    rawKappa[i] = dHeading / Math.max(0.5, sampleSpacingMeters * 2);
  }

  // Smooth curvature & explicit banking with 3 moving-average passes so banking & kerbs never jitter
  let smoothedKappa = rawKappa.slice();
  let smoothedBankDeg = targetBankDegs.slice();
  const smoothRadius = Math.max(2, Math.round(7 / sampleSpacingMeters));
  for (let pass = 0; pass < 3; pass++) {
    const nextKappa = new Array<number>(sampleCount);
    const nextBank = new Array<number>(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      let sumK = 0;
      let sumB = 0;
      for (let k = -smoothRadius; k <= smoothRadius; k++) {
        const idx = (i + k + sampleCount) % sampleCount;
        sumK += smoothedKappa[idx];
        sumB += smoothedBankDeg[idx];
      }
      const denom = smoothRadius * 2 + 1;
      nextKappa[i] = sumK / denom;
      nextBank[i] = sumB / denom;
    }
    smoothedKappa = nextKappa;
    smoothedBankDeg = nextBank;
  }

  // Step 6: Compute speed profile via forward/backward braking envelope for AI & racing line
  const rawMaxSpeed: number[] = new Array(sampleCount);
  const maxStraightSpeed = 89; // ~320 km/h
  for (let i = 0; i < sampleCount; i++) {
    const absK = Math.abs(smoothedKappa[i]);
    if (absK < 0.0012) {
      rawMaxSpeed[i] = maxStraightSpeed;
    } else {
      const bankBonus = 1 + Math.abs(smoothedBankDeg[i]) * 0.032;
      const latAccel = 26.5 * bankBonus;
      rawMaxSpeed[i] = THREE.MathUtils.clamp(
        Math.sqrt(latAccel / absK),
        15,
        maxStraightSpeed
      );
    }
  }
  const targetSpeed = rawMaxSpeed.slice();
  const maxDecel = 34; // m/s^2 F1 braking
  for (let wrap = 0; wrap < 2; wrap++) {
    for (let i = sampleCount - 1; i >= 0; i--) {
      const nextIdx = (i + 1) % sampleCount;
      const vNext = targetSpeed[nextIdx];
      const maxAllowed = Math.sqrt(
        vNext * vNext + 2 * maxDecel * sampleSpacingMeters
      );
      if (maxAllowed < targetSpeed[i]) {
        targetSpeed[i] = maxAllowed;
      }
    }
  }

  // Step 7: Compute closed twist-free Bishop / parallel-transport frames and apply banking
  const { baseRights, baseUps } = computeClosedBishopFrames(tangents);
  const samples: TrackSampleFrame[] = new Array(sampleCount);
  const [s1U, s2U] = spec.sectorSplitsU;

  for (let i = 0; i < sampleCount; i++) {
    const u = cumDist[i] / totalLengthMeters;
    const position = positions[i];
    const tangent = tangents[i];
    const kappa = smoothedKappa[i];
    const explicitBank = smoothedBankDeg[i];

    // Blend explicit blueprint banking with gentle inward auto-banking
    const autoBankDeg = THREE.MathUtils.clamp(
      kappa * 240,
      -spec.maxAutoBankDeg,
      spec.maxAutoBankDeg
    );
    const hasExplicitBank = Math.abs(explicitBank) > 0.35;
    let bankDeg = hasExplicitBank
      ? explicitBank
      : autoBankDeg;

    // Ensure high-magnitude banking (> 5 deg) aligns inward with turn curvature if strongly curved
    if (Math.abs(bankDeg) > 5.0 && Math.abs(kappa) > 0.0025) {
      if (Math.sign(bankDeg) !== Math.sign(kappa)) {
        bankDeg = Math.abs(bankDeg) * Math.sign(kappa);
      }
    }
    const bankRad = THREE.MathUtils.degToRad(
      THREE.MathUtils.clamp(bankDeg, -20, 20)
    );

    const bankQuat = new THREE.Quaternion().setFromAxisAngle(tangent, bankRad);
    const binormal = baseRights[i].clone().applyQuaternion(bankQuat).normalize();
    const normal = baseUps[i].clone().applyQuaternion(bankQuat).normalize();

    const boostSpan = findSpanTag(spec.sectionTags, u, 'boost');
    const gravelSpan = findSpanTag(spec.sectionTags, u, 'gravel');
    const tunnelSpan = findSpanTag(spec.sectionTags, u, 'tunnel');
    const bridgeSpan = findSpanTag(spec.sectionTags, u, 'bridge');
    const chicaneSpan = findSpanTag(spec.sectionTags, u, 'chicane');
    const kerbSpan = findSpanTag(spec.sectionTags, u, 'kerb');

    const surface: TrackSurfaceType = boostSpan ? 'boost' : 'asphalt';
    const runoffType = runoffTypes[i];

    // Auto-place kerbs on inner apexes, outer corner exits, and explicit named corner windows
    let hasKerbLeft = Boolean(chicaneSpan) || Boolean(kerbSpan);
    let hasKerbRight = Boolean(chicaneSpan) || Boolean(kerbSpan);

    // Curvature-driven inner apex kerb + outer exit kerb (looking ~18 m behind for corner exit)
    const exitLookbackSamples = Math.max(
      2,
      Math.round(18 / sampleSpacingMeters)
    );
    const prevKappa =
      smoothedKappa[(i - exitLookbackSamples + sampleCount) % sampleCount];

    if (kappa > 0.0042) {
      // Turning right: right side is inner apex
      hasKerbRight = true;
    } else if (kappa < -0.0042) {
      // Turning left: left side is inner apex
      hasKerbLeft = true;
    }
    if (prevKappa > 0.0052 && Math.abs(kappa) < Math.abs(prevKappa) * 0.9) {
      // Exiting a right-hander: outer kerb on left side
      hasKerbLeft = true;
    } else if (prevKappa < -0.0052 && Math.abs(kappa) < Math.abs(prevKappa) * 0.9) {
      // Exiting a left-hander: outer kerb on right side
      hasKerbRight = true;
    }

    // Also honor explicit corner kerbSide metadata within ±0.035 lap window of each named corner
    for (const corner of spec.corners) {
      const du = circularDeltaU(u, corner.sNorm);
      if (Math.abs(du) <= 0.032) {
        if (corner.kerbSide === 'both') {
          hasKerbLeft = true;
          hasKerbRight = true;
        } else if (corner.kerbSide === 'inner') {
          if (corner.direction === 'L') hasKerbLeft = true;
          else hasKerbRight = true;
        } else if (corner.kerbSide === 'outer') {
          if (corner.direction === 'L') hasKerbRight = true;
          else hasKerbLeft = true;
        }
      }
    }

    const sectorIndex: 0 | 1 | 2 = u < s1U ? 0 : u < s2U ? 1 : 2;
    const gravelSide: -1 | 0 | 1 | null =
      runoffType === 'gravel'
        ? 0
        : gravelSpan
          ? (gravelSpan.side ?? 0)
          : null;

    samples[i] = {
      index: i,
      u,
      distanceAlongTrack: cumDist[i],
      position,
      tangent,
      normal,
      binormal,
      width: leftWidths[i] + rightWidths[i],
      leftWidth: leftWidths[i],
      rightWidth: rightWidths[i],
      bankRad,
      curvature: kappa,
      recommendedSpeedMps: targetSpeed[i],
      surface,
      runoffType,
      sectorIndex,
      hasKerbLeft,
      hasKerbRight,
      gravelSide,
      isTunnel: Boolean(tunnelSpan),
      isBridge: Boolean(bridgeSpan),
      isChicane: Boolean(chicaneSpan),
    };
  }

  // Step 8: Checkpoints every ~250 m (Gate 0 is Start/Finish)
  const gateCount = Math.max(4, Math.round(totalLengthMeters / 250));
  const checkpoints: TrackCheckpointGate[] = [];
  for (let g = 0; g < gateCount; g++) {
    const sIdx = Math.floor((g / gateCount) * sampleCount) % sampleCount;
    const sample = samples[sIdx];
    checkpoints.push({
      index: g,
      isStartFinish: g === 0,
      sampleIndex: sIdx,
      u: sample.u,
      position: sample.position.clone(),
      forward: sample.tangent.clone(),
      right: sample.binormal.clone(),
      up: sample.normal.clone(),
      width: sample.width,
    });
  }

  const sectorSampleIndices: [number, number] = [
    Math.floor(s1U * sampleCount) % sampleCount,
    Math.floor(s2U * sampleCount) % sampleCount,
  ];

  return {
    spec,
    biome: TRACK_BIOMES[spec.biome],
    lighting: TIME_OF_DAY_LIGHTING[spec.timeOfDay],
    totalLengthMeters,
    sampleSpacingMeters,
    loopClosureGapMeters,
    roadWidth: spec.baseWidthMeters,
    elevationMinMeters,
    elevationMaxMeters,
    maxSlopePercent,
    bounds: { minX, maxX, minZ, maxZ },
    sectorSampleIndices,
    samples,
    checkpoints,
  };
}

export interface SurfaceQueryResult {
  readonly groundY: number;
  readonly normal: THREE.Vector3;
  readonly tangent: THREE.Vector3;
  readonly binormal: THREE.Vector3;
  readonly lateralOffsetMeters: number;
  readonly roadWidthMeters: number;
  readonly wallOffsetMeters: number;
  readonly surface: TrackSurfaceType;
  readonly nearestSampleIndex: number;
  readonly progressU: number;
  readonly isTunnel: boolean;
  readonly isBridge: boolean;
  readonly isOnKerb: boolean;
  readonly bankRad: number;
  readonly curvature: number;
  readonly recommendedSpeedMps: number;
}

const _worldUpNormal = new THREE.Vector3(0, 1, 0);

/**
 * Height-aware nearest road frame lookup.
 * Uses a sample-spacing-scaled search window (>= 75 m) around hintSampleIdx,
 * and weights Y separation heavily so multi-level bridge crossovers (e.g. Mie Figure-Eight)
 * never snap between upper and lower decks.
 */
export function queryTrackSurfaceAt(
  circuit: CompiledTrackCircuit,
  worldX: number,
  worldY: number,
  worldZ: number,
  hintSampleIdx?: number
): SurfaceQueryResult {
  const samples = circuit.samples;
  const count = samples.length;

  let bestIdx = 0;
  let bestScore = Infinity;

  if (hintSampleIdx !== undefined && hintSampleIdx >= 0 && hintSampleIdx < count) {
    const windowRadius = Math.max(
      24,
      Math.ceil(75 / Math.max(0.5, circuit.sampleSpacingMeters))
    );
    for (let offset = -windowRadius; offset <= windowRadius; offset++) {
      const idx = (hintSampleIdx + offset + count) % count;
      const s = samples[idx];
      const dx = worldX - s.position.x;
      const dz = worldZ - s.position.z;
      const dy = worldY - s.position.y;
      const score = dx * dx + dz * dz + dy * dy * 20;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }
  }

  if (bestScore > 1400) {
    for (let i = 0; i < count; i++) {
      const s = samples[i];
      const dx = worldX - s.position.x;
      const dz = worldZ - s.position.z;
      const dy = worldY - s.position.y;
      const score = dx * dx + dz * dz + dy * dy * 20;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }

  const best = samples[bestIdx];
  const dx = worldX - best.position.x;
  const dz = worldZ - best.position.z;

  const lateralOffsetMeters = dx * best.binormal.x + dz * best.binormal.z;
  const forwardOffsetMeters = dx * best.tangent.x + dz * best.tangent.z;

  const sideSign = lateralOffsetMeters >= 0 ? 1 : -1;
  const sideHalfWidth = sideSign > 0 ? best.rightWidth : best.leftWidth;
  const runoffWidth =
    best.runoffType === 'street_wall'
      ? Math.min(2.2, circuit.spec.runoffWidthMeters)
      : circuit.spec.runoffWidthMeters;
  const wallOffsetMeters = sideHalfWidth + (best.isBridge ? 1.2 : runoffWidth);
  const absLat = Math.abs(lateralOffsetMeters);

  const isOnKerb =
    absLat > sideHalfWidth - 0.15 &&
    absLat <= sideHalfWidth + 1.05 &&
    ((sideSign > 0 && best.hasKerbRight) || (sideSign < 0 && best.hasKerbLeft));

  let groundY: number;
  let surface: TrackSurfaceType;
  let normal: THREE.Vector3;

  if (absLat <= sideHalfWidth + 1.1) {
    groundY =
      best.position.y +
      forwardOffsetMeters * best.tangent.y +
      lateralOffsetMeters * best.binormal.y +
      (isOnKerb ? 0.04 : 0);
    surface = best.surface;
    normal = best.normal;
  } else {
    const roadEdgeY =
      best.position.y +
      forwardOffsetMeters * best.tangent.y +
      sideSign * sideHalfWidth * best.binormal.y;
    const runoffDist = absLat - (sideHalfWidth + 1.1);
    const blend = Math.min(1, runoffDist / Math.max(4, runoffWidth));
    const vergeDrop = best.isBridge ? 0 : 0.12 * blend;
    groundY = roadEdgeY - vergeDrop;

    const inGravel =
      best.runoffType === 'gravel' ||
      (best.gravelSide !== null &&
        (best.gravelSide === 0 || best.gravelSide === sideSign));
    surface = inGravel ? 'gravel' : 'offtrack';
    normal = best.isBridge ? best.normal : _worldUpNormal;
  }

  return {
    groundY,
    normal,
    tangent: best.tangent,
    binormal: best.binormal,
    lateralOffsetMeters,
    roadWidthMeters: best.width,
    wallOffsetMeters,
    surface,
    nearestSampleIndex: bestIdx,
    progressU: best.u,
    isTunnel: best.isTunnel,
    isBridge: best.isBridge,
    isOnKerb,
    bankRad: best.bankRad,
    curvature: best.curvature,
    recommendedSpeedMps: best.recommendedSpeedMps,
  };
}

export interface CircuitValidationReport {
  readonly trackId: string;
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly totalLengthMeters: number;
  readonly loopClosureGapMeters: number;
  readonly minWidthMeters: number;
  readonly maxSlopePercent: number;
  readonly minCornerRadiusMeters: number;
  readonly startStraightMeters: number;
  readonly crossoverCount: number;
  readonly minCrossoverClearanceMeters: number | null;
}

function segmentsIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): boolean {
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-8) return false;
  const qpX = cx - ax;
  const qpZ = cz - az;
  const t = (qpX * sZ - qpZ * sX) / denom;
  const u = (qpX * rZ - qpZ * rX) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

/**
 * Validates all geometric & gameplay invariants on a compiled circuit:
 * closed loop (gap < 0.05 m), zero NaNs, length range, width >= 9 m, slope <= 12%,
 * start straight >= 145 m, drivable corner radii, upward Bishop normals,
 * and zero unintended self-intersections (or >= 8 m vertical clearance on intended bridges).
 */
export function validateCompiledCircuit(
  circuit: CompiledTrackCircuit
): CircuitValidationReport {
  const errors: string[] = [];
  const samples = circuit.samples;
  const n = samples.length;

  let minWidth = Infinity;
  let maxAbsCurvature = 0;

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    if (
      !Number.isFinite(s.position.x) ||
      !Number.isFinite(s.position.y) ||
      !Number.isFinite(s.position.z) ||
      !Number.isFinite(s.tangent.x) ||
      !Number.isFinite(s.normal.y) ||
      !Number.isFinite(s.bankRad)
    ) {
      errors.push(`NaN/Infinity at sample ${i}`);
      break;
    }
    if (s.normal.y <= 0.5) {
      errors.push(`Sample ${i} normal.y too low (${s.normal.y.toFixed(3)})`);
      break;
    }
    if (s.width < minWidth) minWidth = s.width;
    const absK = Math.abs(s.curvature);
    if (absK > maxAbsCurvature) maxAbsCurvature = absK;

    if (Math.abs(s.bankRad) > THREE.MathUtils.degToRad(5) && absK > 0.0025) {
      if (Math.sign(s.bankRad) !== Math.sign(s.curvature)) {
        errors.push(
          `Sample ${i} (u=${s.u.toFixed(3)}) banks outward: bankDeg=${THREE.MathUtils.radToDeg(
            s.bankRad
          ).toFixed(1)}, kappa=${s.curvature.toFixed(4)}`
        );
        break;
      }
    }
  }

  // Exact mathematical spline loop closure (< 0.05 m)
  if (circuit.loopClosureGapMeters >= 0.05) {
    errors.push(
      `Spline seam gap too large: ${circuit.loopClosureGapMeters.toFixed(4)} m >= 0.05 m`
    );
  }
  const closeGap = samples[0].position.distanceTo(samples[n - 1].position);
  if (closeGap > circuit.sampleSpacingMeters * 2.2) {
    errors.push(`Sample loop closure gap too large: ${closeGap.toFixed(2)} m`);
  }

  // Length range
  if (circuit.totalLengthMeters < 1100 || circuit.totalLengthMeters > 5800) {
    errors.push(
      `Lap length ${circuit.totalLengthMeters.toFixed(0)} m outside [1100, 5800] m`
    );
  }

  // Minimum width >= 9 m
  if (minWidth < 9.0) {
    errors.push(`Minimum road width ${minWidth.toFixed(2)} m < 9.0 m`);
  }

  // Max slope <= 12%
  if (circuit.maxSlopePercent > 12.0) {
    errors.push(`Max slope ${circuit.maxSlopePercent.toFixed(2)}% > 12%`);
  }

  // Drivable minimum corner radius (>= 11 m)
  const minCornerRadiusMeters =
    maxAbsCurvature > 1e-5 ? 1 / maxAbsCurvature : 9999;
  if (minCornerRadiusMeters < 11) {
    errors.push(
      `Tightest corner radius ${minCornerRadiusMeters.toFixed(1)} m < 11 m`
    );
  }

  // Start straight check: distance from start (index 0) before heading deviates > 15 deg
  let startStraightMeters = 0;
  const startHeading = Math.atan2(samples[0].tangent.x, -samples[0].tangent.z);
  for (let i = 1; i < Math.min(n, 250); i++) {
    const h = Math.atan2(samples[i].tangent.x, -samples[i].tangent.z);
    let diff = Math.abs(h - startHeading);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    if (diff > THREE.MathUtils.degToRad(15)) break;
    startStraightMeters = samples[i].distanceAlongTrack;
  }
  if (startStraightMeters < 145) {
    errors.push(
      `Start straight ${startStraightMeters.toFixed(0)} m < 145 m before Turn 1`
    );
  }

  // Self-intersection test using stride of ~9 m
  const stride = Math.max(1, Math.round(9 / circuit.sampleSpacingMeters));
  const minIndexSep = Math.ceil(75 / circuit.sampleSpacingMeters);
  let crossoverCount = 0;
  let minCrossoverClearanceMeters: number | null = null;

  for (let i = 0; i < n; i += stride) {
    const iNext = (i + stride) % n;
    const a = samples[i].position;
    const b = samples[iNext].position;
    for (let j = i + minIndexSep; j < n; j += stride) {
      const wrapSep = Math.min(j - i, n - (j - i));
      if (wrapSep < minIndexSep) continue;
      const jNext = (j + stride) % n;
      const c = samples[j].position;
      const d = samples[jNext].position;
      if (segmentsIntersect2D(a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z)) {
        crossoverCount += 1;
        const clearance = Math.abs((a.y + b.y) * 0.5 - (c.y + d.y) * 0.5);
        if (
          minCrossoverClearanceMeters === null ||
          clearance < minCrossoverClearanceMeters
        ) {
          minCrossoverClearanceMeters = clearance;
        }
        if (!circuit.spec.hasIntendedCrossover) {
          errors.push(
            `Unintended self-intersection between sample ${i} and ${j} (clearance ${clearance.toFixed(
              1
            )} m)`
          );
        } else if (clearance < 8.0) {
          errors.push(
            `Intended crossover clearance too low: ${clearance.toFixed(1)} m < 8.0 m`
          );
        }
      }
    }
  }

  if (circuit.spec.hasIntendedCrossover && crossoverCount === 0) {
    errors.push('Circuit declares hasIntendedCrossover but no crossover found');
  }

  return {
    trackId: circuit.spec.id,
    valid: errors.length === 0,
    errors,
    totalLengthMeters: circuit.totalLengthMeters,
    loopClosureGapMeters: circuit.loopClosureGapMeters,
    minWidthMeters: minWidth,
    maxSlopePercent: circuit.maxSlopePercent,
    minCornerRadiusMeters,
    startStraightMeters,
    crossoverCount,
    minCrossoverClearanceMeters,
  };
}
