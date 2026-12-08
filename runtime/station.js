import { InputJournal } from '../replay/journal.js';
import { AreaOwner } from '../replay/owner.js';
import { EditorLibrary } from './loader.js';
import { VisibleQueue } from './scheduler.js';
import { ViewportWatch } from './viewport.js';
import { ReviewDesk, reviewRound } from './review.js';
import { RoundChannel } from '../protocol/channel.js';
import { HandoffTimeline } from '../observatory/timeline.js';
import { BrowserMeasurement } from '../observatory/performance.js';
import { ExperimentPanel } from '../observatory/panel.js';
import { analyzeBoundaries } from '../observatory/boundaries.js';
import { RouteIndex } from './route-index.js';
import { SyncInspector } from './sync-inspector.js';
import { progressSnapshot } from '../model/route-progress.js';
import { transferAreas } from '../model/transfer.js';
import { ProgressView } from './progress-view.js';
import { SessionClock } from '../observatory/session-clock.js';

export class RoundStation {
  constructor(view, input) {
    this.view = view;
    this.input = input;
    this.frame = null;
    this.locking = false;
    this.closed = false;
    this.owners = new Map();
    for (const area of view.route.sections) {
      const root = document.getElementById('stop-' + area.id);
      if (!root || root.dataset.area !== area.id) throw new Error('巡检点与页面不一致');
      this.owners.set(area.id, new AreaOwner(area, view.records[area.id], root));
    }
    this.journal = new InputJournal(view.route.sections);
    this.transferLinks = new Map(transferAreas(view.route).map(link => [link.source.id, link.target.id]));
    this.timeline = new HandoffTimeline(view.route.sections);
    this.library = new EditorLibrary(view.settings.delay);
    this.channel = new RoundChannel(view, () => this.invalidate());
    this.measure = new BrowserMeasurement(performance, location.origin, () => this.invalidate());
    this.clock = new SessionClock(window, document);
    this.scheduler = new VisibleQueue(
      view.settings.parallel,
      id => this.activate(id),
      (id, phase) => this.announce(id, phase)
    );
    this.viewport = new ViewportWatch(this.owners, (...args) => this.visibility(...args));
    this.desk = new ReviewDesk(() => this.followNext(), () => this.channel.flush(), () => this.submit());
    this.panel = new ExperimentPanel(view, () => this.report());
    this.index = new RouteIndex(document.querySelector('.stop-index'), this.owners);
    this.inspector = new SyncInspector(view, () => this.review().records);
    this.progress = new ProgressView(document.querySelector('[data-round-progress]'));
  }

  open() {
    this.measure.observe();
    this.clock.observe();
    this.input.attach(item => this.receive(item));
    this.viewport.start();
    this.index.start();
    this.refresh();
    window.addEventListener('pagehide', event => {
      if (event.persisted) this.scheduler.pause();
      else this.stop();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted && !this.closed) this.scheduler.resume();
    });
  }

  announce(id, phase) {
    this.owners.get(id).transition(phase);
    if (phase === 'loading') this.timeline.mark(id, 'loading');
    this.invalidate();
  }

  visibility(id, visible, distance, stamp) {
    this.timeline.visibility(id, visible, stamp);
    this.scheduler.update(id, visible, distance);
    this.invalidate();
  }

  receive(item) {
    if (this.closed || this.locking || !this.journal.append(item)) return;
    if (item.verb === 'transfer') {
      this.pumpTransfers(false);
      this.activityFor(item.area);
      this.activityFor(item.target);
      this.invalidate();
      return;
    }
    const owner = this.owners.get(item.area);
    if (owner.phase === 'live') {
      this.applyPending(owner, false);
      this.channel.stage(item.area, owner.snapshot());
    }
    owner.activity(this.journal.count(item.area));
    this.invalidate();
  }

  activityFor(id) {
    const owner = this.owners.get(id);
    if (owner) owner.activity(this.journal.count(id));
  }

  applyPending(owner, replay) {
    return this.journal.drain(owner.area.id, replay ? 'replay' : 'live', item => {
      owner.consume(item, replay);
      this.timeline.input(item, replay);
    });
  }

  // 移交是一次跨两区的派工：两侧都接管（live/binding）后才整体重放。
  // 来源无人或目标已满时，consumeTransfer 抛错，该次移交被丢弃且两区读数不变。
  pumpTransfers(replay) {
    return this.journal.drainTransfers(
      item => {
        const source = this.owners.get(item.area);
        const target = this.owners.get(item.target);
        return source && target && source.editor && target.editor
          && ['binding', 'live'].includes(source.phase)
          && ['binding', 'live'].includes(target.phase);
      },
      item => {
        const source = this.owners.get(item.area);
        const target = this.owners.get(item.target);
        try {
          source.consumeTransfer(target, replay);
        } catch (error) {
          this.transferNotice = error.message;
          return;
        }
        this.timeline.input(item, replay);
        this.timeline.input({ ...item, area: item.target }, replay);
        if (!replay || source.phase === 'live') this.channel.stage(item.area, source.snapshot());
        if (!replay || target.phase === 'live') this.channel.stage(item.target, target.snapshot());
      },
      replay ? 'replay' : 'live'
    );
  }

  async activate(id) {
    const owner = this.owners.get(id);
    try {
      const editor = await this.library.bind(owner);
      owner.connect(editor);
      this.timeline.mark(id, 'bound');
      this.applyPending(owner, true);
      this.pumpTransfers(true);
      owner.confirm();
      this.timeline.mark(id, 'confirmed');
      this.channel.stage(id, owner.snapshot());
      // 该区域的接管可能正好解除了某条移交的等待。
      this.pumpTransfers(false);
      this.activityFor(id);
    } catch (error) {
      owner.fail(error);
      this.timeline.failed(id, error);
    }
    this.invalidate();
  }

  review() {
    return reviewRound(this.view.route, this.owners, this.journal, this.channel);
  }

  invalidate() {
    if (this.frame != null || this.closed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.refresh();
    });
  }

  refresh() {
    if (this.closed) return;
    this.desk.render(this.review(), this.owners, this.channel, this.locking);
    this.progress.render(progressSnapshot(this.view.route, this.owners, this.journal));
    this.panel.render();
    if (this.transferNotice) {
      this.desk.error(this.transferNotice);
      this.transferNotice = '';
    }
  }

  followNext() {
    const id = this.review().next;
    if (!id) return;
    const root = this.owners.get(id).root;
    root.scrollIntoView({ block: 'center', behavior: 'instant' });
  }

  async submit() {
    const review = this.review();
    if (!review.ready || this.locking || this.closed) return;
    this.locking = true;
    this.input.pause(true);
    this.scheduler.pause();
    this.refresh();
    try {
      const receipt = await this.channel.handoff(review.records);
      this.closed = true;
      this.viewport.stop();
      this.index.stop();
      for (const owner of this.owners.values()) {
        owner.root.querySelector('fieldset').disabled = true;
      }
      this.desk.sealed(receipt);
      this.panel.render();
    } catch (error) {
      this.desk.error(error.message);
      this.input.pause(false);
      this.scheduler.resume();
    } finally {
      this.locking = false;
      this.invalidate();
    }
  }

  report() {
    const browser = this.measure.snapshot();
    const areas = this.timeline.rows();
    return {
      round: this.view.id,
      route: this.view.route.id,
      profile: this.view.profile,
      browser,
      documentLifecycle: this.clock.report(),
      areas,
      boundaries: analyzeBoundaries(browser, areas),
      events: this.timeline.events(),
      summary: this.timeline.summary(browser.fcp),
      inputs: this.journal.report(),
      review: this.review(),
      progress: progressSnapshot(this.view.route, this.owners, this.journal),
      wire: this.channel.status(),
      closed: this.closed
    };
  }

  stop() {
    this.viewport.stop();
    this.inspector.cancel();
    this.index.stop();
    this.scheduler.pause();
    this.measure.close();
    this.clock.stop();
    if (this.frame != null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}
