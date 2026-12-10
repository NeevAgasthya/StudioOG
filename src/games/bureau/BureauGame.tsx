import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AudioWaveform,
  Camera,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Eye,
  Flashlight,
  FlaskConical,
  Hand,
  Layers,
  Phone,
  Pin,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import { triggerHaptic } from '../../services/haptics.ts';
import { soundFx } from '../../services/soundFx.ts';
import type { StudioVoiceEngine } from '../../services/voiceEngine.ts';
import type { StudioWsClient } from '../../services/wsClient.ts';
import {
  DEFAULT_DETECTIVE_WARDROBE_CONFIG,
  type BureauAccusationPins,
  type BureauEndingVerdict,
  type BureauPhase,
  type BureauRole,
  type BureauStateServerMessage,
  type BureauVoiceMode,
  type DetectiveHeldTool,
  type DetectiveWardrobeConfig,
} from '../../shared/protocol.ts';
import { BureauAudioEngine } from './audio/BureauAudioEngine.ts';
import { BureauNetClient } from './net/BureauNetClient.ts';
import {
  BureauEngine,
  type BureauQualityTier,
  countActiveMeshDrawCalls,
  countActiveShadowCastingLights,
} from './engine/BureauEngine.ts';
import { BureauFlashlightRig } from './engine/FlashlightRig.ts';
import { BureauInteractionSystem } from './engine/InteractionSystem.ts';
import {
  BUREAU_FIXED_DT,
  BureauLoopController,
} from './engine/LoopController.ts';
import { BureauParticleSystem } from './fx/ParticleSystem.ts';
import {
  type ArchiveRecordCategory,
  type ArchiveRegistryRecord,
  BureauArchiveTerminal,
} from './instruments/ArchiveTerminal.ts';
import {
  type AudioDeckSnapshot,
  type AudioFilterMode,
  BureauAudioDeckInstrument,
} from './instruments/AudioDeckInstrument.ts';
import {
  BureauCameraInstrument,
  type CameraViewfinderState,
  type CapturedCameraPhoto,
} from './instruments/CameraInstrument.ts';
import {
  BureauCorkboardSystem,
  type CorkboardPin,
  type CorkboardPinFlag,
  type CorkboardSnapshot,
  type FinalReconstructionSlotId,
} from './instruments/CorkboardSystem.ts';
import {
  BureauDarkroomInstrument,
  type DarkroomNegativeId,
  type DarkroomStateSnapshot,
} from './instruments/DarkroomInstrument.ts';
import { EvidenceCardMedia } from './instruments/EvidenceCardMedia.tsx';
import {
  BureauEvidenceInspector,
  type EvidenceInspectorSnapshot,
  type InspectableEvidenceItem,
} from './instruments/EvidenceInspector.ts';
import {
  type ActiveForensicInstrument,
  InstrumentWorkbench,
} from './instruments/InstrumentWorkbench.tsx';
import {
  BureauPhoneInstrument,
  type PhoneInstrumentSnapshot,
} from './instruments/PhoneInstrument.ts';
import { BureauPhysicsWorld } from './physics/PhysicsWorld.ts';
import {
  type BureauCameraViewMode,
  BureauPlayerController,
  type PlayerInputState,
} from './physics/PlayerController.ts';
import { BUREAU_HQ_SPAWN_POINT } from './world/BureauOfficeScene.ts';
import {
  BureauSiteManager,
  type BureauSiteManagerCallbacks,
} from './world/sites/BureauSiteManager.ts';
import { DispatchMapOverlay } from './world/sites/DispatchMapOverlay.tsx';
import {
  type BureauFieldSiteUpdateContext,
  type BureauLocationId,
  formatBureauNightClock,
  getDispatchSiteInfo,
} from './world/sites/SiteCommon.ts';

import {
  buildSquadForensicSummary,
  Case01Director,
  type Case01DirectorSnapshot,
  type SquadDetectiveSummaryEntry,
} from './story/Case01Director.ts';
import { EndingSequence } from './story/EndingSequence.tsx';

export interface BureauGameProps {
  readonly isMultiplayer?: boolean;
  readonly isHost?: boolean;
  readonly selfPlayerId?: string;
  readonly wardrobeConfig?: DetectiveWardrobeConfig;
  readonly bureauVoiceMode?: BureauVoiceMode;
  readonly lobbyPlayerCount?: number;
  readonly wsClient?: StudioWsClient | null;
  readonly voiceEngine?: StudioVoiceEngine | null;
  readonly bureauState?: BureauStateServerMessage | null;
  readonly onOpenWardrobe?: () => void;
  readonly onExitBureau?: () => void;
}

function mapSlotAnswersToServerPins(
  answers: Partial<Record<FinalReconstructionSlotId, string>>
): BureauAccusationPins {
  const killerMap: Record<string, string> = {
    inspector_pratap: 'KESHAV',
    tea_stall_owner: 'TEA_STALL_OWNER',
    mortuary_clerk: 'MORTUARY_CLERK',
  };
  const lockerMap: Record<string, string> = {
    keshav_rao: 'SUBBA_RAO',
    unknown_vagrant: 'UNKNOWN_VAGRANT',
    subba_rao: 'KESHAV_RAO',
  };
  const crashMap: Record<string, string> = {
    '11_42_am': '11:42_AM',
    '11_42_pm': '11:42_PM',
    '03_15_am': '03:15_AM',
  };
  const fifthMap: Record<string, string> = {
    subba_rao: 'SUBBA_RAO',
    yard_signalman: 'YARD_SIGNALMAN',
    bank_manager: 'BANK_MANAGER',
  };
  const locMap: Record<string, string> = {
    inside_building: 'GROUND_FLOOR_INTERCOM',
    secunderabad_station: 'SECUNDERABAD_STATION',
    deccan_tea_stall: 'DECCAN_TEA_STALL',
  };
  return {
    KILLER: killerMap[answers.the_killer ?? ''] ?? 'UNKNOWN',
    LOCKER_7: lockerMap[answers.body_in_locker_7 ?? ''] ?? 'UNKNOWN',
    CRASH_TIME: crashMap[answers.real_crash_hour ?? ''] ?? 'UNKNOWN',
    FIFTH_CONSPIRATOR: fifthMap[answers.hidden_5th_conspirator ?? ''] ?? 'UNKNOWN',
    KILLER_LOCATION: locMap[answers.killers_location ?? ''] ?? 'UNKNOWN',
  };
}

function formatRoleLabel(role: BureauRole): string {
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

interface InspectionModalNote {
  readonly title: string;
  readonly detail: string;
  readonly isScareAlert?: boolean;
}

function prefersReducedMotion(): boolean {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

function formatPostActionClueToast(clueId: string, title: string): string {
  if (clueId === 'site2_locker07_size7_chappal') {
    return "Clue unlocked: Size 7 chappal contradicts Keshav's ID";
  }
  if (clueId === 'site1_signal_logbook_1142am') {
    return 'Clue unlocked: 1997 Signal Logbook proves 11:42 AM daylight freight';
  }
  if (clueId === 'site1_police_polaroid_shadow') {
    return 'Clue unlocked: Polaroid #14 west shadow confirms 11:42 AM sun';
  }
  if (clueId === 'site2_mortuary_register_3deaths') {
    return 'Clue unlocked: Mortuary Register links 3 Yard 4 witness deaths';
  }
  if (clueId === 'site3_five_portraits_bleached') {
    return 'Clue unlocked: 5th conspirator portrait chemically bleached';
  }
  if (clueId === 'site3_wet_negative_corkboard_vent') {
    return 'Clue unlocked: Wet negative shot through Room 13 ceiling vent';
  }
  if (clueId === 'site4_pratap_confession_roll09') {
    return "Clue unlocked: Pratap confessed Roll #09 is taped under Room 13's dusty box";
  }
  if (clueId === 'pin_darkroom_roll09_bribe') {
    return 'Clue unlocked: Roll #09 inverted — Pratap bribed Subba Rao at 11:42 AM';
  }
  if (clueId === 'pin_audio_018s_delay') {
    return 'Clue unlocked: 0.18s crossing-bell echo proves caller is inside building';
  }
  return `Clue unlocked: ${title}`;
}

const INSTRUMENT_CAMERA_FOCUS_TARGETS: Partial<
  Record<
    ActiveForensicInstrument,
    {
      readonly position: readonly [number, number, number];
      readonly lookAt: readonly [number, number, number];
    }
  >
> = {
  darkroom: {
    position: [-6.8, 1.56, -1.05],
    lookAt: [-7.5, 1.12, -2.05],
  },
  audio_deck: {
    position: [-2.6, 1.48, 1.35],
    lookAt: [-2.6, 1.02, 2.2],
  },
  rotary_phone: {
    position: [0.85, 1.46, -0.72],
    lookAt: [1.05, 0.92, -1.55],
  },
  archive_crt: {
    position: [3.2, 1.48, 1.95],
    lookAt: [3.2, 1.06, 2.8],
  },
};

function buildInspectableEvidenceForProp(
  propId: string,
  title: string,
  detail: string
): InspectableEvidenceItem {
  if (propId === 'prev_tenant_box') {
    return {
      id: 'evidence_prev_tenant_box',
      kind: 'dusty_cardboard_box',
      title: 'Dusty Cardboard Box ("Prev. Tenant — Room 13")',
      subtitle: 'Leftover Storage Carton · Drag Upside Down',
      frontCaption:
        'Brittle parcel tape covers the top flaps. Rotate the carton upside down to examine the underside.',
      backNote:
        'ROLL #09 (11:42 — DO NOT DEVELOP) is taped flat underneath the cardboard bottom!',
    };
  }
  if (propId === 'railway_wall_clock') {
    return {
      id: 'evidence_railway_clock',
      kind: 'railway_clock',
      title: 'Stopped Brass Railway Wall Clock',
      subtitle: 'Frozen at 11:42',
      frontCaption: detail,
      backNote:
        'Rear brass plate engraved: "SECUNDERABAD DIVISION — YARD 4". Pendulum jammed deliberately at 11:42.',
    };
  }
  if (propId === 'darkroom_motto') {
    return {
      id: 'evidence_darkroom_motto',
      kind: 'darkroom_motto_plaque',
      title,
      subtitle: 'Bureau 13 Darkroom Threshold',
      frontCaption: detail,
      backNote:
        'Penciled on the back of the walnut frame: "When a print looks blank white, invert it under the enlarger."',
    };
  }
  if (propId === 'desk_dossiers') {
    return {
      id: 'evidence_desk_dossiers',
      kind: 'manila_dossier',
      title: 'Case 01 — Yard 4 Manila Dossiers',
      subtitle: 'Secunderabad Railway Police Extract',
      frontCaption: detail,
      backNote:
        'Stamped "CLOSED — 11:42 PM DERAILMENT" by Inspector Pratap. Margin note: "Check Keshav Rao ID in CRT Archive."',
    };
  }
  return {
    id: `evidence_${propId}`,
    kind: 'manila_dossier',
    title,
    subtitle: 'Bureau 13 Field Exhibit',
    frontCaption: detail,
    backNote: 'Catalogued inside Room 13 Headquarters.',
  };
}

export const BureauGame: React.FC<BureauGameProps> = ({
  isMultiplayer = false,
  selfPlayerId = 'solo-detective',
  wardrobeConfig,
  bureauVoiceMode = 'spatial_radio',
  lobbyPlayerCount = 1,
  wsClient = null,
  voiceEngine = null,
  bureauState = null,
  onOpenWardrobe,
  onExitBureau,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Zero-re-render HUD DOM refs updated directly from the imperative rAF loop
  const reticleRingRef = useRef<HTMLDivElement | null>(null);
  const reticleDotRef = useRef<HTMLDivElement | null>(null);
  const promptPillRef = useRef<HTMLDivElement | null>(null);
  const promptTitleRef = useRef<HTMLSpanElement | null>(null);
  const promptSubtitleRef = useRef<HTMLSpanElement | null>(null);
  const devTelemetryTextRef = useRef<HTMLSpanElement | null>(null);
  const thumbstickWrapRef = useRef<HTMLDivElement | null>(null);
  const thumbstickKnobRef = useRef<HTMLDivElement | null>(null);

  // Imperative engine, site manager, Phase 4 instruments, Phase 6 net/audio & Phase 7 director refs
  const engineRef = useRef<BureauEngine | null>(null);
  const playerRef = useRef<BureauPlayerController | null>(null);
  const flashlightRef = useRef<BureauFlashlightRig | null>(null);
  const interactionRef = useRef<BureauInteractionSystem | null>(null);
  const particlesRef = useRef<BureauParticleSystem | null>(null);
  const siteManagerRef = useRef<BureauSiteManager | null>(null);
  const siteCallbacksRef = useRef<BureauSiteManagerCallbacks | null>(null);
  const netClientRef = useRef<BureauNetClient | null>(null);
  const audioEngineRef = useRef<BureauAudioEngine | null>(null);
  const directorRef = useRef<Case01Director | null>(null);

  const evidenceInspectorRef = useRef<BureauEvidenceInspector | null>(null);
  const cameraInstrumentRef = useRef<BureauCameraInstrument | null>(null);
  const corkboardRef = useRef<BureauCorkboardSystem | null>(null);
  const darkroomRef = useRef<BureauDarkroomInstrument | null>(null);
  const audioDeckRef = useRef<BureauAudioDeckInstrument | null>(null);
  const phoneRef = useRef<BureauPhoneInstrument | null>(null);
  const archiveRef = useRef<BureauArchiveTerminal>(new BureauArchiveTerminal());

  const activeInstrumentRef = useRef<ActiveForensicInstrument>('none');
  const dispatchOpenRef = useRef(false);
  const showDevTelemetryRef = useRef(false);
  const bureauVoiceModeRef = useRef<BureauVoiceMode>(bureauVoiceMode);
  const rupeesBalanceRef = useRef(500); // Starts with ₹500 opening case ledger; grows with Red Line 2 advances
  const boardSolvedRef = useRef(false);
  const drawCallStatsRef = useRef<{ draws: number; shadows: number }>({
    draws: 0,
    shadows: 1,
  });

  // Discrete user-action UI states
  const [pointerLocked, setPointerLocked] = useState(false);
  const [qualityTier, setQualityTier] = useState<BureauQualityTier>('high');
  const [flashlightOn, setFlashlightOn] = useState(true);
  const [crouched, setCrouched] = useState(false);
  const [viewMode, setViewMode] =
    useState<BureauCameraViewMode>('first_person');
  const [inspectionNote, setInspectionNote] =
    useState<InspectionModalNote | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [activeInstrument, setActiveInstrument] =
    useState<ActiveForensicInstrument>('none');
  const [dispatchMapOpen, setDispatchMapOpen] = useState(false);
  const [currentLocationId, setCurrentLocationId] =
    useState<BureauLocationId>('bureau_hq');
  const [visitedLocations, setVisitedLocations] = useState<
    ReadonlySet<BureauLocationId>
  >(() => new Set<BureauLocationId>(['bureau_hq']));
  const [minutesElapsed, setMinutesElapsed] = useState(0);
  const [returnVisitCount, setReturnVisitCount] = useState(0);
  const [travelFadeActive, setTravelFadeActive] = useState(false);
  const [squadToast, setSquadToast] = useState<string | null>(null);
  const [lastCapturedPhoto, setLastCapturedPhoto] =
    useState<CapturedCameraPhoto | null>(null);
  const captureToastTimerRef = useRef<number | null>(null);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [assignedRole, setAssignedRole] = useState<BureauRole | null>(null);
  const [serverPhase, setServerPhase] = useState<BureauPhase>('MINUTE_ZERO');
  const [endingVerdict, setEndingVerdict] =
    useState<BureauEndingVerdict | null>(null);
  const [darkroomGroupPolaroid, setDarkroomGroupPolaroid] = useState<
    string | null
  >(null);
  const [showDevTelemetry, setShowDevTelemetry] = useState(false);
  const [objectiveCollapsed, setObjectiveCollapsed] = useState(false);
  const [directorSnapshot, setDirectorSnapshot] =
    useState<Case01DirectorSnapshot>(() => {
      const tmp = new Case01Director();
      const snap = tmp.getSnapshot();
      tmp.dispose();
      return snap;
    });

  // Instrument state snapshots
  const [inspectorSnapshot, setInspectorSnapshot] =
    useState<EvidenceInspectorSnapshot>({
      active: false,
      item: null,
      zoomFactor: 1,
      rotXRad: 0,
      rotYRad: 0,
      viewingUndersideOrBack: false,
      undersideRevealed: false,
    });
  const [cameraState, setCameraState] = useState<CameraViewfinderState>({
    equipped: false,
    zoomLevel: 1.0,
    shutterSpeedLabel: '1/60s',
    apertureLabel: 'f/2.8',
    isoLabel: 'ISO 400',
    frameNumber: 1,
    focusAlignment01: 0.3,
    aimedAtTeaStall: false,
    activeSubjectTag: 'bureau_scene',
    activeSubjectLabel: 'FREE FRAME · 4:3 ARCHIVAL',
  });
  const [corkboardSnapshot, setCorkboardSnapshot] = useState<CorkboardSnapshot>(
    () => {
      const tmp = new BureauCorkboardSystem();
      const snap = tmp.getSnapshot();
      tmp.dispose();
      return snap;
    }
  );
  const [darkroomSnapshot, setDarkroomSnapshot] =
    useState<DarkroomStateSnapshot>(() => {
      const tmp = new BureauDarkroomInstrument();
      const snap = tmp.getSnapshot();
      tmp.dispose();
      return snap;
    });
  const [audioSnapshot, setAudioSnapshot] = useState<AudioDeckSnapshot>(() => {
    const tmp = new BureauAudioDeckInstrument();
    const snap = tmp.getSnapshot();
    tmp.dispose();
    return snap;
  });
  const [phoneSnapshot, setPhoneSnapshot] = useState<PhoneInstrumentSnapshot>(
    () => new BureauPhoneInstrument().getSnapshot()
  );
  const [archiveRevision, setArchiveRevision] = useState(0);

  // Dual-zone touch state refs (zero React re-renders during drag)
  const touchMoveVectorRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const touchLookDeltaRef = useRef<{ yaw: number; pitch: number }>({
    yaw: 0,
    pitch: 0,
  });
  const leftTouchIdRef = useRef<number | null>(null);
  const leftTouchOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const rightTouchIdRef = useRef<number | null>(null);
  const rightTouchPrevRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const showToast = useCallback((message: string) => {
    setSquadToast(message);
    window.setTimeout(() => {
      setSquadToast((curr) => (curr === message ? null : curr));
    }, 3800);
  }, []);

  const switchInstrument = useCallback(
    (next: ActiveForensicInstrument) => {
      const prev = activeInstrumentRef.current;
      const engine = engineRef.current;

      if (prev === 'evidence_inspector') {
        evidenceInspectorRef.current?.close();
      } else if (prev === 'slr_camera' && next !== 'slr_camera') {
        cameraInstrumentRef.current?.setEquipped(false, engine?.camera);
      } else if (prev === 'corkboard' && next !== 'corkboard') {
        corkboardRef.current?.exitBoardView();
      } else if (prev === 'audio_deck' && next !== 'audio_deck') {
        audioDeckRef.current?.stopPlayback();
      }

      if (
        next !== 'none' &&
        next !== 'slr_camera' &&
        document.pointerLockElement
      ) {
        document.exitPointerLock?.();
      }

      if (next === 'slr_camera' && engine) {
        cameraInstrumentRef.current?.setEquipped(true, engine.camera);
        if (cameraInstrumentRef.current) {
          setCameraState(cameraInstrumentRef.current.getState());
        }
      } else if (next === 'corkboard' && engine) {
        corkboardRef.current?.enterBoardView(engine.camera);
        if (corkboardRef.current) {
          setCorkboardSnapshot(corkboardRef.current.getSnapshot());
        }
      } else if (next === 'darkroom' && darkroomRef.current) {
        setDarkroomSnapshot(darkroomRef.current.getSnapshot());
      } else if (next === 'audio_deck' && audioDeckRef.current) {
        setAudioSnapshot(audioDeckRef.current.getSnapshot());
      } else if (next === 'rotary_phone' && phoneRef.current) {
        setPhoneSnapshot(phoneRef.current.getSnapshot());
      }

      const activeLoc =
        siteManagerRef.current?.getCurrentLocationId() ?? 'bureau_hq';
      const focusTarget =
        activeLoc === 'bureau_hq'
          ? INSTRUMENT_CAMERA_FOCUS_TARGETS[next] ?? null
          : null;
      playerRef.current?.setInstrumentFocusTarget(focusTarget);

      activeInstrumentRef.current = next;
      setActiveInstrument(next);
      if (next !== 'none') {
        setInspectionNote(null);
        dispatchOpenRef.current = false;
        setDispatchMapOpen(false);
      }
      triggerHaptic('select');
      soundFx.playUiClick();
    },
    []
  );

  const openDispatchMap = useCallback(
    (open: boolean) => {
      if (open) {
        switchInstrument('none');
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
      }
      dispatchOpenRef.current = open;
      setDispatchMapOpen(open);
    },
    [switchInstrument]
  );

  const handleTravelToLocation = useCallback(
    (targetId: BureauLocationId) => {
      const mgr = siteManagerRef.current;
      const cbs = siteCallbacksRef.current;
      const engine = engineRef.current;
      if (!mgr || !cbs || !engine) return;
      if (targetId === mgr.getCurrentLocationId()) {
        openDispatchMap(false);
        return;
      }

      openDispatchMap(false);
      switchInstrument('none');
      setTravelFadeActive(true);
      audioEngineRef.current?.playRoomTransitionSwell();
      triggerHaptic('select');
      soundFx.playUiClick();

      window.setTimeout(() => {
        const adapter = mgr.loadLocation(targetId, cbs);
        playerRef.current?.resetAt(adapter.spawnPoint, 0, 0);
        if (corkboardRef.current) {
          corkboardRef.current.root.visible = targetId === 'bureau_hq';
        }
        if (adapter.officeHandles && phoneRef.current) {
          adapter.officeHandles.setLine2Ringing(
            phoneRef.current.getSnapshot().line2Illuminated
          );
          if (directorRef.current?.getSnapshot().breakerTripped) {
            adapter.officeHandles.setBreakerTripped(true);
          }
        }
        drawCallStatsRef.current = {
          draws: countActiveMeshDrawCalls(engine.scene),
          shadows: countActiveShadowCastingLights(engine.scene),
        };

        setCurrentLocationId(mgr.getCurrentLocationId());
        setVisitedLocations(new Set(mgr.getVisitedLocations()));
        cameraInstrumentRef.current?.setLocation(targetId);
        if (!isMultiplayer) {
          const elapsed = mgr.getMinutesElapsed();
          setMinutesElapsed(elapsed);
          directorRef.current?.syncNightClock(elapsed);
        }
        setReturnVisitCount(mgr.getReturnVisitCount());

        audioEngineRef.current?.setLocation(targetId);
        if (isMultiplayer) {
          netClientRef.current?.sendTravel(targetId);
        }

        const info = getDispatchSiteInfo(targetId);
        showToast(
          targetId === 'bureau_hq'
            ? `Returned to Bureau 13 HQ (-${info.travelMinutes}m) — Something feels subtly different inside Room 13...`
            : `Arrived at ${info.name} (-${info.travelMinutes}m)`
        );

        window.setTimeout(() => setTravelFadeActive(false), 180);
      }, 160);
    },
    [isMultiplayer, openDispatchMap, showToast, switchInstrument]
  );

  const handleCaptureCameraPhoto = useCallback(() => {
    const camInst = cameraInstrumentRef.current;
    const engine = engineRef.current;
    const board = corkboardRef.current;
    if (!camInst || !engine || !board) return;

    const activeLoc = siteManagerRef.current?.getCurrentLocationId() ?? 'bureau_hq';
    const activeScene = siteManagerRef.current?.getActiveScene();
    const siteMeta = getDispatchSiteInfo(activeLoc);
    const clockInfo = formatBureauNightClock(
      siteManagerRef.current?.getMinutesElapsed() ?? 0
    );

    const selfMember = bureauState?.players.find(
      (p) => p.playerId === selfPlayerId
    );
    const capturedBy = selfMember?.displayName || 'Lead Detective';

    // Hide the local player avatar mesh & snap lens to eye position when in 3P mode
    // so photographs always capture what the detective sees through the 35mm SLR lens.
    const telemetry = playerRef.current?.getTelemetry();
    const isThirdPerson = playerRef.current?.getViewMode() === 'third_person';
    const eyePositionOverride: readonly [number, number, number] | undefined =
      isThirdPerson && telemetry
        ? [
            telemetry.position[0],
            telemetry.position[1] + (telemetry.crouching ? 0.34 : 0.72),
            telemetry.position[2],
          ]
        : undefined;

    const shot = camInst.captureSnapshot(
      engine.getRenderer(),
      engine.scene,
      engine.camera,
      {
        locationId: activeLoc,
        locationLabel: siteMeta.shortLabel,
        clockLabel: clockInfo.clockLabel,
        capturedBy,
        hiddenObjects: activeScene?.playerAvatarMesh
          ? [activeScene.playerAvatarMesh]
          : undefined,
        eyePositionOverride,
      }
    );
    if (!prefersReducedMotion()) {
      setShutterFlash(true);
      window.setTimeout(() => setShutterFlash(false), 140);
    }
    audioEngineRef.current?.playCameraShutterClick();
    triggerHaptic('success');
    soundFx.playUiClick();

    // Register captured 35mm frame into the Darkroom film strip tray for developing/inversion
    if (darkroomRef.current) {
      darkroomRef.current.registerCapturedPhoto(shot);
      setDarkroomSnapshot(darkroomRef.current.getSnapshot());
    }

    const pinned = board.pinEvidence({
      id: shot.id,
      title: shot.title,
      subtitle: shot.subtitle,
      description: shot.description,
      category: 'photo',
      dataUrl: shot.dataUrl,
      syncDataUrl: shot.syncDataUrl,
      backNote: shot.backNote,
      capturedAtLabel: shot.capturedAtLabel,
      locationId: shot.locationId,
      subjectTag: shot.subjectTag,
      capturedBy: shot.capturedBy,
      zoomLabel: `${shot.zoomLevel.toFixed(1)}x`,
    });
    if (!isMultiplayer) {
      board.saveToStorage();
    }
    setCorkboardSnapshot(board.getSnapshot());
    setCameraState(camInst.getState());
    if (isMultiplayer) {
      netClientRef.current?.sendCorkboardPin({
        pinId: pinned.id,
        title: pinned.title,
        subtitle: pinned.subtitle,
        description: pinned.description,
        category: pinned.category,
        backNote: pinned.backNote,
        dataUrl: shot.syncDataUrl,
        locationId: shot.locationId,
        subjectTag: pinned.subjectTag,
        capturedBy: pinned.capturedBy,
        capturedAtLabel: pinned.capturedAtLabel,
        zoomLabel: pinned.zoomLabel,
        flag: pinned.flag,
        u: pinned.u,
        vCoord: pinned.v,
      });
    }

    // Show quiet corner 4:3 capture preview toast with the actual photograph just snapped
    setLastCapturedPhoto(shot);
    if (captureToastTimerRef.current !== null) {
      window.clearTimeout(captureToastTimerRef.current);
    }
    captureToastTimerRef.current = window.setTimeout(() => {
      setLastCapturedPhoto((curr) => (curr?.id === shot.id ? null : curr));
    }, 5500);

    if (shot.isMinute0TeaStallShot) {
      directorRef.current?.recordMinute0PhotoPinned(shot.dataUrl);
      directorRef.current?.recordFieldClueDiscovered('minute0_tea_stall');
      showToast(
        'Photograph saved to Evidence & pinned to Corkboard — Red Line 2 is ringing.'
      );
    } else {
      showToast('Photograph saved to Evidence & pinned to Corkboard');
    }
  }, [bureauState?.players, isMultiplayer, selfPlayerId, showToast]);

  // Live-update 3D detective avatar appearance when wardrobe changes without recreating WebGL context
  useEffect(() => {
    if (wardrobeConfig && siteManagerRef.current) {
      siteManagerRef.current.applyWardrobeToActiveAvatar(wardrobeConfig);
    }
    if (wardrobeConfig && isMultiplayer) {
      netClientRef.current?.sendAvatarUpdate(wardrobeConfig);
    }
  }, [isMultiplayer, wardrobeConfig]);

  // Live-sync host Voice Mode toggle ('spatial_radio' vs 'always_room') into BureauAudioEngine
  useEffect(() => {
    bureauVoiceModeRef.current = bureauVoiceMode;
    audioEngineRef.current?.setAlwaysRoomVoice(
      bureauVoiceMode === 'always_room'
    );
  }, [bureauVoiceMode]);

  // Apply authoritative multiplayer state updates (Corkboard pins/links, clock, role, ending verdict)
  const applyMultiplayerState = useCallback(
    (state: BureauStateServerMessage) => {
      setServerPhase(state.phase);
      setMinutesElapsed(state.inGameMinutesElapsed);
      rupeesBalanceRef.current = state.evidenceState.rupeesBalance;
      boardSolvedRef.current = state.evidenceState.boardSolved;

      const me = state.players.find((p) => p.playerId === selfPlayerId);
      if (me) {
        setAssignedRole(me.role);
      }

      if (state.evidenceState.roll09Unlocked) {
        darkroomRef.current?.unlockRoll09();
        if (darkroomRef.current) {
          setDarkroomSnapshot(darkroomRef.current.getSnapshot());
        }
      }

      if (corkboardRef.current) {
        corkboardRef.current.applyServerEvidenceSync(
          state.evidenceState.pins,
          state.evidenceState.links,
          state.evidenceState.boardSolved,
          state.evidenceState.unpinnedPins
        );
        setCorkboardSnapshot(corkboardRef.current.getSnapshot());
      }

      directorRef.current?.syncNightClock(state.inGameMinutesElapsed);

      if (state.endingVerdict) {
        directorRef.current?.syncServerVerdict(
          state.phase,
          state.endingVerdict
        );
        setEndingVerdict(state.endingVerdict);
      }
    },
    [selfPlayerId]
  );

  useEffect(() => {
    if (isMultiplayer && bureauState) {
      applyMultiplayerState(bureauState);
    }
  }, [applyMultiplayerState, bureauState, isMultiplayer]);

  useEffect(() => {
    let disposed = false;
    let rafId = 0;

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const pressedKeys = new Set<string>();
    const mouseLookAccumulator = { yaw: 0, pitch: 0 };

    const engine = new BureauEngine();
    engineRef.current = engine;
    setQualityTier(engine.getQualityProfile().tier);

    const rect = container.getBoundingClientRect();
    engine.mountCanvas(
      canvas,
      Math.max(320, Math.floor(rect.width)),
      Math.max(240, Math.floor(rect.height))
    );

    const flashlight = new BureauFlashlightRig();
    flashlightRef.current = flashlight;
    engine.scene.add(flashlight.root);

    const interaction = new BureauInteractionSystem();
    interactionRef.current = interaction;

    const reduced = prefersReducedMotion();
    const particles = new BureauParticleSystem(
      engine.getQualityProfile().tier,
      reduced
    );
    particlesRef.current = particles;
    engine.scene.add(particles.instancedMesh);

    // Phase 6 Spatial Horror Audio & Multiplayer NetClient
    const audioEngine = new BureauAudioEngine(isMultiplayer ? voiceEngine : null);
    audioEngine.setAlwaysRoomVoice(bureauVoiceModeRef.current === 'always_room');
    audioEngineRef.current = audioEngine;

    // Phase 7 Complete Narrative State Machine (`Case01Director`)
    const director = new Case01Director({
      callbacks: {
        onSnapshotChange: (snap) => {
          setDirectorSnapshot(snap);
          if (!isMultiplayer) {
            setServerPhase(snap.phase);
          }
        },
        onTriggerLine2Ring: (briefing) => {
          phoneRef.current?.triggerIncomingSubbaRaoCall();
          if (phoneRef.current) {
            setPhoneSnapshot(phoneRef.current.getSnapshot());
          }
          audioEngine.playRotaryRingOnce();
          showToast(briefing.headline);
        },
        onRadioBulletin: (bulletin, thunderIntensity01) => {
          phoneRef.current?.setActiveRadioBulletin(bulletin);
          if (phoneRef.current) {
            setPhoneSnapshot(phoneRef.current.getSnapshot());
          }
          audioEngine.setThunderIntensity(thunderIntensity01);
          showToast(`WINDOWSILL RADIO: ${bulletin.headline}`);
        },
        onPratapConfessedUnlockBox: () => {
          showToast(
            'PRATAP CONFESSED: Inspect the underside of the dusty cardboard box beneath Room 13\'s frozen 11:42 clock!'
          );
        },
        onBreakerTripClimax: () => {
          siteManagerRef.current
            ?.getActiveScene()
            ?.officeHandles?.setBreakerTripped(true);
          corkboardRef.current?.unlockAct3ReconstructionPanel();
          if (corkboardRef.current) {
            setCorkboardSnapshot(corkboardRef.current.getSnapshot());
          }
          audioEngine.triggerDreadSilence(4.2);
          audioEngine.playExpressTrainPass();
          triggerHaptic('warning');
          setInspectionNote({
            title: '04:05 AM — Main Power Breaker Tripped!',
            detail:
              'Sparks burst from the wall panel as tungsten lamps die, leaving only crimson darkroom safelight and flashlights. The distant 04:10 AM Express horn rumbles — lock your ONE Final 5-Pin Reconstruction on the Corkboard [3].',
            isScareAlert: true,
          });
        },
        onEndingTriggered: (verdict, phase) => {
          if (phase === 'ENDING_UNSOLVED') {
            try {
              const renderer = engine.getRenderer();
              if (renderer) {
                engine.render();
                const snapUrl = renderer.domElement.toDataURL('image/jpeg', 0.72);
                if (snapUrl.startsWith('data:image/')) {
                  setDarkroomGroupPolaroid(snapUrl);
                }
              }
            } catch {
              // Fall back cleanly to procedural silver-gelatin portrait inside EndingSequence
            }
          }
          switchInstrument('none');
          setServerPhase(phase);
          setEndingVerdict(verdict);
        },
      },
    });
    directorRef.current = director;
    setDirectorSnapshot(director.getSnapshot());

    const netClient = new BureauNetClient(
      isMultiplayer ? wsClient : null,
      selfPlayerId,
      {
        onStateUpdate: (st) => {
          applyMultiplayerState(st);
        },
        onEvent: (ev) => {
          if (ev.kind === 'breaker_trip') {
            siteManagerRef.current
              ?.getActiveScene()
              ?.officeHandles?.setBreakerTripped(true);
            audioEngine.triggerDreadSilence(ev.durationSec ?? 4.2);
            audioEngine.playExpressTrainPass();
            director.triggerPowerBreakerClimax('clock_0405');
            triggerHaptic('warning');
            setInspectionNote({
              title: ev.headline,
              detail: ev.detail,
              isScareAlert: true,
            });
          } else if (ev.kind === 'scare_silence') {
            audioEngine.triggerDreadSilence(ev.durationSec ?? 4.2);
            triggerHaptic('warning');
            setInspectionNote({
              title: ev.headline,
              detail: ev.detail,
              isScareAlert: true,
            });
          } else if (ev.kind === 'phone_bulletin') {
            audioEngine.setThunderIntensity(0.75);
            phoneRef.current?.setActiveRadioBulletin({
              id: `srv_bulletin_${Date.now()}`,
              frequencyLabel: 'ALL INDIA RADIO · SECUNDERABAD MW 738 kHz',
              headline: ev.headline,
              body: ev.detail,
            });
            if (phoneRef.current) {
              setPhoneSnapshot(phoneRef.current.getSnapshot());
            }
            showToast(`${ev.headline}: ${ev.detail}`);
          } else {
            showToast(`${ev.headline}: ${ev.detail}`);
          }
        },
      }
    );
    netClientRef.current = netClient;
    engine.scene.add(netClient.getRemoteAvatarsGroup());

    // Phase 4 Forensic Instruments initialization
    const corkboard = new BureauCorkboardSystem();
    if (!isMultiplayer) {
      corkboard.loadFromStorage();
    }
    corkboardRef.current = corkboard;
    engine.scene.add(corkboard.root);
    setCorkboardSnapshot(corkboard.getSnapshot());

    const darkroom = new BureauDarkroomInstrument({
      onTrayRipple: (intensity) => {
        siteManagerRef.current
          ?.getActiveScene()
          ?.officeHandles?.pulseDeveloperTrayRipple(intensity);
      },
      onDiscovery: (finding) => {
        const pinned = corkboard.pinEvidence({
          id: finding.id,
          title: finding.title,
          subtitle: finding.subtitle,
          category: 'darkroom',
          backNote: finding.backNote,
          dataUrl: finding.dataUrl,
        });
        if (!isMultiplayer) {
          corkboard.saveToStorage();
        }
        setCorkboardSnapshot(corkboard.getSnapshot());
        const isRoll09Invert = finding.id === 'pin_darkroom_roll09_bribe';
        director.recordFieldClueDiscovered(finding.id);
        if (isRoll09Invert) {
          director.recordRoll09Inverted();
        }
        if (isMultiplayer) {
          netClient.sendInteract({
            propId: 'darkroom_enlarger',
            action: isRoll09Invert ? 'roll09_inverted' : 'discover_clue',
            clueId: finding.id,
            clueTitle: finding.title,
            clueSubtitle: finding.subtitle,
            clueCategory: 'darkroom',
            backNote: finding.backNote,
          });
          netClient.sendCorkboardPin({
            pinId: pinned.id,
            title: pinned.title,
            subtitle: pinned.subtitle,
            category: pinned.category === 'note' ? 'dossier' : pinned.category,
            backNote: pinned.backNote,
            dataUrl: finding.dataUrl,
            u: pinned.u,
            vCoord: pinned.v,
          });
        }
        audioEngine.playObjectiveAdvanceChime();
        triggerHaptic('success');
        soundFx.playUiClick();
        showToast(formatPostActionClueToast(finding.id, finding.title));
      },
    });
    darkroomRef.current = darkroom;
    setDarkroomSnapshot(darkroom.getSnapshot());

    const evidenceInspector = new BureauEvidenceInspector({
      onUndersideDiscovered: () => {
        darkroom.unlockRoll09();
        director.recordRoll09Recovered();
        siteManagerRef.current
          ?.getActiveScene()
          ?.officeHandles?.flipCardboardBoxForAct3(true);
        corkboard.unlockAct3ReconstructionPanel();
        const pinned = corkboard.pinEvidence({
          id: 'pin_roll_09_canister',
          title: 'Hidden Roll #09 Canister',
          subtitle: 'Found Under Dusty Box · 11:42',
          category: 'darkroom',
          backNote:
            '35mm metal film canister taped underneath the "Prev. Tenant — Room 13" cardboard box. Develop in Darkroom and toggle Negative Invert!',
        });
        if (!isMultiplayer) {
          corkboard.saveToStorage();
        }
        setDarkroomSnapshot(darkroom.getSnapshot());
        setCorkboardSnapshot(corkboard.getSnapshot());
        if (isMultiplayer) {
          netClient.sendInteract({
            propId: 'prev_tenant_box',
            action: 'unlock_roll_09',
            clueId: pinned.id,
            clueTitle: pinned.title,
            clueSubtitle: pinned.subtitle,
            clueCategory: 'darkroom',
            backNote: pinned.backNote,
          });
        }
        showToast(
          'ROLL #09 RECOVERED FROM BOX UNDERSIDE — Unlocked in Crimson Darkroom!'
        );
      },
    });
    evidenceInspectorRef.current = evidenceInspector;
    engine.scene.add(evidenceInspector.root);

    const cameraInstrument = new BureauCameraInstrument();
    cameraInstrumentRef.current = cameraInstrument;

    const audioDeck = new BureauAudioDeckInstrument({
      onDiscovery: (finding) => {
        const pinned = corkboard.pinEvidence({
          id: finding.id,
          title: finding.title,
          subtitle: finding.subtitle,
          category: 'audio',
          backNote: finding.backNote,
        });
        if (!isMultiplayer) {
          corkboard.saveToStorage();
        }
        setCorkboardSnapshot(corkboard.getSnapshot());
        director.recordFieldClueDiscovered(finding.id);
        if (isMultiplayer) {
          netClient.sendInteract({
            propId: 'reel_to_reel_deck',
            action: 'discover_clue',
            clueId: finding.id,
            clueTitle: finding.title,
            clueSubtitle: finding.subtitle,
            clueCategory: 'audio',
            backNote: finding.backNote,
          });
          netClient.sendCorkboardPin({
            pinId: pinned.id,
            title: pinned.title,
            subtitle: pinned.subtitle,
            category: pinned.category === 'note' ? 'dossier' : pinned.category,
            backNote: pinned.backNote,
            u: pinned.u,
            vCoord: pinned.v,
          });
        }
        audioEngine.playObjectiveAdvanceChime();
        showToast(formatPostActionClueToast(finding.id, finding.title));
      },
    });
    audioDeckRef.current = audioDeck;
    setAudioSnapshot(audioDeck.getSnapshot());

    const phone = new BureauPhoneInstrument({
      onLine2LightChange: (lit) => {
        siteManagerRef.current
          ?.getActiveScene()
          ?.officeHandles?.setLine2Ringing(lit);
      },
      onRadioBulletin: (bulletin) => {
        showToast(`WINDOWSILL RADIO: ${bulletin.headline}`);
      },
      onDiscovery: (finding) => {
        rupeesBalanceRef.current += 500;
        const pinned = corkboard.pinEvidence({
          id: finding.id,
          title: finding.title,
          subtitle: finding.subtitle,
          category: 'dossier',
          backNote: finding.backNote,
        });
        if (!isMultiplayer) {
          corkboard.saveToStorage();
        }
        setCorkboardSnapshot(corkboard.getSnapshot());
        if (isMultiplayer) {
          netClient.sendCorkboardPin({
            pinId: pinned.id,
            title: pinned.title,
            subtitle: pinned.subtitle,
            category: pinned.category === 'note' ? 'dossier' : pinned.category,
            backNote: pinned.backNote,
            u: pinned.u,
            vCoord: pinned.v,
          });
        }
      },
    });
    phoneRef.current = phone;
    setPhoneSnapshot(phone.getSnapshot());

    const inputScratch: PlayerInputState = {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      crouch: false,
      lookDeltaYawRad: 0,
      lookDeltaPitchRad: 0,
    };

    const siteUpdateCtxScratch: BureauFieldSiteUpdateContext = {
      playerPosition: [0, 0.9, 1.35],
      flashlightEnabled: true,
      flashlightOrigin: [0, 1.62, 1.35],
      flashlightDirection: [0, 0, -1],
      reducedMotion: reduced,
    };
    const flOriginVec = [0, 0, 0] as [number, number, number];
    const flDirVec = [0, 0, -1] as [number, number, number];

    let physicsWorld: BureauPhysicsWorld | null = null;
    let siteManager: BureauSiteManager | null = null;

    BureauPhysicsWorld.create(BUREAU_HQ_SPAWN_POINT)
      .then((physics) => {
        if (disposed) {
          physics.dispose();
          return;
        }
        physicsWorld = physics;

        const player = new BureauPlayerController(physics, reduced);
        playerRef.current = player;

        interaction.setOcclusionRaycaster((origin, direction, maxDistance) =>
          physics.castAntiClipRay(origin, direction, maxDistance)
        );

        siteManager = new BureauSiteManager(
          engine,
          physics,
          interaction,
          particles
        );
        siteManagerRef.current = siteManager;

        const managerCallbacks: BureauSiteManagerCallbacks = {
          officeCallbacks: {
            wardrobeConfig,
            onInteractProp: (propId, title, detail) => {
              if (propId === 'dispatch_map') {
                openDispatchMap(true);
                return;
              }
              if (
                propId === 'slr_camera_desk' ||
                propId === 'north_window_tea_stall'
              ) {
                switchInstrument('slr_camera');
                return;
              }
              if (propId === 'forensic_corkboard') {
                switchInstrument('corkboard');
                return;
              }
              if (
                propId === 'darkroom_developer_trays' ||
                propId === 'darkroom_enlarger'
              ) {
                switchInstrument('darkroom');
                return;
              }
              if (propId === 'reel_to_reel_deck') {
                switchInstrument('audio_deck');
                return;
              }
              if (propId === 'rotary_phone_line_2') {
                switchInstrument('rotary_phone');
                return;
              }
              if (propId === 'archivist_crt_terminal') {
                switchInstrument('archive_crt');
                return;
              }
              if (
                propId === 'prev_tenant_box' ||
                propId === 'desk_dossiers' ||
                propId === 'railway_wall_clock' ||
                propId === 'darkroom_motto'
              ) {
                const item = buildInspectableEvidenceForProp(
                  propId,
                  title,
                  detail
                );
                evidenceInspector.open(item);
                setInspectorSnapshot(evidenceInspector.getSnapshot());
                switchInstrument('evidence_inspector');
                return;
              }

              triggerHaptic('select');
              soundFx.playUiClick();
              const bulletin = phone.getSnapshot().activeRadioBulletin;
              if (propId === 'windowsill_radio' && bulletin) {
                setInspectionNote({
                  title: bulletin.headline,
                  detail: `${bulletin.frequencyLabel} — ${bulletin.body}`,
                });
              } else {
                setInspectionNote({ title, detail });
              }
            },
            onInspectItem: (title, detail) => {
              triggerHaptic('select');
              soundFx.playUiClick();
              setInspectionNote({ title, detail });
            },
            onNpcDialogue: (speaker, line) => {
              showToast(`${speaker}: ${line}`);
            },
          },
          fieldSiteCallbacks: {
            wardrobeConfig,
            availableRupees: () => rupeesBalanceRef.current,
            onSpendRupees: (amt) => {
              if (rupeesBalanceRef.current < amt) return false;
              rupeesBalanceRef.current -= amt;
              if (isMultiplayer) {
                netClient.sendInteract({
                  propId: 'narsing_register',
                  action: 'spend_rupees',
                  rupeeCost: amt,
                });
              }
              return true;
            },
            isBoardSolved: () => boardSolvedRef.current,
            onInspectItem: (title, detail) => {
              triggerHaptic('select');
              soundFx.playUiClick();
              setInspectionNote({ title, detail });
            },
            onDiscovery: (disc) => {
              const pinned = corkboard.pinEvidence({
                id: disc.id,
                title: disc.title,
                subtitle: disc.subtitle,
                category: disc.category,
                backNote: disc.backNote,
                dataUrl: disc.dataUrl,
              });
              if (!isMultiplayer) {
                corkboard.saveToStorage();
              }
              setCorkboardSnapshot(corkboard.getSnapshot());
              director.recordFieldClueDiscovered(disc.id);
              const isPratapConfession =
                disc.id === 'site4_pratap_confession_roll09';
              if (isPratapConfession) {
                director.recordPratapConfessed();
              }
              if (isMultiplayer) {
                netClient.sendInteract({
                  propId: disc.id,
                  action: isPratapConfession
                    ? 'pratap_confessed'
                    : 'discover_clue',
                  clueId: disc.id,
                  clueTitle: disc.title,
                  clueSubtitle: disc.subtitle,
                  clueCategory: disc.category,
                  backNote: disc.backNote,
                });
                netClient.sendCorkboardPin({
                  pinId: pinned.id,
                  title: pinned.title,
                  subtitle: pinned.subtitle,
                  category: pinned.category === 'note' ? 'dossier' : pinned.category,
                  backNote: pinned.backNote,
                  u: pinned.u,
                  vCoord: pinned.v,
                });
              }
              audioEngine.playObjectiveAdvanceChime();
              showToast(formatPostActionClueToast(disc.id, disc.title));
            },
            onScareEvent: (headline, detail) => {
              audioEngine.triggerDreadSilence(4.2);
              if (isMultiplayer) {
                netClient.sendInteract({
                  propId: 'field_scare_trigger',
                  action: 'trigger_scare',
                  clueTitle: headline,
                  backNote: detail,
                });
              }
              triggerHaptic('warning');
              setInspectionNote({
                title: headline,
                detail,
                isScareAlert: true,
              });
            },
            onReturnToDispatch: () => {
              openDispatchMap(true);
            },
          },
        };
        siteCallbacksRef.current = managerCallbacks;

        const initialAdapter = siteManager.loadLocation(
          'bureau_hq',
          managerCallbacks,
          { isInitialLoad: true }
        );
        initialAdapter.officeHandles?.setLine2Ringing(false);

        drawCallStatsRef.current = {
          draws: countActiveMeshDrawCalls(engine.scene),
          shadows: countActiveShadowCastingLights(engine.scene),
        };

        const loop = new BureauLoopController();
        let lastPromptId: string | null = '__init__';
        let hudFrameCounter = 0;

        // Pre-allocated zero-allocation frame-delta ring buffer for F3 Dev Telemetry Pill
        const FRAME_HISTORY_LEN = 60;
        const frameDeltaRing = new Float32Array(FRAME_HISTORY_LEN);
        const frameDeltaSorted = new Float32Array(FRAME_HISTORY_LEN);
        let frameRingWriteIdx = 0;
        let frameRingCount = 0;
        let lastFrameNowMs = 0;

        const onFrame = (nowMs: number) => {
          if (disposed) return;

          if (lastFrameNowMs > 0) {
            const rawDeltaMs = nowMs - lastFrameNowMs;
            const clampedDelta =
              rawDeltaMs < 0.5 ? 0.5 : rawDeltaMs > 250 ? 250 : rawDeltaMs;
            frameDeltaRing[frameRingWriteIdx] = clampedDelta;
            frameRingWriteIdx = (frameRingWriteIdx + 1) % FRAME_HISTORY_LEN;
            if (frameRingCount < FRAME_HISTORY_LEN) frameRingCount += 1;
          }
          lastFrameNowMs = nowMs;

          const activeInst = activeInstrumentRef.current;
          const movementFrozen =
            dispatchOpenRef.current ||
            (activeInst !== 'none' && activeInst !== 'slr_camera');

          let moveX = movementFrozen ? 0 : touchMoveVectorRef.current.x;
          let moveZ = movementFrozen ? 0 : touchMoveVectorRef.current.z;
          if (!movementFrozen) {
            if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft'))
              moveX -= 1;
            if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight'))
              moveX += 1;
            if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp'))
              moveZ -= 1;
            if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown'))
              moveZ += 1;
          }

          inputScratch.moveX = Math.max(-1, Math.min(1, moveX));
          inputScratch.moveZ = Math.max(-1, Math.min(1, moveZ));
          inputScratch.sprint =
            !movementFrozen &&
            (pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight'));
          inputScratch.crouch = player.isCrouching();

          const totalYawDelta = movementFrozen
            ? 0
            : mouseLookAccumulator.yaw + touchLookDeltaRef.current.yaw;
          const totalPitchDelta = movementFrozen
            ? 0
            : mouseLookAccumulator.pitch + touchLookDeltaRef.current.pitch;
          mouseLookAccumulator.yaw = 0;
          mouseLookAccumulator.pitch = 0;
          touchLookDeltaRef.current.yaw = 0;
          touchLookDeltaRef.current.pitch = 0;

          let lookTransferred = false;
          const { alpha } = loop.advance(nowMs, (fixedDt) => {
            if (!lookTransferred) {
              inputScratch.lookDeltaYawRad = totalYawDelta;
              inputScratch.lookDeltaPitchRad = totalPitchDelta;
              lookTransferred = true;
            } else {
              inputScratch.lookDeltaYawRad = 0;
              inputScratch.lookDeltaPitchRad = 0;
            }
            player.stepFixed(fixedDt, inputScratch);
          });

          if (!lookTransferred && (totalYawDelta !== 0 || totalPitchDelta !== 0)) {
            player.applyLookDelta(totalYawDelta, totalPitchDelta);
          }

          const activeScene = siteManager?.getActiveScene();
          const camSync = player.syncCameraAndFlashlight(
            alpha,
            engine.camera,
            activeScene?.playerAvatarMesh
          );

          if (activeInst === 'corkboard' && activeScene?.locationId === 'bureau_hq') {
            corkboard.updateCameraFocus(BUREAU_FIXED_DT, engine.camera);
          } else if (activeInst === 'evidence_inspector') {
            evidenceInspector.update(BUREAU_FIXED_DT, engine.camera);
          } else if (activeInst === 'slr_camera') {
            cameraInstrument.update(
              BUREAU_FIXED_DT,
              engine.camera,
              activeScene?.locationId,
              engine.scene
            );
          }

          darkroom.update(BUREAU_FIXED_DT);
          audioDeck.update(BUREAU_FIXED_DT);

          flashlight.updateTransform(
            camSync.eyePosition,
            camSync.flashlightYawRad,
            camSync.flashlightPitchRad
          );

          const telemetry = player.getTelemetry();
          activeScene?.detectiveAnimator.update({
            dtSec: BUREAU_FIXED_DT,
            horizontalSpeedMps: telemetry.speedMps,
            crouching: telemetry.crouching,
            sprinting: telemetry.sprinting,
            lookYawOffsetRad:
              (camSync.flashlightYawRad - telemetry.yawRad) * 1.4,
            lookPitchRad: telemetry.pitchRad,
            aimingTool: flashlight.isEnabled() || activeInst === 'slr_camera',
            reducedMotion: reduced,
          });

          // Compute normalized flashlight ray direction in-place (zero allocations)
          const cosPitch = Math.cos(camSync.flashlightPitchRad);
          flOriginVec[0] = camSync.eyePosition[0];
          flOriginVec[1] = camSync.eyePosition[1];
          flOriginVec[2] = camSync.eyePosition[2];
          flDirVec[0] = -Math.sin(camSync.flashlightYawRad) * cosPitch;
          flDirVec[1] = Math.sin(camSync.flashlightPitchRad);
          flDirVec[2] = -Math.cos(camSync.flashlightYawRad) * cosPitch;

          (
            siteUpdateCtxScratch as {
              playerPosition: readonly [number, number, number];
              flashlightEnabled: boolean;
              flashlightOrigin: readonly [number, number, number];
              flashlightDirection: readonly [number, number, number];
              reducedMotion: boolean;
            }
          ).playerPosition = telemetry.position;
          (
            siteUpdateCtxScratch as { flashlightEnabled: boolean }
          ).flashlightEnabled = flashlight.isEnabled();
          (
            siteUpdateCtxScratch as {
              flashlightOrigin: readonly [number, number, number];
            }
          ).flashlightOrigin = flOriginVec;
          (
            siteUpdateCtxScratch as {
              flashlightDirection: readonly [number, number, number];
            }
          ).flashlightDirection = flDirVec;

          activeScene?.update(BUREAU_FIXED_DT, siteUpdateCtxScratch);
          particles.update(
            BUREAU_FIXED_DT,
            telemetry.yawRad,
            camSync.eyePosition
          );
          audioEngine.update(BUREAU_FIXED_DT);

          if (isMultiplayer) {
            const heldTool: DetectiveHeldTool =
              activeInst === 'slr_camera'
                ? 'slr_camera'
                : activeInst === 'audio_deck'
                  ? 'walkie_talkie'
                  : wardrobeConfig?.heldTool ?? 'flashlight';
            netClient.maybeSendTransform(
              nowMs,
              telemetry.position,
              telemetry.yawRad,
              telemetry.pitchRad,
              telemetry.crouching,
              flashlight.isEnabled(),
              heldTool
            );
            netClient.updateRemoteAvatars(BUREAU_FIXED_DT, reduced);
          }

          const hovered =
            activeInst === 'none' && !dispatchOpenRef.current
              ? interaction.updateFromCamera(engine.camera, BUREAU_FIXED_DT)
              : null;
          const morph =
            activeInst === 'none' && !dispatchOpenRef.current
              ? interaction.getReticleMorph01()
              : 0;

          if (reticleRingRef.current && reticleDotRef.current) {
            const bracketScale = 1 + morph * 0.32;
            reticleRingRef.current.style.transform = `scale(${bracketScale.toFixed(3)})`;
            reticleRingRef.current.style.opacity =
              morph > 0.2 ? '0.92' : '0';
            reticleDotRef.current.style.backgroundColor =
              morph > 0.35 ? '#D4A359' : 'rgba(239, 236, 230, 0.72)';
          }

          const hoveredId = hovered?.id ?? null;
          if (hoveredId !== lastPromptId) {
            lastPromptId = hoveredId;
            if (
              promptPillRef.current &&
              promptTitleRef.current &&
              promptSubtitleRef.current
            ) {
              if (hovered) {
                promptPillRef.current.style.opacity = '1';
                promptPillRef.current.style.transform = 'translateY(0px)';
                promptTitleRef.current.textContent = hovered.promptLabel;
                promptSubtitleRef.current.textContent = hovered.subtitle ?? '';
              } else {
                promptPillRef.current.style.opacity = '0';
                promptPillRef.current.style.transform = 'translateY(6px)';
              }
            }
          }

          hudFrameCounter = (hudFrameCounter + 1) % 5;
          if (hudFrameCounter === 0) {
            if (isMultiplayer) {
              audioEngine.syncSpatialVoice(
                activeScene?.locationId ?? 'bureau_hq',
                camSync.eyePosition,
                telemetry.yawRad,
                telemetry.pitchRad,
                netClient.getSpatialVoicePeers()
              );
            }
            if (showDevTelemetryRef.current && devTelemetryTextRef.current) {
              let avgMs = 16.67;
              let p95Ms = 16.67;
              if (frameRingCount > 0) {
                let sum = 0;
                for (let i = 0; i < frameRingCount; i++) {
                  const v = frameDeltaRing[i]!;
                  sum += v;
                  frameDeltaSorted[i] = v;
                }
                avgMs = sum / frameRingCount;
                // In-place insertion sort over <= 60 entries (zero heap allocations)
                for (let i = 1; i < frameRingCount; i++) {
                  const key = frameDeltaSorted[i]!;
                  let j = i - 1;
                  while (j >= 0 && frameDeltaSorted[j]! > key) {
                    frameDeltaSorted[j + 1] = frameDeltaSorted[j]!;
                    j -= 1;
                  }
                  frameDeltaSorted[j + 1] = key;
                }
                const p95Idx = Math.min(
                  frameRingCount - 1,
                  Math.floor(frameRingCount * 0.95)
                );
                p95Ms = frameDeltaSorted[p95Idx]!;
              }
              const fps = Math.max(1, Math.round(1000 / Math.max(1, avgMs)));
              const glInfo = engine.getRenderer()?.info;
              const drawCalls =
                glInfo && glInfo.render.calls > 0
                  ? glInfo.render.calls
                  : drawCallStatsRef.current.draws;
              const activeParticles = particles.getTotalActiveCount();
              const geos = glInfo?.memory.geometries ?? 0;
              const texs = glInfo?.memory.textures ?? 0;
              devTelemetryTextRef.current.textContent = `${fps} FPS · p95 ${p95Ms.toFixed(1)}ms · ${drawCalls} DRAW · ${activeParticles} PTCL · ${geos}G/${texs}T`;
            }
            if (activeInst === 'slr_camera') {
              setCameraState(cameraInstrument.getState());
            } else if (activeInst === 'evidence_inspector') {
              setInspectorSnapshot(evidenceInspector.getSnapshot());
            } else if (activeInst === 'darkroom') {
              const ds = darkroom.getSnapshot();
              if (ds.isDipping || ds.trayRippleIntensity > 0.01) {
                setDarkroomSnapshot(ds);
              }
            } else if (activeInst === 'audio_deck') {
              const as = audioDeck.getSnapshot();
              if (as.playing) {
                setAudioSnapshot(as);
              }
            }
          }

          engine.render();
          rafId = window.requestAnimationFrame(onFrame);
        };

        rafId = window.requestAnimationFrame(onFrame);
      })
      .catch((err: unknown) => {
        if (!disposed) {
          setEngineError(
            err instanceof Error
              ? err.message
              : 'Failed to initialize Rapier3D physics.'
          );
        }
      });

    const handleResize = () => {
      if (!containerRef.current) return;
      const r = containerRef.current.getBoundingClientRect();
      engine.resize(
        Math.max(320, Math.floor(r.width)),
        Math.max(240, Math.floor(r.height))
      );
    };

    const handlePointerLockChange = () => {
      setPointerLocked(document.pointerLockElement === canvas);
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      const sensitivity =
        activeInstrumentRef.current === 'slr_camera' ? 0.0014 : 0.0021;
      mouseLookAccumulator.yaw += e.movementX * sensitivity;
      mouseLookAccumulator.pitch += e.movementY * sensitivity;
    };

    const handleWheel = (e: WheelEvent) => {
      if (activeInstrumentRef.current === 'slr_camera') {
        e.preventDefault();
        cameraInstrument.adjustZoom(e.deltaY < 0 ? 0.25 : -0.25);
        setCameraState(cameraInstrument.getState());
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.code === 'Escape') {
          switchInstrument('none');
        }
        return;
      }

      pressedKeys.add(e.code);

      if (e.code === 'Escape') {
        if (dispatchOpenRef.current) {
          e.preventDefault();
          openDispatchMap(false);
          return;
        }
        if (activeInstrumentRef.current !== 'none') {
          e.preventDefault();
          switchInstrument('none');
          return;
        }
      }

      if (e.code === 'F3') {
        e.preventDefault();
        const next = !showDevTelemetryRef.current;
        showDevTelemetryRef.current = next;
        setShowDevTelemetry(next);
        return;
      }

      if (e.code === 'KeyM') {
        e.preventDefault();
        openDispatchMap(!dispatchOpenRef.current);
        return;
      }

      if (dispatchOpenRef.current) return;

      if (e.code === 'Digit2') {
        e.preventDefault();
        switchInstrument(
          activeInstrumentRef.current === 'slr_camera' ? 'none' : 'slr_camera'
        );
        return;
      }
      if (e.code === 'Digit3') {
        e.preventDefault();
        switchInstrument(
          activeInstrumentRef.current === 'corkboard' ? 'none' : 'corkboard'
        );
        return;
      }
      if (e.code === 'Digit4') {
        e.preventDefault();
        switchInstrument(
          activeInstrumentRef.current === 'darkroom' ? 'none' : 'darkroom'
        );
        return;
      }
      if (e.code === 'Digit5') {
        e.preventDefault();
        switchInstrument(
          activeInstrumentRef.current === 'audio_deck' ? 'none' : 'audio_deck'
        );
        return;
      }
      if (e.code === 'Digit6') {
        e.preventDefault();
        switchInstrument(
          activeInstrumentRef.current === 'rotary_phone'
            ? 'none'
            : 'rotary_phone'
        );
        return;
      }
      if (e.code === 'Digit7') {
        e.preventDefault();
        switchInstrument(
          activeInstrumentRef.current === 'archive_crt'
            ? 'none'
            : 'archive_crt'
        );
        return;
      }

      if (
        e.code === 'Space' &&
        activeInstrumentRef.current === 'slr_camera'
      ) {
        e.preventDefault();
        handleCaptureCameraPhoto();
        return;
      }

      if (
        activeInstrumentRef.current !== 'none' &&
        activeInstrumentRef.current !== 'slr_camera'
      ) {
        return;
      }

      if (e.code === 'KeyF') {
        e.preventDefault();
        const next = flashlight.toggle();
        setFlashlightOn(next);
        soundFx.playUiClick();
      } else if (e.code === 'KeyC' || e.code === 'ControlLeft') {
        e.preventDefault();
        if (playerRef.current) {
          const next = playerRef.current.toggleCrouch();
          setCrouched(next);
          soundFx.playUiClick();
        }
      } else if (e.code === 'KeyV') {
        e.preventDefault();
        if (playerRef.current) {
          const next = playerRef.current.toggleViewMode();
          setViewMode(next);
          soundFx.playUiClick();
        }
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        interaction.triggerInteract();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      pressedKeys.delete(e.code);
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('pointerlockchange', handlePointerLockChange);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener(
        'pointerlockchange',
        handlePointerLockChange
      );
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);

      if (captureToastTimerRef.current !== null) {
        window.clearTimeout(captureToastTimerRef.current);
        captureToastTimerRef.current = null;
      }
      if (document.pointerLockElement === canvas) {
        document.exitPointerLock?.();
      }

      siteManager?.dispose();
      siteManagerRef.current = null;
      director.dispose();
      directorRef.current = null;
      netClient.dispose();
      netClientRef.current = null;
      audioEngine.dispose();
      audioEngineRef.current = null;
      evidenceInspector.dispose();
      cameraInstrument.dispose();
      corkboard.dispose();
      darkroom.dispose();
      audioDeck.dispose();
      particles.dispose();
      flashlight.dispose();
      physicsWorld?.dispose();
      engine.dispose();
    };
    // wardrobeConfig is synced live by the dedicated effect above without rebuilding WebGL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    applyMultiplayerState,
    handleCaptureCameraPhoto,
    isMultiplayer,
    openDispatchMap,
    selfPlayerId,
    showToast,
    switchInstrument,
    voiceEngine,
    wsClient,
  ]);

  const handleCanvasClick = () => {
    audioEngineRef.current?.ensureStarted();
    if (
      dispatchOpenRef.current ||
      (activeInstrumentRef.current !== 'none' &&
        activeInstrumentRef.current !== 'slr_camera')
    ) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (
      typeof canvas.requestPointerLock === 'function' &&
      document.pointerLockElement !== canvas
    ) {
      try {
        canvas.requestPointerLock();
      } catch {
        // Ignore in headless or touch-only environments
      }
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      dispatchOpenRef.current ||
      (activeInstrumentRef.current !== 'none' &&
        activeInstrumentRef.current !== 'slr_camera')
    ) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const midX = rect.left + rect.width * 0.45;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i]!;
      if (t.clientX < midX && leftTouchIdRef.current === null) {
        leftTouchIdRef.current = t.identifier;
        leftTouchOriginRef.current = { x: t.clientX, y: t.clientY };
        if (thumbstickWrapRef.current) {
          thumbstickWrapRef.current.style.opacity = '1';
        }
      } else if (t.clientX >= midX && rightTouchIdRef.current === null) {
        rightTouchIdRef.current = t.identifier;
        rightTouchPrevRef.current = { x: t.clientX, y: t.clientY };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const maxRadiusPx = 44;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i]!;
      if (t.identifier === leftTouchIdRef.current) {
        const dx = t.clientX - leftTouchOriginRef.current.x;
        const dy = t.clientY - leftTouchOriginRef.current.y;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(maxRadiusPx, dist);
        const angle = Math.atan2(dy, dx);
        const nx = (Math.cos(angle) * clamped) / maxRadiusPx;
        const ny = (Math.sin(angle) * clamped) / maxRadiusPx;
        touchMoveVectorRef.current.x = nx;
        touchMoveVectorRef.current.z = ny;
        if (thumbstickKnobRef.current) {
          thumbstickKnobRef.current.style.transform = `translate(${(nx * 22).toFixed(1)}px, ${(ny * 22).toFixed(1)}px)`;
        }
      } else if (t.identifier === rightTouchIdRef.current) {
        const dx = t.clientX - rightTouchPrevRef.current.x;
        const dy = t.clientY - rightTouchPrevRef.current.y;
        rightTouchPrevRef.current = { x: t.clientX, y: t.clientY };
        touchLookDeltaRef.current.yaw += dx * 0.0045;
        touchLookDeltaRef.current.pitch += dy * 0.0045;
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i]!;
      if (t.identifier === leftTouchIdRef.current) {
        leftTouchIdRef.current = null;
        touchMoveVectorRef.current.x = 0;
        touchMoveVectorRef.current.z = 0;
        if (thumbstickWrapRef.current) {
          thumbstickWrapRef.current.style.opacity = '0';
        }
        if (thumbstickKnobRef.current) {
          thumbstickKnobRef.current.style.transform = 'translate(0px, 0px)';
        }
      } else if (t.identifier === rightTouchIdRef.current) {
        rightTouchIdRef.current = null;
      }
    }
  };

  const cycleQualityTier = () => {
    const order: BureauQualityTier[] = ['low', 'medium', 'high'];
    const next = order[(order.indexOf(qualityTier) + 1) % order.length]!;
    engineRef.current?.setQualityTier(next);
    particlesRef.current?.applyQualityTier(next);
    setQualityTier(next);
    soundFx.playUiClick();
  };

  const currentSiteInfo = getDispatchSiteInfo(currentLocationId);
  const nightClock = formatBureauNightClock(minutesElapsed);
  const discoveredClueIds = useMemo(() => {
    const ids = new Set<string>(directorSnapshot.discoveredFieldClueIds);
    for (const pin of corkboardSnapshot.pins) {
      ids.add(pin.id);
    }
    for (const unpinned of corkboardSnapshot.unpinnedPins) {
      ids.add(unpinned.id);
    }
    if (directorSnapshot.minute0PhotoPinned) {
      ids.add('minute0_tea_stall');
    }
    if (directorSnapshot.roll09Inverted) {
      ids.add('pin_darkroom_roll09_bribe');
    }
    if (directorSnapshot.pratapConfessed) {
      ids.add('site4_pratap_confession_roll09');
    }
    return ids;
  }, [
    corkboardSnapshot.pins,
    corkboardSnapshot.unpinnedPins,
    directorSnapshot.discoveredFieldClueIds,
    directorSnapshot.minute0PhotoPinned,
    directorSnapshot.pratapConfessed,
    directorSnapshot.roll09Inverted,
  ]);

  const toolDockItems: readonly {
    readonly id: ActiveForensicInstrument;
    readonly keyHint: string;
    readonly label: string;
    readonly icon: React.ReactNode;
  }[] = [
    {
      id: 'slr_camera',
      keyHint: '2',
      label: 'SLR',
      icon: <Camera className="w-3.5 h-3.5" strokeWidth={1.75} />,
    },
    {
      id: 'corkboard',
      keyHint: '3',
      label: 'Board',
      icon: <Pin className="w-3.5 h-3.5" strokeWidth={1.75} />,
    },
    {
      id: 'darkroom',
      keyHint: '4',
      label: 'Darkroom',
      icon: <FlaskConical className="w-3.5 h-3.5" strokeWidth={1.75} />,
    },
    {
      id: 'audio_deck',
      keyHint: '5',
      label: 'Audio',
      icon: <AudioWaveform className="w-3.5 h-3.5" strokeWidth={1.75} />,
    },
    {
      id: 'rotary_phone',
      keyHint: '6',
      label: 'Phone',
      icon: <Phone className="w-3.5 h-3.5" strokeWidth={1.75} />,
    },
    {
      id: 'archive_crt',
      keyHint: '7',
      label: 'CRT',
      icon: <Terminal className="w-3.5 h-3.5" strokeWidth={1.75} />,
    },
  ];

  return (
    <section
      ref={containerRef}
      aria-label="Bureau 13: Case 01 — The Exposure 3D Forensic Suite"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="relative w-full h-[calc(100dvh-5.5rem)] min-h-[540px] rounded-[24px] overflow-hidden bg-[#09090B] border border-[rgba(239,236,230,0.12)] select-none"
    >
      {/* Imperative WebGL2 3D Viewport */}
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        className="w-full h-full block cursor-crosshair"
      />

      {/* Smooth Scene Travel Crossfade Veil */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 bg-[#09090B] transition-opacity duration-200 z-40 ${
          travelFadeActive ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Top Studio Glass Forensic Bar */}
      <div className="pointer-events-none absolute top-[max(0.75rem,env(safe-area-inset-top))] left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] flex flex-wrap items-center justify-between gap-2.5 z-30">
        <div className="pointer-events-auto flex items-center gap-2.5 px-3 py-1.5 rounded-[14px] bg-[#141417]/90 border border-[#EFECE6]/12 text-[#EFECE6] shadow-lg">
          {onExitBureau ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('select');
                soundFx.playUiClick();
                onExitBureau();
              }}
              aria-label="Return to Studio Arcade Hub"
              className="min-h-[44px] min-w-[44px] px-3 rounded-[10px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/16 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Hub</span>
            </button>
          ) : null}
          <div className="flex flex-col">
            <span className="text-xs font-semibold tracking-[-0.02em] text-[#EFECE6]">
              {currentSiteInfo.name}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#9FB3A8]">
              {currentSiteInfo.district}
              {isMultiplayer && assignedRole
                ? ` · ${formatRoleLabel(assignedRole)}`
                : ''}
            </span>
          </div>
        </div>

        {/* 04:10 AM Clock, Dispatch Map, Wardrobe & Quality Tier */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-[14px] bg-[#141417]/90 border border-[#EFECE6]/12 text-xs text-[#EFECE6] shadow-lg">
          <div
            className={`min-h-[44px] px-2.5 rounded-[8px] font-mono text-[11px] tabular-nums inline-flex items-center gap-1.5 border ${
              nightClock.isCritical || directorSnapshot.breakerTripped
                ? 'bg-[#9B1C1C]/25 border-[#9B1C1C] text-[#EFECE6]'
                : 'bg-[#09090B]/70 border-[#EFECE6]/12 text-[#D4A359]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{nightClock.clockLabel}</span>
          </div>

          <button
            type="button"
            onClick={() => openDispatchMap(!dispatchMapOpen)}
            className={`min-h-[44px] px-3 rounded-[9px] text-[11px] font-semibold inline-flex items-center gap-1.5 border ${
              dispatchMapOpen
                ? 'bg-[#D4A359] border-[#D4A359] text-[#09090B]'
                : 'bg-[#D4A359]/18 border-[#D4A359]/55 text-[#EFECE6] hover:bg-[#D4A359]/28'
            }`}
          >
            <Compass className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">Dispatch Map [M]</span>
            <span className="sm:hidden">Map</span>
          </button>

          {onOpenWardrobe ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('select');
                soundFx.playUiClick();
                onOpenWardrobe();
              }}
              className="min-h-[44px] px-3 rounded-[9px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/16 text-[11px] font-medium text-[#EFECE6] inline-flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5 text-[#D4A359]" strokeWidth={1.75} />
              <span className="hidden sm:inline">Wardrobe</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={cycleQualityTier}
            aria-label={`Render Quality: ${qualityTier}`}
            className="min-h-[44px] px-3 rounded-[9px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/16 text-[11px] font-mono uppercase tracking-wider text-[#D4A359] inline-flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{qualityTier}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Top-Left Studio Glass Current Objective Pill (Zero Intrusive Tutorial Spam) */}
      {activeInstrument === 'none' && !dispatchMapOpen && !endingVerdict ? (
        <div className="pointer-events-none absolute top-[calc(max(0.75rem,env(safe-area-inset-top))+4.25rem)] left-[max(0.75rem,env(safe-area-inset-left))] z-20 max-w-md pr-4">
          <div
            className={`pointer-events-auto px-3.5 py-2.5 rounded-[14px] bg-[#141417]/90 border shadow-lg transition-all duration-150 ${
              directorSnapshot.objective.urgent
                ? 'border-[#9B1C1C]/80'
                : 'border-[#D4A359]/35'
            }`}
          >
            <div className="flex items-center justify-between gap-3 text-[10px] font-mono uppercase tracking-[0.16em]">
              <span
                className={
                  directorSnapshot.objective.urgent
                    ? 'text-[#E56B6F]'
                    : 'text-[#D4A359]'
                }
              >
                {directorSnapshot.objective.actLabel}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[#9FB3A8] tabular-nums">
                  {directorSnapshot.objective.clockHint}
                </span>
                <button
                  type="button"
                  onClick={() => setObjectiveCollapsed((c) => !c)}
                  aria-expanded={!objectiveCollapsed}
                  aria-label={
                    objectiveCollapsed
                      ? 'Expand Current Objective Pill'
                      : 'Collapse Current Objective Pill'
                  }
                  className="p-0.5 rounded-[5px] text-[#9FB3A8] hover:text-[#EFECE6] hover:bg-[#EFECE6]/10 transition-colors"
                >
                  {objectiveCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
            <div className="text-xs font-semibold tracking-[-0.01em] text-[#EFECE6] mt-0.5">
              {directorSnapshot.objective.headline}
            </div>
            {!objectiveCollapsed ? (
              <p className="text-[11px] text-[#D8C7A8] leading-snug mt-0.5">
                {directorSnapshot.objective.subtext}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Phase 8 Toggleable Dev Telemetry Pill (`F3` — Zero React re-renders per frame) */}
      {showDevTelemetry ? (
        <div
          role="status"
          aria-label="Bureau 13 Performance Telemetry"
          className="pointer-events-none absolute top-[calc(max(0.75rem,env(safe-area-inset-top))+4.25rem)] right-[max(0.75rem,env(safe-area-inset-right))] z-30 px-3 py-1.5 rounded-[10px] bg-[#09090B]/92 border border-[#D4A359]/45 font-mono text-[11px] tabular-nums text-[#D4A359] shadow-lg"
        >
          <span ref={devTelemetryTextRef}>
            60 FPS · p95 16.7ms · 0 DRAW · 0 PTCL · 0G/0T
          </span>
        </div>
      ) : null}

      {/* Minimalist Hairline Pinpoint Reticle (bracket ticks reveal only on interactable focus) */}
      {activeInstrument === 'none' && !dispatchMapOpen ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center z-10"
        >
          <div className="relative flex items-center justify-center">
            <div
              ref={reticleRingRef}
              style={{ opacity: 0 }}
              className="absolute w-5 h-5 transition-all duration-100 pointer-events-none"
            >
              <span className="absolute top-0 left-0 w-1.5 h-1.5 border-t border-l border-[#D4A359]" />
              <span className="absolute top-0 right-0 w-1.5 h-1.5 border-t border-r border-[#D4A359]" />
              <span className="absolute bottom-0 left-0 w-1.5 h-1.5 border-b border-l border-[#D4A359]" />
              <span className="absolute bottom-0 right-0 w-1.5 h-1.5 border-b border-r border-[#D4A359]" />
            </div>
            <div
              ref={reticleDotRef}
              className="w-[3px] h-[3px] rounded-full bg-[#EFECE6]/75 shadow-[0_0_4px_rgba(9,9,11,0.9)]"
            />
          </div>
        </div>
      ) : null}

      {/* Studio Glass Interaction Prompt */}
      <div className="pointer-events-none absolute inset-x-0 bottom-24 flex justify-center z-10">
        <div
          ref={promptPillRef}
          style={{ opacity: 0, transform: 'translateY(6px)' }}
          className="px-4 py-2.5 rounded-[14px] bg-[#141417]/92 border border-[#D4A359]/45 text-[#EFECE6] shadow-lg transition-all duration-150 flex flex-col items-center gap-0.5"
        >
          <span
            ref={promptTitleRef}
            className="text-xs font-semibold tracking-[-0.01em] text-[#D4A359]"
          >
            [E] Inspect
          </span>
          <span
            ref={promptSubtitleRef}
            className="text-[11px] text-[#EFECE6]/75 font-mono"
          />
        </div>
      </div>

      {/* Phase 5 Secunderabad Dispatch Map Modal */}
      <DispatchMapOverlay
        open={dispatchMapOpen}
        currentLocationId={currentLocationId}
        visitedLocations={visitedLocations}
        discoveredClueIds={discoveredClueIds}
        recommendedLocationId={directorSnapshot.objective.recommendedLocationId}
        minutesElapsed={minutesElapsed}
        returnVisitCount={returnVisitCount}
        onTravelTo={handleTravelToLocation}
        onClose={() => openDispatchMap(false)}
      />

      {/* Phase 4 Interactive 3D Forensic Workbench */}
      {darkroomRef.current && audioDeckRef.current ? (
        <InstrumentWorkbench
          activeInstrument={activeInstrument}
          roleBadge={wardrobeConfig?.roleBadge}
          lobbyPlayerCount={lobbyPlayerCount}
          squadToast={squadToast}
          shutterFlash={shutterFlash}
          inspectorSnapshot={inspectorSnapshot}
          onInspectorDrag={(dx, dy) => {
            evidenceInspectorRef.current?.dragRotate(dx, dy);
            if (evidenceInspectorRef.current) {
              setInspectorSnapshot(evidenceInspectorRef.current.getSnapshot());
            }
          }}
          onInspectorZoom={(delta) => {
            evidenceInspectorRef.current?.zoomBy(delta);
            if (evidenceInspectorRef.current) {
              setInspectorSnapshot(evidenceInspectorRef.current.getSnapshot());
            }
          }}
          onInspectorFlip={() => {
            evidenceInspectorRef.current?.flipToBackOrUnderside();
            triggerHaptic('select');
            soundFx.playUiClick();
          }}
          onInspectorPinToCorkboard={() => {
            const item = evidenceInspectorRef.current?.getCurrentItem();
            if (item && corkboardRef.current) {
              const pinned = corkboardRef.current.pinEvidence({
                id: `pin_${item.id}`,
                title: item.title,
                subtitle: item.subtitle,
                category: item.kind === 'polaroid_photo' ? 'photo' : 'dossier',
                backNote: item.backNote,
              });
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
              if (isMultiplayer) {
                netClientRef.current?.sendCorkboardPin({
                  pinId: pinned.id,
                  title: pinned.title,
                  subtitle: pinned.subtitle,
                  category:
                    pinned.category === 'note' ? 'dossier' : pinned.category,
                  backNote: pinned.backNote,
                  u: pinned.u,
                  vCoord: pinned.v,
                });
              }
              showToast(`Pinned "${item.title}" to 3D South Wall Corkboard.`);
            }
          }}
          onInspectorShowToSquad={() => {
            const item = evidenceInspectorRef.current?.getCurrentItem();
            if (item) {
              showToast(`Shared "${item.title}" with Bureau 13 Detective Squad.`);
            }
          }}
          cameraState={cameraState}
          onCameraZoomChange={(z) => {
            cameraInstrumentRef.current?.setZoom(z);
            if (cameraInstrumentRef.current) {
              setCameraState(cameraInstrumentRef.current.getState());
            }
          }}
          onCameraCapture={handleCaptureCameraPhoto}
          corkboardSnapshot={corkboardSnapshot}
          onCorkboardBeginMovePin={(pinId) => {
            corkboardRef.current?.beginMovePin(pinId);
          }}
          onCorkboardMovePin={(pinId, u, v) => {
            corkboardRef.current?.movePin(pinId, u, v);
            if (corkboardRef.current) {
              const snap = corkboardRef.current.getSnapshot();
              setCorkboardSnapshot(snap);
              if (isMultiplayer) {
                const moved = snap.pins.find((p) => p.id === pinId);
                if (moved) {
                  netClientRef.current?.sendCorkboardPin({
                    pinId: moved.id,
                    u: moved.u,
                    vCoord: moved.v,
                  });
                }
              }
            }
          }}
          onCorkboardCommitMovePin={() => {
            corkboardRef.current?.commitMovePin();
            if (corkboardRef.current) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
            }
          }}
          onCorkboardSelectPinForString={(pinId) => {
            const created =
              corkboardRef.current?.selectPinForString(pinId) ?? null;
            if (corkboardRef.current) {
              if (created && !isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
            }
            if (created) {
              if (isMultiplayer) {
                netClientRef.current?.sendCorkboardLink({
                  action: 'add',
                  linkId: created.id,
                  fromPinId: created.fromPinId,
                  toPinId: created.toPinId,
                  tag: created.tag,
                });
              }
              audioEngineRef.current?.playRedStringSnap();
              if (created.verifiedStoryConnection) {
                audioEngineRef.current?.playStoryConnectionPulse();
                showToast(`Verified Lead Connected: ${created.tag}`);
              }
              triggerHaptic('success');
              soundFx.playUiClick();
            } else {
              soundFx.playUiClick();
            }
          }}
          onCorkboardLinkPins={(fromPinId, toPinId) => {
            const created =
              corkboardRef.current?.linkPins(fromPinId, toPinId) ?? null;
            if (corkboardRef.current) {
              corkboardRef.current.clearPinSelection();
              if (created && !isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
            }
            if (created) {
              if (isMultiplayer) {
                netClientRef.current?.sendCorkboardLink({
                  action: 'add',
                  linkId: created.id,
                  fromPinId: created.fromPinId,
                  toPinId: created.toPinId,
                  tag: created.tag,
                });
              }
              audioEngineRef.current?.playRedStringSnap();
              if (created.verifiedStoryConnection) {
                audioEngineRef.current?.playStoryConnectionPulse();
                showToast(`Verified Lead Connected: ${created.tag}`);
              }
              triggerHaptic('success');
              soundFx.playUiClick();
            }
            return created;
          }}
          onCorkboardUnlink={(linkId) => {
            const existing = corkboardRef.current
              ?.getSnapshot()
              .links.find((l) => l.id === linkId);
            corkboardRef.current?.unlinkPins(linkId);
            if (corkboardRef.current) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
            }
            if (isMultiplayer && existing) {
              netClientRef.current?.sendCorkboardLink({
                action: 'remove',
                linkId: existing.id,
                fromPinId: existing.fromPinId,
                toPinId: existing.toPinId,
              });
            }
            audioEngineRef.current?.playRedStringSnap();
            soundFx.playUiClick();
          }}
          onCorkboardUpdateLinkTag={(linkId, tag) => {
            const updated = corkboardRef.current?.updateLinkTag(linkId, tag);
            if (corkboardRef.current) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
            }
            if (updated && isMultiplayer) {
              netClientRef.current?.sendCorkboardLink({
                action: 'update',
                linkId: updated.id,
                fromPinId: updated.fromPinId,
                toPinId: updated.toPinId,
                tag: updated.tag,
              });
            }
            soundFx.playUiClick();
          }}
          onCorkboardAddStickyNote={() => {
            const created = corkboardRef.current?.addStickyNote() ?? null;
            if (created && corkboardRef.current) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
              if (isMultiplayer) {
                netClientRef.current?.sendCorkboardPin({
                  action: 'upsert',
                  pinId: created.id,
                  title: created.title,
                  subtitle: created.subtitle,
                  description: created.description,
                  category: 'note',
                  backNote: created.backNote,
                  flag: created.flag,
                  u: created.u,
                  vCoord: created.v,
                });
              }
              audioEngineRef.current?.playThumbtackPinThud();
              triggerHaptic('select');
              soundFx.playUiClick();
            }
            return created;
          }}
          onCorkboardUpdatePin={(
            pinId,
            patch: {
              readonly title?: string;
              readonly subtitle?: string;
              readonly description?: string;
              readonly backNote?: string;
              readonly flag?: CorkboardPinFlag;
            }
          ) => {
            const updated = corkboardRef.current?.updatePin(pinId, patch);
            if (corkboardRef.current) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
            }
            if (updated && isMultiplayer) {
              netClientRef.current?.sendCorkboardPin({
                action: 'upsert',
                pinId: updated.id,
                title: updated.title,
                subtitle: updated.subtitle,
                description: updated.description,
                category: updated.category,
                backNote: updated.backNote,
                flag: updated.flag,
                u: updated.u,
                vCoord: updated.v,
              });
            }
          }}
          onCorkboardRemovePin={(pinId, options) => {
            const removed =
              corkboardRef.current?.removePin(pinId, options) ?? false;
            if (removed && corkboardRef.current) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
              if (isMultiplayer) {
                netClientRef.current?.sendCorkboardPin({
                  action: options?.mode === 'unpin' ? 'unpin' : 'remove',
                  pinId,
                });
              }
              audioEngineRef.current?.playCardRemoveRustle();
              triggerHaptic('select');
              soundFx.playUiClick();
            }
          }}
          onCorkboardRestorePin={(pinId) => {
            const restored =
              corkboardRef.current?.restoreUnpinnedPin(pinId) ?? null;
            if (restored && corkboardRef.current) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
              if (isMultiplayer) {
                netClientRef.current?.sendCorkboardPin({
                  action: 'restore',
                  pinId: restored.id,
                });
              }
              audioEngineRef.current?.playThumbtackPinThud();
              triggerHaptic('select');
              soundFx.playUiClick();
              showToast(`Re-pinned Exhibit: ${restored.title}`);
            }
          }}
          onCorkboardInspectPin3D={(pin: CorkboardPin) => {
            if (!evidenceInspectorRef.current) return;
            evidenceInspectorRef.current.open({
              id: pin.id,
              kind: 'polaroid_photo',
              title: pin.title,
              subtitle: pin.subtitle,
              description: pin.description,
              frontCaption: pin.description ?? pin.subtitle,
              backNote:
                pin.backNote ||
                'Catalogued on Bureau 13 South Wall Investigation Board.',
              capturedAtLabel: pin.capturedAtLabel,
              locationLabel: pin.locationId,
              subjectTag: pin.subjectTag,
              capturedBy: pin.capturedBy,
              customFrontDataUrl: pin.dataUrl,
            });
            setInspectorSnapshot(evidenceInspectorRef.current.getSnapshot());
            switchInstrument('evidence_inspector');
          }}
          onCorkboardUndo={() => {
            if (corkboardRef.current?.undo()) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              } else {
                netClientRef.current?.sendCorkboardPin({
                  action: 'undo',
                  pinId: '_board_history_',
                });
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
              soundFx.playUiClick();
            }
          }}
          onCorkboardRedo={() => {
            if (corkboardRef.current?.redo()) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              } else {
                netClientRef.current?.sendCorkboardPin({
                  action: 'redo',
                  pinId: '_board_history_',
                });
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
              soundFx.playUiClick();
            }
          }}
          onCorkboardEvaluateReconstruction={(
            answers: Partial<Record<FinalReconstructionSlotId, string>>
          ) => {
            if (isMultiplayer) {
              netClientRef.current?.sendFinalAccuse(
                mapSlotAnswersToServerPins(answers)
              );
              triggerHaptic('select');
              soundFx.playUiClick();
              return {
                solvedCount: 0,
                totalSlots: 5,
                allCorrect: false,
                slotResults: {
                  the_killer: false,
                  body_in_locker_7: false,
                  real_crash_hour: false,
                  hidden_5th_conspirator: false,
                  killers_location: false,
                },
                verdictSummary:
                  'Transmitted 5-pin accusation to Bureau 13 Headquarters server for sealed verification...',
              };
            }
            const res = corkboardRef.current!.evaluateFinalReconstruction(
              answers
            );
            if (res.allCorrect) {
              boardSolvedRef.current = true;
            }
            directorRef.current?.submitFinalReconstructionLockIn({
              allCorrect: res.allCorrect,
              solvedCount: res.solvedCount,
              totalSlots: res.totalSlots,
              summary: res.verdictSummary,
            });
            triggerHaptic(res.allCorrect ? 'success' : 'select');
            soundFx.playUiClick();
            return res;
          }}
          darkroomInstrument={darkroomRef.current}
          darkroomSnapshot={darkroomSnapshot}
          onDarkroomSelectNegative={(id: DarkroomNegativeId) => {
            darkroomRef.current?.selectNegative(id);
            if (darkroomRef.current) {
              setDarkroomSnapshot(darkroomRef.current.getSnapshot());
            }
          }}
          onDarkroomDip={() => {
            darkroomRef.current?.dipInDeveloperTray();
            if (darkroomRef.current) {
              setDarkroomSnapshot(darkroomRef.current.getSnapshot());
            }
            triggerHaptic('select');
            soundFx.playUiClick();
          }}
          onDarkroomPinDevelopedPrint={(negativeId: DarkroomNegativeId) => {
            const dr = darkroomRef.current;
            const board = corkboardRef.current;
            if (!dr || !board) return;
            const snap = dr.getSnapshot();
            const neg = snap.negatives.find((n) => n.id === negativeId);
            if (!neg) return;
            const fullDataUrl = dr.exportDevelopedDataUrl(640, 480) ?? undefined;
            const syncDataUrl = dr.exportDevelopedDataUrl(480, 360) ?? undefined;
            const modeTag = snap.settings.negativeInvert
              ? 'Inverted'
              : snap.settings.uvLampOn
                ? 'UV Enhanced'
                : 'Silver-Gelatin';
            const pinned = board.pinEvidence({
              id: `darkroom_print_${neg.id}_${Date.now()}`,
              title: `${neg.label} (${modeTag})`,
              subtitle: `Darkroom Print · ${neg.subtitle}`,
              description: `Developed in Bureau 13 Crimson Darkroom (${modeTag}, ${snap.settings.exposure >= 0 ? '+' : ''}${snap.settings.exposure.toFixed(1)} EV, ${snap.settings.contrast.toFixed(1)}x contrast).`,
              category: 'darkroom',
              dataUrl: fullDataUrl,
              syncDataUrl,
              backNote:
                snap.activeFindingSummary ??
                `Enlarger print from ${neg.label} · ${modeTag}.`,
              capturedAtLabel: nightClock.clockLabel,
              locationId: 'bureau_hq',
              subjectTag: 'darkroom_print',
            });
            if (!isMultiplayer) {
              board.saveToStorage();
            }
            setCorkboardSnapshot(board.getSnapshot());
            if (isMultiplayer) {
              netClientRef.current?.sendCorkboardPin({
                pinId: pinned.id,
                title: pinned.title,
                subtitle: pinned.subtitle,
                description: pinned.description,
                category: 'darkroom',
                backNote: pinned.backNote,
                dataUrl: syncDataUrl,
                locationId: 'bureau_hq',
                subjectTag: pinned.subjectTag,
                capturedAtLabel: pinned.capturedAtLabel,
                u: pinned.u,
                vCoord: pinned.v,
              });
            }
            triggerHaptic('success');
            soundFx.playUiClick();
            showToast(`Developed Print Pinned: ${pinned.title}`);
          }}
          onDarkroomResetToneAndOptics={() => {
            darkroomRef.current?.resetToneAndOptics();
            if (darkroomRef.current) {
              setDarkroomSnapshot(darkroomRef.current.getSnapshot());
            }
            triggerHaptic('select');
            soundFx.playUiClick();
          }}
          onDarkroomSettingsChange={(patch) => {
            darkroomRef.current?.updateSettings(patch);
            if (darkroomRef.current) {
              setDarkroomSnapshot(darkroomRef.current.getSnapshot());
            }
            if (
              typeof patch.negativeInvert === 'boolean' ||
              typeof patch.uvLampOn === 'boolean' ||
              typeof patch.protractorOn === 'boolean'
            ) {
              triggerHaptic('select');
              soundFx.playUiClick();
            }
          }}
          audioInstrument={audioDeckRef.current}
          audioSnapshot={audioSnapshot}
          onAudioTogglePlay={() => {
            audioDeckRef.current?.togglePlayback();
            if (audioDeckRef.current) {
              setAudioSnapshot(audioDeckRef.current.getSnapshot());
            }
          }}
          onAudioScrub={(sec) => {
            audioDeckRef.current?.scrubTo(sec);
            if (audioDeckRef.current) {
              setAudioSnapshot(audioDeckRef.current.getSnapshot());
            }
          }}
          onAudioFilterChange={(patch: {
            readonly mode?: AudioFilterMode;
            readonly cutoffHz?: number;
            readonly qFactor?: number;
          }) => {
            audioDeckRef.current?.setFilter(patch);
            if (audioDeckRef.current) {
              setAudioSnapshot(audioDeckRef.current.getSnapshot());
            }
          }}
          onAudioSyncBellMarker={(sec) => {
            audioDeckRef.current?.setRecordingBellMarker(sec);
            if (audioDeckRef.current) {
              setAudioSnapshot(audioDeckRef.current.getSnapshot());
            }
          }}
          phoneSnapshot={phoneSnapshot}
          onPhoneAnswerLine2={() => {
            phoneRef.current?.answerRedLine2();
            if (phoneRef.current) {
              setPhoneSnapshot(phoneRef.current.getSnapshot());
            }
            directorRef.current?.recordLine2JobAccepted();
            if (isMultiplayer) {
              netClientRef.current?.sendPhoneCall('answer_line_2');
            }
            triggerHaptic('select');
            soundFx.playUiClick();
          }}
          onPhoneDialDigit={(d) => {
            phoneRef.current?.dialDigit(d);
            if (phoneRef.current) {
              setPhoneSnapshot(phoneRef.current.getSnapshot());
            }
            soundFx.playUiClick();
          }}
          onPhoneRequestAdvance={() => {
            phoneRef.current?.requestExpenseAdvance();
            if (phoneRef.current) {
              setPhoneSnapshot(phoneRef.current.getSnapshot());
            }
            directorRef.current?.recordSubbaRaoLeadCall();
            if (isMultiplayer) {
              netClientRef.current?.sendPhoneCall('answer_line_2');
            }
            triggerHaptic('success');
            soundFx.playUiClick();
          }}
          onPhoneHangUp={() => {
            phoneRef.current?.hangUp();
            if (phoneRef.current) {
              setPhoneSnapshot(phoneRef.current.getSnapshot());
            }
            soundFx.playUiClick();
          }}
          archiveTerminal={archiveRef.current}
          archiveRevision={archiveRevision}
          onArchiveQueryChange={(q) => {
            archiveRef.current.setQuery(q);
            setArchiveRevision((r) => r + 1);
          }}
          onArchiveCategoryChange={(cat: ArchiveRecordCategory) => {
            archiveRef.current.setCategory(cat);
            setArchiveRevision((r) => r + 1);
          }}
          onArchiveSelectRecord={(code) => {
            archiveRef.current.selectRecord(code);
            setArchiveRevision((r) => r + 1);
          }}
          onArchivePinRecord={(rec: ArchiveRegistryRecord) => {
            const pinned = corkboardRef.current?.pinEvidence({
              id: `pin_archive_${rec.code}`,
              title: `${rec.code} · ${rec.title.split('—')[0]!.trim()}`,
              subtitle: rec.statusTag,
              category: 'registry',
              backNote: rec.summary,
            });
            if (corkboardRef.current) {
              if (!isMultiplayer) {
                corkboardRef.current.saveToStorage();
              }
              setCorkboardSnapshot(corkboardRef.current.getSnapshot());
            }
            if (isMultiplayer && pinned) {
              netClientRef.current?.sendCorkboardPin({
                pinId: pinned.id,
                title: pinned.title,
                subtitle: pinned.subtitle,
                category:
                  pinned.category === 'note' ? 'dossier' : pinned.category,
                backNote: pinned.backNote,
                u: pinned.u,
                vCoord: pinned.v,
              });
            }
            showToast(`Pinned Registry File ${rec.code} to 3D Corkboard.`);
            triggerHaptic('success');
            soundFx.playUiClick();
          }}
          onClose={() => switchInstrument('none')}
        />
      ) : null}

      {/* Phase 7 Dual Ending Sequence (`CASE ARCHIVED` vs `CASE CLOSED — UNSOLVED`) */}
      {endingVerdict ? (
        <EndingSequence
          outcome={
            endingVerdict.solved || serverPhase === 'ENDING_SOLVED'
              ? 'ENDING_SOLVED'
              : 'ENDING_UNSOLVED'
          }
          verdict={endingVerdict}
          summary={buildSquadForensicSummary({
            solved: endingVerdict.solved,
            finalClockLabel: nightClock.clockLabel,
            minutesElapsed,
            cluesPinnedCount: corkboardSnapshot.pins.length,
            redStringsLinkedCount: corkboardSnapshot.links.length,
            subbaRaoCallsMade: directorSnapshot.subbaRaoCallsCount,
            witnessesLostCount: directorSnapshot.witnessesLostCount,
            solvedPinsCount: endingVerdict.solvedCount,
            totalPinsCount: endingVerdict.totalSlots,
            squadMembers: (
              bureauState?.players.map(
                (p): SquadDetectiveSummaryEntry => ({
                  playerId: p.playerId,
                  displayName: p.displayName,
                  role: p.role,
                  wardrobe: p.wardrobe,
                })
              ) ?? [
                {
                  playerId: selfPlayerId,
                  displayName: 'Lead Agent',
                  role: assignedRole ?? 'LEAD_INVESTIGATOR',
                  wardrobe:
                    wardrobeConfig ?? DEFAULT_DETECTIVE_WARDROBE_CONFIG,
                },
              ]
            ),
          })}
          reducedMotion={prefersReducedMotion()}
          minute0PhotoDataUrl={directorSnapshot.minute0PhotoDataUrl}
          darkroomGroupPolaroidDataUrl={darkroomGroupPolaroid}
          onAtmosphereChange={(mode, progress01) => {
            siteManagerRef.current
              ?.getActiveScene()
              ?.officeHandles?.setEndingAtmosphere(mode, progress01);
          }}
          onPlayAudioCue={(cue) => {
            const ae = audioEngineRef.current;
            if (!ae) return;
            if (cue === 'red_string_snap') ae.playRedStringSnap();
            else if (cue === 'police_sirens') ae.playDistantPoliceSirens();
            else if (cue === 'express_pass') ae.playExpressTrainPass();
            else if (cue === 'rotary_ring_once') ae.playRotaryRingOnce();
            else if (cue === 'shutter_click') ae.playCameraShutterClick();
            else if (cue === 'silence_4s') ae.triggerDreadSilence(4.0);
          }}
          onInspectRoom={() => setEndingVerdict(null)}
          onReturnToLobby={onExitBureau}
        />
      ) : null}

      {/* Quiet Corner 4:3 Captured Photograph Preview Toast */}
      {lastCapturedPhoto &&
      (activeInstrument === 'none' || activeInstrument === 'slr_camera') &&
      !dispatchMapOpen &&
      !endingVerdict ? (
        <div
          role="status"
          aria-label={`Captured photograph preview: ${lastCapturedPhoto.title}`}
          className="pointer-events-auto absolute bottom-24 right-[max(0.75rem,env(safe-area-inset-right))] z-30 w-56 sm:w-64"
        >
          <EvidenceCardMedia
            id={lastCapturedPhoto.id}
            title={lastCapturedPhoto.title}
            subtitle={lastCapturedPhoto.subtitle}
            category="photo"
            dataUrl={lastCapturedPhoto.dataUrl}
            capturedAtLabel={lastCapturedPhoto.capturedAtLabel}
            locationLabel={lastCapturedPhoto.locationLabel}
            subjectTag={lastCapturedPhoto.subjectTag}
            zoomLabel={`${lastCapturedPhoto.zoomLevel.toFixed(1)}x`}
            variant="toast"
            showCaption
            imageAriaLabel={`Inspect captured photo ${lastCapturedPhoto.title} in 3D`}
            onImageClick={() => {
              if (!evidenceInspectorRef.current) return;
              evidenceInspectorRef.current.open({
                id: lastCapturedPhoto.id,
                kind: 'polaroid_photo',
                title: lastCapturedPhoto.title,
                subtitle: lastCapturedPhoto.subtitle,
                description: lastCapturedPhoto.description,
                frontCaption: lastCapturedPhoto.description,
                backNote: lastCapturedPhoto.backNote,
                capturedAtLabel: lastCapturedPhoto.capturedAtLabel,
                locationLabel: lastCapturedPhoto.locationLabel,
                subjectTag: lastCapturedPhoto.subjectTag,
                capturedBy: lastCapturedPhoto.capturedBy,
                customFrontDataUrl: lastCapturedPhoto.dataUrl,
              });
              setInspectorSnapshot(evidenceInspectorRef.current.getSnapshot());
              setLastCapturedPhoto(null);
              switchInstrument('evidence_inspector');
            }}
          />
          <div className="mt-1.5 flex items-center justify-between gap-1.5 px-1">
            <button
              type="button"
              onClick={() => {
                setLastCapturedPhoto(null);
                switchInstrument('corkboard');
              }}
              className="text-[11px] font-mono text-[#D4A359] hover:text-[#EFECE6]"
            >
              Open on Board [3]
            </button>
            <button
              type="button"
              onClick={() => setLastCapturedPhoto(null)}
              className="text-[11px] font-mono text-[#9FB3A8] hover:text-[#EFECE6]"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {/* Field Clue / Diegetic Scare Event Card */}
      {inspectionNote && activeInstrument === 'none' && !dispatchMapOpen ? (
        <div
          className={`absolute inset-x-4 top-20 sm:left-auto sm:right-6 sm:w-[420px] z-20 rounded-[18px] bg-[#141417]/95 border p-4 text-[#EFECE6] shadow-2xl ${
            inspectionNote.isScareAlert
              ? 'border-[#9B1C1C]'
              : 'border-[#D4A359]/45'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div
                className={`text-[10px] font-mono uppercase tracking-widest ${
                  inspectionNote.isScareAlert
                    ? 'text-[#9B1C1C]'
                    : 'text-[#D4A359]'
                }`}
              >
                {inspectionNote.isScareAlert
                  ? 'Field Incident Alert'
                  : 'Forensic Exhibit Note'}
              </div>
              <h3 className="text-sm font-semibold tracking-[-0.02em] text-[#EFECE6] mt-0.5">
                {inspectionNote.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setInspectionNote(null)}
              className="min-h-[30px] px-2.5 rounded-[8px] bg-[#EFECE6]/10 hover:bg-[#EFECE6]/18 text-xs font-medium text-[#EFECE6]"
            >
              Close
            </button>
          </div>
          <p className="text-xs text-[#D8C7A8] leading-relaxed mt-2.5">
            {inspectionNote.detail}
          </p>
        </div>
      ) : null}

      {/* Engine Error Fallback */}
      {engineError ? (
        <div
          role="alert"
          className="absolute inset-x-6 top-24 z-30 rounded-[16px] bg-[#141417]/95 border border-[#9B1C1C] p-4 flex items-center gap-3 text-xs text-[#EFECE6]"
        >
          <ShieldAlert className="w-4 h-4 text-[#9B1C1C] shrink-0" />
          <span>{engineError}</span>
        </div>
      ) : null}

      {/* Bottom Controls Bar: Forensic Instrument Quick-Equip Dock + Ergonomic Movement Actions */}
      <div className="pointer-events-none absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] flex flex-wrap items-end justify-between gap-2.5 z-30">
        <div className="flex items-end gap-3">
          <div
            ref={thumbstickWrapRef}
            aria-hidden="true"
            style={{ opacity: 0 }}
            className="w-20 h-20 rounded-full bg-[#141417]/75 border border-[#EFECE6]/18 flex items-center justify-center transition-opacity duration-150 sm:hidden"
          >
            <div
              ref={thumbstickKnobRef}
              className="w-8 h-8 rounded-full bg-[#D4A359]/80 border border-[#EFECE6]/40"
            />
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 p-1.5 rounded-[14px] bg-[#141417]/90 border border-[#EFECE6]/12 shadow-lg">
            {toolDockItems.map((tool) => {
              const isOpen = activeInstrument === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => switchInstrument(isOpen ? 'none' : tool.id)}
                  aria-pressed={isOpen}
                  aria-label={`${tool.label} Instrument (${tool.keyHint})`}
                  className={`min-h-[44px] min-w-[44px] px-2.5 rounded-[10px] border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    isOpen
                      ? 'bg-[#D4A359] border-[#D4A359] text-[#09090B] font-semibold'
                      : 'bg-[#09090B]/65 border-[#EFECE6]/12 text-[#EFECE6]/85 hover:border-[#D4A359]/55'
                  }`}
                >
                  {tool.icon}
                  <span className="hidden sm:inline">{tool.label}</span>
                  <span className="font-mono text-[10px] opacity-70">
                    [{tool.keyHint}]
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* >= 44px Ergonomic Walking & Interact Buttons */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!playerRef.current) return;
              const next = playerRef.current.toggleCrouch();
              setCrouched(next);
              triggerHaptic('select');
              soundFx.playUiClick();
            }}
            aria-pressed={crouched}
            aria-label="Toggle Crouch (C)"
            className={`min-w-[44px] min-h-[44px] px-3 rounded-[12px] border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors shadow-md ${
              crouched
                ? 'bg-[#D4A359]/25 border-[#D4A359] text-[#EFECE6]'
                : 'bg-[#141417]/90 border-[#EFECE6]/14 text-[#EFECE6]/85 hover:bg-[#141417]'
            }`}
          >
            <Eye className="w-4 h-4" strokeWidth={1.75} />
            <span className="hidden lg:inline">Crouch [C]</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!flashlightRef.current) return;
              const next = flashlightRef.current.toggle();
              setFlashlightOn(next);
              triggerHaptic('select');
              soundFx.playUiClick();
            }}
            aria-pressed={flashlightOn}
            aria-label="Toggle Volumetric Flashlight (F)"
            className={`min-w-[44px] min-h-[44px] px-3 rounded-[12px] border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors shadow-md ${
              flashlightOn
                ? 'bg-[#D4A359]/25 border-[#D4A359] text-[#EFECE6]'
                : 'bg-[#141417]/90 border-[#EFECE6]/14 text-[#EFECE6]/85 hover:bg-[#141417]'
            }`}
          >
            <Flashlight className="w-4 h-4" strokeWidth={1.75} />
            <span className="hidden lg:inline">Light [F]</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!playerRef.current) return;
              const next = playerRef.current.toggleViewMode();
              setViewMode(next);
              triggerHaptic('select');
              soundFx.playUiClick();
            }}
            aria-label="Toggle First-Person or Third-Person Camera (V)"
            className={`min-w-[44px] min-h-[44px] px-3 rounded-[12px] border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors shadow-md ${
              viewMode === 'third_person'
                ? 'bg-[#9FB3A8]/25 border-[#9FB3A8] text-[#EFECE6]'
                : 'bg-[#141417]/90 border-[#EFECE6]/14 text-[#EFECE6]/85 hover:bg-[#141417]'
            }`}
          >
            <Camera className="w-4 h-4" strokeWidth={1.75} />
            <span className="hidden lg:inline">
              {viewMode === 'first_person' ? '1P [V]' : '3P [V]'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const hit = interactionRef.current?.triggerInteract();
              if (!hit) {
                triggerHaptic('select');
                soundFx.playUiClick();
              }
            }}
            aria-label="Interact with targeted forensic exhibit (E)"
            className="min-w-[44px] min-h-[44px] px-3.5 rounded-[12px] bg-[#D4A359] text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-md active:scale-[0.97] transition-transform"
          >
            <Hand className="w-4 h-4" strokeWidth={1.9} />
            <span>{pointerLocked ? 'Interact [E]' : 'Interact [E]'}</span>
          </button>
        </div>
      </div>
    </section>
  );
};

export default BureauGame;
