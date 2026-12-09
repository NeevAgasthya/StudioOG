import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  LogOut,
  MoreHorizontal,
  Palette,
  Play,
  Send,
  ShieldCheck,
  UserMinus,
  Vote,
  XCircle,
} from 'lucide-react';
import {
  BUREAU_MAX_PLAYERS,
  BUREAU_MIN_PLAYERS,
  CHAT_MESSAGE_MAX_LENGTH,
  SKETCH_MAX_PLAYERS,
  SKETCH_MIN_PLAYERS,
  TRACK_MAX_PLAYERS,
  TRACK_MIN_PLAYERS,
} from '../shared/constants.ts';
import {
  type BureauRoleAssignmentMode,
  type BureauRules,
  type BureauVoiceMode,
  type CustomWordsMode,
  DEFAULT_BUREAU_RULES,
  type RoomSnapshot,
  type SketchMode,
  type SketchRules,
  type StudioGameId,
  type TrackMultiplayerMode,
  type TrackRules,
} from '../shared/protocol.ts';
import { TrackCarousel } from './TrackCarousel.tsx';
import { triggerHaptic } from '../services/haptics.ts';
import {
  PROBE_CHECK_SPECS,
  type ProbeCheckId,
  type ProbeCheckResult,
  runDisposableProbeCheck,
} from '../services/probeChecks.ts';
import { soundFx } from '../services/soundFx.ts';
import { Avatar } from '../ui/Avatar.tsx';
import {
  Button,
  GroupedList,
  GroupedRow,
  Popover,
  SegmentedControl,
  Slider,
  Toggle,
} from '../ui/primitives.tsx';

export interface LobbyProps {
  readonly room: RoomSnapshot;
  readonly selfPlayerId: string;
  readonly estimatedServerTimeMs: number;
  readonly connected: boolean;
  readonly onLeaveRoom: () => void;
  readonly onSetReady: (ready: boolean) => void;
  readonly onSelectGame: (game: StudioGameId) => void;
  readonly onUpdateRules: (rules: {
    sketchRules?: Partial<SketchRules>;
    trackRules?: Partial<TrackRules>;
    bureauRules?: Partial<BureauRules>;
  }) => void;
  readonly onStartOrCancelCountdown: (action: 'start' | 'cancel') => void;
  readonly onModeratePlayer: (
    action: 'kick' | 'ban' | 'promote' | 'votekick',
    targetPlayerId: string
  ) => void;
  readonly onSendChat: (text: string) => void;
  readonly onOpenGarage?: () => void;
  readonly onOpenTrackEditor?: () => void;
  readonly onOpenBureauWardrobe?: () => void;
}

export const Lobby: React.FC<LobbyProps> = ({
  room,
  selfPlayerId,
  estimatedServerTimeMs,
  connected,
  onLeaveRoom,
  onSetReady,
  onSelectGame,
  onUpdateRules,
  onStartOrCancelCountdown,
  onModeratePlayer,
  onSendChat,
  onOpenGarage,
  onOpenTrackEditor,
  onOpenBureauWardrobe,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [urlRevealed, setUrlRevealed] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [customWordsDraft, setCustomWordsDraft] = useState(() =>
    room.sketchRules.customWords.join(', ')
  );
  const [trk1Draft, setTrk1Draft] = useState(() =>
    room.trackRules.trackId.startsWith('TRK1-') ? room.trackRules.trackId : ''
  );
  const [countdownSecLeft, setCountdownSecLeft] = useState<number | null>(null);
  const lastPlayedTickRef = useRef<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [probeResults, setProbeResults] = useState<
    Record<ProbeCheckId, ProbeCheckResult>
  >(() => {
    const initial = {} as Record<ProbeCheckId, ProbeCheckResult>;
    for (const spec of PROBE_CHECK_SPECS) {
      initial[spec.id] = {
        id: spec.id,
        status: 'idle',
        expected: spec.expected,
        observed: 'Not run',
        durationMs: null,
      };
    }
    return initial;
  });
  const [runningAllProbes, setRunningAllProbes] = useState(false);

  const isHost = room.hostId === selfPlayerId;
  const selfPlayer = room.players.find((p) => p.playerId === selfPlayerId);

  // Sync 3-2-1 start countdown display & procedural tones
  useEffect(() => {
    if (room.phase !== 'COUNTDOWN' || !room.countdownEndsAtMs) {
      setCountdownSecLeft(null);
      lastPlayedTickRef.current = null;
      return;
    }

    const baseServerMs = estimatedServerTimeMs;
    const basePerfMs = performance.now();

    const updateTick = () => {
      const currentServerMs = baseServerMs + (performance.now() - basePerfMs);
      const remainingMs = Math.max(0, room.countdownEndsAtMs! - currentServerMs);
      const sec = Math.ceil(remainingMs / 1000);
      setCountdownSecLeft(sec);

      if (sec > 0 && sec <= 3 && lastPlayedTickRef.current !== sec) {
        lastPlayedTickRef.current = sec;
        triggerHaptic('tap');
        soundFx.playCountdownTick(false);
      } else if (sec === 0 && lastPlayedTickRef.current !== 0) {
        lastPlayedTickRef.current = 0;
        triggerHaptic('success');
        soundFx.playCountdownTick(true);
      }
    };

    updateTick();
    const interval = setInterval(updateTick, 80);
    return () => clearInterval(interval);
  }, [room.phase, room.countdownEndsAtMs, estimatedServerTimeMs]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room.chatHistory.length]);

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${room.roomCode}`
      : `https://studio.local/?room=${room.roomCode}`;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.roomCode);
      triggerHaptic('success');
      soundFx.playCopySuccess();
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      triggerHaptic('success');
      soundFx.playCopySuccess();
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleRunSingleProbe = async (id: ProbeCheckId) => {
    setProbeResults((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        status: 'running',
        observed: 'Running on disposable probe socket...',
      },
    }));
    const result = await runDisposableProbeCheck(id);
    setProbeResults((prev) => ({
      ...prev,
      [id]: result,
    }));
  };

  const handleRunAllProbes = async () => {
    if (runningAllProbes) return;
    setRunningAllProbes(true);
    for (const spec of PROBE_CHECK_SPECS) {
      await handleRunSingleProbe(spec.id);
    }
    setRunningAllProbes(false);
  };

  const connectedPlayersCount = room.players.filter((p) => p.connected).length;
  const bureauRules = room.bureauRules ?? DEFAULT_BUREAU_RULES;
  const maxCap =
    room.selectedGame === 'sketch'
      ? room.sketchRules.maxPlayers
      : room.selectedGame === 'bureau'
        ? bureauRules.maxPlayers
        : room.trackRules.maxPlayers;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Invite Bar, Grouped Inset Player Roster, Live Chat & Protocol Checks */}
      <div className="lg:col-span-5 flex flex-col gap-6">
        {/* Invite Card with Streamer-Safe Blurred Invite URL */}
        <section
          aria-label="Room Invite Controls"
          className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-[var(--studio-ink-2)]">
                Studio Room Code
              </div>
              <div className="text-2xl font-semibold font-mono tracking-wider tabular-nums text-[var(--studio-ink)] mt-0.5">
                {room.roomCode}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="tinted"
                size="sm"
                onClick={handleCopyCode}
                aria-label="Copy 6-character room code"
              >
                {copiedCode ? (
                  <>
                    <Check
                      className="w-3.5 h-3.5 text-[#34C759]"
                      strokeWidth={1.75}
                    />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Copy Code</span>
                  </>
                )}
              </Button>

              <Button
                variant="plain"
                size="sm"
                onClick={onLeaveRoom}
                aria-label="Leave room"
              >
                <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Leave</span>
              </Button>
            </div>
          </div>

          {/* Streamer-safe invite URL blurred until hover, focus, or tap */}
          <div className="flex items-center justify-between gap-2 rounded-[12px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] px-3.5 py-2">
            <button
              type="button"
              onClick={() => setUrlRevealed((r) => !r)}
              onFocus={() => setUrlRevealed(true)}
              onBlur={() => setUrlRevealed(false)}
              aria-label="Reveal invite link"
              className="group flex-1 min-w-0 text-left flex items-center gap-2 focus-visible:outline-none"
            >
              <Eye
                className="w-3.5 h-3.5 text-[var(--studio-ink-2)] shrink-0"
                strokeWidth={1.75}
              />
              <span
                className={`text-xs font-mono truncate transition-[filter] duration-150 ${
                  urlRevealed
                    ? 'blur-none'
                    : 'blur-[5px] group-hover:blur-none group-focus-visible:blur-none'
                }`}
              >
                {inviteUrl}
              </span>
            </button>

            <Button
              variant="tinted"
              size="sm"
              onClick={handleCopyLink}
              aria-label="Copy invite link"
            >
              {copiedLink ? (
                <>
                  <Check
                    className="w-3.5 h-3.5 text-[#34C759]"
                    strokeWidth={1.75}
                  />
                  <span>Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Copy Link</span>
                </>
              )}
            </Button>
          </div>
        </section>

        {/* Grouped Inset Player Roster */}
        <GroupedList
          title={`Players (${room.players.length} / ${maxCap})`}
          footer={
            connectedPlayersCount >= 3
              ? 'Guests can initiate a 20-second majority votekick if needed.'
              : room.selectedGame === 'track'
                ? 'Track supports solo (1P) or multiplayer (up to 8P) starts.'
                : room.selectedGame === 'bureau'
                  ? 'Bureau 13 supports 1–8 detectives (1–3P unlocks shared tools automatically).'
                  : 'Sketch requires at least 2 connected players (up to 12P).'
          }
        >
          {room.players.map((player) => {
            const isMe = player.playerId === selfPlayerId;
            const activeVk = room.activeVotekicks.find(
              (vk) => vk.targetPlayerId === player.playerId
            );
            const hasVoted = activeVk?.voterIds.includes(selfPlayerId) ?? false;

            return (
              <div
                key={player.playerId}
                className="px-5 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    config={player.avatar}
                    size={38}
                    speaking={player.voiceSpeaking}
                    label={`${player.displayName} avatar`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-[var(--studio-ink)]">
                      <span className="truncate">{player.displayName}</span>
                      {room.selectedGame === 'track' &&
                      player.avatar.carPaintHex ? (
                        <span
                          title={`F1 Livery ${player.avatar.carPaintHex}`}
                          aria-label={`F1 paint ${player.avatar.carPaintHex}`}
                          className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                          style={{ backgroundColor: player.avatar.carPaintHex }}
                        />
                      ) : null}
                      {isMe ? (
                        <span className="text-xs text-[var(--studio-ink-2)]">
                          (You)
                        </span>
                      ) : null}
                      {player.isHost ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--studio-blue)]">
                          <Crown className="w-3.5 h-3.5" strokeWidth={1.75} />
                          <span>Host</span>
                        </span>
                      ) : null}
                    </div>

                    <div className="text-xs text-[var(--studio-ink-2)] flex items-center gap-1.5">
                      <span>
                        {!player.connected
                          ? player.inGracePeriod
                            ? 'Reconnecting (30s grace)'
                            : 'Offline'
                          : player.isSpectator
                            ? 'Spectating'
                            : player.ready
                              ? 'Ready'
                              : 'Not ready'}
                      </span>
                      {activeVk ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#FF9500] font-medium tabular-nums">
                            Votekick {activeVk.voterIds.length}/
                            {activeVk.requiredVotes}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Right Controls: Self Ready Toggle, Host Kick/Ban/Promote Popover, Guest Votekick */}
                <div className="flex items-center gap-2 shrink-0">
                  {isMe ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[var(--studio-ink-2)]">
                        Ready
                      </span>
                      <Toggle
                        checked={player.ready}
                        onChange={(next) => onSetReady(next)}
                        label="Toggle ready status"
                      />
                    </div>
                  ) : isHost ? (
                    <Popover
                      triggerLabel={`Moderate ${player.displayName}`}
                      triggerContent={
                        <MoreHorizontal className="w-4 h-4" strokeWidth={1.75} />
                      }
                    >
                      {(close) => (
                        <div className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onModeratePlayer('promote', player.playerId);
                              close();
                            }}
                            className="w-full px-3 py-2 text-left text-xs font-medium rounded-[10px] text-[var(--studio-ink)] hover:bg-[var(--studio-secondary)] flex items-center gap-2"
                          >
                            <Crown className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Promote to Host</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onModeratePlayer('kick', player.playerId);
                              close();
                            }}
                            className="w-full px-3 py-2 text-left text-xs font-medium rounded-[10px] text-[#FF9500] hover:bg-[var(--studio-secondary)] flex items-center gap-2"
                          >
                            <UserMinus
                              className="w-3.5 h-3.5"
                              strokeWidth={1.75}
                            />
                            <span>Kick from Room</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onModeratePlayer('ban', player.playerId);
                              close();
                            }}
                            className="w-full px-3 py-2 text-left text-xs font-medium rounded-[10px] text-[#FF3B30] hover:bg-[var(--studio-secondary)] flex items-center gap-2"
                          >
                            <Ban className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Ban Player ID</span>
                          </button>
                        </div>
                      )}
                    </Popover>
                  ) : !player.isHost && connectedPlayersCount >= 3 ? (
                    <Button
                      variant="tinted"
                      size="sm"
                      disabled={hasVoted}
                      onClick={() =>
                        onModeratePlayer('votekick', player.playerId)
                      }
                    >
                      <Vote className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>{hasVoted ? 'Voted' : 'Votekick'}</span>
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </GroupedList>

        {/* Live Room Chat */}
        <section
          aria-label="Room Chat"
          className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] flex flex-col min-h-[320px]"
        >
          <div className="px-5 py-3.5 border-b border-[var(--studio-hairline)] flex items-center justify-between">
            <h3 className="text-sm font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
              Room Chat
            </h3>
            <span className="text-xs text-[var(--studio-ink-2)] tabular-nums">
              Max {CHAT_MESSAGE_MAX_LENGTH} chars · 3 msgs / 2s
            </span>
          </div>

          <div className="flex-1 p-5 overflow-y-auto max-h-[260px] flex flex-col gap-2.5">
            {room.chatHistory.length === 0 ? (
              <p className="text-xs text-[var(--studio-ink-2)] m-auto text-center">
                No messages yet. Say hello to the room.
              </p>
            ) : (
              room.chatHistory.map((msg) => (
                <div key={msg.id} className="text-sm flex flex-col gap-0.5">
                  <div className="flex items-baseline gap-2 text-xs text-[var(--studio-ink-2)]">
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {msg.displayName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {new Date(msg.serverTimeMs).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-[var(--studio-ink)] break-words">
                    {msg.text}
                  </p>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatInput.trim() || !connected) return;
              onSendChat(chatInput);
              setChatInput('');
            }}
            className="p-3.5 border-t border-[var(--studio-hairline)] flex items-center gap-2"
          >
            <label htmlFor="lobby-chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="lobby-chat-input"
              type="text"
              value={chatInput}
              disabled={!connected}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Write a message..."
              className="h-10 flex-1 min-w-0 px-3 rounded-[10px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] text-sm text-[var(--studio-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--studio-blue)]"
            />
            <span className="text-xs text-[var(--studio-ink-2)] tabular-nums shrink-0">
              {Array.from(chatInput).length}/{CHAT_MESSAGE_MAX_LENGTH}
            </span>
            <Button
              type="submit"
              size="sm"
              disabled={!connected || chatInput.trim().length === 0}
            >
              <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Send</span>
            </Button>
          </form>
        </section>
      </div>

      {/* Right Column: iOS Settings-Style Grouped Game Rules, Start Countdown & Protocol Checks */}
      <div className="lg:col-span-7 flex flex-col gap-6">
        {/* Active Countdown or In-Game Banner */}
        {room.phase === 'IN_GAME' ? (
          <section className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-[#34C759]">
                Match Live ·{' '}
                {room.selectedGame === 'sketch'
                  ? 'Sketch Studio'
                  : room.selectedGame === 'bureau'
                    ? 'Bureau 13 · Case 01'
                    : 'Track Architecture'}
              </div>
              <h2 className="text-xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)] mt-0.5">
                {selfPlayer?.isSpectator
                  ? 'Joined as Live Spectator'
                  : 'Session Active'}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--studio-ink-2)] mt-1">
                {room.selectedGame === 'sketch'
                  ? `Playing ${room.sketchRules.mode} mode (${room.sketchRules.rounds} rounds, ${room.sketchRules.drawTimeSec}s draw time).`
                  : room.selectedGame === 'bureau'
                    ? `Investigating Case 01 (${bureauRules.sessionMinutes} min night clock · 04:10 AM deadline).`
                    : `Racing ${room.trackRules.mode} on ${room.trackRules.trackId} (${room.trackRules.laps} laps).`}
              </p>
            </div>
            {isHost ? (
              <Button
                variant="tinted"
                onClick={() => onStartOrCancelCountdown('cancel')}
              >
                Return to Lobby
              </Button>
            ) : null}
          </section>
        ) : null}

        {/* Game Switcher & Rules Panel */}
        <GroupedList
          title={
            isHost
              ? 'Host Match Configuration'
              : 'Live Match Rules (Read-Only Guest View)'
          }
        >
          <GroupedRow
            label="Selected Game"
            description="Track (1–8P), Bureau 13 (1–8P), or Sketch (2–12P)."
            right={
              <SegmentedControl<StudioGameId>
                ariaLabel="Selected game"
                size="sm"
                options={[
                  {
                    value: 'track',
                    label: 'Track (1–8P)',
                    disabled:
                      !isHost || room.players.length > TRACK_MAX_PLAYERS,
                  },
                  {
                    value: 'bureau',
                    label: 'Bureau 13 (1–8P)',
                    disabled:
                      !isHost || room.players.length > BUREAU_MAX_PLAYERS,
                  },
                  {
                    value: 'sketch',
                    label: 'Sketch (2–12P)',
                    disabled: !isHost,
                  },
                ]}
                value={room.selectedGame}
                onChange={(game) => onSelectGame(game)}
              />
            }
          />
          {onOpenBureauWardrobe && room.selectedGame === 'bureau' ? (
            <GroupedRow
              label="Detective 3D Wardrobe"
              description="Customize your 3D detective outfit, hairstyle, role badge, and forensic hand instrument. Syncs live to all room peers."
              right={
                <Button
                  variant="tinted"
                  size="sm"
                  onClick={() => {
                    soundFx.playUiClick();
                    onOpenBureauWardrobe();
                  }}
                >
                  <Palette className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Customize Detective</span>
                </Button>
              }
            />
          ) : null}

          {room.selectedGame === 'sketch' ? (
            <>
              <GroupedRow
                label="Game Mode"
                description="Classic hints, Hidden underscores, Combo mashups, Blind Ink, or 30s Speed Blitz (×1.5 pts)."
                right={
                  <SegmentedControl<SketchMode>
                    ariaLabel="Sketch game mode"
                    size="sm"
                    options={[
                      { value: 'CLASSIC', label: 'Classic', disabled: !isHost },
                      { value: 'HIDDEN', label: 'Hidden', disabled: !isHost },
                      { value: 'COMBO', label: 'Combo', disabled: !isHost },
                      { value: 'BLIND_INK', label: 'Blind', disabled: !isHost },
                      { value: 'SPEED_BLITZ', label: 'Blitz', disabled: !isHost },
                    ]}
                    value={room.sketchRules.mode}
                    onChange={(mode) =>
                      onUpdateRules({
                        sketchRules: {
                          mode,
                          ...(mode === 'SPEED_BLITZ' ? { drawTimeSec: 30 } : {}),
                        },
                      })
                    }
                  />
                }
              />

              <div className="px-5 py-3.5">
                <Slider
                  label="Rounds"
                  value={room.sketchRules.rounds}
                  min={1}
                  max={10}
                  disabled={!isHost}
                  onChange={(rounds) =>
                    onUpdateRules({ sketchRules: { rounds } })
                  }
                />
              </div>

              <div className="px-5 py-3.5">
                <Slider
                  label="Draw Time"
                  value={room.sketchRules.drawTimeSec}
                  min={15}
                  max={240}
                  step={5}
                  unit=" s"
                  disabled={!isHost || room.sketchRules.mode === 'SPEED_BLITZ'}
                  onChange={(drawTimeSec) =>
                    onUpdateRules({ sketchRules: { drawTimeSec } })
                  }
                />
              </div>

              <div className="px-5 py-3.5">
                <Slider
                  label="Max Players"
                  value={room.sketchRules.maxPlayers}
                  min={Math.max(SKETCH_MIN_PLAYERS, room.players.length)}
                  max={SKETCH_MAX_PLAYERS}
                  disabled={!isHost}
                  onChange={(maxPlayers) =>
                    onUpdateRules({ sketchRules: { maxPlayers } })
                  }
                />
              </div>

              <GroupedRow
                label="Custom Words"
                description="Mix custom prompts with the 400+ studio pack or play custom words exclusively."
                right={
                  <SegmentedControl<CustomWordsMode>
                    ariaLabel="Custom words mode"
                    size="sm"
                    options={[
                      { value: 'OFF', label: 'Off', disabled: !isHost },
                      { value: 'MIX', label: 'Mix', disabled: !isHost },
                      {
                        value: 'CUSTOM_ONLY',
                        label: 'Custom Only',
                        disabled: !isHost,
                      },
                    ]}
                    value={room.sketchRules.customWordsMode}
                    onChange={(customWordsMode) =>
                      onUpdateRules({ sketchRules: { customWordsMode } })
                    }
                  />
                }
              />

              {room.sketchRules.customWordsMode !== 'OFF' ? (
                <div className="px-5 py-3.5 flex flex-col gap-2">
                  <label
                    htmlFor="custom-words-input"
                    className="text-xs font-medium text-[var(--studio-ink-2)]"
                  >
                    Custom Word List (comma-separated, up to 20 chars each)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="custom-words-input"
                      type="text"
                      disabled={!isHost}
                      value={customWordsDraft}
                      onChange={(e) => setCustomWordsDraft(e.target.value)}
                      placeholder="espresso, synthesizer, lighthouse"
                      className="h-10 flex-1 px-3 rounded-[10px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] text-xs text-[var(--studio-ink)] disabled:opacity-50"
                    />
                    {isHost ? (
                      <Button
                        size="sm"
                        variant="tinted"
                        onClick={() => {
                          const parsedWords = customWordsDraft
                            .split(',')
                            .map((w) => w.trim().slice(0, 20))
                            .filter(Boolean)
                            .slice(0, 60);
                          onUpdateRules({
                            sketchRules: { customWords: parsedWords },
                          });
                        }}
                      >
                        Apply
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </>
          ) : room.selectedGame === 'bureau' ? (
            <>
              <GroupedRow
                label="Case Timer (04:10 AM)"
                description="Real-time countdown until the 04:10 AM Express exposes Case 01. Field travel deducts 12–18 in-game minutes."
                right={
                  <SegmentedControl<'25' | '35' | '45'>
                    ariaLabel="Bureau 13 case timer minutes"
                    size="sm"
                    options={[
                      { value: '25', label: '25 Min', disabled: !isHost },
                      { value: '35', label: '35 Min', disabled: !isHost },
                      { value: '45', label: '45 Min', disabled: !isHost },
                    ]}
                    value={String(bureauRules.sessionMinutes) as '25' | '35' | '45'}
                    onChange={(val) =>
                      onUpdateRules({
                        bureauRules: {
                          sessionMinutes:
                            val === '25' ? 25 : val === '45' ? 45 : 35,
                        },
                      })
                    }
                  />
                }
              />

              <GroupedRow
                label="Voice Mode"
                description="Spatial + Radio switches cross-location teammates to VHF Dispatch CH 13; Always Room keeps full-band voice."
                right={
                  <SegmentedControl<BureauVoiceMode>
                    ariaLabel="Bureau 13 voice routing mode"
                    size="sm"
                    options={[
                      {
                        value: 'spatial_radio',
                        label: 'Spatial + Radio',
                        disabled: !isHost,
                      },
                      {
                        value: 'always_room',
                        label: 'Always Room',
                        disabled: !isHost,
                      },
                    ]}
                    value={bureauRules.voiceMode ?? 'spatial_radio'}
                    onChange={(voiceMode) =>
                      onUpdateRules({ bureauRules: { voiceMode } })
                    }
                  />
                }
              />

              <GroupedRow
                label="Role Assignment"
                description="Auto assigns Lead, Darkroom, Audio, Archivist, and Field Scouts; Manual lets detectives pick inside Suite."
                right={
                  <SegmentedControl<BureauRoleAssignmentMode>
                    ariaLabel="Bureau 13 role assignment mode"
                    size="sm"
                    options={[
                      { value: 'auto', label: 'Auto', disabled: !isHost },
                      { value: 'manual', label: 'Manual', disabled: !isHost },
                    ]}
                    value={bureauRules.roleAssignment ?? 'auto'}
                    onChange={(roleAssignment) =>
                      onUpdateRules({ bureauRules: { roleAssignment } })
                    }
                  />
                }
              />

              <div className="px-5 py-3.5">
                <Slider
                  label="Max Detectives"
                  value={bureauRules.maxPlayers}
                  min={Math.max(BUREAU_MIN_PLAYERS, room.players.length)}
                  max={BUREAU_MAX_PLAYERS}
                  disabled={!isHost}
                  onChange={(maxPlayers) =>
                    onUpdateRules({ bureauRules: { maxPlayers } })
                  }
                />
              </div>

              <GroupedRow
                label="Squad Tool Access"
                description="Small squads (1–3P) unlock Darkroom and Audio Deck for everyone; 4–8P enforces specialist roles."
                right={
                  <span className="text-xs font-mono text-[var(--studio-ink-2)] tabular-nums">
                    {connectedPlayersCount <= 3
                      ? 'Shared Tools Unlocked'
                      : 'Specialist Squad'}
                  </span>
                }
              />
            </>
          ) : (
            <>
              {onOpenGarage ? (
                <GroupedRow
                  label="F1 Studio Garage"
                  description="Customize your paint, finish, livery stripe, tire compound, and rims. Paint color syncs live to this lobby."
                  right={
                    <Button
                      variant="tinted"
                      size="sm"
                      onClick={() => {
                        soundFx.playUiClick();
                        onOpenGarage();
                      }}
                    >
                      <Palette className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Open Garage</span>
                    </Button>
                  }
                />
              ) : null}
              <GroupedRow
                label="Race Mode"
                description="Live Time Attack session (3 or 5 min), 3-lap Grand Prix Grid Race, or Elimination Knockout."
                right={
                  <SegmentedControl<TrackMultiplayerMode>
                    ariaLabel="Track multiplayer mode"
                    size="sm"
                    options={[
                      {
                        value: 'TIME_ATTACK_LIVE',
                        label: 'Time Attack',
                        disabled: !isHost,
                      },
                      {
                        value: 'GRAND_PRIX_RACE',
                        label: 'Grand Prix',
                        disabled: !isHost,
                      },
                      {
                        value: 'KNOCKOUT',
                        label: 'Knockout',
                        disabled: !isHost,
                      },
                    ]}
                    value={
                      room.trackRules.mode === 'GRAND_PRIX_CUP'
                        ? 'GRAND_PRIX_RACE'
                        : room.trackRules.mode
                    }
                    onChange={(mode) =>
                      onUpdateRules({ trackRules: { mode } })
                    }
                  />
                }
              />

              <div className="px-5 py-4">
                <TrackCarousel
                  selectedTrackId={room.trackRules.trackId}
                  disabled={!isHost}
                  compact
                  onSelectTrack={(trackId) =>
                    onUpdateRules({ trackRules: { trackId } })
                  }
                />
              </div>

              <div className="px-5 py-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="lobby-trk1-input"
                    className="text-xs font-medium text-[var(--studio-ink-2)]"
                  >
                    Custom Track Share Code (TRK1-...)
                  </label>
                  <div className="flex items-center gap-2">
                    {room.trackRules.trackId.startsWith('TRK1-') ? (
                      <span className="text-[11px] font-medium text-[#34C759]">
                        Custom TRK1 circuit active
                      </span>
                    ) : null}
                    {onOpenTrackEditor ? (
                      <Button
                        size="sm"
                        variant="tinted"
                        onClick={() => {
                          soundFx.playUiClick();
                          onOpenTrackEditor();
                        }}
                      >
                        Open 3D Track Editor
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="lobby-trk1-input"
                    type="text"
                    disabled={!isHost}
                    value={trk1Draft}
                    onChange={(e) => setTrk1Draft(e.target.value)}
                    placeholder="Paste TRK1-... share code to race custom 3D circuit in room"
                    className="h-9 flex-1 px-3 rounded-[10px] bg-[var(--studio-canvas)] border border-[var(--studio-hairline)] font-mono text-xs text-[var(--studio-ink)] disabled:opacity-50"
                  />
                  {isHost ? (
                    <Button
                      size="sm"
                      variant="tinted"
                      disabled={!trk1Draft.trim().startsWith('TRK1-')}
                      onClick={() => {
                        const trimmed = trk1Draft.trim();
                        if (trimmed.startsWith('TRK1-')) {
                          onUpdateRules({
                            trackRules: { trackId: trimmed },
                          });
                        }
                      }}
                    >
                      Apply TRK1
                    </Button>
                  ) : null}
                </div>
              </div>

              <GroupedRow
                label="Session Duration"
                description="Shared live session timer for Time Attack."
                right={
                  <SegmentedControl<'3' | '5'>
                    ariaLabel="Session duration minutes"
                    size="sm"
                    options={[
                      { value: '3', label: '3 Min', disabled: !isHost },
                      { value: '5', label: '5 Min', disabled: !isHost },
                    ]}
                    value={String(room.trackRules.sessionMinutes) as '3' | '5'}
                    onChange={(val) =>
                      onUpdateRules({
                        trackRules: {
                          sessionMinutes: val === '5' ? 5 : 3,
                        },
                      })
                    }
                  />
                }
              />

              <div className="px-5 py-3.5">
                <Slider
                  label="Laps"
                  value={room.trackRules.laps}
                  min={1}
                  max={10}
                  disabled={!isHost}
                  onChange={(laps) =>
                    onUpdateRules({ trackRules: { laps } })
                  }
                />
              </div>

              <div className="px-5 py-3.5">
                <Slider
                  label="Max Racers"
                  value={room.trackRules.maxPlayers}
                  min={Math.max(TRACK_MIN_PLAYERS, room.players.length)}
                  max={TRACK_MAX_PLAYERS}
                  disabled={!isHost}
                  onChange={(maxPlayers) =>
                    onUpdateRules({ trackRules: { maxPlayers } })
                  }
                />
              </div>
            </>
          )}
        </GroupedList>

        {/* Host Start / 3-2-1 Countdown Action Card */}
        <section className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-[var(--studio-ink)]">
              {room.phase === 'COUNTDOWN'
                ? `Launching in ${countdownSecLeft ?? 3}...`
                : isHost
                  ? 'Ready to launch match'
                  : 'Waiting for host to start match'}
            </div>
            <div className="text-xs text-[var(--studio-ink-2)] mt-0.5 tabular-nums">
              {
                room.players.filter((p) => p.connected && p.ready).length
              }{' '}
              of {connectedPlayersCount} connected players ready
            </div>
          </div>

          {isHost ? (
            room.phase === 'COUNTDOWN' ? (
              <Button
                variant="danger"
                onClick={() => onStartOrCancelCountdown('cancel')}
              >
                Cancel Countdown ({countdownSecLeft ?? 3}s)
              </Button>
            ) : room.selectedGame === 'sketch' ? (
              <Button
                variant="filled"
                size="lg"
                disabled={connectedPlayersCount < 2}
                onClick={() => onStartOrCancelCountdown('start')}
              >
                <Play className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  {connectedPlayersCount < 2
                    ? 'Need 2+ Players for Sketch'
                    : `Start Sketch (${connectedPlayersCount}P)`}
                </span>
              </Button>
            ) : room.selectedGame === 'bureau' ? (
              <Button
                variant="filled"
                size="lg"
                disabled={connectedPlayersCount < 1}
                onClick={() => onStartOrCancelCountdown('start')}
              >
                <Play className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  Start Bureau 13 ({connectedPlayersCount}P)
                </span>
              </Button>
            ) : (
              <Button
                variant="filled"
                size="lg"
                disabled={connectedPlayersCount < 1}
                onClick={() => onStartOrCancelCountdown('start')}
              >
                <Play className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  Start Track ({connectedPlayersCount}P)
                </span>
              </Button>
            )
          ) : (
            <div className="text-xs font-medium text-[var(--studio-ink-2)] tabular-nums">
              {room.phase === 'COUNTDOWN'
                ? `Starting in ${countdownSecLeft ?? 3}s`
                : 'Toggle Ready in roster'}
            </div>
          )}
        </section>

        {/* Collapsible P0 Disposable-Probe Protocol Checks */}
        <details className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] group">
          <summary className="px-6 py-4 cursor-pointer list-none flex items-center justify-between gap-4 select-none focus-visible:outline-2 focus-visible:outline-[var(--studio-blue)] rounded-[22px]">
            <div className="flex items-center gap-2.5">
              <ShieldCheck
                className="w-4 h-4 text-[var(--studio-ink)]"
                strokeWidth={1.75}
              />
              <span className="text-sm font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                Protocol Checks (Disposable Probe Socket)
              </span>
            </div>
            <span className="text-xs text-[var(--studio-ink-2)]">
              6 automated boundary checks
            </span>
          </summary>

          <div className="px-6 pb-6 pt-2 border-t border-[var(--studio-hairline)] flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[var(--studio-ink-2)]">
                Each check opens an isolated disposable WebSocket so your active room session and violation counter are never disturbed.
              </p>
              <Button
                size="sm"
                variant="filled"
                disabled={runningAllProbes}
                onClick={handleRunAllProbes}
              >
                <Play className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>
                  {runningAllProbes ? 'Running Checks...' : 'Run All 6 Checks'}
                </span>
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--studio-hairline)] text-[var(--studio-ink-2)]">
                    <th className="py-2.5 pr-3 font-medium">Check</th>
                    <th className="py-2.5 px-3 font-medium">Expected</th>
                    <th className="py-2.5 px-3 font-medium">Observed</th>
                    <th className="py-2.5 pl-3 font-medium text-right">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--studio-hairline)]">
                  {PROBE_CHECK_SPECS.map((spec) => {
                    const res = probeResults[spec.id];
                    return (
                      <tr key={spec.id}>
                        <td className="py-3 pr-3 text-[var(--studio-ink)] font-medium">
                          {spec.number}. {spec.label}
                        </td>
                        <td className="py-3 px-3 font-mono text-[var(--studio-ink-2)]">
                          {res.expected}
                        </td>
                        <td className="py-3 px-3 font-mono text-[var(--studio-ink)]">
                          {res.observed}
                          {res.durationMs !== null
                            ? ` (${res.durationMs} ms)`
                            : ''}
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {res.status === 'pass' && (
                              <span className="inline-flex items-center gap-1 text-[#34C759] font-medium">
                                <CheckCircle2
                                  className="w-3.5 h-3.5"
                                  strokeWidth={1.75}
                                />
                                <span>Pass</span>
                              </span>
                            )}
                            {res.status === 'fail' && (
                              <span className="inline-flex items-center gap-1 text-[#FF3B30] font-medium">
                                <XCircle
                                  className="w-3.5 h-3.5"
                                  strokeWidth={1.75}
                                />
                                <span>Fail</span>
                              </span>
                            )}
                            {res.status === 'running' && (
                              <span className="text-[#FF9500] font-medium">
                                Running
                              </span>
                            )}
                            {res.status === 'idle' && (
                              <span className="text-[var(--studio-ink-2)]">
                                Idle
                              </span>
                            )}
                            <Button
                              size="sm"
                              variant="tinted"
                              disabled={res.status === 'running'}
                              onClick={() => handleRunSingleProbe(spec.id)}
                            >
                              Run
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
};
