import * as THREE from 'three';
import type { DetectiveRoleBadge } from '../../../shared/protocol.ts';

export type DarkroomNegativeId =
  | 'track4_shadow_negative'
  | 'roll_09_bribe_negative';

export interface DarkroomNegativeFilm {
  readonly id: DarkroomNegativeId;
  readonly label: string;
  readonly subtitle: string;
  readonly recovered: boolean;
  readonly developed01: number;
  readonly shadowAngleVerified: boolean;
  readonly bribeRevealed: boolean;
}

export interface DarkroomEnlargerSettings {
  exposure: number; // -1.0 -> +1.0
  contrast: number; // 0.5 -> 2.4
  uvLampOn: boolean;
  negativeInvert: boolean;
  protractorAngleDeg: number; // 0 -> 180 (Target: 67° ± 4° = 11:42 AM shadow)
}

export interface DarkroomStateSnapshot {
  readonly activeNegativeId: DarkroomNegativeId;
  readonly negatives: readonly DarkroomNegativeFilm[];
  readonly settings: Readonly<DarkroomEnlargerSettings>;
  readonly trayRippleIntensity: number;
  readonly isDipping: boolean;
  readonly activeFindingSummary: string | null;
}

export const TARGET_TRACK4_SHADOW_ANGLE_DEG = 67;
export const SHADOW_ANGLE_TOLERANCE_DEG = 4;

/**
 * Role-gating helper: Darkroom is gated to `darkroom_tech` in 4+ player lobbies,
 * and open to every detective in 1-3 player lobbies.
 */
export function canAccessDarkroom(
  roleBadge: DetectiveRoleBadge | undefined,
  lobbyPlayerCount: number
): boolean {
  if (lobbyPlayerCount <= 3) return true;
  return roleBadge === 'darkroom_tech';
}

/**
 * Real-time WebGL fragment shader for the 3D Darkroom Enlarger Easel & Preview.
 * Applies authentic Exposure, Contrast, UV Lamp fluorescence, Chemical Development fade,
 * and Silver-Gelatin Negative Inversion (revealing Roll #09's hidden daylight bribe).
 */
export function createDarkroomEnlargerShaderMaterial(
  sourceTexture: THREE.Texture
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSourceMap: { value: sourceTexture },
      uExposure: { value: 0.0 },
      uContrast: { value: 1.15 },
      uUvLamp: { value: 0.0 },
      uNegativeInvert: { value: 0.0 },
      uDevelopProgress: { value: 1.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSourceMap;
      uniform float uExposure;
      uniform float uContrast;
      uniform float uUvLamp;
      uniform float uNegativeInvert;
      uniform float uDevelopProgress;
      uniform float uTime;

      varying vec2 vUv;

      void main() {
        vec3 base = texture2D(uSourceMap, vUv).rgb;

        // Silver-gelatin negative invert turns blown-out Roll #09 white print into crisp daylight scene
        vec3 inverted = vec3(1.0) - base;
        vec3 col = mix(base, inverted, uNegativeInvert);

        // Exposure (stops) and contrast curve
        col = col * pow(2.0, uExposure);
        col = (col - 0.5) * uContrast + 0.5;
        col = clamp(col, 0.0, 1.0);

        // UV lamp illuminates hidden chemical watermark & timestamp stamp
        float stampMask = step(0.14, vUv.x) * step(vUv.x, 0.86) * step(0.08, vUv.y) * step(vUv.y, 0.22);
        vec3 uvGlow = vec3(0.46, 0.62, 0.92) * (0.28 + 0.45 * stampMask);
        col = mix(col, col * vec3(0.75, 0.8, 1.05) + uvGlow * 0.42, uUvLamp);

        // Chemical development emergence from wet crimson safelight paper
        vec3 wetPaper = vec3(0.42, 0.08, 0.08);
        float wave = sin(vUv.x * 16.0 + uTime * 3.0) * 0.02 * (1.0 - uDevelopProgress);
        col = mix(wetPaper + wave, col, smoothstep(0.05, 0.95, uDevelopProgress));

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
  });
}

/**
 * 3D Darkroom Bath & Enlarger Instrument (`DarkroomInstrument.ts`).
 * - Handles dipping recovered 35mm negatives into the crimson developer tray with
 *   real-time chemical development progress + liquid tray ripple impulse.
 * - Real-time optical enlarger shader & canvas controls: Exposure, Contrast, UV Lamp,
 *   Shadow Angle Protractor (proves 11:42 AM daylight shadow on Track 4), and Negative Invert
 *   (reveals Subba Rao & Inspector Pratap bribe photo on Roll #09).
 */
export class BureauDarkroomInstrument {
  private activeNegativeId: DarkroomNegativeId = 'track4_shadow_negative';
  private negatives: Record<DarkroomNegativeId, DarkroomNegativeFilm> = {
    track4_shadow_negative: {
      id: 'track4_shadow_negative',
      label: 'Negative Strip #04 — Yard 4 Track',
      subtitle: 'Official Police Photo · Claimed 11:42 PM',
      recovered: true,
      developed01: 0,
      shadowAngleVerified: false,
      bribeRevealed: false,
    },
    roll_09_bribe_negative: {
      id: 'roll_09_bribe_negative',
      label: 'Roll #09 — Overexposed "Blank White" Print',
      subtitle: 'Hidden Under Cardboard Box · 11:42 AM',
      recovered: false,
      developed01: 0,
      shadowAngleVerified: false,
      bribeRevealed: false,
    },
  };

  private settings: DarkroomEnlargerSettings = {
    exposure: 0.0,
    contrast: 1.15,
    uvLampOn: false,
    negativeInvert: false,
    protractorAngleDeg: 24,
  };

  private isDipping = false;
  private trayRippleIntensity = 0;
  private readonly enlargerShaderMat: THREE.ShaderMaterial;
  private readonly fallbackTex: THREE.DataTexture;

  private readonly onTrayRipple?: (intensity: number) => void;
  private readonly onDiscovery?: (finding: {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly backNote: string;
  }) => void;

  constructor(options?: {
    readonly onTrayRipple?: (intensity: number) => void;
    readonly onDiscovery?: (finding: {
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly backNote: string;
    }) => void;
  }) {
    this.onTrayRipple = options?.onTrayRipple;
    this.onDiscovery = options?.onDiscovery;

    const data = new Uint8Array(16 * 16 * 4);
    data.fill(220);
    this.fallbackTex = new THREE.DataTexture(data, 16, 16, THREE.RGBAFormat);
    this.fallbackTex.needsUpdate = true;
    this.enlargerShaderMat = createDarkroomEnlargerShaderMaterial(
      this.fallbackTex
    );
  }

  public getEnlargerShaderMaterial(): THREE.ShaderMaterial {
    return this.enlargerShaderMat;
  }

  public unlockRoll09(): void {
    this.negatives.roll_09_bribe_negative = {
      ...this.negatives.roll_09_bribe_negative,
      recovered: true,
    };
  }

  public selectNegative(id: DarkroomNegativeId): boolean {
    if (!this.negatives[id].recovered) return false;
    this.activeNegativeId = id;
    this.isDipping = false;
    this.syncShaderUniforms(0);
    return true;
  }

  /**
   * Dips the currently selected 35mm negative into the crimson developer bath,
   * triggering a liquid ripple impulse and beginning real-time silver-gelatin development.
   */
  public dipInDeveloperTray(): boolean {
    const active = this.negatives[this.activeNegativeId];
    if (!active.recovered) return false;
    this.isDipping = true;
    this.trayRippleIntensity = 1.0;
    this.onTrayRipple?.(1.0);
    // Start immediately with visible chemical lift so interaction feels instant
    if (active.developed01 < 0.18) {
      this.negatives[this.activeNegativeId] = {
        ...active,
        developed01: 0.18,
      };
    }
    this.syncShaderUniforms(0);
    return true;
  }

  public updateSettings(patch: Partial<DarkroomEnlargerSettings>): void {
    if (typeof patch.exposure === 'number') {
      this.settings.exposure = Math.max(-1.0, Math.min(1.0, patch.exposure));
    }
    if (typeof patch.contrast === 'number') {
      this.settings.contrast = Math.max(0.5, Math.min(2.4, patch.contrast));
    }
    if (typeof patch.uvLampOn === 'boolean') {
      this.settings.uvLampOn = patch.uvLampOn;
    }
    if (typeof patch.negativeInvert === 'boolean') {
      this.settings.negativeInvert = patch.negativeInvert;
    }
    if (typeof patch.protractorAngleDeg === 'number') {
      this.settings.protractorAngleDeg = Math.max(
        0,
        Math.min(180, patch.protractorAngleDeg)
      );
    }

    this.evaluateOpticalDiscoveries();
    this.syncShaderUniforms(0);
  }

  public update(dtSec: number): void {
    const step = Math.max(0, Math.min(0.1, dtSec));

    if (this.trayRippleIntensity > 0) {
      this.trayRippleIntensity = Math.max(
        0,
        this.trayRippleIntensity - step * 0.72
      );
    }

    if (this.isDipping) {
      const active = this.negatives[this.activeNegativeId];
      if (active.developed01 < 1.0) {
        const nextDev = Math.min(1.0, active.developed01 + step * 0.42);
        this.negatives[this.activeNegativeId] = {
          ...active,
          developed01: nextDev,
        };
        if (nextDev >= 1.0) {
          this.isDipping = false;
          this.evaluateOpticalDiscoveries();
        }
      } else {
        this.isDipping = false;
      }
    }

    this.syncShaderUniforms(step);
  }

  private evaluateOpticalDiscoveries(): void {
    const active = this.negatives[this.activeNegativeId];
    if (active.developed01 < 0.85) return;

    // 1. Track 4 Negative: Shadow Angle Protractor proves sharp west-angled 11:42 AM afternoon shadow!
    if (
      this.activeNegativeId === 'track4_shadow_negative' &&
      !active.shadowAngleVerified
    ) {
      const angleErr = Math.abs(
        this.settings.protractorAngleDeg - TARGET_TRACK4_SHADOW_ANGLE_DEG
      );
      if (angleErr <= SHADOW_ANGLE_TOLERANCE_DEG && this.settings.contrast >= 1.1) {
        this.negatives.track4_shadow_negative = {
          ...active,
          shadowAngleVerified: true,
        };
        this.onDiscovery?.({
          id: 'pin_darkroom_shadow_1142am',
          title: 'Track 4 Shadow · 11:42 AM',
          subtitle: '67° West Solar Azimuth Proven',
          backNote:
            'Shadow Angle Protractor measured a crisp 67° west-angled solar shadow beneath the derailed coach on Track 4 — proving the crash occurred in broad daylight at 11:42 AM, not midnight.',
        });
      }
    }

    // 2. Roll #09 Negative: Negative Invert turns the "blank white" print into Subba Rao & Inspector Pratap daylight bribe!
    if (
      this.activeNegativeId === 'roll_09_bribe_negative' &&
      !active.bribeRevealed
    ) {
      if (this.settings.negativeInvert && this.settings.exposure <= 0.35) {
        this.negatives.roll_09_bribe_negative = {
          ...active,
          bribeRevealed: true,
        };
        this.onDiscovery?.({
          id: 'pin_darkroom_roll09_bribe',
          title: 'Roll #09 · Daylight Bribe',
          subtitle: 'Subba Rao & Inspector Pratap',
          backNote:
            'Inverting the "blank white" overexposed Roll #09 print reveals Inspector Pratap handing a cash parcel to Subba Rao beside Yard 4 Track 4 at 11:42 AM.',
        });
      }
    }
  }

  private syncShaderUniforms(dtSec: number): void {
    const active = this.negatives[this.activeNegativeId];
    this.enlargerShaderMat.uniforms.uExposure.value = this.settings.exposure;
    this.enlargerShaderMat.uniforms.uContrast.value = this.settings.contrast;
    this.enlargerShaderMat.uniforms.uUvLamp.value = this.settings.uvLampOn
      ? 1.0
      : 0.0;
    this.enlargerShaderMat.uniforms.uNegativeInvert.value = this.settings
      .negativeInvert
      ? 1.0
      : 0.0;
    this.enlargerShaderMat.uniforms.uDevelopProgress.value = active.developed01;
    this.enlargerShaderMat.uniforms.uTime.value += dtSec;
  }

  /**
   * Renders the real-time optical enlarger print onto a 2D `<canvas>` inside the
   * Darkroom Workbench so players can visually see the liquid chemical development,
   * UV fluorescence, Shadow Angle Protractor line, and Roll #09 negative inversion.
   */
  public renderEnlargerPreviewToCanvas(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const active = this.negatives[this.activeNegativeId];
    const dev = active.developed01;
    const { exposure, contrast, uvLampOn, negativeInvert, protractorAngleDeg } =
      this.settings;

    // Crimson darkroom safelight base when undeveloped
    ctx.fillStyle = '#2A0A0C';
    ctx.fillRect(0, 0, w, h);

    if (dev <= 0.02) {
      ctx.fillStyle = 'rgba(239, 236, 230, 0.55)';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('UNDEVELOPED SILVER-GELATIN SHEET', w * 0.5, h * 0.48);
      ctx.font = '12px monospace';
      ctx.fillText('DIP IN DEVELOPER TRAY TO EMERGE IMAGE', w * 0.5, h * 0.56);
      return;
    }

    ctx.save();
    ctx.globalAlpha = Math.min(1, dev);

    if (this.activeNegativeId === 'roll_09_bribe_negative') {
      if (!negativeInvert) {
        // Appears blown-out "blank white" until Negative Invert is toggled!
        const wash = Math.min(255, Math.floor(236 + exposure * 18));
        ctx.fillStyle = `rgb(${wash}, ${wash - 3}, ${wash - 10})`;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(180, 172, 160, 0.28)';
        ctx.font = '12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('OVEREXPOSED BLANK PRINT — TRY NEGATIVE INVERT', w * 0.5, h * 0.5);
      } else {
        // Inverted crisp daylight bribe photograph of Subba Rao & Inspector Pratap!
        const lum = Math.max(0.4, Math.min(1.4, 1 + exposure * 0.5));
        ctx.fillStyle = `rgb(${Math.floor(204 * lum)}, ${Math.floor(194 * lum)}, ${Math.floor(172 * lum)})`;
        ctx.fillRect(0, 0, w, h);

        // Secunderabad Yard 4 steel girder & bright 11:42 AM sky
        ctx.fillStyle = '#4B4842';
        ctx.fillRect(0, h * 0.68, w, h * 0.32);

        // Inspector Pratap silhouette (khaki uniform cap + badge)
        ctx.fillStyle = '#1E1D1B';
        ctx.beginPath();
        ctx.ellipse(w * 0.34, h * 0.52, 34, 68, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(w * 0.27, h * 0.22, 62, 18); // Peak cap

        // Subba Rao silhouette (receiving thick cash parcel)
        ctx.beginPath();
        ctx.ellipse(w * 0.66, h * 0.54, 30, 64, 0, 0, Math.PI * 2);
        ctx.fill();

        // Cash envelope exchanged between hands
        ctx.fillStyle = '#D4A359';
        ctx.fillRect(w * 0.44, h * 0.48, w * 0.12, 20);

        // Hard daylight shadow cast west
        ctx.fillStyle = 'rgba(9, 9, 11, 0.46)';
        ctx.beginPath();
        ctx.moveTo(w * 0.28, h * 0.72);
        ctx.lineTo(w * 0.1, h * 0.88);
        ctx.lineTo(w * 0.74, h * 0.88);
        ctx.lineTo(w * 0.72, h * 0.72);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#EFECE6';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'left';
        ctx.fillText('ROLL #09 INVERTED · INSPECTOR PRATAP -> SUBBA RAO', 16, 26);
      }
    } else {
      // Track 4 Shadow Negative
      const tone = Math.max(0.5, Math.min(1.4, (0.88 + exposure * 0.4) * (contrast * 0.75)));
      ctx.fillStyle = negativeInvert
        ? '#1A1C1E'
        : `rgb(${Math.floor(178 * tone)}, ${Math.floor(170 * tone)}, ${Math.floor(156 * tone)})`;
      ctx.fillRect(0, 0, w, h);

      // Railway sleeper ties & Track 4 steel rails
      ctx.strokeStyle = negativeInvert ? '#D8C7A8' : '#2C2A27';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h * 0.86);
      ctx.lineTo(w * 0.88, h * 0.42);
      ctx.moveTo(w * 0.24, h * 0.94);
      ctx.lineTo(w * 0.96, h * 0.52);
      ctx.stroke();

      // Derailed wagon wheel housing + sharp 67° west-angled afternoon shadow!
      const originX = w * 0.56;
      const originY = h * 0.56;
      ctx.fillStyle = negativeInvert ? '#EFECE6' : '#18181B';
      ctx.fillRect(originX - 58, originY - 46, 116, 52);

      // True 67° shadow ray from wagon edge toward bottom-left
      const radTrue = (TARGET_TRACK4_SHADOW_ANGLE_DEG * Math.PI) / 180;
      const shLen = 155;
      ctx.fillStyle = negativeInvert
        ? 'rgba(216, 199, 168, 0.35)'
        : 'rgba(9, 9, 11, 0.62)';
      ctx.beginPath();
      ctx.moveTo(originX - 50, originY + 6);
      ctx.lineTo(originX + 46, originY + 6);
      ctx.lineTo(
        originX + 46 - Math.cos(radTrue) * shLen,
        originY + 6 + Math.sin(radTrue) * shLen * 0.55
      );
      ctx.lineTo(
        originX - 50 - Math.cos(radTrue) * shLen,
        originY + 6 + Math.sin(radTrue) * shLen * 0.55
      );
      ctx.closePath();
      ctx.fill();

      // Interactive brass Shadow Angle Protractor overlay
      const radUser = (protractorAngleDeg * Math.PI) / 180;
      const aligned =
        Math.abs(protractorAngleDeg - TARGET_TRACK4_SHADOW_ANGLE_DEG) <=
        SHADOW_ANGLE_TOLERANCE_DEG;
      ctx.strokeStyle = aligned ? '#D4A359' : '#9FB3A8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(originX - 50, originY + 6, 78, 0, Math.PI, false);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(originX - 50, originY + 6);
      ctx.lineTo(
        originX - 50 - Math.cos(radUser) * 140,
        originY + 6 + Math.sin(radUser) * 140 * 0.55
      );
      ctx.stroke();

      ctx.fillStyle = aligned ? '#D4A359' : '#EFECE6';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        aligned
          ? `PROTRACTOR ${protractorAngleDeg}° LOCKED · PROVES 11:42 AM SOLAR AZIMUTH`
          : `PROTRACTOR ${protractorAngleDeg}° · ALIGN TO SHARP SHADOW EDGE`,
        16,
        26
      );
    }

    // UV Lamp fluorescence reveals invisible lab date stamp
    if (uvLampOn) {
      ctx.fillStyle = 'rgba(72, 108, 198, 0.24)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#B8D4FF';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        this.activeNegativeId === 'roll_09_bribe_negative'
          ? 'UV STAMP: SECUNDERABAD YARD 4 · 11:42 AM · ROLL #09'
          : 'UV STAMP: KODAK TRI-X 400 · DAYLIGHT METER +2 EV',
        w - 16,
        h - 16
      );
    }

    // Liquid ripple shimmer while developing
    if (this.trayRippleIntensity > 0.02) {
      ctx.strokeStyle = `rgba(212, 163, 89, ${(this.trayRippleIntensity * 0.55).toFixed(2)})`;
      ctx.lineWidth = 2;
      const r = (1.1 - this.trayRippleIntensity) * w * 0.42;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.5, Math.max(8, r), 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  public getSnapshot(): DarkroomStateSnapshot {
    const active = this.negatives[this.activeNegativeId];
    let activeFindingSummary: string | null = null;
    if (active.shadowAngleVerified) {
      activeFindingSummary =
        'VERIFIED: 67° west shadow proves Track 4 crash happened at 11:42 AM in broad daylight.';
    } else if (active.bribeRevealed) {
      activeFindingSummary =
        'VERIFIED: Roll #09 negative invert exposes Inspector Pratap paying Subba Rao at 11:42 AM.';
    }

    return {
      activeNegativeId: this.activeNegativeId,
      negatives: [
        { ...this.negatives.track4_shadow_negative },
        { ...this.negatives.roll_09_bribe_negative },
      ],
      settings: { ...this.settings },
      trayRippleIntensity: this.trayRippleIntensity,
      isDipping: this.isDipping,
      activeFindingSummary,
    };
  }

  public dispose(): void {
    this.enlargerShaderMat.dispose();
    this.fallbackTex.dispose();
  }
}
