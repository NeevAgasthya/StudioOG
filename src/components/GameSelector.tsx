import React, { useState } from 'react';
import { Compass, Eye, Film, Flag, Layers, Palette, PenTool, Timer } from 'lucide-react';
import type { StudioGameId } from '../shared/protocol.ts';
import { DEFAULT_TRACK_ID } from '../shared/trackRegistry.ts';
import { triggerHaptic } from '../services/haptics.ts';
import { soundFx } from '../services/soundFx.ts';
import { GameErrorBoundary } from '../ui/primitives.tsx';
import { TrackCarousel } from './TrackCarousel.tsx';

export interface GameSelectorProps {
  readonly selectedGame: StudioGameId;
  readonly selectedTrackId?: string;
  readonly onSelectTrackId?: (trackId: string) => void;
  readonly onSelectGame: (game: StudioGameId) => void;
  readonly onLaunchSoloTrack?: (mode?: 'quick_race' | 'time_trial') => void;
  readonly onOpenGarage?: () => void;
  readonly onOpenTrackEditor?: () => void;
  readonly onLaunchSoloSketch?: () => void;
  readonly onLaunchSoloBureau?: () => void;
  readonly onOpenBureauWardrobe?: () => void;
  readonly liveBureauPlayers?: number;
  /**
   * Per docs/AUDIT.md & P0 decision, the TFI launcher card stays hidden until
   * `src/games/tfi/*` modules are present in the workspace.
   */
  readonly tfiAvailable?: boolean;
  readonly onLaunchTfi?: () => void;
}

interface TiltState {
  rotateX: number;
  rotateY: number;
}

function isReducedMotion(): boolean {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

const ParallaxCard: React.FC<{
  readonly selected: boolean;
  readonly onClick: () => void;
  readonly ariaLabel: string;
  readonly children: React.ReactNode;
}> = ({ selected, onClick, ariaLabel, children }) => {
  const [tilt, setTilt] = useState<TiltState>({ rotateX: 0, rotateY: 0 });

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isReducedMotion()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    // Strictly capped at 3 degrees per Spec B3
    setTilt({
      rotateX: Number((-ny * 6).toFixed(2)),
      rotateY: Number((nx * 6).toFixed(2)),
    });
  };

  const handlePointerLeave = () => {
    setTilt({ rotateX: 0, rotateY: 0 });
  };

  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('select');
        soundFx.playUiClick();
        onClick();
      }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-pressed={selected}
      aria-label={ariaLabel}
      style={{
        transform:
          tilt.rotateX !== 0 || tilt.rotateY !== 0
            ? `perspective(900px) rotateX(${tilt.rotateX}deg) rotateY(${tilt.rotateY}deg) translateY(-2px)`
            : undefined,
      }}
      className={`group text-left rounded-[26px] bg-[var(--studio-surface)] border transition-[transform,border-color,box-shadow] duration-200 overflow-hidden flex flex-col focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--studio-blue)] ${
        selected
          ? 'border-[var(--studio-blue)] ring-2 ring-[var(--studio-blue)]/25 shadow-md'
          : 'border-[var(--studio-hairline)] hover:-translate-y-0.5 shadow-xs'
      }`}
    >
      {children}
    </button>
  );
};

export const GameSelector: React.FC<GameSelectorProps> = ({
  selectedGame,
  selectedTrackId = DEFAULT_TRACK_ID,
  onSelectTrackId,
  onSelectGame,
  onLaunchSoloTrack,
  onOpenGarage,
  onOpenTrackEditor,
  onLaunchSoloSketch,
  onLaunchSoloBureau,
  onOpenBureauWardrobe,
  liveBureauPlayers = 0,
  tfiAvailable = false,
  onLaunchTfi,
}) => {
  return (
    <section aria-label="Studio Game Selector" className="w-full flex flex-col gap-4">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-lg font-semibold tracking-[-0.03em] text-[var(--studio-ink)]">
          Select Studio Experience
        </h2>
        <span className="text-xs text-[var(--studio-ink-2)] tabular-nums">
          Host switches game anytime in Lobby
        </span>
      </div>

      <div
        className={`grid grid-cols-1 ${
          onLaunchSoloBureau || tfiAvailable ? 'md:grid-cols-3' : 'md:grid-cols-2'
        } gap-5`}
      >
        {/* Card 1: Sketch */}
        <ParallaxCard
          selected={selectedGame === 'sketch'}
          onClick={() => onSelectGame('sketch')}
          ariaLabel="Select Sketch multiplayer drawing game"
        >
          {/* Procedural minimalist artwork header */}
          <div className="h-40 w-full bg-[#ECEAE4] dark:bg-[#232326] relative overflow-hidden flex items-center justify-center border-b border-[var(--studio-hairline)]">
            <svg
              viewBox="0 0 360 160"
              className="w-full h-full"
              aria-hidden="true"
            >
              <rect width="360" height="160" fill="none" />
              {/* Minimalist Freeform paper sheet & continuous studio curve */}
              <rect
                x="56"
                y="22"
                width="248"
                height="116"
                rx="16"
                fill="#FFFFFF"
                stroke="rgba(60,60,67,0.14)"
                strokeWidth="1.5"
              />
              <path
                d="M 92 104 C 122 44, 168 122, 206 64 C 228 32, 250 96, 272 72"
                fill="none"
                stroke="#1D1D1F"
                strokeWidth="4.5"
                strokeLinecap="round"
              />
              <circle cx="272" cy="72" r="5" fill="#007AFF" />
            </svg>
          </div>

          <div className="p-6 flex-1 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--studio-ink-2)]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--studio-ink)]">
                  <PenTool className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Sketch Studio</span>
                </span>
                <span className="tabular-nums">2–12 Players · 60 Hz Ink</span>
              </div>
              <h3 className="text-xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)] mt-2">
                Live Drawing &amp; Guessing Studio
              </h3>
              <p className="text-xs sm:text-sm text-[var(--studio-ink-2)] mt-1.5 leading-relaxed">
                Smooth Bezier ink, curated studio palette, server-authoritative secret prompts, close-guess feedback, and PNG export.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-xs font-medium text-[var(--studio-blue)]">
                {selectedGame === 'sketch'
                  ? 'Selected for next room'
                  : 'Select for multiplayer'}
              </div>
              {onLaunchSoloSketch ? (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHaptic('select');
                    soundFx.playUiClick();
                    onLaunchSoloSketch();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      onLaunchSoloSketch();
                    }
                  }}
                  className="min-h-[34px] px-3 rounded-[10px] bg-[var(--studio-ink)] text-[var(--studio-surface)] text-xs font-semibold inline-flex items-center gap-1.5 transition-transform active:scale-[0.97] cursor-pointer"
                >
                  <PenTool className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Free-Draw</span>
                </span>
              ) : null}
            </div>
          </div>
        </ParallaxCard>

        {/* Card 2: Track */}
        <ParallaxCard
          selected={selectedGame === 'track'}
          onClick={() => onSelectGame('track')}
          ariaLabel="Select Track 3D arcade racing game"
        >
          <div className="h-40 w-full bg-[#E5ECF2] dark:bg-[#1B222A] relative overflow-hidden flex items-center justify-center border-b border-[var(--studio-hairline)]">
            <svg
              viewBox="0 0 360 160"
              className="w-full h-full"
              aria-hidden="true"
            >
              {/* Architectural viaduct arches & sweeping banked curve */}
              <path
                d="M 40 132 L 40 92 M 110 132 L 110 74 M 180 132 L 180 64 M 250 132 L 250 74 M 320 132 L 320 92"
                stroke="rgba(60,60,67,0.22)"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d="M 24 102 Q 180 28 336 102"
                fill="none"
                stroke="#3A3836"
                strokeWidth="16"
                strokeLinecap="round"
              />
              <path
                d="M 24 102 Q 180 28 336 102"
                fill="none"
                stroke="#F4F1EA"
                strokeWidth="2"
                strokeDasharray="8 8"
              />
              <circle cx="180" cy="65" r="6" fill="#34C759" />
            </svg>
          </div>

          <div className="p-6 flex-1 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--studio-ink-2)]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--studio-ink)]">
                  <Compass className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Track Architecture</span>
                </span>
                <span className="tabular-nums">1–8 Players · 120 Hz Physics</span>
              </div>
              <h3 className="text-xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)] mt-2">
                Open-Wheel Circuit Racing
              </h3>
              <p className="text-xs sm:text-sm text-[var(--studio-ink-2)] mt-1.5 leading-relaxed">
                12 real-inspired F1 circuits across 4 natural-light biomes, sculpted open-wheel cars, 3D Garage, 3D Track Editor, and live multiplayer.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-xs font-medium text-[var(--studio-blue)]">
                {selectedGame === 'track'
                  ? 'Selected for Room'
                  : 'Select Track'}
              </div>
              {onLaunchSoloTrack ? (
                <div className="flex flex-wrap items-center gap-2">
                  {onOpenTrackEditor ? (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('select');
                        soundFx.playUiClick();
                        onOpenTrackEditor();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          onOpenTrackEditor();
                        }
                      }}
                      className="px-3 py-1.5 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity whitespace-nowrap"
                    >
                      <Layers className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Track Editor</span>
                    </span>
                  ) : null}
                  {onOpenGarage ? (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('select');
                        soundFx.playUiClick();
                        onOpenGarage();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          onOpenGarage();
                        }
                      }}
                      className="px-3 py-1.5 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity whitespace-nowrap"
                    >
                      <Palette className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Garage</span>
                    </span>
                  ) : null}
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      onLaunchSoloTrack('time_trial');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        onLaunchSoloTrack('time_trial');
                      }
                    }}
                    className="px-3 py-1.5 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity whitespace-nowrap"
                  >
                    <Timer className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Time Trial</span>
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      onLaunchSoloTrack('quick_race');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        onLaunchSoloTrack('quick_race');
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-[10px] bg-[var(--studio-primary-bg)] text-[var(--studio-primary-ink)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap"
                  >
                    <Flag className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Quick Race</span>
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </ParallaxCard>

        {/* Card 3: Bureau 13: Case 01 — The Exposure */}
        {onLaunchSoloBureau ? (
          <ParallaxCard
            selected={selectedGame === 'bureau'}
            onClick={() => onSelectGame('bureau')}
            ariaLabel="Select Bureau 13: Case 01 — The Exposure multiplayer mystery"
          >
            {/* Procedural obsidian-and-tungsten forensic header */}
            <div className="h-40 w-full bg-[#09090B] relative overflow-hidden flex items-center justify-center border-b border-[var(--studio-hairline)]">
              <svg
                viewBox="0 0 360 160"
                className="w-full h-full"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="b13TungstenCone" x1="0%" y1="50%" x2="100%" y2="50%">
                    <stop offset="0%" stopColor="#D4A359" stopOpacity="0.48" />
                    <stop offset="100%" stopColor="#D4A359" stopOpacity="0.02" />
                  </linearGradient>
                  <radialGradient id="b13Safelight" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#9B1C1C" stopOpacity="0.65" />
                    <stop offset="100%" stopColor="#9B1C1C" stopOpacity="0" />
                  </radialGradient>
                </defs>
                {/* Colonial rain window mullions */}
                <rect x="0" y="0" width="360" height="160" fill="#09090B" />
                <line x1="120" y1="0" x2="120" y2="160" stroke="#1F2227" strokeWidth="1.5" />
                <line x1="240" y1="0" x2="240" y2="160" stroke="#1F2227" strokeWidth="1.5" />
                <line x1="0" y1="80" x2="360" y2="80" stroke="#1F2227" strokeWidth="1.5" />
                {/* Diagonal monsoon streaks */}
                <path
                  d="M 42 12 L 28 54 M 96 22 L 82 66 M 156 10 L 142 56 M 298 18 L 284 62 M 332 42 L 318 88"
                  stroke="#9FB3A8"
                  strokeOpacity="0.24"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
                {/* Volumetric tungsten flashlight cone */}
                <polygon
                  points="52,88 308,24 308,144"
                  fill="url(#b13TungstenCone)"
                />
                {/* Crimson darkroom doorway safelight glow */}
                <circle cx="272" cy="54" r="46" fill="url(#b13Safelight)" />
                {/* Corkboard dossier card & oxblood red string */}
                <rect
                  x="184"
                  y="40"
                  width="96"
                  height="78"
                  rx="8"
                  fill="#141417"
                  stroke="#D4A359"
                  strokeOpacity="0.55"
                  strokeWidth="1.4"
                />
                <line
                  x1="202"
                  y1="62"
                  x2="262"
                  y2="96"
                  stroke="#9B1C1C"
                  strokeWidth="2"
                />
                <circle cx="202" cy="62" r="3.5" fill="#D4A359" />
                <circle cx="262" cy="96" r="3.5" fill="#D4A359" />
                <circle cx="52" cy="88" r="5.5" fill="#D4A359" />
                {/* Frozen 11:42 brass timestamp */}
                <text
                  x="196"
                  y="108"
                  fill="#D8C7A8"
                  fontFamily="monospace"
                  fontSize="10"
                  letterSpacing="1.2"
                >
                  11:42 · ROLL #09
                </text>
              </svg>
            </div>

            <div className="p-6 flex-1 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--studio-ink-2)]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--studio-ink)]">
                    <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Bureau 13 · Case 01</span>
                  </span>
                  <span className="tabular-nums">
                    {liveBureauPlayers > 0
                      ? `${liveBureauPlayers} Active · 1–8P`
                      : '1–8 Players · Spatial Voice'}
                  </span>
                </div>
                <h3 className="text-xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)] mt-2">
                  The Exposure
                </h3>
                <p className="text-xs sm:text-sm text-[var(--studio-ink-2)] mt-1.5 leading-relaxed">
                  Co-op 3D forensic mystery across Secunderabad with live Corkboard sync, VHF Dispatch radio, volumetric flashlight, and darkroom optics.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs font-medium text-[var(--studio-blue)]">
                  {selectedGame === 'bureau'
                    ? 'Selected for Room'
                    : 'Select Bureau 13'}
                </span>
                <div className="flex items-center gap-2">
                  {onOpenBureauWardrobe ? (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('select');
                        soundFx.playUiClick();
                        onOpenBureauWardrobe();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          onOpenBureauWardrobe();
                        }
                      }}
                      className="min-h-[38px] px-3 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity whitespace-nowrap"
                    >
                      <Palette className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Customize Detective</span>
                    </span>
                  ) : null}
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      onLaunchSoloBureau();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        onLaunchSoloBureau();
                      }
                    }}
                    className="min-h-[38px] px-3.5 rounded-[10px] bg-[var(--studio-ink)] text-[var(--studio-surface)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Solo Suite</span>
                  </span>
                </div>
              </div>
            </div>
          </ParallaxCard>
        ) : null}

        {/* Card 4: TFI (Wrapped in GameErrorBoundary; hidden unless tfiAvailable is true) */}
        {tfiAvailable ? (
          <GameErrorBoundary
            gameTitle="TFI"
            onExitToHub={() => onSelectGame('sketch')}
          >
            <ParallaxCard
              selected={false}
              onClick={() => onLaunchTfi?.()}
              ariaLabel="Launch TFI Cinema Experience"
            >
              <div className="h-40 w-full bg-[#EAE6DF] dark:bg-[#24211E] relative overflow-hidden flex items-center justify-center border-b border-[var(--studio-hairline)]">
                <Film
                  className="w-12 h-12 text-[var(--studio-ink)] opacity-60"
                  strokeWidth={1.5}
                />
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="text-xs text-[var(--studio-ink-2)]">
                    Preserved Studio Classic
                  </div>
                  <h3 className="text-xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)] mt-2">
                    TFI Archive
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--studio-ink-2)] mt-1.5">
                    Launch the preserved TFI experience inside an isolated error boundary.
                  </p>
                </div>
                <div className="text-xs font-medium text-[var(--studio-blue)]">
                  Launch TFI
                </div>
              </div>
            </ParallaxCard>
          </GameErrorBoundary>
        ) : null}
      </div>

      {/* Visual SVG-Minimap Circuit Carousel for immediate solo or room selection */}
      {selectedGame === 'track' && onSelectTrackId ? (
        <div className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-5 mt-1">
          <TrackCarousel
            selectedTrackId={selectedTrackId}
            onSelectTrack={(id) => {
              soundFx.playUiClick();
              onSelectTrackId(id);
            }}
          />
        </div>
      ) : null}
    </section>
  );
};
