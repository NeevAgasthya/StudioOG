/**
 * Pure-data motorsport circuit blueprints (Zero Three.js imports).
 * 12 F1-inspired Grand Prix & street circuits + 2 bonus circuits (Super Ring & Kart Garden).
 * Every circuit starts at (0, 0) heading straight along -Z with >= 160 m before Turn 1.
 */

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

export type TrackSectionTag =
  | 'kerb'
  | 'boost'
  | 'gravel'
  | 'tunnel'
  | 'bridge'
  | 'chicane';

export interface ElevationKeyframe {
  readonly u: number; // 0..1 lap fraction
  readonly y: number; // metres
}

export interface WidthKeyframe {
  readonly u: number; // 0..1 lap fraction
  readonly width: number; // metres (>= 9 m)
}

export interface BankOverride {
  readonly startU: number;
  readonly endU: number;
  readonly bankDeg: number; // positive banks right side down (left turn), negative banks left side down (right turn)
}

export interface SectionTagSpan {
  readonly startU: number;
  readonly endU: number;
  readonly tag: TrackSectionTag;
  readonly side?: -1 | 0 | 1; // 0 = both sides / full road
}

export interface NamedCorner {
  readonly number: number;
  readonly name: string;
  readonly u: number;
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

export interface CircuitBlueprint {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly biome: TrackBiomeId;
  readonly timeOfDay: TrackTimeOfDay;
  readonly difficulty: TrackDifficulty;
  readonly isStreet: boolean;
  readonly isCoastal: boolean;
  readonly isBonus: boolean;
  readonly hasIntendedCrossover: boolean;
  readonly defaultLaps: number;
  readonly baseWidthMeters: number;
  readonly runoffWidthMeters: number;
  readonly maxAutoBankDeg: number;
  readonly controlPointsXZ: readonly (readonly [number, number])[];
  readonly elevationProfile: readonly ElevationKeyframe[];
  readonly widthProfile: readonly WidthKeyframe[];
  readonly bankOverrides: readonly BankOverride[];
  readonly sectionTags: readonly SectionTagSpan[];
  readonly corners: readonly NamedCorner[];
  readonly sectorSplitsU: readonly [number, number];
  readonly pitSide: -1 | 1;
  readonly grandstands: readonly GrandstandHint[];
  readonly medalsMs: TrackMedalsMs;
}

/**
 * Generates clean, evenly spaced plan-view control points (40–90 points) from
 * coarse geometric waypoints by subdividing straight/corner segments so centripetal
 * Catmull-Rom never overshoots chicanes or long straights.
 */
function subdivideLoopXZ(
  waypoints: readonly (readonly [number, number])[],
  maxSegmentLength = 68
): readonly (readonly [number, number])[] {
  const result: [number, number][] = [];
  const count = waypoints.length;
  for (let i = 0; i < count; i++) {
    const [x0, z0] = waypoints[i];
    const [x1, z1] = waypoints[(i + 1) % count];
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(dist / maxSegmentLength));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      result.push([
        Math.round((x0 + (x1 - x0) * t) * 10) / 10,
        Math.round((z0 + (z1 - z0) * t) * 10) / 10,
      ]);
    }
  }
  return result;
}

export const CIRCUIT_BLUEPRINTS: readonly CircuitBlueprint[] = [
  // 1. Lightning Park (Monza-style) — ~3.6 km, flat, 4 long straights, 2 chicanes, fast final curve
  {
    id: 'lightning-park',
    name: 'Lightning Park',
    subtitle: 'Temple of Speed · Four power straights, twin chicanes & sweeping final arc',
    biome: 'forest',
    timeOfDay: 'noon',
    difficulty: 'Easy',
    isStreet: false,
    isCoastal: false,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 15.5,
    runoffWidthMeters: 7.5,
    maxAutoBankDeg: 4,
    controlPointsXZ: subdivideLoopXZ(
      [
        [0, 0],
        [0, -240],
        [0, -490],
        // Prima Chicane (right-left)
        [36, -545],
        [18, -605],
        [70, -665],
        // Curva Grande sweeping right
        [205, -735],
        [365, -720],
        [495, -625],
        // Seconda Chicane (left-right)
        [540, -560],
        [605, -575],
        [665, -510],
        // Twin Lesmo right-handers
        [745, -390],
        [755, -245],
        [680, -145],
        [660, -25],
        // Long back straight
        [645, 195],
        [625, 415],
        // Ascari-style fast chicane
        [560, 485],
        [480, 465],
        [395, 515],
        // Parabolica fast final right curve back to main straight
        [225, 530],
        [75, 465],
        [8, 345],
        [0, 175],
      ],
      68
    ),
    elevationProfile: [
      { u: 0.0, y: 0 },
      { u: 0.25, y: 1.5 },
      { u: 0.55, y: 2.2 },
      { u: 0.8, y: 0.8 },
      { u: 1.0, y: 0 },
    ],
    widthProfile: [
      { u: 0.0, width: 16 },
      { u: 0.14, width: 12.5 },
      { u: 0.22, width: 15.5 },
      { u: 0.41, width: 12.5 },
      { u: 0.52, width: 15 },
      { u: 0.85, width: 16 },
      { u: 1.0, width: 16 },
    ],
    bankOverrides: [],
    sectionTags: [
      { startU: 0.02, endU: 0.11, tag: 'boost' },
      { startU: 0.13, endU: 0.19, tag: 'chicane' },
      { startU: 0.14, endU: 0.18, tag: 'gravel', side: 1 },
      { startU: 0.39, endU: 0.44, tag: 'chicane' },
      { startU: 0.58, endU: 0.69, tag: 'boost' },
      { startU: 0.82, endU: 0.93, tag: 'gravel', side: 1 },
    ],
    corners: [
      { number: 1, name: 'Prima Chicane', u: 0.15, type: 'Chicane', targetSpeedKmh: 95 },
      { number: 2, name: 'Grand Curve', u: 0.26, type: 'Sweeper', targetSpeedKmh: 255 },
      { number: 3, name: 'Forest Chicane', u: 0.41, type: 'Chicane', targetSpeedKmh: 115 },
      { number: 4, name: 'Pine Twin I', u: 0.5, type: 'Sweeper', targetSpeedKmh: 185 },
      { number: 5, name: 'Pine Twin II', u: 0.56, type: 'Sweeper', targetSpeedKmh: 195 },
      { number: 6, name: 'S-Variant', u: 0.75, type: 'Chicane', targetSpeedKmh: 165 },
      { number: 7, name: 'Parabolic Arc', u: 0.88, type: 'Sweeper', targetSpeedKmh: 215 },
    ],
    sectorSplitsU: [0.33, 0.67],
    pitSide: 1,
    grandstands: [
      { u: 0.97, side: -1, lengthMeters: 160 },
      { u: 0.03, side: -1, lengthMeters: 140 },
      { u: 0.15, side: -1, lengthMeters: 95 },
      { u: 0.88, side: -1, lengthMeters: 120 },
    ],
    medalsMs: { author: 56000, gold: 61500, silver: 69000, bronze: 79000 },
  },

  // 2. Ardennes Ridge (Spa-style) — ~4.5 km, 40m elevation, uphill compression into blind crest, 1 km straight
  {
    id: 'ardennes-ridge',
    name: 'Ardennes Ridge',
    subtitle: 'Mountain Classic · 40 m valley climb, blind Raidillon crest & 1 km straight',
    biome: 'alpine',
    timeOfDay: 'morning',
    difficulty: 'Hard',
    isStreet: false,
    isCoastal: false,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 15,
    runoffWidthMeters: 7.5,
    maxAutoBankDeg: 6,
    controlPointsXZ: subdivideLoopXZ(
      [
        // Clean non-intersecting 4.4 km Ardennes layout
        [0, 0],
        [0, -220],
        // Hairpin right at T1
        [45, -310],
        [135, -305],
        // Plunge & Uphill Compression (Eau Crest)
        [210, -245],
        [275, -290],
        [355, -255],
        // 1.0 km high-speed Ridge Straight heading East-North
        [595, -255],
        [855, -260],
        [1110, -240],
        // Ridge Chicane (right-left)
        [1205, -170],
        [1185, -75],
        [1265, 15],
        // Deep Valley Hairpin
        [1245, 165],
        [1110, 210],
        [980, 130],
        // Fast downhill Double-Left Sweepers
        [845, 175],
        [755, 315],
        [615, 365],
        [475, 295],
        // Campus chicane & sweeping return
        [365, 355],
        [225, 330],
        [110, 255],
        // Final Bus-Stop Chicane
        [60, 185],
        [-25, 155],
        [-5, 95],
      ],
      74
    ),
    elevationProfile: [
      { u: 0.0, y: 12 },
      { u: 0.08, y: 14 },
      { u: 0.14, y: 4 }, // valley compression bottom
      { u: 0.24, y: 38 }, // uphill blind crest (~8.5% grade)
      { u: 0.42, y: 42 }, // ridge straight plateau
      { u: 0.56, y: 24 }, // downhill sweepers
      { u: 0.72, y: 6 }, // valley floor
      { u: 0.88, y: 10 },
      { u: 1.0, y: 12 },
    ],
    widthProfile: [
      { u: 0.0, width: 15 },
      { u: 0.15, width: 14 },
      { u: 0.4, width: 15.5 },
      { u: 0.93, width: 12 },
      { u: 1.0, width: 15 },
    ],
    bankOverrides: [
      { startU: 0.16, endU: 0.21, bankDeg: 6 },
      { startU: 0.62, endU: 0.72, bankDeg: 7 },
    ],
    sectionTags: [
      { startU: 0.24, endU: 0.39, tag: 'boost' },
      { startU: 0.43, endU: 0.49, tag: 'chicane' },
      { startU: 0.52, endU: 0.58, tag: 'gravel', side: 1 },
      { startU: 0.63, endU: 0.72, tag: 'gravel', side: -1 },
      { startU: 0.91, endU: 0.96, tag: 'chicane' },
    ],
    corners: [
      { number: 1, name: 'Source Hairpin', u: 0.09, type: 'Hairpin', targetSpeedKmh: 85 },
      { number: 2, name: 'Eau Crest Compression', u: 0.18, type: 'Esses', targetSpeedKmh: 260 },
      { number: 3, name: 'Ridge Chicane', u: 0.45, type: 'Chicane', targetSpeedKmh: 130 },
      { number: 4, name: 'Valley Hairpin', u: 0.56, type: 'Hairpin', targetSpeedKmh: 105 },
      { number: 5, name: 'Double Gauche', u: 0.68, type: 'Sweeper', targetSpeedKmh: 225 },
      { number: 6, name: 'Pine Sweeper', u: 0.83, type: 'Sweeper', targetSpeedKmh: 250 },
      { number: 7, name: 'Bus-Stop Chicane', u: 0.94, type: 'Chicane', targetSpeedKmh: 90 },
    ],
    sectorSplitsU: [0.35, 0.7],
    pitSide: 1,
    grandstands: [
      { u: 0.98, side: -1, lengthMeters: 150 },
      { u: 0.18, side: -1, lengthMeters: 130 },
      { u: 0.93, side: 1, lengthMeters: 100 },
    ],
    medalsMs: { author: 72000, gold: 79000, silver: 88000, bronze: 100000 },
  },

  // 3. Ring of Eight (Suzuka-style) — ~3.9 km, true figure-8 with bridge crossover (>= 10 m clearance)
  {
    id: 'ring-of-eight',
    name: 'Ring of Eight',
    subtitle: 'Figure-Eight Technical · Flowing S-curves, overpass bridge & ultra-fast kink',
    biome: 'forest',
    timeOfDay: 'overcast',
    difficulty: 'Hard',
    isStreet: false,
    isCoastal: false,
    isBonus: false,
    hasIntendedCrossover: true,
    defaultLaps: 3,
    baseWidthMeters: 14.5,
    runoffWidthMeters: 7.0,
    maxAutoBankDeg: 5,
    controlPointsXZ: subdivideLoopXZ(
      [
        // Orthogonal Figure-8 (Crossing at x = 440, z = -120 at 90-degree angle):
        // West Lobe: x in [0..440], z in [-420..+240]
        // East Lobe: x in [440..940], z in [-420..+240]
        // Start Straight: x = 0, z = 0 -> -240 (West edge going North)
        [0, 0],
        [0, -240],
        // T1-T2 sweeping right
        [55, -365],
        [170, -410],
        // Dragon Esses heading East-South toward Underpass (440, -120)
        [245, -350],
        [310, -375],
        [375, -295],
        [440, -225],
        [440, -120], // LOWER UNDERPASS (y = 0 m, heading +Z South)
        [440, -10],
        // Entering East Lobe (South-East Spoon & Hairpin)
        [485, 115],
        [605, 190],
        [755, 180],
        [865, 85],
        // Tight East Hairpin & fast North-East return
        [880, -65],
        [785, -135],
        [865, -245],
        [805, -375],
        [660, -385],
        [565, -260],
        [530, -120],
        [440, -120], // UPPER OVERPASS BRIDGE (y = 11.5 m, heading -X West, 90-degree crossing)
        [330, -120],
        // Fast 130R-style sweeper & Final Chicane back to Start Straight
        [245, -60],
        [220, 65],
        [145, 170],
        [60, 195],
        [15, 145],
        [-12, 105],
        [0, 60],
      ],
      68
    ),
    elevationProfile: [
      { u: 0.0, y: 2 },
      { u: 0.14, y: 6 },
      { u: 0.25, y: 0 }, // LOWER UNDERPASS deck (y = 0 m)
      { u: 0.34, y: 0 },
      { u: 0.48, y: 8 },
      { u: 0.62, y: 12 },
      { u: 0.72, y: 11.5 }, // UPPER BRIDGE deck (y = 11.5 m -> 11.5 m clearance!)
      { u: 0.77, y: 10.5 },
      { u: 0.88, y: 4 },
      { u: 1.0, y: 2 },
    ],
    widthProfile: [
      { u: 0.0, width: 15 },
      { u: 0.28, width: 13.5 },
      { u: 0.73, width: 13.5 },
      { u: 0.94, width: 12 },
      { u: 1.0, width: 15 },
    ],
    bankOverrides: [{ startU: 0.79, endU: 0.85, bankDeg: 6 }],
    sectionTags: [
      { startU: 0.01, endU: 0.07, tag: 'boost' },
      { startU: 0.24, endU: 0.31, tag: 'tunnel' }, // underpass section
      { startU: 0.7, endU: 0.77, tag: 'bridge' }, // overpass bridge
      { startU: 0.43, endU: 0.5, tag: 'gravel', side: 1 },
      { startU: 0.91, endU: 0.96, tag: 'chicane' },
    ],
    corners: [
      { number: 1, name: 'First Curve', u: 0.09, type: 'Sweeper', targetSpeedKmh: 205 },
      { number: 2, name: 'Dragon Esses', u: 0.18, type: 'Esses', targetSpeedKmh: 175 },
      { number: 3, name: 'Underpass Entry', u: 0.27, type: 'Kink', targetSpeedKmh: 230 },
      { number: 4, name: 'Spoon Double-Apex', u: 0.43, type: 'Sweeper', targetSpeedKmh: 145 },
      { number: 5, name: 'East Hairpin', u: 0.54, type: 'Hairpin', targetSpeedKmh: 85 },
      { number: 6, name: 'Bridge Kink 130R', u: 0.79, type: 'Kink', targetSpeedKmh: 265 },
      { number: 7, name: 'Triangle Chicane', u: 0.93, type: 'Chicane', targetSpeedKmh: 90 },
    ],
    sectorSplitsU: [0.33, 0.68],
    pitSide: -1,
    grandstands: [
      { u: 0.98, side: 1, lengthMeters: 140 },
      { u: 0.18, side: -1, lengthMeters: 110 },
      { u: 0.73, side: 1, lengthMeters: 100 },
    ],
    medalsMs: { author: 66000, gold: 72500, silver: 81000, bronze: 92000 },
  },

  // 4. Harbour Streets (Monaco-style) — ~2.4 km, 10.5–11.5 m wide, walls, tunnel, tight hairpin, harbour chicane
  {
    id: 'harbour-streets',
    name: 'Harbour Streets',
    subtitle: 'Principality Street Circuit · Tight barriers, Grand Hairpin, covered Tunnel & marina chicane',
    biome: 'coastal',
    timeOfDay: 'golden_hour',
    difficulty: 'Hard',
    isStreet: true,
    isCoastal: true,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 11,
    runoffWidthMeters: 1.5,
    maxAutoBankDeg: 2,
    controlPointsXZ: subdivideLoopXZ(
      [
        // Harbourfront Pit Straight (heading -Z)
        [0, 0],
        [0, -190],
        // Ste-Devote-style sharp right uphill
        [45, -260],
        [130, -285],
        // Uphill Casino sweep
        [240, -325],
        [330, -295],
        [375, -210],
        // Tight Grand Hotel Hairpin (smooth minimum 20m radius so F1 car handles cleanly)
        [340, -145],
        [285, -155],
        [280, -100],
        // Portier right into Harbour Tunnel
        [365, -45],
        [445, 25],
        [435, 155],
        [365, 265],
        // Harbour Chicane (left-right out of tunnel)
        [295, 290],
        [265, 240],
        [200, 265],
        // Swimming-Pool S-bends along the marina
        [120, 250],
        [75, 290],
        [15, 265],
        // Rascasse tight final right-hander onto pit straight
        [-25, 195],
        [-10, 110],
      ],
      48
    ),
    elevationProfile: [
      { u: 0.0, y: 1 },
      { u: 0.14, y: 4 },
      { u: 0.28, y: 18 }, // uphill casino square
      { u: 0.42, y: 10 }, // descending hairpin
      { u: 0.55, y: 2 }, // tunnel floor near sea level
      { u: 0.72, y: 1.5 }, // harbourfront
      { u: 1.0, y: 1 },
    ],
    widthProfile: [
      { u: 0.0, width: 11.5 },
      { u: 0.36, width: 10.5 },
      { u: 0.58, width: 11.5 },
      { u: 0.85, width: 10.5 },
      { u: 1.0, width: 11.5 },
    ],
    bankOverrides: [],
    sectionTags: [
      { startU: 0.51, endU: 0.65, tag: 'tunnel' },
      { startU: 0.54, endU: 0.62, tag: 'boost' },
      { startU: 0.68, endU: 0.75, tag: 'chicane' },
      { startU: 0.8, endU: 0.87, tag: 'chicane' },
    ],
    corners: [
      { number: 1, name: 'Chapel Corner', u: 0.1, type: '90-Degree', targetSpeedKmh: 95 },
      { number: 2, name: 'Terrace Square', u: 0.27, type: 'Sweeper', targetSpeedKmh: 155 },
      { number: 3, name: 'Grand Hairpin', u: 0.41, type: 'Hairpin', targetSpeedKmh: 62 },
      { number: 4, name: 'Seafront Tunnel', u: 0.58, type: 'Kink', targetSpeedKmh: 245 },
      { number: 5, name: 'Nouvelle Chicane', u: 0.71, type: 'Chicane', targetSpeedKmh: 85 },
      { number: 6, name: 'Marina Pool', u: 0.83, type: 'Esses', targetSpeedKmh: 145 },
      { number: 7, name: 'Quay Hairpin', u: 0.92, type: 'Hairpin', targetSpeedKmh: 75 },
    ],
    sectorSplitsU: [0.33, 0.67],
    pitSide: 1,
    grandstands: [
      { u: 0.97, side: -1, lengthMeters: 110 },
      { u: 0.72, side: 1, lengthMeters: 120 },
      { u: 0.83, side: -1, lengthMeters: 95 },
    ],
    medalsMs: { author: 56500, gold: 62000, silver: 70000, bronze: 81000 },
  },

  // 5. Airfield Flow (Silverstone-style) — ~4.0 km, flat & wide, fast direction changes, long back straight
  {
    id: 'airfield-flow',
    name: 'Airfield Flow',
    subtitle: 'High-Downforce Perimeter · Wide flat runways, ultra-fast S-complex & Hangar straight',
    biome: 'alpine',
    timeOfDay: 'overcast',
    difficulty: 'Medium',
    isStreet: false,
    isCoastal: false,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 16,
    runoffWidthMeters: 8.5,
    maxAutoBankDeg: 4,
    controlPointsXZ: subdivideLoopXZ(
      [
        [0, 0],
        [0, -230],
        // Fast Abbey right & Farm left
        [55, -355],
        [25, -455],
        // Village right & Loop left onto Wellington straight
        [115, -510],
        [170, -450],
        [255, -525],
        [455, -585],
        // Brooklands-Luffield wide sweeping right
        [615, -550],
        [680, -445],
        [625, -330],
        // Copse ultra-fast right into Maggotts-Becketts-Chapel high-speed esses
        [755, -260],
        [875, -165],
        [825, -50],
        [915, 65],
        [845, 185],
        // Long Hangar Straight heading West
        [670, 265],
        [420, 325],
        [185, 365],
        // Stowe fast left-right & Club chicane back to pit straight
        [75, 315],
        [115, 210],
        [25, 165],
        [-10, 90],
      ],
      68
    ),
    elevationProfile: [
      { u: 0.0, y: 0 },
      { u: 0.35, y: 2.5 },
      { u: 0.65, y: 1.5 },
      { u: 1.0, y: 0 },
    ],
    widthProfile: [
      { u: 0.0, width: 16 },
      { u: 0.45, width: 15.5 },
      { u: 0.72, width: 16.5 },
      { u: 1.0, width: 16 },
    ],
    bankOverrides: [],
    sectionTags: [
      { startU: 0.19, endU: 0.27, tag: 'boost' },
      { startU: 0.46, endU: 0.59, tag: 'kerb' },
      { startU: 0.63, endU: 0.76, tag: 'boost' },
      { startU: 0.31, endU: 0.38, tag: 'gravel', side: 1 },
      { startU: 0.81, endU: 0.87, tag: 'gravel', side: -1 },
    ],
    corners: [
      { number: 1, name: 'Abbey Sweep', u: 0.09, type: 'Sweeper', targetSpeedKmh: 245 },
      { number: 2, name: 'Arena Loop', u: 0.16, type: 'Hairpin', targetSpeedKmh: 115 },
      { number: 3, name: 'Brooklands Arc', u: 0.32, type: 'Sweeper', targetSpeedKmh: 145 },
      { number: 4, name: 'Copse Flat', u: 0.42, type: 'Kink', targetSpeedKmh: 265 },
      { number: 5, name: 'Airfield Esses', u: 0.52, type: 'Esses', targetSpeedKmh: 215 },
      { number: 6, name: 'Stowe Corner', u: 0.79, type: 'Sweeper', targetSpeedKmh: 175 },
      { number: 7, name: 'Club Chicane', u: 0.91, type: 'Chicane', targetSpeedKmh: 120 },
    ],
    sectorSplitsU: [0.34, 0.67],
    pitSide: 1,
    grandstands: [
      { u: 0.98, side: -1, lengthMeters: 165 },
      { u: 0.52, side: -1, lengthMeters: 140 },
      { u: 0.79, side: 1, lengthMeters: 120 },
    ],
    medalsMs: { author: 63000, gold: 69000, silver: 77500, bronze: 88000 },
  },

  // 6. Senna S Bowl (Interlagos-style) — ~3.2 km, anti-clockwise, 35m elevation, downhill S, uphill pit straight
  {
    id: 'senna-s-bowl',
    name: 'Senna S Bowl',
    subtitle: 'Anti-Clockwise Amphitheatre · 35 m elevation drop, downhill S & sweeping uphill climb',
    biome: 'forest',
    timeOfDay: 'noon',
    difficulty: 'Medium',
    isStreet: false,
    isCoastal: false,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 15,
    runoffWidthMeters: 7.0,
    maxAutoBankDeg: 6,
    controlPointsXZ: subdivideLoopXZ(
      [
        // Uphill Pit Straight heading -Z (anti-clockwise means turns go LEFT first!)
        [0, 0],
        [0, -220],
        // Downhill Senna S (left-right-left)
        [-55, -310],
        [-20, -395],
        [-115, -455],
        // Curva do Sol long sweeping left onto Back Straight
        [-275, -485],
        [-445, -430],
        [-590, -295],
        // Descida do Lago sweeping left
        [-645, -140],
        [-575, 10],
        // Technical infield bowl (Ferradura, Laranjinha, Pinheirinho, Bico de Pato)
        [-430, 35],
        [-345, -60],
        [-255, -20],
        [-315, 105],
        [-415, 185],
        [-345, 290],
        [-205, 295],
        // Mergulho & Juncao fast left onto sweeping uphill pit climb
        [-95, 240],
        [-15, 145],
      ],
      62
    ),
    elevationProfile: [
      { u: 0.0, y: 24 },
      { u: 0.08, y: 28 }, // pit straight crest
      { u: 0.18, y: 8 }, // downhill Senna S plunge
      { u: 0.34, y: 14 }, // back straight rise
      { u: 0.52, y: 2 }, // lake basin low point
      { u: 0.72, y: 6 }, // infield bowl
      { u: 0.88, y: 12 }, // Juncao
      { u: 1.0, y: 24 }, // sweeping uphill climb!
    ],
    widthProfile: [
      { u: 0.0, width: 15.5 },
      { u: 0.14, width: 13 },
      { u: 0.56, width: 13.5 },
      { u: 0.88, width: 15.5 },
      { u: 1.0, width: 15.5 },
    ],
    bankOverrides: [{ startU: 0.88, endU: 0.97, bankDeg: 5 }],
    sectionTags: [
      { startU: 0.0, endU: 0.07, tag: 'boost' },
      { startU: 0.1, endU: 0.18, tag: 'chicane' },
      { startU: 0.27, endU: 0.38, tag: 'boost' },
      { startU: 0.42, endU: 0.49, tag: 'gravel', side: -1 },
      { startU: 0.7, endU: 0.78, tag: 'gravel', side: 1 },
    ],
    corners: [
      { number: 1, name: 'Senna S Entry', u: 0.11, type: 'Esses', targetSpeedKmh: 120 },
      { number: 2, name: 'Sun Sweeper', u: 0.22, type: 'Sweeper', targetSpeedKmh: 215 },
      { number: 3, name: 'Lake Descent', u: 0.43, type: 'Sweeper', targetSpeedKmh: 150 },
      { number: 4, name: 'Horseshoe Bend', u: 0.55, type: 'Sweeper', targetSpeedKmh: 145 },
      { number: 5, name: 'Pine Hairpin', u: 0.66, type: 'Hairpin', targetSpeedKmh: 90 },
      { number: 6, name: 'Duckbill', u: 0.77, type: 'Hairpin', targetSpeedKmh: 95 },
      { number: 7, name: 'Junction Climb', u: 0.89, type: 'Sweeper', targetSpeedKmh: 175 },
    ],
    sectorSplitsU: [0.32, 0.68],
    pitSide: -1,
    grandstands: [
      { u: 0.97, side: 1, lengthMeters: 150 },
      { u: 0.12, side: 1, lengthMeters: 110 },
      { u: 0.65, side: -1, lengthMeters: 120 },
    ],
    medalsMs: { author: 56000, gold: 61500, silver: 69000, bronze: 79000 },
  },

  // 7. Old Town Sprint (Baku-style street) — ~4.0 km, 2 km waterfront straight, 90° corners, narrow 9.5 m castle
  {
    id: 'old-town-sprint',
    name: 'Old Town Sprint',
    subtitle: 'Fortress City Circuit · 1.6 km flat-out boulevard, 90° blocks & narrow Castle Gate',
    biome: 'urban',
    timeOfDay: 'golden_hour',
    difficulty: 'Medium',
    isStreet: true,
    isCoastal: true,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 12.5,
    runoffWidthMeters: 1.8,
    maxAutoBankDeg: 2,
    controlPointsXZ: subdivideLoopXZ(
      [
        // Massive flat-out Waterfront Straight (starts at 0,0 -> continues north 450 m, plus 950 m before start!)
        [0, 0],
        [0, -260],
        [0, -490],
        // T1 90° Left
        [-65, -555],
        [-275, -555],
        // T2 90° Left
        [-340, -490],
        [-340, -305],
        // T3 90° Right into Old Town grid
        [-405, -245],
        [-585, -245],
        // Uphill Narrow Castle Gate chicane (width tapers to 9.5 m — never under 9 m!)
        [-650, -180],
        [-615, -90],
        [-680, -15],
        [-655, 115],
        // High-speed downhill sweeping walls toward Waterfront
        [-560, 245],
        [-475, 425],
        [-365, 580],
        // T16 90° Left onto the massive flat-out Waterfront Boulevard back to Start
        [-215, 675],
        [-45, 660],
        [0, 560],
        [0, 340],
        [0, 170],
      ],
      66
    ),
    elevationProfile: [
      { u: 0.0, y: 0 },
      { u: 0.25, y: 2 },
      { u: 0.44, y: 16 }, // uphill Castle Gate
      { u: 0.56, y: 14 },
      { u: 0.72, y: 2 }, // downhill to waterfront
      { u: 1.0, y: 0 },
    ],
    widthProfile: [
      { u: 0.0, width: 13.5 },
      { u: 0.4, width: 11.5 },
      { u: 0.48, width: 9.5 }, // Narrow Castle Section (strictly >= 9 m)
      { u: 0.55, width: 11.5 },
      { u: 0.78, width: 14 },
      { u: 1.0, width: 13.5 },
    ],
    bankOverrides: [],
    sectionTags: [
      { startU: 0.0, endU: 0.1, tag: 'boost' },
      { startU: 0.44, endU: 0.54, tag: 'chicane' },
      { startU: 0.78, endU: 0.99, tag: 'boost' },
    ],
    corners: [
      { number: 1, name: 'Square Left', u: 0.14, type: '90-Degree', targetSpeedKmh: 95 },
      { number: 2, name: 'Avenue Block', u: 0.23, type: '90-Degree', targetSpeedKmh: 95 },
      { number: 3, name: 'Old Quarter', u: 0.31, type: '90-Degree', targetSpeedKmh: 105 },
      { number: 4, name: 'Castle Gate', u: 0.48, type: 'Chicane', targetSpeedKmh: 85 },
      { number: 5, name: 'Rampart Sweep', u: 0.65, type: 'Sweeper', targetSpeedKmh: 205 },
      { number: 6, name: 'Harbour Launch', u: 0.79, type: '90-Degree', targetSpeedKmh: 115 },
    ],
    sectorSplitsU: [0.34, 0.69],
    pitSide: 1,
    grandstands: [
      { u: 0.98, side: -1, lengthMeters: 160 },
      { u: 0.14, side: 1, lengthMeters: 100 },
      { u: 0.79, side: -1, lengthMeters: 110 },
    ],
    medalsMs: { author: 65000, gold: 71500, silver: 80000, bronze: 91000 },
  },

  // 8. Neon Strip (Night street) — ~3.8 km, night race, emissive avenue lamps, long straights & chicanes
  {
    id: 'neon-strip',
    name: 'Neon Strip',
    subtitle: 'Midnight Grand Prix · Floodlit downtown boulevards, fast chicanes & heavy braking zones',
    biome: 'urban',
    timeOfDay: 'night',
    difficulty: 'Medium',
    isStreet: true,
    isCoastal: false,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 13.5,
    runoffWidthMeters: 2.0,
    maxAutoBankDeg: 3,
    controlPointsXZ: subdivideLoopXZ(
      [
        [0, 0],
        [0, -260],
        // T1-T2 Sweeping right-left chicane
        [60, -345],
        [35, -425],
        // High-speed North Boulevard
        [145, -510],
        [355, -545],
        [565, -515],
        // Arena Chicane right-left-right
        [645, -445],
        [610, -355],
        [695, -275],
        // Long Neon Strip Straight heading South
        [720, -65],
        [710, 185],
        [685, 425],
        // Plaza Hairpin turning West
        [605, 515],
        [490, 480],
        [435, 385],
        // Technical Downtown Chicane
        [310, 395],
        [240, 475],
        [115, 465],
        // Sweeping Final Boulevard back to Start
        [20, 385],
        [0, 215],
      ],
      66
    ),
    elevationProfile: [
      { u: 0.0, y: 0 },
      { u: 0.5, y: 1.5 },
      { u: 1.0, y: 0 },
    ],
    widthProfile: [
      { u: 0.0, width: 14 },
      { u: 0.36, width: 12 },
      { u: 0.55, width: 14.5 },
      { u: 0.82, width: 12 },
      { u: 1.0, width: 14 },
    ],
    bankOverrides: [],
    sectionTags: [
      { startU: 0.01, endU: 0.07, tag: 'boost' },
      { startU: 0.1, endU: 0.16, tag: 'chicane' },
      { startU: 0.34, endU: 0.41, tag: 'chicane' },
      { startU: 0.46, endU: 0.62, tag: 'boost' },
      { startU: 0.78, endU: 0.85, tag: 'chicane' },
    ],
    corners: [
      { number: 1, name: 'Gateway Chicane', u: 0.11, type: 'Chicane', targetSpeedKmh: 110 },
      { number: 2, name: 'Boulevard Arc', u: 0.22, type: 'Sweeper', targetSpeedKmh: 240 },
      { number: 3, name: 'Sphere Chicane', u: 0.37, type: 'Chicane', targetSpeedKmh: 105 },
      { number: 4, name: 'Plaza Hairpin', u: 0.66, type: 'Hairpin', targetSpeedKmh: 95 },
      { number: 5, name: 'Midtown S', u: 0.8, type: 'Chicane', targetSpeedKmh: 115 },
      { number: 6, name: 'Grand Entry', u: 0.9, type: 'Sweeper', targetSpeedKmh: 185 },
    ],
    sectorSplitsU: [0.34, 0.67],
    pitSide: 1,
    grandstands: [
      { u: 0.98, side: -1, lengthMeters: 155 },
      { u: 0.54, side: -1, lengthMeters: 140 },
      { u: 0.66, side: 1, lengthMeters: 110 },
    ],
    medalsMs: { author: 61500, gold: 67500, silver: 75500, bronze: 86000 },
  },

  // 9. Dune Bowl (Zandvoort-style) — ~3.0 km, two steeply banked corners (19° & 18°), blind crests, dunes & sea
  {
    id: 'dune-bowl',
    name: 'Dune Bowl',
    subtitle: 'Coastal Banking Circuit · Two 19° banked bowls, blind dune crests & North Sea breeze',
    biome: 'coastal',
    timeOfDay: 'morning',
    difficulty: 'Medium',
    isStreet: false,
    isCoastal: true,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 14,
    runoffWidthMeters: 6.5,
    maxAutoBankDeg: 7,
    controlPointsXZ: subdivideLoopXZ(
      [
        [0, 0],
        [0, -235],
        // T1 Tarzan Hairpin (wide sweeping 180° right)
        [50, -335],
        [155, -340],
        [205, -245],
        // Gerlach kink into Hugenholtz 19° BANKED BOWL hairpin!
        [190, -145],
        [265, -95],
        [345, -155],
        [385, -255],
        // High-speed coastal dune sweepers (Scheivlak blind crest!)
        [495, -280],
        [585, -195],
        [555, -75],
        [465, 10],
        [515, 130],
        // Hans Ernst chicane into 18° BANKED FINAL BOWL onto pit straight!
        [435, 225],
        [330, 200],
        [245, 255],
        [110, 260],
        [22, 185],
        [0, 95],
      ],
      56
    ),
    elevationProfile: [
      { u: 0.0, y: 3 },
      { u: 0.14, y: 5 },
      { u: 0.29, y: 12 }, // banked bowl rise
      { u: 0.44, y: 20 }, // blind dune crest!
      { u: 0.56, y: 7 }, // fast drop
      { u: 0.72, y: 11 },
      { u: 0.9, y: 6 },
      { u: 1.0, y: 3 },
    ],
    widthProfile: [
      { u: 0.0, width: 14.5 },
      { u: 0.28, width: 15 },
      { u: 0.65, width: 13 },
      { u: 0.88, width: 15.5 },
      { u: 1.0, width: 14.5 },
    ],
    bankOverrides: [
      { startU: 0.25, endU: 0.34, bankDeg: -19 }, // 19-degree Hugenholtz banked left bowl
      { startU: 0.85, endU: 0.95, bankDeg: 18 }, // 18-degree Luyendyk final banked right bowl
    ],
    sectionTags: [
      { startU: 0.0, endU: 0.08, tag: 'boost' },
      { startU: 0.12, endU: 0.19, tag: 'gravel', side: 1 },
      { startU: 0.44, endU: 0.52, tag: 'gravel', side: 1 },
      { startU: 0.73, endU: 0.8, tag: 'chicane' },
      { startU: 0.87, endU: 0.96, tag: 'boost' },
    ],
    corners: [
      { number: 1, name: 'Dune Hairpin', u: 0.13, type: 'Hairpin', targetSpeedKmh: 95 },
      { number: 2, name: 'Hugenholtz 19° Bowl', u: 0.29, type: 'Banked', targetSpeedKmh: 155 },
      { number: 3, name: 'Blind Crest', u: 0.44, type: 'Sweeper', targetSpeedKmh: 205 },
      { number: 4, name: 'Sand Sweeper', u: 0.62, type: 'Sweeper', targetSpeedKmh: 185 },
      { number: 5, name: 'Shore Chicane', u: 0.76, type: 'Chicane', targetSpeedKmh: 115 },
      { number: 6, name: 'Final 18° Bowl', u: 0.9, type: 'Banked', targetSpeedKmh: 265 },
    ],
    sectorSplitsU: [0.33, 0.66],
    pitSide: 1,
    grandstands: [
      { u: 0.97, side: -1, lengthMeters: 140 },
      { u: 0.13, side: -1, lengthMeters: 100 },
      { u: 0.9, side: -1, lengthMeters: 120 },
    ],
    medalsMs: { author: 55000, gold: 60500, silver: 68000, bronze: 78000 },
  },

  // 10. Alpine Sprint (Red Bull Ring-style) — ~2.6 km, 3 big braking zones, hillside, big elevation
  {
    id: 'alpine-sprint',
    name: 'Alpine Sprint',
    subtitle: 'Styrian Hillside · Steep climb, three heavy braking hairpins & fast valley plunge',
    biome: 'alpine',
    timeOfDay: 'noon',
    difficulty: 'Easy',
    isStreet: false,
    isCoastal: false,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 15.5,
    runoffWidthMeters: 8.0,
    maxAutoBankDeg: 5,
    controlPointsXZ: subdivideLoopXZ(
      [
        [0, 0],
        [0, -235],
        // T1 Uphill 90° Right
        [60, -305],
        // Steep uphill straight with slight kink
        [240, -355],
        [455, -395],
        // T3 Summit Hairpin Right
        [545, -345],
        [515, -245],
        // Downhill Power Straight
        [375, -145],
        [255, -55],
        // T4 Valley Braking Right -> Fast downhill double-left
        [335, 35],
        [435, 110],
        [375, 225],
        [240, 265],
        // Rindt fast right & final sweeping right onto Pit Straight
        [95, 240],
        [15, 155],
      ],
      58
    ),
    elevationProfile: [
      { u: 0.0, y: 8 },
      { u: 0.14, y: 18 },
      { u: 0.34, y: 42 }, // summit hairpin at 42 m!
      { u: 0.56, y: 14 }, // fast downhill plunge
      { u: 0.78, y: 4 }, // valley floor
      { u: 1.0, y: 8 },
    ],
    widthProfile: [
      { u: 0.0, width: 15.5 },
      { u: 0.34, width: 15 },
      { u: 0.7, width: 15.5 },
      { u: 1.0, width: 15.5 },
    ],
    bankOverrides: [{ startU: 0.72, endU: 0.82, bankDeg: 6 }],
    sectionTags: [
      { startU: 0.0, endU: 0.08, tag: 'boost' },
      { startU: 0.16, endU: 0.28, tag: 'boost' },
      { startU: 0.32, endU: 0.38, tag: 'gravel', side: -1 },
      { startU: 0.58, endU: 0.65, tag: 'gravel', side: 1 },
      { startU: 0.76, endU: 0.85, tag: 'gravel', side: -1 },
    ],
    corners: [
      { number: 1, name: 'Hillside Right', u: 0.13, type: '90-Degree', targetSpeedKmh: 120 },
      { number: 2, name: 'Summit Hairpin', u: 0.34, type: 'Hairpin', targetSpeedKmh: 82 },
      { number: 3, name: 'Valley Brake', u: 0.57, type: 'Hairpin', targetSpeedKmh: 105 },
      { number: 4, name: 'Meadow Double-Left', u: 0.73, type: 'Sweeper', targetSpeedKmh: 200 },
      { number: 5, name: 'Rindt Sweep', u: 0.86, type: 'Sweeper', targetSpeedKmh: 215 },
    ],
    sectorSplitsU: [0.34, 0.67],
    pitSide: 1,
    grandstands: [
      { u: 0.97, side: -1, lengthMeters: 145 },
      { u: 0.13, side: -1, lengthMeters: 110 },
      { u: 0.34, side: -1, lengthMeters: 100 },
    ],
    medalsMs: { author: 49500, gold: 54500, silver: 61500, bronze: 70500 },
  },

  // 11. Switchback Stadium (COTA-style) — ~4.2 km, steep uphill T1 hairpin, long esses, stadium hairpin
  {
    id: 'switchback-stadium',
    name: 'Switchback Stadium',
    subtitle: 'Austin Crest & Esses · Steep uphill Turn 1 hairpin, flowing esses & 1 km back straight',
    biome: 'desert',
    timeOfDay: 'golden_hour',
    difficulty: 'Hard',
    isStreet: false,
    isCoastal: false,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 15,
    runoffWidthMeters: 8.0,
    maxAutoBankDeg: 5,
    controlPointsXZ: subdivideLoopXZ(
      [
        // Steep Uphill Pit Straight
        [0, 0],
        [0, -255],
        // T1 Steep Blind Uphill Left Hairpin
        [-55, -345],
        [-135, -310],
        // Long Flowing High-Speed Esses descending the hill
        [-175, -195],
        [-260, -155],
        [-275, -45],
        [-365, 10],
        [-385, 130],
        [-475, 195],
        // Far Hairpin onto 1.0 km Back Straight
        [-545, 315],
        [-455, 405],
        // Massive Back Straight heading East-North
        [-210, 415],
        [95, 410],
        [385, 395],
        // Stadium Hairpin & Multi-Apex Carousel
        [465, 315],
        [385, 225],
        [425, 115],
        [345, 20],
        [245, 65],
        [195, 180],
        [95, 195],
        [15, 125],
      ],
      68
    ),
    elevationProfile: [
      { u: 0.0, y: 6 },
      { u: 0.11, y: 32 }, // dramatic 26 m climb to blind Turn 1 (~6% grade)
      { u: 0.28, y: 12 }, // descending esses
      { u: 0.44, y: 4 }, // back straight start
      { u: 0.64, y: 10 }, // stadium rise
      { u: 0.85, y: 8 },
      { u: 1.0, y: 6 },
    ],
    widthProfile: [
      { u: 0.0, width: 16 },
      { u: 0.1, width: 17 }, // wide T1 hairpin apex
      { u: 0.25, width: 14 },
      { u: 0.55, width: 15.5 },
      { u: 0.82, width: 13.5 },
      { u: 1.0, width: 16 },
    ],
    bankOverrides: [{ startU: 0.78, endU: 0.85, bankDeg: 5 }],
    sectionTags: [
      { startU: 0.0, endU: 0.07, tag: 'boost' },
      { startU: 0.16, endU: 0.34, tag: 'kerb' },
      { startU: 0.45, endU: 0.61, tag: 'boost' },
      { startU: 0.65, endU: 0.71, tag: 'gravel', side: 1 },
    ],
    corners: [
      { number: 1, name: 'Crest Hairpin', u: 0.1, type: 'Hairpin', targetSpeedKmh: 78 },
      { number: 2, name: 'Hilltop Esses', u: 0.22, type: 'Esses', targetSpeedKmh: 195 },
      { number: 3, name: 'Mesa Hairpin', u: 0.39, type: 'Hairpin', targetSpeedKmh: 85 },
      { number: 4, name: 'Stadium Brake', u: 0.66, type: 'Hairpin', targetSpeedKmh: 88 },
      { number: 5, name: 'Tower Carousel', u: 0.79, type: 'Sweeper', targetSpeedKmh: 185 },
      { number: 6, name: 'Final Left', u: 0.93, type: '90-Degree', targetSpeedKmh: 115 },
    ],
    sectorSplitsU: [0.35, 0.67],
    pitSide: -1,
    grandstands: [
      { u: 0.98, side: 1, lengthMeters: 160 },
      { u: 0.1, side: 1, lengthMeters: 110 },
      { u: 0.66, side: -1, lengthMeters: 140 },
    ],
    medalsMs: { author: 69500, gold: 76500, silver: 85500, bronze: 97000 },
  },

  // 12. Twilight Marina (Yas-style) — ~3.5 km, dusk, hotel bridge over track, two hairpins, long straights
  {
    id: 'twilight-marina',
    name: 'Twilight Marina',
    subtitle: 'Dusk Harbour Grand Prix · Twin power straights, illuminated hotel arch & sweeping marina',
    biome: 'desert',
    timeOfDay: 'dusk',
    difficulty: 'Easy',
    isStreet: false,
    isCoastal: true,
    isBonus: false,
    hasIntendedCrossover: false,
    defaultLaps: 3,
    baseWidthMeters: 15,
    runoffWidthMeters: 6.5,
    maxAutoBankDeg: 5,
    controlPointsXZ: subdivideLoopXZ(
      [
        [0, 0],
        [0, -235],
        // T1 sweeping left into fast esses
        [-65, -335],
        [-175, -365],
        [-255, -285],
        // North Hairpin turning onto First Long Straight
        [-355, -305],
        [-395, -210],
        [-285, -145],
        // 800 m Long Straight heading South-West -> South
        [-255, 85],
        [-235, 345],
        // Tight Marina Hairpin turning back North-East on Parallel Second Straight
        [-155, 435],
        [-55, 415],
        [-35, 305],
        // Second Straight parallel to first
        [45, 195],
        [155, 165],
        // Marina Hotel Sweepers & Illuminated Arch Overpass
        [245, 225],
        [330, 160],
        [315, 45],
        [210, 5],
        [105, 85],
        [20, 95],
      ],
      64
    ),
    elevationProfile: [
      { u: 0.0, y: 1 },
      { u: 0.22, y: 5 },
      { u: 0.55, y: 1.5 },
      { u: 0.82, y: 2.5 },
      { u: 1.0, y: 1 },
    ],
    widthProfile: [
      { u: 0.0, width: 15.5 },
      { u: 0.25, width: 14 },
      { u: 0.55, width: 15.5 },
      { u: 0.82, width: 13.5 },
      { u: 1.0, width: 15.5 },
    ],
    bankOverrides: [{ startU: 0.51, endU: 0.58, bankDeg: 6 }],
    sectionTags: [
      { startU: 0.01, endU: 0.07, tag: 'boost' },
      { startU: 0.31, endU: 0.47, tag: 'boost' },
      { startU: 0.59, endU: 0.69, tag: 'boost' },
      { startU: 0.77, endU: 0.84, tag: 'tunnel' }, // Hotel canopy arch over track!
    ],
    corners: [
      { number: 1, name: 'Marina Left', u: 0.1, type: 'Sweeper', targetSpeedKmh: 175 },
      { number: 2, name: 'North Hairpin', u: 0.25, type: 'Hairpin', targetSpeedKmh: 85 },
      { number: 3, name: 'South Hairpin', u: 0.53, type: 'Hairpin', targetSpeedKmh: 92 },
      { number: 4, name: 'Pier Sweep', u: 0.71, type: 'Sweeper', targetSpeedKmh: 165 },
      { number: 5, name: 'Hotel Arch', u: 0.81, type: '90-Degree', targetSpeedKmh: 130 },
      { number: 6, name: 'Yacht Exit', u: 0.92, type: 'Sweeper', targetSpeedKmh: 160 },
    ],
    sectorSplitsU: [0.33, 0.66],
    pitSide: -1,
    grandstands: [
      { u: 0.98, side: 1, lengthMeters: 150 },
      { u: 0.25, side: 1, lengthMeters: 110 },
      { u: 0.53, side: -1, lengthMeters: 130 },
    ],
    medalsMs: { author: 58500, gold: 64500, silver: 72000, bronze: 82500 },
  },

  // 13. BONUS: Super Ring (High-Banked Oval Speedway) — ~2.8 km, 22° banked tri-oval
  {
    id: 'super-ring',
    name: 'Super Ring',
    subtitle: 'Bonus Speedway · 22° high-banked oval, flat-out drafting lines & 330 km/h slingshots',
    biome: 'nordic',
    timeOfDay: 'noon',
    difficulty: 'Easy',
    isStreet: false,
    isCoastal: false,
    isBonus: true,
    hasIntendedCrossover: false,
    defaultLaps: 4,
    baseWidthMeters: 18,
    runoffWidthMeters: 4.5,
    maxAutoBankDeg: 10,
    controlPointsXZ: subdivideLoopXZ(
      [
        [0, 0],
        [0, -280],
        [15, -455],
        // Turns 1 & 2 sweeping banked right
        [105, -625],
        [265, -700],
        [435, -625],
        [525, -455],
        // Long Backstretch
        [535, -165],
        [535, 165],
        // Turns 3 & 4 sweeping banked right
        [455, 365],
        [275, 450],
        [95, 365],
        [10, 195],
      ],
      70
    ),
    elevationProfile: [
      { u: 0.0, y: 0 },
      { u: 0.25, y: 4 },
      { u: 0.5, y: 0 },
      { u: 0.75, y: 4 },
      { u: 1.0, y: 0 },
    ],
    widthProfile: [
      { u: 0.0, width: 18 },
      { u: 0.5, width: 18 },
      { u: 1.0, width: 18 },
    ],
    bankOverrides: [
      { startU: 0.14, endU: 0.37, bankDeg: 22 },
      { startU: 0.64, endU: 0.87, bankDeg: 22 },
    ],
    sectionTags: [
      { startU: 0.01, endU: 0.12, tag: 'boost' },
      { startU: 0.43, endU: 0.58, tag: 'boost' },
    ],
    corners: [
      { number: 1, name: 'North Bowl 22°', u: 0.25, type: 'Banked', targetSpeedKmh: 310 },
      { number: 2, name: 'South Bowl 22°', u: 0.75, type: 'Banked', targetSpeedKmh: 310 },
    ],
    sectorSplitsU: [0.33, 0.67],
    pitSide: 1,
    grandstands: [
      { u: 0.96, side: -1, lengthMeters: 220 },
      { u: 0.04, side: -1, lengthMeters: 220 },
      { u: 0.5, side: 1, lengthMeters: 180 },
    ],
    medalsMs: { author: 34500, gold: 38000, silver: 43000, bronze: 49500 },
  },

  // 14. BONUS: Kart Garden — ~0.92 km, tight technical kart track
  {
    id: 'kart-garden',
    name: 'Kart Garden',
    subtitle: 'Bonus Circuit · Tight 0.92 km technical karting park with rapid switchbacks',
    biome: 'nordic',
    timeOfDay: 'morning',
    difficulty: 'Medium',
    isStreet: false,
    isCoastal: false,
    isBonus: true,
    hasIntendedCrossover: false,
    defaultLaps: 4,
    baseWidthMeters: 10,
    runoffWidthMeters: 4.0,
    maxAutoBankDeg: 3,
    controlPointsXZ: subdivideLoopXZ(
      [
        [0, 0],
        [0, -165],
        // Tight right hairpin
        [36, -210],
        [86, -195],
        [92, -135],
        // Rapid S-bends
        [145, -100],
        [185, -135],
        [225, -90],
        [215, -25],
        // Garden Hairpin & return switchbacks
        [150, 15],
        [175, 85],
        [115, 130],
        [55, 85],
        [10, 105],
        [-8, 55],
      ],
      28
    ),
    elevationProfile: [
      { u: 0.0, y: 0 },
      { u: 0.4, y: 3.5 },
      { u: 0.75, y: 1.5 },
      { u: 1.0, y: 0 },
    ],
    widthProfile: [
      { u: 0.0, width: 10.5 },
      { u: 0.5, width: 9.5 },
      { u: 1.0, width: 10.5 },
    ],
    bankOverrides: [],
    sectionTags: [
      { startU: 0.01, endU: 0.14, tag: 'boost' },
      { startU: 0.35, endU: 0.48, tag: 'chicane' },
      { startU: 0.7, endU: 0.82, tag: 'gravel', side: 1 },
    ],
    corners: [
      { number: 1, name: 'Birch Hairpin', u: 0.21, type: 'Hairpin', targetSpeedKmh: 72 },
      { number: 2, name: 'Garden Esses', u: 0.42, type: 'Esses', targetSpeedKmh: 105 },
      { number: 3, name: 'Pond Turn', u: 0.62, type: 'Hairpin', targetSpeedKmh: 78 },
      { number: 4, name: 'Paddock Switch', u: 0.83, type: 'Chicane', targetSpeedKmh: 82 },
    ],
    sectorSplitsU: [0.33, 0.67],
    pitSide: -1,
    grandstands: [
      { u: 0.96, side: 1, lengthMeters: 75 },
      { u: 0.42, side: -1, lengthMeters: 65 },
    ],
    medalsMs: { author: 24500, gold: 27500, silver: 31500, bronze: 36500 },
  },
];
