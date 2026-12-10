import type {
  BureauEndingVerdict,
  BureauPhase,
  BureauRole,
  DetectiveWardrobeConfig,
} from '../../../shared/protocol.ts';
import type { RadioBulletinEvent } from '../instruments/PhoneInstrument.ts';

export const BUREAU_CASE_02_UNLOCKED_KEY = 'bureau13_case02_unlocked_v1';

export type Case01ObjectiveStepId =
  | 'minute0_camera_window'
  | 'minute0_answer_line2'
  | 'act1_investigate_sites'
  | 'act2_confront_pratap'
  | 'act3_recover_roll09'
  | 'act3_invert_roll09'
  | 'climax_final_lockin'
  | 'ending_solved'
  | 'ending_unsolved';

export interface Case01ObjectiveChip {
  readonly stepId: Case01ObjectiveStepId;
  readonly actLabel: string;
  readonly clockHint: string;
  readonly headline: string;
  readonly subtext: string;
  readonly urgent: boolean;
  readonly recommendedLocationId?:
    | 'bureau_hq'
    | 'signal_cabin_4'
    | 'mortuary_annex'
    | 'quarters_14b'
    | 'parcel_godown';
}

export interface SquadDetectiveSummaryEntry {
  readonly playerId: string;
  readonly displayName: string;
  readonly role: BureauRole;
  readonly wardrobe: DetectiveWardrobeConfig;
}

export interface SquadForensicSummary {
  readonly outcome: 'CASE_ARCHIVED' | 'CASE_CLOSED_UNSOLVED';
  readonly finalClockLabel: string;
  readonly minutesElapsed: number;
  readonly cluesPinnedCount: number;
  readonly redStringsLinkedCount: number;
  readonly subbaRaoCallsMade: number;
  readonly witnessesLostCount: number;
  readonly solvedPinsCount: number;
  readonly totalPinsCount: number;
  readonly case02Unlocked: boolean;
  readonly squadMembers: readonly SquadDetectiveSummaryEntry[];
}

export interface Case01DirectorSnapshot {
  readonly phase: BureauPhase;
  readonly objective: Case01ObjectiveChip;
  readonly minute0PhotoPinned: boolean;
  readonly line2JobAccepted: boolean;
  readonly pratapConfessed: boolean;
  readonly cardboardUndersideUnlocked: boolean;
  readonly roll09Inverted: boolean;
  readonly breakerTripped: boolean;
  readonly finalLockInArmed: boolean;
  readonly finalLockInUsed: boolean;
  readonly subbaRaoCallsCount: number;
  readonly witnessesLostCount: number;
  readonly discoveredFieldClueIds: readonly string[];
  readonly thunderIntensity01: number;
  readonly activeRadioBulletin: RadioBulletinEvent | null;
  readonly minute0PhotoDataUrl: string | null;
  readonly endingVerdict: BureauEndingVerdict | null;
  readonly case02Unlocked: boolean;
}

export interface Case01DirectorCallbacks {
  readonly onSnapshotChange?: (snapshot: Case01DirectorSnapshot) => void;
  readonly onTriggerLine2Ring?: (briefing: {
    readonly headline: string;
    readonly detail: string;
  }) => void;
  readonly onRadioBulletin?: (
    bulletin: RadioBulletinEvent,
    thunderIntensity01: number
  ) => void;
  readonly onPratapConfessedUnlockBox?: () => void;
  readonly onBreakerTripClimax?: (reason: 'clock_0405' | 'roll09_inverted') => void;
  readonly onEndingTriggered?: (
    verdict: BureauEndingVerdict,
    phase: 'ENDING_SOLVED' | 'ENDING_UNSOLVED'
  ) => void;
}

export interface Case01DirectorOptions {
  /** Delay in ms before a Subba Rao Line 2 call triggers a witness death radio bulletin (default: 45,000 ms). */
  readonly radioBulletinDelayMs?: number;
  readonly callbacks?: Case01DirectorCallbacks;
}

interface WitnessBulletinTemplate {
  readonly id: string;
  readonly witnessName: string;
  readonly headline: string;
  readonly body: string;
  readonly frequencyLabel: string;
}

export const WITNESS_DEATH_BULLETINS: readonly WitnessBulletinTemplate[] = [
  {
    id: 'bulletin_witness_venkat_1142',
    witnessName: 'Signalman Venkat Rao',
    frequencyLabel: 'ALL INDIA RADIO · SECUNDERABAD MW 738 kHz',
    headline: 'BREAKING: SIGNALMAN VENKAT RAO FOUND DEAD AT CABIN 4',
    body: 'Railway police classify the Yard 4 fall as accidental. Witnesses note his brass railway watch shattered cleanly at 11:42 — minutes after he spoke of a daytime derailment.',
  },
  {
    id: 'bulletin_witness_narsing_1142',
    witnessName: 'Mortuary Clerk Narsing',
    frequencyLabel: 'ALL INDIA RADIO · SECUNDERABAD MW 738 kHz',
    headline: 'BREAKING: GANDHI MORTUARY NIGHT CLERK COLLAPSES ON DUTY',
    body: 'Authorities rule out foul play in Ward C after a sudden breaker surge knocked out the corridor lamps. The annex wall clock stopped at 11:42.',
  },
  {
    id: 'bulletin_witness_tea_boy_1142',
    witnessName: 'Yard 4 Tea Stall Informant',
    frequencyLabel: 'ALL INDIA RADIO · SECUNDERABAD MW 738 kHz',
    headline: 'SPECIAL FLASH: FATAL ACCIDENT NEAR SECUNDERABAD CROSSING 4',
    body: 'A young tea stall witness was struck beside the level-crossing gate during heavy monsoon rain. Only a crushed 11:42 timepiece was recovered.',
  },
];

export function isCase02Unlocked(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(BUREAU_CASE_02_UNLOCKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistCase02Unlocked(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(BUREAU_CASE_02_UNLOCKED_KEY, '1');
  } catch {
    // Ignore storage quota / private mode failures
  }
}

/**
 * Complete Narrative State Machine for **Bureau 13: Case 01 — The Exposure**.
 *
 * Orchestrates:
 * - Minute-0 Onboarding Flow (11:15 PM SLR Camera -> Deccan Tea Stall photo -> Corkboard pin -> Red Line 2 ring)
 * - Dynamic Act Escalation & 45-second breaking Secunderabad radio bulletins (witness deaths at 11:42 + thunder escalation)
 * - Pratap's Platform 6 Confession -> Unlocking underside of dusty cardboard box beneath Room 13's frozen 11:42 wall clock -> Roll #09 Negative Invert
 * - 04:05 AM Power-Breaker Climax (ELECTRIC_SPARK, tungsten blackout, crimson safelight, 04:10 AM Express horn, ONE Final 5-Pin Lock-In)
 * - Dual Endings (`CASE ARCHIVED` vs. `CASE CLOSED — UNSOLVED`) + Case 02 unlock persistence.
 */
export class Case01Director {
  private readonly radioBulletinDelayMs: number;
  private readonly callbacks: Case01DirectorCallbacks;
  private readonly pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  private phase: BureauPhase = 'MINUTE_ZERO';
  private minute0PhotoPinned = false;
  private minute0PhotoDataUrl: string | null = null;
  private line2JobAccepted = false;
  private pratapConfessed = false;
  private cardboardUndersideUnlocked = false;
  private roll09Recovered = false;
  private roll09Inverted = false;
  private breakerTripped = false;
  private finalLockInArmed = false;
  private finalLockInUsed = false;
  private subbaRaoCallsCount = 0;
  private witnessesLostCount = 0;
  private readonly discoveredFieldClues = new Set<string>();
  private thunderIntensity01 = 0.15;
  private activeRadioBulletin: RadioBulletinEvent | null = null;
  private endingVerdict: BureauEndingVerdict | null = null;
  private case02Unlocked: boolean = isCase02Unlocked();
  private disposed = false;

  constructor(options?: Case01DirectorOptions) {
    this.radioBulletinDelayMs = options?.radioBulletinDelayMs ?? 45_000;
    this.callbacks = options?.callbacks ?? {};
  }

  /**
   * Called when a player photographs the Deccan Tea Stall watcher from Bureau 13's
   * north rain window and pins it to the South Wall Corkboard.
   * Immediately triggers the Rotary Phone with Red Line 2 glowing.
   */
  public recordMinute0PhotoPinned(dataUrl?: string | null): boolean {
    if (this.isEnded()) return false;
    if (dataUrl) {
      this.minute0PhotoDataUrl = dataUrl;
    }
    this.discoveredFieldClues.add('minute0_tea_stall');
    if (this.minute0PhotoPinned) {
      this.emitSnapshot();
      return false;
    }
    this.minute0PhotoPinned = true;
    this.callbacks.onTriggerLine2Ring?.({
      headline: 'Red Line 2 Ringing — Incoming Caller: Subba Rao',
      detail:
        'Pick up the Bakelite Rotary Phone [6]. A frantic voice offers ₹500 to recover Keshav\'s brass watch (11:42) and missing Roll #09 before 04:10 AM.',
    });
    this.emitSnapshot();
    return true;
  }

  /**
   * Called when the player answers Red Line 2 for the initial Minute-0 briefing.
   */
  public recordLine2JobAccepted(): void {
    if (this.isEnded()) return;
    this.line2JobAccepted = true;
    if (this.phase === 'MINUTE_ZERO') {
      this.phase = 'ACT_1';
    }
    this.emitSnapshot();
  }

  /**
   * Tracks field clue discoveries across Secunderabad sites and naturally advances
   * `ACT_1 -> ACT_2` once 2+ field leads have been uncovered even if the player
   * has not requested extra Line 2 advances.
   */
  public recordFieldClueDiscovered(clueId: string): void {
    if (this.isEnded()) return;
    this.discoveredFieldClues.add(clueId);
    if (clueId === 'site4_pratap_confession_roll09') {
      this.recordPratapConfessed();
      return;
    }
    const fieldSiteClueCount = Array.from(this.discoveredFieldClues).filter(
      (id) =>
        id.startsWith('site1_') ||
        id.startsWith('site2_') ||
        id.startsWith('site3_')
    ).length;
    if (
      (this.phase === 'MINUTE_ZERO' || this.phase === 'ACT_1') &&
      fieldSiteClueCount >= 2
    ) {
      this.line2JobAccepted = true;
      this.phase = 'ACT_2';
    }
    this.emitSnapshot();
  }

  /**
   * Called whenever the Lead Investigator calls Subba Rao on Line 2 to report a lead
   * and collect a ₹500 expense advance. Schedules a breaking Secunderabad radio bulletin
   * 45 seconds later announcing that witness's "accidental" death at 11:42 and intensifying
   * monsoon thunder.
   */
  public recordSubbaRaoLeadCall(): {
    readonly callNumber: number;
    readonly scheduledDelayMs: number;
  } {
    if (this.isEnded()) {
      return { callNumber: this.subbaRaoCallsCount, scheduledDelayMs: 0 };
    }
    this.line2JobAccepted = true;
    if (this.phase === 'MINUTE_ZERO') {
      this.phase = 'ACT_1';
    }

    const idx = Math.min(
      WITNESS_DEATH_BULLETINS.length - 1,
      this.subbaRaoCallsCount
    );
    this.subbaRaoCallsCount += 1;
    const template = WITNESS_DEATH_BULLETINS[idx]!;
    const delayMs = this.radioBulletinDelayMs;

    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      if (this.disposed || this.isEnded()) return;
      this.deliverRadioBulletin(template);
    }, delayMs);
    this.pendingTimers.add(timer);

    this.emitSnapshot();
    return {
      callNumber: this.subbaRaoCallsCount,
      scheduledDelayMs: delayMs,
    };
  }

  private deliverRadioBulletin(template: WitnessBulletinTemplate): void {
    this.witnessesLostCount = Math.min(
      WITNESS_DEATH_BULLETINS.length,
      this.witnessesLostCount + 1
    );
    this.thunderIntensity01 = Math.min(
      1.0,
      Number((0.15 + this.witnessesLostCount * 0.28).toFixed(2))
    );
    const bulletin: RadioBulletinEvent = {
      id: template.id,
      headline: template.headline,
      body: template.body,
      frequencyLabel: template.frequencyLabel,
    };
    this.activeRadioBulletin = bulletin;
    if (this.phase === 'ACT_1' && this.witnessesLostCount >= 1) {
      this.phase = 'ACT_2';
    }
    this.callbacks.onRadioBulletin?.(bulletin, this.thunderIntensity01);
    this.emitSnapshot();
  }

  /**
   * Called when Field Scouts question bound Inspector Pratap at Platform 6 Parcel Godown.
   * Unlocks the underside of the dusty cardboard box beneath Room 13's frozen 11:42 wall clock.
   */
  public recordPratapConfessed(): boolean {
    if (this.isEnded()) return false;
    this.discoveredFieldClues.add('site4_pratap_confession_roll09');
    if (this.pratapConfessed) return false;
    this.pratapConfessed = true;
    this.cardboardUndersideUnlocked = true;
    this.phase = 'ACT_3_CLIMAX';
    this.callbacks.onPratapConfessedUnlockBox?.();
    this.emitSnapshot();
    return true;
  }

  /**
   * Called when players flip the dusty cardboard box underside and rip off Roll #09.
   */
  public recordRoll09Recovered(): void {
    if (this.isEnded()) return;
    this.discoveredFieldClues.add('pin_roll_09_canister');
    this.cardboardUndersideUnlocked = true;
    this.roll09Recovered = true;
    this.phase = 'ACT_3_CLIMAX';
    this.emitSnapshot();
  }

  /**
   * Called when Darkroom Tech develops the "blank white" Roll #09 print and toggles Negative Invert,
   * exposing Subba Rao & Inspector Pratap in midday sun and triggering the 04:05 AM Power-Breaker Climax.
   */
  public recordRoll09Inverted(): void {
    if (this.isEnded()) return;
    this.discoveredFieldClues.add('pin_darkroom_roll09_bribe');
    this.roll09Recovered = true;
    this.roll09Inverted = true;
    this.triggerPowerBreakerClimax('roll09_inverted');
  }

  /**
   * Syncs in-game clock progression (0..295 minutes from 11:15 PM -> 04:10 AM).
   * At 04:05 AM (5 minutes left, elapsed >= 290) trips the main power breaker;
   * at 04:10 AM (elapsed >= 295) seals Ending B (`CASE CLOSED — UNSOLVED`).
   */
  public syncNightClock(inGameMinutesElapsed: number): void {
    if (this.isEnded()) return;
    if (inGameMinutesElapsed >= 290 && !this.breakerTripped) {
      this.triggerPowerBreakerClimax('clock_0405');
    }
    if (inGameMinutesElapsed >= 295) {
      this.triggerTimeExpired();
    }
  }

  /**
   * Trips Bureau 13's main electrical breaker (`ELECTRIC_SPARK`), extinguishes tungsten bulbs
   * (leaving crimson darkroom safelight + flashlights), rumbles the 04:10 AM Express horn,
   * and arms the ONE Final 5-Pin Lock-In.
   */
  public triggerPowerBreakerClimax(
    reason: 'clock_0405' | 'roll09_inverted'
  ): boolean {
    if (this.isEnded() || this.breakerTripped) return false;
    this.breakerTripped = true;
    this.finalLockInArmed = true;
    this.phase = 'ACT_3_CLIMAX';
    this.thunderIntensity01 = 1.0;
    this.callbacks.onBreakerTripClimax?.(reason);
    this.emitSnapshot();
    return true;
  }

  /**
   * Evaluates a Final 5-Pin Reconstruction submission in solo mode (or mirrors server verdict).
   * Once the 04:05 AM Power-Breaker Climax is active, the squad gets ONE Final 5-Pin Lock-In:
   * - All 5 pins right -> Ending A (`CASE ARCHIVED`) + unlocks Case 02 slot.
   * - Any pin wrong during Climax Lock-In -> Ending B (`CASE CLOSED — UNSOLVED`).
   */
  public submitFinalReconstructionLockIn(result: {
    readonly allCorrect: boolean;
    readonly solvedCount: number;
    readonly totalSlots: number;
    readonly summary: string;
  }): {
    readonly ended: boolean;
    readonly phase: BureauPhase;
    readonly verdict: BureauEndingVerdict | null;
  } {
    if (this.isEnded()) {
      return { ended: true, phase: this.phase, verdict: this.endingVerdict };
    }

    if (result.allCorrect) {
      this.finalLockInUsed = true;
      this.phase = 'ENDING_SOLVED';
      this.case02Unlocked = true;
      persistCase02Unlocked();
      this.endingVerdict = {
        solved: true,
        solvedCount: result.totalSlots,
        totalSlots: result.totalSlots,
        summary: result.summary,
      };
      this.clearPendingTimers();
      this.callbacks.onEndingTriggered?.(this.endingVerdict, 'ENDING_SOLVED');
      this.emitSnapshot();
      return { ended: true, phase: this.phase, verdict: this.endingVerdict };
    }

    // During 04:05 AM Climax, ONE wrong Final 5-Pin Lock-In immediately seals Ending B!
    if (this.breakerTripped || this.finalLockInArmed) {
      this.finalLockInUsed = true;
      this.phase = 'ENDING_UNSOLVED';
      this.endingVerdict = {
        solved: false,
        solvedCount: result.solvedCount,
        totalSlots: result.totalSlots,
        summary:
          'Final 5-Pin Reconstruction rejected at 04:09 AM. The 04:10 AM Express cleared Yard 4 and Line 2 clicked onto speaker.',
      };
      this.clearPendingTimers();
      this.callbacks.onEndingTriggered?.(this.endingVerdict, 'ENDING_UNSOLVED');
      this.emitSnapshot();
      return { ended: true, phase: this.phase, verdict: this.endingVerdict };
    }

    return { ended: false, phase: this.phase, verdict: null };
  }

  public triggerTimeExpired(): void {
    if (this.isEnded()) return;
    this.phase = 'ENDING_UNSOLVED';
    this.endingVerdict = {
      solved: false,
      solvedCount: 0,
      totalSlots: 5,
      summary:
        '04:10 AM — The Secunderabad Express cleared Platform 6 before the dossier could be sealed.',
    };
    this.clearPendingTimers();
    this.callbacks.onEndingTriggered?.(this.endingVerdict, 'ENDING_UNSOLVED');
    this.emitSnapshot();
  }

  /**
   * Synchronizes authoritative multiplayer verdict/phase from the server.
   */
  public syncServerVerdict(
    phase: BureauPhase,
    verdict: BureauEndingVerdict | null
  ): void {
    if (phase === 'ENDING_SOLVED' && verdict) {
      this.phase = 'ENDING_SOLVED';
      this.endingVerdict = verdict;
      this.case02Unlocked = true;
      persistCase02Unlocked();
      this.clearPendingTimers();
      this.emitSnapshot();
    } else if (phase === 'ENDING_UNSOLVED' && verdict) {
      this.phase = 'ENDING_UNSOLVED';
      this.endingVerdict = verdict;
      this.clearPendingTimers();
      this.emitSnapshot();
    }
  }

  public computeObjectiveChip(): Case01ObjectiveChip {
    if (this.phase === 'ENDING_SOLVED') {
      return {
        stepId: 'ending_solved',
        actLabel: 'CASE ARCHIVED',
        clockHint: 'DECCAN SUNRISE',
        headline: 'Case 01 — The Exposure Solved',
        subtext: 'Subba Rao cover-up exposed and Platform 6 rig defused.',
        urgent: false,
        recommendedLocationId: 'bureau_hq',
      };
    }
    if (this.phase === 'ENDING_UNSOLVED') {
      return {
        stepId: 'ending_unsolved',
        actLabel: 'CASE CLOSED — UNSOLVED',
        clockHint: '04:10 AM',
        headline: 'The 04:10 AM Express Cleared Yard 4',
        subtext: 'Bureau 13 dossier sealed.',
        urgent: true,
        recommendedLocationId: 'bureau_hq',
      };
    }
    if (this.breakerTripped) {
      return {
        stepId: 'climax_final_lockin',
        actLabel: '04:05 AM CLIMAX',
        clockHint: 'ONE FINAL LOCK-IN',
        headline: 'Main Breaker Tripped — Lock Final 5-Pin Board [3]',
        subtext:
          'You have ONE Final 5-Pin Lock-In on the South Wall Corkboard before the 04:10 AM Express.',
        urgent: true,
        recommendedLocationId: 'bureau_hq',
      };
    }
    if (!this.minute0PhotoPinned) {
      return {
        stepId: 'minute0_camera_window',
        actLabel: 'MINUTE 0 · 11:15 PM',
        clockHint: 'NORTH WINDOW',
        headline: 'Test the 35mm camera [2] at the north window',
        subtext:
          'Frame the match flame beneath the Deccan Tea Stall awning and press [Space] to pin it to the Corkboard.',
        urgent: false,
        recommendedLocationId: 'bureau_hq',
      };
    }
    if (!this.line2JobAccepted) {
      return {
        stepId: 'minute0_answer_line2',
        actLabel: 'MINUTE 0 · LINE 2',
        clockHint: 'ROTARY PHONE [6]',
        headline: 'Answer Line 2 on the desk phone [6]',
        subtext:
          'Red Line 2 bulb is glowing. Subba Rao is offering ₹500 to trace Keshav\'s 11:42 brass watch and Roll #09.',
        urgent: true,
        recommendedLocationId: 'bureau_hq',
      };
    }
    if (this.roll09Recovered && !this.roll09Inverted) {
      return {
        stepId: 'act3_invert_roll09',
        actLabel: 'ACT III · DARKROOM',
        clockHint: 'ENLARGER [4]',
        headline: 'Develop Roll #09 & toggle Negative Invert [4]',
        subtext:
          'Carry Roll #09 into the Crimson Darkroom, dip the "blank white" print, and toggle Negative Invert.',
        urgent: true,
        recommendedLocationId: 'bureau_hq',
      };
    }
    if (this.cardboardUndersideUnlocked && !this.roll09Recovered) {
      return {
        stepId: 'act3_recover_roll09',
        actLabel: 'ACT III · ROOM 13',
        clockHint: 'FROZEN 11:42 CLOCK',
        headline: 'Inspect the underside of the dusty box beneath the 11:42 clock',
        subtext:
          'Pratap confessed: rotate the "Prev. Tenant — Room 13" carton upside down to rip off Roll #09.',
        urgent: true,
        recommendedLocationId: 'bureau_hq',
      };
    }
    if (this.phase === 'ACT_2') {
      return {
        stepId: 'act2_confront_pratap',
        actLabel: 'ACT II · DISPATCH [M]',
        clockHint: 'PLATFORM 6 GODOWN',
        headline: 'Confront Inspector Pratap at Platform 6 Parcel Godown',
        subtext:
          'Cross-check Locker #07 and the Audio crossing-bell echo, then press [M] to dispatch to the Godown.',
        urgent: false,
        recommendedLocationId: 'parcel_godown',
      };
    }

    const hasSignalClue = Array.from(this.discoveredFieldClues).some((id) =>
      id.startsWith('site1_')
    );
    const hasMortuaryClue = Array.from(this.discoveredFieldClues).some((id) =>
      id.startsWith('site2_')
    );
    const nextSite = !hasSignalClue
      ? 'signal_cabin_4'
      : !hasMortuaryClue
        ? 'mortuary_annex'
        : 'quarters_14b';
    const headline = !hasSignalClue
      ? 'Travel to Signal Cabin 4 via the Dispatch Map [M]'
      : !hasMortuaryClue
        ? 'Travel to Gandhi Mortuary Annex via the Dispatch Map [M]'
        : "Travel to Keshav's Quarters 14B via the Dispatch Map [M]";

    return {
      stepId: 'act1_investigate_sites',
      actLabel: 'ACT I · SECUNDERABAD',
      clockHint: 'DISPATCH MAP [M]',
      headline,
      subtext:
        'Open the Dispatch Map [M] to inspect Signal Cabin 4, Mortuary Annex, and Quarters 14B.',
      urgent: false,
      recommendedLocationId: nextSite,
    };
  }

  public getSnapshot(): Case01DirectorSnapshot {
    return {
      phase: this.phase,
      objective: this.computeObjectiveChip(),
      minute0PhotoPinned: this.minute0PhotoPinned,
      line2JobAccepted: this.line2JobAccepted,
      pratapConfessed: this.pratapConfessed,
      cardboardUndersideUnlocked: this.cardboardUndersideUnlocked,
      roll09Inverted: this.roll09Inverted,
      breakerTripped: this.breakerTripped,
      finalLockInArmed: this.finalLockInArmed,
      finalLockInUsed: this.finalLockInUsed,
      subbaRaoCallsCount: this.subbaRaoCallsCount,
      witnessesLostCount: this.witnessesLostCount,
      discoveredFieldClueIds: Array.from(this.discoveredFieldClues),
      thunderIntensity01: this.thunderIntensity01,
      activeRadioBulletin: this.activeRadioBulletin
        ? { ...this.activeRadioBulletin }
        : null,
      minute0PhotoDataUrl: this.minute0PhotoDataUrl,
      endingVerdict: this.endingVerdict ? { ...this.endingVerdict } : null,
      case02Unlocked: this.case02Unlocked,
    };
  }

  private isEnded(): boolean {
    return this.phase === 'ENDING_SOLVED' || this.phase === 'ENDING_UNSOLVED';
  }

  private emitSnapshot(): void {
    this.callbacks.onSnapshotChange?.(this.getSnapshot());
  }

  private clearPendingTimers(): void {
    for (const t of this.pendingTimers) {
      clearTimeout(t);
    }
    this.pendingTimers.clear();
  }

  public dispose(): void {
    this.disposed = true;
    this.clearPendingTimers();
  }
}

export function buildSquadForensicSummary(params: {
  readonly solved: boolean;
  readonly finalClockLabel: string;
  readonly minutesElapsed: number;
  readonly cluesPinnedCount: number;
  readonly redStringsLinkedCount: number;
  readonly subbaRaoCallsMade: number;
  readonly witnessesLostCount: number;
  readonly solvedPinsCount: number;
  readonly totalPinsCount: number;
  readonly squadMembers: readonly SquadDetectiveSummaryEntry[];
}): SquadForensicSummary {
  return {
    outcome: params.solved ? 'CASE_ARCHIVED' : 'CASE_CLOSED_UNSOLVED',
    finalClockLabel: params.finalClockLabel,
    minutesElapsed: params.minutesElapsed,
    cluesPinnedCount: params.cluesPinnedCount,
    redStringsLinkedCount: params.redStringsLinkedCount,
    subbaRaoCallsMade: params.subbaRaoCallsMade,
    witnessesLostCount: params.witnessesLostCount,
    solvedPinsCount: params.solvedPinsCount,
    totalPinsCount: params.totalPinsCount,
    case02Unlocked: params.solved || isCase02Unlocked(),
    squadMembers: params.squadMembers,
  };
}
