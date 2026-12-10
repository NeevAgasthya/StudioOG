import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Box,
  Camera,
  Check,
  Compass,
  Flashlight,
  FlipHorizontal2,
  FlaskConical,
  Link2,
  Lock,
  Maximize2,
  Phone,
  Pin,
  Play,
  Plus,
  Radio,
  Redo2,
  RotateCcw,
  Search,
  Share2,
  Sliders,
  Square,
  StickyNote,
  Terminal,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DetectiveRoleBadge } from '../../../shared/protocol.ts';
import {
  type ArchiveRecordCategory,
  type ArchiveRegistryRecord,
  type BureauArchiveTerminal,
} from './ArchiveTerminal.ts';
import {
  type AudioDeckSnapshot,
  type AudioFilterMode,
  type BureauAudioDeckInstrument,
  canAccessAudioDeck,
} from './AudioDeckInstrument.ts';
import type { CameraViewfinderState } from './CameraInstrument.ts';
import {
  type CorkboardPin,
  type CorkboardPinFlag,
  type CorkboardSnapshot,
  type CorkboardStringLink,
  FINAL_RECONSTRUCTION_SLOTS,
  type FinalReconstructionEvaluation,
  type FinalReconstructionSlotId,
  isStoryCriticalPin,
} from './CorkboardSystem.ts';
import {
  type BureauDarkroomInstrument,
  canAccessDarkroom,
  type DarkroomNegativeId,
  type DarkroomStateSnapshot,
} from './DarkroomInstrument.ts';
import { EvidenceCardMedia } from './EvidenceCardMedia.tsx';
import type { EvidenceInspectorSnapshot } from './EvidenceInspector.ts';
import type { PhoneInstrumentSnapshot } from './PhoneInstrument.ts';

export type ActiveForensicInstrument =
  | 'none'
  | 'evidence_inspector'
  | 'slr_camera'
  | 'corkboard'
  | 'darkroom'
  | 'audio_deck'
  | 'rotary_phone'
  | 'archive_crt';

export interface InstrumentWorkbenchProps {
  readonly activeInstrument: ActiveForensicInstrument;
  readonly roleBadge?: DetectiveRoleBadge;
  readonly lobbyPlayerCount: number;
  readonly squadToast: string | null;
  readonly shutterFlash: boolean;

  // 1. 3D Evidence Inspector
  readonly inspectorSnapshot: EvidenceInspectorSnapshot;
  readonly onInspectorDrag: (dx: number, dy: number) => void;
  readonly onInspectorZoom: (delta: number) => void;
  readonly onInspectorFlip: () => void;
  readonly onInspectorPinToCorkboard: () => void;
  readonly onInspectorShowToSquad: () => void;

  // 2. 3D Telephoto SLR Camera
  readonly cameraState: CameraViewfinderState;
  readonly onCameraZoomChange: (zoom: number) => void;
  readonly onCameraCapture: () => void;

  // 3. Interactive 3D Corkboard
  readonly corkboardSnapshot: CorkboardSnapshot;
  readonly onCorkboardBeginMovePin?: (pinId: string) => void;
  readonly onCorkboardMovePin: (pinId: string, u: number, v: number) => void;
  readonly onCorkboardCommitMovePin?: () => void;
  readonly onCorkboardSelectPinForString: (pinId: string) => void;
  readonly onCorkboardLinkPins?: (
    fromPinId: string,
    toPinId: string
  ) => CorkboardStringLink | null;
  readonly onCorkboardUnlink: (linkId: string) => void;
  readonly onCorkboardUpdateLinkTag?: (linkId: string, tag: string) => void;
  readonly onCorkboardAddStickyNote?: () => CorkboardPin | null;
  readonly onCorkboardUpdatePin?: (
    pinId: string,
    patch: {
      readonly title?: string;
      readonly subtitle?: string;
      readonly description?: string;
      readonly backNote?: string;
      readonly flag?: CorkboardPinFlag;
    }
  ) => void;
  readonly onCorkboardRemovePin?: (
    pinId: string,
    options?: {
      readonly confirmStoryCritical?: boolean;
      readonly mode?: 'unpin' | 'delete';
    }
  ) => void;
  readonly onCorkboardRestorePin?: (pinId: string) => void;
  readonly onCorkboardInspectPin3D?: (pin: CorkboardPin) => void;
  readonly onCorkboardUndo?: () => void;
  readonly onCorkboardRedo?: () => void;
  readonly onCorkboardEvaluateReconstruction: (
    answers: Partial<Record<FinalReconstructionSlotId, string>>
  ) => FinalReconstructionEvaluation;

  // 4. 3D Darkroom Bath & Enlarger
  readonly darkroomInstrument: BureauDarkroomInstrument;
  readonly darkroomSnapshot: DarkroomStateSnapshot;
  readonly onDarkroomSelectNegative: (id: DarkroomNegativeId) => void;
  readonly onDarkroomDip: () => void;
  readonly onDarkroomPinDevelopedPrint?: (negativeId: DarkroomNegativeId) => void;
  readonly onDarkroomResetToneAndOptics?: () => void;
  readonly onDarkroomSettingsChange: (
    patch: Partial<DarkroomStateSnapshot['settings']>
  ) => void;

  // 5. Reel-to-Reel Audio Scrubber
  readonly audioInstrument: BureauAudioDeckInstrument;
  readonly audioSnapshot: AudioDeckSnapshot;
  readonly onAudioTogglePlay: () => void;
  readonly onAudioScrub: (sec: number) => void;
  readonly onAudioFilterChange: (patch: {
    readonly mode?: AudioFilterMode;
    readonly cutoffHz?: number;
    readonly qFactor?: number;
  }) => void;
  readonly onAudioSyncBellMarker: (sec: number) => void;

  // 6a. Rotary Phone
  readonly phoneSnapshot: PhoneInstrumentSnapshot;
  readonly onPhoneAnswerLine2: () => void;
  readonly onPhoneDialDigit: (digit: string) => void;
  readonly onPhoneRequestAdvance: () => void;
  readonly onPhoneHangUp: () => void;

  // 6b. Archivist CRT Terminal
  readonly archiveTerminal: BureauArchiveTerminal;
  readonly archiveRevision: number;
  readonly onArchiveQueryChange: (q: string) => void;
  readonly onArchiveCategoryChange: (cat: ArchiveRecordCategory) => void;
  readonly onArchiveSelectRecord: (code: string) => void;
  readonly onArchivePinRecord: (record: ArchiveRegistryRecord) => void;

  readonly onClose: () => void;
}

export const InstrumentWorkbench: React.FC<InstrumentWorkbenchProps> = (props) => {
  const { activeInstrument, onClose, roleBadge, lobbyPlayerCount } = props;

  // Drag state for 3D Evidence Inspector
  const inspectorDraggingRef = useRef(false);
  const inspectorLastPtrRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Drag, Zoom & Pan state for Corkboard Investigation Workspace
  const boardContainerRef = useRef<HTMLDivElement | null>(null);
  const [draggingPinId, setDraggingPinId] = useState<string | null>(null);
  const [boardZoom, setBoardZoom] = useState(1);
  const [boardPan, setBoardPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const panningBoardRef = useRef(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number }>({
    x: 0,
    y: 0,
    panX: 0,
    panY: 0,
  });
  const [inspectedPinId, setInspectedPinId] = useState<string | null>(null);
  const [confirmRemovePinId, setConfirmRemovePinId] = useState<string | null>(null);
  const [showCaseFileDrawer, setShowCaseFileDrawer] = useState(false);
  const [stringDragFromPinId, setStringDragFromPinId] = useState<string | null>(
    null
  );
  const [boardCursorUV, setBoardCursorUV] = useState<{
    u: number;
    v: number;
  } | null>(null);
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [editingLinkDraft, setEditingLinkDraft] = useState('');
  const [showReconstructionPanel, setShowReconstructionPanel] = useState(false);
  const [reconstructionAnswers, setReconstructionAnswers] = useState<
    Partial<Record<FinalReconstructionSlotId, string>>
  >({});
  const [reconstructionVerdict, setReconstructionVerdict] =
    useState<FinalReconstructionEvaluation | null>(null);

  // Live Canvas refs for Darkroom Enlarger & Audio Spectrogram
  const darkroomCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Ctrl+Z / Cmd+Z Undo & Ctrl+Y / Cmd+Shift+Z Redo keyboard shortcuts on the Corkboard
  useEffect(() => {
    if (activeInstrument !== 'corkboard') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const isMod = e.ctrlKey || e.metaKey;
      if (!isMod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        props.onCorkboardUndo?.();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        props.onCorkboardRedo?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeInstrument, props.onCorkboardRedo, props.onCorkboardUndo]);

  useEffect(() => {
    if (activeInstrument !== 'darkroom') return;
    const canvas = darkroomCanvasRef.current;
    if (!canvas) return;
    props.darkroomInstrument.renderEnlargerPreviewToCanvas(canvas);

    if (
      !props.darkroomSnapshot.isDipping &&
      props.darkroomSnapshot.trayRippleIntensity <= 0.01
    ) {
      return;
    }

    let rafId = 0;
    const renderLoop = () => {
      const c = darkroomCanvasRef.current;
      if (c) {
        props.darkroomInstrument.renderEnlargerPreviewToCanvas(c);
      }
      const snap = props.darkroomInstrument.getSnapshot();
      if (snap.isDipping || snap.trayRippleIntensity > 0.01) {
        rafId = window.requestAnimationFrame(renderLoop);
      }
    };
    rafId = window.requestAnimationFrame(renderLoop);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeInstrument, props.darkroomInstrument, props.darkroomSnapshot]);

  useEffect(() => {
    if (activeInstrument !== 'audio_deck') return;
    const canvas = audioCanvasRef.current;
    if (canvas) {
      props.audioInstrument.renderSpectrogramToCanvas(canvas);
    }
  }, [activeInstrument, props.audioInstrument, props.audioSnapshot]);

  if (activeInstrument === 'none') {
    return props.squadToast ? (
      <div className="pointer-events-none absolute top-20 inset-x-0 flex justify-center z-20 px-4">
        <div className="px-4 py-2 rounded-[12px] bg-[#141417]/95 border border-[#D4A359]/45 text-xs font-mono text-[#EFECE6] shadow-xl">
          {props.squadToast}
        </div>
      </div>
    ) : null;
  }

  // =========================================================================
  // 1. 3D EVIDENCE INSPECTOR (Transparent 3D drag canvas + frosted vignette)
  // =========================================================================
  if (activeInstrument === 'evidence_inspector' && props.inspectorSnapshot.item) {
    const item = props.inspectorSnapshot.item;
    return (
      <div className="absolute inset-0 z-20 flex flex-col justify-between pointer-events-none">
        {/* Subtle edge blur vignette leaving the center 3D model razor crisp */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_32%,rgba(9,9,11,0.72)_100%)]"
        />

        {/* Interactive 360° Drag & Wheel Zoom Surface */}
        <div
          role="application"
          aria-label={`3D Evidence Inspector: ${item.title}. Drag to rotate 360 degrees, scroll to zoom.`}
          className="pointer-events-auto absolute inset-0 cursor-grab active:cursor-grabbing"
          onPointerDown={(e) => {
            inspectorDraggingRef.current = true;
            inspectorLastPtrRef.current = { x: e.clientX, y: e.clientY };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!inspectorDraggingRef.current) return;
            const dx = e.clientX - inspectorLastPtrRef.current.x;
            const dy = e.clientY - inspectorLastPtrRef.current.y;
            inspectorLastPtrRef.current = { x: e.clientX, y: e.clientY };
            props.onInspectorDrag(dx, dy);
          }}
          onPointerUp={() => {
            inspectorDraggingRef.current = false;
          }}
          onWheel={(e) => {
            e.preventDefault();
            props.onInspectorZoom(e.deltaY < 0 ? 0.12 : -0.12);
          }}
        />

        {/* Top Exhibit Header */}
        <div className="relative z-10 pointer-events-auto mx-4 mt-16 sm:mx-6 flex items-start justify-between gap-4">
          <div className="max-w-md px-4 py-3 rounded-[14px] bg-[#141417]/94 border border-[#EFECE6]/16 text-[#EFECE6] shadow-2xl">
            <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#D4A359]">
              3D Forensic Inspection · Drag 360° / Scroll Zoom
            </div>
            <h2 className="text-sm font-semibold tracking-[-0.02em] mt-0.5">
              {item.title}
            </h2>
            {item.capturedAtLabel || item.locationLabel || item.capturedBy ? (
              <div className="text-[10px] font-mono text-[#9FB3A8] mt-0.5 tabular-nums">
                {[
                  item.capturedAtLabel,
                  item.locationLabel,
                  item.capturedBy ? `By ${item.capturedBy}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            ) : null}
            <p className="text-xs text-[#D8C7A8] mt-1 leading-relaxed">
              {props.inspectorSnapshot.viewingUndersideOrBack
                ? item.backNote
                : item.description ?? item.frontCaption}
            </p>
            {item.kind === 'dusty_cardboard_box' &&
            props.inspectorSnapshot.undersideRevealed ? (
              <div className="mt-2 px-2.5 py-1.5 rounded-[8px] bg-[#9B1C1C]/25 border border-[#9B1C1C] text-[11px] font-mono text-[#EFECE6]">
                DISCOVERED: ROLL #09 CANISTER TAPED UNDERNEATH — UNLOCKED IN DARKROOM
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Evidence Inspector"
            className="min-w-[44px] min-h-[44px] px-3 rounded-[12px] bg-[#141417]/94 border border-[#EFECE6]/16 text-[#EFECE6] hover:bg-[#1E1E24] inline-flex items-center gap-1.5 text-xs font-medium"
          >
            <X className="w-4 h-4" />
            <span>Close [Esc]</span>
          </button>
        </div>

        {/* Bottom Inspection Action Bar */}
        <div className="relative z-10 pointer-events-auto mx-4 mb-20 pb-[env(safe-area-inset-bottom)] flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={props.onInspectorFlip}
            className="min-h-[44px] px-3.5 rounded-[12px] bg-[#141417]/94 border border-[#EFECE6]/16 text-[#EFECE6] hover:border-[#D4A359]/60 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <FlipHorizontal2 className="w-4 h-4 text-[#D4A359]" />
            <span>
              {item.kind === 'dusty_cardboard_box'
                ? 'Inspect Underside'
                : 'Flip Exhibit'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => props.onInspectorZoom(-0.18)}
            aria-label="Zoom Out"
            className="min-w-[44px] min-h-[44px] rounded-[12px] bg-[#141417]/94 border border-[#EFECE6]/16 text-[#EFECE6] inline-flex items-center justify-center"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => props.onInspectorZoom(0.18)}
            aria-label="Zoom In"
            className="min-w-[44px] min-h-[44px] rounded-[12px] bg-[#141417]/94 border border-[#EFECE6]/16 text-[#EFECE6] inline-flex items-center justify-center"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={props.onInspectorPinToCorkboard}
            className="min-h-[44px] px-3.5 rounded-[12px] bg-[#D4A359] text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Pin className="w-4 h-4" />
            <span>Pin to Corkboard</span>
          </button>
          <button
            type="button"
            onClick={props.onInspectorShowToSquad}
            className="min-h-[44px] px-3.5 rounded-[12px] bg-[#141417]/94 border border-[#9FB3A8]/50 text-[#9FB3A8] hover:text-[#EFECE6] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Share2 className="w-4 h-4" />
            <span>Show to Squad</span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. 2004 35mm SLR TELEPHOTO VIEWFINDER
  // =========================================================================
  if (activeInstrument === 'slr_camera') {
    const {
      zoomLevel,
      shutterSpeedLabel,
      apertureLabel,
      isoLabel,
      frameNumber,
      focusAlignment01,
      aimedAtTeaStall,
      activeSubjectTag,
      activeSubjectLabel,
    } = props.cameraState;
    const splitOffsetPx = Math.round((1 - focusAlignment01) * 10);
    const hasSubjectLock =
      aimedAtTeaStall ||
      (activeSubjectTag !== undefined && activeSubjectTag !== 'bureau_scene');

    return (
      <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between">
        {/* Crisp shutter flash */}
        {props.shutterFlash ? (
          <div className="absolute inset-0 bg-[#EFECE6]/75 transition-opacity duration-150" />
        ) : null}

        {/* True 4:3 Matte 35mm Optical Framing Guide */}
        <div className="absolute inset-0 flex items-center justify-center p-8 sm:p-14">
          <div className="relative h-full max-w-full aspect-[4/3] border border-[#EFECE6]/28 rounded-[6px]">
            <div className="absolute -top-px -left-px w-6 h-6 border-t-2 border-l-2 border-[#D4A359]" />
            <div className="absolute -top-px -right-px w-6 h-6 border-t-2 border-r-2 border-[#D4A359]" />
            <div className="absolute -bottom-px -left-px w-6 h-6 border-b-2 border-l-2 border-[#D4A359]" />
            <div className="absolute -bottom-px -right-px w-6 h-6 border-b-2 border-r-2 border-[#D4A359]" />
            <div className="absolute top-2 left-2.5 text-[10px] font-mono tracking-wider text-[#EFECE6]/55">
              4:3 ARCHIVAL FRAME
            </div>
          </div>
        </div>

        {/* Precision 35mm Optical Split-Prism Reticle */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <div
              className={`relative w-16 h-16 rounded-full border flex items-center justify-center transition-colors ${
                hasSubjectLock
                  ? 'border-[#D4A359]'
                  : 'border-[#EFECE6]/40'
              }`}
            >
              <div className="w-8 h-8 rounded-full border border-[#EFECE6]/35 overflow-hidden relative">
                <div
                  style={{ transform: `translateX(${-splitOffsetPx}px)` }}
                  className="absolute inset-x-0 top-0 h-1/2 border-b border-[#D4A359]/85"
                />
                <div
                  style={{ transform: `translateX(${splitOffsetPx}px)` }}
                  className="absolute inset-x-0 bottom-0 h-1/2 border-t border-[#EFECE6]/60"
                />
              </div>
              <span className="absolute -left-5 w-3 h-px bg-[#EFECE6]/45" />
              <span className="absolute -right-5 w-3 h-px bg-[#EFECE6]/45" />
              <span className="absolute -top-5 h-3 w-px bg-[#EFECE6]/45" />
              <span className="absolute -bottom-5 h-3 w-px bg-[#EFECE6]/45" />
            </div>
            {hasSubjectLock ? (
              <div className="absolute top-12 whitespace-nowrap px-2.5 py-0.5 rounded bg-[#141417]/94 border border-[#D4A359]/65 text-[10px] font-mono text-[#D4A359] tracking-wider">
                FOCUS LOCK · {activeSubjectLabel || 'DECCAN TEA STALL'}
              </div>
            ) : null}
          </div>
        </div>

        {/* Top SLR Readout Bar */}
        <div className="relative z-10 pointer-events-auto mx-8 mt-16 flex items-center justify-between">
          <div className="px-3.5 py-2 rounded-[10px] bg-[#09090B]/90 border border-[#EFECE6]/15 font-mono text-[11px] tabular-nums text-[#D4A359] flex items-center gap-3">
            <span>NIKKOR 35–140mm</span>
            <span>{shutterSpeedLabel}</span>
            <span>{apertureLabel}</span>
            <span>{isoLabel}</span>
            <span>FRAME #{String(frameNumber).padStart(2, '0')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3 rounded-[10px] bg-[#141417]/92 border border-[#EFECE6]/16 text-xs text-[#EFECE6] inline-flex items-center gap-1.5"
          >
            <X className="w-3.5 h-3.5" />
            <span>Stow Camera [2 / Esc]</span>
          </button>
        </div>

        {/* Bottom Zoom & Shutter Controls */}
        <div className="relative z-10 pointer-events-auto mx-8 mb-20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 px-4 py-2 rounded-[12px] bg-[#09090B]/90 border border-[#EFECE6]/16 text-xs font-mono text-[#EFECE6]">
            <span>OPTICAL ZOOM</span>
            <input
              type="range"
              aria-label="Telephoto Optical Zoom"
              min={1}
              max={4}
              step={0.1}
              value={zoomLevel}
              onChange={(e) => props.onCameraZoomChange(Number(e.target.value))}
              className="w-32 accent-[#D4A359]"
            />
            <span className="tabular-nums text-[#D4A359]">
              {zoomLevel.toFixed(1)}x
            </span>
          </div>

          <button
            type="button"
            onClick={props.onCameraCapture}
            className="min-h-[44px] px-5 rounded-[12px] bg-[#D4A359] text-[#09090B] text-xs font-semibold inline-flex items-center gap-2 shadow-lg active:scale-[0.98]"
          >
            <Camera className="w-4 h-4" />
            <span>Snap & Pin to Corkboard [Space]</span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. INTERACTIVE 3D CORKBOARD & RED-STRING WORKSPACE (+ EVIDENCE LIGHTBOX)
  // =========================================================================
  if (activeInstrument === 'corkboard') {
    const {
      pins,
      unpinnedPins,
      links,
      selectedPinId,
      act3PanelUnlocked,
      canUndo,
      canRedo,
      undoDepth,
      completedMilestones,
    } = props.corkboardSnapshot;

    const inspectedPin = inspectedPinId
      ? pins.find((p) => p.id === inspectedPinId) ?? null
      : null;
    const confirmRemovePin = confirmRemovePinId
      ? pins.find((p) => p.id === confirmRemovePinId) ?? null
      : null;
    const editingLink = editingLinkId
      ? links.find((l) => l.id === editingLinkId) ?? null
      : null;
    const activeStringSourcePin =
      (stringDragFromPinId
        ? pins.find((p) => p.id === stringDragFromPinId)
        : null) ??
      (selectedPinId ? pins.find((p) => p.id === selectedPinId) : null) ??
      null;

    const clampZoom = (z: number) =>
      Math.max(0.6, Math.min(2.2, Number(z.toFixed(2))));

    const resetBoardView = () => {
      setBoardZoom(1);
      setBoardPan({ x: 0, y: 0 });
    };

    const clientToBoardUV = (clientX: number, clientY: number) => {
      const rect = boardContainerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        return { u: 0.5, v: 0.5 };
      }
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const localX =
        (clientX - cx - boardPan.x) / boardZoom + rect.width * 0.5;
      const localY =
        (clientY - cy - boardPan.y) / boardZoom + rect.height * 0.5;
      return {
        u: Math.max(0.05, Math.min(0.95, localX / rect.width)),
        v: Math.max(0.08, Math.min(0.92, localY / rect.height)),
      };
    };

    const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (
        (e.target as HTMLElement).closest(
          '[data-board-card="true"], [data-board-dialog="true"], button, input, textarea'
        )
      ) {
        return;
      }
      panningBoardRef.current = true;
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: boardPan.x,
        panY: boardPan.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (stringDragFromPinId || selectedPinId) {
        setBoardCursorUV(clientToBoardUV(e.clientX, e.clientY));
      }
      if (draggingPinId && boardContainerRef.current) {
        const uv = clientToBoardUV(e.clientX, e.clientY);
        props.onCorkboardMovePin(draggingPinId, uv.u, uv.v);
        return;
      }
      if (panningBoardRef.current) {
        const dx = e.clientX - panStartRef.current.x;
        const dy = e.clientY - panStartRef.current.y;
        setBoardPan({
          x: Math.max(-520, Math.min(520, panStartRef.current.panX + dx)),
          y: Math.max(-340, Math.min(340, panStartRef.current.panY + dy)),
        });
      }
    };

    const handleBoardPointerUp = () => {
      if (draggingPinId) {
        setDraggingPinId(null);
        props.onCorkboardCommitMovePin?.();
      }
      if (stringDragFromPinId) {
        setStringDragFromPinId(null);
      }
      panningBoardRef.current = false;
    };

    const FLAG_OPTIONS: readonly {
      readonly value: CorkboardPinFlag;
      readonly label: string;
      readonly badgeClass: string;
    }[] = [
      {
        value: 'unreviewed',
        label: 'Unreviewed',
        badgeClass: 'text-[#6E675C]',
      },
      {
        value: 'key_lead',
        label: 'Key Lead',
        badgeClass: 'text-[#8C5B14]',
      },
      {
        value: 'contradiction',
        label: 'Contradiction',
        badgeClass: 'text-[#9B1C1C]',
      },
      {
        value: 'verified',
        label: 'Verified',
        badgeClass: 'text-[#2D6348]',
      },
    ];

    const latestMilestone =
      completedMilestones.length > 0
        ? completedMilestones[completedMilestones.length - 1]
        : null;

    return (
      <div className="absolute inset-0 z-20 flex flex-col justify-between p-3 sm:p-5 bg-[#09090B]/74">
        {/* Workspace Top Header & Controls */}
        <div className="mt-12 flex flex-wrap items-center justify-between gap-2">
          <div className="px-4 py-2 rounded-[14px] bg-[#141417]/95 border border-[#EFECE6]/14 text-[#EFECE6]">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-[-0.01em] text-[#EFECE6]">
              <span>Bureau 13 Investigation Board</span>
              <span className="text-[#D4A359] font-mono text-[11px] font-normal tabular-nums">
                {pins.length} exhibits · {links.length} strings
              </span>
              {latestMilestone ? (
                <span
                  data-testid="corkboard-milestone-badge"
                  className="px-2 py-0.5 rounded-[6px] bg-[#9FB3A8]/16 border border-[#9FB3A8]/45 text-[10px] font-mono text-[#9FB3A8]"
                >
                  Verified: {latestMilestone}
                </span>
              ) : null}
            </div>
            <div className="text-[11px] text-[#D8C7A8] mt-0.5">
              Drag cards to rearrange · Drag or click brass pins to connect red strings · Click any string or × to disconnect · Double-click to inspect &amp; edit
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!showReconstructionPanel ? (
              <>
                <button
                  type="button"
                  data-testid="corkboard-add-note-btn"
                  onClick={() => {
                    const created = props.onCorkboardAddStickyNote?.() ?? null;
                    if (created) {
                      setInspectedPinId(created.id);
                    }
                  }}
                  title="Pin a new detective field note to the board"
                  className="min-h-[44px] px-3 rounded-[11px] bg-[#141417]/95 border border-[#D4A359]/45 text-[#EFECE6] hover:border-[#D4A359] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Sticky Note</span>
                </button>

                <button
                  type="button"
                  data-testid="corkboard-case-drawer-btn"
                  onClick={() => setShowCaseFileDrawer((prev) => !prev)}
                  title="Open Case File Drawer to restore unpinned exhibits"
                  className={`min-h-[44px] px-3 rounded-[11px] border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    showCaseFileDrawer || unpinnedPins.length > 0
                      ? 'bg-[#141417]/95 border-[#D8C7A8]/45 text-[#EFECE6] hover:border-[#D4A359]'
                      : 'bg-[#141417]/95 border-[#EFECE6]/14 text-[#D8C7A8] hover:border-[#EFECE6]/35'
                  }`}
                >
                  <Box className="w-3.5 h-3.5 text-[#D8C7A8]" />
                  <span>Case Drawer ({unpinnedPins.length})</span>
                </button>

                <button
                  type="button"
                  data-testid="corkboard-undo-btn"
                  disabled={!canUndo}
                  onClick={() => props.onCorkboardUndo?.()}
                  aria-label="Undo board change"
                  title={`Undo last board action (Ctrl+Z)${undoDepth > 0 ? ` · ${undoDepth} in history` : ''}`}
                  className="min-w-[44px] min-h-[44px] px-2.5 rounded-[11px] bg-[#141417]/95 border border-[#EFECE6]/14 text-[#EFECE6] disabled:opacity-35 hover:border-[#EFECE6]/35 inline-flex items-center justify-center gap-1"
                >
                  <Undo2 className="w-4 h-4" />
                  {undoDepth > 0 ? (
                    <span className="text-[10px] font-mono text-[#9FB3A8] tabular-nums">
                      {undoDepth}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  data-testid="corkboard-redo-btn"
                  disabled={!canRedo}
                  onClick={() => props.onCorkboardRedo?.()}
                  aria-label="Redo board change"
                  title="Redo board action (Ctrl+Y / Cmd+Shift+Z)"
                  className="min-w-[44px] min-h-[44px] px-2.5 rounded-[11px] bg-[#141417]/95 border border-[#EFECE6]/14 text-[#EFECE6] disabled:opacity-35 hover:border-[#EFECE6]/35 inline-flex items-center justify-center"
                >
                  <Redo2 className="w-4 h-4" />
                </button>

                <div className="flex items-center rounded-[11px] bg-[#141417]/95 border border-[#EFECE6]/14 overflow-hidden">
                  <button
                    type="button"
                    aria-label="Zoom out corkboard"
                    title="Zoom out corkboard"
                    onClick={() => setBoardZoom((z) => clampZoom(z - 0.15))}
                    className="min-w-[40px] min-h-[44px] text-[#EFECE6] hover:bg-[#EFECE6]/10 inline-flex items-center justify-center"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={resetBoardView}
                    aria-label="Reset corkboard zoom and pan"
                    title="Reset zoom & pan to 100%"
                    className="min-h-[44px] px-2 font-mono text-[11px] tabular-nums text-[#D4A359] hover:bg-[#EFECE6]/10"
                  >
                    {Math.round(boardZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in corkboard"
                    title="Zoom in corkboard"
                    onClick={() => setBoardZoom((z) => clampZoom(z + 0.15))}
                    className="min-w-[40px] min-h-[44px] text-[#EFECE6] hover:bg-[#EFECE6]/10 inline-flex items-center justify-center"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Reset board view"
                    title="Fit board to screen"
                    onClick={resetBoardView}
                    className="min-w-[40px] min-h-[44px] border-l border-[#EFECE6]/10 text-[#D8C7A8] hover:bg-[#EFECE6]/10 inline-flex items-center justify-center"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            ) : null}

            <button
              type="button"
              onClick={() => {
                setInspectedPinId(null);
                setConfirmRemovePinId(null);
                setShowReconstructionPanel((prev) => !prev);
              }}
              className={`min-h-[44px] px-3.5 rounded-[11px] border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                showReconstructionPanel
                  ? 'bg-[#9B1C1C] border-[#9B1C1C] text-[#EFECE6]'
                  : 'bg-[#141417]/95 border-[#D4A359]/55 text-[#D4A359] hover:bg-[#D4A359]/12'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
              <span>
                Final 5-Pin Reconstruction
                {act3PanelUnlocked ? '' : ' (Preview)'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3 rounded-[11px] bg-[#141417]/95 border border-[#EFECE6]/16 text-xs text-[#EFECE6] hover:bg-[#1E1E24] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <X className="w-4 h-4" />
              <span>Close [Esc]</span>
            </button>
          </div>
        </div>

        {/* Interactive Zoomable & Pannable Corkboard Workspace or Final 5-Pin Reconstruction Panel */}
        {!showReconstructionPanel ? (
          <div
            ref={boardContainerRef}
            onPointerDown={handleBoardPointerDown}
            onPointerMove={handleBoardPointerMove}
            onPointerUp={handleBoardPointerUp}
            onPointerCancel={handleBoardPointerUp}
            onWheel={(e) => {
              e.preventDefault();
              setBoardZoom((z) => clampZoom(z + (e.deltaY < 0 ? 0.1 : -0.1)));
            }}
            className="relative flex-1 my-3 rounded-[16px] border border-[#D4A359]/30 bg-[#1B1612]/92 overflow-hidden cursor-grab active:cursor-grabbing"
          >
            {/* Subtle woven corkboard grain surface preserving Bureau 13's warm tactile identity */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-35"
              style={{
                backgroundImage:
                  'radial-gradient(rgba(212,163,89,0.22) 1px, transparent 0), radial-gradient(rgba(15,12,10,0.45) 1px, transparent 0)',
                backgroundSize: '26px 26px',
                backgroundPosition: '0 0, 13px 13px',
              }}
            />

            {/* Zoom & Pan Transformed Stage */}
            <div
              style={{
                transform: `translate(${boardPan.x}px, ${boardPan.y}px) scale(${boardZoom})`,
                transformOrigin: 'center center',
              }}
              className="absolute inset-0 transition-transform duration-75 ease-out"
            >
              {/* Interactive SVG Oxblood Red Strings synced with 3D InstancedMesh */}
              <svg
                aria-label="Oxblood red string connections"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                {links.map((link) => {
                  const from = pins.find((p) => p.id === link.fromPinId);
                  const to = pins.find((p) => p.id === link.toPinId);
                  if (!from || !to) return null;
                  return (
                    <g key={link.id}>
                      {/* Subtle warm discovery highlight under verified story links */}
                      {link.verifiedStoryConnection ? (
                        <line
                          x1={`${from.u * 100}%`}
                          y1={`${from.v * 100}%`}
                          x2={`${to.u * 100}%`}
                          y2={`${to.v * 100}%`}
                          stroke="rgba(212, 163, 89, 0.38)"
                          strokeWidth="6.5"
                          strokeLinecap="round"
                        />
                      ) : null}
                      {/* Taut oxblood red string */}
                      <line
                        x1={`${from.u * 100}%`}
                        y1={`${from.v * 100}%`}
                        x2={`${to.u * 100}%`}
                        y2={`${to.v * 100}%`}
                        stroke="#9B1C1C"
                        strokeWidth={link.verifiedStoryConnection ? '3' : '2.5'}
                        strokeLinecap="round"
                      />
                      {/* Clickable transparent hit area along string to select or cut */}
                      <line
                        x1={`${from.u * 100}%`}
                        y1={`${from.v * 100}%`}
                        x2={`${to.u * 100}%`}
                        y2={`${to.v * 100}%`}
                        stroke="transparent"
                        strokeWidth="14"
                        strokeLinecap="round"
                        className="pointer-events-auto cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingLinkId(link.id);
                          setEditingLinkDraft(link.tag);
                        }}
                      />
                    </g>
                  );
                })}

                {/* Live dashed oxblood red string preview while connecting two brass pins */}
                {activeStringSourcePin && boardCursorUV ? (
                  <line
                    x1={`${activeStringSourcePin.u * 100}%`}
                    y1={`${activeStringSourcePin.v * 100}%`}
                    x2={`${boardCursorUV.u * 100}%`}
                    y2={`${boardCursorUV.v * 100}%`}
                    stroke="#9B1C1C"
                    strokeWidth="2.5"
                    strokeDasharray="6 4"
                    strokeLinecap="round"
                  />
                ) : null}
              </svg>

              {/* Clickable Midpoint Tape Labels + Quick Disconnect × Button on Red Strings */}
              {links.map((link) => {
                const from = pins.find((p) => p.id === link.fromPinId);
                const to = pins.find((p) => p.id === link.toPinId);
                if (!from || !to) return null;
                const midU = (from.u + to.u) * 0.5;
                const midV = (from.v + to.v) * 0.5;
                const isEditing = editingLinkId === link.id;
                return (
                  <div
                    key={`label_${link.id}`}
                    style={{
                      left: `${midU * 100}%`,
                      top: `${midV * 100}%`,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className={`absolute z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border text-[10px] font-mono shadow-md transition-colors whitespace-nowrap ${
                      isEditing
                        ? 'bg-[#9B1C1C] border-[#EFECE6] text-[#EFECE6]'
                        : link.verifiedStoryConnection
                          ? 'bg-[#141417]/95 border-[#D4A359]/80 text-[#EFECE6] hover:border-[#EFECE6]'
                          : 'bg-[#141417]/92 border-[#9B1C1C]/75 text-[#EFECE6] hover:border-[#D4A359]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingLinkId(link.id);
                        setEditingLinkDraft(link.tag);
                      }}
                      title="Click to rename connection label"
                      className="text-left hover:underline"
                    >
                      {link.tag}
                    </button>
                    <button
                      type="button"
                      data-testid={`corkboard-disconnect-${link.id}`}
                      aria-label={`Disconnect string ${link.tag}`}
                      title="Disconnect red string"
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onCorkboardUnlink(link.id);
                        if (editingLinkId === link.id) {
                          setEditingLinkId(null);
                        }
                      }}
                      className="w-4 h-4 rounded-[4px] bg-[#9B1C1C]/35 hover:bg-[#9B1C1C] text-[#EFECE6] inline-flex items-center justify-center transition-colors"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                );
              })}

              {/* Draggable Archival Evidence Pin Cards (Preserving descriptive text underneath photos!) */}
              {pins.map((pin) => {
                const isSelected =
                  selectedPinId === pin.id || stringDragFromPinId === pin.id;
                const isDragging = draggingPinId === pin.id;
                const flagSpec =
                  FLAG_OPTIONS.find((f) => f.value === (pin.flag ?? 'unreviewed')) ??
                  FLAG_OPTIONS[0]!;
                return (
                  <div
                    key={pin.id}
                    data-board-card="true"
                    data-testid={`corkboard-card-${pin.id}`}
                    style={{
                      left: `${pin.u * 100}%`,
                      top: `${pin.v * 100}%`,
                      transform:
                        isSelected || isDragging
                          ? 'translate(-50%, -52%) scale(1.025)'
                          : 'translate(-50%, -50%) scale(1)',
                    }}
                    onPointerDown={(e) => {
                      if (
                        (e.target as HTMLElement).closest(
                          'button, input, textarea'
                        )
                      ) {
                        return;
                      }
                      e.stopPropagation();
                      props.onCorkboardBeginMovePin?.(pin.id);
                      setDraggingPinId(pin.id);
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerUp={(e) => {
                      if (
                        stringDragFromPinId &&
                        stringDragFromPinId !== pin.id
                      ) {
                        e.stopPropagation();
                        const fromId = stringDragFromPinId;
                        setStringDragFromPinId(null);
                        if (props.onCorkboardLinkPins) {
                          props.onCorkboardLinkPins(fromId, pin.id);
                        } else {
                          props.onCorkboardSelectPinForString(fromId);
                          props.onCorkboardSelectPinForString(pin.id);
                        }
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setInspectedPinId(pin.id);
                    }}
                    className={`absolute w-52 rounded-[10px] p-2.5 border shadow-2xl cursor-move select-none transition-all duration-150 ${
                      pin.category === 'photo' || pin.category === 'darkroom'
                        ? 'bg-[#EFECE6] text-[#141417]'
                        : pin.category === 'note'
                          ? 'bg-[#E6D49C] text-[#141417]'
                          : 'bg-[#D8C7A8] text-[#141417]'
                    } ${
                      isSelected
                        ? 'border-[#9B1C1C] ring-2 ring-[#9B1C1C] z-20'
                        : isDragging
                          ? 'border-[#D4A359] ring-2 ring-[#D4A359]/60 z-20'
                          : 'border-[#3A3D40]/55 hover:border-[#D4A359]'
                    }`}
                  >
                    {/* Brass Pin & Quick Actions Header */}
                    <div className="flex items-center justify-between gap-1 mb-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {pin.category === 'note' ? (
                          <StickyNote className="w-3 h-3 text-[#8C5B14] shrink-0" />
                        ) : null}
                        <span className="text-[10px] font-mono text-[#6E675C] truncate">
                          {pin.category}
                          {pin.flag && pin.flag !== 'unreviewed' ? (
                            <span className={`font-semibold ${flagSpec.badgeClass}`}>
                              {' '}
                              · {flagSpec.label}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectedPinId(pin.id);
                          }}
                          aria-label={`Inspect and edit ${pin.title}`}
                          title="Inspect evidence record & edit notes"
                          className="min-w-[28px] min-h-[28px] rounded-[7px] bg-[#141417]/10 hover:bg-[#141417]/20 text-[#141417] inline-flex items-center justify-center transition-colors"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setStringDragFromPinId(pin.id);
                          }}
                          onPointerUp={(e) => {
                            e.stopPropagation();
                            if (
                              stringDragFromPinId &&
                              stringDragFromPinId !== pin.id
                            ) {
                              const fromId = stringDragFromPinId;
                              setStringDragFromPinId(null);
                              if (props.onCorkboardLinkPins) {
                                props.onCorkboardLinkPins(fromId, pin.id);
                              } else {
                                props.onCorkboardSelectPinForString(fromId);
                                props.onCorkboardSelectPinForString(pin.id);
                              }
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setStringDragFromPinId(null);
                            props.onCorkboardSelectPinForString(pin.id);
                          }}
                          aria-label={`Link brass pin on ${pin.title}`}
                          title="Click or drag to another brass pin to connect an oxblood red string"
                          className={`min-w-[28px] min-h-[28px] rounded-[7px] flex items-center justify-center border transition-colors ${
                            isSelected
                              ? 'bg-[#9B1C1C] border-[#9B1C1C] text-[#EFECE6]'
                              : 'bg-[#D4A359] border-[#141417]/25 text-[#141417] hover:bg-[#DFB26A]'
                          }`}
                        >
                          <Link2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          data-testid={`corkboard-remove-btn-${pin.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmRemovePinId(pin.id);
                          }}
                          aria-label={`Remove or unpin ${pin.title}`}
                          title="Unpin to Case File Drawer or remove from board"
                          className="min-w-[28px] min-h-[28px] rounded-[7px] bg-[#141417]/10 hover:bg-[#9B1C1C]/20 hover:text-[#9B1C1C] text-[#3A3D40] inline-flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Real 4:3 Archival Photograph / Forensic Plate or Inline Sticky Note Editor */}
                    {pin.category === 'note' ? (
                      <div className="mb-1.5">
                        <textarea
                          rows={3}
                          aria-label={`Sticky note text for ${pin.title}`}
                          value={pin.backNote ?? ''}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            props.onCorkboardUpdatePin?.(pin.id, {
                              backNote: e.target.value,
                            })
                          }
                          className="w-full p-2 rounded-[7px] bg-[#DFC98B]/65 border border-[#8C5B14]/35 text-[11px] text-[#141417] leading-snug resize-none focus:outline-none focus:border-[#8C5B14]"
                          placeholder="Write detective deduction..."
                        />
                      </div>
                    ) : (
                      <div className="mb-2">
                        <EvidenceCardMedia
                          id={pin.id}
                          title={pin.title}
                          subtitle={pin.subtitle}
                          category={pin.category}
                          dataUrl={pin.dataUrl}
                          variant="card"
                          showCaption={false}
                          imageAriaLabel={`Open full resolution view of ${pin.title}`}
                          onImageClick={(e) => {
                            e.stopPropagation();
                            setInspectedPinId(pin.id);
                          }}
                        />
                      </div>
                    )}

                    {/* Preserved Descriptive Text Underneath Photograph */}
                    <div className="text-xs font-semibold leading-tight text-[#141417]">
                      {pin.title}
                    </div>
                    <div className="text-[10px] font-mono text-[#3A3D40] mt-0.5 leading-snug">
                      {pin.subtitle}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Case File Drawer Popover (Restore Unpinned Exhibits) */}
            {showCaseFileDrawer ? (
              <div
                data-board-dialog="true"
                data-testid="corkboard-case-file-drawer"
                onClick={(e) => e.stopPropagation()}
                className="absolute top-3 right-3 z-20 w-80 max-w-[calc(100%-1.5rem)] max-h-80 overflow-y-auto rounded-[14px] bg-[#141417]/96 border border-[#D8C7A8]/35 p-3.5 text-[#EFECE6] shadow-2xl"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EFECE6]/10">
                  <div>
                    <div className="text-xs font-semibold text-[#EFECE6]">
                      Case File Drawer
                    </div>
                    <div className="text-[11px] text-[#9FB3A8]">
                      Unpinned exhibits &amp; protected case backups
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCaseFileDrawer(false)}
                    aria-label="Close Case File Drawer"
                    className="w-7 h-7 rounded-[7px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/18 inline-flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {unpinnedPins.length === 0 ? (
                  <div className="py-5 text-center text-xs text-[#9FB3A8]">
                    All active case exhibits are currently pinned on the board.
                  </div>
                ) : (
                  <div className="mt-2.5 flex flex-col gap-2">
                    {unpinnedPins.map((up) => (
                      <div
                        key={up.id}
                        className="p-2.5 rounded-[10px] bg-[#09090B]/80 border border-[#EFECE6]/12 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#EFECE6] truncate">
                            {up.title}
                          </div>
                          <div className="text-[10px] font-mono text-[#9FB3A8] truncate">
                            {up.subtitle}
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid={`corkboard-restore-pin-${up.id}`}
                          onClick={() => props.onCorkboardRestorePin?.(up.id)}
                          className="min-h-[32px] px-2.5 rounded-[8px] bg-[#D4A359] text-[#09090B] text-[11px] font-semibold shrink-0 inline-flex items-center gap-1"
                        >
                          <Pin className="w-3 h-3" />
                          <span>Re-Pin</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {/* String Tag Inline Editor Bar when a red string is clicked */}
            {editingLink ? (
              <div
                data-board-dialog="true"
                className="absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-[12px] bg-[#141417]/96 border border-[#9B1C1C]/75 text-[#EFECE6] shadow-xl"
              >
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <Link2 className="w-4 h-4 text-[#D4A359] shrink-0" />
                  <input
                    type="text"
                    aria-label="Edit red string connection label"
                    value={editingLinkDraft}
                    onChange={(e) => setEditingLinkDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        props.onCorkboardUpdateLinkTag?.(
                          editingLink.id,
                          editingLinkDraft
                        );
                        setEditingLinkId(null);
                      }
                    }}
                    className="flex-1 min-h-[36px] px-2.5 rounded-[8px] bg-[#09090B] border border-[#EFECE6]/16 text-xs font-mono text-[#EFECE6]"
                    placeholder="Connection hypothesis (e.g. 11:42 Alibi Contradiction)"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      props.onCorkboardUpdateLinkTag?.(
                        editingLink.id,
                        editingLinkDraft
                      );
                      setEditingLinkId(null);
                    }}
                    className="min-h-[38px] px-3 rounded-[8px] bg-[#D4A359] text-[#09090B] text-xs font-semibold"
                  >
                    Save Label
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      props.onCorkboardUnlink(editingLink.id);
                      setEditingLinkId(null);
                    }}
                    className="min-h-[38px] px-3 rounded-[8px] bg-[#9B1C1C]/25 border border-[#9B1C1C] text-[#EFECE6] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Cut String</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingLinkId(null)}
                    className="min-h-[38px] px-2.5 rounded-[8px] bg-[#EFECE6]/10 text-xs text-[#EFECE6]"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : activeStringSourcePin ? (
              <div className="pointer-events-none absolute bottom-3 left-3 z-20 px-3.5 py-2 rounded-[10px] bg-[#141417]/94 border border-[#9B1C1C] text-xs font-mono text-[#EFECE6]">
                Red string active from &ldquo;{activeStringSourcePin.title}&rdquo; — click or release on another card&apos;s brass pin to connect, or click the same pin to cancel.
              </div>
            ) : null}

            {/* Clean Confirmation Dialog before removing or unpinning evidence cards/photographs */}
            {confirmRemovePin ? (
              <div
                role="dialog"
                data-board-dialog="true"
                data-testid="corkboard-remove-confirm-dialog"
                aria-label={`Confirm removal of ${confirmRemovePin.title}`}
                onClick={() => setConfirmRemovePinId(null)}
                className="absolute inset-0 z-40 flex items-center justify-center p-4 bg-[#09090B]/82 backdrop-blur-sm"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-[16px] bg-[#141417] border border-[#EFECE6]/18 p-5 text-[#EFECE6] shadow-2xl flex flex-col gap-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#D4A359]">
                        {isStoryCriticalPin(confirmRemovePin)
                          ? 'Story-Critical Case Exhibit'
                          : 'Investigation Board Exhibit'}
                      </div>
                      <h3 className="text-sm font-semibold text-[#EFECE6] mt-0.5">
                        Remove &ldquo;{confirmRemovePin.title}&rdquo;?
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmRemovePinId(null)}
                      aria-label="Cancel removal"
                      className="w-8 h-8 rounded-[8px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/18 inline-flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-[#D8C7A8] leading-relaxed">
                    {isStoryCriticalPin(confirmRemovePin)
                      ? 'This exhibit is a core clue for Case 01: The Exposure. You can unpin it to the Case File Drawer to clear board space, or remove it (a protected copy stays recoverable in the Case Drawer and Undo stack so the investigation never locks).'
                      : 'Choose whether to unpin this item into the Case File Drawer for later reference, or delete it from the board (recoverable via Undo Ctrl+Z).'}
                  </p>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-[#EFECE6]/10">
                    <button
                      type="button"
                      onClick={() => setConfirmRemovePinId(null)}
                      className="min-h-[40px] px-3.5 rounded-[9px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/16 text-xs text-[#EFECE6]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="corkboard-confirm-unpin-btn"
                      onClick={() => {
                        const targetId = confirmRemovePin.id;
                        setConfirmRemovePinId(null);
                        if (inspectedPinId === targetId) {
                          setInspectedPinId(null);
                        }
                        props.onCorkboardRemovePin?.(targetId, {
                          mode: 'unpin',
                          confirmStoryCritical: true,
                        });
                      }}
                      className="min-h-[40px] px-3.5 rounded-[9px] bg-[#D8C7A8] hover:bg-[#D4A359] text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <Box className="w-3.5 h-3.5" />
                      <span>Unpin to Case Drawer</span>
                    </button>
                    <button
                      type="button"
                      data-testid="corkboard-confirm-delete-btn"
                      onClick={() => {
                        const targetId = confirmRemovePin.id;
                        setConfirmRemovePinId(null);
                        if (inspectedPinId === targetId) {
                          setInspectedPinId(null);
                        }
                        props.onCorkboardRemovePin?.(targetId, {
                          mode: 'delete',
                          confirmStoryCritical: true,
                        });
                      }}
                      className="min-h-[40px] px-3.5 rounded-[9px] bg-[#9B1C1C] hover:bg-[#B22222] text-[#EFECE6] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete from Board</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Full-Resolution Evidence Record Lightbox & Field Note Editor */}
            {inspectedPin ? (
              <div
                role="dialog"
                data-board-dialog="true"
                aria-label={`Evidence Record: ${inspectedPin.title}`}
                onClick={() => setInspectedPinId(null)}
                className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-[#09090B]/84"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-4xl max-h-full overflow-y-auto rounded-[18px] bg-[#141417] border border-[#D4A359]/45 text-[#EFECE6] shadow-2xl grid grid-cols-1 lg:grid-cols-12"
                >
                  {/* Left: Crisp Full-Res 4:3 Photograph + Preserved Descriptive Caption Underneath */}
                  <div className="lg:col-span-7 p-4 sm:p-5 bg-[#0E0E11] border-b lg:border-b-0 lg:border-r border-[#EFECE6]/10 flex flex-col justify-between gap-3">
                    <EvidenceCardMedia
                      id={inspectedPin.id}
                      title={inspectedPin.title}
                      subtitle={inspectedPin.subtitle}
                      description={inspectedPin.description}
                      category={inspectedPin.category}
                      dataUrl={inspectedPin.dataUrl}
                      capturedAtLabel={inspectedPin.capturedAtLabel}
                      locationLabel={inspectedPin.locationId}
                      subjectTag={inspectedPin.subjectTag}
                      capturedBy={inspectedPin.capturedBy}
                      zoomLabel={inspectedPin.zoomLabel}
                      variant="lightbox"
                      showCaption
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#9FB3A8]">
                      <span>
                        Category: {inspectedPin.category}
                        {inspectedPin.capturedAtLabel
                          ? ` · ${inspectedPin.capturedAtLabel}`
                          : ''}
                        {inspectedPin.zoomLabel ? ` · ${inspectedPin.zoomLabel}` : ''}
                      </span>
                      {props.onCorkboardInspectPin3D ? (
                        <button
                          type="button"
                          onClick={() => {
                            const target = inspectedPin;
                            setInspectedPinId(null);
                            props.onCorkboardInspectPin3D?.(target);
                          }}
                          className="min-h-[34px] px-3 rounded-[8px] bg-[#1A1A20] border border-[#D4A359]/50 text-[#D4A359] hover:bg-[#D4A359]/15 text-[11px] font-sans font-semibold inline-flex items-center gap-1.5"
                        >
                          <Box className="w-3.5 h-3.5" />
                          <span>Inspect in 3D</span>
                        </button>
                      ) : (
                        <span>Exhibit ID: {inspectedPin.id}</span>
                      )}
                    </div>
                  </div>

                  {/* Right: Detective Field Notes, Title, Description, Forensic Tag & Actions */}
                  <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col justify-between gap-4">
                    <div className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-mono text-[#D4A359]">
                            Evidence Record &amp; Field Notes
                          </div>
                          <h3 className="text-sm font-semibold text-[#EFECE6] mt-0.5">
                            Annotate Exhibit
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setInspectedPinId(null)}
                          aria-label="Close Evidence Record"
                          className="min-w-[40px] min-h-[40px] rounded-[9px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/18 text-[#EFECE6] inline-flex items-center justify-center"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[#9FB3A8] font-mono text-[11px]">
                          Card Title
                        </span>
                        <input
                          type="text"
                          value={inspectedPin.title}
                          onChange={(e) =>
                            props.onCorkboardUpdatePin?.(inspectedPin.id, {
                              title: e.target.value,
                            })
                          }
                          className="min-h-[38px] px-3 rounded-[9px] bg-[#09090B] border border-[#EFECE6]/16 text-xs text-[#EFECE6]"
                        />
                      </label>

                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[#9FB3A8] font-mono text-[11px]">
                          Caption / Subtitle
                        </span>
                        <input
                          type="text"
                          value={inspectedPin.subtitle}
                          onChange={(e) =>
                            props.onCorkboardUpdatePin?.(inspectedPin.id, {
                              subtitle: e.target.value,
                            })
                          }
                          className="min-h-[38px] px-3 rounded-[9px] bg-[#09090B] border border-[#EFECE6]/16 text-xs text-[#EFECE6]"
                        />
                      </label>

                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[#9FB3A8] font-mono text-[11px]">
                          Evidence Description
                        </span>
                        <textarea
                          rows={2}
                          aria-label="Evidence Description"
                          value={inspectedPin.description ?? ''}
                          onChange={(e) =>
                            props.onCorkboardUpdatePin?.(inspectedPin.id, {
                              description: e.target.value,
                            })
                          }
                          className="p-2.5 rounded-[9px] bg-[#09090B] border border-[#EFECE6]/16 text-xs text-[#EFECE6] leading-relaxed resize-none"
                          placeholder="Describe physical details, lens framing, or forensic context..."
                        />
                      </label>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-[#9FB3A8] font-mono text-[11px]">
                          Forensic Status Flag
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {FLAG_OPTIONS.map((opt) => {
                            const active =
                              (inspectedPin.flag ?? 'unreviewed') === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  props.onCorkboardUpdatePin?.(inspectedPin.id, {
                                    flag: opt.value,
                                  })
                                }
                                className={`min-h-[34px] px-2.5 rounded-[8px] border text-xs font-medium transition-colors ${
                                  active
                                    ? 'bg-[#D4A359]/22 border-[#D4A359] text-[#EFECE6]'
                                    : 'bg-[#09090B]/70 border-[#EFECE6]/12 text-[#D8C7A8] hover:border-[#EFECE6]/30'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[#9FB3A8] font-mono text-[11px]">
                          Back-of-Card Detective Notes
                        </span>
                        <textarea
                          rows={3}
                          value={inspectedPin.backNote ?? ''}
                          onChange={(e) =>
                            props.onCorkboardUpdatePin?.(inspectedPin.id, {
                              backNote: e.target.value,
                            })
                          }
                          className="p-2.5 rounded-[9px] bg-[#09090B] border border-[#EFECE6]/16 text-xs text-[#EFECE6] leading-relaxed resize-none"
                          placeholder="Record timestamps, contradictions, or suspect connections..."
                        />
                      </label>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EFECE6]/10">
                      <button
                        type="button"
                        data-testid="corkboard-modal-remove-btn"
                        onClick={() => {
                          setConfirmRemovePinId(inspectedPin.id);
                        }}
                        className="min-h-[40px] px-3 rounded-[9px] bg-[#9B1C1C]/20 border border-[#9B1C1C]/75 text-[#EFECE6] hover:bg-[#9B1C1C]/35 text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {isStoryCriticalPin(inspectedPin)
                            ? 'Unpin / Remove Exhibit'
                            : 'Remove Card'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setInspectedPinId(null)}
                        className="min-h-[40px] px-4 rounded-[9px] bg-[#D4A359] text-[#09090B] text-xs font-semibold"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex-1 my-4 overflow-y-auto rounded-[16px] bg-[#141417]/96 border border-[#D4A359]/45 p-5 text-[#EFECE6]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFECE6]/12">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#D4A359]">
                  Act III · Final 5-Pin Reconstruction Panel
                </div>
                <h3 className="text-base font-semibold tracking-[-0.02em] mt-0.5">
                  Case 01 — The Exposure Verdict Board
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  const res =
                    props.onCorkboardEvaluateReconstruction(
                      reconstructionAnswers
                    );
                  setReconstructionVerdict(res);
                }}
                className="min-h-[40px] px-4 rounded-[10px] bg-[#9B1C1C] hover:bg-[#B22222] text-[#EFECE6] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Lock 5-Pin Verdict</span>
              </button>
            </div>

            {reconstructionVerdict ? (
              <div
                className={`mt-4 p-3.5 rounded-[12px] border text-xs leading-relaxed ${
                  reconstructionVerdict.allCorrect
                    ? 'bg-[#9FB3A8]/15 border-[#9FB3A8] text-[#EFECE6]'
                    : 'bg-[#9B1C1C]/18 border-[#9B1C1C] text-[#D8C7A8]'
                }`}
              >
                <div className="font-mono uppercase text-[11px] text-[#D4A359] mb-1">
                  VERIFIED {reconstructionVerdict.solvedCount} /{' '}
                  {reconstructionVerdict.totalSlots}
                </div>
                {reconstructionVerdict.verdictSummary}
              </div>
            ) : null}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
              {FINAL_RECONSTRUCTION_SLOTS.map((slot) => {
                const chosen = reconstructionAnswers[slot.id] ?? '';
                const verified = reconstructionVerdict?.slotResults[slot.id];
                return (
                  <div
                    key={slot.id}
                    className={`p-3.5 rounded-[12px] bg-[#09090B]/70 border ${
                      verified === true
                        ? 'border-[#9FB3A8]'
                        : verified === false
                          ? 'border-[#9B1C1C]'
                          : 'border-[#EFECE6]/12'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#D4A359] mb-2">
                      {slot.prompt}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {slot.options.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setReconstructionAnswers((prev) => ({
                              ...prev,
                              [slot.id]: opt.value,
                            }))
                          }
                          className={`text-left px-3 py-2 rounded-[9px] border text-xs transition-colors ${
                            chosen === opt.value
                              ? 'bg-[#D4A359]/22 border-[#D4A359] text-[#EFECE6]'
                              : 'bg-[#141417] border-[#EFECE6]/10 text-[#D8C7A8] hover:border-[#EFECE6]/28'
                          }`}
                        >
                          <div className="font-medium">{opt.label}</div>
                          <div className="text-[10px] font-mono text-[#9FB3A8] mt-0.5">
                            {opt.evidenceHint}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 4. 3D DARKROOM BATH & OPTICAL ENLARGER (PHASE 4 STUDIO GLASS REDESIGN)
  // =========================================================================
  if (activeInstrument === 'darkroom') {
    const allowed = canAccessDarkroom(roleBadge, lobbyPlayerCount);
    const snap = props.darkroomSnapshot;
    const activeNeg =
      snap.negatives.find((n) => n.id === snap.activeNegativeId) ??
      snap.negatives[0]!;
    const devPct = Math.round(activeNeg.developed01 * 100);
    const isToneModified =
      Math.abs(snap.settings.exposure) > 0.01 ||
      Math.abs(snap.settings.contrast - 1.15) > 0.01;

    const handlePrimaryAction = () => {
      if (snap.primaryActionKind === 'develop_film') {
        props.onDarkroomDip();
      } else if (snap.primaryActionKind === 'apply_negative_invert') {
        props.onDarkroomSettingsChange({ negativeInvert: true });
      } else if (snap.primaryActionKind === 'align_shadow_protractor') {
        props.onDarkroomSettingsChange({
          protractorOn: true,
          protractorAngleDeg: 67,
          contrast: Math.max(1.2, snap.settings.contrast),
        });
      } else {
        if (props.onDarkroomPinDevelopedPrint) {
          props.onDarkroomPinDevelopedPrint(activeNeg.id);
        } else {
          props.onDarkroomDip();
        }
      }
    };

    const handleResetToneAndOptics = () => {
      if (props.onDarkroomResetToneAndOptics) {
        props.onDarkroomResetToneAndOptics();
      } else {
        props.onDarkroomSettingsChange({
          exposure: 0.0,
          contrast: 1.15,
        });
      }
    };

    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center p-3 sm:p-5 bg-[#09090B]/86 backdrop-blur-md">
        <div className="w-full max-w-6xl max-h-full overflow-y-auto rounded-[18px] bg-[#141417]/96 border border-[#EFECE6]/14 text-[#EFECE6] shadow-2xl">
          {/* Calm Studio Glass Header */}
          <div className="px-5 py-3.5 border-b border-[#EFECE6]/10 flex items-center justify-between gap-3 bg-[#141417]">
            <div className="flex items-center gap-2.5 min-w-0">
              <FlaskConical className="w-4 h-4 text-[#D8C7A8] shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold tracking-[-0.02em] truncate">
                  Darkroom Enlarger &amp; Chemical Bath
                </h2>
                <div className="text-[11px] font-mono text-[#9FB3A8] truncate">
                  {activeNeg.label} · {activeNeg.subtitle}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              title="Close Darkroom Workbench (Esc)"
              className="min-h-[40px] px-3 rounded-[9px] bg-[#EFECE6]/8 hover:bg-[#EFECE6]/14 border border-[#EFECE6]/12 text-xs text-[#EFECE6] inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
              <span>Close [Esc]</span>
            </button>
          </div>

          {!allowed ? (
            <div className="p-8 text-center">
              <Lock className="w-8 h-8 text-[#D8C7A8] mx-auto mb-3" />
              <div className="text-sm font-semibold">
                Restricted to Darkroom Tech (4+ Player Squad)
              </div>
              <p className="text-xs text-[#D8C7A8] mt-1.5 max-w-md mx-auto">
                Your squad&apos;s designated Darkroom Technician handles optical enlarger development in full 4–6 detective lobbies.
              </p>
            </div>
          ) : (
            <>
              {/* Calm 1-Line Contextual Step Guide */}
              <div
                data-testid="darkroom-contextual-step-guide"
                className="px-5 py-2.5 border-b border-[#EFECE6]/10 bg-[#09090B]/70 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 text-[#EFECE6]">
                  <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9FB3A8] shrink-0">
                    Step Guide
                  </span>
                  <span className="text-[#EFECE6]/30">·</span>
                  <span className="text-[#D8C7A8] leading-snug">
                    {snap.contextualStepGuide}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-[#9FB3A8] tabular-nums shrink-0">
                  Safelight 650nm · 4:3 Silver-Gelatin
                </span>
              </div>

              {/* Main 70% Center Stage / 30% Right Inspector Rail Layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 p-4 sm:p-5 items-start">
                {/* CENTER STAGE (~70% Viewport: 8 of 12 columns on desktop) */}
                <div className="lg:col-span-8 flex flex-col gap-3.5">
                  <div className="rounded-[14px] overflow-hidden border border-[#EFECE6]/14 bg-[#09090B] shadow-inner">
                    <canvas
                      ref={darkroomCanvasRef}
                      width={640}
                      height={480}
                      className="w-full aspect-[4/3] block bg-[#09090B]"
                    />
                    {/* Subtle Chemical-Bath / Enlarger Status Indicator Bar */}
                    <div className="px-4 py-2.5 bg-[#09090B]/95 border-t border-[#EFECE6]/10 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <div className="flex items-center gap-2 text-[#D8C7A8]">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            snap.isDipping
                              ? 'bg-[#D4A359] animate-pulse'
                              : activeNeg.developed01 >= 0.99
                                ? 'bg-[#9FB3A8]'
                                : 'bg-[#EFECE6]/35'
                          }`}
                        />
                        <span>{snap.chemicalStatusLabel}</span>
                      </div>
                      <div className="flex items-center gap-3 text-[#9FB3A8]">
                        <span>DEV {devPct}%</span>
                        <span className="text-[#EFECE6]/25">|</span>
                        <span>
                          {snap.settings.exposure >= 0 ? '+' : ''}
                          {snap.settings.exposure.toFixed(2)} EV ·{' '}
                          {snap.settings.contrast.toFixed(2)}x
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Crisp Visual Clue Discovery Banner when a hidden clue locks in */}
                  {snap.activeFindingSummary ? (
                    <div
                      data-testid="darkroom-finding-banner"
                      className="px-4 py-3 rounded-[12px] bg-[#101814] border border-[#9FB3A8]/55 flex items-start justify-between gap-3 text-xs text-[#EFECE6]"
                    >
                      <div className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#9FB3A8] shrink-0 mt-0.5" />
                        <div>
                          <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9FB3A8]">
                            Forensic Clue Exposed &amp; Logged
                          </div>
                          <div className="text-xs text-[#EFECE6] mt-0.5 leading-relaxed">
                            {snap.activeFindingSummary}
                          </div>
                        </div>
                      </div>
                      {props.onDarkroomPinDevelopedPrint ? (
                        <button
                          type="button"
                          onClick={() =>
                            props.onDarkroomPinDevelopedPrint?.(activeNeg.id)
                          }
                          title="Save this verified darkroom print directly to the Investigation Board"
                          className="min-h-[34px] px-3 rounded-[8px] bg-[#EFECE6]/12 hover:bg-[#EFECE6]/20 border border-[#EFECE6]/16 text-[11px] font-medium text-[#EFECE6] shrink-0 inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Pin className="w-3.5 h-3.5" />
                          <span>Save Print</span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Compact Film Strip Selector Tray below the canvas */}
                  <div className="rounded-[12px] bg-[#09090B]/60 border border-[#EFECE6]/10 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9FB3A8]">
                        35mm Film Strip Tray ({snap.negatives.length})
                      </span>
                      <span className="text-[11px] text-[#D8C7A8]">
                        Select a recovered negative or camera exposure to inspect
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto pr-1">
                      {snap.negatives.map((neg) => {
                        const isSelected = snap.activeNegativeId === neg.id;
                        const negDevPct = Math.round(neg.developed01 * 100);
                        return (
                          <button
                            key={neg.id}
                            type="button"
                            disabled={!neg.recovered}
                            title={
                              neg.recovered
                                ? `${neg.label} — ${neg.description ?? neg.subtitle}`
                                : 'Locked until Roll #09 canister is recovered from underneath the Room 13 cardboard box'
                            }
                            onClick={() => props.onDarkroomSelectNegative(neg.id)}
                            className={`text-left px-3 py-2 rounded-[9px] border text-xs transition-colors flex items-center justify-between gap-2 ${
                              !neg.recovered
                                ? 'bg-[#09090B]/40 border-[#EFECE6]/8 text-[#EFECE6]/35 cursor-not-allowed'
                                : isSelected
                                  ? 'bg-[#EFECE6]/12 border-[#EFECE6]/45 text-[#EFECE6]'
                                  : 'bg-[#09090B]/75 border-[#EFECE6]/10 text-[#D8C7A8] hover:border-[#EFECE6]/25'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-medium truncate">
                                {neg.recovered
                                  ? neg.label
                                  : 'Roll #09 — Locked (Inspect Cardboard Box)'}
                              </div>
                              <div className="text-[10px] font-mono text-[#9FB3A8] truncate mt-0.5">
                                {neg.subtitle}
                              </div>
                            </div>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#09090B]/80 border border-[#EFECE6]/10 text-[#9FB3A8] shrink-0 tabular-nums">
                              {!neg.recovered
                                ? 'LOCKED'
                                : neg.shadowAngleVerified || neg.bribeRevealed
                                  ? 'EXPOSED'
                                  : `${negDevPct}%`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* RIGHT INSPECTOR RAIL (~30% Viewport: 4 of 12 columns, Compact & Quiet, 3 Sections) */}
                <div className="lg:col-span-4 rounded-[14px] bg-[#09090B]/75 border border-[#EFECE6]/12 p-4 flex flex-col divide-y divide-[#EFECE6]/10">
                  {/* SECTION 1: PRIMARY ACTION */}
                  <div className="pb-4 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9FB3A8]">
                        1. Primary Action
                      </span>
                      <span className="text-[10px] font-mono text-[#D8C7A8] tabular-nums">
                        {devPct >= 99 ? 'Developed' : `${devPct}% Bath`}
                      </span>
                    </div>

                    <button
                      type="button"
                      data-testid="darkroom-primary-action"
                      onClick={handlePrimaryAction}
                      title={snap.contextualStepGuide}
                      className="min-h-[44px] w-full px-4 rounded-[10px] bg-[#EFECE6] hover:bg-[#D8C7A8] text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
                    >
                      {snap.primaryActionKind === 'save_print_to_board' ? (
                        <Pin className="w-3.5 h-3.5 shrink-0" />
                      ) : snap.primaryActionKind === 'apply_negative_invert' ? (
                        <FlipHorizontal2 className="w-3.5 h-3.5 shrink-0" />
                      ) : snap.primaryActionKind === 'align_shadow_protractor' ? (
                        <Compass className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{snap.primaryActionLabel}</span>
                    </button>

                    <p className="text-[11px] text-[#9FB3A8] leading-relaxed">
                      {snap.primaryActionKind === 'develop_film'
                        ? 'Submerges the active 35mm strip in the crimson developer bath to reveal the latent image.'
                        : snap.primaryActionKind === 'apply_negative_invert'
                          ? 'Inverts high-key silver tones on Roll #09 to expose the hidden daylight payoff.'
                          : snap.primaryActionKind === 'align_shadow_protractor'
                            ? 'Locks the optical protractor to 67° along the Track 4 signal shadow.'
                            : 'Exports the current 4:3 optical print and pins it directly to the Investigation Board.'}
                    </p>

                    {/* Quiet secondary utility links so re-dipping or saving early is always accessible */}
                    {activeNeg.developed01 >= 0.45 ? (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={props.onDarkroomDip}
                          title="Submerge the sheet again to replay chemical emergence"
                          className="text-[11px] font-mono text-[#D8C7A8] hover:text-[#EFECE6] underline underline-offset-4"
                        >
                          Re-dip in chemical bath
                        </button>
                        {snap.primaryActionKind !== 'save_print_to_board' &&
                        props.onDarkroomPinDevelopedPrint ? (
                          <button
                            type="button"
                            onClick={() =>
                              props.onDarkroomPinDevelopedPrint?.(activeNeg.id)
                            }
                            title="Save current print state to the Investigation Board"
                            className="text-[11px] font-mono text-[#D8C7A8] hover:text-[#EFECE6] underline underline-offset-4 inline-flex items-center gap-1"
                          >
                            <Pin className="w-3 h-3" />
                            <span>Save to Board</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {/* SECTION 2: TONE & OPTICS */}
                  <div className="py-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9FB3A8] inline-flex items-center gap-1.5">
                        <Sliders className="w-3.5 h-3.5" />
                        <span>2. Tone &amp; Optics</span>
                      </span>
                      <button
                        type="button"
                        data-testid="darkroom-reset-tone"
                        disabled={!isToneModified}
                        onClick={handleResetToneAndOptics}
                        title="Reset Exposure (0.00 EV) and Contrast (1.15x) to default enlarger calibration"
                        className="min-h-[28px] px-2.5 rounded-[7px] bg-[#EFECE6]/8 hover:bg-[#EFECE6]/14 disabled:opacity-40 border border-[#EFECE6]/12 text-[11px] font-mono text-[#EFECE6] inline-flex items-center gap-1 transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    </div>

                    {/* Exposure Slider */}
                    <label
                      className="flex flex-col gap-1"
                      title="Exposure — Adjusts enlarger lamp brightness in EV stops (-1.00 to +1.00 EV) to recover washed-out highlights or dark shadows"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#EFECE6]">
                          Exposure
                        </span>
                        <span className="font-mono text-[11px] text-[#D8C7A8] tabular-nums">
                          {snap.settings.exposure >= 0 ? '+' : ''}
                          {snap.settings.exposure.toFixed(2)} EV
                        </span>
                      </div>
                      <span className="text-[11px] text-[#9FB3A8]">
                        Adjusts lamp density to recover blown highlights or shadow detail
                      </span>
                      <input
                        type="range"
                        aria-label="Exposure"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={snap.settings.exposure}
                        onChange={(e) =>
                          props.onDarkroomSettingsChange({
                            exposure: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#EFECE6] mt-0.5"
                      />
                    </label>

                    {/* Contrast Slider */}
                    <label
                      className="flex flex-col gap-1"
                      title="Contrast — Separates dark shadow edges from midtones (0.50x to 2.40x) to sharpen shadow angle measurements"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#EFECE6]">
                          Contrast
                        </span>
                        <span className="font-mono text-[11px] text-[#D8C7A8] tabular-nums">
                          {snap.settings.contrast.toFixed(2)}x
                        </span>
                      </div>
                      <span className="text-[11px] text-[#9FB3A8]">
                        Sharpens edge separation between shadows and bright ballast
                      </span>
                      <input
                        type="range"
                        aria-label="Contrast"
                        min={0.5}
                        max={2.4}
                        step={0.05}
                        value={snap.settings.contrast}
                        onChange={(e) =>
                          props.onDarkroomSettingsChange({
                            contrast: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#EFECE6] mt-0.5"
                      />
                    </label>
                  </div>

                  {/* SECTION 3: FORENSIC TOOLS */}
                  <div className="pt-4 flex flex-col gap-2.5">
                    <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9FB3A8]">
                      3. Forensic Tools
                    </div>

                    {/* Tool 1: Negative Invert */}
                    <button
                      type="button"
                      data-testid="darkroom-toggle-invert"
                      onClick={() =>
                        props.onDarkroomSettingsChange({
                          negativeInvert: !snap.settings.negativeInvert,
                        })
                      }
                      title="Negative Invert — Reverses light and dark silver-halide tones to reveal overexposed white prints like Roll #09"
                      className={`w-full text-left p-2.5 rounded-[10px] border transition-colors flex items-start justify-between gap-2.5 ${
                        snap.settings.negativeInvert
                          ? 'bg-[#EFECE6]/16 border-[#EFECE6]/45 text-[#EFECE6]'
                          : 'bg-[#141417]/80 border-[#EFECE6]/10 text-[#D8C7A8] hover:border-[#EFECE6]/25'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <FlipHorizontal2 className="w-4 h-4 shrink-0 mt-0.5 text-[#EFECE6]" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#EFECE6]">
                            Negative Invert
                          </div>
                          <div className="text-[11px] text-[#9FB3A8] leading-snug mt-0.5">
                            Reverses light and dark tones to expose blown-out white prints
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded shrink-0 ${
                          snap.settings.negativeInvert
                            ? 'bg-[#EFECE6] text-[#09090B] font-semibold'
                            : 'bg-[#09090B] text-[#9FB3A8] border border-[#EFECE6]/12'
                        }`}
                      >
                        {snap.settings.negativeInvert ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    {/* Tool 2: UV Inspection */}
                    <button
                      type="button"
                      data-testid="darkroom-toggle-uv"
                      onClick={() =>
                        props.onDarkroomSettingsChange({
                          uvLampOn: !snap.settings.uvLampOn,
                        })
                      }
                      title="UV Inspection — Illuminates 365nm fluorescent lab watermarks, film stock codes, and hidden emulsion timestamps"
                      className={`w-full text-left p-2.5 rounded-[10px] border transition-colors flex items-start justify-between gap-2.5 ${
                        snap.settings.uvLampOn
                          ? 'bg-[#EFECE6]/16 border-[#EFECE6]/45 text-[#EFECE6]'
                          : 'bg-[#141417]/80 border-[#EFECE6]/10 text-[#D8C7A8] hover:border-[#EFECE6]/25'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Flashlight className="w-4 h-4 shrink-0 mt-0.5 text-[#EFECE6]" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#EFECE6]">
                            UV Inspection
                          </div>
                          <div className="text-[11px] text-[#9FB3A8] leading-snug mt-0.5">
                            Reveals fluorescent 365nm lab watermarks and emulsion stamps
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded shrink-0 ${
                          snap.settings.uvLampOn
                            ? 'bg-[#EFECE6] text-[#09090B] font-semibold'
                            : 'bg-[#09090B] text-[#9FB3A8] border border-[#EFECE6]/12'
                        }`}
                      >
                        {snap.settings.uvLampOn ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    {/* Tool 3: Shadow Angle Protractor (Toggle pill + aligned angle slider) */}
                    <div
                      className={`rounded-[10px] border transition-colors ${
                        snap.settings.protractorOn
                          ? 'bg-[#EFECE6]/14 border-[#EFECE6]/45 text-[#EFECE6]'
                          : 'bg-[#141417]/80 border-[#EFECE6]/10 text-[#D8C7A8]'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid="darkroom-toggle-protractor"
                        onClick={() =>
                          props.onDarkroomSettingsChange({
                            protractorOn: !snap.settings.protractorOn,
                          })
                        }
                        title="Shadow Angle Protractor — Overlays an optical goniometer hairline (0°–180°) to measure solar shadow angle and verify time of day"
                        className="w-full text-left p-2.5 flex items-start justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Compass className="w-4 h-4 shrink-0 mt-0.5 text-[#EFECE6]" />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[#EFECE6]">
                              Shadow Angle Protractor
                            </div>
                            <div className="text-[11px] text-[#9FB3A8] leading-snug mt-0.5">
                              Measures light angle to verify time of day (11:42 AM = 67°)
                            </div>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded shrink-0 ${
                            snap.settings.protractorOn
                              ? 'bg-[#EFECE6] text-[#09090B] font-semibold'
                              : 'bg-[#09090B] text-[#9FB3A8] border border-[#EFECE6]/12'
                          }`}
                        >
                          {snap.settings.protractorOn
                            ? `${Math.round(snap.settings.protractorAngleDeg)}°`
                            : 'OFF'}
                        </span>
                      </button>

                      {snap.settings.protractorOn ? (
                        <label
                          className="px-2.5 pb-2.5 pt-1 border-t border-[#EFECE6]/10 flex flex-col gap-1"
                          title="Rotate optical hairline between 0° and 180° to match the cast shadow on the print"
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span className="text-[#9FB3A8]">
                              Hairline Azimuth
                            </span>
                            <span className="text-[#EFECE6] tabular-nums">
                              {Math.round(snap.settings.protractorAngleDeg)}°{' '}
                              {Math.abs(snap.settings.protractorAngleDeg - 67) <= 4
                                ? '· 67° Locked'
                                : '(Target 67°)'}
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label="Shadow Protractor Angle"
                            min={0}
                            max={180}
                            step={1}
                            value={snap.settings.protractorAngleDeg}
                            onChange={(e) =>
                              props.onDarkroomSettingsChange({
                                protractorAngleDeg: Number(e.target.value),
                              })
                            }
                            className="w-full accent-[#EFECE6]"
                          />
                        </label>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 5. REEL-TO-REEL AUDIO SCRUBBER & SPECTROGRAM
  // =========================================================================
  if (activeInstrument === 'audio_deck') {
    const allowed = canAccessAudioDeck(roleBadge, lobbyPlayerCount);
    const snap = props.audioSnapshot;

    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#09090B]/84">
        <div className="w-full max-w-4xl rounded-[18px] bg-[#141417] border border-[#9FB3A8]/40 text-[#EFECE6] shadow-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#EFECE6]/12 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <AudioWaveform className="w-4 h-4 text-[#9FB3A8]" />
              <div>
                <h2 className="text-sm font-semibold tracking-[-0.02em]">
                  Reel-to-Reel Audio Scrubber & Spectrogram
                </h2>
                <div className="text-[11px] font-mono text-[#9FB3A8]">
                  Tape #04 · Subba Rao Line 2 Call vs Bureau 13 Live Window Mic
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3 rounded-[9px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/16 text-xs inline-flex items-center gap-1.5"
            >
              <X className="w-4 h-4" />
              <span>Close [Esc]</span>
            </button>
          </div>

          {!allowed ? (
            <div className="p-8 text-center">
              <Lock className="w-8 h-8 text-[#D4A359] mx-auto mb-3" />
              <div className="text-sm font-semibold">
                Restricted to Audio Analyst (4+ Player Squad)
              </div>
              <p className="text-xs text-[#D8C7A8] mt-1.5 max-w-md mx-auto">
                In 4–6 player lobbies, your squad&apos;s Audio Analyst operates the Biquad filter deck and acoustic delay sync.
              </p>
            </div>
          ) : (
            <div className="p-5 flex flex-col gap-4">
              {/* Spectrogram Canvas */}
              <div className="rounded-[12px] overflow-hidden border border-[#EFECE6]/14 bg-[#09090B]">
                <canvas
                  ref={audioCanvasRef}
                  width={760}
                  height={190}
                  className="w-full h-auto block"
                />
              </div>

              {/* Transport + Tape Scrub Wheel */}
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-[12px] bg-[#09090B]/70 border border-[#EFECE6]/12">
                <button
                  type="button"
                  onClick={props.onAudioTogglePlay}
                  className="min-h-[40px] px-4 rounded-[10px] bg-[#D4A359] text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {snap.playing ? (
                    <Square className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>{snap.playing ? 'Stop Tape' : 'Play Tape'}</span>
                </button>

                <div className="flex-1 flex items-center gap-3 min-w-[200px]">
                  <span className="text-[11px] font-mono text-[#D8C7A8] tabular-nums">
                    {snap.positionSec.toFixed(2)}s
                  </span>
                  <input
                    type="range"
                    aria-label="Tape Scrub Wheel"
                    min={0}
                    max={snap.durationSec}
                    step={0.05}
                    value={snap.positionSec}
                    onChange={(e) => props.onAudioScrub(Number(e.target.value))}
                    className="flex-1 accent-[#D4A359]"
                  />
                  <span className="text-[11px] font-mono text-[#9FB3A8] tabular-nums">
                    {snap.durationSec.toFixed(1)}s
                  </span>
                </div>
              </div>

              {/* BiquadFilter Knobs + Railway Crossing Bell Sync */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-[12px] bg-[#09090B]/70 border border-[#EFECE6]/12 flex flex-col gap-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#D4A359]">
                    Live Web Audio BiquadFilterNode
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['lowpass', 'highpass', 'bandpass'] as const).map(
                      (mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => props.onAudioFilterChange({ mode })}
                          className={`min-h-[34px] rounded-[8px] border text-[11px] font-mono uppercase ${
                            snap.filterMode === mode
                              ? 'bg-[#9FB3A8]/25 border-[#9FB3A8] text-[#EFECE6]'
                              : 'bg-[#141417] border-[#EFECE6]/12 text-[#D8C7A8]'
                          }`}
                        >
                          {mode}
                        </button>
                      )
                    )}
                  </div>
                  <label className="flex flex-col gap-1 text-xs font-mono">
                    <span className="flex justify-between text-[#D8C7A8]">
                      <span>FREQUENCY CUTOFF</span>
                      <span className="tabular-nums">{snap.cutoffHz} Hz</span>
                    </span>
                    <input
                      type="range"
                      min={120}
                      max={4200}
                      step={25}
                      value={snap.cutoffHz}
                      onChange={(e) =>
                        props.onAudioFilterChange({
                          cutoffHz: Number(e.target.value),
                        })
                      }
                      className="accent-[#9FB3A8]"
                    />
                  </label>
                  <div className="text-xs font-mono p-2.5 rounded-[8px] bg-[#141417] border border-[#EFECE6]/10 text-[#D8C7A8]">
                    {snap.whisperedClueText ? (
                      <span className="text-[#D4A359]">
                        ISOLATED WHISPER: {snap.whisperedClueText}
                      </span>
                    ) : (
                      <span>
                        Monsoon rain masking voice band — apply High-Pass or Band-Pass (&ge; 1.2 kHz).
                      </span>
                    )}
                  </div>
                </div>

                {/* Acoustic Delay Sync (0.18s Crossing Bell Proof) */}
                <div className="p-3.5 rounded-[12px] bg-[#09090B]/70 border border-[#EFECE6]/12 flex flex-col gap-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#D4A359]">
                    Secunderabad Crossing Bell Sync
                  </div>
                  <div className="text-xs font-mono text-[#9FB3A8] flex justify-between tabular-nums">
                    <span>WINDOW MIC BELL PEAK:</span>
                    <span>{snap.windowMicBellSec.toFixed(2)}s</span>
                  </div>
                  <label className="flex flex-col gap-1 text-xs font-mono">
                    <span className="flex justify-between text-[#D8C7A8]">
                      <span>RECORDING BELL MARKER</span>
                      <span className="tabular-nums text-[#D4A359]">
                        {snap.recordingBellMarkerSec.toFixed(2)}s
                      </span>
                    </span>
                    <input
                      type="range"
                      min={6.5}
                      max={8.2}
                      step={0.02}
                      value={snap.recordingBellMarkerSec}
                      onChange={(e) =>
                        props.onAudioSyncBellMarker(Number(e.target.value))
                      }
                      className="accent-[#D4A359]"
                    />
                  </label>
                  <div
                    className={`p-2.5 rounded-[8px] border text-xs font-mono tabular-nums ${
                      snap.acousticDelayVerified
                        ? 'bg-[#9FB3A8]/16 border-[#9FB3A8] text-[#EFECE6]'
                        : 'bg-[#141417] border-[#EFECE6]/12 text-[#D8C7A8]'
                    }`}
                  >
                    <div>
                      MEASURED DELTA: {snap.measuredDelaySec >= 0 ? '+' : ''}
                      {snap.measuredDelaySec.toFixed(2)}s
                    </div>
                    <div className="text-[11px] mt-1">
                      {snap.acousticDelayVerified
                        ? 'PROVEN (0.18s DELAY): CALLER IS INSIDE THE BUREAU 13 BUILDING!'
                        : 'Align amber bell peak on phone tape to compute propagation delay.'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 6a. BAKELITE ROTARY DESK PHONE (RED LINE 2 + ₹500 ADVANCES)
  // =========================================================================
  if (activeInstrument === 'rotary_phone') {
    const snap = props.phoneSnapshot;

    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#09090B]/84">
        <div className="w-full max-w-3xl rounded-[18px] bg-[#141417] border border-[#EFECE6]/16 text-[#EFECE6] shadow-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#EFECE6]/12 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Phone className="w-4 h-4 text-[#D4A359]" />
              <div>
                <h2 className="text-sm font-semibold tracking-[-0.02em]">
                  Bureau 13 Bakelite Desk Telephone
                </h2>
                <div className="text-[11px] font-mono text-[#D8C7A8] tabular-nums">
                  Sticky Note: Ext 102 — &quot;Subba Rao&quot; · Ledger Advanced: ₹
                  {snap.totalRupeesAdvanced}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3 rounded-[9px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/16 text-xs inline-flex items-center gap-1.5"
            >
              <X className="w-4 h-4" />
              <span>Close [Esc]</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-5">
            {/* Rotary Controls & Line 2 Hardware */}
            <div className="md:col-span-5 flex flex-col gap-3">
              <div
                className={`px-3.5 py-2.5 rounded-[10px] border text-xs font-mono flex items-center justify-between ${
                  snap.line2Illuminated
                    ? 'bg-[#9B1C1C]/25 border-[#9B1C1C] text-[#EFECE6]'
                    : 'bg-[#09090B]/70 border-[#EFECE6]/12 text-[#9FB3A8]'
                }`}
              >
                <span>RED LINE 2 BULB</span>
                <span className="font-bold">
                  {snap.line2Illuminated ? 'ILLUMINATED' : 'IDLE'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => props.onPhoneDialDigit(d)}
                    className="min-h-[44px] rounded-[10px] bg-[#09090B] hover:bg-[#1E1E24] border border-[#EFECE6]/14 font-mono text-sm font-semibold text-[#EFECE6]"
                  >
                    {d}
                  </button>
                ))}
              </div>

              {snap.incomingCallActive ? (
                <button
                  type="button"
                  onClick={props.onPhoneAnswerLine2}
                  className="min-h-[44px] rounded-[10px] bg-[#9B1C1C] hover:bg-[#B22222] text-[#EFECE6] text-xs font-semibold"
                >
                  Answer Incoming Red Line 2
                </button>
              ) : null}

              <button
                type="button"
                disabled={snap.expenseAdvancesClaimed >= snap.maxAdvances}
                onClick={props.onPhoneRequestAdvance}
                className="min-h-[44px] px-3 rounded-[10px] bg-[#D4A359] disabled:opacity-45 text-[#09090B] text-xs font-semibold"
              >
                {snap.expenseAdvancesClaimed >= snap.maxAdvances
                  ? 'All ₹1,500 Advances Claimed'
                  : `Call Subba Rao · Request ₹500 Advance (${snap.expenseAdvancesClaimed}/${snap.maxAdvances})`}
              </button>

              <button
                type="button"
                onClick={props.onPhoneHangUp}
                className="min-h-[44px] rounded-[10px] bg-[#09090B]/80 border border-[#EFECE6]/14 text-xs text-[#D8C7A8]"
              >
                Cradle Handset
              </button>
            </div>

            {/* Transcript & Windowsill Radio Murder Bulletin */}
            <div className="md:col-span-7 flex flex-col gap-3">
              {snap.activeRadioBulletin ? (
                <div className="p-3.5 rounded-[12px] bg-[#1F160E] border border-[#D4A359]/60">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#D4A359]">
                    <Radio className="w-3.5 h-3.5" />
                    <span>{snap.activeRadioBulletin.frequencyLabel}</span>
                  </div>
                  <div className="text-xs font-semibold text-[#EFECE6] mt-1">
                    {snap.activeRadioBulletin.headline}
                  </div>
                  <p className="text-xs text-[#D8C7A8] mt-1 leading-relaxed">
                    {snap.activeRadioBulletin.body}
                  </p>
                </div>
              ) : null}

              <div className="flex-1 max-h-64 overflow-y-auto flex flex-col gap-2 pr-1">
                {snap.transcripts.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-[10px] bg-[#09090B]/75 border border-[#EFECE6]/10"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#9FB3A8]">
                      <span>
                        {t.speaker} · {t.line}
                      </span>
                      <span className="tabular-nums">{t.timestampLabel}</span>
                    </div>
                    <p className="text-xs text-[#EFECE6] mt-1 leading-relaxed">
                      {t.message}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 6b. 2004 ARCHIVIST CRT TERMINAL (SECUNDERABAD RAILWAY & MORTUARY REGISTRY)
  // =========================================================================
  if (activeInstrument === 'archive_crt') {
    const crtState = props.archiveTerminal.getState();

    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#09090B]/84">
        <div className="w-full max-w-4xl rounded-[18px] bg-[#0B0F0D] border-2 border-[#9FB3A8]/45 text-[#9FB3A8] shadow-2xl overflow-hidden font-mono">
          <div className="px-5 py-3.5 border-b border-[#9FB3A8]/25 flex items-center justify-between bg-[#101714]">
            <div className="flex items-center gap-2.5">
              <Terminal className="w-4 h-4 text-[#9FB3A8]" />
              <div>
                <h2 className="text-sm font-semibold text-[#EFECE6]">
                  SCR ARCHIVIST CRT · 2004 SECUNDERABAD REGISTRY
                </h2>
                <div className="text-[10px] text-[#9FB3A8]/80">
                  RAILWAY EMPLOYEE IDS · 1997 YARD 4 MANIFESTS · JUBILEE MORTUARY INTAKE
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3 rounded-[9px] bg-[#9FB3A8]/15 hover:bg-[#9FB3A8]/25 text-xs text-[#EFECE6] inline-flex items-center gap-1.5"
            >
              <X className="w-4 h-4" />
              <span>Exit [Esc]</span>
            </button>
          </div>

          <div className="p-4 flex flex-col gap-3">
            {/* Keyboard Search & Category Filters */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[#9FB3A8]/70 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={crtState.query}
                  onKeyDown={(e) => e.stopPropagation()}
                  onChange={(e) => props.onArchiveQueryChange(e.target.value)}
                  placeholder='Search e.g. "Keshav", "Size 10", "Locker 7", "Roll #09"...'
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-[9px] bg-[#09090B] border border-[#9FB3A8]/40 text-xs text-[#EFECE6] placeholder:text-[#9FB3A8]/50 focus:outline-none focus:border-[#D4A359]"
                />
              </div>
              {(
                [
                  ['all', 'ALL'],
                  ['employee_id', 'EMPLOYEES'],
                  ['yard4_manifest', 'YARD 4'],
                  ['mortuary_intake', 'MORTUARY'],
                  ['tenancy_log', 'ROOM 13'],
                ] as const
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => props.onArchiveCategoryChange(cat)}
                  className={`min-h-[38px] px-3 rounded-[8px] border text-[11px] ${
                    crtState.category === cat
                      ? 'bg-[#9FB3A8]/25 border-[#9FB3A8] text-[#EFECE6]'
                      : 'bg-[#09090B] border-[#9FB3A8]/20 text-[#9FB3A8]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              {/* Record Index */}
              <div className="md:col-span-5 flex flex-col gap-1.5 max-h-72 overflow-y-auto pr-1">
                {crtState.results.length === 0 ? (
                  <div className="p-4 text-xs text-[#9FB3A8]/70 border border-[#9FB3A8]/20 rounded-[10px]">
                    NO MATCHING REGISTRY ENTRIES.
                  </div>
                ) : (
                  crtState.results.map((rec) => (
                    <button
                      key={rec.code}
                      type="button"
                      onClick={() => props.onArchiveSelectRecord(rec.code)}
                      className={`text-left p-2.5 rounded-[9px] border transition-colors ${
                        crtState.selectedRecord?.code === rec.code
                          ? 'bg-[#9FB3A8]/20 border-[#D4A359] text-[#EFECE6]'
                          : 'bg-[#09090B]/70 border-[#9FB3A8]/18 text-[#9FB3A8]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-[#D4A359]">{rec.code}</span>
                        <span>{rec.dateLabel}</span>
                      </div>
                      <div className="text-xs font-semibold mt-0.5">
                        {rec.title}
                      </div>
                    </button>
                  ))
                )}
              </div>

              {/* Selected Record Dossier */}
              <div className="md:col-span-7 p-4 rounded-[12px] bg-[#09090B]/85 border border-[#9FB3A8]/30 flex flex-col justify-between gap-3">
                {crtState.selectedRecord ? (
                  <>
                    <div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#D4A359]">
                          FILE {crtState.selectedRecord.code}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#9B1C1C]/30 border border-[#9B1C1C] text-[#EFECE6] text-[10px]">
                          {crtState.selectedRecord.statusTag}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-[#EFECE6] mt-1.5">
                        {crtState.selectedRecord.title}
                      </h3>
                      <p className="text-xs text-[#D8C7A8] mt-2 leading-relaxed font-sans">
                        {crtState.selectedRecord.summary}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                        {crtState.selectedRecord.forensicFields.map((f) => (
                          <div
                            key={f.label}
                            className="p-2 rounded-[8px] bg-[#101714] border border-[#9FB3A8]/20"
                          >
                            <div className="text-[10px] text-[#9FB3A8]/75 uppercase">
                              {f.label}
                            </div>
                            <div className="text-xs text-[#EFECE6] mt-0.5">
                              {f.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        props.onArchivePinRecord(crtState.selectedRecord!)
                      }
                      className="min-h-[44px] px-4 rounded-[10px] bg-[#D4A359] text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 font-sans"
                    >
                      <Pin className="w-4 h-4" />
                      <span>Print & Pin Registry Record to Corkboard</span>
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
