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
import {
  type BureauFieldSiteCallbacks,
  type BureauFieldSiteHandles,
  type BureauFieldSiteUpdateContext,
  buildSecunderabadExteriorVista,
  createSiteExhibitTexture,
  mergeSiteParts,
  prepareSiteMergedPart,
} from './SiteCommon.ts';

export interface GodownSceneHandles extends BureauFieldSiteHandles {
  readonly isPratapConfessed: () => boolean;
  readonly isShutterTimerDefused: () => boolean;
  readonly getSwayingBulbAngleRad: () => number;
}

const GODOWN_SPAWN: readonly [number, number, number] = [0.0, 0.9, 4.6];

/**
 * Site 4 — Platform 6 Abandoned Parcel Godown (`GodownScene.ts` — Act III Climax).
 * - 18m × 12m × 6m cavernous corrugated-tin railway warehouse echoing with monsoon thunder,
 *   towering stacked wooden freight crates forming tense sightlines, open north loading bay
 *   doors, and a single swaying bare tungsten bulb at the center driving moving crate shadows.
 * - Climax Prop: Inspector Pratap sits bound to an iron chair beneath a rigged 1997 camera
 *   shutter-timer wired to kerosene cans and a live red signal flare (armed for the 04:10 AM
 *   Express vibration). Interacting triggers his confession (he hid Roll #09 inside Room 13)
 *   and unlocks wire-defusal once the squad solves the Final 5-Pin Reconstruction Panel!
 */
export function buildGodownScene(
  engine: BureauEngine,
  physics: BureauPhysicsWorld,
  interaction: BureauInteractionSystem,
  particles: BureauParticleSystem,
  callbacks?: BureauFieldSiteCallbacks
): GodownSceneHandles {
  const roomRoot = new THREE.Group();
  roomRoot.name = 'Site4_Platform6ParcelGodown';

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
  const tinMat = mats.getMaterial('brushed_oxidized_iron');
  const concreteMat = mats.getMaterial('wet_asphalt_puddles');
  const crateStencilTex = trackTex(
    createSiteExhibitTexture('stenciled_freight_crate')
  );
  const crateMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: crateStencilTex,
      roughness: 0.82,
      metalness: 0.06,
    })
  );
  const keroseneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#9B1C1C',
      roughness: 0.36,
      metalness: 0.55,
    })
  );

  // =========================================================================
  // 0. LAYERED PLATFORM 6 EXTERIOR VISTA & MONSOON SKY DOME (3 draw calls)
  // =========================================================================
  const exteriorVista = buildSecunderabadExteriorVista({
    registerMaterial: trackMat,
    preset: 'platform_godown',
    skyRadius: 44,
  });
  // Rotate 180° so the Platform 6 canopy, distant railway signal aspects, catenary wires & skyline
  // sit directly outside the open North loading bay doors (z < -6.0)
  exteriorVista.rotation.y = Math.PI;
  roomRoot.add(exteriorVista);

  // =========================================================================
  // 1. 18m × 12m × 6m CORRUGATED-TIN RAILWAY WAREHOUSE WITH STEEL ROOF TRUSSES
  // =========================================================================
  const aoBounds = {
    floorY: 0,
    ceilingY: 6.0,
    roomHalfWidth: 9.0,
    roomHalfDepth: 6.0,
    minCreaseFactor: 0.4,
  };
  const warehouseTinParts: THREE.BufferGeometry[] = [
    // East, West, South corrugated tin walls (subdivided for baked corner AO)
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(12.0, 6.0, 8, 4),
      {
        pos: [9.0, 3.0, 0],
        rot: [0, -Math.PI * 0.5, 0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(12.0, 6.0, 8, 4),
      {
        pos: [-9.0, 3.0, 0],
        rot: [0, Math.PI * 0.5, 0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(18.0, 6.0, 10, 4),
      {
        pos: [0, 3.0, 6.0],
        rot: [0, Math.PI, 0],
      },
      aoBounds
    ),
    // North loading-bay wall framing wide open monsoon bay doors (x ∈ [-3.2, +3.2] open!)
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(5.8, 6.0, 4, 4),
      {
        pos: [-6.1, 3.0, -6.0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(5.8, 6.0, 4, 4),
      {
        pos: [6.1, 3.0, -6.0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(6.4, 1.8, 4, 2),
      {
        pos: [0, 5.1, -6.0],
      },
      aoBounds
    ),
    // Rolled-open heavy steel sliding loading bay doors & overhead track rail at z = -5.92
    prepareSiteMergedPart(new THREE.BoxGeometry(7.2, 0.14, 0.14), {
      pos: [0, 4.26, -5.9],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(1.65, 4.18, 0.12), {
      pos: [-3.95, 2.09, -5.88],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(1.65, 4.18, 0.12), {
      pos: [3.95, 2.09, -5.88],
    }),
    // Raised loading bay threshold kerb & recessed cast-iron storm drainage grates at z = -5.85
    prepareSiteMergedPart(new THREE.BoxGeometry(6.4, 0.08, 0.24), {
      pos: [0, 0.04, -5.95],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(1.2, 0.03, 0.36), {
      pos: [-1.8, 0.015, -5.62],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(1.2, 0.03, 0.36), {
      pos: [1.8, 0.015, -5.62],
    }),
    // Overhead corrugated roof
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(18.0, 12.0, 10, 8),
      {
        pos: [0, 6.0, 0],
        rot: [Math.PI * 0.5, 0, 0],
      },
      aoBounds
    ),
    // Longitudinal roof purlins
    prepareSiteMergedPart(new THREE.BoxGeometry(0.14, 0.14, 11.8), {
      pos: [-4.5, 5.88, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.14, 0.14, 11.8), {
      pos: [0, 5.9, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.14, 0.14, 11.8), {
      pos: [4.5, 5.88, 0],
    }),
    // Exterior Platform 6 monsoon loading-bay canopy, stanchions & distant rail shed wall (0 extra draw calls)
    prepareSiteMergedPart(new THREE.BoxGeometry(8.6, 0.16, 3.6), {
      pos: [0, 4.35, -7.8],
      rot: [0.1, 0, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.22, 4.3, 0.22), {
      pos: [-3.9, 2.15, -9.3],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.22, 4.3, 0.22), {
      pos: [3.9, 2.15, -9.3],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(24.0, 5.2, 0.6), {
      pos: [0, 2.6, -15.8],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(24.0, 0.24, 2.2), {
      pos: [0, 4.9, -14.6],
    }),
    // Iron chair binding Inspector Pratap at center (x: 0, z: -0.4) + braided sync wire to rig
    prepareSiteMergedPart(new THREE.BoxGeometry(0.56, 0.08, 0.56), {
      pos: [0, 0.48, -0.4],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.56, 0.85, 0.08), {
      pos: [0, 0.92, -0.66],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.025, 0.025, 0.48, 8), {
      pos: [-0.24, 0.24, -0.16],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.025, 0.025, 0.48, 8), {
      pos: [0.24, 0.24, -0.16],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.025, 0.025, 0.48, 8), {
      pos: [-0.24, 0.24, -0.64],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.025, 0.025, 0.48, 8), {
      pos: [0.24, 0.24, -0.64],
    }),
    // Braided copper trigger wire linking Pratap's chair leg to the 1997 shutter-timer relay
    prepareSiteMergedPart(new THREE.BoxGeometry(0.68, 0.018, 0.018), {
      pos: [0.46, 0.34, -0.36],
      rot: [0, 0, 0.26],
    }),
  ];

  // 4 Full Structural Steel Roof Truss Frames + Wall I-Beam Stanchions & Diagonal Web Struts
  for (const tz of [-4.2, -1.4, 1.4, 4.2]) {
    warehouseTinParts.push(
      // Horizontal lower tie chord across the 18m span
      prepareSiteMergedPart(new THREE.BoxGeometry(17.8, 0.18, 0.18), {
        pos: [0, 5.25, tz],
      }),
      // West & East vertical steel wall columns
      prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 6.0, 0.24), {
        pos: [-8.86, 3.0, tz],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 6.0, 0.24), {
        pos: [8.86, 3.0, tz],
      }),
      // Center king post & diagonal truss web bracing struts
      prepareSiteMergedPart(new THREE.BoxGeometry(0.14, 0.72, 0.14), {
        pos: [0, 5.62, tz],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(4.4, 0.12, 0.12), {
        pos: [-2.2, 5.6, tz],
        rot: [0, 0, -0.16],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(4.4, 0.12, 0.12), {
        pos: [2.2, 5.6, tz],
        rot: [0, 0, 0.16],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(4.4, 0.12, 0.12), {
        pos: [-6.6, 5.6, tz],
        rot: [0, 0, 0.16],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(4.4, 0.12, 0.12), {
        pos: [6.6, 5.6, tz],
        rot: [0, 0, -0.16],
      })
    );
  }
  roomRoot.add(
    mergeSiteParts('GodownCorrugatedTinAndChair', warehouseTinParts, tinMat, {
      castShadow: false,
      receiveShadow: true,
    })
  );

  // Damp Concrete Warehouse Floor + Exterior Platform 6 Loading Apron (0 extra draw calls)
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(24.0, 23.0),
    concreteMat
  );
  floorMesh.name = 'GodownConcreteFloor';
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.set(0, 0, -5.0);
  floorMesh.receiveShadow = true;
  roomRoot.add(floorMesh);

  // =========================================================================
  // 2. TOWERING STACKED STENCILED WOODEN FREIGHT CRATES (Tense Sightlines + Exact Colliders)
  // =========================================================================
  const crateSpecs: readonly {
    readonly pos: readonly [number, number, number];
    readonly size: readonly [number, number, number];
  }[] = [
    { pos: [-5.6, 1.3, -2.4], size: [2.4, 2.6, 2.2] },
    { pos: [-5.2, 3.25, -2.2], size: [1.6, 1.3, 1.6] },
    { pos: [-5.8, 1.1, 2.3], size: [2.2, 2.2, 2.4] },
    { pos: [5.5, 1.4, -2.1], size: [2.4, 2.8, 2.4] },
    { pos: [5.3, 3.4, -1.9], size: [1.5, 1.2, 1.5] },
    { pos: [5.7, 1.2, 2.4], size: [2.6, 2.4, 2.2] },
    { pos: [-2.6, 0.9, 1.9], size: [1.5, 1.8, 1.4] },
    { pos: [2.8, 1.0, 1.5], size: [1.6, 2.0, 1.5] },
  ];
  const crateParts: THREE.BufferGeometry[] = [];
  for (const c of crateSpecs) {
    const [w, h, d] = c.size;
    const [cx, cy, cz] = c.pos;
    crateParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(w, h, d), { pos: c.pos }),
      // Raised timber top/bottom framing battens & shipping pallet base for 3D crate relief
      prepareSiteMergedPart(new THREE.BoxGeometry(w + 0.08, 0.12, d + 0.08), {
        pos: [cx, cy + h * 0.5 - 0.06, cz],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08), {
        pos: [cx, cy - h * 0.5 + 0.07, cz],
      })
    );
    physics.addStaticBox({
      center: c.pos,
      halfExtents: [w * 0.5, h * 0.5, d * 0.5],
    });
  }
  // Coiled hemp binding ropes wrapped around Inspector Pratap's chair torso & wrists
  for (const ry of [0.76, 0.92, 1.06]) {
    crateParts.push(
      prepareSiteMergedPart(
        new THREE.CylinderGeometry(0.24, 0.24, 0.038, 10),
        { pos: [0, ry, -0.42] }
      )
    );
  }
  roomRoot.add(
    mergeSiteParts('GodownToweringFreightCrates', crateParts, crateMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  // =========================================================================
  // 3. SINGLE SWAYING BARE TUNGSTEN BULB PENDULUM AT CENTER
  // =========================================================================
  const bulbPendulumPivot = new THREE.Group();
  bulbPendulumPivot.name = 'SwayingTungstenBulbPendulum';
  bulbPendulumPivot.position.set(0, 6.0, -0.35);

  const cordMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 2.2, 6),
    tinMat
  );
  cordMesh.position.set(0, -1.1, 0);

  const bulbGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#EFECE6',
      emissive: '#D4A359',
      emissiveIntensity: 2.4,
      roughness: 0.18,
    })
  );
  const bulbMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 10, 8),
    bulbGlassMat
  );
  bulbMesh.position.set(0, -2.25, 0);

  bulbPendulumPivot.add(cordMesh, bulbMesh);
  roomRoot.add(bulbPendulumPivot);

  // =========================================================================
  // 4. CLIMAX PROP: BOUND INSPECTOR PRATAP + 1997 SHUTTER-TIMER KEROSENE RIG
  // =========================================================================
  const pratapAvatar = new DetectiveAvatar({
    skinToneIdx: 2,
    hairstyle: 'short_fade',
    hairColorIdx: 3,
    outfit: 'trench_coat',
    outfitColor: 'charcoal',
    accessory: 'brass_wristwatch',
    roleBadge: 'lead_investigator',
  });
  pratapAvatar.root.name = 'BoundInspectorPratapRig';
  pratapAvatar.root.position.set(0, 0.02, -0.36);
  const pratapAnimator = new AvatarAnimator(pratapAvatar.joints);
  roomRoot.add(pratapAvatar.root);

  // Rigged 1997 Camera Shutter-Timer + Kerosene Cans + Live Red Signal Flare
  const rigGroup = new THREE.Group();
  rigGroup.name = 'Rigged1997ShutterTimerAndKerosene';
  rigGroup.position.set(0.85, 0, -0.36);

  const keroseneParts: THREE.BufferGeometry[] = [
    prepareSiteMergedPart(new THREE.BoxGeometry(0.32, 0.44, 0.24), {
      pos: [0, 0.22, 0.16],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.32, 0.44, 0.24), {
      pos: [0, 0.22, -0.18],
    }),
  ];
  rigGroup.add(
    mergeSiteParts('GodownKeroseneCans', keroseneParts, keroseneMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  const timerTex = trackTex(createSiteExhibitTexture('godown_timer_rig'));
  const timerBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.22, 0.18),
    trackMat(new THREE.MeshStandardMaterial({ map: timerTex, roughness: 0.42 }))
  );
  timerBox.position.set(0, 0.62, 0);

  const flareMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#9B1C1C',
      emissive: '#9B1C1C',
      emissiveIntensity: 2.2,
      roughness: 0.3,
    })
  );
  const flareTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.26, 8),
    flareMat
  );
  flareTube.position.set(-0.18, 0.58, 0);
  flareTube.rotation.z = 0.25;

  rigGroup.add(timerBox, flareTube);
  roomRoot.add(rigGroup);

  // Exit Signpost back to Dispatch Map at South Wall
  const exitDoorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 2.3, 0.1),
    tinMat
  );
  exitDoorMesh.name = 'GodownExitDoor';
  exitDoorMesh.position.set(0, 1.15, 5.92);
  roomRoot.add(exitDoorMesh);

  // =========================================================================
  // 5. RAPIER3D WATERTIGHT COLLIDERS (18m × 12m Warehouse)
  // =========================================================================
  physics.addStaticBox({ center: [0, -0.25, 0], halfExtents: [9.2, 0.25, 6.2] });
  physics.addStaticBox({ center: [-9.1, 3.0, 0], halfExtents: [0.15, 3.0, 6.2] });
  physics.addStaticBox({ center: [9.1, 3.0, 0], halfExtents: [0.15, 3.0, 6.2] });
  physics.addStaticBox({ center: [0, 3.0, 6.1], halfExtents: [9.2, 3.0, 0.15] });
  physics.addStaticBox({ center: [0, 3.0, -6.1], halfExtents: [9.2, 3.0, 0.15] });
  // Pratap chair & kerosene rig blocker
  physics.addStaticBox({ center: [0.3, 0.65, -0.38], halfExtents: [0.82, 0.65, 0.45] });

  // =========================================================================
  // 6. LIGHTING (Strictly 1 Shadow-Casting Light: Swaying Bare Tungsten Bulb)
  // =========================================================================
  engine.roomShadowLight.color.set(OBSIDIAN_FORENSIC_PALETTE.warmTungsten);
  engine.roomShadowLight.intensity = 38;
  engine.roomShadowLight.distance = 22;
  engine.roomShadowLight.angle = 1.28;
  engine.roomShadowLight.penumbra = 0.58;
  engine.roomShadowLight.position.set(0, 3.75, -0.35);
  engine.roomShadowLight.target.position.set(0, 0, -0.35);
  engine.roomShadowLight.castShadow = true;

  const flareGlowLight = new THREE.PointLight('#9B1C1C', 3.4, 6.5, 1.7);
  flareGlowLight.position.set(0.68, 0.72, -0.35);
  flareGlowLight.castShadow = false;
  roomRoot.add(flareGlowLight);

  // =========================================================================
  // 7. PARTICLES & 3P DETECTIVE AVATAR
  // =========================================================================
  particles.setAnchors({
    rainZoneCenter: [0, 2.4, -7.2], // Monsoon rain blowing through open north loading bay
    rippleZoneCenter: [0, 0.02, -6.5],
    rippleZoneHalfExtents: [4.5, 2.2],
    smokeOrigin: [0.68, 0.72, -0.35], // Live red signal flare smoke
    secondarySmokeOrigin: null,
    ventOrigin: [0, 5.4, -0.35],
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
  // 8. CLIMAX CONFESSION & WIRE-DEFUSAL INTERACTABLES
  // =========================================================================
  let pratapConfessed = false;
  let shutterTimerDefused = false;
  let elapsedSec = 0;
  let bulbSwingAngleRad = 0;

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
    pratapAvatar.root,
    'godown_inspector_pratap',
    '[E] Inspector Pratap — Question Bound Hostage',
    'Act III Climax Confession · Where Is Roll #09?',
    () => {
      pratapConfessed = true;
      callbacks?.onDiscovery?.({
        id: 'site4_pratap_confession_roll09',
        title: 'Pratap Confession · Roll #09',
        subtitle: 'Hidden Inside Room 13 Seven Years Ago',
        category: 'dossier',
        backNote:
          'Inspector Pratap confesses in terror: seven years ago, he hid Roll #09 inside Room 13 (your Bureau 13 office!) beneath the previous tenant\'s storage box/clock—and the 04:10 AM Express vibration will trip this flare!',
      });
      callbacks?.onInspectItem?.(
        'Inspector Pratap\'s Terrified Confession',
        '"Cut the wire! When the 04:10 AM Express hits Platform 6, the vibration trips the 1997 camera shutter-timer! Listen—I hid Roll #09 seven years ago inside YOUR office, Room 13, taped underneath the old storage carton! Solve the Corkboard Reconstruction so you know which wire stops the relay!"'
      );
    }
  );

  register(
    rigGroup,
    'godown_shutter_timer_rig',
    '[E] 1997 Shutter-Timer Rig — Defuse Flare Relay',
    'Armed for 04:10 AM Express Vibration · Requires Solved Board',
    () => {
      const boardSolved = callbacks?.isBoardSolved ? callbacks.isBoardSolved() : false;
      if (!boardSolved) {
        callbacks?.onInspectItem?.(
          'Shutter-Timer Rig Still Armed!',
          'Three braided camera sync wires feed the kerosene flare relay. Solve the Final 5-Pin Reconstruction Panel on your Bureau 13 Corkboard first to confirm the 5th conspirator and safely defuse the rig!'
        );
        return;
      }
      shutterTimerDefused = true;
      flareMat.emissiveIntensity = 0.05;
      flareGlowLight.intensity = 0;
      callbacks?.onScareEvent?.(
        'SHUTTER-TIMER DEFUSED — CASE 01 CLIMAX RESOLVED!',
        'You snip the copper sync lead seconds before the 04:10 AM Express rumbles past Platform 6. The red signal flare dies harmlessly—Inspector Pratap is secured and Subba Rao\'s cover-up is exposed!'
      );
      callbacks?.onInspectItem?.(
        '1997 Shutter-Timer Rig Defused',
        'The vibration relay clicks open cleanly and the flare extinguishes. Case 01 — The Exposure is ready for final arrest filing.'
      );
    }
  );

  register(
    exitDoorMesh,
    'site_return_dispatch_map',
    '[E] Godown Loading Bay Exit — Open Dispatch Map',
    'Return to Bureau 13 HQ or Travel',
    () => {
      callbacks?.onReturnToDispatch?.();
    }
  );

  engine.scene.add(roomRoot);

  const update = (dtSec: number, ctx: BureauFieldSiteUpdateContext): void => {
    const step = Math.max(0, Math.min(0.1, dtSec));
    elapsedSec += step;

    // Swaying bare tungsten bulb pendulum driving moving warehouse crate shadows
    bulbSwingAngleRad = ctx.reducedMotion
      ? 0.04
      : Math.sin(elapsedSec * 1.45) * 0.28;
    bulbPendulumPivot.rotation.z = bulbSwingAngleRad;
    const bulbX = Math.sin(bulbSwingAngleRad) * 2.25;
    const bulbY = 6.0 - Math.cos(bulbSwingAngleRad) * 2.25;
    engine.roomShadowLight.position.set(bulbX, bulbY, -0.35);
    engine.roomShadowLight.target.position.set(bulbX * 1.65, 0, -0.35);
    engine.roomShadowLight.target.updateMatrixWorld();

    // Pulsing live red signal flare until defused
    if (!shutterTimerDefused) {
      const flarePulse = ctx.reducedMotion
        ? 1.0
        : 0.78 + Math.sin(elapsedSec * 18.0) * 0.22;
      flareGlowLight.intensity = 3.4 * flarePulse;
    }

    // Bound Inspector Pratap terrified subtle struggle, proximity eye-contact & immediate camera shutter reaction
    let pratapLookYaw = Math.sin(elapsedSec * 2.8) * 0.28;
    let pratapLookPitch = 0.14;
    const playerDx = ctx.playerPosition[0] - pratapAvatar.root.position.x;
    const playerDz = ctx.playerPosition[2] - pratapAvatar.root.position.z;
    const playerDist = Math.hypot(playerDx, playerDz);

    if (pratapPhotoReactTimer > 0) {
      pratapPhotoReactTimer = Math.max(0, pratapPhotoReactTimer - step);
      const dx = lastShutterPos[0] - pratapAvatar.root.position.x;
      const dz = lastShutterPos[2] - pratapAvatar.root.position.z;
      const desiredYaw = Math.atan2(dx, dz) - pratapAvatar.root.rotation.y;
      pratapLookYaw = Math.max(-0.85, Math.min(0.85, desiredYaw));
      pratapLookPitch = 0.22;
    } else if (playerDist < 4.2) {
      const desiredYaw = Math.atan2(playerDx, playerDz) - pratapAvatar.root.rotation.y;
      pratapLookYaw = Math.max(-0.82, Math.min(0.82, desiredYaw));
      pratapLookPitch = shutterTimerDefused ? 0.04 : 0.16;
    }

    pratapAnimator.update({
      dtSec: step,
      horizontalSpeedMps: 0,
      crouching: true,
      sprinting: false,
      lookYawOffsetRad: pratapLookYaw,
      lookPitchRad: pratapLookPitch,
      aimingTool: false,
      gesturePose:
        pratapPhotoReactTimer > 0
          ? 'camera_recoil'
          : !shutterTimerDefused && playerDist < 3.6
            ? 'conversing'
            : 'default',
      voiceVolume01:
        !shutterTimerDefused && playerDist < 3.6
          ? 0.35 + 0.25 * Math.sin(elapsedSec * 11.0)
          : 0,
      reducedMotion: ctx.reducedMotion,
    });
  };

  let pratapPhotoReactTimer = 0;
  const lastShutterPos: [number, number, number] = [0, 1.5, 4.0];
  const handleCameraShutter = (ev: Event) => {
    const detail = (ev as CustomEvent<{
      readonly position?: readonly [number, number, number];
      readonly locationId?: string;
    }>).detail;
    if (!detail || (detail.locationId && detail.locationId !== 'parcel_godown')) {
      return;
    }
    if (detail.position) {
      lastShutterPos[0] = detail.position[0];
      lastShutterPos[1] = detail.position[1];
      lastShutterPos[2] = detail.position[2];
    }
    pratapPhotoReactTimer = 2.6;
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('bureau:camera_shutter', handleCameraShutter);
  }

  const dispose = (): void => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('bureau:camera_shutter', handleCameraShutter);
    }
    detectiveAvatar.dispose();
    pratapAvatar.dispose();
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
    siteId: 'parcel_godown',
    roomRoot,
    playerAvatarMesh,
    detectiveAvatar,
    detectiveAnimator,
    interactableObjects,
    spawnPoint: GODOWN_SPAWN,
    update,
    dispose,
    isPratapConfessed: () => pratapConfessed,
    isShutterTimerDefused: () => shutterTimerDefused,
    getSwayingBulbAngleRad: () => bulbSwingAngleRad,
  };
}
