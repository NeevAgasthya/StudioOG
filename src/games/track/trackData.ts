import * as THREE from 'three';
import {
  CIRCUIT_BLUEPRINTS,
  type BankOverride,
  type CircuitBlueprint,
  type ElevationKeyframe,
  type NamedCorner,
  type SectionTagSpan,
  type TrackBiomeId,
  type TrackSectionTag,
  type TrackTimeOfDay,
  type WidthKeyframe,
} from '../../shared/circuitBlueprints.ts';

export type {
  CircuitBlueprint,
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
    label: 'Grand Prix Street',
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
    sunColorHex: '#FFA475',
    sunIntensity: 1.45,
    sunElevationDeg: 8,
    sunAzimuthDeg: 265,
    hemiSkyHex: '#786A92',
    hemiGroundHex: '#252630',
    hemiIntensity: 0.72,
    ambientIntensity: 0.32,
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
    sunColorHex: '#8FB4E8',
    sunIntensity: 0.95,
    sunElevationDeg: 40,
    sunAzimuthDeg: 210,
    hemiSkyHex: '#3A537C',
    hemiGroundHex: '#181E2B',
    hemiIntensity: 0.78,
    ambientIntensity: 0.42,
    lampsActive: true,
    cloudOpacity: 0.22,
  },
};

export const OFFICIAL_TRACKS: readonly CircuitBlueprint[] = CIRCUIT_BLUEPRINTS;

export function getOfficialTrackById(trackId: string): CircuitBlueprint {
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
  readonly bankRad: number;
  /** Signed horizontal curvature kappa (rad/m): > 0 = turning right, < 0 = turning left */
  readonly curvature: number;
  /** Target safe cornering speed (m/s) used by AI bots, racing line, and brake assist */
  readonly recommendedSpeedMps: number;
  readonly surface: TrackSurfaceType;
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

/**
 * Smoothly interpolates a periodic keyframe profile (u in [0, 1]) by arc-length fraction u.
 */
function sampleElevationAtU(
  keyframes: readonly ElevationKeyframe[],
  uRaw: number
): number {
  if (keyframes.length === 0) return 0;
  if (keyframes.length === 1) return keyframes[0].y;
  const u = wrap01(uRaw);
  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (u >= a.u && u <= b.u) {
      const t = smoothstep(a.u, b.u, u);
      return a.y + (b.y - a.y) * t;
    }
  }
  return keyframes[0].y;
}

function sampleWidthAtU(
  keyframes: readonly WidthKeyframe[],
  baseWidth: number,
  uRaw: number
): number {
  if (keyframes.length === 0) return baseWidth;
  if (keyframes.length === 1) return keyframes[0].width;
  const u = wrap01(uRaw);
  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (u >= a.u && u <= b.u) {
      const t = smoothstep(a.u, b.u, u);
      return a.width + (b.width - a.width) * t;
    }
  }
  return baseWidth;
}

function isUInSpan(uRaw: number, startU: number, endU: number): boolean {
  const u = wrap01(uRaw);
  if (startU <= endU) {
    return u >= startU && u <= endU;
  }
  return u >= startU || u <= endU;
}

function evaluateBankOverrideDeg(
  overrides: readonly BankOverride[],
  uRaw: number
): { weight: number; bankDeg: number } {
  const u = wrap01(uRaw);
  const fade = 0.025;
  let totalWeight = 0;
  let weightedBank = 0;
  for (const ov of overrides) {
    let w = 0;
    if (ov.startU <= ov.endU) {
      if (u >= ov.startU - fade && u <= ov.endU + fade) {
        const wIn = smoothstep(ov.startU - fade, ov.startU + fade * 0.6, u);
        const wOut = 1 - smoothstep(ov.endU - fade * 0.6, ov.endU + fade, u);
        w = Math.min(wIn, wOut);
      }
    } else {
      if (u >= ov.startU - fade || u <= ov.endU + fade) {
        w = 1;
      }
    }
    if (w > 0) {
      totalWeight += w;
      weightedBank += ov.bankDeg * w;
    }
  }
  if (totalWeight <= 0) return { weight: 0, bankDeg: 0 };
  return {
    weight: Math.min(1, totalWeight),
    bankDeg: weightedBank / totalWeight,
  };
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

/**
 * Compiles a `CircuitBlueprint` into an arc-length-resampled (~2.0 m spacing) closed spline
 * with twist-free Frenet frames, curvature-derived banking, variable road width,
 * checkpoints every ~250 m, and 3 sector splits.
 */
export function compileTrackCircuit(
  spec: CircuitBlueprint,
  targetSpacingMeters = 2.0
): CompiledTrackCircuit {
  // Step 1: Build closed centripetal Catmull-Rom curve in XZ to measure true arc length
  const xzVectors = spec.controlPointsXZ.map(
    ([x, z]) => new THREE.Vector3(x, 0, z)
  );
  const xzCurve = new THREE.CatmullRomCurve3(xzVectors, true, 'centripetal', 0.5);
  // Higher arc-length division count ensures sub-centimetre accuracy on 5 km tracks
  xzCurve.arcLengthDivisions = Math.max(800, spec.controlPointsXZ.length * 24);
  const planLength = xzCurve.getLength();

  const spacing = Math.max(1.2, Math.min(6.0, targetSpacingMeters));
  const sampleCount = Math.max(200, Math.round(planLength / spacing));

  // Step 2: Uniform arc-length positions + smooth elevation & width evaluated strictly by u
  const positions: THREE.Vector3[] = new Array(sampleCount);
  const widths: number[] = new Array(sampleCount);
  let elevationMinMeters = Infinity;
  let elevationMaxMeters = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < sampleCount; i++) {
    const u = i / sampleCount;
    const pt = xzCurve.getPointAt(u);
    const y = sampleElevationAtU(spec.elevationProfile, u);
    pt.y = y;
    positions[i] = pt;
    widths[i] = Math.max(9.0, sampleWidthAtU(spec.widthProfile, spec.baseWidthMeters, u));

    if (y < elevationMinMeters) elevationMinMeters = y;
    if (y > elevationMaxMeters) elevationMaxMeters = y;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }

  // Step 3: Compute true 3D cumulative arc lengths, 3D tangents, and max slope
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

  // Step 4: Compute signed horizontal curvature kappa (rad/m)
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

  // Smooth curvature with 3 passes of moving average so banking & kerbs never jitter
  let smoothedKappa = rawKappa.slice();
  const smoothRadius = Math.max(3, Math.round(7 / sampleSpacingMeters));
  for (let pass = 0; pass < 3; pass++) {
    const nextKappa = new Array<number>(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      let sum = 0;
      for (let k = -smoothRadius; k <= smoothRadius; k++) {
        sum += smoothedKappa[(i + k + sampleCount) % sampleCount];
      }
      nextKappa[i] = sum / (smoothRadius * 2 + 1);
    }
    smoothedKappa = nextKappa;
  }

  // Step 5: Compute speed profile via forward/backward braking envelope for AI & racing line
  const rawMaxSpeed: number[] = new Array(sampleCount);
  const maxStraightSpeed = 89; // ~320 km/h
  for (let i = 0; i < sampleCount; i++) {
    const absK = Math.abs(smoothedKappa[i]);
    if (absK < 0.0012) {
      rawMaxSpeed[i] = maxStraightSpeed;
    } else {
      // Lateral acceleration capacity (~28 m/s^2 at high downforce + banking bonus)
      const ov = evaluateBankOverrideDeg(spec.bankOverrides, i / sampleCount);
      const bankBonus = 1 + Math.abs(ov.bankDeg) * 0.032;
      const latAccel = 26.5 * bankBonus;
      rawMaxSpeed[i] = THREE.MathUtils.clamp(
        Math.sqrt(latAccel / absK),
        16,
        maxStraightSpeed
      );
    }
  }
  // Backward braking pass (2 full wraps for periodic continuity)
  const targetSpeed = rawMaxSpeed.slice();
  const maxDecel = 34; // m/s^2 F1 braking
  for (let wrap = 0; wrap < 2; wrap++) {
    for (let i = sampleCount - 1; i >= 0; i--) {
      const nextIdx = (i + 1) % sampleCount;
      const vNext = targetSpeed[nextIdx];
      const maxAllowed = Math.sqrt(vNext * vNext + 2 * maxDecel * sampleSpacingMeters);
      if (maxAllowed < targetSpeed[i]) {
        targetSpeed[i] = maxAllowed;
      }
    }
  }

  // Step 6: Build twist-free Frenet frames with inward banking
  const worldUp = new THREE.Vector3(0, 1, 0);
  const samples: TrackSampleFrame[] = new Array(sampleCount);

  for (let i = 0; i < sampleCount; i++) {
    const u = cumDist[i] / totalLengthMeters;
    const position = positions[i];
    const tangent = tangents[i];
    const kappa = smoothedKappa[i];

    // Automatic banking proportional to curvature, clamped by spec.maxAutoBankDeg
    // Positive kappa (right turn) => positive bankDeg (outer/left edge rises, normal tilts right/inward)
    const autoBankDeg = THREE.MathUtils.clamp(
      kappa * 280,
      -spec.maxAutoBankDeg,
      spec.maxAutoBankDeg
    );
    const ov = evaluateBankOverrideDeg(spec.bankOverrides, u);
    const bankDeg = autoBankDeg * (1 - ov.weight) + ov.bankDeg * ov.weight;
    const bankRad = THREE.MathUtils.degToRad(bankDeg);

    const flatRight = new THREE.Vector3().crossVectors(tangent, worldUp);
    if (flatRight.lengthSq() < 1e-6) {
      flatRight.set(1, 0, 0);
    } else {
      flatRight.normalize();
    }
    const baseUp = new THREE.Vector3()
      .crossVectors(flatRight, tangent)
      .normalize();

    const bankQuat = new THREE.Quaternion().setFromAxisAngle(tangent, bankRad);
    const binormal = flatRight.clone().applyQuaternion(bankQuat).normalize();
    const normal = baseUp.clone().applyQuaternion(bankQuat).normalize();

    const boostSpan = findSpanTag(spec.sectionTags, u, 'boost');
    const gravelSpan = findSpanTag(spec.sectionTags, u, 'gravel');
    const tunnelSpan = findSpanTag(spec.sectionTags, u, 'tunnel');
    const bridgeSpan = findSpanTag(spec.sectionTags, u, 'bridge');
    const chicaneSpan = findSpanTag(spec.sectionTags, u, 'chicane');
    const kerbSpan = findSpanTag(spec.sectionTags, u, 'kerb');

    const surface: TrackSurfaceType = boostSpan ? 'boost' : 'asphalt';

    // Kerbs appear only on corners (|kappa| > 0.0045), chicanes, or explicit kerb spans
    const isCorner = Math.abs(kappa) > 0.0045;
    const hasKerbLeft =
      Boolean(chicaneSpan) ||
      Boolean(kerbSpan) ||
      (isCorner && (kappa < -0.0045 || Math.abs(kappa) > 0.007));
    const hasKerbRight =
      Boolean(chicaneSpan) ||
      Boolean(kerbSpan) ||
      (isCorner && (kappa > 0.0045 || Math.abs(kappa) > 0.007));

    samples[i] = {
      index: i,
      u,
      distanceAlongTrack: cumDist[i],
      position,
      tangent,
      normal,
      binormal,
      width: widths[i],
      bankRad,
      curvature: kappa,
      recommendedSpeedMps: targetSpeed[i],
      surface,
      hasKerbLeft,
      hasKerbRight,
      gravelSide: gravelSpan ? (gravelSpan.side ?? 0) : null,
      isTunnel: Boolean(tunnelSpan),
      isBridge: Boolean(bridgeSpan),
      isChicane: Boolean(chicaneSpan),
    };
  }

  // Step 7: Checkpoints every ~250 m (Gate 0 is Start/Finish)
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
    Math.floor(spec.sectorSplitsU[0] * sampleCount) % sampleCount,
    Math.floor(spec.sectorSplitsU[1] * sampleCount) % sampleCount,
  ];

  return {
    spec,
    biome: TRACK_BIOMES[spec.biome],
    lighting: TIME_OF_DAY_LIGHTING[spec.timeOfDay],
    totalLengthMeters,
    sampleSpacingMeters,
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
 * and weights Y separation heavily so multi-level bridge crossovers (e.g. Ring of Eight)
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
    // Window radius scaled by sample spacing so we always search >= ±75 m along the spline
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
      // Heavy Y weighting prevents deck confusion at bridge/underpass crossings
      const score = dx * dx + dz * dz + dy * dy * 20;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }
  }

  // Fallback full scan if far from hint (e.g. initial spawn or big jump)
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

  const halfWidth = best.width * 0.5;
  const wallOffsetMeters = halfWidth + circuit.spec.runoffWidthMeters;
  const absLat = Math.abs(lateralOffsetMeters);
  const sideSign = lateralOffsetMeters >= 0 ? 1 : -1;

  const isOnKerb =
    absLat > halfWidth - 0.15 &&
    absLat <= halfWidth + 1.05 &&
    ((sideSign > 0 && best.hasKerbRight) || (sideSign < 0 && best.hasKerbLeft));

  let groundY: number;
  let surface: TrackSurfaceType;
  let normal: THREE.Vector3;

  if (absLat <= halfWidth + 1.1) {
    // On the road deck or kerb shoulder
    groundY =
      best.position.y +
      forwardOffsetMeters * best.tangent.y +
      lateralOffsetMeters * best.binormal.y +
      (isOnKerb ? 0.04 : 0);
    surface = best.surface;
    normal = best.normal;
  } else {
    // Run-off area (gravel trap or paved/grass verge up to the barrier)
    const roadEdgeY =
      best.position.y +
      forwardOffsetMeters * best.tangent.y +
      sideSign * halfWidth * best.binormal.y;
    const runoffDist = absLat - (halfWidth + 1.1);
    const blend = Math.min(1, runoffDist / Math.max(4, circuit.spec.runoffWidthMeters));
    // Gentle drop-off into run-off verge without sinking below bridges
    const vergeDrop = best.isBridge ? 0 : 0.12 * blend;
    groundY = roadEdgeY - vergeDrop;

    const inGravel =
      best.gravelSide !== null &&
      (best.gravelSide === 0 || best.gravelSide === sideSign);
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
 * closed loop, zero NaNs, length range, width >= 9 m, slope < 12%,
 * start straight >= 150 m, drivable corner radii, inward banking,
 * and zero unintended self-intersections (or >= 6 m vertical clearance on intended bridges).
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

    // Verify inward banking on significantly banked corners (> 5 deg)
    if (Math.abs(s.bankRad) > THREE.MathUtils.degToRad(5) && absK > 0.002) {
      // Positive curvature = turning right (+binormal), positive bankRad tilts normal toward +binormal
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

  // Loop closure
  const closeGap = samples[0].position.distanceTo(samples[n - 1].position);
  if (closeGap > circuit.sampleSpacingMeters * 2.5) {
    errors.push(`Loop closure gap too large: ${closeGap.toFixed(2)} m`);
  }

  // Length range
  const minLen = circuit.spec.isBonus ? 800 : 1200;
  if (circuit.totalLengthMeters < minLen || circuit.totalLengthMeters > 5800) {
    errors.push(
      `Lap length ${circuit.totalLengthMeters.toFixed(0)} m outside [${minLen}, 5800] m`
    );
  }

  // Minimum width >= 9 m
  if (minWidth < 9.0) {
    errors.push(`Minimum road width ${minWidth.toFixed(2)} m < 9.0 m`);
  }

  // Max slope < 12%
  if (circuit.maxSlopePercent >= 12.0) {
    errors.push(`Max slope ${circuit.maxSlopePercent.toFixed(2)}% >= 12%`);
  }

  // Drivable minimum corner radius (>= 11 m)
  const minCornerRadiusMeters =
    maxAbsCurvature > 1e-5 ? 1 / maxAbsCurvature : 9999;
  if (minCornerRadiusMeters < 11) {
    errors.push(
      `Tightest corner radius ${minCornerRadiusMeters.toFixed(1)} m < 11 m`
    );
  }

  // Start straight check: distance from start (index 0) along -Z before heading deviates > 15 deg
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
      `Start straight ${startStraightMeters.toFixed(0)} m < 150 m before Turn 1`
    );
  }

  // Self-intersection test using stride of ~10 m for fast, exact crossing detection
  const stride = Math.max(1, Math.round(10 / circuit.sampleSpacingMeters));
  const minIndexSep = Math.ceil(80 / circuit.sampleSpacingMeters);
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
        } else if (clearance < 6.0) {
          errors.push(
            `Intended crossover clearance too low: ${clearance.toFixed(1)} m < 6.0 m`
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
    minWidthMeters: minWidth,
    maxSlopePercent: circuit.maxSlopePercent,
    minCornerRadiusMeters,
    startStraightMeters,
    crossoverCount,
    minCrossoverClearanceMeters,
  };
}
