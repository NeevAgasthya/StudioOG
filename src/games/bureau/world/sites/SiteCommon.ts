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
  },
];

export function getDispatchSiteInfo(
  id: BureauLocationId
): BureauDispatchSiteInfo {
  return (
    BUREAU_DISPATCH_SITES.find((s) => s.id === id) ?? BUREAU_DISPATCH_SITES[0]!
  );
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

/**
 * Generates crisp procedural canvas textures for crime-scene exhibits, portraits,
 * embossed logbook pages, locker labels, and Polaroids (with deterministic Node/Vitest fallback).
 */
export function createSiteExhibitTexture(
  kind:
    | 'signal_logbook_torn'
    | 'signal_logbook_embossed'
    | 'signal_polaroid_avatars'
    | 'mortuary_locker_labels'
    | 'quarters_clippings'
    | 'quarters_five_portraits'
    | 'quarters_wet_negative_corkboard'
    | 'godown_timer_rig'
    | 'muddy_footprints_decal',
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
