import {
  BACKPRESSURE_THRESHOLD_BYTES,
  PROTOCOL_VERSION,
  RATE_LIMITS,
} from '../src/shared/constants.ts';
import {
  type BureauAccusationPins,
  type BureauClientMessage,
  type BureauEndingVerdict,
  type BureauEventServerMessage,
  type BureauEvidenceCategory,
  type BureauLocationIdProtocol,
  type BureauPhase,
  type BureauPlayerPublicState,
  type BureauRole,
  type BureauRules,
  type BureauStateServerMessage,
  type BureauSyncedLink,
  type BureauSyncedPin,
  type BureauTransformServerMessage,
  DEFAULT_DETECTIVE_WARDROBE_CONFIG,
  type DetectiveWardrobeConfig,
  type ServerMessage,
} from '../src/shared/protocol.ts';
import { stripControlChars } from '../src/shared/validators.ts';
import { SlidingWindowLimiter } from './rateLimit.ts';
import type { ManagedRoom, RoomSeat } from './rooms.ts';

/**
 * STRICT ANTI-CHEAT SOLUTION VAULT — SERVER ONLY.
 * Never serialized or transmitted in any WebSocket frame until the case ends
 * (`ENDING_SOLVED` or `ENDING_UNSOLVED`).
 */
const BUREAU_AUTHORITATIVE_SOLUTION: Readonly<BureauAccusationPins> =
  Object.freeze({
    KILLER: 'KESHAV',
    LOCKER_7: 'SUBBA_RAO',
    CRASH_TIME: '11:42_AM',
    FIFTH_CONSPIRATOR: 'SUBBA_RAO',
    KILLER_LOCATION: 'GROUND_FLOOR_INTERCOM',
  });

/**
 * In-game night window: 11:15 PM -> 04:10 AM = 295 in-game minutes.
 */
const IN_GAME_NIGHT_SPAN_MINUTES = 295;
const BREAKER_TRIP_REMAINING_MINUTES = 5; // 04:05 AM

const TRAVEL_MINUTES_BY_LOCATION: Readonly<
  Record<BureauLocationIdProtocol, number>
> = Object.freeze({
  bureau_hq: 12,
  signal_cabin_4: 14,
  mortuary_annex: 16,
  quarters_14b: 12,
  parcel_godown: 18,
});

const ROLE_ROTATION: readonly BureauRole[] = [
  'LEAD_INVESTIGATOR',
  'DARKROOM_TECH',
  'AUDIO_ANALYST',
  'ARCHIVIST',
  'FIELD_SCOUT',
];

const INITIAL_CASE_PINS: readonly BureauSyncedPin[] = [
  {
    id: 'pin_yard4_photo',
    title: 'Yard 4 Official Photo',
    subtitle: '11:42 PM — Signal Cabin 4',
    category: 'photo',
    u: 0.22,
    vCoord: 0.24,
    backNote: 'Stamped SECUNDERABAD RAILWAY POLICE · 1997.',
    pinnedByPlayerId: 'system',
  },
  {
    id: 'pin_case01_brief',
    title: 'Case 01 Intake Dossier',
    subtitle: 'Derailment Coach S-3',
    category: 'dossier',
    u: 0.52,
    vCoord: 0.22,
    backNote: 'Signed off by Inspector Pratap; missing original Roll #09.',
    pinnedByPlayerId: 'system',
  },
  {
    id: 'pin_tea_stall_lead',
    title: 'Deccan Tea Stall Tip',
    subtitle: 'Across Road — Match Flare',
    category: 'photo',
    u: 0.78,
    vCoord: 0.28,
    backNote: 'Observe across Secunderabad Road from Bureau 13 north window.',
    pinnedByPlayerId: 'system',
  },
];

const MAX_PINS = 40;
const MAX_LINKS = 60;

interface BureauInternalPlayer {
  readonly playerId: string;
  displayName: string;
  role: BureauRole;
  locationId: BureauLocationIdProtocol;
  wardrobe: DetectiveWardrobeConfig;
  connected: boolean;
  returnVisitCount: number;
  lastTransformMs: number;
}

export interface BureauAdapterCallbacks {
  readonly sendToSeat: (seat: RoomSeat, msg: ServerMessage) => void;
  readonly broadcastSystemChat: (room: ManagedRoom, text: string) => void;
}

export interface BureauAdapterOptions {
  /** Delay before a Subba Rao Line 2 call triggers a breaking witness death radio bulletin (default: 45,000 ms). */
  readonly radioBulletinDelayMs?: number;
}

const SERVER_WITNESS_BULLETINS: readonly {
  readonly headline: string;
  readonly detail: string;
}[] = [
  {
    headline: 'RADIO FLASH: SIGNALMAN VENKAT RAO FOUND DEAD (11:42)',
    detail:
      'All India Radio Hyderabad MW 738 kHz: Yard 4 signalman died in an "accidental" fall minutes after reporting a daytime crash. Pocket watch frozen at 11:42.',
  },
  {
    headline: 'RADIO FLASH: JUBILEE MORTUARY CLERK COLLAPSES (11:42)',
    detail:
      'All India Radio Hyderabad MW 738 kHz: Night clerk Narsing found unconscious after a sudden Ward C power surge. Annex wall clock stopped at 11:42.',
  },
  {
    headline: 'RADIO FLASH: DECCAN TEA STALL WITNESS STRUCK (11:42)',
    detail:
      'All India Radio Hyderabad MW 738 kHz: Young informant struck beside Level Crossing 4 in blinding monsoon rain. Crushed wristwatch stopped at 11:42.',
  },
];

function sanitizeText(raw: string | undefined, maxLen: number): string {
  if (!raw) return '';
  return stripControlChars(raw).trim().slice(0, maxLen);
}

function mapRoleToBadge(
  role: BureauRole
): DetectiveWardrobeConfig['roleBadge'] {
  switch (role) {
    case 'LEAD_INVESTIGATOR':
      return 'lead_investigator';
    case 'DARKROOM_TECH':
      return 'darkroom_tech';
    case 'AUDIO_ANALYST':
      return 'audio_analyst';
    case 'ARCHIVIST':
      return 'archivist';
    case 'FIELD_SCOUT':
      return 'field_scout';
  }
}

/**
 * Server-authoritative game adapter for **Bureau 13: Case 01 — The Exposure**.
 *
 * Plugs cleanly into Studio Arcade's `RoomRegistry` lifecycle:
 * - NTP-synced `04:10 AM` master deadline with server-side travel deductions
 * - Strict anti-cheat 5-pin solution vault (never leaked before ending)
 * - Per-location culled `20Hz` player transform relay (anti-spoof locationId)
 * - Idempotent shared Corkboard pins, red-string links, cash balance & clues
 */
export class BureauRoomAdapter {
  private readonly room: ManagedRoom;
  private readonly rules: BureauRules;
  private readonly callbacks: BureauAdapterCallbacks;

  private readonly transformLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.bureauTransformPerConnection.limit,
    RATE_LIMITS.bureauTransformPerConnection.windowMs
  );
  private readonly actionLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.bureauActionPerConnection.limit,
    RATE_LIMITS.bureauActionPerConnection.windowMs
  );

  private phase: BureauPhase = 'MINUTE_ZERO';
  private readonly startedAtMs: number;
  private deadlineEndsAt: number;
  private travelMinutesDeducted = 0;
  private breakerTripped = false;
  private disposed = false;

  private readonly players = new Map<string, BureauInternalPlayer>();
  private readonly discoveredClueIds = new Set<string>();
  private readonly pins = new Map<string, BureauSyncedPin>();
  private readonly links = new Map<string, BureauSyncedLink>();
  private readonly visitedLocations = new Set<BureauLocationIdProtocol>([
    'bureau_hq',
  ]);

  private roll09Unlocked = false;
  private rupeesBalance = 500;
  private subbaRaoCallCount = 0;
  private mortuaryRegisterUnlocked = false;
  private locker07Opened = false;
  private rigDefused = false;
  private boardSolved = false;
  private accusationAttempts = 0;
  private endingVerdict: BureauEndingVerdict | null = null;

  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private readonly radioBulletinTimers = new Set<
    ReturnType<typeof setTimeout>
  >();
  private readonly radioBulletinDelayMs: number;

  constructor(
    room: ManagedRoom,
    rules: BureauRules,
    callbacks: BureauAdapterCallbacks,
    options?: BureauAdapterOptions
  ) {
    this.room = room;
    this.rules = { ...rules };
    this.callbacks = callbacks;
    this.radioBulletinDelayMs = options?.radioBulletinDelayMs ?? 45_000;

    this.startedAtMs = Date.now();
    this.deadlineEndsAt = this.startedAtMs + this.rules.sessionMinutes * 60_000;

    for (const pin of INITIAL_CASE_PINS) {
      this.pins.set(pin.id, { ...pin });
    }

    // Assign roles to all current seats in deterministic join order
    const orderedSeats = Array.from(room.seats.values()).sort(
      (a, b) => a.joinedAtMs - b.joinedAtMs
    );
    orderedSeats.forEach((seat, idx) => {
      const assignedRole =
        ROLE_ROTATION[idx % ROLE_ROTATION.length] ?? 'FIELD_SCOUT';
      const baseWardrobe: DetectiveWardrobeConfig = seat.avatar.detective
        ? { ...seat.avatar.detective }
        : {
            ...DEFAULT_DETECTIVE_WARDROBE_CONFIG,
            roleBadge: mapRoleToBadge(assignedRole),
          };
      this.players.set(seat.playerId, {
        playerId: seat.playerId,
        displayName: seat.displayName,
        role: assignedRole,
        locationId: 'bureau_hq',
        wardrobe: baseWardrobe,
        connected: seat.connected,
        returnVisitCount: 0,
        lastTransformMs: 0,
      });
    });

    this.tickTimer = setInterval(() => {
      this.onServerTick();
    }, 1000);
  }

  public start(): void {
    this.broadcastState();
  }

  public syncSeat(seat: RoomSeat): void {
    let player = this.players.get(seat.playerId);
    if (!player) {
      const assignedRole =
        ROLE_ROTATION[this.players.size % ROLE_ROTATION.length] ??
        'FIELD_SCOUT';
      const baseWardrobe: DetectiveWardrobeConfig = seat.avatar.detective
        ? { ...seat.avatar.detective }
        : {
            ...DEFAULT_DETECTIVE_WARDROBE_CONFIG,
            roleBadge: mapRoleToBadge(assignedRole),
          };
      player = {
        playerId: seat.playerId,
        displayName: seat.displayName,
        role: assignedRole,
        locationId: 'bureau_hq',
        wardrobe: baseWardrobe,
        connected: seat.connected,
        returnVisitCount: 0,
        lastTransformMs: 0,
      };
      this.players.set(seat.playerId, player);
    } else {
      player.connected = seat.connected;
      player.displayName = seat.displayName;
      if (seat.avatar.detective) {
        player.wardrobe = { ...seat.avatar.detective };
      }
    }

    this.callbacks.sendToSeat(seat, this.buildSanitizedState());
  }

  public handlePlayerDisconnected(playerId: string, connId: string | null): void {
    if (connId) {
      this.transformLimiter.deleteKey(connId);
      this.actionLimiter.deleteKey(connId);
    }
    const player = this.players.get(playerId);
    if (player) {
      player.connected = false;
      this.broadcastState();
    }
  }

  public handlePlayerLeft(playerId: string, connId: string | null): void {
    if (connId) {
      this.transformLimiter.deleteKey(connId);
      this.actionLimiter.deleteKey(connId);
    }
    if (this.players.delete(playerId)) {
      this.broadcastState();
    }
  }

  public handleClientMessage(
    seat: RoomSeat,
    connId: string,
    msg: BureauClientMessage
  ): { readonly accepted: boolean; readonly reason?: string } {
    if (this.disposed) {
      return { accepted: false, reason: 'Bureau session has ended.' };
    }

    // Ensure player record exists
    if (!this.players.has(seat.playerId)) {
      this.syncSeat(seat);
    }
    const player = this.players.get(seat.playerId)!;
    player.connected = true;
    player.displayName = seat.displayName;

    if (msg.t === 'bureau:transform') {
      if (!this.transformLimiter.tryConsume(connId)) {
        return { accepted: true };
      }
      this.handleTransform(seat, player, msg);
      return { accepted: true };
    }

    if (!this.actionLimiter.tryConsume(connId)) {
      return { accepted: false, reason: 'Too many Bureau actions sent too quickly.' };
    }

    switch (msg.t) {
      case 'bureau:role_select': {
        player.role = msg.role;
        player.wardrobe = {
          ...player.wardrobe,
          roleBadge: mapRoleToBadge(msg.role),
        };
        this.broadcastState();
        return { accepted: true };
      }

      case 'bureau:avatar_update': {
        player.wardrobe = { ...msg.wardrobe };
        seat.avatar = {
          ...seat.avatar,
          detective: { ...msg.wardrobe },
        };
        this.broadcastState();
        return { accepted: true };
      }

      case 'bureau:travel': {
        return this.handleTravel(player, msg.locationId);
      }

      case 'bureau:interact': {
        return this.handleInteract(player, msg);
      }

      case 'bureau:corkboard_pin': {
        return this.handleCorkboardPin(player, msg);
      }

      case 'bureau:corkboard_link': {
        return this.handleCorkboardLink(player, msg);
      }

      case 'bureau:phone_call': {
        return this.handlePhoneCall(player, msg);
      }

      case 'bureau:final_accuse': {
        return this.handleFinalAccuse(player, msg.pins);
      }
    }
  }

  private handleTransform(
    senderSeat: RoomSeat,
    senderPlayer: BureauInternalPlayer,
    msg: Extract<BureauClientMessage, { t: 'bureau:transform' }>
  ): void {
    const nowMs = Date.now();
    senderPlayer.lastTransformMs = nowMs;

    // Anti-spoof: ALWAYS broadcast the server's authoritative locationId for this player!
    const authoritativeLocation = senderPlayer.locationId;
    const outbound: BureauTransformServerMessage = {
      v: PROTOCOL_VERSION,
      t: 'bureau:transform',
      fromPlayerId: senderPlayer.playerId,
      x: Math.round(msg.x * 1000) / 1000,
      y: Math.round(msg.y * 1000) / 1000,
      z: Math.round(msg.z * 1000) / 1000,
      yaw: Math.round(msg.yaw * 1000) / 1000,
      pitch: Math.round(msg.pitch * 1000) / 1000,
      crouch: msg.crouch,
      flashlightOn: msg.flashlightOn,
      heldTool: msg.heldTool,
      locationId: authoritativeLocation,
      serverTimeMs: nowMs,
    };

    const encoded = JSON.stringify(outbound);

    // Per-Location Culling: relay ONLY to connected peers in the exact same locationId
    for (const peerSeat of this.room.seats.values()) {
      if (peerSeat.playerId === senderSeat.playerId) continue;
      if (!peerSeat.connected || !peerSeat.activeSocket) continue;
      const peerPlayer = this.players.get(peerSeat.playerId);
      if (!peerPlayer || peerPlayer.locationId !== authoritativeLocation) {
        continue;
      }
      if (
        peerSeat.activeSocket.readyState === 1 &&
        peerSeat.activeSocket.bufferedAmount <= BACKPRESSURE_THRESHOLD_BYTES
      ) {
        peerSeat.activeSocket.send(encoded);
      }
    }
  }

  private handleTravel(
    player: BureauInternalPlayer,
    targetLocation: BureauLocationIdProtocol
  ): { readonly accepted: boolean; readonly reason?: string } {
    if (this.isEnded()) {
      return { accepted: false, reason: 'Investigation has already concluded.' };
    }
    if (player.locationId === targetLocation) {
      return { accepted: true };
    }

    const travelMins = TRAVEL_MINUTES_BY_LOCATION[targetLocation] ?? 12;
    this.deductInGameMinutes(travelMins);

    const returningHome =
      targetLocation === 'bureau_hq' && player.locationId !== 'bureau_hq';
    player.locationId = targetLocation;
    this.visitedLocations.add(targetLocation);
    if (returningHome) {
      player.returnVisitCount += 1;
    }

    this.advancePhaseIfEligible();
    this.broadcastEvent({
      v: PROTOCOL_VERSION,
      t: 'bureau:event',
      kind: 'travel_notice',
      actorPlayerId: player.playerId,
      locationId: targetLocation,
      headline: returningHome
        ? `${player.displayName} returned to Bureau 13 HQ`
        : `${player.displayName} dispatched to ${targetLocation.replace(/_/g, ' ')}`,
      detail: `Server clock advanced by ${travelMins} min toward 04:10 AM.`,
      serverTimeMs: Date.now(),
    });
    this.broadcastState();
    return { accepted: true };
  }

  private handleInteract(
    player: BureauInternalPlayer,
    msg: Extract<BureauClientMessage, { t: 'bureau:interact' }>
  ): { readonly accepted: boolean; readonly reason?: string } {
    if (this.isEnded()) {
      return { accepted: true };
    }

    const action = msg.action ?? 'inspect';

    if (action === 'pratap_confessed') {
      this.discoveredClueIds.add('site4_pratap_confession_roll09');
      this.phase = 'ACT_3_CLIMAX';
      this.broadcastEvent({
        v: PROTOCOL_VERSION,
        t: 'bureau:event',
        kind: 'travel_notice',
        actorPlayerId: player.playerId,
        locationId: 'parcel_godown',
        headline: 'Pratap Confessed — Check Dusty Box in Room 13',
        detail:
          'Inspector Pratap revealed Roll #09 is taped to the underside of the cardboard box beneath Bureau 13\'s frozen 11:42 wall clock.',
        serverTimeMs: Date.now(),
      });
      this.broadcastState();
      return { accepted: true };
    }

    if (action === 'roll09_inverted') {
      this.roll09Unlocked = true;
      this.discoveredClueIds.add('pin_darkroom_roll09_bribe');
      if (!this.breakerTripped) {
        this.triggerBreakerTripClimax(
          'Roll #09 Negative Inverted — Main Breaker Tripped!'
        );
      } else {
        this.broadcastState();
      }
      return { accepted: true };
    }

    if (action === 'unlock_roll_09') {
      if (!this.roll09Unlocked) {
        this.roll09Unlocked = true;
        this.discoveredClueIds.add('roll_09_canister');
        this.upsertPin(player.playerId, {
          id: 'pin_roll_09_canister',
          title: 'Hidden Roll #09 Canister',
          subtitle: 'Found Under Dusty Box · 11:42',
          category: 'darkroom',
          u: 0.5,
          vCoord: 0.72,
          backNote:
            'Taped flat underneath the "Prev. Tenant — Room 13" box. Develop in Darkroom and invert negative.',
        });
      }
      this.advancePhaseIfEligible();
      this.broadcastState();
      return { accepted: true };
    }

    if (action === 'spend_rupees') {
      const cost = msg.rupeeCost ?? 500;
      if (this.rupeesBalance < cost) {
        return {
          accepted: false,
          reason: `Insufficient case funds (need ₹${cost}, have ₹${this.rupeesBalance}).`,
        };
      }
      this.rupeesBalance -= cost;
      if (msg.propId.includes('narsing') || msg.propId.includes('mortuary')) {
        this.mortuaryRegisterUnlocked = true;
        this.discoveredClueIds.add('mortuary_register_1142');
      }
      this.advancePhaseIfEligible();
      this.broadcastState();
      return { accepted: true };
    }

    if (action === 'open_locker_07') {
      this.locker07Opened = true;
      this.discoveredClueIds.add('locker_07_chappal');
      this.advancePhaseIfEligible();
      this.broadcastState();
      return { accepted: true };
    }

    if (action === 'defuse_rig') {
      if (!this.boardSolved) {
        return {
          accepted: false,
          reason: 'Solve the 5-Pin Corkboard Reconstruction before cutting the Godown wire.',
        };
      }
      this.rigDefused = true;
      this.discoveredClueIds.add('godown_shutter_rig_defused');
      this.broadcastState();
      return { accepted: true };
    }

    if (action === 'trigger_scare') {
      this.broadcastEvent({
        v: PROTOCOL_VERSION,
        t: 'bureau:event',
        kind: 'scare_silence',
        actorPlayerId: player.playerId,
        locationId: player.locationId,
        headline: sanitizeText(msg.clueTitle, 96) || 'Sudden Dead Silence',
        detail:
          sanitizeText(msg.backNote, 240) ||
          'The Secunderabad monsoon rain drops away to near-zero...',
        durationSec: 4.5,
        serverTimeMs: Date.now(),
      });
      return { accepted: true };
    }

    if (action === 'discover_clue' && msg.clueId) {
      const cleanId = sanitizeText(msg.clueId, 64);
      if (cleanId) {
        this.discoveredClueIds.add(cleanId);
        if (msg.clueTitle) {
          this.upsertPin(player.playerId, {
            id: cleanId,
            title: sanitizeText(msg.clueTitle, 96) || cleanId,
            subtitle: sanitizeText(msg.clueSubtitle, 96) || 'Field Exhibit',
            category: msg.clueCategory ?? 'dossier',
            u: this.computeNextAutoPinU(),
            vCoord: this.computeNextAutoPinV(),
            backNote: sanitizeText(msg.backNote, 240) || undefined,
          });
        }
        this.advancePhaseIfEligible();
        this.broadcastState();
      }
      return { accepted: true };
    }

    // Generic inspect moves out of MINUTE_ZERO if inspecting Minute-0 clues
    if (
      this.phase === 'MINUTE_ZERO' &&
      (msg.propId.includes('tea_stall') ||
        msg.propId.includes('box') ||
        msg.propId.includes('clock') ||
        msg.propId.includes('dossier'))
    ) {
      this.discoveredClueIds.add(sanitizeText(msg.propId, 64));
      this.advancePhaseIfEligible();
      this.broadcastState();
    }

    return { accepted: true };
  }

  private handleCorkboardPin(
    player: BureauInternalPlayer,
    msg: Extract<BureauClientMessage, { t: 'bureau:corkboard_pin' }>
  ): { readonly accepted: boolean; readonly reason?: string } {
    if (this.isEnded()) {
      return { accepted: true };
    }
    const cleanId = sanitizeText(msg.pinId, 64);
    if (!cleanId) {
      return { accepted: false, reason: 'Invalid pin ID.' };
    }

    const existing = this.pins.get(cleanId);
    if (!existing && this.pins.size >= MAX_PINS) {
      return { accepted: false, reason: 'Corkboard pin limit reached.' };
    }

    const pin: BureauSyncedPin = {
      id: cleanId,
      title: sanitizeText(msg.title, 96) || existing?.title || 'Field Pin',
      subtitle:
        sanitizeText(msg.subtitle, 96) || existing?.subtitle || 'Bureau 13',
      category: msg.category ?? existing?.category ?? 'dossier',
      u: Math.max(0.05, Math.min(0.95, msg.u)),
      vCoord: Math.max(0.08, Math.min(0.92, msg.vCoord)),
      ...(msg.backNote !== undefined
        ? { backNote: sanitizeText(msg.backNote, 240) }
        : existing?.backNote
          ? { backNote: existing.backNote }
          : {}),
      pinnedByPlayerId: existing?.pinnedByPlayerId ?? player.playerId,
    };

    this.pins.set(cleanId, pin);
    this.discoveredClueIds.add(cleanId);
    this.advancePhaseIfEligible();
    this.broadcastState();
    return { accepted: true };
  }

  private handleCorkboardLink(
    player: BureauInternalPlayer,
    msg: Extract<BureauClientMessage, { t: 'bureau:corkboard_link' }>
  ): { readonly accepted: boolean; readonly reason?: string } {
    if (this.isEnded()) {
      return { accepted: true };
    }
    const fromId = sanitizeText(msg.fromPinId, 64);
    const toId = sanitizeText(msg.toPinId, 64);
    if (!fromId || !toId || fromId === toId) {
      return { accepted: false, reason: 'Red-string link requires two distinct pins.' };
    }

    // Canonical deterministic link ID so duplicate calls from peers are idempotent
    const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
    const canonicalId = sanitizeText(msg.linkId, 64) || `link_${a}__${b}`;

    if (msg.action === 'remove') {
      if (this.links.delete(canonicalId)) {
        this.broadcastState();
      }
      return { accepted: true };
    }

    if (!this.links.has(canonicalId) && this.links.size >= MAX_LINKS) {
      return { accepted: false, reason: 'Corkboard red-string link limit reached.' };
    }

    this.links.set(canonicalId, {
      id: canonicalId,
      fromPinId: a,
      toPinId: b,
      tag: sanitizeText(msg.tag, 48) || 'Link',
      linkedByPlayerId: player.playerId,
    });
    this.broadcastState();
    return { accepted: true };
  }

  private handlePhoneCall(
    player: BureauInternalPlayer,
    msg: Extract<BureauClientMessage, { t: 'bureau:phone_call' }>
  ): { readonly accepted: boolean; readonly reason?: string } {
    if (this.isEnded()) {
      return { accepted: true };
    }

    if (msg.action === 'answer_line_2') {
      let bulletinIndex = -1;
      if (this.subbaRaoCallCount < 3) {
        bulletinIndex = this.subbaRaoCallCount;
        this.subbaRaoCallCount += 1;
        this.rupeesBalance += 500;
        this.discoveredClueIds.add(`subba_rao_call_${this.subbaRaoCallCount}`);
      }
      this.advancePhaseIfEligible();
      this.broadcastEvent({
        v: PROTOCOL_VERSION,
        t: 'bureau:event',
        kind: 'phone_bulletin',
        actorPlayerId: player.playerId,
        locationId: 'bureau_hq',
        headline: `Red Line 2 Answered (#${this.subbaRaoCallCount})`,
        detail:
          'Anonymous caller wire-transferred ₹500 case advance. Crossing bell echo heard in background — near zero delay.',
        serverTimeMs: Date.now(),
      });

      // Phase 7: Schedule breaking Secunderabad radio bulletin 45s after each Line 2 lead call
      if (bulletinIndex >= 0 && bulletinIndex < SERVER_WITNESS_BULLETINS.length) {
        const template = SERVER_WITNESS_BULLETINS[bulletinIndex]!;
        const timer = setTimeout(() => {
          this.radioBulletinTimers.delete(timer);
          if (this.disposed || this.isEnded()) return;
          this.broadcastEvent({
            v: PROTOCOL_VERSION,
            t: 'bureau:event',
            kind: 'phone_bulletin',
            actorPlayerId: player.playerId,
            locationId: 'bureau_hq',
            headline: template.headline,
            detail: template.detail,
            serverTimeMs: Date.now(),
          });
        }, this.radioBulletinDelayMs);
        this.radioBulletinTimers.add(timer);
      }

      this.broadcastState();
      return { accepted: true };
    }

    const dialed = sanitizeText(msg.dialedNumber, 24);
    this.broadcastEvent({
      v: PROTOCOL_VERSION,
      t: 'bureau:event',
      kind: 'phone_bulletin',
      actorPlayerId: player.playerId,
      locationId: 'bureau_hq',
      headline: `Rotary Dial · ${dialed || 'Exchange'}`,
      detail: 'Secunderabad Trunk Exchange connected.',
      serverTimeMs: Date.now(),
    });
    return { accepted: true };
  }

  private handleFinalAccuse(
    player: BureauInternalPlayer,
    submitted: BureauAccusationPins
  ): { readonly accepted: boolean; readonly reason?: string } {
    if (this.isEnded()) {
      return { accepted: true };
    }

    this.accusationAttempts += 1;

    let solvedCount = 0;
    const keys: readonly (keyof BureauAccusationPins)[] = [
      'KILLER',
      'LOCKER_7',
      'CRASH_TIME',
      'FIFTH_CONSPIRATOR',
      'KILLER_LOCATION',
    ];
    for (const key of keys) {
      if (
        submitted[key].trim().toUpperCase() ===
        BUREAU_AUTHORITATIVE_SOLUTION[key]
      ) {
        solvedCount += 1;
      }
    }

    if (solvedCount === keys.length) {
      this.boardSolved = true;
      this.phase = 'ENDING_SOLVED';
      this.endingVerdict = {
        solved: true,
        solvedCount: 5,
        totalSlots: 5,
        summary:
          'CASE 01 SOLVED — The Exposure! Keshav faked his own death using Subba Rao in Locker 7, the derailment occurred in broad daylight at 11:42 AM, and the caller was inside the ground-floor intercom the entire night.',
        revealedSolution: { ...BUREAU_AUTHORITATIVE_SOLUTION },
      };
      this.callbacks.broadcastSystemChat(
        this.room,
        `Case 01 Solved by ${player.displayName} & squad! All 5 Reconstruction Pins verified.`
      );
      this.broadcastState();
      return { accepted: true };
    }

    // During the 04:05 AM Power-Breaker Climax, the squad gets ONE Final 5-Pin Lock-In.
    // A wrong submission immediately seals Ending B (CASE CLOSED — UNSOLVED).
    if (this.breakerTripped) {
      this.phase = 'ENDING_UNSOLVED';
      this.endingVerdict = {
        solved: false,
        solvedCount,
        totalSlots: keys.length,
        summary:
          'CASE CLOSED — UNSOLVED. Final 5-Pin Lock-In failed after the 04:05 AM breaker trip. The 04:10 AM Express cleared Platform 6.',
        revealedSolution: { ...BUREAU_AUTHORITATIVE_SOLUTION },
      };
      this.broadcastState();
      return { accepted: true };
    }

    // Pre-climax investigative check: NEVER leak which individual pin was wrong or reveal the solution!
    // Deduct 5 in-game minutes as investigative friction and return only aggregate solvedCount.
    this.deductInGameMinutes(5);
    this.broadcastEvent({
      v: PROTOCOL_VERSION,
      t: 'bureau:event',
      kind: 'accuse_feedback',
      actorPlayerId: player.playerId,
      locationId: 'bureau_hq',
      headline: `Reconstruction Incomplete (${solvedCount}/5 Confirmed)`,
      detail:
        'Cross-check the Darkroom negatives, Audio echo delay, and Mortuary Locker #07 before filing again (-5m).',
      solvedCount,
      serverTimeMs: Date.now(),
    });
    this.broadcastState();
    return { accepted: true };
  }

  private deductInGameMinutes(inGameMinutes: number): void {
    this.travelMinutesDeducted += inGameMinutes;
    const realMsPerInGameMinute =
      (this.rules.sessionMinutes * 60_000) / IN_GAME_NIGHT_SPAN_MINUTES;
    this.deadlineEndsAt = Math.max(
      Date.now(),
      this.deadlineEndsAt - Math.round(inGameMinutes * realMsPerInGameMinute)
    );
    this.checkDeadlineAndBreaker();
  }

  private getInGameMinutesElapsed(): number {
    const totalRealMs = Math.max(1, this.rules.sessionMinutes * 60_000);
    const remainingRealMs = Math.max(0, this.deadlineEndsAt - Date.now());
    const remainingFraction = remainingRealMs / totalRealMs;
    const elapsed = Math.round(
      IN_GAME_NIGHT_SPAN_MINUTES * (1 - remainingFraction)
    );
    return Math.max(0, Math.min(IN_GAME_NIGHT_SPAN_MINUTES, elapsed));
  }

  private advancePhaseIfEligible(): void {
    if (this.isEnded()) return;
    const elapsed = this.getInGameMinutesElapsed();
    const remainingInGame = IN_GAME_NIGHT_SPAN_MINUTES - elapsed;

    if (this.roll09Unlocked || remainingInGame <= 25) {
      this.phase = 'ACT_3_CLIMAX';
      return;
    }

    const visitedFieldSites = Array.from(this.visitedLocations).filter(
      (id) => id !== 'bureau_hq'
    ).length;
    if (
      visitedFieldSites >= 2 ||
      this.mortuaryRegisterUnlocked ||
      this.locker07Opened ||
      this.discoveredClueIds.size >= 4
    ) {
      this.phase = 'ACT_2';
      return;
    }

    if (
      visitedFieldSites >= 1 ||
      this.subbaRaoCallCount >= 1 ||
      this.discoveredClueIds.size >= 1
    ) {
      this.phase = 'ACT_1';
    }
  }

  private onServerTick(): void {
    if (this.disposed || this.isEnded()) return;
    this.checkDeadlineAndBreaker();
  }

  private checkDeadlineAndBreaker(): void {
    if (this.isEnded()) return;
    const nowMs = Date.now();
    const elapsed = this.getInGameMinutesElapsed();
    const remainingInGame = IN_GAME_NIGHT_SPAN_MINUTES - elapsed;

    if (!this.breakerTripped && remainingInGame <= BREAKER_TRIP_REMAINING_MINUTES) {
      this.triggerBreakerTripClimax('04:05 AM — Main Breaker Tripped');
    }

    if (nowMs >= this.deadlineEndsAt) {
      this.phase = 'ENDING_UNSOLVED';
      this.endingVerdict = {
        solved: false,
        solvedCount: 0,
        totalSlots: 5,
        summary:
          '04:10 AM — The Secunderabad Express cleared Yard 4 and the trail went cold. Official dossier sealed.',
        revealedSolution: { ...BUREAU_AUTHORITATIVE_SOLUTION },
      };
      this.broadcastState();
    }
  }

  private isEnded(): boolean {
    return this.phase === 'ENDING_SOLVED' || this.phase === 'ENDING_UNSOLVED';
  }

  private computeNextAutoPinU(): number {
    const idx = this.pins.size;
    return Number((0.18 + ((idx * 0.21) % 0.68)).toFixed(3));
  }

  private computeNextAutoPinV(): number {
    const idx = this.pins.size;
    return Number((0.26 + (Math.floor(idx / 3) % 3) * 0.22).toFixed(3));
  }

  private upsertPin(
    actorId: string,
    pin: {
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly category: BureauEvidenceCategory;
      readonly u: number;
      readonly vCoord: number;
      readonly backNote?: string;
    }
  ): void {
    if (!this.pins.has(pin.id) && this.pins.size >= MAX_PINS) return;
    this.pins.set(pin.id, {
      id: pin.id,
      title: pin.title,
      subtitle: pin.subtitle,
      category: pin.category,
      u: pin.u,
      vCoord: pin.vCoord,
      ...(pin.backNote ? { backNote: pin.backNote } : {}),
      pinnedByPlayerId: actorId,
    });
  }

  /**
   * Builds a strictly sanitized public state snapshot.
   * NEVER contains `BUREAU_AUTHORITATIVE_SOLUTION` until `phase` is `ENDING_SOLVED` or `ENDING_UNSOLVED`.
   */
  public buildSanitizedState(): BureauStateServerMessage {
    const playerList: BureauPlayerPublicState[] = Array.from(
      this.players.values()
    ).map((p) => ({
      playerId: p.playerId,
      displayName: p.displayName,
      role: p.role,
      locationId: p.locationId,
      wardrobe: { ...p.wardrobe },
      connected: p.connected,
      returnVisitCount: p.returnVisitCount,
    }));

    const activeCount = playerList.filter((p) => p.connected).length;
    const sharedToolsUnlocked = Math.max(1, activeCount) <= 3;

    // Anti-cheat belt-and-suspenders: strip revealedSolution unless ended
    const safeVerdict: BureauEndingVerdict | null =
      this.endingVerdict && this.isEnded()
        ? {
            ...this.endingVerdict,
            ...(this.endingVerdict.revealedSolution
              ? { revealedSolution: { ...this.endingVerdict.revealedSolution } }
              : {}),
          }
        : null;

    return {
      v: PROTOCOL_VERSION,
      t: 'bureau:state',
      matchSeq: this.room.matchSeq,
      phase: this.phase,
      startedAtMs: this.startedAtMs,
      deadlineEndsAt: this.deadlineEndsAt,
      sessionMinutes: this.rules.sessionMinutes,
      inGameMinutesElapsed: this.getInGameMinutesElapsed(),
      sharedToolsUnlocked,
      players: playerList,
      evidenceState: {
        discoveredClueIds: Array.from(this.discoveredClueIds),
        pins: Array.from(this.pins.values()),
        links: Array.from(this.links.values()),
        roll09Unlocked: this.roll09Unlocked,
        rupeesBalance: this.rupeesBalance,
        subbaRaoCallCount: this.subbaRaoCallCount,
        mortuaryRegisterUnlocked: this.mortuaryRegisterUnlocked,
        locker07Opened: this.locker07Opened,
        rigDefused: this.rigDefused,
        boardSolved: this.boardSolved,
        accusationAttempts: this.accusationAttempts,
      },
      endingVerdict: safeVerdict,
    };
  }

  private broadcastState(): void {
    const snapshot = this.buildSanitizedState();
    for (const seat of this.room.seats.values()) {
      if (seat.connected && seat.activeSocket) {
        this.callbacks.sendToSeat(seat, snapshot);
      }
    }
  }

  private broadcastEvent(eventMsg: BureauEventServerMessage): void {
    for (const seat of this.room.seats.values()) {
      if (seat.connected && seat.activeSocket) {
        this.callbacks.sendToSeat(seat, eventMsg);
      }
    }
  }

  private triggerBreakerTripClimax(headline: string): void {
    this.breakerTripped = true;
    this.phase = 'ACT_3_CLIMAX';
    this.broadcastEvent({
      v: PROTOCOL_VERSION,
      t: 'bureau:event',
      kind: 'breaker_trip',
      locationId: 'bureau_hq',
      headline,
      detail:
        'Tungsten lamps die in a burst of sparks. Only crimson darkroom safelight remains — you have ONE Final 5-Pin Lock-In before 04:10 AM.',
      durationSec: 5.0,
      serverTimeMs: Date.now(),
    });
    this.broadcastState();
  }

  public dispose(): void {
    this.disposed = true;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    for (const timer of this.radioBulletinTimers) {
      clearTimeout(timer);
    }
    this.radioBulletinTimers.clear();
  }
}
