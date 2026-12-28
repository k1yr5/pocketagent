import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAccessUrls,
  isLoopbackHost,
  isPrivateLanIp,
  isTailscaleIp,
  isWildcardHost,
  normalizePublicUrl,
} from '../src/network.js';
import { RateLimiter } from '../src/rate-limit.js';

test('isTailscaleIp accepts the 100.64.0.0/10 range and nothing next to it', () => {
  assert.equal(isTailscaleIp('100.64.0.1'), true);
  assert.equal(isTailscaleIp('100.100.100.100'), true);
  assert.equal(isTailscaleIp('100.127.255.254'), true);
  assert.equal(isTailscaleIp('100.63.255.255'), false);
  assert.equal(isTailscaleIp('100.128.0.1'), false);
  assert.equal(isTailscaleIp('192.168.1.20'), false);
  assert.equal(isTailscaleIp('not-an-ip'), false);
  // Number('') is 0 and Number('0x40') is 64, so these malformed strings used
  // to be classified as Tailscale addresses.
  for (const bad of [
    '100.64.0.',
    '100.64.0.999',
    '100.64.0.-1',
    '100.64.0.+1',
    '100.64.0.1 ',
    '100. 64.0.1',
    '100.0x40.0.1',
    '100.64.0',
    '100.64.0.1.5',
    '100.64.0.01',
    '100.64.0.1\n',
    '100.64.0.1\r',
    '100.64.0.1\r\n',
    '100.64.0.1\u2028',
  ]) {
    assert.equal(isTailscaleIp(bad), false, `isTailscaleIp(${JSON.stringify(bad)})`);
    assert.equal(isPrivateLanIp(bad), false, `isPrivateLanIp(${JSON.stringify(bad)})`);
  }
  assert.equal(isTailscaleIp('100.64.0.255'), true);
});

test('trailing line terminators do not turn arbitrary IPs into private or Tailscale hosts', () => {
  assert.equal(isPrivateLanIp('10.0.0.1'), true);
  assert.equal(isPrivateLanIp('10.0.0.1\n'), false);
  assert.equal(isPrivateLanIp('192.168.1.20\r'), false);
  assert.equal(isTailscaleIp('100.64.0.1'), true);
  assert.equal(isTailscaleIp('100.64.0.1\n'), false);
  assert.equal(isTailscaleIp('100.64.0.1\u2028'), false);
});

test('isPrivateLanIp matches the RFC 1918 ranges only', () => {
  assert.equal(isPrivateLanIp('10.0.0.1'), true);
  assert.equal(isPrivateLanIp('172.16.0.1'), true);
  assert.equal(isPrivateLanIp('172.31.255.254'), true);
  assert.equal(isPrivateLanIp('192.168.1.20'), true);
  assert.equal(isPrivateLanIp('172.15.0.1'), false);
  assert.equal(isPrivateLanIp('172.32.0.1'), false);
  assert.equal(isPrivateLanIp('8.8.8.8'), false);
  assert.equal(isPrivateLanIp('100.64.0.1'), false);
  assert.equal(isPrivateLanIp('10.0.0'), false);
  for (const bad of [
    '10.0.0.',
    '10.0.0.256',
    '10..0.1',
    '10.0.0.-1',
    '010.0.0.1',
    '0x0a.0.0.1',
    '172.16.0.300',
    '192.168.1.256',
    '192.168.1.',
  ]) {
    assert.equal(isPrivateLanIp(bad), false, `isPrivateLanIp(${JSON.stringify(bad)})`);
  }
  assert.equal(isPrivateLanIp('172.16.0.255'), true);
  assert.equal(isPrivateLanIp('192.168.0.0'), true);
  assert.equal(isPrivateLanIp('10.255.255.255'), true);
});

test('host classification helpers treat loopback and wildcard bind hosts consistently', () => {
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost(' LocalHost '), true);
  assert.equal(isLoopbackHost('::1'), true);
  assert.equal(isLoopbackHost('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackHost('0.0.0.0'), false);
  assert.equal(isWildcardHost('0.0.0.0'), true);
  assert.equal(isWildcardHost('::'), true);
  assert.equal(isWildcardHost(''), true);
  assert.equal(isWildcardHost('127.0.0.1'), false);
});

test('loopback and wildcard detection covers the whole 127/8 block and bracketed IPv6', () => {
  // The entire 127.0.0.0/8 block is loopback, so binding 127.0.0.2 must not be
  // advertised to phones as a LAN address.
  for (const host of ['127.0.0.2', '127.1.2.3', '127.255.255.254', '127.0.0.1.', '[::1]', '0:0:0:0:0:0:0:1', '::ffff:7f00:1', '::ffff:127.0.0.2', 'LOCALHOST.']) {
    assert.equal(isLoopbackHost(host), true, host);
  }
  for (const host of ['127.0.0.256', '127.0.0', '127.0.0.1.5', '128.0.0.1', '::2', '::ffff:8000:1',
    // Leading-zero octets are not plain dotted-quad decimals, so they must not
    // be classified as loopback (same strictness as isTailscaleIp/isPrivateLanIp).
    '127.0.0.01', '127.0.0.08', '127.00.0.1', '127.0.0.1.0', '::ffff:127.0.0.08']) {
    assert.equal(isLoopbackHost(host), false, host);
  }
  // IPv4-mapped loopback written with a fully expanded prefix or leading zeros.
  for (const host of [
    '0:0:0:0:0:ffff:7f00:1',
    '0000:0000:0000:0000:0000:ffff:7f00:0001',
    '0:0:0:0:0:ffff:127.0.0.1',
    '[0:0:0:0:0:ffff:7f00:1]',
    // 7f00:2 is 127.0.0.2, so the hex form must agree with ::ffff:127.0.0.2.
    '::ffff:7f00:2',
  ]) {
    assert.equal(isLoopbackHost(host), true, host);
  }
  for (const host of ['0:0:0:0:0:ffff:80ff:1', '0:0:0:0:0:ffff:7f00', '0:0:0:0:0:fffe:7f00:1']) {
    assert.equal(isLoopbackHost(host), false, host);
  }
  assert.equal(isWildcardHost('[::]'), true);
  assert.equal(isWildcardHost('0:0:0:0:0:0:0:0'), true);
  assert.equal(isWildcardHost('[::1]'), false);
  // Compressed unspecified IPv6 addresses (::0, 0::, 0:0::) are wildcard too.
  for (const host of ['::0', '0::', '0:0::', '[::0]', '0000::']) {
    assert.equal(isWildcardHost(host), true, host);
  }
  for (const host of ['::0:1', '0::2', '::ffff:0.0.0.0']) {
    assert.equal(isWildcardHost(host), false, host);
  }

  // IPv6 permits 1-4 hex digits per hextet, so uncompressed loopback spellings
  // with leading zeros or a compressed prefix are still loopback.
  for (const host of [
    '0:0:0:0:0:0:0:0001',
    '0000:0000:0000:0000:0000:0000:0000:0001',
    '0::1',
    '::0001',
    '[0000:0000:0000:0000:0000:0000:0000:0001]',
  ]) {
    assert.equal(isLoopbackHost(host), true, host);
  }
  const padded = buildAccessUrls({ bindHost: '0000:0000:0000:0000:0000:0000:0000:0001', port: 8787, token: 't' });
  assert.equal(padded.localUrl, 'http://[0000:0000:0000:0000:0000:0000:0000:0001]:8787');
  assert.equal(padded.loopback, true);
  assert.equal(padded.phoneReachable, false);
  assert.match(padded.note ?? '', /Phones cannot reach \[0000:0000:0000:0000:0000:0000:0000:0001\]\./);
  for (const host of ['::1%eth0', '::0002', '0:0:0:0:0:0:0:0000']) {
    assert.equal(isLoopbackHost(host), false, host);
  }

  // The server only listens on the bound loopback address, so pairing URLs
  // must use 127.0.0.2 here; localhost / 127.0.0.1 would not connect.
  const access = buildAccessUrls({ bindHost: '127.0.0.2', port: 8787, token: 't' });
  assert.equal(access.localUrl, 'http://127.0.0.2:8787');
  assert.deepEqual(access.urls, ['http://127.0.0.2:8787/?token=t']);
  assert.equal(access.primaryUrl, 'http://127.0.0.2:8787/?token=t');
  assert.equal(access.phoneReachable, false);
  assert.equal(access.loopback, true);
  assert.match(access.note ?? '', /Phones cannot reach 127\.0\.0\.2\./);

  const v6 = buildAccessUrls({ bindHost: '::1', port: 8787, token: 't' });
  assert.equal(v6.localUrl, 'http://[::1]:8787');
  assert.deepEqual(v6.urls, ['http://[::1]:8787/?token=t']);
  assert.match(v6.note ?? '', /Phones cannot reach \[::1\]\./);
  const v6b = buildAccessUrls({ bindHost: '[::1]', port: 8787, token: 't' });
  assert.deepEqual(v6b.urls, ['http://[::1]:8787/?token=t']);
  assert.match(v6b.note ?? '', /Phones cannot reach \[::1\]\./);

  // 127.0.0.1 and localhost keep the friendly localhost pairing URL.
  const v4 = buildAccessUrls({ bindHost: '127.0.0.1', port: 8787, token: 't' });
  assert.deepEqual(v4.urls, ['http://localhost:8787/?token=t']);
  const named = buildAccessUrls({ bindHost: 'localhost', port: 8787, token: 't' });
  assert.deepEqual(named.urls, ['http://localhost:8787/?token=t']);
});

test('loopback detection accepts IPv4-mapped loopback compressed at any zero run', () => {
  // ::0:ffff:7f00:1, 0::ffff:127.0.0.1 and the fully written 0:0:0:0:0:ffff:7f00:1 are the same
  // IPv4-mapped address 127.0.0.1, and the high hextet of 127.0.0.0/8 is 7f00-7fff.
  for (const host of [
    '::0:ffff:7f00:1',
    '0::ffff:127.0.0.1',
    '0:0::ffff:127.0.0.2',
    '0:0:0::ffff:7fff:fffe',
    '[0::ffff:7f00:1]',
  ]) {
    assert.equal(isLoopbackHost(host), true, host);
  }
  for (const host of ['::0:ffff:8000:1', '0::ffff:8.8.8.8', '0::fffe:7f00:1', '0::ffff:0:7f00:1']) {
    assert.equal(isLoopbackHost(host), false, host);
  }
  const access = buildAccessUrls({ bindHost: '0::ffff:127.0.0.1', port: 8787, token: 't' });
  assert.equal(access.loopback, true);
  assert.equal(access.phoneReachable, false);
});

test('normalizePublicUrl adds a scheme and strips trailing slashes', () => {
  assert.equal(normalizePublicUrl('mybox.tailnet.ts.net'), 'http://mybox.tailnet.ts.net');
  assert.equal(normalizePublicUrl('  https://mybox.tailnet.ts.net///  '), 'https://mybox.tailnet.ts.net');
  assert.equal(normalizePublicUrl('http://192.168.1.20:8787/'), 'http://192.168.1.20:8787');
});

test('buildAccessUrls keeps loopback private and puts the token on every URL', () => {
  const access = buildAccessUrls({ bindHost: '127.0.0.1', port: 8787, token: 'tok en/+' });
  assert.equal(access.localUrl, 'http://127.0.0.1:8787');
  assert.deepEqual(access.urls, ['http://localhost:8787/?token=tok%20en%2F%2B']);
  assert.equal(access.primaryUrl, access.urls[0]);
  assert.equal(access.phoneReachable, false);
  assert.equal(access.loopback, true);
  assert.match(access.note ?? '', /Phones cannot reach 127\.0\.0\.1/);
});

test('buildAccessUrls uses a public URL as the only primary pairing URL', () => {
  const access = buildAccessUrls({
    bindHost: '0.0.0.0',
    port: 8787,
    token: 'abc123',
    publicUrl: 'https://mybox.tailnet.ts.net/',
  });
  assert.equal(access.localUrl, 'http://127.0.0.1:8787');
  assert.equal(access.primaryUrl, 'https://mybox.tailnet.ts.net/?token=abc123');
  assert.deepEqual(access.urls, ['https://mybox.tailnet.ts.net/?token=abc123']);
  assert.equal(access.phoneReachable, true);
  assert.equal(access.loopback, false);
  assert.equal(access.note, undefined);
});

test('buildAccessUrls keeps a public URL path and encodes tokens on it', () => {
  const path = buildAccessUrls({
    bindHost: '127.0.0.1',
    port: 8787,
    token: 'tok en/+',
    publicUrl: 'mybox.tailnet.ts.net/panel///',
  });
  assert.equal(path.localUrl, 'http://127.0.0.1:8787');
  assert.deepEqual(path.urls, ['http://mybox.tailnet.ts.net/panel/?token=tok%20en%2F%2B']);
  assert.equal(path.primaryUrl, path.urls[0]);
  assert.equal(path.phoneReachable, true);
  assert.equal(path.loopback, true);
  assert.equal(path.note, undefined);

  // A public URL with a path and trailing slashes is the only pairing URL,
  // and the token is percent-encoded once on the appended slash.
  const explicit = buildAccessUrls({
    bindHost: '::1',
    port: 9000,
    token: 'a b',
    publicUrl: '  https://mybox.tailnet.ts.net/sub/  ',
  });
  assert.equal(explicit.localUrl, 'http://[::1]:9000');
  assert.deepEqual(explicit.urls, ['https://mybox.tailnet.ts.net/sub/?token=a%20b']);
  assert.equal(explicit.phoneReachable, true);
  assert.equal(explicit.loopback, true);
});

test('buildAccessUrls on a wildcard bind still lists localhost last', () => {
  const access = buildAccessUrls({ bindHost: '0.0.0.0', port: 9000, token: 't' });
  assert.ok(access.urls.length >= 1);
  assert.equal(access.urls[access.urls.length - 1], 'http://localhost:9000/?token=t');
  assert.equal(access.primaryUrl, access.urls[0]);
  assert.equal(access.loopback, false);
});

test('RateLimiter allows max requests per window, then resets on the next window', () => {
  const limiter = new RateLimiter(2, 10_000);
  const first = limiter.consume('a', 1_000);
  assert.deepEqual(first, { allowed: true, limit: 2, remaining: 1, resetAt: 11_000, retryAfterSec: 10 });
  const second = limiter.consume('a', 1_500);
  assert.equal(second.allowed, true);
  assert.equal(second.remaining, 0);
  const blocked = limiter.consume('a', 2_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.resetAt, 11_000);
  assert.equal(blocked.retryAfterSec, 9);
  const other = limiter.consume('b', 2_000);
  assert.equal(other.allowed, true);
  const nextWindow = limiter.consume('a', 11_000);
  assert.equal(nextWindow.allowed, true);
  assert.equal(nextWindow.remaining, 1);
  assert.equal(nextWindow.resetAt, 21_000);
});

test('RateLimiter.reset drops every bucket', () => {
  const limiter = new RateLimiter(1, 5_000);
  assert.equal(limiter.consume('a', 0).allowed, true);
  assert.equal(limiter.consume('a', 10).allowed, false);
  limiter.reset();
  assert.equal(limiter.consume('a', 20).allowed, true);
});

test('RateLimiter falls back to minimums for non-finite max or window', () => {
  const nan = new RateLimiter(Number.NaN, Number.NaN);
  assert.deepEqual(nan.consume('a', 1_000), { allowed: true, limit: 1, remaining: 0, resetAt: 2_000, retryAfterSec: 1 });
  const blocked = nan.consume('a', 1_500);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 1);
  assert.equal(nan.consume('a', 2_000).allowed, true);

  // Only the non-finite option falls back; a finite window is kept as given.
  const infMax = new RateLimiter(Number.POSITIVE_INFINITY, 60_000);
  assert.deepEqual(infMax.consume('a', 0), { allowed: true, limit: 1, remaining: 0, resetAt: 60_000, retryAfterSec: 60 });

  const infWindow = new RateLimiter(5, Number.NEGATIVE_INFINITY);
  const r = infWindow.consume('a', 1_000);
  assert.equal(r.allowed, true);
  assert.equal(r.limit, 5);
  assert.equal(r.remaining, 4);
  assert.equal(r.resetAt, 2_000);
  assert.equal(r.retryAfterSec, 1);
});

test('normalizePublicUrl keeps explicit schemes and paths while trimming only trailing slashes', () => {
  assert.equal(normalizePublicUrl('mybox.tailnet.ts.net:8787/frame/'), 'http://mybox.tailnet.ts.net:8787/frame');
  assert.equal(normalizePublicUrl('HTTPS://MyBox.ts.net/'), 'HTTPS://MyBox.ts.net');
  assert.equal(normalizePublicUrl('ftp://files.example.com/inbox/'), 'ftp://files.example.com/inbox');
  assert.equal(normalizePublicUrl('mybox.ts.net///'), 'http://mybox.ts.net');
});

test('buildAccessUrls advertises a concrete LAN bind host first and localhost second without a warning', () => {
  const access = buildAccessUrls({ bindHost: '192.168.1.50', port: 8787, token: 'abc123' });
  assert.equal(access.localUrl, 'http://192.168.1.50:8787');
  assert.deepEqual(access.urls, ['http://192.168.1.50:8787/?token=abc123', 'http://localhost:8787/?token=abc123']);
  assert.equal(access.primaryUrl, 'http://192.168.1.50:8787/?token=abc123');
  assert.equal(access.phoneReachable, true);
  assert.equal(access.loopback, false);
  assert.equal(access.note, undefined);
});

test('buildAccessUrls brackets a concrete IPv6 bind host and treats a blank public URL as absent', () => {
  const v6 = buildAccessUrls({ bindHost: '2001:db8::5', port: 8787, token: 't' });
  assert.equal(v6.localUrl, 'http://[2001:db8::5]:8787');
  assert.deepEqual(v6.urls, ['http://[2001:db8::5]:8787/?token=t', 'http://localhost:8787/?token=t']);
  assert.equal(v6.phoneReachable, true);
  assert.equal(v6.note, undefined);

  const blank = buildAccessUrls({ bindHost: '127.0.0.1', port: 8787, token: 't', publicUrl: '   ' });
  assert.deepEqual(blank.urls, ['http://localhost:8787/?token=t']);
  assert.equal(blank.phoneReachable, false);
  assert.match(blank.note ?? '', /Phones cannot reach 127\.0\.0\.1/);
});
