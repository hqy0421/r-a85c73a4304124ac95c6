import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { RoundCatalog } from '../model/catalog.js';
import { applyAction } from '../model/readings.js';
import { applyTransfer, canTransfer, transferAreas } from '../model/transfer.js';
import { blankRecords, buildDispatch } from '../model/dispatch.js';
import { RoundSession, RoundShelf } from '../protocol/session.js';
import { RoundChannel } from '../protocol/channel.js';
import { revisionVector } from '../protocol/contract.js';
import { compareState, readState } from '../protocol/reconcile.js';
import { InputJournal } from '../replay/journal.js';
import { AreaOwner } from '../replay/owner.js';
import { VisibleQueue } from '../runtime/scheduler.js';
import { chooseStop } from '../runtime/route-index.js';
import { HandoffTimeline } from '../observatory/timeline.js';
import { analyzeBoundaries } from '../observatory/boundaries.js';
import { compareSamples, SampleBook } from '../observatory/samples.js';
import { actionEvidence } from '../observatory/action-evidence.js';
import { experimentRecord } from '../observatory/export.js';
import { SessionClock } from '../observatory/session-clock.js';
import { progressSnapshot } from '../model/route-progress.js';
import { listenLocal } from '../ssr/server.js';

const fixture = JSON.parse(await readFile(new URL('../sample/rounds.json', import.meta.url), 'utf8'));
const catalog = new RoundCatalog(fixture);
const route = catalog.open('gallery');
const snapshot = (value, revision = 1, actions = revision - 1, replayed = 0) =>
  ({ confirmed: true, value, revision, actions, replayed });
const turn = () => new Promise(resolve => setImmediate(resolve));

test('catalog refuses duplicate areas and rounds do not share mutable route definitions', () => {
  const invalid = structuredClone(fixture);
  invalid.routes[0].areas.push('foyer');
  assert.throws(() => new RoundCatalog(invalid), /重复/);
  catalog.open('gallery').sections[0].initial = 0;
  assert.equal(catalog.open('gallery').sections[0].initial, 11);
});

test('each reducer keeps its own domain and dispatch distinguishes unattended optional stops', () => {
  const [foyer, paper, aisle] = route.sections;
  const records = blankRecords(route);
  assert.equal(applyAction(foyer, 0, { verb: 'step', key: 'down' }), 0);
  assert.throws(() => applyAction(paper, 'normal', { verb: 'toggle', key: 'stop' }));
  assert.deepEqual(applyAction(aisle, ['door', 'light'], { verb: 'toggle', key: 'path' }),
    ['light', 'path', 'door']);
  records.foyer = snapshot(12);
  records.paper = snapshot('stop');
  records.aisle = snapshot(['light']);
  const dispatch = buildDispatch(route, records);
  assert.equal(dispatch.ready, true);
  assert.deepEqual(dispatch.skipped, ['annex']);
  assert.equal(dispatch.status, '暂停开放');
  assert.match(dispatch.duties[2].instruction, /路线畅通、门扇可动/);
});

test('catalog wires the foyer-to-annex transfer only on routes containing both count areas', () => {
  const gallery = catalog.open('gallery');
  const [foyer, , , annex] = gallery.sections;
  assert.equal(foyer.transferTo, 'annex');
  assert.deepEqual(transferAreas(gallery).map(link => [link.source.id, link.target.id]),
    [['foyer', 'annex']]);
  const arrival = catalog.open('arrival');
  assert.deepEqual(transferAreas(arrival).map(link => [link.source.id, link.target.id]),
    [['foyer', 'annex']]);
  const broken = structuredClone(fixture);
  broken.areas[0].transferTo = 'paper';
  assert.throws(() => new RoundCatalog(broken), /必须也是人数区/);
  const offRoute = structuredClone(fixture);
  offRoute.routes[1].areas = offRoute.routes[1].areas.filter(id => id !== 'annex');
  assert.throws(() => new RoundCatalog(offRoute), /不在路线 arrival 内/);
});

test('atomic transfer moves one person together and keeps both readings when it cannot proceed', () => {
  const foyer = route.sections.find(area => area.id === 'foyer');
  const annex = route.sections.find(area => area.id === 'annex');
  // 正常移交：东厅减一、侧厅加一，作为一次派工同时生效。
  assert.deepEqual(applyTransfer(foyer, annex, 11, 1), { source: 10, target: 2 });
  assert.equal(canTransfer(foyer, annex, 11, 1).ok, true);
  // 来源无人：整体失败，两区维持移交前读数。
  assert.equal(canTransfer(foyer, annex, 0, 1).reason, 'empty');
  assert.throws(() => applyTransfer(foyer, annex, 0, 1), /已无人/);
  // 侧厅已满：整体失败，两区维持移交前读数。
  assert.equal(canTransfer(foyer, annex, 5, annex.max).reason, 'full');
  assert.throws(() => applyTransfer(foyer, annex, 5, annex.max), /已满/);
  // 移交前后两区人数合计守恒。
  const moved = applyTransfer(foyer, annex, 11, 1);
  assert.equal(11 + 1, moved.source + moved.target);
});

test('transfer journal entry stays pending until both areas are owned and then applies atomically', () => {
  const foyer = route.sections.find(area => area.id === 'foyer');
  const annex = route.sections.find(area => area.id === 'annex');
  const journal = new InputJournal(route.sections);
  const input = { serial: 1, area: 'foyer', target: 'annex', at: 0, verb: 'transfer', key: 'out' };
  assert.equal(journal.append(input), true);
  assert.equal(journal.count('foyer'), 0);
  assert.equal(journal.pendingTransfers(), 1);
  assert.equal(journal.pendingTransfersFor('annex'), 1);
  assert.equal(journal.totalPending(), 1);
  // 只有来源接管、目标未接管时，移交不能重放，读数不允许只减来源。
  const sourceOwner = new AreaOwner(foyer, { value: 11, confirmed: false, revision: 0, actions: 0, replayed: 0 }, makeRoot());
  const targetOwner = new AreaOwner(annex, { value: 1, confirmed: false, revision: 0, actions: 0, replayed: 0 }, makeRoot());
  sourceOwner.editor = { paint() {} };
  targetOwner.editor = { paint() {} };
  sourceOwner.transition('queued');
  sourceOwner.transition('loading');
  sourceOwner.transition('binding');
  const taken = journal.drainTransfers(
    item => ownersReady(item, sourceOwner, targetOwner),
    () => { throw new Error('目标未接管时不应消费移交'); },
    'replay'
  );
  assert.equal(taken, 0);
  assert.equal(journal.pendingTransfers(), 1);
  assert.equal(sourceOwner.row.value, 11);
  // 两侧都接管后，移交整体重放，两区读数一起变化。
  targetOwner.transition('queued');
  targetOwner.transition('loading');
  targetOwner.transition('binding');
  const applied = journal.drainTransfers(
    item => ownersReady(item, sourceOwner, targetOwner),
    item => sourceOwner.consumeTransfer(targetOwner, true),
    'replay'
  );
  assert.equal(applied, 1);
  assert.equal(journal.pendingTransfers(), 0);
  assert.equal(sourceOwner.row.value, 10);
  assert.equal(targetOwner.row.value, 2);
  assert.equal(sourceOwner.row.replayed, 1);
  assert.equal(targetOwner.row.replayed, 1);
});

test('a transfer that can run but fails its reading guard is discarded and never retried', () => {
  const journal = new InputJournal(route.sections);
  journal.append({ serial: 1, area: 'foyer', target: 'annex', at: 0, verb: 'transfer', key: 'out' });
  const alwaysReady = () => true;
  // 首次泵送时消费方抛错（对应来源无人/目标已满），条目仍应出队，读数交由消费方保持。
  assert.throws(() => journal.drainTransfers(alwaysReady, () => {
    throw new RangeError('目标区域已满，无法接管');
  }, 'live'), /已满/);
  assert.equal(journal.pendingTransfers(), 0);
  let called = 0;
  journal.drainTransfers(alwaysReady, () => { called++; }, 'live');
  assert.equal(called, 0);
});

test('failed transfer leaves both readings untouched while a later source decrement still applies', () => {
  const foyer = route.sections.find(area => area.id === 'foyer');
  const annex = route.sections.find(area => area.id === 'annex');
  // 侧厅原满员：先按移交（应失败），再按侧厅减一（仍生效）。
  const sourceOwner = new AreaOwner(foyer, { value: 5, confirmed: true, revision: 1, actions: 0, replayed: 0 }, makeRoot());
  const targetOwner = new AreaOwner(annex, { value: annex.max, confirmed: true, revision: 1, actions: 0, replayed: 0 }, makeRoot());
  sourceOwner.editor = { paint() {} };
  targetOwner.editor = { paint() {} };
  sourceOwner.transition('queued');
  sourceOwner.transition('loading');
  sourceOwner.transition('binding');
  sourceOwner.transition('live');
  targetOwner.transition('queued');
  targetOwner.transition('loading');
  targetOwner.transition('binding');
  targetOwner.transition('live');
  // 移交因侧厅满而失败，两区读数保持。
  assert.throws(() => sourceOwner.consumeTransfer(targetOwner, false), /已满/);
  assert.equal(sourceOwner.row.value, 5);
  assert.equal(targetOwner.row.value, annex.max);
  // 随后对侧厅单独减一，仍然生效。
  targetOwner.consume({ verb: 'step', key: 'down' }, false);
  assert.equal(targetOwner.row.value, annex.max - 1);
  assert.equal(sourceOwner.row.value, 5);
  // 腾出名额后再次移交即可成功。
  const moved = applyTransfer(foyer, annex, sourceOwner.row.value, targetOwner.row.value);
  assert.deepEqual(moved, { source: 4, target: annex.max });
});

function ownersReady(item, sourceOwner, targetOwner) {
  const ready = owner => owner.editor && ['binding', 'live'].includes(owner.phase);
  return ready(sourceOwner) && ready(targetOwner)
    && item.area === sourceOwner.area.id && item.target === targetOwner.area.id;
}

function makeRoot() {
  const phase = { textContent: '' };
  const activity = { textContent: '' };
  return {
    dataset: {},
    querySelector(selector) {
      if (selector === '[data-phase]') return phase;
      if (selector === '[data-activity]') return activity;
      return null;
    }
  };
}

test('journal rejects repeated serials and preserves unconsumed input when an editor throws', () => {
  const input = new InputJournal(route.sections);
  const first = { serial: 1, area: 'foyer', at: 0, verb: 'step', key: 'down' };
  assert.equal(input.append(first), true);
  assert.equal(input.append(first), false);
  input.append({ ...first, serial: 2, key: 'up' });
  assert.throws(() => input.drain('foyer', 'replay', item => {
    if (item.serial === 2) throw new Error('中断');
  }));
  assert.equal(input.count('foyer'), 1);
  assert.equal(input.drain('foyer', 'replay', item => assert.equal(item.key, 'up')), 1);
  assert.equal(input.report().replay, 2);
});

test('viewport queue drops waiting offscreen work and does not start a mounted stop twice', async () => {
  const acts = [];
  const release = new Map();
  const queue = new VisibleQueue(1, id => new Promise(resolve => {
    acts.push(id);
    release.set(id, resolve);
  }), () => {});
  queue.update('foyer', true, 5);
  queue.update('aisle', true, 300);
  await turn();
  queue.update('aisle', false, 300);
  queue.update('paper', true, 20);
  release.get('foyer')();
  await turn();
  assert.deepEqual(acts, ['foyer', 'paper']);
  queue.update('foyer', true, 0);
  release.get('paper')();
  await turn();
  assert.deepEqual(acts, ['foyer', 'paper']);
  assert.equal(chooseStop([{ id: 'paper', visible: 100, top: 2 }, { id: 'foyer', visible: 20, top: -30 }]), 'paper');
});

test('server preserves the revision boundary and seals a single immutable dispatch', () => {
  const run = new RoundSession(route, 'training', 1);
  assert.throws(() => run.handoff(revisionVector(run.records), 4), /待接管/);
  assert.equal(run.accept('foyer', snapshot(12, 2, 1, 1), 5).accepted, 'advance');
  assert.equal(run.accept('foyer', snapshot(12, 2, 1, 1), 6).accepted, 'duplicate');
  assert.throws(() => run.accept('foyer', snapshot(11, 2, 1, 1), 7), /不同读数/);
  assert.throws(() => run.accept('foyer', snapshot(11), 8), /更新/);
  run.accept('paper', snapshot('normal'), 10);
  run.accept('aisle', snapshot(['light', 'path', 'door']), 12);
  const vector = revisionVector(run.records);
  assert.throws(() => run.handoff({ ...vector, foyer: 1 }, 14), /不符/);
  const first = run.handoff(vector, 15);
  assert.deepEqual(run.handoff(vector, 17), first);
  assert.throws(() => run.accept('foyer', snapshot(11, 3), 18), /封存/);
  assert.equal(first.groups[0].team, '客流引导');
  assert.deepEqual(first.skipped.map(area => area.room), ['W / 01']);
});

test('shelf expires aged rounds and enforces live capacity', () => {
  let now = 1;
  const shelf = new RoundShelf(catalog, { clock: () => now, lifetime: 10, limit: 1 });
  const first = shelf.begin('arrival', 'field');
  assert.throws(() => shelf.begin('gallery', 'field'), /容量/);
  now = 12;
  const next = shelf.begin('gallery', 'field');
  assert.throws(() => shelf.require(first.id), /过期/);
  assert.equal(shelf.require(next.id), next);
});

test('wire retains latest draft on a broken transmission and retries the latest revision', async () => {
  const run = new RoundSession(route, 'field');
  const sent = [];
  const wire = new RoundChannel(run.view(), () => {}, async (url, value) => {
    sent.push(value.revision);
    if (sent.length === 1) throw new Error('service lost');
    return { area: url.split('/').at(-1), revision: value.revision };
  });
  wire.stage('foyer', snapshot(12, 1, 1));
  await wire.busy;
  const latest = snapshot(13, 3, 2);
  wire.stage('foyer', latest);
  await wire.flush();
  assert.deepEqual(sent, [1, 3]);
  assert.equal(wire.settled({ ...run.records, foyer: latest }), true);
});

test('synchronization diagnostics distinguish equal-version disagreement from an unsent draft', () => {
  const run = new RoundSession(route, 'field');
  run.accept('foyer', snapshot(11), 1);
  const local = { ...run.records, foyer: snapshot(12), paper: snapshot('watch') };
  const comparison = compareState(run.view(), local, readState(run));
  assert.equal(comparison.areas[0].relation, 'diverged');
  assert.equal(comparison.areas[1].relation, 'waiting');
  assert.equal(comparison.reload, true);
});

test('takeover observations account for one actual resource reused by a later area', () => {
  const timeline = new HandoffTimeline(route.sections);
  for (const [id, offset] of [['foyer', 0], ['annex', 30]]) {
    timeline.visibility(id, true, offset + 1);
    timeline.mark(id, 'loading', offset + 2);
    timeline.mark(id, 'bound', offset + 10);
    timeline.mark(id, 'confirmed', offset + 12);
  }
  const evidence = analyzeBoundaries({
    files: [{ path: 'islands/count.js', start: 3, end: 9, transfer: 304 }],
    fcp: 5,
    captureOpen: 1,
    bufferFullEvents: 0
  }, timeline.rows());
  assert.deepEqual(evidence.reused, ['annex']);
  assert.deepEqual(evidence.afterPaint, ['foyer', 'annex']);
  assert.equal(timeline.summary(5).allRequired, null);
});

test('comparison matches the same route and withholds package deltas for a different stop set', () => {
  const item = {
    schema: 1, route: 'gallery', round: 'prior', profile: 'training', sections: ['foyer', 'paper'],
    confirmed: ['foyer'], time: 10, width: 300, height: 400, transfer: 519
  };
  let stored;
  const book = new SampleBook({ setItem: (_, value) => { stored = value; }, getItem: () => stored });
  book.save(item);
  const sample = { ...item, round: 'new', confirmed: ['paper'] };
  const previous = book.previous(sample);
  assert.equal(previous.round, 'prior');
  assert.match(compareSamples(previous, sample), /包体差暂缺/);
});

test('action provenance distinguishes a click before import from one after confirmation', () => {
  const area = {
    id: 'foyer', title: '东厅', seen: 5, loading: 10, bound: 20, confirmed: 21, replay: 2, live: 1
  };
  const base = { area: 'foyer', verb: 'step', key: 'up' };
  const result = actionEvidence({
    areas: [area], browser: { fcp: 6 },
    inputs: {
      replay: 2, live: 1, pending: 0,
      recent: [{ ...base, mode: 'replay', at: 8 }, { ...base, mode: 'live', at: 24 }]
    }
  });
  assert.equal(result.items[0].interval, '等待载入时的输入');
  assert.equal(result.items[1].interval, '确认后输入');
  assert.equal(result.totals[0].cropped, true);
});

test('experiment export preserves unavailable evidence and the document lifecycle', () => {
  let now = 10;
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const win = new EventTarget();
  const clock = new SessionClock(win, doc, () => now);
  clock.observe();
  now = 20;
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  now = 25;
  const documentLifecycle = clock.report();
  assert.deepEqual(documentLifecycle.totals, { visible: 10, hidden: 5, frozen: 0, closed: 0 });
  const run = new RoundSession(route, 'training');
  const report = experimentRecord(run.view(), {
    browser: { fcp: null, firstPaint: null, captureOpen: 5, bufferFullEvents: 1, supported: [], navigation: null },
    summary: {}, events: [], areas: [], boundaries: {}, inputs: { pending: 1 }, documentLifecycle
  }, { innerWidth: 1200, innerHeight: 720, devicePixelRatio: 1 });
  assert.equal(report.clock.fcpMs, null);
  assert.equal(report.gaps.length, 5);
  assert.deepEqual(report.documentLifecycle, documentLifecycle);
  clock.stop();
});

test('progress follows current browser ownership even when server already has a reading', () => {
  const run = new RoundSession(route, 'field');
  run.accept('foyer', snapshot(12), 1);
  const owners = new Map(route.sections.map(area => [area.id, { phase: 'readable', row: run.records[area.id] }]));
  const journal = new InputJournal(route.sections);
  const initial = progressSnapshot(route, owners, journal);
  assert.equal(initial.ready, 0);
  assert.equal(initial.readings[0].changed, true);
  owners.get('foyer').phase = 'live';
  const progress = progressSnapshot(route, owners, journal);
  assert.equal(progress.ready, 1);
  assert.equal(progress.readings[0].now, '12 人');
});

let server;
let host;
before(async () => {
  server = await listenLocal(0);
  host = 'http://127.0.0.1:' + server.address().port;
});
after(() => new Promise(resolve => server.close(resolve)));

test('loopback SSR sends initial content and the immutable build without eagerly embedding editor modules', async () => {
  const response = await fetch(host + '/begin?route=gallery&profile=training', { redirect: 'manual' });
  assert.equal(response.status, 303);
  const html = await (await fetch(host + response.headers.get('location'))).text();
  assert.match(html, /11 人/);
  assert.match(html, /data-submit class="primary" disabled/);
  assert.doesNotMatch(html, /\/islands\//);
  assert.match(html, /data-verb="transfer"[^>]*data-target="annex"/);
  const entry = html.match(/src="([^"]+\/runtime\/start\.js)"/)[1];
  const asset = await fetch(host + entry);
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.equal((await fetch(host + entry, { headers: { 'If-None-Match': asset.headers.get('etag') } })).status, 304);
});

test('same HTTP round serves reconciled state, dispatch download and read-only receipt after confirmation', async () => {
  const start = await fetch(host + '/begin?route=arrival&profile=field', { redirect: 'manual' });
  const path = start.headers.get('location');
  const api = host + '/api' + path;
  const post = (tail, body) => fetch(api + tail, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  assert.equal((await fetch(host + path + '/duties.txt')).status, 409);
  assert.equal((await post('/area/foyer', snapshot(12))).status, 200);
  assert.equal((await post('/area/dock', snapshot(['sign']))).status, 200);
  const state = await (await fetch(api + '/state')).json();
  const handoff = await post('/handoff', { revisions: revisionVector(state.records) });
  assert.equal(handoff.status, 200);
  const text = await (await fetch(host + path + '/duties.txt')).text();
  assert.match(text, /安排分流/);
  assert.match(text, /入口垫平整/);
  const receipt = await (await fetch(host + path)).text();
  assert.match(receipt, /已交班/);
  assert.doesNotMatch(receipt, /runtime\/start/);
});

test('a transfer reaches the sealed dispatch only as one paired reading from both halls', async () => {
  const start = await fetch(host + '/begin?route=gallery&profile=field', { redirect: 'manual' });
  const path = start.headers.get('location');
  const api = host + '/api' + path;
  const post = (tail, body) => fetch(api + tail, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  // 模拟一次成功移交：东厅 11→10，侧厅 1→2，两区各产生一个新序号快照。
  assert.equal((await post('/area/foyer', snapshot(10, 2, 1))).status, 200);
  assert.equal((await post('/area/annex', snapshot(2, 2, 1))).status, 200);
  assert.equal((await post('/area/paper', snapshot('normal'))).status, 200);
  assert.equal((await post('/area/aisle', snapshot(['light', 'path', 'door']))).status, 200);
  const state = await (await fetch(api + '/state')).json();
  assert.equal(state.records.foyer.value, 10);
  assert.equal(state.records.annex.value, 2);
  const handoff = await post('/handoff', { revisions: revisionVector(state.records) });
  assert.equal(handoff.status, 200);
  const sealed = await handoff.json();
  // 两处正式派工都采用移交后的读数，合计守恒（11 + 1 = 10 + 2）。
  const countDuties = sealed.dispatch.duties.filter(duty => duty.team === '客流引导');
  assert.deepEqual(countDuties.map(duty => [duty.area, duty.reading]),
    [['foyer', '10 人'], ['annex', '2 人']]);
  assert.equal(sealed.dispatch.occupants, 12);
});
