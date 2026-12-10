import * as THREE from 'three';
import { createBureauSignageTexture } from '../world/BureauOfficeShaders.ts';

export type InspectableEvidenceKind =
  | 'polaroid_photo'
  | 'dusty_cardboard_box'
  | 'manila_dossier'
  | 'id_card'
  | 'darkroom_motto_plaque'
  | 'railway_clock';

export interface InspectableEvidenceItem {
  readonly id: string;
  readonly kind: InspectableEvidenceKind;
  readonly title: string;
  readonly subtitle: string;
  readonly frontCaption: string;
  readonly backNote: string;
  readonly description?: string;
  readonly capturedAtLabel?: string;
  readonly locationLabel?: string;
  readonly subjectTag?: string;
  readonly capturedBy?: string;
  readonly customFrontDataUrl?: string;
  readonly customFrontTexture?: THREE.Texture;
}

export interface EvidenceInspectorSnapshot {
  readonly active: boolean;
  readonly item: InspectableEvidenceItem | null;
  readonly zoomFactor: number;
  readonly rotXRad: number;
  readonly rotYRad: number;
  readonly viewingUndersideOrBack: boolean;
  readonly undersideRevealed: boolean;
}

function createEvidenceFaceTexture(
  title: string,
  lines: readonly string[],
  theme: 'parchment' | 'cardboard' | 'underside_roll09' | 'id_card' | 'polaroid_back'
): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) {
      const off = i * 4;
      data[off] = theme === 'underside_roll09' ? 160 : 215;
      data[off + 1] = theme === 'underside_roll09' ? 40 : 200;
      data[off + 2] = theme === 'cardboard' ? 110 : 175;
      data[off + 3] = 255;
    }
    const fallback = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (theme === 'cardboard') {
      ctx.fillStyle = '#8F6E4A';
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(68, 128, 376, 256);
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 5;
      ctx.strokeRect(76, 136, 360, 240);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 30px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, 256, 224);
      ctx.font = '20px monospace';
      lines.forEach((ln, idx) => ctx.fillText(ln, 256, 274 + idx * 34));
    } else if (theme === 'underside_roll09') {
      ctx.fillStyle = '#73573A';
      ctx.fillRect(0, 0, 512, 512);
      // Duct tape strips holding metal 35mm canister
      ctx.fillStyle = '#B8A88A';
      ctx.fillRect(116, 180, 280, 152);
      ctx.fillStyle = '#1B1D21';
      ctx.fillRect(176, 198, 160, 116);
      ctx.fillStyle = '#9B1C1C';
      ctx.fillRect(184, 212, 144, 88);
      ctx.fillStyle = '#EFECE6';
      ctx.font = 'bold 28px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('ROLL #09', 256, 252);
      ctx.font = 'bold 16px monospace';
      ctx.fillText('11:42 — DO NOT DEVELOP', 256, 282);
    } else if (theme === 'id_card') {
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = '#25332E';
      ctx.fillRect(0, 0, 512, 92);
      ctx.fillStyle = '#EFECE6';
      ctx.font = 'bold 24px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('SOUTH CENTRAL RAILWAY · SECUNDERABAD', 256, 56);
      ctx.fillStyle = '#141417';
      ctx.textAlign = 'left';
      ctx.font = 'bold 24px monospace';
      ctx.fillText(title, 36, 154);
      ctx.font = '20px monospace';
      lines.forEach((ln, idx) => ctx.fillText(ln, 36, 206 + idx * 40));
    } else if (theme === 'polaroid_back') {
      ctx.fillStyle = '#EAE4D7';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = 'rgba(20,20,23,0.18)';
      ctx.lineWidth = 2;
      for (let y = 96; y < 440; y += 44) {
        ctx.beginPath();
        ctx.moveTo(40, y);
        ctx.lineTo(472, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#22201E';
      ctx.font = 'italic 24px Georgia, serif';
      ctx.textAlign = 'left';
      ctx.fillText(title, 44, 84);
      ctx.font = '20px Georgia, serif';
      lines.forEach((ln, idx) => ctx.fillText(ln, 44, 134 + idx * 44));
    } else {
      ctx.fillStyle = '#D8C7A8';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 4;
      ctx.strokeRect(20, 20, 472, 472);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('BUREAU 13 // CASE 01 EXHIBIT', 42, 68);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 26px Georgia, serif';
      ctx.fillText(title, 42, 120);
      ctx.font = '19px Georgia, serif';
      lines.forEach((ln, idx) => ctx.fillText(ln, 42, 174 + idx * 36));
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads a captured 4:3 photograph `dataUrl` into a tracked `THREE.CanvasTexture`
 * (`SRGBColorSpace`) so the 3D Evidence Inspector displays the actual photograph
 * instead of falling back to a beige text card. Headless-safe.
 */
function createPhotoDataUrlTexture(
  dataUrl: string,
  title: string,
  subtitle: string
): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 36;
      data[i + 1] = 34;
      data[i + 2] = 32;
      data[i + 3] = 255;
    }
    const dt = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
    dt.colorSpace = THREE.SRGBColorSpace;
    dt.needsUpdate = true;
    return dt;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#141417';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#D8C7A8';
    ctx.font = 'bold 18px ui-monospace, monospace';
    ctx.fillText(title.slice(0, 40), 28, 224);
    ctx.fillStyle = '#9FB3A8';
    ctx.font = '13px ui-monospace, monospace';
    ctx.fillText(subtitle.slice(0, 52), 28, 252);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  if (typeof Image !== 'undefined' && dataUrl.length > 0) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Cover-fit into exact 4:3 frame
      const srcRatio = img.width / Math.max(1, img.height);
      const dstRatio = canvas.width / canvas.height;
      let sx = 0;
      let sy = 0;
      let sw = img.width;
      let sh = img.height;
      if (srcRatio > dstRatio) {
        sw = img.height * dstRatio;
        sx = (img.width - sw) * 0.5;
      } else {
        sh = img.width / dstRatio;
        sy = (img.height - sh) * 0.5;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      tex.needsUpdate = true;
    };
    img.src = dataUrl;
  }

  return tex;
}

/**
 * Renders the clean archival matte paper print backing (with preserved title & subtitle
 * typography directly beneath the 4:3 photographic window).
 */
function createArchivalPrintFrameTexture(
  title: string,
  subtitle: string
): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array(4 * 4 * 4).fill(236);
    const dt = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
    dt.colorSpace = THREE.SRGBColorSpace;
    dt.needsUpdate = true;
    return dt;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#EFECE6';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(20, 20, 23, 0.16)';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

    // Subtle recessed mount border where 4:3 photograph sits
    ctx.fillStyle = '#141417';
    ctx.fillRect(36, 28, 440, 330);

    // Preserved descriptive caption printed cleanly beneath the photograph
    ctx.fillStyle = '#141417';
    ctx.font = 'bold 21px Inter, system-ui, sans-serif';
    ctx.fillText(title.slice(0, 34), 38, 398);

    ctx.fillStyle = '#4B463F';
    ctx.font = '15px ui-monospace, monospace';
    ctx.fillText(subtitle.slice(0, 46), 38, 428);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 3D Evidence Inspector (`EvidenceInspector.ts`).
 * Smoothly animates any Polaroid, ledger, ID card, or physical item (including
 * the dusty cardboard box with Roll #09 taped underneath) directly in front of
 * the active camera for 360° drag inspection, scroll/pinch zoom, and Pin to Corkboard /
 * Show to Squad actions.
 */
export class BureauEvidenceInspector {
  public readonly root: THREE.Group;
  private readonly holderPivot: THREE.Group;
  private readonly inspectKeyLight: THREE.PointLight;

  private active = false;
  private currentItem: InspectableEvidenceItem | null = null;
  private currentMeshGroup: THREE.Group | null = null;
  private ownedResources: Array<{ dispose: () => void }> = [];

  // Smooth spring / damping state
  private targetRotX = 0.08;
  private targetRotY = 0;
  private currRotX = 0.08;
  private currRotY = 0;
  private targetZoom = 1.0;
  private currZoom = 1.0;
  private blend01 = 0;
  private undersideRevealed = false;

  // Scratch vectors (zero per-frame heap allocations)
  private readonly camForward = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private readonly targetWorldPos = new THREE.Vector3();
  private readonly localBottomDir = new THREE.Vector3();
  private readonly toCamDir = new THREE.Vector3();

  private readonly onUndersideDiscovered?: (item: InspectableEvidenceItem) => void;

  constructor(options?: {
    readonly onUndersideDiscovered?: (item: InspectableEvidenceItem) => void;
  }) {
    this.onUndersideDiscovered = options?.onUndersideDiscovered;

    this.root = new THREE.Group();
    this.root.name = 'BureauEvidenceInspectorRig';
    this.root.visible = false;

    this.holderPivot = new THREE.Group();
    this.holderPivot.name = 'EvidenceInspectorPivot';
    this.root.add(this.holderPivot);

    // Non-shadowing local inspection key light so dark rooms still illuminate handheld evidence crisply
    this.inspectKeyLight = new THREE.PointLight('#EFECE6', 1.8, 2.2, 1.5);
    this.inspectKeyLight.position.set(0.28, 0.32, 0.48);
    this.inspectKeyLight.castShadow = false;
    this.root.add(this.inspectKeyLight);
  }

  public isActive(): boolean {
    return this.active;
  }

  public getCurrentItem(): InspectableEvidenceItem | null {
    return this.currentItem;
  }

  public open(item: InspectableEvidenceItem): void {
    this.disposeCurrentMesh();
    this.currentItem = item;
    this.active = true;
    this.root.visible = true;
    this.blend01 = 0;
    this.targetRotX = 0.1;
    this.targetRotY = 0;
    this.currRotX = 0.1;
    this.currRotY = -0.35;
    this.targetZoom = 1.0;
    this.currZoom = 0.72;
    this.undersideRevealed = false;

    const built = this.buildItemMesh(item);
    this.currentMeshGroup = built;
    this.holderPivot.add(built);
  }

  public close(): void {
    this.active = false;
    this.root.visible = false;
    this.currentItem = null;
    this.disposeCurrentMesh();
  }

  public dragRotate(deltaXPx: number, deltaYPx: number): void {
    if (!this.active) return;
    this.targetRotY += deltaXPx * 0.011;
    this.targetRotX = Math.max(
      -Math.PI * 0.95,
      Math.min(Math.PI * 0.95, this.targetRotX + deltaYPx * 0.011)
    );
  }

  public flipToBackOrUnderside(): void {
    if (!this.active || !this.currentItem) return;
    if (this.currentItem.kind === 'dusty_cardboard_box') {
      // Flip box bottom toward the camera to expose Roll #09 taped underneath
      this.targetRotX = Math.abs(this.targetRotX) > 1.2 ? 0.12 : -Math.PI * 0.56;
    } else {
      this.targetRotY += Math.PI;
    }
  }

  public zoomBy(deltaFactor: number): void {
    if (!this.active) return;
    this.targetZoom = Math.max(0.6, Math.min(1.55, this.targetZoom + deltaFactor));
  }

  public isViewingUndersideOrBack(): boolean {
    if (!this.active || !this.currentItem) return false;
    if (this.currentItem.kind === 'dusty_cardboard_box') {
      // Local -Y face points toward camera (+Z in holder space) when rotX < -0.85
      this.localBottomDir.set(0, -1, 0).applyEuler(this.holderPivot.rotation);
      return this.localBottomDir.z > 0.52;
    }
    const normY = Math.abs(((this.currRotY % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI);
    return normY < 0.85;
  }

  public update(dtSec: number, camera: THREE.Camera): void {
    if (!this.active) return;

    const step = Math.max(0.001, Math.min(0.05, dtSec));
    const smooth = 1 - Math.exp(-14 * step);

    this.blend01 += (1 - this.blend01) * smooth;
    this.currRotX += (this.targetRotX - this.currRotX) * smooth;
    this.currRotY += (this.targetRotY - this.currRotY) * smooth;
    this.currZoom += (this.targetZoom - this.currZoom) * smooth;

    // Anchor smoothly in front of active camera
    camera.getWorldPosition(this.camPos);
    camera.getWorldDirection(this.camForward);
    const distanceM = 0.62 / this.currZoom;
    this.targetWorldPos
      .copy(this.camPos)
      .addScaledVector(this.camForward, distanceM);

    this.root.position.copy(this.targetWorldPos);
    this.root.quaternion.copy(camera.quaternion);

    this.holderPivot.rotation.set(this.currRotX, this.currRotY, 0);
    const scale = 0.42 + 0.58 * this.blend01;
    this.holderPivot.scale.setScalar(scale);

    // Check if the player rotated the dusty cardboard box upside down to discover Roll #09
    if (
      !this.undersideRevealed &&
      this.currentItem?.kind === 'dusty_cardboard_box' &&
      this.isViewingUndersideOrBack()
    ) {
      this.undersideRevealed = true;
      this.onUndersideDiscovered?.(this.currentItem);
    }

    // Keep toCamDir unused warning silent
    this.toCamDir.set(0, 0, 1);
  }

  public getSnapshot(): EvidenceInspectorSnapshot {
    return {
      active: this.active,
      item: this.currentItem,
      zoomFactor: this.currZoom,
      rotXRad: this.currRotX,
      rotYRad: this.currRotY,
      viewingUndersideOrBack: this.isViewingUndersideOrBack(),
      undersideRevealed: this.undersideRevealed,
    };
  }

  private buildItemMesh(item: InspectableEvidenceItem): THREE.Group {
    const grp = new THREE.Group();
    grp.name = `InspectedEvidence_${item.id}`;

    const track = <T extends { dispose: () => void }>(res: T): T => {
      this.ownedResources.push(res);
      return res;
    };

    if (item.kind === 'dusty_cardboard_box') {
      const frontTex = track(
        createEvidenceFaceTexture(
          'Prev. Tenant — Room 13',
          ['Secunderabad Yard 4', 'Leftover Storage Carton'],
          'cardboard'
        )
      );
      const undersideTex = track(
        createEvidenceFaceTexture('ROLL #09', ['11:42 — DO NOT DEVELOP'], 'underside_roll09')
      );
      const plainSideMat = track(
        new THREE.MeshStandardMaterial({ color: '#8A6A47', roughness: 0.9 })
      );
      const frontMat = track(
        new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.88 })
      );
      const bottomMat = track(
        new THREE.MeshStandardMaterial({ map: undersideTex, roughness: 0.78 })
      );

      // BoxGeometry material order: [+x, -x, +y, -y (bottom!), +z (front), -z]
      const boxGeo = track(new THREE.BoxGeometry(0.28, 0.24, 0.28));
      const boxMesh = new THREE.Mesh(boxGeo, [
        plainSideMat,
        plainSideMat,
        frontMat,
        bottomMat,
        frontMat,
        plainSideMat,
      ]);
      grp.add(boxMesh);

      // Physical 35mm metal film canister ("Roll #09") taped directly onto the underside (-Y)
      const canisterGeo = track(new THREE.CylinderGeometry(0.024, 0.024, 0.068, 12));
      canisterGeo.rotateZ(Math.PI * 0.5);
      const canisterMat = track(
        new THREE.MeshStandardMaterial({
          color: '#9B1C1C',
          roughness: 0.35,
          metalness: 0.65,
        })
      );
      const canister = new THREE.Mesh(canisterGeo, canisterMat);
      canister.name = 'HiddenRoll09Canister';
      canister.position.set(0, -0.132, 0);
      grp.add(canister);
      return grp;
    }

    if (item.kind === 'polaroid_photo') {
      const frameTex = track(
        createArchivalPrintFrameTexture(item.title, item.subtitle)
      );
      const frameGeo = track(new THREE.BoxGeometry(0.28, 0.262, 0.006));
      const edgeMat = track(
        new THREE.MeshStandardMaterial({ color: '#E4DFD4', roughness: 0.78 })
      );
      const frontMountMat = track(
        new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.74 })
      );
      const backPaperMat = track(
        new THREE.MeshStandardMaterial({ color: '#EAE4D7', roughness: 0.86 })
      );
      grp.add(
        new THREE.Mesh(frameGeo, [
          edgeMat,
          edgeMat,
          edgeMat,
          edgeMat,
          frontMountMat,
          backPaperMat,
        ])
      );

      const frontTex =
        item.customFrontTexture ??
        (item.customFrontDataUrl
          ? track(
              createPhotoDataUrlTexture(
                item.customFrontDataUrl,
                item.title,
                item.subtitle
              )
            )
          : track(
              createEvidenceFaceTexture(
                item.title,
                [item.frontCaption, item.subtitle],
                'parchment'
              )
            ));
      const photoMat = track(
        new THREE.MeshStandardMaterial({
          map: frontTex,
          roughness: 0.36,
          metalness: 0.04,
        })
      );
      // Exact 4:3 rectangular photographic window (0.24m × 0.18m)
      const photoPlaneGeo = track(new THREE.PlaneGeometry(0.24, 0.18));
      const photoMesh = new THREE.Mesh(photoPlaneGeo, photoMat);
      photoMesh.name = 'ArchivalPhoto4x3Window';
      photoMesh.position.set(0, 0.025, 0.0038);
      grp.add(photoMesh);

      const backLines: string[] = [];
      if (item.capturedAtLabel || item.locationLabel) {
        backLines.push(
          [item.capturedAtLabel, item.locationLabel].filter(Boolean).join(' · ')
        );
      }
      if (item.capturedBy) {
        backLines.push(`Photographer: ${item.capturedBy}`);
      }
      const noteText = item.backNote || item.description || item.frontCaption;
      const wrapped = noteText.match(/.{1,30}(\s|$)/g) ?? [noteText];
      backLines.push(...wrapped);

      const backTex = track(
        createEvidenceFaceTexture(
          'Reverse · Archival Print',
          backLines.slice(0, 8),
          'polaroid_back'
        )
      );
      const backMat = track(
        new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.85 })
      );
      const backMesh = new THREE.Mesh(
        track(new THREE.PlaneGeometry(0.264, 0.246)),
        backMat
      );
      backMesh.position.set(0, 0, -0.0038);
      backMesh.rotation.y = Math.PI;
      grp.add(backMesh);
      return grp;
    }

    if (item.kind === 'railway_clock') {
      const clockTex = track(createBureauSignageTexture('railway_clock_1142'));
      const bezelGeo = track(new THREE.CylinderGeometry(0.16, 0.165, 0.045, 20));
      bezelGeo.rotateX(Math.PI * 0.5);
      const bezelMat = track(
        new THREE.MeshStandardMaterial({
          color: '#D4A359',
          roughness: 0.34,
          metalness: 0.82,
        })
      );
      const dialGeo = track(new THREE.CircleGeometry(0.142, 20));
      const dialMat = track(
        new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.32 })
      );
      const dial = new THREE.Mesh(dialGeo, dialMat);
      dial.position.set(0, 0, 0.024);
      grp.add(new THREE.Mesh(bezelGeo, bezelMat), dial);
      return grp;
    }

    // Default: Manila Dossier / ID Card / Framed Motto Plaque
    const isId = item.kind === 'id_card';
    const w = isId ? 0.22 : 0.26;
    const h = isId ? 0.15 : 0.32;
    const frontTex = track(
      item.kind === 'darkroom_motto_plaque'
        ? createBureauSignageTexture('darkroom_motto')
        : createEvidenceFaceTexture(
            item.title,
            item.frontCaption.match(/.{1,32}(\s|$)/g) ?? [item.frontCaption],
            isId ? 'id_card' : 'parchment'
          )
    );
    const backTex = track(
      createEvidenceFaceTexture(
        'Forensic Notes',
        item.backNote.match(/.{1,32}(\s|$)/g) ?? [item.backNote],
        'polaroid_back'
      )
    );

    const cardGeo = track(new THREE.BoxGeometry(w, h, 0.012));
    const edgeMat = track(
      new THREE.MeshStandardMaterial({ color: '#8A7A62', roughness: 0.85 })
    );
    const frontMat = track(
      new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.78 })
    );
    const backMat = track(
      new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.84 })
    );
    grp.add(
      new THREE.Mesh(cardGeo, [
        edgeMat,
        edgeMat,
        edgeMat,
        edgeMat,
        frontMat,
        backMat,
      ])
    );

    return grp;
  }

  private disposeCurrentMesh(): void {
    if (this.currentMeshGroup) {
      this.holderPivot.remove(this.currentMeshGroup);
      this.currentMeshGroup = null;
    }
    for (const res of this.ownedResources) {
      res.dispose();
    }
    this.ownedResources.length = 0;
  }

  public dispose(): void {
    this.disposeCurrentMesh();
  }
}
