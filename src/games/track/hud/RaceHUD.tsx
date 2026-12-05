/**
 * Studio Arcade — Phase 9 Precision Minimalist Studio Glass Racing HUD,
 * 12-Circuit Biome Track Browser, Frosted Victory Results Sheet & Mobile Multi-Touch Overlay
 * (`src/games/track/hud/RaceHUD.tsx`).
 *
 * - Zero React parent re-renders per frame: `HudTelemetryStore` publishes 15–20 Hz snapshots
 *   directly to `useSyncExternalStore` subscribers inside `<RaceHUD />`.
 * - Top-Center Frosted Pill: `MM:SS.mmm` (`tabular-nums`), hairline divider, `Lap X / 3`,
 *   `P1 / 8`, and animated Sector Split toast (`-0.245s ▼` / `+0.180s ▲` — never color-only).
 * - Bottom-Right Speedometer Pill: Crisp `KM/H`, active `GEAR` badge, and a `3px` precision RPM bar
 *   transitioning neutral ink (`#F5F5F7`) -> amber (`#FF9F0A`) -> red (`#FF3B30`) at shift point.
 * - Top-Left Compact Minimap: Clean monochrome SVG circuit outline showing live player dot + rival/AI dots.
 * - Top-Right Action Pills: Instant Restart (`R`), Camera (`C`), Racing Line (`L`), Garage,
 *   Pause (`Esc`), and dev Telemetry toggle (`F3`).
 * - Frosted Victory Results Sheet hovering over the slow-orbiting car with sector breakdown table,
 *   monochrome medal award badge, and 1-tap `Restart (R)` / `Next Circuit` / `Lobby`.
 */

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  ArrowRight,
  Camera,
  Compass,
  Flag,
  LayoutGrid,
  LogOut,
  Palette,
  Pause,
  RotateCcw,
  Route,
  Smartphone,
  Zap,
} from 'lucide-react';
import type { TrackRaceStateMessage } from '../../../shared/protocol.ts';
import {
  TRACK_REGISTRY,
  type TrackRegistryEntry,
} from '../../../shared/trackRegistry.ts';
import {
  CAMERA_PRESET_LABELS,
  type TouchControlAction,
  type TrackCameraPreset,
} from '../engine/index.ts';
import {
  formatDelta,
  formatLapTime,
  formatSectorDeltaMs,
  getMedalForTime,
  getNextTargetMedal,
} from '../race/index.ts';

export interface HudTelemetrySnapshot {
  readonly speedKmh: number;
  readonly gear: number;
  readonly rpm: number;
  readonly boostCharge: number;
  readonly boosting: boolean;
  readonly lap: number;
  readonly totalLaps: number;
  readonly lapElapsedMs: number;
  readonly raceElapsedMs: number;
  readonly personalBestMs: number | null;
  readonly pbDeltaMs: number | null;
  readonly sectorsMs: readonly [number | null, number | null, number | null];
  readonly bestSectorsMs: readonly [number | null, number | null, number | null];
  readonly sectorDeltasMs: readonly [number | null, number | null, number | null];
  readonly sectorIsPb: readonly [boolean, boolean, boolean];
  readonly latestSectorSplit: {
    readonly sectorNumber: 1 | 2 | 3;
    readonly splitMs: number;
    readonly deltaMs: number | null;
    readonly expiresAtMs: number;
  } | null;
  readonly pbEligible: boolean;
  readonly wrongWay: boolean;
  readonly activeGhostCount: number;
  readonly nextCornerName: string | null;
  readonly nextCornerDistM: number | null;
  readonly nextCornerSpeedKmh: number | null;
  readonly positionRank: number;
  readonly totalRacers: number;
  readonly penaltyMs: number;
  readonly finished: boolean;
  readonly finishTimeMs: number | null;
  readonly startPhase: 'flyover' | 'lights' | 'racing';
  readonly redLightsLit: number;
  readonly greenLights: boolean;
  readonly reactionMs: number | null;
  readonly jumpStartPenalty: boolean;
  readonly minimapDots: readonly {
    x: number;
    y: number;
    color: string;
    isSelf: boolean;
  }[];
}

export const INITIAL_HUD_TELEMETRY_SNAPSHOT: HudTelemetrySnapshot = {
  speedKmh: 0,
  gear: 1,
  rpm: 4000,
  boostCharge: 1,
  boosting: false,
  lap: 1,
  totalLaps: 3,
  lapElapsedMs: 0,
  raceElapsedMs: 0,
  personalBestMs: null,
  pbDeltaMs: null,
  sectorsMs: [null, null, null],
  bestSectorsMs: [null, null, null],
  sectorDeltasMs: [null, null, null],
  sectorIsPb: [false, false, false],
  latestSectorSplit: null,
  pbEligible: true,
  wrongWay: false,
  activeGhostCount: 0,
  nextCornerName: null,
  nextCornerDistM: null,
  nextCornerSpeedKmh: null,
  positionRank: 1,
  totalRacers: 1,
  penaltyMs: 0,
  finished: false,
  finishTimeMs: null,
  startPhase: 'flyover',
  redLightsLit: 0,
  greenLights: false,
  reactionMs: null,
  jumpStartPenalty: false,
  minimapDots: [],
};

export interface HudTelemetryStore {
  getSnapshot: () => HudTelemetrySnapshot;
  publish: (next: HudTelemetrySnapshot) => void;
  subscribe: (listener: () => void) => () => void;
}

/**
 * Lightweight external store for 15–20 Hz HUD telemetry updates so the parent
 * `TrackGame` WebGL host component has zero React re-renders per frame.
 */
export function createHudTelemetryStore(
  initial: HudTelemetrySnapshot = INITIAL_HUD_TELEMETRY_SNAPSHOT
): HudTelemetryStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    publish: (next: HudTelemetrySnapshot) => {
      state = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type RpmBarZone = 'neutral' | 'amber' | 'red';

export interface RpmBarState {
  readonly ratio: number;
  readonly zone: RpmBarZone;
  readonly colorHex: string;
  readonly shiftPointActive: boolean;
}

/**
 * Pure helper computing the `3px` precision RPM bar fill ratio (`0..1`) and color transition:
 * - Neutral ink (`#F5F5F7`) below `10,800 RPM`
 * - Amber (`#FF9F0A`) between `10,800` and `12,900 RPM`
 * - Shift-point red (`#FF3B30`) at or above `12,900 RPM`
 */
export function computeRpmBarState(rpm: number): RpmBarState {
  const safeRpm = Number.isFinite(rpm) ? Math.max(4000, Math.min(14500, rpm)) : 4000;
  const ratio = Math.max(0, Math.min(1, (safeRpm - 4000) / (14500 - 4000)));
  if (safeRpm >= 12900) {
    return {
      ratio,
      zone: 'red',
      colorHex: '#FF3B30',
      shiftPointActive: true,
    };
  }
  if (safeRpm >= 10800) {
    return {
      ratio,
      zone: 'amber',
      colorHex: '#FF9F0A',
      shiftPointActive: false,
    };
  }
  return {
    ratio,
    zone: 'neutral',
    colorHex: '#F5F5F7',
    shiftPointActive: false,
  };
}

/**
 * Pure helper formatting a sector split delta with a mandatory directional symbol (`▼` / `▲`)
 * so delta timing is never communicated by color alone.
 */
export function formatSectorSplitToast(
  sectorNumber: 1 | 2 | 3,
  splitMs: number,
  deltaMs: number | null
): {
  readonly label: string;
  readonly deltaText: string | null;
  readonly isFasterOrEqual: boolean;
} {
  const splitSec = `${(Math.max(0, splitMs) / 1000).toFixed(3)}s`;
  if (deltaMs === null || !Number.isFinite(deltaMs)) {
    return {
      label: `S${sectorNumber} ${splitSec}`,
      deltaText: null,
      isFasterOrEqual: true,
    };
  }
  const isFasterOrEqual = deltaMs <= 0;
  const arrow = isFasterOrEqual ? '▼' : '▲';
  return {
    label: `S${sectorNumber} ${splitSec}`,
    deltaText: `${formatSectorDeltaMs(deltaMs)} ${arrow}`,
    isFasterOrEqual,
  };
}

export type TrackBiomeFilterGroup =
  | 'all'
  | 'alpine'
  | 'desert_coastal'
  | 'nordic'
  | 'twilight';

export const TRACK_BIOME_FILTER_TABS: readonly {
  readonly id: TrackBiomeFilterGroup;
  readonly label: string;
}[] = [
  { id: 'all', label: 'All (12)' },
  { id: 'alpine', label: 'Alpine' },
  { id: 'desert_coastal', label: 'Desert / Coastal' },
  { id: 'nordic', label: 'Nordic' },
  { id: 'twilight', label: 'Twilight' },
];

/**
 * Pure helper mapping any `TrackRegistryEntry['biome']` to one of the 4 Phase 9 Studio Glass biome groups.
 */
export function getTrackBiomeGroup(
  biome: TrackRegistryEntry['biome']
): Exclude<TrackBiomeFilterGroup, 'all'> {
  switch (biome) {
    case 'alpine':
    case 'forest':
      return 'alpine';
    case 'desert':
    case 'coastal':
      return 'desert_coastal';
    case 'nordic':
      return 'nordic';
    case 'twilight':
    case 'urban':
      return 'twilight';
  }
}

/**
 * Filters the 12-circuit calendar by biome group (`all`, `alpine`, `desert_coastal`, `nordic`, `twilight`).
 */
export function filterTracksByBiomeGroup(
  tracks: readonly TrackRegistryEntry[],
  group: TrackBiomeFilterGroup
): readonly TrackRegistryEntry[] {
  if (group === 'all') return tracks;
  return tracks.filter((t) => getTrackBiomeGroup(t.biome) === group);
}

/**
 * Returns the next circuit ID in the 12-circuit calendar (wrapping around after the 12th circuit).
 */
export function getNextCircuitId(currentTrackId: string): string {
  const idx = TRACK_REGISTRY.findIndex((t) => t.id === currentTrackId);
  if (idx === -1) return TRACK_REGISTRY[0].id;
  return TRACK_REGISTRY[(idx + 1) % TRACK_REGISTRY.length].id;
}

/**
 * Monochrome Studio Glass SVG medal emblem (zero emoji icons).
 */
export const MonochromeMedalBadge: React.FC<{
  readonly tier: 'author' | 'gold' | 'silver' | 'bronze' | 'none';
  readonly label: string;
}> = ({ tier, label }) => {
  if (tier === 'none') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--studio-ink-2)]">
        <span>NO MEDAL</span>
      </span>
    );
  }
  const isTopTier = tier === 'author' || tier === 'gold';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[7px] border text-[11px] font-mono font-semibold tracking-tight ${
        isTopTier
          ? 'bg-[var(--studio-ink)] text-[var(--studio-canvas)] border-[var(--studio-ink)]'
          : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)] border-[var(--studio-hairline)]'
      }`}
    >
      <svg
        viewBox="0 0 12 12"
        className="w-3 h-3 shrink-0"
        fill="none"
        aria-hidden="true"
      >
        <polygon
          points="6,1 10.5,6 6,11 1.5,6"
          stroke="currentColor"
          strokeWidth="1.4"
          fill={tier === 'author' ? 'currentColor' : 'none'}
        />
        {(tier === 'gold' || tier === 'author') && (
          <circle cx="6" cy="6" r="1.6" fill="currentColor" />
        )}
      </svg>
      <span>{label}</span>
    </span>
  );
};

export interface RaceHUDProps {
  readonly store: HudTelemetryStore;
  readonly trackMeta: TrackRegistryEntry;
  readonly minimapSvgPath: string;
  readonly cameraPreset: TrackCameraPreset;
  readonly cameraToastLabel: string | null;
  readonly racingLineEnabled: boolean;
  readonly showTelemetry: boolean;
  readonly isMultiplayer: boolean;
  readonly sessionMinutes: 3 | 5;
  readonly trackRaceState: TrackRaceStateMessage | null;
  readonly estimatedServerTimeMs?: number;
  readonly selfPlayerId: string;
  readonly spectatingRivalName: string | null;
  readonly isTouchDevice: boolean;
  readonly isMobilePortrait: boolean;
  readonly tiltEnabled: boolean;
  readonly paused: boolean;
  readonly onInstantRestart: () => void;
  readonly onCycleCamera: () => void;
  readonly onToggleRacingLine: () => void;
  readonly onOpenGarage?: () => void;
  readonly onOpenPause: () => void;
  readonly onOpenTrackBrowser: () => void;
  readonly onToggleTelemetry: () => void;
  readonly onSkipFlyover: () => void;
  readonly onNextCircuit: (nextTrackId: string) => void;
  readonly onExitTrack: () => void;
  readonly onTouchPointerDown: (pointerId: number, action: TouchControlAction) => void;
  readonly onTouchPointerUp: (pointerId: number) => void;
  readonly onToggleTilt: () => void;
}

export const RaceHUD: React.FC<RaceHUDProps> = ({
  store,
  trackMeta,
  minimapSvgPath,
  cameraPreset,
  cameraToastLabel,
  racingLineEnabled,
  showTelemetry,
  isMultiplayer,
  sessionMinutes,
  trackRaceState,
  estimatedServerTimeMs,
  selfPlayerId,
  spectatingRivalName,
  isTouchDevice,
  isMobilePortrait,
  tiltEnabled,
  paused,
  onInstantRestart,
  onCycleCamera,
  onToggleRacingLine,
  onOpenGarage,
  onOpenPause,
  onOpenTrackBrowser,
  onToggleTelemetry,
  onSkipFlyover,
  onNextCircuit,
  onExitTrack,
  onTouchPointerDown,
  onTouchPointerUp,
  onToggleTilt,
}) => {
  const hud = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  useEffect(() => {
    if (!isMobilePortrait) {
      setPortraitDismissed(false);
    }
  }, [isMobilePortrait]);

  const rpmState = useMemo(() => computeRpmBarState(hud.rpm), [hud.rpm]);

  const activeSplitToast = useMemo(() => {
    if (!hud.latestSectorSplit) return null;
    return formatSectorSplitToast(
      hud.latestSectorSplit.sectorNumber,
      hud.latestSectorSplit.splitMs,
      hud.latestSectorSplit.deltaMs
    );
  }, [hud.latestSectorSplit]);

  const medalEarned = useMemo(
    () =>
      getMedalForTime(
        hud.personalBestMs ?? hud.finishTimeMs,
        trackMeta.medalsMs
      ),
    [hud.personalBestMs, hud.finishTimeMs, trackMeta.medalsMs]
  );

  const nextTargetMedal = useMemo(
    () =>
      getNextTargetMedal(
        hud.personalBestMs ?? hud.finishTimeMs,
        trackMeta.medalsMs
      ),
    [hud.personalBestMs, hud.finishTimeMs, trackMeta.medalsMs]
  );

  const bindTouchControl = (action: TouchControlAction) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic pointer tests
      }
      onTouchPointerDown(e.pointerId, action);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      onTouchPointerUp(e.pointerId);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      onTouchPointerUp(e.pointerId);
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      onTouchPointerUp(e.pointerId);
    },
  });

  const nextCircuitId = useMemo(
    () => getNextCircuitId(trackMeta.id),
    [trackMeta.id]
  );
  const nextCircuitEntry = useMemo(
    () => TRACK_REGISTRY.find((t) => t.id === nextCircuitId) ?? TRACK_REGISTRY[0],
    [nextCircuitId]
  );

  return (
    <>
      {/* TOP-LEFT: Compact Monochrome SVG Circuit Minimap + Sector Splits + Multiplayer Tower */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none flex flex-col gap-1.5">
        <div className="flex items-start gap-2">
          {/* Compact Monochrome SVG Circuit Outline Minimap */}
          <div
            aria-label={`${trackMeta.name} Minimap`}
            className="rounded-[14px] bg-[#14161C]/90 border border-white/14 p-1.5 w-[84px] h-[84px] sm:w-[92px] sm:h-[92px] shrink-0 flex items-center justify-center"
          >
            <svg viewBox="0 0 100 100" className="w-full h-full">
              <path
                d={minimapSvgPath}
                fill="none"
                stroke="#F5F5F7"
                strokeOpacity="0.28"
                strokeWidth="3.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {hud.minimapDots.map((d, idx) => (
                <circle
                  key={idx}
                  cx={d.x}
                  cy={d.y}
                  r={d.isSelf ? 4.4 : 3.0}
                  fill={d.isSelf ? '#F5F5F7' : d.color}
                  stroke="#14161C"
                  strokeWidth="1.3"
                />
              ))}
            </svg>
          </div>

          {/* Live FIA Sector 1/2/3 Splits + PB Status */}
          <div className="hidden sm:flex flex-col gap-1 text-[10px] font-mono tabular-nums">
            <div className="flex items-center gap-1">
              {([0, 1, 2] as const).map((sIdx) => {
                const val = hud.sectorsMs[sIdx];
                const delta = hud.sectorDeltasMs[sIdx];
                const isPb = hud.sectorIsPb[sIdx];
                return (
                  <div
                    key={sIdx}
                    className={`px-2 py-0.5 rounded-[7px] bg-[#14161C]/90 border text-[#E5E5EA] flex items-center gap-1 ${
                      isPb ? 'border-[#F5F5F7]/70' : 'border-white/12'
                    }`}
                  >
                    <span className={isPb ? 'text-[#F5F5F7] font-semibold' : 'text-[#8E8E93]'}>
                      S{sIdx + 1}
                    </span>
                    <span>
                      {val !== null ? `${(val / 1000).toFixed(3)}s` : '—'}
                    </span>
                    {delta !== null && (
                      <span
                        className={
                          delta <= 0
                            ? 'text-[#34C759] font-semibold'
                            : 'text-[#FF453A] font-semibold'
                        }
                      >
                        {formatSectorDeltaMs(delta)} {delta <= 0 ? '▼' : '▲'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-[#A1A1A6]">
              <span>PB {formatLapTime(hud.personalBestMs)}</span>
              {hud.pbDeltaMs !== null && (
                <span
                  className={
                    hud.pbDeltaMs <= 0
                      ? 'text-[#34C759] font-semibold'
                      : 'text-[#FF453A] font-semibold'
                  }
                >
                  {formatDelta(hud.pbDeltaMs)} {hud.pbDeltaMs <= 0 ? '▼' : '▲'}
                </span>
              )}
              {!hud.pbEligible && (
                <span className="text-[#FF9F0A] font-medium">
                  · Respawned (No PB)
                </span>
              )}
              {hud.penaltyMs > 0 && (
                <span className="text-[#FF453A] font-semibold">
                  · +{(hud.penaltyMs / 1000).toFixed(1)}s PEN
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Live Multiplayer Position Tower & TIME_ATTACK_LIVE Countdown / KNOCKOUT Banner */}
        {isMultiplayer && trackRaceState && (
          <div className="rounded-[12px] bg-[#14161C]/90 border border-white/12 px-3 py-2 text-[#F5F5F7] flex flex-col gap-1.5 min-w-[196px] tabular-nums">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#A1A1A6]">
              <span>
                {trackRaceState.mode === 'TIME_ATTACK_LIVE'
                  ? `Time Attack (${sessionMinutes}m)`
                  : trackRaceState.mode === 'KNOCKOUT'
                    ? 'Knockout Elimination'
                    : 'Grand Prix Live'}
              </span>
              {trackRaceState.mode === 'TIME_ATTACK_LIVE' &&
                trackRaceState.sessionEndsAtMs !== null && (
                  <span className="font-mono text-[#F5F5F7]">
                    {formatLapTime(
                      Math.max(
                        0,
                        trackRaceState.sessionEndsAtMs -
                          (estimatedServerTimeMs ?? Date.now())
                      )
                    )}
                  </span>
                )}
            </div>
            <div className="flex flex-col gap-1">
              {trackRaceState.standings.slice(0, 6).map((s) => (
                <div
                  key={s.playerId}
                  className={`flex items-center justify-between text-[11px] ${
                    s.eliminated
                      ? 'text-[#8E8E93] line-through'
                      : s.playerId === selfPlayerId
                        ? 'text-[#F5F5F7] font-semibold'
                        : 'text-[#E5E5EA]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="font-mono w-5 text-[#A1A1A6]">
                      P{s.position}
                    </span>
                    <span className="truncate max-w-[100px]">
                      {s.displayName}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-[#A1A1A6]">
                    {s.eliminated
                      ? 'OUT'
                      : trackRaceState.mode === 'TIME_ATTACK_LIVE'
                        ? s.bestLapMs !== null
                          ? formatLapTime(s.bestLapMs)
                          : 'No Lap'
                        : `L${s.lap}`}
                  </span>
                </div>
              ))}
            </div>
            {trackRaceState.knockoutBanner && (
              <div className="text-[10px] font-medium text-[#FF9F0A] border-t border-white/10 pt-1">
                Eliminated Lap {trackRaceState.knockoutBanner.lap}:{' '}
                {trackRaceState.knockoutBanner.eliminatedDisplayName}
              </div>
            )}
          </div>
        )}
      </div>

      {/* TOP-CENTER FROSTED PILL: MM:SS.mmm · Lap X / 3 · P1 / 8 + Animated Sector Split Toast */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1.5 pointer-events-none">
        <div className="rounded-[14px] bg-[#14161C]/90 border border-white/14 px-4 py-2 text-[#F5F5F7] flex items-center gap-3 tabular-nums shadow-sm">
          {/* MM:SS.mmm Exact Millisecond Lap Timer */}
          <span
            data-testid="hud-lap-timer"
            className="text-base sm:text-lg font-mono font-semibold tracking-tight leading-none"
          >
            {formatLapTime(hud.lapElapsedMs)}
          </span>

          <div className="h-4 w-px bg-white/15" aria-hidden="true" />

          {/* Lap X / 3 */}
          <div className="flex items-baseline gap-1 text-xs font-medium whitespace-nowrap">
            <span className="text-[#A1A1A6]">Lap</span>
            <span className="font-mono font-semibold text-[#F5F5F7]">
              {hud.lap} / {hud.totalLaps}
            </span>
          </div>

          <div className="h-4 w-px bg-white/15" aria-hidden="true" />

          {/* P1 / 8 Position */}
          <div className="flex items-baseline gap-1 text-xs font-medium whitespace-nowrap">
            <span className="font-mono font-semibold text-[#F5F5F7]">
              P{hud.positionRank}
            </span>
            <span className="font-mono text-[#A1A1A6]">
              / {hud.totalRacers}
            </span>
          </div>
        </div>

        {/* Animated Sector Split Toast (-0.245s ▼ / +0.180s ▲ — never color-only) */}
        {activeSplitToast && (
          <div
            data-testid="hud-sector-split-toast"
            className="rounded-[10px] bg-[#14161C]/94 border border-white/16 px-3 py-1 text-xs font-mono tabular-nums text-[#F5F5F7] flex items-center gap-2 transition-opacity duration-150"
          >
            <span className="text-[#A1A1A6]">{activeSplitToast.label}</span>
            {activeSplitToast.deltaText && (
              <span
                className={
                  activeSplitToast.isFasterOrEqual
                    ? 'text-[#34C759] font-semibold'
                    : 'text-[#FF453A] font-semibold'
                }
              >
                {activeSplitToast.deltaText}
              </span>
            )}
          </div>
        )}

        {spectatingRivalName && (
          <div className="rounded-[12px] bg-[#14161C]/92 border border-white/18 px-3.5 py-1.5 text-[#F5F5F7] text-xs font-medium flex items-center gap-2">
            <Camera className="w-3.5 h-3.5 text-[#007AFF]" strokeWidth={1.75} />
            <span>Eliminated · Live Spectator Cam ({spectatingRivalName})</span>
          </div>
        )}

        {hud.wrongWay && (
          <div className="rounded-[12px] bg-[#FF3B30] border border-white/25 px-4 py-1.5 text-white text-xs font-semibold tracking-wide uppercase">
            Wrong Way · Press Backspace to Respawn
          </div>
        )}

        {hud.startPhase === 'flyover' && (
          <button
            type="button"
            onClick={onSkipFlyover}
            className="pointer-events-auto rounded-[12px] bg-[#14161C]/92 border border-white/16 px-4 py-1.5 text-[#F5F5F7] text-xs font-medium flex items-center gap-2 hover:bg-[#1E2129] transition-colors"
          >
            <Flag className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{trackMeta.name}</span>
            <span className="text-[#8E8E93]">·</span>
            <span className="text-[#A1A1A6]">Skip Flyover (Space)</span>
          </button>
        )}

        {(hud.startPhase === 'lights' || hud.greenLights) && (
          <div className="rounded-[14px] bg-[#14161C]/94 border border-white/15 px-4 py-2 flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-2.5">
              {[0, 1, 2, 3, 4].map((idx) => {
                const isRed = !hud.greenLights && idx < hud.redLightsLit;
                return (
                  <div
                    key={idx}
                    className="w-4 h-4 sm:w-5 sm:h-5 rounded-full border border-white/15 transition-colors duration-100"
                    style={{
                      backgroundColor: hud.greenLights
                        ? '#34C759'
                        : isRed
                          ? '#FF3B30'
                          : '#26282E',
                    }}
                  />
                );
              })}
            </div>
            <div className="text-[11px] font-medium text-[#E5E5EA] tabular-nums">
              {hud.greenLights
                ? hud.reactionMs !== null
                  ? `Lights Out · Reaction ${hud.reactionMs} ms`
                  : 'Lights Out — Go!'
                : hud.jumpStartPenalty
                  ? 'Jump Start (+3.0 s penalty)'
                  : 'Hold for Lights Out'}
            </div>
          </div>
        )}

        {hud.startPhase === 'racing' &&
          !hud.greenLights &&
          !hud.wrongWay &&
          !activeSplitToast &&
          hud.nextCornerName &&
          hud.nextCornerDistM !== null && (
            <div className="rounded-[10px] bg-[#14161C]/86 border border-white/10 px-3 py-1 text-[11px] text-[#E5E5EA] tabular-nums flex items-center gap-2">
              <span className="font-mono font-semibold text-[#F5F5F7]">
                {hud.nextCornerDistM}m
              </span>
              <span className="text-[#8E8E93]">·</span>
              <span className="font-medium truncate max-w-[140px]">
                {hud.nextCornerName}
              </span>
              {hud.nextCornerSpeedKmh !== null && (
                <>
                  <span className="text-[#8E8E93]">·</span>
                  <span className="font-mono text-[#A1A1A6]">
                    {hud.nextCornerSpeedKmh} km/h
                  </span>
                </>
              )}
            </div>
          )}
      </div>

      {/* TOP-RIGHT ACTION PILLS: Instant Restart (R), Camera (C), Racing Line (L), Circuits, Garage, Telemetry (F3), Pause (Esc) */}
      <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-1.5">
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={onInstantRestart}
            aria-label="Instant Restart (R)"
            title="Instant Restart (R)"
            className="min-h-[38px] px-2.5 rounded-[11px] bg-[#14161C]/90 border border-white/14 text-[#F5F5F7] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#22252E] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden lg:inline">Restart</span>
            <span className="font-mono text-[10px] text-[#A1A1A6]">R</span>
          </button>

          <button
            type="button"
            onClick={onCycleCamera}
            aria-label="Camera (C)"
            title={`Camera: ${CAMERA_PRESET_LABELS[hud.finished ? 'victory' : cameraPreset]} (C)`}
            className="min-h-[38px] px-2.5 rounded-[11px] bg-[#14161C]/90 border border-white/14 text-[#F5F5F7] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#22252E] transition-colors whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden lg:inline">Camera</span>
            <span className="font-mono text-[10px] text-[#A1A1A6]">C</span>
          </button>

          <button
            type="button"
            onClick={onToggleRacingLine}
            aria-label="Racing Line (L)"
            title="Toggle 3D Racing-Line Coach (L)"
            className={`min-h-[38px] px-2.5 rounded-[11px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              racingLineEnabled
                ? 'bg-[#F5F5F7] text-[#14161C] border-[#F5F5F7]'
                : 'bg-[#14161C]/90 text-[#F5F5F7] border-white/14 hover:bg-[#22252E]'
            }`}
          >
            <Route className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden xl:inline">Line</span>
            <span
              className={`font-mono text-[10px] ${
                racingLineEnabled ? 'text-[#14161C]/75' : 'text-[#A1A1A6]'
              }`}
            >
              L
            </span>
          </button>

          {!isMultiplayer && (
            <button
              type="button"
              onClick={onOpenTrackBrowser}
              aria-label="Track Browser"
              title="Browse 12 Circuits by Biome"
              className="min-h-[38px] px-2.5 rounded-[11px] bg-[#14161C]/90 border border-white/14 text-[#F5F5F7] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#22252E] transition-colors whitespace-nowrap"
            >
              <LayoutGrid className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span className="hidden md:inline">Circuits</span>
            </button>
          )}

          {onOpenGarage && !isMultiplayer && (
            <button
              type="button"
              onClick={onOpenGarage}
              aria-label="Garage"
              title="Open F1 Photo-Studio Garage"
              className="min-h-[38px] px-2.5 rounded-[11px] bg-[#14161C]/90 border border-white/14 text-[#F5F5F7] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#22252E] transition-colors whitespace-nowrap"
            >
              <Palette className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span className="hidden md:inline">Garage</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTelemetry}
            aria-label="Telemetry (F3)"
            title="Toggle Live Handling Lab & Telemetry (F3)"
            className={`min-h-[38px] px-2.5 rounded-[11px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showTelemetry
                ? 'bg-[#F5F5F7] text-[#14161C] border-[#F5F5F7]'
                : 'bg-[#14161C]/90 text-[#F5F5F7] border-white/14 hover:bg-[#22252E]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span
              className={`font-mono text-[10px] ${
                showTelemetry ? 'text-[#14161C]/75' : 'text-[#A1A1A6]'
              }`}
            >
              F3
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenPause}
            aria-label="Pause (Esc)"
            title="Pause & Settings (Esc)"
            className="min-h-[38px] px-2.5 rounded-[11px] bg-[#14161C]/90 border border-white/14 text-[#F5F5F7] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#22252E] transition-colors whitespace-nowrap"
          >
            <Pause className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden lg:inline">Pause</span>
            <span className="font-mono text-[10px] text-[#A1A1A6]">Esc</span>
          </button>
        </div>

        {/* Momentary Camera Preset Toast */}
        {cameraToastLabel && (
          <div className="pointer-events-none rounded-[10px] bg-[#14161C]/92 border border-white/14 px-2.5 py-1 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5">
            <Camera className="w-3 h-3 text-[#A1A1A6]" strokeWidth={1.75} />
            <span>{cameraToastLabel}</span>
          </div>
        )}
      </div>

      {/* BOTTOM-RIGHT SPEEDOMETER PILL: Crisp KM/H, active GEAR badge, and 3px precision RPM bar (neutral ink -> amber -> red at shift point) */}
      <div
        data-testid="hud-speedometer-pill"
        className={`absolute right-3 z-10 pointer-events-none rounded-[16px] bg-[#14161C]/92 border border-white/14 px-4 py-2.5 text-[#F5F5F7] flex flex-col gap-2 min-w-[172px] tabular-nums ${
          isTouchDevice && !paused && !hud.finished ? 'bottom-24' : 'bottom-3'
        }`}
      >
        {/* 3px Precision RPM Bar transitioning neutral ink (#F5F5F7) -> amber (#FF9F0A) -> red (#FF3B30) at shift point */}
        <div className="w-full h-[3px] rounded-full bg-white/15 overflow-hidden">
          <div
            data-testid="hud-rpm-bar"
            className="h-full transition-all duration-75"
            style={{
              width: `${Math.round(rpmState.ratio * 100)}%`,
              backgroundColor: rpmState.colorHex,
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="hud-speed-kmh"
              className="text-3xl font-mono font-semibold tracking-[-0.04em] leading-none"
            >
              {hud.speedKmh}
            </span>
            <span className="text-[11px] font-medium text-[#A1A1A6]">KM/H</span>
          </div>

          {/* Active GEAR Badge */}
          <div
            data-testid="hud-gear-badge"
            className={`px-2.5 py-1 rounded-[9px] border font-mono text-sm font-semibold leading-none flex items-center gap-1 ${
              rpmState.shiftPointActive
                ? 'bg-[#FF3B30] text-white border-[#FF3B30]'
                : 'bg-white/10 text-[#F5F5F7] border-white/14'
            }`}
          >
            <span className="text-[10px] text-[#A1A1A6] font-normal">G</span>
            <span>{hud.gear}</span>
          </div>
        </div>

        {/* Subtle DRS / Boost Charge Strip */}
        <div className="flex items-center gap-2">
          <Zap
            className={`w-3 h-3 shrink-0 ${
              hud.boosting ? 'text-[#34C759]' : 'text-[#A1A1A6]'
            }`}
            strokeWidth={1.75}
          />
          <div className="flex-1 h-[3px] rounded-full bg-white/14 overflow-hidden">
            <div
              className="h-full transition-all duration-75"
              style={{
                width: `${Math.round(hud.boostCharge * 100)}%`,
                backgroundColor: hud.boosting ? '#34C759' : '#F5F5F7',
              }}
            />
          </div>
          <span className="text-[10px] font-mono text-[#A1A1A6]">DRS</span>
        </div>
      </div>

      {/* MOBILE LANDSCAPE MULTI-TOUCH PEDALS & STEERING (>= 56px tactile pads + optional Tilt toggle) */}
      {isTouchDevice && !paused && !hud.finished && (
        <>
          {/* Left-Thumb Steering Pads (>= 56px hitboxes) + Optional Tilt Toggle */}
          <div
            className="absolute bottom-3 left-3 z-20 flex flex-col gap-2 select-none"
            style={{
              paddingLeft: 'env(safe-area-inset-left)',
            }}
          >
            <button
              type="button"
              onClick={onToggleTilt}
              aria-pressed={tiltEnabled}
              className={`min-h-[36px] px-3 rounded-[10px] border text-xs font-medium inline-flex items-center gap-1.5 touch-none ${
                tiltEnabled
                  ? 'bg-[#F5F5F7] text-[#14161C] border-[#F5F5F7]'
                  : 'bg-[#14161C]/88 text-[#F5F5F7] border-white/16'
              }`}
            >
              <Compass className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{tiltEnabled ? 'Tilt Steer: On' : 'Tilt Steer: Off'}</span>
            </button>

            {!tiltEnabled && (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  {...bindTouchControl('left')}
                  aria-label="Steer Left"
                  className="min-w-[68px] min-h-[60px] rounded-[16px] bg-[#14161C]/88 border border-white/18 text-[#F5F5F7] text-sm font-semibold active:bg-white/25 touch-none select-none"
                >
                  Left
                </button>
                <button
                  type="button"
                  {...bindTouchControl('right')}
                  aria-label="Steer Right"
                  className="min-w-[68px] min-h-[60px] rounded-[16px] bg-[#14161C]/88 border border-white/18 text-[#F5F5F7] text-sm font-semibold active:bg-white/25 touch-none select-none"
                >
                  Right
                </button>
              </div>
            )}
          </div>

          {/* Right-Thumb Brake / DRS / Throttle Pedals (>= 56px hitboxes) */}
          <div
            className="absolute bottom-3 right-3 z-20 flex items-center gap-2.5 select-none"
            style={{
              paddingRight: 'env(safe-area-inset-right)',
            }}
          >
            <button
              type="button"
              {...bindTouchControl('brake')}
              aria-label="Brake"
              className="min-w-[64px] min-h-[60px] rounded-[16px] bg-[#FF3B30]/88 border border-white/20 text-white text-xs font-semibold active:bg-[#FF3B30] touch-none select-none"
            >
              Brake
            </button>
            <button
              type="button"
              {...bindTouchControl('boost')}
              aria-label="DRS Boost"
              className="min-w-[58px] min-h-[60px] rounded-[16px] bg-[#14161C]/88 border border-white/18 text-[#F5F5F7] text-xs font-semibold active:bg-white/25 touch-none select-none"
            >
              DRS
            </button>
            <button
              type="button"
              {...bindTouchControl('throttle')}
              aria-label="Throttle"
              className="min-w-[72px] min-h-[60px] rounded-[16px] bg-[#F5F5F7]/94 text-[#14161C] text-sm font-semibold active:bg-white touch-none select-none"
            >
              Throttle
            </button>
          </div>
        </>
      )}

      {/* CALM PORTRAIT ROTATE PROMPT WHEN PHONE IS HELD VERTICALLY */}
      {isMobilePortrait && !portraitDismissed && (
        <div
          data-testid="mobile-portrait-prompt"
          className="absolute inset-0 z-50 bg-[#14161C]/94 text-[#F5F5F7] flex flex-col items-center justify-center p-6 text-center"
        >
          <div className="w-12 h-12 rounded-[14px] bg-white/10 border border-white/15 flex items-center justify-center mb-3">
            <Smartphone className="w-6 h-6 rotate-90 text-[#F5F5F7]" strokeWidth={1.75} />
          </div>
          <h3 className="text-base font-semibold tracking-tight">
            Rotate to Landscape for Racing
          </h3>
          <p className="text-xs text-[#A1A1A6] max-w-xs mt-1">
            Studio Track is designed for two-thumb landscape ergonomics with dedicated steering and pedal zones.
          </p>
          <button
            type="button"
            onClick={() => setPortraitDismissed(true)}
            className="mt-4 min-h-[40px] px-4 rounded-[10px] bg-white/12 border border-white/16 text-xs font-medium text-[#F5F5F7] hover:bg-white/18 transition-colors"
          >
            Continue in Portrait
          </button>
        </div>
      )}

      {/* FROSTED VICTORY RESULTS SHEET HOVERING OVER THE SLOW-ORBITING CAR */}
      {hud.finished && !paused && (
        <div
          data-testid="victory-results-sheet"
          className="absolute inset-0 z-30 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-lg rounded-[24px] bg-[var(--studio-surface)]/95 border border-[var(--studio-hairline)] p-6 flex flex-col gap-4 text-[var(--studio-ink)] shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-[var(--studio-ink-2)]">
                  Checkered Flag · {trackMeta.name}
                </div>
                <h2 className="text-2xl font-semibold tracking-[-0.03em] mt-0.5">
                  {hud.totalRacers > 1
                    ? `Finished P${hud.positionRank} of ${hud.totalRacers}`
                    : 'Session Complete'}
                </h2>
              </div>
              <MonochromeMedalBadge
                tier={medalEarned ? medalEarned.tier : 'none'}
                label={medalEarned ? medalEarned.label : 'Completed'}
              />
            </div>

            {/* Summary KPI Row */}
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-[14px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] tabular-nums">
              <div>
                <div className="text-[11px] text-[var(--studio-ink-2)]">
                  Total Race Time
                </div>
                <div className="text-lg font-mono font-semibold">
                  {formatLapTime(hud.finishTimeMs)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--studio-ink-2)]">
                  Personal Best Lap
                </div>
                <div className="text-lg font-mono font-semibold">
                  {formatLapTime(hud.personalBestMs)}
                </div>
              </div>
            </div>

            {/* FIA Sector Breakdown Table */}
            <div className="rounded-[14px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] overflow-hidden">
              <div className="grid grid-cols-4 px-3.5 py-2 text-[11px] font-medium text-[var(--studio-ink-2)] border-b border-[var(--studio-hairline)]">
                <span>Sector</span>
                <span className="text-right">Last Split</span>
                <span className="text-right">Best Split</span>
                <span className="text-right">Delta</span>
              </div>
              {([0, 1, 2] as const).map((sIdx) => {
                const lastSplit = hud.sectorsMs[sIdx];
                const bestSplit = hud.bestSectorsMs[sIdx];
                const delta = hud.sectorDeltasMs[sIdx];
                return (
                  <div
                    key={sIdx}
                    className="grid grid-cols-4 px-3.5 py-2 text-xs font-mono tabular-nums border-b last:border-b-0 border-[var(--studio-hairline)]"
                  >
                    <span className="font-sans font-medium text-[var(--studio-ink)]">
                      Sector {sIdx + 1}
                    </span>
                    <span className="text-right">
                      {lastSplit !== null ? `${(lastSplit / 1000).toFixed(3)}s` : '—'}
                    </span>
                    <span className="text-right text-[var(--studio-ink-2)]">
                      {bestSplit !== null ? `${(bestSplit / 1000).toFixed(3)}s` : '—'}
                    </span>
                    <span
                      className={`text-right font-semibold ${
                        delta === null
                          ? 'text-[var(--studio-ink-2)]'
                          : delta <= 0
                            ? 'text-[#28A745]'
                            : 'text-[#D73A49]'
                      }`}
                    >
                      {delta !== null
                        ? `${formatSectorDeltaMs(delta)} ${delta <= 0 ? '▼' : '▲'}`
                        : '—'}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Next Medal Target Row */}
            {nextTargetMedal && (
              <div className="flex items-center justify-between text-xs px-3.5 py-2 rounded-[12px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] tabular-nums">
                <span className="text-[var(--studio-ink-2)]">
                  Next Target · {nextTargetMedal.tier.toUpperCase()}
                </span>
                <span className="font-mono font-medium">
                  {formatLapTime(nextTargetMedal.targetMs)}
                </span>
              </div>
            )}

            {/* 1-Tap Actions: Restart (R) / Next Circuit / Lobby */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onInstantRestart}
                className="flex-1 min-h-[42px] px-4 rounded-[12px] bg-[var(--studio-ink)] text-[var(--studio-canvas)] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
                <span>Restart (R)</span>
              </button>

              {!isMultiplayer && (
                <button
                  type="button"
                  onClick={() => onNextCircuit(nextCircuitEntry.id)}
                  title={`Next: ${nextCircuitEntry.name}`}
                  className="flex-1 min-h-[42px] px-4 rounded-[12px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:opacity-90 transition-opacity"
                >
                  <span>Next Circuit</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                </button>
              )}

              <button
                type="button"
                onClick={onExitTrack}
                className="min-h-[42px] px-4 rounded-[12px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:opacity-90 transition-opacity"
              >
                <LogOut className="w-4 h-4" strokeWidth={1.75} />
                <span>Lobby</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
