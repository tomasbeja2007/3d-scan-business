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
import { woodGrainTextures, fabricTextures, pileTextures, artTexture } from './textures.js';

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

/** Upholstery: woven relief + sheen, which is what makes cloth read as cloth. */
export function fabric(color, { sheen = 0.6, repeat = 6 } = {}) {
  return once(`f|${color}|${sheen}|${repeat}`, () => {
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
      sheen,
      sheenRoughness: 0.75,
      sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.35),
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
      cyl(g, w / 2, w / 2, 0.035, top, 0, 0.715, 0, 48);
      cyl(g, 0.035, 0.035, 0.7, BLACK_METAL(), 0, 0.015, 0);
      cyl(g, 0.24, 0.26, 0.018, BLACK_METAL(), 0, 0, 0, 40);
    } else {
      box(g, w, 0.04, d, top, 0, 0.71, 0, 0.012);
      legs(g, w, d, 0.71, wood('#ffffff'), { r: 0.025, inset: 0.09, taper: 0.75 });
    }
    cyl(g, 0.06, 0.04, 0.1, CERAMIC(), 0.05, 0.75, 0, 20);
    const n = o.chairs ?? 4;
    const places = [];
    if (n >= 2) places.push([0, d / 2 + 0.22, Math.PI], [0, -d / 2 - 0.22, 0]);
    if (n >= 4 && w >= 1.2) {
      places.length = 0;
      for (const sx of [-1, 1]) places.push([sx * w / 4, d / 2 + 0.22, Math.PI], [sx * w / 4, -d / 2 - 0.22, 0]);
    }
    if (n >= 6) places.push([w / 2 + 0.22, 0, -Math.PI / 2], [-w / 2 - 0.22, 0, Math.PI / 2]);
    for (const [x, z, r] of places.slice(0, n)) {
      const c = new THREE.Group();
      builders.chair(c, { color: o.chairColor });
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
