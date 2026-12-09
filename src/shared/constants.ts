/**
 * Shared constants for Studio Arcade Phase P0 & P1 protocol, limits, and framing.
 */

export const PROTOCOL_VERSION = 1 as const;

/**
 * Unambiguous 31-character room code alphabet (excludes 0, O, 1, I, L).
 * 31^6 = 887,503,681 possible 6-character codes.
 */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export const DISPLAY_NAME_MIN_LENGTH = 1;
export const DISPLAY_NAME_MAX_LENGTH = 16;

export const CHAT_MESSAGE_MIN_LENGTH = 1;
export const CHAT_MESSAGE_MAX_LENGTH = 240;
export const MAX_ROOM_CHAT_HISTORY = 100;

/**
 * Single transport ceiling (32 KB).
 */
export const DEFAULT_WS_MAX_PAYLOAD = 32 * 1024;
export const DEFAULT_JSON_MESSAGE_CAP = 8 * 1024;
export const MAX_JSON_NESTING_DEPTH = 8;

/**
 * Per-message-type byte caps.
 * Disabled entries declare future phase payloads whose handlers are not active yet.
 */
export interface MessageCapEntry {
  readonly maxBytes: number;
  readonly enabledInP0: boolean;
  readonly phase: 'P0' | 'P1' | 'P2' | 'P3' | 'P12' | 'P14';
}

export const MESSAGE_TYPE_CAPS: Readonly<Record<string, MessageCapEntry>> = {
  'session:hello': { maxBytes: 2048, enabledInP0: true, phase: 'P0' },
  'profile:update': { maxBytes: 2048, enabledInP0: true, phase: 'P1' },
  'room:create': { maxBytes: 2048, enabledInP0: true, phase: 'P0' },
  'room:join': { maxBytes: 2048, enabledInP0: true, phase: 'P0' },
  'room:quickplay': { maxBytes: 2048, enabledInP0: true, phase: 'P1' },
  'room:leave': { maxBytes: 1024, enabledInP0: true, phase: 'P0' },
  'lobby:ready': { maxBytes: 512, enabledInP0: true, phase: 'P1' },
  'lobby:game': { maxBytes: 512, enabledInP0: true, phase: 'P1' },
  'lobby:rules': { maxBytes: 4096, enabledInP0: true, phase: 'P1' },
  'lobby:start': { maxBytes: 512, enabledInP0: true, phase: 'P1' },
  'lobby:moderate': { maxBytes: 1024, enabledInP0: true, phase: 'P1' },
  'voice:signal': { maxBytes: 16 * 1024, enabledInP0: true, phase: 'P1' },
  'chat:send': { maxBytes: 512, enabledInP0: true, phase: 'P0' },
  'sys:ping': { maxBytes: 512, enabledInP0: true, phase: 'P0' },
  'sketch:ops': { maxBytes: 32 * 1024, enabledInP0: true, phase: 'P3' },
  'track:event': { maxBytes: 1024, enabledInP0: true, phase: 'P3' },
  'bureau:role_select': { maxBytes: 512, enabledInP0: true, phase: 'P3' },
  'bureau:avatar_update': { maxBytes: 1024, enabledInP0: true, phase: 'P3' },
  'bureau:travel': { maxBytes: 512, enabledInP0: true, phase: 'P3' },
  'bureau:interact': { maxBytes: 1024, enabledInP0: true, phase: 'P3' },
  'bureau:corkboard_pin': { maxBytes: 2048, enabledInP0: true, phase: 'P3' },
  'bureau:corkboard_link': { maxBytes: 1024, enabledInP0: true, phase: 'P3' },
  'bureau:phone_call': { maxBytes: 512, enabledInP0: true, phase: 'P3' },
  'bureau:final_accuse': { maxBytes: 1024, enabledInP0: true, phase: 'P3' },
  'bureau:transform': { maxBytes: 512, enabledInP0: true, phase: 'P3' },
  'sketch:keyframe': { maxBytes: 512 * 1024, enabledInP0: false, phase: 'P3' },
  'track:import': { maxBytes: 32 * 1024, enabledInP0: false, phase: 'P12' },
  'track:submit': { maxBytes: 64 * 1024, enabledInP0: false, phase: 'P14' },
};

/**
 * Voice chat & lobby constants.
 */
export const MAX_VOICE_PEERS = 8;
export const VOTEKICK_WINDOW_MS = 20_000;
export const LOBBY_START_COUNTDOWN_MS = 3_000;
export const SKETCH_MIN_PLAYERS = 2;
export const SKETCH_MAX_PLAYERS = 12;
export const TRACK_MIN_PLAYERS = 2;
export const TRACK_MAX_PLAYERS = 8;
export const BUREAU_MIN_PLAYERS = 1;
export const BUREAU_MAX_PLAYERS = 8;

/**
 * Binary opcodes and frame sizes.
 */
export const BINARY_OPCODE_CAR_TRANSFORM = 0x01;
export const BINARY_CAR_FRAME_BYTES = 32;
export const BINARY_COMPACT_CAR_FRAME_BYTES = 28;

/**
 * World bounds and quaternion validation limits for 32-byte binary car frames.
 */
export const CAR_WORLD_BOUNDS = {
  minX: -2000,
  maxX: 2000,
  minY: -50,
  maxY: 500,
  minZ: -2000,
  maxZ: 2000,
} as const;

export const QUAT_SMALLEST_THREE_SCALE = Math.round(32767 / Math.SQRT1_2);
export const QUAT_MAX_SQUARED_NORM = 1.0005;

/**
 * Server capacity and timing defaults.
 */
export const DEFAULT_MAX_ROOMS = 200;
export const DEFAULT_MAX_PLAYERS_PER_ROOM = 12;
export const DEFAULT_MAX_SOCKETS_PER_IP = 16;
export const DEFAULT_MAX_TOTAL_SOCKETS = 1500;

export const HEARTBEAT_INTERVAL_MS = 15_000;
export const HEARTBEAT_TIMEOUT_MS = 30_000;
export const CLIENT_PING_INTERVAL_MS = 5_000;
export const VISIBILITY_PONG_TIMEOUT_MS = 2_000;
export const SEAT_GRACE_PERIOD_MS = 30_000;
export const EMPTY_ROOM_TTL_MS = 60_000;
export const POST_LEAVE_CAR_FRAME_GRACE_MS = 1_500;
export const BACKPRESSURE_THRESHOLD_BYTES = 256 * 1024;

/**
 * Sliding-window rate limit parameters.
 */
export const RATE_LIMITS = {
  chatPerConnection: { limit: 3, windowMs: 2_000 },
  voiceSignalPerConnection: { limit: 30, windowMs: 2_000 },
  sketchOpsPerConnection: { limit: 40, windowMs: 1_000 },
  carFramesPerConnection: { limit: 25, windowMs: 1_000 },
  bureauTransformPerConnection: { limit: 30, windowMs: 1_000 },
  bureauActionPerConnection: { limit: 20, windowMs: 2_000 },
  roomCreatesPerIp: { limit: 5, windowMs: 60_000 },
  roomJoinsPerIp: { limit: 5, windowMs: 10_000 },
  roomCodeGuessesPerIp: { limit: 10, windowMs: 60_000, lockoutMs: 60_000 },
  violationsPerConnection: { limit: 20, windowMs: 60_000 },
} as const;

/**
 * Application-defined WebSocket close codes.
 */
export const WS_CLOSE_CODES = {
  MESSAGE_TOO_BIG: 1009,
  BAD_VERSION: 4001,
  SESSION_SUPERSEDED: 4002,
  VIOLATION_CUTOFF: 4008,
  SERVER_SHUTDOWN: 1012,
} as const;
