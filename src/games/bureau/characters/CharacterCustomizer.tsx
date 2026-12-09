import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Eye,
  Footprints,
  Mic,
  Shuffle,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { triggerHaptic } from '../../../services/haptics.ts';
import { soundFx } from '../../../services/soundFx.ts';
import type {
  DetectiveAccessory,
  DetectiveHairstyle,
  DetectiveHeldTool,
  DetectiveOutfit,
  DetectiveOutfitColor,
  DetectiveRoleBadge,
  DetectiveWardrobeConfig,
} from '../../../shared/protocol.ts';
import {
  countDetectiveTriangles,
  DETECTIVE_ACCESSORY_META,
  DETECTIVE_HAIR_COLORS,
  DETECTIVE_HAIRSTYLE_META,
  DETECTIVE_HELD_TOOL_META,
  DETECTIVE_OUTFIT_COLORS,
  DETECTIVE_OUTFIT_META,
  DETECTIVE_ROLE_BADGE_META,
  DETECTIVE_SKIN_TONES,
  loadDetectiveWardrobeFromStorage,
  randomizeDetectiveWardrobe,
  saveDetectiveWardrobeToStorage,
} from './DetectiveAvatar.ts';
import {
  type WardrobeCameraFocus,
  type WardrobePreviewPose,
  WardrobeScene,
} from './WardrobeScene.ts';

export interface CharacterCustomizerProps {
  readonly initialConfig?: DetectiveWardrobeConfig;
  readonly onExitWardrobe?: () => void;
  readonly onLaunchBureau?: (config: DetectiveWardrobeConfig) => void;
  readonly onWardrobeChange?: (config: DetectiveWardrobeConfig) => void;
}

export const CharacterCustomizer: React.FC<CharacterCustomizerProps> = ({
  initialConfig,
  onExitWardrobe,
  onLaunchBureau,
  onWardrobeChange,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<WardrobeScene | null>(null);
  const draggingRef = useRef(false);
  const lastPointerXRef = useRef(0);

  const [config, setConfig] = useState<DetectiveWardrobeConfig>(() =>
    initialConfig ?? loadDetectiveWardrobeFromStorage()
  );
  const [cameraFocus, setCameraFocus] =
    useState<WardrobeCameraFocus>('full_body');
  const [previewPose, setPreviewPose] =
    useState<WardrobePreviewPose>('idle');
  const [triangleCount, setTriangleCount] = useState<number>(2040);

  const applyAndPersist = (next: DetectiveWardrobeConfig) => {
    const validated = saveDetectiveWardrobeToStorage(next);
    setConfig(validated);
    if (sceneRef.current) {
      sceneRef.current.updateConfig(validated);
      setTriangleCount(countDetectiveTriangles(sceneRef.current.avatar.root));
    }
    onWardrobeChange?.(validated);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (!canvas || !viewport) return;

    const wardrobeScene = new WardrobeScene(config);
    sceneRef.current = wardrobeScene;

    const rect = viewport.getBoundingClientRect();
    wardrobeScene.mountCanvas(
      canvas,
      Math.max(300, Math.floor(rect.width)),
      Math.max(300, Math.floor(rect.height))
    );
    setTriangleCount(countDetectiveTriangles(wardrobeScene.avatar.root));

    let disposed = false;
    let rafId = 0;
    let prevMs = performance.now();

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const onFrame = (nowMs: number) => {
      if (disposed) return;
      const dtSec = Math.max(0.001, Math.min(0.05, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      wardrobeScene.stepAndRender(dtSec, reducedMotion);
      rafId = window.requestAnimationFrame(onFrame);
    };
    rafId = window.requestAnimationFrame(onFrame);

    const handleResize = () => {
      if (!viewportRef.current) return;
      const r = viewportRef.current.getBoundingClientRect();
      wardrobeScene.resize(
        Math.max(300, Math.floor(r.width)),
        Math.max(300, Math.floor(r.height))
      );
    };

    window.addEventListener('resize', handleResize);
    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      wardrobeScene.dispose();
      sceneRef.current = null;
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    draggingRef.current = true;
    lastPointerXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - lastPointerXRef.current;
    lastPointerXRef.current = e.clientX;
    sceneRef.current?.applyOrbitDrag(dx);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released
    }
  };

  const activeBadgeMeta = DETECTIVE_ROLE_BADGE_META[config.roleBadge];

  return (
    <section
      aria-label="Bureau 13 3D Detective Wardrobe Customizer"
      className="w-full min-h-[calc(100dvh-5.5rem)] grid grid-cols-1 lg:grid-cols-12 gap-5"
    >
      {/* Left 7 Columns: Warm Tungsten Bureau 13 Dressing Mirror 3D Turntable */}
      <div
        ref={viewportRef}
        className="lg:col-span-7 relative min-h-[440px] lg:min-h-[640px] rounded-[22px] overflow-hidden bg-[#09090B] border border-[rgba(239,236,230,0.12)] flex flex-col justify-between"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="absolute inset-0 w-full h-full block cursor-grab active:cursor-grabbing touch-none"
        />

        {/* Top Bar Overlay */}
        <div className="relative z-10 p-4 flex flex-wrap items-center justify-between gap-3 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-2 rounded-[14px] bg-[#141417]/84 backdrop-blur-xl border border-[#EFECE6]/12 text-[#EFECE6]">
            {onExitWardrobe ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('select');
                  soundFx.playUiClick();
                  onExitWardrobe();
                }}
                className="min-h-[34px] px-2.5 rounded-[10px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/16 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Back</span>
              </button>
            ) : null}
            <div>
              <div className="text-xs font-semibold tracking-[-0.02em] text-[#EFECE6]">
                Bureau 13 · Dressing Room &amp; Credentials
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#9FB3A8]">
                Drag to Orbit 360° · {triangleCount.toLocaleString()} Tris
              </div>
            </div>
          </div>

          {/* Role Credentials Pill */}
          <div className="pointer-events-auto px-3.5 py-2 rounded-[14px] bg-[#141417]/88 backdrop-blur-xl border border-[#D4A359]/40 flex items-center gap-2.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: activeBadgeMeta.accentHex }}
            />
            <div className="text-left">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#D4A359]">
                {activeBadgeMeta.code} · {activeBadgeMeta.label}
              </div>
              <div className="text-[11px] text-[#EFECE6]/80">
                {activeBadgeMeta.specialty}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Viewport Controls: Camera Focus & Animation Preview */}
        <div className="relative z-10 p-4 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-1.5 p-1.5 rounded-[14px] bg-[#141417]/84 backdrop-blur-xl border border-[#EFECE6]/12">
            <button
              type="button"
              onClick={() => {
                setCameraFocus('full_body');
                sceneRef.current?.setCameraFocus('full_body');
                soundFx.playUiClick();
              }}
              className={`min-h-[34px] px-3 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                cameraFocus === 'full_body'
                  ? 'bg-[#D4A359] text-[#09090B] font-semibold'
                  : 'text-[#EFECE6]/80 hover:text-[#EFECE6]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Full Body</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCameraFocus('portrait');
                sceneRef.current?.setCameraFocus('portrait');
                soundFx.playUiClick();
              }}
              className={`min-h-[34px] px-3 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                cameraFocus === 'portrait'
                  ? 'bg-[#D4A359] text-[#09090B] font-semibold'
                  : 'text-[#EFECE6]/80 hover:text-[#EFECE6]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Portrait Close-Up</span>
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 p-1.5 rounded-[14px] bg-[#141417]/84 backdrop-blur-xl border border-[#EFECE6]/12">
            {(
              [
                ['idle', 'Idle Breathe', Sparkles],
                ['walk_stride', 'Walk Stride', Footprints],
                ['voice_check', 'Voice Speaking', Mic],
              ] as const
            ).map(([poseKey, label, Icon]) => (
              <button
                key={poseKey}
                type="button"
                onClick={() => {
                  setPreviewPose(poseKey);
                  sceneRef.current?.setPreviewPose(poseKey);
                  soundFx.playUiClick();
                }}
                className={`min-h-[34px] px-2.5 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  previewPose === poseKey
                    ? 'bg-[#EFECE6]/18 text-[#D4A359]'
                    : 'text-[#EFECE6]/75 hover:text-[#EFECE6]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right 5 Columns: Studio Glass Right-Hand Inspector Sheet */}
      <aside className="lg:col-span-5 rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-5 flex flex-col justify-between gap-5 overflow-y-auto max-h-[calc(100dvh-5.5rem)]">
        <div className="flex flex-col gap-5">
          {/* Header & 1-Click Randomize */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--studio-hairline)] pb-3.5">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                Investigator Wardrobe
              </h2>
              <p className="text-xs text-[var(--studio-ink-2)] mt-0.5">
                Synced across solo &amp; live multiplayer rooms
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('select');
                soundFx.playUiClick();
                applyAndPersist(randomizeDetectiveWardrobe());
              }}
              className="min-h-[36px] px-3 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 active:scale-[0.97] transition-transform"
            >
              <Shuffle className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Randomize</span>
            </button>
          </div>

          {/* 1. Skin Tone (6 warm South Asian & global tones) */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--studio-ink)]">
                Skin Tone
              </span>
              <span className="text-[var(--studio-ink-2)]">
                {DETECTIVE_SKIN_TONES[config.skinToneIdx]?.label}
              </span>
            </div>
            <div className="grid grid-cols-6 gap-2">
              {DETECTIVE_SKIN_TONES.map((tone) => {
                const active = config.skinToneIdx === tone.index;
                return (
                  <button
                    key={tone.index}
                    type="button"
                    aria-label={`Select skin tone ${tone.label}`}
                    aria-pressed={active}
                    onClick={() => {
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      applyAndPersist({ ...config, skinToneIdx: tone.index });
                    }}
                    className={`h-9 rounded-[10px] border flex items-center justify-center transition-transform ${
                      active
                        ? 'border-[var(--studio-ink)] ring-2 ring-[var(--studio-blue)]/35 scale-[1.04]'
                        : 'border-[var(--studio-hairline)] hover:scale-[1.02]'
                    }`}
                    style={{ backgroundColor: tone.hex }}
                  >
                    {active ? (
                      <Check
                        className="w-3.5 h-3.5 text-[#09090B] drop-shadow-xs"
                        strokeWidth={2.4}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Hairstyle (6 options) & Natural Hair Color (5 colors) */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--studio-ink)]">
                Hairstyle &amp; Shade
              </span>
              <span className="text-[var(--studio-ink-2)]">
                {DETECTIVE_HAIRSTYLE_META[config.hairstyle].label} ·{' '}
                {DETECTIVE_HAIR_COLORS[config.hairColorIdx]?.label}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {(
                Object.keys(DETECTIVE_HAIRSTYLE_META) as DetectiveHairstyle[]
              ).map((styleKey) => {
                const active = config.hairstyle === styleKey;
                return (
                  <button
                    key={styleKey}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      setCameraFocus('portrait');
                      sceneRef.current?.setCameraFocus('portrait');
                      applyAndPersist({ ...config, hairstyle: styleKey });
                    }}
                    className={`min-h-[34px] px-2.5 rounded-[10px] border text-xs font-medium text-left truncate transition-colors ${
                      active
                        ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)] border-[var(--studio-ink)]'
                        : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)] border-transparent hover:opacity-85'
                    }`}
                  >
                    {DETECTIVE_HAIRSTYLE_META[styleKey].label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-5 gap-2 pt-0.5">
              {DETECTIVE_HAIR_COLORS.map((hc) => {
                const active = config.hairColorIdx === hc.index;
                return (
                  <button
                    key={hc.index}
                    type="button"
                    aria-label={`Select hair color ${hc.label}`}
                    aria-pressed={active}
                    onClick={() => {
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      applyAndPersist({ ...config, hairColorIdx: hc.index });
                    }}
                    className={`h-7 rounded-[8px] border flex items-center justify-center ${
                      active
                        ? 'border-[var(--studio-ink)] ring-2 ring-[var(--studio-blue)]/35'
                        : 'border-[var(--studio-hairline)]'
                    }`}
                    style={{ backgroundColor: hc.hex }}
                  >
                    {active ? (
                      <Check
                        className="w-3 h-3 text-[#EFECE6]"
                        strokeWidth={2.4}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Outerwear Silhouette (4 outfits) & Editorial Noir Palette (6 colors) */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--studio-ink)]">
                Outerwear &amp; Noir Palette
              </span>
              <span className="text-[var(--studio-ink-2)]">
                {DETECTIVE_OUTFIT_COLORS[config.outfitColor].label}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {(Object.keys(DETECTIVE_OUTFIT_META) as DetectiveOutfit[]).map(
                (outfitKey) => {
                  const active = config.outfit === outfitKey;
                  const meta = DETECTIVE_OUTFIT_META[outfitKey];
                  return (
                    <button
                      key={outfitKey}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        triggerHaptic('select');
                        soundFx.playUiClick();
                        setCameraFocus('full_body');
                        sceneRef.current?.setCameraFocus('full_body');
                        applyAndPersist({ ...config, outfit: outfitKey });
                      }}
                      className={`p-2.5 rounded-[11px] border text-left transition-colors ${
                        active
                          ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)] border-[var(--studio-ink)]'
                          : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)] border-transparent hover:opacity-90'
                      }`}
                    >
                      <div className="text-xs font-semibold">{meta.label}</div>
                      <div
                        className={`text-[11px] mt-0.5 truncate ${
                          active
                            ? 'text-[var(--studio-surface)]/75'
                            : 'text-[var(--studio-ink-2)]'
                        }`}
                      >
                        {meta.subtitle}
                      </div>
                    </button>
                  );
                }
              )}
            </div>
            <div className="grid grid-cols-6 gap-1.5 pt-0.5">
              {(
                Object.keys(DETECTIVE_OUTFIT_COLORS) as DetectiveOutfitColor[]
              ).map((colorKey) => {
                const active = config.outfitColor === colorKey;
                const swatch = DETECTIVE_OUTFIT_COLORS[colorKey];
                return (
                  <button
                    key={colorKey}
                    type="button"
                    aria-label={`Select outfit color ${swatch.label}`}
                    aria-pressed={active}
                    onClick={() => {
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      applyAndPersist({ ...config, outfitColor: colorKey });
                    }}
                    className={`py-1.5 px-1 rounded-[9px] border flex flex-col items-center gap-1 text-[10px] font-medium ${
                      active
                        ? 'border-[var(--studio-ink)] ring-2 ring-[var(--studio-blue)]/30 bg-[var(--studio-secondary)]'
                        : 'border-[var(--studio-hairline)]'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full border border-black/20"
                      style={{ backgroundColor: swatch.primaryHex }}
                    />
                    <span className="truncate">{swatch.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Eyewear & Accessories (7 options) */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--studio-ink)]">
                Eyewear &amp; Accessories
              </span>
              <span className="text-[var(--studio-ink-2)]">
                {DETECTIVE_ACCESSORY_META[config.accessory].label}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                Object.keys(
                  DETECTIVE_ACCESSORY_META
                ) as DetectiveAccessory[]
              ).map((accKey) => {
                const active = config.accessory === accKey;
                return (
                  <button
                    key={accKey}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      triggerHaptic('select');
                      soundFx.playUiClick();
                      applyAndPersist({ ...config, accessory: accKey });
                    }}
                    className={`min-h-[32px] px-2.5 rounded-[9px] text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                        : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)] hover:opacity-85'
                    }`}
                  >
                    {DETECTIVE_ACCESSORY_META[accKey].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Bureau Role Badge & Hand-Held Forensic Instrument */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--studio-ink)]">
                Bureau Role Badge
              </span>
              <div className="flex flex-col gap-1">
                {(
                  Object.keys(
                    DETECTIVE_ROLE_BADGE_META
                  ) as DetectiveRoleBadge[]
                ).map((roleKey) => {
                  const active = config.roleBadge === roleKey;
                  const meta = DETECTIVE_ROLE_BADGE_META[roleKey];
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        triggerHaptic('select');
                        soundFx.playUiClick();
                        applyAndPersist({ ...config, roleBadge: roleKey });
                      }}
                      className={`min-h-[32px] px-2.5 rounded-[9px] text-xs font-medium flex items-center justify-between transition-colors ${
                        active
                          ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                          : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)] hover:opacity-85'
                      }`}
                    >
                      <span>{meta.label}</span>
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: meta.accentHex }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--studio-ink)]">
                Equipped Hand Instrument
              </span>
              <div className="flex flex-col gap-1">
                {(
                  Object.keys(DETECTIVE_HELD_TOOL_META) as DetectiveHeldTool[]
                ).map((toolKey) => {
                  const active = (config.heldTool ?? 'flashlight') === toolKey;
                  return (
                    <button
                      key={toolKey}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        triggerHaptic('select');
                        soundFx.playUiClick();
                        applyAndPersist({ ...config, heldTool: toolKey });
                      }}
                      className={`min-h-[32px] px-2.5 rounded-[9px] text-xs font-medium flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-[var(--studio-ink)] text-[var(--studio-surface)]'
                          : 'bg-[var(--studio-secondary)] text-[var(--studio-ink)] hover:opacity-85'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>{DETECTIVE_HELD_TOOL_META[toolKey].label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Primary CTA */}
        <div className="pt-3 border-t border-[var(--studio-hairline)] flex items-center justify-between gap-3">
          {onExitWardrobe ? (
            <button
              type="button"
              onClick={onExitWardrobe}
              className="min-h-[40px] px-4 rounded-[12px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] text-xs font-medium"
            >
              Save &amp; Return
            </button>
          ) : null}
          {onLaunchBureau ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('select');
                soundFx.playUiClick();
                onLaunchBureau(config);
              }}
              className="flex-1 min-h-[40px] px-4 rounded-[12px] bg-[var(--studio-ink)] text-[var(--studio-surface)] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-transform"
            >
              <Eye className="w-4 h-4" strokeWidth={1.75} />
              <span>Enter Case 01 Suite</span>
            </button>
          ) : null}
        </div>
      </aside>
    </section>
  );
};

export default CharacterCustomizer;
