import React, { useState } from 'react';
import { ArrowRight, Dices, Sparkles, UserCheck } from 'lucide-react';
import {
  DISPLAY_NAME_MAX_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from '../shared/constants.ts';
import type { AvatarConfig, StudioGameId } from '../shared/protocol.ts';
import {
  AVATAR_ACCESSORY_STYLES,
  AVATAR_EYE_STYLES,
  AVATAR_MOUTH_STYLES,
  AVATAR_TONES,
  Avatar,
  randomizeAvatarConfig,
} from '../ui/Avatar.tsx';
import { Button, Sheet } from '../ui/primitives.tsx';

export interface EntryScreenProps {
  readonly displayName: string;
  readonly avatar: AvatarConfig;
  readonly initialRoomCode?: string;
  readonly selectedGame: StudioGameId;
  readonly connected: boolean;
  readonly onUpdateProfile: (nextName: string, nextAvatar: AvatarConfig) => void;
  readonly onCreateRoom: (name: string, game: StudioGameId, avatar: AvatarConfig) => void;
  readonly onQuickPlay: (name: string, game: StudioGameId, avatar: AvatarConfig) => void;
  readonly onJoinRoom: (roomCode: string, name: string, avatar: AvatarConfig) => void;
}

const VALID_CODE_CHARS = new Set(ROOM_CODE_ALPHABET.split(''));

/**
 * Extracts a clean 6-character unambiguous room code from direct typing or a pasted invite URL.
 */
export function sanitizeRoomCodeInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('room=')) {
    try {
      const url = new URL(
        trimmed.startsWith('http') ? trimmed : `https://studio.local/${trimmed}`
      );
      const param = url.searchParams.get('room');
      if (param) {
        return sanitizeRoomCodeInput(param);
      }
    } catch {
      // Fallback to character filtering below
    }
  }

  let out = '';
  const upper = trimmed.toUpperCase();
  for (let i = 0; i < upper.length && out.length < ROOM_CODE_LENGTH; i++) {
    if (VALID_CODE_CHARS.has(upper[i])) {
      out += upper[i];
    }
  }
  return out;
}

export const EntryScreen: React.FC<EntryScreenProps> = ({
  displayName,
  avatar,
  initialRoomCode = '',
  selectedGame,
  connected,
  onUpdateProfile,
  onCreateRoom,
  onQuickPlay,
  onJoinRoom,
}) => {
  const [nameInput, setNameInput] = useState(displayName);
  const [draftAvatar, setDraftAvatar] = useState<AvatarConfig>(avatar);
  const [roomCodeInput, setRoomCodeInput] = useState(() =>
    sanitizeRoomCodeInput(initialRoomCode)
  );
  const [avatarSheetOpen, setAvatarSheetOpen] = useState(false);

  const cleanName = nameInput.trim();
  const isNameValid =
    cleanName.length >= 1 && cleanName.length <= DISPLAY_NAME_MAX_LENGTH;

  const handleSaveAvatar = (nextAvatar: AvatarConfig) => {
    setDraftAvatar(nextAvatar);
    if (isNameValid) {
      onUpdateProfile(cleanName, nextAvatar);
    }
  };

  return (
    <section
      aria-label="Studio Entry"
      className="w-full max-w-xl mx-auto rounded-[26px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 sm:p-8 flex flex-col items-center text-center gap-6"
    >
      {/* Tactile circular SVG avatar button opening customization sheet */}
      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => setAvatarSheetOpen(true)}
          aria-label="Customize studio avatar"
          className="group relative rounded-full p-1 transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--studio-blue)]"
        >
          <Avatar config={draftAvatar} size={84} />
          <span className="mt-2 block text-xs font-medium text-[var(--studio-blue)] group-hover:underline">
            Customize Avatar
          </span>
        </button>
      </div>

      {/* Editorial headline */}
      <div className="max-w-md">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)] text-balance">
          Enter the Studio
        </h1>
        <p className="text-sm text-[var(--studio-ink-2)] mt-1.5">
          Choose your studio handle, host a private room, or jump directly into a live session.
        </p>
      </div>

      {/* Single-line sanitized name input (1-16 chars) */}
      <div className="w-full flex flex-col gap-1.5 text-left">
        <div className="flex items-center justify-between text-xs">
          <label
            htmlFor="studio-entry-name"
            className="font-medium text-[var(--studio-ink-2)]"
          >
            Display Name
          </label>
          <span className="font-mono tabular-nums text-[var(--studio-ink-2)]">
            {Array.from(cleanName).length}/{DISPLAY_NAME_MAX_LENGTH}
          </span>
        </div>
        <input
          id="studio-entry-name"
          type="text"
          value={nameInput}
          maxLength={DISPLAY_NAME_MAX_LENGTH}
          onChange={(e) => setNameInput(e.target.value)}
          onBlur={() => {
            if (isNameValid) {
              onUpdateProfile(cleanName, draftAvatar);
            }
          }}
          placeholder="Your studio name"
          className="h-12 w-full px-4 rounded-[12px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] text-base font-medium text-[var(--studio-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--studio-blue)]"
        />
      </div>

      {/* Primary actions: Solid monochrome Create Room & Quick-Play */}
      <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Button
          variant="filled"
          size="lg"
          disabled={!connected || !isNameValid}
          onClick={() => onCreateRoom(cleanName, selectedGame, draftAvatar)}
          className="w-full rounded-full"
        >
          <span>Create Room</span>
          <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
        </Button>

        <Button
          variant="tinted"
          size="lg"
          disabled={!connected || !isNameValid}
          onClick={() => onQuickPlay(cleanName, selectedGame, draftAvatar)}
          className="w-full rounded-full"
        >
          <Sparkles className="w-4 h-4" strokeWidth={1.75} />
          <span>Quick-Play</span>
        </Button>
      </div>

      {/* 6-character unambiguous room-code input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (
            connected &&
            isNameValid &&
            roomCodeInput.length === ROOM_CODE_LENGTH
          ) {
            onJoinRoom(roomCodeInput, cleanName, draftAvatar);
          }
        }}
        className="w-full pt-4 border-t border-[var(--studio-hairline)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <div className="flex-1 relative">
          <label htmlFor="studio-entry-code" className="sr-only">
            6-Character Room Code
          </label>
          <input
            id="studio-entry-code"
            type="text"
            value={roomCodeInput}
            maxLength={ROOM_CODE_LENGTH}
            onChange={(e) =>
              setRoomCodeInput(sanitizeRoomCodeInput(e.target.value))
            }
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text');
              if (pasted) {
                e.preventDefault();
                setRoomCodeInput(sanitizeRoomCodeInput(pasted));
              }
            }}
            placeholder="ENTER 6-CHAR CODE"
            className="h-11 w-full px-4 rounded-[12px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] text-sm font-mono uppercase tracking-[0.14em] tabular-nums text-[var(--studio-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--studio-blue)]"
          />
        </div>
        <Button
          type="submit"
          variant="tinted"
          disabled={
            !connected ||
            !isNameValid ||
            roomCodeInput.length !== ROOM_CODE_LENGTH
          }
        >
          <UserCheck className="w-4 h-4" strokeWidth={1.75} />
          <span>Join with Code</span>
        </Button>
      </form>

      {/* Avatar Customization Sheet */}
      <Sheet
        open={avatarSheetOpen}
        onClose={() => setAvatarSheetOpen(false)}
        title="Customize Studio Avatar"
        subtitle="Saved locally and synced across your rooms."
      >
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between bg-[var(--studio-canvas)] rounded-[18px] p-4 border border-[var(--studio-hairline)]">
            <div className="flex items-center gap-3.5">
              <Avatar config={draftAvatar} size={64} />
              <div className="text-left">
                <div className="text-sm font-semibold text-[var(--studio-ink)]">
                  {cleanName || 'Player'}
                </div>
                <div className="text-xs text-[var(--studio-ink-2)]">
                  {AVATAR_TONES[draftAvatar.tone % AVATAR_TONES.length]?.label} ·{' '}
                  {AVATAR_ACCESSORY_STYLES[draftAvatar.accessory % AVATAR_ACCESSORY_STYLES.length]}
                </div>
              </div>
            </div>
            <Button
              variant="tinted"
              size="sm"
              onClick={() => handleSaveAvatar(randomizeAvatarConfig())}
            >
              <Dices className="w-4 h-4" strokeWidth={1.75} />
              <span>Randomize</span>
            </Button>
          </div>

          {/* Tone palette */}
          <div className="flex flex-col gap-2 text-left">
            <span className="text-xs font-medium text-[var(--studio-ink-2)]">
              Studio Tone
            </span>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {AVATAR_TONES.map((tone, idx) => {
                const selected = draftAvatar.tone === idx;
                return (
                  <button
                    key={tone.label}
                    type="button"
                    aria-label={tone.label}
                    aria-pressed={selected}
                    onClick={() =>
                      handleSaveAvatar({ ...draftAvatar, tone: idx })
                    }
                    className={`h-10 rounded-[10px] border transition-transform duration-120 active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-[var(--studio-blue)] ${
                      selected
                        ? 'ring-2 ring-[var(--studio-blue)] border-transparent'
                        : 'border-[var(--studio-hairline)]'
                    }`}
                    style={{ backgroundColor: tone.bg }}
                  />
                );
              })}
            </div>
          </div>

          {/* Eyes */}
          <div className="flex flex-col gap-2 text-left">
            <span className="text-xs font-medium text-[var(--studio-ink-2)]">
              Eyes
            </span>
            <div className="flex flex-wrap gap-2">
              {AVATAR_EYE_STYLES.map((label, idx) => (
                <Button
                  key={label}
                  size="sm"
                  variant={draftAvatar.eyes === idx ? 'filled' : 'tinted'}
                  onClick={() =>
                    handleSaveAvatar({ ...draftAvatar, eyes: idx })
                  }
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          {/* Mouth */}
          <div className="flex flex-col gap-2 text-left">
            <span className="text-xs font-medium text-[var(--studio-ink-2)]">
              Expression
            </span>
            <div className="flex flex-wrap gap-2">
              {AVATAR_MOUTH_STYLES.map((label, idx) => (
                <Button
                  key={label}
                  size="sm"
                  variant={draftAvatar.mouth === idx ? 'filled' : 'tinted'}
                  onClick={() =>
                    handleSaveAvatar({ ...draftAvatar, mouth: idx })
                  }
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          {/* Accessory */}
          <div className="flex flex-col gap-2 text-left">
            <span className="text-xs font-medium text-[var(--studio-ink-2)]">
              Accessory
            </span>
            <div className="flex flex-wrap gap-2">
              {AVATAR_ACCESSORY_STYLES.map((label, idx) => (
                <Button
                  key={label}
                  size="sm"
                  variant={draftAvatar.accessory === idx ? 'filled' : 'tinted'}
                  onClick={() =>
                    handleSaveAvatar({ ...draftAvatar, accessory: idx })
                  }
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              variant="filled"
              onClick={() => setAvatarSheetOpen(false)}
            >
              Done
            </Button>
          </div>
        </div>
      </Sheet>
    </section>
  );
};
