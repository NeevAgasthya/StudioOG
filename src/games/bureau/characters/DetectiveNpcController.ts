import * as THREE from 'three';
import type {
  BureauPhase,
  DetectiveWardrobeConfig,
} from '../../../shared/protocol.ts';
import {
  type BureauInteractionSystem,
  markAsBureauInteractable,
} from '../engine/InteractionSystem.ts';
import { AvatarAnimator, type AvatarGesturePose } from './AvatarAnimator.ts';
import { DetectiveAvatar } from './DetectiveAvatar.ts';

export type DetectiveNpcStationId =
  | 'STUDYING_CORKBOARD'
  | 'REVIEWING_DESK_FILES'
  | 'WATCHING_RAIN_WINDOW'
  | 'CHECKING_ARCHIVE_SHELF';

export type DetectiveNpcStoryEvent =
  | 'line2_ringing'
  | 'roll09_discovered'
  | 'breaker_tripped';

interface StationWaypointDefinition {
  readonly id: DetectiveNpcStationId;
  readonly label: string;
  readonly position: readonly [number, number]; // [x, z] on Room 13 floor (y = 0)
  readonly facingYawRad: number;
  readonly dwellDurationSec: number;
  readonly gesturePose: AvatarGesturePose;
  /**
   * Optional intermediate [x, z] waypoint when walking from THIS station to the NEXT station
   * so the NPC routes cleanly around the desk, chair, and rug with zero furniture clipping.
   */
  readonly exitViaWaypoint?: readonly [number, number];
}

const ROOM13_NPC_STATIONS: readonly StationWaypointDefinition[] = [
  {
    id: 'CHECKING_ARCHIVE_SHELF',
    label: 'Examining Archivist CRT & Railway Logs',
    position: [2.45, 1.45],
    facingYawRad: 0.51, // Faces Southeast toward Archivist CRT Terminal [3.2, 2.8]
    dwellDurationSec: 8.5,
    gesturePose: 'checking_archive',
  },
  {
    id: 'STUDYING_CORKBOARD',
    label: 'Cross-Checking South Wall Investigation Board',
    position: [-1.05, 2.65],
    facingYawRad: 0.69, // Faces South-Southeast toward the Corkboard [0, 3.9]
    dwellDurationSec: 10.0,
    gesturePose: 'studying_board',
    exitViaWaypoint: [1.85, 0.45], // Routes cleanly east of the central rug and main desk
  },
  {
    id: 'REVIEWING_DESK_FILES',
    label: 'Reviewing Case 01 Intake Dossiers at Main Desk',
    position: [1.68, -1.28],
    facingYawRad: -1.88, // Faces West-Northwest toward the dossiers on Main Desk [0.44, -1.68]
    dwellDurationSec: 9.5,
    gesturePose: 'reading_dossier',
  },
  {
    id: 'WATCHING_RAIN_WINDOW',
    label: 'Observing Deccan Tea Stall Through Rain Window',
    position: [1.55, -2.85],
    facingYawRad: -2.93, // Faces North-Northwest toward Deccan Tea Stall [-0.8, -13.6]
    dwellDurationSec: 9.5,
    gesturePose: 'watching_window',
    exitViaWaypoint: [2.15, -0.45], // Routes down open east aisle back to Archive station
  },
];

export const SENIOR_DETECTIVE_VIKRAM_WARDROBE: DetectiveWardrobeConfig = {
  skinToneIdx: 1,
  hairstyle: 'swept_classic',
  hairColorIdx: 3, // Salt & Pepper Slate
  outfit: 'corduroy_blazer',
  outfitColor: 'charcoal',
  accessory: 'tortoiseshell_glasses',
  roleBadge: 'archivist',
  heldTool: 'magnifying_loupe',
};

export interface DetectiveNpcSnapshot {
  readonly currentStation: DetectiveNpcStationId;
  readonly targetStation: DetectiveNpcStationId;
  readonly isWalking: boolean;
  readonly isPlayerNearby: boolean;
  readonly distanceToPlayerM: number;
  readonly position: readonly [number, number, number];
  readonly facingYawRad: number;
  readonly activeGesturePose: AvatarGesturePose;
  readonly photoReactionTimerSec: number;
  readonly photoReactionCount: number;
  readonly storyReactionTimerSec: number;
  readonly lastStoryEvent: DetectiveNpcStoryEvent | null;
  readonly lastDialogueLine: string | null;
}

export interface DetectiveNpcCallbacks {
  readonly onDialogue?: (speaker: string, line: string) => void;
  readonly onInspectConsultation?: (title: string, detail: string) => void;
}

function wrapAngleRad(angle: number): number {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

function dampAngleRad(
  current: number,
  target: number,
  lambda: number,
  dt: number
): number {
  const diff = wrapAngleRad(target - current);
  return wrapAngleRad(current + diff * (1 - Math.exp(-lambda * dt)));
}

/**
 * Living Detective Room NPC Controller (`DetectiveNpcController.ts`).
 *
 * Controls **Senior Inspector Vikram Desai** inside Bureau 13 Headquarters (Room 13):
 * - Never stands frozen in one static spot: smoothly paths around Room 13 between 4
 *   meaningful forensic stations (`CHECKING_ARCHIVE_SHELF`, `STUDYING_CORKBOARD`,
 *   `REVIEWING_DESK_FILES`, `WATCHING_RAIN_WINDOW`) with zero furniture clipping.
 * - **Player Approach (`< 2.4m`)**: Smoothly pauses his current task, turns his torso,
 *   neck, and head to make eye contact with the player, gives an attentive nod, and
 *   presents a contextual `[E] Consult Senior Inspector Vikram` prompt.
 * - **Photographed (`bureau:camera_shutter` while in camera frustum)**: Immediately
 *   turns toward the camera lens, raises his left hand to shield his eyes (`camera_recoil`),
 *   narrows his eyelids, and speaks a contextual reaction line.
 * - **Story Beat Reactions**: Reacts dynamically when Red Line 2 rings, when Roll #09
 *   is discovered under the dusty box, or when the 04:05 AM power breaker trips.
 */
export class DetectiveNpcController {
  public readonly avatar: DetectiveAvatar;
  public readonly animator: AvatarAnimator;
  public readonly root: THREE.Group;

  private readonly callbacks?: DetectiveNpcCallbacks;

  private stationIdx = 0;
  private targetStationIdx = 0;
  private stationDwellTimerSec = 0;
  private activePathQueue: Array<readonly [number, number]> = [];
  private isWalking = false;

  private posX: number;
  private posZ: number;
  private currentYawRad: number;
  private currentSpeedMps = 0;

  // Player approach & eye-contact state
  private isPlayerNearby = false;
  private wasPlayerNearby = false;
  private distanceToPlayerM = 4.5;
  private lookYawOffsetRad = 0;
  private lookPitchRad = 0;
  private greetingNodTimerSec = 0;

  // Camera shutter reaction state
  private photoReactionTimerSec = 0;
  private photoReactionCount = 0;
  private photoCameraLookPos: [number, number, number] = [0, 1.65, 1.35];

  // Story event reaction state
  private storyReactionTimerSec = 0;
  private lastStoryEvent: DetectiveNpcStoryEvent | null = null;
  private storyReactionGesture: AvatarGesturePose = 'conversing';
  private storyLookTarget: [number, number, number] = [0.04, 1.1, -1.46];
  private breakerTrippedMode = false;

  // Dialogue speaking envelope
  private dialogueSpeakingTimerSec = 0;
  private lastDialogueLine: string | null = null;
  private consultationCounter = 0;

  // Pre-allocated math scratch objects for frustum checks (zero GC)
  private readonly frustumScratch = new THREE.Frustum();
  private readonly projScreenMatScratch = new THREE.Matrix4();
  private readonly chestWorldVecScratch = new THREE.Vector3();
  private readonly camPosScratch = new THREE.Vector3();
  private readonly camDirScratch = new THREE.Vector3();
  private readonly toNpcScratch = new THREE.Vector3();

  constructor(
    interaction?: BureauInteractionSystem,
    callbacks?: DetectiveNpcCallbacks
  ) {
    this.callbacks = callbacks;
    this.avatar = new DetectiveAvatar(SENIOR_DETECTIVE_VIKRAM_WARDROBE);
    this.animator = new AvatarAnimator(this.avatar.joints, 0x517cc1b7);
    this.root = this.avatar.root;
    this.root.name = 'BureauRoom13SeniorDetectiveNpc';

    const startStation = ROOM13_NPC_STATIONS[0]!;
    this.posX = startStation.position[0];
    this.posZ = startStation.position[1];
    this.currentYawRad = startStation.facingYawRad;
    this.root.position.set(this.posX, 0, this.posZ);
    this.root.rotation.y = this.currentYawRad;

    // Register Senior Inspector Vikram as a live interactable character
    markAsBureauInteractable(this.root, {
      id: 'senior_detective_vikram',
      promptLabel: '[E] Senior Inspector Vikram — Consult Partner',
      subtitle: 'Bureau 13 Partner · Case 01 Lead Briefing',
      category: 'evidence',
      onInteract: () => {
        this.triggerPlayerConsultation();
      },
    });
    interaction?.registerTarget(this.root);
  }

  public getSnapshot(): DetectiveNpcSnapshot {
    const currStation = ROOM13_NPC_STATIONS[this.stationIdx]!;
    const nextStation = ROOM13_NPC_STATIONS[this.targetStationIdx]!;
    return {
      currentStation: currStation.id,
      targetStation: nextStation.id,
      isWalking: this.isWalking,
      isPlayerNearby: this.isPlayerNearby,
      distanceToPlayerM: this.distanceToPlayerM,
      position: [this.posX, 0, this.posZ],
      facingYawRad: this.currentYawRad,
      activeGesturePose: this.animator.getSnapshot().activeGesturePose,
      photoReactionTimerSec: this.photoReactionTimerSec,
      photoReactionCount: this.photoReactionCount,
      storyReactionTimerSec: this.storyReactionTimerSec,
      lastStoryEvent: this.lastStoryEvent,
      lastDialogueLine: this.lastDialogueLine,
    };
  }

  /**
   * Forces the NPC to immediately begin transitioning to a specific Room 13 investigation station.
   */
  public transitionToStation(targetId: DetectiveNpcStationId): void {
    const idx = ROOM13_NPC_STATIONS.findIndex((s) => s.id === targetId);
    if (idx < 0 || idx === this.stationIdx) return;
    const currentDef = ROOM13_NPC_STATIONS[this.stationIdx]!;
    const targetDef = ROOM13_NPC_STATIONS[idx]!;
    this.targetStationIdx = idx;
    this.activePathQueue = [];
    if (currentDef.exitViaWaypoint) {
      this.activePathQueue.push(currentDef.exitViaWaypoint);
    }
    this.activePathQueue.push(targetDef.position);
    this.isWalking = true;
    this.stationDwellTimerSec = 0;
  }

  /**
   * Triggered when the player presses [E] to consult Senior Inspector Vikram.
   */
  public triggerPlayerConsultation(currentPhase?: BureauPhase): string {
    this.consultationCounter += 1;
    this.greetingNodTimerSec = 0.65;
    this.dialogueSpeakingTimerSec = 2.8;

    let title = 'Senior Inspector Vikram Desai — Case 01 Assessment';
    let line: string;

    if (this.breakerTrippedMode) {
      title = 'Vikram Desai — 04:05 AM Emergency Lock-In';
      line =
        '"Subba Rao cut the building breaker from the ground floor! Go to the South Wall Corkboard [3] and lock in all five pins before the 04:10 AM Express clears Yard 4."';
    } else if (this.lastStoryEvent === 'roll09_discovered') {
      title = 'Vikram Desai — Roll #09 Enlarger Protocol';
      line =
        '"That 35mm canister from under the dusty carton is Roll #09. Take it into the Crimson Darkroom [4], dip the print, and hit Negative Invert—what looks blank white is hiding the midday sun."';
    } else if (this.lastStoryEvent === 'line2_ringing') {
      title = 'Vikram Desai — Dead Line 2 Intercom Warning';
      line =
        '"Line 2 has been severed from the street exchange since 1998. If that red bulb is glowing, Subba Rao is dialing from the ground-floor intercom inside this very building."';
    } else if (currentPhase === 'ACT_2' || currentPhase === 'ACT_3_CLIMAX') {
      line =
        '"Compare the Size 7 chappal in Mortuary Locker #07 against Keshav Rao\'s Size 10 file on the CRT terminal [5], then confront Inspector Pratap at the Platform 6 Godown."';
    } else {
      const station = ROOM13_NPC_STATIONS[this.stationIdx]!;
      if (station.id === 'STUDYING_CORKBOARD') {
        line =
          '"Look at the red strings on the board: the 67-degree ballast shadow on Track 4 is impossible at 11:42 PM. That derailment photograph was shot in broad daylight."';
      } else if (station.id === 'WATCHING_RAIN_WINDOW') {
        line =
          '"See that grey raincoat beneath the Deccan Tea Stall awning? Frame his match flame through your 35mm SLR telephoto lens [2] and check the chalked 11:42 on the pillar."';
      } else if (station.id === 'REVIEWING_DESK_FILES') {
        line =
          '"Subba Rao paid a ₹500 advance to recover Keshav\'s 11:42 watch and Roll #09—yet every witness we report on Line 2 turns up dead at 11:42."';
      } else {
        line =
          '"The 2004 railway log on the CRT terminal flags Roll #09 missing from the darkroom index, and the brass clock on our East Wall stopped dead at 11:42."';
      }
    }

    this.lastDialogueLine = line;
    this.callbacks?.onDialogue?.('Senior Inspector Vikram', line);
    this.callbacks?.onInspectConsultation?.(title, line);
    return line;
  }

  /**
   * Evaluates whether Senior Inspector Vikram is inside the player's 35mm SLR camera frustum
   * when `bureau:camera_shutter` fires, and triggers his hand-shield / posture reaction.
   */
  public handleCameraShutter(camera?: THREE.Camera | null): boolean {
    let inView = true;
    if (camera) {
      camera.updateMatrixWorld();
      this.chestWorldVecScratch.set(this.posX, 1.38, this.posZ);
      this.camPosScratch.setFromMatrixPosition(camera.matrixWorld);
      this.photoCameraLookPos = [
        this.camPosScratch.x,
        this.camPosScratch.y,
        this.camPosScratch.z,
      ];

      const dist = this.camPosScratch.distanceTo(this.chestWorldVecScratch);
      if (dist > 9.5) {
        inView = false;
      } else {
        this.projScreenMatScratch.multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse
        );
        this.frustumScratch.setFromProjectionMatrix(this.projScreenMatScratch);
        camera.getWorldDirection(this.camDirScratch);
        this.toNpcScratch
          .copy(this.chestWorldVecScratch)
          .sub(this.camPosScratch)
          .normalize();
        const dot = this.camDirScratch.dot(this.toNpcScratch);
        inView =
          this.frustumScratch.containsPoint(this.chestWorldVecScratch) ||
          dot > 0.35;
      }
    }

    if (!inView) return false;

    this.photoReactionCount += 1;
    this.photoReactionTimerSec = 3.2;
    this.dialogueSpeakingTimerSec = 2.4;
    this.animator.triggerBlink();

    const lines = [
      'Easy with the flash, agent—save the Ilford film for the Yard 4 scene.',
      'Keep that 135mm lens on the tea stall across the street, not on my lapel.',
      'Hold your shutter! Pin the real evidence plates to the South Wall board.',
    ] as const;
    const line =
      lines[(this.photoReactionCount - 1) % lines.length] ?? lines[0];
    this.lastDialogueLine = line;
    this.callbacks?.onDialogue?.('Senior Inspector Vikram', line);
    return true;
  }

  /**
   * Triggers an immediate contextual reaction when a Case 01 narrative beat occurs in Room 13.
   */
  public notifyStoryEvent(event: DetectiveNpcStoryEvent): void {
    this.lastStoryEvent = event;
    this.photoReactionTimerSec = 0;
    this.storyReactionTimerSec = 4.5;
    this.dialogueSpeakingTimerSec = 2.8;

    if (event === 'line2_ringing') {
      this.storyReactionGesture = 'phone_alert';
      this.storyLookTarget = [0.04, 1.05, -1.46]; // Main Desk Bakelite Rotary Phone
      const line =
        'Hold on—that red bulb on Line 2 is ringing! That street line died in \'98; the call is coming from the ground-floor intercom!';
      this.lastDialogueLine = line;
      this.callbacks?.onDialogue?.('Senior Inspector Vikram', line);
    } else if (event === 'roll09_discovered') {
      this.storyReactionGesture = 'studying_board';
      this.storyLookTarget = [4.5, 0.5, -0.5]; // Dusty Cardboard Box under 11:42 clock
      const line =
        'Roll #09 was taped under the previous tenant\'s box the whole time! Take it into the Crimson Darkroom and invert the print!';
      this.lastDialogueLine = line;
      this.callbacks?.onDialogue?.('Senior Inspector Vikram', line);
    } else if (event === 'breaker_tripped') {
      this.breakerTrippedMode = true;
      this.storyReactionGesture = 'urgent_torch';
      this.storyLookTarget = [0, 1.75, 3.9]; // South Wall Corkboard
      this.avatar.applyWardrobeConfig({
        ...this.avatar.getConfig(),
        heldTool: 'flashlight',
      });
      const line =
        'He just cut the main breaker from downstairs! Lock your five pins on the Corkboard before the 04:10 Express clears Yard 4!';
      this.lastDialogueLine = line;
      this.callbacks?.onDialogue?.('Senior Inspector Vikram', line);
    }
  }

  public update(
    dtSec: number,
    playerPosition: readonly [number, number, number],
    reducedMotion = false
  ): void {
    const dt = Math.max(0.001, Math.min(0.1, dtSec));

    // Decrement active reaction timers
    if (this.photoReactionTimerSec > 0) {
      this.photoReactionTimerSec = Math.max(0, this.photoReactionTimerSec - dt);
    }
    if (this.storyReactionTimerSec > 0) {
      this.storyReactionTimerSec = Math.max(0, this.storyReactionTimerSec - dt);
    }
    if (this.dialogueSpeakingTimerSec > 0) {
      this.dialogueSpeakingTimerSec = Math.max(
        0,
        this.dialogueSpeakingTimerSec - dt
      );
    }
    if (this.greetingNodTimerSec > 0) {
      this.greetingNodTimerSec = Math.max(0, this.greetingNodTimerSec - dt);
    }

    // 1. Measure horizontal distance to the player
    const dxPlayer = playerPosition[0] - this.posX;
    const dzPlayer = playerPosition[2] - this.posZ;
    this.distanceToPlayerM = Math.hypot(dxPlayer, dzPlayer);
    this.wasPlayerNearby = this.isPlayerNearby;
    this.isPlayerNearby = this.distanceToPlayerM < 2.4;

    if (this.isPlayerNearby && !this.wasPlayerNearby) {
      // Player just stepped within 2.4m: trigger an attentive greeting nod
      this.greetingNodTimerSec = 0.65;
    }

    // 2. Determine whether movement should pause for a reaction or nearby player
    const pausedForReaction =
      this.photoReactionTimerSec > 0 ||
      this.storyReactionTimerSec > 0 ||
      this.isPlayerNearby;

    let targetBodyYawRad = this.currentYawRad;
    let rawLookYawOffset = 0;
    let rawLookPitch = 0;
    let activeGesture: AvatarGesturePose =
      ROOM13_NPC_STATIONS[this.stationIdx]?.gesturePose ?? 'default';

    if (this.photoReactionTimerSec > 0) {
      // Photographed reaction: turn toward the camera lens & raise hand across brow
      this.currentSpeedMps = 0;
      const yawToCam = Math.atan2(
        this.photoCameraLookPos[0] - this.posX,
        this.photoCameraLookPos[2] - this.posZ
      );
      targetBodyYawRad = yawToCam;
      this.currentYawRad = dampAngleRad(this.currentYawRad, targetBodyYawRad, 8.5, dt);
      rawLookYawOffset = wrapAngleRad(yawToCam - this.currentYawRad);
      rawLookPitch = 0.08;
      activeGesture = 'camera_recoil';
    } else if (this.storyReactionTimerSec > 0) {
      // Story beat reaction (Line 2 ring, Roll #09 discovery, or 04:05 AM breaker trip)
      this.currentSpeedMps = 0;
      const yawToStoryTarget = Math.atan2(
        this.storyLookTarget[0] - this.posX,
        this.storyLookTarget[2] - this.posZ
      );
      targetBodyYawRad = yawToStoryTarget;
      this.currentYawRad = dampAngleRad(this.currentYawRad, targetBodyYawRad, 7.5, dt);
      rawLookYawOffset = wrapAngleRad(yawToStoryTarget - this.currentYawRad);
      rawLookPitch = 0.04;
      activeGesture = this.storyReactionGesture;
    } else if (this.isPlayerNearby) {
      // Player approach (< 2.4m): pause current station task, turn torso/head toward player, make eye contact
      this.currentSpeedMps = 0;
      const yawToPlayer = Math.atan2(dxPlayer, dzPlayer);
      const relYaw = wrapAngleRad(yawToPlayer - this.currentYawRad);
      // If player is more than ~32° off center, smoothly turn the body toward the player
      if (Math.abs(relYaw) > 0.55) {
        targetBodyYawRad = yawToPlayer;
        this.currentYawRad = dampAngleRad(
          this.currentYawRad,
          targetBodyYawRad,
          5.5,
          dt
        );
      }
      rawLookYawOffset = wrapAngleRad(yawToPlayer - this.currentYawRad);
      const playerEyeY = playerPosition[1] + 0.65;
      const dyEye = playerEyeY - 1.52;
      rawLookPitch = Math.atan2(dyEye, Math.max(0.6, this.distanceToPlayerM));
      activeGesture = this.breakerTrippedMode ? 'urgent_torch' : 'conversing';
    } else if (this.isWalking && this.activePathQueue.length > 0) {
      // Smoothly walk along furniture-safe waypoints toward the next Room 13 station
      const targetWp = this.activePathQueue[0]!;
      const dx = targetWp[0] - this.posX;
      const dz = targetWp[1] - this.posZ;
      const dist = Math.hypot(dx, dz);

      if (dist <= 0.08) {
        this.posX = targetWp[0];
        this.posZ = targetWp[1];
        this.activePathQueue.shift();
        if (this.activePathQueue.length === 0) {
          this.isWalking = false;
          this.stationIdx = this.targetStationIdx;
          this.stationDwellTimerSec = 0;
          this.currentSpeedMps = 0;
        }
      } else {
        const walkHeadingYaw = Math.atan2(dx, dz);
        this.currentYawRad = dampAngleRad(
          this.currentYawRad,
          walkHeadingYaw,
          8.0,
          dt
        );
        // Smooth ease-in/out walking speed (~1.35 m/s indoor investigative pace)
        const desiredSpeed = Math.min(1.38, Math.max(0.45, dist * 2.1));
        this.currentSpeedMps +=
          (desiredSpeed - this.currentSpeedMps) * (1 - Math.exp(-10 * dt));
        const stepDist = Math.min(dist, this.currentSpeedMps * dt);
        this.posX += (dx / dist) * stepDist;
        this.posZ += (dz / dist) * stepDist;
        rawLookYawOffset = wrapAngleRad(walkHeadingYaw - this.currentYawRad) * 0.6;
        activeGesture = 'default';
      }
    } else {
      // Studying at the current station: orient toward station focal target & advance dwell timer
      this.currentSpeedMps = 0;
      const station = ROOM13_NPC_STATIONS[this.stationIdx]!;
      this.currentYawRad = dampAngleRad(
        this.currentYawRad,
        station.facingYawRad,
        5.5,
        dt
      );
      activeGesture = this.breakerTrippedMode
        ? 'urgent_torch'
        : station.gesturePose;

      // Subtle scanning gaze across the Corkboard, Desk files, or Rain Window
      if (!reducedMotion) {
        rawLookYawOffset = Math.sin(this.stationDwellTimerSec * 0.95) * 0.22;
        rawLookPitch =
          station.id === 'REVIEWING_DESK_FILES'
            ? -0.26 + Math.cos(this.stationDwellTimerSec * 1.1) * 0.05
            : station.id === 'STUDYING_CORKBOARD'
              ? 0.08 + Math.sin(this.stationDwellTimerSec * 0.8) * 0.08
              : 0.02;
      }

      if (!pausedForReaction) {
        this.stationDwellTimerSec += dt;
        if (this.stationDwellTimerSec >= station.dwellDurationSec) {
          const nextIdx = (this.stationIdx + 1) % ROOM13_NPC_STATIONS.length;
          this.transitionToStation(ROOM13_NPC_STATIONS[nextIdx]!.id);
        }
      }
    }

    this.lookYawOffsetRad = rawLookYawOffset;
    this.lookPitchRad = rawLookPitch;

    // 3. Apply root transform and step procedural AvatarAnimator
    this.root.position.set(this.posX, 0, this.posZ);
    this.root.rotation.y = this.currentYawRad;

    const nodPulse01 =
      this.greetingNodTimerSec > 0 ? this.greetingNodTimerSec / 0.65 : 0;
    const voiceVol01 = this.dialogueSpeakingTimerSec > 0 ? 0.78 : 0;

    this.animator.update({
      dtSec: dt,
      horizontalSpeedMps: this.currentSpeedMps,
      crouching: false,
      sprinting: false,
      lookYawOffsetRad: this.lookYawOffsetRad,
      lookPitchRad: this.lookPitchRad,
      aimingTool: !this.isWalking,
      heldTool: this.avatar.getConfig().heldTool,
      gesturePose: activeGesture,
      nodPulse01,
      voiceVolume01: voiceVol01,
      reducedMotion,
    });
  }

  public dispose(): void {
    this.avatar.dispose();
  }
}
