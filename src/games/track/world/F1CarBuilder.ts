/**
 * F1CarBuilder — Phase 3 Sculpted PolyTrack+ Open-Wheel F1 Chassis & Cosmetic System.
 *
 * Design & Engineering Guarantees:
 * - Unmistakable F1 silhouette (~4.82 m × 2.00 m × 1.05 m, <= 8,000 tris) built from
 *   beveled ExtrudeGeometry, sculpted airfoil profiles, curved TubeGeometry Titanium Halo,
 *   Venturi floor & multi-strake diffuser, double-wishbone suspension A-arms, and 4 exposed
 *   wide slick tires with compound sidewall rings, multi-spoke rims & glowing inner brake discs.
 * - Clean articulated socket pivots: `chassisVisual`, `steerFL`, `steerFR`, `wheelFL`,
 *   `wheelFR`, `wheelRL`, `wheelRR` — wheels steer smoothly and spin at exact `v / wheelRadius`.
 * - `THREE.MeshPhysicalMaterial` (`clearcoat: 0.85`, `clearcoatRoughness: 0.14`) gleaming under
 *   biome PMREM sky maps and Photo-Studio Garage softbox reflections.
 * - Tight soft contact-shadow decal beneath the floor plank for Low tier & Garage grounding.
 * - Optional `.glb` override hook reading `/assets/models/manifest.json` (`f1-car`) with zero
 *   404s when absent and seamless procedural fallback.
 * - Zero heap allocations in `updateF1CarVisual()` per-frame loop.
 */

import * as THREE from 'three';
import { WHEEL_LOCAL_OFFSETS } from '../trackPhysics.ts';

export const F1_WHEEL_RADIUS_M = 0.36;

export type CarPaintId =
  | 'titanium'
  | 'papaya'
  | 'crimson_rosso'
  | 'british_racing_green'
  | 'chalk_white'
  | 'midnight_carbon'
  | 'klein_blue'
  | 'starlight';

export type CarPaintFinish = 'matte' | 'satin' | 'gloss' | 'metallic';
export type CarLiveryStripeStyle = 'clean' | 'racing_stripe' | 'aero_split';
export type TireCompoundId = 'soft' | 'medium' | 'hard';
export type CarRimStyle = 'aero_disc' | 'five_spoke' | 'turbine';

export interface CarPaintPreset {
  readonly id: CarPaintId;
  readonly name: string;
  readonly hex: string;
  readonly accentHex: string;
  readonly helmetHex: string;
}

export const CAR_PAINT_PRESETS: readonly CarPaintPreset[] = [
  {
    id: 'crimson_rosso',
    name: 'Crimson Rosso',
    hex: '#C82328',
    accentHex: '#F0C038',
    helmetHex: '#ECEEF2',
  },
  {
    id: 'papaya',
    name: 'Papaya',
    hex: '#E86A17',
    accentHex: '#1D1F26',
    helmetHex: '#F2C12E',
  },
  {
    id: 'titanium',
    name: 'Titanium',
    hex: '#8E949E',
    accentHex: '#25B3A4',
    helmetHex: '#D8DEE6',
  },
  {
    id: 'british_racing_green',
    name: 'British Racing Green',
    hex: '#13523D',
    accentHex: '#D8C27A',
    helmetHex: '#C9E356',
  },
  {
    id: 'chalk_white',
    name: 'Chalk White',
    hex: '#ECEAE4',
    accentHex: '#C82328',
    helmetHex: '#1E222B',
  },
  {
    id: 'midnight_carbon',
    name: 'Midnight Carbon',
    hex: '#22252C',
    accentHex: '#E86A17',
    helmetHex: '#E86A17',
  },
  {
    id: 'klein_blue',
    name: 'Klein Blue',
    hex: '#1646C2',
    accentHex: '#F2F4F8',
    helmetHex: '#E63B32',
  },
  {
    id: 'starlight',
    name: 'Starlight',
    hex: '#D8D1C4',
    accentHex: '#2C313A',
    helmetHex: '#2359B8',
  },
];

export interface TireCompoundPreset {
  readonly id: TireCompoundId;
  readonly name: string;
  readonly ringHex: string;
}

export const TIRE_COMPOUND_PRESETS: readonly TireCompoundPreset[] = [
  { id: 'soft', name: 'Soft', ringHex: '#E0342A' },
  { id: 'medium', name: 'Medium', ringHex: '#F2B824' },
  { id: 'hard', name: 'Hard', ringHex: '#EEF1F6' },
];

export interface CarCosmeticConfig {
  readonly paintId: CarPaintId;
  readonly paintHex: string;
  readonly accentHex: string;
  readonly finish: CarPaintFinish;
  readonly stripeStyle: CarLiveryStripeStyle;
  readonly tireCompound: TireCompoundId;
  readonly rimStyle: CarRimStyle;
}

export const DEFAULT_CAR_COSMETIC_CONFIG: CarCosmeticConfig = {
  paintId: 'crimson_rosso',
  paintHex: '#C82328',
  accentHex: '#F0C038',
  finish: 'gloss',
  stripeStyle: 'racing_stripe',
  tireCompound: 'soft',
  rimStyle: 'five_spoke',
};

const CAR_CONFIG_STORAGE_KEY = 'studio-arcade:track:car-cosmetics:v1';
const CAR_CONFIG_IDB_NAME = 'studio-arcade-garage';
const CAR_CONFIG_IDB_STORE = 'cosmetics';

export function getPaintPresetById(id: CarPaintId): CarPaintPreset {
  return CAR_PAINT_PRESETS.find((p) => p.id === id) ?? CAR_PAINT_PRESETS[0];
}

export function getPaintPresetByHex(hex: string): CarPaintPreset | null {
  const norm = hex.trim().toLowerCase();
  return CAR_PAINT_PRESETS.find((p) => p.hex.toLowerCase() === norm) ?? null;
}

export function getTireCompoundPreset(id: TireCompoundId): TireCompoundPreset {
  return (
    TIRE_COMPOUND_PRESETS.find((t) => t.id === id) ?? TIRE_COMPOUND_PRESETS[0]
  );
}

export function createCosmeticConfigFromHex(
  paintHex: string,
  fallbackIndex = 0
): CarCosmeticConfig {
  const matched = getPaintPresetByHex(paintHex);
  if (matched) {
    return {
      ...DEFAULT_CAR_COSMETIC_CONFIG,
      paintId: matched.id,
      paintHex: matched.hex,
      accentHex: matched.accentHex,
    };
  }
  const fallback =
    CAR_PAINT_PRESETS[Math.abs(fallbackIndex) % CAR_PAINT_PRESETS.length];
  const validHex = /^#[0-9a-fA-F]{6}$/.test(paintHex) ? paintHex : fallback.hex;
  return {
    ...DEFAULT_CAR_COSMETIC_CONFIG,
    paintId: fallback.id,
    paintHex: validHex,
    accentHex: fallback.accentHex,
  };
}

function sanitizeCosmeticConfig(raw: unknown): CarCosmeticConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CAR_COSMETIC_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const paintId = CAR_PAINT_PRESETS.some((p) => p.id === obj.paintId)
    ? (obj.paintId as CarPaintId)
    : DEFAULT_CAR_COSMETIC_CONFIG.paintId;
  const preset = getPaintPresetById(paintId);
  const finish: CarPaintFinish =
    obj.finish === 'matte' ||
    obj.finish === 'satin' ||
    obj.finish === 'gloss' ||
    obj.finish === 'metallic'
      ? obj.finish
      : DEFAULT_CAR_COSMETIC_CONFIG.finish;
  const stripeStyle: CarLiveryStripeStyle =
    obj.stripeStyle === 'clean' ||
    obj.stripeStyle === 'racing_stripe' ||
    obj.stripeStyle === 'aero_split'
      ? obj.stripeStyle
      : DEFAULT_CAR_COSMETIC_CONFIG.stripeStyle;
  const tireCompound: TireCompoundId =
    obj.tireCompound === 'soft' ||
    obj.tireCompound === 'medium' ||
    obj.tireCompound === 'hard'
      ? obj.tireCompound
      : DEFAULT_CAR_COSMETIC_CONFIG.tireCompound;
  const rimStyle: CarRimStyle =
    obj.rimStyle === 'aero_disc' ||
    obj.rimStyle === 'five_spoke' ||
    obj.rimStyle === 'turbine'
      ? obj.rimStyle
      : DEFAULT_CAR_COSMETIC_CONFIG.rimStyle;

  return {
    paintId,
    paintHex: preset.hex,
    accentHex: preset.accentHex,
    finish,
    stripeStyle,
    tireCompound,
    rimStyle,
  };
}

export function loadCarCosmeticConfig(): CarCosmeticConfig {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_CAR_COSMETIC_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(CAR_CONFIG_STORAGE_KEY);
    if (raw) {
      return sanitizeCosmeticConfig(JSON.parse(raw));
    }
  } catch {
    // Ignore private browsing / quota issues
  }
  return { ...DEFAULT_CAR_COSMETIC_CONFIG };
}

function mirrorCosmeticConfigToIndexedDb(config: CarCosmeticConfig): void {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  try {
    const req = window.indexedDB.open(CAR_CONFIG_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CAR_CONFIG_IDB_STORE)) {
        db.createObjectStore(CAR_CONFIG_IDB_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction(CAR_CONFIG_IDB_STORE, 'readwrite');
        tx.objectStore(CAR_CONFIG_IDB_STORE).put(config, 'active');
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      } catch {
        db.close();
      }
    };
  } catch {
    // IndexedDB unavailable in restricted environments
  }
}

export function saveCarCosmeticConfig(config: CarCosmeticConfig): CarCosmeticConfig {
  const clean = sanitizeCosmeticConfig(config);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CAR_CONFIG_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage failures
    }
    mirrorCosmeticConfigToIndexedDb(clean);
  }
  return clean;
}

export interface F1CarSockets {
  readonly chassisVisual: THREE.Group;
  readonly steerFL: THREE.Group;
  readonly steerFR: THREE.Group;
  readonly wheelFL: THREE.Group;
  readonly wheelFR: THREE.Group;
  readonly wheelRL: THREE.Group;
  readonly wheelRR: THREE.Group;
}

export interface F1CarVisual {
  readonly root: THREE.Group;
  readonly sockets: F1CarSockets;
  readonly paintedBodyMesh: THREE.Mesh;
  readonly paintedBodyMaterial: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  readonly paintedRoleBuffer: Uint8Array;
  readonly aeroTrimMesh: THREE.Mesh | null;
  readonly wheelMeshes: readonly THREE.Mesh[];
  readonly wheelsInstanced: THREE.InstancedMesh | null;
  readonly brakeDiscsInstanced: THREE.InstancedMesh | null;
  readonly brakeDiscMat: THREE.MeshStandardMaterial | null;
  readonly drsFlap: THREE.Mesh | null;
  readonly drsFlapMat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial | null;
  readonly rearLightMat: THREE.MeshStandardMaterial | null;
  readonly boostFlame: THREE.Mesh | null;
  readonly contactShadow: THREE.Mesh | null;
  readonly triangleCount: number;
  readonly dimensionsMeters: {
    readonly length: number;
    readonly width: number;
    readonly height: number;
  };
  readonly isCompact: boolean;
  readonly isGhost: boolean;
  readonly isSoftwareGl: boolean;
  activeConfig: CarCosmeticConfig;
  visualPitchRad: number;
  visualRollRad: number;
  visualHeaveM: number;
  readonly dispose: () => void;
}

export interface F1CarBuildOptions {
  readonly castShadows: boolean;
  readonly isSoftwareGl: boolean;
  readonly isGhost?: boolean;
  readonly compact?: boolean;
  readonly forceContactShadow?: boolean;
  readonly tryGlbOverride?: boolean;
}

export interface F1CarVisualUpdateParams {
  readonly wheelSteerRad: readonly number[];
  readonly wheelSpinRad: readonly number[];
  readonly wheelCompression: readonly number[];
  readonly braking: boolean;
  readonly brakeForce?: number; // 0..1
  readonly boosting: boolean;
  readonly speedMps: number;
  readonly pitchRad?: number;
  readonly rollRad?: number;
  readonly dt: number;
}

// Color role IDs baked per vertex on paintedBodyMesh for instant zero-rebuild livery switching
const ROLE_PRIMARY = 0;
const ROLE_STRIPE_CENTER = 1;
const ROLE_STRIPE_AERO = 2;
const ROLE_FIXED_CARBON = 3;
const ROLE_FIXED_TITANIUM = 4;
const ROLE_FIXED_HELMET = 5;
const ROLE_FIXED_VISOR = 6;

interface PartSpec {
  readonly geo: THREE.BufferGeometry;
  readonly role: number;
  readonly color?: THREE.Color;
  readonly pos?: readonly [number, number, number];
  readonly rot?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
}

function mergeTaggedParts(parts: readonly PartSpec[]): {
  readonly geometry: THREE.BufferGeometry;
  readonly roles: Uint8Array;
} {
  let totalVerts = 0;
  let totalIndices = 0;

  const prepared: {
    pos: Float32Array;
    norm: Float32Array;
    idx: Uint16Array | Uint32Array | null;
    vertCount: number;
    role: number;
    color: THREE.Color;
  }[] = [];

  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const vPos = new THREE.Vector3();
  const vScale = new THREE.Vector3();
  const defaultWhite = new THREE.Color('#FFFFFF');

  for (const part of parts) {
    const g = part.geo.clone();
    vPos.set(part.pos?.[0] ?? 0, part.pos?.[1] ?? 0, part.pos?.[2] ?? 0);
    euler.set(part.rot?.[0] ?? 0, part.rot?.[1] ?? 0, part.rot?.[2] ?? 0);
    quat.setFromEuler(euler);
    vScale.set(part.scale?.[0] ?? 1, part.scale?.[1] ?? 1, part.scale?.[2] ?? 1);
    mat.compose(vPos, quat, vScale);
    g.applyMatrix4(mat);
    g.computeVertexNormals();

    const posAttr = g.attributes.position as THREE.BufferAttribute;
    const normAttr = g.attributes.normal as THREE.BufferAttribute;
    const idxAttr = g.index;
    const vertCount = posAttr.count;
    totalVerts += vertCount;
    totalIndices += idxAttr ? idxAttr.count : vertCount;

    prepared.push({
      pos: posAttr.array as Float32Array,
      norm: normAttr.array as Float32Array,
      idx: idxAttr ? (idxAttr.array as Uint16Array | Uint32Array) : null,
      vertCount,
      role: part.role,
      color: part.color ?? defaultWhite,
    });

    part.geo.dispose();
    g.dispose();
  }

  const outPos = new Float32Array(totalVerts * 3);
  const outNorm = new Float32Array(totalVerts * 3);
  const outCol = new Float32Array(totalVerts * 3);
  const outRoles = new Uint8Array(totalVerts);
  const outIdx = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const item of prepared) {
    outPos.set(item.pos, vOffset * 3);
    outNorm.set(item.norm, vOffset * 3);
    const { r, g, b } = item.color;
    for (let v = 0; v < item.vertCount; v++) {
      const cIdx = (vOffset + v) * 3;
      outCol[cIdx] = r;
      outCol[cIdx + 1] = g;
      outCol[cIdx + 2] = b;
      outRoles[vOffset + v] = item.role;
    }
    if (item.idx) {
      for (let i = 0; i < item.idx.length; i++) {
        outIdx[iOffset + i] = item.idx[i] + vOffset;
      }
      iOffset += item.idx.length;
    } else {
      for (let i = 0; i < item.vertCount; i++) {
        outIdx[iOffset + i] = vOffset + i;
      }
      iOffset += item.vertCount;
    }
    vOffset += item.vertCount;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  geometry.setIndex(new THREE.BufferAttribute(outIdx, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return { geometry, roles: outRoles };
}

/**
 * Creates a sculpted beveled extrusion aligned along the X (width) axis from a side-profile
 * (Z forward/back, Y up) 2D shape. Centered on X = 0.
 */
function createSideProfileExtrusion(
  pointsZY: readonly (readonly [number, number])[],
  widthX: number,
  bevelSize = 0.032,
  bevelThickness = 0.038,
  bevelSegments = 2
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const innerDepth = Math.max(0.01, widthX - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevelSize > 0 && bevelThickness > 0,
    bevelSize,
    bevelThickness,
    bevelSegments,
    curveSegments: 4,
    steps: 1,
  });

  // ExtrudeGeometry builds in XY extruded along +Z; map shape.x -> +Z, shape.y -> +Y, depth -> X
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/**
 * Creates a sculpted lofted prism between a rear cross-section and a tapered front cross-section
 * along the Z axis (ideal for tapered F1 nose cone and coke-bottle sidepods).
 */
function createLoftedTaperSection(
  sections: readonly {
    readonly z: number;
    readonly yBottom: number;
    readonly yTop: number;
    readonly halfWidthBottom: number;
    readonly halfWidthMid: number;
    readonly halfWidthTop: number;
    readonly midYRatio?: number;
  }[]
): THREE.BufferGeometry {
  // 8-point beveled octagonal cross-section per Z slice (CCW looking from +Z)
  const ringPts = 8;
  const positions: number[] = [];
  const indices: number[] = [];

  for (const s of sections) {
    const h = s.yTop - s.yBottom;
    const yMidLo = s.yBottom + h * (s.midYRatio ?? 0.35);
    const yMidHi = s.yBottom + h * 0.78;
    const ring: readonly [number, number][] = [
      [-s.halfWidthBottom, s.yBottom],
      [s.halfWidthBottom, s.yBottom],
      [s.halfWidthMid, yMidLo],
      [s.halfWidthMid * 0.94, yMidHi],
      [s.halfWidthTop, s.yTop],
      [-s.halfWidthTop, s.yTop],
      [-s.halfWidthMid * 0.94, yMidHi],
      [-s.halfWidthMid, yMidLo],
    ];
    for (let k = 0; k < ringPts; k++) {
      positions.push(ring[k][0], ring[k][1], s.z);
    }
  }

  for (let si = 0; si < sections.length - 1; si++) {
    const baseA = si * ringPts;
    const baseB = (si + 1) * ringPts;
    for (let k = 0; k < ringPts; k++) {
      const kn = (k + 1) % ringPts;
      const a0 = baseA + k;
      const a1 = baseA + kn;
      const b0 = baseB + k;
      const b1 = baseB + kn;
      // Sections run front (-Z) -> rear (+Z); outward winding:
      indices.push(a0, b0, b1, a0, b1, a1);
    }
  }

  // Front cap (at section 0, normal -Z)
  const frontCenterIdx = positions.length / 3;
  const s0 = sections[0];
  positions.push(0, (s0.yBottom + s0.yTop) * 0.5, s0.z);
  for (let k = 0; k < ringPts; k++) {
    const kn = (k + 1) % ringPts;
    indices.push(frontCenterIdx, kn, k);
  }

  // Rear cap (at last section, normal +Z)
  const lastBase = (sections.length - 1) * ringPts;
  const rearCenterIdx = positions.length / 3;
  const sN = sections[sections.length - 1];
  positions.push(0, (sN.yBottom + sN.yTop) * 0.5, sN.z);
  for (let k = 0; k < ringPts; k++) {
    const kn = (k + 1) % ringPts;
    indices.push(rearCenterIdx, lastBase + k, lastBase + kn);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single sculpted sidepod (left or right, sign = -1 for left, +1 for right)
 * with realistic F1 undercut, intake shoulder, and tapered coke-bottle rear waist.
 */
function createSculptedSidepod(sideSign: -1 | 1): THREE.BufferGeometry {
  const sections = [
    // Intake leading lip
    { z: -0.78, yBot: 0.25, yTop: 0.54, xIn: 0.28, xOutBot: 0.72, xOutTop: 0.84 },
    // Full undercut body
    { z: -0.25, yBot: 0.21, yTop: 0.57, xIn: 0.28, xOutBot: 0.76, xOutTop: 0.89 },
    // Mid-sidepod shoulder
    { z: 0.45, yBot: 0.20, yTop: 0.53, xIn: 0.24, xOutBot: 0.72, xOutTop: 0.82 },
    // Coke-bottle taper
    { z: 1.12, yBot: 0.22, yTop: 0.45, xIn: 0.16, xOutBot: 0.46, xOutTop: 0.50 },
    // Rear cooling louvre exit
    { z: 1.66, yBot: 0.26, yTop: 0.40, xIn: 0.12, xOutBot: 0.26, xOutTop: 0.28 },
  ];

  const ringPts = 6;
  const positions: number[] = [];
  const indices: number[] = [];

  for (const s of sections) {
    const yMid = s.yBot + (s.yTop - s.yBot) * 0.52;
    const rawRing: readonly [number, number][] = [
      [s.xIn, s.yBot],
      [s.xOutBot, s.yBot + 0.04],
      [s.xOutTop, yMid],
      [s.xOutTop * 0.96, s.yTop - 0.03],
      [s.xIn + 0.08, s.yTop],
      [s.xIn, s.yTop - 0.02],
    ];
    for (let k = 0; k < ringPts; k++) {
      positions.push(rawRing[k][0] * sideSign, rawRing[k][1], s.z);
    }
  }

  for (let si = 0; si < sections.length - 1; si++) {
    const baseA = si * ringPts;
    const baseB = (si + 1) * ringPts;
    for (let k = 0; k < ringPts; k++) {
      const kn = (k + 1) % ringPts;
      const a0 = baseA + k;
      const a1 = baseA + kn;
      const b0 = baseB + k;
      const b1 = baseB + kn;
      if (sideSign > 0) {
        indices.push(a0, b0, b1, a0, b1, a1);
      } else {
        indices.push(a0, b1, b0, a0, a1, b1);
      }
    }
  }

  // Front & rear caps
  const frontCenter = positions.length / 3;
  const s0 = sections[0];
  positions.push(
    ((s0.xIn + s0.xOutTop) * 0.5) * sideSign,
    (s0.yBot + s0.yTop) * 0.5,
    s0.z
  );
  for (let k = 0; k < ringPts; k++) {
    const kn = (k + 1) % ringPts;
    if (sideSign > 0) {
      indices.push(frontCenter, kn, k);
    } else {
      indices.push(frontCenter, k, kn);
    }
  }

  const lastBase = (sections.length - 1) * ringPts;
  const rearCenter = positions.length / 3;
  const sN = sections[sections.length - 1];
  positions.push(
    ((sN.xIn + sN.xOutTop) * 0.5) * sideSign,
    (sN.yBot + sN.yTop) * 0.5,
    sN.z
  );
  for (let k = 0; k < ringPts; k++) {
    const kn = (k + 1) % ringPts;
    if (sideSign > 0) {
      indices.push(rearCenter, lastBase + k, lastBase + kn);
    } else {
      indices.push(rearCenter, lastBase + kn, lastBase + k);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an articulated carbon double-wishbone suspension strut between two 3D points.
 */
function createSuspensionStrut(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  radius = 0.018
): THREE.BufferGeometry {
  const p0 = new THREE.Vector3(from[0], from[1], from[2]);
  const p1 = new THREE.Vector3(to[0], to[1], to[2]);
  const dir = p1.clone().sub(p0);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius * 1.15, len, 5, 1, false);
  const mid = p0.clone().add(p1).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 0.52, 1));
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Builds a realistic wide F1 slick wheel geometry with rounded sidewall shoulders,
 * colored Pirelli-style sidewall rings, and selectable rim style (Aero Disc / 5-Spoke / Turbine).
 */
export function buildF1WheelGeometry(
  tireCompound: TireCompoundId,
  rimStyle: CarRimStyle,
  isRear: boolean,
  radialSegments = 20
): THREE.BufferGeometry {
  const radius = F1_WHEEL_RADIUS_M;
  const width = isRear ? 0.42 : 0.34;
  const halfW = width * 0.5;
  const compoundPreset = getTireCompoundPreset(tireCompound);

  const colTyreTread = new THREE.Color('#1B1E23');
  const colTyreSidewall = new THREE.Color('#23272E');
  const colRing = new THREE.Color(compoundPreset.ringHex);
  const colRimBarrel = new THREE.Color('#30353F');
  const colRimSpoke = new THREE.Color('#B4BCC8');
  const colNut = new THREE.Color('#D64538');

  // Lathe profile for rounded-shoulder slick tire (revolved around Y, then rotated onto X axle)
  const lathePts: THREE.Vector2[] = [
    new THREE.Vector2(0.21, -halfW * 0.92),
    new THREE.Vector2(0.32, -halfW),
    new THREE.Vector2(radius - 0.015, -halfW * 0.95),
    new THREE.Vector2(radius, -halfW * 0.72),
    new THREE.Vector2(radius, halfW * 0.72),
    new THREE.Vector2(radius - 0.015, halfW * 0.95),
    new THREE.Vector2(0.32, halfW),
    new THREE.Vector2(0.21, halfW * 0.92),
  ];
  const tyreGeo = new THREE.LatheGeometry(lathePts, radialSegments);
  tyreGeo.rotateZ(Math.PI / 2);

  // Inner rim barrel
  const barrelGeo = new THREE.CylinderGeometry(
    0.225,
    0.225,
    width * 0.9,
    radialSegments,
    1,
    false
  );
  barrelGeo.rotateZ(Math.PI / 2);

  // Colored sidewall compound rings on both outer and inner faces
  const ringLGeo = new THREE.TorusGeometry(0.275, 0.017, 6, radialSegments);
  ringLGeo.rotateY(Math.PI / 2);
  const ringRGeo = new THREE.TorusGeometry(0.275, 0.017, 6, radialSegments);
  ringRGeo.rotateY(Math.PI / 2);

  // Center lock wheel nut
  const nutGeo = new THREE.CylinderGeometry(0.048, 0.058, width * 0.98, 6);
  nutGeo.rotateZ(Math.PI / 2);

  const parts: PartSpec[] = [
    { geo: tyreGeo, role: 0, color: colTyreTread },
    { geo: barrelGeo, role: 0, color: colRimBarrel },
    { geo: ringLGeo, role: 0, color: colRing, pos: [-halfW * 0.98, 0, 0] },
    { geo: ringRGeo, role: 0, color: colRing, pos: [halfW * 0.98, 0, 0] },
    { geo: nutGeo, role: 0, color: colNut },
  ];

  // Rim face detail based on rimStyle
  if (rimStyle === 'aero_disc') {
    const discGeo = new THREE.CylinderGeometry(
      0.218,
      0.205,
      width * 0.94,
      radialSegments
    );
    discGeo.rotateZ(Math.PI / 2);
    const accentBand = new THREE.TorusGeometry(0.16, 0.014, 5, radialSegments);
    accentBand.rotateY(Math.PI / 2);
    const accentBandR = accentBand.clone();
    parts.push(
      { geo: discGeo, role: 0, color: colTyreSidewall },
      { geo: accentBand, role: 0, color: colRimSpoke, pos: [-halfW * 0.94, 0, 0] },
      { geo: accentBandR, role: 0, color: colRimSpoke, pos: [halfW * 0.94, 0, 0] }
    );
  } else if (rimStyle === 'five_spoke') {
    const spokeCount = 5;
    for (let s = 0; s < spokeCount; s++) {
      const a = (s / spokeCount) * Math.PI * 2;
      const spokeGeo = new THREE.BoxGeometry(width * 0.92, 0.036, 0.215);
      parts.push({
        geo: spokeGeo,
        role: 0,
        color: colRimSpoke,
        pos: [0, Math.sin(a) * 0.112, Math.cos(a) * 0.112],
        rot: [-a, 0, 0],
      });
    }
  } else {
    // Turbine multi-vane rim (8 swept aero blades radiating cleanly from center nut)
    const vaneCount = 8;
    for (let s = 0; s < vaneCount; s++) {
      const a = (s / vaneCount) * Math.PI * 2;
      const vaneGeo = new THREE.BoxGeometry(width * 0.9, 0.025, 0.215);
      parts.push({
        geo: vaneGeo,
        role: 0,
        color: colRimSpoke,
        pos: [0, Math.sin(a) * 0.112, Math.cos(a) * 0.112],
        rot: [-a + 0.32, 0, 0],
      });
    }
  }

  return mergeTaggedParts(parts).geometry;
}

let cachedContactShadowTex: THREE.Texture | null = null;

function getContactShadowTexture(): THREE.Texture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  if (typeof document === 'undefined') {
    const data = new Uint8Array([0, 0, 0, 150]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    cachedContactShadowTex = tex;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 256);
    // Main floor-plank ambient occlusion shadow
    const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 108);
    grad.addColorStop(0, 'rgba(8, 10, 14, 0.72)');
    grad.addColorStop(0.45, 'rgba(8, 10, 14, 0.44)');
    grad.addColorStop(0.78, 'rgba(8, 10, 14, 0.14)');
    grad.addColorStop(1, 'rgba(8, 10, 14, 0.0)');
    ctx.save();
    ctx.scale(0.62, 1.0);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 210, 256);
    ctx.restore();

    // 4 tight wheel contact patches
    const wheelPatches: readonly [number, number, number, number][] = [
      [22, 62, 18, 28],
      [106, 62, 18, 28],
      [20, 192, 22, 30],
      [108, 192, 22, 30],
    ];
    for (const [cx, cy, rx, ry] of wheelPatches) {
      const wg = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(rx, ry));
      wg.addColorStop(0, 'rgba(5, 7, 10, 0.65)');
      wg.addColorStop(0.7, 'rgba(5, 7, 10, 0.22)');
      wg.addColorStop(1, 'rgba(5, 7, 10, 0)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedContactShadowTex = tex;
  return tex;
}

function getFinishMaterialParams(finish: CarPaintFinish): {
  readonly metalness: number;
  readonly roughness: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
} {
  switch (finish) {
    case 'matte':
      return {
        metalness: 0.08,
        roughness: 0.62,
        clearcoat: 0.12,
        clearcoatRoughness: 0.54,
      };
    case 'satin':
      return {
        metalness: 0.26,
        roughness: 0.36,
        clearcoat: 0.45,
        clearcoatRoughness: 0.28,
      };
    case 'metallic':
      return {
        metalness: 0.72,
        roughness: 0.22,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
      };
    case 'gloss':
    default:
      return {
        metalness: 0.24,
        roughness: 0.16,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
      };
  }
}

const _tmpPrimary = new THREE.Color();
const _tmpAccent = new THREE.Color();
const _tmpCarbon = new THREE.Color('#272C36');
const _tmpTitanium = new THREE.Color('#9DA6B4');
const _tmpHelmet = new THREE.Color();
const _tmpVisor = new THREE.Color('#141A24');

function paintChassisVertexColors(
  geo: THREE.BufferGeometry,
  roles: Uint8Array,
  config: CarCosmeticConfig
): void {
  const colorAttr = geo.attributes.color as THREE.BufferAttribute | undefined;
  if (!colorAttr) return;
  const arr = colorAttr.array as Float32Array;
  const preset = getPaintPresetById(config.paintId);

  _tmpPrimary.set(config.paintHex);
  _tmpAccent.set(config.accentHex);
  _tmpHelmet.set(preset.helmetHex);

  const useCenterStripe = config.stripeStyle === 'racing_stripe';
  const useAeroSplit = config.stripeStyle === 'aero_split';

  for (let i = 0; i < roles.length; i++) {
    const role = roles[i];
    let c: THREE.Color = _tmpPrimary;
    if (role === ROLE_STRIPE_CENTER) {
      c = useCenterStripe ? _tmpAccent : _tmpPrimary;
    } else if (role === ROLE_STRIPE_AERO) {
      c = useAeroSplit ? _tmpAccent : _tmpPrimary;
    } else if (role === ROLE_FIXED_CARBON) {
      c = _tmpCarbon;
    } else if (role === ROLE_FIXED_TITANIUM) {
      c = _tmpTitanium;
    } else if (role === ROLE_FIXED_HELMET) {
      c = _tmpHelmet;
    } else if (role === ROLE_FIXED_VISOR) {
      c = _tmpVisor;
    }
    const i3 = i * 3;
    arr[i3] = c.r;
    arr[i3 + 1] = c.g;
    arr[i3 + 2] = c.b;
  }
  colorAttr.needsUpdate = true;
}

function buildSculptedChassisParts(): {
  readonly paintedParts: PartSpec[];
  readonly aeroTrimParts: PartSpec[];
} {
  // 1. Sculpted tapered nose cone + forward monocoque tub (Lofted octagonal taper)
  const noseAndMonocoque = createLoftedTaperSection([
    { z: -2.42, yBottom: 0.24, yTop: 0.31, halfWidthBottom: 0.08, halfWidthMid: 0.10, halfWidthTop: 0.07 },
    { z: -1.88, yBottom: 0.25, yTop: 0.42, halfWidthBottom: 0.16, halfWidthMid: 0.20, halfWidthTop: 0.15 },
    { z: -1.12, yBottom: 0.22, yTop: 0.56, halfWidthBottom: 0.26, halfWidthMid: 0.34, halfWidthTop: 0.27 },
    { z: -0.45, yBottom: 0.20, yTop: 0.61, halfWidthBottom: 0.32, halfWidthMid: 0.38, halfWidthTop: 0.32 },
    { z: 0.42, yBottom: 0.20, yTop: 0.62, halfWidthBottom: 0.31, halfWidthMid: 0.36, halfWidthTop: 0.28 },
    { z: 1.56, yBottom: 0.22, yTop: 0.52, halfWidthBottom: 0.20, halfWidthMid: 0.24, halfWidthTop: 0.16 },
    { z: 2.02, yBottom: 0.26, yTop: 0.44, halfWidthBottom: 0.12, halfWidthMid: 0.14, halfWidthTop: 0.10 },
  ]);

  // 2. Sculpted overhead airbox + swept engine cover cowling (beveled ExtrudeGeometry)
  const engineCoverGeo = createSideProfileExtrusion(
    [
      [0.20, 0.56],
      [0.34, 0.88],
      [0.64, 0.90],
      [1.42, 0.68],
      [1.86, 0.48],
      [1.86, 0.38],
      [0.24, 0.42],
    ],
    0.34,
    0.032,
    0.042,
    2
  );

  // 3. Sculpted dorsal shark-fin (tapered aero blade)
  const sharkFinGeo = createSideProfileExtrusion(
    [
      [0.54, 0.88],
      [1.62, 0.80],
      [1.82, 0.54],
      [1.36, 0.62],
      [0.56, 0.78],
    ],
    0.042,
    0.008,
    0.008,
    1
  );

  // 4. Sculpted undercut sidepods (Left & Right)
  const sidepodL = createSculptedSidepod(-1);
  const sidepodR = createSculptedSidepod(1);

  // 5. Center racing stripe dorsal ribbon + nose stripe (tagged ROLE_STRIPE_CENTER)
  const noseStripeGeo = createLoftedTaperSection([
    { z: -2.40, yBottom: 0.305, yTop: 0.32, halfWidthBottom: 0.048, halfWidthMid: 0.048, halfWidthTop: 0.044 },
    { z: -1.88, yBottom: 0.415, yTop: 0.432, halfWidthBottom: 0.072, halfWidthMid: 0.072, halfWidthTop: 0.068 },
    { z: -1.12, yBottom: 0.555, yTop: 0.572, halfWidthBottom: 0.095, halfWidthMid: 0.095, halfWidthTop: 0.088 },
    { z: -0.62, yBottom: 0.59, yTop: 0.608, halfWidthBottom: 0.10, halfWidthMid: 0.10, halfWidthTop: 0.092 },
  ]);

  // 6. Flush Aero Split sidepod shoulder trim + compact aero mirror pods (tagged ROLE_STRIPE_AERO)
  const sidepodStripeL = new THREE.BoxGeometry(0.11, 0.028, 1.18);
  const sidepodStripeR = new THREE.BoxGeometry(0.11, 0.028, 1.18);
  const mirrorPodL = new THREE.BoxGeometry(0.14, 0.055, 0.11);
  const mirrorPodR = new THREE.BoxGeometry(0.14, 0.055, 0.11);

  // 7. Front wing sculpted endplates + upper cascade accent flaps
  const frontEndplateL = createSideProfileExtrusion(
    [
      [-2.62, 0.14],
      [-2.14, 0.14],
      [-2.18, 0.41],
      [-2.54, 0.34],
    ],
    0.045,
    0.008,
    0.008,
    1
  );
  const frontEndplateR = frontEndplateL.clone();

  // 8. Rear wing curved endplates
  const rearEndplateL = createSideProfileExtrusion(
    [
      [1.76, 0.52],
      [2.20, 0.58],
      [2.22, 1.06],
      [1.82, 1.02],
    ],
    0.042,
    0.008,
    0.008,
    1
  );
  const rearEndplateR = rearEndplateL.clone();

  const paintedParts: PartSpec[] = [
    { geo: noseAndMonocoque, role: ROLE_PRIMARY },
    { geo: engineCoverGeo, role: ROLE_PRIMARY },
    { geo: sidepodL, role: ROLE_PRIMARY },
    { geo: sidepodR, role: ROLE_PRIMARY },
    { geo: sharkFinGeo, role: ROLE_STRIPE_AERO },
    { geo: noseStripeGeo, role: ROLE_STRIPE_CENTER },
    {
      geo: sidepodStripeL,
      role: ROLE_STRIPE_AERO,
      pos: [-0.63, 0.515, 0.12],
      rot: [0.03, 0.12, -0.06],
    },
    {
      geo: sidepodStripeR,
      role: ROLE_STRIPE_AERO,
      pos: [0.63, 0.515, 0.12],
      rot: [0.03, -0.12, 0.06],
    },
    {
      geo: mirrorPodL,
      role: ROLE_STRIPE_AERO,
      pos: [-0.52, 0.625, -0.44],
      rot: [0, 0.14, 0],
    },
    {
      geo: mirrorPodR,
      role: ROLE_STRIPE_AERO,
      pos: [0.52, 0.625, -0.44],
      rot: [0, -0.14, 0],
    },
    { geo: frontEndplateL, role: ROLE_STRIPE_AERO, pos: [-0.98, 0, 0] },
    { geo: frontEndplateR, role: ROLE_STRIPE_AERO, pos: [0.98, 0, 0] },
    { geo: rearEndplateL, role: ROLE_PRIMARY, pos: [-0.62, 0, 0] },
    { geo: rearEndplateR, role: ROLE_PRIMARY, pos: [0.62, 0, 0] },
    // Front wing upper cascade flap (takes racing stripe accent)
    {
      geo: new THREE.BoxGeometry(1.90, 0.032, 0.17),
      role: ROLE_STRIPE_CENTER,
      pos: [0, 0.23, -2.30],
      rot: [0.24, 0, 0],
    },
  ];

  // --- CARBON AERO, FLOOR, DIFFUSER, WISHBONES, TITANIUM HALO, HELMET ---
  const aeroTrimParts: PartSpec[] = [];

  // Venturi floor plank & sculpted floor edges
  aeroTrimParts.push(
    {
      geo: new THREE.BoxGeometry(1.66, 0.055, 3.18),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0, 0.15, 0.24],
    },
    // Floor edge aero winglets
    {
      geo: new THREE.BoxGeometry(0.05, 0.09, 2.32),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [-0.84, 0.19, 0.20],
    },
    {
      geo: new THREE.BoxGeometry(0.05, 0.09, 2.32),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0.84, 0.19, 0.20],
    },
    // Rear diffuser tunnel ramp + 4 vertical diffuser strakes
    {
      geo: new THREE.BoxGeometry(1.06, 0.18, 0.52),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0, 0.20, 1.92],
      rot: [-0.26, 0, 0],
    }
  );
  for (const sx of [-0.42, -0.16, 0.16, 0.42]) {
    aeroTrimParts.push({
      geo: new THREE.BoxGeometry(0.03, 0.17, 0.46),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [sx, 0.21, 1.95],
    });
  }

  // Multi-element Front Wing mainplane + mid flap + twin nose mounting pylons
  aeroTrimParts.push(
    {
      geo: new THREE.BoxGeometry(1.98, 0.042, 0.34),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0, 0.145, -2.44],
      rot: [0.05, 0, 0],
    },
    {
      geo: new THREE.BoxGeometry(1.92, 0.032, 0.19),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0, 0.19, -2.37],
      rot: [0.15, 0, 0],
    },
    {
      geo: new THREE.BoxGeometry(0.038, 0.16, 0.24),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [-0.09, 0.21, -2.32],
    },
    {
      geo: new THREE.BoxGeometry(0.038, 0.16, 0.24),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0.09, 0.21, -2.32],
    }
  );

  // Recessed dark sidepod radiator intakes & airbox intake aperture
  aeroTrimParts.push(
    {
      geo: new THREE.BoxGeometry(0.46, 0.20, 0.08),
      role: ROLE_FIXED_CARBON,
      color: _tmpVisor,
      pos: [-0.56, 0.40, -0.78],
    },
    {
      geo: new THREE.BoxGeometry(0.46, 0.20, 0.08),
      role: ROLE_FIXED_CARBON,
      color: _tmpVisor,
      pos: [0.56, 0.40, -0.78],
    },
    {
      geo: new THREE.BoxGeometry(0.22, 0.16, 0.10),
      role: ROLE_FIXED_CARBON,
      color: _tmpVisor,
      pos: [0, 0.78, 0.20],
    },
    // Cockpit recess tub interior
    {
      geo: new THREE.BoxGeometry(0.44, 0.12, 0.88),
      role: ROLE_FIXED_CARBON,
      color: _tmpVisor,
      pos: [0, 0.56, -0.18],
    }
  );

  // Rear Wing twin swan-neck pylons + mainplane + beam wing
  aeroTrimParts.push(
    {
      geo: new THREE.BoxGeometry(0.036, 0.48, 0.26),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [-0.14, 0.68, 1.94],
      rot: [0.14, 0, 0],
    },
    {
      geo: new THREE.BoxGeometry(0.036, 0.48, 0.26),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0.14, 0.68, 1.94],
      rot: [0.14, 0, 0],
    },
    {
      geo: new THREE.BoxGeometry(1.24, 0.048, 0.30),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0, 0.86, 1.98],
      rot: [-0.14, 0, 0],
    },
    // Lower beam wing
    {
      geo: new THREE.BoxGeometry(1.10, 0.038, 0.20),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
      pos: [0, 0.54, 1.98],
      rot: [-0.18, 0, 0],
    }
  );

  // Articulated double-wishbone suspension A-arms (front & rear, upper & lower)
  const fl = WHEEL_LOCAL_OFFSETS[0];
  const fr = WHEEL_LOCAL_OFFSETS[1];
  const rl = WHEEL_LOCAL_OFFSETS[2];
  const rr = WHEEL_LOCAL_OFFSETS[3];

  const wishboneSegments: readonly (readonly [
    readonly [number, number, number],
    readonly [number, number, number],
  ])[] = [
    // Front Left upper & lower A-arms + pushrod
    [[-0.20, 0.44, -1.32], [fl.x + 0.14, 0.44, fl.z]],
    [[-0.17, 0.43, -1.78], [fl.x + 0.14, 0.44, fl.z]],
    [[-0.22, 0.26, -1.36], [fl.x + 0.14, 0.26, fl.z]],
    [[-0.18, 0.26, -1.76], [fl.x + 0.14, 0.26, fl.z]],
    // Front Right upper & lower A-arms
    [[0.20, 0.44, -1.32], [fr.x - 0.14, 0.44, fr.z]],
    [[0.17, 0.43, -1.78], [fr.x - 0.14, 0.44, fr.z]],
    [[0.22, 0.26, -1.36], [fr.x - 0.14, 0.26, fr.z]],
    [[0.18, 0.26, -1.76], [fr.x - 0.14, 0.26, fr.z]],
    // Rear Left upper & lower A-arms
    [[-0.22, 0.44, 1.18], [rl.x + 0.18, 0.44, rl.z]],
    [[-0.18, 0.42, 1.66], [rl.x + 0.18, 0.44, rl.z]],
    [[-0.22, 0.25, 1.22], [rl.x + 0.18, 0.26, rl.z]],
    [[-0.18, 0.25, 1.68], [rl.x + 0.18, 0.26, rl.z]],
    // Rear Right upper & lower A-arms
    [[0.22, 0.44, 1.18], [rr.x - 0.18, 0.44, rr.z]],
    [[0.18, 0.42, 1.66], [rr.x - 0.18, 0.44, rr.z]],
    [[0.22, 0.25, 1.22], [rr.x - 0.18, 0.26, rr.z]],
    [[0.18, 0.25, 1.68], [rr.x - 0.18, 0.26, rr.z]],
  ];

  for (const [a, b] of wishboneSegments) {
    aeroTrimParts.push({
      geo: createSuspensionStrut(a, b, 0.017),
      role: ROLE_FIXED_CARBON,
      color: _tmpCarbon,
    });
  }

  // Sculpted Titanium Halo (curved TubeGeometry wishbone + central front pillar)
  const haloCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.26, 0.63, 0.18),
    new THREE.Vector3(-0.28, 0.78, -0.18),
    new THREE.Vector3(-0.15, 0.80, -0.50),
    new THREE.Vector3(0.0, 0.79, -0.58),
    new THREE.Vector3(0.15, 0.80, -0.50),
    new THREE.Vector3(0.28, 0.78, -0.18),
    new THREE.Vector3(0.26, 0.63, 0.18),
  ]);
  const haloTube = new THREE.TubeGeometry(haloCurve, 18, 0.028, 6, false);
  const haloPillar = createSuspensionStrut([0, 0.57, -0.70], [0, 0.79, -0.57], 0.024);

  // Overhead broadcast T-cam + rear central exhaust pipe
  const tCamStem = new THREE.BoxGeometry(0.036, 0.13, 0.07);
  const tCamBar = new THREE.BoxGeometry(0.32, 0.032, 0.055);
  const exhaustGeo = new THREE.CylinderGeometry(0.052, 0.058, 0.24, 10);
  exhaustGeo.rotateX(Math.PI / 2);

  aeroTrimParts.push(
    { geo: haloTube, role: ROLE_FIXED_TITANIUM, color: _tmpTitanium },
    { geo: haloPillar, role: ROLE_FIXED_TITANIUM, color: _tmpTitanium },
    { geo: tCamStem, role: ROLE_FIXED_CARBON, color: _tmpCarbon, pos: [0, 0.96, 0.42] },
    { geo: tCamBar, role: ROLE_FIXED_TITANIUM, color: _tmpTitanium, pos: [0, 1.03, 0.42] },
    { geo: exhaustGeo, role: ROLE_FIXED_TITANIUM, color: _tmpTitanium, pos: [0, 0.44, 2.02] }
  );

  // Sculpted Driver Helmet + Glossy Visor
  const helmetGeo = new THREE.SphereGeometry(0.145, 12, 10);
  helmetGeo.scale(0.95, 1.0, 1.12);
  const visorGeo = new THREE.SphereGeometry(
    0.149,
    10,
    6,
    -Math.PI * 0.82,
    Math.PI * 0.64,
    Math.PI * 0.30,
    Math.PI * 0.28
  );
  visorGeo.scale(0.96, 1.0, 1.13);

  aeroTrimParts.push(
    { geo: helmetGeo, role: ROLE_FIXED_HELMET, color: _tmpHelmet, pos: [0, 0.70, -0.08] },
    { geo: visorGeo, role: ROLE_FIXED_VISOR, color: _tmpVisor, pos: [0, 0.70, -0.09] }
  );

  return { paintedParts, aeroTrimParts };
}

function countGeometryTriangles(geo: THREE.BufferGeometry): number {
  return geo.index
    ? geo.index.count / 3
    : geo.attributes.position.count / 3;
}

// Optional .glb manifest cache so we never trigger repeated fetches or 404s
let cachedCarGlbUrlPromise: Promise<string | null> | null = null;

function resolveOptionalF1CarGlbUrl(): Promise<string | null> {
  if (cachedCarGlbUrlPromise) return cachedCarGlbUrlPromise;
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    cachedCarGlbUrlPromise = Promise.resolve(null);
    return cachedCarGlbUrlPromise;
  }
  cachedCarGlbUrlPromise = fetch('/assets/models/manifest.json')
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as { models?: Record<string, string> };
      const url = json?.models?.['f1-car'] ?? json?.models?.f1_car ?? null;
      return typeof url === 'string' && url.endsWith('.glb') ? url : null;
    })
    .catch(() => null);
  return cachedCarGlbUrlPromise;
}

/**
 * Builds the Phase 3 Sculpted PolyTrack+ Open-Wheel F1 Car with articulated socket pivots,
 * clearcoat `MeshPhysicalMaterial`, glowing inner brake discs, DRS wing, rear rain/brake LED,
 * and tight contact-shadow decal.
 */
export function buildF1Car(
  config: CarCosmeticConfig = DEFAULT_CAR_COSMETIC_CONFIG,
  options: F1CarBuildOptions
): F1CarVisual {
  const {
    castShadows,
    isSoftwareGl,
    isGhost = false,
    compact = false,
    forceContactShadow = false,
    tryGlbOverride = !compact && !isGhost,
  } = options;

  const cleanConfig = sanitizeCosmeticConfig(config);
  const root = new THREE.Group();
  root.name = 'F1CarRoot';

  const chassisVisual = new THREE.Group();
  chassisVisual.name = 'chassisVisual';
  root.add(chassisVisual);

  // Clean wheel socket pivots
  const steerFL = new THREE.Group();
  steerFL.name = 'steerFL';
  steerFL.position.set(
    WHEEL_LOCAL_OFFSETS[0].x,
    F1_WHEEL_RADIUS_M,
    WHEEL_LOCAL_OFFSETS[0].z
  );
  const wheelFL = new THREE.Group();
  wheelFL.name = 'wheelFL';
  steerFL.add(wheelFL);

  const steerFR = new THREE.Group();
  steerFR.name = 'steerFR';
  steerFR.position.set(
    WHEEL_LOCAL_OFFSETS[1].x,
    F1_WHEEL_RADIUS_M,
    WHEEL_LOCAL_OFFSETS[1].z
  );
  const wheelFR = new THREE.Group();
  wheelFR.name = 'wheelFR';
  steerFR.add(wheelFR);

  const wheelRL = new THREE.Group();
  wheelRL.name = 'wheelRL';
  wheelRL.position.set(
    WHEEL_LOCAL_OFFSETS[2].x,
    F1_WHEEL_RADIUS_M,
    WHEEL_LOCAL_OFFSETS[2].z
  );

  const wheelRR = new THREE.Group();
  wheelRR.name = 'wheelRR';
  wheelRR.position.set(
    WHEEL_LOCAL_OFFSETS[3].x,
    F1_WHEEL_RADIUS_M,
    WHEEL_LOCAL_OFFSETS[3].z
  );

  root.add(steerFL, steerFR, wheelRL, wheelRR);

  const { paintedParts, aeroTrimParts } = buildSculptedChassisParts();
  const finishParams = getFinishMaterialParams(cleanConfig.finish);
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  let triangleCount = 0;

  // Painted Body Material: MeshPhysicalMaterial with clearcoat: 0.85, clearcoatRoughness: 0.14
  const paintedBodyMaterial = isGhost
    ? new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.12,
        roughness: 0.36,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    : new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        metalness: finishParams.metalness,
        roughness: finishParams.roughness,
        clearcoat: finishParams.clearcoat,
        clearcoatRoughness: finishParams.clearcoatRoughness,
      });
  ownedMaterials.push(paintedBodyMaterial);

  let paintedBodyMesh: THREE.Mesh;
  let paintedRoleBuffer: Uint8Array;
  let aeroTrimMesh: THREE.Mesh | null = null;
  let drsFlap: THREE.Mesh | null = null;
  let drsFlapMat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial | null =
    null;
  let rearLightMat: THREE.MeshStandardMaterial | null = null;
  let boostFlame: THREE.Mesh | null = null;

  if (compact) {
    // Compact mode (AI bots & remote racers): weld entire sculpted chassis + DRS + rear lamp into 1 single draw call
    const combinedParts: PartSpec[] = [
      ...paintedParts,
      ...aeroTrimParts,
      {
        geo: new THREE.BoxGeometry(1.20, 0.042, 0.21),
        role: ROLE_STRIPE_CENTER,
        pos: [0, 0.99, 2.04],
        rot: [-0.26, 0, 0],
      },
      {
        geo: new THREE.BoxGeometry(0.11, 0.17, 0.055),
        role: ROLE_FIXED_CARBON,
        color: new THREE.Color('#FF2A24'),
        pos: [0, 0.38, 2.12],
      },
    ];
    const merged = mergeTaggedParts(combinedParts);
    paintChassisVertexColors(merged.geometry, merged.roles, cleanConfig);
    ownedGeometries.push(merged.geometry);
    paintedRoleBuffer = merged.roles;

    paintedBodyMesh = new THREE.Mesh(merged.geometry, paintedBodyMaterial);
    paintedBodyMesh.name = 'F1CompactChassis';
    paintedBodyMesh.castShadow = castShadows && !isGhost;
    paintedBodyMesh.receiveShadow = castShadows && !isGhost;
    triangleCount += countGeometryTriangles(merged.geometry);
    chassisVisual.add(paintedBodyMesh);
  } else {
    // Hero & Garage mode: separate clearcoat painted bodywork from satin carbon/titanium aero trim
    const mergedPaint = mergeTaggedParts(paintedParts);
    paintChassisVertexColors(mergedPaint.geometry, mergedPaint.roles, cleanConfig);
    ownedGeometries.push(mergedPaint.geometry);
    paintedRoleBuffer = mergedPaint.roles;

    paintedBodyMesh = new THREE.Mesh(mergedPaint.geometry, paintedBodyMaterial);
    paintedBodyMesh.name = 'F1PaintedBody';
    paintedBodyMesh.castShadow = castShadows && !isGhost;
    paintedBodyMesh.receiveShadow = castShadows && !isGhost;
    triangleCount += countGeometryTriangles(mergedPaint.geometry);
    chassisVisual.add(paintedBodyMesh);

    const mergedTrim = mergeTaggedParts(aeroTrimParts);
    // Tint driver helmet inside trim mesh according to paint preset
    const trimRoles = mergedTrim.roles;
    const trimPreset = getPaintPresetById(cleanConfig.paintId);
    const trimColAttr = mergedTrim.geometry.attributes
      .color as THREE.BufferAttribute;
    const trimArr = trimColAttr.array as Float32Array;
    _tmpHelmet.set(trimPreset.helmetHex);
    for (let i = 0; i < trimRoles.length; i++) {
      if (trimRoles[i] === ROLE_FIXED_HELMET) {
        trimArr[i * 3] = _tmpHelmet.r;
        trimArr[i * 3 + 1] = _tmpHelmet.g;
        trimArr[i * 3 + 2] = _tmpHelmet.b;
      }
    }
    trimColAttr.needsUpdate = true;
    ownedGeometries.push(mergedTrim.geometry);

    const trimMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.42,
      roughness: 0.44,
      transparent: isGhost,
      opacity: isGhost ? 0.34 : 1.0,
      depthWrite: !isGhost,
    });
    ownedMaterials.push(trimMat);

    aeroTrimMesh = new THREE.Mesh(mergedTrim.geometry, trimMat);
    aeroTrimMesh.name = 'F1CarbonAeroAndHalo';
    aeroTrimMesh.castShadow = false;
    aeroTrimMesh.receiveShadow = castShadows && !isGhost;
    triangleCount += countGeometryTriangles(mergedTrim.geometry);
    chassisVisual.add(aeroTrimMesh);

    // Articulated DRS Rear Wing Flap
    const drsGeo = new THREE.BoxGeometry(1.20, 0.042, 0.21);
    ownedGeometries.push(drsGeo);
    drsFlapMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(
        cleanConfig.stripeStyle === 'clean'
          ? cleanConfig.paintHex
          : cleanConfig.accentHex
      ),
      metalness: finishParams.metalness,
      roughness: finishParams.roughness,
      clearcoat: finishParams.clearcoat,
      clearcoatRoughness: finishParams.clearcoatRoughness,
    });
    ownedMaterials.push(drsFlapMat);

    drsFlap = new THREE.Mesh(drsGeo, drsFlapMat);
    drsFlap.name = 'F1DrsFlap';
    drsFlap.position.set(0, 0.99, 2.04);
    drsFlap.rotation.x = -0.26;
    triangleCount += countGeometryTriangles(drsGeo);
    chassisVisual.add(drsFlap);

    // Rear Rain / Brake Light LED Bar
    const rearLightGeo = new THREE.BoxGeometry(0.11, 0.17, 0.055);
    ownedGeometries.push(rearLightGeo);
    rearLightMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FF2A24'),
      emissive: new THREE.Color('#FF1E14'),
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.1,
    });
    ownedMaterials.push(rearLightMat);
    const rearLightMesh = new THREE.Mesh(rearLightGeo, rearLightMat);
    rearLightMesh.name = 'F1RearBrakeLed';
    rearLightMesh.position.set(0, 0.38, 2.12);
    triangleCount += countGeometryTriangles(rearLightGeo);
    chassisVisual.add(rearLightMesh);

    // Exhaust boost flame (hidden when not boosting -> 0 idle draw calls)
    const flameGeo = new THREE.ConeGeometry(0.11, 0.78, 6);
    flameGeo.rotateX(Math.PI / 2);
    ownedGeometries.push(flameGeo);
    const flameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FF9F2E'),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedMaterials.push(flameMat);
    boostFlame = new THREE.Mesh(flameGeo, flameMat);
    boostFlame.name = 'F1BoostFlame';
    boostFlame.position.set(0, 0.44, 2.52);
    boostFlame.visible = false;
    triangleCount += countGeometryTriangles(flameGeo);
    chassisVisual.add(boostFlame);
  }

  // Wheels + Glowing Inner Brake Discs
  const wheelMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.76,
    metalness: 0.22,
    transparent: isGhost,
    opacity: isGhost ? 0.32 : 1.0,
    depthWrite: !isGhost,
  });
  ownedMaterials.push(wheelMat);

  const wheelMeshes: THREE.Mesh[] = [];
  let wheelsInstanced: THREE.InstancedMesh | null = null;
  let brakeDiscsInstanced: THREE.InstancedMesh | null = null;
  let brakeDiscMat: THREE.MeshStandardMaterial | null = null;

  if (compact) {
    // 1 single InstancedMesh draw call for all 4 wheels on AI/remote cars
    const compactWheelGeo = buildF1WheelGeometry(
      cleanConfig.tireCompound,
      cleanConfig.rimStyle,
      false,
      14
    );
    ownedGeometries.push(compactWheelGeo);
    wheelsInstanced = new THREE.InstancedMesh(compactWheelGeo, wheelMat, 4);
    wheelsInstanced.name = 'F1CompactWheels';
    wheelsInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    wheelsInstanced.frustumCulled = false;
    triangleCount += countGeometryTriangles(compactWheelGeo) * 4;

    const wPos = new THREE.Vector3();
    const wQuat = new THREE.Quaternion();
    const wScale = new THREE.Vector3();
    const wMat = new THREE.Matrix4();
    for (let i = 0; i < 4; i++) {
      const isRear = i >= 2;
      const offset = WHEEL_LOCAL_OFFSETS[i];
      wPos.set(offset.x, F1_WHEEL_RADIUS_M, offset.z);
      wQuat.identity();
      wScale.set(isRear ? 1.24 : 1.0, 1.0, 1.0);
      wMat.compose(wPos, wQuat, wScale);
      wheelsInstanced.setMatrixAt(i, wMat);
    }
    wheelsInstanced.instanceMatrix.needsUpdate = true;
    root.add(wheelsInstanced);
  } else {
    // Hero & Garage mode: individual wheel meshes mounted inside clean socket pivots
    const frontWheelGeo = buildF1WheelGeometry(
      cleanConfig.tireCompound,
      cleanConfig.rimStyle,
      false,
      20
    );
    const rearWheelGeo = buildF1WheelGeometry(
      cleanConfig.tireCompound,
      cleanConfig.rimStyle,
      true,
      20
    );
    ownedGeometries.push(frontWheelGeo, rearWheelGeo);

    const socketsArr = [wheelFL, wheelFR, wheelRL, wheelRR];
    for (let i = 0; i < 4; i++) {
      const isRear = i >= 2;
      const wMesh = new THREE.Mesh(isRear ? rearWheelGeo : frontWheelGeo, wheelMat);
      wMesh.name = `F1WheelMesh_${i}`;
      wMesh.castShadow = false;
      wMesh.receiveShadow = castShadows && !isGhost;
      socketsArr[i].add(wMesh);
      wheelMeshes.push(wMesh);
      triangleCount += countGeometryTriangles(wMesh.geometry);
    }

    // 4 Glowing Inner Carbon-Ceramic Brake Discs batched into 1 single InstancedMesh draw call
    const discGeo = new THREE.CylinderGeometry(0.195, 0.195, 0.055, 16);
    discGeo.rotateZ(Math.PI / 2);
    ownedGeometries.push(discGeo);

    brakeDiscMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3A3E46'),
      emissive: new THREE.Color('#FF4508'),
      emissiveIntensity: 0.0,
      metalness: 0.72,
      roughness: 0.34,
    });
    ownedMaterials.push(brakeDiscMat);

    brakeDiscsInstanced = new THREE.InstancedMesh(discGeo, brakeDiscMat, 4);
    brakeDiscsInstanced.name = 'F1BrakeDiscs';
    brakeDiscsInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    brakeDiscsInstanced.frustumCulled = false;
    triangleCount += countGeometryTriangles(discGeo) * 4;

    const bPos = new THREE.Vector3();
    const bQuat = new THREE.Quaternion();
    const bScale = new THREE.Vector3(1, 1, 1);
    const bMat = new THREE.Matrix4();
    for (let i = 0; i < 4; i++) {
      const offset = WHEEL_LOCAL_OFFSETS[i];
      const insetX = offset.x < 0 ? 0.12 : -0.12;
      bPos.set(offset.x + insetX, F1_WHEEL_RADIUS_M, offset.z);
      bMat.compose(bPos, bQuat, bScale);
      brakeDiscsInstanced.setMatrixAt(i, bMat);
    }
    brakeDiscsInstanced.instanceMatrix.needsUpdate = true;
    root.add(brakeDiscsInstanced);
  }

  // Tight soft contact-shadow decal right beneath the floor plank (grounded on every tier & Garage)
  let contactShadow: THREE.Mesh | null = null;
  if (!isGhost && !compact) {
    const shadowGeo = new THREE.PlaneGeometry(2.45, 5.05);
    ownedGeometries.push(shadowGeo);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: castShadows && !forceContactShadow ? 0.34 : castShadows ? 0.44 : 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    ownedMaterials.push(shadowMat);
    contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.name = 'F1ContactShadow';
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.028, -0.14);
    triangleCount += 2;
    root.add(contactShadow);
  }

  // Optional .glb model hook (only fetches GLTFLoader dynamically when manifest specifies f1-car)
  if (tryGlbOverride) {
    void resolveOptionalF1CarGlbUrl().then(async (glbUrl) => {
      if (!glbUrl) return;
      try {
        const { GLTFLoader } = await import(
          'three/addons/loaders/GLTFLoader.js'
        );
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(glbUrl);
        if (!gltf?.scene || !root.parent) return;
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxLen = Math.max(0.01, size.z, size.x);
        const normScale = 4.82 / maxLen;
        gltf.scene.scale.setScalar(normScale);
        paintedBodyMesh.visible = false;
        if (aeroTrimMesh) aeroTrimMesh.visible = false;
        chassisVisual.add(gltf.scene);
      } catch {
        // Keep sculpted procedural F1 chassis silently on any loader error
      }
    });
  }

  const visual: F1CarVisual = {
    root,
    sockets: {
      chassisVisual,
      steerFL,
      steerFR,
      wheelFL,
      wheelFR,
      wheelRL,
      wheelRR,
    },
    paintedBodyMesh,
    paintedBodyMaterial,
    paintedRoleBuffer,
    aeroTrimMesh,
    wheelMeshes,
    wheelsInstanced,
    brakeDiscsInstanced,
    brakeDiscMat,
    drsFlap,
    drsFlapMat,
    rearLightMat,
    boostFlame,
    contactShadow,
    triangleCount: Math.round(triangleCount),
    dimensionsMeters: {
      length: 4.84,
      width: 2.0,
      height: 1.05,
    },
    isCompact: compact,
    isGhost,
    isSoftwareGl,
    activeConfig: cleanConfig,
    visualPitchRad: 0,
    visualRollRad: 0,
    visualHeaveM: 0,
    dispose: () => {
      for (const g of ownedGeometries) {
        g.dispose();
      }
      for (const m of ownedMaterials) {
        m.dispose();
      }
    },
  };

  return visual;
}

/**
 * Applies cosmetic customization live to an existing `F1CarVisual` (used in Photo-Studio Garage
 * and when refreshing livery in Track) cleanly disposing replaced wheel geometries.
 */
export function applyCarCosmeticConfig(
  visual: F1CarVisual,
  nextConfig: CarCosmeticConfig
): void {
  const clean = sanitizeCosmeticConfig(nextConfig);
  const prev = visual.activeConfig;
  visual.activeConfig = clean;

  // 1. Update painted bodywork vertex colors (paint + livery stripe style)
  paintChassisVertexColors(
    visual.paintedBodyMesh.geometry,
    visual.paintedRoleBuffer,
    clean
  );

  // 2. Update MeshPhysicalMaterial finish PBR parameters
  if (visual.paintedBodyMaterial instanceof THREE.MeshPhysicalMaterial) {
    const p = getFinishMaterialParams(clean.finish);
    visual.paintedBodyMaterial.metalness = p.metalness;
    visual.paintedBodyMaterial.roughness = p.roughness;
    visual.paintedBodyMaterial.clearcoat = p.clearcoat;
    visual.paintedBodyMaterial.clearcoatRoughness = p.clearcoatRoughness;
    visual.paintedBodyMaterial.needsUpdate = true;
  }

  // 3. Update DRS flap accent color & finish
  if (visual.drsFlapMat) {
    visual.drsFlapMat.color.set(
      clean.stripeStyle === 'clean' ? clean.paintHex : clean.accentHex
    );
    if (visual.drsFlapMat instanceof THREE.MeshPhysicalMaterial) {
      const p = getFinishMaterialParams(clean.finish);
      visual.drsFlapMat.metalness = p.metalness;
      visual.drsFlapMat.roughness = p.roughness;
      visual.drsFlapMat.clearcoat = p.clearcoat;
      visual.drsFlapMat.clearcoatRoughness = p.clearcoatRoughness;
    }
  }

  // 4. Rebuild wheel geometries only if tire compound or rim style changed
  if (
    prev.tireCompound !== clean.tireCompound ||
    prev.rimStyle !== clean.rimStyle
  ) {
    if (visual.wheelsInstanced) {
      const oldGeo = visual.wheelsInstanced.geometry;
      visual.wheelsInstanced.geometry = buildF1WheelGeometry(
        clean.tireCompound,
        clean.rimStyle,
        false,
        14
      );
      oldGeo.dispose();
    } else if (visual.wheelMeshes.length === 4) {
      const oldFront = visual.wheelMeshes[0].geometry;
      const oldRear = visual.wheelMeshes[2].geometry;
      const nextFront = buildF1WheelGeometry(
        clean.tireCompound,
        clean.rimStyle,
        false,
        20
      );
      const nextRear = buildF1WheelGeometry(
        clean.tireCompound,
        clean.rimStyle,
        true,
        20
      );
      visual.wheelMeshes[0].geometry = nextFront;
      visual.wheelMeshes[1].geometry = nextFront;
      visual.wheelMeshes[2].geometry = nextRear;
      visual.wheelMeshes[3].geometry = nextRear;
      oldFront.dispose();
      oldRear.dispose();
    }
  }
}

// Pre-allocated scratch math objects (ZERO per-frame heap allocations)
const _wPos = new THREE.Vector3();
const _wEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _wQuat = new THREE.Quaternion();
const _wScale = new THREE.Vector3();
const _wMat = new THREE.Matrix4();

/**
 * Updates dynamic F1 car visuals every frame with zero heap allocations:
 * - Articulated steering knuckles (`steerFL`, `steerFR`)
 * - Exact wheel angular spin (`wheelFL`, `wheelFR`, `wheelRL`, `wheelRR`)
 * - Suspension compression heave + chassis pitch/roll weight transfer
 * - Glowing carbon-ceramic brake discs (emissive driven by braking force × speed)
 * - Rear rain/brake LED intensity, DRS flap angle, and exhaust boost flame
 */
export function updateF1CarVisual(
  visual: F1CarVisual,
  params: F1CarVisualUpdateParams
): void {
  const dt = Math.min(0.05, Math.max(0.0001, params.dt));
  const damp = 1 - Math.exp(-12 * dt);

  // 1. Dynamic chassis pitch/roll weight transfer (zero allocations)
  const brakeForce =
    params.brakeForce !== undefined
      ? params.brakeForce
      : params.braking
        ? 1
        : 0;
  const targetPitch =
    params.pitchRad !== undefined
      ? params.pitchRad
      : (params.braking ? -0.022 * brakeForce : params.boosting ? 0.016 : 0);
  const steerAvg =
    ((params.wheelSteerRad[0] ?? 0) + (params.wheelSteerRad[1] ?? 0)) * 0.5;
  const speedNorm = Math.min(1, params.speedMps / 65);
  const targetRoll =
    params.rollRad !== undefined
      ? params.rollRad
      : -steerAvg * speedNorm * 0.075;

  const avgComp =
    ((params.wheelCompression[0] ?? 0.35) +
      (params.wheelCompression[1] ?? 0.35) +
      (params.wheelCompression[2] ?? 0.35) +
      (params.wheelCompression[3] ?? 0.35)) *
    0.25;
  const targetHeave = (avgComp - 0.35) * 0.08;

  visual.visualPitchRad += (targetPitch - visual.visualPitchRad) * damp;
  visual.visualRollRad += (targetRoll - visual.visualRollRad) * damp;
  visual.visualHeaveM += (targetHeave - visual.visualHeaveM) * damp;

  visual.sockets.chassisVisual.position.y = visual.visualHeaveM;
  visual.sockets.chassisVisual.rotation.x = visual.visualPitchRad;
  visual.sockets.chassisVisual.rotation.z = visual.visualRollRad;

  // 2. Update Wheels & Steering Pivots
  if (visual.wheelsInstanced) {
    for (let i = 0; i < 4; i++) {
      const isRear = i >= 2;
      const offset = WHEEL_LOCAL_OFFSETS[i];
      _wPos.set(
        offset.x,
        F1_WHEEL_RADIUS_M + ((params.wheelCompression[i] ?? 0.35) - 0.35) * 0.12,
        offset.z
      );
      _wEuler.set(
        params.wheelSpinRad[i] ?? 0,
        i < 2 ? (params.wheelSteerRad[i] ?? 0) : 0,
        0,
        'YXZ'
      );
      _wQuat.setFromEuler(_wEuler);
      _wScale.set(isRear ? 1.24 : 1.0, 1.0, 1.0);
      _wMat.compose(_wPos, _wQuat, _wScale);
      visual.wheelsInstanced.setMatrixAt(i, _wMat);
    }
    visual.wheelsInstanced.instanceMatrix.needsUpdate = true;
  } else {
    const comp0 = ((params.wheelCompression[0] ?? 0.35) - 0.35) * 0.12;
    const comp1 = ((params.wheelCompression[1] ?? 0.35) - 0.35) * 0.12;
    const comp2 = ((params.wheelCompression[2] ?? 0.35) - 0.35) * 0.12;
    const comp3 = ((params.wheelCompression[3] ?? 0.35) - 0.35) * 0.12;

    visual.sockets.steerFL.position.y = F1_WHEEL_RADIUS_M + comp0;
    visual.sockets.steerFR.position.y = F1_WHEEL_RADIUS_M + comp1;
    visual.sockets.wheelRL.position.y = F1_WHEEL_RADIUS_M + comp2;
    visual.sockets.wheelRR.position.y = F1_WHEEL_RADIUS_M + comp3;

    visual.sockets.steerFL.rotation.y = params.wheelSteerRad[0] ?? 0;
    visual.sockets.steerFR.rotation.y = params.wheelSteerRad[1] ?? 0;

    visual.sockets.wheelFL.rotation.x = params.wheelSpinRad[0] ?? 0;
    visual.sockets.wheelFR.rotation.x = params.wheelSpinRad[1] ?? 0;
    visual.sockets.wheelRL.rotation.x = params.wheelSpinRad[2] ?? 0;
    visual.sockets.wheelRR.rotation.x = params.wheelSpinRad[3] ?? 0;

    // Sync inner glowing brake discs with knuckle steering & suspension heave
    if (visual.brakeDiscsInstanced) {
      _wScale.set(1, 1, 1);
      for (let i = 0; i < 4; i++) {
        const offset = WHEEL_LOCAL_OFFSETS[i];
        const compY = ((params.wheelCompression[i] ?? 0.35) - 0.35) * 0.12;
        const insetX = offset.x < 0 ? 0.12 : -0.12;
        _wPos.set(offset.x + insetX, F1_WHEEL_RADIUS_M + compY, offset.z);
        _wEuler.set(0, i < 2 ? (params.wheelSteerRad[i] ?? 0) : 0, 0, 'YXZ');
        _wQuat.setFromEuler(_wEuler);
        _wMat.compose(_wPos, _wQuat, _wScale);
        visual.brakeDiscsInstanced.setMatrixAt(i, _wMat);
      }
      visual.brakeDiscsInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  // 3. Glowing Brake Discs (emissive intensity driven smoothly by braking force × speed)
  if (visual.brakeDiscMat) {
    const heatTarget =
      params.braking && params.speedMps > 6
        ? Math.min(3.2, brakeForce * (0.65 + params.speedMps * 0.048))
        : 0;
    const rate = heatTarget > visual.brakeDiscMat.emissiveIntensity ? 11 : 3.2;
    visual.brakeDiscMat.emissiveIntensity +=
      (heatTarget - visual.brakeDiscMat.emissiveIntensity) *
      Math.min(1, dt * rate);
  }

  // 4. DRS upper flap opens flat when boosting
  if (visual.drsFlap) {
    const targetDrsRot = params.boosting ? -0.04 : -0.26;
    visual.drsFlap.rotation.x +=
      (targetDrsRot - visual.drsFlap.rotation.x) * Math.min(1, dt * 14);
  }

  // 5. Rear rain / brake light LED bar
  if (visual.rearLightMat) {
    const targetLed = params.braking ? 3.4 : 0.75;
    visual.rearLightMat.emissiveIntensity +=
      (targetLed - visual.rearLightMat.emissiveIntensity) * Math.min(1, dt * 16);
  }

  // 6. Exhaust boost flame
  if (visual.boostFlame) {
    const flameMat = visual.boostFlame.material as THREE.MeshBasicMaterial;
    const targetOpacity = params.boosting ? 0.82 : 0.0;
    flameMat.opacity +=
      (targetOpacity - flameMat.opacity) * Math.min(1, dt * 18);
    visual.boostFlame.visible = flameMat.opacity > 0.03;
    if (visual.boostFlame.visible) {
      const pulse = 0.86 + Math.sin(performance.now() * 0.042) * 0.16;
      visual.boostFlame.scale.set(1, 1, pulse);
    }
  }
}
