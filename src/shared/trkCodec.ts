import * as pako from 'pako';
import { z } from 'zod';
import type {
  CircuitBlueprint,
  CircuitCalendarBiome,
  CircuitControlPoint3D,
  SectionTagSpan,
  TrackBiomeId,
  TrackTimeOfDay,
} from './circuitBlueprints.ts';

export const TRK1_PREFIX = 'TRK1-';
export const TRK1_MAX_SHARE_CODE_BYTES = 16_384; // 16 KB strict cap
export const TRK1_GRID_XZ_M = 16; // 16m x 16m horizontal grid cell
export const TRK1_GRID_Y_M = 4; // 4m vertical elevation step

export const TrackPieceKindSchema = z.enum([
  'start_grid',
  'finish_gate',
  'checkpoint_gate',
  'straight_short',
  'straight_long',
  'chicane_s',
  'curve_1x1',
  'curve_2x2',
  'curve_3x3',
  'banked_curve_2x2',
  'hairpin_180',
  'ramp_up_gentle',
  'ramp_down_gentle',
  'ramp_up_steep',
  'ramp_down_steep',
  'loop_360_offset',
  'boost_pad',
  'dirt_straight',
  'ice_curve_2x2',
  'viaduct_pillar',
]);

export type TrackPieceKind = z.infer<typeof TrackPieceKindSchema>;

export type PieceSurfaceKind = 'asphalt' | 'dirt' | 'ice' | 'boost' | 'structure';

/**
 * Heading in quarter-turns around +Y:
 * 0 = +X (East), 1 = +Z (South), 2 = -X (West), 3 = -Z (North)
 */
export type QuarterTurnHeading = 0 | 1 | 2 | 3;

export interface TrackPieceCatalogEntry {
  readonly kind: TrackPieceKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly category: 'gates' | 'straights' | 'curves' | 'elevation' | 'special';
  readonly surface: PieceSurfaceKind;
  readonly isStructuralOnly: boolean;
  /** Local exit port offset in grid cells relative to entry cell (0,0,0) facing +X (heading 0) */
  readonly localExitDx: number;
  readonly localExitDy: number;
  readonly localExitDz: number;
  /** Change in heading quarter-turns (0 = straight, 1 = 90° right/+Z, 3 = 90° left/-Z, 2 = 180° U-turn) */
  readonly deltaHeading: QuarterTurnHeading;
  readonly defaultWidthM: number;
  readonly bankDeg: number;
  /** Local spline control points in meters relative to entry port origin (0,0,0) facing +X */
  readonly localSplinePoints: readonly (readonly [number, number, number])[];
}

export const TRK1_PIECE_CATALOG: Readonly<
  Record<TrackPieceKind, TrackPieceCatalogEntry>
> = {
  start_grid: {
    kind: 'start_grid',
    label: 'Start Grid & 5-Light Gantry',
    shortLabel: 'Start Grid',
    category: 'gates',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 1,
    localExitDy: 0,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.5,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [8, 0, 0],
      [16, 0, 0],
    ],
  },
  finish_gate: {
    kind: 'finish_gate',
    label: 'Checkered Finish Gate',
    shortLabel: 'Finish Gate',
    category: 'gates',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 1,
    localExitDy: 0,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.5,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [8, 0, 0],
      [16, 0, 0],
    ],
  },
  checkpoint_gate: {
    kind: 'checkpoint_gate',
    label: 'FIA Timing Checkpoint Gate',
    shortLabel: 'Checkpoint',
    category: 'gates',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 1,
    localExitDy: 0,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [8, 0, 0],
      [16, 0, 0],
    ],
  },
  straight_short: {
    kind: 'straight_short',
    label: '1×1 Straight (16 m)',
    shortLabel: 'Straight 16m',
    category: 'straights',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 1,
    localExitDy: 0,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [8, 0, 0],
      [16, 0, 0],
    ],
  },
  straight_long: {
    kind: 'straight_long',
    label: '1×2 Long Straight (32 m)',
    shortLabel: 'Straight 32m',
    category: 'straights',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: 0,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [16, 0, 0],
      [32, 0, 0],
    ],
  },
  chicane_s: {
    kind: 'chicane_s',
    label: '2×2 S-Bend Chicane',
    shortLabel: 'Chicane S',
    category: 'straights',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: 0,
    localExitDz: 1,
    deltaHeading: 0,
    defaultWidthM: 11.5,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [10, 0, 2],
      [22, 0, 14],
      [32, 0, 16],
    ],
  },
  curve_1x1: {
    kind: 'curve_1x1',
    label: '1×1 Tight 90° Corner (R=16 m)',
    shortLabel: 'Curve 1×1',
    category: 'curves',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 1,
    localExitDy: 0,
    localExitDz: 1,
    deltaHeading: 1,
    defaultWidthM: 11.5,
    bankDeg: 2,
    localSplinePoints: [
      [0, 0, 0],
      [11.3, 0, 4.7],
      [16, 0, 16],
    ],
  },
  curve_2x2: {
    kind: 'curve_2x2',
    label: '2×2 Medium 90° Corner (R=32 m)',
    shortLabel: 'Curve 2×2',
    category: 'curves',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: 0,
    localExitDz: 2,
    deltaHeading: 1,
    defaultWidthM: 12.0,
    bankDeg: 4,
    localSplinePoints: [
      [0, 0, 0],
      [14, 0, 3],
      [26, 0, 14],
      [32, 0, 32],
    ],
  },
  curve_3x3: {
    kind: 'curve_3x3',
    label: '3×3 High-Speed Sweeper (R=48 m)',
    shortLabel: 'Sweeper 3×3',
    category: 'curves',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 3,
    localExitDy: 0,
    localExitDz: 3,
    deltaHeading: 1,
    defaultWidthM: 12.5,
    bankDeg: 6,
    localSplinePoints: [
      [0, 0, 0],
      [20, 0, 4],
      [39, 0, 20],
      [48, 0, 48],
    ],
  },
  banked_curve_2x2: {
    kind: 'banked_curve_2x2',
    label: '2×2 Banked Bowl Turn (14°)',
    shortLabel: 'Banked 2×2',
    category: 'curves',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: 0,
    localExitDz: 2,
    deltaHeading: 1,
    defaultWidthM: 13.0,
    bankDeg: 14,
    localSplinePoints: [
      [0, 0, 0],
      [14, 0, 3],
      [26, 0, 14],
      [32, 0, 32],
    ],
  },
  hairpin_180: {
    kind: 'hairpin_180',
    label: '2×2 180° Hairpin Return',
    shortLabel: 'Hairpin 180°',
    category: 'curves',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 0,
    localExitDy: 0,
    localExitDz: 2,
    deltaHeading: 2,
    defaultWidthM: 11.5,
    bankDeg: 3,
    localSplinePoints: [
      [0, 0, 0],
      [20, 0, 4],
      [24, 0, 16],
      [20, 0, 28],
      [0, 0, 32],
    ],
  },
  ramp_up_gentle: {
    kind: 'ramp_up_gentle',
    label: '1×2 Hermite Ramp Up (+4 m)',
    shortLabel: 'Ramp +4m',
    category: 'elevation',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: 1,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [10, 1.0, 0],
      [22, 3.0, 0],
      [32, 4.0, 0],
    ],
  },
  ramp_down_gentle: {
    kind: 'ramp_down_gentle',
    label: '1×2 Hermite Ramp Down (-4 m)',
    shortLabel: 'Ramp -4m',
    category: 'elevation',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: -1,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [10, -1.0, 0],
      [22, -3.0, 0],
      [32, -4.0, 0],
    ],
  },
  ramp_up_steep: {
    kind: 'ramp_up_steep',
    label: '1×2 Steep Hermite Climb (+8 m)',
    shortLabel: 'Climb +8m',
    category: 'elevation',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: 2,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [10, 2.0, 0],
      [22, 6.0, 0],
      [32, 8.0, 0],
    ],
  },
  ramp_down_steep: {
    kind: 'ramp_down_steep',
    label: '1×2 Steep Hermite Drop (-8 m)',
    shortLabel: 'Drop -8m',
    category: 'elevation',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: -2,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [10, -2.0, 0],
      [22, -6.0, 0],
      [32, -8.0, 0],
    ],
  },
  loop_360_offset: {
    kind: 'loop_360_offset',
    label: '2×4 360° Lateral-Offset Helical Loop',
    shortLabel: '360° Loop',
    category: 'special',
    surface: 'asphalt',
    isStructuralOnly: false,
    localExitDx: 3,
    localExitDy: 0,
    localExitDz: 1,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 8,
    localSplinePoints: [
      [0, 0, 0],
      [16, 4.5, 2],
      [26, 9.0, 8],
      [22, 4.5, 14],
      [48, 0, 16],
    ],
  },
  boost_pad: {
    kind: 'boost_pad',
    label: '1×1 DRS Aero Boost Pad',
    shortLabel: 'Boost Pad',
    category: 'special',
    surface: 'boost',
    isStructuralOnly: false,
    localExitDx: 1,
    localExitDy: 0,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.5,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [8, 0, 0],
      [16, 0, 0],
    ],
  },
  dirt_straight: {
    kind: 'dirt_straight',
    label: '1×1 Rally Dirt Sector',
    shortLabel: 'Dirt 16m',
    category: 'special',
    surface: 'dirt',
    isStructuralOnly: false,
    localExitDx: 1,
    localExitDy: 0,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 12.0,
    bankDeg: 0,
    localSplinePoints: [
      [0, 0, 0],
      [8, 0, 0],
      [16, 0, 0],
    ],
  },
  ice_curve_2x2: {
    kind: 'ice_curve_2x2',
    label: '2×2 Nordic Ice Curve',
    shortLabel: 'Ice Curve',
    category: 'special',
    surface: 'ice',
    isStructuralOnly: false,
    localExitDx: 2,
    localExitDy: 0,
    localExitDz: 2,
    deltaHeading: 1,
    defaultWidthM: 12.5,
    bankDeg: 5,
    localSplinePoints: [
      [0, 0, 0],
      [14, 0, 3],
      [26, 0, 14],
      [32, 0, 32],
    ],
  },
  viaduct_pillar: {
    kind: 'viaduct_pillar',
    label: 'Structural Viaduct Support Pillar',
    shortLabel: 'Viaduct Pillar',
    category: 'elevation',
    surface: 'structure',
    isStructuralOnly: true,
    localExitDx: 0,
    localExitDy: 0,
    localExitDz: 0,
    deltaHeading: 0,
    defaultWidthM: 4.0,
    bankDeg: 0,
    localSplinePoints: [[0, 0, 0]],
  },
};

export const ALL_TRK1_PIECE_KINDS: readonly TrackPieceKind[] = Object.keys(
  TRK1_PIECE_CATALOG
) as TrackPieceKind[];

export const Trk1PlacedPieceSchema = z
  .object({
    id: z.string().min(1).max(32),
    kind: TrackPieceKindSchema,
    gridX: z.number().int().min(-128).max(128),
    gridY: z.number().int().min(-16).max(32),
    gridZ: z.number().int().min(-128).max(128),
    rotation: z.union([
      z.literal(0),
      z.literal(1),
      z.literal(2),
      z.literal(3),
    ]),
  })
  .strict();

export type Trk1PlacedPiece = z.infer<typeof Trk1PlacedPieceSchema>;

export const Trk1BiomeSchema = z.enum([
  'ALPINE_STUDIO',
  'COASTAL_DESERT',
  'NORDIC_TIMBER',
  'TWILIGHT_HARBOR',
]);

export const Trk1BlueprintSchema = z
  .object({
    version: z.literal(1),
    title: z.string().min(1).max(40),
    author: z.string().min(1).max(28),
    biome: Trk1BiomeSchema,
    laps: z.number().int().min(1).max(10),
    authorVerifiedTimeMs: z.number().int().positive().nullable().optional(),
    pieces: z.array(Trk1PlacedPieceSchema).min(1).max(256),
  })
  .strict();

export type Trk1Blueprint = z.infer<typeof Trk1BlueprintSchema>;

export interface GridPortDescriptor {
  readonly gridX: number;
  readonly gridY: number;
  readonly gridZ: number;
  readonly heading: QuarterTurnHeading;
}

/**
 * Rotates a 2D integer offset (dx, dz) by `rotation` quarter-turns around +Y:
 * - rot 0 (+X): (dx, dz)
 * - rot 1 (+Z): (-dz, dx)
 * - rot 2 (-X): (-dx, -dz)
 * - rot 3 (-Z): (dz, -dx)
 */
export function rotateGridOffset(
  dx: number,
  dz: number,
  rotation: QuarterTurnHeading
): { readonly rx: number; readonly rz: number } {
  switch (rotation) {
    case 0:
      return { rx: dx, rz: dz };
    case 1:
      return { rx: -dz, rz: dx };
    case 2:
      return { rx: -dx, rz: -dz };
    case 3:
      return { rx: dz, rz: -dx };
  }
}

export function computePieceWorldPorts(piece: Trk1PlacedPiece): {
  readonly entryPort: GridPortDescriptor;
  readonly exitPort: GridPortDescriptor;
} {
  const meta = TRK1_PIECE_CATALOG[piece.kind];
  const entryPort: GridPortDescriptor = {
    gridX: piece.gridX,
    gridY: piece.gridY,
    gridZ: piece.gridZ,
    heading: piece.rotation,
  };
  const { rx, rz } = rotateGridOffset(
    meta.localExitDx,
    meta.localExitDz,
    piece.rotation
  );
  const exitHeading = ((piece.rotation + meta.deltaHeading) %
    4) as QuarterTurnHeading;
  const exitPort: GridPortDescriptor = {
    gridX: piece.gridX + rx,
    gridY: piece.gridY + meta.localExitDy,
    gridZ: piece.gridZ + rz,
    heading: exitHeading,
  };
  return { entryPort, exitPort };
}

/**
 * Given the last road piece in a blueprint, returns the exact snapped placement
 * for a new piece of `nextKind` so its entry port mates seamlessly with the previous exit port.
 */
export function snapNextPieceToPort(
  lastPiece: Trk1PlacedPiece | null,
  nextKind: TrackPieceKind,
  nextId: string
): Trk1PlacedPiece {
  if (!lastPiece) {
    return {
      id: nextId,
      kind: nextKind,
      gridX: 0,
      gridY: 0,
      gridZ: 0,
      rotation: 0,
    };
  }
  const { exitPort } = computePieceWorldPorts(lastPiece);
  return {
    id: nextId,
    kind: nextKind,
    gridX: exitPort.gridX,
    gridY: exitPort.gridY,
    gridZ: exitPort.gridZ,
    rotation: exitPort.heading,
  };
}

export interface TrackDoctorIssue {
  readonly code:
    | 'missing_start'
    | 'multiple_starts'
    | 'missing_checkpoint'
    | 'missing_finish_or_loop'
    | 'disconnected_port'
    | 'grid_collision';
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly pieceId?: string;
}

export interface TrackDoctorReport {
  readonly valid: boolean;
  readonly isClosedLoop: boolean;
  readonly pieceCount: number;
  readonly roadPieceCount: number;
  readonly startCount: number;
  readonly checkpointCount: number;
  readonly finishCount: number;
  readonly connectedPortCount: number;
  readonly openPortCount: number;
  readonly errors: readonly TrackDoctorIssue[];
  readonly warnings: readonly TrackDoctorIssue[];
}

/**
 * Track Doctor — diagnoses disconnected ports, missing start/checkpoint/finish gates,
 * and overlapping grid cell collisions in real time.
 */
export function diagnoseTrackBlueprint(
  blueprint: Trk1Blueprint
): TrackDoctorReport {
  const errors: TrackDoctorIssue[] = [];
  const warnings: TrackDoctorIssue[] = [];

  const roadPieces = blueprint.pieces.filter(
    (p) => !TRK1_PIECE_CATALOG[p.kind].isStructuralOnly
  );
  const startPieces = roadPieces.filter((p) => p.kind === 'start_grid');
  const checkpointPieces = roadPieces.filter(
    (p) => p.kind === 'checkpoint_gate'
  );
  const finishPieces = roadPieces.filter((p) => p.kind === 'finish_gate');

  if (startPieces.length === 0) {
    errors.push({
      code: 'missing_start',
      severity: 'error',
      message: 'Circuit requires a Start Grid & Gantry piece.',
    });
  } else if (startPieces.length > 1) {
    errors.push({
      code: 'multiple_starts',
      severity: 'error',
      message: `Found ${startPieces.length} Start Grid pieces (only 1 allowed).`,
      pieceId: startPieces[1]?.id,
    });
  }

  if (checkpointPieces.length === 0) {
    errors.push({
      code: 'missing_checkpoint',
      severity: 'error',
      message: 'Place at least 1 Timing Checkpoint Gate along the circuit.',
    });
  }

  // Check sequential port connections across ordered road pieces
  let connectedPortCount = 0;
  let openPortCount = 0;

  for (let i = 0; i < roadPieces.length - 1; i++) {
    const curr = roadPieces[i];
    const next = roadPieces[i + 1];
    const currPorts = computePieceWorldPorts(curr);
    const nextPorts = computePieceWorldPorts(next);

    const matches =
      currPorts.exitPort.gridX === nextPorts.entryPort.gridX &&
      currPorts.exitPort.gridY === nextPorts.entryPort.gridY &&
      currPorts.exitPort.gridZ === nextPorts.entryPort.gridZ &&
      currPorts.exitPort.heading === nextPorts.entryPort.heading;

    if (matches) {
      connectedPortCount += 1;
    } else {
      openPortCount += 1;
      errors.push({
        code: 'disconnected_port',
        severity: 'error',
        message: `Disconnected port between #${i + 1} (${TRK1_PIECE_CATALOG[curr.kind].shortLabel}) and #${i + 2} (${TRK1_PIECE_CATALOG[next.kind].shortLabel}).`,
        pieceId: next.id,
      });
    }
  }

  let isClosedLoop = false;
  if (roadPieces.length >= 4) {
    const firstPorts = computePieceWorldPorts(roadPieces[0]);
    const lastPorts = computePieceWorldPorts(roadPieces[roadPieces.length - 1]);
    isClosedLoop =
      lastPorts.exitPort.gridX === firstPorts.entryPort.gridX &&
      lastPorts.exitPort.gridY === firstPorts.entryPort.gridY &&
      lastPorts.exitPort.gridZ === firstPorts.entryPort.gridZ &&
      lastPorts.exitPort.heading === firstPorts.entryPort.heading;
    if (isClosedLoop) {
      connectedPortCount += 1;
    }
  }

  if (!isClosedLoop && finishPieces.length === 0) {
    openPortCount += 1;
    errors.push({
      code: 'missing_finish_or_loop',
      severity: 'error',
      message:
        'Circuit must either close back onto the Start Grid port or end with a Checkered Finish Gate.',
    });
  }

  // Check overlapping road entry cells at identical (gridX, gridY, gridZ)
  const occupiedCells = new Map<string, string>();
  for (const p of roadPieces) {
    const key = `${p.gridX},${p.gridY},${p.gridZ}`;
    const existingId = occupiedCells.get(key);
    if (existingId) {
      warnings.push({
        code: 'grid_collision',
        severity: 'warning',
        message: `Cell (${p.gridX}, ${p.gridY}, ${p.gridZ}) has overlapping pieces (${existingId} & ${p.id}).`,
        pieceId: p.id,
      });
    } else {
      occupiedCells.set(key, p.id);
    }
  }

  return {
    valid: errors.length === 0 && roadPieces.length >= 4,
    isClosedLoop,
    pieceCount: blueprint.pieces.length,
    roadPieceCount: roadPieces.length,
    startCount: startPieces.length,
    checkpointCount: checkpointPieces.length,
    finishCount: finishPieces.length,
    connectedPortCount,
    openPortCount,
    errors,
    warnings,
  };
}

/**
 * IEEE 802.3 CRC32 lookup table & checksum calculator.
 */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function uint8ToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUint8(b64url: string): Uint8Array | null {
  if (!/^[A-Za-z0-9\-_]+$/.test(b64url)) {
    return null;
  }
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) {
    b64 += '=';
  }
  try {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  } catch {
    return null;
  }
}

export type Trk1DecodeOutcome =
  | {
      readonly ok: true;
      readonly blueprint: Trk1Blueprint;
      readonly crc32: number;
      readonly compressedBytes: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

/**
 * Encodes a validated `Trk1Blueprint` into a compact `TRK1-` Gzip + Base64url + CRC32 share code (<= 16 KB).
 */
export function encodeTrk1ShareCode(blueprint: Trk1Blueprint): string {
  const parsed = Trk1BlueprintSchema.parse(blueprint);
  const jsonStr = JSON.stringify(parsed);
  const gzBytes = pako.gzip(jsonStr, { level: 9 });
  const crc = computeCrc32(gzBytes);

  // Prepend 4-byte big-endian CRC32 before gzipped payload
  const packet = new Uint8Array(4 + gzBytes.length);
  const view = new DataView(packet.buffer);
  view.setUint32(0, crc, false);
  packet.set(gzBytes, 4);

  const code = `${TRK1_PREFIX}${uint8ToBase64Url(packet)}`;
  if (code.length > TRK1_MAX_SHARE_CODE_BYTES) {
    throw new Error(
      `TRK1 share code length (${code.length} B) exceeds 16 KB limit.`
    );
  }
  return code;
}

/**
 * Decodes and strictly validates a `TRK1-` share code (verifies prefix, 16 KB cap, CRC32 checksum, gunzip, and Zod schema).
 */
export function decodeTrk1ShareCode(rawCode: string): Trk1DecodeOutcome {
  const trimmed = rawCode.trim();
  if (!trimmed.startsWith(TRK1_PREFIX)) {
    return {
      ok: false,
      error: `Share code must start with "${TRK1_PREFIX}".`,
    };
  }
  if (trimmed.length > TRK1_MAX_SHARE_CODE_BYTES) {
    return {
      ok: false,
      error: `Share code exceeds maximum allowed size of ${TRK1_MAX_SHARE_CODE_BYTES} bytes.`,
    };
  }

  const body = trimmed.slice(TRK1_PREFIX.length);
  if (body.length < 8) {
    return {
      ok: false,
      error: 'Share code payload is truncated.',
    };
  }

  const packet = base64UrlToUint8(body);
  if (!packet || packet.byteLength < 6) {
    return {
      ok: false,
      error: 'Invalid Base64url encoding in TRK1 share code.',
    };
  }

  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const expectedCrc = view.getUint32(0, false);
  const gzBytes = packet.subarray(4);
  const actualCrc = computeCrc32(gzBytes);

  if (actualCrc !== expectedCrc) {
    return {
      ok: false,
      error: `CRC32 checksum mismatch (expected 0x${expectedCrc.toString(16)}, got 0x${actualCrc.toString(16)}).`,
    };
  }

  let jsonText: string;
  try {
    const decompressed = pako.ungzip(gzBytes);
    if (decompressed.byteLength > 131_072) {
      return {
        ok: false,
        error: 'Decompressed TRK1 payload exceeds 128 KB safety ceiling.',
      };
    }
    jsonText = new TextDecoder().decode(decompressed);
  } catch {
    return {
      ok: false,
      error: 'Corrupted Gzip stream in TRK1 share code.',
    };
  }

  let rawObj: unknown;
  try {
    rawObj = JSON.parse(jsonText);
  } catch {
    return {
      ok: false,
      error: 'Malformed JSON inside TRK1 share code.',
    };
  }

  const zodRes = Trk1BlueprintSchema.safeParse(rawObj);
  if (!zodRes.success) {
    return {
      ok: false,
      error:
        zodRes.error.issues[0]?.message ?? 'Invalid TRK1 blueprint schema.',
    };
  }

  return {
    ok: true,
    blueprint: zodRes.data,
    crc32: actualCrc,
    compressedBytes: packet.byteLength,
  };
}

const BIOME_MAPPING: Readonly<
  Record<
    z.infer<typeof Trk1BiomeSchema>,
    {
      readonly calendarBiome: CircuitCalendarBiome;
      readonly biome: TrackBiomeId;
      readonly timeOfDay: TrackTimeOfDay;
    }
  >
> = {
  ALPINE_STUDIO: {
    calendarBiome: 'ALPINE_STUDIO',
    biome: 'alpine',
    timeOfDay: 'morning',
  },
  COASTAL_DESERT: {
    calendarBiome: 'DESERT_PAVILION',
    biome: 'desert',
    timeOfDay: 'golden_hour',
  },
  NORDIC_TIMBER: {
    calendarBiome: 'NORDIC_GLACIER',
    biome: 'nordic',
    timeOfDay: 'overcast',
  },
  TWILIGHT_HARBOR: {
    calendarBiome: 'TWILIGHT_ARCHITECTURE',
    biome: 'twilight',
    timeOfDay: 'dusk',
  },
};

/**
 * Compiles any modular `Trk1Blueprint` into a full `CircuitBlueprint` (`OfficialTrackSpec`)
 * compatible with `compileTrackCircuit()`, `buildTrackWorld()`, `RaycastVehicleEngine`, and multiplayer rooms.
 */
export function compileTrk1ToTrackSpec(
  blueprint: Trk1Blueprint,
  customId = 'custom_trk1'
): CircuitBlueprint {
  const roadPieces = blueprint.pieces.filter(
    (p) => !TRK1_PIECE_CATALOG[p.kind].isStructuralOnly
  );
  const controlPoints3D: CircuitControlPoint3D[] = [];
  const sectionTags: SectionTagSpan[] = [];

  for (let pIdx = 0; pIdx < roadPieces.length; pIdx++) {
    const piece = roadPieces[pIdx];
    const meta = TRK1_PIECE_CATALOG[piece.kind];
    const baseWx = piece.gridX * TRK1_GRID_XZ_M;
    const baseWy = piece.gridY * TRK1_GRID_Y_M;
    const baseWz = piece.gridZ * TRK1_GRID_XZ_M;

    const uStart = pIdx / Math.max(1, roadPieces.length);
    const uEnd = (pIdx + 1) / Math.max(1, roadPieces.length);
    if (meta.surface === 'boost') {
      sectionTags.push({ startU: uStart, endU: uEnd, tag: 'boost' });
    } else if (meta.surface === 'dirt') {
      sectionTags.push({ startU: uStart, endU: uEnd, tag: 'gravel' });
    } else if (piece.kind.includes('curve') || piece.kind === 'hairpin_180') {
      sectionTags.push({ startU: uStart, endU: uEnd, tag: 'kerb', side: 0 });
    }

    const pts = meta.localSplinePoints;
    const startK = pIdx === 0 ? 0 : 1;
    for (let k = startK; k < pts.length; k++) {
      const [lx, ly, lz] = pts[k];
      let rx = lx;
      let rz = lz;
      switch (piece.rotation) {
        case 0:
          rx = lx;
          rz = lz;
          break;
        case 1:
          rx = -lz;
          rz = lx;
          break;
        case 2:
          rx = -lx;
          rz = -lz;
          break;
        case 3:
          rx = lz;
          rz = -lx;
          break;
      }
      const wx = baseWx + rx;
      const wy = baseWy + ly;
      const wz = baseWz + rz;

      const prev = controlPoints3D[controlPoints3D.length - 1];
      if (prev) {
        const dist = Math.hypot(wx - prev.x, wy - prev.y, wz - prev.z);
        if (dist < 1.5) continue;
      }
      const halfW = meta.defaultWidthM * 0.5;
      controlPoints3D.push({
        x: wx,
        y: wy,
        z: wz,
        leftWidthM: halfW,
        rightWidthM: halfW,
        bankDeg: meta.bankDeg,
        runoffType: meta.surface === 'dirt' ? 'gravel' : 'tarmac_runoff',
      });
    }
  }

  if (controlPoints3D.length > 2) {
    const first = controlPoints3D[0];
    const last = controlPoints3D[controlPoints3D.length - 1];
    if (
      Math.hypot(last.x - first.x, last.y - first.y, last.z - first.z) < 3.0
    ) {
      controlPoints3D.pop();
    }
  }

  while (controlPoints3D.length < 6) {
    const idx = controlPoints3D.length;
    const angle = (idx / 6) * Math.PI * 2;
    controlPoints3D.push({
      x: Math.cos(angle) * 48,
      y: 0,
      z: Math.sin(angle) * 48,
      leftWidthM: 6,
      rightWidthM: 6,
      bankDeg: 0,
      runoffType: 'tarmac_runoff',
    });
  }

  const authorMs = blueprint.authorVerifiedTimeMs ?? 38_000;
  const biomeCfg = BIOME_MAPPING[blueprint.biome];
  const n = controlPoints3D.length;
  const firstPt = controlPoints3D[0];
  const secondPt = controlPoints3D[1 % n];
  const fdx = secondPt.x - firstPt.x;
  const fdy = secondPt.y - firstPt.y;
  const fdz = secondPt.z - firstPt.z;
  const flen = Math.max(1e-5, Math.hypot(fdx, fdy, fdz));

  return {
    id: customId,
    name: blueprint.title,
    subtitle: `Custom TRK1 · By ${blueprint.author}`,
    calendarBiome: biomeCfg.calendarBiome,
    biome: biomeCfg.biome,
    timeOfDay: biomeCfg.timeOfDay,
    difficulty: 'Medium',
    direction: 'CW',
    isStreet: false,
    isCoastal: blueprint.biome === 'TWILIGHT_HARBOR',
    isBonus: true,
    hasIntendedCrossover: blueprint.pieces.some(
      (p) => p.kind === 'loop_360_offset' || p.gridY > 0
    ),
    defaultLaps: blueprint.laps,
    baseWidthMeters: 12.0,
    runoffWidthMeters: 10.0,
    maxAutoBankDeg: 14,
    controlPoints3D,
    controlPointsXZ: controlPoints3D.map((cp) => [cp.x, cp.z] as const),
    elevationProfile: controlPoints3D.map((cp, idx) => ({
      u: idx / n,
      y: cp.y,
    })),
    widthProfile: controlPoints3D.map((cp, idx) => ({
      u: idx / n,
      width: cp.leftWidthM + cp.rightWidthM,
    })),
    bankOverrides: [],
    sectionTags,
    corners: [
      {
        id: `${customId}-c1`,
        number: 1,
        name: 'Corner 1',
        sNorm: 0.25,
        u: 0.25,
        direction: 'R',
        targetGear: 3,
        kerbSide: 'both',
        type: '90-Degree',
        targetSpeedKmh: 165,
      },
      {
        id: `${customId}-c2`,
        number: 2,
        name: 'Corner 2',
        sNorm: 0.72,
        u: 0.72,
        direction: 'R',
        targetGear: 3,
        kerbSide: 'both',
        type: 'Banked',
        targetSpeedKmh: 175,
      },
    ],
    sectors: [0.33, 0.67, 1.0],
    sectorSplitsU: [0.33, 0.67],
    startTransform: {
      position: [firstPt.x, firstPt.y, firstPt.z],
      forward: [fdx / flen, fdy / flen, fdz / flen],
    },
    pitSide: 1,
    grandstands: [{ u: 0.04, side: 1, lengthMeters: 64 }],
    medalsMs: {
      author: authorMs,
      gold: Math.round(authorMs * 1.05),
      silver: Math.round(authorMs * 1.14),
      bronze: Math.round(authorMs * 1.28),
    },
  };
}

/**
 * Helper to build a connected loop from a sequence of piece kinds starting at (0,0,0) heading 0.
 */
export function buildConnectedPieceChain(
  kinds: readonly TrackPieceKind[]
): Trk1PlacedPiece[] {
  const placed: Trk1PlacedPiece[] = [];
  for (let i = 0; i < kinds.length; i++) {
    const prev = placed[placed.length - 1] ?? null;
    placed.push(snapNextPieceToPort(prev, kinds[i], `p-${i + 1}`));
  }
  return placed;
}

/**
 * 3 Built-in Modular TRK1 Starter Templates (all 100% port-connected & Track-Doctor valid!).
 */
export const BUILT_IN_TRK1_TEMPLATES: readonly {
  readonly id: string;
  readonly description: string;
  readonly blueprint: Trk1Blueprint;
}[] = [
  {
    id: 'alpine_modular_loop',
    description:
      'Balanced 10-piece Alpine loop with 2×2 banked curves, DRS boost pad, and FIA checkpoint gates.',
    blueprint: {
      version: 1,
      title: 'Alpine Modular Loop',
      author: 'Studio Architect',
      biome: 'ALPINE_STUDIO',
      laps: 3,
      authorVerifiedTimeMs: 28_500,
      pieces: buildConnectedPieceChain([
        'start_grid',
        'straight_long',
        'curve_2x2',
        'checkpoint_gate',
        'curve_2x2',
        'boost_pad',
        'straight_long',
        'banked_curve_2x2',
        'checkpoint_gate',
        'banked_curve_2x2',
        'finish_gate',
      ]),
    },
  },
  {
    id: 'hermite_viaduct_climb',
    description:
      'Elevated Hermite ramp climb (+4m) and descent (-4m) over concrete viaduct pillars.',
    blueprint: {
      version: 1,
      title: 'Hermite Viaduct Circuit',
      author: 'Studio Architect',
      biome: 'NORDIC_TIMBER',
      laps: 3,
      authorVerifiedTimeMs: 32_400,
      pieces: [
        ...buildConnectedPieceChain([
          'start_grid',
          'ramp_up_gentle',
          'curve_2x2',
          'checkpoint_gate',
          'curve_2x2',
          'ramp_down_gentle',
          'straight_short',
          'ice_curve_2x2',
          'checkpoint_gate',
          'curve_2x2',
          'finish_gate',
        ]),
        {
          id: 'pillar-1',
          kind: 'viaduct_pillar',
          gridX: 3,
          gridY: 0,
          gridZ: 0,
          rotation: 0,
        },
        {
          id: 'pillar-2',
          kind: 'viaduct_pillar',
          gridX: 5,
          gridY: 0,
          gridZ: 2,
          rotation: 1,
        },
      ],
    },
  },
  {
    id: 'twilight_rally_sprint',
    description:
      'Mixed-surface Twilight Harbor circuit combining dirt sectors, boost pads, and banked curves.',
    blueprint: {
      version: 1,
      title: 'Twilight Mixed Sprint',
      author: 'Studio Architect',
      biome: 'TWILIGHT_HARBOR',
      laps: 3,
      authorVerifiedTimeMs: 30_200,
      pieces: buildConnectedPieceChain([
        'start_grid',
        'boost_pad',
        'straight_short',
        'curve_2x2',
        'checkpoint_gate',
        'curve_2x2',
        'dirt_straight',
        'straight_short',
        'banked_curve_2x2',
        'checkpoint_gate',
        'banked_curve_2x2',
        'finish_gate',
      ]),
    },
  },
];
