const STORE = 'hydrate-lens.samples.v1';

export function makeSample(view, readings) {
  const { browser, summary, areas } = readings;
  const editors = browser.groups.find(group => group.role === 'editor');
  return {
    schema: 1,
    route: view.route.id,
    round: view.id,
    profile: view.profile,
    time: Date.now(),
    width: innerWidth,
    height: innerHeight,
    sections: areas.map(area => area.id),
    confirmed: areas.filter(area => area.confirmed != null).map(area => area.id),
    fcp: browser.fcp,
    firstReady: summary.firstReady,
    paintToFirst: summary.paintToFirst,
    allRequired: summary.allRequired,
    transfer: editors?.transfer ?? 0,
    replay: summary.replay
  };
}

function isSample(item) {
  if (!item || item.schema !== 1 || typeof item.round !== 'string') return false;
  if (typeof item.route !== 'string' || typeof item.profile !== 'string') return false;
  if (!Array.isArray(item.sections) || !Array.isArray(item.confirmed)) return false;
  return Number.isFinite(item.time) && Number.isFinite(item.width)
    && Number.isFinite(item.height) && Number.isFinite(item.transfer);
}

export class SampleBook {
  constructor(storage) {
    this.storage = storage;
    this.problem = '';
  }

  read() {
    try {
      const value = JSON.parse(this.storage.getItem(STORE) ?? '[]');
      if (!Array.isArray(value) || !value.every(isSample)) throw new Error();
      this.problem = '';
      return value;
    } catch {
      this.problem = '浏览器对照存档不可读';
      return [];
    }
  }

  previous(sample) {
    return this.read().find(item => item.route === sample.route && item.round !== sample.round
      && item.sections.join('/') === sample.sections.join('/')) ?? null;
  }

  save(sample) {
    const rows = this.read();
    if (this.problem) throw new Error(this.problem);
    try {
      const items = [sample, ...rows.filter(row => row.round !== sample.round)].slice(0, 16);
      this.storage.setItem(STORE, JSON.stringify(items));
    } catch {
      throw new Error('浏览器未保存对照样本');
    }
  }
}

function difference(label, before, after, unit) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return label + ' 尚无成对读数';
  const delta = after - before;
  const sign = delta > 0 ? '+' : '';
  return label + ' ' + sign + delta.toFixed(unit === 'ms' ? 1 : 0) + ' ' + unit;
}

export function compareSamples(previous, current) {
  if (!previous) return '尚无同路线的上一次实验。';
  const parts = [
    '相对 ' + previous.round.slice(0, 8) + '（' + previous.profile + '）',
    difference('首次内容绘制', previous.fcp, current.fcp, 'ms'),
    difference('首次接管', previous.firstReady, current.firstReady, 'ms')
  ];
  if (previous.confirmed.join('/') === current.confirmed.join('/')) {
    parts.push(difference('区域包传输', previous.transfer, current.transfer, 'B'));
  } else {
    parts.push('已接管区域不同，包体差暂缺');
  }
  if (previous.width !== current.width || previous.height !== current.height) {
    parts.push('两次视口大小不同');
  }
  return parts.join(' · ');
}
