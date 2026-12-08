import { RoundStation } from './station.js';

function start() {
  const embedded = document.querySelector('#round-seed');
  if (!embedded || !window.hydrateInput) throw new Error('未收到完整的现场页面');
  const view = JSON.parse(embedded.textContent);
  const station = new RoundStation(view, window.hydrateInput);
  station.open();
  window.hydrateLens = Object.freeze({
    report: () => station.report()
  });
}

try {
  start();
} catch (error) {
  const label = document.querySelector('[data-wire]');
  if (label) label.textContent = '未能接管此单据：' + error.message;
  console.error(error);
}
