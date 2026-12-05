/**
 * Pure-data motorsport circuit blueprints (Zero Three.js imports).
 * 12 real-inspired, trademark-safe F1 circuits derived from the 12-circuit championship calendar.
 * Every circuit specifies closed 3D Catmull-Rom control points with per-node left/right widths,
 * elevation, cross-slope banking, runoff metadata, FIA sector splits, corners, and medal times.
 */

export type CircuitCalendarBiome =
  | 'ALPINE_STUDIO'
  | 'DESERT_PAVILION'
  | 'NORDIC_GLACIER'
  | 'TWILIGHT_ARCHITECTURE';

export type TrackBiomeId =
  | 'alpine'
  | 'desert'
  | 'nordic'
  | 'twilight'
  | 'forest'
  | 'coastal'
  | 'urban';

export type TrackTimeOfDay =
  | 'morning'
  | 'noon'
  | 'overcast'
  | 'golden_hour'
  | 'dusk'
  | 'night';

export type TrackDifficulty = 'Easy' | 'Medium' | 'Hard';

export type CircuitRunoffType =
  | 'tarmac_runoff'
  | 'grass'
  | 'gravel'
  | 'street_wall';

export type TrackSectionTag =
  | 'kerb'
  | 'boost'
  | 'gravel'
  | 'tunnel'
  | 'bridge'
  | 'chicane';

export interface CircuitControlPoint3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly leftWidthM: number;
  readonly rightWidthM: number;
  readonly bankDeg: number;
  readonly runoffType: CircuitRunoffType;
}

export interface ElevationKeyframe {
  readonly u: number;
  readonly y: number;
}

export interface WidthKeyframe {
  readonly u: number;
  readonly width: number;
}

export interface BankOverride {
  readonly startU: number;
  readonly endU: number;
  readonly bankDeg: number;
}

export interface SectionTagSpan {
  readonly startU: number;
  readonly endU: number;
  readonly tag: TrackSectionTag;
  readonly side?: -1 | 0 | 1;
}

export interface NamedCorner {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly sNorm: number;
  readonly u: number;
  readonly direction: 'L' | 'R';
  readonly targetGear: number;
  readonly kerbSide: 'inner' | 'outer' | 'both';
  readonly type:
    | 'Hairpin'
    | 'Chicane'
    | 'Sweeper'
    | 'Esses'
    | '90-Degree'
    | 'Banked'
    | 'Kink';
  readonly targetSpeedKmh: number;
}

export interface GrandstandHint {
  readonly u: number;
  readonly side: -1 | 1;
  readonly lengthMeters: number;
}

export interface TrackMedalsMs {
  readonly author: number;
  readonly gold: number;
  readonly silver: number;
  readonly bronze: number;
}

export interface CircuitStartTransform {
  readonly position: readonly [number, number, number];
  readonly forward: readonly [number, number, number];
}

export interface CircuitBlueprint {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly calendarBiome: CircuitCalendarBiome;
  readonly biome: TrackBiomeId;
  readonly timeOfDay: TrackTimeOfDay;
  readonly difficulty: TrackDifficulty;
  readonly direction: 'CW' | 'CCW';
  readonly isStreet: boolean;
  readonly isCoastal: boolean;
  readonly isBonus: boolean;
  readonly hasIntendedCrossover: boolean;
  readonly defaultLaps: number;
  readonly baseWidthMeters: number;
  readonly runoffWidthMeters: number;
  readonly maxAutoBankDeg: number;
  readonly controlPoints3D: readonly CircuitControlPoint3D[];
  readonly controlPointsXZ: readonly (readonly [number, number])[];
  readonly elevationProfile: readonly ElevationKeyframe[];
  readonly widthProfile: readonly WidthKeyframe[];
  readonly bankOverrides: readonly BankOverride[];
  readonly sectionTags: readonly SectionTagSpan[];
  readonly corners: readonly NamedCorner[];
  readonly sectors: readonly [number, number, number];
  readonly sectorSplitsU: readonly [number, number];
  readonly startTransform: CircuitStartTransform;
  readonly pitSide: -1 | 1;
  readonly grandstands: readonly GrandstandHint[];
  readonly medalsMs: TrackMedalsMs;
}

type RawControlPoint = readonly [
  number,
  number,
  number,
  number,
  number,
  CircuitRunoffType,
];

interface RawCornerInput {
  readonly index: number;
  readonly name: string;
  readonly sNorm: number;
  readonly direction: 'L' | 'R';
  readonly targetGear: number;
  readonly kerbSide: 'inner' | 'outer' | 'both';
}

interface RawCircuitInput {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly calendarBiome: CircuitCalendarBiome;
  readonly biome: TrackBiomeId;
  readonly timeOfDay: TrackTimeOfDay;
  readonly difficulty: TrackDifficulty;
  readonly direction: 'CW' | 'CCW';
  readonly isStreet: boolean;
  readonly isCoastal: boolean;
  readonly hasIntendedCrossover?: boolean;
  readonly defaultLaps: number;
  readonly defaultWidthM: number;
  readonly runoffWidthMeters: number;
  readonly maxAutoBankDeg: number;
  readonly pitSide: -1 | 1;
  readonly grandstands: readonly GrandstandHint[];
  readonly extraSectionTags?: readonly SectionTagSpan[];
  readonly medalTimesSec: {
    readonly author: number;
    readonly gold: number;
    readonly silver: number;
    readonly bronze: number;
  };
  readonly sectors: readonly [number, number, number];
  readonly corners: readonly RawCornerInput[];
  readonly controlPoints: readonly RawControlPoint[];
}

function inferCornerType(name: string, gear: number): NamedCorner['type'] {
  const lower = name.toLowerCase();
  if (lower.includes('bank') || lower.includes('bowl')) return 'Banked';
  if (lower.includes('chicane') || lower.includes('bus stop')) return 'Chicane';
  if (lower.includes('esses') || lower.includes('s-curve') || lower.includes('woodland s')) {
    return 'Esses';
  }
  if (lower.includes('hairpin') || gear <= 2) return 'Hairpin';
  if (lower.includes('90')) return '90-Degree';
  if (gear >= 6) return 'Kink';
  return 'Sweeper';
}

function gearToTargetSpeedKmh(gear: number): number {
  switch (gear) {
    case 1:
      return 64;
    case 2:
      return 92;
    case 3:
      return 132;
    case 4:
      return 178;
    case 5:
      return 222;
    case 6:
      return 264;
    default:
      return 155;
  }
}

function buildBlueprint(raw: RawCircuitInput): CircuitBlueprint {
  const controlPoints3D: CircuitControlPoint3D[] = raw.controlPoints.map(
    ([x, y, z, widthM, bankDeg, runoffType]) => ({
      x,
      y,
      z,
      leftWidthM: widthM * 0.5,
      rightWidthM: widthM * 0.5,
      bankDeg,
      runoffType,
    })
  );

  const controlPointsXZ: (readonly [number, number])[] = controlPoints3D.map(
    (cp) => [cp.x, cp.z] as const
  );

  // Build cumulative arc-length keyframes for elevation & width summaries
  const n = controlPoints3D.length;
  const cumLen: number[] = [0];
  let totalLen = 0;
  for (let i = 0; i < n; i++) {
    const a = controlPoints3D[i];
    const b = controlPoints3D[(i + 1) % n];
    totalLen += Math.hypot(b.x - a.x, b.z - a.z);
    cumLen.push(totalLen);
  }
  const safeTotal = Math.max(1, totalLen);

  const elevationProfile: ElevationKeyframe[] = controlPoints3D.map((cp, i) => ({
    u: cumLen[i] / safeTotal,
    y: cp.y,
  }));
  elevationProfile.push({ u: 1, y: controlPoints3D[0].y });

  const widthProfile: WidthKeyframe[] = controlPoints3D.map((cp, i) => ({
    u: cumLen[i] / safeTotal,
    width: cp.leftWidthM + cp.rightWidthM,
  }));
  widthProfile.push({
    u: 1,
    width: controlPoints3D[0].leftWidthM + controlPoints3D[0].rightWidthM,
  });

  const p0 = controlPoints3D[0];
  const p1 = controlPoints3D[1];
  const fx = p1.x - p0.x;
  const fy = p1.y - p0.y;
  const fz = p1.z - p0.z;
  const flen = Math.hypot(fx, fy, fz) || 1;

  const corners: NamedCorner[] = raw.corners.map((c) => ({
    id: `${raw.id}_t${c.index}`,
    number: c.index,
    name: c.name,
    sNorm: c.sNorm,
    u: c.sNorm,
    direction: c.direction,
    targetGear: c.targetGear,
    kerbSide: c.kerbSide,
    type: inferCornerType(c.name, c.targetGear),
    targetSpeedKmh: gearToTargetSpeedKmh(c.targetGear),
  }));

  const sectionTags: SectionTagSpan[] = [...(raw.extraSectionTags ?? [])];
  for (let i = 0; i < n; i++) {
    const cp = controlPoints3D[i];
    if (cp.runoffType === 'gravel') {
      sectionTags.push({
        startU: cumLen[i] / safeTotal,
        endU: cumLen[i + 1] / safeTotal,
        tag: 'gravel',
        side: 0,
      });
    }
  }

  return {
    id: raw.id,
    name: raw.name,
    subtitle: raw.subtitle,
    calendarBiome: raw.calendarBiome,
    biome: raw.biome,
    timeOfDay: raw.timeOfDay,
    difficulty: raw.difficulty,
    direction: raw.direction,
    isStreet: raw.isStreet,
    isCoastal: raw.isCoastal,
    isBonus: false,
    hasIntendedCrossover: Boolean(raw.hasIntendedCrossover),
    defaultLaps: raw.defaultLaps,
    baseWidthMeters: raw.defaultWidthM,
    runoffWidthMeters: raw.runoffWidthMeters,
    maxAutoBankDeg: raw.maxAutoBankDeg,
    controlPoints3D,
    controlPointsXZ,
    elevationProfile,
    widthProfile,
    bankOverrides: [],
    sectionTags,
    corners,
    sectors: raw.sectors,
    sectorSplitsU: [raw.sectors[0], raw.sectors[1]],
    startTransform: {
      position: [p0.x, p0.y, p0.z],
      forward: [fx / flen, fy / flen, fz / flen],
    },
    pitSide: raw.pitSide,
    grandstands: raw.grandstands,
    medalsMs: {
      author: Math.round(raw.medalTimesSec.author * 1000),
      gold: Math.round(raw.medalTimesSec.gold * 1000),
      silver: Math.round(raw.medalTimesSec.silver * 1000),
      bronze: Math.round(raw.medalTimesSec.bronze * 1000),
    },
  };
}

export const CIRCUIT_BLUEPRINTS: readonly CircuitBlueprint[] = [
  // 1. Ardennes Pines (ALPINE_STUDIO)
  buildBlueprint({
    id: 'ardennes_pines',
    name: 'Ardennes Pines',
    subtitle: 'Highland forest ribbon · Sweeping crest climb, valley double-apex & bus-stop chicane',
    calendarBiome: 'ALPINE_STUDIO',
    biome: 'alpine',
    timeOfDay: 'morning',
    difficulty: 'Medium',
    direction: 'CW',
    isStreet: false,
    isCoastal: false,
    defaultLaps: 3,
    defaultWidthM: 15.0,
    runoffWidthMeters: 8.5,
    maxAutoBankDeg: 5,
    pitSide: 1,
    grandstands: [
      { u: 0.02, side: -1, lengthMeters: 95 },
      { u: 0.16, side: -1, lengthMeters: 75 },
      { u: 0.92, side: -1, lengthMeters: 80 },
    ],
    medalTimesSec: { author: 72.5, gold: 76.1, silver: 83.4, bronze: 97.9 },
    sectors: [0.33, 0.67, 1.0],
    corners: [
      { index: 1, name: 'Source Hairpin', sNorm: 0.08, direction: 'R', targetGear: 2, kerbSide: 'both' },
      { index: 2, name: 'Pine Crest Sweep', sNorm: 0.19, direction: 'L', targetGear: 6, kerbSide: 'both' },
      { index: 3, name: 'Forest Chicane', sNorm: 0.38, direction: 'R', targetGear: 3, kerbSide: 'both' },
      { index: 4, name: 'Double Apex Valley', sNorm: 0.61, direction: 'L', targetGear: 5, kerbSide: 'inner' },
      { index: 5, name: 'Final Bus Stop', sNorm: 0.91, direction: 'R', targetGear: 2, kerbSide: 'both' },
    ],
    controlPoints: [
      [0, 0, 0, 16, 0, 'tarmac_runoff'],
      [240, 0, 0, 16, 0, 'tarmac_runoff'],
      [305, -2, 32, 15, 0, 'tarmac_runoff'],
      [250, -6, 85, 14, 0, 'grass'],
      [170, -10, 140, 14, 2, 'tarmac_runoff'],
      [115, 8, 220, 14, 4, 'tarmac_runoff'],
      [95, 22, 360, 15, 0, 'grass'],
      [70, 24, 560, 15, 0, 'gravel'],
      [10, 22, 620, 14, 0, 'gravel'],
      [-55, 18, 575, 14, 0, 'grass'],
      [-145, 10, 520, 14, -2, 'gravel'],
      [-230, 2, 430, 15, -3, 'gravel'],
      [-260, -4, 300, 15, -2, 'grass'],
      [-190, -8, 195, 14, 0, 'grass'],
      [-235, -6, 110, 14, 0, 'tarmac_runoff'],
      [-155, -2, 35, 15, 0, 'tarmac_runoff'],
      [-80, 0, 5, 16, 0, 'tarmac_runoff'],
    ],
  }),

  // 2. Lombardy Temple (ALPINE_STUDIO)
  buildBlueprint({
    id: 'lombardy_temple',
    name: 'Lombardy Temple',
    subtitle: 'Parkland temple of speed · Long power straights, twin chicanes & sweeping final arc',
    calendarBiome: 'ALPINE_STUDIO',
    biome: 'forest',
    timeOfDay: 'noon',
    difficulty: 'Easy',
    direction: 'CW',
    isStreet: false,
    isCoastal: false,
    defaultLaps: 3,
    defaultWidthM: 16.0,
    runoffWidthMeters: 9.0,
    maxAutoBankDeg: 5,
    pitSide: 1,
    grandstands: [
      { u: 0.03, side: -1, lengthMeters: 110 },
      { u: 0.14, side: -1, lengthMeters: 75 },
      { u: 0.87, side: -1, lengthMeters: 90 },
    ],
    extraSectionTags: [
      { startU: 0.12, endU: 0.17, tag: 'chicane', side: 0 },
      { startU: 0.65, endU: 0.72, tag: 'chicane', side: 0 },
    ],
    medalTimesSec: { author: 58.0, gold: 60.9, silver: 66.7, bronze: 78.3 },
    sectors: [0.34, 0.68, 1.0],
    corners: [
      { index: 1, name: 'Park Chicane', sNorm: 0.14, direction: 'R', targetGear: 2, kerbSide: 'both' },
      { index: 2, name: 'Grand Curve', sNorm: 0.28, direction: 'R', targetGear: 6, kerbSide: 'inner' },
      { index: 3, name: 'Twin Lesmos', sNorm: 0.49, direction: 'R', targetGear: 4, kerbSide: 'both' },
      { index: 4, name: 'Woodland S', sNorm: 0.68, direction: 'L', targetGear: 4, kerbSide: 'both' },
      { index: 5, name: 'Final Parabolic', sNorm: 0.87, direction: 'R', targetGear: 4, kerbSide: 'outer' },
    ],
    controlPoints: [
      [0, 0, 0, 16, 0, 'tarmac_runoff'],
      [380, 0, 0, 16, 0, 'tarmac_runoff'],
      [435, 0, 25, 14, 0, 'tarmac_runoff'],
      [420, 0, 70, 14, 0, 'tarmac_runoff'],
      [470, 1, 140, 15, 2, 'gravel'],
      [455, 2, 265, 15, 2, 'gravel'],
      [365, 3, 345, 15, 0, 'grass'],
      [230, 3, 355, 15, 0, 'gravel'],
      [130, 2, 310, 14, 0, 'gravel'],
      [40, 1, 340, 14, 0, 'grass'],
      [-140, 1, 315, 15, 0, 'grass'],
      [-320, 0, 265, 16, 0, 'gravel'],
      [-385, 0, 165, 16, 3, 'gravel'],
      [-330, 0, 50, 16, 2, 'tarmac_runoff'],
      [-190, 0, 5, 16, 0, 'tarmac_runoff'],
    ],
  }),

  // 3. Styrian Ring (ALPINE_STUDIO)
  buildBlueprint({
    id: 'styrian_ring',
    name: 'Styrian Ring',
    subtitle: 'Steep alpine amphitheatre · Uphill hairpins, plunging meadow sweeps & fast pit curve',
    calendarBiome: 'ALPINE_STUDIO',
    biome: 'alpine',
    timeOfDay: 'morning',
    difficulty: 'Easy',
    direction: 'CW',
    isStreet: false,
    isCoastal: false,
    defaultLaps: 3,
    defaultWidthM: 15.0,
    runoffWidthMeters: 8.5,
    maxAutoBankDeg: 5,
    pitSide: 1,
    grandstands: [
      { u: 0.04, side: -1, lengthMeters: 100 },
      { u: 0.36, side: -1, lengthMeters: 75 },
      { u: 0.9, side: -1, lengthMeters: 85 },
    ],
    medalTimesSec: { author: 54.0, gold: 56.7, silver: 62.1, bronze: 72.9 },
    sectors: [0.35, 0.68, 1.0],
    corners: [
      { index: 1, name: 'Alpine Climb', sNorm: 0.14, direction: 'R', targetGear: 3, kerbSide: 'both' },
      { index: 2, name: 'Summit Hairpin', sNorm: 0.36, direction: 'R', targetGear: 2, kerbSide: 'both' },
      { index: 3, name: 'Meadow Drop', sNorm: 0.52, direction: 'R', targetGear: 3, kerbSide: 'outer' },
      { index: 4, name: 'Valley Double Left', sNorm: 0.72, direction: 'L', targetGear: 5, kerbSide: 'both' },
      { index: 5, name: 'Pit Sweep', sNorm: 0.9, direction: 'R', targetGear: 4, kerbSide: 'outer' },
    ],
    controlPoints: [
      [0, 0, 0, 16, 0, 'tarmac_runoff'],
      [260, 8, 0, 16, 0, 'tarmac_runoff'],
      [315, 14, 55, 15, 0, 'tarmac_runoff'],
      [270, 24, 210, 15, 0, 'grass'],
      [230, 32, 345, 14, 0, 'tarmac_runoff'],
      [155, 30, 360, 14, 0, 'gravel'],
      [40, 20, 260, 15, 0, 'gravel'],
      [-95, 10, 245, 15, 0, 'gravel'],
      [-170, 6, 175, 15, -2, 'grass'],
      [-230, 2, 100, 15, -2, 'gravel'],
      [-175, 0, 25, 15, 0, 'tarmac_runoff'],
      [-85, 0, 0, 16, 0, 'tarmac_runoff'],
    ],
  }),

  // 4. Albert Lakeside (ALPINE_STUDIO)
  buildBlueprint({
    id: 'albert_lakeside',
    name: 'Albert Lakeside',
    subtitle: 'Fast parkland circuit · Flat-out lakeside sweeper, S-chicane & crisp braking zones',
    calendarBiome: 'ALPINE_STUDIO',
    biome: 'forest',
    timeOfDay: 'noon',
    difficulty: 'Medium',
    direction: 'CW',
    isStreet: false,
    isCoastal: true,
    defaultLaps: 3,
    defaultWidthM: 14.5,
    runoffWidthMeters: 7.5,
    maxAutoBankDeg: 4,
    pitSide: 1,
    grandstands: [
      { u: 0.03, side: -1, lengthMeters: 95 },
      { u: 0.28, side: -1, lengthMeters: 75 },
      { u: 0.87, side: -1, lengthMeters: 85 },
    ],
    extraSectionTags: [
      { startU: 0.1, endU: 0.15, tag: 'chicane', side: 0 },
      { startU: 0.64, endU: 0.71, tag: 'chicane', side: 0 },
    ],
    medalTimesSec: { author: 63.5, gold: 66.7, silver: 73.0, bronze: 85.7 },
    sectors: [0.33, 0.66, 1.0],
    corners: [
      { index: 1, name: 'Park Entry Chicane', sNorm: 0.12, direction: 'R', targetGear: 3, kerbSide: 'both' },
      { index: 2, name: 'Lakeside Hairpin', sNorm: 0.28, direction: 'R', targetGear: 2, kerbSide: 'inner' },
      { index: 3, name: 'Waterfront Sweeper', sNorm: 0.48, direction: 'L', targetGear: 6, kerbSide: 'both' },
      { index: 4, name: 'Fast S-Chicane', sNorm: 0.67, direction: 'L', targetGear: 5, kerbSide: 'both' },
      { index: 5, name: 'Stadium Complex', sNorm: 0.87, direction: 'R', targetGear: 3, kerbSide: 'both' },
    ],
    controlPoints: [
      [0, 0, 0, 15, 0, 'tarmac_runoff'],
      [250, 0, 0, 15, 0, 'tarmac_runoff'],
      [305, 0, 38, 14, 0, 'gravel'],
      [285, 0, 95, 14, 0, 'grass'],
      [360, 0, 210, 14, 0, 'gravel'],
      [310, 0, 275, 14, 0, 'grass'],
      [185, 1, 250, 15, 0, 'grass'],
      [65, 1, 315, 15, 0, 'grass'],
      [-115, 0, 325, 15, 0, 'gravel'],
      [-245, 0, 260, 14, 0, 'gravel'],
      [-275, 0, 165, 14, 0, 'tarmac_runoff'],
      [-215, 0, 105, 14, 0, 'tarmac_runoff'],
      [-230, 0, 35, 14, 0, 'tarmac_runoff'],
      [-125, 0, 0, 15, 0, 'tarmac_runoff'],
    ],
  }),

  // 5. Riviera Harbor (DESERT_PAVILION / Coastal Street)
  buildBlueprint({
    id: 'riviera_harbor',
    name: 'Riviera Harbor',
    subtitle: 'Sunlit coastal streets · Steep hillside climb, switchback hairpin & harbor chicane',
    calendarBiome: 'DESERT_PAVILION',
    biome: 'coastal',
    timeOfDay: 'golden_hour',
    difficulty: 'Hard',
    direction: 'CW',
    isStreet: true,
    isCoastal: true,
    defaultLaps: 3,
    defaultWidthM: 12.5,
    runoffWidthMeters: 2.2,
    maxAutoBankDeg: 3,
    pitSide: 1,
    grandstands: [
      { u: 0.04, side: -1, lengthMeters: 75 },
      { u: 0.78, side: -1, lengthMeters: 80 },
    ],
    extraSectionTags: [
      { startU: 0.54, endU: 0.62, tag: 'tunnel', side: 0 },
      { startU: 0.8, endU: 0.86, tag: 'chicane', side: 0 },
    ],
    medalTimesSec: { author: 66.0, gold: 69.3, silver: 75.9, bronze: 89.1 },
    sectors: [0.34, 0.67, 1.0],
    corners: [
      { index: 1, name: 'Chapel Right', sNorm: 0.1, direction: 'R', targetGear: 2, kerbSide: 'inner' },
      { index: 2, name: 'Palace Square', sNorm: 0.27, direction: 'R', targetGear: 3, kerbSide: 'both' },
      { index: 3, name: 'Grand Hotel Hairpin', sNorm: 0.41, direction: 'L', targetGear: 1, kerbSide: 'inner' },
      { index: 4, name: 'Coastal Tunnel Exit', sNorm: 0.62, direction: 'L', targetGear: 2, kerbSide: 'both' },
      { index: 5, name: 'Marina Pool Chicane', sNorm: 0.82, direction: 'R', targetGear: 3, kerbSide: 'both' },
    ],
    controlPoints: [
      [0, 0, 0, 13, 0, 'street_wall'],
      [180, 2, 0, 13, 0, 'street_wall'],
      [215, 6, 40, 12.5, 0, 'street_wall'],
      [245, 18, 150, 12.5, 0, 'street_wall'],
      [205, 22, 235, 12.5, 0, 'street_wall'],
      [140, 18, 265, 12, 0, 'street_wall'],
      [105, 12, 215, 12, 0, 'street_wall'],
      [155, 8, 175, 12, 0, 'street_wall'],
      [125, 4, 125, 12.5, 0, 'street_wall'],
      [35, 2, 145, 13, 0, 'street_wall'],
      [-115, 1, 165, 13, 0, 'street_wall'],
      [-215, 0, 125, 12.5, 0, 'street_wall'],
      [-220, 0, 55, 12.5, 0, 'street_wall'],
      [-150, 0, 30, 12.5, 0, 'street_wall'],
      [-90, 0, 5, 13, 0, 'street_wall'],
    ],
  }),

  // 6. Sakhir Dunes (DESERT_PAVILION)
  buildBlueprint({
    id: 'sakhir_dunes',
    name: 'Sakhir Dunes',
    subtitle: 'Floodlit desert oasis · Heavy braking hairpins, sweeping S-curves & wide tarmac runoffs',
    calendarBiome: 'DESERT_PAVILION',
    biome: 'desert',
    timeOfDay: 'dusk',
    difficulty: 'Medium',
    direction: 'CW',
    isStreet: false,
    isCoastal: false,
    defaultLaps: 3,
    defaultWidthM: 15.5,
    runoffWidthMeters: 9.5,
    maxAutoBankDeg: 5,
    pitSide: 1,
    grandstands: [
      { u: 0.03, side: -1, lengthMeters: 105 },
      { u: 0.14, side: -1, lengthMeters: 80 },
      { u: 0.89, side: -1, lengthMeters: 85 },
    ],
    medalTimesSec: { author: 67.0, gold: 70.4, silver: 77.1, bronze: 90.5 },
    sectors: [0.33, 0.67, 1.0],
    corners: [
      { index: 1, name: 'Oasis Hairpin', sNorm: 0.14, direction: 'R', targetGear: 2, kerbSide: 'both' },
      { index: 2, name: 'Dune Right', sNorm: 0.3, direction: 'R', targetGear: 3, kerbSide: 'outer' },
      { index: 3, name: 'Desert S-Curves', sNorm: 0.48, direction: 'L', targetGear: 5, kerbSide: 'both' },
      { index: 4, name: 'Off-Camber Left', sNorm: 0.62, direction: 'L', targetGear: 2, kerbSide: 'both' },
      { index: 5, name: 'Final Right', sNorm: 0.89, direction: 'R', targetGear: 3, kerbSide: 'outer' },
    ],
    controlPoints: [
      [0, 0, 0, 16, 0, 'tarmac_runoff'],
      [320, 0, 0, 16, 0, 'tarmac_runoff'],
      [355, 2, 42, 15, 0, 'tarmac_runoff'],
      [275, 4, 85, 15, 0, 'tarmac_runoff'],
      [315, 6, 215, 15, 0, 'tarmac_runoff'],
      [245, 7, 290, 15, 0, 'gravel'],
      [140, 5, 250, 15, 0, 'tarmac_runoff'],
      [70, 4, 305, 15, 0, 'tarmac_runoff'],
      [-35, 3, 285, 14.5, -2, 'tarmac_runoff'],
      [-135, 2, 345, 15, 0, 'tarmac_runoff'],
      [-265, 1, 270, 15, 0, 'gravel'],
      [-295, 0, 145, 15, 0, 'tarmac_runoff'],
      [-200, 0, 45, 15.5, 0, 'tarmac_runoff'],
      [-100, 0, 0, 16, 0, 'tarmac_runoff'],
    ],
  }),

  // 7. Austin Mesa (DESERT_PAVILION)
  buildBlueprint({
    id: 'austin_mesa',
    name: 'Austin Mesa',
    subtitle: 'Red-rock ridge circuit · Blind uphill Turn 1, flowing canyon esses & triple-apex stadium',
    calendarBiome: 'DESERT_PAVILION',
    biome: 'desert',
    timeOfDay: 'golden_hour',
    difficulty: 'Hard',
    direction: 'CCW',
    isStreet: false,
    isCoastal: false,
    defaultLaps: 3,
    defaultWidthM: 15.5,
    runoffWidthMeters: 9.0,
    maxAutoBankDeg: 5,
    pitSide: -1,
    grandstands: [
      { u: 0.03, side: 1, lengthMeters: 100 },
      { u: 0.11, side: 1, lengthMeters: 80 },
      { u: 0.83, side: 1, lengthMeters: 90 },
    ],
    medalTimesSec: { author: 70.0, gold: 73.5, silver: 80.5, bronze: 94.5 },
    sectors: [0.34, 0.69, 1.0],
    corners: [
      { index: 1, name: 'Mesa Summit Left', sNorm: 0.11, direction: 'L', targetGear: 2, kerbSide: 'both' },
      { index: 2, name: 'Canyon Esses', sNorm: 0.27, direction: 'R', targetGear: 5, kerbSide: 'both' },
      { index: 3, name: 'Far Hairpin', sNorm: 0.47, direction: 'L', targetGear: 2, kerbSide: 'inner' },
      { index: 4, name: 'Back Straight Braking', sNorm: 0.69, direction: 'L', targetGear: 2, kerbSide: 'both' },
      { index: 5, name: 'Triple Apex Stadium', sNorm: 0.83, direction: 'R', targetGear: 4, kerbSide: 'inner' },
    ],
    controlPoints: [
      [0, 0, 0, 16, 0, 'tarmac_runoff'],
      [230, 18, 0, 16, 0, 'tarmac_runoff'],
      [255, 22, -55, 15, 0, 'tarmac_runoff'],
      [170, 14, -100, 15, 0, 'tarmac_runoff'],
      [195, 10, -195, 15, 0, 'tarmac_runoff'],
      [125, 6, -265, 15, 0, 'tarmac_runoff'],
      [155, 4, -365, 15, 0, 'gravel'],
      [65, 2, -430, 14.5, 0, 'tarmac_runoff'],
      [-85, 2, -395, 15.5, 0, 'tarmac_runoff'],
      [-305, 1, -295, 16, 0, 'tarmac_runoff'],
      [-335, 1, -185, 15, 0, 'tarmac_runoff'],
      [-230, 0, -145, 15, 2, 'tarmac_runoff'],
      [-245, 0, -65, 15, 0, 'tarmac_runoff'],
      [-145, 0, -10, 16, 0, 'tarmac_runoff'],
    ],
  }),

  // 8. Northampton Airfield (NORDIC_GLACIER)
  buildBlueprint({
    id: 'northampton_airfield',
    name: 'Northampton Airfield',
    subtitle: 'High-downforce airfield · Flat-out sweepers, rhythmic S-complex & wide overtaking lines',
    calendarBiome: 'NORDIC_GLACIER',
    biome: 'nordic',
    timeOfDay: 'overcast',
    difficulty: 'Medium',
    direction: 'CW',
    isStreet: false,
    isCoastal: false,
    defaultLaps: 3,
    defaultWidthM: 16.0,
    runoffWidthMeters: 9.5,
    maxAutoBankDeg: 4,
    pitSide: 1,
    grandstands: [
      { u: 0.03, side: -1, lengthMeters: 105 },
      { u: 0.45, side: -1, lengthMeters: 85 },
      { u: 0.9, side: -1, lengthMeters: 90 },
    ],
    extraSectionTags: [
      { startU: 0.87, endU: 0.93, tag: 'chicane', side: 0 },
    ],
    medalTimesSec: { author: 68.5, gold: 71.9, silver: 78.8, bronze: 92.5 },
    sectors: [0.33, 0.67, 1.0],
    corners: [
      { index: 1, name: 'Abbey Fast Right', sNorm: 0.1, direction: 'R', targetGear: 6, kerbSide: 'both' },
      { index: 2, name: 'Loop Complex', sNorm: 0.24, direction: 'L', targetGear: 2, kerbSide: 'inner' },
      { index: 3, name: 'Hangar Sweeper', sNorm: 0.45, direction: 'R', targetGear: 6, kerbSide: 'outer' },
      { index: 4, name: 'Airfield Esses', sNorm: 0.63, direction: 'L', targetGear: 5, kerbSide: 'both' },
      { index: 5, name: 'Club Chicane', sNorm: 0.9, direction: 'R', targetGear: 3, kerbSide: 'both' },
    ],
    controlPoints: [
      [0, 0, 0, 16, 0, 'tarmac_runoff'],
      [240, 0, 0, 16, 0, 'tarmac_runoff'],
      [335, 0, 55, 16, 0, 'tarmac_runoff'],
      [315, 1, 145, 15, 0, 'gravel'],
      [245, 1, 160, 15, 0, 'tarmac_runoff'],
      [285, 2, 265, 16, 0, 'grass'],
      [210, 2, 385, 16, 0, 'gravel'],
      [60, 2, 410, 16, 0, 'grass'],
      [-55, 1, 355, 15.5, 0, 'tarmac_runoff'],
      [-140, 1, 395, 15.5, 0, 'tarmac_runoff'],
      [-265, 1, 330, 16, 0, 'gravel'],
      [-335, 0, 200, 16, 0, 'gravel'],
      [-265, 0, 80, 15.5, 0, 'tarmac_runoff'],
      [-165, 0, 30, 15.5, 0, 'tarmac_runoff'],
      [-85, 0, 0, 16, 0, 'tarmac_runoff'],
    ],
  }),

  // 9. North Sea Bowl (NORDIC_GLACIER / Coastal Banked Dunes)
  buildBlueprint({
    id: 'north_sea_bowl',
    name: 'North Sea Bowl',
    subtitle: 'Banked coastal dune rollercoaster · Steep 14° & 16° bowls with sweeping ridge descents',
    calendarBiome: 'NORDIC_GLACIER',
    biome: 'coastal',
    timeOfDay: 'overcast',
    difficulty: 'Medium',
    direction: 'CW',
    isStreet: false,
    isCoastal: true,
    defaultLaps: 3,
    defaultWidthM: 14.0,
    runoffWidthMeters: 7.5,
    maxAutoBankDeg: 6,
    pitSide: 1,
    grandstands: [
      { u: 0.03, side: -1, lengthMeters: 90 },
      { u: 0.28, side: -1, lengthMeters: 70 },
      { u: 0.9, side: -1, lengthMeters: 80 },
    ],
    medalTimesSec: { author: 59.5, gold: 62.5, silver: 68.4, bronze: 80.3 },
    sectors: [0.34, 0.68, 1.0],
    corners: [
      { index: 1, name: 'Dune Hairpin', sNorm: 0.13, direction: 'R', targetGear: 3, kerbSide: 'both' },
      { index: 2, name: 'Banked Bowl', sNorm: 0.28, direction: 'L', targetGear: 4, kerbSide: 'inner' },
      { index: 3, name: 'Coastal Ridge', sNorm: 0.52, direction: 'R', targetGear: 5, kerbSide: 'both' },
      { index: 4, name: 'Chicane Dip', sNorm: 0.74, direction: 'R', targetGear: 3, kerbSide: 'both' },
      { index: 5, name: 'Final 18-Deg Bank', sNorm: 0.9, direction: 'R', targetGear: 6, kerbSide: 'outer' },
    ],
    controlPoints: [
      [0, 0, 0, 15, 0, 'tarmac_runoff'],
      [250, 0, 0, 15, 0, 'gravel'],
      [305, 1, 55, 14, 6, 'gravel'],
      [235, 3, 120, 14, -14, 'gravel'],
      [255, 9, 230, 14, 0, 'grass'],
      [175, 12, 325, 14, 4, 'gravel'],
      [45, 10, 345, 14, 2, 'grass'],
      [-90, 6, 295, 14, 0, 'gravel'],
      [-185, 3, 240, 14, 0, 'gravel'],
      [-245, 1, 145, 14.5, 8, 'gravel'],
      [-215, 0, 45, 15, 16, 'tarmac_runoff'],
      [-110, 0, 0, 15, 6, 'tarmac_runoff'],
    ],
  }),

  // 10. Mie Figure-Eight (NORDIC_GLACIER — 10m+ bridge crossover)
  buildBlueprint({
    id: 'mie_figure_eight',
    name: 'Mie Figure-Eight',
    subtitle: 'Iconic crossover figure-eight · Rhythmic esses, underpass dip & 11 m viaduct overpass',
    calendarBiome: 'NORDIC_GLACIER',
    biome: 'nordic',
    timeOfDay: 'morning',
    difficulty: 'Hard',
    direction: 'CW',
    isStreet: false,
    isCoastal: false,
    hasIntendedCrossover: true,
    defaultLaps: 3,
    defaultWidthM: 14.5,
    runoffWidthMeters: 8.0,
    maxAutoBankDeg: 5,
    pitSide: 1,
    grandstands: [
      { u: 0.03, side: -1, lengthMeters: 95 },
      { u: 0.24, side: -1, lengthMeters: 80 },
      { u: 0.86, side: -1, lengthMeters: 80 },
    ],
    extraSectionTags: [
      { startU: 0.78, endU: 0.94, tag: 'bridge', side: 0 },
    ],
    medalTimesSec: { author: 71.0, gold: 74.6, silver: 81.7, bronze: 95.9 },
    sectors: [0.33, 0.67, 1.0],
    corners: [
      { index: 1, name: 'Fast Entry Right', sNorm: 0.09, direction: 'R', targetGear: 5, kerbSide: 'both' },
      { index: 2, name: 'Rhythmic Esses', sNorm: 0.24, direction: 'L', targetGear: 4, kerbSide: 'both' },
      { index: 3, name: 'Underpass Dip', sNorm: 0.43, direction: 'R', targetGear: 3, kerbSide: 'inner' },
      { index: 4, name: 'West Spoon Curve', sNorm: 0.65, direction: 'L', targetGear: 4, kerbSide: 'both' },
      { index: 5, name: 'Overpass 130R & Chicane', sNorm: 0.86, direction: 'L', targetGear: 6, kerbSide: 'both' },
    ],
    controlPoints: [
      [0, 10, 0, 15.5, 0, 'tarmac_runoff'],
      [240, 8, 0, 15.5, 0, 'gravel'],
      [315, 6, 65, 14.5, 0, 'gravel'],
      [260, 5, 140, 14.5, 0, 'grass'],
      [295, 5, 220, 14.5, 0, 'grass'],
      [225, 4, 285, 14.5, 0, 'gravel'],
      [110, 1, 255, 14.5, 0, 'gravel'],
      [0, 0, 180, 14.5, 0, 'tarmac_runoff'],
      [-115, 0, 115, 14.5, 0, 'gravel'],
      [-255, 2, 85, 14.5, 0, 'gravel'],
      [-335, 4, 155, 14.5, 0, 'gravel'],
      [-295, 6, 265, 14.5, 0, 'grass'],
      [-170, 9, 275, 15, 0, 'grass'],
      [-35, 11, 195, 15, 0, 'tarmac_runoff'],
      [18, 11, 95, 15, 0, 'tarmac_runoff'],
      [-60, 10, 62, 15, 0, 'tarmac_runoff'],
      [-125, 10, 36, 15, 0, 'tarmac_runoff'],
      [-110, 10, 4, 15, 0, 'tarmac_runoff'],
      [-55, 10, 0, 15.5, 0, 'tarmac_runoff'],
    ],
  }),

  // 11. Marina Nocturne (TWILIGHT_ARCHITECTURE — Floodlit Night Street)
  buildBlueprint({
    id: 'marina_nocturne',
    name: 'Marina Nocturne',
    subtitle: 'Floodlit bayfront street grid · Tight 90-degree walls, esplanade bridge & sweeping bayfront',
    calendarBiome: 'TWILIGHT_ARCHITECTURE',
    biome: 'urban',
    timeOfDay: 'night',
    difficulty: 'Hard',
    direction: 'CCW',
    isStreet: true,
    isCoastal: true,
    defaultLaps: 3,
    defaultWidthM: 13.5,
    runoffWidthMeters: 2.2,
    maxAutoBankDeg: 3,
    pitSide: -1,
    grandstands: [
      { u: 0.03, side: 1, lengthMeters: 90 },
      { u: 0.69, side: 1, lengthMeters: 80 },
      { u: 0.88, side: 1, lengthMeters: 85 },
    ],
    extraSectionTags: [
      { startU: 0.09, endU: 0.14, tag: 'chicane', side: 0 },
    ],
    medalTimesSec: { author: 69.0, gold: 72.5, silver: 79.4, bronze: 93.2 },
    sectors: [0.33, 0.67, 1.0],
    corners: [
      { index: 1, name: 'Harbor Chicane', sNorm: 0.11, direction: 'L', targetGear: 3, kerbSide: 'both' },
      { index: 2, name: 'Boulevard 90', sNorm: 0.3, direction: 'R', targetGear: 2, kerbSide: 'inner' },
      { index: 3, name: 'Memorial Hairpin', sNorm: 0.49, direction: 'L', targetGear: 2, kerbSide: 'inner' },
      { index: 4, name: 'Esplanade Bridge', sNorm: 0.69, direction: 'L', targetGear: 4, kerbSide: 'both' },
      { index: 5, name: 'Bayfront Sweep', sNorm: 0.88, direction: 'L', targetGear: 5, kerbSide: 'outer' },
    ],
    controlPoints: [
      [0, 0, 0, 14, 0, 'street_wall'],
      [235, 0, 0, 14, 0, 'street_wall'],
      [270, 0, -45, 13.5, 0, 'street_wall'],
      [240, 0, -95, 13.5, 0, 'street_wall'],
      [305, 0, -210, 13.5, 0, 'street_wall'],
      [230, 0, -295, 13.5, 0, 'street_wall'],
      [95, 0, -275, 13.5, 0, 'street_wall'],
      [30, 0, -335, 13.5, 0, 'street_wall'],
      [-115, 1, -315, 13.5, 0, 'street_wall'],
      [-245, 2, -235, 13.5, 0, 'street_wall'],
      [-275, 1, -135, 13.5, 0, 'street_wall'],
      [-205, 0, -95, 13.5, 0, 'street_wall'],
      [-215, 0, -25, 13.5, 0, 'street_wall'],
      [-115, 0, 0, 14, 0, 'street_wall'],
    ],
  }),

  // 12. Paulista Bowl (TWILIGHT_ARCHITECTURE — Counter-clockwise Amphitheatre)
  buildBlueprint({
    id: 'paulista_bowl',
    name: 'Paulista Bowl',
    subtitle: 'Counter-clockwise hillside bowl · Plunging S-entry, infield hairpin & flat-out climb',
    calendarBiome: 'TWILIGHT_ARCHITECTURE',
    biome: 'twilight',
    timeOfDay: 'dusk',
    difficulty: 'Medium',
    direction: 'CCW',
    isStreet: false,
    isCoastal: false,
    defaultLaps: 3,
    defaultWidthM: 15.0,
    runoffWidthMeters: 8.5,
    maxAutoBankDeg: 5,
    pitSide: -1,
    grandstands: [
      { u: 0.03, side: 1, lengthMeters: 95 },
      { u: 0.28, side: 1, lengthMeters: 75 },
      { u: 0.85, side: 1, lengthMeters: 85 },
    ],
    medalTimesSec: { author: 57.5, gold: 60.4, silver: 66.1, bronze: 77.6 },
    sectors: [0.32, 0.68, 1.0],
    corners: [
      { index: 1, name: 'Plunge Esses', sNorm: 0.13, direction: 'L', targetGear: 3, kerbSide: 'both' },
      { index: 2, name: 'Sun Curve', sNorm: 0.28, direction: 'L', targetGear: 5, kerbSide: 'inner' },
      { index: 3, name: 'Lake Descent', sNorm: 0.46, direction: 'L', targetGear: 3, kerbSide: 'both' },
      { index: 4, name: 'Infield Hairpin', sNorm: 0.65, direction: 'R', targetGear: 2, kerbSide: 'both' },
      { index: 5, name: 'Junction Climb', sNorm: 0.85, direction: 'L', targetGear: 4, kerbSide: 'inner' },
    ],
    controlPoints: [
      [0, 10, 0, 15.5, 0, 'tarmac_runoff'],
      [235, 12, 0, 15.5, 0, 'tarmac_runoff'],
      [285, 6, -45, 14.5, 0, 'tarmac_runoff'],
      [245, 2, -105, 14.5, 0, 'grass'],
      [270, 0, -225, 15, 2, 'gravel'],
      [155, -2, -310, 15, 0, 'grass'],
      [25, -4, -270, 14.5, 0, 'tarmac_runoff'],
      [-55, -5, -195, 14.5, 0, 'grass'],
      [5, -3, -145, 14.5, 0, 'tarmac_runoff'],
      [-65, -2, -95, 14.5, 0, 'tarmac_runoff'],
      [-195, 0, -145, 15, 0, 'gravel'],
      [-255, 3, -65, 15, 2, 'tarmac_runoff'],
      [-145, 7, -10, 15.5, 0, 'tarmac_runoff'],
    ],
  }),
];
