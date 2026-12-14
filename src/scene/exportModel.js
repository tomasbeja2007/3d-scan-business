// Export the dollhouse as a standard 3D file you can open outside this app.
//
//   .glb  (glTF binary): Blender, Windows 3D Viewer, SketchUp, Unity/Unreal, web viewers
//   .usdz             : iPhone / iPad / Mac Quick Look (including AR), Reality Composer
//
// What goes in: every room with full-height walls, doors, windows, curtains,
// floors and furniture, with their materials and textures (and the lamps as
// lights in the .glb). What stays out: ceilings (so you can look in), the
// app's own markers, labels and highlights. Units are metres, Y is up, and the
// model is centred on the origin with its floor at y = 0.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';

/** Copy of the model as it should be exported (the live view is restored straight away). */
function snapshot(dollhouse) {
  const { root, rooms } = dollhouse;
  const saved = [];
  const setVis = (o, v) => { saved.push([o, o.visible]); o.visible = v; };
  const heights = rooms.map((r) => r.walls.map((w) => w.current));
  for (const r of rooms) {
    r.setMode('clean');
    for (const w of r.walls) w.setHeight(w.height, true);
    r.syncWallClipping();
    for (const { mesh } of r.wallMounted) setVis(mesh, true);
    for (const f of r.hideInPlan) setVis(f, true);
    setVis(r.highlight, false);
    setVis(r.label, false);
    if (r.marker) setVis(r.marker, false);
    if (r.scan) setVis(r.scan.group, false);
  }
  root.updateMatrixWorld(true);
  // userData holds app state (rooms, walls, materials) that neither clone() nor
  // the exporters can serialise, so it is left behind.
  const userData = [];
  root.traverse((o) => { userData.push([o, o.userData]); o.userData = {}; });
  const copy = root.clone(true);
  for (const [o, d] of userData) o.userData = d;
  // Restore the live dollhouse.
  for (const [o, v] of saved.reverse()) o.visible = v;
  rooms.forEach((r, i) => {
    r.walls.forEach((w, j) => w.setHeight(heights[i][j], true));
    r.syncWallClipping();
    r.setMode(dollhouse.mode);
  });

  // Drop what a 3D file cannot or should not carry.
  const drop = [];
  copy.traverse((o) => {
    if (!o.visible || o.isCSS2DObject) drop.push(o);
    if (o.isMesh && [].concat(o.material).some((m) => m.isShaderMaterial)) drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  // Name the room groups nicely ("Living room", ...) and centre the model.
  for (const child of copy.children) {
    const room = rooms.find((r) => child.name === `room:${r.id}`);
    if (room) child.name = room.name;
  }
  copy.name = dollhouse.layout.name ?? 'Apartment';
  const c = dollhouse.center;
  copy.position.set(-c.x, 0, -c.z);
  copy.updateMatrixWorld(true);
  // Colour textures compress well as JPEG; keep data maps (normals, roughness) lossless.
  copy.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (m.map) m.map.userData.mimeType ??= 'image/jpeg';
  });
  return copy;
}

export async function exportModel(dollhouse, format = 'glb') {
  const model = snapshot(dollhouse);
  if (format === 'usdz') {
    const data = await new USDZExporter().parseAsync(model, {
      quickLookCompatible: true,
      maxTextureSize: 1024,
      ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'horizontal' } },
    });
    return new Blob([data], { type: 'model/vnd.usdz+zip' });
  }
  const data = await new GLTFExporter().parseAsync(model, { binary: true, maxTextureSize: 2048, onlyVisible: true });
  return new Blob([data], { type: 'model/gltf-binary' });
}

export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
