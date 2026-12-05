/**
 * Backward-compatible facade re-exporting the Phase 4 deterministic 120 Hz
 * `F1PhysicsEngine` (aliased as `RaycastVehicleEngine`) and handling types.
 */
export {
  DEFAULT_DRIVING_ASSISTS,
  DEFAULT_F1_HANDLING_PARAMS,
  type DrivingAssists,
  F1_CAR_MASS_KG,
  F1_MAX_BOOST_SPEED_MPS,
  F1_MAX_TOP_SPEED_MPS,
  F1_RIDE_HEIGHT_M,
  F1_WALL_FRICTION,
  F1_WALL_RESTITUTION,
  type F1HandlingParams,
  F1PhysicsEngine,
  loadDrivingAssists,
  type NextCornerCallout,
  RaycastVehicleEngine,
  saveDrivingAssists,
  STEER_MAX_HIGH_DEG,
  STEER_MAX_LOW_DEG,
  type SteeringSmoothingLevel,
  SURFACE_PHYSICS_MATRIX,
  VEHICLE_FIXED_DT,
  VEHICLE_PHYSICS_HZ,
  type VehicleControlInput,
  type VehicleSimulationState,
  WHEEL_LOCAL_OFFSETS,
  type WheelTelemetry,
} from './physics/F1PhysicsEngine.ts';
