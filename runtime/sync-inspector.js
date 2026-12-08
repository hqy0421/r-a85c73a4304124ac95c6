import { compareState, requestState } from '../protocol/reconcile.js';

const labels = {
  equal: '一致',
  waiting: '浏览器有待发送读数',
  remote: '服务端有更新读数',
  diverged: '同序号读数不一致',
  missing: '服务端无此区域'
};

function rowFor(area) {
  const row = document.createElement('li');
  row.dataset.relation = area.relation;
  const label = document.createElement('strong');
  label.textContent = area.title;
  const value = document.createElement('span');
  const remote = area.remote === null ? '无' : String(area.remote);
  value.textContent = labels[area.relation] + ' · 本页 ' + area.local + ' / 服务端 ' + remote;
  row.append(label, value);
  return row;
}

function outcome(comparison) {
  if (comparison.sealed) return '服务端已封存。打开保存页可查阅派工回执。';
  if (comparison.reload) return '读取服务端版本会放弃本页尚未发送的录入。';
  if (comparison.pending) return '浏览器仍有较新的录入。请在交班前检查同步状态。';
  if (comparison.aligned) return '各区域当前序号与服务端一致。';
  return '现场页面和服务端返回的区域不同。';
}

export class SyncInspector {
  constructor(view, current) {
    this.view = view;
    this.current = current;
    this.root = document.querySelector('[data-sync-inspector]');
    this.button = this.root.querySelector('button');
    this.status = this.root.querySelector('[data-inspection-status]');
    this.rows = this.root.querySelector('[data-inspection-rows]');
    this.saved = this.root.querySelector('[data-open-saved]');
    this.controller = null;
    this.button.addEventListener('click', () => this.inspect());
    this.root.addEventListener('toggle', () => {
      if (!this.root.open) this.cancel();
    });
  }

  async inspect() {
    this.cancel();
    const controller = new AbortController();
    this.controller = controller;
    this.button.disabled = true;
    this.status.textContent = '正在读取服务端确认…';
    this.rows.replaceChildren();
    this.saved.hidden = true;
    try {
      const state = await requestState(this.view.id, controller.signal);
      if (this.controller !== controller) return;
      const comparison = compareState(this.view, this.current(), state);
      this.status.textContent = outcome(comparison);
      this.rows.replaceChildren(...comparison.areas.map(rowFor));
      this.saved.hidden = !comparison.reload;
    } catch (error) {
      if (this.controller === controller) {
        this.status.textContent = error.message;
      }
    } finally {
      if (this.controller === controller) {
        this.button.disabled = false;
        this.controller = null;
      }
    }
  }

  cancel() {
    if (!this.controller) return;
    this.controller.abort();
    this.controller = null;
    this.button.disabled = false;
    this.status.textContent = '已停止读取。';
  }
}
