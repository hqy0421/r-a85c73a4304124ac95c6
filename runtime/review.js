import { buildDispatch, dispatchSummary, nextRequired } from '../model/dispatch.js';

export function reviewRound(route, owners, journal, channel) {
  const records = {};
  const unread = [];
  const loading = [];
  const failed = [];
  for (const area of route.sections) {
    const owner = owners.get(area.id);
    records[area.id] = owner.snapshot();
    if (area.required && owner.phase !== 'live') unread.push(area.id);
    if (owner.phase === 'failed') failed.push(area.id);
    if (['queued', 'loading', 'binding'].includes(owner.phase)) loading.push(area.id);
  }
  const dispatch = buildDispatch(route, records);
  const pending = journal.totalPending();
  const synced = channel.settled(records);
  const issues = [];
  if (failed.length) issues.push('区域接管中止');
  if (pending) issues.push('仍有 ' + pending + ' 次操作待重放');
  if (unread.length) issues.push('待接管必巡点 ' + unread.length + ' 处');
  if (loading.length) issues.push('正在接管 ' + loading.length + ' 处');
  if (!synced) issues.push(channel.status());
  const missing = nextRequired(route, records);
  return {
    records,
    dispatch,
    issues,
    failed,
    pending,
    synced,
    next: missing?.id ?? unread[0] ?? null,
    summary: dispatchSummary(dispatch),
    ready: dispatch.ready && !issues.length && !channel.closed
  };
}

function dutyLine(duty) {
  const item = document.createElement('li');
  const title = document.createElement('strong');
  const detail = document.createElement('span');
  title.textContent = duty.room + ' · ' + duty.team;
  detail.textContent = duty.instruction;
  item.dataset.severity = String(duty.level);
  item.append(title, detail);
  return item;
}

export class ReviewDesk {
  constructor(onNext, onSync, onSubmit) {
    this.root = document.querySelector('.desk');
    this.summary = this.root.querySelector('[data-summary]');
    this.duties = this.root.querySelector('[data-duties]');
    this.wire = this.root.querySelector('[data-wire]');
    this.result = this.root.querySelector('[data-result]');
    this.next = this.root.querySelector('[data-next]');
    this.sync = this.root.querySelector('[data-sync]');
    this.submit = this.root.querySelector('[data-submit]');
    this.next.addEventListener('click', onNext);
    this.sync.addEventListener('click', onSync);
    this.submit.addEventListener('click', onSubmit);
    this.links = [...document.querySelectorAll('[data-link-state]')];
    this.fingerprint = '';
  }

  render(review, owners, channel, locking) {
    this.summary.textContent = review.summary;
    this.wire.textContent = review.issues.join(' · ') || channel.status();
    this.next.disabled = locking || !review.next;
    this.sync.hidden = !channel.problem;
    this.sync.disabled = locking;
    this.submit.disabled = locking || !review.ready;
    this.submit.textContent = locking ? '正在封存…' : '确认交班';
    const signature = JSON.stringify(review.dispatch.duties);
    if (signature !== this.fingerprint) {
      this.duties.replaceChildren(...review.dispatch.duties.map(dutyLine));
      this.fingerprint = signature;
    }
    for (const link of this.links) {
      const owner = owners.get(link.dataset.linkState);
      if (!owner) continue;
      const text = owner.phaseLabel.textContent;
      if (link.textContent !== text) link.textContent = text;
    }
  }

  error(message) {
    this.result.textContent = message;
  }

  sealed(receipt) {
    const link = document.createElement('a');
    link.href = '/round/' + receipt.id;
    link.textContent = '打开派工回执 ' + receipt.number;
    this.result.replaceChildren(link);
    this.wire.textContent = '已封存 · ' + receipt.dispatch.status;
    this.submit.textContent = '已交班';
    this.submit.disabled = true;
    this.next.disabled = true;
  }
}
