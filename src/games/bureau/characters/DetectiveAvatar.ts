import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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

export const DETECTIVE_WARDROBE_STORAGE_KEY = 'studio_arcade_bureau_wardrobe_v1';

export interface SkinTonePreset {
  readonly index: number;
  readonly label: string;
  readonly hex: string;
}

export interface HairColorPreset {
  readonly index: number;
  readonly label: string;
  readonly hex: string;
}

export interface OutfitColorPreset {
  readonly id: DetectiveOutfitColor;
  readonly label: string;
  readonly primaryHex: string;
  readonly secondaryHex: string;
  readonly trouserHex: string;
}

export interface RoleBadgePreset {
  readonly id: DetectiveRoleBadge;
  readonly label: string;
  readonly code: string;
  readonly specialty: string;
  readonly subtitle: string;
  readonly accentHex: string;
}

export const DETECTIVE_SKIN_TONES: readonly SkinTonePreset[] = [
  { index: 0, label: 'Warm Amber', hex: '#C68B63' },
  { index: 1, label: 'Deccan Bronze', hex: '#9D6444' },
  { index: 2, label: 'Rich Espresso', hex: '#5E3824' },
  { index: 3, label: 'Golden Olive', hex: '#D7A37C' },
  { index: 4, label: 'Sandstone Fair', hex: '#E6BDA0' },
  { index: 5, label: 'Deep Umber', hex: '#432719' },
];

export const DETECTIVE_HAIR_COLORS: readonly HairColorPreset[] = [
  { index: 0, label: 'Raven Black', hex: '#18171A' },
  { index: 1, label: 'Dark Espresso', hex: '#332219' },
  { index: 2, label: 'Warm Chestnut', hex: '#5A3624' },
  { index: 3, label: 'Auburn Copper', hex: '#7A3421' },
  { index: 4, label: 'Salt & Pepper', hex: '#7C7F85' },
];

export const DETECTIVE_HAIRSTYLE_META: Readonly<
  Record<DetectiveHairstyle, { readonly label: string }>
> = {
  swept_classic: { label: 'Swept Classic' },
  curly_volume: { label: 'Curly Volume' },
  short_fade: { label: 'Short Taper' },
  messy_detective: { label: 'Late-Shift Wave' },
  shoulder_bob: { label: 'Structured Bob' },
  bun_ponytail: { label: 'Tied Bun' },
};

export const DETECTIVE_OUTFIT_META: Readonly<
  Record<
    DetectiveOutfit,
    {
      readonly label: string;
      readonly subtitle: string;
      readonly description: string;
    }
  >
> = {
  trench_coat: {
    label: 'Classic Trench Coat',
    subtitle: 'Belted Monsoon Gabardine',
    description: 'Belted monsoon gabardine with upturned storm collar',
  },
  suspenders_shirt: {
    label: 'Rolled-Sleeve Oxford',
    subtitle: 'Field Shirt & Leather Braces',
    description: 'Crisp field shirt with leather braces & noir tie',
  },
  corduroy_blazer: {
    label: 'Corduroy Blazer',
    subtitle: 'Tailored Deccan Jacket',
    description: 'Tailored Deccan investigative jacket over waistcoat',
  },
  deccan_field_jacket: {
    label: 'Deccan Field Jacket',
    subtitle: 'Railway-Yard Utility Coat',
    description: 'Weatherproof railway-yard utility coat with storm pockets',
  },
};

export const DETECTIVE_OUTFIT_COLORS: Readonly<
  Record<DetectiveOutfitColor, OutfitColorPreset>
> = {
  camel: {
    id: 'camel',
    label: 'Monsoon Camel',
    primaryHex: '#A6835C',
    secondaryHex: '#7A5E40',
    trouserHex: '#2D2823',
  },
  charcoal: {
    id: 'charcoal',
    label: 'Obsidian Charcoal',
    primaryHex: '#2E3138',
    secondaryHex: '#1F2126',
    trouserHex: '#181A1E',
  },
  olive: {
    id: 'olive',
    label: 'Railway Olive',
    primaryHex: '#4E5847',
    secondaryHex: '#373F32',
    trouserHex: '#232620',
  },
  navy: {
    id: 'navy',
    label: 'Midnight Navy',
    primaryHex: '#273347',
    secondaryHex: '#1B2331',
    trouserHex: '#171C24',
  },
  oxblood: {
    id: 'oxblood',
    label: 'Oxblood Coat',
    primaryHex: '#5E2727',
    secondaryHex: '#421A1A',
    trouserHex: '#241B1B',
  },
  slate: {
    id: 'slate',
    label: 'Weathered Slate',
    primaryHex: '#59636E',
    secondaryHex: '#3E464E',
    trouserHex: '#22262B',
  },
};

export const DETECTIVE_ACCESSORY_META: Readonly<
  Record<DetectiveAccessory, { readonly label: string }>
> = {
  none: { label: 'None' },
  tortoiseshell_glasses: { label: 'Tortoiseshell Frames' },
  classic_aviators: { label: 'Wire Aviators' },
  vintage_fedora: { label: 'Noir Trilby Hat' },
  newsboy_cap: { label: 'Flat Tweed Cap' },
  press_scarf: { label: 'Woven Wool Scarf' },
  brass_wristwatch: { label: '11:42 Brass Watch' },
};

export const DETECTIVE_ROLE_BADGE_META: Readonly<
  Record<DetectiveRoleBadge, RoleBadgePreset>
> = {
  lead_investigator: {
    id: 'lead_investigator',
    label: 'Lead Investigator',
    code: 'B13-LEAD',
    specialty: 'Corkboard Deduction & Case Synthesis',
    subtitle: 'Corkboard Deduction & Case Synthesis',
    accentHex: '#D4A359',
  },
  darkroom_tech: {
    id: 'darkroom_tech',
    label: 'Darkroom Technician',
    code: 'B13-OPTIC',
    specialty: 'Darkroom Trays & Telephoto Enlarger',
    subtitle: 'Darkroom Trays & Telephoto Enlarger',
    accentHex: '#C23B22',
  },
  audio_analyst: {
    id: 'audio_analyst',
    label: 'Audio Analyst',
    code: 'B13-SIGNAL',
    specialty: 'Reel-to-Reel Tape & Radio Frequency',
    subtitle: 'Reel-to-Reel Tape & Radio Frequency',
    accentHex: '#5B8C6E',
  },
  field_scout: {
    id: 'field_scout',
    label: 'Field Scout',
    code: 'B13-RECON',
    specialty: 'Secunderabad Yard & Mortuary Recon',
    subtitle: 'Secunderabad Yard & Mortuary Recon',
    accentHex: '#6A8CAF',
  },
  archivist: {
    id: 'archivist',
    label: 'Forensic Archivist',
    code: 'B13-INDEX',
    specialty: '2004 CRT Terminal & Railway Logs',
    subtitle: '2004 CRT Terminal & Railway Logs',
    accentHex: '#A87CA0',
  },
};

export const DETECTIVE_HELD_TOOL_META: Readonly<
  Record<DetectiveHeldTool, { readonly label: string }>
> = {
  flashlight: { label: 'Brass Torch' },
  slr_camera: { label: '35mm SLR Camera' },
  magnifying_loupe: { label: 'Forensic Loupe' },
  walkie_talkie: { label: 'Field Walkie-Talkie' },
};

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
 * Counts currently visible renderable triangles in a `DetectiveAvatar` hierarchy.
 * Target budget: ~1,800–2,400 triangles per character (`[1600, 2450]`).
 */
export function countDetectiveTriangles(root: THREE.Object3D): number {
  let triangles = 0;
  root.traverseVisible((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      const geo = obj.geometry as THREE.BufferGeometry;
      if (geo.index) {
        triangles += Math.floor(geo.index.count / 3);
      } else {
        const pos = geo.getAttribute('position');
        if (pos) {
          triangles += Math.floor(pos.count / 3);
        }
      }
    }
  });
  return triangles;
}

/**
 * Loads the player's saved Bureau 13 detective wardrobe from `localStorage`,
 * falling back to `DEFAULT_DETECTIVE_WARDROBE_CONFIG` if missing or invalid.
 */
export function loadDetectiveWardrobeFromStorage(
  storage?: Pick<Storage, 'getItem'> | null
): DetectiveWardrobeConfig {
  try {
    const store =
      storage ??
      (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(DETECTIVE_WARDROBE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DETECTIVE_WARDROBE_CONFIG };
    const parsed = JSON.parse(raw);
    const validated = DetectiveWardrobeConfigSchema.safeParse(parsed);
    if (validated.success) {
      return validated.data;
    }
  } catch {
    // Ignore storage read errors in private/restricted contexts
  }
  return { ...DEFAULT_DETECTIVE_WARDROBE_CONFIG };
}

/**
 * Persists the player's Bureau 13 detective wardrobe to `localStorage`.
 */
export function saveDetectiveWardrobeToStorage(
  config: DetectiveWardrobeConfig,
  storage?: Pick<Storage, 'setItem'> | null
): DetectiveWardrobeConfig {
  const validated = DetectiveWardrobeConfigSchema.parse(config);
  try {
    const store =
      storage ??
      (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(DETECTIVE_WARDROBE_STORAGE_KEY, JSON.stringify(validated));
  } catch {
    // Ignore quota/private mode errors
  }
  return validated;
}

/**
 * Generates a curated random detective look (used by the "Randomize Detective" button).
 */
export function randomizeDetectiveWardrobe(
  seed = Math.random()
): DetectiveWardrobeConfig {
  const s1 = Math.abs(Math.sin(seed * 91.7 + 1.3));
  const s2 = Math.abs(Math.sin(seed * 173.3 + 2.9));
  const s3 = Math.abs(Math.sin(seed * 251.1 + 4.7));
  const s4 = Math.abs(Math.sin(seed * 337.9 + 7.1));
  const s5 = Math.abs(Math.sin(seed * 419.3 + 11.3));
  const s6 = Math.abs(Math.sin(seed * 503.7 + 13.7));
  const s7 = Math.abs(Math.sin(seed * 613.1 + 17.9));
  const s8 = Math.abs(Math.sin(seed * 727.3 + 23.1));

  const hairstyles = Object.keys(
    DETECTIVE_HAIRSTYLE_META
  ) as DetectiveHairstyle[];
  const outfits = Object.keys(DETECTIVE_OUTFIT_META) as DetectiveOutfit[];
  const outfitColors = Object.keys(
    DETECTIVE_OUTFIT_COLORS
  ) as DetectiveOutfitColor[];
  const accessories = Object.keys(
    DETECTIVE_ACCESSORY_META
  ) as DetectiveAccessory[];
  const roleBadges = Object.keys(
    DETECTIVE_ROLE_BADGE_META
  ) as DetectiveRoleBadge[];
  const heldTools = Object.keys(
    DETECTIVE_HELD_TOOL_META
  ) as DetectiveHeldTool[];

  return {
    skinToneIdx: Math.floor(s1 * DETECTIVE_SKIN_TONES.length) % 6,
    hairstyle: hairstyles[Math.floor(s2 * hairstyles.length)]!,
    hairColorIdx: Math.floor(s3 * DETECTIVE_HAIR_COLORS.length) % 5,
    outfit: outfits[Math.floor(s4 * outfits.length)]!,
    outfitColor: outfitColors[Math.floor(s5 * outfitColors.length)]!,
    accessory: accessories[Math.floor(s6 * accessories.length)]!,
    roleBadge: roleBadges[Math.floor(s7 * roleBadges.length)]!,
    heldTool: heldTools[Math.floor(s8 * heldTools.length)]!,
  };
}

/**
 * Normalizes a sculpted sub-geometry (non-indexed, position/normal/uv/color with baked AO)
 * and optionally tints its vertex colors by `tintHex` so multiple materials on the same joint
 * can be merged into a single draw call.
 */
function prepareSculptedPart(
  rawGeo: THREE.BufferGeometry,
  options?: {
    readonly pos?: readonly [number, number, number];
    readonly rot?: readonly [number, number, number];
    readonly scale?: readonly [number, number, number];
    readonly minCreaseFactor?: number;
    readonly floorY?: number;
    readonly ceilingY?: number;
    readonly tintHex?: string;
  }
): THREE.BufferGeometry {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  if (options?.scale) {
    geo.scale(options.scale[0], options.scale[1], options.scale[2]);
  }
  if (options?.rot) {
    if (options.rot[0]) geo.rotateX(options.rot[0]);
    if (options.rot[1]) geo.rotateY(options.rot[1]);
    if (options.rot[2]) geo.rotateZ(options.rot[2]);
  }
  if (options?.pos) {
    geo.translate(options.pos[0], options.pos[1], options.pos[2]);
  }

  geo.computeVertexNormals();
  if (!geo.getAttribute('uv')) {
    const count = geo.getAttribute('position').count;
    geo.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(count * 2), 2)
    );
  }

  applyBakedVertexAO(geo, {
    floorY: options?.floorY ?? -0.45,
    ceilingY: options?.ceilingY ?? 0.45,
    roomHalfWidth: 0.35,
    roomHalfDepth: 0.35,
    minCreaseFactor: options?.minCreaseFactor ?? 0.62,
  });

  if (options?.tintHex) {
    const tint = new THREE.Color(options.tintHex);
    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute;
    if (colorAttr) {
      for (let i = 0; i < colorAttr.count; i++) {
        colorAttr.setXYZ(
          i,
          colorAttr.getX(i) * tint.r,
          colorAttr.getY(i) * tint.g,
          colorAttr.getZ(i) * tint.b
        );
      }
      colorAttr.needsUpdate = true;
    }
  }

  return geo;
}

function buildMergedSculptMesh(
  name: string,
  parts: THREE.BufferGeometry[],
  material: THREE.Material,
  castShadow = true
): THREE.Mesh {
  const merged = mergeGeometries(parts, false);
  for (const part of parts) {
    part.dispose();
  }
  if (!merged) {
    throw new Error(`DetectiveAvatar: failed to merge sculpt parts for ${name}`);
  }
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Generates a deterministic procedural diagonal gabardine twill / woven wool normal map
 * so coats, blazers, trousers, and hats catch tungsten key and slate rim lights with tactile cloth weave.
 */
function buildWovenFabricNormalTexture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const twillPhase = ((x * 2 + y) % 8) / 8;
      const crossWeave = ((x - y * 2 + 64) % 8) / 8;
      const dx = Math.sin(twillPhase * Math.PI * 2) * 0.22;
      const dy = Math.cos(crossWeave * Math.PI * 2) * 0.22;
      const nx = Math.max(0, Math.min(255, Math.round((dx * 0.5 + 0.5) * 255)));
      const ny = Math.max(0, Math.min(255, Math.round((dy * 0.5 + 0.5) * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = nx;
      data[idx + 1] = ny;
      data[idx + 2] = 246;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a subtle pebbled leather grain normal map for Oxford shoes, satchels, belts, and straps.
 */
function buildLeatherGrainNormalTexture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h1 = Math.sin(x * 0.85 + Math.cos(y * 0.72) * 1.6);
      const h2 = Math.cos(y * 0.91 - Math.sin(x * 0.64) * 1.5);
      const nx = Math.max(0, Math.min(255, Math.round(128 + h1 * 18)));
      const ny = Math.max(0, Math.min(255, Math.round(128 + h2 * 18)));
      const idx = (y * size + x) * 4;
      data[idx] = nx;
      data[idx + 1] = ny;
      data[idx + 2] = 248;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft radial contact shadow texture placed beneath the detective's shoes
 * so characters always look physically grounded to the floorboards.
 */
function buildCharacterContactShadowTexture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const half = size * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / (half * 0.82);
      const dy = (y - half) / (half * 0.95);
      const r = Math.min(1, Math.hypot(dx, dy));
      const alpha = Math.pow(1 - r, 2.1);
      const idx = (y * size + x) * 4;
      data[idx] = 7;
      data[idx + 1] = 7;
      data[idx + 2] = 9;
      data[idx + 3] = Math.round(alpha * 185);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural Sculpted Detective Rig (`DetectiveAvatar.ts`).
 *
 * Phase 2 Overhaul:
 * - Natural adult anatomical proportions (sculpted V-taper torso, defined collarbone/neck,
 *   articulated elbows/knees, contoured palms/thumbs/fingers, tailored Oxford shoes with heels/soles).
 * - Sculpted facial anatomy (brow ridge, recessed eye sockets, cheekbone contour, nose bridge & tip,
 *   defined jawline & chin, outer ear helix, sclera + iris + dark pupil + specular catchlight,
 *   blinking eyelids, and multi-layered volume hair).
 * - Procedural woven gabardine twill & leather grain normal maps + baked vertex-color AO in folds.
 * - Grounded radial contact shadow disc under shoes so characters never float or look pasted on floors.
 * - Strictly maintains ~1,850–2,350 active triangles and ~21 merged draw calls.
 */
export class DetectiveAvatar {
  public readonly root: THREE.Group;
  public readonly joints: ArticulatedDetectiveJoints;
  private currentConfig: DetectiveWardrobeConfig;

  // Procedural micro-detail normal & contact shadow textures
  private readonly fabricNormalTex: THREE.DataTexture;
  private readonly leatherNormalTex: THREE.DataTexture;
  private readonly contactShadowTex: THREE.DataTexture;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;

  // Dynamic materials updated in-place when wardrobe slots change
  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial;
  private readonly primaryClothMat: THREE.MeshStandardMaterial;
  private readonly secondaryClothMat: THREE.MeshStandardMaterial;
  private readonly trouserMat: THREE.MeshStandardMaterial;
  private readonly shirtMat: THREE.MeshStandardMaterial;
  private readonly leatherMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly badgeAccentMat: THREE.MeshStandardMaterial;
  private readonly vertexColorDetailMat: THREE.MeshStandardMaterial;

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

    this.fabricNormalTex = buildWovenFabricNormalTexture(64);
    this.leatherNormalTex = buildLeatherGrainNormalTexture(64);
    this.contactShadowTex = buildCharacterContactShadowTexture(64);

    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    // Warm stylized skin, layered hair, and woven fabric materials with normal maps & vertex AO
    this.skinMat = new THREE.MeshStandardMaterial({
      color: '#B87A56',
      roughness: 0.56,
      metalness: 0.03,
      vertexColors: true,
    });
    this.hairMat = new THREE.MeshStandardMaterial({
      color: '#1B1918',
      roughness: 0.68,
      metalness: 0.08,
      normalMap: this.fabricNormalTex,
      normalScale: new THREE.Vector2(0.18, 0.18),
      vertexColors: true,
    });
    this.primaryClothMat = new THREE.MeshStandardMaterial({
      color: '#A6835C',
      roughness: 0.82,
      metalness: 0.05,
      normalMap: this.fabricNormalTex,
      normalScale: new THREE.Vector2(0.32, 0.32),
      vertexColors: true,
    });
    this.secondaryClothMat = new THREE.MeshStandardMaterial({
      color: '#7A5E40',
      roughness: 0.78,
      metalness: 0.06,
      normalMap: this.fabricNormalTex,
      normalScale: new THREE.Vector2(0.36, 0.36),
      vertexColors: true,
    });
    this.trouserMat = new THREE.MeshStandardMaterial({
      color: '#2D2823',
      roughness: 0.84,
      metalness: 0.04,
      normalMap: this.fabricNormalTex,
      normalScale: new THREE.Vector2(0.28, 0.28),
      vertexColors: true,
    });
    this.shirtMat = new THREE.MeshStandardMaterial({
      color: '#E8E2D5',
      roughness: 0.74,
      metalness: 0.02,
      normalMap: this.fabricNormalTex,
      normalScale: new THREE.Vector2(0.22, 0.22),
      vertexColors: true,
    });
    this.leatherMat = new THREE.MeshStandardMaterial({
      color: '#3B2316',
      roughness: 0.44,
      metalness: 0.14,
      normalMap: this.leatherNormalTex,
      normalScale: new THREE.Vector2(0.3, 0.3),
      vertexColors: true,
    });
    this.brassMat = new THREE.MeshStandardMaterial({
      color: '#D4A359',
      roughness: 0.26,
      metalness: 0.86,
      vertexColors: true,
    });
    this.badgeAccentMat = new THREE.MeshStandardMaterial({
      color: '#D4A359',
      roughness: 0.32,
      metalness: 0.68,
      vertexColors: true,
    });
    // Shared vertex-colored detail material for multi-material static props (eyes, satchel+brass+collar, tools, accessories)
    this.vertexColorDetailMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.38,
      metalness: 0.16,
      normalMap: this.leatherNormalTex,
      normalScale: new THREE.Vector2(0.22, 0.22),
      vertexColors: true,
    });

    this.root = new THREE.Group();
    this.root.name = 'BureauStylizedDetectiveRig';

    // Grounded Contact Shadow Plane beneath shoes (2 tris, 1 draw call)
    const contactShadowGeo = new THREE.PlaneGeometry(0.68, 0.68);
    contactShadowGeo.rotateX(-Math.PI * 0.5);
    const contactShadowMesh = new THREE.Mesh(
      contactShadowGeo,
      this.contactShadowMat
    );
    contactShadowMesh.name = 'DetectiveContactShadowDisc';
    contactShadowMesh.position.set(0, 0.004, 0.01);
    contactShadowMesh.castShadow = false;
    contactShadowMesh.receiveShadow = false;
    this.root.add(contactShadowMesh);

    // =========================================================================
    // 1. PELVIS & ANATOMICAL V-TAPER SPINE HIERARCHY
    // =========================================================================
    const pelvisPivot = new THREE.Group();
    pelvisPivot.name = 'PelvisPivot';
    pelvisPivot.position.set(0, 0.86, 0);
    this.root.add(pelvisPivot);

    // Contoured hip/pelvis with trouser waistband
    const pelvisMesh = buildMergedSculptMesh(
      'SculptedPelvisAndWaistband',
      [
        prepareSculptedPart(new THREE.CapsuleGeometry(0.144, 0.095, 1, 6), {
          scale: [1.04, 0.96, 0.78],
          minCreaseFactor: 0.64,
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.15, 0.146, 0.048, 6), {
          pos: [0, 0.06, 0],
          scale: [1.04, 1.0, 0.78],
          minCreaseFactor: 0.58,
        }),
      ],
      this.trouserMat
    );
    pelvisPivot.add(pelvisMesh);

    const spinePivot = new THREE.Group();
    spinePivot.name = 'SpinePivot';
    spinePivot.position.set(0, 0.08, 0);
    pelvisPivot.add(spinePivot);

    // Merged Oxford Shirt Collar/Placket + Crossbody Leather Satchel & Belt + Brass Buckles/Buttons (1 single draw call!)
    const spineDetailsMesh = buildMergedSculptMesh(
      'MergedSpineCollarSatchelAndBrass',
      [
        // Oxford shirt collar column, left/right point collar wings, and chest placket (#E8E2D5)
        prepareSculptedPart(
          new THREE.CylinderGeometry(0.078, 0.094, 0.13, 6),
          {
            pos: [0, 0.425, 0.016],
            scale: [1.02, 1.0, 0.92],
            tintHex: '#E8E2D5',
          }
        ),
        prepareSculptedPart(new THREE.BoxGeometry(0.048, 0.052, 0.022), {
          pos: [0.044, 0.432, 0.086],
          rot: [0.15, 0.28, -0.34],
          tintHex: '#E8E2D5',
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.048, 0.052, 0.022), {
          pos: [-0.044, 0.432, 0.086],
          rot: [0.15, -0.28, 0.34],
          tintHex: '#E8E2D5',
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.105, 0.21, 0.032), {
          pos: [0, 0.32, 0.114],
          tintHex: '#E8E2D5',
        }),
        // Crossbody shoulder strap, hip forensic satchel body, rounded flap, waist belt, and badge wallet (#3B2316)
        prepareSculptedPart(new THREE.TorusGeometry(0.222, 0.016, 4, 7), {
          pos: [0.01, 0.22, 0.004],
          rot: [0.16, 0.34, -0.58],
          scale: [0.84, 1.24, 0.66],
          tintHex: '#3B2316',
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.088, 0.165, 0.185), {
          pos: [-0.196, -0.015, 0.02],
          rot: [0, 0, 0.08],
          tintHex: '#3B2316',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.046, 0.046, 0.188, 6), {
          pos: [-0.198, 0.068, 0.02],
          rot: [Math.PI * 0.5, 0, 0.08],
          tintHex: '#3B2316',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.156, 0.156, 0.036, 7), {
          pos: [0, 0.018, 0],
          scale: [1.08, 1.0, 0.77],
          tintHex: '#3B2316',
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.05, 0.066, 0.012), {
          pos: [0.092, 0.315, 0.136],
          rot: [-0.08, 0.12, 0],
          tintHex: '#3B2316',
        }),
        // Brass belt buckle, satchel clasp, and double-breasted coat buttons (#D4A359)
        prepareSculptedPart(new THREE.BoxGeometry(0.044, 0.044, 0.016), {
          pos: [0, 0.018, 0.122],
          tintHex: '#D4A359',
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.018, 0.034, 0.038), {
          pos: [-0.242, 0.012, 0.02],
          tintHex: '#D4A359',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 5), {
          pos: [0.048, 0.22, 0.136],
          rot: [Math.PI * 0.5, 0, 0],
          tintHex: '#D4A359',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 5), {
          pos: [-0.048, 0.22, 0.136],
          rot: [Math.PI * 0.5, 0, 0],
          tintHex: '#D4A359',
        }),
      ],
      this.vertexColorDetailMat
    );
    spinePivot.add(spineDetailsMesh);

    // Bureau 13 Role Badge Crest on Left Chest Lapel (colored dynamically by active roleBadge)
    const badgeCrestGeo = prepareSculptedPart(
      new THREE.CylinderGeometry(0.021, 0.021, 0.014, 6),
      {
        pos: [0.092, 0.322, 0.141],
        rot: [Math.PI * 0.5, 0, 0],
      }
    );
    const badgeCrestMesh = new THREE.Mesh(badgeCrestGeo, this.badgeAccentMat);
    badgeCrestMesh.name = 'Bureau13RoleBadgeCrest';
    spinePivot.add(badgeCrestMesh);

    // 4 Layered Tailored Outfit Variants on Spine (each includes the sculpted V-taper Lathe torso core = 1 mesh per outfit!)
    this.outfitVariants = {
      trench_coat: this.buildTrenchCoatGroup(),
      suspenders_shirt: this.buildSuspendersShirtGroup(),
      corduroy_blazer: this.buildCorduroyBlazerGroup(),
      deccan_field_jacket: this.buildDeccanFieldJacketGroup(),
    };
    for (const grp of Object.values(this.outfitVariants)) {
      spinePivot.add(grp);
    }

    // =========================================================================
    // 2. SCULPTED NECK, ANATOMICAL CRANIUM, FACIAL FEATURES, EYES & 6 HAIRSTYLES
    // =========================================================================
    const neckPivot = new THREE.Group();
    neckPivot.name = 'NeckPivot';
    neckPivot.position.set(0, 0.46, 0);
    spinePivot.add(neckPivot);

    const headPivot = new THREE.Group();
    headPivot.name = 'HeadPivot';
    headPivot.position.set(0, 0.09, 0);
    neckPivot.add(headPivot);

    // Sculpted anatomical head + neck column + brow ridge + cheekbones + nose bridge + nose tip + ears (1 merged skinMat mesh!)
    const headLathePoints = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.068, 0.018),
      new THREE.Vector2(0.096, 0.065),
      new THREE.Vector2(0.112, 0.125),
      new THREE.Vector2(0.114, 0.175),
      new THREE.Vector2(0.094, 0.218),
      new THREE.Vector2(0.052, 0.242),
      new THREE.Vector2(0.01, 0.248),
    ];
    const craniumMesh = buildMergedSculptMesh(
      'SculptedHeadFacialStructure',
      [
        // Sculpted neck column & trapezius transition
        prepareSculptedPart(new THREE.CylinderGeometry(0.052, 0.062, 0.105, 6), {
          pos: [0, -0.046, 0.004],
          minCreaseFactor: 0.68,
        }),
        // Main sculpted cranium & temple contour
        prepareSculptedPart(new THREE.LatheGeometry(headLathePoints, 8), {
          pos: [0, -0.005, -0.004],
          scale: [0.94, 1.0, 1.04],
          minCreaseFactor: 0.74,
          floorY: -0.02,
          ceilingY: 0.25,
        }),
        // Brow ridge & supraorbital arch above recessed eye sockets
        prepareSculptedPart(new THREE.CapsuleGeometry(0.018, 0.092, 1, 5), {
          pos: [0, 0.15, 0.098],
          rot: [0, 0, Math.PI * 0.5],
          scale: [1.0, 1.0, 0.72],
          minCreaseFactor: 0.72,
        }),
        // Left & right cheekbone malar contours
        prepareSculptedPart(new THREE.SphereGeometry(0.034, 5, 3), {
          pos: [0.054, 0.088, 0.082],
          scale: [0.85, 0.72, 0.76],
          minCreaseFactor: 0.76,
        }),
        prepareSculptedPart(new THREE.SphereGeometry(0.034, 5, 3), {
          pos: [-0.054, 0.088, 0.082],
          scale: [0.85, 0.72, 0.76],
          minCreaseFactor: 0.76,
        }),
        // Sculpted nose bridge & cartilage tip
        prepareSculptedPart(new THREE.CapsuleGeometry(0.013, 0.038, 1, 5), {
          pos: [0, 0.108, 0.114],
          rot: [-0.24, 0, 0],
          scale: [0.88, 1.0, 1.08],
          minCreaseFactor: 0.74,
        }),
        prepareSculptedPart(new THREE.SphereGeometry(0.0155, 5, 3), {
          pos: [0, 0.088, 0.125],
          scale: [1.04, 0.84, 1.05],
          minCreaseFactor: 0.74,
        }),
        // Sculpted outer ears with angled helix & earlobe
        prepareSculptedPart(new THREE.CapsuleGeometry(0.015, 0.028, 1, 4), {
          pos: [0.106, 0.106, -0.006],
          rot: [-0.14, 0.22, -0.12],
          scale: [0.58, 1.05, 0.85],
          minCreaseFactor: 0.68,
        }),
        prepareSculptedPart(new THREE.CapsuleGeometry(0.015, 0.028, 1, 4), {
          pos: [-0.106, 0.106, -0.006],
          rot: [-0.14, -0.22, 0.12],
          scale: [0.58, 1.05, 0.85],
          minCreaseFactor: 0.68,
        }),
      ],
      this.skinMat
    );
    headPivot.add(craniumMesh);

    // Articulated Jaw / Tapered Chin & Sculpted Lips merged into 1 draw call
    const jawPivot = new THREE.Group();
    jawPivot.name = 'JawPivot';
    jawPivot.position.set(0, 0.055, 0.02);
    headPivot.add(jawPivot);

    const jawMesh = buildMergedSculptMesh(
      'SculptedJawlineChinAndLips',
      [
        prepareSculptedPart(new THREE.CapsuleGeometry(0.056, 0.044, 1, 5), {
          pos: [0, -0.022, 0.038],
          rot: [0.22, 0, 0],
          scale: [1.06, 0.74, 1.04],
          minCreaseFactor: 0.72,
        }),
        prepareSculptedPart(new THREE.SphereGeometry(0.028, 5, 3), {
          pos: [0, -0.036, 0.068],
          scale: [0.95, 0.78, 0.88],
          minCreaseFactor: 0.74,
        }),
        // Sculpted lip contour with deeper crease AO
        prepareSculptedPart(new THREE.CapsuleGeometry(0.0065, 0.03, 1, 4), {
          pos: [0, 0.012, 0.088],
          rot: [0, 0, Math.PI * 0.5],
          scale: [0.85, 1.0, 0.7],
          minCreaseFactor: 0.45,
        }),
      ],
      this.skinMat,
      false
    );
    jawPivot.add(jawMesh);

    // Expressive Recessed Eyes: Sclera + Iris/Pupil + Specular Catchlights merged into 1 single draw call!
    const eyesAndCatchlightsMesh = buildMergedSculptMesh(
      'MergedEyesAndSpecularCatchlights',
      [
        // Left & right eye sclera (#F7F4EE)
        prepareSculptedPart(new THREE.SphereGeometry(0.021, 5, 4), {
          pos: [0.041, 0.126, 0.098],
          scale: [1.0, 0.92, 0.65],
          tintHex: '#F7F4EE',
          minCreaseFactor: 0.9,
        }),
        prepareSculptedPart(new THREE.SphereGeometry(0.021, 5, 4), {
          pos: [-0.041, 0.126, 0.098],
          scale: [1.0, 0.92, 0.65],
          tintHex: '#F7F4EE',
          minCreaseFactor: 0.9,
        }),
        // Left & right dark iris/pupil (#1E1511)
        prepareSculptedPart(new THREE.SphereGeometry(0.0128, 5, 3), {
          pos: [0.041, 0.126, 0.108],
          scale: [1.0, 1.02, 0.52],
          tintHex: '#1E1511',
          minCreaseFactor: 0.85,
        }),
        prepareSculptedPart(new THREE.SphereGeometry(0.0128, 5, 3), {
          pos: [-0.041, 0.126, 0.108],
          scale: [1.0, 1.02, 0.52],
          tintHex: '#1E1511',
          minCreaseFactor: 0.85,
        }),
        // Pinpoint white specular catchlights (#FFFFFF)
        prepareSculptedPart(new THREE.PlaneGeometry(0.0052, 0.0052), {
          pos: [0.041 + 0.0042, 0.126 + 0.0042, 0.1165],
          tintHex: '#FFFFFF',
          minCreaseFactor: 1.0,
        }),
        prepareSculptedPart(new THREE.PlaneGeometry(0.0052, 0.0052), {
          pos: [-0.041 + 0.0042, 0.126 + 0.0042, 0.1165],
          tintHex: '#FFFFFF',
          minCreaseFactor: 1.0,
        }),
      ],
      this.vertexColorDetailMat,
      false
    );
    headPivot.add(eyesAndCatchlightsMesh);

    // Blinking Upper Eyelids merged into 1 mesh around y = 0.126, z = 0.099 so rotating x blinks both eyes in 1 draw call!
    const leftLidGeo = prepareSculptedPart(
      new THREE.SphereGeometry(
        0.0235,
        6,
        3,
        0,
        Math.PI * 2,
        0,
        Math.PI * 0.55
      ),
      { pos: [0.041, 0, 0] }
    );
    const rightLidGeo = prepareSculptedPart(
      new THREE.SphereGeometry(
        0.0235,
        6,
        3,
        0,
        Math.PI * 2,
        0,
        Math.PI * 0.55
      ),
      { pos: [-0.041, 0, 0] }
    );
    const leftEyelidMesh = buildMergedSculptMesh(
      'MergedUpperEyelids',
      [leftLidGeo, rightLidGeo],
      this.skinMat,
      false
    );
    leftEyelidMesh.position.set(0, 0.126, 0.099);
    leftEyelidMesh.rotation.set(-1.25, 0, 0);
    const rightEyelidMesh = leftEyelidMesh;
    headPivot.add(leftEyelidMesh);

    // 6 Layered Volume Hairstyles mounted on HeadPivot (each includes sculpted eyebrows and merges into 1 single draw call!)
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

    // =========================================================================
    // 3. ARTICULATED ARMS, SCULPTED HANDS/THUMB/FINGERS & FORENSIC TOOLS
    // =========================================================================
    const buildArmChain = (side: 'left' | 'right') => {
      const signX = side === 'left' ? 1 : -1;
      const upperArmPivot = new THREE.Group();
      upperArmPivot.name = `${side}UpperArmPivot`;
      upperArmPivot.position.set(signX * 0.212, 0.395, 0);
      spinePivot.add(upperArmPivot);

      // Tailored shoulder deltoid cap + tapered upper sleeve + elbow joint fold (1 merged mesh)
      const upperArmMesh = buildMergedSculptMesh(
        `${side}SculptedUpperSleeve`,
        [
          prepareSculptedPart(new THREE.SphereGeometry(0.058, 6, 4), {
            pos: [-signX * 0.012, 0.012, 0],
            scale: [1.08, 0.94, 0.96],
          }),
          prepareSculptedPart(
            new THREE.CylinderGeometry(0.054, 0.045, 0.23, 6),
            {
              pos: [0, -0.115, 0],
              scale: [1.0, 1.0, 0.96],
            }
          ),
          prepareSculptedPart(new THREE.SphereGeometry(0.045, 5, 3), {
            pos: [0, -0.228, -0.004],
          }),
        ],
        this.primaryClothMat
      );
      upperArmPivot.add(upperArmMesh);

      const forearmPivot = new THREE.Group();
      forearmPivot.name = `${side}ForearmPivot`;
      forearmPivot.position.set(0, -0.23, 0);
      upperArmPivot.add(forearmPivot);

      // Tapered forearm sleeve + structured cuff fold (1 merged mesh)
      const forearmMesh = buildMergedSculptMesh(
        `${side}SculptedForearmAndCuff`,
        [
          prepareSculptedPart(
            new THREE.CylinderGeometry(0.045, 0.036, 0.195, 6),
            {
              pos: [0, -0.098, 0],
            }
          ),
          prepareSculptedPart(
            new THREE.CylinderGeometry(0.041, 0.039, 0.038, 6),
            {
              pos: [0, -0.182, 0],
            }
          ),
        ],
        this.secondaryClothMat
      );
      forearmPivot.add(forearmMesh);

      const handSocket = new THREE.Group();
      handSocket.name = `${side}HandSocket`;
      handSocket.position.set(0, -0.218, 0);
      forearmPivot.add(handSocket);

      // Proper anatomical hand & wrist silhouette: wrist + flattened palm + opposable thumb + curled finger block
      const handMesh = buildMergedSculptMesh(
        `${side}SculptedHandAndFingers`,
        [
          prepareSculptedPart(new THREE.CylinderGeometry(0.028, 0.026, 0.032, 5), {
            pos: [0, 0.015, 0],
          }),
          prepareSculptedPart(new THREE.BoxGeometry(0.032, 0.054, 0.048), {
            pos: [0, -0.018, 0.004],
          }),
          prepareSculptedPart(new THREE.CapsuleGeometry(0.014, 0.034, 1, 4), {
            pos: [0, -0.052, 0.008],
            rot: [0.22, 0, 0],
            scale: [0.82, 1.0, 1.18],
          }),
          prepareSculptedPart(new THREE.CapsuleGeometry(0.011, 0.028, 1, 4), {
            pos: [-signX * 0.016, -0.022, 0.028],
            rot: [0.58, signX * 0.25, signX * 0.32],
          }),
        ],
        this.skinMat,
        false
      );
      handSocket.add(handMesh);

      return { upperArmPivot, forearmPivot, handSocket };
    };

    const leftArm = buildArmChain('left');
    const rightArm = buildArmChain('right');

    // Brass Wristwatch mounted on Left Forearm (1 merged vertex-colored mesh)
    this.wristWatchGroup = this.buildBrassWristwatch();
    leftArm.forearmPivot.add(this.wristWatchGroup);

    // 4 Forensic Tools mounted inside Right Hand Socket (each 1 merged vertex-colored mesh)
    this.heldToolVariants = {
      flashlight: this.buildHeldFlashlight(),
      slr_camera: this.buildHeldSlrCamera(),
      magnifying_loupe: this.buildHeldMagnifyingLoupe(),
      walkie_talkie: this.buildHeldWalkieTalkie(),
    };
    for (const toolGrp of Object.values(this.heldToolVariants)) {
      rightArm.handSocket.add(toolGrp);
    }

    // Head/Neck Eyewear & Hat Accessories (each 1 merged mesh)
    this.accessoryVariants = {
      none: new THREE.Group(),
      tortoiseshell_glasses: this.buildTortoiseshellGlasses(),
      classic_aviators: this.buildClassicAviators(),
      vintage_fedora: this.buildVintageFedora(),
      newsboy_cap: this.buildNewsboyCap(),
      press_scarf: this.buildPressScarf(),
      brass_wristwatch: new THREE.Group(),
    };
    headPivot.add(
      this.accessoryVariants.none,
      this.accessoryVariants.tortoiseshell_glasses,
      this.accessoryVariants.classic_aviators,
      this.accessoryVariants.vintage_fedora,
      this.accessoryVariants.newsboy_cap
    );
    spinePivot.add(this.accessoryVariants.press_scarf);

    // =========================================================================
    // 4. ARTICULATED LEGS WITH TAILORED TROUSER CREASES & OXFORD SHOES
    // =========================================================================
    const buildLegChain = (side: 'left' | 'right') => {
      const signX = side === 'left' ? 1 : -1;
      const upperLegPivot = new THREE.Group();
      upperLegPivot.name = `${side}UpperLegPivot`;
      upperLegPivot.position.set(signX * 0.094, -0.04, 0);
      pelvisPivot.add(upperLegPivot);

      // Tailored upper trouser thigh with front pressed crease & knee cap (1 merged mesh)
      const thighMesh = buildMergedSculptMesh(
        `${side}TailoredTrouserThigh`,
        [
          prepareSculptedPart(
            new THREE.CylinderGeometry(0.068, 0.056, 0.36, 6),
            {
              pos: [0, -0.18, 0],
              scale: [0.96, 1.0, 1.04],
            }
          ),
          prepareSculptedPart(new THREE.SphereGeometry(0.055, 5, 3), {
            pos: [0, -0.37, 0.005],
          }),
        ],
        this.trouserMat
      );
      upperLegPivot.add(thighMesh);

      const lowerLegPivot = new THREE.Group();
      lowerLegPivot.name = `${side}LowerLegPivot`;
      lowerLegPivot.position.set(0, -0.38, 0);
      upperLegPivot.add(lowerLegPivot);

      // Tapered trouser calf + turned-up trouser cuff + tailored Oxford shoe (heel block, sole welt, vamp & toe cap) merged into 1 draw call per lower leg!
      const calfAndShoeMesh = buildMergedSculptMesh(
        `${side}TailoredTrouserCalfAndOxfordShoe`,
        [
          prepareSculptedPart(
            new THREE.CylinderGeometry(0.055, 0.046, 0.32, 6),
            {
              pos: [0, -0.165, 0],
              scale: [0.95, 1.0, 1.04],
            }
          ),
          prepareSculptedPart(
            new THREE.CylinderGeometry(0.054, 0.053, 0.048, 6),
            {
              pos: [0, -0.328, 0],
            }
          ),
          // Ankle quarter & heel counter
          prepareSculptedPart(
            new THREE.CylinderGeometry(0.044, 0.048, 0.068, 6),
            {
              pos: [0, -0.365, -0.008],
              minCreaseFactor: 0.44,
            }
          ),
          // Arched leather vamp & rounded toe cap
          prepareSculptedPart(new THREE.CapsuleGeometry(0.044, 0.105, 1, 5), {
            pos: [0, -0.392, 0.042],
            rot: [Math.PI * 0.5, 0, 0],
            scale: [0.98, 1.0, 0.68],
            minCreaseFactor: 0.44,
          }),
          // Stacked leather heel block & sole welt sitting flush on y = 0
          prepareSculptedPart(new THREE.BoxGeometry(0.072, 0.024, 0.068), {
            pos: [0, -0.425, -0.015],
            minCreaseFactor: 0.32,
          }),
          prepareSculptedPart(new THREE.BoxGeometry(0.076, 0.014, 0.145), {
            pos: [0, -0.43, 0.052],
            minCreaseFactor: 0.32,
          }),
        ],
        this.trouserMat
      );
      lowerLegPivot.add(calfAndShoeMesh);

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
      leftEyelidMesh,
      rightEyelidMesh,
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

  private buildTorsoCorePart(): THREE.BufferGeometry {
    const torsoLathePoints = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.142, 0.03),
      new THREE.Vector2(0.154, 0.16),
      new THREE.Vector2(0.176, 0.31),
      new THREE.Vector2(0.186, 0.41),
      new THREE.Vector2(0.125, 0.46),
      new THREE.Vector2(0.01, 0.47),
    ];
    return prepareSculptedPart(new THREE.LatheGeometry(torsoLathePoints, 8), {
      scale: [1.08, 1.0, 0.74],
      minCreaseFactor: 0.56,
      floorY: 0,
      ceilingY: 0.48,
    });
  }

  private buildTrenchCoatGroup(): THREE.Group {
    const grp = new THREE.Group();
    grp.name = 'Outfit_TrenchCoat';

    // Sculpted V-taper torso + flared lower trench coat skirt + storm flaps + collar + lapels + epaulets + belt (1 merged mesh!)
    const coatMesh = buildMergedSculptMesh(
      'TrenchCoatComplete',
      [
        this.buildTorsoCorePart(),
        prepareSculptedPart(
          new THREE.CylinderGeometry(0.165, 0.228, 0.36, 8, 1, true),
          {
            pos: [0, -0.06, 0],
            scale: [1.06, 1.0, 0.82],
            minCreaseFactor: 0.54,
          }
        ),
        prepareSculptedPart(new THREE.BoxGeometry(0.12, 0.14, 0.024), {
          pos: [-0.065, 0.31, 0.132],
          rot: [0, -0.1, 0.14],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.025, 0.12, 0.085), {
          pos: [0.168, -0.02, 0.055],
          rot: [0.35, 0, -0.12],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.025, 0.12, 0.085), {
          pos: [-0.168, -0.02, 0.055],
          rot: [0.35, 0, 0.12],
        }),
        // Belted waist, upturned storm collar, notched lapels, and epaulets (shaded with deeper crease AO)
        prepareSculptedPart(new THREE.TorusGeometry(0.162, 0.021, 4, 8), {
          pos: [0, 0.085, 0],
          rot: [Math.PI * 0.5, 0, 0],
          scale: [1.08, 1.0, 0.82],
          minCreaseFactor: 0.44,
        }),
        prepareSculptedPart(
          new THREE.CylinderGeometry(
            0.132,
            0.152,
            0.125,
            8,
            1,
            true,
            Math.PI * 0.22,
            Math.PI * 1.56
          ),
          {
            pos: [0, 0.425, -0.012],
            minCreaseFactor: 0.46,
          }
        ),
        prepareSculptedPart(new THREE.BoxGeometry(0.058, 0.22, 0.024), {
          pos: [0.064, 0.295, 0.132],
          rot: [-0.04, 0.14, -0.22],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.058, 0.22, 0.024), {
          pos: [-0.064, 0.295, 0.132],
          rot: [-0.04, -0.14, 0.22],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.085, 0.016, 0.044), {
          pos: [0.148, 0.432, 0],
          rot: [0, 0, -0.18],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.085, 0.016, 0.044), {
          pos: [-0.148, 0.432, 0],
          rot: [0, 0, 0.18],
          minCreaseFactor: 0.46,
        }),
      ],
      this.primaryClothMat
    );
    grp.add(coatMesh);
    return grp;
  }

  private buildSuspendersShirtGroup(): THREE.Group {
    const grp = new THREE.Group();
    grp.name = 'Outfit_SuspendersShirt';

    const shirtAndTieMesh = buildMergedSculptMesh(
      'OxfordShirtSuspendersAndTie',
      [
        this.buildTorsoCorePart(),
        prepareSculptedPart(
          new THREE.CylinderGeometry(0.168, 0.156, 0.36, 8),
          {
            pos: [0, 0.22, 0],
            scale: [1.06, 1.0, 0.78],
          }
        ),
        prepareSculptedPart(new THREE.BoxGeometry(0.062, 0.072, 0.018), {
          pos: [-0.082, 0.26, 0.128],
        }),
        // Front & back suspenders braces + silk necktie with Windsor knot
        prepareSculptedPart(new THREE.BoxGeometry(0.026, 0.37, 0.155, 1, 2, 1), {
          pos: [0.086, 0.23, 0],
          minCreaseFactor: 0.4,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.026, 0.37, 0.155, 1, 2, 1), {
          pos: [-0.086, 0.23, 0],
          minCreaseFactor: 0.4,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.034, 0.036, 0.024), {
          pos: [0, 0.375, 0.118],
          minCreaseFactor: 0.42,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.038, 0.25, 0.018), {
          pos: [0, 0.235, 0.134],
          minCreaseFactor: 0.42,
        }),
      ],
      this.primaryClothMat
    );
    grp.add(shirtAndTieMesh);
    return grp;
  }

  private buildCorduroyBlazerGroup(): THREE.Group {
    const grp = new THREE.Group();
    grp.name = 'Outfit_CorduroyBlazer';

    const blazerMesh = buildMergedSculptMesh(
      'CorduroyBlazerComplete',
      [
        this.buildTorsoCorePart(),
        prepareSculptedPart(
          new THREE.CylinderGeometry(0.162, 0.184, 0.19, 8, 1, true),
          {
            pos: [0, 0.01, 0],
            scale: [1.06, 1.0, 0.78],
          }
        ),
        prepareSculptedPart(new THREE.BoxGeometry(0.078, 0.044, 0.024), {
          pos: [0.105, 0.06, 0.122],
          rot: [0, 0.22, 0],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.078, 0.044, 0.024), {
          pos: [-0.105, 0.06, 0.122],
          rot: [0, -0.22, 0],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.056, 0.24, 0.024), {
          pos: [0.058, 0.28, 0.132],
          rot: [0, 0.12, -0.19],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.056, 0.24, 0.024), {
          pos: [-0.058, 0.28, 0.132],
          rot: [0, -0.12, 0.19],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.095, 0.19, 0.018), {
          pos: [0, 0.19, 0.126],
          minCreaseFactor: 0.44,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.044, 0.03, 0.015), {
          pos: [-0.096, 0.312, 0.136],
          rot: [0, 0, 0.12],
          minCreaseFactor: 0.9,
        }),
      ],
      this.primaryClothMat
    );
    grp.add(blazerMesh);
    return grp;
  }

  private buildDeccanFieldJacketGroup(): THREE.Group {
    const grp = new THREE.Group();
    grp.name = 'Outfit_DeccanFieldJacket';

    const jacketMesh = buildMergedSculptMesh(
      'DeccanFieldJacketComplete',
      [
        this.buildTorsoCorePart(),
        prepareSculptedPart(
          new THREE.CylinderGeometry(0.164, 0.192, 0.22, 8, 1, true),
          {
            pos: [0, -0.01, 0],
            scale: [1.07, 1.0, 0.8],
          }
        ),
        prepareSculptedPart(new THREE.BoxGeometry(0.046, 0.38, 0.022), {
          pos: [0, 0.2, 0.134],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.068, 0.082, 0.028), {
          pos: [0.086, 0.26, 0.132],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.068, 0.082, 0.028), {
          pos: [-0.086, 0.26, 0.132],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.074, 0.088, 0.03), {
          pos: [0.092, 0.09, 0.128],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.074, 0.088, 0.03), {
          pos: [-0.092, 0.09, 0.128],
          minCreaseFactor: 0.46,
        }),
        prepareSculptedPart(
          new THREE.CylinderGeometry(0.184, 0.194, 0.115, 8),
          {
            pos: [0, 0.365, 0],
            scale: [1.08, 1.0, 0.8],
            minCreaseFactor: 0.46,
          }
        ),
      ],
      this.primaryClothMat
    );
    grp.add(jacketMesh);
    return grp;
  }

  private buildEyebrowParts(): THREE.BufferGeometry[] {
    return [
      prepareSculptedPart(new THREE.CapsuleGeometry(0.0074, 0.032, 1, 4), {
        pos: [0.042, 0.155, 0.107],
        rot: [0.08, -0.14, Math.PI * 0.45],
      }),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.0074, 0.032, 1, 4), {
        pos: [-0.042, 0.155, 0.107],
        rot: [0.08, 0.14, -Math.PI * 0.45],
      }),
    ];
  }

  private buildHairSweptClassicParts(): THREE.BufferGeometry[] {
    return [
      ...this.buildEyebrowParts(),
      prepareSculptedPart(
        new THREE.SphereGeometry(
          0.124,
          7,
          5,
          0,
          Math.PI * 2,
          0,
          Math.PI * 0.62
        ),
        {
          pos: [0, 0.128, -0.01],
          scale: [0.97, 1.02, 1.05],
        }
      ),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.036, 0.115, 1, 5), {
        pos: [0.022, 0.214, 0.066],
        rot: [0.18, 0.16, 1.32],
      }),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.028, 0.095, 1, 4), {
        pos: [-0.038, 0.206, 0.042],
        rot: [0.25, -0.22, 1.15],
      }),
      prepareSculptedPart(new THREE.BoxGeometry(0.018, 0.055, 0.028), {
        pos: [0.102, 0.118, 0.024],
      }),
      prepareSculptedPart(new THREE.BoxGeometry(0.018, 0.055, 0.028), {
        pos: [-0.102, 0.118, 0.024],
      }),
    ];
  }

  private buildHairSweptClassic(): THREE.Group {
    const grp = new THREE.Group();
    grp.add(
      buildMergedSculptMesh(
        'Hair_SweptClassic',
        this.buildHairSweptClassicParts(),
        this.hairMat
      )
    );
    return grp;
  }

  private buildHairCurlyVolume(): THREE.Group {
    const grp = new THREE.Group();
    const parts: THREE.BufferGeometry[] = [
      ...this.buildEyebrowParts(),
      prepareSculptedPart(
        new THREE.SphereGeometry(
          0.122,
          7,
          4,
          0,
          Math.PI * 2,
          0,
          Math.PI * 0.58
        ),
        {
          pos: [0, 0.132, -0.01],
        }
      ),
    ];
    const puffOffsets: readonly [number, number, number, number][] = [
      [0, 0.224, 0.022, 0.066],
      [-0.064, 0.198, 0.022, 0.056],
      [0.064, 0.198, 0.022, 0.056],
      [0, 0.192, -0.058, 0.064],
      [-0.048, 0.212, 0.066, 0.046],
      [0.048, 0.212, 0.066, 0.046],
    ];
    for (const [x, y, z, r] of puffOffsets) {
      parts.push(
        prepareSculptedPart(new THREE.SphereGeometry(r, 5, 3), {
          pos: [x, y, z],
        })
      );
    }
    grp.add(buildMergedSculptMesh('Hair_CurlyVolume', parts, this.hairMat));
    return grp;
  }

  private buildHairShortFade(): THREE.Group {
    const grp = new THREE.Group();
    const parts: THREE.BufferGeometry[] = [
      ...this.buildEyebrowParts(),
      prepareSculptedPart(
        new THREE.SphereGeometry(
          0.118,
          7,
          4,
          0,
          Math.PI * 2,
          0,
          Math.PI * 0.52
        ),
        {
          pos: [0, 0.134, -0.006],
          scale: [0.95, 0.98, 1.03],
        }
      ),
      prepareSculptedPart(
        new THREE.CylinderGeometry(0.096, 0.112, 0.078, 8),
        {
          pos: [0, 0.2, 0.004],
          scale: [0.95, 1.0, 1.05],
        }
      ),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.026, 0.088, 1, 4), {
        pos: [0, 0.218, 0.056],
        rot: [0.12, 0, Math.PI * 0.5],
      }),
    ];
    grp.add(buildMergedSculptMesh('Hair_ShortFade', parts, this.hairMat));
    return grp;
  }

  private buildHairMessyDetective(): THREE.Group {
    const grp = new THREE.Group();
    const parts = [
      ...this.buildHairSweptClassicParts(),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.021, 0.076, 1, 4), {
        pos: [-0.048, 0.194, 0.096],
        rot: [0.45, 0, -0.4],
      }),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.021, 0.076, 1, 4), {
        pos: [0.052, 0.188, 0.094],
        rot: [0.5, 0, 0.35],
      }),
    ];
    grp.add(buildMergedSculptMesh('Hair_MessyDetective', parts, this.hairMat));
    return grp;
  }

  private buildHairShoulderBob(): THREE.Group {
    const grp = new THREE.Group();
    const parts = [
      ...this.buildHairSweptClassicParts(),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.036, 0.135, 1, 4), {
        pos: [0.102, 0.082, -0.012],
        rot: [0.08, 0, -0.08],
      }),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.036, 0.135, 1, 4), {
        pos: [-0.102, 0.082, -0.012],
        rot: [0.08, 0, 0.08],
      }),
      prepareSculptedPart(new THREE.CapsuleGeometry(0.044, 0.12, 1, 4), {
        pos: [0, 0.078, -0.095],
        rot: [0.12, 0, Math.PI * 0.5],
      }),
    ];
    grp.add(buildMergedSculptMesh('Hair_ShoulderBob', parts, this.hairMat));
    return grp;
  }

  private buildHairBunPonytail(): THREE.Group {
    const grp = new THREE.Group();
    const parts = [
      ...this.buildHairSweptClassicParts(),
      prepareSculptedPart(new THREE.SphereGeometry(0.054, 6, 4), {
        pos: [0, 0.156, -0.138],
      }),
    ];
    grp.add(buildMergedSculptMesh('Hair_BunPonytail', parts, this.hairMat));
    return grp;
  }

  private buildTortoiseshellGlasses(): THREE.Group {
    const grp = new THREE.Group();
    const frameMesh = buildMergedSculptMesh(
      'Accessory_TortoiseshellGlasses',
      [
        prepareSculptedPart(new THREE.TorusGeometry(0.027, 0.0042, 4, 8), {
          pos: [0.042, 0.126, 0.118],
        }),
        prepareSculptedPart(new THREE.TorusGeometry(0.027, 0.0042, 4, 8), {
          pos: [-0.042, 0.126, 0.118],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.024, 0.0055, 0.0055), {
          pos: [0, 0.131, 0.118],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.0045, 0.0055, 0.105), {
          pos: [0.071, 0.128, 0.065],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.0045, 0.0055, 0.105), {
          pos: [-0.071, 0.128, 0.065],
        }),
      ],
      this.leatherMat,
      false
    );
    grp.add(frameMesh);
    return grp;
  }

  private buildClassicAviators(): THREE.Group {
    const grp = new THREE.Group();
    const aviatorsMesh = buildMergedSculptMesh(
      'Accessory_ClassicAviators',
      [
        prepareSculptedPart(new THREE.CylinderGeometry(0.027, 0.027, 0.004, 7), {
          pos: [0.042, 0.124, 0.12],
          rot: [Math.PI * 0.5, 0, 0],
          tintHex: '#7B9387',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.027, 0.027, 0.004, 7), {
          pos: [-0.042, 0.124, 0.12],
          rot: [Math.PI * 0.5, 0, 0],
          tintHex: '#7B9387',
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.096, 0.005, 0.005), {
          pos: [0, 0.146, 0.12],
          tintHex: '#D4A359',
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.004, 0.004, 0.105), {
          pos: [0.071, 0.128, 0.066],
          tintHex: '#D4A359',
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.004, 0.004, 0.105), {
          pos: [-0.071, 0.128, 0.066],
          tintHex: '#D4A359',
        }),
      ],
      this.vertexColorDetailMat,
      false
    );
    grp.add(aviatorsMesh);
    return grp;
  }

  private buildVintageFedora(): THREE.Group {
    const grp = new THREE.Group();
    const fedoraMesh = buildMergedSculptMesh(
      'Accessory_VintageFedora',
      [
        prepareSculptedPart(new THREE.CylinderGeometry(0.208, 0.214, 0.014, 8), {
          pos: [0, 0.205, 0],
          rot: [-0.08, 0, 0],
          scale: [0.96, 1.0, 1.06],
          minCreaseFactor: 0.48,
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.102, 0.124, 0.102, 8), {
          pos: [0, 0.256, -0.005],
          rot: [-0.08, 0, 0],
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.126, 0.126, 0.022, 8), {
          pos: [0, 0.218, -0.003],
          rot: [-0.08, 0, 0],
          minCreaseFactor: 0.34,
        }),
      ],
      this.primaryClothMat
    );
    grp.add(fedoraMesh);
    return grp;
  }

  private buildNewsboyCap(): THREE.Group {
    const grp = new THREE.Group();
    const capMesh = buildMergedSculptMesh(
      'Accessory_NewsboyCap',
      [
        prepareSculptedPart(new THREE.SphereGeometry(0.134, 7, 5), {
          pos: [0, 0.21, -0.01],
          scale: [1.05, 0.55, 1.15],
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.118, 0.118, 0.012, 7), {
          pos: [0, 0.194, 0.066],
          minCreaseFactor: 0.38,
        }),
      ],
      this.secondaryClothMat
    );
    grp.add(capMesh);
    return grp;
  }

  private buildPressScarf(): THREE.Group {
    const grp = new THREE.Group();
    const scarfMesh = buildMergedSculptMesh(
      'PressScarfWrapAndTail',
      [
        prepareSculptedPart(new THREE.TorusGeometry(0.104, 0.031, 4, 8), {
          pos: [0, 0.45, 0.01],
          rot: [Math.PI * 0.5, 0, 0],
        }),
        prepareSculptedPart(new THREE.BoxGeometry(0.052, 0.185, 0.022), {
          pos: [0.046, 0.34, 0.126],
          rot: [0, 0, -0.08],
        }),
      ],
      this.badgeAccentMat
    );
    grp.add(scarfMesh);
    return grp;
  }

  private buildBrassWristwatch(): THREE.Group {
    const grp = new THREE.Group();
    const watchMesh = buildMergedSculptMesh(
      'Accessory_BrassWristwatch',
      [
        prepareSculptedPart(new THREE.CylinderGeometry(0.044, 0.044, 0.022, 6), {
          pos: [0, -0.168, 0],
          tintHex: '#3B2316',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.021, 0.021, 0.012, 6), {
          pos: [0.042, -0.168, 0],
          rot: [0, 0, Math.PI * 0.5],
          tintHex: '#D4A359',
        }),
      ],
      this.vertexColorDetailMat,
      false
    );
    grp.add(watchMesh);
    return grp;
  }

  private buildHeldFlashlight(): THREE.Group {
    const grp = new THREE.Group();
    const torchMesh = buildMergedSculptMesh(
      'HeldTool_BrassFlashlight',
      [
        prepareSculptedPart(new THREE.CylinderGeometry(0.019, 0.017, 0.16, 6), {
          pos: [0, -0.015, -0.04],
          rot: [Math.PI * 0.5, 0, 0],
          tintHex: '#D4A359',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.028, 0.019, 0.042, 6), {
          pos: [0, -0.015, -0.132],
          rot: [Math.PI * 0.5, 0, 0],
          tintHex: '#3B2316',
        }),
      ],
      this.vertexColorDetailMat,
      false
    );
    grp.add(torchMesh);
    return grp;
  }

  private buildHeldSlrCamera(): THREE.Group {
    const grp = new THREE.Group();
    const cameraMesh = buildMergedSculptMesh(
      'HeldTool_SlrCamera',
      [
        prepareSculptedPart(new THREE.BoxGeometry(0.112, 0.072, 0.048), {
          pos: [0, -0.015, -0.042],
          tintHex: '#3B2316',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.026, 0.028, 0.056, 6), {
          pos: [0, -0.015, -0.088],
          rot: [Math.PI * 0.5, 0, 0],
          tintHex: '#D4A359',
        }),
      ],
      this.vertexColorDetailMat,
      false
    );
    grp.add(cameraMesh);
    return grp;
  }

  private buildHeldMagnifyingLoupe(): THREE.Group {
    const grp = new THREE.Group();
    const loupeMesh = buildMergedSculptMesh(
      'HeldTool_MagnifyingLoupe',
      [
        prepareSculptedPart(new THREE.CylinderGeometry(0.01, 0.012, 0.11, 6), {
          pos: [0, -0.032, -0.03],
          tintHex: '#3B2316',
        }),
        prepareSculptedPart(new THREE.TorusGeometry(0.038, 0.006, 4, 8), {
          pos: [0, -0.112, -0.03],
          tintHex: '#D4A359',
        }),
      ],
      this.vertexColorDetailMat,
      false
    );
    grp.add(loupeMesh);
    return grp;
  }

  private buildHeldWalkieTalkie(): THREE.Group {
    const grp = new THREE.Group();
    const walkieMesh = buildMergedSculptMesh(
      'HeldTool_WalkieTalkie',
      [
        prepareSculptedPart(new THREE.BoxGeometry(0.052, 0.122, 0.036), {
          pos: [0, -0.032, -0.03],
          tintHex: '#3B2316',
        }),
        prepareSculptedPart(new THREE.CylinderGeometry(0.004, 0.005, 0.092, 5), {
          pos: [0.015, 0.07, -0.03],
          tintHex: '#D4A359',
        }),
      ],
      this.vertexColorDetailMat,
      false
    );
    grp.add(walkieMesh);
    return grp;
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    this.fabricNormalTex.dispose();
    this.leatherNormalTex.dispose();
    this.contactShadowTex.dispose();
    this.contactShadowMat.dispose();
    this.skinMat.dispose();
    this.hairMat.dispose();
    this.primaryClothMat.dispose();
    this.secondaryClothMat.dispose();
    this.trouserMat.dispose();
    this.shirtMat.dispose();
    this.leatherMat.dispose();
    this.brassMat.dispose();
    this.badgeAccentMat.dispose();
    this.vertexColorDetailMat.dispose();
  }
}
