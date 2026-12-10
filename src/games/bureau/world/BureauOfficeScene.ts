import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DetectiveWardrobeConfig } from '../../../shared/protocol.ts';
import { AvatarAnimator } from '../characters/AvatarAnimator.ts';
import {
  DetectiveAvatar,
  loadDetectiveWardrobeFromStorage,
} from '../characters/DetectiveAvatar.ts';
import { DetectiveNpcController } from '../characters/DetectiveNpcController.ts';
import type { BureauEngine } from '../engine/BureauEngine.ts';
import {
  type BureauInteractionSystem,
  markAsBureauInteractable,
} from '../engine/InteractionSystem.ts';
import {
  applyBakedVertexAO,
  OBSIDIAN_FORENSIC_PALETTE,
} from '../engine/ProceduralMaterials.ts';
import type { BureauParticleSystem } from '../fx/ParticleSystem.ts';
import type { BureauPhysicsWorld } from '../physics/PhysicsWorld.ts';
import {
  createBureauSignageTexture,
  createDeveloperTrayLiquidMaterial,
  createRaindropWindowMaterial,
} from './BureauOfficeShaders.ts';
import {
  buildDetailedRaincoatWatcherParts,
  createMonsoonNightSkyDome,
  createSiteExhibitTexture,
} from './sites/SiteCommon.ts';

export interface BureauOfficeDimensions {
  readonly mainOffice: {
    readonly width: 10.0;
    readonly depth: 8.0;
    readonly height: 3.4;
    readonly center: readonly [0, 0, 0];
  };
  readonly darkroom: {
    readonly width: 4.0;
    readonly depth: 4.0;
    readonly height: 3.2;
    readonly center: readonly [-7.0, 0, 0];
    readonly doorwayWidth: 1.4;
  };
  readonly northWindow: {
    readonly width: 4.2;
    readonly height: 2.2;
    readonly z: -4.0;
  };
}

export const BUREAU_HQ_DIMENSIONS: BureauOfficeDimensions = {
  mainOffice: { width: 10.0, depth: 8.0, height: 3.4, center: [0, 0, 0] },
  darkroom: {
    width: 4.0,
    depth: 4.0,
    height: 3.2,
    center: [-7.0, 0, 0],
    doorwayWidth: 1.4,
  },
  northWindow: { width: 4.2, height: 2.2, z: -4.0 },
};

export const BUREAU_HQ_SPAWN_POINT: readonly [number, number, number] = [
  0.0, 0.9, 1.35,
];

export interface BureauOfficeCallbacks {
  readonly wardrobeConfig?: DetectiveWardrobeConfig;
  readonly returnVisitCount?: number;
  readonly onInspectItem?: (title: string, detail: string) => void;
  readonly onInteractProp?: (propId: string, title: string, detail: string) => void;
  readonly onCeilingFanClick?: (rotationNumber: number) => void;
  readonly onNpcDialogue?: (speaker: string, line: string) => void;
}

export interface BureauOfficeHandles {
  readonly roomRoot: THREE.Group;
  readonly playerAvatarMesh: THREE.Group;
  readonly detectiveAvatar: DetectiveAvatar;
  readonly detectiveAnimator: AvatarAnimator;
  readonly detectiveNpc: DetectiveNpcController;
  readonly interactableObjects: readonly THREE.Object3D[];
  readonly spawnPoint: readonly [number, number, number];
  readonly darkroomCenterPoint: readonly [number, number, number];
  readonly update: (
    dtSec: number,
    reducedMotion?: boolean,
    playerPosition?: readonly [number, number, number]
  ) => void;
  readonly setLine2Ringing: (ringing: boolean) => void;
  readonly setFireEscapeLatchOpen: (open: boolean) => void;
  readonly flipCardboardBoxForAct3: (flipped: boolean) => void;
  readonly pulseDeveloperTrayRipple: (intensity?: number) => void;
  readonly setBreakerTripped: (tripped: boolean) => void;
  readonly getBreakerTripped: () => boolean;
  readonly setEndingAtmosphere: (
    mode: 'monsoon' | 'police_sunrise',
    progress01?: number
  ) => void;
  readonly getEndingAtmosphere: () => {
    readonly mode: 'monsoon' | 'police_sunrise';
    readonly progress01: number;
  };
  readonly applyReturnVisitMicroScare: (visitCount: number) => void;
  readonly getReturnVisitMicroScareState: () => {
    readonly chairRotatedDeg: number;
    readonly fireEscapeLatchOpen: boolean;
    readonly muddyFootprintsVisible: boolean;
  };
  readonly getCeilingFanRotationCount: () => number;
  readonly dispose: () => void;
}

/**
 * Normalizes a geometry for safe `mergeGeometries` batching (non-indexed, position/normal/uv/color).
 */
function prepareMergedPart(
  rawGeo: THREE.BufferGeometry,
  transform: {
    readonly pos?: readonly [number, number, number];
    readonly rot?: readonly [number, number, number];
    readonly scale?: readonly [number, number, number];
  },
  aoOptions?: {
    readonly floorY?: number;
    readonly ceilingY?: number;
    readonly roomHalfWidth?: number;
    readonly roomHalfDepth?: number;
    readonly minCreaseFactor?: number;
  }
): THREE.BufferGeometry {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  if (transform.scale) {
    geo.scale(transform.scale[0], transform.scale[1], transform.scale[2]);
  }
  if (transform.rot) {
    if (transform.rot[0]) geo.rotateX(transform.rot[0]);
    if (transform.rot[1]) geo.rotateY(transform.rot[1]);
    if (transform.rot[2]) geo.rotateZ(transform.rot[2]);
  }
  if (transform.pos) {
    geo.translate(transform.pos[0], transform.pos[1], transform.pos[2]);
  }

  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  if (!geo.getAttribute('uv')) {
    const count = geo.getAttribute('position').count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }

  applyBakedVertexAO(geo, {
    floorY: aoOptions?.floorY ?? 0,
    ceilingY: aoOptions?.ceilingY ?? 3.4,
    roomHalfWidth: aoOptions?.roomHalfWidth ?? 5.0,
    roomHalfDepth: aoOptions?.roomHalfDepth ?? 4.0,
    minCreaseFactor: aoOptions?.minCreaseFactor ?? 0.48,
  });

  return geo;
}

function createMergedMesh(
  name: string,
  parts: THREE.BufferGeometry[],
  material: THREE.Material,
  options?: { readonly castShadow?: boolean; readonly receiveShadow?: boolean }
): THREE.Mesh {
  const merged = mergeGeometries(parts, false);
  for (const part of parts) {
    part.dispose();
  }
  if (!merged) {
    throw new Error(`BureauOfficeScene: failed to merge geometry batch ${name}`);
  }
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = options?.castShadow ?? true;
  mesh.receiveShadow = options?.receiveShadow ?? true;
  return mesh;
}

/**
 * Builds the complete walkable 3D **Bureau 13 Headquarters — Room 13** overlooking
 * Secunderabad Railway Yard 4 (`src/games/bureau/world/BureauOfficeScene.ts`).
 *
 * Strictly adheres to:
 * - Main Office `10.0m W × 8.0m D × 3.4m H` (`x: 0, z: 0`)
 * - Attached Crimson Darkroom `4.0m W × 4.0m D × 3.2m H` (`x: -7.0, z: 0`) via `1.4m` doorway
 * - North Colonial Rain-Streaked Window (`4.2m W × 2.2m H`, `z: -4.0`) + Exterior Street Diorama
 * - All Minute-0 Hero Props physically built, placed, and inspectable via center-screen raycast
 * - Watertight Rapier3D colliders with `>= 1.2m` clear walkways everywhere
 * - Strictly `1` active shadow-casting light (Warm Tungsten Banker's Lamp) & `<= 55` draw calls
 */
export function buildBureauOfficeScene(
  engine: BureauEngine,
  physics: BureauPhysicsWorld,
  interaction: BureauInteractionSystem,
  particles: BureauParticleSystem,
  callbacks?: BureauOfficeCallbacks
): BureauOfficeHandles {
  const roomRoot = new THREE.Group();
  roomRoot.name = 'Bureau13HeadquartersRoom13';

  const mats = engine.materialFactory;
  const plasterMat = mats.getMaterial('damp_colonial_plaster');
  const teakMat = mats.getMaterial('worn_teak_floorboards');
  const tileMat = mats.getMaterial('weathered_railway_tiles');
  const puddleMat = mats.getMaterial('wet_asphalt_puddles');
  const ironMat = mats.getMaterial('brushed_oxidized_iron');
  const manilaMat = mats.getMaterial('manila_paper');
  const brassMat = mats.getMaterial('tungsten_brass');

  // Track room-owned bespoke materials & textures for clean disposal
  const ownedTextures: THREE.Texture[] = [];
  const ownedMaterials: THREE.Material[] = [];

  const registerTexture = (tex: THREE.Texture): THREE.Texture => {
    ownedTextures.push(tex);
    return tex;
  };
  const registerMaterial = <T extends THREE.Material>(mat: T): T => {
    ownedMaterials.push(mat);
    return mat;
  };

  // Bespoke Obsidian Forensic materials for darkroom curtain, raincoat silhouette, red string, CRT, etc.
  const darkCurtainMat = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: '#131417',
      roughness: 0.92,
      metalness: 0.04,
      vertexColors: true,
    })
  );
  const beigeChassisMat = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: '#B8B09C',
      roughness: 0.68,
      metalness: 0.12,
      vertexColors: true,
    })
  );
  const redStringMat = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: '#8C1B1B',
      emissive: '#380909',
      roughness: 0.72,
      metalness: 0.05,
      vertexColors: true,
    })
  );
  const bankerShadeMat = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: '#2A4D3E',
      emissive: '#D4A359',
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.15,
    })
  );
  const line2RedBulbMat = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: '#5C1111',
      emissive: '#9B1C1C',
      emissiveIntensity: 0.55,
      roughness: 0.22,
      metalness: 0.1,
    })
  );
  const line1GreenLedMat = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: '#2E6B47',
      emissive: '#4CA670',
      emissiveIntensity: 0.9,
      roughness: 0.2,
    })
  );
  const matchFlameMat = registerMaterial(
    new THREE.MeshBasicMaterial({
      color: '#FF9E3D',
    })
  );
  const rainWindowMat = registerMaterial(createRaindropWindowMaterial());
  const developerLiquidMat = registerMaterial(createDeveloperTrayLiquidMaterial());

  // Static geometry batch accumulators (keeps entire architecture + furniture within ~8 draw calls!)
  const plasterBatch: THREE.BufferGeometry[] = [];
  const teakBatch: THREE.BufferGeometry[] = [];
  const ironBatch: THREE.BufferGeometry[] = [];
  const asphaltBatch: THREE.BufferGeometry[] = [];
  const tileBatch: THREE.BufferGeometry[] = [];
  const brassBatch: THREE.BufferGeometry[] = [];
  const darkCurtainBatch: THREE.BufferGeometry[] = [];
  const manilaBatch: THREE.BufferGeometry[] = [];

  const pushBox = (
    batch: THREE.BufferGeometry[],
    size: readonly [number, number, number],
    pos: readonly [number, number, number],
    options?: {
      readonly rot?: readonly [number, number, number];
      readonly collide?: boolean;
      readonly segs?: readonly [number, number, number];
      readonly aoRoomHalfW?: number;
      readonly aoRoomHalfD?: number;
      readonly aoCeilY?: number;
    }
  ) => {
    const [sx, sy, sz] = options?.segs ?? [2, 2, 2];
    batch.push(
      prepareMergedPart(
        new THREE.BoxGeometry(size[0], size[1], size[2], sx, sy, sz),
        { pos, rot: options?.rot },
        {
          floorY: 0,
          ceilingY: options?.aoCeilY ?? 3.4,
          roomHalfWidth: options?.aoRoomHalfW ?? 5.0,
          roomHalfDepth: options?.aoRoomHalfD ?? 4.0,
        }
      )
    );
    if (options?.collide) {
      physics.addStaticBox({
        center: pos,
        halfExtents: [size[0] * 0.5, size[1] * 0.5, size[2] * 0.5],
        rotationEulerRad: options.rot,
      });
    }
  };

  // =========================================================================
  // 1. MAIN OFFICE ARCHITECTURE (10.0m W x 8.0m D x 3.4m H, centered x:0, z:0)
  // =========================================================================
  // Main worn teak floorboard slab (subdivided so under-furniture vertex AO bakes cleanly) + Darkroom floorboard slab
  pushBox(teakBatch, [10.4, 0.4, 8.4], [0, -0.2, 0], {
    collide: true,
    segs: [12, 1, 10],
  });
  pushBox(teakBatch, [4.4, 0.4, 4.4], [-7.0, -0.2, 0], {
    collide: true,
    segs: [4, 1, 4],
    aoRoomHalfW: 9.0,
    aoRoomHalfD: 2.0,
    aoCeilY: 3.2,
  });

  // Subtle rain-damp teak floorboard zone within 1.45m of the North Window (z: -3.95 to -2.50)
  // Uses worn teak satin varnish (roughness 0.44-0.68) + thin iron sill condensation drip tray instead of wet plastic asphalt
  pushBox(teakBatch, [4.5, 0.006, 1.42], [0, 0.003, -3.22], {
    segs: [4, 1, 2],
  });
  pushBox(ironBatch, [4.26, 0.014, 0.09], [0, 0.007, -3.91], {
    segs: [1, 1, 1],
  });

  // Main Office Ceiling Slab (y = 3.40 interior face)
  pushBox(plasterBatch, [10.4, 0.3, 8.4], [0, 3.55, 0], {
    collide: true,
    segs: [4, 1, 4],
  });

  // 5 Exposed Colonial Dark-Wood Ceiling Beams + Wall Corbel Brackets & Iron Rivet Plates
  for (const bz of [-3.0, -1.5, 0.0, 1.5, 3.0]) {
    pushBox(teakBatch, [9.95, 0.16, 0.18], [0, 3.32, bz], {
      segs: [1, 1, 1],
    });
    // East & West wall corbel brackets under each ceiling beam
    pushBox(teakBatch, [0.22, 0.24, 0.22], [4.86, 3.16, bz], { segs: [1, 1, 1] });
    pushBox(teakBatch, [0.22, 0.24, 0.22], [-4.86, 3.16, bz], { segs: [1, 1, 1] });
    pushBox(ironBatch, [0.04, 0.18, 0.2], [4.75, 3.28, bz], { segs: [1, 1, 1] });
    pushBox(ironBatch, [0.04, 0.18, 0.2], [-4.75, 3.28, bz], { segs: [1, 1, 1] });
  }

  // Ceiling Ventilation Grate directly above Corkboard (x: 0, y: 3.38, z: 3.2)
  pushBox(ironBatch, [0.76, 0.05, 0.56], [0, 3.375, 3.2], { segs: [1, 1, 1] });
  for (let slat = -2; slat <= 2; slat++) {
    pushBox(ironBatch, [0.68, 0.02, 0.04], [0, 3.345, 3.2 + slat * 0.09], {
      segs: [1, 1, 1],
    });
  }

  // Perimeter Colonial Sandstone Walls (10m x 8m x 3.4m)
  // South Wall (z = +4.0 interior)
  pushBox(plasterBatch, [10.48, 3.4, 0.24], [0, 1.7, 4.12], {
    collide: true,
    segs: [6, 3, 1],
  });
  // East Wall (x = +5.0 interior)
  pushBox(plasterBatch, [0.24, 3.4, 8.48], [5.12, 1.7, 0], {
    collide: true,
    segs: [1, 3, 6],
  });
  // North Wall (z = -4.0 interior) with 4.2m W x 2.2m H Tall Colonial Window Cutout (x in [-2.1, +2.1], y in [1.0, 3.2])
  pushBox(plasterBatch, [10.48, 1.0, 0.24], [0, 0.5, -4.12], {
    segs: [6, 2, 1],
  }); // Lower wall below sill
  pushBox(plasterBatch, [10.48, 0.24, 0.24], [0, 3.28, -4.12], {
    segs: [4, 1, 1],
  }); // Upper header above window
  pushBox(plasterBatch, [3.14, 2.2, 0.24], [-3.67, 2.1, -4.12], {
    segs: [2, 2, 1],
  }); // Left pier
  pushBox(plasterBatch, [3.14, 2.2, 0.24], [3.67, 2.1, -4.12], {
    segs: [2, 2, 1],
  }); // Right pier
  // Single watertight physics collider across the North Wall window plane
  physics.addStaticBox({
    center: [0, 1.7, -4.12],
    halfExtents: [5.24, 1.7, 0.14],
  });

  // Colonial Window Teak Casing, Deep Sill & Oxidized Iron Mullions (4.2m W x 2.2m H)
  pushBox(teakBatch, [4.46, 0.09, 0.42], [0, 1.0, -3.95], { segs: [1, 1, 1] });
  pushBox(teakBatch, [4.46, 0.09, 0.32], [0, 3.18, -3.97], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.11, 2.26, 0.28], [-2.16, 2.09, -3.96], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.11, 2.26, 0.28], [2.16, 2.09, -3.96], { segs: [1, 1, 1] });
  for (const mx of [-2.1, -0.7, 0.7, 2.1]) {
    pushBox(ironBatch, [0.06, 2.2, 0.08], [mx, 2.1, -4.0], { segs: [1, 1, 1] });
  }
  pushBox(ironBatch, [4.2, 0.05, 0.08], [0, 2.15, -4.0], { segs: [1, 1, 1] });
  pushBox(ironBatch, [4.2, 0.035, 0.07], [0, 1.56, -4.0], { segs: [1, 1, 1] });
  pushBox(ironBatch, [4.2, 0.035, 0.07], [0, 2.68, -4.0], { segs: [1, 1, 1] });
  // Brass transom latches on window frame
  pushBox(brassBatch, [0.05, 0.08, 0.05], [-0.7, 1.56, -3.95], { segs: [1, 1, 1] });
  pushBox(brassBatch, [0.05, 0.08, 0.05], [0.7, 1.56, -3.95], { segs: [1, 1, 1] });

  // West Wall (x = -5.0 interior) with 1.4m wide Darkroom Doorway (z in [-0.70, +0.70], clear height 2.35m)
  pushBox(plasterBatch, [0.24, 3.4, 3.42], [-5.12, 1.7, -2.41], {
    collide: true,
    segs: [1, 3, 2],
  });
  pushBox(plasterBatch, [0.24, 3.4, 3.42], [-5.12, 1.7, 2.41], {
    collide: true,
    segs: [1, 3, 2],
  });
  pushBox(plasterBatch, [0.24, 1.05, 1.4], [-5.12, 2.875, 0], {
    collide: true,
    segs: [1, 1, 1],
  });
  // Darkroom Doorframe Jambs, Transom Molding & Brass Curtain Rings on Iron Rod
  pushBox(teakBatch, [0.3, 2.35, 0.09], [-5.06, 1.175, -0.74], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.3, 2.35, 0.09], [-5.06, 1.175, 0.74], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.32, 0.1, 1.58], [-5.06, 2.35, 0], { segs: [1, 1, 1] });
  pushBox(ironBatch, [0.04, 0.04, 1.5], [-5.02, 2.28, 0], { segs: [1, 1, 1] });
  for (let ring = 0; ring < 6; ring++) {
    pushBox(
      brassBatch,
      [0.055, 0.055, 0.018],
      [-5.02, 2.28, -0.58 + ring * 0.22],
      { segs: [1, 1, 1] }
    );
  }

  // Heavy Matte-Black Light-Tight Curtain pushed slightly aside (allows crimson safelight spill onto office floorboards)
  for (let fold = 0; fold < 5; fold++) {
    const zPos = -0.60 + fold * 0.125;
    const xWobble = -5.04 + (fold % 2 === 0 ? 0.032 : -0.024);
    pushBox(darkCurtainBatch, [0.065, 2.24, 0.13], [xWobble, 1.13, zPos], {
      segs: [1, 2, 1],
    });
  }
  // Tied-back right-side curtain fold + brass tieback hook leaving a 0.95m walkable + light-spill opening
  pushBox(darkCurtainBatch, [0.085, 2.24, 0.21], [-5.04, 1.13, 0.6], {
    rot: [0.06, 0, 0],
    segs: [1, 2, 1],
  });
  pushBox(brassBatch, [0.04, 0.04, 0.22], [-4.98, 1.05, 0.62], { segs: [1, 1, 1] });

  // Colonial Teak Baseboards, Chair-Rail Wainscot Trim (y = 1.02m), Wainscot Vertical Stiles & Ceiling Cornice Moldings
  pushBox(teakBatch, [10.0, 0.15, 0.06], [0, 0.075, 3.97], { segs: [1, 1, 1] });
  pushBox(teakBatch, [10.0, 0.15, 0.06], [0, 0.075, -3.97], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.06, 0.15, 8.0], [4.97, 0.075, 0], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.06, 0.15, 3.3], [-4.97, 0.075, -2.35], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.06, 0.15, 3.3], [-4.97, 0.075, 2.35], { segs: [1, 1, 1] });
  // Horizontal Chair-Rail Wainscot Molding (y = 1.02m)
  pushBox(teakBatch, [10.0, 0.065, 0.055], [0, 1.02, 3.97], { segs: [1, 1, 1] });
  pushBox(teakBatch, [10.0, 0.065, 0.055], [0, 1.02, -3.97], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.055, 0.065, 6.8], [4.97, 1.02, -0.55], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.055, 0.065, 2.1], [-4.97, 1.02, -1.78], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.055, 0.065, 3.2], [-4.97, 1.02, 2.35], { segs: [1, 1, 1] });
  // Vertical Wainscot Panel Stiles (y = 0.15m..1.00m)
  for (const wx of [-4.2, -2.6, -1.0, 1.0, 2.6, 4.2]) {
    pushBox(teakBatch, [0.07, 0.86, 0.04], [wx, 0.56, 3.98], { segs: [1, 1, 1] });
    pushBox(teakBatch, [0.07, 0.86, 0.04], [wx, 0.56, -3.98], { segs: [1, 1, 1] });
  }
  for (const wz of [-3.2, -1.8, -0.4, 1.0, 2.1]) {
    pushBox(teakBatch, [0.04, 0.86, 0.07], [4.98, 0.56, wz], { segs: [1, 1, 1] });
  }
  for (const wz of [-2.3, -1.2, 1.2, 2.5, 3.6]) {
    pushBox(teakBatch, [0.04, 0.86, 0.07], [-4.98, 0.56, wz], { segs: [1, 1, 1] });
  }
  // Corner Vertical Pilasters in all 4 room corners
  for (const [cx, cz] of [
    [-4.94, -3.94],
    [4.94, -3.94],
    [-4.94, 3.94],
    [4.94, 3.94],
  ] as const) {
    pushBox(teakBatch, [0.11, 3.3, 0.11], [cx, 1.65, cz], { segs: [1, 1, 1] });
  }
  // Ceiling Cornice Trim
  pushBox(teakBatch, [10.0, 0.11, 0.09], [0, 3.34, 3.96], { segs: [1, 1, 1] });
  pushBox(teakBatch, [10.0, 0.11, 0.09], [0, 3.34, -3.96], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.09, 0.11, 8.0], [4.96, 3.34, 0], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.09, 0.11, 8.0], [-4.96, 3.34, 0], { segs: [1, 1, 1] });

  // =========================================================================
  // 2. ATTACHED CRIMSON DARKROOM (4.0m W x 4.0m D x 3.2m H, West Wing x:-7, z:0)
  // =========================================================================
  // Darkroom Ceiling (y = 3.2m interior)
  pushBox(plasterBatch, [4.24, 0.3, 4.24], [-7.0, 3.35, 0], {
    collide: true,
    aoRoomHalfW: 9.0,
    aoRoomHalfD: 2.0,
    aoCeilY: 3.2,
  });
  // Darkroom West Wall (x = -9.0 interior)
  pushBox(plasterBatch, [0.24, 3.2, 4.24], [-9.12, 1.6, 0], {
    collide: true,
    segs: [1, 3, 2],
    aoRoomHalfW: 9.0,
    aoRoomHalfD: 2.0,
    aoCeilY: 3.2,
  });
  // Darkroom North Wall (z = -2.0 interior)
  pushBox(plasterBatch, [4.24, 3.2, 0.24], [-7.0, 1.6, -2.12], {
    collide: true,
    segs: [2, 3, 1],
    aoRoomHalfW: 9.0,
    aoRoomHalfD: 2.0,
    aoCeilY: 3.2,
  });
  // Darkroom South Wall (z = +2.0 interior)
  pushBox(plasterBatch, [4.24, 3.2, 0.24], [-7.0, 1.6, 2.12], {
    collide: true,
    segs: [2, 3, 1],
    aoRoomHalfW: 9.0,
    aoRoomHalfD: 2.0,
    aoCeilY: 3.2,
  });

  // Darkroom Wet Stainless-Steel Sink Counter along West Wall (x: -8.62, z: 0.0) + Railway Tile Splashback
  pushBox(ironBatch, [0.74, 0.88, 3.1], [-8.62, 0.44, 0], {
    collide: true,
    segs: [1, 1, 2],
  });
  pushBox(tileBatch, [0.06, 0.72, 3.1], [-8.96, 1.24, 0], { segs: [1, 1, 2] });
  // Brass gooseneck faucet + drain pipe on darkroom sink
  pushBox(brassBatch, [0.16, 0.03, 0.03], [-8.86, 1.12, -1.25], { segs: [1, 1, 1] });
  pushBox(brassBatch, [0.03, 0.22, 0.03], [-8.92, 1.01, -1.25], { segs: [1, 1, 1] });
  // Chemical reagent bottles (Developer, Stop Bath, Fixer) & bamboo print tongs along sink counter
  for (let b = 0; b < 4; b++) {
    const bz = 1.15 + b * 0.095;
    brassBatch.push(
      prepareMergedPart(new THREE.CylinderGeometry(0.036, 0.038, 0.16, 8), {
        pos: [-8.78, 0.96, bz],
      })
    );
    pushBox(manilaBatch, [0.01, 0.07, 0.05], [-8.74, 0.96, bz], { segs: [1, 1, 1] });
  }
  // Bamboo print tongs resting across tray ledges
  pushBox(teakBatch, [0.18, 0.014, 0.022], [-8.34, 0.93, -0.44], {
    rot: [0, 0.28, 0.12],
    segs: [1, 1, 1],
  });
  pushBox(teakBatch, [0.18, 0.014, 0.022], [-8.34, 0.93, 0.44], {
    rot: [0, -0.22, 0.12],
    segs: [1, 1, 1],
  });
  // Analog darkroom timer clock on South darkroom counter/wall
  pushBox(ironBatch, [0.16, 0.16, 0.08], [-8.78, 1.38, 1.18], { segs: [1, 1, 1] });
  pushBox(manilaBatch, [0.015, 0.12, 0.12], [-8.69, 1.38, 1.18], { segs: [1, 1, 1] });

  // Darkroom North Counter for 35mm Film Enlarger (x: -6.85, z: -1.64)
  pushBox(teakBatch, [2.5, 0.88, 0.68], [-6.85, 0.44, -1.64], {
    collide: true,
    segs: [2, 1, 1],
  });
  // Boxes of Ilford silver-gelatin photo paper & negative contact sheets on enlarger counter
  pushBox(manilaBatch, [0.28, 0.04, 0.22], [-6.12, 0.90, -1.62], {
    rot: [0, 0.14, 0],
    segs: [1, 1, 1],
  });
  pushBox(darkCurtainBatch, [0.27, 0.035, 0.21], [-6.10, 0.938, -1.60], {
    rot: [0, -0.08, 0],
    segs: [1, 1, 1],
  });

  // Taut Overhead Drying Wires with Clothespins & Hanging Film Strips (y = 2.42)
  for (const wireZ of [-0.55, 0.55]) {
    pushBox(ironBatch, [3.6, 0.012, 0.012], [-7.0, 2.42, wireZ], {
      segs: [1, 1, 1],
    });
    for (let p = 0; p < 5; p++) {
      const px = -8.25 + p * 0.62;
      // Wooden clothespin + hanging silver-gelatin print strip
      pushBox(teakBatch, [0.025, 0.06, 0.02], [px, 2.41, wireZ], {
        segs: [1, 1, 1],
      });
      pushBox(manilaBatch, [0.16, 0.22, 0.008], [px, 2.27, wireZ], {
        rot: [0, 0, (p % 2 === 0 ? 1 : -1) * 0.04],
        segs: [1, 1, 1],
      });
    }
  }

  // =========================================================================
  // 3. EXTERIOR PARALLAX STREET DIORAMA (z: -4.5 to -22.5)
  // =========================================================================
  // Wet Secunderabad Asphalt Road
  pushBox(asphaltBatch, [26.0, 0.24, 17.0], [0, -0.14, -12.5], {
    segs: [4, 1, 4],
  });
  // Near-side & far-side raised stone pavements and kerbs
  pushBox(plasterBatch, [22.0, 0.18, 1.8], [0, -0.02, -5.2], { segs: [2, 1, 1] });
  pushBox(ironBatch, [22.0, 0.2, 0.14], [0, -0.01, -6.12], { segs: [2, 1, 1] });
  pushBox(plasterBatch, [22.0, 0.22, 3.6], [0, -0.01, -14.9], { segs: [2, 1, 1] });
  pushBox(ironBatch, [22.0, 0.24, 0.16], [0, 0.0, -13.06], { segs: [2, 1, 1] });

  // Weathered painted lane center-line dashes & pedestrian crossing stripes on wet asphalt
  for (let dash = -3; dash <= 3; dash++) {
    pushBox(manilaBatch, [1.45, 0.012, 0.14], [dash * 2.6, -0.016, -9.6], {
      segs: [1, 1, 1],
    });
  }
  for (let zStripe = 0; zStripe < 5; zStripe++) {
    pushBox(
      manilaBatch,
      [0.42, 0.012, 1.65],
      [-2.8, -0.016, -7.1 - zStripe * 1.15],
      { segs: [1, 1, 1] }
    );
  }
  // Recessed cast-iron storm drainage grates along the kerb gutters
  for (const gx of [-3.4, 0.4, 3.8]) {
    pushBox(ironBatch, [0.68, 0.03, 0.42], [gx, -0.01, -12.78], { segs: [1, 1, 1] });
    pushBox(darkCurtainBatch, [0.58, 0.035, 0.32], [gx, -0.008, -12.78], {
      segs: [1, 1, 1],
    });
  }

  // Tall 2700K Sodium Streetlamp Poles & Hoods (foreground right x: 2.2, z: -8.5 & far left x: -4.8, z: -12.6)
  for (const [lx, lz, armDir] of [
    [2.2, -8.5, -1],
    [-4.8, -12.6, 1],
  ] as const) {
    ironBatch.push(
      prepareMergedPart(new THREE.CylinderGeometry(0.06, 0.095, 4.6, 8), {
        pos: [lx, 2.25, lz],
      }),
      prepareMergedPart(new THREE.CylinderGeometry(0.13, 0.16, 0.48, 8), {
        pos: [lx, 0.22, lz],
      })
    );
    pushBox(ironBatch, [0.85, 0.08, 0.08], [lx + armDir * 0.38, 4.45, lz], {
      segs: [1, 1, 1],
    });
    pushBox(brassBatch, [0.42, 0.14, 0.24], [lx + armDir * 0.75, 4.38, lz], {
      segs: [1, 1, 1],
    });
  }

  // Street Catenary Utility Poles & Sagging Overhead Power Wires across the vista
  for (const px of [-6.4, 0.2, 6.6]) {
    ironBatch.push(
      prepareMergedPart(new THREE.CylinderGeometry(0.055, 0.08, 5.4, 6), {
        pos: [px, 2.65, -13.15],
      })
    );
    pushBox(ironBatch, [1.05, 0.07, 0.07], [px, 5.05, -13.15], { segs: [1, 1, 1] });
  }
  for (const spanX of [-3.1, 3.4]) {
    pushBox(ironBatch, [3.3, 0.02, 0.02], [spanX - 1.1, 4.92, -13.15], {
      rot: [0, 0, -0.08],
      segs: [1, 1, 1],
    });
    pushBox(ironBatch, [3.3, 0.02, 0.02], [spanX + 1.1, 4.92, -13.15], {
      rot: [0, 0, 0.08],
      segs: [1, 1, 1],
    });
  }

  // Shuttered Deccan Tea Stall across the road (z: -14.0)
  // Back wall, cornice, counterledge, and corrugated rolling shutter
  pushBox(plasterBatch, [6.4, 3.6, 0.45], [-0.4, 1.8, -15.6], { segs: [2, 2, 1] });
  pushBox(plasterBatch, [6.68, 0.22, 0.62], [-0.4, 3.55, -15.55], { segs: [1, 1, 1] });
  pushBox(tileBatch, [4.2, 2.4, 0.12], [-0.8, 1.25, -15.28], { segs: [2, 2, 1] });
  pushBox(teakBatch, [4.35, 0.86, 0.58], [-0.8, 0.48, -14.95], { segs: [2, 1, 1] });
  // Brass chai samovar / kettle & stacked wooden tea-stall crates beside counter
  brassBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.13, 0.11, 0.36, 8), {
      pos: [-2.15, 1.08, -14.92],
    })
  );
  pushBox(teakBatch, [0.52, 0.38, 0.44], [-2.68, 0.28, -13.85], {
    rot: [0, 0.14, 0],
    segs: [1, 1, 1],
  });
  pushBox(teakBatch, [0.48, 0.34, 0.42], [-2.64, 0.64, -13.86], {
    rot: [0, -0.18, 0],
    segs: [1, 1, 1],
  });
  // Sloped Corrugated Awning over Tea Stall with iron support trusses
  pushBox(tileBatch, [5.8, 0.09, 2.45], [-0.6, 2.75, -14.22], {
    rot: [0.18, 0, 0],
    segs: [4, 1, 1],
  });
  // Awning support posts & Wet Concrete Pillar bearing chalked "11:42" (x: 0.95, z: -13.25)
  pushBox(ironBatch, [0.1, 2.7, 0.1], [-3.1, 1.35, -13.35], { segs: [1, 1, 1] });
  pushBox(plasterBatch, [0.58, 2.9, 0.58], [0.95, 1.45, -13.25], {
    segs: [2, 2, 2],
  });

  // Flanking Secunderabad Colonial Shopfronts (Left block x: -6.8 & Right block x: 6.2 at z: -15.4)
  for (const [bx, bw] of [
    [-6.9, 5.4],
    [6.1, 5.6],
  ] as const) {
    pushBox(plasterBatch, [bw, 5.4, 1.4], [bx, 2.7, -15.8], { segs: [2, 2, 1] });
    pushBox(plasterBatch, [bw + 0.3, 0.24, 1.65], [bx, 5.32, -15.75], {
      segs: [1, 1, 1],
    });
    // Mid-level corrugated veranda awning & shuttered ground-floor shop bays
    pushBox(tileBatch, [bw * 0.92, 0.08, 1.45], [bx, 2.62, -14.55], {
      rot: [0.15, 0, 0],
      segs: [2, 1, 1],
    });
    pushBox(teakBatch, [1.65, 2.25, 0.14], [bx - 1.1, 1.15, -15.06], {
      segs: [1, 1, 1],
    });
    pushBox(teakBatch, [1.65, 2.25, 0.14], [bx + 1.1, 1.15, -15.06], {
      segs: [1, 1, 1],
    });
    // Upper-story colonial arched window frames & warm lit window panes
    for (const wxOff of [-1.25, 1.25]) {
      pushBox(teakBatch, [0.88, 1.24, 0.14], [bx + wxOff, 3.92, -15.06], {
        segs: [1, 1, 1],
      });
      pushBox(brassBatch, [0.68, 1.02, 0.16], [bx + wxOff, 3.92, -15.04], {
        segs: [1, 1, 1],
      });
    }
  }

  // Parked Vintage Scooter Silhouette by the Tea Stall Kerb (x: -3.75, z: -12.9)
  ironBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.21, 0.21, 0.09, 8), {
      pos: [-4.15, 0.24, -12.9],
      rot: [Math.PI * 0.5, 0.18, 0],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.21, 0.21, 0.1, 8), {
      pos: [-3.35, 0.24, -12.9],
      rot: [Math.PI * 0.5, 0.18, 0],
    }),
    prepareMergedPart(new THREE.SphereGeometry(0.24, 8, 6), {
      pos: [-3.42, 0.46, -12.9],
    })
  );
  pushBox(ironBatch, [0.12, 0.58, 0.38], [-3.98, 0.54, -12.9], {
    rot: [0, 0.18, -0.22],
    segs: [1, 1, 1],
  });
  pushBox(darkCurtainBatch, [0.42, 0.12, 0.24], [-3.54, 0.62, -12.9], {
    rot: [0, 0.18, 0],
    segs: [1, 1, 1],
  });
  pushBox(brassBatch, [0.08, 0.1, 0.12], [-4.08, 0.88, -12.9], { segs: [1, 1, 1] });

  // Weathered Railway Milepost ("SCR KM 14") on the right kerb (x: 3.15, z: -13.15)
  pushBox(plasterBatch, [0.22, 0.92, 0.14], [3.15, 0.52, -13.15], { segs: [1, 1, 1] });
  pushBox(brassBatch, [0.28, 0.34, 0.16], [3.15, 0.84, -13.15], { segs: [1, 1, 1] });

  // Distant Secunderabad Monsoon Skyline, Rooftop Water Tanks & Yard 4 Signal Gantry silhouettes
  pushBox(plasterBatch, [7.8, 6.8, 1.6], [-8.8, 3.3, -19.2], { segs: [1, 1, 1] });
  pushBox(plasterBatch, [9.6, 6.2, 1.8], [0.6, 3.0, -21.4], { segs: [1, 1, 1] });
  pushBox(plasterBatch, [8.4, 7.2, 1.6], [9.4, 3.5, -18.8], { segs: [1, 1, 1] });
  // Rooftop parapet wall & cylindrical water-tank towers + Yard 4 overhead iron signal gantry
  pushBox(plasterBatch, [3.2, 1.9, 2.2], [-6.2, 7.2, -19.2], { segs: [1, 1, 1] });
  ironBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.68, 0.68, 1.35, 8), {
      pos: [1.8, 6.8, -21.2],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.62, 0.62, 1.25, 8), {
      pos: [8.6, 7.7, -18.6],
    })
  );
  pushBox(ironBatch, [0.22, 6.6, 0.22], [-4.8, 3.2, -17.4], { segs: [1, 1, 1] });
  pushBox(ironBatch, [0.22, 6.6, 0.22], [4.8, 3.2, -17.4], { segs: [1, 1, 1] });
  pushBox(ironBatch, [10.4, 0.28, 0.24], [0, 6.2, -17.4], { segs: [1, 1, 1] });
  pushBox(ironBatch, [0.28, 0.82, 0.28], [1.8, 6.65, -17.4], { segs: [1, 1, 1] });
  pushBox(ironBatch, [0.28, 0.82, 0.28], [-1.8, 6.65, -17.4], { segs: [1, 1, 1] });
  // Warm distant skyline lit windows on high-rise blocks
  for (const [wx, wy, wz] of [
    [-9.6, 4.8, -18.38],
    [-7.8, 5.5, -18.38],
    [-0.8, 4.9, -20.48],
    [1.6, 4.9, -20.48],
    [8.2, 5.4, -17.98],
    [10.2, 4.6, -17.98],
  ] as const) {
    pushBox(brassBatch, [0.56, 0.78, 0.08], [wx, wy, wz], { segs: [1, 1, 1] });
  }

  // Tall Articulated Silhouette in a Grey Raincoat standing beneath the Tea Stall awning (x: -1.15, z: -13.6)
  // Built from 17-part anatomical trench-coat silhouette (boots, shins, flared coat skirt, belted waist,
  // double-breasted storm lapels, upturned collar, structured shoulders, bent arms, cupped hands, fedora brim & crown)
  darkCurtainBatch.push(
    ...buildDetailedRaincoatWatcherParts([-1.15, 0.08, -13.6], 0.08, true)
  );

  // =========================================================================
  // 4. STATIC FURNITURE SHELLS & INTENTIONAL DETECTIVE STORYTELLING PROPS
  // =========================================================================
  // 4a. Main Detective Desk (x: 0.4, z: -1.6, facing South, desktop top at y = 0.80)
  pushBox(teakBatch, [1.9, 0.08, 0.9], [0.4, 0.76, -1.6], { segs: [2, 1, 1] });
  pushBox(teakBatch, [0.46, 0.72, 0.84], [-0.28, 0.36, -1.6], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.46, 0.72, 0.84], [1.08, 0.36, -1.6], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.92, 0.62, 0.06], [0.4, 0.42, -1.22], { segs: [1, 1, 1] });
  // Leather desk blotter pad in center of main desk
  pushBox(darkCurtainBatch, [0.74, 0.008, 0.48], [0.42, 0.804, -1.58], { segs: [1, 1, 1] });
  // Brass drawer pulls & keyhole escutcheons on desk
  for (const dy of [0.22, 0.44, 0.62]) {
    pushBox(brassBatch, [0.14, 0.025, 0.025], [-0.28, dy, -1.17], { segs: [1, 1, 1] });
    pushBox(brassBatch, [0.14, 0.025, 0.025], [1.08, dy, -1.17], { segs: [1, 1, 1] });
  }
  // Desk watertight physics collider
  physics.addStaticBox({
    center: [0.4, 0.4, -1.6],
    halfExtents: [0.96, 0.4, 0.46],
  });

  // Detective Swivel Chair behind desk (x: 0.4, z: -2.28)
  pushBox(teakBatch, [0.52, 0.08, 0.5], [0.4, 0.46, -2.28], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.52, 0.56, 0.07], [0.4, 0.76, -2.5], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.06, 0.18, 0.42], [0.13, 0.58, -2.28], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.06, 0.18, 0.42], [0.67, 0.58, -2.28], { segs: [1, 1, 1] });
  pushBox(ironBatch, [0.1, 0.44, 0.1], [0.4, 0.22, -2.28], { segs: [1, 1, 1] });
  physics.addStaticBox({
    center: [0.4, 0.5, -2.3],
    halfExtents: [0.28, 0.5, 0.28],
  });

  // Banker's Lamp Brass Base, Stem, Pull-Chain & Shade on Desk (x: 0.78, z: -1.82)
  brassBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.09, 0.11, 0.04, 10), {
      pos: [0.78, 0.82, -1.82],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.016, 0.022, 0.34, 8), {
      pos: [0.78, 0.99, -1.82],
    }),
    // Brass pull-chain with acorn fob
    prepareMergedPart(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 5), {
      pos: [0.83, 1.07, -1.78],
    }),
    prepareMergedPart(new THREE.SphereGeometry(0.011, 6, 5), {
      pos: [0.83, 1.01, -1.78],
    }),
    // Sculpted Banker's Lamp hood + East Wall Clock Bezel
    prepareMergedPart(new THREE.CylinderGeometry(0.068, 0.15, 0.115, 10), {
      pos: [0.78, 1.15, -1.82],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.28, 0.29, 0.08, 16), {
      pos: [4.94, 2.35, -0.5],
      rot: [0, 0, Math.PI * 0.5],
    })
  );

  // Brass Ashtray on Desk (x: 0.96, y: 0.82, z: -1.36 — anchor for SMOKE_WISP)
  // Includes smoldering cigarette & charred matchstick remnant resting in the tray
  brassBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.085, 0.072, 0.036, 10), {
      pos: [0.96, 0.818, -1.36],
    })
  );
  manilaBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.005, 0.005, 0.068, 6), {
      pos: [0.945, 0.84, -1.355],
      rot: [0.15, 0.42, 1.38],
    })
  );
  darkCurtainBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.006, 0.006, 0.022, 6), {
      pos: [0.972, 0.836, -1.368],
      rot: [0.15, 0.42, 1.38],
    })
  );

  // Main Desk Forensic Storytelling Props:
  // (1) Stamped Ink Pad & Turned-Teak Rubber Hand Stamp (x: 0.16, z: -1.76)
  pushBox(ironBatch, [0.11, 0.018, 0.08], [0.14, 0.809, -1.76], {
    rot: [0, 0.18, 0],
    segs: [1, 1, 1],
  });
  pushBox(darkCurtainBatch, [0.095, 0.008, 0.065], [0.14, 0.82, -1.76], {
    rot: [0, 0.18, 0],
    segs: [1, 1, 1],
  });
  pushBox(teakBatch, [0.075, 0.032, 0.042], [0.24, 0.816, -1.74], {
    rot: [0, -0.25, 0],
    segs: [1, 1, 1],
  });
  teakBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.014, 0.018, 0.065, 8), {
      pos: [0.24, 0.858, -1.74],
    })
  );
  // (2) Brass-Rimmed Forensic Magnifying Glass (x: 0.64, z: -1.44)
  brassBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.058, 0.058, 0.014, 12), {
      pos: [0.64, 0.812, -1.44],
    })
  );
  tileBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.048, 0.048, 0.008, 10), {
      pos: [0.64, 0.814, -1.44],
    })
  );
  teakBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.009, 0.012, 0.11, 6), {
      pos: [0.685, 0.812, -1.37],
      rot: [Math.PI * 0.5, 0, -0.58],
    })
  );
  // (3) Ceramic Coffee Mug with Dark Coffee & Faint Saucer Stain Ring (x: -0.24, z: -1.44)
  teakBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.064, 0.064, 0.003, 12), {
      pos: [-0.26, 0.802, -1.43],
    })
  );
  tileBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.044, 0.038, 0.098, 10), {
      pos: [-0.24, 0.849, -1.44],
    })
  );
  darkCurtainBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.038, 0.038, 0.006, 10), {
      pos: [-0.24, 0.896, -1.44],
    })
  );
  pushBox(tileBatch, [0.026, 0.058, 0.014], [-0.292, 0.85, -1.44], { segs: [1, 1, 1] });
  // (4) Open Lined Investigation Notepad & Brass Fountain Pen on Desk Blotter (x: 0.34, z: -1.46)
  pushBox(manilaBatch, [0.19, 0.014, 0.24], [0.34, 0.812, -1.46], {
    rot: [0, -0.14, 0],
    segs: [1, 1, 1],
  });
  brassBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.005, 0.004, 0.14, 6), {
      pos: [0.41, 0.822, -1.44],
      rot: [Math.PI * 0.5, 0, 0.36],
    })
  );

  // 4b. North-East Steel Filing Cabinets (x: 3.35, z: -3.58) with Half-Open Drawers, Protruding Manila Folder Tabs & Banker Boxes
  // Positioned cleanly on the North-East pier outside all 15 raycast corridors and preserving >2.1m walkways
  for (const cabX of [3.02, 3.68]) {
    // Main oxidized-steel 4-drawer cabinet housing (0.60m W x 1.36m H x 0.56m D)
    pushBox(ironBatch, [0.6, 1.36, 0.56], [cabX, 0.68, -3.62], { segs: [1, 2, 1] });
    for (let d = 0; d < 4; d++) {
      const drawerY = 0.21 + d * 0.31;
      // Pull out top-middle drawers slightly on each cabinet to reveal manila case folders inside
      const isHalfOpen = (cabX < 3.3 && d === 2) || (cabX > 3.3 && d === 3);
      const pullOutZ = isHalfOpen ? 0.21 : 0.02;
      const drawerZ = -3.33 + pullOutZ;
      pushBox(ironBatch, [0.54, 0.27, 0.04], [cabX, drawerY, drawerZ], {
        segs: [1, 1, 1],
      });
      // Brass index label holder & handle pull on every drawer front
      pushBox(brassBatch, [0.11, 0.045, 0.015], [cabX, drawerY + 0.05, drawerZ + 0.022], {
        segs: [1, 1, 1],
      });
      pushBox(brassBatch, [0.14, 0.022, 0.025], [cabX, drawerY - 0.03, drawerZ + 0.025], {
        segs: [1, 1, 1],
      });
      if (isHalfOpen) {
        // Drawer side rails & protruding tabbed manila case folders inside the open drawer
        pushBox(ironBatch, [0.52, 0.18, 0.22], [cabX, drawerY - 0.03, -3.33 + pullOutZ * 0.5], {
          segs: [1, 1, 1],
        });
        for (let tab = 0; tab < 5; tab++) {
          const tabZ = -3.39 + tab * 0.038;
          const tabOffset = ((tab % 3) - 1) * 0.11;
          pushBox(manilaBatch, [0.46, 0.21, 0.012], [cabX, drawerY + 0.03, tabZ], {
            rot: [0.06, 0, 0],
            segs: [1, 1, 1],
          });
          pushBox(
            manilaBatch,
            [0.11, 0.045, 0.012],
            [cabX + tabOffset, drawerY + 0.145, tabZ],
            { segs: [1, 1, 1] }
          );
        }
      }
    }
  }
  // Stacked Archival Banker Boxes atop the Steel Filing Cabinets (y = 1.36..1.84)
  pushBox(manilaBatch, [0.44, 0.26, 0.36], [2.98, 1.49, -3.60], {
    rot: [0, 0.08, 0],
    segs: [1, 1, 1],
  });
  pushBox(teakBatch, [0.46, 0.045, 0.38], [2.98, 1.61, -3.60], {
    rot: [0, 0.08, 0],
    segs: [1, 1, 1],
  });
  pushBox(manilaBatch, [0.42, 0.24, 0.34], [3.66, 1.48, -3.58], {
    rot: [0, -0.12, 0],
    segs: [1, 1, 1],
  });
  pushBox(manilaBatch, [0.38, 0.22, 0.32], [3.64, 1.71, -3.59], {
    rot: [0, 0.05, 0],
    segs: [1, 1, 1],
  });
  physics.addStaticBox({
    center: [3.35, 0.72, -3.56],
    halfExtents: [0.68, 0.72, 0.36],
  });

  // 4c. Wall Shelving with South Central Railway Reference Timetables & Spare 35mm Metal Film Canisters
  // Mounted on East Wall at z = 0.68 (between Clock/Box at z = -0.5 and Dispatch Map at z = 2.0)
  for (const shelfY of [1.42, 1.88]) {
    pushBox(teakBatch, [0.26, 0.04, 1.08], [4.85, shelfY, 0.68], { segs: [1, 1, 1] });
    pushBox(ironBatch, [0.22, 0.14, 0.03], [4.87, shelfY - 0.08, 0.24], { segs: [1, 1, 1] });
    pushBox(ironBatch, [0.22, 0.14, 0.03], [4.87, shelfY - 0.08, 1.12], { segs: [1, 1, 1] });
  }
  // Row of bound Railway Reference Timetables & Ledger Binders on lower shelf (y = 1.44..1.72)
  for (let bk = 0; bk < 7; bk++) {
    const bz = 0.26 + bk * 0.075;
    const bh = 0.22 + (bk % 3) * 0.025;
    const tilt = bk === 6 ? -0.22 : 0;
    const targetBatch = bk % 3 === 0 ? teakBatch : bk % 3 === 1 ? manilaBatch : darkCurtainBatch;
    pushBox(targetBatch, [0.18, bh, 0.048], [4.86, 1.44 + bh * 0.5, bz + (tilt ? 0.04 : 0)], {
      rot: [tilt, 0, 0],
      segs: [1, 1, 1],
    });
  }
  // Spare 35mm Metal Film Canisters & Archival Negative Boxes on lower & upper shelves
  for (let c = 0; c < 5; c++) {
    const cz = 0.88 + c * 0.055;
    ironBatch.push(
      prepareMergedPart(new THREE.CylinderGeometry(0.022, 0.022, 0.058, 8), {
        pos: [4.84, 1.469, cz],
      })
    );
    brassBatch.push(
      prepareMergedPart(new THREE.CylinderGeometry(0.024, 0.024, 0.01, 8), {
        pos: [4.84, 1.502, cz],
      })
    );
  }
  // Stacked archival banker boxes & film canister tins on upper shelf (y = 1.90)
  pushBox(manilaBatch, [0.21, 0.16, 0.34], [4.85, 1.98, 0.46], { segs: [1, 1, 1] });
  pushBox(manilaBatch, [0.21, 0.14, 0.30], [4.85, 1.97, 0.86], {
    rot: [0, -0.08, 0],
    segs: [1, 1, 1],
  });
  for (let tin = 0; tin < 3; tin++) {
    ironBatch.push(
      prepareMergedPart(new THREE.CylinderGeometry(0.075, 0.075, 0.024, 10), {
        pos: [4.85, 2.055 + tin * 0.026, 0.86],
      })
    );
  }

  // 4d. Turned-Teak Coat Rack with Trench Coat & Detective Fedora by Stairwell Exit Door (x: 4.54, z: 3.52)
  teakBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.032, 0.045, 1.84, 8), {
      pos: [4.54, 0.92, 3.52],
    })
  );
  for (let leg = 0; leg < 4; leg++) {
    const ang = (leg / 4) * Math.PI * 2 + Math.PI * 0.25;
    pushBox(
      teakBatch,
      [0.32, 0.045, 0.045],
      [4.54 + Math.cos(ang) * 0.14, 0.08, 3.52 + Math.sin(ang) * 0.14],
      { rot: [0, -ang, -0.35], segs: [1, 1, 1] }
    );
    pushBox(
      brassBatch,
      [0.12, 0.022, 0.022],
      [4.54 + Math.cos(ang) * 0.07, 1.66, 3.52 + Math.sin(ang) * 0.07],
      { rot: [0, -ang, 0.42], segs: [1, 1, 1] }
    );
  }
  // Draped monsoon trench coat hanging from the coat rack hook + brimmed fedora hat on top crown
  darkCurtainBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.09, 0.18, 0.92, 8), {
      pos: [4.47, 1.16, 3.48],
      rot: [0.06, 0, 0.08],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.16, 0.16, 0.022, 10), {
      pos: [4.54, 1.85, 3.52],
      rot: [0.12, 0, -0.1],
    })
  );
  teakBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.095, 0.11, 0.11, 10), {
      pos: [4.54, 1.91, 3.52],
      rot: [0.12, 0, -0.1],
    })
  );

  // Reel-to-Reel Audio Desk Table (Southwest corner x: -3.2, z: 2.8) + Stacked Magnetic Tape Boxes
  pushBox(teakBatch, [1.28, 0.78, 0.68], [-3.2, 0.39, 2.8], {
    collide: true,
    segs: [1, 1, 1],
  });
  for (let tb = 0; tb < 3; tb++) {
    pushBox(manilaBatch, [0.22, 0.024, 0.22], [-3.66, 0.792 + tb * 0.026, 2.76], {
      rot: [0, tb * 0.14 - 0.1, 0],
      segs: [1, 1, 1],
    });
  }

  // Archivist CRT Desk Table (Southeast corner x: 3.2, z: 2.8) + Railway Log Binder & Floppy Stack
  pushBox(teakBatch, [1.28, 0.78, 0.68], [3.2, 0.39, 2.8], {
    collide: true,
    segs: [1, 1, 1],
  });
  pushBox(manilaBatch, [0.24, 0.045, 0.30], [2.72, 0.802, 2.78], {
    rot: [0, 0.18, 0],
    segs: [1, 1, 1],
  });

  // Stairwell Exit Door on East Wall (x: 5.0, z: 2.8) beside Dispatch Map
  pushBox(teakBatch, [0.1, 2.28, 1.04], [4.95, 1.14, 2.8], { segs: [1, 2, 1] });
  pushBox(brassBatch, [0.06, 0.05, 0.14], [4.88, 1.02, 2.42], { segs: [1, 1, 1] });

  // Giant 3D Corkboard Wooden Frame on South Wall (3.4m W x 1.8m H, x: 0, y: 1.75, z: 3.92)
  pushBox(teakBatch, [3.48, 0.08, 0.09], [0, 2.66, 3.94], { segs: [1, 1, 1] });
  pushBox(teakBatch, [3.48, 0.08, 0.09], [0, 0.84, 3.94], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.08, 1.86, 0.09], [-1.7, 1.75, 3.94], { segs: [1, 1, 1] });
  pushBox(teakBatch, [0.08, 1.86, 0.09], [1.7, 1.75, 3.94], { segs: [1, 1, 1] });

  // Center Office Rug merged into teakBatch & Curled Sticky Note merged into manilaBatch
  teakBatch.push(
    prepareMergedPart(
      new THREE.BoxGeometry(3.2, 0.008, 2.2, 4, 1, 4),
      { pos: [0, 0.004, 0.25] },
      { minCreaseFactor: 0.42 }
    )
  );
  manilaBatch.push(
    prepareMergedPart(new THREE.BoxGeometry(0.11, 0.008, 0.11), {
      pos: [0.2, 0.808, -1.38],
      rot: [0.06, -0.22, 0.04],
    })
  );

  // Taut 3D Oxblood Red String on Corkboard (merged cylinder segments across evidence pins)
  const addRedStringSegment = (
    a: readonly [number, number, number],
    b: readonly [number, number, number]
  ) => {
    const va = new THREE.Vector3(a[0], a[1], a[2]);
    const vb = new THREE.Vector3(b[0], b[1], b[2]);
    const len = va.distanceTo(vb);
    const mid = va.clone().add(vb).multiplyScalar(0.5);
    const dir = vb.clone().sub(va).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir
    );
    const euler = new THREE.Euler().setFromQuaternion(quat);
    darkCurtainBatch.push(
      prepareMergedPart(new THREE.CylinderGeometry(0.006, 0.006, len, 5), {
        pos: [mid.x, mid.y, mid.z],
        rot: [euler.x, euler.y, euler.z],
      })
    );
  };
  addRedStringSegment([-0.92, 1.88, 3.88], [0.22, 2.02, 3.88]);
  addRedStringSegment([0.22, 2.02, 3.88], [1.08, 1.98, 3.88]);
  addRedStringSegment([-0.92, 1.88, 3.88], [0.22, 1.38, 3.88]);
  addRedStringSegment([0.22, 1.38, 3.88], [1.08, 1.38, 3.88]);

  // Coiled phone cord, radio whip antenna, and CRT desktop mouse merged into static world batches
  darkCurtainBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6), {
      pos: [0.04 - 0.14, 0.8 + 0.065, -1.46 + 0.02],
      rot: [0.45, 0, 0.35],
    })
  );
  ironBatch.push(
    prepareMergedPart(new THREE.CylinderGeometry(0.004, 0.006, 0.36, 5), {
      pos: [-2.4 + 0.14, 1.0 + 0.34, -3.72 - 0.05],
      rot: [0, 0, -0.22],
    })
  );
  pushBox(manilaBatch, [0.065, 0.028, 0.105], [3.2 + 0.33, 0.78 + 0.018, 2.8 - 0.18], {
    rot: [0, -0.12, 0],
    segs: [1, 1, 1],
  });

  // Overcast Monsoon Night Sky Dome behind the North Window street vista (merged into static batch for 0 extra draw calls)
  const hqSkyDomeMesh = createMonsoonNightSkyDome(
    registerMaterial,
    38,
    'HQ_ExteriorMonsoonSkyDome'
  );
  const rawSkyGeo = hqSkyDomeMesh.geometry;
  const nonIndexedSkyGeo = rawSkyGeo.index
    ? rawSkyGeo.toNonIndexed()
    : rawSkyGeo.clone();
  rawSkyGeo.dispose();
  nonIndexedSkyGeo.scale(-1, 1, 1);
  nonIndexedSkyGeo.translate(0, -1.5, 0);
  nonIndexedSkyGeo.computeVertexNormals();
  asphaltBatch.push(nonIndexedSkyGeo);

  const hqSkyDomeAnchor = new THREE.Group();
  hqSkyDomeAnchor.name = 'HQ_ExteriorMonsoonSkyDome';
  roomRoot.add(hqSkyDomeAnchor);

  // Emit all merged static architecture & furniture meshes (only 8 draw calls total!)
  roomRoot.add(
    createMergedMesh('HQ_MergedPlasterShell', plasterBatch, plasterMat, {
      castShadow: false,
      receiveShadow: true,
    }),
    createMergedMesh('HQ_MergedTeakWoodwork', teakBatch, teakMat, {
      castShadow: true,
      receiveShadow: true,
    }),
    createMergedMesh('HQ_MergedOxidizedIron', ironBatch, ironMat, {
      castShadow: true,
      receiveShadow: true,
    }),
    createMergedMesh('HQ_MergedWetAsphaltAndDampSheen', asphaltBatch, puddleMat, {
      castShadow: false,
      receiveShadow: true,
    }),
    createMergedMesh('HQ_MergedRailwayTilesAndAwning', tileBatch, tileMat, {
      castShadow: false,
      receiveShadow: true,
    }),
    createMergedMesh('HQ_MergedBrassFixtures', brassBatch, brassMat, {
      castShadow: false,
      receiveShadow: true,
    }),
    createMergedMesh(
      'HQ_MergedDarkCurtainAndRaincoatSilhouette',
      darkCurtainBatch,
      darkCurtainMat,
      { castShadow: true, receiveShadow: true }
    ),
    createMergedMesh('HQ_MergedHangingFilmAndPaper', manilaBatch, manilaMat, {
      castShadow: false,
      receiveShadow: true,
    })
  );

  // =========================================================================
  // 5. ANIMATED & CUSTOM SHADER HERO MESHES
  // =========================================================================
  // 5a. Rain-Streaked Colonial Window Glass (4.2m W x 2.2m H at z: -4.0)
  const rainWindowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.18, 2.18),
    rainWindowMat
  );
  rainWindowMesh.name = 'NorthWindowRainGlassShader';
  rainWindowMesh.position.set(0, 2.1, -3.99);
  roomRoot.add(rainWindowMesh);

  // 5b. Chalked "11:42" on Wet Concrete Pillar outside Deccan Tea Stall
  const chalkTex = registerTexture(createBureauSignageTexture('chalk_1142'));
  const chalkMat = registerMaterial(
    new THREE.MeshBasicMaterial({
      map: chalkTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  const chalkDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.24), chalkMat);
  chalkDecal.name = 'TeaStallPillarChalk1142';
  chalkDecal.position.set(0.95, 1.56, -12.94);
  roomRoot.add(chalkDecal);

  // 5c. Flickering Orange Match Flame cupped by Raincoat Silhouette (sculpted teardrop)
  const matchFlameGeo = new THREE.ConeGeometry(0.028, 0.082, 6);
  const matchFlameMesh = new THREE.Mesh(matchFlameGeo, matchFlameMat);
  matchFlameMesh.name = 'TeaStallMatchFlame';
  matchFlameMesh.position.set(-1.12, 1.45, -13.38);
  roomRoot.add(matchFlameMesh);

  // 5d. 3-Blade Vintage Ceiling Fan (x: 0, y: 2.95, z: 0) — 1 merged rotating mesh!
  const fanParts: THREE.BufferGeometry[] = [
    prepareMergedPart(new THREE.CylinderGeometry(0.03, 0.03, 0.44, 6), {
      pos: [0, 0.22, 0],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.14, 0.16, 0.1, 10), {
      pos: [0, 0, 0],
    }),
  ];
  for (let b = 0; b < 3; b++) {
    const angle = (b / 3) * Math.PI * 2;
    const bx = Math.cos(angle) * 0.56;
    const bz = Math.sin(angle) * 0.56;
    fanParts.push(
      prepareMergedPart(new THREE.BoxGeometry(0.92, 0.025, 0.18), {
        pos: [bx, -0.01, bz],
        rot: [0.12, -angle, 0],
      })
    );
  }
  const ceilingFanMesh = createMergedMesh(
    'VintageCeilingFan3Blade',
    fanParts,
    ironMat,
    { castShadow: false, receiveShadow: false }
  );
  ceilingFanMesh.position.set(0, 2.95, 0);
  roomRoot.add(ceilingFanMesh);

  // Returning-Home Micro-Scare Props:
  // (Visit 1) Wooden Visitor Chair rotated 20° toward Darkroom doorway
  // (Visit 3) Wet Muddy Footprints leading out of Darkroom & stopping dead in center of office rug
  const chairParts: THREE.BufferGeometry[] = [
    prepareMergedPart(new THREE.BoxGeometry(0.48, 0.06, 0.46), {
      pos: [0, 0.46, 0],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.46, 0.46, 0.06), {
      pos: [0, 0.72, 0.2],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.05, 0.46, 0.05), {
      pos: [-0.2, 0.23, -0.19],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.05, 0.46, 0.05), {
      pos: [0.2, 0.23, -0.19],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.05, 0.46, 0.05), {
      pos: [-0.2, 0.23, 0.19],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.05, 0.46, 0.05), {
      pos: [0.2, 0.23, 0.19],
    }),
  ];
  const visitorChairMesh = createMergedMesh(
    'BureauWoodenVisitorChair',
    chairParts,
    teakMat,
    { castShadow: true, receiveShadow: true }
  );
  visitorChairMesh.position.set(-1.55, 0, -0.45);
  roomRoot.add(visitorChairMesh);

  const footprintsTex = registerTexture(
    createSiteExhibitTexture('muddy_footprints_decal')
  );
  const muddyFootprintsMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 1.35),
    registerMaterial(
      new THREE.MeshStandardMaterial({
        map: footprintsTex,
        transparent: true,
        roughness: 0.25,
        depthWrite: false,
      })
    )
  );
  muddyFootprintsMesh.name = 'DarkroomMuddyFootprintsDecal';
  muddyFootprintsMesh.rotation.x = -Math.PI * 0.5;
  muddyFootprintsMesh.position.set(-2.2, 0.015, 0.15);
  muddyFootprintsMesh.visible = false;
  roomRoot.add(muddyFootprintsMesh);

  // =========================================================================
  // 6. ALL MINUTE-0 & BUREAU HQ INSPECTABLE HERO PROPS
  // =========================================================================
  const interactableObjects: THREE.Object3D[] = [];
  const registerInteractable = (
    obj: THREE.Object3D,
    meta: {
      readonly id: string;
      readonly promptLabel: string;
      readonly subtitle: string;
      readonly category: 'evidence' | 'instrument' | 'door' | 'telephone' | 'switch';
      readonly title: string;
      readonly detail: string;
      readonly onCustomInteract?: () => void;
    }
  ) => {
    markAsBureauInteractable(obj, {
      id: meta.id,
      promptLabel: meta.promptLabel,
      subtitle: meta.subtitle,
      category: meta.category,
      onInteract: () => {
        meta.onCustomInteract?.();
        if (callbacks?.onInteractProp) {
          callbacks.onInteractProp(meta.id, meta.title, meta.detail);
        } else {
          callbacks?.onInspectItem?.(meta.title, meta.detail);
        }
      },
    });
    interaction.registerTarget(obj);
    interactableObjects.push(obj);
  };

  // --- PROP 1: Framed Darkroom Motto above 1.4m Darkroom Doorway (x: -4.92, y: 2.62, z: 0) ---
  const mottoTex = registerTexture(createBureauSignageTexture('darkroom_motto'));
  const mottoMat = registerMaterial(
    new THREE.MeshStandardMaterial({ map: mottoTex, roughness: 0.65 })
  );
  const mottoMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.96), mottoMat);
  mottoMesh.name = 'DarkroomFramedMotto';
  mottoMesh.position.set(-4.95, 2.64, 0);
  roomRoot.add(mottoMesh);
  registerInteractable(mottoMesh, {
    id: 'darkroom_motto',
    promptLabel: '[E] Darkroom Motto Plaque — Read Inscription',
    subtitle: 'Framed Plaque · Above Crimson Darkroom',
    category: 'evidence',
    title: 'Darkroom Threshold Motto',
    detail:
      '"In the darkroom, white turns black and black turns white. What the eye calls empty is only undeveloped."',
  });

  // --- PROP 2: Clunky Black Rotary Phone + Line 1 Green LED + Line 2 Red Bulb + Yellow Sticky Note ---
  const phoneGroup = new THREE.Group();
  phoneGroup.name = 'ClunkyRotaryPhoneLine2';
  phoneGroup.position.set(0.04, 0.8, -1.46);

  const phoneBodyParts: THREE.BufferGeometry[] = [
    prepareMergedPart(new THREE.BoxGeometry(0.24, 0.11, 0.22), {
      pos: [0, 0.055, 0],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 10), {
      pos: [0, 0.115, 0.045],
      rot: [0.42, 0, 0],
    }),
    // Handset bar + ear/mouth cups
    prepareMergedPart(new THREE.BoxGeometry(0.28, 0.036, 0.045), {
      pos: [0, 0.145, -0.045],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.034, 0.038, 0.05, 8), {
      pos: [-0.12, 0.125, -0.045],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.034, 0.038, 0.05, 8), {
      pos: [0.12, 0.125, -0.045],
    }),
    // Line 1 steady LED indicator dome
    prepareMergedPart(new THREE.SphereGeometry(0.013, 6, 5), {
      pos: [-0.07, 0.115, 0.088],
    }),
  ];
  phoneGroup.add(
    createMergedMesh('RotaryPhoneBody', phoneBodyParts, darkCurtainMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  // Line 2 Red Bulb (pulses dynamically when Line 2 rings)
  const line2Bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.017, 6, 5),
    line2RedBulbMat
  );
  line2Bulb.position.set(0.07, 0.115, 0.088);
  phoneGroup.add(line2Bulb);
  roomRoot.add(phoneGroup);

  registerInteractable(phoneGroup, {
    id: 'rotary_phone_line_2',
    promptLabel: '[E] Rotary Phone — Answer Line 2',
    subtitle: 'Line 1 (Active) · Line 2 (Dead Intercom)',
    category: 'telephone',
    title: 'Rotary Phone — Line 2 Sticky Note',
    detail:
      'Yellow sticky note taped to the Bakelite base: "Line 2 dead since \'98 — disconnected from street. Only rings from ground-floor intercom box." Line 1 LED glows steady green; Line 2 red bulb rests silent.',
  });

  // --- PROP 3: 35mm SLR Telephoto Camera on Desk (x: 0.84, y: 0.8, z: -1.52) ---
  const cameraParts: THREE.BufferGeometry[] = [
    prepareMergedPart(new THREE.BoxGeometry(0.15, 0.095, 0.07), {
      pos: [0, 0.048, 0],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.036, 0.04, 0.12, 10), {
      pos: [0, 0.048, 0.08],
      rot: [Math.PI * 0.5, 0, 0],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.055, 0.032, 0.045), {
      pos: [0, 0.105, 0],
    }),
  ];
  const slrCameraMesh = createMergedMesh(
    'SlrTelephotoCameraDesk',
    cameraParts,
    ironMat,
    { castShadow: true, receiveShadow: true }
  );
  slrCameraMesh.position.set(0.84, 0.8, -1.52);
  slrCameraMesh.rotation.y = -0.45;
  roomRoot.add(slrCameraMesh);

  registerInteractable(slrCameraMesh, {
    id: 'slr_camera_desk',
    promptLabel: '[E] 35mm SLR Camera — Equip Telephoto Viewfinder',
    subtitle: 'Bureau Field Camera · 135mm Prime Lens',
    category: 'instrument',
    title: '35mm SLR Telephoto Camera',
    detail:
      'Loaded with monochrome Ilford HP5 film. The mechanical exposure counter reads Frame 01 — ready to document field clues across Secunderabad.',
  });

  // --- PROP 4: Main Detective Desk Manila Dossiers & Ashtray (x: 0.44, y: 0.81, z: -1.68) ---
  const dossierParts: THREE.BufferGeometry[] = [
    prepareMergedPart(new THREE.BoxGeometry(0.34, 0.024, 0.25), {
      pos: [0, 0.012, 0],
      rot: [0, 0.12, 0],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.32, 0.018, 0.24), {
      pos: [0.04, 0.032, -0.02],
      rot: [0, -0.08, 0],
    }),
  ];
  const deskDossiersMesh = createMergedMesh(
    'MainDeskManilaDossiers',
    dossierParts,
    manilaMat,
    { castShadow: false, receiveShadow: true }
  );
  deskDossiersMesh.position.set(0.44, 0.8, -1.68);
  roomRoot.add(deskDossiersMesh);

  registerInteractable(deskDossiersMesh, {
    id: 'desk_dossiers',
    promptLabel: '[E] Case 01 Dossiers — Inspect Intake Files',
    subtitle: 'Bureau 13 · Secunderabad Yard 4 Intake',
    category: 'evidence',
    title: 'Case 01 — The Exposure (Intake Dossier)',
    detail:
      'Client retained Bureau 13 with a ₹500 advance. Three silver-gelatin negative sleeves sit clipped inside; the brass ashtray beside them curls with faint grey ash.',
  });

  // --- PROP 5: Broken Brass Railway Wall Clock on East Wall (x: 4.94, y: 2.35, z: -0.5) ---
  const clockTex = registerTexture(createBureauSignageTexture('railway_clock_1142'));
  const clockFaceMat = registerMaterial(
    new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.35 })
  );
  const clockGroup = new THREE.Group();
  clockGroup.name = 'BrokenBrassRailwayWallClock';
  clockGroup.position.set(4.94, 2.35, -0.5);

  const clockDial = new THREE.Mesh(
    new THREE.CircleGeometry(0.245, 16),
    clockFaceMat
  );
  clockDial.position.set(-0.044, 0, 0);
  clockDial.rotation.y = -Math.PI * 0.5;
  clockGroup.add(clockDial);
  roomRoot.add(clockGroup);

  registerInteractable(clockGroup, {
    id: 'railway_wall_clock',
    promptLabel: '[E] Broken Railway Clock — Inspect 11:42 Hands',
    subtitle: 'Frozen at 11:42 · Cracked Glass',
    category: 'evidence',
    title: 'Broken Brass Railway Wall Clock',
    detail:
      'South Central Railway issue brass wall clock. A diagonal hairline crack splits the glass, and both hands are seized permanently at 11:42.',
  });

  // --- PROP 6: Dusty Cardboard Box directly beneath clock (x: 4.5, y: 0.25, z: -0.5) ---
  const boxTex = registerTexture(createBureauSignageTexture('cardboard_box_label'));
  const boxMat = registerMaterial(
    new THREE.MeshStandardMaterial({ map: boxTex, roughness: 0.9 })
  );
  const cardboardBoxMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.5, 0.54),
    boxMat
  );
  cardboardBoxMesh.name = 'PrevTenantCardboardBox';
  cardboardBoxMesh.position.set(4.5, 0.25, -0.5);
  cardboardBoxMesh.castShadow = true;
  cardboardBoxMesh.receiveShadow = true;
  roomRoot.add(cardboardBoxMesh);
  physics.addStaticBox({
    center: [4.5, 0.25, -0.5],
    halfExtents: [0.28, 0.25, 0.28],
  });

  let boxFlippedForAct3 = false;
  registerInteractable(cardboardBoxMesh, {
    id: 'prev_tenant_box',
    promptLabel: '[E] Cardboard Box — Inspect Underside',
    subtitle: 'Labeled "Prev. Tenant — Room 13"',
    category: 'evidence',
    title: 'Dusty Cardboard Box ("Prev. Tenant — Room 13")',
    detail:
      'Sealed with brittle brown parcel tape and covered in railway soot. At first glance, unremarkable leftover storage from Room 13\'s previous tenant.',
    onCustomInteract: () => {
      if (boxFlippedForAct3) {
        callbacks?.onInspectItem?.(
          'Hidden Film Canister — Roll #09!',
          'Taped flat against the underside of the "Prev. Tenant — Room 13" carton is an undeveloped 35mm metal canister labeled: ROLL #09 — 11:42.'
        );
      }
    },
  });

  // --- PROP 7: Secunderabad Dispatch Map on East Wall (x: 4.94, y: 1.65, z: 2.0) ---
  const mapTex = registerTexture(createBureauSignageTexture('dispatch_map'));
  const mapMat = registerMaterial(
    new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.72 })
  );
  const dispatchMapMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.95, 1.28),
    mapMat
  );
  dispatchMapMesh.name = 'SecunderabadDispatchMap';
  dispatchMapMesh.position.set(4.96, 1.65, 2.0);
  roomRoot.add(dispatchMapMesh);

  registerInteractable(dispatchMapMesh, {
    id: 'dispatch_map',
    promptLabel: '[E] Secunderabad Dispatch Map — Travel to Field Sites',
    subtitle: '4 Active Field Sites · Brass Pins',
    category: 'evidence',
    title: 'Secunderabad Division Dispatch Map',
    detail:
      'Four gleaming brass pins mark tonight\'s active field sites: (1) Signal Cabin 4 & Rainy Tracks, (2) Gandhi Hospital Old Mortuary Annex, (3) Keshav\'s Abandoned Quarters 14B, and (4) Platform 6 Parcel Godown.',
  });

  // --- PROP 8: Giant 3D Corkboard on South Wall (3.4m W x 1.8m H, x: 0, y: 1.75, z: 3.92) ---
  const corkTex = registerTexture(createBureauSignageTexture('corkboard_canvas'));
  const corkBoardMat = registerMaterial(
    new THREE.MeshStandardMaterial({ map: corkTex, roughness: 0.88 })
  );
  const corkboardMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.38, 1.76),
    corkBoardMat
  );
  corkboardMesh.name = 'GiantForensicCorkboard';
  corkboardMesh.position.set(0, 1.75, 3.9);
  corkboardMesh.rotation.y = Math.PI;
  roomRoot.add(corkboardMesh);

  registerInteractable(corkboardMesh, {
    id: 'forensic_corkboard',
    promptLabel: '[E] Investigation Corkboard — Pin & Connect Clues',
    subtitle: 'Lost Property · Missing Persons · ₹500 Advance',
    category: 'evidence',
    title: 'Bureau 13 Case Board',
    detail:
      'Pinned beneath the Agency Signboard ("Bureau 13 · Lost Property · Missing Persons · ₹500 Advance") sit the Secunderabad Yard 4 schematic, four Polaroid evidence slots, and taut oxblood red string.',
  });

  // --- PROP 9: Reel-to-Reel Audio Desk (x: -3.2, z: 2.8) with Spinning 3D Tape Reels ---
  const audioDeckGroup = new THREE.Group();
  audioDeckGroup.name = 'ReelToReelAudioStation';
  audioDeckGroup.position.set(-3.2, 0.78, 2.8);

  const deckChassisParts: THREE.BufferGeometry[] = [
    prepareMergedPart(new THREE.BoxGeometry(0.68, 0.22, 0.42), {
      pos: [0, 0.11, 0],
    }),
    // Warm amber VU meter console + tape head bridge + rotary knobs
    prepareMergedPart(new THREE.BoxGeometry(0.24, 0.08, 0.04), {
      pos: [0, 0.14, -0.21],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.16, 0.045, 0.05), {
      pos: [0, 0.235, -0.11],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 8), {
      pos: [-0.22, 0.1, -0.22],
      rot: [Math.PI * 0.5, 0, 0],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 8), {
      pos: [0.22, 0.1, -0.22],
      rot: [Math.PI * 0.5, 0, 0],
    }),
    // Take-up reel merged into chassis
    prepareMergedPart(new THREE.CylinderGeometry(0.115, 0.115, 0.025, 12), {
      pos: [0.16, 0.24, 0.02],
    }),
  ];
  audioDeckGroup.add(
    createMergedMesh('ReelToReelChassis', deckChassisParts, ironMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  // Spinning 3D magnetic supply tape reel
  const reelGeoLeft = new THREE.CylinderGeometry(0.115, 0.115, 0.025, 12);
  const leftTapeReel = new THREE.Mesh(reelGeoLeft, brassMat);
  leftTapeReel.name = 'AudioDeckLeftReel';
  leftTapeReel.position.set(-0.16, 0.24, 0.02);
  const rightTapeReel = leftTapeReel;

  audioDeckGroup.add(leftTapeReel);
  roomRoot.add(audioDeckGroup);

  registerInteractable(audioDeckGroup, {
    id: 'reel_to_reel_deck',
    promptLabel: '[E] Reel-to-Reel Audio Deck — Scrub & Filter Tape',
    subtitle: 'Magnetic Tape Analyzer · VU Meters Active',
    category: 'instrument',
    title: 'Reel-to-Reel Magnetic Tape Deck',
    detail:
      'Dual brass reels turn at 7.5 IPS. Warm amber VU meters twitch gently with background Secunderabad railway yard hum, awaiting forensic tape playback.',
  });

  // --- PROP 10: Archivist CRT Terminal (x: 3.2, z: 2.8) with Glowing 2004 Scanline Screen ---
  const crtGroup = new THREE.Group();
  crtGroup.name = 'ArchivistCrtTerminal';
  crtGroup.position.set(3.2, 0.78, 2.8);

  const crtScreenTex = registerTexture(createBureauSignageTexture('crt_terminal'));
  const crtScreenMat = registerMaterial(
    new THREE.MeshStandardMaterial({
      color: '#B8B09C',
      map: crtScreenTex,
      emissive: '#1E5E3A',
      emissiveMap: crtScreenTex,
      emissiveIntensity: 0.62,
      roughness: 0.35,
      metalness: 0.1,
    })
  );
  const crtBodyParts: THREE.BufferGeometry[] = [
    // Chunky 2004 CRT monitor box + rear cathode bulge + stand
    prepareMergedPart(new THREE.BoxGeometry(0.46, 0.4, 0.36), {
      pos: [0, 0.28, 0.06],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.32, 0.28, 0.14), {
      pos: [0, 0.28, 0.28],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.34, 0.06, 0.26), {
      pos: [0, 0.03, 0.06],
    }),
    // Mechanical keyboard
    prepareMergedPart(new THREE.BoxGeometry(0.48, 0.035, 0.18), {
      pos: [0, 0.02, -0.2],
      rot: [0.08, 0, 0],
    }),
  ];
  const crtScreenMesh = createMergedMesh(
    'ArchivistCrtPhosphorScreen',
    crtBodyParts,
    crtScreenMat,
    { castShadow: true, receiveShadow: true }
  );
  crtGroup.add(crtScreenMesh);
  roomRoot.add(crtGroup);

  registerInteractable(crtGroup, {
    id: 'archivist_crt_terminal',
    promptLabel: '[E] Archivist CRT Terminal — Search 1997 Registry',
    subtitle: '2004 Railway Log Terminal · Roll #09 Flagged',
    category: 'instrument',
    title: 'Bureau 13 Archivist CRT Terminal',
    detail:
      'Green phosphor scanlines hum across the 2004 CRT: "SECUNDERABAD YARD 4 LOG — ANOMALY TIMESTAMP 11:42 IST. DARKROOM PLATE INDEX 08/09 — WARNING: ROLL #09 UNACCOUNTED."',
  });

  // --- PROP 11: Vintage Windowsill Radio (x: -2.4, y: 1.05, z: -3.7) ---
  const radioParts: THREE.BufferGeometry[] = [
    prepareMergedPart(new THREE.BoxGeometry(0.34, 0.2, 0.18), {
      pos: [0, 0.1, 0],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8), {
      pos: [-0.1, 0.06, 0.1],
      rot: [Math.PI * 0.5, 0, 0],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8), {
      pos: [0.1, 0.06, 0.1],
      rot: [Math.PI * 0.5, 0, 0],
    }),
  ];
  const radioMesh = createMergedMesh(
    'VintageWindowsillRadio',
    radioParts,
    teakMat,
    { castShadow: true, receiveShadow: true }
  );
  radioMesh.position.set(-2.4, 1.0, -3.72);
  roomRoot.add(radioMesh);

  registerInteractable(radioMesh, {
    id: 'windowsill_radio',
    promptLabel: '[E] Windowsill Radio — Check Secunderabad Bulletins',
    subtitle: 'All India Radio · Monsoon Static',
    category: 'instrument',
    title: 'Vintage Windowsill Radio',
    detail:
      'Soft monsoon static drifts from the bakelite grille. The glowing dial needle rests near Hyderabad MW 738 kHz — standing by for late-night railway bulletins.',
  });

  // --- PROP 12: Back Fire-Escape Door (x: -4.8, z: -3.2) with Physical Sliding Brass Latch ---
  const fireDoorGroup = new THREE.Group();
  fireDoorGroup.name = 'BackFireEscapeDoor';
  fireDoorGroup.position.set(-4.88, 0, -3.2);

  const fireDoorPanel = createMergedMesh(
    'BackFireEscapeDoorAndLatch',
    [
      prepareMergedPart(new THREE.BoxGeometry(0.1, 2.24, 0.98), {
        pos: [0, 1.12, 0],
      }),
      prepareMergedPart(new THREE.BoxGeometry(0.05, 0.05, 0.16), {
        pos: [0.07, 1.24, 0.34],
      }),
    ],
    teakMat,
    { castShadow: false, receiveShadow: true }
  );
  const fireDoorLatch = fireDoorPanel;

  fireDoorGroup.add(fireDoorPanel);
  roomRoot.add(fireDoorGroup);

  let fireEscapeLatchOpen = false;
  registerInteractable(fireDoorGroup, {
    id: 'fire_escape_door',
    promptLabel: '[E] Fire-Escape Door — Check Brass Latch',
    subtitle: 'Back Iron Stairwell · Sliding Brass Bolt',
    category: 'door',
    title: 'Back Fire-Escape Door',
    detail:
      'Heavy painted teak door leading to the rain-slick iron fire escape. The solid brass sliding bolt is firmly seated — for now.',
    onCustomInteract: () => {
      if (fireEscapeLatchOpen) {
        callbacks?.onInspectItem?.(
          'Fire-Escape Latch — Unbolted',
          'The heavy brass sliding latch has been drawn back from the inside. Cold monsoon draft curls around the doorframe.'
        );
      }
    },
  });

  // --- PROP 13: Darkroom 3 Glowing Chemical Developer Trays (x: -8.56, y: 0.91, z: -0.9..+0.9) ---
  const trayGroup = new THREE.Group();
  trayGroup.name = 'DarkroomChemicalDeveloperTrays';
  trayGroup.position.set(-8.56, 0.89, 0);

  const trayRimParts: THREE.BufferGeometry[] = [];
  const trayLiquidParts: THREE.BufferGeometry[] = [];
  for (const tz of [-0.88, 0, 0.88]) {
    trayRimParts.push(
      prepareMergedPart(new THREE.BoxGeometry(0.48, 0.07, 0.62), {
        pos: [0, 0.035, tz],
      })
    );
    trayLiquidParts.push(
      prepareMergedPart(new THREE.PlaneGeometry(0.42, 0.56), {
        pos: [0, 0.074, tz],
        rot: [-Math.PI * 0.5, 0, 0],
      })
    );
  }
  trayGroup.add(
    createMergedMesh('DeveloperTrayBasins', trayRimParts, ironMat, {
      castShadow: false,
      receiveShadow: true,
    }),
    createMergedMesh(
      'DeveloperTrayLiquidRipples',
      trayLiquidParts,
      developerLiquidMat,
      { castShadow: false, receiveShadow: false }
    )
  );
  roomRoot.add(trayGroup);

  registerInteractable(trayGroup, {
    id: 'darkroom_developer_trays',
    promptLabel: '[E] Darkroom Bath — Develop & Invert Film',
    subtitle: 'Developer · Stop Bath · Fixer',
    category: 'instrument',
    title: 'Darkroom Chemical Trays (Developer · Stop · Fixer)',
    detail:
      'Three stainless-steel chemical baths ripple faintly beneath the crimson safelight. Ready to develop silver-gelatin negatives recovered during Case 01.',
  });

  // --- PROP 14: Darkroom 35mm Film Enlarger Lamp (x: -6.9, y: 0.88, z: -1.62) ---
  const enlargerParts: THREE.BufferGeometry[] = [
    prepareMergedPart(new THREE.BoxGeometry(0.46, 0.04, 0.42), {
      pos: [0, 0.02, 0],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.025, 0.028, 0.78, 8), {
      pos: [0, 0.41, -0.14],
    }),
    prepareMergedPart(new THREE.BoxGeometry(0.22, 0.24, 0.22), {
      pos: [0, 0.62, 0.02],
    }),
    prepareMergedPart(new THREE.CylinderGeometry(0.04, 0.06, 0.14, 8), {
      pos: [0, 0.44, 0.02],
    }),
  ];
  const enlargerMesh = createMergedMesh(
    'DarkroomFilmEnlargerLamp',
    enlargerParts,
    ironMat,
    { castShadow: true, receiveShadow: true }
  );
  enlargerMesh.position.set(-6.9, 0.88, -1.62);
  roomRoot.add(enlargerMesh);

  registerInteractable(enlargerMesh, {
    id: 'darkroom_enlarger',
    promptLabel: '[E] 35mm Film Enlarger — Develop & Analyze Negatives',
    subtitle: 'Optical Condenser Head · North Counter',
    category: 'instrument',
    title: '35mm Vertical Film Enlarger',
    detail:
      'Heavy optical condenser head mounted over a teak easel. Focusing bellows are set cleanly for 35mm negative strips.',
  });

  // --- PROP 15: North Colonial Window / Deccan Tea Stall Sightline ---
  registerInteractable(rainWindowMesh, {
    id: 'north_window_tea_stall',
    promptLabel: '[E] Rain-Streaked Window — Frame Deccan Tea Stall',
    subtitle: 'Secunderabad Road · Deccan Tea Stall',
    category: 'evidence',
    title: 'Watcher Beneath Deccan Tea Stall Awning',
    detail:
      'Through the monsoon streaks across the road, a tall silhouette in a grey raincoat stands beneath the shuttered Deccan Tea Stall awning, cupping an orange match flame beside "11:42" chalked on the wet concrete pillar.',
  });

  // =========================================================================
  // 7. LIGHTING RIG (Strictly 1 Shadow-Casting Light: Banker's Lamp!)
  // =========================================================================
  // Reposition BureauEngine's single shadow-casting light onto the Banker's Lamp
  // Calibrated warm tungsten (#D4A359) key lighting against cool obsidian night shadows (#09090B)
  engine.roomShadowLight.color.set(OBSIDIAN_FORENSIC_PALETTE.warmTungsten);
  engine.roomShadowLight.intensity = 26;
  engine.roomShadowLight.distance = 16.5;
  engine.roomShadowLight.angle = 1.08;
  engine.roomShadowLight.penumbra = 0.68;
  engine.roomShadowLight.position.set(0.78, 1.56, -1.78);
  engine.roomShadowLight.target.position.set(0.35, 0.0, -1.15);
  engine.roomShadowLight.castShadow = true;

  // Non-shadowing atmospheric fill lights (castShadow = false strictly enforced)
  // Positioned near the 1.4m doorway threshold so crimson (#9B1C1C) spills onto the office floorboards
  const darkroomSafelight = new THREE.PointLight('#9B1C1C', 9.2, 8.2, 1.35);
  darkroomSafelight.position.set(-5.85, 2.28, 0.08);
  darkroomSafelight.castShadow = false;

  const exteriorSodiumLamp = new THREE.PointLight('#D4A359', 16.0, 19.0, 1.35);
  exteriorSodiumLamp.position.set(1.45, 4.15, -8.5);
  exteriorSodiumLamp.castShadow = false;

  const teaStallMatchLight = new THREE.PointLight('#E67B2E', 2.4, 3.8, 1.8);
  teaStallMatchLight.position.set(-1.12, 1.46, -13.32);
  teaStallMatchLight.castShadow = false;

  const officeCorkboardFill = new THREE.PointLight('#D4A359', 3.1, 9.8, 1.65);
  officeCorkboardFill.position.set(0.0, 2.65, 2.15);
  officeCorkboardFill.castShadow = false;

  roomRoot.add(
    darkroomSafelight,
    exteriorSodiumLamp,
    teaStallMatchLight,
    officeCorkboardFill
  );

  // =========================================================================
  // 8. PARTICLE EMITTER ANCHORS (Ashtray + Tea Stall Match, Tungsten Lamp Cone, Vent, Monsoon Road)
  // =========================================================================
  particles.setAnchors({
    smokeOrigin: [0.96, 0.86, -1.36], // Brass desk ashtray
    secondarySmokeOrigin: [-1.12, 1.5, -13.38], // Deccan Tea Stall match flame wisp
    lampConeOrigin: [0.78, 1.08, -1.68], // Warm tungsten Banker's Lamp cone over main desk
    ventOrigin: [0.0, 3.32, 3.2], // Ceiling vent directly above Corkboard
    rainZoneCenter: [0.0, 2.4, -8.4], // Monsoon rain falling outside North Window
    rippleZoneCenter: [0.0, 0.015, -9.2], // Puddle ripples on wet Secunderabad road
    rippleZoneHalfExtents: [5.5, 4.5],
  });

  // =========================================================================
  // 9. PHASE 2 ARTICULATED STYLIZED DETECTIVE RIG & LIVING ROOM 13 NPC
  // =========================================================================
  const initialWardrobe =
    callbacks?.wardrobeConfig ?? loadDetectiveWardrobeFromStorage();
  const detectiveAvatar = new DetectiveAvatar(initialWardrobe);
  const detectiveAnimator = new AvatarAnimator(detectiveAvatar.joints);
  const playerAvatarMesh = detectiveAvatar.root;
  playerAvatarMesh.visible = false;
  playerAvatarMesh.userData.usesArticulatedAnimator = true;
  roomRoot.add(playerAvatarMesh);

  // Living Room 13 Partner NPC: Senior Inspector Vikram Desai
  // Cycles naturally across 4 HQ investigation stations, turns to make eye contact
  // when a player approaches within 2.4m, and reacts when photographed or alerted.
  const detectiveNpc = new DetectiveNpcController(interaction, {
    onDialogue: callbacks?.onNpcDialogue,
    onInspectConsultation: (title, detail) => {
      callbacks?.onInspectItem?.(title, detail);
    },
  });
  roomRoot.add(detectiveNpc.root);

  engine.scene.add(roomRoot);

  // =========================================================================
  // 10. IMPERATIVE ANIMATION LOOP (Zero Allocations)
  // =========================================================================
  let elapsedSec = 0;
  let fanAngleRad = 0;
  let completedFanRotations = 0;
  let line2Ringing = false;
  let breakerTripped = false;
  let endingAtmosphereMode: 'monsoon' | 'police_sunrise' = 'monsoon';
  let endingAtmosphereProgress01 = 0;

  const monsoonBgColor = new THREE.Color(OBSIDIAN_FORENSIC_PALETTE.monsoonBlack);
  const deccanSunriseBgColor = new THREE.Color('#D9944A');
  const tempBgColor = new THREE.Color();
  const sirenRedColor = new THREE.Color('#DC2626');
  const sirenBlueColor = new THREE.Color('#2563EB');
  const sodiumColor = new THREE.Color('#D4A359');

  const update = (
    dtSec: number,
    reducedMotion = false,
    playerPosition: readonly [number, number, number] = BUREAU_HQ_SPAWN_POINT
  ): void => {
    const stepDt = Math.max(0, Math.min(0.1, dtSec));
    elapsedSec += stepDt;

    // Update Living Room 13 Detective NPC routine, proximity gaze, and expressions
    detectiveNpc.update(stepDt, playerPosition, reducedMotion);

    // Update animated custom shaders (Raindrop Window + Darkroom Developer Trays)
    const shaderTime = reducedMotion ? elapsedSec * 0.25 : elapsedSec;
    rainWindowMat.uniforms.uTime.value = shaderTime;
    developerLiquidMat.uniforms.uTime.value = shaderTime;

    // Vintage 3-blade ceiling fan rotation (coasts to slow creep if main breaker tripped)
    const baseFanSpeed = reducedMotion ? 0.28 : 1.35;
    const fanSpeedRadPerSec = breakerTripped ? baseFanSpeed * 0.08 : baseFanSpeed;
    fanAngleRad += stepDt * fanSpeedRadPerSec;
    ceilingFanMesh.rotation.y = fanAngleRad;
    const totalRotations = Math.floor(fanAngleRad / (Math.PI * 2));
    if (totalRotations > completedFanRotations) {
      completedFanRotations = totalRotations;
      if (completedFanRotations % 3 === 0) {
        callbacks?.onCeilingFanClick?.(completedFanRotations);
      }
    }

    // Subtle ceiling-fan 3-blade light/shadow sweep modulation & paper draft flutter
    if (!breakerTripped) {
      const bladeSweep = reducedMotion ? 0 : Math.sin(fanAngleRad * 3.0) * 1.15;
      engine.roomShadowLight.intensity = 26 + bladeSweep;
      officeCorkboardFill.intensity = 3.1 + bladeSweep * 0.14;
    }
    if (!reducedMotion) {
      // Gentle fan-draft paper flutter on desk dossiers & subtle CRT phosphor hum
      deskDossiersMesh.rotation.z = Math.sin(elapsedSec * 2.4) * 0.006;
      crtScreenMat.emissiveIntensity = 0.60 + Math.sin(elapsedSec * 22.0) * 0.04;
      darkroomSafelight.intensity =
        (breakerTripped ? 11.5 : 9.2) + Math.sin(elapsedSec * 3.1) * 0.35;
    }

    // Spinning Reel-to-Reel Audio Deck magnetic reels
    const reelSpeed = breakerTripped ? 0 : reducedMotion ? 0.35 : 1.8;
    leftTapeReel.rotation.y -= stepDt * reelSpeed;
    rightTapeReel.rotation.y -= stepDt * reelSpeed * 0.92;

    // Flickering orange match flame beneath Deccan Tea Stall awning (+ brief recoil when photographed!)
    if (watcherShutterReactTimer > 0) {
      watcherShutterReactTimer = Math.max(0, watcherShutterReactTimer - stepDt);
    }
    const recoilDip =
      watcherShutterReactTimer > 1.2
        ? 0.25
        : watcherShutterReactTimer > 0
          ? 1.28
          : 1.0;
    const flamePulse =
      (reducedMotion
        ? 1.0
        : 0.82 +
          Math.sin(elapsedSec * 14.3) * 0.14 +
          Math.sin(elapsedSec * 27.1) * 0.08) * recoilDip;
    matchFlameMesh.scale.setScalar(flamePulse);
    teaStallMatchLight.intensity =
      endingAtmosphereMode === 'police_sunrise' ? 0.4 : 2.1 * flamePulse;

    // Ending A: Secunderabad police sirens wash red-and-blue across north window -> golden Deccan sunrise
    if (endingAtmosphereMode === 'police_sunrise') {
      const sirenFlash = reducedMotion
        ? 0.5
        : Math.sin(elapsedSec * 9.5) > 0
          ? 1
          : 0;
      exteriorSodiumLamp.color.copy(
        sirenFlash > 0.5 ? sirenRedColor : sirenBlueColor
      );
      exteriorSodiumLamp.intensity = 18.0 * (1 - endingAtmosphereProgress01 * 0.45);
      tempBgColor
        .copy(monsoonBgColor)
        .lerp(deccanSunriseBgColor, endingAtmosphereProgress01);
      engine.scene.background = tempBgColor;
      if (engine.scene.fog instanceof THREE.FogExp2) {
        engine.scene.fog.color.copy(tempBgColor);
        engine.scene.fog.density = 0.045 - endingAtmosphereProgress01 * 0.022;
      }
      engine.ambientFillLight.intensity = 0.55 + endingAtmosphereProgress01 * 0.85;
    }

    // Optional pulsing Line 2 red bulb when ringing
    if (line2Ringing) {
      const pulse = reducedMotion ? 1.0 : 0.5 + 0.5 * Math.sin(elapsedSec * 12.0);
      line2RedBulbMat.emissiveIntensity = 0.65 + pulse * 2.2;
    } else {
      line2RedBulbMat.emissiveIntensity = 0.35;
    }
  };

  const setLine2Ringing = (ringing: boolean): void => {
    if (ringing && !line2Ringing) {
      detectiveNpc.notifyStoryEvent('line2_ringing');
    }
    line2Ringing = ringing;
  };

  const setBreakerTripped = (tripped: boolean): void => {
    if (tripped && !breakerTripped) {
      // Brief ELECTRIC_SPARK burst near the northeast wall breaker/ceiling fixture
      particles.triggerElectricSparkBurst([4.2, 2.55, -2.4]);
      detectiveNpc.notifyStoryEvent('breaker_tripped');
    }
    breakerTripped = tripped;
    if (tripped) {
      // Kill main tungsten bulbs, leaving ONLY crimson darkroom safelight & player flashlights
      engine.roomShadowLight.intensity = 0;
      officeCorkboardFill.intensity = 0;
      engine.ambientFillLight.intensity = 0.14;
      darkroomSafelight.intensity = 11.5;
    } else {
      engine.roomShadowLight.intensity = 26;
      officeCorkboardFill.intensity = 3.1;
      engine.ambientFillLight.intensity = 0.55;
      darkroomSafelight.intensity = 9.2;
    }
  };

  const setEndingAtmosphere = (
    mode: 'monsoon' | 'police_sunrise',
    progress01 = 1
  ): void => {
    endingAtmosphereMode = mode;
    endingAtmosphereProgress01 = Math.max(0, Math.min(1, progress01));
    if (mode === 'monsoon') {
      exteriorSodiumLamp.color.copy(sodiumColor);
      exteriorSodiumLamp.intensity = 16.0;
      engine.scene.background = monsoonBgColor.clone();
      if (engine.scene.fog instanceof THREE.FogExp2) {
        engine.scene.fog.color.copy(monsoonBgColor);
        engine.scene.fog.density = 0.045;
      }
      engine.ambientFillLight.intensity = breakerTripped ? 0.14 : 0.55;
    } else {
      tempBgColor
        .copy(monsoonBgColor)
        .lerp(deccanSunriseBgColor, endingAtmosphereProgress01);
      engine.scene.background = tempBgColor.clone();
      if (engine.scene.fog instanceof THREE.FogExp2) {
        engine.scene.fog.color.copy(tempBgColor);
        engine.scene.fog.density = 0.045 - endingAtmosphereProgress01 * 0.022;
      }
      engine.ambientFillLight.intensity = 0.55 + endingAtmosphereProgress01 * 0.85;
    }
  };

  const setFireEscapeLatchOpen = (open: boolean): void => {
    fireEscapeLatchOpen = open;
    fireDoorLatch.position.z = open ? 0.2 : 0.34;
  };

  const flipCardboardBoxForAct3 = (flipped: boolean): void => {
    if (flipped && !boxFlippedForAct3) {
      detectiveNpc.notifyStoryEvent('roll09_discovered');
    }
    boxFlippedForAct3 = flipped;
    cardboardBoxMesh.rotation.z = flipped ? Math.PI : 0;
  };

  let trayRippleBoost = 0;
  let chairRotatedDeg = 0;
  let muddyFootprintsVisible = false;

  const pulseDeveloperTrayRipple = (intensity = 1.0): void => {
    trayRippleBoost = Math.max(trayRippleBoost, Math.min(2.0, intensity));
    developerLiquidMat.uniforms.uTime.value += 0.45 * trayRippleBoost;
  };

  const applyReturnVisitMicroScare = (visitCount: number): void => {
    // Visit 1: Wooden chair silently rotated 20° toward crimson darkroom
    if (visitCount >= 1) {
      chairRotatedDeg = 20;
      visitorChairMesh.rotation.y = (20 * Math.PI) / 180;
    } else {
      chairRotatedDeg = 0;
      visitorChairMesh.rotation.y = 0;
    }
    // Visit 2: Back fire-escape brass latch silently unhooked
    setFireEscapeLatchOpen(visitCount >= 2);
    // Visit 3+: Wet muddy footprints leading out of crimson darkroom & stopping dead on center rug
    muddyFootprintsVisible = visitCount >= 3;
    muddyFootprintsMesh.visible = muddyFootprintsVisible;
  };

  if (callbacks?.returnVisitCount && callbacks.returnVisitCount > 0) {
    applyReturnVisitMicroScare(callbacks.returnVisitCount);
  }

  let watcherShutterReactTimer = 0;
  let lastHandledShutterTimestamp = -1;
  const processShutterDetail = (
    detail?: {
      readonly locationId?: string;
      readonly subjectTag?: string;
      readonly timestamp?: number;
    },
    shutterCam?: THREE.Camera
  ) => {
    if (!detail || (detail.locationId && detail.locationId !== 'bureau_hq')) {
      return;
    }
    if (
      typeof detail.timestamp === 'number' &&
      detail.timestamp === lastHandledShutterTimestamp
    ) {
      return;
    }
    if (typeof detail.timestamp === 'number') {
      lastHandledShutterTimestamp = detail.timestamp;
    }
    if (detail.subjectTag === 'street_window_watcher') {
      watcherShutterReactTimer = 1.9;
    }
    detectiveNpc.handleCameraShutter(shutterCam ?? engine.camera);
  };
  roomRoot.userData.onBureauCameraShutter = processShutterDetail;
  const handleCameraShutter = (ev: Event) => {
    const detail = (ev as CustomEvent<{
      readonly locationId?: string;
      readonly subjectTag?: string;
      readonly timestamp?: number;
    }>).detail;
    processShutterDetail(detail, engine.camera);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('bureau:camera_shutter', handleCameraShutter);
  }

  const dispose = (): void => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('bureau:camera_shutter', handleCameraShutter);
    }
    detectiveNpc.dispose();
    detectiveAvatar.dispose();
    roomRoot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
      }
    });
    for (const mat of ownedMaterials) {
      mat.dispose();
    }
    for (const tex of ownedTextures) {
      tex.dispose();
    }
    engine.scene.remove(roomRoot);
  };

  return {
    roomRoot,
    playerAvatarMesh,
    detectiveAvatar,
    detectiveAnimator,
    detectiveNpc,
    interactableObjects,
    spawnPoint: BUREAU_HQ_SPAWN_POINT,
    darkroomCenterPoint: [-6.8, 0.9, 0.0],
    update,
    setLine2Ringing,
    setFireEscapeLatchOpen,
    flipCardboardBoxForAct3,
    pulseDeveloperTrayRipple,
    setBreakerTripped,
    getBreakerTripped: () => breakerTripped,
    setEndingAtmosphere,
    getEndingAtmosphere: () => ({
      mode: endingAtmosphereMode,
      progress01: endingAtmosphereProgress01,
    }),
    applyReturnVisitMicroScare,
    getReturnVisitMicroScareState: () => ({
      chairRotatedDeg,
      fireEscapeLatchOpen,
      muddyFootprintsVisible,
    }),
    getCeilingFanRotationCount: () => completedFanRotations,
    dispose,
  };
}
