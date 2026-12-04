import {
  CHAT_MESSAGE_MAX_LENGTH,
  CHAT_MESSAGE_MIN_LENGTH,
  DISPLAY_NAME_MAX_LENGTH,
  DISPLAY_NAME_MIN_LENGTH,
  MAX_JSON_NESTING_DEPTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from './constants.ts';

const ROOM_CODE_SET = new Set(ROOM_CODE_ALPHABET.split(''));

/**
 * Strips ASCII/Unicode control characters (except standard spaces) and collapses whitespace.
 */
export function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // Reject C0 controls (0x00-0x1F), DEL (0x7F), C1 controls (0x80-0x9F), bidirectional overrides
    if (
      (code >= 0x00 && code <= 0x1f) ||
      code === 0x7f ||
      (code >= 0x80 && code <= 0x9f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      out += ' ';
    } else {
      out += input[i];
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

const PROFANITY_PATTERNS: readonly RegExp[] = [
  /\bf+u+c+k+(?:i+n+g+|e+r+|s+)?\b/gi,
  /\bs+h+i+t+(?:t+y+|s+)?\b/gi,
  /\bb+i+t+c+h+(?:e+s+)?\b/gi,
  /\ba+s+s+h+o+l+e+s?\b/gi,
  /\bc+u+n+t+s?\b/gi,
  /\bn+i+g+g+(?:e+r+|a+)s?\b/gi,
  /\bf+a+g+g+o+t+s?\b/gi,
  /\br+e+t+a+r+d+(?:e+d+|s+)?\b/gi,
];

export function filterProfanity(text: string): string {
  let filtered = text;
  for (const pattern of PROFANITY_PATTERNS) {
    filtered = filtered.replace(pattern, (match) => '*'.repeat(match.length));
  }
  return filtered;
}

export interface ValidationResult<T> {
  readonly ok: true;
  readonly value: T;
}

export interface ValidationFailure {
  readonly ok: false;
  readonly reason: string;
}

export type ValidationOutcome<T> = ValidationResult<T> | ValidationFailure;

/**
 * Validates and sanitizes a player display name (1-16 chars after stripping control characters).
 * Rejects over-limit or empty names instead of silently truncating beyond bounds when validating wire input.
 */
export function validateDisplayName(raw: string): ValidationOutcome<string> {
  if (typeof raw !== 'string') {
    return { ok: false, reason: 'Display name must be a string.' };
  }
  const cleaned = filterProfanity(stripControlChars(raw.normalize('NFKC')));
  const codePointLength = Array.from(cleaned).length;
  if (codePointLength < DISPLAY_NAME_MIN_LENGTH) {
    return { ok: false, reason: 'Display name cannot be empty.' };
  }
  if (codePointLength > DISPLAY_NAME_MAX_LENGTH) {
    return {
      ok: false,
      reason: `Display name must be at most ${DISPLAY_NAME_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: cleaned };
}

/**
 * Deduplicates a sanitized display name against existing player display names in a room.
 * Appends " 2", " 3", etc., trimming the base name if needed so the final name never exceeds 16 chars.
 */
export function deduplicateDisplayName(
  desiredName: string,
  existingNames: Iterable<string>
): string {
  const takenLower = new Set<string>();
  for (const existing of existingNames) {
    takenLower.add(existing.toLowerCase());
  }

  if (!takenLower.has(desiredName.toLowerCase())) {
    return desiredName;
  }

  const baseChars = Array.from(desiredName);
  let suffixNum = 2;
  while (suffixNum < 10_000) {
    const suffix = ` ${suffixNum}`;
    const maxBaseLen = Math.max(1, DISPLAY_NAME_MAX_LENGTH - suffix.length);
    const trimmedBase = baseChars.slice(0, maxBaseLen).join('').trimEnd();
    const candidate = `${trimmedBase}${suffix}`;
    if (!takenLower.has(candidate.toLowerCase())) {
      return candidate;
    }
    suffixNum += 1;
  }
  return desiredName;
}

/**
 * Validates and sanitizes a chat message (1-240 characters).
 * Rejects over-limit messages cleanly rather than silently truncating them.
 */
export function validateChatText(raw: string): ValidationOutcome<string> {
  if (typeof raw !== 'string') {
    return { ok: false, reason: 'Chat text must be a string.' };
  }
  const cleaned = filterProfanity(stripControlChars(raw.normalize('NFKC')));
  const codePointLength = Array.from(cleaned).length;
  if (codePointLength < CHAT_MESSAGE_MIN_LENGTH) {
    return { ok: false, reason: 'Chat message cannot be empty.' };
  }
  if (codePointLength > CHAT_MESSAGE_MAX_LENGTH) {
    return {
      ok: false,
      reason: `Chat message exceeds maximum length of ${CHAT_MESSAGE_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: cleaned };
}

/**
 * Normalizes and validates a 6-character room code against the unambiguous 31-character alphabet.
 */
export function normalizeRoomCode(raw: string): ValidationOutcome<string> {
  if (typeof raw !== 'string') {
    return { ok: false, reason: 'Room code must be a string.' };
  }
  const normalized = raw.trim().toUpperCase();
  if (normalized.length !== ROOM_CODE_LENGTH) {
    return { ok: false, reason: `Room code must be ${ROOM_CODE_LENGTH} characters.` };
  }
  for (let i = 0; i < normalized.length; i++) {
    if (!ROOM_CODE_SET.has(normalized[i])) {
      return {
        ok: false,
        reason: `Room code contains invalid character "${normalized[i]}".`,
      };
    }
  }
  return { ok: true, value: normalized };
}

/**
 * Generates a cryptographically strong 6-character room code using Web Crypto / Node crypto.
 */
export function generateRoomCode(randomBytesFn?: (size: number) => Uint8Array): string {
  const bytes = randomBytesFn
    ? randomBytesFn(ROOM_CODE_LENGTH)
    : crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

/**
 * Checks whether a parsed JSON value stays within the maximum allowed nesting depth
 * and does not contain dangerous own properties (__proto__, constructor, prototype).
 * Root object/array counts as depth 1.
 */
export function inspectJsonSafety(
  value: unknown,
  maxDepth: number = MAX_JSON_NESTING_DEPTH
): ValidationOutcome<true> {
  function walk(node: unknown, currentDepth: number): ValidationOutcome<true> {
    if (node === null || typeof node !== 'object') {
      return { ok: true, value: true };
    }
    if (currentDepth > maxDepth) {
      return {
        ok: false,
        reason: `JSON nesting depth exceeds maximum of ${maxDepth}.`,
      };
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const res = walk(node[i], currentDepth + 1);
        if (!res.ok) return res;
      }
      return { ok: true, value: true };
    }
    const ownKeys = Object.getOwnPropertyNames(node);
    for (let i = 0; i < ownKeys.length; i++) {
      const key = ownKeys[i];
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return {
          ok: false,
          reason: `Forbidden object property "${key}" in JSON payload.`,
        };
      }
      const child = (node as Record<string, unknown>)[key];
      const res = walk(child, currentDepth + 1);
      if (!res.ok) return res;
    }
    return { ok: true, value: true };
  }

  return walk(value, 1);
}
