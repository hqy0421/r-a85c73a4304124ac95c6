export class ViewportWatch {
  constructor(owners, change) {
    this.owners = owners;
    this.change = change;
    this.observer = null;
    this.fallback = null;
    this.frame = null;
  }

  start() {
    if ('IntersectionObserver' in window) {
      this.observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const id = entry.target.dataset.area;
          if (!this.owners.has(id)) continue;
          this.change(id, entry.isIntersecting && entry.intersectionRatio > 0,
            Math.abs(entry.boundingClientRect.top), entry.time);
        }
      }, { rootMargin: '0px', threshold: [0, 0.001] });
      for (const owner of this.owners.values()) this.observer.observe(owner.root);
      return;
    }
    const measure = () => {
      this.frame = null;
      for (const [id, owner] of this.owners) {
        const box = owner.root.getBoundingClientRect();
        const visible = box.bottom > 0 && box.top < innerHeight && box.width > 0;
        this.change(id, visible, Math.abs(box.top), performance.now());
      }
    };
    this.fallback = () => {
      if (this.frame == null) this.frame = requestAnimationFrame(measure);
    };
    window.addEventListener('scroll', this.fallback, { passive: true });
    window.addEventListener('resize', this.fallback);
    measure();
  }

  stop() {
    this.observer?.disconnect();
    if (this.fallback) {
      window.removeEventListener('scroll', this.fallback);
      window.removeEventListener('resize', this.fallback);
    }
    if (this.frame != null) cancelAnimationFrame(this.frame);
  }
}
