import { progressLabel } from '../model/route-progress.js';

const phases = {
  readable: 'SSR',
  queued: '等待载入',
  loading: '载入中',
  binding: '重放输入',
  live: '已接管',
  failed: '未接管'
};

function readingRow(item) {
  const row = document.createElement('li');
  row.dataset.phase = item.phase;
  const headline = document.createElement('strong');
  headline.textContent = item.room + ' · ' + item.title;
  const detail = document.createElement('span');
  detail.textContent = item.now + ' · ' + phases[item.phase];
  if (item.changed) detail.append('，初始 ' + item.from);
  if (item.pending) detail.append(' · ' + item.pending + ' 次待重放');
  row.append(headline, detail);
  return row;
}

export class ProgressView {
  constructor(root) {
    this.root = root;
    this.progress = root.querySelector('progress');
    this.label = root.querySelector('[data-progress-label]');
    this.rows = root.querySelector('[data-progress-rows]');
    this.signature = '';
  }

  render(view) {
    this.progress.max = view.required;
    this.progress.value = view.ready;
    this.label.textContent = progressLabel(view);
    const signature = JSON.stringify(view.readings);
    if (this.signature === signature) return;
    this.signature = signature;
    this.rows.replaceChildren(...view.readings.map(readingRow));
  }
}
