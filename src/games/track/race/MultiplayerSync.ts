import * as THREE from 'three';
import {
  type CarTransformFrame,
  decodeCompactCarTransformFrame,
  encodeCompactCarTransformFrame,
  type PublicPlayer,
  type TrackLiveStandingEntry,
} from '../../../shared/protocol.ts';
import {
  applyCarCosmeticConfig,
  buildF1Car,
  createCosmeticConfigFromHex,
  type OpenWheelCarVisual,
  updateOpenWheelCarVisual,
} from '../garage/index.ts';

export {
  decodeCompactCarTransformFrame,
  encodeCompactCarTransformFrame,
};

export const RIVAL_JITTER_BUFFER_MS = 100;
export const RIVAL_PROXIMITY_FAR_M = 9.0;
export const RIVAL_PROXIMITY_NEAR_M = 2.5;
export const RIVAL_MAX_OPACITY = 1.0;
export const RIVAL_MIN_OPACITY = 0.16;

const SNAPSHOT_RING_CAPACITY = 16;
const MAX_EXTRAPOLATION_MS = 140;

const _fwdScratch = new THREE.Vector3();
const _p0Term = new THREE.Vector3();
const _v0Term = new THREE.Vector3();
const _p1Term = new THREE.Vector3();
const _v1Term = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _wheelSteerScratch: [number, number, number, number] = [0, 0, 0, 0];
const _wheelSpinScratch: [number, number, number, number] = [0, 0, 0, 0];
const _wheelCompScratch: [number, number, number, number] = [
  0.35, 0.35, 0.35, 0.35,
];

export interface TimestampedRivalSample {
  recvMs: number;
  seq: number;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  speedMetersPerSec: number;
  steer: number;
  lap: number;
  checkpoint: number;
  braking: boolean;
  boosting: boolean;
  drifting: boolean;
  airborne: boolean;
}

export interface ProjectedRivalPill {
  readonly playerId: string;
  readonly playerIdx: number;
  readonly displayName: string;
  readonly positionRank: number;
  readonly carPaintHex: string;
  readonly voiceSpeaking: boolean;
  readonly screenX: number;
  readonly screenY: number;
  readonly distanceMeters: number;
  readonly visible: boolean;
}

/**
 * Evaluates a cubic Hermite spline between `(p0, v0)` and `(p1, v1)` over interval `dtSec`
 * at normalized fraction `alpha` in `[0, 1]` with zero heap allocations.
 */
export function evaluateHermitePositionInto(
  p0: THREE.Vector3,
  v0: THREE.Vector3,
  p1: THREE.Vector3,
  v1: THREE.Vector3,
  dtSec: number,
  alpha: number,
  outPos: THREE.Vector3
): THREE.Vector3 {
  const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  const t2 = t * t;
  const t3 = t2 * t;

  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  const clampedDt = Math.max(0.01, Math.min(0.25, dtSec));
  _p0Term.copy(p0).multiplyScalar(h00);
  _v0Term.copy(v0).multiplyScalar(h10 * clampedDt);
  _p1Term.copy(p1).multiplyScalar(h01);
  _v1Term.copy(v1).multiplyScalar(h11 * clampedDt);

  outPos
    .copy(_p0Term)
    .add(_v0Term)
    .add(_p1Term)
    .add(_v1Term);
  return outPos;
}

/**
 * Computes smooth non-colliding proximity fade opacity for live multiplayer rivals:
 * - >= 9.0 m: 1.00 (full studio paint clarity)
 * - <= 2.5 m: 0.16 (translucent pass-through so overlapping cars never obscure apexes)
 */
export function computeRivalProximityOpacity(distanceMeters: number): number {
  if (distanceMeters >= RIVAL_PROXIMITY_FAR_M) return RIVAL_MAX_OPACITY;
  if (distanceMeters <= RIVAL_PROXIMITY_NEAR_M) return RIVAL_MIN_OPACITY;
  const t =
    (distanceMeters - RIVAL_PROXIMITY_NEAR_M) /
    (RIVAL_PROXIMITY_FAR_M - RIVAL_PROXIMITY_NEAR_M);
  const smooth = t * t * (3 - 2 * t);
  return (
    RIVAL_MIN_OPACITY + (RIVAL_MAX_OPACITY - RIVAL_MIN_OPACITY) * smooth
  );
}

/**
 * Per-rival 100 ms jitter buffer with cubic Hermite position interpolation and `Quaternion.slerp`.
 */
export class RivalJitterBuffer {
  private readonly samples: TimestampedRivalSample[] = [];
  private count = 0;
  private lastSyntheticRecvMs = -1;

  constructor() {
    for (let i = 0; i < SNAPSHOT_RING_CAPACITY; i++) {
      this.samples.push({
        recvMs: 0,
        seq: 0,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        quaternion: new THREE.Quaternion(),
        speedMetersPerSec: 0,
        steer: 0,
        lap: 1,
        checkpoint: 0,
        braking: false,
        boosting: false,
        drifting: false,
        airborne: false,
      });
    }
  }

  public pushFrame(frame: CarTransformFrame, nowMs: number): void {
    // Pace synthetic arrival timestamp so back-to-back TCP bursts still interpolate smoothly at 20 Hz
    const pacedMs =
      this.lastSyntheticRecvMs < 0 ||
      Math.abs(nowMs - this.lastSyntheticRecvMs) > 220
        ? nowMs
        : Math.max(nowMs, this.lastSyntheticRecvMs + 35);
    this.lastSyntheticRecvMs = pacedMs;

    let slot: TimestampedRivalSample;
    if (this.count < SNAPSHOT_RING_CAPACITY) {
      slot = this.samples[this.count];
      this.count += 1;
    } else {
      // Shift oldest slot to back of array (zero object allocation)
      slot = this.samples.shift()!;
      this.samples.push(slot);
    }

    slot.recvMs = pacedMs;
    slot.seq = frame.seq;
    slot.position.set(
      frame.position[0],
      frame.position[1],
      frame.position[2]
    );
    slot.quaternion.set(
      frame.quaternion[0],
      frame.quaternion[1],
      frame.quaternion[2],
      frame.quaternion[3]
    );

    // Derive world velocity vector from car heading (-Z local forward) and scalar speed
    _fwdScratch.set(0, 0, -1).applyQuaternion(slot.quaternion).normalize();
    slot.velocity
      .copy(_fwdScratch)
      .multiplyScalar(frame.speedMetersPerSec);

    slot.speedMetersPerSec = frame.speedMetersPerSec;
    slot.steer = frame.steer;
    slot.lap = frame.lap;
    slot.checkpoint = frame.checkpoint;
    slot.braking = frame.flags.braking;
    slot.boosting = frame.flags.boosting;
    slot.drifting = frame.flags.drifting;
    slot.airborne = frame.flags.airborne;
  }

  public sampleAt(
    nowMs: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
    jitterDelayMs = RIVAL_JITTER_BUFFER_MS
  ): {
    readonly valid: boolean;
    readonly speedMetersPerSec: number;
    readonly steer: number;
    readonly lap: number;
    readonly checkpoint: number;
    readonly braking: boolean;
    readonly boosting: boolean;
  } {
    if (this.count === 0) {
      return {
        valid: false,
        speedMetersPerSec: 0,
        steer: 0,
        lap: 1,
        checkpoint: 0,
        braking: false,
        boosting: false,
      };
    }

    const renderTimeMs = nowMs - jitterDelayMs;
    const first = this.samples[0];
    const last = this.samples[this.count - 1];

    if (this.count === 1 || renderTimeMs <= first.recvMs) {
      outPos.copy(first.position);
      outQuat.copy(first.quaternion);
      return {
        valid: true,
        speedMetersPerSec: first.speedMetersPerSec,
        steer: first.steer,
        lap: first.lap,
        checkpoint: first.checkpoint,
        braking: first.braking,
        boosting: first.boosting,
      };
    }

    if (renderTimeMs >= last.recvMs) {
      const extrapSec =
        Math.min(MAX_EXTRAPOLATION_MS, renderTimeMs - last.recvMs) / 1000;
      outPos
        .copy(last.position)
        .addScaledVector(last.velocity, extrapSec);
      outQuat.copy(last.quaternion);
      return {
        valid: true,
        speedMetersPerSec: last.speedMetersPerSec,
        steer: last.steer,
        lap: last.lap,
        checkpoint: last.checkpoint,
        braking: last.braking,
        boosting: last.boosting,
      };
    }

    // Locate bracketing snapshots s0 <= renderTimeMs <= s1
    let s0 = first;
    let s1 = last;
    for (let i = 0; i < this.count - 1; i++) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      if (renderTimeMs >= a.recvMs && renderTimeMs <= b.recvMs) {
        s0 = a;
        s1 = b;
        break;
      }
    }

    const spanMs = Math.max(1, s1.recvMs - s0.recvMs);
    const alpha = THREE.MathUtils.clamp(
      (renderTimeMs - s0.recvMs) / spanMs,
      0,
      1
    );
    const dtSec = spanMs / 1000;

    evaluateHermitePositionInto(
      s0.position,
      s0.velocity,
      s1.position,
      s1.velocity,
      dtSec,
      alpha,
      outPos
    );
    outQuat.slerpQuaternions(s0.quaternion, s1.quaternion, alpha);

    return {
      valid: true,
      speedMetersPerSec: THREE.MathUtils.lerp(
        s0.speedMetersPerSec,
        s1.speedMetersPerSec,
        alpha
      ),
      steer: THREE.MathUtils.lerp(s0.steer, s1.steer, alpha),
      lap: alpha >= 0.5 ? s1.lap : s0.lap,
      checkpoint: alpha >= 0.5 ? s1.checkpoint : s0.checkpoint,
      braking: alpha >= 0.5 ? s1.braking : s0.braking,
      boosting: alpha >= 0.5 ? s1.boosting : s0.boosting,
    };
  }
}

interface ManagedRivalVisual {
  readonly playerIdx: number;
  playerId: string;
  displayName: string;
  carPaintHex: string;
  readonly visual: OpenWheelCarVisual;
  readonly materials: THREE.Material[];
  readonly buffer: RivalJitterBuffer;
  wheelSpinRad: number;
  lastOpacity: number;
  lap: number;
  checkpoint: number;
  speedMetersPerSec: number;
}

const RIVAL_FALLBACK_PAINTS: readonly string[] = [
  '#007AFF',
  '#34C759',
  '#FF9F0A',
  '#E0E4EC',
  '#1C1C1E',
  '#FF3B30',
];

/**
 * Phase 7 Live Multiplayer Rival Synchronizer (`src/games/track/race/MultiplayerSync.ts`):
 * - Streams & ingests compact 28-byte binary transform frames at 20 Hz
 * - Interpolates rivals using a 100 ms jitter buffer + cubic Hermite position spline + `Quaternion.slerp`
 * - Applies non-colliding proximity fade so overlapping cars never cause lag-ramming or obscure corners
 * - Projects floating Studio Glass name/position pills with live voice-speaking indicator dots
 */
export class TrackMultiplayerSync {
  public readonly root = new THREE.Group();
  private readonly envMap: THREE.Texture | null;
  private readonly rivalsByIdx = new Map<number, ManagedRivalVisual>();

  constructor(envMap: THREE.Texture | null = null) {
    this.root.name = 'TrackMultiplayerRivals';
    this.envMap = envMap;
  }

  public ingestBinaryFrame(
    frame: CarTransformFrame,
    selfPlayerId: string,
    players: readonly PublicPlayer[],
    nowMs = performance.now()
  ): void {
    const peer = players.find((p) => p.playerIdx === frame.playerIdx);
    if (peer && peer.playerId === selfPlayerId) {
      return;
    }

    const paintHex =
      peer?.avatar?.carPaintHex ??
      RIVAL_FALLBACK_PAINTS[frame.playerIdx % RIVAL_FALLBACK_PAINTS.length]!;
    let entry = this.rivalsByIdx.get(frame.playerIdx);

    if (!entry) {
      const visual = buildF1Car(
        createCosmeticConfigFromHex(paintHex, frame.playerIdx),
        {
          castShadows: false,
          isSoftwareGl: false,
          compact: true,
        }
      );
      const materials: THREE.Material[] = [];
      visual.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
          if (!materials.includes(obj.material)) {
            materials.push(obj.material);
          }
        }
      });

      entry = {
        playerIdx: frame.playerIdx,
        playerId: peer?.playerId ?? `peer-${frame.playerIdx}`,
        displayName: peer?.displayName ?? `Racer ${frame.playerIdx + 1}`,
        carPaintHex: paintHex,
        visual,
        materials,
        buffer: new RivalJitterBuffer(),
        wheelSpinRad: 0,
        lastOpacity: 1.0,
        lap: frame.lap,
        checkpoint: frame.checkpoint,
        speedMetersPerSec: frame.speedMetersPerSec,
      };
      this.rivalsByIdx.set(frame.playerIdx, entry);
      this.root.add(visual.root);
    } else if (peer) {
      entry.playerId = peer.playerId;
      entry.displayName = peer.displayName;
      if (
        peer.avatar?.carPaintHex &&
        peer.avatar.carPaintHex !== entry.carPaintHex
      ) {
        entry.carPaintHex = peer.avatar.carPaintHex;
        applyCarCosmeticConfig(
          entry.visual,
          createCosmeticConfigFromHex(peer.avatar.carPaintHex, entry.playerIdx)
        );
      }
    }

    entry.buffer.pushFrame(frame, nowMs);
  }

  /**
   * Advances all remote rival cars with 100 ms jitter-buffered Hermite interpolation,
   * `Quaternion.slerp`, wheel articulation, and non-colliding proximity fade.
   */
  public update(
    nowMs: number,
    dtSec: number,
    playerPosition: THREE.Vector3
  ): void {
    for (const rival of this.rivalsByIdx.values()) {
      const sampled = rival.buffer.sampleAt(
        nowMs,
        rival.visual.root.position,
        rival.visual.root.quaternion,
        RIVAL_JITTER_BUFFER_MS
      );
      if (!sampled.valid) {
        rival.visual.root.visible = false;
        continue;
      }

      rival.visual.root.visible = true;
      rival.lap = sampled.lap;
      rival.checkpoint = sampled.checkpoint;
      rival.speedMetersPerSec = sampled.speedMetersPerSec;
      rival.wheelSpinRad =
        (rival.wheelSpinRad + (sampled.speedMetersPerSec / 0.34) * dtSec) %
        (Math.PI * 2);

      const steerRad = sampled.steer * 0.42;
      _wheelSteerScratch[0] = steerRad;
      _wheelSteerScratch[1] = steerRad;
      _wheelSteerScratch[2] = 0;
      _wheelSteerScratch[3] = 0;
      _wheelSpinScratch[0] = rival.wheelSpinRad;
      _wheelSpinScratch[1] = rival.wheelSpinRad;
      _wheelSpinScratch[2] = rival.wheelSpinRad;
      _wheelSpinScratch[3] = rival.wheelSpinRad;

      updateOpenWheelCarVisual(rival.visual, {
        wheelSteerRad: _wheelSteerScratch,
        wheelSpinRad: _wheelSpinScratch,
        wheelCompression: _wheelCompScratch,
        braking: sampled.braking,
        brakeForce: sampled.braking ? 1 : 0,
        boosting: sampled.boosting,
        speedMps: Math.abs(sampled.speedMetersPerSec),
        dt: dtSec,
      });

      // Proximity fade: non-colliding pass-through inside 9 m -> 2.5 m
      const distM = rival.visual.root.position.distanceTo(playerPosition);
      const opacity = computeRivalProximityOpacity(distM);
      if (Math.abs(opacity - rival.lastOpacity) > 0.015) {
        rival.lastOpacity = opacity;
        const isTranslucent = opacity < 0.98;
        for (let m = 0; m < rival.materials.length; m++) {
          const mat = rival.materials[m];
          mat.transparent = isTranslucent;
          mat.opacity = opacity;
          mat.depthWrite = !isTranslucent;
        }
      }
    }
  }

  /**
   * Projects floating Studio Glass name/position pills and live voice-speaking indicator dots
   * into viewport coordinates (`px`) for active multiplayer rivals.
   */
  public projectRivalPills(
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
    playerPosition: THREE.Vector3,
    players: readonly PublicPlayer[],
    standings: readonly TrackLiveStandingEntry[] | null,
    voicePeers?: Readonly<Record<string, { speaking: boolean }>>
  ): ProjectedRivalPill[] {
    const pills: ProjectedRivalPill[] = [];
    if (viewportWidth <= 0 || viewportHeight <= 0) return pills;

    for (const rival of this.rivalsByIdx.values()) {
      if (!rival.visual.root.visible) continue;

      const distM = rival.visual.root.position.distanceTo(playerPosition);
      if (distM > 220) continue;

      _projVec.copy(rival.visual.root.position);
      _projVec.y += 1.42;
      _projVec.project(camera);

      // Behind camera frustum check
      if (_projVec.z < -1 || _projVec.z > 1) continue;

      const screenX = Math.round((_projVec.x * 0.5 + 0.5) * viewportWidth);
      const screenY = Math.round((-_projVec.y * 0.5 + 0.5) * viewportHeight);
      if (
        screenX < -80 ||
        screenX > viewportWidth + 80 ||
        screenY < -40 ||
        screenY > viewportHeight + 40
      ) {
        continue;
      }

      const peer = players.find(
        (p) => p.playerIdx === rival.playerIdx || p.playerId === rival.playerId
      );
      const standing = standings?.find(
        (s) => s.playerIdx === rival.playerIdx || s.playerId === rival.playerId
      );
      const resolvedPlayerId = peer?.playerId ?? rival.playerId;
      const speakingFromVoiceEngine =
        voicePeers?.[resolvedPlayerId]?.speaking;
      const voiceSpeaking = Boolean(
        speakingFromVoiceEngine || peer?.voiceSpeaking
      );

      pills.push({
        playerId: peer?.playerId ?? rival.playerId,
        playerIdx: rival.playerIdx,
        displayName: peer?.displayName ?? rival.displayName,
        positionRank: standing?.position ?? rival.playerIdx + 1,
        carPaintHex: rival.carPaintHex,
        voiceSpeaking,
        screenX,
        screenY,
        distanceMeters: Math.round(distM),
        visible: true,
      });
    }

    return pills;
  }

  public getRivals(): IterableIterator<ManagedRivalVisual> {
    return this.rivalsByIdx.values();
  }

  public getFirstRivalWorldPose(): {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    speedMps: number;
    displayName: string;
  } | null {
    for (const rival of this.rivalsByIdx.values()) {
      if (rival.visual.root.visible) {
        return {
          position: rival.visual.root.position,
          quaternion: rival.visual.root.quaternion,
          speedMps: rival.speedMetersPerSec,
          displayName: rival.displayName,
        };
      }
    }
    return null;
  }

  public dispose(): void {
    for (const rival of this.rivalsByIdx.values()) {
      rival.visual.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else if (obj.material) {
            obj.material.dispose();
          }
        }
      });
    }
    this.rivalsByIdx.clear();
  }
}
