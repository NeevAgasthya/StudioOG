import { WebSocket } from 'ws';
import {
  MAX_VOICE_PEERS,
  PROTOCOL_VERSION,
  RATE_LIMITS,
} from '../src/shared/constants.ts';
import type {
  ServerMessage,
  VoiceSignalMessage,
} from '../src/shared/protocol.ts';
import { SlidingWindowLimiter } from './rateLimit.ts';
import type {
  ConnectedClientSession,
  ManagedRoom,
} from './rooms.ts';

/**
 * WebRTC mesh voice signaling router (Spec B1, B3).
 *
 * - Supports up to `MAX_VOICE_PEERS` (8) peers in a room.
 * - Rooms with > 8 seats disable voice cleanly (`voiceLockedByCapacity = true`).
 * - Relays `offer`, `answer`, and `ice` frames strictly to `targetPlayerId` inside the same room.
 * - Updates seat `voiceJoined` and `voiceSpeaking` flags on `join`, `leave`, and `speaking` signals,
 *   and broadcasts the signal to room peers so Dynamic Island speaking rings update in real time.
 */
export class VoiceSignalRouter {
  private readonly signalLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.voiceSignalPerConnection.limit,
    RATE_LIMITS.voiceSignalPerConnection.windowMs
  );
  private readonly sendJson: (ws: WebSocket, msg: ServerMessage) => void;
  private readonly onRoomStateChanged: (room: ManagedRoom) => void;

  constructor(
    sendJson: (ws: WebSocket, msg: ServerMessage) => void,
    onRoomStateChanged: (room: ManagedRoom) => void
  ) {
    this.sendJson = sendJson;
    this.onRoomStateChanged = onRoomStateChanged;
  }

  public clearConnection(connId: string): void {
    this.signalLimiter.deleteKey(connId);
  }

  public handleSignal(
    room: ManagedRoom,
    senderSession: ConnectedClientSession,
    msg: VoiceSignalMessage,
    sendError: (
      session: ConnectedClientSession,
      code: 'voice_capacity_exceeded' | 'rate_limited' | 'invalid_input',
      text: string,
      refType?: string
    ) => void
  ): void {
    if (!this.signalLimiter.tryConsume(senderSession.connId)) {
      sendError(
        senderSession,
        'rate_limited',
        'Voice signaling rate limit exceeded.',
        'voice:signal'
      );
      return;
    }

    const senderId = senderSession.playerId;
    if (!senderId) return;
    const senderSeat = room.seats.get(senderId);
    if (!senderSeat || senderSeat.activeGeneration !== senderSession.generation) {
      return;
    }

    // Enforce 8-peer WebRTC mesh limit
    if (room.seats.size > MAX_VOICE_PEERS && msg.signalType !== 'leave') {
      senderSeat.voiceJoined = false;
      senderSeat.voiceSpeaking = false;
      sendError(
        senderSession,
        'voice_capacity_exceeded',
        `Voice mesh is disabled when a room exceeds ${MAX_VOICE_PEERS} players.`,
        'voice:signal'
      );
      return;
    }

    if (msg.signalType === 'join') {
      senderSeat.voiceJoined = true;
      senderSeat.voiceSpeaking = false;
      room.stateSeq += 1;
      this.onRoomStateChanged(room);
      this.broadcastVoiceSignal(room, senderId, {
        v: PROTOCOL_VERSION,
        t: 'voice:signal',
        fromPlayerId: senderId,
        signalType: 'join',
      });
      return;
    }

    if (msg.signalType === 'leave') {
      senderSeat.voiceJoined = false;
      senderSeat.voiceSpeaking = false;
      room.stateSeq += 1;
      this.onRoomStateChanged(room);
      this.broadcastVoiceSignal(room, senderId, {
        v: PROTOCOL_VERSION,
        t: 'voice:signal',
        fromPlayerId: senderId,
        signalType: 'leave',
      });
      return;
    }

    if (msg.signalType === 'speaking') {
      if (!senderSeat.voiceJoined) return;
      const nextSpeaking = Boolean(msg.speaking);
      if (senderSeat.voiceSpeaking !== nextSpeaking) {
        senderSeat.voiceSpeaking = nextSpeaking;
        room.stateSeq += 1;
        this.onRoomStateChanged(room);
      }
      this.broadcastVoiceSignal(room, senderId, {
        v: PROTOCOL_VERSION,
        t: 'voice:signal',
        fromPlayerId: senderId,
        signalType: 'speaking',
        speaking: nextSpeaking,
      });
      return;
    }

    // Targeted peer-to-peer WebRTC handshake frames (offer, answer, ice)
    if (!msg.targetPlayerId) {
      sendError(
        senderSession,
        'invalid_input',
        'WebRTC offer/answer/ice signals require a targetPlayerId.',
        'voice:signal'
      );
      return;
    }

    const targetSeat = room.seats.get(msg.targetPlayerId);
    if (!targetSeat || !targetSeat.connected || !targetSeat.activeSocket) {
      return;
    }

    this.sendJson(targetSeat.activeSocket, {
      v: PROTOCOL_VERSION,
      t: 'voice:signal',
      fromPlayerId: senderId,
      targetPlayerId: msg.targetPlayerId,
      signalType: msg.signalType,
      ...(msg.sdp !== undefined ? { sdp: msg.sdp } : {}),
      ...(msg.candidate !== undefined ? { candidate: msg.candidate } : {}),
    });
  }

  private broadcastVoiceSignal(
    room: ManagedRoom,
    excludePlayerId: string,
    payload: ServerMessage
  ): void {
    for (const seat of room.seats.values()) {
      if (seat.playerId === excludePlayerId) continue;
      if (seat.connected && seat.activeSocket) {
        this.sendJson(seat.activeSocket, payload);
      }
    }
  }
}
