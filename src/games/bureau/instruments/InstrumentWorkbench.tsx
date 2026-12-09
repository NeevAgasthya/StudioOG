import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Camera,
  Check,
  FlipHorizontal2,
  FlaskConical,
  Link2,
  Lock,
  Phone,
  Pin,
  Play,
  Radio,
  Search,
  Share2,
  Sliders,
  Square,
  Terminal,
  Trash2,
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
  type CorkboardSnapshot,
  FINAL_RECONSTRUCTION_SLOTS,
  type FinalReconstructionEvaluation,
  type FinalReconstructionSlotId,
} from './CorkboardSystem.ts';
import {
  type BureauDarkroomInstrument,
  canAccessDarkroom,
  type DarkroomNegativeId,
  type DarkroomStateSnapshot,
} from './DarkroomInstrument.ts';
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
  readonly onCorkboardMovePin: (pinId: string, u: number, v: number) => void;
  readonly onCorkboardSelectPinForString: (pinId: string) => void;
  readonly onCorkboardUnlink: (linkId: string) => void;
  readonly onCorkboardEvaluateReconstruction: (
    answers: Partial<Record<FinalReconstructionSlotId, string>>
  ) => FinalReconstructionEvaluation;

  // 4. 3D Darkroom Bath & Enlarger
  readonly darkroomInstrument: BureauDarkroomInstrument;
  readonly darkroomSnapshot: DarkroomStateSnapshot;
  readonly onDarkroomSelectNegative: (id: DarkroomNegativeId) => void;
  readonly onDarkroomDip: () => void;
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

  // Drag state for Corkboard Pin Cards
  const boardContainerRef = useRef<HTMLDivElement | null>(null);
  const [draggingPinId, setDraggingPinId] = useState<string | null>(null);
  const [showReconstructionPanel, setShowReconstructionPanel] = useState(false);
  const [reconstructionAnswers, setReconstructionAnswers] = useState<
    Partial<Record<FinalReconstructionSlotId, string>>
  >({});
  const [reconstructionVerdict, setReconstructionVerdict] =
    useState<FinalReconstructionEvaluation | null>(null);

  // Live Canvas refs for Darkroom Enlarger & Audio Spectrogram
  const darkroomCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (activeInstrument !== 'darkroom') return;
    const canvas = darkroomCanvasRef.current;
    if (canvas) {
      props.darkroomInstrument.renderEnlargerPreviewToCanvas(canvas);
    }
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
        <div className="px-4 py-2 rounded-[12px] bg-[#141417]/92 backdrop-blur-xl border border-[#D4A359]/45 text-xs font-mono text-[#EFECE6] shadow-xl">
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
          <div className="max-w-md px-4 py-3 rounded-[14px] bg-[#141417]/88 backdrop-blur-xl border border-[#EFECE6]/14 text-[#EFECE6]">
            <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#D4A359]">
              3D Forensic Inspection · Drag 360° / Scroll Zoom
            </div>
            <h2 className="text-sm font-semibold tracking-[-0.02em] mt-0.5">
              {item.title}
            </h2>
            <p className="text-xs text-[#D8C7A8] mt-1 leading-relaxed">
              {props.inspectorSnapshot.viewingUndersideOrBack
                ? item.backNote
                : item.frontCaption}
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
            className="min-w-[44px] min-h-[44px] px-3 rounded-[12px] bg-[#141417]/90 backdrop-blur-xl border border-[#EFECE6]/16 text-[#EFECE6] hover:bg-[#1E1E24] inline-flex items-center gap-1.5 text-xs font-medium"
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
            className="min-h-[44px] px-3.5 rounded-[12px] bg-[#141417]/90 backdrop-blur-xl border border-[#EFECE6]/16 text-[#EFECE6] hover:border-[#D4A359]/60 text-xs font-medium inline-flex items-center gap-1.5"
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
            className="min-w-[44px] min-h-[44px] rounded-[12px] bg-[#141417]/90 backdrop-blur-xl border border-[#EFECE6]/16 text-[#EFECE6] inline-flex items-center justify-center"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => props.onInspectorZoom(0.18)}
            aria-label="Zoom In"
            className="min-w-[44px] min-h-[44px] rounded-[12px] bg-[#141417]/90 backdrop-blur-xl border border-[#EFECE6]/16 text-[#EFECE6] inline-flex items-center justify-center"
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
            className="min-h-[44px] px-3.5 rounded-[12px] bg-[#141417]/90 backdrop-blur-xl border border-[#9FB3A8]/50 text-[#9FB3A8] hover:text-[#EFECE6] text-xs font-medium inline-flex items-center gap-1.5"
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
    } = props.cameraState;
    const splitOffsetPx = Math.round((1 - focusAlignment01) * 10);

    return (
      <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between">
        {/* Crisp shutter flash */}
        {props.shutterFlash ? (
          <div className="absolute inset-0 bg-[#EFECE6]/70 transition-opacity duration-150" />
        ) : null}

        {/* Matte 35mm Optical Framing Borders */}
        <div className="absolute inset-6 sm:inset-10 border border-[#EFECE6]/25 rounded-[8px]">
          <div className="absolute -top-px -left-px w-6 h-6 border-t-2 border-l-2 border-[#D4A359]" />
          <div className="absolute -top-px -right-px w-6 h-6 border-t-2 border-r-2 border-[#D4A359]" />
          <div className="absolute -bottom-px -left-px w-6 h-6 border-b-2 border-l-2 border-[#D4A359]" />
          <div className="absolute -bottom-px -right-px w-6 h-6 border-b-2 border-r-2 border-[#D4A359]" />
        </div>

        {/* Center Split-Prism Focus Ring */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div
            className={`relative w-28 h-28 rounded-full border-2 flex items-center justify-center transition-colors ${
              aimedAtTeaStall
                ? 'border-[#D4A359] shadow-[0_0_24px_rgba(212,163,89,0.28)]'
                : 'border-[#EFECE6]/45'
            }`}
          >
            <div className="w-14 h-14 rounded-full border border-[#EFECE6]/40 overflow-hidden relative">
              <div
                style={{ transform: `translateX(${-splitOffsetPx}px)` }}
                className="absolute inset-x-0 top-0 h-1/2 border-b border-[#D4A359]/80"
              />
              <div
                style={{ transform: `translateX(${splitOffsetPx}px)` }}
                className="absolute inset-x-0 bottom-0 h-1/2 border-t border-[#EFECE6]/60"
              />
            </div>
            {aimedAtTeaStall ? (
              <div className="absolute -bottom-8 whitespace-nowrap px-2.5 py-0.5 rounded bg-[#141417]/90 border border-[#D4A359]/60 text-[10px] font-mono text-[#D4A359] tracking-wider">
                LOCK: DECCAN TEA STALL WATCHER
              </div>
            ) : null}
          </div>
        </div>

        {/* Top SLR Readout Bar */}
        <div className="relative z-10 pointer-events-auto mx-8 mt-16 flex items-center justify-between">
          <div className="px-3.5 py-2 rounded-[10px] bg-[#09090B]/85 border border-[#EFECE6]/15 font-mono text-[11px] tabular-nums text-[#D4A359] flex items-center gap-3">
            <span>NIKKOR 35-140mm</span>
            <span>{shutterSpeedLabel}</span>
            <span>{apertureLabel}</span>
            <span>{isoLabel}</span>
            <span>FRAME #{String(frameNumber).padStart(2, '0')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3 rounded-[10px] bg-[#141417]/90 border border-[#EFECE6]/16 text-xs text-[#EFECE6] inline-flex items-center gap-1.5"
          >
            <X className="w-3.5 h-3.5" />
            <span>Stow Camera [2 / Esc]</span>
          </button>
        </div>

        {/* Bottom Zoom & Shutter Controls */}
        <div className="relative z-10 pointer-events-auto mx-8 mb-20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 px-4 py-2 rounded-[12px] bg-[#09090B]/88 border border-[#EFECE6]/16 text-xs font-mono text-[#EFECE6]">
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
  // 3. INTERACTIVE 3D CORKBOARD & RED-STRING LINKER (+ ACT III 5-PIN PANEL)
  // =========================================================================
  if (activeInstrument === 'corkboard') {
    const { pins, links, selectedPinId, act3PanelUnlocked } =
      props.corkboardSnapshot;

    const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!draggingPinId || !boardContainerRef.current) return;
      const rect = boardContainerRef.current.getBoundingClientRect();
      const u = (e.clientX - rect.left) / rect.width;
      const v = (e.clientY - rect.top) / rect.height;
      props.onCorkboardMovePin(draggingPinId, u, v);
    };

    return (
      <div className="absolute inset-0 z-20 flex flex-col justify-between p-4 sm:p-6 bg-[#09090B]/48 backdrop-blur-[2px]">
        {/* Header */}
        <div className="mt-12 flex flex-wrap items-center justify-between gap-2">
          <div className="px-4 py-2.5 rounded-[14px] bg-[#141417]/92 border border-[#EFECE6]/16 text-[#EFECE6]">
            <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#D4A359]">
              South Wall Forensic Corkboard · Red-String Linker
            </div>
            <div className="text-xs text-[#D8C7A8] mt-0.5">
              Drag cards to arrange · Click two brass pins to stretch oxblood red string ({links.length} linked)
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowReconstructionPanel((prev) => !prev)}
              className={`min-h-[44px] px-3.5 rounded-[12px] border text-xs font-semibold inline-flex items-center gap-1.5 ${
                showReconstructionPanel
                  ? 'bg-[#9B1C1C] border-[#9B1C1C] text-[#EFECE6]'
                  : 'bg-[#141417]/92 border-[#D4A359]/55 text-[#D4A359]'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
              <span>
                Final 5-Pin Reconstruction
                {act3PanelUnlocked ? '' : ' (Act III Preview)'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3 rounded-[12px] bg-[#141417]/92 border border-[#EFECE6]/16 text-xs text-[#EFECE6] inline-flex items-center gap-1.5"
            >
              <X className="w-4 h-4" />
              <span>Close [Esc]</span>
            </button>
          </div>
        </div>

        {/* Interactive Board Surface or Final 5-Pin Reconstruction Panel */}
        {!showReconstructionPanel ? (
          <div
            ref={boardContainerRef}
            onPointerMove={handleBoardPointerMove}
            onPointerUp={() => setDraggingPinId(null)}
            className="relative flex-1 my-4 rounded-[16px] border border-[#D4A359]/30 bg-[#141417]/40 overflow-hidden"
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
                  <line
                    key={link.id}
                    x1={`${from.u * 100}%`}
                    y1={`${from.v * 100}%`}
                    x2={`${to.u * 100}%`}
                    y2={`${to.v * 100}%`}
                    stroke="#9B1C1C"
                    strokeWidth="2.5"
                  />
                );
              })}
            </svg>

            {/* Draggable Evidence Pin Cards */}
            {pins.map((pin) => {
              const isSelected = selectedPinId === pin.id;
              return (
                <div
                  key={pin.id}
                  style={{
                    left: `${pin.u * 100}%`,
                    top: `${pin.v * 100}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest('button')) return;
                    setDraggingPinId(pin.id);
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  className={`absolute w-44 rounded-[10px] p-2.5 border shadow-xl cursor-move select-none ${
                    pin.category === 'photo' || pin.category === 'darkroom'
                      ? 'bg-[#EFECE6] text-[#141417]'
                      : 'bg-[#D8C7A8] text-[#141417]'
                  } ${
                    isSelected
                      ? 'border-[#9B1C1C] ring-2 ring-[#9B1C1C]'
                      : 'border-[#3A3D40]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-[9px] font-mono uppercase tracking-wider text-[#9B1C1C] font-bold">
                      {pin.category}
                    </span>
                    <button
                      type="button"
                      onClick={() => props.onCorkboardSelectPinForString(pin.id)}
                      aria-label={`Link brass pin on ${pin.title}`}
                      className={`min-w-[26px] min-h-[26px] rounded-full flex items-center justify-center border transition-colors ${
                        isSelected
                          ? 'bg-[#9B1C1C] border-[#9B1C1C] text-[#EFECE6]'
                          : 'bg-[#D4A359] border-[#141417]/30 text-[#141417]'
                      }`}
                    >
                      <Link2 className="w-3 h-3" />
                    </button>
                  </div>
                  {pin.dataUrl ? (
                    <img
                      src={pin.dataUrl}
                      alt={pin.title}
                      className="w-full h-16 object-cover rounded-[4px] mb-1.5 border border-[#141417]/25"
                    />
                  ) : null}
                  <div className="text-xs font-semibold leading-tight">
                    {pin.title}
                  </div>
                  <div className="text-[10px] font-mono text-[#3A3D40] mt-0.5 leading-snug">
                    {pin.subtitle}
                  </div>
                </div>
              );
            })}

            {/* Active Red Strings quick-unlink strip */}
            {links.length > 0 ? (
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap gap-1.5">
                {links.map((link) => (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => props.onCorkboardUnlink(link.id)}
                    className="px-2.5 py-1 rounded-[8px] bg-[#141417]/90 border border-[#9B1C1C]/65 text-[10px] font-mono text-[#EFECE6] inline-flex items-center gap-1.5 hover:bg-[#9B1C1C]/30"
                  >
                    <span>{link.tag}</span>
                    <Trash2 className="w-3 h-3 text-[#D4A359]" />
                  </button>
                ))}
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
  // 4. 3D DARKROOM BATH & OPTICAL ENLARGER
  // =========================================================================
  if (activeInstrument === 'darkroom') {
    const allowed = canAccessDarkroom(roleBadge, lobbyPlayerCount);
    const snap = props.darkroomSnapshot;
    const activeNeg =
      snap.negatives.find((n) => n.id === snap.activeNegativeId) ??
      snap.negatives[0]!;

    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#09090B]/78 backdrop-blur-md">
        <div className="w-full max-w-4xl rounded-[18px] bg-[#141417] border border-[#9B1C1C]/65 text-[#EFECE6] shadow-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#EFECE6]/12 flex items-center justify-between bg-[#1B0D0F]">
            <div className="flex items-center gap-2.5">
              <FlaskConical className="w-4 h-4 text-[#D4A359]" />
              <div>
                <h2 className="text-sm font-semibold tracking-[-0.02em]">
                  Crimson Darkroom Bath & 35mm Optical Enlarger
                </h2>
                <div className="text-[11px] font-mono text-[#D8C7A8]">
                  Safelight 650nm · Silver-Gelatin Chemical Processing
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
                Restricted to Darkroom Tech (4+ Player Squad)
              </div>
              <p className="text-xs text-[#D8C7A8] mt-1.5 max-w-md mx-auto">
                Your squad&apos;s designated Darkroom Technician handles optical enlarger development in full 4–6 detective lobbies.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-5">
              {/* Optical Enlarger Real-Time Canvas Viewport */}
              <div className="lg:col-span-7 flex flex-col gap-3">
                <div className="relative rounded-[12px] overflow-hidden border border-[#9B1C1C]/60 bg-[#09090B]">
                  <canvas
                    ref={darkroomCanvasRef}
                    width={520}
                    height={330}
                    className="w-full h-auto block"
                  />
                  <div className="px-3 py-2 bg-[#09090B]/90 border-t border-[#EFECE6]/10 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-[#D8C7A8]">
                      DEV PROGRESS: {Math.round(activeNeg.developed01 * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={props.onDarkroomDip}
                      className="min-h-[44px] px-3.5 rounded-[8px] bg-[#9B1C1C] hover:bg-[#B22222] text-[#EFECE6] font-semibold"
                    >
                      {activeNeg.developed01 >= 0.99
                        ? 'Re-Dip in Developer Tray'
                        : 'Dip Negative in Crimson Tray'}
                    </button>
                  </div>
                </div>

                {snap.activeFindingSummary ? (
                  <div className="px-3.5 py-2.5 rounded-[10px] bg-[#9FB3A8]/15 border border-[#9FB3A8] text-xs font-mono text-[#EFECE6]">
                    {snap.activeFindingSummary}
                  </div>
                ) : null}
              </div>

              {/* Negative Reel Selector & Real-Time Shader Controls */}
              <div className="lg:col-span-5 flex flex-col gap-3">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#9FB3A8] mb-1.5">
                    35mm Film Strips
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {snap.negatives.map((neg) => (
                      <button
                        key={neg.id}
                        type="button"
                        disabled={!neg.recovered}
                        onClick={() => props.onDarkroomSelectNegative(neg.id)}
                        className={`text-left px-3 py-2 rounded-[10px] border text-xs transition-colors ${
                          !neg.recovered
                            ? 'bg-[#09090B]/50 border-[#EFECE6]/8 text-[#EFECE6]/35 cursor-not-allowed'
                            : snap.activeNegativeId === neg.id
                              ? 'bg-[#9B1C1C]/25 border-[#D4A359] text-[#EFECE6]'
                              : 'bg-[#09090B]/70 border-[#EFECE6]/12 text-[#D8C7A8]'
                        }`}
                      >
                        <div className="font-semibold">
                          {neg.recovered
                            ? neg.label
                            : 'Roll #09 — Locked (Inspect Cardboard Box Underside)'}
                        </div>
                        <div className="text-[10px] font-mono text-[#9FB3A8]">
                          {neg.subtitle}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3.5 rounded-[12px] bg-[#09090B]/70 border border-[#EFECE6]/12 flex flex-col gap-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#D4A359] flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Optical Enlarger Shader Controls</span>
                  </div>

                  <label className="flex flex-col gap-1 text-xs font-mono">
                    <span className="flex justify-between text-[#D8C7A8]">
                      <span>EXPOSURE</span>
                      <span className="tabular-nums">
                        {snap.settings.exposure >= 0 ? '+' : ''}
                        {snap.settings.exposure.toFixed(2)} EV
                      </span>
                    </span>
                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.05}
                      value={snap.settings.exposure}
                      onChange={(e) =>
                        props.onDarkroomSettingsChange({
                          exposure: Number(e.target.value),
                        })
                      }
                      className="accent-[#D4A359]"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs font-mono">
                    <span className="flex justify-between text-[#D8C7A8]">
                      <span>CONTRAST</span>
                      <span className="tabular-nums">
                        {snap.settings.contrast.toFixed(2)}x
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0.5}
                      max={2.4}
                      step={0.05}
                      value={snap.settings.contrast}
                      onChange={(e) =>
                        props.onDarkroomSettingsChange({
                          contrast: Number(e.target.value),
                        })
                      }
                      className="accent-[#D4A359]"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs font-mono">
                    <span className="flex justify-between text-[#D8C7A8]">
                      <span>SHADOW PROTRACTOR</span>
                      <span className="tabular-nums text-[#D4A359]">
                        {Math.round(snap.settings.protractorAngleDeg)}°
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={180}
                      step={1}
                      value={snap.settings.protractorAngleDeg}
                      onChange={(e) =>
                        props.onDarkroomSettingsChange({
                          protractorAngleDeg: Number(e.target.value),
                        })
                      }
                      className="accent-[#D4A359]"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        props.onDarkroomSettingsChange({
                          uvLampOn: !snap.settings.uvLampOn,
                        })
                      }
                      className={`min-h-[44px] rounded-[9px] border text-xs font-semibold ${
                        snap.settings.uvLampOn
                          ? 'bg-[#3C5696]/40 border-[#9FB3A8] text-[#EFECE6]'
                          : 'bg-[#141417] border-[#EFECE6]/16 text-[#D8C7A8]'
                      }`}
                    >
                      UV Lamp: {snap.settings.uvLampOn ? 'ON' : 'OFF'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        props.onDarkroomSettingsChange({
                          negativeInvert: !snap.settings.negativeInvert,
                        })
                      }
                      className={`min-h-[44px] rounded-[9px] border text-xs font-semibold ${
                        snap.settings.negativeInvert
                          ? 'bg-[#D4A359] border-[#D4A359] text-[#09090B]'
                          : 'bg-[#141417] border-[#EFECE6]/16 text-[#D8C7A8]'
                      }`}
                    >
                      Negative Invert
                    </button>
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
  // 5. REEL-TO-REEL AUDIO SCRUBBER & SPECTROGRAM
  // =========================================================================
  if (activeInstrument === 'audio_deck') {
    const allowed = canAccessAudioDeck(roleBadge, lobbyPlayerCount);
    const snap = props.audioSnapshot;

    return (
      <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#09090B]/78 backdrop-blur-md">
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
      <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#09090B]/75 backdrop-blur-md">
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
      <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#09090B]/80 backdrop-blur-md">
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
