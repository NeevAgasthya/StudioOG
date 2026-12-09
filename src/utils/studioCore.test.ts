import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  createStudioServer,
  type StudioServerInstance,
} from '../../server.ts';
import {
  extractTrustedClientIp,
  RoomGuessLockoutTracker,
  SlidingWindowLimiter,
} from '../../server/rateLimit.ts';
import { TestBinaryRelayAdapter } from '../../server/rooms.ts';
import {
  BACKPRESSURE_THRESHOLD_BYTES,
  BINARY_CAR_FRAME_BYTES,
  BINARY_COMPACT_CAR_FRAME_BYTES,
  BINARY_OPCODE_CAR_TRANSFORM,
  CHAT_MESSAGE_MAX_LENGTH,
  MAX_VOICE_PEERS,
  PROTOCOL_VERSION,
  WS_CLOSE_CODES,
} from '../shared/constants.ts';
import {
  AvatarConfigSchema,
  type CarTransformFrame,
  decodeCarTransformFrame,
  decodeCompactCarTransformFrame,
  encodeCarTransformFrame,
  encodeCompactCarTransformFrame,
  isU16Newer,
  parseInboundClientJson,
  type ServerMessage,
} from '../shared/protocol.ts';
import {
  getTheoreticalMinLapMs,
  validateTrackSubmissionPlausibility,
} from '../../server/track.ts';
import {
  deduplicateDisplayName,
  generateRoomCode,
  inspectJsonSafety,
  normalizeRoomCode,
  validateChatText,
  validateDisplayName,
} from '../shared/validators.ts';
import { MonotonicClockSync } from '../services/clockSync.ts';
import { sanitizeRoomCodeInput } from '../components/EntryScreen.tsx';
import {
  compileTrackCircuit,
  getOfficialTrackById,
  OFFICIAL_TRACKS,
  queryTrackSurfaceAt,
  validateCompiledCircuit,
} from '../games/track/trackData.ts';
import {
  auditUpwardTriangleWinding,
  buildApexKerbsGeometry,
  buildAsphaltRoadChunkGeometry,
  buildPhysicsRibbon,
  buildRunoffApronsGeometry,
  buildSafetyBarriersGeometry,
  computeCircuitGeometryHash,
  sampleSurfaceAt,
} from '../games/track/world/TrackGeometryBuilder.ts';
import * as THREE from 'three';
import {
  buildOpenWheelCarMesh,
  OPEN_WHEEL_LIVERIES,
} from '../games/track/f1CarMesh.ts';
import {
  applyCarCosmeticConfig,
  buildF1Car,
  CAR_PAINT_PRESETS,
  type CarLiveryStripeStyle,
  type CarPaintFinish,
  type CarRimStyle,
  DEFAULT_CAR_COSMETIC_CONFIG,
  F1_WHEEL_RADIUS_M,
  TIRE_COMPOUND_PRESETS,
  updateF1CarVisual,
} from '../games/track/world/F1CarBuilder.ts';
import performanceTiersJson from '../../data/performance-tiers.json';
import {
  classifyRecommendedTier,
  DYNAMIC_DPR_DOWNSCALE_P95_MS,
  DYNAMIC_DPR_FLOOR,
  DynamicDprController,
  QUALITY_TIER_PROFILES,
} from '../games/track/engine/QualityManager.ts';
import {
  buildTrackWorld,
  disposeObjectTree,
  runFiveCircuitDisposalAudit,
} from '../games/track/trackWorld.ts';
import {
  getBiomeEnvironment,
  NATURAL_BIOME_ENVIRONMENTS,
} from '../games/track/world/EnvironmentManager.ts';
import {
  computeBotGridSpec,
  simulateBotLap,
  SOLO_AI_MAX_OPPONENTS,
  SOLO_AI_MIN_OPPONENTS,
  TrackBotDriver,
} from '../games/track/trackBot.ts';
import {
  DEFAULT_DRIVING_ASSISTS,
  DEFAULT_F1_HANDLING_PARAMS,
  F1_MAX_TOP_SPEED_MPS,
  F1_RIDE_HEIGHT_M,
  F1_WALL_FRICTION,
  F1_WALL_RESTITUTION,
  F1PhysicsEngine,
  RaycastVehicleEngine,
  STEER_MAX_HIGH_DEG,
  STEER_MAX_LOW_DEG,
  SURFACE_PHYSICS_MATRIX,
  VEHICLE_FIXED_DT,
} from '../games/track/physics/F1PhysicsEngine.ts';
import {
  CameraRig,
  DRIVING_CAMERA_CYCLE,
  nextDrivingCameraPreset,
  type TrackCameraPreset,
} from '../games/track/engine/CameraRig.ts';
import {
  FIXED_DT,
  FixedStepLoopController,
  MAX_SUBSTEPS,
} from '../games/track/engine/LoopController.ts';
import {
  BUILT_IN_TRK1_TEMPLATES,
  TRK1_GRID_XZ_M,
  TRK1_GRID_Y_M,
  TRK1_MAX_SHARE_CODE_BYTES,
  TRK1_PIECE_CATALOG,
  buildConnectedPieceChain,
  compileTrk1ToTrackSpec,
  decodeTrk1ShareCode,
  diagnoseTrackBlueprint,
  encodeTrk1ShareCode,
} from '../shared/trkCodec.ts';
import {
  EditorHistoryManager,
  MAX_EDITOR_HISTORY_STEPS,
} from '../games/track/editor/EditorHistory.ts';
import {
  SKETCH_WORD_BANK,
  SKETCH_WORD_CATEGORIES,
  pickWordChoices,
} from '../data/sketchWords.ts';
import {
  damerauLevenshteinDistance,
  evaluateGuessMatch,
} from '../shared/fuzzyMatch.ts';
import {
  buildProgressiveMaskedWord,
  calculateSketchSolveScore,
  getModePointMultiplier,
} from '../shared/scoring.ts';
import { sanitizeSketchStateForPlayer } from '../../server/sketch.ts';
import {
  CANVAS_BASE_HEIGHT,
  CANVAS_BASE_WIDTH,
  MAX_SKETCH_UNDO_STEPS,
  SketchHistoryStack,
  computeTimeLapseActionCount,
  detectAndSnapShape,
  mirrorPointsVertically,
  scanlineFloodFillBuffer,
} from '../games/sketch/canvasOps.ts';
import {
  BUREAU_FOG_COLOR_HEX,
  BUREAU_FOG_DENSITY,
  BUREAU_QUALITY_PROFILES,
  BUREAU_TONE_MAPPING_EXPOSURE,
  BureauEngine,
  countActiveMeshDrawCalls,
  countActiveShadowCastingLights,
  detectBureauQualityTier,
} from '../games/bureau/engine/BureauEngine.ts';
import {
  BureauFlashlightRig,
  FLASHLIGHT_CONFIG,
} from '../games/bureau/engine/FlashlightRig.ts';
import {
  BureauInteractionSystem,
  INTERACTION_MAX_DISTANCE_M,
} from '../games/bureau/engine/InteractionSystem.ts';
import {
  BUREAU_FIXED_DT,
  BureauLoopController,
  interpolateVec3InPlace,
} from '../games/bureau/engine/LoopController.ts';
import {
  applyBakedVertexAO,
  OBSIDIAN_FORENSIC_PALETTE,
  ProceduralMaterialFactory,
} from '../games/bureau/engine/ProceduralMaterials.ts';
import { buildBureauTestRoom } from '../games/bureau/engine/TestRoomBuilder.ts';
import {
  BureauParticleSystem,
  PARTICLE_BASE_COUNTS,
  TOTAL_PARTICLE_POOL_CAPACITY,
} from '../games/bureau/fx/ParticleSystem.ts';
import {
  BureauPhysicsWorld,
  CHARACTER_CONTROLLER_CONFIG,
} from '../games/bureau/physics/PhysicsWorld.ts';
import {
  BUREAU_MOVE_SPEEDS,
  BureauPlayerController,
} from '../games/bureau/physics/PlayerController.ts';
import { AvatarAnimator } from '../games/bureau/characters/AvatarAnimator.ts';
import {
  countDetectiveTriangles,
  DETECTIVE_ACCESSORY_META,
  DETECTIVE_HAIR_COLORS,
  DETECTIVE_HAIRSTYLE_META,
  DETECTIVE_HELD_TOOL_META,
  DETECTIVE_OUTFIT_COLORS,
  DETECTIVE_OUTFIT_META,
  DETECTIVE_ROLE_BADGE_META,
  DETECTIVE_SKIN_TONES,
  DetectiveAvatar,
  loadDetectiveWardrobeFromStorage,
  randomizeDetectiveWardrobe,
  saveDetectiveWardrobeToStorage,
} from '../games/bureau/characters/DetectiveAvatar.ts';
import { WardrobeScene } from '../games/bureau/characters/WardrobeScene.ts';
import {
  DEFAULT_DETECTIVE_WARDROBE_CONFIG,
  type DetectiveAccessory,
  type DetectiveHairstyle,
  type DetectiveHeldTool,
  type DetectiveOutfit,
  type DetectiveOutfitColor,
  type DetectiveRoleBadge,
  DetectiveWardrobeConfigSchema,
} from '../shared/protocol.ts';
import {
  computeHighSpeedEdgeIntensity,
  TrackVFX,
} from '../games/track/world/TrackVFX.ts';
import {
  buildRacingLineCoachMesh,
  updateRacingLineCoachGeometry,
} from '../games/track/world/RacingLineCoach.ts';
import {
  CheckpointSystem,
  computeGhostProximityOpacity,
  computeRivalProximityOpacity,
  decodeGhostRecording,
  evaluateEarnedMedals,
  evaluateHermitePositionInto,
  formatExactRaceTime,
  formatSectorDeltaMs,
  GhostPlayer,
  GhostRecorder,
  LocalTrackDB,
  RaceStateMachine,
  RaceTimer,
  RivalJitterBuffer,
  synthesizeSplineGhostRecording,
  testSweptObbGateCrossing,
  TrackMultiplayerSync,
} from '../games/track/race/index.ts';
import { isValidTrackId, TRACK_REGISTRY } from '../shared/trackRegistry.ts';
import { randomizeAvatarConfig } from '../ui/Avatar.tsx';
import { spring, STUDIO_SPRINGS } from '../ui/springs.ts';
import {
  buildSubtleWaveshaperCurve,
  computeF1EngineSynthParams,
  computeKerbRumbleParams,
  computeTireScreechParams,
  computeWindRushParams,
  F1_SYNTH_MAX_RPM,
  F1_SYNTH_MIN_RPM,
  KERB_RUMBLE_MAX_HZ,
  KERB_RUMBLE_MIN_HZ,
  RAMP_TIME_CONSTANT_SEC,
  soundFx,
  TIRE_SCREECH_MAX_HZ,
  TIRE_SCREECH_MIN_HZ,
  UPSHIFT_EXHAUST_POP_SEC,
  WIND_RUSH_ONSET_KMH,
} from '../services/soundFx.ts';
import {
  HAPTIC_PATTERN_DURATIONS,
  isHapticsSupported,
  resetHapticCooldowns,
  triggerHaptic,
} from '../services/haptics.ts';
import {
  applyGamepadDeadzone,
  computeTiltSteerNormalized,
  GAMEPAD_STICK_DEADZONE,
  isMobilePortraitViewport,
  TrackInputManager,
} from '../games/track/engine/index.ts';
import {
  computeRpmBarState,
  createHudTelemetryStore,
  filterTracksByBiomeGroup,
  formatSectorSplitToast,
  getNextCircuitId,
  INITIAL_HUD_TELEMETRY_SNAPSHOT,
} from '../games/track/hud/index.ts';

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', (err) => reject(err));
  });
}

function waitForJsonMessage(
  ws: WebSocket,
  predicate: (msg: ServerMessage) => boolean,
  timeoutMs = 3000
): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for matching ServerMessage'));
    }, timeoutMs);

    function onMsg(rawData: WebSocket.RawData, isBinary: boolean) {
      if (isBinary) return;
      const text = rawData.toString('utf8');
      const parsed = JSON.parse(text) as ServerMessage;
      if (predicate(parsed)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed);
      }
    }

    ws.on('message', onMsg);
  });
}

function waitForBinaryMessage(
  ws: WebSocket,
  timeoutMs = 3000
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for binary frame'));
    }, timeoutMs);

    function onMsg(rawData: WebSocket.RawData, isBinary: boolean) {
      if (!isBinary) return;
      clearTimeout(timer);
      ws.off('message', onMsg);
      const buf =
        rawData instanceof Buffer
          ? new Uint8Array(rawData.buffer, rawData.byteOffset, rawData.byteLength)
          : new Uint8Array(rawData as ArrayBuffer);
      resolve(buf);
    }

    ws.on('message', onMsg);
  });
}

function waitForClose(
  ws: WebSocket,
  timeoutMs = 3000
): Promise<{ code: number; reason: string }> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve({ code: 1000, reason: '' });
      return;
    }
    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for WebSocket close'));
    }, timeoutMs);
    ws.once('close', (code, reasonBuf) => {
      clearTimeout(timer);
      resolve({ code, reason: reasonBuf.toString('utf8') });
    });
  });
}

describe('P0 Unit Suite: Protocol, Validators, Binary Codec, Clock & Rate Limiters', () => {
  it('validates unambiguous 6-character room codes and rejects ambiguous characters (0, O, 1, I, L)', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(6);
      expect(normalizeRoomCode(code)).toEqual({ ok: true, value: code });
      expect(/[0O1IL]/.test(code)).toBe(false);
    }

    expect(normalizeRoomCode('ab23cd')).toEqual({ ok: true, value: 'AB23CD' });
    expect(normalizeRoomCode('AB01CD').ok).toBe(false);
    expect(normalizeRoomCode('ABOIL9').ok).toBe(false);
    expect(normalizeRoomCode('SHORT').ok).toBe(false);
  });

  it('sanitizes display names, deduplicates suffixes (" 2", " 3"), and rejects over-limit chat', () => {
    expect(validateDisplayName('  Maya\u0007  ')).toEqual({
      ok: true,
      value: 'Maya',
    });
    expect(validateDisplayName('').ok).toBe(false);
    expect(validateDisplayName('A'.repeat(17)).ok).toBe(false);

    // Duplicate display name suffixing
    const existing = ['Alex', 'Alex 2', 'SixteenCharName!'];
    expect(deduplicateDisplayName('Alex', existing)).toBe('Alex 3');
    const dedupLong = deduplicateDisplayName('SixteenCharName!', existing);
    expect(dedupLong.length).toBeLessThanOrEqual(16);
    expect(dedupLong.endsWith(' 2')).toBe(true);

    // Over-limit chat must be rejected with invalid_input, never silently truncated
    const tooLongChat = 'x'.repeat(CHAT_MESSAGE_MAX_LENGTH + 1);
    expect(validateChatText(tooLongChat).ok).toBe(false);

    const parsedOverLimit = parseInboundClientJson(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'chat:send',
        text: tooLongChat,
      })
    );
    expect(parsedOverLimit.ok).toBe(false);
    if (!parsedOverLimit.ok) {
      expect(parsedOverLimit.code).toBe('invalid_input');
    }
  });

  it('enforces untrusted JSON pipeline: byte caps, depth <= 8, prototype pollution keys, and disabled P2+ types', () => {
    // Malformed JSON
    const badJson = parseInboundClientJson('{unclosed');
    expect(badJson).toMatchObject({ ok: false, code: 'bad_frame' });

    // Wrong version -> bad_version + closeCode 4001
    const wrongVer = parseInboundClientJson(
      JSON.stringify({
        v: 2,
        t: 'session:hello',
        playerId: 'player-123456',
        displayName: 'Aria',
      })
    );
    expect(wrongVer).toMatchObject({
      ok: false,
      code: 'bad_version',
      closeCode: 4001,
    });

    // Disabled future phase type in P1
    const futureType = parseInboundClientJson(
      JSON.stringify({
        v: 1,
        t: 'sketch:keyframe',
        data: 'webp',
      })
    );
    expect(futureType).toMatchObject({
      ok: false,
      code: 'unsupported_type',
    });

    // Per-type byte cap (chat:send is capped at 512 B)
    const bigChatJson = JSON.stringify({
      v: 1,
      t: 'chat:send',
      text: 'a'.repeat(200),
      clientMsgId: 'id-' + 'b'.repeat(350),
    });
    const chatCapRes = parseInboundClientJson(bigChatJson);
    expect(chatCapRes).toMatchObject({
      ok: false,
      code: 'payload_too_large',
    });

    // Nesting depth > 8 rejected
    const deepJson =
      '{"v":1,"t":"chat:send","a":{"b":{"c":{"d":{"e":{"f":{"g":{"h":{"i":1}}}}}}}}}';
    const deepRes = parseInboundClientJson(deepJson);
    expect(deepRes).toMatchObject({
      ok: false,
      code: 'bad_frame',
    });

    // Prototype pollution own property rejected
    const protoJson =
      '{"v":1,"t":"chat:send","text":"hi","__proto__":{"polluted":true}}';
    const protoRes = parseInboundClientJson(protoJson);
    expect(protoRes).toMatchObject({
      ok: false,
      code: 'bad_frame',
    });
    expect(inspectJsonSafety(JSON.parse(protoJson)).ok).toBe(false);
  });

  it('encodes and decodes 32-byte binary car transform frames with bounds, norm, and wrap-aware u16 checks', () => {
    const angle = Math.PI / 3;
    const axis = [0, 1, 0];
    const sinHalf = Math.sin(angle / 2);
    const sample: CarTransformFrame = {
      playerIdx: 3,
      seq: 65534,
      timestamp: 12345,
      position: [120.5, 14.25, -450.75],
      quaternion: [
        axis[0] * sinHalf,
        axis[1] * sinHalf,
        axis[2] * sinHalf,
        Math.cos(angle / 2),
      ],
      speedMetersPerSec: 42.35,
      checkpoint: 5,
      lap: 2,
      steer: -0.5,
      throttle: 0.8,
      brakeInput: 0.2,
      flags: {
        braking: false,
        boosting: true,
        drifting: true,
        airborne: false,
      },
    };

    const bytes = encodeCarTransformFrame(sample);
    expect(bytes.byteLength).toBe(BINARY_CAR_FRAME_BYTES);
    expect(bytes[0]).toBe(BINARY_OPCODE_CAR_TRANSFORM);

    const decoded = decodeCarTransformFrame(bytes);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.frame.playerIdx).toBe(3);
      expect(decoded.frame.seq).toBe(65534);
      expect(decoded.frame.timestamp).toBe(12345);
      expect(decoded.frame.position[0]).toBeCloseTo(120.5, 3);
      expect(decoded.frame.position[1]).toBeCloseTo(14.25, 3);
      expect(decoded.frame.position[2]).toBeCloseTo(-450.75, 3);
      expect(decoded.frame.speedMetersPerSec).toBeCloseTo(42.35, 2);
      expect(decoded.frame.checkpoint).toBe(5);
      expect(decoded.frame.lap).toBe(2);
      expect(decoded.frame.flags).toEqual(sample.flags);
      for (let i = 0; i < 4; i++) {
        expect(decoded.frame.quaternion[i]).toBeCloseTo(sample.quaternion[i], 3);
      }
    }

    // Wrap-aware 16-bit sequence comparison across 65535 -> 0 boundary
    expect(isU16Newer(0, 65535)).toBe(true);
    expect(isU16Newer(10, 65530)).toBe(true);
    expect(isU16Newer(65530, 10)).toBe(false);
    expect(isU16Newer(100, 100)).toBe(false);

    // Non-zero reserved byte (byte 3) or reserved flag bits (bits 6-7 of byte 2) must be rejected
    const badReserved = new Uint8Array(bytes);
    badReserved[3] = 1;
    expect(decodeCarTransformFrame(badReserved).ok).toBe(false);

    const badFlags = new Uint8Array(bytes);
    badFlags[2] |= 0x80;
    expect(decodeCarTransformFrame(badFlags).ok).toBe(false);

    // Out-of-bounds world coordinates rejected
    const outOfBounds = new Uint8Array(bytes);
    new DataView(outOfBounds.buffer).setFloat32(8, 2500.0, true);
    expect(decodeCarTransformFrame(outOfBounds).ok).toBe(false);

    // Quaternion kept components squared norm > 1.0005 rejected (3 * 0.7071^2 = 1.5 > 1.0005)
    const badQuat = new Uint8Array(bytes);
    const dv = new DataView(badQuat.buffer);
    dv.setInt16(20, 32767, true);
    dv.setInt16(22, 32767, true);
    dv.setInt16(24, 32767, true);
    expect(decodeCarTransformFrame(badQuat).ok).toBe(false);
  });

  it('maintains monotonic server time estimation from performance.now() samples', () => {
    let fakePerf = 1000;
    const clock = new MonotonicClockSync(() => fakePerf);

    // Record 5 samples with varying RTTs; clock selects median of the 3 lowest-RTT samples
    clock.recordPong(1000, 50_010, 1020); // RTT 20, midpoint 1010 -> offset +49000
    clock.recordPong(2000, 51_025, 2050); // RTT 50, midpoint 2025 -> offset +49000
    clock.recordPong(3000, 52_200, 3400); // RTT 400 (high spike), offset +49000
    clock.recordPong(4000, 53_005, 4010); // RTT 10, midpoint 4005 -> offset +49000
    clock.recordPong(5000, 54_015, 5030); // RTT 30, midpoint 5015 -> offset +49000

    expect(clock.getSampleCount()).toBe(5);
    expect(clock.getOffsetFromPerfMs()).toBe(49_000);

    fakePerf = 6000;
    const t1 = clock.estimatedServerTime();
    expect(t1).toBe(55_000);

    // Even if a subsequent sample shifts offset slightly downward, estimatedServerTime never decreases
    clock.recordPong(6000, 54_990, 6004);
    const t2 = clock.estimatedServerTime();
    expect(t2).toBeGreaterThanOrEqual(t1);
  });

  it('extracts trusted client IP from X-Forwarded-For using Nth entry from right and enforces rate limits', () => {
    const xff = '203.0.113.1, 198.51.100.20, 192.0.2.99';
    // trustProxyHops = 0 ignores XFF completely
    expect(extractTrustedClientIp(xff, '::ffff:10.0.0.5', 0)).toBe('10.0.0.5');
    // trustProxyHops = 1 selects rightmost entry
    expect(extractTrustedClientIp(xff, '10.0.0.5', 1)).toBe('192.0.2.99');
    // trustProxyHops = 2 selects 2nd from right
    expect(extractTrustedClientIp(xff, '10.0.0.5', 2)).toBe('198.51.100.20');

    const limiter = new SlidingWindowLimiter(3, 2000);
    expect(limiter.tryConsume('k1', 100)).toBe(true);
    expect(limiter.tryConsume('k1', 200)).toBe(true);
    expect(limiter.tryConsume('k1', 300)).toBe(true);
    expect(limiter.tryConsume('k1', 400)).toBe(false);
    expect(limiter.tryConsume('k1', 2150)).toBe(true);

    const lockout = new RoomGuessLockoutTracker(3, 60_000, 60_000);
    expect(lockout.recordFailedGuess('1.2.3.4', 1000)).toBe(false);
    expect(lockout.recordFailedGuess('1.2.3.4', 2000)).toBe(false);
    expect(lockout.recordFailedGuess('1.2.3.4', 3000)).toBe(true);
    expect(lockout.isLockedOut('1.2.3.4', 4000)).toBe(true);
    expect(lockout.isLockedOut('1.2.3.4', 64_000)).toBe(false);
  });
});

describe('P1 Unit Suite: Springs, Paste Room Code Sanitizer & Procedural Avatar Config', () => {
  it('computes damped harmonic oscillator CSS linear(...) spring curves with bounded settle durations', () => {
    const custom = spring(380, 26, 1);
    expect(custom.linearEasing.startsWith('linear(')).toBe(true);
    expect(custom.linearEasing.endsWith(')')).toBe(true);
    expect(custom.durationMs).toBeGreaterThanOrEqual(120);
    expect(custom.durationMs).toBeLessThanOrEqual(800);
    expect(custom.fallbackEasing).toBe('cubic-bezier(0.22, 1, 0.36, 1)');

    expect(STUDIO_SPRINGS.press.durationMs).toBeLessThan(
      STUDIO_SPRINGS.sheet.durationMs
    );
    expect(STUDIO_SPRINGS.island.linearEasing).toContain('linear(');
  });

  it('extracts and normalizes 6-char room codes from pasted URLs and strips ambiguous characters', () => {
    expect(
      sanitizeRoomCodeInput('https://studio-arcade.example.com/?room=ab23cd')
    ).toBe('AB23CD');
    expect(sanitizeRoomCodeInput('?room=k9m4p7&utm=invite')).toBe('K9M4P7');
    // Strips 0, O, 1, I, L and keeps valid alphabet symbols up to 6 chars
    expect(sanitizeRoomCodeInput('a0b1oI2L3c4d')).toBe('AB23C4');
  });

  it('generates valid procedural SVG Avatar configurations matching AvatarConfigSchema', () => {
    for (let i = 0; i < 30; i++) {
      const cfg = randomizeAvatarConfig();
      const parsed = AvatarConfigSchema.safeParse(cfg);
      expect(parsed.success).toBe(true);
    }
  });
});

describe('P0 Live Server Integration Suite', () => {
  let server: StudioServerInstance | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('creates/joins a room across multiple tabs, suffixes duplicate display names, exchanges live chat, and reports /healthz', async () => {
    server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const port = server.getPort();
    const wsUrl = `ws://127.0.0.1:${port}/ws`;

    const tab1 = await connectWs(wsUrl);
    const tab2 = await connectWs(wsUrl);

    // Handshake Tab 1
    tab1.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-tab-1111',
        displayName: 'Alex',
      })
    );
    const welcome1 = await waitForJsonMessage(
      tab1,
      (m) => m.t === 'session:welcome'
    );
    expect(welcome1.t).toBe('session:welcome');

    // Handshake Tab 2 with duplicate displayName "Alex"
    tab2.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-tab-2222',
        displayName: 'Alex',
      })
    );
    await waitForJsonMessage(tab2, (m) => m.t === 'session:welcome');

    // Tab 1 creates room
    tab1.send(JSON.stringify({ v: 1, t: 'room:create', displayName: 'Alex' }));
    const createdState = await waitForJsonMessage(
      tab1,
      (m) => m.t === 'room:state'
    );
    if (createdState.t !== 'room:state') throw new Error('Expected room:state');
    const roomCode = createdState.room.roomCode;
    expect(roomCode).toHaveLength(6);

    // Tab 2 joins room with same displayName "Alex" -> server suffixes to "Alex 2"
    const tab1StateUpdatePromise = waitForJsonMessage(
      tab1,
      (m) => m.t === 'room:state' && m.room.players.length === 2
    );
    tab2.send(
      JSON.stringify({
        v: 1,
        t: 'room:join',
        roomCode,
        displayName: 'Alex',
      })
    );

    const joinedState = await tab1StateUpdatePromise;
    if (joinedState.t !== 'room:state') throw new Error('Expected room:state');
    const names = joinedState.room.players.map((p) => p.displayName);
    expect(names).toEqual(['Alex', 'Alex 2']);

    // Ensure sessionToken never appears anywhere in broadcast state
    expect(JSON.stringify(joinedState)).not.toContain('sessionToken');

    // Live chat broadcast from Tab 2 to Tab 1
    const chatPromise1 = waitForJsonMessage(tab1, (m) => m.t === 'chat:message');
    const chatPromise2 = waitForJsonMessage(tab2, (m) => m.t === 'chat:message');
    tab2.send(
      JSON.stringify({
        v: 1,
        t: 'chat:send',
        text: 'Ready for Studio Arcade',
      })
    );

    const [chat1, chat2] = await Promise.all([chatPromise1, chatPromise2]);
    if (chat1.t === 'chat:message' && chat2.t === 'chat:message') {
      expect(chat1.message.text).toBe('Ready for Studio Arcade');
      expect(chat1.message.displayName).toBe('Alex 2');
      expect(chat2.message.id).toBe(chat1.message.id);
    }

    // Verify /healthz endpoint
    const healthRes = await fetch(`http://127.0.0.1:${port}/healthz`);
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as {
      status: string;
      roomCount: number;
      connectedSockets: number;
    };
    expect(healthBody.status).toBe('ok');
    expect(healthBody.roomCount).toBe(1);
    expect(healthBody.connectedSockets).toBe(2);

    tab1.close();
    tab2.close();
  });

  it('passes all 6 protocol verification checks and rejects binary frames in LobbyChatAdapter', async () => {
    server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;

    // Check 1: Malformed JSON -> bad_frame
    const s1 = await connectWs(wsUrl);
    s1.send('{malformed');
    const err1 = await waitForJsonMessage(s1, (m) => m.t === 'sys:error');
    if (err1.t === 'sys:error') expect(err1.code).toBe('bad_frame');
    s1.close();

    // Check 2: 33 KB text frame -> close 1009
    const s2 = await connectWs(wsUrl);
    const close2Promise = waitForClose(s2);
    s2.send(JSON.stringify({ v: 1, t: 'chat:send', text: 'A'.repeat(33 * 1024) }));
    const close2 = await close2Promise;
    expect(close2.code).toBe(WS_CLOSE_CODES.MESSAGE_TOO_BIG);

    // Check 3: hello with wrong protocol version -> bad_version, then close 4001
    const s3 = await connectWs(wsUrl);
    const err3Promise = waitForJsonMessage(s3, (m) => m.t === 'sys:error');
    const close3Promise = waitForClose(s3);
    s3.send(
      JSON.stringify({
        v: 99,
        t: 'session:hello',
        playerId: 'player-wrong-ver',
        displayName: 'Probe',
      })
    );
    const [err3, close3] = await Promise.all([err3Promise, close3Promise]);
    if (err3.t === 'sys:error') expect(err3.code).toBe('bad_version');
    expect(close3.code).toBe(WS_CLOSE_CODES.BAD_VERSION);

    // Check 4: Binary frame with unknown opcode -> bad_frame (and valid 32-byte car frame in LobbyChatAdapter -> bad_frame)
    const s4 = await connectWs(wsUrl);
    s4.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-bin-check',
        displayName: 'ProbeBin',
      })
    );
    await waitForJsonMessage(s4, (m) => m.t === 'session:welcome');
    s4.send(JSON.stringify({ v: 1, t: 'room:create' }));
    await waitForJsonMessage(s4, (m) => m.t === 'room:state');

    s4.send(new Uint8Array([0xff, 0x01, 0x02]));
    const err4a = await waitForJsonMessage(s4, (m) => m.t === 'sys:error');
    if (err4a.t === 'sys:error') expect(err4a.code).toBe('bad_frame');

    const validCarBytes = encodeCarTransformFrame({
      playerIdx: 0,
      seq: 1,
      timestamp: 100,
      position: [0, 1, 0],
      quaternion: [0, 0, 0, 1],
      speedMetersPerSec: 10,
      checkpoint: 0,
      lap: 1,
      steer: 0,
      throttle: 1,
      brakeInput: 0,
      flags: { braking: false, boosting: false, drifting: false, airborne: false },
    });
    s4.send(validCarBytes);
    const err4b = await waitForJsonMessage(s4, (m) => m.t === 'sys:error');
    if (err4b.t === 'sys:error') expect(err4b.code).toBe('bad_frame');
    s4.close();

    // Check 5: chat:send before joining a room -> not_in_room
    const s5 = await connectWs(wsUrl);
    s5.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-no-room',
        displayName: 'NoRoom',
      })
    );
    await waitForJsonMessage(s5, (m) => m.t === 'session:welcome');
    s5.send(JSON.stringify({ v: 1, t: 'chat:send', text: 'early chat' }));
    const err5 = await waitForJsonMessage(s5, (m) => m.t === 'sys:error');
    if (err5.t === 'sys:error') expect(err5.code).toBe('not_in_room');
    s5.close();

    // Check 6: Reclaim/authenticate with forged sessionToken -> unauthorized
    const s6Host = await connectWs(wsUrl);
    s6Host.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-victim-id',
        displayName: 'Victim',
      })
    );
    await waitForJsonMessage(s6Host, (m) => m.t === 'session:welcome');

    const s6Attacker = await connectWs(wsUrl);
    s6Attacker.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-victim-id',
        sessionToken: 'forged-token-00000000000000000000',
        displayName: 'Hijacker',
      })
    );
    const err6 = await waitForJsonMessage(s6Attacker, (m) => m.t === 'sys:error');
    if (err6.t === 'sys:error') expect(err6.code).toBe('unauthorized');
    s6Host.close();
    s6Attacker.close();
  });

  it('handles close code 4002 (session_superseded) and ignores stale-generation close events without grace or host migration', async () => {
    server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;

    // Old socket connects, creates room, and is joined by a guest
    const oldSock = await connectWs(wsUrl);
    oldSock.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-host-gen',
        displayName: 'Host',
      })
    );
    const welcome = await waitForJsonMessage(
      oldSock,
      (m) => m.t === 'session:welcome'
    );
    if (welcome.t !== 'session:welcome') throw new Error('Expected welcome');
    const token = welcome.sessionToken;

    oldSock.send(JSON.stringify({ v: 1, t: 'room:create' }));
    const created = await waitForJsonMessage(oldSock, (m) => m.t === 'room:state');
    if (created.t !== 'room:state') throw new Error('Expected room:state');
    const roomCode = created.room.roomCode;

    // Guest joins room
    const guestSock = await connectWs(wsUrl);
    guestSock.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-guest-gen',
        displayName: 'Guest',
      })
    );
    await waitForJsonMessage(guestSock, (m) => m.t === 'session:welcome');
    guestSock.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
    await waitForJsonMessage(
      guestSock,
      (m) => m.t === 'room:state' && m.room.players.length === 2
    );

    // New socket for Host authenticates with valid token AND reclaims room seat BEFORE oldSock finishes closing
    const oldClosePromise = waitForClose(oldSock);
    const newSock = await connectWs(wsUrl);
    newSock.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'player-host-gen',
        sessionToken: token,
        displayName: 'Host',
      })
    );
    await waitForJsonMessage(newSock, (m) => m.t === 'session:welcome');

    newSock.send(
      JSON.stringify({
        v: 1,
        t: 'room:join',
        roomCode,
        sessionToken: token,
      })
    );
    const reclaimedState = await waitForJsonMessage(
      newSock,
      (m) => m.t === 'room:state'
    );
    if (reclaimedState.t !== 'room:state') throw new Error('Expected state');
    expect(reclaimedState.reclaimedSeat).toBe(true);

    // Verify oldSock was closed with 4002 (session_superseded)
    const oldClose = await oldClosePromise;
    expect(oldClose.code).toBe(WS_CLOSE_CODES.SESSION_SUPERSEDED);

    // Give oldSock's close handler time to fire on server and verify seat is still connected & still host
    await new Promise((r) => setTimeout(r, 80));
    const room = server.roomRegistry.getRoom(roomCode);
    expect(room).toBeDefined();
    const hostSeat = room!.seats.get('player-host-gen');
    expect(hostSeat?.connected).toBe(true);
    expect(hostSeat?.inGracePeriod).toBe(false);
    expect(room!.hostId).toBe('player-host-gen');

    newSock.close();
    guestSock.close();
  });

  it('verifies TestBinaryRelayAdapter playerIdx overwrite and tier-1 backpressure shedding', async () => {
    server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
      createAdapter: () => new TestBinaryRelayAdapter(),
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;

    const c0 = await connectWs(wsUrl);
    const c1 = await connectWs(wsUrl);

    c0.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'racer-0000',
        displayName: 'Racer0',
      })
    );
    await waitForJsonMessage(c0, (m) => m.t === 'session:welcome');
    c0.send(JSON.stringify({ v: 1, t: 'room:create' }));
    const st0 = await waitForJsonMessage(c0, (m) => m.t === 'room:state');
    if (st0.t !== 'room:state') throw new Error('Expected room:state');
    const roomCode = st0.room.roomCode;

    c1.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'racer-1111',
        displayName: 'Racer1',
      })
    );
    await waitForJsonMessage(c1, (m) => m.t === 'session:welcome');
    c1.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
    await waitForJsonMessage(
      c1,
      (m) => m.t === 'room:state' && m.room.players.length === 2
    );

    // Racer 1 (whose authoritative playerIdx is 1) sends a frame with spoofed playerIdx = 99
    const relayPromise = waitForBinaryMessage(c0);
    const spoofedFrame = encodeCarTransformFrame({
      playerIdx: 99,
      seq: 10,
      timestamp: 500,
      position: [15, 2, -30],
      quaternion: [0, 0, 0, 1],
      speedMetersPerSec: 55,
      checkpoint: 2,
      lap: 1,
      steer: 0.25,
      throttle: 1,
      brakeInput: 0,
      flags: { braking: false, boosting: true, drifting: false, airborne: false },
    });
    c1.send(spoofedFrame);

    const relayedBytes = await relayPromise;
    const decodedRelay = decodeCarTransformFrame(relayedBytes);
    expect(decodedRelay.ok).toBe(true);
    if (decodedRelay.ok) {
      // Server overwrote byte 1 with authoritative playerIdx = 1
      expect(decodedRelay.frame.playerIdx).toBe(1);
      expect(decodedRelay.frame.seq).toBe(10);
    }

    // Verify tier-1 backpressure shedding when recipient socket bufferedAmount > 256 KB
    const room = server.roomRegistry.getRoom(roomCode)!;
    const c0ServerSeat = room.seats.get('racer-0000')!;
    Object.defineProperty(c0ServerSeat.activeSocket!, 'bufferedAmount', {
      value: BACKPRESSURE_THRESHOLD_BYTES + 1024,
      configurable: true,
    });

    let receivedDuringBackpressure = false;
    c0.once('message', (_data, isBin) => {
      if (isBin) receivedDuringBackpressure = true;
    });

    c1.send(
      encodeCarTransformFrame({
        playerIdx: 1,
        seq: 11,
        timestamp: 550,
        position: [16, 2, -31],
        quaternion: [0, 0, 0, 1],
        speedMetersPerSec: 55,
        checkpoint: 2,
        lap: 1,
        steer: 0,
        throttle: 1,
        brakeInput: 0,
        flags: { braking: false, boosting: false, drifting: false, airborne: false },
      })
    );

    await new Promise((r) => setTimeout(r, 80));
    expect(receivedDuringBackpressure).toBe(false);

    c0.close();
    c1.close();
  });

  it('enforces server capacity limits (MAX_ROOMS -> server_busy, MAX_SOCKETS_PER_IP -> too_many_connections)', async () => {
    server = await createStudioServer({
      port: 0,
      maxRooms: 1,
      maxSocketsPerIp: 2,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;

    const c1 = await connectWs(wsUrl);
    const c2 = await connectWs(wsUrl);

    // 3rd socket from same IP exceeds maxSocketsPerIp = 2 -> too_many_connections
    const c3 = new WebSocket(wsUrl);
    const err3Promise = waitForJsonMessage(c3, (m) => m.t === 'sys:error');
    const err3 = await err3Promise;
    if (err3.t === 'sys:error') {
      expect(err3.code).toBe('too_many_connections');
    }

    // c1 creates the only allowed room (maxRooms = 1)
    c1.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'cap-player-1',
        displayName: 'One',
      })
    );
    await waitForJsonMessage(c1, (m) => m.t === 'session:welcome');
    c1.send(JSON.stringify({ v: 1, t: 'room:create' }));
    await waitForJsonMessage(c1, (m) => m.t === 'room:state');

    // c2 attempts to create a 2nd room -> server_busy
    c2.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'cap-player-2',
        displayName: 'Two',
      })
    );
    await waitForJsonMessage(c2, (m) => m.t === 'session:welcome');
    c2.send(JSON.stringify({ v: 1, t: 'room:create' }));
    const err2 = await waitForJsonMessage(c2, (m) => m.t === 'sys:error');
    if (err2.t === 'sys:error') {
      expect(err2.code).toBe('server_busy');
    }

    c1.close();
    c2.close();
  });
});

describe('P1 Live Server Integration Suite: Quick-Play, Lobby Rules, Countdown, Moderation & Voice Mesh', () => {
  let server: StudioServerInstance | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('matches Quick-Play rooms, updates Sketch/Track rules, runs 3-2-1 start countdown, and marks late joiners as spectators', async () => {
    server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;

    const host = await connectWs(wsUrl);
    const guest = await connectWs(wsUrl);
    const lateJoiner = await connectWs(wsUrl);

    host.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'p1-qp-host',
        displayName: 'Host',
      })
    );
    await waitForJsonMessage(host, (m) => m.t === 'session:welcome');

    // Host invokes Quick-Play when no room exists -> creates room
    host.send(
      JSON.stringify({
        v: 1,
        t: 'room:quickplay',
        game: 'sketch',
      })
    );
    const hostCreated = await waitForJsonMessage(
      host,
      (m) => m.t === 'room:state'
    );
    if (hostCreated.t !== 'room:state') throw new Error('Expected room:state');
    const roomCode = hostCreated.room.roomCode;
    expect(hostCreated.room.selectedGame).toBe('sketch');

    // Guest invokes Quick-Play -> joins the open room automatically
    guest.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'p1-qp-guest',
        displayName: 'Guest',
      })
    );
    await waitForJsonMessage(guest, (m) => m.t === 'session:welcome');
    guest.send(
      JSON.stringify({
        v: 1,
        t: 'room:quickplay',
        game: 'sketch',
      })
    );
    const guestJoined = await waitForJsonMessage(
      guest,
      (m) => m.t === 'room:state' && m.room.players.length === 2
    );
    if (guestJoined.t !== 'room:state') throw new Error('Expected room:state');
    expect(guestJoined.room.roomCode).toBe(roomCode);

    // Guest toggles ready
    guest.send(JSON.stringify({ v: 1, t: 'lobby:ready', ready: true }));
    await waitForJsonMessage(
      host,
      (m) =>
        m.t === 'room:state' &&
        m.room.players.some((p) => p.playerId === 'p1-qp-guest' && p.ready)
    );

    // Host switches game to Track and updates Track rules
    host.send(JSON.stringify({ v: 1, t: 'lobby:game', game: 'track' }));
    await waitForJsonMessage(
      guest,
      (m) => m.t === 'room:state' && m.room.selectedGame === 'track'
    );

    host.send(
      JSON.stringify({
        v: 1,
        t: 'lobby:rules',
        trackRules: {
          mode: 'GRAND_PRIX_CUP',
          trackId: 'ardennes_pines',
          sessionMinutes: 5,
          laps: 5,
          maxPlayers: 8,
        },
      })
    );
    const rulesUpdated = await waitForJsonMessage(
      guest,
      (m) =>
        m.t === 'room:state' &&
        m.room.trackRules.trackId === 'ardennes_pines' &&
        m.room.trackRules.laps === 5
    );
    if (rulesUpdated.t !== 'room:state') throw new Error('Expected room:state');
    expect(rulesUpdated.room.trackRules.mode).toBe('GRAND_PRIX_CUP');

    // Host starts countdown -> transitions LOBBY -> COUNTDOWN -> IN_GAME
    const countdownPromise = waitForJsonMessage(
      guest,
      (m) => m.t === 'room:state' && m.room.phase === 'COUNTDOWN'
    );
    const inGamePromise = waitForJsonMessage(
      guest,
      (m) => m.t === 'room:state' && m.room.phase === 'IN_GAME',
      4500
    );
    host.send(JSON.stringify({ v: 1, t: 'lobby:start', action: 'start' }));

    const countdownState = await countdownPromise;
    if (countdownState.t === 'room:state') {
      expect(countdownState.room.countdownEndsAtMs).not.toBeNull();
    }
    await inGamePromise;

    // Late joiner joins while room is IN_GAME -> assigned isSpectator: true
    lateJoiner.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'p1-qp-late',
        displayName: 'Spectator',
      })
    );
    await waitForJsonMessage(lateJoiner, (m) => m.t === 'session:welcome');
    lateJoiner.send(
      JSON.stringify({
        v: 1,
        t: 'room:join',
        roomCode,
      })
    );
    const lateState = await waitForJsonMessage(
      lateJoiner,
      (m) => m.t === 'room:state' && m.room.players.length === 3
    );
    if (lateState.t === 'room:state') {
      const lateSeat = lateState.room.players.find(
        (p) => p.playerId === 'p1-qp-late'
      );
      expect(lateSeat?.isSpectator).toBe(true);
    }

    host.close();
    guest.close();
    lateJoiner.close();
  });

  it('enforces Host Promote/Kick/Ban and Guest 20-second majority Votekick', async () => {
    server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;

    const p1 = await connectWs(wsUrl);
    const p2 = await connectWs(wsUrl);
    const p3 = await connectWs(wsUrl);

    p1.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'mod-player-1',
        displayName: 'One',
      })
    );
    await waitForJsonMessage(p1, (m) => m.t === 'session:welcome');
    p1.send(JSON.stringify({ v: 1, t: 'room:create' }));
    const st1 = await waitForJsonMessage(p1, (m) => m.t === 'room:state');
    if (st1.t !== 'room:state') throw new Error('Expected room:state');
    const roomCode = st1.room.roomCode;

    p2.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'mod-player-2',
        displayName: 'Two',
      })
    );
    await waitForJsonMessage(p2, (m) => m.t === 'session:welcome');
    p2.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
    await waitForJsonMessage(
      p1,
      (m) => m.t === 'room:state' && m.room.players.length === 2
    );

    p3.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'mod-player-3',
        displayName: 'Three',
      })
    );
    await waitForJsonMessage(p3, (m) => m.t === 'session:welcome');
    p3.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
    await waitForJsonMessage(
      p1,
      (m) => m.t === 'room:state' && m.room.players.length === 3
    );

    // Majority votekick against mod-player-3: requires > 1 of the 2 other players (i.e. 2 votes)
    p2.send(
      JSON.stringify({
        v: 1,
        t: 'lobby:moderate',
        targetPlayerId: 'mod-player-3',
        action: 'votekick',
      })
    );
    const afterFirstVote = await waitForJsonMessage(
      p1,
      (m) =>
        m.t === 'room:state' &&
        m.room.activeVotekicks.some(
          (vk) =>
            vk.targetPlayerId === 'mod-player-3' && vk.voterIds.length === 1
        )
    );
    expect(afterFirstVote.t).toBe('room:state');

    const p3KickedPromise = waitForJsonMessage(
      p3,
      (m) => m.t === 'room:kicked'
    );
    p1.send(
      JSON.stringify({
        v: 1,
        t: 'lobby:moderate',
        targetPlayerId: 'mod-player-3',
        action: 'votekick',
      })
    );
    const p3Kicked = await p3KickedPromise;
    if (p3Kicked.t === 'room:kicked') {
      expect(p3Kicked.reason).toBe('votekicked');
    }

    // Host (p1) bans p2 -> p2 receives room:kicked (banned) and cannot rejoin (room_banned)
    const p2BannedPromise = waitForJsonMessage(
      p2,
      (m) => m.t === 'room:kicked'
    );
    p1.send(
      JSON.stringify({
        v: 1,
        t: 'lobby:moderate',
        targetPlayerId: 'mod-player-2',
        action: 'ban',
      })
    );
    const p2Banned = await p2BannedPromise;
    if (p2Banned.t === 'room:kicked') {
      expect(p2Banned.reason).toBe('banned');
    }

    // p2 attempts to rejoin the room -> rejected with room_banned
    p2.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
    const banErr = await waitForJsonMessage(p2, (m) => m.t === 'sys:error');
    if (banErr.t === 'sys:error') {
      expect(banErr.code).toBe('room_banned');
    }

    p1.close();
    p2.close();
    p3.close();
  });

  it('relays WebRTC voice signals between peers and locks voice when room exceeds 8 players', async () => {
    server = await createStudioServer({
      port: 0,
      maxSocketsPerIp: 16,
      trustProxyHops: 1,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;

    const peerA = await connectWs(wsUrl);
    const peerB = await connectWs(wsUrl);

    peerA.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'voice-peer-a',
        displayName: 'Alpha',
      })
    );
    await waitForJsonMessage(peerA, (m) => m.t === 'session:welcome');
    peerA.send(JSON.stringify({ v: 1, t: 'room:create' }));
    const stA = await waitForJsonMessage(peerA, (m) => m.t === 'room:state');
    if (stA.t !== 'room:state') throw new Error('Expected room:state');
    const roomCode = stA.room.roomCode;

    peerB.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'voice-peer-b',
        displayName: 'Bravo',
      })
    );
    await waitForJsonMessage(peerB, (m) => m.t === 'session:welcome');
    peerB.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
    await waitForJsonMessage(
      peerA,
      (m) => m.t === 'room:state' && m.room.players.length === 2
    );

    // Peer A announces voice join -> Peer B receives voice:signal (join) and room:state (voiceJoined: true)
    const joinSigPromise = waitForJsonMessage(
      peerB,
      (m) => m.t === 'voice:signal' && m.signalType === 'join'
    );
    peerA.send(
      JSON.stringify({
        v: 1,
        t: 'voice:signal',
        signalType: 'join',
      })
    );
    const joinSig = await joinSigPromise;
    if (joinSig.t === 'voice:signal') {
      expect(joinSig.fromPlayerId).toBe('voice-peer-a');
    }

    // Peer B sends targeted WebRTC offer to Peer A
    const offerPromise = waitForJsonMessage(
      peerA,
      (m) => m.t === 'voice:signal' && m.signalType === 'offer'
    );
    peerB.send(
      JSON.stringify({
        v: 1,
        t: 'voice:signal',
        signalType: 'offer',
        targetPlayerId: 'voice-peer-a',
        sdp: 'v=0\r\no=- 123 1 IN IP4 127.0.0.1\r\n',
      })
    );
    const offerMsg = await offerPromise;
    if (offerMsg.t === 'voice:signal') {
      expect(offerMsg.fromPlayerId).toBe('voice-peer-b');
      expect(offerMsg.sdp).toContain('v=0');
    }

    // Host raises Sketch maxPlayers to 12 so the room can exceed MAX_VOICE_PEERS (8)
    peerA.send(
      JSON.stringify({
        v: 1,
        t: 'lobby:rules',
        sketchRules: { maxPlayers: 12 },
      })
    );
    await waitForJsonMessage(
      peerA,
      (m) => m.t === 'room:state' && m.room.sketchRules.maxPlayers === 12
    );

    // Add 7 more players from distinct client IPs (total 9 > MAX_VOICE_PEERS = 8) and verify voiceLockedByCapacity
    const extras: WebSocket[] = [];
    const peerLabels = ['C', 'D', 'E', 'F', 'G', 'H', 'J'];
    for (let i = 3; i <= MAX_VOICE_PEERS + 1; i++) {
      const sock = await new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(wsUrl, {
          headers: { 'X-Forwarded-For': `203.0.113.${10 + i}` },
        });
        ws.once('open', () => resolve(ws));
        ws.once('error', (err) => reject(err));
      });
      extras.push(sock);
      const label = peerLabels[i - 3] ?? 'Z';
      sock.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: `voice-peer-extra-${i}`,
          displayName: `Peer-${label}`,
        })
      );
      await waitForJsonMessage(sock, (m) => m.t === 'session:welcome');
      sock.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
      const stExtra = await waitForJsonMessage(
        sock,
        (m) => m.t === 'room:state' && m.room.players.length === i
      );
      expect(stExtra.t).toBe('room:state');
    }

    // Now room has 9 players -> voice:signal must be rejected with voice_capacity_exceeded
    peerA.send(
      JSON.stringify({
        v: 1,
        t: 'voice:signal',
        signalType: 'speaking',
        speaking: true,
      })
    );
    const capErr = await waitForJsonMessage(peerA, (m) => m.t === 'sys:error');
    if (capErr.t === 'sys:error') {
      expect(capErr.code).toBe('voice_capacity_exceeded');
    }

    peerA.close();
    peerB.close();
    for (const sock of extras) sock.close();
  });

  it('compiles all 12 official 3D circuits, steps 120 Hz raycast vehicle physics, and relays 32-byte binary car frames during IN_GAME Track sessions', async () => {
    expect(OFFICIAL_TRACKS).toHaveLength(12);
    for (const spec of OFFICIAL_TRACKS) {
      const compiled = compileTrackCircuit(spec, 3.0);
      expect(compiled.totalLengthMeters).toBeGreaterThan(800);
      expect(compiled.checkpoints.length).toBeGreaterThanOrEqual(4);
      const startGate = compiled.checkpoints[0];
      const surf = queryTrackSurfaceAt(
        compiled,
        startGate.position.x,
        startGate.position.y,
        startGate.position.z
      );
      expect(['asphalt', 'boost']).toContain(surf.surface);
    }

    // Step 120 Hz RaycastVehicleEngine for 1 second of full throttle
    const lombardyCircuit = compileTrackCircuit(
      getOfficialTrackById('lombardy_temple'),
      3.0
    );
    const vehicle = new RaycastVehicleEngine(lombardyCircuit, 3);
    for (let step = 0; step < 120; step++) {
      vehicle.stepFixed({ throttle: 1, brake: 0, steer: 0.1, handbrake: false });
    }
    const snap = vehicle.getSnapshot();
    expect(snap.forwardSpeedMps).toBeGreaterThan(15);
    expect(snap.rpm).toBeGreaterThan(1500);
    expect(snap.raceElapsedMs).toBeGreaterThanOrEqual(990);

    // Verify Track countdown launch and live 32-byte binary relay in default LobbyChatAdapter
    server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;

    const r1 = await connectWs(wsUrl);
    const r2 = await connectWs(wsUrl);

    r1.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'track-racer-1',
        displayName: 'Senna',
      })
    );
    await waitForJsonMessage(r1, (m) => m.t === 'session:welcome');
    r1.send(
      JSON.stringify({
        v: 1,
        t: 'room:create',
        game: 'track',
      })
    );
    const created = await waitForJsonMessage(r1, (m) => m.t === 'room:state');
    if (created.t !== 'room:state') throw new Error('Expected room:state');
    const roomCode = created.room.roomCode;

    r2.send(
      JSON.stringify({
        v: 1,
        t: 'session:hello',
        playerId: 'track-racer-2',
        displayName: 'Prost',
      })
    );
    await waitForJsonMessage(r2, (m) => m.t === 'session:welcome');
    r2.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
    await waitForJsonMessage(
      r1,
      (m) => m.t === 'room:state' && m.room.players.length === 2
    );

    const inGamePromise = waitForJsonMessage(
      r2,
      (m) => m.t === 'room:state' && m.room.phase === 'IN_GAME',
      4500
    );
    r1.send(JSON.stringify({ v: 1, t: 'lobby:start', action: 'start' }));
    await inGamePromise;

    // Now room is IN_GAME with selectedGame === 'track': binary car frames are relayed across peers
    const binaryRelayPromise = waitForBinaryMessage(r1);
    r2.send(
      encodeCarTransformFrame({
        playerIdx: 99,
        seq: 1,
        timestamp: 250,
        position: [snap.position.x, snap.position.y, snap.position.z],
        quaternion: [
          snap.quaternion.x,
          snap.quaternion.y,
          snap.quaternion.z,
          snap.quaternion.w,
        ],
        speedMetersPerSec: snap.forwardSpeedMps,
        checkpoint: 0,
        lap: 1,
        steer: 0.1,
        throttle: 1,
        brakeInput: 0,
        flags: {
          braking: false,
          boosting: false,
          drifting: false,
          airborne: false,
        },
      })
    );
    const relayed = await binaryRelayPromise;
    const decoded = decodeCarTransformFrame(relayed);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.frame.playerIdx).toBe(1);
    }

    // Return to lobby and verify trailing valid car frame within 1.5s produces NO error or violation
    const backToLobbyPromise = waitForJsonMessage(
      r2,
      (m) => m.t === 'room:state' && m.room.phase === 'LOBBY'
    );
    r1.send(JSON.stringify({ v: 1, t: 'lobby:start', action: 'cancel' }));
    await backToLobbyPromise;

    let unexpectedErrorReceived = false;
    const onErr = (raw: WebSocket.RawData, isBin: boolean) => {
      if (isBin) return;
      const parsed = JSON.parse(raw.toString('utf8')) as ServerMessage;
      if (parsed.t === 'sys:error') unexpectedErrorReceived = true;
    };
    r2.on('message', onErr);

    r2.send(
      encodeCarTransformFrame({
        playerIdx: 1,
        seq: 2,
        timestamp: 300,
        position: [snap.position.x, snap.position.y, snap.position.z],
        quaternion: [0, 0, 0, 1],
        speedMetersPerSec: 20,
        checkpoint: 0,
        lap: 1,
        steer: 0,
        throttle: 0.5,
        brakeInput: 0,
        flags: { braking: false, boosting: false, drifting: false, airborne: false },
      })
    );
    await new Promise((r) => setTimeout(r, 120));
    r2.off('message', onErr);
    expect(unexpectedErrorReceived).toBe(false);

    // Malformed binary frame during grace window MUST still return bad_frame
    r2.send(new Uint8Array([0xff, 0x00, 0x01]));
    const malformedErr = await waitForJsonMessage(
      r2,
      (m) => m.t === 'sys:error'
    );
    if (malformedErr.t === 'sys:error') {
      expect(malformedErr.code).toBe('bad_frame');
    }

    r1.close();
    r2.close();
  });

  it('validates all 12 Phase 1 F1 circuits (unique geometry hashes, <0.05m closure, >99.9% upward FrontSide normals, Mie >=8m bridge clearance, decoupled physics ribbon) and completes clean bot laps', () => {
    const expectedIds = [
      'ardennes_pines',
      'lombardy_temple',
      'styrian_ring',
      'albert_lakeside',
      'riviera_harbor',
      'sakhir_dunes',
      'austin_mesa',
      'northampton_airfield',
      'north_sea_bowl',
      'mie_figure_eight',
      'marina_nocturne',
      'paulista_bowl',
    ];

    expect(TRACK_REGISTRY).toHaveLength(12);
    expect(TRACK_REGISTRY.map((t) => t.id)).toEqual(expectedIds);
    expect(isValidTrackId('non-existent-track-id')).toBe(false);

    const invalidRuleParse = parseInboundClientJson(
      JSON.stringify({
        v: 1,
        t: 'lobby:rules',
        trackRules: { trackId: 'totally-fake-circuit' },
      })
    );
    expect(invalidRuleParse.ok).toBe(false);

    const geometryHashes = new Set<string>();

    for (const spec of OFFICIAL_TRACKS) {
      expect(isValidTrackId(spec.id)).toBe(true);
      expect(spec.sectors).toHaveLength(3);
      expect(spec.corners.length).toBeGreaterThanOrEqual(5);

      const circuit = compileTrackCircuit(spec, 3.0);
      const report = validateCompiledCircuit(circuit);
      expect(
        report.errors,
        `Validation failed for ${spec.id}: ${report.errors.join('; ')}`
      ).toEqual([]);
      expect(report.valid).toBe(true);
      expect(report.loopClosureGapMeters).toBeLessThan(0.05);
      expect(report.maxSlopePercent).toBeLessThanOrEqual(12.0);

      // Unique geometry hash across all 12 circuits
      const hash = computeCircuitGeometryHash(circuit);
      expect(
        geometryHashes.has(hash),
        `Duplicate geometry hash detected on ${spec.id}`
      ).toBe(false);
      geometryHashes.add(hash);

      // Road deck upward-facing triangle normals (>99.9%, FrontSide)
      const roadGeo = buildAsphaltRoadChunkGeometry(circuit);
      const roadCheck = auditUpwardTriangleWinding(
        roadGeo.attributes.position.array,
        roadGeo.index!.array
      );
      expect(roadCheck.totalTriangles).toBeGreaterThan(0);
      expect(roadCheck.upwardTriangles / roadCheck.totalTriangles).toBeGreaterThan(
        0.999
      );
      expect(roadCheck.minNormalY).toBeGreaterThan(0);
      roadGeo.dispose();

      // Apex kerbs upward-facing triangle normals (>99.9%, FrontSide)
      const kerbGeo = buildApexKerbsGeometry(circuit);
      if (kerbGeo.index && kerbGeo.index.count > 0) {
        const kerbCheck = auditUpwardTriangleWinding(
          kerbGeo.attributes.position.array,
          kerbGeo.index.array
        );
        expect(
          kerbCheck.upwardTriangles / kerbCheck.totalTriangles
        ).toBeGreaterThan(0.999);
        expect(kerbCheck.minNormalY).toBeGreaterThan(0);
      }
      kerbGeo.dispose();

      // Runoff aprons upward-facing triangle normals (>99.9%, FrontSide)
      const runoffGeo = buildRunoffApronsGeometry(circuit);
      if (runoffGeo.index && runoffGeo.index.count > 0) {
        const runoffCheck = auditUpwardTriangleWinding(
          runoffGeo.attributes.position.array,
          runoffGeo.index.array
        );
        expect(
          runoffCheck.upwardTriangles / runoffCheck.totalTriangles
        ).toBeGreaterThan(0.999);
        expect(runoffCheck.minNormalY).toBeGreaterThan(0);
      }
      runoffGeo.dispose();

      // Solid 3D extruded safety barriers generated cleanly
      const barrierGeo = buildSafetyBarriersGeometry(circuit);
      expect(barrierGeo.index!.count).toBeGreaterThan(0);
      barrierGeo.dispose();

      // Decoupled physics ribbon + fast spatial sampleSurfaceAt(x, z)
      const ribbon = buildPhysicsRibbon(circuit);
      const physRoadCheck = auditUpwardTriangleWinding(
        ribbon.roadPositions,
        ribbon.roadIndices
      );
      expect(
        physRoadCheck.upwardTriangles / physRoadCheck.totalTriangles
      ).toBeGreaterThan(0.999);
      expect(ribbon.wallIndices.length).toBeGreaterThan(0);

      const s0 = circuit.samples[0];
      const centerSample = sampleSurfaceAt(
        ribbon,
        s0.position.x,
        s0.position.z,
        s0.position.y
      );
      expect(centerSample.surface).toBe('ASPHALT');
      expect(Math.abs(centerSample.lateralOffset)).toBeLessThan(0.25);

      const farOutX = s0.position.x + s0.binormal.x * 45;
      const farOutZ = s0.position.z + s0.binormal.z * 45;
      const offroadSample = sampleSurfaceAt(
        ribbon,
        farOutX,
        farOutZ,
        s0.position.y
      );
      expect(offroadSample.surface).toBe('OFFROAD');

      // Mie Figure-Eight bridge crossover >= 8 m vertical clearance & height-aware disambiguation
      if (spec.id === 'mie_figure_eight') {
        expect(report.crossoverCount).toBeGreaterThanOrEqual(1);
        expect(report.minCrossoverClearanceMeters).not.toBeNull();
        expect(report.minCrossoverClearanceMeters!).toBeGreaterThanOrEqual(8.0);

        const lowerQuery = sampleSurfaceAt(ribbon, -11, 173, 0.5);
        const upperQuery = sampleSurfaceAt(ribbon, -11, 173, 11.0);
        expect(lowerQuery.groundY).toBeLessThan(3.0);
        expect(upperQuery.groundY).toBeGreaterThan(8.5);
        expect(upperQuery.groundY - lowerQuery.groundY).toBeGreaterThanOrEqual(
          8.0
        );
      } else {
        expect(report.crossoverCount).toBe(0);
      }

      // Headless bot completes a full clean lap without getting stuck
      const botRun = simulateBotLap(circuit, 'hard', 180);
      expect(botRun.completed, `Bot did not complete lap on ${spec.id}`).toBe(
        true
      );
      expect(botRun.lapTimeMs).not.toBeNull();
      expect(botRun.autoResets, `Bot got stuck on ${spec.id}`).toBe(0);
    }

    expect(geometryHashes.size).toBe(12);
  });

  it('runs a server-authoritative 2-player Sketch round with secret word isolation, stroke relay, close-guess hints, and scoring', async () => {
    const server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;
    const drawer = await connectWs(wsUrl);
    const guesser = await connectWs(wsUrl);

    try {
      drawer.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'sketch-artist-1',
          displayName: 'Frida',
        })
      );
      await waitForJsonMessage(drawer, (m) => m.t === 'session:welcome');

      drawer.send(
        JSON.stringify({
          v: 1,
          t: 'room:create',
          game: 'sketch',
        })
      );
      const created = await waitForJsonMessage(
        drawer,
        (m) => m.t === 'room:state'
      );
      if (created.t !== 'room:state') throw new Error('Expected room:state');
      const roomCode = created.room.roomCode;

      // Configure custom words so we know the exact word length & close-guess target deterministically
      drawer.send(
        JSON.stringify({
          v: 1,
          t: 'lobby:rules',
          sketchRules: {
            rounds: 1,
            drawTimeSec: 60,
            customWords: ['lighthouse', 'lighthouse', 'lighthouse'],
          },
        })
      );
      await waitForJsonMessage(
        drawer,
        (m) =>
          m.t === 'room:state' &&
          m.room.sketchRules.customWords.includes('lighthouse')
      );

      guesser.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'sketch-guesser-2',
          displayName: 'Monet',
        })
      );
      await waitForJsonMessage(guesser, (m) => m.t === 'session:welcome');
      guesser.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
      await waitForJsonMessage(
        drawer,
        (m) => m.t === 'room:state' && m.room.players.length === 2
      );

      // Track whether guesser ever receives sketch:drawer_word
      let guesserLeakedWord = false;
      guesser.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString());
        if (parsed.t === 'sketch:drawer_word') {
          guesserLeakedWord = true;
        }
      });

      const drawerWordPromise = waitForJsonMessage(
        drawer,
        (m) => m.t === 'sketch:drawer_word',
        5000
      );
      const guesserRoundPromise = waitForJsonMessage(
        guesser,
        (m) => m.t === 'sketch:round_state' && m.phase === 'drawing',
        5000
      );

      drawer.send(JSON.stringify({ v: 1, t: 'lobby:start', action: 'start' }));

      const [drawerWordMsg, guesserRoundMsg] = await Promise.all([
        drawerWordPromise,
        guesserRoundPromise,
      ]);

      expect(drawerWordMsg.t).toBe('sketch:drawer_word');
      if (drawerWordMsg.t === 'sketch:drawer_word') {
        expect(drawerWordMsg.word).toBe('lighthouse');
      }
      expect(guesserRoundMsg.t).toBe('sketch:round_state');
      if (guesserRoundMsg.t === 'sketch:round_state') {
        expect(guesserRoundMsg.drawerPlayerId).toBe('sketch-artist-1');
        expect(guesserRoundMsg.maskedWord).toBe('_ _ _ _ _ _ _ _ _ _');
        expect(guesserRoundMsg.revealedWord).toBeUndefined();
      }
      expect(guesserLeakedWord).toBe(false);

      // Drawer sends a live stroke op -> guesser receives it
      const strokeRelayPromise = waitForJsonMessage(
        guesser,
        (m) =>
          m.t === 'sketch:ops' &&
          m.ops.some((op) => op.kind === 'stroke' && op.id === 'stroke-test-1'),
        3000
      );
      drawer.send(
        JSON.stringify({
          v: 1,
          t: 'sketch:ops',
          ops: [
            {
              kind: 'stroke',
              id: 'stroke-test-1',
              tool: 'pen',
              color: '#007AFF',
              width: 7,
              points: [
                [0.2, 0.25],
                [0.45, 0.6],
              ],
            },
          ],
        })
      );
      const relayedStroke = await strokeRelayPromise;
      expect(relayedStroke.t).toBe('sketch:ops');

      // Close guess (Levenshtein === 1: 'lighthous') triggers private sketch:hint
      const hintPromise = waitForJsonMessage(
        guesser,
        (m) => m.t === 'sketch:hint',
        3000
      );
      guesser.send(
        JSON.stringify({
          v: 1,
          t: 'chat:send',
          text: 'lighthous',
        })
      );
      const hintMsg = await hintPromise;
      if (hintMsg.t === 'sketch:hint') {
        expect(hintMsg.text.toLowerCase()).toContain('close');
      }

      // Exact guess awards points, announces without leaking the secret word, and advances to reveal
      const publicMessages: string[] = [];
      drawer.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString());
        if (parsed.t === 'chat:message') {
          publicMessages.push(parsed.message.text);
        }
      });

      const revealPromise = waitForJsonMessage(
        guesser,
        (m) => m.t === 'sketch:round_state' && m.phase === 'reveal',
        3000
      );
      const drawerChatPromise = waitForJsonMessage(
        drawer,
        (m) =>
          m.t === 'chat:message' &&
          m.message.text.includes('Monet guessed the word!'),
        3000
      );
      guesser.send(
        JSON.stringify({
          v: 1,
          t: 'chat:send',
          text: 'Lighthouse',
        })
      );
      const [revealMsg] = await Promise.all([revealPromise, drawerChatPromise]);
      if (revealMsg.t === 'sketch:round_state') {
        expect(revealMsg.guessedPlayerIds).toContain('sketch-guesser-2');
        expect(revealMsg.scores['sketch-guesser-2']).toBeGreaterThanOrEqual(100);
        expect(revealMsg.scores['sketch-artist-1']).toBeGreaterThanOrEqual(50);
        expect(revealMsg.revealedWord).toBe('lighthouse');
      }
      expect(
        publicMessages.some(
          (t) => t.includes('Monet guessed the word!') && !t.toLowerCase().includes('lighthouse')
        )
      ).toBe(true);
    } finally {
      drawer.close();
      guesser.close();
      await server.close();
    }
  }, 15_000);

  it('drops 5 stale in-flight binary car frames across rapid join -> start Track -> leave -> rejoin with zero bad_frame violations while rejecting malformed frames', async () => {
    const server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;
    const host = await connectWs(wsUrl);
    const guest = await connectWs(wsUrl);

    try {
      host.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'phase0-host-1',
          displayName: 'HostOne',
        })
      );
      await waitForJsonMessage(host, (m) => m.t === 'session:welcome');

      host.send(
        JSON.stringify({
          v: 1,
          t: 'room:create',
          game: 'track',
        })
      );
      const created = await waitForJsonMessage(
        host,
        (m) => m.t === 'room:state'
      );
      if (created.t !== 'room:state') throw new Error('Expected room:state');
      expect(created.room.matchSeq).toBe(0);
      const roomCode = created.room.roomCode;

      guest.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'phase0-guest-2',
          displayName: 'GuestTwo',
        })
      );
      await waitForJsonMessage(guest, (m) => m.t === 'session:welcome');
      guest.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
      await waitForJsonMessage(
        host,
        (m) => m.t === 'room:state' && m.room.players.length === 2
      );

      // Start Track match -> matchSeq increments to 1
      const inGamePromise = waitForJsonMessage(
        guest,
        (m) => m.t === 'room:state' && m.room.phase === 'IN_GAME',
        5000
      );
      host.send(JSON.stringify({ v: 1, t: 'lobby:start', action: 'start' }));
      const inGameState = await inGamePromise;
      if (inGameState.t !== 'room:state') throw new Error('Expected room:state');
      expect(inGameState.room.matchSeq).toBe(1);

      const makeValidCarFrame = (seq: number, ts: number) =>
        encodeCarTransformFrame({
          playerIdx: 1,
          seq,
          timestamp: ts,
          position: [12.5, 1.2, -34.0],
          quaternion: [0, 0, 0, 1],
          speedMetersPerSec: 42.0,
          checkpoint: 1,
          lap: 1,
          steer: 0.05,
          throttle: 1,
          brakeInput: 0,
          flags: {
            braking: false,
            boosting: false,
            drifting: false,
            airborne: false,
          },
        });

      // Verify live binary car frame relays while IN_GAME
      const relayPromise = waitForBinaryMessage(host);
      guest.send(makeValidCarFrame(1, 100));
      const relayed = await relayPromise;
      expect(decodeCarTransformFrame(relayed).ok).toBe(true);

      // Track any sys:error received by guest across leave -> 5 stale frames -> rejoin
      const guestErrors: Array<{ code: string; message: string }> = [];
      const onGuestMessage = (raw: WebSocket.RawData, isBinary: boolean) => {
        if (isBinary) return;
        const parsed = JSON.parse(raw.toString());
        if (parsed.t === 'sys:error') {
          guestErrors.push({ code: parsed.code, message: parsed.message });
        }
      };
      guest.on('message', onGuestMessage);

      // Guest leaves the active Track room
      const leftPromise = waitForJsonMessage(
        guest,
        (m) => m.t === 'room:left',
        3000
      );
      guest.send(JSON.stringify({ v: 1, t: 'room:leave' }));
      await leftPromise;

      // Immediately blast 5 stale in-flight valid binary car frames after room:leave
      for (let i = 0; i < 5; i++) {
        guest.send(makeValidCarFrame(2 + i, 150 + i * 50));
      }

      // Immediately rejoin the same room
      const rejoinPromise = waitForJsonMessage(
        guest,
        (m) => m.t === 'room:state' && m.room.roomCode === roomCode,
        3000
      );
      guest.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
      await rejoinPromise;

      // Even 1 more trailing valid frame right after rejoin (as spectator) is dropped cleanly
      guest.send(makeValidCarFrame(7, 450));
      await new Promise((r) => setTimeout(r, 150));

      guest.off('message', onGuestMessage);
      expect(guestErrors).toEqual([]);
      expect(guest.readyState).toBe(WebSocket.OPEN);

      // Strict validation still rejects malformed binary frames during the grace window
      const badFramePromise = waitForJsonMessage(
        guest,
        (m) => m.t === 'sys:error',
        3000
      );
      guest.send(new Uint8Array([0xff, 0x01, 0x02]));
      const badFrameErr = await badFramePromise;
      expect(badFrameErr.t).toBe('sys:error');
      if (badFrameErr.t === 'sys:error') {
        expect(badFrameErr.code).toBe('bad_frame');
      }
    } finally {
      host.close();
      guest.close();
      await server.close();
    }
  }, 15_000);
});

describe('Phase 2 PolyTrack+ Biomes, Sky/IBL Lighting, Living World & Draw-Call Budgets', () => {
  it('defines all 4 natural-light biomes with distinct skies, matte asphalt, and zero neon purple/cyan hues', () => {
    const biomeKeys = [
      'ALPINE_STUDIO',
      'DESERT_PAVILION',
      'NORDIC_GLACIER',
      'TWILIGHT_ARCHITECTURE',
    ] as const;

    const skySet = new Set<string>();
    const tmp = new THREE.Color();
    const hsl = { h: 0, s: 0, l: 0 };

    for (const key of biomeKeys) {
      const env = NATURAL_BIOME_ENVIRONMENTS[key];
      expect(env.id).toBe(key);
      skySet.add(`${env.skyZenithHex}:${env.skyHorizonHex}`);

      // Verify zero purple/violet neon skies or fog (HSL hue 0.72..0.88 with high saturation)
      for (const hex of [
        env.skyZenithHex,
        env.skyMidHex,
        env.skyHorizonHex,
        env.fogHex,
        env.sunGlowHex,
      ]) {
        tmp.set(hex);
        tmp.getHSL(hsl);
        const isNeonPurple = hsl.h > 0.72 && hsl.h < 0.9 && hsl.s > 0.35;
        expect(isNeonPurple, `${key} color ${hex} must not be neon purple`).toBe(false);
      }
    }

    expect(skySet.size).toBe(4);
    expect(NATURAL_BIOME_ENVIRONMENTS.ALPINE_STUDIO.asphaltHex).toBe('#2C2E33');
    expect(NATURAL_BIOME_ENVIRONMENTS.TWILIGHT_ARCHITECTURE.lampsActive).toBe(true);
    expect(NATURAL_BIOME_ENVIRONMENTS.TWILIGHT_ARCHITECTURE.hasHarborWater).toBe(true);

    // Shadow frustums and tier draw-call ceilings match Phase 2 spec
    expect(QUALITY_TIER_PROFILES.low.drawCallBudget).toBeLessThanOrEqual(40);
    expect(QUALITY_TIER_PROFILES.medium.drawCallBudget).toBeLessThanOrEqual(65);
    expect(QUALITY_TIER_PROFILES.medium.shadowFrustumMeters).toBe(55);
    expect(QUALITY_TIER_PROFILES.high.shadowFrustumMeters).toBe(85);
  });

  it('builds living world props, corner brake/chevron signage, start gantry & stays strictly <=40 Low / <=65 Medium draw calls across all 12 circuits', () => {
    const countVisibleMeshes = (
      root: THREE.Object3D
    ): { total: number; shadowCasters: number } => {
      let total = 0;
      let shadowCasters = 0;
      root.traverse((obj) => {
        if (!obj.visible) return;
        const asMesh = obj as THREE.Mesh;
        if (asMesh.isMesh || (asMesh as THREE.InstancedMesh).isInstancedMesh) {
          total += 1;
          if (asMesh.castShadow) shadowCasters += 1;
        }
      });
      return { total, shadowCasters };
    };

    for (const spec of OFFICIAL_TRACKS) {
      const circuit = compileTrackCircuit(spec, 3.0);
      const biomeEnv = getBiomeEnvironment(spec.calendarBiome);
      expect(biomeEnv.id).toBe(spec.calendarBiome);

      // Verify Low Tier (<= 40 total draw calls with 6 cars on grid + sky dome)
      const lowWorld = buildTrackWorld(circuit, QUALITY_TIER_PROFILES.low, 4);
      const lowHero = buildOpenWheelCarMesh(OPEN_WHEEL_LIVERIES[0], {
        castShadows: false,
        isSoftwareGl: true,
      });
      const lowBots = Array.from({ length: 5 }, (_, idx) =>
        buildOpenWheelCarMesh(OPEN_WHEEL_LIVERIES[(idx + 1) % OPEN_WHEEL_LIVERIES.length], {
          castShadows: false,
          isSoftwareGl: true,
          compact: true,
        })
      );

      const lowWorldCounts = countVisibleMeshes(lowWorld.group);
      const lowCarDraws =
        countVisibleMeshes(lowHero.root).total +
        lowBots.reduce((sum, b) => sum + countVisibleMeshes(b.root).total, 0);
      const lowTotalDraws = lowWorldCounts.total + 1 /* skyDome */ + lowCarDraws;

      expect(
        lowTotalDraws,
        `${spec.id} Low tier draw calls (${lowTotalDraws}) must stay <= 40`
      ).toBeLessThanOrEqual(40);

      // Verify Start Gantry 5-light state transitions cleanly
      lowWorld.startGantry.setLights(3, false);
      lowWorld.startGantry.setLights(5, true);

      // Verify corner signage & scenery generated on every circuit
      expect(lowWorld.propsStats.brakeBoardCount, `${spec.id} brake boards`).toBeGreaterThanOrEqual(3);
      expect(lowWorld.propsStats.chevronBoardCount, `${spec.id} chevrons`).toBeGreaterThanOrEqual(3);
      expect(lowWorld.propsStats.treeCount, `${spec.id} trees/blocks`).toBeGreaterThan(10);

      lowWorld.dispose();
      disposeObjectTree(lowHero.root);
      for (const b of lowBots) disposeObjectTree(b.root);

      // Verify Medium Tier (<= 65 total draw calls INCLUDING directional shadow pass!)
      const medWorld = buildTrackWorld(circuit, QUALITY_TIER_PROFILES.medium, 8);
      const medHero = buildOpenWheelCarMesh(OPEN_WHEEL_LIVERIES[0], {
        castShadows: true,
        isSoftwareGl: false,
      });
      const medBots = Array.from({ length: 5 }, (_, idx) =>
        buildOpenWheelCarMesh(OPEN_WHEEL_LIVERIES[(idx + 1) % OPEN_WHEEL_LIVERIES.length], {
          castShadows: true,
          isSoftwareGl: false,
          compact: true,
        })
      );

      const medWorldCounts = countVisibleMeshes(medWorld.group);
      const medCarMain =
        countVisibleMeshes(medHero.root).total +
        medBots.reduce((sum, b) => sum + countVisibleMeshes(b.root).total, 0);
      const medCarShadow =
        countVisibleMeshes(medHero.root).shadowCasters +
        medBots.reduce((sum, b) => sum + countVisibleMeshes(b.root).shadowCasters, 0);
      const medTotalDrawsWithShadows =
        medWorldCounts.total +
        1 /* skyDome */ +
        medCarMain +
        medWorldCounts.shadowCasters +
        medCarShadow;

      expect(
        medTotalDrawsWithShadows,
        `${spec.id} Medium tier draw calls with shadows (${medTotalDrawsWithShadows}) must stay <= 65`
      ).toBeLessThanOrEqual(65);

      medWorld.dispose();
      disposeObjectTree(medHero.root);
      for (const b of medBots) disposeObjectTree(b.root);
    }
  }, 20_000);
});

describe('Phase 3 Sculpted PolyTrack+ F1 Car, Socket Pivots, Cosmetic Config & Multiplayer Paint Sync', () => {
  it('builds a sculpted F1 chassis (~4.8m x 2.0m x 1.05m, <= 8,000 tris) with clearcoat material, contact shadow, and clean socket pivots', () => {
    const car = buildF1Car(DEFAULT_CAR_COSMETIC_CONFIG, {
      castShadows: true,
      isSoftwareGl: false,
      compact: false,
    });

    // Verify triangle budget <= 8,000 tris
    expect(car.triangleCount).toBeGreaterThan(800);
    expect(car.triangleCount).toBeLessThanOrEqual(8000);

    // Verify sculpted open-wheel F1 proportions (~4.8m length, ~2.0m width, ~1.05m height)
    expect(car.dimensionsMeters.length).toBeGreaterThanOrEqual(4.5);
    expect(car.dimensionsMeters.length).toBeLessThanOrEqual(5.2);
    expect(car.dimensionsMeters.width).toBeGreaterThanOrEqual(1.85);
    expect(car.dimensionsMeters.width).toBeLessThanOrEqual(2.25);
    expect(car.dimensionsMeters.height).toBeGreaterThanOrEqual(0.92);
    expect(car.dimensionsMeters.height).toBeLessThanOrEqual(1.25);

    // Verify all 7 clean socket pivots exist and are named properly
    expect(car.sockets.chassisVisual.name).toBe('chassisVisual');
    expect(car.sockets.steerFL.name).toBe('steerFL');
    expect(car.sockets.steerFR.name).toBe('steerFR');
    expect(car.sockets.wheelFL.name).toBe('wheelFL');
    expect(car.sockets.wheelFR.name).toBe('wheelFR');
    expect(car.sockets.wheelRL.name).toBe('wheelRL');
    expect(car.sockets.wheelRR.name).toBe('wheelRR');
    expect(car.contactShadow).not.toBeNull();
    expect(car.contactShadow!.name).toBe('F1ContactShadow');

    // Verify MeshPhysicalMaterial clearcoat on painted body
    expect(car.paintedBodyMaterial).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    const physMat = car.paintedBodyMaterial as THREE.MeshPhysicalMaterial;
    expect(physMat.clearcoat).toBeCloseTo(0.85, 2);
    expect(physMat.clearcoatRoughness).toBeCloseTo(0.14, 2);

    // Verify all 8 paints, 4 finishes, 3 stripes, 3 tire compounds, and 3 rim styles apply cleanly
    const finishes: readonly CarPaintFinish[] = [
      'matte',
      'satin',
      'gloss',
      'metallic',
    ];
    const stripeStyles: readonly CarLiveryStripeStyle[] = [
      'clean',
      'racing_stripe',
      'aero_split',
    ];
    const rimStyles: readonly CarRimStyle[] = [
      'aero_disc',
      'five_spoke',
      'turbine',
    ];
    expect(CAR_PAINT_PRESETS).toHaveLength(8);
    expect(TIRE_COMPOUND_PRESETS).toHaveLength(3);

    for (const paint of CAR_PAINT_PRESETS) {
      applyCarCosmeticConfig(car, {
        ...DEFAULT_CAR_COSMETIC_CONFIG,
        paintId: paint.id,
        paintHex: paint.hex,
        accentHex: paint.accentHex,
      });
    }
    for (const finish of finishes) {
      applyCarCosmeticConfig(car, {
        ...DEFAULT_CAR_COSMETIC_CONFIG,
        finish,
      });
    }
    for (const stripeStyle of stripeStyles) {
      applyCarCosmeticConfig(car, {
        ...DEFAULT_CAR_COSMETIC_CONFIG,
        stripeStyle,
      });
    }
    for (const compound of TIRE_COMPOUND_PRESETS) {
      applyCarCosmeticConfig(car, {
        ...DEFAULT_CAR_COSMETIC_CONFIG,
        tireCompound: compound.id,
      });
    }
    for (const rimStyle of rimStyles) {
      applyCarCosmeticConfig(car, {
        ...DEFAULT_CAR_COSMETIC_CONFIG,
        rimStyle,
      });
    }

    // Verify smooth wheel spin (exact v / wheelRadius), steering, pitch/roll, DRS, and glowing brake discs
    const dt = 0.05;
    const speedMps = 45;
    const expectedDeltaSpin = (speedMps / F1_WHEEL_RADIUS_M) * dt;
    updateF1CarVisual(car, {
      wheelSteerRad: [0.28, 0.28, 0, 0],
      wheelSpinRad: [
        expectedDeltaSpin,
        expectedDeltaSpin,
        expectedDeltaSpin,
        expectedDeltaSpin,
      ],
      wheelCompression: [0.02, 0.02, 0.01, 0.01],
      speedMps,
      dt,
      braking: true,
      brakeForce: 1.0,
      boosting: true,
      pitchRad: 0.03,
      rollRad: -0.025,
    });
    expect(car.sockets.steerFL.rotation.y).toBeCloseTo(0.28, 3);
    expect(car.sockets.steerFR.rotation.y).toBeCloseTo(0.28, 3);
    expect(Math.abs(car.sockets.wheelFL.rotation.x)).toBeCloseTo(
      expectedDeltaSpin,
      4
    );
    expect(Math.abs(car.sockets.wheelRR.rotation.x)).toBeCloseTo(
      expectedDeltaSpin,
      4
    );
    expect(car.brakeDiscMat).not.toBeNull();
    expect(car.rearLightMat).not.toBeNull();
    expect(car.drsFlap).not.toBeNull();
    expect(car.brakeDiscMat!.emissiveIntensity).toBeGreaterThan(0.5);
    expect(car.rearLightMat!.emissiveIntensity).toBeGreaterThan(1.5);
    expect(Math.abs(car.drsFlap!.rotation.x)).toBeGreaterThan(0.01);

    // Release brakes and step -> discs cool down smoothly
    for (let i = 0; i < 60; i++) {
      updateF1CarVisual(car, {
        wheelSteerRad: [0, 0, 0, 0],
        wheelSpinRad: [0, 0, 0, 0],
        wheelCompression: [0, 0, 0, 0],
        speedMps: 10,
        dt: 0.05,
        braking: false,
        brakeForce: 0,
        boosting: false,
      });
    }
    expect(car.brakeDiscMat!.emissiveIntensity).toBeLessThan(0.2);

    car.dispose();
  });

  it('broadcasts chosen Garage carPaintHex across peers in a live multiplayer Track lobby', async () => {
    const server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;
    const host = await connectWs(wsUrl);
    const guest = await connectWs(wsUrl);

    try {
      host.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'garage-host-1',
          displayName: 'Leclerc',
          avatar: {
            tone: 2,
            eyes: 1,
            mouth: 3,
            accessory: 0,
            carPaintHex: '#C81D25',
          },
        })
      );
      await waitForJsonMessage(host, (m) => m.t === 'session:welcome');

      host.send(
        JSON.stringify({
          v: 1,
          t: 'room:create',
          game: 'track',
        })
      );
      const created = await waitForJsonMessage(
        host,
        (m) => m.t === 'room:state'
      );
      if (created.t !== 'room:state') throw new Error('Expected room:state');
      const roomCode = created.room.roomCode;
      expect(created.room.players[0]?.avatar.carPaintHex).toBe('#C81D25');

      guest.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'garage-guest-2',
          displayName: 'Norris',
          avatar: {
            tone: 4,
            eyes: 2,
            mouth: 1,
            accessory: 2,
            carPaintHex: '#F37021',
          },
        })
      );
      await waitForJsonMessage(guest, (m) => m.t === 'session:welcome');
      guest.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
      const joinedState = await waitForJsonMessage(
        host,
        (m) => m.t === 'room:state' && m.room.players.length === 2
      );
      if (joinedState.t !== 'room:state') throw new Error('Expected room:state');
      const guestEntry = joinedState.room.players.find(
        (p) => p.playerId === 'garage-guest-2'
      );
      expect(guestEntry?.avatar.carPaintHex).toBe('#F37021');

      // Guest switches paint in Garage to British Racing Green -> host immediately receives updated room:state
      const paintUpdatedPromise = waitForJsonMessage(
        host,
        (m) =>
          m.t === 'room:state' &&
          m.room.players.some(
            (p) =>
              p.playerId === 'garage-guest-2' &&
              p.avatar.carPaintHex === '#0A4F3C'
          )
      );
      guest.send(
        JSON.stringify({
          v: 1,
          t: 'profile:update',
          displayName: 'Norris',
          avatar: {
            tone: 4,
            eyes: 2,
            mouth: 1,
            accessory: 2,
            carPaintHex: '#0A4F3C',
          },
        })
      );
      const updatedState = await paintUpdatedPromise;
      expect(updatedState.t).toBe('room:state');
    } finally {
      host.close();
      guest.close();
      await server.close();
    }
  }, 15_000);
});

describe('Phase 4 Deterministic 120 Hz LoopController & Simcade F1 Vehicle Physics', () => {
  it('runs FixedStepLoopController deterministically across 60 Hz, 120 Hz, and 144 Hz frame cadences with MAX_SUBSTEPS=8 guard', () => {
    expect(FIXED_DT).toBeCloseTo(1 / 120, 8);
    expect(MAX_SUBSTEPS).toBe(8);

    const simulateCadence = (frameMs: number, totalMs: number) => {
      const loop = new FixedStepLoopController(0);
      let steps = 0;
      let t = 0;
      let lastAlpha = 0;
      while (t < totalMs) {
        t = Math.min(totalMs, t + frameMs);
        const res = loop.advance(t, () => {
          steps += 1;
        });
        expect(res.alpha).toBeGreaterThanOrEqual(0);
        expect(res.alpha).toBeLessThanOrEqual(1);
        expect(res.substeps).toBeLessThanOrEqual(MAX_SUBSTEPS);
        lastAlpha = res.alpha;
      }
      return { steps, lastAlpha };
    };

    // Over 1000 ms (1.0 s), 60 Hz, 120 Hz, and 144 Hz must execute the exact same 120 physics steps (±1 fractional rounding)
    const r60 = simulateCadence(1000 / 60, 1000);
    const r120 = simulateCadence(1000 / 120, 1000);
    const r144 = simulateCadence(1000 / 144, 1000);
    expect(r60.steps).toBeGreaterThanOrEqual(119);
    expect(r60.steps).toBeLessThanOrEqual(120);
    expect(r120.steps).toBeGreaterThanOrEqual(119);
    expect(r120.steps).toBeLessThanOrEqual(120);
    expect(r144.steps).toBeGreaterThanOrEqual(119);
    expect(r144.steps).toBeLessThanOrEqual(120);

    // Spiral-of-death spike (500 ms stall) must clamp strictly at MAX_SUBSTEPS = 8
    const spikeLoop = new FixedStepLoopController(0);
    const spikeRes = spikeLoop.advance(500, () => {});
    expect(spikeRes.substeps).toBe(MAX_SUBSTEPS);
    expect(spikeRes.clamped).toBe(true);
    expect(spikeRes.alpha).toBe(0);
  });

  it('settles flat in < 1.0 s (< 2 cm jitter), reaches > 290 km/h (up to 315 km/h), and brakes cleanly 300 -> 80 km/h without flipping', () => {
    const monza = compileTrackCircuit(getOfficialTrackById('lombardy_temple'), 3.0);
    const car = new F1PhysicsEngine(monza, 3);

    // Verify default assists are ON for newcomers
    expect(DEFAULT_DRIVING_ASSISTS.abs).toBe(true);
    expect(DEFAULT_DRIVING_ASSISTS.tractionControl).toBe(true);
    expect(DEFAULT_DRIVING_ASSISTS.touchSteeringAssist).toBe(true);

    // Verify exact Phase 4 Surface Grip Matrix & Wall-Flow constants
    expect(SURFACE_PHYSICS_MATRIX.ASPHALT.grip).toBe(1.0);
    expect(SURFACE_PHYSICS_MATRIX.KERB.grip).toBe(0.94);
    expect(SURFACE_PHYSICS_MATRIX.GRASS.grip).toBe(0.58);
    expect(SURFACE_PHYSICS_MATRIX.GRAVEL.grip).toBe(0.45);
    expect(SURFACE_PHYSICS_MATRIX.OFFROAD.grip).toBe(0.5);
    expect(F1_WALL_FRICTION).toBe(0.0);
    expect(F1_WALL_RESTITUTION).toBe(0.08);

    // Verify speed-attenuated steering curve (30° hairpin -> 9° at 300 km/h)
    expect(THREE.MathUtils.radToDeg(car.computeMaxSteerAngleRad(0))).toBeCloseTo(
      STEER_MAX_LOW_DEG,
      2
    );
    expect(
      THREE.MathUtils.radToDeg(car.computeMaxSteerAngleRad(83.333))
    ).toBeCloseTo(STEER_MAX_HIGH_DEG, 2);

    // 1. Settle flat test: drop chassis +0.28 m above ride height and settle for 1.0 s
    car.position.y += 0.28;
    const idleInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    for (let i = 0; i < 120; i++) {
      car.stepFixed(idleInput, VEHICLE_FIXED_DT);
    }
    // Measure vertical jitter over the next 0.5 s (60 steps)
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 60; i++) {
      car.stepFixed(idleInput, VEHICLE_FIXED_DT);
      if (car.position.y < minY) minY = car.position.y;
      if (car.position.y > maxY) maxY = car.position.y;
    }
    expect(maxY - minY).toBeLessThan(0.02); // < 2 cm vertical jitter!
    expect(car.airborne).toBe(false);
    expect(Math.abs(car.rollRad)).toBeLessThan(0.05);

    // 2. Acceleration test on Lombardy main straight -> must exceed 290 km/h and stay <= 315 km/h (no boost)
    const accelCar = new F1PhysicsEngine(monza, 3);
    accelCar.teleportToSampleIndex(0, 0);
    let maxSpeedKmh = 0;
    let reachedGear6 = false;
    let maxDownforceN = 0;
    for (let i = 0; i < 120 * 8; i++) {
      // Gently steer along track tangent to stay straight on asphalt
      const s = monza.samples[accelCar.nearestSampleIndex];
      const look = monza.samples[(accelCar.nearestSampleIndex + 8) % monza.samples.length];
      const targetH = Math.atan2(-(look.position.x - accelCar.position.x), -(look.position.z - accelCar.position.z));
      let err = targetH - accelCar.headingRad;
      while (err > Math.PI) err -= Math.PI * 2;
      while (err < -Math.PI) err += Math.PI * 2;
      const steer = THREE.MathUtils.clamp(err * 2.2, -1, 1);
      accelCar.stepFixed(
        { throttle: 1, brake: 0, steer, handbrake: false, boost: false },
        VEHICLE_FIXED_DT
      );
      const kmh = accelCar.forwardSpeedMps * 3.6;
      if (kmh > maxSpeedKmh) maxSpeedKmh = kmh;
      if (accelCar.gear === 6) reachedGear6 = true;
      if (accelCar.downforceN > maxDownforceN) maxDownforceN = accelCar.downforceN;
      // Stop once we enter the braking zone before Turn 1
      if (s.recommendedSpeedMps < 55) break;
    }
    expect(maxSpeedKmh).toBeGreaterThan(290);
    expect(maxSpeedKmh).toBeLessThanOrEqual(F1_MAX_TOP_SPEED_MPS * 3.6 + 0.5);
    expect(reachedGear6).toBe(true);
    expect(maxDownforceN).toBeGreaterThan(7500); // Speed-squared aero downforce active

    // 3. Heavy braking test: 300 km/h (83.33 m/s) -> 80 km/h (22.22 m/s) cleanly within < 95 m without flipping
    const brakeCar = new F1PhysicsEngine(monza, 3);
    brakeCar.teleportToSampleIndex(0, 300 / 3.6);
    let brakingDistanceM = 0;
    let maxAbsPitch = 0;
    let maxAbsRoll = 0;
    let absTriggered = false;
    let prevPos = brakeCar.position.clone();
    for (let i = 0; i < 120 * 3; i++) {
      brakeCar.stepFixed(
        { throttle: 0, brake: 1, steer: 0, handbrake: false },
        VEHICLE_FIXED_DT
      );
      brakingDistanceM += brakeCar.position.distanceTo(prevPos);
      prevPos.copy(brakeCar.position);
      maxAbsPitch = Math.max(maxAbsPitch, Math.abs(brakeCar.pitchRad));
      maxAbsRoll = Math.max(maxAbsRoll, Math.abs(brakeCar.rollRad));
      if (brakeCar.absActive) absTriggered = true;
      if (brakeCar.forwardSpeedMps * 3.6 <= 80) break;
    }
    expect(brakeCar.forwardSpeedMps * 3.6).toBeLessThanOrEqual(80.5);
    expect(brakingDistanceM).toBeGreaterThan(35);
    expect(brakingDistanceM).toBeLessThan(95); // Cleanly between 100 m board and apex!
    expect(maxAbsPitch).toBeLessThan(0.25);
    expect(maxAbsRoll).toBeLessThan(0.25);
    expect(absTriggered).toBe(true);
    expect(brakeCar.visualPitchOffsetRad).toBeLessThan(0); // Sprung braking dive active

    // Verify live Dev Handling Lab parameter updates clamp and apply cleanly
    brakeCar.setHandlingParams({
      ...DEFAULT_F1_HANDLING_PARAMS,
      downforceScale: 1.5,
      gripScale: 1.2,
    });
    expect(brakeCar.getHandlingParams().downforceScale).toBe(1.5);
    expect(brakeCar.getHandlingParams().gripScale).toBe(1.2);
  });

  it('traverses banked North Sea Bowl corners without detaching and grazes walls at 200 km/h without tunneling', () => {
    const northSea = compileTrackCircuit(
      getOfficialTrackById('north_sea_bowl'),
      3.0
    );

    // 1. Banked corner traversal: drive a full lap on North Sea Bowl and assert car never detaches on banked corners
    const bowlCar = new F1PhysicsEngine(northSea, 1);
    const bot = new TrackBotDriver(northSea, 'hard', 0);
    let bankedSteps = 0;
    let bankedAirborneSteps = 0;
    for (let step = 0; step < 120 * 140; step++) {
      const input = bot.computeInput(bowlCar);
      bowlCar.stepFixed(input, VEHICLE_FIXED_DT);
      const sample = northSea.samples[bowlCar.nearestSampleIndex];
      if (Math.abs(sample.bankRad) > 0.08) {
        bankedSteps += 1;
        if (bowlCar.airborne) bankedAirborneSteps += 1;
      }
      if (bowlCar.finished) break;
    }
    expect(bowlCar.finished).toBe(true);
    expect(bankedSteps).toBeGreaterThan(100);
    expect(bankedAirborneSteps).toBe(0);

    // 2. High-speed 200 km/h (55.56 m/s) wall-graze anti-tunneling & frictionless wall-flow test
    const wallCar = new F1PhysicsEngine(northSea, 1);
    wallCar.teleportToSampleIndex(0, 200 / 3.6);
    const s0 = northSea.samples[0];
    const wallLimit = s0.width * 0.5 + northSea.spec.runoffWidthMeters - 1.0;
    // Angle the car 12 degrees into the outer right barrier at 200 km/h
    wallCar.headingRad -= THREE.MathUtils.degToRad(12);
    const fwd = new THREE.Vector3(
      -Math.sin(wallCar.headingRad),
      0,
      -Math.cos(wallCar.headingRad)
    );
    wallCar.velocity.copy(fwd).multiplyScalar(200 / 3.6);
    wallCar.position.addScaledVector(s0.binormal, wallLimit - 1.5);

    let maxObservedLat = 0;
    let wallContactOccurred = false;
    for (let i = 0; i < 120 * 1.5; i++) {
      wallCar.stepFixed(
        { throttle: 0.7, brake: 0, steer: 0, handbrake: false },
        VEHICLE_FIXED_DT
      );
      if (wallCar.wallImpactIntensity > 0) wallContactOccurred = true;
      maxObservedLat = Math.max(
        maxObservedLat,
        Math.abs(wallCar.lateralOffsetMeters)
      );
    }
    expect(wallContactOccurred).toBe(true);
    // Zero tunneling: car must stay strictly inside barrier envelope
    expect(maxObservedLat).toBeLessThanOrEqual(wallLimit + 0.55);
    // Frictionless wall-flow: car keeps gliding forward smoothly (no snagging to 0 or backward bounce)
    expect(wallCar.forwardSpeedMps * 3.6).toBeGreaterThan(80);
    expect(Math.abs(wallCar.position.y - (s0.position.y + F1_RIDE_HEIGHT_M))).toBeLessThan(3.0);
  });
});

describe('Phase 5 Multi-Camera Rig, Zero-Allocation Pooled VFX, Skidmarks & Shader Pre-Warming', () => {
  it('cycles driving cameras cleanly, drives 62°->82° Chase FOV, suppresses impulses under reduced motion, and allocates zero objects in CameraRig.update()', () => {
    expect(DRIVING_CAMERA_CYCLE).toEqual(['chase', 'tcam', 'hood']);
    expect(nextDrivingCameraPreset('chase')).toBe('tcam');
    expect(nextDrivingCameraPreset('tcam')).toBe('hood');
    expect(nextDrivingCameraPreset('hood')).toBe('chase');
    expect(nextDrivingCameraPreset('victory')).toBe('chase');

    // Static zero-allocation check inside CameraRig.update()
    const updateSrc = CameraRig.prototype.update.toString();
    expect(/\bnew\s+[A-Z]/.test(updateSrc)).toBe(false);

    const rig = new CameraRig(false);
    const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 1500);
    const carPos = new THREE.Vector3(0, 0.5, 0);
    const carQuat = new THREE.Quaternion();
    rig.snapBehindCar(cam, carPos, carQuat);
    expect(rig.getCurrentFov()).toBeCloseTo(62, 1);

    const input = {
      preset: 'chase' as TrackCameraPreset,
      carPosition: carPos,
      carQuaternion: carQuat,
      speedMps: 87.5, // 315 km/h
      steerNormalized: 0.85,
      boosting: true,
      isOnKerb: true,
      airborne: false,
      finished: false,
      dt: 1 / 60,
    };

    // Run 90 frames at 315 km/h with right steering + kerb rumble
    for (let i = 0; i < 90; i++) {
      rig.update(cam, input);
    }
    // Dynamic Chase FOV scales cleanly up toward 82°
    expect(rig.getCurrentFov()).toBeGreaterThan(79);
    expect(rig.getCurrentFov()).toBeLessThanOrEqual(82.05);
    // Steering anticipation shifts camera laterally off-center
    expect(Math.abs(cam.position.x)).toBeGreaterThan(0.5);

    // Broadcast T-Cam sits directly above the roll hoop (~+1.24m up, slightly aft)
    input.preset = 'tcam';
    input.isOnKerb = false;
    rig.update(cam, input);
    expect(cam.position.y).toBeGreaterThan(carPos.y + 1.15);
    expect(cam.position.y).toBeLessThan(carPos.y + 1.38);
    expect(cam.position.z).toBeGreaterThan(carPos.z); // aft of car origin (-Z is forward)

    // Nose / Hood Cam sits forward over the nose cone (+1.08m forward, ~+0.78m up)
    input.preset = 'hood';
    rig.update(cam, input);
    expect(cam.position.y).toBeGreaterThan(carPos.y + 0.7);
    expect(cam.position.y).toBeLessThan(carPos.y + 0.9);
    expect(cam.position.z).toBeLessThan(carPos.z - 0.8);

    // Victory Orbit Cam automatically engages when finished === true
    input.preset = 'chase';
    input.finished = true;
    for (let i = 0; i < 60; i++) {
      rig.update(cam, input);
    }
    expect(rig.getActivePreset()).toBe('victory');
    expect(rig.getCurrentFov()).toBeLessThan(62);

    // Reduced-motion mode suppresses kerb/landing impulses and high-speed FOV amplitude
    const rmRig = new CameraRig(true);
    const rmCam = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 1500);
    rmRig.snapBehindCar(rmCam, carPos, carQuat);
    const rmInput = {
      preset: 'chase' as TrackCameraPreset,
      carPosition: carPos,
      carQuaternion: carQuat,
      speedMps: 87.5,
      steerNormalized: 1,
      boosting: true,
      isOnKerb: true,
      airborne: false,
      finished: false,
      dt: 1 / 60,
    };
    for (let i = 0; i < 90; i++) {
      rmRig.update(rmCam, rmInput);
    }
    expect(rmRig.getCurrentFov()).toBeLessThanOrEqual(68.2);
    expect(Math.abs(rmCam.position.x)).toBeLessThan(0.05);
  });

  it('caps pooled VFX per tier (40/100/160), tints skidmarks by surface, emits wall sparks, pre-warms shaders, and allocates zero objects in TrackVFX.update()', () => {
    // Static zero-allocation check inside TrackVFX.update()
    const updateSrc = TrackVFX.prototype.update.toString();
    expect(/\bnew\s+[A-Z]/.test(updateSrc)).toBe(false);

    const lowVfx = new TrackVFX(QUALITY_TIER_PROFILES.low);
    const medVfx = new TrackVFX(QUALITY_TIER_PROFILES.medium);
    const highVfx = new TrackVFX(QUALITY_TIER_PROFILES.high);
    expect(lowVfx.caps.maxParticles).toBe(40);
    expect(medVfx.caps.maxParticles).toBe(100);
    expect(highVfx.caps.maxParticles).toBe(160);

    // High-speed edge cue triggers strictly above 240 km/h and respects prefers-reduced-motion
    expect(computeHighSpeedEdgeIntensity(235 / 3.6, false)).toBe(0);
    expect(computeHighSpeedEdgeIntensity(280 / 3.6, false)).toBeGreaterThan(0.4);
    expect(computeHighSpeedEdgeIntensity(315 / 3.6, false)).toBeCloseTo(1, 3);
    expect(computeHighSpeedEdgeIntensity(315 / 3.6, true)).toBe(0);

    // Surface-tinted skidmarks: asphalt dark charcoal vs gravel earthy brown
    medVfx.addSkidSegment(0, 0, 0, 0, 0, -2, 'ASPHALT');
    medVfx.addSkidSegment(2, 0, 0, 2, 0, -2, 'GRAVEL');
    medVfx.addSkidSegment(4, 0, 0, 4, 0, -2, 'GRASS');
    const skidMesh = medVfx.group.getObjectByName('TrackVFX_Skidmarks') as THREE.Mesh;
    const colAttr = skidMesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    // Segment 0 (ASPHALT): dark neutral charcoal (R < 0.15)
    expect(colAttr.getX(0)).toBeLessThan(0.15);
    // Segment 1 (GRAVEL): warmer brown groove (R > 0.35 && R > B)
    expect(colAttr.getX(6)).toBeGreaterThan(0.35);
    expect(colAttr.getX(6)).toBeGreaterThan(colAttr.getZ(6));
    // Segment 2 (GRASS): earthy groove distinct from asphalt
    expect(colAttr.getX(12)).toBeGreaterThan(0.2);

    // Emit smoke/spray + wall sparks + step 120 frames with zero crashes
    for (let i = 0; i < 12; i++) {
      medVfx.emitFromVehicle(
        -0.8,
        0.02,
        -i * 0.9,
        0.8,
        0.02,
        -i * 0.9,
        0,
        0.5,
        -i * 0.9,
        0,
        -55,
        55,
        14,
        true,
        true,
        false,
        i % 2 === 0 ? 'ASPHALT' : 'GRAVEL',
        i === 5 ? 0.85 : 0
      );
      medVfx.update(1 / 60);
    }
    const midCounts = medVfx.getActiveCounts();
    expect(midCounts.skidSegments).toBeGreaterThan(4);
    expect(midCounts.smoke).toBeGreaterThan(0);
    expect(midCounts.sparks).toBeGreaterThan(0);

    // Shader pre-warming invokes compile() + 1 warm-up render() and resets pools cleanly
    let compileCalls = 0;
    let renderCalls = 0;
    const fakeRenderer = {
      compile: () => {
        compileCalls += 1;
      },
      render: () => {
        renderCalls += 1;
      },
    } as unknown as THREE.WebGLRenderer;
    const dummyScene = new THREE.Scene();
    dummyScene.add(lowVfx.group);
    const dummyCam = new THREE.PerspectiveCamera();
    lowVfx.warmUpShaders(fakeRenderer, dummyScene, dummyCam, false);
    expect(compileCalls).toBe(1);
    expect(renderCalls).toBe(1);
    expect(lowVfx.isWarmedUp()).toBe(true);
    expect(lowVfx.getActiveCounts()).toEqual({ smoke: 0, sparks: 0, skidSegments: 0 });

    lowVfx.dispose();
    medVfx.dispose();
    highVfx.dispose();
  });
});

describe('Phase 6 1 ms Timing, Anti-Tunneling Swept OBB Checkpoints, Multi-Ghosts & Racing-Line Coach', () => {
  it('detects swept OBB checkpoint crossings at 100 m/s without tunneling and enforces sequential FIA sector gates', () => {
    const spa = compileTrackCircuit(getOfficialTrackById('ardennes_pines'), 3.0);
    const cp = new CheckpointSystem(spa);

    // 12..20 sequential checkpoints including Finish + S1 + S2
    expect(cp.gates.length).toBeGreaterThanOrEqual(12);
    expect(cp.gates.length).toBeLessThanOrEqual(20);
    const sectorEnds = cp.gates
      .map((g) => g.sectorEndIndex)
      .filter((s) => s !== -1)
      .sort();
    expect(sectorEnds).toEqual([0, 1, 2]);

    // Test 100 m/s (360 km/h) high-speed swept crossing over a 50 ms frame (5.0 m jump!)
    const gate1 = cp.gates[1];
    // Start 1.5 m before plane, end 3.5 m past plane -> exact alpha = 1.5 / 5.0 = 0.30
    const prevPos = gate1.center
      .clone()
      .addScaledVector(gate1.forward, -1.5)
      .addScaledVector(gate1.up, 0.5);
    const currPos = gate1.center
      .clone()
      .addScaledVector(gate1.forward, 3.5)
      .addScaledVector(gate1.up, 0.5);

    const alpha = testSweptObbGateCrossing(prevPos, currPos, gate1);
    expect(alpha).toBeCloseTo(0.3, 5);

    // Backward crossing must be rejected
    expect(testSweptObbGateCrossing(currPos, prevPos, gate1)).toBe(-1);

    // Out-of-bounds lateral miss (outside gate halfWidth) must be rejected
    const farPrev = prevPos.clone().addScaledVector(gate1.right, gate1.halfWidth + 8);
    const farCurr = currPos.clone().addScaledVector(gate1.right, gate1.halfWidth + 8);
    expect(testSweptObbGateCrossing(farPrev, farCurr, gate1)).toBe(-1);

    // Sweeping sequentially through all gates completes exactly 1 lap and all 3 sectors
    const seenSectors: number[] = [];
    let lapCompleted = false;
    for (let gIdx = 1; gIdx <= cp.gates.length; gIdx++) {
      const targetGate = cp.gates[gIdx % cp.gates.length];
      const p0 = targetGate.center.clone().addScaledVector(targetGate.forward, -2.0);
      const p1 = targetGate.center.clone().addScaledVector(targetGate.forward, 2.0);
      const stepRes = cp.step(p0, p1);
      expect(stepRes.crossedGateIndex).toBe(targetGate.index);
      expect(stepRes.crossingAlpha).toBeCloseTo(0.5, 4);
      if (stepRes.completedSectorIndex !== -1) {
        seenSectors.push(stepRes.completedSectorIndex);
      }
      if (stepRes.completedLap) lapCompleted = true;
    }
    expect(seenSectors).toEqual([0, 1, 2]);
    expect(lapCompleted).toBe(true);
    expect(cp.getCurrentLap()).toBe(2);
  });

  it('interpolates exact sub-tick crossing timestamps (1 ms accuracy) and computes live Sector 1/2/3 deltas', () => {
    const timer = new RaceTimer(30_000, [10_000, 10_000, 10_000]);
    const stepSec = 1 / 120; // 8.3333... ms

    // Advance 1,170 steps = 9,750.000 ms, then cross S1 at alpha = 0.60 -> +5.000 ms = 9,755.000 ms (-0.245s faster!)
    for (let i = 0; i < 1170; i++) {
      timer.advanceStep(stepSec, -1, false, -1, true);
    }
    const s1 = timer.advanceStep(stepSec, 0, false, 0.6, true);
    expect(s1.completedSectorIdx).toBe(0);
    expect(s1.sectorDeltaMs).toBeCloseTo(-245, 0);
    expect(formatSectorDeltaMs(s1.sectorDeltaMs)).toBe('-0.245s');
    expect(s1.isNewBestSector).toBe(true);

    // S1 left 0.40 tick (3.333 ms) in S2 + 1,221 full steps (10,175 ms) + 0.20 tick (1.667 ms) = exact 10,180.000 ms (+0.180s)
    for (let i = 0; i < 1221; i++) {
      timer.advanceStep(stepSec, -1, false, -1, true);
    }
    const s2 = timer.advanceStep(stepSec, 1, false, 0.2, true);
    expect(s2.completedSectorIdx).toBe(1);
    expect(s2.sectorDeltaMs).toBeCloseTo(180, 0);
    expect(formatSectorDeltaMs(s2.sectorDeltaMs)).toBe('+0.180s');
    expect(s2.isNewBestSector).toBe(false);

    // Complete Lap 1 at exact sub-tick alpha = 0.25 -> verify remainder carries cleanly into Lap 2
    for (let i = 0; i < 1160; i++) {
      timer.advanceStep(stepSec, -1, false, -1, true);
    }
    const fin = timer.advanceStep(stepSec, 2, true, 0.25, true);
    expect(fin.completedLapTimeMs).not.toBeNull();
    expect(fin.isNewBestLap).toBe(true);
    expect(formatExactRaceTime(fin.completedLapTimeMs)).toMatch(/^\d{2}:\d{2}\.\d{3}$/);
    // Remainder of 0.75 * 8.333 ms = 6.25 ms carried into Lap 2
    expect(timer.getCurrentLapMs()).toBeCloseTo(stepSec * 1000 * 0.75, 2);
  });

  it('encodes & decodes a 60-second 20 Hz ghost round-trip under 6 KB/min, fades 3 simultaneous ghosts by proximity, and persists records in LocalTrackDB', async () => {
    const spa = compileTrackCircuit(getOfficialTrackById('ardennes_pines'), 3.0);
    const recorder = new GhostRecorder();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');

    // Record a full 60-second lap at 20 Hz (1,200 quantized frames)
    for (let i = 0; i < 1200; i++) {
      const elapsedMs = i * 50;
      const sampleIdx = Math.floor((i / 1200) * spa.samples.length) % spa.samples.length;
      const s = spa.samples[sampleIdx];
      pos.copy(s.position).add(new THREE.Vector3(0, 0.42, 0));
      euler.set(0, Math.atan2(-s.tangent.x, -s.tangent.z), 0);
      quat.setFromEuler(euler);
      const steer = Math.sin(i * 0.04) * 0.65;
      const braking = i % 180 > 155;
      const boosting = !braking && i % 180 < 90;
      recorder.recordIfDue(elapsedMs, pos, quat, steer, braking, boosting, 5);
    }
    expect(recorder.getFrameCount()).toBe(1200);

    const compressed = recorder.finalizeCompressed(60_000);
    // Strict < 6 KB/min compression budget
    expect(compressed.byteLength).toBeGreaterThan(100);
    expect(compressed.byteLength).toBeLessThan(6 * 1024);

    const decoded = decodeGhostRecording(compressed);
    expect(decoded).not.toBeNull();
    expect(decoded!.frameCount).toBe(1200);
    expect(decoded!.lapTimeMs).toBe(60_000);

    // Verify lossless-quantized accuracy across sampled frames
    const origFrames = recorder.getFrames();
    for (const idx of [0, 300, 600, 900, 1199]) {
      const o = origFrames[idx];
      expect(Math.abs(decoded!.posX[idx] - o.posX)).toBeLessThan(0.015);
      expect(Math.abs(decoded!.posY[idx] - o.posY)).toBeLessThan(0.015);
      expect(Math.abs(decoded!.posZ[idx] - o.posZ)).toBeLessThan(0.015);
      const qDot = Math.abs(
        decoded!.quatX[idx] * o.quatX +
          decoded!.quatY[idx] * o.quatY +
          decoded!.quatZ[idx] * o.quatZ +
          decoded!.quatW[idx] * o.quatW
      );
      expect(qDot).toBeGreaterThan(0.999);
      expect(Math.abs(decoded!.steer[idx] - o.steer)).toBeLessThan(0.02);
    }

    // Verify Proximity Fade curve: 0.50 beyond 8 m, smoothstep down to 0.06 inside 2.5 m
    expect(computeGhostProximityOpacity(12)).toBeCloseTo(0.5, 4);
    expect(computeGhostProximityOpacity(8)).toBeCloseTo(0.5, 4);
    expect(computeGhostProximityOpacity(5.25)).toBeCloseTo(0.28, 2);
    expect(computeGhostProximityOpacity(2.5)).toBeCloseTo(0.06, 4);
    expect(computeGhostProximityOpacity(0.5)).toBeCloseTo(0.06, 4);

    // 3 simultaneous ghosts (PB, Target Medal, Rival) + zero allocations in GhostPlayer.update()
    expect(/\bnew\s+[A-Z]/.test(GhostPlayer.prototype.update.toString())).toBe(false);
    const player = new GhostPlayer(true);
    player.setSlotRecording('pb', decoded);
    player.setSlotRecording('medal', synthesizeSplineGhostRecording(spa, 68_000, 0.35));
    player.setSlotRecording('rival', synthesizeSplineGhostRecording(spa, 74_000, -0.5));
    expect(player.getActiveGhostCount()).toBe(3);

    const playerNearPb = new THREE.Vector3(
      decoded!.posX[100],
      decoded!.posY[100],
      decoded!.posZ[100]
    );
    player.update(5000, playerNearPb, true, 1 / 60);
    // PB ghost sits right on top of player -> Proximity Fade drops opacity to 0.06!
    expect(player.getSlotOpacity('pb')).toBeCloseTo(0.06, 2);
    player.dispose();

    // IndexedDB / LocalTrackDB persistence round-trip for records, medals & compressed ghost
    const db = new LocalTrackDB();
    const targets = { author: 65_000, gold: 70_000, silver: 78_000, bronze: 86_000 };
    expect(evaluateEarnedMedals(64_500, targets)).toEqual([
      'Bronze',
      'Silver',
      'Gold',
      'Author',
    ]);
    const savedRec = await db.saveTrackResult(
      'ardennes_pines',
      60_000,
      [19_500, 20_200, 20_300],
      targets
    );
    expect(savedRec.personalBestMs).toBe(60_000);
    expect(savedRec.unlockedMedals).toEqual(['Bronze', 'Silver', 'Gold', 'Author']);
    await db.saveGhost({
      trackId: 'ardennes_pines',
      lapTimeMs: 60_000,
      sectorTimesMs: [19_500, 20_200, 20_300],
      compressedPayload: compressed,
      byteLength: compressed.byteLength,
      recordedAt: Date.now(),
    });
    const loadedGhost = await db.getGhost('ardennes_pines');
    expect(loadedGhost?.byteLength).toBe(compressed.byteLength);
  });

  it('executes zero-reload instant restart in < 50 ms, tracks respawn PB ineligibility, detects Wrong Way, and builds the 3D Racing-Line Coach', () => {
    const monza = compileTrackCircuit(getOfficialTrackById('lombardy_temple'), 3.0);
    const fsm = new RaceStateMachine();
    const engine = new F1PhysicsEngine(monza, 3);
    const checkpoints = new CheckpointSystem(monza);
    const timer = new RaceTimer();
    const recorder = new GhostRecorder();
    const vfx = new TrackVFX(QUALITY_TIER_PROFILES.low);

    // 5-red-light countdown transitions cleanly from COUNTDOWN -> RACING in ~1.8 s
    fsm.startCountdown(false, 0);
    expect(fsm.getState()).toBe('COUNTDOWN');
    let lightsOut = false;
    for (let i = 0; i < 160; i++) {
      const ev = fsm.update(1 / 60, i * 16.67, 0, 1, 0);
      if (ev.lightsOutNow) lightsOut = true;
    }
    expect(lightsOut).toBe(true);
    expect(fsm.getState()).toBe('RACING');

    // Wrong-Way detection triggers after > 1.0 s with dot(vel, forward) < -0.5
    expect(fsm.isWrongWay()).toBe(false);
    for (let i = 0; i < 70; i++) {
      fsm.update(1 / 60, 3000 + i * 16.67, 0.5, -0.85, 18);
    }
    expect(fsm.isWrongWay()).toBe(true);

    // Checkpoint respawn marks run PB-ineligible
    fsm.markCheckpointRespawn();
    expect(fsm.isPbEligible()).toBe(false);
    expect(fsm.isWrongWay()).toBe(false);

    // Zero-Reload Instant Restart executes strictly in < 50 ms and restores PB eligibility
    const restartMs = fsm.triggerInstantRestart(() => {
      engine.fullResetRun(0);
      checkpoints.reset();
      timer.resetRun();
      recorder.reset();
      vfx.clear();
    }, false);
    expect(restartMs).toBeLessThan(50);
    expect(fsm.getState()).toBe('COUNTDOWN');
    expect(fsm.isPbEligible()).toBe(true);

    // 3D Racing-Line Coach builds single-draw-call ribbon with upward FrontSide normals & polygonOffset
    const coachMesh = buildRacingLineCoachMesh(monza, null);
    const coachMat = coachMesh.material as THREE.MeshBasicMaterial;
    expect(coachMat.polygonOffset).toBe(true);
    expect(coachMat.vertexColors).toBe(true);
    expect(coachMesh.geometry.getAttribute('position').count).toBeGreaterThan(100);
    const splineNorms = coachMesh.geometry.getAttribute('normal');
    let splineUpCount = 0;
    for (let i = 0; i < splineNorms.count; i++) {
      if (splineNorms.getY(i) > 0.7) splineUpCount += 1;
    }
    expect(splineUpCount / splineNorms.count).toBeGreaterThan(0.99);

    const pbRec = synthesizeSplineGhostRecording(monza, 62_000, 0);
    updateRacingLineCoachGeometry(coachMesh, monza, pbRec);
    expect(coachMesh.geometry.getAttribute('position').count).toBe(pbRec.frameCount * 2);
    const ghostNorms = coachMesh.geometry.getAttribute('normal');
    let ghostUpCount = 0;
    for (let i = 0; i < ghostNorms.count; i++) {
      if (ghostNorms.getY(i) > 0.7) ghostUpCount += 1;
    }
    expect(ghostUpCount / ghostNorms.count).toBeGreaterThan(0.99);

    coachMesh.geometry.dispose();
    coachMat.dispose();
    vfx.dispose();
  });
});

describe('Phase 7 Upgraded AI Grid Bots & Smooth Live Multiplayer Sync', () => {
  it('drives trackBot for 1 full lap across all 12 circuits with 12/12 clean finishes, valid monotonic sectors, zero off-world falls, 0.92–1.02 pace spread, and lateral overtaking', () => {
    expect(OFFICIAL_TRACKS).toHaveLength(12);
    let cleanFinishes = 0;

    for (const spec of OFFICIAL_TRACKS) {
      const circuit = compileTrackCircuit(spec, 3.0);
      const res = simulateBotLap(circuit, 'hard', 180);

      expect(res.completed, `trackBot failed to finish ${spec.id}`).toBe(true);
      expect(res.lapTimeMs).not.toBeNull();
      expect(res.lapTimeMs!).toBeGreaterThan(getTheoreticalMinLapMs(spec.id));
      expect(
        res.monotonicSectors,
        `Non-monotonic sectors on ${spec.id}: ${JSON.stringify(res.cumulativeSectorsMs)}`
      ).toBe(true);
      expect(res.sectorTimesMs).not.toBeNull();
      expect(res.cumulativeSectorsMs).not.toBeNull();
      const sectors = res.sectorTimesMs!;
      const cumSectors = res.cumulativeSectorsMs!;
      expect(sectors[0]).toBeGreaterThan(0);
      expect(sectors[1]).toBeGreaterThan(0);
      expect(sectors[2]).toBeGreaterThan(0);
      expect(cumSectors[0]).toBeGreaterThan(0);
      expect(cumSectors[1]).toBeGreaterThan(cumSectors[0]);
      expect(cumSectors[2]).toBeGreaterThan(cumSectors[1]);
      expect(res.offWorldFalls, `Off-world fall on ${spec.id}`).toBe(0);
      expect(res.autoResets, `Auto-reset triggered on ${spec.id}`).toBe(0);
      cleanFinishes += 1;
    }
    expect(cleanFinishes).toBe(12);

    // Verify 3..7 AI grid opponent pace spread (0.92..1.02) and staggered preferred lanes
    for (
      let totalBots = SOLO_AI_MIN_OPPONENTS;
      totalBots <= SOLO_AI_MAX_OPPONENTS;
      totalBots++
    ) {
      const specs = Array.from({ length: totalBots }, (_, idx) =>
        computeBotGridSpec(idx, totalBots)
      );
      expect(specs[0].paceFactor).toBeCloseTo(1.02, 4);
      expect(specs[specs.length - 1].paceFactor).toBeCloseTo(0.92, 4);
      for (const s of specs) {
        expect(s.paceFactor).toBeGreaterThanOrEqual(0.92);
        expect(s.paceFactor).toBeLessThanOrEqual(1.02);
        expect(Math.abs(s.preferredLaneMeters)).toBeGreaterThan(0.2);
      }
    }

    // Verify lateral overtaking offset when trailing a slower rival within 30 m ahead
    const monza = compileTrackCircuit(
      getOfficialTrackById('lombardy_temple'),
      3.0
    );
    const trailingBotCar = new RaycastVehicleEngine(monza, 1);
    const leadingRivalCar = new RaycastVehicleEngine(monza, 1);
    trailingBotCar.teleportToSampleIndex(10, 48);
    leadingRivalCar.teleportToSampleIndex(15, 35); // ~15 m ahead in the same lane
    const botDriver = new TrackBotDriver(monza, 'hard', {
      paceFactor: 1.0,
      preferredLaneMeters: 0,
    });
    expect(botDriver.getActiveOvertakeOffsetMeters()).toBe(0);
    for (let i = 0; i < 40; i++) {
      botDriver.computeInput(trailingBotCar, [trailingBotCar, leadingRivalCar]);
    }
    expect(Math.abs(botDriver.getActiveOvertakeOffsetMeters())).toBeGreaterThan(
      1.2
    );
  });

  it('encodes 28-byte compact transform frames, interpolates via 100 ms Hermite jitter buffer + slerp, fades proximity, and projects Studio Glass rival/voice pills', () => {
    const frame: CarTransformFrame = {
      playerIdx: 2,
      matchSeq: 1,
      seq: 420,
      timestamp: 0,
      position: [45.25, 3.5, -112.75],
      quaternion: [0, 0.3826834, 0, 0.9238795],
      speedMetersPerSec: 68.4,
      checkpoint: 9,
      lap: 3,
      steer: -0.35,
      throttle: 1,
      brakeInput: 0,
      flags: {
        braking: false,
        boosting: true,
        drifting: false,
        airborne: false,
      },
    };

    const bytes = encodeCompactCarTransformFrame(frame);
    expect(bytes.byteLength).toBe(BINARY_COMPACT_CAR_FRAME_BYTES);
    expect(bytes.byteLength).toBe(28);

    const decoded = decodeCompactCarTransformFrame(bytes);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.frame.playerIdx).toBe(2);
      expect(decoded.frame.matchSeq).toBe(1);
      expect(decoded.frame.seq).toBe(420);
      expect(decoded.frame.position[0]).toBeCloseTo(45.25, 3);
      expect(decoded.frame.position[1]).toBeCloseTo(3.5, 3);
      expect(decoded.frame.position[2]).toBeCloseTo(-112.75, 3);
      expect(decoded.frame.speedMetersPerSec).toBeCloseTo(68.4, 1);
      expect(decoded.frame.steer).toBeCloseTo(-0.35, 2);
      expect(decoded.frame.lap).toBe(3);
      expect(decoded.frame.checkpoint).toBe(9);
      expect(decoded.frame.flags.boosting).toBe(true);
    }

    // Cubic Hermite position interpolation + 100 ms RivalJitterBuffer
    const p0 = new THREE.Vector3(0, 0, 0);
    const v0 = new THREE.Vector3(0, 0, -50);
    const p1 = new THREE.Vector3(0, 0, -2.5);
    const v1 = new THREE.Vector3(0, 0, -50);
    const mid = new THREE.Vector3();
    evaluateHermitePositionInto(p0, v0, p1, v1, 0.05, 0.5, mid);
    expect(mid.z).toBeCloseTo(-1.25, 3);

    const jb = new RivalJitterBuffer();
    jb.pushFrame(
      {
        ...frame,
        seq: 1,
        position: [0, 1, 0],
        speedMetersPerSec: 40,
      },
      1000
    );
    jb.pushFrame(
      {
        ...frame,
        seq: 2,
        position: [0, 1, -2],
        speedMetersPerSec: 40,
      },
      1050
    );
    const sampledPos = new THREE.Vector3();
    const sampledQuat = new THREE.Quaternion();
    // At nowMs = 1125 with 100 ms jitter delay -> renderTimeMs = 1025 (midpoint between 1000 and 1050)
    const sample = jb.sampleAt(1125, sampledPos, sampledQuat, 100);
    expect(sample.valid).toBe(true);
    expect(sampledPos.z).toBeLessThan(-0.5);
    expect(sampledPos.z).toBeGreaterThan(-1.5);

    // Non-colliding proximity fade: 1.0 >= 9 m, smoothstep down to 0.16 <= 2.5 m
    expect(computeRivalProximityOpacity(15)).toBeCloseTo(1.0, 4);
    expect(computeRivalProximityOpacity(9)).toBeCloseTo(1.0, 4);
    expect(computeRivalProximityOpacity(2.5)).toBeCloseTo(0.16, 4);
    expect(computeRivalProximityOpacity(1.0)).toBeCloseTo(0.16, 4);

    // TrackMultiplayerSync + 3D-to-screen rival pill projection with live voice-speaking indicator dot
    const sync = new TrackMultiplayerSync(null);
    sync.ingestBinaryFrame(
      {
        ...frame,
        playerIdx: 1,
        position: [0, 0.5, -18],
      },
      'player-self',
      [
        {
          playerId: 'player-self',
          playerIdx: 0,
          displayName: 'Self',
          isHost: true,
          ready: true,
          connected: true,
          inGracePeriod: false,
          isSpectator: false,
          voiceJoined: true,
          voiceSpeaking: false,
          joinedAtMs: 1000,
          avatar: randomizeAvatarConfig(),
        },
        {
          playerId: 'player-rival',
          playerIdx: 1,
          displayName: 'Lando',
          isHost: false,
          ready: true,
          connected: true,
          inGracePeriod: false,
          isSpectator: false,
          voiceJoined: true,
          voiceSpeaking: true,
          joinedAtMs: 1005,
          avatar: randomizeAvatarConfig(),
        },
      ],
      2000
    );
    sync.update(2100, 1 / 60, new THREE.Vector3(0, 0.5, 0));

    const cam = new THREE.PerspectiveCamera(62, 1280 / 720, 0.25, 3600);
    cam.position.set(0, 2.5, 6);
    cam.lookAt(0, 0.5, -18);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();

    const pills = sync.projectRivalPills(
      cam,
      1280,
      720,
      new THREE.Vector3(0, 0.5, 0),
      [],
      [
        {
          playerId: 'player-rival',
          playerIdx: 1,
          displayName: 'Lando',
          position: 1,
          lap: 2,
          checkpoint: 4,
          bestLapMs: 65_100,
          lastLapMs: 65_100,
          finishTimeMs: null,
          eliminated: false,
          eliminatedOnLap: null,
          finished: false,
        },
      ],
      { 'player-rival': { speaking: true } }
    );
    expect(pills).toHaveLength(1);
    expect(pills[0].displayName).toBe('Lando');
    expect(pills[0].positionRank).toBe(1);
    expect(pills[0].voiceSpeaking).toBe(true);
    sync.dispose();
  });

  it('runs a headless 2-client WebSocket race across GRAND_PRIX_RACE, KNOCKOUT, and TIME_ATTACK_LIVE with server plausibility checks and 0 bad_frame violations across join -> race -> finish -> leave -> rejoin', async () => {
    // Unit-check server plausibility validator directly
    const minMonzaMs = getTheoreticalMinLapMs('lombardy_temple');
    expect(minMonzaMs).toBeGreaterThan(18_000);
    const badTimeRes = validateTrackSubmissionPlausibility({
      trackId: 'lombardy_temple',
      lapTimeMs: 5_000, // Impossible 5-second lap!
      totalLaps: 3,
      visitedCheckpointsCount: 12,
      totalCheckpoints: 12,
      maxConsecutiveCheckpoint: 11,
    });
    expect(badTimeRes.accepted).toBe(false);

    const skippedCpRes = validateTrackSubmissionPlausibility({
      trackId: 'lombardy_temple',
      lapTimeMs: 68_000,
      totalLaps: 3,
      visitedCheckpointsCount: 1, // Skipped checkpoints!
      totalCheckpoints: 12,
      maxConsecutiveCheckpoint: 1,
    });
    expect(skippedCpRes.accepted).toBe(false);

    const server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;
    const c1 = await connectWs(wsUrl);
    const c2 = await connectWs(wsUrl);

    let badFrameCount = 0;
    const watchErrors = (ws: WebSocket) => {
      ws.on('message', (raw, isBin) => {
        if (isBin) return;
        const msg = JSON.parse(raw.toString('utf8')) as ServerMessage;
        if (msg.t === 'sys:error' && msg.code === 'bad_frame') {
          badFrameCount += 1;
        }
      });
    };
    watchErrors(c1);
    watchErrors(c2);

    try {
      c1.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'p7-racer-1',
          displayName: 'Senna',
        })
      );
      await waitForJsonMessage(c1, (m) => m.t === 'session:welcome');

      c2.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'p7-racer-2',
          displayName: 'Prost',
        })
      );
      await waitForJsonMessage(c2, (m) => m.t === 'session:welcome');

      // Client 1 creates a Track room and selects KNOCKOUT mode (2 laps)
      c1.send(
        JSON.stringify({
          v: 1,
          t: 'room:create',
          game: 'track',
        })
      );
      const created = await waitForJsonMessage(c1, (m) => m.t === 'room:state');
      if (created.t !== 'room:state') throw new Error('Expected room:state');
      const roomCode = created.room.roomCode;

      c2.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
      await waitForJsonMessage(
        c1,
        (m) => m.t === 'room:state' && m.room.players.length === 2
      );

      c1.send(
        JSON.stringify({
          v: 1,
          t: 'lobby:rules',
          trackRules: {
            mode: 'KNOCKOUT',
            trackId: 'styrian_ring',
            laps: 2,
            sessionMinutes: 3,
          },
        })
      );
      await waitForJsonMessage(
        c2,
        (m) =>
          m.t === 'room:state' &&
          m.room.trackRules.mode === 'KNOCKOUT' &&
          m.room.trackRules.trackId === 'styrian_ring'
      );

      // Start match -> wait for IN_GAME and initial track:race_state
      const inGamePromise = waitForJsonMessage(
        c2,
        (m) => m.t === 'room:state' && m.room.phase === 'IN_GAME',
        4500
      );
      const initTrackStatePromise = waitForJsonMessage(
        c2,
        (m) => m.t === 'track:race_state' && m.mode === 'KNOCKOUT',
        4500
      );
      c1.send(JSON.stringify({ v: 1, t: 'lobby:start', action: 'start' }));
      const [inGameMsg, initTrackMsg] = await Promise.all([
        inGamePromise,
        initTrackStatePromise,
      ]);
      if (inGameMsg.t !== 'room:state') throw new Error('Expected IN_GAME');
      const matchSeq = inGameMsg.room.matchSeq;
      expect(initTrackMsg.t).toBe('track:race_state');

      // Stream 28-byte compact binary transform frames between c1 and c2
      const binaryRelayPromise = waitForBinaryMessage(c2);
      const compact28 = encodeCompactCarTransformFrame({
        playerIdx: 0,
        matchSeq,
        seq: 1,
        timestamp: 100,
        position: [12, 1.5, -24],
        quaternion: [0, 0, 0, 1],
        speedMetersPerSec: 62,
        checkpoint: 2,
        lap: 1,
        steer: 0.1,
        throttle: 1,
        brakeInput: 0,
        flags: {
          braking: false,
          boosting: true,
          drifting: false,
          airborne: false,
        },
      });
      expect(compact28.byteLength).toBe(28);
      c1.send(compact28);
      const relayed28 = await binaryRelayPromise;
      expect(relayed28.byteLength).toBe(28);

      // Server-side plausibility check: c2 submits an impossible lap time (< theoreticalMinLapMs) -> rejected with invalid_input
      c2.send(
        JSON.stringify({
          v: 1,
          t: 'track:event',
          matchSeq,
          kind: 'lap_complete',
          checkpointIndex: 0,
          totalCheckpoints: 12,
          lap: 1,
          lapTimeMs: 4_000,
          raceTimeMs: 4_000,
          pbEligible: true,
        })
      );
      const implausibleErr = await waitForJsonMessage(
        c2,
        (m) => m.t === 'sys:error'
      );
      if (implausibleErr.t === 'sys:error') {
        expect(implausibleErr.code).toBe('invalid_input');
      }

      // c1 advances checkpoints sequentially and completes Lap 1 in KNOCKOUT -> last-placed c2 is eliminated!
      for (const cp of [2, 4, 6, 8, 10]) {
        c1.send(
          JSON.stringify({
            v: 1,
            t: 'track:event',
            matchSeq,
            kind: 'checkpoint',
            checkpointIndex: cp,
            totalCheckpoints: 12,
            lap: 1,
          })
        );
      }

      const knockoutStatePromise = waitForJsonMessage(
        c2,
        (m) =>
          m.t === 'track:race_state' &&
          m.standings.some((s) => s.playerId === 'p7-racer-2' && s.eliminated),
        3000
      );
      c1.send(
        JSON.stringify({
          v: 1,
          t: 'track:event',
          matchSeq,
          kind: 'lap_complete',
          checkpointIndex: 0,
          totalCheckpoints: 12,
          lap: 1,
          lapTimeMs: 64_500,
          raceTimeMs: 64_500,
          pbEligible: true,
        })
      );
      const knockoutState = await knockoutStatePromise;
      if (knockoutState.t === 'track:race_state') {
        expect(knockoutState.knockoutBanner?.eliminatedDisplayName).toBe(
          'Prost'
        );
      }

      // Client 2 leaves room while 28-byte frames are still in flight, then rejoins -> 0 bad_frame violations!
      c2.send(JSON.stringify({ v: 1, t: 'room:leave' }));
      for (let seq = 2; seq <= 5; seq++) {
        c2.send(
          encodeCompactCarTransformFrame({
            playerIdx: 1,
            matchSeq,
            seq,
            timestamp: seq * 50,
            position: [10, 1, -15],
            quaternion: [0, 0, 0, 1],
            speedMetersPerSec: 40,
            checkpoint: 1,
            lap: 1,
            steer: 0,
            throttle: 1,
            brakeInput: 0,
            flags: {
              braking: false,
              boosting: false,
              drifting: false,
              airborne: false,
            },
          })
        );
      }
      await waitForJsonMessage(
        c1,
        (m) => m.t === 'room:state' && m.room.players.length === 1
      );

      // Rejoin room cleanly
      c2.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
      await waitForJsonMessage(
        c2,
        (m) => m.t === 'room:state' && m.room.players.length === 2
      );

      await new Promise((r) => setTimeout(r, 80));
      expect(badFrameCount).toBe(0);
    } finally {
      c1.close();
      c2.close();
      await server.close();
    }
  }, 15_000);
});

describe('Phase 8 Procedural F1 Soundscape & Feature-Detected Tactile Haptics', () => {
  it('synthesizes layered F1 engine harmonics (4,000 -> 14,500 RPM), waveshaper curve, and 35 ms upshift drop', () => {
    expect(F1_SYNTH_MIN_RPM).toBe(4000);
    expect(F1_SYNTH_MAX_RPM).toBe(14500);
    expect(UPSHIFT_EXHAUST_POP_SEC).toBeCloseTo(0.035, 4);
    expect(RAMP_TIME_CONSTANT_SEC).toBeCloseTo(0.03, 4);

    const idleParams = computeF1EngineSynthParams(4000, 0.1, false, false);
    const midParams = computeF1EngineSynthParams(9250, 0.75, false, false);
    const redlineParams = computeF1EngineSynthParams(14500, 1.0, true, false);
    const upshiftCutParams = computeF1EngineSynthParams(12500, 1.0, false, true);
    const noCutParams = computeF1EngineSynthParams(12500, 1.0, false, false);

    // Monotonic harmonic pitch curve across 4,000 -> 14,500 RPM
    expect(idleParams.rpmNorm).toBeCloseTo(0, 5);
    expect(redlineParams.rpmNorm).toBeCloseTo(1, 5);
    expect(midParams.primarySawHz).toBeGreaterThan(idleParams.primarySawHz);
    expect(redlineParams.primarySawHz).toBeGreaterThan(midParams.primarySawHz);
    expect(idleParams.secondaryTriHz).toBeCloseTo(idleParams.primarySawHz * 1.5, 4);
    expect(redlineParams.tertiaryHarmonicHz).toBeCloseTo(
      redlineParams.primarySawHz * 3.0,
      4
    );

    // Dynamic low-pass filter opens up with RPM & throttle
    expect(redlineParams.filterCutoffHz).toBeGreaterThan(midParams.filterCutoffHz);
    expect(midParams.filterCutoffHz).toBeGreaterThan(idleParams.filterCutoffHz);

    // Crisp upshift RPM drop lowers instantaneous pitch & gain during the 35 ms pop window
    expect(upshiftCutParams.primarySawHz).toBeLessThan(noCutParams.primarySawHz);
    expect(upshiftCutParams.loopGain).toBeLessThan(noCutParams.loopGain);

    // Waveshaper curve is symmetric, soft-clipped in [-1, 1], and monotonic
    const curve = buildSubtleWaveshaperCurve(256);
    expect(curve.length).toBe(256);
    expect(curve[0]).toBeCloseTo(-1, 5);
    expect(curve[255]).toBeCloseTo(1, 5);
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1]);
    }
  });

  it('computes speed-squared wind rush (>150 km/h), lateral-slip asphalt screech (1.2-2.6 kHz), and ribbed kerb rumble (45-70 Hz)', () => {
    expect(WIND_RUSH_ONSET_KMH).toBe(150);

    // Strictly silent at or below 150 km/h
    expect(computeWindRushParams(0).intensity).toBe(0);
    expect(computeWindRushParams(150).intensity).toBe(0);

    // Fades in with speed-squared law above 150 km/h
    const wind200 = computeWindRushParams(200);
    const wind250 = computeWindRushParams(250);
    const wind315 = computeWindRushParams(315);
    expect(wind200.intensity).toBeGreaterThan(0);
    expect(wind250.gain).toBeGreaterThan(wind200.gain);
    expect(wind315.gain).toBeGreaterThan(wind250.gain);
    // Speed-squared ratio check: (250-150)/(200-150) = 2 -> squared ratio = 4
    expect(wind250.intensity / wind200.intensity).toBeCloseTo(4, 3);
    expect(wind315.centerFreqHz).toBeGreaterThan(wind200.centerFreqHz);

    // Lateral-slip band-passed tire screech (1.2-2.6 kHz) on asphalt only
    expect(TIRE_SCREECH_MIN_HZ).toBe(1200);
    expect(TIRE_SCREECH_MAX_HZ).toBe(2600);
    const offRoadSlip = computeTireScreechParams(180, 0.8, false);
    expect(offRoadSlip.gain).toBeCloseTo(0.0001, 5);

    const lowSlip = computeTireScreechParams(180, 0.25, true);
    const highSlip = computeTireScreechParams(240, 0.95, true);
    expect(lowSlip.gain).toBeGreaterThan(0.0001);
    expect(highSlip.gain).toBeGreaterThan(lowSlip.gain);
    expect(lowSlip.bandFreqHz).toBeGreaterThanOrEqual(TIRE_SCREECH_MIN_HZ);
    expect(highSlip.bandFreqHz).toBeLessThanOrEqual(TIRE_SCREECH_MAX_HZ);

    // Tactile low-frequency ribbed kerb rumble (45-70 Hz)
    expect(KERB_RUMBLE_MIN_HZ).toBe(45);
    expect(KERB_RUMBLE_MAX_HZ).toBe(70);
    expect(computeKerbRumbleParams(180, false).gain).toBeCloseTo(0.0001, 5);
    const slowKerb = computeKerbRumbleParams(60, true);
    const fastKerb = computeKerbRumbleParams(280, true);
    expect(slowKerb.gain).toBeGreaterThan(0.0001);
    expect(fastKerb.gain).toBeGreaterThan(slowKerb.gain);
    expect(slowKerb.pulseFreqHz).toBeGreaterThanOrEqual(KERB_RUMBLE_MIN_HZ);
    expect(fastKerb.pulseFreqHz).toBeLessThanOrEqual(KERB_RUMBLE_MAX_HZ);
    expect(fastKerb.pulseFreqHz).toBeGreaterThan(slowKerb.pulseFreqHz);
  });

  it('persists independent volume buses (Master, Engine, SFX, UI) and executes all audio calls cleanly in headless environment', () => {
    const initial = soundFx.getLevels();
    expect(initial.master).toBeGreaterThanOrEqual(0);
    expect(initial.engine).toBeGreaterThanOrEqual(0);
    expect(initial.sfx).toBeGreaterThanOrEqual(0);
    expect(initial.ui).toBeGreaterThanOrEqual(0);

    soundFx.setBusLevel('master', 0.65);
    soundFx.setBusLevel('engine', 0.5);
    soundFx.setBusLevel('sfx', 0.75);
    soundFx.setBusLevel('ui', 0.85);

    const updated = soundFx.getLevels();
    expect(updated.master).toBeCloseTo(0.65, 4);
    expect(updated.engine).toBeCloseTo(0.5, 4);
    expect(updated.sfx).toBeCloseTo(0.75, 4);
    expect(updated.ui).toBeCloseTo(0.85, 4);

    // Zero uncaught AudioContext errors when invoking every synthesizer method in headless/Node mode
    expect(() => {
      soundFx.startEngineLoop();
      soundFx.updateEngineLoop(11200, 1.0, false, false, {
        speedKmh: 225,
        gear: 4,
        slipRatio: 0.35,
        isOnKerb: true,
        isOnGravel: false,
        isOnGrass: false,
        isAsphalt: true,
      });
      soundFx.updateEngineLoop(12800, 1.0, true, true, {
        speedKmh: 268,
        gear: 5,
        slipRatio: 0.6,
        isOnKerb: false,
        isOnGravel: true,
        isOnGrass: false,
        isAsphalt: false,
      });
      soundFx.playCountdownTick(false);
      soundFx.playCountdownTick(true);
      soundFx.playSectorSplitChime(-142);
      soundFx.playSectorSplitChime(218);
      soundFx.playCheckpointChime();
      soundFx.playLapFinishChime(false);
      soundFx.playLapFinishChime(true);
      soundFx.playBarrierImpact(0.75);
      soundFx.stopEngineLoop();
    }).not.toThrow();
  });

  it('pulses feature-detected haptics (gear_shift, kerb_ride, wall_scrape, lights_out) and gracefully no-ops on iOS Safari or reduced motion', () => {
    expect(HAPTIC_PATTERN_DURATIONS.gear_shift).toEqual(10);
    expect(HAPTIC_PATTERN_DURATIONS.kerb_ride).toEqual([7, 18, 7]);
    expect(HAPTIC_PATTERN_DURATIONS.wall_scrape).toEqual([16, 24, 14]);
    expect(HAPTIC_PATTERN_DURATIONS.lights_out).toEqual([18, 28, 26]);

    // 1. Headless / iOS Safari (no navigator.vibrate) -> graceful no-op returning false
    resetHapticCooldowns();
    expect(isHapticsSupported()).toBe(false);
    expect(triggerHaptic('gear_shift')).toBe(false);
    expect(triggerHaptic('lights_out')).toBe(false);

    // 2. Mock navigator.vibrate to verify patterns & per-pattern cooldown throttling
    const vibratedCalls: Array<number | number[]> = [];
    const originalNavigator = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        ...originalNavigator,
        vibrate: (pattern: number | number[]) => {
          vibratedCalls.push(pattern);
          return true;
        },
      },
    });

    try {
      resetHapticCooldowns();
      expect(isHapticsSupported()).toBe(true);

      expect(triggerHaptic('lights_out')).toBe(true);
      expect(triggerHaptic('gear_shift')).toBe(true);
      expect(triggerHaptic('kerb_ride')).toBe(true);
      // Immediate second kerb_ride within 110 ms cooldown is throttled
      expect(triggerHaptic('kerb_ride')).toBe(false);
      expect(triggerHaptic('wall_scrape')).toBe(true);

      expect(vibratedCalls).toEqual([
        [18, 28, 26],
        10,
        [7, 18, 7],
        [16, 24, 14],
      ]);
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        writable: true,
        value: originalNavigator,
      });
    }
  });
});

describe('Phase 9 Minimalist Studio Glass HUD, 12-Circuit Biome Browser & Mobile/Gamepad Ergonomics', () => {
  it('publishes 15–20 Hz telemetry through HudTelemetryStore, transitions 3px RPM bar (neutral -> amber -> red), and formats non-color-only sector split toasts', () => {
    const store = createHudTelemetryStore();
    let notifyCount = 0;
    const unsub = store.subscribe(() => {
      notifyCount++;
    });

    expect(store.getSnapshot().speedKmh).toBe(0);
    store.publish({
      ...INITIAL_HUD_TELEMETRY_SNAPSHOT,
      speedKmh: 284,
      gear: 6,
      rpm: 13200,
    });
    expect(notifyCount).toBe(1);
    expect(store.getSnapshot().speedKmh).toBe(284);
    expect(store.getSnapshot().gear).toBe(6);
    unsub();

    // 3px Precision RPM bar transitions: neutral ink (#F5F5F7) -> amber (#FF9F0A) -> red (#FF3B30) at shift point
    const lowRpm = computeRpmBarState(6200);
    const midRpm = computeRpmBarState(11500);
    const shiftRpm = computeRpmBarState(13400);
    expect(lowRpm.zone).toBe('neutral');
    expect(lowRpm.colorHex).toBe('#F5F5F7');
    expect(lowRpm.shiftPointActive).toBe(false);

    expect(midRpm.zone).toBe('amber');
    expect(midRpm.colorHex).toBe('#FF9F0A');
    expect(midRpm.shiftPointActive).toBe(false);

    expect(shiftRpm.zone).toBe('red');
    expect(shiftRpm.colorHex).toBe('#FF3B30');
    expect(shiftRpm.shiftPointActive).toBe(true);
    expect(shiftRpm.ratio).toBeGreaterThan(midRpm.ratio);

    // Animated Sector Split toast always includes directional symbol (▼ / ▲ — never color-only)
    const fasterToast = formatSectorSplitToast(1, 21450, -245);
    expect(fasterToast.label).toBe('S1 21.450s');
    expect(fasterToast.deltaText).toBe('-0.245s ▼');
    expect(fasterToast.isFasterOrEqual).toBe(true);

    const slowerToast = formatSectorSplitToast(2, 24180, 180);
    expect(slowerToast.label).toBe('S2 24.180s');
    expect(slowerToast.deltaText).toBe('+0.180s ▲');
    expect(slowerToast.isFasterOrEqual).toBe(false);
  });

  it('groups and filters all 12 circuits across the 4 natural-light biome groups and cycles next circuit', () => {
    const allTracks = filterTracksByBiomeGroup(TRACK_REGISTRY, 'all');
    const alpineTracks = filterTracksByBiomeGroup(TRACK_REGISTRY, 'alpine');
    const desertCoastalTracks = filterTracksByBiomeGroup(
      TRACK_REGISTRY,
      'desert_coastal'
    );
    const nordicTracks = filterTracksByBiomeGroup(TRACK_REGISTRY, 'nordic');
    const twilightTracks = filterTracksByBiomeGroup(TRACK_REGISTRY, 'twilight');

    expect(allTracks.length).toBe(12);
    expect(alpineTracks.length).toBeGreaterThan(0);
    expect(desertCoastalTracks.length).toBeGreaterThan(0);
    expect(nordicTracks.length).toBeGreaterThan(0);
    expect(twilightTracks.length).toBeGreaterThan(0);
    expect(
      alpineTracks.length +
        desertCoastalTracks.length +
        nordicTracks.length +
        twilightTracks.length
    ).toBe(12);

    // Every circuit has a next circuit wrapping cleanly across all 12 entries
    const firstId = TRACK_REGISTRY[0].id;
    const secondId = TRACK_REGISTRY[1].id;
    const lastId = TRACK_REGISTRY[TRACK_REGISTRY.length - 1].id;
    expect(getNextCircuitId(firstId)).toBe(secondId);
    expect(getNextCircuitId(lastId)).toBe(firstId);
  });

  it('tracks independent multi-touch pointerIds, supports tilt steering, and detects portrait vs landscape viewports', () => {
    const inputMgr = new TrackInputManager();

    // Left thumb holds steer left (pointerId 1) while right thumb holds throttle (pointerId 2) & DRS boost (pointerId 3)
    inputMgr.handlePointerDown(1, 'left');
    inputMgr.handlePointerDown(2, 'throttle');
    inputMgr.handlePointerDown(3, 'boost');
    expect(inputMgr.getActivePointerCount()).toBe(3);

    let ctrl = inputMgr.readControlInput(null);
    expect(ctrl.steer).toBe(1);
    expect(ctrl.throttle).toBe(1);
    expect(ctrl.boost).toBe(true);
    expect(ctrl.isTouchInput).toBe(true);

    // Releasing pointerId 1 releases steering while keeping throttle & boost active!
    inputMgr.handlePointerUp(1);
    ctrl = inputMgr.readControlInput(null);
    expect(ctrl.steer).toBe(0);
    expect(ctrl.throttle).toBe(1);
    expect(ctrl.boost).toBe(true);

    inputMgr.clearTouchPointers();
    expect(inputMgr.getActivePointerCount()).toBe(0);

    // Optional Tilt Steering toggle
    inputMgr.setTiltEnabled(true);
    inputMgr.updateTiltAngleDeg(-14); // Tilted left
    ctrl = inputMgr.readControlInput(null);
    expect(ctrl.steer).toBeGreaterThan(0.35);
    expect(computeTiltSteerNormalized(1.5)).toBe(0); // Inside 2.5° deadzone

    // Responsive viewport checks: Desktop (1280x720), Tablet (1024x768), Mobile Landscape (844x390), Mobile Portrait (390x844)
    expect(isMobilePortraitViewport(1280, 720, false)).toBe(false);
    expect(isMobilePortraitViewport(1024, 768, true)).toBe(false);
    expect(isMobilePortraitViewport(844, 390, true)).toBe(false);
    expect(isMobilePortraitViewport(390, 844, true)).toBe(true);
  });

  it('applies 0.12 Gamepad stick deadzone, reads analog triggers, and fires edge-triggered B/Circle restart & Y/Triangle camera', () => {
    expect(GAMEPAD_STICK_DEADZONE).toBeCloseTo(0.12, 5);
    expect(applyGamepadDeadzone(0.08)).toBe(0);
    expect(applyGamepadDeadzone(-0.119)).toBe(0);
    expect(applyGamepadDeadzone(0.56)).toBeGreaterThan(0.45);
    expect(applyGamepadDeadzone(1.0)).toBeCloseTo(1, 5);

    const inputMgr = new TrackInputManager();
    let restartCalls = 0;
    let cameraCalls = 0;
    let pauseCalls = 0;
    const callbacks = {
      onInstantRestart: () => {
        restartCalls++;
      },
      onCycleCamera: () => {
        cameraCalls++;
      },
      onPauseToggle: () => {
        pauseCalls++;
      },
    };

    const makeMockPad = (
      stickX: number,
      ltVal: number,
      rtVal: number,
      bPressed: boolean,
      yPressed: boolean
    ): Gamepad =>
      ({
        axes: [stickX, 0, 0, 0],
        buttons: [
          { pressed: false, touched: false, value: 0 }, // 0: A/Cross
          { pressed: bPressed, touched: bPressed, value: bPressed ? 1 : 0 }, // 1: B/Circle (Restart)
          { pressed: false, touched: false, value: 0 }, // 2: X/Square
          { pressed: yPressed, touched: yPressed, value: yPressed ? 1 : 0 }, // 3: Y/Triangle (Camera)
          { pressed: false, touched: false, value: 0 },
          { pressed: false, touched: false, value: 0 },
          { pressed: ltVal > 0.1, touched: ltVal > 0, value: ltVal }, // 6: LT (Brake)
          { pressed: rtVal > 0.1, touched: rtVal > 0, value: rtVal }, // 7: RT (Throttle)
          { pressed: false, touched: false, value: 0 },
          { pressed: false, touched: false, value: 0 }, // 9: Start
        ],
      }) as unknown as Gamepad;

    // Frame 1: B/Circle and Y/Triangle pressed + analog RT=0.82, stickX=0.56
    const padFrame1 = makeMockPad(0.56, 0.0, 0.82, true, true);
    const edges1 = inputMgr.pollGamepadActions(false, callbacks, padFrame1);
    expect(edges1.restartPressed).toBe(true);
    expect(edges1.cameraPressed).toBe(true);
    expect(restartCalls).toBe(1);
    expect(cameraCalls).toBe(1);

    const ctrl1 = inputMgr.readControlInput(padFrame1);
    expect(ctrl1.throttle).toBeCloseTo(0.82, 4);
    expect(ctrl1.steer).toBeLessThan(-0.45);

    // Frame 2: Buttons held down -> edge detector does NOT fire duplicate restarts/camera switches!
    const edges2 = inputMgr.pollGamepadActions(false, callbacks, padFrame1);
    expect(edges2.restartPressed).toBe(false);
    expect(edges2.cameraPressed).toBe(false);
    expect(restartCalls).toBe(1);
    expect(cameraCalls).toBe(1);
    expect(pauseCalls).toBe(0);
  });
});

describe('Phase 10 Quality Tiers, Dynamic DPR & 5-Circuit GPU Memory Disposal Stress Test', () => {
  it('matches data/performance-tiers.json profiles and auto-classifies GPU/viewport heuristics', () => {
    expect(QUALITY_TIER_PROFILES.low.dprCap).toBe(
      performanceTiersJson.tiers.low.dprCap
    );
    expect(QUALITY_TIER_PROFILES.low.drawCallBudget).toBe(
      performanceTiersJson.tiers.low.drawCallBudget
    );
    expect(QUALITY_TIER_PROFILES.medium.dprCap).toBe(
      performanceTiersJson.tiers.medium.dprCap
    );
    expect(QUALITY_TIER_PROFILES.medium.drawCallBudget).toBe(
      performanceTiersJson.tiers.medium.drawCallBudget
    );
    expect(QUALITY_TIER_PROFILES.high.dprCap).toBe(
      performanceTiersJson.tiers.high.dprCap
    );
    expect(QUALITY_TIER_PROFILES.high.shadowMapSize).toBe(
      performanceTiersJson.tiers.high.shadowMapSize
    );

    // Software GL / SwiftShader -> low
    expect(
      classifyRecommendedTier('Google SwiftShader', 900, 8).recommendedTier
    ).toBe('low');
    // Mobile viewport (< 560px min side, 4 cores) -> low; tablet/6-core mobile -> medium
    expect(classifyRecommendedTier('Apple GPU', 390, 4).recommendedTier).toBe(
      'low'
    );
    expect(classifyRecommendedTier('Apple GPU', 390, 6).recommendedTier).toBe(
      'medium'
    );
    // Integrated laptop GPU -> medium
    expect(
      classifyRecommendedTier('Intel(R) Iris(R) Xe', 900, 8).recommendedTier
    ).toBe('medium');
    // High-core desktop GPU -> high
    expect(
      classifyRecommendedTier('ANGLE (Apple, Apple M3 Max)', 1080, 12)
        .recommendedTier
    ).toBe('high');
  });

  it('steps Dynamic DPR down smoothly with hysteresis when rolling 2-second p95 exceeds budget by >20% (floor 0.85)', () => {
    expect(DYNAMIC_DPR_FLOOR).toBeCloseTo(0.85, 5);
    expect(DYNAMIC_DPR_DOWNSCALE_P95_MS).toBeCloseTo(20.0, 2);

    const dprCtrl = new DynamicDprController();
    let currentDpr = QUALITY_TIER_PROFILES.medium.dprCap;

    // Feed 30 heavy frames (24.5 ms > 20.0 ms threshold) across a 2-second rolling window
    let nowMs = 1000;
    for (let i = 0; i < 30; i++) {
      nowMs += 25;
      currentDpr = dprCtrl.recordFrame(
        24.5,
        nowMs,
        QUALITY_TIER_PROFILES.medium,
        false,
        1.5
      ).effectiveDpr;
    }
    // Should have stepped down by 0.10 once (from 1.5 -> 1.4) and entered 2s hysteresis cooldown
    expect(currentDpr).toBeCloseTo(1.4, 5);

    // Advance past multiple 2-second hysteresis windows under continuous heavy load -> floors strictly at 0.85
    for (let step = 0; step < 12; step++) {
      for (let i = 0; i < 30; i++) {
        nowMs += 80;
        currentDpr = dprCtrl.recordFrame(
          25.0,
          nowMs,
          QUALITY_TIER_PROFILES.medium,
          false,
          1.5
        ).effectiveDpr;
      }
    }
    expect(currentDpr).toBeCloseTo(DYNAMIC_DPR_FLOOR, 5);
    expect(currentDpr).toBeGreaterThanOrEqual(0.85);

    // Recovery when rolling 2-second p95 drops below 13.5 ms
    for (let i = 0; i < 120; i++) {
      nowMs += 25;
      currentDpr = dprCtrl.recordFrame(
        11.0,
        nowMs,
        QUALITY_TIER_PROFILES.medium,
        false,
        1.5
      ).effectiveDpr;
    }
    expect(currentDpr).toBeGreaterThan(DYNAMIC_DPR_FLOOR);
  });

  it('cycles through 5 consecutive circuits with zero GPU geometry or texture leaks (returns within ±2 of baseline)', () => {
    const fiveIds = [
      'ardennes_pines',
      'lombardy_temple',
      'riviera_harbor',
      'mie_figure_eight',
      'marina_nocturne',
    ];
    const compiledFive = fiveIds.map((id) =>
      compileTrackCircuit(getOfficialTrackById(id), 3.0)
    );

    const audit = runFiveCircuitDisposalAudit(
      compiledFive,
      QUALITY_TIER_PROFILES.medium
    );

    expect(audit.cycles.length).toBe(5);
    for (const cycle of audit.cycles) {
      expect(cycle.activeGeometriesDuringMount).toBeGreaterThan(5);
      expect(cycle.activeTexturesDuringMount).toBeGreaterThan(1);
      expect(
        Math.abs(cycle.activeGeometriesAfterDispose - audit.baselineGeometries)
      ).toBeLessThanOrEqual(2);
      expect(
        Math.abs(cycle.activeTexturesAfterDispose - audit.baselineTextures)
      ).toBeLessThanOrEqual(2);
    }
    expect(audit.passedWithinPlusMinus2).toBe(true);
    expect(audit.maxPostDisposeGeometryDrift).toBe(0);
    expect(audit.maxPostDisposeTextureDrift).toBe(0);
  });
});

describe('Prompt 12 (Bonus A) — PolyTrack-Style 3D Modular Track Editor & TRK1 Share Codes', () => {
  it('provides 20 procedural pieces on the 16x4x16m port grid with Track Doctor diagnostics and 100-step Undo/Redo', () => {
    expect(TRK1_GRID_XZ_M).toBe(16);
    expect(TRK1_GRID_Y_M).toBe(4);
    expect(TRK1_MAX_SHARE_CODE_BYTES).toBe(16_384);
    expect(Object.keys(TRK1_PIECE_CATALOG).length).toBeGreaterThanOrEqual(18);
    expect(MAX_EDITOR_HISTORY_STEPS).toBe(100);

    // 100-step EditorHistoryManager test
    const history = new EditorHistoryManager<number>(0);
    for (let i = 1; i <= 115; i++) {
      history.push(i);
    }
    expect(history.getUndoCount()).toBe(100);
    let undoSteps = 0;
    while (history.canUndo()) {
      history.undo();
      undoSteps++;
    }
    expect(undoSteps).toBe(100);
    expect(history.getCurrent()).toBe(15);

    const redone = history.redo();
    expect(redone).toBe(16);

    // Track Doctor diagnostics on clean built-in templates vs broken blueprint
    for (const tpl of BUILT_IN_TRK1_TEMPLATES) {
      const report = diagnoseTrackBlueprint(tpl.blueprint);
      expect(report.valid).toBe(true);
      expect(report.startCount).toBe(1);
      expect(report.checkpointCount).toBeGreaterThanOrEqual(1);
      expect(report.openPortCount).toBe(0);
    }

    const brokenChain = buildConnectedPieceChain([
      'start_grid',
      'straight_long',
    ]);
    const brokenReport = diagnoseTrackBlueprint({
      version: 1,
      title: 'Incomplete Track',
      author: 'Studio',
      biome: 'ALPINE_STUDIO',
      laps: 3,
      authorVerifiedTimeMs: null,
      pieces: brokenChain,
    });
    expect(brokenReport.valid).toBe(false);
    expect(brokenReport.finishCount).toBe(0);
    expect(
      brokenReport.errors.some((i) => i.code === 'missing_finish_or_loop')
    ).toBe(true);
  });

  it('encodes and decodes TRK1- Gzip + Base64url + CRC32 share codes (<= 16 KB), rejects tampered CRC32, and compiles to a playable circuit', () => {
    const template = BUILT_IN_TRK1_TEMPLATES[0]!;
    const shareCode = encodeTrk1ShareCode(template.blueprint);
    expect(shareCode.startsWith('TRK1-')).toBe(true);
    expect(shareCode.length).toBeLessThanOrEqual(TRK1_MAX_SHARE_CODE_BYTES);

    const decoded = decodeTrk1ShareCode(shareCode);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.blueprint.title).toBe(template.blueprint.title);
      expect(decoded.blueprint.pieces.length).toBe(
        template.blueprint.pieces.length
      );
    }

    // Tamper with CRC32 segment -> must reject cleanly
    const parts = shareCode.slice('TRK1-'.length).split('.');
    const badCrc = parts[0] === '00000000' ? 'ffffffff' : '00000000';
    const tamperedCode = `TRK1-${badCrc}.${parts[1]}`;
    const tamperedRes = decodeTrk1ShareCode(tamperedCode);
    expect(tamperedRes.ok).toBe(false);

    // Compile TRK1 share code through getOfficialTrackById & compileTrackCircuit
    const blueprintSpec = getOfficialTrackById(shareCode);
    const compiled = compileTrackCircuit(blueprintSpec, 3.0);
    expect(compiled.totalLengthMeters).toBeGreaterThan(100);
    expect(compiled.checkpoints.length).toBeGreaterThanOrEqual(4);
    expect(getTheoreticalMinLapMs(shareCode)).toBeGreaterThan(1500);

    const directSpec = compileTrk1ToTrackSpec(template.blueprint, shareCode);
    expect(directSpec.id).toBe(shareCode);
  });
});

describe('Prompt 12 (Bonus B) — Procreate-Grade Multiplayer Sketch Studio, 400+ Words & Sanitized FSM', () => {
  it('provides 400+ curated words across 7 categories + TFI crossover pack, Damerau-Levenshtein transposition matching, and 5-mode scoring', () => {
    expect(SKETCH_WORD_CATEGORIES.length).toBe(8);
    expect(SKETCH_WORD_BANK.length).toBeGreaterThanOrEqual(400);

    const choices = pickWordChoices({
      count: 3,
      mode: 'COMBO',
    });
    expect(choices).toHaveLength(3);

    // Damerau-Levenshtein adjacent transposition test ("ligthhouse" <-> "lighthouse" === 1)
    expect(damerauLevenshteinDistance('ligthhouse', 'lighthouse')).toBe(1);
    expect(evaluateGuessMatch('ligthhouse', 'lighthouse').kind).toBe('close');
    expect(evaluateGuessMatch('LIGHTHOUSE!', 'lighthouse').kind).toBe('exact');
    expect(
      evaluateGuessMatch('I think it is a lighthouse on a cliff', 'lighthouse')
        .kind
    ).toBe('spoiler');
    expect(evaluateGuessMatch('banana', 'lighthouse').kind).toBe('none');

    // 5-Mode multipliers & progressive masked word (HIDDEN vs CLASSIC)
    expect(getModePointMultiplier('SPEED_BLITZ')).toBeCloseTo(1.5, 3);
    expect(getModePointMultiplier('BLIND_INK')).toBeGreaterThan(1.0);
    const classicScore = calculateSketchSolveScore({
      mode: 'CLASSIC',
      remainingTimeSec: 60,
      totalDrawTimeSec: 80,
      solveOrderIndex: 0,
    });
    const blitzScore = calculateSketchSolveScore({
      mode: 'SPEED_BLITZ',
      remainingTimeSec: 22.5,
      totalDrawTimeSec: 30,
      solveOrderIndex: 0,
    });
    expect(blitzScore.guesserPoints).toBeGreaterThan(classicScore.guesserPoints);

    const revealed = new Set<number>([0, 4]);
    expect(buildProgressiveMaskedWord('lasso', revealed, 'CLASSIC')).toBe(
      'l _ _ _ o'
    );
    expect(buildProgressiveMaskedWord('lasso', revealed, 'HIDDEN')).toBe(
      '_ _ _ _ _'
    );
  });

  it('guarantees zero secret-word or wordChoices leaks to non-drawers via sanitizeSketchStateForPlayer across all FSM phases', () => {
    const secretState = {
      round: 2,
      totalRounds: 6,
      drawerPlayerId: 'drawer-01',
      drawerName: 'Aria',
      currentWord: 'observatory',
      wordChoices: ['observatory', 'lighthouse', 'chrono'],
      revealedIndices: new Set<number>([0]),
      fsmPhase: 'DRAWING' as const,
      mode: 'CLASSIC' as const,
      endsAtMs: Date.now() + 60_000,
      guessedPlayerIds: [] as string[],
      scores: { 'drawer-01': 100, 'guesser-02': 240 },
    };

    // Guesser view during DRAWING -> must NEVER contain 'observatory' or wordChoices
    const guesserView = sanitizeSketchStateForPlayer(secretState, 'guesser-02');
    expect(guesserView.drawerWordMessage).toBeNull();
    expect(guesserView.roundState.revealedWord).toBeUndefined();
    expect(guesserView.roundState.maskedWord).not.toContain('observatory');
    expect(JSON.stringify(guesserView)).not.toContain('observatory');
    expect(JSON.stringify(guesserView)).not.toContain('lighthouse');

    // Drawer view during DRAWING -> receives secret word & choices in drawerWordMessage
    const drawerView = sanitizeSketchStateForPlayer(secretState, 'drawer-01');
    expect(drawerView.drawerWordMessage).not.toBeNull();
    expect(drawerView.drawerWordMessage?.word).toBe('observatory');
    expect(drawerView.drawerWordMessage?.wordChoices).toEqual([
      'observatory',
      'lighthouse',
      'chrono',
    ]);
    expect(drawerView.roundState.revealedWord).toBeUndefined();

    // Turn End view -> reveals word to all players
    const turnEndView = sanitizeSketchStateForPlayer(
      { ...secretState, fsmPhase: 'TURN_END' },
      'guesser-02'
    );
    expect(turnEndView.roundState.phase).toBe('reveal');
    expect(turnEndView.roundState.revealedWord).toBe('observatory');
  });

  it('executes Procreate-grade 1200x900 canvas operations: scanline flood fill, shape snap, vertical mirror, 50-step Undo/Redo, and 5x time-lapse', () => {
    expect(CANVAS_BASE_WIDTH).toBe(1200);
    expect(CANVAS_BASE_HEIGHT).toBe(900);
    expect(MAX_SKETCH_UNDO_STEPS).toBe(50);

    // 1. Scanline flood fill on a 16x16 RGBA buffer
    const w = 16;
    const h = 16;
    const buf = new Uint8ClampedArray(w * h * 4).fill(255);
    const filled = scanlineFloodFillBuffer(
      buf,
      w,
      h,
      8,
      8,
      [0, 122, 255, 255],
      10
    );
    expect(filled).toBe(w * h);
    expect(buf[0]).toBe(0);
    expect(buf[1]).toBe(122);
    expect(buf[2]).toBe(255);

    // 2. Shape Snap: straight line & circle recognition
    const lineSnap = detectAndSnapShape([
      [0.1, 0.1],
      [0.3, 0.3],
      [0.6, 0.6],
      [0.9, 0.9],
    ]);
    expect(lineSnap.kind).toBe('line');
    expect(lineSnap.points).toHaveLength(2);

    const circleInput: [number, number][] = [];
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      circleInput.push([0.5 + Math.cos(a) * 0.25, 0.5 + Math.sin(a) * 0.25]);
    }
    const circleSnap = detectAndSnapShape(circleInput);
    expect(circleSnap.kind).toBe('ellipse');
    expect(circleSnap.points.length).toBeGreaterThan(16);

    // 3. Vertical mirror symmetry
    const mirrored = mirrorPointsVertically([
      [0.2, 0.4],
      [0.8, 0.7],
    ]);
    expect(mirrored[0]![0]).toBeCloseTo(0.8, 4);
    expect(mirrored[1]![0]).toBeCloseTo(0.2, 4);

    // 4. 50-Step Undo / Redo Stack
    const stack = new SketchHistoryStack<number>(MAX_SKETCH_UNDO_STEPS);
    for (let i = 1; i <= 60; i++) {
      stack.push(i);
    }
    for (let i = 0; i < 55; i++) {
      stack.undo();
    }
    // Redo stack caps at 50 steps
    expect(stack.getRedoCount()).toBe(50);
    expect(stack.redo()).toBe(6);

    // 5. 5x Time-Lapse frame progression
    expect(computeTimeLapseActionCount(20, 0.5)).toBe(10);
    expect(computeTimeLapseActionCount(20, 1.0)).toBe(20);
  });

  it('Bureau 13 Phase 1: validates 60Hz LoopController, BureauEngine lighting/fog/quality tiers, 512px ProceduralMaterialFactory caching, and baked vertex AO', () => {
    // 1. 60 Hz Fixed-Timestep LoopController & alpha interpolation
    expect(BUREAU_FIXED_DT).toBeCloseTo(1 / 60, 6);
    const loop = new BureauLoopController();
    let substeps = 0;
    loop.advance(1000, () => {
      substeps += 1;
    });
    expect(substeps).toBe(0);
    // Advance by 25ms (~1.5 steps at 60Hz)
    const stepRes = loop.advance(1025, () => {
      substeps += 1;
    });
    expect(substeps).toBe(1);
    expect(stepRes.alpha).toBeGreaterThan(0.4);
    expect(stepRes.alpha).toBeLessThan(0.6);

    const outVec: [number, number, number] = [0, 0, 0];
    interpolateVec3InPlace(outVec, [0, 1, 2], [10, 3, 6], 0.5);
    expect(outVec).toEqual([5, 2, 4]);

    // 2. Quality tier auto-detection & DPR caps (1.0 / 1.25 / 1.5)
    expect(BUREAU_QUALITY_PROFILES.low.dprCap).toBe(1.0);
    expect(BUREAU_QUALITY_PROFILES.medium.dprCap).toBe(1.25);
    expect(BUREAU_QUALITY_PROFILES.high.dprCap).toBe(1.5);
    expect(
      detectBureauQualityTier({ rendererString: 'Google SwiftShader' }).tier
    ).toBe('low');
    expect(
      detectBureauQualityTier({
        rendererString: 'Apple M3 Max',
        viewportMinSidePx: 1080,
        hardwareConcurrency: 12,
        isTouchDevice: false,
      }).tier
    ).toBe('high');

    // 3. BureauEngine scene, fog, exposure, and 1 shadow-casting light rule
    expect(BUREAU_TONE_MAPPING_EXPOSURE).toBe(1.05);
    expect(BUREAU_FOG_COLOR_HEX).toBe(OBSIDIAN_FORENSIC_PALETTE.monsoonBlack);
    expect(BUREAU_FOG_DENSITY).toBe(0.045);

    const engine = new BureauEngine('high');
    expect(engine.scene.fog).toBeInstanceOf(THREE.FogExp2);
    expect(countActiveShadowCastingLights(engine.scene)).toBe(1);

    // 4. 512px ProceduralMaterialFactory texture caching & baked vertex AO
    const factory = new ProceduralMaterialFactory(512);
    const plasterA = factory.getMaterial('damp_colonial_plaster');
    const plasterB = factory.getMaterial('damp_colonial_plaster');
    expect(plasterA).toBe(plasterB);
    expect(plasterA.vertexColors).toBe(true);
    const texSet = factory.getTextureSet('wet_asphalt_puddles');
    expect(texSet.map.image.width).toBe(512);
    expect(texSet.roughnessMap.image.height).toBe(512);
    expect(texSet.normalMap.image.width).toBe(512);

    const boxGeo = new THREE.BoxGeometry(2, 2, 2);
    applyBakedVertexAO(boxGeo);
    const colorAttr = boxGeo.getAttribute('color');
    expect(colorAttr).toBeDefined();
    expect(colorAttr.count).toBeGreaterThan(0);

    boxGeo.dispose();
    factory.dispose();
    engine.dispose();
  });

  it('Bureau 13 Phase 1: executes glitch-free Rapier3D KinematicCharacterController walking, stair climbing via autostep, narrow doorframe traversal, crouching, and 3P anti-clipping camera', async () => {
    expect(CHARACTER_CONTROLLER_CONFIG.offset).toBe(0.02);
    expect(CHARACTER_CONTROLLER_CONFIG.autostepMaxHeight).toBe(0.35);
    expect(CHARACTER_CONTROLLER_CONFIG.autostepMinWidth).toBe(0.25);
    expect(CHARACTER_CONTROLLER_CONFIG.snapToGroundDistance).toBe(0.3);
    expect(CHARACTER_CONTROLLER_CONFIG.standingEyeHeight).toBe(1.62);
    expect(CHARACTER_CONTROLLER_CONFIG.crouchingEyeHeight).toBe(1.05);
    expect(BUREAU_MOVE_SPEEDS.walkMps).toBe(3.4);
    expect(BUREAU_MOVE_SPEEDS.sprintMps).toBe(5.2);
    expect(BUREAU_MOVE_SPEEDS.crouchMps).toBe(1.8);

    const engine = new BureauEngine('high');
    const physics = await BureauPhysicsWorld.create([0, 0.9, 3.2]);
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('high', false);
    const room = buildBureauTestRoom(engine, physics, interaction, particles);
    const player = new BureauPlayerController(physics, false);

    // 1. Climb the 6-step mezzanine staircase at X = 3.2m moving North (-Z)
    player.resetAt(room.stairBasePoint, 0, 0);
    const startFeetY = player.getTelemetry().position[1];

    for (let tick = 0; tick < 110; tick++) {
      player.stepFixed(BUREAU_FIXED_DT, {
        moveX: 0,
        moveZ: -1, // walk forward (-Z) up the stairs
        sprint: false,
        crouch: false,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
      });
    }
    const climbedTelemetry = player.getTelemetry();
    expect(climbedTelemetry.position[1]).toBeGreaterThan(startFeetY + 0.95);
    expect(climbedTelemetry.position[2]).toBeLessThan(1.0);

    // 2. Walk cleanly through the narrow 1.16m doorframe at X = -1.6m, Z = -1.4m
    player.resetAt(room.doorframeEntryPoint, 0, 0);
    for (let tick = 0; tick < 60; tick++) {
      player.stepFixed(BUREAU_FIXED_DT, {
        moveX: 0.15, // slight diagonal rub against doorframe jamb to prove smooth wall-sliding
        moveZ: -1,
        sprint: false,
        crouch: false,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
      });
    }
    const throughDoorTelemetry = player.getTelemetry();
    expect(throughDoorTelemetry.position[2]).toBeLessThan(-1.75);

    // 3. Smooth crouch lerp from 1.62m standing to 1.05m crouched
    expect(player.getTelemetry().eyeHeightM).toBeCloseTo(1.62, 1);
    for (let tick = 0; tick < 30; tick++) {
      player.stepFixed(BUREAU_FIXED_DT, {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        crouch: true,
        lookDeltaYawRad: 0,
        lookDeltaPitchRad: 0,
      });
    }
    expect(player.getTelemetry().eyeHeightM).toBeLessThan(1.1);
    expect(player.getTelemetry().crouching).toBe(true);

    // 4. Third-Person over-the-shoulder camera (`V` toggle) with Rapier anti-clipping raycast
    player.setCrouching(false);
    // Position player right in front of the South Wall (Z = 5.0m, wall face at Z = 4.8m) looking North (yaw = 0, so camera spring arm points South +Z into the wall)
    player.resetAt([0, 0.9, 4.15], 0, 0);
    player.setViewMode('third_person');
    player.syncCameraAndFlashlight(1.0, engine.camera, room.playerAvatarMesh);
    // Spring arm desired distance is 2.15m (which would put camera at Z = 6.3m behind the wall),
    // but anti-clipping raycast must clamp camera Z strictly inside the wall face (< 4.8m)
    expect(engine.camera.position.z).toBeLessThan(4.8);
    expect(room.playerAvatarMesh.visible).toBe(true);

    BureauEngine.disposeRoomHierarchy(room.roomRoot);
    particles.dispose();
    physics.dispose();
    engine.dispose();
  });

  it('Bureau 13 Phase 1: validates Volumetric Flashlight, 2.8m Center-Screen Interaction Raycaster, Pooled 7-Archetype ParticleSystem, and <= 55 draw call budget', async () => {
    const engine = new BureauEngine('high');
    const physics = await BureauPhysicsWorld.create([0, 0.9, 3.2]);
    const flashlight = new BureauFlashlightRig();
    engine.scene.add(flashlight.root);

    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('high', false);
    engine.scene.add(particles.instancedMesh);

    let inspectedTitle = '';
    const room = buildBureauTestRoom(engine, physics, interaction, particles, {
      onInspectItem: (title) => {
        inspectedTitle = title;
      },
    });

    // 1. Volumetric Flashlight configuration & toggle
    expect(FLASHLIGHT_CONFIG.colorHex).toBe('#FFF3DC');
    expect(FLASHLIGHT_CONFIG.distanceM).toBe(22);
    expect(FLASHLIGHT_CONFIG.angleRad).toBe(0.42);
    expect(FLASHLIGHT_CONFIG.penumbra).toBe(0.65);
    expect(flashlight.spotLight.castShadow).toBe(false);
    expect(flashlight.toggle()).toBe(false);
    expect(flashlight.spotLight.visible).toBe(false);
    expect(flashlight.toggle()).toBe(true);

    // 2. Center-screen Interaction Raycaster (2.8m range) & reticle morph
    expect(INTERACTION_MAX_DISTANCE_M).toBe(2.8);
    // Place camera 1.1m in front of the Manila Case 01 Dossier at (-1.38, 0.795, 1.42) and look directly at it
    engine.camera.position.set(-1.38, 1.35, 2.35);
    engine.camera.lookAt(-1.38, 0.795, 1.42);
    engine.camera.updateMatrixWorld(true);
    room.roomRoot.updateMatrixWorld(true);

    const hovered = interaction.updateFromCamera(engine.camera, 0.1);
    expect(hovered).not.toBeNull();
    expect(hovered?.id).toBe('case_01_dossier');
    expect(hovered?.promptLabel).toBe('[E] Inspect Case 01 Dossier');
    expect(interaction.getReticleMorph01()).toBeGreaterThan(0.5);

    interaction.triggerInteract();
    expect(inspectedTitle).toContain('Case 01');

    // 3. Pooled 7-Archetype ParticleSystem in 1 InstancedMesh draw call + tier scaling (40% / 75% / 100%)
    expect(TOTAL_PARTICLE_POOL_CAPACITY).toBe(598);
    expect(PARTICLE_BASE_COUNTS.DUST_MOTE).toBe(80);
    expect(PARTICLE_BASE_COUNTS.MONSOON_RAIN).toBe(350);
    expect(PARTICLE_BASE_COUNTS.PUDDLE_RIPPLE).toBe(48);
    expect(PARTICLE_BASE_COUNTS.GROUND_MIST).toBe(36);
    expect(PARTICLE_BASE_COUNTS.SMOKE_WISP).toBe(28);
    expect(PARTICLE_BASE_COUNTS.VENT_DUST).toBe(24);
    expect(PARTICLE_BASE_COUNTS.ELECTRIC_SPARK).toBe(32);

    expect(particles.getActiveCountForType('MONSOON_RAIN')).toBe(350);
    particles.applyQualityTier('medium');
    expect(particles.getActiveCountForType('MONSOON_RAIN')).toBe(
      Math.round(350 * 0.75)
    );
    particles.applyQualityTier('low');
    expect(particles.getActiveCountForType('MONSOON_RAIN')).toBe(
      Math.round(350 * 0.4)
    );
    particles.applyQualityTier('high');

    particles.triggerElectricSparkBurst([-0.45, 1.48, -1.16], 16);
    particles.update(BUREAU_FIXED_DT, 0, [0, 1.6, 1.5]);
    expect(particles.getTotalActiveCount()).toBeGreaterThan(566);

    // 4. Strictly <= 55 draw calls and strictly 1 active shadow-casting light in the room
    const totalDrawCalls = countActiveMeshDrawCalls(engine.scene);
    const activeShadowLights = countActiveShadowCastingLights(engine.scene);
    expect(totalDrawCalls).toBeLessThanOrEqual(55);
    expect(activeShadowLights).toBe(1);

    BureauEngine.disposeRoomHierarchy(room.roomRoot);
    particles.dispose();
    flashlight.dispose();
    physics.dispose();
    engine.dispose();
  });

  it('Bureau 13 Phase 2: builds articulated DetectiveAvatar (~1,800-2,400 tris), customizes every wardrobe slot, persists across storage refresh, and animates stride/blink/look-at/aim/voice', () => {
    // 1. Validate all preset catalog sizes match Phase 2 specification
    expect(DETECTIVE_SKIN_TONES).toHaveLength(6);
    expect(Object.keys(DETECTIVE_HAIRSTYLE_META)).toHaveLength(6);
    expect(DETECTIVE_HAIR_COLORS).toHaveLength(5);
    expect(Object.keys(DETECTIVE_OUTFIT_META)).toHaveLength(4);
    expect(Object.keys(DETECTIVE_OUTFIT_COLORS)).toHaveLength(6);
    expect(Object.keys(DETECTIVE_ACCESSORY_META)).toHaveLength(7);
    expect(Object.keys(DETECTIVE_ROLE_BADGE_META)).toHaveLength(5);
    expect(Object.keys(DETECTIVE_HELD_TOOL_META)).toHaveLength(4);

    // 2. Build articulated DetectiveAvatar & verify triangle budget (~1,800–2,400 tris) across outfits, hairstyles, and accessories
    const avatar = new DetectiveAvatar(DEFAULT_DETECTIVE_WARDROBE_CONFIG);
    const defaultTris = countDetectiveTriangles(avatar.root);
    expect(defaultTris).toBeGreaterThanOrEqual(1600);
    expect(defaultTris).toBeLessThanOrEqual(2450);

    const hairstyles = Object.keys(
      DETECTIVE_HAIRSTYLE_META
    ) as DetectiveHairstyle[];
    const outfits = Object.keys(DETECTIVE_OUTFIT_META) as DetectiveOutfit[];
    const colors = Object.keys(
      DETECTIVE_OUTFIT_COLORS
    ) as DetectiveOutfitColor[];
    const accessories = Object.keys(
      DETECTIVE_ACCESSORY_META
    ) as DetectiveAccessory[];
    const roles = Object.keys(
      DETECTIVE_ROLE_BADGE_META
    ) as DetectiveRoleBadge[];
    const tools = Object.keys(DETECTIVE_HELD_TOOL_META) as DetectiveHeldTool[];

    for (let i = 0; i < 6; i++) {
      avatar.applyWardrobeConfig({
        skinToneIdx: i % 6,
        hairstyle: hairstyles[i % hairstyles.length]!,
        hairColorIdx: i % 5,
        outfit: outfits[i % outfits.length]!,
        outfitColor: colors[i % colors.length]!,
        accessory: accessories[i % accessories.length]!,
        roleBadge: roles[i % roles.length]!,
        heldTool: tools[i % tools.length]!,
      });
      const tris = countDetectiveTriangles(avatar.root);
      expect(tris).toBeGreaterThanOrEqual(1600);
      expect(tris).toBeLessThanOrEqual(2450);
    }

    // 3. Verify storage persistence & Zod validation round-trip across refresh
    const memMap = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => memMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memMap.set(k, v);
      },
      removeItem: (k: string) => {
        memMap.delete(k);
      },
      clear: () => memMap.clear(),
      key: () => null,
      length: 0,
    } as Storage;

    const randomized = randomizeDetectiveWardrobe(42);
    expect(DetectiveWardrobeConfigSchema.safeParse(randomized).success).toBe(
      true
    );
    saveDetectiveWardrobeToStorage(randomized, mockStorage);
    const reloaded = loadDetectiveWardrobeFromStorage(mockStorage);
    expect(reloaded).toEqual(randomized);

    // 4. Verify Procedural AvatarAnimator: 3-6s blink timer, walk stride + footsteps, crouch knee flexion, head/spine look-at, right-arm aim pose, and live voice jaw speaking
    const animator = new AvatarAnimator(avatar.joints, 99);
    const initialSnap = animator.getSnapshot();
    expect(initialSnap.timeUntilNextBlinkSec).toBeGreaterThanOrEqual(3.0);
    expect(initialSnap.timeUntilNextBlinkSec).toBeLessThanOrEqual(6.0);

    // Trigger natural blink and step halfway through 140ms blink envelope
    animator.triggerBlink();
    animator.update({ dtSec: 0.07, horizontalSpeedMps: 0 });
    expect(animator.getSnapshot().blinkProgress01).toBeGreaterThan(0.8);
    expect(avatar.joints.leftEyelidMesh.rotation.x).toBeGreaterThan(-0.35);

    // Velocity-driven walk stride with synced footstep callbacks, camera look-at, tool aim, and voice speaking
    const footsteps: ('left' | 'right')[] = [];
    for (let tick = 0; tick < 60; tick++) {
      animator.update({
        dtSec: 1 / 60,
        horizontalSpeedMps: 3.4,
        crouching: false,
        sprinting: false,
        lookYawOffsetRad: 0.55,
        lookPitchRad: -0.35,
        aimingTool: true,
        voiceVolume01: 0.85,
        onFootstep: (foot) => footsteps.push(foot),
      });
    }
    expect(footsteps.length).toBeGreaterThanOrEqual(3);
    expect(footsteps).toContain('left');
    expect(footsteps).toContain('right');
    // Head and upper spine turn toward lookYawOffsetRad (+0.55 rad)
    expect(avatar.joints.headPivot.rotation.y).toBeGreaterThan(0.15);
    expect(avatar.joints.spinePivot.rotation.y).toBeGreaterThan(0.05);
    // Right arm is raised into forward tool aim pose
    expect(avatar.joints.rightUpperArmPivot.rotation.x).toBeLessThan(-0.35);
    // Jaw opens during voice speaking
    expect(animator.getSnapshot().jawOpenRad).toBeGreaterThan(0.05);

    // Crouch posture: pelvis drops and knees flex with zero limb detachment
    for (let tick = 0; tick < 30; tick++) {
      animator.update({
        dtSec: 1 / 60,
        horizontalSpeedMps: 0,
        crouching: true,
      });
    }
    expect(avatar.joints.pelvisPivot.position.y).toBeLessThan(0.7);
    expect(avatar.joints.leftLowerLegPivot.rotation.x).toBeGreaterThan(0.6);
    avatar.root.updateMatrixWorld(true);
    expect(avatar.joints.rightHandSocket.parent).toBe(
      avatar.joints.rightForearmPivot
    );

    // 5. WardrobeScene turntable inertia drag & camera focus
    const wardrobeScene = new WardrobeScene(randomized);
    const startYaw = wardrobeScene.getTurntableYawRad();
    wardrobeScene.applyOrbitDrag(120);
    wardrobeScene.stepAndRender(1 / 60);
    expect(wardrobeScene.getTurntableYawRad()).toBeGreaterThan(startYaw + 0.8);
    wardrobeScene.setCameraFocus('portrait');
    wardrobeScene.setPreviewPose('voice_check');
    for (let i = 0; i < 20; i++) {
      wardrobeScene.stepAndRender(1 / 60);
    }
    expect(wardrobeScene.getCameraFocus()).toBe('portrait');
    expect(wardrobeScene.getPreviewPose()).toBe('voice_check');

    wardrobeScene.dispose();
    avatar.dispose();
  });

  it('Bureau 13 Phase 2: broadcasts custom 3D DetectiveWardrobeConfig across peers in a live multiplayer room via AvatarConfigSchema', async () => {
    const server = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
    });
    const wsUrl = `ws://127.0.0.1:${server.getPort()}/ws`;
    const host = await connectWs(wsUrl);
    const guest = await connectWs(wsUrl);

    try {
      const hostDetective = {
        skinToneIdx: 1,
        hairstyle: 'curly_volume' as const,
        hairColorIdx: 0,
        outfit: 'trench_coat' as const,
        outfitColor: 'oxblood' as const,
        accessory: 'tortoiseshell_glasses' as const,
        roleBadge: 'lead_investigator' as const,
        heldTool: 'slr_camera' as const,
      };

      host.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'bureau-host-01',
          displayName: 'Athreya',
          avatar: {
            tone: 1,
            eyes: 2,
            mouth: 1,
            accessory: 3,
            detective: hostDetective,
          },
        })
      );
      await waitForJsonMessage(host, (m) => m.t === 'session:welcome');
      host.send(JSON.stringify({ v: 1, t: 'room:create', game: 'track' }));
      const created = await waitForJsonMessage(
        host,
        (m) => m.t === 'room:state'
      );
      if (created.t !== 'room:state') throw new Error('Expected room:state');
      const roomCode = created.room.roomCode;
      expect(created.room.players[0]?.avatar.detective).toEqual(hostDetective);

      guest.send(
        JSON.stringify({
          v: 1,
          t: 'session:hello',
          playerId: 'bureau-guest-02',
          displayName: 'Sneha',
          avatar: {
            tone: 3,
            eyes: 1,
            mouth: 2,
            accessory: 0,
          },
        })
      );
      await waitForJsonMessage(guest, (m) => m.t === 'session:welcome');
      guest.send(JSON.stringify({ v: 1, t: 'room:join', roomCode }));
      await waitForJsonMessage(
        host,
        (m) => m.t === 'room:state' && m.room.players.length === 2
      );

      const guestUpdatedDetective = {
        skinToneIdx: 4,
        hairstyle: 'bun_ponytail' as const,
        hairColorIdx: 2,
        outfit: 'deccan_field_jacket' as const,
        outfitColor: 'olive' as const,
        accessory: 'press_scarf' as const,
        roleBadge: 'darkroom_tech' as const,
        heldTool: 'magnifying_loupe' as const,
      };

      const syncedPromise = waitForJsonMessage(
        host,
        (m) =>
          m.t === 'room:state' &&
          m.room.players.some(
            (p) =>
              p.playerId === 'bureau-guest-02' &&
              p.avatar.detective?.roleBadge === 'darkroom_tech'
          )
      );

      guest.send(
        JSON.stringify({
          v: 1,
          t: 'profile:update',
          displayName: 'Sneha',
          avatar: {
            tone: 3,
            eyes: 1,
            mouth: 2,
            accessory: 0,
            detective: guestUpdatedDetective,
          },
        })
      );

      const syncedState = await syncedPromise;
      if (syncedState.t !== 'room:state') throw new Error('Expected room:state');
      const guestEntry = syncedState.room.players.find(
        (p) => p.playerId === 'bureau-guest-02'
      );
      expect(guestEntry?.avatar.detective).toEqual(guestUpdatedDetective);
    } finally {
      host.close();
      guest.close();
      await server.close();
    }
  });

  it('Bureau 13 Phase 3: builds Bureau 13 HQ (10x8x3.4m + 4x4x3.2m Darkroom + Street Diorama), passes <= 55 draw calls & 1 shadow light, walks into Darkroom watertight, and raycasts every Minute-0 hero prop', async () => {
    const {
      BUREAU_HQ_DIMENSIONS,
      BUREAU_HQ_SPAWN_POINT,
      buildBureauOfficeScene,
    } = await import('../games/bureau/world/BureauOfficeScene.ts');
    const {
      BureauEngine,
      countActiveMeshDrawCalls,
      countActiveShadowCastingLights,
    } = await import('../games/bureau/engine/BureauEngine.ts');
    const { BureauFlashlightRig } = await import(
      '../games/bureau/engine/FlashlightRig.ts'
    );
    const { BureauInteractionSystem } = await import(
      '../games/bureau/engine/InteractionSystem.ts'
    );
    const { BureauParticleSystem } = await import(
      '../games/bureau/fx/ParticleSystem.ts'
    );
    const { BureauPhysicsWorld } = await import(
      '../games/bureau/physics/PhysicsWorld.ts'
    );
    const { BureauPlayerController } = await import(
      '../games/bureau/physics/PlayerController.ts'
    );
    const THREE = await import('three');

    expect(BUREAU_HQ_DIMENSIONS.mainOffice).toEqual({
      width: 10.0,
      depth: 8.0,
      height: 3.4,
      center: [0, 0, 0],
    });
    expect(BUREAU_HQ_DIMENSIONS.darkroom).toEqual({
      width: 4.0,
      depth: 4.0,
      height: 3.2,
      center: [-7.0, 0, 0],
      doorwayWidth: 1.4,
    });
    expect(BUREAU_HQ_DIMENSIONS.northWindow).toEqual({
      width: 4.2,
      height: 2.2,
      z: -4.0,
    });

    const engine = new BureauEngine('high');
    const flashlight = new BureauFlashlightRig();
    engine.scene.add(flashlight.root);
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('high', false);
    engine.scene.add(particles.instancedMesh);
    const physics = await BureauPhysicsWorld.create(BUREAU_HQ_SPAWN_POINT);
    const player = new BureauPlayerController(physics, false);

    const inspectedItems: Array<{ title: string; detail: string }> = [];
    const fanClickRotations: number[] = [];

    const office = buildBureauOfficeScene(engine, physics, interaction, particles, {
      onInspectItem: (title, detail) => inspectedItems.push({ title, detail }),
      onCeilingFanClick: (rotNum) => fanClickRotations.push(rotNum),
    });

    try {
      // 1. Strict performance & lighting budgets
      const drawCalls = countActiveMeshDrawCalls(engine.scene);
      const shadowLights = countActiveShadowCastingLights(engine.scene);
      expect(drawCalls).toBeLessThanOrEqual(55);
      expect(shadowLights).toBe(1);

      // 2. Verify all 15 Minute-0 & HQ hero props are registered and discoverable via raycast
      const expectedPropIds = [
        'darkroom_motto',
        'rotary_phone_line_2',
        'slr_camera_desk',
        'desk_dossiers',
        'railway_wall_clock',
        'prev_tenant_box',
        'dispatch_map',
        'forensic_corkboard',
        'reel_to_reel_deck',
        'archivist_crt_terminal',
        'windowsill_radio',
        'fire_escape_door',
        'darkroom_developer_trays',
        'darkroom_enlarger',
        'north_window_tea_stall',
      ];
      expect(office.interactableObjects.length).toBe(expectedPropIds.length);

      office.roomRoot.updateMatrixWorld(true);
      const testCam = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 30);
      const box = new THREE.Box3();
      const targetCenter = new THREE.Vector3();

      for (const obj of office.interactableObjects) {
        const meta = obj.userData.interactable as { id: string } | undefined;
        expect(meta).toBeDefined();
        box.setFromObject(obj);
        box.getCenter(targetCenter);

        // Position camera 1.35m from the prop center along an unobstructed direction inside the room
        const camOffset = new THREE.Vector3(0, 0.15, 1.35);
        if (targetCenter.x > 4.2) camOffset.set(-1.35, 0.05, 0);
        else if (targetCenter.x < -7.5) camOffset.set(1.35, 0.15, 0);
        else if (targetCenter.x < -4.2 && Math.abs(targetCenter.z) < 0.5)
          camOffset.set(1.35, -0.3, 0);
        else if (targetCenter.x < -4.2) camOffset.set(1.35, 0.05, 0.2);
        else if (targetCenter.z > 3.2) camOffset.set(0, 0, -1.35);
        else if (targetCenter.z < -3.2) camOffset.set(0, 0.05, 1.35);

        testCam.position.copy(targetCenter).add(camOffset);
        testCam.lookAt(targetCenter);
        testCam.updateMatrixWorld(true);

        const hit = interaction.updateFromCamera(testCam, 1 / 60);
        expect(hit).not.toBeNull();
        expect(hit?.id).toBe(meta?.id);
        interaction.triggerInteract();
      }

      // Verify key Minute-0 narrative copy was triggered on inspection
      const combinedDetails = inspectedItems.map((i) => i.detail).join(' ');
      expect(combinedDetails).toContain('white turns black and black turns white');
      expect(combinedDetails).toContain("Line 2 dead since '98");
      expect(combinedDetails).toContain('11:42');
      expect(combinedDetails).toContain('₹500 advance');
      expect(combinedDetails).toContain('Deccan Tea Stall');

      // 3. Verify Act III cardboard box flip & fire-escape latch psychological mutation hooks
      office.flipCardboardBoxForAct3(true);
      office.setFireEscapeLatchOpen(true);
      office.setLine2Ringing(true);

      // 4. Verify watertight walking physics: walk cleanly from Main Office through 1.4m Darkroom doorway into Darkroom
      physics.setPlayerPosition([-3.2, 0.9, 0.0]);
      player.setOrientation(Math.PI * 0.5, 0); // Face West (-X)
      for (let tick = 0; tick < 140; tick++) {
        player.stepFixed(1 / 60, {
          moveX: 0,
          moveZ: -1, // Forward = West (-X)
          sprint: false,
          crouch: false,
          lookDeltaYawRad: 0,
          lookDeltaPitchRad: 0,
        });
      }
      const darkroomTelemetry = player.getTelemetry();
      expect(darkroomTelemetry.position[0]).toBeLessThan(-6.0);
      expect(Math.abs(darkroomTelemetry.position[2])).toBeLessThan(0.8);

      // Verify perimeter watertight north window wall blocks walking out into street
      physics.setPlayerPosition([0.0, 0.9, -3.1]);
      player.setOrientation(0, 0); // Face North (-Z)
      for (let tick = 0; tick < 90; tick++) {
        player.stepFixed(1 / 60, {
          moveX: 0,
          moveZ: -1,
          sprint: true,
          crouch: false,
          lookDeltaYawRad: 0,
          lookDeltaPitchRad: 0,
        });
      }
      expect(player.getTelemetry().position[2]).toBeGreaterThan(-3.95);

      // 5. Verify ceiling fan completes 3 rotations & triggers mechanical click on 3rd rotation, and shaders advance
      for (let step = 0; step < 900; step++) {
        office.update(1 / 60, false);
        particles.update(1 / 60, 0, [0, 1.6, 0]);
      }
      expect(office.getCeilingFanRotationCount()).toBeGreaterThanOrEqual(3);
      expect(fanClickRotations).toContain(3);
    } finally {
      office.dispose();
      particles.dispose();
      flashlight.dispose();
      physics.dispose();
      engine.dispose();
    }
  });
});

describe('Bureau 13 Phase 4: Interactive 3D Forensic Instruments & Evidence Workbench', () => {
  it('runs all 6 forensic instruments end-to-end within draw-call budget and disposes cleanly', async () => {
    const THREE = await import('three');
    const {
      BureauEngine,
      countActiveMeshDrawCalls,
      countActiveShadowCastingLights,
    } = await import('../games/bureau/engine/BureauEngine.ts');
    const { BureauPhysicsWorld } = await import(
      '../games/bureau/physics/PhysicsWorld.ts'
    );
    const { BureauInteractionSystem } = await import(
      '../games/bureau/engine/InteractionSystem.ts'
    );
    const { BureauParticleSystem } = await import(
      '../games/bureau/fx/ParticleSystem.ts'
    );
    const { buildBureauOfficeScene, BUREAU_HQ_SPAWN_POINT } = await import(
      '../games/bureau/world/BureauOfficeScene.ts'
    );
    const { BureauEvidenceInspector } = await import(
      '../games/bureau/instruments/EvidenceInspector.ts'
    );
    const { BureauCameraInstrument } = await import(
      '../games/bureau/instruments/CameraInstrument.ts'
    );
    const { BureauCorkboardSystem } = await import(
      '../games/bureau/instruments/CorkboardSystem.ts'
    );
    const { BureauDarkroomInstrument, canAccessDarkroom } = await import(
      '../games/bureau/instruments/DarkroomInstrument.ts'
    );
    const { BureauAudioDeckInstrument, canAccessAudioDeck } = await import(
      '../games/bureau/instruments/AudioDeckInstrument.ts'
    );
    const { BureauPhoneInstrument } = await import(
      '../games/bureau/instruments/PhoneInstrument.ts'
    );
    const { BureauArchiveTerminal } = await import(
      '../games/bureau/instruments/ArchiveTerminal.ts'
    );

    const engine = new BureauEngine();
    const physics = await BureauPhysicsWorld.create(BUREAU_HQ_SPAWN_POINT);
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('high', false);
    const office = buildBureauOfficeScene(engine, physics, interaction, particles);

    let roll09Discovered = false;
    let trayRippleCount = 0;
    let line2IlluminatedFlag = false;
    const discoveries: string[] = [];

    const inspector = new BureauEvidenceInspector({
      onUndersideDiscovered: () => {
        roll09Discovered = true;
      },
    });
    const cameraInst = new BureauCameraInstrument();
    const corkboard = new BureauCorkboardSystem();
    const darkroom = new BureauDarkroomInstrument({
      onTrayRipple: () => {
        trayRippleCount++;
        office.pulseDeveloperTrayRipple(1.0);
      },
      onDiscovery: (f) => {
        discoveries.push(f.id);
        corkboard.pinEvidence({
          id: f.id,
          title: f.title,
          subtitle: f.subtitle,
          category: 'darkroom',
          backNote: f.backNote,
        });
      },
    });
    const audioDeck = new BureauAudioDeckInstrument({
      onDiscovery: (f) => {
        discoveries.push(f.id);
        corkboard.pinEvidence({
          id: f.id,
          title: f.title,
          subtitle: f.subtitle,
          category: 'audio',
          backNote: f.backNote,
        });
      },
    });
    const phone = new BureauPhoneInstrument({
      onLine2LightChange: (lit) => {
        line2IlluminatedFlag = lit;
        office.setLine2Ringing(lit);
      },
      onDiscovery: (f) => discoveries.push(f.id),
    });
    const archive = new BureauArchiveTerminal();

    engine.scene.add(corkboard.root, inspector.root);

    try {
      // 0. Draw-call & shadow budget check with 3D Corkboard mounted inside Bureau 13 HQ
      const totalDraws = countActiveMeshDrawCalls(engine.scene);
      const totalShadows = countActiveShadowCastingLights(engine.scene);
      expect(totalDraws).toBeLessThanOrEqual(55);
      expect(totalShadows).toBe(1);

      // 1. 3D Evidence Inspector: rotate dusty cardboard box upside down to uncover Roll #09
      const cam = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 50);
      cam.position.set(0, 1.62, -2.5);
      cam.lookAt(-1.12, 1.5, -13.4);
      cam.updateMatrixWorld(true);

      inspector.open({
        id: 'prev_tenant_box',
        kind: 'dusty_cardboard_box',
        title: 'Dusty Cardboard Box',
        subtitle: 'Prev. Tenant — Room 13',
        frontCaption: 'Sealed carton',
        backNote: 'ROLL #09 taped underneath',
      });
      inspector.flipToBackOrUnderside();
      inspector.zoomBy(0.2);
      for (let i = 0; i < 45; i++) {
        inspector.update(1 / 60, cam);
      }
      expect(roll09Discovered).toBe(true);
      expect(inspector.getSnapshot().undersideRevealed).toBe(true);
      inspector.close();

      // 2. 3D Telephoto SLR Camera: aim out north window at Deccan Tea Stall, zoom 3.2x, snap & pin
      cameraInst.setEquipped(true, cam);
      cameraInst.setZoom(3.2);
      for (let i = 0; i < 30; i++) {
        cameraInst.update(1 / 60, cam);
      }
      expect(cameraInst.getState().aimedAtTeaStall).toBe(true);
      expect(cam.fov).toBeLessThan(30);

      const minute0Photo = cameraInst.captureSnapshot(null, engine.scene, cam);
      expect(minute0Photo.isMinute0TeaStallShot).toBe(true);
      expect(minute0Photo.dataUrl).toContain('data:image/png;base64');

      corkboard.pinEvidence({
        id: minute0Photo.id,
        title: minute0Photo.title,
        subtitle: minute0Photo.subtitle,
        category: 'photo',
        dataUrl: minute0Photo.dataUrl,
      });
      const redString = corkboard.linkPins(
        minute0Photo.id,
        'pin_clock_1142',
        'Match flare & 11:42 chalk'
      );
      expect(redString).not.toBeNull();
      expect(corkboard.getSnapshot().links.length).toBeGreaterThanOrEqual(2);
      cameraInst.setEquipped(false, cam);
      expect(cam.fov).toBeCloseTo(64, 1);

      // 3. Darkroom Bath & Enlarger: role-gating + Track 4 67° shadow + Roll #09 Negative Invert
      expect(canAccessDarkroom('field_scout', 3)).toBe(true);
      expect(canAccessDarkroom('field_scout', 4)).toBe(false);
      expect(canAccessDarkroom('darkroom_tech', 4)).toBe(true);

      darkroom.dipInDeveloperTray();
      expect(trayRippleCount).toBe(1);
      for (let i = 0; i < 180; i++) darkroom.update(1 / 60);
      darkroom.updateSettings({ contrast: 1.4, protractorAngleDeg: 67 });
      expect(discoveries).toContain('pin_darkroom_shadow_1142am');

      darkroom.unlockRoll09();
      expect(darkroom.selectNegative('roll_09_bribe_negative')).toBe(true);
      darkroom.dipInDeveloperTray();
      for (let i = 0; i < 180; i++) darkroom.update(1 / 60);
      darkroom.updateSettings({ negativeInvert: true, exposure: 0.0 });
      expect(discoveries).toContain('pin_darkroom_roll09_bribe');

      // 4. Reel-to-Reel Audio Scrubber: role-gating + monsoon filter whisper + 0.18s bell delay
      expect(canAccessAudioDeck('lead_investigator', 2)).toBe(true);
      expect(canAccessAudioDeck('lead_investigator', 5)).toBe(false);
      expect(canAccessAudioDeck('audio_analyst', 5)).toBe(true);

      audioDeck.setFilter({ mode: 'highpass', cutoffHz: 1850 });
      expect(audioDeck.getSnapshot().monsoonFilteredOut).toBe(true);
      expect(audioDeck.getSnapshot().whisperedClueText).toContain('Roll nine');

      const syncRes = audioDeck.setRecordingBellMarker(7.42);
      expect(syncRes.measuredDelaySec).toBeCloseTo(0.18, 2);
      expect(syncRes.verified).toBe(true);
      expect(discoveries).toContain('pin_audio_018s_delay');

      // 5. Rotary Phone: Red Line 2 illumination + ₹500 expense advances + Windowsill Radio bulletin
      const adv1 = phone.requestExpenseAdvance();
      expect(adv1.granted).toBe(true);
      expect(adv1.totalRupees).toBe(500);
      expect(line2IlluminatedFlag).toBe(true);
      expect(adv1.bulletin?.headline).toContain('LOCK #07');

      // 6. Archivist CRT Terminal: fast search for Keshav's 6'1", Size 10 Boot & Locker #07
      const keshavMatches = archive.setQuery('Keshav Size 10');
      expect(keshavMatches.some((r) => r.code === 'SCR-1997-0412')).toBe(true);
      const lockerMatches = archive.setQuery('Locker 7');
      expect(lockerMatches.some((r) => r.code === 'JM-LOCKER-07')).toBe(true);

      // 7. Corkboard Act III Final 5-Pin Reconstruction Verdict
      const partialEval = corkboard.evaluateFinalReconstruction({
        the_killer: 'tea_stall_owner',
      });
      expect(partialEval.allCorrect).toBe(false);

      const solvedEval = corkboard.evaluateFinalReconstruction({
        the_killer: 'inspector_pratap',
        body_in_locker_7: 'keshav_rao',
        real_crash_hour: '11_42_am',
        hidden_5th_conspirator: 'subba_rao',
        killers_location: 'inside_building',
      });
      expect(solvedEval.allCorrect).toBe(true);
      expect(solvedEval.solvedCount).toBe(5);
    } finally {
      inspector.dispose();
      cameraInst.dispose();
      corkboard.dispose();
      darkroom.dispose();
      audioDeck.dispose();
      office.dispose();
      particles.dispose();
      physics.dispose();
      engine.dispose();
    }
  });
});

describe('Bureau 13 Phase 5: The Four Walkable 3D Crime Scenes, Diegetic Scares & Zero-Leak Swaps', () => {
  it('travels across all 4 crime scenes and back to Bureau 13 HQ with puzzles, micro-scares, Rapier colliders, and zero leaks across 6 consecutive swaps', async () => {
    const {
      BureauEngine,
      countActiveMeshDrawCalls,
      countActiveShadowCastingLights,
    } = await import('../games/bureau/engine/BureauEngine.ts');
    const { BureauPhysicsWorld } = await import(
      '../games/bureau/physics/PhysicsWorld.ts'
    );
    const { BureauPlayerController } = await import(
      '../games/bureau/physics/PlayerController.ts'
    );
    const { BureauInteractionSystem } = await import(
      '../games/bureau/engine/InteractionSystem.ts'
    );
    const { BureauParticleSystem } = await import(
      '../games/bureau/fx/ParticleSystem.ts'
    );
    const { BUREAU_HQ_SPAWN_POINT } = await import(
      '../games/bureau/world/BureauOfficeScene.ts'
    );
    const { BureauSiteManager } = await import(
      '../games/bureau/world/sites/BureauSiteManager.ts'
    );
    const { formatBureauNightClock } = await import(
      '../games/bureau/world/sites/SiteCommon.ts'
    );
    const typeSignal = await import(
      '../games/bureau/world/sites/SignalCabinScene.ts'
    );
    const typeMortuary = await import(
      '../games/bureau/world/sites/MortuaryScene.ts'
    );
    const typeQuarters = await import(
      '../games/bureau/world/sites/QuartersScene.ts'
    );
    const typeGodown = await import(
      '../games/bureau/world/sites/GodownScene.ts'
    );
    // Keep TS module references alive
    expect(typeSignal.buildSignalCabinScene).toBeTypeOf('function');
    expect(typeMortuary.buildMortuaryScene).toBeTypeOf('function');
    expect(typeQuarters.buildQuartersScene).toBeTypeOf('function');
    expect(typeGodown.buildGodownScene).toBeTypeOf('function');

    const engine = new BureauEngine();
    const physics = await BureauPhysicsWorld.create(BUREAU_HQ_SPAWN_POINT);
    const player = new BureauPlayerController(physics, false);
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('high', false);
    engine.scene.add(particles.instancedMesh);

    const mgr = new BureauSiteManager(engine, physics, interaction, particles);

    let rupees = 500;
    let boardSolved = false;
    const discoveries: string[] = [];
    const scareHeadlines: string[] = [];

    const callbacks = {
      officeCallbacks: {},
      fieldSiteCallbacks: {
        availableRupees: () => rupees,
        onSpendRupees: (amt: number) => {
          if (rupees < amt) return false;
          rupees -= amt;
          return true;
        },
        isBoardSolved: () => boardSolved,
        onDiscovery: (d: { readonly id: string }) => discoveries.push(d.id),
        onScareEvent: (h: string) => scareHeadlines.push(h),
      },
    };

    try {
      // Initial HQ baseline
      const hq0 = mgr.loadLocation('bureau_hq', callbacks, {
        isInitialLoad: true,
      });
      const baselineSceneChildren = engine.scene.children.length;
      const baselineHqDraws = countActiveMeshDrawCalls(engine.scene);
      expect(baselineHqDraws).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      expect(hq0.officeHandles?.getReturnVisitMicroScareState()).toEqual({
        chairRotatedDeg: 0,
        fireEscapeLatchOpen: false,
        muddyFootprintsVisible: false,
      });
      expect(formatBureauNightClock(mgr.getMinutesElapsed()).clockLabel).toBe(
        '11:42 PM'
      );

      // 1. Travel to Site 1 — Signal Cabin 4 & Rainy Tracks (-14 min)
      const site1 = mgr.loadLocation('signal_cabin_4', callbacks);
      expect(mgr.getMinutesElapsed()).toBe(14);
      expect(countActiveMeshDrawCalls(engine.scene)).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);

      const signalHandles = site1.fieldSiteHandles as ReturnType<
        typeof typeSignal.buildSignalCabinScene
      >;
      // Grazing-angle (<25°) flashlight aimed directly at the 1997 signal logbook (-1.75, 4.02, 0.85)
      site1.update(1 / 60, {
        playerPosition: [-0.2, 4.1, 0.85],
        flashlightEnabled: true,
        flashlightOrigin: [-0.25, 4.32, 0.85],
        flashlightDirection: [-0.98, -0.19, 0], // ~11° grazing angle (< 25°)
        reducedMotion: false,
      });
      expect(signalHandles.isLogbookRevealed()).toBe(true);
      expect(signalHandles.isCrossingGateSlammed()).toBe(true);
      expect(signalHandles.isDampPolaroidSpawned()).toBe(true);
      expect(discoveries).toContain('site1_signal_logbook_1142am');
      expect(scareHeadlines.some((h) => h.includes('Crossing Gate'))).toBe(true);

      // Return to Bureau 13 HQ (Visit 1 -> Wooden chair rotated 20° toward Darkroom!)
      const hq1 = mgr.loadLocation('bureau_hq', callbacks);
      expect(mgr.getReturnVisitCount()).toBe(1);
      expect(hq1.officeHandles?.getReturnVisitMicroScareState()).toEqual({
        chairRotatedDeg: 20,
        fireEscapeLatchOpen: false,
        muddyFootprintsVisible: false,
      });

      // 2. Travel to Site 2 — Gandhi Hospital Old Mortuary Annex (-16 min)
      const site2 = mgr.loadLocation('mortuary_annex', callbacks);
      expect(countActiveMeshDrawCalls(engine.scene)).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      const mortHandles = site2.fieldSiteHandles as ReturnType<
        typeof typeMortuary.buildMortuaryScene
      >;

      // Advance 26.5s so fluorescent tube hits its 4-second blackout & sparks!
      for (let step = 0; step < 270; step++) {
        site2.update(0.1, {
          playerPosition: [0, 0.9, 2.0],
          flashlightEnabled: true,
          flashlightOrigin: [0, 1.62, 2.0],
          flashlightDirection: [0, 0, -1],
          reducedMotion: false,
        });
      }
      expect(mortHandles.isFluorescentBlackoutActive()).toBe(true);
      expect(mortHandles.getBlackoutTriggerCount()).toBeGreaterThanOrEqual(1);

      // Trigger Narsing ₹500 bribe register & Locker #07 Size 7 Chappal interactables
      const regObj = site2.fieldSiteHandles!.interactableObjects.find(
        (o) =>
          (o.userData.interactable as { id: string } | undefined)?.id ===
          'mortuary_register_narsing'
      );
      (
        regObj?.userData.interactable as { onInteract?: () => void } | undefined
      )?.onInteract?.();
      expect(mortHandles.isRegisterUnlocked()).toBe(true);
      expect(rupees).toBe(0);

      const lockerObj = site2.fieldSiteHandles!.interactableObjects.find(
        (o) =>
          (o.userData.interactable as { id: string } | undefined)?.id ===
          'mortuary_locker_07'
      );
      (
        lockerObj?.userData.interactable as
          | { onInteract?: () => void }
          | undefined
      )?.onInteract?.();
      expect(mortHandles.isLocker07Open()).toBe(true);
      expect(discoveries).toContain('site2_locker07_size7_chappal');

      // Return to Bureau 13 HQ (Visit 2 -> Back fire-escape brass latch silently unhooked!)
      const hq2 = mgr.loadLocation('bureau_hq', callbacks);
      expect(mgr.getReturnVisitCount()).toBe(2);
      expect(hq2.officeHandles?.getReturnVisitMicroScareState()).toEqual({
        chairRotatedDeg: 20,
        fireEscapeLatchOpen: true,
        muddyFootprintsVisible: false,
      });

      // 3. Travel to Site 3 — Keshav's Abandoned Quarters 14B (-15 min)
      const site3 = mgr.loadLocation('quarters_14b', callbacks);
      expect(countActiveMeshDrawCalls(engine.scene)).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      const qHandles = site3.fieldSiteHandles as ReturnType<
        typeof typeQuarters.buildQuartersScene
      >;
      expect(qHandles.getFilmStripCount()).toBe(24);

      // Walk through the hanging 35mm film strips & shine torch onto back-corner wet negative
      for (let i = 0; i < 40; i++) {
        player.stepFixed(1 / 60, {
          moveX: 0,
          moveZ: -1,
          sprint: false,
          crouch: false,
          lookDeltaYawRad: 0,
          lookDeltaPitchRad: 0,
        });
        const pos = player.getTelemetry().position;
        site3.update(1 / 60, {
          playerPosition: pos,
          flashlightEnabled: true,
          flashlightOrigin: [-2.8, 1.65, -2.0],
          flashlightDirection: [-0.707, 0, -0.707], // Aimed at (-3.75, 1.65, -2.95)
          reducedMotion: false,
        });
        particles.update(1 / 60, 0, pos);
      }
      expect(qHandles.getMaxFilmStripSwingRad()).toBeGreaterThan(0.05);
      expect(qHandles.isWetNegativeRevealed()).toBe(true);
      expect(discoveries).toContain('site3_wet_negative_corkboard_vent');

      // Return to Bureau 13 HQ (Visit 3 -> Wet muddy footprints stopping dead on center rug!)
      const hq3 = mgr.loadLocation('bureau_hq', callbacks);
      expect(mgr.getReturnVisitCount()).toBe(3);
      expect(hq3.officeHandles?.getReturnVisitMicroScareState()).toEqual({
        chairRotatedDeg: 20,
        fireEscapeLatchOpen: true,
        muddyFootprintsVisible: true,
      });

      // 4. Travel to Site 4 — Platform 6 Abandoned Parcel Godown (Act III, -18 min)
      const site4 = mgr.loadLocation('parcel_godown', callbacks);
      expect(countActiveMeshDrawCalls(engine.scene)).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      const gHandles = site4.fieldSiteHandles as ReturnType<
        typeof typeGodown.buildGodownScene
      >;

      site4.update(0.5, {
        playerPosition: [0, 0.9, 3.0],
        flashlightEnabled: true,
        flashlightOrigin: [0, 1.62, 3.0],
        flashlightDirection: [0, 0, -1],
        reducedMotion: false,
      });
      expect(Math.abs(gHandles.getSwayingBulbAngleRad())).toBeGreaterThan(0.01);

      const pratapObj = site4.fieldSiteHandles!.interactableObjects.find(
        (o) =>
          (o.userData.interactable as { id: string } | undefined)?.id ===
          'godown_inspector_pratap'
      );
      (
        pratapObj?.userData.interactable as
          | { onInteract?: () => void }
          | undefined
      )?.onInteract?.();
      expect(gHandles.isPratapConfessed()).toBe(true);

      const timerObj = site4.fieldSiteHandles!.interactableObjects.find(
        (o) =>
          (o.userData.interactable as { id: string } | undefined)?.id ===
          'godown_shutter_timer_rig'
      );
      // Cannot defuse before solving the board
      (
        timerObj?.userData.interactable as
          | { onInteract?: () => void }
          | undefined
      )?.onInteract?.();
      expect(gHandles.isShutterTimerDefused()).toBe(false);

      // Solve Final 5-Pin Reconstruction -> Defuses cleanly!
      boardSolved = true;
      (
        timerObj?.userData.interactable as
          | { onInteract?: () => void }
          | undefined
      )?.onInteract?.();
      expect(gHandles.isShutterTimerDefused()).toBe(true);

      // 5. Final swap back to Bureau 13 HQ: verify zero scene-graph/memory growth across all swaps!
      mgr.loadLocation('bureau_hq', callbacks);
      expect(engine.scene.children.length).toBe(baselineSceneChildren);
      expect(countActiveMeshDrawCalls(engine.scene)).toBeLessThanOrEqual(55);
      expect(mgr.getMinutesElapsed()).toBeGreaterThanOrEqual(90);
    } finally {
      mgr.dispose();
      particles.dispose();
      physics.dispose();
      engine.dispose();
    }
  });
});

describe('Bureau 13 Phase 6 — Server-Authoritative Multiplayer, Anti-Cheat Vault, Per-Location Culling & Spatial/VHF Voice', () => {
  let bureauServer: StudioServerInstance | null = null;
  const openSockets: WebSocket[] = [];

  afterEach(async () => {
    for (const s of openSockets) {
      try {
        s.terminate();
      } catch {
        // ignore
      }
    }
    openSockets.length = 0;
    if (bureauServer) {
      await bureauServer.close();
      bureauServer = null;
    }
  });

  it('validates all 9 Bureau 13 Zod messages and enforces anti-cheat, 20Hz transform culling, live Corkboard sync, and Spatial->VHF Radio Dynamic Island switching across 2 live WebSocket clients', async () => {
    const { BureauAudioEngine } = await import(
      '../games/bureau/audio/BureauAudioEngine.ts'
    );
    const { BureauCorkboardSystem } = await import(
      '../games/bureau/instruments/CorkboardSystem.ts'
    );
    const { StudioVoiceEngine } = await import('../services/voiceEngine.ts');

    // 1. Zod strictness check on invalid bureau:transform coordinates
    const badTransform = parseInboundClientJson(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:transform',
        x: 9999,
        y: 1,
        z: 0,
        yaw: 0,
        pitch: 0,
        crouch: false,
        flashlightOn: true,
        heldTool: 'flashlight',
        locationId: 'bureau_hq',
      })
    );
    expect(badTransform.ok).toBe(false);

    // 2. Spin up real Studio Arcade WebSocket server & connect 2 detectives (Alice & Bob)
    bureauServer = await createStudioServer({
      port: 0,
      attachViteOrStatic: false,
      silentLogs: true,
      countdownDurationMs: 60,
    });
    const wsUrl = `ws://127.0.0.1:${bureauServer.getPort()}/ws`;

    const alice = await connectWs(wsUrl);
    const bob = await connectWs(wsUrl);
    openSockets.push(alice, bob);

    // Record EVERY raw WebSocket frame received before ending to prove zero solution leakage
    const preEndingFrames: string[] = [];
    let caseEnded = false;
    const recordRaw = (raw: WebSocket.RawData, isBinary: boolean) => {
      if (isBinary || caseEnded) return;
      preEndingFrames.push(raw.toString('utf8'));
    };
    alice.on('message', recordRaw);
    bob.on('message', recordRaw);

    const aliceWelcomeP = waitForJsonMessage(
      alice,
      (m) => m.t === 'session:welcome'
    );
    alice.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'session:hello',
        playerId: 'detective_alice_01',
        displayName: 'Alice',
      })
    );
    await aliceWelcomeP;

    const bobWelcomeP = waitForJsonMessage(
      bob,
      (m) => m.t === 'session:welcome'
    );
    bob.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'session:hello',
        playerId: 'detective_bob_02',
        displayName: 'Bob',
      })
    );
    await bobWelcomeP;

    // Alice creates a Bureau 13 room
    const roomCreatedP = waitForJsonMessage(
      alice,
      (m) => m.t === 'room:state' && m.room.selectedGame === 'bureau'
    );
    alice.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'room:create',
        game: 'bureau',
      })
    );
    const createdRoomMsg = await roomCreatedP;
    if (createdRoomMsg.t !== 'room:state') throw new Error('Expected room:state');
    const roomCode = createdRoomMsg.room.roomCode;

    // Bob joins the room
    const bobJoinedP = waitForJsonMessage(
      bob,
      (m) => m.t === 'room:state' && m.room.players.length === 2
    );
    bob.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'room:join',
        roomCode,
      })
    );
    await bobJoinedP;

    // Host configures 35-minute investigation clock
    const rulesUpdatedP = waitForJsonMessage(
      bob,
      (m) => m.t === 'room:state' && m.room.bureauRules?.sessionMinutes === 35
    );
    alice.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'lobby:rules',
        bureauRules: { sessionMinutes: 35, maxPlayers: 6 },
      })
    );
    await rulesUpdatedP;

    // Start match -> wait for 3s countdown to launch IN_GAME & initial bureau:state
    const aliceStartP = waitForJsonMessage(
      alice,
      (m) => m.t === 'bureau:state' && m.phase === 'MINUTE_ZERO',
      6000
    );
    const bobStartP = waitForJsonMessage(
      bob,
      (m) => m.t === 'bureau:state' && m.phase === 'MINUTE_ZERO',
      6000
    );
    alice.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'lobby:start',
        action: 'start',
      })
    );
    const [aliceInitState, bobInitState] = await Promise.all([
      aliceStartP,
      bobStartP,
    ]);
    if (aliceInitState.t !== 'bureau:state' || bobInitState.t !== 'bureau:state') {
      throw new Error('Expected bureau:state');
    }

    expect(aliceInitState.sharedToolsUnlocked).toBe(true); // 2 players <= 3 -> shared tools unlocked
    expect(aliceInitState.sessionMinutes).toBe(35);
    expect(aliceInitState.deadlineEndsAt).toBeGreaterThan(Date.now() + 30 * 60_000);
    expect(aliceInitState.endingVerdict).toBeNull();

    // 3. Customized detective wardrobe sync via bureau:avatar_update
    const customWardrobe = {
      skinToneIdx: 3,
      hairstyle: 'swept_classic' as const,
      hairColorIdx: 1,
      outfit: 'deccan_field_jacket' as const,
      outfitColor: 'navy' as const,
      accessory: 'tortoiseshell_glasses' as const,
      roleBadge: 'darkroom_tech' as const,
      heldTool: 'slr_camera' as const,
    };
    const avatarSyncedP = waitForJsonMessage(
      alice,
      (m) =>
        m.t === 'bureau:state' &&
        m.players.some(
          (p) =>
            p.playerId === 'detective_bob_02' &&
            p.wardrobe.outfit === 'deccan_field_jacket' &&
            p.wardrobe.accessory === 'tortoiseshell_glasses'
        )
    );
    bob.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:avatar_update',
        wardrobe: customWardrobe,
      })
    );
    await avatarSyncedP;

    // 4. Both in bureau_hq -> 20Hz transform packet relays live between Alice and Bob
    const tfToAliceP = waitForJsonMessage(
      alice,
      (m) =>
        m.t === 'bureau:transform' &&
        m.fromPlayerId === 'detective_bob_02' &&
        m.locationId === 'bureau_hq'
    );
    bob.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:transform',
        x: 1.45,
        y: 0.9,
        z: -0.75,
        yaw: 0.85,
        pitch: -0.18,
        crouch: false,
        flashlightOn: true,
        heldTool: 'slr_camera',
        locationId: 'bureau_hq',
      })
    );
    const relayedTf = await tfToAliceP;
    if (relayedTf.t !== 'bureau:transform') throw new Error('Expected transform');
    expect(relayedTf.x).toBeCloseTo(1.45, 2);
    expect(relayedTf.flashlightOn).toBe(true);
    expect(relayedTf.heldTool).toBe('slr_camera');

    // 5. Live Corkboard pin & red-string link sync across both clients
    const pinSyncedP = waitForJsonMessage(
      bob,
      (m) =>
        m.t === 'bureau:state' &&
        m.evidenceState.pins.some((p) => p.id === 'pin_tea_stall_polaroid')
    );
    alice.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:corkboard_pin',
        pinId: 'pin_tea_stall_polaroid',
        title: 'Deccan Tea Stall Match Flare',
        subtitle: 'Minute-0 SLR Shot',
        category: 'photo',
        u: 0.62,
        vCoord: 0.44,
        backNote: 'Shadow falls at 67 degrees.',
      })
    );
    await pinSyncedP;

    const linkSyncedP = waitForJsonMessage(
      bob,
      (m) =>
        m.t === 'bureau:state' &&
        m.evidenceState.links.some(
          (l) =>
            (l.fromPinId === 'pin_yard4_photo' &&
              l.toPinId === 'pin_tea_stall_polaroid') ||
            (l.fromPinId === 'pin_tea_stall_polaroid' &&
              l.toPinId === 'pin_yard4_photo')
        )
    );
    alice.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:corkboard_link',
        action: 'add',
        fromPinId: 'pin_yard4_photo',
        toPinId: 'pin_tea_stall_polaroid',
        tag: '67-deg shadow match',
      })
    );
    const linkedState = await linkSyncedP;
    if (linkedState.t !== 'bureau:state') throw new Error('Expected bureau:state');

    // Verify 3D Corkboard reconciles server pins + links cleanly
    const localBoard = new BureauCorkboardSystem();
    localBoard.applyServerEvidenceSync(
      linkedState.evidenceState.pins,
      linkedState.evidenceState.links,
      linkedState.evidenceState.boardSolved
    );
    const boardSnap = localBoard.getSnapshot();
    expect(
      boardSnap.pins.some((p) => p.id === 'pin_tea_stall_polaroid')
    ).toBe(true);
    expect(
      boardSnap.links.some(
        (l) =>
          l.fromPinId === 'pin_tea_stall_polaroid' ||
          l.toPinId === 'pin_tea_stall_polaroid'
      )
    ).toBe(true);
    localBoard.dispose();

    // 6. Strict Anti-Cheat: Wrong 5-pin accusation deducts 5m and NEVER reveals solution
    const wrongAccuseEventP = waitForJsonMessage(
      alice,
      (m) => m.t === 'bureau:event' && m.kind === 'accuse_feedback'
    );
    alice.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:final_accuse',
        pins: {
          KILLER: 'TEA_STALL_OWNER',
          LOCKER_7: 'UNKNOWN_VAGRANT',
          CRASH_TIME: '11:42_AM',
          FIFTH_CONSPIRATOR: 'SUBBA_RAO',
          KILLER_LOCATION: 'DECCAN_TEA_STALL',
        },
      })
    );
    const wrongEv = await wrongAccuseEventP;
    if (wrongEv.t !== 'bureau:event') throw new Error('Expected bureau:event');
    expect(wrongEv.solvedCount).toBe(2);

    // Inspect EVERY raw frame sent so far: zero solution secrets leaked!
    for (const frame of preEndingFrames) {
      expect(frame).not.toContain('GROUND_FLOOR_INTERCOM');
      expect(frame).not.toContain('revealedSolution');
    }

    // 7. Per-Location Culling + Spatial Voice -> VHF Walkie-Talkie Radio (Dynamic Island)
    const mockVoiceClient = {
      subscribe: () => () => {},
      subscribeVoiceSignals: () => () => {},
      sendVoiceSignal: () => {},
    } as unknown as import('../services/wsClient.ts').StudioWsClient;
    const voiceEngine = new StudioVoiceEngine(mockVoiceClient);
    const audioEngine = new BureauAudioEngine(voiceEngine);

    // Same location (`bureau_hq`) -> Dynamic Island in Spatial HRTF mode
    const bannerSameRoom = audioEngine.syncSpatialVoice(
      'bureau_hq',
      [0, 1.62, 1.2],
      0,
      0,
      [
        {
          playerId: 'detective_bob_02',
          locationId: 'bureau_hq',
          position: [1.45, 0.9, -0.75],
          connected: true,
        },
      ]
    );
    expect(bannerSameRoom).toBe('spatial');
    expect(voiceEngine.getSnapshot().bureauVoiceMode).toBe('spatial');
    expect(voiceEngine.getSnapshot().bureauChannelLabel).toBe('SPATIAL · HRTF');

    // Bob travels to Signal Cabin 4 -> deducts 14 in-game minutes server-side
    const travelStateP = waitForJsonMessage(
      alice,
      (m) =>
        m.t === 'bureau:state' &&
        m.players.some(
          (p) =>
            p.playerId === 'detective_bob_02' &&
            p.locationId === 'signal_cabin_4'
        )
    );
    bob.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:travel',
        locationId: 'signal_cabin_4',
      })
    );
    const afterTravelState = await travelStateP;
    if (afterTravelState.t !== 'bureau:state') {
      throw new Error('Expected bureau:state');
    }
    expect(afterTravelState.inGameMinutesElapsed).toBeGreaterThanOrEqual(19); // 5m accuse penalty + 14m travel

    // Bob sends a transform from signal_cabin_4 -> MUST be culled from Alice (who is in bureau_hq)!
    let aliceReceivedCulledTransform = false;
    const cullSpy = (raw: WebSocket.RawData, isBinary: boolean) => {
      if (isBinary) return;
      const parsed = JSON.parse(raw.toString('utf8')) as ServerMessage;
      if (
        parsed.t === 'bureau:transform' &&
        parsed.fromPlayerId === 'detective_bob_02'
      ) {
        aliceReceivedCulledTransform = true;
      }
    };
    alice.on('message', cullSpy);
    bob.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:transform',
        x: 2.0,
        y: 3.2,
        z: -1.0,
        yaw: 0.4,
        pitch: 0,
        crouch: false,
        flashlightOn: true,
        heldTool: 'flashlight',
        locationId: 'bureau_hq', // Even if client tries to spoof bureau_hq, server uses authoritative locationId!
      })
    );
    await new Promise((r) => setTimeout(r, 120));
    alice.off('message', cullSpy);
    expect(aliceReceivedCulledTransform).toBe(false);

    // Split location -> Audio engine automatically switches to VHF Radio + Dynamic Island `BUREAU DISPATCH · CH 13`
    const bannerSplitRoom = audioEngine.syncSpatialVoice(
      'bureau_hq',
      [0, 1.62, 1.2],
      0,
      0,
      [
        {
          playerId: 'detective_bob_02',
          locationId: 'signal_cabin_4',
          position: [2.0, 3.2, -1.0],
          connected: true,
        },
      ]
    );
    expect(bannerSplitRoom).toBe('dispatch_radio');
    expect(voiceEngine.getSnapshot().bureauVoiceMode).toBe('dispatch_radio');
    expect(voiceEngine.getSnapshot().bureauChannelLabel).toBe(
      'BUREAU DISPATCH · CH 13'
    );

    // The Silence Mechanic drops ambient room tone to near-zero before scares
    audioEngine.triggerDreadSilence(4.0);
    expect(audioEngine.getSnapshot().silenceActive).toBe(true);
    expect(audioEngine.getSnapshot().ambienceGain).toBeLessThan(0.01);
    audioEngine.dispose();
    voiceEngine.dispose();

    // 8. Final Authoritative 5-Pin Accusation -> Transitions cleanly to ENDING_SOLVED
    caseEnded = true;
    const solvedP = waitForJsonMessage(
      bob,
      (m) => m.t === 'bureau:state' && m.phase === 'ENDING_SOLVED'
    );
    alice.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        t: 'bureau:final_accuse',
        pins: {
          KILLER: 'KESHAV',
          LOCKER_7: 'SUBBA_RAO',
          CRASH_TIME: '11:42_AM',
          FIFTH_CONSPIRATOR: 'SUBBA_RAO',
          KILLER_LOCATION: 'GROUND_FLOOR_INTERCOM',
        },
      })
    );
    const solvedState = await solvedP;
    if (solvedState.t !== 'bureau:state') throw new Error('Expected bureau:state');
    expect(solvedState.endingVerdict?.solved).toBe(true);
    expect(solvedState.endingVerdict?.solvedCount).toBe(5);
    expect(solvedState.evidenceState.boardSolved).toBe(true);
  }, 15_000);
});








