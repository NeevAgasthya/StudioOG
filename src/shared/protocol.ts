import { z } from 'zod';
import {
  BINARY_CAR_FRAME_BYTES,
  BINARY_COMPACT_CAR_FRAME_BYTES,
  BINARY_OPCODE_CAR_TRANSFORM,
  CAR_WORLD_BOUNDS,
  DEFAULT_JSON_MESSAGE_CAP,
  DEFAULT_WS_MAX_PAYLOAD,
  MAX_JSON_NESTING_DEPTH,
  MESSAGE_TYPE_CAPS,
  PROTOCOL_VERSION,
  QUAT_MAX_SQUARED_NORM,
  QUAT_SMALLEST_THREE_SCALE,
  BUREAU_MAX_PLAYERS,
  BUREAU_MIN_PLAYERS,
  SKETCH_MAX_PLAYERS,
  SKETCH_MIN_PLAYERS,
  TRACK_MAX_PLAYERS,
  TRACK_MIN_PLAYERS,
} from './constants.ts';
import {
  inspectJsonSafety,
  normalizeRoomCode,
  stripControlChars,
  validateChatText,
  validateDisplayName,
} from './validators.ts';
import { DEFAULT_TRACK_ID, isValidTrackId } from './trackRegistry.ts';

/**
 * Canonical protocol error codes returned in `sys:error` payloads.
 */
export const ProtocolErrorCodeSchema = z.enum([
  'bad_frame',
  'bad_version',
  'payload_too_large',
  'unsupported_type',
  'invalid_input',
  'unauthorized',
  'not_in_room',
  'room_not_found',
  'room_full',
  'room_banned',
  'voice_capacity_exceeded',
  'rate_limited',
  'locked_out',
  'server_busy',
  'too_many_connections',
]);

export type ProtocolErrorCode = z.infer<typeof ProtocolErrorCodeSchema>;

/**
 * Bureau 13 Phase 2 — Stylized Detective Wardrobe Schemas.
 */
export const DetectiveHairstyleSchema = z.enum([
  'swept_classic',
  'curly_volume',
  'short_fade',
  'messy_detective',
  'shoulder_bob',
  'bun_ponytail',
]);
export type DetectiveHairstyle = z.infer<typeof DetectiveHairstyleSchema>;

export const DetectiveOutfitSchema = z.enum([
  'trench_coat',
  'suspenders_shirt',
  'corduroy_blazer',
  'deccan_field_jacket',
]);
export type DetectiveOutfit = z.infer<typeof DetectiveOutfitSchema>;

export const DetectiveOutfitColorSchema = z.enum([
  'charcoal',
  'camel',
  'olive',
  'oxblood',
  'navy',
  'slate',
]);
export type DetectiveOutfitColor = z.infer<typeof DetectiveOutfitColorSchema>;

export const DetectiveAccessorySchema = z.enum([
  'none',
  'tortoiseshell_glasses',
  'classic_aviators',
  'vintage_fedora',
  'newsboy_cap',
  'press_scarf',
  'brass_wristwatch',
]);
export type DetectiveAccessory = z.infer<typeof DetectiveAccessorySchema>;

export const DetectiveRoleBadgeSchema = z.enum([
  'lead_investigator',
  'darkroom_tech',
  'audio_analyst',
  'archivist',
  'field_scout',
]);
export type DetectiveRoleBadge = z.infer<typeof DetectiveRoleBadgeSchema>;

export const DetectiveHeldToolSchema = z.enum([
  'flashlight',
  'slr_camera',
  'magnifying_loupe',
  'walkie_talkie',
]);
export type DetectiveHeldTool = z.infer<typeof DetectiveHeldToolSchema>;

export const DetectiveWardrobeConfigSchema = z
  .object({
    skinToneIdx: z.number().int().min(0).max(5),
    hairstyle: DetectiveHairstyleSchema,
    hairColorIdx: z.number().int().min(0).max(4),
    outfit: DetectiveOutfitSchema,
    outfitColor: DetectiveOutfitColorSchema,
    accessory: DetectiveAccessorySchema,
    roleBadge: DetectiveRoleBadgeSchema,
    heldTool: DetectiveHeldToolSchema.optional(),
  })
  .strict();

export type DetectiveWardrobeConfig = z.infer<
  typeof DetectiveWardrobeConfigSchema
>;

export const DEFAULT_DETECTIVE_WARDROBE_CONFIG: DetectiveWardrobeConfig = {
  skinToneIdx: 0,
  hairstyle: 'swept_classic',
  hairColorIdx: 0,
  outfit: 'trench_coat',
  outfitColor: 'camel',
  accessory: 'vintage_fedora',
  roleBadge: 'lead_investigator',
  heldTool: 'flashlight',
};

/**
 * Avatar & Game Rules Schemas (P1 + Bureau 13 Phase 2).
 */
export const AvatarConfigSchema = z
  .object({
    tone: z.number().int().min(0).max(15),
    eyes: z.number().int().min(0).max(15),
    mouth: z.number().int().min(0).max(15),
    accessory: z.number().int().min(0).max(15),
    carPaintHex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    detective: DetectiveWardrobeConfigSchema.optional(),
  })
  .strict();

export type AvatarConfig = z.infer<typeof AvatarConfigSchema>;

export const StudioGameIdSchema = z.enum(['sketch', 'track', 'bureau']);
export type StudioGameId = z.infer<typeof StudioGameIdSchema>;

/**
 * Bureau 13 Phase 6 — Shared Enums, Rules & Authoritative State Schemas.
 */
export const BureauLocationIdSchema = z.enum([
  'bureau_hq',
  'signal_cabin_4',
  'mortuary_annex',
  'quarters_14b',
  'parcel_godown',
]);
export type BureauLocationIdProtocol = z.infer<typeof BureauLocationIdSchema>;

export const BureauRoleSchema = z.enum([
  'LEAD_INVESTIGATOR',
  'DARKROOM_TECH',
  'AUDIO_ANALYST',
  'ARCHIVIST',
  'FIELD_SCOUT',
]);
export type BureauRole = z.infer<typeof BureauRoleSchema>;

export const BureauPhaseSchema = z.enum([
  'LOBBY',
  'MINUTE_ZERO',
  'ACT_1',
  'ACT_2',
  'ACT_3_CLIMAX',
  'ENDING_SOLVED',
  'ENDING_UNSOLVED',
]);
export type BureauPhase = z.infer<typeof BureauPhaseSchema>;

export const BureauEvidenceCategorySchema = z.enum([
  'photo',
  'dossier',
  'audio',
  'registry',
  'darkroom',
  'note',
]);
export type BureauEvidenceCategory = z.infer<typeof BureauEvidenceCategorySchema>;

export const BureauPinFlagSchema = z.enum([
  'unreviewed',
  'key_lead',
  'contradiction',
  'verified',
]);
export type BureauPinFlag = z.infer<typeof BureauPinFlagSchema>;

export const BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS = 24_000;
export const BureauPhotoDataUrlSchema = z
  .string()
  .max(BUREAU_MAX_SYNC_PHOTO_DATA_URL_CHARS)
  .refine(
    (val) => /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(val),
    'Invalid Bureau photo data URL format'
  );

export const BureauVoiceModeSchema = z.enum(['spatial_radio', 'always_room']);
export type BureauVoiceMode = z.infer<typeof BureauVoiceModeSchema>;

export const BureauRoleAssignmentModeSchema = z.enum(['auto', 'manual']);
export type BureauRoleAssignmentMode = z.infer<
  typeof BureauRoleAssignmentModeSchema
>;

export const BureauRulesSchema = z
  .object({
    sessionMinutes: z.union([z.literal(25), z.literal(35), z.literal(45)]),
    maxPlayers: z.number().int().min(BUREAU_MIN_PLAYERS).max(BUREAU_MAX_PLAYERS),
    voiceMode: BureauVoiceModeSchema.optional(),
    roleAssignment: BureauRoleAssignmentModeSchema.optional(),
  })
  .strict();
export type BureauRules = z.infer<typeof BureauRulesSchema>;

export const DEFAULT_BUREAU_RULES: BureauRules = {
  sessionMinutes: 35,
  maxPlayers: 8,
  voiceMode: 'spatial_radio',
  roleAssignment: 'auto',
};

export const BureauAccusationPinsSchema = z
  .object({
    KILLER: z.string().min(1).max(48),
    LOCKER_7: z.string().min(1).max(48),
    CRASH_TIME: z.string().min(1).max(48),
    FIFTH_CONSPIRATOR: z.string().min(1).max(48),
    KILLER_LOCATION: z.string().min(1).max(48),
  })
  .strict();
export type BureauAccusationPins = z.infer<typeof BureauAccusationPinsSchema>;

export const SketchModeSchema = z.enum([
  'CLASSIC',
  'HIDDEN',
  'COMBO',
  'BLIND_INK',
  'SPEED_BLITZ',
]);
export type SketchMode = z.infer<typeof SketchModeSchema>;

export const CustomWordsModeSchema = z.enum(['OFF', 'MIX', 'CUSTOM_ONLY']);
export type CustomWordsMode = z.infer<typeof CustomWordsModeSchema>;

export const SketchRulesSchema = z
  .object({
    rounds: z.number().int().min(1).max(10),
    drawTimeSec: z.number().int().min(15).max(240),
    mode: SketchModeSchema,
    customWordsMode: CustomWordsModeSchema,
    customWords: z.array(z.string().min(1).max(20)).max(60),
    maxPlayers: z.number().int().min(SKETCH_MIN_PLAYERS).max(SKETCH_MAX_PLAYERS),
  })
  .strict();

export type SketchRules = z.infer<typeof SketchRulesSchema>;

export const TrackMultiplayerModeSchema = z.enum([
  'TIME_ATTACK_LIVE',
  'GRAND_PRIX_RACE',
  'GRAND_PRIX_CUP',
  'KNOCKOUT',
]);
export type TrackMultiplayerMode = z.infer<typeof TrackMultiplayerModeSchema>;

export const TrackRulesSchema = z
  .object({
    mode: TrackMultiplayerModeSchema,
    trackId: z
      .string()
      .min(1)
      .max(16_384)
      .refine(
        (id) =>
          isValidTrackId(id) ||
          (id.startsWith('TRK1-') &&
            id.length <= 16_384 &&
            /^TRK1-[A-Za-z0-9\-_]{8,}$/.test(id)),
        {
          message: 'Unknown official trackId or invalid TRK1 share code.',
        }
      ),
    sessionMinutes: z.union([z.literal(3), z.literal(5)]),
    laps: z.number().int().min(1).max(10),
    maxPlayers: z.number().int().min(TRACK_MIN_PLAYERS).max(TRACK_MAX_PLAYERS),
  })
  .strict();

export type TrackRules = z.infer<typeof TrackRulesSchema>;

export const DEFAULT_SKETCH_RULES: SketchRules = {
  rounds: 3,
  drawTimeSec: 80,
  mode: 'CLASSIC',
  customWordsMode: 'OFF',
  customWords: [],
  maxPlayers: 8,
};

export const DEFAULT_TRACK_RULES: TrackRules = {
  mode: 'TIME_ATTACK_LIVE',
  trackId: DEFAULT_TRACK_ID,
  sessionMinutes: 3,
  laps: 3,
  maxPlayers: 8,
};

/**
 * Client -> Server message schemas (strictly versioned v: 1).
 */
export const SessionHelloMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('session:hello'),
    playerId: z.string().min(8).max(64),
    sessionToken: z.string().min(16).max(128).optional(),
    displayName: z.string().min(1).max(32),
    avatar: AvatarConfigSchema.optional(),
  })
  .strict();

export const ProfileUpdateMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('profile:update'),
    displayName: z.string().min(1).max(32),
    avatar: AvatarConfigSchema,
  })
  .strict();

export const RoomCreateMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('room:create'),
    displayName: z.string().min(1).max(32).optional(),
    avatar: AvatarConfigSchema.optional(),
    game: StudioGameIdSchema.optional(),
  })
  .strict();

export const RoomJoinMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('room:join'),
    roomCode: z.string().min(1).max(16),
    displayName: z.string().min(1).max(32).optional(),
    avatar: AvatarConfigSchema.optional(),
    sessionToken: z.string().min(1).max(128).optional(),
  })
  .strict();

export const RoomQuickPlayMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('room:quickplay'),
    displayName: z.string().min(1).max(32).optional(),
    avatar: AvatarConfigSchema.optional(),
    game: StudioGameIdSchema.optional(),
  })
  .strict();

export const RoomLeaveMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('room:leave'),
  })
  .strict();

export const LobbyReadyMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('lobby:ready'),
    ready: z.boolean(),
  })
  .strict();

export const LobbyGameMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('lobby:game'),
    game: StudioGameIdSchema,
  })
  .strict();

export const LobbyRulesMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('lobby:rules'),
    sketchRules: SketchRulesSchema.partial().optional(),
    trackRules: TrackRulesSchema.partial().optional(),
    bureauRules: BureauRulesSchema.partial().optional(),
  })
  .strict();

export const LobbyStartMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('lobby:start'),
    action: z.enum(['start', 'cancel']),
  })
  .strict();

export const LobbyModerateMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('lobby:moderate'),
    action: z.enum(['kick', 'ban', 'promote', 'votekick']),
    targetPlayerId: z.string().min(1).max(64),
  })
  .strict();

export const VoiceSignalTypeSchema = z.enum([
  'join',
  'leave',
  'speaking',
  'offer',
  'answer',
  'ice',
]);
export type VoiceSignalType = z.infer<typeof VoiceSignalTypeSchema>;

export const IceCandidatePayloadSchema = z
  .object({
    candidate: z.string().max(2048),
    sdpMid: z.string().max(128).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(32).nullable().optional(),
  })
  .strict();

export const VoiceSignalMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('voice:signal'),
    signalType: VoiceSignalTypeSchema,
    targetPlayerId: z.string().min(1).max(64).optional(),
    speaking: z.boolean().optional(),
    sdp: z.string().max(12288).optional(),
    candidate: IceCandidatePayloadSchema.optional(),
  })
  .strict();

export const ChatSendMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('chat:send'),
    text: z.string(),
    clientMsgId: z.string().min(1).max(64).optional(),
  })
  .strict();

export const SysPingMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('sys:ping'),
    clientTimeMs: z.number().finite(),
    seq: z.number().int().nonnegative(),
  })
  .strict();

export const SketchPointSchema = z.tuple([
  z.number().min(0).max(1),
  z.number().min(0).max(1),
]);
export type SketchPoint = z.infer<typeof SketchPointSchema>;

export const SketchStrokeOpSchema = z
  .object({
    kind: z.literal('stroke'),
    id: z.string().min(1).max(64),
    tool: z.enum(['pen', 'eraser']),
    color: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .default('#1D1D1F'),
    width: z.number().min(1).max(48),
    opacity: z.number().min(0.1).max(1).optional(),
    mirror: z.boolean().optional(),
    points: z.array(SketchPointSchema).min(1).max(256),
  })
  .strict();

export const SketchFillOpSchema = z
  .object({
    kind: z.literal('fill'),
    id: z.string().min(1).max(64),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    color: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .default('#1D1D1F'),
  })
  .strict();

export const SketchUndoOpSchema = z
  .object({
    kind: z.literal('undo'),
  })
  .strict();

export const SketchRedoOpSchema = z
  .object({
    kind: z.literal('redo'),
  })
  .strict();

export const SketchClearOpSchema = z
  .object({
    kind: z.literal('clear'),
  })
  .strict();

export const SketchSelectWordOpSchema = z
  .object({
    kind: z.literal('select_word'),
    wordIndex: z.number().int().min(0).max(4),
  })
  .strict();

export const SketchOpSchema = z.discriminatedUnion('kind', [
  SketchStrokeOpSchema,
  SketchFillOpSchema,
  SketchUndoOpSchema,
  SketchRedoOpSchema,
  SketchClearOpSchema,
  SketchSelectWordOpSchema,
]);
export type SketchOp = z.infer<typeof SketchOpSchema>;

export const SketchOpsClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('sketch:ops'),
    ops: z.array(SketchOpSchema).min(1).max(32),
  })
  .strict();

export const TrackEventClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('track:event'),
    matchSeq: z.number().int().nonnegative(),
    kind: z.enum(['checkpoint', 'lap_complete', 'race_finish']),
    checkpointIndex: z.number().int().min(0).max(64),
    totalCheckpoints: z.number().int().min(1).max(64),
    lap: z.number().int().min(1).max(20),
    lapTimeMs: z.number().finite().positive().optional(),
    raceTimeMs: z.number().finite().positive().optional(),
    pbEligible: z.boolean().optional(),
  })
  .strict();

export const BureauRoleSelectClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:role_select'),
    role: BureauRoleSchema,
  })
  .strict();

export const BureauAvatarUpdateClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:avatar_update'),
    wardrobe: DetectiveWardrobeConfigSchema,
  })
  .strict();

export const BureauTravelClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:travel'),
    locationId: BureauLocationIdSchema,
  })
  .strict();

export const BureauInteractClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:interact'),
    propId: z.string().min(1).max(64),
    action: z
      .enum([
        'inspect',
        'discover_clue',
        'unlock_roll_09',
        'pratap_confessed',
        'roll09_inverted',
        'spend_rupees',
        'open_locker_07',
        'trigger_scare',
        'defuse_rig',
      ])
      .optional(),
    clueId: z.string().min(1).max(64).optional(),
    clueTitle: z.string().min(1).max(96).optional(),
    clueSubtitle: z.string().min(1).max(96).optional(),
    clueCategory: BureauEvidenceCategorySchema.optional(),
    backNote: z.string().max(240).optional(),
    rupeeCost: z.number().int().min(0).max(2000).optional(),
  })
  .strict();

export const BureauCorkboardPinActionSchema = z.enum([
  'upsert',
  'remove',
  'unpin',
  'restore',
  'undo',
  'redo',
]);
export type BureauCorkboardPinAction = z.infer<
  typeof BureauCorkboardPinActionSchema
>;

export const BureauCorkboardPinClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:corkboard_pin'),
    action: BureauCorkboardPinActionSchema.optional(),
    pinId: z.string().min(1).max(64),
    title: z.string().min(1).max(96).optional(),
    subtitle: z.string().max(96).optional(),
    description: z.string().max(320).optional(),
    category: BureauEvidenceCategorySchema.optional(),
    backNote: z.string().max(240).optional(),
    dataUrl: BureauPhotoDataUrlSchema.optional(),
    locationId: BureauLocationIdSchema.optional(),
    subjectTag: z.string().min(1).max(64).optional(),
    capturedBy: z.string().min(1).max(48).optional(),
    capturedAtLabel: z.string().min(1).max(48).optional(),
    zoomLabel: z.string().min(1).max(24).optional(),
    flag: BureauPinFlagSchema.optional(),
    u: z.number().finite().min(0.05).max(0.95).optional(),
    vCoord: z.number().finite().min(0.08).max(0.92).optional(),
  })
  .strict();

export const BureauCorkboardLinkClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:corkboard_link'),
    action: z.enum(['add', 'remove', 'update']),
    linkId: z.string().min(1).max(64).optional(),
    fromPinId: z.string().min(1).max(64),
    toPinId: z.string().min(1).max(64),
    tag: z.string().min(1).max(48).optional(),
  })
  .strict();

export const BureauPhoneCallClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:phone_call'),
    action: z.enum(['answer_line_2', 'dial_number']),
    dialedNumber: z.string().min(1).max(24).optional(),
  })
  .strict();

export const BureauFinalAccuseClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:final_accuse'),
    pins: BureauAccusationPinsSchema,
  })
  .strict();

export const BureauTransformClientMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:transform'),
    x: z.number().finite().min(-120).max(120),
    y: z.number().finite().min(-15).max(40),
    z: z.number().finite().min(-120).max(120),
    yaw: z.number().finite().min(-25).max(25),
    pitch: z.number().finite().min(-2).max(2),
    crouch: z.boolean(),
    flashlightOn: z.boolean(),
    heldTool: DetectiveHeldToolSchema,
    locationId: BureauLocationIdSchema,
  })
  .strict();

export const ClientMessageSchema = z.discriminatedUnion('t', [
  SessionHelloMessageSchema,
  ProfileUpdateMessageSchema,
  RoomCreateMessageSchema,
  RoomJoinMessageSchema,
  RoomQuickPlayMessageSchema,
  RoomLeaveMessageSchema,
  LobbyReadyMessageSchema,
  LobbyGameMessageSchema,
  LobbyRulesMessageSchema,
  LobbyStartMessageSchema,
  LobbyModerateMessageSchema,
  VoiceSignalMessageSchema,
  ChatSendMessageSchema,
  SketchOpsClientMessageSchema,
  TrackEventClientMessageSchema,
  BureauRoleSelectClientMessageSchema,
  BureauAvatarUpdateClientMessageSchema,
  BureauTravelClientMessageSchema,
  BureauInteractClientMessageSchema,
  BureauCorkboardPinClientMessageSchema,
  BureauCorkboardLinkClientMessageSchema,
  BureauPhoneCallClientMessageSchema,
  BureauFinalAccuseClientMessageSchema,
  BureauTransformClientMessageSchema,
  SysPingMessageSchema,
]);

export type SessionHelloMessage = z.infer<typeof SessionHelloMessageSchema>;
export type ProfileUpdateMessage = z.infer<typeof ProfileUpdateMessageSchema>;
export type RoomCreateMessage = z.infer<typeof RoomCreateMessageSchema>;
export type RoomJoinMessage = z.infer<typeof RoomJoinMessageSchema>;
export type RoomQuickPlayMessage = z.infer<typeof RoomQuickPlayMessageSchema>;
export type RoomLeaveMessage = z.infer<typeof RoomLeaveMessageSchema>;
export type LobbyReadyMessage = z.infer<typeof LobbyReadyMessageSchema>;
export type LobbyGameMessage = z.infer<typeof LobbyGameMessageSchema>;
export type LobbyRulesMessage = z.infer<typeof LobbyRulesMessageSchema>;
export type LobbyStartMessage = z.infer<typeof LobbyStartMessageSchema>;
export type LobbyModerateMessage = z.infer<typeof LobbyModerateMessageSchema>;
export type VoiceSignalMessage = z.infer<typeof VoiceSignalMessageSchema>;
export type ChatSendMessage = z.infer<typeof ChatSendMessageSchema>;
export type SketchOpsClientMessage = z.infer<typeof SketchOpsClientMessageSchema>;
export type TrackEventClientMessage = z.infer<typeof TrackEventClientMessageSchema>;
export type BureauRoleSelectClientMessage = z.infer<
  typeof BureauRoleSelectClientMessageSchema
>;
export type BureauAvatarUpdateClientMessage = z.infer<
  typeof BureauAvatarUpdateClientMessageSchema
>;
export type BureauTravelClientMessage = z.infer<
  typeof BureauTravelClientMessageSchema
>;
export type BureauInteractClientMessage = z.infer<
  typeof BureauInteractClientMessageSchema
>;
export type BureauCorkboardPinClientMessage = z.infer<
  typeof BureauCorkboardPinClientMessageSchema
>;
export type BureauCorkboardLinkClientMessage = z.infer<
  typeof BureauCorkboardLinkClientMessageSchema
>;
export type BureauPhoneCallClientMessage = z.infer<
  typeof BureauPhoneCallClientMessageSchema
>;
export type BureauFinalAccuseClientMessage = z.infer<
  typeof BureauFinalAccuseClientMessageSchema
>;
export type BureauTransformClientMessage = z.infer<
  typeof BureauTransformClientMessageSchema
>;
export type BureauClientMessage =
  | BureauRoleSelectClientMessage
  | BureauAvatarUpdateClientMessage
  | BureauTravelClientMessage
  | BureauInteractClientMessage
  | BureauCorkboardPinClientMessage
  | BureauCorkboardLinkClientMessage
  | BureauPhoneCallClientMessage
  | BureauFinalAccuseClientMessage
  | BureauTransformClientMessage;
export type SysPingMessage = z.infer<typeof SysPingMessageSchema>;
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/**
 * Server -> Client message schemas (v: 1).
 */
export const PublicPlayerSchema = z
  .object({
    playerId: z.string(),
    displayName: z.string(),
    avatar: AvatarConfigSchema,
    playerIdx: z.number().int().min(0).max(255),
    isHost: z.boolean(),
    ready: z.boolean(),
    voiceJoined: z.boolean(),
    voiceSpeaking: z.boolean(),
    isSpectator: z.boolean(),
    connected: z.boolean(),
    inGracePeriod: z.boolean(),
    joinedAtMs: z.number().int(),
  })
  .strict();

export type PublicPlayer = z.infer<typeof PublicPlayerSchema>;

export const ActiveVotekickSchema = z
  .object({
    targetPlayerId: z.string(),
    voterIds: z.array(z.string()),
    requiredVotes: z.number().int().positive(),
    endsAtMs: z.number(),
  })
  .strict();

export type ActiveVotekick = z.infer<typeof ActiveVotekickSchema>;

export const ChatEntrySchema = z
  .object({
    id: z.string(),
    roomCode: z.string(),
    playerId: z.string(),
    displayName: z.string(),
    text: z.string(),
    serverTimeMs: z.number(),
    system: z.boolean().optional(),
  })
  .strict();

export type ChatEntry = z.infer<typeof ChatEntrySchema>;

export const RoomPhaseSchema = z.enum(['LOBBY', 'COUNTDOWN', 'IN_GAME']);
export type RoomPhase = z.infer<typeof RoomPhaseSchema>;

export const RoomSnapshotSchema = z
  .object({
    roomCode: z.string(),
    hostId: z.string(),
    stateSeq: z.number().int().positive(),
    matchSeq: z.number().int().nonnegative(),
    serverTimeMs: z.number(),
    selectedGame: StudioGameIdSchema,
    phase: RoomPhaseSchema,
    countdownEndsAtMs: z.number().nullable(),
    sketchRules: SketchRulesSchema,
    trackRules: TrackRulesSchema,
    bureauRules: BureauRulesSchema.optional(),
    activeVotekicks: z.array(ActiveVotekickSchema),
    voiceLockedByCapacity: z.boolean(),
    players: z.array(PublicPlayerSchema),
    chatHistory: z.array(ChatEntrySchema),
  })
  .strict();

export type RoomSnapshot = z.infer<typeof RoomSnapshotSchema>;

export const SessionWelcomeMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('session:welcome'),
    playerId: z.string(),
    sessionToken: z.string(),
    displayName: z.string(),
    avatar: AvatarConfigSchema,
    serverTimeMs: z.number(),
    wsMaxPayload: z.number().int(),
  })
  .strict();

export const RoomStateMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('room:state'),
    room: RoomSnapshotSchema,
    reclaimedSeat: z.boolean().optional(),
  })
  .strict();

export const RoomLeftMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('room:left'),
    roomCode: z.string(),
    reason: z.string(),
  })
  .strict();

export const RoomKickedMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('room:kicked'),
    roomCode: z.string(),
    reason: z.enum(['kicked', 'banned', 'votekicked']),
    message: z.string(),
  })
  .strict();

export const VoiceSignalServerMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('voice:signal'),
    fromPlayerId: z.string(),
    targetPlayerId: z.string().optional(),
    signalType: VoiceSignalTypeSchema,
    speaking: z.boolean().optional(),
    sdp: z.string().optional(),
    candidate: IceCandidatePayloadSchema.optional(),
  })
  .strict();

export const ChatBroadcastMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('chat:message'),
    message: ChatEntrySchema,
  })
  .strict();

export const SysPongMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('sys:pong'),
    clientTimeMs: z.number(),
    serverTimeMs: z.number(),
    seq: z.number().int().nonnegative(),
  })
  .strict();

export const SysErrorMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('sys:error'),
    code: ProtocolErrorCodeSchema,
    message: z.string(),
    refType: z.string().optional(),
  })
  .strict();

export const SketchOpsServerMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('sketch:ops'),
    fromPlayerId: z.string(),
    ops: z.array(SketchOpSchema),
  })
  .strict();

export const SketchFsmPhaseSchema = z.enum([
  'WAITING',
  'WORD_SELECTION',
  'DRAWING',
  'TURN_END',
  'GAME_OVER',
]);
export type SketchFsmPhase = z.infer<typeof SketchFsmPhaseSchema>;

export const SketchRoundStateMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('sketch:round_state'),
    round: z.number().int().min(1),
    totalRounds: z.number().int().min(1),
    drawerPlayerId: z.string(),
    drawerName: z.string(),
    maskedWord: z.string(),
    endsAtMs: z.number(),
    guessedPlayerIds: z.array(z.string()),
    scores: z.record(z.string(), z.number().int().nonnegative()),
    phase: z.enum(['drawing', 'reveal', 'finished']),
    fsmPhase: SketchFsmPhaseSchema.optional(),
    mode: SketchModeSchema.optional(),
    revealedWord: z.string().optional(),
  })
  .strict();

export const SketchDrawerWordMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('sketch:drawer_word'),
    word: z.string(),
    wordChoices: z.array(z.string()).optional(),
    round: z.number().int().min(1),
  })
  .strict();

export const SketchHintMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('sketch:hint'),
    text: z.string(),
  })
  .strict();

export const TrackLiveStandingEntrySchema = z
  .object({
    playerId: z.string(),
    playerIdx: z.number().int().min(0).max(255),
    displayName: z.string(),
    position: z.number().int().min(1),
    lap: z.number().int().min(1),
    checkpoint: z.number().int().min(0),
    bestLapMs: z.number().finite().positive().nullable(),
    lastLapMs: z.number().finite().positive().nullable(),
    finishTimeMs: z.number().finite().positive().nullable(),
    finished: z.boolean(),
    eliminated: z.boolean(),
    eliminatedOnLap: z.number().int().positive().nullable(),
  })
  .strict();

export type TrackLiveStandingEntry = z.infer<
  typeof TrackLiveStandingEntrySchema
>;

export const TrackRaceStateMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('track:race_state'),
    matchSeq: z.number().int().nonnegative(),
    mode: TrackMultiplayerModeSchema,
    trackId: z.string(),
    sessionEndsAtMs: z.number().nullable(),
    totalLaps: z.number().int().min(1),
    standings: z.array(TrackLiveStandingEntrySchema),
    knockoutBanner: z
      .object({
        eliminatedPlayerId: z.string(),
        eliminatedDisplayName: z.string(),
        lap: z.number().int().min(1),
      })
      .strict()
      .nullable(),
    sessionFinished: z.boolean(),
    plausibilityRejections: z.number().int().nonnegative(),
  })
  .strict();

export const BureauSyncedPinSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    subtitle: z.string(),
    description: z.string().optional(),
    category: BureauEvidenceCategorySchema,
    u: z.number(),
    vCoord: z.number(),
    backNote: z.string().optional(),
    dataUrl: BureauPhotoDataUrlSchema.optional(),
    locationId: BureauLocationIdSchema.optional(),
    subjectTag: z.string().optional(),
    capturedBy: z.string().optional(),
    capturedAtLabel: z.string().optional(),
    zoomLabel: z.string().optional(),
    flag: BureauPinFlagSchema.optional(),
    pinnedByPlayerId: z.string(),
  })
  .strict();
export type BureauSyncedPin = z.infer<typeof BureauSyncedPinSchema>;

export const BureauSyncedLinkSchema = z
  .object({
    id: z.string(),
    fromPinId: z.string(),
    toPinId: z.string(),
    tag: z.string(),
    linkedByPlayerId: z.string(),
  })
  .strict();
export type BureauSyncedLink = z.infer<typeof BureauSyncedLinkSchema>;

export const BureauPlayerPublicStateSchema = z
  .object({
    playerId: z.string(),
    displayName: z.string(),
    role: BureauRoleSchema,
    locationId: BureauLocationIdSchema,
    wardrobe: DetectiveWardrobeConfigSchema,
    connected: z.boolean(),
    returnVisitCount: z.number().int().nonnegative(),
  })
  .strict();
export type BureauPlayerPublicState = z.infer<
  typeof BureauPlayerPublicStateSchema
>;

export const BureauEvidenceStateSchema = z
  .object({
    discoveredClueIds: z.array(z.string()),
    pins: z.array(BureauSyncedPinSchema),
    unpinnedPins: z.array(BureauSyncedPinSchema).optional(),
    links: z.array(BureauSyncedLinkSchema),
    roll09Unlocked: z.boolean(),
    rupeesBalance: z.number().int().nonnegative(),
    subbaRaoCallCount: z.number().int().nonnegative(),
    mortuaryRegisterUnlocked: z.boolean(),
    locker07Opened: z.boolean(),
    rigDefused: z.boolean(),
    boardSolved: z.boolean(),
    accusationAttempts: z.number().int().nonnegative(),
  })
  .strict();
export type BureauEvidenceState = z.infer<typeof BureauEvidenceStateSchema>;

export const BureauEndingVerdictSchema = z
  .object({
    solved: z.boolean(),
    solvedCount: z.number().int().min(0).max(5),
    totalSlots: z.number().int().min(1).max(5),
    summary: z.string(),
    revealedSolution: BureauAccusationPinsSchema.optional(),
  })
  .strict();
export type BureauEndingVerdict = z.infer<typeof BureauEndingVerdictSchema>;

export const BureauStateServerMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:state'),
    matchSeq: z.number().int().nonnegative(),
    phase: BureauPhaseSchema,
    startedAtMs: z.number(),
    deadlineEndsAt: z.number(),
    sessionMinutes: z.union([z.literal(25), z.literal(35), z.literal(45)]),
    inGameMinutesElapsed: z.number().nonnegative(),
    sharedToolsUnlocked: z.boolean(),
    players: z.array(BureauPlayerPublicStateSchema),
    evidenceState: BureauEvidenceStateSchema,
    endingVerdict: BureauEndingVerdictSchema.nullable(),
  })
  .strict();

export const BureauTransformServerMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:transform'),
    fromPlayerId: z.string(),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    yaw: z.number(),
    pitch: z.number(),
    crouch: z.boolean(),
    flashlightOn: z.boolean(),
    heldTool: DetectiveHeldToolSchema,
    locationId: BureauLocationIdSchema,
    serverTimeMs: z.number(),
  })
  .strict();

export const BureauEventServerMessageSchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    t: z.literal('bureau:event'),
    kind: z.enum([
      'scare_silence',
      'travel_notice',
      'phone_bulletin',
      'accuse_feedback',
      'breaker_trip',
    ]),
    actorPlayerId: z.string().optional(),
    locationId: BureauLocationIdSchema.optional(),
    headline: z.string(),
    detail: z.string(),
    durationSec: z.number().positive().max(15).optional(),
    solvedCount: z.number().int().min(0).max(5).optional(),
    serverTimeMs: z.number(),
  })
  .strict();

export const ServerMessageSchema = z.discriminatedUnion('t', [
  SessionWelcomeMessageSchema,
  RoomStateMessageSchema,
  RoomLeftMessageSchema,
  RoomKickedMessageSchema,
  VoiceSignalServerMessageSchema,
  ChatBroadcastMessageSchema,
  SketchOpsServerMessageSchema,
  SketchRoundStateMessageSchema,
  SketchDrawerWordMessageSchema,
  SketchHintMessageSchema,
  TrackRaceStateMessageSchema,
  BureauStateServerMessageSchema,
  BureauTransformServerMessageSchema,
  BureauEventServerMessageSchema,
  SysPongMessageSchema,
  SysErrorMessageSchema,
]);

export type SessionWelcomeMessage = z.infer<typeof SessionWelcomeMessageSchema>;
export type RoomStateMessage = z.infer<typeof RoomStateMessageSchema>;
export type RoomLeftMessage = z.infer<typeof RoomLeftMessageSchema>;
export type RoomKickedMessage = z.infer<typeof RoomKickedMessageSchema>;
export type VoiceSignalServerMessage = z.infer<
  typeof VoiceSignalServerMessageSchema
>;
export type ChatBroadcastMessage = z.infer<typeof ChatBroadcastMessageSchema>;
export type SketchOpsServerMessage = z.infer<typeof SketchOpsServerMessageSchema>;
export type SketchRoundStateMessage = z.infer<
  typeof SketchRoundStateMessageSchema
>;
export type SketchDrawerWordMessage = z.infer<
  typeof SketchDrawerWordMessageSchema
>;
export type SketchHintMessage = z.infer<typeof SketchHintMessageSchema>;
export type TrackRaceStateMessage = z.infer<typeof TrackRaceStateMessageSchema>;
export type BureauStateServerMessage = z.infer<
  typeof BureauStateServerMessageSchema
>;
export type BureauTransformServerMessage = z.infer<
  typeof BureauTransformServerMessageSchema
>;
export type BureauEventServerMessage = z.infer<
  typeof BureauEventServerMessageSchema
>;
export type SysPongMessage = z.infer<typeof SysPongMessageSchema>;
export type SysErrorMessage = z.infer<typeof SysErrorMessageSchema>;
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

/**
 * Result of parsing an inbound client text frame through the untrusted JSON pipeline.
 */
export type InboundParseResult =
  | {
      readonly ok: true;
      readonly message: ClientMessage;
      readonly byteLength: number;
    }
  | {
      readonly ok: false;
      readonly code: ProtocolErrorCode;
      readonly reason: string;
      readonly closeCode?: number;
      readonly refType?: string;
    };

const utf8Encoder = new TextEncoder();

export function getUtf8ByteLength(rawText: string): number {
  return utf8Encoder.encode(rawText).byteLength;
}

/**
 * Untrusted JSON Pipeline:
 * 1. Check transport ceiling (`wsMaxPayload`, default 32 KB).
 * 2. Parse JSON in try/catch.
 * 3. Enforce max nesting depth (8) & block dangerous own keys (`__proto__`, `constructor`, `prototype`).
 * 4. Verify envelope `v` (returning `bad_version` + close 4001 on version mismatch) and `t`.
 * 5. Enforce per-type byte cap and active phase status from `MESSAGE_TYPE_CAPS`.
 * 6. Validate through strict Zod schema + domain validators (`validateDisplayName`, `validateChatText`, `normalizeRoomCode`).
 */
export function parseInboundClientJson(
  rawText: string,
  wsMaxPayload: number = DEFAULT_WS_MAX_PAYLOAD
): InboundParseResult {
  const byteLength = getUtf8ByteLength(rawText);

  if (byteLength > wsMaxPayload) {
    return {
      ok: false,
      code: 'payload_too_large',
      reason: `Frame size ${byteLength} B exceeds maximum transport payload of ${wsMaxPayload} B.`,
      closeCode: 1009,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Malformed JSON frame.',
    };
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Envelope must be a JSON object.',
    };
  }

  const safetyCheck = inspectJsonSafety(parsed, MAX_JSON_NESTING_DEPTH);
  if (!safetyCheck.ok) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: safetyCheck.reason,
    };
  }

  const record = parsed as Record<string, unknown>;
  const version = record['v'];
  const msgType = typeof record['t'] === 'string' ? record['t'] : undefined;

  if (version !== PROTOCOL_VERSION) {
    return {
      ok: false,
      code: 'bad_version',
      reason: `Unsupported protocol version "${String(version)}". Expected v=${PROTOCOL_VERSION}.`,
      closeCode: 4001,
      refType: msgType,
    };
  }

  if (!msgType) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Missing message type field "t".',
    };
  }

  const capEntry = MESSAGE_TYPE_CAPS[msgType];
  if (!capEntry) {
    if (byteLength > DEFAULT_JSON_MESSAGE_CAP) {
      return {
        ok: false,
        code: 'payload_too_large',
        reason: `Frame exceeds default ${DEFAULT_JSON_MESSAGE_CAP} B cap.`,
        refType: msgType,
      };
    }
    return {
      ok: false,
      code: 'bad_frame',
      reason: `Unknown message type "${msgType}".`,
      refType: msgType,
    };
  }

  if (!capEntry.enabledInP0) {
    return {
      ok: false,
      code: 'unsupported_type',
      reason: `Message type "${msgType}" is reserved for phase ${capEntry.phase} and disabled in current phase.`,
      refType: msgType,
    };
  }

  if (byteLength > capEntry.maxBytes) {
    return {
      ok: false,
      code: 'payload_too_large',
      reason: `Message "${msgType}" size ${byteLength} B exceeds cap of ${capEntry.maxBytes} B.`,
      refType: msgType,
    };
  }

  const zodResult = ClientMessageSchema.safeParse(parsed);
  if (!zodResult.success) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: zodResult.error.issues[0]?.message ?? 'Invalid message schema.',
      refType: msgType,
    };
  }

  const msg = zodResult.data;

  if (msg.t === 'session:hello' || msg.t === 'profile:update') {
    const nameCheck = validateDisplayName(msg.displayName);
    if (!nameCheck.ok) {
      return {
        ok: false,
        code: 'invalid_input',
        reason: nameCheck.reason,
        refType: msg.t,
      };
    }
    return {
      ok: true,
      byteLength,
      message: {
        ...msg,
        displayName: nameCheck.value,
      },
    };
  }

  if (msg.t === 'room:create' || msg.t === 'room:quickplay') {
    if (msg.displayName !== undefined) {
      const nameCheck = validateDisplayName(msg.displayName);
      if (!nameCheck.ok) {
        return {
          ok: false,
          code: 'invalid_input',
          reason: nameCheck.reason,
          refType: msg.t,
        };
      }
      return {
        ok: true,
        byteLength,
        message: {
          ...msg,
          displayName: nameCheck.value,
        },
      };
    }
    return { ok: true, byteLength, message: msg };
  }

  if (msg.t === 'room:join') {
    const codeCheck = normalizeRoomCode(msg.roomCode);
    if (!codeCheck.ok) {
      return {
        ok: false,
        code: 'invalid_input',
        reason: codeCheck.reason,
        refType: msg.t,
      };
    }
    let cleanName: string | undefined;
    if (msg.displayName !== undefined) {
      const nameCheck = validateDisplayName(msg.displayName);
      if (!nameCheck.ok) {
        return {
          ok: false,
          code: 'invalid_input',
          reason: nameCheck.reason,
          refType: msg.t,
        };
      }
      cleanName = nameCheck.value;
    }
    return {
      ok: true,
      byteLength,
      message: {
        ...msg,
        roomCode: codeCheck.value,
        ...(cleanName !== undefined ? { displayName: cleanName } : {}),
      },
    };
  }

  if (msg.t === 'lobby:rules' && msg.sketchRules?.customWords) {
    const sanitizedWords: string[] = [];
    for (const rawWord of msg.sketchRules.customWords) {
      const cleaned = stripControlChars(rawWord);
      if (cleaned.length >= 1 && cleaned.length <= 20) {
        sanitizedWords.push(cleaned);
      }
    }
    return {
      ok: true,
      byteLength,
      message: {
        ...msg,
        sketchRules: {
          ...msg.sketchRules,
          customWords: sanitizedWords,
        },
      },
    };
  }

  if (msg.t === 'chat:send') {
    const chatCheck = validateChatText(msg.text);
    if (!chatCheck.ok) {
      return {
        ok: false,
        code: 'invalid_input',
        reason: chatCheck.reason,
        refType: msg.t,
      };
    }
    return {
      ok: true,
      byteLength,
      message: {
        ...msg,
        text: chatCheck.value,
      },
    };
  }

  return { ok: true, byteLength, message: msg };
}

/**
 * Wrap-aware 16-bit unsigned ordering helper.
 * Returns true if `next` is strictly newer than `prev` in modulo-65536 arithmetic:
 * 1 <= ((next - prev) & 0xFFFF) <= 32767
 */
export function isU16Newer(next: number, prev: number): boolean {
  const diff = (next - prev) & 0xffff;
  return diff >= 1 && diff <= 32767;
}

export function isU16NewerOrEqual(next: number, prev: number): boolean {
  const diff = (next - prev) & 0xffff;
  return diff >= 0 && diff <= 32767;
}

export interface CarTransformFrame {
  readonly playerIdx: number;
  readonly matchSeq?: number;
  readonly seq: number;
  readonly timestamp: number;
  readonly position: readonly [number, number, number];
  readonly quaternion: readonly [number, number, number, number];
  readonly speedMetersPerSec: number;
  readonly checkpoint: number;
  readonly lap: number;
  readonly steer: number;
  readonly throttle: number;
  readonly brakeInput: number;
  readonly flags: {
    readonly braking: boolean;
    readonly boosting: boolean;
    readonly drifting: boolean;
    readonly airborne: boolean;
  };
}

export type BinaryDecodeOutcome =
  | { readonly ok: true; readonly frame: CarTransformFrame }
  | { readonly ok: false; readonly code: ProtocolErrorCode; readonly reason: string };

/**
 * Encodes a Phase 7 compact 28-byte binary car transform frame at 20 Hz:
 * [0: opcode, 1: playerIdx, 2: flagsByte, 3: matchSeq, 4..5: seq,
 *  6..17: x/y/z f32, 18..23: smallest-three quat i16x3, 24..25: speed u16,
 *  26: steer i8, 27: (lap<<5)|checkpoint u8]
 */
export function encodeCompactCarTransformFrame(
  frame: CarTransformFrame
): Uint8Array {
  const buffer = new ArrayBuffer(BINARY_COMPACT_CAR_FRAME_BYTES);
  const view = new DataView(buffer);

  let [qx, qy, qz, qw] = frame.quaternion;
  const norm = Math.hypot(qx, qy, qz, qw);
  if (norm > 1e-8) {
    qx /= norm;
    qy /= norm;
    qz /= norm;
    qw /= norm;
  } else {
    qx = 0;
    qy = 0;
    qz = 0;
    qw = 1;
  }

  const comps = [qx, qy, qz, qw];
  let largestIdx = 0;
  let largestAbs = Math.abs(comps[0]);
  for (let i = 1; i < 4; i++) {
    const a = Math.abs(comps[i]);
    if (a > largestAbs) {
      largestAbs = a;
      largestIdx = i;
    }
  }

  const sign = comps[largestIdx] < 0 ? -1 : 1;
  const kept: number[] = [];
  for (let i = 0; i < 4; i++) {
    if (i !== largestIdx) {
      kept.push(comps[i] * sign);
    }
  }

  let flagsByte = largestIdx & 0x03;
  if (frame.flags.braking) flagsByte |= 1 << 2;
  if (frame.flags.boosting) flagsByte |= 1 << 3;
  if (frame.flags.drifting) flagsByte |= 1 << 4;
  if (frame.flags.airborne) flagsByte |= 1 << 5;

  view.setUint8(0, BINARY_OPCODE_CAR_TRANSFORM);
  view.setUint8(1, frame.playerIdx & 0xff);
  view.setUint8(2, flagsByte);
  view.setUint8(3, (frame.matchSeq ?? 1) & 0xff);
  view.setUint16(4, frame.seq & 0xffff, true);

  view.setFloat32(6, frame.position[0], true);
  view.setFloat32(10, frame.position[1], true);
  view.setFloat32(14, frame.position[2], true);

  for (let i = 0; i < 3; i++) {
    const quantized = Math.max(
      -32767,
      Math.min(32767, Math.round(kept[i] * QUAT_SMALLEST_THREE_SCALE))
    );
    view.setInt16(18 + i * 2, quantized, true);
  }

  const speedCentimetersPerSec = Math.max(
    0,
    Math.min(65535, Math.round(frame.speedMetersPerSec * 100))
  );
  view.setUint16(24, speedCentimetersPerSec, true);

  const steerClamped = Math.max(-1, Math.min(1, frame.steer));
  view.setInt8(26, Math.round(steerClamped * 127));

  const progressByte =
    ((Math.max(0, Math.min(7, frame.lap)) & 0x07) << 5) |
    (Math.max(0, Math.min(31, frame.checkpoint)) & 0x1f);
  view.setUint8(27, progressByte);

  return new Uint8Array(buffer);
}

export function decodeCompactCarTransformFrame(
  bytes: Uint8Array | ArrayBuffer
): BinaryDecodeOutcome {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.byteLength !== BINARY_COMPACT_CAR_FRAME_BYTES) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: `Compact binary car frame must be ${BINARY_COMPACT_CAR_FRAME_BYTES} bytes (got ${u8.byteLength}).`,
    };
  }
  if (u8[0] !== BINARY_OPCODE_CAR_TRANSFORM) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: `Unknown binary opcode 0x${u8[0].toString(16).padStart(2, '0')}.`,
    };
  }

  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const playerIdx = view.getUint8(1);
  const flagsByte = view.getUint8(2);
  if ((flagsByte & 0xc0) !== 0) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Non-zero reserved bits in compact binary car frame flags.',
    };
  }
  const matchSeq = view.getUint8(3);
  const seq = view.getUint16(4, true);

  const px = view.getFloat32(6, true);
  const py = view.getFloat32(10, true);
  const pz = view.getFloat32(14, true);
  if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Non-finite position coordinates in binary car frame.',
    };
  }
  if (
    px < CAR_WORLD_BOUNDS.minX ||
    px > CAR_WORLD_BOUNDS.maxX ||
    py < CAR_WORLD_BOUNDS.minY ||
    py > CAR_WORLD_BOUNDS.maxY ||
    pz < CAR_WORLD_BOUNDS.minZ ||
    pz > CAR_WORLD_BOUNDS.maxZ
  ) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Position coordinates out of world bounds.',
    };
  }

  const c0 = view.getInt16(18, true) / QUAT_SMALLEST_THREE_SCALE;
  const c1 = view.getInt16(20, true) / QUAT_SMALLEST_THREE_SCALE;
  const c2 = view.getInt16(22, true) / QUAT_SMALLEST_THREE_SCALE;
  const sumSq = c0 * c0 + c1 * c1 + c2 * c2;
  if (!Number.isFinite(sumSq) || sumSq > QUAT_MAX_SQUARED_NORM) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: `Quaternion kept components squared norm ${sumSq.toFixed(5)} exceeds ceiling ${QUAT_MAX_SQUARED_NORM}.`,
    };
  }

  const droppedIdx = flagsByte & 0x03;
  const droppedVal = Math.sqrt(Math.max(0, 1 - sumSq));
  const rawQuat: [number, number, number, number] = [0, 0, 0, 0];
  let keptCursor = 0;
  const keptVals = [c0, c1, c2];
  for (let i = 0; i < 4; i++) {
    if (i === droppedIdx) {
      rawQuat[i] = droppedVal;
    } else {
      rawQuat[i] = keptVals[keptCursor++];
    }
  }
  const totalLen = Math.hypot(rawQuat[0], rawQuat[1], rawQuat[2], rawQuat[3]);
  const quat: [number, number, number, number] =
    totalLen > 1e-8
      ? [
          rawQuat[0] / totalLen,
          rawQuat[1] / totalLen,
          rawQuat[2] / totalLen,
          rawQuat[3] / totalLen,
        ]
      : [0, 0, 0, 1];

  const speedMetersPerSec = view.getUint16(24, true) / 100;
  const steer = Math.max(-1, Math.min(1, view.getInt8(26) / 127));
  const progressByte = view.getUint8(27);
  const lap = Math.max(1, (progressByte >> 5) & 0x07);
  const checkpoint = progressByte & 0x1f;
  const braking = (flagsByte & (1 << 2)) !== 0;
  const boosting = (flagsByte & (1 << 3)) !== 0;
  const drifting = (flagsByte & (1 << 4)) !== 0;
  const airborne = (flagsByte & (1 << 5)) !== 0;

  return {
    ok: true,
    frame: {
      playerIdx,
      matchSeq,
      seq,
      timestamp: (seq * 50) & 0xffff,
      position: [px, py, pz],
      quaternion: quat,
      speedMetersPerSec,
      checkpoint,
      lap,
      steer,
      throttle: braking ? 0 : speedMetersPerSec > 0.2 || boosting ? 1 : 0,
      brakeInput: braking ? 1 : 0,
      flags: {
        braking,
        boosting,
        drifting,
        airborne,
      },
    },
  };
}

export function encodeCarTransformFrame(frame: CarTransformFrame): Uint8Array {
  const buffer = new ArrayBuffer(BINARY_CAR_FRAME_BYTES);
  const view = new DataView(buffer);

  let [qx, qy, qz, qw] = frame.quaternion;
  const norm = Math.hypot(qx, qy, qz, qw);
  if (norm > 1e-8) {
    qx /= norm;
    qy /= norm;
    qz /= norm;
    qw /= norm;
  } else {
    qx = 0;
    qy = 0;
    qz = 0;
    qw = 1;
  }

  const comps = [qx, qy, qz, qw];
  let largestIdx = 0;
  let largestAbs = Math.abs(comps[0]);
  for (let i = 1; i < 4; i++) {
    const a = Math.abs(comps[i]);
    if (a > largestAbs) {
      largestAbs = a;
      largestIdx = i;
    }
  }

  const sign = comps[largestIdx] < 0 ? -1 : 1;
  const kept: number[] = [];
  for (let i = 0; i < 4; i++) {
    if (i !== largestIdx) {
      kept.push(comps[i] * sign);
    }
  }

  let flagsByte = largestIdx & 0x03;
  if (frame.flags.braking) flagsByte |= 1 << 2;
  if (frame.flags.boosting) flagsByte |= 1 << 3;
  if (frame.flags.drifting) flagsByte |= 1 << 4;
  if (frame.flags.airborne) flagsByte |= 1 << 5;

  view.setUint8(0, BINARY_OPCODE_CAR_TRANSFORM);
  view.setUint8(1, frame.playerIdx & 0xff);
  view.setUint8(2, flagsByte);
  view.setUint8(3, 0);
  view.setUint16(4, frame.seq & 0xffff, true);
  view.setUint16(6, frame.timestamp & 0xffff, true);

  view.setFloat32(8, frame.position[0], true);
  view.setFloat32(12, frame.position[1], true);
  view.setFloat32(16, frame.position[2], true);

  for (let i = 0; i < 3; i++) {
    const quantized = Math.max(
      -32767,
      Math.min(32767, Math.round(kept[i] * QUAT_SMALLEST_THREE_SCALE))
    );
    view.setInt16(20 + i * 2, quantized, true);
  }

  const speedCentimetersPerSec = Math.max(
    0,
    Math.min(65535, Math.round(frame.speedMetersPerSec * 100))
  );
  view.setUint16(26, speedCentimetersPerSec, true);
  view.setUint8(28, frame.checkpoint & 0xff);
  view.setUint8(29, frame.lap & 0xff);

  const steerClamped = Math.max(-1, Math.min(1, frame.steer));
  view.setInt8(30, Math.round(steerClamped * 127));

  const throttleNibble = Math.max(0, Math.min(15, Math.round(frame.throttle * 15)));
  const brakeNibble = Math.max(0, Math.min(15, Math.round(frame.brakeInput * 15)));
  view.setUint8(31, ((throttleNibble & 0x0f) << 4) | (brakeNibble & 0x0f));

  return new Uint8Array(buffer);
}

export function decodeCarTransformFrame(bytes: Uint8Array | ArrayBuffer): BinaryDecodeOutcome {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.byteLength < 1) {
    return { ok: false, code: 'bad_frame', reason: 'Empty binary frame.' };
  }

  const opcode = u8[0];
  if (opcode !== BINARY_OPCODE_CAR_TRANSFORM) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: `Unknown binary opcode 0x${opcode.toString(16).padStart(2, '0')}.`,
    };
  }

  if (u8.byteLength === BINARY_COMPACT_CAR_FRAME_BYTES) {
    return decodeCompactCarTransformFrame(u8);
  }

  if (u8.byteLength !== BINARY_CAR_FRAME_BYTES) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: `Binary car frame must be ${BINARY_COMPACT_CAR_FRAME_BYTES} or ${BINARY_CAR_FRAME_BYTES} bytes (got ${u8.byteLength}).`,
    };
  }

  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const playerIdx = view.getUint8(1);
  const flagsByte = view.getUint8(2);
  const reserved = view.getUint8(3);

  if ((flagsByte & 0xc0) !== 0 || reserved !== 0) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Non-zero reserved bits in binary car frame header.',
    };
  }

  const seq = view.getUint16(4, true);
  const timestamp = view.getUint16(6, true);

  const px = view.getFloat32(8, true);
  const py = view.getFloat32(12, true);
  const pz = view.getFloat32(16, true);

  if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Non-finite position coordinates in binary car frame.',
    };
  }

  if (
    px < CAR_WORLD_BOUNDS.minX ||
    px > CAR_WORLD_BOUNDS.maxX ||
    py < CAR_WORLD_BOUNDS.minY ||
    py > CAR_WORLD_BOUNDS.maxY ||
    pz < CAR_WORLD_BOUNDS.minZ ||
    pz > CAR_WORLD_BOUNDS.maxZ
  ) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: 'Position coordinates out of world bounds.',
    };
  }

  const c0 = view.getInt16(20, true) / QUAT_SMALLEST_THREE_SCALE;
  const c1 = view.getInt16(22, true) / QUAT_SMALLEST_THREE_SCALE;
  const c2 = view.getInt16(24, true) / QUAT_SMALLEST_THREE_SCALE;

  const sumSq = c0 * c0 + c1 * c1 + c2 * c2;
  if (!Number.isFinite(sumSq) || sumSq > QUAT_MAX_SQUARED_NORM) {
    return {
      ok: false,
      code: 'bad_frame',
      reason: `Quaternion kept components squared norm ${sumSq.toFixed(5)} exceeds ceiling ${QUAT_MAX_SQUARED_NORM}.`,
    };
  }

  const droppedIdx = flagsByte & 0x03;
  const droppedVal = Math.sqrt(Math.max(0, 1 - sumSq));
  const rawQuat: [number, number, number, number] = [0, 0, 0, 0];
  let keptCursor = 0;
  const keptVals = [c0, c1, c2];
  for (let i = 0; i < 4; i++) {
    if (i === droppedIdx) {
      rawQuat[i] = droppedVal;
    } else {
      rawQuat[i] = keptVals[keptCursor++];
    }
  }

  const totalLen = Math.hypot(rawQuat[0], rawQuat[1], rawQuat[2], rawQuat[3]);
  const quat: [number, number, number, number] =
    totalLen > 1e-8
      ? [
          rawQuat[0] / totalLen,
          rawQuat[1] / totalLen,
          rawQuat[2] / totalLen,
          rawQuat[3] / totalLen,
        ]
      : [0, 0, 0, 1];

  const speedMetersPerSec = view.getUint16(26, true) / 100;
  const checkpoint = view.getUint8(28);
  const lap = view.getUint8(29);
  const steerRaw = view.getInt8(30);
  const steer = Math.max(-1, Math.min(1, steerRaw / 127));
  const tb = view.getUint8(31);
  const throttle = ((tb >> 4) & 0x0f) / 15;
  const brakeInput = (tb & 0x0f) / 15;

  return {
    ok: true,
    frame: {
      playerIdx,
      seq,
      timestamp,
      position: [px, py, pz],
      quaternion: quat,
      speedMetersPerSec,
      checkpoint,
      lap,
      steer,
      throttle,
      brakeInput,
      flags: {
        braking: (flagsByte & (1 << 2)) !== 0,
        boosting: (flagsByte & (1 << 3)) !== 0,
        drifting: (flagsByte & (1 << 4)) !== 0,
        airborne: (flagsByte & (1 << 5)) !== 0,
      },
    },
  };
}

export function rewriteCarFramePlayerIdx(
  rawFrame: Uint8Array,
  authoritativePlayerIdx: number
): Uint8Array {
  const copy = new Uint8Array(rawFrame.byteLength);
  copy.set(rawFrame);
  copy[1] = authoritativePlayerIdx & 0xff;
  return copy;
}
