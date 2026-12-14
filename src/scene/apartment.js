// Builds the dollhouse geometry from the layout file (apartment/apartment.json).
//
// What is "real" here: nothing is measured automatically. Every rectangle,
// opening and furniture position comes from the layout file, which is written
// by hand (by you or by me) using the photos as reference. The layout file tags
// each element with a `source` so the UI can show what is seen vs. assumed.

import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { buildFurniture } from './furniture.js';
import { floorMaterial, projectionMaterial, provenanceMaterial, TEXTURE_METRES } from './materials.js';

const EXTERIOR_THICKNESS = 0.22;
const LINE_TOLERANCE = 0.25; // how far an opening may be from a wall line and still cut it
const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); // bottom-centred

const wallExteriorMat = new THREE.MeshStandardMaterial({ color: '#f4f1ec', roughness: 0.92 });
const wallCapMat = new THREE.MeshStandardMaterial({ color: '#3b3d40', roughness: 0.8 });
const slabMat = new THREE.MeshStandardMaterial({ color: '#d8d2c7', roughness: 0.95 });
const glassMat = new THREE.MeshStandardMaterial({ color: '#cfe6f2', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false });
const frameMat = new THREE.MeshStandardMaterial({ color: '#fafaf8', roughness: 0.5 });
const doorMat = new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 0.6 });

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
      } else if (open.type === 'window') {
        const sill = open.sill ?? 0.9, top = sill + (open.height ?? 1.2);
        this.addPiece(a, b, 0, sill, t);
        this.addPiece(a, b, top, H, t);
        this.addGlass(a, b, sill, top, t, open);
      } else {
        const top = open.height ?? (open.type === 'door' ? 2.05 : 2.3);
        this.addPiece(a, b, top, H, t);
        if (open.exterior && open.type === 'door') this.addDoorLeaf(a, b, top, t, open);
      }
    }
    this.setHeight(H, true);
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
  }

  addDoorLeaf(a, b, top, t, open) {
    const leaf = this.addPiece(a + 0.02, b - 0.02, 0, top - 0.01, 0.045, doorMat);
    leaf.position.z = -t + 0.03;
    leaf.userData.opening = open;
  }

  /** Set the visible wall height (cutaway). */
  setHeight(h, force = false) {
    if (!force && Math.abs(h - this.current) < 1e-4) return;
    this.current = h;
    for (const p of this.pieces) {
      const y1 = Math.min(p.y1, h), y0 = Math.min(p.y0, h);
      const vis = y1 - y0 > 0.004;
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
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#fbfaf8', roughness: 1 }));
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
    for (const w of this.walls) w.setInnerMaterial(wall);
    this.furniture.traverse((o) => {
      if (!o.isMesh) return;
      let item = null;
      for (let p = o; p && !item; p = p.parent) item = p.userData.item;
      o.material = mode === 'provenance' ? provenanceMaterial(item?.source ?? 'placeholder') : o.userData.cleanMaterial;
    });
  }

  update(dt) {
    this.highlightLevel += (this.highlightTarget - this.highlightLevel) * Math.min(1, dt * 10);
    this.highlight.material.opacity = this.highlightLevel;
    this.highlight.visible = this.highlightLevel > 0.002;
    if (this.photoMat) {
      this.photoMat.uniforms.tint.value.set('#3d7cff');
      this.photoMat.uniforms.tintAmount.value = this.highlightLevel * 0.5;
    }
  }
}

export function buildApartment(layout, photosByRoom) {
  const root = new THREE.Group();
  root.name = 'apartment';
  const rooms = layout.rooms.map((def) => new Room(def, layout, photosByRoom[def.id]));
  for (const r of rooms) root.add(r.group);
  const box = new THREE.Box3();
  for (const r of rooms) {
    box.expandByPoint(new THREE.Vector3(r.rect.x, 0, r.rect.z));
    box.expandByPoint(new THREE.Vector3(r.rect.x + r.rect.width, layout.wallHeight, r.rect.z + r.rect.depth));
  }
  return { root, rooms, bounds: box };
}
