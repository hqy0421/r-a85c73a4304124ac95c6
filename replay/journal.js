export class InputJournal {
  constructor(areas) {
    this.queues = new Map(areas.map(area => [area.id, []]));
    this.lastSerial = 0;
    this.results = [];
    this.totals = { replay: 0, live: 0 };
  }

  append(input) {
    const queue = this.queues.get(input.area);
    if (!queue || !Number.isSafeInteger(input.serial) || input.serial <= this.lastSerial) {
      return false;
    }
    this.lastSerial = input.serial;
    queue.push({ ...input });
    return true;
  }

  drain(id, mode, consume) {
    const queue = this.queues.get(id);
    if (!queue) throw new Error('无法投递未知区域');
    let count = 0;
    while (queue.length) {
      const item = queue[0];
      consume(item);
      queue.shift();
      this.totals[mode]++;
      this.results.push({
        area: id,
        serial: item.serial,
        at: item.at,
        verb: item.verb,
        key: item.key,
        mode
      });
      if (this.results.length > 96) this.results.shift();
      count++;
    }
    return count;
  }

  count(id) {
    return this.queues.get(id)?.length ?? 0;
  }

  totalPending() {
    let total = 0;
    for (const queue of this.queues.values()) total += queue.length;
    return total;
  }

  report() {
    return {
      replay: this.totals.replay,
      live: this.totals.live,
      pending: this.totalPending(),
      recent: this.results.map(item => ({ ...item }))
    };
  }
}
