const milestones = ['seen', 'loading', 'bound', 'confirmed'];
const names = {
  seen: '进入视口',
  loading: '请求编辑器',
  bound: '绑定完成',
  confirmed: '交给现场'
};

function interval(start, end) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, end - start);
}

function earliest(rows, key) {
  const times = rows.map(row => row[key]).filter(Number.isFinite);
  return times.length ? Math.min(...times) : null;
}

export class HandoffTimeline {
  constructor(sections, clock = () => performance.now()) {
    this.clock = clock;
    this.areas = new Map();
    for (const area of sections) {
      this.areas.set(area.id, {
        id: area.id,
        title: area.title,
        kind: area.kind,
        required: area.required,
        seen: null,
        loading: null,
        bound: null,
        confirmed: null,
        firstInput: null,
        lastInput: null,
        replay: 0,
        live: 0,
        maxReplayWait: null,
        visible: false,
        visits: 0,
        error: null
      });
    }
  }

  mark(id, stage, stamp = this.clock()) {
    const row = this.areas.get(id);
    if (!milestones.includes(stage) || !row || !Number.isFinite(stamp)) return;
    if (row[stage] !== null) return;
    row[stage] = stamp;
    performance.mark('hl:' + id + ':' + stage, { startTime: stamp });
  }

  visibility(id, visible, stamp) {
    const row = this.areas.get(id);
    if (!row) return;
    if (!row.visible && visible) {
      row.visits++;
      this.mark(id, 'seen', stamp);
    }
    row.visible = visible;
  }

  input(item, replay, now = this.clock()) {
    const row = this.areas.get(item.area);
    if (!row) return;
    row.firstInput ??= item.at;
    row.lastInput = item.at;
    if (replay) {
      row.replay++;
      const wait = interval(item.at, now);
      row.maxReplayWait = Math.max(row.maxReplayWait ?? 0, wait ?? 0);
    } else {
      row.live++;
    }
  }

  failed(id, error) {
    this.areas.get(id).error = error.message;
  }

  rows() {
    return [...this.areas.values()].map(row => ({
      ...row,
      queueMs: interval(row.seen, row.loading),
      bindMs: interval(row.loading, row.bound),
      claimMs: interval(row.seen, row.confirmed),
      drainMs: interval(row.bound, row.confirmed)
    }));
  }

  summary(paint) {
    const rows = this.rows();
    const firstReady = earliest(rows, 'confirmed');
    const required = rows.filter(row => row.required);
    const allRequired = required.every(row => row.confirmed !== null)
      ? Math.max(...required.map(row => row.confirmed)) : null;
    const blocked = rows.filter(row => row.error).map(row => row.id);
    return {
      firstSeen: earliest(rows, 'seen'),
      firstReady,
      allRequired,
      paintToFirst: interval(paint, firstReady),
      blocked,
      replay: rows.reduce((total, row) => total + row.replay, 0),
      live: rows.reduce((total, row) => total + row.live, 0),
      seen: rows.filter(row => row.seen !== null).length,
      ready: rows.filter(row => row.confirmed !== null).length
    };
  }

  events() {
    const events = [];
    for (const row of this.areas.values()) {
      for (const name of milestones) {
        if (row[name] == null) continue;
        events.push({
          area: row.id,
          title: row.title,
          label: names[name],
          at: row[name]
        });
      }
    }
    return events.sort((a, b) => a.at - b.at);
  }
}
