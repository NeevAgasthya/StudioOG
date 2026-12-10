import * as THREE from 'three';
import { renderProceduralEvidencePlate } from './EvidencePlateRenderer.ts';

export type CorkboardPinCategory =
  | 'photo'
  | 'dossier'
  | 'audio'
  | 'registry'
  | 'darkroom'
  | 'note';

export type CorkboardPinFlag =
  | 'unreviewed'
  | 'key_lead'
  | 'contradiction'
  | 'verified';

export interface CorkboardPin {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly category: CorkboardPinCategory;
  readonly u: number; // 0.08..0.92 across 3.38m corkboard width
  readonly v: number; // 0.12..0.88 down 1.76m corkboard height
  readonly dataUrl?: string;
  readonly syncDataUrl?: string;
  readonly description?: string;
  readonly backNote?: string;
  readonly flag?: CorkboardPinFlag;
  readonly removable?: boolean;
  readonly capturedAtLabel?: string;
  readonly locationId?: string;
  readonly subjectTag?: string;
  readonly capturedBy?: string;
  readonly zoomLabel?: string;
}

export interface CorkboardStringLink {
  readonly id: string;
  readonly fromPinId: string;
  readonly toPinId: string;
  readonly tag: string;
  readonly verifiedStoryConnection?: boolean;
}

export type FinalReconstructionSlotId =
  | 'the_killer'
  | 'body_in_locker_7'
  | 'real_crash_hour'
  | 'hidden_5th_conspirator'
  | 'killers_location';

export interface FinalReconstructionSlotSpec {
  readonly id: FinalReconstructionSlotId;
  readonly prompt: string;
  readonly correctValue: string;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly evidenceHint: string;
  }[];
}

export const FINAL_RECONSTRUCTION_SLOTS: readonly FinalReconstructionSlotSpec[] = [
  {
    id: 'the_killer',
    prompt: '1. Who Is Behind the Yard 4 Cover-Up & Frame?',
    correctValue: 'inspector_pratap',
    options: [
      {
        value: 'inspector_pratap',
        label: 'Inspector Pratap / Keshav Vengeance Conspiracy',
        evidenceHint: 'Signed 1997 Yard 4 order · Roll #09 + Size 7 chappal mismatch',
      },
      {
        value: 'tea_stall_owner',
        label: 'Deccan Tea Stall Owner',
        evidenceHint: 'Shuttered stall opposite Bureau 13 north window',
      },
      {
        value: 'mortuary_clerk',
        label: 'Narsing (Gandhi Hospital Night Clerk)',
        evidenceHint: 'Guarded the cold-storage ledger at Gandhi Hospital',
      },
    ],
  },
  {
    id: 'body_in_locker_7',
    prompt: '2. Whose Identity Was Staged Inside Locker #07?',
    correctValue: 'keshav_rao',
    options: [
      {
        value: 'keshav_rao',
        label: 'Tagged as Keshav Rao (Size 7 Decoy — Keshav Alive)',
        evidenceHint: 'Locker #07 Size 7 chappal contradicts Keshav’s Size 10 boots',
      },
      {
        value: 'unknown_vagrant',
        label: 'Unrelated Street Vagrant',
        evidenceHint: 'No railway badge or brass watch logged',
      },
      {
        value: 'subba_rao',
        label: 'Subba Rao Himself',
        evidenceHint: 'Client who called Bureau 13 on Red Line 2',
      },
    ],
  },
  {
    id: 'real_crash_hour',
    prompt: '3. The Real Hour of the 1997 Yard 4 Crash',
    correctValue: '11_42_am',
    options: [
      {
        value: '11_42_am',
        label: '11:42 AM (Broad Daylight Morning)',
        evidenceHint: '38° West-Angled Shadow + Signal Logbook embossed impression',
      },
      {
        value: '11_42_pm',
        label: '11:42 PM (Late Night Monsoon)',
        evidenceHint: 'Official falsified police report time',
      },
      {
        value: '03_15_am',
        label: '03:15 AM (Pre-Dawn Freight Window)',
        evidenceHint: 'Scheduled goods train shunt window',
      },
    ],
  },
  {
    id: 'hidden_5th_conspirator',
    prompt: '4. The Hidden 5th Conspirator (Bleached Portrait)',
    correctValue: 'subba_rao',
    options: [
      {
        value: 'subba_rao',
        label: 'Subba Rao (Your Own ₹500 Client)',
        evidenceHint: 'Roll #09 inverted negative reveals Subba Rao paying Pratap',
      },
      {
        value: 'yard_signalman',
        label: 'Yard 4 Night Signalman',
        evidenceHint: 'Operated Lever #4 at Signal Cabin 4',
      },
      {
        value: 'bank_manager',
        label: 'Secunderabad Freight Bank Manager',
        evidenceHint: 'Processed commercial cargo insurance',
      },
    ],
  },
  {
    id: 'killers_location',
    prompt: '5. Where Has the Caller Been Watching From?',
    correctValue: 'inside_building',
    options: [
      {
        value: 'inside_building',
        label: 'Inside Your Building (Ground-Floor Intercom / Roof Vent)',
        evidenceHint: 'Line 2 dead since ’98 + 0.18s crossing bell echo + Overhead Negative',
      },
      {
        value: 'secunderabad_station',
        label: 'Secunderabad Station Payphone (3 km Away)',
        evidenceHint: 'Public trunk line at Platform 1',
      },
      {
        value: 'deccan_tea_stall',
        label: 'Deccan Tea Stall Across the Road',
        evidenceHint: 'Wet concrete pillar with chalked 11:42',
      },
    ],
  },
];

export interface FinalReconstructionEvaluation {
  readonly solvedCount: number;
  readonly totalSlots: number;
  readonly allCorrect: boolean;
  readonly slotResults: Readonly<Record<FinalReconstructionSlotId, boolean>>;
  readonly verdictSummary: string;
}

export interface CorkboardSnapshot {
  readonly pins: readonly CorkboardPin[];
  readonly unpinnedPins: readonly CorkboardPin[];
  readonly links: readonly CorkboardStringLink[];
  readonly selectedPinId: string | null;
  readonly act3PanelUnlocked: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoDepth: number;
  readonly completedMilestones: readonly string[];
}

interface BoardHistoryFrame {
  readonly pins: CorkboardPin[];
  readonly unpinnedPins: CorkboardPin[];
  readonly links: CorkboardStringLink[];
}

export const BUREAU_CORKBOARD_STORAGE_KEY = 'bureau13_corkboard_workspace_v1';

const BOARD_WIDTH_M = 3.36;
const BOARD_HEIGHT_M = 1.74;
const BOARD_CENTER_Y = 1.75;
const BOARD_FACE_Z = 3.875;
const MAX_PINS = 40;
const MAX_LINKS = 48;
const MAX_HISTORY = 30; // Strictly >= 20 steps for full Undo/Redo command history

/**
 * Determines whether a board card represents story-critical Case 01 evidence
 * (requiring a confirmation dialog and archiving to the Case File Drawer on removal).
 */
export function isStoryCriticalPin(pin: CorkboardPin): boolean {
  if (pin.removable === false) return true;
  if (pin.category === 'note') return false;
  if (
    pin.category === 'dossier' ||
    pin.category === 'registry' ||
    pin.category === 'audio' ||
    pin.category === 'darkroom'
  ) {
    return true;
  }
  if (
    pin.id.startsWith('pin_') ||
    pin.id.startsWith('site') ||
    pin.subjectTag === 'deccan_tea_stall'
  ) {
    return true;
  }
  return false;
}

/**
 * Evaluates whether linking two pins forms a verified Case 01 forensic deduction.
 */
export function evaluateStoryConnection(
  pinA: CorkboardPin,
  pinB: CorkboardPin
): {
  readonly verified: boolean;
  readonly verifiedStoryConnection: boolean;
  readonly suggestedTag?: string;
  readonly milestoneId?: string;
  readonly milestoneTitle?: string;
} {
  const blobA = `${pinA.id} ${pinA.title} ${pinA.subtitle} ${pinA.backNote ?? ''}`.toLowerCase();
  const blobB = `${pinB.id} ${pinB.title} ${pinB.subtitle} ${pinB.backNote ?? ''}`.toLowerCase();
  const hasEither = (kwA: readonly string[], kwB: readonly string[]) =>
    (kwA.some((k) => blobA.includes(k)) && kwB.some((k) => blobB.includes(k))) ||
    (kwA.some((k) => blobB.includes(k)) && kwB.some((k) => blobA.includes(k)));

  if (
    hasEither(
      ['yard4', 'yard 4', 'track 4', 'track4', 'shadow', 'schematic', 'logbook'],
      ['11:42', '1142', 'clock', 'watch', 'azimuth', '67°']
    )
  ) {
    return {
      verified: true,
      verifiedStoryConnection: true,
      suggestedTag: '11:42 AM Daylight Match',
      milestoneId: 'milestone_1142_daylight',
      milestoneTitle: '11:42 AM Daylight Derailment Timeline Confirmed',
    };
  }

  if (
    hasEither(
      ['roll_09', 'roll #09', 'roll09', 'motto', 'white turns black', 'invert', 'bribe'],
      ['subba', 'pratap', 'brief', 'intake', 'dossier', 'yard 4', 'yard4', 'canister', 'motto', 'white turns black']
    )
  ) {
    return {
      verified: true,
      verifiedStoryConnection: true,
      suggestedTag: 'Roll #09 Daylight Bribe Proof',
      milestoneId: 'milestone_roll09_payoff',
      milestoneTitle: 'Roll #09 Daylight Bribe Conspiracy Linked',
    };
  }

  if (
    hasEither(
      ['locker', 'chappal', 'size 7', 'mortuary', 'narsing'],
      ['keshav', 'size 10', 'quarters', '14b', 'boots', 'employee']
    )
  ) {
    return {
      verified: true,
      verifiedStoryConnection: true,
      suggestedTag: 'Size 7 vs Size 10 Decoy Proof',
      milestoneId: 'milestone_locker07_decoy',
      milestoneTitle: 'Locker #07 Decoy Identity Contradiction Proven',
    };
  }

  if (
    hasEither(
      ['0.18', 'bell', 'echo', 'delay', 'tape', 'audio', 'line 2'],
      ['tea stall', 'deccan', 'intercom', 'room 13', 'clock', 'window', 'vent']
    )
  ) {
    return {
      verified: true,
      verifiedStoryConnection: true,
      suggestedTag: '0.18s In-Building Caller Proof',
      milestoneId: 'milestone_inside_caller',
      milestoneTitle: '0.18s Crossing Bell In-Building Caller Proven',
    };
  }

  return { verified: false, verifiedStoryConnection: false };
}

const INITIAL_PINS: readonly CorkboardPin[] = [
  {
    id: 'pin_yard4_schematic',
    title: 'Yard 4 Schematic',
    subtitle: 'Track 4 · Oct 14, 1997',
    category: 'dossier',
    u: 0.22,
    v: 0.36,
    backNote: 'Secunderabad Railway Yard 4 official derailment map.',
    flag: 'key_lead',
    removable: false,
  },
  {
    id: 'pin_clock_1142',
    title: 'Frozen Clock 11:42',
    subtitle: 'Room 13 East Wall',
    category: 'dossier',
    u: 0.5,
    v: 0.3,
    backNote: 'Both hands seized permanently at 11:42 behind cracked glass.',
    flag: 'unreviewed',
    removable: false,
  },
  {
    id: 'pin_darkroom_motto',
    title: 'Darkroom Motto',
    subtitle: 'White Turns Black',
    category: 'darkroom',
    u: 0.78,
    v: 0.34,
    backNote: 'Hint for Roll #09: invert the stark-white negative in the enlarger.',
    flag: 'key_lead',
    removable: false,
  },
];

function ensurePinHasPlate(pin: CorkboardPin): CorkboardPin {
  if (pin.dataUrl && pin.dataUrl.length > 0) {
    return pin;
  }
  return {
    ...pin,
    dataUrl: renderProceduralEvidencePlate({
      id: pin.id,
      title: pin.title,
      subtitle: pin.subtitle,
      category: pin.category,
      backNote: pin.backNote,
    }),
  };
}

/**
 * Interactive 3D South Wall Corkboard & Red-String Linker (`CorkboardSystem.ts`).
 * - Syncs pinned Polaroids, forensic plates, sticky notes, brass pins, and taut oxblood
 *   red strings directly onto the physical 3D South Wall Corkboard inside Room 13.
 * - Supports full detective workspace operations: drag-move, add custom sticky notes,
 *   edit field notes/titles/flags, delete removable pins, rename/unlink red strings,
 *   Undo/Redo history, and localStorage solo workspace persistence.
 * - Uses 1 dynamic `CanvasTexture` + 1 brass pin `InstancedMesh` + 1 red string
 *   `InstancedMesh` (only 3 draw calls total!).
 */
export class BureauCorkboardSystem {
  public readonly root: THREE.Group;

  private pins: CorkboardPin[];
  private unpinnedPins: CorkboardPin[] = [];
  private links: CorkboardStringLink[];
  private selectedPinId: string | null = null;
  private act3PanelUnlocked = false;
  private noteCounter = 1;
  private readonly completedMilestones = new Set<string>();

  private readonly undoStack: BoardHistoryFrame[] = [];
  private readonly redoStack: BoardHistoryFrame[] = [];
  private pendingMoveSnapshot: BoardHistoryFrame | null = null;
  private pendingMoveChanged = false;

  private readonly cardLayerCanvas: HTMLCanvasElement | null;
  private readonly cardLayerTexture: THREE.CanvasTexture | THREE.DataTexture;
  private readonly cardLayerMesh: THREE.Mesh;
  private readonly pinInstancedMesh: THREE.InstancedMesh;
  private readonly stringInstancedMesh: THREE.InstancedMesh;
  private readonly imageCache = new Map<string, HTMLImageElement>();

  private readonly tempMatrix = new THREE.Matrix4();
  private readonly tempPos = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly tempScale = new THREE.Vector3();
  private readonly tempVecA = new THREE.Vector3();
  private readonly tempVecB = new THREE.Vector3();
  private readonly tempDir = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'BureauInteractive3DCorkboard';

    this.pins = INITIAL_PINS.map((p) => ensurePinHasPlate({ ...p }));
    this.links = [
      {
        id: 'link_init_1',
        fromPinId: 'pin_yard4_schematic',
        toPinId: 'pin_clock_1142',
        tag: '11:42 Timestamp Match',
        verifiedStoryConnection: true,
      },
    ];
    this.completedMilestones.add('11:42 Yard 4 Timeline Anchored');

    // 1. Dynamic CanvasTexture overlay showing pinned photographs & evidence cards on the 3D South Wall
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 512;
      this.cardLayerCanvas = canvas;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.cardLayerTexture = tex;
    } else {
      this.cardLayerCanvas = null;
      const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
      tex.needsUpdate = true;
      this.cardLayerTexture = tex;
    }

    const cardMat = new THREE.MeshStandardMaterial({
      map: this.cardLayerTexture,
      transparent: true,
      roughness: 0.78,
      metalness: 0.04,
      depthWrite: false,
    });
    this.cardLayerMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(BOARD_WIDTH_M, BOARD_HEIGHT_M),
      cardMat
    );
    this.cardLayerMesh.name = 'CorkboardDynamicCardsOverlay';
    this.cardLayerMesh.position.set(0, BOARD_CENTER_Y, BOARD_FACE_Z + 0.008);
    this.cardLayerMesh.rotation.y = Math.PI;
    this.root.add(this.cardLayerMesh);

    // 2. Single InstancedMesh for all 3D brass thumbtacks
    const pinGeo = new THREE.CylinderGeometry(0.018, 0.014, 0.022, 8);
    pinGeo.rotateX(Math.PI * 0.5);
    const pinMat = new THREE.MeshStandardMaterial({
      color: '#D4A359',
      roughness: 0.3,
      metalness: 0.82,
    });
    this.pinInstancedMesh = new THREE.InstancedMesh(pinGeo, pinMat, MAX_PINS);
    this.pinInstancedMesh.name = 'CorkboardBrassPinsInstanced';
    this.pinInstancedMesh.frustumCulled = false;
    this.root.add(this.pinInstancedMesh);

    // 3. Single InstancedMesh for all taut 3D oxblood red strings
    const stringGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 1.0, 5);
    const stringMat = new THREE.MeshStandardMaterial({
      color: '#9B1C1C',
      emissive: '#3D0A0A',
      roughness: 0.65,
      metalness: 0.06,
    });
    this.stringInstancedMesh = new THREE.InstancedMesh(
      stringGeo,
      stringMat,
      MAX_LINKS
    );
    this.stringInstancedMesh.name = 'CorkboardOxbloodStringsInstanced';
    this.stringInstancedMesh.frustumCulled = false;
    this.root.add(this.stringInstancedMesh);

    this.syncVisuals();
  }

  private captureHistoryFrame(): BoardHistoryFrame {
    return {
      pins: this.pins.map((p) => ({ ...p })),
      unpinnedPins: this.unpinnedPins.map((p) => ({ ...p })),
      links: this.links.map((l) => ({ ...l })),
    };
  }

  private pushUndoSnapshot(frame?: BoardHistoryFrame): void {
    this.undoStack.push(frame ?? this.captureHistoryFrame());
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  public getSnapshot(): CorkboardSnapshot {
    return {
      pins: this.pins.map((p) => ({ ...p })),
      unpinnedPins: this.unpinnedPins.map((p) => ({ ...p })),
      links: this.links.map((l) => ({ ...l })),
      selectedPinId: this.selectedPinId,
      act3PanelUnlocked: this.act3PanelUnlocked,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoDepth: this.undoStack.length,
      completedMilestones: Array.from(this.completedMilestones),
    };
  }

  private boardViewActive = false;
  private readonly boardCamTargetPos = new THREE.Vector3(0, 1.72, 1.68);
  private readonly boardCamLookAt = new THREE.Vector3(0, 1.72, 3.88);

  public enterBoardView(_camera?: THREE.PerspectiveCamera): void {
    this.boardViewActive = true;
  }

  public exitBoardView(): void {
    this.boardViewActive = false;
    this.selectedPinId = null;
  }

  public updateCameraFocus(
    dtSec: number,
    camera: THREE.PerspectiveCamera
  ): void {
    if (!this.boardViewActive) return;
    const t = 1 - Math.exp(-Math.max(0.001, dtSec) * 9);
    camera.position.lerp(this.boardCamTargetPos, t);
    camera.lookAt(this.boardCamLookAt);
  }

  public unlockAct3ReconstructionPanel(): void {
    this.act3PanelUnlocked = true;
  }

  /**
   * Reconciles authoritative multiplayer server pins & red-string links onto the local 3D corkboard
   * while preserving local captured photo `dataUrl` images & generated evidence plates.
   */
  public applyServerEvidenceSync(
    serverPins: readonly {
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly category: CorkboardPinCategory;
      readonly u: number;
      readonly v?: number;
      readonly vCoord?: number;
      readonly description?: string;
      readonly backNote?: string;
      readonly dataUrl?: string;
      readonly locationId?: string;
      readonly subjectTag?: string;
      readonly capturedBy?: string;
      readonly capturedAtLabel?: string;
      readonly zoomLabel?: string;
      readonly flag?: CorkboardPinFlag;
    }[],
    serverLinks: readonly {
      readonly id: string;
      readonly fromPinId: string;
      readonly toPinId: string;
      readonly tag: string;
    }[],
    boardSolved?: boolean,
    serverUnpinnedPins?: readonly {
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly category: CorkboardPinCategory;
      readonly u: number;
      readonly v?: number;
      readonly vCoord?: number;
      readonly description?: string;
      readonly backNote?: string;
      readonly dataUrl?: string;
      readonly locationId?: string;
      readonly subjectTag?: string;
      readonly capturedBy?: string;
      readonly capturedAtLabel?: string;
      readonly zoomLabel?: string;
      readonly flag?: CorkboardPinFlag;
    }[]
  ): void {
    const existingById = new Map<string, CorkboardPin>();
    for (const p of this.pins) {
      existingById.set(p.id, p);
    }
    for (const p of this.unpinnedPins) {
      if (!existingById.has(p.id)) {
        existingById.set(p.id, p);
      }
    }

    const hydrateServerPin = (sp: {
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly category: CorkboardPinCategory;
      readonly u: number;
      readonly v?: number;
      readonly vCoord?: number;
      readonly description?: string;
      readonly backNote?: string;
      readonly dataUrl?: string;
      readonly locationId?: string;
      readonly subjectTag?: string;
      readonly capturedBy?: string;
      readonly capturedAtLabel?: string;
      readonly zoomLabel?: string;
      readonly flag?: CorkboardPinFlag;
    }): CorkboardPin => {
      const existing = existingById.get(sp.id);
      const rawV = sp.vCoord ?? sp.v ?? 0.5;
      const resolvedDataUrl =
        existing?.dataUrl && existing.id.startsWith('photo_')
          ? existing.dataUrl
          : sp.dataUrl ?? existing?.dataUrl;
      return ensurePinHasPlate({
        id: sp.id,
        title: sp.title,
        subtitle: sp.subtitle,
        category: sp.category,
        u: Math.max(0.08, Math.min(0.92, sp.u)),
        v: Math.max(0.12, Math.min(0.88, rawV)),
        description: sp.description ?? existing?.description,
        backNote: sp.backNote ?? existing?.backNote,
        dataUrl: resolvedDataUrl,
        syncDataUrl: sp.dataUrl ?? existing?.syncDataUrl,
        flag: sp.flag ?? existing?.flag ?? 'unreviewed',
        removable:
          existing?.removable ??
          (sp.category === 'note' || sp.id.startsWith('photo_')),
        capturedAtLabel: sp.capturedAtLabel ?? existing?.capturedAtLabel,
        locationId: sp.locationId ?? existing?.locationId,
        subjectTag: sp.subjectTag ?? existing?.subjectTag,
        capturedBy: sp.capturedBy ?? existing?.capturedBy,
        zoomLabel: sp.zoomLabel ?? existing?.zoomLabel,
      });
    };

    this.pins = serverPins.slice(0, MAX_PINS).map(hydrateServerPin);

    if (serverUnpinnedPins) {
      const activeIds = new Set(this.pins.map((p) => p.id));
      this.unpinnedPins = serverUnpinnedPins
        .filter((sp) => !activeIds.has(sp.id))
        .slice(0, MAX_PINS)
        .map(hydrateServerPin);
    } else {
      const activeIds = new Set(this.pins.map((p) => p.id));
      this.unpinnedPins = this.unpinnedPins.filter((p) => !activeIds.has(p.id));
    }

    const pinById = new Map<string, CorkboardPin>();
    for (const p of this.pins) {
      pinById.set(p.id, p);
    }

    this.links = serverLinks.slice(0, MAX_LINKS).map((sl) => {
      const pA = pinById.get(sl.fromPinId);
      const pB = pinById.get(sl.toPinId);
      const evaluation = pA && pB ? evaluateStoryConnection(pA, pB) : null;
      if (evaluation?.milestoneTitle) {
        this.completedMilestones.add(evaluation.milestoneTitle);
      }
      return {
        id: sl.id,
        fromPinId: sl.fromPinId,
        toPinId: sl.toPinId,
        tag: sl.tag,
        verifiedStoryConnection: Boolean(evaluation?.verifiedStoryConnection),
      };
    });

    if (boardSolved) {
      this.act3PanelUnlocked = true;
    }

    if (
      this.selectedPinId &&
      !this.pins.some((p) => p.id === this.selectedPinId)
    ) {
      this.selectedPinId = null;
    }

    this.syncVisuals();
  }

  public pinEvidence(input: {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly category: CorkboardPinCategory;
    readonly dataUrl?: string;
    readonly syncDataUrl?: string;
    readonly description?: string;
    readonly backNote?: string;
    readonly flag?: CorkboardPinFlag;
    readonly removable?: boolean;
    readonly capturedAtLabel?: string;
    readonly locationId?: string;
    readonly subjectTag?: string;
    readonly capturedBy?: string;
    readonly zoomLabel?: string;
    readonly u?: number;
    readonly v?: number;
  }): CorkboardPin {
    const existingIdx = this.pins.findIndex((p) => p.id === input.id);
    if (existingIdx >= 0) {
      this.pushUndoSnapshot();
      const prev = this.pins[existingIdx]!;
      const updated = ensurePinHasPlate({
        ...prev,
        title: input.title,
        subtitle: input.subtitle,
        category: input.category,
        dataUrl: input.dataUrl ?? prev.dataUrl,
        syncDataUrl: input.syncDataUrl ?? prev.syncDataUrl,
        description: input.description ?? prev.description,
        backNote: input.backNote ?? prev.backNote,
        flag: input.flag ?? prev.flag ?? 'unreviewed',
        capturedAtLabel: input.capturedAtLabel ?? prev.capturedAtLabel,
        locationId: input.locationId ?? prev.locationId,
        subjectTag: input.subjectTag ?? prev.subjectTag,
        capturedBy: input.capturedBy ?? prev.capturedBy,
        zoomLabel: input.zoomLabel ?? prev.zoomLabel,
      });
      this.pins[existingIdx] = updated;
      this.unpinnedPins = this.unpinnedPins.filter((p) => p.id !== input.id);
      this.syncVisuals();
      return updated;
    }

    this.pushUndoSnapshot();
    this.unpinnedPins = this.unpinnedPins.filter((p) => p.id !== input.id);

    // Auto-place cleanly into open grid slots without overlapping existing pins
    const idx = this.pins.length;
    const col = idx % 4;
    const row = Math.floor(idx / 4) % 3;
    const defaultU = 0.16 + col * 0.225;
    const defaultV = 0.28 + row * 0.25;

    const pin = ensurePinHasPlate({
      id: input.id,
      title: input.title,
      subtitle: input.subtitle,
      category: input.category,
      u: Math.max(0.08, Math.min(0.92, input.u ?? defaultU)),
      v: Math.max(0.12, Math.min(0.88, input.v ?? defaultV)),
      dataUrl: input.dataUrl,
      syncDataUrl: input.syncDataUrl,
      description: input.description,
      backNote: input.backNote,
      flag: input.flag ?? 'unreviewed',
      removable:
        input.removable ??
        (input.category === 'note' ||
          input.id.startsWith('photo_') ||
          input.id.startsWith('darkroom_print_')),
      capturedAtLabel: input.capturedAtLabel,
      locationId: input.locationId,
      subjectTag: input.subjectTag,
      capturedBy: input.capturedBy,
      zoomLabel: input.zoomLabel,
    });

    if (this.pins.length < MAX_PINS) {
      this.pins.push(pin);
    } else {
      this.pins[this.pins.length - 1] = pin;
    }
    this.syncVisuals();
    return pin;
  }

  public addStickyNote(input?: {
    readonly title?: string;
    readonly subtitle?: string;
    readonly description?: string;
    readonly backNote?: string;
    readonly flag?: CorkboardPinFlag;
    readonly u?: number;
    readonly v?: number;
  }): CorkboardPin {
    const num = this.noteCounter++;
    return this.pinEvidence({
      id: `note_detective_${Date.now()}_${num}`,
      title: input?.title?.trim() || `Field Note #${String(num).padStart(2, '0')}`,
      subtitle: input?.subtitle?.trim() || 'Detective Deduction · Room 13',
      category: 'note',
      description: input?.description?.trim(),
      backNote:
        input?.backNote?.trim() ||
        'Double-click or inspect this card to jot down alibi contradictions, timings, or leads.',
      flag: input?.flag ?? 'key_lead',
      removable: true,
      u: input?.u,
      v: input?.v,
    });
  }

  public updatePin(
    pinId: string,
    patch: {
      readonly title?: string;
      readonly subtitle?: string;
      readonly description?: string;
      readonly backNote?: string;
      readonly flag?: CorkboardPinFlag;
    }
  ): CorkboardPin | null {
    const idx = this.pins.findIndex((p) => p.id === pinId);
    if (idx < 0) return null;

    this.pushUndoSnapshot();
    const prev = this.pins[idx]!;
    const updated: CorkboardPin = {
      ...prev,
      title: patch.title !== undefined ? patch.title.trim() || prev.title : prev.title,
      subtitle:
        patch.subtitle !== undefined ? patch.subtitle.trim() : prev.subtitle,
      description:
        patch.description !== undefined ? patch.description : prev.description,
      backNote: patch.backNote !== undefined ? patch.backNote : prev.backNote,
      flag: patch.flag ?? prev.flag,
    };
    this.pins[idx] = updated;
    this.syncVisuals();
    return updated;
  }

  /**
   * Unpins an item from the active corkboard and stores it in the Case File Drawer (`unpinnedPins`)
   * so it can be re-pinned at any time without losing forensic metadata or image captures.
   */
  public unpinPin(pinId: string): boolean {
    const idx = this.pins.findIndex((p) => p.id === pinId);
    if (idx < 0) return false;

    this.pushUndoSnapshot();
    const [target] = this.pins.splice(idx, 1);
    if (target) {
      this.unpinnedPins = [
        target,
        ...this.unpinnedPins.filter((p) => p.id !== target.id),
      ].slice(0, MAX_PINS);
    }
    this.links = this.links.filter(
      (l) => l.fromPinId !== pinId && l.toPinId !== pinId
    );
    if (this.selectedPinId === pinId) {
      this.selectedPinId = null;
    }
    this.syncVisuals();
    return true;
  }

  /**
   * Restores an unpinned exhibit from the Case File Drawer back onto the corkboard.
   */
  public restoreUnpinnedPin(pinId: string): CorkboardPin | null {
    const idx = this.unpinnedPins.findIndex((p) => p.id === pinId);
    if (idx < 0) return null;

    this.pushUndoSnapshot();
    const [restored] = this.unpinnedPins.splice(idx, 1);
    if (!restored) return null;

    if (!this.pins.some((p) => p.id === restored.id)) {
      if (this.pins.length < MAX_PINS) {
        this.pins.push(restored);
      } else {
        this.pins[this.pins.length - 1] = restored;
      }
    }
    this.syncVisuals();
    return restored;
  }

  public removePin(
    pinId: string,
    options?: {
      readonly confirmStoryCritical?: boolean;
      readonly mode?: 'unpin' | 'delete';
    }
  ): boolean {
    if (options?.mode === 'unpin') {
      return this.unpinPin(pinId);
    }

    const idx = this.pins.findIndex((p) => p.id === pinId);
    if (idx < 0) return false;
    const target = this.pins[idx]!;

    // Protect core case anchors from unconfirmed deletion, while allowing confirmed removal in the UI dialog
    if (target.removable === false && !options?.confirmStoryCritical) {
      return false;
    }

    this.pushUndoSnapshot();
    this.pins.splice(idx, 1);
    // Keep story-critical exhibits recoverable in the Case File Drawer so Case 01 can never be soft-locked
    if (isStoryCriticalPin(target)) {
      this.unpinnedPins = [
        target,
        ...this.unpinnedPins.filter((p) => p.id !== target.id),
      ].slice(0, MAX_PINS);
    } else {
      this.unpinnedPins = this.unpinnedPins.filter((p) => p.id !== pinId);
    }
    this.links = this.links.filter(
      (l) => l.fromPinId !== pinId && l.toPinId !== pinId
    );
    if (this.selectedPinId === pinId) {
      this.selectedPinId = null;
    }
    this.syncVisuals();
    return true;
  }

  public beginMovePin(pinId: string): void {
    if (!this.pins.some((p) => p.id === pinId)) return;
    this.pendingMoveSnapshot = this.captureHistoryFrame();
    this.pendingMoveChanged = false;
  }

  public movePin(pinId: string, u: number, v: number): void {
    const idx = this.pins.findIndex((p) => p.id === pinId);
    if (idx < 0) return;
    const prev = this.pins[idx]!;
    const clampedU = Math.max(0.08, Math.min(0.92, u));
    const clampedV = Math.max(0.12, Math.min(0.88, v));
    if (
      Math.abs(prev.u - clampedU) < 0.0005 &&
      Math.abs(prev.v - clampedV) < 0.0005
    ) {
      return;
    }
    this.pendingMoveChanged = true;
    this.pins[idx] = {
      ...prev,
      u: clampedU,
      v: clampedV,
    };
    this.syncVisuals();
  }

  public commitMovePin(): void {
    if (this.pendingMoveSnapshot && this.pendingMoveChanged) {
      this.pushUndoSnapshot(this.pendingMoveSnapshot);
    }
    this.pendingMoveSnapshot = null;
    this.pendingMoveChanged = false;
  }

  public selectPinForString(pinId: string): CorkboardStringLink | null {
    if (!this.pins.some((p) => p.id === pinId)) return null;
    if (!this.selectedPinId) {
      this.selectedPinId = pinId;
      return null;
    }
    if (this.selectedPinId === pinId) {
      this.selectedPinId = null;
      return null;
    }

    const fromId = this.selectedPinId;
    this.selectedPinId = null;
    return this.linkPins(fromId, pinId, 'Forensic Link');
  }

  public clearPinSelection(): void {
    this.selectedPinId = null;
  }

  public linkPins(
    fromPinId: string,
    toPinId: string,
    tag = 'Linked Clue'
  ): CorkboardStringLink | null {
    if (fromPinId === toPinId) return null;
    const duplicate = this.links.find(
      (l) =>
        (l.fromPinId === fromPinId && l.toPinId === toPinId) ||
        (l.fromPinId === toPinId && l.toPinId === fromPinId)
    );
    if (duplicate) return duplicate;
    if (this.links.length >= MAX_LINKS) return null;

    const fromPin = this.pins.find((p) => p.id === fromPinId);
    const toPin = this.pins.find((p) => p.id === toPinId);
    const storyCheck =
      fromPin && toPin ? evaluateStoryConnection(fromPin, toPin) : null;

    if (storyCheck?.milestoneTitle) {
      this.completedMilestones.add(storyCheck.milestoneTitle);
    }

    const trimmedTag = tag.trim();
    const resolvedTag =
      (!trimmedTag ||
        trimmedTag === 'Linked Clue' ||
        trimmedTag === 'Forensic Link') &&
      storyCheck?.suggestedTag
        ? storyCheck.suggestedTag
        : trimmedTag || 'Forensic Link';

    this.pushUndoSnapshot();
    const link: CorkboardStringLink = {
      id: `link_${fromPinId}_${toPinId}`,
      fromPinId,
      toPinId,
      tag: resolvedTag,
      verifiedStoryConnection: Boolean(storyCheck?.verifiedStoryConnection),
    };
    this.links.push(link);
    this.syncVisuals();
    return link;
  }

  public updateLinkTag(linkId: string, tag: string): CorkboardStringLink | null {
    const idx = this.links.findIndex((l) => l.id === linkId);
    if (idx < 0) return null;
    this.pushUndoSnapshot();
    const nextTag = tag.trim() || 'Forensic Link';
    const updated: CorkboardStringLink = {
      ...this.links[idx]!,
      tag: nextTag,
    };
    this.links[idx] = updated;
    return updated;
  }

  public unlinkPins(linkId: string): boolean {
    const before = this.links.length;
    if (!this.links.some((l) => l.id === linkId)) return false;
    this.pushUndoSnapshot();
    this.links = this.links.filter((l) => l.id !== linkId);
    if (this.links.length !== before) {
      this.syncVisuals();
      return true;
    }
    return false;
  }

  public undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(this.captureHistoryFrame());
    this.pins = prev.pins.map((p) => ensurePinHasPlate({ ...p }));
    this.unpinnedPins = prev.unpinnedPins.map((p) => ensurePinHasPlate({ ...p }));
    this.links = prev.links.map((l) => ({ ...l }));
    this.selectedPinId = null;
    this.syncVisuals();
    return true;
  }

  public redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.captureHistoryFrame());
    this.pins = next.pins.map((p) => ensurePinHasPlate({ ...p }));
    this.unpinnedPins = next.unpinnedPins.map((p) => ensurePinHasPlate({ ...p }));
    this.links = next.links.map((l) => ({ ...l }));
    this.selectedPinId = null;
    this.syncVisuals();
    return true;
  }

  public saveToStorage(storage?: Storage | null): boolean {
    const target =
      storage ??
      (typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? (globalThis.localStorage as Storage | undefined) ?? null
        : null);
    if (!target) return false;

    const serializePinList = (
      list: readonly CorkboardPin[],
      photoMode: 'full' | 'compact' | 'none'
    ) =>
      list.map((p) => {
        const isRealCapture =
          p.id.startsWith('photo_') || p.id.startsWith('darkroom_print_');
        let storedUrl: string | undefined;
        if (isRealCapture) {
          if (photoMode === 'full') storedUrl = p.dataUrl;
          else if (photoMode === 'compact') storedUrl = p.syncDataUrl ?? p.dataUrl;
        }
        return {
          ...p,
          dataUrl: storedUrl,
          syncDataUrl: photoMode === 'none' ? undefined : p.syncDataUrl,
        };
      });

    const buildPayload = (photoMode: 'full' | 'compact' | 'none') =>
      JSON.stringify({
        version: 1,
        act3PanelUnlocked: this.act3PanelUnlocked,
        completedMilestones: Array.from(this.completedMilestones),
        pins: serializePinList(this.pins, photoMode),
        unpinnedPins: serializePinList(this.unpinnedPins, photoMode),
        links: this.links,
      });

    try {
      target.setItem(BUREAU_CORKBOARD_STORAGE_KEY, buildPayload('full'));
      return true;
    } catch {
      try {
        target.setItem(BUREAU_CORKBOARD_STORAGE_KEY, buildPayload('compact'));
        return true;
      } catch {
        try {
          target.setItem(BUREAU_CORKBOARD_STORAGE_KEY, buildPayload('none'));
          return true;
        } catch {
          return false;
        }
      }
    }
  }

  public loadFromStorage(storage?: Storage | null): boolean {
    const target =
      storage ??
      (typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? (globalThis.localStorage as Storage | undefined) ?? null
        : null);
    if (!target) return false;

    try {
      const raw = target.getItem(BUREAU_CORKBOARD_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as {
        version?: number;
        act3PanelUnlocked?: boolean;
        completedMilestones?: string[];
        pins?: CorkboardPin[];
        unpinnedPins?: CorkboardPin[];
        links?: CorkboardStringLink[];
      };
      if (!Array.isArray(parsed.pins) || parsed.pins.length === 0) {
        return false;
      }

      const deserializePin = (p: CorkboardPin) =>
        ensurePinHasPlate({
          id: String(p.id),
          title: String(p.title),
          subtitle: String(p.subtitle ?? ''),
          category: p.category ?? 'dossier',
          u: Math.max(0.08, Math.min(0.92, Number(p.u) || 0.5)),
          v: Math.max(0.12, Math.min(0.88, Number(p.v) || 0.5)),
          dataUrl: typeof p.dataUrl === 'string' ? p.dataUrl : undefined,
          syncDataUrl:
            typeof p.syncDataUrl === 'string' ? p.syncDataUrl : undefined,
          description:
            typeof p.description === 'string' ? p.description : undefined,
          backNote: typeof p.backNote === 'string' ? p.backNote : undefined,
          flag: p.flag ?? 'unreviewed',
          removable: p.removable,
          capturedAtLabel: p.capturedAtLabel,
          locationId: p.locationId,
          subjectTag: p.subjectTag,
          capturedBy: p.capturedBy,
          zoomLabel: p.zoomLabel,
        });

      this.pins = parsed.pins.slice(0, MAX_PINS).map(deserializePin);
      if (Array.isArray(parsed.unpinnedPins)) {
        const activeIds = new Set(this.pins.map((p) => p.id));
        this.unpinnedPins = parsed.unpinnedPins
          .filter((p) => !activeIds.has(String(p.id)))
          .slice(0, MAX_PINS)
          .map(deserializePin);
      }

      if (Array.isArray(parsed.completedMilestones)) {
        for (const m of parsed.completedMilestones) {
          if (typeof m === 'string' && m.trim()) {
            this.completedMilestones.add(m.trim());
          }
        }
      }

      if (Array.isArray(parsed.links)) {
        const pinById = new Map(this.pins.map((p) => [p.id, p]));
        this.links = parsed.links
          .filter((l) => pinById.has(l.fromPinId) && pinById.has(l.toPinId))
          .slice(0, MAX_LINKS)
          .map((l) => {
            const pA = pinById.get(String(l.fromPinId));
            const pB = pinById.get(String(l.toPinId));
            const evalCheck =
              pA && pB ? evaluateStoryConnection(pA, pB) : null;
            if (evalCheck?.milestoneTitle) {
              this.completedMilestones.add(evalCheck.milestoneTitle);
            }
            return {
              id: String(l.id),
              fromPinId: String(l.fromPinId),
              toPinId: String(l.toPinId),
              tag: String(l.tag || 'Forensic Link'),
              verifiedStoryConnection:
                Boolean(l.verifiedStoryConnection) ||
                Boolean(evalCheck?.verifiedStoryConnection),
            };
          });
      }

      if (parsed.act3PanelUnlocked) {
        this.act3PanelUnlocked = true;
      }

      this.undoStack.length = 0;
      this.redoStack.length = 0;
      this.syncVisuals();
      return true;
    } catch {
      return false;
    }
  }

  public evaluateFinalReconstruction(
    answers: Partial<Record<FinalReconstructionSlotId, string>>
  ): FinalReconstructionEvaluation {
    const slotResults = {} as Record<FinalReconstructionSlotId, boolean>;
    let solvedCount = 0;

    for (const slot of FINAL_RECONSTRUCTION_SLOTS) {
      const ok = answers[slot.id] === slot.correctValue;
      slotResults[slot.id] = ok;
      if (ok) solvedCount += 1;
    }

    const allCorrect = solvedCount === FINAL_RECONSTRUCTION_SLOTS.length;
    const verdictSummary = allCorrect
      ? 'CASE 01 RECONSTRUCTION VERIFIED (5/5): Keshav Rao staged Locker #07 to expose Subba Rao & Pratap’s 11:42 AM Yard 4 cover-up—and has been calling Bureau 13 from inside the building all night!'
      : `RECONSTRUCTION INCOMPLETE (${solvedCount}/5 verified). Cross-check Darkroom Roll #09, the 0.18s Crossing Bell sync, and Locker #07 Size 7 chappal.`;

    return {
      solvedCount,
      totalSlots: FINAL_RECONSTRUCTION_SLOTS.length,
      allCorrect,
      slotResults,
      verdictSummary,
    };
  }

  private uvToWorld(u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
    const x = (0.5 - u) * BOARD_WIDTH_M;
    const y = BOARD_CENTER_Y + (0.5 - v) * BOARD_HEIGHT_M;
    return out.set(x, y, BOARD_FACE_Z);
  }

  private resolveCachedImage(dataUrl: string): HTMLImageElement | null {
    if (typeof Image === 'undefined') return null;
    const existing = this.imageCache.get(dataUrl);
    if (existing) {
      return existing.complete && existing.naturalWidth > 0 ? existing : null;
    }
    const img = new Image();
    img.onload = () => {
      this.syncVisuals();
    };
    img.src = dataUrl;
    this.imageCache.set(dataUrl, img);
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  private syncVisuals(): void {
    // 1. Update 3D brass thumbtack instances
    const pinCount = Math.min(MAX_PINS, this.pins.length);
    for (let i = 0; i < pinCount; i++) {
      const pin = this.pins[i]!;
      this.uvToWorld(pin.u, pin.v, this.tempPos);
      this.tempPos.z = BOARD_FACE_Z - 0.012;
      this.tempQuat.identity();
      this.tempScale.set(1, 1, 1);
      this.tempMatrix.compose(this.tempPos, this.tempQuat, this.tempScale);
      this.pinInstancedMesh.setMatrixAt(i, this.tempMatrix);
    }
    this.pinInstancedMesh.count = pinCount;
    this.pinInstancedMesh.instanceMatrix.needsUpdate = true;

    // 2. Update 3D oxblood red string cylinders stretched cleanly between pin world coordinates
    let activeLinks = 0;
    for (let i = 0; i < this.links.length && activeLinks < MAX_LINKS; i++) {
      const link = this.links[i]!;
      const fromPin = this.pins.find((p) => p.id === link.fromPinId);
      const toPin = this.pins.find((p) => p.id === link.toPinId);
      if (!fromPin || !toPin) continue;

      this.uvToWorld(fromPin.u, fromPin.v, this.tempVecA);
      this.uvToWorld(toPin.u, toPin.v, this.tempVecB);
      const dist = this.tempVecA.distanceTo(this.tempVecB);
      if (dist < 0.01) continue;

      this.tempPos
        .copy(this.tempVecA)
        .add(this.tempVecB)
        .multiplyScalar(0.5);
      this.tempPos.z = BOARD_FACE_Z - 0.016;
      this.tempDir.copy(this.tempVecB).sub(this.tempVecA).normalize();
      this.tempQuat.setFromUnitVectors(this.upVec, this.tempDir);
      this.tempScale.set(1, dist, 1);
      this.tempMatrix.compose(this.tempPos, this.tempQuat, this.tempScale);
      this.stringInstancedMesh.setMatrixAt(activeLinks, this.tempMatrix);
      activeLinks += 1;
    }
    this.stringInstancedMesh.count = activeLinks;
    this.stringInstancedMesh.instanceMatrix.needsUpdate = true;

    // 3. Re-composite pinned 2D photographs & evidence plates onto the 3D corkboard's dynamic CanvasTexture
    if (this.cardLayerCanvas) {
      const ctx = this.cardLayerCanvas.getContext('2d');
      if (ctx) {
        const cw = this.cardLayerCanvas.width;
        const ch = this.cardLayerCanvas.height;
        ctx.clearRect(0, 0, cw, ch);

        for (const pin of this.pins) {
          const px = pin.u * cw;
          const py = pin.v * ch;
          const cardW = 148;
          const cardH = 148;
          const left = px - cardW * 0.5;
          const top = py - 10;

          // Subtle drop shadow against corkboard
          ctx.fillStyle = 'rgba(9, 9, 11, 0.34)';
          ctx.fillRect(left + 3, top + 4, cardW, cardH);

          // Archival matte card stock
          ctx.fillStyle =
            pin.category === 'photo' || pin.category === 'darkroom'
              ? '#EFECE6'
              : pin.category === 'note'
                ? '#E6D49C'
                : '#D8C7A8';
          ctx.fillRect(left, top, cardW, cardH);
          ctx.strokeStyle = '#2B2824';
          ctx.lineWidth = 2;
          ctx.strokeRect(left, top, cardW, cardH);

          // Exact 4:3 photograph / archival plate window (132×99) rendered directly onto the 3D South Wall
          const imgX = left + 8;
          const imgY = top + 10;
          const imgW = cardW - 16; // 132
          const imgH = 99; // exact 4:3
          const img = pin.dataUrl ? this.resolveCachedImage(pin.dataUrl) : null;
          if (img) {
            const srcRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
            const dstRatio = imgW / imgH;
            let sx = 0;
            let sy = 0;
            let sw = img.naturalWidth;
            let sh = img.naturalHeight;
            if (srcRatio > dstRatio) {
              sw = img.naturalHeight * dstRatio;
              sx = (img.naturalWidth - sw) * 0.5;
            } else {
              sh = img.naturalWidth / dstRatio;
              sy = (img.naturalHeight - sh) * 0.5;
            }
            ctx.drawImage(img, sx, sy, sw, sh, imgX, imgY, imgW, imgH);
            ctx.strokeStyle = 'rgba(20, 20, 23, 0.25)';
            ctx.lineWidth = 1;
            ctx.strokeRect(imgX, imgY, imgW, imgH);
          } else {
            ctx.fillStyle = '#1D1C1B';
            ctx.fillRect(imgX, imgY, imgW, imgH);
          }

          // Preserved descriptive caption underneath photograph
          ctx.fillStyle = '#141417';
          ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
          ctx.fillText(pin.title.slice(0, 20), left + 8, top + 124);
          ctx.fillStyle = '#4B463F';
          ctx.font = '9px ui-monospace, monospace';
          ctx.fillText(pin.subtitle.slice(0, 24), left + 8, top + 138);
        }

        this.cardLayerTexture.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.imageCache.clear();
    this.cardLayerMesh.geometry.dispose();
    (this.cardLayerMesh.material as THREE.Material).dispose();
    this.cardLayerTexture.dispose();

    this.pinInstancedMesh.geometry.dispose();
    (this.pinInstancedMesh.material as THREE.Material).dispose();

    this.stringInstancedMesh.geometry.dispose();
    (this.stringInstancedMesh.material as THREE.Material).dispose();
  }
}
