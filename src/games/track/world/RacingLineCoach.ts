import * as THREE from 'three';
import type { CompiledTrackCircuit } from '../trackData.ts';
import {
  type DecodedGhostRecording,
  GHOST_FLAG_BRAKING,
} from '../race/GhostRecorder.ts';

// Phase 6 3D Racing-Line Coach Palette (Apple HIG semantics)
export const RACING_LINE_BLUE_HEX = '#007AFF'; // Full throttle
export const RACING_LINE_AMBER_HEX = '#FF9F0A'; // Coast / turn-in
export const RACING_LINE_RED_HEX = '#FF3B30'; // Braking zone

function buildRibbonGeometryFromSamples(
  circuit: CompiledTrackCircuit,
  pbGhost?: DecodedGhostRecording | null
): THREE.BufferGeometry {
  const cBlue = new THREE.Color(RACING_LINE_BLUE_HEX);
  const cAmber = new THREE.Color(RACING_LINE_AMBER_HEX);
  const cRed = new THREE.Color(RACING_LINE_RED_HEX);
  const tmp = new THREE.Color();

  const halfLineW = 0.62;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  if (pbGhost && pbGhost.frameCount >= 16) {
    // Derive 3D Racing-Line Coach directly from the player's PB ghost trajectory & braking flags
    const count = pbGhost.frameCount;
    const right = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < count; i++) {
      const nextIdx = Math.min(count - 1, i + 1);
      const prevIdx = Math.max(0, i - 1);
      fwd.set(
        pbGhost.posX[nextIdx] - pbGhost.posX[prevIdx],
        0,
        pbGhost.posZ[nextIdx] - pbGhost.posZ[prevIdx]
      );
      if (fwd.lengthSq() < 1e-6) {
        fwd.set(0, 0, -1);
      } else {
        fwd.normalize();
      }
      right.crossVectors(fwd, up).normalize();

      const cx = pbGhost.posX[i];
      // PB ghost records chassis center (~0.42 m above road); project ribbon cleanly at +0.08 m above surface
      const cy = pbGhost.posY[i] - 0.34;
      const cz = pbGhost.posZ[i];

      positions.push(
        cx - right.x * halfLineW,
        cy,
        cz - right.z * halfLineW,
        cx + right.x * halfLineW,
        cy,
        cz + right.z * halfLineW
      );

      const isBraking = (pbGhost.flags[i] & GHOST_FLAG_BRAKING) !== 0;
      const absSteer = Math.abs(pbGhost.steer[i]);
      if (isBraking) {
        tmp.copy(cRed);
      } else if (absSteer > 0.34) {
        tmp.copy(cAmber);
      } else {
        tmp.copy(cBlue);
      }

      colors.push(tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b);

      if (i < count - 1) {
        const r0 = i * 2;
        const r1 = (i + 1) * 2;
        // Explicit CCW upward (+Y) winding: cross(right, forward) = +up
        indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
      }
    }
  } else {
    // Derive optimal apex racing line & throttle/coast/braking zones from circuit spline
    const samples = circuit.samples;
    const n = samples.length;

    for (let i = 0; i <= n; i++) {
      const idx = i % n;
      const s = samples[idx];
      const next = samples[(idx + 12) % n];

      const apexShift =
        THREE.MathUtils.clamp(s.curvature * 140, -1, 1) * (s.width * 0.24);

      const cx = s.position.x + s.binormal.x * apexShift;
      const cy = s.position.y + s.binormal.y * apexShift + 0.11;
      const cz = s.position.z + s.binormal.z * apexShift;

      positions.push(
        cx - s.binormal.x * halfLineW,
        cy - s.binormal.y * halfLineW,
        cz - s.binormal.z * halfLineW,
        cx + s.binormal.x * halfLineW,
        cy + s.binormal.y * halfLineW,
        cz + s.binormal.z * halfLineW
      );

      const speedDrop = s.recommendedSpeedMps - next.recommendedSpeedMps;
      if (speedDrop > 7.5 || s.recommendedSpeedMps < 36) {
        tmp.copy(cRed);
      } else if (speedDrop > 2.2 || s.recommendedSpeedMps < 58) {
        tmp.copy(cAmber);
      } else {
        tmp.copy(cBlue);
      }

      colors.push(tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b);

      if (i < n) {
        const r0 = i * 2;
        const r1 = (i + 1) * 2;
        // Explicit CCW upward (+Y) winding: cross(right, forward) = +up
        indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the single-draw-call 3D Racing-Line Coach ribbon floating slightly above the road
 * with polygonOffset anti-Z-fighting (Apple Blue = throttle, Amber = coast/turn-in, Apple Red = braking).
 */
export function buildRacingLineCoachMesh(
  circuit: CompiledTrackCircuit,
  pbGhost?: DecodedGhostRecording | null
): THREE.Mesh {
  const geo = buildRibbonGeometryFromSamples(circuit, pbGhost);
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'RacingLineCoach';
  mesh.visible = false;
  return mesh;
}

/**
 * Hot-swaps the 3D Racing-Line Coach geometry to reflect a loaded PB ghost (or circuit default)
 * cleanly disposing the previous GPU BufferGeometry.
 */
export function updateRacingLineCoachGeometry(
  mesh: THREE.Mesh,
  circuit: CompiledTrackCircuit,
  pbGhost?: DecodedGhostRecording | null
): void {
  const nextGeo = buildRibbonGeometryFromSamples(circuit, pbGhost);
  const oldGeo = mesh.geometry;
  mesh.geometry = nextGeo;
  oldGeo.dispose();
}
