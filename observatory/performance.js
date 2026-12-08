function localResources(entries, origin) {
  const files = [];
  for (const entry of entries) {
    const url = new URL(entry.name, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/assets/')) continue;
    const path = url.pathname.split('/').slice(3).join('/');
    const role = path.startsWith('islands/') ? 'editor'
      : path.endsWith('.css') ? 'style'
      : path === 'replay/early.js' ? 'capture' : 'bootstrap';
    files.push({
      path,
      query: url.search,
      role,
      initiator: entry.initiatorType,
      start: entry.startTime,
      end: entry.responseEnd,
      duration: entry.duration,
      transfer: entry.transferSize,
      encoded: entry.encodedBodySize,
      decoded: entry.decodedBodySize,
      protocol: entry.nextHopProtocol
    });
  }
  return files.sort((a, b) => a.start - b.start);
}

function navigation(perf) {
  const entry = perf.getEntriesByType('navigation')[0];
  if (!entry) return null;
  return {
    type: entry.type,
    firstByte: entry.responseStart,
    received: entry.responseEnd,
    domInteractive: entry.domInteractive || null,
    domReady: entry.domContentLoadedEventEnd || null,
    load: entry.loadEventEnd || null,
    transfer: entry.transferSize,
    encoded: entry.encodedBodySize
  };
}

export function groupResources(files) {
  const groups = new Map();
  for (const file of files) {
    if (!groups.has(file.role)) {
      groups.set(file.role, { role: file.role, count: 0, transfer: 0, encoded: 0, first: null, end: null });
    }
    const group = groups.get(file.role);
    group.count++;
    group.transfer += file.transfer;
    group.encoded += file.encoded;
    group.first = Math.min(group.first ?? file.start, file.start);
    group.end = Math.max(group.end ?? file.end, file.end);
  }
  return [...groups.values()];
}

export class BrowserMeasurement {
  constructor(perf, host, changed) {
    this.perf = perf;
    this.host = host;
    this.changed = changed;
    this.observers = [];
    this.longTasks = [];
    this.dropped = 0;
    this.supported = [];
    this.onBufferFull = () => {
      this.dropped++;
      this.changed();
    };
  }

  observe() {
    this.perf.setResourceTimingBufferSize(512);
    this.perf.addEventListener('resourcetimingbufferfull', this.onBufferFull);
    if (typeof PerformanceObserver === 'undefined') return;
    const supported = PerformanceObserver.supportedEntryTypes;
    for (const type of ['paint', 'resource', 'longtask']) {
      if (!supported.includes(type)) continue;
      const observer = new PerformanceObserver(list => {
        if (type === 'longtask') {
          for (const task of list.getEntries()) {
            this.longTasks.push({ start: task.startTime, duration: task.duration });
          }
          this.longTasks = this.longTasks.slice(-128);
        }
        this.changed();
      });
      observer.observe({ type, buffered: true });
      this.supported.push(type);
      this.observers.push(observer);
    }
  }

  snapshot() {
    const paint = this.perf.getEntriesByName('first-contentful-paint', 'paint')[0];
    const first = this.perf.getEntriesByName('first-paint', 'paint')[0];
    const capture = this.perf.getEntriesByName('hl:capture-open', 'mark')[0];
    const files = localResources(this.perf.getEntriesByType('resource'), this.host);
    return {
      timeOrigin: this.perf.timeOrigin,
      fcp: paint?.startTime ?? null,
      firstPaint: first?.startTime ?? null,
      captureOpen: capture?.startTime ?? null,
      navigation: navigation(this.perf),
      files,
      groups: groupResources(files),
      longTasks: this.longTasks.map(task => ({ ...task })),
      supported: [...this.supported],
      bufferFullEvents: this.dropped
    };
  }

  close() {
    for (const observer of this.observers) observer.disconnect();
    this.perf.removeEventListener('resourcetimingbufferfull', this.onBufferFull);
    this.observers.length = 0;
  }
}
