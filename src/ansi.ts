/**
 * Zero-dependency ANSI handling: strip control sequences or convert SGR colors
 * into sanitized HTML spans for the terminal stream.
 */

const ESC = 0x1b;
const CSI_8BIT = 0x9b;
const BEL = 0x07;

const ANSI_COLORS = ['#6b7280', '#f87171', '#4ade80', '#fbbf24', '#60a5fa', '#c084fc', '#22d3ee', '#e5e7eb'];
const ANSI_BRIGHT = ['#9ca3af', '#fca5a5', '#86efac', '#fde68a', '#93c5fd', '#d8b4fe', '#67e8f9', '#ffffff'];
const ANSI_BG = ['#374151', '#7f1d1d', '#14532d', '#78350f', '#1e3a8a', '#581c87', '#164e63', '#d1d5db'];
const ANSI_BG_BRIGHT = ['#4b5563', '#991b1b', '#166534', '#92400e', '#1d4ed8', '#6b21a8', '#155e75', '#f9fafb'];

interface CsiSequence {
  end: number;
  params: string;
  final: string;
}

/** Reads a CSI sequence. `i` points just after "ESC [" or the 8-bit CSI byte. */
function readCsi(input: string, i: number): CsiSequence | null {
  let j = i;
  const n = input.length;
  while (j < n) {
    const c = input.charCodeAt(j);
    if (c >= 0x40 && c <= 0x7e) {
      return { end: j + 1, params: input.slice(i, j), final: input.charAt(j) };
    }
    if (c >= 0x20 && c <= 0x3f) {
      j += 1;
      continue;
    }
    return null;
  }
  return null;
}

/** Skips an OSC / DCS / PM / APC string body until BEL, ST (ESC \\) or 8-bit ST. */
function skipStringSequence(input: string, i: number): number {
  const n = input.length;
  let j = i;
  while (j < n) {
    const c = input.charCodeAt(j);
    if (c === BEL || c === 0x9c) return j + 1;
    if (c === ESC && input.charCodeAt(j + 1) === 0x5c) return j + 2;
    j += 1;
  }
  return n;
}

/** 8-bit C1 string introducers: DCS, SOS, OSC, PM and APC (the single-byte forms of ESC P/X/]/^/_). */
function isC1StringIntroducer(c: number): boolean {
  return c === 0x90 || c === 0x98 || c === 0x9d || c === 0x9e || c === 0x9f;
}

/** Returns the index just past the escape sequence starting at `i` (input[i] === ESC). */
function skipEscape(input: string, i: number): number {
  const n = input.length;
  if (i + 1 >= n) return n;
  const next = input.charCodeAt(i + 1);
  if (next === 0x5b) {
    // ESC [
    const seq = readCsi(input, i + 2);
    return seq ? seq.end : i + 2;
  }
  if (next === 0x5d) return skipStringSequence(input, i + 2); // ESC ] OSC
  if (next === 0x50 || next === 0x58 || next === 0x5e || next === 0x5f) {
    // DCS, SOS, PM, APC
    return skipStringSequence(input, i + 2);
  }
  if (next >= 0x20 && next <= 0x2f) {
    // Charset designation / intermediate sequences (e.g. ESC ( B).
    let j = i + 2;
    while (j < n && input.charCodeAt(j) >= 0x20 && input.charCodeAt(j) <= 0x2f) j += 1;
    return Math.min(n, j + 1);
  }
  return Math.min(n, i + 2);
}

/** Removes ANSI escape sequences (CSI, OSC/DCS strings in ESC or 8-bit form, charset, single-character escapes). */
export function stripAnsi(input: string): string {
  if (!input) return '';
  let out = '';
  let i = 0;
  const n = input.length;
  while (i < n) {
    const c = input.charCodeAt(i);
    if (c === ESC) {
      i = skipEscape(input, i);
      continue;
    }
    if (isC1StringIntroducer(c)) {
      i = skipStringSequence(input, i + 1);
      continue;
    }
    if (c === CSI_8BIT) {
      const seq = readCsi(input, i + 1);
      i = seq ? seq.end : i + 1;
      continue;
    }
    out += input.charAt(i);
    i += 1;
  }
  return out;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbHex(r: number, g: number, b: number): string {
  const h = (v: number): string => clampByte(v).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Maps an xterm 256-color index to a CSS hex color. */
export function xterm256ToHex(index: number): string | undefined {
  if (!Number.isFinite(index)) return undefined;
  const n = Math.floor(index);
  if (n >= 0 && n < 8) return ANSI_COLORS[n];
  if (n >= 8 && n < 16) return ANSI_BRIGHT[n - 8];
  if (n >= 16 && n < 232) {
    const v = n - 16;
    const steps = [0, 95, 135, 175, 215, 255];
    const r = steps[Math.floor(v / 36)] ?? 0;
    const g = steps[Math.floor((v % 36) / 6)] ?? 0;
    const b = steps[v % 6] ?? 0;
    return rgbHex(r, g, b);
  }
  if (n >= 232 && n < 256) {
    const level = 8 + (n - 232) * 10;
    return rgbHex(level, level, level);
  }
  return undefined;
}

interface StyleState {
  fg: string | undefined;
  bg: string | undefined;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  inverse: boolean;
  hidden: boolean;
}

function freshStyle(): StyleState {
  return {
    fg: undefined,
    bg: undefined,
    bold: false,
    dim: false,
    italic: false,
    underline: false,
    strike: false,
    inverse: false,
    hidden: false,
  };
}

function resetStyle(state: StyleState): void {
  const fresh = freshStyle();
  state.fg = fresh.fg;
  state.bg = fresh.bg;
  state.bold = false;
  state.dim = false;
  state.italic = false;
  state.underline = false;
  state.strike = false;
  state.inverse = false;
  state.hidden = false;
}

/** Parses SGR parameters, including ISO 8613-6 colon sub-parameters such as 38:2::r:g:b. */
function parseSgrParams(raw: string): number[] {
  if (raw === '') return [0];
  const out: number[] = [];
  const groups = raw.split(';');
  for (const group of groups) {
    if (group.includes(':')) {
      const subs = group.split(':');
      const head = Number(subs[0] === '' ? 0 : subs[0]);
      if (head === 4) {
        // 4:0 turns underline off; 4:1..4:5 select single, double, curly, dotted or dashed underline.
        // Emit one code for the whole group so the style digit is never read as its own SGR code.
        out.push(subs[1] === '0' ? 24 : 4);
        continue;
      }
      out.push(head);
      if (head === 38 || head === 48 || head === 58) {
        // 38:5:n / 38:2:colorspace:r:g:b (the color-space id may be empty)
        if (subs[1] === '5') {
          out.push(5, Number(subs[2] ?? 0));
        } else if (subs[1] === '2') {
          const rest = subs.slice(2).filter((s) => s !== '');
          // With an explicit colour-space id there are 4 remaining tokens; drop the first.
          const rgb = rest.length >= 4 ? rest.slice(1, 4) : rest.slice(0, 3);
          out.push(2, Number(rgb[0] ?? 0), Number(rgb[1] ?? 0), Number(rgb[2] ?? 0));
        }
      }
    } else {
      out.push(Number(group === '' ? 0 : group));
    }
  }
  return out.map((n) => (Number.isFinite(n) ? n : 0));
}

function readExtendedColor(params: number[], start: number): { color: string | undefined; consumed: number } {
  const mode = params[start];
  if (mode === 5) {
    if (start + 1 >= params.length) return { color: undefined, consumed: params.length - start };
    return { color: xterm256ToHex(params[start + 1] ?? 0), consumed: 2 };
  }
  if (mode === 2) {
    if (start + 3 >= params.length) return { color: undefined, consumed: params.length - start };
    return {
      color: rgbHex(params[start + 1] ?? 0, params[start + 2] ?? 0, params[start + 3] ?? 0),
      consumed: 4,
    };
  }
  return { color: undefined, consumed: mode === undefined ? 0 : 1 };
}

function applySgr(state: StyleState, rawParams: string): void {
  const params = parseSgrParams(rawParams);
  let i = 0;
  while (i < params.length) {
    const code = params[i] ?? 0;
    if (code === 0) {
      resetStyle(state);
    } else if (code === 1) {
      state.bold = true;
    } else if (code === 2) {
      state.dim = true;
    } else if (code === 3) {
      state.italic = true;
    } else if (code === 4) {
      state.underline = true;
    } else if (code === 7) {
      state.inverse = true;
    } else if (code === 8) {
      state.hidden = true;
    } else if (code === 9) {
      state.strike = true;
    } else if (code === 22) {
      state.bold = false;
      state.dim = false;
    } else if (code === 23) {
      state.italic = false;
    } else if (code === 24) {
      state.underline = false;
    } else if (code === 27) {
      state.inverse = false;
    } else if (code === 28) {
      state.hidden = false;
    } else if (code === 29) {
      state.strike = false;
    } else if (code >= 30 && code <= 37) {
      state.fg = ANSI_COLORS[code - 30];
    } else if (code === 38) {
      const ext = readExtendedColor(params, i + 1);
      if (ext.color) state.fg = ext.color;
      i += Math.max(0, ext.consumed);
    } else if (code === 39) {
      state.fg = undefined;
    } else if (code >= 40 && code <= 47) {
      state.bg = ANSI_BG[code - 40];
    } else if (code === 48) {
      const ext = readExtendedColor(params, i + 1);
      if (ext.color) state.bg = ext.color;
      i += Math.max(0, ext.consumed);
    } else if (code === 49) {
      state.bg = undefined;
    } else if (code === 58) {
      // Underline colour (58;5;n / 58;2;r;g;b): consumed, not rendered, so its arguments cannot leak as SGR codes.
      const ext = readExtendedColor(params, i + 1);
      i += Math.max(0, ext.consumed);
    } else if (code >= 90 && code <= 97) {
      state.fg = ANSI_BRIGHT[code - 90];
    } else if (code >= 100 && code <= 107) {
      state.bg = ANSI_BG_BRIGHT[code - 100];
      // 5/6 (blink), 25, 53/55 (overline) and anything unknown are intentionally ignored.
    }
    i += 1;
  }
}

function styleToCss(s: StyleState): string {
  const parts: string[] = [];
  let fg = s.fg;
  let bg = s.bg;
  if (s.inverse) {
    const nextFg = bg ?? '#0b0f14';
    const nextBg = fg ?? '#e5e7eb';
    fg = nextFg;
    bg = nextBg;
  }
  if (s.hidden) fg = 'transparent';
  if (fg) parts.push(`color:${fg}`);
  if (bg) parts.push(`background-color:${bg}`);
  if (s.bold) parts.push('font-weight:700');
  if (s.dim) parts.push('opacity:.65');
  if (s.italic) parts.push('font-style:italic');
  const deco: string[] = [];
  if (s.underline) deco.push('underline');
  if (s.strike) deco.push('line-through');
  if (deco.length > 0) parts.push(`text-decoration:${deco.join(' ')}`);
  return parts.join(';');
}

/**
 * Converts ANSI SGR output into sanitized HTML spans.
 * All text is HTML-escaped; non-SGR escape sequences are stripped.
 */
export function ansiToHtml(input: string): string {
  if (!input) return '';
  const style = freshStyle();
  let html = '';
  let buf = '';
  let i = 0;
  const n = input.length;

  const flush = (): void => {
    if (buf === '') return;
    const css = styleToCss(style);
    const escaped = escapeHtml(buf);
    html += css ? `<span style="${css}">${escaped}</span>` : escaped;
    buf = '';
  };

  while (i < n) {
    const c = input.charCodeAt(i);
    if (c === ESC) {
      const next = input.charCodeAt(i + 1);
      if (next === 0x5b) {
        const seq = readCsi(input, i + 2);
        if (!seq) {
          i += 2;
          continue;
        }
        if (seq.final === 'm') {
          flush();
          applySgr(style, seq.params);
        }
        i = seq.end;
        continue;
      }
      flush();
      i = skipEscape(input, i);
      continue;
    }
    if (isC1StringIntroducer(c)) {
      flush();
      i = skipStringSequence(input, i + 1);
      continue;
    }
    if (c === CSI_8BIT) {
      const seq = readCsi(input, i + 1);
      if (seq) {
        if (seq.final === 'm') {
          flush();
          applySgr(style, seq.params);
        }
        i = seq.end;
      } else {
        i += 1;
      }
      continue;
    }
    if (c === BEL || c === 0x00 || c === 0x7f || (c >= 0x80 && c <= 0x9f) || (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d)) {
      i += 1;
      continue;
    }
    buf += input.charAt(i);
    i += 1;
  }
  flush();
  return html;
}
