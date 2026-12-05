/**
 * Studio Arcade — Phase 8 Procedural F1 Soundscape & Web Audio Synthesizer (`src/services/soundFx.ts`).
 *
 * - Signal chain:
 *     { engineBus, sfxBus, uiBus } -> masterBus -> DynamicsCompressorNode -> destination
 * - Independent persisted volume sliders (`Master`, `Engine`, `SFX`, `UI`) in localStorage.
 * - iOS Safari Unlock: resumes `AudioContext` cleanly on the very first `pointerdown` / `keydown` event.
 * - F1 Engine Synth:
 *     Layered sawtooth + triangle harmonic oscillators + subtle WaveShaperNode soft-clipping +
 *     dynamic low-pass BiquadFilterNode tracking simulated 6-gear RPM (`4,000 -> 14,500 RPM` harmonic pitch curve),
 *     crisp upshift RPM drop + 35 ms band-passed exhaust pop, and off-throttle lift-off burble.
 * - Aero & Surface Acoustics:
 *     - Speed-squared filtered wind rush fading in above `150 km/h`.
 *     - Lateral-slip band-passed tire screech (`1.2–2.6 kHz`) on asphalt.
 *     - Tactile low-frequency ribbed kerb rumble (`45–70 Hz` pulse) when wheels ride apex kerbs.
 *     - Filtered gravel/grass crunch off-track + metallic scrape on barrier grazes.
 *     - F1 5-light start countdown tones (`440 Hz x 5 -> crisp 880 Hz lights-out`),
 *       sector split chimes (rising major interval for green delta, muted soft tone for red delta),
 *       and new Personal Best harmonic chord.
 * - Every continuous `AudioParam` update is smoothed with `setTargetAtTime(..., 0.03)` to eliminate zipper clicks.
 */

export type AudioBusName = 'master' | 'engine' | 'sfx' | 'ui';

export interface AudioBusLevels {
  master: number;
  engine: number;
  sfx: number;
  ui: number;
}

export const AUDIO_STORAGE_KEY = 'studio-arcade:audio:buses';
export const RAMP_TIME_CONSTANT_SEC = 0.03;

export const F1_SYNTH_MIN_RPM = 4000;
export const F1_SYNTH_MAX_RPM = 14500;
export const WIND_RUSH_ONSET_KMH = 150;
export const TIRE_SCREECH_MIN_HZ = 1200;
export const TIRE_SCREECH_MAX_HZ = 2600;
export const KERB_RUMBLE_MIN_HZ = 45;
export const KERB_RUMBLE_MAX_HZ = 70;
export const UPSHIFT_EXHAUST_POP_SEC = 0.035;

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

export interface F1EngineSynthParams {
  readonly rpmClamped: number;
  readonly rpmNorm: number;
  readonly primarySawHz: number;
  readonly secondaryTriHz: number;
  readonly tertiaryHarmonicHz: number;
  readonly filterCutoffHz: number;
  readonly loopGain: number;
}

/**
 * Pure deterministic helper mapping simulated 6-gear F1 RPM (`4,000 -> 14,500 RPM`),
 * throttle (`0..1`), and DRS boost to layered oscillator frequencies and low-pass filter cutoff.
 */
export function computeF1EngineSynthParams(
  rpm: number,
  throttle: number,
  boosting: boolean,
  upshiftDropActive = false
): F1EngineSynthParams {
  const effectiveRpm = upshiftDropActive ? rpm * 0.88 : rpm;
  const rpmClamped = Math.max(
    F1_SYNTH_MIN_RPM,
    Math.min(F1_SYNTH_MAX_RPM, Number.isFinite(effectiveRpm) ? effectiveRpm : F1_SYNTH_MIN_RPM)
  );
  const rpmNorm =
    (rpmClamped - F1_SYNTH_MIN_RPM) / (F1_SYNTH_MAX_RPM - F1_SYNTH_MIN_RPM);

  // Harmonic curve: fundamental firing frequency + 2nd & 3rd order F1 V6-hybrid overtones
  const curvedNorm = Math.pow(rpmNorm, 1.08);
  const primarySawHz = 82 + curvedNorm * 268; // 82 Hz @ 4k RPM -> 350 Hz @ 14.5k RPM
  const secondaryTriHz = primarySawHz * (boosting ? 2.02 : 1.5);
  const tertiaryHarmonicHz = primarySawHz * 3.0;

  const clampedThrottle = clamp01(throttle);
  const filterCutoffHz =
    420 +
    primarySawHz * 5.2 +
    clampedThrottle * 780 +
    (boosting ? 420 : 0) -
    (upshiftDropActive ? 320 : 0);

  const loopGain =
    0.038 + Math.min(0.078, rpmNorm * 0.05 + clampedThrottle * 0.026);

  return {
    rpmClamped,
    rpmNorm,
    primarySawHz,
    secondaryTriHz,
    tertiaryHarmonicHz,
    filterCutoffHz: Math.max(280, filterCutoffHz),
    loopGain,
  };
}

/**
 * Pure speed-squared aerodynamic wind-rush curve fading in strictly above `150 km/h`.
 */
export function computeWindRushParams(speedKmh: number): {
  readonly intensity: number;
  readonly gain: number;
  readonly centerFreqHz: number;
} {
  if (!Number.isFinite(speedKmh) || speedKmh <= WIND_RUSH_ONSET_KMH) {
    return { intensity: 0, gain: 0.0001, centerFreqHz: 420 };
  }
  const linear = Math.min(1, (speedKmh - WIND_RUSH_ONSET_KMH) / (315 - WIND_RUSH_ONSET_KMH));
  const intensity = linear * linear; // Speed-squared aero pressure scaling
  return {
    intensity,
    gain: 0.0001 + intensity * 0.062,
    centerFreqHz: 420 + intensity * 860,
  };
}

/**
 * Pure lateral-slip band-passed tire screech parameters (`1.2–2.6 kHz`) on asphalt.
 */
export function computeTireScreechParams(
  speedKmh: number,
  slipRatio: number,
  isAsphalt = true
): {
  readonly gain: number;
  readonly bandFreqHz: number;
} {
  const safeSpeed = Number.isFinite(speedKmh) ? Math.max(0, speedKmh) : 0;
  const safeSlip = Number.isFinite(slipRatio) ? Math.max(0, Math.min(1, slipRatio)) : 0;

  const bandFreqHz = Math.max(
    TIRE_SCREECH_MIN_HZ,
    Math.min(
      TIRE_SCREECH_MAX_HZ,
      TIRE_SCREECH_MIN_HZ + safeSlip * 950 + Math.min(450, safeSpeed * 1.45)
    )
  );

  if (!isAsphalt || safeSpeed <= 28 || safeSlip <= 0.2) {
    return { gain: 0.0001, bandFreqHz };
  }

  const gain = Math.min(0.058, (safeSlip - 0.2) * 0.095);
  return { gain, bandFreqHz };
}

/**
 * Pure tactile low-frequency ribbed kerb rumble parameters (`45–70 Hz` pulse).
 */
export function computeKerbRumbleParams(
  speedKmh: number,
  isOnKerb: boolean
): {
  readonly gain: number;
  readonly pulseFreqHz: number;
} {
  const safeSpeed = Number.isFinite(speedKmh) ? Math.max(0, speedKmh) : 0;
  const speedRatio = Math.max(0, Math.min(1, (safeSpeed - 20) / 260));
  const pulseFreqHz =
    KERB_RUMBLE_MIN_HZ +
    speedRatio * (KERB_RUMBLE_MAX_HZ - KERB_RUMBLE_MIN_HZ);

  if (!isOnKerb || safeSpeed <= 18) {
    return { gain: 0.0001, pulseFreqHz };
  }

  const gain = Math.min(0.082, 0.024 + speedRatio * 0.058);
  return { gain, pulseFreqHz };
}

/**
 * Builds a subtle soft-clipping warm harmonic saturation curve for the F1 WaveShaperNode.
 */
export function buildSubtleWaveshaperCurve(samples = 256): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const drive = 1.65;
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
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
  private iosUnlocked = false;
  private sharedNoiseBuffer: AudioBuffer | null = null;

  // Continuous driving loops
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineOsc3: OscillatorNode | null = null;
  private engineShaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineLoopGain: GainNode | null = null;

  private noiseSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private squealFilter: BiquadFilterNode | null = null;
  private squealGain: GainNode | null = null;
  private gravelFilter: BiquadFilterNode | null = null;
  private gravelGain: GainNode | null = null;

  private kerbOsc: OscillatorNode | null = null;
  private kerbGain: GainNode | null = null;
  private lastGear = 1;
  private lastThrottle = 0;
  private upshiftDropUntilMs = 0;
  private lastBurbleAtMs = 0;
  private lastScrapeAtMs = 0;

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
      window.localStorage.setItem(
        AUDIO_STORAGE_KEY,
        JSON.stringify(this.levels)
      );
    } catch {
      // Ignore storage errors
    }
  }

  private bindFirstGestureResume(): void {
    if (typeof window === 'undefined' || this.gestureBound) return;
    this.gestureBound = true;

    const unlock = () => {
      const ctx = this.ensureContext();
      if (ctx && !this.iosUnlocked) {
        this.iosUnlocked = true;
        try {
          // iOS Safari Web Audio unlock: play a 1-sample silent buffer on first user gesture
          const silentBuf = ctx.createBuffer(1, 1, 22050);
          const src = ctx.createBufferSource();
          src.buffer = silentBuf;
          src.connect(ctx.destination);
          src.start(0);
        } catch {
          // Ignore headless / unsupported environments
        }
      }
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
        compressor.threshold.setTargetAtTime(-16, ctx.currentTime, RAMP_TIME_CONSTANT_SEC);
        compressor.knee.setTargetAtTime(18, ctx.currentTime, RAMP_TIME_CONSTANT_SEC);
        compressor.ratio.setTargetAtTime(6, ctx.currentTime, RAMP_TIME_CONSTANT_SEC);
        compressor.attack.setTargetAtTime(0.003, ctx.currentTime, RAMP_TIME_CONSTANT_SEC);
        compressor.release.setTargetAtTime(0.18, ctx.currentTime, RAMP_TIME_CONSTANT_SEC);

        const masterGain = ctx.createGain();
        const engineGain = ctx.createGain();
        const sfxGain = ctx.createGain();
        const uiGain = ctx.createGain();

        masterGain.gain.setValueAtTime(this.levels.master, ctx.currentTime);
        engineGain.gain.setValueAtTime(this.levels.engine, ctx.currentTime);
        sfxGain.gain.setValueAtTime(this.levels.sfx, ctx.currentTime);
        uiGain.gain.setValueAtTime(this.levels.ui, ctx.currentTime);

        // Signal chain: { engine, sfx, ui } -> master -> DynamicsCompressorNode -> destination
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

  private getOrCreateNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.sharedNoiseBuffer && this.sharedNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this.sharedNoiseBuffer;
    }
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.sharedNoiseBuffer = noiseBuf;
    return noiseBuf;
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
    endFreqHz?: number,
    delaySec = 0
  ): void {
    const ctx = this.ensureContext();
    const outBus = bus === 'ui' ? this.uiGain : this.sfxGain;
    if (!ctx || !outBus) return;

    try {
      const startAt = ctx.currentTime + Math.max(0, delaySec);
      const osc = ctx.createOscillator();
      const env = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freqHz, startAt);
      if (endFreqHz !== undefined) {
        osc.frequency.setTargetAtTime(
          endFreqHz,
          startAt,
          Math.max(RAMP_TIME_CONSTANT_SEC, durationSec * 0.45)
        );
      }

      env.gain.setValueAtTime(0.0001, startAt);
      env.gain.setTargetAtTime(
        Math.min(0.22, peakGain),
        startAt,
        RAMP_TIME_CONSTANT_SEC
      );
      env.gain.setTargetAtTime(
        0.0001,
        startAt + durationSec * 0.45,
        RAMP_TIME_CONSTANT_SEC
      );

      osc.connect(env);
      env.connect(outBus);

      osc.start(startAt);
      osc.stop(startAt + durationSec + 0.09);
    } catch {
      // Ignore audio scheduling errors in restricted contexts
    }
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

  /**
   * F1 5-light start gantry countdown tones:
   * - Each red light: 440 Hz tone
   * - Lights-out (`finalGo = true`): crisp 880 Hz tone
   */
  public playCountdownTick(finalGo: boolean = false): void {
    this.playTone(
      'sfx',
      finalGo ? 880 : 440,
      finalGo ? 0.24 : 0.11,
      'triangle',
      finalGo ? 0.17 : 0.12
    );
  }

  public playCheckpointChime(): void {
    this.playTone('sfx', 659.25, 0.08, 'sine', 0.11, 987.77);
  }

  /**
   * FIA Sector split chime:
   * - Green delta (`deltaMs <= 0` or first reference sector `deltaMs === null`):
   *   rising major interval (C5 523.25 Hz -> E5 659.25 Hz)
   * - Red delta (`deltaMs > 0`):
   *   muted soft descending tone (G4 392.00 Hz -> F4 349.23 Hz)
   */
  public playSectorSplitChime(deltaMs: number | null): void {
    if (deltaMs === null || deltaMs <= 0) {
      this.playTone('sfx', 523.25, 0.075, 'triangle', 0.11);
      this.playTone('sfx', 659.25, 0.11, 'triangle', 0.13, undefined, 0.055);
    } else {
      this.playTone('sfx', 392.0, 0.11, 'sine', 0.075, 349.23);
    }
  }

  public playBoostWhoosh(): void {
    this.playTone('sfx', 240, 0.16, 'sawtooth', 0.08, 720);
  }

  /**
   * Upshift / downshift acoustic transient:
   * - Upshift triggers a brief RPM cut + 35 ms (`UPSHIFT_EXHAUST_POP_SEC`) band-passed exhaust pop.
   * - Downshift triggers a crisp throttle blip.
   */
  public playGearShiftBlip(upshift: boolean): void {
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (upshift) {
      this.upshiftDropUntilMs = nowPerf + 65;
      this.playExhaustPop(UPSHIFT_EXHAUST_POP_SEC, 0.11);
      this.playTone('sfx', 195, UPSHIFT_EXHAUST_POP_SEC, 'triangle', 0.075, 118);
    } else {
      this.playTone('sfx', 295, 0.048, 'sawtooth', 0.068, 220);
    }
  }

  /**
   * Synthesizes a 35 ms band-passed exhaust pop (or subtle off-throttle lift-off burble).
   */
  private playExhaustPop(
    durationSec = UPSHIFT_EXHAUST_POP_SEC,
    peakGain = 0.09,
    centerHz = 340
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    try {
      const now = ctx.currentTime;
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.getOrCreateNoiseBuffer(ctx);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(centerHz, now);
      bp.Q.setValueAtTime(3.2, now);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.setTargetAtTime(peakGain, now, RAMP_TIME_CONSTANT_SEC);
      env.gain.setTargetAtTime(
        0.0001,
        now + durationSec,
        RAMP_TIME_CONSTANT_SEC
      );

      noiseSrc.connect(bp);
      bp.connect(env);
      env.connect(this.sfxGain);

      const offsetSec = Math.random() * 1.2;
      noiseSrc.start(now, offsetSec, durationSec + 0.06);
    } catch {
      // Ignore scheduling errors
    }
  }

  /**
   * Barrier impact & metallic wall-graze scrape synthesis.
   */
  public playBarrierImpact(intensity: number): void {
    const strength = Math.max(0.15, Math.min(1, intensity));
    // Low chassis thud
    this.playTone(
      'sfx',
      115 + strength * 42,
      0.11,
      'sawtooth',
      0.14 * strength,
      44
    );
    // Metallic barrier scrape resonator (1.8–2.9 kHz)
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowPerf - this.lastScrapeAtMs >= 75) {
      this.lastScrapeAtMs = nowPerf;
      this.playExhaustPop(0.065, 0.075 * strength, 2250);
      this.playTone(
        'sfx',
        1850 + strength * 780,
        0.075,
        'triangle',
        0.055 * strength,
        1320
      );
    }
  }

  /**
   * Lap completion chime:
   * - `isNewBest = true`: uplifting Personal Best major chord (C5 + E5 + G5 + C6).
   * - `isNewBest = false`: clean two-tone completion chime.
   */
  public playLapFinishChime(isNewBest: boolean): void {
    if (isNewBest) {
      // Rich PB Major Triad + Octave chord
      this.playTone('sfx', 523.25, 0.28, 'triangle', 0.11); // C5
      this.playTone('sfx', 659.25, 0.28, 'triangle', 0.11, undefined, 0.03); // E5
      this.playTone('sfx', 783.99, 0.3, 'triangle', 0.11, undefined, 0.06); // G5
      this.playTone('sfx', 1046.5, 0.34, 'sine', 0.12, undefined, 0.09); // C6
    } else {
      this.playTone('sfx', 523.25, 0.18, 'triangle', 0.12, 783.99);
    }
  }

  public startEngineLoop(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.engineGain || !this.sfxGain || this.engineOsc1) return;

    try {
      const now = ctx.currentTime;

      // Layered F1 harmonic oscillators (sawtooth primary + triangle 2nd harmonic + sawtooth/sine 3rd harmonic)
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const osc3 = ctx.createOscillator();
      const shaper = ctx.createWaveShaper();
      const filter = ctx.createBiquadFilter();
      const loopGain = ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc3.type = 'triangle';
      osc1.frequency.setValueAtTime(82, now);
      osc2.frequency.setValueAtTime(123, now);
      osc3.frequency.setValueAtTime(246, now);

      shaper.curve = buildSubtleWaveshaperCurve(256);
      shaper.oversample = '2x';

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(460, now);
      filter.Q.setValueAtTime(2.7, now);

      loopGain.gain.setValueAtTime(0.0001, now);
      loopGain.gain.setTargetAtTime(0.042, now, RAMP_TIME_CONSTANT_SEC);

      osc1.connect(shaper);
      osc2.connect(shaper);
      osc3.connect(shaper);
      shaper.connect(filter);
      filter.connect(loopGain);
      loopGain.connect(this.engineGain);

      osc1.start(now);
      osc2.start(now);
      osc3.start(now);

      // Shared 2-second white-noise buffer for wind rush, tire screech, and gravel/grass crunch
      const noiseBuf = this.getOrCreateNoiseBuffer(ctx);
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuf;
      noiseSource.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.setValueAtTime(520, now);
      windFilter.Q.setValueAtTime(0.95, now);
      const windGain = ctx.createGain();
      windGain.gain.setValueAtTime(0.0001, now);
      noiseSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.sfxGain);

      const squealFilter = ctx.createBiquadFilter();
      squealFilter.type = 'bandpass';
      squealFilter.frequency.setValueAtTime(1600, now);
      squealFilter.Q.setValueAtTime(6.0, now);
      const squealGain = ctx.createGain();
      squealGain.gain.setValueAtTime(0.0001, now);
      noiseSource.connect(squealFilter);
      squealFilter.connect(squealGain);
      squealGain.connect(this.sfxGain);

      const gravelFilter = ctx.createBiquadFilter();
      gravelFilter.type = 'bandpass';
      gravelFilter.frequency.setValueAtTime(1450, now);
      gravelFilter.Q.setValueAtTime(1.4, now);
      const gravelGain = ctx.createGain();
      gravelGain.gain.setValueAtTime(0.0001, now);
      noiseSource.connect(gravelFilter);
      gravelFilter.connect(gravelGain);
      gravelGain.connect(this.sfxGain);

      noiseSource.start(now);

      // Tactile low-frequency ribbed kerb rumble oscillator (45–70 Hz)
      const kerbOsc = ctx.createOscillator();
      kerbOsc.type = 'triangle';
      kerbOsc.frequency.setValueAtTime(KERB_RUMBLE_MIN_HZ, now);
      const kerbGain = ctx.createGain();
      kerbGain.gain.setValueAtTime(0.0001, now);
      kerbOsc.connect(kerbGain);
      kerbGain.connect(this.sfxGain);
      kerbOsc.start(now);

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineOsc3 = osc3;
      this.engineShaper = shaper;
      this.engineFilter = filter;
      this.engineLoopGain = loopGain;
      this.noiseSource = noiseSource;
      this.windFilter = windFilter;
      this.windGain = windGain;
      this.squealFilter = squealFilter;
      this.squealGain = squealGain;
      this.gravelFilter = gravelFilter;
      this.gravelGain = gravelGain;
      this.kerbOsc = kerbOsc;
      this.kerbGain = kerbGain;
      this.lastGear = 1;
      this.lastThrottle = 0;
    } catch {
      // Ignore errors in non-audio headless environments
    }
  }

  public updateEngineLoop(
    rpm: number,
    throttle: number,
    drifting: boolean,
    boosting: boolean,
    extras?: {
      readonly speedKmh?: number;
      readonly gear?: number;
      readonly slipRatio?: number;
      readonly isOnKerb?: boolean;
      readonly isOnGravel?: boolean;
      readonly isOnGrass?: boolean;
      readonly isAsphalt?: boolean;
    }
  ): void {
    const ctx = this.ctx;
    if (
      !ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineOsc3 ||
      !this.engineFilter ||
      !this.engineLoopGain
    ) {
      return;
    }

    const now = ctx.currentTime;
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const speedKmh = extras?.speedKmh ?? 0;
    const gear = extras?.gear ?? this.lastGear;

    // 1. Gear shift detection -> upshift RPM drop + 35 ms band-passed exhaust pop
    if (gear !== this.lastGear && speedKmh > 22) {
      this.playGearShiftBlip(gear > this.lastGear);
      this.lastGear = gear;
    }

    // 2. Off-throttle lift-off exhaust burble when lifting from high RPM
    if (
      rpm > 7200 &&
      throttle < 0.12 &&
      this.lastThrottle >= 0.35 &&
      nowPerf - this.lastBurbleAtMs > 180
    ) {
      this.lastBurbleAtMs = nowPerf;
      this.playExhaustPop(0.032, 0.055, 260);
    }
    this.lastThrottle = throttle;

    // 3. F1 Harmonic Engine Synth (4,000 -> 14,500 RPM curve, smoothed with setTargetAtTime(..., 0.03))
    const upshiftDropActive = nowPerf < this.upshiftDropUntilMs;
    const synth = computeF1EngineSynthParams(
      rpm,
      throttle,
      boosting,
      upshiftDropActive
    );

    this.engineOsc1.frequency.setTargetAtTime(
      synth.primarySawHz,
      now,
      RAMP_TIME_CONSTANT_SEC
    );
    this.engineOsc2.frequency.setTargetAtTime(
      synth.secondaryTriHz,
      now,
      RAMP_TIME_CONSTANT_SEC
    );
    this.engineOsc3.frequency.setTargetAtTime(
      synth.tertiaryHarmonicHz,
      now,
      RAMP_TIME_CONSTANT_SEC
    );
    this.engineFilter.frequency.setTargetAtTime(
      synth.filterCutoffHz,
      now,
      RAMP_TIME_CONSTANT_SEC
    );
    this.engineLoopGain.gain.setTargetAtTime(
      synth.loopGain,
      now,
      RAMP_TIME_CONSTANT_SEC
    );

    // 4. Speed-squared filtered aerodynamic wind rush above 150 km/h
    if (this.windGain && this.windFilter) {
      const wind = computeWindRushParams(speedKmh);
      this.windGain.gain.setTargetAtTime(
        wind.gain,
        now,
        RAMP_TIME_CONSTANT_SEC
      );
      this.windFilter.frequency.setTargetAtTime(
        wind.centerFreqHz,
        now,
        RAMP_TIME_CONSTANT_SEC
      );
    }

    // 5. Lateral-slip band-passed tire screech (1.2–2.6 kHz) on asphalt
    if (this.squealGain && this.squealFilter) {
      const slip = extras?.slipRatio ?? (drifting ? 0.55 : 0);
      const isAsphalt =
        extras?.isAsphalt ?? (!extras?.isOnGravel && !extras?.isOnGrass);
      const screech = computeTireScreechParams(speedKmh, slip, isAsphalt);
      this.squealGain.gain.setTargetAtTime(
        screech.gain,
        now,
        RAMP_TIME_CONSTANT_SEC
      );
      this.squealFilter.frequency.setTargetAtTime(
        screech.bandFreqHz,
        now,
        RAMP_TIME_CONSTANT_SEC
      );
    }

    // 6. Filtered gravel / grass crunch off-track
    if (this.gravelGain && this.gravelFilter) {
      const isOffTrack = Boolean(extras?.isOnGravel || extras?.isOnGrass);
      const crunchAmp =
        isOffTrack && speedKmh > 10
          ? Math.min(
              0.085,
              (speedKmh / 135) * (extras?.isOnGravel ? 0.085 : 0.052)
            )
          : 0.0001;
      const crunchFreqHz = extras?.isOnGravel ? 1650 : 980;
      this.gravelGain.gain.setTargetAtTime(
        crunchAmp,
        now,
        RAMP_TIME_CONSTANT_SEC
      );
      this.gravelFilter.frequency.setTargetAtTime(
        crunchFreqHz,
        now,
        RAMP_TIME_CONSTANT_SEC
      );
    }

    // 7. Tactile low-frequency ribbed kerb rumble (45–70 Hz pulse)
    if (this.kerbGain && this.kerbOsc) {
      const kerb = computeKerbRumbleParams(
        speedKmh,
        Boolean(extras?.isOnKerb)
      );
      this.kerbGain.gain.setTargetAtTime(
        kerb.gain,
        now,
        RAMP_TIME_CONSTANT_SEC
      );
      this.kerbOsc.frequency.setTargetAtTime(
        kerb.pulseFreqHz,
        now,
        RAMP_TIME_CONSTANT_SEC
      );
    }
  }

  public stopEngineLoop(): void {
    const ctx = this.ctx;
    if (this.engineOsc1) {
      try {
        if (ctx && this.engineLoopGain) {
          this.engineLoopGain.gain.setTargetAtTime(
            0.0001,
            ctx.currentTime,
            RAMP_TIME_CONSTANT_SEC
          );
        }
        this.engineOsc1.stop();
        this.engineOsc2?.stop();
        this.engineOsc3?.stop();
        this.noiseSource?.stop();
        this.kerbOsc?.stop();

        this.engineOsc1.disconnect();
        this.engineOsc2?.disconnect();
        this.engineOsc3?.disconnect();
        this.engineShaper?.disconnect();
        this.engineFilter?.disconnect();
        this.engineLoopGain?.disconnect();
        this.noiseSource?.disconnect();
        this.windFilter?.disconnect();
        this.windGain?.disconnect();
        this.squealFilter?.disconnect();
        this.squealGain?.disconnect();
        this.gravelFilter?.disconnect();
        this.gravelGain?.disconnect();
        this.kerbOsc?.disconnect();
        this.kerbGain?.disconnect();
      } catch {
        // Ignore
      }
      this.engineOsc1 = null;
      this.engineOsc2 = null;
      this.engineOsc3 = null;
      this.engineShaper = null;
      this.engineFilter = null;
      this.engineLoopGain = null;
      this.noiseSource = null;
      this.windFilter = null;
      this.windGain = null;
      this.squealFilter = null;
      this.squealGain = null;
      this.gravelFilter = null;
      this.gravelGain = null;
      this.kerbOsc = null;
      this.kerbGain = null;
    }
  }
}

export const soundFx = new StudioSoundFx();
