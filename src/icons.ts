import zlib from 'node:zlib';

/**
 * Generates PNG app icons with zero dependencies: raw RGBA pixels encoded as
 * PNG (IHDR + zlib-deflated IDAT + IEND) with CRC32 checksums.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) === 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = (CRC_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([length, typeAndData, crc]);
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp01(t);
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

/** Signed distance to a rounded rectangle centred at (0,0). Negative inside. */
function sdRoundRect(x: number, y: number, halfW: number, halfH: number, radius: number): number {
  const qx = Math.abs(x) - halfW + radius;
  const qy = Math.abs(y) - halfH + radius;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - radius;
}

/** Distance from point p to segment ab. */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : clamp01((wx * vx + wy * vy) / len2);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/** Anti-aliased coverage for a stroke of half-thickness `half` at signed distance `dist`. */
function strokeCoverage(dist: number, half: number, pixel: number): number {
  // Coverage transitions over roughly one pixel around the edge.
  return clamp01(0.5 + (half - Math.abs(dist)) / pixel);
}

/**
 * Draws the pocketagent icon: a dark pocket outline with a mint `>_` prompt
 * inside. Coordinates are expressed in units of the icon size so every size
 * renders consistently.
 */
export function createIconPng(size: number): Buffer {
  // Match the other helpers: non-finite sizes used to reach Buffer.alloc as
  // NaN/Infinity and throw ERR_OUT_OF_RANGE. Fall back to the 16px floor.
  const s = Number.isFinite(size) ? Math.max(16, Math.floor(size)) : 16;
  const pixel = 1 / s;
  const bgTop = hexToRgb('#0b1524');
  const bgBottom = hexToRgb('#060a10');
  const glowColor = hexToRgb('#134e4a');
  const mint = hexToRgb('#5eead4');
  const mintBright = hexToRgb('#99f6e4');
  const amber = hexToRgb('#fbbf24');

  const raw = Buffer.alloc((s * 4 + 1) * s);

  // Shape geometry in normalized [0,1] coordinates (safely inside the maskable zone).
  const stroke = 0.046;
  const pocketHalfW = 0.285;
  const pocketHalfH = 0.315;
  const pocketRadius = 0.105;
  const chevron = [
    [0.345, 0.385, 0.455, 0.5],
    [0.455, 0.5, 0.345, 0.615],
  ] as const;
  const underscore = [0.515, 0.615, 0.66, 0.615] as const;
  const promptHalf = 0.04;

  for (let y = 0; y < s; y += 1) {
    raw[y * (s * 4 + 1)] = 0; // PNG filter type: None
    for (let x = 0; x < s; x += 1) {
      const u = (x + 0.5) * pixel;
      const v = (y + 0.5) * pixel;

      // Background: vertical gradient with a soft teal glow behind the pocket.
      let color = mix(bgTop, bgBottom, v);
      const glowDist = Math.hypot(u - 0.5, v - 0.5);
      const glow = clamp01(1 - glowDist / 0.62) ** 2 * 0.55;
      color = mix(color, glowColor, glow);

      // Pocket outline.
      const pocketDist = sdRoundRect(u - 0.5, v - 0.5, pocketHalfW, pocketHalfH, pocketRadius);
      const outline = strokeCoverage(pocketDist, stroke / 2, pixel);
      if (outline > 0) {
        const shine = clamp01(1 - (u + v) * 0.55);
        color = mix(color, mix(mint, mintBright, shine), outline * 0.95);
      }

      // Inner prompt `>_` strokes.
      let promptCover = 0;
      for (const [ax, ay, bx, by] of chevron) {
        const d = distToSegment(u, v, ax, ay, bx, by);
        promptCover = Math.max(promptCover, strokeCoverage(d, promptHalf, pixel));
      }
      const underDist = distToSegment(u, v, underscore[0], underscore[1], underscore[2], underscore[3]);
      promptCover = Math.max(promptCover, strokeCoverage(underDist, promptHalf, pixel));
      if (promptCover > 0) color = mix(color, mintBright, promptCover);

      // Small amber "activity" dot near the pocket's top-right corner.
      const dotDist = Math.hypot(u - 0.79, v - 0.19);
      const dotCover = clamp01(0.5 + (0.034 - dotDist) / pixel);
      if (dotCover > 0) color = mix(color, amber, dotCover);

      // Subtle vignette so the icon reads well on both dark and light launchers.
      const edge = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2;
      color = mix(color, bgBottom, clamp01((edge - 0.86) / 0.14) * 0.35);

      const offset = y * (s * 4 + 1) + 1 + x * 4;
      raw[offset] = Math.round(clamp01(color.r / 255) * 255);
      raw[offset + 1] = Math.round(clamp01(color.g / 255) * 255);
      raw[offset + 2] = Math.round(clamp01(color.b / 255) * 255);
      raw[offset + 3] = 255;
    }
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(s, 0);
  ihdr.writeUInt32BE(s, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

const iconCache = new Map<number, Buffer>();

export function getIconPng(size: 192 | 512): Buffer {
  let cached = iconCache.get(size);
  if (!cached) {
    cached = createIconPng(size);
    iconCache.set(size, cached);
  }
  return cached;
}

export const ICON_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
  '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1524"/><stop offset="1" stop-color="#060a10"/></linearGradient></defs>',
  '<rect width="64" height="64" rx="14" fill="url(#g)"/>',
  '<rect x="13.5" y="11.5" width="37" height="41" rx="8" fill="none" stroke="#5eead4" stroke-width="3"/>',
  '<path d="M22 25l7 7-7 7M33 39.5h10" fill="none" stroke="#99f6e4" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>',
  '<circle cx="50.5" cy="12.5" r="3.2" fill="#fbbf24"/>',
  '</svg>',
].join('');
