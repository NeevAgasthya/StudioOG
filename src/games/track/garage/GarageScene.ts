/**
 * GarageScene — Phase 3 Apple Product-Photography 3D Cyclorama Studio.
 *
 * Features:
 * - Curved seamless infinity cyclorama (warm alabaster in Light mode, matte obsidian in Dark mode)
 * - Procedural overhead softbox studio PMREM environment map for clearcoat paint reflections
 * - Balanced 3-point studio lighting with tight car shadow frustum + contact shadow decal
 * - Silky inertia drag-to-orbit camera + wheel zoom + damped studio camera presets
 * - Live zero-rebuild cosmetic updates (paint, finish, livery stripe, tire compound, rim style)
 * - Optional wheel spin / steering / brake-disc glow preview with zero per-frame allocations
 */

import * as THREE from 'three';
import {
  applyCarCosmeticConfig,
  buildF1Car,
  type CarCosmeticConfig,
  F1_WHEEL_RADIUS_M,
  type F1CarVisual,
  updateF1CarVisual,
} from '../world/F1CarBuilder.ts';
import { probeGpuCapabilities } from '../qualityTiers.ts';

export type GarageThemeMode = 'light' | 'dark';
export type GarageCameraPreset = 'hero' | 'front' | 'side' | 'rear';

export interface GarageSceneOptions {
  readonly container: HTMLElement;
  readonly initialConfig: CarCosmeticConfig;
  readonly initialTheme: GarageThemeMode;
}

const CAMERA_PRESETS: Record<
  GarageCameraPreset,
  { readonly azimuth: number; readonly elevation: number; readonly distance: number }
> = {
  // Car nose faces -Z -> azimuth = Math.PI is dead front, 0 is dead rear
  hero: { azimuth: -Math.PI + 0.66, elevation: 0.27, distance: 6.45 },
  front: { azimuth: Math.PI - 0.24, elevation: 0.21, distance: 5.85 },
  side: { azimuth: -Math.PI * 0.5, elevation: 0.17, distance: 6.45 },
  rear: { azimuth: 0.56, elevation: 0.27, distance: 6.15 },
};

/**
 * Generates a 360-degree seamless studio infinity-cove cyclorama (LatheGeometry bowl
 * sweeping from flat studio floor up a smooth quarter-circle cove to a tall surround wall,
 * ensuring zero backdrop corner seams from any orbit angle).
 */
function createCycloramaGeometry(): THREE.BufferGeometry {
  const flatRadius = 11.5;
  const coveRadius = 6.2;
  const wallTopY = 15.0;
  const coveSteps = 18;
  const radialSegs = 48;

  // Profile ordered Top -> Cove -> Floor -> Center so FrontSide normals face UP and INWARD
  const points: THREE.Vector2[] = [];
  points.push(new THREE.Vector2(flatRadius + coveRadius, wallTopY));
  points.push(new THREE.Vector2(flatRadius + coveRadius, coveRadius));

  for (let i = 1; i <= coveSteps; i++) {
    const t = (i / coveSteps) * (Math.PI * 0.5);
    const r = flatRadius + Math.cos(t) * coveRadius;
    const y = coveRadius - Math.sin(t) * coveRadius;
    points.push(new THREE.Vector2(r, y));
  }

  points.push(new THREE.Vector2(flatRadius * 0.55, 0));
  points.push(new THREE.Vector2(0.001, 0));

  const geo = new THREE.LatheGeometry(points, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Bakes a lightweight overhead studio softbox environment map via PMREMGenerator
 * so the F1 car's clearcoat reflects crisp architectural light strips.
 */
function bakeStudioSoftboxEnv(
  renderer: THREE.WebGLRenderer,
  theme: GarageThemeMode
): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const isDark = theme === 'dark';
  envScene.background = new THREE.Color(isDark ? '#14161B' : '#E2E4E8');

  const panelGeos: THREE.BufferGeometry[] = [];
  const panelMats: THREE.Material[] = [];

  const addSoftbox = (
    w: number,
    h: number,
    pos: readonly [number, number, number],
    rot: readonly [number, number, number],
    hex: string,
    intensity: number
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(hex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(mesh);
    panelGeos.push(geo);
    panelMats.push(mat);
  };

  // Primary overhead elongated automotive studio softbox
  addSoftbox(
    4.5,
    12,
    [0, 8.5, 0],
    [Math.PI / 2, 0, 0],
    '#FFFDF9',
    isDark ? 3.2 : 2.8
  );
  // Left & Right side grazing light strips (carve sidepod contours)
  addSoftbox(
    11,
    2.4,
    [-9, 3.6, 0.5],
    [0, Math.PI / 2, 0],
    isDark ? '#DCE6F5' : '#FFFFFF',
    isDark ? 2.1 : 1.9
  );
  addSoftbox(
    11,
    2.4,
    [9, 3.8, -0.5],
    [0, -Math.PI / 2, 0],
    '#FFF5E8',
    isDark ? 1.8 : 1.7
  );
  // Subtle rear studio bounce strip
  addSoftbox(
    10,
    3,
    [0, 3.5, -9],
    [0, 0, 0],
    isDark ? '#9BA6B8' : '#F4F5F7',
    isDark ? 1.4 : 1.35
  );
  // Floor studio bounce plane
  addSoftbox(
    18,
    18,
    [0, -3.5, 0],
    [-Math.PI / 2, 0, 0],
    isDark ? '#1B1E24' : '#D6D8DD',
    0.85
  );

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  for (const g of panelGeos) g.dispose();
  for (const m of panelMats) m.dispose();
  return rt;
}

// Pre-allocated scratch arrays for zero-GC animation tick
const _garageSteer = [0, 0, 0, 0];
const _garageSpin = [0, 0, 0, 0];
const _garageComp = [0.35, 0.35, 0.35, 0.35];

export class GarageScene {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;
  private readonly reducedMotion: boolean;

  private readonly cycloramaMat: THREE.MeshStandardMaterial;
  private readonly cycloramaMesh: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly ringMesh: THREE.Mesh;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;

  private envTarget: THREE.WebGLRenderTarget;
  private readonly car: F1CarVisual;

  private theme: GarageThemeMode;
  private disposed = false;
  private frameId = 0;
  private lastPerfMs = performance.now();

  // Inertia orbit camera state
  private azimuth = CAMERA_PRESETS.hero.azimuth;
  private elevation = CAMERA_PRESETS.hero.elevation;
  private distance = CAMERA_PRESETS.hero.distance;
  private targetAzimuth = CAMERA_PRESETS.hero.azimuth;
  private targetElevation = CAMERA_PRESETS.hero.elevation;
  private targetDistance = CAMERA_PRESETS.hero.distance;
  private azimuthVel = 0;
  private elevationVel = 0;
  private presetTransitionActive = false;

  // Pointer drag tracking
  private dragging = false;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastInteractMs = 0;

  // Interactive preview controls
  private brakePreview = false;
  private wheelSpinPreview = false;
  private wheelSpinPhase = 0;
  private previewTimeSec = 0;

  private readonly resizeObserver: ResizeObserver;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;
  private readonly onWheelBound: (e: WheelEvent) => void;

  constructor(options: GarageSceneOptions) {
    this.container = options.container;
    this.theme = options.initialTheme;
    const probe = probeGpuCapabilities();
    this.isSoftwareGl = probe.isSoftwareGl;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1.0 : Math.min(window.devicePixelRatio || 1, 2.0)
    );
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.style.cursor = 'grab';
    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.15, 120);

    // 1. Baked studio softbox PMREM environment reflections
    this.envTarget = bakeStudioSoftboxEnv(this.renderer, this.theme);
    this.scene.environment = this.envTarget.texture;

    // 2. Curved Infinity Cyclorama Studio Backdrop
    const cycloGeo = createCycloramaGeometry();
    this.cycloramaMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ECEBE6'),
      roughness: 0.92,
      metalness: 0.0,
    });
    this.cycloramaMesh = new THREE.Mesh(cycloGeo, this.cycloramaMat);
    this.cycloramaMesh.name = 'StudioCyclorama';
    this.cycloramaMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(this.cycloramaMesh);

    // Subtle hairline turntable staging ring on floor
    const ringGeo = new THREE.RingGeometry(2.96, 2.985, 72);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#1D1D1F'),
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.position.y = 0.008;
    this.scene.add(this.ringMesh);

    // 3. Balanced 3-Point Studio Lighting Rig
    this.keyLight = new THREE.DirectionalLight('#FFFBF4', 2.45);
    this.keyLight.position.set(4.5, 8.2, 4.8);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 22;
    this.keyLight.shadow.camera.left = -4.2;
    this.keyLight.shadow.camera.right = 4.2;
    this.keyLight.shadow.camera.top = 4.2;
    this.keyLight.shadow.camera.bottom = -4.2;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.hemiLight = new THREE.HemisphereLight('#F7F9FC', '#D9D7D2', 1.15);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight('#EBF2FF', 1.15);
    this.rimLight.position.set(-5.2, 3.6, -5.8);
    this.scene.add(this.rimLight);

    // 4. Sculpted PolyTrack+ F1 Car Hero Model
    this.car = buildF1Car(options.initialConfig, {
      castShadows: !this.isSoftwareGl,
      isSoftwareGl: this.isSoftwareGl,
      forceContactShadow: true,
      tryGlbOverride: true,
    });
    // Orient nose pointing slightly toward front-left of studio camera
    this.car.root.position.set(0, 0, 0.14);
    this.scene.add(this.car.root);

    this.applyThemePalette(this.theme);
    this.updateCameraTransform();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind pointer & wheel inertia orbit listeners
    const dom = this.renderer.domElement;
    this.onPointerDownBound = (e: PointerEvent) => this.handlePointerDown(e);
    this.onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
    this.onPointerUpBound = (e: PointerEvent) => this.handlePointerUp(e);
    this.onWheelBound = (e: WheelEvent) => this.handleWheel(e);

    dom.addEventListener('pointerdown', this.onPointerDownBound);
    dom.addEventListener('pointermove', this.onPointerMoveBound);
    dom.addEventListener('pointerup', this.onPointerUpBound);
    dom.addEventListener('pointercancel', this.onPointerUpBound);
    dom.addEventListener('wheel', this.onWheelBound, { passive: false });

    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed) return;
      const rw = Math.max(320, this.container.clientWidth);
      const rh = Math.max(240, this.container.clientHeight);
      this.camera.aspect = rw / rh;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(rw, rh);
    });
    this.resizeObserver.observe(this.container);

    this.frameId = requestAnimationFrame(() => this.tick());
  }

  private applyThemePalette(mode: GarageThemeMode): void {
    const isDark = mode === 'dark';
    const bgHex = isDark ? '#0D0E12' : '#ECEBE6';
    const cycloHex = isDark ? '#14161B' : '#EFECE7';

    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.Fog(bgHex, 14, 34);
    this.cycloramaMat.color.set(cycloHex);
    this.cycloramaMat.roughness = isDark ? 0.86 : 0.93;

    this.ringMat.color.set(isDark ? '#F5F5F7' : '#1D1D1F');
    this.ringMat.opacity = isDark ? 0.14 : 0.11;

    this.keyLight.intensity = isDark ? 2.65 : 2.35;
    this.hemiLight.color.set(isDark ? '#DCE6F5' : '#FAFBFD');
    this.hemiLight.groundColor.set(isDark ? '#181A20' : '#D5D2CB');
    this.hemiLight.intensity = isDark ? 0.72 : 1.18;
    this.rimLight.intensity = isDark ? 1.65 : 1.05;
    this.renderer.toneMappingExposure = isDark ? 1.12 : 1.05;
  }

  public setTheme(mode: GarageThemeMode): void {
    if (this.disposed || this.theme === mode) return;
    this.theme = mode;
    this.applyThemePalette(mode);
    const nextEnv = bakeStudioSoftboxEnv(this.renderer, mode);
    this.scene.environment = nextEnv.texture;
    this.envTarget.dispose();
    this.envTarget = nextEnv;
  }

  public setCosmeticConfig(config: CarCosmeticConfig): void {
    if (this.disposed) return;
    applyCarCosmeticConfig(this.car, config);
  }

  public setCameraPreset(preset: GarageCameraPreset): void {
    const p = CAMERA_PRESETS[preset];
    this.targetAzimuth = p.azimuth;
    this.targetElevation = p.elevation;
    this.targetDistance = p.distance;
    this.azimuthVel = 0;
    this.elevationVel = 0;
    this.presetTransitionActive = true;
    this.lastInteractMs = performance.now();
  }

  public setBrakePreview(enabled: boolean): void {
    this.brakePreview = enabled;
  }

  public setWheelSpinPreview(enabled: boolean): void {
    this.wheelSpinPreview = enabled;
  }

  public getTelemetry(): {
    readonly carTriangles: number;
    readonly drawCalls: number;
    readonly paintId: string;
    readonly finish: string;
    readonly stripeStyle: string;
    readonly tireCompound: string;
    readonly rimStyle: string;
    readonly theme: GarageThemeMode;
  } {
    return {
      carTriangles: this.car.triangleCount,
      drawCalls: this.renderer.info.render.calls,
      paintId: this.car.activeConfig.paintId,
      finish: this.car.activeConfig.finish,
      stripeStyle: this.car.activeConfig.stripeStyle,
      tireCompound: this.car.activeConfig.tireCompound,
      rimStyle: this.car.activeConfig.rimStyle,
      theme: this.theme,
    };
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.dragging = true;
    this.activePointerId = e.pointerId;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.presetTransitionActive = false;
    this.azimuthVel = 0;
    this.elevationVel = 0;
    this.lastInteractMs = performance.now();
    this.renderer.domElement.style.cursor = 'grabbing';
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.dragging || e.pointerId !== this.activePointerId) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const sens = 0.0068;
    const dAz = -dx * sens;
    const dEl = dy * sens * 0.72;

    this.azimuth += dAz;
    this.elevation = THREE.MathUtils.clamp(this.elevation + dEl, 0.1, 1.12);
    this.targetAzimuth = this.azimuth;
    this.targetElevation = this.elevation;

    this.azimuthVel = dAz * 48;
    this.elevationVel = dEl * 48;
    this.lastInteractMs = performance.now();
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.pointerId !== this.activePointerId) return;
    this.dragging = false;
    this.activePointerId = null;
    this.renderer.domElement.style.cursor = 'grab';
    try {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    this.presetTransitionActive = false;
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance + e.deltaY * 0.0032,
      3.6,
      8.2
    );
    this.lastInteractMs = performance.now();
  }

  private updateCameraTransform(): void {
    const cosEl = Math.cos(this.elevation);
    const x = Math.sin(this.azimuth) * cosEl * this.distance;
    const y = 0.34 + Math.sin(this.elevation) * this.distance;
    const z = Math.cos(this.azimuth) * cosEl * this.distance;
    this.camera.position.set(x, y, z);
    this.camera.lookAt(0, 0.24, -0.06);
  }

  private tick(): void {
    if (this.disposed) return;

    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastPerfMs) / 1000));
    this.lastPerfMs = nowMs;
    this.previewTimeSec += dt;

    // 1. Inertia Orbit & Camera Preset Damping
    if (this.presetTransitionActive) {
      const k = 1 - Math.exp(-7.5 * dt);
      // Shortest-angle azimuth interpolation
      const deltaAz =
        Math.atan2(
          Math.sin(this.targetAzimuth - this.azimuth),
          Math.cos(this.targetAzimuth - this.azimuth)
        );
      this.azimuth += deltaAz * k;
      this.elevation += (this.targetElevation - this.elevation) * k;
      this.distance += (this.targetDistance - this.distance) * k;
      if (
        Math.abs(deltaAz) < 0.002 &&
        Math.abs(this.targetElevation - this.elevation) < 0.002 &&
        Math.abs(this.targetDistance - this.distance) < 0.005
      ) {
        this.presetTransitionActive = false;
      }
    } else if (!this.dragging) {
      // Smooth inertia decay after pointer release
      const friction = Math.exp(-6.2 * dt);
      this.azimuth += this.azimuthVel * dt;
      this.elevation = THREE.MathUtils.clamp(
        this.elevation + this.elevationVel * dt,
        0.1,
        1.12
      );
      this.azimuthVel *= friction;
      this.elevationVel *= friction;

      // Subtle studio turntable showcase drift when idle on GPU devices
      const idleSec = (nowMs - this.lastInteractMs) / 1000;
      if (
        !this.isSoftwareGl &&
        !this.reducedMotion &&
        idleSec > 3.2 &&
        Math.abs(this.azimuthVel) < 0.01
      ) {
        this.azimuth += 0.14 * dt;
      }
      this.distance += (this.targetDistance - this.distance) * (1 - Math.exp(-9 * dt));
    } else {
      this.distance += (this.targetDistance - this.distance) * (1 - Math.exp(-10 * dt));
    }

    this.updateCameraTransform();

    // 2. Car Visual Preview Animation (exact v / wheelRadius spin, steering sweep, brake glow)
    const previewSpeedMps = this.wheelSpinPreview ? 26 : 0;
    if (this.wheelSpinPreview) {
      this.wheelSpinPhase += (previewSpeedMps / F1_WHEEL_RADIUS_M) * dt;
    }
    const steerAngle = this.wheelSpinPreview
      ? Math.sin(this.previewTimeSec * 1.35) * 0.28
      : -0.18;

    _garageSteer[0] = steerAngle;
    _garageSteer[1] = steerAngle;
    _garageSteer[2] = 0;
    _garageSteer[3] = 0;
    _garageSpin[0] = -this.wheelSpinPhase;
    _garageSpin[1] = -this.wheelSpinPhase;
    _garageSpin[2] = -this.wheelSpinPhase;
    _garageSpin[3] = -this.wheelSpinPhase;

    updateF1CarVisual(this.car, {
      wheelSteerRad: _garageSteer,
      wheelSpinRad: _garageSpin,
      wheelCompression: _garageComp,
      braking: this.brakePreview,
      brakeForce: this.brakePreview ? 1.0 : 0.0,
      boosting: false,
      speedMps: this.brakePreview ? 52 : previewSpeedMps,
      pitchRad: this.brakePreview ? -0.024 : 0,
      rollRad: this.wheelSpinPreview ? -steerAngle * 0.05 : 0,
      dt,
    });

    this.renderer.render(this.scene, this.camera);

    // Software WebGL frame pacing (never starve headless Chromium)
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync
        ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
        : null;
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync && gl.deleteSync) gl.deleteSync(sync);
          return;
        }
        const st =
          sync && gl.getSyncParameter
            ? gl.getSyncParameter(sync, gl.SYNC_STATUS)
            : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 8);
        } else {
          if (sync && gl.deleteSync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => {
            if (!this.disposed) {
              this.frameId = requestAnimationFrame(() => this.tick());
            }
          }, 85);
        }
      };
      this.frameId = window.setTimeout(poll, 8);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDownBound);
    dom.removeEventListener('pointermove', this.onPointerMoveBound);
    dom.removeEventListener('pointerup', this.onPointerUpBound);
    dom.removeEventListener('pointercancel', this.onPointerUpBound);
    dom.removeEventListener('wheel', this.onWheelBound);

    this.resizeObserver.disconnect();
    this.car.dispose();
    this.cycloramaMesh.geometry.dispose();
    this.cycloramaMat.dispose();
    this.ringMesh.geometry.dispose();
    this.ringMat.dispose();
    this.envTarget.dispose();
    this.renderer.dispose();
  }
}
