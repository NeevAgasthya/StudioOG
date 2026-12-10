import * as THREE from 'three';
import type { DetectiveWardrobeConfig } from '../../../shared/protocol.ts';
import { createMonsoonNightEnvScene } from '../engine/BureauEngine.ts';
import {
  applyBakedVertexAO,
  OBSIDIAN_FORENSIC_PALETTE,
} from '../engine/ProceduralMaterials.ts';
import { AvatarAnimator } from './AvatarAnimator.ts';
import { DetectiveAvatar } from './DetectiveAvatar.ts';

export type WardrobePreviewPose =
  | 'idle'
  | 'walk_stride'
  | 'voice_check'
  | 'inspect_clue';
export type WardrobeCameraFocus = 'full_body' | 'portrait';

/**
 * 3D Wardrobe Studio Scene (`WardrobeScene.ts`) for Bureau 13.
 * Features a warm tungsten-lit Bureau 13 dressing mirror & teak turntable podium,
 * soft radial contact shadow, smooth inertia drag-to-orbit camera, and live
 * procedural `DetectiveAvatar` + `AvatarAnimator`.
 */
export class WardrobeScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly turntableGroup: THREE.Group;
  public readonly avatar: DetectiveAvatar;
  public readonly animator: AvatarAnimator;

  private renderer: THREE.WebGLRenderer | null = null;
  private pmremTarget: THREE.WebGLRenderTarget | null = null;
  private readonly contactShadowTex: THREE.DataTexture;
  private readonly podiumMats: THREE.Material[] = [];
  private readonly podiumGeos: THREE.BufferGeometry[] = [];

  // Inertia orbit turntable state
  private turntableYawRad = 0.28;
  private orbitAngularVelRad = 0;
  private cameraFocus: WardrobeCameraFocus = 'full_body';
  private previewPose: WardrobePreviewPose = 'idle';
  private currentCameraY = 1.08;
  private currentCameraZ = 2.45;
  private currentLookAtY = 0.96;

  constructor(initialConfig: DetectiveWardrobeConfig) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(
      OBSIDIAN_FORENSIC_PALETTE.monsoonBlack
    );
    this.scene.fog = new THREE.FogExp2(
      OBSIDIAN_FORENSIC_PALETTE.monsoonBlack,
      0.065
    );

    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 24);
    this.camera.position.set(0, this.currentCameraY, this.currentCameraZ);
    this.camera.lookAt(0, this.currentLookAtY, 0);

    // 1. Lighting: Warm Tungsten Key (1 shadow-casting light) + Slate Rim + Subtle Fill
    const hemiFill = new THREE.HemisphereLight('#3E484E', '#171310', 0.85);
    this.scene.add(hemiFill);

    const keySpot = new THREE.SpotLight(
      OBSIDIAN_FORENSIC_PALETTE.warmTungsten,
      26,
      14,
      0.68,
      0.55,
      1.3
    );
    keySpot.position.set(1.45, 2.85, 2.35);
    keySpot.target.position.set(0, 0.95, 0);
    keySpot.castShadow = true;
    keySpot.shadow.mapSize.set(1024, 1024);
    keySpot.shadow.camera.near = 0.5;
    keySpot.shadow.camera.far = 10;
    keySpot.shadow.bias = -0.0005;
    this.scene.add(keySpot, keySpot.target);

    const rimLight = new THREE.DirectionalLight(
      OBSIDIAN_FORENSIC_PALETTE.weatheredRailwayTile,
      1.35
    );
    rimLight.position.set(-1.8, 2.1, -1.9);
    rimLight.castShadow = false;
    this.scene.add(rimLight);

    // 2. Bureau 13 Dressing Mirror & Teak Turntable Podium
    this.turntableGroup = new THREE.Group();
    this.turntableGroup.name = 'BureauWardrobeTurntable';
    this.turntableGroup.rotation.y = this.turntableYawRad;
    this.scene.add(this.turntableGroup);

    const teakMat = new THREE.MeshStandardMaterial({
      color: OBSIDIAN_FORENSIC_PALETTE.teakFloorboard,
      roughness: 0.65,
      metalness: 0.08,
      vertexColors: true,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: OBSIDIAN_FORENSIC_PALETTE.warmTungsten,
      roughness: 0.32,
      metalness: 0.82,
    });
    const mirrorFrameMat = new THREE.MeshStandardMaterial({
      color: OBSIDIAN_FORENSIC_PALETTE.matteCharcoal,
      roughness: 0.72,
      metalness: 0.15,
    });
    const mirrorGlassMat = new THREE.MeshStandardMaterial({
      color: '#1C2226',
      roughness: 0.12,
      metalness: 0.75,
    });
    this.podiumMats.push(teakMat, brassMat, mirrorFrameMat, mirrorGlassMat);

    const podiumGeo = new THREE.CylinderGeometry(0.76, 0.84, 0.12, 28);
    applyBakedVertexAO(podiumGeo);
    const podiumMesh = new THREE.Mesh(podiumGeo, teakMat);
    podiumMesh.position.set(0, -0.06, 0);
    podiumMesh.receiveShadow = true;
    this.turntableGroup.add(podiumMesh);
    this.podiumGeos.push(podiumGeo);

    const brassRimGeo = new THREE.TorusGeometry(0.77, 0.014, 8, 32);
    brassRimGeo.rotateX(Math.PI * 0.5);
    const brassRimMesh = new THREE.Mesh(brassRimGeo, brassMat);
    brassRimMesh.position.set(0, -0.005, 0);
    this.turntableGroup.add(brassRimMesh);
    this.podiumGeos.push(brassRimGeo);

    // Colonial Dressing Mirror Backdrop behind turntable
    const mirrorFrameGeo = new THREE.BoxGeometry(1.38, 2.24, 0.08);
    const mirrorFrameMesh = new THREE.Mesh(mirrorFrameGeo, mirrorFrameMat);
    mirrorFrameMesh.position.set(0, 1.05, -1.08);
    this.scene.add(mirrorFrameMesh);
    this.podiumGeos.push(mirrorFrameGeo);

    const mirrorGlassGeo = new THREE.BoxGeometry(1.22, 2.08, 0.02);
    const mirrorGlassMesh = new THREE.Mesh(mirrorGlassGeo, mirrorGlassMat);
    mirrorGlassMesh.position.set(0, 1.05, -1.035);
    this.scene.add(mirrorGlassMesh);
    this.podiumGeos.push(mirrorGlassGeo);

    // 3. Soft Radial Contact Shadow Disc beneath Detective's Shoes
    this.contactShadowTex = this.buildRadialContactShadowTexture(128);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const shadowGeo = new THREE.PlaneGeometry(0.92, 0.92);
    shadowGeo.rotateX(-Math.PI * 0.5);
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.position.set(0, 0.003, 0);
    this.turntableGroup.add(shadowDisc);
    this.podiumMats.push(shadowMat);
    this.podiumGeos.push(shadowGeo);

    // 4. Stylized Detective Avatar & Procedural Animator
    this.avatar = new DetectiveAvatar(initialConfig);
    this.turntableGroup.add(this.avatar.root);
    this.animator = new AvatarAnimator(this.avatar.joints);
  }

  private buildRadialContactShadowTexture(size: number): THREE.DataTexture {
    const data = new Uint8Array(size * size * 4);
    const half = size * 0.5;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x - half) / half;
        const dy = (y - half) / half;
        const r = Math.min(1, Math.hypot(dx, dy));
        const alpha = Math.pow(1 - r, 2.2);
        const idx = (y * size + x) * 4;
        data[idx] = 9;
        data[idx + 1] = 9;
        data[idx + 2] = 11;
        data[idx + 3] = Math.round(alpha * 220);
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }

  public mountCanvas(
    canvas: HTMLCanvasElement,
    width: number,
    height: number
  ): void {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const dpr =
      typeof window !== 'undefined'
        ? Math.min(window.devicePixelRatio || 1, 1.5)
        : 1;
    renderer.setPixelRatio(dpr);
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileCubemapShader();
    const envScene = createMonsoonNightEnvScene();
    this.pmremTarget = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.pmremTarget.texture;
    this.scene.environmentIntensity = 0.72;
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
    this.renderer?.setSize(w, h, false);
  }

  public applyOrbitDrag(deltaX: number): void {
    const deltaRad = deltaX * 0.0085;
    this.turntableYawRad += deltaRad;
    this.orbitAngularVelRad = deltaRad * 42;
  }

  public setCameraFocus(focus: WardrobeCameraFocus): void {
    this.cameraFocus = focus;
  }

  public getCameraFocus(): WardrobeCameraFocus {
    return this.cameraFocus;
  }

  public setPreviewPose(pose: WardrobePreviewPose): void {
    this.previewPose = pose;
  }

  public getPreviewPose(): WardrobePreviewPose {
    return this.previewPose;
  }

  public updateConfig(config: DetectiveWardrobeConfig): void {
    this.avatar.applyWardrobeConfig(config);
  }

  public stepAndRender(dtSec: number, reducedMotion = false): void {
    const dt = Math.max(0.001, Math.min(0.1, dtSec));

    // Smooth inertia turntable damping
    this.turntableYawRad += this.orbitAngularVelRad * dt;
    this.orbitAngularVelRad *= Math.exp(-5.5 * dt);
    this.turntableGroup.rotation.y = this.turntableYawRad;

    // Smooth camera focus transition (full body vs portrait close-up for hair/eyewear)
    const targetCamY = this.cameraFocus === 'portrait' ? 1.44 : 1.06;
    const targetCamZ = this.cameraFocus === 'portrait' ? 1.38 : 2.42;
    const targetLookY = this.cameraFocus === 'portrait' ? 1.42 : 0.94;
    const camLerp = 1 - Math.exp(-8.5 * dt);

    this.currentCameraY += (targetCamY - this.currentCameraY) * camLerp;
    this.currentCameraZ += (targetCamZ - this.currentCameraZ) * camLerp;
    this.currentLookAtY += (targetLookY - this.currentLookAtY) * camLerp;

    this.camera.position.set(0, this.currentCameraY, this.currentCameraZ);
    this.camera.lookAt(0, this.currentLookAtY, 0);

    // Step procedural character animation for the selected preview pose
    const speedMps = this.previewPose === 'walk_stride' ? 3.2 : 0;
    const voiceVol = this.previewPose === 'voice_check' ? 0.78 : 0;
    const subtleLookYaw = Math.sin(-this.turntableYawRad) * 0.35;
    const gesturePose =
      this.previewPose === 'inspect_clue'
        ? 'studying_board'
        : this.previewPose === 'voice_check'
          ? 'conversing'
          : 'default';

    this.animator.update({
      dtSec: dt,
      horizontalSpeedMps: speedMps,
      crouching: false,
      sprinting: false,
      lookYawOffsetRad: subtleLookYaw,
      lookPitchRad: 0.04,
      aimingTool: this.previewPose !== 'walk_stride',
      heldTool: this.avatar.getConfig().heldTool,
      gesturePose,
      voiceVolume01: voiceVol,
      reducedMotion,
    });

    this.renderer?.render(this.scene, this.camera);
  }

  public getTurntableYawRad(): number {
    return this.turntableYawRad;
  }

  public dispose(): void {
    this.pmremTarget?.dispose();
    this.pmremTarget = null;
    this.contactShadowTex.dispose();
    for (const g of this.podiumGeos) g.dispose();
    for (const m of this.podiumMats) m.dispose();
    this.avatar.dispose();
    this.renderer?.dispose();
    this.renderer = null;
  }
}
