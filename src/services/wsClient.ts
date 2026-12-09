import {
  CLIENT_PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  VISIBILITY_PONG_TIMEOUT_MS,
  WS_CLOSE_CODES,
} from '../shared/constants.ts';
import {
  type AvatarConfig,
  type BureauClientMessage,
  type BureauEventServerMessage,
  type BureauRules,
  type BureauStateServerMessage,
  type BureauTransformServerMessage,
  type ChatEntry,
  type ClientMessage,
  type ProtocolErrorCode,
  type RoomSnapshot,
  ServerMessageSchema,
  type SketchOp,
  type SketchOpsServerMessage,
  type SketchRoundStateMessage,
  type SketchRules,
  type StudioGameId,
  type TrackEventClientMessage,
  type TrackRaceStateMessage,
  type TrackRules,
  type VoiceSignalMessage,
  type VoiceSignalServerMessage,
  type CarTransformFrame,
  decodeCarTransformFrame,
  encodeCompactCarTransformFrame,
} from '../shared/protocol.ts';
import { MonotonicClockSync } from './clockSync.ts';
import { soundFx } from './soundFx.ts';
import {
  persistActiveRoomCode,
  persistPreferredAvatar,
  persistPreferredDisplayName,
  persistSessionToken,
  type TabIdentityState,
} from './tabIdentity.ts';

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'superseded'
  | 'offline';

export interface StudioClientSnapshot {
  readonly status: ConnectionStatus;
  readonly playerId: string;
  readonly displayName: string;
  readonly avatar: AvatarConfig;
  readonly room: RoomSnapshot | null;
  readonly lastNotice: string | null;
  readonly lastError: {
    readonly code: ProtocolErrorCode;
    readonly message: string;
    readonly timestampMs: number;
  } | null;
  readonly rttMs: number | null;
  readonly estimatedServerTimeMs: number;
  readonly wasClonedTabDeduplicated: boolean;
  readonly sketchRound: SketchRoundStateMessage | null;
  readonly sketchDrawerWord: string | null;
  readonly sketchWordChoices: readonly string[] | null;
  readonly sketchHint: { readonly text: string; readonly timestampMs: number } | null;
  readonly trackRaceState: TrackRaceStateMessage | null;
  readonly bureauState: BureauStateServerMessage | null;
}

type Listener = (snapshot: StudioClientSnapshot) => void;
type VoiceSignalListener = (msg: VoiceSignalServerMessage) => void;
type BinaryCarFrameListener = (frame: CarTransformFrame) => void;
type SketchOpsListener = (msg: SketchOpsServerMessage) => void;
type BureauStateListener = (msg: BureauStateServerMessage) => void;
type BureauTransformListener = (msg: BureauTransformServerMessage) => void;
type BureauEventListener = (msg: BureauEventServerMessage) => void;

export class StudioWsClient {
  private readonly identity: TabIdentityState;
  private readonly clockSync = new MonotonicClockSync();
  private readonly listeners = new Set<Listener>();
  private readonly voiceListeners = new Set<VoiceSignalListener>();
  private readonly carFrameListeners = new Set<BinaryCarFrameListener>();
  private readonly sketchOpsListeners = new Set<SketchOpsListener>();
  private readonly bureauStateListeners = new Set<BureauStateListener>();
  private readonly bureauTransformListeners = new Set<BureauTransformListener>();
  private readonly bureauEventListeners = new Set<BureauEventListener>();
  private readonly beforeLeaveListeners = new Set<() => void>();

  private ws: WebSocket | null = null;
  private connectionGeneration = 0;
  private status: ConnectionStatus = 'connecting';
  private room: RoomSnapshot | null = null;
  private lastStateSeq = 0;
  private activeMatchSeq: number | null = null;
  private lastNotice: string | null = null;
  private lastError: StudioClientSnapshot['lastError'] = null;
  private sketchRound: SketchRoundStateMessage | null = null;
  private sketchDrawerWord: string | null = null;
  private sketchWordChoices: readonly string[] | null = null;
  private sketchHint: StudioClientSnapshot['sketchHint'] = null;
  private trackRaceState: TrackRaceStateMessage | null = null;
  private bureauState: BureauStateServerMessage | null = null;

  private pingSeq = 1;
  private readonly pendingPings = new Map<number, number>();
  private pingIntervalTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityProbeTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private leavingInGame = false;
  private disposed = false;

  constructor(identity: TabIdentityState) {
    this.identity = identity;
    this.bindBrowserLifecycleEvents();
    this.connect();
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeVoiceSignals(listener: VoiceSignalListener): () => void {
    this.voiceListeners.add(listener);
    return () => {
      this.voiceListeners.delete(listener);
    };
  }

  public subscribeBinaryCarFrames(
    listener: BinaryCarFrameListener
  ): () => void {
    this.carFrameListeners.add(listener);
    return () => {
      this.carFrameListeners.delete(listener);
    };
  }

  public subscribeSketchOps(listener: SketchOpsListener): () => void {
    this.sketchOpsListeners.add(listener);
    return () => {
      this.sketchOpsListeners.delete(listener);
    };
  }

  public subscribeBureauState(listener: BureauStateListener): () => void {
    this.bureauStateListeners.add(listener);
    if (this.bureauState) {
      listener(this.bureauState);
    }
    return () => {
      this.bureauStateListeners.delete(listener);
    };
  }

  public subscribeBureauTransforms(
    listener: BureauTransformListener
  ): () => void {
    this.bureauTransformListeners.add(listener);
    return () => {
      this.bureauTransformListeners.delete(listener);
    };
  }

  public subscribeBureauEvents(listener: BureauEventListener): () => void {
    this.bureauEventListeners.add(listener);
    return () => {
      this.bureauEventListeners.delete(listener);
    };
  }

  /**
   * Registers a synchronous callback executed BEFORE `room:leave` or
   * `lobby:start` ('cancel') is transmitted so high-frequency game loops
   * (e.g. 20 Hz Track binary car frames) halt cleanly with zero trailing sends.
   */
  public registerBeforeLeaveHook(listener: () => void): () => void {
    this.beforeLeaveListeners.add(listener);
    return () => {
      this.beforeLeaveListeners.delete(listener);
    };
  }

  private stopOutboundMatchFramesSync(): void {
    this.leavingInGame = true;
    this.activeMatchSeq = null;
    for (const hook of this.beforeLeaveListeners) {
      try {
        hook();
      } catch {
        // Ignore hook errors during leave teardown
      }
    }
  }

  public getSnapshot(): StudioClientSnapshot {
    return {
      status: this.status,
      playerId: this.identity.playerId,
      displayName: this.identity.displayName,
      avatar: this.identity.avatar,
      room: this.room,
      lastNotice: this.lastNotice,
      lastError: this.lastError,
      rttMs: this.clockSync.getRttMs(),
      estimatedServerTimeMs: this.clockSync.estimatedServerTime(),
      wasClonedTabDeduplicated: this.identity.wasClonedTabDeduplicated,
      sketchRound: this.sketchRound,
      sketchDrawerWord: this.sketchDrawerWord,
      sketchWordChoices: this.sketchWordChoices,
      sketchHint: this.sketchHint,
      trackRaceState: this.trackRaceState,
      bureauState: this.bureauState,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public clearError(): void {
    if (this.lastError !== null || this.lastNotice !== null) {
      this.lastError = null;
      this.lastNotice = null;
      this.emit();
    }
  }

  private resolveWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  public connect(): void {
    if (this.disposed) return;
    this.clearTimers();

    const gen = ++this.connectionGeneration;
    this.status = this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting';
    this.emit();

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.resolveWsUrl());
      socket.binaryType = 'arraybuffer';
    } catch {
      this.scheduleReconnect(gen);
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.disposed || gen !== this.connectionGeneration) return;
      this.reconnectAttempts = 0;
      this.sendRaw({
        v: PROTOCOL_VERSION,
        t: 'session:hello',
        playerId: this.identity.playerId,
        ...(this.identity.sessionToken
          ? { sessionToken: this.identity.sessionToken }
          : {}),
        displayName: this.identity.displayName,
        avatar: this.identity.avatar,
      });
      this.sendPing();
      this.pingIntervalTimer = setInterval(() => {
        this.sendPing();
      }, CLIENT_PING_INTERVAL_MS);
    };

    socket.onmessage = (event: MessageEvent) => {
      if (this.disposed || gen !== this.connectionGeneration) return;
      if (event.data instanceof ArrayBuffer) {
        const decoded = decodeCarTransformFrame(event.data);
        if (decoded.ok) {
          for (const listener of this.carFrameListeners) {
            listener(decoded.frame);
          }
        }
        return;
      }
      if (typeof event.data !== 'string') return;

      let rawObj: unknown;
      try {
        rawObj = JSON.parse(event.data);
      } catch {
        return;
      }

      const parsed = ServerMessageSchema.safeParse(rawObj);
      if (!parsed.success) return;
      const msg = parsed.data;

      if (msg.t === 'session:welcome') {
        this.identity.sessionToken = msg.sessionToken;
        this.identity.displayName = msg.displayName;
        this.identity.avatar = msg.avatar;
        persistSessionToken(msg.sessionToken);
        this.lastStateSeq = 0;
        this.status = 'connected';

        const urlRoom = new URLSearchParams(window.location.search).get('room');
        const targetRoom = (urlRoom || this.identity.roomCode || '')
          .trim()
          .toUpperCase();
        if (targetRoom.length === 6) {
          this.joinRoom(targetRoom, this.identity.displayName);
        }
        this.emit();
        return;
      }

      if (msg.t === 'sys:pong') {
        if (this.visibilityProbeTimer) {
          clearTimeout(this.visibilityProbeTimer);
          this.visibilityProbeTimer = null;
        }
        const t0 = this.pendingPings.get(msg.seq) ?? msg.clientTimeMs;
        this.pendingPings.delete(msg.seq);
        this.clockSync.recordPong(t0, msg.serverTimeMs, performance.now());
        this.emit();
        return;
      }

      if (msg.t === 'room:state') {
        if (msg.room.stateSeq < this.lastStateSeq) {
          return;
        }

        const prevPlayerCount = this.room?.players.length ?? 0;
        const nextPlayerCount = msg.room.players.length;
        if (this.room && nextPlayerCount > prevPlayerCount) {
          soundFx.playPlayerJoin();
        } else if (this.room && nextPlayerCount < prevPlayerCount) {
          soundFx.playPlayerLeave();
        }

        this.lastStateSeq = msg.room.stateSeq;
        this.room = msg.room;
        if (msg.room.phase === 'IN_GAME') {
          this.leavingInGame = false;
          this.activeMatchSeq = msg.room.matchSeq;
        } else {
          this.activeMatchSeq = null;
        }
        this.identity.roomCode = msg.room.roomCode;
        persistActiveRoomCode(msg.room.roomCode);

        const me = msg.room.players.find(
          (p) => p.playerId === this.identity.playerId
        );
        if (me) {
          this.identity.displayName = me.displayName;
          this.identity.avatar = me.avatar;
        }
        if (msg.room.phase !== 'IN_GAME' || msg.room.selectedGame !== 'sketch') {
          this.sketchRound = null;
          this.sketchDrawerWord = null;
          this.sketchWordChoices = null;
          this.sketchHint = null;
        }
        if (msg.room.phase !== 'IN_GAME' || msg.room.selectedGame !== 'track') {
          this.trackRaceState = null;
        }
        if (msg.room.phase !== 'IN_GAME' || msg.room.selectedGame !== 'bureau') {
          this.bureauState = null;
        }
        this.syncUrlRoomParam(msg.room.roomCode);
        this.emit();
        return;
      }

      if (msg.t === 'room:left') {
        this.room = null;
        this.lastStateSeq = 0;
        this.activeMatchSeq = null;
        this.sketchRound = null;
        this.sketchDrawerWord = null;
        this.sketchHint = null;
        this.trackRaceState = null;
        this.bureauState = null;
        this.identity.roomCode = null;
        persistActiveRoomCode(null);
        this.syncUrlRoomParam(null);
        this.emit();
        return;
      }

      if (msg.t === 'room:kicked') {
        this.stopOutboundMatchFramesSync();
        this.room = null;
        this.lastStateSeq = 0;
        this.activeMatchSeq = null;
        this.sketchRound = null;
        this.sketchDrawerWord = null;
        this.sketchHint = null;
        this.trackRaceState = null;
        this.bureauState = null;
        this.identity.roomCode = null;
        persistActiveRoomCode(null);
        this.syncUrlRoomParam(null);
        this.lastNotice = msg.message;
        soundFx.playPlayerLeave();
        this.emit();
        return;
      }

      if (msg.t === 'voice:signal') {
        for (const listener of this.voiceListeners) {
          listener(msg);
        }
        return;
      }

      if (msg.t === 'sketch:ops') {
        for (const listener of this.sketchOpsListeners) {
          listener(msg);
        }
        return;
      }

      if (msg.t === 'sketch:round_state') {
        this.sketchRound = msg;
        if (msg.phase !== 'drawing' || msg.drawerPlayerId !== this.identity.playerId) {
          this.sketchDrawerWord = null;
          this.sketchWordChoices = null;
        }
        this.emit();
        return;
      }

      if (msg.t === 'sketch:drawer_word') {
        this.sketchDrawerWord = msg.word;
        this.sketchWordChoices = msg.wordChoices ?? null;
        this.emit();
        return;
      }

      if (msg.t === 'sketch:hint') {
        this.sketchHint = { text: msg.text, timestampMs: Date.now() };
        this.emit();
        return;
      }

      if (msg.t === 'track:race_state') {
        this.trackRaceState = msg;
        this.emit();
        return;
      }

      if (msg.t === 'bureau:state') {
        this.bureauState = msg;
        for (const listener of this.bureauStateListeners) {
          listener(msg);
        }
        this.emit();
        return;
      }

      if (msg.t === 'bureau:transform') {
        for (const listener of this.bureauTransformListeners) {
          listener(msg);
        }
        return;
      }

      if (msg.t === 'bureau:event') {
        for (const listener of this.bureauEventListeners) {
          listener(msg);
        }
        return;
      }

      if (msg.t === 'chat:message') {
        if (this.room && this.room.roomCode === msg.message.roomCode) {
          const exists = this.room.chatHistory.some(
            (c) => c.id === msg.message.id
          );
          if (!exists) {
            const updatedHistory: ChatEntry[] = [
              ...this.room.chatHistory,
              msg.message,
            ];
            this.room = {
              ...this.room,
              chatHistory: updatedHistory,
            };
            this.emit();
          }
        }
        return;
      }

      if (msg.t === 'sys:error') {
        if (msg.code === 'room_not_found' || msg.code === 'room_banned') {
          this.identity.roomCode = null;
          persistActiveRoomCode(null);
          this.syncUrlRoomParam(null);
        }
        if (msg.code === 'unauthorized' && msg.refType === 'session:hello') {
          this.identity.sessionToken = null;
          persistSessionToken(null);
        }
        // Avoid stacking duplicate identical error banners
        if (
          this.lastError &&
          this.lastError.code === msg.code &&
          this.lastError.message === msg.message
        ) {
          return;
        }
        this.lastError = {
          code: msg.code,
          message: msg.message,
          timestampMs: Date.now(),
        };
        this.emit();
        return;
      }
    };

    socket.onclose = (event: CloseEvent) => {
      if (this.disposed || gen !== this.connectionGeneration) return;
      this.clearTimers();

      if (event.code === WS_CLOSE_CODES.SESSION_SUPERSEDED) {
        this.status = 'superseded';
        this.emit();
        return;
      }

      this.scheduleReconnect(gen);
    };

    socket.onerror = () => {
      if (this.disposed || gen !== this.connectionGeneration) return;
    };
  }

  private scheduleReconnect(gen: number): void {
    if (this.disposed || gen !== this.connectionGeneration) return;
    if (this.status === 'superseded') return;

    this.status = navigator.onLine === false ? 'offline' : 'reconnecting';
    this.emit();

    const backoffMs = Math.min(8_000, 400 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      if (this.disposed || gen !== this.connectionGeneration) return;
      this.connect();
    }, backoffMs);
  }

  public reclaimInThisTab(): void {
    if (this.disposed) return;
    this.reconnectAttempts = 0;
    this.lastError = null;
    this.connect();
  }

  public updateProfile(displayName: string, avatar: AvatarConfig): void {
    const mergedAvatar: AvatarConfig = {
      ...avatar,
      ...(avatar.carPaintHex
        ? { carPaintHex: avatar.carPaintHex }
        : this.identity.avatar.carPaintHex
          ? { carPaintHex: this.identity.avatar.carPaintHex }
          : {}),
      ...(avatar.detective
        ? { detective: avatar.detective }
        : this.identity.avatar.detective
          ? { detective: this.identity.avatar.detective }
          : {}),
    };
    this.identity.displayName = displayName;
    this.identity.avatar = mergedAvatar;
    persistPreferredDisplayName(displayName);
    persistPreferredAvatar(mergedAvatar);
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'profile:update',
      displayName,
      avatar: mergedAvatar,
    });
    this.emit();
  }

  public updateCarPaint(carPaintHex: string): void {
    if (!/^#[0-9a-fA-F]{6}$/.test(carPaintHex)) return;
    this.updateProfile(this.identity.displayName, {
      ...this.identity.avatar,
      carPaintHex,
    });
  }

  public updateDetectiveWardrobe(
    detective: NonNullable<AvatarConfig['detective']>
  ): void {
    this.updateProfile(this.identity.displayName, {
      ...this.identity.avatar,
      detective,
    });
  }

  public updateDisplayName(displayName: string): void {
    this.updateProfile(displayName, this.identity.avatar);
  }

  public createRoom(
    displayName: string,
    game: StudioGameId = 'sketch',
    avatar: AvatarConfig = this.identity.avatar
  ): void {
    this.lastError = null;
    this.lastNotice = null;
    this.identity.displayName = displayName;
    this.identity.avatar = avatar;
    persistPreferredDisplayName(displayName);
    persistPreferredAvatar(avatar);
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'room:create',
      displayName,
      avatar,
      game,
    });
  }

  public quickPlay(
    displayName: string,
    game?: StudioGameId,
    avatar: AvatarConfig = this.identity.avatar
  ): void {
    this.lastError = null;
    this.lastNotice = null;
    this.identity.displayName = displayName;
    this.identity.avatar = avatar;
    persistPreferredDisplayName(displayName);
    persistPreferredAvatar(avatar);
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'room:quickplay',
      displayName,
      avatar,
      ...(game ? { game } : {}),
    });
  }

  public joinRoom(
    roomCode: string,
    displayName: string,
    avatar: AvatarConfig = this.identity.avatar
  ): void {
    this.lastError = null;
    this.lastNotice = null;
    this.identity.displayName = displayName;
    this.identity.avatar = avatar;
    persistPreferredDisplayName(displayName);
    persistPreferredAvatar(avatar);
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'room:join',
      roomCode: roomCode.trim().toUpperCase(),
      displayName,
      avatar,
      ...(this.identity.sessionToken
        ? { sessionToken: this.identity.sessionToken }
        : {}),
    });
  }

  public leaveRoom(): void {
    this.stopOutboundMatchFramesSync();
    this.lastError = null;
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'room:leave',
    });
  }

  public setReady(ready: boolean): void {
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'lobby:ready',
      ready,
    });
  }

  public setLobbyGame(game: StudioGameId): void {
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'lobby:game',
      game,
    });
  }

  public updateLobbyRules(rules: {
    sketchRules?: Partial<SketchRules>;
    trackRules?: Partial<TrackRules>;
    bureauRules?: Partial<BureauRules>;
  }): void {
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'lobby:rules',
      ...rules,
    });
  }

  public setLobbyStart(action: 'start' | 'cancel'): void {
    if (action === 'cancel') {
      this.stopOutboundMatchFramesSync();
    }
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'lobby:start',
      action,
    });
  }

  public moderatePlayer(
    action: 'kick' | 'ban' | 'promote' | 'votekick',
    targetPlayerId: string
  ): void {
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'lobby:moderate',
      action,
      targetPlayerId,
    });
  }

  public sendVoiceSignal(
    payload: Omit<VoiceSignalMessage, 'v' | 't'>
  ): void {
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'voice:signal',
      ...payload,
    });
  }

  public sendChat(text: string): void {
    this.lastError = null;
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'chat:send',
      text,
    });
  }

  public sendSketchOps(ops: SketchOp[]): void {
    if (ops.length === 0) return;
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'sketch:ops',
      ops: ops.slice(0, 32),
    });
  }

  public sendTrackEvent(
    payload: Omit<TrackEventClientMessage, 'v' | 't'>
  ): void {
    if (this.leavingInGame || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (
      !this.room ||
      this.room.phase !== 'IN_GAME' ||
      this.room.selectedGame !== 'track'
    ) {
      return;
    }
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'track:event',
      ...payload,
    });
  }

  public sendBureauMessage(
    payload: BureauClientMessage extends infer M
      ? M extends BureauClientMessage
        ? Omit<M, 'v'>
        : never
      : never
  ): void {
    if (this.leavingInGame || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.sendRaw({
      v: PROTOCOL_VERSION,
      ...payload,
    } as BureauClientMessage);
  }

  public sendCarTransformFrame(
    frame: CarTransformFrame,
    expectedMatchSeq?: number
  ): void {
    if (this.leavingInGame || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (
      !this.room ||
      this.room.phase !== 'IN_GAME' ||
      this.room.selectedGame !== 'track'
    ) {
      return;
    }
    if (
      expectedMatchSeq !== undefined &&
      (this.activeMatchSeq === null || this.activeMatchSeq !== expectedMatchSeq)
    ) {
      return;
    }
    const connectedCount = this.room.players.filter((p) => p.connected).length;
    if (connectedCount < 2) {
      return;
    }
    const bytes = encodeCompactCarTransformFrame({
      ...frame,
      matchSeq: expectedMatchSeq ?? this.activeMatchSeq ?? 1,
    });
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    this.ws.send(copy.buffer);
  }

  private sendPing(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const seq = this.pingSeq++;
    const nowPerf = performance.now();
    this.pendingPings.set(seq, nowPerf);
    if (this.pendingPings.size > 32) {
      const oldestKey = this.pendingPings.keys().next().value;
      if (oldestKey !== undefined) {
        this.pendingPings.delete(oldestKey);
      }
    }
    this.sendRaw({
      v: PROTOCOL_VERSION,
      t: 'sys:ping',
      clientTimeMs: nowPerf,
      seq,
    });
  }

  private sendRaw(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private syncUrlRoomParam(roomCode: string | null): void {
    try {
      const url = new URL(window.location.href);
      if (roomCode) {
        url.searchParams.set('room', roomCode);
      } else {
        url.searchParams.delete('room');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history API errors
    }
  }

  private bindBrowserLifecycleEvents(): void {
    if (typeof window === 'undefined') return;

    const triggerLivenessProbe = () => {
      if (this.disposed || this.status === 'superseded') return;
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        this.reconnectAttempts = 0;
        this.connect();
        return;
      }

      if (this.visibilityProbeTimer) {
        clearTimeout(this.visibilityProbeTimer);
      }

      const activeGen = this.connectionGeneration;
      this.sendPing();
      this.visibilityProbeTimer = setTimeout(() => {
        if (this.disposed || activeGen !== this.connectionGeneration) return;
        if (this.ws) {
          try {
            this.ws.close();
          } catch {
            // Ignore
          }
        }
        this.reconnectAttempts = 0;
        this.connect();
      }, VISIBILITY_PONG_TIMEOUT_MS);
    };

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        triggerLivenessProbe();
      }
    });

    window.addEventListener('online', () => {
      triggerLivenessProbe();
    });
  }

  private clearTimers(): void {
    if (this.pingIntervalTimer) {
      clearInterval(this.pingIntervalTimer);
      this.pingIntervalTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.visibilityProbeTimer) {
      clearTimeout(this.visibilityProbeTimer);
      this.visibilityProbeTimer = null;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }
}
