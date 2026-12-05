/**
 * Studio Arcade — Phase 9 12-Circuit Biome-Filterable Track Browser & Carousel
 * (`src/components/TrackCarousel.tsx`).
 *
 * - Grouped and filterable by biome (`All`, `Alpine`, `Desert / Coastal`, `Nordic`, `Twilight`).
 * - Crisp SVG circuit silhouette preview, length (km), difficulty label, PB time, and monochrome medal badge (zero emojis).
 * - Supports both horizontal snap carousel (`layout="carousel"`) and full 12-circuit responsive grid (`layout="grid"`).
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutGrid,
  Mountain,
  Route,
} from 'lucide-react';
import {
  filterTracksByBiomeGroup,
  getMedalForTime,
  TRACK_BIOME_FILTER_TABS,
  TRACK_REGISTRY,
  type TrackBiomeFilterGroup,
  type TrackRegistryEntry,
} from '../shared/trackRegistry.ts';

const CarouselMedalBadge: React.FC<{
  readonly tier: 'author' | 'gold' | 'silver' | 'bronze';
  readonly label: string;
}> = ({ tier, label }) => {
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

export interface TrackCarouselProps {
  readonly selectedTrackId: string;
  readonly onSelectTrack: (trackId: string) => void;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly defaultLayout?: 'carousel' | 'grid';
}

const PB_STORAGE_PREFIX = 'studio-arcade:track:pb-ghost:';
const TRACK_RECORD_STORAGE_PREFIX = 'studio-arcade:track:record-v1:';

function formatShortTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—:—';
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const millis = Math.floor(ms % 1000);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function loadSavedCircuitBestMs(trackId: string): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawV1 = window.localStorage.getItem(
      `${TRACK_RECORD_STORAGE_PREFIX}${trackId}`
    );
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1) as { bestLapMs?: number | null };
      if (
        typeof parsedV1.bestLapMs === 'number' &&
        Number.isFinite(parsedV1.bestLapMs)
      ) {
        return parsedV1.bestLapMs;
      }
    }
    const rawLegacy = window.localStorage.getItem(
      `${PB_STORAGE_PREFIX}${trackId}`
    );
    if (!rawLegacy) return null;
    const parsedLegacy = JSON.parse(rawLegacy) as { lapTimeMs?: number };
    return typeof parsedLegacy.lapTimeMs === 'number' &&
      Number.isFinite(parsedLegacy.lapTimeMs)
      ? parsedLegacy.lapTimeMs
      : null;
  } catch {
    return null;
  }
}

function outlineToSvgPath(
  pts: readonly (readonly [number, number])[]
): string {
  if (pts.length === 0) return '';
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i][0]} ${pts[i][1]}`;
  }
  return `${d} Z`;
}

function getBiomeLabel(biome: TrackRegistryEntry['biome']): string {
  switch (biome) {
    case 'alpine':
      return 'Alpine';
    case 'forest':
      return 'Alpine Parkland';
    case 'coastal':
      return 'Coastal';
    case 'desert':
      return 'Desert';
    case 'nordic':
      return 'Nordic';
    case 'urban':
      return 'Twilight Street';
    case 'twilight':
      return 'Twilight';
    default:
      return 'Circuit';
  }
}

function getTimeLabel(tod: TrackRegistryEntry['timeOfDay']): string {
  switch (tod) {
    case 'morning':
      return 'Morning';
    case 'noon':
      return 'Midday';
    case 'overcast':
      return 'Overcast';
    case 'golden_hour':
      return 'Golden Hour';
    case 'dusk':
      return 'Dusk';
    case 'night':
      return 'Night';
    default:
      return 'Day';
  }
}

export const TrackCarousel: React.FC<TrackCarouselProps> = ({
  selectedTrackId,
  onSelectTrack,
  disabled = false,
  compact = false,
  defaultLayout = 'carousel',
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [biomeFilter, setBiomeFilter] = useState<TrackBiomeFilterGroup>('all');
  const [layoutMode, setLayoutMode] = useState<'carousel' | 'grid'>(
    defaultLayout
  );

  const personalBests = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const track of TRACK_REGISTRY) {
      map[track.id] = loadSavedCircuitBestMs(track.id);
    }
    return map;
  }, [selectedTrackId]);

  const svgPaths = useMemo(() => {
    const map: Record<string, string> = {};
    for (const track of TRACK_REGISTRY) {
      map[track.id] = outlineToSvgPath(track.minimapOutline);
    }
    return map;
  }, []);

  const filteredTracks = useMemo(
    () => filterTracksByBiomeGroup(TRACK_REGISTRY, biomeFilter),
    [biomeFilter]
  );

  const scrollByCards = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * (compact ? 250 : 300), behavior: 'smooth' });
  };

  return (
    <div className="flex flex-col gap-3 w-full">
      {/* Top Filter & Layout Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Biome Segmented Filter Tabs (Alpine, Desert/Coastal, Nordic, Twilight) */}
        <div
          role="tablist"
          aria-label="Filter circuits by biome"
          className="flex flex-wrap items-center gap-1 p-1 rounded-[11px] bg-[var(--studio-secondary)]"
        >
          {TRACK_BIOME_FILTER_TABS.map((tab) => {
            const active = biomeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setBiomeFilter(tab.id)}
                className={`px-2.5 py-1 rounded-[8px] text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                    : 'text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Layout Toggle & Carousel Arrows */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setLayoutMode((prev) => (prev === 'grid' ? 'carousel' : 'grid'))
            }
            aria-label={
              layoutMode === 'grid'
                ? 'Switch to horizontal carousel'
                : 'Switch to 12-circuit grid'
            }
            className={`px-2.5 h-8 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              layoutMode === 'grid'
                ? 'bg-[var(--studio-ink)] text-[var(--studio-canvas)]'
                : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{layoutMode === 'grid' ? 'Grid View' : 'All Grid'}</span>
          </button>

          {layoutMode === 'carousel' && (
            <>
              <button
                type="button"
                onClick={() => scrollByCards(-1)}
                aria-label="Scroll circuits left"
                className="w-8 h-8 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] inline-flex items-center justify-center hover:opacity-85 transition-opacity"
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => scrollByCards(1)}
                aria-label="Scroll circuits right"
                className="w-8 h-8 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] inline-flex items-center justify-center hover:opacity-85 transition-opacity"
              >
                <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Circuit Cards Container (Responsive Grid or Horizontal Snap Carousel) */}
      <div
        ref={scrollerRef}
        className={
          layoutMode === 'grid'
            ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3'
            : 'flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory scroll-smooth'
        }
      >
        {filteredTracks.map((track) => {
          const isSelected = track.id === selectedTrackId;
          const pbMs = personalBests[track.id];
          const medal = getMedalForTime(pbMs, track.medalsMs);
          const svgPath = svgPaths[track.id];

          return (
            <button
              key={track.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectTrack(track.id)}
              className={`text-left rounded-[18px] border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-[var(--studio-blue)] ${
                layoutMode === 'grid'
                  ? 'w-full p-4'
                  : `snap-start shrink-0 ${compact ? 'w-[236px] p-3.5' : 'w-[268px] p-4'}`
              } ${
                isSelected
                  ? 'bg-[var(--studio-surface)] border-[var(--studio-ink)] ring-1 ring-[var(--studio-ink)]'
                  : 'bg-[var(--studio-surface)] border-[var(--studio-hairline)] hover:border-[var(--studio-ink-2)]'
              } ${disabled ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              {/* Unboxed Biome · Time of Day Kicker + Difficulty Label */}
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--studio-ink-2)] mb-2">
                <span className="truncate">
                  {getBiomeLabel(track.biome)} · {getTimeLabel(track.timeOfDay)}
                </span>
                <span className="font-medium text-[var(--studio-ink)] shrink-0">
                  {track.difficulty}
                </span>
              </div>

              {/* Crisp Monochrome SVG Circuit Silhouette Preview */}
              <div
                className={`w-full rounded-[12px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] flex items-center justify-center mb-3 ${
                  compact && layoutMode === 'carousel' ? 'h-[86px]' : 'h-[102px]'
                }`}
              >
                <svg
                  viewBox="0 0 100 100"
                  className="w-full h-full p-2 text-[var(--studio-ink)]"
                  aria-hidden="true"
                >
                  <path
                    d={svgPath}
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity="0.14"
                    strokeWidth="6.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={svgPath}
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity={isSelected ? '1' : '0.82'}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={track.minimapStart[0]}
                    cy={track.minimapStart[1]}
                    r="3.8"
                    fill="currentColor"
                  />
                </svg>
              </div>

              {/* Circuit Title & Medal Badge */}
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold tracking-[-0.02em] text-[var(--studio-ink)] truncate">
                  {track.name}
                </div>
                {medal && (
                  <CarouselMedalBadge
                    tier={medal.tier}
                    label={medal.tier.toUpperCase()}
                  />
                )}
              </div>

              <div className="text-[11px] text-[var(--studio-ink-2)] mt-0.5 truncate">
                {track.cornerCount} corners · {track.isStreet ? 'Street' : 'Permanent'}
              </div>

              {/* Tabular Stats Row: Length, Elevation, PB or Gold Target */}
              <div className="mt-3 pt-2.5 border-t border-[var(--studio-hairline)] grid grid-cols-3 gap-1.5 text-[11px] tabular-nums text-[var(--studio-ink-2)]">
                <div className="flex items-center gap-1 truncate">
                  <Route className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                  <span>{(track.lengthMeters / 1000).toFixed(2)} km</span>
                </div>
                <div className="flex items-center gap-1 truncate">
                  <Mountain className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                  <span>{track.elevationGainMeters} m</span>
                </div>
                <div className="flex items-center gap-1 justify-end truncate font-mono">
                  {pbMs !== null ? (
                    <span className="text-[var(--studio-ink)] font-medium">
                      PB {formatShortTime(pbMs)}
                    </span>
                  ) : (
                    <>
                      <Clock className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                      <span>{formatShortTime(track.medalsMs.gold)}</span>
                    </>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
