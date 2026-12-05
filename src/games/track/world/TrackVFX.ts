import * as THREE from 'three';
import type { QualityTierProfile } from '../qualityTiers.ts';
import type { PhysicsSurfaceKind } from './TrackGeometryBuilder.ts';

// Pre-allocated module-scope scratch math helpers (strictly ZERO per-frame allocations)
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _col = new THREE.Color();
const _skidRight = new THREE.Vector3();
const _sparkDir = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);

const HIGH_SPEED_CUE_START_MPS = 240 / 3.6; // 66.67 m/s (240 km/h)
const HIGH_SPEED_CUE_MAX_MPS = 315 / 3.6; // 87.5 m/s (315 km/h)

// Pre-parsed RGB surface skid tints (zero Color allocations at runtime)
const SKID_ASPHALT_R = 0.095;
const SKID_ASPHALT_G = 0.102;
const SKID_ASPHALT_B = 0.122;

const SKID_GRASS_R = 0.255;
const SKID_GRASS_G = 0.228;
const SKID_GRASS_B = 0.145;

const SKID_GRAVEL_R = 0.415;
const SKID_GRAVEL_G = 0.318;
const SKID_GRAVEL_B = 0.215;

// Pre-parsed RGB smoke / spray / spark tints
const SMOKE_R = 0.89;
const SMOKE_G = 0.905;
const SMOKE_B = 0.925;

const SPARK_HOT_R = 1.0;
const SPARK_HOT_G = 0.72;
const SPARK_HOT_B = 0.22;

const SPARK_BRIGHT_R = 1.0;
const SPARK_BRIGHT_G = 0.88;
const SPARK_BRIGHT_B = 0.52;

/**
 * Computes normalized high-speed edge cue intensity (0..1) above 240 km/h.
 * Respects `prefers-reduced-motion` by returning 0 when reduced motion is active.
 */
export function computeHighSpeedEdgeIntensity(
  speedMps: number,
  reducedMotion: boolean
): number {
  if (reducedMotion) return 0;
  const absSpeed = Math.abs(speedMps);
  if (absSpeed <= HIGH_SPEED_CUE_START_MPS) return 0;
  const t =
    (absSpeed - HIGH_SPEED_CUE_START_MPS) /
    (HIGH_SPEED_CUE_MAX_MPS - HIGH_SPEED_CUE_START_MPS);
  return t >= 1 ? 1 : t;
}

export interface TrackVfxPoolCaps {
  readonly maxParticles: number;
  readonly maxSparks: number;
  readonly maxSkidSegments: number;
}

/**
 * Phase 5 Zero-Allocation Pooled VFX System:
 *  - Tire Skidmarks: Fixed ring-buffer ribbon BufferGeometry with per-vertex surface tinting
 *    (dark charcoal rubber on asphalt/kerb, brown grooves on grass/gravel/offroad).
 *  - Wheel Spray & Drift Smoke: Pre-allocated InstancedMesh pool strictly capped by quality tier
 *    (Low 40, Medium 100, High 160).
 *  - Wall-Scrape Sparks: Pre-allocated elongated streak InstancedMesh oriented along velocity.
 *  - Shader Pre-Warming: `warmUpShaders()` forces 1 hidden warm-up frame during LOADING so the
 *    first lockup, off-track excursion, or wall scrape incurs 0 ms shader-compile stutter.
 */
export class TrackVFX {
  public readonly group = new THREE.Group();
  public readonly caps: TrackVfxPoolCaps;

  // 1. Smoke & Gravel/Grass Spray InstancedMesh Pool (SoA typed arrays)
  private readonly maxParticles: number;
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly pPos: Float32Array;
  private readonly pVel: Float32Array;
  private readonly pLife: Float32Array;
  private readonly pMaxLife: Float32Array;
  private readonly pSize: Float32Array;
  private readonly pGravity: Float32Array;
  private particleCursor = 0;

  // 2. Wall-Scrape Spark Streaks InstancedMesh Pool (SoA typed arrays)
  private readonly maxSparks: number;
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sPos: Float32Array;
  private readonly sVel: Float32Array;
  private readonly sLife: Float32Array;
  private readonly sMaxLife: Float32Array;
  private readonly sLen: Float32Array;
  private sparkCursor = 0;

  // 3. Ring-Buffered Vertex-Colored Tire Skidmark Ribbon
  private readonly maxSkids: number;
  private readonly skidMesh: THREE.Mesh;
  private readonly skidPositions: Float32Array;
  private readonly skidColors: Float32Array;
  private readonly skidPosAttr: THREE.BufferAttribute;
  private readonly skidColAttr: THREE.BufferAttribute;
  private skidCursor = 0;

  // Tracked per-wheel previous world positions for unbroken rear-left/right ribbons (2 wheels * 3)
  private readonly prevWheelPos = new Float32Array(6);
  private readonly prevWheelValid = new Uint8Array(2);

  // Cached biome gravel RGB (parsed once, zero runtime string parsing)
  private gravelR = 0.68;
  private gravelG = 0.61;
  private gravelB = 0.51;
  private grassR = 0.34;
  private grassG = 0.44;
  private grassB = 0.28;

  private activeSmokeCount = 0;
  private activeSparkCount = 0;
  private activeSkidCount = 0;
  private warmedUp = false;

  // Deterministic lightweight PRNG state (zero Math.random GC overhead or unpredictability in tests)
  private rngState = 0x9e3779b9;

  constructor(
    profile: QualityTierProfile,
    biomeGravelHex = '#B5A38A',
    biomeGrassHex = '#4E6B42'
  ) {
    this.group.name = 'TrackVFX';
    this.maxParticles = profile.maxParticles;
    this.maxSparks =
      profile.id === 'low' ? 24 : profile.id === 'medium' ? 48 : 80;
    this.maxSkids = profile.maxSkidSegments;
    this.caps = {
      maxParticles: this.maxParticles,
      maxSparks: this.maxSparks,
      maxSkidSegments: this.maxSkids,
    };

    this.setBiomeTints(biomeGravelHex, biomeGrassHex);

    // --- 1. Wheel Spray & Drift Smoke InstancedMesh ---
    this.pPos = new Float32Array(this.maxParticles * 3);
    this.pVel = new Float32Array(this.maxParticles * 3);
    this.pLife = new Float32Array(this.maxParticles);
    this.pMaxLife = new Float32Array(this.maxParticles);
    this.pSize = new Float32Array(this.maxParticles);
    this.pGravity = new Float32Array(this.maxParticles);

    const pGeo = new THREE.IcosahedronGeometry(0.3, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, this.maxParticles);
    this.particleMesh.name = 'TrackVFX_SmokeSpray';
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    _scale.set(0, 0, 0);
    _quat.identity();
    _mat.compose(_pos.set(0, -500, 0), _quat, _scale);
    _col.setRGB(SMOKE_R, SMOKE_G, SMOKE_B);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particleMesh.setMatrixAt(i, _mat);
      this.particleMesh.setColorAt(i, _col);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.particleMesh.visible = false;
    this.group.add(this.particleMesh);

    // --- 2. Wall-Scrape Amber Spark Streaks InstancedMesh ---
    this.sPos = new Float32Array(this.maxSparks * 3);
    this.sVel = new Float32Array(this.maxSparks * 3);
    this.sLife = new Float32Array(this.maxSparks);
    this.sMaxLife = new Float32Array(this.maxSparks);
    this.sLen = new Float32Array(this.maxSparks);

    const sGeo = new THREE.BoxGeometry(0.042, 0.042, 0.72);
    const sMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sGeo, sMat, this.maxSparks);
    this.sparkMesh.name = 'TrackVFX_WallSparks';
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;

    _col.setRGB(SPARK_HOT_R, SPARK_HOT_G, SPARK_HOT_B);
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparkMesh.setMatrixAt(i, _mat);
      this.sparkMesh.setColorAt(i, _col);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
    this.sparkMesh.visible = false;
    this.group.add(this.sparkMesh);

    // --- 3. Fixed Ring-Buffer Vertex-Colored Tire Skidmark Ribbon ---
    const vertCount = this.maxSkids * 6;
    this.skidPositions = new Float32Array(vertCount * 3);
    this.skidColors = new Float32Array(vertCount * 3);
    const skidGeo = new THREE.BufferGeometry();
    this.skidPosAttr = new THREE.BufferAttribute(this.skidPositions, 3);
    this.skidPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.skidColAttr = new THREE.BufferAttribute(this.skidColors, 3);
    this.skidColAttr.setUsage(THREE.DynamicDrawUsage);
    skidGeo.setAttribute('position', this.skidPosAttr);
    skidGeo.setAttribute('color', this.skidColAttr);

    const skidMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.skidMesh = new THREE.Mesh(skidGeo, skidMat);
    this.skidMesh.name = 'TrackVFX_Skidmarks';
    this.skidMesh.frustumCulled = false;
    this.skidMesh.visible = false;
    this.group.add(this.skidMesh);
  }

  public setBiomeTints(gravelHex: string, grassHex: string): void {
    _col.set(gravelHex);
    this.gravelR = _col.r;
    this.gravelG = _col.g;
    this.gravelB = _col.b;

    _col.set(grassHex);
    this.grassR = _col.r;
    this.grassG = _col.g;
    this.grassB = _col.b;
  }

  private nextRand(): number {
    // Fast xorshift32 in [0, 1) with zero allocations
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return (this.rngState & 0x00ffffff) / 0x01000000;
  }

  public emitSmokeRgb(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    lifeSec: number,
    r: number,
    g: number,
    b: number,
    gravity = 1.4
  ): void {
    const idx = this.particleCursor;
    this.particleCursor = (idx + 1) % this.maxParticles;

    const i3 = idx * 3;
    this.pPos[i3] = x;
    this.pPos[i3 + 1] = y;
    this.pPos[i3 + 2] = z;
    this.pVel[i3] = vx;
    this.pVel[i3 + 1] = vy;
    this.pVel[i3 + 2] = vz;
    this.pLife[idx] = lifeSec;
    this.pMaxLife[idx] = lifeSec;
    this.pSize[idx] = size;
    this.pGravity[idx] = gravity;

    _col.setRGB(r, g, b);
    this.particleMesh.setColorAt(idx, _col);
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.particleMesh.visible = true;
  }

  /**
   * Backward-compatible hex particle emitter (reuses module-scope Color).
   */
  public emitParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    lifeSec: number,
    hexColor: string
  ): void {
    _col.set(hexColor);
    this.emitSmokeRgb(x, y, z, vx, vy, vz, size, lifeSec, _col.r, _col.g, _col.b);
  }

  /**
   * Emits a short bright amber spark streak on barrier grazes. Zero allocations.
   */
  public emitSpark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    lengthScale: number,
    lifeSec: number,
    brightCore = false
  ): void {
    const idx = this.sparkCursor;
    this.sparkCursor = (idx + 1) % this.maxSparks;

    const i3 = idx * 3;
    this.sPos[i3] = x;
    this.sPos[i3 + 1] = y;
    this.sPos[i3 + 2] = z;
    this.sVel[i3] = vx;
    this.sVel[i3 + 1] = vy;
    this.sVel[i3 + 2] = vz;
    this.sLife[idx] = lifeSec;
    this.sMaxLife[idx] = lifeSec;
    this.sLen[idx] = lengthScale;

    if (brightCore) {
      _col.setRGB(SPARK_BRIGHT_R, SPARK_BRIGHT_G, SPARK_BRIGHT_B);
    } else {
      _col.setRGB(SPARK_HOT_R, SPARK_HOT_G, SPARK_HOT_B);
    }
    this.sparkMesh.setColorAt(idx, _col);
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
    this.sparkMesh.visible = true;
  }

  /**
   * Appends a CCW upward-facing quad segment to the fixed ring-buffer skidmark ribbon,
   * tinted by surface (dark charcoal rubber on asphalt/kerb, brown grooves on grass/gravel).
   */
  public addSkidSegment(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    surface: PhysicsSurfaceKind = 'ASPHALT',
    halfWidth = 0.19
  ): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.08 || len > 7.5) return;

    _skidRight.set(-dz / len, 0, dx / len).multiplyScalar(halfWidth);

    const base = this.skidCursor * 18;
    this.skidCursor = (this.skidCursor + 1) % this.maxSkids;
    if (this.activeSkidCount < this.maxSkids) {
      this.activeSkidCount += 1;
    }

    const ax = x0 - _skidRight.x;
    const ay = y0 + 0.045;
    const az = z0 - _skidRight.z;
    const bx = x0 + _skidRight.x;
    const by = y0 + 0.045;
    const bz = z0 + _skidRight.z;
    const cx = x1 - _skidRight.x;
    const cy = y1 + 0.045;
    const cz = z1 - _skidRight.z;
    const ddx = x1 + _skidRight.x;
    const ddy = y1 + 0.045;
    const ddz = z1 + _skidRight.z;

    // Explicit CCW upward (+Y) triangle winding for FrontSide rendering
    const p = this.skidPositions;
    p[base] = ax;
    p[base + 1] = ay;
    p[base + 2] = az;
    p[base + 3] = cx;
    p[base + 4] = cy;
    p[base + 5] = cz;
    p[base + 6] = bx;
    p[base + 7] = by;
    p[base + 8] = bz;

    p[base + 9] = bx;
    p[base + 10] = by;
    p[base + 11] = bz;
    p[base + 12] = cx;
    p[base + 13] = cy;
    p[base + 14] = cz;
    p[base + 15] = ddx;
    p[base + 16] = ddy;
    p[base + 17] = ddz;

    let r = SKID_ASPHALT_R;
    let g = SKID_ASPHALT_G;
    let b = SKID_ASPHALT_B;
    if (surface === 'GRASS') {
      r = SKID_GRASS_R;
      g = SKID_GRASS_G;
      b = SKID_GRASS_B;
    } else if (surface === 'GRAVEL' || surface === 'OFFROAD') {
      r = SKID_GRAVEL_R;
      g = SKID_GRAVEL_G;
      b = SKID_GRAVEL_B;
    }

    const c = this.skidColors;
    for (let v = 0; v < 18; v += 3) {
      c[base + v] = r;
      c[base + v + 1] = g;
      c[base + v + 2] = b;
    }

    this.skidPosAttr.needsUpdate = true;
    this.skidColAttr.needsUpdate = true;
    this.skidMesh.visible = true;
  }

  /**
   * Emits skidmarks, tire smoke, gravel/grass roost, and wall-scrape sparks from live vehicle telemetry.
   * Strictly zero heap allocations.
   */
  public emitFromVehicle(
    rearLX: number,
    rearLY: number,
    rearLZ: number,
    rearRX: number,
    rearRY: number,
    rearRZ: number,
    carX: number,
    carY: number,
    carZ: number,
    carVelX: number,
    carVelZ: number,
    forwardSpeedMps: number,
    slipAngleDeg: number,
    braking: boolean,
    drifting: boolean,
    airborne: boolean,
    surface: PhysicsSurfaceKind,
    wallImpactIntensity: number
  ): void {
    const absSpeed = Math.abs(forwardSpeedMps);
    const absSlip = Math.abs(slipAngleDeg);
    const isOffTrack =
      surface === 'GRAVEL' || surface === 'GRASS' || surface === 'OFFROAD';
    const hardBrakeLock = braking && absSpeed > 22 && !airborne;
    const highOversteer = (drifting || absSlip > 9.5) && absSpeed > 14 && !airborne;
    const leavingSkid =
      !airborne && (hardBrakeLock || highOversteer || (isOffTrack && absSpeed > 11));

    // Rear-Left (slot 0) and Rear-Right (slot 1) continuous skid ribbons with break detection
    if (leavingSkid) {
      if (this.prevWheelValid[0] === 1) {
        this.addSkidSegment(
          this.prevWheelPos[0],
          this.prevWheelPos[1],
          this.prevWheelPos[2],
          rearLX,
          rearLY,
          rearLZ,
          surface,
          isOffTrack ? 0.23 : 0.19
        );
      }
      if (this.prevWheelValid[1] === 1) {
        this.addSkidSegment(
          this.prevWheelPos[3],
          this.prevWheelPos[4],
          this.prevWheelPos[5],
          rearRX,
          rearRY,
          rearRZ,
          surface,
          isOffTrack ? 0.23 : 0.19
        );
      }
      this.prevWheelPos[0] = rearLX;
      this.prevWheelPos[1] = rearLY;
      this.prevWheelPos[2] = rearLZ;
      this.prevWheelPos[3] = rearRX;
      this.prevWheelPos[4] = rearRY;
      this.prevWheelPos[5] = rearRZ;
      this.prevWheelValid[0] = 1;
      this.prevWheelValid[1] = 1;
    } else {
      this.prevWheelValid[0] = 0;
      this.prevWheelValid[1] = 0;
    }

    // Tire smoke on brake lockup / oversteer (asphalt & kerbs)
    if (!isOffTrack && (hardBrakeLock || highOversteer) && this.nextRand() < 0.62) {
      const useLeft = this.nextRand() < 0.5;
      const wx = useLeft ? rearLX : rearRX;
      const wy = (useLeft ? rearLY : rearRY) + 0.16;
      const wz = useLeft ? rearLZ : rearRZ;
      this.emitSmokeRgb(
        wx,
        wy,
        wz,
        (this.nextRand() - 0.5) * 1.5 - carVelX * 0.06,
        0.95 + this.nextRand() * 0.9,
        (this.nextRand() - 0.5) * 1.5 - carVelZ * 0.06,
        0.48 + this.nextRand() * 0.22,
        0.55 + this.nextRand() * 0.22,
        SMOKE_R,
        SMOKE_G,
        SMOKE_B,
        0.8
      );
    }

    // Off-track dusty gravel / grass roost spray
    if (isOffTrack && !airborne && absSpeed > 9 && this.nextRand() < 0.78) {
      const useLeft = this.nextRand() < 0.5;
      const wx = useLeft ? rearLX : rearRX;
      const wy = (useLeft ? rearLY : rearRY) + 0.22;
      const wz = useLeft ? rearLZ : rearRZ;
      const isGrass = surface === 'GRASS';
      this.emitSmokeRgb(
        wx,
        wy,
        wz,
        (this.nextRand() - 0.5) * 2.4 - carVelX * 0.14,
        1.55 + this.nextRand() * 1.35,
        (this.nextRand() - 0.5) * 2.4 - carVelZ * 0.14,
        0.52 + this.nextRand() * 0.25,
        0.58 + this.nextRand() * 0.22,
        isGrass ? this.grassR : this.gravelR,
        isGrass ? this.grassG : this.gravelG,
        isGrass ? this.grassB : this.gravelB,
        3.2
      );
    }

    // Wall-scrape bright amber spark streaks
    if (wallImpactIntensity > 0.18) {
      const count = wallImpactIntensity > 0.6 ? 6 : 3;
      for (let k = 0; k < count; k++) {
        const vx = -carVelX * (0.28 + this.nextRand() * 0.35) + (this.nextRand() - 0.5) * 8.5;
        const vy = 1.8 + this.nextRand() * 4.2;
        const vz = -carVelZ * (0.28 + this.nextRand() * 0.35) + (this.nextRand() - 0.5) * 8.5;
        this.emitSpark(
          carX + (this.nextRand() - 0.5) * 0.9,
          carY + 0.42 + this.nextRand() * 0.28,
          carZ + (this.nextRand() - 0.5) * 0.9,
          vx,
          vy,
          vz,
          0.75 + this.nextRand() * 1.15,
          0.18 + this.nextRand() * 0.18,
          k % 2 === 0
        );
      }
    }
  }

  /**
   * Advances all pooled smoke/spray and spark instances with strictly ZERO heap allocations.
   */
  public update(dt: number): void {
    const safeDt = dt > 0.05 ? 0.05 : dt > 0 ? dt : 0;
    if (safeDt <= 0) return;

    // 1. Update Smoke & Gravel/Grass Spray Pool
    let activeSmoke = 0;
    let smokeDirty = false;
    _quat.identity();
    for (let i = 0; i < this.maxParticles; i++) {
      const life = this.pLife[i];
      if (life <= 0) continue;

      const nextLife = life - safeDt;
      this.pLife[i] = nextLife;
      smokeDirty = true;

      if (nextLife <= 0) {
        _scale.set(0, 0, 0);
        _mat.compose(_pos.set(0, -500, 0), _quat, _scale);
        this.particleMesh.setMatrixAt(i, _mat);
        continue;
      }

      activeSmoke += 1;
      const i3 = i * 3;
      this.pPos[i3] += this.pVel[i3] * safeDt;
      this.pPos[i3 + 1] += this.pVel[i3 + 1] * safeDt;
      this.pPos[i3 + 2] += this.pVel[i3 + 2] * safeDt;
      this.pVel[i3 + 1] -= this.pGravity[i] * safeDt;

      const maxLife = this.pMaxLife[i] > 0.01 ? this.pMaxLife[i] : 0.01;
      const t = 1 - nextLife / maxLife;
      const sc = this.pSize[i] * (0.62 + t * 1.75) * (1 - t * 0.72);
      _pos.set(this.pPos[i3], this.pPos[i3 + 1], this.pPos[i3 + 2]);
      _scale.set(sc, sc, sc);
      _mat.compose(_pos, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat);
    }
    this.activeSmokeCount = activeSmoke;
    this.particleMesh.visible = activeSmoke > 0;
    if (smokeDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Update Wall-Scrape Spark Streaks (velocity-aligned)
    let activeSparks = 0;
    let sparkDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const life = this.sLife[i];
      if (life <= 0) continue;

      const nextLife = life - safeDt;
      this.sLife[i] = nextLife;
      sparkDirty = true;

      if (nextLife <= 0) {
        _scale.set(0, 0, 0);
        _quat.identity();
        _mat.compose(_pos.set(0, -500, 0), _quat, _scale);
        this.sparkMesh.setMatrixAt(i, _mat);
        continue;
      }

      activeSparks += 1;
      const i3 = i * 3;
      const vx = this.sVel[i3];
      const vy = this.sVel[i3 + 1];
      const vz = this.sVel[i3 + 2];
      this.sPos[i3] += vx * safeDt;
      this.sPos[i3 + 1] += vy * safeDt;
      this.sPos[i3 + 2] += vz * safeDt;
      this.sVel[i3 + 1] = vy - 14.5 * safeDt;

      const maxLife = this.sMaxLife[i] > 0.01 ? this.sMaxLife[i] : 0.01;
      const fade = nextLife / maxLife;
      const speedLen = Math.hypot(vx, vy, vz);
      if (speedLen > 0.05) {
        _sparkDir.set(vx / speedLen, vy / speedLen, vz / speedLen);
        _quat.setFromUnitVectors(_zAxis, _sparkDir);
      } else {
        _quat.identity();
      }
      const streakZ = this.sLen[i] * (0.45 + fade * 0.95);
      const thickness = 0.55 + fade * 0.65;
      _pos.set(this.sPos[i3], this.sPos[i3 + 1], this.sPos[i3 + 2]);
      _scale.set(thickness, thickness, streakZ);
      _mat.compose(_pos, _quat, _scale);
      this.sparkMesh.setMatrixAt(i, _mat);
    }
    this.activeSparkCount = activeSparks;
    this.sparkMesh.visible = activeSparks > 0;
    if (sparkDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Forces 1 hidden warm-up frame of all VFX pools + `renderer.compile(scene, camera)`
   * during LOADING so the first lockup, gravel slide, or wall scrape triggers 0 ms shader stutter.
   */
  public warmUpShaders(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    isSoftwareGl: boolean
  ): void {
    // Seed 1 micro-instance in each VFX pool positioned cleanly behind/off-view so shaders bind & upload
    const cx = camera.position.x;
    const cy = camera.position.y - 2.0;
    const cz = camera.position.z;

    this.emitSmokeRgb(cx, cy, cz, 0, 0.1, 0, 0.01, 0.05, SMOKE_R, SMOKE_G, SMOKE_B);
    this.emitSpark(cx, cy, cz, 1, 0, 0, 0.01, 0.05, true);
    this.addSkidSegment(cx, cy, cz, cx + 0.25, cy, cz + 0.25, 'ASPHALT', 0.01);
    this.update(1 / 120);

    // Compile all scene + VFX shaders upfront
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    // Force 1 hidden warm-up draw frame so InstancedMesh + vertex-color skid buffers upload to GPU
    renderer.render(scene, camera);

    // Clear seeded warm-up geometry cleanly before the race begins
    this.clear();
    this.warmedUp = true;
  }

  public isWarmedUp(): boolean {
    return this.warmedUp;
  }

  public getActiveCounts(): {
    smoke: number;
    sparks: number;
    skidSegments: number;
  } {
    return {
      smoke: this.activeSmokeCount,
      sparks: this.activeSparkCount,
      skidSegments: this.activeSkidCount,
    };
  }

  public clear(): void {
    this.pLife.fill(0);
    this.sLife.fill(0);
    this.prevWheelValid[0] = 0;
    this.prevWheelValid[1] = 0;

    _scale.set(0, 0, 0);
    _quat.identity();
    _mat.compose(_pos.set(0, -500, 0), _quat, _scale);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particleMesh.setMatrixAt(i, _mat);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.particleMesh.visible = false;

    for (let i = 0; i < this.maxSparks; i++) {
      this.sparkMesh.setMatrixAt(i, _mat);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.sparkMesh.visible = false;

    this.skidPositions.fill(0);
    this.skidColors.fill(0);
    this.skidPosAttr.needsUpdate = true;
    this.skidColAttr.needsUpdate = true;
    this.skidMesh.visible = false;
    this.skidCursor = 0;
    this.activeSmokeCount = 0;
    this.activeSparkCount = 0;
    this.activeSkidCount = 0;
  }

  public dispose(): void {
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
  }
}
