/**
 * Feature-detected tactile haptic feedback helper.
 * Safely no-ops on desktop and iOS Safari where `navigator.vibrate` is unavailable,
 * or when `prefers-reduced-motion: reduce` is enabled.
 */

export type HapticPattern = 'tap' | 'select' | 'success' | 'warning' | 'error';

const PATTERN_DURATIONS: Readonly<Record<HapticPattern, number | number[]>> = {
  tap: 8,
  select: 12,
  success: [12, 40, 18],
  warning: [20, 50, 20],
  error: [30, 40, 30],
};

function isReducedMotionPreferred(): boolean {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

export function triggerHaptic(pattern: HapticPattern = 'tap'): boolean {
  if (isReducedMotionPreferred()) return false;
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    try {
      return navigator.vibrate(PATTERN_DURATIONS[pattern]);
    } catch {
      return false;
    }
  }
  return false;
}
