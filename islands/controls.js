import { formatReading } from '../model/readings.js';

export class Controls {
  constructor(root, area) {
    this.area = area;
    this.reading = root.querySelector('[data-reading]');
    this.description = root.querySelector('[data-description]');
    this.buttons = [...root.querySelectorAll('button[data-key]')];
    if (!this.reading || !this.description || this.buttons.length === 0) {
      throw new Error('服务端视图缺少录入控件');
    }
    this.byKey = new Map(this.buttons.map(button => [button.dataset.key, button]));
    if (this.byKey.size !== this.buttons.length) {
      throw new Error('区域内控件标识重复');
    }
  }

  verify(verb, keys, allowExtra = false) {
    if ((!allowExtra && keys.length !== this.buttons.length)
        || keys.some(key => !this.byKey.has(key))) {
      throw new Error('区域操作与巡检定义不一致');
    }
    if (this.buttons.some(button => button.dataset.verb !== verb
        && !(allowExtra && button === this.byKey.get('out')))) {
      throw new Error('区域操作类型与编辑器不符');
    }
  }

  output(reading, note) {
    this.reading.textContent = formatReading(this.area, reading);
    this.description.textContent = note;
  }

  pressed(selected) {
    for (const [key, button] of this.byKey) {
      button.setAttribute('aria-pressed', String(selected.has(key)));
    }
  }
}
