import assert from 'node:assert/strict';
import test from 'node:test';
import { ansiToHtml, escapeHtml, stripAnsi, xterm256ToHex } from '../src/ansi.js';

test('stripAnsi removes SGR, cursor, OSC hyperlink, charset and 8-bit CSI sequences', () => {
  assert.equal(stripAnsi('\x1b[31mred\x1b[0m plain'), 'red plain');
  assert.equal(stripAnsi('\x1b]8;;https://example.com\x07link\x1b]8;;\x07'), 'link');
  assert.equal(stripAnsi('\x1b]0;window title\x1b\\text'), 'text');
  assert.equal(stripAnsi('\x1b[2K\x1b[1Gprogress'), 'progress');
  assert.equal(stripAnsi('\x1b(Bhello'), 'hello');
  assert.equal(stripAnsi('\x1b[38;5;196mx\x1b[0m\x1b[38;2;1;2;3my\x1b[0m'), 'xy');
  assert.equal(stripAnsi('\x9b31mred\x9b0m'), 'red');
  assert.equal(stripAnsi('no escapes here'), 'no escapes here');
  assert.equal(stripAnsi(''), '');
  assert.equal(stripAnsi('line1\nline2\ttab'), 'line1\nline2\ttab');
});

test('ansiToHtml converts basic SGR colors into sanitized spans', () => {
  assert.equal(ansiToHtml('\x1b[31merr\x1b[0m ok'), '<span style="color:#f87171">err</span> ok');
  assert.equal(ansiToHtml('\x1b[1;92mok\x1b[0m'), '<span style="color:#86efac;font-weight:700">ok</span>');
  assert.equal(ansiToHtml('\x1b[2mdim\x1b[22m normal'), '<span style="opacity:.65">dim</span> normal');
  assert.equal(ansiToHtml('\x1b[4;9mboth\x1b[0m'), '<span style="text-decoration:underline line-through">both</span>');
  assert.equal(
    ansiToHtml('\x1b[31;44mX\x1b[0m'),
    '<span style="color:#f87171;background-color:#1e3a8a">X</span>',
  );
  assert.equal(ansiToHtml('\x1b[3;7mi\x1b[0m'), '<span style="color:#0b0f14;background-color:#e5e7eb;font-style:italic">i</span>');
  assert.equal(ansiToHtml('\x1b[38;39mplain'), 'plain');
});

test('ansiToHtml handles 256-color, truecolor and colon sub-parameters', () => {
  assert.equal(ansiToHtml('\x1b[38;5;196mX\x1b[0m'), '<span style="color:#ff0000">X</span>');
  assert.equal(ansiToHtml('\x1b[38;5;9mX\x1b[0m'), '<span style="color:#fca5a5">X</span>');
  assert.equal(ansiToHtml('\x1b[38;5;16mX\x1b[0m'), '<span style="color:#000000">X</span>');
  assert.equal(ansiToHtml('\x1b[48;5;232mX\x1b[0m'), '<span style="background-color:#080808">X</span>');
  assert.equal(ansiToHtml('\x1b[38;2;1;2;3mT\x1b[0m'), '<span style="color:#010203">T</span>');
  assert.equal(ansiToHtml('\x1b[38:2::10:20:30mC\x1b[0m'), '<span style="color:#0a141e">C</span>');
  assert.equal(ansiToHtml('\x1b[38:5:196mD\x1b[0m'), '<span style="color:#ff0000">D</span>');
});

test('ansiToHtml consumes SGR 58 underline-color parameters instead of applying them', () => {
  assert.equal(ansiToHtml('\x1b[58;5;1mX\x1b[0m'), 'X');
  assert.equal(ansiToHtml('\x1b[58:5:1mX\x1b[0m'), 'X');
  assert.equal(ansiToHtml('\x1b[1;58;2;255;0;0mX\x1b[0m'), '<span style="font-weight:700">X</span>');
  assert.equal(ansiToHtml('\x1b[4;58;5;196mU\x1b[0m'), '<span style="text-decoration:underline">U</span>');
});

test('ansiToHtml keeps colon sub-parameters attached to their head code', () => {
  assert.equal(ansiToHtml('\x1b[31;4:0mred\x1b[0m'), '<span style="color:#f87171">red</span>');
  assert.equal(ansiToHtml('\x1b[4:0;32mplain\x1b[0m'), '<span style="color:#4ade80">plain</span>');
  assert.equal(ansiToHtml('\x1b[4;4:0mU\x1b[0m'), 'U');
  assert.equal(ansiToHtml('\x1b[4:3mcurly\x1b[0m'), '<span style="text-decoration:underline">curly</span>');
});

test('ansiToHtml escapes HTML and strips non-SGR control sequences', () => {
  assert.equal(
    ansiToHtml('<script>alert("x")</script> & \'y\''),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
  );
  assert.equal(ansiToHtml('\x1b[31m<b>\x1b[0m'), '<span style="color:#f87171">&lt;b&gt;</span>');
  assert.equal(ansiToHtml('a\x1b[2Kb\x1b]0;title\x07c'), 'abc');
  assert.equal(ansiToHtml('a\x07b'), 'ab');
  assert.equal(escapeHtml('&<>"\''), '&amp;&lt;&gt;&quot;&#39;');
});

test('ansiToHtml keeps style state across text runs and resets on 0 / empty SGR', () => {
  assert.equal(
    ansiToHtml('\x1b[32mgreen \x1b[1mbold\x1b[0m plain'),
    '<span style="color:#4ade80">green </span><span style="color:#4ade80;font-weight:700">bold</span> plain',
  );
  assert.equal(ansiToHtml('\x1b[33mopen without reset'), '<span style="color:#fbbf24">open without reset</span>');
  assert.equal(ansiToHtml('\x1b[mreset'), 'reset');
  assert.equal(ansiToHtml(''), '');
});

test('xterm256ToHex maps cube and grayscale ranges', () => {
  assert.equal(xterm256ToHex(0), '#6b7280');
  assert.equal(xterm256ToHex(15), '#ffffff');
  assert.equal(xterm256ToHex(16), '#000000');
  assert.equal(xterm256ToHex(231), '#ffffff');
  assert.equal(xterm256ToHex(232), '#080808');
  assert.equal(xterm256ToHex(255), '#eeeeee');
  assert.equal(xterm256ToHex(256), undefined);
  assert.equal(xterm256ToHex(-1), undefined);
  assert.equal(xterm256ToHex(Number.NaN), undefined);
});

test('stripAnsi and ansiToHtml drop 8-bit OSC, DCS, SOS, PM and APC strings', () => {
  // The single-byte C1 introducers (0x9d OSC, 0x90 DCS, 0x9f APC, ...) end at
  // 8-bit ST (0x9c) or ESC \ and must not leak their payload as visible text.
  assert.equal(stripAnsi('\x9d0;window title\x9cvisible'), 'visible');
  assert.equal(stripAnsi('\x90q#0;2;0;0;0\x9cok'), 'ok');
  assert.equal(stripAnsi('\x9fapp payload\x1b\\after'), 'after');
  assert.equal(stripAnsi('\x9e'),
    '');
  assert.equal(stripAnsi('\x9d0;title\x07bell'), 'bell');
  assert.equal(ansiToHtml('a\x9d0;title\x9cb'), 'ab');
  assert.equal(ansiToHtml('\x1b[31mred\x90q#0;2;0;0;0\x9cstill\x1b[0m'),
    '<span style="color:#f87171">red</span><span style="color:#f87171">still</span>');
  assert.equal(ansiToHtml('\x9f<b>hidden</b>\x9cshown'), 'shown');
});

test('ansiToHtml swaps explicit colors for inverse video and restores them when inverse is turned off', () => {
  assert.equal(
    ansiToHtml('\x1b[31;44;7mswap\x1b[27m plain'),
    '<span style="color:#1e3a8a;background-color:#f87171">swap</span><span style="color:#f87171;background-color:#1e3a8a"> plain</span>',
  );
  // Inverse without explicit colors falls back to the default dark/light pair.
  assert.equal(
    ansiToHtml('\x1b[7monly\x1b[27m'),
    '<span style="color:#0b0f14;background-color:#e5e7eb">only</span>',
  );
});

test('ansiToHtml renders SGR 8 hidden text as transparent and 28 restores it', () => {
  assert.equal(
    ansiToHtml('\x1b[8msecret\x1b[28m shown'),
    '<span style="color:transparent">secret</span> shown',
  );
});

test('ansiToHtml clears italic, underline and strike with 23, 24 and 29 while keeping the other attributes', () => {
  assert.equal(
    ansiToHtml('\x1b[3;4;9mstyled\x1b[23;24;29m plain'),
    '<span style="font-style:italic;text-decoration:underline line-through">styled</span> plain',
  );
  assert.equal(ansiToHtml('\x1b[1;2mboth\x1b[22m plain'), '<span style="font-weight:700;opacity:.65">both</span> plain');
});

test('xterm256ToHex handles palette boundaries, floors fractional indexes and rejects out-of-range input', () => {
  assert.equal(xterm256ToHex(0), '#6b7280');
  assert.equal(xterm256ToHex(7), '#e5e7eb');
  assert.equal(xterm256ToHex(8), '#9ca3af');
  assert.equal(xterm256ToHex(15), '#ffffff');
  assert.equal(xterm256ToHex(16), '#000000');
  assert.equal(xterm256ToHex(196.9), '#ff0000');
  assert.equal(xterm256ToHex(231), '#ffffff');
  assert.equal(xterm256ToHex(232), '#080808');
  assert.equal(xterm256ToHex(255), '#eeeeee');
  for (const bad of [-0.5, -1, 256, 1000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(xterm256ToHex(bad), undefined, `index ${String(bad)} should not map to a color`);
  }
});

test('ansiToHtml drops DEL and stray C1 controls that are not escape introducers', () => {
  const raw = ['a', String.fromCharCode(0x7f), 'b', String.fromCharCode(0x85), 'c', String.fromCharCode(0x9c), 'd', String.fromCharCode(0x91), 'e'].join('');
  assert.equal(ansiToHtml(raw), 'abcde');
  // SGR styling and allowed whitespace survive while the control bytes do not.
  assert.equal(
    ansiToHtml(String.fromCharCode(0x1b) + '[31mred' + String.fromCharCode(0x7f) + '\t' + String.fromCharCode(0x9b) + '0m'),
    '<span style="color:#f87171">red' + String.fromCharCode(9) + '</span>',
  );
  assert.equal(ansiToHtml(String.fromCharCode(0x9c) + String.fromCharCode(0x9f)), '');
});
