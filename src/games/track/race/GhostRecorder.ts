import { deflate, inflate } from 'pako';
import * as THREE from 'three';

export const GHOST_SAMPLE_HZ = 20;
export const GHOST_SAMPLE_INTERVAL_MS = 1000 / GHOST_SAMPLE_HZ; // 50 ms
export const GHOST_FLAG_BRAKING = 1 << 0;
export const GHOST_FLAG_BOOSTING = 1 << 1;

const GHOST_MAGIC = 0x4753; // 'GS'
const GHOST_FORMAT_VERSION = 2;
const POS_QUANT_SCALE = 200; // 0.005 m (5 mm) quantization step
const QUAT_QUANT_SCALE = 16383; // 0.0035 deg precision; diff always fits in Int16 [-32766, 32766]
const STEER_QUANT_SCALE = 127;
const HEADER_BYTES = 24;

export interface GhostFrame {
  readonly elapsedMs: number;
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly quatX: number;
  readonly quatY: number;
  readonly quatZ: number;
  readonly quatW: number;
  readonly steer: number; // -1..1
  readonly braking: boolean;
  readonly boosting: boolean;
  readonly gear: number; // 1..6
}

export interface DecodedGhostRecording {
  readonly sampleHz: number;
  readonly lapTimeMs: number;
  readonly frameCount: number;
  readonly posX: Float32Array;
  readonly posY: Float32Array;
  readonly posZ: Float32Array;
  readonly quatX: Float32Array;
  readonly quatY: Float32Array;
  readonly quatZ: Float32Array;
  readonly quatW: Float32Array;
  readonly steer: Float32Array;
  readonly flags: Uint8Array;
}

function clampInt16(v: number): number {
  const r = Math.round(v);
  if (r > 32767) return 32767;
  if (r < -32768) return -32768;
  return r;
}

function clampInt8(v: number): number {
  const r = Math.round(v);
  if (r > 127) return 127;
  if (r < -127) return -127;
  return r;
}

function zigzagEncode16(v: number): number {
  return ((v << 1) ^ (v >> 31)) & 0xffff;
}

function zigzagDecode16(z: number): number {
  return (z >>> 1) ^ -(z & 1);
}

/**
 * Encodes a recorded 20 Hz lap into a column-major zigzag byte-plane binary stream
 * (2nd-order position delta + 1st-order quaternion delta) compressed with `pako.deflate`
 * so a full 60-second lap stays well below 6 KB/min at 5 mm spatial accuracy.
 */
export function encodeGhostRecording(
  frames: readonly GhostFrame[],
  lapTimeMs: number,
  sampleHz = GHOST_SAMPLE_HZ
): Uint8Array {
  const n = frames.length;
  if (n === 0) {
    return new Uint8Array(0);
  }

  // Layout: Header (24B) + 6 x [lo(n) + hi(n)] byte planes + steer(n) + flags(n)
  const totalRawBytes = HEADER_BYTES + n * 14;
  const rawBytes = new Uint8Array(totalRawBytes);
  const view = new DataView(rawBytes.buffer);

  const originX = frames[0].posX;
  const originY = frames[0].posY;
  const originZ = frames[0].posZ;

  view.setUint16(0, GHOST_MAGIC, true);
  view.setUint8(2, GHOST_FORMAT_VERSION);
  view.setUint8(3, sampleHz);
  view.setUint32(4, Math.max(0, Math.round(lapTimeMs)), true);
  view.setUint32(8, n, true);
  view.setFloat32(12, originX, true);
  view.setFloat32(16, originY, true);
  view.setFloat32(20, originZ, true);

  const offDxLo = HEADER_BYTES;
  const offDxHi = offDxLo + n;
  const offDyLo = offDxHi + n;
  const offDyHi = offDyLo + n;
  const offDzLo = offDyHi + n;
  const offDzHi = offDzLo + n;
  const offQxLo = offDzHi + n;
  const offQxHi = offQxLo + n;
  const offQyLo = offQxHi + n;
  const offQyHi = offQyLo + n;
  const offQzLo = offQyHi + n;
  const offQzHi = offQzLo + n;
  const offSteer = offQzHi + n;
  const offFlags = offSteer + n;

  // 2nd-order position deltas (acceleration) with zero accumulated quantization drift
  let prevPosX = 0;
  let prevPosY = 0;
  let prevPosZ = 0;
  let prevVelX = 0;
  let prevVelY = 0;
  let prevVelZ = 0;

  // 1st-order quaternion deltas
  let prevQx = 0;
  let prevQy = 0;
  let prevQz = 0;

  for (let i = 0; i < n; i++) {
    const f = frames[i];
    const qPosX = Math.round((f.posX - originX) * POS_QUANT_SCALE);
    const qPosY = Math.round((f.posY - originY) * POS_QUANT_SCALE);
    const qPosZ = Math.round((f.posZ - originZ) * POS_QUANT_SCALE);

    const ddx = clampInt16(qPosX - prevPosX - prevVelX);
    const ddy = clampInt16(qPosY - prevPosY - prevVelY);
    const ddz = clampInt16(qPosZ - prevPosZ - prevVelZ);

    prevVelX += ddx;
    prevVelY += ddy;
    prevVelZ += ddz;
    prevPosX += prevVelX;
    prevPosY += prevVelY;
    prevPosZ += prevVelZ;

    const zDx = zigzagEncode16(ddx);
    const zDy = zigzagEncode16(ddy);
    const zDz = zigzagEncode16(ddz);
    rawBytes[offDxLo + i] = zDx & 0xff;
    rawBytes[offDxHi + i] = (zDx >>> 8) & 0xff;
    rawBytes[offDyLo + i] = zDy & 0xff;
    rawBytes[offDyHi + i] = (zDy >>> 8) & 0xff;
    rawBytes[offDzLo + i] = zDz & 0xff;
    rawBytes[offDzHi + i] = (zDz >>> 8) & 0xff;

    // Canonicalize quaternion sign so qw >= 0 (reconstructs unit qw on decode)
    const sign = f.quatW < 0 ? -1 : 1;
    const qx = clampInt16(f.quatX * sign * QUAT_QUANT_SCALE);
    const qy = clampInt16(f.quatY * sign * QUAT_QUANT_SCALE);
    const qz = clampInt16(f.quatZ * sign * QUAT_QUANT_SCALE);

    const dqx = clampInt16(qx - prevQx);
    const dqy = clampInt16(qy - prevQy);
    const dqz = clampInt16(qz - prevQz);
    prevQx += dqx;
    prevQy += dqy;
    prevQz += dqz;

    const zQx = zigzagEncode16(dqx);
    const zQy = zigzagEncode16(dqy);
    const zQz = zigzagEncode16(dqz);
    rawBytes[offQxLo + i] = zQx & 0xff;
    rawBytes[offQxHi + i] = (zQx >>> 8) & 0xff;
    rawBytes[offQyLo + i] = zQy & 0xff;
    rawBytes[offQyHi + i] = (zQy >>> 8) & 0xff;
    rawBytes[offQzLo + i] = zQz & 0xff;
    rawBytes[offQzHi + i] = (zQz >>> 8) & 0xff;

    view.setInt8(offSteer + i, clampInt8(f.steer * STEER_QUANT_SCALE));

    const gearBits = (Math.max(1, Math.min(6, Math.round(f.gear))) & 0x7) << 2;
    const flagByte =
      (f.braking ? GHOST_FLAG_BRAKING : 0) |
      (f.boosting ? GHOST_FLAG_BOOSTING : 0) |
      gearBits;
    rawBytes[offFlags + i] = flagByte;
  }

  return deflate(rawBytes, { level: 9 });
}

/**
 * Inflates and decodes a `pako`-compressed ghost binary into SoA Float32Arrays
 * ready for zero-allocation interpolated playback.
 */
export function decodeGhostRecording(
  compressed: Uint8Array
): DecodedGhostRecording | null {
  if (!compressed || compressed.byteLength < 8) return null;

  let inflated: Uint8Array;
  try {
    inflated = inflate(compressed);
  } catch {
    return null;
  }

  if (inflated.byteLength < HEADER_BYTES) return null;
  const view = new DataView(
    inflated.buffer,
    inflated.byteOffset,
    inflated.byteLength
  );

  const magic = view.getUint16(0, true);
  const version = view.getUint8(2);
  if (magic !== GHOST_MAGIC || version !== GHOST_FORMAT_VERSION) {
    return null;
  }

  const sampleHz = Math.max(1, view.getUint8(3));
  const lapTimeMs = view.getUint32(4, true);
  const n = view.getUint32(8, true);
  if (n === 0 || inflated.byteLength < HEADER_BYTES + n * 14) {
    return null;
  }

  const originX = view.getFloat32(12, true);
  const originY = view.getFloat32(16, true);
  const originZ = view.getFloat32(20, true);

  const posX = new Float32Array(n);
  const posY = new Float32Array(n);
  const posZ = new Float32Array(n);
  const quatX = new Float32Array(n);
  const quatY = new Float32Array(n);
  const quatZ = new Float32Array(n);
  const quatW = new Float32Array(n);
  const steer = new Float32Array(n);
  const flags = new Uint8Array(n);

  const offDxLo = HEADER_BYTES;
  const offDxHi = offDxLo + n;
  const offDyLo = offDxHi + n;
  const offDyHi = offDyLo + n;
  const offDzLo = offDyHi + n;
  const offDzHi = offDzLo + n;
  const offQxLo = offDzHi + n;
  const offQxHi = offQxLo + n;
  const offQyLo = offQxHi + n;
  const offQyHi = offQyLo + n;
  const offQzLo = offQyHi + n;
  const offQzHi = offQzLo + n;
  const offSteer = offQzHi + n;
  const offFlags = offSteer + n;

  let accPosX = 0;
  let accPosY = 0;
  let accPosZ = 0;
  let accVelX = 0;
  let accVelY = 0;
  let accVelZ = 0;
  let accQx = 0;
  let accQy = 0;
  let accQz = 0;

  for (let i = 0; i < n; i++) {
    accVelX += zigzagDecode16(inflated[offDxLo + i] | (inflated[offDxHi + i] << 8));
    accVelY += zigzagDecode16(inflated[offDyLo + i] | (inflated[offDyHi + i] << 8));
    accVelZ += zigzagDecode16(inflated[offDzLo + i] | (inflated[offDzHi + i] << 8));
    accPosX += accVelX;
    accPosY += accVelY;
    accPosZ += accVelZ;

    posX[i] = originX + accPosX / POS_QUANT_SCALE;
    posY[i] = originY + accPosY / POS_QUANT_SCALE;
    posZ[i] = originZ + accPosZ / POS_QUANT_SCALE;

    accQx += zigzagDecode16(inflated[offQxLo + i] | (inflated[offQxHi + i] << 8));
    accQy += zigzagDecode16(inflated[offQyLo + i] | (inflated[offQyHi + i] << 8));
    accQz += zigzagDecode16(inflated[offQzLo + i] | (inflated[offQzHi + i] << 8));

    const qx = accQx / QUAT_QUANT_SCALE;
    const qy = accQy / QUAT_QUANT_SCALE;
    const qz = accQz / QUAT_QUANT_SCALE;

    const sq = qx * qx + qy * qy + qz * qz;
    const qw = sq < 1 ? Math.sqrt(1 - sq) : 0;
    const invLen = 1 / Math.max(1e-6, Math.hypot(qx, qy, qz, qw));
    quatX[i] = qx * invLen;
    quatY[i] = qy * invLen;
    quatZ[i] = qz * invLen;
    quatW[i] = qw * invLen;

    steer[i] = view.getInt8(offSteer + i) / STEER_QUANT_SCALE;
    flags[i] = inflated[offFlags + i];
  }

  return {
    sampleHz,
    lapTimeMs,
    frameCount: n,
    posX,
    posY,
    posZ,
    quatX,
    quatY,
    quatZ,
    quatW,
    steer,
    flags,
  };
}

/**
 * 20 Hz Quantized Ghost Recorder that captures one frame every 50 ms during a lap
 * and exports `pako`-compressed binary blobs (< 6 KB/min).
 */
export class GhostRecorder {
  private readonly frames: GhostFrame[] = [];
  private nextSampleMs = 0;

  public reset(): void {
    this.frames.length = 0;
    this.nextSampleMs = 0;
  }

  public getFrameCount(): number {
    return this.frames.length;
  }

  public getFrames(): readonly GhostFrame[] {
    return this.frames;
  }

  /**
   * Captures a quantized frame whenever `lapElapsedMs >= nextSampleMs` (strictly 20 Hz).
   */
  public recordIfDue(
    lapElapsedMs: number,
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    steer: number,
    braking: boolean,
    boosting: boolean,
    gear: number
  ): boolean {
    if (lapElapsedMs < this.nextSampleMs) {
      return false;
    }
    this.frames.push({
      elapsedMs: lapElapsedMs,
      posX: position.x,
      posY: position.y,
      posZ: position.z,
      quatX: quaternion.x,
      quatY: quaternion.y,
      quatZ: quaternion.z,
      quatW: quaternion.w,
      steer,
      braking,
      boosting,
      gear,
    });
    // Advance cleanly to next 50 ms slot
    this.nextSampleMs = this.frames.length * GHOST_SAMPLE_INTERVAL_MS;
    return true;
  }

  /**
   * Compresses the completed lap into a compact pako Uint8Array (< 6 KB/min).
   */
  public finalizeCompressed(lapTimeMs: number): Uint8Array {
    return encodeGhostRecording(this.frames, lapTimeMs, GHOST_SAMPLE_HZ);
  }
}
