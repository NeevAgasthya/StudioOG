import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DetectiveWardrobeConfig } from '../../../../shared/protocol.ts';
import type { AvatarAnimator } from '../../characters/AvatarAnimator.ts';
import type { DetectiveAvatar } from '../../characters/DetectiveAvatar.ts';
import { applyBakedVertexAO } from '../../engine/ProceduralMaterials.ts';

export type BureauLocationId =
  | 'bureau_hq'
  | 'signal_cabin_4'
  | 'mortuary_annex'
  | 'quarters_14b'
  | 'parcel_godown';

export interface BureauSiteExpectedClue {
  readonly id: string;
  readonly label: string;
}

export interface BureauDispatchSiteInfo {
  readonly id: BureauLocationId;
  readonly name: string;
  readonly shortLabel: string;
  readonly district: string;
  readonly travelMinutes: number;
  readonly actLabel: string;
  readonly mapU: number; // 0..1 on Secunderabad Dispatch Map
  readonly mapV: number; // 0..1 on Secunderabad Dispatch Map
  readonly summary: string;
  readonly expectedClues: readonly BureauSiteExpectedClue[];
}

export const BUREAU_DISPATCH_SITES: readonly BureauDispatchSiteInfo[] = [
  {
    id: 'bureau_hq',
    name: 'Bureau 13 HQ · Room 13',
    shortLabel: 'Room 13 HQ',
    district: 'Overlooking Railway Yard 4',
    travelMinutes: 12,
    actLabel: 'HQ',
    mapU: 0.48,
    mapV: 0.52,
    summary:
      'Agency headquarters with South Wall Corkboard, Crimson Darkroom, Reel-to-Reel Deck, Rotary Line 2, and Archivist CRT.',
    expectedClues: [
      { id: 'minute0_tea_stall', label: 'Minute-0 Tea-Stall Watcher Photo' },
      { id: 'pin_audio_018s_delay', label: '0.18s Crossing-Bell Echo Delay' },
      { id: 'pin_roll_09_canister', label: 'Hidden Roll #09 Under Dusty Box' },
      { id: 'pin_darkroom_roll09_bribe', label: 'Roll #09 Inverted Daylight Bribe' },
    ],
  },
  {
    id: 'signal_cabin_4',
    name: 'Signal Cabin 4 & Rainy Tracks',
    shortLabel: 'Signal Cabin 4',
    district: 'Secunderabad Yard 4 · Track 4',
    travelMinutes: 14,
    actLabel: 'Site 1',
    mapU: 0.24,
    mapV: 0.3,
    summary:
      'Elevated brick track-switch tower overlooking 24m of monsoon-slick rails and a manual iron crossing gate.',
    expectedClues: [
      { id: 'site1_signal_logbook_1142am', label: '1997 Signal Logbook (11:42 AM)' },
      { id: 'site1_police_polaroid_shadow', label: 'Police Polaroid #14 (West Shadow)' },
      { id: 'site1_watcher_rail_polaroid', label: 'Wet Polaroid of Room 13 Window' },
    ],
  },
  {
    id: 'mortuary_annex',
    name: 'Gandhi Hospital Old Mortuary Annex',
    shortLabel: 'Mortuary Annex',
    district: 'Musheerabad Wing · Ward C',
    travelMinutes: 16,
    actLabel: 'Site 2',
    mapU: 0.74,
    mapV: 0.28,
    summary:
      'Cold pale-green tiled corridor with 12 steel body lockers (#01–#12), flickering fluorescent ballast, and night clerk Narsing.',
    expectedClues: [
      { id: 'site2_mortuary_register_3deaths', label: '1997–2004 Mortuary Register' },
      { id: 'site2_locker07_size7_chappal', label: 'Locker #07 Size 7 Rubber Chappal' },
    ],
  },
  {
    id: 'quarters_14b',
    name: "Keshav's Abandoned Quarters 14B",
    shortLabel: 'Quarters 14B',
    district: 'Lallaguda Railway Colony',
    travelMinutes: 15,
    actLabel: 'Site 3',
    mapU: 0.28,
    mapV: 0.74,
    summary:
      'Pitch-black railway flat draped in 24 swaying 35mm film-strip curtains, 1997 derailment clippings, and missing Roll #09.',
    expectedClues: [
      { id: 'site3_coach_s3_clippings', label: '1997 Coach S-3 Wall Clippings' },
      { id: 'site3_five_portraits_bleached', label: '5 Conspirator Portraits (5th Bleached)' },
      { id: 'site3_missing_canister_09', label: 'Missing Roll #09 Canister Slot' },
      { id: 'site3_wet_negative_corkboard_vent', label: 'Overhead Ceiling-Vent Negative' },
    ],
  },
  {
    id: 'parcel_godown',
    name: 'Platform 6 Abandoned Parcel Godown',
    shortLabel: 'Parcel Godown',
    district: 'Secunderabad Junction · Act III',
    travelMinutes: 18,
    actLabel: 'Site 4 · Act III',
    mapU: 0.78,
    mapV: 0.72,
    summary:
      'Cavernous corrugated-tin freight warehouse where Inspector Pratap is bound beneath a 04:10 AM shutter-timer rig.',
    expectedClues: [
      { id: 'site4_pratap_confession_roll09', label: "Pratap's Roll #09 Confession" },
    ],
  },
];

export function getDispatchSiteInfo(
  id: BureauLocationId
): BureauDispatchSiteInfo {
  return (
    BUREAU_DISPATCH_SITES.find((s) => s.id === id) ?? BUREAU_DISPATCH_SITES[0]!
  );
}

export interface BureauSiteClueProgress {
  readonly collectedCount: number;
  readonly totalCount: number;
  readonly uncollectedCount: number;
  readonly allCollected: boolean;
}

export function getSiteClueProgress(
  locationId: BureauLocationId,
  discoveredClueIds: ReadonlySet<string>
): BureauSiteClueProgress {
  const site = getDispatchSiteInfo(locationId);
  const totalCount = site.expectedClues.length;
  let collectedCount = 0;
  for (const clue of site.expectedClues) {
    if (
      discoveredClueIds.has(clue.id) ||
      (clue.id === 'minute0_tea_stall' &&
        Array.from(discoveredClueIds).some((id) =>
          id.includes('minute0') || id.includes('tea_stall')
        ))
    ) {
      collectedCount += 1;
    }
  }
  const uncollectedCount = Math.max(0, totalCount - collectedCount);
  return {
    collectedCount,
    totalCount,
    uncollectedCount,
    allCollected: totalCount > 0 && uncollectedCount === 0,
  };
}

/**
 * Formats the live Bureau 13 narrative clock starting at 11:42 PM (`0 min elapsed`)
 * and counting toward the 04:10 AM Express deadline (`268 min total`).
 */
export const BUREAU_DEADLINE_TOTAL_MINUTES = 268; // 11:42 PM -> 04:10 AM

export function formatBureauNightClock(minutesElapsed: number): {
  readonly clockLabel: string;
  readonly minutesRemaining: number;
  readonly isCritical: boolean;
} {
  const clamped = Math.max(
    0,
    Math.min(BUREAU_DEADLINE_TOTAL_MINUTES, Math.round(minutesElapsed))
  );
  // Start at 23:42 (1422 minutes past midnight)
  const totalMins = (23 * 60 + 42 + clamped) % (24 * 60);
  const hour24 = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const clockLabel = `${String(hour12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${suffix}`;
  const minutesRemaining = Math.max(0, BUREAU_DEADLINE_TOTAL_MINUTES - clamped);
  return {
    clockLabel,
    minutesRemaining,
    isCritical: minutesRemaining <= 35,
  };
}

export interface BureauFieldSiteUpdateContext {
  readonly playerPosition: readonly [number, number, number];
  readonly flashlightEnabled: boolean;
  readonly flashlightOrigin: readonly [number, number, number];
  readonly flashlightDirection: readonly [number, number, number];
  readonly reducedMotion: boolean;
}

export interface BureauFieldSiteDiscovery {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly category: 'photo' | 'dossier' | 'audio' | 'registry' | 'darkroom';
  readonly backNote: string;
  readonly dataUrl?: string;
}

export interface BureauFieldSiteCallbacks {
  readonly wardrobeConfig?: DetectiveWardrobeConfig;
  readonly availableRupees?: () => number;
  readonly onSpendRupees?: (amount: number) => boolean;
  readonly isBoardSolved?: () => boolean;
  readonly onInspectItem?: (title: string, detail: string) => void;
  readonly onDiscovery?: (discovery: BureauFieldSiteDiscovery) => void;
  readonly onScareEvent?: (headline: string, detail: string) => void;
  readonly onReturnToDispatch?: () => void;
}

export interface BureauFieldSiteHandles {
  readonly siteId: BureauLocationId;
  readonly roomRoot: THREE.Group;
  readonly playerAvatarMesh: THREE.Group;
  readonly detectiveAvatar: DetectiveAvatar;
  readonly detectiveAnimator: AvatarAnimator;
  readonly interactableObjects: readonly THREE.Object3D[];
  readonly spawnPoint: readonly [number, number, number];
  readonly update: (dtSec: number, ctx: BureauFieldSiteUpdateContext) => void;
  readonly dispose: () => void;
}

/**
 * Shared non-indexed BufferGeometry transformer + vertex AO baker for zero-seam static batching.
 */
export function prepareSiteMergedPart(
  rawGeo: THREE.BufferGeometry,
  transform: {
    readonly pos?: readonly [number, number, number];
    readonly rot?: readonly [number, number, number];
    readonly scale?: readonly [number, number, number];
  },
  aoOptions?: {
    readonly floorY?: number;
    readonly ceilingY?: number;
    readonly roomHalfWidth?: number;
    readonly roomHalfDepth?: number;
    readonly minCreaseFactor?: number;
  }
): THREE.BufferGeometry {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  if (transform.scale) {
    geo.scale(transform.scale[0], transform.scale[1], transform.scale[2]);
  }
  if (transform.rot) {
    if (transform.rot[0]) geo.rotateX(transform.rot[0]);
    if (transform.rot[1]) geo.rotateY(transform.rot[1]);
    if (transform.rot[2]) geo.rotateZ(transform.rot[2]);
  }
  if (transform.pos) {
    geo.translate(transform.pos[0], transform.pos[1], transform.pos[2]);
  }

  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  if (!geo.getAttribute('uv')) {
    const count = geo.getAttribute('position').count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }

  applyBakedVertexAO(geo, aoOptions);
  return geo;
}

export function mergeSiteParts(
  name: string,
  parts: THREE.BufferGeometry[],
  material: THREE.Material,
  options?: { readonly castShadow?: boolean; readonly receiveShadow?: boolean }
): THREE.Mesh {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error(`Failed to merge site geometry batch: ${name}`);
  }
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = options?.castShadow ?? false;
  mesh.receiveShadow = options?.receiveShadow ?? true;
  return mesh;
}

export type SiteExhibitTextureKind =
  | 'signal_logbook_torn'
  | 'signal_logbook_embossed'
  | 'signal_polaroid_avatars'
  | 'mortuary_locker_labels'
  | 'quarters_clippings'
  | 'quarters_five_portraits'
  | 'quarters_wet_negative_corkboard'
  | 'godown_timer_rig'
  | 'muddy_footprints_decal'
  | 'stenciled_freight_crate'
  | 'mortuary_ward_signage'
  | 'railway_milepost_sign';

/**
 * Generates crisp procedural canvas textures for crime-scene exhibits, portraits,
 * embossed logbook pages, locker labels, stenciled freight crates, hospital ward signage,
 * and Polaroids (with deterministic Node/Vitest fallback).
 */
export function createSiteExhibitTexture(
  kind: SiteExhibitTextureKind,
  avatarLabel = 'DETECTIVE SQUAD'
): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) {
      const off = i * 4;
      data[off] = kind === 'muddy_footprints_decal' ? 42 : 190;
      data[off + 1] = kind === 'mortuary_locker_labels' ? 196 : 176;
      data[off + 2] = kind === 'quarters_wet_negative_corkboard' ? 140 : 152;
      data[off + 3] = kind === 'muddy_footprints_decal' ? 210 : 255;
    }
    const fallback = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (kind === 'signal_logbook_torn' || kind === 'signal_logbook_embossed') {
      ctx.fillStyle = '#D8C7A8';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = 'rgba(58,61,64,0.35)';
      ctx.lineWidth = 2;
      for (let y = 72; y < 480; y += 36) {
        ctx.beginPath();
        ctx.moveTo(28, y);
        ctx.lineTo(484, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 22px Georgia, serif';
      ctx.fillText('SCR SIGNAL CABIN 4 — LOGBOOK (1997)', 32, 48);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('[TOP PAGE TORN OUT — INDENTATION UNDERNEATH]', 32, 98);

      if (kind === 'signal_logbook_embossed') {
        ctx.fillStyle = '#2B251E';
        ctx.font = 'bold 21px monospace';
        ctx.fillText('OCT 14, 1997 — 11:42 AM', 36, 174);
        ctx.fillText('PRIVATE CARGO RAKE', 36, 218);
        ctx.fillText('DIVERTED TO TRACK 4', 36, 262);
        ctx.fillStyle = '#9B1C1C';
        ctx.fillText('ORDER SIGNED: INSP. PRATAP', 36, 334);
      } else {
        ctx.fillStyle = 'rgba(43, 37, 30, 0.14)';
        ctx.font = '20px monospace';
        ctx.fillText('...1997... 11:42... TRACK 4...', 36, 174);
        ctx.fillStyle = '#5A4A36';
        ctx.font = '15px monospace';
        ctx.fillText('TIP: SHINE 3D FLASHLIGHT AT LOW ANGLE (<25°)', 36, 420);
      }
    } else if (kind === 'signal_polaroid_avatars') {
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = '#121518';
      ctx.fillRect(36, 36, 440, 356);
      // Warm sodium glow in Signal Cabin upper window with detective silhouettes
      ctx.fillStyle = '#D4A359';
      ctx.fillRect(104, 112, 304, 152);
      ctx.fillStyle = '#141417';
      ctx.beginPath();
      ctx.arc(216, 176, 26, 0, Math.PI * 2);
      ctx.arc(294, 180, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(184, 204, 64, 60);
      ctx.fillRect(266, 204, 58, 60);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(`TAKEN 8s AGO · ${avatarLabel.slice(0, 20)}`, 40, 446);
      ctx.font = '15px monospace';
      ctx.fillStyle = '#9B1C1C';
      ctx.fillText('SIGNAL CABIN 4 WINDOW — WET RAIL', 40, 478);
    } else if (kind === 'mortuary_locker_labels') {
      ctx.fillStyle = '#73827D';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = '#1E2422';
      ctx.lineWidth = 6;
      for (let col = 0; col < 6; col++) {
        for (let row = 0; row < 2; row++) {
          const num = row * 6 + col + 1;
          const x = col * (512 / 6);
          const y = row * 256;
          ctx.strokeRect(x + 4, y + 4, 512 / 6 - 8, 248);
          ctx.fillStyle = num === 7 ? '#9B1C1C' : '#EFECE6';
          ctx.font = 'bold 26px monospace';
          ctx.fillText(`#${String(num).padStart(2, '0')}`, x + 16, y + 54);
        }
      }
    } else if (kind === 'quarters_clippings') {
      ctx.fillStyle = '#C9B99B';
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 28px Georgia, serif';
      ctx.fillText('DECCAN CHRONICLE · OCT 1997', 30, 58);
      ctx.fillRect(28, 74, 456, 4);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 24px Georgia, serif';
      ctx.fillText('YARD 4 EXPRESS DERAILMENT', 30, 122);
      ctx.fillStyle = '#141417';
      ctx.font = '19px monospace';
      ctx.fillText('COACH S-3 CRUSHED AT TRACK 4', 30, 174);
      ctx.fillText('14 DEAD — KESHAV RAO FAMILY', 30, 214);
      ctx.fillText('WIFE & 8-YR-OLD SON LOST', 30, 254);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('WHO DIVERTED THE CARGO RAKE?', 30, 344);
    } else if (kind === 'quarters_five_portraits') {
      ctx.fillStyle = '#141417';
      ctx.fillRect(0, 0, 512, 512);
      const names = ['VENKAT', 'REKHA', 'SURESH', 'PRATAP', '?????'];
      for (let i = 0; i < 5; i++) {
        const x = 14 + i * 98;
        ctx.fillStyle = i === 4 ? '#F8F7F4' : '#D8C7A8';
        ctx.fillRect(x, 86, 86, 260);
        if (i < 4) {
          ctx.fillStyle = '#2A2C2E';
          ctx.beginPath();
          ctx.arc(x + 43, 168, 22, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(x + 18, 198, 50, 74);
        }
        if (i < 3) {
          // Crossed out in oxblood red grease pencil
          ctx.strokeStyle = '#9B1C1C';
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(x + 8, 96);
          ctx.lineTo(x + 78, 332);
          ctx.moveTo(x + 78, 96);
          ctx.lineTo(x + 8, 332);
          ctx.stroke();
        }
        ctx.fillStyle = i === 4 ? '#9B1C1C' : '#EFECE6';
        ctx.font = 'bold 14px monospace';
        ctx.fillText(names[i]!, x + 8, 384);
      }
      ctx.fillStyle = '#D4A359';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('5TH PORTRAIT: CHEMICALLY BLEACHED PURE WHITE', 22, 456);
    } else if (kind === 'quarters_wet_negative_corkboard') {
      ctx.fillStyle = '#101214';
      ctx.fillRect(0, 0, 512, 512);
      // Overhead view through ceiling vent grille bars looking straight down at Bureau 13 Corkboard!
      ctx.fillStyle = '#3B2F24';
      ctx.fillRect(58, 72, 396, 368);
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(92, 112, 92, 68);
      ctx.fillRect(214, 128, 98, 72);
      ctx.fillRect(326, 238, 94, 72);
      ctx.strokeStyle = '#9B1C1C';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(138, 142);
      ctx.lineTo(262, 162);
      ctx.lineTo(372, 268);
      ctx.stroke();
      // Ceiling ventilation grate slats framing the overhead surveillance shot
      ctx.fillStyle = 'rgba(9, 9, 11, 0.72)';
      for (let y = 40; y < 480; y += 56) {
        ctx.fillRect(0, y, 512, 14);
      }
      ctx.fillStyle = '#D4A359';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('BUREAU 13 CORKBOARD — SHOT FROM CEILING VENT', 24, 492);
    } else if (kind === 'godown_timer_rig') {
      ctx.fillStyle = '#18181B';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = '#9B1C1C';
      ctx.lineWidth = 8;
      ctx.strokeRect(18, 18, 476, 476);
      ctx.fillStyle = '#D4A359';
      ctx.font = 'bold 34px monospace';
      ctx.fillText('04:10 AM EXPRESS', 76, 168);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 28px monospace';
      ctx.fillText('SHUTTER-TIMER ARMED', 82, 248);
      ctx.fillStyle = '#EFECE6';
      ctx.font = '20px monospace';
      ctx.fillText('VIBRATION RELAY -> FLARE', 88, 326);
    } else if (kind === 'stenciled_freight_crate') {
      ctx.fillStyle = '#523C28';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = '#2B1E12';
      ctx.lineWidth = 10;
      ctx.strokeRect(16, 16, 480, 480);
      for (let y = 102; y < 440; y += 102) {
        ctx.beginPath();
        ctx.moveTo(16, y);
        ctx.lineTo(496, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 34px monospace';
      ctx.fillText('S.C.R. PARCEL DIV.', 44, 158);
      ctx.font = 'bold 26px monospace';
      ctx.fillText('SECUNDERABAD · PF-6', 44, 248);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 28px monospace';
      ctx.fillText('FRAGILE · PHOTOGRAPHICS', 44, 344);
      ctx.fillStyle = '#D8C7A8';
      ctx.font = 'bold 22px monospace';
      ctx.fillText('LOT #1997-09 · GROSS 140 KG', 44, 444);
    } else if (kind === 'mortuary_ward_signage') {
      ctx.fillStyle = '#1B2825';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = '#9BA8A3';
      ctx.lineWidth = 12;
      ctx.strokeRect(18, 18, 476, 476);
      ctx.fillStyle = '#EFECE6';
      ctx.font = 'bold 30px Georgia, serif';
      ctx.fillText('GANDHI HOSPITAL ANNEX', 42, 118);
      ctx.fillStyle = '#D4A359';
      ctx.font = 'bold 26px monospace';
      ctx.fillText('MORTUARY WARD C · BAY 1–12', 42, 206);
      ctx.fillStyle = '#9BA8A3';
      ctx.font = '20px monospace';
      ctx.fillText('COLD STORAGE TEMP: +2.0°C', 42, 292);
      ctx.fillText('NIGHT CLERK: NARSING RAO', 42, 348);
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 22px monospace';
      ctx.fillText('STRICTLY AUTHORIZED ENTRY', 42, 434);
    } else if (kind === 'railway_milepost_sign') {
      ctx.fillStyle = '#D4A359';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = '#141417';
      ctx.lineWidth = 18;
      ctx.strokeRect(20, 20, 472, 472);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 54px monospace';
      ctx.fillText('S.C.R.', 148, 148);
      ctx.font = 'bold 74px monospace';
      ctx.fillText('KM 14/4', 92, 286);
      ctx.font = 'bold 34px monospace';
      ctx.fillText('YARD 4 · TRACK 4', 82, 412);
    } else {
      // Wet muddy footprints leading out of darkroom and stopping dead in center of rug
      ctx.clearRect(0, 0, 512, 512);
      ctx.fillStyle = 'rgba(34, 24, 17, 0.86)';
      const steps: readonly [number, number, number][] = [
        [78, 224, 0.08],
        [152, 278, -0.06],
        [232, 226, 0.04],
        [312, 276, -0.05],
        [394, 232, 0.02],
        [402, 286, 0.02], // Two feet side by side — stopped dead!
      ];
      for (const [fx, fy, rot] of steps) {
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.ellipse(8, 0, 22, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(-18, 0, 12, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds an articulated, multi-part 3D silhouette of the Raincoat Watcher
 * (boots, trouser calves, flared trench-coat skirt, belted waist, double-breasted
 * storm lapels, upturned collar, structured shoulders, bent arms, cupped hands,
 * sculpted head, tilted fedora brim & crown) that merges cleanly into a single batch
 * (0 extra draw calls) while eliminating any primitive/Roblox look.
 */
export function buildDetailedRaincoatWatcherParts(
  origin: readonly [number, number, number],
  yawRad = 0,
  cuppingFlame = true
): THREE.BufferGeometry[] {
  const [ox, oy, oz] = origin;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);

  const place = (
    geo: THREE.BufferGeometry,
    localPos: readonly [number, number, number],
    localRot: readonly [number, number, number] = [0, 0, 0]
  ): THREE.BufferGeometry => {
    const [lx, ly, lz] = localPos;
    const wx = ox + lx * cosY + lz * sinY;
    const wy = oy + ly;
    const wz = oz - lx * sinY + lz * cosY;
    return prepareSiteMergedPart(geo, {
      pos: [wx, wy, wz],
      rot: [localRot[0], localRot[1] + yawRad, localRot[2]],
    });
  };

  const parts: THREE.BufferGeometry[] = [
    // Left & right leather boots + heels
    place(new THREE.BoxGeometry(0.11, 0.12, 0.24), [-0.11, 0.06, 0.03], [0, 0.06, 0]),
    place(new THREE.BoxGeometry(0.11, 0.12, 0.24), [0.11, 0.06, 0.02], [0, -0.08, 0]),
    // Lower trouser shins visible beneath trench hem
    place(new THREE.CylinderGeometry(0.062, 0.054, 0.42, 8), [-0.11, 0.30, 0.0]),
    place(new THREE.CylinderGeometry(0.062, 0.054, 0.42, 8), [0.11, 0.30, 0.0]),
    // Flared monsoon trench-coat lower skirt + belted waist cinch
    place(new THREE.CylinderGeometry(0.175, 0.295, 0.68, 12), [0, 0.78, -0.01]),
    place(new THREE.CylinderGeometry(0.185, 0.185, 0.055, 12), [0, 1.11, 0.0]),
    // Tapered adult torso + storm cape / lapels
    place(new THREE.CylinderGeometry(0.215, 0.172, 0.46, 12), [0, 1.33, 0.0]),
    place(new THREE.BoxGeometry(0.46, 0.14, 0.24), [0, 1.50, -0.01], [0.06, 0, 0]),
    // Upturned trench-coat storm collar framing the jaw & neck
    place(
      new THREE.CylinderGeometry(0.145, 0.165, 0.14, 10, 1, true),
      [0, 1.61, -0.01]
    ),
    // Sculpted head & jaw silhouette
    place(new THREE.SphereGeometry(0.112, 10, 8), [0, 1.71, 0.01]),
    // Wide-brimmed detective fedora tilted slightly forward against the rain
    place(
      new THREE.CylinderGeometry(0.235, 0.245, 0.022, 14),
      [0, 1.785, 0.02],
      [0.14, 0, -0.04]
    ),
    place(
      new THREE.CylinderGeometry(0.108, 0.128, 0.115, 12),
      [0, 1.845, 0.01],
      [0.14, 0, -0.04]
    ),
  ];

  if (cuppingFlame) {
    // Upper arms + forearms raised inward to cup the match flame near the collar
    parts.push(
      place(
        new THREE.CapsuleGeometry(0.054, 0.24, 3, 7),
        [-0.22, 1.38, 0.06],
        [0.45, 0, -0.22]
      ),
      place(
        new THREE.CapsuleGeometry(0.054, 0.24, 3, 7),
        [0.22, 1.38, 0.06],
        [0.45, 0, 0.22]
      ),
      place(
        new THREE.CapsuleGeometry(0.046, 0.22, 3, 7),
        [-0.12, 1.38, 0.19],
        [1.15, 0.35, -0.42]
      ),
      place(
        new THREE.CapsuleGeometry(0.046, 0.22, 3, 7),
        [0.12, 1.38, 0.19],
        [1.15, -0.35, 0.42]
      ),
      // Cupped hands around the match flame
      place(new THREE.BoxGeometry(0.11, 0.075, 0.09), [0.02, 1.44, 0.24], [0.2, 0, 0])
    );
  } else {
    // Coat sleeves resting in deep trench-coat pockets
    parts.push(
      place(
        new THREE.CapsuleGeometry(0.055, 0.32, 3, 7),
        [-0.23, 1.31, 0.02],
        [0.18, 0, -0.14]
      ),
      place(
        new THREE.CapsuleGeometry(0.055, 0.32, 3, 7),
        [0.23, 1.31, 0.02],
        [0.18, 0, 0.14]
      ),
      place(
        new THREE.CapsuleGeometry(0.048, 0.24, 3, 7),
        [-0.19, 1.04, 0.08],
        [0.52, 0, 0.28]
      ),
      place(
        new THREE.CapsuleGeometry(0.048, 0.24, 3, 7),
        [0.19, 1.04, 0.08],
        [0.52, 0, -0.28]
      )
    );
  }

  return parts;
}

/**
 * Creates a moody overcast monsoon night sky dome with a vertex-colored vertical gradient
 * and subtle storm-cloud luminance variation so exterior sightlines never hit an abrupt void.
 */
export function createMonsoonNightSkyDome(
  registerMaterial: <T extends THREE.Material>(m: T) => T,
  radius = 38,
  name = 'SecunderabadMonsoonSkyDome'
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(
    radius,
    20,
    12,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.62
  );
  const posAttr = geo.attributes.position;
  if (posAttr) {
    const colors = new Float32Array(posAttr.count * 3);
    const horizonCol = new THREE.Color('#090A0E');
    const midCloudCol = new THREE.Color('#111622');
    const zenithCol = new THREE.Color('#0A0D14');
    const sodiumMistCol = new THREE.Color('#241B12');
    const tmp = new THREE.Color();

    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const h01 = Math.max(0, Math.min(1, vy / radius));
      if (h01 < 0.35) {
        tmp.copy(horizonCol).lerp(midCloudCol, h01 / 0.35);
      } else {
        tmp.copy(midCloudCol).lerp(zenithCol, (h01 - 0.35) / 0.65);
      }
      // Subtle warm sodium city-glow bounce along the low horizon + storm-cloud banding
      const cloudWave =
        0.5 + 0.5 * Math.sin(vx * 0.14 + vz * 0.11) * Math.cos(vy * 0.22);
      const horizonGlow = Math.pow(1 - h01, 3.0) * 0.24 * cloudWave;
      tmp.lerp(sodiumMistCol, horizonGlow);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  const skyMat = registerMaterial(
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
  );
  const skyDome = new THREE.Mesh(geo, skyMat);
  skyDome.name = name;
  skyDome.position.y = -1.5;
  skyDome.renderOrder = -10;
  return skyDome;
}

export interface SecunderabadExteriorVistaOptions {
  readonly registerMaterial: <T extends THREE.Material>(m: T) => T;
  readonly registerGeometry?: <T extends THREE.BufferGeometry>(g: T) => T;
  readonly preset:
    | 'signal_yard'
    | 'colony_courtyard'
    | 'platform_godown';
  readonly skyRadius?: number;
}

/**
 * Builds a complete, multi-layered Secunderabad exterior vista group in strictly 3 draw calls:
 * 1. `ExteriorMonsoonSkyDome` (vertex-colored overcast night sky dome)
 * 2. `ExteriorSkylineAndColonialArchitecture` (colonial verandas, arched facades, corrugated awnings,
 *    rooftop water tanks, railway signal gantries, catenary poles & sagging wires, stone kerbs,
 *    storm drain grates, parked vintage scooter silhouette)
 * 3. `ExteriorWarmWindowsAndSignalAspects` (vertex-colored warm tungsten lit apartment windows,
 *    distant sodium streetlamps, and red/amber/green railway gantry signal lights)
 */
export function buildSecunderabadExteriorVista(
  options: SecunderabadExteriorVistaOptions
): THREE.Group {
  const { registerMaterial, registerGeometry, preset, skyRadius = 38 } = options;
  const group = new THREE.Group();
  group.name = `SecunderabadExteriorVista_${preset}`;

  // 1. Overcast Monsoon Night Sky Dome (1 draw call)
  const skyDome = createMonsoonNightSkyDome(
    registerMaterial,
    skyRadius,
    `ExteriorMonsoonSkyDome_${preset}`
  );
  if (registerGeometry) {
    registerGeometry(skyDome.geometry);
  }
  group.add(skyDome);

  const archParts: THREE.BufferGeometry[] = [];
  const glowParts: THREE.BufferGeometry[] = [];

  const pushGlowPart = (
    geo: THREE.BufferGeometry,
    pos: readonly [number, number, number],
    hexColor: string,
    rot?: readonly [number, number, number]
  ) => {
    const part = prepareSiteMergedPart(geo, { pos, rot });
    const count = part.attributes.position?.count ?? 0;
    const col = new THREE.Color(hexColor);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    glowParts.push(part);
  };

  // Helper to add a catenary power-line pole + crossarm + ceramic insulators + sagging wire span
  const addCatenaryPoleAndSpan = (
    px: number,
    pz: number,
    nextX: number,
    nextZ: number,
    height = 5.4
  ) => {
    archParts.push(
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.06, 0.09, height, 6), {
        pos: [px, height * 0.5 - 0.1, pz],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(1.1, 0.08, 0.08), {
        pos: [px, height - 0.35, pz],
      }),
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6), {
        pos: [px - 0.42, height - 0.26, pz],
      }),
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6), {
        pos: [px + 0.42, height - 0.26, pz],
      })
    );
    // 3-segment sagging catenary wire span to next pole
    const segs = 3;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const tm = (t0 + t1) * 0.5;
      const x0 = px + (nextX - px) * t0;
      const z0 = pz + (nextZ - pz) * t0;
      const x1 = px + (nextX - px) * t1;
      const z1 = pz + (nextZ - pz) * t1;
      const sag0 = Math.sin(t0 * Math.PI) * 0.36;
      const sag1 = Math.sin(t1 * Math.PI) * 0.36;
      const y0 = height - 0.35 - sag0;
      const y1 = height - 0.35 - sag1;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dy, dz);
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.asin(dy / Math.max(0.001, len));
      archParts.push(
        prepareSiteMergedPart(new THREE.BoxGeometry(0.018, 0.018, len), {
          pos: [
            px + (nextX - px) * tm,
            height - 0.35 - Math.sin(tm * Math.PI) * 0.36,
            pz + (nextZ - pz) * tm,
          ],
          rot: [pitch, yaw, 0],
        })
      );
    }
  };

  // Helper to add a colonial building block with cornice, veranda awning, rooftop water tank, and lit windows
  const addColonialFacadeBlock = (
    bx: number,
    bz: number,
    w: number,
    h: number,
    d: number,
    faceYawRad = 0,
    withWaterTank = true
  ) => {
    archParts.push(
      // Main masonry block
      prepareSiteMergedPart(new THREE.BoxGeometry(w, h, d), {
        pos: [bx, h * 0.5 - 0.1, bz],
        rot: [0, faceYawRad, 0],
      }),
      // Roof parapet cornice ledge
      prepareSiteMergedPart(new THREE.BoxGeometry(w + 0.28, 0.18, d + 0.28), {
        pos: [bx, h - 0.05, bz],
        rot: [0, faceYawRad, 0],
      }),
      // Mid-story veranda / corrugated rain awning
      prepareSiteMergedPart(new THREE.BoxGeometry(w * 0.88, 0.09, d + 0.75), {
        pos: [bx, Math.min(2.6, h * 0.48), bz],
        rot: [0.12, faceYawRad, 0],
      })
    );
    if (withWaterTank) {
      archParts.push(
        prepareSiteMergedPart(new THREE.CylinderGeometry(0.58, 0.58, 1.15, 8), {
          pos: [bx + w * 0.18, h + 0.85, bz],
        }),
        prepareSiteMergedPart(new THREE.BoxGeometry(0.95, 0.65, 0.95), {
          pos: [bx + w * 0.18, h + 0.25, bz],
        })
      );
    }
    // Warm tungsten lit upper story windows on the front face
    const cosY = Math.cos(faceYawRad);
    const sinY = Math.sin(faceYawRad);
    const frontOffset = d * 0.5 + 0.03;
    const winCount = Math.max(2, Math.min(4, Math.floor(w / 2.2)));
    for (let wi = 0; wi < winCount; wi++) {
      const localX = ((wi - (winCount - 1) * 0.5) * w) / (winCount + 0.4);
      const wx = bx + localX * cosY + frontOffset * sinY;
      const wz = bz - localX * sinY + frontOffset * cosY;
      const wy = Math.min(h - 0.95, Math.max(1.8, h * 0.68));
      // Window frame surround
      archParts.push(
        prepareSiteMergedPart(new THREE.BoxGeometry(0.72, 1.06, 0.08), {
          pos: [wx, wy, wz],
          rot: [0, faceYawRad, 0],
        })
      );
      // Warm tungsten or pale amber lit window pane
      if ((wi + Math.abs(Math.round(bx))) % 2 === 0) {
        pushGlowPart(
          new THREE.BoxGeometry(0.56, 0.88, 0.1),
          [wx, wy, wz],
          wi % 2 === 0 ? '#D4A359' : '#B87D3B',
          [0, faceYawRad, 0]
        );
      }
    }
  };

  // Helper to add a parked vintage Secunderabad scooter silhouette (100% merged)
  const addParkedScooterSilhouette = (
    sx: number,
    sy: number,
    sz: number,
    yaw = 0.25
  ) => {
    archParts.push(
      // Front & rear wheels
      prepareSiteMergedPart(
        new THREE.CylinderGeometry(0.22, 0.22, 0.09, 10),
        { pos: [sx - 0.42, sy + 0.22, sz], rot: [Math.PI * 0.5, yaw, 0] }
      ),
      prepareSiteMergedPart(
        new THREE.CylinderGeometry(0.22, 0.22, 0.1, 10),
        { pos: [sx + 0.42, sy + 0.22, sz], rot: [Math.PI * 0.5, yaw, 0] }
      ),
      // Curved leg-shield fairing & floorboard
      prepareSiteMergedPart(
        new THREE.BoxGeometry(0.12, 0.62, 0.42),
        { pos: [sx - 0.28, sy + 0.54, sz], rot: [0, yaw, -0.22] }
      ),
      prepareSiteMergedPart(
        new THREE.BoxGeometry(0.58, 0.07, 0.36),
        { pos: [sx + 0.02, sy + 0.24, sz], rot: [0, yaw, 0] }
      ),
      // Rounded rear engine cowling & dual saddle
      prepareSiteMergedPart(
        new THREE.SphereGeometry(0.26, 8, 6),
        { pos: [sx + 0.34, sy + 0.44, sz] }
      ),
      prepareSiteMergedPart(
        new THREE.BoxGeometry(0.46, 0.12, 0.26),
        { pos: [sx + 0.22, sy + 0.62, sz], rot: [0, yaw, 0] }
      ),
      // Handlebars & round headlamp bezel
      prepareSiteMergedPart(
        new THREE.BoxGeometry(0.08, 0.1, 0.58),
        { pos: [sx - 0.34, sy + 0.9, sz], rot: [0, yaw, 0] }
      ),
      prepareSiteMergedPart(
        new THREE.CylinderGeometry(0.08, 0.08, 0.12, 8),
        { pos: [sx - 0.38, sy + 0.9, sz], rot: [0, yaw, Math.PI * 0.5] }
      )
    );
  };

  if (preset === 'signal_yard') {
    // Distant Secunderabad Yard 4 buildings, goods sheds, and signal gantries surrounding the tracks
    addColonialFacadeBlock(-11.5, -14.5, 7.2, 6.4, 2.4, 0, true);
    addColonialFacadeBlock(0.5, -16.8, 9.4, 5.8, 2.6, 0, true);
    addColonialFacadeBlock(11.8, -13.8, 7.6, 7.1, 2.4, 0, true);
    addColonialFacadeBlock(-13.8, 2.5, 3.2, 5.4, 8.6, Math.PI * 0.5, false);
    addColonialFacadeBlock(13.8, 1.8, 3.2, 6.2, 9.2, -Math.PI * 0.5, true);
    addColonialFacadeBlock(0.0, 14.5, 11.2, 5.6, 2.4, Math.PI, true);

    // Overhead Yard 4 steel signal gantry bridge at x = -8.5 and x = +8.5 across the tracks
    for (const gx of [-8.8, 8.8]) {
      archParts.push(
        prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 5.8, 0.24), {
          pos: [gx, 2.8, -5.8],
        }),
        prepareSiteMergedPart(new THREE.BoxGeometry(0.24, 5.8, 0.24), {
          pos: [gx, 2.8, 1.4],
        }),
        prepareSiteMergedPart(new THREE.BoxGeometry(0.28, 0.36, 7.6), {
          pos: [gx, 5.5, -2.2],
        }),
        // Signal aspect hood box over Track 4 & Main Line
        prepareSiteMergedPart(new THREE.BoxGeometry(0.32, 0.92, 0.34), {
          pos: [gx, 4.85, -3.5],
        }),
        prepareSiteMergedPart(new THREE.BoxGeometry(0.32, 0.92, 0.34), {
          pos: [gx, 4.85, -0.9],
        })
      );
      // Glowing Red (Track 4 danger) & Amber (Main Line caution) signal aspect lenses!
      pushGlowPart(
        new THREE.SphereGeometry(0.11, 8, 6),
        [gx + (gx < 0 ? 0.16 : -0.16), 5.05, -3.5],
        '#DC2626'
      );
      pushGlowPart(
        new THREE.SphereGeometry(0.1, 8, 6),
        [gx + (gx < 0 ? 0.16 : -0.16), 4.68, -0.9],
        '#F59E0B'
      );
      pushGlowPart(
        new THREE.SphereGeometry(0.09, 8, 6),
        [gx + (gx < 0 ? 0.16 : -0.16), 5.05, -0.9],
        '#10B981'
      );
    }

    // Trackside catenary power poles & sagging overhead wires along z = -5.6
    addCatenaryPoleAndSpan(-10.5, -5.8, -3.5, -5.8, 5.6);
    addCatenaryPoleAndSpan(-3.5, -5.8, 3.5, -5.8, 5.6);
    addCatenaryPoleAndSpan(3.5, -5.8, 10.5, -5.8, 5.6);

    // Crushed gravel ballast shoulder curbing & trackside drainage grates
    archParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(19.0, 0.16, 0.28), {
        pos: [0, 0.04, -0.12],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(19.0, 0.16, 0.28), {
        pos: [0, 0.04, -4.65],
      })
    );
    // Parked vintage scooter near the Signal Cabin steps (x: -4.2, z: 3.1)
    addParkedScooterSilhouette(-4.2, 0.0, 3.1, 0.32);
  } else if (preset === 'colony_courtyard') {
    // Exterior Lallaguda Railway Colony courtyard visible through Keshav's shuttered north/west windows
    addColonialFacadeBlock(0.0, -9.2, 11.4, 5.6, 2.2, 0, true);
    addColonialFacadeBlock(-9.4, -1.0, 2.2, 5.2, 9.8, Math.PI * 0.5, true);
    addColonialFacadeBlock(9.4, -1.0, 2.2, 5.4, 9.8, -Math.PI * 0.5, false);
    addCatenaryPoleAndSpan(-5.2, -6.2, 5.2, -6.2, 4.8);
    // Exterior colony sodium streetlamp post & warm glowing bulb outside north window
    archParts.push(
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.05, 0.07, 4.1, 6), {
        pos: [-1.4, 2.0, -5.8],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(0.55, 0.06, 0.06), {
        pos: [-1.15, 3.95, -5.8],
      })
    );
    pushGlowPart(
      new THREE.SphereGeometry(0.11, 8, 6),
      [-0.92, 3.88, -5.8],
      '#D4A359'
    );
  } else if (preset === 'platform_godown') {
    // Exterior Platform 6 canopy, wet loading dock roadway, distant signal gantry & Secunderabad skyline
    // visible through the open south/east loading bay doors of the Godown
    addColonialFacadeBlock(-8.5, 13.8, 8.6, 6.4, 2.4, Math.PI, true);
    addColonialFacadeBlock(2.5, 15.2, 10.4, 5.8, 2.6, Math.PI, true);
    addColonialFacadeBlock(13.2, 12.6, 7.4, 6.8, 2.4, Math.PI, true);
    addColonialFacadeBlock(0.0, -14.2, 14.0, 6.2, 2.4, 0, true);

    // Exterior Platform 6 steel canopy & glowing sodium platform lamps outside the south loading dock (z: 8.4)
    archParts.push(
      prepareSiteMergedPart(new THREE.BoxGeometry(16.0, 0.14, 2.8), {
        pos: [0, 3.85, 7.6],
        rot: [-0.08, 0, 0],
      }),
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.08, 0.09, 3.9, 6), {
        pos: [-5.4, 1.9, 8.4],
      }),
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.08, 0.09, 3.9, 6), {
        pos: [0.0, 1.9, 8.4],
      }),
      prepareSiteMergedPart(new THREE.CylinderGeometry(0.08, 0.09, 3.9, 6), {
        pos: [5.4, 1.9, 8.4],
      }),
      // Raised loading dock stone kerb & exterior wet road plane outside south bay
      prepareSiteMergedPart(new THREE.BoxGeometry(16.0, 0.22, 0.32), {
        pos: [0, 0.08, 5.85],
      }),
      prepareSiteMergedPart(new THREE.BoxGeometry(24.0, 0.12, 10.0), {
        pos: [0, -0.08, 10.5],
      })
    );
    for (const lx of [-2.7, 2.7]) {
      pushGlowPart(
        new THREE.BoxGeometry(0.42, 0.08, 0.18),
        [lx, 3.74, 7.4],
        '#D4A359'
      );
    }
    // Distant railway gantry red/green signals visible past Platform 6
    pushGlowPart(
      new THREE.SphereGeometry(0.13, 8, 6),
      [-3.8, 4.6, 11.8],
      '#DC2626'
    );
    pushGlowPart(
      new THREE.SphereGeometry(0.12, 8, 6),
      [4.2, 4.6, 11.8],
      '#10B981'
    );
    addCatenaryPoleAndSpan(-7.5, 9.8, 0.0, 9.8, 5.2);
    addCatenaryPoleAndSpan(0.0, 9.8, 7.5, 9.8, 5.2);
    addParkedScooterSilhouette(3.8, 0.0, 6.8, -0.4);
  }

  // 2. Merged Colonial Architecture, Catenary Wires, Gantries & Street Props (1 draw call)
  if (archParts.length > 0) {
    const archMat = registerMaterial(
      new THREE.MeshStandardMaterial({
        color: '#23272E',
        roughness: 0.78,
        metalness: 0.22,
      })
    );
    const archMesh = mergeSiteParts(
      `ExteriorSkylineAndColonialArchitecture_${preset}`,
      archParts,
      archMat,
      { castShadow: false, receiveShadow: true }
    );
    if (registerGeometry) {
      registerGeometry(archMesh.geometry);
    }
    group.add(archMesh);
  }

  // 3. Merged Warm Lit Windows & Railway Signal Aspect Lights (1 draw call)
  if (glowParts.length > 0) {
    const glowMat = registerMaterial(
      new THREE.MeshBasicMaterial({
        vertexColors: true,
      })
    );
    const glowMesh = mergeSiteParts(
      `ExteriorWarmWindowsAndSignalAspects_${preset}`,
      glowParts,
      glowMat,
      { castShadow: false, receiveShadow: false }
    );
    if (registerGeometry) {
      registerGeometry(glowMesh.geometry);
    }
    group.add(glowMesh);
  }

  return group;
}

