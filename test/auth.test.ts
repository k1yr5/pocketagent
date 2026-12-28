import assert from 'node:assert/strict';
import test from 'node:test';
import { extractToken, generateToken, maskToken, timingSafeTokenEqual } from '../src/auth.js';

test('timingSafeTokenEqual accepts only matching non-empty strings', () => {
  assert.equal(timingSafeTokenEqual('secret-token', 'secret-token'), true);
  assert.equal(timingSafeTokenEqual('secret-token', 'secret-tokeN'), false);
  assert.equal(timingSafeTokenEqual('short', 'a much longer expected token'), false);
  assert.equal(timingSafeTokenEqual('', ''), false);
  assert.equal(timingSafeTokenEqual(null, 'secret-token'), false);
  assert.equal(timingSafeTokenEqual('secret-token', undefined), false);
});

test('extractToken prefers a bearer header and falls back to the query token', () => {
  const url = new URL('http://127.0.0.1:8765/?token=query-token');
  assert.equal(extractToken({ authorization: 'Bearer header-token' }, url), 'header-token');
  assert.equal(extractToken({ authorization: 'bearer   padded-token  ' }, url), 'padded-token');
  assert.equal(extractToken({}, url), 'query-token');
  assert.equal(extractToken({ authorization: 'Basic abc' }, url), 'query-token');
  assert.equal(extractToken({}, new URL('http://127.0.0.1:8765/')), null);
});

test('extractToken does not return an empty token for a blank bearer header', () => {
  assert.equal(extractToken({ authorization: 'Bearer    ' }, new URL('http://127.0.0.1/')), null);
  assert.equal(
    extractToken({ authorization: 'Bearer \t ' }, new URL('http://127.0.0.1/?token=query-token')),
    'query-token',
  );
  assert.equal(extractToken({}, new URL('http://127.0.0.1/?token=')), null);
});

test('extractToken ignores array-valued authorization headers and falls back to the query token', () => {
  // Node types allow repeated Authorization headers as string[]; they must not
  // be stringified or treated as a bearer token.
  const withQuery = new URL('http://127.0.0.1:8765/?token=query-token');
  assert.equal(extractToken({ authorization: ['Bearer header-token'] }, withQuery), 'query-token');
  assert.equal(extractToken({ authorization: ['Bearer header-token'] }, new URL('http://127.0.0.1:8765/')), null);
  assert.equal(extractToken({ authorization: [] }, withQuery), 'query-token');
});

test('maskToken never reveals short tokens and keeps four edge characters for long ones', () => {
  assert.equal(maskToken(''), '••••');
  assert.equal(maskToken('12345678'), '••••');
  assert.equal(maskToken('123456789'), '1234…6789');
  assert.equal(maskToken('abcd-efgh-ijkl'), 'abcd…ijkl');
});

test('generateToken returns distinct base64url tokens of the requested size', () => {
  const first = generateToken();
  const second = generateToken();
  assert.equal(first.length, 32);
  assert.match(first, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(first, second);
  assert.equal(generateToken(6).length, 8);
});

test('generateToken rejects sizes that cannot produce a usable token', () => {
  for (const bytes of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => generateToken(bytes), RangeError);
  }
});
