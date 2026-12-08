import { Controls } from './controls.js';

export function mount(root, area) {
  const controls = new Controls(root, area);
  controls.verify('toggle', area.choices.map(item => item.id));
  const progress = root.querySelector('[data-progress]');
  if (!progress || progress.max !== area.choices.length) {
    throw new Error('通道清点项与进度刻度不符');
  }
  return {
    paint(value) {
      const selected = new Set(value);
      const missing = area.choices.filter(item => !selected.has(item.id));
      controls.pressed(selected);
      progress.value = value.length;
      const note = missing.length
        ? '仍待核对：' + missing.map(item => item.label).join('、')
        : '本区现场项目均已核对。';
      controls.output(value, note);
      root.dataset.complete = String(!missing.length);
    }
  };
}
