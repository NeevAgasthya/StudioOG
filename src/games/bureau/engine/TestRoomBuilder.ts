import * as THREE from 'three';
import type { DetectiveWardrobeConfig } from '../../../shared/protocol.ts';
import { AvatarAnimator } from '../characters/AvatarAnimator.ts';
import {
  DetectiveAvatar,
  loadDetectiveWardrobeFromStorage,
} from '../characters/DetectiveAvatar.ts';
import type { BureauParticleSystem } from '../fx/ParticleSystem.ts';
import type { BureauPhysicsWorld } from '../physics/PhysicsWorld.ts';
import type { BureauEngine } from './BureauEngine.ts';
import {
  type BureauInteractionSystem,
  markAsBureauInteractable,
} from './InteractionSystem.ts';
import { applyBakedVertexAO } from './ProceduralMaterials.ts';

export interface BureauTestRoomHandles {
  readonly roomRoot: THREE.Group;
  readonly playerAvatarMesh: THREE.Group;
  readonly detectiveAvatar: DetectiveAvatar;
  readonly detectiveAnimator: AvatarAnimator;
  readonly interactableObjects: readonly THREE.Object3D[];
  readonly stairBasePoint: readonly [number, number, number];
  readonly stairTopPoint: readonly [number, number, number];
  readonly doorframeEntryPoint: readonly [number, number, number];
  readonly doorframeThroughPoint: readonly [number, number, number];
}

export interface BureauTestRoomCallbacks {
  readonly wardrobeConfig?: DetectiveWardrobeConfig;
  readonly onInspectItem?: (title: string, detail: string) => void;
}

/**
 * Builds the Phase 1 Architectural Test Suite for **Bureau 13: Case 01 — The Exposure**:
 * - Main Bureau 13 Office (`10m × 10m × 3.6m`) with worn teak floorboards, wet asphalt puddle inset,
 *   damp colonial plaster walls, weathered green railway tile wainscot, and overhead ceiling vent.
 * - 6-step Mezzanine Staircase (`0.20m` step riser <= `0.35m` autostep, `0.38m` tread depth) +
 *   raised inspection platform (`+1.20m` elevation) and 22° sloped ramp for stair/slope verification.
 * - Partition wall with a **narrow doorframe** (`1.16m` clear opening, smooth collider jambs)
 *   leading into the Darkroom / Evidence Alcove (`#9B1C1C` safelight accent).
 * - Forensic Desk with Bakelite Telephone (`[E] Answer Line 2`), Manila Case 01 Dossier
 *   (`[E] Inspect Case 01 Dossier`), Ashtray emitting `SMOKE_WISP`, Evidence Corkboard
 *   (`[E] Inspect Forensic Board`), and Wall Breaker Switch (`[E] Test Fluorescent Breaker`
 *   triggering `ELECTRIC_SPARK` bursts).
 * - Monsoon courtyard window where `MONSOON_RAIN`, `PUDDLE_RIPPLE`, and `GROUND_MIST` are visible.
 * - Sculpted low-poly Investigator silhouette mesh (`playerAvatarMesh`) for Third-Person (`V`) mode.
 *
 * Strictly `<= 55` draw calls and `1` active shadow-casting light.
 */
export function buildBureauTestRoom(
  engine: BureauEngine,
  physics: BureauPhysicsWorld,
  interaction: BureauInteractionSystem,
  particles: BureauParticleSystem,
  callbacks?: BureauTestRoomCallbacks
): BureauTestRoomHandles {
  const roomRoot = new THREE.Group();
  roomRoot.name = 'BureauPhase1ArchitecturalSuite';

  const mats = engine.materialFactory;
  const plasterMat = mats.getMaterial('damp_colonial_plaster');
  const teakMat = mats.getMaterial('worn_teak_floorboards');
  const tileMat = mats.getMaterial('weathered_railway_tiles');
  const puddleMat = mats.getMaterial('wet_asphalt_puddles');
  const corkMat = mats.getMaterial('corkboard_grain');
  const ironMat = mats.getMaterial('brushed_oxidized_iron');
  const manilaMat = mats.getMaterial('manila_paper');
  const brassMat = mats.getMaterial('tungsten_brass');

  const addArchBox = (
    name: string,
    size: readonly [number, number, number],
    center: readonly [number, number, number],
    material: THREE.Material,
    options?: {
      readonly collide?: boolean;
      readonly rotationEulerRad?: readonly [number, number, number];
      readonly castShadow?: boolean;
      readonly receiveShadow?: boolean;
    }
  ): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(size[0], size[1], size[2], 2, 2, 2);
    applyBakedVertexAO(geo, {
      floorY: -size[1] * 0.5,
      ceilingY: size[1] * 0.5,
      roomHalfWidth: size[0] * 0.5,
      roomHalfDepth: size[2] * 0.5,
      minCreaseFactor: 0.58,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.position.set(center[0], center[1], center[2]);
    if (options?.rotationEulerRad) {
      mesh.rotation.set(
        options.rotationEulerRad[0],
        options.rotationEulerRad[1],
        options.rotationEulerRad[2]
      );
    }
    mesh.castShadow = options?.castShadow ?? true;
    mesh.receiveShadow = options?.receiveShadow ?? true;
    roomRoot.add(mesh);

    if (options?.collide !== false) {
      physics.addStaticBox({
        center,
        halfExtents: [size[0] * 0.5, size[1] * 0.5, size[2] * 0.5],
        rotationEulerRad: options?.rotationEulerRad,
      });
    }
    return mesh;
  };

  // 1. Main Floor (Worn Teak Floorboards) + Wet Monsoon Puddle Inset
  addArchBox('MainFloorTeak', [10.4, 0.4, 10.4], [0, -0.2, 0], teakMat, {
    castShadow: false,
    receiveShadow: true,
  });
  addArchBox(
    'MonsoonPuddleInset',
    [4.4, 0.02, 3.2],
    [0, 0.005, -2.2],
    puddleMat,
    {
      collide: false,
      castShadow: false,
      receiveShadow: true,
    }
  );

  // 2. Ceiling Slab + Overhead Ventilation Grille (emitting VENT_DUST)
  addArchBox('CeilingPlaster', [10.4, 0.3, 10.4], [0, 3.75, 0], plasterMat, {
    castShadow: false,
    receiveShadow: false,
  });
  addArchBox('CeilingVentGrille', [0.85, 0.06, 0.85], [0, 3.57, -1.8], ironMat, {
    collide: false,
    castShadow: false,
  });

  // 3. Perimeter Colonial Plaster Walls (10m x 10m footprint)
  addArchBox('SouthWall', [10.4, 3.6, 0.4], [0, 1.8, 5.0], plasterMat);
  addArchBox('WestWall', [0.4, 3.6, 10.4], [-5.0, 1.8, 0], plasterMat);
  addArchBox('EastWall', [0.4, 3.6, 10.4], [5.0, 1.8, 0], plasterMat);
  // North wall with open monsoon courtyard window frame
  addArchBox('NorthWallLowerWainscot', [10.4, 1.1, 0.4], [0, 0.55, -4.8], tileMat);
  addArchBox('NorthWallUpperHeader', [10.4, 0.9, 0.4], [0, 3.15, -4.8], plasterMat);
  addArchBox('NorthWindowMullionLeft', [2.6, 1.6, 0.4], [-3.7, 1.9, -4.8], ironMat);
  addArchBox('NorthWindowMullionRight', [2.6, 1.6, 0.4], [3.7, 1.9, -4.8], ironMat);
  // Exterior wet railway courtyard ground outside the north window (where MONSOON_RAIN falls)
  addArchBox(
    'ExteriorCourtyardAsphalt',
    [11.0, 0.2, 3.2],
    [0, -0.1, -6.2],
    puddleMat,
    {
      collide: false,
      castShadow: false,
      receiveShadow: true,
    }
  );

  // 4. Interior Partition Wall with Narrow Doorframe (1.16m clear width at X = -1.6m, Z = -1.4m)
  // Left segment: X from -4.8 to -2.18 (width 2.62, center X = -3.49)
  addArchBox(
    'PartitionDoorWallLeft',
    [2.62, 3.6, 0.28],
    [-3.49, 1.8, -1.4],
    tileMat
  );
  // Right segment: X from -1.02 to +1.50 (width 2.52, center X = +0.24)
  addArchBox(
    'PartitionDoorWallRight',
    [2.52, 3.6, 0.28],
    [0.24, 1.8, -1.4],
    tileMat
  );
  // Lintel above narrow doorway (clear height 2.35m)
  addArchBox(
    'PartitionDoorLintel',
    [1.16, 1.25, 0.28],
    [-1.6, 2.975, -1.4],
    plasterMat
  );

  // 5. 6-Step Mezzanine Staircase along East side (X = 3.2m, climbing from Z = 2.65m to Z = 0.25m)
  // Step 1 is a 0.18m vertical riser (<= 0.35m autostepMaxHeight) with a wide flat landing so Rapier autostep lifts the 0.30m-radius capsule onto the base step, followed by a synchronized 28.8° stair-ramp collider (<= 45° maxSlopeClimbAngle) up to the +1.20m Mezzanine Landing.
  const stepCount = 6;
  const stepRiserM = 0.2;
  const stepTreadM = 0.38;
  const stairCenterX = 3.2;
  const firstStepZ = 2.4;

  for (let i = 0; i < stepCount; i++) {
    const topY = (i + 1) * stepRiserM;
    const stepZ = firstStepZ - i * stepTreadM;
    addArchBox(
      `MezzanineStairStep_${i + 1}`,
      [1.7, topY, stepTreadM],
      [stairCenterX, topY * 0.5, stepZ],
      ironMat,
      { collide: false }
    );
  }

  // Synchronized Rapier physics colliders for the staircase:
  // (a) Autostep threshold block (height 0.18m <= 0.35m autostep, front edge at Z = 2.67m < spawn 2.85m)
  physics.addStaticBox({
    center: [stairCenterX, 0.09, 2.25],
    halfExtents: [0.85, 0.09, 0.42],
  });
  // (b) Smooth 28.8° stair-slope collider connecting the 0.18m autostep landing to the +1.20m Mezzanine
  physics.addStaticBox({
    center: [stairCenterX, 0.68, 1.22],
    halfExtents: [0.85, 0.08, 1.15],
    rotationEulerRad: [0.47, 0, 0],
  });

  // Raised Mezzanine Landing at top of stairs (elevation +1.20m, Z from +0.28m to -2.4m)
  addArchBox(
    'MezzanineLandingPlatform',
    [2.4, 1.2, 2.5],
    [3.4, 0.6, -0.95],
    teakMat
  );
  // Sloped access ramp descending West from Mezzanine Landing (slope ~22° <= 45° maxSlopeClimbAngle)
  addArchBox(
    'MezzanineSlopedRamp',
    [1.4, 0.16, 2.8],
    [1.75, 0.56, 1.2],
    ironMat,
    {
      rotationEulerRad: [0.38, 0, 0],
    }
  );

  // 6. Forensic Desk & Interactive Instruments (interactables registered with BureauInteractionSystem)
  const interactableObjects: THREE.Object3D[] = [];

  // Desk body (X = -1.45, Z = 1.25)
  addArchBox(
    'ForensicOfficerDesk',
    [1.75, 0.78, 0.92],
    [-1.45, 0.39, 1.25],
    teakMat
  );

  // Interactable 1: Bakelite Rotary Telephone ("Line 2")
  const phoneMesh = addArchBox(
    'BakeliteTelephoneLine2',
    [0.26, 0.16, 0.22],
    [-1.92, 0.86, 1.38],
    ironMat,
    { collide: false }
  );
  markAsBureauInteractable(phoneMesh, {
    id: 'bakelite_phone_line_2',
    promptLabel: '[E] Answer Line 2',
    subtitle: 'Central Telegraph Switchboard · Victoria Terminus',
    category: 'telephone',
    onInteract: () => {
      callbacks?.onInspectItem?.(
        'Line 2 — Victoria Terminus Dispatch',
        'Static crackles over the monsoon line: "Inspector, the 23:14 Deccan Mail arrived at Platform 4 with Compartment B locked from the inside. Come to the darkroom."'
      );
    },
  });
  interaction.registerTarget(phoneMesh);
  interactableObjects.push(phoneMesh);

  // Interactable 2: Manila Case 01 Dossier Folder
  const dossierMesh = addArchBox(
    'Case01ManilaDossier',
    [0.36, 0.03, 0.28],
    [-1.38, 0.795, 1.42],
    manilaMat,
    { collide: false }
  );
  markAsBureauInteractable(dossierMesh, {
    id: 'case_01_dossier',
    promptLabel: '[E] Inspect Case 01 Dossier',
    subtitle: 'Bureau 13 · Case 01: The Exposure',
    category: 'evidence',
    onInteract: () => {
      callbacks?.onInspectItem?.(
        'Case 01 — The Exposure (Preliminary File)',
        'Subject: Ardeshir Mehta, Architectural Photographer. Found with an unexposed silver-gelatin glass plate and potassium ferrocyanide residue on his cuffs.'
      );
    },
  });
  interaction.registerTarget(dossierMesh);
  interactableObjects.push(dossierMesh);

  // Brass Ashtray on Desk (anchor for SMOKE_WISP particles)
  addArchBox(
    'BrassDeskAshtray',
    [0.14, 0.04, 0.14],
    [-0.88, 0.8, 1.12],
    brassMat,
    { collide: false }
  );

  // Interactable 3: Evidence Corkboard mounted on West Wall
  const corkboardMesh = addArchBox(
    'ForensicCorkboard',
    [0.12, 1.25, 1.85],
    [-4.74, 1.65, 1.25],
    corkMat,
    { collide: false }
  );
  markAsBureauInteractable(corkboardMesh, {
    id: 'forensic_evidence_board',
    promptLabel: '[E] Inspect Evidence Board',
    subtitle: 'Cross-Reference Suspects, Timelines & Silver Plates',
    category: 'evidence',
    onInteract: () => {
      callbacks?.onInspectItem?.(
        'Bureau 13 Evidence Corkboard',
        'Pinned exhibits: (1) Platform 4 Chrono-Ticket 23:14, (2) Darkroom Safelight Log, (3) Deccan Tea Stall Receipt.'
      );
    },
  });
  interaction.registerTarget(corkboardMesh);
  interactableObjects.push(corkboardMesh);

  // Interactable 4: Wall Fluorescent Breaker Switch (triggers pooled ELECTRIC_SPARK burst)
  const breakerLocation: [number, number, number] = [-0.45, 1.48, -1.24];
  const breakerMesh = addArchBox(
    'FluorescentBreakerSwitch',
    [0.22, 0.34, 0.1],
    breakerLocation,
    brassMat,
    { collide: false }
  );
  markAsBureauInteractable(breakerMesh, {
    id: 'fluorescent_breaker_switch',
    promptLabel: '[E] Test Fluorescent Ballast',
    subtitle: '240V Partition Conduit · Triggers Arc Spark',
    category: 'switch',
    onInteract: () => {
      particles.triggerElectricSparkBurst(
        [breakerLocation[0], breakerLocation[1], breakerLocation[2] + 0.08],
        20
      );
      callbacks?.onInspectItem?.(
        '240V Fluorescent Ballast Conduit',
        'A warm-white arc spark snaps across the oxidized iron contacts. The darkroom circuit is drawing heavy current.'
      );
    },
  });
  interaction.registerTarget(breakerMesh);
  interactableObjects.push(breakerMesh);

  // 7. Configure Particle Emitter Anchors for this room
  particles.setAnchors({
    smokeOrigin: [-0.88, 0.84, 1.12],
    ventOrigin: [0.0, 3.52, -1.8],
    rainZoneCenter: [0.0, 2.2, -5.6],
  });

  // 8. Phase 2 Articulated Stylized Detective Rig & Procedural Animator (for Third-Person `V` toggle)
  const initialWardrobe =
    callbacks?.wardrobeConfig ?? loadDetectiveWardrobeFromStorage();
  const detectiveAvatar = new DetectiveAvatar(initialWardrobe);
  const detectiveAnimator = new AvatarAnimator(detectiveAvatar.joints);

  const playerAvatarMesh = detectiveAvatar.root;
  playerAvatarMesh.visible = false;
  playerAvatarMesh.userData.usesArticulatedAnimator = true;

  roomRoot.add(playerAvatarMesh);
  engine.scene.add(roomRoot);

  return {
    roomRoot,
    playerAvatarMesh,
    detectiveAvatar,
    detectiveAnimator,
    interactableObjects,
    stairBasePoint: [3.2, 0.9, 3.15],
    stairTopPoint: [3.2, 2.1, 0.0],
    doorframeEntryPoint: [-1.6, 0.9, -0.25],
    doorframeThroughPoint: [-1.6, 0.9, -2.55],
  };
}
