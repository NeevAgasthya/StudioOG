/**
 * Studio Arcade — Phase 8 Feature-Detected Tactile Haptics (`src/services/haptics.ts`).
 *
 * - Pulses subtle `navigator.vibrate` patterns on gear shift, kerb ride, wall scrape, and lights-out
 *   (as well as UI tap/select/success/warning/error events) where supported.
 * - Enforces per-pattern cooldown throttling on continuous physics events (`kerb_ride`, `wall_scrape`)
 *   so 120 Hz / 60 fps loops never flood the mobile vibration actuator.
 * - Gracefully no-ops on desktop and iOS Safari where `navigator.vibrate` is unavailable,
 *   or when `prefers-reduced-motion: reduce` is enabled.
 */

export type HapticPattern =
  | 'tap'
  | 'select'
  | 'success'
  | 'warning'
  | 'error'
  | 'gear_shift'
  | 'kerb_ride'
  | 'wall_scrape'
  | 'lights_out';

export const HAPTIC_PATTERN_DURATIONS: Readonly<
  Record<HapticPattern, number | readonly number[]>
> = {
  tap: 8,
  select: 12,
  success: [12, 40, 18],
  warning: [20, 50, 20],
  error: [30, 40, 30],
  gear_shift: 10,
  kerb_ride: [7, 18, 7],
  wall_scrape: [16, 24, 14],
  lights_out: [18, 28, 26],
};

const PATTERN_COOLDOWN_MS: Partial<Record<HapticPattern, number>> = {
  kerb_ride: 110,
  wall_scrape: 140,
  gear_shift: 45,
};

const lastTriggeredAtMs = new Map<HapticPattern, number>();

export function resetHapticCooldowns(): void {
  lastTriggeredAtMs.clear();
}

export function isHapticsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  );
}

function isReducedMotionPreferred(): boolean {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

export function triggerHaptic(
  pattern: HapticPattern = 'tap',
  nowMs?: number
): boolean {
  if (isReducedMotionPreferred()) return false;
  if (!isHapticsSupported()) return false;

  const currentMs =
    nowMs ??
    (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const cooldownMs = PATTERN_COOLDOWN_MS[pattern] ?? 0;
  if (cooldownMs > 0) {
    const prevMs = lastTriggeredAtMs.get(pattern);
    if (prevMs !== undefined && currentMs - prevMs < cooldownMs) {
      return false;
    }
    lastTriggeredAtMs.set(pattern, currentMs);
  }

  try {
    const rawPattern = HAPTIC_PATTERN_DURATIONS[pattern];
    const arg = Array.isArray(rawPattern) ? [...rawPattern] : (rawPattern as number);
    return navigator.vibrate(arg);
  } catch {
    return false;
  }
}
