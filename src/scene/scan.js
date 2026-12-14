// Loads a room's real 3D scan (a .glb from Scaniverse, Polycam, 3D Scanner App,
// Matterport export, ...) and places it in the dollhouse.
//
// The scan IS the measured geometry: walls, floor and furniture exactly as the
// scanner captured them, coloured by the scanner's own photo texture. We only
// do three things to it:
//   1. rotate/move it so it lines up with the room rectangle in apartment.json
//      ("scan": { "rotationY": deg, "offset": [x, y, z] });
//   2. clip it to the room (the scanner also catches bits of neighbouring
//      rooms through doorways and glass) and clip the ceiling off, so the
//      dollhouse can look inside;
//   3. draw only the inside faces of the mesh: walls that face away from the
//      camera disappear automatically, which gives the dollhouse cut-away.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PROVENANCE } from './materials.js';

const loader = new GLTFLoader();
const WHITE = new THREE.Color('#ffffff');
const TINT = new THREE.Color('#3d7cff');

export class RoomScan {
  constructor(room, gltf, cfg, wallHeight) {
    this.room = room;
    this.cfg = cfg;
    this.ceilingClip = cfg.ceilingClip ?? wallHeight - 0.08;
    this.clipHeight = this.ceilingClip;
    const { x, z, width: w, depth: d } = room.rect;
    const m = cfg.margin ?? 0.12; // keep the wall surfaces themselves
    // World-space clipping: keep what is inside the room box and below the ceiling cut.
    this.ceilingPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), this.ceilingClip);
    this.planes = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), -(x - m)),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), x + w + m),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), -(z - m)),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), z + d + m),
      this.ceilingPlane,
    ];

    this.group = new THREE.Group();
    this.group.name = `scan:${room.id}`;
    const model = gltf.scene;
    model.rotation.y = THREE.MathUtils.degToRad(cfg.rotationY ?? 0);
    const [ox = 0, oy = 0, oz = 0] = cfg.offset ?? [];
    model.position.set(ox, oy, oz);
    this.group.add(model);

    const clay = new THREE.MeshStandardMaterial({ color: '#e7e4df', roughness: 0.92, clippingPlanes: this.planes });
    const prov = new THREE.MeshStandardMaterial({ color: PROVENANCE.scanned.color, roughness: 0.85, clippingPlanes: this.planes });
    this.meshes = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      // Scanner meshes usually have no normals; the clay view needs them for shading.
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      const src = o.material;
      // Scanner textures already contain the room's real lighting, so draw them unlit.
      const photo = new THREE.MeshBasicMaterial({
        map: src.map ?? null,
        color: src.map ? '#ffffff' : src.color ?? '#cccccc',
        vertexColors: Boolean(o.geometry.attributes.color && !src.map),
        side: THREE.FrontSide,
        clippingPlanes: this.planes,
      });
      if (photo.map) photo.map.anisotropy = 8;
      o.userData.materials = { photo, clean: clay, provenance: prov };
      o.userData.roomId = room.id;
      o.userData.kind = 'scan';
      o.castShadow = false;
      o.receiveShadow = false;
      o.material = photo;
      this.meshes.push(o);
    });
  }

  setMode(mode) {
    for (const o of this.meshes) o.material = o.userData.materials[mode] ?? o.userData.materials.photo;
  }

  /** Selection / hover tint (0 = none). */
  setTint(level) {
    if (level === this.tint) return;
    this.tint = level;
    for (const o of this.meshes) o.userData.materials.photo.color.copy(WHITE).lerp(TINT, level * 0.9);
  }

  /** Height at which the scan is cut (ceiling in 3D, ~1.2 m in the floor plan). */
  setClipHeight(h) {
    this.clipHeight = h;
    this.ceilingPlane.constant = h;
  }

  /** Is a world point inside the visible (un-clipped) part of the scan? */
  contains(point) {
    return this.planes.every((p) => p.distanceToPoint(point) >= -1e-3);
  }
}

export function loadScan(room, url, cfg, wallHeight) {
  return new Promise((resolve, reject) => {
    loader.load(url, (gltf) => resolve(new RoomScan(room, gltf, cfg, wallHeight)), undefined, reject);
  });
}
