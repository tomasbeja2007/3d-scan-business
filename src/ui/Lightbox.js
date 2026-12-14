// Simple full-screen photo viewer for the room gallery.
export class Lightbox {
  constructor(el) {
    this.el = el;
    this.img = el.querySelector('.lightbox-img');
    this.caption = el.querySelector('.lightbox-caption');
    this.items = [];
    this.index = 0;
    el.querySelector('.lightbox-close').addEventListener('click', () => this.close());
    el.querySelector('.lightbox-prev').addEventListener('click', () => this.go(-1));
    el.querySelector('.lightbox-next').addEventListener('click', () => this.go(1));
    el.addEventListener('click', (e) => {
      if (e.target === el) this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (this.el.hidden) return;
      if (e.key === 'Escape') this.close();
      if (e.key === 'ArrowLeft') this.go(-1);
      if (e.key === 'ArrowRight') this.go(1);
    });
    let x0 = null;
    el.addEventListener('touchstart', (e) => (x0 = e.touches[0].clientX), { passive: true });
    el.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 50) this.go(dx < 0 ? 1 : -1);
      x0 = null;
    });
  }

  open(items, index = 0) {
    this.items = items;
    this.index = index;
    this.el.hidden = false;
    this.show();
  }

  go(step) {
    if (!this.items.length) return;
    this.index = (this.index + step + this.items.length) % this.items.length;
    this.show();
  }

  show() {
    const item = this.items[this.index];
    this.img.src = item.url;
    this.img.alt = item.name;
    this.caption.textContent = `${item.name} · ${this.index + 1} / ${this.items.length}`;
    this.el.querySelector('.lightbox-prev').hidden = this.el.querySelector('.lightbox-next').hidden = this.items.length < 2;
  }

  close() {
    this.el.hidden = true;
    this.img.removeAttribute('src');
  }
}
