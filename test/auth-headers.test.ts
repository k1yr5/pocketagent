import assert from 'node:assert/strict';
import test from 'node:test';
import { extractToken, generateToken } from '../src/auth.js';

test('extractToken ignores a duplicated array authorization header and falls back to the query', () => {
  const withQuery = new URL('http://127.0.0.1:8765/?token=query-token');
  assert.equal(extractToken({ authorization: ['Bearer first', 'Bearer second'] }, withQuery), 'query-token');
  assert.equal(extractToken({ authorization: ['Bearer only'] }, new URL('http://127.0.0.1:8765/')), null);
  assert.equal(extractToken({ authorization: [] }, withQuery), 'query-token');
});

test('extractToken keeps the full bearer value when it contains inner spaces or punctuation', () => {
  const url = new URL('http://127.0.0.1:8765/');
  assert.equal(extractToken({ authorization: 'Bearer abc.def-ghi_jkl' }, url), 'abc.def-ghi_jkl');
  assert.equal(extractToken({ authorization: 'BEARER\ttabbed-token' }, url), 'tabbed-token');
  // The query parameter is only consulted when no bearer header was usable.
  assert.equal(
    extractToken({ authorization: 'Digest username="x"' }, new URL('http://127.0.0.1:8765/?token=q') ),
    'q',
  );
});

test('generateToken encodes short byte lengths without padding characters', () => {
  for (const [bytes, length] of [[1, 2], [3, 4], [18, 24], [24, 32]] as const) {
    const token = generateToken(bytes);
    assert.equal(token.length, length);
    assert.match(token, /^[A-Za-z0-9_-]+$/);
  }
});
