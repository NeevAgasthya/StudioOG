import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Layers,
  Play,
  Plus,
  Redo2,
  RotateCw,
  Share2,
  Trash2,
  Undo2,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  ALL_TRK1_PIECE_KINDS,
  BUILT_IN_TRK1_TEMPLATES,
  compileTrk1ToTrackSpec,
  decodeTrk1ShareCode,
  diagnoseTrackBlueprint,
  encodeTrk1ShareCode,
  type QuarterTurnHeading,
  snapNextPieceToPort,
  type TrackPieceKind,
  TRK1_GRID_XZ_M,
  TRK1_GRID_Y_M,
  TRK1_PIECE_CATALOG,
  type Trk1Blueprint,
  type Trk1PlacedPiece,
} from '../../../shared/trkCodec.ts';
import { soundFx } from '../../../services/soundFx.ts';
import { Button } from '../../../ui/primitives.tsx';
import { compileTrackCircuit } from '../trackData.ts';
import { simulateBotLap } from '../trackBot.ts';
import { disposeObjectTree } from '../trackWorld.ts';
import {
  buildProceduralPieceMesh,
  captureEditorThumbnail512x288,
  EditorHistoryManager,
} from './EditorHistory.ts';

export interface TrackEditorViewProps {
  readonly initialShareCode?: string;
  readonly onExitEditor: () => void;
  readonly onLaunchTestDrive: (trk1ShareCode: string, title: string) => void;
}

const PIECE_CATEGORIES: readonly {
  readonly id: 'gates' | 'straights' | 'curves' | 'elevation' | 'special';
  readonly label: string;
}[] = [
  { id: 'gates', label: 'Gates' },
  { id: 'straights', label: 'Straights' },
  { id: 'curves', label: 'Curves' },
  { id: 'elevation', label: 'Elevation' },
  { id: 'special', label: 'Special' },
];

export const TrackEditorView: React.FC<TrackEditorViewProps> = ({
  onExitEditor,
  onLaunchTestDrive,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const piecesGroupRef = useRef<THREE.Group | null>(null);
  const ghostGroupRef = useRef<THREE.Group | null>(null);
  const gridHelperRef = useRef<THREE.GridHelper | null>(null);

  const historyRef = useRef(
    new EditorHistoryManager<Trk1Blueprint>(
      BUILT_IN_TRK1_TEMPLATES[0].blueprint
    )
  );

  const [blueprint, setBlueprint] = useState<Trk1Blueprint>(
    () => BUILT_IN_TRK1_TEMPLATES[0].blueprint
  );
  const [selectedCategory, setSelectedCategory] = useState<
    'gates' | 'straights' | 'curves' | 'elevation' | 'special'
  >('curves');
  const [selectedKind, setSelectedKind] =
    useState<TrackPieceKind>('curve_2x2');
  const [elevationLevel, setElevationLevel] = useState<number>(0);
  const [pieceRotation, setPieceRotation] = useState<QuarterTurnHeading>(0);
  const [hoverCell, setHoverCell] = useState<{
    readonly gridX: number;
    readonly gridZ: number;
  }>({ gridX: 0, gridZ: 0 });
  const [hoveredPieceId, setHoveredPieceId] = useState<string | null>(null);

  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [importDraft, setImportDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [copiedShareCode, setCopiedShareCode] = useState(false);
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const pieceSeqRef = useRef(50);

  // Camera orbit & pan state
  const camStateRef = useRef({
    targetX: 32,
    targetY: 0,
    targetZ: 24,
    yawRad: 0.65,
    pitchRad: 0.72,
    distance: 155,
    keysPressed: new Set<string>(),
  });

  const doctorReport = useMemo(
    () => diagnoseTrackBlueprint(blueprint),
    [blueprint]
  );

  const currentShareCode = useMemo(() => {
    try {
      return encodeTrk1ShareCode(blueprint);
    } catch {
      return '';
    }
  }, [blueprint]);

  const commitBlueprint = useCallback((next: Trk1Blueprint) => {
    historyRef.current.push(next);
    setBlueprint(next);
  }, []);

  const handleUndo = useCallback(() => {
    if (!historyRef.current.canUndo()) return;
    soundFx.playUiClick();
    const prev = historyRef.current.undo();
    setBlueprint(prev);
  }, []);

  const handleRedo = useCallback(() => {
    if (!historyRef.current.canRedo()) return;
    soundFx.playUiClick();
    const next = historyRef.current.redo();
    setBlueprint(next);
  }, []);

  const handleSnapAppendPiece = useCallback(
    (kind: TrackPieceKind) => {
      soundFx.playUiClick();
      const roadPieces = blueprint.pieces.filter(
        (p) => !TRK1_PIECE_CATALOG[p.kind].isStructuralOnly
      );
      const lastRoad = roadPieces[roadPieces.length - 1] ?? null;
      const nextPiece = snapNextPieceToPort(
        lastRoad,
        kind,
        `p-${pieceSeqRef.current++}`
      );
      setElevationLevel(nextPiece.gridY);
      setPieceRotation(nextPiece.rotation);
      commitBlueprint({
        ...blueprint,
        authorVerifiedTimeMs: null,
        pieces: [...blueprint.pieces, nextPiece],
      });
    },
    [blueprint, commitBlueprint]
  );

  const handlePlaceAtCell = useCallback(
    (gx: number, gy: number, gz: number, rot: QuarterTurnHeading) => {
      soundFx.playUiClick();
      const nextPiece: Trk1PlacedPiece = {
        id: `p-${pieceSeqRef.current++}`,
        kind: selectedKind,
        gridX: gx,
        gridY: gy,
        gridZ: gz,
        rotation: rot,
      };
      commitBlueprint({
        ...blueprint,
        authorVerifiedTimeMs: null,
        pieces: [...blueprint.pieces, nextPiece],
      });
    },
    [blueprint, selectedKind, commitBlueprint]
  );

  const handleDeletePiece = useCallback(
    (targetId?: string | null) => {
      if (blueprint.pieces.length === 0) return;
      soundFx.playUiClick();
      const idToRemove =
        targetId ?? blueprint.pieces[blueprint.pieces.length - 1].id;
      commitBlueprint({
        ...blueprint,
        authorVerifiedTimeMs: null,
        pieces: blueprint.pieces.filter((p) => p.id !== idToRemove),
      });
    },
    [blueprint, commitBlueprint]
  );

  const handleAuthorVerifyAndThumbnail = useCallback(() => {
    soundFx.playUiClick();
    if (!doctorReport.valid) {
      setStatusNotice(
        'Resolve Track Doctor issues before running Author Verification.'
      );
      return;
    }
    const spec = compileTrk1ToTrackSpec(blueprint, 'editor_verify');
    const compiled = compileTrackCircuit(spec, 3.0);
    const sim = simulateBotLap(compiled, 'hard', 140);
    const verifiedMs = Math.max(
      12_000,
      Math.round(sim.lapTimeMs ?? spec.medalsMs.author)
    );

    const thumb = captureEditorThumbnail512x288(
      rendererRef.current,
      sceneRef.current,
      cameraRef.current,
      blueprint.title
    );
    setThumbnailDataUrl(thumb.dataUrl);

    const updated: Trk1Blueprint = {
      ...blueprint,
      authorVerifiedTimeMs: verifiedMs,
    };
    commitBlueprint(updated);
    setStatusNotice(
      `Author Verified (${(verifiedMs / 1000).toFixed(3)}s) & 512×288 thumbnail captured.`
    );
  }, [blueprint, doctorReport.valid, commitBlueprint]);

  const handleInstantTestDrive = useCallback(() => {
    soundFx.playUiClick();
    if (blueprint.pieces.length < 3) {
      setStatusNotice('Place at least 3 road pieces to launch Test Drive.');
      return;
    }
    const code = encodeTrk1ShareCode(blueprint);
    onLaunchTestDrive(code, blueprint.title);
  }, [blueprint, onLaunchTestDrive]);

  // Initialize 3D Editor Viewport
  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(
      Math.max(320, container.clientWidth),
      Math.max(240, container.clientHeight)
    );
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#E3E8EE');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      52,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      2500
    );
    cameraRef.current = camera;

    const hemiLight = new THREE.HemisphereLight('#FFFFFF', '#7D8B78', 1.05);
    const sunLight = new THREE.DirectionalLight('#FFF7E8', 1.45);
    sunLight.position.set(140, 220, 110);
    scene.add(hemiLight, sunLight);

    // 16x16m modular grid helper (32x32 cells = 512m x 512m)
    const gridHelper = new THREE.GridHelper(512, 32, '#007AFF', '#9CA6B4');
    scene.add(gridHelper);
    gridHelperRef.current = gridHelper;

    const piecesGroup = new THREE.Group();
    const ghostGroup = new THREE.Group();
    scene.add(piecesGroup, ghostGroup);
    piecesGroupRef.current = piecesGroup;
    ghostGroupRef.current = ghostGroup;

    const resizeObserver = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const animate = () => {
      if (disposed) return;
      const cs = camStateRef.current;
      const panSpeed = 1.8;
      const orbitSpeed = 0.025;

      const forwardX = -Math.sin(cs.yawRad);
      const forwardZ = -Math.cos(cs.yawRad);
      const rightX = Math.cos(cs.yawRad);
      const rightZ = -Math.sin(cs.yawRad);

      if (cs.keysPressed.has('KeyW')) {
        cs.targetX += forwardX * panSpeed;
        cs.targetZ += forwardZ * panSpeed;
      }
      if (cs.keysPressed.has('KeyS')) {
        cs.targetX -= forwardX * panSpeed;
        cs.targetZ -= forwardZ * panSpeed;
      }
      if (cs.keysPressed.has('KeyA')) {
        cs.targetX -= rightX * panSpeed;
        cs.targetZ -= rightZ * panSpeed;
      }
      if (cs.keysPressed.has('KeyD')) {
        cs.targetX += rightX * panSpeed;
        cs.targetZ += rightZ * panSpeed;
      }
      if (cs.keysPressed.has('KeyQ')) {
        cs.yawRad -= orbitSpeed;
      }
      if (cs.keysPressed.has('KeyE')) {
        cs.yawRad += orbitSpeed;
      }

      const cosPitch = Math.cos(cs.pitchRad);
      const sinPitch = Math.sin(cs.pitchRad);
      camera.position.set(
        cs.targetX + Math.sin(cs.yawRad) * cosPitch * cs.distance,
        cs.targetY + sinPitch * cs.distance,
        cs.targetZ + Math.cos(cs.yawRad) * cosPitch * cs.distance
      );
      camera.lookAt(cs.targetX, cs.targetY, cs.targetZ);

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(animate);
    };
    rafId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      disposeObjectTree(scene);
      renderer.dispose();
    };
  }, []);

  // Sync elevation plane Y
  useEffect(() => {
    const yMeters = elevationLevel * TRK1_GRID_Y_M;
    if (gridHelperRef.current) {
      gridHelperRef.current.position.y = yMeters;
    }
    camStateRef.current.targetY = yMeters;
  }, [elevationLevel]);

  // Rebuild placed 3D pieces when blueprint changes
  useEffect(() => {
    const group = piecesGroupRef.current;
    if (!group) return;
    disposeObjectTree(group);
    group.clear();

    for (const piece of blueprint.pieces) {
      const meshGroup = buildProceduralPieceMesh(piece, false, true);
      group.add(meshGroup);
    }
  }, [blueprint.pieces]);

  // Rebuild ghost preview piece when hover cell, rotation, elevation, or selected piece changes
  useEffect(() => {
    const ghostGroup = ghostGroupRef.current;
    if (!ghostGroup) return;
    disposeObjectTree(ghostGroup);
    ghostGroup.clear();

    const ghostPiece: Trk1PlacedPiece = {
      id: 'ghost',
      kind: selectedKind,
      gridX: hoverCell.gridX,
      gridY: elevationLevel,
      gridZ: hoverCell.gridZ,
      rotation: pieceRotation,
    };
    const mesh = buildProceduralPieceMesh(ghostPiece, true, true);
    ghostGroup.add(mesh);
  }, [selectedKind, hoverCell, elevationLevel, pieceRotation]);

  // Keyboard shortcuts (WASD pan, Q/E orbit, Z/C elevation, R/Space rotate, X delete, Ctrl+Z/Y undo/redo, T test drive)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.code === 'KeyR' || e.code === 'Space') {
        e.preventDefault();
        soundFx.playUiClick();
        setPieceRotation((r) => ((r + 1) % 4) as QuarterTurnHeading);
        return;
      }
      if (e.code === 'KeyZ' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setElevationLevel((lvl) => Math.max(-3, lvl - 1));
        return;
      }
      if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setElevationLevel((lvl) => Math.min(8, lvl + 1));
        return;
      }
      if (e.code === 'KeyX' || e.code === 'Backspace' || e.code === 'Delete') {
        e.preventDefault();
        handleDeletePiece(hoveredPieceId);
        return;
      }
      if (e.code === 'KeyT') {
        e.preventDefault();
        handleInstantTestDrive();
        return;
      }

      camStateRef.current.keysPressed.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      camStateRef.current.keysPressed.delete(e.code);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    handleUndo,
    handleRedo,
    handleDeletePiece,
    handleInstantTestDrive,
    hoveredPieceId,
  ]);

  // Pointer interactions on 3D canvas (Left click place, Right-drag pan, Middle-drag orbit, Scroll zoom)
  const dragModeRef = useRef<'none' | 'pan' | 'orbit'>('none');
  const lastPtrRef = useRef({ x: 0, y: 0 });
  const raycasterRef = useRef(new THREE.Raycaster());

  const raycastGridCell = (clientX: number, clientY: number) => {
    const container = viewportRef.current;
    const camera = cameraRef.current;
    if (!container || !camera) return null;
    const rect = container.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    );
    raycasterRef.current.setFromCamera(ndc, camera);

    // Check hovered existing piece first
    if (piecesGroupRef.current) {
      const hits = raycasterRef.current.intersectObjects(
        piecesGroupRef.current.children,
        true
      );
      const foundId =
        hits[0]?.object?.userData?.pieceId ??
        hits[0]?.object?.parent?.userData?.pieceId ??
        null;
      setHoveredPieceId(typeof foundId === 'string' ? foundId : null);
    }

    const planeY = elevationLevel * TRK1_GRID_Y_M;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
    const target = new THREE.Vector3();
    if (raycasterRef.current.ray.intersectPlane(plane, target)) {
      const gx = Math.max(
        -32,
        Math.min(32, Math.round(target.x / TRK1_GRID_XZ_M))
      );
      const gz = Math.max(
        -32,
        Math.min(32, Math.round(target.z / TRK1_GRID_XZ_M))
      );
      return { gridX: gx, gridZ: gz };
    }
    return null;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    lastPtrRef.current = { x: e.clientX, y: e.clientY };
    if (e.button === 2) {
      dragModeRef.current = 'pan';
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      dragModeRef.current = 'orbit';
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button === 0) {
      const cell = raycastGridCell(e.clientX, e.clientY) ?? hoverCell;
      handlePlaceAtCell(
        cell.gridX,
        elevationLevel,
        cell.gridZ,
        pieceRotation
      );
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const dx = e.clientX - lastPtrRef.current.x;
    const dy = e.clientY - lastPtrRef.current.y;
    lastPtrRef.current = { x: e.clientX, y: e.clientY };

    if (dragModeRef.current === 'orbit') {
      camStateRef.current.yawRad -= dx * 0.007;
      camStateRef.current.pitchRad = THREE.MathUtils.clamp(
        camStateRef.current.pitchRad + dy * 0.006,
        0.18,
        1.42
      );
      return;
    }
    if (dragModeRef.current === 'pan') {
      const cs = camStateRef.current;
      const rightX = Math.cos(cs.yawRad);
      const rightZ = -Math.sin(cs.yawRad);
      const forwardX = -Math.sin(cs.yawRad);
      const forwardZ = -Math.cos(cs.yawRad);
      const factor = cs.distance * 0.0018;
      cs.targetX -= (rightX * dx - forwardX * dy) * factor;
      cs.targetZ -= (rightZ * dx - forwardZ * dy) * factor;
      return;
    }

    const cell = raycastGridCell(e.clientX, e.clientY);
    if (cell && (cell.gridX !== hoverCell.gridX || cell.gridZ !== hoverCell.gridZ)) {
      setHoverCell(cell);
    }
  };

  const handleCanvasPointerUp = () => {
    dragModeRef.current = 'none';
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    camStateRef.current.distance = THREE.MathUtils.clamp(
      camStateRef.current.distance + e.deltaY * 0.14,
      36,
      460
    );
  };

  const handleCopyShareCode = async () => {
    if (!currentShareCode) return;
    try {
      await navigator.clipboard.writeText(currentShareCode);
      soundFx.playCopySuccess();
      setCopiedShareCode(true);
      window.setTimeout(() => setCopiedShareCode(false), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const handleImportShareCode = () => {
    setImportError(null);
    const res = decodeTrk1ShareCode(importDraft);
    if (!res.ok) {
      setImportError(res.error);
      return;
    }
    soundFx.playUiClick();
    historyRef.current.reset(res.blueprint);
    setBlueprint(res.blueprint);
    setShareModalOpen(false);
    setImportDraft('');
    setStatusNotice(`Imported "${res.blueprint.title}" (${res.blueprint.pieces.length} pieces).`);
  };

  const filteredPieces = useMemo(
    () =>
      ALL_TRK1_PIECE_KINDS.map((k) => TRK1_PIECE_CATALOG[k]).filter(
        (p) => p.category === selectedCategory
      ),
    [selectedCategory]
  );

  return (
    <section
      aria-label="3D Modular Track Editor"
      className="w-full h-[calc(100dvh-5rem)] min-h-[580px] flex flex-col gap-3 select-none"
    >
      {/* Top Studio Glass Editor Header */}
      <div className="rounded-[20px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button size="sm" variant="plain" onClick={onExitEditor}>
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            <span>Back</span>
          </Button>
          <div className="h-4 w-px bg-[var(--studio-hairline)]" />
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[var(--studio-blue)]" strokeWidth={1.75} />
            <input
              type="text"
              value={blueprint.title}
              maxLength={40}
              aria-label="Custom circuit title"
              onChange={(e) =>
                setBlueprint((prev) => ({
                  ...prev,
                  title: e.target.value || 'Untitled Circuit',
                }))
              }
              className="text-sm font-semibold tracking-[-0.02em] text-[var(--studio-ink)] bg-[var(--studio-secondary)] px-2.5 py-1 rounded-[8px] border border-[var(--studio-hairline)] focus:outline-2 focus:outline-[var(--studio-blue)] w-44 sm:w-56"
            />
          </div>
          <select
            aria-label="Circuit Biome"
            value={blueprint.biome}
            onChange={(e) =>
              commitBlueprint({
                ...blueprint,
                biome: e.target.value as Trk1Blueprint['biome'],
              })
            }
            className="h-8 px-2.5 rounded-[8px] bg-[var(--studio-secondary)] text-xs font-medium text-[var(--studio-ink)] border border-[var(--studio-hairline)]"
          >
            <option value="ALPINE_STUDIO">Alpine Daylight</option>
            <option value="COASTAL_DESERT">Desert / Coastal</option>
            <option value="NORDIC_TIMBER">Nordic Glacier</option>
            <option value="TWILIGHT_HARBOR">Twilight Harbor</option>
          </select>
        </div>

        {/* Center Undo/Redo, Elevation, Rotate & Templates */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="tinted"
            disabled={!historyRef.current.canUndo()}
            onClick={handleUndo}
            aria-label="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">Undo</span>
          </Button>
          <Button
            size="sm"
            variant="tinted"
            disabled={!historyRef.current.canRedo()}
            onClick={handleRedo}
            aria-label="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">Redo</span>
          </Button>

          <div className="px-2.5 py-1 rounded-[8px] bg-[var(--studio-secondary)] text-xs font-mono tabular-nums text-[var(--studio-ink)] inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[var(--studio-blue)]" strokeWidth={1.75} />
            <span>Y: {elevationLevel * TRK1_GRID_Y_M}m</span>
            <button
              type="button"
              onClick={() => setElevationLevel((l) => Math.max(-3, l - 1))}
              className="px-1.5 rounded bg-[var(--studio-surface)] hover:opacity-80"
              title="Lower Elevation Plane (Z)"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => setElevationLevel((l) => Math.min(8, l + 1))}
              className="px-1.5 rounded bg-[var(--studio-surface)] hover:opacity-80"
              title="Raise Elevation Plane (C)"
            >
              +
            </button>
          </div>

          <Button
            size="sm"
            variant="tinted"
            onClick={() =>
              setPieceRotation((r) => ((r + 1) % 4) as QuarterTurnHeading)
            }
            aria-label="Rotate Piece 90 degrees (R)"
          >
            <RotateCw className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{pieceRotation * 90}°</span>
          </Button>

          <Button
            size="sm"
            variant="plain"
            disabled={blueprint.pieces.length === 0}
            onClick={() => handleDeletePiece(hoveredPieceId)}
            aria-label="Delete Last or Hovered Piece (X)"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </Button>
        </div>

        {/* Right Actions: Author Verify, Share TRK1, Instant Test Drive (T) */}
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="tinted"
            onClick={handleAuthorVerifyAndThumbnail}
          >
            <Camera className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden md:inline">Verify &amp; Thumbnail</span>
          </Button>
          <Button
            size="sm"
            variant="tinted"
            onClick={() => {
              setImportError(null);
              setShareModalOpen(true);
            }}
          >
            <Share2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>TRK1 Code</span>
          </Button>
          <Button
            size="sm"
            variant="filled"
            onClick={handleInstantTestDrive}
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Test Drive (T)</span>
          </Button>
        </div>
      </div>

      {statusNotice ? (
        <div className="rounded-[12px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] px-4 py-2 text-xs text-[var(--studio-ink)] flex items-center justify-between">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Main 3D Grid Viewport + Right Track Doctor & Piece Dock */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-3">
        {/* Left: 3D Modular Grid Viewport + Bottom 20-Piece Catalog */}
        <div className="flex flex-col gap-3 min-h-0 h-full">
          <div
            ref={viewportRef}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onWheel={handleCanvasWheel}
            className="relative flex-1 min-h-[300px] rounded-[22px] bg-[#E3E8EE] border border-[var(--studio-hairline)] overflow-hidden cursor-crosshair"
          />

          {/* Bottom 20-Piece Modular Palette + 1-Click Snap to Exit Port */}
          <div className="rounded-[18px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1" role="tablist">
                {PIECE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={selectedCategory === cat.id}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`min-h-[32px] px-3 rounded-[9px] text-xs font-medium transition-colors ${
                      selectedCategory === cat.id
                        ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                        : 'bg-[var(--studio-secondary)] text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-[var(--studio-ink-2)]">
                <span>
                  Cell ({hoverCell.gridX}, {elevationLevel}, {hoverCell.gridZ}) · 16×4×16m Grid
                </span>
                <Button
                  size="sm"
                  variant="tinted"
                  onClick={() => handleSnapAppendPiece(selectedKind)}
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Snap to Exit Port</span>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2">
              {filteredPieces.map((pieceMeta) => {
                const active = selectedKind === pieceMeta.kind;
                return (
                  <button
                    key={pieceMeta.kind}
                    type="button"
                    onClick={() => {
                      soundFx.playUiClick();
                      setSelectedKind(pieceMeta.kind);
                    }}
                    onDoubleClick={() => handleSnapAppendPiece(pieceMeta.kind)}
                    className={`px-3 py-2 rounded-[12px] border text-left transition-all flex flex-col justify-between gap-1 ${
                      active
                        ? 'border-[var(--studio-blue)] bg-[var(--studio-blue)]/10 ring-1 ring-[var(--studio-blue)]'
                        : 'border-[var(--studio-hairline)] bg-[var(--studio-secondary)] hover:opacity-90'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[var(--studio-ink)] truncate">
                      {pieceMeta.shortLabel}
                    </div>
                    <div className="text-[10px] text-[var(--studio-ink-2)] flex items-center justify-between">
                      <span className="capitalize">{pieceMeta.surface}</span>
                      <span className="font-mono">
                        {pieceMeta.localExitDy !== 0
                          ? `${pieceMeta.localExitDy > 0 ? '+' : ''}${pieceMeta.localExitDy * 4}m`
                          : pieceMeta.bankDeg > 0
                            ? `${pieceMeta.bankDeg}°`
                            : 'Flat'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Track Doctor Diagnostics, Author Thumbnail & Starter Templates */}
        <aside className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-4 flex flex-col gap-4 overflow-y-auto">
          {/* Track Doctor Panel */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                Track Doctor
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                  doctorReport.valid
                    ? 'bg-[#34C759]/14 text-[#34C759]'
                    : 'bg-[#FF9500]/15 text-[#FF9500]'
                }`}
              >
                {doctorReport.valid ? 'Ready to Race' : 'Needs Attention'}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="p-2.5 rounded-[12px] bg-[var(--studio-secondary)]">
                <div className="text-[11px] text-[var(--studio-ink-2)]">
                  Pieces
                </div>
                <div className="text-sm font-semibold text-[var(--studio-ink)]">
                  {doctorReport.pieceCount} / 256
                </div>
              </div>
              <div className="p-2.5 rounded-[12px] bg-[var(--studio-secondary)]">
                <div className="text-[11px] text-[var(--studio-ink-2)]">
                  Connected Ports
                </div>
                <div className="text-sm font-semibold text-[var(--studio-ink)]">
                  {doctorReport.connectedPortCount} ({doctorReport.openPortCount}{' '}
                  open)
                </div>
              </div>
            </div>

            {/* Gate Checklist */}
            <div className="mt-3 flex flex-col gap-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--studio-ink-2)]">
                  Start Grid &amp; Gantry
                </span>
                <span className="font-mono font-semibold text-[var(--studio-ink)]">
                  {doctorReport.startCount === 1 ? 'OK (1)' : `${doctorReport.startCount}`}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--studio-ink-2)]">
                  Checkpoint Gates
                </span>
                <span className="font-mono font-semibold text-[var(--studio-ink)]">
                  {doctorReport.checkpointCount >= 1
                    ? `OK (${doctorReport.checkpointCount})`
                    : '0 (Need >= 1)'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--studio-ink-2)]">
                  Loop / Finish Gate
                </span>
                <span className="font-mono font-semibold text-[var(--studio-ink)]">
                  {doctorReport.isClosedLoop
                    ? 'Closed Loop'
                    : doctorReport.finishCount > 0
                      ? 'Finish Gate'
                      : 'Open'}
                </span>
              </div>
            </div>

            {/* Diagnostic Issues List */}
            {doctorReport.errors.length > 0 ||
            doctorReport.warnings.length > 0 ? (
              <div className="mt-3 flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                {doctorReport.errors.map((err, i) => (
                  <div
                    key={`err-${i}`}
                    className="p-2 rounded-[10px] bg-[#FF3B30]/10 text-[11px] text-[var(--studio-ink)] flex items-start gap-2"
                  >
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-[#FF3B30] shrink-0 mt-0.5"
                      strokeWidth={1.75}
                    />
                    <span>{err.message}</span>
                  </div>
                ))}
                {doctorReport.warnings.map((warn, i) => (
                  <div
                    key={`warn-${i}`}
                    className="p-2 rounded-[10px] bg-[#FF9500]/12 text-[11px] text-[var(--studio-ink)] flex items-start gap-2"
                  >
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-[#FF9500] shrink-0 mt-0.5"
                      strokeWidth={1.75}
                    />
                    <span>{warn.message}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 p-2.5 rounded-[10px] bg-[#34C759]/10 text-xs text-[var(--studio-ink)] flex items-center gap-2">
                <CheckCircle2
                  className="w-4 h-4 text-[#34C759] shrink-0"
                  strokeWidth={1.75}
                />
                <span>All ports connected cleanly with zero errors.</span>
              </div>
            )}
          </div>

          {/* Author Verification & 512x288 Thumbnail Preview */}
          <div className="pt-3 border-t border-[var(--studio-hairline)]">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--studio-ink)]">
                Author Verification
              </span>
              <span className="font-mono tabular-nums text-[var(--studio-ink-2)]">
                {blueprint.authorVerifiedTimeMs
                  ? `${(blueprint.authorVerifiedTimeMs / 1000).toFixed(3)}s`
                  : 'Unverified'}
              </span>
            </div>
            {thumbnailDataUrl ? (
              <img
                src={thumbnailDataUrl}
                alt="Captured 512x288 circuit thumbnail"
                className="mt-2 w-full aspect-video rounded-[12px] border border-[var(--studio-hairline)] object-cover"
              />
            ) : null}
          </div>

          {/* Built-In Starter Templates */}
          <div className="pt-3 border-t border-[var(--studio-hairline)] flex flex-col gap-2">
            <div className="text-xs font-semibold text-[var(--studio-ink)]">
              Starter Blueprints
            </div>
            {BUILT_IN_TRK1_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  soundFx.playUiClick();
                  historyRef.current.reset(tpl.blueprint);
                  setBlueprint(tpl.blueprint);
                }}
                className="p-2.5 rounded-[12px] bg-[var(--studio-secondary)] hover:opacity-90 text-left border border-[var(--studio-hairline)]"
              >
                <div className="text-xs font-semibold text-[var(--studio-ink)]">
                  {tpl.blueprint.title}
                </div>
                <div className="text-[11px] text-[var(--studio-ink-2)] mt-0.5">
                  {tpl.description}
                </div>
              </button>
            ))}
          </div>

          {/* Controls Legend */}
          <div className="pt-3 border-t border-[var(--studio-hairline)] text-[11px] text-[var(--studio-ink-2)] space-y-1">
            <div className="font-semibold text-[var(--studio-ink)]">
              Editor Shortcuts
            </div>
            <div>Click: Place piece · Double-click tile: Snap to Exit Port</div>
            <div>Right-Drag / WASD: Pan · Middle-Drag / Q-E: Orbit</div>
            <div>Z / C: Elevation Plane (±4m) · R / Space: Rotate 90°</div>
            <div>X / Backspace: Delete · Ctrl+Z / Ctrl+Y: 100-Step Undo/Redo</div>
            <div>T: Instant &lt;200 ms Test Drive</div>
          </div>
        </aside>
      </div>

      {/* TRK1 Share Code Export / Import Modal */}
      {shareModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="TRK1 Share Code Codec"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="rounded-[24px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 max-w-lg w-full flex flex-col gap-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                TRK1 Share Code (Gzip + Base64url + CRC32)
              </h3>
              <span className="text-xs font-mono text-[var(--studio-ink-2)] tabular-nums">
                {currentShareCode.length} / 16,384 B
              </span>
            </div>

            <div>
              <label className="text-xs font-medium text-[var(--studio-ink-2)]">
                Export Current Circuit Share Code
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={currentShareCode}
                  className="flex-1 h-10 px-3 rounded-[10px] bg-[var(--studio-secondary)] text-xs font-mono text-[var(--studio-ink)] border border-[var(--studio-hairline)]"
                />
                <Button size="sm" variant="filled" onClick={handleCopyShareCode}>
                  {copiedShareCode ? (
                    <>
                      <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Copy</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--studio-hairline)]">
              <label className="text-xs font-medium text-[var(--studio-ink-2)]">
                Import TRK1 Share Code (Zod + CRC32 Validated)
              </label>
              <textarea
                rows={3}
                value={importDraft}
                onChange={(e) => setImportDraft(e.target.value)}
                placeholder="Paste TRK1-... share code here"
                className="mt-1.5 w-full p-3 rounded-[10px] bg-[var(--studio-secondary)] text-xs font-mono text-[var(--studio-ink)] border border-[var(--studio-hairline)] focus:outline-2 focus:outline-[var(--studio-blue)]"
              />
              {importError ? (
                <div className="mt-1.5 text-xs text-[#FF3B30]">
                  {importError}
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button
                variant="plain"
                onClick={() => {
                  setShareModalOpen(false);
                  setImportError(null);
                }}
              >
                Close
              </Button>
              <Button
                variant="filled"
                disabled={!importDraft.trim()}
                onClick={handleImportShareCode}
              >
                <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Import TRK1</span>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
};

export default TrackEditorView;
