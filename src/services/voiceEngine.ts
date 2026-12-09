import { MAX_VOICE_PEERS } from '../shared/constants.ts';
import type { VoiceSignalServerMessage } from '../shared/protocol.ts';
import type { StudioWsClient } from './wsClient.ts';

/**
 * WebRTC Mesh Voice Engine (Spec B1, B3).
 *
 * - Supports up to 8 peers (`MAX_VOICE_PEERS`).
 * - Opus constraints: `echoCancellation: true`, `noiseSuppression: true`, `autoGainControl: true`.
 * - Speaking detection via `AnalyserNode` time-domain RMS with dual-threshold hysteresis
 *   (onThreshold = 0.022, offThreshold = 0.013) and a 150 ms hold timer.
 * - Per-peer volume and mute control via dedicated Web Audio `GainNode`s.
 * - Cooperative, client-enforced Sketch Spoiler Shield toggle.
 * - Never records or stores audio.
 */

export type VoiceConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'permission-denied'
  | 'disabled-capacity';

export type PeerVoiceRoutingMode = 'standard' | 'spatial' | 'radio';

export type BureauVoiceBannerMode = 'standard' | 'spatial' | 'dispatch_radio';

export interface PeerVoiceSettings {
  volume: number; // 0..100
  muted: boolean;
  speaking: boolean;
  routingMode?: PeerVoiceRoutingMode;
}

export interface VoiceEngineSnapshot {
  readonly state: VoiceConnectionState;
  readonly selfMuted: boolean;
  readonly selfSpeaking: boolean;
  readonly spoilerShieldEnabled: boolean;
  readonly waveformBars: readonly [number, number, number, number];
  readonly peers: Readonly<Record<string, PeerVoiceSettings>>;
  readonly errorDetail: string | null;
  readonly bureauVoiceMode: BureauVoiceBannerMode;
  readonly bureauChannelLabel: string | null;
}

interface PeerConnectionEntry {
  readonly pc: RTCPeerConnection;
  audioEl: HTMLAudioElement | null;
  gainNode: GainNode | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  pannerNode: PannerNode | null;
  radioBandpassNode: BiquadFilterNode | null;
  radioShaperNode: WaveShaperNode | null;
  routingMode: PeerVoiceRoutingMode;
  lastPosition: [number, number, number];
}

type VoiceSnapshotListener = (snap: VoiceEngineSnapshot) => void;

const RMS_ON_THRESHOLD = 0.022;
const RMS_OFF_THRESHOLD = 0.013;
const SPEAKING_HOLD_MS = 150;

export class StudioVoiceEngine {
  private readonly wsClient: StudioWsClient;
  private readonly unsubscribeSignal: () => void;
  private readonly listeners = new Set<VoiceSnapshotListener>();

  private state: VoiceConnectionState = 'disconnected';
  private selfMuted = false;
  private selfSpeaking = false;
  private spoilerShieldEnabled = true;
  private waveformBars: [number, number, number, number] = [0.15, 0.15, 0.15, 0.15];
  private errorDetail: string | null = null;

  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBuffer: Float32Array<ArrayBuffer> | null = null;
  private meterInterval: ReturnType<typeof setInterval> | null = null;
  private lastAboveThresholdMs = 0;

  private readonly peerEntries = new Map<string, PeerConnectionEntry>();
  private readonly peerSettings = new Map<string, PeerVoiceSettings>();
  private readonly desiredPeerRouting = new Map<
    string,
    { mode: PeerVoiceRoutingMode; pos: [number, number, number] }
  >();
  private bureauVoiceMode: BureauVoiceBannerMode = 'standard';
  private bureauChannelLabel: string | null = null;
  private radioSoftClipCurve: Float32Array<ArrayBuffer> | null = null;

  constructor(wsClient: StudioWsClient) {
    this.wsClient = wsClient;
    this.unsubscribeSignal = wsClient.subscribeVoiceSignals((msg) => {
      this.handleInboundSignal(msg);
    });
  }

  public subscribe(listener: VoiceSnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): VoiceEngineSnapshot {
    const peersObj: Record<string, PeerVoiceSettings> = {};
    for (const [peerId, settings] of this.peerSettings.entries()) {
      peersObj[peerId] = { ...settings };
    }
    return {
      state: this.state,
      selfMuted: this.selfMuted,
      selfSpeaking: this.selfSpeaking,
      spoilerShieldEnabled: this.spoilerShieldEnabled,
      waveformBars: this.waveformBars,
      peers: peersObj,
      errorDetail: this.errorDetail,
      bureauVoiceMode: this.bureauVoiceMode,
      bureauChannelLabel: this.bureauChannelLabel,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private getIceServers(): RTCIceServer[] {
    const stunRaw =
      (import.meta.env?.VITE_STUN_URLS as string | undefined) ||
      'stun:stun.l.google.com:19302';
    const urls = stunRaw
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    const servers: RTCIceServer[] = [{ urls }];

    const turnUrl = (import.meta.env?.VITE_TURN_URL as string | undefined)?.trim();
    const turnUser = (
      import.meta.env?.VITE_TURN_USERNAME as string | undefined
    )?.trim();
    const turnCred = (
      import.meta.env?.VITE_TURN_CREDENTIAL as string | undefined
    )?.trim();
    if (turnUrl && turnUser && turnCred) {
      servers.push({
        urls: turnUrl,
        username: turnUser,
        credential: turnCred,
      });
    }
    return servers;
  }

  public syncRoomCapacity(playerCount: number): void {
    if (playerCount > MAX_VOICE_PEERS) {
      if (this.state === 'connected' || this.state === 'connecting') {
        this.disconnect();
      }
      if (this.state !== 'disabled-capacity') {
        this.state = 'disabled-capacity';
        this.errorDetail = `Voice chat supports up to ${MAX_VOICE_PEERS} players in a room.`;
        this.emit();
      }
    } else if (this.state === 'disabled-capacity') {
      this.state = 'disconnected';
      this.errorDetail = null;
      this.emit();
    }
  }

  public async joinVoice(): Promise<boolean> {
    const snap = this.wsClient.getSnapshot();
    if (!snap.room) return false;

    if (snap.room.players.length > MAX_VOICE_PEERS) {
      this.state = 'disabled-capacity';
      this.errorDetail = `Voice chat is disabled in rooms larger than ${MAX_VOICE_PEERS} players.`;
      this.emit();
      return false;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.state = 'permission-denied';
      this.errorDetail =
        'Microphone access is not available in this browser context.';
      this.emit();
      return false;
    }

    this.state = 'connecting';
    this.errorDetail = null;
    this.emit();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      this.localStream = stream;
      this.selfMuted = false;
      this.setupLocalAnalyser(stream);

      this.state = 'connected';
      this.wsClient.sendVoiceSignal({ signalType: 'join' });

      // Initiate offers to any peers already marked voiceJoined in the room
      for (const peer of snap.room.players) {
        if (peer.playerId !== snap.playerId && peer.voiceJoined) {
          await this.createAndSendOffer(peer.playerId);
        }
      }

      this.emit();
      return true;
    } catch {
      this.state = 'permission-denied';
      this.errorDetail =
        'Microphone permission was denied. Allow microphone access in your browser address bar and tap Retry.';
      this.emit();
      return false;
    }
  }

  private setupLocalAnalyser(stream: MediaStream): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    const source = this.audioCtx.createMediaStreamSource(stream);
    const analyser = this.audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    this.analyser = analyser;
    this.analyserBuffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

    if (this.meterInterval) clearInterval(this.meterInterval);
    this.meterInterval = setInterval(() => {
      this.sampleLocalMicrophone();
    }, 50);
  }

  private sampleLocalMicrophone(): void {
    if (!this.analyser || !this.analyserBuffer || this.state !== 'connected') {
      return;
    }

    if (this.selfMuted) {
      if (this.selfSpeaking) {
        this.selfSpeaking = false;
        this.wsClient.sendVoiceSignal({
          signalType: 'speaking',
          speaking: false,
        });
      }
      this.waveformBars = [0.12, 0.12, 0.12, 0.12];
      this.emit();
      return;
    }

    this.analyser.getFloatTimeDomainData(this.analyserBuffer);
    let sumSq = 0;
    const len = this.analyserBuffer.length;
    for (let i = 0; i < len; i++) {
      const sample = this.analyserBuffer[i];
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / len);

    const nowMs = performance.now();
    if (rms >= RMS_ON_THRESHOLD) {
      this.lastAboveThresholdMs = nowMs;
    }

    const nextSpeaking = this.selfSpeaking
      ? rms >= RMS_OFF_THRESHOLD ||
        nowMs - this.lastAboveThresholdMs <= SPEAKING_HOLD_MS
      : rms >= RMS_ON_THRESHOLD;

    if (nextSpeaking !== this.selfSpeaking) {
      this.selfSpeaking = nextSpeaking;
      this.wsClient.sendVoiceSignal({
        signalType: 'speaking',
        speaking: nextSpeaking,
      });
    }

    const scaled = Math.min(1, Math.max(0.15, rms * 14));
    this.waveformBars = [
      Number(Math.min(1, scaled * 0.85).toFixed(2)),
      Number(Math.min(1, scaled * 1.15).toFixed(2)),
      Number(Math.min(1, scaled * 0.95).toFixed(2)),
      Number(Math.min(1, scaled * 0.75).toFixed(2)),
    ];
    this.emit();
  }

  public toggleSelfMute(): void {
    this.setSelfMuted(!this.selfMuted);
  }

  public setSelfMuted(muted: boolean): void {
    this.selfMuted = muted;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (muted && this.selfSpeaking) {
      this.selfSpeaking = false;
      if (this.state === 'connected') {
        this.wsClient.sendVoiceSignal({
          signalType: 'speaking',
          speaking: false,
        });
      }
    }
    this.emit();
  }

  public setSpoilerShieldEnabled(enabled: boolean): void {
    this.spoilerShieldEnabled = enabled;
    this.emit();
  }

  public setPeerVolume(peerId: string, volume: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    const existing = this.peerSettings.get(peerId) ?? {
      volume: 100,
      muted: false,
      speaking: false,
    };
    existing.volume = clamped;
    this.peerSettings.set(peerId, existing);
    this.applyPeerGain(peerId);
    this.emit();
  }

  public togglePeerMute(peerId: string): void {
    const existing = this.peerSettings.get(peerId) ?? {
      volume: 100,
      muted: false,
      speaking: false,
    };
    existing.muted = !existing.muted;
    this.peerSettings.set(peerId, existing);
    this.applyPeerGain(peerId);
    this.emit();
  }

  private applyPeerGain(peerId: string): void {
    const entry = this.peerEntries.get(peerId);
    const settings = this.peerSettings.get(peerId);
    if (!entry || !settings) return;

    const linearGain = settings.muted ? 0 : settings.volume / 100;
    if (entry.gainNode && this.audioCtx) {
      entry.gainNode.gain.setTargetAtTime(
        linearGain,
        this.audioCtx.currentTime,
        0.03
      );
    } else if (entry.audioEl) {
      entry.audioEl.volume = Math.min(1, linearGain);
      entry.audioEl.muted = settings.muted;
    }
  }

  private getRadioSoftClipCurve(): Float32Array<ArrayBuffer> {
    if (this.radioSoftClipCurve) return this.radioSoftClipCurve;
    const samples = 256;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const drive = 2.6;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
    }
    this.radioSoftClipCurve = curve;
    return curve;
  }

  private playSquelchPulse(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.065));
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.sin((i / len) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * env * 0.18;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1450;
      bp.Q.value = 1.6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.07);
    } catch {
      // Ignore in headless contexts
    }
  }

  private reconnectPeerAudioGraph(
    peerId: string,
    entry: PeerConnectionEntry,
    mode: PeerVoiceRoutingMode
  ): void {
    const ctx = this.audioCtx;
    if (!ctx || !entry.sourceNode || !entry.gainNode) {
      entry.routingMode = mode;
      return;
    }

    try {
      entry.sourceNode.disconnect();
      entry.pannerNode?.disconnect();
      entry.radioBandpassNode?.disconnect();
      entry.radioShaperNode?.disconnect();

      if (mode === 'spatial') {
        if (!entry.pannerNode) {
          const panner = ctx.createPanner();
          panner.panningModel = 'HRTF';
          panner.distanceModel = 'inverse';
          panner.refDistance = 1.4;
          panner.maxDistance = 26;
          panner.rolloffFactor = 1.35;
          entry.pannerNode = panner;
        }
        entry.sourceNode.connect(entry.pannerNode);
        entry.pannerNode.connect(entry.gainNode);
      } else if (mode === 'radio') {
        if (!entry.radioBandpassNode) {
          // VHF Walkie-Talkie bandpass covering ~300Hz–2800Hz (geometric center ~916Hz, Q=0.55)
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1150;
          bp.Q.value = 0.85;
          entry.radioBandpassNode = bp;
        }
        if (!entry.radioShaperNode) {
          const shaper = ctx.createWaveShaper();
          shaper.curve = this.getRadioSoftClipCurve();
          shaper.oversample = '2x';
          entry.radioShaperNode = shaper;
        }
        entry.sourceNode.connect(entry.radioBandpassNode);
        entry.radioBandpassNode.connect(entry.radioShaperNode);
        entry.radioShaperNode.connect(entry.gainNode);
      } else {
        entry.sourceNode.connect(entry.gainNode);
      }

      if (entry.routingMode !== mode && mode === 'radio') {
        this.playSquelchPulse();
      }
      entry.routingMode = mode;
    } catch {
      entry.routingMode = mode;
    }
  }

  public setListenerTransform(
    pos: readonly [number, number, number],
    yawRad: number,
    pitchRad: number
  ): void {
    const ctx = this.audioCtx;
    if (!ctx || !ctx.listener) return;
    const now = ctx.currentTime;
    const listener = ctx.listener;
    const cosPitch = Math.cos(pitchRad);
    const fwdX = -Math.sin(yawRad) * cosPitch;
    const fwdY = Math.sin(pitchRad);
    const fwdZ = -Math.cos(yawRad) * cosPitch;

    try {
      if (listener.positionX) {
        listener.positionX.setTargetAtTime(pos[0], now, 0.03);
        listener.positionY.setTargetAtTime(pos[1], now, 0.03);
        listener.positionZ.setTargetAtTime(pos[2], now, 0.03);
        listener.forwardX.setTargetAtTime(fwdX, now, 0.03);
        listener.forwardY.setTargetAtTime(fwdY, now, 0.03);
        listener.forwardZ.setTargetAtTime(fwdZ, now, 0.03);
        listener.upX.setTargetAtTime(0, now, 0.03);
        listener.upY.setTargetAtTime(1, now, 0.03);
        listener.upZ.setTargetAtTime(0, now, 0.03);
      }
    } catch {
      // Ignore listener API differences
    }
  }

  public setPeerRouting(
    peerId: string,
    mode: PeerVoiceRoutingMode,
    pos: readonly [number, number, number] = [0, 1.5, 0]
  ): void {
    this.desiredPeerRouting.set(peerId, {
      mode,
      pos: [pos[0], pos[1], pos[2]],
    });

    const settings = this.peerSettings.get(peerId);
    if (settings && settings.routingMode !== mode) {
      settings.routingMode = mode;
    }

    const entry = this.peerEntries.get(peerId);
    if (!entry) return;

    if (entry.routingMode !== mode) {
      this.reconnectPeerAudioGraph(peerId, entry, mode);
    }

    entry.lastPosition = [pos[0], pos[1], pos[2]];
    if (mode === 'spatial' && entry.pannerNode && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      try {
        if (entry.pannerNode.positionX) {
          entry.pannerNode.positionX.setTargetAtTime(pos[0], now, 0.04);
          entry.pannerNode.positionY.setTargetAtTime(pos[1], now, 0.04);
          entry.pannerNode.positionZ.setTargetAtTime(pos[2], now, 0.04);
        }
      } catch {
        // Ignore
      }
    }
  }

  public setBureauVoiceBanner(
    mode: BureauVoiceBannerMode,
    channelLabel: string | null = mode === 'dispatch_radio'
      ? 'BUREAU DISPATCH · CH 13'
      : mode === 'spatial'
        ? 'SPATIAL · HRTF'
        : null
  ): void {
    if (
      this.bureauVoiceMode === mode &&
      this.bureauChannelLabel === channelLabel
    ) {
      return;
    }
    this.bureauVoiceMode = mode;
    this.bureauChannelLabel = channelLabel;
    this.emit();
  }

  public clearBureauVoiceRouting(): void {
    this.desiredPeerRouting.clear();
    for (const [peerId, entry] of this.peerEntries.entries()) {
      if (entry.routingMode !== 'standard') {
        this.reconnectPeerAudioGraph(peerId, entry, 'standard');
      }
    }
    for (const settings of this.peerSettings.values()) {
      settings.routingMode = 'standard';
    }
    this.setBureauVoiceBanner('standard', null);
  }

  private getOrCreatePeerConnection(peerId: string): PeerConnectionEntry {
    const existing = this.peerEntries.get(peerId);
    if (existing) return existing;

    if (!this.peerSettings.has(peerId)) {
      this.peerSettings.set(peerId, {
        volume: 100,
        muted: false,
        speaking: false,
      });
    }

    const pc = new RTCPeerConnection({
      iceServers: this.getIceServers(),
    });

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    const desired = this.desiredPeerRouting.get(peerId);
    const entry: PeerConnectionEntry = {
      pc,
      audioEl: null,
      gainNode: null,
      sourceNode: null,
      pannerNode: null,
      radioBandpassNode: null,
      radioShaperNode: null,
      routingMode: 'standard',
      lastPosition: desired ? [...desired.pos] : [0, 1.5, 0],
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.wsClient.sendVoiceSignal({
          targetPlayerId: peerId,
          signalType: 'ice',
          candidate: {
            candidate: ev.candidate.candidate,
            sdpMid: ev.candidate.sdpMid ?? null,
            sdpMLineIndex: ev.candidate.sdpMLineIndex ?? null,
          },
        });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (!stream) return;

      const audio = new Audio();
      audio.srcObject = stream;
      audio.autoplay = true;
      entry.audioEl = audio;

      if (this.audioCtx) {
        try {
          const srcNode = this.audioCtx.createMediaStreamSource(stream);
          const gainNode = this.audioCtx.createGain();
          gainNode.connect(this.audioCtx.destination);
          entry.sourceNode = srcNode;
          entry.gainNode = gainNode;
          const targetMode = this.desiredPeerRouting.get(peerId)?.mode ?? 'standard';
          this.reconnectPeerAudioGraph(peerId, entry, targetMode);
          // Mute raw audio element output when routed through Web Audio GainNode
          audio.muted = true;
        } catch {
          // Fallback to HTMLAudioElement volume
        }
      }
      audio.play().catch(() => {});
      this.applyPeerGain(peerId);
    };

    this.peerEntries.set(peerId, entry);
    return entry;
  }

  private async createAndSendOffer(peerId: string): Promise<void> {
    if (this.state !== 'connected') return;
    try {
      const entry = this.getOrCreatePeerConnection(peerId);
      const offer = await entry.pc.createOffer();
      await entry.pc.setLocalDescription(offer);
      if (offer.sdp) {
        this.wsClient.sendVoiceSignal({
          targetPlayerId: peerId,
          signalType: 'offer',
          sdp: offer.sdp,
        });
      }
    } catch {
      // Ignore transient WebRTC negotiation failure
    }
  }

  private async handleInboundSignal(
    msg: VoiceSignalServerMessage
  ): Promise<void> {
    const peerId = msg.fromPlayerId;

    if (msg.signalType === 'speaking') {
      const existing = this.peerSettings.get(peerId) ?? {
        volume: 100,
        muted: false,
        speaking: false,
      };
      const prevSpeaking = existing.speaking;
      existing.speaking = Boolean(msg.speaking);
      this.peerSettings.set(peerId, existing);
      const entry = this.peerEntries.get(peerId);
      if (entry && entry.routingMode === 'radio' && prevSpeaking !== existing.speaking) {
        this.playSquelchPulse();
      }
      this.emit();
      return;
    }

    if (msg.signalType === 'leave') {
      this.closePeer(peerId);
      this.emit();
      return;
    }

    if (msg.signalType === 'join') {
      if (this.state === 'connected') {
        await this.createAndSendOffer(peerId);
      }
      return;
    }

    if (this.state !== 'connected') return;

    if (msg.signalType === 'offer' && msg.sdp) {
      try {
        const entry = this.getOrCreatePeerConnection(peerId);
        await entry.pc.setRemoteDescription({
          type: 'offer',
          sdp: msg.sdp,
        });
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        if (answer.sdp) {
          this.wsClient.sendVoiceSignal({
            targetPlayerId: peerId,
            signalType: 'answer',
            sdp: answer.sdp,
          });
        }
      } catch {
        // Ignore
      }
      return;
    }

    if (msg.signalType === 'answer' && msg.sdp) {
      try {
        const entry = this.peerEntries.get(peerId);
        if (entry) {
          await entry.pc.setRemoteDescription({
            type: 'answer',
            sdp: msg.sdp,
          });
        }
      } catch {
        // Ignore
      }
      return;
    }

    if (msg.signalType === 'ice' && msg.candidate) {
      try {
        const entry = this.peerEntries.get(peerId);
        if (entry) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        }
      } catch {
        // Ignore
      }
    }
  }

  private closePeer(peerId: string): void {
    const entry = this.peerEntries.get(peerId);
    if (!entry) return;
    try {
      entry.sourceNode?.disconnect();
      entry.pannerNode?.disconnect();
      entry.radioBandpassNode?.disconnect();
      entry.radioShaperNode?.disconnect();
      entry.gainNode?.disconnect();
      if (entry.audioEl) {
        entry.audioEl.pause();
        entry.audioEl.srcObject = null;
      }
      entry.pc.close();
    } catch {
      // Ignore
    }
    this.peerEntries.delete(peerId);
  }

  public disconnect(): void {
    if (this.meterInterval) {
      clearInterval(this.meterInterval);
      this.meterInterval = null;
    }

    for (const peerId of Array.from(this.peerEntries.keys())) {
      this.closePeer(peerId);
    }

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }

    if (this.state === 'connected') {
      this.wsClient.sendVoiceSignal({ signalType: 'leave' });
    }

    this.selfSpeaking = false;
    this.waveformBars = [0.15, 0.15, 0.15, 0.15];
    this.state = 'disconnected';
    this.emit();
  }

  public dispose(): void {
    this.disconnect();
    this.unsubscribeSignal();
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
