import { attributes, escapeText } from './markup.js';
import { formatReading } from '../model/readings.js';

function actionButton(verb, key, label, extra = {}) {
  const attrs = attributes({
    type: 'button',
    'data-verb': verb,
    'data-key': key,
    ...extra
  });
  return '<button ' + attrs + '>' + escapeText(label) + '</button>';
}

function countControls(area, value, target) {
  const decrement = actionButton('step', 'down', '−1', { 'aria-label': area.title + ' 减一' });
  const increment = actionButton('step', 'up', '+1', { 'aria-label': area.title + ' 加一' });
  const transfer = target
    ? actionButton('transfer', 'out', '移交一人 → ' + target.title, {
        'aria-label': '从' + area.title + '移交一人至' + target.title,
        'data-target': target.id
      })
    : '';
  return `<div class="actions count-actions">${decrement}${increment}${transfer}</div>
    <p class="detail" data-description>达到 ${area.threshold} ${escapeText(area.unit)} 时安排分流。</p>
    <meter data-meter min="0" max="${area.max}" value="${value}"></meter>`;
}

function gradeControls(area, value) {
  const buttons = area.choices.map(choice => actionButton('select', choice.id, choice.label, {
    'aria-pressed': String(choice.id === value),
    'data-level': choice.level
  }));
  return `<div class="actions choices">${buttons.join('')}</div>
    <p data-description class="detail">按现场指示卡选择一个等级。</p>`;
}

function checkControls(area, value) {
  const buttons = area.choices.map(choice => actionButton('toggle', choice.id, choice.label, {
    'aria-pressed': String(value.includes(choice.id))
  }));
  return `<div class="actions choices">${buttons.join('')}</div>
    <p data-description class="detail">再次点选可取消该项核对。</p>
    <progress data-progress max="${area.choices.length}" value="${value.length}"></progress>`;
}

export function sectionCard(area, record, index, sealed, target = null) {
  let controls;
  if (area.kind === 'count') controls = countControls(area, record.value, target);
  else if (area.kind === 'grade') controls = gradeControls(area, record.value);
  else controls = checkControls(area, record.value);
  const label = 'title-' + area.id;
  const number = String(index + 1).padStart(2, '0');
  return `<section id="stop-${area.id}" data-area="${area.id}" class="stop" aria-labelledby="${label}">
  <div class="section-meta">
    <span>${number} / ${escapeText(area.room)}</span>
    <span>${area.required ? '必巡点' : '附加点'}</span>
  </div>
  <h2 id="${label}">${escapeText(area.title)}</h2>
  <p>${escapeText(area.note)}</p>
  <div class="readout" data-reading>${escapeText(formatReading(area, record.value))}</div>
  <fieldset ${sealed ? 'disabled' : ''}>
    <legend>现场记录</legend>
    ${controls}
  </fieldset>
  <footer class="stop-foot">
    <span data-phase>${sealed ? '已交班' : '服务端视图'}</span>
    <span data-activity>已操作 ${record.actions} 次</span>
  </footer>
</section>`;
}

export function stopLinks(route, records) {
  const links = route.sections.map((area, index) => {
    const state = records[area.id].confirmed ? '已确认' : '待接管';
    return `<li><a href="#stop-${area.id}"><span>${index + 1}. ${escapeText(area.room)}</span>
      <small data-link-state="${area.id}">${state}</small></a></li>`;
  });
  return '<nav class="stop-index" aria-label="巡检区域"><ul>' + links.join('') + '</ul></nav>';
}
