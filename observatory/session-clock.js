function clockRow(interval, now) {
  const end = interval.end ?? now;
  return {
    start: interval.start,
    end: interval.end,
    duration: Math.max(0, end - interval.start),
    state: interval.state
  };
}

function reason(documentHidden) {
  return documentHidden ? 'hidden' : 'visible';
}

export class SessionClock {
  constructor(browserWindow, documentNode, clock = () => performance.now()) {
    this.window = browserWindow;
    this.document = documentNode;
    this.clock = clock;
    this.entries = [];
    this.onVisibility = () => this.transition(reason(this.document.hidden));
    this.onHide = event => this.transition(event.persisted ? 'frozen' : 'closed');
    this.onShow = event => {
      if (event.persisted) this.transition(reason(this.document.hidden));
    };
  }

  observe() {
    this.transition(reason(this.document.hidden));
    this.document.addEventListener('visibilitychange', this.onVisibility);
    this.window.addEventListener('pagehide', this.onHide);
    this.window.addEventListener('pageshow', this.onShow);
  }

  transition(state) {
    const previous = this.entries.at(-1);
    if (previous?.state === state) return;
    const now = this.clock();
    if (previous) previous.end = now;
    this.entries.push({ start: now, end: null, state });
  }

  report() {
    const now = this.clock();
    const intervals = this.entries.map(item => clockRow(item, now));
    const totals = { visible: 0, hidden: 0, frozen: 0, closed: 0 };
    for (const item of intervals) totals[item.state] += item.duration;
    return { intervals, totals };
  }

  stop() {
    this.transition('closed');
    this.document.removeEventListener('visibilitychange', this.onVisibility);
    this.window.removeEventListener('pagehide', this.onHide);
    this.window.removeEventListener('pageshow', this.onShow);
  }
}
