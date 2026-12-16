// Draws the extension icons (a yellow tile with a dark "landing" arrow) as PNGs. No dependencies: pixels are computed
// here and encoded with node:zlib. Run: node scripts/make-icons.mjs  (writes extension/icons/icon{16,32,48,128}.png)
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let acc = [0, 0, 0, 0];
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) { const p = pixel((x + (sx + 0.5) / 4) / size, (y + (sy + 0.5) / 4) / size); acc = acc.map((v, i) => v + p[i]); }
    raw.set(acc.map((v) => Math.round(v / 16)), y * (size * 4 + 1) + 1 + x * 4); // 4x4 supersampling for smooth edges
  }
  const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const YELLOW = [255, 217, 46, 255], INK = [20, 20, 20, 255], CLEAR = [0, 0, 0, 0];
// Unit square: a rounded tile, a dark outline, and a down arrow landing on a bar.
function icon(x, y) {
  const r = 0.2, dx = Math.max(Math.abs(x - 0.5) - (0.5 - r), 0), dy = Math.max(Math.abs(y - 0.5) - (0.5 - r), 0), d = Math.hypot(dx, dy);
  if (d > r) return CLEAR;
  if (d > r - 0.07) return INK;
  const stem = Math.abs(x - 0.5) < 0.07 && y > 0.2 && y < 0.55;
  const head = y >= 0.5 && y < 0.7 && Math.abs(x - 0.5) < (0.7 - y) * 1.2;
  const bar = y > 0.74 && y < 0.82 && Math.abs(x - 0.5) < 0.26;
  return stem || head || bar ? INK : YELLOW;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  mkdirSync('extension/icons', { recursive: true });
  for (const s of [16, 32, 48, 128]) writeFileSync(`extension/icons/icon${s}.png`, png(s, icon));
  console.log('wrote extension/icons/icon{16,32,48,128}.png');
}
