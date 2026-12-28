import assert from 'node:assert/strict';
import test from 'node:test';
import { RateLimiter } from '../src/rate-limit.js';

test('RateLimiter allows requests up to max and then rejects with retry hint', () => {
  const limiter = new RateLimiter(2, 60_000);
  const first = limiter.consume('ip-a', 0);
  assert.deepEqual(first, { allowed: true, limit: 2, remaining: 1, resetAt: 60_000, retryAfterSec: 60 });
  const second = limiter.consume('ip-a', 1_000);
  assert.equal(second.allowed, true);
  assert.equal(second.remaining, 0);
  assert.equal(second.resetAt, 60_000);
  const third = limiter.consume('ip-a', 59_000);
  assert.equal(third.allowed, false);
  assert.equal(third.remaining, 0);
  assert.equal(third.retryAfterSec, 1);
});

test('RateLimiter opens a fresh window once resetAt is reached', () => {
  const limiter = new RateLimiter(1, 1000);
  assert.equal(limiter.consume('ip-a', 0).allowed, true);
  assert.equal(limiter.consume('ip-a', 999).allowed, false);
  const afterReset = limiter.consume('ip-a', 1000);
  assert.equal(afterReset.allowed, true);
  assert.equal(afterReset.remaining, 0);
  assert.equal(afterReset.resetAt, 2000);
});

test('RateLimiter tracks keys independently and reset() clears every bucket', () => {
  const limiter = new RateLimiter(1, 1000);
  assert.equal(limiter.consume('ip-a', 0).allowed, true);
  assert.equal(limiter.consume('ip-b', 0).allowed, true);
  assert.equal(limiter.consume('ip-a', 10).allowed, false);
  limiter.reset();
  assert.equal(limiter.consume('ip-a', 10).allowed, true);
});

test('RateLimiter sanitises non-finite, fractional and out-of-range options', () => {
  const nan = new RateLimiter(Number.NaN, Number.NaN);
  assert.equal(nan.max, 1);
  assert.equal(nan.windowMs, 1000);
  const inf = new RateLimiter(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
  assert.equal(inf.max, 1);
  assert.equal(inf.windowMs, 1000);
  const tiny = new RateLimiter(0, 5);
  assert.equal(tiny.max, 1);
  assert.equal(tiny.windowMs, 1000);
  const fractional = new RateLimiter(3.9, 2500.7);
  assert.equal(fractional.max, 3);
  assert.equal(fractional.windowMs, 2500);
});

test('RateLimiter prunes expired buckets when the key map grows past 2048', () => {
  const limiter = new RateLimiter(1, 1000);
  for (let i = 0; i <= 2048; i++) {
    assert.equal(limiter.consume(`ip-${i}`, 0).allowed, true);
  }
  // All earlier buckets expired at t=1000, so the prune triggered by the lookup
  // at t=5000 must drop them and give the old key a clean window.
  const result = limiter.consume('ip-0', 5000);
  assert.equal(result.allowed, true);
  assert.equal(result.remaining, 0);
  assert.equal(result.resetAt, 6000);
});

test('RateLimiter caps live buckets when many distinct keys arrive inside one window', () => {
  const limiter = new RateLimiter(1, 60_000);
  for (let i = 0; i < 5000; i++) {
    assert.equal(limiter.consume(`ip-${i}`, 0).allowed, true);
  }
  const buckets = (limiter as unknown as { buckets: Map<string, unknown> }).buckets;
  assert.equal(buckets.size, 2048);
  // The most recent key is still limited by its live bucket, not reset.
  assert.equal(limiter.consume('ip-4999', 1).allowed, false);
});

test('RateLimiter refreshes an expired key to the newest position so live buckets are evicted first', () => {
  const limiter = new RateLimiter(1, 60_000);
  const buckets = (limiter as unknown as { buckets: Map<string, { count: number; resetAt: number }> }).buckets;
  // ip-0 opens its window at t=0 (resets at 60s); the rest open later (reset at 110s).
  assert.equal(limiter.consume('ip-0', 0).allowed, true);
  for (let i = 1; i < 2048; i++) {
    assert.equal(limiter.consume(`ip-${i}`, 50_000).allowed, true);
  }
  assert.equal(buckets.size, 2048);
  // t=60s: ip-0 has expired, so consuming it must move it to the end of the map.
  const refreshed = limiter.consume('ip-0', 60_000);
  assert.equal(refreshed.allowed, true);
  assert.equal(refreshed.resetAt, 120_000);
  assert.equal([...buckets.keys()].at(-1), 'ip-0');
  // A brand new key overflows the cap and evicts the oldest *live* window (ip-1),
  // not the freshly refreshed ip-0.
  assert.equal(limiter.consume('ip-new', 60_000).allowed, true);
  assert.equal(buckets.size, 2048);
  assert.equal(buckets.has('ip-1'), false);
  assert.equal(limiter.consume('ip-0', 60_001).allowed, false);
  assert.equal(limiter.consume('ip-1', 60_001).allowed, true);
});

test('RateLimiter retryAfterSec rounds partial seconds up with a one-second floor', () => {
  const limiter = new RateLimiter(5, 1500);
  const opened = limiter.consume('ip-a', 0);
  assert.equal(opened.retryAfterSec, 2);
  // 500 ms left -> ceil(0.5) = 1 second.
  assert.equal(limiter.consume('ip-a', 1_000).retryAfterSec, 1);
  // 1 ms left must still report 1 second, never 0.
  assert.equal(limiter.consume('ip-a', 1_499).retryAfterSec, 1);
});
