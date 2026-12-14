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
   * @param {boolean} o.placeholder  true when the image is a render of temporary geometry
   * @param {number} o.yaw        initial yaw in radians (0 = image centre)
   */
  open({ url, title, placeholder = false, yaw = 0, width = 4096 }) {
    this.el.hidden = false;
    document.body.classList.add('pano-open');
    this.titleEl.textContent = title;
    this.bannerEl.hidden = !placeholder;
    if (!this.viewer) {
      this.viewer = new Marzipano.Viewer(this.stage, { controls: { mouseViewMode: 'drag' } });
    }
    const source = Marzipano.ImageUrlSource.fromString(url);
    const geometry = new Marzipano.EquirectGeometry([{ width }]);
    const limiter = Marzipano.RectilinearView.limit.traditional(width, (115 * Math.PI) / 180);
    const view = new Marzipano.RectilinearView({ yaw, pitch: 0.05, fov: (95 * Math.PI) / 180 }, limiter);
    const previous = this.scene;
    this.scene = this.viewer.createScene({ source, geometry, view, pinFirstLevel: true });
    this.scene.switchTo({ transitionDuration: previous ? 600 : 0 }, () => {
      if (previous) this.viewer.destroyScene(previous);
    });
    this.viewer.setIdleMovement(4000, this.autorotate);
    requestAnimationFrame(() => this.viewer.updateSize());
  }

  close() {
    this.el.hidden = true;
    document.body.classList.remove('pano-open');
    this.viewer?.stopMovement();
  }
}
