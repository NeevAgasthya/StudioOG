import * as THREE from 'three';
import type { CompiledTrackCircuit } from './trackData.ts';

export interface RibbonMeshBuffers {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly colors: number[];
  readonly indices: number[];
}

export interface CurbMeshBuffers {
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
  readonly indices: number[];
}

/**
 * Builds road ribbon buffers (full loop or frustum-cullable chunk `[startIdx..endIdx]`)
 * with variable width per sample and CCW upward-facing triangle winding (+normal / +Y).
 */
export function buildRoadRibbonBuffers(
  circuit: CompiledTrackCircuit,
  startIdx = 0,
  endIdx?: number
): RibbonMeshBuffers {
  const samples = circuit.samples;
  const n = samples.length;
  const end = endIdx !== undefined ? Math.min(n, endIdx) : n;
  const segCount = Math.max(1, end - startIdx);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const baseColor = new THREE.Color('#FFFFFF');
  const boostTint = new THREE.Color('#8FFFD0');
  const tunnelTint = new THREE.Color('#C8CED8');

  const metersPerRepeat = 18.0;

  for (let k = 0; k <= segCount; k++) {
    const sampleIndex = (startIdx + k) % n;
    const s = samples[sampleIndex];
    const halfW = s.width * 0.5;
    const distMeters =
      k === segCount && startIdx + k === n
        ? circuit.totalLengthMeters
        : s.distanceAlongTrack;
    const vCoord = distMeters / metersPerRepeat;

    const leftX = s.position.x - s.binormal.x * halfW;
    const leftY = s.position.y - s.binormal.y * halfW + 0.03;
    const leftZ = s.position.z - s.binormal.z * halfW;

    const rightX = s.position.x + s.binormal.x * halfW;
    const rightY = s.position.y + s.binormal.y * halfW + 0.03;
    const rightZ = s.position.z + s.binormal.z * halfW;

    positions.push(leftX, leftY, leftZ, rightX, rightY, rightZ);
    normals.push(
      s.normal.x,
      s.normal.y,
      s.normal.z,
      s.normal.x,
      s.normal.y,
      s.normal.z
    );
    uvs.push(0, vCoord, 1, vCoord);

    const vertexTint =
      s.surface === 'boost'
        ? boostTint
        : s.isTunnel
          ? tunnelTint
          : baseColor;
    colors.push(
      vertexTint.r,
      vertexTint.g,
      vertexTint.b,
      vertexTint.r,
      vertexTint.g,
      vertexTint.b
    );

    if (k < segCount) {
      const row0 = k * 2;
      const row1 = (k + 1) * 2;
      // CCW winding viewed from above: (+binormal) x (+tangent) = +normal (+Y)
      indices.push(row0, row0 + 1, row1, row0 + 1, row1 + 1, row1);
    }
  }

  return { positions, normals, uvs, colors, indices };
}

/**
 * Builds raised alternating kerb ribbons ONLY on corner / chicane samples
 * (respecting variable road width per sample) with CCW upward-facing winding (+Y).
 */
export function buildCurbRibbonBuffers(
  circuit: CompiledTrackCircuit,
  curbWidth = 0.95
): CurbMeshBuffers {
  const samples = circuit.samples;
  const n = samples.length;

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const cPrimary = new THREE.Color(circuit.biome.curbPrimaryHex);
  const cSecondary = new THREE.Color(circuit.biome.curbSecondaryHex);

  let curbVertCursor = 0;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < n; i++) {
      const s0 = samples[i];
      const hasKerb = side === -1 ? s0.hasKerbLeft : s0.hasKerbRight;
      if (!hasKerb) continue;

      const s1 = samples[(i + 1) % n];
      const hw0 = s0.width * 0.5;
      const hw1 = s1.width * 0.5;

      const p0Inner = s0.position
        .clone()
        .addScaledVector(s0.binormal, hw0 * side);
      const p0Outer = s0.position
        .clone()
        .addScaledVector(s0.binormal, (hw0 + curbWidth) * side);
      const p1Inner = s1.position
        .clone()
        .addScaledVector(s1.binormal, hw1 * side);
      const p1Outer = s1.position
        .clone()
        .addScaledVector(s1.binormal, (hw1 + curbWidth) * side);

      p0Inner.y += 0.05;
      p0Outer.y += 0.13;
      p1Inner.y += 0.05;
      p1Outer.y += 0.13;

      positions.push(
        p0Inner.x,
        p0Inner.y,
        p0Inner.z,
        p0Outer.x,
        p0Outer.y,
        p0Outer.z,
        p1Inner.x,
        p1Inner.y,
        p1Inner.z,
        p1Outer.x,
        p1Outer.y,
        p1Outer.z
      );
      for (let k = 0; k < 4; k++) {
        normals.push(s0.normal.x, s0.normal.y, s0.normal.z);
      }
      // Stripe every ~4 m (~2 samples) so kerbs read cleanly at F1 speeds
      const stripeCol = Math.floor(i / 2) % 2 === 0 ? cPrimary : cSecondary;
      for (let k = 0; k < 4; k++) {
        colors.push(stripeCol.r, stripeCol.g, stripeCol.b);
      }

      if (side === 1) {
        // Right side: (+right) x (+forward) = +Y
        indices.push(
          curbVertCursor,
          curbVertCursor + 1,
          curbVertCursor + 2,
          curbVertCursor + 1,
          curbVertCursor + 3,
          curbVertCursor + 2
        );
      } else {
        // Left side: (+forward) x (-right) = +Y
        indices.push(
          curbVertCursor,
          curbVertCursor + 2,
          curbVertCursor + 1,
          curbVertCursor + 1,
          curbVertCursor + 2,
          curbVertCursor + 3
        );
      }
      curbVertCursor += 4;
    }
  }

  return { positions, normals, colors, indices };
}

/**
 * Verifies that every indexed triangle in a buffer has a positive upward geometric face normal (Y > 0).
 */
export function verifyUpwardTriangleNormals(
  positions: readonly number[],
  indices: readonly number[]
): {
  readonly totalTriangles: number;
  readonly upwardTriangles: number;
  readonly minNormalY: number;
} {
  let totalTriangles = 0;
  let upwardTriangles = 0;
  let minNormalY = Infinity;

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();

  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;

    v0.set(positions[i0], positions[i0 + 1], positions[i0 + 2]);
    v1.set(positions[i1], positions[i1 + 1], positions[i1 + 2]);
    v2.set(positions[i2], positions[i2 + 1], positions[i2 + 2]);

    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    faceNormal.crossVectors(e1, e2);
    if (faceNormal.lengthSq() > 1e-12) {
      faceNormal.normalize();
    }

    totalTriangles += 1;
    if (faceNormal.y > 0) {
      upwardTriangles += 1;
    }
    if (faceNormal.y < minNormalY) {
      minNormalY = faceNormal.y;
    }
  }

  return {
    totalTriangles,
    upwardTriangles,
    minNormalY: totalTriangles > 0 ? minNormalY : 0,
  };
}
