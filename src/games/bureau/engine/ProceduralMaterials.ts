import * as THREE from 'three';

/**
 * Obsidian Forensic Palette (Bureau 13: Case 01 — The Exposure)
 * Strictly natural, atmospheric monsoon-noir hues — zero neon cyan/purple.
 */
export const OBSIDIAN_FORENSIC_PALETTE = {
  monsoonBlack: '#09090B',
  matteCharcoal: '#141417',
  colonialSandstone: '#EFECE6',
  weatheredRailwayTile: '#9FB3A8',
  oxidizedIron: '#3A3D40',
  warmTungsten: '#D4A359',
  crimsonSafelight: '#9B1C1C',
  manilaFolder: '#D8C7A8',
  teakFloorboard: '#4A3628',
  wetAsphalt: '#181A1D',
  corkboard: '#7D5C3E',
} as const;

export type BureauMaterialKey =
  | 'damp_colonial_plaster'
  | 'worn_teak_floorboards'
  | 'weathered_railway_tiles'
  | 'wet_asphalt_puddles'
  | 'corkboard_grain'
  | 'brushed_oxidized_iron'
  | 'manila_paper'
  | 'tungsten_brass';

export interface ProceduralTexturePair {
  readonly map: THREE.DataTexture;
  readonly roughnessMap: THREE.DataTexture;
  readonly normalMap: THREE.DataTexture;
}

/**
 * Deterministic 2D hash & value noise for procedural 512px textures.
 * Runs identically in both browser and headless Node/Vitest without DOM canvas dependencies.
 */
function hash2D(ix: number, iy: number, seed: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = ((n ^ (n >>> 13)) * 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);

  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

function fbmTileable(u: number, v: number, baseFreq: number, seed: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = baseFreq;
  for (let oct = 0; oct < 3; oct++) {
    sum +=
      amp *
      valueNoise2D(u * freq, v * freq, Math.max(2, Math.round(freq)), seed + oct * 31);
    freq *= 2;
    amp *= 0.5;
  }
  return Math.max(0, Math.min(1, sum));
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function createConfiguredDataTexture(
  data: Uint8Array,
  size: number,
  isColor: boolean
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a 512px (or configurable resolution) tileable texture set (Albedo + Roughness + Normal)
 * for each of the 6 core Bureau 13 surfaces.
 */
export function buildProceduralTextureSet(
  key: BureauMaterialKey,
  size = 512
): ProceduralTexturePair {
  const pixelCount = size * size;
  const albedo = new Uint8Array(pixelCount * 4);
  const roughness = new Uint8Array(pixelCount * 4);
  const normal = new Uint8Array(pixelCount * 4);
  const heightField = new Float32Array(pixelCount);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const off = idx * 4;

      if (key === 'damp_colonial_plaster') {
        // Damp Colonial Sandstone (#EFECE6) with subtle water-stain gradient toward bottom/top
        const n = fbmTileable(u, v, 8, 101);
        const fine = fbmTileable(u, v, 32, 107);
        const waterStain = Math.pow(Math.max(0, 1 - v * 1.35), 2.1) * 0.35;
        const shade = 0.84 + n * 0.14 - waterStain + (fine - 0.5) * 0.05;

        albedo[off] = clampByte(239 * shade);
        albedo[off + 1] = clampByte(236 * shade);
        albedo[off + 2] = clampByte(230 * (shade - waterStain * 0.08));
        albedo[off + 3] = 255;

        const rVal = clampByte((0.78 - waterStain * 0.32 + fine * 0.12) * 255);
        roughness[off] = rVal;
        roughness[off + 1] = rVal;
        roughness[off + 2] = rVal;
        roughness[off + 3] = 255;
        heightField[idx] = n * 0.6 + fine * 0.4;
      } else if (key === 'worn_teak_floorboards') {
        // Teak planks (8 planks across width) with wood grain + wet-edge roughness
        const plankIdx = Math.floor(u * 8);
        const plankLocalU = (u * 8) % 1;
        const seam =
          plankLocalU < 0.035 || plankLocalU > 0.965 || ( (v + plankIdx * 0.37) % 1 ) < 0.014;
        const grain = fbmTileable(u * 2, v * 14, 12, 203 + plankIdx * 7);
        const wetPatch = fbmTileable(u, v, 5, 229) > 0.64 ? 0.25 : 0.72;

        const baseR = seam ? 26 : 74 + (grain - 0.5) * 28;
        const baseG = seam ? 20 : 54 + (grain - 0.5) * 20;
        const baseB = seam ? 16 : 40 + (grain - 0.5) * 14;

        albedo[off] = clampByte(baseR);
        albedo[off + 1] = clampByte(baseG);
        albedo[off + 2] = clampByte(baseB);
        albedo[off + 3] = 255;

        const rVal = clampByte((seam ? 0.95 : wetPatch + grain * 0.12) * 255);
        roughness[off] = rVal;
        roughness[off + 1] = rVal;
        roughness[off + 2] = rVal;
        roughness[off + 3] = 255;
        heightField[idx] = seam ? 0.1 : 0.6 + grain * 0.4;
      } else if (key === 'weathered_railway_tiles') {
        // Weathered Green Railway Tile (#9FB3A8) in 8x8 ceramic grid with dark grout
        const gx = (u * 8) % 1;
        const gy = (v * 8) % 1;
        const isGrout = gx < 0.05 || gx > 0.95 || gy < 0.05 || gy > 0.95;
        const patina = fbmTileable(u, v, 10, 311);

        if (isGrout) {
          albedo[off] = 44;
          albedo[off + 1] = 48;
          albedo[off + 2] = 46;
        } else {
          const factor = 0.85 + patina * 0.2;
          albedo[off] = clampByte(159 * factor);
          albedo[off + 1] = clampByte(179 * factor);
          albedo[off + 2] = clampByte(168 * factor);
        }
        albedo[off + 3] = 255;

        const rVal = clampByte((isGrout ? 0.92 : 0.22 + patina * 0.18) * 255);
        roughness[off] = rVal;
        roughness[off + 1] = rVal;
        roughness[off + 2] = rVal;
        roughness[off + 3] = 255;
        heightField[idx] = isGrout ? 0.15 : 0.85 - patina * 0.1;
      } else if (key === 'wet_asphalt_puddles') {
        // Wet monsoon asphalt with mirror-smooth puddle basins (low roughness = 0.08)
        const macro = fbmTileable(u, v, 6, 409);
        const micro = fbmTileable(u, v, 28, 419);
        const isPuddle = macro < 0.46;

        const lum = isPuddle ? 16 + macro * 10 : 28 + micro * 18;
        albedo[off] = clampByte(lum);
        albedo[off + 1] = clampByte(lum + 2);
        albedo[off + 2] = clampByte(lum + 5);
        albedo[off + 3] = 255;

        const rVal = clampByte((isPuddle ? 0.08 : 0.72 + micro * 0.2) * 255);
        roughness[off] = rVal;
        roughness[off + 1] = rVal;
        roughness[off + 2] = rVal;
        roughness[off + 3] = 255;
        heightField[idx] = isPuddle ? 0.2 : 0.5 + micro * 0.5;
      } else if (key === 'corkboard_grain') {
        // Forensic Case Board cork texture
        const fleck = fbmTileable(u, v, 36, 503);
        const warm = 0.82 + (fleck - 0.5) * 0.32;
        albedo[off] = clampByte(142 * warm);
        albedo[off + 1] = clampByte(104 * warm);
        albedo[off + 2] = clampByte(68 * warm);
        albedo[off + 3] = 255;

        const rVal = clampByte((0.84 + fleck * 0.12) * 255);
        roughness[off] = rVal;
        roughness[off + 1] = rVal;
        roughness[off + 2] = rVal;
        roughness[off + 3] = 255;
        heightField[idx] = fleck;
      } else {
        // Brushed Oxidized Iron (#3A3D40) / Manila / Brass
        const brush = fbmTileable(u * 4, v * 24, 16, 607);
        const base =
          key === 'manila_paper'
            ? [216, 199, 168]
            : key === 'tungsten_brass'
              ? [212, 163, 89]
              : [58, 61, 64];
        const mod = 0.88 + brush * 0.22;
        albedo[off] = clampByte(base[0]! * mod);
        albedo[off + 1] = clampByte(base[1]! * mod);
        albedo[off + 2] = clampByte(base[2]! * mod);
        albedo[off + 3] = 255;

        const rVal = clampByte(
          (key === 'manila_paper' ? 0.86 : 0.34 + brush * 0.24) * 255
        );
        roughness[off] = rVal;
        roughness[off + 1] = rVal;
        roughness[off + 2] = rVal;
        roughness[off + 3] = 255;
        heightField[idx] = brush;
      }
    }
  }

  // Compute tangent-space normal map from heightField via Sobel gradient
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const hL = heightField[y * size + xm]!;
      const hR = heightField[y * size + xp]!;
      const hU = heightField[ym * size + x]!;
      const hD = heightField[yp * size + x]!;

      const dx = (hL - hR) * 2.2;
      const dy = (hU - hD) * 2.2;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const off = (y * size + x) * 4;
      normal[off] = clampByte((dx * invLen * 0.5 + 0.5) * 255);
      normal[off + 1] = clampByte((dy * invLen * 0.5 + 0.5) * 255);
      normal[off + 2] = clampByte((dz * invLen * 0.5 + 0.5) * 255);
      normal[off + 3] = 255;
    }
  }

  return {
    map: createConfiguredDataTexture(albedo, size, true),
    roughnessMap: createConfiguredDataTexture(roughness, size, false),
    normalMap: createConfiguredDataTexture(normal, size, false),
  };
}

/**
 * Bakes smooth vertex-color Ambient Occlusion onto any `BufferGeometry`:
 * Darkens vertices near floor baseboards (`y <= floorY + 0.45m`), ceiling corners
 * (`y >= ceilingY - 0.45m`), and room wall perimeters so every room has grounded
 * contact depth with zero runtime SSAO shader overhead.
 */
export function applyBakedVertexAO(
  geometry: THREE.BufferGeometry,
  options: {
    readonly floorY?: number;
    readonly ceilingY?: number;
    readonly minCreaseFactor?: number;
    readonly roomHalfWidth?: number;
    readonly roomHalfDepth?: number;
  } = {}
): THREE.BufferGeometry {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return geometry;

  const floorY = options.floorY ?? 0;
  const ceilingY = options.ceilingY ?? 3.6;
  const minFactor = options.minCreaseFactor ?? 0.42;
  const halfW = options.roomHalfWidth ?? 6.0;
  const halfD = options.roomHalfDepth ?? 6.0;

  const colors = new Float32Array(posAttr.count * 3);

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);

    const distFloor = Math.max(0, y - floorY);
    const distCeil = Math.max(0, ceilingY - y);
    const distWallX = Math.max(0, halfW - Math.abs(x));
    const distWallZ = Math.max(0, halfD - Math.abs(z));

    let ao = 1.0;
    if (distFloor < 0.55) {
      ao *= 0.68 + 0.32 * (distFloor / 0.55);
    }
    if (distCeil < 0.55) {
      ao *= 0.72 + 0.28 * (distCeil / 0.55);
    }
    if (distWallX < 0.45 && distFloor < 0.65) {
      ao *= 0.78 + 0.22 * (distWallX / 0.45);
    }
    if (distWallZ < 0.45 && distFloor < 0.65) {
      ao *= 0.78 + 0.22 * (distWallZ / 0.45);
    }

    const clampedAo = Math.max(minFactor, Math.min(1.0, ao));
    const cOff = i * 3;
    colors[cOff] = clampedAo;
    colors[cOff + 1] = clampedAo;
    colors[cOff + 2] = clampedAo;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/**
 * Cached Procedural Material & 512px Texture Factory for Bureau 13.
 * Generates each 512px tileable texture pair once and caches it for instant reuse.
 */
export class ProceduralMaterialFactory {
  private readonly textureCache = new Map<BureauMaterialKey, ProceduralTexturePair>();
  private readonly materialCache = new Map<BureauMaterialKey, THREE.MeshStandardMaterial>();
  private readonly textureResolution: number;

  constructor(textureResolution = 512) {
    this.textureResolution = textureResolution;
  }

  public getTextureResolution(): number {
    return this.textureResolution;
  }

  public getTextureSet(key: BureauMaterialKey): ProceduralTexturePair {
    const existing = this.textureCache.get(key);
    if (existing) return existing;

    const built = buildProceduralTextureSet(key, this.textureResolution);
    this.textureCache.set(key, built);
    return built;
  }

  public getMaterial(
    key: BureauMaterialKey,
    vertexColors = true
  ): THREE.MeshStandardMaterial {
    const cacheId = `${key}:${vertexColors ? 'vc' : 'novc'}` as BureauMaterialKey;
    const existing = this.materialCache.get(cacheId);
    if (existing) return existing;

    const tex = this.getTextureSet(key);

    const metalness =
      key === 'brushed_oxidized_iron'
        ? 0.72
        : key === 'tungsten_brass'
          ? 0.85
          : key === 'wet_asphalt_puddles'
            ? 0.14
            : 0.04;

    const mat = new THREE.MeshStandardMaterial({
      map: tex.map,
      roughnessMap: tex.roughnessMap,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 1.0,
      metalness,
      vertexColors,
    });

    this.materialCache.set(cacheId, mat);
    return mat;
  }

  public getCachedTextureCount(): number {
    return this.textureCache.size;
  }

  public dispose(): void {
    for (const mat of this.materialCache.values()) {
      mat.dispose();
    }
    this.materialCache.clear();

    for (const pair of this.textureCache.values()) {
      pair.map.dispose();
      pair.roughnessMap.dispose();
      pair.normalMap.dispose();
    }
    this.textureCache.clear();
  }
}
