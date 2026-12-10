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
import { OBSIDIAN_FORENSIC_PALETTE } from '../../engine/ProceduralMaterials.ts';
import type { BureauParticleSystem } from '../../fx/ParticleSystem.ts';
import type { BureauPhysicsWorld } from '../../physics/PhysicsWorld.ts';
import { createRaindropWindowMaterial } from '../BureauOfficeShaders.ts';
import {
  type BureauFieldSiteCallbacks,
  type BureauFieldSiteHandles,
  type BureauFieldSiteUpdateContext,
  buildDetailedRaincoatWatcherParts,
  buildSecunderabadExteriorVista,
  createSiteExhibitTexture,
  mergeSiteParts,
  prepareSiteMergedPart,
} from './SiteCommon.ts';

export interface SignalCabinHandles extends BureauFieldSiteHandles {
  readonly isLogbookRevealed: () => boolean;
  readonly isCrossingGateSlammed: () => boolean;
  readonly isDampPolaroidSpawned: () => boolean;
  readonly revealLogbookViaGrazingLight: () => void;
}

const SIGNAL_CABIN_SPAWN: readonly [number, number, number] = [0.2, 4.1, 1.35];
const LOGBOOK_POS = new THREE.Vector3(-1.75, 4.02, 0.85);

/**
 * Site 1 — Signal Cabin 4 & Rainy Tracks (`SignalCabinScene.ts`).
 * - 6m × 5m elevated brick signal cabin (y: +3.2m) with wrap-around iron windows,
 *   6 heavy manual track-switch levers, exterior walkable steel staircase descending
 *   to 24m of wet gleaming steel railway tracks, manual iron crossing gate, and
 *   flickering yellow sodium pole (#D4A359).
 * - Grazing-angle (<25°) 3D flashlight puzzle on 1997 signal logbook + police crime-scene Polaroid.
 * - Diegetic scare: crossing gate slams shut downstairs + 35mm camera flash silhouettes tall
 *   raincoat figure 20m away + damp Polaroid of your squad appears on the wet rail!
 */
export function buildSignalCabinScene(
  engine: BureauEngine,
  physics: BureauPhysicsWorld,
  interaction: BureauInteractionSystem,
  particles: BureauParticleSystem,
  callbacks?: BureauFieldSiteCallbacks
): SignalCabinHandles {
  const roomRoot = new THREE.Group();
  roomRoot.name = 'Site1_SignalCabin4AndTracks';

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

  // Shared cached 512px Procedural PBR Materials + room-owned Raindrop Window Shader
  const mats = engine.materialFactory;
  const brickMat = trackMat(mats.getMaterial('damp_colonial_plaster').clone());
  brickMat.color.set('#6C4A3B');
  const ironMat = mats.getMaterial('brushed_oxidized_iron');
  const wetRailMat = trackMat(mats.getMaterial('brushed_oxidized_iron').clone());
  wetRailMat.color.set('#6E7780');
  wetRailMat.roughness = 0.22;
  wetRailMat.metalness = 0.9;
  const teakMat = mats.getMaterial('worn_teak_floorboards');
  const ballastMat = mats.getMaterial('wet_asphalt_puddles');
  const rainWindowMat = trackMat(createRaindropWindowMaterial());

  // =========================================================================
  // 0. LAYERED SECUNDERABAD YARD 4 EXTERIOR VISTA & MONSOON SKY DOME (3 draw calls)
  // =========================================================================
  roomRoot.add(
    buildSecunderabadExteriorVista({
      registerMaterial: trackMat,
      preset: 'signal_yard',
      skyRadius: 42,
    })
  );

  // =========================================================================
  // 1. ELEVATED BRICK SIGNAL CABIN (6m W × 5m D, floor at y = +3.2m)
  // =========================================================================
  const brickParts: THREE.BufferGeometry[] = [
    // Ground brick piers supporting elevated cabin + stone plinth & masonry corner quoins
    prepareSiteMergedPart(new THREE.BoxGeometry(6.0, 3.2, 5.0), {
      pos: [0, 1.6, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(6.28, 0.28, 5.28), {
      pos: [0, 0.14, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(6.22, 0.18, 5.22), {
      pos: [0, 3.18, 0],
    }),
    // Cabin lower wainscot perimeter walls (y: 3.2 -> 4.25m, doorway on east wall z ∈ [0.6, 1.8])
    prepareSiteMergedPart(new THREE.BoxGeometry(6.0, 1.05, 0.22), {
      pos: [0, 3.725, -2.5],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(6.0, 1.05, 0.22), {
      pos: [0, 3.725, 2.5],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.22, 1.05, 5.0), {
      pos: [-3.0, 3.725, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.22, 1.05, 3.0), {
      pos: [3.0, 3.725, -1.0],
    }),
    // Upper corner brick pillars & stone window sill / lintel bands
    prepareSiteMergedPart(new THREE.BoxGeometry(0.35, 3.0, 0.35), {
      pos: [-2.85, 4.7, -2.35],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.35, 3.0, 0.35), {
      pos: [2.85, 4.7, -2.35],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.35, 3.0, 0.35), {
      pos: [-2.85, 4.7, 2.35],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.35, 3.0, 0.35), {
      pos: [2.85, 4.7, 2.35],
    }),
    // Pitched roof eaves slab & ridge cap
    prepareSiteMergedPart(new THREE.BoxGeometry(6.6, 0.28, 5.6), {
      pos: [0, 6.24, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(6.7, 0.18, 1.4), {
      pos: [0, 6.44, 0],
    }),
    // Raised Crushed-Gravel Ballast Beds beneath Main Track (z = -6.5) & Diverted Track 4 (z = -9.2)
    prepareSiteMergedPart(new THREE.BoxGeometry(26.0, 0.08, 2.5), {
      pos: [0, 0.02, -6.5],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(26.0, 0.08, 2.5), {
      pos: [0, 0.02, -9.2],
    }),
    // Distant Secunderabad Yard 4 masonry retaining embankment & boundary walls (0 extra draw calls)
    prepareSiteMergedPart(new THREE.BoxGeometry(34.0, 2.6, 0.6), {
      pos: [0, 1.3, -12.6],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(9.0, 4.4, 1.4), {
      pos: [-10.5, 2.2, -13.4],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(10.0, 4.8, 1.4), {
      pos: [10.2, 2.4, -13.4],
    }),
  ];
  roomRoot.add(
    mergeSiteParts('SignalCabinBrickShell', brickParts, brickMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  // Cabin Teak Floor + Desk + Exterior Landing
  const woodParts: THREE.BufferGeometry[] = [
    prepareSiteMergedPart(new THREE.BoxGeometry(5.9, 0.14, 4.9), {
      pos: [0, 3.16, 0],
    }),
    // Signal Logbook Desk (x: -1.5, y: 3.2 -> 3.98, z: 0.85)
    prepareSiteMergedPart(new THREE.BoxGeometry(1.6, 0.08, 0.85), {
      pos: [-1.5, 3.96, 0.85],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.08, 0.74, 0.76), {
      pos: [-2.22, 3.58, 0.85],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.08, 0.74, 0.76), {
      pos: [-0.78, 3.58, 0.85],
    }),
    // Signalman's wooden stool & wall timetable shelf
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.2, 0.22, 0.05, 10), {
      pos: [-1.5, 3.66, 1.38],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.05, 0.07, 0.44, 8), {
      pos: [-1.5, 3.42, 1.38],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(1.4, 0.05, 0.26), {
      pos: [-1.5, 4.85, 2.34],
    }),
  ];
  // Wooden railway sleepers across 24m of dual tracks (x ∈ [-12, +12], z = -6.5 & z = -9.2)
  for (let sx = -12; sx <= 12; sx += 0.8) {
    woodParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 0.08, 2.3), {
        pos: [sx, 0.04, -6.5],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 0.08, 2.3), {
        pos: [sx, 0.04, -9.2],
      })
    );
  }
  roomRoot.add(
    mergeSiteParts('SignalCabinTimberAndSleepers', woodParts, teakMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  // Wrap-around iron-framed window mullions + 6 heavy track-switch levers + exterior steel staircase + sodium pole
  const ironParts: THREE.BufferGeometry[] = [];
  // North, West, South window frames
  for (let wx = -2.2; wx <= 2.2; wx += 1.1) {
    ironParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(0.06, 1.9, 0.06), {
        pos: [wx, 5.15, -2.48],
      })
    );
  }
  ironParts.push(
    prepareSiteMergedPart(new THREE.BoxGeometry(5.8, 0.07, 0.08), {
      pos: [0, 4.26, -2.48],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(5.8, 0.07, 0.08), {
      pos: [0, 6.08, -2.48],
    }),
    // Morse block telegraph bell & instrument housing on the signalman's desk
    prepareSiteMergedPart(new THREE.BoxGeometry(0.28, 0.24, 0.22), {
      pos: [-2.05, 4.12, 0.72],
    }),
    // Weathered Trackside Railway Milepost ("S.C.R. KM 14/4") at x: -5.6, z: -4.8
    prepareSiteMergedPart(new THREE.BoxGeometry(0.12, 1.15, 0.12), {
      pos: [-5.6, 0.58, -4.8],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.48, 0.36, 0.08), {
      pos: [-5.6, 0.96, -4.76],
    })
  );

  // 6 Heavy Manual Iron Track-Switch Levers along the North Bay with notched quadrant plates & hand-grips
  for (let i = 0; i < 6; i++) {
    const lx = -2.0 + i * 0.72;
    const tilt = i === 3 ? -0.32 : 0.24; // Lever #4 pulled to divert Track 4!
    ironParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(0.16, 0.36, 0.52), {
        pos: [lx, 3.38, -1.65],
      }),
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.025, 0.032, 1.28, 8), {
        pos: [lx, 4.02, -1.65 + tilt * 0.3],
        rot: [tilt, 0, 0],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(0.1, 0.16, 0.1), {
        pos: [lx, 4.62, -1.65 + tilt * 0.58],
        rot: [tilt, 0, 0],
      })
    );
  }

  // Exterior Steel Staircase (x = 3.75, landing at z = 1.4, descending north to z = -4.2)
  ironParts.push(
    prepareSiteMergedPart(new THREE.BoxGeometry(1.5, 0.12, 1.5), {
      pos: [3.75, 3.16, 1.4],
    })
  );
  const stairSteps = 16;
  for (let s = 0; s < stairSteps; s++) {
    const t = (s + 1) / stairSteps;
    const sy = 3.2 * (1 - t);
    const sz = 0.65 - t * 4.8;
    ironParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(1.36, 0.08, 0.34), {
        pos: [3.75, sy, sz],
      })
    );
  }
  // Stair outer railing & crossing gate pivot post + flickering sodium streetlamp pole
  ironParts.push(
    prepareSiteMergedPart(new THREE.BoxGeometry(0.06, 0.9, 6.2), {
      pos: [4.46, 2.0, -1.4],
      rot: [0.56, 0, 0],
    }),
    // Crossing gate iron post
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.09, 0.11, 1.4, 8), {
      pos: [-4.2, 0.7, -4.7],
    }),
    // Flickering yellow sodium light pole
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.08, 0.12, 5.6, 8), {
      pos: [4.6, 2.8, -5.2],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.9, 0.1, 0.16), {
      pos: [4.2, 5.52, -5.2],
    }),
    // Distant Yard 4 overhead iron signal gantries spanning the 24m rainy track corridor
    prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 5.6, 0.24), {
      pos: [-10.5, 2.8, -4.4],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 5.6, 0.24), {
      pos: [-10.5, 2.8, -8.8],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.28, 0.28, 4.8), {
      pos: [-10.5, 5.4, -6.6],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 5.6, 0.24), {
      pos: [11.2, 2.8, -4.4],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 5.6, 0.24), {
      pos: [11.2, 2.8, -8.8],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.28, 0.28, 4.8), {
      pos: [11.2, 5.4, -6.6],
    })
  );
  roomRoot.add(
    mergeSiteParts('SignalCabinIronworkAndStairs', ironParts, ironMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  // Wrap-around monsoon rain-streaked glass pane
  const glassMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 1.85),
    rainWindowMat
  );
  glassMesh.name = 'SignalCabinNorthRainGlass';
  glassMesh.position.set(0, 5.18, -2.44);
  roomRoot.add(glassMesh);

  // =========================================================================
  // 2. WET BALLAST GROUND & 24M GLEAMING STEEL RAILWAY TRACKS
  // =========================================================================
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 24),
    ballastMat
  );
  groundMesh.name = 'Yard4WetBallastGround';
  groundMesh.rotation.x = -Math.PI * 0.5;
  groundMesh.position.set(0, 0, -4.0);
  groundMesh.receiveShadow = true;
  roomRoot.add(groundMesh);

  const railParts: THREE.BufferGeometry[] = [
    // Main Line steel rails (z = -5.75 & -7.25)
    prepareSiteMergedPart(new THREE.BoxGeometry(24.0, 0.11, 0.09), {
      pos: [0, 0.13, -5.75],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(24.0, 0.11, 0.09), {
      pos: [0, 0.13, -7.25],
    }),
    // Parallel Track 4 steel rails (z = -8.45 & -9.95)
    prepareSiteMergedPart(new THREE.BoxGeometry(24.0, 0.11, 0.09), {
      pos: [0, 0.13, -8.45],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(24.0, 0.11, 0.09), {
      pos: [0, 0.13, -9.95],
    }),
    // Track 4 Junction switch points / diagonal crossover rails
    prepareSiteMergedPart(new THREE.BoxGeometry(6.8, 0.11, 0.08), {
      pos: [-1.5, 0.13, -7.1],
      rot: [0, 0.38, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(6.8, 0.11, 0.08), {
      pos: [-1.5, 0.13, -8.6],
      rot: [0, 0.38, 0],
    }),
  ];
  roomRoot.add(
    mergeSiteParts('Yard4WetSteelRails24m', railParts, wetRailMat, {
      castShadow: false,
      receiveShadow: true,
    })
  );

  // Manual Iron Crossing Gate Arm (pivots dynamically & slams shut on diegetic scare!)
  const crossingGatePivot = new THREE.Group();
  crossingGatePivot.name = 'ManualIronCrossingGatePivot';
  crossingGatePivot.position.set(-4.2, 1.15, -4.7);
  const gateBarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#D4A359',
      roughness: 0.45,
      metalness: 0.4,
    })
  );
  const gateArmMesh = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 0.1, 0.08),
    gateBarMat
  );
  gateArmMesh.position.set(2.2, 0, 0);
  crossingGatePivot.add(gateArmMesh);
  crossingGatePivot.rotation.z = 1.12; // Raised open initially
  roomRoot.add(crossingGatePivot);

  // =========================================================================
  // 3. PUZZLE PROPS & DIEGETIC SCARE ASSETS
  // =========================================================================
  const tornLogTex = trackTex(createSiteExhibitTexture('signal_logbook_torn'));
  const embossedLogTex = trackTex(
    createSiteExhibitTexture('signal_logbook_embossed')
  );
  const logbookMat = trackMat(
    new THREE.MeshStandardMaterial({ map: tornLogTex, roughness: 0.82 })
  );
  const logbookMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.04, 0.34),
    logbookMat
  );
  logbookMesh.name = 'SignalCabin1997Logbook';
  logbookMesh.position.copy(LOGBOOK_POS);
  roomRoot.add(logbookMesh);

  // Official Police Crime-Scene Polaroid on cabin desk (real procedural Track 4 print texture)
  const buildCrimePolaroidTexture = (): THREE.Texture => {
    if (typeof document === 'undefined') {
      const data = new Uint8Array(64 * 64 * 4);
      for (let i = 0; i < 64 * 64; i++) {
        data[i * 4] = 228;
        data[i * 4 + 1] = 222;
        data[i * 4 + 2] = 208;
        data[i * 4 + 3] = 255;
      }
      const fb = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
      fb.colorSpace = THREE.SRGBColorSpace;
      fb.needsUpdate = true;
      return fb;
    }
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 312;
    const g = c.getContext('2d');
    if (g) {
      g.fillStyle = '#EFECE6';
      g.fillRect(0, 0, 256, 312);
      g.fillStyle = '#181E24';
      g.fillRect(18, 18, 220, 206);
      // Bright morning sun haze & sharp vertical Track 4 post shadow (proves 11:42 AM!)
      const sky = g.createLinearGradient(18, 18, 18, 128);
      sky.addColorStop(0, '#9FA8AD');
      sky.addColorStop(1, '#5A6165');
      g.fillStyle = sky;
      g.fillRect(18, 18, 220, 110);
      g.fillStyle = '#2A2724';
      g.fillRect(18, 124, 220, 100);
      // Perspective rails + crisp short midday shadow
      g.strokeStyle = '#B8B0A0';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(42, 224);
      g.lineTo(106, 124);
      g.moveTo(198, 224);
      g.lineTo(146, 124);
      g.stroke();
      g.fillStyle = '#0B0B0D';
      g.fillRect(166, 94, 12, 86);
      g.fillStyle = 'rgba(0,0,0,0.65)';
      g.fillRect(164, 176, 18, 12);
      g.fillStyle = '#141417';
      g.font = 'bold 14px monospace';
      g.fillText('TRACK 4 · EXHIBIT B', 20, 254);
      g.fillStyle = '#9B1C1C';
      g.font = '12px monospace';
      g.fillText('11:42 SHADOW CHECK', 20, 280);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  const crimePhotoTex = trackTex(buildCrimePolaroidTexture());
  const crimePhotoMat = trackMat(
    new THREE.MeshStandardMaterial({ map: crimePhotoTex, roughness: 0.52 })
  );
  const crimePhotoMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.01, 0.22),
    crimePhotoMat
  );
  crimePhotoMesh.name = 'Track4PoliceCrimePolaroid';
  crimePhotoMesh.position.set(-1.12, 4.01, 0.86);
  roomRoot.add(crimePhotoMesh);

  // Tall grey raincoat silhouette 20m away down the foggy tracks (only illuminated during camera flash!)
  // Built from 16-part articulated trench-coat silhouette (boots, shins, flared coat skirt, belted waist,
  // storm lapels, upturned collar, sleeves, fedora brim & crown)
  const watcherMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#262A2E', roughness: 0.85 })
  );
  const watcherParts = buildDetailedRaincoatWatcherParts(
    [0, 0, 0],
    -Math.PI * 0.5,
    false
  );
  const raincoatWatcherMesh = mergeSiteParts(
    'FogTrackRaincoatWatcher20m',
    watcherParts,
    watcherMat
  );
  raincoatWatcherMesh.position.set(16.0, 0, -6.5);
  raincoatWatcherMesh.visible = false;
  roomRoot.add(raincoatWatcherMesh);

  // Damp Polaroid spawned on the wet rail after the flash scare
  const avatarName = callbacks?.wardrobeConfig?.roleBadge
    ? `BUREAU ${callbacks.wardrobeConfig.roleBadge.replace(/_/g, ' ').toUpperCase()}`
    : 'BUREAU 13 SQUAD';
  const dampPolaroidTex = trackTex(
    createSiteExhibitTexture('signal_polaroid_avatars', avatarName)
  );
  const dampPolaroidMat = trackMat(
    new THREE.MeshStandardMaterial({ map: dampPolaroidTex, roughness: 0.35 })
  );
  const dampRailPolaroidMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.012, 0.28),
    dampPolaroidMat
  );
  dampRailPolaroidMesh.name = 'WetRailSquadPolaroid';
  dampRailPolaroidMesh.position.set(3.2, 0.09, -6.4);
  dampRailPolaroidMesh.visible = false;
  roomRoot.add(dampRailPolaroidMesh);

  // Return-to-Dispatch-Map signpost near the track crossing
  const dispatchPostMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 1.35, 0.08),
    trackMat(new THREE.MeshStandardMaterial({ color: '#D4A359', roughness: 0.5 }))
  );
  dispatchPostMesh.name = 'SignalCabinDispatchReturnPost';
  dispatchPostMesh.position.set(-2.2, 0.68, -4.2);
  roomRoot.add(dispatchPostMesh);

  // =========================================================================
  // 4. RAPIER3D WATERTIGHT COLLIDERS (Cabin + Walkable Steel Stairs + Track Yard)
  // =========================================================================
  // Ground ballast floor
  physics.addStaticBox({ center: [0, -0.25, -4.0], halfExtents: [17, 0.25, 12] });
  // Elevated cabin floor
  physics.addStaticBox({ center: [0, 3.1, 0], halfExtents: [3.0, 0.12, 2.5] });
  // Cabin north, south, west walls + east wall leaving 1.3m doorway at z ∈ [0.8, 2.0]
  physics.addStaticBox({ center: [0, 4.7, -2.55], halfExtents: [3.1, 1.5, 0.14] });
  physics.addStaticBox({ center: [0, 4.7, 2.55], halfExtents: [3.1, 1.5, 0.14] });
  physics.addStaticBox({ center: [-3.05, 4.7, 0], halfExtents: [0.14, 1.5, 2.6] });
  physics.addStaticBox({ center: [3.05, 4.7, -1.0], halfExtents: [0.14, 1.5, 1.55] });
  // Cabin brick pier ground blocker (underneath cabin)
  physics.addStaticBox({ center: [0, 1.55, 0], halfExtents: [3.0, 1.55, 2.5] });
  // Exterior landing + smooth walkable steel staircase treads
  physics.addStaticBox({ center: [3.75, 3.1, 1.4], halfExtents: [0.8, 0.12, 0.8] });
  for (let s = 0; s < stairSteps; s++) {
    const t = (s + 1) / stairSteps;
    physics.addStaticBox({
      center: [3.75, 3.2 * (1 - t) - 0.06, 0.65 - t * 4.8],
      halfExtents: [0.72, 0.09, 0.22],
    });
  }
  // Track yard perimeter walls keeping players cleanly inside the 24m rainy tracks
  physics.addStaticBox({ center: [0, 2.0, -10.2], halfExtents: [14, 2.0, 0.3] });
  physics.addStaticBox({ center: [-11.8, 2.0, -4.0], halfExtents: [0.3, 2.0, 7.0] });
  physics.addStaticBox({ center: [11.8, 2.0, -4.0], halfExtents: [0.3, 2.0, 7.0] });

  // =========================================================================
  // 5. LIGHTING (Strictly 1 Shadow-Casting Light: Flickering Yellow Sodium Pole!)
  // =========================================================================
  engine.roomShadowLight.color.set(OBSIDIAN_FORENSIC_PALETTE.warmTungsten);
  engine.roomShadowLight.intensity = 34;
  engine.roomShadowLight.distance = 26;
  engine.roomShadowLight.angle = 1.22;
  engine.roomShadowLight.penumbra = 0.62;
  engine.roomShadowLight.position.set(4.1, 5.45, -5.2);
  engine.roomShadowLight.target.position.set(0.0, 0.4, -4.8);
  engine.roomShadowLight.castShadow = true;

  const cabinInteriorLamp = new THREE.PointLight('#D4A359', 5.5, 8.5, 1.6);
  cabinInteriorLamp.position.set(0, 5.7, 0);
  cabinInteriorLamp.castShadow = false;

  // Brief non-shadowing 35mm camera flash point light out on the misty tracks
  const cameraFlashLight = new THREE.PointLight('#FFFFFF', 0, 28, 1.1);
  cameraFlashLight.position.set(14.8, 1.8, -6.5);
  cameraFlashLight.castShadow = false;

  roomRoot.add(cabinInteriorLamp, cameraFlashLight);

  // =========================================================================
  // 6. PARTICLES & 3P DETECTIVE AVATAR
  // =========================================================================
  particles.setAnchors({
    rainZoneCenter: [0, 2.5, -5.8],
    rippleZoneCenter: [0, 0.02, -6.2],
    rippleZoneHalfExtents: [10.0, 3.8],
    smokeOrigin: [4.1, 5.4, -5.2],
    secondarySmokeOrigin: null,
    ventOrigin: [0, 5.8, 0],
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
  // 7. PUZZLE STATE & INTERACTABLES
  // =========================================================================
  let logbookRevealed = false;
  let crossingGateSlammed = false;
  let gateAngleRad = 1.12;
  let flashTimerSec = 0;
  let dampPolaroidSpawned = false;
  let elapsedSec = 0;

  const revealLogbookViaGrazingLight = (): void => {
    if (logbookRevealed) return;
    logbookRevealed = true;
    logbookMat.map = embossedLogTex;
    logbookMat.needsUpdate = true;

    callbacks?.onDiscovery?.({
      id: 'site1_signal_logbook_1142am',
      title: 'Signal Logbook · 11:42 AM',
      subtitle: 'Embossed Impression on Torn Page',
      category: 'dossier',
      backNote:
        'Grazing flashlight angle (<25°) revealed the embossed ink impression: "Oct 14, 1997 — 11:42 AM — Private Cargo Rake diverted to Track 4."',
    });

    // Trigger Diegetic Scare: Crossing gate slams shut + 35mm white camera flash 20m away!
    crossingGateSlammed = true;
    flashTimerSec = 0.65;
    raincoatWatcherMesh.visible = true;
    dampPolaroidSpawned = true;
    dampRailPolaroidMesh.visible = true;

    callbacks?.onScareEvent?.(
      'CLANG! Crossing Gate Slams Shut · Camera Flash in the Fog',
      'Downstairs, the iron crossing gate slams closed by itself. Twenty meters down the misty track, a 35mm flash pops blinding white—silhouetting a tall raincoat figure before vanishing. Check the wet rails downstairs.'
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
    logbookMesh,
    'signal_1997_logbook',
    '[E] 1997 Signal Logbook — Examine Torn Page',
    'Torn Page · Shine 3D Flashlight at Grazing Angle (<25°)',
    () => {
      if (!logbookRevealed) {
        revealLogbookViaGrazingLight();
      }
      callbacks?.onInspectItem?.(
        '1997 Signal Cabin Logbook (Embossed Impression)',
        'Low grazing torchlight lifts the indented graphite script from the torn page: "Oct 14, 1997 — 11:42 AM — Private Cargo Rake diverted to Track 4." Downstairs, the iron crossing gate just slammed shut!'
      );
    }
  );

  register(
    crimePhotoMesh,
    'signal_police_polaroid',
    '[E] Police Crime-Scene Polaroid — Recover Track 4 Photo',
    'Track 4 · Sharp West-Angled Shadow',
    () => {
      callbacks?.onDiscovery?.({
        id: 'site1_police_polaroid_shadow',
        title: 'Track 4 Official Polaroid',
        subtitle: 'Sharp West Shadow Contradicts 11:42 PM',
        category: 'photo',
        backNote:
          'Official 1997 police Polaroid recovered from Signal Cabin 4 desk. Crisp west-angled solar shadow directly contradicts the falsified 11:42 PM report.',
      });
      callbacks?.onInspectItem?.(
        'Official 1997 Police Crime-Scene Polaroid',
        'A hard, razor-edged afternoon shadow slices west across the derailed coach on Track 4 — physically impossible at 11:42 PM. Analyze under the Bureau 13 Darkroom Protractor.'
      );
    }
  );

  register(
    dampRailPolaroidMesh,
    'signal_damp_rail_polaroid',
    '[E] Damp Rail Polaroid — Recover Fresh Print',
    'Still Developing · Left 8 Seconds Ago',
    () => {
      if (!dampPolaroidSpawned) return;
      callbacks?.onDiscovery?.({
        id: 'site1_watcher_rail_polaroid',
        title: 'Damp Rail Polaroid (8s Ago)',
        subtitle: 'Your Squad Looking Out Signal Cabin 4',
        category: 'photo',
        backNote:
          'Found lying fresh on the rain-soaked steel rail where the camera flashed: a photograph of your own friends\' customized 3D detectives peering out the Signal Cabin window 8 seconds ago.',
      });
      callbacks?.onInspectItem?.(
        'Damp Polaroid Lying on the Wet Rail',
        'The tracks are empty—except for this fresh Polaroid soaking on the steel rail. It shows your own customized detective squad looking down through the Signal Cabin 4 window just 8 seconds ago.'
      );
    }
  );

  register(
    dispatchPostMesh,
    'site_return_dispatch_map',
    '[E] Yard 4 Dispatch Signpost — Open Secunderabad Map',
    'Return to Bureau 13 HQ or Travel to Another Site',
    () => {
      callbacks?.onReturnToDispatch?.();
    }
  );

  engine.scene.add(roomRoot);

  // Scratch vector for grazing-angle check (zero per-frame heap allocations)
  const toBook = new THREE.Vector3();

  const update = (dtSec: number, ctx: BureauFieldSiteUpdateContext): void => {
    const step = Math.max(0, Math.min(0.1, dtSec));
    elapsedSec += step;
    rainWindowMat.uniforms.uTime.value = ctx.reducedMotion
      ? elapsedSec * 0.25
      : elapsedSec;

    // Flickering yellow sodium pole light
    const flicker = ctx.reducedMotion
      ? 1.0
      : 0.92 +
        Math.sin(elapsedSec * 19.0) * 0.06 +
        (Math.sin(elapsedSec * 5.7) > 0.93 ? -0.35 : 0);
    engine.roomShadowLight.intensity = 34 * flicker;

    // Grazing-angle (<25°) automatic flashlight detection on the 1997 Signal Logbook!
    if (!logbookRevealed && ctx.flashlightEnabled) {
      const [fx, fy, fz] = ctx.flashlightOrigin;
      const [dx, dy, dz] = ctx.flashlightDirection;
      toBook.set(LOGBOOK_POS.x - fx, LOGBOOK_POS.y - fy, LOGBOOK_POS.z - fz);
      const dist = toBook.length();
      if (dist < 3.2 && dist > 0.25) {
        toBook.divideScalar(dist);
        const align = toBook.x * dx + toBook.y * dy + toBook.z * dz;
        // Grazing angle relative to horizontal tabletop normal (0,1,0): |dy| < sin(25°) ≈ 0.4226
        const grazingAngleDeg = (Math.asin(Math.min(1, Math.abs(dy))) * 180) / Math.PI;
        if (align > 0.85 && grazingAngleDeg < 25) {
          revealLogbookViaGrazingLight();
        }
      }
    }

    // Crossing gate slams shut dynamically
    const targetGateAngle = crossingGateSlammed ? 0.0 : 1.12;
    gateAngleRad += (targetGateAngle - gateAngleRad) * (1 - Math.exp(-12 * step));
    crossingGatePivot.rotation.z = gateAngleRad;

    // 35mm Camera Flash white point-light pulse silhouetting the raincoat figure 20m away
    if (flashTimerSec > 0) {
      flashTimerSec = Math.max(0, flashTimerSec - step);
      const pulse = Math.pow(flashTimerSec / 0.65, 2.2);
      cameraFlashLight.intensity = 65 * pulse;
      if (flashTimerSec <= 0.04) {
        raincoatWatcherMesh.visible = false;
        cameraFlashLight.intensity = 0;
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
    siteId: 'signal_cabin_4',
    roomRoot,
    playerAvatarMesh,
    detectiveAvatar,
    detectiveAnimator,
    interactableObjects,
    spawnPoint: SIGNAL_CABIN_SPAWN,
    update,
    dispose,
    isLogbookRevealed: () => logbookRevealed,
    isCrossingGateSlammed: () => crossingGateSlammed,
    isDampPolaroidSpawned: () => dampPolaroidSpawned,
    revealLogbookViaGrazingLight,
  };
}
