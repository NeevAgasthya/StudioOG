import * as THREE from 'three';
import { BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS } from '../../../shared/protocol.ts';
import type { BureauLocationId } from '../world/sites/SiteCommon.ts';

export const BUREAU_CAMERA_SHUTTER_EVENT = 'bureau:camera_shutter';

export interface CameraShutterEventDetail {
  readonly position: readonly [number, number, number];
  readonly direction: readonly [number, number, number];
  readonly locationId: BureauLocationId;
  readonly subjectTag: string;
  readonly subjectLabel: string;
  readonly timestamp: number;
}

export interface CameraViewfinderState {
  readonly equipped: boolean;
  readonly zoomLevel: number; // 1.0x -> 4.0x
  readonly shutterSpeedLabel: string;
  readonly apertureLabel: string;
  readonly isoLabel: string;
  readonly frameNumber: number;
  readonly focusAlignment01: number; // 0..1 (1 = razor sharp split-prism lock)
  readonly aimedAtTeaStall: boolean;
  readonly activeSubjectTag: string;
  readonly activeSubjectLabel: string;
}

export interface CapturedCameraPhoto {
  readonly id: string;
  readonly frameNumber: number;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly backNote: string;
  readonly timestamp: number;
  readonly capturedAtLabel: string;
  readonly locationId: BureauLocationId;
  readonly locationLabel: string;
  readonly subjectTag: string;
  readonly capturedBy: string;
  readonly aspectRatio: '4:3';
  /** Crisp 640×480 local archival print data URL (JPEG). */
  readonly dataUrl: string;
  /** Compact 480×360 multiplayer sync data URL strictly under the 32 KB WS payload cap. */
  readonly syncDataUrl: string;
  readonly zoomLevel: number;
  readonly isMinute0TeaStallShot: boolean;
  readonly shutterSpeedLabel: string;
  readonly apertureLabel: string;
  readonly isoLabel: string;
}

export interface CameraSubjectTarget {
  readonly tag: string;
  readonly label: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly backNote: string;
  readonly worldPos: readonly [number, number, number];
  readonly maxAngleDot: number;
  readonly maxDistanceM?: number;
  readonly isMinute0TeaStall?: boolean;
}

export interface CameraCaptureOptions {
  readonly locationId?: BureauLocationId;
  readonly locationLabel?: string;
  readonly clockLabel?: string;
  readonly capturedBy?: string;
  /** Objects to hide temporarily during the 3D lens capture (e.g. local 3P avatar). */
  readonly hiddenObjects?: readonly (THREE.Object3D | null | undefined)[];
  /** Optional eye-level world position override when snapping from Third-Person view. */
  readonly eyePositionOverride?: readonly [number, number, number];
  /** Optional additional dynamic targets (e.g. room NPCs or remote teammates). */
  readonly dynamicTargets?: readonly CameraSubjectTarget[];
  /** Optional direct callback invoked on every shutter release. */
  readonly onShutter?: (detail: CameraShutterEventDetail) => void;
}

const BASE_FOV_DEG = 64;
const MIN_ZOOM = 1.0;
const MAX_ZOOM = 4.0;
const LOCAL_PHOTO_WIDTH = 640;
const LOCAL_PHOTO_HEIGHT = 480;
const SYNC_PHOTO_WIDTH = 480;
const SYNC_PHOTO_HEIGHT = 360;
const SAFE_SYNC_DATA_URL_MAX_CHARS = Math.min(
  22_000,
  BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS - 1_500
);

/** World position of the Raincoat Watcher cupping a match beneath Deccan Tea Stall awning (Bureau HQ ONLY). */
export const TEA_STALL_WATCHER_WORLD = new THREE.Vector3(-1.12, 1.44, -13.38);

const STATIC_SUBJECTS_BY_LOCATION: Readonly<
  Record<BureauLocationId, readonly CameraSubjectTarget[]>
> = {
  bureau_hq: [
    {
      tag: 'street_window_watcher',
      label: 'DECCAN TEA STALL · STREET WINDOW',
      title: 'Deccan Tea Stall Watcher',
      subtitle: 'Minute-0 Exposure · Raincoat Silhouette Across Road',
      description:
        'Telephoto 35mm exposure shot through Room 13’s rain-streaked north window toward the shuttered Deccan Tea Stall awning and the "11:42" chalk pillar.',
      backNote:
        'Minute-0 capture from Room 13 window. An orange match flare obscures the watcher’s face beneath the Deccan Tea Stall awning beside "11:42" chalked on the concrete pillar.',
      worldPos: [-1.12, 1.44, -13.38],
      maxAngleDot: 0.92,
      maxDistanceM: 24,
      isMinute0TeaStall: true,
    },
    {
      tag: 'detective_desk',
      label: 'DETECTIVE DESK · LINE 2 PHONE',
      title: 'Room 13 Detective Desk & Rotary Phone',
      subtitle: 'Banker’s Lamp · Case 01 Dossiers · Red Line 2',
      description:
        'Warm tungsten pool over the main teak detective desk, manila Case 01 intake dossiers, brass ashtray, and Bakelite rotary phone with the yellow Line 2 sticky note.',
      backNote:
        'Captured across Bureau 13’s main desk. Note the yellow sticky note on the rotary phone base warning that Line 2 only rings from the ground-floor intercom box.',
      worldPos: [0.35, 0.92, -1.56],
      maxAngleDot: 0.84,
      maxDistanceM: 7.5,
    },
    {
      tag: 'corkboard',
      label: 'SOUTH WALL INVESTIGATION BOARD',
      title: 'Bureau 13 South Wall Corkboard',
      subtitle: 'Active Case 01 Evidence & Oxblood Strings',
      description:
        'Full documentary view of the South Wall investigation corkboard with pinned silver-gelatin prints, railway extracts, and red-string links.',
      backNote:
        'Visual log of Room 13’s South Wall corkboard layout. Remember the ceiling ventilation grate directly overhead.',
      worldPos: [0, 1.75, 3.9],
      maxAngleDot: 0.84,
      maxDistanceM: 8.5,
    },
    {
      tag: 'clock_1142',
      label: 'FROZEN 11:42 CLOCK & STORAGE BOX',
      title: 'Broken 11:42 Railway Clock & Tenant Box',
      subtitle: 'East Wall · Seized Brass Hands · Prev. Tenant Carton',
      description:
        'Cracked South Central Railway wall clock permanently seized at 11:42 directly above the dusty cardboard carton labeled "Prev. Tenant — Room 13".',
      backNote:
        'East wall alignment: the frozen 11:42 railway clock hangs straight above the previous tenant’s cardboard storage carton.',
      worldPos: [4.65, 1.35, -0.5],
      maxAngleDot: 0.85,
      maxDistanceM: 8.5,
    },
    {
      tag: 'dispatch_map',
      label: 'SECUNDERABAD DISPATCH MAP',
      title: 'Secunderabad Division Dispatch Map',
      subtitle: 'Yard 4 · Mortuary · Quarters 14B · Platform 6',
      description:
        'Wall-mounted Secunderabad railway division dispatch map marking tonight’s active investigation sites with brass pins.',
      backNote:
        'Documents the transit corridor linking Signal Cabin 4, Gandhi Hospital Mortuary Annex, Quarters 14B, and Platform 6 Parcel Godown.',
      worldPos: [4.94, 1.65, 2.0],
      maxAngleDot: 0.86,
      maxDistanceM: 8.0,
    },
    {
      tag: 'crimson_darkroom',
      label: 'CRIMSON DARKROOM ENLARGER',
      title: 'Room 13 Crimson Darkroom',
      subtitle: '650nm Safelight · Developer Trays & 35mm Enlarger',
      description:
        'Deep crimson 650nm safelight illuminating the stainless-steel developer, stop, and fixer trays beneath the vertical 35mm film enlarger.',
      backNote:
        'Bureau 13’s adjoining darkroom threshold. Motto above the doorway: "In the darkroom, white turns black and black turns white."',
      worldPos: [-6.4, 1.35, -0.4],
      maxAngleDot: 0.82,
      maxDistanceM: 9.0,
    },
  ],
  signal_cabin_4: [
    {
      tag: 'track4_watcher',
      label: 'FOGGY TRACK 4 · RAINCOAT WATCHER',
      title: 'Track 4 Raincoat Watcher in Monsoon Fog',
      subtitle: 'Secunderabad Yard 4 · Elevated Signal Cabin Sightline',
      description:
        'Telephoto frame shot through Signal Cabin 4’s rain-slicked iron windows toward the motionless figure standing beside Track 4 ballast.',
      backNote:
        'Matches the grey raincoat silhouette observed outside the Deccan Tea Stall. Vanishes the instant an express locomotive passes.',
      worldPos: [16.0, 1.35, -6.5],
      maxAngleDot: 0.88,
      maxDistanceM: 32,
    },
    {
      tag: 'signal_levers',
      label: 'MANUAL TRACK-SWITCH LEVERS',
      title: 'Signal Cabin 4 Manual Lever Bank',
      subtitle: 'Track 4 Siding Diversion · Oct 14, 1997',
      description:
        'Six cast-iron manual track-switch levers aligned along the elevated brick cabin floor overlooking Yard 4.',
      backNote:
        'Lever #4 controls the Track 4 freight siding where the private cargo rake was diverted at 11:42 AM.',
      worldPos: [0, 3.8, -1.6],
      maxAngleDot: 0.8,
      maxDistanceM: 8.0,
    },
  ],
  mortuary_annex: [
    {
      tag: 'narsing_npc',
      label: 'NIGHT CLERK NARSING · BOOTH',
      title: 'Mortuary Night Clerk Narsing',
      subtitle: 'Gandhi Hospital Old Annex · Wire-Mesh Booth',
      description:
        'Candid 35mm portrait of night clerk Narsing behind the pale-green wire-mesh intake booth beneath flickering fluorescent ballast.',
      backNote:
        'Narsing guards the 1997–2004 mortuary intake ledger. Notice his reaction to the camera flash.',
      worldPos: [-1.1, 1.35, 3.2],
      maxAngleDot: 0.84,
      maxDistanceM: 12,
    },
    {
      tag: 'locker_07',
      label: 'BODY LOCKER #07 · EVIDENCE TRAY',
      title: 'Gandhi Mortuary Locker #07',
      subtitle: 'Cold Steel Body Locker · Size 7 Chappal Exhibit',
      description:
        'Stainless-steel mortuary Locker #07 along the tiled east corridor wall where Keshav Rao’s misidentified body was logged.',
      backNote:
        'Compare Locker #07’s recovered Size 7 rubber chappal against Keshav Rao’s Size 10 railway issue boots.',
      worldPos: [1.46, 1.25, -1.2],
      maxAngleDot: 0.84,
      maxDistanceM: 10,
    },
  ],
  quarters_14b: [
    {
      tag: 'five_portraits',
      label: 'DRYING WIRE · 5 HANGING PORTRAITS',
      title: 'Quarters 14B — Five Hanging Portraits',
      subtitle: '3 Slashed Red · Pratap Untouched · 5th Bleached White',
      description:
        'Five silver-gelatin portraits clipped to an overhead drying wire inside Keshav’s former darkroom quarters, the fifth chemically bleached pure white.',
      backNote:
        'Venkat, Dr. Rekha, and Suresh are crossed out in red grease pencil; Inspector Pratap hangs untouched beside the bleached 5th conspirator.',
      worldPos: [0.0, 1.85, -3.55],
      maxAngleDot: 0.82,
      maxDistanceM: 10,
    },
    {
      tag: 'film_canisters',
      label: '35MM CANISTERS #01–#08',
      title: 'Quarters 14B Chemical Shelf Canisters',
      subtitle: 'Rolls #01–#08 Present · Roll #09 Missing',
      description:
        'Labeled 35mm metal film canisters lined in chronological order on the apartment chemical rack—stopping abruptly before Roll #09.',
      backNote:
        'Every roll from #01 through #08 sits accounted for. Roll #09 is conspicuously absent from Keshav’s own shelf.',
      worldPos: [3.95, 1.3, -0.5],
      maxAngleDot: 0.82,
      maxDistanceM: 9,
    },
  ],
  parcel_godown: [
    {
      tag: 'pratap_npc',
      label: 'INSPECTOR PRATAP · INTERROGATION CHAIR',
      title: 'Bound Inspector Pratap — Platform 6 Godown',
      subtitle: 'Beneath 04:10 AM Shutter-Timer Flare Rig',
      description:
        'Inspector Pratap bound to a rusted iron chair beneath the swaying tungsten bulb inside Platform 6’s corrugated freight godown.',
      backNote:
        'Pratap admits hiding Roll #09 beneath the previous tenant’s cardboard box inside Room 13 seven years ago.',
      worldPos: [0.0, 1.15, -0.4],
      maxAngleDot: 0.82,
      maxDistanceM: 14,
    },
  ],
};

function sanitizePhotoMetadataText(input: string | undefined, fallback: string): string {
  const cleaned = (input ?? '').replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * 3D Telephoto 35mm SLR Camera Instrument (`CameraInstrument.ts`).
 *
 * - Real optical 1.0x -> 4.0x telephoto zoom (smoothly adjusts Three.js `PerspectiveCamera.fov`).
 * - Location-aware & scene-aware subject focus detection (never falsely locks onto the
 *   Deccan Tea Stall when inside field crime scenes).
 * - True 3D lens capture: renders the actual WebGL scene (characters, NPCs, props, lighting,
 *   and surroundings) on a crisp 4:3 rectangular viewport, temporarily hiding local 3P avatar
 *   meshes so players never snap the back of their own head.
 * - Produces both a crisp local `640×480` archival JPEG (`dataUrl`) and a compact `480×360`
 *   multiplayer sync JPEG (`syncDataUrl`) guaranteed to fit strictly under the 32 KB WS limit.
 * - Emits a local `bureau:camera_shutter` event so nearby NPCs immediately notice and react.
 */
export class BureauCameraInstrument {
  private equipped = false;
  private zoomLevel = 1.0;
  private targetZoomLevel = 1.0;
  private frameNumber = 1;
  private focusAlignment01 = 0.35;
  private aimedAtTeaStall = false;
  private currentLocationId: BureauLocationId = 'bureau_hq';
  private activeSubjectTag = 'bureau_scene';
  private activeSubjectLabel = 'FREE FRAME · 4:3 ARCHIVAL';

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpToTarget = new THREE.Vector3();
  private readonly tmpWorldBox = new THREE.Box3();
  private readonly tmpWorldCenter = new THREE.Vector3();

  public setLocation(locationId: BureauLocationId): void {
    this.currentLocationId = locationId;
    if (locationId !== 'bureau_hq') {
      this.aimedAtTeaStall = false;
    }
  }

  public isEquipped(): boolean {
    return this.equipped;
  }

  public setEquipped(equipped: boolean, camera?: THREE.PerspectiveCamera): void {
    this.equipped = equipped;
    if (!equipped) {
      this.targetZoomLevel = MIN_ZOOM;
      this.zoomLevel = MIN_ZOOM;
      if (camera) {
        camera.fov = BASE_FOV_DEG;
        camera.updateProjectionMatrix();
      }
    }
  }

  public setZoom(zoom: number): void {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    this.targetZoomLevel = clamped;
    this.zoomLevel = clamped;
  }

  public adjustZoom(delta: number): void {
    this.setZoom(this.targetZoomLevel + delta);
  }

  public getZoom(): number {
    return this.zoomLevel;
  }

  public update(
    dtSec: number,
    camera: THREE.PerspectiveCamera,
    locationId?: BureauLocationId,
    scene?: THREE.Scene
  ): void {
    if (locationId) {
      this.currentLocationId = locationId;
    }
    if (!this.equipped) return;

    const step = Math.max(0, Math.min(0.1, dtSec));
    const lerp = 1 - Math.exp(-12 * step);
    this.zoomLevel += (this.targetZoomLevel - this.zoomLevel) * lerp;

    const targetFov = BASE_FOV_DEG / this.zoomLevel;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }

    const matched = this.detectFramedSubject(camera, this.currentLocationId, scene);
    this.aimedAtTeaStall = Boolean(matched?.isMinute0TeaStall);
    this.activeSubjectTag = matched?.tag ?? `${this.currentLocationId}_frame`;
    this.activeSubjectLabel =
      matched?.label ?? 'FREE FRAME · 4:3 ARCHIVAL';

    const targetFocus = matched
      ? Math.min(1, 0.72 + (this.zoomLevel - 1) * 0.14)
      : Math.min(0.95, 0.52 + (this.zoomLevel - 1) * 0.14);
    this.focusAlignment01 += (targetFocus - this.focusAlignment01) * lerp;
  }

  private detectFramedSubject(
    camera: THREE.PerspectiveCamera,
    locationId: BureauLocationId,
    scene?: THREE.Scene,
    dynamicTargets?: readonly CameraSubjectTarget[]
  ): CameraSubjectTarget | null {
    camera.getWorldPosition(this.tmpPos);
    camera.getWorldDirection(this.tmpDir);

    let bestMatch: CameraSubjectTarget | null = null;
    let bestScore = -1;

    const evaluateCandidate = (cand: CameraSubjectTarget, priorityBonus = 0) => {
      this.tmpToTarget
        .set(cand.worldPos[0], cand.worldPos[1], cand.worldPos[2])
        .sub(this.tmpPos);
      const dist = this.tmpToTarget.length();
      if (dist < 0.25) return;
      if (cand.maxDistanceM !== undefined && dist > cand.maxDistanceM) return;
      this.tmpToTarget.divideScalar(dist);
      const dot = this.tmpDir.dot(this.tmpToTarget);
      if (dot < cand.maxAngleDot) return;
      const score = dot + priorityBonus - dist * 0.002;
      if (score > bestScore) {
        bestScore = score;
        bestMatch = cand;
      }
    };

    // 1. Check any explicit dynamic targets (NPCs / teammates)
    if (dynamicTargets) {
      for (const target of dynamicTargets) {
        evaluateCandidate(target, 0.06);
      }
    }

    // 2. Scan active scene for visible NPCs or remote detective teammates
    if (scene) {
      for (const child of scene.children) {
        this.scanObjectForNpcCandidates(child, evaluateCandidate);
      }
    }

    // 3. Check location-scoped canonical landmarks (Tea Stall ONLY in bureau_hq!)
    const staticTargets = STATIC_SUBJECTS_BY_LOCATION[locationId] ?? [];
    for (const target of staticTargets) {
      // Extra guard: never lock onto exterior street watcher unless inside Room 13 facing north
      if (target.isMinute0TeaStall) {
        if (locationId !== 'bureau_hq' || this.tmpDir.z > -0.35) continue;
      }
      evaluateCandidate(target, target.isMinute0TeaStall ? 0.04 : 0);
    }

    return bestMatch;
  }

  private scanObjectForNpcCandidates(
    root: THREE.Object3D,
    evaluate: (cand: CameraSubjectTarget, priorityBonus?: number) => void
  ): void {
    if (!root.visible) return;
    const name = root.name || '';
    const isRemotePeer = name.startsWith('RemoteDetective_');
    const isNamedNpc =
      name === 'NarsingNightClerkAvatar' ||
      name === 'BoundInspectorPratapRig' ||
      name === 'BureauRoom13SeniorDetectiveNpc' ||
      name.includes('DetectiveRoomNPC') ||
      name.includes('BureauOfficeNPC');

    if (isRemotePeer || isNamedNpc) {
      this.tmpWorldBox.setFromObject(root);
      if (!this.tmpWorldBox.isEmpty()) {
        this.tmpWorldBox.getCenter(this.tmpWorldCenter);
        const label =
          name === 'NarsingNightClerkAvatar'
            ? 'NIGHT CLERK NARSING'
            : name === 'BoundInspectorPratapRig'
              ? 'INSPECTOR PRATAP'
              : name === 'BureauRoom13SeniorDetectiveNpc'
                ? 'VIKRAM DESAI · B13 SENIOR PARTNER'
                : isRemotePeer
                  ? 'FELLOW BUREAU DETECTIVE'
                  : 'DETECTIVE ROOM NPC';
        const tag =
          name === 'NarsingNightClerkAvatar'
            ? 'narsing_npc'
            : name === 'BoundInspectorPratapRig'
              ? 'pratap_npc'
              : name === 'BureauRoom13SeniorDetectiveNpc'
                ? 'senior_detective_vikram'
                : 'detective_npc';
        evaluate(
          {
            tag,
            label,
            title:
              tag === 'narsing_npc'
                ? 'Mortuary Night Clerk Narsing'
                : tag === 'pratap_npc'
                  ? 'Bound Inspector Pratap'
                  : tag === 'senior_detective_vikram'
                    ? 'Senior Inspector Vikram Desai — Room 13'
                    : 'Bureau 13 Detective Portrait',
            subtitle:
              tag === 'senior_detective_vikram'
                ? 'Bureau 13 Partner · Case 01 Consultation'
                : tag === 'detective_npc'
                  ? 'Live 35mm Field Portrait · Bureau 13'
                  : 'Live 35mm Subject Capture',
            description:
              tag === 'narsing_npc'
                ? 'Candid 35mm exposure of mortuary clerk Narsing inside Gandhi Hospital Old Annex.'
                : tag === 'pratap_npc'
                  ? '35mm documentary capture of Inspector Pratap seated beneath the Platform 6 shutter-timer rig.'
                  : tag === 'senior_detective_vikram'
                    ? 'Candid 35mm exposure of Senior Inspector Vikram Desai raising his hand against the shutter flash inside Room 13.'
                    : 'Candid 35mm documentary photograph of a detective inside Bureau 13 Headquarters.',
            backNote: `Captured directly through the 35mm SLR lens (${label}).`,
            worldPos: [
              this.tmpWorldCenter.x,
              this.tmpWorldCenter.y + 0.15,
              this.tmpWorldCenter.z,
            ],
            maxAngleDot: 0.86,
            maxDistanceM: 14,
          },
          0.07
        );
      }
      return;
    }

    // Recurse up to room children for nested NPC rigs
    for (const child of root.children) {
      if (
        child.name.startsWith('RemoteDetective_') ||
        child.name === 'NarsingNightClerkAvatar' ||
        child.name === 'BoundInspectorPratapRig' ||
        child.name === 'BureauRoom13SeniorDetectiveNpc' ||
        child.name.includes('DetectiveRoomNPC') ||
        child.name.includes('BureauOfficeNPC') ||
        child.name.includes('RoomRoot') ||
        child.name.includes('Scene') ||
        child.name.includes('Bureau')
      ) {
        this.scanObjectForNpcCandidates(child, evaluate);
      }
    }
  }

  public getState(): CameraViewfinderState {
    const shutterSpeeds = ['1/30s', '1/60s', '1/125s', '1/250s'];
    const speedIdx = Math.min(
      shutterSpeeds.length - 1,
      Math.floor((this.zoomLevel - 1) * 1.1)
    );
    return {
      equipped: this.equipped,
      zoomLevel: this.zoomLevel,
      shutterSpeedLabel: shutterSpeeds[speedIdx]!,
      apertureLabel: this.zoomLevel > 2.4 ? 'f/4.0' : 'f/2.8',
      isoLabel: 'ISO 400',
      frameNumber: this.frameNumber,
      focusAlignment01: this.focusAlignment01,
      aimedAtTeaStall: this.aimedAtTeaStall,
      activeSubjectTag: this.activeSubjectTag,
      activeSubjectLabel: this.activeSubjectLabel,
    };
  }

  /**
   * Captures the actual live 3D scene from the player's camera perspective onto a true
   * 4:3 rectangular photographic print (`640×480` local + compact `480×360` sync thumbnail
   * strictly under the 32 KB WebSocket limit), emits `bureau:camera_shutter` so nearby NPCs
   * react immediately, and returns rich forensic metadata.
   */
  public captureSnapshot(
    renderer: THREE.WebGLRenderer | null,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    options?: CameraCaptureOptions
  ): CapturedCameraPhoto {
    const locationId: BureauLocationId =
      options?.locationId ?? this.currentLocationId;
    this.currentLocationId = locationId;

    const frameNo = this.frameNumber;
    this.frameNumber += 1;

    const nowMs = Date.now();
    const locationLabel = sanitizePhotoMetadataText(
      options?.locationLabel,
      locationId === 'bureau_hq' ? 'Bureau 13 HQ' : locationId.replace(/_/g, ' ')
    );
    const clockLabel = sanitizePhotoMetadataText(options?.clockLabel, '11:15 PM');
    const capturedBy = sanitizePhotoMetadataText(
      options?.capturedBy,
      'Field Agent'
    );
    const state = this.getState();

    // Temporarily hide local 3P avatar (and any specified occluders) and align camera to eye-level lens
    const hiddenPrevStates: { obj: THREE.Object3D; visible: boolean }[] = [];
    if (options?.hiddenObjects) {
      for (const obj of options.hiddenObjects) {
        if (!obj) continue;
        hiddenPrevStates.push({ obj, visible: obj.visible });
        obj.visible = false;
      }
    }

    const savedCamPos = camera.position.clone();
    const savedCamFov = camera.fov;
    if (options?.eyePositionOverride) {
      camera.position.set(
        options.eyePositionOverride[0],
        options.eyePositionOverride[1],
        options.eyePositionOverride[2]
      );
      camera.updateMatrixWorld(true);
    }

    const matchedSubject = this.detectFramedSubject(
      camera,
      locationId,
      scene,
      options?.dynamicTargets
    );
    const isTeaStall = Boolean(matchedSubject?.isMinute0TeaStall);
    const subjectTag = matchedSubject?.tag ?? `${locationId}_frame`;
    const subjectLabel = matchedSubject?.label ?? locationLabel.toUpperCase();

    camera.getWorldPosition(this.tmpPos);
    camera.getWorldDirection(this.tmpDir);

    // Render live 3D scene and read back crisp 4:3 rectangular photograph
    let dataUrl = '';
    let syncDataUrl = '';

    if (typeof document !== 'undefined') {
      const localCanvas = document.createElement('canvas');
      localCanvas.width = LOCAL_PHOTO_WIDTH;
      localCanvas.height = LOCAL_PHOTO_HEIGHT;
      const localCtx = localCanvas.getContext('2d');

      if (localCtx) {
        let capturedLiveFrame = false;

        if (renderer) {
          try {
            // Synchronous render-before-readback preserves ACESFilmicToneMapping & sRGB accuracy
            renderer.render(scene, camera);
            const srcCanvas = renderer.domElement;
            const srcW = srcCanvas.width;
            const srcH = srcCanvas.height;

            if (srcW > 0 && srcH > 0) {
              const targetAspect = LOCAL_PHOTO_WIDTH / LOCAL_PHOTO_HEIGHT; // 4:3
              const srcAspect = srcW / srcH;

              let sx = 0;
              let sy = 0;
              let sw = srcW;
              let sh = srcH;

              if (srcAspect > targetAspect) {
                sw = Math.round(srcH * targetAspect);
                sx = Math.round((srcW - sw) * 0.5);
              } else {
                sh = Math.round(srcW / targetAspect);
                sy = Math.round((srcH - sh) * 0.5);
              }

              localCtx.drawImage(
                srcCanvas,
                sx,
                sy,
                sw,
                sh,
                0,
                0,
                LOCAL_PHOTO_WIDTH,
                LOCAL_PHOTO_HEIGHT
              );
              capturedLiveFrame = true;
            }
          } catch {
            capturedLiveFrame = false;
          }
        }

        if (!capturedLiveFrame) {
          // Headless / no-WebGL test fallback: crisp 4:3 archival contact-sheet frame (zero circles/icons)
          this.renderHeadlessFallbackFrame(
            localCtx,
            LOCAL_PHOTO_WIDTH,
            LOCAL_PHOTO_HEIGHT,
            locationLabel,
            subjectLabel,
            clockLabel,
            frameNo
          );
        }

        // Apply authentic subtle 35mm optical exposure finish (delicate edge vignette + fine silver grain + quartz date-back)
        this.apply35mmOpticalFinish(
          localCtx,
          LOCAL_PHOTO_WIDTH,
          LOCAL_PHOTO_HEIGHT,
          clockLabel,
          frameNo
        );

        try {
          dataUrl = localCanvas.toDataURL('image/jpeg', 0.86);
        } catch {
          dataUrl = this.buildHeadlessSvgDataUrl(
            locationLabel,
            subjectLabel,
            clockLabel,
            frameNo
          );
        }

        // Build compact 480×360 multiplayer sync thumbnail guaranteed strictly under 32 KB WS limit
        syncDataUrl = this.encodeCompactSyncThumbnail(localCanvas);
      }
    }

    // Restore camera & hidden 3P avatar immediately and repaint screen cleanly
    camera.position.copy(savedCamPos);
    camera.fov = savedCamFov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    for (const entry of hiddenPrevStates) {
      entry.obj.visible = entry.visible;
    }
    if (renderer) {
      try {
        renderer.render(scene, camera);
      } catch {
        // Ignore in mocked/headless renderers
      }
    }

    if (!dataUrl) {
      dataUrl = this.buildHeadlessSvgDataUrl(
        locationLabel,
        subjectLabel,
        clockLabel,
        frameNo
      );
    }
    if (!syncDataUrl) {
      syncDataUrl =
        dataUrl.length <= SAFE_SYNC_DATA_URL_MAX_CHARS &&
        /^data:image\/(jpeg|webp|png);base64,/.test(dataUrl)
          ? dataUrl
          : '';
    }

    const title = matchedSubject
      ? matchedSubject.title
      : `${locationLabel} · Frame #${String(frameNo).padStart(2, '0')}`;
    const subtitle = matchedSubject
      ? matchedSubject.subtitle
      : `${clockLabel} · ${this.zoomLevel.toFixed(1)}x Telephoto · ${locationLabel}`;
    const description = matchedSubject
      ? matchedSubject.description
      : `35mm SLR documentary photograph captured inside ${locationLabel} at ${clockLabel} (${this.zoomLevel.toFixed(1)}x optical zoom, ${state.shutterSpeedLabel}, ${state.apertureLabel}).`;
    const backNote = matchedSubject
      ? matchedSubject.backNote
      : `Frame #${String(frameNo).padStart(2, '0')} captured by ${capturedBy} at ${locationLabel} (${clockLabel}, ${this.zoomLevel.toFixed(1)}x lens).`;

    const shutterDetail: CameraShutterEventDetail = {
      position: [this.tmpPos.x, this.tmpPos.y, this.tmpPos.z],
      direction: [this.tmpDir.x, this.tmpDir.y, this.tmpDir.z],
      locationId,
      subjectTag,
      subjectLabel,
      timestamp: nowMs,
    };

    options?.onShutter?.(shutterDetail);
    scene.traverse((obj) => {
      if (typeof obj.userData?.onBureauCameraShutter === 'function') {
        obj.userData.onBureauCameraShutter(shutterDetail, camera);
      }
    });
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<CameraShutterEventDetail>(BUREAU_CAMERA_SHUTTER_EVENT, {
          detail: shutterDetail,
        })
      );
    }

    return {
      id: `photo_frame_${String(frameNo).padStart(2, '0')}_${nowMs.toString(36)}`,
      frameNumber: frameNo,
      title,
      subtitle,
      description,
      backNote,
      timestamp: nowMs,
      capturedAtLabel: `${clockLabel} · ${locationLabel}`,
      locationId,
      locationLabel,
      subjectTag,
      capturedBy,
      aspectRatio: '4:3',
      dataUrl,
      syncDataUrl,
      zoomLevel: this.zoomLevel,
      isMinute0TeaStallShot: isTeaStall,
      shutterSpeedLabel: state.shutterSpeedLabel,
      apertureLabel: state.apertureLabel,
      isoLabel: state.isoLabel,
    };
  }

  private encodeCompactSyncThumbnail(sourceCanvas: HTMLCanvasElement): string {
    if (typeof document === 'undefined') return '';
    const syncCanvas = document.createElement('canvas');
    syncCanvas.width = SYNC_PHOTO_WIDTH;
    syncCanvas.height = SYNC_PHOTO_HEIGHT;
    const syncCtx = syncCanvas.getContext('2d');
    if (!syncCtx) return '';

    syncCtx.drawImage(
      sourceCanvas,
      0,
      0,
      sourceCanvas.width,
      sourceCanvas.height,
      0,
      0,
      SYNC_PHOTO_WIDTH,
      SYNC_PHOTO_HEIGHT
    );

    const qualities = [0.72, 0.58, 0.46, 0.34];
    for (const q of qualities) {
      try {
        const candidate = syncCanvas.toDataURL('image/jpeg', q);
        if (
          candidate.startsWith('data:image/jpeg;base64,') &&
          candidate.length <= SAFE_SYNC_DATA_URL_MAX_CHARS
        ) {
          return candidate;
        }
      } catch {
        break;
      }
    }

    // Final safety resize to 320×240 if high-frequency scene noise still exceeded budget
    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = 320;
    smallCanvas.height = 240;
    const smallCtx = smallCanvas.getContext('2d');
    if (!smallCtx) return '';
    smallCtx.drawImage(sourceCanvas, 0, 0, 320, 240);
    try {
      const tiny = smallCanvas.toDataURL('image/jpeg', 0.55);
      return tiny.length <= SAFE_SYNC_DATA_URL_MAX_CHARS ? tiny : '';
    } catch {
      return '';
    }
  }

  private apply35mmOpticalFinish(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    clockLabel: string,
    frameNo: number
  ): void {
    // Subtle 35mm lens peripheral light falloff (keeps full center scene crisp and unobstructed)
    const vig = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      w * 0.36,
      w * 0.5,
      h * 0.5,
      w * 0.68
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(8, 8, 10, 0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Delicate 2004 film camera quartz date-back imprint in bottom-right corner
    ctx.save();
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.fillText(
      `${clockLabel.toUpperCase()}  #${String(frameNo).padStart(2, '0')}`,
      w - 15,
      h - 13
    );
    ctx.fillStyle = 'rgba(232, 162, 74, 0.88)';
    ctx.fillText(
      `${clockLabel.toUpperCase()}  #${String(frameNo).padStart(2, '0')}`,
      w - 16,
      h - 14
    );
    ctx.restore();
  }

  private renderHeadlessFallbackFrame(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    locationLabel: string,
    subjectLabel: string,
    clockLabel: string,
    frameNo: number
  ): void {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1B1D21');
    bg.addColorStop(0.55, '#131317');
    bg.addColorStop(1, '#09090B');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(212, 163, 89, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, w - 36, h - 36);

    ctx.fillStyle = '#D4A359';
    ctx.font = 'bold 13px ui-monospace, monospace';
    ctx.fillText(
      `35MM SLR CONTACT FRAME #${String(frameNo).padStart(2, '0')} · ${clockLabel}`,
      34,
      54
    );
    ctx.fillStyle = '#EFECE6';
    ctx.font = 'bold 24px Georgia, serif';
    ctx.fillText(subjectLabel.slice(0, 34), 34, 118);
    ctx.fillStyle = '#9FB3A8';
    ctx.font = '14px ui-monospace, monospace';
    ctx.fillText(locationLabel.toUpperCase(), 34, 152);
  }

  private buildHeadlessSvgDataUrl(
    _locationLabel: string,
    _subjectLabel: string,
    _clockLabel: string,
    _frameNo: number
  ): string {
    return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAD5g/QoAAAADklEQVR42mNgYGBgAAABBAAB493r1AAAAABJRU5ErkJggg==';
  }

  public dispose(): void {
    this.equipped = false;
  }
}
