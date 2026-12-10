import React from 'react';
import {
  CheckCircle2,
  Clock,
  Compass,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import {
  BUREAU_DISPATCH_SITES,
  type BureauLocationId,
  formatBureauNightClock,
  getSiteClueProgress,
} from './SiteCommon.ts';

export interface DispatchMapOverlayProps {
  readonly open: boolean;
  readonly currentLocationId: BureauLocationId;
  readonly visitedLocations: ReadonlySet<BureauLocationId>;
  readonly discoveredClueIds?: ReadonlySet<string>;
  readonly recommendedLocationId?: BureauLocationId | null;
  readonly minutesElapsed: number;
  readonly returnVisitCount: number;
  readonly onTravelTo: (locationId: BureauLocationId) => void;
  readonly onClose: () => void;
}

const EMPTY_CLUE_SET: ReadonlySet<string> = new Set<string>();

export const DispatchMapOverlay: React.FC<DispatchMapOverlayProps> = ({
  open,
  currentLocationId,
  visitedLocations,
  discoveredClueIds = EMPTY_CLUE_SET,
  recommendedLocationId = null,
  minutesElapsed,
  returnVisitCount,
  onTravelTo,
  onClose,
}) => {
  if (!open) return null;

  const nightClock = formatBureauNightClock(minutesElapsed);

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-[#09090B]/82 backdrop-blur-md transition-opacity duration-200">
      <div className="w-full max-w-4xl rounded-[18px] bg-[#141417] border border-[#D4A359]/45 text-[#EFECE6] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#EFECE6]/12 flex flex-wrap items-center justify-between gap-3 bg-[#101013]">
          <div className="flex items-center gap-2.5">
            <Compass className="w-4 h-4 text-[#D4A359]" />
            <div>
              <h2 className="text-sm font-semibold tracking-[-0.02em]">
                Secunderabad Division Dispatch Map
              </h2>
              <div className="text-[11px] font-mono text-[#D8C7A8]">
                Click any brass pin to travel · Shows visited sites, uncollected clues &amp; travel time cost (-12m to -18m)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              className={`px-3 py-1.5 rounded-[9px] border font-mono text-xs tabular-nums inline-flex items-center gap-1.5 ${
                nightClock.isCritical
                  ? 'bg-[#9B1C1C]/25 border-[#9B1C1C] text-[#EFECE6]'
                  : 'bg-[#09090B] border-[#EFECE6]/14 text-[#D4A359]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>
                {nightClock.clockLabel} · {nightClock.minutesRemaining}m to 04:10 AM
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] px-3 rounded-[9px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/18 text-xs inline-flex items-center gap-1.5 transition-colors duration-150"
            >
              <X className="w-4 h-4" />
              <span>Close [M / Esc]</span>
            </button>
          </div>
        </div>

        {/* Interactive Pin Map + Site List */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-5">
          {/* Stylized Secunderabad Rail Line & Pin Map */}
          <div className="lg:col-span-7 relative min-h-[310px] rounded-[14px] bg-[#181713] border border-[#D4A359]/30 overflow-hidden">
            {/* Subtle topographic railway track grid */}
            <svg
              aria-hidden="true"
              className="absolute inset-0 w-full h-full opacity-35"
              viewBox="0 0 600 360"
            >
              <path
                d="M 20 120 Q 210 155 580 95"
                fill="none"
                stroke="#D4A359"
                strokeWidth="2.5"
                strokeDasharray="8 6"
              />
              <path
                d="M 40 270 Q 290 190 560 265"
                fill="none"
                stroke="#9FB3A8"
                strokeWidth="2"
                strokeDasharray="5 5"
              />
              <line
                x1="288"
                y1="188"
                x2="144"
                y2="108"
                stroke="#9B1C1C"
                strokeWidth="1.5"
                opacity="0.7"
              />
              <line
                x1="288"
                y1="188"
                x2="444"
                y2="100"
                stroke="#9B1C1C"
                strokeWidth="1.5"
                opacity="0.7"
              />
              <line
                x1="288"
                y1="188"
                x2="168"
                y2="266"
                stroke="#9B1C1C"
                strokeWidth="1.5"
                opacity="0.7"
              />
              <line
                x1="288"
                y1="188"
                x2="468"
                y2="259"
                stroke="#9B1C1C"
                strokeWidth="1.5"
                opacity="0.7"
              />
            </svg>

            <div className="absolute top-3 left-3 text-[10px] font-mono uppercase tracking-[0.16em] text-[#D8C7A8]/75">
              SOUTH CENTRAL RAILWAY · SECUNDERABAD SECTOR
            </div>

            {BUREAU_DISPATCH_SITES.map((site) => {
              const isHere = site.id === currentLocationId;
              const visited = visitedLocations.has(site.id);
              const isRecommended =
                recommendedLocationId === site.id && !isHere;
              const clueProg = getSiteClueProgress(site.id, discoveredClueIds);

              return (
                <button
                  key={site.id}
                  type="button"
                  disabled={isHere}
                  onClick={() => onTravelTo(site.id)}
                  style={{
                    left: `${site.mapU * 100}%`,
                    top: `${site.mapV * 100}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                  className={`absolute px-2.5 py-1.5 rounded-[10px] border text-left transition-transform duration-150 hover:scale-105 ${
                    isHere
                      ? 'bg-[#D4A359] border-[#EFECE6] text-[#09090B] shadow-lg cursor-default'
                      : isRecommended
                        ? 'bg-[#1D1712]/96 border-[#D4A359] text-[#EFECE6] shadow-[0_0_14px_rgba(212,163,89,0.35)]'
                        : 'bg-[#141417]/94 border-[#D4A359]/60 text-[#EFECE6] hover:border-[#EFECE6]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span>{site.shortLabel}</span>
                    {isRecommended ? (
                      <span className="px-1.5 py-0.5 rounded-[4px] bg-[#D4A359]/25 text-[#D4A359] font-mono text-[9px] uppercase">
                        NEXT LEAD
                      </span>
                    ) : null}
                  </div>
                  <div
                    className={`text-[9px] font-mono tabular-nums mt-0.5 ${
                      isHere ? 'text-[#09090B]/85' : 'text-[#9FB3A8]'
                    }`}
                  >
                    {isHere
                      ? `HERE · ${clueProg.collectedCount}/${clueProg.totalCount} CLUES`
                      : `-${site.travelMinutes}m · ${visited ? 'VISITED' : 'UNVISITED'} · ${
                          clueProg.uncollectedCount > 0
                            ? `${clueProg.uncollectedCount} UNCOLLECTED`
                            : 'COMPLETE'
                        }`}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Site Dispatch Cards */}
          <div className="lg:col-span-5 flex flex-col gap-2 max-h-[350px] overflow-y-auto pr-1">
            {BUREAU_DISPATCH_SITES.map((site) => {
              const isHere = site.id === currentLocationId;
              const visited = visitedLocations.has(site.id);
              const isRecommended =
                recommendedLocationId === site.id && !isHere;
              const clueProg = getSiteClueProgress(site.id, discoveredClueIds);

              return (
                <div
                  key={site.id}
                  className={`p-3 rounded-[12px] border flex flex-col gap-2 transition-colors duration-150 ${
                    isHere
                      ? 'bg-[#D4A359]/12 border-[#D4A359]'
                      : isRecommended
                        ? 'bg-[#1A1611]/90 border-[#D4A359]/80'
                        : 'bg-[#09090B]/75 border-[#EFECE6]/12'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono uppercase">
                        <span className="text-[#D4A359]">
                          {site.actLabel} · {site.district}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-[4px] border text-[9px] ${
                            visited
                              ? 'border-[#9FB3A8]/45 text-[#9FB3A8] bg-[#9FB3A8]/10'
                              : 'border-[#EFECE6]/20 text-[#D8C7A8] bg-[#EFECE6]/5'
                          }`}
                        >
                          {visited ? 'VISITED' : 'UNVISITED'}
                        </span>
                        {isRecommended ? (
                          <span className="px-1.5 py-0.5 rounded-[4px] bg-[#D4A359] text-[#09090B] font-semibold text-[9px]">
                            ACTIVE OBJECTIVE
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs font-semibold text-[#EFECE6] mt-0.5">
                        {site.name}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isHere}
                      onClick={() => onTravelTo(site.id)}
                      className={`min-h-[34px] px-3 rounded-[8px] text-[11px] font-semibold tabular-nums inline-flex items-center gap-1 shrink-0 transition-colors duration-150 ${
                        isHere
                          ? 'bg-[#EFECE6]/10 text-[#9FB3A8] cursor-default'
                          : 'bg-[#D4A359] hover:bg-[#E1B46B] text-[#09090B]'
                      }`}
                    >
                      <Navigation className="w-3 h-3" />
                      <span>
                        {isHere ? 'Here' : `Go (-${site.travelMinutes}m)`}
                      </span>
                    </button>
                  </div>
                  <p className="text-[11px] text-[#D8C7A8] leading-snug">
                    {site.summary}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#EFECE6]/10 text-[10px] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1 text-[#EFECE6]/85">
                      {clueProg.allCollected ? (
                        <CheckCircle2 className="w-3 h-3 text-[#9FB3A8]" />
                      ) : (
                        <Search className="w-3 h-3 text-[#D4A359]" />
                      )}
                      <span>
                        Clues: {clueProg.collectedCount}/{clueProg.totalCount} collected
                      </span>
                    </span>
                    <span
                      className={
                        clueProg.uncollectedCount > 0
                          ? 'text-[#D4A359]'
                          : 'text-[#9FB3A8]'
                      }
                    >
                      {clueProg.uncollectedCount > 0
                        ? `${clueProg.uncollectedCount} uncollected`
                        : 'All clues collected'}
                    </span>
                  </div>
                </div>
              );
            })}

            {returnVisitCount > 0 ? (
              <div className="px-3 py-2 rounded-[10px] bg-[#1B1214] border border-[#9B1C1C]/45 text-[10px] font-mono tabular-nums text-[#D8C7A8]">
                HQ RETURNS LOGGED: {returnVisitCount} · INSPECT ROOM 13 CLOSELY ON RETURN
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
