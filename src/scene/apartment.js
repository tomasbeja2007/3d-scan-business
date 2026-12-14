// Builds the dollhouse geometry from the layout file (apartment/apartment.json).
//
// What is "real" here: nothing is measured automatically. Every rectangle,
// opening and furniture position comes from the layout file, which is written
// by hand (by you or by me) using the photos as reference. The layout file tags
// each element with a `source` so the UI can show what is seen vs. assumed.

import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { buildFurniture, fabricMaterial } from './furniture.js';
import { floorMaterial, projectionMaterial, provenanceMaterial, TEXTURE_METRES } from './materials.js';

const EXTERIOR_THICKNESS = 0.22;
const LINE_TOLERANCE = 0.25; // how far an opening may be from a wall line and still cut it
const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); // bottom-centred

const wallExteriorMat = new THREE.MeshStandardMaterial({ color: '#f1f0ed', roughness: 0.92 });
export const wallCapMat = new THREE.MeshStandardMaterial({ color: '#c9c7c3', roughness: 0.95 });
const slabMat = new THREE.MeshStandardMaterial({ color: '#d8d2c7', roughness: 0.95 });
const glassMat = new THREE.MeshStandardMaterial({ color: '#dceef6', roughness: 0.02, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 1.6 });
const frameMat = new THREE.MeshStandardMaterial({ color: '#f7f6f2', roughness: 0.35 });
const trimMat = new THREE.MeshStandardMaterial({ color: '#f6f4ef', roughness: 0.4 });
const doorMat = new THREE.MeshStandardMaterial({ color: '#f3f1ec', roughness: 0.38 });
const frontDoorMat = new THREE.MeshStandardMaterial({ color: '#4a3b30', roughness: 0.45 });
const handleMat = new THREE.MeshStandardMaterial({ color: '#d9dbdd', roughness: 0.15, metalness: 1 });
const curtainGeoCache = new Map();
const curtainMatCache = new Map();
function curtainMaterial(color) {
  if (!curtainMatCache.has(color)) {
    const m = fabricMaterial(color, { sheen: 0.5, repeat: 3 }).clone();
    m.side = THREE.DoubleSide;
    curtainMatCache.set(color, m);
  }
  return curtainMatCache.get(color);
}

/**
 * The four sides of a room. `n` is the inward normal; `axis` is the direction
 * the wall runs along (matches an opening's `axis` field).
 */
function sidesOf(rect) {
  const { x, z, width: w, depth: d } = rect;
  return [
    { name: 'north', axis: 'x', line: z, from: x, to: x + w, n: new THREE.Vector3(0, 0, 1) },
    { name: 'south', axis: 'x', line: z + d, from: x, to: x + w, n: new THREE.Vector3(0, 0, -1) },
    { name: 'west', axis: 'z', line: x, from: z, to: z + d, n: new THREE.Vector3(1, 0, 0) },
    { name: 'east', axis: 'z', line: x + w, from: z, to: z + d, n: new THREE.Vector3(-1, 0, 0) },
  ];
}

/** Intervals of this side that have another room directly behind them. */
function adjacentIntervals(side, room, rooms, wallT) {
  const out = [];
  for (const other of rooms) {
    if (other === room) continue;
    for (const os of sidesOf(other.rect)) {
      if (os.axis !== side.axis) continue;
      if (os.n.dot(side.n) > -0.5) continue; // must face the opposite way
      if (Math.abs(os.line - side.line) > wallT + 0.08) continue;
      const a = Math.max(side.from, os.from), b = Math.min(side.to, os.to);
      if (b - a > 0.01) out.push([a, b]);
    }
  }
  return out;
}

function thicknessAt(side, s, adj, wallT) {
  return adj.some(([a, b]) => s > a - 1e-3 && s < b + 1e-3) ? wallT / 2 : EXTERIOR_THICKNESS;
}

/** A wall side made of box pieces that can be lowered for the cutaway view. */
class WallSide {
  constructor(room, side, layout) {
    this.room = room;
    this.side = side;
    this.height = layout.wallHeight;
    this.current = this.height;
    this.target = this.height;
    this.group = new THREE.Group();
    this.pieces = [];
    this.innerMeshes = [];
    this.trims = []; // skirting, casings, curtains: hidden over real photo textures
    const wallT = layout.wallThickness;
    const adj = adjacentIntervals(side, room, layout.rooms, wallT);

    // Frame: local x along the wall, local z = inward normal.
    const yaw = Math.atan2(side.n.x, side.n.z);
    this.group.rotation.y = yaw;
    const origin = side.axis === 'x' ? new THREE.Vector3(side.from, 0, side.line) : new THREE.Vector3(side.line, 0, side.from);
    this.group.position.copy(origin);
    // Local x direction in world space, so we can map "s along the wall" -> local x.
    const localX = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const dirAlong = side.axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const sign = Math.sign(localX.dot(dirAlong)) || 1; // +1 if local x runs from `from` to `to`
    this.toLocal = (s) => sign * (s - side.from);

    // Openings that cut this wall.
    const openings = (layout.openings ?? [])
      .filter((o) => o.axis === side.axis)
      .filter((o) => Math.abs((side.axis === 'x' ? o.z : o.x) - side.line) <= LINE_TOLERANCE)
      .map((o) => {
        const c = side.axis === 'x' ? o.x : o.z;
        return { ...o, a: Math.max(side.from, c - o.width / 2), b: Math.min(side.to, c + o.width / 2) };
      })
      .filter((o) => o.b - o.a > 0.05)
      .sort((p, q) => p.a - q.a);
    this.openings = openings;

    // Breakpoints along the wall: room ends, opening edges, adjacency changes.
    const cuts = new Set([side.from, side.to]);
    for (const o of openings) { cuts.add(o.a); cuts.add(o.b); }
    for (const [a, b] of adj) { cuts.add(a); cuts.add(b); }
    const sorted = [...cuts].filter((s) => s >= side.from - 1e-6 && s <= side.to + 1e-6).sort((p, q) => p - q);

    // Corner extension so outside corners are filled in.
    const perp = sidesOf(room.rect).filter((s) => s.axis !== side.axis);
    const endThickness = (atFrom) => {
      const s2 = perp.find((p) => Math.abs(p.line - (atFrom ? side.from : side.to)) < 1e-6);
      if (!s2) return 0;
      const adj2 = adjacentIntervals(s2, room, layout.rooms, wallT);
      return thicknessAt(s2, side.line, adj2, wallT);
    };
    const extFrom = endThickness(true), extTo = endThickness(false);

    const H = this.height;
    for (let i = 0; i < sorted.length - 1; i++) {
      let a = sorted[i], b = sorted[i + 1];
      if (b - a < 1e-4) continue;
      const mid = (a + b) / 2;
      const t = thicknessAt(side, mid, adj, wallT);
      const open = openings.find((o) => mid > o.a && mid < o.b);
      if (a === side.from) a -= extFrom;
      if (b === side.to) b += extTo;
      if (!open) {
        this.addPiece(a, b, 0, H, t);
        this.addSkirting(Math.max(a, side.from), Math.min(b, side.to));
      } else if (open.type === 'window') {
        const sill = open.sill ?? 0.9, top = sill + (open.height ?? 1.2);
        this.addPiece(a, b, 0, sill, t);
        if (sill > 0.12) this.addSkirting(a, b);
        this.addPiece(a, b, top, H, t);
        this.addGlass(a, b, sill, top, t, open);
      } else {
        const top = open.height ?? (open.type === 'door' ? 2.05 : 2.3);
        this.addPiece(a, b, top, H, t);
        if (open.type === 'door') {
          this.addCasing(a, b, top);
          if (open.exterior) this.addDoorLeaf(a, b, top, t, open);
          else if (open.swingRoom === room.id) this.addOpenLeaf(a, b, top, open);
        }
      }
    }
    for (const o of openings) if (o.type === 'window' && o.curtains) this.addCurtains(o);
    // Stepped ceiling cornice (seen in the photos); it disappears with the wall top in the cutaway.
    this.addSlab(side.from, side.to, H - 0.075, H, 0, 0.022, trimMat);
    this.addSlab(side.from, side.to, H - 0.035, H, 0, 0.048, trimMat);
    this.setHeight(H, true);
  }

  /** Register any mesh (bottom-anchored, unit height) as a cutaway-aware piece. */
  addCustom(mesh, y0, y1, trim = false, hideWhenCut = false) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.roomId = this.room.id;
    mesh.userData.kind = 'wall';
    if (trim) this.trims.push(mesh);
    this.group.add(mesh);
    this.pieces.push({ mesh, y0, y1, hideWhenCut });
    return mesh;
  }

  /** A slim box in wall-local space: [a,b] along the wall, [z0,z1] across (+z = into the room). */
  addSlab(a, b, y0, y1, z0, z1, material, trim = true) {
    const xa = this.toLocal(a), xb = this.toLocal(b);
    const m = new THREE.Mesh(unitBox, material);
    m.position.set((xa + xb) / 2, y0, (z0 + z1) / 2);
    m.scale.set(Math.abs(xb - xa), y1 - y0, z1 - z0);
    return this.addCustom(m, y0, y1, trim);
  }

  addSkirting(a, b) {
    if (b - a < 0.02) return;
    this.addSlab(a, b, 0, 0.08, 0, 0.013, trimMat);
  }

  addCasing(a, b, top) {
    const w = 0.065, lo = this.side.from, hi = this.side.to;
    if (a - w >= lo - 1e-3) this.addSlab(a - w, a, 0, top + w, 0, 0.016, trimMat);
    if (b + w <= hi + 1e-3) this.addSlab(b, b + w, 0, top + w, 0, 0.016, trimMat);
    this.addSlab(Math.max(lo, a - w), Math.min(hi, b + w), top, top + w, 0, 0.016, trimMat);
  }

  /** Interior door leaf, standing open into this room. */
  addOpenLeaf(a, b, top, open) {
    const hingeAtStart = (open.hinge ?? 'start') === 'start';
    const xa = this.toLocal(a), xb = this.toLocal(b);
    const s = Math.sign(xb - xa) * (hingeAtStart ? 1 : -1);
    const hingeX = (hingeAtStart ? xa : xb) + s * 0.015;
    const W = Math.abs(xb - xa) - 0.03;
    const phi = THREE.MathUtils.degToRad(open.openAngle ?? 82);
    const dir = new THREE.Vector3(Math.cos(phi) * s, 0, Math.sin(phi));
    const yaw = Math.atan2(-dir.z, dir.x);
    const leaf = new THREE.Mesh(unitBox, doorMat);
    leaf.position.set(hingeX + dir.x * W / 2, 0, 0.025 + dir.z * W / 2);
    leaf.rotation.y = yaw;
    leaf.scale.set(W, top - 0.01, 0.04);
    this.addCustom(leaf, 0, top - 0.01, false, true);
    const nrm = new THREE.Vector3(-dir.z, 0, dir.x);
    for (const k of [-1, 1]) {
      const h = new THREE.Mesh(unitBox, handleMat);
      h.position.set(hingeX + dir.x * (W - 0.07) + nrm.x * k * 0.035, 0, 0.025 + dir.z * (W - 0.07) + nrm.z * k * 0.035);
      h.rotation.y = yaw;
      h.scale.set(0.12, 0.018, 0.018);
      this.addCustom(h, 0.98, 0.998, false, true);
    }
  }

  addCurtains(open) {
    const top = (open.sill ?? 0.9) + (open.height ?? 1.2) + 0.14;
    const y0 = (open.sill ?? 0.9) > 0.6 ? Math.max(0.03, (open.sill ?? 0.9) - 0.12) : 0.03;
    const color = typeof open.curtains === 'string' ? open.curtains : '#e8e2d6';
    const material = curtainMaterial(color);
    const panel = Math.min(0.55, open.width * 0.3 + 0.12);
    for (const [p, q] of [[open.a - 0.2, open.a - 0.2 + panel], [open.b + 0.2 - panel, open.b + 0.2]]) {
      const a = Math.max(this.side.from + 0.02, p), b = Math.min(this.side.to - 0.02, q);
      const w = Math.abs(this.toLocal(b) - this.toLocal(a));
      const key = w.toFixed(3);
      if (!curtainGeoCache.has(key)) {
        const g = new THREE.PlaneGeometry(w, 1, 28, 1).translate(0, 0.5, 0);
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) / w) * Math.PI * 7) * 0.025);
        g.computeVertexNormals();
        curtainGeoCache.set(key, g);
      }
      const m = new THREE.Mesh(curtainGeoCache.get(key), material);
      m.position.set((this.toLocal(a) + this.toLocal(b)) / 2, y0, 0.08);
      this.addCustom(m, y0, top, true, true);
    }
    // Rail
    this.addSlab(open.a - 0.25, open.b + 0.25, top, top + 0.025, 0.06, 0.1, handleMat).userData.hideWhenCut = true;
    this.pieces[this.pieces.length - 1].hideWhenCut = true;
  }

  addPiece(a, b, y0, y1, thickness, material) {
    if (y1 - y0 < 1e-3) return;
    const xa = this.toLocal(a), xb = this.toLocal(b);
    const mats = material ?? [wallExteriorMat, wallExteriorMat, wallCapMat, wallExteriorMat, null, wallExteriorMat];
    const m = new THREE.Mesh(unitBox, mats);
    m.position.set((xa + xb) / 2, y0, -thickness / 2);
    m.scale.set(Math.abs(xb - xa), y1 - y0, thickness);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.roomId = this.room.id;
    m.userData.kind = 'wall';
    this.group.add(m);
    this.pieces.push({ mesh: m, y0, y1 });
    if (!material) this.innerMeshes.push(m);
    return m;
  }

  addGlass(a, b, y0, y1, t, open) {
    const g = this.addPiece(a, b, y0, y1, 0.02, glassMat);
    g.position.z = -t / 2;
    g.castShadow = false;
    g.userData.opening = open;
    // Slim frame: sill + jambs, centred in the wall thickness.
    const parts = [
      this.addPiece(a, b, y0, y0 + 0.04, t + 0.03, frameMat),
      this.addPiece(a, a + 0.045, y0, y1, t * 0.6, frameMat),
      this.addPiece(b - 0.045, b, y0, y1, t * 0.6, frameMat),
      this.addPiece(a, b, y1 - 0.045, y1, t * 0.6, frameMat),
    ];
    for (const p of parts) if (p) p.position.z = -t / 2;
    const panels = open.panels ?? (b - a > 1.0 ? 2 : 1);
    for (let i = 1; i < panels; i++) {
      const c = a + ((b - a) * i) / panels;
      const mull = this.addPiece(c - 0.03, c + 0.03, y0, y1, t * 0.7, frameMat);
      if (mull) mull.position.z = -t / 2;
    }
    if (y0 > 0.12) this.addSlab(a - 0.04, b + 0.04, y0 - 0.03, y0, -t / 2, 0.05, frameMat);
  }

  addDoorLeaf(a, b, top, t, open) {
    const leaf = this.addPiece(a + 0.02, b - 0.02, 0, top - 0.01, 0.045, frontDoorMat);
    leaf.position.z = -t + 0.03;
    leaf.userData.opening = open;
  }

  /** Set the visible wall height (cutaway). */
  setHeight(h, force = false) {
    if (!force && Math.abs(h - this.current) < 1e-4) return;
    this.current = h;
    for (const p of this.pieces) {
      const y1 = Math.min(p.y1, h), y0 = Math.min(p.y0, h);
      const vis = y1 - y0 > 0.004 && !p.mesh.userData.hiddenByMode && !(p.hideWhenCut && h < this.height - 0.05);
      p.mesh.visible = vis;
      if (vis) {
        p.mesh.position.y = y0;
        p.mesh.scale.y = y1 - y0;
      }
    }
  }

  setInnerMaterial(material) {
    for (const m of this.innerMeshes) {
      m.material = m.material.slice();
      m.material[4] = material;
    }
  }

  /** World-space centre of the wall at floor level. */
  get midpoint() {
    const { side } = this;
    const s = (side.from + side.to) / 2;
    return side.axis === 'x' ? new THREE.Vector3(s, 0, side.line) : new THREE.Vector3(side.line, 0, s);
  }
}

/** A copy of `material` clipped at the wall's current height (one copy per wall). */
function clippedMaterial(material, wall) {
  wall.clipMats ??= new Map();
  if (!wall.clipMats.has(material)) {
    const m = material.clone();
    m.clippingPlanes = [wall.clipPlane];
    wall.clipMats.set(material, m);
  }
  return wall.clipMats.get(material);
}

// Developer aid: add ?raw-scan to the URL to show a room's raw scan instead of the clean model
// (?raw-scan=overlay draws it on top of the model to check alignment).
const RAW_SCAN = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('raw-scan') : null;

export class Room {
  constructor(def, layout, photos) {
    this.def = def;
    this.id = def.id;
    this.name = def.name ?? def.id;
    this.rect = def.rect;
    this.source = def.source ?? 'placeholder';
    this.photos = photos?.photos ?? [];
    this.panoramaUrl = photos?.panorama ?? null;
    this.panoramaTexture = null;
    this.panoramaPartial = false;
    // A real 3D scan replaces this room's box walls, floor and furniture once it has loaded.
    this.scanUrl = def.scan && RAW_SCAN !== null ? photos?.scans?.[def.scan.file] ?? photos?.scan ?? null : null;
    this.scan = null;
    this.group = new THREE.Group();
    this.group.name = `room:${this.id}`;
    const { x, z, width: w, depth: d } = this.rect;
    this.center = new THREE.Vector3(x + w / 2, 0, z + d / 2);
    this.area = w * d;

    // Floor slab (the "model base") following this room's outer wall faces.
    const sides = sidesOf(this.rect);
    const tOf = (side) => {
      const adj = adjacentIntervals(side, this, layout.rooms, layout.wallThickness);
      return thicknessAt(side, (side.from + side.to) / 2, adj, layout.wallThickness);
    };
    const [tn, ts, tw, te] = sides.map(tOf);
    const slab = new THREE.Mesh(unitBox, slabMat);
    slab.scale.set(w + tw + te, 0.16, d + tn + ts);
    slab.position.set(x - tw + (w + tw + te) / 2, -0.162, z - tn + (d + tn + ts) / 2);
    slab.receiveShadow = true;
    this.group.add(slab);

    // Floor (UVs in metres so procedural textures keep a consistent scale).
    const floorGeo = new THREE.PlaneGeometry(w, d);
    floorGeo.rotateX(-Math.PI / 2);
    const uv = floorGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / TEXTURE_METRES, (z + (1 - uv.getY(i)) * d) / TEXTURE_METRES);
    this.floor = new THREE.Mesh(floorGeo, floorMaterial(def.floor));
    this.floor.position.copy(this.center);
    this.floor.receiveShadow = true;
    this.floor.userData.roomId = this.id;
    this.floor.userData.kind = 'floor';
    this.group.add(this.floor);
    this.cleanFloorMat = this.floor.material;

    // Walls.
    this.cleanWallMat = new THREE.MeshStandardMaterial({ color: def.wallColor ?? '#ece7df', roughness: 0.92 });
    this.walls = sides.map((s) => new WallSide(this, s, layout));
    for (const wall of this.walls) {
      wall.setInnerMaterial(this.cleanWallMat);
      this.group.add(wall.group);
    }

    // Ceiling: hidden in the dollhouse, only used when rendering a placeholder panorama.
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#fbfaf8', roughness: 1, emissive: '#f4f0ea', emissiveIntensity: 0.35 }));
    ceil.position.set(this.center.x, layout.wallHeight, this.center.z);
    ceil.visible = false;
    this.ceiling = ceil;
    this.group.add(ceil);

    // Selection / hover highlight on the floor.
    this.highlight = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#3d7cff', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    );
    this.highlight.position.set(this.center.x, 0.003, this.center.z);
    this.highlight.renderOrder = 2;
    this.highlight.userData.roomId = this.id;
    this.group.add(this.highlight);
    this.highlightLevel = 0;
    this.highlightTarget = 0;

    // Furniture.
    this.furniture = new THREE.Group();
    for (const item of def.furniture ?? []) {
      const f = buildFurniture(item);
      f.traverse((o) => {
        o.userData.roomId = this.id;
        if (o.isMesh) o.userData.cleanMaterial = o.material;
      });
      this.furniture.add(f);
    }
    this.group.add(this.furniture);

    // Wall-mounted items (art, wall cabinets, mirrors) follow their wall's cutaway.
    this.furniture.updateMatrixWorld(true);
    this.wallMounted = [];
    this.clippedWalls = new Set();
    const bb = new THREE.Box3();
    this.furniture.traverse((o) => {
      if (!o.userData.wallMounted) return;
      bb.setFromObject(o);
      const c = bb.getCenter(new THREE.Vector3());
      let best = null, bestD = Infinity;
      for (const w of this.walls) {
        const d = w.side.axis === 'x' ? Math.abs(c.z - w.side.line) : Math.abs(c.x - w.side.line);
        if (d < bestD) { bestD = d; best = w; }
      }
      if (o.userData.clipWithWall) {
        // Full-height finishes (panelling, built-ins) are cut with the wall rather than hidden.
        best.clipPlane ??= new THREE.Plane(new THREE.Vector3(0, -1, 0), best.height);
        o.userData.clipWall = best;
        o.material = clippedMaterial(o.material, best);
        o.userData.cleanMaterial = o.material;
        this.clippedWalls.add(best);
        return;
      }
      this.wallMounted.push({ mesh: o, wall: best, top: bb.max.y });
    });
    this.hideInPlan = this.furniture.children.filter((f) => f.userData.hideInPlan);

    // Panorama capture point marker (like a "stand here" disc).
    const p = def.panorama;
    this.panoramaPoint = p ? new THREE.Vector3(p.x, p.cameraHeight ?? 1.5, p.z) : null;
    this.panoramaHeading = p?.heading ?? 0;
    if (p) {
      this.marker = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.2, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }));
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.245, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3d7cff', transparent: true, opacity: 0.95, depthWrite: false }));
      disc.position.y = ring.position.y = 0.02;
      disc.renderOrder = ring.renderOrder = 3;
      this.marker.add(disc, ring);
      this.marker.position.set(p.x, 0, p.z);
      this.marker.traverse((o) => { o.userData.roomId = this.id; o.userData.kind = 'panorama-marker'; });
      this.group.add(this.marker);
    }

    // Floating label.
    const el = document.createElement('button');
    el.className = 'room-label';
    el.innerHTML = `<span class="room-label-name">${this.name}</span><span class="room-label-meta">${this.area.toFixed(1)} m²</span>`;
    this.labelEl = el;
    this.label = new CSS2DObject(el);
    this.label.position.set(this.center.x, layout.wallHeight + 0.35, this.center.z);
    this.group.add(this.label);
  }

  hasPanorama() {
    return Boolean(this.panoramaUrl);
  }

  /** Swap the box model for the real scan (called by the Dollhouse once the .glb has loaded). */
  attachScan(scan) {
    this.scan = scan;
    if (RAW_SCAN === 'overlay') {
      for (const w of this.walls) w.group.visible = false;
      this.group.add(scan.group);
      return;
    }
    for (const w of this.walls) this.group.remove(w.group);
    this.walls = [];
    this.wallMounted = [];
    this.group.remove(this.furniture);
    this.floor.visible = false;
    this.group.add(scan.group);
  }

  setPanoramaTexture(tex) {
    this.panoramaTexture = tex;
    this.photoMat = projectionMaterial(tex, this.panoramaPoint ?? new THREE.Vector3(this.center.x, 1.5, this.center.z), this.panoramaHeading);
  }

  /** mode: 'photo' | 'clean' | 'provenance' */
  setMode(mode) {
    const usePhoto = mode === 'photo' && this.photoMat;
    let floor = this.cleanFloorMat, wall = this.cleanWallMat;
    if (usePhoto) floor = wall = this.photoMat;
    if (mode === 'provenance') floor = wall = provenanceMaterial(this.source);
    this.floor.material = floor;
    this.scan?.setMode(mode);
    for (const w of this.walls) {
      w.setInnerMaterial(wall);
      for (const t of w.trims) t.userData.hiddenByMode = Boolean(usePhoto);
      w.setHeight(w.current, true);
    }
    this.furniture.traverse((o) => {
      if (!o.isMesh) return;
      let item = null;
      for (let p = o; p && !item; p = p.parent) item = p.userData.item;
      o.material = mode === 'provenance' ? provenanceMaterial(item?.source ?? 'placeholder') : o.userData.cleanMaterial;
      if (mode === 'provenance' && o.userData.clipWall) o.material = clippedMaterial(o.material, o.userData.clipWall);
    });
  }

  /** Cut full-height finishes (panelling, built-ins) at their wall's current height. */
  syncWallClipping() {
    for (const wall of this.clippedWalls) wall.clipPlane.constant = wall.current;
  }

  update(dt) {
    for (const { mesh, wall, top } of this.wallMounted) mesh.visible = wall.current >= top - 0.03;
    this.syncWallClipping();
    this.highlightLevel += (this.highlightTarget - this.highlightLevel) * Math.min(1, dt * 10);
    this.highlight.material.opacity = this.highlightLevel;
    // A flat highlight plane would z-fight with a scanned floor, so scans get a tint instead.
    this.highlight.visible = this.highlightLevel > 0.002 && !this.scan;
    this.scan?.setTint(this.highlightLevel);
    if (this.photoMat) {
      this.photoMat.uniforms.tint.value.set('#3d7cff');
      this.photoMat.uniforms.tintAmount.value = this.highlightLevel * 0.5;
    }
  }
}

/**
 * Decide which room each interior door opens into (unless the layout says so
 * with "swingInto"): doors open into rooms rather than corridors, and into the
 * smaller of two rooms (e.g. into a bathroom, not into the hallway).
 */
function assignDoorSwings(layout) {
  for (const o of layout.openings ?? []) {
    if (o.type !== 'door' || o.exterior) continue;
    if (o.swingInto) { o.swingRoom = o.swingInto; continue; }
    const touching = layout.rooms.filter((r) =>
      sidesOf(r.rect).some((s) => s.axis === o.axis && Math.abs((s.axis === 'x' ? o.z : o.x) - s.line) <= LINE_TOLERANCE && (s.axis === 'x' ? o.x : o.z) > s.from && (s.axis === 'x' ? o.x : o.z) < s.to)
    );
    const isCorridor = (r) => /hall|corridor|entr|landing/i.test(r.id);
    const pool = touching.filter((r) => !isCorridor(r)).length ? touching.filter((r) => !isCorridor(r)) : touching;
    pool.sort((p, q) => p.rect.width * p.rect.depth - q.rect.width * q.rect.depth);
    o.swingRoom = pool[0]?.id;
  }
}

export function buildApartment(layout, photosByRoom) {
  const root = new THREE.Group();
  root.name = 'apartment';
  assignDoorSwings(layout);
  const rooms = layout.rooms.map((def) => new Room(def, layout, photosByRoom[def.id]));
  for (const r of rooms) root.add(r.group);
  const box = new THREE.Box3();
  for (const r of rooms) {
    box.expandByPoint(new THREE.Vector3(r.rect.x, 0, r.rect.z));
    box.expandByPoint(new THREE.Vector3(r.rect.x + r.rect.width, layout.wallHeight, r.rect.z + r.rect.depth));
  }
  return { root, rooms, bounds: box };
}
