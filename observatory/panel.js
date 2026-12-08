import { compareSamples, makeSample, SampleBook } from './samples.js';
import { TakeoverTrace } from './trace-view.js';
import { ResourceList } from './resource-list.js';
import { ActionView } from './action-view.js';
import { ExportControl } from './export.js';

function cell(tag, text) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}

function ms(value) {
  return Number.isFinite(value) ? value.toFixed(1) + ' ms' : '待观测';
}

function row(values) {
  const line = document.createElement('tr');
  for (const value of values) line.append(cell('td', value));
  return line;
}

function metric(label, value) {
  const group = document.createElement('div');
  group.append(cell('small', label), cell('strong', value));
  return group;
}

export class ExperimentPanel {
  constructor(view, sample) {
    this.view = view;
    this.sample = sample;
    this.root = document.querySelector('#experiment');
    this.metrics = this.root.querySelector('[data-metric-grid]');
    this.areas = this.root.querySelector('[data-area-metrics]');
    this.resources = new ResourceList(this.root.querySelector('[data-resources]'));
    this.note = this.root.querySelector('[data-comparison]');
    this.trace = new TakeoverTrace(this.root.querySelector('[data-trace]'));
    this.actions = new ActionView(this.root.querySelector('[data-action-evidence]'));
    new ExportControl(this.root.querySelector('[data-export-experiment]'),
      this.root.querySelector('[data-export-note]'), view, sample);
    let storage;
    try { storage = window.localStorage; } catch { storage = null; }
    this.book = new SampleBook(storage);
    this.message = '';
    this.root.addEventListener('toggle', () => this.render());
    this.root.querySelector('[data-save-sample]').addEventListener('click', () => this.save());
  }

  save() {
    const sample = makeSample(this.view, this.sample());
    try {
      this.book.save(sample);
      this.message = '本轮样本已保存。';
    } catch (error) {
      this.message = error.message;
    }
    this.render();
  }

  render() {
    if (!this.root.open) return;
    const report = this.sample();
    const { browser, summary } = report;
    const nav = browser.navigation;
    this.metrics.replaceChildren(
      metric('首字节', ms(nav?.firstByte)),
      metric('首次内容绘制', ms(browser.fcp)),
      metric('首区确认', ms(summary.firstReady)),
      metric('必巡点全部确认', ms(summary.allRequired)),
      metric('等待接管的输入', String(report.inputs.pending)),
      metric('文档隐藏时间', ms(report.documentLifecycle.totals.hidden)),
      metric('长任务（最近 128 条）', browser.supported.includes('longtask') ? String(browser.longTasks.length) : '不可用')
    );
    this.areas.replaceChildren(...report.areas.map(area => row([
      area.title,
      ms(area.seen),
      ms(area.bindMs),
      String(area.replay),
      area.error || ms(area.confirmed)
    ])));
    this.resources.render(browser);
    this.trace.render(report);
    this.actions.render(report);
    const sample = makeSample(this.view, report);
    const previous = this.book.previous(sample);
    this.note.textContent = [this.message, this.book.problem || compareSamples(previous, sample)].filter(Boolean).join(' ');
  }
}
