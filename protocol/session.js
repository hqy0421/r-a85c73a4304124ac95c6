import { randomUUID } from 'node:crypto';
import { blankRecords, buildDispatch } from '../model/dispatch.js';
import { compareSnapshot, decodeSnapshot, matchRevisions, RoundError } from './contract.js';
import { makeReceipt } from './receipt.js';

export const PROFILES = Object.freeze({
  field: { label: '现场速度', delay: 0, parallel: 2 },
  training: { label: '延时演练', delay: 650, parallel: 1 }
});

export class RoundSession {
  constructor(route, profile, now = Date.now()) {
    if (!Object.hasOwn(PROFILES, profile)) {
      throw new RoundError(400, 'profile', '未识别的实验条件');
    }
    this.id = randomUUID();
    this.route = structuredClone(route);
    this.profile = profile;
    this.records = blankRecords(route);
    this.created = now;
    this.touched = now;
    this.receipt = null;
    this.sequence = 0;
    this.history = [];
  }

  view() {
    return structuredClone({
      id: this.id,
      route: this.route,
      profile: this.profile,
      settings: PROFILES[this.profile],
      records: this.records,
      created: this.created,
      receipt: this.receipt
    });
  }

  accept(id, body, now) {
    if (this.receipt) throw new RoundError(409, 'closed', '此交班单已封存');
    const area = this.route.sections.find(section => section.id === id);
    if (!area) throw new RoundError(404, 'area', '本路线无此区域');
    const incoming = decodeSnapshot(area, body);
    const relation = compareSnapshot(this.records[id], incoming);
    if (relation === 'advance') {
      this.records[id] = incoming;
      this.record('confirm', id, now);
    }
    this.touched = now;
    return {
      area: id,
      revision: incoming.revision,
      accepted: relation,
      sequence: this.sequence
    };
  }

  record(event, area, now) {
    this.history.push({
      serial: ++this.sequence,
      event,
      area,
      at: now,
      revision: area ? this.records[area].revision : null
    });
    if (this.history.length > 64) this.history.shift();
  }

  handoff(proposal, now) {
    if (!matchRevisions(this.records, proposal)) {
      throw new RoundError(409, 'revision', '交班读数与最后确认不符');
    }
    if (this.receipt) return structuredClone(this.receipt);
    const dispatch = buildDispatch(this.route, this.records);
    if (!dispatch.ready) {
      throw new RoundError(409, 'incomplete', '必巡点仍待接管：' + dispatch.missing.join('、'));
    }
    this.record('seal', null, now);
    this.touched = now;
    this.receipt = makeReceipt({
      id: this.id,
      title: this.route.title,
      sections: this.route.sections,
      now,
      dispatch,
      revisions: proposal,
      sequence: this.sequence
    });
    return structuredClone(this.receipt);
  }
}

export class RoundShelf {
  constructor(catalog, { limit = 128, lifetime = 3600000, clock = Date.now } = {}) {
    this.catalog = catalog;
    this.limit = limit;
    this.lifetime = lifetime;
    this.clock = clock;
    this.sessions = new Map();
  }

  sweep(now) {
    for (const [id, session] of this.sessions) {
      if (now - session.touched > this.lifetime) this.sessions.delete(id);
    }
  }

  begin(routeId, profile) {
    const route = this.catalog.open(routeId);
    if (!route) throw new RoundError(404, 'route', '没有此巡检路线');
    const now = this.clock();
    this.sweep(now);
    if (this.sessions.size >= this.limit) {
      throw new RoundError(503, 'capacity', '现场单据容量已满，请稍后开始新一轮');
    }
    const session = new RoundSession(route, profile, now);
    this.sessions.set(session.id, session);
    return session;
  }

  require(id) {
    const now = this.clock();
    this.sweep(now);
    const session = this.sessions.get(id);
    if (!session) throw new RoundError(404, 'round', '巡检单已过期，请返回路线首页');
    session.touched = now;
    return session;
  }
}
