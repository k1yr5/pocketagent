import assert from 'node:assert/strict';
import test from 'node:test';
import { indentLines, renderQr } from '../src/qr.js';

test('indentLines prefixes every line including empty ones', () => {
  assert.equal(indentLines('a\nb', '> '), '> a\n> b');
  assert.equal(indentLines('', '> '), '> ');
  assert.equal(indentLines('one\n\ntwo', '  '), '  one\n  \n  two');
});

test('renderQr produces a non-empty trimmed half-block QR string', () => {
  const qr = renderQr('http://127.0.0.1:8765/?token=secret');
  assert.ok(qr.length > 0);
  assert.equal(qr, qr.replace(/\s+$/, ''));
  assert.match(qr, /[▀▄█]/);
  assert.notEqual(qr, renderQr('a-different-payload'));
});
