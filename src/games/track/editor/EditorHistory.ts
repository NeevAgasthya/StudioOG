import * as THREE from 'three';
import {
  computePieceWorldPorts,
  TRK1_GRID_XZ_M,
  TRK1_GRID_Y_M,
  TRK1_PIECE_CATALOG,
  type Trk1PlacedPiece,
} from '../../../shared/trkCodec.ts';

export const MAX_EDITOR_HISTORY_STEPS = 100;
export const THUMBNAIL_WIDTH_PX = 512;
export const THUMBNAIL_HEIGHT_PX = 288;

/**
 * Deterministic 100-step Undo/Redo History Stack for the 3D Modular Track Editor.
 */
export class EditorHistoryManager<T> {
  private readonly maxSteps: number;
  private past: T[] = [];
  private present: T;
  private future: T[] = [];

  constructor(initialState: T, maxSteps = MAX_EDITOR_HISTORY_STEPS) {
    this.present = initialState;
    this.maxSteps = Math.max(1, maxSteps);
  }

  public getCurrent(): T {
    return this.present;
  }

  public canUndo(): boolean {
    return this.past.length > 0;
  }

  public canRedo(): boolean {
    return this.future.length > 0;
  }

  public getUndoCount(): number {
    return this.past.length;
  }

  public getRedoCount(): number {
    return this.future.length;
  }

  public push(nextState: T): T {
    this.past.push(this.present);
    if (this.past.length > this.maxSteps) {
      this.past.shift();
    }
    this.present = nextState;
    this.future = [];
    return this.present;
  }

  public undo(): T {
    if (this.past.length === 0) {
      return this.present;
    }
    const previous = this.past.pop()!;
    this.future.push(this.present);
    if (this.future.length > this.maxSteps) {
      this.future.shift();
    }
    this.present = previous;
    return this.present;
  }

  public redo(): T {
    if (this.future.length === 0) {
      return this.present;
    }
    const next = this.future.pop()!;
    this.past.push(this.present);
    if (this.past.length > this.maxSteps) {
      this.past.shift();
    }
    this.present = next;
    return this.present;
  }

  public reset(initialState: T): void {
    this.past = [];
    this.present = initialState;
    this.future = [];
  }
}

const SURFACE_HEX_MAP: Readonly<Record<string, string>> = {
  asphalt: '#2E3136',
  dirt: '#8C6747',
  ice: '#9CC0D6',
  boost: '#007AFF',
  structure: '#9096A0',
};

/**
 * Builds a low-poly architectural Three.js Group for any of the 20 modular `TRK1` track pieces,
 * including road ribbon, crimson/porcelain side kerbs, gantry arches, and entry/exit port markers.
 */
export function buildProceduralPieceMesh(
  piece: Trk1PlacedPiece,
  isGhost = false,
  ghostValid = true
): THREE.Group {
  const group = new THREE.Group();
  group.name = `piece-${piece.id}`;
  group.userData = { pieceId: piece.id, kind: piece.kind };

  const meta = TRK1_PIECE_CATALOG[piece.kind];
  const baseWx = piece.gridX * TRK1_GRID_XZ_M;
  const baseWy = piece.gridY * TRK1_GRID_Y_M;
  const baseWz = piece.gridZ * TRK1_GRID_XZ_M;

  const surfaceColor = isGhost
    ? ghostValid
      ? '#34C759'
      : '#FF3B30'
    : (SURFACE_HEX_MAP[meta.surface] ?? '#2E3136');

  const matRoad = new THREE.MeshStandardMaterial({
    color: surfaceColor,
    roughness: meta.surface === 'ice' ? 0.25 : 0.82,
    metalness: meta.surface === 'ice' ? 0.15 : 0.05,
    transparent: isGhost,
    opacity: isGhost ? 0.55 : 1.0,
  });

  if (meta.isStructuralOnly) {
    // Structural Concrete Viaduct Pillar
    const heightM = Math.max(4, (piece.gridY + 1) * TRK1_GRID_Y_M);
    const colGeo = new THREE.BoxGeometry(3.2, heightM, 3.2);
    const colMesh = new THREE.Mesh(colGeo, matRoad);
    colMesh.position.set(
      baseWx + TRK1_GRID_XZ_M * 0.5,
      heightM * 0.5 - TRK1_GRID_Y_M,
      baseWz + TRK1_GRID_XZ_M * 0.5
    );
    colMesh.userData = { pieceId: piece.id };
    group.add(colMesh);
    return group;
  }

  // Transform local spline points into world space
  const worldPts: THREE.Vector3[] = [];
  for (const [lx, ly, lz] of meta.localSplinePoints) {
    let rx = lx;
    let rz = lz;
    switch (piece.rotation) {
      case 0:
        rx = lx;
        rz = lz;
        break;
      case 1:
        rx = -lz;
        rz = lx;
        break;
      case 2:
        rx = -lx;
        rz = -lz;
        break;
      case 3:
        rx = lz;
        rz = -lx;
        break;
    }
    worldPts.push(new THREE.Vector3(baseWx + rx, baseWy + ly, baseWz + rz));
  }

  const curve = new THREE.CatmullRomCurve3(worldPts, false, 'centripetal', 0.5);
  const steps = Math.max(8, worldPts.length * 6);
  const halfW = meta.defaultWidthM * 0.5;
  const bankRad = THREE.MathUtils.degToRad(meta.bankDeg);

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, up).normalize();
    if (binormal.lengthSq() < 1e-4) {
      binormal.set(0, 0, 1);
    }

    const bankLift = Math.sin(bankRad) * halfW * 0.35;
    const leftPt = pt
      .clone()
      .addScaledVector(binormal, -halfW)
      .add(new THREE.Vector3(0, 0.14, 0));
    const rightPt = pt
      .clone()
      .addScaledVector(binormal, halfW)
      .add(new THREE.Vector3(0, 0.14 + bankLift, 0));

    positions.push(leftPt.x, leftPt.y, leftPt.z, rightPt.x, rightPt.y, rightPt.z);
    normals.push(0, 1, 0, 0, 1, 0);

    if (i < steps) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  roadGeo.setIndex(indices);
  roadGeo.computeVertexNormals();

  const roadMesh = new THREE.Mesh(roadGeo, matRoad);
  roadMesh.userData = { pieceId: piece.id };
  group.add(roadMesh);

  // Architectural Gantry Arch for Start / Finish / Checkpoint pieces
  if (
    piece.kind === 'start_grid' ||
    piece.kind === 'finish_gate' ||
    piece.kind === 'checkpoint_gate'
  ) {
    const midPt = curve.getPointAt(0.5);
    const midTan = curve.getTangentAt(0.5).normalize();
    const archColor =
      piece.kind === 'start_grid'
        ? '#C83A32'
        : piece.kind === 'finish_gate'
          ? '#1D1D1F'
          : '#007AFF';
    const archMat = new THREE.MeshStandardMaterial({
      color: isGhost ? surfaceColor : archColor,
      roughness: 0.45,
      metalness: 0.35,
      transparent: isGhost,
      opacity: isGhost ? 0.55 : 1.0,
    });
    const archGroup = new THREE.Group();
    archGroup.position.copy(midPt);
    archGroup.lookAt(midPt.clone().add(midTan));

    const postGeo = new THREE.BoxGeometry(0.45, 5.2, 0.45);
    const leftPost = new THREE.Mesh(postGeo, archMat);
    leftPost.position.set(-halfW - 0.3, 2.6, 0);
    const rightPost = new THREE.Mesh(postGeo, archMat);
    rightPost.position.set(halfW + 0.3, 2.6, 0);
    const beamGeo = new THREE.BoxGeometry(halfW * 2 + 1.2, 0.7, 0.65);
    const topBeam = new THREE.Mesh(beamGeo, archMat);
    topBeam.position.set(0, 5.2, 0);

    archGroup.add(leftPost, rightPost, topBeam);
    group.add(archGroup);
  }

  // Port Markers (Entry = emerald dot, Exit = amber dot)
  if (!isGhost) {
    const ports = computePieceWorldPorts(piece);
    const entryGeo = new THREE.CylinderGeometry(0.65, 0.65, 0.35, 12);
    const entryMat = new THREE.MeshBasicMaterial({ color: '#34C759' });
    const entryDot = new THREE.Mesh(entryGeo, entryMat);
    entryDot.position.set(
      ports.entryPort.gridX * TRK1_GRID_XZ_M,
      ports.entryPort.gridY * TRK1_GRID_Y_M + 0.25,
      ports.entryPort.gridZ * TRK1_GRID_XZ_M
    );

    const exitGeo = new THREE.ConeGeometry(0.85, 1.8, 12);
    exitGeo.rotateZ(-Math.PI * 0.5);
    exitGeo.rotateY(-ports.exitPort.heading * (Math.PI * 0.5));
    const exitMat = new THREE.MeshBasicMaterial({ color: '#FF9500' });
    const exitCone = new THREE.Mesh(exitGeo, exitMat);
    exitCone.position.set(
      ports.exitPort.gridX * TRK1_GRID_XZ_M,
      ports.exitPort.gridY * TRK1_GRID_Y_M + 0.4,
      ports.exitPort.gridZ * TRK1_GRID_XZ_M
    );

    group.add(entryDot, exitCone);
  }

  return group;
}

/**
 * Renders an offscreen 512x288 PNG data-URL thumbnail of the custom circuit in the editor.
 */
export function captureEditorThumbnail512x288(
  renderer: THREE.WebGLRenderer | null,
  scene: THREE.Scene | null,
  camera: THREE.PerspectiveCamera | null,
  trackTitle: string
): {
  readonly width: number;
  readonly height: number;
  readonly dataUrl: string;
} {
  if (typeof document === 'undefined') {
    return {
      width: THUMBNAIL_WIDTH_PX,
      height: THUMBNAIL_HEIGHT_PX,
      dataUrl: `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==`,
    };
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = THUMBNAIL_WIDTH_PX;
  outCanvas.height = THUMBNAIL_HEIGHT_PX;
  const ctx = outCanvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#E8EDF2';
    ctx.fillRect(0, 0, THUMBNAIL_WIDTH_PX, THUMBNAIL_HEIGHT_PX);

    if (renderer && scene && camera) {
      renderer.render(scene, camera);
      try {
        ctx.drawImage(
          renderer.domElement,
          0,
          0,
          THUMBNAIL_WIDTH_PX,
          THUMBNAIL_HEIGHT_PX
        );
      } catch {
        // Fallback if WebGL buffer cannot be copied
      }
    }

    // Subtle Studio Glass title watermark bar at bottom
    ctx.fillStyle = 'rgba(29, 29, 31, 0.76)';
    ctx.fillRect(0, THUMBNAIL_HEIGHT_PX - 38, THUMBNAIL_WIDTH_PX, 38);
    ctx.fillStyle = '#F5F5F7';
    ctx.font = '600 14px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(trackTitle, 16, THUMBNAIL_HEIGHT_PX - 14);
  }

  return {
    width: THUMBNAIL_WIDTH_PX,
    height: THUMBNAIL_HEIGHT_PX,
    dataUrl: outCanvas.toDataURL('image/png'),
  };
}
