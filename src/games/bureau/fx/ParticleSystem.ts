import * as THREE from 'three';
import {
  BUREAU_QUALITY_PROFILES,
  type BureauQualityTier,
} from '../engine/BureauEngine.ts';

export type BureauParticleType =
  | 'DUST_MOTE'
  | 'MONSOON_RAIN'
  | 'PUDDLE_RIPPLE'
  | 'GROUND_MIST'
  | 'SMOKE_WISP'
  | 'VENT_DUST'
  | 'ELECTRIC_SPARK';

export const PARTICLE_BASE_COUNTS: Readonly<Record<BureauParticleType, number>> = {
  DUST_MOTE: 80,
  MONSOON_RAIN: 350,
  PUDDLE_RIPPLE: 48,
  GROUND_MIST: 36,
  SMOKE_WISP: 28,
  VENT_DUST: 24,
  ELECTRIC_SPARK: 32,
};

export const TOTAL_PARTICLE_POOL_CAPACITY =
  PARTICLE_BASE_COUNTS.DUST_MOTE +
  PARTICLE_BASE_COUNTS.MONSOON_RAIN +
  PARTICLE_BASE_COUNTS.PUDDLE_RIPPLE +
  PARTICLE_BASE_COUNTS.GROUND_MIST +
  PARTICLE_BASE_COUNTS.SMOKE_WISP +
  PARTICLE_BASE_COUNTS.VENT_DUST +
  PARTICLE_BASE_COUNTS.ELECTRIC_SPARK; // 598 total slots in 1 InstancedMesh draw call

interface ParticleSlotRanges {
  readonly start: number;
  readonly maxCount: number;
  activeCount: number;
}

/**
 * Deterministic LCG pseudo-random helper with zero allocations.
 */
class FastParticleRng {
  private state = 0x13579bdf;

  public next01(): number {
    this.state = (Math.imul(1664525, this.state) + 1013904223) | 0;
    return (this.state >>> 0) / 4294967296;
  }

  public range(min: number, max: number): number {
    return min + (max - min) * this.next01();
  }
}

/**
 * Zero-Allocation Pooled Particle & Atmosphere Engine (`ParticleSystem.ts`).
 * Backed by a SINGLE `THREE.InstancedMesh` (1 draw call total for all 7 particle types!):
 * - `DUST_MOTE` (80): Slow-drifting warm-lit specks inside active light cones & tungsten pools
 * - `MONSOON_RAIN` (350): Angled falling rain streaks outside windows / open-air tracks
 * - `PUDDLE_RIPPLE` (48): Tiny expanding rings on wet ground where rain lands
 * - `GROUND_MIST` (36): Soft low-lying translucent drift over wet tracks / mortuary floor
 * - `SMOKE_WISP` (28): Thin curling grey wisps rising from Deccan Tea Stall / Bureau ashtray
 * - `VENT_DUST` (24): Tiny specks drifting down from ceiling vents (Act II foreshadowing)
 * - `ELECTRIC_SPARK` (32): Micro warm-white spark burst when fluorescent tube flickers / breaker trips
 *
 * Strictly zero `new` heap allocations inside `update()` and scales active counts by quality tier
 * (`Low: 40% | Med: 75% | High: 100%`), pausing rapid motion under `prefers-reduced-motion`.
 */
export class BureauParticleSystem {
  public readonly instancedMesh: THREE.InstancedMesh<
    THREE.PlaneGeometry,
    THREE.MeshBasicMaterial
  >;

  private readonly rng = new FastParticleRng();
  private qualityTier: BureauQualityTier;
  private reducedMotion = false;

  // Structure-of-Arrays (SoA) flat typed buffers for zero GC pressure
  private readonly posX = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly posY = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly posZ = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly velX = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly velY = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly velZ = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly scaleX = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly scaleY = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly scaleZ = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly rotX = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly rotY = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly rotZ = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly ageSec = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly lifeSec = new Float32Array(TOTAL_PARTICLE_POOL_CAPACITY);
  private readonly activeFlag = new Uint8Array(TOTAL_PARTICLE_POOL_CAPACITY);

  private readonly slotRanges: Record<BureauParticleType, ParticleSlotRanges>;

  // Pre-allocated scratch Three.js math objects (zero per-frame allocations)
  private readonly dummyMatrix = new THREE.Matrix4();
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyEuler = new THREE.Euler();
  private readonly dummyScale = new THREE.Vector3();
  private readonly dummyColor = new THREE.Color();

  // Configurable anchors for room-specific emitters
  private smokeOrigin: [number, number, number] = [-1.45, 0.88, -0.35]; // Bureau 13 desk ashtray
  private secondarySmokeOrigin: [number, number, number] | null = null; // e.g. Deccan Tea Stall match flame
  private lampConeOrigin: [number, number, number] | null = [0.78, 1.05, -1.68]; // Warm tungsten desk lamp pool
  private ventOrigin: [number, number, number] = [0.0, 3.48, -1.8]; // Overhead ceiling vent
  private rainZoneCenter: [number, number, number] = [0.0, 2.2, -5.8]; // Exterior monsoon window / courtyard
  private rippleZoneCenter: [number, number, number] = [0.0, 0.018, -1.15];
  private rippleZoneHalfExtents: [number, number] = [3.8, 4.35];

  constructor(initialTier: BureauQualityTier = 'high', reducedMotion = false) {
    this.qualityTier = initialTier;
    this.reducedMotion = reducedMotion;

    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.instancedMesh = new THREE.InstancedMesh(
      geo,
      mat,
      TOTAL_PARTICLE_POOL_CAPACITY
    );
    this.instancedMesh.name = 'BureauPooledParticleInstancedMesh';
    this.instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.instancedMesh.frustumCulled = false;

    // Partition contiguous slot ranges for all 7 particle archetypes
    let cursor = 0;
    const allocRange = (type: BureauParticleType): ParticleSlotRanges => {
      const maxCount = PARTICLE_BASE_COUNTS[type];
      const start = cursor;
      cursor += maxCount;
      return { start, maxCount, activeCount: maxCount };
    };

    this.slotRanges = {
      DUST_MOTE: allocRange('DUST_MOTE'),
      MONSOON_RAIN: allocRange('MONSOON_RAIN'),
      PUDDLE_RIPPLE: allocRange('PUDDLE_RIPPLE'),
      GROUND_MIST: allocRange('GROUND_MIST'),
      SMOKE_WISP: allocRange('SMOKE_WISP'),
      VENT_DUST: allocRange('VENT_DUST'),
      ELECTRIC_SPARK: allocRange('ELECTRIC_SPARK'),
    };

    this.applyQualityTier(initialTier);
    this.seedInitialParticles();
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  public getLampConeOrigin(): readonly [number, number, number] | null {
    return this.lampConeOrigin;
  }

  public setAnchors(anchors: {
    readonly smokeOrigin?: readonly [number, number, number];
    readonly secondarySmokeOrigin?: readonly [number, number, number] | null;
    readonly lampConeOrigin?: readonly [number, number, number] | null;
    readonly ventOrigin?: readonly [number, number, number];
    readonly rainZoneCenter?: readonly [number, number, number];
    readonly rippleZoneCenter?: readonly [number, number, number];
    readonly rippleZoneHalfExtents?: readonly [number, number];
  }): void {
    if (anchors.smokeOrigin) {
      this.smokeOrigin[0] = anchors.smokeOrigin[0];
      this.smokeOrigin[1] = anchors.smokeOrigin[1];
      this.smokeOrigin[2] = anchors.smokeOrigin[2];
    }
    if (anchors.secondarySmokeOrigin !== undefined) {
      if (anchors.secondarySmokeOrigin === null) {
        this.secondarySmokeOrigin = null;
      } else if (this.secondarySmokeOrigin) {
        this.secondarySmokeOrigin[0] = anchors.secondarySmokeOrigin[0];
        this.secondarySmokeOrigin[1] = anchors.secondarySmokeOrigin[1];
        this.secondarySmokeOrigin[2] = anchors.secondarySmokeOrigin[2];
      } else {
        this.secondarySmokeOrigin = [
          anchors.secondarySmokeOrigin[0],
          anchors.secondarySmokeOrigin[1],
          anchors.secondarySmokeOrigin[2],
        ];
      }
    }
    if (anchors.lampConeOrigin !== undefined) {
      if (anchors.lampConeOrigin === null) {
        this.lampConeOrigin = null;
      } else if (this.lampConeOrigin) {
        this.lampConeOrigin[0] = anchors.lampConeOrigin[0];
        this.lampConeOrigin[1] = anchors.lampConeOrigin[1];
        this.lampConeOrigin[2] = anchors.lampConeOrigin[2];
      } else {
        this.lampConeOrigin = [
          anchors.lampConeOrigin[0],
          anchors.lampConeOrigin[1],
          anchors.lampConeOrigin[2],
        ];
      }
    }
    if (anchors.ventOrigin) {
      this.ventOrigin[0] = anchors.ventOrigin[0];
      this.ventOrigin[1] = anchors.ventOrigin[1];
      this.ventOrigin[2] = anchors.ventOrigin[2];
    }
    if (anchors.rainZoneCenter) {
      this.rainZoneCenter[0] = anchors.rainZoneCenter[0];
      this.rainZoneCenter[1] = anchors.rainZoneCenter[1];
      this.rainZoneCenter[2] = anchors.rainZoneCenter[2];
    }
    if (anchors.rippleZoneCenter) {
      this.rippleZoneCenter[0] = anchors.rippleZoneCenter[0];
      this.rippleZoneCenter[1] = anchors.rippleZoneCenter[1];
      this.rippleZoneCenter[2] = anchors.rippleZoneCenter[2];
    }
    if (anchors.rippleZoneHalfExtents) {
      this.rippleZoneHalfExtents[0] = anchors.rippleZoneHalfExtents[0];
      this.rippleZoneHalfExtents[1] = anchors.rippleZoneHalfExtents[1];
    }
  }

  /**
   * Scales active particle counts per quality tier (`Low: 40% | Med: 75% | High: 100%`).
   */
  public applyQualityTier(tier: BureauQualityTier): void {
    this.qualityTier = tier;
    const scale = BUREAU_QUALITY_PROFILES[tier].particleScale;

    for (const key of Object.keys(this.slotRanges) as BureauParticleType[]) {
      const range = this.slotRanges[key];
      range.activeCount = Math.max(1, Math.round(range.maxCount * scale));

      for (let i = 0; i < range.maxCount; i++) {
        const idx = range.start + i;
        if (i >= range.activeCount) {
          this.activeFlag[idx] = 0;
          this.hideSlotInstance(idx);
        } else if (key !== 'ELECTRIC_SPARK') {
          this.activeFlag[idx] = 1;
        }
      }
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }

  public getQualityTier(): BureauQualityTier {
    return this.qualityTier;
  }

  public getActiveCountForType(type: BureauParticleType): number {
    return this.slotRanges[type].activeCount;
  }

  public getTotalActiveCount(): number {
    let sum = 0;
    for (let i = 0; i < TOTAL_PARTICLE_POOL_CAPACITY; i++) {
      if (this.activeFlag[i] === 1) sum += 1;
    }
    return sum;
  }

  private hideSlotInstance(idx: number): void {
    this.dummyPos.set(0, -100, 0);
    this.dummyScale.set(0, 0, 0);
    this.dummyQuat.identity();
    this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
    this.instancedMesh.setMatrixAt(idx, this.dummyMatrix);
  }

  private seedInitialParticles(): void {
    // 1. DUST_MOTE (80 warm-lit drifting specks)
    const dust = this.slotRanges.DUST_MOTE;
    for (let i = 0; i < dust.maxCount; i++) {
      const idx = dust.start + i;
      this.respawnDustMote(idx, [0, 1.6, 0]);
      this.ageSec[idx] = this.rng.range(0, this.lifeSec[idx]!);
      this.dummyColor.set('#EAD5A7');
      this.instancedMesh.setColorAt(idx, this.dummyColor);
    }

    // 2. MONSOON_RAIN (350 angled falling rain streaks)
    const rain = this.slotRanges.MONSOON_RAIN;
    for (let i = 0; i < rain.maxCount; i++) {
      const idx = rain.start + i;
      this.respawnMonsoonRain(idx, true);
      this.dummyColor.set('#9FB3A8');
      this.instancedMesh.setColorAt(idx, this.dummyColor);
    }

    // 3. PUDDLE_RIPPLE (48 expanding wet ground rings)
    const ripple = this.slotRanges.PUDDLE_RIPPLE;
    for (let i = 0; i < ripple.maxCount; i++) {
      const idx = ripple.start + i;
      this.respawnPuddleRipple(idx);
      this.ageSec[idx] = this.rng.range(0, this.lifeSec[idx]!);
      this.dummyColor.set('#B4C5BC');
      this.instancedMesh.setColorAt(idx, this.dummyColor);
    }

    // 4. GROUND_MIST (36 low-lying translucent drift)
    const mist = this.slotRanges.GROUND_MIST;
    for (let i = 0; i < mist.maxCount; i++) {
      const idx = mist.start + i;
      this.respawnGroundMist(idx);
      this.ageSec[idx] = this.rng.range(0, this.lifeSec[idx]!);
      this.dummyColor.set('#2A3033');
      this.instancedMesh.setColorAt(idx, this.dummyColor);
    }

    // 5. SMOKE_WISP (28 curling wisps rising at ashtray / tea stall)
    const smoke = this.slotRanges.SMOKE_WISP;
    for (let i = 0; i < smoke.maxCount; i++) {
      const idx = smoke.start + i;
      this.respawnSmokeWisp(idx);
      this.ageSec[idx] = this.rng.range(0, this.lifeSec[idx]!);
      this.dummyColor.set('#7C7F82');
      this.instancedMesh.setColorAt(idx, this.dummyColor);
    }

    // 6. VENT_DUST (24 ceiling vent specks drifting down)
    const vent = this.slotRanges.VENT_DUST;
    for (let i = 0; i < vent.maxCount; i++) {
      const idx = vent.start + i;
      this.respawnVentDust(idx);
      this.ageSec[idx] = this.rng.range(0, this.lifeSec[idx]!);
      this.dummyColor.set('#D8C7A8');
      this.instancedMesh.setColorAt(idx, this.dummyColor);
    }

    // 7. ELECTRIC_SPARK (32 burst slots, dormant until triggered)
    const spark = this.slotRanges.ELECTRIC_SPARK;
    for (let i = 0; i < spark.maxCount; i++) {
      const idx = spark.start + i;
      this.activeFlag[idx] = 0;
      this.hideSlotInstance(idx);
      this.dummyColor.set('#FFF3DC');
      this.instancedMesh.setColorAt(idx, this.dummyColor);
    }

    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }

  private respawnDustMote(
    idx: number,
    focusCenter: readonly [number, number, number]
  ): void {
    const useLampCone = this.lampConeOrigin !== null && idx % 3 === 0;
    if (useLampCone) {
      const lamp = this.lampConeOrigin!;
      this.posX[idx] = lamp[0] + this.rng.range(-0.62, 0.62);
      this.posY[idx] = this.rng.range(0.76, 1.48);
      this.posZ[idx] = lamp[2] + this.rng.range(-0.52, 0.52);
      this.velX[idx] = this.rng.range(-0.028, 0.028);
      this.velY[idx] = this.rng.range(0.012, 0.042);
      this.velZ[idx] = this.rng.range(-0.028, 0.028);
    } else {
      this.posX[idx] = focusCenter[0] + this.rng.range(-4.2, 4.2);
      this.posY[idx] = this.rng.range(0.35, 3.25);
      this.posZ[idx] = focusCenter[2] + this.rng.range(-4.2, 4.2);
      this.velX[idx] = this.rng.range(-0.07, 0.07);
      this.velY[idx] = this.rng.range(-0.04, 0.06);
      this.velZ[idx] = this.rng.range(-0.07, 0.07);
    }
    const sz = useLampCone
      ? this.rng.range(0.016, 0.026)
      : this.rng.range(0.014, 0.028);
    this.scaleX[idx] = sz;
    this.scaleY[idx] = sz;
    this.scaleZ[idx] = sz;
    this.rotX[idx] = 0;
    this.rotY[idx] = 0;
    this.rotZ[idx] = this.rng.range(0, Math.PI);
    this.ageSec[idx] = 0;
    this.lifeSec[idx] = this.rng.range(3.5, 7.5);
  }

  private respawnMonsoonRain(idx: number, randomizeHeight: boolean): void {
    this.posX[idx] = this.rainZoneCenter[0] + this.rng.range(-5.5, 5.5);
    this.posY[idx] = randomizeHeight
      ? this.rng.range(0.1, 4.6)
      : this.rng.range(3.8, 4.8);
    this.posZ[idx] = this.rainZoneCenter[2] + this.rng.range(-2.4, 2.4);
    this.velX[idx] = -1.35; // Angled monsoon wind slant
    this.velY[idx] = this.rng.range(-9.8, -7.6);
    this.velZ[idx] = 0.25;
    this.scaleX[idx] = 0.012;
    this.scaleY[idx] = this.rng.range(0.28, 0.44);
    this.scaleZ[idx] = 0.012;
    this.rotX[idx] = 0;
    this.rotY[idx] = 0;
    this.rotZ[idx] = -0.15;
    this.ageSec[idx] = 0;
    this.lifeSec[idx] = 1.2;
  }

  private respawnPuddleRipple(idx: number): void {
    this.posX[idx] =
      this.rippleZoneCenter[0] +
      this.rng.range(-this.rippleZoneHalfExtents[0], this.rippleZoneHalfExtents[0]);
    this.posY[idx] = this.rippleZoneCenter[1];
    this.posZ[idx] =
      this.rippleZoneCenter[2] +
      this.rng.range(-this.rippleZoneHalfExtents[1], this.rippleZoneHalfExtents[1]);
    this.velX[idx] = 0;
    this.velY[idx] = 0;
    this.velZ[idx] = 0;
    this.scaleX[idx] = 0.02;
    this.scaleY[idx] = 0.02;
    this.scaleZ[idx] = 0.02;
    this.rotX[idx] = -Math.PI * 0.5;
    this.rotY[idx] = 0;
    this.rotZ[idx] = 0;
    this.ageSec[idx] = 0;
    this.lifeSec[idx] = this.rng.range(0.45, 0.85);
  }

  private respawnGroundMist(idx: number): void {
    this.posX[idx] = this.rng.range(-4.5, 4.5);
    this.posY[idx] = this.rng.range(0.06, 0.28);
    this.posZ[idx] = this.rng.range(-5.2, 4.2);
    this.velX[idx] = this.rng.range(0.06, 0.16);
    this.velY[idx] = 0;
    this.velZ[idx] = this.rng.range(-0.05, 0.05);
    const sz = this.rng.range(0.55, 1.15);
    this.scaleX[idx] = sz;
    this.scaleY[idx] = sz * 0.35;
    this.scaleZ[idx] = sz;
    this.rotX[idx] = -Math.PI * 0.42;
    this.rotY[idx] = 0;
    this.rotZ[idx] = this.rng.range(0, Math.PI);
    this.ageSec[idx] = 0;
    this.lifeSec[idx] = this.rng.range(5.0, 9.0);
  }

  private respawnSmokeWisp(idx: number): void {
    const useSecondary =
      this.secondarySmokeOrigin !== null && (idx & 1) === 1;
    const origin = useSecondary ? this.secondarySmokeOrigin! : this.smokeOrigin;
    this.posX[idx] = origin[0] + this.rng.range(-0.06, 0.06);
    this.posY[idx] = origin[1];
    this.posZ[idx] = origin[2] + this.rng.range(-0.06, 0.06);
    this.velX[idx] = this.rng.range(-0.04, 0.04);
    this.velY[idx] = this.rng.range(0.16, 0.28);
    this.velZ[idx] = this.rng.range(-0.04, 0.04);
    this.scaleX[idx] = 0.045;
    this.scaleY[idx] = 0.085;
    this.scaleZ[idx] = 0.045;
    this.rotX[idx] = 0;
    this.rotY[idx] = 0;
    this.rotZ[idx] = this.rng.range(-0.3, 0.3);
    this.ageSec[idx] = 0;
    this.lifeSec[idx] = this.rng.range(2.4, 4.2);
  }

  private respawnVentDust(idx: number): void {
    this.posX[idx] = this.ventOrigin[0] + this.rng.range(-0.35, 0.35);
    this.posY[idx] = this.ventOrigin[1];
    this.posZ[idx] = this.ventOrigin[2] + this.rng.range(-0.35, 0.35);
    this.velX[idx] = this.rng.range(-0.03, 0.03);
    this.velY[idx] = this.rng.range(-0.26, -0.12);
    this.velZ[idx] = this.rng.range(-0.03, 0.03);
    const sz = this.rng.range(0.015, 0.026);
    this.scaleX[idx] = sz;
    this.scaleY[idx] = sz;
    this.scaleZ[idx] = sz;
    this.rotX[idx] = 0;
    this.rotY[idx] = 0;
    this.rotZ[idx] = 0;
    this.ageSec[idx] = 0;
    this.lifeSec[idx] = this.rng.range(3.0, 5.5);
  }

  /**
   * Triggers a micro warm-white fluorescent arc spark burst (`ELECTRIC_SPARK`)
   * at `origin` with zero heap allocations.
   */
  public triggerElectricSparkBurst(
    origin: readonly [number, number, number],
    count = 16
  ): void {
    const spark = this.slotRanges.ELECTRIC_SPARK;
    const limit = Math.min(count, spark.activeCount);
    for (let i = 0; i < limit; i++) {
      const idx = spark.start + i;
      this.activeFlag[idx] = 1;
      this.posX[idx] = origin[0] + this.rng.range(-0.05, 0.05);
      this.posY[idx] = origin[1] + this.rng.range(-0.04, 0.04);
      this.posZ[idx] = origin[2] + this.rng.range(-0.05, 0.05);
      this.velX[idx] = this.rng.range(-1.8, 1.8);
      this.velY[idx] = this.rng.range(-0.6, 1.6);
      this.velZ[idx] = this.rng.range(-1.8, 1.8);
      this.scaleX[idx] = 0.016;
      this.scaleY[idx] = 0.055;
      this.scaleZ[idx] = 0.016;
      this.rotX[idx] = 0;
      this.rotY[idx] = 0;
      this.rotZ[idx] = this.rng.range(-1.2, 1.2);
      this.ageSec[idx] = 0;
      this.lifeSec[idx] = this.rng.range(0.18, 0.42);
    }
  }

  /**
   * Steps all active particle slots in-place with ZERO heap allocations.
   */
  public update(
    dtSec: number,
    cameraYawRad: number,
    focusCenter: readonly [number, number, number] = [0, 1.6, 0]
  ): void {
    const effectiveDt = this.reducedMotion ? dtSec * 0.08 : dtSec;

    // 1. Update DUST_MOTE
    const dust = this.slotRanges.DUST_MOTE;
    for (let i = 0; i < dust.activeCount; i++) {
      const idx = dust.start + i;
      this.ageSec[idx] += effectiveDt;
      if (this.ageSec[idx]! >= this.lifeSec[idx]!) {
        this.respawnDustMote(idx, focusCenter);
      } else {
        const swirl = Math.sin(this.ageSec[idx]! * 1.9 + i * 0.7) * 0.012;
        this.posX[idx] += (this.velX[idx]! + swirl) * effectiveDt;
        this.posY[idx] += this.velY[idx]! * effectiveDt;
        this.posZ[idx] += (this.velZ[idx]! - swirl * 0.7) * effectiveDt;
      }
      this.rotY[idx] = cameraYawRad;
      this.composeSlotMatrix(idx);
    }

    // 2. Update MONSOON_RAIN
    const rain = this.slotRanges.MONSOON_RAIN;
    for (let i = 0; i < rain.activeCount; i++) {
      const idx = rain.start + i;
      this.ageSec[idx] += effectiveDt;
      this.posX[idx] += this.velX[idx]! * effectiveDt;
      this.posY[idx] += this.velY[idx]! * effectiveDt;
      this.posZ[idx] += this.velZ[idx]! * effectiveDt;
      if (this.posY[idx]! <= 0.02 || this.ageSec[idx]! >= this.lifeSec[idx]!) {
        this.respawnMonsoonRain(idx, false);
      }
      this.rotY[idx] = cameraYawRad;
      this.composeSlotMatrix(idx);
    }

    // 3. Update PUDDLE_RIPPLE
    const ripple = this.slotRanges.PUDDLE_RIPPLE;
    for (let i = 0; i < ripple.activeCount; i++) {
      const idx = ripple.start + i;
      this.ageSec[idx] += effectiveDt;
      if (this.ageSec[idx]! >= this.lifeSec[idx]!) {
        this.respawnPuddleRipple(idx);
      } else {
        const p = this.ageSec[idx]! / Math.max(0.1, this.lifeSec[idx]!);
        const radius = 0.02 + p * 0.16;
        this.scaleX[idx] = radius;
        this.scaleY[idx] = radius;
      }
      this.composeSlotMatrix(idx);
    }

    // 4. Update GROUND_MIST
    const mist = this.slotRanges.GROUND_MIST;
    for (let i = 0; i < mist.activeCount; i++) {
      const idx = mist.start + i;
      this.ageSec[idx] += effectiveDt;
      if (this.ageSec[idx]! >= this.lifeSec[idx]!) {
        this.respawnGroundMist(idx);
      } else {
        this.posX[idx] += this.velX[idx]! * effectiveDt;
        this.posZ[idx] += this.velZ[idx]! * effectiveDt;
      }
      this.composeSlotMatrix(idx);
    }

    // 5. Update SMOKE_WISP
    const smoke = this.slotRanges.SMOKE_WISP;
    for (let i = 0; i < smoke.activeCount; i++) {
      const idx = smoke.start + i;
      this.ageSec[idx] += effectiveDt;
      if (this.ageSec[idx]! >= this.lifeSec[idx]!) {
        this.respawnSmokeWisp(idx);
      } else {
        const age = this.ageSec[idx]!;
        this.posX[idx] +=
          (this.velX[idx]! + Math.sin(age * 3.2 + i) * 0.03) * effectiveDt;
        this.posY[idx] += this.velY[idx]! * effectiveDt;
        this.posZ[idx] += this.velZ[idx]! * effectiveDt;
      }
      this.rotY[idx] = cameraYawRad;
      this.composeSlotMatrix(idx);
    }

    // 6. Update VENT_DUST
    const vent = this.slotRanges.VENT_DUST;
    for (let i = 0; i < vent.activeCount; i++) {
      const idx = vent.start + i;
      this.ageSec[idx] += effectiveDt;
      if (
        this.posY[idx]! <= 0.15 ||
        this.ageSec[idx]! >= this.lifeSec[idx]!
      ) {
        this.respawnVentDust(idx);
      } else {
        this.posX[idx] += this.velX[idx]! * effectiveDt;
        this.posY[idx] += this.velY[idx]! * effectiveDt;
        this.posZ[idx] += this.velZ[idx]! * effectiveDt;
      }
      this.rotY[idx] = cameraYawRad;
      this.composeSlotMatrix(idx);
    }

    // 7. Update ELECTRIC_SPARK
    const spark = this.slotRanges.ELECTRIC_SPARK;
    for (let i = 0; i < spark.activeCount; i++) {
      const idx = spark.start + i;
      if (this.activeFlag[idx] === 0) continue;
      this.ageSec[idx] += dtSec;
      if (this.ageSec[idx]! >= this.lifeSec[idx]!) {
        this.activeFlag[idx] = 0;
        this.hideSlotInstance(idx);
      } else {
        this.velY[idx] -= 9.81 * dtSec;
        this.posX[idx] += this.velX[idx]! * dtSec;
        this.posY[idx] += this.velY[idx]! * dtSec;
        this.posZ[idx] += this.velZ[idx]! * dtSec;
        this.rotY[idx] = cameraYawRad;
        this.composeSlotMatrix(idx);
      }
    }

    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }

  private composeSlotMatrix(idx: number): void {
    this.dummyPos.set(this.posX[idx]!, this.posY[idx]!, this.posZ[idx]!);
    this.dummyEuler.set(this.rotX[idx]!, this.rotY[idx]!, this.rotZ[idx]!);
    this.dummyQuat.setFromEuler(this.dummyEuler);
    this.dummyScale.set(
      this.scaleX[idx]!,
      this.scaleY[idx]!,
      this.scaleZ[idx]!
    );
    this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
    this.instancedMesh.setMatrixAt(idx, this.dummyMatrix);
  }

  public dispose(): void {
    this.instancedMesh.geometry.dispose();
    this.instancedMesh.material.dispose();
  }
}
