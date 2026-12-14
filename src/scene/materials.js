import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Procedural floor textures (used when a room has no photo texture, and in
// "clean model" mode). One texture repeat = TEXTURE_METRES on the floor.
// ---------------------------------------------------------------------------

export const TEXTURE_METRES = 1.6;

function seeded(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

function canvasTexture(draw, size = 1024) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function oak(base = [182, 146, 108]) {
  return canvasTexture((g, s) => {
    const rnd = seeded(7);
    const rows = 9; // plank width ≈ 18 cm
    const ph = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * s;
      while (x < s) {
        const len = s * (0.45 + rnd() * 0.5);
        const k = 0.86 + rnd() * 0.22;
        g.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
        g.fillRect(x, r * ph, len, ph);
        // grain
        g.globalAlpha = 0.08;
        for (let i = 0; i < 14; i++) {
          g.strokeStyle = rnd() > 0.5 ? '#3b2a1c' : '#fff3e0';
          g.lineWidth = 0.6 + rnd() * 1.4;
          g.beginPath();
          const y = r * ph + rnd() * ph;
          g.moveTo(x, y);
          g.bezierCurveTo(x + len * 0.3, y + (rnd() - 0.5) * 8, x + len * 0.6, y + (rnd() - 0.5) * 8, x + len, y);
          g.stroke();
        }
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(60,40,25,0.55)';
        g.fillRect(x, r * ph, 1.5, ph);
        x += len;
      }
      g.fillStyle = 'rgba(60,40,25,0.5)';
      g.fillRect(0, r * ph, s, 1.5);
    }
  });
}

function tiles(n, base, grout) {
  return canvasTexture((g, s) => {
    const rnd = seeded(11);
    const t = s / n;
    g.fillStyle = grout;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const k = 0.95 + rnd() * 0.08;
        g.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
        g.fillRect(i * t + 2, j * t + 2, t - 4, t - 4);
      }
  });
}

const floorTextures = {};
export function floorMaterial(kind = 'oak') {
  const makers = {
    oak: () => oak(),
    'oak-dark': () => oak([120, 88, 62]),
    'tile-grey': () => tiles(4, [200, 202, 203], '#9a9c9d'),
    'tile-warm': () => tiles(6, [214, 204, 190], '#a89c8c'),
    'tile-white': () => tiles(8, [236, 236, 234], '#b9b9b6'),
    concrete: () => tiles(1, [176, 174, 170], '#b0aeaa'),
  };
  if (!makers[kind]) kind = 'oak';
  floorTextures[kind] ??= makers[kind]();
  return new THREE.MeshStandardMaterial({ map: floorTextures[kind], roughness: 0.7 });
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
