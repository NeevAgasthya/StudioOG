import * as THREE from 'three';
import type { StudioWsClient } from '../../../services/wsClient.ts';
import {
  BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS,
  type BureauAccusationPins,
  type BureauEventServerMessage,
  type BureauEvidenceCategory,
  type BureauLocationIdProtocol,
  type BureauPinFlag,
  type BureauPlayerPublicState,
  type BureauRole,
  type BureauStateServerMessage,
  type BureauTransformServerMessage,
  type DetectiveHeldTool,
  type DetectiveWardrobeConfig,
} from '../../../shared/protocol.ts';
import type { SpatialVoicePeerInput } from '../audio/BureauAudioEngine.ts';
import { AvatarAnimator } from '../characters/AvatarAnimator.ts';
import { DetectiveAvatar } from '../characters/DetectiveAvatar.ts';

interface RemoteDetectivePeerRig {
  readonly playerId: string;
  readonly root: THREE.Group;
  readonly avatar: DetectiveAvatar;
  readonly animator: AvatarAnimator;
  readonly flashlightPivot: THREE.Group;
  readonly flashlightBeam: THREE.Mesh;
  readonly beamMat: THREE.MeshBasicMaterial;
  readonly beamGeo: THREE.ConeGeometry;
  wardrobeHash: string;
  locationId: BureauLocationIdProtocol;
  connected: boolean;
  // Interpolation state (zero allocations per frame)
  currentPos: [number, number, number];
  targetPos: [number, number, number];
  currentYaw: number;
  targetYaw: number;
  currentPitch: number;
  targetPitch: number;
  crouch: boolean;
  flashlightOn: boolean;
  heldTool: DetectiveHeldTool;
  lastSpeedMps: number;
}

export interface BureauNetClientCallbacks {
  readonly onStateUpdate?: (state: BureauStateServerMessage) => void;
  readonly onEvent?: (event: BureauEventServerMessage) => void;
}

const TRANSFORM_SEND_INTERVAL_MS = 50; // Strictly 20 Hz

function hashWardrobe(w: DetectiveWardrobeConfig): string {
  return `${w.skinToneIdx}:${w.hairstyle}:${w.hairColorIdx}:${w.outfit}:${w.outfitColor}:${w.accessory}:${w.roleBadge}:${w.heldTool ?? 'flashlight'}`;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

/**
 * Bureau 13 Phase 6 — Multiplayer Client & 3D Remote Detective Avatar Synchronizer.
 *
 * - Sends compact `20Hz` player transform packets (`x, y, z, yaw, pitch, crouch,
 *   flashlightOn, heldTool, locationId`) over `StudioWsClient`.
 * - Receives per-location culled peer transforms and smoothly interpolates articulated
 *   3D `DetectiveAvatar` rigs + volumetric flashlight cones inside the active scene.
 * - Produces zero-allocation peer location/position snapshots for `BureauAudioEngine`
 *   to switch automatically between HRTF 3D Spatial Voice and VHF Dispatch Radio.
 */
export class BureauNetClient {
  private readonly wsClient: StudioWsClient | null;
  private readonly selfPlayerId: string;
  private readonly callbacks: BureauNetClientCallbacks;

  private readonly remoteGroup = new THREE.Group();
  private readonly peers = new Map<string, RemoteDetectivePeerRig>();
  private readonly voicePeerScratch: SpatialVoicePeerInput[] = [];

  private latestState: BureauStateServerMessage | null = null;
  private localLocationId: BureauLocationIdProtocol = 'bureau_hq';
  private lastTransformSentMs = 0;

  private unsubState: (() => void) | null = null;
  private unsubTransform: (() => void) | null = null;
  private unsubEvent: (() => void) | null = null;
  private disposed = false;

  constructor(
    wsClient: StudioWsClient | null,
    selfPlayerId: string,
    callbacks: BureauNetClientCallbacks = {}
  ) {
    this.wsClient = wsClient;
    this.selfPlayerId = selfPlayerId;
    this.callbacks = callbacks;
    this.remoteGroup.name = 'BureauRemoteDetectivePeersGroup';

    if (wsClient) {
      this.unsubState = wsClient.subscribeBureauState((state) => {
        this.handleStateSnapshot(state);
      });
      this.unsubTransform = wsClient.subscribeBureauTransforms((tf) => {
        this.handleRemoteTransform(tf);
      });
      this.unsubEvent = wsClient.subscribeBureauEvents((ev) => {
        this.callbacks.onEvent?.(ev);
      });
    }
  }

  public getRemoteAvatarsGroup(): THREE.Group {
    return this.remoteGroup;
  }

  public getLatestState(): BureauStateServerMessage | null {
    return this.latestState;
  }

  public setLocalLocation(locationId: BureauLocationIdProtocol): void {
    this.localLocationId = locationId;
    this.syncPeerVisibilityForLocation();
  }

  public sendRoleSelect(role: BureauRole): void {
    this.wsClient?.sendBureauMessage({
      t: 'bureau:role_select',
      role,
    });
  }

  public sendAvatarUpdate(wardrobe: DetectiveWardrobeConfig): void {
    this.wsClient?.sendBureauMessage({
      t: 'bureau:avatar_update',
      wardrobe,
    });
  }

  public sendTravel(locationId: BureauLocationIdProtocol): void {
    this.localLocationId = locationId;
    this.syncPeerVisibilityForLocation();
    this.wsClient?.sendBureauMessage({
      t: 'bureau:travel',
      locationId,
    });
  }

  public sendInteract(payload: {
    readonly propId: string;
    readonly action?:
      | 'inspect'
      | 'discover_clue'
      | 'unlock_roll_09'
      | 'pratap_confessed'
      | 'roll09_inverted'
      | 'spend_rupees'
      | 'open_locker_07'
      | 'trigger_scare'
      | 'defuse_rig';
    readonly clueId?: string;
    readonly clueTitle?: string;
    readonly clueSubtitle?: string;
    readonly clueCategory?: BureauEvidenceCategory;
    readonly backNote?: string;
    readonly rupeeCost?: number;
  }): void {
    this.wsClient?.sendBureauMessage({
      t: 'bureau:interact',
      ...payload,
    });
  }

  public sendCorkboardPin(payload: {
    readonly action?:
      | 'upsert'
      | 'remove'
      | 'unpin'
      | 'restore'
      | 'undo'
      | 'redo';
    readonly pinId: string;
    readonly title?: string;
    readonly subtitle?: string;
    readonly description?: string;
    readonly category?: BureauEvidenceCategory;
    readonly backNote?: string;
    readonly dataUrl?: string;
    readonly locationId?: BureauLocationIdProtocol;
    readonly subjectTag?: string;
    readonly capturedBy?: string;
    readonly capturedAtLabel?: string;
    readonly zoomLabel?: string;
    readonly flag?: BureauPinFlag;
    readonly u?: number;
    readonly vCoord?: number;
  }): void {
    const safeDataUrl =
      payload.dataUrl &&
      payload.dataUrl.length <= BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS &&
      /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(payload.dataUrl)
        ? payload.dataUrl
        : undefined;
    this.wsClient?.sendBureauMessage({
      t: 'bureau:corkboard_pin',
      ...(payload.action !== undefined ? { action: payload.action } : {}),
      pinId: payload.pinId,
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.subtitle !== undefined ? { subtitle: payload.subtitle } : {}),
      ...(payload.description !== undefined
        ? { description: payload.description }
        : {}),
      ...(payload.category !== undefined ? { category: payload.category } : {}),
      ...(payload.backNote !== undefined ? { backNote: payload.backNote } : {}),
      ...(safeDataUrl ? { dataUrl: safeDataUrl } : {}),
      ...(payload.locationId !== undefined
        ? { locationId: payload.locationId }
        : {}),
      ...(payload.subjectTag !== undefined
        ? { subjectTag: payload.subjectTag }
        : {}),
      ...(payload.capturedBy !== undefined
        ? { capturedBy: payload.capturedBy }
        : {}),
      ...(payload.capturedAtLabel !== undefined
        ? { capturedAtLabel: payload.capturedAtLabel }
        : {}),
      ...(payload.zoomLabel !== undefined
        ? { zoomLabel: payload.zoomLabel }
        : {}),
      ...(payload.flag !== undefined ? { flag: payload.flag } : {}),
      ...(payload.u !== undefined ? { u: payload.u } : {}),
      ...(payload.vCoord !== undefined ? { vCoord: payload.vCoord } : {}),
    });
  }

  public sendCorkboardLink(payload: {
    readonly action: 'add' | 'remove' | 'update';
    readonly linkId?: string;
    readonly fromPinId: string;
    readonly toPinId: string;
    readonly tag?: string;
  }): void {
    this.wsClient?.sendBureauMessage({
      t: 'bureau:corkboard_link',
      ...payload,
    });
  }

  public sendPhoneCall(
    action: 'answer_line_2' | 'dial_number',
    dialedNumber?: string
  ): void {
    this.wsClient?.sendBureauMessage({
      t: 'bureau:phone_call',
      action,
      ...(dialedNumber ? { dialedNumber } : {}),
    });
  }

  public sendFinalAccuse(pins: BureauAccusationPins): void {
    this.wsClient?.sendBureauMessage({
      t: 'bureau:final_accuse',
      pins,
    });
  }

  /**
   * Sends a compact `20Hz` transform packet when connected in a Bureau multiplayer session.
   */
  public maybeSendTransform(
    nowMs: number,
    position: readonly [number, number, number],
    yawRad: number,
    pitchRad: number,
    crouch: boolean,
    flashlightOn: boolean,
    heldTool: DetectiveHeldTool
  ): void {
    if (!this.wsClient || this.disposed) return;
    if (nowMs - this.lastTransformSentMs < TRANSFORM_SEND_INTERVAL_MS) return;
    this.lastTransformSentMs = nowMs;

    this.wsClient.sendBureauMessage({
      t: 'bureau:transform',
      x: Number(position[0].toFixed(3)),
      y: Number(position[1].toFixed(3)),
      z: Number(position[2].toFixed(3)),
      yaw: Number(yawRad.toFixed(3)),
      pitch: Number(pitchRad.toFixed(3)),
      crouch,
      flashlightOn,
      heldTool,
      locationId: this.localLocationId,
    });
  }

  private handleStateSnapshot(state: BureauStateServerMessage): void {
    if (this.disposed) return;
    this.latestState = state;

    const seenIds = new Set<string>();
    for (const p of state.players) {
      if (p.playerId === this.selfPlayerId) {
        this.localLocationId = p.locationId;
        continue;
      }
      seenIds.add(p.playerId);
      this.upsertPeerFromState(p);
    }

    for (const peerId of Array.from(this.peers.keys())) {
      if (!seenIds.has(peerId)) {
        this.removePeer(peerId);
      }
    }

    this.syncPeerVisibilityForLocation();
    this.callbacks.onStateUpdate?.(state);
  }

  private upsertPeerFromState(p: BureauPlayerPublicState): void {
    const existing = this.peers.get(p.playerId);
    const nextHash = hashWardrobe(p.wardrobe);

    if (existing) {
      existing.locationId = p.locationId;
      existing.connected = p.connected;
      if (existing.wardrobeHash !== nextHash) {
        existing.wardrobeHash = nextHash;
        existing.avatar.applyWardrobeConfig(p.wardrobe);
      }
      return;
    }

    const root = new THREE.Group();
    root.name = `RemoteDetective_${p.playerId}`;

    const avatar = new DetectiveAvatar(p.wardrobe);
    const animator = new AvatarAnimator(avatar.joints);
    root.add(avatar.root);

    // Lightweight volumetric flashlight beam cone attached at shoulder height
    const flashlightPivot = new THREE.Group();
    flashlightPivot.position.set(0.24, 1.32, -0.18);
    const beamGeo = new THREE.ConeGeometry(0.65, 4.2, 10, 1, true);
    beamGeo.translate(0, -2.1, 0);
    beamGeo.rotateX(Math.PI * 0.5);
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#F5E7C8',
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const flashlightBeam = new THREE.Mesh(beamGeo, beamMat);
    flashlightPivot.add(flashlightBeam);
    root.add(flashlightPivot);

    this.remoteGroup.add(root);

    this.peers.set(p.playerId, {
      playerId: p.playerId,
      root,
      avatar,
      animator,
      flashlightPivot,
      flashlightBeam,
      beamMat,
      beamGeo,
      wardrobeHash: nextHash,
      locationId: p.locationId,
      connected: p.connected,
      currentPos: [0, 0, 1.6],
      targetPos: [0, 0, 1.6],
      currentYaw: 0,
      targetYaw: 0,
      currentPitch: 0,
      targetPitch: 0,
      crouch: false,
      flashlightOn: true,
      heldTool: p.wardrobe.heldTool ?? 'flashlight',
      lastSpeedMps: 0,
    });
  }

  private handleRemoteTransform(tf: BureauTransformServerMessage): void {
    if (this.disposed || tf.fromPlayerId === this.selfPlayerId) return;
    const peer = this.peers.get(tf.fromPlayerId);
    if (!peer) return;

    const dx = tf.x - peer.targetPos[0];
    const dz = tf.z - peer.targetPos[2];
    peer.lastSpeedMps = Math.min(6.0, Math.hypot(dx, dz) * 20);

    peer.targetPos[0] = tf.x;
    peer.targetPos[1] = tf.y;
    peer.targetPos[2] = tf.z;
    peer.targetYaw = tf.yaw;
    peer.targetPitch = tf.pitch;
    peer.crouch = tf.crouch;
    peer.flashlightOn = tf.flashlightOn;
    peer.heldTool = tf.heldTool;
    peer.locationId = tf.locationId;
    peer.root.visible = peer.connected && peer.locationId === this.localLocationId;
  }

  private syncPeerVisibilityForLocation(): void {
    for (const peer of this.peers.values()) {
      peer.root.visible =
        peer.connected && peer.locationId === this.localLocationId;
    }
  }

  /**
   * Smoothly interpolates all remote detective avatars in the current room and
   * updates their procedural walk/crouch/flashlight animations (zero allocations).
   */
  public updateRemoteAvatars(dtSec: number, reducedMotion: boolean): void {
    const smooth = Math.min(1, dtSec * 12);
    for (const peer of this.peers.values()) {
      peer.currentPos[0] += (peer.targetPos[0] - peer.currentPos[0]) * smooth;
      peer.currentPos[1] += (peer.targetPos[1] - peer.currentPos[1]) * smooth;
      peer.currentPos[2] += (peer.targetPos[2] - peer.currentPos[2]) * smooth;
      peer.currentYaw = lerpAngle(peer.currentYaw, peer.targetYaw, smooth);
      peer.currentPitch += (peer.targetPitch - peer.currentPitch) * smooth;

      if (!peer.root.visible) continue;

      // Ground avatar feet beneath capsule center (~0.9m capsule half-height)
      peer.root.position.set(
        peer.currentPos[0],
        Math.max(0, peer.currentPos[1] - 0.88),
        peer.currentPos[2]
      );
      peer.root.rotation.y = peer.currentYaw;

      peer.flashlightBeam.visible = peer.flashlightOn;
      peer.flashlightPivot.position.y = peer.crouch ? 0.94 : 1.32;
      peer.flashlightPivot.rotation.x = peer.currentPitch;

      peer.animator.update({
        dtSec,
        horizontalSpeedMps: peer.lastSpeedMps,
        crouching: peer.crouch,
        sprinting: peer.lastSpeedMps > 3.6,
        lookYawOffsetRad: 0,
        lookPitchRad: peer.currentPitch,
        aimingTool: peer.flashlightOn || peer.heldTool === 'slr_camera',
        reducedMotion,
      });

      // Gently decay horizontal speed between 20Hz packets
      peer.lastSpeedMps *= Math.max(0, 1 - dtSec * 4.5);
    }
  }

  /**
   * Returns a reusable array of peer location + position entries for `BureauAudioEngine.syncSpatialVoice`.
   */
  public getSpatialVoicePeers(): readonly SpatialVoicePeerInput[] {
    this.voicePeerScratch.length = 0;
    for (const peer of this.peers.values()) {
      this.voicePeerScratch.push({
        playerId: peer.playerId,
        locationId: peer.locationId,
        position: peer.currentPos,
        connected: peer.connected,
      });
    }
    return this.voicePeerScratch;
  }

  private removePeer(playerId: string): void {
    const peer = this.peers.get(playerId);
    if (!peer) return;
    this.remoteGroup.remove(peer.root);
    peer.avatar.dispose();
    peer.beamGeo.dispose();
    peer.beamMat.dispose();
    this.peers.delete(playerId);
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubState?.();
    this.unsubTransform?.();
    this.unsubEvent?.();
    this.unsubState = null;
    this.unsubTransform = null;
    this.unsubEvent = null;

    for (const peerId of Array.from(this.peers.keys())) {
      this.removePeer(peerId);
    }
  }
}
