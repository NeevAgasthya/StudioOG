import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Download,
  Eraser,
  FlipHorizontal2,
  Highlighter,
  PaintBucket,
  PenTool,
  Play,
  Redo2,
  RotateCcw,
  Send,
  Shapes,
  Sparkles,
  Trash2,
  Trophy,
  Undo2,
} from 'lucide-react';
import type {
  ChatEntry,
  PublicPlayer,
  SketchOp,
  SketchPoint,
  SketchRoundStateMessage,
} from '../../shared/protocol.ts';
import type { StudioWsClient } from '../../services/wsClient.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { Button } from '../../ui/primitives.tsx';
import {
  CANVAS_BASE_HEIGHT,
  CANVAS_BASE_WIDTH,
  type CanvasActionRecord,
  type CanvasStrokeRecord,
  MAX_SKETCH_UNDO_STEPS,
  PAPER_BG_HEX,
  SketchHistoryStack,
  computeTimeLapseActionCount,
  detectAndSnapShape,
  hexToRgbaTuple,
  renderStrokeQuadraticBezier,
  scanlineFloodFillBuffer,
} from './canvasOps.ts';

export interface SketchGameProps {
  readonly isMultiplayer: boolean;
  readonly isHost: boolean;
  readonly selfPlayerId: string;
  readonly players?: readonly PublicPlayer[];
  readonly chatHistory?: readonly ChatEntry[];
  readonly sketchRound?: SketchRoundStateMessage | null;
  readonly sketchDrawerWord?: string | null;
  readonly sketchWordChoices?: readonly string[] | null;
  readonly sketchHint?: { readonly text: string; readonly timestampMs: number } | null;
  readonly estimatedServerTimeMs?: number;
  readonly wsClient?: StudioWsClient | null;
  readonly onSendChat?: (text: string) => void;
  readonly onPlayAgain?: () => void;
  readonly onExitSketch: () => void;
}

type StudioBrushTool = 'pen' | 'marker' | 'eraser' | 'fill';

const STUDIO_INK_PALETTE: readonly { readonly hex: string; readonly name: string }[] = [
  { hex: '#1D1D1F', name: 'Graphite' },
  { hex: '#636366', name: 'Slate' },
  { hex: '#8E5A3C', name: 'Umber' },
  { hex: '#D93829', name: 'Vermilion' },
  { hex: '#EA7A1E', name: 'Tangerine' },
  { hex: '#E5B822', name: 'Ochre' },
  { hex: '#2E8B57', name: 'Forest' },
  { hex: '#2B7A78', name: 'Teal' },
  { hex: '#007AFF', name: 'Cobalt' },
  { hex: '#24478F', name: 'Indigo' },
  { hex: '#B5486F', name: 'Berry' },
  { hex: '#D4A373', name: 'Sand' },
];

const BRUSH_SIZES: readonly { readonly px: number; readonly label: string }[] = [
  { px: 4, label: 'Fine' },
  { px: 9, label: 'Medium' },
  { px: 18, label: 'Bold' },
  { px: 32, label: 'Marker' },
];

const SOLO_PROMPTS: readonly string[] = [
  'Lighthouse',
  'Submarine',
  'Windmill',
  'Espresso Machine',
  'Sailboat',
  'Telescope',
  'Treehouse',
  'Hourglass',
  'Origami Crane',
  'Bonsai Tree',
  'Mountain Cabin',
  'Vintage Camera',
  'Hot Air Balloon',
  'Violin',
  'Observatory',
];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export default function SketchGame({
  isMultiplayer,
  isHost,
  selfPlayerId,
  players = [],
  chatHistory = [],
  sketchRound = null,
  sketchDrawerWord = null,
  sketchWordChoices = null,
  sketchHint = null,
  estimatedServerTimeMs = Date.now(),
  wsClient = null,
  onSendChat,
  onPlayAgain,
  onExitSketch,
}: SketchGameProps) {
  // Base 1200x900 layer (committed actions) + Top 1200x900 preview layer (non-compounding active stroke)
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const historyRef = useRef<SketchHistoryStack<CanvasActionRecord>>(
    new SketchHistoryStack<CanvasActionRecord>(MAX_SKETCH_UNDO_STEPS)
  );
  const activeStrokeRef = useRef<CanvasStrokeRecord | null>(null);
  const lastEmittedIdxRef = useRef(0);
  const activePointerIdRef = useRef<number | null>(null);
  const strokeSeqRef = useRef(1);
  const holdSnapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [tool, setTool] = useState<StudioBrushTool>('pen');
  const [inkColor, setInkColor] = useState<string>(STUDIO_INK_PALETTE[0]!.hex);
  const [brushSize, setBrushSize] = useState<number>(BRUSH_SIZES[1]!.px);
  const [shapeSnapEnabled, setShapeSnapEnabled] = useState<boolean>(true);
  const [verticalMirror, setVerticalMirror] = useState<boolean>(false);
  const [actionCount, setActionCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [soloPrompt, setSoloPrompt] = useState<string>(() => SOLO_PROMPTS[0]!);
  const [guessText, setGuessText] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [timeLapsePlaying, setTimeLapsePlaying] = useState(false);

  const roundPhase = sketchRound?.phase ?? 'drawing';
  const activeMode = sketchRound?.mode ?? 'CLASSIC';
  const isDrawer =
    !isMultiplayer || sketchRound?.drawerPlayerId === selfPlayerId;
  const canDraw = !isMultiplayer || (isDrawer && roundPhase === 'drawing');
  const hasGuessed =
    isMultiplayer &&
    Boolean(sketchRound?.guessedPlayerIds.includes(selfPlayerId));
  const isBlindInkActive =
    isMultiplayer &&
    activeMode === 'BLIND_INK' &&
    isDrawer &&
    roundPhase === 'drawing';

  // Tick timer display smoothly every 250 ms during multiplayer rounds
  useEffect(() => {
    if (!isMultiplayer) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, [isMultiplayer]);

  const secondsLeft = useMemo(() => {
    if (!isMultiplayer || !sketchRound) return 0;
    const clockOffset = estimatedServerTimeMs - Date.now();
    const serverNow = nowMs + (Math.abs(clockOffset) < 60_000 ? clockOffset : 0);
    return Math.max(0, Math.ceil((sketchRound.endsAtMs - serverNow) / 1000));
  }, [isMultiplayer, sketchRound, estimatedServerTimeMs, nowMs]);

  const syncHistoryCounters = useCallback(() => {
    setActionCount(historyRef.current.getItems().length);
    setRedoCount(historyRef.current.getRedoCount());
  }, []);

  const renderActionsUpTo = useCallback((limitCount?: number) => {
    const baseCanvas = baseCanvasRef.current;
    if (!baseCanvas) return;
    const ctx = baseCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const w = CANVAS_BASE_WIDTH;
    const h = CANVAS_BASE_HEIGHT;
    ctx.fillStyle = PAPER_BG_HEX;
    ctx.fillRect(0, 0, w, h);

    const actions = historyRef.current.getItems();
    const maxIdx =
      limitCount !== undefined ? Math.min(limitCount, actions.length) : actions.length;

    for (let i = 0; i < maxIdx; i++) {
      const act = actions[i]!;
      if (act.kind === 'stroke') {
        renderStrokeQuadraticBezier(ctx, act, w, h);
      } else if (act.kind === 'fill') {
        const imgData = ctx.getImageData(0, 0, w, h);
        const startX = Math.round(act.x * (w - 1));
        const startY = Math.round(act.y * (h - 1));
        scanlineFloodFillBuffer(
          imgData.data,
          w,
          h,
          startX,
          startY,
          hexToRgbaTuple(act.color),
          24
        );
        ctx.putImageData(imgData, 0, 0);
      }
    }
  }, []);

  const renderPreviewStroke = useCallback(() => {
    const previewCanvas = previewCanvasRef.current;
    if (!previewCanvas) return;
    const ctx = previewCanvas.getContext('2d');
    if (!ctx) return;

    const w = CANVAS_BASE_WIDTH;
    const h = CANVAS_BASE_HEIGHT;
    ctx.clearRect(0, 0, w, h);

    if (verticalMirror) {
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 122, 255, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(w * 0.5, 0);
      ctx.lineTo(w * 0.5, h);
      ctx.stroke();
      ctx.restore();
    }

    if (activeStrokeRef.current) {
      renderStrokeQuadraticBezier(ctx, activeStrokeRef.current, w, h);
    }
  }, [verticalMirror]);

  const redrawAllLayers = useCallback(() => {
    renderActionsUpTo();
    renderPreviewStroke();
  }, [renderActionsUpTo, renderPreviewStroke]);

  useEffect(() => {
    renderPreviewStroke();
  }, [verticalMirror, renderPreviewStroke]);

  // 5x Turn-End Time-Lapse Replay trigger
  const triggerTimeLapseReplay = useCallback(() => {
    const total = historyRef.current.getItems().length;
    if (total === 0) return;
    setTimeLapsePlaying(true);
    const durationMs = Math.min(1800, Math.max(500, total * 35));
    const startPerf = performance.now();

    const step = (now: number) => {
      const elapsed = now - startPerf;
      const progress = Math.min(1, elapsed / durationMs);
      const count = computeTimeLapseActionCount(total, progress);
      renderActionsUpTo(count);
      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        renderActionsUpTo(total);
        setTimeLapsePlaying(false);
      }
    };
    requestAnimationFrame(step);
  }, [renderActionsUpTo]);

  // Automatically trigger 5x time-lapse replay when round enters reveal phase
  useEffect(() => {
    if (isMultiplayer && roundPhase === 'reveal') {
      triggerTimeLapseReplay();
    }
  }, [isMultiplayer, roundPhase, triggerTimeLapseReplay]);

  // Apply incoming remote sketch ops (live strokes, fill, undo, redo, clear)
  useEffect(() => {
    if (!isMultiplayer || !wsClient) return;
    return wsClient.subscribeSketchOps((msg) => {
      for (const op of msg.ops) {
        if (op.kind === 'clear') {
          historyRef.current.clear();
          activeStrokeRef.current = null;
        } else if (op.kind === 'undo') {
          historyRef.current.undo();
        } else if (op.kind === 'redo') {
          historyRef.current.redo();
        } else if (op.kind === 'fill') {
          historyRef.current.push({
            kind: 'fill',
            id: op.id,
            x: op.x,
            y: op.y,
            color: op.color,
          });
        } else if (op.kind === 'stroke') {
          const items = historyRef.current.getItems();
          const existing = items.find(
            (s): s is CanvasStrokeRecord => s.kind === 'stroke' && s.id === op.id
          );
          if (existing) {
            for (const pt of op.points) {
              existing.points.push(pt);
            }
          } else {
            historyRef.current.push({
              kind: 'stroke',
              id: op.id,
              tool: op.tool,
              color: op.color,
              width: op.width,
              opacity: op.opacity,
              mirror: op.mirror,
              points: [...op.points],
            });
          }
        }
      }
      syncHistoryCounters();
      redrawAllLayers();
    });
  }, [isMultiplayer, wsClient, redrawAllLayers, syncHistoryCounters]);

  // Auto-scroll chat log when new guesses/announcements arrive
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [chatHistory.length]);

  const getNormalizedPoint = (
    e: React.PointerEvent<HTMLCanvasElement>
  ): SketchPoint => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return [0.5, 0.5];
    const rect = canvas.getBoundingClientRect();
    const x = clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
    const y = clamp01((e.clientY - rect.top) / Math.max(1, rect.height));
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  };

  const flushStrokeSegment = useCallback(
    (stroke: CanvasStrokeRecord, force: boolean) => {
      if (!isMultiplayer || !wsClient) return;
      const startIdx = Math.max(0, lastEmittedIdxRef.current - 1);
      const countNew = stroke.points.length - lastEmittedIdxRef.current;
      if (!force && countNew < 12) return;
      if (countNew <= 0 && !force) return;

      const segmentPoints = stroke.points.slice(startIdx);
      if (segmentPoints.length === 0) return;

      lastEmittedIdxRef.current = stroke.points.length;
      const op: SketchOp = {
        kind: 'stroke',
        id: stroke.id,
        tool: stroke.tool,
        color: stroke.color,
        width: stroke.width,
        ...(stroke.opacity !== undefined ? { opacity: stroke.opacity } : {}),
        ...(stroke.mirror ? { mirror: true } : {}),
        points: segmentPoints.slice(0, 256),
      };
      wsClient.sendSketchOps([op]);
    },
    [isMultiplayer, wsClient]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const pt = getNormalizedPoint(e);
    const id = `s-${selfPlayerId.slice(0, 6)}-${Date.now().toString(36)}-${strokeSeqRef.current++}`;

    // Bucket Flood Fill Tool
    if (tool === 'fill') {
      const fillAction: CanvasActionRecord = {
        kind: 'fill',
        id,
        x: pt[0],
        y: pt[1],
        color: inkColor,
      };
      historyRef.current.push(fillAction);
      syncHistoryCounters();
      redrawAllLayers();
      if (isMultiplayer && wsClient) {
        wsClient.sendSketchOps([
          {
            kind: 'fill',
            id,
            x: pt[0],
            y: pt[1],
            color: inkColor,
          },
        ]);
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerIdRef.current = e.pointerId;

    const newStroke: CanvasStrokeRecord = {
      kind: 'stroke',
      id,
      tool: tool === 'eraser' ? 'eraser' : 'pen',
      color: inkColor,
      width: tool === 'marker' ? Math.max(18, brushSize) : brushSize,
      opacity: tool === 'marker' ? 0.45 : 1,
      mirror: verticalMirror,
      points: [pt],
    };
    activeStrokeRef.current = newStroke;
    lastEmittedIdxRef.current = 0;
    renderPreviewStroke();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw || activePointerIdRef.current !== e.pointerId) return;
    const stroke = activeStrokeRef.current;
    if (!stroke) return;

    const pt = getNormalizedPoint(e);
    const prev = stroke.points[stroke.points.length - 1];
    if (prev) {
      const dx = pt[0] - prev[0];
      const dy = pt[1] - prev[1];
      if (dx * dx + dy * dy < 0.000004) return;
    }

    stroke.points.push(pt);
    renderPreviewStroke();
    flushStrokeSegment(stroke, false);

    // Procreate Hold-to-Snap recognizer (420 ms stationary hold at end of stroke)
    if (holdSnapTimerRef.current) {
      clearTimeout(holdSnapTimerRef.current);
      holdSnapTimerRef.current = null;
    }
    if (shapeSnapEnabled && stroke.tool === 'pen' && stroke.points.length >= 6) {
      holdSnapTimerRef.current = setTimeout(() => {
        const current = activeStrokeRef.current;
        if (!current) return;
        const snapped = detectAndSnapShape(current.points);
        if (snapped.kind !== 'none') {
          current.points.splice(0, current.points.length, ...snapped.points);
          lastEmittedIdxRef.current = 0;
          renderPreviewStroke();
        }
      }, 420);
    }
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    if (holdSnapTimerRef.current) {
      clearTimeout(holdSnapTimerRef.current);
      holdSnapTimerRef.current = null;
    }

    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!stroke) return;

    flushStrokeSegment(stroke, true);
    historyRef.current.push(stroke);
    syncHistoryCounters();
    redrawAllLayers();
  };

  const handleUndo = () => {
    if (!canDraw || !historyRef.current.canUndo()) return;
    historyRef.current.undo();
    syncHistoryCounters();
    redrawAllLayers();
    if (isMultiplayer && wsClient) {
      wsClient.sendSketchOps([{ kind: 'undo' }]);
    }
  };

  const handleRedo = () => {
    if (!canDraw || !historyRef.current.canRedo()) return;
    historyRef.current.redo();
    syncHistoryCounters();
    redrawAllLayers();
    if (isMultiplayer && wsClient) {
      wsClient.sendSketchOps([{ kind: 'redo' }]);
    }
  };

  const handleClear = () => {
    if (!canDraw) return;
    historyRef.current.clear();
    activeStrokeRef.current = null;
    syncHistoryCounters();
    redrawAllLayers();
    if (isMultiplayer && wsClient) {
      wsClient.sendSketchOps([{ kind: 'clear' }]);
    }
  };

  const handleSelectWordChoice = (wordIndex: number) => {
    if (!isMultiplayer || !wsClient || !isDrawer || actionCount > 0) return;
    wsClient.sendSketchOps([{ kind: 'select_word', wordIndex }]);
  };

  const handleExportPng = () => {
    const baseCanvas = baseCanvasRef.current;
    if (!baseCanvas) return;
    const link = document.createElement('a');
    link.download = `studio-sketch-${Date.now()}.png`;
    link.href = baseCanvas.toDataURL('image/png');
    link.click();
  };

  const handleCyclePrompt = () => {
    const currentIdx = SOLO_PROMPTS.indexOf(soloPrompt);
    const nextIdx = (currentIdx + 1) % SOLO_PROMPTS.length;
    setSoloPrompt(SOLO_PROMPTS[nextIdx]!);
  };

  const handleGuessSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = guessText.trim();
    if (!cleaned || !onSendChat) return;
    onSendChat(cleaned);
    setGuessText('');
  };

  const rankedPlayers = useMemo(() => {
    const scores = sketchRound?.scores ?? {};
    return [...players].sort(
      (a, b) => (scores[b.playerId] ?? 0) - (scores[a.playerId] ?? 0)
    );
  }, [players, sketchRound]);

  const showHintBanner =
    sketchHint && Date.now() - sketchHint.timestampMs < 6_000;

  return (
    <section
      aria-label="Sketch Studio"
      className="flex flex-col gap-3 w-full h-[calc(100dvh-5.5rem)] min-h-[540px]"
    >
      {/* Top Studio Header Bar */}
      <div className="rounded-[20px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="plain"
            onClick={onExitSketch}
            aria-label={isMultiplayer ? 'Return to Lobby' : 'Back to Hub'}
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            <span>{isMultiplayer ? 'Lobby' : 'Hub'}</span>
          </Button>
          <div className="h-4 w-px bg-[var(--studio-hairline)]" aria-hidden="true" />
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--studio-ink)]">
            <PenTool className="w-4 h-4 text-[var(--studio-blue)]" strokeWidth={1.75} />
            <span>
              {isMultiplayer ? 'Sketch Match' : 'Sketch Studio · Free-Draw'}
            </span>
          </div>
          {isMultiplayer && sketchRound ? (
            <>
              <span className="text-xs font-medium text-[var(--studio-ink-2)] tabular-nums">
                Turn {sketchRound.round} / {sketchRound.totalRounds}
              </span>
              <span className="px-2 py-0.5 rounded-[7px] bg-[var(--studio-secondary)] text-[10px] font-semibold uppercase tracking-wider text-[var(--studio-ink-2)]">
                {activeMode.replace('_', ' ')}
              </span>
            </>
          ) : null}
        </div>

        {/* Center Word / Prompt Banner + 3-Choice Selector for Drawer */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isMultiplayer ? (
            sketchRound ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="px-4 py-1.5 rounded-[12px] bg-[var(--studio-secondary)] border border-[var(--studio-hairline)] flex items-center gap-2">
                  <span className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[var(--studio-ink-2)]">
                    {roundPhase === 'reveal'
                      ? 'Word'
                      : isDrawer
                        ? 'Draw'
                        : 'Guess'}
                  </span>
                  <span
                    data-testid="sketch-word-display"
                    className="text-sm sm:text-base font-semibold tracking-[0.12em] text-[var(--studio-ink)] uppercase font-mono"
                  >
                    {roundPhase === 'reveal'
                      ? sketchRound.revealedWord ?? sketchRound.maskedWord
                      : isDrawer
                        ? sketchDrawerWord ?? '...'
                        : sketchRound.maskedWord}
                  </span>
                </div>

                {/* Drawer 3-Word Choice Switcher (available before first stroke) */}
                {isDrawer &&
                roundPhase === 'drawing' &&
                actionCount === 0 &&
                sketchWordChoices &&
                sketchWordChoices.length > 1 ? (
                  <div
                    className="flex items-center gap-1"
                    role="group"
                    aria-label="Choose prompt to draw"
                  >
                    {sketchWordChoices.map((choice, idx) => {
                      const active = choice === sketchDrawerWord;
                      return (
                        <button
                          key={choice}
                          type="button"
                          onClick={() => handleSelectWordChoice(idx)}
                          className={`px-2.5 py-1 rounded-[8px] text-xs font-medium transition-colors ${
                            active
                              ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                              : 'bg-[var(--studio-secondary)] text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                          }`}
                        >
                          {choice}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : (
              <span className="text-xs text-[var(--studio-ink-2)]">
                Starting round...
              </span>
            )
          ) : (
            <div className="flex items-center gap-2">
              <div className="px-3.5 py-1.5 rounded-[12px] bg-[var(--studio-secondary)] border border-[var(--studio-hairline)] text-xs sm:text-sm text-[var(--studio-ink)]">
                <span className="text-[var(--studio-ink-2)] mr-1.5">Prompt:</span>
                <span className="font-semibold">{soloPrompt}</span>
              </div>
              <Button size="sm" variant="tinted" onClick={handleCyclePrompt}>
                <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>New Idea</span>
              </Button>
            </div>
          )}
        </div>

        {/* Right Countdown / Time-Lapse / Export */}
        <div className="flex items-center gap-2">
          {isMultiplayer && sketchRound && roundPhase !== 'finished' ? (
            <div
              className={`px-3 py-1.5 rounded-[10px] border border-[var(--studio-hairline)] inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums ${
                secondsLeft <= 5
                  ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                  : secondsLeft <= 15
                    ? 'bg-[#FF9500]/12 text-[#FF9500]'
                    : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{secondsLeft}s</span>
            </div>
          ) : null}
          <Button
            size="sm"
            variant="tinted"
            disabled={actionCount === 0 || timeLapsePlaying}
            onClick={triggerTimeLapseReplay}
            aria-label="Play 5x Time-Lapse Replay"
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">5× Replay</span>
          </Button>
          <Button
            size="sm"
            variant="plain"
            onClick={handleExportPng}
            aria-label="Export drawing as PNG"
          >
            <Download className="w-4 h-4" strokeWidth={1.75} />
            <span className="hidden sm:inline">Save PNG</span>
          </Button>
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div
        className={`flex-1 min-h-0 grid gap-3 ${
          isMultiplayer ? 'grid-cols-1 lg:grid-cols-[1fr_320px]' : 'grid-cols-1'
        }`}
      >
        {/* Left: Procreate-Grade 1200x900 Dual-Layer Paper Canvas + Studio Glass Tool Dock */}
        <div className="flex flex-col gap-3 min-h-0 h-full">
          <div className="relative flex-1 min-h-[280px] w-full rounded-[22px] bg-[#FFFFFF] border border-[var(--studio-hairline)] overflow-hidden shadow-sm select-none">
            {/* Layer 1: Committed Base Canvas (1200x900 internal resolution) */}
            <canvas
              ref={baseCanvasRef}
              width={CANVAS_BASE_WIDTH}
              height={CANVAS_BASE_HEIGHT}
              className={`w-full h-full block transition-opacity duration-300 ${
                isBlindInkActive ? 'opacity-0' : 'opacity-100'
              }`}
            />

            {/* Layer 2: Active Stroke Non-Compounding Preview Layer (1200x900 internal resolution) */}
            <canvas
              ref={previewCanvasRef}
              width={CANVAS_BASE_WIDTH}
              height={CANVAS_BASE_HEIGHT}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              className={`absolute inset-0 w-full h-full block touch-none ${
                canDraw ? 'cursor-crosshair' : 'cursor-default'
              }`}
            />

            {/* Blind Ink Mode Indicator */}
            {isBlindInkActive ? (
              <div className="absolute top-3 left-3 px-3 py-1.5 rounded-[10px] bg-[#1D1D1F]/85 text-[#F5F5F7] text-xs font-medium pointer-events-none">
                Blind Ink active — your committed strokes are hidden until Turn End
              </div>
            ) : null}

            {/* Guesser Status Pill */}
            {isMultiplayer && sketchRound && !isDrawer && roundPhase === 'drawing' ? (
              <div className="absolute top-3 left-3 px-3 py-1.5 rounded-[10px] bg-[#1D1D1F]/85 text-[#F5F5F7] text-xs font-medium pointer-events-none">
                {sketchRound.drawerName} is drawing
              </div>
            ) : null}

            {/* Turn Reveal Overlay */}
            {isMultiplayer && sketchRound && roundPhase === 'reveal' ? (
              <div className="absolute inset-0 bg-[#1D1D1F]/55 flex items-end justify-center p-6 pointer-events-none">
                <div className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] px-8 py-5 text-center max-w-sm w-full shadow-lg pointer-events-auto">
                  <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--studio-ink-2)]">
                    Round {sketchRound.round} Complete · 5× Time-Lapse
                  </div>
                  <div className="text-2xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)] mt-1 capitalize">
                    {sketchRound.revealedWord ?? sketchRound.maskedWord}
                  </div>
                  <p className="text-xs text-[var(--studio-ink-2)] mt-1.5 tabular-nums">
                    {sketchRound.guessedPlayerIds.length} player
                    {sketchRound.guessedPlayerIds.length === 1 ? '' : 's'} solved it · Next turn shortly
                  </p>
                </div>
              </div>
            ) : null}

            {/* Match Finished Podium Overlay */}
            {isMultiplayer && sketchRound && roundPhase === 'finished' ? (
              <div className="absolute inset-0 bg-[#1D1D1F]/78 flex items-center justify-center p-6">
                <div className="rounded-[24px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 max-w-md w-full shadow-xl flex flex-col gap-4">
                  <div className="flex items-center gap-2.5">
                    <Trophy className="w-5 h-5 text-[#FF9500]" strokeWidth={1.75} />
                    <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                      Sketch Match Podium
                    </h2>
                  </div>

                  <div className="divide-y divide-[var(--studio-hairline)] rounded-[14px] border border-[var(--studio-hairline)] overflow-hidden">
                    {rankedPlayers.map((p, idx) => (
                      <div
                        key={p.playerId}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 bg-[var(--studio-surface)]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-5 text-xs font-semibold tabular-nums text-[var(--studio-ink-2)]">
                            #{idx + 1}
                          </span>
                          <Avatar config={p.avatar} size={28} label={p.displayName} />
                          <span className="text-sm font-medium text-[var(--studio-ink)] truncate">
                            {p.displayName}
                          </span>
                        </div>
                        <span className="text-sm font-semibold tabular-nums text-[var(--studio-ink)]">
                          {sketchRound.scores[p.playerId] ?? 0} pts
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <Button variant="plain" onClick={onExitSketch}>
                      Back to Lobby
                    </Button>
                    {isHost && onPlayAgain ? (
                      <Button variant="filled" onClick={onPlayAgain}>
                        <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
                        <span>Play Again</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Procreate / Freeform Studio Glass Tool Dock */}
          <div className="rounded-[18px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            {/* Tools: Ink Pen, Translucent Non-Compounding Marker, Flood Fill, Eraser, Shape Snap, Vertical Mirror */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={!canDraw}
                onClick={() => setTool('pen')}
                className={`min-h-[36px] px-2.5 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  tool === 'pen'
                    ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                    : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)]'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Ink</span>
              </button>

              <button
                type="button"
                disabled={!canDraw}
                onClick={() => setTool('marker')}
                className={`min-h-[36px] px-2.5 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  tool === 'marker'
                    ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                    : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)]'
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Marker</span>
              </button>

              <button
                type="button"
                disabled={!canDraw}
                onClick={() => setTool('fill')}
                className={`min-h-[36px] px-2.5 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  tool === 'fill'
                    ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                    : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)]'
                }`}
              >
                <PaintBucket className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Fill</span>
              </button>

              <button
                type="button"
                disabled={!canDraw}
                onClick={() => setTool('eraser')}
                className={`min-h-[36px] px-2.5 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  tool === 'eraser'
                    ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                    : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)]'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Eraser</span>
              </button>

              <button
                type="button"
                disabled={!canDraw}
                onClick={() => setShapeSnapEnabled((v) => !v)}
                title="Hold pointer stationary at stroke end to snap lines, circles, and rectangles"
                className={`min-h-[36px] px-2.5 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  shapeSnapEnabled
                    ? 'bg-[var(--studio-blue)]/15 text-[var(--studio-blue)] ring-1 ring-[var(--studio-blue)]'
                    : 'bg-[var(--studio-secondary)] text-[var(--studio-ink-2)]'
                }`}
              >
                <Shapes className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Snap</span>
              </button>

              <button
                type="button"
                disabled={!canDraw}
                onClick={() => setVerticalMirror((v) => !v)}
                title="Mirror strokes vertically across canvas center"
                className={`min-h-[36px] px-2.5 rounded-[10px] inline-flex items-center gap-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                  verticalMirror
                    ? 'bg-[var(--studio-blue)]/15 text-[var(--studio-blue)] ring-1 ring-[var(--studio-blue)]'
                    : 'bg-[var(--studio-secondary)] text-[var(--studio-ink-2)]'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Mirror</span>
              </button>

              <div className="h-5 w-px bg-[var(--studio-hairline)] mx-0.5" aria-hidden="true" />

              <div className="flex items-center gap-1" role="group" aria-label="Brush size">
                {BRUSH_SIZES.map((s) => (
                  <button
                    key={s.px}
                    type="button"
                    disabled={!canDraw}
                    onClick={() => setBrushSize(s.px)}
                    aria-label={`${s.label} brush (${s.px}px)`}
                    className={`w-8 h-8 rounded-[10px] flex items-center justify-center transition-colors disabled:opacity-45 ${
                      brushSize === s.px
                        ? 'bg-[var(--studio-blue)]/15 ring-2 ring-[var(--studio-blue)]'
                        : 'bg-[var(--studio-secondary)] hover:opacity-85'
                    }`}
                  >
                    <span
                      className="rounded-full bg-[var(--studio-ink)] block"
                      style={{
                        width: Math.max(4, Math.min(16, s.px * 0.55)),
                        height: Math.max(4, Math.min(16, s.px * 0.55)),
                      }}
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Curated Studio Ink Swatches */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ink color palette">
              {STUDIO_INK_PALETTE.map((swatch) => {
                const selected = tool !== 'eraser' && inkColor === swatch.hex;
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    disabled={!canDraw}
                    aria-label={swatch.name}
                    onClick={() => {
                      if (tool === 'eraser') setTool('pen');
                      setInkColor(swatch.hex);
                    }}
                    className={`w-6 h-6 rounded-full border transition-transform disabled:opacity-45 ${
                      selected
                        ? 'scale-110 ring-2 ring-offset-2 ring-[var(--studio-blue)] border-transparent'
                        : 'border-black/15 hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>

            {/* 50-Step Undo / Redo & Clear */}
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="tinted"
                disabled={!canDraw || actionCount === 0}
                onClick={handleUndo}
              >
                <Undo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Undo</span>
              </Button>
              <Button
                size="sm"
                variant="tinted"
                disabled={!canDraw || redoCount === 0}
                onClick={handleRedo}
              >
                <Redo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Redo</span>
              </Button>
              <Button
                size="sm"
                variant="plain"
                disabled={!canDraw || actionCount === 0}
                onClick={handleClear}
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Clear</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Right: Multiplayer Scoreboard & Live Guess / Solved Chat */}
        {isMultiplayer ? (
          <aside className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] flex flex-col overflow-hidden h-full min-h-[360px]">
            {/* Compact Scoreboard */}
            <div className="px-4 py-3 border-b border-[var(--studio-hairline)]">
              <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--studio-ink-2)] mb-2">
                Players &amp; Scores
              </div>
              <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                {rankedPlayers.map((player) => {
                  const isCurrentDrawer =
                    sketchRound?.drawerPlayerId === player.playerId;
                  const solved = Boolean(
                    sketchRound?.guessedPlayerIds.includes(player.playerId)
                  );
                  const score = sketchRound?.scores[player.playerId] ?? 0;
                  return (
                    <div
                      key={player.playerId}
                      className="flex items-center justify-between gap-2 text-xs py-1"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar
                          config={player.avatar}
                          size={24}
                          speaking={player.voiceSpeaking}
                          label={player.displayName}
                        />
                        <span className="font-medium text-[var(--studio-ink)] truncate">
                          {player.displayName}
                        </span>
                        {isCurrentDrawer ? (
                          <PenTool
                            className="w-3.5 h-3.5 text-[var(--studio-blue)] shrink-0"
                            strokeWidth={1.75}
                          />
                        ) : solved ? (
                          <Check
                            className="w-3.5 h-3.5 text-[#34C759] shrink-0"
                            strokeWidth={2}
                          />
                        ) : null}
                      </div>
                      <span className="font-semibold tabular-nums text-[var(--studio-ink)]">
                        {score}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Live Guess Feed (with Solved Chat isolation badge) */}
            <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-2 text-xs">
              {chatHistory.slice(-40).map((entry) => {
                const isSolvedChannel = entry.displayName.endsWith('[Solved]');
                return (
                  <div
                    key={entry.id}
                    className={
                      entry.system
                        ? 'px-2.5 py-1.5 rounded-[10px] bg-[#34C759]/12 text-[var(--studio-ink)] font-medium'
                        : isSolvedChannel
                          ? 'px-2.5 py-1.5 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)]'
                          : 'text-[var(--studio-ink)] leading-relaxed'
                    }
                  >
                    {entry.system ? (
                      <span>{entry.text}</span>
                    ) : (
                      <>
                        <span className="font-semibold mr-1.5">
                          {entry.displayName}:
                        </span>
                        <span className="text-[var(--studio-ink-2)]">
                          {entry.text}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
              {showHintBanner && sketchHint ? (
                <div className="px-2.5 py-1.5 rounded-[10px] bg-[#FF9500]/14 text-[var(--studio-ink)] font-medium">
                  {sketchHint.text}
                </div>
              ) : null}
              <div ref={chatEndRef} />
            </div>

            {/* Guess Input Bar */}
            <form
              onSubmit={handleGuessSubmit}
              className="p-3 border-t border-[var(--studio-hairline)] flex items-center gap-2"
            >
              <input
                type="text"
                value={guessText}
                onChange={(e) => setGuessText(e.target.value)}
                disabled={isDrawer && roundPhase === 'drawing'}
                placeholder={
                  isDrawer && roundPhase === 'drawing'
                    ? 'You are drawing...'
                    : hasGuessed
                      ? 'Solved Chat (only solved players see)...'
                      : 'Type your guess...'
                }
                maxLength={120}
                className="flex-1 min-w-0 h-10 px-3 rounded-[10px] bg-[var(--studio-secondary)] text-sm text-[var(--studio-ink)] placeholder:text-[var(--studio-ink-2)] focus:outline-none focus:ring-2 focus:ring-[var(--studio-blue)] disabled:opacity-55"
              />
              <Button
                type="submit"
                size="sm"
                variant="filled"
                disabled={
                  !guessText.trim() || (isDrawer && roundPhase === 'drawing')
                }
                aria-label="Submit guess"
              >
                <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
              </Button>
            </form>
          </aside>
        ) : null}
      </div>
    </section>
  );
}
