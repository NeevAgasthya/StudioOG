/**
 * Spring physics easing generator producing CSS `linear(...)` curves
 * with a `cubic-bezier(0.22, 1, 0.36, 1)` fallback.
 *
 * Canonical presets (Spec B2):
 * - press:  520 / 32 / 0.8 (~120 ms)
 * - soft:   300 / 30 / 1   (~240 ms)
 * - sheet:  260 / 28 / 1   (~380 ms)
 * - island: 380 / 26 / 1   (slight lively overshoot)
 */

export const FALLBACK_CUBIC_BEZIER = 'cubic-bezier(0.22, 1, 0.36, 1)';

export interface SpringOutput {
  readonly linearEasing: string;
  readonly fallbackEasing: string;
  readonly durationMs: number;
}

/**
 * Solves an underdamped/critically-damped harmonic oscillator x'' + (c/m)x' + (k/m)(x - 1) = 0
 * with x(0) = 0, x'(0) = 0 and samples 24 points to build a standard CSS `linear(...)` curve.
 */
export function spring(
  stiffness: number,
  damping: number,
  mass: number = 1,
  sampleCount: number = 24
): SpringOutput {
  const k = Math.max(1, stiffness);
  const c = Math.max(0.1, damping);
  const m = Math.max(0.05, mass);

  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  // Estimate settling time to within 0.5% of target
  const decayRate = Math.max(4, zeta * omega0);
  const estimatedSec = Math.min(0.8, Math.max(0.12, 4.6 / decayRate));
  const durationMs = Math.round(estimatedSec * 1000);

  const points: string[] = [];
  const steps = Math.max(8, sampleCount);

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const t = u * estimatedSec;
    let value: number;

    if (i === 0) {
      value = 0;
    } else if (i === steps) {
      value = 1;
    } else if (zeta < 1) {
      const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
      const envelope = Math.exp(-zeta * omega0 * t);
      value =
        1 -
        envelope *
          (Math.cos(omegaD * t) +
            ((zeta * omega0) / omegaD) * Math.sin(omegaD * t));
    } else {
      const envelope = Math.exp(-omega0 * t);
      value = 1 - envelope * (1 + omega0 * t);
    }

    points.push(Number(value.toFixed(4)).toString());
  }

  return {
    linearEasing: `linear(${points.join(', ')})`,
    fallbackEasing: FALLBACK_CUBIC_BEZIER,
    durationMs,
  };
}

export const STUDIO_SPRINGS = {
  press: spring(520, 32, 0.8),
  soft: spring(300, 30, 1),
  sheet: spring(260, 28, 1),
  island: spring(380, 26, 1),
} as const;
