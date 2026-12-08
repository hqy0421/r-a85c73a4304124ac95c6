import { actionEvidence } from './action-evidence.js';

function text(tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

function displayTimestamp(value) {
  return value.toFixed(1) + ' ms';
}

function inputRow(item, names) {
  const row = document.createElement('tr');
  row.append(
    text('td', String(item.serial)),
    text('td', names.get(item.area) ?? item.area),
    text('td', item.label + ' · ' + item.key),
    text('td', item.interval),
    text('td', displayTimestamp(item.at))
  );
  return row;
}

export class ActionView {
  constructor(root) {
    this.root = root;
    this.rows = root.querySelector('[data-action-rows]');
    this.note = root.querySelector('[data-action-summary]');
    this.filter = root.querySelector('select');
    this.report = null;
    this.key = '';
    this.filter.addEventListener('change', () => this.refresh());
  }

  render(report) {
    this.report = report;
    const evidence = actionEvidence(report);
    const key = JSON.stringify([evidence, this.filter.value]);
    if (this.key === key) return;
    this.key = key;
    this.paint(evidence, report);
  }

  refresh() {
    if (this.report) this.render(this.report);
  }

  paint(evidence, report) {
    const names = new Map(report.areas.map(area => [area.id, area.title]));
    const chosen = this.filter.value;
    const visible = evidence.items.filter(item => chosen === 'all' || item.area === chosen);
    const messages = [];
    if (chosen === 'all') {
      messages.push('待重放 ' + evidence.pending + ' 次');
      messages.push('显示最近 ' + evidence.items.length + ' 条已消费输入');
    } else {
      const totals = evidence.totals.find(item => item.area === chosen);
      if (totals) {
        messages.push('本区重放 ' + totals.replay + ' 次，接管后输入 ' + totals.live + ' 次');
        if (totals.cropped) messages.push('较早输入已超出当前记录容量');
      }
    }
    if (evidence.omitted && chosen === 'all') messages.push('截去较早的 ' + evidence.omitted + ' 条记录');
    if (!visible.length) messages.push('没有已消费的输入');
    this.note.textContent = messages.join(' · ');
    this.rows.replaceChildren(...visible.map(item => inputRow(item, names)));
  }
}
