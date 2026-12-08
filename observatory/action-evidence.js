const labels = {
  step: '人数增减',
  select: '选择指示',
  toggle: '清点复核',
  transfer: '跨区移交'
};

function describe(report, item) {
  const row = report.areas.find(area => area.id === item.area);
  if (!row) return '区域记录缺失';
  if (item.mode === 'replay') {
    if (row.seen === null || item.at < row.seen) return '区域可见前的输入';
    if (row.loading === null || item.at < row.loading) return '等待载入时的输入';
    if (row.bound === null || item.at < row.bound) return '载入时的输入';
    if (row.confirmed === null || item.at < row.confirmed) return '绑定至确认之间的输入';
    return '完成确认前被归入重放的输入';
  }
  return '确认后输入';
}

function totalResults(area, items) {
  return items.reduce((acc, item) => {
    if (item.area !== area.id) return acc;
    acc[item.mode]++;
    return acc;
  }, { replay: 0, live: 0 });
}

export function actionEvidence(report) {
  const items = report.inputs.recent.map(entry => ({
    ...entry,
    interval: describe(report, entry),
    label: labels[entry.verb] ?? entry.verb,
    beforePaint: report.browser.fcp === null ? null : entry.at < report.browser.fcp
  }));
  const totals = report.areas.map(area => {
    const shown = totalResults(area, items);
    return {
      area: area.id,
      title: area.title,
      retained: shown.replay + shown.live,
      replay: area.replay,
      live: area.live,
      cropped: shown.replay < area.replay || shown.live < area.live
    };
  });
  return {
    items,
    totals,
    omitted: Math.max(0, report.inputs.replay + report.inputs.live - items.length),
    pending: report.inputs.pending
  };
}
