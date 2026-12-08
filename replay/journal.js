export class InputJournal {
  constructor(areas) {
    this.queues = new Map(areas.map(area => [area.id, []]));
    this.transfers = [];
    this.lastSerial = 0;
    this.results = [];
    this.totals = { replay: 0, live: 0 };
  }

  append(input) {
    const knownArea = this.queues.has(input.area);
    if (!knownArea || !Number.isSafeInteger(input.serial) || input.serial <= this.lastSerial) {
      return false;
    }
    this.lastSerial = input.serial;
    if (input.verb === 'transfer') {
      if (!this.queues.has(input.target)) return false;
      this.transfers.push({ ...input });
    } else {
      this.queues.get(input.area).push({ ...input });
    }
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
        target: null,
        mode
      });
      if (this.results.length > 96) this.results.shift();
      count++;
    }
    return count;
  }

  // 移交是跨两区的一次派工：只有来源与目标都完成接管时才可整体重放。
  // canTake 为 false 的条目继续等待；已可处理但 consume 失败（来源无人/目标已满）
  // 的条目同样出队丢弃，避免在后续每次泵送时反复失败。
  drainTransfers(canTake, consume, mode) {
    let count = 0;
    let index = 0;
    while (index < this.transfers.length) {
      const item = this.transfers[index];
      if (!canTake(item)) {
        index++;
        continue;
      }
      this.transfers.splice(index, 1);
      consume(item);
      this.totals[mode]++;
      this.results.push({
        area: item.area,
        serial: item.serial,
        at: item.at,
        verb: item.verb,
        key: item.key,
        target: item.target,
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

  pendingTransfers() {
    return this.transfers.length;
  }

  pendingTransfersFor(id) {
    return this.transfers.filter(item => item.area === id || item.target === id).length;
  }

  totalPending() {
    let total = this.transfers.length;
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
