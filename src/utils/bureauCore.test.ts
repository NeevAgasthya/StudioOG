import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BureauRoomAdapter } from '../../server/bureau.ts';
import type { ManagedRoom, RoomSeat } from '../../server/rooms.ts';
import {
  AvatarConfigSchema,
  BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS,
  type BureauAccusationPins,
  type BureauEventServerMessage,
  type BureauRules,
  BureauRulesSchema,
  type BureauStateServerMessage,
  DEFAULT_BUREAU_RULES,
  DEFAULT_DETECTIVE_WARDROBE_CONFIG,
  DetectiveWardrobeConfigSchema,
  parseInboundClientJson,
  type ServerMessage,
} from '../shared/protocol.ts';
import { BureauAudioEngine } from '../games/bureau/audio/BureauAudioEngine.ts';
import {
  BureauEngine,
  countActiveMeshDrawCalls,
  countActiveShadowCastingLights,
} from '../games/bureau/engine/BureauEngine.ts';
import {
  type BureauInteractableMeta,
  BureauInteractionSystem,
  formatInteractionPrompt,
  markAsBureauInteractable,
} from '../games/bureau/engine/InteractionSystem.ts';
import { AvatarAnimator } from '../games/bureau/characters/AvatarAnimator.ts';
import {
  countDetectiveTriangles,
  DetectiveAvatar,
} from '../games/bureau/characters/DetectiveAvatar.ts';
import { BureauParticleSystem } from '../games/bureau/fx/ParticleSystem.ts';
import { BureauArchiveTerminal } from '../games/bureau/instruments/ArchiveTerminal.ts';
import { BureauCameraInstrument } from '../games/bureau/instruments/CameraInstrument.ts';
import {
  BureauCorkboardSystem,
  evaluateStoryConnection,
  isStoryCriticalPin,
} from '../games/bureau/instruments/CorkboardSystem.ts';
import {
  BureauDarkroomInstrument,
  ROLL_09_BRIBE_NEGATIVE_ID,
  TRACK4_SHADOW_NEGATIVE_ID,
} from '../games/bureau/instruments/DarkroomInstrument.ts';
import { BureauEvidenceInspector } from '../games/bureau/instruments/EvidenceInspector.ts';
import { BureauPhoneInstrument } from '../games/bureau/instruments/PhoneInstrument.ts';
import { BureauPhysicsWorld } from '../games/bureau/physics/PhysicsWorld.ts';
import { BureauPlayerController } from '../games/bureau/physics/PlayerController.ts';
import {
  buildSquadForensicSummary,
  Case01Director,
} from '../games/bureau/story/Case01Director.ts';
import { buildBureauOfficeScene } from '../games/bureau/world/BureauOfficeScene.ts';
import { BureauSiteManager } from '../games/bureau/world/sites/BureauSiteManager.ts';
import {
  BUREAU_DISPATCH_SITES,
  type BureauLocationId,
  formatBureauNightClock,
  getDispatchSiteInfo,
  getSiteClueProgress,
} from '../games/bureau/world/sites/SiteCommon.ts';

const VALID_SOLUTION: BureauAccusationPins = {
  KILLER: 'KESHAV',
  LOCKER_7: 'SUBBA_RAO',
  CRASH_TIME: '11:42_AM',
  FIFTH_CONSPIRATOR: 'SUBBA_RAO',
  KILLER_LOCATION: 'GROUND_FLOOR_INTERCOM',
};

const ONE_PIN_WRONG: BureauAccusationPins = {
  ...VALID_SOLUTION,
  KILLER_LOCATION: 'DECCAN_TEA_STALL',
};

function createTestSeat(
  playerId: string,
  displayName: string,
  joinedAtMs: number
): RoomSeat {
  return {
    playerId,
    displayName,
    avatar: {
      tone: 1,
      eyes: 2,
      mouth: 1,
      accessory: 0,
      detective: { ...DEFAULT_DETECTIVE_WARDROBE_CONFIG },
    },
    score: 0,
    connected: true,
    isHost: joinedAtMs === 1,
    joinedAtMs,
    lastSeenMs: joinedAtMs,
    connId: `conn-${playerId}`,
    activeSocket: { readyState: 1, bufferedAmount: 0 },
  } as unknown as RoomSeat;
}

function createTestRoom(seats: RoomSeat[]): ManagedRoom {
  const seatMap = new Map<string, RoomSeat>();
  for (const s of seats) seatMap.set(s.playerId, s);
  return {
    code: 'BR13',
    gameId: 'bureau',
    matchSeq: 1,
    hostPlayerId: seats[0]!.playerId,
    seats: seatMap,
    bureauRules: { ...DEFAULT_BUREAU_RULES },
  } as unknown as ManagedRoom;
}

describe('Bureau 13: Case 01 — Server Validation, Anti-Cheat, Story Arc & Memory Hygiene', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('validates exact 5-pin solution vs 1-pin-wrong failure pre-climax and post-breaker-trip', () => {
    const leadSeat = createTestSeat('p1', 'Aarav', 1);
    const scoutSeat = createTestSeat('p2', 'Meera', 2);
    const room = createTestRoom([leadSeat, scoutSeat]);
    const sentMessages: ServerMessage[] = [];

    const adapter = new BureauRoomAdapter(
      room,
      { sessionMinutes: 35, maxPlayers: 6, voiceMode: 'spatial_radio', roleAssignment: 'auto' },
      {
        sendToSeat: (_seat, msg) => sentMessages.push(msg),
        broadcastSystemChat: () => {},
      }
    );

    try {
      adapter.start();

      // 1. Pre-climax 1-pin-wrong submission: deducts 5m, returns aggregate solvedCount: 4, never ends case
      sentMessages.length = 0;
      const wrongRes = adapter.handleClientMessage(leadSeat, 'c1', {
        v: 1,
        t: 'bureau:final_accuse',
        pins: ONE_PIN_WRONG,
      });
      expect(wrongRes.accepted).toBe(true);

      const feedback = sentMessages.find(
        (m): m is BureauEventServerMessage =>
          m.t === 'bureau:event' && m.kind === 'accuse_feedback'
      );
      expect(feedback).toBeDefined();
      expect(feedback?.solvedCount).toBe(4);

      const stateAfterWrong = sentMessages.find(
        (m): m is BureauStateServerMessage => m.t === 'bureau:state'
      );
      expect(stateAfterWrong?.phase).not.toBe('ENDING_SOLVED');
      expect(stateAfterWrong?.phase).not.toBe('ENDING_UNSOLVED');
      expect(stateAfterWrong?.endingVerdict).toBeNull();

      // 2. Exact 5-pin submission: solves Case 01 (`ENDING_SOLVED`)
      sentMessages.length = 0;
      const rightRes = adapter.handleClientMessage(leadSeat, 'c1', {
        v: 1,
        t: 'bureau:final_accuse',
        pins: VALID_SOLUTION,
      });
      expect(rightRes.accepted).toBe(true);

      const solvedState = sentMessages.find(
        (m): m is BureauStateServerMessage => m.t === 'bureau:state'
      );
      expect(solvedState?.phase).toBe('ENDING_SOLVED');
      expect(solvedState?.endingVerdict?.solved).toBe(true);
      expect(solvedState?.endingVerdict?.solvedCount).toBe(5);
      expect(solvedState?.endingVerdict?.totalSlots).toBe(5);
    } finally {
      adapter.dispose();
    }
  });

  it('enforces single-shot Final 5-Pin Lock-In after Roll #09 invert / 04:05 AM breaker trip', () => {
    const leadSeat = createTestSeat('p1', 'Vikram', 1);
    const room = createTestRoom([leadSeat]);
    const sentMessages: ServerMessage[] = [];

    const adapter = new BureauRoomAdapter(
      room,
      DEFAULT_BUREAU_RULES,
      {
        sendToSeat: (_seat, msg) => sentMessages.push(msg),
        broadcastSystemChat: () => {},
      }
    );

    try {
      adapter.start();

      // Inverting Roll #09 trips the 04:05 AM Power-Breaker Climax
      sentMessages.length = 0;
      adapter.handleClientMessage(leadSeat, 'c1', {
        v: 1,
        t: 'bureau:interact',
        propId: 'darkroom_enlarger',
        action: 'roll09_inverted',
        clueId: 'pin_darkroom_roll09_bribe',
      });

      const breakerEvent = sentMessages.find(
        (m): m is BureauEventServerMessage =>
          m.t === 'bureau:event' && m.kind === 'breaker_trip'
      );
      expect(breakerEvent).toBeDefined();

      // ONE wrong submission after breaker trip immediately seals Ending B (`ENDING_UNSOLVED`)
      sentMessages.length = 0;
      adapter.handleClientMessage(leadSeat, 'c1', {
        v: 1,
        t: 'bureau:final_accuse',
        pins: ONE_PIN_WRONG,
      });

      const unsolvedState = sentMessages.find(
        (m): m is BureauStateServerMessage => m.t === 'bureau:state'
      );
      expect(unsolvedState?.phase).toBe('ENDING_UNSOLVED');
      expect(unsolvedState?.endingVerdict?.solved).toBe(false);
      expect(unsolvedState?.endingVerdict?.solvedCount).toBe(4);
    } finally {
      adapter.dispose();
    }
  });

  it('strictly sanitizes anti-cheat payloads so solution constants never leak before ending', () => {
    const leadSeat = createTestSeat('p1', 'Riya', 1);
    const room = createTestRoom([leadSeat]);
    const sentMessages: ServerMessage[] = [];

    const adapter = new BureauRoomAdapter(
      room,
      DEFAULT_BUREAU_RULES,
      {
        sendToSeat: (_seat, msg) => sentMessages.push(msg),
        broadcastSystemChat: () => {},
      }
    );

    try {
      adapter.start();
      adapter.handleClientMessage(leadSeat, 'c1', {
        v: 1,
        t: 'bureau:travel',
        locationId: 'signal_cabin_4',
      });
      adapter.handleClientMessage(leadSeat, 'c1', {
        v: 1,
        t: 'bureau:final_accuse',
        pins: ONE_PIN_WRONG,
      });

      const serializedAllPreEnding = JSON.stringify(sentMessages);
      expect(serializedAllPreEnding).not.toContain('GROUND_FLOOR_INTERCOM');
      expect(serializedAllPreEnding).not.toContain('revealedSolution');
      expect(serializedAllPreEnding).not.toContain('BUREAU_AUTHORITATIVE_SOLUTION');
    } finally {
      adapter.dispose();
    }
  });

  it('computes server deadline clock, travel deductions (12–18 min), 45s witness radio bulletins & 04:10 AM expiration', () => {
    vi.useFakeTimers();
    const startMs = new Date('2026-10-15T18:00:00Z').getTime();
    vi.setSystemTime(startMs);

    const leadSeat = createTestSeat('p1', 'Kabir', 1);
    const room = createTestRoom([leadSeat]);
    const sentMessages: ServerMessage[] = [];

    const rules: BureauRules = {
      sessionMinutes: 35,
      maxPlayers: 8,
      voiceMode: 'always_room',
      roleAssignment: 'manual',
    };
    const adapter = new BureauRoomAdapter(
      room,
      rules,
      {
        sendToSeat: (_seat, msg) => sentMessages.push(msg),
        broadcastSystemChat: () => {},
      },
      { radioBulletinDelayMs: 45_000 }
    );

    try {
      adapter.start();
      const initialState = sentMessages.find(
        (m): m is BureauStateServerMessage => m.t === 'bureau:state'
      )!;
      expect(initialState.inGameMinutesElapsed).toBe(0);
      expect(initialState.deadlineEndsAt).toBe(startMs + 35 * 60_000);

      // Travel to Parcel Godown deducts 18 in-game minutes from the server deadline
      sentMessages.length = 0;
      adapter.handleClientMessage(leadSeat, 'c1', {
        v: 1,
        t: 'bureau:travel',
        locationId: 'parcel_godown',
      });
      const afterTravel = sentMessages.find(
        (m): m is BureauStateServerMessage => m.t === 'bureau:state'
      )!;
      expect(afterTravel.inGameMinutesElapsed).toBe(18);
      expect(afterTravel.deadlineEndsAt).toBeLessThan(initialState.deadlineEndsAt);

      // Calling Subba Rao on Line 2 schedules a breaking Secunderabad RADIO FLASH bulletin 45s later
      sentMessages.length = 0;
      adapter.handleClientMessage(leadSeat, 'c1', {
        v: 1,
        t: 'bureau:phone_call',
        action: 'answer_line_2',
      });
      expect(
        sentMessages.some(
          (m) =>
            m.t === 'bureau:event' &&
            m.kind === 'phone_bulletin' &&
            m.headline.includes('RADIO FLASH')
        )
      ).toBe(false);

      vi.advanceTimersByTime(45_000);
      expect(
        sentMessages.some(
          (m) =>
            m.t === 'bureau:event' &&
            m.kind === 'phone_bulletin' &&
            m.headline.includes('RADIO FLASH')
        )
      ).toBe(true);

      // Verify night clock formatting helper (11:42 PM -> 04:05 AM critical -> 04:10 AM deadline)
      expect(formatBureauNightClock(0).clockLabel).toBe('11:42 PM');
      expect(formatBureauNightClock(263).clockLabel).toBe('04:05 AM');
      expect(formatBureauNightClock(263).isCritical).toBe(true);
      expect(formatBureauNightClock(268).clockLabel).toBe('04:10 AM');
      expect(getDispatchSiteInfo('signal_cabin_4').travelMinutes).toBe(14);
      expect(getDispatchSiteInfo('mortuary_annex').travelMinutes).toBe(16);
      expect(getDispatchSiteInfo('quarters_14b').travelMinutes).toBe(15);
      expect(getDispatchSiteInfo('parcel_godown').travelMinutes).toBe(18);

      // Advance clock past deadline -> automatic Ending B (`ENDING_UNSOLVED`)
      sentMessages.length = 0;
      vi.advanceTimersByTime(36 * 60_000);
      const expiredState = [...sentMessages]
        .reverse()
        .find((m): m is BureauStateServerMessage => m.t === 'bureau:state');
      expect(expiredState?.phase).toBe('ENDING_UNSOLVED');
      expect(expiredState?.endingVerdict?.solved).toBe(false);
    } finally {
      adapter.dispose();
    }
  });

  it('validates Bureau Zod protocol schemas, BureauRules voice/role settings & AvatarConfig sanitization', () => {
    // Valid BureauRules with Phase 8 host toggles
    const parsedRules = BureauRulesSchema.safeParse({
      sessionMinutes: 45,
      maxPlayers: 8,
      voiceMode: 'always_room',
      roleAssignment: 'manual',
    });
    expect(parsedRules.success).toBe(true);

    // Reject invalid sessionMinutes and unknown extra keys
    expect(
      BureauRulesSchema.safeParse({
        sessionMinutes: 99,
        maxPlayers: 8,
      }).success
    ).toBe(false);
    expect(
      BureauRulesSchema.safeParse({
        sessionMinutes: 35,
        maxPlayers: 8,
        spoofedFlag: true,
      }).success
    ).toBe(false);

    // Valid DetectiveWardrobeConfig & AvatarConfig
    expect(
      DetectiveWardrobeConfigSchema.safeParse(DEFAULT_DETECTIVE_WARDROBE_CONFIG)
        .success
    ).toBe(true);
    expect(
      AvatarConfigSchema.safeParse({
        tone: 2,
        eyes: 4,
        mouth: 1,
        accessory: 3,
        detective: DEFAULT_DETECTIVE_WARDROBE_CONFIG,
      }).success
    ).toBe(true);

    // Reject out-of-bounds wardrobe skinToneIdx & unknown hairstyle
    expect(
      DetectiveWardrobeConfigSchema.safeParse({
        ...DEFAULT_DETECTIVE_WARDROBE_CONFIG,
        skinToneIdx: 99,
      }).success
    ).toBe(false);
    expect(
      DetectiveWardrobeConfigSchema.safeParse({
        ...DEFAULT_DETECTIVE_WARDROBE_CONFIG,
        hairstyle: 'neon_mohawk',
      }).success
    ).toBe(false);

    // Inbound JSON protocol parsing for Bureau client messages
    const validInteract = parseInboundClientJson(
      JSON.stringify({
        v: 1,
        t: 'bureau:interact',
        propId: 'darkroom_enlarger',
        action: 'roll09_inverted',
      })
    );
    expect(validInteract.ok).toBe(true);

    const invalidTravel = parseInboundClientJson(
      JSON.stringify({
        v: 1,
        t: 'bureau:travel',
        locationId: 'secret_vault_hack',
      })
    );
    expect(invalidTravel.ok).toBe(false);
  });

  it('drives the full Phase 7 Case01Director story arc from Minute-0 to Ending A and Ending B', () => {
    vi.useFakeTimers();

    const line2Rings: string[] = [];
    const bulletins: string[] = [];
    let thunderSeen = 0;
    let pratapUnlockedBox = false;
    let breakerTrippedCount = 0;

    const director = new Case01Director({
      radioBulletinDelayMs: 45_000,
      callbacks: {
        onTriggerLine2Ring: (b) => line2Rings.push(b.headline),
        onRadioBulletin: (b, thunder) => {
          bulletins.push(b.headline);
          thunderSeen = thunder;
        },
        onPratapConfessedUnlockBox: () => {
          pratapUnlockedBox = true;
        },
        onBreakerTripClimax: () => {
          breakerTrippedCount += 1;
        },
      },
    });

    try {
      // Minute-0 starts guiding player to 35mm Camera at rain window
      expect(director.getSnapshot().objective.stepId).toBe(
        'minute0_camera_window'
      );

      // Pinning Minute-0 tea stall photo immediately rings Red Line 2
      director.recordMinute0PhotoPinned('data:image/jpeg;base64,testframe');
      expect(line2Rings.length).toBe(1);
      expect(director.getSnapshot().objective.stepId).toBe(
        'minute0_answer_line2'
      );

      // Answering Line 2 moves to Act I; calling Subba Rao schedules 45s witness death bulletin
      director.recordLine2JobAccepted();
      expect(director.getSnapshot().phase).toBe('ACT_1');
      director.recordSubbaRaoLeadCall();
      expect(bulletins.length).toBe(0);
      vi.advanceTimersByTime(45_000);
      expect(bulletins.length).toBe(1);
      expect(thunderSeen).toBeGreaterThan(0.3);
      expect(director.getSnapshot().phase).toBe('ACT_2');

      // Pratap confession unlocks dusty cardboard box underside beneath Room 13's 11:42 clock
      director.recordPratapConfessed();
      expect(pratapUnlockedBox).toBe(true);
      expect(director.getSnapshot().cardboardUndersideUnlocked).toBe(true);
      expect(director.getSnapshot().objective.stepId).toBe('act3_recover_roll09');

      // Recover Roll #09 -> Invert Roll #09 -> triggers 04:05 AM Power-Breaker Climax
      director.recordRoll09Recovered();
      expect(director.getSnapshot().objective.stepId).toBe('act3_invert_roll09');
      director.recordRoll09Inverted();
      expect(breakerTrippedCount).toBe(1);
      expect(director.getSnapshot().breakerTripped).toBe(true);
      expect(director.getSnapshot().objective.stepId).toBe('climax_final_lockin');

      // Submitting all 5 pins right seals Ending A (`CASE ARCHIVED`) + unlocks Case 02
      const solvedOut = director.submitFinalReconstructionLockIn({
        allCorrect: true,
        solvedCount: 5,
        totalSlots: 5,
        summary: 'All 5 pins verified.',
      });
      expect(solvedOut.ended).toBe(true);
      expect(solvedOut.phase).toBe('ENDING_SOLVED');
      expect(director.getSnapshot().case02Unlocked).toBe(true);

      const summary = buildSquadForensicSummary({
        solved: true,
        finalClockLabel: '04:08 AM',
        minutesElapsed: 293,
        cluesPinnedCount: 14,
        redStringsLinkedCount: 6,
        subbaRaoCallsMade: 1,
        witnessesLostCount: 1,
        solvedPinsCount: 5,
        totalPinsCount: 5,
        squadMembers: [],
      });
      expect(summary.outcome).toBe('CASE_ARCHIVED');
      expect(summary.case02Unlocked).toBe(true);
    } finally {
      director.dispose();
    }

    // Separate Ending B test: wrong Final Lock-In after breaker trip seals `ENDING_UNSOLVED`
    const directorB = new Case01Director();
    try {
      directorB.triggerPowerBreakerClimax('clock_0405');
      const failedOut = directorB.submitFinalReconstructionLockIn({
        allCorrect: false,
        solvedCount: 4,
        totalSlots: 5,
        summary: '4 of 5 verified',
      });
      expect(failedOut.ended).toBe(true);
      expect(failedOut.phase).toBe('ENDING_UNSOLVED');
      expect(failedOut.verdict?.solved).toBe(false);
    } finally {
      directorB.dispose();
    }
  });

  it('maintains <= 55 draw calls, <= 1 shadow light, and zero leaked scene children across 5 consecutive location swaps', async () => {
    const engine = new BureauEngine();
    const physics = await BureauPhysicsWorld.create([0, 0.9, 1.35]);
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('medium', true);
    engine.scene.add(particles.instancedMesh);

    const siteManager = new BureauSiteManager(
      engine,
      physics,
      interaction,
      particles
    );

    const callbacks = {
      officeCallbacks: {
        onInteractProp: () => {},
      },
      fieldSiteCallbacks: {
        availableRupees: () => 500,
        onSpendRupees: () => true,
        isBoardSolved: () => false,
        onInspectItem: () => {},
        onDiscovery: () => {},
        onScareEvent: () => {},
        onReturnToDispatch: () => {},
      },
    };

    const swapRoute: readonly BureauLocationId[] = [
      'bureau_hq',
      'signal_cabin_4',
      'mortuary_annex',
      'quarters_14b',
      'parcel_godown',
      'bureau_hq',
    ];

    try {
      let initialSceneChildrenAfterHq = 0;

      for (let i = 0; i < swapRoute.length; i++) {
        const loc = swapRoute[i]!;
        const adapter = siteManager.loadLocation(loc, callbacks, {
          isInitialLoad: i === 0,
        });

        const drawCalls = countActiveMeshDrawCalls(engine.scene);
        const shadowLights = countActiveShadowCastingLights(engine.scene);
        expect(drawCalls).toBeLessThanOrEqual(55);
        expect(shadowLights).toBeLessThanOrEqual(1);

        if (i === 0) {
          initialSceneChildrenAfterHq = engine.scene.children.length;
        }
        // Returning to HQ after 5 swaps must have exact same top-level scene child count (zero leaked roots)
        if (i === swapRoute.length - 1) {
          expect(engine.scene.children.length).toBe(initialSceneChildrenAfterHq);
          // Verify Phase 7 breaker blackout + Deccan sunrise transitions execute cleanly on BureauOfficeScene
          expect(adapter.officeHandles).not.toBeNull();
          adapter.officeHandles?.setBreakerTripped(true);
          expect(adapter.officeHandles?.getBreakerTripped()).toBe(true);
          adapter.officeHandles?.setEndingAtmosphere('police_sunrise', 1.0);
          expect(adapter.officeHandles?.getEndingAtmosphere()).toEqual({
            mode: 'police_sunrise',
            progress01: 1.0,
          });
        }
      }

      // Direct sanity check on buildBureauOfficeScene disposal
      const standaloneEngine = new BureauEngine();
      const baseChildCount = standaloneEngine.scene.children.length;
      const standalone = buildBureauOfficeScene(
        standaloneEngine,
        physics,
        interaction,
        particles,
        { onInteractProp: () => {} }
      );
      standalone.dispose();
      expect(standaloneEngine.scene.children.length).toBe(baseChildCount);
      standaloneEngine.dispose();
    } finally {
      siteManager.dispose();
      particles.dispose();
      physics.dispose();
      engine.dispose();
    }
  });

  it('supports full Investigation Board workspace editing, sticky notes, red-string labels, cascading deletion, undo/redo, and persistence', () => {
    const storageMap = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
    };
    const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      value: fakeStorage,
      configurable: true,
    });

    const board = new BureauCorkboardSystem();
    const restored = new BureauCorkboardSystem();
    try {
      const initialSnap = board.getSnapshot();
      expect(initialSnap.pins.length).toBeGreaterThanOrEqual(3);
      // Every seeded exhibit must have an authentic procedural evidence plate dataUrl
      for (const pin of initialSnap.pins) {
        expect(pin.dataUrl).toBeDefined();
        expect(pin.dataUrl?.startsWith('data:image/')).toBe(true);
      }

      // Add a detective sticky note, edit its fields & flag, and link it to an existing pin
      const note = board.addStickyNote({
        title: '11:42 Shadow Lead',
        subtitle: 'Signal Cabin 4 Desk',
        backNote: 'Morning shadows contradict the midnight derailment report.',
      });
      expect(note.category).toBe('note');
      expect(note.dataUrl?.startsWith('data:image/')).toBe(true);

      const edited = board.updatePin(note.id, {
        title: '11:42 AM Contradiction',
        flag: 'contradiction',
      });
      expect(edited?.title).toBe('11:42 AM Contradiction');
      expect(edited?.flag).toBe('contradiction');

      const link = board.linkPins(note.id, initialSnap.pins[0]!.id, 'TIMELINE');
      expect(link).not.toBeNull();
      const relabeled = board.updateLinkTag(link!.id, 'PROVES 11:42 AM');
      expect(relabeled?.tag).toBe('PROVES 11:42 AM');

      // Persist & reload into a fresh board instance
      expect(board.saveToStorage()).toBe(true);
      expect(restored.loadFromStorage()).toBe(true);
      const restoredSnap = restored.getSnapshot();
      const restoredNote = restoredSnap.pins.find((p) => p.id === note.id);
      expect(restoredNote?.title).toBe('11:42 AM Contradiction');
      expect(restoredNote?.flag).toBe('contradiction');
      expect(
        restoredSnap.links.some(
          (l) => l.id === link!.id && l.tag === 'PROVES 11:42 AM'
        )
      ).toBe(true);

      // Removing a pin cascades removal of its attached red strings, and Undo/Redo restores both cleanly
      expect(board.removePin(note.id)).toBe(true);
      const afterRemove = board.getSnapshot();
      expect(afterRemove.pins.some((p) => p.id === note.id)).toBe(false);
      expect(afterRemove.links.some((l) => l.id === link!.id)).toBe(false);
      expect(afterRemove.canUndo).toBe(true);

      expect(board.undo()).toBe(true);
      const afterUndo = board.getSnapshot();
      expect(afterUndo.pins.some((p) => p.id === note.id)).toBe(true);
      expect(afterUndo.links.some((l) => l.id === link!.id)).toBe(true);
      expect(afterUndo.canRedo).toBe(true);

      expect(board.redo()).toBe(true);
      expect(board.getSnapshot().pins.some((p) => p.id === note.id)).toBe(false);
    } finally {
      board.dispose();
      restored.dispose();
      Object.defineProperty(globalThis, 'localStorage', {
        value: prevStorage,
        configurable: true,
      });
    }
  });

  it('captures descriptive photographic evidence metadata and maintains sculpted DetectiveAvatar triangle budget', () => {
    const engine = new BureauEngine();
    const cameraInst = new BureauCameraInstrument();
    const avatar = new DetectiveAvatar(DEFAULT_DETECTIVE_WARDROBE_CONFIG);
    const animator = new AvatarAnimator(avatar.joints);

    try {
      cameraInst.setEquipped(true, engine.camera);
      cameraInst.setZoom(2.5);
      const shot = cameraInst.captureSnapshot(null, engine.scene, engine.camera, {
        locationLabel: 'Bureau 13 HQ',
        clockLabel: '11:20 PM',
      });
      expect(shot.dataUrl.startsWith('data:image/')).toBe(true);
      expect(shot.title.length).toBeGreaterThan(4);
      expect(shot.subtitle.length).toBeGreaterThan(4);
      expect(shot.backNote.length).toBeGreaterThan(10);
      expect(shot.zoomLevel).toBeCloseTo(2.5, 2);
      expect(shot.capturedAtLabel).toContain('11:20 PM');

      const triCount = countDetectiveTriangles(avatar.root);
      expect(triCount).toBeGreaterThanOrEqual(1600);
      expect(triCount).toBeLessThanOrEqual(2450);

      for (let step = 0; step < 30; step++) {
        animator.update({
          dtSec: 1 / 60,
          horizontalSpeedMps: step < 15 ? 0 : 2.8,
          crouching: false,
          sprinting: false,
          lookYawOffsetRad: 0.15,
          lookPitchRad: -0.05,
          aimingTool: step >= 15,
          reducedMotion: false,
        });
      }
      expect(Number.isFinite(avatar.joints.headPivot.rotation.y)).toBe(true);
      expect(Number.isFinite(avatar.joints.spinePivot.rotation.y)).toBe(true);
    } finally {
      cameraInst.dispose();
      avatar.dispose();
      engine.dispose();
    }
  });

  it('enforces location-aware 4:3 photography, Darkroom photo ingestion, 4:3 3D Evidence Inspector, and bounded multiplayer photo sync', () => {
    const engine = new BureauEngine();
    const shutterCalls: Array<{ locationId: string; subjectTag: string }> = [];
    const cameraInst = new BureauCameraInstrument();
    const darkroom = new BureauDarkroomInstrument();
    const inspector = new BureauEvidenceInspector();
    const board = new BureauCorkboardSystem();

    try {
      // 1. Facing north inside Bureau HQ detects the Deccan Tea Stall watcher
      cameraInst.setLocation('bureau_hq');
      cameraInst.setEquipped(true, engine.camera);
      engine.camera.position.set(0, 1.65, -1.2);
      engine.camera.lookAt(0, 1.4, -14);
      engine.camera.updateMatrixWorld();
      cameraInst.update(1 / 60, engine.camera, 'bureau_hq', engine.scene);
      expect(cameraInst.getState().aimedAtTeaStall).toBe(true);

      // 2. Same north heading inside Gandhi Hospital Mortuary MUST NOT trigger Tea Stall lock
      cameraInst.setLocation('mortuary_annex');
      cameraInst.update(1 / 60, engine.camera, 'mortuary_annex', engine.scene);
      expect(cameraInst.getState().aimedAtTeaStall).toBe(false);

      const shot = cameraInst.captureSnapshot(null, engine.scene, engine.camera, {
        locationId: 'mortuary_annex',
        locationLabel: 'Gandhi Hospital Mortuary',
        clockLabel: '12:04 AM',
        capturedBy: 'Agent Priya',
        onShutter: (ev) => {
          shutterCalls.push({
            locationId: ev.locationId,
            subjectTag: ev.subjectTag,
          });
        },
      });
      expect(shot.aspectRatio).toBe('4:3');
      expect(shot.locationId).toBe('mortuary_annex');
      expect(shot.capturedBy).toBe('Agent Priya');
      expect(shot.isMinute0TeaStallShot).toBe(false);
      expect(shot.syncDataUrl.length).toBeLessThanOrEqual(
        BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS
      );
      expect(shutterCalls.length).toBe(1);
      expect(shutterCalls[0]!.locationId).toBe('mortuary_annex');

      // 3. Darkroom accepts captured 35mm SLR photos into its film strip tray
      const registeredNeg = darkroom.registerCapturedPhoto(shot);
      const drSnap = darkroom.getSnapshot();
      expect(drSnap.negatives.some((n) => n.id === registeredNeg.id)).toBe(true);
      darkroom.selectNegative(registeredNeg.id);
      darkroom.dipInDeveloperTray();
      for (let i = 0; i < 40; i++) darkroom.update(0.05);
      expect(
        darkroom
          .getSnapshot()
          .negatives.find((n) => n.id === registeredNeg.id)?.developed01
      ).toBeGreaterThan(0.5);

      // 4. 3D Evidence Inspector mounts a true 4:3 (0.24 x 0.18) ArchivalPhoto4x3Window mesh
      inspector.open({
        id: shot.id,
        kind: 'polaroid_photo',
        title: shot.title,
        subtitle: shot.subtitle,
        description: shot.description,
        frontCaption: shot.description,
        backNote: shot.backNote,
        capturedAtLabel: shot.capturedAtLabel,
        locationLabel: shot.locationLabel,
        capturedBy: shot.capturedBy,
        customFrontDataUrl: shot.dataUrl,
      });
      const photoMesh = inspector.root.getObjectByName(
        'ArchivalPhoto4x3Window'
      ) as THREE.Mesh | undefined;
      expect(photoMesh).toBeDefined();
      const geoParams = (photoMesh?.geometry as THREE.PlaneGeometry).parameters;
      expect(geoParams.width / geoParams.height).toBeCloseTo(4 / 3, 4);

      // 5. Protocol & Server strictly enforce photo dataUrl size cap and relay valid photos + sticky notes
      const validPayload = JSON.stringify({
        v: 1,
        t: 'bureau:corkboard_pin',
        pinId: shot.id,
        title: shot.title,
        subtitle: shot.subtitle,
        description: shot.description,
        category: 'photo',
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
        locationId: 'mortuary_annex',
        subjectTag: shot.subjectTag,
        capturedBy: 'Agent Priya',
        capturedAtLabel: shot.capturedAtLabel,
        zoomLabel: '1.0x',
        flag: 'key_lead',
        u: 0.42,
        vCoord: 0.55,
      });
      const parsedValid = parseInboundClientJson(validPayload);
      expect(parsedValid.ok).toBe(true);

      const oversizedPayload = JSON.stringify({
        v: 1,
        t: 'bureau:corkboard_pin',
        pinId: 'photo_too_large',
        title: 'Too Large',
        subtitle: 'Oversized JPEG',
        category: 'photo',
        dataUrl: `data:image/jpeg;base64,${'A'.repeat(BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS + 64)}`,
        u: 0.5,
        vCoord: 0.5,
      });
      expect(parseInboundClientJson(oversizedPayload).ok).toBe(false);

      const malformedPayload = JSON.stringify({
        v: 1,
        t: 'bureau:corkboard_pin',
        pinId: 'photo_bad_url',
        title: 'Bad URL',
        subtitle: 'Not an image',
        category: 'photo',
        dataUrl: 'javascript:alert(1)',
        u: 0.5,
        vCoord: 0.5,
      });
      expect(parseInboundClientJson(malformedPayload).ok).toBe(false);

      // Server relays synced photo dataUrl and 'note' category into CorkboardSystem
      const seat1 = createTestSeat('p1', 'Priya', 1);
      const seat2 = createTestSeat('p2', 'Kabir', 2);
      const room = createTestRoom([seat1, seat2]);
      const sent: ServerMessage[] = [];
      const adapter = new BureauRoomAdapter(
        room,
        {
          sessionMinutes: 35,
          maxPlayers: 6,
          voiceMode: 'spatial_radio',
          roleAssignment: 'auto',
        },
        {
          sendToSeat: (_seat, msg) => sent.push(msg),
          broadcastSystemChat: () => {},
        }
      );

      try {
        adapter.start();
        if (parsedValid.ok && parsedValid.message.t === 'bureau:corkboard_pin') {
          adapter.handleClientMessage(seat1, 'c1', parsedValid.message);
        }
        const parsedNote = parseInboundClientJson(
          JSON.stringify({
            v: 1,
            t: 'bureau:corkboard_pin',
            pinId: 'note_team_1',
            title: 'Size 7 Mismatch',
            subtitle: 'Mortuary Note',
            category: 'note',
            backNote: 'Check Railway ID Size 10.',
            flag: 'contradiction',
            u: 0.65,
            vCoord: 0.4,
          })
        );
        expect(parsedNote.ok).toBe(true);
        if (parsedNote.ok && parsedNote.message.t === 'bureau:corkboard_pin') {
          adapter.handleClientMessage(seat2, 'c2', parsedNote.message);
        }

        const latestState = [...sent]
          .reverse()
          .find((m): m is BureauStateServerMessage => m.t === 'bureau:state');
        expect(latestState).toBeDefined();
        const syncedPhoto = latestState!.evidenceState.pins.find(
          (p) => p.id === shot.id
        );
        expect(syncedPhoto?.dataUrl).toBe(
          'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/'
        );
        expect(syncedPhoto?.capturedBy).toBe('Agent Priya');
        expect(
          latestState!.evidenceState.pins.some(
            (p) => p.id === 'note_team_1' && p.category === 'note'
          )
        ).toBe(true);

        board.applyServerEvidenceSync(
          latestState!.evidenceState.pins,
          latestState!.evidenceState.links,
          latestState!.evidenceState.boardSolved
        );
        const clientPhoto = board
          .getSnapshot()
          .pins.find((p) => p.id === shot.id);
        expect(clientPhoto?.dataUrl).toBe(
          'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/'
        );
        expect(clientPhoto?.capturedBy).toBe('Agent Priya');
      } finally {
        adapter.dispose();
      }
    } finally {
      board.dispose();
      inspector.dispose();
      darkroom.dispose();
      cameraInst.dispose();
      engine.dispose();
    }
  });

  it('Phase 2 Overhaul: sculpted DetectiveAvatar anatomy/materials, AvatarAnimator gestures, and Living Room 13 DetectiveNpcController', async () => {
    // 1. Verify sculpted DetectiveAvatar anatomy, procedural normal maps, contact shadow disc, and triangle budget [1600, 2450]
    const avatar = new DetectiveAvatar(DEFAULT_DETECTIVE_WARDROBE_CONFIG);
    try {
      const contactShadow = avatar.root.getObjectByName(
        'DetectiveContactShadowDisc'
      );
      expect(contactShadow).toBeDefined();

      let normalMappedMeshes = 0;
      avatar.root.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh &&
          obj.material instanceof THREE.MeshStandardMaterial &&
          obj.material.normalMap
        ) {
          normalMappedMeshes += 1;
        }
      });
      expect(normalMappedMeshes).toBeGreaterThanOrEqual(3);

      const combos = [
        { outfit: 'trench_coat', hairstyle: 'swept_classic', accessory: 'tortoiseshell_glasses' },
        { outfit: 'suspenders_shirt', hairstyle: 'shoulder_bob', accessory: 'classic_aviators' },
        { outfit: 'deccan_field_jacket', hairstyle: 'messy_detective', accessory: 'press_scarf' },
        { outfit: 'corduroy_blazer', hairstyle: 'curly_volume', accessory: 'brass_wristwatch' },
        { outfit: 'trench_coat', hairstyle: 'bun_ponytail', accessory: 'newsboy_cap' },
        { outfit: 'corduroy_blazer', hairstyle: 'short_fade', accessory: 'vintage_fedora' },
      ] as const;

      for (const combo of combos) {
        avatar.applyWardrobeConfig({
          ...DEFAULT_DETECTIVE_WARDROBE_CONFIG,
          ...combo,
        });
        const tris = countDetectiveTriangles(avatar.root);
        expect(tris).toBeGreaterThanOrEqual(1600);
        expect(tris).toBeLessThanOrEqual(2450);
      }

      // 2. Verify AvatarAnimator shoulder breathing, contrapposto weight shift, eyelid squint, nod pulse, and 9 contextual gesture poses
      const animator = new AvatarAnimator(avatar.joints);
      const gestures = [
        'default',
        'studying_board',
        'reading_dossier',
        'watching_window',
        'checking_archive',
        'conversing',
        'camera_recoil',
        'phone_alert',
        'urgent_torch',
      ] as const;
      for (const gesturePose of gestures) {
        animator.update({
          dtSec: 0.1,
          horizontalSpeedMps: 0,
          crouching: false,
          sprinting: false,
          aimingTool: gesturePose === 'urgent_torch',
          gesturePose,
          nodPulse01: gesturePose === 'conversing' ? 0.8 : 0,
        });
      }
      expect(avatar.joints.leftUpperArmPivot.rotation.x).toBeLessThan(-0.3);
    } finally {
      avatar.dispose();
    }

    // 3. Verify Living Room 13 DetectiveNpcController inside BureauOfficeScene
    const engine = new BureauEngine();
    const physics = await BureauPhysicsWorld.create();
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem();
    const dialogueLog: Array<{ speaker: string; line: string }> = [];
    const inspectionLog: Array<{ title: string; detail: string }> = [];

    const office = buildBureauOfficeScene(
      engine,
      physics,
      interaction,
      particles,
      {
        onNpcDialogue: (speaker, line) => dialogueLog.push({ speaker, line }),
        onInspectItem: (title, detail) => inspectionLog.push({ title, detail }),
      }
    );
    const cameraInst = new BureauCameraInstrument();

    try {
      const npc = office.detectiveNpc;
      expect(npc.getSnapshot().currentStation).toBe('CHECKING_ARCHIVE_SHELF');
      expect(countActiveMeshDrawCalls(engine.scene)).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);

      // Step the office while player is far away in the darkroom so NPC finishes station 0 and walks to station 1 (STUDYING_CORKBOARD)
      for (let i = 0; i < 160; i++) {
        office.update(0.1, false, [-7.0, 0.9, 0.0]);
      }
      expect(npc.getSnapshot().currentStation).toBe('STUDYING_CORKBOARD');

      // Player approaches within < 2.4m of Vikram's current position: NPC pauses and turns to make eye contact
      const npcPos = npc.getSnapshot().position;
      for (let i = 0; i < 15; i++) {
        office.update(0.1, false, [npcPos[0], 0.9, npcPos[2] - 1.4]);
      }
      expect(npc.getSnapshot().isPlayerNearby).toBe(true);
      expect(npc.getSnapshot().activeGesturePose).toBe('conversing');

      // Aim 35mm SLR camera directly at Senior Inspector Vikram and snap a photo
      cameraInst.setLocation('bureau_hq');
      cameraInst.setEquipped(true, engine.camera);
      engine.camera.position.set(npcPos[0], 1.5, npcPos[2] - 1.8);
      engine.camera.lookAt(npcPos[0], 1.45, npcPos[2]);
      engine.camera.updateMatrixWorld(true);
      cameraInst.update(1 / 60, engine.camera, 'bureau_hq', engine.scene);
      expect(cameraInst.getState().activeSubjectTag).toBe(
        'senior_detective_vikram'
      );

      const shot = cameraInst.captureSnapshot(null, engine.scene, engine.camera, {
        locationId: 'bureau_hq',
        locationLabel: 'Bureau 13 HQ',
        clockLabel: '00:14 AM',
      });
      expect(shot.subjectTag).toBe('senior_detective_vikram');
      office.update(0.1, false, [npcPos[0], 0.9, npcPos[2] - 1.4]);
      expect(npc.getSnapshot().photoReactionTimerSec).toBeGreaterThan(1.0);
      expect(npc.getSnapshot().activeGesturePose).toBe('camera_recoil');
      expect(
        dialogueLog.some((d) =>
          d.speaker.includes('Senior Inspector Vikram')
        )
      ).toBe(true);

      // Trigger story events (Red Line 2 ringing, Roll #09 discovered, 04:05 AM breaker tripped)
      const prevCount = dialogueLog.length;
      office.setLine2Ringing(true);
      office.flipCardboardBoxForAct3(true);
      office.setBreakerTripped(true);
      office.update(0.1, false, [-7.0, 0.9, 0.0]);
      expect(dialogueLog.length).toBeGreaterThanOrEqual(prevCount + 3);
      expect(npc.getSnapshot().activeGesturePose).toBe('urgent_torch');
    } finally {
      cameraInst.dispose();
      office.dispose();
      particles.dispose();
      physics.dispose();
      engine.dispose();
    }
  });

  it('Phase 3 Overhaul: Room 13 architectural wainscot, under-furniture vertex AO, detective storytelling prop batches, CRT phosphor screen, lamp-cone dust motes, and ceiling-fan light modulation within <= 55 draw calls', async () => {
    const engine = new BureauEngine('high');
    const physics = await BureauPhysicsWorld.create();
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('high', false);
    const office = buildBureauOfficeScene(
      engine,
      physics,
      interaction,
      particles
    );

    try {
      // 1. Strict draw-call budget (<= 55) and single shadow-casting light (=== 1)
      const drawCalls = countActiveMeshDrawCalls(engine.scene);
      expect(drawCalls).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);

      // 2. Shared ProceduralMaterialFactory materials are tagged and cached
      const teakMat = engine.materialFactory.getMaterial('worn_teak_floorboards');
      expect(teakMat.userData.sharedFactoryMaterial).toBe(true);

      // 3. Merged architectural & storytelling prop batches have baked vertex AO colors and high prop density
      const teakMesh = office.roomRoot.getObjectByName(
        'HQ_MergedTeakWoodwork'
      ) as THREE.Mesh | undefined;
      const ironMesh = office.roomRoot.getObjectByName(
        'HQ_MergedOxidizedIron'
      ) as THREE.Mesh | undefined;
      const brassMesh = office.roomRoot.getObjectByName(
        'HQ_MergedBrassFixtures'
      ) as THREE.Mesh | undefined;
      const manilaMesh = office.roomRoot.getObjectByName(
        'HQ_MergedHangingFilmAndPaper'
      ) as THREE.Mesh | undefined;
      const crtScreen = office.roomRoot.getObjectByName(
        'ArchivistCrtPhosphorScreen'
      ) as THREE.Mesh | undefined;

      expect(teakMesh).toBeDefined();
      expect(ironMesh).toBeDefined();
      expect(brassMesh).toBeDefined();
      expect(manilaMesh).toBeDefined();
      expect(crtScreen).toBeDefined();

      // Verify under-furniture and corner baked vertex AO produces darkened contact shadow vertices (< 0.72)
      const teakColors = teakMesh!.geometry.getAttribute('color');
      expect(teakColors).toBeDefined();
      let minAo = 1.0;
      let maxAo = 0.0;
      for (let i = 0; i < teakColors.count; i++) {
        const c = teakColors.getX(i);
        if (c < minAo) minAo = c;
        if (c > maxAo) maxAo = c;
      }
      expect(minAo).toBeLessThan(0.7);
      expect(maxAo).toBeGreaterThan(0.9);

      // Verify lampConeOrigin anchor is wired to the warm tungsten Banker's Lamp pool
      const lampOrigin = particles.getLampConeOrigin();
      expect(lampOrigin).not.toBeNull();
      expect(lampOrigin![0]).toBeCloseTo(0.78, 2);
      expect(lampOrigin![2]).toBeCloseTo(-1.68, 2);

      // 4. Verify ceiling-fan 3-blade shadow/light modulation and CRT phosphor hum during office.update()
      const initialIntensity = engine.roomShadowLight.intensity;
      office.update(0.08, false, [0, 0.9, 1.35]);
      particles.update(0.08, 0, [0, 1.6, 0]);
      expect(engine.roomShadowLight.intensity).not.toBe(initialIntensity);
      expect(engine.roomShadowLight.intensity).toBeGreaterThan(24.5);
      expect(engine.roomShadowLight.intensity).toBeLessThan(27.5);
    } finally {
      office.dispose();
      particles.dispose();
      physics.dispose();
      engine.dispose();
    }
  });

  it('verifies Phase 4 Darkroom Studio Glass workflow: contextual step guide, primary action transitions, Tone & Optics reset, forensic tool toggles, and print export to Board', () => {
    const discoveries: Array<{
      id: string;
      title: string;
      dataUrl?: string;
    }> = [];
    const darkroom = new BureauDarkroomInstrument({
      onDiscovery: (finding) => {
        discoveries.push({
          id: finding.id,
          title: finding.title,
          dataUrl: finding.dataUrl,
        });
      },
    });
    const board = new BureauCorkboardSystem();

    try {
      // 1. Initial state on Negative Strip #04 (undeveloped)
      const snap0 = darkroom.getSnapshot();
      expect(snap0.activeNegativeId).toBe(TRACK4_SHADOW_NEGATIVE_ID);
      expect(snap0.primaryActionKind).toBe('develop_film');
      expect(snap0.primaryActionLabel).toBe('Develop Film');
      expect(snap0.chemicalStatusLabel).toBe('Undeveloped Silver-Gelatin Sheet');
      expect(snap0.contextualStepGuide).toContain('Dip Negative Strip #04');
      expect(snap0.settings.protractorOn).toBe(true);

      // 2. Dip in developer tray and advance chemical emergence to 100%
      expect(darkroom.dipInDeveloperTray()).toBe(true);
      expect(darkroom.getSnapshot().isDipping).toBe(true);
      expect(darkroom.getSnapshot().chemicalStatusLabel).toContain(
        'Chemical Bath Active'
      );
      for (let i = 0; i < 30; i++) {
        darkroom.update(0.1);
      }

      const snapDeveloped = darkroom.getSnapshot();
      expect(snapDeveloped.isDipping).toBe(false);
      expect(snapDeveloped.primaryActionKind).toBe('align_shadow_protractor');
      expect(snapDeveloped.primaryActionLabel).toBe(
        'Align Shadow Protractor (67°)'
      );

      // 3. Adjust Tone & Optics (Exposure & Contrast) and verify 1-click Reset
      darkroom.updateSettings({ exposure: 0.45, contrast: 1.85 });
      expect(darkroom.getSnapshot().settings.exposure).toBeCloseTo(0.45, 2);
      expect(darkroom.getSnapshot().settings.contrast).toBeCloseTo(1.85, 2);
      darkroom.resetToneAndOptics();
      expect(darkroom.getSnapshot().settings.exposure).toBeCloseTo(0.0, 2);
      expect(darkroom.getSnapshot().settings.contrast).toBeCloseTo(1.15, 2);

      // 4. Toggle Shadow Protractor OFF then back ON at 67° to verify 11:42 AM shadow clue
      darkroom.updateSettings({ protractorOn: false });
      expect(darkroom.getSnapshot().settings.protractorOn).toBe(false);
      darkroom.updateSettings({
        protractorOn: true,
        protractorAngleDeg: 67,
        contrast: 1.25,
      });
      const snapTrack4Solved = darkroom.getSnapshot();
      expect(snapTrack4Solved.settings.protractorOn).toBe(true);
      expect(snapTrack4Solved.primaryActionKind).toBe('save_print_to_board');
      expect(snapTrack4Solved.primaryActionLabel).toBe(
        'Save Enhanced Print to Board'
      );
      expect(snapTrack4Solved.activeFindingSummary).toContain('67° west shadow');
      expect(
        discoveries.some((d) => d.id === 'pin_darkroom_shadow_1142am')
      ).toBe(true);

      // 5. Unlock & select Roll #09, develop in bath, then apply Negative Invert & UV Inspection
      darkroom.unlockRoll09();
      expect(darkroom.selectNegative(ROLL_09_BRIBE_NEGATIVE_ID)).toBe(true);
      const snapRoll09Init = darkroom.getSnapshot();
      expect(snapRoll09Init.primaryActionKind).toBe('develop_film');
      expect(snapRoll09Init.settings.protractorOn).toBe(false);
      expect(snapRoll09Init.contextualStepGuide).toContain('Negative Invert');

      darkroom.dipInDeveloperTray();
      for (let i = 0; i < 30; i++) {
        darkroom.update(0.1);
      }

      const snapRoll09Dev = darkroom.getSnapshot();
      expect(snapRoll09Dev.primaryActionKind).toBe('apply_negative_invert');
      expect(snapRoll09Dev.primaryActionLabel).toBe('Apply Negative Invert');

      darkroom.updateSettings({ negativeInvert: true, uvLampOn: true });
      const snapRoll09Inverted = darkroom.getSnapshot();
      expect(snapRoll09Inverted.primaryActionKind).toBe('save_print_to_board');
      expect(snapRoll09Inverted.activeFindingSummary).toContain(
        'Inspector Pratap paying Subba Rao'
      );
      expect(snapRoll09Inverted.chemicalStatusLabel).toContain(
        'Negative Invert'
      );
      expect(snapRoll09Inverted.chemicalStatusLabel).toContain('UV 365nm');
      expect(
        discoveries.some((d) => d.id === 'pin_darkroom_roll09_bribe')
      ).toBe(true);

      // 6. Export enhanced print and save to Investigation Board
      const exportedUrl = darkroom.exportDevelopedDataUrl(640, 480);
      expect(exportedUrl).not.toBeNull();
      expect(exportedUrl!.startsWith('data:image/')).toBe(true);
      const pinned = board.pinEvidence({
        id: 'darkroom_enhanced_roll09_test',
        title: 'Roll #09 — Overexposed "Blank White" Print (Inverted)',
        subtitle: 'Darkroom Print · Hidden Under Cardboard Box · 11:42 AM',
        category: 'darkroom',
        dataUrl: exportedUrl ?? undefined,
        backNote: snapRoll09Inverted.activeFindingSummary ?? '',
      });
      expect(pinned.dataUrl).toBe(exportedUrl);
      expect(
        board
          .getSnapshot()
          .pins.some((p) => p.id === 'darkroom_enhanced_roll09_test')
      ).toBe(true);
    } finally {
      darkroom.dispose();
      board.dispose();
    }
  });

  it('verifies Phase 5 Investigation Board workspace: rearrange, connect/disconnect clues, story-connection milestones, edit descriptions, unpin/delete with Case File Drawer recovery, 20+ step undo stack, and 2-peer multiplayer sync', () => {
    const boardA = new BureauCorkboardSystem();
    const boardB = new BureauCorkboardSystem();

    const memoryStorageMap = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return memoryStorageMap.size;
      },
      clear: () => memoryStorageMap.clear(),
      getItem: (key: string) => memoryStorageMap.get(key) ?? null,
      key: (idx: number) => Array.from(memoryStorageMap.keys())[idx] ?? null,
      removeItem: (key: string) => {
        memoryStorageMap.delete(key);
      },
      setItem: (key: string, val: string) => {
        memoryStorageMap.set(key, val);
      },
    };

    const peerASeat = createTestSeat('p1', 'Detective Aarav', 1);
    const peerBSeat = createTestSeat('p2', 'Detective Meera', 2);
    const room = createTestRoom([peerASeat, peerBSeat]);
    let latestStateMsg: BureauStateServerMessage | null = null;

    const adapter = new BureauRoomAdapter(
      room,
      {
        sessionMinutes: 35,
        maxPlayers: 6,
        voiceMode: 'spatial_radio',
        roleAssignment: 'auto',
      },
      {
        sendToSeat: (_seat, msg) => {
          if (msg.t === 'bureau:state') {
            latestStateMsg = msg;
          }
        },
        broadcastSystemChat: () => {},
      }
    );

    try {
      adapter.start();

      // 1. Add sticky note + edit title, subtitle, description, backNote, and flag
      const note = boardA.addStickyNote({
        title: 'Chappal Size Contradiction',
        subtitle: 'Locker #07 vs Quarters 14B',
        description: 'Left Size 7 leather strap vs Keshav Size 10 boots',
        backNote: 'Body in Locker #07 is Subba Rao, not Keshav!',
        flag: 'contradiction',
      });
      expect(note.description).toContain('Size 7');

      const updatedNote = boardA.updatePin(note.id, {
        description:
          'Verified Size 7 Left Bata Chappal matches Subba Rao shoe size.',
        flag: 'verified',
      });
      expect(updatedNote?.description).toContain('Verified Size 7');
      expect(updatedNote?.flag).toBe('verified');

      // 2. Pin Roll #09 inverted print and link it to Yard 4 Schematic -> verify story connection & milestone
      const roll09Pin = boardA.pinEvidence({
        id: 'pin_darkroom_roll09_bribe',
        title: 'Roll #09 — Overexposed "Blank White" Print (Inverted)',
        subtitle: '11:42 AM Daylight Payoff',
        category: 'darkroom',
        description: 'Pratap handing cash envelope to Subba Rao at Yard 4.',
      });
      expect(isStoryCriticalPin(roll09Pin)).toBe(true);

      const yard4Pin = boardA
        .getSnapshot()
        .pins.find((p) => p.id === 'pin_yard4_schematic')!;
      const storyEval = evaluateStoryConnection(roll09Pin, yard4Pin);
      expect(storyEval.verifiedStoryConnection).toBe(true);

      const storyLink = boardA.linkPins(roll09Pin.id, yard4Pin.id);
      expect(storyLink).not.toBeNull();
      expect(storyLink?.verifiedStoryConnection).toBe(true);
      expect(boardA.getSnapshot().completedMilestones).toContain(
        storyEval.milestoneTitle
      );

      // Disconnect and undo to restore link
      expect(boardA.unlinkPins(storyLink!.id)).toBe(true);
      expect(
        boardA.getSnapshot().links.some((l) => l.id === storyLink!.id)
      ).toBe(false);
      expect(boardA.undo()).toBe(true);
      expect(
        boardA.getSnapshot().links.some((l) => l.id === storyLink!.id)
      ).toBe(true);

      // 3. Unpin & Confirmed Delete with Case File Drawer recovery (never soft-locks story-critical pins)
      expect(boardA.removePin('pin_clock_1142')).toBe(false); // Unconfirmed deletion blocked
      expect(
        boardA.removePin('pin_clock_1142', {
          mode: 'delete',
          confirmStoryCritical: true,
        })
      ).toBe(true);
      expect(
        boardA.getSnapshot().pins.some((p) => p.id === 'pin_clock_1142')
      ).toBe(false);
      // Story-critical pin is safely archived in unpinnedPins (Case File Drawer)
      expect(
        boardA.getSnapshot().unpinnedPins.some((p) => p.id === 'pin_clock_1142')
      ).toBe(true);

      // Restore from Case File Drawer with 1 click
      const restoredClock = boardA.restoreUnpinnedPin('pin_clock_1142');
      expect(restoredClock?.id).toBe('pin_clock_1142');
      expect(
        boardA.getSnapshot().pins.some((p) => p.id === 'pin_clock_1142')
      ).toBe(true);
      expect(
        boardA.getSnapshot().unpinnedPins.some((p) => p.id === 'pin_clock_1142')
      ).toBe(false);

      // 4. 20+ step Undo stack verification (drag-moves + edits)
      for (let step = 0; step < 22; step++) {
        boardA.beginMovePin(note.id);
        boardA.movePin(note.id, 0.15 + step * 0.03, 0.22 + (step % 5) * 0.1);
        boardA.commitMovePin();
      }
      expect(boardA.getSnapshot().undoDepth).toBeGreaterThanOrEqual(20);
      for (let step = 0; step < 5; step++) {
        expect(boardA.undo()).toBe(true);
      }
      expect(boardA.redo()).toBe(true);

      // 5. Persistence across closing/reopening via localStorage (including unpinnedPins & milestones)
      boardA.unpinPin(note.id);
      expect(boardA.saveToStorage(memoryStorage)).toBe(true);
      const reloadedBoard = new BureauCorkboardSystem();
      expect(reloadedBoard.loadFromStorage(memoryStorage)).toBe(true);
      expect(
        reloadedBoard.getSnapshot().unpinnedPins.some((p) => p.id === note.id)
      ).toBe(true);
      expect(reloadedBoard.getSnapshot().completedMilestones).toContain(
        storyEval.milestoneTitle
      );
      reloadedBoard.dispose();

      // 6. Full 2-peer multiplayer sync via BureauRoomAdapter
      // Peer A adds note, moves it, links it, unpins it, and triggers server undo
      adapter.handleClientMessage(peerASeat, 'conn-p1', {
        v: 1,
        t: 'bureau:corkboard_pin',
        action: 'upsert',
        pinId: 'note_mp_sync_01',
        title: 'Multiplayer Deduction #01',
        subtitle: 'Synced Note',
        description: '0.18s Crossing Bell Delay',
        category: 'note',
        backNote: 'Caller is inside Bureau 13 building',
        flag: 'key_lead',
        u: 0.64,
        vCoord: 0.44,
      });
      adapter.handleClientMessage(peerASeat, 'conn-p1', {
        v: 1,
        t: 'bureau:corkboard_link',
        action: 'add',
        linkId: 'link_note_mp_sync_01_pin_clock_1142',
        fromPinId: 'note_mp_sync_01',
        toPinId: 'pin_clock_1142',
        tag: '0.18s Bell Match',
      });

      expect(latestStateMsg).not.toBeNull();
      boardB.applyServerEvidenceSync(
        latestStateMsg!.evidenceState.pins,
        latestStateMsg!.evidenceState.links,
        latestStateMsg!.evidenceState.boardSolved,
        latestStateMsg!.evidenceState.unpinnedPins
      );
      const peerBPin = boardB
        .getSnapshot()
        .pins.find((p) => p.id === 'note_mp_sync_01');
      expect(peerBPin?.title).toBe('Multiplayer Deduction #01');
      expect(peerBPin?.description).toBe('0.18s Crossing Bell Delay');
      expect(
        boardB
          .getSnapshot()
          .links.some((l) => l.tag === '0.18s Bell Match')
      ).toBe(true);

      // Peer A unpins note_mp_sync_01 -> Peer B sees it in unpinnedPins
      adapter.handleClientMessage(peerASeat, 'conn-p1', {
        v: 1,
        t: 'bureau:corkboard_pin',
        action: 'unpin',
        pinId: 'note_mp_sync_01',
      });
      boardB.applyServerEvidenceSync(
        latestStateMsg!.evidenceState.pins,
        latestStateMsg!.evidenceState.links,
        latestStateMsg!.evidenceState.boardSolved,
        latestStateMsg!.evidenceState.unpinnedPins
      );
      expect(
        boardB.getSnapshot().pins.some((p) => p.id === 'note_mp_sync_01')
      ).toBe(false);
      expect(
        boardB
          .getSnapshot()
          .unpinnedPins.some((p) => p.id === 'note_mp_sync_01')
      ).toBe(true);

      // Peer A triggers server undo -> Peer B sees note_mp_sync_01 and its red string restored on the board
      adapter.handleClientMessage(peerASeat, 'conn-p1', {
        v: 1,
        t: 'bureau:corkboard_pin',
        action: 'undo',
        pinId: '_board_history_',
      });
      boardB.applyServerEvidenceSync(
        latestStateMsg!.evidenceState.pins,
        latestStateMsg!.evidenceState.links,
        latestStateMsg!.evidenceState.boardSolved,
        latestStateMsg!.evidenceState.unpinnedPins
      );
      expect(
        boardB.getSnapshot().pins.some((p) => p.id === 'note_mp_sync_01')
      ).toBe(true);
      expect(
        boardB
          .getSnapshot()
          .links.some((l) => l.tag === '0.18s Bell Match')
      ).toBe(true);
    } finally {
      adapter.dispose();
      boardA.dispose();
      boardB.dispose();
    }
  });

  it('Phase 6: enforces layered exterior vistas, monsoon sky domes, site-specific props & audio profiles, <= 55 draw calls, 1 shadow caster, and zero VRAM leaks across 6+ site swaps', async () => {
    const engine = new BureauEngine();
    const physics = await BureauPhysicsWorld.create([0, 0.9, 1.35]);
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('medium', true);
    engine.scene.add(particles.instancedMesh);
    const audio = new BureauAudioEngine();
    const siteManager = new BureauSiteManager(
      engine,
      physics,
      interaction,
      particles
    );

    const callbacks = {
      officeCallbacks: {
        onInteractProp: () => {},
      },
      fieldSiteCallbacks: {
        availableRupees: () => 500,
        onSpendRupees: () => true,
        isBoardSolved: () => false,
        onInspectItem: () => {},
        onDiscovery: () => {},
        onScareEvent: () => {},
        onReturnToDispatch: () => {},
      },
    };

    try {
      // 1. Verify Bureau 13 HQ exterior street vista, monsoon sky dome, and 17-part Raincoat Watcher batch
      const hqAdapter = siteManager.loadLocation('bureau_hq', callbacks, {
        isInitialLoad: true,
      });
      hqAdapter.update(0.05, {
        reducedMotion: false,
        flashlightEnabled: true,
        flashlightOrigin: [0, 1.6, -2.5],
        flashlightDirection: [0, 0, -1],
        playerPosition: [0, 0.9, 1.35],
      });
      const hqDrawCalls = countActiveMeshDrawCalls(engine.scene);
      const hqShadowCasters = countActiveShadowCastingLights(engine.scene);
      expect(hqDrawCalls).toBeLessThanOrEqual(55);
      expect(hqShadowCasters).toBe(1);
      expect(
        engine.scene.getObjectByName('HQ_ExteriorMonsoonSkyDome')
      ).toBeDefined();
      expect(
        engine.scene.getObjectByName(
          'HQ_MergedDarkCurtainAndRaincoatSilhouette'
        )
      ).toBeDefined();

      // 2. Verify Signal Cabin 4 exterior Yard 4 vista, sky dome, signal aspects, and articulated Raincoat Watcher
      siteManager.loadLocation('signal_cabin_4', callbacks);
      const signalDrawCalls = countActiveMeshDrawCalls(engine.scene);
      expect(signalDrawCalls).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      expect(
        engine.scene.getObjectByName('SecunderabadExteriorVista_signal_yard')
      ).toBeDefined();
      expect(
        engine.scene.getObjectByName('ExteriorMonsoonSkyDome_signal_yard')
      ).toBeDefined();
      expect(
        engine.scene.getObjectByName(
          'ExteriorWarmWindowsAndSignalAspects_signal_yard'
        )
      ).toBeDefined();
      const watcherMesh = engine.scene.getObjectByName(
        'FogTrackRaincoatWatcher20m'
      ) as THREE.Mesh | undefined;
      expect(watcherMesh).toBeDefined();
      // Articulated 16-part watcher silhouette has > 250 vertices instead of a 2-primitive cylinder+sphere
      expect(
        watcherMesh?.geometry.attributes.position?.count ?? 0
      ).toBeGreaterThan(250);

      // 3. Verify Gandhi Mortuary Annex ward signage, grounded lockers, pipework, and Narsing proximity reaction
      const mortuaryAdapter = siteManager.loadLocation(
        'mortuary_annex',
        callbacks
      );
      mortuaryAdapter.update(0.05, {
        reducedMotion: false,
        flashlightEnabled: true,
        flashlightOrigin: [0, 1.5, -4.2],
        flashlightDirection: [0, 0, -1],
        playerPosition: [0, 0.9, -4.2],
      });
      const mortuaryDrawCalls = countActiveMeshDrawCalls(engine.scene);
      expect(mortuaryDrawCalls).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      expect(
        engine.scene.getObjectByName('GandhiHospitalMortuaryWardSignage')
      ).toBeDefined();
      expect(
        engine.scene.getObjectByName('MortuarySteelLockersAndGurney')
      ).toBeDefined();

      // 4. Verify Keshav's Quarters 14B exterior Lallaguda Colony courtyard vista, shuttered rain window, and 24 film strips
      const quartersAdapter = siteManager.loadLocation(
        'quarters_14b',
        callbacks
      );
      quartersAdapter.update(0.04, {
        reducedMotion: false,
        flashlightEnabled: true,
        flashlightOrigin: [-2.2, 1.6, -2.5],
        flashlightDirection: [0, 0, -1],
        playerPosition: [-2.2, 0.9, -1.2],
      });
      const quartersDrawCalls = countActiveMeshDrawCalls(engine.scene);
      expect(quartersDrawCalls).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      expect(
        engine.scene.getObjectByName(
          'SecunderabadExteriorVista_colony_courtyard'
        )
      ).toBeDefined();
      expect(
        engine.scene.getObjectByName('QuartersNorthShutteredRainWindow')
      ).toBeDefined();

      // 5. Verify Platform 6 Godown exterior Platform 6 vista, roof trusses, stenciled crates, and Pratap animation
      const godownAdapter = siteManager.loadLocation(
        'parcel_godown',
        callbacks
      );
      godownAdapter.update(0.05, {
        reducedMotion: false,
        flashlightEnabled: true,
        flashlightOrigin: [0, 1.5, 1.8],
        flashlightDirection: [0, 0, -1],
        playerPosition: [0, 0.9, 1.8],
      });
      const godownDrawCalls = countActiveMeshDrawCalls(engine.scene);
      expect(godownDrawCalls).toBeLessThanOrEqual(55);
      expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      expect(
        engine.scene.getObjectByName(
          'SecunderabadExteriorVista_platform_godown'
        )
      ).toBeDefined();
      expect(
        engine.scene.getObjectByName('GodownToweringFreightCrates')
      ).toBeDefined();

      // 6. Verify 6+ rapid site transitions leave zero lingering mesh draw calls or extra shadow lights
      const cycleOrder: readonly BureauLocationId[] = [
        'signal_cabin_4',
        'mortuary_annex',
        'quarters_14b',
        'parcel_godown',
        'signal_cabin_4',
        'bureau_hq',
      ];
      for (const locId of cycleOrder) {
        siteManager.loadLocation(locId, callbacks);
        expect(countActiveMeshDrawCalls(engine.scene)).toBeLessThanOrEqual(55);
        expect(countActiveShadowCastingLights(engine.scene)).toBe(1);
      }
      // Returning to Bureau 13 HQ after 6+ transitions matches initial HQ draw calls identically
      expect(countActiveMeshDrawCalls(engine.scene)).toBe(hqDrawCalls);

      // 7. Verify site-specific acoustic profiles in BureauAudioEngine
      audio.setLocation('parcel_godown');
      expect(
        audio.getSnapshot().acousticProfile.tinRoofResonanceGain
      ).toBeGreaterThan(0.15);
      audio.setLocation('signal_cabin_4');
      expect(audio.getSnapshot().acousticProfile.yardClatterActive).toBe(true);
      audio.setLocation('mortuary_annex');
      expect(
        audio.getSnapshot().acousticProfile.fluorescentHumGain
      ).toBeGreaterThan(0.04);
      audio.setLocation('quarters_14b');
      expect(audio.getSnapshot().acousticProfile.chemicalDripActive).toBe(true);
    } finally {
      audio.dispose();
      siteManager.dispose();
      particles.dispose();
      physics.dispose();
      engine.dispose();
    }
  });

  it('Phase 7 Overhaul: action-descriptive [E] Object — Action prompts across all 5 locations, per-site clue progress tracking, smooth instrument camera easing, occlusion raycasting, and end-to-end Case 01 QA', async () => {
    const engine = new BureauEngine();
    const physics = await BureauPhysicsWorld.create([0, 0.9, 1.35]);
    const interaction = new BureauInteractionSystem();
    const particles = new BureauParticleSystem('medium', true);
    engine.scene.add(particles.instancedMesh);
    const siteManager = new BureauSiteManager(
      engine,
      physics,
      interaction,
      particles
    );
    const player = new BureauPlayerController(physics, false);
    const director = new Case01Director({});
    const archive = new BureauArchiveTerminal();
    const phone = new BureauPhoneInstrument();

    const callbacks = {
      officeCallbacks: {
        onInteractProp: () => {},
      },
      fieldSiteCallbacks: {
        availableRupees: () => 500,
        onSpendRupees: () => true,
        isBoardSolved: () => false,
        onInspectItem: () => {},
        onDiscovery: () => {},
        onScareEvent: () => {},
        onReturnToDispatch: () => {},
      },
    };

    const idleInput = {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      crouch: false,
      lookDeltaYawRad: 0,
      lookDeltaPitchRad: 0,
    };

    try {
      // 1. Verify every interactable across all 5 Secunderabad rooms uses `[E] <Object> — <Action>` formatting
      const allLocations: readonly BureauLocationId[] = [
        'bureau_hq',
        'signal_cabin_4',
        'mortuary_annex',
        'quarters_14b',
        'parcel_godown',
      ];
      for (const locId of allLocations) {
        siteManager.loadLocation(locId, callbacks, {
          isInitialLoad: locId === 'bureau_hq',
        });
        const seenIds = new Set<string>();
        engine.scene.traverse((obj) => {
          const meta = obj.userData?.interactable as
            | BureauInteractableMeta
            | undefined;
          if (meta && !seenIds.has(meta.id)) {
            seenIds.add(meta.id);
            const formatted = formatInteractionPrompt(meta);
            expect(formatted.promptLabel.startsWith('[E] ')).toBe(true);
            expect(formatted.promptLabel.includes(' — ')).toBe(true);
            expect(formatted.objectTitle.length).toBeGreaterThan(1);
            expect(formatted.actionLabel.length).toBeGreaterThan(1);
          }
        });
        expect(seenIds.size).toBeGreaterThanOrEqual(3);
      }

      // 2. Verify Dispatch Map per-site clue progress & recommended next location tracking
      const initialSignalProgress = getSiteClueProgress(
        'signal_cabin_4',
        new Set<string>()
      );
      expect(initialSignalProgress.totalCount).toBe(3);
      expect(initialSignalProgress.collectedCount).toBe(0);
      expect(initialSignalProgress.uncollectedCount).toBe(3);
      expect(initialSignalProgress.allCollected).toBe(false);

      director.recordMinute0PhotoPinned();
      expect(director.getSnapshot().objective.headline).toContain(
        'Answer Line 2'
      );
      director.recordSubbaRaoLeadCall();
      expect(
        director.getSnapshot().objective.recommendedLocationId
      ).toBe('signal_cabin_4');

      director.recordFieldClueDiscovered('site1_signal_logbook_1142am');
      director.recordFieldClueDiscovered('site1_police_polaroid_shadow');
      director.recordFieldClueDiscovered('site1_watcher_rail_polaroid');
      const clearedSignalProgress = getSiteClueProgress(
        'signal_cabin_4',
        new Set<string>(director.getSnapshot().discoveredFieldClueIds)
      );
      expect(clearedSignalProgress.collectedCount).toBe(3);
      expect(clearedSignalProgress.uncollectedCount).toBe(0);
      expect(clearedSignalProgress.allCollected).toBe(true);

      for (const site of BUREAU_DISPATCH_SITES) {
        expect(site.expectedClues.length).toBeGreaterThan(0);
      }

      // 3. Verify smooth camera easing into/out of instruments (and instant snap when reducedMotion=true)
      expect(player.getInstrumentFocusBlend01()).toBe(0);
      player.setInstrumentFocusTarget({
        position: [0, 1.55, 2.45],
        lookAt: [0, 1.5, 3.8],
      });
      player.stepFixed(0.08, idleInput);
      const midBlend = player.getInstrumentFocusBlend01();
      expect(midBlend).toBeGreaterThan(0.15);
      expect(midBlend).toBeLessThan(1);
      player.stepFixed(0.45, idleInput);
      expect(player.getInstrumentFocusBlend01()).toBeCloseTo(1, 2);

      player.setReducedMotion(true);
      player.setInstrumentFocusTarget(null);
      expect(player.getInstrumentFocusBlend01()).toBe(0);

      // 4. Verify occlusion raycaster blocks behind-wall interaction hits
      const testCam = new THREE.PerspectiveCamera(60, 1, 0.1, 20);
      testCam.position.set(0, 1.6, 0);
      testCam.lookAt(0, 1.6, -2);
      testCam.updateMatrixWorld();

      const targetBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.5, 0.5),
        new THREE.MeshBasicMaterial()
      );
      targetBox.position.set(0, 1.6, -1.5);
      targetBox.updateMatrixWorld();

      const localInteraction = new BureauInteractionSystem();
      markAsBureauInteractable(targetBox, {
        id: 'test_clue',
        promptLabel: '[E] Test Ledger — Inspect Entries',
        category: 'evidence',
      });
      localInteraction.registerTarget(targetBox);

      // Clear line of sight -> hover resolves
      localInteraction.setOcclusionRaycaster(() => null);
      expect(localInteraction.updateFromCamera(testCam, 0.016)?.id).toBe(
        'test_clue'
      );

      // Wall occluder at 0.6m in front of target at 1.5m -> blocked
      localInteraction.setOcclusionRaycaster(() => 0.6);
      expect(localInteraction.updateFromCamera(testCam, 0.016)).toBeNull();
      targetBox.geometry.dispose();
      (targetBox.material as THREE.Material).dispose();

      // 5. Verify lore consistency in ArchiveTerminal (JM-LOCKER-07 body-swap proof) & PhoneInstrument
      const lockerResults = archive.setQuery('Locker 7');
      const locker07 = lockerResults.find((r) => r.code === 'JM-LOCKER-07');
      expect(locker07).toBeDefined();
      expect(locker07?.title).toContain('Gandhi Hospital Mortuary');
      expect(locker07?.summary).toContain('Size 7 Rubber Chappal');
      expect(
        locker07?.forensicFields.map((f) => `${f.label}: ${f.value}`).join(' ')
      ).toContain('Inspector Pratap');

      const advanceRes = phone.requestExpenseAdvance();
      expect(advanceRes.bulletin?.headline).toContain('LOCK #07');
      expect(advanceRes.bulletin?.body).toContain('Locker #07');
    } finally {
      siteManager.dispose();
      particles.dispose();
      physics.dispose();
      engine.dispose();
    }
  });
});




