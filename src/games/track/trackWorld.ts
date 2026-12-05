import * as THREE from 'three';
import type { QualityTierProfile } from './qualityTiers.ts';
import type { CompiledTrackCircuit } from './trackData.ts';
import {
  type BiomeEnvironmentProfile,
  getBiomeEnvironment,
} from './world/EnvironmentManager.ts';
import {
  buildTrackGeometryBundle,
  type PhysicsRibbonData,
} from './world/TrackGeometryBuilder.ts';
import { buildRacingLineCoachMesh } from './world/RacingLineCoach.ts';
import {
  buildWorldProps,
  type StartGantryHandle,
  type WorldPropsBuildResult,
} from './world/WorldPropsBuilder.ts';

export type { StartGantryHandle };

export interface BuiltTrackWorld {
  readonly group: THREE.Group;
  readonly biomeEnv: BiomeEnvironmentProfile;
  readonly sunDirection: THREE.Vector3;
  readonly startGantry: StartGantryHandle;
  readonly racingLineMesh: THREE.Mesh;
  readonly seaTexture: THREE.Texture | null;
  readonly physicsRibbon: PhysicsRibbonData;
  readonly propsStats: WorldPropsBuildResult['stats'];
  readonly dispose: () => void;
}

/**
 * Recursively disposes every geometry, material, and texture inside a Three.js subtree
 * so repeated circuit switches return WebGL GPU memory cleanly to baseline.
 */
export function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTexs = new Set<THREE.Texture>();

  root.traverse((obj) => {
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
      const record = mat as unknown as Record<string, unknown>;
      for (const val of Object.values(record)) {
        if (val instanceof THREE.Texture && !disposedTexs.has(val)) {
          disposedTexs.add(val);
          val.dispose();
        }
      }
      mat.dispose();
    }
  });
}

function createProceduralAsphaltTexture(
  asphaltHex: string,
  maxAnisotropy: number
): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([46, 48, 53, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = asphaltHex;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle darker rubbered-in racing groove down center
    const groove = ctx.createLinearGradient(0, 0, 512, 0);
    groove.addColorStop(0, 'rgba(0,0,0,0.0)');
    groove.addColorStop(0.28, 'rgba(0,0,0,0.16)');
    groove.addColorStop(0.5, 'rgba(0,0,0,0.08)');
    groove.addColorStop(0.72, 'rgba(0,0,0,0.16)');
    groove.addColorStop(1, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = groove;
    ctx.fillRect(0, 0, 512, 512);

    // Deterministic mineral aggregate grain
    for (let i = 0; i < 4200; i++) {
      const gx = (i * 73) % 512;
      const gy = (i * 197 + Math.floor(i / 7) * 19) % 512;
      const bright = i % 3 === 0 ? 255 : 0;
      const alpha = i % 3 === 0 ? 0.045 : 0.06;
      ctx.fillStyle = `rgba(${bright},${bright},${bright},${alpha})`;
      ctx.fillRect(gx, gy, 2, 2);
    }

    // Crisp white track-limit boundary lines
    ctx.fillStyle = 'rgba(245, 245, 247, 0.92)';
    ctx.fillRect(10, 0, 9, 512);
    ctx.fillRect(493, 0, 9, 512);

    // Subtle dashed center reference ticks
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    for (let y = 0; y < 512; y += 64) {
      ctx.fillRect(254, y + 8, 4, 24);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createCheckeredStartTexture(maxAnisotropy: number): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([240, 240, 240, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cols = 16;
    const rows = 4;
    const cw = 256 / cols;
    const ch = 64 / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#F5F5F7' : '#1A1C20';
        ctx.fillRect(c * cw, r * ch, cw, ch);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function buildRacingLineMesh(circuit: CompiledTrackCircuit): THREE.Mesh {
  return buildRacingLineCoachMesh(circuit, null);
}

/**
 * Orchestrates the complete procedural PolyTrack+ world for a compiled circuit:
 * - Phase 1 welded road, kerbs, runoff aprons, solid 3D barriers, viaducts & physics ribbon
 * - Phase 2 sculpted terrain, biome trees/rocks/horizons, cantilevered grandstands,
 *   5-light timing gantry, brake-marker & chevron signage, twilight amber pylons & harbor water
 * - Strictly honors Low (<= 40) and Medium (<= 65) draw-call budgets with full GPU disposal.
 */
export function buildTrackWorld(
  circuit: CompiledTrackCircuit,
  profile: QualityTierProfile,
  maxAnisotropy: number
): BuiltTrackWorld {
  const group = new THREE.Group();
  const biomeEnv = getBiomeEnvironment(circuit.spec.calendarBiome);

  const elevRad = THREE.MathUtils.degToRad(biomeEnv.sunElevationDeg);
  const azimRad = THREE.MathUtils.degToRad(biomeEnv.sunAzimuthDeg);
  const sunDirection = new THREE.Vector3(
    Math.cos(elevRad) * Math.sin(azimRad),
    Math.sin(elevRad),
    Math.cos(elevRad) * Math.cos(azimRad)
  ).normalize();

  // 1. Phase 1 Welded Track Geometry Bundle (FrontSide only, verified upward winding)
  const asphaltTex = createProceduralAsphaltTexture(
    biomeEnv.asphaltHex,
    maxAnisotropy
  );
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.04,
    side: THREE.FrontSide,
  });

  const checkTex = createCheckeredStartTexture(maxAnisotropy);
  const checkMat = new THREE.MeshStandardMaterial({
    map: checkTex,
    roughness: 0.72,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Sync circuit kerb/runoff colors to the 4 canonical PolyTrack+ natural-light biomes
  const biomeSyncedCircuit: CompiledTrackCircuit = {
    ...circuit,
    biome: {
      ...circuit.biome,
      asphaltHex: biomeEnv.asphaltHex,
      curbPrimaryHex: biomeEnv.curbPrimaryHex,
      curbSecondaryHex: biomeEnv.curbSecondaryHex,
      groundHex: biomeEnv.groundPrimaryHex,
      groundSecondaryHex: biomeEnv.groundSecondaryHex,
      cliffHex: biomeEnv.cliffHex,
      runoffHex: biomeEnv.runoffHex,
      gravelHex: biomeEnv.gravelHex,
      foliagePrimaryHex: biomeEnv.foliagePrimaryHex,
      foliageSecondaryHex: biomeEnv.foliageSecondaryHex,
      rockHex: biomeEnv.rockHex,
      horizonHex: biomeEnv.horizonHex,
      seaHex: biomeEnv.waterHex,
    },
  };

  const trackBundle = buildTrackGeometryBundle(biomeSyncedCircuit, {
    asphaltMaterial: roadMat,
    checkeredMaterial: checkMat,
    chunkLengthMeters: profile.chunkLengthMeters,
    shadowsEnabled: profile.shadowsEnabled,
  });

  for (const chunkMesh of trackBundle.roadChunks) {
    group.add(chunkMesh);
  }
  group.add(trackBundle.startLineMesh, trackBundle.gridSlotsMesh);
  if (trackBundle.kerbsMesh) {
    group.add(trackBundle.kerbsMesh);
  }
  group.add(
    trackBundle.runoffMesh,
    trackBundle.barriersMesh,
    trackBundle.viaductGroup
  );

  // 2. Phase 2 Living World Props, Terrain, Grandstands, Gantry & Corner Signage
  const props = buildWorldProps(circuit, biomeEnv, profile, maxAnisotropy);
  group.add(props.group);

  // 3. Optional 1-Draw-Call Coloured Racing Line Ribbon (hidden unless toggled on)
  const racingLineMesh = buildRacingLineMesh(circuit);
  group.add(racingLineMesh);

  return {
    group,
    biomeEnv,
    sunDirection,
    startGantry: props.startGantry,
    racingLineMesh,
    seaTexture: props.waterTexture,
    physicsRibbon: trackBundle.physicsRibbon,
    propsStats: props.stats,
    dispose: () => {
      props.dispose();
      group.remove(props.group);
      disposeObjectTree(group);
    },
  };
}

export interface CircuitDisposalCycleStats {
  readonly trackId: string;
  readonly activeGeometriesDuringMount: number;
  readonly activeTexturesDuringMount: number;
  readonly activeGeometriesAfterDispose: number;
  readonly activeTexturesAfterDispose: number;
}

export interface FiveCircuitDisposalAuditResult {
  readonly baselineGeometries: number;
  readonly baselineTextures: number;
  readonly cycles: readonly CircuitDisposalCycleStats[];
  readonly maxPostDisposeGeometryDrift: number;
  readonly maxPostDisposeTextureDrift: number;
  readonly passedWithinPlusMinus2: boolean;
}

/**
 * Cycles through 5 consecutive circuits, building each procedural world and tracking
 * Three.js BufferGeometry & Texture GPU lifecycle ('dispose' events mirroring renderer.info.memory),
 * asserting geometries and textures return within ±2 of baseline after each dispose.
 */
export function runFiveCircuitDisposalAudit(
  circuits: readonly CompiledTrackCircuit[],
  profile: QualityTierProfile
): FiveCircuitDisposalAuditResult {
  const activeGeos = new Set<THREE.BufferGeometry>();
  const activeTexs = new Set<THREE.Texture>();

  const registerSceneResources = (root: THREE.Object3D) => {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !activeGeos.has(mesh.geometry)) {
        const geo = mesh.geometry;
        activeGeos.add(geo);
        const onDispose = () => {
          activeGeos.delete(geo);
          geo.removeEventListener('dispose', onDispose);
        };
        geo.addEventListener('dispose', onDispose);
      }
      const rawMat = mesh.material;
      const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
      for (const mat of mats) {
        const record = mat as unknown as Record<string, unknown>;
        for (const val of Object.values(record)) {
          if (val instanceof THREE.Texture && !activeTexs.has(val)) {
            const tex = val;
            activeTexs.add(tex);
            const onTexDispose = () => {
              activeTexs.delete(tex);
              tex.removeEventListener('dispose', onTexDispose);
            };
            tex.addEventListener('dispose', onTexDispose);
          }
        }
      }
    });
  };

  const baselineGeometries = activeGeos.size;
  const baselineTextures = activeTexs.size;
  const cycles: CircuitDisposalCycleStats[] = [];
  let maxPostDisposeGeometryDrift = 0;
  let maxPostDisposeTextureDrift = 0;

  for (const circuit of circuits) {
    const world = buildTrackWorld(circuit, profile, 4);
    registerSceneResources(world.group);

    const activeGeometriesDuringMount = activeGeos.size;
    const activeTexturesDuringMount = activeTexs.size;

    world.dispose();

    const activeGeometriesAfterDispose = activeGeos.size;
    const activeTexturesAfterDispose = activeTexs.size;

    const geoDrift = Math.abs(activeGeometriesAfterDispose - baselineGeometries);
    const texDrift = Math.abs(activeTexturesAfterDispose - baselineTextures);
    if (geoDrift > maxPostDisposeGeometryDrift) {
      maxPostDisposeGeometryDrift = geoDrift;
    }
    if (texDrift > maxPostDisposeTextureDrift) {
      maxPostDisposeTextureDrift = texDrift;
    }

    cycles.push({
      trackId: circuit.spec.id,
      activeGeometriesDuringMount,
      activeTexturesDuringMount,
      activeGeometriesAfterDispose,
      activeTexturesAfterDispose,
    });
  }

  return {
    baselineGeometries,
    baselineTextures,
    cycles,
    maxPostDisposeGeometryDrift,
    maxPostDisposeTextureDrift,
    passedWithinPlusMinus2:
      maxPostDisposeGeometryDrift <= 2 && maxPostDisposeTextureDrift <= 2,
  };
}
