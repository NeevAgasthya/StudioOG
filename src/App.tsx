/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Moon,
  RefreshCw,
  Sliders,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { DynamicVoicePill } from './components/DynamicVoicePill.tsx';
import { EntryScreen } from './components/EntryScreen.tsx';
import { GameSelector } from './components/GameSelector.tsx';
import { Lobby } from './components/Lobby.tsx';
import { TrackGame } from './games/track/TrackGame.tsx';
import {
  type AudioBusLevels,
  soundFx,
} from './services/soundFx.ts';
import { initializeTabIdentity } from './services/tabIdentity.ts';
import {
  type ResolvedTheme,
  themeController,
} from './services/theme.ts';
import { StudioVoiceEngine } from './services/voiceEngine.ts';
import {
  type StudioClientSnapshot,
  StudioWsClient,
} from './services/wsClient.ts';
import type { StudioGameId } from './shared/protocol.ts';
import {
  Button,
  GameErrorBoundary,
  Popover,
  Slider,
} from './ui/primitives.tsx';

export default function App() {
  const clientRef = useRef<StudioWsClient | null>(null);
  const voiceRef = useRef<StudioVoiceEngine | null>(null);

  const [snapshot, setSnapshot] = useState<StudioClientSnapshot | null>(null);
  const [selectedHubGame, setSelectedHubGame] =
    useState<StudioGameId>('track');
  const [soloTrackActive, setSoloTrackActive] = useState(false);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    themeController.getResolvedTheme()
  );
  const [audioLevels, setAudioLevels] = useState<AudioBusLevels>(() =>
    soundFx.getLevels()
  );
  const [urlInitialCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('room') || '';
  });

  useEffect(() => {
    return themeController.subscribe((_pref, resolved) => {
      setResolvedTheme(resolved);
    });
  }, []);

  useEffect(() => {
    let mounted = true;

    initializeTabIdentity().then((identity) => {
      if (!mounted) return;
      const wsClient = new StudioWsClient(identity);
      const voiceEngine = new StudioVoiceEngine(wsClient);
      clientRef.current = wsClient;
      voiceRef.current = voiceEngine;

      wsClient.subscribe((nextSnap) => {
        if (mounted) {
          setSnapshot(nextSnap);
        }
      });
    });

    return () => {
      mounted = false;
      voiceRef.current?.dispose();
      voiceRef.current = null;
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const status = snapshot?.status ?? 'connecting';
  const activeRoom = snapshot?.room ?? null;

  // Auto-dismiss transient error/notice banners after 5 seconds
  const visibleError =
    snapshot?.lastError && snapshot.lastError.code !== 'rate_limited'
      ? snapshot.lastError
      : null;
  const visibleNotice = snapshot?.lastNotice ?? null;

  useEffect(() => {
    if (!visibleError && !visibleNotice) return;
    const timer = window.setTimeout(() => {
      clientRef.current?.clearError();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [visibleError?.code, visibleError?.message, visibleError?.timestampMs, visibleNotice]);

  const toggleTheme = () => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    themeController.setPreference(next);
  };

  return (
    <div className="min-h-screen bg-[var(--studio-canvas)] text-[var(--studio-ink)] flex flex-col transition-colors duration-200">
      {/* Polite ARIA live announcer for game & room events */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {snapshot?.lastNotice ?? ''}
      </div>

      {/* Top Navigation & Dynamic Island Host Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--studio-hairline)] studio-glass">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand Wordmark */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-lg font-semibold tracking-[-0.03em] text-[var(--studio-ink)] whitespace-nowrap">
              Studio Arcade
            </span>
            {activeRoom ? (
              <>
                <span className="text-xs text-[var(--studio-ink-2)]" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs font-mono tabular-nums text-[var(--studio-ink-2)]">
                  {activeRoom.roomCode}
                </span>
              </>
            ) : null}
          </div>

          {/* Center Dynamic Island Voice Pill when in an active room */}
          <div className="flex-1 flex justify-center">
            {activeRoom && voiceRef.current ? (
              <DynamicVoicePill
                voiceEngine={voiceRef.current}
                players={activeRoom.players}
                selfPlayerId={snapshot?.playerId ?? ''}
                roomHasActiveSession={Boolean(activeRoom)}
              />
            ) : null}
          </div>

          {/* Right Status, Audio Mixer Popover & 1-Click Obsidian Theme Toggle */}
          <div className="flex items-center gap-3 text-xs text-[var(--studio-ink-2)] tabular-nums shrink-0">
            <div className="flex items-center gap-1.5" aria-live="polite">
              {status === 'connected' && (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[#34C759]" strokeWidth={1.75} />
                  <span className="hidden sm:inline text-[var(--studio-ink)] font-medium">
                    Connected
                  </span>
                </>
              )}
              {(status === 'connecting' || status === 'reconnecting') && (
                <>
                  <RefreshCw
                    className="w-3.5 h-3.5 text-[#FF9500] animate-spin"
                    strokeWidth={1.75}
                  />
                  <span className="hidden sm:inline text-[var(--studio-ink)] font-medium">
                    {status === 'connecting' ? 'Connecting' : 'Reconnecting'}
                  </span>
                </>
              )}
              {status === 'offline' && (
                <>
                  <WifiOff
                    className="w-3.5 h-3.5 text-[#FF9500]"
                    strokeWidth={1.75}
                  />
                  <span className="hidden sm:inline text-[var(--studio-ink)] font-medium">
                    Offline
                  </span>
                </>
              )}
              {status === 'superseded' && (
                <>
                  <AlertCircle
                    className="w-3.5 h-3.5 text-[#FF9500]"
                    strokeWidth={1.75}
                  />
                  <span className="hidden sm:inline text-[var(--studio-ink)] font-medium">
                    Open in another tab
                  </span>
                </>
              )}
            </div>

            <div className="hidden md:flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>
                {snapshot?.rttMs !== null && snapshot?.rttMs !== undefined
                  ? `${snapshot.rttMs} ms`
                  : '—'}
              </span>
            </div>

            {/* Audio Bus Mixer Popover */}
            <Popover
              triggerLabel="Studio Audio Bus Levels"
              triggerContent={<Sliders className="w-4 h-4" strokeWidth={1.75} />}
            >
              {() => (
                <div className="p-3 w-56 flex flex-col gap-3">
                  <div className="text-xs font-semibold text-[var(--studio-ink)]">
                    Audio Buses
                  </div>
                  {(
                    [
                      ['master', 'Master'],
                      ['engine', 'Engine'],
                      ['sfx', 'SFX'],
                      ['ui', 'UI'],
                    ] as const
                  ).map(([busKey, label]) => (
                    <Slider
                      key={busKey}
                      label={label}
                      min={0}
                      max={100}
                      unit="%"
                      value={Math.round(audioLevels[busKey] * 100)}
                      onChange={(pct) => {
                        soundFx.setBusLevel(busKey, pct / 100);
                        setAudioLevels(soundFx.getLevels());
                      }}
                    />
                  ))}
                </div>
              )}
            </Popover>

            {/* 1-Click Light / Obsidian Dark Theme Switcher */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                resolvedTheme === 'dark'
                  ? 'Switch to Studio Light theme'
                  : 'Switch to Obsidian Dark theme'
              }
              className="min-h-[38px] px-3 rounded-[10px] bg-[var(--studio-secondary)] text-[var(--studio-ink)] inline-flex items-center gap-1.5 text-xs font-medium transition-transform duration-120 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-[var(--studio-blue)]"
            >
              {resolvedTheme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Obsidian</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-6 py-8 flex flex-col gap-6">
        {/* Close Code 4002 Superseded Session Notice */}
        {status === 'superseded' && (
          <section
            role="alert"
            className="rounded-[22px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <AlertCircle
                className="w-5 h-5 text-[#FF9500] shrink-0 mt-0.5"
                strokeWidth={1.75}
              />
              <div>
                <h2 className="text-base font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                  This session is open in another tab
                </h2>
                <p className="text-sm text-[var(--studio-ink-2)] mt-1">
                  Automatic reconnection is paused so your active tab is not interrupted.
                </p>
              </div>
            </div>
            <Button
              variant="filled"
              onClick={() => clientRef.current?.reclaimInThisTab()}
            >
              Use this tab
            </Button>
          </section>
        )}

        {/* Protocol / Moderation Notice or Error Banner (auto-dismisses after 5s, deduplicated) */}
        {(visibleError || visibleNotice) && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[14px] bg-[var(--studio-surface)] border border-[var(--studio-hairline)] px-4 py-3 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-2.5 text-sm">
              <AlertCircle
                className="w-4 h-4 text-[#FF3B30] shrink-0"
                strokeWidth={1.75}
              />
              {visibleError ? (
                <>
                  <span className="font-mono text-xs text-[var(--studio-ink-2)] tabular-nums">
                    {visibleError.code}
                  </span>
                  <span className="text-[var(--studio-ink-2)]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[var(--studio-ink)]">
                    {visibleError.message}
                  </span>
                </>
              ) : (
                <span className="text-[var(--studio-ink)]">
                  {visibleNotice}
                </span>
              )}
            </div>
            <Button
              size="sm"
              variant="plain"
              onClick={() => clientRef.current?.clearError()}
            >
              Dismiss
            </Button>
          </div>
        )}

        {/* Solo Track 3D Arena OR Hub Entry + Game Selector OR Active Room (Track Arena / Lobby) */}
        {soloTrackActive && !activeRoom ? (
          <GameErrorBoundary
            gameTitle="Track Architecture"
            onExitToHub={() => setSoloTrackActive(false)}
          >
            <TrackGame
              initialTrackId="lightning-park"
              laps={3}
              isMultiplayer={false}
              isHost={true}
              selfPlayerId={snapshot?.playerId ?? 'solo-driver'}
              onExitTrack={() => setSoloTrackActive(false)}
            />
          </GameErrorBoundary>
        ) : !activeRoom ? (
          <div className="flex flex-col gap-8">
            <EntryScreen
              displayName={snapshot?.displayName ?? 'Player'}
              avatar={
                snapshot?.avatar ?? {
                  tone: 0,
                  eyes: 0,
                  mouth: 0,
                  accessory: 0,
                }
              }
              initialRoomCode={urlInitialCode}
              selectedGame={selectedHubGame}
              connected={status === 'connected'}
              onUpdateProfile={(name, avatar) =>
                clientRef.current?.updateProfile(name, avatar)
              }
              onCreateRoom={(name, game, avatar) =>
                clientRef.current?.createRoom(name, game, avatar)
              }
              onQuickPlay={(name, game, avatar) =>
                clientRef.current?.quickPlay(name, game, avatar)
              }
              onJoinRoom={(code, name, avatar) =>
                clientRef.current?.joinRoom(code, name, avatar)
              }
            />

            <GameSelector
              selectedGame={selectedHubGame}
              onSelectGame={(game) => setSelectedHubGame(game)}
              onLaunchSoloTrack={() => {
                setSelectedHubGame('track');
                setSoloTrackActive(true);
              }}
            />
          </div>
        ) : activeRoom.phase === 'IN_GAME' &&
          activeRoom.selectedGame === 'track' ? (
          <GameErrorBoundary
            gameTitle="Track Architecture"
            onExitToHub={() => clientRef.current?.setLobbyStart('cancel')}
          >
            <TrackGame
              initialTrackId={activeRoom.trackRules.trackId}
              laps={activeRoom.trackRules.laps}
              isMultiplayer={true}
              roomPhase={activeRoom.phase}
              isHost={activeRoom.hostId === (snapshot?.playerId ?? '')}
              selfPlayerId={snapshot?.playerId ?? ''}
              players={activeRoom.players}
              wsClient={clientRef.current}
              onChangeTrackId={(trackId) => {
                if (activeRoom.hostId === (snapshot?.playerId ?? '')) {
                  clientRef.current?.updateLobbyRules({
                    trackRules: { trackId },
                  });
                }
              }}
              onExitTrack={() => {
                if (activeRoom.hostId === (snapshot?.playerId ?? '')) {
                  clientRef.current?.setLobbyStart('cancel');
                } else {
                  voiceRef.current?.disconnect();
                  clientRef.current?.leaveRoom();
                }
              }}
            />
          </GameErrorBoundary>
        ) : (
          <Lobby
            room={activeRoom}
            selfPlayerId={snapshot?.playerId ?? ''}
            estimatedServerTimeMs={
              snapshot?.estimatedServerTimeMs ?? Date.now()
            }
            connected={status === 'connected'}
            onLeaveRoom={() => {
              voiceRef.current?.disconnect();
              clientRef.current?.leaveRoom();
            }}
            onSetReady={(ready) => clientRef.current?.setReady(ready)}
            onSelectGame={(game) => clientRef.current?.setLobbyGame(game)}
            onUpdateRules={(rules) =>
              clientRef.current?.updateLobbyRules(rules)
            }
            onStartOrCancelCountdown={(action) =>
              clientRef.current?.setLobbyStart(action)
            }
            onModeratePlayer={(action, targetId) =>
              clientRef.current?.moderatePlayer(action, targetId)
            }
            onSendChat={(text) => clientRef.current?.sendChat(text)}
          />
        )}
      </main>
    </div>
  );
}
