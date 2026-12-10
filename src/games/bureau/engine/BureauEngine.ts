import * as THREE from 'three';
import {
  OBSIDIAN_FORENSIC_PALETTE,
  ProceduralMaterialFactory,
} from './ProceduralMaterials.ts';

export type BureauQualityTier = 'low' | 'medium' | 'high';

export interface BureauQualityProfile {
  readonly tier: BureauQualityTier;
  readonly dprCap: number;
  readonly shadowMapSize: 1024 | 2048;
  readonly particleScale: number;
  readonly maxDrawCalls: number;
}

export const BUREAU_QUALITY_PROFILES: Readonly<
  Record<BureauQualityTier, BureauQualityProfile>
> = {
  low: {
    tier: 'low',
    dprCap: 1.0,
    shadowMapSize: 1024,
    particleScale: 0.4,
    maxDrawCalls: 55,
  },
  medium: {
    tier: 'medium',
    dprCap: 1.25,
    shadowMapSize: 1024,
    particleScale: 0.75,
    maxDrawCalls: 55,
  },
  high: {
    tier: 'high',
    dprCap: 1.5,
    shadowMapSize: 2048,
    particleScale: 1.0,
    maxDrawCalls: 55,
  },
};

export function detectBureauQualityTier(options?: {
  readonly rendererString?: string;
  readonly viewportMinSidePx?: number;
  readonly hardwareConcurrency?: number;
  readonly isTouchDevice?: boolean;
}): BureauQualityProfile {
  const rendererStr = (options?.rendererString ?? '').toLowerCase();
  const minSide =
    options?.viewportMinSidePx ??
    (typeof window !== 'undefined'
      ? Math.min(window.innerWidth, window.innerHeight)
      : 900);
  const cores =
    options?.hardwareConcurrency ??
    (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 8);
  const isMobile =
    options?.isTouchDevice ??
    (minSide < 640 ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1));

  if (
    rendererStr.includes('swiftshader') ||
    rendererStr.includes('llvmpipe') ||
    rendererStr.includes('software') ||
    (isMobile && cores <= 4)
  ) {
    return BUREAU_QUALITY_PROFILES.low;
  }

  if (
    isMobile ||
    rendererStr.includes('intel') ||
    rendererStr.includes('iris') ||
    cores < 8
  ) {
    return BUREAU_QUALITY_PROFILES.medium;
  }

  return BUREAU_QUALITY_PROFILES.high;
}

/**
 * Counts how many shadow-casting lights are currently active in a scene.
 * Strictly enforced to `<= 1` active shadow-casting light per room.
 */
export function countActiveShadowCastingLights(root: THREE.Object3D): number {
  let count = 0;
  root.traverseVisible((obj) => {
    if (obj instanceof THREE.Light && obj.castShadow) {
      count += 1;
    }
  });
  return count;
}

/**
 * Counts visible renderable mesh draw calls in a room hierarchy (`<= 55` budget).
 */
export function countActiveMeshDrawCalls(root: THREE.Object3D): number {
  let count = 0;
  root.traverseVisible((obj) => {
    if (obj instanceof THREE.Mesh) {
      count += 1;
    }
  });
  return count;
}

/**
 * Builds a dark monsoon-night procedural environment scene for `PMREMGenerator`
 * (or fallback equirectangular reflection texture in headless environments).
 */
export function createMonsoonNightEnvScene(): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(OBSIDIAN_FORENSIC_PALETTE.monsoonBlack);

  // Subtle warm tungsten horizon glow + cool railway slate zenith bounce
  const domeGeo = new THREE.SphereGeometry(20, 16, 12);
  const pos = domeGeo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 20;
    const t = Math.max(0, Math.min(1, (y + 1) * 0.5));
    // Lower hemisphere dark charcoal, horizon subtle warm tungsten bounce, zenith monsoon slate
    const r = 0.04 + (1 - Math.abs(y)) * 0.14;
    const g = 0.04 + (1 - Math.abs(y)) * 0.11 + t * 0.03;
    const b = 0.05 + t * 0.06;
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const domeMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));
  return envScene;
}

export const BUREAU_TONE_MAPPING_EXPOSURE = 1.05;
export const BUREAU_FOG_COLOR_HEX = OBSIDIAN_FORENSIC_PALETTE.monsoonBlack;
export const BUREAU_FOG_DENSITY = 0.045;

/**
 * Imperative 3D Engine for Bureau 13: Case 01 — The Exposure.
 * Configures WebGL2, `ACESFilmicToneMapping` (`1.05`), `THREE.PCFShadowMap`,
 * `THREE.FogExp2('#09090B', 0.045)`, pre-baked `PMREMGenerator` reflections,
 * and strictly 1 active shadow-casting light per room.
 */
export class BureauEngine {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly materialFactory: ProceduralMaterialFactory;
  public readonly roomShadowLight: THREE.SpotLight;
  public readonly ambientFillLight: THREE.HemisphereLight;

  private renderer: THREE.WebGLRenderer | null = null;
  private pmremTarget: THREE.WebGLRenderTarget | null = null;
  private qualityProfile: BureauQualityProfile;

  constructor(qualityOverride?: BureauQualityTier) {
    this.qualityProfile = qualityOverride
      ? BUREAU_QUALITY_PROFILES[qualityOverride]
      : detectBureauQualityTier();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BUREAU_FOG_COLOR_HEX);
    this.scene.fog = new THREE.FogExp2(BUREAU_FOG_COLOR_HEX, BUREAU_FOG_DENSITY);

    this.camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.1, 48);

    this.materialFactory = new ProceduralMaterialFactory(512);

    // Subtle non-shadowing monsoon bounce fill
    this.ambientFillLight = new THREE.HemisphereLight(
      '#3A444A',
      '#12100E',
      0.55
    );
    this.ambientFillLight.castShadow = false;
    this.scene.add(this.ambientFillLight);

    // Strictly ONE active shadow-casting light per room (Warm Tungsten 2700K)
    this.roomShadowLight = new THREE.SpotLight(
      OBSIDIAN_FORENSIC_PALETTE.warmTungsten,
      28,
      20,
      0.78,
      0.55,
      1.4
    );
    this.roomShadowLight.position.set(0, 3.35, 0.2);
    this.roomShadowLight.target.position.set(0, 0, 0.2);
    this.roomShadowLight.castShadow = true;
    this.roomShadowLight.shadow.mapSize.set(
      this.qualityProfile.shadowMapSize,
      this.qualityProfile.shadowMapSize
    );
    this.roomShadowLight.shadow.camera.near = 0.4;
    this.roomShadowLight.shadow.camera.far = 16;
    this.roomShadowLight.shadow.bias = -0.0006;
    this.scene.add(this.roomShadowLight);
    this.scene.add(this.roomShadowLight.target);
  }

  public getQualityProfile(): BureauQualityProfile {
    return this.qualityProfile;
  }

  public setQualityTier(tier: BureauQualityTier): void {
    this.qualityProfile = BUREAU_QUALITY_PROFILES[tier];
    this.roomShadowLight.shadow.mapSize.set(
      this.qualityProfile.shadowMapSize,
      this.qualityProfile.shadowMapSize
    );
    this.roomShadowLight.shadow.map?.dispose();
    this.roomShadowLight.shadow.map = null;

    if (this.renderer && typeof window !== 'undefined') {
      const effectiveDpr = Math.min(
        window.devicePixelRatio || 1,
        this.qualityProfile.dprCap
      );
      this.renderer.setPixelRatio(effectiveDpr);
    }
  }

  /**
   * Attaches a WebGL2 renderer to a DOM canvas and pre-bakes the dark monsoon-night
   * `PMREMGenerator` environment cubemap.
   */
  public mountCanvas(canvas: HTMLCanvasElement, width: number, height: number): void {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.qualityProfile.tier !== 'low',
      powerPreference: 'high-performance',
    });

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = BUREAU_TONE_MAPPING_EXPOSURE;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap; // Strictly PCFShadowMap, never deprecated PCFSoftShadowMap

    const rawDpr =
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const isMobile =
      typeof window !== 'undefined' &&
      (Math.min(window.innerWidth, window.innerHeight) < 640 ||
        navigator.maxTouchPoints > 1);
    const maxCap = Math.min(this.qualityProfile.dprCap, isMobile ? 1.25 : 1.5);
    renderer.setPixelRatio(Math.min(rawDpr, maxCap));
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);

    // Pre-bake dark monsoon-night PMREMGenerator environment cubemap
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileCubemapShader();
    const envScene = createMonsoonNightEnvScene();
    this.pmremTarget = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.pmremTarget.texture;
    this.scene.environmentIntensity = 0.65;
    pmrem.dispose();
    envScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (obj.material instanceof THREE.Material) obj.material.dispose();
      }
    });

    this.renderer = renderer;
    this.resize(width, height);
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.renderer) {
      this.renderer.setSize(w, h, false);
    }
  }

  public getRenderer(): THREE.WebGLRenderer | null {
    return this.renderer;
  }

  public render(): void {
    if (this.renderer) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  /**
   * Explicitly disposes all geometries, non-shared materials, and custom textures on a room group
   * when transitioning rooms, preventing GPU memory leaks while keeping cached factory materials intact.
   */
  public static disposeRoomHierarchy(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material)
          ? obj.material
          : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.Material) {
            if (m.userData?.sharedFactoryMaterial === true) {
              continue;
            }
            const texRecord = m as unknown as Record<string, unknown>;
            for (const key of [
              'map',
              'roughnessMap',
              'bumpMap',
              'normalMap',
              'emissiveMap',
              'alphaMap',
            ]) {
              const maybeTex = texRecord[key];
              if (
                maybeTex instanceof THREE.Texture &&
                maybeTex.userData?.sharedFactoryTexture !== true
              ) {
                maybeTex.dispose();
              }
            }
            m.dispose();
          }
        }
      }
    });
  }

  public dispose(): void {
    this.pmremTarget?.dispose();
    this.pmremTarget = null;
    this.materialFactory.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}
