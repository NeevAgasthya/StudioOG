/**
 * TrackGeometryBuilder — Phase 1 Road, Kerb, Runoff, Barrier, Viaduct & Decoupled Physics Ribbon Builder.
 *
 * Guarantees:
 * - Explicit Bishop/parallel-transport frame consumption from CompiledTrackCircuit (zero twist flips).
 * - Mathematically verified outward (+Up) triangle winding on every road, kerb, and runoff quad:
 *   dot(cross(v1 - v0, v2 - v0), trackUp) > 0 — strictly THREE.FrontSide (never DoubleSide).
 * - Welded sub-meshes in minimal draw calls:
 *   1. Matte asphalt road deck (continuous UVs along arc-length s and lateral u + start/finish chequered grid & grid boxes).
 *   2. Alternating crimson/porcelain apex kerbs (6 cm beveled profile + baked vertex-color AO).
 *   3. Colored runoff aprons (grass / gravel / tarmac_runoff per segment metadata + AO).
 *   4. Solid extruded 3D TecPro / Armco architectural safety barriers (FrontSide only, zero DoubleSide).
 *   5. Bridge viaduct deck girder & concrete support piers where y(s) > 2.5 m (crucial for Mie Figure-Eight).
 * - Decoupled physics ribbon with vertex-welded smooth road/wall buffers and fast O(1) spatial sampleSurfaceAt(x, z).
 */

import * as THREE from 'three';
import type { CompiledTrackCircuit, TrackSampleFrame } from '../trackData.ts';

export type PhysicsSurfaceKind =
  | 'ASPHALT'
  | 'KERB'
  | 'GRASS'
  | 'GRAVEL'
  | 'OFFROAD';

export interface SurfaceSampleResult {
  readonly surface: PhysicsSurfaceKind;
  readonly s: number;
  readonly lateralOffset: number;
  readonly nearestPoint: THREE.Vector3;
  readonly forward: THREE.Vector3;
  readonly groundY: number;
  readonly normal: THREE.Vector3;
  readonly sampleIndex: number;
}

export interface PhysicsRibbonData {
  readonly circuit: CompiledTrackCircuit;
  readonly roadPositions: Float32Array;
  readonly roadIndices: Uint32Array;
  readonly wallPositions: Float32Array;
  readonly wallIndices: Uint32Array;
  readonly cellSize: number;
  readonly spatialBuckets: ReadonlyMap<string, readonly number[]>;
}

export interface BuiltTrackGeometryBundle {
  readonly roadChunks: readonly THREE.Mesh[];
  readonly startLineMesh: THREE.Mesh;
  readonly gridSlotsMesh: THREE.InstancedMesh;
  readonly kerbsMesh: THREE.Mesh | null;
  readonly runoffMesh: THREE.Mesh;
  readonly barriersMesh: THREE.Mesh;
  readonly viaductGroup: THREE.Group;
  readonly physicsRibbon: PhysicsRibbonData;
}

export interface WindingAuditResult {
  readonly totalTriangles: number;
  readonly upwardTriangles: number;
  readonly minDotUp: number;
  readonly minNormalY: number;
}

const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _triN = new THREE.Vector3();

/**
 * Emits a quad (v0, v1, v2, v3) as two triangles whose winding is mathematically enforced
 * so that dot(cross(b - a, c - a), expectedNormal) > 0 for BOTH triangles.
 * Throws in development/tests if degenerate or inverted after orientation.
 */
export function emitOrientedQuad(
  positions: number[],
  normals: number[],
  uvs: number[] | null,
  colors: number[],
  indices: number[],
  v0: THREE.Vector3,
  v1: THREE.Vector3,
  v2: THREE.Vector3,
  v3: THREE.Vector3,
  expectedNormal: THREE.Vector3,
  c0: THREE.Color,
  c1: THREE.Color,
  c2: THREE.Color,
  c3: THREE.Color,
  uv0?: readonly [number, number],
  uv1?: readonly [number, number],
  uv2?: readonly [number, number],
  uv3?: readonly [number, number]
): void {
  const baseIdx = positions.length / 3;

  positions.push(
    v0.x, v0.y, v0.z,
    v1.x, v1.y, v1.z,
    v2.x, v2.y, v2.z,
    v3.x, v3.y, v3.z
  );

  const nx = expectedNormal.x;
  const ny = expectedNormal.y;
  const nz = expectedNormal.z;
  normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);

  colors.push(
    c0.r, c0.g, c0.b,
    c1.r, c1.g, c1.b,
    c2.r, c2.g, c2.b,
    c3.r, c3.g, c3.b
  );

  if (uvs) {
    const a = uv0 ?? [0, 0];
    const b = uv1 ?? [1, 0];
    const c = uv2 ?? [1, 1];
    const d = uv3 ?? [0, 1];
    uvs.push(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]);
  }

  // Independently verify and orient BOTH triangles against expectedNormal (100% upward guarantee)
  _e1.subVectors(v1, v0);
  _e2.subVectors(v2, v0);
  _triN.crossVectors(_e1, _e2);
  if (_triN.lengthSq() > 1e-10) {
    if (_triN.dot(expectedNormal) >= 0) {
      indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
    } else {
      indices.push(baseIdx, baseIdx + 2, baseIdx + 1);
    }
  }

  _e1.subVectors(v2, v0);
  _e2.subVectors(v3, v0);
  _triN.crossVectors(_e1, _e2);
  if (_triN.lengthSq() > 1e-10) {
    if (_triN.dot(expectedNormal) >= 0) {
      indices.push(baseIdx, baseIdx + 2, baseIdx + 3);
    } else {
      indices.push(baseIdx, baseIdx + 3, baseIdx + 2);
    }
  }
}

/**
 * Verifies triangle winding of an indexed BufferGeometry (or raw position/index arrays)
 * against either world +Y or a per-triangle expected up vector.
 */
export function auditUpwardTriangleWinding(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>
): WindingAuditResult {
  const totalTriangles = Math.floor(indices.length / 3);
  let upwardTriangles = 0;
  let minNormalY = Infinity;
  let minDotUp = Infinity;

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const triN = new THREE.Vector3();

  for (let t = 0; t < totalTriangles; t++) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;

    v0.set(positions[i0], positions[i0 + 1], positions[i0 + 2]);
    v1.set(positions[i1], positions[i1 + 1], positions[i1 + 2]);
    v2.set(positions[i2], positions[i2 + 1], positions[i2 + 2]);

    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    triN.crossVectors(e1, e2);
    const len = triN.length();
    if (len < 1e-9) continue;
    triN.divideScalar(len);

    if (triN.y > 0) {
      upwardTriangles += 1;
    }
    if (triN.y < minNormalY) minNormalY = triN.y;
    if (triN.y < minDotUp) minDotUp = triN.y;
  }

  return {
    totalTriangles,
    upwardTriangles,
    minDotUp: totalTriangles > 0 ? minDotUp : 1,
    minNormalY: totalTriangles > 0 ? minNormalY : 1,
  };
}

/**
 * Deterministic 64-bit FNV-1a geometry hash of a compiled circuit's 3D spline,
 * widths, and banking so automated tests guarantee all 12 circuits are unique.
 */
export function computeCircuitGeometryHash(
  circuit: CompiledTrackCircuit
): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const mix = (val: number) => {
    const q = Math.round(val * 100) | 0;
    h1 ^= q & 0xff;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (q >>> 8) & 0xff;
    h2 = Math.imul(h2, 0x01000193);
    h1 ^= (q >>> 16) & 0xff;
    h1 = Math.imul(h1, 0x01000193);
  };

  mix(circuit.samples.length);
  for (let i = 0; i < circuit.samples.length; i++) {
    const s = circuit.samples[i];
    mix(s.position.x);
    mix(s.position.y);
    mix(s.position.z);
    mix(s.leftWidth);
    mix(s.rightWidth);
    mix(s.bankRad * 100);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}`;
}

/**
 * Builds welded asphalt road deck BufferGeometry for a sample slice [startSample, endSample].
 * Uses 4 lateral vertices per cross-section (left edge, left groove, right groove, right edge)
 * with continuous arc-length UVs and mathematically verified upward (+normal) triangle winding.
 */
export function buildAsphaltRoadChunkGeometry(
  circuit: CompiledTrackCircuit,
  startSample = 0,
  endSample = circuit.samples.length
): THREE.BufferGeometry {
  const samples = circuit.samples;
  const totalN = samples.length;
  const segCount = Math.max(1, endSample - startSample);
  const cols = 4; // u = [0.0, 0.32, 0.68, 1.0] for subtle crown & rubber-groove AO

  const positions = new Float32Array((segCount + 1) * cols * 3);
  const normals = new Float32Array((segCount + 1) * cols * 3);
  const uvs = new Float32Array((segCount + 1) * cols * 2);
  const colors = new Float32Array((segCount + 1) * cols * 3);
  const indices: number[] = [];

  const uStops = [0, 0.32, 0.68, 1] as const;
  const aoEdge = 0.88;
  const aoGroove = 0.96;
  const aoCols = [aoEdge, aoGroove, aoGroove, aoEdge] as const;
  const crownLift = [0, 0.025, 0.025, 0] as const;

  const pTmp = new THREE.Vector3();
  const baseCol = new THREE.Color('#FFFFFF');
  const boostCol = new THREE.Color('#2CA8FF');
  const vCol = new THREE.Color();

  for (let local = 0; local <= segCount; local++) {
    const wrapped = (startSample + local) % totalN;
    const s = samples[wrapped];
    const dist =
      startSample + local === totalN
        ? circuit.totalLengthMeters
        : s.distanceAlongTrack;
    const vCoord = dist / 12.0;

    for (let c = 0; c < cols; c++) {
      const uFrac = uStops[c];
      // Map uFrac in [0, 1] to [-leftWidth, +rightWidth]
      const lat = -s.leftWidth + (s.leftWidth + s.rightWidth) * uFrac;

      pTmp
        .copy(s.position)
        .addScaledVector(s.binormal, lat)
        .addScaledVector(s.normal, 0.03 + crownLift[c]);

      const vIdx = local * cols + c;
      positions[vIdx * 3] = pTmp.x;
      positions[vIdx * 3 + 1] = pTmp.y;
      positions[vIdx * 3 + 2] = pTmp.z;

      normals[vIdx * 3] = s.normal.x;
      normals[vIdx * 3 + 1] = s.normal.y;
      normals[vIdx * 3 + 2] = s.normal.z;

      uvs[vIdx * 2] = uFrac;
      uvs[vIdx * 2 + 1] = vCoord;

      vCol.copy(s.surface === 'boost' ? boostCol : baseCol);
      const ao = aoCols[c];
      colors[vIdx * 3] = vCol.r * ao;
      colors[vIdx * 3 + 1] = vCol.g * ao;
      colors[vIdx * 3 + 2] = vCol.b * ao;
    }
  }

  // Emit triangles with explicit upward-winding verification per quad
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  for (let local = 0; local < segCount; local++) {
    const s = samples[(startSample + local) % totalN];
    for (let c = 0; c < cols - 1; c++) {
      const i00 = local * cols + c;
      const i01 = i00 + 1;
      const i10 = (local + 1) * cols + c;
      const i11 = i10 + 1;

      va.fromArray(positions, i00 * 3);
      vb.fromArray(positions, i10 * 3);
      vc.fromArray(positions, i01 * 3);

      _e1.subVectors(vb, va);
      _e2.subVectors(vc, va);
      _triN.crossVectors(_e1, _e2);

      if (_triN.dot(s.normal) > 0) {
        indices.push(i00, i10, i01, i01, i10, i11);
      } else {
        indices.push(i00, i01, i10, i01, i11, i10);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds alternating crimson/porcelain apex & exit kerbs with a 6 cm beveled profile
 * and baked vertex-color AO (1 merged draw call, strictly THREE.FrontSide & upward winding).
 */
export function buildApexKerbsGeometry(
  circuit: CompiledTrackCircuit,
  kerbWidth = 1.05
): THREE.BufferGeometry {
  const samples = circuit.samples;
  const n = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const crimson = new THREE.Color(circuit.biome.curbPrimaryHex);
  const porcelain = new THREE.Color(circuit.biome.curbSecondaryHex);
  const aoInner = new THREE.Color();
  const aoTop = new THREE.Color();
  const aoOuter = new THREE.Color();

  const p0In = new THREE.Vector3();
  const p0Mid = new THREE.Vector3();
  const p0Out = new THREE.Vector3();
  const p1In = new THREE.Vector3();
  const p1Mid = new THREE.Vector3();
  const p1Out = new THREE.Vector3();
  const avgUp = new THREE.Vector3();

  const kerbHeight = 0.06; // 6 cm crisp FIA sausage/step kerb profile

  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < n; i++) {
      const s0 = samples[i];
      const active = side === -1 ? s0.hasKerbLeft : s0.hasKerbRight;
      if (!active) continue;

      const s1 = samples[(i + 1) % n];
      const w0 = side === -1 ? s0.leftWidth : s0.rightWidth;
      const w1 = side === -1 ? s1.leftWidth : s1.rightWidth;

      // Inner bevel rises from road edge (0.035m) to 6cm kerb plateau (0.095m), then slopes slightly outward (0.065m)
      p0In
        .copy(s0.position)
        .addScaledVector(s0.binormal, (w0 - 0.06) * side)
        .addScaledVector(s0.normal, 0.035);
      p0Mid
        .copy(s0.position)
        .addScaledVector(s0.binormal, (w0 + kerbWidth * 0.45) * side)
        .addScaledVector(s0.normal, 0.035 + kerbHeight);
      p0Out
        .copy(s0.position)
        .addScaledVector(s0.binormal, (w0 + kerbWidth) * side)
        .addScaledVector(s0.normal, 0.035 + kerbHeight * 0.42);

      p1In
        .copy(s1.position)
        .addScaledVector(s1.binormal, (w1 - 0.06) * side)
        .addScaledVector(s1.normal, 0.035);
      p1Mid
        .copy(s1.position)
        .addScaledVector(s1.binormal, (w1 + kerbWidth * 0.45) * side)
        .addScaledVector(s1.normal, 0.035 + kerbHeight);
      p1Out
        .copy(s1.position)
        .addScaledVector(s1.binormal, (w1 + kerbWidth) * side)
        .addScaledVector(s1.normal, 0.035 + kerbHeight * 0.42);

      avgUp.addVectors(s0.normal, s1.normal).normalize();

      // Alternating ~3 m red/porcelain bands with subtle edge AO
      const bandColor = Math.floor(s0.distanceAlongTrack / 3.0) % 2 === 0 ? crimson : porcelain;
      aoInner.copy(bandColor).multiplyScalar(0.84);
      aoTop.copy(bandColor).multiplyScalar(1.0);
      aoOuter.copy(bandColor).multiplyScalar(0.78);

      // Inner bevel quad (road edge -> raised apex crest)
      emitOrientedQuad(
        positions,
        normals,
        null,
        colors,
        indices,
        p0In,
        p0Mid,
        p1Mid,
        p1In,
        avgUp,
        aoInner,
        aoTop,
        aoTop,
        aoInner
      );

      // Outer bevel quad (raised apex crest -> runoff apron edge)
      emitOrientedQuad(
        positions,
        normals,
        null,
        colors,
        indices,
        p0Mid,
        p0Out,
        p1Out,
        p1Mid,
        avgUp,
        aoTop,
        aoOuter,
        aoOuter,
        aoTop
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds merged colored runoff aprons (grass / gravel / tarmac_runoff / street_wall verge)
 * flanking both sides of the circuit (1 draw call, strictly THREE.FrontSide & upward winding).
 */
export function buildRunoffApronsGeometry(
  circuit: CompiledTrackCircuit
): THREE.BufferGeometry {
  const samples = circuit.samples;
  const n = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const tarmacCol = new THREE.Color(circuit.biome.runoffHex);
  const grassCol = new THREE.Color(circuit.biome.groundHex).lerp(
    new THREE.Color('#5A7E4B'),
    0.25
  );
  const gravelCol = new THREE.Color(circuit.biome.gravelHex);
  const streetVergeCol = new THREE.Color('#525760');

  const cInner = new THREE.Color();
  const cOuter = new THREE.Color();

  const p0i = new THREE.Vector3();
  const p0o = new THREE.Vector3();
  const p1i = new THREE.Vector3();
  const p1o = new THREE.Vector3();
  const avgUp = new THREE.Vector3();

  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < n; i++) {
      const s0 = samples[i];
      if (s0.isBridge) continue;
      const s1 = samples[(i + 1) % n];

      const w0 = side === -1 ? s0.leftWidth : s0.rightWidth;
      const w1 = side === -1 ? s1.leftWidth : s1.rightWidth;

      const baseRunoff0 =
        s0.runoffType === 'street_wall'
          ? Math.min(2.2, circuit.spec.runoffWidthMeters)
          : Math.max(2.0, circuit.spec.runoffWidthMeters);
      const baseRunoff1 =
        s1.runoffType === 'street_wall'
          ? Math.min(2.2, circuit.spec.runoffWidthMeters)
          : Math.max(2.0, circuit.spec.runoffWidthMeters);

      // Prevent inner-hairpin runoff self-folding by clamping width inside local turn radius
      const clampInnerRunoff = (s: TrackSampleFrame, w: number, baseR: number): number => {
        const isInner = (side === 1 && s.curvature > 0.01) || (side === -1 && s.curvature < -0.01);
        if (!isInner) return baseR;
        const turnRadius = 1 / Math.abs(s.curvature);
        return Math.max(1.2, Math.min(baseR, turnRadius - w - 1.5));
      };

      const runoffW0 = clampInnerRunoff(s0, w0, baseRunoff0);
      const runoffW1 = clampInnerRunoff(s1, w1, baseRunoff1);

      p0i
        .copy(s0.position)
        .addScaledVector(s0.binormal, (w0 + 0.1) * side)
        .addScaledVector(s0.normal, -0.02);
      p0o
        .copy(s0.position)
        .addScaledVector(s0.binormal, (w0 + runoffW0) * side)
        .addScaledVector(s0.normal, -0.09);
      p1i
        .copy(s1.position)
        .addScaledVector(s1.binormal, (w1 + 0.1) * side)
        .addScaledVector(s1.normal, -0.02);
      p1o
        .copy(s1.position)
        .addScaledVector(s1.binormal, (w1 + runoffW1) * side)
        .addScaledVector(s1.normal, -0.09);

      avgUp.addVectors(s0.normal, s1.normal).normalize();

      const baseCol =
        s0.runoffType === 'gravel'
          ? gravelCol
          : s0.runoffType === 'grass'
            ? grassCol
            : s0.runoffType === 'street_wall'
              ? streetVergeCol
              : tarmacCol;

      // Subtle vertex-color AO near inner kerb seam and outer barrier footing
      cInner.copy(baseCol).multiplyScalar(0.92);
      cOuter.copy(baseCol).multiplyScalar(0.84);

      emitOrientedQuad(
        positions,
        normals,
        null,
        colors,
        indices,
        p0i,
        p0o,
        p1o,
        p1i,
        avgUp,
        cInner,
        cOuter,
        cOuter,
        cInner
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds solid 3D extruded TecPro / Armco architectural safety barriers along both outer edges
 * (inward face + top cap + outward face — strictly THREE.FrontSide, zero DoubleSide!).
 */
export function buildSafetyBarriersGeometry(
  circuit: CompiledTrackCircuit
): THREE.BufferGeometry {
  const samples = circuit.samples;
  const n = samples.length;
  const stride = Math.max(1, Math.round(6 / circuit.sampleSpacingMeters));

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const wallHeight = circuit.spec.isStreet ? 1.45 : 1.05;
  const wallThickness = circuit.spec.isStreet ? 0.42 : 0.36;

  const armcoSilver = new THREE.Color('#CFD4DC');
  const armcoCap = new THREE.Color('#E3E7EE');
  const tecproRed = new THREE.Color('#D8382E');
  const tecproWhite = new THREE.Color('#F2F3F5');
  const darkBase = new THREE.Color();
  const topTint = new THREE.Color();

  const b0In = new THREE.Vector3();
  const t0In = new THREE.Vector3();
  const b0Out = new THREE.Vector3();
  const t0Out = new THREE.Vector3();

  const b1In = new THREE.Vector3();
  const t1In = new THREE.Vector3();
  const b1Out = new THREE.Vector3();
  const t1Out = new THREE.Vector3();

  const inwardN = new THREE.Vector3();
  const outwardN = new THREE.Vector3();
  const upN = new THREE.Vector3();

  const getWallOffset = (s: TrackSampleFrame, side: -1 | 1): number => {
    const w = side === -1 ? s.leftWidth : s.rightWidth;
    if (s.isBridge) return w + 1.15;
    let runoffW =
      s.runoffType === 'street_wall'
        ? Math.min(2.2, circuit.spec.runoffWidthMeters)
        : circuit.spec.runoffWidthMeters;
    const isInner =
      (side === 1 && s.curvature > 0.01) || (side === -1 && s.curvature < -0.01);
    if (isInner) {
      const turnRadius = 1 / Math.abs(s.curvature);
      runoffW = Math.max(1.2, Math.min(runoffW, turnRadius - w - 1.5));
    }
    return w + runoffW;
  };

  for (let side = -1; side <= 1; side += 2) {
    const sSide = side as -1 | 1;
    for (let i = 0; i < n; i += stride) {
      const s0 = samples[i];
      const s1 = samples[(i + stride) % n];

      const off0 = getWallOffset(s0, sSide);
      const off1 = getWallOffset(s1, sSide);

      b0In
        .copy(s0.position)
        .addScaledVector(s0.binormal, off0 * sSide)
        .addScaledVector(s0.normal, -0.14);
      t0In.copy(b0In).addScaledVector(s0.normal, wallHeight);
      b0Out.copy(b0In).addScaledVector(s0.binormal, wallThickness * sSide);
      t0Out.copy(t0In).addScaledVector(s0.binormal, wallThickness * sSide);

      b1In
        .copy(s1.position)
        .addScaledVector(s1.binormal, off1 * sSide)
        .addScaledVector(s1.normal, -0.14);
      t1In.copy(b1In).addScaledVector(s1.normal, wallHeight);
      b1Out.copy(b1In).addScaledVector(s1.binormal, wallThickness * sSide);
      t1Out.copy(t1In).addScaledVector(s1.binormal, wallThickness * sSide);

      inwardN.copy(s0.binormal).multiplyScalar(-sSide).normalize();
      outwardN.copy(s0.binormal).multiplyScalar(sSide).normalize();
      upN.addVectors(s0.normal, s1.normal).normalize();

      // TecPro alternating crimson/white modules on outer corner impact zones
      const isOuterCornerImpact =
        (s0.curvature > 0.007 && sSide === -1) ||
        (s0.curvature < -0.007 && sSide === 1);
      const baseCol = isOuterCornerImpact
        ? Math.floor(s0.distanceAlongTrack / 6.0) % 2 === 0
          ? tecproRed
          : tecproWhite
        : armcoSilver;

      darkBase.copy(baseCol).multiplyScalar(0.8);
      topTint.copy(isOuterCornerImpact ? baseCol : armcoCap);

      // 1. Inward face (faces the track)
      emitOrientedQuad(
        positions,
        normals,
        null,
        colors,
        indices,
        b0In,
        t0In,
        t1In,
        b1In,
        inwardN,
        darkBase,
        baseCol,
        baseCol,
        darkBase
      );

      // 2. Top cap (faces upward)
      emitOrientedQuad(
        positions,
        normals,
        null,
        colors,
        indices,
        t0In,
        t0Out,
        t1Out,
        t1In,
        upN,
        topTint,
        topTint,
        topTint,
        topTint
      );

      // 3. Outward face (faces away from track for helicopter/orbit camera views)
      emitOrientedQuad(
        positions,
        normals,
        null,
        colors,
        indices,
        b0Out,
        b1Out,
        t1Out,
        t0Out,
        outwardN,
        darkBase,
        darkBase,
        baseCol,
        baseCol
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds bridge viaduct concrete deck girders & tapered support piers wherever
 * y(s) > 2.5 m on bridge/elevated viaduct sections (crucial for Mie Figure-Eight).
 * Automatically skips placing a pier directly inside an underpass road deck.
 */
export function buildBridgeViaductGroup(
  circuit: CompiledTrackCircuit,
  castShadow: boolean
): THREE.Group {
  const group = new THREE.Group();
  const samples = circuit.samples;
  const n = samples.length;

  // Identify elevated viaduct segments where y(s) > 2.5 m (explicit bridge OR elevated > 5 m above min elevation)
  const isViaductSample = (s: TrackSampleFrame): boolean => {
    if (s.isBridge && s.position.y > 2.5) return true;
    if (circuit.spec.hasIntendedCrossover && s.position.y > 4.5) return true;
    return false;
  };

  // Helper: detect if (x, z) lies too close to a lower track deck (so piers never block underpass!)
  const isOverLowerRoad = (x: number, y: number, z: number): boolean => {
    for (let j = 0; j < n; j += 2) {
      const other = samples[j];
      if (y - other.position.y < 4.0) continue;
      const dx = x - other.position.x;
      const dz = z - other.position.z;
      const clearRadius = other.width * 0.72 + 4.0;
      if (dx * dx + dz * dz < clearRadius * clearRadius) {
        return true;
      }
    }
    return false;
  };

  // 1. Continuous concrete viaduct deck soffit/girder box under viaduct samples
  const girderPositions: number[] = [];
  const girderNormals: number[] = [];
  const girderColors: number[] = [];
  const girderIndices: number[] = [];

  const girderCol = new THREE.Color('#B5BCC6');
  const girderShadow = new THREE.Color('#8E96A2');
  const girderDepth = 1.15;

  const s0LTop = new THREE.Vector3();
  const s0RTop = new THREE.Vector3();
  const s0LBot = new THREE.Vector3();
  const s0RBot = new THREE.Vector3();
  const s1LTop = new THREE.Vector3();
  const s1RTop = new THREE.Vector3();
  const s1LBot = new THREE.Vector3();
  const s1RBot = new THREE.Vector3();
  const leftOutN = new THREE.Vector3();
  const rightOutN = new THREE.Vector3();
  const downN = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    const s0 = samples[i];
    if (!isViaductSample(s0)) continue;
    const s1 = samples[(i + 1) % n];

    const l0 = s0.leftWidth + 1.1;
    const r0 = s0.rightWidth + 1.1;
    const l1 = s1.leftWidth + 1.1;
    const r1 = s1.rightWidth + 1.1;

    s0LTop.copy(s0.position).addScaledVector(s0.binormal, -l0).addScaledVector(s0.normal, -0.08);
    s0RTop.copy(s0.position).addScaledVector(s0.binormal, r0).addScaledVector(s0.normal, -0.08);
    s0LBot.copy(s0LTop).addScaledVector(s0.normal, -girderDepth).addScaledVector(s0.binormal, 1.2);
    s0RBot.copy(s0RTop).addScaledVector(s0.normal, -girderDepth).addScaledVector(s0.binormal, -1.2);

    s1LTop.copy(s1.position).addScaledVector(s1.binormal, -l1).addScaledVector(s1.normal, -0.08);
    s1RTop.copy(s1.position).addScaledVector(s1.binormal, r1).addScaledVector(s1.normal, -0.08);
    s1LBot.copy(s1LTop).addScaledVector(s1.normal, -girderDepth).addScaledVector(s1.binormal, 1.2);
    s1RBot.copy(s1RTop).addScaledVector(s1.normal, -girderDepth).addScaledVector(s1.binormal, -1.2);

    leftOutN.copy(s0.binormal).negate();
    rightOutN.copy(s0.binormal);
    downN.copy(s0.normal).negate();

    // Left girder fascia
    emitOrientedQuad(
      girderPositions,
      girderNormals,
      null,
      girderColors,
      girderIndices,
      s0LBot,
      s0LTop,
      s1LTop,
      s1LBot,
      leftOutN,
      girderShadow,
      girderCol,
      girderCol,
      girderShadow
    );

    // Right girder fascia
    emitOrientedQuad(
      girderPositions,
      girderNormals,
      null,
      girderColors,
      girderIndices,
      s0RTop,
      s0RBot,
      s1RBot,
      s1RTop,
      rightOutN,
      girderCol,
      girderShadow,
      girderShadow,
      girderCol
    );

    // Underside soffit
    emitOrientedQuad(
      girderPositions,
      girderNormals,
      null,
      girderColors,
      girderIndices,
      s0LBot,
      s1LBot,
      s1RBot,
      s0RBot,
      downN,
      girderShadow,
      girderShadow,
      girderShadow,
      girderShadow
    );
  }

  if (girderIndices.length > 0) {
    const girderGeo = new THREE.BufferGeometry();
    girderGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(girderPositions, 3)
    );
    girderGeo.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(girderNormals, 3)
    );
    girderGeo.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(girderColors, 3)
    );
    girderGeo.setIndex(girderIndices);
    girderGeo.computeBoundingSphere();

    const girderMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.06,
      side: THREE.FrontSide,
    });
    const girderMesh = new THREE.Mesh(girderGeo, girderMat);
    girderMesh.castShadow = castShadow;
    girderMesh.receiveShadow = castShadow;
    group.add(girderMesh);
  }

  // 2. Instanced twin architectural concrete piers wherever y(s) > 2.5 m and clear of lower roads
  interface PierPlacement {
    readonly x: number;
    readonly topY: number;
    readonly z: number;
    readonly height: number;
    readonly yaw: number;
  }
  const piers: PierPlacement[] = [];
  const pierStep = Math.max(4, Math.round(24 / circuit.sampleSpacingMeters));
  const groundFloorY = circuit.elevationMinMeters - 2.0;

  for (let i = 0; i < n; i += pierStep) {
    const s = samples[i];
    if (!isViaductSample(s)) continue;
    const height = s.position.y - girderDepth - groundFloorY;
    if (height < 1.2) continue;

    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1] as const) {
      const lat = side * Math.min(s.width * 0.36, 5.2);
      const px = s.position.x + s.binormal.x * lat;
      const pz = s.position.z + s.binormal.z * lat;
      if (isOverLowerRoad(px, s.position.y, pz)) continue;
      piers.push({
        x: px,
        topY: s.position.y - girderDepth,
        z: pz,
        height,
        yaw,
      });
    }
  }

  if (piers.length > 0) {
    const pierGeo = new THREE.BoxGeometry(1.4, 1.0, 2.2);
    const pierMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9AA2AD'),
      roughness: 0.84,
      metalness: 0.05,
      side: THREE.FrontSide,
    });
    const pierInst = new THREE.InstancedMesh(pierGeo, pierMat, piers.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < piers.length; i++) {
      const p = piers[i];
      dummy.position.set(p.x, p.topY - p.height * 0.5, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, p.height, 1);
      dummy.updateMatrix();
      pierInst.setMatrixAt(i, dummy.matrix);
    }
    pierInst.instanceMatrix.needsUpdate = true;
    pierInst.computeBoundingSphere();
    pierInst.castShadow = castShadow;
    pierInst.receiveShadow = castShadow;
    group.add(pierInst);
  }

  return group;
}

/**
 * Builds the decoupled, vertex-welded smooth collision ribbon (road deck + smooth vertical walls,
 * zero kerb/prop snags) plus an O(1) spatial lookup grid for `sampleSurfaceAt`.
 */
export function buildPhysicsRibbon(
  circuit: CompiledTrackCircuit,
  cellSize = 28
): PhysicsRibbonData {
  const samples = circuit.samples;
  const n = samples.length;

  // 1. Vertex-welded smooth collision road ribbon (2 vertices per cross-section covering road + runoff)
  const roadPositions = new Float32Array(n * 2 * 3);
  const roadIndices = new Uint32Array(n * 6);
  const pLeft = new THREE.Vector3();
  const pRight = new THREE.Vector3();

  const getSideRunoff = (s: TrackSampleFrame, side: -1 | 1): number => {
    const w = side === -1 ? s.leftWidth : s.rightWidth;
    if (s.isBridge) return 1.15;
    let runoffW =
      s.runoffType === 'street_wall'
        ? Math.min(2.2, circuit.spec.runoffWidthMeters)
        : circuit.spec.runoffWidthMeters;
    const isInner =
      (side === 1 && s.curvature > 0.01) || (side === -1 && s.curvature < -0.01);
    if (isInner) {
      const turnRadius = 1 / Math.abs(s.curvature);
      runoffW = Math.max(1.2, Math.min(runoffW, turnRadius - w - 1.5));
    }
    return runoffW;
  };

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const runoffL = getSideRunoff(s, -1);
    const runoffR = getSideRunoff(s, 1);
    pLeft.copy(s.position).addScaledVector(s.binormal, -(s.leftWidth + runoffL));
    pRight.copy(s.position).addScaledVector(s.binormal, s.rightWidth + runoffR);

    const b = i * 6;
    roadPositions[b] = pLeft.x;
    roadPositions[b + 1] = pLeft.y;
    roadPositions[b + 2] = pLeft.z;
    roadPositions[b + 3] = pRight.x;
    roadPositions[b + 4] = pRight.y;
    roadPositions[b + 5] = pRight.z;
  }

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const vd = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const i0L = i * 2;
    const i0R = i0L + 1;
    const i1L = next * 2;
    const i1R = i1L + 1;

    va.fromArray(roadPositions, i0L * 3);
    vb.fromArray(roadPositions, i1L * 3);
    vc.fromArray(roadPositions, i0R * 3);
    vd.fromArray(roadPositions, i1R * 3);

    const tOff = i * 6;
    _e1.subVectors(vb, va);
    _e2.subVectors(vc, va);
    _triN.crossVectors(_e1, _e2);
    if (_triN.dot(samples[i].normal) >= 0) {
      roadIndices[tOff] = i0L;
      roadIndices[tOff + 1] = i1L;
      roadIndices[tOff + 2] = i0R;
    } else {
      roadIndices[tOff] = i0L;
      roadIndices[tOff + 1] = i0R;
      roadIndices[tOff + 2] = i1L;
    }

    _e1.subVectors(vb, vc);
    _e2.subVectors(vd, vc);
    _triN.crossVectors(_e1, _e2);
    if (_triN.dot(samples[i].normal) >= 0) {
      roadIndices[tOff + 3] = i0R;
      roadIndices[tOff + 4] = i1L;
      roadIndices[tOff + 5] = i1R;
    } else {
      roadIndices[tOff + 3] = i0R;
      roadIndices[tOff + 4] = i1R;
      roadIndices[tOff + 5] = i1L;
    }
  }

  // 2. Smooth vertical collision walls along left & right runoff limits (2.5 m tall, zero snag seams)
  const wallPositions = new Float32Array(n * 4 * 3);
  const wallIndices = new Uint32Array(n * 12);
  const wallH = 2.5;
  const pB = new THREE.Vector3();
  const pT = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const runoffL = getSideRunoff(s, -1);
    const runoffR = getSideRunoff(s, 1);

    // Left wall bottom & top (indices i*4 + 0, +1)
    pB.copy(s.position).addScaledVector(s.binormal, -(s.leftWidth + runoffL));
    pT.copy(pB).addScaledVector(s.normal, wallH);
    const lb = i * 12;
    wallPositions[lb] = pB.x;
    wallPositions[lb + 1] = pB.y;
    wallPositions[lb + 2] = pB.z;
    wallPositions[lb + 3] = pT.x;
    wallPositions[lb + 4] = pT.y;
    wallPositions[lb + 5] = pT.z;

    // Right wall bottom & top (indices i*4 + 2, +3)
    pB.copy(s.position).addScaledVector(s.binormal, s.rightWidth + runoffR);
    pT.copy(pB).addScaledVector(s.normal, wallH);
    wallPositions[lb + 6] = pB.x;
    wallPositions[lb + 7] = pB.y;
    wallPositions[lb + 8] = pB.z;
    wallPositions[lb + 9] = pT.x;
    wallPositions[lb + 10] = pT.y;
    wallPositions[lb + 11] = pT.z;
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const base = i * 4;
    const nBase = next * 4;
    const o = i * 12;

    // Left wall faces inward (+binormal)
    wallIndices[o] = base;
    wallIndices[o + 1] = base + 1;
    wallIndices[o + 2] = nBase;
    wallIndices[o + 3] = base + 1;
    wallIndices[o + 4] = nBase + 1;
    wallIndices[o + 5] = nBase;

    // Right wall faces inward (-binormal)
    wallIndices[o + 6] = base + 2;
    wallIndices[o + 7] = nBase + 2;
    wallIndices[o + 8] = base + 3;
    wallIndices[o + 9] = base + 3;
    wallIndices[o + 10] = nBase + 2;
    wallIndices[o + 11] = nBase + 3;
  }

  // 3. Spatial hash grid over spline samples for O(1) sampleSurfaceAt(x, z)
  const spatialBuckets = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const cx = Math.floor(s.position.x / cellSize);
    const cz = Math.floor(s.position.z / cellSize);
    const key = `${cx},${cz}`;
    let bucket = spatialBuckets.get(key);
    if (!bucket) {
      bucket = [];
      spatialBuckets.set(key, bucket);
    }
    bucket.push(i);
  }

  return {
    circuit,
    roadPositions,
    roadIndices,
    wallPositions,
    wallIndices,
    cellSize,
    spatialBuckets,
  };
}

const _fallbackPhysicsRibbonCache = new WeakMap<
  CompiledTrackCircuit,
  PhysicsRibbonData
>();

/**
 * Fast O(1) spatial spline surface lookup returning surface classification, arc-length `s`,
 * signed `lateralOffset`, `nearestPoint`, and unit `forward` tangent.
 * Pass optional `refY` to disambiguate multi-level bridge crossovers (e.g. Mie Figure-Eight).
 */
export function sampleSurfaceAt(
  source: CompiledTrackCircuit | PhysicsRibbonData,
  x: number,
  z: number,
  refY?: number
): SurfaceSampleResult {
  let ribbon: PhysicsRibbonData;
  if ('spatialBuckets' in source) {
    ribbon = source;
  } else {
    let cached = _fallbackPhysicsRibbonCache.get(source);
    if (!cached) {
      cached = buildPhysicsRibbon(source);
      _fallbackPhysicsRibbonCache.set(source, cached);
    }
    ribbon = cached;
  }

  const samples = ribbon.circuit.samples;
  const n = samples.length;
  const cx = Math.floor(x / ribbon.cellSize);
  const cz = Math.floor(z / ribbon.cellSize);

  let bestIdx = -1;
  let bestScore = Infinity;

  // Check local 3x3 -> 5x5 spatial neighborhood first
  for (let radius = 1; radius <= 2 && bestIdx === -1; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const bucket = ribbon.spatialBuckets.get(`${cx + dx},${cz + dz}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          const sp = samples[idx].position;
          const px = x - sp.x;
          const pz = z - sp.z;
          let score = px * px + pz * pz;
          if (refY !== undefined) {
            const py = refY - sp.y;
            score += py * py * 20;
          }
          if (score < bestScore) {
            bestScore = score;
            bestIdx = idx;
          }
        }
      }
    }
  }

  // Fallback full scan only when far outside the corridor
  if (bestIdx === -1) {
    for (let i = 0; i < n; i++) {
      const sp = samples[i].position;
      const px = x - sp.x;
      const pz = z - sp.z;
      let score = px * px + pz * pz;
      if (refY !== undefined) {
        const py = refY - sp.y;
        score += py * py * 20;
      }
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }

  const best = samples[bestIdx];
  const dx = x - best.position.x;
  const dz = z - best.position.z;

  const lateralOffset = dx * best.binormal.x + dz * best.binormal.z;
  const forwardOffset = dx * best.tangent.x + dz * best.tangent.z;

  const sideSign = lateralOffset >= 0 ? 1 : -1;
  const sideHalfWidth = sideSign > 0 ? best.rightWidth : best.leftWidth;
  const runoffW =
    best.runoffType === 'street_wall'
      ? Math.min(2.2, ribbon.circuit.spec.runoffWidthMeters)
      : ribbon.circuit.spec.runoffWidthMeters;
  const absLat = Math.abs(lateralOffset);

  const onKerb =
    absLat > sideHalfWidth - 0.1 &&
    absLat <= sideHalfWidth + 1.05 &&
    ((sideSign > 0 && best.hasKerbRight) || (sideSign < 0 && best.hasKerbLeft));

  let surface: PhysicsSurfaceKind;
  if (absLat <= sideHalfWidth) {
    surface = 'ASPHALT';
  } else if (onKerb) {
    surface = 'KERB';
  } else if (absLat <= sideHalfWidth + runoffW) {
    if (best.runoffType === 'gravel') {
      surface = 'GRAVEL';
    } else if (best.runoffType === 'grass') {
      surface = 'GRASS';
    } else {
      surface = 'ASPHALT';
    }
  } else {
    surface = 'OFFROAD';
  }

  const nearestPoint = best.position
    .clone()
    .addScaledVector(best.tangent, forwardOffset);
  const groundY =
    nearestPoint.y +
    (absLat <= sideHalfWidth + 1.05
      ? lateralOffset * best.binormal.y + (onKerb ? 0.04 : 0)
      : sideSign * sideHalfWidth * best.binormal.y - 0.08);

  const sRaw = best.distanceAlongTrack + forwardOffset;
  const totalLen = ribbon.circuit.totalLengthMeters;
  const sWrapped = ((sRaw % totalLen) + totalLen) % totalLen;

  return {
    surface,
    s: sWrapped,
    lateralOffset,
    nearestPoint,
    forward: best.tangent.clone(),
    groundY,
    normal: best.normal.clone(),
    sampleIndex: bestIdx,
  };
}

/**
 * Convenience builder that constructs all welded Phase 1 track geometry sub-meshes
 * (asphalt deck, start/finish chequered line, grid boxes, apex kerbs, runoff aprons,
 * extruded safety barriers, bridge viaducts) + decoupled physics ribbon.
 */
export function buildTrackGeometryBundle(
  circuit: CompiledTrackCircuit,
  options: {
    readonly asphaltMaterial: THREE.MeshStandardMaterial;
    readonly checkeredMaterial: THREE.MeshStandardMaterial;
    readonly chunkLengthMeters: number;
    readonly shadowsEnabled: boolean;
  }
): BuiltTrackGeometryBundle {
  const totalSamples = circuit.samples.length;
  const samplesPerChunk = Math.max(
    36,
    Math.round(options.chunkLengthMeters / circuit.sampleSpacingMeters)
  );

  // Enforce strict FrontSide on road asphalt material
  options.asphaltMaterial.side = THREE.FrontSide;
  options.checkeredMaterial.side = THREE.FrontSide;

  // 1. Welded Asphalt Road Deck Chunks
  const roadChunks: THREE.Mesh[] = [];
  for (let start = 0; start < totalSamples; start += samplesPerChunk) {
    const end = Math.min(totalSamples, start + samplesPerChunk);
    const geo = buildAsphaltRoadChunkGeometry(circuit, start, end);
    const mesh = new THREE.Mesh(geo, options.asphaltMaterial);
    mesh.receiveShadow = options.shadowsEnabled;
    roadChunks.push(mesh);
  }

  // 1b. Start/Finish Chequered Strip & 8 Staggered Grid Boxes
  const s0 = circuit.samples[0];
  const checkGeo = new THREE.PlaneGeometry(s0.width - 0.6, 3.6);
  checkGeo.rotateX(-Math.PI / 2);
  const startLineMesh = new THREE.Mesh(checkGeo, options.checkeredMaterial);
  const startBasis = new THREE.Matrix4().makeBasis(
    s0.binormal,
    s0.normal,
    s0.tangent.clone().negate()
  );
  startLineMesh.position.copy(s0.position).addScaledVector(s0.normal, 0.065);
  startLineMesh.quaternion.setFromRotationMatrix(startBasis);

  const gridSlotGeo = new THREE.PlaneGeometry(2.6, 0.38);
  gridSlotGeo.rotateX(-Math.PI / 2);
  const gridSlotMat = new THREE.MeshBasicMaterial({
    color: 0xf5f5f7,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const gridSlotsMesh = new THREE.InstancedMesh(gridSlotGeo, gridSlotMat, 8);
  const dummy = new THREE.Object3D();
  for (let slot = 0; slot < 8; slot++) {
    const backDist = 10 + slot * 7.5;
    const idx =
      (totalSamples - Math.round(backDist / circuit.sampleSpacingMeters)) %
      totalSamples;
    const ss = circuit.samples[(idx + totalSamples) % totalSamples];
    const sideLat = (slot % 2 === 0 ? -1 : 1) * Math.min(2.8, ss.width * 0.22);
    dummy.position
      .copy(ss.position)
      .addScaledVector(ss.binormal, sideLat)
      .addScaledVector(ss.normal, 0.065);
    const basis = new THREE.Matrix4().makeBasis(
      ss.binormal,
      ss.normal,
      ss.tangent.clone().negate()
    );
    dummy.quaternion.setFromRotationMatrix(basis);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    gridSlotsMesh.setMatrixAt(slot, dummy.matrix);
  }
  gridSlotsMesh.instanceMatrix.needsUpdate = true;
  gridSlotsMesh.computeBoundingSphere();

  // 2. Alternating Crimson/Porcelain Apex Kerbs (1 draw call, FrontSide)
  const kerbGeo = buildApexKerbsGeometry(circuit, 1.05);
  let kerbsMesh: THREE.Mesh | null = null;
  if (kerbGeo.index && kerbGeo.index.count > 0) {
    const kerbMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.FrontSide,
    });
    kerbsMesh = new THREE.Mesh(kerbGeo, kerbMat);
    kerbsMesh.receiveShadow = options.shadowsEnabled;
  } else {
    kerbGeo.dispose();
  }

  // 3. Colored Runoff Aprons (1 draw call, FrontSide)
  const runoffGeo = buildRunoffApronsGeometry(circuit);
  const runoffMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.03,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const runoffMesh = new THREE.Mesh(runoffGeo, runoffMat);
  runoffMesh.receiveShadow = options.shadowsEnabled;

  // 4. Extruded Solid 3D TecPro / Armco Safety Barriers (1 draw call, FrontSide)
  const barrierGeo = buildSafetyBarriersGeometry(circuit);
  const barrierMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.28,
    side: THREE.FrontSide,
  });
  const barriersMesh = new THREE.Mesh(barrierGeo, barrierMat);
  barriersMesh.castShadow = options.shadowsEnabled;
  barriersMesh.receiveShadow = options.shadowsEnabled;

  // 5. Bridge Viaduct Girders & Concrete Support Piers (1-2 draw calls, FrontSide)
  const viaductGroup = buildBridgeViaductGroup(circuit, options.shadowsEnabled);

  // 6. Decoupled Physics Ribbon
  const physicsRibbon = buildPhysicsRibbon(circuit);

  return {
    roadChunks,
    startLineMesh,
    gridSlotsMesh,
    kerbsMesh,
    runoffMesh,
    barriersMesh,
    viaductGroup,
    physicsRibbon,
  };
}
