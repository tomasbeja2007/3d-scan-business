import * as THREE from 'three';
import { plankTextures, tileTextures } from './textures.js';

// ---------------------------------------------------------------------------
// Procedural floor textures (used when a room has no photo texture, and in
// "clean model" mode). One texture repeat = TEXTURE_METRES on the floor.
// ---------------------------------------------------------------------------

export const TEXTURE_METRES = 1.6;

const floorSets = {};
const FLOORS = {
  oak: () => plankTextures({ base: [198, 163, 124] }),
  'oak-dark': () => plankTextures({ base: [128, 94, 66], seed: 21 }),
  // Pale ash-look boards, ~20 cm wide and 1.4–2.3 m long, laid over a 2.4 m texture tile.
  'oak-light': () => ({ ...plankTextures({ base: [232, 208, 176], seed: 31, rows: 12, style: 'ash', lengths: [0.6, 0.35], tones: [0.93, 0.12] }), metres: 2.4 }),
  'tile-grey': () => tileTextures({ n: 3, base: [196, 197, 196], grout: [150, 150, 148] }),
  'tile-warm': () => tileTextures({ n: 5, base: [222, 214, 200], grout: [176, 168, 156], gloss: 0.3 }),
  'tile-white': () => tileTextures({ n: 8, base: [238, 238, 236], grout: [196, 196, 192], gloss: 0.15 }),
  concrete: () => tileTextures({ n: 1, base: [178, 176, 172], grout: [178, 176, 172], gloss: 0.6, mottle: 0.25 }),
};

export function floorMaterial(kind = 'oak') {
  if (!FLOORS[kind]) kind = 'oak';
  const set = (floorSets[kind] ??= FLOORS[kind]());
  if (set.metres && !set.scaled) {
    set.scaled = true;
    for (const t of [set.map, set.roughnessMap, set.normalMap]) t.repeat.setScalar(TEXTURE_METRES / set.metres);
  }
  return new THREE.MeshStandardMaterial({
    map: set.map,
    roughnessMap: set.roughnessMap,
    normalMap: set.normalMap,
    normalScale: new THREE.Vector2(set.normalScale, set.normalScale),
    roughness: 1,
    envMapIntensity: 0.9,
  });
}

// ---------------------------------------------------------------------------
// Panorama projection.
//
// An equirectangular 360° photo records, for every direction, what was seen
// from ONE point (the camera position). If we know roughly where that point is
// inside our simplified room box, we can paint each wall/floor pixel with the
// colour the camera saw in that direction. Seen from the camera position this
// reproduces the photo exactly; seen from elsewhere, anything that is not flat
// against a wall (furniture, plants) appears "smeared" onto the walls/floor.
// That is the honest limitation of this technique.
// ---------------------------------------------------------------------------

const projectionVertex = /* glsl */ `
  varying vec3 vWorld;
  #include <clipping_planes_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }
`;

const projectionFragment = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 center;
  uniform float heading;
  uniform float brightness;
  uniform vec3 tint;
  uniform float tintAmount;
  varying vec3 vWorld;
  #include <clipping_planes_pars_fragment>
  #define PI 3.141592653589793
  void main() {
    #include <clipping_planes_fragment>
    vec3 d = normalize(vWorld - center);
    float u = (atan(d.x, -d.z) - heading) / (2.0 * PI) + 0.5;
    float v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;
    // Pick whichever wrap of u has the smaller screen-space derivative, which
    // hides the seam where atan() jumps from +PI to -PI (Tarini's trick).
    float u1 = fract(u);
    float u2 = fract(u + 0.5) - 0.5;
    float uu = fwidth(u1) <= fwidth(u2) + 1e-6 ? u1 : u2;
    vec3 c = texture2D(map, vec2(uu, v)).rgb * brightness;
    gl_FragColor = vec4(mix(c, tint, tintAmount), 1.0);
    #include <colorspace_fragment>
  }
`;

export function projectionMaterial(texture, center, headingDeg = 0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: texture },
      center: { value: center.clone() },
      heading: { value: THREE.MathUtils.degToRad(headingDeg) },
      brightness: { value: 1.0 },
      tint: { value: new THREE.Color('#ffffff') },
      tintAmount: { value: 0 },
    },
    vertexShader: projectionVertex,
    fragmentShader: projectionFragment,
    toneMapped: false,
  });
}

/** Load a panorama as a texture, downscaling very large phone panoramas. */
export async function loadPanoramaTexture(url, maxWidth = 8192) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error(`Could not load panorama ${url}`));
    i.src = url;
  });
  let source = img;
  if (img.naturalWidth > maxWidth) {
    const c = document.createElement('canvas');
    c.width = maxWidth;
    c.height = Math.round((maxWidth * img.naturalHeight) / img.naturalWidth);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    source = c;
  }
  const tex = new THREE.Texture(source);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  tex.userData.aspect = img.naturalWidth / img.naturalHeight;
  return tex;
}

// Provenance colours (used by the "Show provenance" view).
export const PROVENANCE = {
  scanned: { color: '#1f9c8c', label: 'From 3D scan', help: 'Size and position measured from your 3D scan (a few cm accuracy); drawn as a clean model styled after your photos.' },
  measured: { color: '#2f8f5b', label: 'Measured', help: 'From a real measurement you provided.' },
  observed: { color: '#3c7dd9', label: 'Seen in photos', help: 'Clearly visible in your photos; position and size are still estimates.' },
  inferred: { color: '#e0a030', label: 'Inferred', help: 'Not directly visible; a reasoned guess from the photos.' },
  placeholder: { color: '#9a9a9a', label: 'Placeholder', help: 'Temporary geometry, not based on your photos.' },
};

const provMats = {};
export function provenanceMaterial(source = 'placeholder') {
  const p = PROVENANCE[source] ?? PROVENANCE.placeholder;
  provMats[source] ??= new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.8 });
  return provMats[source];
}
