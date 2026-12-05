export {
  type CompiledTrackCircuit,
  compileTrackCircuit,
  getOfficialTrackById,
  OFFICIAL_TRACKS,
  validateCompiledCircuit,
} from '../trackData.ts';
export {
  buildCurbRibbonBuffers,
  buildRoadRibbonBuffers,
  verifyUpwardTriangleNormals,
} from '../trackGeometry.ts';
export {
  buildTrackWorld,
  type BuiltTrackWorld,
  type CircuitDisposalCycleStats,
  disposeObjectTree,
  type FiveCircuitDisposalAuditResult,
  runFiveCircuitDisposalAudit,
} from '../trackWorld.ts';
export {
  type BiomeEnvironmentProfile,
  configureTrackRenderer,
  createEnvironmentManager,
  createProceduralSkyMaterial,
  type EnvironmentManagerHandle,
  getBiomeEnvironment,
  NATURAL_BIOME_ENVIRONMENTS,
} from './EnvironmentManager.ts';
export {
  auditUpwardTriangleWinding,
  buildApexKerbsGeometry,
  buildAsphaltRoadChunkGeometry,
  buildBridgeViaductGroup,
  buildPhysicsRibbon,
  buildRunoffApronsGeometry,
  buildSafetyBarriersGeometry,
  buildTrackGeometryBundle,
  type BuiltTrackGeometryBundle,
  computeCircuitGeometryHash,
  emitOrientedQuad,
  type PhysicsRibbonData,
  type PhysicsSurfaceKind,
  sampleSurfaceAt,
  type SurfaceSampleResult,
  type WindingAuditResult,
} from './TrackGeometryBuilder.ts';
export {
  buildWorldProps,
  type StartGantryHandle,
  type WorldPropsBuildResult,
} from './WorldPropsBuilder.ts';
export {
  applyCarCosmeticConfig,
  buildF1Car,
  buildF1WheelGeometry,
  CAR_PAINT_PRESETS,
  type CarCosmeticConfig,
  type CarLiveryStripeStyle,
  type CarPaintFinish,
  type CarPaintId,
  type CarPaintPreset,
  type CarRimStyle,
  createCosmeticConfigFromHex,
  DEFAULT_CAR_COSMETIC_CONFIG,
  F1_WHEEL_RADIUS_M,
  type F1CarBuildOptions,
  type F1CarSockets,
  type F1CarVisual,
  type F1CarVisualUpdateParams,
  getPaintPresetByHex,
  getPaintPresetById,
  getTireCompoundPreset,
  loadCarCosmeticConfig,
  saveCarCosmeticConfig,
  TIRE_COMPOUND_PRESETS,
  type TireCompoundId,
  type TireCompoundPreset,
  updateF1CarVisual,
} from './F1CarBuilder.ts';
export {
  computeHighSpeedEdgeIntensity,
  TrackVFX,
  type TrackVfxPoolCaps,
} from './TrackVFX.ts';
export {
  buildRacingLineCoachMesh,
  RACING_LINE_AMBER_HEX,
  RACING_LINE_BLUE_HEX,
  RACING_LINE_RED_HEX,
  updateRacingLineCoachGeometry,
} from './RacingLineCoach.ts';
