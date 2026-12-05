/**
 * Normalizes a Sketch guess or target prompt for fair comparison:
 * - Lowercases
 * - Strips diacritics
 * - Collapses hyphens and punctuation to single spaces
 */
export function normalizeSketchGuess(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Computes optimal string alignment / true Damerau-Levenshtein distance
 * supporting insertions, deletions, substitutions, and adjacent transpositions
 * (e.g., "ligthhouse" <-> "lighthouse" has distance 1).
 */
export function damerauLevenshteinDistance(a: string, b: string): number {
  const s = normalizeSketchGuess(a);
  const t = normalizeSketchGuess(b);
  const m = s.length;
  const n = t.length;

  if (m === 0) return n;
  if (n === 0) return m;
  if (s === t) return 0;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let best = Math.min(
        dp[i - 1]![j]! + 1, // deletion
        dp[i]![j - 1]! + 1, // insertion
        dp[i - 1]![j - 1]! + cost // substitution
      );

      if (
        i > 1 &&
        j > 1 &&
        s[i - 1] === t[j - 2] &&
        s[i - 2] === t[j - 1]
      ) {
        best = Math.min(best, dp[i - 2]![j - 2]! + 1); // adjacent transposition
      }

      dp[i]![j] = best;
    }
  }

  return dp[m]![n]!;
}

/**
 * Alias for backward-compatibility with existing callers.
 */
export const levenshteinDistance = damerauLevenshteinDistance;

export type GuessMatchKind = 'exact' | 'close' | 'spoiler' | 'none';

/**
 * Evaluates a player's chat message against the secret target word:
 * - 'exact': normalized guess equals normalized target word
 * - 'close': Damerau-Levenshtein distance === 1 (or === 2 for words >= 9 chars)
 * - 'spoiler': message contains the full secret word inside a longer phrase
 * - 'none': unrelated guess
 */
export function evaluateGuessMatch(
  rawGuess: string,
  targetWord: string
): {
  readonly kind: GuessMatchKind;
  readonly distance: number;
} {
  const normGuess = normalizeSketchGuess(rawGuess);
  const normTarget = normalizeSketchGuess(targetWord);

  if (!normGuess || !normTarget) {
    return { kind: 'none', distance: normTarget.length };
  }

  if (normGuess === normTarget) {
    return { kind: 'exact', distance: 0 };
  }

  const dist = damerauLevenshteinDistance(normGuess, normTarget);
  const maxCloseDist = normTarget.length >= 9 ? 2 : 1;
  if (normTarget.length >= 4 && dist > 0 && dist <= maxCloseDist) {
    return { kind: 'close', distance: dist };
  }

  if (normTarget.length >= 3 && normGuess.includes(normTarget)) {
    return { kind: 'spoiler', distance: dist };
  }

  return { kind: 'none', distance: dist };
}
