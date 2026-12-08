import { applyAction, normalizeReading } from '../model/readings.js';
import { applyTransfer } from '../model/transfer.js';

const FLOW = {
  readable: new Set(['queued']),
  queued: new Set(['readable', 'loading']),
  loading: new Set(['binding', 'failed']),
  binding: new Set(['live', 'failed']),
  live: new Set(['failed']),
  failed: new Set()
};

const PHASE_LABEL = {
  readable: '服务端视图',
  queued: '等待编辑器',
  loading: '正在载入编辑器',
  binding: '正在接管',
  live: '现场可编辑',
  failed: '接管中止'
};

export class AreaOwner {
  constructor(area, record, root) {
    this.area = area;
    this.root = root;
    this.row = structuredClone(record);
    this.row.value = normalizeReading(area, record.value);
    this.phase = 'readable';
    this.editor = null;
    this.error = '';
    this.phaseLabel = root.querySelector('[data-phase]');
    this.activityLabel = root.querySelector('[data-activity]');
  }

  transition(phase) {
    if (!FLOW[this.phase]?.has(phase)) {
      throw new Error('无效的接管转换 ' + this.phase + ' → ' + phase);
    }
    this.phase = phase;
    this.root.dataset.phase = phase;
    this.phaseLabel.textContent = PHASE_LABEL[phase];
  }

  connect(editor) {
    this.transition('binding');
    this.editor = editor;
    this.editor.paint(this.row.value);
  }

  consume(action, replay) {
    if (!this.editor || !['binding', 'live'].includes(this.phase)) {
      throw new Error('编辑器尚未取得操作所有权');
    }
    const value = applyAction(this.area, this.row.value, action);
    this.editor.paint(value);
    this.row.value = value;
    this.row.actions++;
    this.row.revision++;
    if (replay) this.row.replayed++;
  }

  // 原子移交：来源与目标两区的读数在同一处一起改写，
  // 来源无人或目标已满时 applyTransfer 抛错，两行读数都不会被改动。
  consumeTransfer(targetOwner, replay) {
    if (!this.editor || !targetOwner.editor) {
      throw new Error('移交两侧的编辑器都须取得操作所有权');
    }
    if (!['binding', 'live'].includes(this.phase)
        || !['binding', 'live'].includes(targetOwner.phase)) {
      throw new Error('移交两侧均须完成接管');
    }
    const next = applyTransfer(this.area, targetOwner.area, this.row.value, targetOwner.row.value);
    this.editor.paint(next.source);
    targetOwner.editor.paint(next.target);
    this.row.value = next.source;
    targetOwner.row.value = next.target;
    for (const owner of [this, targetOwner]) {
      owner.row.actions++;
      owner.row.revision++;
      if (replay) owner.row.replayed++;
    }
  }

  confirm() {
    this.transition('live');
    this.row.confirmed = true;
    this.row.revision++;
    this.activity(0);
  }

  activity(pending) {
    const text = pending
      ? '待重放 ' + pending + ' 次'
      : '已操作 ' + this.row.actions + ' 次 · 重放 ' + this.row.replayed + ' 次';
    this.activityLabel.textContent = text;
  }

  fail(error) {
    this.error = error.message;
    this.transition('failed');
    this.phaseLabel.textContent = '接管中止 · ' + this.error;
  }

  snapshot() {
    return structuredClone(this.row);
  }
}
