import {
  type AvatarConfig,
  AvatarConfigSchema,
} from '../shared/protocol.ts';
import { DEFAULT_AVATAR_CONFIG } from '../ui/Avatar.tsx';

/**
 * Per-tab identity and session persistence with Web Locks deduplication.
 */

const SESSION_PLAYER_ID_KEY = 'studio-arcade:session:playerId';
const SESSION_TOKEN_KEY = 'studio-arcade:session:token';
const SESSION_ROOM_CODE_KEY = 'studio-arcade:session:roomCode';
const LOCAL_DISPLAY_NAME_KEY = 'studio-arcade:profile:displayName';
const LOCAL_AVATAR_KEY = 'studio-arcade:profile:avatar';

export interface TabIdentityState {
  playerId: string;
  sessionToken: string | null;
  roomCode: string | null;
  displayName: string;
  avatar: AvatarConfig;
  wasClonedTabDeduplicated: boolean;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function safeGetStorage(storage: Storage | undefined, key: string): string | null {
  try {
    return storage ? storage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetStorage(storage: Storage | undefined, key: string, value: string | null): void {
  try {
    if (!storage) return;
    if (value === null) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

function loadSavedCarPaintHex(loc: Storage | undefined): string | undefined {
  const raw = safeGetStorage(loc, 'studio-arcade:track:car-cosmetics:v1');
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as { paintHex?: unknown };
    if (
      typeof parsed?.paintHex === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(parsed.paintHex)
    ) {
      return parsed.paintHex;
    }
  } catch {
    // Ignore malformed car cosmetic cache
  }
  return undefined;
}

function loadSavedDetectiveWardrobe(
  loc: Storage | undefined
): AvatarConfig['detective'] | undefined {
  const raw = safeGetStorage(loc, 'studio-arcade:bureau:detective-wardrobe:v1');
  if (!raw) return undefined;
  try {
    const parsed = AvatarConfigSchema.shape.detective.safeParse(JSON.parse(raw));
    if (parsed.success && parsed.data) {
      return parsed.data;
    }
  } catch {
    // Ignore malformed wardrobe cache
  }
  return undefined;
}

function loadSavedAvatar(loc: Storage | undefined): AvatarConfig {
  const paintHex = loadSavedCarPaintHex(loc);
  const detective = loadSavedDetectiveWardrobe(loc);
  const raw = safeGetStorage(loc, LOCAL_AVATAR_KEY);
  if (!raw) {
    return {
      ...DEFAULT_AVATAR_CONFIG,
      ...(paintHex ? { carPaintHex: paintHex } : {}),
      ...(detective ? { detective } : {}),
    };
  }
  try {
    const parsed = AvatarConfigSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      return {
        ...parsed.data,
        ...(!parsed.data.carPaintHex && paintHex
          ? { carPaintHex: paintHex }
          : {}),
        ...(!parsed.data.detective && detective ? { detective } : {}),
      };
    }
  } catch {
    // Ignore invalid stored avatar JSON
  }
  return {
    ...DEFAULT_AVATAR_CONFIG,
    ...(paintHex ? { carPaintHex: paintHex } : {}),
    ...(detective ? { detective } : {}),
  };
}

function tryHoldIdentityWebLock(playerId: string): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !('locks' in navigator) ||
    !navigator.locks ||
    typeof navigator.locks.request !== 'function'
  ) {
    return Promise.resolve(true);
  }

  const lockName = `studio-arcade:identity:${playerId}`;
  return new Promise<boolean>((resolve) => {
    navigator.locks
      .request(lockName, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          resolve(false);
          return;
        }
        resolve(true);
        await new Promise<void>(() => {});
      })
      .catch(() => {
        resolve(true);
      });
  });
}

let cachedIdentityPromise: Promise<TabIdentityState> | null = null;

export async function initializeTabIdentity(): Promise<TabIdentityState> {
  if (cachedIdentityPromise) {
    return cachedIdentityPromise;
  }

  cachedIdentityPromise = (async () => {
    const sess = typeof window !== 'undefined' ? window.sessionStorage : undefined;
    const loc = typeof window !== 'undefined' ? window.localStorage : undefined;

    let playerId = safeGetStorage(sess, SESSION_PLAYER_ID_KEY);
    let sessionToken = safeGetStorage(sess, SESSION_TOKEN_KEY);
    let roomCode = safeGetStorage(sess, SESSION_ROOM_CODE_KEY);
    const savedName = safeGetStorage(loc, LOCAL_DISPLAY_NAME_KEY) || 'Player';
    const savedAvatar = loadSavedAvatar(loc);
    let wasClonedTabDeduplicated = false;

    if (playerId) {
      const lockAcquired = await tryHoldIdentityWebLock(playerId);
      if (!lockAcquired) {
        wasClonedTabDeduplicated = true;
        playerId = generateUuid();
        sessionToken = null;
        roomCode = null;
        safeSetStorage(sess, SESSION_PLAYER_ID_KEY, playerId);
        safeSetStorage(sess, SESSION_TOKEN_KEY, null);
        safeSetStorage(sess, SESSION_ROOM_CODE_KEY, null);
        await tryHoldIdentityWebLock(playerId);
      }
    } else {
      playerId = generateUuid();
      safeSetStorage(sess, SESSION_PLAYER_ID_KEY, playerId);
      await tryHoldIdentityWebLock(playerId);
    }

    return {
      playerId,
      sessionToken,
      roomCode,
      displayName: savedName,
      avatar: savedAvatar,
      wasClonedTabDeduplicated,
    };
  })();

  return cachedIdentityPromise;
}

export function persistSessionToken(token: string | null): void {
  const sess = typeof window !== 'undefined' ? window.sessionStorage : undefined;
  safeSetStorage(sess, SESSION_TOKEN_KEY, token);
}

export function persistActiveRoomCode(roomCode: string | null): void {
  const sess = typeof window !== 'undefined' ? window.sessionStorage : undefined;
  safeSetStorage(sess, SESSION_ROOM_CODE_KEY, roomCode);
}

export function persistPreferredDisplayName(displayName: string): void {
  const loc = typeof window !== 'undefined' ? window.localStorage : undefined;
  safeSetStorage(loc, LOCAL_DISPLAY_NAME_KEY, displayName);
}

export function persistPreferredAvatar(avatar: AvatarConfig): void {
  const loc = typeof window !== 'undefined' ? window.localStorage : undefined;
  safeSetStorage(loc, LOCAL_AVATAR_KEY, JSON.stringify(avatar));
  if (avatar.detective) {
    safeSetStorage(
      loc,
      'studio-arcade:bureau:detective-wardrobe:v1',
      JSON.stringify(avatar.detective)
    );
  }
}
