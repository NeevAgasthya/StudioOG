import * as THREE from 'three';

export const INTERACTION_MAX_DISTANCE_M = 2.8;

export interface BureauInteractableMeta {
  readonly id: string;
  readonly promptLabel: string; // e.g., "[E] Rotary Phone — Answer Line 2"
  readonly objectTitle?: string; // e.g., "Rotary Phone"
  readonly actionLabel?: string; // e.g., "Answer Line 2"
  readonly subtitle?: string;
  readonly category?: 'evidence' | 'instrument' | 'door' | 'telephone' | 'switch';
  readonly onInteract?: () => void;
}

export interface InteractionRaycastHit {
  readonly interactable: BureauInteractableMeta;
  readonly distanceM: number;
  readonly hitPoint: readonly [number, number, number];
}

export type InteractionOcclusionCaster = (
  origin: readonly [number, number, number],
  direction: readonly [number, number, number],
  maxDistance: number
) => number | null;

/**
 * Parses or formats an interactable prompt into explicit object title + interaction action
 * (`[E] <What It Is> — <What Interacting Does>`).
 */
export function formatInteractionPrompt(meta: BureauInteractableMeta): {
  readonly promptLabel: string;
  readonly objectTitle: string;
  readonly actionLabel: string;
} {
  const raw = meta.promptLabel.replace(/^\[E\]\s*/i, '').trim();
  if (meta.objectTitle && meta.actionLabel) {
    return {
      promptLabel: `[E] ${meta.objectTitle} — ${meta.actionLabel}`,
      objectTitle: meta.objectTitle,
      actionLabel: meta.actionLabel,
    };
  }
  const dashIdx = raw.indexOf('—');
  if (dashIdx > 0) {
    const objectTitle = raw.slice(0, dashIdx).trim();
    const actionLabel = raw.slice(dashIdx + 1).trim();
    return {
      promptLabel: meta.promptLabel,
      objectTitle,
      actionLabel,
    };
  }
  return {
    promptLabel: meta.promptLabel,
    objectTitle: meta.subtitle ? meta.subtitle.split('·')[0]!.trim() : raw,
    actionLabel: raw,
  };
}

/**
 * Helper to tag any `THREE.Object3D` as an interactable forensic object.
 */
export function markAsBureauInteractable(
  object: THREE.Object3D,
  meta: BureauInteractableMeta
): THREE.Object3D {
  object.userData.interactable = meta;
  object.traverse((child) => {
    child.userData.interactable = meta;
  });
  return object;
}

/**
 * Center-Screen Interaction Raycaster (`maxDistance = 2.8m`).
 * Zero per-frame heap allocations during `updateFromCamera()`.
 */
export class BureauInteractionSystem {
  private readonly raycaster: THREE.Raycaster;
  private readonly centerNdc = new THREE.Vector2(0, 0);
  private readonly intersectionsScratch: THREE.Intersection[] = [];
  private readonly originScratch: [number, number, number] = [0, 0, 0];
  private readonly dirScratch: [number, number, number] = [0, 0, -1];
  private interactableTargets: THREE.Object3D[] = [];
  private occlusionCaster: InteractionOcclusionCaster | null = null;
  private currentTarget: BureauInteractableMeta | null = null;
  private currentDistanceM = 0;
  private reticleMorph01 = 0;

  constructor(maxDistanceM = INTERACTION_MAX_DISTANCE_M) {
    this.raycaster = new THREE.Raycaster();
    this.raycaster.near = 0.05;
    this.raycaster.far = maxDistanceM;
  }

  public setOcclusionRaycaster(
    caster: InteractionOcclusionCaster | null
  ): void {
    this.occlusionCaster = caster;
  }

  public setTargets(targets: readonly THREE.Object3D[]): void {
    this.interactableTargets = [...targets];
  }

  public registerTarget(target: THREE.Object3D): void {
    if (!this.interactableTargets.includes(target)) {
      this.interactableTargets.push(target);
    }
  }

  public clearTargets(): void {
    this.interactableTargets.length = 0;
    this.currentTarget = null;
  }

  /**
   * Casts a center-screen ray up to 2.8m and smoothly morphs the reticle `[0, 1]`.
   */
  public updateFromCamera(
    camera: THREE.Camera,
    dtSec: number
  ): BureauInteractableMeta | null {
    this.intersectionsScratch.length = 0;
    if (this.interactableTargets.length > 0) {
      this.raycaster.setFromCamera(this.centerNdc, camera);
      this.raycaster.intersectObjects(
        this.interactableTargets,
        true,
        this.intersectionsScratch
      );
    }

    let found: BureauInteractableMeta | null = null;
    let foundDist = 0;

    for (let i = 0; i < this.intersectionsScratch.length; i++) {
      const hit = this.intersectionsScratch[i]!;
      if (hit.distance > this.raycaster.far) break;

      let cursor: THREE.Object3D | null = hit.object;
      let candidateMeta: BureauInteractableMeta | null = null;
      while (cursor) {
        const meta = cursor.userData?.interactable as
          | BureauInteractableMeta
          | undefined;
        if (meta && typeof meta.id === 'string') {
          candidateMeta = meta;
          break;
        }
        cursor = cursor.parent;
      }

      if (candidateMeta) {
        if (this.occlusionCaster && hit.distance > 0.45) {
          this.originScratch[0] = this.raycaster.ray.origin.x;
          this.originScratch[1] = this.raycaster.ray.origin.y;
          this.originScratch[2] = this.raycaster.ray.origin.z;
          this.dirScratch[0] = this.raycaster.ray.direction.x;
          this.dirScratch[1] = this.raycaster.ray.direction.y;
          this.dirScratch[2] = this.raycaster.ray.direction.z;
          const wallToi = this.occlusionCaster(
            this.originScratch,
            this.dirScratch,
            hit.distance - 0.32
          );
          if (wallToi !== null && wallToi < hit.distance - 0.35) {
            continue;
          }
        }
        found = candidateMeta;
        foundDist = hit.distance;
        break;
      }
    }

    this.currentTarget = found;
    this.currentDistanceM = foundDist;

    const targetMorph = found ? 1 : 0;
    const blend = 1 - Math.exp(-16 * Math.max(0.001, dtSec));
    this.reticleMorph01 += (targetMorph - this.reticleMorph01) * blend;

    return this.currentTarget;
  }

  public getCurrentTarget(): BureauInteractableMeta | null {
    return this.currentTarget;
  }

  public getCurrentDistanceM(): number {
    return this.currentDistanceM;
  }

  public getReticleMorph01(): number {
    return this.reticleMorph01;
  }

  public triggerInteract(): BureauInteractableMeta | null {
    if (!this.currentTarget) return null;
    this.currentTarget.onInteract?.();
    return this.currentTarget;
  }
}
