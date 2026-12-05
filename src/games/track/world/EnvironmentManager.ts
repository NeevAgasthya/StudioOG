/**
 * EnvironmentManager — Phase 2 PolyTrack+ Natural-Light Biomes, Procedural Rayleigh Sky,
 * Per-Biome PMREM IBL Reflections & Texel-Snapped Car-Following Directional Shadows.
 *
 * Strictly adheres to Studio Glass / PolyTrack+ natural lighting:
 * - Zero flat solid backgrounds.
 * - Zero purple/violet/cyan neon glows.
 * - Zero heavy external HDR fetches (100% procedural sky dome + baked PMREM cubemap).
 * - Full GPU resource disposal on track switch or unmount.
 */

import * as THREE from 'three';
import type { CircuitCalendarBiome } from '../../../shared/circuitBlueprints.ts';
import {
  type QualityTierProfile,
  updateTexelSnappedShadowLight,
} from '../qualityTiers.ts';
import type { CompiledTrackCircuit } from '../trackData.ts';

export interface BiomeEnvironmentProfile {
  readonly id: CircuitCalendarBiome;
  readonly label: string;
  readonly skyZenithHex: string;
  readonly skyMidHex: string;
  readonly skyHorizonHex: string;
  readonly skyGroundHex: string;
  readonly sunGlowHex: string;
  readonly sunDiscHex: string;
  readonly sunColorHex: string;
  readonly sunIntensity: number;
  readonly sunElevationDeg: number;
  readonly sunAzimuthDeg: number;
  readonly sunHaloPower: number;
  readonly sunHaloStrength: number;
  readonly sunDiscStrength: number;
  readonly hemiSkyHex: string;
  readonly hemiGroundHex: string;
  readonly hemiIntensity: number;
  readonly fogHex: string;
  readonly fogDensity: number;
  readonly toneMappingExposure: number;
  readonly envIntensity: number;
  readonly cloudHex: string;
  readonly cloudOpacity: number;
  readonly asphaltHex: string;
  readonly curbPrimaryHex: string;
  readonly curbSecondaryHex: string;
  readonly groundPrimaryHex: string;
  readonly groundSecondaryHex: string;
  readonly cliffHex: string;
  readonly runoffHex: string;
  readonly gravelHex: string;
  readonly foliagePrimaryHex: string;
  readonly foliageSecondaryHex: string;
  readonly rockHex: string;
  readonly horizonHex: string;
  readonly waterHex: string;
  readonly brakeHeaderHex: string;
  readonly lampsActive: boolean;
  readonly hasHarborWater: boolean;
}

/**
 * 4 museum-grade PolyTrack+ natural-light biome environments (zero neon).
 */
export const NATURAL_BIOME_ENVIRONMENTS: Readonly<
  Record<CircuitCalendarBiome, BiomeEnvironmentProfile>
> = {
  ALPINE_STUDIO: {
    id: 'ALPINE_STUDIO',
    label: 'Alpine Studio',
    skyZenithHex: '#2C6FC4',
    skyMidHex: '#74AEE5',
    skyHorizonHex: '#DDEBF8',
    skyGroundHex: '#5A6D57',
    sunGlowHex: '#FFF2D0',
    sunDiscHex: '#FFFDF5',
    sunColorHex: '#FFF6E3',
    sunIntensity: 2.55,
    sunElevationDeg: 40,
    sunAzimuthDeg: 118,
    sunHaloPower: 14.0,
    sunHaloStrength: 0.44,
    sunDiscStrength: 0.92,
    hemiSkyHex: '#C2DFF7',
    hemiGroundHex: '#4E6248',
    hemiIntensity: 0.94,
    fogHex: '#D6E6F4',
    fogDensity: 0.00054,
    toneMappingExposure: 1.06,
    envIntensity: 0.85,
    cloudHex: '#F7FAFD',
    cloudOpacity: 0.56,
    asphaltHex: '#2C2E33',
    curbPrimaryHex: '#D6342B',
    curbSecondaryHex: '#F4F2EC',
    groundPrimaryHex: '#4E7047',
    groundSecondaryHex: '#3E5C39',
    cliffHex: '#7C828B',
    runoffHex: '#4C555E',
    gravelHex: '#BEB6A4',
    foliagePrimaryHex: '#274C33',
    foliageSecondaryHex: '#3B6847',
    rockHex: '#797E86',
    horizonHex: '#6A8198',
    waterHex: '#2B628A',
    brakeHeaderHex: '#D6342B',
    lampsActive: false,
    hasHarborWater: false,
  },
  DESERT_PAVILION: {
    id: 'DESERT_PAVILION',
    label: 'Desert Pavilion',
    skyZenithHex: '#3E6B9B',
    skyMidHex: '#B6A8A0',
    skyHorizonHex: '#F3C898',
    skyGroundHex: '#966341',
    sunGlowHex: '#FFDBA0',
    sunDiscHex: '#FFF5DC',
    sunColorHex: '#FFE2B3',
    sunIntensity: 2.7,
    sunElevationDeg: 22,
    sunAzimuthDeg: 238,
    sunHaloPower: 9.0,
    sunHaloStrength: 0.58,
    sunDiscStrength: 0.95,
    hemiSkyHex: '#F4D5B2',
    hemiGroundHex: '#8E5B3C',
    hemiIntensity: 0.92,
    fogHex: '#EAC49A',
    fogDensity: 0.00062,
    toneMappingExposure: 1.08,
    envIntensity: 0.9,
    cloudHex: '#F8DFC2',
    cloudOpacity: 0.42,
    asphaltHex: '#312F32',
    curbPrimaryHex: '#D45735',
    curbSecondaryHex: '#F3ECE2',
    groundPrimaryHex: '#C58F5F',
    groundSecondaryHex: '#A97147',
    cliffHex: '#B89572',
    runoffHex: '#6F6358',
    gravelHex: '#D8BE94',
    foliagePrimaryHex: '#4E6B3A',
    foliageSecondaryHex: '#6A8248',
    rockHex: '#B38862',
    horizonHex: '#AA7D5E',
    waterHex: '#216A8A',
    brakeHeaderHex: '#D45735',
    lampsActive: false,
    hasHarborWater: false,
  },
  NORDIC_GLACIER: {
    id: 'NORDIC_GLACIER',
    label: 'Nordic Glacier',
    skyZenithHex: '#738A9F',
    skyMidHex: '#A7BACB',
    skyHorizonHex: '#D9E2EA',
    skyGroundHex: '#616E74',
    sunGlowHex: '#EDF3F8',
    sunDiscHex: '#F7FAFD',
    sunColorHex: '#F2F6FA',
    sunIntensity: 2.05,
    sunElevationDeg: 33,
    sunAzimuthDeg: 162,
    sunHaloPower: 7.0,
    sunHaloStrength: 0.28,
    sunDiscStrength: 0.45,
    hemiSkyHex: '#D3E0EB',
    hemiGroundHex: '#5B676D',
    hemiIntensity: 1.15,
    fogHex: '#D0DBE4',
    fogDensity: 0.00066,
    toneMappingExposure: 1.04,
    envIntensity: 0.82,
    cloudHex: '#E8EEF3',
    cloudOpacity: 0.68,
    asphaltHex: '#2D3138',
    curbPrimaryHex: '#E85D22',
    curbSecondaryHex: '#F4F6F8',
    groundPrimaryHex: '#597457',
    groundSecondaryHex: '#768B82',
    cliffHex: '#647689',
    runoffHex: '#4D5864',
    gravelHex: '#CAC7BF',
    foliagePrimaryHex: '#204239',
    foliageSecondaryHex: '#315A4F',
    rockHex: '#687684',
    horizonHex: '#5D7388',
    waterHex: '#285878',
    brakeHeaderHex: '#E85D22',
    lampsActive: false,
    hasHarborWater: false,
  },
  TWILIGHT_ARCHITECTURE: {
    id: 'TWILIGHT_ARCHITECTURE',
    label: 'Twilight Architecture',
    skyZenithHex: '#1D2D42',
    skyMidHex: '#3B4F69',
    skyHorizonHex: '#7D828A',
    skyGroundHex: '#2B323C',
    sunGlowHex: '#E8AD72',
    sunDiscHex: '#FAD7AC',
    sunColorHex: '#F5C491',
    sunIntensity: 1.8,
    sunElevationDeg: 13,
    sunAzimuthDeg: 248,
    sunHaloPower: 8.0,
    sunHaloStrength: 0.55,
    sunDiscStrength: 0.78,
    hemiSkyHex: '#7B92AE',
    hemiGroundHex: '#48413A',
    hemiIntensity: 1.05,
    fogHex: '#445366',
    fogDensity: 0.00076,
    toneMappingExposure: 1.16,
    envIntensity: 0.85,
    cloudHex: '#74808E',
    cloudOpacity: 0.38,
    asphaltHex: '#2A2E35',
    curbPrimaryHex: '#DC6B27',
    curbSecondaryHex: '#ECEAE4',
    groundPrimaryHex: '#3D464B',
    groundSecondaryHex: '#31393F',
    cliffHex: '#525E6C',
    runoffHex: '#414954',
    gravelHex: '#949189',
    foliagePrimaryHex: '#254236',
    foliageSecondaryHex: '#355647',
    rockHex: '#57626F',
    horizonHex: '#425266',
    waterHex: '#1B344B',
    brakeHeaderHex: '#DC6B27',
    lampsActive: true,
    hasHarborWater: true,
  },
};

export function getBiomeEnvironment(
  calendarBiome: CircuitCalendarBiome
): BiomeEnvironmentProfile {
  return NATURAL_BIOME_ENVIRONMENTS[calendarBiome];
}

/**
 * Configures the WebGLRenderer with the mandatory PolyTrack+ color/shadow pipeline:
 * ACESFilmicToneMapping, SRGBColorSpace, and PCFShadowMap.
 */
export function configureTrackRenderer(
  renderer: THREE.WebGLRenderer,
  biomeEnv: BiomeEnvironmentProfile,
  profile: QualityTierProfile,
  isSoftwareGl: boolean
): void {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = biomeEnv.toneMappingExposure;
  renderer.shadowMap.enabled = profile.shadowsEnabled && !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFShadowMap;
}

const SKY_VERTEX_SHADER = `
  varying vec3 vLocalDir;
  void main() {
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunGlow;
  uniform vec3 uSunDisc;
  uniform vec3 uSunDir;
  uniform float uHaloPower;
  uniform float uHaloStrength;
  uniform float uDiscStrength;
  varying vec3 vLocalDir;

  void main() {
    vec3 dir = normalize(vLocalDir);
    float y = dir.y;

    vec3 col;
    if (y >= 0.0) {
      // Two-stage Rayleigh-inspired zenith -> mid-sky -> horizon scattering curve
      float lowBand = pow(1.0 - clamp(y, 0.0, 1.0), 3.4);
      float upperBand = smoothstep(0.08, 0.72, y);
      vec3 baseSky = mix(uMid, uZenith, upperBand);
      col = mix(baseSky, uHorizon, lowBand);

      // Subtle atmospheric horizon luminance band toward the sun azimuth
      vec3 sunN = normalize(uSunDir);
      float sunDot = max(dot(dir, sunN), 0.0);
      float horizonSunWarmth = pow(max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-5), normalize(vec3(sunN.x, 0.0, sunN.z) + 1e-5)), 0.0), 3.0);
      col += uSunGlow * horizonSunWarmth * lowBand * 0.16;

      // Soft Mie scattering halo + crisp sun disc
      float halo = pow(sunDot, uHaloPower) * uHaloStrength;
      float softCore = pow(sunDot, 96.0) * uHaloStrength * 0.75;
      float disc = smoothstep(0.9986, 0.9995, sunDot) * uDiscStrength;
      col += uSunGlow * (halo + softCore) + uSunDisc * disc;
    } else {
      // Smooth ground-bounce gradient below horizon (ensures clean IBL lower hemisphere)
      float below = clamp(-y * 3.2, 0.0, 1.0);
      col = mix(uHorizon, uGround, smoothstep(0.0, 1.0, below));
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createProceduralSkyMaterial(
  biomeEnv: BiomeEnvironmentProfile,
  sunDirection: THREE.Vector3
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(biomeEnv.skyZenithHex) },
      uMid: { value: new THREE.Color(biomeEnv.skyMidHex) },
      uHorizon: { value: new THREE.Color(biomeEnv.skyHorizonHex) },
      uGround: { value: new THREE.Color(biomeEnv.skyGroundHex) },
      uSunGlow: { value: new THREE.Color(biomeEnv.sunGlowHex) },
      uSunDisc: { value: new THREE.Color(biomeEnv.sunDiscHex) },
      uSunDir: { value: sunDirection.clone().normalize() },
      uHaloPower: { value: biomeEnv.sunHaloPower },
      uHaloStrength: { value: biomeEnv.sunHaloStrength },
      uDiscStrength: { value: biomeEnv.sunDiscStrength },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
  });
}

export interface EnvironmentManagerHandle {
  readonly biomeEnv: BiomeEnvironmentProfile;
  readonly sunDirection: THREE.Vector3;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly skyDome: THREE.Mesh;
  readonly fog: THREE.FogExp2;
  readonly hasEnvironmentMap: boolean;
  readonly setOverviewMode: (enabled: boolean) => void;
  readonly update: (
    carPosition: THREE.Vector3,
    cameraPosition: THREE.Vector3
  ) => void;
  readonly dispose: () => void;
}

/**
 * Creates the full lighting, procedural Rayleigh sky dome, baked PMREM IBL reflections,
 * and texel-snapped directional shadow camera for a compiled circuit.
 */
export function createEnvironmentManager(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  circuit: CompiledTrackCircuit,
  profile: QualityTierProfile,
  isSoftwareGl: boolean
): EnvironmentManagerHandle {
  const biomeEnv = getBiomeEnvironment(circuit.spec.calendarBiome);

  configureTrackRenderer(renderer, biomeEnv, profile, isSoftwareGl);

  // Sun direction vector from biome elevation & azimuth
  const elevRad = THREE.MathUtils.degToRad(biomeEnv.sunElevationDeg);
  const azimRad = THREE.MathUtils.degToRad(biomeEnv.sunAzimuthDeg);
  const sunDirection = new THREE.Vector3(
    Math.cos(elevRad) * Math.sin(azimRad),
    Math.sin(elevRad),
    Math.cos(elevRad) * Math.cos(azimRad)
  ).normalize();

  // Horizon-matched exponential fog
  const fog = new THREE.FogExp2(biomeEnv.fogHex, biomeEnv.fogDensity);
  scene.fog = fog;
  scene.background = new THREE.Color(biomeEnv.skyHorizonHex);

  // Procedural Rayleigh Sky Dome (1 draw call, follows camera XZ)
  const skyGeo = new THREE.SphereGeometry(2800, 28, 16);
  const skyMat = createProceduralSkyMaterial(biomeEnv, sunDirection);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;
  scene.add(skyDome);

  // Bake lightweight per-biome PMREM environment map directly from the procedural sky dome
  // so F1 car clearcoat & brushed metal reflect the authentic sky/horizon on every biome.
  let envRenderTarget: THREE.WebGLRenderTarget | null = null;
  try {
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const iblScene = new THREE.Scene();

    const iblSkyGeo = new THREE.SphereGeometry(40, 20, 12);
    const iblSkyMat = createProceduralSkyMaterial(biomeEnv, sunDirection);
    const iblSkyMesh = new THREE.Mesh(iblSkyGeo, iblSkyMat);
    iblScene.add(iblSkyMesh);

    // Add a subtle studio reflection card at sun direction for crisp specular clearcoat highlight
    const sunCardGeo = new THREE.PlaneGeometry(14, 14);
    const sunCardMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(biomeEnv.sunDiscHex).multiplyScalar(2.4),
      side: THREE.DoubleSide,
    });
    const sunCard = new THREE.Mesh(sunCardGeo, sunCardMat);
    sunCard.position.copy(sunDirection).multiplyScalar(26);
    sunCard.lookAt(0, 0, 0);
    iblScene.add(sunCard);

    // Subtle soft sky-zenith reflection strip for metallic highlights
    const zenithCardGeo = new THREE.PlaneGeometry(24, 12);
    const zenithCardMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(biomeEnv.skyHorizonHex).multiplyScalar(1.15),
      side: THREE.DoubleSide,
    });
    const zenithCard = new THREE.Mesh(zenithCardGeo, zenithCardMat);
    zenithCard.position.set(0, 28, 0);
    zenithCard.lookAt(0, 0, 0);
    iblScene.add(zenithCard);

    envRenderTarget = pmremGenerator.fromScene(iblScene, 0.035);
    scene.environment = envRenderTarget.texture;
    if ('environmentIntensity' in scene) {
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity =
        biomeEnv.envIntensity;
    }

    iblSkyGeo.dispose();
    iblSkyMat.dispose();
    sunCardGeo.dispose();
    sunCardMat.dispose();
    zenithCardGeo.dispose();
    zenithCardMat.dispose();
    pmremGenerator.dispose();
  } catch {
    envRenderTarget = null;
  }

  // 2-Light Natural Outdoor Rig: Cool/Warm Sky Hemisphere Fill + Crisp Directional Sun
  const hemiLight = new THREE.HemisphereLight(
    new THREE.Color(biomeEnv.hemiSkyHex),
    new THREE.Color(biomeEnv.hemiGroundHex),
    biomeEnv.hemiIntensity
  );
  hemiLight.position.set(0, 120, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(
    new THREE.Color(biomeEnv.sunColorHex),
    biomeEnv.sunIntensity
  );
  sunLight.castShadow = profile.shadowsEnabled && !isSoftwareGl;
  if (sunLight.castShadow) {
    sunLight.shadow.mapSize.width = profile.shadowMapSize;
    sunLight.shadow.mapSize.height = profile.shadowMapSize;
    const d = profile.shadowFrustumMeters;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = d * 4.6;
    sunLight.shadow.bias = -0.00035;
    sunLight.shadow.normalBias = 0.032;
    sunLight.shadow.camera.updateProjectionMatrix();
  }
  scene.add(sunLight);
  scene.add(sunLight.target);

  const setOverviewMode = (enabled: boolean) => {
    fog.density = enabled ? biomeEnv.fogDensity * 0.2 : biomeEnv.fogDensity;
  };

  const update = (
    carPosition: THREE.Vector3,
    cameraPosition: THREE.Vector3
  ) => {
    // Keep sky dome centered around camera XZ so the horizon never shifts
    skyDome.position.set(cameraPosition.x, 0, cameraPosition.z);

    if (sunLight.castShadow) {
      updateTexelSnappedShadowLight(
        sunLight,
        carPosition,
        sunDirection,
        profile.shadowFrustumMeters,
        profile.shadowMapSize
      );
    } else {
      sunLight.position
        .copy(carPosition)
        .addScaledVector(sunDirection, 180);
      sunLight.target.position.copy(carPosition);
      sunLight.target.updateMatrixWorld();
    }
  };

  const dispose = () => {
    scene.remove(skyDome);
    scene.remove(hemiLight);
    scene.remove(sunLight);
    scene.remove(sunLight.target);
    skyGeo.dispose();
    skyMat.dispose();
    if (envRenderTarget) {
      if (scene.environment === envRenderTarget.texture) {
        scene.environment = null;
      }
      envRenderTarget.dispose();
      envRenderTarget = null;
    }
    scene.fog = null;
  };

  return {
    biomeEnv,
    sunDirection,
    sunLight,
    hemiLight,
    skyDome,
    fog,
    hasEnvironmentMap: envRenderTarget !== null,
    setOverviewMode,
    update,
    dispose,
  };
}
