// Checks the apartment/ folder: which rooms have a panorama and photos, and
// whether each panorama looks like a full 360° equirectangular image (2:1).
//   npm run check-photos
import { readdirSync, readFileSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { join, extname } from 'node:path';

const ROOT = new URL('../apartment/', import.meta.url).pathname;
const IMAGE = /\.(jpe?g|png|webp)$/i;
const layout = JSON.parse(readFileSync(join(ROOT, 'apartment.json'), 'utf8'));
const layoutIds = new Set(layout.rooms.map((r) => r.id));

function head(file, n = 256 * 1024) {
  const fd = openSync(file, 'r');
  const buf = Buffer.alloc(Math.min(n, statSync(file).size));
  readSync(fd, buf, 0, buf.length, 0);
  closeSync(fd);
  return buf;
}

/** Width/height from the file header (JPEG, PNG, WebP), without dependencies. */
function size(file) {
  const b = head(file);
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length - 9) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}

const dirs = readdirSync(ROOT).filter((d) => statSync(join(ROOT, d)).isDirectory());
let problems = 0;
console.log(`\nApartment folder: ${ROOT}\n`);
for (const id of [...new Set([...layoutIds, ...dirs])].sort()) {
  const inLayout = layoutIds.has(id);
  const files = dirs.includes(id) ? readdirSync(join(ROOT, id)).filter((f) => IMAGE.test(f)).sort() : [];
  const pano = files.find((f) => /^pano(rama)?([-_ .]|$)/i.test(f));
  const photos = files.filter((f) => f !== pano);
  console.log(`■ ${id}${inLayout ? '' : '   ⚠ folder is not in apartment.json yet (that is fine, I will add it)'}`);
  if (!pano) console.log('    panorama : — none (add panorama.jpg)');
  else {
    const s = size(join(ROOT, id, pano));
    const ratio = s ? s.w / s.h : NaN;
    const ok = Math.abs(ratio - 2) < 0.05;
    if (!ok) problems++;
    console.log(`    panorama : ${pano}  ${s ? `${s.w}×${s.h} (${ratio.toFixed(2)}:1)` : 'size unknown'}  ${ok ? '✓ full 360° (2:1)' : '⚠ not 2:1: a partial panorama. It is shown as it is, not projected onto the walls'}`);
  }
  console.log(`    photos   : ${photos.length ? photos.join(', ') : '— none'}`);
  const scans = dirs.includes(id) ? readdirSync(join(ROOT, id)).filter((f) => /\.glb$/i.test(f)) : [];
  if (scans.length) console.log(`    3D scan  : ${scans.join(', ')}  ✓ used to measure the room and place its furniture`);
  const other = dirs.includes(id) ? readdirSync(join(ROOT, id)).filter((f) => !IMAGE.test(f) && !/\.glb$/i.test(f) && !f.startsWith('.')) : [];
  if (other.length) console.log(`    ignored  : ${other.join(', ')} (only .jpg .jpeg .png .webp images and .glb scans are used; convert HEIC to JPG)`);
}
const n = dirs.filter((d) => readdirSync(join(ROOT, d)).some((f) => /^pano(rama)?([-_ .]|$)/i.test(f))).length;
console.log(problems ? `\n${problems} panorama(s) are partial (not 2:1).\n` : n ? `\n${n} panorama(s) found, all full 360° (2:1).\n` : '\nNo panoramas yet.\n');
