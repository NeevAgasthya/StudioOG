import React from 'react';
import type { AvatarConfig } from '../shared/protocol.ts';

export const AVATAR_TONES: readonly {
  readonly label: string;
  readonly bg: string;
  readonly fg: string;
  readonly accent: string;
}[] = [
  { label: 'Porcelain', bg: '#EAE6DF', fg: '#1D1D1F', accent: '#D0C9BE' },
  { label: 'Warm Sand', bg: '#E5CBB0', fg: '#1D1D1F', accent: '#CCA986' },
  { label: 'Amber Ochre', bg: '#C68E5F', fg: '#1D1D1F', accent: '#A87143' },
  { label: 'Rich Umber', bg: '#7D5135', fg: '#F5F5F7', accent: '#5E3B25' },
  { label: 'Espresso', bg: '#482F21', fg: '#F5F5F7', accent: '#332016' },
  { label: 'Studio Slate', bg: '#5E6B78', fg: '#F5F5F7', accent: '#47525D' },
  { label: 'Alpine Sage', bg: '#637E68', fg: '#F5F5F7', accent: '#4A614E' },
  { label: 'Cerulean Clay', bg: '#4E7896', fg: '#F5F5F7', accent: '#3A5C75' },
];

export const AVATAR_EYE_STYLES = [
  'Calm Dots',
  'Focused Arc',
  'Studio Wink',
  'Wide Crisp',
  'Relaxed Line',
] as const;

export const AVATAR_MOUTH_STYLES = [
  'Gentle Smile',
  'Calm Neutral',
  'Open Grin',
  'Subtle Smirk',
  'Whistle O',
] as const;

export const AVATAR_ACCESSORY_STYLES = [
  'None',
  'Round Frames',
  'Studio Visor',
  'Beanie Cap',
  'Headset Mic',
] as const;

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  tone: 0,
  eyes: 0,
  mouth: 0,
  accessory: 0,
};

export function randomizeAvatarConfig(): AvatarConfig {
  return {
    tone: Math.floor(Math.random() * AVATAR_TONES.length),
    eyes: Math.floor(Math.random() * AVATAR_EYE_STYLES.length),
    mouth: Math.floor(Math.random() * AVATAR_MOUTH_STYLES.length),
    accessory: Math.floor(Math.random() * AVATAR_ACCESSORY_STYLES.length),
  };
}

export interface AvatarProps {
  readonly config?: AvatarConfig;
  readonly size?: number;
  readonly speaking?: boolean;
  readonly className?: string;
  readonly label?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  config = DEFAULT_AVATAR_CONFIG,
  size = 44,
  speaking = false,
  className = '',
  label,
}) => {
  const tone = AVATAR_TONES[config.tone % AVATAR_TONES.length] ?? AVATAR_TONES[0];
  const eyesIdx = config.eyes % AVATAR_EYE_STYLES.length;
  const mouthIdx = config.mouth % AVATAR_MOUTH_STYLES.length;
  const accIdx = config.accessory % AVATAR_ACCESSORY_STYLES.length;

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full select-none shrink-0 ${
        speaking
          ? 'ring-2 ring-[#34C759] ring-offset-2 ring-offset-[var(--studio-surface)]'
          : ''
      } ${className}`}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
    >
      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        className="rounded-full overflow-hidden border border-[var(--studio-hairline)]"
        aria-hidden={label ? undefined : 'true'}
      >
        {/* Base circular background & subtle shoulder silhouette */}
        <rect width="64" height="64" fill={tone.bg} />
        <circle cx="32" cy="62" r="22" fill={tone.accent} />
        <circle cx="32" cy="30" r="16" fill={tone.bg} stroke={tone.accent} strokeWidth="1.5" />

        {/* Eyes */}
        {eyesIdx === 0 && (
          <g fill={tone.fg}>
            <circle cx="26" cy="28" r="2.2" />
            <circle cx="38" cy="28" r="2.2" />
          </g>
        )}
        {eyesIdx === 1 && (
          <g stroke={tone.fg} strokeWidth="2.2" strokeLinecap="round" fill="none">
            <path d="M23 28 Q26 25 29 28" />
            <path d="M35 28 Q38 25 41 28" />
          </g>
        )}
        {eyesIdx === 2 && (
          <g stroke={tone.fg} strokeWidth="2.2" strokeLinecap="round" fill="none">
            <circle cx="26" cy="28" r="2.2" fill={tone.fg} stroke="none" />
            <path d="M35 28 Q38 25 41 28" />
          </g>
        )}
        {eyesIdx === 3 && (
          <g>
            <circle cx="26" cy="28" r="3" fill={tone.fg} />
            <circle cx="38" cy="28" r="3" fill={tone.fg} />
            <circle cx="27" cy="27" r="1" fill={tone.bg} />
            <circle cx="39" cy="27" r="1" fill={tone.bg} />
          </g>
        )}
        {eyesIdx === 4 && (
          <g stroke={tone.fg} strokeWidth="2.2" strokeLinecap="round">
            <line x1="23" y1="28" x2="29" y2="28" />
            <line x1="35" y1="28" x2="41" y2="28" />
          </g>
        )}

        {/* Mouth */}
        {mouthIdx === 0 && (
          <path
            d="M27 36 Q32 40 37 36"
            stroke={tone.fg}
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
        )}
        {mouthIdx === 1 && (
          <line
            x1="28"
            y1="37"
            x2="36"
            y2="37"
            stroke={tone.fg}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        )}
        {mouthIdx === 2 && (
          <path
            d="M26 35 Q32 42 38 35 Z"
            fill={tone.fg}
          />
        )}
        {mouthIdx === 3 && (
          <path
            d="M28 37 Q34 38 38 34"
            stroke={tone.fg}
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
        )}
        {mouthIdx === 4 && (
          <circle cx="32" cy="37" r="2.5" fill={tone.fg} />
        )}

        {/* Accessories */}
        {accIdx === 1 && (
          <g stroke={tone.fg} strokeWidth="1.8" fill="none">
            <circle cx="26" cy="28" r="5" />
            <circle cx="38" cy="28" r="5" />
            <line x1="31" y1="28" x2="33" y2="28" />
          </g>
        )}
        {accIdx === 2 && (
          <rect
            x="20"
            y="24"
            width="24"
            height="7"
            rx="3.5"
            fill={tone.fg}
            fillOpacity="0.82"
          />
        )}
        {accIdx === 3 && (
          <path
            d="M17 23 Q32 10 47 23 Z"
            fill={tone.fg}
          />
        )}
        {accIdx === 4 && (
          <g stroke={tone.fg} strokeWidth="2" fill="none">
            <path d="M16 30 A16 16 0 0 1 48 30" />
            <rect x="14" y="27" width="4" height="7" rx="2" fill={tone.fg} />
            <path d="M16 34 Q22 40 28 39" strokeWidth="1.6" />
          </g>
        )}
      </svg>
    </div>
  );
};
