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
