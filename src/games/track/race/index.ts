import {
  DEFAULT_DRIVING_ASSISTS,
  type DrivingAssists,
} from '../physics/index.ts';

export {
  BOT_PACE_FACTOR_MAX,
  BOT_PACE_FACTOR_MIN,
  type BotDifficulty,
  type BotGridSlotSpec,
  computeBotGridSpec,
  simulateBotLap,
  SOLO_AI_DEFAULT_OPPONENTS,
  SOLO_AI_MAX_OPPONENTS,
  SOLO_AI_MIN_OPPONENTS,
  TrackBotDriver,
} from '../trackBot.ts';
export {
  computeRivalProximityOpacity,
  decodeCompactCarTransformFrame,
  encodeCompactCarTransformFrame,
  evaluateHermitePositionInto,
  type ProjectedRivalPill,
  RIVAL_JITTER_BUFFER_MS,
  RivalJitterBuffer,
  TrackMultiplayerSync,
} from './MultiplayerSync.ts';
export {
  buildCircuitCheckpoints,
  type CheckpointStepResult,
  CheckpointSystem,
  type SweptCheckpointGate,
  testSweptObbGateCrossing,
} from './CheckpointSystem.ts';
export {
  computeGhostProximityOpacity,
  createGhostFresnelMaterial,
  GHOST_OPACITY_FAR,
  GHOST_OPACITY_NEAR,
  GHOST_PROXIMITY_FAR_M,
  GHOST_PROXIMITY_NEAR_M,
  GhostPlayer,
  type GhostSlotRole,
  MAX_SIMULTANEOUS_GHOSTS,
  synthesizeSplineGhostRecording,
} from './GhostPlayer.ts';
export {
  type DecodedGhostRecording,
  decodeGhostRecording,
  encodeGhostRecording,
  GHOST_FLAG_BOOSTING,
  GHOST_FLAG_BRAKING,
  GHOST_SAMPLE_HZ,
  GHOST_SAMPLE_INTERVAL_MS,
  type GhostFrame,
  GhostRecorder,
} from './GhostRecorder.ts';
export {
  type RaceFsmState,
  RaceStateMachine,
  type RaceStateSnapshot,
} from './RaceStateMachine.ts';
export {
  formatExactRaceTime,
  formatSectorDeltaMs,
  RaceTimer,
  type RaceTimerSnapshot,
  type SectorBoolTuple,
  type SectorTuple,
} from './RaceTimer.ts';
export {
  evaluateEarnedMedals,
  getHighestMedal,
  getNextTargetMedal,
  LocalTrackDB,
  localTrackDB,
  type MedalTier,
  type TrackGhostEntry,
  type TrackMedalTargetsMs,
  type TrackRecordEntry,
} from '../storage/LocalTrackDB.ts';

export interface GhostSample {
  readonly elapsedMs: number;
  readonly pos: [number, number, number];
  readonly quat: [number, number, number, number];
}

export const GHOST_STORAGE_PREFIX = 'studio-arcade:track:pb-ghost:';
export const ASSISTS_STORAGE_KEY = 'studio-arcade:track:assists';

export const BOT_DRIVER_NAMES: readonly string[] = [
  'A. Lindqvist',
  'M. Bellini',
  'K. Sato',
  'E. Laurent',
  'L. Morales',
  'H. Novak',
  'R. Gallagher',
];

export function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—:—.———';
  const totalMs = Math.max(0, Math.round(ms));
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(
    2,
    '0'
  )}.${String(millis).padStart(3, '0')}`;
}

export function formatDelta(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '';
  const sign = ms >= 0 ? '+' : '-';
  const absSec = Math.abs(ms) / 1000;
  return `${sign}${absSec.toFixed(2)}s`;
}

export function getMedalForTime(
  ms: number | null,
  medals: { author: number; gold: number; silver: number; bronze: number }
): {
  tier: 'author' | 'gold' | 'silver' | 'bronze';
  label: string;
  color: string;
} | null {
  if (ms === null) return null;
  if (ms <= medals.author) {
    return { tier: 'author', label: 'Author', color: '#30D158' };
  }
  if (ms <= medals.gold) {
    return { tier: 'gold', label: 'Gold', color: '#D4A017' };
  }
  if (ms <= medals.silver) {
    return { tier: 'silver', label: 'Silver', color: '#8E8E93' };
  }
  if (ms <= medals.bronze) {
    return { tier: 'bronze', label: 'Bronze', color: '#B87333' };
  }
  return null;
}

export function loadSavedAssists(): DrivingAssists & { racingLine: boolean } {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_DRIVING_ASSISTS, racingLine: false };
  }
  try {
    const raw = window.localStorage.getItem(ASSISTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DRIVING_ASSISTS, racingLine: false };
    const parsed = JSON.parse(raw) as Partial<
      DrivingAssists & { racingLine: boolean }
    >;
    return {
      abs: parsed.abs ?? DEFAULT_DRIVING_ASSISTS.abs,
      tractionControl:
        parsed.tractionControl ?? DEFAULT_DRIVING_ASSISTS.tractionControl,
      touchSteeringAssist:
        parsed.touchSteeringAssist ?? DEFAULT_DRIVING_ASSISTS.touchSteeringAssist,
      brakeAssist: parsed.brakeAssist ?? DEFAULT_DRIVING_ASSISTS.brakeAssist,
      steeringSmoothing:
        parsed.steeringSmoothing ?? DEFAULT_DRIVING_ASSISTS.steeringSmoothing,
      autoThrottle: parsed.autoThrottle ?? DEFAULT_DRIVING_ASSISTS.autoThrottle,
      racingLine: Boolean(parsed.racingLine),
    };
  } catch {
    return { ...DEFAULT_DRIVING_ASSISTS, racingLine: false };
  }
}

export function loadGhostRun(trackId: string): {
  lapTimeMs: number;
  samples: GhostSample[];
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${GHOST_STORAGE_PREFIX}${trackId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      lapTimeMs?: number;
      samples?: GhostSample[];
    };
    if (
      typeof parsed.lapTimeMs === 'number' &&
      Array.isArray(parsed.samples) &&
      parsed.samples.length >= 2
    ) {
      return { lapTimeMs: parsed.lapTimeMs, samples: parsed.samples };
    }
  } catch {
    // Ignore corrupt storage
  }
  return null;
}

export function saveGhostRun(
  trackId: string,
  lapTimeMs: number,
  samples: readonly GhostSample[]
): void {
  if (typeof window === 'undefined' || samples.length < 2) return;
  try {
    window.localStorage.setItem(
      `${GHOST_STORAGE_PREFIX}${trackId}`,
      JSON.stringify({ lapTimeMs, samples })
    );
  } catch {
    // Ignore storage quota errors
  }
}
