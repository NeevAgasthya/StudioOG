import * as THREE from 'three';
import type { QualityTierProfile } from './qualityTiers.ts';
import {
  buildF1Car,
  type CarCosmeticConfig,
  createCosmeticConfigFromHex,
  type F1CarVisual,
  updateF1CarVisual,
} from './world/F1CarBuilder.ts';

export interface CarLiverySpec {
  readonly id: string;
  readonly name: string;
  readonly primaryHex: string;
  readonly secondaryHex: string;
  readonly accentHex: string;
  readonly tyreWallHex: string;
  readonly number: string;
}

export const OPEN_WHEEL_LIVERIES: readonly CarLiverySpec[] = [
  {
    id: 'scuderia-crimson',
    name: 'Crimson Rosso',
    primaryHex: '#C82328',
    secondaryHex: '#181A1F',
    accentHex: '#F0C038',
    tyreWallHex: '#E0342A',
    number: '16',
  },
  {
    id: 'papaya-aero',
    name: 'Papaya',
    primaryHex: '#E86A17',
    secondaryHex: '#1B1E24',
    accentHex: '#1D1F26',
    tyreWallHex: '#F2B824',
    number: '04',
  },
  {
    id: 'titanium-works',
    name: 'Titanium',
    primaryHex: '#8E949E',
    secondaryHex: '#16191E',
    accentHex: '#25B3A4',
    tyreWallHex: '#EEF1F6',
    number: '44',
  },
  {
    id: 'klein-aero',
    name: 'Klein Blue',
    primaryHex: '#1646C2',
    secondaryHex: '#141822',
    accentHex: '#F2F4F8',
    tyreWallHex: '#E0342A',
    number: '01',
  },
  {
    id: 'british-emerald',
    name: 'British Racing Green',
    primaryHex: '#13523D',
    secondaryHex: '#121817',
    accentHex: '#D8C27A',
    tyreWallHex: '#F2B824',
    number: '14',
  },
  {
    id: 'chalk-white',
    name: 'Chalk White',
    primaryHex: '#ECEAE4',
    secondaryHex: '#191C24',
    accentHex: '#C82328',
    tyreWallHex: '#EEF1F6',
    number: '10',
  },
  {
    id: 'midnight-carbon',
    name: 'Midnight Carbon',
    primaryHex: '#22252C',
    secondaryHex: '#121316',
    accentHex: '#E86A17',
    tyreWallHex: '#E0342A',
    number: '27',
  },
  {
    id: 'starlight-works',
    name: 'Starlight',
    primaryHex: '#D8D1C4',
    secondaryHex: '#1D222A',
    accentHex: '#2C313A',
    tyreWallHex: '#F2B824',
    number: '22',
  },
];

export type OpenWheelCarVisual = F1CarVisual;

function liverySpecToCosmeticConfig(livery: CarLiverySpec): CarCosmeticConfig {
  const base = createCosmeticConfigFromHex(livery.primaryHex);
  const compound =
    livery.tyreWallHex.toLowerCase() === '#f2b824' ||
    livery.tyreWallHex.toLowerCase() === '#f5c423'
      ? 'medium'
      : livery.tyreWallHex.toLowerCase() === '#eef1f6' ||
          livery.tyreWallHex.toLowerCase() === '#f2f4f7'
        ? 'hard'
        : 'soft';
  return {
    ...base,
    paintHex: livery.primaryHex,
    accentHex: livery.accentHex,
    tireCompound: compound,
  };
}

/**
 * Builds the Phase 3 sculpted low-poly F1 open-wheel racing car.
 */
export function buildOpenWheelCarMesh(
  livery: CarLiverySpec,
  options: {
    readonly castShadows: boolean;
    readonly isSoftwareGl: boolean;
    readonly isGhost?: boolean;
    readonly compact?: boolean;
  }
): OpenWheelCarVisual {
  return buildF1Car(liverySpecToCosmeticConfig(livery), {
    castShadows: options.castShadows,
    isSoftwareGl: options.isSoftwareGl,
    isGhost: options.isGhost,
    compact: options.compact,
  });
}

/**
 * Updates dynamic F1 car visuals with zero heap allocations.
 */
export function updateOpenWheelCarVisual(
  visual: OpenWheelCarVisual,
  params: {
    readonly wheelSteerRad: readonly number[];
    readonly wheelSpinRad: readonly number[];
    readonly wheelCompression: readonly number[];
    readonly braking: boolean;
    readonly brakeForce?: number;
    readonly boosting: boolean;
    readonly speedMps: number;
    readonly pitchRad?: number;
    readonly rollRad?: number;
    readonly dt: number;
  }
): void {
  updateF1CarVisual(visual, params);
}

// Pre-allocated scratch helpers for VFX pool (zero GC in rAF)
const _vfxMat = new THREE.Matrix4();
const _vfxPos = new THREE.Vector3();
const _vfxQuat = new THREE.Quaternion();
const _vfxScale = new THREE.Vector3();
const _vfxCol = new THREE.Color();
const _skidRight = new THREE.Vector3();

/**
 * Pooled zero-allocation VFX system:
 *  - 1 InstancedMesh draw call for tyre smoke, gravel dust & barrier sparks
 *  - 1 BufferGeometry draw call for ring-buffered dual-tyre skidmarks
 */
export class TrackVfxPool {
  public readonly group = new THREE.Group();
  private readonly maxParticles: number;
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly pPos: Float32Array;
  private readonly pVel: Float32Array;
  private readonly pLife: Float32Array;
  private readonly pMaxLife: Float32Array;
  private readonly pSize: Float32Array;
  private particleCursor = 0;

  private readonly maxSkids: number;
  private readonly skidMesh: THREE.Mesh;
  private readonly skidPositions: Float32Array;
  private readonly skidPosAttr: THREE.BufferAttribute;
  private skidCursor = 0;

  constructor(profile: QualityTierProfile) {
    this.maxParticles = profile.maxParticles;
    this.maxSkids = profile.maxSkidSegments;

    this.pPos = new Float32Array(this.maxParticles * 3);
    this.pVel = new Float32Array(this.maxParticles * 3);
    this.pLife = new Float32Array(this.maxParticles);
    this.pMaxLife = new Float32Array(this.maxParticles);
    this.pSize = new Float32Array(this.maxParticles);

    const pGeo = new THREE.IcosahedronGeometry(0.28, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, this.maxParticles);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    _vfxScale.set(0, 0, 0);
    _vfxMat.compose(_vfxPos.set(0, -500, 0), _vfxQuat, _vfxScale);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particleMesh.setMatrixAt(i, _vfxMat);
      this.particleMesh.setColorAt(i, _vfxCol.set('#D8D8D8'));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.particleMesh.visible = false;
    this.group.add(this.particleMesh);

    // Ring-buffered skidmark quads (2 triangles = 6 vertices per segment)
    this.skidPositions = new Float32Array(this.maxSkids * 6 * 3);
    const skidGeo = new THREE.BufferGeometry();
    this.skidPosAttr = new THREE.BufferAttribute(this.skidPositions, 3);
    this.skidPosAttr.setUsage(THREE.DynamicDrawUsage);
    skidGeo.setAttribute('position', this.skidPosAttr);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x16171a,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.skidMesh = new THREE.Mesh(skidGeo, skidMat);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.visible = false;
    this.group.add(this.skidMesh);
  }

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
    const idx = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % this.maxParticles;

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

    _vfxCol.set(hexColor);
    this.particleMesh.setColorAt(idx, _vfxCol);
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  public addSkidSegment(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    halfWidth = 0.18
  ): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.08 || len > 8) return;

    _skidRight.set(-dz / len, 0, dx / len).multiplyScalar(halfWidth);

    const base = this.skidCursor * 18;
    this.skidCursor = (this.skidCursor + 1) % this.maxSkids;

    const ax = x0 - _skidRight.x;
    const ay = y0 + 0.05;
    const az = z0 - _skidRight.z;
    const bx = x0 + _skidRight.x;
    const by = y0 + 0.05;
    const bz = z0 + _skidRight.z;
    const cx = x1 - _skidRight.x;
    const cy = y1 + 0.05;
    const cz = z1 - _skidRight.z;
    const ddx = x1 + _skidRight.x;
    const ddy = y1 + 0.05;
    const ddz = z1 + _skidRight.z;

    // CCW upward triangles (+Y)
    const p = this.skidPositions;
    p[base] = ax;
    p[base + 1] = ay;
    p[base + 2] = az;
    p[base + 3] = bx;
    p[base + 4] = by;
    p[base + 5] = bz;
    p[base + 6] = cx;
    p[base + 7] = cy;
    p[base + 8] = cz;

    p[base + 9] = bx;
    p[base + 10] = by;
    p[base + 11] = bz;
    p[base + 12] = ddx;
    p[base + 13] = ddy;
    p[base + 14] = ddz;
    p[base + 15] = cx;
    p[base + 16] = cy;
    p[base + 17] = cz;

    this.skidPosAttr.needsUpdate = true;
    this.skidMesh.visible = true;
  }

  public update(dt: number): void {
    let anyActive = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const life = this.pLife[i];
      if (life <= 0) continue;

      anyActive = true;
      const nextLife = life - dt;
      this.pLife[i] = nextLife;

      if (nextLife <= 0) {
        _vfxScale.set(0, 0, 0);
        _vfxMat.compose(_vfxPos.set(0, -500, 0), _vfxQuat, _vfxScale);
        this.particleMesh.setMatrixAt(i, _vfxMat);
        continue;
      }

      const i3 = i * 3;
      this.pPos[i3] += this.pVel[i3] * dt;
      this.pPos[i3 + 1] += this.pVel[i3 + 1] * dt;
      this.pPos[i3 + 2] += this.pVel[i3 + 2] * dt;
      this.pVel[i3 + 1] -= 1.8 * dt;

      const t = 1 - nextLife / Math.max(0.01, this.pMaxLife[i]);
      const sc = this.pSize[i] * (0.65 + t * 1.65) * (1 - t * 0.75);
      _vfxPos.set(this.pPos[i3], this.pPos[i3 + 1], this.pPos[i3 + 2]);
      _vfxScale.set(sc, sc, sc);
      _vfxMat.compose(_vfxPos, _vfxQuat, _vfxScale);
      this.particleMesh.setMatrixAt(i, _vfxMat);
    }

    this.particleMesh.visible = anyActive;
    if (anyActive) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public clear(): void {
    this.pLife.fill(0);
    _vfxScale.set(0, 0, 0);
    _vfxMat.compose(_vfxPos.set(0, -500, 0), _vfxQuat, _vfxScale);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particleMesh.setMatrixAt(i, _vfxMat);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.particleMesh.visible = false;
    this.skidPositions.fill(0);
    this.skidPosAttr.needsUpdate = true;
    this.skidMesh.visible = false;
    this.skidCursor = 0;
  }

  public dispose(): void {
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
  }
}
