/**
 * Monotonic client-server clock synchronization driven strictly by `performance.now()`.
 *
 * - Keeps the last 5 ping/pong samples.
 * - Selects the 3 lowest-RTT samples among the last 5 and computes the median offset:
 *     offset = serverTimeMs - (t0PerfMs + rttMs / 2)
 * - Estimates server time as `nowPerfMs + medianOffset` and clamps it monotonically
 *   so `estimatedServerTime()` never moves backward even when offset estimates shift slightly.
 */

export interface ClockSample {
  readonly t0PerfMs: number;
  readonly t1PerfMs: number;
  readonly rttMs: number;
  readonly serverTimeMs: number;
  readonly offsetFromPerfMs: number;
}

export class MonotonicClockSync {
  private readonly maxSamples = 5;
  private readonly bestRttCount = 3;
  private readonly samples: ClockSample[] = [];
  private currentOffsetFromPerfMs: number | null = null;
  private lastRttMs: number | null = null;
  private highestEstimatedServerTimeMs = 0;
  private readonly nowPerfFn: () => number;

  constructor(nowPerfFn: () => number = () => performance.now()) {
    this.nowPerfFn = nowPerfFn;
  }

  public recordPong(
    t0PerfMs: number,
    serverTimeMs: number,
    t1PerfMs: number = this.nowPerfFn()
  ): ClockSample {
    const rttMs = Math.max(0, t1PerfMs - t0PerfMs);
    const midpointPerfMs = t0PerfMs + rttMs / 2;
    const offsetFromPerfMs = serverTimeMs - midpointPerfMs;

    const sample: ClockSample = {
      t0PerfMs,
      t1PerfMs,
      rttMs,
      serverTimeMs,
      offsetFromPerfMs,
    };

    this.samples.push(sample);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }

    this.lastRttMs = rttMs;
    this.recomputeOffset();
    // Advance monotonic high-water mark
    this.estimatedServerTime(t1PerfMs);
    return sample;
  }

  private recomputeOffset(): void {
    if (this.samples.length === 0) return;

    // Pick up to `bestRttCount` (3) lowest-RTT samples from the sliding window of 5
    const byRtt = [...this.samples]
      .sort((a, b) => a.rttMs - b.rttMs)
      .slice(0, Math.min(this.bestRttCount, this.samples.length));

    const sortedOffsets = byRtt
      .map((s) => s.offsetFromPerfMs)
      .sort((a, b) => a - b);

    const mid = Math.floor(sortedOffsets.length / 2);
    if (sortedOffsets.length % 2 === 1) {
      this.currentOffsetFromPerfMs = sortedOffsets[mid];
    } else {
      this.currentOffsetFromPerfMs =
        (sortedOffsets[mid - 1] + sortedOffsets[mid]) / 2;
    }
  }

  public estimatedServerTime(nowPerfMs: number = this.nowPerfFn()): number {
    if (this.currentOffsetFromPerfMs === null) {
      const fallback = Date.now();
      if (fallback > this.highestEstimatedServerTimeMs) {
        this.highestEstimatedServerTimeMs = fallback;
      }
      return this.highestEstimatedServerTimeMs;
    }

    const rawEstimate = Math.round(nowPerfMs + this.currentOffsetFromPerfMs);
    if (rawEstimate > this.highestEstimatedServerTimeMs) {
      this.highestEstimatedServerTimeMs = rawEstimate;
    }
    return this.highestEstimatedServerTimeMs;
  }

  /**
   * Returns the latest RTT in milliseconds, or null if no pong has been received yet.
   */
  public getRttMs(): number | null {
    return this.lastRttMs !== null ? Math.round(this.lastRttMs) : null;
  }

  /**
   * Returns the current sample count (0..5).
   */
  public getSampleCount(): number {
    return this.samples.length;
  }

  /**
   * Returns the internal offset relative to `performance.now()`, or null before first sample.
   */
  public getOffsetFromPerfMs(): number | null {
    return this.currentOffsetFromPerfMs;
  }
}
