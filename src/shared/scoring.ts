import type { SketchMode } from './protocol.ts';

export interface SketchScoreInput {
  readonly mode: SketchMode;
  readonly remainingTimeSec: number;
  readonly totalDrawTimeSec: number;
  readonly solveOrderIndex: number; // 0 for 1st solver, 1 for 2nd solver, etc.
  readonly consecutiveComboStreak?: number;
}

export interface SketchScoreResult {
  readonly guesserPoints: number;
  readonly drawerBonusPoints: number;
  readonly modeMultiplier: number;
}

export function getModePointMultiplier(mode: SketchMode): number {
  switch (mode) {
    case 'SPEED_BLITZ':
      return 1.5;
    case 'BLIND_INK':
      return 1.35;
    case 'HIDDEN':
      return 1.25;
    case 'COMBO':
      return 1.2;
    case 'CLASSIC':
    default:
      return 1.0;
  }
}

/**
 * Calculates deterministic points for a correct Sketch guess and the drawer's bonus.
 */
export function calculateSketchSolveScore(
  input: SketchScoreInput
): SketchScoreResult {
  const totalSec = Math.max(5, input.totalDrawTimeSec);
  const remSec = Math.max(0, Math.min(totalSec, input.remainingTimeSec));
  const timeFraction = remSec / totalSec;

  // Base points: 100 minimum + up to 400 time bonus + first-solver podium bonus
  const firstSolverBonus =
    input.solveOrderIndex === 0
      ? 60
      : input.solveOrderIndex === 1
        ? 30
        : input.solveOrderIndex === 2
          ? 15
          : 0;

  const rawGuesser = 100 + Math.round(timeFraction * 340) + firstSolverBonus;
  const modeMultiplier = getModePointMultiplier(input.mode);

  // Streak bonus in COMBO mode
  const streakMultiplier =
    input.mode === 'COMBO' && (input.consecutiveComboStreak ?? 0) > 1
      ? 1 + Math.min(0.5, (input.consecutiveComboStreak! - 1) * 0.1)
      : 1;

  const guesserPoints = Math.round(
    rawGuesser * modeMultiplier * streakMultiplier
  );

  // Drawer earns 75 base + 25 for first solve, scaled by mode
  const rawDrawer = input.solveOrderIndex === 0 ? 100 : 75;
  const drawerBonusPoints = Math.round(rawDrawer * modeMultiplier);

  return {
    guesserPoints,
    drawerBonusPoints,
    modeMultiplier,
  };
}

/**
 * Builds a masked word string with spaces preserved and optional revealed character indices.
 * In HIDDEN mode, no characters are ever revealed before TURN_END.
 */
export function buildProgressiveMaskedWord(
  word: string,
  revealedIndices: ReadonlySet<number>,
  mode: SketchMode = 'CLASSIC'
): string {
  const effectiveRevealed = mode === 'HIDDEN' ? new Set<number>() : revealedIndices;
  return Array.from(word)
    .map((ch, idx) => {
      if (ch === ' ') return '  ';
      if (ch === '-') return '-';
      return effectiveRevealed.has(idx) ? ch : '_';
    })
    .join(' ');
}
