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
  // 1. 16m × 4.5m COLD PALE-GREEN TILED CORRIDOR (#9FB3A8)
  // =========================================================================
  const aoBounds = {
    floorY: 0,
    ceilingY: 3.3,
    roomHalfWidth: 2.25,
    roomHalfDepth: 8.0,
    minCreaseFactor: 0.5,
  };
  const corridorParts: THREE.BufferGeometry[] = [
    // Tiled Floor & Ceiling
    prepareSiteMergedPart(new THREE.PlaneGeometry(4.5, 16.0), {
      pos: [0, 0, 0],
      rot: [-Math.PI * 0.5, 0, 0],
    }, aoBounds),
    prepareSiteMergedPart(new THREE.PlaneGeometry(4.5, 16.0), {
      pos: [0, 3.3, 0],
      rot: [Math.PI * 0.5, 0, 0],
    }, aoBounds),
    // West, East, North, South tiled walls
    prepareSiteMergedPart(new THREE.PlaneGeometry(16.0, 3.3), {
      pos: [-2.25, 1.65, 0],
      rot: [0, Math.PI * 0.5, 0],
    }, aoBounds),
    prepareSiteMergedPart(new THREE.PlaneGeometry(16.0, 3.3), {
      pos: [2.25, 1.65, 0],
      rot: [0, -Math.PI * 0.5, 0],
    }, aoBounds),
    prepareSiteMergedPart(new THREE.PlaneGeometry(4.5, 3.3), {
      pos: [0, 1.65, -8.0],
    }, aoBounds),
    prepareSiteMergedPart(new THREE.PlaneGeometry(4.5, 3.3), {
      pos: [0, 1.65, 8.0],
      rot: [0, Math.PI, 0],
    }, aoBounds),
  ];
  roomRoot.add(
    mergeSiteParts('MortuaryPaleGreenTiledCorridor', corridorParts, greenTileMat, {
      castShadow: false,
      receiveShadow: true,
    })
  );

  // =========================================================================
  // 2. 12 BRUSHED-STEEL BODY LOCKERS (#01–#12), GURNEY, FLUORESCENT & BOOTH
  // =========================================================================
  const steelParts: THREE.BufferGeometry[] = [
    // Main 12-locker cold-storage steel housing along East Wall (x = 1.85, z ∈ [-3.2, +4.0])
    prepareSiteMergedPart(new THREE.BoxGeometry(0.76, 2.1, 7.2), {
      pos: [1.85, 1.05, 0.4],
    }),
    // Stainless Examination Gurney (center-west, x = -0.55, z = 0.6)
    prepareSiteMergedPart(new THREE.BoxGeometry(0.86, 0.08, 2.05), {
      pos: [-0.55, 0.88, 0.6],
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
    // Clerk booth counter desk (z = -5.6)
    prepareSiteMergedPart(new THREE.BoxGeometry(3.6, 1.02, 0.65), {
      pos: [0, 0.51, -5.6],
    }),
  ];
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
  lockerFace.position.set(1.46, 1.05, 0.4);
  lockerFace.rotation.y = -Math.PI * 0.5;
  roomRoot.add(lockerFace);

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

  // Wire-mesh night clerk booth divider & flickering fluorescent ceiling fixture
  const boothWireParts: THREE.BufferGeometry[] = [
    prepareSiteMergedPart(new THREE.BoxGeometry(3.6, 0.08, 0.08), {
      pos: [0, 2.35, -5.6],
    }),
  ];
  for (let bx = -1.6; bx <= 1.6; bx += 0.4) {
    boothWireParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(0.025, 1.32, 0.025), {
        pos: [bx, 1.68, -5.6],
      })
    );
  }
  // Fluorescent tube housing on ceiling
  boothWireParts.push(
    prepareSiteMergedPart(new THREE.BoxGeometry(0.22, 0.08, 1.8), {
      pos: [0, 3.24, 0.2],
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
    '[E] Bribe Narsing (₹500) & Read Mortuary Register',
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
    '[E] Pull Open Body Locker #07',
    'Unclaimed 1997 Intake Bag · Size 7 Rubber Chappal',
    () => {
      locker07Open = !locker07Open;
      if (locker07Open) {
        callbacks?.onDiscovery?.({
          id: 'site2_locker07_size7_chappal',
          title: 'Locker #07 · Size 7 Chappal',
          subtitle: 'Contradicts Keshav\'s Size 10 ID',
          category: 'evidence' as 'dossier',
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
    '[E] Exit Mortuary Annex (Dispatch Map)',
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

    // Nervous night clerk Narsing idle head glances
    narsingAnimator.update({
      dtSec: step,
      horizontalSpeedMps: 0,
      crouching: false,
      sprinting: false,
      lookYawOffsetRad: Math.sin(elapsedSec * 1.4) * 0.42,
      lookPitchRad: -0.05,
      aimingTool: false,
      reducedMotion: ctx.reducedMotion,
    });
  };

  const dispose = (): void => {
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
