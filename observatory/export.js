function label(profile) {
  return profile === 'training' ? '延时演练' : '现场速度';
}

function diagnostics(report) {
  const omissions = [];
  if (report.browser.fcp === null) omissions.push('没有首次内容绘制记录');
  if (report.browser.bufferFullEvents) omissions.push('资源时序缓冲区曾满');
  if (!report.browser.supported.includes('longtask')) omissions.push('浏览器未提供长任务');
  if (!report.browser.navigation) omissions.push('没有页面到达时序');
  const abandoned = report.areas.filter(area => area.error);
  if (abandoned.length) omissions.push('接管失败：' + abandoned.map(area => area.title).join('、'));
  if (report.inputs.pending) omissions.push('仍有 ' + report.inputs.pending + ' 次输入待重放');
  return omissions;
}

function startCondition(view, screen) {
  return {
    round: view.id,
    route: view.route.id,
    routeName: view.route.title,
    profile: view.profile,
    profileLabel: label(view.profile),
    requestedEditorDelayMs: view.settings.delay,
    concurrentEditors: view.settings.parallel,
    viewport: {
      width: screen.innerWidth,
      height: screen.innerHeight,
      scale: screen.devicePixelRatio
    }
  };
}

export function experimentRecord(view, report, screen = window) {
  const source = report.browser;
  return {
    format: 'hydratelens-experiment-v1',
    sample: startCondition(view, screen),
    scope: 'single-document',
    clock: {
      originMs: source.timeOrigin,
      fcpMs: source.fcp,
      firstPaintMs: source.firstPaint,
      captureReadyMs: source.captureOpen
    },
    traffic: {
      navigation: source.navigation,
      entries: source.files,
      totals: source.groups,
      bufferFullEvents: source.bufferFullEvents
    },
    longTasks: source.longTasks,
    documentLifecycle: report.documentLifecycle,
    takeover: {
      summary: report.summary,
      events: report.events,
      lanes: report.areas,
      provenance: report.boundaries
    },
    actions: report.inputs,
    gaps: diagnostics(report)
  };
}

export function exportName(view) {
  return 'hydrate-lens-' + view.route.id + '-' + view.id.slice(0, 8) + '.json';
}

function userFeedback(data) {
  const count = data.takeover.summary.ready;
  const common = '已导出 ' + count + ' 处接管与 ' + data.traffic.entries.length + ' 项资源记录';
  return data.gaps.length ? common + '。采样缺项：' + data.gaps.join('；') : common + '。';
}

export class ExportControl {
  constructor(button, status, view, read) {
    this.button = button;
    this.status = status;
    this.view = view;
    this.read = read;
    button.addEventListener('click', () => this.save());
  }

  save() {
    const data = experimentRecord(this.view, this.read());
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    const link = document.createElement('a');
    const object = URL.createObjectURL(blob);
    link.href = object;
    link.download = exportName(this.view);
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(object), 30000);
    this.status.textContent = userFeedback(data);
  }
}
