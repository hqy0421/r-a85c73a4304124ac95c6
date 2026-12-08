import { Controls } from './controls.js';

export function mount(root, area) {
  const controls = new Controls(root, area);
  controls.verify('step', ['up', 'down'], Boolean(area.transferTo));
  const meter = root.querySelector('[data-meter]');
  if (!meter || meter.max !== area.max) throw new Error('人数标尺与巡检定义不一致');
  const transfer = controls.byKey.get('out');
  if (area.transferTo) {
    if (!transfer || transfer.dataset.verb !== 'transfer' || transfer.dataset.target !== area.transferTo) {
      throw new Error('移交控件与巡检定义不一致');
    }
  } else if (transfer) {
    throw new Error('未配置移交目标却出现移交控件');
  }
  return {
    paint(value) {
      meter.value = value;
      const spare = area.threshold - value;
      let note;
      if (value === area.max) {
        note = '已达读数上限，交班时安排分流。';
      } else if (spare <= 0) {
        note = '已达分流线，交班时安排客流引导。';
      } else {
        note = '距分流线还有 ' + spare + ' ' + area.unit + '。';
      }
      controls.output(value, note);
      controls.byKey.get('up').disabled = value >= area.max;
      controls.byKey.get('down').disabled = value === 0;
      if (transfer) transfer.disabled = value === 0;
    }
  };
}
