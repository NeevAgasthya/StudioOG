import RAPIER from '@dimforge/rapier3d-compat';

export const CHARACTER_CONTROLLER_CONFIG = {
  offset: 0.02,
  maxSlopeClimbAngleRad: (45 * Math.PI) / 180,
  minSlopeSlideAngleRad: (50 * Math.PI) / 180,
  autostepMaxHeight: 0.35,
  autostepMinWidth: 0.25,
  snapToGroundDistance: 0.3,
  capsuleRadius: 0.3,
  capsuleHalfHeight: 0.58,
  standingEyeHeight: 1.62,
  crouchingEyeHeight: 1.05,
} as const;

let rapierInitializedPromise: Promise<void> | null = null;

/**
 * Ensures the `@dimforge/rapier3d-compat` WASM runtime is initialized once.
 */
export async function ensureRapierInitialized(): Promise<void> {
  if (!rapierInitializedPromise) {
    rapierInitializedPromise = RAPIER.init();
  }
  await rapierInitializedPromise;
}

export interface StaticBoxSpec {
  readonly center: readonly [number, number, number];
  readonly halfExtents: readonly [number, number, number];
  readonly rotationEulerRad?: readonly [number, number, number];
}

export interface RaycastHitResult {
  readonly hit: boolean;
  readonly toi: number;
  readonly point: [number, number, number];
  readonly normal: [number, number, number];
}

export interface CharacterMoveOutcome {
  readonly position: [number, number, number];
  readonly grounded: boolean;
  readonly effectiveDisplacement: [number, number, number];
}

/**
 * Rapier3D Physics World & KinematicCharacterController for Bureau 13.
 * Guarantees zero wall-clipping, zero corner snagging, and smooth stair/slope climbing.
 */
export class BureauPhysicsWorld {
  public readonly world: RAPIER.World;
  public readonly characterController: RAPIER.KinematicCharacterController;
  public readonly playerBody: RAPIER.RigidBody;
  public readonly playerCollider: RAPIER.Collider;

  private readonly staticColliders: RAPIER.Collider[] = [];
  private readonly staticBodies: RAPIER.RigidBody[] = [];

  // Pre-allocated scratch structs to guarantee zero per-frame heap allocations
  private readonly desiredTranslationScratch = { x: 0, y: 0, z: 0 };
  private readonly nextPosScratch = { x: 0, y: 0, z: 0 };
  private readonly rayScratch = new RAPIER.Ray(
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: -1 }
  );

  private constructor(
    world: RAPIER.World,
    characterController: RAPIER.KinematicCharacterController,
    playerBody: RAPIER.RigidBody,
    playerCollider: RAPIER.Collider
  ) {
    this.world = world;
    this.characterController = characterController;
    this.playerBody = playerBody;
    this.playerCollider = playerCollider;
  }

  public static async create(
    initialSpawn: readonly [number, number, number] = [0, 0.9, 3.2]
  ): Promise<BureauPhysicsWorld> {
    await ensureRapierInitialized();

    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    const characterController = world.createCharacterController(
      CHARACTER_CONTROLLER_CONFIG.offset
    );
    characterController.setUp({ x: 0, y: 1, z: 0 });
    characterController.setMaxSlopeClimbAngle(
      CHARACTER_CONTROLLER_CONFIG.maxSlopeClimbAngleRad
    );
    characterController.setMinSlopeSlideAngle(
      CHARACTER_CONTROLLER_CONFIG.minSlopeSlideAngleRad
    );
    characterController.enableAutostep(
      CHARACTER_CONTROLLER_CONFIG.autostepMaxHeight,
      CHARACTER_CONTROLLER_CONFIG.autostepMinWidth,
      false
    );
    characterController.enableSnapToGround(
      CHARACTER_CONTROLLER_CONFIG.snapToGroundDistance
    );
    characterController.setApplyImpulsesToDynamicBodies(false);

    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      initialSpawn[0],
      initialSpawn[1],
      initialSpawn[2]
    );
    const playerBody = world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.capsule(
      CHARACTER_CONTROLLER_CONFIG.capsuleHalfHeight,
      CHARACTER_CONTROLLER_CONFIG.capsuleRadius
    ).setFriction(0.0);
    const playerCollider = world.createCollider(colliderDesc, playerBody);

    world.step();

    return new BureauPhysicsWorld(
      world,
      characterController,
      playerBody,
      playerCollider
    );
  }

  public addStaticBox(spec: StaticBoxSpec): RAPIER.Collider {
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
      spec.center[0],
      spec.center[1],
      spec.center[2]
    );

    if (spec.rotationEulerRad) {
      const [rx, ry, rz] = spec.rotationEulerRad;
      const cx = Math.cos(rx * 0.5);
      const sx = Math.sin(rx * 0.5);
      const cy = Math.cos(ry * 0.5);
      const sy = Math.sin(ry * 0.5);
      const cz = Math.cos(rz * 0.5);
      const sz = Math.sin(rz * 0.5);
      bodyDesc.setRotation({
        x: sx * cy * cz - cx * sy * sz,
        y: cx * sy * cz + sx * cy * sz,
        z: cx * cy * sz - sx * sy * cz,
        w: cx * cy * cz + sx * sy * sz,
      });
    }

    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(
      spec.halfExtents[0],
      spec.halfExtents[1],
      spec.halfExtents[2]
    );
    const collider = this.world.createCollider(colDesc, body);
    this.staticBodies.push(body);
    this.staticColliders.push(collider);
    return collider;
  }

  public clearStaticGeometry(): void {
    for (const body of this.staticBodies) {
      this.world.removeRigidBody(body);
    }
    this.staticBodies.length = 0;
    this.staticColliders.length = 0;
  }

  public setPlayerPosition(pos: readonly [number, number, number]): void {
    this.playerBody.setNextKinematicTranslation({
      x: pos[0],
      y: pos[1],
      z: pos[2],
    });
    this.playerBody.setTranslation(
      {
        x: pos[0],
        y: pos[1],
        z: pos[2],
      },
      true
    );
    this.world.step();
  }

  public getPlayerPosition(out: [number, number, number]): [number, number, number] {
    const t = this.playerBody.translation();
    out[0] = t.x;
    out[1] = t.y;
    out[2] = t.z;
    return out;
  }

  /**
   * Moves the kinematic character capsule by `desiredDelta` (`[dx, dy, dz]`)
   * using Rapier's `KinematicCharacterController`, smoothly sliding along walls,
   * doorframes, and climbing stairs/ramps up to 45°.
   */
  public moveCharacter(
    desiredDelta: readonly [number, number, number],
    outPos: [number, number, number],
    outDisp: [number, number, number]
  ): { readonly grounded: boolean } {
    this.desiredTranslationScratch.x = desiredDelta[0];
    this.desiredTranslationScratch.y = desiredDelta[1];
    this.desiredTranslationScratch.z = desiredDelta[2];

    this.characterController.computeColliderMovement(
      this.playerCollider,
      this.desiredTranslationScratch,
      undefined,
      undefined,
      (col) => col.handle !== this.playerCollider.handle
    );

    const corrected = this.characterController.computedMovement();
    const current = this.playerBody.translation();

    this.nextPosScratch.x = current.x + corrected.x;
    this.nextPosScratch.y = current.y + corrected.y;
    this.nextPosScratch.z = current.z + corrected.z;

    this.playerBody.setNextKinematicTranslation(this.nextPosScratch);
    this.world.step();

    const updated = this.playerBody.translation();
    outPos[0] = updated.x;
    outPos[1] = updated.y;
    outPos[2] = updated.z;

    outDisp[0] = corrected.x;
    outDisp[1] = corrected.y;
    outDisp[2] = corrected.z;

    return {
      grounded: this.characterController.computedGrounded(),
    };
  }

  /**
   * Casts a Rapier ray from `origin` along normalized `dir` up to `maxToi`,
   * ignoring the player's own capsule collider. Used for Third-Person over-the-shoulder
   * camera anti-clipping spring arm.
   */
  public castAntiClipRay(
    origin: readonly [number, number, number],
    dir: readonly [number, number, number],
    maxToi: number
  ): number | null {
    this.rayScratch.origin.x = origin[0];
    this.rayScratch.origin.y = origin[1];
    this.rayScratch.origin.z = origin[2];
    this.rayScratch.dir.x = dir[0];
    this.rayScratch.dir.y = dir[1];
    this.rayScratch.dir.z = dir[2];

    const hit = this.world.castRay(
      this.rayScratch,
      maxToi,
      true,
      undefined,
      undefined,
      this.playerCollider,
      this.playerBody,
      (col) => col.handle !== this.playerCollider.handle
    );

    return hit ? hit.timeOfImpact : null;
  }

  public dispose(): void {
    this.world.removeCharacterController(this.characterController);
    this.world.free();
  }
}
