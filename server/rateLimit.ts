import type { IncomingMessage } from 'http';
import { RATE_LIMITS } from '../src/shared/constants.ts';

/**
 * Sliding-window rate limiter keyed by arbitrary string (connection ID, IP address, etc.).
 */
export class SlidingWindowLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly timestampsByKey = new Map<string, number[]>();

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  public tryConsume(key: string, nowMs: number = Date.now()): boolean {
    const cutoff = nowMs - this.windowMs;
    const existing = this.timestampsByKey.get(key);
    if (!existing) {
      this.timestampsByKey.set(key, [nowMs]);
      return true;
    }

    let firstValidIdx = 0;
    while (firstValidIdx < existing.length && existing[firstValidIdx] <= cutoff) {
      firstValidIdx += 1;
    }
    if (firstValidIdx > 0) {
      existing.splice(0, firstValidIdx);
    }

    if (existing.length >= this.limit) {
      return false;
    }

    existing.push(nowMs);
    return true;
  }

  public countInWindow(key: string, nowMs: number = Date.now()): number {
    const existing = this.timestampsByKey.get(key);
    if (!existing) return 0;
    const cutoff = nowMs - this.windowMs;
    let firstValidIdx = 0;
    while (firstValidIdx < existing.length && existing[firstValidIdx] <= cutoff) {
      firstValidIdx += 1;
    }
    if (firstValidIdx > 0) {
      existing.splice(0, firstValidIdx);
    }
    if (existing.length === 0) {
      this.timestampsByKey.delete(key);
      return 0;
    }
    return existing.length;
  }

  public deleteKey(key: string): void {
    this.timestampsByKey.delete(key);
  }
}

/**
 * Room-code failed guess tracker with per-IP lockout after `limit` failed guesses in `windowMs`.
 */
export class RoomGuessLockoutTracker {
  private readonly limit: number;
  private readonly limiter: SlidingWindowLimiter;
  private readonly lockoutMs: number;
  private readonly lockedUntilByIp = new Map<string, number>();

  constructor(
    limit: number = RATE_LIMITS.roomCodeGuessesPerIp.limit,
    windowMs: number = RATE_LIMITS.roomCodeGuessesPerIp.windowMs,
    lockoutMs: number = RATE_LIMITS.roomCodeGuessesPerIp.lockoutMs
  ) {
    this.limit = limit;
    this.limiter = new SlidingWindowLimiter(limit, windowMs);
    this.lockoutMs = lockoutMs;
  }

  public isLockedOut(ip: string, nowMs: number = Date.now()): boolean {
    const until = this.lockedUntilByIp.get(ip);
    if (until === undefined) return false;
    if (nowMs >= until) {
      this.lockedUntilByIp.delete(ip);
      return false;
    }
    return true;
  }

  /**
   * Records a failed room-code lookup. Returns true if the IP is now locked out.
   */
  public recordFailedGuess(ip: string, nowMs: number = Date.now()): boolean {
    if (this.isLockedOut(ip, nowMs)) {
      return true;
    }
    const allowed = this.limiter.tryConsume(ip, nowMs);
    if (!allowed) {
      this.lockedUntilByIp.set(ip, nowMs + this.lockoutMs);
      return true;
    }
    if (this.limiter.countInWindow(ip, nowMs) >= this.limit) {
      this.lockedUntilByIp.set(ip, nowMs + this.lockoutMs);
      return true;
    }
    return false;
  }
}

/**
 * Normalizes IPv6-mapped IPv4 addresses (e.g. ::ffff:127.0.0.1 -> 127.0.0.1).
 */
export function normalizeIpAddress(rawIp: string | undefined): string {
  if (!rawIp) return '127.0.0.1';
  const trimmed = rawIp.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed || '127.0.0.1';
}

/**
 * Extracts the client IP address using the Nth entry from the right of `X-Forwarded-For`
 * where N = `trustProxyHops`.
 * - If `trustProxyHops <= 0`, ignores `X-Forwarded-For` completely and uses `socketRemoteAddress`.
 * - If `X-Forwarded-For` has fewer than N entries, falls back to the leftmost entry or `socketRemoteAddress`.
 */
export function extractTrustedClientIp(
  xffHeader: string | readonly string[] | undefined,
  socketRemoteAddress: string | undefined,
  trustProxyHops: number = 0
): string {
  const fallbackIp = normalizeIpAddress(socketRemoteAddress);
  if (trustProxyHops <= 0 || !xffHeader) {
    return fallbackIp;
  }

  const rawHeader = Array.isArray(xffHeader) ? xffHeader.join(',') : String(xffHeader);
  const parts = rawHeader
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (parts.length === 0) {
    return fallbackIp;
  }

  const targetIdx = Math.max(0, parts.length - trustProxyHops);
  return normalizeIpAddress(parts[targetIdx]);
}

export function getClientIpFromRequest(
  req: IncomingMessage,
  trustProxyHops: number
): string {
  return extractTrustedClientIp(
    req.headers['x-forwarded-for'],
    req.socket?.remoteAddress,
    trustProxyHops
  );
}
