import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { PerfTelemetrySnapshot } from '../engine/index.ts';
import {
  DEFAULT_F1_HANDLING_PARAMS,
  type DrivingAssists,
  type F1HandlingParams,
  STEER_MAX_HIGH_DEG,
  STEER_MAX_LOW_DEG,
} from '../physics/F1PhysicsEngine.ts';
import type { PhysicsSurfaceKind } from '../world/TrackGeometryBuilder.ts';

export interface HandlingTelemetryPoint {
  readonly speedKmh: number;
  readonly lateralG: number;
  readonly slipAngleDeg: number;
  readonly downforceKn: number;
  readonly surface: PhysicsSurfaceKind;
  readonly absActive: boolean;
  readonly tcActive: boolean;
}

interface HandlingLabDrawerProps {
  readonly params: F1HandlingParams;
  readonly assists: DrivingAssists;
  readonly history: readonly HandlingTelemetryPoint[];
  readonly perf: PerfTelemetrySnapshot | null;
  readonly onChangeParams: (next: F1HandlingParams) => void;
  readonly onClose: () => void;
}

function buildSparklinePath(
  values: readonly number[],
  width: number,
  height: number,
  minVal: number,
  maxVal: number
): string {
  if (values.length < 2) return '';
  const span = Math.max(0.001, maxVal - minVal);
  const stepX = width / Math.max(1, values.length - 1);
  let d = '';
  for (let i = 0; i < values.length; i++) {
    const x = i * stepX;
    const norm = Math.max(0, Math.min(1, (values[i] - minVal) / span));
    const y = height - norm * (height - 4) - 2;
    d += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}

export const HandlingLabDrawer: React.FC<HandlingLabDrawerProps> = ({
  params,
  assists,
  history,
  perf,
  onChangeParams,
  onClose,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  const latest = history.length > 0 ? history[history.length - 1] : null;

  const sparklines = useMemo(() => {
    const w = 276;
    const h = 62;
    const speedVals = history.map((p) => p.speedKmh);
    const latGVals = history.map((p) => Math.abs(p.lateralG));
    const slipVals = history.map((p) => Math.abs(p.slipAngleDeg));
    return {
      width: w,
      height: h,
      speedPath: buildSparklinePath(speedVals, w, h, 0, 340),
      latGPath: buildSparklinePath(latGVals, w, h, 0, 4.5),
      slipPath: buildSparklinePath(slipVals, w, h, 0, 22),
    };
  }, [history]);

  const handleCopyJson = async () => {
    const payload = JSON.stringify(
      {
        preset: 'studio-arcade-f1-handling',
        version: 1,
        handlingParams: params,
        assists: {
          abs: assists.abs,
          tractionControl: assists.tractionControl,
          touchSteeringAssist: assists.touchSteeringAssist,
        },
      },
      null,
      2
    );
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(payload);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const updateField = <K extends keyof F1HandlingParams>(
    key: K,
    value: F1HandlingParams[K]
  ) => {
    onChangeParams({ ...params, [key]: value });
  };

  const sliders: readonly {
    readonly key: keyof F1HandlingParams;
    readonly label: string;
    readonly min: number;
    readonly max: number;
    readonly step: number;
    readonly format: (v: number) => string;
  }[] = [
    {
      key: 'gripScale',
      label: 'Tire Grip',
      min: 0.65,
      max: 1.4,
      step: 0.05,
      format: (v) => `${v.toFixed(2)}×`,
    },
    {
      key: 'downforceScale',
      label: 'Aero Downforce',
      min: 0.4,
      max: 1.8,
      step: 0.05,
      format: (v) => `${v.toFixed(2)}×`,
    },
    {
      key: 'brakingScale',
      label: 'Braking Force',
      min: 0.65,
      max: 1.45,
      step: 0.05,
      format: (v) => `${v.toFixed(2)}×`,
    },
    {
      key: 'steeringCurveExp',
      label: `Steering Curve (${STEER_MAX_LOW_DEG}°→${STEER_MAX_HIGH_DEG}°)`,
      min: 0.45,
      max: 1.2,
      step: 0.03,
      format: (v) => `^${v.toFixed(2)}`,
    },
    {
      key: 'suspensionStiffness',
      label: 'Suspension Stiffness',
      min: 100,
      max: 260,
      step: 5,
      format: (v) => `${Math.round(v)}`,
    },
  ];

  return (
    <aside
      aria-label="Dev Handling Lab"
      className="absolute top-20 left-3 z-30 w-[308px] max-w-[calc(100vw-1.5rem)] rounded-[18px] bg-[#16181E]/92 border border-white/14 text-[#F5F5F7] shadow-lg overflow-hidden tabular-nums"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal
            className="w-3.5 h-3.5 text-[#A1A1A6] shrink-0"
            strokeWidth={1.75}
          />
          <span className="text-xs font-semibold tracking-[-0.01em] truncate">
            Handling Lab
          </span>
          <span className="text-[10px] font-mono text-[#A1A1A6]">F3 / `</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand Handling Lab' : 'Collapse Handling Lab'}
            className="w-7 h-7 rounded-[8px] bg-white/8 hover:bg-white/16 flex items-center justify-center text-[#F5F5F7] transition-colors"
          >
            {collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Handling Lab"
            className="w-7 h-7 rounded-[8px] bg-white/8 hover:bg-white/16 flex items-center justify-center text-[#F5F5F7] transition-colors"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-3.5 flex flex-col gap-3 max-h-[calc(100dvh-11rem)] overflow-y-auto">
          {/* Real-Time Sparkline (Speed, Lateral G, Slip Angle) */}
          <div className="rounded-[12px] bg-black/38 border border-white/10 p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[10px]">
              <span className="inline-flex items-center gap-1.5 text-[#A1A1A6] font-medium">
                <Activity className="w-3 h-3" strokeWidth={1.75} />
                <span>Live Telemetry</span>
              </span>
              <span className="font-mono text-[#D1D1D6]">
                {latest?.surface ?? 'ASPHALT'}
              </span>
            </div>

            <svg
              viewBox={`0 0 ${sparklines.width} ${sparklines.height}`}
              className="w-full h-[62px] block overflow-visible"
              aria-label="Real-time telemetry sparkline"
            >
              <line
                x1={0}
                y1={sparklines.height * 0.5}
                x2={sparklines.width}
                y2={sparklines.height * 0.5}
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="1"
              />
              {sparklines.speedPath && (
                <path
                  d={sparklines.speedPath}
                  fill="none"
                  stroke="#F5F5F7"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {sparklines.latGPath && (
                <path
                  d={sparklines.latGPath}
                  fill="none"
                  stroke="#FF9F0A"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {sparklines.slipPath && (
                <path
                  d={sparklines.slipPath}
                  fill="none"
                  stroke="#FF453A"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>

            <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
              <div className="flex flex-col">
                <span className="text-[#A1A1A6]">Speed</span>
                <span className="text-[#F5F5F7] font-semibold">
                  {Math.round(latest?.speedKmh ?? 0)} km/h
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-[#FF9F0A]">Lat G</span>
                <span className="text-[#F5F5F7] font-semibold">
                  {(latest?.lateralG ?? 0).toFixed(2)} G
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-[#FF453A]">Slip</span>
                <span className="text-[#F5F5F7] font-semibold">
                  {(latest?.slipAngleDeg ?? 0).toFixed(1)}°
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[10px] font-mono pt-1 border-t border-white/8 text-[#A1A1A6]">
              <span>Downforce {(latest?.downforceKn ?? 0).toFixed(1)} kN</span>
              <span className="flex items-center gap-2">
                <span className={latest?.absActive ? 'text-[#FF9F0A]' : ''}>
                  ABS {assists.abs ? 'ON' : 'OFF'}
                </span>
                <span className={latest?.tcActive ? 'text-[#30D158]' : ''}>
                  TC {assists.tractionControl ? 'ON' : 'OFF'}
                </span>
              </span>
            </div>
          </div>

          {/* Live Sliders */}
          <div className="flex flex-col gap-2.5">
            {sliders.map((item) => {
              const val = params[item.key];
              return (
                <label
                  key={item.key}
                  className="flex flex-col gap-1 text-[11px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[#D1D1D6]">{item.label}</span>
                    <span className="font-mono font-semibold text-[#F5F5F7]">
                      {item.format(val)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={item.min}
                    max={item.max}
                    step={item.step}
                    value={val}
                    onChange={(e) =>
                      updateField(item.key, parseFloat(e.target.value))
                    }
                    className="w-full h-1.5 rounded-full appearance-none bg-white/16 accent-[#F5F5F7] cursor-pointer"
                  />
                </label>
              );
            })}
          </div>

          {/* Compact Render Performance Readout */}
          {perf && (
            <div className="flex items-center justify-between text-[10px] font-mono text-[#A1A1A6] px-2.5 py-1.5 rounded-[10px] bg-white/6 border border-white/8">
              <span>
                {perf.fps} fps · p95 {perf.p95Ms}ms
              </span>
              <span>
                {perf.drawCalls} dc · {perf.tier.toUpperCase()}
              </span>
            </div>
          )}

          {/* Actions: Copy JSON Preset + Reset Defaults */}
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={handleCopyJson}
              className="flex-1 min-h-[34px] px-3 rounded-[10px] bg-[#F5F5F7] text-[#1D1D1F] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#30D158]" strokeWidth={2} />
                  <span>Copied JSON</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Copy JSON Preset</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onChangeParams({ ...DEFAULT_F1_HANDLING_PARAMS })}
              aria-label="Reset handling defaults"
              className="min-h-[34px] px-2.5 rounded-[10px] bg-white/10 hover:bg-white/18 text-[#F5F5F7] text-xs font-medium inline-flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Reset</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
