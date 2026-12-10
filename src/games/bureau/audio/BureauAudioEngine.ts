import type {
  BureauVoiceBannerMode,
  PeerVoiceRoutingMode,
  StudioVoiceEngine,
} from '../../../services/voiceEngine.ts';
import type { BureauLocationIdProtocol } from '../../../shared/protocol.ts';

export interface SpatialVoicePeerInput {
  readonly playerId: string;
  readonly locationId: BureauLocationIdProtocol;
  readonly position: readonly [number, number, number];
  readonly connected: boolean;
}

export interface BureauLocationAcousticProfile {
  readonly locationId: BureauLocationIdProtocol;
  readonly rainCutoffHz: number;
  readonly rainGain: number;
  readonly fluorescentHumGain: number;
  readonly tinRoofResonanceGain: number;
  readonly yardClatterActive: boolean;
  readonly chemicalDripActive: boolean;
}

export interface BureauAudioSnapshot {
  readonly locationId: BureauLocationIdProtocol;
  readonly silenceActive: boolean;
  readonly ambienceGain: number;
  readonly voiceBannerMode: BureauVoiceBannerMode;
  readonly radioPeersCount: number;
  readonly spatialPeersCount: number;
  readonly acousticProfile: BureauLocationAcousticProfile;
}

/**
 * Bureau 13 Phase 6 — Spatial Horror Voice Coordinator & Procedural Soundscape Engine.
 *
 * 100% Web Audio API procedural synthesis (zero external audio files, headless-safe):
 * - Monsoon rain on window glass (filtered brown/pink noise modulated per location)
 * - Ceiling-fan 3rd-rotation mechanical click in Bureau 13 HQ
 * - Mortuary 50Hz/100Hz fluorescent hum (drops dead during 4s blackouts + spark crackle)
 * - Distant Secunderabad Yard 4 twin-tone railway horn
 * - **The Silence Mechanic**: smoothly drops ambience to near-zero right before diegetic
 *   scares or the 04:05 AM breaker trip so sudden dead silence creates pure dread
 * - **Spatial HRTF vs. VHF Walkie-Talkie Dispatch Radio**:
 *   Same-location teammates route through `StudioVoiceEngine`'s HRTF `PannerNode`;
 *   cross-location teammates automatically engage the `300Hz–2800Hz` VHF Radio filter +
 *   squelch click and morph Dynamic Island to `BUREAU DISPATCH · CH 13`.
 */
export class BureauAudioEngine {
  private readonly voiceEngine: StudioVoiceEngine | null;

  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private tinRoofFilter: BiquadFilterNode | null = null;
  private tinRoofGain: GainNode | null = null;
  private humGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private humOsc50: OscillatorNode | null = null;
  private humOsc100: OscillatorNode | null = null;

  private currentLocationId: BureauLocationIdProtocol = 'bureau_hq';
  private fluorescentBlackout = false;
  private silenceRemainingSec = 0;
  private currentAmbienceLevel = 1.0;

  private fanRotationAccumulatorSec = 0;
  private fanRotationCount = 0;
  private hornCooldownSec = 24;
  private yardClatterCooldownSec = 14;
  private chemicalDripCooldownSec = 3.8;
  private tinPatterCooldownSec = 2.4;
  private thunderIntensity01 = 0.15;
  private thunderCooldownSec = 28;
  private alwaysRoomVoice = false;

  private voiceBannerMode: BureauVoiceBannerMode = 'standard';
  private lastRadioPeersCount = 0;
  private lastSpatialPeersCount = 0;
  private readonly peerModes = new Map<string, PeerVoiceRoutingMode>();
  private disposed = false;

  constructor(voiceEngine: StudioVoiceEngine | null = null) {
    this.voiceEngine = voiceEngine;
  }

  /**
   * Lazily initializes the Web Audio procedural horror soundscape after a user gesture.
   * Gracefully no-ops in headless test environments where `AudioContext` is absent.
   */
  public ensureStarted(): void {
    if (this.disposed || this.audioCtx) {
      if (this.audioCtx?.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return;
    }

    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.audioCtx = ctx;

      const master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
      this.masterGain = master;

      const ambience = ctx.createGain();
      ambience.gain.value = 1.0;
      ambience.connect(master);
      this.ambienceGain = ambience;

      // 1. Monsoon rain on glass (3-second seamless filtered pink-ish noise loop)
      const rainLen = Math.max(1, Math.floor(ctx.sampleRate * 3));
      const rainBuf = ctx.createBuffer(1, rainLen, ctx.sampleRate);
      const rainData = rainBuf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < rainLen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        rainData[i] = (b0 + b1 + b2 + white * 0.02) * 0.7;
      }

      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = rainBuf;
      rainSrc.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'lowpass';
      rainFilter.frequency.value = 920;
      rainFilter.Q.value = 0.6;

      const rainGain = ctx.createGain();
      rainGain.gain.value = 0.28;

      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(ambience);

      // Resonant corrugated-tin roof rain branch (active inside Platform 6 Godown)
      const tinFilter = ctx.createBiquadFilter();
      tinFilter.type = 'bandpass';
      tinFilter.frequency.value = 1480;
      tinFilter.Q.value = 2.8;
      const tinGain = ctx.createGain();
      tinGain.gain.value = 0.0;
      rainSrc.connect(tinFilter);
      tinFilter.connect(tinGain);
      tinGain.connect(ambience);

      rainSrc.start();

      this.rainSource = rainSrc;
      this.rainFilter = rainFilter;
      this.rainGain = rainGain;
      this.tinRoofFilter = tinFilter;
      this.tinRoofGain = tinGain;

      // 2. Fluorescent tube 50Hz/100Hz hum (active in Mortuary Annex)
      const humGain = ctx.createGain();
      humGain.gain.value = 0.0;
      humGain.connect(ambience);

      const osc50 = ctx.createOscillator();
      osc50.type = 'sawtooth';
      osc50.frequency.value = 50;
      const humLp = ctx.createBiquadFilter();
      humLp.type = 'lowpass';
      humLp.frequency.value = 180;
      osc50.connect(humLp);

      const osc100 = ctx.createOscillator();
      osc100.type = 'sine';
      osc100.frequency.value = 100;
      osc100.connect(humLp);

      humLp.connect(humGain);
      osc50.start();
      osc100.start();

      this.humGain = humGain;
      this.humOsc50 = osc50;
      this.humOsc100 = osc100;

      this.applyLocationAcousticProfile(this.currentLocationId);
    } catch {
      this.audioCtx = null;
    }
  }

  public setLocation(locationId: BureauLocationIdProtocol): void {
    this.currentLocationId = locationId;
    this.applyLocationAcousticProfile(locationId);
  }

  public setAlwaysRoomVoice(enabled: boolean): void {
    this.alwaysRoomVoice = enabled;
  }

  public setThunderIntensity(level01: number): void {
    this.thunderIntensity01 = Math.max(0, Math.min(1, level01));
    if (this.thunderIntensity01 >= 0.3) {
      this.playThunderCrack();
    }
  }

  public playThunderCrack(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running' || this.silenceRemainingSec > 0) return;
    try {
      const now = ctx.currentTime;
      const dur = 1.8 + this.thunderIntensity01 * 1.4;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let acc = 0;
      for (let i = 0; i < len; i++) {
        acc = acc * 0.96 + (Math.random() * 2 - 1) * 0.18;
        data[i] = acc * Math.exp(-i / (len * 0.35));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 140 + this.thunderIntensity01 * 110;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.08 + this.thunderIntensity01 * 0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(lp);
      lp.connect(gain);
      gain.connect(this.ambienceGain ?? ctx.destination);
      src.start(now);
      src.stop(now + dur + 0.05);
    } catch {
      // Ignore
    }
  }

  public playExpressTrainPass(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const dur = 3.2;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let lpAcc = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.sin((i / len) * Math.PI);
        lpAcc = lpAcc * 0.92 + (Math.random() * 2 - 1) * 0.25;
        data[i] = lpAcc * env;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'lowpass';
      bp.frequency.setValueAtTime(120, now);
      bp.frequency.linearRampToValueAtTime(380, now + 1.4);
      bp.frequency.linearRampToValueAtTime(110, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.24, now);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      src.start(now);
      src.stop(now + dur + 0.05);
      this.playDistantRailwayHorn();
    } catch {
      // Ignore
    }
  }

  public playRotaryRingOnce(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 640;
      lfo.frequency.value = 20;
      lfoGain.gain.value = 48;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.65);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now);
      lfo.start(now);
      osc.stop(now + 0.68);
      lfo.stop(now + 0.68);
    } catch {
      // Ignore
    }
  }

  public playCameraShutterClick(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      for (const offset of [0, 0.048]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(offset === 0 ? 1480 : 980, now + offset);
        osc.frequency.exponentialRampToValueAtTime(180, now + offset + 0.025);
        gain.gain.setValueAtTime(0.14, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.0005, now + offset + 0.03);
        osc.connect(gain);
        gain.connect(this.masterGain ?? ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.035);
      }
    } catch {
      // Ignore
    }
  }

  public playRedStringSnap(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(290, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.14);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    } catch {
      // Ignore
    }
  }

  /**
   * Soft brass thumbtack thud into cork + brief card stock settle.
   */
  public playThumbtackPinThud(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.075);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.085);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);

      const tackOsc = ctx.createOscillator();
      const tackGain = ctx.createGain();
      tackOsc.type = 'triangle';
      tackOsc.frequency.setValueAtTime(840, now + 0.012);
      tackOsc.frequency.exponentialRampToValueAtTime(320, now + 0.045);
      tackGain.gain.setValueAtTime(0.045, now + 0.012);
      tackGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.05);
      tackOsc.connect(tackGain);
      tackGain.connect(this.masterGain ?? ctx.destination);
      tackOsc.start(now + 0.012);
      tackOsc.stop(now + 0.055);
    } catch {
      // Ignore
    }
  }

  /**
   * Soft downward paper rustle when unpinning or removing an evidence card.
   */
  public playCardRemoveRustle(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(78, now + 0.11);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.12);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.125);
    } catch {
      // Ignore
    }
  }

  /**
   * Restrained warm two-tone discovery pulse when a verified Case 01 story connection is linked.
   */
  public playStoryConnectionPulse(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const notes = [440, 554.37];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.08;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.075, start);
        gain.gain.exponentialRampToValueAtTime(0.0005, start + 0.28);
        osc.connect(gain);
        gain.connect(this.masterGain ?? ctx.destination);
        osc.start(start);
        osc.stop(start + 0.3);
      });
    } catch {
      // Ignore
    }
  }

  /**
   * Subtle monsoon lowpass audio swell & brief ambience dip when crossfading between rooms.
   */
  public playRoomTransitionSwell(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      if (this.ambienceGain && this.silenceRemainingSec <= 0) {
        this.ambienceGain.gain.setTargetAtTime(0.45, now, 0.06);
        this.ambienceGain.gain.setTargetAtTime(1.0, now + 0.16, 0.14);
      }
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(74, now + 0.34);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(320, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + 0.34);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.065, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.36);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.38);
    } catch {
      // Ignore
    }
  }

  /**
   * Subtle, tactile acknowledgement tone when an investigation objective or clue is unlocked.
   */
  public playObjectiveAdvanceChime(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.11);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    } catch {
      // Ignore
    }
  }

  public playDistantPoliceSirens(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.linearRampToValueAtTime(760, now + 0.9);
      osc.frequency.linearRampToValueAtTime(520, now + 1.8);
      osc.frequency.linearRampToValueAtTime(760, now + 2.7);
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.04, now + 0.4);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 3.2);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 3.3);
    } catch {
      // Ignore
    }
  }

  public setFluorescentBlackout(active: boolean): void {
    if (this.fluorescentBlackout === active) return;
    this.fluorescentBlackout = active;
    if (this.humGain && this.audioCtx) {
      const target =
        this.currentLocationId === 'mortuary_annex' && !active ? 0.055 : 0.0;
      this.humGain.gain.setTargetAtTime(target, this.audioCtx.currentTime, 0.04);
    }
    if (active) {
      this.playElectricSparkClick();
    }
  }

  /**
   * **The Silence Mechanic**:
   * Smoothly drops rain, hum, and ambient room tone to near-zero right before
   * a diegetic scare or the 04:05 AM breaker trip — total silence creates pure dread.
   */
  public triggerDreadSilence(durationSec = 4.2): void {
    this.silenceRemainingSec = Math.max(this.silenceRemainingSec, durationSec);
    this.currentAmbienceLevel = 0.002;
    if (this.ambienceGain && this.audioCtx) {
      this.ambienceGain.gain.setTargetAtTime(
        0.002,
        this.audioCtx.currentTime,
        0.16
      );
    }
  }

  public playRadioSquelch(kind: 'open' | 'close' = 'open'): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const dur = kind === 'open' ? 0.07 : 0.055;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.24;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = kind === 'open' ? 1650 : 1220;
      bp.Q.value = 1.9;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      src.start(now);
      src.stop(now + dur + 0.01);

      // Subtle VHF roger pip on close
      if (kind === 'close') {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 1180;
        og.gain.setValueAtTime(0.045, now + 0.02);
        og.gain.exponentialRampToValueAtTime(0.0005, now + 0.09);
        osc.connect(og);
        og.connect(this.masterGain ?? ctx.destination);
        osc.start(now + 0.02);
        osc.stop(now + 0.1);
      }
    } catch {
      // Ignore
    }
  }

  public playDistantRailwayHorn(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running' || this.silenceRemainingSec > 0) return;
    try {
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.05, now + 0.55);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 2.8);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 460;

      // Indian Railways WDM-2 twin-tone minor-third chord (~220Hz + ~262Hz)
      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.setValueAtTime(218, now);
      oscA.frequency.linearRampToValueAtTime(212, now + 2.6);

      const oscB = ctx.createOscillator();
      oscB.type = 'sawtooth';
      oscB.frequency.setValueAtTime(261, now);
      oscB.frequency.linearRampToValueAtTime(254, now + 2.6);

      oscA.connect(lp);
      oscB.connect(lp);
      lp.connect(gain);
      gain.connect(this.ambienceGain ?? ctx.destination);

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + 2.9);
      oscB.stop(now + 2.9);
    } catch {
      // Ignore
    }
  }

  private playCeilingFanThirdClick(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running' || this.silenceRemainingSec > 0) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.022);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.028);
      osc.connect(gain);
      gain.connect(this.ambienceGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.03);
    } catch {
      // Ignore
    }
  }

  private playElectricSparkClick(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1950, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.04);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.05);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } catch {
      // Ignore
    }
  }

  public getAcousticProfileForLocation(
    loc: BureauLocationIdProtocol = this.currentLocationId
  ): BureauLocationAcousticProfile {
    if (loc === 'signal_cabin_4') {
      return {
        locationId: loc,
        rainCutoffHz: 1850,
        rainGain: 0.42,
        fluorescentHumGain: 0.012,
        tinRoofResonanceGain: 0.0,
        yardClatterActive: true,
        chemicalDripActive: false,
      };
    }
    if (loc === 'mortuary_annex') {
      return {
        locationId: loc,
        rainCutoffHz: 420,
        rainGain: 0.08,
        fluorescentHumGain: this.fluorescentBlackout ? 0.0 : 0.062,
        tinRoofResonanceGain: 0.0,
        yardClatterActive: false,
        chemicalDripActive: false,
      };
    }
    if (loc === 'quarters_14b') {
      return {
        locationId: loc,
        rainCutoffHz: 680,
        rainGain: 0.16,
        fluorescentHumGain: 0.0,
        tinRoofResonanceGain: 0.0,
        yardClatterActive: false,
        chemicalDripActive: true,
      };
    }
    if (loc === 'parcel_godown') {
      return {
        locationId: loc,
        rainCutoffHz: 1550,
        rainGain: 0.36,
        fluorescentHumGain: 0.018,
        tinRoofResonanceGain: 0.22,
        yardClatterActive: true,
        chemicalDripActive: false,
      };
    }
    return {
      locationId: 'bureau_hq',
      rainCutoffHz: 920,
      rainGain: 0.26,
      fluorescentHumGain: 0.0,
      tinRoofResonanceGain: 0.0,
      yardClatterActive: false,
      chemicalDripActive: false,
    };
  }

  private playDistantYardRailClatter(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running' || this.silenceRemainingSec > 0) return;
    try {
      const now = ctx.currentTime;
      for (let hit = 0; hit < 2; hit++) {
        const t = now + hit * 0.14;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(165 - hit * 18, t);
        osc.frequency.exponentialRampToValueAtTime(58, t + 0.11);
        filter.type = 'bandpass';
        filter.frequency.value = 320;
        filter.Q.value = 2.4;
        gain.gain.setValueAtTime(0.032, t);
        gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ambienceGain ?? ctx.destination);
        osc.start(t);
        osc.stop(t + 0.13);
      }
    } catch {
      // Ignore
    }
  }

  private playChemicalDropletPlink(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running' || this.silenceRemainingSec > 0) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(1420, now + 0.045);
      gain.gain.setValueAtTime(0.024, now);
      gain.gain.exponentialRampToValueAtTime(0.0004, now + 0.055);
      osc.connect(gain);
      gain.connect(this.ambienceGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch {
      // Ignore
    }
  }

  private playTinRoofRaindropPatter(): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running' || this.silenceRemainingSec > 0) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const bp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1620 + Math.random() * 420, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.025);
      bp.type = 'bandpass';
      bp.frequency.value = 1520;
      bp.Q.value = 3.5;
      gain.gain.setValueAtTime(0.028, now);
      gain.gain.exponentialRampToValueAtTime(0.0004, now + 0.03);
      osc.connect(bp);
      bp.connect(gain);
      gain.connect(this.ambienceGain ?? ctx.destination);
      osc.start(now);
      osc.stop(now + 0.035);
    } catch {
      // Ignore
    }
  }

  private applyLocationAcousticProfile(loc: BureauLocationIdProtocol): void {
    if (!this.audioCtx || !this.rainFilter || !this.rainGain || !this.humGain) {
      return;
    }
    const now = this.audioCtx.currentTime;
    const profile = this.getAcousticProfileForLocation(loc);
    this.rainFilter.frequency.setTargetAtTime(profile.rainCutoffHz, now, 0.25);
    this.rainGain.gain.setTargetAtTime(profile.rainGain, now, 0.25);
    this.humGain.gain.setTargetAtTime(profile.fluorescentHumGain, now, 0.2);
    if (this.tinRoofGain) {
      this.tinRoofGain.gain.setTargetAtTime(
        profile.tinRoofResonanceGain,
        now,
        0.25
      );
    }
  }

  /**
   * Advances procedural soundscape timers (ceiling-fan 3rd-rotation click,
   * distant Secunderabad railway horn, site-specific yard clatter / tin-roof rain /
   * darkroom chemical drips, and Silence Mechanic recovery).
   */
  public update(dtSec: number): void {
    if (this.disposed) return;

    if (this.silenceRemainingSec > 0) {
      this.silenceRemainingSec = Math.max(0, this.silenceRemainingSec - dtSec);
      if (this.silenceRemainingSec === 0) {
        this.currentAmbienceLevel = 1.0;
        if (this.ambienceGain && this.audioCtx) {
          this.ambienceGain.gain.setTargetAtTime(
            1.0,
            this.audioCtx.currentTime,
            0.9
          );
        }
      }
    }

    // Ceiling-fan 3rd-rotation click inside Bureau 13 HQ
    if (this.currentLocationId === 'bureau_hq') {
      this.fanRotationAccumulatorSec += dtSec;
      if (this.fanRotationAccumulatorSec >= 1.15) {
        this.fanRotationAccumulatorSec -= 1.15;
        this.fanRotationCount = (this.fanRotationCount + 1) % 3;
        if (this.fanRotationCount === 0) {
          this.playCeilingFanThirdClick();
        }
      }
    }

    // Distant Secunderabad Yard 4 railway horn every ~38–52 seconds
    if (
      this.currentLocationId === 'bureau_hq' ||
      this.currentLocationId === 'signal_cabin_4' ||
      this.currentLocationId === 'parcel_godown'
    ) {
      this.hornCooldownSec -= dtSec;
      if (this.hornCooldownSec <= 0) {
        this.hornCooldownSec = 42 + Math.random() * 14;
        this.playDistantRailwayHorn();
      }
    }

    // Signal Cabin 4 & Platform 6 Godown: distant railway yard rail-joint clatter
    if (
      this.currentLocationId === 'signal_cabin_4' ||
      this.currentLocationId === 'parcel_godown'
    ) {
      this.yardClatterCooldownSec -= dtSec;
      if (this.yardClatterCooldownSec <= 0) {
        this.yardClatterCooldownSec = 14 + Math.random() * 9;
        this.playDistantYardRailClatter();
      }
    }

    // Platform 6 Godown: resonant metallic raindrop patter on corrugated tin roof
    if (this.currentLocationId === 'parcel_godown') {
      this.tinPatterCooldownSec -= dtSec;
      if (this.tinPatterCooldownSec <= 0) {
        this.tinPatterCooldownSec = 1.8 + Math.random() * 1.6;
        this.playTinRoofRaindropPatter();
      }
    }

    // Keshav's Quarters 14B: hushed darkroom chemical droplet plinks
    if (this.currentLocationId === 'quarters_14b') {
      this.chemicalDripCooldownSec -= dtSec;
      if (this.chemicalDripCooldownSec <= 0) {
        this.chemicalDripCooldownSec = 3.2 + Math.random() * 2.1;
        this.playChemicalDropletPlink();
      }
    }

    // Intensifying monsoon thunder when Subba Rao witness bulletins escalate
    if (this.thunderIntensity01 >= 0.35) {
      this.thunderCooldownSec -= dtSec;
      if (this.thunderCooldownSec <= 0) {
        this.thunderCooldownSec = Math.max(
          9,
          28 - this.thunderIntensity01 * 16 + Math.random() * 6
        );
        this.playThunderCrack();
      }
    }
  }

  /**
   * Coordinates Spatial HRTF voice vs. VHF Walkie-Talkie Dispatch Radio across all peers
   * and updates Dynamic Island (`BUREAU DISPATCH · CH 13` whenever any teammate is in a
   * different location, or `SPATIAL · HRTF` when teammates share the same 3D room).
   */
  public syncSpatialVoice(
    localLocationId: BureauLocationIdProtocol,
    localEyePos: readonly [number, number, number],
    localYawRad: number,
    localPitchRad: number,
    remotePeers: readonly SpatialVoicePeerInput[]
  ): BureauVoiceBannerMode {
    this.voiceEngine?.setListenerTransform(
      localEyePos,
      localYawRad,
      localPitchRad
    );

    let radioPeers = 0;
    let spatialPeers = 0;
    let switchedToRadio = false;

    for (const peer of remotePeers) {
      if (!peer.connected) continue;
      const mode: PeerVoiceRoutingMode = this.alwaysRoomVoice
        ? 'spatial'
        : peer.locationId === localLocationId
          ? 'spatial'
          : 'radio';
      if (mode === 'radio') {
        radioPeers += 1;
      } else {
        spatialPeers += 1;
      }

      const prevMode = this.peerModes.get(peer.playerId);
      if (prevMode !== mode) {
        this.peerModes.set(peer.playerId, mode);
        if (mode === 'radio') {
          switchedToRadio = true;
        }
      }

      this.voiceEngine?.setPeerRouting(peer.playerId, mode, peer.position);
    }

    this.lastRadioPeersCount = radioPeers;
    this.lastSpatialPeersCount = spatialPeers;

    const nextBanner: BureauVoiceBannerMode =
      radioPeers > 0
        ? 'dispatch_radio'
        : spatialPeers > 0
          ? 'spatial'
          : 'spatial';

    if (switchedToRadio) {
      this.playRadioSquelch('open');
    }

    this.voiceBannerMode = nextBanner;
    this.voiceEngine?.setBureauVoiceBanner(
      nextBanner,
      nextBanner === 'dispatch_radio'
        ? 'BUREAU DISPATCH · CH 13'
        : 'SPATIAL · HRTF'
    );

    return nextBanner;
  }

  public getSnapshot(): BureauAudioSnapshot {
    return {
      locationId: this.currentLocationId,
      silenceActive: this.silenceRemainingSec > 0,
      ambienceGain: this.currentAmbienceLevel,
      voiceBannerMode: this.voiceBannerMode,
      radioPeersCount: this.lastRadioPeersCount,
      spatialPeersCount: this.lastSpatialPeersCount,
      acousticProfile: this.getAcousticProfileForLocation(
        this.currentLocationId
      ),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.voiceEngine?.clearBureauVoiceRouting();
    try {
      this.rainSource?.stop();
      this.humOsc50?.stop();
      this.humOsc100?.stop();
      this.rainSource?.disconnect();
      this.humOsc50?.disconnect();
      this.humOsc100?.disconnect();
      this.tinRoofFilter?.disconnect();
      this.tinRoofGain?.disconnect();
      this.audioCtx?.close().catch(() => {});
    } catch {
      // Ignore
    }
    this.audioCtx = null;
    this.masterGain = null;
    this.ambienceGain = null;
    this.rainGain = null;
    this.rainFilter = null;
    this.tinRoofFilter = null;
    this.tinRoofGain = null;
    this.humGain = null;
    this.rainSource = null;
    this.humOsc50 = null;
    this.humOsc100 = null;
  }
}
