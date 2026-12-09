import { afterEach, describe, expect, it, vi } from 'vitest';
import { BureauRoomAdapter } from '../../server/bureau.ts';
import type { ManagedRoom, RoomSeat } from '../../server/rooms.ts';
import {
  AvatarConfigSchema,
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
import {
  BureauEngine,
  countActiveMeshDrawCalls,
  countActiveShadowCastingLights,
} from '../games/bureau/engine/BureauEngine.ts';
import { BureauInteractionSystem } from '../games/bureau/engine/InteractionSystem.ts';
import { BureauParticleSystem } from '../games/bureau/fx/ParticleSystem.ts';
import { BureauPhysicsWorld } from '../games/bureau/physics/PhysicsWorld.ts';
import {
  buildSquadForensicSummary,
  Case01Director,
} from '../games/bureau/story/Case01Director.ts';
import { buildBureauOfficeScene } from '../games/bureau/world/BureauOfficeScene.ts';
import { BureauSiteManager } from '../games/bureau/world/sites/BureauSiteManager.ts';
import {
  type BureauLocationId,
  formatBureauNightClock,
  getDispatchSiteInfo,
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
});
