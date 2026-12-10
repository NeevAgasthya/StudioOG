import * as THREE from 'three';

export const FLASHLIGHT_CONFIG = {
  colorHex: '#FFF3DC',
  distanceM: 22,
  angleRad: 0.42,
  penumbra: 0.65,
  intensityOn: 18,
  coneLengthM: 7.5,
} as const;

const VOLUMETRIC_CONE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPosition;
  varying float vAxialProgress;

  void main() {
    // Open cone geometry spans y in [-coneLength * 0.5, +coneLength * 0.5] before translation
    vAxialProgress = clamp(-position.z / ${FLASHLIGHT_CONFIG.coneLengthM.toFixed(2)}, 0.0, 1.0);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = -mvPosition.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const VOLUMETRIC_CONE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;

  varying vec3 vNormalView;
  varying vec3 vViewPosition;
  varying float vAxialProgress;

  void main() {
    vec3 viewDir = normalize(vViewPosition);
    // Grazing-angle Fresnel falloff so cone edges never look hard-cut
    float fresnel = pow(abs(dot(normalize(vNormalView), viewDir)), 1.75);
    // Smooth near-camera fade (avoids harsh intersection when close to desks/walls) and far axial attenuation
    float nearFade = smoothstep(0.04, 0.28, vAxialProgress);
    float farFade = pow(1.0 - vAxialProgress, 1.6);
    float dustHaze = 0.92 + 0.08 * sin(vAxialProgress * 18.0);
    float alpha = uOpacity * fresnel * nearFade * farFade * dustHaze;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

/**
 * Volumetric Flashlight Rig:
 * Warm-white `SpotLight` (`#FFF3DC`, `distance = 22m`, `angle = 0.42`, `penumbra = 0.65`)
 * + zero-cost translucent Fresnel volumetric cone mesh (`ShaderMaterial`).
 * Non-shadow-casting so the room's single shadow-casting light budget (`<= 1`) is preserved.
 */
export class BureauFlashlightRig {
  public readonly root: THREE.Group;
  public readonly spotLight: THREE.SpotLight;
  public readonly volumetricCone: THREE.Mesh<
    THREE.ConeGeometry,
    THREE.ShaderMaterial
  >;

  private enabled = true;
  private readonly eulerScratch = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly forwardScratch = new THREE.Vector3(0, 0, -1);

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'BureauFlashlightRig';

    this.spotLight = new THREE.SpotLight(
      FLASHLIGHT_CONFIG.colorHex,
      FLASHLIGHT_CONFIG.intensityOn,
      FLASHLIGHT_CONFIG.distanceM,
      FLASHLIGHT_CONFIG.angleRad,
      FLASHLIGHT_CONFIG.penumbra,
      1.35
    );
    this.spotLight.castShadow = false; // Strictly 1 shadow-casting light in the room
    this.spotLight.position.set(0.18, -0.14, -0.12);
    this.spotLight.target.position.set(0.18, -0.14, -10.0);
    this.root.add(this.spotLight);
    this.root.add(this.spotLight.target);

    const coneRadius =
      Math.tan(FLASHLIGHT_CONFIG.angleRad * 0.85) *
      FLASHLIGHT_CONFIG.coneLengthM;
    const coneGeo = new THREE.ConeGeometry(
      coneRadius,
      FLASHLIGHT_CONFIG.coneLengthM,
      20,
      1,
      true
    );
    // Orient cone apex at origin pointing down -Z
    coneGeo.translate(0, -FLASHLIGHT_CONFIG.coneLengthM * 0.5, 0);
    coneGeo.rotateX(Math.PI * 0.5);

    const coneMat = new THREE.ShaderMaterial({
      vertexShader: VOLUMETRIC_CONE_VERTEX_SHADER,
      fragmentShader: VOLUMETRIC_CONE_FRAGMENT_SHADER,
      uniforms: {
        uColor: { value: new THREE.Color(FLASHLIGHT_CONFIG.colorHex) },
        uOpacity: { value: 0.14 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    this.volumetricCone = new THREE.Mesh(coneGeo, coneMat);
    this.volumetricCone.position.copy(this.spotLight.position);
    this.volumetricCone.renderOrder = 10;
    this.root.add(this.volumetricCone);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.spotLight.visible = enabled;
    this.volumetricCone.visible = enabled;
    this.spotLight.intensity = enabled ? FLASHLIGHT_CONFIG.intensityOn : 0;
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  /**
   * Updates flashlight world transform from eye position and swayed yaw/pitch angles
   * with zero per-frame allocations.
   */
  public updateTransform(
    eyePosition: readonly [number, number, number],
    yawRad: number,
    pitchRad: number
  ): void {
    this.root.position.set(eyePosition[0], eyePosition[1], eyePosition[2]);
    this.eulerScratch.set(pitchRad, yawRad, 0, 'YXZ');
    this.root.quaternion.setFromEuler(this.eulerScratch);
  }

  public getBeamOriginAndDirection(
    outOrigin: [number, number, number],
    outDir: [number, number, number]
  ): void {
    outOrigin[0] = this.root.position.x;
    outOrigin[1] = this.root.position.y;
    outOrigin[2] = this.root.position.z;

    this.forwardScratch.set(0, 0, -1).applyQuaternion(this.root.quaternion);
    outDir[0] = this.forwardScratch.x;
    outDir[1] = this.forwardScratch.y;
    outDir[2] = this.forwardScratch.z;
  }

  public dispose(): void {
    this.volumetricCone.geometry.dispose();
    this.volumetricCone.material.dispose();
  }
}
