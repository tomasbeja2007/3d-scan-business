// Procedural PBR textures: colour (albedo), roughness and normal maps generated
// in the browser from tileable noise. No external image files, no licensing.

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Tileable value noise
// ---------------------------------------------------------------------------

function hash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Value noise in [0,1], tileable with period (px, py) lattice cells. */
function vnoise(x, y, px, py, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = smooth(x - xi), yf = smooth(y - yi);
  const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px;
  const y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
  const a = hash(x0, y0, seed), b = hash(x1, y0, seed), c = hash(x0, y1, seed), d = hash(x1, y1, seed);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

/** Fractal noise; u, v in [0,1) tile seamlessly. fx, fy = base frequency (integer). */
function fbm(u, v, fx, fy, octaves, seed) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u * fx, v * fy, fx, fy, seed + o * 31);
    norm += amp;
    fx *= 2;
    fy *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

function rng(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

// ---------------------------------------------------------------------------
// Map helpers
// ---------------------------------------------------------------------------

// Textures live on a canvas (not a DataTexture) so the 3D-file exporters (glTF, USDZ) can save them.
function makeTexture(data, size, srgb) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), size, size), 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; // row 0 at v = 0, as the generators assume
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Height field (Float32Array, size²) -> tangent-space normal map. */
function normalFromHeight(height, size, strength) {
  const out = new Uint8Array(size * size * 4);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      out[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      out[i + 1] = ((dy / len) * 0.5 + 0.5) * 255; // DataTexture rows go bottom-up
      out[i + 2] = (1 / len) * 0.5 * 255 + 127.5;
      out[i + 3] = 255;
    }
  return makeTexture(out, size, false);
}

function packGray(values, size) {
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, values[i] * 255));
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return makeTexture(out, size, false);
}

// ---------------------------------------------------------------------------
// Generators. Each returns { map, roughnessMap, normalMap, normalScale }.
// ---------------------------------------------------------------------------

/** Oak plank floor. One texture tile = 8 planks across. */
export function plankTextures({ base = [196, 160, 120], size = 1024, rows = 8, seed = 7, style = 'oak', lengths = [0.42, 0.5], tones = [0.82, 0.26] } = {}) {
  const r = rng(seed);
  const col = new Uint8Array(size * size * 4);
  const rough = new Float32Array(size * size);
  const height = new Float32Array(size * size);
  const ph = size / rows;
  // Per row: plank end positions (wrapping), and per-plank tint/seed.
  const rowsData = [];
  for (let i = 0; i < rows; i++) {
    const ends = [];
    let x = r() * size;
    const start = x;
    while (x < start + size) {
      ends.push(x);
      x += size * (lengths[0] + r() * lengths[1]);
    }
    rowsData.push({ ends, planks: ends.map(() => ({ tone: tones[0] + r() * tones[1], warm: (r() - 0.5) * 0.08, s: Math.floor(r() * 1000) })) });
  }
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / ph);
    const ly = y - row * ph;
    const { ends, planks } = rowsData[row];
    for (let x = 0; x < size; x++) {
      // which plank (positions wrap around the tile)
      let k = ends.length - 1, lx = 0;
      for (let j = 0; j < ends.length; j++) {
        const e0 = ends[j], e1 = j + 1 < ends.length ? ends[j + 1] : ends[0] + size;
        const xx = x < ends[0] ? x + size : x;
        if (xx >= e0 && xx < e1) { k = j; lx = xx - e0; break; }
      }
      const p = planks[k];
      const e1 = (k + 1 < ends.length ? ends[k + 1] : ends[0] + size) - ends[k];
      const u = x / size, v = y / size;
      // Grain: stripes running along the plank, warped by low-frequency noise.
      const warp = fbm(u, v, 4, 16, 3, p.s) * 9;
      let rings, g;
      const fine = fbm(u, v, 64, 512, 2, p.s + 3);
      const blotch = fbm(u, v, 8, 8, 3, 99);
      if (style === 'ash') {
        // Ash / white-oak look: pale board with crisp darker "cathedral" grain lines.
        const across = ly / ph - 0.5;
        const arch = Math.abs(across + 0.28 * Math.sin((lx / e1) * Math.PI * 2 + p.s)) * 3.2;
        const phase = arch * 9 + warp * 0.5 + (lx / e1) * 2.5;
        const line = Math.pow(0.5 + 0.5 * Math.sin(phase * Math.PI), 10);
        const flecks = Math.pow(fbm(u, v, 16, 256, 2, p.s + 9), 3);
        rings = line;
        g = 0.97 - line * 0.2 - flecks * 0.12 + (fine - 0.5) * 0.06 + (blotch - 0.5) * 0.05;
      } else {
        rings = 0.5 + 0.5 * Math.sin((ly / ph) * 22 + warp + p.s);
        g = 0.9 + rings * 0.07 + (fine - 0.5) * 0.12 + (blotch - 0.5) * 0.1;
      }
      const t = p.tone * g;
      const i = y * size + x;
      col[i * 4] = Math.min(255, base[0] * t * (1 + p.warm));
      col[i * 4 + 1] = Math.min(255, base[1] * t);
      col[i * 4 + 2] = Math.min(255, base[2] * t * (1 - p.warm));
      col[i * 4 + 3] = 255;
      // Bevelled seams between planks.
      const edge = Math.min(ly, ph - ly, lx, e1 - lx);
      const bevel = Math.min(1, edge / 2.2);
      height[i] = bevel * 0.6 + rings * 0.03 + fine * 0.05;
      rough[i] = 0.5 + (1 - bevel) * 0.3 + (fine - 0.5) * 0.2 + rings * 0.05;
      if (bevel < 1) {
        const dark = 0.55 + 0.45 * bevel;
        col[i * 4] *= dark; col[i * 4 + 1] *= dark; col[i * 4 + 2] *= dark;
      }
    }
  }
  return { map: makeTexture(col, size, true), roughnessMap: packGray(rough, size), normalMap: normalFromHeight(height, size, 2.2), normalScale: 0.7 };
}

/** Polished white marble with soft grey veins (tileable). */
export function marbleTextures({ size = 1024, base = [238, 235, 230], vein = [150, 150, 154], seed = 17 } = {}) {
  const col = new Uint8Array(size * size * 4);
  const rough = new Float32Array(size * size);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const w = fbm(u, v, 3, 3, 5, seed);
      const w2 = fbm(u, v, 6, 6, 4, seed + 4);
      const main = Math.pow(1 - Math.abs(Math.sin((u + v * 0.6) * Math.PI * 2 + w * 9)), 14);
      const thin = Math.pow(1 - Math.abs(Math.sin((u * 0.4 - v) * Math.PI * 4 + w2 * 12)), 40) * 0.6;
      const cloud = fbm(u, v, 8, 8, 4, seed + 8);
      const k = Math.min(1, main * 0.85 + thin) * (0.55 + cloud * 0.6);
      const i = y * size + x;
      for (let c = 0; c < 3; c++) col[i * 4 + c] = base[c] * (0.97 + (cloud - 0.5) * 0.05) * (1 - k) + vein[c] * k;
      col[i * 4 + 3] = 255;
      height[i] = cloud * 0.02;
      rough[i] = 0.12 + cloud * 0.06;
    }
  return { map: makeTexture(col, size, true), roughnessMap: packGray(rough, size), normalMap: normalFromHeight(height, size, 0.5), normalScale: 0.2 };
}

/** Square tiles with recessed grout. */
export function tileTextures({ n = 4, base = [205, 205, 203], grout = [150, 148, 144], size = 1024, gloss = 0.22, seed = 11, mottle = 0.06 } = {}) {
  const r = rng(seed);
  const tones = Array.from({ length: n * n }, () => 0.95 + r() * 0.08);
  const col = new Uint8Array(size * size * 4);
  const rough = new Float32Array(size * size);
  const height = new Float32Array(size * size);
  const t = size / n;
  const gw = Math.max(2, size / 220); // grout half-width in px
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const tx = Math.floor(x / t), ty = Math.floor(y / t);
      const lx = x - tx * t, ly = y - ty * t;
      const edge = Math.min(lx, t - lx, ly, t - ly);
      const u = x / size, v = y / size;
      const m = fbm(u, v, 6, 6, 4, seed + tx * 7 + ty * 13);
      const i = y * size + x;
      const inTile = Math.min(1, Math.max(0, (edge - gw) / 1.6));
      const tone = tones[ty * n + tx] * (1 + (m - 0.5) * mottle * 2);
      for (let c = 0; c < 3; c++) col[i * 4 + c] = base[c] * tone * inTile + grout[c] * (1 - inTile) * (0.92 + m * 0.16);
      col[i * 4 + 3] = 255;
      height[i] = inTile * 0.8 + m * 0.02;
      rough[i] = gloss + (1 - inTile) * 0.65 + (m - 0.5) * 0.08;
    }
  return { map: makeTexture(col, size, true), roughnessMap: packGray(rough, size), normalMap: normalFromHeight(height, size, 1.6), normalScale: 0.8 };
}

/** Furniture wood: continuous grain, no seams (for table tops, shelves, frames). */
export function woodGrainTextures({ base = [178, 140, 100], size = 512, seed = 5 } = {}) {
  const col = new Uint8Array(size * size * 4);
  const rough = new Float32Array(size * size);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const warp = fbm(u, v, 2, 8, 3, seed) * 10;
      const rings = 0.5 + 0.5 * Math.sin(v * 70 + warp);
      const fine = fbm(u, v, 32, 256, 2, seed + 5);
      const g = 0.88 + rings * 0.1 + (fine - 0.5) * 0.12;
      const i = y * size + x;
      col[i * 4] = Math.min(255, base[0] * g);
      col[i * 4 + 1] = Math.min(255, base[1] * g);
      col[i * 4 + 2] = Math.min(255, base[2] * g);
      col[i * 4 + 3] = 255;
      height[i] = rings * 0.05 + fine * 0.05;
      rough[i] = 0.45 + rings * 0.12 + (fine - 0.5) * 0.15;
    }
  return { map: makeTexture(col, size, true), roughnessMap: packGray(rough, size), normalMap: normalFromHeight(height, size, 2), normalScale: 0.4 };
}

/** Woven fabric relief (used with the item's own colour). */
export function fabricTextures({ size = 256, threads = 48, seed = 3 } = {}) {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const p = size / threads;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const cx = Math.floor(x / p), cy = Math.floor(y / p);
      const over = (cx + cy) % 2 === 0;
      const wx = Math.sin(((x % p) / p) * Math.PI), wy = Math.sin(((y % p) / p) * Math.PI);
      const fuzz = fbm(u, v, 32, 32, 3, seed);
      const i = y * size + x;
      height[i] = (over ? wy : wx) * 0.5 + fuzz * 0.4;
      rough[i] = 0.85 + fuzz * 0.15;
    }
  return { roughnessMap: packGray(rough, size), normalMap: normalFromHeight(height, size, 1.4), normalScale: 0.6 };
}

/** Soft noise relief for rugs / carpets. */
export function pileTextures({ size = 256, seed = 9 } = {}) {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) height[y * size + x] = fbm(x / size, y / size, 64, 64, 3, seed);
  return { normalMap: normalFromHeight(height, size, 3), normalScale: 0.8 };
}

/** A soft abstract painting for wall art. Returns a CanvasTexture. */
export function artTexture(seed = 1, palette = ['#d9cbb4', '#b9654a', '#2f4858', '#e8e2d6', '#c59b5f']) {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 512;
  const g = c.getContext('2d');
  const r = rng(seed * 977 + 13);
  g.fillStyle = palette[3];
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 7; i++) {
    g.globalAlpha = 0.55 + r() * 0.4;
    g.fillStyle = palette[Math.floor(r() * palette.length)];
    g.beginPath();
    const x = r() * c.width, y = r() * c.height, rad = 40 + r() * 140;
    if (r() > 0.5) g.arc(x, y, rad, 0, Math.PI * 2);
    else g.ellipse(x, y, rad, rad * (0.3 + r() * 0.6), r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
