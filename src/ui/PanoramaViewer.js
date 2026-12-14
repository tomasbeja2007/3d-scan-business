// Full-screen 360° viewer built on Marzipano (equirectangular panoramas).
import Marzipano from 'marzipano';

export class PanoramaViewer {
  constructor(el, { onClose, onSwitch } = {}) {
    this.el = el;
    this.stage = el.querySelector('.pano-stage');
    this.titleEl = el.querySelector('.pano-title');
    this.bannerEl = el.querySelector('.pano-banner');
    this.tabsEl = el.querySelector('.pano-tabs');
    this.onClose = onClose ?? (() => {});
    this.onSwitch = onSwitch ?? (() => {});
    this.viewer = null;
    this.scene = null;
    this.autorotate = Marzipano.autorotate({ yawSpeed: 0.04, targetPitch: 0, targetFov: Math.PI / 2 });
    el.querySelector('.pano-close').addEventListener('click', () => this.onClose());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) this.onClose();
    });
  }

  get isOpen() {
    return !this.el.hidden;
  }

  setRooms(rooms, current) {
    this.tabsEl.innerHTML = '';
    for (const room of rooms) {
      const b = document.createElement('button');
      b.className = 'pano-tab' + (room === current ? ' is-active' : '');
      b.textContent = room.name;
      b.addEventListener('click', () => this.onSwitch(room));
      this.tabsEl.appendChild(b);
    }
  }

  /**
   * @param {object} o
   * @param {string} o.url        equirectangular image URL
   * @param {string} o.title
   * @param {string} [o.banner]   HTML notice shown over the view (e.g. "this is a render, not a photo")
   * @param {'warn'|'info'} [o.bannerKind]
   * @param {number} o.yaw        initial yaw in radians (0 = image centre)
   * @param {{hfov:number, vfov:number}} [o.partial]  coverage in radians, for partial panoramas:
   *        the view is kept inside the photographed area as far as possible
   */
  open({ url, title, banner = '', bannerKind = 'warn', yaw = 0, width = 4096, partial = null }) {
    this.el.hidden = false;
    document.body.classList.add('pano-open');
    this.titleEl.textContent = title;
    this.bannerEl.hidden = !banner;
    this.bannerEl.innerHTML = banner;
    this.bannerEl.classList.toggle('is-info', bannerKind === 'info');
    if (!this.viewer) {
      this.viewer = new Marzipano.Viewer(this.stage, { controls: { mouseViewMode: 'drag' } });
    }
    const source = Marzipano.ImageUrlSource.fromString(url);
    const geometry = new Marzipano.EquirectGeometry([{ width }]);
    const R = Marzipano.RectilinearView.limit;
    let limiter = R.traditional(width, (115 * Math.PI) / 180);
    let fov = (95 * Math.PI) / 180;
    if (partial) {
      // Stay (mostly) inside the photographed band: the rest of the sphere is empty.
      fov = Math.min(fov, partial.vfov * 0.95);
      const yawMax = Math.max(0, partial.hfov / 2 - 0.5);
      const pitchMax = Math.max(0.05, partial.vfov / 2 - fov / 2 + 0.12);
      limiter = Marzipano.util.compose(R.traditional(width, partial.vfov * 1.1), R.yaw(-yawMax, yawMax), R.pitch(-pitchMax, pitchMax));
      yaw = Math.max(-yawMax, Math.min(yawMax, Math.atan2(Math.sin(yaw), Math.cos(yaw))));
    }
    const view = new Marzipano.RectilinearView({ yaw, pitch: partial ? 0 : 0.05, fov }, limiter);
    const previous = this.scene;
    this.scene = this.viewer.createScene({ source, geometry, view, pinFirstLevel: true });
    this.scene.switchTo({ transitionDuration: previous ? 600 : 0 }, () => {
      if (previous) this.viewer.destroyScene(previous);
    });
    this.viewer.stopMovement();
    this.viewer.setIdleMovement(partial ? Infinity : 4000, partial ? null : this.autorotate);
    requestAnimationFrame(() => this.viewer.updateSize());
  }

  close() {
    this.el.hidden = true;
    document.body.classList.remove('pano-open');
    this.viewer?.stopMovement();
  }
}

/**
 * Turn a partial phone panorama (cylindrical projection, e.g. an iPhone "Pano")
 * into an equirectangular image Marzipano can show. The photo goes in the
 * middle; everything it does not cover is left as a flat dark fill, so nothing
 * is invented. The horizontal field of view is an ESTIMATE (phones do not
 * record it); the vertical one follows from it.
 */
export async function partialPanoramaToEquirect(img, hfovDeg, { maxWidth = 4096, fill = '#1c1e21' } = {}) {
  const W = img.naturalWidth ?? img.width, H = img.naturalHeight ?? img.height;
  const hfov = (hfovDeg * Math.PI) / 180;
  const f = W / hfov; // pixels per radian along the cylinder
  const outW = Math.min(maxWidth, 2 * Math.round(Math.PI * f));
  const outH = outW / 2;
  const scale = outW / (2 * Math.PI * f);
  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  const g = c.getContext('2d');
  g.fillStyle = fill;
  g.fillRect(0, 0, outW, outH);
  const x0 = (outW - W * scale) / 2;
  for (let r = 0; r < outH; r++) {
    const lat = (0.5 - (r + 0.5) / outH) * Math.PI;
    if (Math.abs(lat) > 1.5) continue;
    const sy = H / 2 - f * Math.tan(lat); // cylinder: height grows with tan(latitude)
    if (sy < 0 || sy > H - 1) continue;
    g.drawImage(img, 0, Math.floor(sy), W, 1, x0, r, W * scale, 1);
  }
  const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.92));
  return { url: URL.createObjectURL(blob), width: outW, hfov, vfov: 2 * Math.atan(H / 2 / f) };
}
