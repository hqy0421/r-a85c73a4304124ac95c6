import { buildDispatch, dispatchSummary } from '../model/dispatch.js';
import { PROFILES } from '../protocol/session.js';
import { documentPage, escapeText, seedScript } from './markup.js';
import { sectionCard, stopLinks } from './sections.js';
import { briefing, routePreview } from './review-cover.js';

export function routeHome(catalog, assets) {
  const cards = catalog.listing().map(route => {
    const options = Object.entries(PROFILES).map(([key, profile]) =>
      '<option value="' + key + '">' + escapeText(profile.label) + '</option>'
    );
    return `<article class="route-card">
      <div class="section-meta">${route.stops} 个区域 · ${route.required} 处必巡</div>
      <h2>${escapeText(route.title)}</h2>
      <p>${escapeText(route.subtitle)}</p>
      ${routePreview(catalog.open(route.id))}
      <form action="/begin" method="get">
        <input type="hidden" name="route" value="${route.id}">
        <label>接管条件 <select name="profile">${options.join('')}</select></label>
        <button class="primary">开始巡检</button>
      </form>
    </article>`;
  });
  return documentPage({
    title: '巡检路线',
    assets,
    content: `<main id="main" class="home">
      <h1>开馆前的现场交接</h1>
      <p class="intro">选择一条路线，沿现场巡检点记录开放条件。每个点的上次读数随页面到达。</p>
      <div class="routes">${cards.join('')}</div>
    </main>`
  });
}

function actionPanel(route) {
  const options = route.sections.map(area =>
    '<option value="' + area.id + '">' + escapeText(area.title) + '</option>');
  return `<details data-action-evidence class="action-evidence">
    <summary>已接管操作的来源</summary>
    <label>区域 <select><option value="all">全部</option>${options.join('')}</select></label>
    <p data-action-summary></p>
    <div class="table-wrap"><table>
      <thead><tr><th>序号</th><th>区域</th><th>操作</th><th>接管阶段</th><th>输入时刻</th></tr></thead>
      <tbody data-action-rows></tbody>
    </table></div>
  </details>`;
}

function experimentPanel(route) {
  return `<details id="experiment" class="experiment">
    <summary>接管实验记录</summary>
    <div class="metrics" data-metric-grid></div>
    <h3>区域接管</h3>
    <div class="table-wrap"><table>
      <thead><tr><th>区域</th><th>可见</th><th>请求至绑定</th><th>重放</th><th>确认</th></tr></thead>
      <tbody data-area-metrics></tbody>
    </table></div>
    <h3>编辑器资源</h3>
    <div data-resources></div>
    <h3>内容绘制与接管的先后</h3>
    <div data-trace></div>
    ${actionPanel(route)}
    <button type="button" data-save-sample>保存本次对照样本</button>
    <button type="button" data-export-experiment>下载本次观测</button>
    <p data-export-note role="status"></p>
    <p data-comparison role="status"></p>
  </details>`;
}

function dispatchPanel(view) {
  const dispatch = buildDispatch(view.route, view.records);
  const required = view.route.sections.filter(area => area.required).length;
  return `<aside class="desk" aria-label="交班复核">
    <h2>交班复核</h2>
    <p data-summary>${escapeText(dispatchSummary(dispatch))}</p>
    <details data-round-progress class="round-progress">
      <summary>各区接管进度</summary>
      <p data-progress-label>必巡点 ${required} 处</p>
      <progress max="${required}" value="0"></progress>
      <ul data-progress-rows></ul>
    </details>
    <ul data-duties class="duties"></ul>
    <p data-wire role="status">等待浏览器接管</p>
    <button type="button" data-next>前往待巡点</button>
    <button type="button" data-sync hidden>重试同步</button>
    <button type="button" data-submit class="primary" disabled>确认交班</button>
    <p data-result aria-live="polite"></p>
    <details data-sync-inspector class="sync-inspector">
      <summary>核对本页与服务端读数</summary>
      <button type="button">读取同步状态</button>
      <p data-inspection-status role="status"></p>
      <ul data-inspection-rows></ul>
      <a data-open-saved hidden href="/round/${view.id}">打开服务端保存页</a>
    </details>
    ${experimentPanel(view.route)}
  </aside>`;
}

export function roundPage(view, assets) {
  const byId = new Map(view.route.sections.map(area => [area.id, area]));
  const cards = view.route.sections.map((area, index) =>
    sectionCard(area, view.records[area.id], index, false,
      area.transferTo ? byId.get(area.transferTo) : null));
  return documentPage({
    title: view.route.title,
    assets,
    content: `<main id="main" class="round">
      <div class="round-head">
        <p class="section-meta">巡检单 ${escapeText(view.id.slice(0, 8))} · ${view.settings.label}</p>
        <h1>${escapeText(view.route.title)}</h1>
        <p>${escapeText(view.route.subtitle)}</p>
      </div>
      ${stopLinks(view.route, view.records)}
      ${briefing(view)}
      <noscript>可阅读各区记录。请启用 JavaScript 进行现场录入与交班。</noscript>
      <div class="workspace"><div class="stops">${cards.join('')}</div>${dispatchPanel(view)}</div>
    </main>`,
    scripts: seedScript(view) +
      '<script src="' + assets + '/replay/early.js"></script>' +
      '<script type="module" src="' + assets + '/runtime/start.js"></script>'
  });
}

