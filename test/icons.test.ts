import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { createIconPng, getIconPng, ICON_SVG } from '../src/icons.js';

interface PngInfo {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  idat: Buffer;
  chunks: string[];
}

function parsePng(buf: Buffer): PngInfo {
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idats: Buffer[] = [];
  const chunks: string[] = [];
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    chunks.push(type);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8] ?? 0;
      colorType = data[9] ?? 0;
    } else if (type === 'IDAT') {
      idats.push(data);
    }
    offset += 12 + length;
  }
  return { width, height, bitDepth, colorType, idat: Buffer.concat(idats), chunks };
}

test('createIconPng produces valid RGBA PNGs with the requested dimensions', () => {
  for (const size of [192, 512] as const) {
    const png = createIconPng(size);
    const info = parsePng(png);
    assert.equal(info.width, size);
    assert.equal(info.height, size);
    assert.equal(info.bitDepth, 8);
    assert.equal(info.colorType, 6);
    assert.deepEqual(info.chunks, ['IHDR', 'IDAT', 'IEND']);
    const raw = zlib.inflateSync(info.idat);
    assert.equal(raw.length, (size * 4 + 1) * size);
    // Every scanline starts with filter type 0 and every alpha byte is opaque.
    for (let y = 0; y < size; y += 1) {
      assert.equal(raw[y * (size * 4 + 1)], 0);
    }
    // The icon is not a flat single-colour image.
    const unique = new Set<number>();
    for (let i = 1; i < Math.min(raw.length, 4 + size * 4 * 8); i += 4) {
      unique.add(raw.readUInt32BE(i - 1));
    }
    assert.ok(unique.size > 10);
  }
});

test('createIconPng clamps non-finite and undersized dimensions to the 16px floor', () => {
  const floor = createIconPng(16);
  for (const size of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -5, 15.9]) {
    const png = createIconPng(size);
    const info = parsePng(png);
    assert.equal(info.width, 16, `size ${size} should clamp to 16`);
    assert.equal(info.height, 16, `size ${size} should clamp to 16`);
    assert.deepEqual(info.chunks, ['IHDR', 'IDAT', 'IEND']);
    assert.ok(png.equals(floor));
  }
  const fractional = parsePng(createIconPng(16.9));
  assert.equal(fractional.width, 16);
});

test('getIconPng caches buffers and sizes differ', () => {
  const a = getIconPng(192);
  const b = getIconPng(192);
  assert.equal(a, b);
  assert.notEqual(a.length, getIconPng(512).length);
  assert.notEqual(getIconPng(192), getIconPng(512));
});

test('ICON_SVG is a self-contained SVG', () => {
  assert.ok(ICON_SVG.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(ICON_SVG.includes('viewBox="0 0 64 64"'));
  assert.ok(ICON_SVG.endsWith('</svg>'));
});

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

test('createIconPng floors fractional sizes above the floor and writes valid CRC32 for every chunk', () => {
  const png = createIconPng(37.8);
  const info = parsePng(png);
  assert.equal(info.width, 37);
  assert.equal(info.height, 37);
  assert.equal(info.bitDepth, 8);
  assert.equal(info.colorType, 6);
  assert.equal(zlib.inflateSync(info.idat).length, (37 * 4 + 1) * 37);

  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString('ascii');
    const body = png.subarray(offset + 4, offset + 8 + length);
    const stored = png.readUInt32BE(offset + 8 + length);
    assert.equal(crc32(body), stored, `${type} chunk CRC must match its type and data`);
    offset += 12 + length;
  }
  assert.equal(offset, png.length, 'chunk lengths must tile the whole PNG');
});
