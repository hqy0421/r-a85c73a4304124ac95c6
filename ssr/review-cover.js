import { escapeText } from './markup.js';
import { formatReading } from '../model/readings.js';

const GUIDE = {
  count: '接管后以现场计数安排常规引导或分流。',
  grade: '接管后按指示卡等级安排复读或暂停开放。',
  check: '接管后把未核对项目交给通道值守人员。'
};

export function routePreview(route) {
  const rows = route.sections.map(area => `<li>
    <span>${escapeText(area.room)} · ${escapeText(area.title)}</span>
    <small>${area.required ? '必巡' : '附加'} · ${escapeText(formatReading(area, area.initial))}</small>
  </li>`);
  return `<details class="route-preview"><summary>查看区域与 SSR 初读数</summary>
    <ol>${rows.join('')}</ol>
  </details>`;
}

function groupAreas(view, required) {
  return view.route.sections.filter(area => area.required === required).map(area => {
    const previous = formatReading(area, view.records[area.id].value);
    const note = view.records[area.id].confirmed ? '服务端已保存的读数' : '本轮尚未确认的初读数';
    return `<li>
      <a href="#stop-${area.id}">${escapeText(area.title)}</a>
      <span>${escapeText(previous)} · ${note}</span>
      <small>${GUIDE[area.kind]}</small>
    </li>`;
  });
}

export function briefing(view) {
  const required = groupAreas(view, true);
  const optional = groupAreas(view, false);
  const extra = optional.length
    ? '<h3>附加巡检</h3><ul>' + optional.join('') + '</ul>' : '';
  return `<details class="briefing">
    <summary>交班所需的巡检与起始读数</summary>
    <h3>必巡区域</h3>
    <ul>${required.join('')}</ul>
    ${extra}
  </details>`;
}
