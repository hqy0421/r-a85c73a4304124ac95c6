(() => {
  const waiting = [];
  let subscriber = null;
  let serial = 0;
  let paused = false;
  const pending = new Map();

  function capture(event) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const button = event.target.closest('button[data-verb][data-key]');
    if (!button || button.disabled) return;
    const root = button.closest('[data-area]');
    if (!root) return;
    event.preventDefault();
    if (paused) return;
    const area = root.dataset.area;
    const input = {
      serial: ++serial,
      area,
      key: button.dataset.key,
      verb: button.dataset.verb,
      at: performance.now()
    };
    if (button.dataset.target) input.target = button.dataset.target;
    if (subscriber) {
      subscriber(input);
      return;
    }
    waiting.push(input);
    pending.set(area, (pending.get(area) ?? 0) + 1);
    const label = root.querySelector('[data-activity]');
    if (label) label.textContent = '待重放 ' + pending.get(area) + ' 次';
  }

  document.addEventListener('click', capture, true);
  performance.mark('hl:capture-open');
  window.hydrateInput = {
    attach(receiver) {
      if (subscriber) throw new Error('巡检单已连接输入');
      subscriber = receiver;
      while (waiting.length) receiver(waiting.shift());
      pending.clear();
    },
    pause(next) {
      paused = Boolean(next);
    }
  };
})();
