import * as THREE from 'three';
import type { CompiledTrackCircuit } from '../trackData.ts';
import {
  buildF1Car,
  createCosmeticConfigFromHex,
  F1_WHEEL_RADIUS_M,
  type F1CarVisual,
} from '../world/F1CarBuilder.ts';
import {
  type DecodedGhostRecording,
  encodeGhostRecording,
  decodeGhostRecording,
  GHOST_FLAG_BRAKING,
  GHOST_SAMPLE_HZ,
  GHOST_SAMPLE_INTERVAL_MS,
  type GhostFrame,
} from './GhostRecorder.ts';

export type GhostSlotRole = 'pb' | 'medal' | 'rival';

export const MAX_SIMULTANEOUS_GHOSTS = 3;
export const GHOST_PROXIMITY_FAR_M = 8.0;
export const GHOST_PROXIMITY_NEAR_M = 2.5;
export const GHOST_OPACITY_FAR = 0.5;
export const GHOST_OPACITY_NEAR = 0.06;

// Pre-allocated scratch helpers (zero GC inside GhostPlayer.update())
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _prevPos = new THREE.Vector3();

/**
 * Computes proximity-fade ghost opacity:
 *  - `>= 8.0 m` -> `0.50`
 *  - `<= 2.5 m` -> `0.06`
 *  - Smoothstep interpolation in `(2.5 m, 8.0 m)` so ghosts never block corner apex vision.
 */
export function computeGhostProximityOpacity(distanceMeters: number): number {
  if (distanceMeters >= GHOST_PROXIMITY_FAR_M) return GHOST_OPACITY_FAR;
  if (distanceMeters <= GHOST_PROXIMITY_NEAR_M) return GHOST_OPACITY_NEAR;
  const t =
    (distanceMeters - GHOST_PROXIMITY_NEAR_M) /
    (GHOST_PROXIMITY_FAR_M - GHOST_PROXIMITY_NEAR_M);
  const smooth = t * t * (3 - 2 * t);
  return GHOST_OPACITY_NEAR + (GHOST_OPACITY_FAR - GHOST_OPACITY_NEAR) * smooth;
}

/**
 * Clean translucent Fresnel hologram shader for ghost cars (zero neon bloom, Studio Glass restraint).
 */
export function createGhostFresnelMaterial(hexColor: string): THREE.ShaderMaterial {
  const color = new THREE.Color(hexColor);
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: color },
      uOpacity: { value: GHOST_OPACITY_FAR },
      uBraking: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uBraking;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(abs(dot(normalize(vWorldNormal), viewDir)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.2);
        vec3 brakeTint = mix(uColor, vec3(1.0, 0.28, 0.24), uBraking * 0.35);
        vec3 finalRgb = mix(brakeTint * 0.72, brakeTint * 1.25 + vec3(0.12), fresnel);
        float alpha = clamp(uOpacity * (0.34 + fresnel * 0.92), 0.0, 0.78);
        gl_FragColor = vec4(finalRgb, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

/**
 * Synthesizes a smooth 20 Hz reference ghost (e.g., Target Medal or Rival) directly
 * from a compiled circuit's optimal racing spline so players always have a fair target to chase.
 */
export function synthesizeSplineGhostRecording(
  circuit: CompiledTrackCircuit,
  targetLapTimeMs: number,
  lateralLaneOffsetM = 0
): DecodedGhostRecording {
  const frameCount = Math.max(
    40,
    Math.ceil(targetLapTimeMs / GHOST_SAMPLE_INTERVAL_MS) + 1
  );
  const samples = circuit.samples;
  const n = samples.length;

  // Build cumulative time weight along spline using recommended corner speeds so the ghost brakes & accelerates realistically!
  const cumTime = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const sA = samples[i];
    const sB = samples[(i + 1) % n];
    const segLen = sA.position.distanceTo(sB.position);
    const speed = Math.max(16, sA.recommendedSpeedMps);
    cumTime[i + 1] = cumTime[i] + segLen / speed;
  }
  const rawTotalSec = Math.max(1, cumTime[n]);

  const frames: GhostFrame[] = [];
  const tmpForward = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const rotMat = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();

  let cursor = 0;
  for (let f = 0; f < frameCount; f++) {
    const elapsedMs = Math.min(targetLapTimeMs, f * GHOST_SAMPLE_INTERVAL_MS);
    const desiredRawSec = (elapsedMs / Math.max(1, targetLapTimeMs)) * rawTotalSec;

    while (cursor < n - 1 && cumTime[cursor + 1] < desiredRawSec) {
      cursor += 1;
    }
    const segDur = Math.max(1e-5, cumTime[cursor + 1] - cumTime[cursor]);
    const frac = Math.max(0, Math.min(1, (desiredRawSec - cumTime[cursor]) / segDur));

    const s0 = samples[cursor];
    const s1 = samples[(cursor + 1) % n];
    const nextLook = samples[(cursor + 10) % n];

    const apexShift0 =
      THREE.MathUtils.clamp(s0.curvature * 130, -1, 1) * (s0.width * 0.2) +
      lateralLaneOffsetM;
    const apexShift1 =
      THREE.MathUtils.clamp(s1.curvature * 130, -1, 1) * (s1.width * 0.2) +
      lateralLaneOffsetM;
    const shift = apexShift0 + (apexShift1 - apexShift0) * frac;

    const px =
      THREE.MathUtils.lerp(s0.position.x, s1.position.x, frac) +
      s0.binormal.x * shift;
    const py =
      THREE.MathUtils.lerp(s0.position.y, s1.position.y, frac) +
      s0.binormal.y * shift +
      0.42;
    const pz =
      THREE.MathUtils.lerp(s0.position.z, s1.position.z, frac) +
      s0.binormal.z * shift;

    tmpForward.lerpVectors(s0.tangent, s1.tangent, frac).normalize();
    tmpUp.lerpVectors(s0.normal, s1.normal, frac).normalize();
    tmpRight.crossVectors(tmpForward, tmpUp).normalize();
    tmpUp.crossVectors(tmpRight, tmpForward).normalize();

    // Car local -Z is forward, +X is right, +Y is up
    rotMat.makeBasis(tmpRight, tmpUp, tmpForward.clone().negate());
    tmpQuat.setFromRotationMatrix(rotMat);

    const steer = THREE.MathUtils.clamp(-s0.curvature * 18, -1, 1);
    const speedDrop = s0.recommendedSpeedMps - nextLook.recommendedSpeedMps;
    const braking = speedDrop > 6.5;
    const gear = Math.max(
      1,
      Math.min(6, Math.ceil((s0.recommendedSpeedMps / 87.5) * 6))
    );

    frames.push({
      elapsedMs,
      posX: px,
      posY: py,
      posZ: pz,
      quatX: tmpQuat.x,
      quatY: tmpQuat.y,
      quatZ: tmpQuat.z,
      quatW: tmpQuat.w,
      steer,
      braking,
      boosting: !braking && s0.recommendedSpeedMps > 74,
      gear,
    });
  }

  const compressed = encodeGhostRecording(frames, targetLapTimeMs, GHOST_SAMPLE_HZ);
  const decoded = decodeGhostRecording(compressed);
  if (!decoded) {
    throw new Error('Failed to synthesize spline ghost recording');
  }
  return decoded;
}

interface GhostSlotRuntime {
  readonly role: GhostSlotRole;
  readonly label: string;
  readonly visual: F1CarVisual;
  readonly hologramMaterial: THREE.ShaderMaterial;
  recording: DecodedGhostRecording | null;
  wheelSpinRad: number;
  lastOpacity: number;
  active: boolean;
}

/**
 * Multi-Ghost Playback Controller rendering up to 3 simultaneous ghosts (PB, Target Medal, Rival)
 * with Fresnel hologram shading, articulated turning/spinning wheels, and smooth Proximity Fade.
 */
export class GhostPlayer {
  public readonly group = new THREE.Group();
  private readonly slots: GhostSlotRuntime[] = [];
  private enabled = true;

  constructor(isSoftwareGl = false) {
    this.group.name = 'TrackMultiGhostGroup';

    const configs: readonly { role: GhostSlotRole; label: string; hex: string }[] = [
      { role: 'pb', label: 'Personal Best', hex: '#0A84FF' },
      { role: 'medal', label: 'Target Medal', hex: '#FFD60A' },
      { role: 'rival', label: 'Rival Pace', hex: '#E5E5EA' },
    ];

    for (const cfg of configs) {
      const visual = buildF1Car(createCosmeticConfigFromHex(cfg.hex), {
        castShadows: false,
        isSoftwareGl,
      });
      const hologramMat = createGhostFresnelMaterial(cfg.hex);

      // Replace all ghost sub-mesh materials with shared Fresnel hologram shader (1 material per ghost)
      visual.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const prevMat = obj.material;
          if (Array.isArray(prevMat)) {
            for (const m of prevMat) m.dispose();
          } else if (prevMat instanceof THREE.Material) {
            prevMat.dispose();
          }
          obj.material = hologramMat;
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      visual.root.visible = false;
      this.group.add(visual.root);

      this.slots.push({
        role: cfg.role,
        label: cfg.label,
        visual,
        hologramMaterial: hologramMat,
        recording: null,
        wheelSpinRad: 0,
        lastOpacity: GHOST_OPACITY_FAR,
        active: false,
      });
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      for (let i = 0; i < this.slots.length; i++) {
        this.slots[i].visual.root.visible = false;
      }
    }
  }

  public setSlotRecording(
    role: GhostSlotRole,
    recording: DecodedGhostRecording | null
  ): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.role === role) {
        slot.recording = recording;
        slot.active = Boolean(recording && recording.frameCount >= 2);
        slot.wheelSpinRad = 0;
        if (!slot.active) {
          slot.visual.root.visible = false;
        }
        break;
      }
    }
  }

  public getActiveGhostCount(): number {
    if (!this.enabled) return 0;
    let count = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].active) count += 1;
    }
    return count;
  }

  public getSlotOpacity(role: GhostSlotRole): number {
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].role === role) return this.slots[i].lastOpacity;
    }
    return 0;
  }

  public resetPlayback(): void {
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].wheelSpinRad = 0;
    }
  }

  /**
   * Advances up to 3 simultaneous ghosts with interpolated transforms, turning/spinning wheels,
   * and distance-based Proximity Fade. Strictly zero per-frame allocations.
   */
  public update(
    lapElapsedMs: number,
    playerPosition: THREE.Vector3,
    isRacing: boolean,
    dt: number
  ): void {
    if (!this.enabled || !isRacing) {
      for (let i = 0; i < this.slots.length; i++) {
        this.slots[i].visual.root.visible = false;
      }
      return;
    }

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const rec = slot.recording;
      if (!slot.active || !rec || rec.frameCount < 2) {
        slot.visual.root.visible = false;
        continue;
      }

      const intervalMs = 1000 / rec.sampleHz;
      const clampedMs =
        lapElapsedMs < 0
          ? 0
          : lapElapsedMs > rec.lapTimeMs
            ? rec.lapTimeMs
            : lapElapsedMs;
      const exactIdx = clampedMs / intervalMs;
      const idxA = Math.min(rec.frameCount - 2, Math.floor(exactIdx));
      const idxB = idxA + 1;
      const frac = Math.max(0, Math.min(1, exactIdx - idxA));

      _prevPos.copy(slot.visual.root.position);

      const px = rec.posX[idxA] + (rec.posX[idxB] - rec.posX[idxA]) * frac;
      const py = rec.posY[idxA] + (rec.posY[idxB] - rec.posY[idxA]) * frac;
      const pz = rec.posZ[idxA] + (rec.posZ[idxB] - rec.posZ[idxA]) * frac;
      slot.visual.root.position.set(px, py, pz);

      _qA.set(
        rec.quatX[idxA],
        rec.quatY[idxA],
        rec.quatZ[idxA],
        rec.quatW[idxA]
      );
      _qB.set(
        rec.quatX[idxB],
        rec.quatY[idxB],
        rec.quatZ[idxB],
        rec.quatW[idxB]
      );
      slot.visual.root.quaternion.slerpQuaternions(_qA, _qB, frac);

      // Turning front wheels + exact angular wheel spin
      const steerNorm =
        rec.steer[idxA] + (rec.steer[idxB] - rec.steer[idxA]) * frac;
      const steerRad = steerNorm * 0.44;
      slot.visual.sockets.steerFL.rotation.y = steerRad;
      slot.visual.sockets.steerFR.rotation.y = steerRad;

      const movedDist = slot.visual.root.position.distanceTo(_prevPos);
      if (movedDist < 12 && dt > 0) {
        slot.wheelSpinRad += movedDist / F1_WHEEL_RADIUS_M;
      }
      slot.visual.sockets.wheelFL.rotation.x = -slot.wheelSpinRad;
      slot.visual.sockets.wheelFR.rotation.x = -slot.wheelSpinRad;
      slot.visual.sockets.wheelRL.rotation.x = -slot.wheelSpinRad;
      slot.visual.sockets.wheelRR.rotation.x = -slot.wheelSpinRad;

      // Proximity Fade (0.50 >= 8 m, smoothstep down to 0.06 <= 2.5 m)
      const distToPlayer = slot.visual.root.position.distanceTo(playerPosition);
      const opacity = computeGhostProximityOpacity(distToPlayer);
      slot.lastOpacity = opacity;
      slot.hologramMaterial.uniforms.uOpacity.value = opacity;
      slot.hologramMaterial.uniforms.uBraking.value =
        (rec.flags[idxA] & GHOST_FLAG_BRAKING) !== 0 ? 1.0 : 0.0;

      slot.visual.root.visible = true;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      slot.visual.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      slot.hologramMaterial.dispose();
    }
  }
}
