import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  FastForward,
  LockOpen,
  PhoneCall,
} from 'lucide-react';
import type {
  BureauEndingVerdict,
  BureauRole,
} from '../../../shared/protocol.ts';
import type { SquadForensicSummary } from './Case01Director.ts';

export interface EndingSequenceProps {
  readonly outcome: 'ENDING_SOLVED' | 'ENDING_UNSOLVED';
  readonly verdict: BureauEndingVerdict;
  readonly summary: SquadForensicSummary;
  readonly reducedMotion: boolean;
  readonly minute0PhotoDataUrl?: string | null;
  readonly darkroomGroupPolaroidDataUrl?: string | null;
  readonly onAtmosphereChange?: (
    mode: 'monsoon' | 'police_sunrise',
    progress01: number
  ) => void;
  readonly onPlayAudioCue?: (
    cue:
      | 'red_string_snap'
      | 'police_sirens'
      | 'express_pass'
      | 'rotary_ring_once'
      | 'shutter_click'
      | 'silence_4s'
  ) => void;
  readonly onInspectRoom: () => void;
  readonly onReturnToLobby?: () => void;
}

interface SolvedMontageBeat {
  readonly id: 'line2_sticky' | 'tea_stall_inverted' | 'roll09_daylight' | 'locker07_chappal';
  readonly indexLabel: string;
  readonly title: string;
  readonly caption: string;
  readonly stringLabel: string;
}

export const SOLVED_MONTAGE_BEATS: readonly SolvedMontageBeat[] = [
  {
    id: 'line2_sticky',
    indexLabel: 'CALLBACK 01 / 04',
    title: 'Red Line 2 Bulb & Yellow Sticky Note',
    caption:
      '"Line 2 dead since \'98 — only rings from ground-floor intercom box." Every call came from inside Room 13\'s own building.',
    stringLabel: 'GROUND-FLOOR INTERCOM',
  },
  {
    id: 'tea_stall_inverted',
    indexLabel: 'CALLBACK 02 / 04',
    title: 'Minute-0 Tea-Stall Photo — Brightened & Inverted',
    caption:
      'Stripping the orange match flare reveals Keshav Rao clutching the 1997 SLR camera, staring straight up at Bureau 13\'s window.',
    stringLabel: 'KESHAV ALIVE · 11:15 PM',
  },
  {
    id: 'roll09_daylight',
    indexLabel: 'CALLBACK 03 / 04',
    title: 'Roll #09 — White-to-Black Daylight Inversion',
    caption:
      'Inverting the overexposed "blank white" sheet exposes Inspector Pratap passing cash to Subba Rao under midday 11:42 AM sun (67° west shadow).',
    stringLabel: '11:42 AM COVER-UP',
  },
  {
    id: 'locker07_chappal',
    indexLabel: 'CALLBACK 04 / 04',
    title: 'Locker #07 Size 7 Chappal vs. Size 10 Railway ID',
    caption:
      'Keshav Rao stood 6\'1" (Size 10 boots). The scorched body tagged in Locker #07 wore Size 7 chappals — Subba Rao\'s.',
    stringLabel: 'BODY SWAP PROVEN',
  },
];

type UnsolvedStage =
  | 'express_roar'
  | 'line2_speaker'
  | 'shutter_flash'
  | 'polaroid_develop'
  | 'oxblood_stamp'
  | 'silent_teastall_hold'
  | 'fade_complete';

function formatRoleName(role: BureauRole): string {
  switch (role) {
    case 'LEAD_INVESTIGATOR':
      return 'Lead Investigator';
    case 'DARKROOM_TECH':
      return 'Darkroom Tech';
    case 'AUDIO_ANALYST':
      return 'Audio Analyst';
    case 'ARCHIVIST':
      return 'Archivist';
    case 'FIELD_SCOUT':
      return 'Field Scout';
  }
}

/**
 * Renders each of the 4 Ending A callback beats on a crisp procedural 2D Canvas
 * with taut oxblood red strings and zero external images.
 */
const SolvedCallbackVisual: React.FC<{
  readonly beatId: SolvedMontageBeat['id'];
  readonly minute0PhotoDataUrl?: string | null;
}> = ({ beatId, minute0PhotoDataUrl }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Corkboard backing
    ctx.fillStyle = '#181412';
    ctx.fillRect(0, 0, w, h);

    // Subtle film grid
    ctx.strokeStyle = 'rgba(212, 163, 89, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 24; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    if (beatId === 'line2_sticky') {
      // Bakelite phone base + glowing Red Line 2 bulb
      ctx.fillStyle = '#0D0D10';
      ctx.fillRect(w * 0.12, h * 0.24, w * 0.34, h * 0.52);
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.12, h * 0.24, w * 0.34, h * 0.52);

      // Line 1 green (dim) vs Line 2 glowing crimson
      ctx.fillStyle = '#2B593F';
      ctx.beginPath();
      ctx.arc(w * 0.22, h * 0.42, 10, 0, Math.PI * 2);
      ctx.fill();

      const grad = ctx.createRadialGradient(
        w * 0.34,
        h * 0.42,
        2,
        w * 0.34,
        h * 0.42,
        42
      );
      grad.addColorStop(0, '#FF4D4D');
      grad.addColorStop(0.35, '#9B1C1C');
      grad.addColorStop(1, 'rgba(155, 28, 28, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(w * 0.34, h * 0.42, 42, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#EFECE6';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('RED LINE 2 · ACTIVE', w * 0.16, h * 0.66);

      // Yellow sticky note on right
      ctx.save();
      ctx.translate(w * 0.72, h * 0.5);
      ctx.rotate(-0.04);
      ctx.fillStyle = '#E6CA63';
      ctx.fillRect(-105, -68, 210, 136);
      ctx.fillStyle = '#181412';
      ctx.font = 'bold 13px monospace';
      ctx.fillText('LINE 2 DEAD SINCE \'98', -90, -30);
      ctx.font = '12px monospace';
      ctx.fillText('Disconnected from street.', -90, -4);
      ctx.fillText('ONLY rings from', -90, 20);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 13px monospace';
      ctx.fillText('GROUND-FLOOR INTERCOM', -90, 44);
      ctx.restore();
    } else if (beatId === 'tea_stall_inverted') {
      // Brightened & inverted Minute-0 Tea Stall reveal
      ctx.fillStyle = '#C9D2CE';
      ctx.fillRect(w * 0.08, h * 0.1, w * 0.84, h * 0.8);

      // Inverted awning & wet road pillar "11:42"
      ctx.fillStyle = '#1F2426';
      ctx.fillRect(w * 0.08, h * 0.1, w * 0.84, h * 0.18);
      ctx.fillStyle = '#2A3034';
      ctx.fillRect(w * 0.14, h * 0.28, 42, h * 0.62);
      ctx.fillStyle = '#EFECE6';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('11:42', w * 0.145, h * 0.56);

      // Keshav's face clearly illuminated + 1997 SLR camera aimed UP at Room 13
      ctx.fillStyle = '#141417';
      ctx.beginPath();
      ctx.ellipse(w * 0.54, h * 0.58, 52, 74, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#EFECE6';
      ctx.beginPath();
      ctx.arc(w * 0.54, h * 0.43, 24, 0, Math.PI * 2);
      ctx.fill();
      // 1997 35mm SLR Camera held to eye
      ctx.fillStyle = '#09090B';
      ctx.fillRect(w * 0.51, h * 0.4, 38, 20);
      ctx.strokeStyle = '#D4A359';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(w * 0.56, h * 0.45, 8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('MINUTE-0 EXPOSURE INVERTED · KESHAV HOLDING 1997 SLR', w * 0.11, h * 0.84);
      if (minute0PhotoDataUrl) {
        ctx.fillStyle = 'rgba(20,20,23,0.72)';
        ctx.fillRect(w * 0.72, h * 0.14, 108, 22);
        ctx.fillStyle = '#D4A359';
        ctx.font = '10px monospace';
        ctx.fillText('FRAME #01 SYNCED', w * 0.73, h * 0.21);
      }
    } else if (beatId === 'roll09_daylight') {
      // Split screen: left blown-out white print -> right inverted midday bribe
      ctx.fillStyle = '#ECE9E2';
      ctx.fillRect(w * 0.06, h * 0.12, w * 0.38, h * 0.76);
      ctx.fillStyle = '#9A968E';
      ctx.font = '12px monospace';
      ctx.fillText('RAW PRINT: BLANK WHITE', w * 0.1, h * 0.52);

      // Inverted daylight scene on right
      ctx.fillStyle = '#D8C7A8';
      ctx.fillRect(w * 0.48, h * 0.12, w * 0.46, h * 0.76);
      ctx.fillStyle = '#3A3D40';
      ctx.fillRect(w * 0.48, h * 0.64, w * 0.46, h * 0.24);
      // Pratap & Subba Rao silhouettes + cash parcel
      ctx.fillStyle = '#141417';
      ctx.beginPath();
      ctx.ellipse(w * 0.62, h * 0.5, 22, 46, 0, 0, Math.PI * 2);
      ctx.ellipse(w * 0.8, h * 0.52, 20, 42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#D4A359';
      ctx.fillRect(w * 0.67, h * 0.46, 36, 14);
      // 67° west shadow
      ctx.fillStyle = 'rgba(9,9,11,0.45)';
      ctx.beginPath();
      ctx.moveTo(w * 0.58, h * 0.66);
      ctx.lineTo(w * 0.51, h * 0.84);
      ctx.lineTo(w * 0.86, h * 0.84);
      ctx.lineTo(w * 0.83, h * 0.66);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('ROLL #09 INVERTED · 11:42 AM SUN', w * 0.51, h * 0.21);
    } else {
      // Locker #07 Size 7 Chappal vs Size 10 Railway ID
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(w * 0.08, h * 0.16, w * 0.36, h * 0.68);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('RAILWAY ID · KESHAV RAO', w * 0.1, h * 0.27);
      ctx.font = '12px monospace';
      ctx.fillText('HEIGHT: 6\' 1" (185 cm)', w * 0.1, h * 0.42);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 15px monospace';
      ctx.fillText('BOOT SIZE: 10', w * 0.1, h * 0.58);
      ctx.fillStyle = '#3A3D40';
      ctx.font = '11px monospace';
      ctx.fillText('SOUTH CENTRAL RAILWAY', w * 0.1, h * 0.74);

      ctx.fillStyle = '#202226';
      ctx.fillRect(w * 0.54, h * 0.16, w * 0.38, h * 0.68);
      ctx.strokeStyle = '#9FB3A8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(w * 0.54, h * 0.16, w * 0.38, h * 0.68);
      ctx.fillStyle = '#D8C7A8';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('LOCKER #07 EVIDENCE', w * 0.58, h * 0.27);
      // Chappal silhouette
      ctx.fillStyle = '#8C5B3C';
      ctx.beginPath();
      ctx.ellipse(w * 0.73, h * 0.5, 54, 22, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#D4A359';
      ctx.font = 'bold 15px monospace';
      ctx.fillText('CHAPPAL SIZE: 7', w * 0.6, h * 0.73);
    }

    // Taut oxblood red string snapping across both halves of every callback frame
    ctx.strokeStyle = '#9B1C1C';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w * 0.38, h * 0.3);
    ctx.lineTo(w * 0.64, h * 0.64);
    ctx.stroke();

    // Brass pushpins
    for (const [px, py] of [
      [w * 0.38, h * 0.3],
      [w * 0.64, h * 0.64],
    ]) {
      ctx.fillStyle = '#D4A359';
      ctx.beginPath();
      ctx.arc(px!, py!, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [beatId, minute0PhotoDataUrl]);

  return (
    <canvas
      ref={canvasRef}
      width={680}
      height={270}
      aria-label={`Forensic montage frame: ${beatId}`}
      className="w-full h-auto rounded-[14px] border border-[#D4A359]/35 bg-[#141417] block"
    />
  );
};

/**
 * Renders the Ending B Darkroom Doorway Polaroid of the friend group's customized 3D avatars
 * huddled around Bureau 13's South Wall Corkboard (either displaying the live WebGL capture
 * or a deterministic procedural silver-gelatin portrait reflecting every squad member's outfit).
 */
const DarkroomDoorwayPolaroidVisual: React.FC<{
  readonly developProgress01: number;
  readonly capturedPolaroidDataUrl?: string | null;
  readonly summary: SquadForensicSummary;
}> = ({ developProgress01, capturedPolaroidDataUrl, summary }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (capturedPolaroidDataUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#121214';
    ctx.fillRect(0, 0, w, h);

    // Darkroom doorway framing (shot from INSIDE Bureau 13's own darkroom looking out!)
    ctx.fillStyle = '#070709';
    ctx.fillRect(0, 0, w * 0.14, h);
    ctx.fillRect(w * 0.86, 0, w * 0.14, h);
    ctx.fillRect(0, 0, w, h * 0.08);

    // Bureau 13 South Wall Corkboard visible ahead
    ctx.fillStyle = '#2B2B2E';
    ctx.fillRect(w * 0.22, h * 0.16, w * 0.56, h * 0.36);
    ctx.strokeStyle = '#525258';
    ctx.lineWidth = 2;
    ctx.strokeRect(w * 0.22, h * 0.16, w * 0.56, h * 0.36);

    // Subtle B&W pinned cards on corkboard
    ctx.fillStyle = '#B8B8B2';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(w * (0.26 + i * 0.12), h * 0.22 + (i % 2) * 18, 34, 24);
    }

    // Friend group's customized detective silhouettes huddled around the corkboard (backs turned to darkroom!)
    const members = summary.squadMembers.length > 0
      ? summary.squadMembers.slice(0, 6)
      : [
          {
            playerId: 'solo',
            displayName: 'Agent',
            role: 'LEAD_INVESTIGATOR' as BureauRole,
            wardrobe: {
              skinToneIdx: 1,
              hairstyle: 'swept_classic' as const,
              hairColorIdx: 0,
              outfit: 'trench_coat' as const,
              outfitColor: 'charcoal' as const,
              accessory: 'tortoiseshell_glasses' as const,
              roleBadge: 'lead_investigator' as const,
            },
          },
        ];

    const count = members.length;
    members.forEach((member, idx) => {
      const spread = count === 1 ? 0.5 : 0.3 + (idx / Math.max(1, count - 1)) * 0.4;
      const cx = w * spread;
      const baseY = h * 0.88;
      // Coat silhouette (trench vs jacket vs vest)
      ctx.fillStyle = idx % 2 === 0 ? '#D4D4CE' : '#A6A6A0';
      ctx.beginPath();
      ctx.moveTo(cx - 28, baseY);
      ctx.lineTo(cx - 22, baseY - 88);
      ctx.lineTo(cx + 22, baseY - 88);
      ctx.lineTo(cx + 28, baseY);
      ctx.closePath();
      ctx.fill();

      // Head turned toward corkboard
      ctx.fillStyle = '#E5E5DF';
      ctx.beginPath();
      ctx.arc(cx, baseY - 106, 15, 0, Math.PI * 2);
      ctx.fill();

      // Hair cap
      ctx.fillStyle = '#1E1E22';
      ctx.beginPath();
      ctx.arc(cx, baseY - 110, 15.5, Math.PI, Math.PI * 2);
      ctx.fill();

      if (member.wardrobe.accessory === 'vintage_fedora') {
        ctx.fillStyle = '#18181B';
        ctx.fillRect(cx - 22, baseY - 119, 44, 4);
        ctx.fillRect(cx - 13, baseY - 131, 26, 12);
      }
    });

    // High-contrast monochrome film grain scanlines
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, w, 1);
    }

    ctx.fillStyle = 'rgba(239, 236, 230, 0.72)';
    ctx.font = '10px monospace';
    ctx.fillText('SHOT FROM BUREAU 13 DARKROOM DOORWAY · 04:10 AM', 18, h - 12);
  }, [capturedPolaroidDataUrl, summary]);

  return (
    <div className="relative mx-auto w-full max-w-[440px] rounded-[6px] bg-[#EFECE6] p-3 pb-10 shadow-2xl border border-[#D8C7A8]/40">
      <div className="relative overflow-hidden rounded-[2px] bg-[#1F0709] aspect-[16/10]">
        {capturedPolaroidDataUrl ? (
          <img
            src={capturedPolaroidDataUrl}
            alt="Monochrome Polaroid of your detective squad huddled around the corkboard, shot from inside Bureau 13's darkroom doorway"
            style={{
              opacity: Math.max(0.06, developProgress01),
              filter: `grayscale(1) contrast(${(1.15 + developProgress01 * 0.2).toFixed(2)})`,
            }}
            className="w-full h-full object-cover transition-opacity duration-500"
          />
        ) : (
          <canvas
            ref={canvasRef}
            width={440}
            height={275}
            style={{ opacity: Math.max(0.06, developProgress01) }}
            className="w-full h-full block transition-opacity duration-500"
          />
        )}
        {/* Crimson chemical bath wash receding as print develops */}
        <div
          aria-hidden="true"
          style={{ opacity: Math.max(0, 0.85 * (1 - developProgress01)) }}
          className="absolute inset-0 bg-[#7A1216] mix-blend-multiply transition-opacity duration-500"
        />
      </div>
      <div className="mt-2.5 flex items-center justify-between text-[11px] font-mono text-[#18181B]">
        <span>ROOM 13 · DARKROOM THRESHOLD</span>
        <span className="tabular-nums">04:10 AM</span>
      </div>
    </div>
  );
};

export const EndingSequence: React.FC<EndingSequenceProps> = ({
  outcome,
  verdict,
  summary,
  reducedMotion,
  minute0PhotoDataUrl,
  darkroomGroupPolaroidDataUrl,
  onAtmosphereChange,
  onPlayAudioCue,
  onInspectRoom,
  onReturnToLobby,
}) => {
  // Ending A (12-second 4-beat montage -> Forensic Summary & Case 02 Unlock)
  const [solvedBeatIdx, setSolvedBeatIdx] = useState(0);
  const [solvedSummaryOpen, setSolvedSummaryOpen] = useState(false);

  // Ending B (Express -> Line 2 Speaker -> Shutter Flash -> Developing Polaroid -> Oxblood Stamp -> 4s Silent Tea-Stall Hold -> Fade)
  const [unsolvedStage, setUnsolvedStage] =
    useState<UnsolvedStage>('express_roar');
  const [polaroidProgress, setPolaroidProgress] = useState(0.08);
  const [teaStallBrighten, setTeaStallBrighten] = useState(0);

  // Drive Ending A 12-second montage (3s per beat) + live 3D Police Siren -> Golden Deccan Sunrise
  useEffect(() => {
    if (outcome !== 'ENDING_SOLVED') return;
    setSolvedBeatIdx(0);
    setSolvedSummaryOpen(false);
    onPlayAudioCue?.('police_sirens');
    onPlayAudioCue?.('red_string_snap');
    onAtmosphereChange?.('police_sunrise', 0.15);

    const stepMs = reducedMotion ? 2200 : 3000;
    const t1 = window.setTimeout(() => {
      setSolvedBeatIdx(1);
      onPlayAudioCue?.('red_string_snap');
      onAtmosphereChange?.('police_sunrise', 0.42);
    }, stepMs);
    const t2 = window.setTimeout(() => {
      setSolvedBeatIdx(2);
      onPlayAudioCue?.('red_string_snap');
      onAtmosphereChange?.('police_sunrise', 0.72);
    }, stepMs * 2);
    const t3 = window.setTimeout(() => {
      setSolvedBeatIdx(3);
      onPlayAudioCue?.('red_string_snap');
      onAtmosphereChange?.('police_sunrise', 0.92);
    }, stepMs * 3);
    const t4 = window.setTimeout(() => {
      setSolvedSummaryOpen(true);
      onAtmosphereChange?.('police_sunrise', 1.0);
    }, stepMs * 4);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
    };
  }, [onAtmosphereChange, onPlayAudioCue, outcome, reducedMotion]);

  // Drive Ending B quiet psychological noir sequence (zero jumpscare, zero cheerful Try Again)
  useEffect(() => {
    if (outcome !== 'ENDING_UNSOLVED') return;
    setUnsolvedStage('express_roar');
    setPolaroidProgress(0.08);
    setTeaStallBrighten(0);

    onPlayAudioCue?.('express_pass');

    const timers: number[] = [];
    timers.push(
      window.setTimeout(() => {
        setUnsolvedStage('line2_speaker');
        onPlayAudioCue?.('rotary_ring_once');
      }, 2800)
    );
    timers.push(
      window.setTimeout(() => {
        setUnsolvedStage('shutter_flash');
        onPlayAudioCue?.('shutter_click');
      }, 7200)
    );
    timers.push(
      window.setTimeout(() => {
        setUnsolvedStage('polaroid_develop');
      }, 7700)
    );
    timers.push(
      window.setTimeout(() => {
        setPolaroidProgress(0.45);
      }, 8600)
    );
    timers.push(
      window.setTimeout(() => {
        setPolaroidProgress(1.0);
      }, 10600)
    );
    timers.push(
      window.setTimeout(() => {
        setUnsolvedStage('oxblood_stamp');
      }, 12600)
    );
    // 4 completely silent seconds on Minute-0 tea-stall photo brightening Keshav's face & panning to sticky note
    timers.push(
      window.setTimeout(() => {
        setUnsolvedStage('silent_teastall_hold');
        onPlayAudioCue?.('silence_4s');
      }, 15200)
    );
    timers.push(
      window.setTimeout(() => {
        setTeaStallBrighten(1);
      }, 15500)
    );
    timers.push(
      window.setTimeout(() => {
        setUnsolvedStage('fade_complete');
      }, 19200)
    );

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [onPlayAudioCue, outcome]);

  const activeSolvedBeat = useMemo(
    () => SOLVED_MONTAGE_BEATS[Math.min(SOLVED_MONTAGE_BEATS.length - 1, solvedBeatIdx)]!,
    [solvedBeatIdx]
  );

  // =========================================================================
  // ENDING A — CASE ARCHIVED (Solved in Time)
  // =========================================================================
  if (outcome === 'ENDING_SOLVED') {
    return (
      <div
        role="dialog"
        aria-label="Case 01 Archived — Ending Sequence"
        className="absolute inset-0 z-40 flex items-center justify-center p-4 sm:p-6 bg-gradient-to-b from-[#09090B]/75 via-[#141417]/82 to-[#2E1E11]/84 overflow-y-auto"
      >
        {!solvedSummaryOpen ? (
          <div className="w-full max-w-2xl rounded-[22px] bg-[#141417]/95 border border-[#D4A359]/50 p-5 sm:p-6 text-[#EFECE6] shadow-2xl flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#D4A359]">
                  {activeSolvedBeat.indexLabel} · CASE ARCHIVED
                </div>
                <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.03em] text-[#EFECE6] mt-0.5">
                  {activeSolvedBeat.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSolvedSummaryOpen(true);
                  onAtmosphereChange?.('police_sunrise', 1.0);
                }}
                className="min-h-[44px] px-3.5 rounded-[10px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/18 text-xs font-medium text-[#EFECE6] inline-flex items-center gap-1.5"
              >
                <FastForward className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Skip to Summary</span>
              </button>
            </div>

            <SolvedCallbackVisual
              beatId={activeSolvedBeat.id}
              minute0PhotoDataUrl={minute0PhotoDataUrl}
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-xs sm:text-sm text-[#D8C7A8] leading-relaxed">
                {activeSolvedBeat.caption}
              </p>
              <span className="shrink-0 px-2.5 py-1 rounded-[6px] bg-[#9B1C1C]/25 border border-[#9B1C1C] font-mono text-[11px] text-[#EFECE6]">
                {activeSolvedBeat.stringLabel}
              </span>
            </div>

            {/* 4-beat timeline indicator */}
            <div className="grid grid-cols-4 gap-2 pt-1">
              {SOLVED_MONTAGE_BEATS.map((beat, idx) => (
                <button
                  key={beat.id}
                  type="button"
                  onClick={() => {
                    setSolvedBeatIdx(idx);
                    onPlayAudioCue?.('red_string_snap');
                  }}
                  aria-label={`Jump to callback ${idx + 1}: ${beat.title}`}
                  className={`h-1.5 rounded-full transition-colors ${
                    idx <= solvedBeatIdx ? 'bg-[#D4A359]' : 'bg-[#EFECE6]/18'
                  }`}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="w-full max-w-2xl rounded-[22px] bg-[#141417]/96 border border-[#D4A359]/60 p-6 text-[#EFECE6] shadow-2xl flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFECE6]/12 pb-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.2em] text-[#D4A359]">
                  <Archive className="w-3.5 h-3.5" />
                  <span>CASE ARCHIVED · DECCAN SUNRISE</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-[#EFECE6] mt-1">
                  Case 01 — The Exposure Solved
                </h2>
                <p className="text-xs sm:text-sm text-[#D8C7A8] mt-1.5 leading-relaxed">
                  Field Scouts cut the Platform 6 flare rig while Room 13 bolted the stairwell door. Secunderabad police sirens wash red-and-blue across the rain glass as dawn breaks gold over Yard 4.
                </p>
              </div>
              <div className="px-3 py-1.5 rounded-[8px] border border-[#9FB3A8]/55 bg-[#9FB3A8]/12 font-mono text-xs tabular-nums text-[#EFECE6]">
                {summary.solvedPinsCount}/{summary.totalPinsCount} PINS VERIFIED
              </div>
            </div>

            {/* Squad Forensic Summary Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-[12px] bg-[#09090B]/70 border border-[#EFECE6]/10 p-3">
                <div className="text-[10px] font-mono uppercase text-[#9FB3A8]">
                  Final Clock
                </div>
                <div className="text-base font-mono font-semibold tabular-nums text-[#D4A359] mt-0.5">
                  {summary.finalClockLabel}
                </div>
              </div>
              <div className="rounded-[12px] bg-[#09090B]/70 border border-[#EFECE6]/10 p-3">
                <div className="text-[10px] font-mono uppercase text-[#9FB3A8]">
                  Evidence Pinned
                </div>
                <div className="text-base font-mono font-semibold tabular-nums text-[#EFECE6] mt-0.5">
                  {summary.cluesPinnedCount}
                </div>
              </div>
              <div className="rounded-[12px] bg-[#09090B]/70 border border-[#EFECE6]/10 p-3">
                <div className="text-[10px] font-mono uppercase text-[#9FB3A8]">
                  Red Strings
                </div>
                <div className="text-base font-mono font-semibold tabular-nums text-[#EFECE6] mt-0.5">
                  {summary.redStringsLinkedCount}
                </div>
              </div>
              <div className="rounded-[12px] bg-[#09090B]/70 border border-[#EFECE6]/10 p-3">
                <div className="text-[10px] font-mono uppercase text-[#9FB3A8]">
                  Witnesses Lost
                </div>
                <div className="text-base font-mono font-semibold tabular-nums text-[#EFECE6] mt-0.5">
                  {summary.witnessesLostCount}
                </div>
              </div>
            </div>

            {/* Detective Squad Roster */}
            {summary.squadMembers.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {summary.squadMembers.map((member) => (
                  <div
                    key={member.playerId}
                    className="px-3 py-1.5 rounded-[10px] bg-[#09090B]/70 border border-[#EFECE6]/12 text-xs inline-flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span className="font-medium text-[#EFECE6]">
                      {member.displayName}
                    </span>
                    <span className="text-[11px] font-mono text-[#9FB3A8]">
                      {formatRoleName(member.role)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Unlocked Case 02 Dossier Slot */}
            <div className="rounded-[14px] bg-[#1C1812] border border-[#D4A359]/45 p-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <LockOpen className="w-5 h-5 text-[#D4A359] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#D4A359]">
                    BUREAU ARCHIVE UNLOCKED
                  </div>
                  <div className="text-sm font-semibold text-[#EFECE6]">
                    Case 02 Slot Unlocked — The Deccan Mint Plate
                  </div>
                  <p className="text-xs text-[#D8C7A8] mt-0.5">
                    {verdict.summary}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onInspectRoom}
                className="min-h-[44px] px-4 rounded-[12px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/18 text-xs font-medium text-[#EFECE6]"
              >
                Inspect Sunrise Room
              </button>
              {onReturnToLobby ? (
                <button
                  type="button"
                  onClick={onReturnToLobby}
                  className="min-h-[44px] px-5 rounded-[12px] bg-[#D4A359] text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Return to Lobby</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ENDING B — CASE CLOSED — UNSOLVED (Zero Cheerful Try Again, Zero Jumpscare)
  // =========================================================================
  return (
    <div
      role="dialog"
      aria-label="Case Closed — Unsolved Ending Sequence"
      className={`absolute inset-0 z-40 flex items-center justify-center p-4 sm:p-6 transition-colors duration-700 ${
        unsolvedStage === 'fade_complete' ? 'bg-[#050506]' : 'bg-[#09090B]/94'
      }`}
    >
      {/* Blinding 35mm shutter flash (softened if reducedMotion) */}
      {unsolvedStage === 'shutter_flash' ? (
        <div
          aria-hidden="true"
          className={`absolute inset-0 z-50 ${
            reducedMotion ? 'bg-[#EFECE6]/45' : 'bg-[#EFECE6]'
          }`}
        />
      ) : null}

      <div className="w-full max-w-xl flex flex-col items-center text-center gap-5">
        {unsolvedStage === 'express_roar' ? (
          <div className="w-full rounded-[18px] bg-[#141417] border border-[#EFECE6]/14 p-8 text-[#EFECE6]">
            <div className="font-mono text-xs tracking-[0.26em] text-[#9FB3A8] tabular-nums">
              04:10 AM · SECUNDERABAD YARD 4
            </div>
            <h2 className="text-xl font-semibold tracking-[-0.03em] mt-3">
              The 04:10 AM Express Roars Past Room 13
            </h2>
            <p className="text-sm text-[#D8C7A8] mt-2 leading-relaxed">
              Rain-slicked colonial windowpanes rattle in their frames as steel coaches clear Platform 6.
            </p>
          </div>
        ) : null}

        {unsolvedStage === 'line2_speaker' ? (
          <div className="w-full rounded-[18px] bg-[#141417] border border-[#9B1C1C]/70 p-8 text-[#EFECE6]">
            <div className="inline-flex items-center gap-2 font-mono text-xs tracking-[0.2em] text-[#9B1C1C]">
              <PhoneCall className="w-4 h-4" />
              <span>RED LINE 2 · SPEAKER CLICKED ON</span>
            </div>
            <blockquote className="text-lg sm:text-xl font-medium tracking-[-0.02em] text-[#EFECE6] mt-4 leading-relaxed">
              &ldquo;Thank you for finding Roll 9, agents. Keep the ₹500.&rdquo;
            </blockquote>
            <div className="text-xs font-mono text-[#9FB3A8] mt-3">
              Soft monsoon static — followed by a mechanical 35mm shutter directly behind you.
            </div>
          </div>
        ) : null}

        {unsolvedStage === 'polaroid_develop' ||
        unsolvedStage === 'oxblood_stamp' ? (
          <div className="w-full flex flex-col items-center gap-5">
            <DarkroomDoorwayPolaroidVisual
              developProgress01={polaroidProgress}
              capturedPolaroidDataUrl={darkroomGroupPolaroidDataUrl}
              summary={summary}
            />
            {unsolvedStage === 'oxblood_stamp' ? (
              <div className="px-6 py-3 rounded-[8px] border-2 border-[#9B1C1C] bg-[#1A090B]/95 font-mono text-lg sm:text-xl font-bold tracking-[0.22em] text-[#9B1C1C] shadow-2xl">
                CASE CLOSED — UNSOLVED
              </div>
            ) : (
              <div className="text-xs font-mono text-[#D8C7A8] tracking-wider">
                SILVER-GELATIN PRINT EMERGING IN CRIMSON BATH...
              </div>
            )}
          </div>
        ) : null}

        {unsolvedStage === 'silent_teastall_hold' ? (
          <div className="w-full max-w-lg flex flex-col items-center gap-4">
            {/* 4 completely silent seconds holding on Minute-0 tea-stall photo brightening Keshav's face & panning to yellow Line 2 note */}
            <div className="w-full rounded-[12px] overflow-hidden border border-[#EFECE6]/16 bg-[#0E0E10] p-4 flex flex-col gap-3">
              <div
                style={{
                  filter: `brightness(${(0.55 + teaStallBrighten * 0.75).toFixed(2)})`,
                  transform: reducedMotion
                    ? undefined
                    : `translateY(${teaStallBrighten ? '-6px' : '0px'})`,
                }}
                className="transition-all duration-[3600ms] ease-out"
              >
                <SolvedCallbackVisual
                  beatId="tea_stall_inverted"
                  minute0PhotoDataUrl={minute0PhotoDataUrl}
                />
              </div>
              <div className="rounded-[8px] bg-[#E6CA63] text-[#141417] px-4 py-2.5 text-left font-mono text-xs">
                <div className="font-bold">YELLOW STICKY NOTE · ROTARY BASE</div>
                <div>
                  Line 2 dead since &apos;98 — only rings from ground-floor intercom box.
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {unsolvedStage === 'fade_complete' ? (
          <div className="w-full max-w-md flex flex-col items-center gap-5 py-6">
            <div className="px-5 py-2.5 rounded-[8px] border border-[#9B1C1C]/75 font-mono text-sm tracking-[0.22em] text-[#9B1C1C]">
              CASE CLOSED — UNSOLVED
            </div>
            <p className="text-xs text-[#9FB3A8] font-mono leading-relaxed">
              {verdict.summary}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onInspectRoom}
                className="min-h-[44px] px-4 rounded-[10px] bg-[#141417] border border-[#EFECE6]/16 text-xs text-[#D8C7A8] hover:text-[#EFECE6]"
              >
                Reopen Room 13
              </button>
              {onReturnToLobby ? (
                <button
                  type="button"
                  onClick={onReturnToLobby}
                  className="min-h-[44px] px-5 rounded-[10px] bg-[#EFECE6]/12 border border-[#EFECE6]/20 text-xs font-medium text-[#EFECE6] hover:bg-[#EFECE6]/20"
                >
                  Return to Lobby
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Quiet accessibility control to skip directly to final dossier card */}
        {unsolvedStage !== 'fade_complete' ? (
          <button
            type="button"
            onClick={() => setUnsolvedStage('fade_complete')}
            className="min-h-[44px] px-3 text-[11px] font-mono text-[#9FB3A8]/65 hover:text-[#EFECE6]"
          >
            Skip Sequence
          </button>
        ) : null}
      </div>
    </div>
  );
};
