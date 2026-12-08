import { laneSpans, timelineExtent } from './boundaries.js';

function element(tag, name, text) {
  const node = document.createElement(tag);
  if (name) node.className = name;
  if (text) node.textContent = text;
  return node;
}

function time(value) {
  return value.toFixed(1) + ' ms';
}

function intervalText(span) {
  if (span.start === span.stop) return span.label + ' ' + time(span.start);
  return span.label + ' ' + time(span.start) + ' 至 ' + time(span.stop);
}

function segment(span, extent) {
  const part = element('span', 'trace-part trace-' + span.kind);
  part.style.left = (100 * span.start / extent) + '%';
  part.style.width = (100 * (span.stop - span.start) / extent) + '%';
  part.title = intervalText(span);
  return part;
}

function trackLabel(area, attribution) {
  const details = element('span', 'trace-description', attribution.note);
  if (attribution.resource) {
    const bytes = attribution.resource.transfer;
    details.append(document.createTextNode(bytes ? ' · ' + bytes + ' B' : ' · 未记录传输字节'));
  }
  if (area.maxReplayWait !== null) {
    details.append(document.createTextNode(' · 最长重放等待 ' + time(area.maxReplayWait)));
  }
  return details;
}

export class TakeoverTrace {
  constructor(root) {
    this.root = root;
    this.lastKey = '';
  }

  render(report) {
    const { browser, areas, boundaries } = report;
    const key = JSON.stringify([
      browser.fcp, browser.captureOpen, browser.bufferFullEvents,
      areas.map(area => [area.visible, area.seen, area.loading, area.bound, area.confirmed,
        area.firstInput, area.lastInput, area.maxReplayWait, area.error]),
      boundaries.rows.map(row => row.resource)
    ]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    const extent = timelineExtent(browser, areas);
    const axis = element('p', 'trace-axis');
    const axisText = ['开始 0 ms'];
    if (Number.isFinite(browser.fcp)) axisText.push('首次内容绘制 ' + time(browser.fcp));
    axisText.push('当前观测跨度 ' + time(extent));
    axis.textContent = axisText.join(' · ');
    const list = element('ol', 'trace-lanes');
    areas.forEach((area, index) => {
      const item = element('li', 'trace-lane');
      const rail = element('div', 'trace-rail');
      rail.setAttribute('aria-hidden', 'true');
      const spans = laneSpans(area, extent);
      if (Number.isFinite(browser.fcp)) {
        rail.append(segment({ start: browser.fcp, stop: browser.fcp, kind: 'paint', label: '首次内容绘制' }, extent));
      }
      for (const entry of spans) rail.append(segment(entry, extent));
      const text = element('p', 'trace-clock',
        spans.map(intervalText).join(' · ') || '等待本区进入视口');
      item.append(element('strong', '', area.title), rail, text, trackLabel(area, boundaries.rows[index]));
      list.append(item);
    });
    this.root.replaceChildren(axis, list);
    if (boundaries.provisional) this.root.append(element('p', 'detail', '资源缓冲区曾满，接管记录仍可用。'));
  }
}
