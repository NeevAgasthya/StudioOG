/**
 * Studio Arcade Procedural Web Audio Core (Spec B3, B6).
 *
 * - Resumes `AudioContext` on first user gesture.
 * - Signal chain:
 *     { engineBus, sfxBus, uiBus } -> masterBus -> DynamicsCompressorNode -> destination
 * - Persists bus levels (`master`, `engine`, `sfx`, `ui` in [0, 1]) in localStorage.
 * - Uses `setTargetAtTime` (~30 ms time constant) on every gain/frequency update to prevent zipper noise.
 * - Keeps all UI/SFX peaks well below -12 dBFS (<= 0.22 linear gain).
 */

export type AudioBusName = 'master' | 'engine' | 'sfx' | 'ui';

export interface AudioBusLevels {
  master: number;
  engine: number;
  sfx: number;
  ui: number;
}

const AUDIO_STORAGE_KEY = 'studio-arcade:audio:buses';
const RAMP_TIME_CONSTANT_SEC = 0.03;

const DEFAULT_BUS_LEVELS: AudioBusLevels = {
  master: 0.8,
  engine: 0.75,
  sfx: 0.8,
  ui: 0.7,
};

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0.8;
  return Math.max(0, Math.min(1, val));
}

export class StudioSoundFx {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private levels: AudioBusLevels = { ...DEFAULT_BUS_LEVELS };
  private gestureBound = false;

  constructor() {
    this.loadPersistedLevels();
    this.bindFirstGestureResume();
  }

  private loadPersistedLevels(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<AudioBusLevels>;
      this.levels = {
        master: clamp01(parsed.master ?? DEFAULT_BUS_LEVELS.master),
        engine: clamp01(parsed.engine ?? DEFAULT_BUS_LEVELS.engine),
        sfx: clamp01(parsed.sfx ?? DEFAULT_BUS_LEVELS.sfx),
        ui: clamp01(parsed.ui ?? DEFAULT_BUS_LEVELS.ui),
      };
    } catch {
      // Ignore storage errors
    }
  }

  private persistLevels(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(this.levels));
    } catch {
      // Ignore
    }
  }

  private bindFirstGestureResume(): void {
    if (typeof window === 'undefined' || this.gestureBound) return;
    this.gestureBound = true;

    const unlock = () => {
      this.ensureContext();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      try {
        const ctx = new AudioCtx();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-16, ctx.currentTime);
        compressor.knee.setValueAtTime(18, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.18, ctx.currentTime);

        const masterGain = ctx.createGain();
        const engineGain = ctx.createGain();
        const sfxGain = ctx.createGain();
        const uiGain = ctx.createGain();

        masterGain.gain.setValueAtTime(this.levels.master, ctx.currentTime);
        engineGain.gain.setValueAtTime(this.levels.engine, ctx.currentTime);
        sfxGain.gain.setValueAtTime(this.levels.sfx, ctx.currentTime);
        uiGain.gain.setValueAtTime(this.levels.ui, ctx.currentTime);

        engineGain.connect(masterGain);
        sfxGain.connect(masterGain);
        uiGain.connect(masterGain);
        masterGain.connect(compressor);
        compressor.connect(ctx.destination);

        this.ctx = ctx;
        this.compressor = compressor;
        this.masterGain = masterGain;
        this.engineGain = engineGain;
        this.sfxGain = sfxGain;
        this.uiGain = uiGain;
      } catch {
        return null;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  public getLevels(): AudioBusLevels {
    return { ...this.levels };
  }

  public setBusLevel(bus: AudioBusName, value: number): void {
    const clamped = clamp01(value);
    this.levels = {
      ...this.levels,
      [bus]: clamped,
    };
    this.persistLevels();

    const ctx = this.ctx;
    if (!ctx) return;

    const targetNode =
      bus === 'master'
        ? this.masterGain
        : bus === 'engine'
          ? this.engineGain
          : bus === 'sfx'
            ? this.sfxGain
            : this.uiGain;

    if (targetNode) {
      targetNode.gain.setTargetAtTime(
        clamped,
        ctx.currentTime,
        RAMP_TIME_CONSTANT_SEC
      );
    }
  }

  private playTone(
    bus: 'ui' | 'sfx',
    freqHz: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    peakGain = 0.12,
    endFreqHz?: number
  ): void {
    const ctx = this.ensureContext();
    const outBus = bus === 'ui' ? this.uiGain : this.sfxGain;
    if (!ctx || !outBus) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqHz, now);
    if (endFreqHz !== undefined) {
      osc.frequency.setTargetAtTime(endFreqHz, now, durationSec * 0.45);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.setTargetAtTime(Math.min(0.2, peakGain), now, 0.004);
    env.gain.setTargetAtTime(0.0001, now + durationSec * 0.4, durationSec * 0.25);

    osc.connect(env);
    env.connect(outBus);

    osc.start(now);
    osc.stop(now + durationSec + 0.05);
  }

  public playUiClick(): void {
    this.playTone('ui', 620, 0.035, 'triangle', 0.08, 480);
  }

  public playUiToggle(on: boolean): void {
    this.playTone('ui', on ? 540 : 680, 0.055, 'sine', 0.1, on ? 720 : 500);
  }

  public playCopySuccess(): void {
    this.playTone('ui', 587.33, 0.07, 'sine', 0.1, 880);
  }

  public playPlayerJoin(): void {
    this.playTone('sfx', 440, 0.09, 'sine', 0.12, 659.25);
  }

  public playPlayerLeave(): void {
    this.playTone('sfx', 523.25, 0.09, 'sine', 0.1, 392);
  }

  public playCountdownTick(finalGo: boolean = false): void {
    this.playTone('sfx', finalGo ? 880 : 440, finalGo ? 0.18 : 0.1, 'triangle', 0.14);
  }

  public playCheckpointChime(): void {
    this.playTone('sfx', 659.25, 0.08, 'sine', 0.12, 987.77);
  }

  public playBoostWhoosh(): void {
    this.playTone('sfx', 220, 0.16, 'sawtooth', 0.09, 660);
  }

  public playLapFinishChime(isNewBest: boolean): void {
    this.playTone(
      'sfx',
      isNewBest ? 587.33 : 523.25,
      0.22,
      'triangle',
      0.15,
      isNewBest ? 1174.66 : 783.99
    );
  }

  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineLoopGain: GainNode | null = null;

  public startEngineLoop(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.engineGain || this.engineOsc1) return;

    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const loopGain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(55, now);
    osc2.frequency.setValueAtTime(110, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, now);
    filter.Q.setValueAtTime(2.2, now);

    loopGain.gain.setValueAtTime(0.0001, now);
    loopGain.gain.setTargetAtTime(0.06, now, RAMP_TIME_CONSTANT_SEC);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(loopGain);
    loopGain.connect(this.engineGain);

    osc1.start(now);
    osc2.start(now);

    this.engineOsc1 = osc1;
    this.engineOsc2 = osc2;
    this.engineFilter = filter;
    this.engineLoopGain = loopGain;
  }

  public updateEngineLoop(
    rpm: number,
    throttle: number,
    drifting: boolean,
    boosting: boolean
  ): void {
    const ctx = this.ctx;
    if (
      !ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineFilter ||
      !this.engineLoopGain
    ) {
      return;
    }
    const now = ctx.currentTime;
    const baseHz = Math.max(42, Math.min(240, (rpm / 60) * 0.95));
    const harmonicHz = baseHz * (boosting ? 2.05 : 1.5);
    const cutoffHz =
      260 + baseHz * 4.5 + throttle * 420 + (drifting ? 250 : 0);
    const gainTarget =
      0.045 + Math.min(0.065, (rpm / 8000) * 0.045 + throttle * 0.02);

    this.engineOsc1.frequency.setTargetAtTime(baseHz, now, 0.025);
    this.engineOsc2.frequency.setTargetAtTime(harmonicHz, now, 0.025);
    this.engineFilter.frequency.setTargetAtTime(cutoffHz, now, 0.03);
    this.engineLoopGain.gain.setTargetAtTime(gainTarget, now, 0.03);
  }

  public stopEngineLoop(): void {
    const ctx = this.ctx;
    if (this.engineOsc1) {
      try {
        if (ctx && this.engineLoopGain) {
          this.engineLoopGain.gain.setTargetAtTime(
            0.0001,
            ctx.currentTime,
            0.02
          );
        }
        this.engineOsc1.stop();
        this.engineOsc2?.stop();
        this.engineOsc1.disconnect();
        this.engineOsc2?.disconnect();
        this.engineFilter?.disconnect();
        this.engineLoopGain?.disconnect();
      } catch {
        // Ignore
      }
      this.engineOsc1 = null;
      this.engineOsc2 = null;
      this.engineFilter = null;
      this.engineLoopGain = null;
    }
  }
}

export const soundFx = new StudioSoundFx();

