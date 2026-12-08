function measure(root, viewportHeight) {
  const bounds = root.getBoundingClientRect();
  const top = Math.max(0, bounds.top);
  const bottom = Math.min(viewportHeight, bounds.bottom);
  return { id: root.dataset.area, visible: Math.max(0, bottom - top), top: bounds.top };
}

export function chooseStop(metrics) {
  let best = null;
  for (const row of metrics) {
    if (row.visible <= 0) continue;
    if (!best || row.visible > best.visible
        || (row.visible === best.visible && Math.abs(row.top) < Math.abs(best.top))) {
      best = row;
    }
  }
  return best?.id ?? null;
}

export class RouteIndex {
  constructor(root, owners) {
    this.root = root;
    this.owners = owners;
    this.links = new Map();
    for (const link of root.querySelectorAll('a[href^="#stop-"]')) {
      this.links.set(link.hash.slice('#stop-'.length), link);
    }
    this.active = null;
    this.frame = null;
    this.queue = () => {
      if (this.frame !== null) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = null;
        this.render();
      });
    };
    this.keyMove = event => this.move(event);
  }

  start() {
    window.addEventListener('scroll', this.queue, { passive: true });
    window.addEventListener('resize', this.queue);
    this.root.addEventListener('keydown', this.keyMove);
    this.queue();
  }

  move(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const links = [...this.links.values()];
    const index = links.indexOf(event.target);
    if (index < 0) return;
    let next;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = links.length - 1;
    else if (event.key === 'ArrowLeft') next = (index + links.length - 1) % links.length;
    else next = (index + 1) % links.length;
    event.preventDefault();
    links[next].focus();
  }

  render() {
    const metrics = [...this.owners.values()].map(owner => measure(owner.root, innerHeight));
    const id = chooseStop(metrics);
    if (this.active === id) return;
    const previous = this.links.get(this.active);
    if (previous) previous.removeAttribute('aria-current');
    const current = this.links.get(id);
    if (current) current.setAttribute('aria-current', 'location');
    this.active = id;
  }

  stop() {
    window.removeEventListener('scroll', this.queue);
    window.removeEventListener('resize', this.queue);
    this.root.removeEventListener('keydown', this.keyMove);
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}
