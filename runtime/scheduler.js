export class VisibleQueue {
  constructor(parallel, start, announce) {
    this.parallel = parallel;
    this.start = start;
    this.announce = announce;
    this.waiting = new Map();
    this.running = new Set();
    this.finished = new Set();
    this.tick = false;
    this.enabled = true;
    this.sequence = 0;
  }

  update(id, visible, distance) {
    if (this.finished.has(id) || this.running.has(id)) return;
    const previous = this.waiting.get(id);
    if (!visible) {
      if (this.waiting.delete(id)) this.announce(id, 'readable');
      return;
    }
    if (!previous) this.announce(id, 'queued');
    this.waiting.set(id, { id, distance, order: previous?.order ?? ++this.sequence });
    this.schedule();
  }

  schedule() {
    if (!this.enabled || this.tick) return;
    this.tick = true;
    queueMicrotask(() => {
      this.tick = false;
      this.pump();
    });
  }

  pump() {
    if (!this.enabled) return;
    const ready = [...this.waiting.values()].sort((a, b) => a.distance - b.distance || a.order - b.order);
    for (const item of ready) {
      if (this.running.size >= this.parallel) break;
      this.waiting.delete(item.id);
      this.running.add(item.id);
      this.announce(item.id, 'loading');
      Promise.resolve().then(() => this.start(item.id)).finally(() => {
        this.running.delete(item.id);
        this.finished.add(item.id);
        this.schedule();
      });
    }
  }

  pause() {
    this.enabled = false;
  }

  resume() {
    this.enabled = true;
    this.schedule();
  }
}
