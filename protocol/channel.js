import { revisionVector } from './contract.js';

async function post(url, body) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error('未能连接本机服务，已保留待同步读数');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? '本机服务未接收读数');
  return result;
}

export class RoundChannel {
  constructor(view, notify, send = post) {
    this.url = '/api/round/' + view.id;
    this.last = revisionVector(view.records);
    this.notify = notify;
    this.send = send;
    this.pending = new Map();
    this.busy = null;
    this.problem = '';
    this.closed = Boolean(view.receipt);
  }

  stage(area, snapshot) {
    if (this.closed || this.last[area] >= snapshot.revision) return;
    const queued = this.pending.get(area);
    if (queued && queued.revision >= snapshot.revision) return;
    this.pending.set(area, structuredClone(snapshot));
    this.notify();
    if (!this.problem) this.flush();
  }

  flush() {
    if (this.busy) return this.busy;
    this.problem = '';
    this.busy = Promise.resolve().then(() => this.deliver()).finally(() => {
      this.busy = null;
      this.notify();
      if (!this.problem && this.pending.size) this.flush();
    });
    this.notify();
    return this.busy;
  }

  async deliver() {
    while (this.pending.size) {
      const [area, snapshot] = this.pending.entries().next().value;
      try {
        const ack = await this.send(this.url + '/area/' + area, snapshot);
        if (ack.area !== area || ack.revision !== snapshot.revision) {
          throw new Error('区域回执与本次同步不符');
        }
        this.last[area] = ack.revision;
        if (this.pending.get(area) === snapshot) this.pending.delete(area);
        this.notify();
      } catch (error) {
        this.problem = error.message;
        return;
      }
    }
  }

  settled(records) {
    if (this.problem || this.pending.size || this.busy) return false;
    return Object.entries(records).every(([id, record]) => this.last[id] === record.revision);
  }

  async handoff(records) {
    if (!this.settled(records)) throw new Error('请等待现场读数同步');
    const receipt = await this.send(this.url + '/handoff', { revisions: revisionVector(records) });
    this.closed = true;
    return receipt;
  }

  status() {
    if (this.problem) return this.problem;
    if (this.pending.size) return '正在同步 ' + this.pending.size + ' 处读数';
    if (this.closed) return '已封存';
    return '读数已同步';
  }
}
