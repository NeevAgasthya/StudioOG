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
import {
  type BureauFieldSiteCallbacks,
  type BureauFieldSiteHandles,
  type BureauFieldSiteUpdateContext,
  createSiteExhibitTexture,
  mergeSiteParts,
  prepareSiteMergedPart,
} from './SiteCommon.ts';

export interface MortuarySceneHandles extends BureauFieldSiteHandles {
  readonly isFluorescentBlackoutActive: () => boolean;
  readonly isRegisterUnlocked: () => boolean;
  readonly isLocker07Open: () => boolean;
  readonly getBlackoutTriggerCount: () => number;
}

const MORTUARY_SPAWN: readonly [number, number, number] = [0.0, 0.9, 6.2];

/**
 * Site 2 — Gandhi Hospital Old Mortuary Annex (`MortuaryScene.ts`).
 * - 16m × 4.5m cold pale-green tiled corridor (#9FB3A8 with damp grout AO),
 *   12 brushed-steel body lockers (#01–#12) along the east wall, stainless
 *   examination gurney, flickering fluorescent ceiling tube that dies into
 *   pitch blackness for 4 seconds every 30 seconds (emitting ELECTRIC_SPARK bursts),
 *   and animated nervous night clerk Narsing behind a wire-mesh booth.
 * - Puzzles: Pay ₹500 to unlock the Mortuary Register (3 recent "11:42" deaths:
 *   Venkat, Dr. Rekha, Suresh) & physically slide open Locker #07 revealing
 *   a Size 7 Rubber Chappal contradicting Keshav's Size 10 railway ID.
 */
export function buildMortuaryScene(
  engine: BureauEngine,
  physics: BureauPhysicsWorld,
  interaction: BureauInteractionSystem,
  particles: BureauParticleSystem,
  callbacks?: BureauFieldSiteCallbacks
): MortuarySceneHandles {
  const roomRoot = new THREE.Group();
  roomRoot.name = 'Site2_GandhiHospitalMortuaryAnnex';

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
  const greenTileMat = trackMat(mats.getMaterial('weathered_railway_tiles').clone());
  greenTileMat.color.set('#9FB3A8');
  const steelMat = trackMat(mats.getMaterial('brushed_oxidized_iron').clone());
  steelMat.color.set('#7C8986');
  steelMat.roughness = 0.34;
  steelMat.metalness = 0.78;
  const darkIronMat = mats.getMaterial('brushed_oxidized_iron');
  const lockerTex = trackTex(createSiteExhibitTexture('mortuary_locker_labels'));
  const lockerFrontMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: lockerTex,
      roughness: 0.36,
      metalness: 0.7,
    })
  );

  // =========================================================================
  // 1. 16m × 4.5m COLD PALE-GREEN TILED CORRIDOR (#9FB3A8) WITH GROUT AO & WAINSCOT
  // =========================================================================
  const aoBounds = {
    floorY: 0,
    ceilingY: 3.3,
    roomHalfWidth: 2.25,
    roomHalfDepth: 8.0,
    minCreaseFactor: 0.44,
  };
  const corridorParts: THREE.BufferGeometry[] = [
    // Subdivided Tiled Floor & Ceiling for rich corner/baseboard vertex AO
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(4.5, 16.0, 6, 14),
      {
        pos: [0, 0, 0],
        rot: [-Math.PI * 0.5, 0, 0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(4.5, 16.0, 6, 14),
      {
        pos: [0, 3.3, 0],
        rot: [Math.PI * 0.5, 0, 0],
      },
      aoBounds
    ),
    // West, East, North, South tiled walls
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(16.0, 3.3, 14, 4),
      {
        pos: [-2.25, 1.65, 0],
        rot: [0, Math.PI * 0.5, 0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(16.0, 3.3, 14, 4),
      {
        pos: [2.25, 1.65, 0],
        rot: [0, -Math.PI * 0.5, 0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(4.5, 3.3, 6, 4),
      {
        pos: [0, 1.65, -8.0],
      },
      aoBounds
    ),
    prepareSiteMergedPart(
      new THREE.PlaneGeometry(4.5, 3.3, 6, 4),
      {
        pos: [0, 1.65, 8.0],
        rot: [0, Math.PI, 0],
      },
      aoBounds
    ),
    // Raised tile wainscot chair-rails & baseboards along West and East corridor walls
    prepareSiteMergedPart(new THREE.BoxGeometry(0.05, 0.09, 16.0), {
      pos: [-2.22, 1.22, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.05, 0.14, 16.0), {
      pos: [-2.22, 0.07, 0],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.05, 0.14, 16.0), {
      pos: [2.22, 0.07, 0],
    }),
  ];
  roomRoot.add(
    mergeSiteParts('MortuaryPaleGreenTiledCorridor', corridorParts, greenTileMat, {
      castShadow: false,
      receiveShadow: true,
    })
  );

  // =========================================================================
  // 2. 12 GROUNDED BRUSHED-STEEL LOCKERS (#01–#12), DETAILED GURNEY, PIPEWORK & BOOTH
  // =========================================================================
  const steelParts: THREE.BufferGeometry[] = [
    // Grounded concrete/steel plinth base + crown header for 12-locker cold-storage bank
    prepareSiteMergedPart(new THREE.BoxGeometry(0.84, 0.14, 7.36), {
      pos: [1.84, 0.07, 0.4],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.76, 2.1, 7.2), {
      pos: [1.85, 1.08, 0.4],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.82, 0.12, 7.32), {
      pos: [1.84, 2.16, 0.4],
    }),
    // Stainless Examination Gurney (center-west, x = -0.55, z = 0.6) with tray rim, headrest, lower shelf & casters
    prepareSiteMergedPart(new THREE.BoxGeometry(0.86, 0.07, 2.05), {
      pos: [-0.55, 0.88, 0.6],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.78, 0.05, 1.88), {
      pos: [-0.55, 0.42, 0.6],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.76, 0.08, 0.34), {
      pos: [-0.55, 0.95, -0.18],
      rot: [0.18, 0, 0],
    }),
    // Gurney tubular push bars & stainless kidney instrument tray on lower shelf
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.02, 0.02, 0.82, 8), {
      pos: [-0.55, 0.93, -0.46],
      rot: [0, 0, Math.PI * 0.5],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.02, 0.02, 0.82, 8), {
      pos: [-0.55, 0.93, 1.66],
      rot: [0, 0, Math.PI * 0.5],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.26, 0.04, 0.18), {
      pos: [-0.48, 0.46, 0.45],
      rot: [0, 0.24, 0],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.03, 0.03, 0.84, 8), {
      pos: [-0.9, 0.44, -0.3],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.03, 0.03, 0.84, 8), {
      pos: [-0.2, 0.44, -0.3],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.03, 0.03, 0.84, 8), {
      pos: [-0.9, 0.44, 1.5],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.03, 0.03, 0.84, 8), {
      pos: [-0.2, 0.44, 1.5],
    }),
    // Overhead cold-storage coolant pipe runs along the ceiling (y = 3.06m)
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.045, 0.045, 15.6, 8), {
      pos: [1.52, 3.08, 0],
      rot: [Math.PI * 0.5, 0, 0],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.032, 0.032, 15.6, 8), {
      pos: [1.34, 3.12, 0],
      rot: [Math.PI * 0.5, 0, 0],
    }),
    // Vertical coolant drop pipe into the 12-locker refrigeration manifold
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.04, 0.04, 0.96, 8), {
      pos: [1.58, 2.62, -3.1],
    }),
    // Clerk booth counter desk (z = -5.6) + stainless teacup & archival ledger stack
    prepareSiteMergedPart(new THREE.BoxGeometry(3.6, 1.02, 0.65), {
      pos: [0, 0.51, -5.6],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.042, 0.036, 0.095, 8), {
      pos: [-0.62, 1.06, -5.48],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.34, 0.11, 0.26), {
      pos: [-1.18, 1.07, -5.54],
      rot: [0, 0.16, 0],
    }),
  ];
  // 12 Individual 3D Locker Pull Handles, Latch Escutcheons & Vent Louvres across the 6×2 Locker Bank
  for (let col = 0; col < 6; col++) {
    for (let row = 0; row < 2; row++) {
      const lz = -2.6 + col * 1.2;
      const ly = row === 0 ? 1.58 : 0.62;
      steelParts.push(
        // Protruding D-handle pull & latch plate on each locker door
        prepareSiteMergedPart(new THREE.BoxGeometry(0.045, 0.14, 0.03), {
          pos: [1.43, ly, lz + 0.36],
        }),
        prepareSiteMergedPart(new THREE.BoxGeometry(0.02, 0.2, 0.07), {
          pos: [1.45, ly, lz + 0.36],
        }),
        // Upper ventilation louvre strip
        prepareSiteMergedPart(new THREE.BoxGeometry(0.02, 0.08, 0.42), {
          pos: [1.45, ly + 0.26, lz],
        })
      );
    }
  }
  roomRoot.add(
    mergeSiteParts('MortuarySteelLockersAndGurney', steelParts, steelMat, {
      castShadow: true,
      receiveShadow: true,
    })
  );

  // Labeled 12-Locker Faceplate (#01-#12)
  const lockerFace = new THREE.Mesh(
    new THREE.PlaneGeometry(7.15, 2.06),
    lockerFrontMat
  );
  lockerFace.name = 'MortuaryLockerFaceplate1To12';
  lockerFace.position.set(1.46, 1.08, 0.4);
  lockerFace.rotation.y = -Math.PI * 0.5;
  roomRoot.add(lockerFace);

  // Authentic Gandhi Hospital Mortuary Ward C Enamel Wall Plaque on West Wall (x = -2.21, y = 1.78, z = 2.6)
  const wardSignTex = trackTex(createSiteExhibitTexture('mortuary_ward_signage'));
  const wardSignMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: wardSignTex,
      roughness: 0.42,
      metalness: 0.25,
    })
  );
  const wardSignMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.72, 0.92),
    wardSignMat
  );
  wardSignMesh.name = 'GandhiHospitalMortuaryWardSignage';
  wardSignMesh.position.set(-2.22, 1.78, 2.6);
  roomRoot.add(wardSignMesh);

  // Physically pull-out Locker #07 Drawer Tray + Intake Bag + Size 7 Rubber Chappal!
  const locker07Drawer = new THREE.Group();
  locker07Drawer.name = 'MortuaryLocker07SlidingTray';
  locker07Drawer.position.set(1.48, 0.55, -2.55);

  const locker07SteelMesh = mergeSiteParts(
    'MortuaryLocker07SteelTrayAndDoor',
    [
      prepareSiteMergedPart(new THREE.BoxGeometry(1.2, 0.06, 0.92), {
        pos: [0.55, 0, 0],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(0.06, 0.88, 0.96), {
        pos: [-0.02, 0.25, 0],
      }),
    ],
    steelMat
  );

  // Unclaimed Intake Bag & sole unburned item: Size 7 Rubber Chappal!
  const chappalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#9B1C1C', roughness: 0.82 })
  );
  const chappalMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.035, 0.11),
    chappalMat
  );
  chappalMesh.name = 'Size7RubberChappalEvidence';
  chappalMesh.position.set(0.45, 0.06, 0.06);

  locker07Drawer.add(locker07SteelMesh, chappalMesh);
  roomRoot.add(locker07Drawer);

  // Wire-mesh night clerk booth divider, floor drainage grates, ceiling pipe brackets & fluorescent fixture
  const boothWireParts: THREE.BufferGeometry[] = [
    prepareSiteMergedPart(new THREE.BoxGeometry(3.6, 0.08, 0.08), {
      pos: [0, 2.35, -5.6],
    }),
    // Horizontal cross-bars on Narsing's security grille + pass-through transaction window frame
    prepareSiteMergedPart(new THREE.BoxGeometry(3.6, 0.035, 0.035), {
      pos: [0, 1.48, -5.6],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(3.6, 0.035, 0.035), {
      pos: [0, 1.92, -5.6],
    }),
    // Recessed cast-iron floor drainage grates in the mortuary wash corridor
    prepareSiteMergedPart(new THREE.BoxGeometry(0.44, 0.015, 0.44), {
      pos: [-0.25, 0.008, -2.1],
    }),
    prepareSiteMergedPart(new THREE.BoxGeometry(0.44, 0.015, 0.44), {
      pos: [-0.25, 0.008, 3.4],
    }),
    // Wall key-rack board & electrical conduit junction box inside Narsing's booth
    prepareSiteMergedPart(new THREE.BoxGeometry(0.68, 0.48, 0.05), {
      pos: [-1.15, 1.72, -7.92],
    }),
    // Gooseneck desk lamp arm & hood over Narsing's register counter
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.08, 0.09, 0.04, 8), {
      pos: [0.05, 1.04, -5.75],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.015, 0.015, 0.46, 6), {
      pos: [0.05, 1.26, -5.75],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.06, 0.12, 0.1, 8), {
      pos: [0.05, 1.48, -5.66],
      rot: [0.35, 0, 0],
    }),
  ];
  for (let bx = -1.6; bx <= 1.6; bx += 0.4) {
    boothWireParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(0.025, 1.32, 0.025), {
        pos: [bx, 1.68, -5.6],
      })
    );
  }
  // Ceiling pipe support brackets along the 16m corridor
  for (let pz = -6.0; pz <= 6.0; pz += 3.0) {
    boothWireParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(0.32, 0.24, 0.04), {
        pos: [1.43, 3.18, pz],
      })
    );
  }
  // Fluorescent tube housing & electrical conduit on ceiling
  boothWireParts.push(
    prepareSiteMergedPart(new THREE.BoxGeometry(0.22, 0.08, 1.8), {
      pos: [0, 3.24, 0.2],
    }),
    prepareSiteMergedPart(new THREE.CylinderGeometry(0.016, 0.016, 15.6, 6), {
      pos: [0, 3.27, 0],
      rot: [Math.PI * 0.5, 0, 0],
    })
  );
  roomRoot.add(
    mergeSiteParts('MortuaryBoothGrilleAndFixture', boothWireParts, darkIronMat)
  );

  // Emissive fluorescent glass tube
  const tubeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#D9ECE4',
      emissive: '#B6D9CC',
      emissiveIntensity: 1.8,
      roughness: 0.2,
    })
  );
  const tubeMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 1.65, 8),
    tubeMat
  );
  tubeMesh.rotation.x = Math.PI * 0.5;
  tubeMesh.position.set(0, 3.17, 0.2);
  roomRoot.add(tubeMesh);

  // =========================================================================
  // 3. ANIMATED NERVOUS NIGHT CLERK NARSING (Articulated Stylized Rig)
  // =========================================================================
  const narsingAvatar = new DetectiveAvatar({
    skinToneIdx: 1,
    hairstyle: 'short_fade',
    hairColorIdx: 0,
    outfit: 'deccan_field_jacket',
    outfitColor: 'olive',
    accessory: 'none',
    roleBadge: 'archivist',
  });
  narsingAvatar.root.name = 'NarsingNightClerkAvatar';
  narsingAvatar.root.position.set(0.0, 0.0, -6.55);
  narsingAvatar.root.rotation.y = 0; // Facing south (+Z) toward detectives
  const narsingAnimator = new AvatarAnimator(narsingAvatar.joints);
  roomRoot.add(narsingAvatar.root);

  // Mortuary Register ledger resting on Narsing's counter
  const registerBookMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.05, 0.34),
    trackMat(new THREE.MeshStandardMaterial({ color: '#D8C7A8', roughness: 0.85 }))
  );
  registerBookMesh.name = 'GandhiMortuaryRegisterLedger';
  registerBookMesh.position.set(0.45, 1.05, -5.5);
  roomRoot.add(registerBookMesh);

  // Exit Door back to Dispatch Map at South End (z = +7.9)
  const exitDoorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 2.2, 0.08),
    darkIronMat
  );
  exitDoorMesh.name = 'MortuaryExitDoor';
  exitDoorMesh.position.set(0, 1.1, 7.92);
  roomRoot.add(exitDoorMesh);

  // =========================================================================
  // 4. RAPIER3D WATERTIGHT COLLIDERS (16m × 4.5m Corridor)
  // =========================================================================
  physics.addStaticBox({ center: [0, -0.25, 0], halfExtents: [2.5, 0.25, 8.2] });
  physics.addStaticBox({ center: [-2.35, 1.65, 0], halfExtents: [0.15, 1.65, 8.2] });
  physics.addStaticBox({ center: [2.35, 1.65, 0], halfExtents: [0.15, 1.65, 8.2] });
  physics.addStaticBox({ center: [0, 1.65, -8.1], halfExtents: [2.5, 1.65, 0.15] });
  physics.addStaticBox({ center: [0, 1.65, 8.1], halfExtents: [2.5, 1.65, 0.15] });
  // East body lockers block, center gurney, and clerk counter
  physics.addStaticBox({ center: [1.85, 1.05, 0.4], halfExtents: [0.42, 1.05, 3.6] });
  physics.addStaticBox({ center: [-0.55, 0.46, 0.6], halfExtents: [0.45, 0.46, 1.05] });
  physics.addStaticBox({ center: [0, 1.1, -5.6], halfExtents: [1.85, 1.1, 0.36] });

  // =========================================================================
  // 5. LIGHTING (Strictly 1 Shadow-Casting Light: Flickering Fluorescent Tube)
  // =========================================================================
  engine.roomShadowLight.color.set('#CFE3DC');
  engine.roomShadowLight.intensity = 22;
  engine.roomShadowLight.distance = 18;
  engine.roomShadowLight.angle = 1.3;
  engine.roomShadowLight.penumbra = 0.55;
  engine.roomShadowLight.position.set(0, 3.12, 0.2);
  engine.roomShadowLight.target.position.set(0, 0, 0.2);
  engine.roomShadowLight.castShadow = true;

  const boothDeskLamp = new THREE.PointLight('#D4A359', 2.4, 5.5, 1.6);
  boothDeskLamp.position.set(0, 1.85, -6.1);
  boothDeskLamp.castShadow = false;
  roomRoot.add(boothDeskLamp);

  // =========================================================================
  // 6. PARTICLES & 3P DETECTIVE AVATAR
  // =========================================================================
  particles.setAnchors({
    rainZoneCenter: [0, -10, 0], // Indoors — no rain inside corridor
    rippleZoneCenter: [0, -10, 0],
    smokeOrigin: [0, 0.12, 0.4],
    secondarySmokeOrigin: null,
    ventOrigin: [0, 3.15, 0.2],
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
  // 7. PUZZLES & 30s / 4s FLUORESCENT BLACKOUT LOOP
  // =========================================================================
  let registerUnlocked = false;
  let locker07Open = false;
  let locker07SlideM = 0;
  let elapsedSec = 0;
  let blackoutActive = false;
  let blackoutTriggerCount = 0;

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
    registerBookMesh,
    'mortuary_register_narsing',
    '[E] Mortuary Register — Bribe Narsing (₹500) & Read',
    'Unlock 3 Recent "11:42" Deaths',
    () => {
      if (!registerUnlocked) {
        const rupees = callbacks?.availableRupees ? callbacks.availableRupees() : 500;
        if (rupees < 500) {
          callbacks?.onInspectItem?.(
            'Narsing Demands ₹500',
            'Night clerk Narsing nervously eyes the flickering tube: "Inspector Pratap will skin me alive if I open the register for free. Bring ₹500 from your Bureau 13 advance on Red Line 2."'
          );
          return;
        }
        callbacks?.onSpendRupees?.(500);
        registerUnlocked = true;
        callbacks?.onDiscovery?.({
          id: 'site2_mortuary_register_3deaths',
          title: 'Mortuary Register · 3 Deaths',
          subtitle: 'Venkat, Dr. Rekha, Suresh — All 11:42',
          category: 'registry',
          backNote:
            'Paid ₹500 to night clerk Narsing. Register reveals three witnesses linked to the 1997 Yard 4 derailment—Venkat, Dr. Rekha, and Suresh—all logged dead at exactly 11:42.',
        });
      }

      callbacks?.onInspectItem?.(
        'Gandhi Hospital Mortuary Register (Unlocked)',
        'Three recent deaths stamped with identical 11:42 times of death: (1) Venkat (Signal Clerk), (2) Dr. Rekha (Autopsy Witness), (3) Suresh (Yard Foreman). Narsing whispers: "Check Locker #07 before the light dies again."'
      );
    }
  );

  register(
    locker07Drawer,
    'mortuary_locker_07',
    '[E] Body Locker #07 — Pull Open Steel Tray',
    'Unclaimed 1997 Intake Bag · Size 7 Rubber Chappal',
    () => {
      locker07Open = !locker07Open;
      if (locker07Open) {
        callbacks?.onDiscovery?.({
          id: 'site2_locker07_size7_chappal',
          title: 'Locker #07 · Size 7 Chappal',
          subtitle: 'Contradicts Keshav\'s Size 10 ID',
          category: 'dossier',
          backNote:
            'Inside Locker #07\'s unclaimed 1997 intake bag sits the sole unburned personal item: a worn Size 7 Rubber Chappal — directly contradicting Keshav Rao\'s 6\'1", Size 10 Railway ID!',
        });
        callbacks?.onInspectItem?.(
          'Body Locker #07 — Unclaimed Intake Bag',
          'The cold steel tray slides out with a shriek. Inside the soot-stained plastic intake bag sits the only unburned item: a worn Size 7 Rubber Chappal — far too small for Keshav Rao (6\'1", Size 10 Boot)!'
        );
      }
    }
  );

  register(
    exitDoorMesh,
    'site_return_dispatch_map',
    '[E] Mortuary Exit Door — Open Dispatch Map',
    'Return to Bureau 13 HQ or Travel',
    () => {
      callbacks?.onReturnToDispatch?.();
    }
  );

  engine.scene.add(roomRoot);

  const update = (dtSec: number, ctx: BureauFieldSiteUpdateContext): void => {
    const step = Math.max(0, Math.min(0.1, dtSec));
    elapsedSec += step;

    // 30-second cycle: 26s lit -> 4s pitch-black fluorescent ballast blackout + ELECTRIC_SPARK burst!
    const cycleSec = elapsedSec % 30.0;
    const shouldBlackout = cycleSec >= 26.0;
    if (shouldBlackout && !blackoutActive) {
      blackoutActive = true;
      blackoutTriggerCount += 1;
      particles.triggerElectricSparkBurst([0, 3.16, 0.2], 22);
      callbacks?.onScareEvent?.(
        'CRACK! Fluorescent Tube Dies (4s Blackout)',
        'Sparks shower from the overhead ballast as the mortuary corridor plunges into pitch blackness. Rely on your 3D flashlight!'
      );
    } else if (!shouldBlackout && blackoutActive) {
      blackoutActive = false;
    }

    if (blackoutActive) {
      engine.roomShadowLight.intensity = 0;
      tubeMat.emissiveIntensity = 0.02;
    } else {
      const preFlicker =
        !ctx.reducedMotion && cycleSec > 25.1
          ? Math.sin(elapsedSec * 52.0) > 0
            ? 0.25
            : 1.0
          : 1.0;
      engine.roomShadowLight.intensity = 22 * preFlicker;
      tubeMat.emissiveIntensity = 1.8 * preFlicker;
    }

    // Smooth Locker #07 rail slide animation
    const targetSlide = locker07Open ? 1.15 : 0.0;
    locker07SlideM += (targetSlide - locker07SlideM) * (1 - Math.exp(-9 * step));
    locker07Drawer.position.x = 1.48 - locker07SlideM;

    // Nervous night clerk Narsing idle head glances, proximity eye-contact, blackout flinch & camera shutter reaction
    let targetNarsingYaw = Math.sin(elapsedSec * 1.4) * 0.42;
    let targetNarsingPitch = -0.05;
    const playerDx = ctx.playerPosition[0] - narsingAvatar.root.position.x;
    const playerDz = ctx.playerPosition[2] - narsingAvatar.root.position.z;
    const playerDist = Math.hypot(playerDx, playerDz);

    if (narsingPhotoReactTimer > 0) {
      narsingPhotoReactTimer = Math.max(0, narsingPhotoReactTimer - step);
      const dx = lastShutterPos[0] - narsingAvatar.root.position.x;
      const dz = lastShutterPos[2] - narsingAvatar.root.position.z;
      const desiredWorldYaw = Math.atan2(dx, dz);
      const relYaw = desiredWorldYaw - narsingAvatar.root.rotation.y;
      targetNarsingYaw = Math.max(-0.85, Math.min(0.85, relYaw));
      targetNarsingPitch = 0.08;
    } else if (playerDist < 3.6) {
      const desiredWorldYaw = Math.atan2(playerDx, playerDz);
      const relYaw = desiredWorldYaw - narsingAvatar.root.rotation.y;
      targetNarsingYaw = Math.max(-0.78, Math.min(0.78, relYaw));
      targetNarsingPitch = -0.03;
    }

    narsingAnimator.update({
      dtSec: step,
      horizontalSpeedMps: 0,
      crouching: narsingPhotoReactTimer > 1.8 || blackoutActive,
      sprinting: false,
      lookYawOffsetRad: targetNarsingYaw,
      lookPitchRad: targetNarsingPitch,
      aimingTool: false,
      gesturePose:
        narsingPhotoReactTimer > 0
          ? 'camera_recoil'
          : blackoutActive
            ? 'phone_alert'
            : playerDist < 3.0
              ? 'conversing'
              : 'checking_archive',
      voiceVolume01:
        playerDist < 2.8 && !blackoutActive
          ? 0.25 + 0.2 * Math.sin(elapsedSec * 9.0)
          : 0,
      reducedMotion: ctx.reducedMotion,
    });
  };

  let narsingPhotoReactTimer = 0;
  const lastShutterPos: [number, number, number] = [0, 1.5, 4.5];
  const handleCameraShutter = (ev: Event) => {
    const detail = (ev as CustomEvent<{
      readonly position?: readonly [number, number, number];
      readonly locationId?: string;
    }>).detail;
    if (!detail || (detail.locationId && detail.locationId !== 'mortuary_annex')) {
      return;
    }
    if (detail.position) {
      lastShutterPos[0] = detail.position[0];
      lastShutterPos[1] = detail.position[1];
      lastShutterPos[2] = detail.position[2];
    }
    narsingPhotoReactTimer = 2.6;
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('bureau:camera_shutter', handleCameraShutter);
  }

  const dispose = (): void => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('bureau:camera_shutter', handleCameraShutter);
    }
    detectiveAvatar.dispose();
    narsingAvatar.dispose();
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
    siteId: 'mortuary_annex',
    roomRoot,
    playerAvatarMesh,
    detectiveAvatar,
    detectiveAnimator,
    interactableObjects,
    spawnPoint: MORTUARY_SPAWN,
    update,
    dispose,
    isFluorescentBlackoutActive: () => blackoutActive,
    isRegisterUnlocked: () => registerUnlocked,
    isLocker07Open: () => locker07Open,
    getBlackoutTriggerCount: () => blackoutTriggerCount,
  };
}
