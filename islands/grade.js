import { Controls } from './controls.js';

const ADVICE = [
  '继续按规定间隔读卡。',
  '本次交班将增加一次现场复读。',
  '本次交班将要求暂停开放。'
];

export function mount(root, area) {
  const controls = new Controls(root, area);
  controls.verify('select', area.choices.map(item => item.id));
  const levels = new Map(area.choices.map(choice => [choice.id, choice.level]));
  for (const [id, button] of controls.byKey) {
    if (Number(button.dataset.level) !== levels.get(id)) {
      throw new Error('指示卡等级对照表已改变');
    }
  }
  return {
    paint(value) {
      const level = levels.get(value);
      controls.pressed(new Set([value]));
      controls.output(value, ADVICE[level]);
      root.dataset.severity = String(level);
    }
  };
}
