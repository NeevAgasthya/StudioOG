/**
 * Studio Arcade — Phase 10 Graphics Quality Tiers & Hysteresis-Guarded Dynamic DPR Manager
 * (`src/games/track/engine/QualityManager.ts`).
 *
 * - Implements `Low | Medium | High` quality tiers matching `data/performance-tiers.json`.
 * - Auto-detects recommended tier on first launch from GPU renderer string (`WEBGL_debug_renderer_info`)
 *   + viewport/mobile heuristic + hardware concurrency, with persisted manual override in Settings.
 * - Hysteresis-guarded Dynamic DPR Scaling:
 *     - Tracks a rolling 2-second frame-time window (`DYNAMIC_DPR_WINDOW_MS = 2000`).
 *     - If rolling 2-second p95 frame time exceeds the 60 fps budget (`16.67 ms`) by >20% (`> 20.0 ms`),
 *       steps effective DPR down smoothly toward `DYNAMIC_DPR_FLOOR = 0.85`.
 *     - When p95 drops below `13.5 ms` after the hysteresis cooldown (`2,000 ms`), steps DPR back up smoothly.
 *     - Never throttles the deterministic 120 Hz fixed-step physics clock.
 */

import * as THREE from 'three';
import performanceTiersSpec from '../../../../data/performance-tiers.json';

export type QualityTierId = 'low' | 'medium' | 'high';
export type QualityTierPreference = 'auto' | QualityTierId;

export interface QualityTierProfile {
  readonly id: QualityTierId;
  readonly label: string;
  readonly dprCap: number;
  readonly minDynamicDprScale: number;
  readonly shadowsEnabled: boolean;
  readonly shadowMapSize: number;
  readonly shadowFrustumMeters: number;
  readonly antialias: boolean;
  readonly sceneryDensity: number;
  readonly maxParticles: number;
  readonly maxSkidSegments: number;
  readonly terrainGridResolution: number;
  readonly cloudCount: number;
  readonly chunkLengthMeters: number;
  readonly drawCallBudget: number;
  readonly triangleBudget: number;
}

export const FRAME_BUDGET_60FPS_MS = performanceTiersSpec.frameBudgetMs; // 16.67 ms
export const DYNAMIC_DPR_WINDOW_MS = performanceTiersSpec.dynamicDpr.windowDurationMs; // 2000 ms
export const DYNAMIC_DPR_OVER_BUDGET_RATIO =
  performanceTiersSpec.dynamicDpr.downscaleOverBudgetRatio; // 1.20 (+20%)
export const DYNAMIC_DPR_DOWNSCALE_P95_MS =
  performanceTiersSpec.dynamicDpr.downscaleTriggerP95Ms; // 20.0 ms
export const DYNAMIC_DPR_UPSCALE_P95_MS =
  performanceTiersSpec.dynamicDpr.upscaleRecoveryP95Ms; // 13.5 ms
export const DYNAMIC_DPR_HYSTERESIS_MS =
  performanceTiersSpec.dynamicDpr.hysteresisCooldownMs; // 2000 ms
export const DYNAMIC_DPR_DOWN_STEP = performanceTiersSpec.dynamicDpr.downscaleStep; // 0.10
export const DYNAMIC_DPR_UP_STEP = performanceTiersSpec.dynamicDpr.upscaleStep; // 0.05
export const DYNAMIC_DPR_FLOOR = performanceTiersSpec.dynamicDpr.floorDpr; // 0.85

export const QUALITY_TIER_PROFILES: Readonly<
  Record<QualityTierId, QualityTierProfile>
> = {
  low: performanceTiersSpec.tiers.low as QualityTierProfile,
  medium: performanceTiersSpec.tiers.medium as QualityTierProfile,
  high: performanceTiersSpec.tiers.high as QualityTierProfile,
};

export const QUALITY_STORAGE_KEY = 'studio-arcade:track:quality-tier';

export interface GpuProbeResult {
  readonly isSoftwareGl: boolean;
  readonly rendererString: string;
  readonly isMobileViewport: boolean;
  readonly hardwareConcurrency: number;
  readonly recommendedTier: QualityTierId;
}

/**
 * Pure deterministic classifier that selects `low | medium | high` from a GPU renderer string,
 * viewport dimensions, and CPU thread count.
 */
export function classifyRecommendedTier(
  rendererString: string,
  viewportMinSidePx: number,
  hardwareConcurrency: number
): {
  readonly isSoftwareGl: boolean;
  readonly isMobileViewport: boolean;
  readonly recommendedTier: QualityTierId;
} {
  const isSoftwareGl =
    /SwiftShader|llvmpipe|softpipe|Software|Basic Render|headless-node/i.test(
      rendererString
    );
  const isMobileViewport = viewportMinSidePx <= 768;

  if (isSoftwareGl) {
    return {
      isSoftwareGl: true,
      isMobileViewport,
      recommendedTier: 'low',
    };
  }

  if (
    isMobileViewport ||
    hardwareConcurrency <= 4 ||
    /Mali-G[0-5]|Adreno \(TM\) [3-5]|PowerVR|Intel\(R\) HD|Intel\(R\) UHD|Intel\(R\) Iris/i.test(
      rendererString
    )
  ) {
    return {
      isSoftwareGl: false,
      isMobileViewport,
      recommendedTier:
        isMobileViewport && hardwareConcurrency <= 4 ? 'low' : 'medium',
    };
  }

  if (
    /RTX|Radeon RX|Apple M[1-9]|Apple GPU|GTX 1[06-9]|GTX 2|GTX 3|GTX 4/i.test(
      rendererString
    ) ||
    hardwareConcurrency >= 8
  ) {
    return {
      isSoftwareGl: false,
      isMobileViewport,
      recommendedTier: 'high',
    };
  }

  return {
    isSoftwareGl: false,
    isMobileViewport,
    recommendedTier: 'medium',
  };
}

let cachedProbe: GpuProbeResult | null = null;

/**
 * Probes WebGL2 renderer string once and disposes the temporary probe context cleanly.
 */
export function probeGpuCapabilities(): GpuProbeResult {
  if (cachedProbe) return cachedProbe;

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    cachedProbe = {
      isSoftwareGl: true,
      rendererString: 'headless-node',
      isMobileViewport: false,
      hardwareConcurrency: 4,
      recommendedTier: 'low',
    };
    return cachedProbe;
  }

  let rendererString = 'unknown';

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      rendererString = String(gl.getParameter(param) || 'unknown');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    rendererString = 'Software';
  }

  const hardwareConcurrency =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;
  const minSide = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
  const classified = classifyRecommendedTier(
    rendererString,
    minSide,
    hardwareConcurrency
  );

  cachedProbe = {
    isSoftwareGl: classified.isSoftwareGl,
    rendererString,
    isMobileViewport: classified.isMobileViewport,
    hardwareConcurrency,
    recommendedTier: classified.recommendedTier,
  };
  return cachedProbe;
}

export function loadQualityTierPreference(): QualityTierPreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (raw === 'auto' || raw === 'low' || raw === 'medium' || raw === 'high') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

export function saveQualityTierPreference(pref: QualityTierPreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUALITY_STORAGE_KEY, pref);
  } catch {
    // Ignore storage errors
  }
}

export function resolveQualityTierProfile(
  pref: QualityTierPreference
): { profile: QualityTierProfile; probe: GpuProbeResult } {
  const probe = probeGpuCapabilities();
  const tierId: QualityTierId = pref === 'auto' ? probe.recommendedTier : pref;
  return {
    profile: QUALITY_TIER_PROFILES[tierId],
    probe,
  };
}

/**
 * Hysteresis-guarded Dynamic DPR Controller (`DynamicDprController` / `QualityManager`).
 *
 * - Rolling 2-second sample window (up to 120 samples).
 * - If rolling 2-second p95 frame time exceeds the 60 fps budget (`16.67 ms`) by >20% (`> 20.0 ms`),
 *   steps effective DPR down smoothly by `0.10` with a strict floor of `0.85` (`DYNAMIC_DPR_FLOOR`).
 * - If rolling p95 frame time stays below `13.5 ms` after the `2,000 ms` hysteresis cooldown,
 *   steps effective DPR back up smoothly by `0.05` up to `min(devicePixelRatio, profile.dprCap)`.
 */
export class DynamicDprController {
  private readonly samples = new Float32Array(120);
  private readonly sampleTimesMs = new Float64Array(120);
  private sampleHead = 0;
  private sampleCount = 0;
  private currentDpr: number | null = null;
  private lastAdjustMs = -10_000;
  private readonly sortedScratch = new Float32Array(120);

  public reset(): void {
    this.sampleHead = 0;
    this.sampleCount = 0;
    this.currentDpr = null;
    this.lastAdjustMs = -10_000;
  }

  public getCurrentDpr(): number | null {
    return this.currentDpr;
  }

  public recordFrame(
    frameMs: number,
    nowMs: number,
    profile: QualityTierProfile,
    isSoftwareGl: boolean,
    deviceDprOverride?: number
  ): {
    effectiveDpr: number;
    fps: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    changed: boolean;
  } {
    const deviceDpr =
      deviceDprOverride ??
      (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const maxDprCap = isSoftwareGl
      ? 1.0
      : Math.max(DYNAMIC_DPR_FLOOR, Math.min(deviceDpr, profile.dprCap));

    if (this.currentDpr === null) {
      this.currentDpr = maxDprCap;
    } else if (this.currentDpr > maxDprCap) {
      this.currentDpr = maxDprCap;
    }

    const clampedMs = Math.max(1, Math.min(250, frameMs));
    this.samples[this.sampleHead] = clampedMs;
    this.sampleTimesMs[this.sampleHead] = nowMs;
    this.sampleHead = (this.sampleHead + 1) % this.samples.length;
    if (this.sampleCount < this.samples.length) {
      this.sampleCount += 1;
    }

    // Collect samples within the rolling 2-second window (DYNAMIC_DPR_WINDOW_MS = 2000)
    const windowCutoffMs = nowMs - DYNAMIC_DPR_WINDOW_MS;
    let validCount = 0;
    let sum = 0;
    for (let i = 0; i < this.sampleCount; i++) {
      const idx =
        (this.sampleHead - 1 - i + this.samples.length) % this.samples.length;
      if (this.sampleTimesMs[idx] >= windowCutoffMs || validCount < 16) {
        const val = this.samples[idx];
        this.sortedScratch[validCount] = val;
        sum += val;
        validCount += 1;
      }
    }

    const n = Math.max(1, validCount);
    // Insertion sort on fixed N <= 120 (zero heap allocations)
    for (let i = 1; i < n; i++) {
      const key = this.sortedScratch[i];
      let j = i - 1;
      while (j >= 0 && this.sortedScratch[j] > key) {
        this.sortedScratch[j + 1] = this.sortedScratch[j];
        j -= 1;
      }
      this.sortedScratch[j + 1] = key;
    }

    const p50Ms = this.sortedScratch[Math.min(n - 1, Math.floor(n * 0.5))];
    const p95Ms = this.sortedScratch[Math.min(n - 1, Math.floor(n * 0.95))];
    const p99Ms = this.sortedScratch[Math.min(n - 1, Math.floor(n * 0.99))];
    const avgMs = sum / n;
    const fps = 1000 / Math.max(1, avgMs);

    let changed = false;
    const overBudgetThresholdMs =
      FRAME_BUDGET_60FPS_MS * DYNAMIC_DPR_OVER_BUDGET_RATIO; // 20.004 ms

    if (
      !isSoftwareGl &&
      n >= 20 &&
      nowMs - this.lastAdjustMs >= DYNAMIC_DPR_HYSTERESIS_MS
    ) {
      if (p95Ms > overBudgetThresholdMs && this.currentDpr > DYNAMIC_DPR_FLOOR) {
        const nextDpr = Math.max(
          DYNAMIC_DPR_FLOOR,
          Math.round((this.currentDpr - DYNAMIC_DPR_DOWN_STEP) * 100) / 100
        );
        if (nextDpr !== this.currentDpr) {
          this.currentDpr = nextDpr;
          this.lastAdjustMs = nowMs;
          changed = true;
        }
      } else if (p95Ms < DYNAMIC_DPR_UPSCALE_P95_MS && this.currentDpr < maxDprCap) {
        const nextDpr = Math.min(
          maxDprCap,
          Math.round((this.currentDpr + DYNAMIC_DPR_UP_STEP) * 100) / 100
        );
        if (nextDpr !== this.currentDpr) {
          this.currentDpr = nextDpr;
          this.lastAdjustMs = nowMs;
          changed = true;
        }
      }
    }

    const effectiveDpr = Math.max(
      DYNAMIC_DPR_FLOOR,
      Math.min(maxDprCap, this.currentDpr)
    );

    return {
      effectiveDpr,
      fps,
      p50Ms,
      p95Ms,
      p99Ms,
      changed,
    };
  }
}

// Pre-allocated scratch helpers for shadow-map texel snapping (zero GC per frame)
const _lightSpaceRight = new THREE.Vector3();
const _lightSpaceUp = new THREE.Vector3();
const _lightSpaceDir = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _snappedTarget = new THREE.Vector3();

/**
 * Snaps a car-following directional shadow frustum to world-space texel increments
 * in light-camera space so shadow edges stay rock-steady and never shimmer while driving.
 */
export function updateTexelSnappedShadowLight(
  sunLight: THREE.DirectionalLight,
  focusPos: THREE.Vector3,
  sunDirectionNormalized: THREE.Vector3,
  frustumHalfSize: number,
  shadowMapSize: number
): void {
  if (shadowMapSize <= 0 || frustumHalfSize <= 0) return;

  _lightSpaceDir.copy(sunDirectionNormalized).normalize();
  _lightSpaceRight.crossVectors(_worldUp, _lightSpaceDir);
  if (_lightSpaceRight.lengthSq() < 1e-5) {
    _lightSpaceRight.set(1, 0, 0);
  } else {
    _lightSpaceRight.normalize();
  }
  _lightSpaceUp.crossVectors(_lightSpaceDir, _lightSpaceRight).normalize();

  const worldUnitsPerTexel = (frustumHalfSize * 2) / shadowMapSize;
  const projX = focusPos.dot(_lightSpaceRight);
  const projY = focusPos.dot(_lightSpaceUp);
  const projZ = focusPos.dot(_lightSpaceDir);

  const snappedX = Math.round(projX / worldUnitsPerTexel) * worldUnitsPerTexel;
  const snappedY = Math.round(projY / worldUnitsPerTexel) * worldUnitsPerTexel;

  _snappedTarget
    .set(0, 0, 0)
    .addScaledVector(_lightSpaceRight, snappedX)
    .addScaledVector(_lightSpaceUp, snappedY)
    .addScaledVector(_lightSpaceDir, projZ);

  sunLight.target.position.copy(_snappedTarget);
  sunLight.position
    .copy(_snappedTarget)
    .addScaledVector(_lightSpaceDir, frustumHalfSize * 2.1);
  sunLight.target.updateMatrixWorld();
}
