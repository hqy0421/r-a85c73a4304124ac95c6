import { dispatchSummary } from '../model/dispatch.js';
import { documentPage, escapeText, timeLabel } from './markup.js';

function teamCard(group) {
  const items = group.lines.map(line => `<li class="ticket" data-severity="${line.level}">
    <div class="section-meta"><span>${escapeText(line.room)}</span><strong>${escapeText(line.priority)}</strong></div>
    <h3>${escapeText(line.title)}</h3>
    <strong class="ticket-reading">${escapeText(line.reading)}</strong>
    <p>${escapeText(line.instruction)}</p>
  </li>`);
  return `<section class="team-card">
    <h2>${escapeText(group.team)}</h2>
    <p>${escapeText(group.guidance)}</p>
    <ul class="tickets">${items.join('')}</ul>
  </section>`;
}

function excludedAreas(areas) {
  if (!areas.length) return '';
  const list = areas.map(area => '<li>' + escapeText(area.room) + ' · ' + escapeText(area.title) + '</li>');
  return `<section class="receipt-meta">
    <h2>本轮未收录的附加点</h2>
    <ul>${list.join('')}</ul>
  </section>`;
}

function receiptFactors(receipt) {
  const followup = receipt.dispatch.duties.filter(item => item.level > 0).length;
  return `<dl class="receipt-factors">
    <div><dt>常规巡视</dt><dd>${receipt.dispatch.reviewed - followup} 处</dd></div>
    <div><dt>需后续处置</dt><dd>${followup} 处</dd></div>
    <div><dt>合计人数</dt><dd>${receipt.dispatch.occupants} 人</dd></div>
  </dl>`;
}

function traceHistory(history) {
  if (!history?.rows.length) return '';
  const rows = history.rows.map(entry => `<tr>
    <td>${entry.serial}</td><td>${timeLabel(entry.at)}</td>
    <td>${escapeText(entry.description)}</td><td>${entry.revision ?? '封存'}</td>
  </tr>`);
  return `<details class="receipt-history">
    <summary>查看服务端确认记录</summary>
    ${history.cropped ? '<p>仅显示服务端最近保留的确认。</p>' : ''}
    <div class="table-wrap"><table>
      <thead><tr><th>次序</th><th>本地时间</th><th>核对事项</th><th>区域版本</th></tr></thead>
      <tbody>${rows.join('')}</tbody>
    </table></div>
  </details>`;
}

export function receiptPage(receipt, assets, history) {
  const groups = receipt.groups.map(teamCard);
  return documentPage({
    title: receipt.number,
    assets,
    content: `<main id="main" class="receipt">
      <p class="section-meta">${escapeText(receipt.number)} · ${timeLabel(receipt.at)}</p>
      <h1>${escapeText(receipt.title)} · 已交班</h1>
      <p class="intro">${escapeText(dispatchSummary(receipt.dispatch))}</p>
      ${receiptFactors(receipt)}
      <nav class="receipt-links" aria-label="回执操作">
        <a class="back" href="/round/${receipt.id}/duties.txt">下载派工清单</a>
        <a class="back" href="/">返回路线首页</a>
      </nav>
      <div class="receipt-groups">${groups.join('')}</div>
      ${excludedAreas(receipt.skipped)}
      ${traceHistory(history)}
    </main>`
  });
}
