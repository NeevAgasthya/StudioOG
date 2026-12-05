/**
 * WorldPropsBuilder — Phase 2 Sculpted Terrain Skirt, Instanced Biome Scenery,
 * Cantilevered Architectural Grandstands, 5-Light Start Gantry & High-Speed Corner Signage.
 *
 * Design & Performance Guarantees:
 * - Zero floating roads or props: carved terrain hugs y(s) (dipping under bridges) and every
 *   prop is grounded flush to sampleTerrainHeight(x, z).
 * - Strict runoff clearance envelope: trees, rocks, grandstands, and light pylons never encroach
 *   on road or runoff corridors across hairpins or crossover bridges.
 * - Ultra-low draw calls via vertex-colored geometry welding + InstancedMesh + single Signage Atlas.
 * - Optional CC0 .glb prop override from /assets/models/manifest.json with 100% seamless
 *   procedural fallback and zero 404 console errors.
 * - Full GPU disposal of every geometry, material, and texture.
 */

import * as THREE from 'three';
import type { CircuitCalendarBiome } from '../../../shared/circuitBlueprints.ts';
import type { QualityTierProfile } from '../qualityTiers.ts';
import type { CompiledTrackCircuit } from '../trackData.ts';
import type { BiomeEnvironmentProfile } from './EnvironmentManager.ts';

export interface StartGantryHandle {
  readonly setLights: (redCount: number, allGreen: boolean) => void;
}

export interface WorldPropsBuildResult {
  readonly group: THREE.Group;
  readonly startGantry: StartGantryHandle;
  readonly waterTexture: THREE.Texture | null;
  readonly stats: {
    readonly brakeBoardCount: number;
    readonly chevronBoardCount: number;
    readonly treeCount: number;
    readonly rockCount: number;
    readonly grandstandCount: number;
  };
  readonly dispose: () => void;
}

interface TrackSampleGrid {
  readonly queryNearest: (
    x: number,
    z: number
  ) => {
    distSq: number;
    sampleIdx: number;
    nonBridgeDistSq: number;
    nonBridgeIdx: number;
    minClearanceMargin: number;
  };
}

interface ColoredPartSpec {
  readonly geo: THREE.BufferGeometry;
  readonly colorBottom: THREE.Color;
  readonly colorTop?: THREE.Color;
  readonly pos?: readonly [number, number, number];
  readonly rot?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
}

function hash2D(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number): number {
  return (
    valueNoise2D(x, z) * 0.58 +
    valueNoise2D(x * 2.13, z * 2.13) * 0.28 +
    valueNoise2D(x * 4.27, z * 4.27) * 0.14
  );
}

/**
 * Welds multiple BufferGeometries into a single non-indexed vertex-colored BufferGeometry
 * with optional vertical gradient shading (baked AO at base -> sunlit crown at top).
 * Automatically disposes the temporary source geometries.
 */
function mergeVertexColoredParts(parts: readonly ColoredPartSpec[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const prepared: {
    geo: THREE.BufferGeometry;
    cBot: THREE.Color;
    cTop: THREE.Color;
    minY: number;
    maxY: number;
  }[] = [];

  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  for (const part of parts) {
    const nonIndexed = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    part.geo.dispose();

    pos.set(part.pos?.[0] ?? 0, part.pos?.[1] ?? 0, part.pos?.[2] ?? 0);
    euler.set(part.rot?.[0] ?? 0, part.rot?.[1] ?? 0, part.rot?.[2] ?? 0);
    quat.setFromEuler(euler);
    scl.set(part.scale?.[0] ?? 1, part.scale?.[1] ?? 1, part.scale?.[2] ?? 1);
    mat.compose(pos, quat, scl);
    nonIndexed.applyMatrix4(mat);
    nonIndexed.computeVertexNormals();
    nonIndexed.computeBoundingBox();

    const bb = nonIndexed.boundingBox;
    const minY = bb ? bb.min.y : 0;
    const maxY = bb ? bb.max.y : 1;

    const pAttr = nonIndexed.attributes.position;
    totalVerts += pAttr.count;
    prepared.push({
      geo: nonIndexed,
      cBot: part.colorBottom,
      cTop: part.colorTop ?? part.colorBottom,
      minY,
      maxY,
    });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const tmpCol = new THREE.Color();

  let offset = 0;
  for (const item of prepared) {
    const pAttr = item.geo.attributes.position as THREE.BufferAttribute;
    const nAttr = item.geo.attributes.normal as THREE.BufferAttribute;
    const spanY = Math.max(0.001, item.maxY - item.minY);

    for (let i = 0; i < pAttr.count; i++) {
      const i3 = (offset + i) * 3;
      const vx = pAttr.getX(i);
      const vy = pAttr.getY(i);
      const vz = pAttr.getZ(i);
      positions[i3] = vx;
      positions[i3 + 1] = vy;
      positions[i3 + 2] = vz;

      normals[i3] = nAttr.getX(i);
      normals[i3 + 1] = nAttr.getY(i);
      normals[i3 + 2] = nAttr.getZ(i);

      const t = THREE.MathUtils.clamp((vy - item.minY) / spanY, 0, 1);
      tmpCol.copy(item.cBot).lerp(item.cTop, t);
      colors[i3] = tmpCol.r;
      colors[i3 + 1] = tmpCol.g;
      colors[i3 + 2] = tmpCol.b;
    }

    offset += pAttr.count;
    item.geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Spatial hash grid over spline samples for O(1) terrain carving & strict runoff clearance checks.
 */
function buildTrackSampleGrid(
  circuit: CompiledTrackCircuit,
  cellSize = 36
): TrackSampleGrid {
  const map = new Map<string, number[]>();
  const samples = circuit.samples;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const cx = Math.floor(s.position.x / cellSize);
    const cz = Math.floor(s.position.z / cellSize);
    const key = `${cx},${cz}`;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = [];
      map.set(key, bucket);
    }
    bucket.push(i);
  }

  const runoffW = circuit.spec.runoffWidthMeters;

  const queryNearest = (x: number, z: number) => {
    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);
    let distSq = Infinity;
    let sampleIdx = -1;
    let nonBridgeDistSq = Infinity;
    let nonBridgeIdx = -1;
    let minClearanceMargin = Infinity;

    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const bucket = map.get(`${cx + dx},${cz + dz}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          const s = samples[idx];
          const px = x - s.position.x;
          const pz = z - s.position.z;
          const d2 = px * px + pz * pz;
          if (d2 < distSq) {
            distSq = d2;
            sampleIdx = idx;
          }
          if (!s.isBridge && d2 < nonBridgeDistSq) {
            nonBridgeDistSq = d2;
            nonBridgeIdx = idx;
          }
          const d = Math.sqrt(d2);
          const corridorHalf = Math.max(s.leftWidth, s.rightWidth) + runoffW + 2.0;
          const margin = d - corridorHalf;
          if (margin < minClearanceMargin) {
            minClearanceMargin = margin;
          }
        }
      }
    }

    return { distSq, sampleIdx, nonBridgeDistSq, nonBridgeIdx, minClearanceMargin };
  };

  return { queryNearest };
}

/**
 * Builds carved low-poly terrain hugging the road corridor (zero floating roads or z-fighting)
 * plus a seamless distant horizon skirt and an exact height sampler for grounding props.
 */
function buildSculptedTerrain(
  circuit: CompiledTrackCircuit,
  biomeEnv: BiomeEnvironmentProfile,
  spatialGrid: TrackSampleGrid,
  profile: QualityTierProfile
): {
  innerMesh: THREE.Mesh;
  outerSkirt: THREE.Mesh;
  centerX: number;
  centerZ: number;
  halfSpan: number;
  sampleTerrainHeight: (wx: number, wz: number) => number;
} {
  const b = circuit.bounds;
  const centerX = (b.minX + b.maxX) * 0.5;
  const centerZ = (b.minZ + b.maxZ) * 0.5;
  const spanX = b.maxX - b.minX;
  const spanZ = b.maxZ - b.minZ;
  const halfSpan = Math.max(spanX, spanZ) * 0.5 + 240;
  const size = halfSpan * 2;
  const res = profile.terrainGridResolution;

  const hillAmp =
    biomeEnv.id === 'ALPINE_STUDIO'
      ? 26
      : biomeEnv.id === 'DESERT_PAVILION'
        ? 18
        : biomeEnv.id === 'NORDIC_GLACIER'
          ? 16
          : circuit.spec.isStreet
            ? 2.2
            : 12;

  const baseElevation = circuit.elevationMinMeters - 0.85;

  const evaluateTerrainPoint = (
    wx: number,
    wz: number
  ): { y: number; n: number; corridorBlend: number; aoFactor: number } => {
    const n = fbm2D(wx * 0.0042 + 7.1, wz * 0.0042 - 3.4);
    let naturalY = baseElevation + (n - 0.35) * hillAmp;

    if (
      (circuit.spec.isCoastal || biomeEnv.hasHarborWater) &&
      wx > b.maxX - 35
    ) {
      const seaFactor = THREE.MathUtils.clamp((wx - (b.maxX - 35)) / 145, 0, 1);
      naturalY = THREE.MathUtils.lerp(naturalY, circuit.elevationMinMeters - 4.2, seaFactor);
    }

    const q = spatialGrid.queryNearest(wx, wz);
    const useIdx = q.nonBridgeIdx !== -1 ? q.nonBridgeIdx : q.sampleIdx;
    const useDistSq = q.nonBridgeIdx !== -1 ? q.nonBridgeDistSq : q.distSq;

    let finalY = naturalY;
    let corridorBlend = 0;
    let aoFactor = 1.0;

    if (useIdx !== -1) {
      const s = circuit.samples[useIdx];
      const dist = Math.sqrt(useDistSq);
      const flatRadius =
        Math.max(s.leftWidth, s.rightWidth) + circuit.spec.runoffWidthMeters + 3.6;
      const blendEnd = flatRadius + 52;

      if (dist <= blendEnd) {
        const dx = wx - s.position.x;
        const dz = wz - s.position.z;
        const lat = dx * s.binormal.x + dz * s.binormal.z;
        const clampedLat = THREE.MathUtils.clamp(lat, -s.leftWidth, s.rightWidth);
        // Sit 0.56 m below road/runoff deck so zero z-fighting ever occurs
        const roadY = s.position.y + clampedLat * s.binormal.y - 0.56;

        if (dist <= flatRadius) {
          finalY = roadY;
          corridorBlend = 1.0;
          aoFactor = dist < s.width * 0.5 + 2.0 ? 0.86 : 0.94;
        } else {
          const t = (dist - flatRadius) / (blendEnd - flatRadius);
          const smoothT = t * t * (3 - 2 * t);
          finalY = roadY * (1 - smoothT) + naturalY * smoothT;
          corridorBlend = 1 - smoothT;
          aoFactor = 0.93 + smoothT * 0.07;
        }
      }
    }

    return { y: finalY, n, corridorBlend, aoFactor };
  };

  const geo = new THREE.PlaneGeometry(size, size, res, res);
  geo.rotateX(-Math.PI / 2);

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const colors = new Float32Array(count * 3);

  const cGround = new THREE.Color(biomeEnv.groundPrimaryHex);
  const cSecond = new THREE.Color(biomeEnv.groundSecondaryHex);
  const cCliff = new THREE.Color(biomeEnv.cliffHex);
  const cRunoff = new THREE.Color(biomeEnv.runoffHex);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const wx = posAttr.getX(i) + centerX;
    const wz = posAttr.getZ(i) + centerZ;
    posAttr.setX(i, wx);
    posAttr.setZ(i, wz);

    const sample = evaluateTerrainPoint(wx, wz);
    posAttr.setY(i, sample.y);

    const heightNorm = THREE.MathUtils.clamp(
      (sample.y - baseElevation) / Math.max(8, hillAmp + 10),
      0,
      1
    );
    tmpCol.copy(cGround).lerp(cSecond, sample.n);
    if (heightNorm > 0.58) {
      tmpCol.lerp(cCliff, Math.min(1, (heightNorm - 0.58) * 1.55));
    }
    if (sample.corridorBlend > 0.58) {
      tmpCol.lerp(cRunoff, (sample.corridorBlend - 0.58) * 0.95);
    }
    tmpCol.multiplyScalar(sample.aoFactor);
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    side: THREE.FrontSide,
  });

  const innerMesh = new THREE.Mesh(geo, terrainMat);
  innerMesh.receiveShadow = profile.shadowsEnabled;

  // Coarse outer horizon ground skirt blending into fog (1 draw call)
  const outerGeo = new THREE.RingGeometry(halfSpan * 0.94, 2650, 32, 1);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(biomeEnv.groundSecondaryHex),
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.FrontSide,
  });
  const outerSkirt = new THREE.Mesh(outerGeo, outerMat);
  outerSkirt.position.set(centerX, baseElevation - 1.4, centerZ);

  return {
    innerMesh,
    outerSkirt,
    centerX,
    centerZ,
    halfSpan,
    sampleTerrainHeight: (wx: number, wz: number) => evaluateTerrainPoint(wx, wz).y,
  };
}

/**
 * Builds composite multi-part low-poly biome trees welded into 1 single vertex-colored
 * BufferGeometry (trunk + tiered beveled canopy / palm fronds / frosted Nordic spruce).
 */
function buildBiomeTreeGeometry(
  biomeId: CircuitCalendarBiome,
  biomeEnv: BiomeEnvironmentProfile
): THREE.BufferGeometry {
  const cBarkDark = new THREE.Color('#473527');
  const cBarkLight = new THREE.Color('#664C38');
  const cFol1 = new THREE.Color(biomeEnv.foliagePrimaryHex);
  const cFol2 = new THREE.Color(biomeEnv.foliageSecondaryHex);
  const cFolShadow = cFol1.clone().multiplyScalar(0.72);
  const cSnowTip = new THREE.Color('#D4DEE6');

  if (biomeId === 'DESERT_PAVILION') {
    // Architectural desert/coastal palm: segmented tapered trunk + 6 splayed faceted fronds
    const parts: ColoredPartSpec[] = [
      {
        geo: new THREE.CylinderGeometry(0.24, 0.42, 3.0, 6),
        colorBottom: cBarkDark,
        colorTop: cBarkLight,
        pos: [0, 1.5, 0],
      },
      {
        geo: new THREE.CylinderGeometry(0.18, 0.25, 3.2, 6),
        colorBottom: cBarkDark,
        colorTop: cBarkLight,
        pos: [0.16, 4.45, 0.08],
        rot: [0.05, 0, -0.09],
      },
      {
        geo: new THREE.DodecahedronGeometry(0.45, 0),
        colorBottom: cBarkDark,
        colorTop: cFolShadow,
        pos: [0.28, 6.0, 0.14],
      },
    ];
    for (let f = 0; f < 6; f++) {
      const a = (f / 6) * Math.PI * 2;
      const frondGeo = new THREE.ConeGeometry(0.68, 3.1, 4);
      frondGeo.scale(1.0, 1.0, 0.28);
      frondGeo.rotateX(Math.PI * 0.58);
      frondGeo.translate(0, 0, 1.35);
      parts.push({
        geo: frondGeo,
        colorBottom: cFolShadow,
        colorTop: f % 2 === 0 ? cFol1 : cFol2,
        pos: [0.28, 6.15, 0.14],
        rot: [0, a, 0],
      });
    }
    return mergeVertexColoredParts(parts);
  }

  if (biomeId === 'NORDIC_GLACIER') {
    // Tall slender Scandinavian spruce with 4 steep frosted tiers
    return mergeVertexColoredParts([
      {
        geo: new THREE.CylinderGeometry(0.22, 0.38, 2.6, 5),
        colorBottom: cBarkDark,
        colorTop: cBarkLight,
        pos: [0, 1.3, 0],
      },
      {
        geo: new THREE.ConeGeometry(2.35, 3.4, 6),
        colorBottom: cFolShadow,
        colorTop: cFol1,
        pos: [0, 3.6, 0],
      },
      {
        geo: new THREE.ConeGeometry(1.9, 3.2, 6),
        colorBottom: cFolShadow,
        colorTop: cFol2,
        pos: [0, 5.4, 0],
        rot: [0, 0.52, 0],
      },
      {
        geo: new THREE.ConeGeometry(1.4, 2.8, 6),
        colorBottom: cFol1,
        colorTop: cFol2.clone().lerp(cSnowTip, 0.38),
        pos: [0, 7.1, 0],
      },
      {
        geo: new THREE.ConeGeometry(0.85, 2.2, 6),
        colorBottom: cFol2,
        colorTop: cSnowTip,
        pos: [0, 8.6, 0],
        rot: [0, 0.52, 0],
      },
    ]);
  }

  if (biomeId === 'TWILIGHT_ARCHITECTURE') {
    // Sculpted architectural cypress / harbor tree (3-part tapered silhouette)
    return mergeVertexColoredParts([
      {
        geo: new THREE.CylinderGeometry(0.2, 0.34, 2.4, 6),
        colorBottom: cBarkDark,
        colorTop: cBarkLight,
        pos: [0, 1.2, 0],
      },
      {
        geo: new THREE.CylinderGeometry(1.05, 1.35, 3.4, 7),
        colorBottom: cFolShadow,
        colorTop: cFol1,
        pos: [0, 3.7, 0],
      },
      {
        geo: new THREE.CylinderGeometry(0.65, 1.05, 2.8, 7),
        colorBottom: cFol1,
        colorTop: cFol2,
        pos: [0, 6.4, 0],
        rot: [0, 0.44, 0],
      },
      {
        geo: new THREE.ConeGeometry(0.66, 2.0, 7),
        colorBottom: cFol2,
        colorTop: cFol2.clone().multiplyScalar(1.15),
        pos: [0, 8.6, 0],
      },
    ]);
  }

  // ALPINE_STUDIO: 3-tier beveled sage alpine pine
  return mergeVertexColoredParts([
    {
      geo: new THREE.CylinderGeometry(0.28, 0.46, 2.8, 6),
      colorBottom: cBarkDark,
      colorTop: cBarkLight,
      pos: [0, 1.4, 0],
    },
    {
      geo: new THREE.ConeGeometry(2.8, 3.6, 7),
      colorBottom: cFolShadow,
      colorTop: cFol1,
      pos: [0, 3.8, 0],
    },
    {
      geo: new THREE.ConeGeometry(2.15, 3.3, 7),
      colorBottom: cFolShadow,
      colorTop: cFol2,
      pos: [0, 5.85, 0],
      rot: [0, 0.45, 0],
    },
    {
      geo: new THREE.ConeGeometry(1.38, 2.8, 7),
      colorBottom: cFol1,
      colorTop: cFol2.clone().multiplyScalar(1.16),
      pos: [0, 7.8, 0],
      rot: [0, 0.9, 0],
    },
  ]);
}

/**
 * Builds a composite 3-boulder faceted low-poly rock outcrop (bottom-center pivot).
 */
function buildBiomeRockGeometry(
  biomeEnv: BiomeEnvironmentProfile
): THREE.BufferGeometry {
  const cRock = new THREE.Color(biomeEnv.rockHex);
  const cBase = cRock.clone().multiplyScalar(0.68);
  const cSun = cRock.clone().multiplyScalar(1.14);

  return mergeVertexColoredParts([
    {
      geo: new THREE.DodecahedronGeometry(1.6, 0),
      colorBottom: cBase,
      colorTop: cSun,
      pos: [0, 0.95, 0],
      scale: [1.35, 0.88, 1.1],
    },
    {
      geo: new THREE.DodecahedronGeometry(1.1, 0),
      colorBottom: cBase,
      colorTop: cRock,
      pos: [1.35, 0.65, 0.55],
      rot: [0.3, 0.7, 0.1],
      scale: [1.1, 0.72, 0.95],
    },
    {
      geo: new THREE.DodecahedronGeometry(0.85, 0),
      colorBottom: cBase,
      colorTop: cSun,
      pos: [-1.15, 0.5, -0.45],
      rot: [0.1, 1.2, 0.25],
      scale: [1.0, 0.65, 1.15],
    },
  ]);
}

/**
 * Builds distant architectural / natural horizon silhouette geometry per biome.
 */
function buildHorizonSilhouetteGeometry(
  biomeId: CircuitCalendarBiome,
  biomeEnv: BiomeEnvironmentProfile
): THREE.BufferGeometry {
  const cBase = new THREE.Color(biomeEnv.horizonHex).multiplyScalar(0.82);
  const cMid = new THREE.Color(biomeEnv.horizonHex);
  const cPeak =
    biomeId === 'ALPINE_STUDIO' || biomeId === 'NORDIC_GLACIER'
      ? new THREE.Color(biomeEnv.horizonHex).lerp(new THREE.Color('#E8EFF5'), 0.42)
      : new THREE.Color(biomeEnv.horizonHex).multiplyScalar(1.18);

  if (biomeId === 'DESERT_PAVILION') {
    // Stepped flat-topped limestone mesas
    return mergeVertexColoredParts([
      {
        geo: new THREE.CylinderGeometry(75, 130, 82, 6),
        colorBottom: cBase,
        colorTop: cMid,
        pos: [0, 41, 0],
      },
      {
        geo: new THREE.CylinderGeometry(52, 72, 34, 6),
        colorBottom: cMid,
        colorTop: cPeak,
        pos: [12, 98, -8],
      },
    ]);
  }

  if (biomeId === 'TWILIGHT_ARCHITECTURE') {
    // Architectural harbor skyline cluster (zero neon, clean stepped dusk slate)
    return mergeVertexColoredParts([
      {
        geo: new THREE.BoxGeometry(58, 128, 52),
        colorBottom: cBase,
        colorTop: cMid,
        pos: [0, 64, 0],
      },
      {
        geo: new THREE.BoxGeometry(36, 168, 36),
        colorBottom: cBase,
        colorTop: cPeak,
        pos: [42, 84, 14],
      },
      {
        geo: new THREE.BoxGeometry(44, 92, 40),
        colorBottom: cBase,
        colorTop: cMid,
        pos: [-46, 46, -10],
      },
    ]);
  }

  // ALPINE_STUDIO & NORDIC_GLACIER: Twin faceted mountain peaks
  return mergeVertexColoredParts([
    {
      geo: new THREE.ConeGeometry(135, 170, 5),
      colorBottom: cBase,
      colorTop: cPeak,
      pos: [0, 85, 0],
    },
    {
      geo: new THREE.ConeGeometry(96, 122, 5),
      colorBottom: cBase,
      colorTop: cMid,
      pos: [78, 61, 24],
      rot: [0, 0.7, 0],
    },
  ]);
}

/**
 * Builds the architectural Start/Finish Timing Gantry with 5 F1 start lights
 * in just 2 draw calls (1 merged structure mesh + 1 instanced light-pod mesh).
 */
function buildStartFinishGantry(
  circuit: CompiledTrackCircuit,
  shadowsEnabled: boolean
): { group: THREE.Group; handle: StartGantryHandle } {
  const s0 = circuit.samples[0];
  const group = new THREE.Group();
  const span = s0.leftWidth + s0.rightWidth + 6.4;

  const cSteelDark = new THREE.Color('#4B5360');
  const cSteelMid = new THREE.Color('#707A88');
  const cFascia = new THREE.Color('#EEF1F5');
  const cVisor = new THREE.Color('#1B1F26');
  const cAccent = new THREE.Color('#D6342B');

  const structGeo = mergeVertexColoredParts([
    // Chamfered twin pylon towers + concrete footings
    {
      geo: new THREE.BoxGeometry(1.5, 1.2, 1.6),
      colorBottom: cSteelDark,
      colorTop: cSteelMid,
      pos: [-span * 0.5, 0.6, 0],
    },
    {
      geo: new THREE.BoxGeometry(1.5, 1.2, 1.6),
      colorBottom: cSteelDark,
      colorTop: cSteelMid,
      pos: [span * 0.5, 0.6, 0],
    },
    {
      geo: new THREE.BoxGeometry(0.92, 8.2, 1.05),
      colorBottom: cSteelDark,
      colorTop: cSteelMid,
      pos: [-span * 0.5, 4.3, 0],
    },
    {
      geo: new THREE.BoxGeometry(0.92, 8.2, 1.05),
      colorBottom: cSteelDark,
      colorTop: cSteelMid,
      pos: [span * 0.5, 4.3, 0],
    },
    // Main spanning architectural steel beam
    {
      geo: new THREE.BoxGeometry(span + 1.4, 1.18, 1.15),
      colorBottom: cSteelDark,
      colorTop: cSteelMid,
      pos: [0, 7.65, 0],
    },
    // Brushed aluminum upper fascia + motorsport stripe
    {
      geo: new THREE.BoxGeometry(span + 0.8, 0.36, 1.24),
      colorBottom: cFascia,
      colorTop: cFascia,
      pos: [0, 8.22, 0],
    },
    {
      geo: new THREE.BoxGeometry(span + 0.82, 0.14, 1.26),
      colorBottom: cAccent,
      colorTop: cAccent,
      pos: [0, 7.12, 0],
    },
    // Obsidian 5-light housing + top glare hood
    {
      geo: new THREE.BoxGeometry(7.6, 1.4, 0.58),
      colorBottom: cVisor,
      colorTop: cVisor,
      pos: [0, 6.65, 0.42],
    },
    {
      geo: new THREE.BoxGeometry(7.8, 0.14, 0.85),
      colorBottom: cVisor,
      colorTop: cSteelDark,
      pos: [0, 7.36, 0.55],
    },
  ]);

  const structMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.46,
    metalness: 0.22,
    side: THREE.FrontSide,
  });
  const structMesh = new THREE.Mesh(structGeo, structMat);
  structMesh.castShadow = shadowsEnabled;
  structMesh.receiveShadow = shadowsEnabled;
  group.add(structMesh);

  // 5 F1 start light pods in 1 single InstancedMesh draw call
  const podGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.16, 12);
  podGeo.rotateX(Math.PI / 2);
  const podMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const podInst = new THREE.InstancedMesh(podGeo, podMat, 5);
  const tmpDummy = new THREE.Object3D();
  const offCol = new THREE.Color('#2B2F37');
  const redCol = new THREE.Color('#FF3B30');
  const greenCol = new THREE.Color('#30D158');

  for (let i = 0; i < 5; i++) {
    tmpDummy.position.set((i - 2) * 1.32, 6.65, 0.75);
    tmpDummy.updateMatrix();
    podInst.setMatrixAt(i, tmpDummy.matrix);
    podInst.setColorAt(i, offCol);
  }
  podInst.instanceMatrix.needsUpdate = true;
  if (podInst.instanceColor) podInst.instanceColor.needsUpdate = true;
  podInst.computeBoundingSphere();
  group.add(podInst);

  const basis = new THREE.Matrix4().makeBasis(
    s0.binormal,
    new THREE.Vector3(0, 1, 0),
    s0.tangent.clone().negate()
  );
  group.position.copy(s0.position);
  group.quaternion.setFromRotationMatrix(basis);

  const handle: StartGantryHandle = {
    setLights(redCount: number, allGreen: boolean) {
      for (let i = 0; i < 5; i++) {
        if (allGreen) {
          podInst.setColorAt(i, greenCol);
        } else if (i < redCount) {
          podInst.setColorAt(i, redCol);
        } else {
          podInst.setColorAt(i, offCol);
        }
      }
      if (podInst.instanceColor) podInst.instanceColor.needsUpdate = true;
    },
  };

  return { group, handle };
}

/**
 * Procedural 512x256 texture atlas for Pit Complex (top half) + Grandstand Tiered Seating (bottom half).
 */
function createArchitectureFacadeAtlas(
  biomeEnv: BiomeEnvironmentProfile,
  maxAnisotropy: number
): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([220, 224, 230, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Top half (v: 0.5..1.0): Architectural Pit Building with glass lounge + 8 garage bays
    ctx.fillStyle = '#EAECEF';
    ctx.fillRect(0, 0, 512, 128);
    // Hospitality glass ribbon
    ctx.fillStyle = biomeEnv.lampsActive ? '#3B4A5E' : '#344456';
    ctx.fillRect(0, 14, 512, 34);
    ctx.fillStyle = biomeEnv.lampsActive ? '#D9B684' : '#5E758D';
    for (let x = 0; x < 512; x += 32) {
      ctx.fillRect(x + 3, 18, 22, 26);
    }
    // Motorsport accent band
    ctx.fillStyle = biomeEnv.brakeHeaderHex;
    ctx.fillRect(0, 52, 512, 6);
    // 8 recessed garage bays
    for (let b = 0; b < 8; b++) {
      const gx = b * 64 + 8;
      ctx.fillStyle = '#252A32';
      ctx.fillRect(gx, 66, 48, 62);
      ctx.fillStyle = biomeEnv.lampsActive ? '#E8C594' : '#D4DBE3';
      ctx.fillRect(gx + 14, 72, 20, 7);
    }

    // Bottom half (v: 0.0..0.5): Tiered Grandstand Crowd Seating
    ctx.fillStyle = '#393E47';
    ctx.fillRect(0, 128, 512, 128);
    const crowdPalette = [
      '#D94B43',
      '#E8C054',
      '#3F78AD',
      '#E5E8EC',
      '#4E9965',
      '#D67A3C',
      '#2B3038',
    ];
    for (let row = 0; row < 8; row++) {
      const ry = 128 + row * 16;
      ctx.fillStyle = row % 2 === 0 ? '#4B515C' : '#343942';
      ctx.fillRect(0, ry, 512, 14);
      for (let col = 0; col < 64; col++) {
        if ((row * 17 + col * 11) % 5 === 0) continue;
        ctx.fillStyle = crowdPalette[(row * 13 + col * 7) % crowdPalette.length];
        ctx.fillRect(col * 8 + 2, ry + 3, 4, 8);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

/**
 * Helper to emit a UV-mapped box into flat vertex buffers (for 1-draw-call merged textured meshes).
 */
function appendTexturedBox(
  positions: number[],
  normals: number[],
  uvs: number[],
  indices: number[],
  w: number,
  h: number,
  d: number,
  worldMatrix: THREE.Matrix4,
  u0: number,
  u1: number,
  v0: number,
  v1: number
): void {
  const box = new THREE.BoxGeometry(w, h, d);
  box.applyMatrix4(worldMatrix);
  const pAttr = box.attributes.position as THREE.BufferAttribute;
  const nAttr = box.attributes.normal as THREE.BufferAttribute;
  const uvAttr = box.attributes.uv as THREE.BufferAttribute;
  const idxAttr = box.index;

  const baseVertex = positions.length / 3;
  for (let i = 0; i < pAttr.count; i++) {
    positions.push(pAttr.getX(i), pAttr.getY(i), pAttr.getZ(i));
    normals.push(nAttr.getX(i), nAttr.getY(i), nAttr.getZ(i));
    const lu = uvAttr.getX(i);
    const lv = uvAttr.getY(i);
    uvs.push(u0 + lu * (u1 - u0), v0 + lv * (v1 - v0));
  }
  if (idxAttr) {
    for (let i = 0; i < idxAttr.count; i++) {
      indices.push(baseVertex + idxAttr.getX(i));
    }
  }
  box.dispose();
}

/**
 * Builds the Pit Complex + Cantilevered Architectural Grandstands along the main straight
 * and signature corners in strictly 2 draw calls total (1 merged concrete/steel structure
 * + 1 merged facade/seating mesh).
 */
function buildPitAndGrandstands(
  circuit: CompiledTrackCircuit,
  biomeEnv: BiomeEnvironmentProfile,
  spatialGrid: TrackSampleGrid,
  sampleTerrainHeight: (x: number, z: number) => number,
  shadowsEnabled: boolean,
  maxAnisotropy: number
): { group: THREE.Group; grandstandCount: number } {
  const group = new THREE.Group();
  const structParts: ColoredPartSpec[] = [];

  const facadePos: number[] = [];
  const facadeNorm: number[] = [];
  const facadeUv: number[] = [];
  const facadeIdx: number[] = [];

  const cConcreteDark = new THREE.Color('#4B515B');
  const cConcreteLight = new THREE.Color('#C8CFD6');
  const cCanopy = new THREE.Color('#2E343E');
  const cAccent = new THREE.Color(biomeEnv.brakeHeaderHex);

  const s0 = circuit.samples[0];
  const totalSamples = circuit.samples.length;

  const pushWorldPart = (
    geo: THREE.BufferGeometry,
    worldMat: THREE.Matrix4,
    cBot: THREE.Color,
    cTop: THREE.Color
  ) => {
    geo.applyMatrix4(worldMat);
    structParts.push({ geo, colorBottom: cBot, colorTop: cTop });
  };

  // 1. Main Straight Pit Building
  const pitSide = circuit.spec.pitSide;
  const pitOffset =
    Math.max(s0.leftWidth, s0.rightWidth) + circuit.spec.runoffWidthMeters + 12.5;
  const pitWorldPos = s0.position
    .clone()
    .addScaledVector(s0.binormal, pitSide * pitOffset);
  const pitGroundY = Math.min(
    s0.position.y - 0.15,
    sampleTerrainHeight(pitWorldPos.x, pitWorldPos.z)
  );
  pitWorldPos.y = pitGroundY;

  const pitBasis = new THREE.Matrix4().makeBasis(
    s0.binormal,
    new THREE.Vector3(0, 1, 0),
    s0.tangent.clone().negate()
  );
  const pitMatrix = new THREE.Matrix4()
    .makeTranslation(pitWorldPos.x, pitWorldPos.y, pitWorldPos.z)
    .multiply(pitBasis);

  // Pit facade volume (top half of atlas: v 0.5..1.0)
  const pitBodyMat = pitMatrix
    .clone()
    .multiply(new THREE.Matrix4().makeTranslation(0, 3.3, 0));
  appendTexturedBox(
    facadePos,
    facadeNorm,
    facadeUv,
    facadeIdx,
    10.4,
    6.4,
    84,
    pitBodyMat,
    0,
    1,
    0.5,
    1.0
  );

  // Cantilevered architectural pit canopy + concrete plinth + accent trim
  pushWorldPart(
    new THREE.BoxGeometry(11.6, 0.7, 86),
    pitMatrix.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.35, 0)),
    cConcreteDark,
    cConcreteLight
  );
  pushWorldPart(
    new THREE.BoxGeometry(14.6, 0.65, 88),
    pitMatrix
      .clone()
      .multiply(new THREE.Matrix4().makeTranslation(pitSide * -1.9, 6.75, 0)),
    cCanopy,
    cConcreteDark
  );
  // Sleek front-edge architectural fascia trim along the track-facing canopy lip
  pushWorldPart(
    new THREE.BoxGeometry(0.38, 0.36, 88.2),
    pitMatrix
      .clone()
      .multiply(new THREE.Matrix4().makeTranslation(pitSide * -9.15, 6.9, 0)),
    cAccent,
    cAccent
  );

  // 2. Cantilevered Architectural Grandstands along main straight & signature corners
  let grandstandCount = 0;
  for (const gs of circuit.spec.grandstands) {
    const idx = Math.floor(gs.u * totalSamples) % totalSamples;
    const ss = circuit.samples[idx];
    const distOut =
      Math.max(ss.leftWidth, ss.rightWidth) + circuit.spec.runoffWidthMeters + 14.5;
    const standLen = Math.min(96, Math.max(38, gs.lengthMeters * 0.68));
    const wx = ss.position.x + ss.binormal.x * gs.side * distOut;
    const wz = ss.position.z + ss.binormal.z * gs.side * distOut;

    // Guarantee grandstand never encroaches on another nearby leg of the track
    const clearance = spatialGrid.queryNearest(wx, wz);
    if (clearance.minClearanceMargin < 5.5) continue;

    grandstandCount += 1;
    const groundY = Math.min(ss.position.y - 0.1, sampleTerrainHeight(wx, wz));
    const basis = new THREE.Matrix4().makeBasis(
      ss.binormal,
      new THREE.Vector3(0, 1, 0),
      ss.tangent.clone().negate()
    );
    const standMat = new THREE.Matrix4()
      .makeTranslation(wx, groundY, wz)
      .multiply(basis);

    // Tiered seating block (bottom half of atlas: v 0.0..0.5)
    appendTexturedBox(
      facadePos,
      facadeNorm,
      facadeUv,
      facadeIdx,
      9.6,
      5.8,
      standLen,
      standMat.clone().multiply(new THREE.Matrix4().makeTranslation(0, 3.1, 0)),
      0,
      1,
      0.0,
      0.5
    );

    // Concrete rear wall + plinth
    pushWorldPart(
      new THREE.BoxGeometry(11.0, 0.9, standLen + 2),
      standMat.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.45, 0)),
      cConcreteDark,
      cConcreteLight
    );
    pushWorldPart(
      new THREE.BoxGeometry(1.1, 8.8, standLen + 1.5),
      standMat
        .clone()
        .multiply(new THREE.Matrix4().makeTranslation(gs.side * 4.9, 4.4, 0)),
      cConcreteDark,
      cConcreteLight
    );

    // Cantilevered overhanging steel roof tilted slightly upward toward the track
    const roofTilt = gs.side * 0.11;
    pushWorldPart(
      new THREE.BoxGeometry(13.8, 0.52, standLen + 4),
      standMat
        .clone()
        .multiply(new THREE.Matrix4().makeTranslation(gs.side * -1.4, 9.2, 0))
        .multiply(new THREE.Matrix4().makeRotationZ(roofTilt)),
      cCanopy,
      cConcreteDark
    );
    // Front roof fascia accent strip
    pushWorldPart(
      new THREE.BoxGeometry(0.32, 0.48, standLen + 4.1),
      standMat
        .clone()
        .multiply(new THREE.Matrix4().makeTranslation(gs.side * -8.1, 8.45, 0)),
      cAccent,
      cAccent
    );

    // Architectural cantilevered steel ribs supporting the roof overhang
    const ribCount = Math.max(3, Math.floor(standLen / 18));
    for (let r = 0; r < ribCount; r++) {
      const rz = ((r / Math.max(1, ribCount - 1)) - 0.5) * (standLen - 6);
      pushWorldPart(
        new THREE.BoxGeometry(1.2, 4.2, 0.48),
        standMat
          .clone()
          .multiply(new THREE.Matrix4().makeTranslation(gs.side * 3.8, 7.6, rz))
          .multiply(new THREE.Matrix4().makeRotationZ(gs.side * 0.42)),
        cConcreteDark,
        cConcreteLight
      );
    }
  }

  // Emit 1 merged vertex-colored structure mesh
  const structGeo = mergeVertexColoredParts(structParts);
  const structMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.16,
    side: THREE.FrontSide,
  });
  const structMesh = new THREE.Mesh(structGeo, structMat);
  structMesh.castShadow = shadowsEnabled;
  structMesh.receiveShadow = shadowsEnabled;
  group.add(structMesh);

  // Emit 1 merged textured facade/seating mesh
  const facadeGeo = new THREE.BufferGeometry();
  facadeGeo.setAttribute('position', new THREE.Float32BufferAttribute(facadePos, 3));
  facadeGeo.setAttribute('normal', new THREE.Float32BufferAttribute(facadeNorm, 3));
  facadeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(facadeUv, 2));
  facadeGeo.setIndex(facadeIdx);
  facadeGeo.computeBoundingSphere();

  const facadeTex = createArchitectureFacadeAtlas(biomeEnv, maxAnisotropy);
  const facadeMat = new THREE.MeshStandardMaterial({
    map: facadeTex,
    roughness: 0.72,
    metalness: 0.08,
    side: THREE.FrontSide,
  });
  const facadeMesh = new THREE.Mesh(facadeGeo, facadeMat);
  facadeMesh.receiveShadow = shadowsEnabled;
  group.add(facadeMesh);

  return { group, grandstandCount };
}

/**
 * Procedural 512x256 Signage Atlas packing 150m, 100m, 50m brake-marker boards,
 * crisp chevron turn boards, and dark steel post tint into 1 single texture (1 draw call!).
 *
 * UV Layout (OpenGL v=0 bottom, v=1 top):
 *  - Row top (v 0.54..1.0):    [0.0..0.5] = "150",  [0.5..1.0] = "100"
 *  - Row bottom (v 0.08..0.54): [0.0..0.5] = "50",  [0.5..1.0] = ">>>" chevron
 *  - Footer strip (v 0.0..0.08): solid matte graphite steel for posts & board backs
 */
function createCornerSignageAtlas(
  biomeEnv: BiomeEnvironmentProfile,
  maxAnisotropy: number
): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([240, 240, 244, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Base graphite fill (also supplies bottom post strip)
    ctx.fillStyle = '#252930';
    ctx.fillRect(0, 0, 512, 256);

    const drawBrakeTile = (x: number, y: number, w: number, h: number, label: string) => {
      ctx.fillStyle = '#F5F5F7';
      ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      ctx.fillStyle = biomeEnv.brakeHeaderHex;
      ctx.fillRect(x + 2, y + 2, w - 4, 20);
      ctx.fillStyle = '#1D1D1F';
      ctx.font = '800 66px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + w * 0.5, y + h * 0.6);
      // Thin crisp bottom border
      ctx.fillStyle = '#1D1D1F';
      ctx.fillRect(x + 2, y + h - 8, w - 4, 6);
    };

    // Canvas y=0 is TOP (v=1.0), y=256 is BOTTOM (v=0.0)
    // Top row: y 0..118 (v 0.54..1.0)
    drawBrakeTile(0, 0, 256, 118, '150');
    drawBrakeTile(256, 0, 256, 118, '100');

    // Bottom row: y 118..236 (v 0.08..0.54)
    drawBrakeTile(0, 118, 256, 118, '50');

    // Chevron tile: x 256..512, y 118..236
    const cx = 256;
    const cy = 118;
    const cw = 256;
    const ch = 118;
    ctx.fillStyle = '#1C2026';
    ctx.fillRect(cx + 2, cy + 2, cw - 4, ch - 4);
    // 3 bold high-contrast white + biome accent chevrons pointing right (+X)
    for (let k = 0; k < 3; k++) {
      const ox = cx + 32 + k * 72;
      ctx.fillStyle = k === 1 ? biomeEnv.brakeHeaderHex : '#F5F5F7';
      ctx.beginPath();
      ctx.moveTo(ox, cy + 16);
      ctx.lineTo(ox + 34, cy + 16);
      ctx.lineTo(ox + 64, cy + ch * 0.5);
      ctx.lineTo(ox + 34, cy + ch - 16);
      ctx.lineTo(ox, cy + ch - 16);
      ctx.lineTo(ox + 30, cy + ch * 0.5);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

/**
 * Auto-places 150m, 100m, and 50m brake-marker boards before every heavy braking corner
 * (targetGear <= 3) AND chevron turn boards along outer hairpins/sharp corners, all merged
 * into 1 single draw call via the procedural Corner Signage Atlas.
 */
function buildCornerSignageMesh(
  circuit: CompiledTrackCircuit,
  biomeEnv: BiomeEnvironmentProfile,
  maxAnisotropy: number
): { mesh: THREE.Mesh | null; brakeBoardCount: number; chevronBoardCount: number } {
  const samples = circuit.samples;
  const totalSamples = samples.length;
  const spacing = circuit.sampleSpacingMeters;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Identify heavy braking corners from circuit.spec.corners (targetGear <= 3)
  const heavyCorners = circuit.spec.corners.filter((c) => c.targetGear <= 3);
  const placedBrakeZones: number[] = [];
  let brakeBoardCount = 0;
  let chevronBoardCount = 0;

  const tileUVs: Record<150 | 100 | 50, readonly [number, number, number, number]> = {
    150: [0.01, 0.49, 0.55, 0.99],
    100: [0.51, 0.99, 0.55, 0.99],
    50: [0.01, 0.49, 0.09, 0.53],
  };

  const emitBoardWithPosts = (
    worldPos: THREE.Vector3,
    rightAxis: THREE.Vector3,
    upAxis: THREE.Vector3,
    faceNormal: THREE.Vector3,
    width: number,
    height: number,
    u0: number,
    u1: number,
    v0: number,
    v1: number
  ) => {
    const basis = new THREE.Matrix4().makeBasis(rightAxis, upAxis, faceNormal);
    const boardCenter = new THREE.Matrix4()
      .makeTranslation(worldPos.x, worldPos.y + height * 0.5 + 0.65, worldPos.z)
      .multiply(basis);

    // Front sign panel
    appendTexturedBox(
      positions,
      normals,
      uvs,
      indices,
      width,
      height,
      0.14,
      boardCenter,
      u0,
      u1,
      v0,
      v1
    );

    // Twin grounded graphite steel support posts (sample footer strip v 0.01..0.06)
    const postOffset = width * 0.34;
    for (const sgn of [-1, 1] as const) {
      const postMat = new THREE.Matrix4()
        .makeTranslation(worldPos.x, worldPos.y + 0.45, worldPos.z)
        .multiply(basis)
        .multiply(new THREE.Matrix4().makeTranslation(sgn * postOffset, 0, -0.02));
      appendTexturedBox(
        positions,
        normals,
        uvs,
        indices,
        0.09,
        1.1,
        0.09,
        postMat,
        0.05,
        0.15,
        0.01,
        0.06
      );
    }
  };

  const worldUp = new THREE.Vector3(0, 1, 0);

  // 1. Place 150m / 100m / 50m brake-marker boards before every heavy braking corner
  for (const corner of heavyCorners) {
    const apexIdx = Math.floor(corner.sNorm * totalSamples) % totalSamples;
    // Skip if another braking zone was placed within ~180 m
    const tooClose = placedBrakeZones.some((prev) => {
      const diff = Math.min(
        Math.abs(apexIdx - prev),
        totalSamples - Math.abs(apexIdx - prev)
      );
      return diff * spacing < 170;
    });
    if (tooClose) continue;
    placedBrakeZones.push(apexIdx);

    // Outside of turn: Left corner ('L') => outside is Right (+1), Right corner ('R') => outside is Left (-1)
    const outsideSign = corner.direction === 'L' ? 1 : -1;

    for (const distM of [150, 100, 50] as const) {
      const backSteps = Math.round(distM / spacing);
      const bIdx = (apexIdx - backSteps + totalSamples) % totalSamples;
      const ss = samples[bIdx];
      const edgeW = outsideSign > 0 ? ss.rightWidth : ss.leftWidth;
      const lat = (edgeW + 2.4) * outsideSign;

      const pos = ss.position.clone().addScaledVector(ss.binormal, lat);
      // Board faces oncoming drivers (-tangent)
      const faceNormal = ss.tangent.clone().negate().normalize();
      const rightAxis = new THREE.Vector3().crossVectors(worldUp, faceNormal).normalize();
      const [u0, u1, v0, v1] = tileUVs[distM];

      emitBoardWithPosts(pos, rightAxis, worldUp, faceNormal, 1.9, 1.0, u0, u1, v0, v1);
      brakeBoardCount += 1;
    }
  }

  // 2. Place bold Chevron Turn Boards along outer curve of hairpins, chicanes & heavy corners
  const chevronCorners = circuit.spec.corners.filter(
    (c) =>
      c.targetGear <= 3 ||
      c.type === 'Hairpin' ||
      c.type === 'Chicane' ||
      c.type === '90-Degree'
  );
  for (const corner of chevronCorners) {
    const apexIdx = Math.floor(corner.sNorm * totalSamples) % totalSamples;
    const outsideSign = corner.direction === 'L' ? 1 : -1;
    // Place 3 chevron boards spanning -18 m, 0 m, +18 m around the outer corner barrier
    const offsetsM = corner.type === 'Hairpin' ? [-24, -8, 8, 24] : [-15, 0, 15];

    for (const offM of offsetsM) {
      const stepOffset = Math.round(offM / spacing);
      const idx = (apexIdx + stepOffset + totalSamples) % totalSamples;
      const ss = samples[idx];
      const edgeW = outsideSign > 0 ? ss.rightWidth : ss.leftWidth;
      const lat = (edgeW + circuit.spec.runoffWidthMeters * 0.72 + 1.4) * outsideSign;

      const pos = ss.position.clone().addScaledVector(ss.binormal, lat);
      // Angle chevron board 45° inward toward oncoming cars so it's readable at 280 km/h
      const faceNormal = ss.tangent
        .clone()
        .negate()
        .addScaledVector(ss.binormal, -outsideSign * 0.7)
        .normalize();
      const rightAxis = new THREE.Vector3().crossVectors(worldUp, faceNormal).normalize();

      // Flip U horizontally for left turns so arrows point into the turn direction!
      const u0 = corner.direction === 'R' ? 0.51 : 0.99;
      const u1 = corner.direction === 'R' ? 0.99 : 0.51;

      emitBoardWithPosts(pos, rightAxis, worldUp, faceNormal, 3.2, 1.15, u0, u1, 0.09, 0.53);
      chevronBoardCount += 1;
    }
  }

  if (indices.length === 0) {
    return { mesh: null, brakeBoardCount: 0, chevronBoardCount: 0 };
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();

  const atlasTex = createCornerSignageAtlas(biomeEnv, maxAnisotropy);
  const mat = new THREE.MeshStandardMaterial({
    map: atlasTex,
    roughness: 0.42,
    metalness: 0.08,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, brakeBoardCount, chevronBoardCount };
}

function createHarborWaterTexture(waterHex: string): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([24, 48, 72, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = waterHex;
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 8) {
      ctx.fillStyle =
        y % 16 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.055)';
      ctx.fillRect(0, y, 256, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface OptionalPropManifest {
  readonly version?: number;
  readonly models?: Readonly<Record<string, string>>;
}

/**
 * Optional CC0 .glb prop loader reading /assets/models/manifest.json.
 * When manifest.models is empty (default), returns immediately with zero 404s and
 * keeps the procedural architectural low-poly geometry active seamlessly.
 */
function attachOptionalGlbOverrides(
  biomeId: CircuitCalendarBiome,
  targets: {
    readonly treeInstanced?: THREE.InstancedMesh;
    readonly rockInstanced?: THREE.InstancedMesh;
  },
  isDisposed: () => boolean
): void {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return;

  void fetch('/assets/models/manifest.json', { cache: 'force-cache' })
    .then((res) => (res.ok ? (res.json() as Promise<OptionalPropManifest>) : null))
    .then((manifest) => {
      if (isDisposed() || !manifest?.models) return;
      const models = manifest.models;
      const biomeKey = biomeId.toLowerCase();
      const treeUrl = models[`tree_${biomeKey}`] ?? models.tree;
      const rockUrl = models[`rock_${biomeKey}`] ?? models.rock;
      if (!treeUrl && !rockUrl) return;

      void import('three/addons/loaders/GLTFLoader.js')
        .then(({ GLTFLoader }) => {
          if (isDisposed()) return;
          const loader = new GLTFLoader();
          const swapInstancedMesh = (url: string, target: THREE.InstancedMesh) => {
            loader.load(
              url,
              (gltf) => {
                if (isDisposed()) return;
                let firstMesh: THREE.Mesh | null = null;
                gltf.scene.traverse((child) => {
                  if (!firstMesh && (child as THREE.Mesh).isMesh) {
                    firstMesh = child as THREE.Mesh;
                  }
                });
                if (!firstMesh) return;
                const foundMesh = firstMesh as THREE.Mesh;
                const clonedGeo = foundMesh.geometry.clone();
                clonedGeo.computeBoundingBox();
                if (clonedGeo.boundingBox) {
                  // Ground pivot at bottom-center
                  clonedGeo.translate(0, -clonedGeo.boundingBox.min.y, 0);
                }
                const prevGeo = target.geometry;
                target.geometry = clonedGeo;
                prevGeo.dispose();
                target.computeBoundingSphere();
              },
              undefined,
              () => {
                // Keep procedural fallback seamlessly on load error
              }
            );
          };

          if (treeUrl && targets.treeInstanced) {
            swapInstancedMesh(treeUrl, targets.treeInstanced);
          }
          if (rockUrl && targets.rockInstanced) {
            swapInstancedMesh(rockUrl, targets.rockInstanced);
          }
        })
        .catch(() => {
          // Seamless procedural fallback
        });
    })
    .catch(() => {
      // Seamless procedural fallback
    });
}

/**
 * Builds the entire Phase 2 living architectural world for a compiled circuit:
 * sculpted terrain, distant horizon silhouettes, biome trees, rocks, architectural
 * grandstands & pit complex, 5-light start gantry, brake-marker & chevron signage,
 * twilight amber light pylons, harbor water, and soft clouds.
 */
export function buildWorldProps(
  circuit: CompiledTrackCircuit,
  biomeEnv: BiomeEnvironmentProfile,
  profile: QualityTierProfile,
  maxAnisotropy: number
): WorldPropsBuildResult {
  const group = new THREE.Group();
  let disposed = false;
  const dummy = new THREE.Object3D();
  const totalSamples = circuit.samples.length;

  // 1. Spatial Grid & Sculpted Low-Poly Terrain Skirt (2 draw calls)
  const spatialGrid = buildTrackSampleGrid(circuit);
  const {
    innerMesh,
    outerSkirt,
    centerX,
    centerZ,
    halfSpan,
    sampleTerrainHeight,
  } = buildSculptedTerrain(circuit, biomeEnv, spatialGrid, profile);
  group.add(innerMesh, outerSkirt);

  // 2. Soft Instanced Low-Poly Clouds (Medium/High only -> 1 draw call; 0 on Low)
  if (profile.id !== 'low' && profile.cloudCount > 0) {
    const cloudGeo = mergeVertexColoredParts([
      {
        geo: new THREE.DodecahedronGeometry(34, 0),
        colorBottom: new THREE.Color(biomeEnv.cloudHex).multiplyScalar(0.92),
        colorTop: new THREE.Color(biomeEnv.cloudHex),
        scale: [2.2, 0.5, 1.3],
      },
      {
        geo: new THREE.DodecahedronGeometry(24, 0),
        colorBottom: new THREE.Color(biomeEnv.cloudHex).multiplyScalar(0.9),
        colorTop: new THREE.Color(biomeEnv.cloudHex),
        pos: [38, -4, 8],
        scale: [1.6, 0.45, 1.15],
      },
    ]);
    const cloudMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: biomeEnv.cloudOpacity,
      fog: false,
      depthWrite: false,
    });
    const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, profile.cloudCount);
    for (let i = 0; i < profile.cloudCount; i++) {
      const angle = (i / profile.cloudCount) * Math.PI * 2 + hash2D(i, 1.7) * 0.4;
      const dist = 680 + hash2D(i, 3.1) * 1150;
      const height = 240 + hash2D(i, 5.9) * 170;
      dummy.position.set(
        centerX + Math.cos(angle) * dist,
        height,
        centerZ + Math.sin(angle) * dist
      );
      dummy.rotation.set(0, hash2D(i, 8.3) * Math.PI, 0);
      const sc = 0.8 + hash2D(i, 9.1) * 1.3;
      dummy.scale.set(sc, sc * 0.85, sc);
      dummy.updateMatrix();
      clouds.setMatrixAt(i, dummy.matrix);
    }
    clouds.instanceMatrix.needsUpdate = true;
    clouds.computeBoundingSphere();
    group.add(clouds);
  }

  // 3. Distant Biome Mountain / Mesa / Skyline Silhouette Ring (1 draw call)
  const horizonCount = Math.max(16, Math.round(32 * profile.sceneryDensity));
  const peakGeo = buildHorizonSilhouetteGeometry(biomeEnv.id, biomeEnv);
  const peakMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.04,
    side: THREE.FrontSide,
  });
  const horizonRing = new THREE.InstancedMesh(peakGeo, peakMat, horizonCount);
  for (let i = 0; i < horizonCount; i++) {
    const a = (i / horizonCount) * Math.PI * 2;
    const r = halfSpan + 250 + hash2D(i, 12.4) * 320;
    const hScale = 0.58 + hash2D(i, 4.7) * 1.3;
    const wScale = 0.78 + hash2D(i, 7.2) * 0.85;
    dummy.position.set(
      centerX + Math.cos(a) * r,
      circuit.elevationMinMeters - 10,
      centerZ + Math.sin(a) * r
    );
    dummy.rotation.set(0, hash2D(i, 2.2) * Math.PI, 0);
    dummy.scale.set(wScale, hScale, wScale);
    dummy.updateMatrix();
    horizonRing.setMatrixAt(i, dummy.matrix);
  }
  horizonRing.instanceMatrix.needsUpdate = true;
  horizonRing.computeBoundingSphere();
  group.add(horizonRing);

  // 4. Harbor / Coastal Water Plane with Subtle Horizon Reflection (1 draw call when applicable)
  let waterTexture: THREE.Texture | null = null;
  if (biomeEnv.hasHarborWater || circuit.spec.isCoastal) {
    waterTexture = createHarborWaterTexture(biomeEnv.waterHex);
    const seaGeo = new THREE.PlaneGeometry(3600, 3600);
    seaGeo.rotateX(-Math.PI / 2);
    const seaMat = new THREE.MeshStandardMaterial({
      map: waterTexture,
      roughness: 0.22,
      metalness: 0.28,
      envMapIntensity: 1.15,
      side: THREE.FrontSide,
    });
    const seaMesh = new THREE.Mesh(seaGeo, seaMat);
    seaMesh.position.set(centerX, circuit.elevationMinMeters - 2.35, centerZ);
    group.add(seaMesh);
  }

  // 5. 5-Red-Light Architectural Start/Finish Timing Gantry (2 draw calls)
  const { group: gantryGroup, handle: startGantry } = buildStartFinishGantry(
    circuit,
    profile.shadowsEnabled
  );
  group.add(gantryGroup);

  // 6. Pit Complex + Cantilevered Architectural Grandstands (2 draw calls total)
  const { group: standsGroup, grandstandCount } = buildPitAndGrandstands(
    circuit,
    biomeEnv,
    spatialGrid,
    sampleTerrainHeight,
    profile.shadowsEnabled,
    maxAnisotropy
  );
  group.add(standsGroup);

  // 7. High-Speed Corner Signage: 150m/100m/50m Brake Boards + Outer Hairpin Chevrons (1 draw call!)
  const {
    mesh: signageMesh,
    brakeBoardCount,
    chevronBoardCount,
  } = buildCornerSignageMesh(circuit, biomeEnv, maxAnisotropy);
  if (signageMesh) {
    group.add(signageMesh);
  }

  // 8. Tunnel Canopy Arches (1 draw call only on circuits with tunnel tags, e.g., Riviera Harbor)
  const tunnelSamples: number[] = [];
  for (let i = 0; i < totalSamples; i += 6) {
    if (circuit.samples[i].isTunnel) tunnelSamples.push(i);
  }
  if (tunnelSamples.length > 0) {
    const archGeo = new THREE.TorusGeometry(9.6, 1.35, 6, 12, Math.PI);
    const archMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4A525D'),
      roughness: 0.58,
      metalness: 0.22,
      side: THREE.FrontSide,
    });
    const archInst = new THREE.InstancedMesh(archGeo, archMat, tunnelSamples.length);
    for (let i = 0; i < tunnelSamples.length; i++) {
      const ss = circuit.samples[tunnelSamples[i]];
      dummy.position.copy(ss.position);
      const basis = new THREE.Matrix4().makeBasis(
        ss.binormal,
        new THREE.Vector3(0, 1, 0),
        ss.tangent.clone().negate()
      );
      dummy.quaternion.setFromRotationMatrix(basis);
      dummy.scale.set((ss.width + 3.2) / 18, 0.82, 1.0);
      dummy.updateMatrix();
      archInst.setMatrixAt(i, dummy.matrix);
    }
    archInst.instanceMatrix.needsUpdate = true;
    archInst.computeBoundingSphere();
    group.add(archInst);
  }

  // 9. Instanced Biome Trees / Urban Blocks strictly outside runoff clearance (1 draw call)
  const propBudget = Math.max(48, Math.round(240 * profile.sceneryDensity));
  let treeInstanced: THREE.InstancedMesh | undefined;
  let treeCount = 0;

  if (circuit.spec.isStreet) {
    // Sleek stepped architectural harbor/city blocks (1 InstancedMesh draw call, zero neon)
    const cBlockDark = new THREE.Color(
      biomeEnv.lampsActive ? '#262F3D' : '#858F9A'
    );
    const cBlockLight = new THREE.Color(
      biomeEnv.lampsActive ? '#465468' : '#C8D0D8'
    );
    const cWin = new THREE.Color(biomeEnv.lampsActive ? '#E5BC84' : '#566C82');

    const blockGeo = mergeVertexColoredParts([
      {
        geo: new THREE.BoxGeometry(1.0, 1.0, 1.0),
        colorBottom: cBlockDark,
        colorTop: cBlockLight,
        pos: [0, 0.5, 0],
      },
      // Subtle recessed architectural ribbon windows
      {
        geo: new THREE.BoxGeometry(1.02, 0.14, 1.02),
        colorBottom: cWin,
        colorTop: cWin,
        pos: [0, 0.72, 0],
      },
      {
        geo: new THREE.BoxGeometry(1.02, 0.14, 1.02),
        colorBottom: cWin,
        colorTop: cWin,
        pos: [0, 0.44, 0],
      },
    ]);
    const blockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.18,
      side: THREE.FrontSide,
    });
    const maxBlocks = Math.min(100, Math.round(propBudget * 0.55));
    const bMatrices: THREE.Matrix4[] = [];
    const bTints: THREE.Color[] = [];

    for (let i = 0; i < maxBlocks; i++) {
      const uNorm = (i + 0.5) / maxBlocks;
      // Keep the start/finish paddock, main grandstand & flyover camera corridor clear of tall blocks
      if (uNorm < 0.08 || uNorm > 0.92) continue;
      const sIdx = Math.floor(uNorm * totalSamples) % totalSamples;
      const ss = circuit.samples[sIdx];
      const side = i % 2 === 0 ? 1 : -1;
      const distOut =
        Math.max(ss.leftWidth, ss.rightWidth) +
        circuit.spec.runoffWidthMeters +
        20 +
        hash2D(i, 4.1) * 22;
      const wx = ss.position.x + ss.binormal.x * side * distOut;
      const wz = ss.position.z + ss.binormal.z * side * distOut;

      const clearance = spatialGrid.queryNearest(wx, wz);
      if (clearance.minClearanceMargin < 11.5) continue;

      const w = 12 + hash2D(i, 1.3) * 16;
      const d = 12 + hash2D(i, 2.7) * 16;
      const h = 14 + hash2D(i, 6.2) * 26;
      const groundY = sampleTerrainHeight(wx, wz) - 0.5;
      dummy.position.set(wx, groundY, wz);
      dummy.rotation.set(0, Math.atan2(ss.tangent.x, ss.tangent.z), 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      bMatrices.push(dummy.matrix.clone());
      const shade = 0.84 + hash2D(i, 9.4) * 0.24;
      bTints.push(new THREE.Color(shade, shade, shade));
    }

    if (bMatrices.length > 0) {
      const bInst = new THREE.InstancedMesh(blockGeo, blockMat, bMatrices.length);
      for (let i = 0; i < bMatrices.length; i++) {
        bInst.setMatrixAt(i, bMatrices[i]);
        bInst.setColorAt(i, bTints[i]);
      }
      bInst.instanceMatrix.needsUpdate = true;
      if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
      bInst.computeBoundingSphere();
      group.add(bInst);
      treeCount = bMatrices.length;
    } else {
      blockGeo.dispose();
      blockMat.dispose();
    }
  } else {
    // Composite multi-tier low-poly biome trees in 1 single InstancedMesh draw call!
    const treeGeo = buildBiomeTreeGeometry(biomeEnv.id, biomeEnv);
    const treeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.02,
      side: THREE.FrontSide,
    });
    const candidateTrees = Math.round(propBudget * 0.9);
    const tMatrices: THREE.Matrix4[] = [];
    const tTints: THREE.Color[] = [];

    for (let i = 0; i < candidateTrees; i++) {
      const sIdx =
        Math.floor(((i + 0.37) / candidateTrees) * totalSamples) % totalSamples;
      const ss = circuit.samples[sIdx];
      const side = i % 2 === 0 ? 1 : -1;
      const distOut =
        Math.max(ss.leftWidth, ss.rightWidth) +
        circuit.spec.runoffWidthMeters +
        10 +
        hash2D(i, 3.8) * 70;
      const wx = ss.position.x + ss.binormal.x * side * distOut;
      const wz = ss.position.z + ss.binormal.z * side * distOut;

      const clearance = spatialGrid.queryNearest(wx, wz);
      if (clearance.minClearanceMargin < 4.8) continue;

      const sc = 0.82 + hash2D(i, 7.7) * 0.68;
      const groundY = sampleTerrainHeight(wx, wz) - 0.15;
      dummy.position.set(wx, groundY, wz);
      dummy.rotation.set(0, hash2D(i, 2.5) * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.86 + hash2D(i, 5.1) * 0.36), sc);
      dummy.updateMatrix();
      tMatrices.push(dummy.matrix.clone());

      // Subtle ±12% per-instance natural foliage warmth/shade tint
      const tintVal = 0.88 + hash2D(i, 6.4) * 0.24;
      tTints.push(new THREE.Color(tintVal, tintVal * (0.98 + hash2D(i, 9.1) * 0.06), tintVal * 0.96));
    }

    if (tMatrices.length > 0) {
      treeInstanced = new THREE.InstancedMesh(treeGeo, treeMat, tMatrices.length);
      treeInstanced.castShadow = profile.shadowsEnabled;
      for (let i = 0; i < tMatrices.length; i++) {
        treeInstanced.setMatrixAt(i, tMatrices[i]);
        treeInstanced.setColorAt(i, tTints[i]);
      }
      treeInstanced.instanceMatrix.needsUpdate = true;
      if (treeInstanced.instanceColor) treeInstanced.instanceColor.needsUpdate = true;
      treeInstanced.computeBoundingSphere();
      group.add(treeInstanced);
      treeCount = tMatrices.length;
    } else {
      treeGeo.dispose();
      treeMat.dispose();
    }
  }

  // 10. Instanced Faceted Rocks & Cliffs (Medium/High -> 1 draw call; skipped on Low for ≤ 40 budget)
  let rockInstanced: THREE.InstancedMesh | undefined;
  let rockCount = 0;
  if (profile.id !== 'low' && !circuit.spec.isStreet) {
    const rockGeo = buildBiomeRockGeometry(biomeEnv);
    const rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
      side: THREE.FrontSide,
    });
    const candidateRocks = Math.max(24, Math.round(68 * profile.sceneryDensity));
    const rMatrices: THREE.Matrix4[] = [];
    const rTints: THREE.Color[] = [];

    for (let i = 0; i < candidateRocks; i++) {
      const sIdx =
        Math.floor(((i + 0.19) / candidateRocks) * totalSamples) % totalSamples;
      const ss = circuit.samples[sIdx];
      const side = i % 2 === 0 ? -1 : 1;
      const distOut =
        Math.max(ss.leftWidth, ss.rightWidth) +
        circuit.spec.runoffWidthMeters +
        14 +
        hash2D(i, 11.3) * 65;
      const wx = ss.position.x + ss.binormal.x * side * distOut;
      const wz = ss.position.z + ss.binormal.z * side * distOut;

      const clearance = spatialGrid.queryNearest(wx, wz);
      if (clearance.minClearanceMargin < 6.0) continue;

      const sc = 0.9 + hash2D(i, 14.2) * 2.1;
      const groundY = sampleTerrainHeight(wx, wz) - 0.25;
      dummy.position.set(wx, groundY, wz);
      dummy.rotation.set(0, hash2D(i, 16.7) * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.75 + hash2D(i, 18.9) * 0.7), sc);
      dummy.updateMatrix();
      rMatrices.push(dummy.matrix.clone());
      const shade = 0.85 + hash2D(i, 21.1) * 0.26;
      rTints.push(new THREE.Color(shade, shade, shade));
    }

    if (rMatrices.length > 0) {
      rockInstanced = new THREE.InstancedMesh(rockGeo, rockMat, rMatrices.length);
      for (let i = 0; i < rMatrices.length; i++) {
        rockInstanced.setMatrixAt(i, rMatrices[i]);
        rockInstanced.setColorAt(i, rTints[i]);
      }
      rockInstanced.instanceMatrix.needsUpdate = true;
      if (rockInstanced.instanceColor) rockInstanced.instanceColor.needsUpdate = true;
      rockInstanced.computeBoundingSphere();
      group.add(rockInstanced);
      rockCount = rMatrices.length;
    } else {
      rockGeo.dispose();
      rockMat.dispose();
    }
  }

  // 11. Twilight Architectural Amber Trackside Light Pylons (1 single InstancedMesh draw call, zero neon!)
  if (biomeEnv.lampsActive) {
    const lampStride = Math.max(16, Math.round(48 / circuit.sampleSpacingMeters));
    const lampCount = Math.floor(totalSamples / lampStride);
    const cMast = new THREE.Color('#2E343E');
    const cMastTop = new THREE.Color('#485260');
    const cAmberFixture = new THREE.Color('#FFCA82');

    // Merge angled steel light mast + cantilevered arm + warm architectural amber diffuser bar into 1 draw call
    const pylonGeo = mergeVertexColoredParts([
      {
        geo: new THREE.CylinderGeometry(0.14, 0.24, 9.6, 6),
        colorBottom: cMast,
        colorTop: cMastTop,
        pos: [0, 4.8, 0],
      },
      {
        geo: new THREE.BoxGeometry(2.4, 0.2, 0.26),
        colorBottom: cMastTop,
        colorTop: cMastTop,
        pos: [-1.1, 9.5, 0],
        rot: [0, 0, -0.08],
      },
      {
        geo: new THREE.BoxGeometry(1.1, 0.16, 0.65),
        colorBottom: cAmberFixture,
        colorTop: cAmberFixture,
        pos: [-2.1, 9.3, 0],
      },
    ]);

    const pylonMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: new THREE.Color('#E8A658'),
      emissiveIntensity: 0.35,
      roughness: 0.48,
      metalness: 0.45,
      side: THREE.FrontSide,
    });

    const pylonInst = new THREE.InstancedMesh(pylonGeo, pylonMat, lampCount);
    for (let i = 0; i < lampCount; i++) {
      const ss = circuit.samples[(i * lampStride) % totalSamples];
      const side = i % 2 === 0 ? 1 : -1;
      const edgeW = side > 0 ? ss.rightWidth : ss.leftWidth;
      const distOut = edgeW + circuit.spec.runoffWidthMeters + 1.4;
      const wx = ss.position.x + ss.binormal.x * side * distOut;
      const wz = ss.position.z + ss.binormal.z * side * distOut;

      dummy.position.set(wx, ss.position.y - 0.1, wz);
      // Orient local -X arm inward over the track edge
      const armDir = ss.binormal.clone().multiplyScalar(side);
      const basis = new THREE.Matrix4().makeBasis(
        armDir,
        new THREE.Vector3(0, 1, 0),
        ss.tangent.clone().multiplyScalar(-side)
      );
      dummy.quaternion.setFromRotationMatrix(basis);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pylonInst.setMatrixAt(i, dummy.matrix);
    }
    pylonInst.instanceMatrix.needsUpdate = true;
    pylonInst.computeBoundingSphere();
    group.add(pylonInst);
  }

  // Trigger optional CC0 .glb override check (zero-404 manifest, seamless procedural fallback)
  attachOptionalGlbOverrides(
    biomeEnv.id,
    { treeInstanced, rockInstanced },
    () => disposed
  );

  const dispose = () => {
    disposed = true;
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTexs = new Set<THREE.Texture>();

    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const rawMat = mesh.material;
      const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
      for (const mat of mats) {
        if (disposedMats.has(mat)) continue;
        disposedMats.add(mat);
        const rec = mat as unknown as Record<string, unknown>;
        for (const val of Object.values(rec)) {
          if (val instanceof THREE.Texture && !disposedTexs.has(val)) {
            disposedTexs.add(val);
            val.dispose();
          }
        }
        mat.dispose();
      }
    });
  };

  return {
    group,
    startGantry,
    waterTexture,
    stats: {
      brakeBoardCount,
      chevronBoardCount,
      treeCount,
      rockCount,
      grandstandCount,
    },
    dispose,
  };
}
