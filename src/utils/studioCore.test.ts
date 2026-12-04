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
  encodeCarTransformFrame,
  isU16Newer,
  parseInboundClientJson,
  type ServerMessage,
} from '../shared/protocol.ts';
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
  buildCurbRibbonBuffers,
  buildRoadRibbonBuffers,
  verifyUpwardTriangleNormals,
} from '../games/track/trackGeometry.ts';
import { simulateBotLap } from '../games/track/trackBot.ts';
import { RaycastVehicleEngine } from '../games/track/trackPhysics.ts';
import { isValidTrackId, TRACK_REGISTRY } from '../shared/trackRegistry.ts';
import { randomizeAvatarConfig } from '../ui/Avatar.tsx';
import { spring, STUDIO_SPRINGS } from '../ui/springs.ts';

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
          trackId: 'ardennes-ridge',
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
        m.room.trackRules.trackId === 'ardennes-ridge' &&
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

  it('compiles all 14 official 3D circuits, steps 120 Hz raycast vehicle physics, and relays 32-byte binary car frames during IN_GAME Track sessions', async () => {
    expect(OFFICIAL_TRACKS).toHaveLength(14);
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
    const monzaCircuit = compileTrackCircuit(
      getOfficialTrackById('lightning-park')
    );
    const vehicle = new RaycastVehicleEngine(monzaCircuit, 3);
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

  it('validates all 14 circuits (geometry, upward normals, bridge height queries, banking) and completes a clean headless bot lap on every circuit', () => {
    expect(TRACK_REGISTRY).toHaveLength(14);
    expect(isValidTrackId('non-existent-track-id')).toBe(false);

    const invalidRuleParse = parseInboundClientJson(
      JSON.stringify({
        v: 1,
        t: 'lobby:rules',
        trackRules: { trackId: 'totally-fake-circuit' },
      })
    );
    expect(invalidRuleParse.ok).toBe(false);

    for (const spec of OFFICIAL_TRACKS) {
      expect(isValidTrackId(spec.id)).toBe(true);
      const circuit = compileTrackCircuit(spec, 2.0);
      const report = validateCompiledCircuit(circuit);
      expect(report.errors, `Validation failed for ${spec.id}: ${report.errors.join('; ')}`).toEqual([]);
      expect(report.valid).toBe(true);

      const roadBuffers = buildRoadRibbonBuffers(circuit);
      const roadCheck = verifyUpwardTriangleNormals(
        roadBuffers.positions,
        roadBuffers.indices
      );
      expect(roadCheck.totalTriangles).toBeGreaterThan(0);
      expect(roadCheck.upwardTriangles).toBe(roadCheck.totalTriangles);
      expect(roadCheck.minNormalY).toBeGreaterThan(0);

      const curbBuffers = buildCurbRibbonBuffers(circuit);
      if (curbBuffers.indices.length > 0) {
        const curbCheck = verifyUpwardTriangleNormals(
          curbBuffers.positions,
          curbBuffers.indices
        );
        expect(curbCheck.upwardTriangles).toBe(curbCheck.totalTriangles);
        expect(curbCheck.minNormalY).toBeGreaterThan(0);
      }

      // Height-aware bridge vs underpass test on Ring of Eight
      if (spec.id === 'ring-of-eight') {
        const lowerQuery = queryTrackSurfaceAt(circuit, 440, 0.5, -120);
        const upperQuery = queryTrackSurfaceAt(circuit, 440, 11.5, -120);
        expect(lowerQuery.groundY).toBeLessThan(3.0);
        expect(upperQuery.groundY).toBeGreaterThan(8.5);
        expect(upperQuery.groundY - lowerQuery.groundY).toBeGreaterThanOrEqual(7.0);
      }

      // Headless bot completes a full clean lap without getting stuck
      const botRun = simulateBotLap(circuit, 'hard', 180);
      expect(botRun.completed, `Bot did not complete lap on ${spec.id}`).toBe(true);
      expect(botRun.lapTimeMs).not.toBeNull();
      expect(botRun.autoResets, `Bot got stuck on ${spec.id}`).toBe(0);
    }
  });
});

