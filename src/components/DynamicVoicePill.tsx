import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { PublicPlayer } from '../shared/protocol.ts';
import type {
  StudioVoiceEngine,
  VoiceEngineSnapshot,
} from '../services/voiceEngine.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { Button, Kbd, Sheet, Toggle } from '../ui/primitives.tsx';

export interface DynamicVoicePillProps {
  readonly voiceEngine: StudioVoiceEngine;
  readonly players: readonly PublicPlayer[];
  readonly selfPlayerId: string;
  readonly roomHasActiveSession: boolean;
}

const MIC_EXPLAINED_KEY = 'studio-arcade:voice:micExplained';

export const DynamicVoicePill: React.FC<DynamicVoicePillProps> = ({
  voiceEngine,
  players,
  selfPlayerId,
  roomHasActiveSession,
}) => {
  const [snap, setSnap] = useState<VoiceEngineSnapshot>(() =>
    voiceEngine.getSnapshot()
  );
  const [expanded, setExpanded] = useState(false);
  const [showMicExplanationSheet, setShowMicExplanationSheet] = useState(false);

  useEffect(() => {
    return voiceEngine.subscribe((next) => setSnap(next));
  }, [voiceEngine]);

  useEffect(() => {
    voiceEngine.syncRoomCapacity(players.length);
  }, [voiceEngine, players.length]);

  // Global hotkey `V` to toggle Push-to-Talk / Mute when connected to voice
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'v' && e.key !== 'V') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (snap.state === 'connected') {
        e.preventDefault();
        voiceEngine.toggleSelfMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [snap.state, voiceEngine]);

  if (!roomHasActiveSession) return null;

  const handleRequestJoinVoice = () => {
    let alreadyExplained = false;
    try {
      alreadyExplained =
        window.localStorage.getItem(MIC_EXPLAINED_KEY) === 'true';
    } catch {
      // Ignore
    }
    if (!alreadyExplained) {
      setShowMicExplanationSheet(true);
      return;
    }
    voiceEngine.joinVoice();
  };

  const handleConfirmMicExplanation = () => {
    try {
      window.localStorage.setItem(MIC_EXPLAINED_KEY, 'true');
    } catch {
      // Ignore
    }
    setShowMicExplanationSheet(false);
    voiceEngine.joinVoice();
  };

  const voiceParticipants = players.filter(
    (p) => p.voiceJoined || p.playerId === selfPlayerId
  );

  return (
    <>
      <div className="relative z-40 flex flex-col items-center">
        {/* Top-center matte #0A0A0A Dynamic Island pill with 1px rgba(255,255,255,0.12) rim in both themes */}
        <div
          className={`inline-flex items-center gap-2.5 h-10 px-3.5 rounded-full bg-[#0A0A0A] text-[#F5F5F7] border shadow-md select-none transition-all duration-200 ${
            snap.bureauVoiceMode === 'dispatch_radio'
              ? 'border-[#D4A359]/60 shadow-[0_0_18px_rgba(212,163,89,0.22)]'
              : 'border-[rgba(255,255,255,0.12)]'
          }`}
          role="region"
          aria-label="Dynamic Island Voice Controls"
          data-voice-mode={snap.bureauVoiceMode}
        >
          {snap.bureauVoiceMode === 'dispatch_radio' && (
            <div className="inline-flex items-center gap-1.5 pr-2 border-r border-[rgba(212,163,89,0.28)] font-mono text-[10px] tracking-wider uppercase text-[#D4A359]">
              <Radio className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>{snap.bureauChannelLabel ?? 'BUREAU DISPATCH · CH 13'}</span>
            </div>
          )}

          {snap.bureauVoiceMode === 'spatial' && (
            <div className="inline-flex items-center gap-1.5 pr-2 border-r border-[rgba(255,255,255,0.14)] font-mono text-[10px] tracking-wider uppercase text-[#8E8E93]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#30D158]" />
              <span>{snap.bureauChannelLabel ?? 'SPATIAL · HRTF'}</span>
            </div>
          )}

          {snap.state === 'disconnected' && (
            <button
              type="button"
              onClick={handleRequestJoinVoice}
              className="inline-flex items-center gap-2 text-xs font-medium text-[#F5F5F7] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[#0A84FF] rounded-full px-1 py-0.5"
            >
              <Mic className="w-3.5 h-3.5 text-[#30D158]" strokeWidth={1.75} />
              <span>
                {snap.bureauVoiceMode === 'dispatch_radio'
                  ? 'Join Radio'
                  : 'Join Voice'}
              </span>
            </button>
          )}

          {snap.state === 'connecting' && (
            <div className="inline-flex items-center gap-2 text-xs text-[#F5F5F7]">
              <span className="w-3 h-3 rounded-full border-2 border-[#F5F5F7] border-t-transparent animate-spin" />
              <span>Connecting mic...</span>
            </div>
          )}

          {snap.state === 'disabled-capacity' && (
            <div className="inline-flex items-center gap-2 text-xs text-[#8E8E93]">
              <MicOff className="w-3.5 h-3.5 text-[#FF9F0A]" strokeWidth={1.75} />
              <span>Voice paused (&gt;8 players)</span>
            </div>
          )}

          {snap.state === 'permission-denied' && (
            <button
              type="button"
              onClick={() => setShowMicExplanationSheet(true)}
              className="inline-flex items-center gap-2 text-xs font-medium text-[#FF9F0A] hover:underline focus-visible:outline-2 focus-visible:outline-[#0A84FF] rounded-full"
            >
              <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Mic blocked · Tap to retry</span>
            </button>
          )}

          {snap.state === 'connected' && (
            <>
              <button
                type="button"
                onClick={() => voiceEngine.toggleSelfMute()}
                aria-label={snap.selfMuted ? 'Unmute microphone' : 'Mute microphone'}
                className="inline-flex items-center gap-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-[#0A84FF] rounded-full px-1 py-0.5"
              >
                {snap.selfMuted ? (
                  <MicOff className="w-3.5 h-3.5 text-[#FF453A]" strokeWidth={1.75} />
                ) : (
                  <Mic
                    className={`w-3.5 h-3.5 ${
                      snap.selfSpeaking
                        ? snap.bureauVoiceMode === 'dispatch_radio'
                          ? 'text-[#D4A359]'
                          : 'text-[#30D158]'
                        : 'text-[#F5F5F7]'
                    }`}
                    strokeWidth={1.75}
                  />
                )}
                <span>
                  {snap.selfMuted
                    ? 'Muted'
                    : snap.bureauVoiceMode === 'dispatch_radio'
                      ? 'TX Live'
                      : 'Voice Live'}
                </span>
              </button>

              {/* 4-bar live waveform indicator */}
              <div
                className="flex items-center gap-0.5 h-4 px-1"
                aria-hidden="true"
              >
                {snap.waveformBars.map((bar, idx) => (
                  <span
                    key={idx}
                    className={`w-0.5 rounded-full transition-transform duration-100 ${
                      snap.selfMuted
                        ? 'bg-[#8E8E93]/40'
                        : snap.selfSpeaking
                          ? 'bg-[#30D158]'
                          : 'bg-[#F5F5F7]/70'
                    }`}
                    style={{
                      height: '14px',
                      transform: `scaleY(${bar})`,
                    }}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                aria-expanded={expanded}
                aria-label="Toggle voice mixer and settings"
                className="inline-flex items-center gap-1 text-xs text-[#8E8E93] hover:text-[#F5F5F7] pl-1 border-l border-[rgba(255,255,255,0.12)] focus-visible:outline-2 focus-visible:outline-[#0A84FF] rounded-full"
              >
                <span className="tabular-nums">
                  {players.filter((p) => p.voiceJoined).length}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    expanded ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.75}
                />
              </button>
            </>
          )}
        </div>

        {/* Expanded Dynamic Island Panel */}
        {expanded && snap.state === 'connected' && (
          <div
            role="dialog"
            aria-label="Voice Chat Mixer"
            className="absolute top-12 w-[340px] max-w-[92vw] rounded-[24px] bg-[#0A0A0A] text-[#F5F5F7] border border-[rgba(255,255,255,0.12)] p-4 shadow-2xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.12)] pb-3">
              <div>
                <div className="text-xs font-semibold tracking-tight text-[#F5F5F7]">
                  Studio Voice Mesh
                </div>
                <div className="text-[11px] text-[#8E8E93]">
                  Opus live mesh · Press <Kbd>V</Kbd> to toggle mute
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  voiceEngine.disconnect();
                }}
                className="h-8 px-2.5 rounded-[10px] bg-[#FF453A]/20 text-[#FF453A] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#FF453A]/30 focus-visible:outline-2 focus-visible:outline-[#0A84FF]"
              >
                <PhoneOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Disconnect</span>
              </button>
            </div>

            {/* Speaker list with per-user volume and mute */}
            <div className="flex flex-col gap-2.5 max-h-48 overflow-y-auto">
              {voiceParticipants.map((p) => {
                const isMe = p.playerId === selfPlayerId;
                const peerState = snap.peers[p.playerId] ?? {
                  volume: 100,
                  muted: false,
                  speaking: p.voiceSpeaking,
                };
                const isSpeaking = isMe ? snap.selfSpeaking : p.voiceSpeaking;

                return (
                  <div
                    key={p.playerId}
                    className="flex items-center justify-between gap-3 py-1"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        config={p.avatar}
                        size={30}
                        speaking={isSpeaking}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#F5F5F7] truncate">
                          {p.displayName} {isMe ? '(You)' : ''}
                        </div>
                        <div className="text-[11px] text-[#8E8E93]">
                          {isSpeaking
                            ? peerState.routingMode === 'radio'
                              ? 'VHF Radio TX'
                              : 'Speaking'
                            : peerState.routingMode === 'radio'
                              ? 'CH 13 · Field Radio'
                              : peerState.routingMode === 'spatial'
                                ? 'Same Room · Spatial HRTF'
                                : p.voiceJoined
                                  ? 'Connected'
                                  : 'Not in voice'}
                        </div>
                      </div>
                    </div>

                    {!isMe && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => voiceEngine.togglePeerMute(p.playerId)}
                          aria-label={
                            peerState.muted
                              ? `Unmute ${p.displayName}`
                              : `Mute ${p.displayName}`
                          }
                          className="w-7 h-7 rounded-[8px] bg-white/10 inline-flex items-center justify-center text-[#F5F5F7] hover:bg-white/15"
                        >
                          {peerState.muted ? (
                            <VolumeX
                              className="w-3.5 h-3.5 text-[#FF453A]"
                              strokeWidth={1.75}
                            />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                          )}
                        </button>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={peerState.muted ? 0 : peerState.volume}
                          aria-label={`${p.displayName} volume`}
                          onChange={(e) =>
                            voiceEngine.setPeerVolume(
                              p.playerId,
                              Number(e.target.value)
                            )
                          }
                          className="w-20 h-1.5 accent-[#0A84FF] cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Sketch Spoiler Shield setting */}
            <div className="border-t border-[rgba(255,255,255,0.12)] pt-3 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <Shield
                  className="w-4 h-4 text-[#0A84FF] shrink-0 mt-0.5"
                  strokeWidth={1.75}
                />
                <div>
                  <div className="text-xs font-medium text-[#F5F5F7]">
                    Sketch Spoiler Shield
                  </div>
                  <p className="text-[11px] text-[#8E8E93] mt-0.5 leading-snug">
                    Mutes solved players and the current drawer for unsolved guessers. Cooperative and client-enforced.
                  </p>
                </div>
              </div>
              <Toggle
                checked={snap.spoilerShieldEnabled}
                onChange={(next) => voiceEngine.setSpoilerShieldEnabled(next)}
                label="Toggle Sketch Spoiler Shield"
              />
            </div>
          </div>
        )}
      </div>

      {/* In-app microphone explanation sheet shown BEFORE calling getUserMedia */}
      <Sheet
        open={showMicExplanationSheet}
        onClose={() => setShowMicExplanationSheet(false)}
        title="Enable Live Studio Voice"
        subtitle="Real-time peer-to-peer voice chat for your room (up to 8 players)."
      >
        <div className="flex flex-col gap-4 text-sm text-[var(--studio-ink)]">
          <p className="text-xs sm:text-sm text-[var(--studio-ink-2)] leading-relaxed">
            Studio Arcade uses your microphone strictly for live WebRTC voice with players in your current room. Audio is transmitted directly between peers with echo cancellation and noise suppression, and is never recorded or stored.
          </p>

          {snap.errorDetail ? (
            <div className="rounded-[12px] bg-[#FF9500]/10 border border-[#FF9500]/30 p-3 text-xs text-[var(--studio-ink)]">
              {snap.errorDetail}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button
              variant="tinted"
              onClick={() => setShowMicExplanationSheet(false)}
            >
              Not Now
            </Button>
            <Button variant="filled" onClick={handleConfirmMicExplanation}>
              Continue &amp; Allow Mic
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
};
