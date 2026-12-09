import crypto from 'crypto';
import { WebSocket } from 'ws';
import {
  BACKPRESSURE_THRESHOLD_BYTES,
  DEFAULT_MAX_PLAYERS_PER_ROOM,
  DEFAULT_MAX_ROOMS,
  EMPTY_ROOM_TTL_MS,
  LOBBY_START_COUNTDOWN_MS,
  MAX_ROOM_CHAT_HISTORY,
  MAX_VOICE_PEERS,
  POST_LEAVE_CAR_FRAME_GRACE_MS,
  PROTOCOL_VERSION,
  RATE_LIMITS,
  SEAT_GRACE_PERIOD_MS,
  VOTEKICK_WINDOW_MS,
  WS_CLOSE_CODES,
} from '../src/shared/constants.ts';
import {
  type ActiveVotekick,
  type AvatarConfig,
  type BureauClientMessage,
  type BureauRules,
  type ChatEntry,
  decodeCarTransformFrame,
  DEFAULT_BUREAU_RULES,
  DEFAULT_SKETCH_RULES,
  DEFAULT_TRACK_RULES,
  isU16Newer,
  type LobbyModerateMessage,
  type LobbyRulesMessage,
  type ProtocolErrorCode,
  type PublicPlayer,
  rewriteCarFramePlayerIdx,
  type RoomPhase,
  type RoomSnapshot,
  type ServerMessage,
  type SketchOp,
  type SketchRules,
  type StudioGameId,
  type TrackEventClientMessage,
  type TrackRules,
  type VoiceSignalMessage,
} from '../src/shared/protocol.ts';
import {
  deduplicateDisplayName,
  generateRoomCode,
} from '../src/shared/validators.ts';
import { BureauRoomAdapter } from './bureau.ts';
import {
  RoomGuessLockoutTracker,
  SlidingWindowLimiter,
} from './rateLimit.ts';
import { RoomSketchSession } from './sketchEngine.ts';
import { RoomTrackSession } from './track.ts';
import { VoiceSignalRouter } from './voiceSignal.ts';

export const DEFAULT_SERVER_AVATAR: AvatarConfig = {
  tone: 0,
  eyes: 0,
  mouth: 0,
  accessory: 0,
};

export interface ConnectedClientSession {
  readonly connId: string;
  readonly generation: number;
  readonly ws: WebSocket;
  readonly ip: string;
  playerId: string | null;
  sessionToken: string | null;
  displayName: string;
  avatar: AvatarConfig;
  roomCode: string | null;
  lastPongMs: number;
  lastLeftTrackAtMs: number | null;
}

export interface RoomSeat {
  readonly playerId: string;
  sessionToken: string;
  displayName: string;
  avatar: AvatarConfig;
  playerIdx: number;
  isHost: boolean;
  ready: boolean;
  voiceJoined: boolean;
  voiceSpeaking: boolean;
  isSpectator: boolean;
  connected: boolean;
  inGracePeriod: boolean;
  readonly joinedAtMs: number;
  activeConnId: string | null;
  activeGeneration: number;
  activeSocket: WebSocket | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
  lastBinarySeq: number | null;
  lastBinaryTimestamp: number | null;
}

export interface InternalVotekick {
  readonly targetPlayerId: string;
  readonly voterIds: Set<string>;
  readonly endsAtMs: number;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface RoomAdapterContext {
  readonly room: ManagedRoom;
  sendToSeat(seat: RoomSeat, msg: ServerMessage): void;
  sendErrorToSession(
    session: ConnectedClientSession,
    code: ProtocolErrorCode,
    message: string,
    refType?: string
  ): void;
  recordViolation(session: ConnectedClientSession, reason: string): void;
}

export interface RoomAdapter {
  readonly kind: 'lobby-chat' | 'test-binary-relay';
  onBinaryFrame(
    ctx: RoomAdapterContext,
    senderSeat: RoomSeat,
    senderSession: ConnectedClientSession,
    rawBytes: Uint8Array
  ): void;
}

export class LobbyChatAdapter implements RoomAdapter {
  public readonly kind = 'lobby-chat' as const;
  private readonly carFrameLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.carFramesPerConnection.limit,
    RATE_LIMITS.carFramesPerConnection.windowMs
  );

  public onBinaryFrame(
    ctx: RoomAdapterContext,
    senderSeat: RoomSeat,
    senderSession: ConnectedClientSession,
    rawBytes: Uint8Array
  ): void {
    // When the room is actively racing in Track (IN_GAME), validate and relay 32-byte car transform frames
    if (
      ctx.room.phase === 'IN_GAME' &&
      ctx.room.selectedGame === 'track' &&
      !senderSeat.isSpectator
    ) {
      if (!this.carFrameLimiter.tryConsume(senderSession.connId)) {
        return;
      }

      const decoded = decodeCarTransformFrame(rawBytes);
      if (!decoded.ok) {
        ctx.recordViolation(senderSession, decoded.reason);
        ctx.sendErrorToSession(
          senderSession,
          decoded.code,
          decoded.reason,
          'binary:car'
        );
        return;
      }

      const { seq, timestamp, matchSeq } = decoded.frame;
      if (
        matchSeq !== undefined &&
        matchSeq !== (ctx.room.matchSeq & 0xff)
      ) {
        return;
      }
      if (
        senderSeat.lastBinarySeq !== null &&
        !isU16Newer(seq, senderSeat.lastBinarySeq)
      ) {
        return;
      }
      if (
        senderSeat.lastBinaryTimestamp !== null &&
        !isU16Newer(timestamp, senderSeat.lastBinaryTimestamp)
      ) {
        return;
      }

      senderSeat.lastBinarySeq = seq;
      senderSeat.lastBinaryTimestamp = timestamp;
      ctx.room.trackSession?.onBinaryCarFrame(
        senderSeat.playerId,
        decoded.frame
      );

      const authoritativeBytes = rewriteCarFramePlayerIdx(
        rawBytes,
        senderSeat.playerIdx
      );

      for (const peerSeat of ctx.room.seats.values()) {
        if (peerSeat.playerId === senderSeat.playerId) continue;
        const peerSocket = peerSeat.activeSocket;
        if (!peerSocket || peerSocket.readyState !== WebSocket.OPEN) continue;

        if (peerSocket.bufferedAmount > BACKPRESSURE_THRESHOLD_BYTES) {
          continue;
        }

        peerSocket.send(authoritativeBytes, { binary: true });
      }
      return;
    }

    // Silently drop valid trailing binary car frames arriving within 1,500 ms of leaving IN_GAME
    // (covers host Return-to-Lobby transitions, per-connection room:leave, and rapid rejoin into LOBBY/spectator).
    const nowMs = Date.now();
    const inRoomGrace =
      (ctx.room.phase === 'LOBBY' || ctx.room.phase === 'COUNTDOWN') &&
      ctx.room.lastLeftInGameAtMs !== null &&
      nowMs - ctx.room.lastLeftInGameAtMs <= POST_LEAVE_CAR_FRAME_GRACE_MS;
    const inConnGrace =
      senderSession.lastLeftTrackAtMs !== null &&
      nowMs - senderSession.lastLeftTrackAtMs <= POST_LEAVE_CAR_FRAME_GRACE_MS;

    if (inRoomGrace || inConnGrace) {
      const decoded = decodeCarTransformFrame(rawBytes);
      if (decoded.ok) {
        return;
      }
      ctx.recordViolation(senderSession, decoded.reason);
      ctx.sendErrorToSession(
        senderSession,
        decoded.code,
        decoded.reason,
        'binary:car'
      );
      return;
    }

    ctx.recordViolation(
      senderSession,
      'Binary frames are not accepted in lobby-chat rooms.'
    );
    ctx.sendErrorToSession(
      senderSession,
      'bad_frame',
      'Binary frames are not accepted in the lobby.',
      'binary'
    );
  }
}

export class TestBinaryRelayAdapter implements RoomAdapter {
  public readonly kind = 'test-binary-relay' as const;
  private readonly carFrameLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.carFramesPerConnection.limit,
    RATE_LIMITS.carFramesPerConnection.windowMs
  );

  public onBinaryFrame(
    ctx: RoomAdapterContext,
    senderSeat: RoomSeat,
    senderSession: ConnectedClientSession,
    rawBytes: Uint8Array
  ): void {
    if (!this.carFrameLimiter.tryConsume(senderSession.connId)) {
      return;
    }

    const decoded = decodeCarTransformFrame(rawBytes);
    if (!decoded.ok) {
      ctx.recordViolation(senderSession, decoded.reason);
      ctx.sendErrorToSession(
        senderSession,
        decoded.code,
        decoded.reason,
        'binary:car'
      );
      return;
    }

    const { seq, timestamp } = decoded.frame;

    if (
      senderSeat.lastBinarySeq !== null &&
      !isU16Newer(seq, senderSeat.lastBinarySeq)
    ) {
      return;
    }
    if (
      senderSeat.lastBinaryTimestamp !== null &&
      !isU16Newer(timestamp, senderSeat.lastBinaryTimestamp)
    ) {
      return;
    }

    senderSeat.lastBinarySeq = seq;
    senderSeat.lastBinaryTimestamp = timestamp;

    const authoritativeBytes = rewriteCarFramePlayerIdx(
      rawBytes,
      senderSeat.playerIdx
    );

    for (const peerSeat of ctx.room.seats.values()) {
      if (peerSeat.playerId === senderSeat.playerId) continue;
      const peerSocket = peerSeat.activeSocket;
      if (!peerSocket || peerSocket.readyState !== WebSocket.OPEN) continue;

      if (peerSocket.bufferedAmount > BACKPRESSURE_THRESHOLD_BYTES) {
        continue;
      }

      peerSocket.send(authoritativeBytes, { binary: true });
    }
  }
}

export interface ManagedRoom {
  readonly roomCode: string;
  hostId: string;
  stateSeq: number;
  matchSeq: number;
  selectedGame: StudioGameId;
  phase: RoomPhase;
  lastLeftInGameAtMs: number | null;
  countdownEndsAtMs: number | null;
  countdownTimer: ReturnType<typeof setTimeout> | null;
  sketchRules: SketchRules;
  trackRules: TrackRules;
  bureauRules: BureauRules;
  readonly bannedPlayerIds: Set<string>;
  readonly votekicks: Map<string, InternalVotekick>;
  readonly seats: Map<string, RoomSeat>;
  readonly chatHistory: ChatEntry[];
  readonly adapter: RoomAdapter;
  sketchSession: RoomSketchSession | null;
  trackSession: RoomTrackSession | null;
  bureauSession: BureauRoomAdapter | null;
  emptyCleanupTimer: ReturnType<typeof setTimeout> | null;
}

export interface RoomRegistryOptions {
  readonly maxRooms?: number;
  readonly maxPlayersPerRoom?: number;
  readonly seatGracePeriodMs?: number;
  readonly emptyRoomTtlMs?: number;
  readonly countdownDurationMs?: number;
  readonly votekickWindowMs?: number;
  readonly createAdapter?: (roomCode: string) => RoomAdapter;
  readonly onViolation?: (session: ConnectedClientSession, reason: string) => void;
  readonly sendJson?: (ws: WebSocket, msg: ServerMessage) => void;
}

export class RoomRegistry {
  private readonly rooms = new Map<string, ManagedRoom>();
  private readonly maxRooms: number;
  private readonly maxPlayersPerRoom: number;
  private readonly seatGracePeriodMs: number;
  private readonly emptyRoomTtlMs: number;
  private readonly countdownDurationMs: number;
  private readonly votekickWindowMs: number;
  private readonly createAdapter: (roomCode: string) => RoomAdapter;
  private readonly onViolation: (session: ConnectedClientSession, reason: string) => void;
  private readonly sendJson: (ws: WebSocket, msg: ServerMessage) => void;
  private readonly voiceRouter: VoiceSignalRouter;

  private readonly roomCreateIpLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.roomCreatesPerIp.limit,
    RATE_LIMITS.roomCreatesPerIp.windowMs
  );
  private readonly roomJoinIpLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.roomJoinsPerIp.limit,
    RATE_LIMITS.roomJoinsPerIp.windowMs
  );
  private readonly chatConnLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.chatPerConnection.limit,
    RATE_LIMITS.chatPerConnection.windowMs
  );
  private readonly sketchOpsConnLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.sketchOpsPerConnection.limit,
    RATE_LIMITS.sketchOpsPerConnection.windowMs
  );
  private readonly guessLockout = new RoomGuessLockoutTracker();

  constructor(options: RoomRegistryOptions = {}) {
    this.maxRooms = options.maxRooms ?? DEFAULT_MAX_ROOMS;
    this.maxPlayersPerRoom = options.maxPlayersPerRoom ?? DEFAULT_MAX_PLAYERS_PER_ROOM;
    this.seatGracePeriodMs = options.seatGracePeriodMs ?? SEAT_GRACE_PERIOD_MS;
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? EMPTY_ROOM_TTL_MS;
    this.countdownDurationMs = options.countdownDurationMs ?? LOBBY_START_COUNTDOWN_MS;
    this.votekickWindowMs = options.votekickWindowMs ?? VOTEKICK_WINDOW_MS;
    this.createAdapter = options.createAdapter ?? (() => new LobbyChatAdapter());
    this.onViolation = options.onViolation ?? (() => {});
    this.sendJson =
      options.sendJson ??
      ((ws, msg) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      });
    this.voiceRouter = new VoiceSignalRouter(this.sendJson, (room) => {
      this.broadcastRoomState(room);
    });
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public getRoom(roomCode: string): ManagedRoom | undefined {
    return this.rooms.get(roomCode);
  }

  public sendError(
    session: ConnectedClientSession,
    code: ProtocolErrorCode,
    message: string,
    refType?: string
  ): void {
    this.sendJson(session.ws, {
      v: PROTOCOL_VERSION,
      t: 'sys:error',
      code,
      message,
      ...(refType ? { refType } : {}),
    });
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 64; attempt++) {
      const candidate = generateRoomCode((n) => crypto.randomBytes(n));
      if (!this.rooms.has(candidate)) {
        return candidate;
      }
    }
    throw new Error('Failed to allocate unique room code.');
  }

  private allocatePlayerIdx(room: ManagedRoom): number {
    const used = new Set<number>();
    for (const seat of room.seats.values()) {
      used.add(seat.playerIdx);
    }
    for (let idx = 0; idx < 256; idx++) {
      if (!used.has(idx)) return idx;
    }
    return 0;
  }

  private getEffectiveMaxPlayers(room: ManagedRoom): number {
    const ruleCap =
      room.selectedGame === 'sketch'
        ? room.sketchRules.maxPlayers
        : room.selectedGame === 'bureau'
          ? room.bureauRules.maxPlayers
          : room.trackRules.maxPlayers;
    return Math.min(this.maxPlayersPerRoom, ruleCap);
  }

  public updateProfile(
    session: ConnectedClientSession,
    displayName: string,
    avatar: AvatarConfig
  ): void {
    session.displayName = displayName;
    session.avatar = avatar;

    if (!session.roomCode || !session.playerId) return;
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    const seat = room.seats.get(session.playerId);
    if (!seat || seat.activeGeneration !== session.generation) return;

    const otherNames: string[] = [];
    for (const [peerId, peerSeat] of room.seats.entries()) {
      if (peerId !== session.playerId) {
        otherNames.push(peerSeat.displayName);
      }
    }
    const deduplicated = deduplicateDisplayName(displayName, otherNames);
    seat.displayName = deduplicated;
    seat.avatar = avatar;
    session.displayName = deduplicated;

    room.stateSeq += 1;
    this.broadcastRoomState(room);
  }

  public createRoom(
    session: ConnectedClientSession,
    desiredDisplayName?: string,
    desiredAvatar?: AvatarConfig,
    initialGame: StudioGameId = 'sketch'
  ): ManagedRoom | null {
    if (!session.playerId || !session.sessionToken) {
      this.sendError(
        session,
        'unauthorized',
        'Complete session handshake before creating a room.',
        'room:create'
      );
      return null;
    }

    if (!this.roomCreateIpLimiter.tryConsume(session.ip)) {
      this.sendError(
        session,
        'rate_limited',
        'Too many rooms created recently. Wait a moment and try again.',
        'room:create'
      );
      return null;
    }

    if (this.rooms.size >= this.maxRooms) {
      this.sendError(
        session,
        'server_busy',
        'All studio rooms are currently in use. Try again shortly.',
        'room:create'
      );
      return null;
    }

    if (session.roomCode) {
      this.leaveRoom(session, 'Joined another room.');
    }

    const roomCode = this.generateUniqueRoomCode();
    const displayName = desiredDisplayName ?? session.displayName;
    const avatar = desiredAvatar ?? session.avatar;
    session.displayName = displayName;
    session.avatar = avatar;

    const nowMs = Date.now();
    const hostSeat: RoomSeat = {
      playerId: session.playerId,
      sessionToken: session.sessionToken,
      displayName,
      avatar,
      playerIdx: 0,
      isHost: true,
      ready: true,
      voiceJoined: false,
      voiceSpeaking: false,
      isSpectator: false,
      connected: true,
      inGracePeriod: false,
      joinedAtMs: nowMs,
      activeConnId: session.connId,
      activeGeneration: session.generation,
      activeSocket: session.ws,
      graceTimer: null,
      lastBinarySeq: null,
      lastBinaryTimestamp: null,
    };

    const room: ManagedRoom = {
      roomCode,
      hostId: session.playerId,
      stateSeq: 1,
      matchSeq: 0,
      selectedGame: initialGame,
      phase: 'LOBBY',
      lastLeftInGameAtMs: null,
      countdownEndsAtMs: null,
      countdownTimer: null,
      sketchRules: {
        ...DEFAULT_SKETCH_RULES,
        maxPlayers: Math.min(this.maxPlayersPerRoom, DEFAULT_SKETCH_RULES.maxPlayers),
      },
      trackRules: {
        ...DEFAULT_TRACK_RULES,
        maxPlayers: Math.min(this.maxPlayersPerRoom, DEFAULT_TRACK_RULES.maxPlayers),
      },
      bureauRules: {
        ...DEFAULT_BUREAU_RULES,
        maxPlayers: Math.min(this.maxPlayersPerRoom, DEFAULT_BUREAU_RULES.maxPlayers),
      },
      bannedPlayerIds: new Set<string>(),
      votekicks: new Map<string, InternalVotekick>(),
      seats: new Map([[session.playerId, hostSeat]]),
      chatHistory: [],
      adapter: this.createAdapter(roomCode),
      sketchSession: null,
      trackSession: null,
      bureauSession: null,
      emptyCleanupTimer: null,
    };

    this.rooms.set(roomCode, room);
    session.roomCode = roomCode;

    this.broadcastRoomState(room);
    return room;
  }

  public quickPlayRoom(
    session: ConnectedClientSession,
    desiredDisplayName?: string,
    desiredAvatar?: AvatarConfig,
    preferredGame?: StudioGameId
  ): ManagedRoom | null {
    if (!session.playerId || !session.sessionToken) {
      this.sendError(
        session,
        'unauthorized',
        'Complete session handshake before starting Quick-Play.',
        'room:quickplay'
      );
      return null;
    }

    // Look for an open room in LOBBY phase that hasn't banned this player
    for (const candidate of this.rooms.values()) {
      if (candidate.bannedPlayerIds.has(session.playerId)) continue;
      if (preferredGame && candidate.selectedGame !== preferredGame) continue;
      const cap = this.getEffectiveMaxPlayers(candidate);
      if (candidate.seats.size < cap || candidate.seats.has(session.playerId)) {
        return this.joinRoom(
          session,
          candidate.roomCode,
          desiredDisplayName,
          session.sessionToken,
          desiredAvatar
        );
      }
    }

    return this.createRoom(
      session,
      desiredDisplayName,
      desiredAvatar,
      preferredGame ?? 'sketch'
    );
  }

  public joinRoom(
    session: ConnectedClientSession,
    roomCode: string,
    desiredDisplayName?: string,
    providedToken?: string,
    desiredAvatar?: AvatarConfig
  ): ManagedRoom | null {
    if (!session.playerId || !session.sessionToken) {
      this.sendError(
        session,
        'unauthorized',
        'Complete session handshake before joining a room.',
        'room:join'
      );
      return null;
    }

    if (this.guessLockout.isLockedOut(session.ip)) {
      this.sendError(
        session,
        'locked_out',
        'Too many invalid room code attempts. Wait 60 seconds before trying again.',
        'room:join'
      );
      return null;
    }

    if (!this.roomJoinIpLimiter.tryConsume(session.ip)) {
      this.sendError(
        session,
        'rate_limited',
        'Joining rooms too quickly. Wait a few seconds and try again.',
        'room:join'
      );
      return null;
    }

    const room = this.rooms.get(roomCode);
    if (!room) {
      const locked = this.guessLockout.recordFailedGuess(session.ip);
      if (locked) {
        this.sendError(
          session,
          'locked_out',
          'Too many invalid room code attempts. Wait 60 seconds before trying again.',
          'room:join'
        );
      } else {
        this.sendError(
          session,
          'room_not_found',
          `Room ${roomCode} was not found. Check the 6-character code and try again.`,
          'room:join'
        );
      }
      return null;
    }

    if (room.bannedPlayerIds.has(session.playerId)) {
      this.sendError(
        session,
        'room_banned',
        'You have been banned from this room by the host.',
        'room:join'
      );
      return null;
    }

    if (room.emptyCleanupTimer) {
      clearTimeout(room.emptyCleanupTimer);
      room.emptyCleanupTimer = null;
    }

    const existingSeat = room.seats.get(session.playerId);
    if (existingSeat) {
      const candidateToken = providedToken ?? session.sessionToken;
      if (candidateToken !== existingSeat.sessionToken) {
        this.onViolation(session, 'Forged sessionToken on seat reclaim.');
        this.sendError(
          session,
          'unauthorized',
          'Seat belongs to an active session with a different token.',
          'room:join'
        );
        return null;
      }

      if (
        existingSeat.activeSocket &&
        existingSeat.activeSocket !== session.ws &&
        existingSeat.activeSocket.readyState === WebSocket.OPEN
      ) {
        existingSeat.activeSocket.close(
          WS_CLOSE_CODES.SESSION_SUPERSEDED,
          'session_superseded'
        );
      }

      if (existingSeat.graceTimer) {
        clearTimeout(existingSeat.graceTimer);
        existingSeat.graceTimer = null;
      }

      const otherNames: string[] = [];
      for (const [peerId, peerSeat] of room.seats.entries()) {
        if (peerId !== session.playerId) {
          otherNames.push(peerSeat.displayName);
        }
      }
      const baseName = desiredDisplayName ?? existingSeat.displayName;
      const finalName = deduplicateDisplayName(baseName, otherNames);
      const avatar = desiredAvatar ?? existingSeat.avatar;

      existingSeat.displayName = finalName;
      existingSeat.avatar = avatar;
      existingSeat.connected = true;
      existingSeat.inGracePeriod = false;
      existingSeat.activeConnId = session.connId;
      existingSeat.activeGeneration = session.generation;
      existingSeat.activeSocket = session.ws;

      session.displayName = finalName;
      session.avatar = avatar;
      session.roomCode = roomCode;

      room.stateSeq += 1;
      this.broadcastRoomState(room, session.playerId);
      if (room.sketchSession && room.phase === 'IN_GAME') {
        room.sketchSession.syncSeat(existingSeat);
      }
      if (room.bureauSession && room.phase === 'IN_GAME') {
        room.bureauSession.syncSeat(existingSeat);
      }
      return room;
    }

    const effectiveCap = this.getEffectiveMaxPlayers(room);
    if (room.seats.size >= effectiveCap) {
      this.sendError(
        session,
        'room_full',
        `Room ${roomCode} is full (${effectiveCap} players maximum).`,
        'room:join'
      );
      return null;
    }

    if (session.roomCode && session.roomCode !== roomCode) {
      this.leaveRoom(session, 'Switched rooms.');
    }

    const existingNames = Array.from(room.seats.values()).map((s) => s.displayName);
    const desiredName = desiredDisplayName ?? session.displayName;
    const deduplicatedName = deduplicateDisplayName(desiredName, existingNames);
    const avatar = desiredAvatar ?? session.avatar;

    session.displayName = deduplicatedName;
    session.avatar = avatar;

    const isFirstSeat = room.seats.size === 0;
    const isLateJoinSpectator = room.phase === 'IN_GAME';

    const newSeat: RoomSeat = {
      playerId: session.playerId,
      sessionToken: providedToken ?? session.sessionToken,
      displayName: deduplicatedName,
      avatar,
      playerIdx: this.allocatePlayerIdx(room),
      isHost: isFirstSeat,
      ready: isFirstSeat,
      voiceJoined: false,
      voiceSpeaking: false,
      isSpectator: isLateJoinSpectator,
      connected: true,
      inGracePeriod: false,
      joinedAtMs: Date.now(),
      activeConnId: session.connId,
      activeGeneration: session.generation,
      activeSocket: session.ws,
      graceTimer: null,
      lastBinarySeq: null,
      lastBinaryTimestamp: null,
    };

    if (isFirstSeat) {
      room.hostId = newSeat.playerId;
    }

    room.seats.set(session.playerId, newSeat);
    session.roomCode = roomCode;

    // If room now exceeds 8 players, automatically disable voice for all seats
    if (room.seats.size > MAX_VOICE_PEERS) {
      for (const s of room.seats.values()) {
        s.voiceJoined = false;
        s.voiceSpeaking = false;
      }
    }

    room.stateSeq += 1;
    this.broadcastRoomState(room);
    if (room.sketchSession && room.phase === 'IN_GAME') {
      room.sketchSession.syncSeat(newSeat);
    }
    if (room.bureauSession && room.phase === 'IN_GAME') {
      room.bureauSession.syncSeat(newSeat);
    }
    return room;
  }

  public leaveRoom(session: ConnectedClientSession, reason = 'Left room.'): void {
    const roomCode = session.roomCode;
    if (!roomCode || !session.playerId) {
      this.sendError(
        session,
        'not_in_room',
        'You are not currently in a room.',
        'room:leave'
      );
      return;
    }

    session.roomCode = null;
    const room = this.rooms.get(roomCode);
    if (!room) return;

    const seat = room.seats.get(session.playerId);
    if (!seat) return;

    if (seat.activeGeneration !== session.generation) {
      return;
    }

    if (room.phase === 'IN_GAME' && room.selectedGame === 'track') {
      session.lastLeftTrackAtMs = Date.now();
    }

    this.evictSeatFromRoom(room, session.playerId);
    room.sketchSession?.handlePlayerLeft(session.playerId);
    room.bureauSession?.handlePlayerLeft(session.playerId, session.connId);

    this.sendJson(session.ws, {
      v: PROTOCOL_VERSION,
      t: 'room:left',
      roomCode,
      reason,
    });

    this.reconcileRoomHostAndLifecycle(room);
  }

  private evictSeatFromRoom(room: ManagedRoom, targetPlayerId: string): RoomSeat | null {
    const seat = room.seats.get(targetPlayerId);
    if (!seat) return null;

    if (seat.graceTimer) {
      clearTimeout(seat.graceTimer);
      seat.graceTimer = null;
    }

    room.seats.delete(targetPlayerId);

    // Cancel any active votekick targeting this player
    const vk = room.votekicks.get(targetPlayerId);
    if (vk) {
      if (vk.timer) clearTimeout(vk.timer);
      room.votekicks.delete(targetPlayerId);
    }

    // Remove this player's votes from any other active votekicks
    for (const otherVk of room.votekicks.values()) {
      otherVk.voterIds.delete(targetPlayerId);
    }

    return seat;
  }

  public handleLobbyReady(session: ConnectedClientSession, ready: boolean): void {
    const room = this.requireActiveRoomSeat(session, 'lobby:ready');
    if (!room) return;
    const seat = room.seats.get(session.playerId!)!;
    seat.ready = ready;

    // If a player un-readies during countdown, cancel the countdown
    if (!ready && room.phase === 'COUNTDOWN') {
      this.cancelStartCountdown(room);
    }

    room.stateSeq += 1;
    this.broadcastRoomState(room);
  }

  public handleLobbyGame(
    session: ConnectedClientSession,
    game: StudioGameId
  ): void {
    const room = this.requireHostSeat(session, 'lobby:game');
    if (!room) return;

    if (game === 'track' && room.seats.size > room.trackRules.maxPlayers) {
      this.sendError(
        session,
        'invalid_input',
        `Track supports at most ${room.trackRules.maxPlayers} players (room currently has ${room.seats.size}).`,
        'lobby:game'
      );
      return;
    }

    if (game === 'bureau' && room.seats.size > room.bureauRules.maxPlayers) {
      this.sendError(
        session,
        'invalid_input',
        `Bureau 13 supports at most ${room.bureauRules.maxPlayers} players (room currently has ${room.seats.size}).`,
        'lobby:game'
      );
      return;
    }

    room.selectedGame = game;
    if (room.phase === 'COUNTDOWN') {
      this.cancelStartCountdown(room);
    }
    room.stateSeq += 1;
    this.broadcastRoomState(room);
  }

  public handleLobbyRules(
    session: ConnectedClientSession,
    msg: LobbyRulesMessage
  ): void {
    const room = this.requireHostSeat(session, 'lobby:rules');
    if (!room) return;

    if (msg.sketchRules) {
      const nextMax =
        msg.sketchRules.maxPlayers ?? room.sketchRules.maxPlayers;
      if (nextMax < room.seats.size) {
        this.sendError(
          session,
          'invalid_input',
          `Cannot set max players below current room size (${room.seats.size}).`,
          'lobby:rules'
        );
        return;
      }
      room.sketchRules = {
        ...room.sketchRules,
        ...msg.sketchRules,
        maxPlayers: Math.min(this.maxPlayersPerRoom, nextMax),
      };
    }

    if (msg.trackRules) {
      const nextMax =
        msg.trackRules.maxPlayers ?? room.trackRules.maxPlayers;
      if (nextMax < room.seats.size) {
        this.sendError(
          session,
          'invalid_input',
          `Cannot set max players below current room size (${room.seats.size}).`,
          'lobby:rules'
        );
        return;
      }
      room.trackRules = {
        ...room.trackRules,
        ...msg.trackRules,
        maxPlayers: Math.min(this.maxPlayersPerRoom, nextMax),
      };
    }

    if (msg.bureauRules) {
      const nextMax =
        msg.bureauRules.maxPlayers ?? room.bureauRules.maxPlayers;
      if (nextMax < room.seats.size) {
        this.sendError(
          session,
          'invalid_input',
          `Cannot set max players below current room size (${room.seats.size}).`,
          'lobby:rules'
        );
        return;
      }
      room.bureauRules = {
        ...room.bureauRules,
        ...msg.bureauRules,
        maxPlayers: Math.min(this.maxPlayersPerRoom, nextMax),
      };
    }

    room.stateSeq += 1;
    this.broadcastRoomState(room);
  }

  public handleLobbyStart(
    session: ConnectedClientSession,
    action: 'start' | 'cancel'
  ): void {
    const room = this.requireHostSeat(session, 'lobby:start');
    if (!room) return;

    if (action === 'cancel') {
      const wasInGame = room.phase === 'IN_GAME';
      this.cancelStartCountdown(room);
      this.stopSketchSession(room);
      this.stopTrackSession(room);
      this.stopBureauSession(room);
      room.phase = 'LOBBY';
      if (wasInGame) {
        const leftAtMs = Date.now();
        room.lastLeftInGameAtMs = leftAtMs;
        if (room.selectedGame === 'track') {
          session.lastLeftTrackAtMs = leftAtMs;
        }
      }
      for (const s of room.seats.values()) {
        s.isSpectator = false;
      }
      room.stateSeq += 1;
      this.broadcastRoomState(room);
      return;
    }

    const connectedSeats = Array.from(room.seats.values()).filter(
      (s) => s.connected
    );
    const minPlayersRequired = room.selectedGame === 'sketch' ? 2 : 1;
    if (connectedSeats.length < minPlayersRequired) {
      this.sendError(
        session,
        'invalid_input',
        `At least ${minPlayersRequired} connected player${
          minPlayersRequired > 1 ? 's are' : ' is'
        } required to start a match.`,
        'lobby:start'
      );
      return;
    }

    this.cancelStartCountdown(room);
    this.stopSketchSession(room);
    this.stopTrackSession(room);
    this.stopBureauSession(room);
    room.phase = 'COUNTDOWN';
    room.countdownEndsAtMs = Date.now() + this.countdownDurationMs;

    room.countdownTimer = setTimeout(() => {
      const current = this.rooms.get(room.roomCode);
      if (!current || current.phase !== 'COUNTDOWN') return;
      current.phase = 'IN_GAME';
      current.matchSeq += 1;
      current.countdownEndsAtMs = null;
      current.countdownTimer = null;
      for (const seat of current.seats.values()) {
        seat.lastBinarySeq = null;
        seat.lastBinaryTimestamp = null;
      }
      current.stateSeq += 1;
      this.broadcastRoomState(current);
      if (current.selectedGame === 'sketch') {
        this.startSketchSession(current);
      } else if (current.selectedGame === 'track') {
        this.startTrackSession(current);
      } else if (current.selectedGame === 'bureau') {
        this.startBureauSession(current);
      }
    }, this.countdownDurationMs);

    room.stateSeq += 1;
    this.broadcastRoomState(room);
  }

  private startSketchSession(room: ManagedRoom): void {
    this.stopSketchSession(room);
    const sketchSession = new RoomSketchSession(room, {
      sendToSeat: (seat, msg) => {
        if (seat.connected && seat.activeSocket) {
          this.sendJson(seat.activeSocket, msg);
        }
      },
      broadcastSystemChat: (targetRoom, text) => {
        this.broadcastSystemChat(targetRoom, text);
      },
      onMatchFinished: () => {
        // Clients remain on the podium screen until host returns to lobby or starts again
      },
    });
    room.sketchSession = sketchSession;
    sketchSession.start();
  }

  private stopSketchSession(room: ManagedRoom): void {
    if (room.sketchSession) {
      room.sketchSession.dispose();
      room.sketchSession = null;
    }
  }

  private startTrackSession(room: ManagedRoom): void {
    this.stopTrackSession(room);
    const roster = Array.from(room.seats.values()).map((seat) => ({
      playerId: seat.playerId,
      playerIdx: seat.playerIdx,
      displayName: seat.displayName,
      isSpectator: seat.isSpectator,
    }));
    room.trackSession = new RoomTrackSession(
      room.matchSeq,
      room.trackRules,
      roster,
      (msg) => {
        for (const peerSeat of room.seats.values()) {
          if (peerSeat.connected && peerSeat.activeSocket) {
            this.sendJson(peerSeat.activeSocket, msg);
          }
        }
      }
    );
  }

  private stopTrackSession(room: ManagedRoom): void {
    if (room.trackSession) {
      room.trackSession.dispose();
      room.trackSession = null;
    }
  }

  private startBureauSession(room: ManagedRoom): void {
    this.stopBureauSession(room);
    const bureauSession = new BureauRoomAdapter(room, room.bureauRules, {
      sendToSeat: (seat, msg) => {
        if (seat.connected && seat.activeSocket) {
          this.sendJson(seat.activeSocket, msg);
        }
      },
      broadcastSystemChat: (targetRoom, text) => {
        this.broadcastSystemChat(targetRoom, text);
      },
    });
    room.bureauSession = bureauSession;
    bureauSession.start();
  }

  private stopBureauSession(room: ManagedRoom): void {
    if (room.bureauSession) {
      room.bureauSession.dispose();
      room.bureauSession = null;
    }
  }

  private broadcastSystemChat(room: ManagedRoom, text: string): void {
    const entry: ChatEntry = {
      id: crypto.randomUUID(),
      roomCode: room.roomCode,
      playerId: 'system',
      displayName: 'Studio',
      text,
      serverTimeMs: Date.now(),
      system: true,
    };

    room.chatHistory.push(entry);
    if (room.chatHistory.length > MAX_ROOM_CHAT_HISTORY) {
      room.chatHistory.splice(0, room.chatHistory.length - MAX_ROOM_CHAT_HISTORY);
    }

    const broadcastMsg: ServerMessage = {
      v: PROTOCOL_VERSION,
      t: 'chat:message',
      message: entry,
    };

    for (const peerSeat of room.seats.values()) {
      if (peerSeat.connected && peerSeat.activeSocket) {
        this.sendJson(peerSeat.activeSocket, broadcastMsg);
      }
    }
  }

  private cancelStartCountdown(room: ManagedRoom): void {
    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }
    room.countdownEndsAtMs = null;
    if (room.phase === 'COUNTDOWN') {
      room.phase = 'LOBBY';
    }
  }

  public handleLobbyModerate(
    session: ConnectedClientSession,
    msg: LobbyModerateMessage
  ): void {
    const room = this.requireActiveRoomSeat(session, 'lobby:moderate');
    if (!room) return;

    const actorId = session.playerId!;
    const targetSeat = room.seats.get(msg.targetPlayerId);
    if (!targetSeat) {
      this.sendError(
        session,
        'invalid_input',
        'Target player is not in this room.',
        'lobby:moderate'
      );
      return;
    }

    if (msg.targetPlayerId === actorId) {
      this.sendError(
        session,
        'invalid_input',
        'You cannot moderate your own seat.',
        'lobby:moderate'
      );
      return;
    }

    if (msg.action === 'kick' || msg.action === 'ban' || msg.action === 'promote') {
      if (room.hostId !== actorId) {
        this.sendError(
          session,
          'unauthorized',
          'Only the room host can kick, ban, or promote players.',
          'lobby:moderate'
        );
        return;
      }

      if (msg.action === 'promote') {
        for (const s of room.seats.values()) {
          s.isHost = s.playerId === targetSeat.playerId;
        }
        room.hostId = targetSeat.playerId;
        targetSeat.ready = true;
        room.stateSeq += 1;
        this.broadcastRoomState(room);
        return;
      }

      if (msg.action === 'ban') {
        room.bannedPlayerIds.add(targetSeat.playerId);
      }

      const evicted = this.evictSeatFromRoom(room, targetSeat.playerId);
      if (evicted?.activeSocket) {
        this.sendJson(evicted.activeSocket, {
          v: PROTOCOL_VERSION,
          t: 'room:kicked',
          roomCode: room.roomCode,
          reason: msg.action === 'ban' ? 'banned' : 'kicked',
          message:
            msg.action === 'ban'
              ? 'You were banned from the room by the host.'
              : 'You were removed from the room by the host.',
        });
      }

      this.reconcileRoomHostAndLifecycle(room);
      return;
    }

    // Votekick handling (Spec B3: majority of other players within 20 s)
    if (targetSeat.isHost) {
      this.sendError(
        session,
        'invalid_input',
        'The room host cannot be votekicked.',
        'lobby:moderate'
      );
      return;
    }

    const otherConnectedCount = Array.from(room.seats.values()).filter(
      (s) => s.connected && s.playerId !== targetSeat.playerId
    ).length;

    if (otherConnectedCount < 2) {
      this.sendError(
        session,
        'invalid_input',
        'Votekick requires at least 3 connected players in the room.',
        'lobby:moderate'
      );
      return;
    }

    const requiredVotes = Math.floor(otherConnectedCount / 2) + 1;
    let vk = room.votekicks.get(targetSeat.playerId);

    if (!vk || Date.now() >= vk.endsAtMs) {
      if (vk?.timer) clearTimeout(vk.timer);
      const endsAtMs = Date.now() + this.votekickWindowMs;
      const timer = setTimeout(() => {
        const currentRoom = this.rooms.get(room.roomCode);
        if (!currentRoom) return;
        currentRoom.votekicks.delete(targetSeat.playerId);
        currentRoom.stateSeq += 1;
        this.broadcastRoomState(currentRoom);
      }, this.votekickWindowMs);

      vk = {
        targetPlayerId: targetSeat.playerId,
        voterIds: new Set([actorId]),
        endsAtMs,
        timer,
      };
      room.votekicks.set(targetSeat.playerId, vk);
    } else {
      vk.voterIds.add(actorId);
    }

    if (vk.voterIds.size >= requiredVotes) {
      if (vk.timer) clearTimeout(vk.timer);
      room.votekicks.delete(targetSeat.playerId);
      const evicted = this.evictSeatFromRoom(room, targetSeat.playerId);
      if (evicted?.activeSocket) {
        this.sendJson(evicted.activeSocket, {
          v: PROTOCOL_VERSION,
          t: 'room:kicked',
          roomCode: room.roomCode,
          reason: 'votekicked',
          message: 'You were removed from the room by a majority vote.',
        });
      }
      this.reconcileRoomHostAndLifecycle(room);
      return;
    }

    room.stateSeq += 1;
    this.broadcastRoomState(room);
  }

  public handleVoiceSignal(
    session: ConnectedClientSession,
    msg: VoiceSignalMessage
  ): void {
    const room = this.requireActiveRoomSeat(session, 'voice:signal');
    if (!room) return;
    this.voiceRouter.handleSignal(
      room,
      session,
      msg,
      (targetSession, code, text, refType) => {
        this.sendError(targetSession, code, text, refType);
      }
    );
  }

  private requireActiveRoomSeat(
    session: ConnectedClientSession,
    refType: string
  ): ManagedRoom | null {
    const roomCode = session.roomCode;
    const playerId = session.playerId;
    if (!roomCode || !playerId) {
      this.sendError(
        session,
        'not_in_room',
        'You must join a room first.',
        refType
      );
      return null;
    }
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.sendError(session, 'not_in_room', 'Room is no longer active.', refType);
      return null;
    }
    const seat = room.seats.get(playerId);
    if (!seat || seat.activeGeneration !== session.generation) {
      this.sendError(
        session,
        'unauthorized',
        'Your seat is not active in this room.',
        refType
      );
      return null;
    }
    return room;
  }

  private requireHostSeat(
    session: ConnectedClientSession,
    refType: string
  ): ManagedRoom | null {
    const room = this.requireActiveRoomSeat(session, refType);
    if (!room) return null;
    if (room.hostId !== session.playerId) {
      this.sendError(
        session,
        'unauthorized',
        'Only the room host can perform this action.',
        refType
      );
      return null;
    }
    return room;
  }

  public handleSocketDisconnect(session: ConnectedClientSession): void {
    this.chatConnLimiter.deleteKey(session.connId);
    this.sketchOpsConnLimiter.deleteKey(session.connId);
    this.voiceRouter.clearConnection(session.connId);

    const roomCode = session.roomCode;
    const playerId = session.playerId;
    if (!roomCode || !playerId) return;

    const room = this.rooms.get(roomCode);
    if (!room) return;

    const seat = room.seats.get(playerId);
    if (!seat) return;

    if (seat.activeGeneration !== session.generation) {
      return;
    }

    seat.connected = false;
    seat.inGracePeriod = true;
    seat.voiceJoined = false;
    seat.voiceSpeaking = false;
    seat.activeSocket = null;
    seat.activeConnId = null;

    if (seat.graceTimer) {
      clearTimeout(seat.graceTimer);
    }

    const disconnectedGeneration = session.generation;
    seat.graceTimer = setTimeout(() => {
      const currentRoom = this.rooms.get(roomCode);
      if (!currentRoom) return;
      const currentSeat = currentRoom.seats.get(playerId);
      if (!currentSeat) return;
      if (
        currentSeat.activeGeneration !== disconnectedGeneration ||
        currentSeat.connected
      ) {
        return;
      }
      currentSeat.graceTimer = null;
      this.evictSeatFromRoom(currentRoom, playerId);
      this.reconcileRoomHostAndLifecycle(currentRoom);
    }, this.seatGracePeriodMs);

    room.sketchSession?.handlePlayerLeft(playerId);
    room.bureauSession?.handlePlayerDisconnected(playerId, session.connId);
    room.stateSeq += 1;
    this.broadcastRoomState(room);
    this.scheduleEmptyRoomCleanupIfNeeded(room);
  }

  public handleChatSend(session: ConnectedClientSession, cleanText: string): void {
    const room = this.requireActiveRoomSeat(session, 'chat:send');
    if (!room) return;
    const playerId = session.playerId!;
    const seat = room.seats.get(playerId)!;

    if (!this.chatConnLimiter.tryConsume(session.connId)) {
      this.sendError(
        session,
        'rate_limited',
        'Sending messages too fast. Pause briefly before sending again.',
        'chat:send'
      );
      return;
    }

    if (
      room.phase === 'IN_GAME' &&
      room.selectedGame === 'sketch' &&
      room.sketchSession
    ) {
      const evalRes = room.sketchSession.handleChatGuess(seat, cleanText);
      if (evalRes.suppressPublicChat) {
        return;
      }
    }

    const entry: ChatEntry = {
      id: crypto.randomUUID(),
      roomCode: room.roomCode,
      playerId,
      displayName: seat.displayName,
      text: cleanText,
      serverTimeMs: Date.now(),
    };

    room.chatHistory.push(entry);
    if (room.chatHistory.length > MAX_ROOM_CHAT_HISTORY) {
      room.chatHistory.splice(0, room.chatHistory.length - MAX_ROOM_CHAT_HISTORY);
    }

    const broadcastMsg: ServerMessage = {
      v: PROTOCOL_VERSION,
      t: 'chat:message',
      message: entry,
    };

    for (const peerSeat of room.seats.values()) {
      if (peerSeat.connected && peerSeat.activeSocket) {
        this.sendJson(peerSeat.activeSocket, broadcastMsg);
      }
    }
  }

  public handleSketchOps(
    session: ConnectedClientSession,
    ops: SketchOp[]
  ): void {
    const room = this.requireActiveRoomSeat(session, 'sketch:ops');
    if (!room) return;
    const playerId = session.playerId!;

    if (!this.sketchOpsConnLimiter.tryConsume(session.connId)) {
      return;
    }

    if (
      room.phase !== 'IN_GAME' ||
      room.selectedGame !== 'sketch' ||
      !room.sketchSession
    ) {
      return;
    }

    room.sketchSession.handleOps(playerId, ops);
  }

  public handleTrackEvent(
    session: ConnectedClientSession,
    msg: TrackEventClientMessage
  ): void {
    const room = this.requireActiveRoomSeat(session, 'track:event');
    if (!room) return;

    const playerId = session.playerId!;
    if (
      room.phase !== 'IN_GAME' ||
      room.selectedGame !== 'track' ||
      !room.trackSession
    ) {
      return;
    }

    const res = room.trackSession.handleTrackEvent(playerId, msg);
    if (!res.accepted && res.reason) {
      this.sendError(
        session,
        'invalid_input',
        res.reason,
        'track:event'
      );
    }
  }

  public handleBureauMessage(
    session: ConnectedClientSession,
    msg: BureauClientMessage
  ): void {
    const room = this.requireActiveRoomSeat(session, msg.t);
    if (!room) return;
    const seat = room.seats.get(session.playerId!);
    if (!seat) return;

    // Allow avatar_update and role_select cleanly even in Lobby before start
    if (msg.t === 'bureau:avatar_update' && room.phase !== 'IN_GAME') {
      seat.avatar = {
        ...seat.avatar,
        detective: { ...msg.wardrobe },
      };
      session.avatar = seat.avatar;
      room.stateSeq += 1;
      this.broadcastRoomState(room);
      return;
    }

    if (
      room.phase !== 'IN_GAME' ||
      room.selectedGame !== 'bureau' ||
      !room.bureauSession
    ) {
      return;
    }

    const res = room.bureauSession.handleClientMessage(
      seat,
      session.connId,
      msg
    );
    if (!res.accepted && res.reason) {
      this.sendError(session, 'invalid_input', res.reason, msg.t);
    }
  }

  public handleBinaryFrame(
    session: ConnectedClientSession,
    rawBytes: Uint8Array
  ): void {
    const roomCode = session.roomCode;
    const playerId = session.playerId;

    const withinPostLeaveGrace =
      session.lastLeftTrackAtMs !== null &&
      Date.now() - session.lastLeftTrackAtMs <= POST_LEAVE_CAR_FRAME_GRACE_MS;

    if (!roomCode || !playerId) {
      if (withinPostLeaveGrace) {
        const decoded = decodeCarTransformFrame(rawBytes);
        if (decoded.ok) {
          return;
        }
        this.onViolation(session, decoded.reason);
        this.sendError(session, decoded.code, decoded.reason, 'binary:car');
        return;
      }
      this.onViolation(session, 'Binary frame sent before joining a room.');
      this.sendError(
        session,
        'bad_frame',
        'Binary frames require an active room session.',
        'binary'
      );
      return;
    }

    const room = this.rooms.get(roomCode);
    if (!room) {
      if (withinPostLeaveGrace) {
        const decoded = decodeCarTransformFrame(rawBytes);
        if (decoded.ok) {
          return;
        }
        this.onViolation(session, decoded.reason);
        this.sendError(session, decoded.code, decoded.reason, 'binary:car');
        return;
      }
      this.onViolation(session, 'Binary frame sent to non-existent room.');
      this.sendError(session, 'bad_frame', 'Room not found.', 'binary');
      return;
    }

    const seat = room.seats.get(playerId);
    if (!seat || seat.activeGeneration !== session.generation) {
      if (withinPostLeaveGrace) {
        const decoded = decodeCarTransformFrame(rawBytes);
        if (decoded.ok) {
          return;
        }
        this.onViolation(session, decoded.reason);
        this.sendError(session, decoded.code, decoded.reason, 'binary:car');
        return;
      }
      this.onViolation(session, 'Binary frame from inactive seat generation.');
      this.sendError(session, 'unauthorized', 'Seat is not active.', 'binary');
      return;
    }

    const ctx: RoomAdapterContext = {
      room,
      sendToSeat: (targetSeat, msg) => {
        if (targetSeat.activeSocket) {
          this.sendJson(targetSeat.activeSocket, msg);
        }
      },
      sendErrorToSession: (targetSession, code, message, refType) => {
        this.sendError(targetSession, code, message, refType);
      },
      recordViolation: (targetSession, reason) => {
        this.onViolation(targetSession, reason);
      },
    };

    room.adapter.onBinaryFrame(ctx, seat, session, rawBytes);
  }

  private reconcileRoomHostAndLifecycle(room: ManagedRoom): void {
    if (room.seats.size === 0) {
      this.cancelStartCountdown(room);
      this.scheduleEmptyRoomCleanupIfNeeded(room);
      return;
    }

    if (!room.seats.has(room.hostId)) {
      const sortedSeats = Array.from(room.seats.values()).sort((a, b) => {
        if (a.connected !== b.connected) {
          return a.connected ? -1 : 1;
        }
        return a.joinedAtMs - b.joinedAtMs;
      });
      const nextHost = sortedSeats[0];
      if (nextHost) {
        for (const s of room.seats.values()) {
          s.isHost = s.playerId === nextHost.playerId;
        }
        room.hostId = nextHost.playerId;
        nextHost.ready = true;
      }
    }

    room.stateSeq += 1;
    this.broadcastRoomState(room);
    this.scheduleEmptyRoomCleanupIfNeeded(room);
  }

  private scheduleEmptyRoomCleanupIfNeeded(room: ManagedRoom): void {
    const anyConnected = Array.from(room.seats.values()).some((s) => s.connected);
    if (anyConnected) {
      if (room.emptyCleanupTimer) {
        clearTimeout(room.emptyCleanupTimer);
        room.emptyCleanupTimer = null;
      }
      return;
    }

    if (room.emptyCleanupTimer) return;

    room.emptyCleanupTimer = setTimeout(() => {
      const currentRoom = this.rooms.get(room.roomCode);
      if (!currentRoom) return;
      const stillConnected = Array.from(currentRoom.seats.values()).some(
        (s) => s.connected
      );
      if (!stillConnected) {
        this.disposeRoomTimers(currentRoom);
        this.rooms.delete(room.roomCode);
      }
    }, this.emptyRoomTtlMs);
  }

  private disposeRoomTimers(room: ManagedRoom): void {
    this.stopSketchSession(room);
    this.stopTrackSession(room);
    this.stopBureauSession(room);
    if (room.emptyCleanupTimer) {
      clearTimeout(room.emptyCleanupTimer);
      room.emptyCleanupTimer = null;
    }
    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }
    for (const vk of room.votekicks.values()) {
      if (vk.timer) clearTimeout(vk.timer);
    }
    room.votekicks.clear();
    for (const seat of room.seats.values()) {
      if (seat.graceTimer) {
        clearTimeout(seat.graceTimer);
        seat.graceTimer = null;
      }
    }
  }

  public buildSanitizedSnapshot(room: ManagedRoom): RoomSnapshot {
    const players: PublicPlayer[] = Array.from(room.seats.values())
      .sort((a, b) => a.joinedAtMs - b.joinedAtMs)
      .map((seat) => ({
        playerId: seat.playerId,
        displayName: seat.displayName,
        avatar: seat.avatar,
        playerIdx: seat.playerIdx,
        isHost: seat.isHost,
        ready: seat.ready,
        voiceJoined: seat.voiceJoined,
        voiceSpeaking: seat.voiceSpeaking,
        isSpectator: seat.isSpectator,
        connected: seat.connected,
        inGracePeriod: seat.inGracePeriod,
        joinedAtMs: seat.joinedAtMs,
      }));

    const otherConnectedCountForTarget = (targetId: string) =>
      Array.from(room.seats.values()).filter(
        (s) => s.connected && s.playerId !== targetId
      ).length;

    const activeVotekicks: ActiveVotekick[] = [];
    const nowMs = Date.now();
    for (const vk of room.votekicks.values()) {
      if (nowMs < vk.endsAtMs && room.seats.has(vk.targetPlayerId)) {
        const otherCount = otherConnectedCountForTarget(vk.targetPlayerId);
        activeVotekicks.push({
          targetPlayerId: vk.targetPlayerId,
          voterIds: Array.from(vk.voterIds),
          requiredVotes: Math.max(2, Math.floor(otherCount / 2) + 1),
          endsAtMs: vk.endsAtMs,
        });
      }
    }

    return {
      roomCode: room.roomCode,
      hostId: room.hostId,
      stateSeq: room.stateSeq,
      matchSeq: room.matchSeq,
      serverTimeMs: nowMs,
      selectedGame: room.selectedGame,
      phase: room.phase,
      countdownEndsAtMs: room.countdownEndsAtMs,
      sketchRules: {
        ...room.sketchRules,
        customWords: [...room.sketchRules.customWords],
      },
      trackRules: { ...room.trackRules },
      bureauRules: { ...room.bureauRules },
      activeVotekicks,
      voiceLockedByCapacity: room.seats.size > MAX_VOICE_PEERS,
      players: players,
      chatHistory: [...room.chatHistory],
    };
  }

  private broadcastRoomState(
    room: ManagedRoom,
    reclaimedSeatPlayerId?: string
  ): void {
    const snapshot = this.buildSanitizedSnapshot(room);
    for (const seat of room.seats.values()) {
      if (!seat.connected || !seat.activeSocket) continue;
      this.sendJson(seat.activeSocket, {
        v: PROTOCOL_VERSION,
        t: 'room:state',
        room: snapshot,
        ...(reclaimedSeatPlayerId === seat.playerId ? { reclaimedSeat: true } : {}),
      });
    }
  }

  public disposeAll(): void {
    for (const room of this.rooms.values()) {
      this.disposeRoomTimers(room);
    }
    this.rooms.clear();
  }
}
