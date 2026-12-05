import type { SketchPoint } from '../../shared/protocol.ts';

export const CANVAS_BASE_WIDTH = 1200;
export const CANVAS_BASE_HEIGHT = 900;
export const MAX_SKETCH_UNDO_STEPS = 50;
export const PAPER_BG_HEX = '#FFFFFF';

export interface CanvasStrokeRecord {
  readonly kind: 'stroke';
  readonly id: string;
  readonly tool: 'pen' | 'eraser';
  readonly color: string;
  readonly width: number;
  readonly opacity?: number;
  readonly mirror?: boolean;
  readonly points: SketchPoint[];
}

export interface CanvasFillRecord {
  readonly kind: 'fill';
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
}

export type CanvasActionRecord = CanvasStrokeRecord | CanvasFillRecord;

/**
 * 50-step Undo / Redo History Stack for Procreate-grade canvas actions.
 */
export class SketchHistoryStack<T = CanvasActionRecord> {
  private readonly maxSteps: number;
  private items: T[] = [];
  private redoItems: T[] = [];

  constructor(maxSteps: number = MAX_SKETCH_UNDO_STEPS) {
    this.maxSteps = Math.max(1, maxSteps);
  }

  public push(item: T): void {
    this.items.push(item);
    this.redoItems = [];
  }

  public undo(): T | null {
    if (this.items.length === 0) return null;
    const popped = this.items.pop()!;
    this.redoItems.push(popped);
    if (this.redoItems.length > this.maxSteps) {
      this.redoItems.shift();
    }
    return popped;
  }

  public redo(): T | null {
    if (this.redoItems.length === 0) return null;
    const restored = this.redoItems.pop()!;
    this.items.push(restored);
    return restored;
  }

  public clear(): void {
    this.items = [];
    this.redoItems = [];
  }

  public getItems(): readonly T[] {
    return this.items;
  }

  public getRedoCount(): number {
    return this.redoItems.length;
  }

  public canUndo(): boolean {
    return this.items.length > 0;
  }

  public canRedo(): boolean {
    return this.redoItems.length > 0;
  }
}

/**
 * Mirrors normalized [x, y] points across the vertical symmetry axis x = 0.5.
 */
export function mirrorPointsVertically(
  points: readonly SketchPoint[]
): SketchPoint[] {
  return points.map(([x, y]) => [
    Number(Math.max(0, Math.min(1, 1 - x)).toFixed(4)),
    y,
  ]);
}

/**
 * Parses a `#RRGGBB` hex string into `[R, G, B, 255]`.
 */
export function hexToRgbaTuple(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return [29, 29, 31, 255];
  const num = Number.parseInt(clean, 16);
  if (!Number.isFinite(num)) return [29, 29, 31, 255];
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff, 255];
}

/**
 * Fast integer scanline flood-fill on a raw `ImageData`-compatible buffer (`width × height × 4`).
 * Mutates `data` in place and returns the number of filled pixels.
 */
export function scanlineFloodFillBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillRgba: readonly [number, number, number, number],
  tolerance: number = 24
): number {
  const sx = Math.max(0, Math.min(width - 1, Math.floor(startX)));
  const sy = Math.max(0, Math.min(height - 1, Math.floor(startY)));

  const startOffset = (sy * width + sx) * 4;
  const targetR = data[startOffset]!;
  const targetG = data[startOffset + 1]!;
  const targetB = data[startOffset + 2]!;
  const targetA = data[startOffset + 3]!;

  const [fillR, fillG, fillB, fillA] = fillRgba;

  if (
    Math.abs(targetR - fillR) <= 2 &&
    Math.abs(targetG - fillG) <= 2 &&
    Math.abs(targetB - fillB) <= 2 &&
    Math.abs(targetA - fillA) <= 2
  ) {
    return 0;
  }

  const visited = new Uint8Array(width * height);
  const matchesTarget = (pixelIdx: number): boolean => {
    if (visited[pixelIdx]) return false;
    const off = pixelIdx * 4;
    return (
      Math.abs(data[off]! - targetR) <= tolerance &&
      Math.abs(data[off + 1]! - targetG) <= tolerance &&
      Math.abs(data[off + 2]! - targetB) <= tolerance &&
      Math.abs(data[off + 3]! - targetA) <= tolerance
    );
  };

  const setPixel = (pixelIdx: number): void => {
    visited[pixelIdx] = 1;
    const off = pixelIdx * 4;
    data[off] = fillR;
    data[off + 1] = fillG;
    data[off + 2] = fillB;
    data[off + 3] = fillA;
  };

  const stack: number[] = [sx, sy];
  let filledCount = 0;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    let lx = x;

    while (lx >= 0 && matchesTarget(y * width + lx)) {
      lx--;
    }
    lx++;

    let rx = x;
    while (rx < width && matchesTarget(y * width + rx)) {
      rx++;
    }
    rx--;

    if (rx < lx) continue;

    let spanAbove = false;
    let spanBelow = false;

    for (let cx = lx; cx <= rx; cx++) {
      const idx = y * width + cx;
      if (!visited[idx]) {
        setPixel(idx);
        filledCount++;
      }

      if (y > 0) {
        const upIdx = (y - 1) * width + cx;
        const upMatches = matchesTarget(upIdx);
        if (!spanAbove && upMatches) {
          stack.push(cx, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatches) {
          spanAbove = false;
        }
      }

      if (y < height - 1) {
        const downIdx = (y + 1) * width + cx;
        const downMatches = matchesTarget(downIdx);
        if (!spanBelow && downMatches) {
          stack.push(cx, y + 1);
          spanBelow = true;
        } else if (spanBelow && !downMatches) {
          spanBelow = false;
        }
      }
    }
  }

  return filledCount;
}

export type SnappedShapeKind = 'line' | 'ellipse' | 'rectangle' | 'none';

/**
 * Procreate-style Shape Snap recognizer:
 * Given a freehand stroke's normalized points, detects if it forms a straight line,
 * closed ellipse/circle, or closed rectangle, and returns clean geometric points.
 */
export function detectAndSnapShape(
  points: readonly SketchPoint[]
): {
  readonly kind: SnappedShapeKind;
  readonly points: SketchPoint[];
} {
  if (points.length < 4) {
    return { kind: 'none', points: [...points] };
  }

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const chordDx = last[0] - first[0];
  const chordDy = last[1] - first[1];
  const chordLen = Math.hypot(chordDx, chordDy);

  let pathLen = 0;
  let minX = first[0];
  let maxX = first[0];
  let minY = first[1];
  let maxY = first[1];

  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1]!;
    const p1 = points[i]!;
    pathLen += Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (p1[0] < minX) minX = p1[0];
    if (p1[0] > maxX) maxX = p1[0];
    if (p1[1] < minY) minY = p1[1];
    if (p1[1] > maxY) maxY = p1[1];
  }

  // 1. Straight Line Snap: chord length is >= 92% of total path length
  if (pathLen > 0.02 && chordLen / pathLen >= 0.92) {
    return {
      kind: 'line',
      points: [
        [Number(first[0].toFixed(4)), Number(first[1].toFixed(4))],
        [Number(last[0].toFixed(4)), Number(last[1].toFixed(4))],
      ],
    };
  }

  const boxW = maxX - minX;
  const boxH = maxY - minY;
  const boxDiag = Math.hypot(boxW, boxH);

  // 2. Closed Shape Check: start and end are close relative to bounding box diagonal
  if (boxDiag > 0.04 && chordLen <= boxDiag * 0.35 && points.length >= 8) {
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const rx = Math.max(0.01, boxW * 0.5);
    const ry = Math.max(0.01, boxH * 0.5);

    // Measure normalized radial variance from ideal ellipse
    let radialErrorSum = 0;
    for (const [px, py] of points) {
      const nx = (px - cx) / rx;
      const ny = (py - cy) / ry;
      const r = Math.hypot(nx, ny);
      radialErrorSum += Math.abs(r - 1);
    }
    const meanRadialError = radialErrorSum / points.length;

    if (meanRadialError < 0.22) {
      const steps = 32;
      const snapped: SketchPoint[] = [];
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const x = Math.max(0, Math.min(1, cx + Math.cos(theta) * rx));
        const y = Math.max(0, Math.min(1, cy + Math.sin(theta) * ry));
        snapped.push([Number(x.toFixed(4)), Number(y.toFixed(4))]);
      }
      return {
        kind: 'ellipse',
        points: snapped,
      };
    }

    // Otherwise snap to clean Axis-Aligned Rectangle
    const rectPoints: SketchPoint[] = [
      [Number(minX.toFixed(4)), Number(minY.toFixed(4))],
      [Number(maxX.toFixed(4)), Number(minY.toFixed(4))],
      [Number(maxX.toFixed(4)), Number(maxY.toFixed(4))],
      [Number(minX.toFixed(4)), Number(maxY.toFixed(4))],
      [Number(minX.toFixed(4)), Number(minY.toFixed(4))],
    ];
    return {
      kind: 'rectangle',
      points: rectPoints,
    };
  }

  return { kind: 'none', points: [...points] };
}

/**
 * Renders a single stroke using quadratic Bezier midpoint smoothing.
 * Supports non-compounding translucent opacity inside a single `ctx.stroke()` pass.
 */
export function renderStrokeQuadraticBezier(
  ctx: CanvasRenderingContext2D,
  stroke: CanvasStrokeRecord,
  w: number,
  h: number
): void {
  const renderPath = (pts: readonly SketchPoint[]) => {
    if (pts.length === 0) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha =
      stroke.tool === 'eraser' ? 1 : Math.max(0.1, Math.min(1, stroke.opacity ?? 1));
    ctx.strokeStyle = stroke.tool === 'eraser' ? PAPER_BG_HEX : stroke.color;
    ctx.fillStyle = stroke.tool === 'eraser' ? PAPER_BG_HEX : stroke.color;

    const scaledWidth = Math.max(1.5, (stroke.width / CANVAS_BASE_WIDTH) * w);
    ctx.lineWidth = scaledWidth;

    if (pts.length === 1) {
      const [nx, ny] = pts[0]!;
      ctx.beginPath();
      ctx.arc(nx * w, ny * h, scaledWidth * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0]![0] * w, pts[0]![1] * h);

    for (let i = 1; i < pts.length - 1; i++) {
      const x0 = pts[i]![0] * w;
      const y0 = pts[i]![1] * h;
      const x1 = pts[i + 1]![0] * w;
      const y1 = pts[i + 1]![1] * h;
      ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
    }

    const last = pts[pts.length - 1]!;
    ctx.lineTo(last[0] * w, last[1] * h);
    ctx.stroke();
    ctx.restore();
  };

  renderPath(stroke.points);
  if (stroke.mirror) {
    renderPath(mirrorPointsVertically(stroke.points));
  }
}

/**
 * Computes how many actions to render at a given 5× turn-end time-lapse progress fraction [0, 1].
 */
export function computeTimeLapseActionCount(
  totalActions: number,
  progress01: number
): number {
  if (totalActions <= 0) return 0;
  const clamped = Math.max(0, Math.min(1, progress01));
  return Math.max(1, Math.min(totalActions, Math.ceil(clamped * totalActions)));
}
