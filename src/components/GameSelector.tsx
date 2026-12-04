import React, { useState } from 'react';
import { Compass, Film, PenTool } from 'lucide-react';
import type { StudioGameId } from '../shared/protocol.ts';
import { triggerHaptic } from '../services/haptics.ts';
import { soundFx } from '../services/soundFx.ts';
import { GameErrorBoundary } from '../ui/primitives.tsx';

export interface GameSelectorProps {
  readonly selectedGame: StudioGameId;
  readonly onSelectGame: (game: StudioGameId) => void;
  readonly onLaunchSoloTrack?: () => void;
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
  onSelectGame,
  onLaunchSoloTrack,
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
          tfiAvailable ? 'md:grid-cols-3' : 'md:grid-cols-2'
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
                Procreate-Grade Drawing &amp; Guessing
              </h3>
              <p className="text-xs sm:text-sm text-[var(--studio-ink-2)] mt-1.5 leading-relaxed">
                Dual-layer non-compounding brush engine, shape snap, scanline flood fill, 5 modes, and 5× time-lapse replays.
              </p>
            </div>

            <div className="text-xs font-medium text-[var(--studio-ink-2)]">
              Sketch — coming soon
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
                <span className="tabular-nums">2–8 Players · 120 Hz Physics</span>
              </div>
              <h3 className="text-xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)] mt-2">
                120 Hz Time-Trial Racing &amp; 3D Editor
              </h3>
              <p className="text-xs sm:text-sm text-[var(--studio-ink-2)] mt-1.5 leading-relaxed">
                4-wheel raycast suspension, 12 official tracks across 4 natural-light biomes, multi-ghosts, and TRK1 share codes.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="text-xs font-medium text-[var(--studio-blue)]">
                {selectedGame === 'track'
                  ? 'Selected for Room Launch'
                  : 'Select Track'}
              </div>
              {onLaunchSoloTrack ? (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHaptic('select');
                    soundFx.playUiClick();
                    onLaunchSoloTrack();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      onLaunchSoloTrack();
                    }
                  }}
                  className="px-3 py-1.5 rounded-[10px] bg-[var(--studio-primary-bg)] text-[var(--studio-primary-ink)] text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Launch 3D Track Now →
                </span>
              ) : null}
            </div>
          </div>
        </ParallaxCard>

        {/* Card 3: TFI (Wrapped in GameErrorBoundary; hidden unless tfiAvailable is true) */}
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
    </section>
  );
};
