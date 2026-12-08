function after(time, boundary) {
  return Number.isFinite(time) && Number.isFinite(boundary) && time >= boundary;
}

function latest(entries) {
  return entries.reduce((selected, entry) => !selected || selected.end < entry.end ? entry : selected, null);
}

function resourcesByEditor(files) {
  const entries = new Map();
  for (const file of files) {
    const match = /^islands\/(count|grade|check)\.js$/.exec(file.path);
    if (!match) continue;
    const kind = match[1];
    if (!entries.has(kind)) entries.set(kind, []);
    entries.get(kind).push(file);
  }
  return entries;
}

function findResource(candidates, area) {
  if (area.loading === null || area.bound === null) return null;
  const completed = candidates.filter(file => file.start <= area.bound && file.end <= area.bound);
  const overlapping = completed.filter(file => after(file.end, area.loading));
  const entry = latest(overlapping.length ? overlapping : completed);
  if (!entry) return null;
  return {
    resource: entry.path,
    start: entry.start,
    end: entry.end,
    transfer: entry.transfer,
    relation: entry.end < area.loading ? 'prior' : entry.start < area.loading ? 'shared' : 'direct',
    transferObserved: entry.transfer > 0
  };
}

function describeInput(browser, area) {
  if (area.firstInput === null) return null;
  return {
    first: area.firstInput,
    beforePaint: browser.fcp === null ? null : area.firstInput < browser.fcp,
    beforeBinding: area.bound === null ? null : area.firstInput < area.bound,
    afterCapture: browser.captureOpen === null ? null : area.firstInput >= browser.captureOpen,
    maxReplayWait: area.maxReplayWait
  };
}

function explain(area, resource) {
  if (area.error) return '未完成接管：' + area.error;
  if (area.seen === null) return '尚未在视口出现';
  if (area.loading === null) return area.visible ? '已出现，正在等候载入' : '已离开视口，尚未载入';
  if (area.bound === null) return '编辑器正在载入';
  if (area.confirmed === null) return '编辑器已绑定，等待确认';
  if (!resource) return '已接管，浏览器无此区的资源条目';
  if (resource.relation === 'prior') return '复用已完成的编辑器请求';
  if (resource.relation === 'shared') return '共用另一处已开始的编辑器请求';
  if (!resource.transferObserved) return '接管与资源记录重叠，未观察到传输字节';
  return '本轮载入编辑器后接管';
}

export function analyzeBoundaries(browser, areas) {
  const grouped = resourcesByEditor(browser.files);
  const rows = [];
  const reused = [];
  const absent = [];
  let directlyLoaded = 0;
  for (const area of areas) {
    const resource = findResource(grouped.get(area.kind) ?? [], area);
    if (resource) {
      if (resource.relation === 'direct') directlyLoaded++;
      else reused.push(area.id);
    } else if (area.bound !== null) {
      absent.push(area.id);
    }
    rows.push({
      area: area.id,
      title: area.title,
      input: describeInput(browser, area),
      resource,
      note: explain(area, resource)
    });
  }
  const afterPaint = browser.fcp === null ? null
    : areas.filter(area => after(area.confirmed, browser.fcp)).map(area => area.id);
  return {
    rows,
    reused,
    absent,
    directlyLoaded,
    afterPaint,
    provisional: browser.bufferFullEvents > 0
  };
}

export function timelineExtent(browser, areas) {
  const stamps = [browser.firstPaint, browser.fcp, browser.captureOpen];
  for (const entry of browser.files) stamps.push(entry.end);
  for (const area of areas) stamps.push(area.seen, area.loading, area.bound, area.confirmed, area.lastInput);
  return Math.max(1, ...stamps.filter(Number.isFinite));
}

function span(label, start, stop, kind) {
  return Number.isFinite(start) && Number.isFinite(stop)
    ? { label, start, stop: Math.max(start, stop), kind }
    : null;
}

export function laneSpans(area, extent) {
  return [
    span('等待请求', area.seen, area.loading ?? (area.visible ? extent : null), 'queue'),
    span('导入并绑定', area.loading, area.bound ?? (area.error ? null : extent), 'import'),
    span('重放并确认', area.bound, area.confirmed, 'replay'),
    span('第一次观察到的输入', area.firstInput, area.firstInput, 'input'),
    span('确认接管', area.confirmed, area.confirmed, 'confirm')
  ].filter(Boolean);
}
