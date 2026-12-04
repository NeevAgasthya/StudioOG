/**
 * Shared Track Registry (Zero Three.js imports).
 * Derived directly from CIRCUIT_BLUEPRINTS as the single source of truth
 * for Hub, Lobby, TrackGame, and server-side protocol validation.
 */

import {
  CIRCUIT_BLUEPRINTS,
  type CircuitBlueprint,
  type TrackBiomeId,
  type TrackDifficulty,
  type TrackMedalsMs,
  type TrackTimeOfDay,
} from './circuitBlueprints.ts';

export type {
  TrackBiomeId,
  TrackDifficulty,
  TrackMedalsMs,
  TrackTimeOfDay,
};

export interface TrackRegistryEntry {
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
  readonly lengthMeters: number;
  readonly cornerCount: number;
  readonly elevationGainMeters: number;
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

function computeClosedPolylineLength(
  pts: readonly (readonly [number, number])[]
): number {
  let len = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % n];
    len += Math.hypot(x1 - x0, z1 - z0);
  }
  return Math.round(len);
}

function computeElevationRange(bp: CircuitBlueprint): number {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const kf of bp.elevationProfile) {
    if (kf.y < minY) minY = kf.y;
    if (kf.y > maxY) maxY = kf.y;
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return 0;
  return Math.round(maxY - minY);
}

/**
 * Evaluates a smooth closed centripetal Catmull-Rom curve in 2D XZ so minimaps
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
      biome: bp.biome,
      timeOfDay: bp.timeOfDay,
      difficulty: bp.difficulty,
      isStreet: bp.isStreet,
      isCoastal: bp.isCoastal,
      isBonus: bp.isBonus,
      hasIntendedCrossover: bp.hasIntendedCrossover,
      defaultLaps: bp.defaultLaps,
      lengthMeters: computeClosedPolylineLength(bp.controlPointsXZ),
      cornerCount: bp.corners.length,
      elevationGainMeters: computeElevationRange(bp),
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
