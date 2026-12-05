import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Disc3,
  Flag,
  Flame,
  RotateCw,
} from 'lucide-react';
import { triggerHaptic } from '../../../services/haptics.ts';
import { soundFx } from '../../../services/soundFx.ts';
import type { ResolvedTheme } from '../../../services/theme.ts';
import {
  CAR_PAINT_PRESETS,
  type CarCosmeticConfig,
  type CarLiveryStripeStyle,
  type CarPaintFinish,
  type CarPaintId,
  type CarRimStyle,
  getPaintPresetById,
  loadCarCosmeticConfig,
  saveCarCosmeticConfig,
  TIRE_COMPOUND_PRESETS,
  type TireCompoundId,
} from '../world/F1CarBuilder.ts';
import {
  type GarageCameraPreset,
  GarageScene,
} from './GarageScene.ts';

export interface GarageViewProps {
  readonly resolvedTheme: ResolvedTheme;
  readonly onExitGarage: () => void;
  readonly onLaunchRace?: () => void;
  readonly onCosmeticChange?: (config: CarCosmeticConfig) => void;
}

interface GarageVerifyBridge {
  readonly setPaint: (paintId: CarPaintId) => void;
  readonly setFinish: (finish: CarPaintFinish) => void;
  readonly setStripeStyle: (style: CarLiveryStripeStyle) => void;
  readonly setTireCompound: (compound: TireCompoundId) => void;
  readonly setRimStyle: (rim: CarRimStyle) => void;
  readonly setCameraPreset: (preset: GarageCameraPreset) => void;
  readonly setBrakePreview: (active: boolean) => void;
  readonly setWheelSpinPreview: (active: boolean) => void;
  readonly setInspectorCollapsed: (collapsed: boolean) => void;
  readonly getTelemetry: () => ReturnType<GarageScene['getTelemetry']> | null;
}

declare global {
  interface Window {
    __GARAGE_VERIFY__?: GarageVerifyBridge;
  }
}

type InspectorTab = 'paint' | 'finish' | 'wheels';

const FINISH_OPTIONS: readonly { readonly id: CarPaintFinish; readonly label: string }[] = [
  { id: 'matte', label: 'Matte' },
  { id: 'satin', label: 'Satin' },
  { id: 'gloss', label: 'Gloss' },
  { id: 'metallic', label: 'Metallic' },
];

const STRIPE_OPTIONS: readonly {
  readonly id: CarLiveryStripeStyle;
  readonly label: string;
}[] = [
  { id: 'clean', label: 'Clean' },
  { id: 'racing_stripe', label: 'Racing Stripe' },
  { id: 'aero_split', label: 'Aero Split' },
];

const RIM_OPTIONS: readonly { readonly id: CarRimStyle; readonly label: string }[] = [
  { id: 'aero_disc', label: 'Aero Disc' },
  { id: 'five_spoke', label: '5-Spoke' },
  { id: 'turbine', label: 'Turbine' },
];

const CAMERA_OPTIONS: readonly {
  readonly id: GarageCameraPreset;
  readonly label: string;
}[] = [
  { id: 'hero', label: '3/4' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
  { id: 'rear', label: 'Rear' },
];

export const GarageView: React.FC<GarageViewProps> = ({
  resolvedTheme,
  onExitGarage,
  onLaunchRace,
  onCosmeticChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GarageScene | null>(null);
  const onCosmeticChangeRef = useRef(onCosmeticChange);
  onCosmeticChangeRef.current = onCosmeticChange;

  const [config, setConfig] = useState<CarCosmeticConfig>(() =>
    loadCarCosmeticConfig()
  );
  const [activeTab, setActiveTab] = useState<InspectorTab>('paint');
  const [cameraPreset, setCameraPreset] = useState<GarageCameraPreset>('hero');
  const [brakePreview, setBrakePreview] = useState(false);
  const [wheelSpinPreview, setWheelSpinPreview] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);

  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    onCosmeticChangeRef.current?.(config);
  }, [config]);

  const commitConfig = (updater: (prev: CarCosmeticConfig) => CarCosmeticConfig) => {
    setConfig((prev) => {
      const next = saveCarCosmeticConfig(updater(prev));
      sceneRef.current?.setCosmeticConfig(next);
      return next;
    });
  };

  // Mount isolated 3D GarageScene once (never re-created on React UI changes)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialConfig = loadCarCosmeticConfig();
    const garage = new GarageScene({
      container,
      initialConfig,
      initialTheme: resolvedTheme,
    });
    sceneRef.current = garage;

    window.__GARAGE_VERIFY__ = {
      setPaint: (paintId) => {
        const preset = getPaintPresetById(paintId);
        commitConfig((prev) => ({
          ...prev,
          paintId: preset.id,
          paintHex: preset.hex,
          accentHex: preset.accentHex,
        }));
      },
      setFinish: (finish) => {
        commitConfig((prev) => ({ ...prev, finish }));
      },
      setStripeStyle: (stripeStyle) => {
        commitConfig((prev) => ({ ...prev, stripeStyle }));
      },
      setTireCompound: (tireCompound) => {
        commitConfig((prev) => ({ ...prev, tireCompound }));
      },
      setRimStyle: (rimStyle) => {
        commitConfig((prev) => ({ ...prev, rimStyle }));
      },
      setCameraPreset: (preset) => {
        setCameraPreset(preset);
        garage.setCameraPreset(preset);
      },
      setBrakePreview: (active) => {
        setBrakePreview(active);
        garage.setBrakePreview(active);
      },
      setWheelSpinPreview: (active) => {
        setWheelSpinPreview(active);
        garage.setWheelSpinPreview(active);
      },
      setInspectorCollapsed: (collapsed) => setInspectorCollapsed(collapsed),
      getTelemetry: () => garage.getTelemetry(),
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyH') {
        setInspectorCollapsed((c) => !c);
      } else if (e.code === 'Escape') {
        onExitGarage();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (window.__GARAGE_VERIFY__) {
        delete window.__GARAGE_VERIFY__;
      }
      garage.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync studio cyclorama lighting with Light / Obsidian Dark Mode live
  useEffect(() => {
    sceneRef.current?.setTheme(resolvedTheme);
  }, [resolvedTheme]);

  const activePaintPreset = getPaintPresetById(config.paintId);

  return (
    <section
      aria-label="F1 Photo-Studio Garage"
      className="relative w-full h-[calc(100dvh-5.25rem)] min-h-[460px] rounded-[24px] overflow-hidden border border-[var(--studio-hairline)] bg-[var(--studio-canvas)] select-none"
    >
      {/* Isolated WebGL 3D Cyclorama Viewport (100% unobstructed center) */}
      <div ref={mountRef} className="w-full h-full" />

      {/* TOP-LEFT: Minimal Editorial Title & Chassis Spec */}
      <div className="absolute top-4 left-4 z-10 flex items-center gap-3 pointer-events-auto">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('select');
            soundFx.playUiClick();
            onExitGarage();
          }}
          className="h-10 px-3.5 rounded-[12px] bg-[var(--studio-surface)]/95 border border-[var(--studio-hairline)] text-[var(--studio-ink)] text-xs font-medium inline-flex items-center gap-1.5 shadow-xs hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
          <span>Back</span>
        </button>

        <div className="pointer-events-none hidden sm:flex flex-col">
          <h1 className="text-sm font-semibold tracking-[-0.02em] text-[var(--studio-ink)] leading-tight">
            F1 Studio Garage
          </h1>
          <div className="text-[11px] text-[var(--studio-ink-2)] tabular-nums flex items-center gap-1.5">
            <span>{activePaintPreset.name}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{config.finish}</span>
            <span aria-hidden="true">·</span>
            <span>4.84 m × 2.00 m</span>
          </div>
        </div>
      </div>

      {/* TOP-RIGHT: Camera Presets, Interactive Brake/Wheel Preview & Race CTA */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-2 pointer-events-auto">
        <div
          role="group"
          aria-label="Studio Camera Angles"
          className="hidden md:flex items-center p-1 rounded-[12px] bg-[var(--studio-surface)]/95 border border-[var(--studio-hairline)] shadow-xs"
        >
          {CAMERA_OPTIONS.map((cam) => {
            const active = cameraPreset === cam.id;
            return (
              <button
                key={cam.id}
                type="button"
                onClick={() => {
                  triggerHaptic('select');
                  soundFx.playUiClick();
                  setCameraPreset(cam.id);
                  sceneRef.current?.setCameraPreset(cam.id);
                }}
                className={`px-2.5 py-1.5 rounded-[8px] text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--studio-primary-bg)] text-[var(--studio-primary-ink)]'
                    : 'text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                }`}
              >
                {cam.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('select');
            soundFx.playUiClick();
            const next = !wheelSpinPreview;
            setWheelSpinPreview(next);
            sceneRef.current?.setWheelSpinPreview(next);
          }}
          aria-pressed={wheelSpinPreview}
          title="Preview rolling wheel spin & steering"
          className={`h-10 px-3 rounded-[12px] border text-xs font-medium inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            wheelSpinPreview
              ? 'bg-[var(--studio-primary-bg)] text-[var(--studio-primary-ink)] border-transparent'
              : 'bg-[var(--studio-surface)]/95 text-[var(--studio-ink)] border-[var(--studio-hairline)]'
          }`}
        >
          <RotateCw className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span className="hidden sm:inline">Spin</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('select');
            soundFx.playUiClick();
            const next = !brakePreview;
            setBrakePreview(next);
            sceneRef.current?.setBrakePreview(next);
          }}
          aria-pressed={brakePreview}
          title="Preview heated brake discs & rear rain LED"
          className={`h-10 px-3 rounded-[12px] border text-xs font-medium inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            brakePreview
              ? 'bg-[#C82328] text-white border-transparent'
              : 'bg-[var(--studio-surface)]/95 text-[var(--studio-ink)] border-[var(--studio-hairline)]'
          }`}
        >
          <Flame className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span className="hidden sm:inline">Brakes</span>
        </button>

        {onLaunchRace ? (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('success');
              soundFx.playUiClick();
              onLaunchRace();
            }}
            className="h-10 px-4 rounded-[12px] bg-[var(--studio-primary-bg)] text-[var(--studio-primary-ink)] text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs hover:opacity-92 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Race</span>
          </button>
        ) : null}
      </div>

      {/* BOTTOM-CENTER: Collapsible Studio Glass Cosmetic Inspector Dock */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[calc(100%-1.5rem)] max-w-[820px] flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => {
            soundFx.playUiClick();
            setInspectorCollapsed((c) => !c);
          }}
          aria-expanded={!inspectorCollapsed}
          className="pointer-events-auto mb-2 px-3.5 py-1.5 rounded-[10px] bg-[var(--studio-surface)]/95 border border-[var(--studio-hairline)] text-[11px] font-medium text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)] inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
        >
          {inspectorCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Customize Livery</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Hide Controls</span>
            </>
          )}
        </button>

        {!inspectorCollapsed && (
          <div className="pointer-events-auto w-full rounded-[20px] bg-[var(--studio-surface)]/95 border border-[var(--studio-hairline)] shadow-lg p-4 flex flex-col gap-3.5">
            {/* Row 1: Category Tabs + Cosmetic-Only Notice */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Garage Cosmetic Categories"
                className="inline-flex items-center p-1 rounded-[11px] bg-[var(--studio-secondary)]"
              >
                {(
                  [
                    { id: 'paint', label: 'Paint' },
                    { id: 'finish', label: 'Finish & Livery' },
                    { id: 'wheels', label: 'Tires & Rims' },
                  ] as const
                ).map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        triggerHaptic('select');
                        soundFx.playUiClick();
                        setActiveTab(tab.id);
                      }}
                      className={`px-3.5 py-1.5 rounded-[8px] text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                          : 'text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="text-[11px] text-[var(--studio-ink-2)]">
                Drag to orbit · Scroll to zoom · Cosmetic only
              </div>
            </div>

            {/* Row 2: Active Tab Controls */}
            {activeTab === 'paint' && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="radiogroup"
                  aria-label="Ceramic and Motorsport Paints"
                  className="flex flex-wrap items-center gap-2.5"
                >
                  {CAR_PAINT_PRESETS.map((preset) => {
                    const selected = config.paintId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={preset.name}
                        title={preset.name}
                        onClick={() => {
                          triggerHaptic('select');
                          soundFx.playUiClick();
                          commitConfig((prev) => ({
                            ...prev,
                            paintId: preset.id,
                            paintHex: preset.hex,
                            accentHex: preset.accentHex,
                          }));
                        }}
                        className={`w-9 h-9 rounded-full border transition-transform active:scale-95 flex items-center justify-center cursor-pointer ${
                          selected
                            ? 'ring-2 ring-offset-2 ring-[var(--studio-blue)] ring-offset-[var(--studio-surface)] border-black/15 scale-105'
                            : 'border-black/15 hover:scale-105'
                        }`}
                        style={{ backgroundColor: preset.hex }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/10"
                          style={{ backgroundColor: preset.accentHex }}
                        />
                      </button>
                    );
                  })}
                </div>

                <div className="text-xs font-medium text-[var(--studio-ink)] tabular-nums">
                  {activePaintPreset.name}
                </div>
              </div>
            )}

            {activeTab === 'finish' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-[var(--studio-ink-2)]">
                    Surface Finish
                  </span>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-[10px] bg-[var(--studio-secondary)]">
                    {FINISH_OPTIONS.map((opt) => {
                      const active = config.finish === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('select');
                            soundFx.playUiClick();
                            commitConfig((prev) => ({ ...prev, finish: opt.id }));
                          }}
                          className={`py-1.5 px-2 rounded-[7px] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                              : 'text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-[var(--studio-ink-2)]">
                    Livery Stripe
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-[var(--studio-secondary)]">
                    {STRIPE_OPTIONS.map((opt) => {
                      const active = config.stripeStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('select');
                            soundFx.playUiClick();
                            commitConfig((prev) => ({
                              ...prev,
                              stripeStyle: opt.id,
                            }));
                          }}
                          className={`py-1.5 px-2 rounded-[7px] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                              : 'text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'wheels' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-[var(--studio-ink-2)]">
                    Slick Tire Compound
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-[var(--studio-secondary)]">
                    {TIRE_COMPOUND_PRESETS.map((comp) => {
                      const active = config.tireCompound === comp.id;
                      return (
                        <button
                          key={comp.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('select');
                            soundFx.playUiClick();
                            commitConfig((prev) => ({
                              ...prev,
                              tireCompound: comp.id,
                            }));
                          }}
                          className={`py-1.5 px-2 rounded-[7px] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                              : 'text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                            style={{ backgroundColor: comp.ringHex }}
                          />
                          <span>{comp.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-[var(--studio-ink-2)]">
                    Rim Architecture
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-[var(--studio-secondary)]">
                    {RIM_OPTIONS.map((rim) => {
                      const active = config.rimStyle === rim.id;
                      return (
                        <button
                          key={rim.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('select');
                            soundFx.playUiClick();
                            commitConfig((prev) => ({
                              ...prev,
                              rimStyle: rim.id,
                            }));
                          }}
                          className={`py-1.5 px-2 rounded-[7px] text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                              : 'text-[var(--studio-ink-2)] hover:text-[var(--studio-ink)]'
                          }`}
                        >
                          <Disc3 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                          <span>{rim.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export default GarageView;
