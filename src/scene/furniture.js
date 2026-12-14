// Procedural, stylised furniture.
//
// Every piece is built from simple primitives so it reads clearly at dollhouse
// scale. These are *representations* of furniture seen (or assumed) in a room,
// not reconstructions of the real objects: size, position and colour are the
// only things taken from the layout file.
//
// Convention: each builder returns a Group whose origin is the centre of the
// piece's footprint on the floor, with its front facing local +Z.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const matCache = new Map();
export function mat(color, { roughness = 0.75, metalness = 0, opacity = 1, emissive } = {}) {
  const key = `${color}|${roughness}|${metalness}|${opacity}|${emissive || ''}`;
  if (!matCache.has(key)) {
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      transparent: opacity < 1,
      opacity,
    });
    if (emissive) {
      m.emissive = new THREE.Color(emissive);
      m.emissiveIntensity = 1.2;
    }
    matCache.set(key, m);
  }
  return matCache.get(key);
}

const geoCache = new Map();
function rbox(w, h, d, r) {
  r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r.toFixed(3)}`;
  if (!geoCache.has(key)) geoCache.set(key, new RoundedBoxGeometry(w, h, d, 2, Math.max(r, 0.002)));
  return geoCache.get(key);
}

/** Add a (rounded) box whose BOTTOM-centre sits at (x, y, z). */
function box(group, w, h, d, material, x = 0, y = 0, z = 0, r = 0.015) {
  const m = new THREE.Mesh(rbox(w, h, d, r), material);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

function cyl(group, rTop, rBottom, h, material, x = 0, y = 0, z = 0, seg = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), material);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

const WOOD = '#b08a64';
const WOOD_DARK = '#6e5440';
const METAL = '#2f3236';
const WHITE = '#f3f2ee';
const CERAMIC = '#fbfbfa';

const builders = {
  sofa(g, o) {
    const w = o.width ?? 2.2, d = o.depth ?? 0.92, c = mat(o.color ?? '#7b8a80', { roughness: 0.95 });
    box(g, w * 0.94, 0.08, d * 0.85, mat(METAL), 0, 0, 0, 0.01); // plinth
    box(g, w, 0.26, d, c, 0, 0.08, 0, 0.05); // base
    box(g, w, 0.48, 0.2, c, 0, 0.3, -d / 2 + 0.1, 0.07); // back
    box(g, 0.18, 0.26, d, c, -w / 2 + 0.09, 0.32, 0, 0.06); // arms
    box(g, 0.18, 0.26, d, c, w / 2 - 0.09, 0.32, 0, 0.06);
    const n = w > 1.7 ? 3 : w > 1.15 ? 2 : 1, cw = (w - 0.4) / n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.2 + cw * (i + 0.5);
      box(g, cw - 0.02, 0.12, d - 0.26, c, x, 0.33, 0.06, 0.05); // seat cushions
      box(g, cw - 0.04, 0.34, 0.14, c, x, 0.42, -d / 2 + 0.25, 0.06); // back cushions
    }
  },
  armchair(g, o) {
    builders.sofa(g, { ...o, width: o.width ?? 0.85, depth: o.depth ?? 0.82 });
  },
  'coffee-table'(g, o) {
    const w = o.width ?? 1.1, d = o.depth ?? 0.6;
    box(g, w, 0.04, d, mat(o.color ?? WOOD, { roughness: 0.5 }), 0, 0.36, 0, 0.012);
    box(g, w - 0.1, 0.02, d - 0.1, mat(WOOD_DARK), 0, 0.12, 0, 0.006);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      box(g, 0.04, 0.36, 0.04, mat(WOOD_DARK), sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06), 0.008);
    box(g, 0.25, 0.05, 0.18, mat('#c7b8a0'), -0.15, 0.4, 0.05, 0.01); // books
  },
  'tv-unit'(g, o) {
    const w = o.width ?? 1.8, d = o.depth ?? 0.42;
    box(g, w, 0.46, d, mat(o.color ?? '#e6e1d8', { roughness: 0.6 }), 0, 0.08, 0, 0.012);
    for (const sx of [-1, 1]) box(g, 0.04, 0.08, 0.04, mat(METAL), sx * (w / 2 - 0.08), 0, 0, 0.005);
    const tvW = Math.min(w * 0.8, 1.45);
    box(g, 0.3, 0.02, 0.18, mat(METAL), 0, 0.54, -0.04, 0.005);
    box(g, 0.05, 0.08, 0.05, mat(METAL), 0, 0.56, -0.06, 0.005);
    box(g, tvW, tvW * 0.57, 0.04, mat('#111317', { roughness: 0.25, metalness: 0.3 }), 0, 0.62, -0.06, 0.008);
  },
  bookshelf(g, o) {
    const w = o.width ?? 0.9, d = o.depth ?? 0.32, h = o.height ?? 1.9, c = mat(o.color ?? WOOD);
    box(g, 0.025, h, d, c, -w / 2 + 0.0125, 0, 0, 0.004);
    box(g, 0.025, h, d, c, w / 2 - 0.0125, 0, 0, 0.004);
    box(g, w, 0.02, d, c, 0, h - 0.02, 0, 0.004);
    box(g, w - 0.04, h, 0.015, mat('#d8cdb9'), 0, 0, -d / 2 + 0.008, 0.003);
    const shelves = 5, palette = ['#7f5a45', '#4d6273', '#c4a15c', '#8a9a7a', '#b5564a', '#e2dccf'];
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < shelves; i++) {
      const y = (i * h) / shelves;
      box(g, w - 0.05, 0.02, d - 0.02, c, 0, y, 0, 0.004);
      let x = -w / 2 + 0.05;
      while (x < w / 2 - 0.12) {
        const bw = 0.025 + rnd() * 0.035, bh = 0.18 + rnd() * 0.12;
        if (rnd() > 0.15) box(g, bw, bh, d * 0.7, mat(palette[Math.floor(rnd() * palette.length)]), x + bw / 2, y + 0.02, 0.01, 0.003);
        x += bw + 0.004;
      }
    }
  },
  'dining-table'(g, o) {
    const w = o.width ?? 1.4, d = o.depth ?? 0.85, top = mat(o.color ?? WOOD, { roughness: 0.55 });
    if (o.round) {
      cyl(g, w / 2, w / 2, 0.035, top, 0, 0.72, 0, 40);
      cyl(g, 0.04, 0.04, 0.72, mat(METAL), 0, 0, 0);
      cyl(g, 0.24, 0.26, 0.025, mat(METAL), 0, 0, 0);
    } else {
      box(g, w, 0.04, d, top, 0, 0.71, 0, 0.012);
      for (const sx of [-1, 1]) for (const sz of [-1, 1])
        box(g, 0.05, 0.71, 0.05, mat(WOOD_DARK), sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08), 0.008);
    }
    const n = o.chairs ?? 4;
    const places = [];
    if (n >= 2) places.push([0, d / 2 + 0.2, Math.PI], [0, -d / 2 - 0.2, 0]);
    if (n >= 4 && w >= 1.2) { places.length = 0; for (const sx of [-1, 1]) places.push([sx * w / 4, d / 2 + 0.2, Math.PI], [sx * w / 4, -d / 2 - 0.2, 0]); }
    if (n >= 6) places.push([w / 2 + 0.2, 0, -Math.PI / 2], [-w / 2 - 0.2, 0, Math.PI / 2]);
    for (const [x, z, r] of places.slice(0, n)) {
      const c = new THREE.Group();
      builders.chair(c, { color: o.chairColor });
      c.position.set(x, 0, z);
      c.rotation.y = r;
      g.add(c);
    }
  },
  chair(g, o) {
    const c = mat(o.color ?? '#3d3f42', { roughness: 0.6 });
    box(g, 0.44, 0.04, 0.42, c, 0, 0.44, 0, 0.01);
    box(g, 0.44, 0.36, 0.03, c, 0, 0.48, -0.2, 0.01);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.025, 0.44, 0.025, mat(METAL), sx * 0.19, 0, sz * 0.18, 0.005);
  },
  rug(g, o) {
    const w = o.width ?? 2, d = o.depth ?? 1.4;
    const m = new THREE.Mesh(rbox(w, 0.012, d, 0.005), mat(o.color ?? '#c8bca8', { roughness: 1 }));
    m.position.y = 0.006;
    m.receiveShadow = true;
    g.add(m);
    const border = new THREE.Mesh(rbox(w - 0.16, 0.013, d - 0.16, 0.004), mat(new THREE.Color(o.color ?? '#c8bca8').multiplyScalar(0.85).getStyle(), { roughness: 1 }));
    border.position.y = 0.007;
    border.receiveShadow = true;
    g.add(border);
  },
  bed(g, o) {
    const w = o.width ?? 1.6, d = o.depth ?? 2.0;
    box(g, w + 0.06, 0.28, d, mat(o.frame ?? WOOD, { roughness: 0.6 }), 0, 0.04, 0, 0.02);
    box(g, w + 0.1, 0.95, 0.08, mat(o.frame ?? WOOD_DARK, { roughness: 0.6 }), 0, 0.04, -d / 2 + 0.04, 0.03); // headboard
    box(g, w - 0.04, 0.2, d - 0.12, mat(WHITE, { roughness: 0.9 }), 0, 0.32, 0.03, 0.06); // mattress
    box(g, w, 0.08, d * 0.62, mat(o.accent ?? '#7d8b99', { roughness: 1 }), 0, 0.5, d * 0.17, 0.04); // duvet
    const pw = w > 1.2 ? (w - 0.24) / 2 : w - 0.2;
    for (const sx of w > 1.2 ? [-1, 1] : [0]) box(g, pw, 0.12, 0.38, mat(o.color ?? WHITE, { roughness: 1 }), sx * (pw / 2 + 0.04), 0.52, -d / 2 + 0.32, 0.05);
  },
  nightstand(g, o) {
    box(g, 0.45, 0.5, 0.4, mat(o.color ?? WOOD), 0, 0, 0, 0.012);
    box(g, 0.39, 0.005, 0.01, mat(WOOD_DARK), 0, 0.3, 0.2, 0.002);
    cyl(g, 0.06, 0.08, 0.04, mat('#d7d0c4'), 0.08, 0.5, -0.05);
    cyl(g, 0.012, 0.012, 0.22, mat(METAL), 0.08, 0.54, -0.05, 8);
    cyl(g, 0.07, 0.11, 0.15, mat('#fbf3e0', { emissive: '#ffcf8a' }), 0.08, 0.72, -0.05);
  },
  wardrobe(g, o) {
    const w = o.width ?? 1.8, d = o.depth ?? 0.6, h = o.height ?? 2.2, c = mat(o.color ?? '#ddd6ca', { roughness: 0.55 });
    box(g, w, h, d, c, 0, 0, 0, 0.012);
    const doors = Math.max(2, Math.round(w / 0.6));
    for (let i = 1; i < doors; i++) box(g, 0.006, h - 0.1, 0.01, mat(WOOD_DARK), -w / 2 + (w * i) / doors, 0.05, d / 2, 0.002);
    for (let i = 0; i < doors; i++) box(g, 0.015, 0.25, 0.02, mat(METAL, { metalness: 0.6, roughness: 0.3 }), -w / 2 + (w * (i + 0.5)) / doors + (i % 2 ? -1 : 1) * 0.2, 1.0, d / 2 + 0.01, 0.005);
  },
  'shoe-cabinet'(g, o) {
    const w = o.width ?? 0.8;
    box(g, w, 0.9, 0.35, mat(o.color ?? '#e4ddd1'), 0, 0.08, 0, 0.01);
    for (const sx of [-1, 1]) box(g, 0.03, 0.08, 0.03, mat(METAL), sx * (w / 2 - 0.06), 0, 0, 0.004);
    box(g, 0.2, 0.18, 0.12, mat('#7a6a58'), w / 2 - 0.18, 0.98, 0, 0.02);
  },
  'kitchen-counter'(g, o) {
    const w = o.width ?? 2.4, d = o.depth ?? 0.62, c = mat(o.color ?? '#5f6b63', { roughness: 0.5 });
    const top = mat(o.topColor ?? '#e7e3dc', { roughness: 0.35 });
    box(g, w, 0.1, d - 0.06, mat('#2b2d2f'), 0, 0, -0.03, 0.005); // plinth
    box(g, w, 0.76, d - 0.03, c, 0, 0.1, -0.015, 0.008);
    const units = Math.max(1, Math.round(w / 0.6));
    for (let i = 1; i < units; i++) box(g, 0.005, 0.74, 0.01, mat('#3e4541'), -w / 2 + (w * i) / units, 0.11, d / 2 - 0.02, 0.002);
    for (let i = 0; i < units; i++) box(g, 0.25, 0.015, 0.02, mat('#c9c9c9', { metalness: 0.7, roughness: 0.3 }), -w / 2 + (w * (i + 0.5)) / units, 0.78, d / 2 - 0.01, 0.005);
    box(g, w, 0.04, d, top, 0, 0.86, 0, 0.006);
    if (o.sink) {
      box(g, 0.55, 0.012, 0.4, mat('#b9bcbf', { metalness: 0.8, roughness: 0.25 }), 0, 0.897, 0, 0.01);
      cyl(g, 0.015, 0.015, 0.3, mat('#c9c9c9', { metalness: 0.8, roughness: 0.2 }), 0, 0.9, -0.22, 12);
    }
    if (o.hob) {
      box(g, 0.6, 0.01, 0.5, mat('#121314', { roughness: 0.15 }), 0.0, 0.9, 0, 0.01);
      for (const [x, z] of [[-0.14, -0.11], [0.14, -0.11], [-0.14, 0.11], [0.14, 0.11]])
        cyl(g, 0.08, 0.08, 0.002, mat('#2d2f31'), x, 0.911, z, 24);
    }
    if (o.wallCabinets) {
      box(g, w, 0.7, 0.34, c, 0, 1.45, -d / 2 + 0.17, 0.008);
      for (let i = 1; i < units; i++) box(g, 0.005, 0.68, 0.01, mat('#3e4541'), -w / 2 + (w * i) / units, 1.46, -d / 2 + 0.345, 0.002);
      if (o.hob) box(g, 0.6, 0.12, 0.34, mat('#9a9c9e', { metalness: 0.6, roughness: 0.4 }), 0, 1.33, -d / 2 + 0.17, 0.01);
    }
  },
  fridge(g, o) {
    const w = o.width ?? 0.7, h = o.height ?? 1.95;
    const c = mat(o.color ?? '#e9eaeb', { roughness: 0.3, metalness: 0.2 });
    box(g, w, h, 0.66, c, 0, 0, 0, 0.02);
    box(g, w - 0.02, 0.004, 0.01, mat('#9da0a3'), 0, 1.2, 0.33, 0.001);
    box(g, 0.02, 0.4, 0.03, mat('#9da0a3', { metalness: 0.7 }), w / 2 - 0.08, 1.3, 0.34, 0.005);
    box(g, 0.02, 0.6, 0.03, mat('#9da0a3', { metalness: 0.7 }), w / 2 - 0.08, 0.5, 0.34, 0.005);
  },
  bathtub(g, o) {
    const w = o.width ?? 1.7, d = o.depth ?? 0.75;
    box(g, w, 0.56, d, mat(CERAMIC, { roughness: 0.25 }), 0, 0, 0, 0.04);
    box(g, w - 0.16, 0.02, d - 0.16, mat('#a9c6cf', { roughness: 0.1, opacity: 0.85 }), 0, 0.46, 0, 0.06);
    cyl(g, 0.02, 0.02, 0.12, mat('#c9c9c9', { metalness: 0.8, roughness: 0.2 }), -w / 2 + 0.12, 0.56, -d / 2 + 0.08, 12);
  },
  toilet(g, o) {
    const c = mat(CERAMIC, { roughness: 0.2 });
    box(g, 0.38, 0.38, 0.16, c, 0, 0.42, -0.24, 0.03); // cistern
    box(g, 0.36, 0.4, 0.5, c, 0, 0, 0.02, 0.12); // bowl
    box(g, 0.38, 0.03, 0.46, mat('#ffffff', { roughness: 0.3 }), 0, 0.4, 0.04, 0.1); // seat
  },
  vanity(g, o) {
    const w = o.width ?? 0.8;
    box(g, w, 0.5, 0.46, mat(o.color ?? WOOD, { roughness: 0.6 }), 0, 0.3, 0, 0.01);
    box(g, w, 0.06, 0.48, mat(CERAMIC, { roughness: 0.2 }), 0, 0.8, 0.01, 0.02);
    cyl(g, 0.015, 0.015, 0.18, mat('#c9c9c9', { metalness: 0.8, roughness: 0.2 }), 0, 0.86, -0.15, 12);
    box(g, w * 0.85, 0.75, 0.02, mat('#cfdde3', { roughness: 0.05, metalness: 0.6 }), 0, 1.1, -0.23, 0.01); // mirror
  },
  plant(g, o) {
    const s = o.scale ?? 1;
    cyl(g, 0.14 * s, 0.11 * s, 0.32 * s, mat('#d6cfc2', { roughness: 0.9 }), 0, 0, 0);
    const leaf = mat(o.color ?? '#5d7f56', { roughness: 0.9 });
    const sphere = new THREE.IcosahedronGeometry(0.2 * s, 1);
    for (const [x, y, z, k] of [[0, 0.55, 0, 1.15], [0.1, 0.75, 0.05, 0.85], [-0.09, 0.72, -0.06, 0.9], [0.02, 0.95, -0.02, 0.7]]) {
      const m = new THREE.Mesh(sphere, leaf);
      m.position.set(x * s, y * s, z * s);
      m.scale.setScalar(k);
      m.castShadow = true;
      g.add(m);
    }
  },
  'floor-lamp'(g, o) {
    cyl(g, 0.15, 0.16, 0.02, mat(METAL), 0, 0, 0);
    cyl(g, 0.012, 0.012, 1.45, mat(METAL), 0, 0.02, 0, 8);
    cyl(g, 0.14, 0.2, 0.26, mat('#f6eedd', { emissive: '#ffcf8a' }), 0, 1.38, 0);
  },
  desk(g, o) {
    const w = o.width ?? 1.2, d = o.depth ?? 0.6;
    box(g, w, 0.035, d, mat(o.color ?? WOOD, { roughness: 0.5 }), 0, 0.72, 0, 0.01);
    for (const sx of [-1, 1]) box(g, 0.04, 0.72, d - 0.06, mat(METAL), sx * (w / 2 - 0.05), 0, 0, 0.006);
  },
  'washing-machine'(g, o) {
    box(g, 0.6, 0.85, 0.6, mat('#f1f1f0', { roughness: 0.3 }), 0, 0, 0, 0.02);
    const door = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 32), mat('#9fb3bd', { roughness: 0.1, metalness: 0.3 }));
    door.rotation.x = Math.PI / 2;
    door.position.set(0, 0.42, 0.305);
    g.add(door);
  },
  shower(g, o) {
    const w = o.width ?? 0.9, d = o.depth ?? 0.9;
    box(g, w, 0.04, d, mat(CERAMIC, { roughness: 0.25 }), 0, 0, 0, 0.01);
    box(g, 0.01, 1.95, d, mat('#d9ecf2', { roughness: 0.05, opacity: 0.3 }), w / 2, 0.04, 0, 0.002);
    cyl(g, 0.012, 0.012, 1.9, mat('#c9c9c9', { metalness: 0.8, roughness: 0.2 }), 0, 0, -d / 2 + 0.05, 8);
    cyl(g, 0.1, 0.1, 0.02, mat('#c9c9c9', { metalness: 0.8, roughness: 0.2 }), 0, 1.95, -d / 2 + 0.15, 20);
  },
  // Fallback for any type we do not know yet: a labelled neutral block.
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
  if (!builders[item.type]) console.warn(`[furniture] Unknown type "${item.type}" – drawn as a neutral block.`);
  build(g, item);
  g.position.set(item.x ?? 0, 0, item.z ?? 0);
  g.rotation.y = THREE.MathUtils.degToRad(item.rotation ?? 0);
  g.userData.item = item;
  return g;
}
