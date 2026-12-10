import * as THREE from 'three';
import type { DetectiveWardrobeConfig } from '../../../../shared/protocol.ts';
import type { AvatarAnimator } from '../../characters/AvatarAnimator.ts';
import type { DetectiveAvatar } from '../../characters/DetectiveAvatar.ts';
import type { BureauEngine } from '../../engine/BureauEngine.ts';
import type { BureauInteractionSystem } from '../../engine/InteractionSystem.ts';
import type { BureauParticleSystem } from '../../fx/ParticleSystem.ts';
import type { BureauPhysicsWorld } from '../../physics/PhysicsWorld.ts';
import {
  type BureauOfficeCallbacks,
  type BureauOfficeHandles,
  buildBureauOfficeScene,
} from '../BureauOfficeScene.ts';
import { buildGodownScene } from './GodownScene.ts';
import { buildMortuaryScene } from './MortuaryScene.ts';
import { buildQuartersScene } from './QuartersScene.ts';
import { buildSignalCabinScene } from './SignalCabinScene.ts';
import {
  BUREAU_DEADLINE_TOTAL_MINUTES,
  type BureauFieldSiteCallbacks,
  type BureauFieldSiteHandles,
  type BureauFieldSiteUpdateContext,
  type BureauLocationId,
  getDispatchSiteInfo,
} from './SiteCommon.ts';

export interface ActiveBureauSceneAdapter {
  readonly locationId: BureauLocationId;
  readonly spawnPoint: readonly [number, number, number];
  readonly playerAvatarMesh: THREE.Group;
  readonly detectiveAvatar: DetectiveAvatar;
  readonly detectiveAnimator: AvatarAnimator;
  readonly officeHandles: BureauOfficeHandles | null;
  readonly fieldSiteHandles: BureauFieldSiteHandles | null;
  readonly update: (dtSec: number, ctx: BureauFieldSiteUpdateContext) => void;
  readonly dispose: () => void;
}

export interface BureauSiteManagerCallbacks {
  readonly officeCallbacks: BureauOfficeCallbacks;
  readonly fieldSiteCallbacks: BureauFieldSiteCallbacks;
}

/**
 * Zero-Leak 3D Crime Scene Swapper & Dispatch Clock Manager (`BureauSiteManager.ts`).
 * - Transitions cleanly between Bureau 13 HQ and all 4 Secunderabad field sites.
 * - Deducts realistic travel time (12–18 min) from the 11:42 PM -> 04:10 AM clock.
 * - Strictly disposes previous room geometries/materials/textures, clears Rapier3D
 *   static colliders & interaction targets, and triggers Returning-Home Micro-Scares
 *   each time Field Scouts return to Bureau 13 HQ.
 */
export class BureauSiteManager {
  private readonly engine: BureauEngine;
  private readonly physics: BureauPhysicsWorld;
  private readonly interaction: BureauInteractionSystem;
  private readonly particles: BureauParticleSystem;

  private activeScene: ActiveBureauSceneAdapter | null = null;
  private currentLocationId: BureauLocationId = 'bureau_hq';
  private minutesElapsed = 0;
  private returnVisitCount = 0;
  private readonly visitedLocations = new Set<BureauLocationId>(['bureau_hq']);

  constructor(
    engine: BureauEngine,
    physics: BureauPhysicsWorld,
    interaction: BureauInteractionSystem,
    particles: BureauParticleSystem
  ) {
    this.engine = engine;
    this.physics = physics;
    this.interaction = interaction;
    this.particles = particles;
  }

  public getCurrentLocationId(): BureauLocationId {
    return this.currentLocationId;
  }

  public getActiveScene(): ActiveBureauSceneAdapter | null {
    return this.activeScene;
  }

  public getMinutesElapsed(): number {
    return this.minutesElapsed;
  }

  public getReturnVisitCount(): number {
    return this.returnVisitCount;
  }

  public getVisitedLocations(): ReadonlySet<BureauLocationId> {
    return this.visitedLocations;
  }

  public applyWardrobeToActiveAvatar(config: DetectiveWardrobeConfig): void {
    this.activeScene?.detectiveAvatar.applyWardrobeConfig(config);
  }

  /**
   * Loads the initial scene or swaps to a target Secunderabad location,
   * disposing the previous scene cleanly and deducting travel time (12–18 min)
   * when traveling between distinct locations.
   */
  public loadLocation(
    targetLocationId: BureauLocationId,
    callbacks: BureauSiteManagerCallbacks,
    options?: { readonly isInitialLoad?: boolean }
  ): ActiveBureauSceneAdapter {
    const isTravel =
      !options?.isInitialLoad &&
      this.activeScene !== null &&
      targetLocationId !== this.currentLocationId;

    if (isTravel) {
      const info = getDispatchSiteInfo(targetLocationId);
      this.minutesElapsed = Math.min(
        BUREAU_DEADLINE_TOTAL_MINUTES,
        this.minutesElapsed + info.travelMinutes
      );
      if (targetLocationId === 'bureau_hq') {
        this.returnVisitCount += 1;
      }
    }

    // 1. Cleanly dispose previous room & reset Rapier static colliders + raycast targets
    if (this.activeScene) {
      this.activeScene.dispose();
      this.activeScene = null;
    }
    this.physics.clearStaticGeometry();
    this.interaction.clearTargets();

    // 2. Build requested 3D scene
    let adapter: ActiveBureauSceneAdapter;
    if (targetLocationId === 'bureau_hq') {
      const office = buildBureauOfficeScene(
        this.engine,
        this.physics,
        this.interaction,
        this.particles,
        {
          ...callbacks.officeCallbacks,
          returnVisitCount: this.returnVisitCount,
        }
      );
      adapter = {
        locationId: 'bureau_hq',
        spawnPoint: office.spawnPoint,
        playerAvatarMesh: office.playerAvatarMesh,
        detectiveAvatar: office.detectiveAvatar,
        detectiveAnimator: office.detectiveAnimator,
        officeHandles: office,
        fieldSiteHandles: null,
        update: (dtSec, ctx) =>
          office.update(dtSec, ctx.reducedMotion, ctx.playerPosition),
        dispose: () => office.dispose(),
      };
    } else {
      const site =
        targetLocationId === 'signal_cabin_4'
          ? buildSignalCabinScene(
              this.engine,
              this.physics,
              this.interaction,
              this.particles,
              callbacks.fieldSiteCallbacks
            )
          : targetLocationId === 'mortuary_annex'
            ? buildMortuaryScene(
                this.engine,
                this.physics,
                this.interaction,
                this.particles,
                callbacks.fieldSiteCallbacks
              )
            : targetLocationId === 'quarters_14b'
              ? buildQuartersScene(
                  this.engine,
                  this.physics,
                  this.interaction,
                  this.particles,
                  callbacks.fieldSiteCallbacks
                )
              : buildGodownScene(
                  this.engine,
                  this.physics,
                  this.interaction,
                  this.particles,
                  callbacks.fieldSiteCallbacks
                );

      adapter = {
        locationId: targetLocationId,
        spawnPoint: site.spawnPoint,
        playerAvatarMesh: site.playerAvatarMesh,
        detectiveAvatar: site.detectiveAvatar,
        detectiveAnimator: site.detectiveAnimator,
        officeHandles: null,
        fieldSiteHandles: site,
        update: (dtSec, ctx) => site.update(dtSec, ctx),
        dispose: () => site.dispose(),
      };
    }

    // 3. Spawn player safely onto the new scene's floor collider
    this.physics.setPlayerPosition(adapter.spawnPoint);
    this.currentLocationId = targetLocationId;
    this.visitedLocations.add(targetLocationId);
    this.activeScene = adapter;
    return adapter;
  }

  public dispose(): void {
    if (this.activeScene) {
      this.activeScene.dispose();
      this.activeScene = null;
    }
    this.physics.clearStaticGeometry();
    this.interaction.clearTargets();
  }
}
