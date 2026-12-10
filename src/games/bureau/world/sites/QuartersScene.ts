import * as THREE from 'three';
import { AvatarAnimator } from '../../characters/AvatarAnimator.ts';
import {
  DetectiveAvatar,
  loadDetectiveWardrobeFromStorage,
} from '../../characters/DetectiveAvatar.ts';
import type { BureauEngine } from '../../engine/BureauEngine.ts';
import {
  type BureauInteractionSystem,
  markAsBureauInteractable,
} from '../../engine/InteractionSystem.ts';
import type { BureauParticleSystem } from '../../fx/ParticleSystem.ts';
import type { BureauPhysicsWorld } from '../../physics/PhysicsWorld.ts';
import { createRaindropWindowMaterial } from '../BureauOfficeShaders.ts';
import {
  type BureauFieldSiteCallbacks,
  type BureauFieldSiteHandles,
  type BureauFieldSiteUpdateContext,
  buildSecunderabadExteriorVista,
  createSiteExhibitTexture,
  mergeSiteParts,
  prepareSiteMergedPart,
} from './SiteCommon.ts';

export interface QuartersSceneHandles extends BureauFieldSiteHandles {
  readonly getFilmStripCount: () => number;
  readonly getMaxFilmStripSwingRad: () => number;
  readonly isWetNegativeRevealed: () => boolean;
  readonly revealWetNegativeWithTorch: () => void;
}

const QUARTERS_SPAWN: readonly [number, number, number] = [0.0, 0.9, 2.55];
const WET_NEGATIVE_POS = new THREE.Vector3(-3.75, 1.65, -2.95);
const FILM_STRIP_COUNT = 24;

/**
 * Site 3 — Keshav's Abandoned Quarters 14B (`QuartersScene.ts`).
 * - 9m × 7m pitch-black colonial railway flat with peeling plaster walls, wooden worktable,
 *   chemical shelves (#01–#08 canisters, #09 missing), and 24 procedural 35mm film-strip
 *   curtains hanging from taut ceiling wires (y: 2.6m -> 0.8m) swinging smoothly via
 *   spring-damper physics when players walk through them!
 * - Puzzles: 1997 Yard 4 Express Derailment clippings (Coach S-3, 14 dead including Keshav's
 *   wife & 8-year-old son), drying wire with 5 portraits (3 crossed out, Pratap untouched,
 *   5th bleached pure white), and missing Film Canister #09.
 * - Diegetic Scare: Shining your 3D torch behind/onto the dripping wet negative in the dark
 *   back corner illuminates an overhead shot of your own Bureau 13 corkboard photographed
 *   straight down through your ceiling ventilation grate.
 */
export function buildQuartersScene(
  engine: BureauEngine,
  physics: BureauPhysicsWorld,
  interaction: BureauInteractionSystem,
  particles: BureauParticleSystem,
  callbacks?: BureauFieldSiteCallbacks
): QuartersSceneHandles {
  const roomRoot = new THREE.Group();
  roomRoot.name = 'Site3_KeshavQuarters14B';

  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    ownedTextures.push(t);
    return t;
  };

  // Shared cached 512px Procedural PBR Materials
  const mats = engine.materialFactory;
  const plasterMat = mats.getMaterial('damp_colonial_plaster');
  const floorMat = mats.getMaterial('worn_teak_floorboards');
  const ironMat = mats.getMaterial('brushed_oxidized_iron');
  const brassCanisterMat = mats.getMaterial('tungsten_brass');

  const rainWindowMat = trackMat(createRaindropWindowMaterial());

  // =========================================================================
  // 0. EXTERIOR LALLAGUDA RAILWAY COLONY COURTYARD & MONSOON SKY DOME (3 draw calls)
  // =========================================================================
  roomRoot.add(
    buildSecunderabadExteriorVista({
      registerMaterial: trackMat,
      preset: 'colony_courtyard',
      skyRadius: 34,
    })
  );

  // =========================================================================
  // 1. 9m × 7m PITCH-BLACK COLONIAL RAILWAY FLAT WITH SHUTTERED WINDOW & PEELING PLASTER
  // =========================================================================
  const aoBounds = {
    floorY: 0,
    ceilingY: 3.1,
    roomHalfWidth: 4.5,
    roomHalfDepth: 3.5,
    minCreaseFactor: 0.42,
  };
  const shellParts: THREE.BufferGeometry[] = [
    // North Wall split around the Shuttered Colonial Window opening (x ∈ [-3.0, -1.4], y ∈ [1.1, 2.3])
    // Left pier (x: -4.5 to -3.0)
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(1.5, 3.1, 2, 4),
      { pos: [-3.75, 1.55, -3.5] },
      aoBounds
    ),
    // Right wall span (x: -1.4 to +4.5)
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(5.9, 3.1, 6, 4),
      { pos: [1.55, 1.55, -3.5] },
      aoBounds
    ),
    // Below window sill (x: -3.0 to -1.4, y: 0 to 1.1)
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(1.6, 1.1, 2, 2),
      { pos: [-2.2, 0.55, -3.5] },
      aoBounds
    ),
    // Above window lintel (x: -3.0 to -1.4, y: 2.3 to 3.1)
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(1.6, 0.8, 2, 2),
      { pos: [-2.2, 2.7, -3.5] },
      aoBounds
    ),
    // South, West, East walls & Ceiling (subdivided for baked corner/baseboard AO)
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(9.0, 3.1, 8, 4),
      {
        pos: [0, 1.55, 3.5],
        rot: [0, Math.PI, 0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(7.0, 3.1, 6, 4),
      {
        pos: [-4.5, 1.55, 0],
        rot: [0, Math.PI * 0.5, 0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(7.0, 3.1, 6, 4),
      {
        pos: [4.5, 1.55, 0],
        rot: [0, -Math.PI * 0.5, 0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(9.0, 7.0, 8, 6),
      {
        pos: [0, 3.1, 0],
        rot: [Math.PI * 0.5, 0, 0],
      },
      aoBounds
    ),
    // Peeling damp plaster wall relief patches & exposed masonry lath edges
    prepareSiteMergedPart(new THREE.BoxGeometry(0.85, 0.52, 0.025), {
      pos: [2.1, 2.15, -3.48],
      rot: [0, 0, -0.08],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.025, 0.64, 0.92), {
      pos: [-4.48, 0.92, -1.2],
      rot: [0.11, 0, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.76, 0.44, 0.025), {
      pos: [-1.8, 2.28, 3.48],
      rot: [0, 0, 0.06],
    }),
  ];
  roomRoot.add(
    mergeSiteParts('QuartersPeelingPlasterShell', shellParts, plasterMat, {
      castShadow: false,
      receiveShadow: true,
    })
  );

  // Rain-streaked glass pane in the North Colonial Window (x: -2.2, y: 1.7, z: -3.49)
  const quartersRainGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.58, 1.18),
    rainWindowMat
  );
  quartersRainGlass.name = 'QuartersNorthShutteredRainWindow';
  quartersRainGlass.position.set(-2.2, 1.7, -3.49);
  roomRoot.add(quartersRainGlass);

  // Wooden floor + baseboards + ceiling beams + louvred window shutters + worktable + family shelf + chemical shelves
  const woodParts: THREE.BufferGeometry[] = [
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(9.0, 7.0, 8, 6),
      {
        pos: [0, 0, 0],
        rot: [-Math.PI * 0.5, 0, 0],
      },
      aoBounds
    ),
    // Perimeter teak baseboards & wainscot dado rails
    prepareSiteMergedPart(new THREE.BoxGeometry(9.0, 0.14, 0.04), {
      pos: [0, 0.07, -3.48],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(9.0, 0.14, 0.04), {
      pos: [0, 0.07, 3.48],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.04, 0.14, 7.0), {
      pos: [-4.48, 0.07, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.04, 0.14, 7.0), {
      pos: [4.48, 0.07, 0],
    }),
    // Exposed colonial teak ceiling joists
    prepareSiteMergedPart(new THREE.BoxGeometry(9.0, 0.14, 0.16), {
      pos: [0, 3.03, -1.6],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(9.0, 0.14, 0.16), {
      pos: [0, 3.03, 1.2],
    }),
    // North Colonial Window wooden frame, sill, and half-open louvred shutters
    prepareSiteMergedPart(new THREE.BoxGeometry(1.74, 0.07, 0.18), {
      pos: [-2.2, 1.08, -3.45],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(1.74, 0.07, 0.14), {
      pos: [-2.2, 2.32, -3.46],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.54, 1.18, 0.045), {
      pos: [-2.92, 1.7, -3.36],
      rot: [0, 0.48, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.54, 1.18, 0.045), {
      pos: [-1.48, 1.7, -3.36],
      rot: [0, -0.52, 0],
    }),
    // Wooden worktable (x: -2.2, z: -1.8)
    prepareSiteMergedPart(new THREE.BoxGeometry(1.85, 0.08, 0.95), {
      pos: [-2.2, 0.78, -1.8],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.08, 0.76, 0.85), {
      pos: [-3.04, 0.38, -1.8],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.08, 0.76, 0.85), {
      pos: [-1.36, 0.38, -1.8],
    }),
    // Framed Family Keepsake Shelf on West Wall (x: -4.32, y: 1.48, z: 0.55)
    // Holds framed portraits of Keshav's wife & 8-year-old son + wooden toy locomotive
    prepareSiteMergedPart(new THREE.BoxGeometry(0.28, 0.045, 1.15), {
      pos: [-4.35, 1.46, 0.55],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.04, 0.28, 0.22), {
      pos: [-4.34, 1.62, 0.24],
      rot: [0, 0.15, 0.08],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.04, 0.24, 0.19), {
      pos: [-4.34, 1.6, 0.54],
      rot: [0, -0.18, 0.08],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.09, 0.09, 0.18), {
      pos: [-4.32, 1.52, 0.86],
      rot: [0, 0.22, 0],
    }),
    // Chemical & film canister multi-tier shelf unit along east wall (x: 4.18, z: -0.5)
    prepareSiteMergedPart(new THREE.BoxGeometry(0.55, 1.9, 2.2), {
      pos: [4.18, 0.95, -0.5],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.62, 0.05, 2.26), {
      pos: [4.15, 1.4, -0.5],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.62, 0.05, 2.26), {
      pos: [4.15, 0.92, -0.5],
    }),
  ];
  // 24 Wooden Clothespins clipping the 24 swaying 35mm film strips to the 3 overhead ceiling wires
  const clipWireZs = [-1.2, 0.1, 1.35];
  for (let i = 0; i < FILM_STRIP_COUNT; i++) {
    const r = Math.floor(i / 8);
    const c = i % 8;
    const cx = -2.45 + c * 0.72;
    const cz = clipWireZs[r]!;
    woodParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(0.024, 0.065, 0.018), {
        pos: [cx, 2.6, cz],
      })
    );
  }
  roomRoot.add(
    mergeSiteParts('QuartersFloorTableAndShelf', woodParts, floorMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  // Taut ceiling wires supporting the 24 film-strip curtains, 5 portraits & window security bars
  const wireParts: THREE.BufferGeometry[] = [];
  for (const wz of [-1.2, 0.1, 1.35]) {
    wireParts.push(
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.008, 0.008, 8.6, 6), {
        pos: [0, 2.6, wz],
        rot: [0, 0, Math.PI * 0.5],
      })
    );
  }
  wireParts.push(
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.008, 0.008, 4.4, 6), {
      pos: [0.3, 2.28, -3.28],
      rot: [0, 0, Math.PI * 0.5],
    })
  );
  // Iron security bars across the North Colonial Window + developing trays on lower chemical shelf
  for (let bx = -2.8; bx <= -1.6; bx += 0.3) {
    wireParts.push(
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.012, 0.012, 1.2, 6), {
        pos: [bx, 1.7, -3.46],
      })
    );
  }
  wireParts.push(
    prepareSiteMergedPart(new THREE.BoxGeometry(0.36, 0.06, 0.44), {
      pos: [4.02, 0.97, -0.95],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.36, 0.06, 0.44), {
      pos: [4.02, 0.97, -0.35],
    })
  );
  roomRoot.add(mergeSiteParts('QuartersTautCeilingWires', wireParts, ironMat));

  // =========================================================================
  // 2. 24 PROCEDURAL 35mm FILM-STRIP CURTAINS (Single InstancedMesh + Spring Physics!)
  // =========================================================================
  // Pivot at top edge (y = 0 -> -1.8m) so rotating around X/Z swings smoothly from ceiling wire y = 2.6m -> 0.8m!
  const stripGeo = new THREE.PlaneGeometry(0.11, 1.8);
  stripGeo.translate(0, -0.9, 0);
  const stripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#2A221D',
      roughness: 0.32,
      metalness: 0.25,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    })
  );
  const filmStripsInstanced = new THREE.InstancedMesh(
    stripGeo,
    stripMat,
    FILM_STRIP_COUNT
  );
  filmStripsInstanced.name = 'Procedural35mmFilmStripCurtains24';
  filmStripsInstanced.castShadow = true;
  filmStripsInstanced.receiveShadow = true;
  roomRoot.add(filmStripsInstanced);

  // Pre-allocated SoA spring-damper physics state for all 24 strips (zero per-frame heap allocations)
  const stripAnchorX = new Float32Array(FILM_STRIP_COUNT);
  const stripAnchorZ = new Float32Array(FILM_STRIP_COUNT);
  const stripAngleX = new Float32Array(FILM_STRIP_COUNT);
  const stripAngleZ = new Float32Array(FILM_STRIP_COUNT);
  const stripVelX = new Float32Array(FILM_STRIP_COUNT);
  const stripVelZ = new Float32Array(FILM_STRIP_COUNT);

  const wireZs = [-1.2, 0.1, 1.35];
  for (let i = 0; i < FILM_STRIP_COUNT; i++) {
    const row = Math.floor(i / 8);
    const col = i % 8;
    stripAnchorX[i] = -2.45 + col * 0.72;
    stripAnchorZ[i] = wireZs[row]!;
  }

  // =========================================================================
  // 3. PUZZLE PROPS & BACK-CORNER WET NEGATIVE DIEGETIC SCARE
  // =========================================================================
  // A) 1997 Yard 4 Express Derailment Clippings on wooden worktable
  const clippingsTex = trackTex(createSiteExhibitTexture('quarters_clippings'));
  const clippingsMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 0.72),
    trackMat(new THREE.MeshStandardMaterial({ map: clippingsTex, roughness: 0.84 }))
  );
  clippingsMesh.name = 'Yard4DerailmentClippings1997';
  clippingsMesh.position.set(-2.2, 0.83, -1.8);
  clippingsMesh.rotation.x = -Math.PI * 0.5;
  roomRoot.add(clippingsMesh);

  // B) Drying Wire with 5 Portraits (Venkat, Rekha, Suresh crossed out; Pratap untouched; 5th pure white!)
  const portraitsTex = trackTex(
    createSiteExhibitTexture('quarters_five_portraits')
  );
  const portraitsMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 1.0),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: portraitsTex,
        roughness: 0.6,
        side: THREE.DoubleSide,
      })
    )
  );
  portraitsMesh.name = 'QuartersFiveHangingPortraits';
  portraitsMesh.position.set(0.3, 1.72, -3.26);
  roomRoot.add(portraitsMesh);

  // C) Film Canisters #01–#08 on East Shelf (#09 conspicuously missing!) + Amber Darkroom Reagent Bottles & Graduated Cylinders
  const canisterParts: THREE.BufferGeometry[] = [];
  for (let c = 0; c < 8; c++) {
    canisterParts.push(
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.032, 0.032, 0.085, 8), {
        pos: [3.95, 1.465, -1.25 + c * 0.19],
      })
    );
  }
  // Darkroom chemical reagent bottles (Developer, Stop Bath, Rapid Fixer, Hypo Clearing Agent) & graduated cylinder
  for (let b = 0; b < 5; b++) {
    const bz = -0.25 + b * 0.16;
    const bh = b === 4 ? 0.24 : 0.18;
    const br = b === 4 ? 0.024 : 0.044;
    canisterParts.push(
      prepareSiteMergedPart(new THREE.CylinderGeometry(br, br * 1.08, bh, 8), {
        pos: [3.98, 0.945 + bh * 0.5, bz],
      }),
      prepareSiteMergedPart(new THREE.CylinderGeometry(br * 0.45, br * 0.55, 0.04, 6), {
        pos: [3.98, 0.945 + bh + 0.02, bz],
      })
    );
  }
  // Brass diya oil lamp on the West family keepsake shelf + magnifying loupe on worktable
  canisterParts.push(
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.045, 0.03, 0.035, 8), {
      pos: [-4.29, 1.5, 0.68],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.038, 0.044, 0.045, 8), {
      pos: [-1.62, 0.84, -1.62],
    })
  );
  const canistersMesh = mergeSiteParts(
    'FilmCanisters01To08Missing09',
    canisterParts,
    brassCanisterMat
  );
  roomRoot.add(canistersMesh);

  // D) Back-Corner Freshly Dripping Wet Negative (Backlit reveals overhead Bureau 13 Corkboard!)
  const wetNegTex = trackTex(
    createSiteExhibitTexture('quarters_wet_negative_corkboard')
  );
  const wetNegMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: wetNegTex,
      emissiveMap: wetNegTex,
      emissive: new THREE.Color('#D4A359'),
      emissiveIntensity: 0.04, // Nearly pitch black until your 3D torch shines on/behind it!
      roughness: 0.25,
      side: THREE.DoubleSide,
    })
  );
  const wetNegativeMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.72),
    wetNegMat
  );
  wetNegativeMesh.name = 'WetDrippingCornerNegative';
  wetNegativeMesh.position.copy(WET_NEGATIVE_POS);
  wetNegativeMesh.rotation.y = Math.PI * 0.25;
  roomRoot.add(wetNegativeMesh);

  // Dripping chemical droplet animated below the wet negative
  const dripMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.016, 6, 6),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: '#9FB3A8',
        transparent: true,
        opacity: 0.75,
      })
    )
  );
  dripMesh.name = 'WetNegativeChemicalDrip';
  dripMesh.position.set(WET_NEGATIVE_POS.x, 1.25, WET_NEGATIVE_POS.z);
  roomRoot.add(dripMesh);

  // South Exit Door back to Dispatch Map
  const exitDoorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 2.2, 0.08),
    ironMat
  );
  exitDoorMesh.name = 'Quarters14BExitDoor';
  exitDoorMesh.position.set(0, 1.1, 3.44);
  roomRoot.add(exitDoorMesh);

  // =========================================================================
  // 4. RAPIER3D WATERTIGHT COLLIDERS (9m × 7m Flat)
  // =========================================================================
  physics.addStaticBox({ center: [0, -0.25, 0], halfExtents: [4.7, 0.25, 3.7] });
  physics.addStaticBox({ center: [0, 1.55, -3.6], halfExtents: [4.7, 1.55, 0.15] });
  physics.addStaticBox({ center: [0, 1.55, 3.6], halfExtents: [4.7, 1.55, 0.15] });
  physics.addStaticBox({ center: [-4.6, 1.55, 0], halfExtents: [0.15, 1.55, 3.7] });
  physics.addStaticBox({ center: [4.6, 1.55, 0], halfExtents: [0.15, 1.55, 3.7] });
  // Worktable & East shelf
  physics.addStaticBox({ center: [-2.2, 0.4, -1.8], halfExtents: [0.95, 0.4, 0.5] });
  physics.addStaticBox({ center: [4.18, 0.95, -0.5], halfExtents: [0.3, 0.95, 1.12] });

  // =========================================================================
  // 5. LIGHTING (Strictly 1 Shadow-Casting Light — Near Pitch-Black Atmosphere!)
  // =========================================================================
  engine.roomShadowLight.color.set('#D4A359');
  engine.roomShadowLight.intensity = 6.5; // Low moonlight/streetlamp spill so player's 3D flashlight is vital!
  engine.roomShadowLight.distance = 14;
  engine.roomShadowLight.angle = 1.25;
  engine.roomShadowLight.penumbra = 0.85;
  engine.roomShadowLight.position.set(0.0, 2.95, 2.2);
  engine.roomShadowLight.target.position.set(0.0, 0.0, -1.5);
  engine.roomShadowLight.castShadow = true;

  // =========================================================================
  // 6. PARTICLES & 3P DETECTIVE AVATAR
  // =========================================================================
  particles.setAnchors({
    rainZoneCenter: [0, -10, 0],
    rippleZoneCenter: [0, -10, 0],
    smokeOrigin: [0, 1.6, 0],
    secondarySmokeOrigin: null,
    ventOrigin: [0, 3.0, 0],
  });

  const detectiveAvatar = new DetectiveAvatar(
    callbacks?.wardrobeConfig ?? loadDetectiveWardrobeFromStorage()
  );
  const detectiveAnimator = new AvatarAnimator(detectiveAvatar.joints);
  const playerAvatarMesh = detectiveAvatar.root;
  playerAvatarMesh.visible = false;
  playerAvatarMesh.userData.usesArticulatedAnimator = true;
  roomRoot.add(playerAvatarMesh);

  // =========================================================================
  // 7. PUZZLES & DIEGETIC WET NEGATIVE SCARE
  // =========================================================================
  let wetNegativeRevealed = false;
  let elapsedSec = 0;
  let maxObservedSwingRad = 0;

  const revealWetNegativeWithTorch = (): void => {
    if (wetNegativeRevealed) return;
    wetNegativeRevealed = true;
    wetNegMat.emissiveIntensity = 1.35;

    callbacks?.onDiscovery?.({
      id: 'site3_wet_negative_corkboard_vent',
      title: 'Wet Negative · Bureau 13 Vent',
      subtitle: 'Overhead Photo of Your Own Corkboard',
      category: 'darkroom',
      backNote:
        'Shining your 3D flashlight behind the freshly dripping negative reveals a razor-sharp overhead photograph of YOUR OWN Bureau 13 corkboard—shot straight down through Room 13\'s ceiling ventilation grate!',
    });

    callbacks?.onScareEvent?.(
      'HE IS INSIDE ROOM 13\'S CEILING VENT!',
      'Your flashlight illuminates the freshly dripping negative: it is an overhead photograph of YOUR OWN Bureau 13 corkboard, framed through the slats of your ceiling ventilation grate!'
    );
  };

  const interactableObjects: THREE.Object3D[] = [];
  const register = (
    obj: THREE.Object3D,
    id: string,
    promptLabel: string,
    subtitle: string,
    onInteract: () => void
  ) => {
    markAsBureauInteractable(obj, {
      id,
      promptLabel,
      subtitle,
      category: 'evidence',
      onInteract,
    });
    interaction.registerTarget(obj);
    interactableObjects.push(obj);
  };

  register(
    clippingsMesh,
    'quarters_1997_clippings',
    '[E] 1997 Derailment Clippings — Read Coach S-3 Report',
    'Coach S-3 · 14 Dead Including Keshav\'s Wife & 8-Yr-Old Son',
    () => {
      callbacks?.onDiscovery?.({
        id: 'site3_coach_s3_clippings',
        title: '1997 Clippings · Coach S-3',
        subtitle: '14 Dead — Keshav\'s Wife & Son',
        category: 'dossier',
        backNote:
          'Oct 14, 1997 Deccan Chronicle clippings cover Keshav\'s worktable: the diverted cargo rake crushed Coach S-3, killing 14 passengers—including Keshav Rao\'s wife and 8-year-old son.',
      });
      callbacks?.onInspectItem?.(
        '1997 Yard 4 Express Derailment Clippings',
        'Every article on the worktable circles Coach S-3 in red ink. Fourteen passengers died in the 11:42 AM collision—including Keshav Rao\'s wife and eight-year-old son. Whoever lives here has spent seven years hunting the five men who covered it up.'
      );
    }
  );

  register(
    portraitsMesh,
    'quarters_five_portraits',
    '[E] Drying Wire Portraits — Inspect 5 Conspirators',
    '3 Crossed Out · Pratap Untouched · 5th Bleached Pure White',
    () => {
      callbacks?.onDiscovery?.({
        id: 'site3_five_portraits_bleached',
        title: 'Drying Wire · 5 Portraits',
        subtitle: 'Pratap Untouched · 5th Bleached White',
        category: 'photo',
        backNote:
          'Five portraits hang from the drying wire: Venkat, Dr. Rekha, and Suresh crossed out in red grease pencil; Inspector Pratap still untouched; and a 5th portrait chemically bleached pure white.',
      });
      callbacks?.onInspectItem?.(
        'Drying Wire — Five Conspirator Portraits',
        'Venkat, Dr. Rekha, and Suresh are slashed through in heavy red grease pencil. Inspector Pratap\'s portrait hangs untouched beside a fifth photograph bleached pure chemical white—the hidden 5th conspirator.'
      );
    }
  );

  register(
    canistersMesh,
    'quarters_film_canisters',
    '[E] Chemical Shelf Canisters — Check Roll #01–#08',
    'Canister #09 Missing From Row',
    () => {
      callbacks?.onDiscovery?.({
        id: 'site3_missing_canister_09',
        title: 'Shelf Canisters #01–#08',
        subtitle: 'Roll #09 Conspicuously Missing',
        category: 'darkroom',
        backNote:
          'Eight brushed metal 35mm canisters (#01–#08) line Keshav\'s chemical shelf. Slot #09 is empty—circled in white chalk.',
      });
      callbacks?.onInspectItem?.(
        'Film Canister Shelf (#01–#08)',
        'Eight labeled 35mm canisters sit in strict sequence. Slot #09 stands empty—someone hid Roll #09 before the investigation closed.'
      );
    }
  );

  register(
    wetNegativeMesh,
    'quarters_wet_corner_negative',
    '[E] Wet Corner Negative — Backlight with Torch',
    'Dark Back Corner · Shine 3D Flashlight Behind Film',
    () => {
      revealWetNegativeWithTorch();
      callbacks?.onInspectItem?.(
        'Freshly Dripping Back-Corner Negative',
        'Held against your flashlight beam, the wet emulsion resolves into a chilling overhead photograph of YOUR OWN Bureau 13 corkboard—taken straight down through your ceiling ventilation grate!'
      );
    }
  );

  register(
    exitDoorMesh,
    'site_return_dispatch_map',
    '[E] Quarters 14B Exit Door — Open Dispatch Map',
    'Return to Bureau 13 HQ or Travel',
    () => {
      callbacks?.onReturnToDispatch?.();
    }
  );

  engine.scene.add(roomRoot);

  // Pre-allocated scratch helpers for 24-strip spring-damper physics (zero per-frame heap allocations)
  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyEuler = new THREE.Euler();
  const dummyScale = new THREE.Vector3(1, 1, 1);
  const dummyMat = new THREE.Matrix4();
  const toNeg = new THREE.Vector3();

  const update = (dtSec: number, ctx: BureauFieldSiteUpdateContext): void => {
    const step = Math.max(0.001, Math.min(0.05, dtSec));
    elapsedSec += step;
    rainWindowMat.uniforms.uTime.value = ctx.reducedMotion
      ? elapsedSec * 0.25
      : elapsedSec;

    const [px, , pz] = ctx.playerPosition;
    const stiffness = 14.0;
    const damping = 3.2;

    // Update all 24 hanging 35mm film-strip curtains with real spring-damper collision impulse
    for (let i = 0; i < FILM_STRIP_COUNT; i++) {
      const ax = stripAnchorX[i]!;
      const az = stripAnchorZ[i]!;
      const dx = ax - px;
      const dz = az - pz;
      const distSq = dx * dx + dz * dz;

      if (distSq < 0.72) {
        const dist = Math.max(0.08, Math.sqrt(distSq));
        const push = (0.85 - dist) * 9.5;
        // Push away from walking player
        stripVelZ[i] = stripVelZ[i]! - (dx / dist) * push * step;
        stripVelX[i] = stripVelX[i]! + (dz / dist) * push * step;
      }

      // Gentle ambient draft sway
      const breeze = ctx.reducedMotion ? 0 : Math.sin(elapsedSec * 1.1 + i * 0.7) * 0.03;

      const angX = stripAngleX[i]!;
      const angZ = stripAngleZ[i]!;
      let vx = stripVelX[i]!;
      let vz = stripVelZ[i]!;

      vx += (-stiffness * (angX - breeze) - damping * vx) * step;
      vz += (-stiffness * angZ - damping * vz) * step;

      const nextAngX = Math.max(-0.85, Math.min(0.85, angX + vx * step));
      const nextAngZ = Math.max(-0.85, Math.min(0.85, angZ + vz * step));
      stripAngleX[i] = nextAngX;
      stripAngleZ[i] = nextAngZ;
      stripVelX[i] = vx;
      stripVelZ[i] = vz;

      const swingMag = Math.hypot(nextAngX, nextAngZ);
      if (swingMag > maxObservedSwingRad) {
        maxObservedSwingRad = swingMag;
      }

      dummyPos.set(ax, 2.6, az);
      dummyEuler.set(nextAngX, 0, nextAngZ);
      dummyQuat.setFromEuler(dummyEuler);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      filmStripsInstanced.setMatrixAt(i, dummyMat);
    }
    filmStripsInstanced.instanceMatrix.needsUpdate = true;

    // Slow falling chemical drip beneath the back-corner wet negative
    const dripPhase = (elapsedSec * 0.55) % 1.0;
    dripMesh.position.y = 1.28 - dripPhase * dripPhase * 1.24;

    // Automatic flashlight backlight detection on the back-corner wet negative
    if (!wetNegativeRevealed && ctx.flashlightEnabled) {
      const [fx, fy, fz] = ctx.flashlightOrigin;
      const [ldx, ldy, ldz] = ctx.flashlightDirection;
      toNeg.set(
        WET_NEGATIVE_POS.x - fx,
        WET_NEGATIVE_POS.y - fy,
        WET_NEGATIVE_POS.z - fz
      );
      const d = toNeg.length();
      if (d < 3.4 && d > 0.2) {
        toNeg.divideScalar(d);
        const dot = toNeg.x * ldx + toNeg.y * ldy + toNeg.z * ldz;
        if (dot > 0.88) {
          revealWetNegativeWithTorch();
        }
      }
    }
  };

  const dispose = (): void => {
    detectiveAvatar.dispose();
    roomRoot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
      }
    });
    for (const m of ownedMaterials) m.dispose();
    for (const t of ownedTextures) t.dispose();
    engine.scene.remove(roomRoot);
  };

  return {
    siteId: 'quarters_14b',
    roomRoot,
    playerAvatarMesh,
    detectiveAvatar,
    detectiveAnimator,
    interactableObjects,
    spawnPoint: QUARTERS_SPAWN,
    update,
    dispose,
    getFilmStripCount: () => FILM_STRIP_COUNT,
    getMaxFilmStripSwingRad: () => maxObservedSwingRad,
    isWetNegativeRevealed: () => wetNegativeRevealed,
    revealWetNegativeWithTorch,
  };
}
