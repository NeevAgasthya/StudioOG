import type { DetectiveRoleBadge } from '../../../shared/protocol.ts';

export type AudioFilterMode = 'lowpass' | 'highpass' | 'bandpass';

export interface AudioDeckSnapshot {
  readonly playing: boolean;
  readonly positionSec: number;
  readonly durationSec: number;
  readonly filterMode: AudioFilterMode;
  readonly cutoffHz: number;
  readonly qFactor: number;
  readonly monsoonFilteredOut: boolean;
  readonly whisperedClueText: string | null;
  readonly windowMicBellSec: number;
  readonly recordingBellMarkerSec: number;
  readonly measuredDelaySec: number;
  readonly acousticDelayVerified: boolean;
}

export const AUDIO_TAPE_DURATION_SEC = 18.0;
export const WINDOW_MIC_CROSSING_BELL_SEC = 7.24;
export const RECORDING_CROSSING_BELL_SEC = 7.42;
export const TARGET_ACOUSTIC_DELAY_SEC = 0.18;
export const ACOUSTIC_DELAY_TOLERANCE_SEC = 0.04;

/**
 * Role-gating helper: Audio Deck is gated to `audio_analyst` in 4+ player lobbies,
 * and open to every detective in 1-3 player lobbies.
 */
export function canAccessAudioDeck(
  roleBadge: DetectiveRoleBadge | undefined,
  lobbyPlayerCount: number
): boolean {
  if (lobbyPlayerCount <= 3) return true;
  return roleBadge === 'audio_analyst';
}

/**
 * Reel-to-Reel Audio Scrubber & Spectrogram (`AudioDeckInstrument.ts`).
 * - Interactive scrub wheel + Low-Pass / High-Pass / Band-Pass frequency knobs wired to
 *   a live Web Audio `BiquadFilterNode` (with clean headless fallback).
 * - Filtering monsoon rain (`highpass >= 1150 Hz` or `bandpass` centered `1350–2550 Hz`)
 *   isolates the hidden whispered voice band.
 * - Syncing the background Secunderabad railway crossing bell on Subba Rao's phone tape
 *   against Bureau 13's live window mic calculates the exact `0.18s` acoustic delay proving
 *   the caller is inside the building.
 */
export class BureauAudioDeckInstrument {
  private playing = false;
  private positionSec = 4.2;
  private filterMode: AudioFilterMode = 'lowpass';
  private cutoffHz = 900;
  private qFactor = 1.6;
  private whisperedClueUnlocked = false;
  private recordingBellMarkerSec = 6.6;
  private acousticDelayVerified = false;

  // Live Web Audio API nodes (created lazily on browser gesture; null in headless tests)
  private audioCtx: AudioContext | null = null;
  private biquadFilter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private bellOsc: OscillatorNode | null = null;
  private bellGain: GainNode | null = null;

  private readonly onDiscovery?: (finding: {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly backNote: string;
  }) => void;

  constructor(options?: {
    readonly onDiscovery?: (finding: {
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly backNote: string;
    }) => void;
  }) {
    this.onDiscovery = options?.onDiscovery;
  }

  public isMonsoonFilteredOut(): boolean {
    if (this.filterMode === 'highpass' && this.cutoffHz >= 1150 && this.cutoffHz <= 2600) {
      return true;
    }
    if (
      this.filterMode === 'bandpass' &&
      this.cutoffHz >= 1350 &&
      this.cutoffHz <= 2550
    ) {
      return true;
    }
    return false;
  }

  public setFilter(patch: {
    readonly mode?: AudioFilterMode;
    readonly cutoffHz?: number;
    readonly qFactor?: number;
  }): void {
    if (patch.mode) this.filterMode = patch.mode;
    if (typeof patch.cutoffHz === 'number') {
      this.cutoffHz = Math.max(120, Math.min(4800, patch.cutoffHz));
    }
    if (typeof patch.qFactor === 'number') {
      this.qFactor = Math.max(0.5, Math.min(8.0, patch.qFactor));
    }

    if (this.biquadFilter && this.audioCtx) {
      this.biquadFilter.type = this.filterMode;
      this.biquadFilter.frequency.setTargetAtTime(
        this.cutoffHz,
        this.audioCtx.currentTime,
        0.02
      );
      this.biquadFilter.Q.setTargetAtTime(
        this.qFactor,
        this.audioCtx.currentTime,
        0.02
      );
    }

    if (!this.whisperedClueUnlocked && this.isMonsoonFilteredOut()) {
      this.whisperedClueUnlocked = true;
      this.onDiscovery?.({
        id: 'pin_audio_whisper_roll09',
        title: 'Filtered Tape · Whisper',
        subtitle: 'Monsoon Rain Stripped @ 1.8 kHz',
        backNote:
          'Stripping the low-frequency monsoon rain band isolates a whispered warning behind Subba Rao\'s call: "Roll nine... taped under the box... Pratap paid at eleven forty-two."',
      });
    }
  }

  public scrubTo(sec: number): number {
    this.positionSec = Math.max(0, Math.min(AUDIO_TAPE_DURATION_SEC, sec));
    return this.positionSec;
  }

  public setRecordingBellMarker(sec: number): {
    readonly measuredDelaySec: number;
    readonly verified: boolean;
  } {
    this.recordingBellMarkerSec = Math.max(
      5.0,
      Math.min(10.0, Number(sec.toFixed(2)))
    );
    const measuredDelaySec = Number(
      (this.recordingBellMarkerSec - WINDOW_MIC_CROSSING_BELL_SEC).toFixed(2)
    );
    const verified =
      Math.abs(measuredDelaySec - TARGET_ACOUSTIC_DELAY_SEC) <=
      ACOUSTIC_DELAY_TOLERANCE_SEC;

    if (verified && !this.acousticDelayVerified) {
      this.acousticDelayVerified = true;
      this.onDiscovery?.({
        id: 'pin_audio_018s_delay',
        title: '0.18s Crossing Bell Delay',
        subtitle: 'Caller Is Inside Bureau 13 Building',
        backNote: `Window Mic Bell (${WINDOW_MIC_CROSSING_BELL_SEC.toFixed(2)}s) vs Subba Rao Recording Bell (${this.recordingBellMarkerSec.toFixed(2)}s) = ${measuredDelaySec.toFixed(2)}s acoustic propagation delay (~61m / upper floor resonance). Caller is inside this building!`,
      });
    }

    return { measuredDelaySec, verified };
  }

  public togglePlayback(): boolean {
    this.playing = !this.playing;
    if (this.playing) {
      this.ensureWebAudioGraph();
      if (this.audioCtx?.state === 'suspended') {
        void this.audioCtx.resume();
      }
      if (this.masterGain && this.audioCtx) {
        this.masterGain.gain.setTargetAtTime(0.14, this.audioCtx.currentTime, 0.04);
      }
    } else if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(0.0, this.audioCtx.currentTime, 0.04);
    }
    return this.playing;
  }

  public stopPlayback(): void {
    this.playing = false;
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(0.0, this.audioCtx.currentTime, 0.04);
    }
  }

  public update(dtSec: number): void {
    if (!this.playing) return;
    const step = Math.max(0, Math.min(0.1, dtSec));
    this.positionSec += step;
    if (this.positionSec >= AUDIO_TAPE_DURATION_SEC) {
      this.positionSec = 0;
    }

    // Pulse the railway crossing bell oscillator when playhead crosses 7.24s or 7.42s
    if (this.bellGain && this.audioCtx) {
      const distWindow = Math.abs(this.positionSec - WINDOW_MIC_CROSSING_BELL_SEC);
      const distRec = Math.abs(this.positionSec - RECORDING_CROSSING_BELL_SEC);
      const bellEnv =
        distWindow < 0.14 || distRec < 0.14 ? 0.32 : 0.0;
      this.bellGain.gain.setTargetAtTime(
        bellEnv,
        this.audioCtx.currentTime,
        0.015
      );
    }
  }

  /**
   * Renders the live dual-track Spectrogram & Railway Crossing Bell Delay display
   * onto a `<canvas>` inside the Audio Deck Workbench.
   */
  public renderSpectrogramToCanvas(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0B0C0E';
    ctx.fillRect(0, 0, w, h);

    // Subtle forensic frequency grid
    ctx.strokeStyle = 'rgba(239, 236, 230, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      const y = (h / 5) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const bars = 64;
    const barW = w / bars;
    const monsoonStripped = this.isMonsoonFilteredOut();

    for (let i = 0; i < bars; i++) {
      const tSec = (i / bars) * AUDIO_TAPE_DURATION_SEC;
      // Monsoon rain floor (suppressed when High-Pass / Band-Pass is dialed in)
      const rainAmp = monsoonStripped ? 0.12 : 0.62;
      const rainWave =
        (0.5 + 0.5 * Math.sin(i * 1.9 + this.positionSec * 4.5)) * rainAmp;

      // Whispered clue band (9.5s -> 15.2s) becomes razor clear once rain is stripped
      const inWhisper = tSec >= 9.2 && tSec <= 15.4;
      const whisperAmp = inWhisper ? (monsoonStripped ? 0.85 : 0.25) : 0;

      // Railway crossing bell spikes at 7.24s (live window mic) and 7.42s (phone tape)
      const nearWindowBell = Math.abs(tSec - WINDOW_MIC_CROSSING_BELL_SEC) < 0.24;
      const nearRecBell = Math.abs(tSec - RECORDING_CROSSING_BELL_SEC) < 0.24;

      const totalH = Math.min(
        0.95,
        rainWave * 0.55 +
          whisperAmp * 0.52 +
          (nearWindowBell || nearRecBell ? 0.88 : 0)
      );

      const px = i * barW;
      const bh = totalH * (h - 28);
      if (nearWindowBell) {
        ctx.fillStyle = '#9FB3A8';
      } else if (nearRecBell) {
        ctx.fillStyle = '#D4A359';
      } else if (inWhisper && monsoonStripped) {
        ctx.fillStyle = '#D8C7A8';
      } else {
        ctx.fillStyle = 'rgba(159, 179, 168, 0.36)';
      }

      ctx.fillRect(px + 1, h - 18 - bh, Math.max(2, barW - 2), bh);
    }

    // Window Mic Bell vertical reference line (7.24s)
    const winX = (WINDOW_MIC_CROSSING_BELL_SEC / AUDIO_TAPE_DURATION_SEC) * w;
    ctx.strokeStyle = '#9FB3A8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(winX, 8);
    ctx.lineTo(winX, h - 16);
    ctx.stroke();

    // User-synced Recording Bell Marker line
    const recX = (this.recordingBellMarkerSec / AUDIO_TAPE_DURATION_SEC) * w;
    ctx.strokeStyle = this.acousticDelayVerified ? '#D4A359' : '#9B1C1C';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(recX, 8);
    ctx.lineTo(recX, h - 16);
    ctx.stroke();

    // Playhead cursor
    const playX = (this.positionSec / AUDIO_TAPE_DURATION_SEC) * w;
    ctx.strokeStyle = '#EFECE6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, h);
    ctx.stroke();

    // Frequency filter readout label
    ctx.fillStyle = '#EFECE6';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `FILTER: ${this.filterMode.toUpperCase()} @ ${Math.round(this.cutoffHz)} Hz (Q=${this.qFactor.toFixed(1)})`,
      10,
      16
    );
  }

  public getSnapshot(): AudioDeckSnapshot {
    const measuredDelaySec = Number(
      (this.recordingBellMarkerSec - WINDOW_MIC_CROSSING_BELL_SEC).toFixed(2)
    );
    return {
      playing: this.playing,
      positionSec: Number(this.positionSec.toFixed(2)),
      durationSec: AUDIO_TAPE_DURATION_SEC,
      filterMode: this.filterMode,
      cutoffHz: Math.round(this.cutoffHz),
      qFactor: Number(this.qFactor.toFixed(1)),
      monsoonFilteredOut: this.isMonsoonFilteredOut(),
      whisperedClueText:
        this.whisperedClueUnlocked || this.isMonsoonFilteredOut()
          ? '"...Roll nine... taped under the cardboard box... Pratap paid at eleven forty-two..."'
          : null,
      windowMicBellSec: WINDOW_MIC_CROSSING_BELL_SEC,
      recordingBellMarkerSec: this.recordingBellMarkerSec,
      measuredDelaySec,
      acousticDelayVerified: this.acousticDelayVerified,
    };
  }

  private ensureWebAudioGraph(): void {
    if (this.audioCtx || typeof window === 'undefined') return;
    const AudioCtxCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtxCtor) return;

    try {
      const ctx = new AudioCtxCtor();
      const filter = ctx.createBiquadFilter();
      filter.type = this.filterMode;
      filter.frequency.value = this.cutoffHz;
      filter.Q.value = this.qFactor;

      const gain = ctx.createGain();
      gain.gain.value = 0.0;

      // Looping monsoon tape hiss + filtered voice-band texture
      const bufferLen = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
      const channel = noiseBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferLen; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.06 * white) / 1.06;
        channel[i] = lastOut * 2.4;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;
      noise.loop = true;

      // Railway crossing bell harmonic ping (980 Hz metallic ring)
      const bellOsc = ctx.createOscillator();
      bellOsc.type = 'triangle';
      bellOsc.frequency.value = 980;
      const bellGain = ctx.createGain();
      bellGain.gain.value = 0.0;

      noise.connect(filter);
      bellOsc.connect(bellGain);
      bellGain.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      noise.start();
      bellOsc.start();

      this.audioCtx = ctx;
      this.biquadFilter = filter;
      this.masterGain = gain;
      this.noiseSource = noise;
      this.bellOsc = bellOsc;
      this.bellGain = bellGain;
    } catch {
      // Graceful fallback in restricted audio environments
    }
  }

  public dispose(): void {
    this.stopPlayback();
    try {
      this.noiseSource?.stop();
      this.bellOsc?.stop();
      void this.audioCtx?.close();
    } catch {
      // Ignore already-closed audio context
    }
    this.audioCtx = null;
    this.biquadFilter = null;
    this.masterGain = null;
    this.noiseSource = null;
    this.bellOsc = null;
    this.bellGain = null;
  }
}
