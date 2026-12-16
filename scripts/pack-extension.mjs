// Packs extension/ into a deterministic zip (sorted names, fixed 1980-01-01 timestamps, deflate) with a minimal ZIP writer.
// Run: node scripts/pack-extension.mjs  -> public/downloads/landed-extension-<version>.zip and public/downloads/landed-extension.zip
import { deflateRawSync } from 'node:zlib';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32 } from './make-icons.mjs';

// files: [{ name, data: Buffer }]. Returns the zip as a Buffer.
export function zip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const f of [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const name = Buffer.from(f.name, 'utf8'), packed = deflateRawSync(f.data, { level: 9 }), crc = crc32(f.data);
    const head = (sig, extra) => { const b = Buffer.alloc(extra); b.writeUInt32LE(sig, 0); return b; };
    const l = head(0x04034b50, 30);
    l.writeUInt16LE(20, 4); l.writeUInt16LE(0x0800, 6); l.writeUInt16LE(8, 8); l.writeUInt16LE(0, 10); l.writeUInt16LE(0x21, 12); // utf-8 names, deflate, 1980-01-01 00:00
    l.writeUInt32LE(crc, 14); l.writeUInt32LE(packed.length, 18); l.writeUInt32LE(f.data.length, 22); l.writeUInt16LE(name.length, 26); l.writeUInt16LE(0, 28);
    const c = head(0x02014b50, 46);
    c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(0, 38); c.writeUInt32LE(offset, 42); // no extra field, comment, disk number or attributes
    locals.push(l, name, packed); centrals.push(c, name);
    offset += l.length + name.length + packed.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

export function extensionFiles(dir = 'extension') {
  const out = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (!/^\./.test(n)) out.push({ name: relative(dir, p).split(sep).join('/'), data: readFileSync(p) }); } };
  walk(dir);
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const version = JSON.parse(readFileSync('extension/manifest.json', 'utf8')).version;
  const files = extensionFiles();
  if (!files.some((f) => f.name === 'icons/icon128.png')) throw new Error('Run node scripts/make-icons.mjs first');
  const buf = zip(files);
  mkdirSync('public/downloads', { recursive: true });
  writeFileSync(`public/downloads/landed-extension-${version}.zip`, buf);
  writeFileSync('public/downloads/landed-extension.zip', buf);
  console.log(`packed ${files.length} files, ${buf.length} bytes -> public/downloads/landed-extension-${version}.zip and landed-extension.zip`);
}
