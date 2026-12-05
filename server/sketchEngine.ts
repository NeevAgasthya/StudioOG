export {
  RoomSketchSession,
  SKETCH_WORD_BANK,
  buildMaskedWord,
  damerauLevenshteinDistance,
  evaluateGuessMatch,
  levenshteinDistance,
  normalizeSketchGuess,
  sanitizeSketchStateForPlayer,
  type AuthoritativeSketchSnapshot,
  type SanitizedPlayerSketchView,
  type SketchChatEvalResult,
  type SketchEngineCallbacks,
} from './sketch.ts';
