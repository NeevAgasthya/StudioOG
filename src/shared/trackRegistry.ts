/**
 * Shared Track Registry (Zero Three.js imports).
 * Derived directly from CIRCUIT_BLUEPRINTS as the single source of truth
 * for Hub, Lobby, TrackGame, and server-side protocol validation.
 */

import {
  CIRCUIT_BLUEPRINTS,
  type CircuitBlueprint,
  type CircuitCalendarBiome,
  type TrackBiomeId,
  type TrackDifficulty,
  type TrackMedalsMs,
  type TrackTimeOfDay,
} from './circuitBlueprints.ts';

export type {
  CircuitCalendarBiome,
  TrackBiomeId,
  TrackDifficulty,
  TrackMedalsMs,
  TrackTimeOfDay,
};

export interface TrackRegistryEntry {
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
  readonly lengthMeters: number;
  readonly cornerCount: number;
  readonly elevationGainMeters: number;
  readonly sectors: readonly [number, number, number];
  readonly medalsMs: TrackMedalsMs;
  /**
   * Normalized 2D plan-view points ([x, y] in 0..100 SVG space) for instant minimap rendering.
   */
  readonly minimapOutline: readonly (readonly [number, number])[];
  /**
   * Normalized start/finish position in 0..100 SVG space (index 0 of minimapOutline).
   */
  readonly minimapStart: readonly [number, number];
}

function computeClosedPolylineLength(bp: CircuitBlueprint): number {
  const pts = bp.controlPoints3D;
  let len = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return Math.round(len);
}

function computeElevationRange(bp: CircuitBlueprint): number {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const cp of bp.controlPoints3D) {
    if (cp.y < minY) minY = cp.y;
    if (cp.y > maxY) maxY = cp.y;
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return 0;
  return Math.round(maxY - minY);
}

/**
 * Evaluates a smooth closed Catmull-Rom curve in 2D XZ so minimaps
 * match the exact 3D compiled spline without importing Three.js.
 */
function sampleClosedCatmullRom2D(
  pts: readonly (readonly [number, number])[],
  sampleCount: number
): [number, number][] {
  const n = pts.length;
  if (n < 3) return pts.map(([x, z]) => [x, z]);
  const out: [number, number][] = [];
  for (let s = 0; s < sampleCount; s++) {
    const scaled = (s / sampleCount) * n;
    const i1 = Math.floor(scaled) % n;
    const t = scaled - Math.floor(scaled);
    const p0 = pts[(i1 - 1 + n) % n];
    const p1 = pts[i1];
    const p2 = pts[(i1 + 1) % n];
    const p3 = pts[(i1 + 2) % n];

    const t2 = t * t;
    const t3 = t2 * t;
    const x =
      0.5 *
      (2 * p1[0] +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
    const z =
      0.5 *
      (2 * p1[1] +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
    out.push([x, z]);
  }
  return out;
}

function normalizeToMinimap(
  pts: readonly (readonly [number, number])[]
): readonly (readonly [number, number])[] {
  const dense = sampleClosedCatmullRom2D(pts, 72);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of dense) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(1, maxX - minX, maxY - minY);
  const pad = 10;
  const scale = (100 - pad * 2) / span;
  const offsetX = (100 - (maxX - minX) * scale) * 0.5;
  const offsetY = (100 - (maxY - minY) * scale) * 0.5;
  return dense.map(([x, y]) => [
    Math.round(((x - minX) * scale + offsetX) * 10) / 10,
    Math.round(((y - minY) * scale + offsetY) * 10) / 10,
  ]);
}

export const TRACK_REGISTRY: readonly TrackRegistryEntry[] =
  CIRCUIT_BLUEPRINTS.map((bp) => {
    const outline = normalizeToMinimap(bp.controlPointsXZ);
    return {
      id: bp.id,
      name: bp.name,
      subtitle: bp.subtitle,
      calendarBiome: bp.calendarBiome,
      biome: bp.biome,
      timeOfDay: bp.timeOfDay,
      difficulty: bp.difficulty,
      direction: bp.direction,
      isStreet: bp.isStreet,
      isCoastal: bp.isCoastal,
      isBonus: bp.isBonus,
      hasIntendedCrossover: bp.hasIntendedCrossover,
      defaultLaps: bp.defaultLaps,
      lengthMeters: computeClosedPolylineLength(bp),
      cornerCount: bp.corners.length,
      elevationGainMeters: computeElevationRange(bp),
      sectors: bp.sectors,
      medalsMs: bp.medalsMs,
      minimapOutline: outline,
      minimapStart: outline[0] ?? [50, 50],
    };
  });

export const DEFAULT_TRACK_ID = TRACK_REGISTRY[0].id;

const VALID_TRACK_IDS = new Set<string>(TRACK_REGISTRY.map((t) => t.id));

export function isValidTrackId(trackId: string): boolean {
  return VALID_TRACK_IDS.has(trackId);
}

export function getTrackRegistryEntry(trackId: string): TrackRegistryEntry {
  return TRACK_REGISTRY.find((t) => t.id === trackId) ?? TRACK_REGISTRY[0];
}

export type TrackBiomeFilterGroup =
  | 'all'
  | 'alpine'
  | 'desert_coastal'
  | 'nordic'
  | 'twilight';

export const TRACK_BIOME_FILTER_TABS: readonly {
  readonly id: TrackBiomeFilterGroup;
  readonly label: string;
}[] = [
  { id: 'all', label: 'All (12)' },
  { id: 'alpine', label: 'Alpine' },
  { id: 'desert_coastal', label: 'Desert / Coastal' },
  { id: 'nordic', label: 'Nordic' },
  { id: 'twilight', label: 'Twilight' },
];

export function getTrackBiomeGroup(
  biome: TrackRegistryEntry['biome']
): Exclude<TrackBiomeFilterGroup, 'all'> {
  switch (biome) {
    case 'alpine':
    case 'forest':
      return 'alpine';
    case 'desert':
    case 'coastal':
      return 'desert_coastal';
    case 'nordic':
      return 'nordic';
    case 'twilight':
    case 'urban':
      return 'twilight';
  }
}

export function filterTracksByBiomeGroup(
  tracks: readonly TrackRegistryEntry[],
  group: TrackBiomeFilterGroup
): readonly TrackRegistryEntry[] {
  if (group === 'all') return tracks;
  return tracks.filter((t) => getTrackBiomeGroup(t.biome) === group);
}

export function getNextCircuitId(currentTrackId: string): string {
  const idx = TRACK_REGISTRY.findIndex((t) => t.id === currentTrackId);
  if (idx === -1) return TRACK_REGISTRY[0].id;
  return TRACK_REGISTRY[(idx + 1) % TRACK_REGISTRY.length].id;
}

export function getMedalForTime(
  ms: number | null,
  medals: { author: number; gold: number; silver: number; bronze: number }
): {
  tier: 'author' | 'gold' | 'silver' | 'bronze';
  label: string;
  color: string;
} | null {
  if (ms === null) return null;
  if (ms <= medals.author) {
    return { tier: 'author', label: 'Author', color: '#30D158' };
  }
  if (ms <= medals.gold) {
    return { tier: 'gold', label: 'Gold', color: '#D4A017' };
  }
  if (ms <= medals.silver) {
    return { tier: 'silver', label: 'Silver', color: '#8E8E93' };
  }
  if (ms <= medals.bronze) {
    return { tier: 'bronze', label: 'Bronze', color: '#B87333' };
  }
  return null;
}

