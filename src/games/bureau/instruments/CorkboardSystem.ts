import * as THREE from 'three';
import type {
  BureauSyncedLink,
  BureauSyncedPin,
} from '../../../shared/protocol.ts';

export interface CorkboardPinCard {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly category: 'photo' | 'dossier' | 'audio' | 'registry' | 'darkroom';
  u: number; // 0 (left) -> 1 (right) when facing South Wall
  v: number; // 0 (top) -> 1 (bottom)
  readonly dataUrl?: string;
  readonly backNote?: string;
}

export interface CorkboardRedStringLink {
  readonly id: string;
  readonly fromPinId: string;
  readonly toPinId: string;
  readonly tag: string;
}

export type FinalReconstructionSlotId =
  | 'the_killer'
  | 'body_in_locker_7'
  | 'real_crash_hour'
  | 'hidden_5th_conspirator'
  | 'killers_location';

export interface FinalReconstructionOption {
  readonly value: string;
  readonly label: string;
  readonly evidenceHint: string;
}

export interface FinalReconstructionSlot {
  readonly id: FinalReconstructionSlotId;
  readonly prompt: string;
  readonly options: readonly FinalReconstructionOption[];
  readonly correctValue: string;
}

export interface FinalReconstructionEvaluation {
  readonly solvedCount: number;
  readonly totalSlots: number;
  readonly allCorrect: boolean;
  readonly slotResults: Readonly<Record<FinalReconstructionSlotId, boolean>>;
  readonly verdictSummary: string;
}

export const FINAL_RECONSTRUCTION_SLOTS: readonly FinalReconstructionSlot[] = [
  {
    id: 'the_killer',
    prompt: '1. The Killer',
    correctValue: 'inspector_pratap',
    options: [
      {
        value: 'inspector_pratap',
        label: 'Inspector Pratap (Railway Police)',
        evidenceHint: 'Roll #09 daylight bribe negative',
      },
      {
        value: 'tea_stall_owner',
        label: 'Deccan Tea Stall Proprietor',
        evidenceHint: 'Witness across Secunderabad Road',
      },
      {
        value: 'mortuary_clerk',
        label: 'Jubilee Mortuary Night Clerk',
        evidenceHint: 'Signed intake sheet under duress',
      },
    ],
  },
  {
    id: 'body_in_locker_7',
    prompt: '2. Body in Locker 7',
    correctValue: 'keshav_rao',
    options: [
      {
        value: 'unknown_vagrant',
        label: 'Unidentified Yard Trespasser',
        evidenceHint: 'Official 1997 police report claim',
      },
      {
        value: 'keshav_rao',
        label: 'Keshav Rao (6\'1", Size 10 Boot)',
        evidenceHint: 'Matches Archivist CRT railway ID & mortuary log',
      },
      {
        value: 'subba_rao',
        label: 'Subba Rao (Missing Informant)',
        evidenceHint: 'Still active on Red Line 2',
      },
    ],
  },
  {
    id: 'real_crash_hour',
    prompt: '3. Real Crash Hour',
    correctValue: '11_42_am',
    options: [
      {
        value: '11_42_pm',
        label: '11:42 PM (Monsoon Midnight)',
        evidenceHint: 'Falsified Yard 4 dispatch sheet',
      },
      {
        value: '11_42_am',
        label: '11:42 AM (Broad Daylight)',
        evidenceHint: '67° sharp west shadow on Track 4 negative',
      },
      {
        value: '03_15_am',
        label: '03:15 AM (Goods Express)',
        evidenceHint: 'Scheduled freight window',
      },
    ],
  },
  {
    id: 'hidden_5th_conspirator',
    prompt: '4. Hidden 5th Conspirator',
    correctValue: 'subba_rao',
    options: [
      {
        value: 'subba_rao',
        label: 'Subba Rao (Prev. Tenant · Room 13)',
        evidenceHint: 'Photographed taking bribe on Roll #09',
      },
      {
        value: 'yard_signalman',
        label: 'Signal Cabin Operator #4',
        evidenceHint: 'On leave during 1997 incident',
      },
      {
        value: 'bank_manager',
        label: 'Mint Compound Vault Clerk',
        evidenceHint: 'No Yard 4 access clearance',
      },
    ],
  },
  {
    id: 'killers_location',
    prompt: '5. Killer\'s Location',
    correctValue: 'inside_building',
    options: [
      {
        value: 'secunderabad_station',
        label: 'Secunderabad Junction Concourse',
        evidenceHint: 'Would yield >2.4s crossing bell delay',
      },
      {
        value: 'deccan_tea_stall',
        label: 'Across Road at Deccan Tea Stall',
        evidenceHint: 'Watcher distracted Bureau 13 with match flare',
      },
      {
        value: 'inside_building',
        label: 'Inside Bureau 13 Building (Upper Floor)',
        evidenceHint: '0.18s acoustic bell delay + Red Line 2 intercom',
      },
    ],
  },
];

export interface CorkboardSnapshot {
  readonly boardViewActive: boolean;
  readonly act3PanelUnlocked: boolean;
  readonly pins: readonly CorkboardPinCard[];
  readonly links: readonly CorkboardRedStringLink[];
  readonly selectedPinId: string | null;
}

// South Wall Corkboard world bounds (matches GiantForensicCorkboard in BureauOfficeScene.ts)
const BOARD_CENTER_Y = 1.75;
const BOARD_Z = 3.888;
const BOARD_USABLE_W = 2.96;
const BOARD_USABLE_H = 1.46;
const MAX_PINS = 24;
const MAX_LINKS = 32;

const INITIAL_PINS: readonly CorkboardPinCard[] = [
  {
    id: 'pin_agency_header',
    title: 'Bureau 13 · Case 01',
    subtitle: 'Lost Property · ₹500 Advance',
    category: 'dossier',
    u: 0.16,
    v: 0.2,
    backNote: 'Opened by Subba Rao on Red Line 2.',
  },
  {
    id: 'pin_clock_1142',
    title: 'Stopped Clock · 11:42',
    subtitle: 'Minute-0 Anomaly',
    category: 'dossier',
    u: 0.5,
    v: 0.22,
    backNote: 'Both wall clock and tea stall chalk read 11:42.',
  },
  {
    id: 'pin_yard4_map',
    title: 'Yard 4 Schematic',
    subtitle: 'Secunderabad Track 4',
    category: 'registry',
    u: 0.82,
    v: 0.24,
    backNote: '1997 staged derailment site.',
  },
];

/**
 * Interactive 3D Corkboard & Red-String Linker (`CorkboardSystem.ts`).
 * - Renders pinned cards on a single crisp dynamic canvas layer + instanced 3D brass pins
 *   + instanced 3D taut oxblood red strings (`#9B1C1C`) mounted flush on the South Wall
 *   corkboard (only 3 total draw calls regardless of pin/string count!).
 * - Smoothly eases the 3D camera into board view when inspecting the corkboard.
 * - Houses the Final 5-Pin Reconstruction Panel for Act III.
 */
export class BureauCorkboardSystem {
  public readonly root: THREE.Group;

  private readonly cardLayerPlane: THREE.Mesh;
  private readonly cardLayerCanvas: HTMLCanvasElement | null;
  private readonly cardLayerTexture: THREE.Texture;
  private readonly brassPinsInstanced: THREE.InstancedMesh;
  private readonly redStringsInstanced: THREE.InstancedMesh;
  private readonly ownedResources: Array<{ dispose: () => void }> = [];

  private pins: CorkboardPinCard[] = INITIAL_PINS.map((p) => ({ ...p }));
  private links: CorkboardRedStringLink[] = [
    {
      id: 'link_init_1',
      fromPinId: 'pin_clock_1142',
      toPinId: 'pin_yard4_map',
      tag: '11:42 timestamp match',
    },
  ];
  private selectedPinId: string | null = null;
  private boardViewActive = false;
  private act3PanelUnlocked = false;

  // Camera easing scratch vectors (zero per-frame heap allocations)
  private readonly targetCamPos = new THREE.Vector3(0, BOARD_CENTER_Y, 1.52);
  private readonly targetLookAt = new THREE.Vector3(0, BOARD_CENTER_Y, 3.9);
  private readonly savedCamPos = new THREE.Vector3(0, 1.62, 1.35);
  private readonly savedCamQuat = new THREE.Quaternion();
  private readonly dummyMatrix = new THREE.Matrix4();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyScale = new THREE.Vector3();
  private readonly pA = new THREE.Vector3();
  private readonly pB = new THREE.Vector3();
  private readonly segDir = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'BureauCorkboardDynamicLayer';

    // 1) Dynamic composite card layer rendered onto a single plane (1 draw call)
    if (typeof document !== 'undefined') {
      this.cardLayerCanvas = document.createElement('canvas');
      this.cardLayerCanvas.width = 1024;
      this.cardLayerCanvas.height = 512;
      const tex = new THREE.CanvasTexture(this.cardLayerCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.cardLayerTexture = tex;
    } else {
      this.cardLayerCanvas = null;
      const data = new Uint8Array(4 * 4 * 4);
      const tex = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
      tex.needsUpdate = true;
      this.cardLayerTexture = tex;
    }
    this.ownedResources.push(this.cardLayerTexture);

    const layerGeo = new THREE.PlaneGeometry(BOARD_USABLE_W, BOARD_USABLE_H);
    const layerMat = new THREE.MeshBasicMaterial({
      map: this.cardLayerTexture,
      transparent: true,
      depthWrite: false,
    });
    this.ownedResources.push(layerGeo, layerMat);

    this.cardLayerPlane = new THREE.Mesh(layerGeo, layerMat);
    this.cardLayerPlane.name = 'CorkboardPinnedCardsLayer';
    this.cardLayerPlane.position.set(0, BOARD_CENTER_Y, BOARD_Z);
    this.cardLayerPlane.rotation.y = Math.PI;
    this.root.add(this.cardLayerPlane);

    // 2) Instanced 3D Brass Push-Pins (1 draw call)
    const pinGeo = new THREE.CylinderGeometry(0.014, 0.01, 0.026, 8);
    pinGeo.rotateX(Math.PI * 0.5);
    const pinMat = new THREE.MeshStandardMaterial({
      color: '#D4A359',
      roughness: 0.3,
      metalness: 0.85,
    });
    this.ownedResources.push(pinGeo, pinMat);
    this.brassPinsInstanced = new THREE.InstancedMesh(pinGeo, pinMat, MAX_PINS);
    this.brassPinsInstanced.name = 'CorkboardBrassPinsInstanced';
    this.brassPinsInstanced.castShadow = false;
    this.brassPinsInstanced.receiveShadow = false;
    this.root.add(this.brassPinsInstanced);

    // 3) Instanced 3D Taut Oxblood Red Strings (#9B1C1C) (1 draw call)
    const strGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 1.0, 6);
    const strMat = new THREE.MeshStandardMaterial({
      color: '#9B1C1C',
      roughness: 0.72,
      metalness: 0.05,
    });
    this.ownedResources.push(strGeo, strMat);
    this.redStringsInstanced = new THREE.InstancedMesh(
      strGeo,
      strMat,
      MAX_LINKS
    );
    this.redStringsInstanced.name = 'CorkboardRedStringsInstanced';
    this.redStringsInstanced.castShadow = false;
    this.redStringsInstanced.receiveShadow = false;
    this.root.add(this.redStringsInstanced);

    this.syncVisuals();
  }

  public isBoardViewActive(): boolean {
    return this.boardViewActive;
  }

  public enterBoardView(camera?: THREE.Camera): void {
    if (camera && !this.boardViewActive) {
      this.savedCamPos.copy(camera.position);
      this.savedCamQuat.copy(camera.quaternion);
    }
    this.boardViewActive = true;
  }

  public exitBoardView(): void {
    this.boardViewActive = false;
    this.selectedPinId = null;
  }

  public unlockAct3ReconstructionPanel(): void {
    this.act3PanelUnlocked = true;
  }

  public isAct3PanelUnlocked(): boolean {
    return this.act3PanelUnlocked || this.pins.length >= 5;
  }

  public pinEvidence(input: {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly category: CorkboardPinCard['category'];
    readonly dataUrl?: string;
    readonly backNote?: string;
    readonly u?: number;
    readonly v?: number;
  }): CorkboardPinCard {
    const existing = this.pins.find((p) => p.id === input.id);
    if (existing) {
      return existing;
    }

    const idx = this.pins.length;
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const defaultU = Math.min(0.88, Math.max(0.12, 0.16 + col * 0.23));
    const defaultV = Math.min(0.84, Math.max(0.18, 0.22 + row * 0.32));

    const card: CorkboardPinCard = {
      id: input.id,
      title: input.title,
      subtitle: input.subtitle,
      category: input.category,
      u: input.u ?? defaultU,
      v: input.v ?? defaultV,
      dataUrl: input.dataUrl,
      backNote: input.backNote,
    };

    if (this.pins.length < MAX_PINS) {
      this.pins.push(card);
      this.syncVisuals();
    }
    return card;
  }

  public movePin(pinId: string, u: number, v: number): boolean {
    const pin = this.pins.find((p) => p.id === pinId);
    if (!pin) return false;
    pin.u = Math.max(0.08, Math.min(0.92, u));
    pin.v = Math.max(0.12, Math.min(0.88, v));
    this.syncVisuals();
    return true;
  }

  public selectPinForString(pinId: string | null): CorkboardRedStringLink | null {
    if (!pinId) {
      this.selectedPinId = null;
      return null;
    }
    if (!this.selectedPinId) {
      this.selectedPinId = pinId;
      return null;
    }
    if (this.selectedPinId === pinId) {
      this.selectedPinId = null;
      return null;
    }
    const created = this.linkPins(this.selectedPinId, pinId, 'Forensic link');
    this.selectedPinId = null;
    return created;
  }

  public linkPins(
    fromPinId: string,
    toPinId: string,
    tag = 'Linked exhibit'
  ): CorkboardRedStringLink | null {
    if (fromPinId === toPinId) return null;
    const hasFrom = this.pins.some((p) => p.id === fromPinId);
    const hasTo = this.pins.some((p) => p.id === toPinId);
    if (!hasFrom || !hasTo) return null;

    const duplicate = this.links.find(
      (l) =>
        (l.fromPinId === fromPinId && l.toPinId === toPinId) ||
        (l.fromPinId === toPinId && l.toPinId === fromPinId)
    );
    if (duplicate) return duplicate;
    if (this.links.length >= MAX_LINKS) return null;

    const link: CorkboardRedStringLink = {
      id: `link_${fromPinId}_${toPinId}`,
      fromPinId,
      toPinId,
      tag: tag.trim() || 'Linked exhibit',
    };
    this.links.push(link);
    this.syncVisuals();
    return link;
  }

  public unlinkPins(linkId: string): boolean {
    const next = this.links.filter((l) => l.id !== linkId);
    if (next.length === this.links.length) return false;
    this.links = next;
    this.syncVisuals();
    return true;
  }

  /**
   * Reconciles server-authoritative multiplayer Corkboard pins and oxblood red-string links
   * onto the 3D South Wall Corkboard without disrupting local solo tests.
   */
  public applyServerEvidenceSync(
    serverPins: readonly BureauSyncedPin[],
    serverLinks: readonly BureauSyncedLink[],
    boardSolved: boolean
  ): void {
    const existingDataUrls = new Map<string, string>();
    for (const p of this.pins) {
      if (p.dataUrl) existingDataUrls.set(p.id, p.dataUrl);
    }

    this.pins = serverPins.slice(0, MAX_PINS).map((p) => ({
      id: p.id,
      title: p.title,
      subtitle: p.subtitle,
      category: p.category,
      u: p.u,
      v: p.vCoord,
      backNote: p.backNote,
      dataUrl: existingDataUrls.get(p.id),
    }));

    this.links = serverLinks.slice(0, MAX_LINKS).map((l) => ({
      id: l.id,
      fromPinId: l.fromPinId,
      toPinId: l.toPinId,
      tag: l.tag,
    }));

    if (boardSolved || this.pins.length >= 5) {
      this.act3PanelUnlocked = true;
    }

    this.syncVisuals();
  }

  public updateCameraFocus(dtSec: number, camera: THREE.Camera): void {
    if (!this.boardViewActive) return;
    const smooth = 1 - Math.exp(-9 * Math.max(0.001, Math.min(0.05, dtSec)));
    camera.position.lerp(this.targetCamPos, smooth);
    camera.lookAt(this.targetLookAt);
  }

  public evaluateFinalReconstruction(
    answers: Partial<Record<FinalReconstructionSlotId, string>>
  ): FinalReconstructionEvaluation {
    const slotResults: Record<FinalReconstructionSlotId, boolean> = {
      the_killer: false,
      body_in_locker_7: false,
      real_crash_hour: false,
      hidden_5th_conspirator: false,
      killers_location: false,
    };

    let solvedCount = 0;
    for (const slot of FINAL_RECONSTRUCTION_SLOTS) {
      const ok = answers[slot.id] === slot.correctValue;
      slotResults[slot.id] = ok;
      if (ok) solvedCount++;
    }

    const allCorrect = solvedCount === FINAL_RECONSTRUCTION_SLOTS.length;
    const verdictSummary = allCorrect
      ? 'CASE 01 RECONSTRUCTION VERIFIED: Inspector Pratap & Subba Rao staged the 11:42 AM Yard 4 derailment around Keshav Rao\'s body in Locker #07 — and Subba Rao is calling from inside this building right now.'
      : `${solvedCount} of ${FINAL_RECONSTRUCTION_SLOTS.length} reconstruction pins verified. Cross-check the Darkroom negative, 0.18s audio delay, and Archivist CRT mortuary log.`;

    return {
      solvedCount,
      totalSlots: FINAL_RECONSTRUCTION_SLOTS.length,
      allCorrect,
      slotResults,
      verdictSummary,
    };
  }

  public getSnapshot(): CorkboardSnapshot {
    return {
      boardViewActive: this.boardViewActive,
      act3PanelUnlocked: this.isAct3PanelUnlocked(),
      pins: this.pins.map((p) => ({ ...p })),
      links: this.links.map((l) => ({ ...l })),
      selectedPinId: this.selectedPinId,
    };
  }

  private uvToBoardWorld(u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
    // Facing South Wall (+Z): left-to-right runs from +X to -X
    const worldX = (0.5 - u) * BOARD_USABLE_W;
    const worldY = BOARD_CENTER_Y + (0.5 - v) * BOARD_USABLE_H;
    return out.set(worldX, worldY, BOARD_Z - 0.012);
  }

  private syncVisuals(): void {
    // 1. Update 3D Instanced Brass Pins
    this.brassPinsInstanced.count = this.pins.length;
    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i]!;
      this.uvToBoardWorld(pin.u, pin.v, this.dummyPos);
      this.dummyPos.y += 0.075; // Top center of card
      this.dummyQuat.identity();
      this.dummyScale.set(1, 1, 1);
      this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.brassPinsInstanced.setMatrixAt(i, this.dummyMatrix);
    }
    this.brassPinsInstanced.instanceMatrix.needsUpdate = true;

    // 2. Update 3D Instanced Oxblood Red Strings (#9B1C1C)
    let activeStrings = 0;
    for (let i = 0; i < this.links.length; i++) {
      const link = this.links[i]!;
      const from = this.pins.find((p) => p.id === link.fromPinId);
      const to = this.pins.find((p) => p.id === link.toPinId);
      if (!from || !to) continue;

      this.uvToBoardWorld(from.u, from.v, this.pA);
      this.uvToBoardWorld(to.u, to.v, this.pB);
      this.pA.y += 0.075;
      this.pB.y += 0.075;
      this.pA.z -= 0.01;
      this.pB.z -= 0.01;

      this.segDir.subVectors(this.pB, this.pA);
      const len = this.segDir.length();
      if (len < 0.001) continue;

      this.dummyPos.addVectors(this.pA, this.pB).multiplyScalar(0.5);
      this.segDir.divideScalar(len);
      this.dummyQuat.setFromUnitVectors(this.upAxis, this.segDir);
      this.dummyScale.set(1, len, 1);
      this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.redStringsInstanced.setMatrixAt(activeStrings, this.dummyMatrix);
      activeStrings++;
    }
    this.redStringsInstanced.count = activeStrings;
    this.redStringsInstanced.instanceMatrix.needsUpdate = true;

    // 3. Redraw composite 2D canvas layer of pinned index/Polaroid cards
    if (this.cardLayerCanvas) {
      const ctx = this.cardLayerCanvas.getContext('2d');
      if (ctx) {
        const w = this.cardLayerCanvas.width;
        const h = this.cardLayerCanvas.height;
        ctx.clearRect(0, 0, w, h);

        for (const pin of this.pins) {
          const cx = pin.u * w;
          const cy = pin.v * h;
          const cw = 152;
          const ch = 104;
          const x = cx - cw * 0.5;
          const y = cy - ch * 0.5;

          ctx.fillStyle = 'rgba(9, 9, 11, 0.34)';
          ctx.fillRect(x + 4, y + 5, cw, ch);

          ctx.fillStyle =
            pin.category === 'photo' || pin.category === 'darkroom'
              ? '#EFECE6'
              : '#D8C7A8';
          ctx.fillRect(x, y, cw, ch);

          ctx.strokeStyle =
            pin.category === 'darkroom'
              ? '#9B1C1C'
              : pin.category === 'audio'
                ? '#9FB3A8'
                : '#3A3D40';
          ctx.lineWidth = 3;
          ctx.strokeRect(x + 2, y + 2, cw - 4, ch - 4);

          ctx.fillStyle = '#141417';
          ctx.font = 'bold 14px Georgia, serif';
          ctx.fillText(pin.title.slice(0, 20), x + 10, y + 36);

          ctx.fillStyle = '#3A3D40';
          ctx.font = '11px monospace';
          ctx.fillText(pin.subtitle.slice(0, 22), x + 10, y + 58);

          ctx.fillStyle = '#9B1C1C';
          ctx.font = 'bold 10px monospace';
          ctx.fillText(pin.category.toUpperCase(), x + 10, y + 86);
        }

        this.cardLayerTexture.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    for (const res of this.ownedResources) {
      res.dispose();
    }
    this.ownedResources.length = 0;
  }
}
