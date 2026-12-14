// Procedural furniture.
//
// Every piece is built from primitives with physically-based materials (wood
// grain, fabric sheen, chrome, ceramic). They are *representations* of
// furniture seen (or assumed) in a room, not reconstructions of the real
// objects: only type, size, position and colour come from the layout file.
//
// Convention: each builder returns a Group whose origin is the centre of the
// piece's footprint on the floor, with its front facing local +Z.
// Meshes flagged `userData.wallMounted` are hidden when their wall is lowered
// by the cutaway, so they never float in mid-air.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { woodGrainTextures, fabricTextures, pileTextures, artTexture, marbleTextures } from './textures.js';
import walnutUrl from '../assets/walnut.jpg';

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

const cache = new Map();
const once = (key, make) => (cache.has(key) ? cache.get(key) : (cache.set(key, make()), cache.get(key)));

let woodSet, fabricSet, pileSet;
const tex = {
  wood: () => (woodSet ??= woodGrainTextures()),
  fabric: () => (fabricSet ??= fabricTextures()),
  pile: () => (pileSet ??= pileTextures()),
};

/** Plain painted / plastic / lacquer surface. */
export function mat(color, { roughness = 0.6, metalness = 0, opacity = 1, emissive, emissiveIntensity = 1 } = {}) {
  return once(`m|${color}|${roughness}|${metalness}|${opacity}|${emissive}|${emissiveIntensity}`, () => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, transparent: opacity < 1, opacity });
    if (opacity < 1) m.depthWrite = false;
    if (emissive) {
      m.emissive = new THREE.Color(emissive);
      m.emissiveIntensity = emissiveIntensity;
    }
    return m;
  });
}

/** Wood with grain. `tint` multiplies the natural oak colour (white = oak). */
export function wood(tint = '#ffffff', roughness = 1) {
  return once(`w|${tint}|${roughness}`, () => {
    const t = tex.wood();
    return new THREE.MeshStandardMaterial({ color: tint, map: t.map, roughnessMap: t.roughnessMap, roughness, normalMap: t.normalMap, normalScale: new THREE.Vector2(t.normalScale, t.normalScale) });
  });
}

/**
 * Walnut veneer, sampled from your own photo of the TV wall (src/assets/walnut.jpg).
 * `variant` mirrors the image differently so neighbouring boards do not repeat;
 * `horizontal` turns the grain sideways for long low pieces.
 */
let walnutImage;
const walnutTextures = [];
export function walnut(variant = 0, horizontal = false) {
  return once(`walnut|${variant % 4}|${horizontal}`, () => {
    if (!walnutImage) {
      walnutImage = new Image();
      walnutImage.onload = () => walnutTextures.forEach((t) => (t.needsUpdate = true));
      walnutImage.src = walnutUrl;
    }
    const t = new THREE.Texture(walnutImage);
    walnutTextures.push(t);
    if (walnutImage.complete && walnutImage.naturalWidth) t.needsUpdate = true;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.userData.mimeType = 'image/jpeg';
    const fx = variant & 1, fy = (variant >> 1) & 1;
    t.repeat.set(fx ? -1 : 1, fy ? -1 : 1);
    t.offset.set(fx ? 1 : 0, fy ? 1 : 0);
    if (horizontal) {
      t.center.set(0.5, 0.5);
      t.rotation = Math.PI / 2;
    }
    const tint = [1, 0.95, 1.04, 0.97][variant % 4];
    return new THREE.MeshStandardMaterial({ map: t, color: new THREE.Color(tint, tint, tint), roughness: 0.5 });
  });
}

let marbleSet;
export function marble() {
  return once('marble', () => {
    marbleSet ??= marbleTextures();
    return new THREE.MeshPhysicalMaterial({ map: marbleSet.map, roughnessMap: marbleSet.roughnessMap, roughness: 1, normalMap: marbleSet.normalMap, clearcoat: 0.6, clearcoatRoughness: 0.12 });
  });
}

/** Upholstery: woven relief + sheen, which is what makes cloth read as cloth. `velvet` = soft, bright sheen. */
export function fabric(color, { sheen = 0.6, repeat = 6, velvet = false } = {}) {
  return once(`f|${color}|${sheen}|${repeat}|${velvet}`, () => {
    const t = tex.fabric();
    const normalMap = t.normalMap.clone();
    normalMap.repeat.set(repeat, repeat);
    const roughnessMap = t.roughnessMap.clone();
    roughnessMap.repeat.set(repeat, repeat);
    const c = new THREE.Color(color);
    return new THREE.MeshPhysicalMaterial({
      color: c,
      roughness: 1,
      roughnessMap,
      normalMap,
      normalScale: new THREE.Vector2(t.normalScale, t.normalScale),
      sheen: velvet ? 1 : sheen,
      sheenRoughness: velvet ? 0.38 : 0.75,
      sheenColor: c.clone().lerp(new THREE.Color(velvet ? '#9fb2ff' : '#ffffff'), velvet ? 0.55 : 0.35),
    });
  });
}

function pile(color) {
  return once(`p|${color}`, () => {
    const t = tex.pile();
    const n = t.normalMap.clone();
    n.repeat.set(10, 10);
    return new THREE.MeshPhysicalMaterial({ color, roughness: 1, normalMap: n, normalScale: new THREE.Vector2(t.normalScale, t.normalScale), sheen: 0.5, sheenRoughness: 0.9, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff'), 0.3) });
  });
}

const BLACK_METAL = () => mat('#1d1e20', { roughness: 0.45, metalness: 0.6 });
const CHROME = () => mat('#e8eaec', { roughness: 0.12, metalness: 1 });
const BRASS = () => mat('#b8925a', { roughness: 0.3, metalness: 1 });
const CERAMIC = () => mat('#f7f6f3', { roughness: 0.12 });
const GLASS = () => mat('#dcebef', { roughness: 0.03, opacity: 0.22 });
const SHADE = () => mat('#f4ead8', { roughness: 0.9, emissive: '#ffd9a0', emissiveIntensity: 0.9 });
const LEAF = () => once('leaf', () => new THREE.MeshStandardMaterial({ color: '#4d6b3f', roughness: 0.65, side: THREE.DoubleSide }));

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

const geo = new Map();
function rbox(w, h, d, r, seg = 3) {
  r = Math.max(0.002, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r.toFixed(3)}|${seg}`;
  if (!geo.has(key)) geo.set(key, new RoundedBoxGeometry(w, h, d, seg, r));
  return geo.get(key);
}

function add(group, geometry, material, x, y, z) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

/** Rounded box whose BOTTOM-centre sits at (x, y, z). */
function box(g, w, h, d, material, x = 0, y = 0, z = 0, r = 0.012, seg = 3) {
  return add(g, rbox(w, h, d, r, seg), material, x, y + h / 2, z);
}

function cyl(g, rTop, rBottom, h, material, x = 0, y = 0, z = 0, seg = 28) {
  return add(g, new THREE.CylinderGeometry(rTop, rBottom, h, seg), material, x, y + h / 2, z);
}

/** Full-height wall finishes: cut to the wall's current height instead of hidden. */
function clipWithWall(m) {
  m.userData.wallMounted = true;
  m.userData.clipWithWall = true;
  return m;
}

function wallMounted(m) {
  m.userData.wallMounted = true;
  return m;
}

function lampLight(g, x, y, z, intensity = 1.6, distance = 3.5) {
  const l = new THREE.PointLight('#ffcf8f', intensity, distance, 2);
  l.position.set(x, y, z);
  g.add(l);
}

function legs(g, w, d, h, material, { inset = 0.06, r = 0.018, taper = 0.7 } = {}) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, r, r * taper, h, material, sx * (w / 2 - inset), 0, sz * (d / 2 - inset), 12);
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

const builders = {
  sofa(g, o) {
    const w = o.width ?? 2.2, d = o.depth ?? 0.92;
    const f = fabric(o.color ?? '#a39e93');
    legs(g, w - 0.1, d - 0.1, 0.12, wood('#6b4e3a'), { r: 0.022 });
    box(g, w, 0.2, d, f, 0, 0.12, 0, 0.04);
    box(g, w - 0.02, 0.44, 0.2, f, 0, 0.3, -d / 2 + 0.1, 0.07);
    box(g, 0.17, 0.33, d, f, -w / 2 + 0.085, 0.3, 0, 0.07);
    box(g, 0.17, 0.33, d, f, w / 2 - 0.085, 0.3, 0, 0.07);
    const n = w > 1.7 ? 3 : w > 1.15 ? 2 : 1, cw = (w - 0.34) / n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.17 + cw * (i + 0.5);
      box(g, cw - 0.012, 0.15, d - 0.22, f, x, 0.31, 0.1, 0.06, 4);
      const back = box(g, cw - 0.03, 0.4, 0.17, f, x, 0.43, -d / 2 + 0.27, 0.08, 4);
      back.rotation.x = -0.12;
    }
    const pillows = o.pillows ?? ['#d9cdb8', '#7a8b7f'];
    pillows.slice(0, 2).forEach((c, i) => {
      const s = i ? 1 : -1;
      const p = box(g, 0.42, 0.4, 0.13, fabric(c), s * (w / 2 - 0.42), 0.44, -d / 2 + 0.38, 0.07, 4);
      p.rotation.set(-0.25, s * -0.3, s * 0.12);
    });
  },
  armchair(g, o) {
    builders.sofa(g, { ...o, width: o.width ?? 0.86, depth: o.depth ?? 0.84, color: o.color ?? '#b7835a', pillows: [] });
  },
  'coffee-table'(g, o) {
    const w = o.width ?? 1.1, d = o.depth ?? 0.6;
    box(g, w, 0.035, d, wood(o.color ?? '#ffffff'), 0, 0.38, 0, 0.015);
    box(g, w - 0.1, 0.02, d - 0.1, wood('#ffffff'), 0, 0.12, 0, 0.006);
    legs(g, w, d, 0.38, BLACK_METAL(), { r: 0.014, taper: 1, inset: 0.05 });
    box(g, 0.26, 0.03, 0.19, mat('#2f4858', { roughness: 0.8 }), -0.2, 0.415, 0.04, 0.004);
    box(g, 0.24, 0.025, 0.17, mat('#d9cbb4', { roughness: 0.8 }), -0.2, 0.445, 0.04, 0.004).rotation.y = 0.2;
    cyl(g, 0.05, 0.07, 0.16, mat('#d8d2c6', { roughness: 0.35 }), 0.25, 0.415, -0.05);
  },
  'tv-unit'(g, o) {
    const w = o.width ?? 1.8, d = o.depth ?? 0.42;
    legs(g, w - 0.08, d - 0.08, 0.12, BLACK_METAL(), { r: 0.012, taper: 1 });
    box(g, w, 0.42, d, wood(o.color ?? '#ffffff'), 0, 0.12, 0, 0.01);
    for (let x = -w / 2 + 0.05; x < w / 2 - 0.03; x += 0.045) box(g, 0.02, 0.36, 0.012, wood('#d9c7ae'), x + 0.01, 0.15, d / 2 + 0.004, 0.003);
    const tvW = Math.min(w * 0.82, 1.45), tvH = tvW * 0.57;
    box(g, 0.32, 0.012, 0.2, BLACK_METAL(), 0, 0.54, -0.05, 0.004);
    box(g, 0.04, 0.07, 0.03, BLACK_METAL(), 0, 0.55, -0.07, 0.004);
    box(g, tvW, tvH, 0.03, mat('#0c0d0f', { roughness: 0.35, metalness: 0.4 }), 0, 0.6, -0.07, 0.006);
    box(g, tvW - 0.02, tvH - 0.02, 0.002, mat('#0d1117', { roughness: 0.05, metalness: 0.2 }), 0, 0.61, -0.054, 0.001);
    cyl(g, 0.07, 0.05, 0.12, mat('#cfc6b6', { roughness: 0.5 }), -w / 2 + 0.16, 0.54, 0);
  },
  bookshelf(g, o) {
    const w = o.width ?? 0.9, d = o.depth ?? 0.32, h = o.height ?? 1.9, c = wood(o.color ?? '#ffffff');
    box(g, 0.025, h, d, c, -w / 2 + 0.0125, 0, 0, 0.004);
    box(g, 0.025, h, d, c, w / 2 - 0.0125, 0, 0, 0.004);
    box(g, w, 0.025, d, c, 0, h - 0.025, 0, 0.004);
    box(g, w - 0.04, h, 0.012, mat('#e9e3d8', { roughness: 0.8 }), 0, 0, -d / 2 + 0.006, 0.003);
    const palette = ['#8b6a55', '#3f5566', '#c9a86a', '#8a9a7a', '#a8564a', '#e7e1d3', '#2e2f33', '#b9b2a4'];
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const shelves = 5;
    for (let i = 0; i < shelves; i++) {
      const y = (i * h) / shelves;
      box(g, w - 0.05, 0.022, d - 0.02, c, 0, y, 0, 0.004);
      let x = -w / 2 + 0.05;
      const gapAt = rnd() * (w - 0.3) - w / 2 + 0.15;
      while (x < w / 2 - 0.08) {
        if (Math.abs(x - gapAt) < 0.1) {
          if (rnd() > 0.5) cyl(g, 0.045, 0.04, 0.14, mat(rnd() > 0.5 ? '#d8d2c6' : '#46525a', { roughness: 0.3 }), x + 0.05, y + 0.022, 0.0);
          x += 0.2;
          continue;
        }
        const bw = 0.022 + rnd() * 0.03, bh = 0.18 + rnd() * 0.1;
        const b = box(g, bw, bh, d * 0.72, mat(palette[Math.floor(rnd() * palette.length)], { roughness: 0.75 }), x + bw / 2, y + 0.022, 0.01, 0.003);
        if (rnd() > 0.9) b.rotation.z = 0.12;
        x += bw + 0.003;
      }
    }
  },
  'dining-table'(g, o) {
    const w = o.width ?? 1.4, d = o.depth ?? 0.85, top = wood(o.color ?? '#ffffff');
    if (o.round) {
      const topM = o.top === 'marble' ? marble() : top;
      const sx = d / w; // oval tops: scale the round top in z
      cyl(g, w / 2, w / 2, 0.03, topM, 0, 0.72, 0, 64).scale.z = sx;
      if (o.base === 'tulip') {
        const white = mat('#f2f1ee', { roughness: 0.3 });
        cyl(g, 0.06, 0.07, 0.62, white, 0, 0.08, 0, 24);
        cyl(g, 0.07, 0.32, 0.08, white, 0, 0.0, 0, 40);
        cyl(g, 0.2, 0.06, 0.06, white, 0, 0.66, 0, 32);
      } else {
        cyl(g, 0.035, 0.035, 0.7, BLACK_METAL(), 0, 0.015, 0);
        cyl(g, 0.24, 0.26, 0.018, BLACK_METAL(), 0, 0, 0, 40);
      }
    } else {
      box(g, w, 0.04, d, top, 0, 0.71, 0, 0.012);
      legs(g, w, d, 0.71, wood('#ffffff'), { r: 0.025, inset: 0.09, taper: 0.75 });
    }
    if (o.placemat) cyl(g, 0.17, 0.17, 0.005, mat(o.placemat, { roughness: 0.9 }), 0.12, 0.75, 0.18, 32);
    else cyl(g, 0.06, 0.04, 0.1, CERAMIC(), 0.05, 0.75, 0, 20);
    const n = o.chairs ?? 4;
    const places = [];
    if (n >= 2) places.push([0, d / 2 + 0.22, Math.PI], [0, -d / 2 - 0.22, 0]);
    if (n >= 4 && w >= 1.2) {
      places.length = 0;
      for (const sx of [-1, 1]) places.push([sx * w / 4, d / 2 + 0.22, Math.PI], [sx * w / 4, -d / 2 - 0.22, 0]);
    }
    if (n >= 6) places.push([w / 2 + 0.22, 0, -Math.PI / 2], [-w / 2 - 0.22, 0, Math.PI / 2]);
    if (o.round && n >= 3) {
      places.length = 0;
      for (let i = 0; i < n; i++) {
        const a = (o.chairStart ?? 0) + (i * 2 * Math.PI) / n;
        const rx = w / 2 + 0.16, rz = d / 2 + 0.16;
        places.push([Math.sin(a) * rx, Math.cos(a) * rz, a + Math.PI]);
      }
    }
    for (const [x, z, r] of places.slice(0, n)) {
      const c = new THREE.Group();
      (builders[o.chairType] ?? builders.chair)(c, { color: o.chairColor });
      c.position.set(x, 0, z);
      c.rotation.y = r + (Math.sin(x * 13 + z * 7) * 0.08);
      g.add(c);
    }
  },
  chair(g, o) {
    const w = wood(o.color ?? '#ffffff');
    box(g, 0.44, 0.035, 0.42, w, 0, 0.44, 0, 0.012);
    for (const sx of [-1, 1]) {
      cyl(g, 0.016, 0.013, 0.44, w, sx * 0.19, 0, 0.17, 10);
      const back = cyl(g, 0.016, 0.014, 0.82, w, sx * 0.19, 0, -0.18, 10);
      back.rotation.x = -0.06;
    }
    const rail = box(g, 0.42, 0.12, 0.022, w, 0, 0.7, -0.2, 0.01);
    rail.rotation.x = -0.08;
    box(g, 0.42, 0.03, 0.022, w, 0, 0.56, -0.19, 0.008);
  },
  rug(g, o) {
    const w = o.width ?? 2, d = o.depth ?? 1.4;
    const c = new THREE.Color(o.color ?? '#d6cdbd');
    const m = new THREE.Mesh(rbox(w, 0.014, d, 0.006, 2), pile(c.getStyle()));
    m.position.y = 0.007;
    m.receiveShadow = true;
    g.add(m);
    const inner = new THREE.Mesh(rbox(w - 0.14, 0.015, d - 0.14, 0.005, 2), pile(c.clone().multiplyScalar(0.9).getStyle()));
    inner.position.y = 0.0075;
    inner.receiveShadow = true;
    g.add(inner);
  },
  bed(g, o) {
    const w = o.width ?? 1.6, d = o.depth ?? 2.0;
    const frame = fabric(o.frame ?? '#b8afa0');
    box(g, w + 0.08, 0.3, d + 0.04, frame, 0, 0.06, 0.02, 0.04);
    legs(g, w, d, 0.06, wood('#6b4e3a'), { r: 0.03, inset: 0.08 });
    box(g, w + 0.14, 1.05, 0.1, frame, 0, 0.06, -d / 2 - 0.03, 0.05, 4);
    box(g, w - 0.04, 0.22, d - 0.08, fabric('#f4f2ee', { sheen: 0.3 }), 0, 0.33, 0.02, 0.07, 4);
    const duvet = fabric(o.color ?? '#efebe4', { sheen: 0.4 });
    box(g, w + 0.04, 0.1, d * 0.68, duvet, 0, 0.5, d * 0.15, 0.05, 4);
    box(g, w + 0.04, 0.09, 0.32, duvet, 0, 0.53, d * 0.15 - d * 0.34 + 0.1, 0.045, 4); // folded-back edge
    box(g, w + 0.1, 0.03, 0.5, fabric(o.accent ?? '#8d9a86'), 0, 0.585, d / 2 - 0.32, 0.015, 3); // throw at the foot
    const pw = w > 1.2 ? (w - 0.2) / 2 : w - 0.2;
    for (const sx of w > 1.2 ? [-1, 1] : [0]) {
      const p = box(g, pw, 0.16, 0.4, fabric('#ffffff', { sheen: 0.3 }), sx * (pw / 2 + 0.03), 0.52, -d / 2 + 0.28, 0.075, 4);
      p.rotation.x = -0.35;
    }
    const cush = box(g, 0.45, 0.32, 0.12, fabric(o.accent ?? '#8d9a86'), 0.05, 0.56, -d / 2 + 0.5, 0.06, 4);
    cush.rotation.x = -0.3;
  },
  nightstand(g, o) {
    const c = wood(o.color ?? '#ffffff');
    legs(g, 0.42, 0.36, 0.14, BLACK_METAL(), { r: 0.01, taper: 1, inset: 0.04 });
    box(g, 0.45, 0.38, 0.4, c, 0, 0.14, 0, 0.01);
    box(g, 0.41, 0.004, 0.01, mat('#4a3a2e'), 0, 0.34, 0.2, 0.002);
    box(g, 0.08, 0.012, 0.01, BRASS(), 0, 0.42, 0.205, 0.003);
    cyl(g, 0.055, 0.07, 0.16, mat('#d8d0c2', { roughness: 0.35 }), 0.09, 0.52, -0.05, 24);
    cyl(g, 0.085, 0.12, 0.16, SHADE(), 0.09, 0.69, -0.05, 28);
    lampLight(g, 0.09, 0.74, -0.05, 1.2, 2.8);
    box(g, 0.14, 0.03, 0.2, mat('#2f4858', { roughness: 0.8 }), -0.08, 0.52, 0.05, 0.004).rotation.y = -0.2;
  },
  wardrobe(g, o) {
    const w = o.width ?? 1.8, d = o.depth ?? 0.6, h = o.height ?? 2.2;
    const c = mat(o.color ?? '#e9e5de', { roughness: 0.55 });
    box(g, w, 0.08, d - 0.04, mat('#cfc9bf'), 0, 0, -0.02, 0.004);
    box(g, w, h - 0.08, d, c, 0, 0.08, 0, 0.008);
    const doors = Math.max(2, Math.round(w / 0.55));
    for (let i = 1; i < doors; i++) box(g, 0.004, h - 0.14, 0.006, mat('#bdb6aa'), -w / 2 + (w * i) / doors, 0.11, d / 2, 0.001);
    for (let i = 0; i < doors; i++) {
      const x = -w / 2 + (w * (i + 0.5)) / doors + (i % 2 ? -1 : 1) * ((w / doors) * 0.38);
      box(g, 0.012, 0.32, 0.02, BRASS(), x, 0.95, d / 2 + 0.012, 0.005);
    }
  },
  'shoe-cabinet'(g, o) {
    const w = o.width ?? 0.8;
    legs(g, w - 0.06, 0.29, 0.1, BLACK_METAL(), { r: 0.01, taper: 1, inset: 0.03 });
    box(g, w, 0.8, 0.35, wood(o.color ?? '#ffffff'), 0, 0.1, 0, 0.008);
    box(g, w - 0.03, 0.004, 0.006, mat('#5a4636'), 0, 0.5, 0.176, 0.001);
    cyl(g, 0.11, 0.06, 0.05, mat('#c9c1b3', { roughness: 0.3 }), w / 2 - 0.2, 0.9, 0, 24);
    builders.plant(g, { scale: 0.45, offset: [-w / 2 + 0.15, 0.9, 0] });
  },
  'kitchen-counter'(g, o) {
    const w = o.width ?? 2.4, d = o.depth ?? 0.62;
    const front = mat(o.color ?? '#7d8a7a', { roughness: 0.55 });
    const top = o.top === 'wood' ? wood('#ffffff') : mat(o.topColor ?? '#ebe8e2', { roughness: 0.18 });
    box(g, w, 0.1, d - 0.08, mat('#2b2c2e', { roughness: 0.8 }), 0, 0, -0.04, 0.003);
    box(g, w, 0.76, d - 0.03, front, 0, 0.1, -0.015, 0.006);
    const units = Math.max(1, Math.round(w / 0.6));
    for (let i = 1; i < units; i++) box(g, 0.004, 0.74, 0.008, mat('#4b5449'), -w / 2 + (w * i) / units, 0.11, d / 2 - 0.016, 0.001);
    box(g, w, 0.025, 0.01, mat('#4b5449'), 0, 0.72, d / 2 - 0.018, 0.002); // handle-less groove
    box(g, w + 0.01, 0.035, d + 0.01, top, 0, 0.86, 0, 0.004);
    const wall = -d / 2;
    // Backsplash
    wallMounted(box(g, w, 0.55, 0.012, mat('#f2f0ec', { roughness: 0.08 }), 0, 0.895, wall + 0.006, 0.002));
    if (o.sink) {
      const sx = o.sinkAt ?? 0;
      box(g, 0.56, 0.01, 0.42, mat('#9fa3a7', { roughness: 0.25, metalness: 0.9 }), sx, 0.892, 0.02, 0.01);
      box(g, 0.5, 0.012, 0.36, mat('#5d6166', { roughness: 0.3, metalness: 0.9 }), sx, 0.893, 0.02, 0.04);
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.32, 0), new THREE.Vector3(0, 0.38, 0.06), new THREE.Vector3(0, 0.33, 0.17)]);
      add(g, new THREE.TubeGeometry(curve, 24, 0.012, 10), CHROME(), sx, 0.895, wall + 0.12);
    }
    if (o.hob) {
      const hx = o.hobAt ?? 0;
      box(g, 0.6, 0.006, 0.5, mat('#0d0e10', { roughness: 0.08 }), hx, 0.895, 0.01, 0.01);
      for (const [x, z, r] of [[-0.15, -0.1, 0.085], [0.15, -0.1, 0.07], [-0.15, 0.12, 0.07], [0.15, 0.12, 0.09]]) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.006, r, 40).rotateX(-Math.PI / 2), mat('#3a3c40', { roughness: 0.5 }));
        ring.position.set(hx + x, 0.902, 0.01 + z);
        g.add(ring);
      }
    }
    // A few objects so it reads as a used kitchen.
    if (o.props !== false) {
      const px = o.hob ? w / 2 - 0.3 : -w / 2 + 0.35;
      box(g, 0.38, 0.02, 0.26, wood('#ffffff'), px, 0.895, -0.08, 0.008);
      cyl(g, 0.07, 0.08, 0.2, mat('#2d2f33', { roughness: 0.35, metalness: 0.4 }), px + (o.hob ? -0.35 : 0.3), 0.895, -0.12, 24);
    }
    if (o.wallCabinets) {
      wallMounted(box(g, w, 0.72, 0.34, front, 0, 1.45, wall + 0.17, 0.006));
      for (let i = 1; i < units; i++) wallMounted(box(g, 0.004, 0.7, 0.008, mat('#4b5449'), -w / 2 + (w * i) / units, 1.46, wall + 0.342, 0.001));
      if (o.hob) wallMounted(box(g, 0.6, 0.06, 0.36, mat('#b9bcbf', { roughness: 0.3, metalness: 0.8 }), o.hobAt ?? 0, 1.39, wall + 0.18, 0.006));
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, 0.01, 0.03), mat('#fff3dd', { emissive: '#ffe2b0', emissiveIntensity: 2 }));
      strip.position.set(0, 1.445, wall + 0.3);
      g.add(wallMounted(strip));
    }
  },
  fridge(g, o) {
    const w = o.width ?? 0.7, h = o.height ?? 1.95;
    const c = mat(o.color ?? '#d9dadb', { roughness: 0.28, metalness: 0.6 });
    box(g, w, h, 0.66, c, 0, 0, 0, 0.015);
    box(g, w - 0.01, 0.006, 0.01, mat('#7d8084'), 0, 1.18, 0.33, 0.001);
    box(g, 0.02, 0.42, 0.035, mat('#2b2c2e', { roughness: 0.4 }), w / 2 - 0.07, 1.28, 0.34, 0.008);
    box(g, 0.02, 0.6, 0.035, mat('#2b2c2e', { roughness: 0.4 }), w / 2 - 0.07, 0.5, 0.34, 0.008);
  },
  bathtub(g, o) {
    const w = o.width ?? 1.7, d = o.depth ?? 0.75, h = 0.56, rim = 0.07;
    const c = CERAMIC();
    box(g, w, 0.08, d, c, 0, 0, 0, 0.02); // base
    box(g, w, h, rim, c, 0, 0, -d / 2 + rim / 2, 0.025); // hollow shell: four rims
    box(g, w, h, rim, c, 0, 0, d / 2 - rim / 2, 0.025);
    box(g, rim, h, d, c, -w / 2 + rim / 2, 0, 0, 0.025);
    box(g, rim, h, d, c, w / 2 - rim / 2, 0, 0, 0.025);
    box(g, w - rim * 2, 0.02, d - rim * 2, mat('#eef1f2', { roughness: 0.08 }), 0, 0.08, 0, 0.05); // inner floor
    cyl(g, 0.018, 0.018, 0.16, CHROME(), -w / 2 + rim / 2, h, -d / 2 + rim + 0.02, 12);
    box(g, 0.03, 0.02, 0.12, CHROME(), -w / 2 + rim / 2 + 0.01, h + 0.14, -d / 2 + rim + 0.06, 0.006);
    const towel = box(g, 0.5, 0.05, 0.22, fabric('#e7e1d6'), w / 2 - 0.4, h, -d / 2 + 0.11, 0.02);
    towel.rotation.y = 0.08;
  },
  toilet(g, o) {
    const c = CERAMIC();
    box(g, 0.4, 0.42, 0.14, c, 0, 0.4, -0.24, 0.03);
    box(g, 0.12, 0.012, 0.04, CHROME(), 0, 0.82, -0.22, 0.004);
    const bowl = add(g, new THREE.CylinderGeometry(0.19, 0.15, 0.4, 32), c, 0, 0.2, 0.03);
    bowl.scale.set(1, 1, 1.35);
    const seat = add(g, new THREE.CylinderGeometry(0.195, 0.195, 0.025, 32), mat('#ffffff', { roughness: 0.25 }), 0, 0.412, 0.04);
    seat.scale.set(1, 1, 1.38);
  },
  vanity(g, o) {
    const w = o.width ?? 0.8;
    box(g, w, 0.48, 0.46, wood(o.color ?? '#ffffff'), 0, 0.32, 0, 0.008);
    box(g, w - 0.02, 0.004, 0.006, mat('#4a3a2e'), 0, 0.56, 0.23, 0.001);
    box(g, w, 0.05, 0.48, CERAMIC(), 0, 0.8, 0.01, 0.015);
    box(g, w * 0.62, 0.01, 0.3, mat('#e6eaec', { roughness: 0.1 }), 0, 0.846, 0.03, 0.08);
    cyl(g, 0.014, 0.014, 0.2, CHROME(), 0, 0.85, -0.17, 12);
    box(g, 0.02, 0.02, 0.11, CHROME(), 0, 1.03, -0.12, 0.006);
    wallMounted(box(g, w * 0.86 + 0.03, 0.83, 0.02, mat('#d9d6d0', { roughness: 0.4 }), 0, 1.085, -0.222, 0.008));
    wallMounted(box(g, w * 0.86, 0.8, 0.012, mat('#f3f6f7', { roughness: 0.05, metalness: 0.45 }), 0, 1.1, -0.205, 0.004));
    cyl(g, 0.035, 0.035, 0.15, mat('#c7b8a2', { roughness: 0.4 }), w / 2 - 0.12, 0.85, -0.1, 16);
  },
  plant(g, o) {
    const s = o.scale ?? 1;
    const [ox, oy, oz] = o.offset ?? [0, 0, 0];
    cyl(g, 0.15 * s, 0.11 * s, 0.34 * s, mat(o.pot ?? '#d6cfc2', { roughness: 0.8 }), ox, oy, oz, 28);
    cyl(g, 0.14 * s, 0.14 * s, 0.01, mat('#3b2e25', { roughness: 1 }), ox, oy + 0.32 * s, oz, 24);
    // Leaves: flattened ellipsoids on random stems.
    const leafGeo = once('leafGeo', () => new THREE.SphereGeometry(1, 12, 6));
    let seed = Math.floor((o.x ?? 1) * 1000 + (o.z ?? 1) * 37) + 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const count = 26;
    for (let i = 0; i < count; i++) {
      const ang = rnd() * Math.PI * 2;
      const lift = 0.35 + rnd() * 0.8;
      const reach = 0.05 + rnd() * 0.2;
      const leaf = new THREE.Mesh(leafGeo, LEAF());
      const len = (0.09 + rnd() * 0.08) * s;
      leaf.scale.set(len * 0.45, 0.004, len);
      leaf.position.set(ox + Math.cos(ang) * reach * s, oy + (0.34 + lift * 0.75) * s, oz + Math.sin(ang) * reach * s);
      leaf.rotation.set(0.25 + rnd() * 0.5, -ang + Math.PI / 2, (rnd() - 0.5) * 0.6, 'YXZ');
      leaf.castShadow = true;
      g.add(leaf);
      const stem = cyl(g, 0.003, 0.004, lift * 0.75 * s, mat('#55663f'), ox + Math.cos(ang) * reach * 0.3 * s, oy + 0.33 * s, oz + Math.sin(ang) * reach * 0.3 * s, 5);
      stem.castShadow = false;
    }
  },
  'floor-lamp'(g, o) {
    cyl(g, 0.15, 0.16, 0.02, BLACK_METAL(), 0, 0, 0, 32);
    cyl(g, 0.01, 0.01, 1.45, BLACK_METAL(), 0, 0.02, 0, 8);
    cyl(g, 0.15, 0.21, 0.28, SHADE(), 0, 1.36, 0, 32);
    lampLight(g, 0, 1.4, 0, 2.2, 4);
  },
  desk(g, o) {
    const w = o.width ?? 1.2, d = o.depth ?? 0.6;
    box(g, w, 0.03, d, wood(o.color ?? '#ffffff'), 0, 0.72, 0, 0.01);
    legs(g, w, d, 0.72, BLACK_METAL(), { r: 0.014, taper: 1, inset: 0.05 });
  },
  'washing-machine'(g, o) {
    box(g, 0.6, 0.85, 0.6, mat('#f1f1f0', { roughness: 0.3 }), 0, 0, 0, 0.02);
    const door = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 32), mat('#9fb3bd', { roughness: 0.05, metalness: 0.3 }));
    door.rotation.x = Math.PI / 2;
    door.position.set(0, 0.42, 0.305);
    g.add(door);
  },
  shower(g, o) {
    const w = o.width ?? 0.9, d = o.depth ?? 0.9;
    box(g, w, 0.04, d, CERAMIC(), 0, 0, 0, 0.01);
    box(g, 0.01, 1.95, d, mat('#d9ecf2', { roughness: 0.02, opacity: 0.25 }), w / 2, 0.04, 0, 0.002);
    wallMounted(cyl(g, 0.012, 0.012, 1.9, CHROME(), 0, 0, -d / 2 + 0.05, 8));
    wallMounted(cyl(g, 0.1, 0.1, 0.015, CHROME(), 0, 1.95, -d / 2 + 0.15, 24));
  },
  'wall-art'(g, o) {
    const w = o.width ?? 0.6, h = o.height ?? 0.8, y = o.y ?? 1.5;
    wallMounted(box(g, w, h, 0.03, o.frame === 'black' ? BLACK_METAL() : wood('#ffffff'), 0, y - h / 2, 0.015, 0.004));
    const canvas = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.06, h - 0.06), once(`art|${o.seed ?? 1}`, () => new THREE.MeshStandardMaterial({ map: artTexture(o.seed ?? 1), roughness: 0.85 })));
    canvas.position.set(0, y, 0.0315);
    g.add(wallMounted(canvas));
  },
  // --- Pieces modelled after the scanned living room ------------------------
  // L-shaped corner sofa. The main run lies along local x with its back at -z;
  // the return run comes forward (+z) at the +x end. `chaise` = backless end length.
  sectional(g, o) {
    const W = o.width ?? 3.0, D = o.depth ?? 0.98, R = o.returnLength ?? 2.3, RD = o.returnDepth ?? D, chaise = o.chaise ?? 0;
    const f = fabric(o.color ?? '#23305e', { velvet: true, repeat: 10 });
    const dark = fabric(o.pillowColor ?? '#18203f', { velvet: true, repeat: 10 });
    const legM = BLACK_METAL();
    const arm = 0.16, back = 0.2, base = 0.1, seatTop = 0.3;
    // Bases.
    box(g, W, seatTop - base, D, f, 0, base, 0, 0.03);
    box(g, RD, seatTop - base, R - D, f, W / 2 - RD / 2, base, D / 2 + (R - D) / 2, 0.03);
    for (const [x, z] of [[-W / 2 + 0.06, -D / 2 + 0.06], [-W / 2 + 0.06, D / 2 - 0.06], [W / 2 - 0.06, -D / 2 + 0.06], [W / 2 - RD + 0.06, D / 2 - 0.06], [W / 2 - 0.06, -D / 2 + R - 0.06], [W / 2 - RD + 0.06, -D / 2 + R - 0.06]])
      cyl(g, 0.016, 0.012, base, legM, x, 0, z, 10);
    // Backs and the one arm.
    box(g, W, 0.4, back, f, 0, seatTop, -D / 2 + back / 2, 0.05);
    const backLen = R - chaise - back;
    box(g, back, 0.4, backLen, f, W / 2 - back / 2, seatTop, -D / 2 + back + backLen / 2, 0.05);
    box(g, arm, 0.28, D, f, -W / 2 + arm / 2, seatTop, 0, 0.06);
    if (!chaise) box(g, RD, 0.28, arm, f, W / 2 - RD / 2, seatTop, -D / 2 + R - arm / 2, 0.06);
    // Seat cushions.
    const x0 = -W / 2 + arm, x1 = W / 2 - back;
    const n = Math.max(1, Math.round((x1 - x0) / 0.95)), cw = (x1 - x0) / n;
    for (let i = 0; i < n; i++) box(g, cw - 0.015, 0.15, D - back - 0.03, f, x0 + cw * (i + 0.5), seatTop, back / 2 + 0.01, 0.065, 4);
    const z0 = D / 2, z1 = -D / 2 + R - (chaise ? 0.01 : arm);
    const m = Math.max(1, Math.round((z1 - z0) / 0.95)), cd = (z1 - z0) / m;
    for (let i = 0; i < m; i++) box(g, RD - back - 0.03, 0.15, cd - 0.015, f, W / 2 - RD / 2 - back / 2, seatTop, z0 + cd * (i + 0.5), 0.065, 4);
    // Back cushions.
    for (let i = 0; i < n; i++) {
      const c = box(g, cw - 0.03, 0.42, 0.18, f, x0 + cw * (i + 0.5), seatTop + 0.13, -D / 2 + back + 0.08, 0.08, 4);
      c.rotation.x = -0.14;
    }
    const bm = Math.max(1, Math.round((backLen - (RD - back)) / 0.95));
    const bz0 = -D / 2 + RD, bz1 = -D / 2 + back + backLen, bl = (bz1 - bz0) / bm;
    for (let i = 0; i < bm; i++) {
      const c = box(g, 0.18, 0.42, bl - 0.03, f, W / 2 - back - 0.08, seatTop + 0.13, bz0 + bl * (i + 0.5), 0.08, 4);
      c.rotation.z = 0.14;
    }
    // A few darker throw pillows, as in the photos.
    for (const [x, z, ry] of [[-W / 2 + 0.42, -D / 2 + 0.42, 0.25], [W / 2 - 0.45, -D / 2 + 0.42, -0.7], [W / 2 - back - 0.3, -D / 2 + R - chaise - 0.2, -1.4]]) {
      const p = box(g, 0.48, 0.44, 0.14, dark, x, seatTop + 0.12, z, 0.07, 4);
      p.rotation.set(-0.2, ry, 0);
    }
  },
  // Square glass table on a thin black frame with a lower black glass shelf.
  'glass-table'(g, o) {
    const w = o.width ?? 0.95, d = o.depth ?? w, h = o.height ?? 0.36, frame = BLACK_METAL();
    const top = box(g, w, 0.012, d, GLASS(), 0, h - 0.012, 0, 0.004);
    top.castShadow = false;
    for (const sz of [-1, 1]) box(g, w, 0.016, 0.016, frame, 0, h - 0.03, sz * (d / 2 - 0.008), 0.006);
    for (const sx of [-1, 1]) box(g, 0.016, 0.016, d, frame, sx * (w / 2 - 0.008), h - 0.03, 0, 0.006);
    legs(g, w, d, h - 0.03, frame, { r: 0.009, taper: 1, inset: 0.012 });
    if (o.shelf !== false) {
      const sh = box(g, w * 0.66, 0.012, d * 0.66, mat('#15171a', { roughness: 0.06 }), 0, 0.07, 0, 0.004);
      sh.rotation.y = o.shelfAngle ?? 0.3;
      for (const sx of [-1, 1]) box(g, w * 0.66, 0.012, 0.012, frame, 0, 0.058, sx * d * 0.2, 0.004).rotation.y = sh.rotation.y;
    }
    for (const [type, x, z, c] of o.decor ?? []) {
      if (type === 'bowl') cyl(g, 0.1, 0.08, 0.06, mat(c ?? '#1f2d5c', { roughness: 0.3 }), x, h, z, 24);
      if (type === 'tray') cyl(g, 0.17, 0.17, 0.03, mat(c ?? '#8fb3c4', { roughness: 0.5 }), x, 0.082, z, 32);
      if (type === 'vase') cyl(g, 0.05, 0.07, 0.22, mat(c ?? '#f2efe9', { roughness: 0.25 }), x, h, z, 20);
    }
  },
  // Lounge chair: moulded plywood shells with leather cushions on a five-star base.
  'lounge-chair'(g, o) {
    const leather = mat(o.color ?? '#efe7da', { roughness: 0.42 });
    const shell = wood(o.shell ?? '#e7b98a');
    const metal = mat('#1e1f21', { roughness: 0.35, metalness: 0.6 });
    for (let i = 0; i < 5; i++) {
      const arm = new THREE.Group();
      box(arm, 0.035, 0.03, 0.34, metal, 0, 0.02, 0.17, 0.01);
      arm.rotation.y = (i * 2 * Math.PI) / 5 + 0.3;
      g.add(arm);
    }
    cyl(g, 0.035, 0.035, 0.24, metal, 0, 0.04, 0, 14);
    const seat = new THREE.Group();
    box(seat, 0.8, 0.05, 0.68, shell, 0, 0, 0, 0.03);
    box(seat, 0.72, 0.12, 0.64, leather, 0, 0.05, 0.02, 0.05, 4);
    for (const sx of [-1, 1]) box(seat, 0.12, 0.07, 0.46, leather, sx * 0.36, 0.2, 0.0, 0.035, 4);
    seat.position.set(0, 0.3, 0.05);
    seat.rotation.x = -0.12;
    g.add(seat);
    const backG = new THREE.Group();
    box(backG, 0.78, 0.48, 0.05, shell, 0, 0, 0, 0.03);
    box(backG, 0.68, 0.44, 0.11, leather, 0, 0.02, 0.06, 0.05, 4);
    box(backG, 0.66, 0.3, 0.05, shell, 0, 0.52, -0.02, 0.03);
    box(backG, 0.6, 0.28, 0.1, leather, 0, 0.53, 0.04, 0.05, 4);
    backG.position.set(0, 0.4, -0.3);
    backG.rotation.x = -0.35;
    g.add(backG);
  },
  ottoman(g, o) {
    const leather = mat(o.color ?? '#efe7da', { roughness: 0.42 });
    const metal = mat('#1e1f21', { roughness: 0.35, metalness: 0.6 });
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      box(arm, 0.03, 0.025, 0.26, metal, 0, 0.02, 0.13, 0.01);
      arm.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
      g.add(arm);
    }
    cyl(g, 0.03, 0.03, 0.2, metal, 0, 0.04, 0, 12);
    box(g, 0.66, 0.05, 0.56, wood(o.shell ?? '#e7b98a'), 0, 0.24, 0, 0.03);
    box(g, 0.6, 0.12, 0.52, leather, 0, 0.29, 0, 0.05, 4);
    if (o.book) box(g, 0.26, 0.04, 0.2, mat(o.book, { roughness: 0.7 }), 0.05, 0.41, 0, 0.005).rotation.y = 0.3;
  },
  // Arc floor lamp: weighted disc, arched steel pole, drum shade at `reach`.
  'arc-lamp'(g, o) {
    const reach = o.reach ?? 1.8, h = o.height ?? 2.05;
    const steel = mat('#c9ccce', { roughness: 0.22, metalness: 0.9 });
    cyl(g, 0.17, 0.18, 0.035, steel, 0, 0, 0, 40);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.03, 0), new THREE.Vector3(0, 1.2, 0.02), new THREE.Vector3(0, h - 0.05, reach * 0.35),
      new THREE.Vector3(0, h, reach * 0.7), new THREE.Vector3(0, h - 0.3, reach),
    ]);
    add(g, new THREE.TubeGeometry(curve, 64, 0.011, 8), steel, 0, 0, 0);
    cyl(g, 0.21, 0.21, 0.22, mat(o.shade ?? '#c9692a', { roughness: 0.85, emissive: '#ff9a45', emissiveIntensity: 0.55 }), 0, h - 0.55, reach, 36);
    lampLight(g, 0, h - 0.62, reach, 1.6, 3.6);
  },
  // Pedestal ("tulip") chair: one-piece shell on a round base.
  'shell-chair'(g, o) {
    const white = mat(o.color ?? '#f3f2ef', { roughness: 0.28 });
    cyl(g, 0.23, 0.25, 0.02, white, 0, 0, 0, 32);
    cyl(g, 0.03, 0.07, 0.42, white, 0, 0.02, 0, 16);
    const pts = [[0, 0], [0.2, 0.006], [0.245, 0.05], [0.26, 0.16], [0.25, 0.3]].map(([r, y]) => new THREE.Vector2(r, y));
    const shellGeo = once('shellGeo', () => new THREE.LatheGeometry(pts, 32, Math.PI * 0.27, Math.PI * 1.46));
    const shellMat = once(`shellMat|${o.color ?? ''}`, () => { const m = white.clone(); m.side = THREE.DoubleSide; return m; });
    add(g, shellGeo, shellMat, 0, 0.43, 0);
    cyl(g, 0.205, 0.205, 0.045, fabric(o.cushion ?? '#f1efea', { sheen: 0.3 }), 0, 0.445, 0.01, 28);
  },
  // Chandelier: chrome hub with bare-bulb arms. Hidden in the floor plan (it hangs above the cut).
  chandelier(g, o) {
    g.userData.hideInPlan = true;
    const y = o.y ?? 1.8, ceil = o.ceiling ?? 2.55, chrome = CHROME();
    const bulb = mat('#fff3dc', { roughness: 0.2, emissive: '#ffd59a', emissiveIntensity: 5 });
    cyl(g, 0.005, 0.005, ceil - y - 0.08, chrome, 0, y + 0.04, 0, 8).castShadow = false;
    cyl(g, 0.06, 0.06, 0.03, chrome, 0, ceil - 0.03, 0, 24);
    add(g, new THREE.SphereGeometry(0.05, 16, 12), chrome, 0, y, 0);
    const n = o.arms ?? 24;
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996, e = ((i % 4) - 1.5) * 0.28, L = 0.26 + (i % 3) * 0.08;
      const end = new THREE.Vector3(Math.cos(a) * Math.cos(e) * L, Math.sin(e) * L * 0.8, Math.sin(a) * Math.cos(e) * L);
      const arm = add(g, new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(), end), 1, 0.005, 6), chrome, 0, y, 0);
      arm.castShadow = false;
      add(g, once('bulbGeo', () => new THREE.SphereGeometry(0.022, 12, 8)), bulb, end.x, y + end.y + 0.02, end.z).castShadow = false;
    }
    lampLight(g, 0, y, 0, 2.4, 4.5);
  },
  'christmas-tree'(g, o) {
    const h = o.height ?? 1.85, s = h / 1.85;
    const metal = BLACK_METAL();
    for (let i = 0; i < 4; i++) box(g, 0.03, 0.02, 0.5, metal, 0, 0, 0, 0.005).rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
    cyl(g, 0.02, 0.035, 1.7 * s, mat('#4a3628'), 0, 0, 0, 8);
    // Branches: many drooping needle-clusters on spiral tiers, merged into two meshes (dark + lighter tips).
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const dark = [], light = [], lights = [], baubles = [[], []];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const levels = 16;
    for (let l = 0; l < levels; l++) {
      const t = l / (levels - 1);
      const y = (0.28 + t * 1.42) * s;
      const R = (0.56 * (1 - t) + 0.05) * s;
      const n = Math.round(7 + 13 * (1 - t));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + l * 0.7 + rnd() * 0.3;
        const len = R * (0.8 + rnd() * 0.35);
        const geo = new THREE.ConeGeometry(0.05 * s + len * 0.16, len, 7, 1);
        geo.translate(0, len / 2, 0);
        e.set(Math.PI / 2 + 0.25 + rnd() * 0.25, 0, 0);
        q.setFromEuler(e);
        const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
        m4.compose(new THREE.Vector3(0, y, 0), qy.multiply(q), new THREE.Vector3(1, 1, 0.45));
        geo.applyMatrix4(m4);
        (rnd() > 0.35 ? dark : light).push(geo);
        const tip = new THREE.Vector3(Math.sin(a) * len * 0.92, y - len * 0.3, Math.cos(a) * len * 0.92);
        if (rnd() > 0.55) lights.push(new THREE.SphereGeometry(0.009, 6, 4).translate(tip.x * 0.8, tip.y + 0.03, tip.z * 0.8));
        if (rnd() > 0.75) baubles[l % 2].push(new THREE.SphereGeometry(0.03 + rnd() * 0.012, 12, 8).translate(tip.x * 0.85, tip.y - 0.02, tip.z * 0.85));
      }
    }
    const branchMat = once('needles', () => new THREE.MeshStandardMaterial({ color: '#21402a', roughness: 0.92 }));
    const tipMat = once('needleTips', () => new THREE.MeshStandardMaterial({ color: '#35603b', roughness: 0.9 }));
    add(g, mergeGeometries(dark), branchMat, 0, 0, 0);
    add(g, mergeGeometries(light), tipMat, 0, 0, 0);
    if (lights.length) add(g, mergeGeometries(lights), mat('#fff4d6', { roughness: 0.3, emissive: '#ffd27a', emissiveIntensity: 4 }), 0, 0, 0).castShadow = false;
    const red = mat('#b51f2a', { roughness: 0.25, metalness: 0.4 }), gold = mat('#d1aa52', { roughness: 0.25, metalness: 0.85 });
    baubles.forEach((list, i) => list.length && (add(g, mergeGeometries(list), i ? red : gold, 0, 0, 0).castShadow = false));
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.04 : 0.1, a = (i * Math.PI) / 5 + Math.PI / 2;
      i ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    add(g, new THREE.ExtrudeGeometry(star, { depth: 0.025, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 }), mat('#c8222c', { roughness: 0.35 }), 0, 1.84 * s, -0.012);
    lampLight(g, 0, 1.0 * s, 0, 0.6, 1.6);
  },
  // Ceiling-height air-conditioning grille (as above the hall doorway in the photos).
  'ac-grille'(g, o) {
    const w = o.width ?? 0.75, hgt = o.height ?? 0.18, y = o.y ?? 2.3;
    const white = mat('#f1efe9', { roughness: 0.5 });
    wallMounted(box(g, w, hgt, 0.015, white, 0, y - hgt / 2, 0.0075, 0.003));
    for (let i = 1; i < 7; i++) wallMounted(box(g, w - 0.06, 0.006, 0.012, mat('#7d7a74', { roughness: 0.7 }), 0, y - hgt / 2 + (i * hgt) / 7 - 0.003, 0.012, 0.001));
    wallMounted(box(g, 0.01, hgt - 0.03, 0.02, white, 0, y - hgt / 2 + 0.015, 0.012, 0.001));
  },
  // Light switch / thermostat plates.
  switch(g, o) {
    const y = o.y ?? 1.1, w = o.width ?? 0.085, hgt = o.height ?? 0.085;
    wallMounted(box(g, w, hgt, 0.012, mat(o.color ?? '#f6f4ef', { roughness: 0.35 }), 0, y - hgt / 2, 0.006, 0.004));
    if (o.screen) wallMounted(box(g, w * 0.5, hgt * 0.35, 0.004, mat('#2c3a33', { roughness: 0.2, emissive: '#3c5a48', emissiveIntensity: 0.3 }), 0, y, 0.013, 0.001));
  },
  // Long low sideboard (drawers left, doors right) with optional things on top.
  sideboard(g, o) {
    const w = o.width ?? 2.0, d = o.depth ?? 0.48, h = o.height ?? 0.78;
    const c = mat(o.color ?? '#c9c3b8', { roughness: 0.5 }), groove = mat('#a49e94');
    box(g, w - 0.06, 0.06, d - 0.06, mat('#8f897f'), 0, 0, -0.02, 0.004);
    box(g, w, h - 0.06, d, c, 0, 0.06, 0, 0.012);
    box(g, 0.006, h - 0.1, 0.008, groove, 0, 0.08, d / 2, 0.001);
    box(g, 0.006, h - 0.1, 0.008, groove, w / 4, 0.08, d / 2, 0.001);
    for (let i = 1; i < 3; i++) box(g, w / 2 - 0.03, 0.006, 0.008, groove, -w / 4, 0.06 + (i * (h - 0.06)) / 3, d / 2, 0.001);
    for (let i = 0; i < 3; i++) box(g, 0.16, 0.012, 0.02, CHROME(), -w / 4, 0.06 + ((i + 0.5) * (h - 0.06)) / 3, d / 2 + 0.01, 0.004);
    for (const sx of [1, 3]) box(g, 0.012, 0.16, 0.02, CHROME(), (sx * w) / 8 + (sx === 1 ? 0.04 : -0.04), h * 0.55, d / 2 + 0.01, 0.004);
    for (const [type, x] of o.decor ?? []) {
      if (type === 'monitor') {
        box(g, 0.2, 0.012, 0.16, CHROME(), x, h, -0.02, 0.004);
        box(g, 0.05, 0.22, 0.02, CHROME(), x, h, -0.06, 0.004).rotation.x = -0.12;
        box(g, 0.56, 0.36, 0.025, mat('#121315', { roughness: 0.3, metalness: 0.3 }), x, h + 0.13, -0.03, 0.006);
      }
      if (type === 'clock') box(g, 0.3, 0.3, 0.06, mat('#141414', { roughness: 0.5 }), x, h, 0.0, 0.006);
      if (type === 'candles') for (const dx of [-0.03, 0.03]) cyl(g, 0.012, 0.012, 0.24, mat('#c0212b', { roughness: 0.6 }), x + dx, h, 0, 10);
    }
  },
  // Wall cladding of vertical panels: full height, so it is clipped with its wall in the cutaway.
  cladding(g, o) {
    const w = o.width ?? 3, h = o.height ?? 2.5, t = o.thickness ?? 0.02;
    const n = Math.max(1, Math.round(w / (o.panel ?? 0.6))), pw = w / n;
    for (let i = 0; i < n; i++) clipWithWall(box(g, pw - 0.005, h, t, walnut((i * 5 + 1) % 4), -w / 2 + pw * (i + 0.5), 0, t / 2, 0.002));
  },
  // Built-in walnut unit: open niche with lacquered shelves + tall closed cabinet over a low drawer.
  'wall-unit'(g, o) {
    const wal = walnut(2), walH = walnut(1, true), lac = mat(o.shelfColor ?? '#e6d58f', { roughness: 0.35 });
    const nw = o.nicheWidth ?? 0.45, cw = o.cabinetWidth ?? 0.62, d = o.depth ?? 0.34, h = o.height ?? 2.4;
    const x0 = -(nw + cw) / 2;
    box(g, nw + cw, 0.4, d, walH, 0, 0, d / 2, 0.006); // low drawer
    box(g, nw + cw - 0.04, 0.006, 0.008, mat('#4a3324'), 0, 0.2, d + 0.001, 0.001);
    clipWithWall(box(g, 0.02, h - 0.4, d, wal, x0 + 0.01, 0.4, d / 2, 0.003));
    clipWithWall(box(g, nw, 0.03, d, lac, x0 + nw / 2, h - 0.03, d / 2, 0.003));
    for (const y of o.shelves ?? [0.95, 1.45, 1.95]) clipWithWall(box(g, nw - 0.02, 0.022, d - 0.02, lac, x0 + nw / 2, y, d / 2, 0.003));
    clipWithWall(box(g, cw, h - 0.48, d, wal, x0 + nw + cw / 2, 0.48, d / 2, 0.006));
    box(g, cw - 0.02, 0.006, 0.008, mat('#4a3324'), x0 + nw + cw / 2, 0.5, d + 0.001, 0.001);
    // Things on the niche shelves (seen in the photos).
    const before = g.children.length;
    cyl(g, 0.06, 0.05, 0.12, mat('#c41d3a', { roughness: 0.4 }), x0 + nw / 2, 0.972, 0.15, 16);
    builders.plant(g, { scale: 0.42, offset: [x0 + nw / 2, 1.09, 0.15], x: 3, z: 1 });
    add(g, new THREE.SphereGeometry(0.07, 16, 12), mat('#e9e14a', { roughness: 0.5 }), x0 + nw / 2, 1.53, 0.15);
    cyl(g, 0.06, 0.08, 0.26, CERAMIC(), x0 + nw / 2 - 0.08, 0.4, 0.15, 20);
    g.children.slice(before).forEach(clipWithWall);
  },
  // Low box with a black burner tray on top (a bio-ethanol fireplace, as in the photos).
  'fireplace-box'(g, o) {
    const w = o.width ?? 0.9, d = o.depth ?? 0.6, h = o.height ?? 0.36;
    box(g, w, h, d, walnut(3, true), 0, 0, 0, 0.006);
    if (o.tray === false) return box(g, w - 0.04, 0.006, 0.008, mat('#4a3324'), 0, h / 2, d / 2 + 0.001, 0.001);
    box(g, w - 0.08, 0.012, d - 0.12, mat('#121212', { roughness: 0.4, metalness: 0.4 }), 0, h, 0, 0.003);
    box(g, w * 0.6, 0.02, 0.03, BLACK_METAL(), 0, h + 0.012, 0, 0.004);
  },
  'wall-tv'(g, o) {
    const w = o.width ?? 1.25, hgt = w * 0.575, y = o.y ?? 1.45;
    wallMounted(box(g, w, hgt, 0.035, mat('#0c0d0f', { roughness: 0.3, metalness: 0.4 }), 0, y - hgt / 2, 0.03, 0.006));
  },
  'wall-shelf'(g, o) {
    const w = o.width ?? 1.0, y = o.y ?? 1.4, d = o.depth ?? 0.22;
    wallMounted(box(g, w, 0.025, d, mat(o.color ?? '#d9c27a', { roughness: 0.35 }), 0, y, d / 2, 0.004));
    let seed = Math.round(w * 100);
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    if (o.items === 'books') {
      let x = w / 2 - 0.05;
      for (let i = 0; i < 9; i++) {
        const bw = 0.025 + rnd() * 0.02, bh = 0.18 + rnd() * 0.08;
        wallMounted(box(g, bw, bh, 0.15, mat(['#e9e4d8', '#8b2b2b', '#2c3e50', '#d8c9a3', '#3d3d3d'][i % 5], { roughness: 0.75 }), x - bw / 2, y + 0.025, 0.09, 0.003));
        x -= bw + 0.003;
      }
    }
    if (o.items === 'frames') {
      for (let i = 0; i < 4; i++) {
        const f = wallMounted(box(g, 0.13, 0.17, 0.015, mat(i % 2 ? '#f4f1ea' : '#2a2a2a', { roughness: 0.5 }), -w / 2 + 0.15 + i * 0.2, y + 0.025, 0.06, 0.003));
        f.rotation.x = -0.15;
      }
    }
  },
  // Tall plant with long paddle leaves (bird-of-paradise type).
  'tall-plant'(g, o) {
    const s = o.scale ?? 1;
    cyl(g, 0.22 * s, 0.17 * s, 0.38 * s, mat(o.pot ?? '#cfc9bf', { roughness: 0.85 }), 0, 0, 0, 28);
    cyl(g, 0.205 * s, 0.205 * s, 0.01, mat('#3b2e25', { roughness: 1 }), 0, 0.36 * s, 0, 24);
    const leafGeo = once('leafGeo', () => new THREE.SphereGeometry(1, 12, 6));
    let seed = 41;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 11; i++) {
      const a = rnd() * Math.PI * 2, lean = 0.1 + rnd() * 0.22, len = (0.7 + rnd() * 0.75) * s;
      const tip = new THREE.Vector3(Math.cos(a) * Math.sin(lean) * len, 0.37 * s + Math.cos(lean) * len, Math.sin(a) * Math.sin(lean) * len);
      add(g, new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0.37 * s, 0), tip), 1, 0.006, 5), mat('#5b6b3c'), 0, 0, 0).castShadow = false;
      const leaf = new THREE.Mesh(leafGeo, LEAF());
      leaf.scale.set(0.085 * s, 0.004, 0.24 * s);
      leaf.position.copy(tip).add(new THREE.Vector3(Math.cos(a) * 0.12 * s, 0.12 * s, Math.sin(a) * 0.12 * s));
      leaf.rotation.set(-0.9 - rnd() * 0.5, -a + Math.PI / 2, 0, 'YXZ');
      leaf.castShadow = true;
      g.add(leaf);
    }
  },
  // Fallback for any type we do not know yet: a neutral block.
  generic(g, o) {
    box(g, o.width ?? 0.6, o.height ?? 0.8, o.depth ?? 0.6, mat(o.color ?? '#cfc8bb'), 0, 0, 0, 0.02);
  },
};

export const furnitureTypes = Object.keys(builders);

/**
 * Build one furniture item from its layout entry.
 * @param {object} item  e.g. { type: 'sofa', x, z, rotation, width, color, source }
 */
export function buildFurniture(item) {
  const g = new THREE.Group();
  const build = builders[item.type] ?? builders.generic;
  if (!builders[item.type]) console.warn(`[furniture] Unknown type "${item.type}", drawn as a neutral block.`);
  build(g, item);
  g.position.set(item.x ?? 0, 0, item.z ?? 0);
  g.rotation.y = THREE.MathUtils.degToRad(item.rotation ?? 0);
  g.userData.item = item;
  return g;
}

export { fabric as fabricMaterial };
