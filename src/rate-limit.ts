/** Pure TypeScript rate limiting helpers (no dependencies). */

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
}

/** Fixed-window per-key rate limiter (keyed by client IP in the server). */
export class RateLimiter {
  readonly max: number;
  readonly windowMs: number;
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(max: number, windowMs: number) {
    // Non-finite options (NaN, Infinity) used to poison every result: allowed
    // was always false and remaining / retryAfterSec came back as NaN. Fall
    // back to the smallest valid limiter instead.
    this.max = Number.isFinite(max) ? Math.max(1, Math.floor(max)) : 1;
    this.windowMs = Number.isFinite(windowMs) ? Math.max(1000, Math.floor(windowMs)) : 1000;
  }

  consume(key: string, now = Date.now()): RateLimitResult {
    if (this.buckets.size > 2048) this.prune(now);
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      // Re-insert refreshed windows so Map order tracks reset order, then
      // evict the oldest live windows when a flood of distinct keys keeps
      // every entry unexpired. Without this cap the map grows without bound.
      this.buckets.delete(key);
      bucket = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(key, bucket);
      while (this.buckets.size > 2048) {
        const oldest = this.buckets.keys().next().value;
        if (oldest === undefined) break;
        this.buckets.delete(oldest);
      }
    }
    bucket.count += 1;
    return {
      allowed: bucket.count <= this.max,
      limit: this.max,
      remaining: Math.max(0, this.max - bucket.count),
      resetAt: bucket.resetAt,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}

export interface RateLimitOptions {
  max: number;
  windowMs: number;
}
