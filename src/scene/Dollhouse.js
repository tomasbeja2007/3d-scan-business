import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildApartment, wallCapMat } from './apartment.js';
import { loadPanoramaTexture } from './materials.js';
import { loadScan } from './scan.js';

/** GTAO that ignores glass, highlights and markers (they should not darken what is behind them). */
class SelectiveGTAOPass extends GTAOPass {
  _overrideVisibility() {
    super._overrideVisibility();
    this.scene.traverse((o) => {
      if (o.isMesh && o.visible && o.material?.transparent && !o.material.isShadowMaterial) {
        o.visible = false;
        this._visibilityCache.push(o);
      }
    });
  }
}

/** Soft studio backdrop rendered behind the model. */
function backdropTexture() {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#e9e6e1');
  grad.addColorStop(0.55, '#dcd6cd');
  grad.addColorStop(1, '#cfc7bb');
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const CUTAWAY_HEIGHT = 0.38;
const CAP_3D = new THREE.Color('#c9c7c3');
const CAP_PLAN = new THREE.Color('#47484b');
const PLAN_CUT_HEIGHT = 1.2; // architectural floor plans cut walls at ~1.2 m so doors & windows show

export class Dollhouse {
  constructor(container, layout, photos, { onSelect, onHover, onOpenPanorama, onScanLoaded, onPanoramaInfo } = {}) {
    this.container = container;
    this.layout = layout;
    this.onSelect = onSelect ?? (() => {});
    this.onHover = onHover ?? (() => {});
    this.onOpenPanorama = onOpenPanorama ?? (() => {});
    this.onScanLoaded = onScanLoaded;
    this.onPanoramaInfo = onPanoramaInfo;
    this.mode = 'photo';
    this.cutaway = true;
    this.selected = null;
    this.hovered = null;

    // Renderer -------------------------------------------------------------
    const quality = new URLSearchParams(location.search).get('quality') ?? 'auto'; // auto | high | low
    this.quality = quality;
    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }));
    this.pixelRatio = Math.min(window.devicePixelRatio, quality === 'low' ? 1 : 1.75);
    renderer.setPixelRatio(this.pixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'labels-layer';
    container.appendChild(this.labels.domElement);

    // Scene ----------------------------------------------------------------
    const scene = (this.scene = new THREE.Scene());
    scene.background = backdropTexture();
    const pmrem = (this.pmrem = new THREE.PMREMGenerator(renderer));
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.5;
    this.loadEnvironment();

    const { root, rooms, bounds } = buildApartment(layout, photos);
    this.rooms = rooms;
    this.root = root;
    this.bounds = bounds;
    scene.add(root);
    const center = (this.center = bounds.getCenter(new THREE.Vector3()));
    const size = (this.size = bounds.getSize(new THREE.Vector3()));
    this.radius = Math.hypot(size.x, size.z) / 2;

    scene.add(new THREE.HemisphereLight('#f2f4f7', '#b5aea4', 0.6));
    const sun = (this.sun = new THREE.DirectionalLight('#fff7ee', 2.5));
    sun.position.set(center.x - 6, 14, center.z + 9);
    sun.target.position.copy(center);
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality === 'low' ? 2048 : 4096, quality === 'low' ? 2048 : 4096);
    const sc = sun.shadow.camera;
    const r = this.radius + 2;
    Object.assign(sc, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 40 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 3;
    scene.add(sun, sun.target);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.18 }));
    ground.position.set(center.x, -0.163, center.z);
    ground.receiveShadow = true;
    scene.add(ground);
    this.ground = ground;

    // Camera & controls ----------------------------------------------------
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
    const controls = (this.controls = new OrbitControls(this.camera, renderer.domElement));
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.5;
    controls.maxDistance = this.radius * 10;
    controls.maxPolarAngle = THREE.MathUtils.degToRad(84);
    controls.screenSpacePanning = false;
    controls.zoomToCursor = true;

    // Post-processing: multisampled render -> ambient occlusion -> tone mapping.
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const composer = (this.composer = new EffectComposer(renderer, rt));
    composer.setPixelRatio(this.pixelRatio);
    composer.addPass(new RenderPass(scene, this.camera));
    const gtao = (this.gtao = new SelectiveGTAOPass(scene, this.camera, 1, 1));
    gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.6, thickness: 1.2, scale: 1.15, samples: 16, distanceFallOff: 1 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    gtao.blendIntensity = 1;
    gtao.enabled = quality !== 'low';
    composer.addPass(gtao);
    // Soft glow around light bulbs and lit shades (only very bright pixels bloom).
    const bloom = (this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.35, 2.6));
    bloom.enabled = quality !== 'low';
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    this.frameTimes = [];

    this.tween = null;
    this.viewShift = new THREE.Vector2(); // screen-space offset (px) so rooms stay centred beside the panel
    this.viewShiftTarget = new THREE.Vector2();
    this.timer = new THREE.Timer();

    // Picking --------------------------------------------------------------
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDirty = false;
    this.downAt = null;
    const el = renderer.domElement;
    el.addEventListener('pointermove', (e) => this.setPointer(e));
    el.addEventListener('pointerdown', (e) => (this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() }));
    el.addEventListener('pointerup', (e) => this.handleClick(e));
    el.addEventListener('pointerleave', () => this.setHover(null));
    for (const room of rooms) {
      room.labelEl.addEventListener('click', () => this.onSelect(room));
      room.labelEl.addEventListener('pointerenter', () => this.setHover(room));
      room.labelEl.addEventListener('pointerleave', () => this.setHover(null));
    }

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const start = this.overviewPose();
    controls.target.copy(start.target);
    this.camera.position.copy(start.position);
    controls.update();
    this.loadPanoramas();
    this.loadScans();
    this.setMode('photo');
    renderer.setAnimationLoop(() => this.frame());
  }

  /** Indoor HDR environment (CC0, from Poly Haven via @pmndrs/assets) for natural light & reflections. */
  async loadEnvironment() {
    try {
      const { default: url } = await import('@pmndrs/assets/hdri/apartment.exr.js');
      const hdr = await new EXRLoader().loadAsync(url);
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const env = this.pmrem.fromEquirectangular(hdr).texture;
      hdr.dispose();
      this.scene.environment = env;
      this.scene.environmentIntensity = 0.55;
      this.scene.environmentRotation.set(0, THREE.MathUtils.degToRad(-60), 0);
    } catch (err) {
      console.warn('[environment] HDR environment failed to load, keeping the default.', err);
    }
  }

  /** In "auto" quality, drop ambient occlusion and resolution on slow devices. */
  adaptQuality(dt) {
    if (this.quality !== 'auto' || this.adapted) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.slice(30).reduce((a, b) => a + b, 0) / 60;
    this.adapted = true;
    if (avg > 1 / 28) {
      console.info(`[quality] ${(1 / avg).toFixed(0)} fps: switching to low quality (no ambient occlusion).`);
      this.gtao.enabled = false;
      this.bloom.enabled = false;
      this.pixelRatio = 1;
      this.renderer.setPixelRatio(1);
      this.composer.setPixelRatio(1);
      this.resize();
    }
  }

  async loadPanoramas() {
    const maxW = Math.min(this.renderer.capabilities.maxTextureSize, 8192);
    await Promise.all(
      this.rooms.filter((r) => r.hasPanorama()).map(async (room) => {
        try {
          const tex = await loadPanoramaTexture(room.panoramaUrl, maxW);
          room.panoramaTexture = tex;
          room.panoramaPartial = Math.abs(tex.userData.aspect - 2) > 0.05;
          if (room.panoramaPartial) {
            // A partial (non-2:1) panorama cannot be projected onto walls: it does not cover the whole sphere.
            console.info(`[panorama] ${room.id}: ${tex.userData.aspect.toFixed(2)}:1, not a full 360° (2:1) image; shown as a partial panorama only.`);
            this.onPanoramaInfo?.(room);
            return;
          }
          // A scanned room already has its real colours; projecting a panorama is only for box rooms.
          if (room.scanUrl) return this.onPanoramaInfo?.(room);
          room.setPanoramaTexture(tex);
          room.setMode(this.mode);
          this.onPanoramaInfo?.(room);
        } catch (err) {
          console.error(err);
        }
      })
    );
  }

  async loadScans() {
    await Promise.all(
      this.rooms.filter((r) => r.scanUrl).map(async (room) => {
        try {
          const scan = await loadScan(room, room.scanUrl, room.def.scan, this.layout.wallHeight);
          room.attachScan(scan);
          room.setMode(this.mode);
          this.onScanLoaded?.(room);
        } catch (err) {
          console.error(`[scan] ${room.id}: could not load ${room.scanUrl}; keeping the box model.`, err);
        }
      })
    );
  }

  // Views -------------------------------------------------------------------
  overviewPose(azimuthDeg = 35, polarDeg = 52) {
    const target = this.center.clone().setY(0.4);
    // Fit the model horizontally too, so portrait phone screens still see the whole apartment.
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max(this.radius * 2.15 + 2.5, (this.radius * 1.1) / (tanHalf * this.camera.aspect));
    const sph = new THREE.Spherical(dist, THREE.MathUtils.degToRad(polarDeg), THREE.MathUtils.degToRad(azimuthDeg));
    return { target, position: target.clone().add(new THREE.Vector3().setFromSpherical(sph)) };
  }

  currentAzimuth() {
    const off = this.camera.position.clone().sub(this.controls.target);
    return THREE.MathUtils.radToDeg(Math.atan2(off.x, off.z));
  }

  showOverview() {
    this.flyTo(this.overviewPose(this.currentAzimuth()));
  }

  showFloorPlan() {
    const target = this.center.clone().setY(0);
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    // Leave room for the top bar and toolbar, and account for wall height (closer to the camera).
    const fit = Math.max(this.size.z + 3, (this.size.x + 1.5) / this.camera.aspect) / 2;
    const dist = fit / Math.tan(fov / 2) + PLAN_CUT_HEIGHT;
    this.flyTo({ target, position: target.clone().add(new THREE.Vector3(0, dist, 0.001)) });
  }

  focusRoom(room) {
    const { width: w, depth: d } = room.rect;
    const target = room.center.clone().setY(0.6);
    const dist = Math.max(w, d / Math.max(this.camera.aspect, 0.6)) * 1.25 + 3.2;
    const az = THREE.MathUtils.degToRad(this.currentAzimuth());
    const polar = THREE.MathUtils.degToRad(46);
    const position = target.clone().add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(dist, polar, az)));
    this.flyTo({ target, position });
  }

  flyTo({ target, position }, duration = 1.1) {
    this.tween = {
      t: 0,
      duration,
      fromT: this.controls.target.clone(),
      fromP: this.camera.position.clone(),
      toT: target,
      toP: position,
    };
  }

  // Interaction -------------------------------------------------------------
  setPointer(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.pointerDirty = true;
  }

  pick() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.root, true);
    for (const h of hits) {
      if (!h.object.visible || !h.object.userData.roomId) continue;
      if (h.object.userData.kind === 'wall' && h.object.material?.transparent) continue; // window glass
      const room = this.rooms.find((r) => r.id === h.object.userData.roomId);
      if (h.object.userData.kind === 'scan' && !room.scan?.contains(h.point)) continue; // clipped-away part
      return { room, kind: h.object.userData.kind };
    }
    return null;
  }

  handleClick(e) {
    if (!this.downAt) return;
    const moved = Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y);
    this.downAt = null;
    if (moved > 6) return; // that was a drag
    this.setPointer(e);
    const hit = this.pick();
    if (!hit) return this.onSelect(null);
    if (hit.kind === 'panorama-marker') {
      if (hit.room !== this.selected) this.onSelect(hit.room);
      return this.onOpenPanorama(hit.room);
    }
    this.onSelect(hit.room);
  }

  setHover(room) {
    if (this.hovered === room) return;
    this.hovered = room;
    this.renderer.domElement.style.cursor = room ? 'pointer' : '';
    this.onHover(room);
    this.refreshHighlights();
  }

  select(room) {
    this.selected = room;
    for (const r of this.rooms) r.labelEl.classList.toggle('is-selected', r === room);
    this.refreshHighlights();
    if (room) this.focusRoom(room);
  }

  refreshHighlights() {
    for (const r of this.rooms) {
      r.highlightTarget = r === this.selected ? 0.06 : r === this.hovered ? 0.08 : 0;
      r.labelEl.classList.toggle('is-hovered', r === this.hovered);
      if (r.marker) r.marker.scale.setScalar(r === this.selected ? 1.25 : 1);
    }
  }

  setMode(mode) {
    this.mode = mode;
    for (const r of this.rooms) r.setMode(mode);
  }

  /** Keep the model centred in the part of the screen not covered by UI (px; +x = panel on the right). */
  setViewShift(x, y) {
    this.viewShiftTarget.set(x, y);
  }

  updateViewShift(dt) {
    const k = Math.min(1, dt * 6);
    this.viewShift.lerp(this.viewShiftTarget, k);
    const { clientWidth: w, clientHeight: h } = this.container;
    if (this.viewShift.lengthSq() < 0.25) {
      if (this.camera.view?.enabled) this.camera.clearViewOffset();
      return;
    }
    this.camera.setViewOffset(w, h, this.viewShift.x, this.viewShift.y, w, h);
  }

  setCutaway(on) {
    this.cutaway = on;
  }

  // Loop ----------------------------------------------------------------------
  resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  updateCutaway(dt) {
    const cam = this.camera.position;
    const toTarget = cam.clone().sub(this.controls.target);
    const elevation = Math.atan2(toTarget.y, Math.hypot(toTarget.x, toTarget.z));
    const topDown = elevation > THREE.MathUtils.degToRad(72);
    const k = Math.min(1, dt * 7);
    // Wall tops: light in 3D, dark "cut" lines in the floor plan (architectural convention).
    const capTarget = topDown && this.cutaway ? CAP_PLAN : CAP_3D;
    wallCapMat.color.lerp(capTarget, k);
    // When a room is selected, lower every wall standing between the camera and that room
    // (including walls of other rooms); otherwise lower walls that face away from the camera.
    const focus = this.selected?.center;
    for (const room of this.rooms) {
      for (const f of room.hideInPlan) f.visible = !(this.cutaway && topDown);
      if (room.scan) {
        // Scans cut themselves away (back faces are not drawn); only the cut height changes.
        const target = this.cutaway && topDown ? PLAN_CUT_HEIGHT : room.scan.ceilingClip;
        room.scan.setClipHeight(room.scan.clipHeight + (target - room.scan.clipHeight) * k);
      }
      for (const wall of room.walls) {
        let target = wall.height;
        if (this.cutaway && topDown) target = PLAN_CUT_HEIGHT;
        else if (this.cutaway && focus) {
          if (this.blocksView(wall, cam, focus)) target = CUTAWAY_HEIGHT;
        } else if (this.cutaway) {
          const mid = wall.midpoint;
          const toCam = new THREE.Vector3(cam.x - mid.x, 0, cam.z - mid.z).normalize();
          if (toCam.dot(wall.side.n) < -0.08) target = CUTAWAY_HEIGHT;
        }
        wall.setHeight(wall.current + (target - wall.current) * k);
      }
    }
  }

  /** Does this wall cross the line of sight (on the floor plan) from the camera to `focus`? */
  blocksView(wall, cam, focus) {
    const { axis, line, from, to, n } = wall.side;
    const c = axis === 'x' ? cam.z : cam.x, f = axis === 'x' ? focus.z : focus.x;
    // The wall belongs to the focused room's box: lower it if the camera is on its outside.
    if (wall.room === this.selected) return (axis === 'x' ? cam.z - line : cam.x - line) * (axis === 'x' ? n.z : n.x) < 0;
    if ((c - line) * (f - line) >= 0) return false; // camera and room on the same side
    const t = (line - c) / (f - c);
    const along = axis === 'x' ? cam.x + (focus.x - cam.x) * t : cam.z + (focus.z - cam.z) * t;
    const margin = 1.2; // also lower walls just beside the line of sight
    return along > from - margin && along < to + margin;
  }

  frame() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    if (this.tween) {
      const tw = this.tween;
      tw.t += dt / tw.duration;
      const k = ease(Math.min(tw.t, 1));
      this.controls.target.lerpVectors(tw.fromT, tw.toT, k);
      this.camera.position.lerpVectors(tw.fromP, tw.toP, k);
      if (tw.t >= 1) this.tween = null;
    }
    this.controls.enabled = !this.tween;
    this.updateViewShift(dt);
    this.controls.update();
    if (this.pointerDirty) {
      this.pointerDirty = false;
      this.setHover(this.pick()?.room ?? null);
    }
    this.updateCutaway(dt);
    for (const r of this.rooms) r.update(dt);
    this.composer.render(dt);
    this.labels.render(this.scene, this.camera);
    this.adaptQuality(dt);
  }

  // Placeholder panoramas -----------------------------------------------------
  /**
   * Render a 360° equirectangular image of the 3D model from a room's
   * panorama point. Used ONLY when you have not supplied a real panorama yet,
   * so the viewer can be tried end-to-end. Returns a blob URL.
   */
  async renderPlaceholderPanorama(room, width = 2048) {
    const renderer = this.renderer;
    const scene = this.scene;
    const point = room.panoramaPoint ?? room.center.clone().setY(1.5);

    // Make the model look like an enclosed room.
    const saved = this.rooms.map((r) => ({ r, h: r.walls.map((w) => w.current) }));
    for (const r of this.rooms) {
      r.setMode(r.scan ? 'photo' : 'clean');
      r.scan?.setClipHeight(100); // keep the real, scanned ceiling
      r.scan?.setTint(0);
      r.ceiling.visible = !r.scan;
      r.highlight.visible = false;
      if (r.marker) r.marker.visible = false;
      for (const w of r.walls) w.setHeight(w.height, true);
      r.syncWallClipping();
    }
    const prevBg = scene.background;
    scene.background = new THREE.Color('#e6eef5');
    const lamp = new THREE.PointLight('#fff1dc', 9, 0, 1.6);
    lamp.position.set(room.center.x, this.layout.wallHeight - 0.25, room.center.z);
    scene.add(lamp);
    this.ground.visible = false;

    const cubeRT = new THREE.WebGLCubeRenderTarget(Math.min(2048, width / 2), { type: THREE.HalfFloatType });
    const cubeCam = new THREE.CubeCamera(0.05, 100, cubeRT);
    cubeCam.position.copy(point);
    cubeCam.update(renderer, scene);

    // Restore the dollhouse.
    scene.remove(lamp);
    scene.background = prevBg;
    this.ground.visible = true;
    for (const { r, h } of saved) {
      r.ceiling.visible = false;
      r.scan?.setClipHeight(r.scan.ceilingClip);
      if (r.marker) r.marker.visible = true;
      r.walls.forEach((w, i) => w.setHeight(h[i], true));
      r.syncWallClipping();
      r.setMode(this.mode);
    }

    // Cube map -> equirectangular, with tone mapping + sRGB encoding baked in.
    const height = width / 2;
    const target = new THREE.WebGLRenderTarget(width, height);
    const quadScene = new THREE.Scene();
    const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const material = new THREE.ShaderMaterial({
      uniforms: { cube: { value: cubeRT.texture }, heading: { value: THREE.MathUtils.degToRad(room.panoramaHeading) }, exposure: { value: 1.05 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform samplerCube cube; uniform float heading; uniform float exposure; varying vec2 vUv;
        #define PI 3.141592653589793
        vec3 neutral(vec3 color) {
          const float startCompression = 0.8 - 0.04; const float desaturation = 0.15;
          color *= exposure;
          float x = min(color.r, min(color.g, color.b));
          float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
          color -= offset;
          float peak = max(color.r, max(color.g, color.b));
          if (peak < startCompression) return color;
          const float d = 1.0 - startCompression;
          float newPeak = 1.0 - d * d / (peak + d - startCompression);
          color *= newPeak / peak;
          float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
          return mix(color, vec3(newPeak), g);
        }
        vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
        void main() {
          float phi = (vUv.x - 0.5) * 2.0 * PI + heading;
          float theta = (vUv.y - 0.5) * PI;
          vec3 d = vec3(sin(phi) * cos(theta), sin(theta), -cos(phi) * cos(theta));
          vec3 c = textureCube(cube, d).rgb;
          gl_FragColor = vec4(toSRGB(clamp(neutral(c), 0.0, 1.0)), 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
    renderer.setRenderTarget(null);

    const pixels = new Uint8Array(width * height * 4);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(width, height);
    const row = width * 4;
    for (let y = 0; y < height; y++) img.data.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
    ctx.putImageData(img, 0, 0);

    cubeRT.dispose();
    target.dispose();
    material.dispose();
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
    return URL.createObjectURL(blob);
  }
}
