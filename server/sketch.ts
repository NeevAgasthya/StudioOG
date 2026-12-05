import crypto from 'crypto';
import {
  SKETCH_WORD_BANK,
  pickWordChoices,
} from '../src/data/sketchWords.ts';
import { PROTOCOL_VERSION } from '../src/shared/constants.ts';
import {
  damerauLevenshteinDistance,
  evaluateGuessMatch,
  levenshteinDistance,
  normalizeSketchGuess,
} from '../src/shared/fuzzyMatch.ts';
import type {
  ServerMessage,
  SketchFsmPhase,
  SketchMode,
  SketchOp,
  SketchRoundStateMessage,
} from '../src/shared/protocol.ts';
import {
  buildProgressiveMaskedWord,
  calculateSketchSolveScore,
} from '../src/shared/scoring.ts';
import type { ManagedRoom, RoomSeat } from './rooms.ts';

export {
  SKETCH_WORD_BANK,
  damerauLevenshteinDistance,
  evaluateGuessMatch,
  levenshteinDistance,
  normalizeSketchGuess,
};

const REVEAL_DURATION_MS = 3_500;
const MAX_STROKE_HISTORY_OPS = 512;
const MAX_SERVER_UNDO_STEPS = 50;

export function buildMaskedWord(
  word: string,
  revealedIndices: ReadonlySet<number> = new Set<number>(),
  mode: SketchMode = 'CLASSIC'
): string {
  return buildProgressiveMaskedWord(word, revealedIndices, mode);
}

export interface AuthoritativeSketchSnapshot {
  readonly round: number;
  readonly totalRounds: number;
  readonly drawerPlayerId: string;
  readonly drawerName: string;
  readonly currentWord: string;
  readonly wordChoices: readonly string[];
  readonly revealedIndices: ReadonlySet<number>;
  readonly fsmPhase: SketchFsmPhase;
  readonly mode: SketchMode;
  readonly endsAtMs: number;
  readonly guessedPlayerIds: readonly string[];
  readonly scores: Readonly<Record<string, number>>;
}

export interface SanitizedPlayerSketchView {
  readonly roundState: SketchRoundStateMessage;
  readonly drawerWordMessage: {
    readonly v: typeof PROTOCOL_VERSION;
    readonly t: 'sketch:drawer_word';
    readonly word: string;
    readonly wordChoices?: string[];
    readonly round: number;
  } | null;
}

/**
 * Single authoritative state sanitizer:
 * Guarantees ZERO secret-word or word-choices leaks to non-drawers during
 * `WAITING`, `WORD_SELECTION`, and `DRAWING`.
 */
export function sanitizeSketchStateForPlayer(
  state: AuthoritativeSketchSnapshot,
  playerId: string
): SanitizedPlayerSketchView {
  const isDrawer = playerId === state.drawerPlayerId && playerId.length > 0;
  const isSecretPhase =
    state.fsmPhase === 'WAITING' ||
    state.fsmPhase === 'WORD_SELECTION' ||
    state.fsmPhase === 'DRAWING';

  const wirePhase: 'drawing' | 'reveal' | 'finished' =
    state.fsmPhase === 'GAME_OVER'
      ? 'finished'
      : state.fsmPhase === 'TURN_END'
        ? 'reveal'
        : 'drawing';

  const maskedWord = isSecretPhase
    ? buildProgressiveMaskedWord(
        state.currentWord,
        state.revealedIndices,
        state.mode
      )
    : state.currentWord;

  const roundState: SketchRoundStateMessage = {
    v: PROTOCOL_VERSION,
    t: 'sketch:round_state',
    round: Math.max(1, state.round),
    totalRounds: Math.max(1, state.totalRounds),
    drawerPlayerId: state.drawerPlayerId,
    drawerName: state.drawerName,
    maskedWord,
    endsAtMs: state.endsAtMs,
    guessedPlayerIds: [...state.guessedPlayerIds],
    scores: { ...state.scores },
    phase: wirePhase,
    fsmPhase: state.fsmPhase,
    mode: state.mode,
    ...(!isSecretPhase && state.currentWord
      ? { revealedWord: state.currentWord }
      : {}),
  };

  const drawerWordMessage =
    isDrawer && isSecretPhase && state.currentWord
      ? {
          v: PROTOCOL_VERSION,
          t: 'sketch:drawer_word' as const,
          word: state.currentWord,
          ...(state.wordChoices.length > 0
            ? { wordChoices: [...state.wordChoices] }
            : {}),
          round: Math.max(1, state.round),
        }
      : null;

  return {
    roundState,
    drawerWordMessage,
  };
}

export interface SketchEngineCallbacks {
  sendToSeat(seat: RoomSeat, msg: ServerMessage): void;
  broadcastSystemChat(room: ManagedRoom, text: string): void;
  onMatchFinished(room: ManagedRoom): void;
}

export interface SketchChatEvalResult {
  readonly suppressPublicChat: boolean;
}

export class RoomSketchSession {
  private readonly room: ManagedRoom;
  private readonly callbacks: SketchEngineCallbacks;

  private round = 0;
  private totalRounds = 1;
  private drawerOrder: string[] = [];
  private drawerIndex = 0;
  private drawerPlayerId = '';
  private currentWord = '';
  private wordChoices: string[] = [];
  private readonly revealedIndices = new Set<number>();
  private fsmPhase: SketchFsmPhase = 'WAITING';
  private phase: 'drawing' | 'reveal' | 'finished' = 'drawing';
  private endsAtMs = 0;
  private turnDurationMs = 80_000;

  private readonly usedWords = new Set<string>();
  private readonly guessedPlayerIds = new Set<string>();
  private readonly scores = new Map<string, number>();
  private readonly comboStreaks = new Map<string, number>();
  private strokeHistory: SketchOp[] = [];
  private redoStack: SketchOp[] = [];

  private roundTimer: ReturnType<typeof setTimeout> | null = null;
  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  private hintInterval: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(room: ManagedRoom, callbacks: SketchEngineCallbacks) {
    this.room = room;
    this.callbacks = callbacks;
    const effectiveSec =
      room.sketchRules.mode === 'SPEED_BLITZ'
        ? 30
        : room.sketchRules.drawTimeSec;
    this.turnDurationMs = Math.max(15_000, effectiveSec * 1_000);
  }

  public getFsmPhase(): SketchFsmPhase {
    return this.fsmPhase;
  }

  public start(): void {
    const activeSeats = Array.from(this.room.seats.values())
      .filter((s) => s.connected && !s.isSpectator)
      .sort((a, b) => a.joinedAtMs - b.joinedAtMs);

    this.drawerOrder = activeSeats.map((s) => s.playerId);
    for (const seat of activeSeats) {
      this.scores.set(seat.playerId, 0);
      this.comboStreaks.set(seat.playerId, 0);
    }

    const roundsSetting = Math.max(
      1,
      Math.min(10, this.room.sketchRules.rounds)
    );
    this.totalRounds = Math.max(
      1,
      Math.min(24, roundsSetting * Math.max(1, this.drawerOrder.length))
    );
    this.round = 0;
    this.drawerIndex = 0;
    this.fsmPhase = 'WAITING';

    this.beginNextTurn();
  }

  public getCurrentDrawerPlayerId(): string {
    return this.drawerPlayerId;
  }

  public getCurrentWordForTest(): string {
    return this.currentWord;
  }

  public getWordChoicesForTest(): readonly string[] {
    return this.wordChoices;
  }

  /**
   * Single authoritative state sanitizer for `playerId`.
   */
  public sanitizeStateFor(playerId: string): SanitizedPlayerSketchView {
    const drawerSeat = this.room.seats.get(this.drawerPlayerId);
    const scoresRecord: Record<string, number> = {};
    for (const seat of this.room.seats.values()) {
      scoresRecord[seat.playerId] = this.scores.get(seat.playerId) ?? 0;
    }

    return sanitizeSketchStateForPlayer(
      {
        round: Math.max(1, this.round),
        totalRounds: Math.max(1, this.totalRounds),
        drawerPlayerId: this.drawerPlayerId,
        drawerName: drawerSeat?.displayName ?? 'Drawer',
        currentWord: this.currentWord,
        wordChoices: this.wordChoices,
        revealedIndices: this.revealedIndices,
        fsmPhase: this.fsmPhase,
        mode: this.room.sketchRules.mode,
        endsAtMs: this.endsAtMs,
        guessedPlayerIds: Array.from(this.guessedPlayerIds),
        scores: scoresRecord,
      },
      playerId
    );
  }

  public syncSeat(seat: RoomSeat): void {
    if (this.disposed || !seat.connected) return;
    const sanitized = this.sanitizeStateFor(seat.playerId);
    this.callbacks.sendToSeat(seat, sanitized.roundState);

    if (this.strokeHistory.length > 0 && this.phase === 'drawing') {
      for (let i = 0; i < this.strokeHistory.length; i += 32) {
        this.callbacks.sendToSeat(seat, {
          v: PROTOCOL_VERSION,
          t: 'sketch:ops',
          fromPlayerId: this.drawerPlayerId,
          ops: this.strokeHistory.slice(i, i + 32),
        });
      }
    }

    if (sanitized.drawerWordMessage) {
      this.callbacks.sendToSeat(seat, sanitized.drawerWordMessage);
    }
  }

  public selectWordChoice(playerId: string, wordIndex: number): boolean {
    if (this.disposed) return false;
    if (playerId !== this.drawerPlayerId) return false;
    if (
      this.fsmPhase !== 'WORD_SELECTION' &&
      this.fsmPhase !== 'DRAWING'
    ) {
      return false;
    }
    if (this.strokeHistory.length > 0 || this.guessedPlayerIds.size > 0) {
      return false;
    }
    const chosen = this.wordChoices[wordIndex];
    if (!chosen) return false;

    this.currentWord = chosen;
    this.usedWords.add(chosen);
    this.revealedIndices.clear();
    this.fsmPhase = 'DRAWING';
    this.phase = 'drawing';

    this.broadcastRoundState();
    const drawerSeat = this.room.seats.get(this.drawerPlayerId);
    if (drawerSeat && drawerSeat.connected) {
      const sanitized = this.sanitizeStateFor(drawerSeat.playerId);
      if (sanitized.drawerWordMessage) {
        this.callbacks.sendToSeat(drawerSeat, sanitized.drawerWordMessage);
      }
    }
    return true;
  }

  public handleOps(senderPlayerId: string, ops: SketchOp[]): boolean {
    if (this.disposed) return false;
    if (this.phase !== 'drawing') return false;
    if (senderPlayerId !== this.drawerPlayerId) return false;

    const relayedOps: SketchOp[] = [];

    for (const op of ops) {
      if (op.kind === 'select_word') {
        this.selectWordChoice(senderPlayerId, op.wordIndex);
        continue;
      }

      if (this.fsmPhase === 'WORD_SELECTION') {
        this.fsmPhase = 'DRAWING';
      }

      if (op.kind === 'clear') {
        this.strokeHistory = [];
        this.redoStack = [];
        relayedOps.push(op);
      } else if (op.kind === 'undo') {
        for (let i = this.strokeHistory.length - 1; i >= 0; i--) {
          const item = this.strokeHistory[i];
          if (item && (item.kind === 'stroke' || item.kind === 'fill')) {
            this.strokeHistory.splice(i, 1);
            this.redoStack.push(item);
            if (this.redoStack.length > MAX_SERVER_UNDO_STEPS) {
              this.redoStack.shift();
            }
            break;
          }
        }
        relayedOps.push(op);
      } else if (op.kind === 'redo') {
        const restored = this.redoStack.pop();
        if (restored) {
          this.strokeHistory.push(restored);
        }
        relayedOps.push(op);
      } else {
        this.redoStack = [];
        this.strokeHistory.push(op);
        if (this.strokeHistory.length > MAX_STROKE_HISTORY_OPS) {
          this.strokeHistory.splice(
            0,
            this.strokeHistory.length - MAX_STROKE_HISTORY_OPS
          );
        }
        relayedOps.push(op);
      }
    }

    if (relayedOps.length === 0) {
      return true;
    }

    const relayMsg: ServerMessage = {
      v: PROTOCOL_VERSION,
      t: 'sketch:ops',
      fromPlayerId: senderPlayerId,
      ops: relayedOps,
    };

    for (const peerSeat of this.room.seats.values()) {
      if (peerSeat.playerId === senderPlayerId) continue;
      if (!peerSeat.connected) continue;
      this.callbacks.sendToSeat(peerSeat, relayMsg);
    }

    return true;
  }

  public handleChatGuess(
    senderSeat: RoomSeat,
    rawText: string
  ): SketchChatEvalResult {
    if (this.disposed || this.phase !== 'drawing' || !this.currentWord) {
      return { suppressPublicChat: false };
    }

    const evalRes = evaluateGuessMatch(rawText, this.currentWord);
    if (!normalizeSketchGuess(rawText)) {
      return { suppressPublicChat: false };
    }

    // Drawer cannot type the secret word in chat
    if (senderSeat.playerId === this.drawerPlayerId) {
      if (evalRes.kind === 'exact' || evalRes.kind === 'spoiler') {
        this.callbacks.sendToSeat(senderSeat, {
          v: PROTOCOL_VERSION,
          t: 'sketch:hint',
          text: 'Your message contained the secret word and was hidden.',
        });
        return { suppressPublicChat: true };
      }
      return { suppressPublicChat: false };
    }

    // Solved Chat Isolation:
    // Players who already solved the word cannot spoil it, AND their chat messages
    // are routed strictly to the Solved Chat channel (other solved players + drawer)
    // so unsolved guessers never see hints from solved players!
    if (this.guessedPlayerIds.has(senderSeat.playerId)) {
      if (evalRes.kind === 'exact' || evalRes.kind === 'spoiler') {
        this.callbacks.sendToSeat(senderSeat, {
          v: PROTOCOL_VERSION,
          t: 'sketch:hint',
          text: 'You already guessed it — keep the word secret for others.',
        });
        return { suppressPublicChat: true };
      }

      const solvedChatEntry = {
        id: crypto.randomUUID(),
        roomCode: this.room.roomCode,
        playerId: senderSeat.playerId,
        displayName: `${senderSeat.displayName} [Solved]`,
        text: rawText.trim(),
        serverTimeMs: Date.now(),
      };

      for (const peer of this.room.seats.values()) {
        if (!peer.connected) continue;
        const canSeeSolvedChat =
          peer.playerId === this.drawerPlayerId ||
          this.guessedPlayerIds.has(peer.playerId) ||
          peer.isSpectator;
        if (canSeeSolvedChat) {
          this.callbacks.sendToSeat(peer, {
            v: PROTOCOL_VERSION,
            t: 'chat:message',
            message: solvedChatEntry,
          });
        }
      }
      return { suppressPublicChat: true };
    }

    // Exact match!
    if (evalRes.kind === 'exact') {
      const solveOrderIndex = this.guessedPlayerIds.size;
      this.guessedPlayerIds.add(senderSeat.playerId);

      const nextStreak = (this.comboStreaks.get(senderSeat.playerId) ?? 0) + 1;
      this.comboStreaks.set(senderSeat.playerId, nextStreak);

      const remainingSec = Math.max(0, (this.endsAtMs - Date.now()) / 1000);
      const totalSec = this.turnDurationMs / 1000;
      const scoreOut = calculateSketchSolveScore({
        mode: this.room.sketchRules.mode,
        remainingTimeSec: remainingSec,
        totalDrawTimeSec: totalSec,
        solveOrderIndex,
        consecutiveComboStreak: nextStreak,
      });

      this.scores.set(
        senderSeat.playerId,
        (this.scores.get(senderSeat.playerId) ?? 0) + scoreOut.guesserPoints
      );
      this.scores.set(
        this.drawerPlayerId,
        (this.scores.get(this.drawerPlayerId) ?? 0) +
          scoreOut.drawerBonusPoints
      );

      this.callbacks.broadcastSystemChat(
        this.room,
        `${senderSeat.displayName} guessed the word! (+${scoreOut.guesserPoints})`
      );
      this.broadcastRoundState();

      // Advance early if all active guessers have guessed
      const activeGuessers = Array.from(this.room.seats.values()).filter(
        (s) =>
          s.connected &&
          !s.isSpectator &&
          s.playerId !== this.drawerPlayerId
      );
      const allGuessed =
        activeGuessers.length > 0 &&
        activeGuessers.every((s) => this.guessedPlayerIds.has(s.playerId));
      if (allGuessed) {
        this.endTurnReveal();
      }

      return { suppressPublicChat: true };
    }

    // Close guess (Damerau-Levenshtein distance 1 or 2 on longer words)
    if (evalRes.kind === 'close') {
      this.callbacks.sendToSeat(senderSeat, {
        v: PROTOCOL_VERSION,
        t: 'sketch:hint',
        text: 'Close guess! Check your spelling.',
      });
    }

    return { suppressPublicChat: false };
  }

  public handlePlayerLeft(playerId: string): void {
    if (this.disposed) return;
    if (playerId === this.drawerPlayerId && this.phase === 'drawing') {
      this.callbacks.broadcastSystemChat(
        this.room,
        'Drawer disconnected. Moving to next turn.'
      );
      this.endTurnReveal();
    }
  }

  private pickWordChoicesForTurn(): string[] {
    const choices = pickWordChoices({
      count: 3,
      mode: this.room.sketchRules.mode,
      customWordsMode: this.room.sketchRules.customWordsMode,
      customWords: this.room.sketchRules.customWords,
      usedWords: this.usedWords,
      random: () => crypto.randomInt(0, 1_000_000) / 1_000_000,
    });
    return [...choices];
  }

  private pickNextDrawer(): RoomSeat | null {
    const connectedSeats = Array.from(this.room.seats.values()).filter(
      (s) => s.connected && !s.isSpectator
    );
    if (connectedSeats.length === 0) return null;

    for (const s of connectedSeats) {
      if (!this.drawerOrder.includes(s.playerId)) {
        this.drawerOrder.push(s.playerId);
      }
    }

    for (let attempts = 0; attempts < this.drawerOrder.length; attempts++) {
      const candidateId =
        this.drawerOrder[this.drawerIndex % this.drawerOrder.length]!;
      this.drawerIndex = (this.drawerIndex + 1) % this.drawerOrder.length;
      const seat = this.room.seats.get(candidateId);
      if (seat && seat.connected && !seat.isSpectator) {
        return seat;
      }
    }

    return connectedSeats[0] ?? null;
  }

  private beginNextTurn(): void {
    this.clearTimers();
    if (this.disposed) return;

    if (this.round >= this.totalRounds) {
      this.finishMatch();
      return;
    }

    const drawerSeat = this.pickNextDrawer();
    if (!drawerSeat) {
      this.finishMatch();
      return;
    }

    const effectiveSec =
      this.room.sketchRules.mode === 'SPEED_BLITZ'
        ? 30
        : this.room.sketchRules.drawTimeSec;
    this.turnDurationMs = Math.max(15_000, effectiveSec * 1_000);

    this.round += 1;
    this.drawerPlayerId = drawerSeat.playerId;

    // Transition through WORD_SELECTION -> DRAWING with 3 choices pre-populated
    this.fsmPhase = 'WORD_SELECTION';
    this.wordChoices = this.pickWordChoicesForTurn();
    this.currentWord = this.wordChoices[0] ?? 'lighthouse';
    this.usedWords.add(this.currentWord);
    this.revealedIndices.clear();
    this.guessedPlayerIds.clear();
    this.strokeHistory = [];
    this.redoStack = [];
    this.fsmPhase = 'DRAWING';
    this.phase = 'drawing';
    this.endsAtMs = Date.now() + this.turnDurationMs;

    if (!this.scores.has(drawerSeat.playerId)) {
      this.scores.set(drawerSeat.playerId, 0);
    }

    this.broadcastRoundState();

    // Clear canvases on clients at turn start
    const clearMsg: ServerMessage = {
      v: PROTOCOL_VERSION,
      t: 'sketch:ops',
      fromPlayerId: this.drawerPlayerId,
      ops: [{ kind: 'clear' }],
    };
    for (const seat of this.room.seats.values()) {
      if (seat.connected) {
        this.callbacks.sendToSeat(seat, clearMsg);
      }
    }

    // Send the secret word & 3 choices ONLY to the drawer via sanitizeStateFor
    const drawerSanitized = this.sanitizeStateFor(drawerSeat.playerId);
    if (drawerSanitized.drawerWordMessage) {
      this.callbacks.sendToSeat(drawerSeat, drawerSanitized.drawerWordMessage);
    }

    // Schedule progressive letter hints at 50% and 75% elapsed time (except in HIDDEN mode)
    if (this.room.sketchRules.mode !== 'HIDDEN') {
      const hintStepMs = Math.max(8_000, Math.floor(this.turnDurationMs * 0.35));
      this.hintInterval = setInterval(() => {
        this.revealNextHintLetter();
      }, hintStepMs);
    }

    this.roundTimer = setTimeout(() => {
      this.endTurnReveal();
    }, this.turnDurationMs);
  }

  private revealNextHintLetter(): void {
    if (
      this.disposed ||
      this.phase !== 'drawing' ||
      this.room.sketchRules.mode === 'HIDDEN'
    ) {
      return;
    }
    const chars = Array.from(this.currentWord);
    const eligibleIndices: number[] = [];
    chars.forEach((ch, idx) => {
      if (ch !== ' ' && ch !== '-' && !this.revealedIndices.has(idx)) {
        eligibleIndices.push(idx);
      }
    });

    const maxReveals = Math.max(1, Math.floor(eligibleIndices.length * 0.4));
    if (
      this.revealedIndices.size >= maxReveals ||
      eligibleIndices.length <= 2
    ) {
      return;
    }

    const pick =
      eligibleIndices[crypto.randomInt(0, eligibleIndices.length)]!;
    this.revealedIndices.add(pick);
    this.broadcastRoundState();
  }

  private endTurnReveal(): void {
    this.clearTimers();
    if (this.disposed || this.phase !== 'drawing') return;

    // Reset combo streaks for players who missed this turn
    for (const seat of this.room.seats.values()) {
      if (
        seat.playerId !== this.drawerPlayerId &&
        !this.guessedPlayerIds.has(seat.playerId)
      ) {
        this.comboStreaks.set(seat.playerId, 0);
      }
    }

    this.fsmPhase = 'TURN_END';
    this.phase = 'reveal';
    this.endsAtMs = Date.now() + REVEAL_DURATION_MS;
    this.callbacks.broadcastSystemChat(
      this.room,
      `Round ${this.round} complete — the word was "${this.currentWord}".`
    );
    this.broadcastRoundState();

    this.revealTimer = setTimeout(() => {
      this.beginNextTurn();
    }, REVEAL_DURATION_MS);
  }

  private finishMatch(): void {
    this.clearTimers();
    if (this.disposed) return;

    this.fsmPhase = 'GAME_OVER';
    this.phase = 'finished';
    this.endsAtMs = Date.now();
    this.broadcastRoundState();
    this.callbacks.broadcastSystemChat(
      this.room,
      'Sketch match finished! Host can return to lobby or start a new match.'
    );
    this.callbacks.onMatchFinished(this.room);
  }

  private broadcastRoundState(): void {
    for (const seat of this.room.seats.values()) {
      if (seat.connected) {
        const sanitized = this.sanitizeStateFor(seat.playerId);
        this.callbacks.sendToSeat(seat, sanitized.roundState);
      }
    }
  }

  private clearTimers(): void {
    if (this.roundTimer) {
      clearTimeout(this.roundTimer);
      this.roundTimer = null;
    }
    if (this.revealTimer) {
      clearTimeout(this.revealTimer);
      this.revealTimer = null;
    }
    if (this.hintInterval) {
      clearInterval(this.hintInterval);
      this.hintInterval = null;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.clearTimers();
  }
}
