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
} from './QualityManager.ts';
export {
  CAMERA_PRESET_LABELS,
  CameraRig,
  type CameraRigUpdateInput,
  DRIVING_CAMERA_CYCLE,
  nextDrivingCameraPreset,
  type TrackCameraPreset,
} from './CameraRig.ts';
export {
  FIXED_DT,
  type FixedStepFrameResult,
  FixedStepLoopController,
  InterpolatedTransform,
  MAX_FRAME_DT,
  MAX_SUBSTEPS,
  PHYSICS_HZ,
} from './LoopController.ts';
export {
  applyGamepadDeadzone,
  computeTiltSteerNormalized,
  GAMEPAD_STICK_DEADZONE,
  GAMEPAD_TRIGGER_DEADZONE,
  type GamepadEdgeEvents,
  type InputActionCallbacks,
  isMobilePortraitViewport,
  TILT_STEER_DEADZONE_DEG,
  TILT_STEER_MAX_DEG,
  type TouchControlAction,
  TrackInputManager,
} from './InputManager.ts';
import type { QualityTierId, QualityTierPreference } from '../qualityTiers.ts';
import type { TrackCameraPreset } from './CameraRig.ts';

export type TrackRaceMode = 'time_trial' | 'quick_race' | 'multiplayer';

export interface TrackStatsSnapshot {
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly trackId: string;
}

export interface PerfTelemetrySnapshot {
  readonly fps: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly tier: QualityTierId;
  readonly effectiveDpr: number;
  readonly isSoftwareGl: boolean;
}

export interface TrackVerifyBridge {
  loadTrack: (trackId: string) => void;
  setCamera: (preset: TrackCameraPreset) => void;
  setQuality: (pref: QualityTierPreference) => void;
  teleportToU: (u: number) => void;
  skipFlyoverAndLights: () => void;
  setAutoPilotBot?: (enabled: boolean) => void;
  setHandlingLabOpen?: (open: boolean) => void;
  getCameraState?: () => {
    preset: TrackCameraPreset;
    fov: number;
    warmedUp: boolean;
  };
  getVfxCounts?: () => {
    smoke: number;
    sparks: number;
    skidSegments: number;
  };
  getStats: () => TrackStatsSnapshot;
  getMetrics: () => PerfTelemetrySnapshot & {
    trackId: string;
    speedKmh: number;
    lap: number;
    phase: string;
    carTriangles: number;
  };
}
