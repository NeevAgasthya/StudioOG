import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Camera,
  Flag,
  Gauge,
  LogOut,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Trophy,
  Zap,
} from 'lucide-react';
import { TrackCarousel } from '../../components/TrackCarousel.tsx';
import type {
  CarTransformFrame,
  PublicPlayer,
  RoomPhase,
  TrackMultiplayerMode,
  TrackRaceStateMessage,
} from '../../shared/protocol.ts';
import { TRACK_REGISTRY } from '../../shared/trackRegistry.ts';
import { triggerHaptic } from '../../services/haptics.ts';
import { type AudioBusLevels, soundFx } from '../../services/soundFx.ts';
import type { VoiceEngineSnapshot } from '../../services/voiceEngine.ts';
import type { StudioWsClient } from '../../services/wsClient.ts';
import {
  CAMERA_PRESET_LABELS,
  CameraRig,
  DynamicDprController,
  FIXED_DT,
  FixedStepLoopController,
  isMobilePortraitViewport,
  loadQualityTierPreference,
  nextDrivingCameraPreset,
  type PerfTelemetrySnapshot,
  type QualityTierPreference,
  resolveQualityTierProfile,
  saveQualityTierPreference,
  type TouchControlAction,
  type TrackCameraPreset,
  TrackInputManager,
  type TrackRaceMode,
  type TrackVerifyBridge,
} from './engine/index.ts';
import {
  buildF1Car,
  CAR_PAINT_PRESETS,
  createCosmeticConfigFromHex,
  loadCarCosmeticConfig,
  type OpenWheelCarVisual,
  updateF1CarVisual,
  updateOpenWheelCarVisual,
} from './garage/index.ts';
import {
  createHudTelemetryStore,
  HandlingLabDrawer,
  type HandlingTelemetryPoint,
  INITIAL_HUD_TELEMETRY_SNAPSHOT,
  RaceHUD,
} from './hud/index.ts';
import {
  DEFAULT_DRIVING_ASSISTS,
  DEFAULT_F1_HANDLING_PARAMS,
  type DrivingAssists,
  type F1HandlingParams,
  RaycastVehicleEngine,
  type SteeringSmoothingLevel,
  type VehicleControlInput,
  type VehicleSimulationState,
} from './physics/index.ts';
import {
  ASSISTS_STORAGE_KEY,
  BOT_DRIVER_NAMES,
  type BotDifficulty,
  CheckpointSystem,
  computeBotGridSpec,
  decodeGhostRecording,
  formatDelta,
  formatLapTime,
  formatSectorDeltaMs,
  getMedalForTime,
  getNextTargetMedal,
  GhostPlayer,
  GhostRecorder,
  loadSavedAssists,
  localTrackDB,
  type ProjectedRivalPill,
  RaceStateMachine,
  RaceTimer,
  SOLO_AI_DEFAULT_OPPONENTS,
  synthesizeSplineGhostRecording,
  TrackBotDriver,
  TrackMultiplayerSync,
} from './race/index.ts';
import {
  buildTrackWorld,
  type BuiltTrackWorld,
  type CompiledTrackCircuit,
  compileTrackCircuit,
  computeHighSpeedEdgeIntensity,
  createEnvironmentManager,
  disposeObjectTree,
  getOfficialTrackById,
  TrackVFX,
  updateRacingLineCoachGeometry,
} from './world/index.ts';

export type { TrackCameraPreset, TrackRaceMode };

export interface TrackGameProps {
  readonly initialTrackId: string;
  readonly initialMode?: TrackRaceMode;
  readonly autoPilotBot?: boolean;
  readonly laps: number;
  readonly isMultiplayer: boolean;
  readonly multiplayerMode?: TrackMultiplayerMode;
  readonly sessionMinutes?: 3 | 5;
  readonly trackRaceState?: TrackRaceStateMessage | null;
  readonly voiceSnapshot?: VoiceEngineSnapshot;
  readonly estimatedServerTimeMs?: number;
  readonly roomPhase?: RoomPhase;
  readonly matchSeq?: number;
  readonly isHost: boolean;
  readonly selfPlayerId: string;
  readonly players?: readonly PublicPlayer[];
  readonly wsClient?: StudioWsClient | null;
  readonly onExitTrack: () => void;
  readonly onChangeTrackId?: (trackId: string) => void;
  readonly onOpenGarage?: () => void;
}

interface BotAgentRuntime {
  readonly id: string;
  readonly name: string;
  readonly colorHex: string;
  readonly engine: RaycastVehicleEngine;
  readonly driver: TrackBotDriver;
  readonly visual: OpenWheelCarVisual;
  readonly gridSlot: number;
}

declare global {
  interface Window {
    __TRACK_VERIFY__?: TrackVerifyBridge;
  }
}

function outlineToSvgPath(
  pts: readonly (readonly [number, number])[]
): string {
  if (pts.length === 0) return '';
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i][0]} ${pts[i][1]}`;
  }
  return `${d} Z`;
}

function projectToMinimap(
  circuit: CompiledTrackCircuit,
  worldX: number,
  worldZ: number
): { x: number; y: number } {
  const b = circuit.bounds;
  const spanX = Math.max(1, b.maxX - b.minX);
  const spanZ = Math.max(1, b.maxZ - b.minZ);
  const span = Math.max(spanX, spanZ);
  const pad = 10;
  const scale = (100 - pad * 2) / span;
  const offsetX = (100 - spanX * scale) * 0.5;
  const offsetY = (100 - spanZ * scale) * 0.5;
  return {
    x: Math.round(((worldX - b.minX) * scale + offsetX) * 10) / 10,
    y: Math.round(((worldZ - b.minZ) * scale + offsetY) * 10) / 10,
  };
}

// Pre-allocated scratch math objects (zero allocations in rAF loop)
const _prevPlayerPos = new THREE.Vector3();
const _velUnitScratch = new THREE.Vector3();
const _wheelSteerScratch: number[] = [0, 0, 0, 0];
const _wheelSpinScratch: number[] = [0, 0, 0, 0];
const _wheelCompScratch: number[] = [0.35, 0.35, 0.35, 0.35];

// Radial aero edge streak geometry for minimalist high-speed cue (> 240 km/h)
const HIGH_SPEED_STREAK_ANGLES: readonly number[] = [
  14, 28, 44, 136, 152, 166, 194, 208, 224, 316, 332, 346,
];

export const TrackGame: React.FC<TrackGameProps> = ({
  initialTrackId,
  initialMode,
  autoPilotBot = false,
  laps,
  isMultiplayer,
  multiplayerMode = 'GRAND_PRIX_RACE',
  sessionMinutes = 3,
  trackRaceState = null,
  voiceSnapshot,
  estimatedServerTimeMs,
  roomPhase,
  matchSeq,
  isHost,
  selfPlayerId,
  players = [],
  wsClient = null,
  onExitTrack,
  onChangeTrackId,
  onOpenGarage,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const matchSeqRef = useRef<number | undefined>(matchSeq);
  const autoPilotBotRef = useRef<boolean>(autoPilotBot);
  autoPilotBotRef.current = autoPilotBot;

  const [trackId, setTrackId] = useState(initialTrackId);
  const [raceMode, setRaceMode] = useState<TrackRaceMode>(
    isMultiplayer ? 'multiplayer' : (initialMode ?? 'quick_race')
  );
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('medium');
  const [aiOpponentCount, setAiOpponentCount] = useState<number>(
    SOLO_AI_DEFAULT_OPPONENTS
  );
  const [rivalPills, setRivalPills] = useState<readonly ProjectedRivalPill[]>(
    []
  );
  const [spectatingRivalName, setSpectatingRivalName] = useState<string | null>(
    null
  );
  const [cameraPreset, setCameraPreset] = useState<TrackCameraPreset>('chase');
  const [cameraToastLabel, setCameraToastLabel] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [qualityPref, setQualityPref] = useState<QualityTierPreference>(() =>
    loadQualityTierPreference()
  );
  const [assists, setAssists] = useState<
    DrivingAssists & { racingLine: boolean }
  >(() => loadSavedAssists());
  const [audioLevels, setAudioLevels] = useState<AudioBusLevels>(() =>
    soundFx.getLevels()
  );
  const [paused, setPaused] = useState(false);
  const [showPerfHud, setShowPerfHud] = useState(false);
  const [handlingParams, setHandlingParams] = useState<F1HandlingParams>(() => ({
    ...DEFAULT_F1_HANDLING_PARAMS,
  }));
  const [handlingHistory, setHandlingHistory] = useState<
    readonly HandlingTelemetryPoint[]
  >([]);
  const [loadingStage, setLoadingStage] = useState<string | null>(
    'Preparing circuit'
  );
  const [loadingProgress, setLoadingProgress] = useState(15);
  const [webglLost, setWebglLost] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [isMobilePortrait, setIsMobilePortrait] = useState(false);
  const [tiltEnabled, setTiltEnabled] = useState(false);
  const [showTrackBrowserModal, setShowTrackBrowserModal] = useState(false);

  // Phase 9 Zero-Parent-Rerender 15-20 Hz Telemetry Store + Multi-Touch/Gamepad InputManager
  const hudStore = useMemo(
    () =>
      createHudTelemetryStore({
        ...INITIAL_HUD_TELEMETRY_SNAPSHOT,
        totalLaps: laps,
      }),
    [laps]
  );
  const inputManager = useMemo(() => new TrackInputManager(), []);
  const highSpeedEdgeOverlayRef = useRef<HTMLDivElement | null>(null);

  const [perfHud, setPerfHud] = useState<PerfTelemetrySnapshot>({
    fps: 60,
    p50Ms: 16.6,
    p95Ms: 16.6,
    p99Ms: 16.6,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    tier: 'medium',
    effectiveDpr: 1,
    isSoftwareGl: false,
  });

  // Mutable refs for zero-re-mount WebGL & physics access
  const cameraPresetRef = useRef<TrackCameraPreset>(cameraPreset);
  const pausedRef = useRef<boolean>(paused);
  const assistsRef = useRef(assists);
  const roomPhaseRef = useRef<RoomPhase | undefined>(roomPhase);
  const isMultiplayerRef = useRef(isMultiplayer);
  const playersRef = useRef(players);
  const trackRaceStateRef = useRef(trackRaceState);
  const voiceSnapshotRef = useRef(voiceSnapshot);
  const raceModeRef = useRef(raceMode);
  const botDifficultyRef = useRef(botDifficulty);
  const showPerfHudRef = useRef(showPerfHud);
  const handlingParamsRef = useRef<F1HandlingParams>(handlingParams);
  const restartCallbackRef = useRef<(() => void) | null>(null);
  const skipIntroCallbackRef = useRef<(() => void) | null>(null);
  const racingLineMeshRef = useRef<THREE.Mesh | null>(null);
  const onChangeTrackIdRef = useRef(onChangeTrackId);
  onChangeTrackIdRef.current = onChangeTrackId;
  trackRaceStateRef.current = trackRaceState;
  voiceSnapshotRef.current = voiceSnapshot;

  useEffect(() => {
    cameraPresetRef.current = cameraPreset;
  }, [cameraPreset]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    assistsRef.current = assists;
    if (racingLineMeshRef.current) {
      racingLineMeshRef.current.visible = assists.racingLine;
    }
    try {
      window.localStorage.setItem(ASSISTS_STORAGE_KEY, JSON.stringify(assists));
    } catch {
      // Ignore
    }
    void localTrackDB.setPreference('assists', assists);
  }, [assists]);

  useEffect(() => {
    roomPhaseRef.current = roomPhase;
  }, [roomPhase]);

  useEffect(() => {
    matchSeqRef.current = matchSeq;
  }, [matchSeq]);

  useEffect(() => {
    isMultiplayerRef.current = isMultiplayer;
  }, [isMultiplayer]);

  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  useEffect(() => {
    raceModeRef.current = raceMode;
  }, [raceMode]);

  useEffect(() => {
    botDifficultyRef.current = botDifficulty;
  }, [botDifficulty]);

  useEffect(() => {
    showPerfHudRef.current = showPerfHud;
  }, [showPerfHud]);

  useEffect(() => {
    handlingParamsRef.current = handlingParams;
  }, [handlingParams]);

  useEffect(() => {
    setTrackId(initialTrackId);
  }, [initialTrackId]);

  const reducedMotionRef = useRef<boolean>(reducedMotion);
  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const coarse =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window;
    setIsTouchDevice(coarse);

    const updateOrientationState = () => {
      setIsMobilePortrait(
        isMobilePortraitViewport(window.innerWidth, window.innerHeight, coarse)
      );
    };
    updateOrientationState();
    window.addEventListener('resize', updateOrientationState);

    const rmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(rmQuery.matches);
    const onRmChange = (ev: MediaQueryListEvent) => setReducedMotion(ev.matches);
    rmQuery.addEventListener?.('change', onRmChange);
    return () => {
      window.removeEventListener('resize', updateOrientationState);
      rmQuery.removeEventListener?.('change', onRmChange);
    };
  }, []);

  useEffect(() => {
    inputManager.setTiltEnabled(tiltEnabled);
    if (!tiltEnabled || typeof window === 'undefined') return;
    const onDeviceOrientation = (ev: DeviceOrientationEvent) => {
      const angle = typeof ev.beta === 'number' && Math.abs(ev.beta) > 1 ? ev.beta : (ev.gamma ?? 0);
      inputManager.updateTiltAngleDeg(angle);
    };
    window.addEventListener('deviceorientation', onDeviceOrientation);
    return () =>
      window.removeEventListener('deviceorientation', onDeviceOrientation);
  }, [tiltEnabled, inputManager]);

  const trackMeta = useMemo(
    () =>
      TRACK_REGISTRY.find((t) => t.id === trackId) ?? TRACK_REGISTRY[0],
    [trackId]
  );

  const minimapSvgPath = useMemo(
    () => outlineToSvgPath(trackMeta.minimapOutline),
    [trackMeta]
  );

  const cameraToastTimerRef = useRef<number | null>(null);
  const flashCameraToast = useCallback((preset: TrackCameraPreset) => {
    setCameraToastLabel(CAMERA_PRESET_LABELS[preset]);
    if (cameraToastTimerRef.current !== null) {
      window.clearTimeout(cameraToastTimerRef.current);
    }
    cameraToastTimerRef.current = window.setTimeout(() => {
      setCameraToastLabel(null);
      cameraToastTimerRef.current = null;
    }, 1500);
  }, []);

  useEffect(() => {
    return () => {
      if (cameraToastTimerRef.current !== null) {
        window.clearTimeout(cameraToastTimerRef.current);
      }
    };
  }, []);

  const cycleCamera = useCallback(() => {
    soundFx.playUiClick();
    setCameraPreset((prev) => {
      const next = nextDrivingCameraPreset(prev);
      flashCameraToast(next);
      return next;
    });
  }, [flashCameraToast]);

  const handleTrackSwitch = useCallback((nextId: string) => {
    soundFx.playUiClick();
    setTrackId((prev) => {
      if (prev === nextId) return prev;
      return nextId;
    });
    setPaused(false);
    onChangeTrackIdRef.current?.(nextId);
  }, []);

  const handleQualityChange = useCallback((nextPref: QualityTierPreference) => {
    soundFx.playUiClick();
    saveQualityTierPreference(nextPref);
    setQualityPref(nextPref);
  }, []);

  // Main WebGL Scene + 120 Hz Physics + AI Bots + Multiplayer + Start Lights Effect
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let frameId = 0;

    setLoadingStage('Compiling circuit geometry');
    setLoadingProgress(25);

    const { profile, probe } = resolveQualityTierProfile(qualityPref);
    const isSoftwareGl = probe.isSoftwareGl;

    const spec = getOfficialTrackById(trackId);
    const circuit = compileTrackCircuit(spec, 3.0);

    // Renderer setup: Modern Three.js r160+, ACESFilmicToneMapping, SRGBColorSpace, PCFShadowMap
    const renderer = new THREE.WebGLRenderer({
      antialias: profile.antialias && !isSoftwareGl,
      powerPreference: 'high-performance',
    });

    const initDpr = isSoftwareGl
      ? 1.0
      : Math.min(window.devicePixelRatio || 1, profile.dprCap);
    renderer.setPixelRatio(initDpr);
    renderer.setSize(
      Math.max(320, container.clientWidth),
      Math.max(240, container.clientHeight)
    );
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      inputManager.clearTouchPointers();
      inputManager.clearKeys();
      setWebglLost(true);
      if (!isMultiplayerRef.current) {
        setPaused(true);
      }
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener(
      'webglcontextrestored',
      handleContextRestored
    );

    const scene = new THREE.Scene();

    // Phase 2 EnvironmentManager: Rayleigh sky dome, per-biome PMREM IBL, 2-light natural rig, texel-snapped shadows
    const envManager = createEnvironmentManager(
      renderer,
      scene,
      circuit,
      profile,
      isSoftwareGl
    );

    const camera = new THREE.PerspectiveCamera(
      62,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.25,
      3600
    );

    setLoadingStage('Sculpting terrain & architecture');
    setLoadingProgress(55);

    // Build complete procedural architectural world (Phase 1 geometry + Phase 2 living biome props)
    const world: BuiltTrackWorld = buildTrackWorld(
      circuit,
      profile,
      renderer.capabilities.getMaxAnisotropy()
    );
    scene.add(world.group);
    racingLineMeshRef.current = world.racingLineMesh;
    world.racingLineMesh.visible = assistsRef.current.racingLine;

    // Phase 5 Zero-Allocation Pooled VFX (tinted skidmarks, tier-capped smoke/spray, wall sparks)
    const vfxPool = new TrackVFX(
      profile,
      circuit.biome.gravelHex,
      circuit.biome.groundHex
    );
    scene.add(vfxPool.group);

    // Phase 5 Multi-Camera Rig (Dynamic Chase, Broadcast T-Cam, Nose/Hood, Victory Orbit)
    const cameraRig = new CameraRig(reducedMotionRef.current);

    // Player Car Physics Engine & Phase 3 Sculpted F1 Visual (persisted Garage cosmetics)
    const engine = new RaycastVehicleEngine(circuit, laps);
    const playerCosmetics = loadCarCosmeticConfig();
    const playerCar = buildF1Car(playerCosmetics, {
      castShadows: profile.shadowsEnabled && !isSoftwareGl,
      isSoftwareGl,
    });
    scene.add(playerCar.root);

    // Phase 6 Race State Machine, Swept OBB Checkpoints, 1 ms RaceTimer & 20 Hz Multi-Ghost System
    const raceFsm = new RaceStateMachine();
    const checkpoints = new CheckpointSystem(circuit);
    const raceTimer = new RaceTimer(null, [null, null, null]);
    const ghostRecorder = new GhostRecorder();
    const ghostPlayer = new GhostPlayer(isSoftwareGl);
    const ghostsEnabledForMode = !isMultiplayer && raceMode === 'time_trial';
    ghostPlayer.setEnabled(ghostsEnabledForMode);
    scene.add(ghostPlayer.group);

    let personalBestMs: number | null = null;
    const medalTargets = trackMeta.medalsMs;

    // Seed procedural Target Medal & Rival ghosts immediately in Time Trial (up to 3 simultaneous ghosts with PB)
    if (ghostsEnabledForMode) {
      const nextTarget = getNextTargetMedal(null, medalTargets);
      ghostPlayer.setSlotRecording(
        'medal',
        synthesizeSplineGhostRecording(circuit, nextTarget.targetMs, 0.35)
      );
      ghostPlayer.setSlotRecording(
        'rival',
        synthesizeSplineGhostRecording(circuit, medalTargets.silver, -0.55)
      );
    }

    // Hydrate saved Personal Best, Best Sectors, and compressed pako PB Ghost from IndexedDB (LocalTrackDB)
    void Promise.all([
      localTrackDB.getTrackRecord(trackId),
      localTrackDB.getGhost(trackId),
    ]).then(([record, ghostEntry]) => {
      if (disposed) return;
      if (record) {
        personalBestMs = record.personalBestMs;
        raceTimer.setHistoricalBest(record.personalBestMs, record.bestSectorsMs);
        if (ghostsEnabledForMode) {
          const nextTarget = getNextTargetMedal(record.personalBestMs, medalTargets);
          ghostPlayer.setSlotRecording(
            'medal',
            synthesizeSplineGhostRecording(circuit, nextTarget.targetMs, 0.35)
          );
        }
      }
      if (ghostEntry) {
        const decodedPb = decodeGhostRecording(ghostEntry.compressedPayload);
        if (decodedPb) {
          if (personalBestMs === null || ghostEntry.lapTimeMs < personalBestMs) {
            personalBestMs = ghostEntry.lapTimeMs;
          }
          if (ghostsEnabledForMode) {
            ghostPlayer.setSlotRecording('pb', decodedPb);
          }
          updateRacingLineCoachGeometry(world.racingLineMesh, circuit, decodedPb);
        }
      }
    });

    // AI Bot Cars (Solo AI Race mode: 3–7 AI opponents with 0.92–1.02 pace spread & lateral overtaking offsets)
    const bots: BotAgentRuntime[] = [];
    const botCount =
      !isMultiplayer && raceMode === 'quick_race'
        ? Math.max(3, Math.min(7, aiOpponentCount))
        : 0;
    const botPaintPool = CAR_PAINT_PRESETS.filter(
      (p) => p.id !== playerCosmetics.paintId
    );
    const botCompounds = ['soft', 'medium', 'hard'] as const;
    const botStripes = ['racing_stripe', 'aero_split', 'clean'] as const;
    for (let b = 0; b < botCount; b++) {
      const botEngine = new RaycastVehicleEngine(circuit, laps);
      const preset = botPaintPool[b % botPaintPool.length];
      const botVisual = buildF1Car(
        {
          paintId: preset.id,
          paintHex: preset.hex,
          accentHex: preset.accentHex,
          finish: b % 2 === 0 ? 'gloss' : 'metallic',
          stripeStyle: botStripes[b % botStripes.length],
          tireCompound: botCompounds[b % botCompounds.length],
          rimStyle: 'five_spoke',
        },
        {
          castShadows: profile.shadowsEnabled && !isSoftwareGl,
          isSoftwareGl,
          compact: true,
        }
      );
      scene.add(botVisual.root);
      const gridSpec = computeBotGridSpec(b, botCount);
      bots.push({
        id: `bot-${b}`,
        name: BOT_DRIVER_NAMES[b % BOT_DRIVER_NAMES.length],
        colorHex: preset.hex,
        engine: botEngine,
        driver: new TrackBotDriver(circuit, botDifficulty, gridSpec),
        visual: botVisual,
        gridSlot: b,
      });
    }
    const allVehicleEngines: readonly RaycastVehicleEngine[] = [
      engine,
      ...bots.map((b) => b.engine),
    ];

    // Phase 7 Live Multiplayer Rival Synchronizer (100 ms Hermite jitter buffer + proximity fade)
    const multiplayerSync = new TrackMultiplayerSync(scene.environment);
    scene.add(multiplayerSync.root);

    // Determine player starting grid slot
    const getPlayerGridSlot = (): number => {
      if (isMultiplayer) {
        const idx = playersRef.current.findIndex(
          (p) => p.playerId === selfPlayerId
        );
        return Math.max(0, idx);
      }
      return botCount > 0 ? botCount : 0;
    };

    // Start Sequence State (Flyover -> RaceStateMachine COUNTDOWN ~1.8s -> RACING <-> PAUSED -> FINISHED)
    let flyoverActive = true;
    let flyoverElapsedSec = 0;
    const FLYOVER_DURATION_SEC = 2.6;

    const resetSessionInstant = (skipFlyover: boolean) => {
      const slot = getPlayerGridSlot();
      engine.fullResetRun(slot);
      engine.controlsLocked = true;
      for (const bot of bots) {
        bot.engine.fullResetRun(bot.gridSlot);
        bot.engine.controlsLocked = true;
      }
      checkpoints.reset();
      raceTimer.resetRun();
      ghostRecorder.reset();
      ghostPlayer.resetPlayback();
      vfxPool.clear();
      world.startGantry.setLights(0, false);

      if (skipFlyover) {
        flyoverActive = false;
        flyoverElapsedSec = FLYOVER_DURATION_SEC;
        raceFsm.startCountdown(false);
      } else {
        flyoverActive = true;
        flyoverElapsedSec = 0;
        raceFsm.startCountdown(false);
      }

      // Snap camera behind grid immediately when skipping flyover
      const st = engine.getSnapshot();
      playerCar.root.position.copy(st.position);
      playerCar.root.quaternion.copy(st.quaternion);
      if (skipFlyover) {
        cameraRig.snapBehindCar(camera, st.position, st.quaternion);
      } else {
        cameraRig.updateFlyover(camera, st.position, st.quaternion, 0);
      }
    };

    const respawnAtLastCheckpoint = () => {
      if (flyoverActive || raceFsm.getState() !== 'RACING') return;
      raceFsm.markCheckpointRespawn();
      const respawnIdx = checkpoints.getLastPassedSampleIndex();
      engine.teleportToSampleIndex(respawnIdx, 0);
      const st = engine.getSnapshot();
      playerCar.root.position.copy(st.position);
      playerCar.root.quaternion.copy(st.quaternion);
      cameraRig.snapBehindCar(camera, st.position, st.quaternion);
      hudStore.publish({
        ...hudStore.getSnapshot(),
        pbEligible: false,
        wrongWay: false,
        speedKmh: 0,
      });
      soundFx.playUiClick();
    };

    const forceLightsOutNow = () => {
      flyoverActive = false;
      flyoverElapsedSec = FLYOVER_DURATION_SEC;
      raceFsm.startCountdown(true, performance.now());
      world.startGantry.setLights(0, true);
      engine.controlsLocked = false;
      for (const bot of bots) {
        bot.engine.controlsLocked = false;
      }
      const st = engine.getSnapshot();
      cameraRig.snapBehindCar(camera, st.position, st.quaternion);
    };

    resetSessionInstant(false);
    const playerBotDriver = new TrackBotDriver(circuit, 'hard', 0, 1.0);
    if (autoPilotBotRef.current) {
      forceLightsOutNow();
    }

    let latestSectorSplitToast: {
      readonly sectorNumber: 1 | 2 | 3;
      readonly splitMs: number;
      readonly deltaMs: number | null;
      readonly expiresAtMs: number;
    } | null = null;

    restartCallbackRef.current = () => {
      soundFx.playUiClick();
      inputManager.clearTouchPointers();
      latestSectorSplitToast = null;
      raceFsm.triggerInstantRestart(() => {
        resetSessionInstant(true);
      }, false);
      hudStore.publish({
        ...hudStore.getSnapshot(),
        pbEligible: true,
        wrongWay: false,
        penaltyMs: 0,
        lapElapsedMs: 0,
        raceElapsedMs: 0,
        latestSectorSplit: null,
        startPhase: 'lights',
      });
      setPaused(false);
    };

    skipIntroCallbackRef.current = () => {
      if (flyoverActive) {
        flyoverActive = false;
        flyoverElapsedSec = FLYOVER_DURATION_SEC;
        raceFsm.startCountdown(false);
        const st = engine.getSnapshot();
        cameraRig.snapBehindCar(camera, st.position, st.quaternion);
      }
    };

    // Phase 5 Shader Pre-Warming: compile scene + 1 hidden warm-up frame of all VFX pools during LOADING
    setLoadingStage('Pre-warming shaders & VFX');
    setLoadingProgress(88);
    vfxPool.warmUpShaders(renderer, scene, camera, isSoftwareGl);
    setLoadingProgress(100);
    setLoadingStage(null);

    // Phase 9 InputManager (Keyboard + Multi-Touch pointerIds + Tilt + Gamepad API)
    const inputCallbacks = {
      onPauseToggle: () => setPaused((p) => !p),
      onToggleTelemetry: () => setShowPerfHud((v) => !v),
      onCycleCamera: () => cycleCamera(),
      onToggleRacingLine: () => {
        soundFx.playUiClick();
        setAssists((prev) => ({ ...prev, racingLine: !prev.racingLine }));
      },
      onCheckpointRespawn: () => respawnAtLastCheckpoint(),
      onInstantRestart: () => restartCallbackRef.current?.(),
      onSkipIntroOrRestart: () => restartCallbackRef.current?.(),
      onSkipFlyover: () => skipIntroCallbackRef.current?.(),
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const handled = inputManager.handleKeyDown(
        e.code,
        pausedRef.current,
        flyoverActive,
        inputCallbacks
      );
      if (handled) {
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      inputManager.handleKeyUp(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const onVisibilityChange = () => {
      inputManager.clearTouchPointers();
      inputManager.clearKeys();
      if (document.hidden && !isMultiplayerRef.current) {
        setPaused(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // ResizeObserver
    const resizeObserver = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // Multiplayer binary frame subscription (28-byte compact transform frames at 20 Hz)
    let unsubscribeCarFrames: (() => void) | null = null;
    if (isMultiplayer && wsClient) {
      unsubscribeCarFrames = wsClient.subscribeBinaryCarFrames(
        (frame: CarTransformFrame) => {
          if (disposed) return;
          multiplayerSync.ingestBinaryFrame(
            frame,
            selfPlayerId,
            playersRef.current,
            performance.now()
          );
        }
      );
    }

    // Start procedural audio loop
    soundFx.startEngineLoop();

    // Dynamic DPR + Performance telemetry tracker
    const dprController = new DynamicDprController();
    let latestPerf: PerfTelemetrySnapshot = {
      fps: 60,
      p50Ms: 16.6,
      p95Ms: 16.6,
      p99Ms: 16.6,
      drawCalls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
      tier: profile.id,
      effectiveDpr: initDpr,
      isSoftwareGl,
    };

    // Halt outbound 20 Hz binary car frames synchronously before room:leave or lobby:start cancel
    let netSendHalted = false;
    const unregisterBeforeLeave = wsClient?.registerBeforeLeaveHook(() => {
      netSendHalted = true;
    });

    // Expose deterministic verification hook for automated screenshots & benchmarks
    window.__TRACK_VERIFY__ = {
      loadTrack: (nextId: string) => handleTrackSwitch(nextId),
      setCamera: (preset: TrackCameraPreset) => {
        cameraPresetRef.current = preset;
        setCameraPreset(preset);
      },
      setQuality: (pref: QualityTierPreference) => handleQualityChange(pref),
      skipFlyoverAndLights: () => forceLightsOutNow(),
      setAutoPilotBot: (enabled: boolean) => {
        autoPilotBotRef.current = enabled;
        if (enabled) {
          forceLightsOutNow();
        }
      },
      setHandlingLabOpen: (open: boolean) => setShowPerfHud(open),
      teleportToU: (u: number) => {
        forceLightsOutNow();
        const clampedU = ((u % 1) + 1) % 1;
        const idx =
          Math.floor(clampedU * circuit.samples.length) % circuit.samples.length;
        engine.teleportToSampleIndex(idx);
        checkpoints.syncToSampleIndex(idx, circuit.samples.length);
        const st = engine.getSnapshot();
        playerCar.root.position.copy(st.position);
        playerCar.root.quaternion.copy(st.quaternion);
        cameraRig.snapBehindCar(camera, st.position, st.quaternion);
      },
      getCameraState: () => ({
        preset: cameraRig.getActivePreset(),
        fov: Math.round(cameraRig.getCurrentFov() * 10) / 10,
        warmedUp: vfxPool.isWarmedUp(),
      }),
      getVfxCounts: () => vfxPool.getActiveCounts(),
      getStats: () => ({
        drawCalls: renderer.info.render.calls || latestPerf.drawCalls,
        triangles: renderer.info.render.triangles || latestPerf.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        trackId,
      }),
      getMetrics: () => {
        const snap = engine.getSnapshot();
        return {
          ...latestPerf,
          trackId,
          speedKmh: Math.round(snap.forwardSpeedMps * 3.6),
          lap: Math.min(laps, checkpoints.getCurrentLap()),
          phase: flyoverActive ? 'flyover' : raceFsm.getState().toLowerCase(),
          carTriangles: playerCar.triangleCount,
        };
      },
    };

    // Phase 4 Deterministic 120 Hz FixedStepLoopController (MAX_SUBSTEPS = 8, alpha interpolation)
    const loopController = new FixedStepLoopController(performance.now());
    let wasPausedLastFrame = false;
    let lastHudEmitMs = -1000;
    let lastNetSendMs = 0;
    let netSeq = 0;
    let lastHapticGear = 1;
    const handlingHistoryBuffer: HandlingTelemetryPoint[] = [];

    // Pre-allocated mutable CameraRig input struct (zero per-frame object allocations)
    const camRigInput = {
      preset: 'chase' as TrackCameraPreset,
      carPosition: playerCar.root.position,
      carQuaternion: playerCar.root.quaternion,
      speedMps: 0,
      steerNormalized: 0,
      boosting: false,
      isOnKerb: false,
      airborne: false,
      finished: false,
      dt: FIXED_DT,
      circuit,
    };

    const tick = () => {
      if (disposed) return;

      const nowMs = performance.now();
      const isPaused = pausedRef.current;
      if (isPaused && !raceFsm.isPaused()) {
        raceFsm.pause();
      } else if (!isPaused && raceFsm.isPaused()) {
        raceFsm.resume();
      }
      if (wasPausedLastFrame && !isPaused) {
        loopController.reset(nowMs);
      }
      wasPausedLastFrame = isPaused;

      // Poll Gamepad edge actions (B/Circle restart, Y/Triangle camera, Start pause) + read unified input
      inputManager.pollGamepadActions(isPaused, inputCallbacks);
      const manualInput = inputManager.readControlInput();
      const hasManualInput =
        manualInput.throttle > 0.01 ||
        manualInput.brake > 0.01 ||
        Math.abs(manualInput.steer) > 0.01 ||
        manualInput.handbrake ||
        manualInput.boost;
      const input: VehicleControlInput =
        autoPilotBotRef.current && !hasManualInput
          ? playerBotDriver.computeInput(engine, allVehicleEngines)
          : manualInput;

      // Apply live Dev Handling Lab & Driving Assist updates before physics steps
      engine.setAssists(assistsRef.current);
      engine.setHandlingParams(handlingParamsRef.current);

      const stepRes = loopController.advance(
        nowMs,
        (fixedDt) => {
          _prevPlayerPos.copy(engine.position);
          const stepInput: VehicleControlInput =
            autoPilotBotRef.current && !hasManualInput
              ? playerBotDriver.computeInput(engine, allVehicleEngines)
              : input;
          engine.stepFixed(stepInput, fixedDt);

          if (!flyoverActive && raceFsm.getState() === 'RACING') {
            // Swept OBB anti-tunneling checkpoint & exact sub-tick 1 ms timer update
            const cpRes = checkpoints.step(_prevPlayerPos, engine.position);
            const timerRes = raceTimer.advanceStep(
              fixedDt,
              cpRes.completedSectorIndex,
              cpRes.completedLap,
              cpRes.crossingAlpha,
              raceFsm.isPbEligible()
            );

            // 20 Hz Quantized Ghost Recording
            ghostRecorder.recordIfDue(
              raceTimer.getCurrentLapMs(),
              engine.position,
              engine.quaternion,
              input.steer,
              engine.braking,
              engine.boosting,
              engine.gear
            );

            if (cpRes.crossedGateIndex >= 0 && !cpRes.completedLap) {
              if (cpRes.completedSectorIndex !== -1) {
                soundFx.playSectorSplitChime(timerRes.sectorDeltaMs);
                const snapAfterSplit = raceTimer.getSnapshot();
                const sIdx = cpRes.completedSectorIndex;
                const splitMs = snapAfterSplit.currentSectorsMs[sIdx] ?? 0;
                latestSectorSplitToast = {
                  sectorNumber: (sIdx + 1) as 1 | 2 | 3,
                  splitMs,
                  deltaMs: timerRes.sectorDeltaMs,
                  expiresAtMs: nowMs + 3200,
                };
              } else {
                soundFx.playCheckpointChime();
              }
              if (
                !netSendHalted &&
                isMultiplayerRef.current &&
                wsClient &&
                roomPhaseRef.current === 'IN_GAME'
              ) {
                wsClient.sendTrackEvent({
                  matchSeq: matchSeqRef.current ?? 1,
                  kind: 'checkpoint',
                  checkpointIndex: cpRes.crossedGateIndex,
                  totalCheckpoints: checkpoints.gates.length,
                  lap: Math.min(laps, checkpoints.getCurrentLap()),
                });
              }
            }

            if (cpRes.completedLap && timerRes.completedLapTimeMs !== null) {
              const lapMs = timerRes.completedLapTimeMs;
              const tSnap = raceTimer.getSnapshot();
              const completedLapNumber = Math.max(
                1,
                checkpoints.getCurrentLap() - 1
              );
              if (
                !netSendHalted &&
                isMultiplayerRef.current &&
                wsClient &&
                roomPhaseRef.current === 'IN_GAME'
              ) {
                wsClient.sendTrackEvent({
                  matchSeq: matchSeqRef.current ?? 1,
                  kind: 'lap_complete',
                  checkpointIndex: 0,
                  totalCheckpoints: checkpoints.gates.length,
                  lap: completedLapNumber,
                  lapTimeMs: Math.round(lapMs),
                  raceTimeMs: Math.round(raceTimer.getTotalRaceMs()),
                  pbEligible: raceFsm.isPbEligible(),
                });
              }

              if (raceFsm.isPbEligible()) {
                void localTrackDB.saveTrackResult(
                  trackId,
                  lapMs,
                  tSnap.currentSectorsMs,
                  medalTargets
                );
                if (timerRes.isNewBestLap) {
                  personalBestMs = lapMs;
                  const compressed = ghostRecorder.finalizeCompressed(lapMs);
                  if (compressed.byteLength > 0) {
                    void localTrackDB.saveGhost({
                      trackId,
                      lapTimeMs: lapMs,
                      sectorTimesMs: tSnap.currentSectorsMs,
                      compressedPayload: compressed,
                      byteLength: compressed.byteLength,
                      recordedAt: Date.now(),
                    });
                    const decodedPb = decodeGhostRecording(compressed);
                    if (decodedPb) {
                      if (ghostsEnabledForMode) {
                        ghostPlayer.setSlotRecording('pb', decodedPb);
                      }
                      updateRacingLineCoachGeometry(
                        world.racingLineMesh,
                        circuit,
                        decodedPb
                      );
                    }
                  }
                }
              }
              ghostRecorder.reset();
              soundFx.playLapFinishChime(timerRes.isNewBestLap);

              if (
                checkpoints.getCurrentLap() > laps &&
                multiplayerMode !== 'TIME_ATTACK_LIVE'
              ) {
                raceFsm.finish();
                engine.finished = true;
                engine.finishTimeMs = raceTimer.getTotalRaceMs();
                if (
                  !netSendHalted &&
                  isMultiplayerRef.current &&
                  wsClient &&
                  roomPhaseRef.current === 'IN_GAME'
                ) {
                  wsClient.sendTrackEvent({
                    matchSeq: matchSeqRef.current ?? 1,
                    kind: 'race_finish',
                    checkpointIndex: 0,
                    totalCheckpoints: checkpoints.gates.length,
                    lap: laps,
                    lapTimeMs: Math.round(lapMs),
                    raceTimeMs: Math.round(raceTimer.getTotalRaceMs()),
                    pbEligible: raceFsm.isPbEligible(),
                  });
                }
              }
            }
          }

          for (let b = 0; b < bots.length; b++) {
            const bot = bots[b];
            const botInput = bot.driver.computeInput(
              bot.engine,
              allVehicleEngines
            );
            bot.engine.stepFixed(botInput, fixedDt);
          }
        },
        isPaused
      );

      const rawFrameMs = stepRes.rawFrameMs;
      const dt = Math.min(0.05, stepRes.frameDt);
      const renderAlpha = stepRes.alpha;

      // 1. Pre-race Flyover & Phase 6 RaceStateMachine (5-Red-Light ~1.8s Start + Wrong-Way)
      if (!isPaused) {
        if (flyoverActive) {
          flyoverElapsedSec += dt;
          if (flyoverElapsedSec >= FLYOVER_DURATION_SEC) {
            flyoverActive = false;
            raceFsm.startCountdown(false, nowMs);
            const st = engine.getSnapshot();
            cameraRig.snapBehindCar(camera, st.position, st.quaternion);
          }
        } else {
          const speedMag = engine.velocity.length();
          let velDotFwd = 1;
          if (speedMag > 0.5) {
            _velUnitScratch.copy(engine.velocity).multiplyScalar(1 / speedMag);
            const trackFwd =
              circuit.samples[engine.nearestSampleIndex]?.tangent;
            if (trackFwd) {
              velDotFwd = _velUnitScratch.dot(trackFwd);
            }
          }
          const fsmEvents = raceFsm.update(
            dt,
            nowMs,
            input.throttle,
            velDotFwd,
            speedMag
          );
          const fsmSnap = raceFsm.getSnapshot();
          if (fsmEvents.lightTicked) {
            world.startGantry.setLights(fsmSnap.redLightsLit, false);
            soundFx.playCountdownTick(false);
          }
          if (fsmEvents.jumpStartedNow) {
            raceTimer.addPenaltyMs(3000);
            engine.addTimePenaltyMs(3000);
          }
          if (fsmEvents.lightsOutNow) {
            world.startGantry.setLights(0, true);
            soundFx.playCountdownTick(true);
            triggerHaptic('lights_out');
            engine.controlsLocked = false;
            for (const bot of bots) {
              bot.engine.controlsLocked = false;
            }
          }
          if (fsmSnap.state === 'RACING' && !fsmSnap.greenLights) {
            world.startGantry.setLights(0, false);
          }
        }
      }

      const st: VehicleSimulationState = engine.getSnapshot();
      const fsmSnap = raceFsm.getSnapshot();
      const isActivelyRacing = !flyoverActive && fsmSnap.state === 'RACING';

      // 3. Interpolated Player Car Transform + Sprung Visual Weight Transfer + Articulated Wheels
      engine.transformInterp.interpolateInto(
        renderAlpha,
        playerCar.root.position,
        playerCar.root.quaternion
      );
      playerCar.root.position.y += st.visualHeaveOffsetM;
      for (let i = 0; i < 4; i++) {
        _wheelSteerScratch[i] = st.wheels[i].steerRad;
        _wheelSpinScratch[i] = st.wheels[i].spinRad;
        _wheelCompScratch[i] = st.wheels[i].compression;
      }
      updateF1CarVisual(playerCar, {
        wheelSteerRad: _wheelSteerScratch,
        wheelSpinRad: _wheelSpinScratch,
        wheelCompression: _wheelCompScratch,
        braking: st.braking,
        brakeForce: input.brake,
        boosting: st.boosting,
        speedMps: Math.abs(st.forwardSpeedMps),
        pitchRad: st.visualPitchOffsetRad,
        rollRad: st.visualRollOffsetRad,
        dt: Math.max(FIXED_DT, dt),
      });

      // 4. Phase 5 Zero-Allocation Pooled VFX: Surface-Tinted Skidmarks, Smoke/Spray & Wall Sparks
      if (!isPaused && isActivelyRacing) {
        const rearL = st.wheels[2].worldPos;
        const rearR = st.wheels[3].worldPos;
        if (st.wallImpactIntensity > 0.25) {
          soundFx.playBarrierImpact(st.wallImpactIntensity);
          triggerHaptic('wall_scrape');
        }
        vfxPool.emitFromVehicle(
          rearL.x,
          rearL.y,
          rearL.z,
          rearR.x,
          rearR.y,
          rearR.z,
          st.position.x,
          st.position.y,
          st.position.z,
          st.velocity.x,
          st.velocity.z,
          st.forwardSpeedMps,
          st.slipAngleDeg,
          st.braking,
          st.drifting,
          st.airborne,
          st.physicsSurface,
          st.wallImpactIntensity
        );
        vfxPool.update(dt);
      }

      // 5. Audio Engine Sync & Tactile Haptics (Gear Shift / Kerb Ride)
      if (!isPaused) {
        const speedKmh = Math.abs(st.forwardSpeedMps) * 3.6;
        const slipRatio = Math.min(
          1,
          Math.abs(st.lateralSlipMps) / Math.max(6, Math.abs(st.forwardSpeedMps))
        );
        if (isActivelyRacing) {
          if (st.gear !== lastHapticGear && speedKmh > 22) {
            lastHapticGear = st.gear;
            triggerHaptic('gear_shift');
          } else {
            lastHapticGear = st.gear;
          }
          if (st.isOnKerb && speedKmh > 25) {
            triggerHaptic('kerb_ride');
          }
        }
        soundFx.updateEngineLoop(
          st.rpm,
          isActivelyRacing ? input.throttle : 0,
          st.drifting,
          st.boosting,
          {
            speedKmh,
            gear: st.gear,
            slipRatio,
            isOnKerb: st.isOnKerb,
            isOnGravel: st.physicsSurface === 'GRAVEL',
            isOnGrass: st.physicsSurface === 'GRASS',
            isAsphalt:
              st.physicsSurface === 'ASPHALT' || st.physicsSurface === 'KERB',
          }
        );
      }

      // 6. Sync AI Bot Visuals (alpha-interpolated for 60/120/144 Hz smoothness)
      for (let b = 0; b < bots.length; b++) {
        const bot = bots[b];
        const bs = bot.engine.getSnapshot();
        bot.engine.transformInterp.interpolateInto(
          renderAlpha,
          bot.visual.root.position,
          bot.visual.root.quaternion
        );
        for (let i = 0; i < 4; i++) {
          _wheelSteerScratch[i] = bs.wheels[i].steerRad;
          _wheelSpinScratch[i] = bs.wheels[i].spinRad;
          _wheelCompScratch[i] = bs.wheels[i].compression;
        }
        updateOpenWheelCarVisual(bot.visual, {
          wheelSteerRad: _wheelSteerScratch,
          wheelSpinRad: _wheelSpinScratch,
          wheelCompression: _wheelCompScratch,
          braking: bs.braking,
          boosting: bs.boosting,
          speedMps: Math.abs(bs.forwardSpeedMps),
          pitchRad: bs.visualPitchOffsetRad,
          rollRad: bs.visualRollOffsetRad,
          dt,
        });
      }

      // 7. Phase 6 Multi-Ghost Playback (up to 3 simultaneous Fresnel ghosts with Proximity Fade)
      ghostPlayer.update(
        raceTimer.getCurrentLapMs(),
        playerCar.root.position,
        isActivelyRacing,
        dt
      );

      // 8. Phase 7 Multiplayer 100 ms Hermite Jitter Buffer + Proximity Fade + Outbound 28-Byte Car Frame
      multiplayerSync.update(nowMs, dt, playerCar.root.position);

      // Check KNOCKOUT elimination state for local player
      const myLiveStanding = trackRaceStateRef.current?.standings.find(
        (s) => s.playerId === selfPlayerId
      );
      const isEliminatedInKnockout = Boolean(myLiveStanding?.eliminated);
      if (isEliminatedInKnockout) {
        engine.controlsLocked = true;
      }

      if (
        !netSendHalted &&
        !isEliminatedInKnockout &&
        isMultiplayerRef.current &&
        wsClient &&
        roomPhaseRef.current === 'IN_GAME' &&
        nowMs - lastNetSendMs >= 50
      ) {
        lastNetSendMs = nowMs;
        const selfIdx = playersRef.current.findIndex(
          (p) => p.playerId === selfPlayerId
        );
        if (selfIdx >= 0) {
          netSeq = (netSeq + 1) & 0xffff;
          wsClient.sendCarTransformFrame(
            {
              playerIdx: selfIdx,
              seq: netSeq,
              timestamp: Math.round(nowMs) & 0xffff,
              position: [st.position.x, st.position.y, st.position.z],
              quaternion: [
                st.quaternion.x,
                st.quaternion.y,
                st.quaternion.z,
                st.quaternion.w,
              ],
              speedMetersPerSec: st.forwardSpeedMps,
              checkpoint: Math.max(
                0,
                Math.min(31, checkpoints.getLastPassedGateIndex())
              ),
              lap: Math.max(1, Math.min(7, checkpoints.getCurrentLap())),
              steer: input.steer,
              throttle: input.throttle,
              brakeInput: input.brake,
              flags: {
                braking: st.braking,
                boosting: st.boosting,
                drifting: st.drifting,
                airborne: st.airborne,
              },
            },
            matchSeqRef.current
          );
        }
      }

      // 9. Coastal sea shimmer UV scroll
      if (world.seaTexture && !isPaused) {
        world.seaTexture.offset.x = (world.seaTexture.offset.x + dt * 0.012) % 1;
        world.seaTexture.offset.y = (world.seaTexture.offset.y + dt * 0.008) % 1;
      }

      // 10. Phase 5 Zero-Allocation Multi-Camera Rig
      cameraRig.setReducedMotion(reducedMotionRef.current);
      const camPreset = cameraPresetRef.current;
      envManager.setOverviewMode(camPreset === 'orbit');

      if (flyoverActive) {
        cameraRig.updateFlyover(
          camera,
          playerCar.root.position,
          playerCar.root.quaternion,
          flyoverElapsedSec / FLYOVER_DURATION_SEC
        );
      } else {
        const spectatorTarget = isEliminatedInKnockout
          ? multiplayerSync.getFirstRivalWorldPose()
          : null;
        if (spectatorTarget) {
          camRigInput.preset = 'chase';
          camRigInput.carPosition = spectatorTarget.position;
          camRigInput.carQuaternion = spectatorTarget.quaternion;
          camRigInput.speedMps = spectatorTarget.speedMps;
          camRigInput.steerNormalized = 0;
          camRigInput.boosting = false;
          camRigInput.isOnKerb = false;
          camRigInput.airborne = false;
          camRigInput.finished = false;
          camRigInput.dt = dt;
          cameraRig.update(camera, camRigInput);
        } else {
          camRigInput.preset = camPreset;
          camRigInput.carPosition = playerCar.root.position;
          camRigInput.carQuaternion = playerCar.root.quaternion;
          camRigInput.speedMps = st.forwardSpeedMps;
          camRigInput.steerNormalized = input.steer;
          camRigInput.boosting = st.boosting;
          camRigInput.isOnKerb = st.isOnKerb;
          camRigInput.airborne = st.airborne;
          camRigInput.finished = fsmSnap.state === 'FINISHED' || st.finished;
          camRigInput.dt = dt;
          cameraRig.update(camera, camRigInput);
        }
      }

      // 11. Texel-Snapped Car-Following Shadow Light & Sky Dome Update
      envManager.update(camRigInput.carPosition, camera.position);

      // 12. Render Frame
      renderer.render(scene, camera);

      // 13. Dynamic DPR & Performance Telemetry Recording
      const dprRes = dprController.recordFrame(
        rawFrameMs,
        nowMs,
        profile,
        isSoftwareGl
      );
      if (dprRes.changed) {
        renderer.setPixelRatio(dprRes.effectiveDpr);
      }
      latestPerf = {
        fps: Math.round(dprRes.fps),
        p50Ms: Math.round(dprRes.p50Ms * 10) / 10,
        p95Ms: Math.round(dprRes.p95Ms * 10) / 10,
        p99Ms: Math.round(dprRes.p99Ms * 10) / 10,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        tier: profile.id,
        effectiveDpr: dprRes.effectiveDpr,
        isSoftwareGl,
      };

      // 14. Throttled React HUD Sync (12 Hz max — never every rAF frame!)
      if (nowMs - lastHudEmitMs >= 85) {
        lastHudEmitMs = nowMs;

        // Compute race ranking against AI bots
        const myScore = (st.currentLap - 1) + st.progressU;
        let rank = 1;
        const dots: { x: number; y: number; color: string; isSelf: boolean }[] = [];

        for (let b = 0; b < bots.length; b++) {
          const bs = bots[b].engine.getSnapshot();
          const botScore = (bs.currentLap - 1) + bs.progressU;
          if (botScore > myScore) rank += 1;
          const pt = projectToMinimap(circuit, bs.position.x, bs.position.z);
          dots.push({ x: pt.x, y: pt.y, color: bots[b].colorHex, isSelf: false });
        }
        let remoteRivalCount = 0;
        for (const rival of multiplayerSync.getRivals()) {
          if (!rival.visual.root.visible) continue;
          remoteRivalCount += 1;
          const pt = projectToMinimap(
            circuit,
            rival.visual.root.position.x,
            rival.visual.root.position.z
          );
          dots.push({ x: pt.x, y: pt.y, color: rival.carPaintHex, isSelf: false });
        }
        const selfPt = projectToMinimap(circuit, st.position.x, st.position.z);
        dots.push({ x: selfPt.x, y: selfPt.y, color: '#FF3B30', isSelf: true });

        if (isMultiplayerRef.current) {
          const liveStandings = trackRaceStateRef.current?.standings ?? null;
          if (myLiveStanding) {
            rank = myLiveStanding.position;
          }
          const pills = multiplayerSync.projectRivalPills(
            camera,
            container.clientWidth,
            container.clientHeight,
            playerCar.root.position,
            playersRef.current,
            liveStandings,
            voiceSnapshotRef.current?.peers
          );
          setRivalPills(pills);
          const specTarget = isEliminatedInKnockout
            ? multiplayerSync.getFirstRivalWorldPose()
            : null;
          setSpectatingRivalName(specTarget ? specTarget.displayName : null);
        }

        // Live PB delta estimate + 1 ms RaceTimer snapshot
        const timerSnap = raceTimer.getSnapshot();
        const hudStartPhase: 'flyover' | 'lights' | 'racing' = flyoverActive
          ? 'flyover'
          : fsmSnap.state === 'COUNTDOWN'
            ? 'lights'
            : 'racing';

        let pbDeltaMs: number | null = null;
        if (personalBestMs !== null && isActivelyRacing && st.progressU > 0.02) {
          pbDeltaMs = Math.round(timerSnap.currentLapMs - personalBestMs * st.progressU);
        }

        const isFinishedNow =
          fsmSnap.state === 'FINISHED' ||
          st.finished ||
          Boolean(myLiveStanding?.finished) ||
          Boolean(trackRaceStateRef.current?.sessionFinished);
        const totalRacersCount = isMultiplayerRef.current
          ? Math.max(
              1 + remoteRivalCount,
              trackRaceStateRef.current?.standings.length ?? playersRef.current.length
            )
          : 1 + bots.length;

        if (
          latestSectorSplitToast &&
          nowMs >= latestSectorSplitToast.expiresAtMs
        ) {
          latestSectorSplitToast = null;
        }

        const speedKmhRounded = Math.round(Math.abs(st.forwardSpeedMps) * 3.6);
        const edgeOverlayEl = highSpeedEdgeOverlayRef.current;
        if (edgeOverlayEl) {
          const edgeIntensity =
            hudStartPhase === 'racing' && !isFinishedNow && !isPaused
              ? computeHighSpeedEdgeIntensity(
                  Math.abs(st.forwardSpeedMps),
                  reducedMotionRef.current
                )
              : 0;
          edgeOverlayEl.style.opacity =
            edgeIntensity > 0.01 ? String(edgeIntensity) : '0';
        }

        hudStore.publish({
          speedKmh: speedKmhRounded,
          gear: st.gear,
          rpm: Math.round(st.rpm),
          boostCharge: st.boostCharge,
          boosting: st.boosting,
          lap: Math.min(laps, checkpoints.getCurrentLap()),
          totalLaps: laps,
          lapElapsedMs: timerSnap.currentLapMs,
          raceElapsedMs: timerSnap.totalRaceMs,
          personalBestMs: timerSnap.bestLapMs ?? personalBestMs,
          pbDeltaMs,
          sectorsMs: timerSnap.currentSectorsMs,
          bestSectorsMs: timerSnap.bestSectorsMs,
          sectorDeltasMs: timerSnap.sectorDeltasMs,
          sectorIsPb: timerSnap.sectorIsPersonalBest,
          latestSectorSplit: latestSectorSplitToast,
          pbEligible: fsmSnap.pbEligible,
          wrongWay: fsmSnap.wrongWay,
          activeGhostCount: ghostPlayer.getActiveGhostCount(),
          nextCornerName: st.nextCorner?.corner.name ?? null,
          nextCornerDistM: st.nextCorner
            ? Math.round(st.nextCorner.distanceMeters)
            : null,
          nextCornerSpeedKmh: st.nextCorner?.corner.targetSpeedKmh ?? null,
          positionRank: rank,
          totalRacers: Math.max(1, totalRacersCount),
          penaltyMs: timerSnap.penaltyMs,
          finished: isFinishedNow,
          finishTimeMs: isFinishedNow ? timerSnap.totalRaceMs : st.finishTimeMs,
          startPhase: hudStartPhase,
          redLightsLit: fsmSnap.redLightsLit,
          greenLights: fsmSnap.greenLights,
          reactionMs: fsmSnap.reactionMs,
          jumpStartPenalty: fsmSnap.jumpStartPenalty,
          minimapDots: dots,
        });

        if (showPerfHudRef.current) {
          setPerfHud(latestPerf);
          handlingHistoryBuffer.push({
            speedKmh: Math.abs(st.forwardSpeedMps) * 3.6,
            lateralG: st.lateralG,
            slipAngleDeg: st.slipAngleDeg,
            downforceKn: st.downforceN / 1000,
            surface: st.physicsSurface,
            absActive: st.absActive,
            tcActive: st.tcActive,
          });
          if (handlingHistoryBuffer.length > 72) {
            handlingHistoryBuffer.shift();
          }
          setHandlingHistory(handlingHistoryBuffer.slice());
        }
      }

      if (isSoftwareGl) {
        // Gentle pacer on CPU/SwiftShader renderers without blocking on WebGL2 fenceSync
        frameId = window.setTimeout(() => {
          if (!disposed) frameId = requestAnimationFrame(tick);
        }, 32);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    // Always draw first frame immediately via rAF (never block before first render)
    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      netSendHalted = true;
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      unregisterBeforeLeave?.();
      unsubscribeCarFrames?.();
      soundFx.stopEngineLoop();

      renderer.domElement.removeEventListener(
        'webglcontextlost',
        handleContextLost
      );
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored
      );

      world.dispose();
      envManager.dispose();
      vfxPool.dispose();
      ghostPlayer.dispose();
      disposeObjectTree(playerCar.root);
      for (const bot of bots) {
        disposeObjectTree(bot.visual.root);
      }
      multiplayerSync.dispose();
      renderer.dispose();
      racingLineMeshRef.current = null;
      if (window.__TRACK_VERIFY__) {
        delete window.__TRACK_VERIFY__;
      }
    };
  }, [
    trackId,
    laps,
    isMultiplayer,
    multiplayerMode,
    raceMode,
    botDifficulty,
    aiOpponentCount,
    qualityPref,
    selfPlayerId,
    hudStore,
    inputManager,
  ]);

  const handleTouchPointerDown = useCallback(
    (pointerId: number, action: TouchControlAction) => {
      inputManager.handlePointerDown(pointerId, action);
    },
    [inputManager]
  );

  const handleTouchPointerUp = useCallback(
    (pointerId: number) => {
      inputManager.handlePointerUp(pointerId);
    },
    [inputManager]
  );

  return (
    <div
      className="relative w-full h-[calc(100dvh-5.25rem)] min-h-[320px] rounded-[22px] overflow-hidden border border-[var(--studio-hairline)] bg-[#14171D] select-none touch-none"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Phase 5 High-Speed Edge Cue (> 240 km/h minimalist radial vignette + aero streaks; updated via ref without React re-render) */}
      <div
        ref={highSpeedEdgeOverlayRef}
        aria-hidden="true"
        className="absolute inset-0 z-[5] pointer-events-none transition-opacity duration-150"
        style={{
          opacity: 0,
          background:
            'radial-gradient(ellipse 68% 64% at 50% 50%, rgba(16,18,24,0) 56%, rgba(16,18,24,0.34) 100%)',
        }}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="w-full h-full"
        >
          {HIGH_SPEED_STREAK_ANGLES.map((deg, idx) => {
            const rad = (deg * Math.PI) / 180;
            const innerR = 40 + (idx % 3) * 3.5;
            const outerR = 57;
            const x1 = 50 + Math.cos(rad) * innerR;
            const y1 = 50 + Math.sin(rad) * innerR;
            const x2 = 50 + Math.cos(rad) * outerR;
            const y2 = 50 + Math.sin(rad) * outerR;
            return (
              <line
                key={deg}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#F5F5F7"
                strokeOpacity={0.28}
                strokeWidth={0.22}
                strokeLinecap="round"
              />
            );
          })}
        </svg>
      </div>

      {/* Phase 7 Floating Studio Glass Rival Name/Position Pills + Live Voice-Speaking Dots */}
      {isMultiplayer &&
        rivalPills.map((pill) => (
          <div
            key={pill.playerId}
            aria-hidden="true"
            className="absolute z-[8] pointer-events-none -translate-x-1/2 -translate-y-full rounded-[10px] bg-[#16181E]/92 border border-white/14 px-2.5 py-1 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 tabular-nums"
            style={{
              left: `${pill.screenX}px`,
              top: `${pill.screenY}px`,
            }}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor: pill.voiceSpeaking
                  ? '#34C759'
                  : pill.carPaintHex,
              }}
            />
            <span className="font-mono font-semibold text-[#A1A1A6]">
              P{pill.positionRank}
            </span>
            <span className="truncate max-w-[110px]">{pill.displayName}</span>
            {pill.voiceSpeaking && (
              <span className="text-[9px] font-semibold uppercase tracking-wider text-[#34C759]">
                MIC
              </span>
            )}
          </div>
        ))}

      {/* Pre-Race Loading Progress Overlay */}
      {loadingStage && (
        <div className="absolute inset-0 z-30 bg-[#14171D] text-[#F5F5F7] flex flex-col items-center justify-center p-6">
          <div className="w-full max-w-sm flex flex-col gap-3">
            <div className="text-lg font-semibold tracking-[-0.02em]">
              {trackMeta.name}
            </div>
            <div className="text-xs text-[#A1A1A6]">{loadingStage}</div>
            <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-[#F5F5F7] transition-all duration-150"
                style={{ width: `${loadingProgress}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* WebGL Context Lost Recovery Banner */}
      {webglLost && (
        <div className="absolute inset-0 z-40 bg-[#14171D]/95 text-[#F5F5F7] flex flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="text-base font-semibold">Graphics Context Paused</div>
          <p className="text-xs text-[#A1A1A6] max-w-sm">
            The browser paused WebGL rendering. Switch to Low quality or reload
            the circuit to recover smoothly.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setWebglLost(false);
                handleQualityChange('low');
              }}
              className="px-4 py-2 rounded-[10px] bg-[#F5F5F7] text-[#1D1D1F] text-xs font-semibold"
            >
              Switch to Low Quality
            </button>
            <button
              type="button"
              onClick={() => {
                setWebglLost(false);
                restartCallbackRef.current?.();
              }}
              className="px-4 py-2 rounded-[10px] bg-white/14 text-[#F5F5F7] text-xs font-semibold"
            >
              Resume Session
            </button>
          </div>
        </div>
      )}

      {/* PHASE 9 MINIMALIST STUDIO GLASS RACING HUD, MOBILE PEDALS & FROSTED VICTORY RESULTS SHEET */}
      <RaceHUD
        store={hudStore}
        trackMeta={trackMeta}
        minimapSvgPath={minimapSvgPath}
        cameraPreset={cameraPreset}
        cameraToastLabel={cameraToastLabel}
        racingLineEnabled={assists.racingLine}
        showTelemetry={showPerfHud}
        isMultiplayer={isMultiplayer}
        sessionMinutes={sessionMinutes}
        trackRaceState={trackRaceState}
        estimatedServerTimeMs={estimatedServerTimeMs}
        selfPlayerId={selfPlayerId}
        spectatingRivalName={spectatingRivalName}
        isTouchDevice={isTouchDevice}
        isMobilePortrait={isMobilePortrait}
        tiltEnabled={tiltEnabled}
        paused={paused}
        onInstantRestart={() => restartCallbackRef.current?.()}
        onCycleCamera={cycleCamera}
        onToggleRacingLine={() => {
          soundFx.playUiClick();
          setAssists((prev) => ({ ...prev, racingLine: !prev.racingLine }));
        }}
        onOpenGarage={
          onOpenGarage && !isMultiplayer
            ? () => {
                soundFx.playUiClick();
                onOpenGarage();
              }
            : undefined
        }
        onOpenPause={() => setPaused(true)}
        onOpenTrackBrowser={() => {
          soundFx.playUiClick();
          setPaused(true);
          setShowTrackBrowserModal(true);
        }}
        onToggleTelemetry={() => setShowPerfHud((v) => !v)}
        onSkipFlyover={() => skipIntroCallbackRef.current?.()}
        onNextCircuit={(nextId) => handleTrackSwitch(nextId)}
        onExitTrack={onExitTrack}
        onTouchPointerDown={handleTouchPointerDown}
        onTouchPointerUp={handleTouchPointerUp}
        onToggleTilt={() => {
          soundFx.playUiClick();
          setTiltEnabled((v) => !v);
        }}
      />

      {/* DEV HANDLING LAB DRAWER (F3 or `) */}
      {showPerfHud && (
        <HandlingLabDrawer
          params={handlingParams}
          assists={assists}
          history={handlingHistory}
          perf={perfHud}
          onChangeParams={setHandlingParams}
          onClose={() => setShowPerfHud(false)}
        />
      )}

      {/* DEDICATED 12-CIRCUIT BIOME TRACK BROWSER MODAL */}
      {showTrackBrowserModal && (
        <div
          data-testid="track-browser-modal"
          className="absolute inset-0 z-50 bg-black/72 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-4xl max-h-full overflow-y-auto rounded-[24px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 flex flex-col gap-4 text-[var(--studio-ink)]">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--studio-hairline)] pb-3">
              <div>
                <div className="text-xs text-[var(--studio-ink-2)]">
                  Studio Track · 12-Circuit Calendar
                </div>
                <h2 className="text-xl font-semibold tracking-[-0.03em]">
                  Select Circuit by Biome
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowTrackBrowserModal(false);
                  setPaused(false);
                }}
                className="min-h-[38px] px-4 rounded-[11px] bg-[var(--studio-ink)] text-[var(--studio-canvas)] text-xs font-medium"
              >
                Close & Drive
              </button>
            </div>

            <TrackCarousel
              selectedTrackId={trackId}
              onSelectTrack={(nextId) => {
                handleTrackSwitch(nextId);
                setShowTrackBrowserModal(false);
                setPaused(false);
              }}
              defaultLayout="grid"
            />
          </div>
        </div>
      )}

      {/* PAUSE MENU OVERLAY (Esc / P) WITH VISUAL TRACK CAROUSEL & SETTINGS */}
      {paused && !showTrackBrowserModal && (
        <div className="absolute inset-0 z-40 bg-black/72 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl max-h-full overflow-y-auto rounded-[24px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 flex flex-col gap-5 text-[var(--studio-ink)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--studio-hairline)] pb-4">
              <div>
                <div className="text-xs text-[var(--studio-ink-2)]">
                  Paused · {trackMeta.name}
                </div>
                <h2 className="text-xl font-semibold tracking-[-0.03em]">
                  Race Control & Settings
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPaused(false)}
                  className="min-h-[40px] px-4 rounded-[12px] bg-[var(--studio-ink)] text-[var(--studio-canvas)] text-sm font-medium inline-flex items-center gap-1.5"
                >
                  <Play className="w-4 h-4" strokeWidth={1.75} />
                  <span>Resume</span>
                </button>
                <button
                  type="button"
                  onClick={() => restartCallbackRef.current?.()}
                  className="min-h-[40px] px-3.5 rounded-[12px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-sm font-medium inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
                  <span>Restart</span>
                </button>
                {onOpenGarage && !isMultiplayer ? (
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.playUiClick();
                      onOpenGarage();
                    }}
                    className="min-h-[40px] px-3.5 rounded-[12px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-sm font-medium inline-flex items-center gap-1.5"
                  >
                    <Palette className="w-4 h-4" strokeWidth={1.75} />
                    <span>Garage</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onExitTrack}
                  className="min-h-[40px] px-3.5 rounded-[12px] bg-[var(--studio-secondary)] text-[#FF3B30] text-sm font-medium inline-flex items-center gap-1.5"
                >
                  <LogOut className="w-4 h-4" strokeWidth={1.75} />
                  <span>Leave</span>
                </button>
              </div>
            </div>

            {/* Visual Circuit Switcher Carousel */}
            {(!isMultiplayer || isHost) && (
              <TrackCarousel
                selectedTrackId={trackId}
                onSelectTrack={handleTrackSwitch}
                compact
              />
            )}

            {/* Mode, Quality Tier, Assists & Audio Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              {/* Left Column: Session & Graphics Quality */}
              <div className="flex flex-col gap-4 rounded-[16px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] p-4">
                {!isMultiplayer && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--studio-ink-2)]">
                      Session Mode
                    </span>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-[var(--studio-secondary)]">
                      {(
                        [
                          ['quick_race', 'Quick Race (AI)'],
                          ['time_trial', 'Time Trial'],
                        ] as const
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            soundFx.playUiClick();
                            setRaceMode(m);
                          }}
                          className={`py-1.5 px-2.5 rounded-[8px] text-xs font-medium transition-colors ${
                            raceMode === m
                              ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                              : 'text-[var(--studio-ink-2)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {!isMultiplayer && raceMode === 'quick_race' && (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium text-[var(--studio-ink-2)]">
                        AI Pace
                      </span>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-[var(--studio-secondary)]">
                        {(['easy', 'medium', 'hard'] as const).map((diff) => (
                          <button
                            key={diff}
                            type="button"
                            onClick={() => {
                              soundFx.playUiClick();
                              setBotDifficulty(diff);
                            }}
                            className={`py-1.5 rounded-[8px] text-xs font-medium capitalize ${
                              botDifficulty === diff
                                ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                                : 'text-[var(--studio-ink-2)]'
                            }`}
                          >
                            {diff}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium text-[var(--studio-ink-2)]">
                        AI Grid Opponents (0.92–1.02 Pace Spread)
                      </span>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-[var(--studio-secondary)]">
                        {([3, 5, 7] as const).map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => {
                              soundFx.playUiClick();
                              setAiOpponentCount(cnt);
                            }}
                            className={`py-1.5 rounded-[8px] text-xs font-medium ${
                              aiOpponentCount === cnt
                                ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                                : 'text-[var(--studio-ink-2)]'
                            }`}
                          >
                            {cnt} AI Cars
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-[var(--studio-ink-2)]">
                    Graphics Quality
                  </span>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-[10px] bg-[var(--studio-secondary)]">
                    {(['auto', 'low', 'medium', 'high'] as const).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleQualityChange(q)}
                        className={`py-1.5 rounded-[8px] text-xs font-medium capitalize ${
                          qualityPref === q
                            ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                            : 'text-[var(--studio-ink-2)]'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-[var(--studio-ink-2)]">
                    Dev Handling Lab (F3 / `)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPerfHud((v) => !v)}
                    className={`px-3 py-1 rounded-[8px] text-xs font-medium ${
                      showPerfHud
                        ? 'bg-[var(--studio-ink)] text-[var(--studio-canvas)]'
                        : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)]'
                    }`}
                  >
                    {showPerfHud ? 'Visible' : 'Hidden'}
                  </button>
                </div>
              </div>

              {/* Right Column: Driving Assists & Audio */}
              <div className="flex flex-col gap-3 rounded-[16px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] p-4">
                <div className="text-xs font-medium text-[var(--studio-ink-2)] flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Driving Assists</span>
                </div>

                {(
                  [
                    ['abs', 'ABS (Anti-Lock Brakes)'],
                    ['tractionControl', 'Traction Control'],
                    ['touchSteeringAssist', 'Touch Steering Assist'],
                    ['brakeAssist', 'Corner Brake Assist'],
                    ['racingLine', 'Dynamic Racing Line'],
                    ['autoThrottle', 'Auto Throttle (Mobile)'],
                  ] as const
                ).map(([key, label]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between text-xs"
                  >
                    <span>{label}</span>
                    <button
                      type="button"
                      onClick={() => {
                        soundFx.playUiToggle(!assists[key]);
                        setAssists((prev) => ({
                          ...prev,
                          [key]: !prev[key],
                        }));
                      }}
                      className={`px-3 py-1 rounded-[8px] text-xs font-medium ${
                        assists[key]
                          ? 'bg-[var(--studio-ink)] text-[var(--studio-canvas)]'
                          : 'bg-[var(--studio-secondary)] text-[var(--studio-ink-2)]'
                      }`}
                    >
                      {assists[key] ? 'On' : 'Off'}
                    </button>
                  </div>
                ))}

                <div className="flex items-center justify-between text-xs">
                  <span>Steering Smoothing</span>
                  <div className="flex items-center gap-1">
                    {(['off', 'low', 'high'] as SteeringSmoothingLevel[]).map(
                      (lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => {
                            soundFx.playUiClick();
                            setAssists((prev) => ({
                              ...prev,
                              steeringSmoothing: lvl,
                            }));
                          }}
                          className={`px-2 py-1 rounded-[7px] text-[11px] capitalize ${
                            assists.steeringSmoothing === lvl
                              ? 'bg-[var(--studio-ink)] text-[var(--studio-canvas)]'
                              : 'bg-[var(--studio-secondary)] text-[var(--studio-ink-2)]'
                          }`}
                        >
                          {lvl}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="border-t border-[var(--studio-hairline)] pt-2.5 flex flex-col gap-2 text-xs">
                  <div className="flex items-center gap-1.5 text-[var(--studio-ink-2)] font-medium">
                    <Sliders className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Audio Mixer (Master / Engine / SFX / UI)
                  </div>
                  {(
                    [
                      ['master', 'Master'],
                      ['engine', 'Engine'],
                      ['sfx', 'Surface & SFX'],
                      ['ui', 'UI & Timing'],
                    ] as const
                  ).map(([bus, label]) => (
                    <div
                      key={bus}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="text-[11px] text-[var(--studio-ink-2)]">
                        {label}
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(audioLevels[bus] * 100)}
                          onChange={(e) => {
                            soundFx.setBusLevel(
                              bus,
                              Number(e.target.value) / 100
                            );
                            setAudioLevels(soundFx.getLevels());
                          }}
                          className="w-24 accent-[var(--studio-ink)]"
                        />
                        <span className="w-8 text-right font-mono tabular-nums text-[10px] text-[var(--studio-ink-2)]">
                          {Math.round(audioLevels[bus] * 100)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[var(--studio-ink-2)] flex flex-wrap gap-x-4 gap-y-1">
              <span>WASD / Arrows: Drive</span>
              <span>Shift: DRS Boost</span>
              <span>Space: Drift / Skip Flyover</span>
              <span>C: Camera</span>
              <span>R: Instant Restart</span>
              <span>F3: Telemetry</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TrackGame;
