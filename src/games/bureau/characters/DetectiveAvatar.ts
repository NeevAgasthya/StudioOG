import * as THREE from 'three';
import {
  DEFAULT_DETECTIVE_WARDROBE_CONFIG,
  type DetectiveAccessory,
  type DetectiveHairstyle,
  type DetectiveHeldTool,
  type DetectiveOutfit,
  type DetectiveOutfitColor,
  type DetectiveRoleBadge,
  type DetectiveWardrobeConfig,
  DetectiveWardrobeConfigSchema,
} from '../../../shared/protocol.ts';
import { applyBakedVertexAO } from '../engine/ProceduralMaterials.ts';

export const DETECTIVE_WARDROBE_STORAGE_KEY =
  'studio-arcade:bureau:detective-wardrobe:v1';

export interface SkinTonePreset {
  readonly index: number;
  readonly label: string;
  readonly hex: string;
}

export const DETECTIVE_SKIN_TONES: readonly SkinTonePreset[] = [
  { index: 0, label: 'Warm Terracotta', hex: '#B87A56' },
  { index: 1, label: 'Deccan Bronze', hex: '#8D5538' },
  { index: 2, label: 'Rich Espresso', hex: '#5E3724' },
  { index: 3, label: 'Golden Amber', hex: '#D19C72' },
  { index: 4, label: 'Warm Sand', hex: '#E3B692' },
  { index: 5, label: 'Olive Almond', hex: '#C6906A' },
] as const;

export interface HairColorPreset {
  readonly index: number;
  readonly label: string;
  readonly hex: string;
}

export const DETECTIVE_HAIR_COLORS: readonly HairColorPreset[] = [
  { index: 0, label: 'Raven Black', hex: '#1B1918' },
  { index: 1, label: 'Espresso Brown', hex: '#34241B' },
  { index: 2, label: 'Warm Chestnut', hex: '#5C3A26' },
  { index: 3, label: 'Salt & Pepper Slate', hex: '#606368' },
  { index: 4, label: 'Copper Auburn', hex: '#753823' },
] as const;

export const DETECTIVE_HAIRSTYLE_META: Readonly<
  Record<DetectiveHairstyle, { readonly label: string }>
> = {
  swept_classic: { label: 'Swept Classic' },
  curly_volume: { label: 'Curly Volume' },
  short_fade: { label: 'Short Fade' },
  messy_detective: { label: 'Messy Detective' },
  shoulder_bob: { label: 'Shoulder Bob' },
  bun_ponytail: { label: 'Bun / Ponytail' },
};

export const DETECTIVE_OUTFIT_META: Readonly<
  Record<
    DetectiveOutfit,
    { readonly label: string; readonly subtitle: string }
  >
> = {
  trench_coat: {
    label: 'Classic Trench Coat',
    subtitle: 'Storm collar, notched lapels & belted waist',
  },
  suspenders_shirt: {
    label: 'Rolled-Sleeve & Suspenders',
    subtitle: 'Oxford weave shirt, brass-clip braces & tie',
  },
  corduroy_blazer: {
    label: 'Vintage Corduroy Blazer',
    subtitle: 'Tailored ribs, pocket square & waistcoat',
  },
  deccan_field_jacket: {
    label: 'Deccan Monsoon Field Jacket',
    subtitle: 'Waxed canvas storm flap & field pockets',
  },
};

export const DETECTIVE_OUTFIT_COLORS: Readonly<
  Record<
    DetectiveOutfitColor,
    {
      readonly label: string;
      readonly primaryHex: string;
      readonly secondaryHex: string;
      readonly trouserHex: string;
    }
  >
> = {
  charcoal: {
    label: 'Charcoal',
    primaryHex: '#252629',
    secondaryHex: '#3A3C40',
    trouserHex: '#1B1C1E',
  },
  camel: {
    label: 'Camel',
    primaryHex: '#A6835C',
    secondaryHex: '#7A5E40',
    trouserHex: '#2D2823',
  },
  olive: {
    label: 'Olive',
    primaryHex: '#4A5444',
    secondaryHex: '#363E31',
    trouserHex: '#252822',
  },
  oxblood: {
    label: 'Oxblood',
    primaryHex: '#5C2626',
    secondaryHex: '#3F1919',
    trouserHex: '#241E1E',
  },
  navy: {
    label: 'Navy',
    primaryHex: '#263345',
    secondaryHex: '#1B2533',
    trouserHex: '#1A2029',
  },
  slate: {
    label: 'Slate',
    primaryHex: '#4E565C',
    secondaryHex: '#373D42',
    trouserHex: '#23272A',
  },
};

export const DETECTIVE_ACCESSORY_META: Readonly<
  Record<DetectiveAccessory, { readonly label: string }>
> = {
  none: { label: 'None' },
  tortoiseshell_glasses: { label: 'Round Tortoiseshell Glasses' },
  classic_aviators: { label: 'Classic Aviators' },
  vintage_fedora: { label: 'Vintage Fedora' },
  newsboy_cap: { label: 'Newsboy Cap' },
  press_scarf: { label: 'Press Scarf' },
  brass_wristwatch: { label: 'Brass Wristwatch' },
};

export const DETECTIVE_ROLE_BADGE_META: Readonly<
  Record<
    DetectiveRoleBadge,
    {
      readonly label: string;
      readonly code: string;
      readonly accentHex: string;
      readonly specialty: string;
    }
  >
> = {
  lead_investigator: {
    label: 'Lead Investigator',
    code: 'B13-LEAD',
    accentHex: '#D4A359',
    specialty: 'Case Deduction & Interrogation',
  },
  darkroom_tech: {
    label: 'Darkroom Tech',
    code: 'B13-OPTIC',
    accentHex: '#9B1C1C',
    specialty: 'Silver-Gelatin Plates & Safelight Optics',
  },
  audio_analyst: {
    label: 'Audio Analyst',
    code: 'B13-VOX',
    accentHex: '#9FB3A8',
    specialty: 'Magnetic Tape & Telegraph Forensics',
  },
  archivist: {
    label: 'Archivist',
    code: 'B13-DOSSIER',
    accentHex: '#D8C7A8',
    specialty: 'Railway Chronology & Dossier Cross-Check',
  },
  field_scout: {
    label: 'Field Scout',
    code: 'B13-RECON',
    accentHex: '#7A9184',
    specialty: 'Ballistics, Footprints & Track Trace',
  },
};

export const DETECTIVE_HELD_TOOL_META: Readonly<
  Record<DetectiveHeldTool, { readonly label: string }>
> = {
  flashlight: { label: 'Brass Torch' },
  slr_camera: { label: '35mm SLR Camera' },
  magnifying_loupe: { label: 'Forensic Loupe' },
  walkie_talkie: { label: 'Field Transceiver' },
};

export function loadDetectiveWardrobeFromStorage(
  storage?: Storage
): DetectiveWardrobeConfig {
  const loc =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!loc) return { ...DEFAULT_DETECTIVE_WARDROBE_CONFIG };
  try {
    const raw = loc.getItem(DETECTIVE_WARDROBE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DETECTIVE_WARDROBE_CONFIG };
    const parsed = DetectiveWardrobeConfigSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      return {
        ...DEFAULT_DETECTIVE_WARDROBE_CONFIG,
        ...parsed.data,
      };
    }
  } catch {
    // Ignore storage parse failure
  }
  return { ...DEFAULT_DETECTIVE_WARDROBE_CONFIG };
}

export function saveDetectiveWardrobeToStorage(
  config: DetectiveWardrobeConfig,
  storage?: Storage
): DetectiveWardrobeConfig {
  const validated = DetectiveWardrobeConfigSchema.parse(config);
  const loc =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (loc) {
    try {
      loc.setItem(DETECTIVE_WARDROBE_STORAGE_KEY, JSON.stringify(validated));
    } catch {
      // Ignore quota errors
    }
  }
  return validated;
}

export function randomizeDetectiveWardrobe(
  seed?: number
): DetectiveWardrobeConfig {
  let state =
    seed !== undefined
      ? seed | 0
      : Math.floor(Math.random() * 0x7fffffff) || 1337;
  const nextRand = (): number => {
    state = (Math.imul(1664525, state) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  };
  const pick = <T,>(arr: readonly T[]): T =>
    arr[Math.floor(nextRand() * arr.length)]!;

  const hairstyles = Object.keys(
    DETECTIVE_HAIRSTYLE_META
  ) as DetectiveHairstyle[];
  const outfits = Object.keys(DETECTIVE_OUTFIT_META) as DetectiveOutfit[];
  const colors = Object.keys(
    DETECTIVE_OUTFIT_COLORS
  ) as DetectiveOutfitColor[];
  const accessories = Object.keys(
    DETECTIVE_ACCESSORY_META
  ) as DetectiveAccessory[];
  const badges = Object.keys(
    DETECTIVE_ROLE_BADGE_META
  ) as DetectiveRoleBadge[];
  const tools = Object.keys(DETECTIVE_HELD_TOOL_META) as DetectiveHeldTool[];

  return {
    skinToneIdx: Math.floor(nextRand() * DETECTIVE_SKIN_TONES.length),
    hairstyle: pick(hairstyles),
    hairColorIdx: Math.floor(nextRand() * DETECTIVE_HAIR_COLORS.length),
    outfit: pick(outfits),
    outfitColor: pick(colors),
    accessory: pick(accessories),
    roleBadge: pick(badges),
    heldTool: pick(tools),
  };
}

/**
 * Counts the active visible triangle budget across an articulated DetectiveAvatar hierarchy.
 * Target budget: ~1,800–2,400 triangles.
 */
export function countDetectiveTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverseVisible((obj) => {
    if (obj instanceof THREE.Mesh) {
      const geo = obj.geometry;
      if (geo.index) {
        tris += Math.floor(geo.index.count / 3);
      } else {
        const pos = geo.getAttribute('position');
        if (pos) tris += Math.floor(pos.count / 3);
      }
    }
  });
  return tris;
}

export interface ArticulatedDetectiveJoints {
  readonly root: THREE.Group;
  readonly pelvisPivot: THREE.Group;
  readonly spinePivot: THREE.Group;
  readonly neckPivot: THREE.Group;
  readonly headPivot: THREE.Group;
  readonly jawPivot: THREE.Group;
  readonly leftEyelidMesh: THREE.Mesh;
  readonly rightEyelidMesh: THREE.Mesh;
  readonly leftUpperArmPivot: THREE.Group;
  readonly leftForearmPivot: THREE.Group;
  readonly leftHandSocket: THREE.Group;
  readonly rightUpperArmPivot: THREE.Group;
  readonly rightForearmPivot: THREE.Group;
  readonly rightHandSocket: THREE.Group;
  readonly leftUpperLegPivot: THREE.Group;
  readonly leftLowerLegPivot: THREE.Group;
  readonly rightUpperLegPivot: THREE.Group;
  readonly rightLowerLegPivot: THREE.Group;
}

/**
 * Procedural Stylized Detective Rig (`DetectiveAvatar.ts`).
 * Builds a warm, expressive, Pixar / Firewatch / neo-noir stylized 3D detective
 * (~1,800–2,400 triangles) with baked vertex-color AO in collar/jacket folds,
 * articulated limbs, natural eye blink eyelids, speaking jaw pivot, crossbody satchel,
 * role badge, and physical right-hand forensic tool socket.
 */
export class DetectiveAvatar {
  public readonly root: THREE.Group;
  public readonly joints: ArticulatedDetectiveJoints;
  private currentConfig: DetectiveWardrobeConfig;

  // Dynamic materials updated in-place when wardrobe slots change
  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial;
  private readonly primaryClothMat: THREE.MeshStandardMaterial;
  private readonly secondaryClothMat: THREE.MeshStandardMaterial;
  private readonly trouserMat: THREE.MeshStandardMaterial;
  private readonly shirtMat: THREE.MeshStandardMaterial;
  private readonly leatherMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly eyeWhiteMat: THREE.MeshStandardMaterial;
  private readonly eyeIrisMat: THREE.MeshStandardMaterial;
  private readonly badgeAccentMat: THREE.MeshStandardMaterial;
  private readonly glassLensMat: THREE.MeshStandardMaterial;

  // Sub-groups toggled by wardrobe selection
  private readonly hairVariants: Record<DetectiveHairstyle, THREE.Group>;
  private readonly outfitVariants: Record<DetectiveOutfit, THREE.Group>;
  private readonly accessoryVariants: Record<DetectiveAccessory, THREE.Group>;
  private readonly wristWatchGroup: THREE.Group;
  private readonly heldToolVariants: Record<DetectiveHeldTool, THREE.Group>;

  constructor(
    initialConfig: DetectiveWardrobeConfig = DEFAULT_DETECTIVE_WARDROBE_CONFIG
  ) {
    this.currentConfig = {
      ...DEFAULT_DETECTIVE_WARDROBE_CONFIG,
      ...initialConfig,
    };

    // Matte fabric & warm stylized skin materials (vertexColors enabled for fold AO)
    this.skinMat = new THREE.MeshStandardMaterial({
      color: '#B87A56',
      roughness: 0.62,
      metalness: 0.04,
      vertexColors: true,
    });
    this.hairMat = new THREE.MeshStandardMaterial({
      color: '#1B1918',
      roughness: 0.74,
      metalness: 0.06,
      vertexColors: true,
    });
    this.primaryClothMat = new THREE.MeshStandardMaterial({
      color: '#A6835C',
      roughness: 0.84,
      metalness: 0.05,
      vertexColors: true,
    });
    this.secondaryClothMat = new THREE.MeshStandardMaterial({
      color: '#7A5E40',
      roughness: 0.82,
      metalness: 0.06,
      vertexColors: true,
    });
    this.trouserMat = new THREE.MeshStandardMaterial({
      color: '#2D2823',
      roughness: 0.86,
      metalness: 0.04,
      vertexColors: true,
    });
    this.shirtMat = new THREE.MeshStandardMaterial({
      color: '#E8E2D5',
      roughness: 0.78,
      metalness: 0.02,
      vertexColors: true,
    });
    this.leatherMat = new THREE.MeshStandardMaterial({
      color: '#3B2316',
      roughness: 0.52,
      metalness: 0.12,
      vertexColors: true,
    });
    this.brassMat = new THREE.MeshStandardMaterial({
      color: '#D4A359',
      roughness: 0.32,
      metalness: 0.82,
      vertexColors: true,
    });
    this.eyeWhiteMat = new THREE.MeshStandardMaterial({
      color: '#F7F4EE',
      roughness: 0.25,
      metalness: 0.0,
    });
    this.eyeIrisMat = new THREE.MeshStandardMaterial({
      color: '#211814',
      roughness: 0.15,
      metalness: 0.05,
    });
    this.badgeAccentMat = new THREE.MeshStandardMaterial({
      color: '#D4A359',
      roughness: 0.35,
      metalness: 0.65,
    });
    this.glassLensMat = new THREE.MeshStandardMaterial({
      color: '#9FB3A8',
      roughness: 0.15,
      metalness: 0.25,
      transparent: true,
      opacity: 0.55,
    });

    this.root = new THREE.Group();
    this.root.name = 'BureauStylizedDetectiveRig';

    // 1. Pelvis & Spine Hierarchy
    const pelvisPivot = new THREE.Group();
    pelvisPivot.name = 'PelvisPivot';
    pelvisPivot.position.set(0, 0.86, 0);
    this.root.add(pelvisPivot);

    const pelvisGeo = new THREE.CapsuleGeometry(0.155, 0.1, 2, 6);
    applyBakedVertexAO(pelvisGeo, {
      floorY: -0.15,
      ceilingY: 0.15,
      minCreaseFactor: 0.65,
    });
    const pelvisMesh = new THREE.Mesh(pelvisGeo, this.trouserMat);
    pelvisMesh.castShadow = true;
    pelvisMesh.receiveShadow = true;
    pelvisPivot.add(pelvisMesh);

    const spinePivot = new THREE.Group();
    spinePivot.name = 'SpinePivot';
    spinePivot.position.set(0, 0.08, 0);
    pelvisPivot.add(spinePivot);

    // Base sculpted torso core
    const torsoCoreGeo = new THREE.CapsuleGeometry(0.168, 0.3, 2, 6);
    applyBakedVertexAO(torsoCoreGeo, {
      floorY: -0.25,
      ceilingY: 0.25,
      minCreaseFactor: 0.58,
    });
    const torsoCoreMesh = new THREE.Mesh(torsoCoreGeo, this.primaryClothMat);
    torsoCoreMesh.position.set(0, 0.22, 0);
    torsoCoreMesh.scale.set(1.08, 1.0, 0.78);
    torsoCoreMesh.castShadow = true;
    torsoCoreMesh.receiveShadow = true;
    spinePivot.add(torsoCoreMesh);

    // Inner dress shirt collar V-neck & tie knot
    const shirtCollarGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.12, 7);
    applyBakedVertexAO(shirtCollarGeo);
    const shirtCollarMesh = new THREE.Mesh(shirtCollarGeo, this.shirtMat);
    shirtCollarMesh.position.set(0, 0.43, 0.02);
    spinePivot.add(shirtCollarMesh);

    // Crossbody Leather Satchel (strap + forensic pouch at hip)
    const satchelGroup = new THREE.Group();
    satchelGroup.name = 'CrossbodyForensicSatchel';
    const strapGeo = new THREE.TorusGeometry(0.22, 0.018, 4, 8);
    applyBakedVertexAO(strapGeo);
    const strapMesh = new THREE.Mesh(strapGeo, this.leatherMat);
    strapMesh.position.set(0.01, 0.21, 0);
    strapMesh.rotation.set(0.18, 0.35, -0.58);
    strapMesh.scale.set(0.82, 1.22, 0.68);
    satchelGroup.add(strapMesh);

    const pouchGeo = new THREE.BoxGeometry(0.09, 0.16, 0.18, 1, 1, 1);
    applyBakedVertexAO(pouchGeo);
    const pouchMesh = new THREE.Mesh(pouchGeo, this.leatherMat);
    pouchMesh.position.set(-0.195, -0.02, 0.02);
    pouchMesh.rotation.set(0, 0, 0.08);
    pouchMesh.castShadow = true;
    satchelGroup.add(pouchMesh);

    const buckleGeo = new THREE.BoxGeometry(0.02, 0.035, 0.04);
    applyBakedVertexAO(buckleGeo);
    const buckleMesh = new THREE.Mesh(buckleGeo, this.brassMat);
    buckleMesh.position.set(-0.242, 0.01, 0.02);
    satchelGroup.add(buckleMesh);
    spinePivot.add(satchelGroup);

    // Bureau 13 Press / Role Badge pinned to left chest lapel
    const badgeGroup = new THREE.Group();
    badgeGroup.name = 'Bureau13RoleBadge';
    badgeGroup.position.set(0.095, 0.31, 0.138);
    const badgeBackGeo = new THREE.BoxGeometry(0.052, 0.068, 0.012);
    applyBakedVertexAO(badgeBackGeo);
    const badgeBackMesh = new THREE.Mesh(badgeBackGeo, this.leatherMat);
    badgeGroup.add(badgeBackMesh);

    const badgeCrestGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.015, 8);
    badgeCrestGeo.rotateX(Math.PI * 0.5);
    const badgeCrestMesh = new THREE.Mesh(badgeCrestGeo, this.badgeAccentMat);
    badgeCrestMesh.position.set(0, 0.008, 0.003);
    badgeGroup.add(badgeCrestMesh);
    spinePivot.add(badgeGroup);

    // 4 Layered Outfit Variants on Spine
    this.outfitVariants = {
      trench_coat: this.buildTrenchCoatGroup(),
      suspenders_shirt: this.buildSuspendersShirtGroup(),
      corduroy_blazer: this.buildCorduroyBlazerGroup(),
      deccan_field_jacket: this.buildDeccanFieldJacketGroup(),
    };
    for (const grp of Object.values(this.outfitVariants)) {
      spinePivot.add(grp);
    }

    // 2. Neck, Sculpted Head, Blinking Eyes, Jaw & 6 Hairstyles
    const neckPivot = new THREE.Group();
    neckPivot.name = 'NeckPivot';
    neckPivot.position.set(0, 0.46, 0);
    spinePivot.add(neckPivot);

    const neckGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.1, 7);
    applyBakedVertexAO(neckGeo);
    const neckMesh = new THREE.Mesh(neckGeo, this.skinMat);
    neckMesh.position.set(0, 0.04, 0);
    neckPivot.add(neckMesh);

    const headPivot = new THREE.Group();
    headPivot.name = 'HeadPivot';
    headPivot.position.set(0, 0.09, 0);
    neckPivot.add(headPivot);

    // Sculpted Stylized Head with warm jawline contour
    const craniumGeo = new THREE.CapsuleGeometry(0.118, 0.085, 2, 6);
    applyBakedVertexAO(craniumGeo, {
      floorY: -0.14,
      ceilingY: 0.14,
      minCreaseFactor: 0.72,
    });
    const craniumMesh = new THREE.Mesh(craniumGeo, this.skinMat);
    craniumMesh.position.set(0, 0.11, 0);
    craniumMesh.scale.set(0.96, 1.04, 1.02);
    craniumMesh.castShadow = true;
    headPivot.add(craniumMesh);

    // Articulated Jaw / Chin for voice-chat speaking animation
    const jawPivot = new THREE.Group();
    jawPivot.name = 'JawPivot';
    jawPivot.position.set(0, 0.055, 0.02);
    headPivot.add(jawPivot);

    const jawGeo = new THREE.CapsuleGeometry(0.068, 0.045, 2, 5);
    applyBakedVertexAO(jawGeo);
    const jawMesh = new THREE.Mesh(jawGeo, this.skinMat);
    jawMesh.position.set(0, -0.025, 0.035);
    jawMesh.rotation.set(0.25, 0, 0);
    jawMesh.scale.set(1.12, 0.72, 1.05);
    jawPivot.add(jawMesh);

    // Sculpted Nose Bridge
    const noseGeo = new THREE.CapsuleGeometry(0.018, 0.038, 2, 5);
    applyBakedVertexAO(noseGeo);
    const noseMesh = new THREE.Mesh(noseGeo, this.skinMat);
    noseMesh.position.set(0, 0.105, 0.118);
    noseMesh.rotation.set(-0.22, 0, 0);
    headPivot.add(noseMesh);

    // Sculpted Ears
    const earGeo = new THREE.SphereGeometry(0.028, 5, 4);
    applyBakedVertexAO(earGeo);
    const leftEar = new THREE.Mesh(earGeo, this.skinMat);
    leftEar.position.set(0.114, 0.105, -0.005);
    leftEar.scale.set(0.55, 1.15, 0.8);
    const rightEar = new THREE.Mesh(earGeo, this.skinMat);
    rightEar.position.set(-0.114, 0.105, -0.005);
    rightEar.scale.set(0.55, 1.15, 0.8);
    headPivot.add(leftEar, rightEar);

    // Warm Expressive Eyes + Blinking Upper Eyelids + Sculpted Eyebrows
    const eyeScleraGeo = new THREE.SphereGeometry(0.022, 6, 4);
    const eyeIrisGeo = new THREE.SphereGeometry(0.013, 5, 4);
    const eyelidGeo = new THREE.SphereGeometry(
      0.024,
      6,
      4,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.55
    );
    applyBakedVertexAO(eyelidGeo);

    const buildEyeUnit = (signX: number) => {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(signX * 0.044, 0.125, 0.102);

      const sclera = new THREE.Mesh(eyeScleraGeo, this.eyeWhiteMat);
      sclera.scale.set(1.0, 1.05, 0.65);
      eyeGroup.add(sclera);

      const iris = new THREE.Mesh(eyeIrisGeo, this.eyeIrisMat);
      iris.position.set(0, 0, 0.01);
      iris.scale.set(1.0, 1.05, 0.55);
      eyeGroup.add(iris);

      const eyelid = new THREE.Mesh(eyelidGeo, this.skinMat);
      eyelid.rotation.set(-1.25, 0, 0); // Open state: rotated back above eye
      eyeGroup.add(eyelid);

      return { eyeGroup, eyelid };
    };

    const leftEye = buildEyeUnit(1);
    const rightEye = buildEyeUnit(-1);
    headPivot.add(leftEye.eyeGroup, rightEye.eyeGroup);

    const browGeo = new THREE.CapsuleGeometry(0.009, 0.032, 2, 5);
    applyBakedVertexAO(browGeo);
    const leftBrow = new THREE.Mesh(browGeo, this.hairMat);
    leftBrow.position.set(0.045, 0.156, 0.108);
    leftBrow.rotation.set(0, 0, Math.PI * 0.46);
    const rightBrow = new THREE.Mesh(browGeo, this.hairMat);
    rightBrow.position.set(-0.045, 0.156, 0.108);
    rightBrow.rotation.set(0, 0, -Math.PI * 0.46);
    headPivot.add(leftBrow, rightBrow);

    // 6 Sculpted Hairstyles mounted on HeadPivot
    this.hairVariants = {
      swept_classic: this.buildHairSweptClassic(),
      curly_volume: this.buildHairCurlyVolume(),
      short_fade: this.buildHairShortFade(),
      messy_detective: this.buildHairMessyDetective(),
      shoulder_bob: this.buildHairShoulderBob(),
      bun_ponytail: this.buildHairBunPonytail(),
    };
    for (const grp of Object.values(this.hairVariants)) {
      headPivot.add(grp);
    }

    // 3. Articulated Left & Right Arms + Hand Sockets + Forensic Held Tools
    const buildArmChain = (side: 'left' | 'right') => {
      const signX = side === 'left' ? 1 : -1;
      const upperArmPivot = new THREE.Group();
      upperArmPivot.name = `${side}UpperArmPivot`;
      upperArmPivot.position.set(signX * 0.215, 0.39, 0);
      spinePivot.add(upperArmPivot);

      const upperArmGeo = new THREE.CapsuleGeometry(0.052, 0.21, 2, 5);
      applyBakedVertexAO(upperArmGeo);
      const upperArmMesh = new THREE.Mesh(upperArmGeo, this.primaryClothMat);
      upperArmMesh.position.set(0, -0.11, 0);
      upperArmMesh.castShadow = true;
      upperArmPivot.add(upperArmMesh);

      const forearmPivot = new THREE.Group();
      forearmPivot.name = `${side}ForearmPivot`;
      forearmPivot.position.set(0, -0.23, 0);
      upperArmPivot.add(forearmPivot);

      const forearmGeo = new THREE.CapsuleGeometry(0.044, 0.19, 2, 5);
      applyBakedVertexAO(forearmGeo);
      const forearmMesh = new THREE.Mesh(forearmGeo, this.secondaryClothMat);
      forearmMesh.position.set(0, -0.1, 0);
      forearmMesh.castShadow = true;
      forearmPivot.add(forearmMesh);

      const handSocket = new THREE.Group();
      handSocket.name = `${side}HandSocket`;
      handSocket.position.set(0, -0.22, 0);
      forearmPivot.add(handSocket);

      const handGeo = new THREE.SphereGeometry(0.042, 5, 4);
      applyBakedVertexAO(handGeo);
      const handMesh = new THREE.Mesh(handGeo, this.skinMat);
      handMesh.scale.set(0.85, 1.15, 0.95);
      handSocket.add(handMesh);

      return { upperArmPivot, forearmPivot, handSocket };
    };

    const leftArm = buildArmChain('left');
    const rightArm = buildArmChain('right');

    // Brass Wristwatch mounted on Left Forearm
    this.wristWatchGroup = this.buildBrassWristwatch();
    leftArm.forearmPivot.add(this.wristWatchGroup);

    // 4 Forensic Tools mounted inside Right Hand Socket
    this.heldToolVariants = {
      flashlight: this.buildHeldFlashlight(),
      slr_camera: this.buildHeldSlrCamera(),
      magnifying_loupe: this.buildHeldMagnifyingLoupe(),
      walkie_talkie: this.buildHeldWalkieTalkie(),
    };
    for (const toolGrp of Object.values(this.heldToolVariants)) {
      rightArm.handSocket.add(toolGrp);
    }

    // Head/Neck Eyewear & Hat Accessories
    this.accessoryVariants = {
      none: new THREE.Group(),
      tortoiseshell_glasses: this.buildTortoiseshellGlasses(),
      classic_aviators: this.buildClassicAviators(),
      vintage_fedora: this.buildVintageFedora(),
      newsboy_cap: this.buildNewsboyCap(),
      press_scarf: this.buildPressScarf(),
      brass_wristwatch: new THREE.Group(), // Handled by wristWatchGroup on left forearm
    };
    headPivot.add(
      this.accessoryVariants.none,
      this.accessoryVariants.tortoiseshell_glasses,
      this.accessoryVariants.classic_aviators,
      this.accessoryVariants.vintage_fedora,
      this.accessoryVariants.newsboy_cap
    );
    spinePivot.add(this.accessoryVariants.press_scarf);

    // 4. Articulated Left & Right Legs with Cuffed Trousers & Polished Shoes
    const buildLegChain = (side: 'left' | 'right') => {
      const signX = side === 'left' ? 1 : -1;
      const upperLegPivot = new THREE.Group();
      upperLegPivot.name = `${side}UpperLegPivot`;
      upperLegPivot.position.set(signX * 0.095, -0.04, 0);
      pelvisPivot.add(upperLegPivot);

      const thighGeo = new THREE.CapsuleGeometry(0.068, 0.28, 2, 5);
      applyBakedVertexAO(thighGeo);
      const thighMesh = new THREE.Mesh(thighGeo, this.trouserMat);
      thighMesh.position.set(0, -0.18, 0);
      thighMesh.castShadow = true;
      upperLegPivot.add(thighMesh);

      const lowerLegPivot = new THREE.Group();
      lowerLegPivot.name = `${side}LowerLegPivot`;
      lowerLegPivot.position.set(0, -0.38, 0);
      upperLegPivot.add(lowerLegPivot);

      const calfGeo = new THREE.CapsuleGeometry(0.056, 0.26, 2, 5);
      applyBakedVertexAO(calfGeo);
      const calfMesh = new THREE.Mesh(calfGeo, this.trouserMat);
      calfMesh.position.set(0, -0.17, 0);
      calfMesh.castShadow = true;
      lowerLegPivot.add(calfMesh);

      // Trouser Turn-Up Cuff
      const cuffGeo = new THREE.CylinderGeometry(0.064, 0.064, 0.055, 6);
      applyBakedVertexAO(cuffGeo);
      const cuffMesh = new THREE.Mesh(cuffGeo, this.secondaryClothMat);
      cuffMesh.position.set(0, -0.33, 0);
      lowerLegPivot.add(cuffMesh);

      // Polished Leather Oxford Detective Shoe
      const shoeGeo = new THREE.CapsuleGeometry(0.052, 0.11, 2, 5);
      applyBakedVertexAO(shoeGeo);
      const shoeMesh = new THREE.Mesh(shoeGeo, this.leatherMat);
      shoeMesh.position.set(0, -0.39, 0.042);
      shoeMesh.rotation.set(Math.PI * 0.5, 0, 0);
      shoeMesh.scale.set(1.0, 1.0, 0.72);
      shoeMesh.castShadow = true;
      lowerLegPivot.add(shoeMesh);

      return { upperLegPivot, lowerLegPivot };
    };

    const leftLeg = buildLegChain('left');
    const rightLeg = buildLegChain('right');

    this.joints = {
      root: this.root,
      pelvisPivot,
      spinePivot,
      neckPivot,
      headPivot,
      jawPivot,
      leftEyelidMesh: leftEye.eyelid,
      rightEyelidMesh: rightEye.eyelid,
      leftUpperArmPivot: leftArm.upperArmPivot,
      leftForearmPivot: leftArm.forearmPivot,
      leftHandSocket: leftArm.handSocket,
      rightUpperArmPivot: rightArm.upperArmPivot,
      rightForearmPivot: rightArm.forearmPivot,
      rightHandSocket: rightArm.handSocket,
      leftUpperLegPivot: leftLeg.upperLegPivot,
      leftLowerLegPivot: leftLeg.lowerLegPivot,
      rightUpperLegPivot: rightLeg.upperLegPivot,
      rightLowerLegPivot: rightLeg.lowerLegPivot,
    };

    this.applyWardrobeConfig(this.currentConfig);
  }

  public getConfig(): DetectiveWardrobeConfig {
    return this.currentConfig;
  }

  /**
   * Updates all 3D wardrobe slots & materials in-place with zero mesh re-creation.
   */
  public applyWardrobeConfig(config: DetectiveWardrobeConfig): void {
    this.currentConfig = {
      ...DEFAULT_DETECTIVE_WARDROBE_CONFIG,
      ...config,
    };

    const skinPreset =
      DETECTIVE_SKIN_TONES[this.currentConfig.skinToneIdx] ??
      DETECTIVE_SKIN_TONES[0]!;
    this.skinMat.color.set(skinPreset.hex);

    const hairPreset =
      DETECTIVE_HAIR_COLORS[this.currentConfig.hairColorIdx] ??
      DETECTIVE_HAIR_COLORS[0]!;
    this.hairMat.color.set(hairPreset.hex);

    const colorPreset =
      DETECTIVE_OUTFIT_COLORS[this.currentConfig.outfitColor] ??
      DETECTIVE_OUTFIT_COLORS.camel;
    this.primaryClothMat.color.set(colorPreset.primaryHex);
    this.secondaryClothMat.color.set(colorPreset.secondaryHex);
    this.trouserMat.color.set(colorPreset.trouserHex);

    const badgePreset =
      DETECTIVE_ROLE_BADGE_META[this.currentConfig.roleBadge] ??
      DETECTIVE_ROLE_BADGE_META.lead_investigator;
    this.badgeAccentMat.color.set(badgePreset.accentHex);

    // Toggle active hairstyle
    for (const [key, grp] of Object.entries(this.hairVariants)) {
      grp.visible = key === this.currentConfig.hairstyle;
    }

    // Toggle active outfit silhouette
    for (const [key, grp] of Object.entries(this.outfitVariants)) {
      grp.visible = key === this.currentConfig.outfit;
    }

    // Toggle active eyewear / hat / scarf / wristwatch accessory
    for (const [key, grp] of Object.entries(this.accessoryVariants)) {
      grp.visible = key === this.currentConfig.accessory;
    }
    this.wristWatchGroup.visible =
      this.currentConfig.accessory === 'brass_wristwatch';

    // Toggle active right-hand forensic tool
    const activeTool = this.currentConfig.heldTool ?? 'flashlight';
    for (const [key, grp] of Object.entries(this.heldToolVariants)) {
      grp.visible = key === activeTool;
    }
  }

  private buildTrenchCoatGroup(): THREE.Group {
    const grp = new THREE.Group();
    grp.name = 'Outfit_TrenchCoat';

    // Flared lower trench coat skirt with baked crease AO
    const skirtGeo = new THREE.CylinderGeometry(0.175, 0.235, 0.36, 10, 1, true);
    applyBakedVertexAO(skirtGeo, {
      floorY: -0.18,
      ceilingY: 0.18,
      minCreaseFactor: 0.55,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, this.primaryClothMat);
    skirtMesh.position.set(0, -0.06, 0);
    skirtMesh.scale.set(1.06, 1.0, 0.82);
    grp.add(skirtMesh);

    // Belted waist + brass trench buckle
    const beltGeo = new THREE.TorusGeometry(0.165, 0.022, 4, 10);
    beltGeo.rotateX(Math.PI * 0.5);
    applyBakedVertexAO(beltGeo);
    const beltMesh = new THREE.Mesh(beltGeo, this.secondaryClothMat);
    beltMesh.position.set(0, 0.09, 0);
    beltMesh.scale.set(1.08, 1.0, 0.82);
    grp.add(beltMesh);

    // Upturned storm collar & notched lapels
    const collarGeo = new THREE.CylinderGeometry(
      0.135,
      0.155,
      0.12,
      10,
      1,
      true,
      Math.PI * 0.25,
      Math.PI * 1.5
    );
    applyBakedVertexAO(collarGeo);
    const collarMesh = new THREE.Mesh(collarGeo, this.secondaryClothMat);
    collarMesh.position.set(0, 0.42, -0.01);
    grp.add(collarMesh);

    return grp;
  }

  private buildSuspendersShirtGroup(): THREE.Group {
    const grp = new THREE.Group();
    grp.name = 'Outfit_SuspendersShirt';

    // Crisp detective shirt torso overlay
    const vestGeo = new THREE.CylinderGeometry(0.168, 0.162, 0.36, 10);
    applyBakedVertexAO(vestGeo);
    const vestMesh = new THREE.Mesh(vestGeo, this.shirtMat);
    vestMesh.position.set(0, 0.22, 0);
    vestMesh.scale.set(1.06, 1.0, 0.78);
    grp.add(vestMesh);

    // Left & Right Leather Suspenders + Noir Tie
    const braceGeo = new THREE.BoxGeometry(0.026, 0.36, 0.15, 1, 2, 1);
    applyBakedVertexAO(braceGeo);
    const leftBrace = new THREE.Mesh(braceGeo, this.leatherMat);
    leftBrace.position.set(0.085, 0.23, 0);
    const rightBrace = new THREE.Mesh(braceGeo, this.leatherMat);
    rightBrace.position.set(-0.085, 0.23, 0);

    const tieGeo = new THREE.BoxGeometry(0.036, 0.26, 0.02);
    applyBakedVertexAO(tieGeo);
    const tieMesh = new THREE.Mesh(tieGeo, this.secondaryClothMat);
    tieMesh.position.set(0, 0.24, 0.132);
    grp.add(leftBrace, rightBrace, tieMesh);

    return grp;
  }

  private buildCorduroyBlazerGroup(): THREE.Group {
    const grp = new THREE.Group();
    grp.name = 'Outfit_CorduroyBlazer';

    const lapelGeo = new THREE.BoxGeometry(0.055, 0.24, 0.025);
    applyBakedVertexAO(lapelGeo);
    const leftLapel = new THREE.Mesh(lapelGeo, this.secondaryClothMat);
    leftLapel.position.set(0.055, 0.28, 0.132);
    leftLapel.rotation.set(0, 0, -0.18);
    const rightLapel = new THREE.Mesh(lapelGeo, this.secondaryClothMat);
    rightLapel.position.set(-0.055, 0.28, 0.132);
    rightLapel.rotation.set(0, 0, 0.18);

    const pocketSquareGeo = new THREE.BoxGeometry(0.042, 0.028, 0.015);
    const pocketSquare = new THREE.Mesh(pocketSquareGeo, this.shirtMat);
    pocketSquare.position.set(-0.095, 0.31, 0.135);
    grp.add(leftLapel, rightLapel, pocketSquare);

    return grp;
  }

  private buildDeccanFieldJacketGroup(): THREE.Group {
    const grp = new THREE.Group();
    grp.name = 'Outfit_DeccanFieldJacket';

    const pocketGeo = new THREE.BoxGeometry(0.068, 0.078, 0.028);
    applyBakedVertexAO(pocketGeo);
    const p1 = new THREE.Mesh(pocketGeo, this.secondaryClothMat);
    p1.position.set(0.082, 0.14, 0.132);
    const p2 = new THREE.Mesh(pocketGeo, this.secondaryClothMat);
    p2.position.set(-0.082, 0.14, 0.132);

    const stormYokeGeo = new THREE.CylinderGeometry(0.185, 0.195, 0.12, 10);
    applyBakedVertexAO(stormYokeGeo);
    const yokeMesh = new THREE.Mesh(stormYokeGeo, this.secondaryClothMat);
    yokeMesh.position.set(0, 0.36, 0);
    yokeMesh.scale.set(1.08, 1.0, 0.8);
    grp.add(p1, p2, yokeMesh);

    return grp;
  }

  private buildHairSweptClassic(): THREE.Group {
    const grp = new THREE.Group();
    const capGeo = new THREE.SphereGeometry(
      0.126,
      8,
      5,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.58
    );
    applyBakedVertexAO(capGeo);
    const cap = new THREE.Mesh(capGeo, this.hairMat);
    cap.position.set(0, 0.125, -0.008);

    const waveGeo = new THREE.CapsuleGeometry(0.036, 0.11, 2, 5);
    applyBakedVertexAO(waveGeo);
    const wave = new THREE.Mesh(waveGeo, this.hairMat);
    wave.position.set(0.025, 0.215, 0.068);
    wave.rotation.set(0.2, 0.15, 1.32);
    grp.add(cap, wave);
    return grp;
  }

  private buildHairCurlyVolume(): THREE.Group {
    const grp = new THREE.Group();
    const puffOffsets: readonly [number, number, number, number][] = [
      [0, 0.22, 0.02, 0.068],
      [-0.065, 0.195, 0.02, 0.058],
      [0.065, 0.195, 0.02, 0.058],
      [0, 0.19, -0.055, 0.065],
      [-0.05, 0.21, 0.065, 0.048],
      [0.05, 0.21, 0.065, 0.048],
    ];
    for (const [x, y, z, r] of puffOffsets) {
      const geo = new THREE.SphereGeometry(r, 5, 4);
      applyBakedVertexAO(geo);
      const m = new THREE.Mesh(geo, this.hairMat);
      m.position.set(x, y, z);
      grp.add(m);
    }
    return grp;
  }

  private buildHairShortFade(): THREE.Group {
    const grp = new THREE.Group();
    const topGeo = new THREE.CylinderGeometry(0.105, 0.116, 0.085, 10);
    applyBakedVertexAO(topGeo);
    const top = new THREE.Mesh(topGeo, this.hairMat);
    top.position.set(0, 0.198, -0.004);
    grp.add(top);
    return grp;
  }

  private buildHairMessyDetective(): THREE.Group {
    const grp = this.buildHairSweptClassic();
    const lockGeo = new THREE.CapsuleGeometry(0.022, 0.075, 2, 5);
    applyBakedVertexAO(lockGeo);
    const lock1 = new THREE.Mesh(lockGeo, this.hairMat);
    lock1.position.set(-0.048, 0.195, 0.095);
    lock1.rotation.set(0.45, 0, -0.4);
    const lock2 = new THREE.Mesh(lockGeo, this.hairMat);
    lock2.position.set(0.052, 0.19, 0.092);
    lock2.rotation.set(0.5, 0, 0.35);
    grp.add(lock1, lock2);
    return grp;
  }

  private buildHairShoulderBob(): THREE.Group {
    const grp = this.buildHairSweptClassic();
    const sideGeo = new THREE.CapsuleGeometry(0.038, 0.13, 2, 5);
    applyBakedVertexAO(sideGeo);
    const leftSide = new THREE.Mesh(sideGeo, this.hairMat);
    leftSide.position.set(0.102, 0.085, -0.015);
    const rightSide = new THREE.Mesh(sideGeo, this.hairMat);
    rightSide.position.set(-0.102, 0.085, -0.015);
    grp.add(leftSide, rightSide);
    return grp;
  }

  private buildHairBunPonytail(): THREE.Group {
    const grp = this.buildHairSweptClassic();
    const bunGeo = new THREE.SphereGeometry(0.052, 6, 5);
    applyBakedVertexAO(bunGeo);
    const bun = new THREE.Mesh(bunGeo, this.hairMat);
    bun.position.set(0, 0.155, -0.138);
    grp.add(bun);
    return grp;
  }

  private buildTortoiseshellGlasses(): THREE.Group {
    const grp = new THREE.Group();
    const rimGeo = new THREE.TorusGeometry(0.028, 0.0045, 4, 9);
    const leftRim = new THREE.Mesh(rimGeo, this.leatherMat);
    leftRim.position.set(0.044, 0.125, 0.118);
    const rightRim = new THREE.Mesh(rimGeo, this.leatherMat);
    rightRim.position.set(-0.044, 0.125, 0.118);

    const bridgeGeo = new THREE.BoxGeometry(0.026, 0.006, 0.006);
    const bridge = new THREE.Mesh(bridgeGeo, this.leatherMat);
    bridge.position.set(0, 0.13, 0.118);
    grp.add(leftRim, rightRim, bridge);
    return grp;
  }

  private buildClassicAviators(): THREE.Group {
    const grp = new THREE.Group();
    const lensGeo = new THREE.CylinderGeometry(0.027, 0.027, 0.004, 8);
    lensGeo.rotateX(Math.PI * 0.5);
    const leftLens = new THREE.Mesh(lensGeo, this.glassLensMat);
    leftLens.position.set(0.044, 0.124, 0.12);
    const rightLens = new THREE.Mesh(lensGeo, this.glassLensMat);
    rightLens.position.set(-0.044, 0.124, 0.12);

    const barGeo = new THREE.BoxGeometry(0.095, 0.005, 0.005);
    const topBar = new THREE.Mesh(barGeo, this.brassMat);
    topBar.position.set(0, 0.146, 0.12);
    grp.add(leftLens, rightLens, topBar);
    return grp;
  }

  private buildVintageFedora(): THREE.Group {
    const grp = new THREE.Group();
    const brimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.014, 10);
    applyBakedVertexAO(brimGeo);
    const brim = new THREE.Mesh(brimGeo, this.secondaryClothMat);
    brim.position.set(0, 0.205, 0);
    brim.rotation.set(-0.08, 0, 0);

    const crownGeo = new THREE.CylinderGeometry(0.105, 0.125, 0.1, 10);
    applyBakedVertexAO(crownGeo);
    const crown = new THREE.Mesh(crownGeo, this.primaryClothMat);
    crown.position.set(0, 0.255, -0.005);
    crown.rotation.set(-0.08, 0, 0);

    const bandGeo = new THREE.CylinderGeometry(0.127, 0.127, 0.022, 10);
    const band = new THREE.Mesh(bandGeo, this.leatherMat);
    band.position.set(0, 0.218, -0.003);
    band.rotation.set(-0.08, 0, 0);

    grp.add(brim, crown, band);
    return grp;
  }

  private buildNewsboyCap(): THREE.Group {
    const grp = new THREE.Group();
    const domeGeo = new THREE.SphereGeometry(0.135, 8, 6);
    applyBakedVertexAO(domeGeo);
    const dome = new THREE.Mesh(domeGeo, this.secondaryClothMat);
    dome.position.set(0, 0.21, -0.01);
    dome.scale.set(1.05, 0.55, 1.15);

    const visorGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.012, 8);
    const visor = new THREE.Mesh(visorGeo, this.leatherMat);
    visor.position.set(0, 0.195, 0.065);
    grp.add(dome, visor);
    return grp;
  }

  private buildPressScarf(): THREE.Group {
    const grp = new THREE.Group();
    const ringGeo = new THREE.TorusGeometry(0.105, 0.032, 4, 10);
    ringGeo.rotateX(Math.PI * 0.5);
    applyBakedVertexAO(ringGeo);
    const ring = new THREE.Mesh(ringGeo, this.badgeAccentMat);
    ring.position.set(0, 0.45, 0.01);

    const tailGeo = new THREE.BoxGeometry(0.052, 0.18, 0.022);
    applyBakedVertexAO(tailGeo);
    const tail = new THREE.Mesh(tailGeo, this.badgeAccentMat);
    tail.position.set(0.045, 0.34, 0.125);
    grp.add(ring, tail);
    return grp;
  }

  private buildBrassWristwatch(): THREE.Group {
    const grp = new THREE.Group();
    const strapGeo = new THREE.CylinderGeometry(0.047, 0.047, 0.024, 8);
    const strap = new THREE.Mesh(strapGeo, this.leatherMat);
    strap.position.set(0, -0.175, 0);

    const dialGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.012, 8);
    dialGeo.rotateZ(Math.PI * 0.5);
    const dial = new THREE.Mesh(dialGeo, this.brassMat);
    dial.position.set(0.044, -0.175, 0);
    grp.add(strap, dial);
    return grp;
  }

  private buildHeldFlashlight(): THREE.Group {
    const grp = new THREE.Group();
    const bodyGeo = new THREE.CylinderGeometry(0.02, 0.018, 0.16, 8);
    bodyGeo.rotateX(Math.PI * 0.5);
    applyBakedVertexAO(bodyGeo);
    const body = new THREE.Mesh(bodyGeo, this.brassMat);
    body.position.set(0, -0.01, -0.04);

    const bezelGeo = new THREE.CylinderGeometry(0.028, 0.02, 0.04, 8);
    bezelGeo.rotateX(Math.PI * 0.5);
    const bezel = new THREE.Mesh(bezelGeo, this.leatherMat);
    bezel.position.set(0, -0.01, -0.13);
    grp.add(body, bezel);
    return grp;
  }

  private buildHeldSlrCamera(): THREE.Group {
    const grp = new THREE.Group();
    const bodyGeo = new THREE.BoxGeometry(0.11, 0.072, 0.048);
    applyBakedVertexAO(bodyGeo);
    const body = new THREE.Mesh(bodyGeo, this.leatherMat);
    body.position.set(0, -0.01, -0.04);

    const lensGeo = new THREE.CylinderGeometry(0.026, 0.028, 0.055, 8);
    lensGeo.rotateX(Math.PI * 0.5);
    const lens = new THREE.Mesh(lensGeo, this.brassMat);
    lens.position.set(0, -0.01, -0.085);
    grp.add(body, lens);
    return grp;
  }

  private buildHeldMagnifyingLoupe(): THREE.Group {
    const grp = new THREE.Group();
    const handleGeo = new THREE.CylinderGeometry(0.01, 0.012, 0.11, 8);
    const handle = new THREE.Mesh(handleGeo, this.leatherMat);
    handle.position.set(0, -0.03, -0.03);

    const ringGeo = new THREE.TorusGeometry(0.038, 0.006, 4, 9);
    const ring = new THREE.Mesh(ringGeo, this.brassMat);
    ring.position.set(0, -0.11, -0.03);
    grp.add(handle, ring);
    return grp;
  }

  private buildHeldWalkieTalkie(): THREE.Group {
    const grp = new THREE.Group();
    const boxGeo = new THREE.BoxGeometry(0.052, 0.12, 0.036);
    applyBakedVertexAO(boxGeo);
    const box = new THREE.Mesh(boxGeo, this.leatherMat);
    box.position.set(0, -0.03, -0.03);

    const antGeo = new THREE.CylinderGeometry(0.004, 0.005, 0.09, 6);
    const ant = new THREE.Mesh(antGeo, this.brassMat);
    ant.position.set(0.015, 0.07, -0.03);
    grp.add(box, ant);
    return grp;
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    this.skinMat.dispose();
    this.hairMat.dispose();
    this.primaryClothMat.dispose();
    this.secondaryClothMat.dispose();
    this.trouserMat.dispose();
    this.shirtMat.dispose();
    this.leatherMat.dispose();
    this.brassMat.dispose();
    this.eyeWhiteMat.dispose();
    this.eyeIrisMat.dispose();
    this.badgeAccentMat.dispose();
    this.glassLensMat.dispose();
  }
}
