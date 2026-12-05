import { PROTOCOL_VERSION } from '../src/shared/constants.ts';
import {
  type CarTransformFrame,
  type ServerMessage,
  type TrackEventClientMessage,
  type TrackLiveStandingEntry,
  type TrackMultiplayerMode,
  type TrackRaceStateMessage,
  type TrackRules,
} from '../src/shared/protocol.ts';
import { TRACK_REGISTRY } from '../src/shared/trackRegistry.ts';
import { decodeTrk1ShareCode, TRK1_PREFIX } from '../src/shared/trkCodec.ts';

export interface TrackRacerSeatInfo {
  readonly playerId: string;
  readonly playerIdx: number;
  readonly displayName: string;
  readonly isSpectator: boolean;
}

interface InternalRacerProgress {
  readonly playerId: string;
  playerIdx: number;
  displayName: string;
  lap: number;
  checkpoint: number;
  maxConsecutiveCheckpoint: number;
  readonly visitedCheckpointsInLap: Set<number>;
  totalCheckpoints: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  finishTimeMs: number | null;
  finished: boolean;
  eliminated: boolean;
  eliminatedOnLap: number | null;
  lastUpdatedAtMs: number;
}

export interface PlausibilityCheckOutcome {
  readonly accepted: boolean;
  readonly reason?: string;
}

/**
 * Computes the theoretical minimum possible lap time (in milliseconds) for a circuit.
 * Derived from physical circuit length divided by F1 max top speed (87.5 m/s = 315 km/h)
 * with a 0.85 DRS/downhill allowance (~370 km/h effective ceiling), which no valid physics run can beat.
 */
export function getTheoreticalMinLapMs(trackId: string): number {
  if (trackId.startsWith(TRK1_PREFIX)) {
    const decoded = decodeTrk1ShareCode(trackId);
    if (decoded.ok) {
      const approxLenM = Math.max(160, decoded.blueprint.pieces.length * 16);
      return Math.max(4_000, Math.round(((approxLenM / 87.5) * 1000) * 0.85));
    }
  }
  const entry =
    TRACK_REGISTRY.find((t) => t.id === trackId) ?? TRACK_REGISTRY[0];
  const physicalMinMs = ((entry.lengthMeters / 87.5) * 1000) * 0.85;
  return Math.max(10_000, Math.round(physicalMinMs));
}

/**
 * Pure plausibility validator for server-side Track anti-cheat & telemetry verification:
 * - Rejects non-finite lap/finish times
 * - Rejects impossible finish/lap times (< theoreticalMinLapMs)
 * - Rejects skipped checkpoints
 */
export function validateTrackSubmissionPlausibility(params: {
  readonly trackId: string;
  readonly lapTimeMs?: number;
  readonly raceTimeMs?: number;
  readonly totalLaps: number;
  readonly visitedCheckpointsCount: number;
  readonly totalCheckpoints: number;
  readonly maxConsecutiveCheckpoint: number;
}): PlausibilityCheckOutcome {
  const minLapMs = getTheoreticalMinLapMs(params.trackId);

  if (params.lapTimeMs !== undefined) {
    if (!Number.isFinite(params.lapTimeMs) || params.lapTimeMs <= 0) {
      return {
        accepted: false,
        reason: 'Non-finite or non-positive lapTimeMs.',
      };
    }
    if (params.lapTimeMs < minLapMs) {
      return {
        accepted: false,
        reason: `Impossible lap time ${Math.round(params.lapTimeMs)} ms is below theoretical minimum ${minLapMs} ms.`,
      };
    }
  }

  if (params.raceTimeMs !== undefined) {
    if (!Number.isFinite(params.raceTimeMs) || params.raceTimeMs <= 0) {
      return {
        accepted: false,
        reason: 'Non-finite or non-positive raceTimeMs.',
      };
    }
    const minTotalRaceMs = minLapMs * Math.max(1, params.totalLaps);
    if (params.raceTimeMs < minTotalRaceMs) {
      return {
        accepted: false,
        reason: `Impossible race finish time ${Math.round(params.raceTimeMs)} ms is below theoretical minimum ${minTotalRaceMs} ms.`,
      };
    }
  }

  const requiredGates = Math.max(
    2,
    Math.floor(Math.max(4, params.totalCheckpoints) * 0.5)
  );
  if (
    params.visitedCheckpointsCount < requiredGates &&
    params.maxConsecutiveCheckpoint < requiredGates - 1
  ) {
    return {
      accepted: false,
      reason: `Skipped checkpoints: only ${params.visitedCheckpointsCount} of ${params.totalCheckpoints} gates visited.`,
    };
  }

  return { accepted: true };
}

/**
 * Authoritative per-room Track Multiplayer Session Manager (`server/track.ts`).
 * Supports:
 * - `TIME_ATTACK_LIVE` (3 or 5 min shared session, fastest valid lap wins)
 * - `GRAND_PRIX_RACE` / `GRAND_PRIX_CUP` (3-lap live grid race with real-time position tower)
 * - `KNOCKOUT` (last-placed racer eliminated per lap -> transitions smoothly into Live Spectator cam)
 */
export class RoomTrackSession {
  public readonly matchSeq: number;
  public readonly rules: TrackRules;
  public readonly startedAtMs: number;
  public readonly sessionEndsAtMs: number | null;
  public readonly theoreticalMinLapMs: number;

  private readonly broadcast: (msg: ServerMessage) => void;
  private readonly racers = new Map<string, InternalRacerProgress>();
  private readonly eliminatedOnLapSet = new Set<number>();
  private knockoutBanner: TrackRaceStateMessage['knockoutBanner'] = null;
  private sessionFinished = false;
  private plausibilityRejections = 0;
  private sessionTimer: ReturnType<typeof setTimeout> | null = null;
  private lastBroadcastAtMs = 0;

  constructor(
    matchSeq: number,
    rules: TrackRules,
    seats: readonly TrackRacerSeatInfo[],
    broadcast: (msg: ServerMessage) => void
  ) {
    this.matchSeq = matchSeq;
    this.rules = rules;
    this.broadcast = broadcast;
    this.startedAtMs = Date.now();
    this.theoreticalMinLapMs = getTheoreticalMinLapMs(rules.trackId);

    if (rules.mode === 'TIME_ATTACK_LIVE') {
      const durationMs = rules.sessionMinutes * 60 * 1000;
      this.sessionEndsAtMs = this.startedAtMs + durationMs;
      this.sessionTimer = setTimeout(() => {
        this.sessionFinished = true;
        this.broadcastState(true);
      }, durationMs);
    } else {
      this.sessionEndsAtMs = null;
    }

    for (const seat of seats) {
      if (seat.isSpectator) continue;
      this.racers.set(seat.playerId, {
        playerId: seat.playerId,
        playerIdx: seat.playerIdx,
        displayName: seat.displayName,
        lap: 1,
        checkpoint: 0,
        maxConsecutiveCheckpoint: 0,
        visitedCheckpointsInLap: new Set<number>([0]),
        totalCheckpoints: 12,
        bestLapMs: null,
        lastLapMs: null,
        finishTimeMs: null,
        finished: false,
        eliminated: false,
        eliminatedOnLap: null,
        lastUpdatedAtMs: this.startedAtMs,
      });
    }

    this.broadcastState(true);
  }

  public syncRoster(seats: readonly TrackRacerSeatInfo[]): void {
    for (const seat of seats) {
      const existing = this.racers.get(seat.playerId);
      if (existing) {
        existing.playerIdx = seat.playerIdx;
        existing.displayName = seat.displayName;
      }
    }
    for (const playerId of Array.from(this.racers.keys())) {
      if (!seats.some((s) => s.playerId === playerId)) {
        this.racers.delete(playerId);
      }
    }
  }

  public isPlayerEliminated(playerId: string): boolean {
    return this.racers.get(playerId)?.eliminated ?? false;
  }

  public getPlausibilityRejections(): number {
    return this.plausibilityRejections;
  }

  /**
   * Updates live checkpoint & position-tower ordering from 20 Hz binary car frames.
   * Rejects skipped checkpoints in binary telemetry and throttles state broadcasts.
   */
  public onBinaryCarFrame(
    playerId: string,
    frame: CarTransformFrame
  ): PlausibilityCheckOutcome {
    if (
      frame.matchSeq !== undefined &&
      frame.matchSeq !== (this.matchSeq & 0xff)
    ) {
      return {
        accepted: false,
        reason: 'Stale matchSeq in binary car frame.',
      };
    }

    const racer = this.racers.get(playerId);
    if (!racer || racer.eliminated || racer.finished) {
      return { accepted: true };
    }

    const cp = Math.max(0, frame.checkpoint);
    // Allow sequential progress (or wrap to 0 on lap transition)
    if (cp <= racer.maxConsecutiveCheckpoint + 2) {
      racer.checkpoint = cp;
      racer.visitedCheckpointsInLap.add(cp);
      if (cp > racer.maxConsecutiveCheckpoint) {
        racer.maxConsecutiveCheckpoint = cp;
      }
      racer.lastUpdatedAtMs = Date.now();
    }

    const now = Date.now();
    if (now - this.lastBroadcastAtMs >= 450) {
      this.broadcastState(false);
    }

    return { accepted: true };
  }

  /**
   * Handles explicit `track:event` checkpoint, lap-completion, and race-finish reports
   * with strict server-side plausibility validation.
   */
  public handleTrackEvent(
    playerId: string,
    msg: TrackEventClientMessage
  ): PlausibilityCheckOutcome {
    if (msg.matchSeq !== this.matchSeq) {
      return { accepted: false, reason: 'Mismatched matchSeq.' };
    }

    const racer = this.racers.get(playerId);
    if (!racer) {
      return { accepted: false, reason: 'Player is not an active racer.' };
    }
    if (racer.eliminated) {
      return { accepted: false, reason: 'Player has been eliminated in Knockout.' };
    }

    racer.totalCheckpoints = Math.max(4, msg.totalCheckpoints);

    if (msg.kind === 'checkpoint') {
      // Reject impossible checkpoint jumps (> 2 gates skipped at once)
      if (msg.checkpointIndex > racer.maxConsecutiveCheckpoint + 2) {
        this.plausibilityRejections += 1;
        return {
          accepted: false,
          reason: `Skipped checkpoint from ${racer.maxConsecutiveCheckpoint} to ${msg.checkpointIndex}.`,
        };
      }
      racer.checkpoint = msg.checkpointIndex;
      racer.visitedCheckpointsInLap.add(msg.checkpointIndex);
      if (msg.checkpointIndex > racer.maxConsecutiveCheckpoint) {
        racer.maxConsecutiveCheckpoint = msg.checkpointIndex;
      }
      racer.lastUpdatedAtMs = Date.now();
      this.broadcastState(false);
      return { accepted: true };
    }

    if (msg.kind === 'lap_complete' || msg.kind === 'race_finish') {
      const check = validateTrackSubmissionPlausibility({
        trackId: this.rules.trackId,
        lapTimeMs: msg.lapTimeMs,
        raceTimeMs:
          msg.kind === 'race_finish' && this.rules.mode !== 'TIME_ATTACK_LIVE'
            ? msg.raceTimeMs
            : undefined,
        totalLaps:
          this.rules.mode === 'TIME_ATTACK_LIVE' ? 1 : this.rules.laps,
        visitedCheckpointsCount: racer.visitedCheckpointsInLap.size,
        totalCheckpoints: racer.totalCheckpoints,
        maxConsecutiveCheckpoint: racer.maxConsecutiveCheckpoint,
      });

      if (!check.accepted) {
        this.plausibilityRejections += 1;
        this.broadcastState(true);
        return check;
      }

      if (msg.lapTimeMs !== undefined) {
        racer.lastLapMs = msg.lapTimeMs;
        if (
          msg.pbEligible !== false &&
          (racer.bestLapMs === null || msg.lapTimeMs < racer.bestLapMs)
        ) {
          racer.bestLapMs = msg.lapTimeMs;
        }
      }

      const completedLapNumber = racer.lap;

      if (this.rules.mode === 'TIME_ATTACK_LIVE') {
        // In Time Attack Live, racers continue lapping until the shared 3/5 min session expires
        racer.lap = completedLapNumber + 1;
        racer.checkpoint = 0;
        racer.maxConsecutiveCheckpoint = 0;
        racer.visitedCheckpointsInLap.clear();
        racer.visitedCheckpointsInLap.add(0);
        racer.lastUpdatedAtMs = Date.now();
        this.broadcastState(true);
        return { accepted: true };
      }

      // GRAND_PRIX_RACE / GRAND_PRIX_CUP / KNOCKOUT
      if (
        msg.kind === 'race_finish' ||
        completedLapNumber >= this.rules.laps
      ) {
        racer.finished = true;
        racer.finishTimeMs =
          msg.raceTimeMs ??
          (racer.lastLapMs !== null
            ? racer.lastLapMs * this.rules.laps
            : Date.now() - this.startedAtMs);
        racer.checkpoint = racer.totalCheckpoints;
      } else {
        racer.lap = completedLapNumber + 1;
        racer.checkpoint = 0;
        racer.maxConsecutiveCheckpoint = 0;
        racer.visitedCheckpointsInLap.clear();
        racer.visitedCheckpointsInLap.add(0);
      }
      racer.lastUpdatedAtMs = Date.now();

      // KNOCKOUT Mode: eliminate the last-placed active racer at the end of each lap
      if (this.rules.mode === 'KNOCKOUT') {
        this.evaluateKnockoutElimination(completedLapNumber);
      }

      // Check if all non-eliminated racers have finished
      const activeRacers = Array.from(this.racers.values()).filter(
        (r) => !r.eliminated
      );
      if (
        activeRacers.length > 0 &&
        activeRacers.every((r) => r.finished)
      ) {
        this.sessionFinished = true;
      }

      this.broadcastState(true);
      return { accepted: true };
    }

    return { accepted: true };
  }

  private evaluateKnockoutElimination(completedLapNumber: number): void {
    if (this.eliminatedOnLapSet.has(completedLapNumber)) {
      return;
    }

    const activeRacers = Array.from(this.racers.values()).filter(
      (r) => !r.eliminated
    );
    if (activeRacers.length <= 1) {
      return;
    }

    // Count how many active racers have finished `completedLapNumber` (i.e. lap > completedLapNumber or finished)
    const clearedRacers = activeRacers.filter(
      (r) => r.finished || r.lap > completedLapNumber
    );
    const trailingRacers = activeRacers.filter(
      (r) => !r.finished && r.lap <= completedLapNumber
    );

    if (
      clearedRacers.length >= activeRacers.length - 1 &&
      trailingRacers.length >= 1
    ) {
      // Sort trailing racers by progress ascending -> first element is last place
      trailingRacers.sort((a, b) => {
        if (a.lap !== b.lap) return a.lap - b.lap;
        if (a.checkpoint !== b.checkpoint) return a.checkpoint - b.checkpoint;
        return b.lastUpdatedAtMs - a.lastUpdatedAtMs;
      });
      const eliminatedRacer = trailingRacers[0];
      eliminatedRacer.eliminated = true;
      eliminatedRacer.eliminatedOnLap = completedLapNumber;
      this.eliminatedOnLapSet.add(completedLapNumber);
      this.knockoutBanner = {
        eliminatedPlayerId: eliminatedRacer.playerId,
        eliminatedDisplayName: eliminatedRacer.displayName,
        lap: completedLapNumber,
      };

      // If only 1 active racer remains in Knockout, they win once they finish or are sole survivor
      const remaining = Array.from(this.racers.values()).filter(
        (r) => !r.eliminated
      );
      if (remaining.length === 1 && remaining[0].finished) {
        this.sessionFinished = true;
      }
    }
  }

  public getStandings(): TrackLiveStandingEntry[] {
    const list = Array.from(this.racers.values());
    const mode: TrackMultiplayerMode = this.rules.mode;

    list.sort((a, b) => {
      if (mode === 'TIME_ATTACK_LIVE') {
        if (a.bestLapMs !== null && b.bestLapMs !== null) {
          return a.bestLapMs - b.bestLapMs;
        }
        if (a.bestLapMs !== null) return -1;
        if (b.bestLapMs !== null) return 1;
        if (a.lap !== b.lap) return b.lap - a.lap;
        return b.checkpoint - a.checkpoint;
      }

      // GRAND_PRIX_RACE / GRAND_PRIX_CUP / KNOCKOUT
      if (a.eliminated !== b.eliminated) {
        return a.eliminated ? 1 : -1;
      }
      if (a.eliminated && b.eliminated) {
        return (b.eliminatedOnLap ?? 0) - (a.eliminatedOnLap ?? 0);
      }
      if (a.finished && b.finished) {
        return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
      }
      if (a.finished !== b.finished) {
        return a.finished ? -1 : 1;
      }
      if (a.lap !== b.lap) {
        return b.lap - a.lap;
      }
      if (a.checkpoint !== b.checkpoint) {
        return b.checkpoint - a.checkpoint;
      }
      return a.lastUpdatedAtMs - b.lastUpdatedAtMs;
    });

    return list.map((r, index) => ({
      playerId: r.playerId,
      playerIdx: r.playerIdx,
      displayName: r.displayName,
      position: index + 1,
      lap: r.lap,
      checkpoint: r.checkpoint,
      bestLapMs: r.bestLapMs,
      lastLapMs: r.lastLapMs,
      finishTimeMs: r.finishTimeMs,
      finished: r.finished,
      eliminated: r.eliminated,
      eliminatedOnLap: r.eliminatedOnLap,
    }));
  }

  public buildStateMessage(): TrackRaceStateMessage {
    return {
      v: PROTOCOL_VERSION,
      t: 'track:race_state',
      matchSeq: this.matchSeq,
      mode: this.rules.mode,
      trackId: this.rules.trackId,
      sessionEndsAtMs: this.sessionEndsAtMs,
      totalLaps: this.rules.laps,
      standings: this.getStandings(),
      knockoutBanner: this.knockoutBanner,
      sessionFinished: this.sessionFinished,
      plausibilityRejections: this.plausibilityRejections,
    };
  }

  public broadcastState(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastBroadcastAtMs < 200) {
      return;
    }
    this.lastBroadcastAtMs = now;
    this.broadcast(this.buildStateMessage());
  }

  public dispose(): void {
    if (this.sessionTimer) {
      clearTimeout(this.sessionTimer);
      this.sessionTimer = null;
    }
  }
}
