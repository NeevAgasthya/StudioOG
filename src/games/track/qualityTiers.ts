/**
 * Re-exports Phase 10 `QualityManager` profiles and helpers for backward compatibility.
 */
export {
  classifyRecommendedTier,
  DYNAMIC_DPR_DOWN_STEP,
  DYNAMIC_DPR_DOWNSCALE_P95_MS,
  DYNAMIC_DPR_FLOOR,
  DYNAMIC_DPR_HYSTERESIS_MS,
  DYNAMIC_DPR_OVER_BUDGET_RATIO,
  DYNAMIC_DPR_UP_STEP,
  DYNAMIC_DPR_UPSCALE_P95_MS,
  DYNAMIC_DPR_WINDOW_MS,
  DynamicDprController,
  FRAME_BUDGET_60FPS_MS,
  type GpuProbeResult,
  loadQualityTierPreference,
  probeGpuCapabilities,
  QUALITY_STORAGE_KEY,
  QUALITY_TIER_PROFILES,
  type QualityTierId,
  type QualityTierPreference,
  type QualityTierProfile,
  resolveQualityTierProfile,
  saveQualityTierPreference,
  updateTexelSnappedShadowLight,
} from './engine/QualityManager.ts';
